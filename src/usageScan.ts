// Usage scan client: spawns the python broker (written into the app
// data dir, PTY-broker pattern) to aggregate local provider
// transcripts, then prices them with LiteLLM rates (curl-cached)
// plus user overrides. Pure aggregation helpers are exported for tests.

import { mkdir, writeFile } from "fs/promises";
import { homedir } from "os";
import { spawn } from "process";
import { Storage } from "nsh";
import { fetchLiteLlmPrices } from "./agent";
import { appDataDir } from "./bots";
import type { EnvironmentRecord } from "./persistence";
import { shellQuote, sshExecArgs } from "./workspace";
import { environmentFetch, environmentServerReady } from "./server";

export const USAGE_PRICES_KEY = "t1code-nsh.usage-prices.v1";
export const USAGE_PRICE_OVERRIDES_KEY = "t1code-nsh.usage-price-overrides.v1";
const PRICES_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface ModelRates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface RawUsageBucket {
  bucketMs: number;
  model: string;
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  records?: number;
  // Server-priced components (the environment server prices when rates
  // are supplied); absent on broker/remote scans, which price here.
  costUsd?: number;
  costInput?: number;
  costCacheRead?: number;
  costCacheWrite?: number;
  costOutput?: number;
  cacheSavingsUsd?: number;
}

export interface RawUsageProvider {
  sessions: number;
  buckets: RawUsageBucket[];
}

export interface RawUsageScan {
  startMs: number;
  nowMs: number;
  hourly: boolean;
  providers: Record<string, RawUsageProvider>;
  /** Server pricing provenance (source UsageService pricing status). */
  pricing?: {
    status: string;
    source: string;
    fetchedAt: string | null;
    knownModels: number;
  };
  /** True when served from the server summary cache (a fresh scan follows). */
  refreshing?: boolean;
}

