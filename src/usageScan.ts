// Usage scan client: the environment server owns transcript scanning
// and LiteLLM pricing (source UsageService) and returns the contract
// UsageSummary; this module only adapts windows, merges per-environment
// summaries, and aggregates buckets for display. SSH environments are
// scanned by the server over ssh (it runs the broker remotely and
// prices/contracts the result, source: each environment's UsageService).

import { homedir } from "os";
import { spawn } from "process";
import { Storage } from "nsh";
import { fetchLiteLlmPrices } from "./agent";
import { loadProviderInstances, type EnvironmentRecord, type ProviderInstance } from "./persistence";
import { environmentFetch, environmentServerReady } from "./server";
import { execViaServer } from "./serverExec";

export const USAGE_PRICES_KEY = "t1code-nsh.usage-prices.v1";
export const USAGE_PRICE_OVERRIDES_KEY = "t1code-nsh.usage-price-overrides.v1";
const PRICES_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface ModelRates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface UsageContractBucket {
  day: string;
  hourStart?: string;
  provider: string;
  model: string;
  totals: {
    uncachedInputTokens: number;
    cachedInputTokens: number;
    cacheCreationTokens: number;
    outputTokens: number;
    reasoningTokens: number;
  };
  costUsd: number;
  cacheSavingsUsd: number;
  categoryCostUsd?: { input: number; cacheRead: number; cacheWrite: number; output: number };
  fastCostUsd?: number;
  ultrafastCostUsd?: number;
  speedPremiumUsd?: number;
  costSource: "providerReported" | "modelPriced" | "unpriced";
  records: number;
  unpricedRecords: number;
  unpricedTokens?: number;
  sessions: number;
}

export interface UsageContractSource {
  fingerprint: {
    hostId: string;
    provider: string;
    resolvedHomePath: string;
    volumeId: string;
    physicalSourceId?: string;
  };
  status: string;
  scannedFiles: number;
  skippedFiles: number;
  malformedRecords: number;
  distinctSessions: number;
  message: string | null;
  refreshing?: true;
}

export interface UsageContractPricing {
  status: string;
  source: string;
  fetchedAt: string | null;
  knownModels: number;
}

/** Wire summary (source packages/contracts usage.ts UsageSummary v6). */
export interface UsageSummary {
  contractVersion: number;
  readAt: string;
  timeZone: string;
  sinceDay: string;
  untilDay: string;
  buckets: UsageContractBucket[];
  sources: UsageContractSource[];
  pricing: UsageContractPricing;
  scanDurationMs: number;
  modelFilter?: unknown;
  accessRequests?: Array<{ instanceId: string; driver: string; provider: string; paths: string[] }>;
  revision?: string;
  notModified?: true;
}

export interface UsageWindow {
  startMs: number;
  untilMs: number;
  hourly: boolean;
  sinceDay: string;
  untilDay: string;
  timeZone: string;
  sinceTime: string;
  untilTime: string;
}

function localDayOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The page window as a contract input (built once per load so the
 * provisional and fresh reads share one exact window). */
export function usageWindowForDays(days: number, nowMs = Date.now()): UsageWindow {
  const untilMs = nowMs;
  const startMs = untilMs - days * 86400000;
  let timeZone = "UTC";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {}
  return {
    startMs,
    untilMs,
    hourly: days === 1,
    sinceDay: localDayOf(startMs),
    untilDay: localDayOf(untilMs),
    timeZone,
    sinceTime: new Date(startMs).toISOString(),
    untilTime: new Date(untilMs).toISOString(),
  };
}

export function bucketMsOf(bucket: UsageContractBucket): number {
  if (bucket.hourStart) return Date.parse(bucket.hourStart);
  return new Date(bucket.day + "T00:00:00").getTime();
}

export function summaryRefreshing(summary: UsageSummary | null | undefined): boolean {
  return Boolean(summary?.sources.some((s) => s.refreshing === true));
}
/** Pure: merge per-environment contract summaries (buckets and sources
 * concatenated; newest readAt/pricing wins; revision dropped because
 * the merged payload differs from any single server's). */