export const USAGE_BROKER_PY = `import glob, json, os, sqlite3, sys, time
from datetime import datetime, timezone

def num(x):
    if isinstance(x, bool):
        return 0
    if isinstance(x, (int, float)):
        return int(x)
    return 0

def model_of(obj):
    m = obj.get("modelID") or obj.get("model")
    if isinstance(m, dict):
        mid = m.get("id") or ""
        return str(mid)
    if isinstance(m, str):
        return m.split("/")[-1]
    return "unknown"

def parse_ts(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(v)
    if isinstance(v, str):
        s = v.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return int(dt.timestamp() * 1000)
        except Exception:
            return 0
    return 0

def main():
    req = json.loads(sys.stdin.readline() or "{}")
    days = int(req.get("days") or 1)
    home = req.get("home") or os.path.expanduser("~")
    dirs = req.get("dirs") or {}
    now_ms = int(time.time() * 1000)
    start_ms = now_ms - days * 86400000
    hourly = days == 1

    def bucket_ms(ts):
        lt = time.localtime(ts / 1000.0)
        if hourly:
            return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, lt.tm_hour, 0, 0, 0, 0, -1)) * 1000)
        return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1)) * 1000)

    agg = {}
    sessions = {}

    def add(ts, provider, model, session, uncached, cached, cache_write, out):
        if ts < start_ms or ts > now_ms:
            return
        if session:
            sessions.setdefault(provider, set()).add(session)
        if not (uncached or cached or cache_write or out):
            return
        key = (provider, model or "unknown", bucket_ms(ts))
        cur = agg.get(key)
        if cur is None:
            cur = [0, 0, 0, 0, 0]
            agg[key] = cur
        cur[0] += max(0, int(uncached))
        cur[1] += max(0, int(cached))
        cur[2] += max(0, int(cache_write))
        cur[3] += max(0, int(out))
        cur[4] += 1

    def read_lines(path):
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    yield line
        except OSError:
            return

    def recent_file(path):
        try:
            return os.path.getmtime(path) * 1000 >= start_ms
        except OSError:
            return False

    # Codex: ~/.codex/sessions/**/rollout-*.jsonl (cumulative token_count)
    codex_home = dirs.get("codexHome") or os.path.join(home, ".codex")
    for path in glob.glob(os.path.join(codex_home, "sessions", "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        model = "unknown"
        session = os.path.basename(path)
        prev = None
        for line in read_lines(path):
            if "token_count" not in line and "turn_context" not in line and "session_meta" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            p = obj.get("payload") or {}
            if obj.get("type") == "session_meta":
                if p.get("id"):
                    session = str(p["id"])
                if p.get("model"):
                    model = str(p["model"])
                continue
            if obj.get("type") == "turn_context":
                if p.get("model"):
                    model = str(p["model"])
                continue
            if p.get("type") == "token_count":
                tot = (p.get("info") or {}).get("total_token_usage") or {}
                cur = (num(tot.get("input_tokens")), num(tot.get("cached_input_tokens")), num(tot.get("output_tokens")))
                if prev is None:
                    delta = cur
                else:
                    delta = tuple(cur[i] - prev[i] if cur[i] >= prev[i] else cur[i] for i in range(3))
                prev = cur
                add(parse_ts(obj.get("timestamp")), "codex", model, session, delta[0] - delta[1], delta[1], 0, delta[2])

    # Claude: ~/.claude/projects/**/*.jsonl (per-message usage)
    claude_home = dirs.get("claudeDir") or os.path.join(home, ".claude")
    for path in glob.glob(os.path.join(claude_home, "projects", "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        for line in read_lines(path):
            if '"usage"' not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            msg = obj.get("message") or {}
            usage = msg.get("usage") or {}
            if not usage:
                continue
            add(
                parse_ts(obj.get("timestamp")),
                "claude",
                str(msg.get("model") or "unknown"),
                str(obj.get("sessionId") or ""),
                num(usage.get("input_tokens")),
                num(usage.get("cache_read_input_tokens")),
                num(usage.get("cache_creation_input_tokens")),
                num(usage.get("output_tokens")),
            )

    # Pi: ~/.pi/agent/sessions/**/*.jsonl
    pi_dir = dirs.get("piDir") or os.path.join(home, ".pi", "agent", "sessions")
    for path in glob.glob(os.path.join(pi_dir, "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        session = os.path.basename(path)
        for line in read_lines(path):
            if "usage" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            t = obj.get("type")
            if t == "session" and obj.get("id"):
                session = str(obj["id"])
                continue
            usage = None
            model = "unknown"
            if t == "message":
                m = obj.get("message") or {}
                if m.get("role") != "assistant":
                    continue
                usage = m.get("usage") or {}
                model = str(m.get("responseModel") or m.get("model") or "unknown")
            elif t in ("usage", "compaction", "branch_summary"):
                usage = obj.get("usage") or {}
                model = str(obj.get("model") or "unknown")
            if not usage:
                continue
            add(
                parse_ts(obj.get("timestamp")),
                "pi",
                model,
                session,
                num(usage.get("input")),
                num(usage.get("cacheRead")),
                num(usage.get("cacheWrite")),
                num(usage.get("output")),
            )

    # OpenCode legacy storage/message/**/*.json (one message per file)
    oc_data = dirs.get("opencodeData") or os.path.join(home, ".local", "share", "opencode")
    for path in glob.glob(os.path.join(oc_data, "storage", "message", "**", "*.json"), recursive=True):
        if not recent_file(path):
            continue
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                obj = json.load(fh)
        except Exception:
            continue
        if obj.get("role") not in (None, "assistant"):
            continue
        tokens = obj.get("tokens") or {}
        cache = tokens.get("cache") or {}
        tm = obj.get("time") or {}
        add(
            num(tm.get("created")),
            "opencode",
            model_of(obj),
            str(obj.get("sessionID") or ""),
            num(tokens.get("input")),
            num(cache.get("read")),
            num(cache.get("write")),
            num(tokens.get("output")),
        )

    # OpenCode DBs: <data>/opencode.db (+ modern variants)
    seen_msg = set()
    for dbpath in sorted(glob.glob(os.path.join(oc_data, "opencode*.db"))):
        try:
            conn = sqlite3.connect("file:" + dbpath + "?mode=ro", uri=True, timeout=2)
        except Exception:
            continue
        try:
            tables = set(r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'"))
            for table in ("message", "session_message"):
                if table not in tables:
                    continue
                cols = set(r[1] for r in conn.execute("PRAGMA table_info(" + table + ")"))
                tscol = "time_created" if "time_created" in cols else None
                where = "WHERE time_created >= " + str(start_ms) if tscol else ""
                selcols = "data, id" + (", session_id" if "session_id" in cols else "") + (", time_created" if tscol else "")
                q = "SELECT " + selcols + " FROM " + table + " " + where
                try:
                    rows = conn.execute(q).fetchall()
                except Exception:
                    continue
                for row in rows:
                    raw = row[0]
                    mid = row[1]
                    if mid in seen_msg:
                        continue
                    seen_msg.add(mid)
                    row_session = row[2] if len(row) > 2 else None
                    try:
                        obj = json.loads(raw) if isinstance(raw, str) else raw
                    except Exception:
                        continue
                    if not isinstance(obj, dict):
                        continue
                    if obj.get("role") not in (None, "assistant"):
                        continue
                    tokens = obj.get("tokens") or {}
                    cache = tokens.get("cache") or {}
                    tm = obj.get("time") or {}
                    ts = row[-1] if tscol and isinstance(row[-1], (int, float)) else num(tm.get("created"))
                    add(
                        int(ts),
                        "opencode",
                        model_of(obj),
                        str(row_session or obj.get("sessionID") or obj.get("sessionId") or ""),
                        num(tokens.get("input")),
                        num(cache.get("read")),
                        num(cache.get("write")),
                        num(tokens.get("output")),
                    )
        except Exception:
            pass
        finally:
            conn.close()

    providers = {}
    for (provider, model, bucket), vals in agg.items():
        entry = providers.setdefault(provider, {"sessions": len(sessions.get(provider, set())), "buckets": []})
        entry["buckets"].append({
            "bucketMs": bucket,
            "model": model,
            "input": vals[0],
            "cachedInput": vals[1],
            "cacheWrite": vals[2],
            "output": vals[3],
            "records": vals[4],
        })
    print(json.dumps({"startMs": start_ms, "nowMs": now_ms, "hourly": hourly, "providers": providers}))

main()
`;

/** Pure: merge per-environment scans (buckets concatenated, sessions summed). */
export function mergeRawUsageScans(
  scans: readonly (RawUsageScan | null | undefined)[],
): RawUsageScan | null {
  const present = scans.filter((scan): scan is RawUsageScan => Boolean(scan));
  if (!present.length) return null;
  const nowMs = Math.max(...present.map((scan) => scan.nowMs));
  const startMs = Math.min(...present.map((scan) => scan.startMs));
  const hourly = present.every((scan) => scan.hourly);
  const providers: Record<string, RawUsageProvider> = {};
  for (const scan of present) {
    for (const [name, provider] of Object.entries(scan.providers)) {
      const target = providers[name] ?? { sessions: 0, buckets: [] };
      target.sessions += provider.sessions;
      target.buckets.push(...provider.buckets);
      providers[name] = target;
    }
  }
  return { startMs, nowMs, hourly, providers };
}

/** Scans one SSH environment with the same broker script (stdin: {days}). */
export async function runRemoteUsageScan(
  env: EnvironmentRecord,
  days: number,
): Promise<RawUsageScan | null> {
  return await new Promise<RawUsageScan | null>((resolve) => {
    let settled = false;
    const done = (value: RawUsageScan | null) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(
        "/usr/bin/ssh",
        sshExecArgs(env, "python3 -c " + shellQuote(USAGE_BROKER_PY)),
        { stdin: "pipe", lines: true },
      );
    } catch {
      done(null);
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      done(null);
    }, 180000);
    const lines: string[] = [];
    child.on("stdout", (line: string) => lines.push(String(line)));
    child.on("exit", () => {
      clearTimeout(timer);
      const last = [...lines].reverse().find((line) => line.trim().startsWith("{"));
      if (!last) {
        done(null);
        return;
      }
      try {
        done(JSON.parse(last) as RawUsageScan);
      } catch {
        done(null);
      }
    });
    try {
      // The remote broker expands ~ itself (each machine's own history).
      child.write(JSON.stringify({ days }) + String.fromCharCode(10));
      child.end();
    } catch {
      clearTimeout(timer);
      done(null);
    }
  });
}