export function mergeUsageSummaries(
  summaries: readonly (UsageSummary | null | undefined)[],
): UsageSummary | null {
  const present = summaries.filter((s): s is UsageSummary => Boolean(s));
  if (!present.length) return null;
  const buckets = present.flatMap((s) => s.buckets).sort((x, y) => {
    if (x.day !== y.day) return x.day < y.day ? -1 : 1;
    const xh = x.hourStart ?? "";
    const yh = y.hourStart ?? "";
    if (xh !== yh) return xh < yh ? -1 : 1;
    if (x.provider !== y.provider) return x.provider < y.provider ? -1 : 1;
    return x.model < y.model ? -1 : x.model > y.model ? 1 : 0;
  });
  const pricing =
    [...present].sort((a, b) => (b.pricing.fetchedAt ?? "").localeCompare(a.pricing.fetchedAt ?? ""))[0]
      ?.pricing ?? present[0].pricing;
  return {
    contractVersion: present[0].contractVersion,
    readAt: [...present].sort((a, b) => b.readAt.localeCompare(a.readAt))[0].readAt,
    timeZone: present[0].timeZone,
    sinceDay: present.map((s) => s.sinceDay).sort()[0],
    untilDay: present.map((s) => s.untilDay).sort().at(-1) ?? present[0].untilDay,
    buckets,
    sources: present.flatMap((s) => s.sources),
    pricing,
    scanDurationMs: present.reduce((sum, s) => sum + s.scanDurationMs, 0),
    accessRequests: present.flatMap((s) => s.accessRequests ?? []),
  };
}

/** Driver -> usage provider kind for instance access states. */
const DRIVER_USAGE_PROVIDER: Record<string, string> = {
  claudeAgent: "claude",
  codex: "codex",
  grok: "grok",
  cursor: "cursor",
  opencode: "opencode",
  antigravity: "antigravity",
  pi: "pi",
  muse: "muse",
};

export interface UsageInstanceRef {
  instanceId: string;
  driver: string;
  provider: string;
  enabled: boolean;
  usageAccess: "allowed" | "denied" | null;
  cursorApiKey?: string;
}

/** Provider instances as access states for the server scan gate
 * (source usageInstances: enabled + usageAccess decide scanning). */
export function usageInstancesForScan(
  instances: readonly ProviderInstance[],
): UsageInstanceRef[] {
  const out: UsageInstanceRef[] = [];
  for (const inst of instances) {
    const provider = DRIVER_USAGE_PROVIDER[inst.driver];
    if (!provider) continue;
    const cursorEntry =
      provider === "cursor"
        ? inst.env.find((entry) => entry.name === "CURSOR_API_KEY" && entry.value.trim())
        : undefined;
    out.push({
      instanceId: inst.id,
      driver: inst.driver,
      provider,
      enabled: inst.enabled,
      usageAccess: inst.usageAccess,
      ...(cursorEntry ? { cursorApiKey: cursorEntry.value.trim() } : {}),
    });
  }
  return out;
}

export interface UsageEnvironmentScan {
  id: string;
  label: string;
  summary: UsageSummary | null;
  window: UsageWindow;
}

/** Scans this machine (server-owned) and every enabled SSH environment. */
export async function scanUsageEnvironments(
  days: number,
  environments: readonly EnvironmentRecord[],
  opts?: {
    window?: UsageWindow;
    provisional?: boolean;
    awaitRefresh?: boolean;
    maxStaleMs?: number;
    ifRevision?: string;
  },
): Promise<UsageEnvironmentScan[]> {
  const window = opts?.window ?? usageWindowForDays(days);
  const remotes = environments.filter((env) => env.kind === "ssh" && env.enabled);
  const instances = usageInstancesForScan(
    await loadProviderInstances().catch(() => []),
  );
  const [local, ...remote] = await Promise.all([
    runUsageScanViaServer(window, {
      provisional: opts?.provisional,
      awaitRefresh: opts?.awaitRefresh,
      maxStaleMs: opts?.maxStaleMs,
      ifRevision: opts?.ifRevision,
      instances,
    }),
    ...remotes.map((env) =>
      runUsageScanViaServer(window, {
        provisional: opts?.provisional,
        awaitRefresh: opts?.awaitRefresh,
        maxStaleMs: opts?.maxStaleMs,
        ifRevision: opts?.ifRevision,
        instances,
        ssh: {
          target: env.target,
          port: env.port,
          identityFile: env.identityFile,
        },
      }),
    ),
  ]);
  return [
    { id: "local", label: "This machine (local scan)", summary: local, window },
    ...remotes.map((env, index) => ({
      id: env.id,
      label: env.label,
      summary: remote[index] ?? null,
      window,
    })),
  ];
}