export interface UsageEnvironmentScan {
  id: string;
  label: string;
  scan: RawUsageScan | null;
}

/** Scans this machine and every enabled SSH environment in the window. */
export async function scanUsageEnvironments(
  days: number,
  environments: readonly EnvironmentRecord[],
  overrides?: PriceOverrides,
  opts?: { fromMemory?: boolean },
): Promise<UsageEnvironmentScan[]> {
  const remotes = environments.filter((env) => env.kind === "ssh" && env.enabled);
  const [local, ...remote] = await Promise.all([
    runUsageScanViaServer(days, overrides, opts?.fromMemory).then(
      (scan) => scan ?? runUsageScan(days),
    ),
    ...remotes.map((env) => runRemoteUsageScan(env, days)),
  ]);
  return [
    { id: "local", label: "This machine (local scan)", scan: local },
    ...remotes.map((env, index) => ({
      id: env.id,
      label: env.label,
      scan: remote[index] ?? null,
    })),
  ];
}

/** The environment server's scan (the source's server owns the history);
 * null when no server runs, so the python broker stays the fallback. */
export async function runUsageScanViaServer(
  days: number,
  overrides?: PriceOverrides,
  fromMemory?: boolean,
): Promise<RawUsageScan | null> {
  if (!environmentServerReady()) return null;
  const home = homedir() ?? "";
  const dirs = await resolveUsageDirs();
  const response = await environmentFetch("/api/usage/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // The server prices with its own LiteLLM table and resolves its own
    // credentials (source: UsageService); only overrides ride along.
    body: JSON.stringify({
      days,
      home,
      dirs,
      overrides: overrides ?? {},
      ...(fromMemory ? { fromMemory: true } : {}),
    }),
  });
  if (!response || !response.ok) return null;
  try {
    const payload = (await response.json()) as { ok?: boolean; result?: RawUsageScan };
    return payload.ok && payload.result ? payload.result : null;
  } catch {
    return null;
  }
}

export async function writeUsageBroker(dataDir: string): Promise<string> {
  const path = dataDir + "/usage-broker.py";
  await mkdir(dataDir, { recursive: true });
  await writeFile(path, USAGE_BROKER_PY);
  return path;
}

export interface UsageScanDirs {
  codexHome?: string;
  claudeDir?: string;
  opencodeData?: string;
  piDir?: string;
  museHome?: string;
  grokHome?: string;
  antigravityData?: string;
  cursorApiKey?: string;
}

export async function resolveUsageDirs(): Promise<UsageScanDirs> {
  const out: UsageScanDirs = {};
  try {
    const child = spawn(
      "/bin/zsh",
      [
        "-lc",
        "printf 'CODEX_HOME=%s\n' \"$CODEX_HOME\"; printf 'CLAUDE_CONFIG_DIR=%s\n' \"$CLAUDE_CONFIG_DIR\"; printf 'OPENCODE_DATA_DIR=%s\n' \"$OPENCODE_DATA_DIR\"; printf 'XDG_DATA_HOME=%s\n' \"$XDG_DATA_HOME\"; printf 'MUSE_HOME=%s\n' \"$MUSE_HOME\"; printf 'GROK_HOME=%s\n' \"$GROK_HOME\"; printf 'CURSOR_API_KEY=%s\n' \"$CURSOR_API_KEY\"; printf 'ANTIGRAVITY_DATA_DIR=%s\n' \"$ANTIGRAVITY_DATA_DIR\"; true",
      ],
      { lines: true },
    );
    const lines: string[] = [];
    child.on("stdout", (line: string) => lines.push(String(line)));
    await new Promise<void>((resolve) => {
      child.on("exit", () => resolve());
      setTimeout(resolve, 8000);
    });
    const get = (k: string) =>
      lines.find((l) => l.startsWith(k + "="))?.slice(k.length + 1).trim() || undefined;
    out.codexHome = get("CODEX_HOME");
    out.claudeDir = get("CLAUDE_CONFIG_DIR");
    out.museHome = get("MUSE_HOME");
    out.grokHome = get("GROK_HOME");
    out.antigravityData = get("ANTIGRAVITY_DATA_DIR");
    out.cursorApiKey = get("CURSOR_API_KEY");
    const ocDir = get("OPENCODE_DATA_DIR");
    if (ocDir) out.opencodeData = ocDir;
    else {
      const xdg = get("XDG_DATA_HOME");
      if (xdg) out.opencodeData = xdg + "/opencode";
    }
  } catch {}
  return out;
}

export async function runUsageScan(days: number): Promise<RawUsageScan | null> {
  try {
    const dataDir = appDataDir() + "/browser-server";
    const scriptPath = await writeUsageBroker(dataDir);
    const home = homedir() ?? "";
    const dirs = await resolveUsageDirs();
    return await new Promise<RawUsageScan | null>((resolve) => {
      let settled = false;
      const done = (v: RawUsageScan | null) => {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn("/usr/bin/python3", [scriptPath], { stdin: "pipe", lines: true });
      } catch {
        done(null);
        return;
      }
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        done(null);
      }, 180000);
      const lines: string[] = [];
      child.on("stdout", (line: string) => lines.push(String(line)));
      child.on("exit", () => {
        clearTimeout(timer);
        const last = [...lines].reverse().find((l) => l.trim().startsWith("{"));
        if (!last) {
          done(null);
          return;
        }
        try {
          done(JSON.parse(last) as RawUsageScan);
        } catch {
          done(null);
        }
      });
      try {
        child.write(JSON.stringify({ days, home, dirs }) + String.fromCharCode(10));
        child.end();
      } catch {
        clearTimeout(timer);
        done(null);
      }
    });
  } catch {
    return null;
  }
}

export function parseLiteLlmRates(payload: unknown): Record<string, ModelRates> {
  const out: Record<string, ModelRates> = {};
  const root = (payload ?? {}) as Record<string, unknown>;
  for (const [model, raw] of Object.entries(root)) {
    const info = (raw ?? {}) as Record<string, unknown>;
    const num = (k: string) => (typeof info[k] === "number" ? (info[k] as number) : null);
    const input = num("input_cost_per_token");
    const output = num("output_cost_per_token");
    if (input === null || output === null) continue;
    const cacheRead = num("cache_read_input_token_cost") ?? input;
    const cacheWrite = num("cache_creation_input_token_cost") ?? input;
    out[model] = {
      input: input * 1e6,
      output: output * 1e6,
      cacheRead: cacheRead * 1e6,
      cacheWrite: cacheWrite * 1e6,
    };
  }
  return out;
}

export async function loadLiteLlmRates(force = false): Promise<Record<string, ModelRates>> {
  try {
    const raw = force ? null : await Storage.getItem(USAGE_PRICES_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as { fetchedAt: number; rates: Record<string, ModelRates> };
      if (
        cached &&
        typeof cached.fetchedAt === "number" &&
        Date.now() - cached.fetchedAt < PRICES_TTL_MS &&
        cached.rates &&
        Object.keys(cached.rates).length > 0
      ) {
        return cached.rates;
      }
    }
  } catch {}
  const fresh = await fetchLiteLlmPrices();
  if (fresh && Object.keys(fresh).length > 0) {
    try {
      await Storage.setItem(
        USAGE_PRICES_KEY,
        JSON.stringify({ fetchedAt: Date.now(), rates: fresh }),
      );
    } catch {}
    return fresh;
  }
  try {
    const raw = await Storage.getItem(USAGE_PRICES_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as { rates?: Record<string, ModelRates> };
      if (cached?.rates) return cached.rates;
    }
  } catch {}
  return {};
}