/** The environment server's contract scan; null when no server runs
 * (there is no client-side fallback: the server owns the history). */
export async function runUsageScanViaServer(
  window: UsageWindow,
  opts?: {
    provisional?: boolean;
    awaitRefresh?: boolean;
    maxStaleMs?: number;
    ifRevision?: string;
    ssh?: { target: string; port?: number; identityFile?: string };
    instances?: UsageInstanceRef[];
  },
): Promise<UsageSummary | null> {
  if (!environmentServerReady()) return null;
  const home = homedir() ?? "";
  const dirs = await resolveUsageDirs();
  const response = await environmentFetch("/api/usage/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      days: Math.max(1, Math.round((window.untilMs - window.startMs) / 86400000)),
      home,
      dirs,
      sinceDay: window.sinceDay,
      untilDay: window.untilDay,
      timeZone: window.timeZone,
      resolution: window.hourly ? "hour" : "day",
      sinceTime: window.sinceTime,
      untilTime: window.untilTime,
      startMs: window.startMs,
      untilMs: window.untilMs,
      ...(opts?.provisional ? { provisional: true } : {}),
      ...(opts?.awaitRefresh ? { awaitRefresh: true } : {}),
      ...(opts?.maxStaleMs !== undefined ? { maxStaleMs: opts.maxStaleMs } : {}),
      ...(opts?.ifRevision ? { ifRevision: opts.ifRevision } : {}),
      ...(opts?.ssh ? { ssh: opts.ssh } : {}),
      ...(opts?.instances ? { instances: opts.instances } : {}),
    }),
  });
  if (!response || !response.ok) return null;
  try {
    const payload = (await response.json()) as { ok?: boolean; result?: UsageSummary };
    return payload.ok && payload.result ? payload.result : null;
  } catch {
    return null;
  }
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
    // The login-shell environment is read in the server (it owns
    // execution); no client-side spawn.
    const result = await execViaServer({
      argv: [
        "/bin/zsh",
        "-lc",
        "printf 'CODEX_HOME=%s\\n' \"$CODEX_HOME\"; printf 'CLAUDE_CONFIG_DIR=%s\\n' \"$CLAUDE_CONFIG_DIR\"; printf 'OPENCODE_DATA_DIR=%s\\n' \"$OPENCODE_DATA_DIR\"; printf 'XDG_DATA_HOME=%s\\n' \"$XDG_DATA_HOME\"; printf 'MUSE_HOME=%s\\n' \"$MUSE_HOME\"; printf 'GROK_HOME=%s\\n' \"$GROK_HOME\"; printf 'CURSOR_API_KEY=%s\\n' \"$CURSOR_API_KEY\"; printf 'ANTIGRAVITY_DATA_DIR=%s\\n' \"$ANTIGRAVITY_DATA_DIR\"; true",
      ],
      timeoutMs: 8000,
    });
    const lines = (result?.stdout ?? "").split("\n");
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
  if (environmentServerReady()) {
    try {
      const response = await environmentFetch("/api/usage/overrides");
      if (response && response.ok) {
        const payload = (await response.json()) as { result?: { overrides?: unknown } };
        if (payload.result?.overrides) {
          return parsePriceOverrides(JSON.stringify(payload.result.overrides));
        }
      }
    } catch {}
  }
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
  if (environmentServerReady()) {
    try {
      await environmentFetch("/api/usage/overrides", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overrides: next }),
      });
    } catch {}
  }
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