export interface PriceOverrides {
  [model: string]: ModelRates;
}

export function parsePriceOverrides(raw: string | null): PriceOverrides {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!data) return {};
    const out: PriceOverrides = {};
    for (const [model, v] of Object.entries(data)) {
      const r = (v ?? {}) as Record<string, unknown>;
      const num = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
      out[model] = {
        input: num("input"),
        output: num("output"),
        cacheRead: num("cacheRead"),
        cacheWrite: num("cacheWrite"),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadPriceOverrides(): Promise<PriceOverrides> {
  try {
    return parsePriceOverrides(await Storage.getItem(USAGE_PRICE_OVERRIDES_KEY));
  } catch {
    return {};
  }
}

export async function savePriceOverrides(next: PriceOverrides): Promise<void> {
  try {
    await Storage.setItem(USAGE_PRICE_OVERRIDES_KEY, JSON.stringify(next));
  } catch {}
}

export function ratesForModel(
  model: string,
  rates: Record<string, ModelRates>,
  overrides: PriceOverrides,
): ModelRates | null {
  if (overrides[model]) return overrides[model];
  if (rates[model]) return rates[model];
  const bare = model.includes("/") ? model.slice(model.lastIndexOf("/") + 1) : model;
  if (rates[bare]) return rates[bare];
  const lower = model.toLowerCase();
  const bareLower = bare.toLowerCase();
  for (const k of Object.keys(rates)) {
    if (k.toLowerCase() === lower || k.toLowerCase() === bareLower) return rates[k];
  }
  // LiteLLM suffix match (e.g. "opencode-go/deepseek-v4.1-flash" ->
  // "coralbricks/deepseek-v4.1-flash").
  for (const k of Object.keys(rates)) {
    const seg = k.slice(k.lastIndexOf("/") + 1).toLowerCase();
    if (seg === bareLower) return rates[k];
  }
  return null;
}

export interface UsageTokenTotals {
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  processed: number;
  costUsd: number;
  cacheSavingsUsd: number;
  costKnown: boolean;
  costInput: number;
  costCacheRead: number;
  costCacheWrite: number;
  costOutput: number;
}

export interface UsageProviderTotal extends UsageTokenTotals {
  provider: string;
  sessions: number;
}

export interface UsageModelTotal extends UsageTokenTotals {
  provider: string;
  model: string;
  records: number;
  unpricedTokens: number;
}

export interface UsageBucketPoint {
  bucketMs: number;
  byProvider: Record<string, { cost: number; tokens: number }>;
}

export interface AggregatedUsage {
  totals: UsageTokenTotals;
  providers: UsageProviderTotal[];
  models: UsageModelTotal[];
  buckets: UsageBucketPoint[];
  sessions: number;
  unpricedShare: number;
}

function emptyTotals(): UsageTokenTotals {
  return {
    input: 0,
    cachedInput: 0,
    cacheWrite: 0,
    output: 0,
    processed: 0,
    costUsd: 0,
    cacheSavingsUsd: 0,
    costKnown: true,
    costInput: 0,
    costCacheRead: 0,
    costCacheWrite: 0,
    costOutput: 0,
  };
}

function addBucket(totals: UsageTokenTotals, b: RawUsageBucket, rates: ModelRates | null) {
  totals.input += b.input;
  totals.cachedInput += b.cachedInput;
  totals.cacheWrite += b.cacheWrite;
  totals.output += b.output;
  totals.processed += b.input + b.cachedInput + b.cacheWrite + b.output;
  if (typeof b.costUsd === "number") {
    // Priced by the environment server (source: UsageService prices
    // server-side); the components ride on the bucket.
    totals.costInput += b.costInput ?? 0;
    totals.costCacheRead += b.costCacheRead ?? 0;
    totals.costCacheWrite += b.costCacheWrite ?? 0;
    totals.costOutput += b.costOutput ?? 0;
    totals.costUsd += b.costUsd;
    totals.cacheSavingsUsd += b.cacheSavingsUsd ?? 0;
    return;
  }
  if (rates) {
    totals.costInput += (b.input * rates.input) / 1e6;
    totals.costCacheRead += (b.cachedInput * rates.cacheRead) / 1e6;
    totals.costCacheWrite += (b.cacheWrite * rates.cacheWrite) / 1e6;
    totals.costOutput += (b.output * rates.output) / 1e6;
    totals.costUsd +=
      (b.input * rates.input +
        b.cachedInput * rates.cacheRead +
        b.cacheWrite * rates.cacheWrite +
        b.output * rates.output) /
      1e6;
    totals.cacheSavingsUsd += (b.cachedInput * (rates.input - rates.cacheRead)) / 1e6;
  } else {
    totals.costKnown = false;
  }
}

export function aggregateUsage(
  scan: RawUsageScan,
  rates: Record<string, ModelRates>,
  overrides: PriceOverrides,
  hiddenProviders: ReadonlySet<string>,
): AggregatedUsage {
  const totals = emptyTotals();
  const byProvider = new Map<string, UsageProviderTotal>();
  const byModel = new Map<string, UsageModelTotal>();
  const bucketMap = new Map<number, UsageBucketPoint>();
  let sessionsTotal = 0;
  for (const [provider, data] of Object.entries(scan.providers)) {
    if (hiddenProviders.has(provider)) continue;
    const pTotal: UsageProviderTotal = {
      ...emptyTotals(),
      provider,
      sessions: data.sessions,
    };
    sessionsTotal += data.sessions;
    for (const b of data.buckets) {
      const modelRates = ratesForModel(b.model, rates, overrides);
      addBucket(pTotal, b, modelRates);
      addBucket(totals, b, modelRates);
      const mk = provider + "\u0000" + b.model;
      let mTotal = byModel.get(mk);
      if (!mTotal) {
        mTotal = { ...emptyTotals(), provider, model: b.model, records: 0, unpricedTokens: 0 };
        byModel.set(mk, mTotal);
      }
      addBucket(mTotal, b, modelRates);
      mTotal.records += b.records ?? 0;
      if (!modelRates && b.costUsd === undefined) {
        mTotal.unpricedTokens += b.input + b.cachedInput + b.cacheWrite + b.output;
      }
      let point = bucketMap.get(b.bucketMs);
      if (!point) {
        point = { bucketMs: b.bucketMs, byProvider: {} };
        bucketMap.set(b.bucketMs, point);
      }
      const entry = point.byProvider[provider] ?? { cost: 0, tokens: 0 };
      entry.tokens += b.input + b.cachedInput + b.cacheWrite + b.output;
      if (modelRates) {
        entry.cost +=
          (b.input * modelRates.input +
            b.cachedInput * modelRates.cacheRead +
            b.cacheWrite * modelRates.cacheWrite +
            b.output * modelRates.output) /
          1e6;
      }
      point.byProvider[provider] = entry;
    }
    byProvider.set(provider, pTotal);
  }
  const modelList = [...byModel.values()];
  const totalRecords = modelList.reduce((s, m) => s + m.records, 0);
  const unpricedRecords = modelList.reduce((s, m) => s + (m.costKnown ? 0 : m.records), 0);
  return {
    totals,
    providers: [...byProvider.values()],
    models: modelList,
    buckets: [...bucketMap.values()].sort((a, b) => a.bucketMs - b.bucketMs),
    sessions: sessionsTotal,
    unpricedShare: totalRecords > 0 ? unpricedRecords / totalRecords : 0,
  };
}

export function formatTokenCount(v: number): string {
  if (Math.abs(Math.round(v)) < 1e3) return String(Math.round(v));
  let scaled = v / 1e3;
  let unit = 0;
  const suffixes = ["K", "M", "B", "T"];
  while (Math.abs(Number(trimTokenNum(scaled))) >= 1e3 && unit < suffixes.length - 1) {
    scaled /= 1e3;
    unit += 1;
  }
  return trimTokenNum(scaled) + suffixes[unit];
}

function trimTokenNum(x: number): string {
  const abs = Math.abs(x);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  let fixed = x.toFixed(digits);
  const dot = fixed.indexOf(".");
  if (dot >= 0 && /^0*$/.test(fixed.slice(dot + 1))) fixed = fixed.slice(0, dot);
  return fixed;
}

export function formatUsd(v: number, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(v);
  } catch {
    return "US$" + v.toFixed(2);
  }
}

/** Original formatPercent: 1 decimal, "<0.1%" / ">99.9%" guards. Share is 0..1. */
export function formatPercentShare(share: number, locale?: string): string {
  const fmt = (percent: number) => {
    try {
      return new Intl.NumberFormat(locale, {
        style: "percent",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(percent / 100);
    } catch {
      return (Math.round(percent * 10) / 10).toFixed(1) + "%";
    }
  };
  const percent = share * 100;
  if (percent > 0 && percent < 0.1) return "<" + fmt(0.1);
  if (percent < 100 && percent > 99.9) return ">" + fmt(99.9);
  return fmt(percent);
}



// --- Chart math (ported from the original UsageProviderChart) ---
export const CHART_VIEW_WIDTH = 960;
export const CHART_VIEW_HEIGHT = 260;
export const CHART_PLOT_TOP = 8;

export function chartNiceScale(
  peak: number,
  count: number,
  minStep: number,
): { max: number; ticks: number[] } {
  if (peak <= 0) return { max: 0, ticks: [0] };
  const rawStep = peak / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step = Math.max(
    (normalized > 5 ? 10 : normalized > 2 ? 5 : normalized > 1 ? 2 : 1) * magnitude,
    minStep,
  );
  const max = Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step * 1e-6; value += step) ticks.push(value);
  return { max, ticks };
}

export function chartValueToY(value: number, max: number, height: number = CHART_VIEW_HEIGHT): number {
  return max === 0 ? height : height - (value / max) * (height - CHART_PLOT_TOP);
}

export interface ChartPoint {
  x: number;
  y: number;
}

function chartMonotoneTangents(points: readonly ChartPoint[]): number[] {
  const count = points.length;
  if (count < 2) return [0];
  const slopes: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    const dx = (points[index + 1]?.x ?? 0) - (points[index]?.x ?? 0);
    const dy = (points[index + 1]?.y ?? 0) - (points[index]?.y ?? 0);
    slopes.push(dx === 0 ? 0 : dy / dx);
  }
  const tangents: number[] = Array.from({ length: count }, () => 0);
  tangents[0] = slopes[0] ?? 0;
  tangents[count - 1] = slopes[count - 2] ?? 0;
  for (let index = 1; index < count - 1; index += 1) {
    const previous = slopes[index - 1] ?? 0;
    const next = slopes[index] ?? 0;
    tangents[index] = previous * next <= 0 ? 0 : (previous + next) / 2;
  }
  for (let index = 0; index < count - 1; index += 1) {
    const slope = slopes[index] ?? 0;
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      continue;
    }
    const a = (tangents[index] ?? 0) / slope;
    const b = (tangents[index + 1] ?? 0) / slope;
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[index] = scale * a * slope;
      tangents[index + 1] = scale * b * slope;
    }
  }
  return tangents;
}

export function chartSmoothPath(points: readonly ChartPoint[]): string {
  if (points.length < 2) return "";
  const tangents = chartMonotoneTangents(points);
  const first = points[0]!;
  let path = "M" + Math.round(first.x) + "," + Math.round(first.y);
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    const dx = to.x - from.x;
    const c1x = from.x + dx / 3;
    const c1y = from.y + ((tangents[index] ?? 0) * dx) / 3;
    const c2x = to.x - dx / 3;
    const c2y = to.y - ((tangents[index + 1] ?? 0) * dx) / 3;
    path +=
      " C" + Math.round(c1x) + "," + Math.round(c1y) + " " + Math.round(c2x) + "," + Math.round(c2y) + " " + Math.round(to.x) + "," + Math.round(to.y);
  }
  return path;
}