function addContractBucket(totals: UsageTokenTotals, b: UsageContractBucket) {
  const t = b.totals;
  totals.input += t.uncachedInputTokens;
  totals.cachedInput += t.cachedInputTokens;
  totals.cacheWrite += t.cacheCreationTokens;
  totals.output += t.outputTokens;
  totals.processed +=
    t.uncachedInputTokens + t.cachedInputTokens + t.cacheCreationTokens + t.outputTokens;
  totals.costUsd += b.costUsd;
  totals.cacheSavingsUsd += b.cacheSavingsUsd;
  if (b.categoryCostUsd) {
    totals.costInput += b.categoryCostUsd.input;
    totals.costCacheRead += b.categoryCostUsd.cacheRead;
    totals.costCacheWrite += b.categoryCostUsd.cacheWrite;
    totals.costOutput += b.categoryCostUsd.output;
  }
  if (b.unpricedRecords > 0) totals.costKnown = false;
}

/** Aggregates a contract summary for display. Costs and sessions come
 * from the server buckets/sources verbatim; nothing is repriced here. */
export function aggregateUsage(
  summary: UsageSummary,
  hiddenProviders: ReadonlySet<string>,
): AggregatedUsage {
  const totals = emptyTotals();
  const byProvider = new Map<string, UsageProviderTotal>();
  const byModel = new Map<string, UsageModelTotal>();
  const bucketMap = new Map<number, UsageBucketPoint>();
  const sessionsByProvider = new Map<string, number>();
  for (const source of summary.sources) {
    const provider = source.fingerprint.provider;
    sessionsByProvider.set(
      provider,
      (sessionsByProvider.get(provider) ?? 0) + source.distinctSessions,
    );
  }
  const ensureProvider = (provider: string): UsageProviderTotal => {
    let pTotal = byProvider.get(provider);
    if (!pTotal) {
      pTotal = {
        ...emptyTotals(),
        provider,
        sessions: sessionsByProvider.get(provider) ?? 0,
      };
      byProvider.set(provider, pTotal);
    }
    return pTotal;
  };
  let totalRecords = 0;
  let totalUnpricedRecords = 0;
  for (const b of summary.buckets) {
    if (hiddenProviders.has(b.provider)) continue;
    const pTotal = ensureProvider(b.provider);
    addContractBucket(pTotal, b);
    addContractBucket(totals, b);
    const mk = b.provider + "\u0000" + b.model;
    let mTotal = byModel.get(mk);
    if (!mTotal) {
      mTotal = { ...emptyTotals(), provider: b.provider, model: b.model, records: 0, unpricedTokens: 0 };
      byModel.set(mk, mTotal);
    }
    addContractBucket(mTotal, b);
    mTotal.records += b.records;
    mTotal.unpricedTokens +=
      b.unpricedTokens ??
      (b.costSource === "unpriced"
        ? b.totals.uncachedInputTokens +
          b.totals.cachedInputTokens +
          b.totals.cacheCreationTokens +
          b.totals.outputTokens
        : 0);
    totalRecords += b.records;
    totalUnpricedRecords += b.unpricedRecords;
    const bucketMs = bucketMsOf(b);
    let point = bucketMap.get(bucketMs);
    if (!point) {
      point = { bucketMs, byProvider: {} };
      bucketMap.set(bucketMs, point);
    }
    const entry = point.byProvider[b.provider] ?? { cost: 0, tokens: 0 };
    entry.tokens +=
      b.totals.uncachedInputTokens +
      b.totals.cachedInputTokens +
      b.totals.cacheCreationTokens +
      b.totals.outputTokens;
    entry.cost += b.costUsd;
    point.byProvider[b.provider] = entry;
  }
  for (const source of summary.sources) {
    const provider = source.fingerprint.provider;
    if (!hiddenProviders.has(provider)) ensureProvider(provider);
  }
  // Providers without a matching source fall back to bucket sessions.
  for (const pTotal of byProvider.values()) {
    if (!sessionsByProvider.has(pTotal.provider)) {
      pTotal.sessions = summary.buckets
        .filter((b) => b.provider === pTotal.provider)
        .reduce((sum, b) => sum + b.sessions, 0);
    }
  }
  const sessionsTotal = [...byProvider.values()].reduce((sum, p) => sum + p.sessions, 0);
  return {
    totals,
    providers: [...byProvider.values()],
    models: [...byModel.values()],
    buckets: [...bucketMap.values()].sort((a, b) => a.bucketMs - b.bucketMs),
    sessions: sessionsTotal,
    unpricedShare: totalRecords > 0 ? totalUnpricedRecords / totalRecords : 0,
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
