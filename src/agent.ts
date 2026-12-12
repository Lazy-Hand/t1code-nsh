import { homedir } from "os";
import { readFile, writeFile } from "fs/promises";
import { platform, run, spawn } from "process";
import { signal, Storage } from "nsh";
import { t, type TranslationKey } from "./i18n";
import { DEFAULT_SNOOZE_PRESETS } from "./persistence";
import { remotePathResolveSnippet, shellQuote } from "./workspace";
import type { CustomModelDefinition, EnvironmentRecord, ScheduledTaskSchedule, SnoozePresetSetting } from "./persistence";
import type { Thread } from "./data";
import {
  cancelReplayTurn,
  clearReplayCancel,
  playReplayTurn,
  REPLAY_PROVIDER,
  resolveReplayPermission,
} from "./replay";

// Real OpenCode wiring (Milestone 1 of docs/PLAN.md).
//
// The original t1-code spawns `opencode serve` and talks HTTP to it
// (Basic auth `opencode:<password>` from OPENCODE_SERVER_PASSWORD in the
// child env). NSH's spawn has no env option, so the server is launched
// through a zsh wrapper that sets XDG_DATA_HOME + OPENCODE_SERVER_PASSWORD
// as shell assignments. The data dir is isolated under the app's own data
// dir (the user's main opencode DB may be a newer schema than the binary
// on PATH understands — observed with 1.19.6 vs a session_v2 DB); the
// existing auth.json is copied over best-effort. Everything here degrades
// to "unavailable" with a reason; App.tsx falls back to the demo reply so
// the shell never hangs on a missing binary.

export const OPENCODE_PORT = 14096;
export const OPENCODE_BASE_URL = `http://127.0.0.1:${OPENCODE_PORT}`;
// The serve port is assigned by the server (--port 0) and parsed from its
// listening line, because a previous app session's serve child can
// outlive it and keep holding the fixed port.
let serveBaseUrl = OPENCODE_BASE_URL;
let servePortLocked = false;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null
    ? (value as JsonRecord)
    : null;
}

/** `POST /session` may return the session directly or SDK-wrapped in `data`. */
export function extractSessionId(payload: unknown): string | null {
  const root = asRecord(payload);
  const direct = root?.id;
  if (typeof direct === "string" && direct) return direct;
  const wrapped = asRecord(root?.data)?.id;
  return typeof wrapped === "string" && wrapped ? wrapped : null;
}

/** Assistant text from a `POST /session/{id}/message` response's parts. */
export function parseAssistantText(payload: unknown): string {
  const root = asRecord(payload);
  const message = asRecord(root?.data) ?? root;
  const parts = message?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .map((part) => {
      const p = asRecord(part);
      return p?.type === "text" && typeof p.text === "string" ? p.text : "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function payloadError(payload: unknown): string | null {
  const root = asRecord(payload);
  const err = asRecord(root?.error ?? asRecord(root?.data)?.error);
  const message = err?.message ?? asRecord(err?.data)?.message;
  return typeof message === "string" && message ? message : null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Address + credentials + protocol major for one opencode serve
 * (local process or one SSH environment's tunneled serve). */
export interface ServeTarget {
  baseUrl: string;
  password: string;
  major: number | null;
}

function localServeTarget(): ServeTarget {
  return { baseUrl: serveBaseUrl, password: servePassword, major: serverMajor };
}

export function isServerV2For(target: ServeTarget): boolean {
  return (target.major ?? 1) >= 2;
}

async function fetchJson(
  path: string,
  init?: RequestInit,
  target?: ServeTarget,
): Promise<unknown> {
  const t = target ?? localServeTarget();
  const res = await fetch(`${t.baseUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(t.password
        ? { authorization: basicAuthHeader(t.password) }
        : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new Error(
      payloadError(payload) ?? `${path} failed: HTTP ${res.status}`,
    );
  }
  const err = payloadError(payload);
  if (err) throw new Error(err);
  return payload;
}

export type AgentAvailability =
  | { ok: true }
  | { ok: false; reason: string };

let serverChild: ReturnType<typeof spawn> | null = null;
let availability: AgentAvailability | null = null;
const sessionByThread = new Map<string, string>();
const lastRulesKeyBySession = new Map<string, string>();
let servePassword = "";

/** Basic auth header for the opencode server password (opencode:<password>). */
export function basicAuthHeader(password: string): string {
  return `Basic ${btoa(`opencode:${password}`)}`;
}

/** Isolated opencode data dir under the app data dir (see header note). */
function isolatedDataDir(): string {
  const proc = (globalThis as { process?: { dataDir?: string } }).process;
  const base =
    proc?.dataDir ||
    (safeHomedir()
      ? platform === "macos"
        ? `${safeHomedir()}/Library/Application Support/com.example.t1codensh`
        : `${safeHomedir()}/.local/share/t1code-nsh`
      : ".");
  return `${base}/opencode-data`;
}

function generateServePassword(): string {
  const hex = "0123456789abcdef";
  let out = Date.now().toString(36);
  while (out.length < 32) out += hex[Math.floor(Math.random() * 16)];
  return out;
}
// Last discovery attempt summary, surfaced in the unavailable reason so
// a screenshot alone can show which probe step failed and how.
let lastDiscoveryDetail = "not run";

/** Probe `opencode --version`, then spawn `serve` + health-poll. Cached. */
async function discoverOpenCodeBinary(): Promise<string | null> {
  if (binaryOverride) {
    const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
    const ok = await runQuiet(
      "/bin/zsh",
      ["-c", `[ -x ${q(binaryOverride)} ] && echo ${q(binaryOverride)}`],
      4000,
    );
    if (ok?.includes(binaryOverride)) {
      lastDiscoveryDetail = `override: ${binaryOverride}`;
      return binaryOverride;
    }
    lastDiscoveryDetail = `override-missing: ${binaryOverride}`;
  }
  // Fast path first: known CLI dirs only test files (no rc sourcing).
  const home = safeHomedir();
  const dirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(home ? [`${home}/.local/bin`, `${home}/.opencode/bin`] : []),
  ];
  const script = dirs
    .map((d) => `[ -x "${d}/opencode" ] && echo "${d}/opencode"`)
    .join("; ");
  const fromKnownDirs = await runQuiet("/bin/zsh", ["-c", script], 4000);
  const knownFound = fromKnownDirs
    ?.split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("/") && l.endsWith("/opencode"))
    .pop();
  lastDiscoveryDetail = `known-dirs: ${knownFound ?? "none"}`;
  if (knownFound) return knownFound;
  // Slow path: ask the login shell (its rc may add custom PATH entries).
  const fromLoginShell = await runQuiet(
    "/bin/zsh",
    ["-ilc", "command -v opencode"],
    10000,
  );
  lastDiscoveryDetail += `; login-shell: ${
    fromLoginShell ? fromLoginShell.trim().split("\n").pop() || "empty" : "failed"
  }`;
  return (
    fromLoginShell
      ?.split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("/") && l.endsWith("/opencode"))
      .pop() ?? null
  );
}

async function runQuiet(
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<string | null> {
  try {
    const { stdout } = await run(command, args, { timeoutMs });
    return stdout;
  } catch {
    return null;
  }
}

function safeHomedir(): string | null {
  try {
    return homedir() || null;
  } catch {
    return null;
  }
}

let serverMajor: number | null = null;

/** Parse an `opencode --version` output into a major version (dev builds = 2). */
export function parseServerMajor(versionOutput: string): number | null {
  if (versionOutput.includes("-dev")) return 2;
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(versionOutput);
  return m ? parseInt(m[1], 10) : null;
}

export function isServerV2(): boolean {
  return (serverMajor ?? 1) >= 2;
}

// Provider-instance serve config (Settings > Providers): the OpenCode
// instance's executable override and enable switch. Disabling stops the
// serve and makes ensureOpenCode report unavailable (demo/replay
// fallbacks take over in the UI, as with any unavailable binary).
let binaryOverride: string | null = null;
let serveEnabled = true;

export function applyServeConfig(cfg: {
  enabled: boolean;
  binary: string | null;
}): void {
  const bin = cfg.binary?.trim() ? cfg.binary.trim() : null;
  if (bin === binaryOverride && cfg.enabled === serveEnabled) return;
  binaryOverride = bin;
  serveEnabled = cfg.enabled;
  availability = null;
  stopOpenCodeServer();
}

export interface ProviderProbe {
  path: string | null;
  version: string | null;
  authenticated: boolean | null;
  authDetail: string | null;
  /** Latest published version (opencode/pi/fx/muse only, as original). */
  latestVersion?: string | null;
}

const KIND_BINS: Record<string, string> = {
  opencode: "opencode",
  claude: "claude",
  claudeAgent: "claude",
  codex: "codex",
  pi: "pi",
  antigravity: "agy",
  muse: "muse",
  fx: "fx",
  kiro: "kiro-cli",
  github: "gh",
  gitlab: "glab",
};

/** This computer's display name (original environment label for the
 * primary device, e.g. "lazyhand's MacBook Pro"), probed once at
 * startup via scutil/hostname; null until resolved. */
export const machineName = signal<string | null>(null);
export async function probeMachineName(): Promise<string | null> {
  const scutil = (await runQuiet("/usr/bin/scutil", ["--get", "ComputerName"], 3000))?.trim();
  if (scutil) return scutil;
  const host = (await runQuiet("/bin/hostname", [], 3000))?.trim().replace(/\.local$/, "");
  return host ? host : null;
}

/**
 * Detect a provider CLI: resolve its path (known dirs, then login shell,
 * like discoverOpenCodeBinary), read `--version`, and probe sign-in state
 * with the driver's own CLI (opencode auth list / claude auth status /
 * pi auth print-api-key). Instance env vars are exported in the login
 * shell script, mirroring the serve spawn wrapper.
 */
/** Absolute candidate paths for a provider CLI (known install dirs). */
export function providerBinaryCandidates(binName: string, home: string | null): string[] {
  const dirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    ...(home ? [`${home}/.local/bin`, `${home}/.bun/bin`, `${home}/.opencode/bin`, `${home}/bin`] : []),
  ];
  return dirs.map((d) => `${d}/${binName}`);
}

export async function probeProviderBinary(
  kind: string,
  executable: string,
  env: { name: string; value: string }[],
): Promise<ProviderProbe> {
  const probe: ProviderProbe = {
    path: null,
    version: null,
    authenticated: null,
    authDetail: null,
    latestVersion: null,
  };
  const binName = KIND_BINS[kind] ?? executable.trim();
  if (!binName) return probe;
  const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
  let path: string | null = null;
  if (binName.includes("/")) {
    const ok = await runQuiet(
      "/bin/zsh",
      ["-c", `[ -x ${q(binName)} ] && echo ${q(binName)}; true`],
      4000,
    );
    if (ok?.includes(binName)) path = binName;
  } else if (/^[A-Za-z0-9._+-]+$/.test(binName)) {
    // $HOME is expanded by zsh itself (it repopulates HOME from the
    // passwd entry even when the app environment lacks it), unlike an
    // interpolated homedir(). Scripts end with `true` so a missing
    // binary (non-zero test) never discards captured stdout.
    const dirs = [
      "$HOME/.local/bin",
      "$HOME/.bun/bin",
      "$HOME/.opencode/bin",
      "$HOME/bin",
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/usr/bin",
    ];
    const script =
      dirs.map((d) => `[ -x "${d}/${binName}" ] && echo "${d}/${binName}"`).join("; ") +
      "; true";
    const fromKnown = await runQuiet("/bin/zsh", ["-c", script], 4000);
    const lines = (fromKnown ?? "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("/") && l.endsWith(`/${binName}`));
    path = lines.pop() ?? null;
    if (!path) {
      // Login+interactive shell (user PATH lives in .zshrc); whence -p
      // resolves aliases (e.g. `agy` prints bare via command -v).
      for (const flags of ["-ilc", "-lc"]) {
        const fromLogin = await runQuiet(
          "/bin/zsh",
          [flags, `command -v ${binName}; whence -p ${binName}; true`],
          10000,
        );
        const found = (fromLogin ?? "")
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l.startsWith("/") && l.endsWith(`/${binName}`));
        if (found.length) {
          path = found[found.length - 1];
          break;
        }
      }
    }
    if (!path) {
      // Last resort: actually run `--version` at each candidate path.
      // Stat-based discovery can fail under the app sandbox even when
      // exec works (the serve spawn proves exec does), so a version
      // banner from the binary itself is the ground truth.
      for (const candidate of providerBinaryCandidates(binName, safeHomedir())) {
        const out = await runQuiet(
          "/bin/zsh",
          ["-c", `exec ${q(candidate)} --version`],
          8000,
        );
        if (out && /\d+\.\d+\.\d+/.exec(out)) {
          path = candidate;
          break;
        }
        if (out && out.trim().length > 0 && !out.includes("no such file")) {
          path = candidate;
          break;
        }
      }
    }
  }
  if (!path) return probe;
  probe.path = path;
  const envPrefix = env
    .filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name))
    .map((e) => `export ${e.name}=${q(e.value)}; `)
    .join("");
  const runCli = (args: string) =>
    runQuiet("/bin/zsh", ["-ilc", `${envPrefix}exec ${q(path!)} ${args}`], 15000);
  const versionOut = await runCli("--version");
  const vm = versionOut ? /\d+\.\d+\.\d+/.exec(versionOut) : null;
  if (vm) probe.version = vm[0];
  if (kind === "opencode") {
    const out = await runCli("auth list");
    if (out !== null) probe.authenticated = out.includes("stored");
  } else if (kind === "claude" || kind === "claudeAgent") {
    const out = await runCli("auth status");
    if (out) {
      try {
        const j = JSON.parse(out) as Record<string, unknown>;
        if (typeof j.loggedIn === "boolean") {
          probe.authenticated = j.loggedIn;
          if (
            j.loggedIn &&
            typeof j.apiProvider === "string" &&
            j.apiProvider !== "firstParty"
          ) {
            probe.authDetail = j.apiProvider;
          }
        }
      } catch {}
    }
  } else if (kind === "pi") {
    const out = await runCli("auth print-api-key");
    if (out !== null) {
      probe.authenticated = out.trim().length > 0;
      if (probe.authenticated) probe.authDetail = "pi";
    }
  } else if (kind === "codex") {
    const out = await runCli("login status");
    if (out !== null) {
      probe.authenticated = /logged in/i.test(out) && !/not logged/i.test(out);
    }
  } else if (kind === "github" || kind === "gitlab") {
    // gh/glab auth status exits non-zero and prints guidance when signed out.
    const out = await runCli("auth status");
    if (out !== null) {
      probe.authenticated = /logged in/i.test(out);
    }
  }
  // antigravity/fx/kiro/acpRegistry: version-only probes (no cheap,
  // stable auth-status command wired; status shows Enabled/Not installed).
  if (probe.version && probe.path) {
    probe.latestVersion = await probeLatestVersion(kind, probe.version, env);
  }
  return probe;
}

/**
 * Latest published version for the four drivers the original enriches
 * with a version advisory (provider-opencode/pi/fx/muse drivers):
 * npm registry for opencode (by generation package) and pi,
 * releases.fx.sh for fx, the muse channel manifest for muse. NSH app
 * fetch is loopback-only, so lookups ride the same granted zsh spawn
 * as binary discovery. Any failure settles on null (advisory hidden).
 */
async function probeLatestVersion(
  kind: string,
  version: string,
  env: { name: string; value: string }[],
): Promise<string | null> {
  const curl = (url: string) =>
    runQuiet("/bin/zsh", ["-c", "curl -fsSL --max-time 4 '" + url + "'; true"], 6000);
  const semverOf = (text: string | null) => {
    if (!text) return null;
    const m = /\d+\.\d+\.\d+/.exec(text);
    return m ? m[0] : null;
  };
  if (kind === "opencode") {
    const major = Number.parseInt(version, 10);
    const pkg = Number.isFinite(major) && major >= 2 ? "@opencode/cli" : "opencode-ai";
    const out = await curl("https://registry.npmjs.org/" + pkg + "/latest");
    try {
      const j = out ? (JSON.parse(out) as Record<string, unknown>) : null;
      return typeof j?.version === "string" ? semverOf(j.version) : null;
    } catch {
      return null;
    }
  }
  if (kind === "pi") {
    const out = await curl("https://registry.npmjs.org/@earendil-works%2Fpi-coding-agent/latest");
    try {
      const j = out ? (JSON.parse(out) as Record<string, unknown>) : null;
      return typeof j?.version === "string" ? semverOf(j.version) : null;
    } catch {
      return null;
    }
  }
  if (kind === "fx") {
    const out = await curl("https://releases.fx.sh/latest.txt");
    return out ? (out.trim().match(/^v?(\d+\.\d+\.\d+)$/)?.[1] ?? null) : null;
  }
  if (kind === "muse") {
    const channel = env.find((e) => e.name === "MUSE_CHANNEL")?.value ?? "muse-stable";
    if (channel !== "muse-stable" && channel !== "muse-canary") return null;
    const out = await curl("https://api.meta.ai/muse-code/channels/" + channel);
    if (!out) return null;
    try {
      const j = JSON.parse(out) as Record<string, unknown>;
      const v = typeof j.version === "string" ? j.version : null;
      return v ? (v.match(/\b\d+\.\d+\.\d+-R\d+(?:\.\d+)?\b/)?.[0] ?? semverOf(v)) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Numeric semver compare (-1/0/1); prerelease sorts before release. */
export function compareSemverVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.replace(/^v/, "").split("-", 2);
    return { parts: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre: pre ?? null };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.parts[i] ?? 0) - (pb.parts[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  const as = pa.pre.split(".");
  const bs = (pb.pre ?? "").split(".");
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const x = as[i];
    const y = bs[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x) ? Number(x) : null;
    const yn = /^\d+$/.test(y) ? Number(y) : null;
    if (xn !== null && yn !== null) {
      if (xn !== yn) return xn < yn ? -1 : 1;
    } else if (xn !== null || yn !== null) {
      return xn !== null ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

const MUSE_REVISION = /-R\d+(?:\.\d+)?$/;
function comparableMuseVersion(version: string): string {
  return version.replace(/-R(\d+)(?:\.(\d+))?$/, "-release.$1.$2").replace(/\.$/, ".0");
}
function compareMuseVersions(current: string, latest: string): number {
  return MUSE_REVISION.test(current) === MUSE_REVISION.test(latest)
    ? compareSemverVersions(comparableMuseVersion(current), comparableMuseVersion(latest))
    : compareSemverVersions(current.replace(MUSE_REVISION, ""), latest.replace(MUSE_REVISION, ""));
}

/**
 * Version-advisory presentation subset (original
 * getProviderVersionAdvisoryPresentation over the server snapshot):
 * only "Update available" is derived — NSH performs no install-method
 * detection, so the detail is always the manual-update message and no
 * run-update action is offered. Non-enriched drivers always null.
 */
export function providerVersionAdvisory(
  inst: { enabled: boolean; driver: string },
  pr: { path: string | null; version: string | null; latestVersion?: string | null } | null | undefined,
): { title: string; detail: string; latestVersion: string } | null {
  if (!inst.enabled || !pr?.path || !pr.version || !pr.latestVersion) return null;
  if (!["opencode", "pi", "fx", "muse"].includes(inst.driver)) return null;
  const cmp =
    inst.driver === "muse"
      ? compareMuseVersions(pr.version, pr.latestVersion)
      : compareSemverVersions(pr.version, pr.latestVersion);
  if (cmp >= 0) return null;
  return {
    title: t("Update available"),
    detail: t(
      "Version %{version} is out. T3 Code runs %{path}; update it with the app or tool that installed it.",
      { version: pr.latestVersion, path: pr.path },
    ),
    latestVersion: pr.latestVersion,
  };
}

/** Port of getProviderVersionLabel (original providerStatus.ts). */
export function getProviderVersionLabel(version: string | null | undefined): string | null {
  if (!version) return null;
  const antigravity = /^agy_acp_server_(\d{4})(\d{2})(\d{2})_\d+(?:_(\w+))?$/.exec(version);
  if (antigravity) {
    const [, year, month, day, candidate] = antigravity;
    return `${year}-${month}-${day}${candidate ? ` ${candidate}` : ""}`;
  }
  return /^\d/.test(version) ? `v${version}` : version;
}

/**
 * Model list for a text generator endpoint (original
 * checkTextGeneratorConfig / useTextGeneratorModels server RPCs):
 * GET {baseUrl}/models over the granted zsh spawn (app fetch is
 * loopback-only), key passed via env so it stays out of argv.
 * Returns null on any failure (unreachable, non-2xx, bad payload).
 */
export async function listTextGeneratorModels(
  baseUrl: string,
  apiKey: string,
  kind: string,
): Promise<{ id: string; name: string }[] | null> {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (!base) return null;
  const q = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
  const authHeader =
    kind === "anthropic"
      ? '-H "x-api-key: $TG_API_KEY" -H "anthropic-version: 2023-06-01"'
      : apiKey
        ? '-H "Authorization: Bearer $TG_API_KEY"'
        : "";
  const script =
    "export TG_API_KEY=" + q(apiKey) + "; curl -fsSL --max-time 10 " + authHeader + " " + q(base + "/models") + "; true";
  const out = await runQuiet("/bin/zsh", ["-c", script], 15000);
  if (!out) return null;
  try {
    const j = JSON.parse(out) as Record<string, unknown>;
    const data = Array.isArray(j.data) ? j.data : [];
    const models: { id: string; name: string }[] = [];
    for (const m of data) {
      const r = (typeof m === "object" && m !== null ? m : {}) as Record<string, unknown>;
      const id = typeof r.id === "string" ? r.id : "";
      if (!id) continue;
      models.push({ id, name: typeof r.name === "string" && r.name ? r.name : id });
    }
    return models;
  } catch {
    return null;
  }
}
export type ProviderStatusKey = "disabled" | "error" | "neutral" | "ready" | "warning";

/**
 * Port of getProviderSummary (original providerStatus.ts) over an NSH
 * probe result: headline + optional detail + status dot key.
 */
export function summarizeProviderStatus(
  inst: { enabled: boolean; driver: string },
  pr: ProviderProbe | null | undefined,
): { key: ProviderStatusKey; headline: string; detail: string | null } {
  if (!inst.enabled) {
    return {
      key: "disabled",
      headline: t("Disabled"),
      detail:
        pr && !pr.path
          ? t("CLI not detected on PATH.")
          : t("This provider is installed but disabled for new sessions in T3 Code."),
    };
  }
  if (!pr) {
    return {
      key: "warning",
      headline: t("Checking provider status"),
      detail: t("Probing the CLI on this device."),
    };
  }
  if (!pr.path) {
    return { key: "error", headline: t("Not found"), detail: t("CLI not detected on PATH.") };
  }
  const authLabel =
    pr.authDetail === "customEndpoint"
      ? t("Custom API endpoint")
      : (pr.authDetail ?? null);
  if (pr.authenticated === false) {
    return {
      key: "warning",
      headline: authLabel
        ? t("Not authenticated · %{method}", { method: authLabel })
        : t("Not authenticated"),
      detail: null,
    };
  }
  if (inst.driver === "antigravity" && pr.authenticated === null) {
    return { key: "neutral", headline: t("Installed · Sign-in not checked"), detail: null };
  }
  if (pr.authenticated === true) {
    return {
      key: "ready",
      headline: authLabel
        ? t("Authenticated · %{method}", { method: authLabel })
        : t("Authenticated"),
      detail: null,
    };
  }
  return { key: "ready", headline: t("Available"), detail: null };
}


// Pi provider transport (packages/provider-pi rpc.ts protocol): one
// long-lived `pi --mode rpc` child per thread over a login-shell wrapper
// (PATH + instance env), JSONL commands out, events in. Tool execution
// is not approval-gated in this transport (deviation recorded in PLAN).
interface PiSession {
  child: ReturnType<typeof spawn>;
  pending: Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >;
  listeners: Array<(ev: JsonRecord) => void>;
  models: { provider: string; id: string }[] | null;
  dead: boolean;
}
const piSessions = new Map<string, PiSession>();
const PI_THINKING_LEVELS = new Set([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
const PI_THINKING_ORDER = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];
let piRpcSeq = 0;

function piSend(session: PiSession, record: JsonRecord): void {
  try {
    session.child.write(JSON.stringify(record) + "\n");
  } catch {}
}

export function parsePiRpcLine(line: string): JsonRecord | null {
  try {
    return asRecord(JSON.parse(line.trim()));
  } catch {
    return null;
  }
}

/** Port of findReportedPiModel/resolvePiModelSlug (provider-pi rpc.ts). */
export function resolvePiModelPair(
  slug: string,
  models: { provider: string; id: string }[] | null,
): { provider: string; modelId: string } | null {
  if (models) {
    for (const m of models) {
      if (`${m.provider}/${m.id}` === slug)
        return { provider: m.provider, modelId: m.id };
    }
  }
  const i = slug.indexOf("/");
  if (i <= 0 || i === slug.length - 1) return null;
  return { provider: slug.slice(0, i), modelId: slug.slice(i + 1) };
}

/** Parse `pi --list-models` table rows (provider model context ...). */
export function parsePiListModels(
  text: string,
): { provider: string; id: string }[] {
  const out: { provider: string; id: string }[] = [];
  for (const line of text.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === "provider") continue;
    out.push({ provider: cols[0], id: cols[1] });
  }
  return out;
}

function piContentText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => {
      const r = asRecord(c);
      return r?.type === "text" && typeof r.text === "string" ? r.text : "";
    })
    .join("");
}

/** Map a pi tool_execution event to a timeline tool part. */
export function piToolPartFromEvent(ev: JsonRecord): StreamToolPart | null {
  const type = ev.type;
  if (
    type !== "tool_execution_start" &&
    type !== "tool_execution_update" &&
    type !== "tool_execution_end"
  )
    return null;
  const id = typeof ev.toolCallId === "string" ? ev.toolCallId : null;
  if (!id) return null;
  const name = typeof ev.toolName === "string" ? ev.toolName : "tool";
  const detail = toolInputDetail(ev.args);
  const result = type === "tool_execution_end" ? ev.result : ev.partialResult;
  const outputRaw = result ? piContentText(asRecord(result)?.content) : "";
  const output =
    outputRaw.length > 6000 ? outputRaw.slice(0, 6000) : outputRaw;
  return {
    id,
    label: name,
    tool: name,
    text:
      type === "tool_execution_end"
        ? ev.isError === true
          ? "failed"
          : "completed"
        : "running",
    ...(detail ? { detail } : {}),
    ...(output ? { output } : {}),
  };
}

function piRequest(
  session: PiSession,
  record: JsonRecord,
  timeoutMs = 30000,
): Promise<unknown> {
  const id = `ns${++piRpcSeq}-${Date.now().toString(36)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(id);
      reject(new Error(`pi rpc ${String(record.type)} timed out`));
    }, timeoutMs);
    session.pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    piSend(session, { ...record, id });
  });
}

async function ensurePiSession(
  threadKey: string,
  opts: StreamOptions,
): Promise<PiSession> {
  const existing = piSessions.get(threadKey);
  if (existing && !existing.dead) return existing;
  const bin = (opts.piExecutable ?? "").trim() || "pi";
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  const envPrefix = (opts.piEnv ?? [])
    .filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name))
    .map((e) => `export ${e.name}=${q(e.value)}; `)
    .join("");
  const home = safeHomedir();
  const cwdRaw = opts.workspace ?? "";
  const cwd = cwdRaw
    ? cwdRaw === "~"
      ? (home ?? undefined)
      : cwdRaw.startsWith("~/") && home
        ? `${home}/${cwdRaw.slice(2)}`
        : cwdRaw
    : undefined;
  const launchArgs = (opts.piLaunchArgs ?? "").trim();
  const piScript = `${envPrefix}exec ${q(bin)} --mode rpc${launchArgs ? ` ${launchArgs}` : ""}`;
  const child = opts.env
    ? spawn(SSH_BINARY, sshRemoteCommandArgs(opts.env, piScript, cwdRaw || undefined), {
        stdin: "pipe",
        lines: true,
      })
    : spawn("/bin/zsh", ["-ilc", piScript], {
        stdin: "pipe",
        lines: true,
        ...(cwd ? { cwd } : {}),
      });
  const session: PiSession = {
    child,
    pending: new Map(),
    listeners: [],
    models: null,
    dead: false,
  };
  piSessions.set(threadKey, session);
  child.on("stdout", (line: string) => {
    const ev = parsePiRpcLine(line);
    if (!ev) return;
    if (ev.type === "response" && typeof ev.id === "string") {
      const p = session.pending.get(ev.id);
      if (p) {
        session.pending.delete(ev.id);
        if (ev.success === false) {
          p.reject(new Error(`pi rpc ${String(ev.command)} failed`));
        } else {
          p.resolve(ev.data);
        }
      }
      return;
    }
    for (const fn of [...session.listeners]) {
      try {
        fn(ev);
      } catch {}
    }
  });
  child.on("exit", (r: { code?: number | null }) => {
    session.dead = true;
    piSessions.delete(threadKey);
    const err = new Error(`pi exited (code ${r.code ?? "?"})`);
    for (const p of session.pending.values()) p.reject(err);
    session.pending.clear();
  });
  try {
    const data = asRecord(
      await piRequest(session, { type: "get_available_models" }),
    );
    const models = data?.models;
    if (Array.isArray(models)) {
      session.models = models
        .map((m) => {
          const r = asRecord(m);
          return {
            provider: typeof r?.provider === "string" ? r.provider : "",
            id: typeof r?.id === "string" ? r.id : "",
          };
        })
        .filter((m) => m.provider && m.id);
    }
  } catch {}
  return session;
}

function waitPiAgentEnd(session: PiSession, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const fn = (ev: JsonRecord) => {
      if (ev.type === "agent_end") {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      session.listeners = session.listeners.filter((f) => f !== fn);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("pi agent_end timed out"));
    }, ms);
    session.listeners.push(fn);
  });
}

async function piPromptStreaming(
  threadKey: string,
  text: string,
  handlers: StreamHandlers,
  opts: StreamOptions = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const session = await ensurePiSession(threadKey, opts);
  if (opts.model?.providerID === "pi" && opts.model.modelID) {
    const pair = resolvePiModelPair(opts.model.modelID, session.models);
    if (pair) {
      await piRequest(session, {
        type: "set_model",
        provider: pair.provider,
        modelId: pair.modelId,
      }).catch(() => {});
    }
  }
  const piEffort = opts.model?.effort;
  if (
    piEffort &&
    piEffort !== "default" &&
    PI_THINKING_LEVELS.has(piEffort)
  ) {
    await piRequest(session, {
      type: "set_thinking_level",
      level: piEffort,
    }).catch(() => {});
  }
  const atts = opts.attachments ?? [];
  const bareCmd = atts.length === 0 ? parseSlashCommand(text) : null;
  if (bareCmd?.name === "compact") {
    await piRequest(session, {
      type: "compact",
      ...(bareCmd.args ? { customInstructions: bareCmd.args } : {}),
    }).catch(() => {});
    await waitPiAgentEnd(session, 30000).catch(() => {});
    return t("Conversation compacted");
  }
  let message = text;
  const images: { type: string; data: string; mimeType: string }[] = [];
  for (const a of atts) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    if (IMAGE_MIMES.has(mime) && a.dataUrl) {
      images.push({
        type: "image",
        data: a.dataUrl.slice(a.dataUrl.indexOf(",") + 1),
        mimeType: mime,
      });
    } else if (a.textContent) {
      const content =
        a.textContent.length > 200_000
          ? a.textContent.slice(0, 200_000) + "\n\u2026 (truncated)"
          : a.textContent;
      message += `\n\n[Attached file: ${a.name}]\n${content}`;
    }
  }
  const segments: string[] = [];
  let curText = "";
  let curThink = "";
  let sawText = false;
  let failure: string | null = null;
  const emitText = () => {
    const full = [...segments, ...(curText ? [curText] : [])].join("\n");
    if (full) handlers.onText(full);
  };
  return await new Promise<string>((resolve, reject) => {
    let settled = false;
    const removeListener = () => {
      session.listeners = session.listeners.filter((f) => f !== listener);
    };
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      removeListener();
      if (err) reject(err);
      else resolve([...segments, ...(curText ? [curText] : [])].join("\n"));
    };
    const timer = setTimeout(() => {
      piSend(session, { type: "abort" });
      finish(new Error("pi streaming timed out waiting for the assistant reply"));
    }, timeoutMs);
    const listener = (ev: JsonRecord) => {
      switch (ev.type) {
        case "message_start": {
          if (asRecord(ev.message)?.role === "assistant") {
            curText = "";
            curThink = "";
          }
          break;
        }
        case "message_update": {
          const ame = asRecord(ev.assistantMessageEvent);
          const d = typeof ame?.delta === "string" ? ame.delta : "";
          if (ame?.type === "text_delta" && d) {
            curText += d;
            sawText = true;
            emitText();
          } else if (ame?.type === "thinking_delta" && d) {
            curThink += d;
            if (!sawText) handlers.onReasoning?.(curThink);
          }
          break;
        }
        case "message_end": {
          const m = asRecord(ev.message);
          if (m?.role === "assistant") {
            const ft = piContentText(m.content);
            if (ft) {
              segments.push(ft);
              curText = "";
            }
            if (typeof m.errorMessage === "string") failure = m.errorMessage;
          }
          break;
        }
        case "tool_execution_start":
        case "tool_execution_update":
        case "tool_execution_end": {
          const part = piToolPartFromEvent(ev);
          if (part) handlers.onTool(part);
          break;
        }
        case "agent_end": {
          finish(
            failure && segments.length === 0 && !curText
              ? new Error(failure)
              : undefined,
          );
          break;
        }
      }
    };
    session.listeners.push(listener);
    piRequest(session, {
      type: "prompt",
      message,
      ...(images.length ? { images } : {}),
    }).catch((e) => finish(e instanceof Error ? e : new Error(String(e))));
  });
}

/** Pi models + thinking levels via a short-lived RPC discovery. */
async function fetchPiModelsViaRpc(
  path: string,
): Promise<ProviderEntry["models"] | null> {
  return await new Promise((resolve) => {
    let done = false;
    let child: ReturnType<typeof spawn> | null = null;
    const finish = (v: ProviderEntry["models"] | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        child?.kill();
      } catch {}
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 20000);
    try {
      const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
      child = spawn("/bin/zsh", ["-ilc", `exec ${q(path)} --mode rpc`], {
        stdin: "pipe",
        lines: true,
      });
      child.on("stdout", (line: string) => {
        const ev = parsePiRpcLine(line);
        if (ev?.type !== "response" || ev.id !== "cat") return;
        const models = asRecord(ev.data)?.models;
        if (!Array.isArray(models)) {
          finish(null);
          return;
        }
        const out: ProviderEntry["models"] = [];
        for (const m of models) {
          const r = asRecord(m);
          const provider = typeof r?.provider === "string" ? r.provider : "";
          const id = typeof r?.id === "string" ? r.id : "";
          if (!provider || !id) continue;
          const map = asRecord(r?.thinkingLevelMap);
          const efforts = PI_THINKING_ORDER.filter((lvl) => map?.[lvl] != null);
          out.push({
            id: `${provider}/${id}`,
            label: typeof r?.name === "string" && r.name ? r.name : id,
            ...(efforts.length ? { efforts } : {}),
          });
        }
        finish(out.length ? out : null);
      });
      child.on("exit", () => finish(null));
      child.write(JSON.stringify({ type: "get_available_models", id: "cat" }) + "\n");
    } catch {
      finish(null);
    }
  });
}

/** Pi catalog entry (merged into the picker): RPC discovery with a
 * `pi --list-models` fallback (no thinking levels from the table). */
export async function fetchPiCatalogEntry(): Promise<ProviderEntry | null> {
  try {
    const pr = await probeProviderBinary("pi", "", []);
    if (!pr.path) return null;
    const rpcModels = await fetchPiModelsViaRpc(pr.path);
    if (rpcModels?.length) {
      return { id: "pi", name: "Pi", models: rpcModels };
    }
    const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
    const out = await runQuiet(
      "/bin/zsh",
      ["-ilc", `exec ${q(pr.path)} --list-models`],
      25000,
    );
    const models = parsePiListModels(out ?? "");
    if (!models.length) return null;
    return {
      id: "pi",
      name: "Pi",
      models: models.map((m) => ({
        id: `${m.provider}/${m.id}`,
        label: m.id,
      })),
    };
  } catch {
    return null;
  }
}

export async function withPiProvider(
  catalog: ModelCatalog,
): Promise<ModelCatalog> {
  const entry = await fetchPiCatalogEntry();
  if (!entry) return catalog;
  return {
    ...catalog,
    providers: [...catalog.providers.filter((p) => p.id !== "pi"), entry],
    connected: [...catalog.connected.filter((c) => c !== "pi"), "pi"],
  };
}

let ensureInFlight: Promise<AgentAvailability> | null = null;

export function ensureOpenCode(env?: EnvironmentRecord): Promise<AgentAvailability> {
  if (env) {
    const rec = remoteServeRecord(env);
    if (rec.availability?.ok) return Promise.resolve(rec.availability);
    rec.availability = null;
    if (!rec.inFlight) {
      rec.inFlight = ensureRemoteServeInner(env).then((result) => {
        rec.inFlight = null;
        return result;
      });
    }
    return rec.inFlight;
  }
  if (availability) return Promise.resolve(availability);
  if (!ensureInFlight) {
    ensureInFlight = ensureOpenCodeInner().then((result) => {
      ensureInFlight = null;
      return result;
    });
  }
  return ensureInFlight;
}

async function ensureOpenCodeInner(): Promise<AgentAvailability> {
  // Binary discovery mirrors the original desktop shell-environment
  // probe: ask the login shell (`command -v`), then check the known
  // CLI dirs. (The Rust Binaries module does the same in-process and is
  // unit-tested, but importing t1code-nsh-native from the TS bundle
  // currently breaks module loading on the macOS dev host — headless
  // works — so the bundle does not import it; see AGENTS.md.)
  if (!serveEnabled) {
    availability = {
      ok: false,
      reason: "opencode provider disabled in Settings",
    };
    return availability;
  }
  const binary = (await discoverOpenCodeBinary()) ?? "opencode";
  try {
    const versionOut = await run(binary, ["--version"], { timeoutMs: 5000 });
    serverMajor = parseServerMajor(versionOut.stdout + versionOut.stderr);
  } catch (e) {
    // A custom executable path may not be in process.execute grants;
    // probe through the granted login shell instead.
    const alt = await runQuiet(
      "/bin/zsh",
      ["-c", `"${binary.replace(/"/g, '\"')}" --version`],
      8000,
    );
    if (alt) {
      serverMajor = parseServerMajor(alt);
    } else {
      availability = {
        ok: false,
        reason: `opencode binary unavailable (${errorText(e)}; discovery: ${lastDiscoveryDetail})`,
      };
      return availability;
    }
  }
  try {
    servePassword = generateServePassword();
    servePortLocked = false;
    serveBaseUrl = OPENCODE_BASE_URL;
    const isoData = isolatedDataDir();
    const home = safeHomedir();
    const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
    const pidFile = `${isoData}/opencode.pid`;
    const killStale = `[ -f ${q(pidFile)} ] && kill $(cat ${q(pidFile)}) 2>/dev/null && /bin/sleep 1; `;
    // OpenCode v2 stores provider auth & connections in ~/.local/share/opencode/opencode.db
    // (there is no auth.json); overriding XDG_DATA_HOME to an empty isolated dir blinds v2
    // to connected providers and drops the catalog to only free built-in models. Only isolate
    // XDG_DATA_HOME for legacy 1.x binaries that cannot read a v2 DB.
    const v2 = isServerV2();
    const copyAuth =
      !v2 && home
        ? `[ -f ${q(`${home}/.local/share/opencode/auth.json`)} ] && [ ! -f ${q(`${isoData}/opencode/auth.json`)} ] && cp ${q(`${home}/.local/share/opencode/auth.json`)} ${q(`${isoData}/opencode/auth.json`)}; `
        : "";
    const envExport = v2
      ? `export OPENCODE_SERVER_PASSWORD=${q(servePassword)}`
      : `export XDG_DATA_HOME=${q(isoData)} OPENCODE_SERVER_PASSWORD=${q(servePassword)}`;
    const serveScript =
      `mkdir -p ${q(`${isoData}/opencode`)}; ${killStale}${copyAuth}` +
      `echo $$ > ${q(pidFile)}; ` +
      `${envExport}; exec ${q(binary)} serve --hostname 127.0.0.1 --port 0 --print-logs`;
    serverChild = spawn("/bin/zsh", ["-c", serveScript], { lines: true });
    // Capture serve output so a startup crash (e.g. an incompatible
    // opencode data DB) surfaces its own message instead of a bare
    // connect failure, and fail fast when the child exits.
    const serveOutput: string[] = [];
    let exitInfo: string | null = null;
    const note = (line: string) => {
      serveOutput.push(line);
      if (serveOutput.length > 12) serveOutput.shift();
      // Only the listening line sets the port, and only once: later log
      // lines may mention other local ports and must not retarget us.
      if (!servePortLocked && /listening/i.test(line)) {
        const m = /127\.0\.0\.1:(\d+)/.exec(line);
        if (m) {
          serveBaseUrl = `http://127.0.0.1:${m[1]}`;
          servePortLocked = true;
        }
      }
    };
    serverChild.on("stdout", note);
    serverChild.on("stderr", note);
    serverChild.on("exit", (r) => {
      exitInfo = `exit code=${r.code ?? "null"} signal=${r.signal ?? "null"}`;
    });
    let lastError = "health check timed out";
    const healthPath = isServerV2() ? "/api/provider" : "/global/health";
    // 30s budget before the port is known: a cold first boot (fresh
    // isolated DB: migrations + catalog warm-up) can take well over
    // the old 10s window. Once the listening line locks the port,
    // give the endpoint a few seconds, then fail fast.
    let failuresAfterLock = 0;
    for (let i = 0; i < 120; i++) {
      if (exitInfo) break;
      try {
        const payload = await fetchJson(healthPath);
        if (isServerV2() && !Array.isArray(asRecord(payload)?.data)) {
          throw new Error("v2 health payload unexpected");
        }
        availability = { ok: true };
        return availability;
      } catch (e) {
        lastError = errorText(e);
        if (servePortLocked) {
          failuresAfterLock++;
          if (failuresAfterLock >= 12) break;
        }
        await delay(250);
      }
    }
    const tail = serveOutput.join(" ").replace(/\s+/g, " ").trim().slice(-300);
    throw new Error(
      exitInfo
        ? `${exitInfo}${tail ? `: ${tail}` : ""}`
        : `${lastError} at ${serveBaseUrl}${tail ? `; serve output: ${tail}` : ""}`,
    );
  } catch (e) {
    availability = {
      ok: false,
      reason: `opencode serve unavailable (${errorText(e)})`,
    };
    return availability;
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) {
    const code = (e as Error & { code?: string }).code;
    return code ? `${e.message} [${code}]` : e.message;
  }
  return String(e);
}

// ---------------------------------------------------------------------------
// Stdio transports: ACP (generic), Codex app-server, Claude stream-json.
// Sources: packages/provider-acp (AcpSessionRuntime.ts initialize/session/
// new/prompt shapes, clientCapabilities), provider-fx acpSupport.ts
// (`fx acp`), provider-kiro acpSupport.ts KIRO_ACP_ARGS, provider-acp-
// registry (agentId distributions; only locally-verified specs ship),
// effect-codex-app-server (protocol.ts NDJSON framing, _generated schema),
// ClaudeAdapterV2 + Agent SDK spawn args (--permission-prompt-tool=stdio
// control protocol). Live-verified against agy 1.5.27 / omp 19.4.9 /
// claude 2.1.337 with throwaway probes (see docs/PLAN.md).
// ---------------------------------------------------------------------------

function expandWorkspaceCwd(workspace?: string): string | undefined {
  const raw = workspace ?? "";
  if (!raw) return undefined;
  const home = safeHomedir();
  if (raw === "~") return home ?? undefined;
  if (raw.startsWith("~/") && home) return `${home}/${raw.slice(2)}`;
  return raw;
}

function shellEnvPrefix(env?: { name: string; value: string }[]): string {
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  return (env ?? [])
    .filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name))
    .map((e) => `export ${e.name}=${q(e.value)}; `)
    .join("");
}

function spawnStdioShell(
  bin: string,
  args: string[],
  inst: ProviderInstanceOptions | null | undefined,
  workspace?: string,
  env?: EnvironmentRecord,
): ReturnType<typeof spawn> {
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  const parts = [q(bin), ...args];
  const extra = (inst?.launchArgs ?? "").trim();
  if (extra) parts.push(extra);
  const script = `${shellEnvPrefix(inst?.env)}exec ${parts.join(" ")}`;
  if (env) {
    // Remote stdio driver: same login-shell script over ssh stdin/stdout
    // pipes; cwd stays a remote path (tilde resolved remotely).
    return spawn(SSH_BINARY, sshRemoteCommandArgs(env, script, workspace), {
      stdin: "pipe",
      lines: true,
    });
  }
  const cwd = expandWorkspaceCwd(workspace);
  return spawn("/bin/zsh", ["-ilc", script], {
    stdin: "pipe",
    lines: true,
    ...(cwd ? { cwd } : {}),
  });
}

function instanceOf(opts: StreamOptions): ProviderInstanceOptions | null {
  if (opts.providerInstance) return opts.providerInstance;
  if (opts.piExecutable || opts.piEnv || opts.piLaunchArgs) {
    return {
      driver: "pi",
      executable: opts.piExecutable ?? "",
      env: opts.piEnv ?? [],
      launchArgs: opts.piLaunchArgs,
    };
  }
  return null;
}

/** Pending approval resolvers for the stdio transports, by permission id. */
const acpPermPending = new Map<string, (reply: PermissionReply) => void>();
const codexPermPending = new Map<string, (reply: PermissionReply) => void>();
const claudePermPending = new Map<string, (reply: PermissionReply) => void>();

// --- ACP transport ----------------------------------------------------------

export function isAcpProviderID(providerID: string | undefined | null): boolean {
  if (!providerID) return false;
  return (
    providerID === "fx" ||
    providerID === "kiro" ||
    providerID === "antigravity" ||
    providerID === "custom" ||
    providerID.startsWith("acp:")
  );
}

interface AcpSpec {
  bin: string;
  args: string[];
}

/** Launch spec per ACP driver kind (sources cited at the section head). */
export function acpSpecFor(
  providerID: string,
  inst: ProviderInstanceOptions | null,
): AcpSpec | null {
  const exe = (inst?.executable ?? "").trim();
  switch (providerID) {
    case "fx":
      return { bin: exe || "fx", args: ["acp"] };
    case "kiro":
      return { bin: exe || "kiro-cli", args: ["acp", "--agent-engine=v3", "--auth-method=cli"] };
    case "antigravity":
      return { bin: exe || "agy", args: ["acp"] };
    case "custom":
      return exe ? { bin: exe, args: [] } : null;
    default:
      if (providerID.startsWith("acp:")) {
        const agentId = providerID.slice(4) || inst?.agentId || "";
        // Locally verified registry-agent launches only (probe-verified):
        // omp (`omp acp`), antigravity-acp (`agy acp`). Other registry
        // agents need their distribution download, which NSH cannot do
        // (loopback-only network); an explicit instance executable works.
        if (agentId === "omp") return { bin: exe || "omp", args: ["acp"] };
        if (agentId === "antigravity" || agentId === "antigravity-acp") {
          return { bin: exe || "agy", args: ["acp"] };
        }
        return exe ? { bin: exe, args: [] } : null;
      }
      return null;
  }
}

/** Text of an ACP content block (or missing), for message chunks. */
export function acpContentText(content: unknown): string {
  const rec = asRecord(content);
  if (!rec) return "";
  if (rec.type === "text" && typeof rec.text === "string") return rec.text;
  return "";
}

function acpToolDetail(rawInput: unknown): string | undefined {
  const rec = asRecord(rawInput);
  if (!rec) return typeof rawInput === "string" && rawInput ? rawInput.slice(0, 300) : undefined;
  for (const key of ["command", "path", "file_path", "pattern", "query", "url"]) {
    const v = rec[key];
    if (typeof v === "string" && v) return v.slice(0, 300);
  }
  try {
    const s = JSON.stringify(rec);
    return s.length > 2 ? s.slice(0, 300) : undefined;
  } catch {
    return undefined;
  }
}

/** Map an ACP tool_call/tool_call_update update to a timeline tool part. */
export function acpToolPartFromUpdate(update: unknown): StreamToolPart | null {
  const u = asRecord(update);
  if (!u) return null;
  const id = typeof u.toolCallId === "string" ? u.toolCallId : null;
  if (!id) return null;
  const kind = typeof u.kind === "string" ? u.kind : "";
  const title =
    typeof u.title === "string" && u.title ? u.title : kind || "tool";
  const status = typeof u.status === "string" ? u.status : "pending";
  const text =
    status === "completed"
      ? "completed"
      : status === "failed"
        ? "failed"
        : "running";
  const contentText = Array.isArray(u.content)
    ? u.content
        .map((c) => {
          const rec = asRecord(c);
          if (!rec) return "";
          if (rec.type === "content") return acpContentText(rec.content);
          if (rec.type === "diff" && typeof rec.path === "string") return rec.path;
          return "";
        })
        .filter(Boolean)
        .join("\n")
    : "";
  const detail = acpToolDetail(u.rawInput);
  return {
    id,
    label: title,
    tool: kind || undefined,
    text,
    ...(detail ? { detail } : {}),
    ...(contentText ? { output: contentText.slice(0, 6000) } : {}),
  };
}

interface AcpLearnedModel {
  id: string;
  label: string;
}

/** Models/config from a session/new (or load) result: models.availableModels
 * (v1 style) or a configOptions entry with category "model" (v2 style). */
export function parseAcpSessionModels(result: unknown): {
  models: AcpLearnedModel[];
  currentModelId: string | null;
  configOptions: JsonRecord[];
} {
  const root = asRecord(result) ?? {};
  const configOptions = Array.isArray(root.configOptions)
    ? (root.configOptions.map((c) => asRecord(c)).filter(Boolean) as JsonRecord[])
    : [];
  const modelsBlock = asRecord(root.models);
  const available = Array.isArray(modelsBlock?.availableModels)
    ? modelsBlock.availableModels
    : [];
  const models: AcpLearnedModel[] = available
    .map((m) => {
      const r = asRecord(m);
      const id =
        typeof r?.modelId === "string" ? r.modelId : typeof r?.id === "string" ? r.id : "";
      if (!id) return null;
      return {
        id,
        label: typeof r?.name === "string" && r.name ? r.name : id,
      };
    })
    .filter((x): x is AcpLearnedModel => x !== null);
  let currentModelId =
    typeof modelsBlock?.currentModelId === "string" ? modelsBlock.currentModelId : null;
  const modelConfig = configOptions.find((c) => c.category === "model");
  if (modelConfig) {
    if (!currentModelId && typeof modelConfig.currentValue === "string") {
      currentModelId = modelConfig.currentValue;
    }
    if (!models.length && Array.isArray(modelConfig.options)) {
      for (const o of modelConfig.options) {
        const r = asRecord(o);
        const value = typeof r?.value === "string" ? r.value : typeof r?.id === "string" ? r.id : "";
        if (value) {
          models.push({
            id: value,
            label: typeof r?.name === "string" && r.name ? r.name : value,
          });
        }
      }
    }
  }
  return { models, currentModelId, configOptions };
}

const ACP_MODELS_STORAGE_KEY = "t1code-nsh.acp-models.v1";
const acpLearnedModels = new Map<string, AcpLearnedModel[]>();

function learnAcpModels(providerID: string, models: AcpLearnedModel[]): void {
  if (!providerID || !models.length) return;
  acpLearnedModels.set(providerID, models);
  void (async () => {
    try {
      const all: Record<string, AcpLearnedModel[]> = {};
      all[providerID] = models;
      await Storage.setItem(ACP_MODELS_STORAGE_KEY, JSON.stringify(all));
    } catch {}
  })();
}

async function loadLearnedAcpModels(): Promise<Record<string, AcpLearnedModel[]>> {
  try {
    const raw = await Storage.getItem(ACP_MODELS_STORAGE_KEY);
    if (!raw) return {};
    const data = asRecord(JSON.parse(raw));
    const out: Record<string, AcpLearnedModel[]> = {};
    for (const [k, v] of Object.entries(data ?? {})) {
      if (Array.isArray(v)) {
        out[k] = v
          .map((m) => {
            const r = asRecord(m);
            return typeof r?.id === "string" && r.id
              ? { id: r.id, label: typeof r.label === "string" ? r.label : r.id }
              : null;
          })
          .filter((x): x is AcpLearnedModel => x !== null);
      }
    }
    return out;
  } catch {
    return {};
  }
}

interface AcpPendingRequest {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

interface AcpActiveTurn {
  handlers: StreamHandlers;
  mode: PermissionMode;
  threadKey: string;
}

interface AcpSession {
  child: ReturnType<typeof spawn>;
  pending: Map<string | number, AcpPendingRequest>;
  sessionId: string | null;
  dead: boolean;
  specKey: string;
  providerID: string;
  imageCapable: boolean;
  modelConfigId: string | null;
  modeConfigId: string | null;
  configOptions: JsonRecord[];
  activeTurn: AcpActiveTurn | null;
  onUpdate: ((update: JsonRecord) => void) | null;
}

const acpSessions = new Map<string, AcpSession>();
let acpRpcSeq = 0;

function acpSend(session: AcpSession, record: JsonRecord): void {
  try {
    session.child.write(JSON.stringify(record) + "\n");
  } catch {}
}

function acpRequest(
  session: AcpSession,
  method: string,
  params: JsonRecord,
  timeoutMs = 30000,
): Promise<unknown> {
  const id = ++acpRpcSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(id);
      reject(new Error(`ACP ${method} timed out`));
    }, timeoutMs);
    session.pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    acpSend(session, { jsonrpc: "2.0", id, method, params });
  });
}

function acpRespond(session: AcpSession, id: string | number, result: unknown): void {
  acpSend(session, { jsonrpc: "2.0", id, result });
}

function acpRespondError(
  session: AcpSession,
  id: string | number,
  code: number,
  message: string,
): void {
  acpSend(session, { jsonrpc: "2.0", id, error: { code, message } });
}

/** Reply choice → ACP permission optionId from the agent's offered options. */
export function acpPermissionOptionId(
  options: { optionId: string; kind: string }[],
  reply: PermissionReply,
): string | null {
  const want =
    reply === "once"
      ? ["allow_once"]
      : reply === "always"
        ? ["allow_always", "allow_once"]
        : ["reject_once", "reject_always"];
  for (const kind of want) {
    const hit = options.find((o) => o.kind === kind);
    if (hit) return hit.optionId;
  }
  return null;
}

function handleAcpReverseRequest(
  session: AcpSession,
  threadKey: string,
  method: string,
  id: string | number,
  params: JsonRecord,
): void {
  if (method === "session/request_permission") {
    const toolCall = asRecord(params.toolCall) ?? {};
    const toolCallId =
      typeof toolCall.toolCallId === "string" && toolCall.toolCallId
        ? toolCall.toolCallId
        : `acp-perm-${++acpRpcSeq}`;
    const optionsRaw = Array.isArray(params.options) ? params.options : [];
    const options = optionsRaw
      .map((o) => {
        const r = asRecord(o);
        return {
          optionId: typeof r?.optionId === "string" ? r.optionId : "",
          kind: typeof r?.kind === "string" ? r.kind : "",
        };
      })
      .filter((o) => o.optionId);
    const turn = session.activeTurn;
    const replyNow = (reply: PermissionReply) => {
      const optionId = acpPermissionOptionId(options, reply);
      if (optionId) {
        acpRespond(session, id, { outcome: { outcome: "selected", optionId } });
      } else {
        acpRespond(session, id, { outcome: { outcome: "cancelled" } });
      }
    };
    const mode = turn?.mode ?? "supervised";
    const kind = typeof toolCall.kind === "string" ? toolCall.kind : "";
    if (mode === "full") {
      replyNow("always");
      return;
    }
    if (mode === "auto-edits" && kind !== "execute") {
      replyNow("once");
      return;
    }
    if (!turn?.handlers.onPermission) {
      replyNow("reject");
      return;
    }
    acpPermPending.set(toolCallId, replyNow);
    const detail = acpToolDetail(toolCall.rawInput);
    const locations = Array.isArray(toolCall.locations)
      ? toolCall.locations
          .map((l) => asRecord(l)?.path)
          .filter((x): x is string => typeof x === "string")
      : [];
    turn.handlers.onPermission({
      id: toolCallId,
      sessionID: `acp:${threadKey}`,
      permission:
        typeof toolCall.title === "string" && toolCall.title
          ? toolCall.title
          : kind || "tool",
      patterns: [...(detail ? [detail] : []), ...locations],
    });
    return;
  }
  // fs/* and terminal/* reverse requests: capabilities were declared
  // false at initialize, so refuse like the original runtime does.
  acpRespondError(session, id, -32601, `Method ${method} not supported by this client`);
}

async function ensureAcpSession(
  threadKey: string,
  providerID: string,
  opts: StreamOptions,
): Promise<AcpSession> {
  const inst = instanceOf(opts);
  const spec = acpSpecFor(providerID, inst);
  if (!spec) {
    throw new Error(
      `No ACP launch spec for provider ${providerID} (set the instance executable or agentId)`,
    );
  }
  const specKey = `${spec.bin} ${spec.args.join(" ")} ${inst?.agentId ?? ""}`;
  const existing = acpSessions.get(threadKey);
  if (existing && !existing.dead && existing.specKey === specKey && existing.sessionId) {
    return existing;
  }
  if (existing && !existing.dead) {
    try {
      existing.child.kill();
    } catch {}
  }
  const child = spawnStdioShell(spec.bin, spec.args, inst, opts.workspace, opts.env);
  const session: AcpSession = {
    child,
    pending: new Map(),
    sessionId: null,
    dead: false,
    specKey,
    providerID,
    imageCapable: true,
    modelConfigId: null,
    modeConfigId: null,
    configOptions: [],
    activeTurn: null,
    onUpdate: null,
  };
  acpSessions.set(threadKey, session);
  child.on("stdout", (line: string) => {
    let msg: JsonRecord | null = null;
    try {
      msg = asRecord(JSON.parse(line.trim()));
    } catch {
      return;
    }
    if (!msg) return;
    const id = msg.id as string | number | undefined;
    const method = typeof msg.method === "string" ? msg.method : null;
    if (method === "session/update") {
      const params = asRecord(msg.params);
      const update = asRecord(params?.update);
      if (update && session.onUpdate) {
        try {
          session.onUpdate(update);
        } catch {}
      }
      return;
    }
    if (method && id !== undefined) {
      handleAcpReverseRequest(session, threadKey, method, id, asRecord(msg.params) ?? {});
      return;
    }
    if (id !== undefined && session.pending.has(id)) {
      const p = session.pending.get(id);
      if (!p) return;
      session.pending.delete(id);
      const err = asRecord(msg.error);
      if (err) {
        const e = new Error(
          typeof err.message === "string" ? err.message : `ACP error ${String(err.code ?? "")}`,
        ) as Error & { code?: unknown };
        e.code = err.code;
        p.reject(e);
      } else {
        p.resolve(msg.result);
      }
    }
  });
  child.on("exit", (r: { code?: number | null }) => {
    session.dead = true;
    if (acpSessions.get(threadKey) === session) acpSessions.delete(threadKey);
    const err = new Error(`ACP agent exited (code ${r.code ?? "?"})`);
    for (const p of session.pending.values()) p.reject(err);
    session.pending.clear();
  });
  const cwd = expandWorkspaceCwd(opts.workspace) ?? "";
  const initResult = asRecord(
    await acpRequest(session, "initialize", {
      protocolVersion: 2,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        session: { notices: {}, compaction: {} },
      },
      clientInfo: { name: "t1code-nsh", version: "1.0.0" },
    }),
  );
  const promptCaps = asRecord(asRecord(initResult?.agentCapabilities)?.promptCapabilities);
  session.imageCapable = promptCaps?.image !== false;
  const authMethods = Array.isArray(initResult?.authMethods) ? initResult.authMethods : [];
  const doNewSession = async (): Promise<unknown> => {
    try {
      return await acpRequest(session, "session/new", { cwd, mcpServers: [] });
    } catch (e) {
      const code = (e as Error & { code?: unknown }).code;
      // -32000: authentication required → authenticate with the first
      // agent-managed method, then retry once (AcpSessionRuntime policy).
      if (code === -32000 || /auth/i.test((e as Error).message)) {
        const method = authMethods
          .map((m) => asRecord(m))
          .find((m) => m && (m.type === undefined || m.type === "agent"));
        const methodId = typeof method?.id === "string" ? method.id : null;
        if (methodId) {
          await acpRequest(session, "authenticate", { methodId });
          return await acpRequest(session, "session/new", { cwd, mcpServers: [] });
        }
      }
      throw e;
    }
  };
  const created = asRecord(await doNewSession());
  const sessionId = typeof created?.sessionId === "string" ? created.sessionId : null;
  if (!sessionId) throw new Error("ACP agent did not return a sessionId");
  session.sessionId = sessionId;
  const learned = parseAcpSessionModels(created);
  session.configOptions = learned.configOptions;
  learnAcpModels(providerID, learned.models);
  const modelConfig = learned.configOptions.find((c) => c.category === "model");
  session.modelConfigId =
    typeof modelConfig?.id === "string" ? modelConfig.id : null;
  const modeConfig = learned.configOptions.find((c) => c.category === "mode");
  session.modeConfigId = typeof modeConfig?.id === "string" ? modeConfig.id : null;
  // Model selection: session/set_model when the agent advertises models,
  // else the model config option (AcpSessionRuntime.setModel policy).
  const wanted = opts.model?.modelID;
  if (wanted && wanted !== "default" && learned.currentModelId !== wanted) {
    try {
      if (learned.models.length) {
        await acpRequest(session, "session/set_model", { sessionId, modelId: wanted });
      } else if (session.modelConfigId) {
        await acpRequest(session, "session/set_config_option", {
          sessionId,
          configId: session.modelConfigId,
          value: wanted,
        });
      }
    } catch {}
  }
  // fx mode mapping (provider-fx fxSessionModeForPolicy): supervised runs
  // "ask", auto-edits runs "auto", full runs "full-access" when advertised.
  if (providerID === "fx" && session.modeConfigId) {
    const mode =
      opts.permissionMode === "full"
        ? "full-access"
        : opts.permissionMode === "auto-edits"
          ? "auto"
          : "ask";
    try {
      await acpRequest(session, "session/set_config_option", {
        sessionId,
        configId: session.modeConfigId,
        value: mode,
      });
    } catch {}
  }
  return session;
}

async function acpPromptStreaming(
  threadKey: string,
  text: string,
  handlers: StreamHandlers,
  opts: StreamOptions,
): Promise<string> {
  const providerID = opts.model?.providerID ?? "custom";
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const session = await ensureAcpSession(threadKey, providerID, opts);
  const sessionId = session.sessionId!;
  const mode = opts.permissionMode ?? "supervised";
  // Re-apply model if it changed since the session was created.
  const wanted = opts.model?.modelID;
  if (wanted && wanted !== "default") {
    try {
      if (session.modelConfigId) {
        await acpRequest(session, "session/set_config_option", {
          sessionId,
          configId: session.modelConfigId,
          value: wanted,
        });
      } else {
        await acpRequest(session, "session/set_model", {
          sessionId,
          modelId: wanted,
        });
      }
    } catch {}
  }
  let promptText = text;
  const blocks: JsonRecord[] = [];
  for (const a of opts.attachments ?? []) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    if (IMAGE_MIMES.has(mime) && a.dataUrl && session.imageCapable) {
      blocks.push({
        type: "image",
        data: a.dataUrl.slice(a.dataUrl.indexOf(",") + 1),
        mimeType: a.mime,
      });
    } else if (a.textContent) {
      const content =
        a.textContent.length > 200_000
          ? a.textContent.slice(0, 200_000) + "\n\u2026 (truncated)"
          : a.textContent;
      promptText += `\n\n[Attached file: ${a.name}]\n${content}`;
    }
  }
  const segments = new Map<string, string>();
  let thought = "";
  const joinedText = () => [...segments.values()].join("\n");
  const cancelled = () => stopRequested.has(threadKey);
  session.activeTurn = { handlers, mode, threadKey };
  session.onUpdate = (update) => {
    const kind = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";
    if (kind === "agent_message_chunk" || kind === "agent_message") {
      const chunkText =
        kind === "agent_message_chunk"
          ? acpContentText(update.content)
          : (Array.isArray(update.content) ? update.content : [])
              .map((c) => acpContentText(c))
              .join("");
      if (chunkText) {
        const mid =
          typeof update.messageId === "string" && update.messageId
            ? update.messageId
            : "__main__";
        segments.set(mid, (segments.get(mid) ?? "") + chunkText);
        if (!cancelled()) handlers.onText(joinedText());
      }
    } else if (kind === "agent_thought_chunk" || kind === "agent_thought") {
      const chunkText =
        kind === "agent_thought_chunk"
          ? acpContentText(update.content)
          : (Array.isArray(update.content) ? update.content : [])
              .map((c) => acpContentText(c))
              .join("");
      if (chunkText) {
        thought += chunkText;
        if (!cancelled()) handlers.onReasoning?.(thought);
      }
    } else if (kind === "tool_call" || kind === "tool_call_update") {
      const part = acpToolPartFromUpdate(update);
      if (part && !cancelled()) handlers.onTool(part);
    }
    // plan/usage/session_info/available_commands/config_option updates have
    // no NSH surface yet (available commands feed no menu in this transport).
  };
  try {
    const promptBlocks = [{ type: "text", text: promptText }, ...blocks];
    const result = asRecord(
      await acpRequest(
        session,
        "session/prompt",
        { sessionId, prompt: promptBlocks },
        timeoutMs,
      ),
    );
    const stopReason = typeof result?.stopReason === "string" ? result.stopReason : "";
    const out = joinedText();
    if (!out && stopReason && stopReason !== "end_turn" && stopReason !== "cancelled") {
      throw new Error(`ACP prompt ended with stopReason ${stopReason}`);
    }
    return out;
  } finally {
    session.onUpdate = null;
    session.activeTurn = null;
  }
}

function stopAcpSession(threadKey: string): boolean {
  const session = acpSessions.get(threadKey);
  if (!session || session.dead || !session.sessionId) return false;
  acpSend(session, {
    jsonrpc: "2.0",
    method: "session/cancel",
    params: { sessionId: session.sessionId },
  });
  return true;
}

// --- Codex app-server transport --------------------------------------------
// One long-lived `codex app-server` child per thread (original shares one
// per launch identity; NSH keeps it simpler per thread). NDJSON `{id,
// method, params}` JSON-RPC: initialize → initialized → thread/start →
// turn/start; reverse requests are the three requestApproval methods.

export function codexApprovalDecision(reply: PermissionReply): string {
  return reply === "always" ? "acceptForSession" : reply === "once" ? "accept" : "decline";
}

/** Runtime-mode defaults (CodexAdapterV2 codexRuntimeModeTurnDefaults). */
export function codexTurnPolicy(mode: PermissionMode): {
  approvalPolicy: unknown;
  sandboxPolicy: unknown;
} {
  switch (mode) {
    case "full":
      return {
        approvalPolicy: {
          granular: {
            mcp_elicitations: true,
            request_permissions: false,
            rules: false,
            sandbox_approval: false,
            skill_approval: false,
          },
        },
        sandboxPolicy: { type: "dangerFullAccess" },
      };
    case "auto-edits":
      return {
        approvalPolicy: "on-request",
        sandboxPolicy: { type: "workspaceWrite" },
      };
    default:
      return {
        approvalPolicy: "untrusted",
        sandboxPolicy: { type: "readOnly" },
      };
  }
}

/** Parse a model/list response ({data:[{id,displayName,description,defaultReasoningEffort,supportedReasoningEfforts?}]}). */
export function parseCodexModelList(payload: unknown): { id: string; label: string; efforts?: string[] }[] {
  const root = asRecord(payload);
  const data = Array.isArray(root?.data) ? root.data : [];
  const out: { id: string; label: string; efforts?: string[] }[] = [];
  for (const entry of data) {
    const m = asRecord(entry);
    const id = typeof m?.id === "string" ? m.id : typeof m?.model === "string" ? m.model : "";
    if (!id || m?.hidden === true) continue;
    const effortsRaw = Array.isArray(m?.supportedReasoningEfforts)
      ? m.supportedReasoningEfforts
      : [];
    const efforts = effortsRaw
      .map((e) => {
        const r = asRecord(e);
        return typeof r?.reasoningEffort === "string" ? r.reasoningEffort : typeof e === "string" ? e : "";
      })
      .filter(Boolean);
    out.push({
      id,
      label: typeof m?.displayName === "string" && m.displayName ? m.displayName : id,
      ...(efforts.length ? { efforts: ["default", ...efforts] } : {}),
    });
  }
  return out;
}

/** Static Codex fallback when app-server model/list is unavailable. */
export const CODEX_STATIC_MODELS = [
  { id: "gpt-5-codex", label: "GPT-5 Codex" },
  { id: "gpt-5", label: "GPT-5" },
];

interface CodexSession {
  child: ReturnType<typeof spawn>;
  pending: Map<string | number, AcpPendingRequest>;
  threadId: string | null;
  dead: boolean;
  specKey: string;
  activeTurn: AcpActiveTurn | null;
  onNotification: ((method: string, params: JsonRecord) => void) | null;
}

const codexSessions = new Map<string, CodexSession>();
let codexRpcSeq = 0;

function codexSend(session: CodexSession, record: JsonRecord): void {
  try {
    session.child.write(JSON.stringify(record) + "\n");
  } catch {}
}

function codexRequest(
  session: CodexSession,
  method: string,
  params: JsonRecord,
  timeoutMs = 30000,
): Promise<unknown> {
  const id = `nsx${++codexRpcSeq}-${Date.now().toString(36)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pending.delete(id);
      reject(new Error(`codex ${method} timed out`));
    }, timeoutMs);
    session.pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    codexSend(session, { id, method, params });
  });
}

function handleCodexServerRequest(
  session: CodexSession,
  threadKey: string,
  id: string | number,
  method: string,
  params: JsonRecord,
): void {
  const replyWith = (result: unknown) => codexSend(session, { id, result });
  if (
    method !== "item/commandExecution/requestApproval" &&
    method !== "item/fileChange/requestApproval" &&
    method !== "item/permissions/requestApproval"
  ) {
    codexSend(session, {
      id,
      error: { code: -32601, message: `Method ${method} not supported by this client` },
    });
    return;
  }
  const turn = session.activeTurn;
  const itemId =
    typeof params.itemId === "string" && params.itemId
      ? params.itemId
      : `codex-perm-${++codexRpcSeq}`;
  const finish = (reply: PermissionReply) => {
    if (method === "item/permissions/requestApproval") {
      if (reply === "reject") {
        replyWith({ permissions: {}, scope: "turn" });
      } else {
        replyWith({
          permissions: asRecord(params.permissions) ?? {},
          scope: reply === "always" ? "session" : "turn",
        });
      }
      return;
    }
    // Command approvals accept only accept|decline in the schema union.
    const decision =
      method === "item/commandExecution/requestApproval"
        ? reply === "reject"
          ? "decline"
          : "accept"
        : codexApprovalDecision(reply);
    replyWith({ decision });
  };
  const mode = turn?.mode ?? "supervised";
  if (mode === "full") {
    finish("always");
    return;
  }
  if (!turn?.handlers.onPermission) {
    finish("reject");
    return;
  }
  codexPermPending.set(itemId, finish);
  const pattern =
    typeof params.command === "string"
      ? params.command
      : Array.isArray(params.changes)
        ? params.changes
            .map((c) => asRecord(c)?.path)
            .filter((x): x is string => typeof x === "string")
            .join(", ")
        : typeof params.reason === "string"
          ? params.reason
          : "";
  turn.handlers.onPermission({
    id: itemId,
    sessionID: `codex:${threadKey}`,
    permission:
      method === "item/commandExecution/requestApproval"
        ? "bash"
        : method === "item/fileChange/requestApproval"
          ? "edit"
          : "permissions",
    patterns: pattern ? [pattern.slice(0, 300)] : [],
  });
}

function codexToolPartFromItem(
  item: JsonRecord,
  phase: "started" | "completed",
): StreamToolPart | null {
  const type = typeof item.type === "string" ? item.type : "";
  const id = typeof item.id === "string" ? item.id : null;
  if (!id) return null;
  const status = typeof item.status === "string" ? item.status : "";
  const failed = status === "failed" || status === "declined";
  const text =
    phase === "completed" ? (failed ? "failed" : "completed") : "running";
  if (type === "commandExecution") {
    const command = typeof item.command === "string" ? item.command : "";
    const output =
      typeof item.aggregatedOutput === "string" ? item.aggregatedOutput : "";
    return {
      id,
      label: "Bash",
      tool: "bash",
      text,
      ...(command ? { detail: command.slice(0, 300) } : {}),
      ...(output ? { output: output.slice(0, 6000) } : {}),
    };
  }
  if (type === "fileChange") {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    const paths = changes
      .map((c) => asRecord(c)?.path)
      .filter((x): x is string => typeof x === "string");
    return {
      id,
      label: "Edit",
      tool: "edit",
      text,
      ...(paths.length ? { detail: paths.join(", ").slice(0, 300) } : {}),
    };
  }
  if (type === "mcpToolCall") {
    const server = typeof item.server === "string" ? item.server : "";
    const tool = typeof item.tool === "string" ? item.tool : "";
    return {
      id,
      label: tool || "MCP tool",
      tool: tool || undefined,
      text,
      ...(server ? { detail: server } : {}),
    };
  }
  if (type === "dynamicToolCall" || type === "toolCall") {
    const name = typeof item.tool === "string" ? item.tool : "tool";
    return { id, label: name, tool: name, text };
  }
  return null;
}

async function ensureCodexSession(
  threadKey: string,
  opts: StreamOptions,
): Promise<CodexSession> {
  const inst = instanceOf(opts);
  const bin = (inst?.executable ?? "").trim() || "codex";
  const specKey = `codex ${bin} ${inst?.launchArgs ?? ""}`;
  const existing = codexSessions.get(threadKey);
  if (existing && !existing.dead && existing.specKey === specKey && existing.threadId) {
    return existing;
  }
  if (existing && !existing.dead) {
    try {
      existing.child.kill();
    } catch {}
  }
  const child = spawnStdioShell(bin, ["app-server"], inst, opts.workspace, opts.env);
  const session: CodexSession = {
    child,
    pending: new Map(),
    threadId: null,
    dead: false,
    specKey,
    activeTurn: null,
    onNotification: null,
  };
  codexSessions.set(threadKey, session);
  child.on("stdout", (line: string) => {
    let msg: JsonRecord | null = null;
    try {
      msg = asRecord(JSON.parse(line.trim()));
    } catch {
      return;
    }
    if (!msg) return;
    const method = typeof msg.method === "string" ? msg.method : null;
    const id = msg.id as string | number | undefined;
    if (method && id !== undefined) {
      handleCodexServerRequest(session, threadKey, id, method, asRecord(msg.params) ?? {});
      return;
    }
    if (method) {
      if (session.onNotification) {
        try {
          session.onNotification(method, asRecord(msg.params) ?? {});
        } catch {}
      }
      return;
    }
    if (id !== undefined && session.pending.has(id)) {
      const p = session.pending.get(id)!;
      session.pending.delete(id);
      const err = asRecord(msg.error);
      if (err) {
        p.reject(
          new Error(
            typeof err.message === "string" ? err.message : `codex error ${String(err.code ?? "")}`,
          ),
        );
      } else {
        p.resolve(msg.result);
      }
    }
  });
  child.on("exit", (r: { code?: number | null }) => {
    session.dead = true;
    if (codexSessions.get(threadKey) === session) codexSessions.delete(threadKey);
    const err = new Error(`codex app-server exited (code ${r.code ?? "?"})`);
    for (const p of session.pending.values()) p.reject(err);
    session.pending.clear();
  });
  await codexRequest(
    session,
    "initialize",
    {
      clientInfo: { name: "t1code-nsh", version: "1.0.0" },
      capabilities: { experimentalApi: true, optOutNotificationMethods: ["turn/diff/updated"] },
    },
    30000,
  ).catch(async (e) => {
    if (/already initialized/i.test((e as Error).message)) return;
    throw e;
  });
  codexSend(session, { method: "initialized", params: {} });
  const cwd = expandWorkspaceCwd(opts.workspace);
  const model = opts.model?.modelID;
  const effort = opts.model?.effort;
  const thread = asRecord(
    await codexRequest(session, "thread/start", {
      ...(cwd ? { cwd } : {}),
      ...(model && model !== "default" ? { model } : {}),
      ...(effort && effort !== "default"
        ? { config: { model_reasoning_effort: effort } }
        : {}),
      threadSource: "user",
    }),
  );
  const threadId =
    typeof asRecord(thread?.thread)?.id === "string"
      ? (asRecord(thread?.thread)?.id as string)
      : null;
  if (!threadId) throw new Error("codex thread/start did not return a thread id");
  session.threadId = threadId;
  return session;
}

async function codexPromptStreaming(
  threadKey: string,
  text: string,
  handlers: StreamHandlers,
  opts: StreamOptions,
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const session = await ensureCodexSession(threadKey, opts);
  const threadId = session.threadId!;
  const mode = opts.permissionMode ?? "supervised";
  const cancelled = () => stopRequested.has(threadKey);
  // Bare /compact → thread/compact/start (app-server RPC), no model turn.
  if ((opts.attachments ?? []).length === 0 && parseSlashCommand(text)?.name === "compact") {
    const done = new Promise<void>((resolve) => {
      session.onNotification = (method) => {
        if (method === "turn/completed" || method === "thread/compacted") resolve();
      };
    });
    await codexRequest(session, "thread/compact/start", { threadId });
    await Promise.race([done, delay(60000)]);
    session.onNotification = null;
    return t("Conversation compacted");
  }
  let promptText = text;
  const input: JsonRecord[] = [];
  for (const a of opts.attachments ?? []) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    if (IMAGE_MIMES.has(mime) && a.dataUrl) {
      input.push({ type: "image", url: a.dataUrl });
    } else if (a.textContent) {
      const content =
        a.textContent.length > 200_000
          ? a.textContent.slice(0, 200_000) + "\n\u2026 (truncated)"
          : a.textContent;
      promptText += `\n\n[Attached file: ${a.name}]\n${content}`;
    }
  }
  input.unshift({ type: "text", text: promptText });
  const segments = new Map<string, string>();
  let thought = "";
  const joinedText = () => [...segments.values()].join("\n");
  session.activeTurn = { handlers, mode, threadKey };
  const result = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, value = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      session.onNotification = null;
      if (err) reject(err);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      try {
        codexRequest(session, "turn/interrupt", { threadId }).catch(() => {});
      } catch {}
      finish(new Error("codex turn timed out"));
    }, timeoutMs);
    session.onNotification = (method, params) => {
      if (cancelled() && method !== "turn/completed") return;
      const item = asRecord(params.item);
      switch (method) {
        case "item/agentMessage/delta": {
          const delta = typeof params.delta === "string" ? params.delta : "";
          const mid = typeof params.itemId === "string" ? params.itemId : "__main__";
          if (delta) {
            segments.set(mid, (segments.get(mid) ?? "") + delta);
            handlers.onText(joinedText());
          }
          break;
        }
        case "item/reasoning/textDelta":
        case "item/reasoning/summaryTextDelta": {
          const delta = typeof params.delta === "string" ? params.delta : "";
          if (delta) {
            thought += delta;
            handlers.onReasoning?.(thought);
          }
          break;
        }
        case "item/started": {
          const part = item ? codexToolPartFromItem(item, "started") : null;
          if (part) handlers.onTool(part);
          break;
        }
        case "item/completed": {
          if (!item) break;
          const part = codexToolPartFromItem(item, "completed");
          if (part) handlers.onTool(part);
          if (item.type === "agentMessage" && typeof item.text === "string" && item.text) {
            const mid = typeof item.id === "string" ? item.id : "__main__";
            if (!segments.has(mid)) {
              segments.set(mid, item.text);
              handlers.onText(joinedText());
            }
          }
          break;
        }
        case "error": {
          const message =
            typeof params.message === "string" ? params.message : "codex turn error";
          finish(new Error(message));
          break;
        }
        case "turn/completed": {
          const turn = asRecord(params.turn);
          const status = typeof turn?.status === "string" ? turn.status : "";
          const errMsg = asRecord(turn?.error)?.message;
          if (status === "failed" && typeof errMsg === "string") {
            finish(new Error(errMsg));
          } else {
            finish(null, joinedText());
          }
          break;
        }
        default:
          break;
      }
    };
    const policy = codexTurnPolicy(mode);
    const model = opts.model?.modelID;
    const effort = opts.model?.effort;
    codexRequest(session, "turn/start", {
      threadId,
      input,
      ...(expandWorkspaceCwd(opts.workspace)
        ? { cwd: expandWorkspaceCwd(opts.workspace) }
        : {}),
      approvalPolicy: policy.approvalPolicy,
      sandboxPolicy: policy.sandboxPolicy,
      ...(model && model !== "default" ? { model } : {}),
      ...(effort && effort !== "default" ? { effort } : {}),
    }, timeoutMs).catch((e) => {
      // turn/completed may still land; only fail if nothing streamed.
      if (!settled) finish(e instanceof Error ? e : new Error(String(e)));
    });
  }).finally(() => {
    session.activeTurn = null;
  });
  return result;
}

function stopCodexSession(threadKey: string): boolean {
  const session = codexSessions.get(threadKey);
  if (!session || session.dead || !session.threadId) return false;
  void codexRequest(session, "turn/interrupt", { threadId: session.threadId }, 5000).catch(
    () => {},
  );
  return true;
}

/** Best-effort live Codex catalog via a short-lived app-server model/list. */
let codexCatalogCache: { id: string; label: string; efforts?: string[] }[] | null = null;
async function fetchCodexModels(
  inst: ProviderInstanceOptions | null,
  workspace?: string,
): Promise<{ id: string; label: string; efforts?: string[] }[]> {
  if (codexCatalogCache) return codexCatalogCache;
  const bin = (inst?.executable ?? "").trim() || "codex";
  const child = spawnStdioShell(bin, ["app-server"], inst, workspace);
  const pending = new Map<string, AcpPendingRequest>();
  const send = (rec: JsonRecord) => {
    try {
      child.write(JSON.stringify(rec) + "\n");
    } catch {}
  };
  child.on("exit", () => {
    for (const p of pending.values()) p.reject(new Error("codex app-server exited"));
    pending.clear();
  });
  child.on("stdout", (line: string) => {
    let msg: JsonRecord | null = null;
    try {
      msg = asRecord(JSON.parse(line.trim()));
    } catch {
      return;
    }
    if (!msg || typeof msg.id !== "string") return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error("codex model/list failed"));
    else p.resolve(msg.result);
  });
  const req = (id: string, method: string, params: JsonRecord) =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`codex ${method} timed out`)), 20000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      send({ id, method, params });
    });
  try {
    await req("init", "initialize", {
      clientInfo: { name: "t1code-nsh", version: "1.0.0" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized", params: {} });
    const payload = await req("models", "model/list", { limit: 100 });
    const models = parseCodexModelList(payload);
    if (models.length) codexCatalogCache = models;
    return models;
  } catch {
    return [];
  } finally {
    try {
      child.kill();
    } catch {}
  }
}

// --- Claude stream-json transport -------------------------------------------
// Long-lived `claude --input-format stream-json --output-format stream-json
// --verbose --include-partial-messages --permission-prompt-tool=stdio` child
// per thread (Agent SDK spawn shape). Approvals arrive as control_request
// can_use_tool and are answered with control_response. Verified live
// against claude 2.1.337 (stdio probe; see docs/PLAN.md).

export function claudePermissionModeFor(mode: PermissionMode): string {
  // Simplified from ClaudeAdapterV2 permissionModeForClaudeRuntimePolicy:
  // supervised→default (can_use_tool cards), auto-edits→acceptEdits,
  // full→bypassPermissions.
  return mode === "full" ? "bypassPermissions" : mode === "auto-edits" ? "acceptEdits" : "default";
}

export function claudeControlResponse(
  requestId: string,
  reply: PermissionReply,
  input: unknown,
): JsonRecord {
  if (reply === "reject") {
    return {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: requestId,
        response: { behavior: "deny", message: "Denied by user" },
      },
    };
  }
  return {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: requestId,
      response: { behavior: "allow", updatedInput: input ?? {} },
    },
  };
}

interface ClaudeSession {
  child: ReturnType<typeof spawn>;
  sessionId: string | null;
  dead: boolean;
  spawnKey: string;
  activeTurn: AcpActiveTurn | null;
  onEvent: ((ev: JsonRecord) => void) | null;
}

const claudeSessions = new Map<string, ClaudeSession>();
const claudeThreadSessions = new Map<string, string>();
let claudeCtrlSeq = 0;

function claudeSend(session: ClaudeSession, record: JsonRecord): void {
  try {
    session.child.write(JSON.stringify(record) + "\n");
  } catch {}
}

async function ensureClaudeSession(
  threadKey: string,
  opts: StreamOptions,
): Promise<ClaudeSession> {
  const inst = instanceOf(opts);
  const bin = (inst?.executable ?? "").trim() || "claude";
  const mode = opts.permissionMode ?? "supervised";
  const model = opts.model?.modelID;
  const effort = opts.model?.effort;
  const resumeId = claudeThreadSessions.get(threadKey) ?? null;
  const spawnKey = [
    bin,
    claudePermissionModeFor(mode),
    model && model !== "default" ? model : "",
    effort && effort !== "default" ? effort : "",
    inst?.launchArgs ?? "",
  ].join("|");
  const existing = claudeSessions.get(threadKey);
  if (existing && !existing.dead && existing.spawnKey === spawnKey) return existing;
  if (existing && !existing.dead) {
    try {
      existing.child.kill();
    } catch {}
  }
  const args = [
    "--output-format",
    "stream-json",
    "--input-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--permission-prompt-tool=stdio",
    "--permission-mode",
    claudePermissionModeFor(mode),
    ...(model && model !== "default" ? ["--model", model] : []),
    ...(effort && effort !== "default" ? ["--effort", effort] : []),
    ...(resumeId ? ["--resume", resumeId] : []),
    ...(mode === "full" ? ["--allow-dangerously-skip-permissions"] : []),
  ];
  const child = spawnStdioShell(bin, args, inst, opts.workspace, opts.env);
  const session: ClaudeSession = {
    child,
    sessionId: resumeId,
    dead: false,
    spawnKey,
    activeTurn: null,
    onEvent: null,
  };
  claudeSessions.set(threadKey, session);
  child.on("stdout", (line: string) => {
    let ev: JsonRecord | null = null;
    try {
      ev = asRecord(JSON.parse(line.trim()));
    } catch {
      return;
    }
    if (!ev) return;
    if (typeof ev.session_id === "string" && ev.session_id) {
      session.sessionId = ev.session_id;
      claudeThreadSessions.set(threadKey, ev.session_id);
    }
    if (ev.type === "control_request") {
      handleClaudeControlRequest(session, threadKey, ev);
      return;
    }
    if (session.onEvent) {
      try {
        session.onEvent(ev);
      } catch {}
    }
  });
  child.on("exit", (r: { code?: number | null }) => {
    session.dead = true;
    if (claudeSessions.get(threadKey) === session) claudeSessions.delete(threadKey);
    if (session.onEvent) {
      try {
        session.onEvent({ type: "__exit", code: r.code ?? null });
      } catch {}
    }
  });
  return session;
}

function handleClaudeControlRequest(
  session: ClaudeSession,
  threadKey: string,
  ev: JsonRecord,
): void {
  const request = asRecord(ev.request) ?? {};
  const requestId =
    typeof ev.request_id === "string" ? ev.request_id : `ctrl-${++claudeCtrlSeq}`;
  const subtype = typeof request.subtype === "string" ? request.subtype : "";
  if (subtype !== "can_use_tool") {
    claudeSend(session, {
      type: "control_response",
      response: {
        subtype: "error",
        request_id: requestId,
        error: `Unsupported control subtype ${subtype}`,
      },
    });
    return;
  }
  const toolName = typeof request.tool_name === "string" ? request.tool_name : "tool";
  const toolUseId =
    typeof request.tool_use_id === "string" && request.tool_use_id
      ? request.tool_use_id
      : `claude-perm-${++claudeCtrlSeq}`;
  const input = request.input;
  const turn = session.activeTurn;
  const mode = turn?.mode ?? "supervised";
  const replyNow = (reply: PermissionReply) => {
    claudeSend(session, claudeControlResponse(requestId, reply, input));
  };
  if (mode === "full" || mode === "auto-edits") {
    // acceptEdits/bypassPermissions already gate most calls in the CLI;
    // remaining control requests (e.g. Bash) auto-allow in these modes.
    replyNow("once");
    return;
  }
  if (!turn?.handlers.onPermission) {
    replyNow("reject");
    return;
  }
  claudePermPending.set(toolUseId, replyNow);
  turn.handlers.onPermission({
    id: toolUseId,
    sessionID: `claude:${threadKey}`,
    permission: toolName,
    patterns: [toolInputDetail(input) ?? ""].filter(Boolean),
  });
}

async function claudePromptStreaming(
  threadKey: string,
  text: string,
  handlers: StreamHandlers,
  opts: StreamOptions,
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const session = await ensureClaudeSession(threadKey, opts);
  const mode = opts.permissionMode ?? "supervised";
  const cancelled = () => stopRequested.has(threadKey);
  let promptText = text;
  const content: JsonRecord[] = [];
  for (const a of opts.attachments ?? []) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    if (IMAGE_MIMES.has(mime) && a.dataUrl) {
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: a.mime,
          data: a.dataUrl.slice(a.dataUrl.indexOf(",") + 1),
        },
      });
    } else if (a.textContent) {
      const inner =
        a.textContent.length > 200_000
          ? a.textContent.slice(0, 200_000) + "\n\u2026 (truncated)"
          : a.textContent;
      promptText += `\n\n[Attached file: ${a.name}]\n${inner}`;
    }
  }
  content.unshift({ type: "text", text: promptText });
  const segments = new Map<string, string>();
  const deltaMessages = new Set<string>();
  const toolNames = new Map<string, string>();
  let thought = "";
  const joinedText = () => [...segments.values()].join("\n");
  session.activeTurn = { handlers, mode, threadKey };
  try {
    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      let stopWatcher: ReturnType<typeof setInterval> | undefined;
      const timer = setTimeout(() => {
        finish(new Error("claude turn timed out"));
      }, timeoutMs);
      const finish = (err: Error | null, value = "") => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (stopWatcher) clearInterval(stopWatcher);
        session.onEvent = null;
        if (err) reject(err);
        else resolve(value);
      };
      // Stop: send one interrupt control request; if the CLI does not
      // end the turn within a grace window, kill the child (the next
      // turn respawns with --resume) and land the partial text.
      let stopSentAt: number | null = null;
      stopWatcher = setInterval(() => {
        if (settled || !stopRequested.has(threadKey)) return;
        if (stopSentAt === null) {
          stopSentAt = Date.now();
          claudeSend(session, {
            type: "control_request",
            request_id: `interrupt-${++claudeCtrlSeq}`,
            request: { subtype: "interrupt" },
          });
          return;
        }
        if (Date.now() - stopSentAt > 8000) {
          try {
            session.child.kill();
          } catch {}
          session.dead = true;
          finish(null, joinedText());
        }
      }, 250);
      session.onEvent = (ev) => {
        if (ev.type === "__exit") {
          finish(new Error(`claude exited (code ${String(ev.code ?? "?")})`));
          return;
        }
        if (cancelled() && ev.type !== "result") return;
        if (ev.type === "stream_event") {
          const event = asRecord(ev.event);
          const delta = asRecord(event?.delta);
          if (!delta) return;
          const mid =
            typeof ev.parent_tool_use_id === "string"
              ? ev.parent_tool_use_id
              : typeof asRecord(event?.message)?.id === "string"
                ? (asRecord(event?.message)?.id as string)
                : "__main__";
          if (delta.type === "text_delta" && typeof delta.text === "string") {
            deltaMessages.add(mid);
            segments.set(mid, (segments.get(mid) ?? "") + delta.text);
            handlers.onText(joinedText());
          } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            thought += delta.thinking;
            handlers.onReasoning?.(thought);
          }
          return;
        }
        if (ev.type === "assistant") {
          const message = asRecord(ev.message);
          const mid =
            typeof message?.id === "string" && message.id ? message.id : "__main__";
          const blocks = Array.isArray(message?.content) ? message.content : [];
          for (const b of blocks) {
            const block = asRecord(b);
            if (!block) continue;
            if (block.type === "tool_use" && typeof block.id === "string") {
              const name = typeof block.name === "string" ? block.name : "tool";
              toolNames.set(block.id, name);
              handlers.onTool({
                id: block.id,
                label: name,
                tool: name,
                text: "running",
                ...(toolInputDetail(block.input)
                  ? { detail: toolInputDetail(block.input) }
                  : {}),
              });
            } else if (
              block.type === "text" &&
              typeof block.text === "string" &&
              block.text &&
              !deltaMessages.has(mid)
            ) {
              segments.set(mid, (segments.get(mid) ?? "") + block.text);
              handlers.onText(joinedText());
            }
          }
          return;
        }
        if (ev.type === "user") {
          const message = asRecord(ev.message);
          const blocks = Array.isArray(message?.content) ? message.content : [];
          for (const b of blocks) {
            const block = asRecord(b);
            if (!block || block.type !== "tool_result") continue;
            const id = typeof block.tool_use_id === "string" ? block.tool_use_id : null;
            if (!id) continue;
            const outText =
              typeof block.content === "string"
                ? block.content
                : Array.isArray(block.content)
                  ? block.content
                      .map((c) => {
                        const r = asRecord(c);
                        return r?.type === "text" && typeof r.text === "string" ? r.text : "";
                      })
                      .join("")
                  : "";
            const name = toolNames.get(id) ?? "tool";
            handlers.onTool({
              id,
              label: name,
              tool: name,
              text: block.is_error === true ? "failed" : "completed",
              ...(outText ? { output: outText.slice(0, 6000) } : {}),
            });
          }
          return;
        }
        if (ev.type === "result") {
          const claudeUsage = parseClaudeUsage(ev);
          if (claudeUsage) handlers.onUsage?.(claudeUsage);
          const subtype = typeof ev.subtype === "string" ? ev.subtype : "";
          const out = joinedText();
          if (subtype === "success" || out) {
            finish(null, out);
          } else {
            const resultText = typeof ev.result === "string" ? ev.result : "";
            finish(
              resultText
                ? null
                : new Error(`claude turn failed (${subtype || "unknown"})`),
              resultText,
            );
          }
        }
      };
      claudeSend(session, {
        type: "user",
        message: { role: "user", content },
      });
    });
  } finally {
    session.activeTurn = null;
    session.onEvent = null;
  }
}

function stopClaudeSession(threadKey: string): boolean {
  const session = claudeSessions.get(threadKey);
  if (!session || session.dead) return false;
  claudeSend(session, {
    type: "control_request",
    request_id: `interrupt-${++claudeCtrlSeq}`,
    request: { subtype: "interrupt" },
  });
  return true;
}

// --- Git actions -------------------------------------------------------------
// Ports: GitActionsControl.logic resolveQuickAction/getMenuActionDisabledReason
// (subset), serverRuntimeStartup.autoPullProjects semantics, and
// TextGenerationPresets instruction strings (verbatim). PR creation goes
// through the gh CLI (original uses per-host server drivers; deviation
// recorded in docs/PLAN.md).

export type GitActionId =
  | "commit"
  | "commit_push"
  | "commit_push_pr"
  | "push"
  | "pull"
  | "create_pr";

export interface GitFileChange {
  path: string;
  staged: boolean;
  untracked: boolean;
  additions: number;
  deletions: number;
}

export interface GitStatusSummary {
  branch: string | null;
  hasUpstream: boolean;
  upstreamBranch: string | null;
  ahead: number;
  behind: number;
  isDefaultBranch: boolean;
  hasRemote: boolean;
  hasChanges: boolean;
  files: GitFileChange[];
}

export interface GitQuickAction {
  label: TranslationKey;
  hint?: TranslationKey;
  disabled: boolean;
  action?: GitActionId;
}

/** Parse `git status --porcelain` lines (XY codes + path). */
export function parseGitPorcelain(
  text: string,
): { path: string; staged: boolean; untracked: boolean }[] {
  const out: { path: string; staged: boolean; untracked: boolean }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const x = line[0] ?? " ";
    const y = line[1] ?? " ";
    let path = line.slice(3).trim();
    // Renames print "old -> new"; the new path is the working-tree one.
    const arrow = path.indexOf(" -> ");
    if (arrow >= 0) path = path.slice(arrow + 4);
    if (path.startsWith('"') && path.endsWith('"')) {
      try {
        path = JSON.parse(path) as string;
      } catch {}
    }
    out.push({ path, staged: x !== " " && x !== "?", untracked: x === "?" && y === "?" });
  }
  return out;
}

/** Parse `git diff --numstat HEAD` output into per-path counts. */
export function parseGitNumstat(
  text: string,
): Map<string, { additions: number; deletions: number }> {
  const out = new Map<string, { additions: number; deletions: number }>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [add, del, ...rest] = line.split("\t");
    const path = rest.join("\t").trim();
    if (!path) continue;
    out.set(path, {
      additions: /^\d+$/.test(add ?? "") ? Number(add) : 0,
      deletions: /^\d+$/.test(del ?? "") ? Number(del) : 0,
    });
  }
  return out;
}

/** Port of resolveQuickAction (GitActionsControl.logic.ts), NSH subset:
 * no open-PR knowledge and no publish wizard. */
export function resolveGitQuickAction(
  status: GitStatusSummary | null,
  busy: boolean,
): GitQuickAction {
  if (busy) {
    return { label: "Commit", disabled: true, hint: "Git action in progress." };
  }
  if (!status) {
    return { label: "Commit", disabled: true, hint: "Git status is unavailable." };
  }
  if (!status.branch) {
    return {
      label: "Commit",
      disabled: true,
      hint: "Detached HEAD: check out a branch before pushing or opening a pull request.",
    };
  }
  const ahead = status.ahead > 0;
  const behind = status.behind > 0;
  if (status.hasChanges) {
    if (behind || (!status.hasUpstream && !status.hasRemote)) {
      return { label: "Commit", disabled: false, action: "commit" };
    }
    if (status.isDefaultBranch) {
      return { label: "Commit & push", disabled: false, action: "commit_push" };
    }
    return { label: "Commit, push & PR", disabled: false, action: "commit_push_pr" };
  }
  if (!status.hasUpstream) {
    if (!status.hasRemote) {
      return {
        label: "Publish repository",
        disabled: true,
        hint: "Add an \"origin\" remote before publishing.",
      };
    }
    if (!ahead) {
      return { label: "Push", disabled: true, hint: "No local commits to push." };
    }
    return status.isDefaultBranch
      ? { label: "Push", disabled: false, action: "push" }
      : { label: "Push & create PR", disabled: false, action: "create_pr" };
  }
  if (ahead && behind) {
    return {
      label: "Sync ref",
      disabled: true,
      hint: "Branch has diverged from upstream. Rebase/merge first.",
    };
  }
  if (behind) {
    return { label: "Pull", disabled: false, action: "pull" };
  }
  if (ahead) {
    return status.isDefaultBranch
      ? { label: "Push", disabled: false, action: "push" }
      : { label: "Push & create PR", disabled: false, action: "create_pr" };
  }
  return {
    label: "Commit",
    disabled: true,
    hint: "Branch is up to date. No action needed.",
  };
}

/** Port of the GitActionsControl menu items (Commit/Push/Create PR). */
export function gitMenuItems(
  status: GitStatusSummary | null,
  busy: boolean,
): { id: GitActionId; label: TranslationKey; disabled: boolean }[] {
  const canCommit = !busy && !!status?.branch && !!status?.hasChanges;
  const commit = { id: "commit" as GitActionId, label: "Commit" as TranslationKey, disabled: !canCommit };
  if (!status?.hasRemote) return [commit];
  const canPush =
    !busy && !!status?.branch && status.behind === 0 && status.ahead > 0;
  const canCreatePr =
    !busy && !!status?.branch && status.ahead > 0 && status.behind === 0;
  return [
    commit,
    { id: "push" as GitActionId, label: "Push" as TranslationKey, disabled: !canPush },
    {
      id: "create_pr" as GitActionId,
      label: "Create PR" as TranslationKey,
      disabled: !canCreatePr,
    },
  ];
}

async function runGitText(args: string[], cwd: string, timeoutMs = 30000): Promise<string> {
  const r = await run("git", args, { cwd, timeoutMs });
  if (r.code != null && r.code !== 0) {
    throw new Error(r.stderr.trim().slice(0, 300) || `git ${args[0]} exited ${r.code}`);
  }
  return r.stdout;
}

async function runGitQuiet(args: string[], cwd: string): Promise<string | null> {
  try {
    return await runGitText(args, cwd, 10000);
  } catch {
    return null;
  }
}

export async function gitStatusSummary(cwdRaw: string): Promise<GitStatusSummary | null> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return null;
  try {
    const branchOut = (await runGitQuiet(["rev-parse", "--abbrev-ref", "HEAD"], cwd))?.trim();
    const branch = branchOut && branchOut !== "HEAD" ? branchOut : null;
    const remoteOut = await runGitQuiet(["remote"], cwd);
    const hasRemote = !!remoteOut?.trim();
    const upstreamOut = (await runGitQuiet(["rev-parse", "--abbrev-ref", "@{upstream}"], cwd))?.trim();
    const hasUpstream = !!upstreamOut;
    const upstreamBranch = hasUpstream && upstreamOut.includes("/")
      ? upstreamOut.slice(upstreamOut.indexOf("/") + 1)
      : hasUpstream
        ? upstreamOut
        : null;
    let ahead = 0;
    let behind = 0;
    if (hasUpstream) {
      const counts = await runGitQuiet(
        ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"],
        cwd,
      );
      const parts = (counts ?? "").trim().split(/\s+/).map(Number);
      if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
        behind = parts[0];
        ahead = parts[1];
      }
    }
    const defaultOut = (
      await runGitQuiet(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], cwd)
    )?.trim();
    const defaultBranch = defaultOut?.startsWith("origin/")
      ? defaultOut.slice("origin/".length)
      : null;
    const porcelain = (await runGitQuiet(["status", "--porcelain"], cwd)) ?? "";
    const numstat = parseGitNumstat(
      (await runGitQuiet(["diff", "--numstat", "HEAD"], cwd)) ?? "",
    );
    const files: GitFileChange[] = parseGitPorcelain(porcelain).map((f) => ({
      ...f,
      additions: numstat.get(f.path)?.additions ?? 0,
      deletions: numstat.get(f.path)?.deletions ?? 0,
    }));
    return {
      branch,
      hasUpstream,
      upstreamBranch,
      ahead,
      behind,
      isDefaultBranch: !!branch && !!defaultBranch && branch === defaultBranch,
      hasRemote,
      hasChanges: files.length > 0,
      files,
    };
  } catch {
    return null;
  }
}

/** Startup auto-pull (serverRuntimeStartup.autoPullProjects semantics):
 * pull only on the default branch, with upstream, nothing ahead, behind,
 * and a clean tree. Returns the skip reason instead of throwing. */
export async function autoPullProject(
  cwdRaw: string,
): Promise<{ pulled: boolean; reason: string }> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return { pulled: false, reason: "no-cwd" };
  const status = await gitStatusSummary(cwd);
  if (!status) return { pulled: false, reason: "not-a-repository" };
  if (!status.isDefaultBranch) return { pulled: false, reason: "not-default-branch" };
  if (!status.hasUpstream) return { pulled: false, reason: "no-upstream" };
  if (status.ahead > 0) return { pulled: false, reason: "local-commits" };
  if (status.behind <= 0) return { pulled: false, reason: "up-to-date" };
  if (status.hasChanges) return { pulled: false, reason: "working-tree-changes" };
  try {
    await runGitText(["pull", "--ff-only"], cwd, 60000);
    return { pulled: true, reason: "pulled" };
  } catch (e) {
    return { pulled: false, reason: errorText(e) };
  }
}

export async function gitPull(cwdRaw: string): Promise<void> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) throw new Error("No project directory");
  await runGitText(["pull"], cwd, 120000);
}

export async function gitPush(cwdRaw: string): Promise<void> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) throw new Error("No project directory");
  const status = await gitStatusSummary(cwd);
  if (!status?.branch) throw new Error("Detached HEAD: check out a branch before pushing.");
  if (!status.hasUpstream) {
    await runGitText(["push", "-u", "origin", status.branch], cwd, 120000);
  } else {
    await runGitText(["push"], cwd, 120000);
  }
}

export async function gitCommitFiles(
  cwdRaw: string,
  paths: string[],
  message: string,
): Promise<void> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) throw new Error("No project directory");
  if (!paths.length) throw new Error("No files selected");
  await runGitText(["add", "--", ...paths], cwd);
  await runGitText(["commit", "-m", message], cwd, 60000);
}

export async function gitDiffForPaths(cwdRaw: string, paths?: string[]): Promise<string> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return "";
  try {
    const out = await runGitText(
      ["diff", "HEAD", ...(paths?.length ? ["--", ...paths] : [])],
      cwd,
      60000,
    );
    return out.slice(0, 12000);
  } catch {
    return "";
  }
}

export async function gitRecentSubjects(cwdRaw: string): Promise<string[]> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return [];
  const out = await runGitQuiet(["log", "--format=%s", "-8"], cwd);
  return (out ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
}

export async function gitCommitsAhead(cwdRaw: string): Promise<string[]> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return [];
  const ranged = await runGitQuiet(["log", "--format=%s", "@{upstream}..HEAD"], cwd);
  const source =
    ranged ??
    (await runGitQuiet(["log", "--format=%s", "origin/main..HEAD"], cwd)) ??
    (await runGitQuiet(["log", "--format=%s", "-20"], cwd));
  return (source ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
}

/** Parse a PR URL out of gh output. */
export function parsePrUrl(text: string): string | null {
  const m = /https:\/\/github\.com\/\S+\/pull\/\d+/.exec(text);
  return m ? m[0] : null;
}

export async function createGhPr(
  cwdRaw: string,
  title: string,
  body: string,
): Promise<string> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) throw new Error("No project directory");
  const bodyPath = `${isolatedDataDir()}/pr-body.md`;
  try {
    await writeFile(bodyPath, body);
  } catch (e) {
    throw new Error(`Cannot write PR body file: ${errorText(e)}`);
  }
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  const r = await run(
    "/bin/zsh",
    [
      "-ilc",
      `exec gh pr create --title ${q(title)} --body-file ${q(bodyPath)}`,
    ],
    { cwd, timeoutMs: 120000 },
  );
  if (r.code != null && r.code !== 0) {
    throw new Error(r.stderr.trim().slice(0, 400) || `gh pr create exited ${r.code}`);
  }
  const url = parsePrUrl(r.stdout);
  if (!url) throw new Error(r.stdout.trim().slice(0, 300) || "gh did not return a PR URL");
  return url;
}

const PR_TEMPLATE_CANDIDATES = [
  ".github/pull_request_template.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  "docs/pull_request_template.md",
  "PULL_REQUEST_TEMPLATE.md",
  "pull_request_template.md",
];

export async function readPrTemplate(cwdRaw: string): Promise<string | null> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) return null;
  for (const rel of PR_TEMPLATE_CANDIDATES) {
    try {
      const text = await readFile(`${cwd}/${rel}`, "utf8");
      if (text.trim()) return text.slice(0, 4000);
    } catch {}
  }
  return null;
}

// TextGenerationPresets.ts instruction strings (verbatim).
const CONVENTIONAL_COMMIT_INSTRUCTIONS =
  "Use Conventional Commits when generating commit subjects. Prefer the narrowest accurate type and include a scope only when it is obvious from the diff. Start the description after the colon with a lowercase word, never a proper noun or acronym, because commitlint rejects a capitalized description.";
const CONVENTIONAL_PR_INSTRUCTIONS =
  "Keep the change request title concise. When the listed commits use Conventional Commits, write the title as a Conventional Commit subject too, for example 'feat(web): add a recorder', with the narrowest accurate type, a scope only when obvious, and a lowercase description. Otherwise do not force Conventional Commit syntax into the title.";
const REPO_COMMIT_INSTRUCTIONS =
  "Follow the repository's established commit message style when examples are available.";
const REPO_PR_INSTRUCTIONS =
  "Follow the repository's established change request title and body style when examples are available.";

export function buildCommitPrompt(input: {
  styleMode: "repo_conventions" | "conventional_commits" | "custom";
  customInstructions: string;
  diff: string;
  recentSubjects: string[];
}): string {
  const instructions =
    input.styleMode === "conventional_commits"
      ? CONVENTIONAL_COMMIT_INSTRUCTIONS
      : input.styleMode === "custom" && input.customInstructions.trim()
        ? input.customInstructions.trim()
        : REPO_COMMIT_INSTRUCTIONS;
  const examples =
    input.styleMode === "repo_conventions" && input.recentSubjects.length
      ? `\nRecent commit subjects for style:\n${input.recentSubjects.map((s) => `- ${s}`).join("\n")}\n`
      : "";
  return `${instructions}${examples}\nWrite only the commit subject line (no quotes, no explanation) for the following diff:\n\n${input.diff.slice(0, 12000)}`;
}

export function buildPrPrompt(input: {
  styleMode: "repo_conventions" | "conventional_commits" | "custom";
  customInstructions: string;
  commits: string[];
  diffStat: string;
  template: string | null;
}): string {
  const instructions =
    input.styleMode === "conventional_commits"
      ? CONVENTIONAL_PR_INSTRUCTIONS
      : input.styleMode === "custom" && input.customInstructions.trim()
        ? input.customInstructions.trim()
        : REPO_PR_INSTRUCTIONS;
  const templateBlock = input.template
    ? `\nThe repository pull request template is:\n${input.template}\nFollow its structure.\n`
    : "";
  return `${instructions}${templateBlock}\nReply with the pull request title on the first line, a blank line, then the body in Markdown. Do not add commentary.\n\nCommits:\n${input.commits.map((s) => `- ${s}`).join("\n")}\n\nDiffstat:\n${input.diffStat.slice(0, 4000)}`;
}

/** Split a generated PR reply into title + body. */
export function parseGeneratedPr(text: string): { title: string; body: string } {
  const clean = text.trim().replace(/^"+|"+$/g, "");
  const nl = clean.indexOf("\n");
  if (nl < 0) return { title: clean, body: "" };
  return { title: clean.slice(0, nl).trim(), body: clean.slice(nl + 1).trim() };
}

/** Kill any stdio transport child for a thread key (one-shot textgen). */
export function disposeStdioThread(threadKey: string): void {
  const kill = (child: { kill: () => void } | undefined) => {
    try {
      child?.kill();
    } catch {}
  };
  kill(piSessions.get(threadKey)?.child);
  piSessions.delete(threadKey);
  kill(acpSessions.get(threadKey)?.child);
  acpSessions.delete(threadKey);
  kill(codexSessions.get(threadKey)?.child);
  codexSessions.delete(threadKey);
  kill(claudeSessions.get(threadKey)?.child);
  claudeSessions.delete(threadKey);
  claudeThreadSessions.delete(threadKey);
}

/** One-shot text generation through the selected provider transport. */
export async function generateTextWithModel(input: {
  model: ModelSelection | null;
  workspace: string;
  prompt: string;
}): Promise<string> {
  const key = `textgen-${Date.now()}`;
  let out = "";
  try {
    out = await promptOpenCodeStreaming(
      key,
      "",
      input.prompt,
      {
        onText: (full) => {
          out = full;
        },
        onTool: () => {},
      },
      {
        model: input.model,
        permissionMode: "supervised",
        workspace: input.workspace,
        timeoutMs: 120000,
      },
    );
    return out.trim();
  } finally {
    disposeStdioThread(key);
  }
}
// --- Worktree creation -------------------------------------------------------
// Ports: ThreadLaunchService base resolution (start-from-origin fetches the
// default branch; fallback to local default branch, then HEAD) and
// BranchNamingSettings modes. NSH capability roots force the checkout to
// live inside the project: default path is <project>/.git/t1code-worktrees/
// <slug> (invisible to the main checkout's git status, probe-verified);
// a custom worktreesDirectory is honored only inside the project root.

export function slugifyBranchPart(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "thread";
}

export function staticBranchName(text: string, prefix: string): string {
  const slug = slugifyBranchPart(text);
  const p = prefix.trim();
  if (!p) return slug;
  return p.endsWith("/") ? `${p}${slug}` : `${p}/${slug}`;
}

export function sanitizeGeneratedBranch(
  text: string,
  fallbackText: string,
  prefix: string,
): string {
  const first = text
    .trim()
    .split("\n")[0]
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (/^[A-Za-z0-9][A-Za-z0-9/_-]*$/.test(first) && !first.includes("..")) {
    return first.slice(0, 80);
  }
  return staticBranchName(fallbackText, prefix);
}

export function buildBranchNamePrompt(input: {
  mode: "static" | "semantic" | "custom";
  instructions: string;
  userText: string;
}): string | null {
  if (input.mode === "semantic") {
    return `Choose a git branch name for this work. Use a semantic prefix such as feat/, fix/, or refactor/ followed by a short kebab-case description. Reply with only the branch name.\n\nRequest: ${input.userText}`;
  }
  if (input.mode === "custom") {
    return `${input.instructions.trim()}\n\nReply with only the complete branch name; no prefix or suffix is added.\n\nRequest: ${input.userText}`;
  }
  return null;
}

export function worktreeTargetPath(
  cwdAbs: string,
  branch: string,
  worktreesDirectory: string,
): string {
  const slug = branch.replace(/\//g, "-");
  const custom = expandWorkspaceCwd(worktreesDirectory);
  if (custom) {
    if (custom !== cwdAbs && !custom.startsWith(cwdAbs + "/")) {
      throw new Error(
        "Worktrees directory must be inside the project in NSH (capability roots).",
      );
    }
    return `${custom}/${slug}`;
  }
  return `${cwdAbs}/.git/t1code-worktrees/${slug}`;
}

function toDisplayPath(abs: string): string {
  const home = homedir();
  if (home && abs === home) return "~";
  if (home && abs.startsWith(home + "/")) return "~" + abs.slice(home.length);
  return abs;
}

export async function createGitWorktree(
  cwdRaw: string,
  branch: string,
  opts: {
    worktreesDirectory: string;
    startFromOrigin: boolean;
    submodules: "recursive" | "top-level" | "none" | null;
  },
): Promise<{ path: string; branch: string }> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  if (!cwd) throw new Error("No project directory");
  const target = worktreeTargetPath(cwd, branch, opts.worktreesDirectory);
  if (opts.startFromOrigin) {
    try {
      await runGitText(["fetch", "origin"], cwd, 60000);
    } catch {}
  }
  const exists = async (ref: string) =>
    (await runGitQuiet(["rev-parse", "--verify", "--quiet", ref], cwd)) !== null;
  const defOut = (
    await runGitQuiet(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], cwd)
  )?.trim();
  const def = defOut?.startsWith("origin/") ? defOut.slice("origin/".length) : null;
  let base = "HEAD";
  if (opts.startFromOrigin && def && (await exists(`origin/${def}`))) {
    base = `origin/${def}`;
  } else if (def && (await exists(def))) {
    base = def;
  } else if (await exists("main")) {
    base = "main";
  } else if (await exists("master")) {
    base = "master";
  }
  if (await exists(`refs/heads/${branch}`)) {
    await runGitText(["worktree", "add", target, branch], cwd, 120000);
  } else {
    await runGitText(["worktree", "add", target, "-b", branch, base], cwd, 120000);
  }
  if (opts.submodules === "recursive" || opts.submodules === "top-level") {
    try {
      await runGitText(
        [
          "submodule",
          "update",
          "--init",
          ...(opts.submodules === "recursive" ? ["--recursive"] : []),
        ],
        target,
        180000,
      );
    } catch {}
  }
  return { path: toDisplayPath(target), branch };
}

export async function removeGitWorktree(
  cwdRaw: string,
  wtRaw: string,
): Promise<boolean> {
  const cwd = expandWorkspaceCwd(cwdRaw);
  const wt = expandWorkspaceCwd(wtRaw);
  if (!cwd || !wt) return false;
  try {
    await runGitText(["worktree", "remove", wt], cwd, 60000);
    return true;
  } catch {
    return false;
  }
}
// --- MCP server discovery / editing / probing ---------------------------------
// Sources mirror the original server-side discovery
// (apps/server/src/mcp/AgentMcpServers.ts): Claude .claude.json (user +
// per-project), Codex config.toml [mcp_servers.*], Grok Build
// ~/.cursor/mcp.json, Kiro ~/.kiro/settings/mcp.json, Antigravity
// ~/.gemini/antigravity/mcp_config.json, fx ~/.fx/mcp.json — plus
// OpenCode ~/.config/opencode/opencode.json "mcp" (NSH addition: it is
// the config the opencode serve actually reads). The original copies
// found servers into its own registry and never edits agent files;
// NSH has no registry, so edits write back to the source file
// (JSON files are re-serialized; TOML sections are replaced textually).

export type McpTransport =
  | {
      type: "stdio";
      command: string;
      args: string[];
      env: { name: string; value: string }[];
      envPassthrough?: string[];
    }
  | {
      type: "http";
      url: string;
      headers: { name: string; value: string }[];
      bearerEnvVar?: string;
    }
  | { type: "unsupported"; kind: string };

export interface McpServerEntry {
  sourceId: string;
  sourceLabel: string;
  name: string;
  project?: string;
  disabled: boolean;
  transport: McpTransport;
}

type McpSourceKind = "claude" | "codex" | "opencode" | "json";

export interface McpSourceDef {
  id: string;
  label: string;
  path: string;
  kind: McpSourceKind;
}

export function mcpSourceDefs(home: string): McpSourceDef[] {
  return [
    { id: "claudeAgent", label: "Claude", path: `${home}/.claude.json`, kind: "claude" },
    { id: "codex", label: "Codex", path: `${home}/.codex/config.toml`, kind: "codex" },
    { id: "cursor", label: "Grok Build", path: `${home}/.cursor/mcp.json`, kind: "json" },
    { id: "kiro", label: "Kiro", path: `${home}/.kiro/settings/mcp.json`, kind: "json" },
    {
      id: "antigravity",
      label: "Antigravity",
      path: `${home}/.gemini/antigravity/mcp_config.json`,
      kind: "json",
    },
    { id: "fx", label: "fx", path: `${home}/.fx/mcp.json`, kind: "json" },
    {
      id: "opencode",
      label: "OpenCode",
      path: `${home}/.config/opencode/opencode.json`,
      kind: "opencode",
    },
  ];
}

function mcpVars(
  record: unknown,
): { name: string; value: string }[] {
  const r = asRecord(record);
  if (!r) return [];
  return Object.entries(r).map(([name, value]) => ({
    name,
    value: typeof value === "string" ? value : String(value ?? ""),
  }));
}

function jsonMcpEntry(
  sourceId: string,
  sourceLabel: string,
  name: string,
  entry: unknown,
  project?: string,
): McpServerEntry | null {
  const e = asRecord(entry);
  if (!e) return null;
  const common = {
    sourceId,
    sourceLabel,
    name,
    ...(project !== undefined ? { project } : {}),
    disabled: e.disabled === true || e.enabled === false,
  };
  const command = typeof e.command === "string" ? e.command : undefined;
  if (command !== undefined) {
    return {
      ...common,
      transport: {
        type: "stdio",
        command,
        args: Array.isArray(e.args)
          ? e.args.filter((a): a is string => typeof a === "string")
          : [],
        env: mcpVars(e.env),
      },
    };
  }
  const url =
    (typeof e.url === "string" ? e.url : undefined) ??
    (typeof e.serverUrl === "string" ? e.serverUrl : undefined) ??
    (typeof e.httpUrl === "string" ? e.httpUrl : undefined);
  if (url === undefined) return null;
  if (e.type === "sse") {
    return { ...common, transport: { type: "unsupported", kind: "sse" } };
  }
  return {
    ...common,
    transport: { type: "http", url, headers: mcpVars(e.headers) },
  };
}

/** Strip // and block comments + trailing commas (JSONC tolerance for reading). */
export function stripJsonComments(text: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function parseJsonText(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(stripJsonComments(text)) as unknown;
    return asRecord(v);
  } catch {
    return null;
  }
}

export function parseJsonMcpServers(
  text: string,
  sourceId: string,
  sourceLabel: string,
): McpServerEntry[] {
  const file = parseJsonText(text);
  const servers = asRecord(file?.mcpServers);
  if (!servers) return [];
  return Object.entries(servers)
    .map(([name, entry]) => jsonMcpEntry(sourceId, sourceLabel, name, entry))
    .filter((x): x is McpServerEntry => x !== null);
}

export function parseClaudeMcpServers(
  text: string,
  sourceId: string,
  sourceLabel: string,
): McpServerEntry[] {
  const file = parseJsonText(text);
  if (!file) return [];
  const out = parseJsonMcpServers(text, sourceId, sourceLabel);
  const projects = asRecord(file.projects);
  if (projects) {
    for (const [folder, proj] of Object.entries(projects)) {
      const servers = asRecord(asRecord(proj)?.mcpServers);
      if (!servers) continue;
      for (const [name, entry] of Object.entries(servers)) {
        const parsed = jsonMcpEntry(sourceId, sourceLabel, name, entry, folder);
        if (parsed) out.push(parsed);
      }
    }
  }
  return out;
}

export function parseOpencodeMcp(
  text: string,
  sourceId: string,
  sourceLabel: string,
): McpServerEntry[] {
  const file = parseJsonText(text);
  const mcp = asRecord(file?.mcp);
  if (!mcp) return [];
  const out: McpServerEntry[] = [];
  for (const [name, raw] of Object.entries(mcp)) {
    const e = asRecord(raw);
    if (!e) continue;
    const disabled = e.enabled === false;
    if (e.type === "remote" && typeof e.url === "string") {
      out.push({
        sourceId,
        sourceLabel,
        name,
        disabled,
        transport: { type: "http", url: e.url, headers: mcpVars(e.headers) },
      });
      continue;
    }
    const command = Array.isArray(e.command)
      ? e.command.filter((a): a is string => typeof a === "string")
      : [];
    if (command.length) {
      out.push({
        sourceId,
        sourceLabel,
        name,
        disabled,
        transport: {
          type: "stdio",
          command: command[0],
          args: command.slice(1),
          env: mcpVars(e.environment),
        },
      });
    }
  }
  return out;
}

function tomlStringValue(raw: string): string | null {
  const t = raw.trim();
  if (t.startsWith('"')) {
    try {
      return JSON.parse(t) as string;
    } catch {
      return null;
    }
  }
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1);
  return null;
}

function tomlStringArray(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  const out: string[] = [];
  let cur = "";
  let inStr: string | null = null;
  let esc = false;
  for (const c of inner) {
    if (inStr) {
      cur += c;
      if (esc) esc = false;
      else if (c === "\\" && inStr === '"') esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      cur += c;
    } else if (c === ",") {
      const v = tomlStringValue(cur);
      if (v !== null) out.push(v);
      cur = "";
    } else {
      cur += c;
    }
  }
  const last = tomlStringValue(cur);
  if (last !== null) out.push(last);
  return out;
}

/** Parse [mcp_servers.<name>] tables from Codex config.toml (subset). */
export function parseCodexToml(
  text: string,
  sourceId: string,
  sourceLabel: string,
): McpServerEntry[] {
  interface Section {
    name: string;
    kind: "main" | "env" | "http_headers";
    lines: Record<string, string>;
  }
  const sections: Section[] = [];
  let current: Section | null = null;
  let pendingKey: string | null = null;
  let pendingValue = "";
  const flushPending = () => {
    if (current && pendingKey) current.lines[pendingKey] = pendingValue.trim();
    pendingKey = null;
    pendingValue = "";
  };
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    const header = /^\[mcp_servers\.((?:"((?:[^"\\]|\\.)*)")|([^\]]+))\]\s*$/.exec(line);
    if (header) {
      flushPending();
      let name = header[2] ?? header[3] ?? "";
      try {
        name = header[2] ? (JSON.parse(`"${name}"`) as string) : name.trim();
      } catch {}
      let kind: Section["kind"] = "main";
      const suffix = /\.(env|http_headers)$/.exec(name);
      if (suffix) {
        kind = suffix[1] === "env" ? "env" : "http_headers";
        name = name.slice(0, name.length - suffix[0].length);
      }
      current = { name: name.trim(), kind, lines: {} };
      sections.push(current);
      continue;
    }
    if (/^\[/.test(line)) {
      flushPending();
      current = null;
      continue;
    }
    if (!current) continue;
    if (pendingKey) {
      pendingValue += ` ${line}`;
      if (pendingValue.includes("]")) flushPending();
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+|"[^"]+")\s*=\s*(.*)$/.exec(line);
    if (kv) {
      const key = kv[1].replace(/^"|"$/g, "");
      pendingKey = key;
      pendingValue = kv[2];
      if (!pendingValue.startsWith("[") || pendingValue.includes("]")) flushPending();
    }
  }
  flushPending();
  const byName = new Map<string, McpServerEntry>();
  const envByName = new Map<string, { name: string; value: string }[]>();
  const headersByName = new Map<string, { name: string; value: string }[]>();
  for (const s of sections) {
    if (s.kind === "env") {
      envByName.set(
        s.name,
        Object.entries(s.lines).flatMap(([k, v]) => {
          const val = tomlStringValue(v);
          return val !== null ? [{ name: k, value: val }] : [];
        }),
      );
    } else if (s.kind === "http_headers") {
      headersByName.set(
        s.name,
        Object.entries(s.lines).flatMap(([k, v]) => {
          const val = tomlStringValue(v);
          return val !== null ? [{ name: k, value: val }] : [];
        }),
      );
    }
  }
  for (const s of sections) {
    if (s.kind !== "main" || byName.has(s.name)) continue;
    const disabled = s.lines.enabled?.trim() === "false";
    const base = { sourceId, sourceLabel, name: s.name, disabled };
    const command = s.lines.command ? tomlStringValue(s.lines.command) : null;
    if (command !== null && command !== undefined) {
      const env: { name: string; value: string }[] = [];
      const passthrough: string[] = [];
      for (const e of envByName.get(s.name) ?? []) {
        const m = /^\$\{([A-Za-z_][A-Za-z0-9_]*):-\}$/.exec(e.value);
        if (m) passthrough.push(m[1]);
        else env.push(e);
      }
      if (s.lines.env_vars) {
        for (const v of tomlStringArray(s.lines.env_vars)) passthrough.push(v);
      }
      byName.set(s.name, {
        ...base,
        transport: {
          type: "stdio",
          command,
          args: s.lines.args ? tomlStringArray(s.lines.args) : [],
          env,
          ...(passthrough.length ? { envPassthrough: passthrough } : {}),
        },
      });
      continue;
    }
    const url = s.lines.url ? tomlStringValue(s.lines.url) : null;
    if (url) {
      const bearer = s.lines.bearer_token_env_var
        ? tomlStringValue(s.lines.bearer_token_env_var)
        : null;
      const headers = [...(headersByName.get(s.name) ?? [])];
      // A literal Authorization: Bearer ${VAR} written by hand stays a header.
      byName.set(s.name, {
        ...base,
        transport: {
          type: "http",
          url,
          headers,
          ...(bearer ? { bearerEnvVar: bearer } : {}),
        },
      });
    }
  }
  return [...byName.values()];
}

function tomlNameSegment(name: string): string {
  return /^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name);
}

function tomlEscape(s: string): string {
  return JSON.stringify(s);
}

/** Replace/remove one [mcp_servers.<name>] block set in TOML text (pure). */
export function applyCodexTomlEdit(
  text: string,
  name: string,
  entry: McpServerEntry | null,
): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const header = /^\s*\[mcp_servers\./.test(line);
    if (header) {
      const h = /^\s*\[mcp_servers\.((?:"((?:[^"\\]|\\.)*)")|([^\]]+))\]/.exec(line);
      let hname = h?.[2] ?? h?.[3] ?? "";
      try {
        hname = h?.[2] ? (JSON.parse(`"${hname}"`) as string) : hname.trim();
      } catch {}
      const suffix = /\.(env|http_headers)$/.exec(hname);
      const base = suffix ? hname.slice(0, hname.length - suffix[0].length) : hname;
      skipping = base === name;
      if (skipping) continue;
    } else if (/^\s*\[/.test(line)) {
      skipping = false;
    }
    if (!skipping) out.push(line);
  }
  let result = out.join("\n");
  if (!entry) return result;
  const seg = tomlNameSegment(name);
  const block: string[] = [`[mcp_servers.${seg}]`];
  const t = entry.transport;
  if (t.type === "stdio") {
    block.push(`command = ${tomlEscape(t.command)}`);
    if (t.args.length) {
      block.push(`args = [${t.args.map(tomlEscape).join(", ")}]`);
    }
    if (t.envPassthrough?.length) {
      block.push(`env_vars = [${t.envPassthrough.map(tomlEscape).join(", ")}]`);
    }
  } else if (t.type === "http") {
    block.push(`url = ${tomlEscape(t.url)}`);
    if (t.bearerEnvVar) block.push(`bearer_token_env_var = ${tomlEscape(t.bearerEnvVar)}`);
  }
  if (entry.disabled) block.push("enabled = false");
  if (t.type === "stdio" && t.env.length) {
    block.push("", `[mcp_servers.${seg}.env]`);
    for (const e of t.env) block.push(`${e.name} = ${tomlEscape(e.value)}`);
  }
  if (t.type === "http" && t.headers.length) {
    block.push("", `[mcp_servers.${seg}.http_headers]`);
    for (const h of t.headers) block.push(`${h.name} = ${tomlEscape(h.value)}`);
  }
  if (result && !result.endsWith("\n")) result += "\n";
  if (result.trim()) result += "\n";
  result += block.join("\n") + "\n";
  return result;
}

/** Upsert/delete one entry in a JSON mcpServers/opencode-mcp document (pure). */
export function applyJsonMcpEdit(
  text: string | null,
  kind: "json" | "claude" | "opencode",
  name: string,
  entry: McpServerEntry | null,
): string {
  const file = (text ? parseJsonText(text) : null) ?? {};
  const containerKey = kind === "opencode" ? "mcp" : "mcpServers";
  const container: Record<string, unknown> = {
    ...(asRecord(file[containerKey]) ?? {}),
  };
  if (!entry) {
    delete container[name];
  } else {
    const existing = asRecord(container[name]) ?? {};
    const next: Record<string, unknown> = { ...existing };
    const t = entry.transport;
    if (kind === "opencode") {
      if (t.type === "stdio") {
        next.type = "local";
        next.command = [t.command, ...t.args];
        const env: Record<string, string> = {};
        for (const e of t.env) env[e.name] = e.value;
        if (Object.keys(env).length) next.environment = env;
        else delete next.environment;
        delete next.url;
        delete next.headers;
      } else if (t.type === "http") {
        next.type = "remote";
        next.url = t.url;
        const headers: Record<string, string> = {};
        for (const h of t.headers) headers[h.name] = h.value;
        if (Object.keys(headers).length) next.headers = headers;
        else delete next.headers;
        delete next.command;
        delete next.environment;
      }
      if (entry.disabled) next.enabled = false;
      else delete next.enabled;
    } else {
      if (t.type === "stdio") {
        next.command = t.command;
        next.args = [...t.args];
        const env: Record<string, string> = {};
        for (const e of t.env) env[e.name] = e.value;
        if (Object.keys(env).length) next.env = env;
        else delete next.env;
        delete next.url;
        delete next.headers;
      } else if (t.type === "http") {
        next.url = t.url;
        delete next.command;
        delete next.args;
        delete next.env;
        const headers: Record<string, string> = {};
        for (const h of t.headers) headers[h.name] = h.value;
        if (Object.keys(headers).length) next.headers = headers;
        else delete next.headers;
      }
      if (entry.disabled) next.disabled = true;
      else delete next.disabled;
      delete next.enabled;
    }
    container[name] = next;
  }
  file[containerKey] = container;
  return JSON.stringify(file, null, 2) + "\n";
}

export async function discoverMcpServers(): Promise<{
  entries: McpServerEntry[];
  errors: { sourceId: string; message: string }[];
}> {
  const home = safeHomedir();
  const entries: McpServerEntry[] = [];
  const errors: { sourceId: string; message: string }[] = [];
  if (!home) return { entries, errors: [{ sourceId: "fs", message: "No home directory" }] };
  for (const def of mcpSourceDefs(home)) {
    let text: string;
    try {
      // ~/.claude.json needs the ${homeDir} read grant: an exact-file
      // grant fails ENOTDIR in NSH fs (see nsh.json capabilities).
      text = await readFile(def.path, "utf8");
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "ENOENT") {
        errors.push({ sourceId: def.id, message: errorText(e) });
      }
      continue;
    }
    try {
      const parsed =
        def.kind === "codex"
          ? parseCodexToml(text, def.id, def.label)
          : def.kind === "claude"
            ? parseClaudeMcpServers(text, def.id, def.label)
            : def.kind === "opencode"
              ? parseOpencodeMcp(text, def.id, def.label)
              : parseJsonMcpServers(text, def.id, def.label);
      entries.push(...parsed);
    } catch (e) {
      errors.push({ sourceId: def.id, message: errorText(e) });
    }
  }
  return { entries, errors };
}

export async function saveMcpServer(entry: McpServerEntry): Promise<void> {
  const home = safeHomedir();
  if (!home) throw new Error("No home directory");
  const def = mcpSourceDefs(home).find((d) => d.id === entry.sourceId);
  if (!def) throw new Error(`Unknown MCP source ${entry.sourceId}`);
  if (def.kind === "claude" && entry.project) {
    throw new Error("Per-project Claude servers are read-only in NSH.");
  }
  let text: string | null = null;
  try {
    text = await readFile(def.path, "utf8");
  } catch (e) {
    if ((e as { code?: string }).code !== "ENOENT") throw e;
  }
  const next =
    def.kind === "codex"
      ? applyCodexTomlEdit(text ?? "", entry.name, entry)
      : applyJsonMcpEdit(text, def.kind === "opencode" ? "opencode" : def.kind === "claude" ? "claude" : "json", entry.name, entry);
  await writeFile(def.path, next);
}

export async function deleteMcpServer(
  sourceId: string,
  name: string,
): Promise<void> {
  const home = safeHomedir();
  if (!home) throw new Error("No home directory");
  const def = mcpSourceDefs(home).find((d) => d.id === sourceId);
  if (!def) throw new Error(`Unknown MCP source ${sourceId}`);
  let text: string;
  try {
    text = await readFile(def.path, "utf8");
  } catch {
    return;
  }
  const next =
    def.kind === "codex"
      ? applyCodexTomlEdit(text, name, null)
      : applyJsonMcpEdit(text, def.kind === "opencode" ? "opencode" : def.kind === "claude" ? "claude" : "json", name, null);
  await writeFile(def.path, next);
}

/** MCP probe: initialize (+ tools/list) over stdio or HTTP. Best-effort. */
export async function probeMcpServer(
  entry: McpServerEntry,
): Promise<{ ok: boolean; detail: string }> {
  const t = entry.transport;
  try {
    if (t.type === "stdio") return await probeMcpStdio(entry);
    if (t.type === "http") return await probeMcpHttp(entry);
    return { ok: false, detail: `Unsupported transport: ${t.kind}` };
  } catch (e) {
    return { ok: false, detail: errorText(e) };
  }
}

function parseMcpToolsPayload(payload: unknown): string[] {
  const tools = asRecord(payload)?.tools;
  if (!Array.isArray(tools)) return [];
  return tools
    .map((x) => asRecord(x)?.name)
    .filter((x): x is string => typeof x === "string");
}

async function probeMcpStdio(
  entry: McpServerEntry,
): Promise<{ ok: boolean; detail: string }> {
  const t = entry.transport as Extract<McpTransport, { type: "stdio" }>;
  const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
  const child = spawn(
    "/bin/zsh",
    [
      "-ilc",
      `${shellEnvPrefix(t.env.map((e) => ({ name: e.name, value: expandEnvValue(e.value) })))}exec ${q(t.command)} ${t.args.map(q).join(" ")}`.trim(),
    ],
    { stdin: "pipe", lines: true, cwd: isolatedDataDir() },
  );
  const send = (rec: unknown) => {
    try {
      child.write(JSON.stringify(rec) + "\n");
    } catch {}
  };
  const result = await new Promise<{ ok: boolean; detail: string }>((resolve) => {
    const tools: string[] = [];
    let toolsAsked = false;
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve(
        tools.length
          ? { ok: true, detail: `${tools.length} tools: ${tools.slice(0, 12).join(", ")}` }
          : { ok: false, detail: "Timed out waiting for MCP response" },
      );
    }, 12000);
    child.on("stdout", (line: string) => {
      let msg: Record<string, unknown> | null = null;
      try {
        msg = asRecord(JSON.parse((line as string).trim()));
      } catch {
        return;
      }
      if (!msg) return;
      if (msg.id === 1 && !toolsAsked) {
        toolsAsked = true;
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
        send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      } else if (msg.id === 2) {
        const names = parseMcpToolsPayload(msg.result);
        tools.push(...names);
        clearTimeout(timer);
        try {
          child.kill();
        } catch {}
        resolve({
          ok: true,
          detail: names.length
            ? `${names.length} tools: ${names.slice(0, 12).join(", ")}`
            : "Connected (no tools listed)",
        });
      } else if (msg.error && (msg.id === 1 || msg.id === 2)) {
        clearTimeout(timer);
        try {
          child.kill();
        } catch {}
        resolve({ ok: false, detail: errorText(asRecord(msg.error)?.message ?? "MCP error") });
      }
    });
    child.on("exit", () => {
      clearTimeout(timer);
      resolve(
        tools.length
          ? { ok: true, detail: `${tools.length} tools: ${tools.slice(0, 12).join(", ")}` }
          : { ok: false, detail: "Server exited before responding" },
      );
    });
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "t1code-nsh", version: "1.0.0" },
      },
    });
  });
  return result;
}

function expandEnvValue(v: string): string {
  return v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-\}/g, "$$$1");
}

/** Split a command-args string on whitespace, honoring single/double quotes. */
export function splitCommandArgs(text: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

export function listMcpSources(): McpSourceDef[] {
  const home = safeHomedir();
  return home ? mcpSourceDefs(home) : [];
}

async function probeMcpHttp(
  entry: McpServerEntry,
): Promise<{ ok: boolean; detail: string }> {
  const t = entry.transport as Extract<McpTransport, { type: "http" }>;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  for (const h of t.headers) headers[h.name] = h.value;
  if (t.bearerEnvVar) headers.Authorization = `Bearer ${"${" + t.bearerEnvVar + "}"}`;
  const post = async (body: unknown, sessionId?: string) => {
    const res = await fetch(t.url, {
      method: "POST",
      headers: sessionId ? { ...headers, "Mcp-Session-Id": sessionId } : headers,
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let payload: unknown = null;
    try {
      payload = JSON.parse(text);
    } catch {
      const dataLine = text
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .pop();
      if (dataLine) {
        try {
          payload = JSON.parse(dataLine.slice(5).trim());
        } catch {}
      }
    }
    return { status: res.status, payload, sessionId: res.headers.get("mcp-session-id") };
  };
  const init = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "t1code-nsh", version: "1.0.0" },
    },
  });
  if (init.status >= 400) {
    return { ok: false, detail: `HTTP ${init.status}` };
  }
  const list = await post(
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    init.sessionId ?? undefined,
  );
  const names = parseMcpToolsPayload(asRecord(list.payload)?.result ?? list.payload);
  return names.length
    ? { ok: true, detail: `${names.length} tools: ${names.slice(0, 12).join(", ")}` }
    : { ok: true, detail: "Connected (no tools listed)" };
}
// --- Scheduled task scheduling (pure) ---------------------------------------
// Port of nextScheduledRunAt / grace handling from
// apps/server/src/scheduledTasks/Schedule.ts.

export const MIN_SCHEDULED_TASK_INTERVAL_MS = 60_000;

export function parseTimeOfDay(
  value: string,
): { hour: number; minute: number } | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

export function nextScheduledRunAt(
  schedule: ScheduledTaskSchedule,
  fromMs: number,
): number | null {
  if (schedule.type === "interval") {
    return fromMs + Math.max(schedule.everyMs, MIN_SCHEDULED_TASK_INTERVAL_MS);
  }
  if (schedule.type === "once") {
    const t = Date.parse(schedule.runAt);
    return Number.isFinite(t) && t > fromMs ? t : null;
  }
  const time = parseTimeOfDay(schedule.timeOfDay);
  if (!time) return null;
  const weekdays =
    schedule.weekdays && schedule.weekdays.length > 0
      ? new Set(schedule.weekdays)
      : null;
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(fromMs);
    candidate.setDate(candidate.getDate() + offset);
    candidate.setHours(time.hour, time.minute, 0, 0);
    if (candidate.getTime() <= fromMs) continue;
    if (weekdays && !weekdays.has(candidate.getDay())) continue;
    return candidate.getTime();
  }
  return null;
}

/** Next run after a run that started at `startedAtMs` (Schedule.ts rule). */
export function nextRunAfterRun(
  schedule: ScheduledTaskSchedule,
  startedAtMs: number,
  nowMs: number,
): number | null {
  if (schedule.type === "once") {
    return nextScheduledRunAt(schedule, startedAtMs);
  }
  return nextScheduledRunAt(schedule, Math.max(startedAtMs, nowMs));
}

export const MISSED_FIXED_TIME_GRACE_MS = 10 * 60_000;

export function isMissedFixedTimeRun(
  schedule: ScheduledTaskSchedule,
  dueAtMs: number,
  nowMs: number,
): boolean {
  return (
    schedule.type === "fixed_time" && nowMs - dueAtMs > MISSED_FIXED_TIME_GRACE_MS
  );
}

export function describeSchedule(schedule: ScheduledTaskSchedule): string {
  if (schedule.type === "interval") {
    const minutes = Math.round(
      Math.max(schedule.everyMs, MIN_SCHEDULED_TASK_INTERVAL_MS) / 60000,
    );
    return minutes >= 120 && minutes % 60 === 0
      ? t("Every %{n} hours", { n: String(minutes / 60) })
      : t("Every %{n} minutes", { n: String(minutes) });
  }
  if (schedule.type === "once") {
    return t("Once · %{when}", {
      when: new Date(schedule.runAt).toLocaleString(),
    });
  }
  const days = schedule.weekdays?.length
    ? schedule.weekdays
        .map((d: number) =>
          new Date(2024, 0, d).toLocaleDateString(undefined, { weekday: "short" }),
        )
        .join(", ")
    : t("Every day");
  return t("%{days} at %{time}", { days, time: schedule.timeOfDay });
}

/** Drop any provider session binding for a thread (fresh_session runs). */
export function resetProviderSession(threadId: string): void {
  sessionByThread.delete(threadId);
  disposeStdioThread(threadId);
}
// --- Snooze presets (pure; port of client-runtime threadSettled) ------------

export const INDEFINITE_SNOOZE_UNTIL = Date.parse("9999-12-31T23:59:59.000Z");

export function isIndefiniteSnooze(untilMs: number): boolean {
  return untilMs >= INDEFINITE_SNOOZE_UNTIL;
}

export interface ResolvedSnoozePreset {
  id: string;
  label: string;
  whenLabel: string;
  snoozedUntil: number;
}

const SNOOZE_WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

export function snoozeDurationLabel(minutes: number): string {
  if (minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return days === 1 ? t("In %{n} day", { n: String(days) }) : t("In %{n} days", { n: String(days) });
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? t("In %{n} hour", { n: String(hours) }) : t("In %{n} hours", { n: String(hours) });
  }
  return minutes === 1
    ? t("In %{n} minute", { n: String(minutes) })
    : t("In %{n} minutes", { n: String(minutes) });
}

function snoozePresetDaysAhead(
  setting: Extract<SnoozePresetSetting, { kind: "at" }>,
  now: Date,
): number {
  if (setting.day === "today") return 0;
  if (setting.day === "tomorrow") return 1;
  const target = SNOOZE_WEEKDAY_INDEX[setting.day] ?? 0;
  return (target - now.getDay() + 7) % 7 || 7;
}

function snoozeTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Resolve one preset against `now`; null when its wake time already passed. */
export function resolveSnoozePreset(
  setting: SnoozePresetSetting,
  nowMs: number,
): ResolvedSnoozePreset | null {
  const now = new Date(nowMs);
  let wake: Date;
  let daysAhead = 0;
  if (setting.kind === "after") {
    wake = new Date(nowMs + setting.minutes * 60000);
  } else {
    daysAhead = snoozePresetDaysAhead(setting, now);
    wake = new Date(now);
    wake.setDate(wake.getDate() + daysAhead);
    const [h, m] = setting.time.split(":").map(Number);
    wake.setHours(h ?? 0, m ?? 0, 0, 0);
    if (wake.getTime() <= nowMs) return null;
  }
  let label: string;
  if (setting.kind === "after") {
    label = snoozeDurationLabel(setting.minutes);
  } else if (daysAhead === 0) {
    const hour = Number(setting.time.slice(0, 2));
    label = hour < 12 ? t("This morning") : hour < 17 ? t("This afternoon") : t("This evening");
  } else if (daysAhead === 1) {
    label = t("Tomorrow");
  } else if (setting.day === "monday") {
    label = daysAhead > 1 ? t("Next week") : t("Monday");
  } else {
    const dayName = wake.toLocaleDateString(undefined, { weekday: "long" });
    label =
      daysAhead === 7
        ? t("Next %{day}", { day: dayName })
        : dayName;
  }
  const labelNamesDay =
    setting.kind === "at" && !(daysAhead > 1 && setting.day === "monday");
  const time = snoozeTimeLabel(wake);
  const sameDay = wake.toDateString() === now.toDateString();
  return {
    id:
      setting.kind === "after"
        ? `after:${setting.minutes}`
        : `at:${setting.day}:${setting.time}`,
    label,
    whenLabel:
      labelNamesDay || sameDay
        ? time
        : `${wake.toLocaleDateString(undefined, { weekday: "short" })} ${time}`,
    snoozedUntil: wake.getTime(),
  };
}

/** The snooze menu: soonest first, one row per wake minute, plus Indefinitely. */
export function resolveSnoozePresets(
  presets: readonly SnoozePresetSetting[] | undefined,
  nowMs: number,
): ResolvedSnoozePreset[] {
  const seen = new Set<number>();
  const resolved = (presets ?? DEFAULT_SNOOZE_PRESETS)
    .flatMap((setting) => {
      const r = resolveSnoozePreset(setting, nowMs);
      return r ? [r] : [];
    })
    .sort((a, b) => a.snoozedUntil - b.snoozedUntil)
    .filter((p) => {
      const minute = Math.floor(p.snoozedUntil / 60000);
      if (seen.has(minute)) return false;
      seen.add(minute);
      return true;
    });
  resolved.push({
    id: "indefinite",
    label: t("Indefinitely"),
    whenLabel: "",
    snoozedUntil: INDEFINITE_SNOOZE_UNTIL,
  });
  return resolved;
}

/** Compact wake label shown on snoozed rows ("20m" / "3h" / "2d" / "now" / ∞). */
export function snoozeWakeLabel(untilMs: number, nowMs: number): string {
  if (isIndefiniteSnooze(untilMs)) return "∞";
  if (untilMs <= nowMs) return t("now");
  const minutes = Math.max(
    1,
    Math.floor(untilMs / 60000) - Math.floor(nowMs / 60000),
  );
  if (minutes < 60) return t("%{n}m", { n: String(minutes) });
  if (minutes < 24 * 60) return t("%{n}h", { n: String(Math.ceil(minutes / 60)) });
  return t("%{n}d", { n: String(Math.ceil(minutes / (24 * 60))) });
}

export function canSnoozeThread(thread: {
  status: string;
  messages: readonly { approvalState?: string }[];
}): boolean {
  if (thread.status === "running") return false;
  return !thread.messages.some((m) => m.approvalState === "pending");
}

export function isThreadSnoozed(
  thread: { snoozedUntil?: number },
  nowMs: number,
): boolean {
  return thread.snoozedUntil != null && thread.snoozedUntil > nowMs;
}

/** Main-list order for jump keys: pinned first, settled/snoozed/archived out. */
export function orderThreadsForJump(
  threads: readonly Thread[],
  nowMs: number,
): Thread[] {
  return threads
    .filter((t) => !t.archived && !t.settled && !t.botSlug && !isThreadSnoozed(t, nowMs))
    .sort(
      (a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false),
    );
}
// --- Keep-awake + read-aloud (macOS system tools via process grants) --------

let keepAwakeChild: { kill: () => void } | null = null;

export function setKeepAwake(want: boolean): void {
  try {
    if (want && !keepAwakeChild) {
      keepAwakeChild = spawn("/usr/bin/caffeinate", ["-i"]);
    } else if (!want && keepAwakeChild) {
      keepAwakeChild.kill();
      keepAwakeChild = null;
    }
  } catch {
    keepAwakeChild = null;
  }
}

let sayChild: { kill: () => void } | null = null;

/** Open a path in a macOS app via `open -a` through the login shell (already granted). */
export async function openInEditor(app: string, path: string): Promise<boolean> {
  if (!path) return false;
  try {
    const quoted = (v: string) => '"' + v.replaceAll('"', '\"') + '"';
    const r = await run("/bin/zsh", ["-lc", "open -a " + quoted(app) + " " + quoted(path)], { timeoutMs: 8000 });
    return r.code === 0;
  } catch {
    return false;
  }
}

const UPDATE_COMMANDS: Record<string, string> = {
  opencode: "upgrade",
  claudeAgent: "update",
  claude: "update",
  pi: "update",
};

/** Run a provider CLI's self-update (original "Update all" action). */
export async function updateProviderCli(
  driver: string,
  executable: string,
  env: { name: string; value: string }[],
): Promise<boolean> {
  const cmd = UPDATE_COMMANDS[driver];
  if (!cmd) return false;
  const pr = await probeProviderBinary(driver, executable, env);
  if (!pr.path) return false;
  const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
  const envPrefix = env
    .filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name))
    .map((e) => `export ${e.name}=${q(e.value)}; `)
    .join("");
  const out = await runQuiet("/bin/zsh", ["-ilc", `${envPrefix}exec ${q(pr.path)} ${cmd}`], 180000);
  return out !== null;
}

export interface AcpRegistryAgent {
  id: string;
  name: string;
  description: string;
}

let acpRegistryCache: AcpRegistryAgent[] | null = null;

/** Fetch the ACP registry agent list (original Add-provider dialog data). */
export async function fetchAcpRegistry(): Promise<AcpRegistryAgent[]> {
  if (acpRegistryCache) return acpRegistryCache;
  const out = await runQuiet(
    "/bin/zsh",
    ["-c", "curl -fsSL https://agentclientprotocol.com/registry/v1/latest.json"],
    20000,
  );
  if (!out) return [];
  try {
    const root = JSON.parse(out) as Record<string, unknown>;
    const arr = Array.isArray(root.agents) ? root.agents : [];
    acpRegistryCache = arr.flatMap((a) => {
      const r = (typeof a === "object" && a !== null ? a : {}) as Record<string, unknown>;
      const id = typeof r.id === "string" ? r.id.trim() : "";
      const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : id;
      if (!id) return [];
      return [{ id, name, description: typeof r.description === "string" ? r.description : "" }];
    }).slice(0, 300);
    return acpRegistryCache;
  } catch {
    return [];
  }
}

export function stopSpeaking(): void {
  try {
    sayChild?.kill();
  } catch {}
  sayChild = null;
}

/** Speak text with macOS `say` (NSH Speech is recognition-only). Best-effort. */
export function speakText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  stopSpeaking();
  try {
    sayChild = spawn("/usr/bin/say", [trimmed.slice(0, 8000)]);
    return true;
  } catch {
    sayChild = null;
    return false;
  }
}

// --- Device host probes (Settings > Devices) ---------------------------------

export const SSH_BINARY = "/usr/bin/ssh";

/** Pure: ssh CLI args for a BatchMode connect probe against an SSH device host. */
function sshBaseArgs(host: { target: string; identityFile?: string; port?: number }): string[] {
  const args = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=5",
    "-o",
    "StrictHostKeyChecking=no",
  ];
  if (host.port) args.push("-p", String(host.port));
  if (host.identityFile) args.push("-i", host.identityFile);
  return args;
}

export function sshProbeArgs(host: { target: string; identityFile?: string; port?: number }): string[] {
  return [...sshBaseArgs(host), host.target, "true"];
}

/** Pure: ssh argv running a login-shell script on the environment
 * machine, optionally cd-ing to a (possibly ~-style) remote cwd. */
export function sshRemoteCommandArgs(
  env: EnvironmentRecord,
  script: string,
  cwd?: string,
): string[] {
  const inner = (cwd ? remotePathResolveSnippet(cwd) + "cd -- \"$p\" && " : "") + script;
  return [...sshBaseArgs(env), env.target, "zsh -lc " + shellQuote(inner)];
}

export interface SshProbeResult {
  ok: boolean;
  detail: string;
}

export async function probeSshDeviceHost(host: {
  target: string;
  identityFile?: string;
  port?: number;
}): Promise<SshProbeResult> {
  try {
    const r = await run(SSH_BINARY, sshProbeArgs(host), { timeoutMs: 10000 });
    if (r.code === 0) return { ok: true, detail: "Connected" };
    const stderr = (r.stderr ?? "").trim().split("\n").filter(Boolean).pop() ?? "";
    return { ok: false, detail: stderr ? stderr.slice(0, 200) : "Connection failed" };
  } catch (e) {
    return { ok: false, detail: errorText(e).slice(0, 200) };
  }
}

export interface LocalSimulatorProbe {
  ios: { available: boolean; count: number; detail: string };
  android: { available: boolean; count: number; detail: string };
}

const SIMULATOR_SHELL_SCRIPT =
  "{ command -v xcrun >/dev/null 2>&1 && xcrun simctl list devices available -j; } 2>/dev/null; echo __SIMCTL_END__; { command -v adb >/dev/null 2>&1 && adb devices -l; } 2>/dev/null";

/** Pure: parse the combined simctl -j + adb devices output of SIMULATOR_SHELL_SCRIPT. */
export function parseSimulatorProbeOutput(stdout: string): LocalSimulatorProbe {
  const marker = "__SIMCTL_END__";
  const idx = stdout.indexOf(marker);
  const simctlPart = (idx >= 0 ? stdout.slice(0, idx) : stdout).trim();
  const adbPart = idx >= 0 ? stdout.slice(idx + marker.length) : "";
  let ios: LocalSimulatorProbe["ios"] = { available: false, count: 0, detail: "Not set up on this machine." };
  if (simctlPart) {
    try {
      const parsed = JSON.parse(simctlPart) as { devices?: Record<string, unknown[]> };
      const devices = parsed.devices ?? {};
      const count = Object.values(devices).reduce((acc, list) => acc + (Array.isArray(list) ? list.length : 0), 0);
      ios = { available: true, count, detail: count > 0 ? count + " available" : "xcrun present, no simulators" };
    } catch {}
  }
  let android: LocalSimulatorProbe["android"] = { available: false, count: 0, detail: "Not set up on this machine." };
  const adbLines = adbPart.split("\n").map((l) => l.trim()).filter((l) => /\tdevice\b/.test(l) && !/\toffline\b/.test(l));
  const adbPresent = /List of devices/.test(adbPart);
  if (adbPresent) {
    android = {
      available: true,
      count: adbLines.length,
      detail: adbLines.length > 0 ? adbLines.length + " connected" : "adb present, none connected",
    };
  }
  return { ios, android };
}

export async function probeLocalSimulators(): Promise<LocalSimulatorProbe> {
  try {
    const r = await run("/bin/zsh", ["-lc", SIMULATOR_SHELL_SCRIPT], { timeoutMs: 30000 });
    return parseSimulatorProbeOutput(r.stdout ?? "");
  } catch {
    return parseSimulatorProbeOutput("");
  }
}

/** Send one prompt on the thread's OpenCode session; returns reply text. */
export async function promptOpenCode(
  threadKey: string,
  title: string,
  text: string,
  model?: ModelSelection | null,
  permissionMode: PermissionMode = "supervised",
  attachments: AttachmentInput[] = [],
  env?: EnvironmentRecord,
): Promise<string> {
  if (env) {
    const avail = await ensureOpenCode(env);
    if (!avail.ok) throw new Error(avail.reason);
  }
  const target = serveTargetFor(env) ?? localServeTarget();
  if (isServerV2For(target)) {
    return promptOpenCodeStreaming(
      threadKey,
      title,
      text,
      { onText: () => {}, onTool: () => {} },
      { model: model ?? null, permissionMode, env },
    );
  }
  const sessionId = await ensureSessionId(threadKey, title, permissionMode, target);
  const reply = await fetchJson(`/session/${sessionId}/message`, {
    method: "POST",
    body: JSON.stringify({
      ...(model
        ? { model: { providerID: model.providerID, modelID: model.modelID } }
        : {}),
      ...(sendableEffort(model) ? { variant: sendableEffort(model) } : {}),
      parts: buildV1Parts(text, attachments),
    }),
  }, target);
  return parseAssistantText(reply);
}

export function snapshotSessionIds(): Record<string, string> {
  return Object.fromEntries(sessionByThread);
}

export function restoreSessionIds(sessions: Record<string, string>): void {
  for (const [threadId, sessionId] of Object.entries(sessions)) {
    if (typeof sessionId === "string" && sessionId) {
      sessionByThread.set(threadId, sessionId);
    }
  }
}

const stopRequested = new Set<string>();

/**
 * Stop the running generation for a thread: flag the local stream
 * loop to return its partial text, and interrupt the server-side
 * execution (v1 POST /session/{id}/abort; v2 POST
 * /api/session/{id}/interrupt). Idempotent; never throws.
 */
export async function stopGeneration(threadKey: string, env?: EnvironmentRecord): Promise<void> {
  stopRequested.add(threadKey);
  const pi = piSessions.get(threadKey);
  if (pi && !pi.dead) {
    piSend(pi, { type: "abort" });
    return;
  }
  if (stopAcpSession(threadKey)) return;
  if (stopCodexSession(threadKey)) return;
  if (stopClaudeSession(threadKey)) return;
  const sessionId = sessionByThread.get(threadKey);
  if (!sessionId) return;
  if (sessionId.startsWith("replay-")) {
    cancelReplayTurn(threadKey);
    return;
  }
  try {
    const target = serveTargetFor(env) ?? localServeTarget();
    if (isServerV2For(target)) {
      await fetchJson(`/api/session/${sessionId}/interrupt`, { method: "POST" }, target);
    } else {
      await fetchJson(`/session/${sessionId}/abort`, { method: "POST" }, target);
    }
  } catch {
    // The local flag still ends our stream loop with partial text.
  }
}

// --- Remote (SSH environment) opencode serve ---------------------------
// One ssh child per environment combines the -L tunnel and the remote
// `opencode serve` (fixed remote port, unlike the local --port 0 spawn).
// The local serve above keeps its singleton globals untouched.

interface RemoteServeRecord {
  child: ReturnType<typeof spawn> | null;
  password: string;
  major: number | null;
  availability: AgentAvailability | null;
  inFlight: Promise<AgentAvailability> | null;
}

const remoteServes = new Map<string, RemoteServeRecord>();
const remoteCatalogCache = new Map<string, ModelCatalog>();

function remoteServeRecord(env: EnvironmentRecord): RemoteServeRecord {
  let rec = remoteServes.get(env.id);
  if (!rec) {
    rec = { child: null, password: "", major: null, availability: null, inFlight: null };
    remoteServes.set(env.id, rec);
  }
  return rec;
}

/** Pure: remote serve shell command (mirrors the local serve script). */
export function buildRemoteServeCommand(
  env: EnvironmentRecord,
  binary: string,
  password: string,
  v2: boolean,
): string {
  const iso = `"$HOME/.local/share/t1code-nsh-iso"`;
  const authCopy = v2
    ? ""
    : `[ -f "$HOME/.local/share/opencode/auth.json" ] && [ ! -f ${iso}/opencode/auth.json ] && cp "$HOME/.local/share/opencode/auth.json" ${iso}/opencode/auth.json; `;
  const envExport = v2
    ? `export OPENCODE_SERVER_PASSWORD=${shellQuote(password)}; `
    : `export XDG_DATA_HOME=${iso} OPENCODE_SERVER_PASSWORD=${shellQuote(password)}; `;
  return (
    `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; mkdir -p ${iso}/opencode; ` +
    `${authCopy}${envExport}exec ${shellQuote(binary)} serve --hostname 127.0.0.1 --port ${env.remoteServePort} --print-logs`
  );
}

export function serveTargetFor(env?: EnvironmentRecord): ServeTarget | null {
  if (!env) return localServeTarget();
  const rec = remoteServes.get(env.id);
  if (!rec) return null;
  return {
    baseUrl: `http://127.0.0.1:${env.tunnelPort}`,
    password: rec.password,
    major: rec.major,
  };
}

export function stopRemoteServe(id: string): void {
  const rec = remoteServes.get(id);
  if (!rec) return;
  try {
    rec.child?.kill();
  } catch {
    // already gone
  }
  remoteServes.delete(id);
  remoteCatalogCache.delete(id);
}

async function discoverRemoteOpenCode(
  env: EnvironmentRecord,
): Promise<{ binary: string; major: number | null }> {
  const probeScript =
    `export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin:$HOME/.opencode/bin:$PATH"; ` +
    `command -v opencode; ` +
    `for d in "$HOME/.opencode/bin/opencode" "$HOME/.bun/bin/opencode" "$HOME/.local/bin/opencode" "/opt/homebrew/bin/opencode" "/usr/local/bin/opencode"; do [ -x "$d" ] && echo "$d"; done; true`;
  const r = await run(
    SSH_BINARY,
    [...sshBaseArgs(env), env.target, "zsh -lc " + shellQuote(probeScript)],
    { timeoutMs: 15000 },
  );
  const candidates = r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("/"));
  const binary = candidates[0];
  if (!binary) throw new Error(`opencode binary not found on ${env.target}`);
  let major: number | null = null;
  try {
    const v = await run(
      SSH_BINARY,
      [...sshBaseArgs(env), env.target, "zsh -lc " + shellQuote(binary) + " --version"],
      { timeoutMs: 10000 },
    );
    major = parseServerMajor(v.stdout + (v.stderr ?? ""));
  } catch {
    // The serve spawn below will surface the failure with its output.
  }
  return { binary, major };
}

async function ensureRemoteServeInner(env: EnvironmentRecord): Promise<AgentAvailability> {
  const rec = remoteServeRecord(env);
  try {
    const { binary, major } = await discoverRemoteOpenCode(env);
    rec.major = major;
    rec.password = generateServePassword();
    const v2 = (major ?? 1) >= 2;
    const cmd = buildRemoteServeCommand(env, binary, rec.password, v2);
    const child = spawn(
      SSH_BINARY,
      [
        ...sshBaseArgs(env),
        "-L",
        `${env.tunnelPort}:127.0.0.1:${env.remoteServePort}`,
        env.target,
        "zsh -lc " + shellQuote(cmd),
      ],
      { lines: true },
    );
    rec.child = child;
    const output: string[] = [];
    let exitInfo: string | null = null;
    const note = (line: string) => {
      output.push(line);
      if (output.length > 12) output.shift();
    };
    child.on("stdout", note);
    child.on("stderr", note);
    child.on("exit", (r) => {
      exitInfo = `exit code=${r.code ?? "null"} signal=${r.signal ?? "null"}`;
    });
    const target = serveTargetFor(env)!;
    const healthPath = v2 ? "/api/provider" : "/global/health";
    let lastError = "health check timed out";
    for (let i = 0; i < 120; i++) {
      if (exitInfo) break;
      try {
        const payload = await fetchJson(healthPath, undefined, target);
        if (v2 && !Array.isArray(asRecord(payload)?.data)) {
          throw new Error("v2 health payload unexpected");
        }
        rec.availability = { ok: true };
        return rec.availability;
      } catch (e) {
        lastError = errorText(e);
        await delay(250);
      }
    }
    const tail = output.join(" ").replace(/\s+/g, " ").trim().slice(-300);
    throw new Error(
      exitInfo
        ? `${exitInfo}${tail ? `: ${tail}` : ""}`
        : `${lastError} at ${target.baseUrl}${tail ? `; serve output: ${tail}` : ""}`,
    );
  } catch (e) {
    try {
      rec.child?.kill();
    } catch {
      // already gone
    }
    rec.child = null;
    rec.availability = {
      ok: false,
      reason: `opencode serve unavailable on ${env.label} (${errorText(e)})`,
    };
    return rec.availability;
  }
}
export function stopOpenCodeServer(): void {
  try {
    serverChild?.kill();
  } catch {
    // already gone
  }
  serverChild = null;
}

/** A composer attachment ready to encode into a prompt. */
export interface AttachmentInput {
  name: string;
  mime: string;
  size: number;
  /** data: URL with the file bytes (from the picker). */
  dataUrl?: string;
  /** Decoded content for text files inlined into v2 prompt text. */
  textContent?: string;
  /** Absolute path when the source has one (file:// encoding). */
  path?: string;
}

const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const TEXT_EXTS = new Set([
  ".txt", ".md", ".log", ".json", ".ts", ".tsx", ".js", ".jsx", ".mjs",
  ".py", ".rs", ".toml", ".yml", ".yaml", ".csv", ".html", ".css", ".sh",
]);
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export function isTextAttachment(mime: string, name: string): boolean {
  const m = (mime || "").toLowerCase();
  if (m.startsWith("text/") || m === "application/json") return true;
  const dot = name.lastIndexOf(".");
  return dot > 0 && TEXT_EXTS.has(name.slice(dot).toLowerCase());
}

/**
 * v2 prompt encoding (mirrors the original adapter: images ride
 * files[], capped at 20MB). Text attachments are inlined into the
 * prompt text because a data: URL text part was not read by the
 * server in probing (file:// paths are, but the picker gives no
 * path — only bytes).
 */
export function buildV2Prompt(
  text: string,
  attachments: AttachmentInput[],
): { text: string; files?: { uri: string; name: string }[] } {
  const files: { uri: string; name: string }[] = [];
  let out = text;
  for (const a of attachments) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    if ((IMAGE_MIMES.has(mime) || mime === "application/pdf") && a.dataUrl) {
      files.push({ uri: a.dataUrl, name: a.name });
    } else if (a.textContent) {
      const content =
        a.textContent.length > 200_000
          ? a.textContent.slice(0, 200_000) + "\n… (truncated)"
          : a.textContent;
      out += `\n\n[Attached file: ${a.name}]\n${content}`;
    }
  }
  return { text: out, ...(files.length ? { files } : {}) };
}

/**
 * v1 prompt parts (mirrors toOpenCodeFileParts: 20MB cap; only
 * image/text/plain/pdf mimes become file parts).
 */
export function buildV1Parts(
  text: string,
  attachments: AttachmentInput[],
): Record<string, unknown>[] {
  const parts: Record<string, unknown>[] = [{ type: "text", text }];
  for (const a of attachments) {
    if (a.size > MAX_ATTACHMENT_BYTES) continue;
    const mime = (a.mime || "").toLowerCase();
    const partMime = IMAGE_MIMES.has(mime)
      ? mime
      : mime === "application/pdf"
        ? mime
        : isTextAttachment(mime, a.name)
          ? "text/plain"
          : null;
    if (!partMime) continue;
    const url = a.dataUrl ?? (a.path ? `file://${a.path}` : null);
    if (!url) continue;
    parts.push({ type: "file", mime: partMime, filename: a.name, url });
  }
  return parts;
}

export interface StreamToolPart {
  id: string;
  label: string;
  text: string;
  /** Raw tool name when known (bash/read/edit/...); label may be a human title. */
  tool?: string;
  /** Input summary (command / file path / pattern) for the expanded row. */
  detail?: string;
  /** Tool output text for the expanded row (capped). */
  output?: string;
}

/** Extract/cap a tool part's output text for the expanded row. */
export function toolOutputText(state: unknown): string | undefined {
  const rec = asRecord(state);
  if (!rec) return undefined;
  const raw =
    typeof rec.output === "string" && rec.output.trim()
      ? rec.output
      : typeof rec.error === "string" && rec.error.trim()
        ? rec.error
        : null;
  if (!raw) return undefined;
  return raw.length > 6000 ? raw.slice(0, 6000) + "\n… (truncated)" : raw;
}

/** Summarize a tool part's state.input into the detail line shown when a
 * tool row is expanded (command, file path, search pattern, ...). */
export function toolInputDetail(input: unknown): string | undefined {
  const rec = asRecord(input);
  if (!rec) return undefined;
  const parts: string[] = [];
  for (const key of ["command", "filePath", "path", "pattern", "query", "url"]) {
    const v = rec[key];
    if (typeof v === "string" && v.trim()) parts.push(v.trim());
  }
  return parts.length ? parts.join(" ") : undefined;
}

/**
 * Display label for a live tool row, mirroring the original presentation
 * verbs (packages/client-runtime/src/work-log/presentation.ts): present
 * tense while pending/running, past tense once completed. The detail is
 * appended for file/search tools; for shell tools it stays in the
 * expanded detail instead of the label.
 */
export function toolDisplayLabel(
  rawName: string | undefined,
  fallbackLabel: string,
  detail: string | undefined,
  status: string | undefined,
): string {
  const name = (rawName ?? "").toLowerCase();
  const active = status === "pending" || status === "running";
  const verbs: Record<string, [TranslationKey, TranslationKey]> = {
    bash: ["Running command", "Ran command"],
    shell: ["Running command", "Ran command"],
    execute: ["Running command", "Ran command"],
    read: ["Reading file", "Read file"],
    edit: ["Editing file", "Edited file"],
    write: ["Writing file", "Wrote file"],
    grep: ["Searching", "Searched"],
    search: ["Searching", "Searched"],
    glob: ["Listing files", "Listed files"],
  };
  const v = verbs[name];
  if (!v) return fallbackLabel;
  const base = t(active ? v[0] : v[1]);
  if (detail && name !== "bash" && name !== "shell" && name !== "execute") {
    return `${base} ${detail}`;
  }
  return base;
}

export interface StreamSnapshot {
  found: boolean;
  text: string;
  tools: StreamToolPart[];
  completed: boolean;
  /** Server id of the assistant message this snapshot came from. */
  assistantId?: string;
}

/**
 * Parse a `GET /session/{id}/message` payload into the latest assistant
 * message's streaming state. Pure helper (unit-tested headlessly).
 */
/** The id of the last assistant message in a messages payload, if any. */
export function lastAssistantId(payload: unknown): string | null {
  const root = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data as unknown[] | undefined);
  const messages = Array.isArray(root) ? root : [];
  let found: string | null = null;
  for (const entry of messages) {
    const info = asRecord(asRecord(entry)?.info);
    if (info?.role === "assistant" && typeof info.id === "string") {
      found = info.id;
    }
  }
  return found;
}

export function parseStreamSnapshot(
  payload: unknown,
  excludeAssistantId?: string | null,
  sinceCreatedMs?: number,
): StreamSnapshot {
  const root = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data as unknown[] | undefined);
  const messages = Array.isArray(root) ? root : [];
  let lastAssistant: JsonRecord | null = null;
  for (const entry of messages) {
    const message = asRecord(entry);
    const info = asRecord(message?.info);
    if (info?.role !== "assistant") continue;
    if (excludeAssistantId && info?.id === excludeAssistantId) continue;
    const created = asRecord(info?.time)?.created;
    if (
      sinceCreatedMs != null &&
      typeof created === "number" &&
      created < sinceCreatedMs
    ) {
      continue;
    }
    lastAssistant = message;
  }
  if (!lastAssistant) {
    return { found: false, text: "", tools: [], completed: false };
  }
  const parts = Array.isArray(lastAssistant.parts) ? lastAssistant.parts : [];
  const text = parts
    .map((part) => {
      const p = asRecord(part);
      return p?.type === "text" && typeof p.text === "string" ? p.text : "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
  const tools: StreamToolPart[] = [];
  for (const part of parts) {
    const p = asRecord(part);
    if (p?.type !== "tool") continue;
    const state = asRecord(p.state);
    const detail = toolInputDetail(state?.input);
    const output = toolOutputText(state);
    tools.push({
      id: typeof p.id === "string" ? p.id : "",
      label: typeof p.tool === "string" ? p.tool : "tool",
      text: typeof state?.status === "string" ? state.status : "",
      ...(detail ? { detail } : {}),
      ...(output ? { output } : {}),
    });
  }
  const info = asRecord(lastAssistant.info);
  const time = asRecord(info?.time);
  return {
    found: true,
    text,
    tools,
    completed: time?.completed != null,
    ...(typeof info?.id === "string" ? { assistantId: info.id } : {}),
  };
}

/** Default permission ruleset from the original adapter
 * (openCodeRuntimePermissionRules, approval-required branch): deny seed,
 * then ask for everything, then the always-allowed whitelist; last
 * matching rule wins. `.env` reads ask, `.env.example` allows. */
export const DEFAULT_PERMISSION_RULES: {
  permission: string;
  pattern: string;
  action: string;
}[] = [
  { permission: "*", pattern: "*", action: "deny" },
  ...[
    "bash",
    "edit",
    "webfetch",
    "websearch",
    "codesearch",
    "external_directory",
    "doom_loop",
  ].map((permission) => ({ permission, pattern: "*", action: "deny" })),
  { permission: "*", pattern: "*", action: "ask" },
  ...[
    "bash",
    "edit",
    "webfetch",
    "websearch",
    "codesearch",
    "external_directory",
    "doom_loop",
  ].map((permission) => ({ permission, pattern: "*", action: "ask" })),
  ...["question", "read", "glob", "grep", "lsp", "todowrite", "task", "skill"].map(
    (permission) => ({ permission, pattern: "*", action: "allow" }),
  ),
  { permission: "read", pattern: "*.env", action: "ask" },
  { permission: "read", pattern: "*.env.*", action: "ask" },
  { permission: "read", pattern: "*.env.example", action: "allow" },
];

export interface PermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
}

/** Parse a permission.asked event's properties (1.x shape). */
export function parsePermissionRequest(
  props: unknown,
): PermissionRequest | null {
  const p = asRecord(props);
  if (!p || typeof p.id !== "string" || typeof p.permission !== "string") {
    return null;
  }
  const patterns = Array.isArray(p.patterns)
    ? p.patterns.filter((x): x is string => typeof x === "string")
    : typeof p.pattern === "string"
      ? [p.pattern]
      : [];
  return {
    id: p.id,
    sessionID: typeof p.sessionID === "string" ? p.sessionID : "",
    permission: p.permission,
    patterns,
  };
}

export type PermissionReply = "once" | "always" | "reject";

/** Reply to a pending permission request. */
export async function replyPermission(
  sessionId: string,
  permissionId: string,
  reply: PermissionReply,
  env?: EnvironmentRecord,
): Promise<void> {
  if (sessionId.startsWith("replay-")) {
    if (!resolveReplayPermission(permissionId, reply)) {
      throw new Error(`replay permission ${permissionId} is no longer pending`);
    }
    return;
  }
  const stdioPending = sessionId.startsWith("acp:")
    ? acpPermPending
    : sessionId.startsWith("codex:")
      ? codexPermPending
      : sessionId.startsWith("claude:")
        ? claudePermPending
        : null;
  if (stdioPending) {
    const resolve = stdioPending.get(permissionId);
    if (!resolve) {
      throw new Error(`permission ${permissionId} is no longer pending`);
    }
    stdioPending.delete(permissionId);
    resolve(reply);
    return;
  }
  const target = serveTargetFor(env) ?? localServeTarget();
  if (isServerV2For(target)) {
    await fetchJson(
      `/api/session/${sessionId}/permission/${permissionId}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ decision: reply }),
      },
      target,
    );
    return;
  }
  await fetchJson(
    `/session/${sessionId}/permissions/${permissionId}`,
    {
      method: "POST",
      body: JSON.stringify({ response: reply }),
    },
    target,
  );
}

/** Whether `/session/status` reports this session idle (null = unknown). */
export function sessionStatusIdle(
  payload: unknown,
  sessionId: string,
): boolean | null {
  const entry = asRecord(asRecord(payload)?.[sessionId]);
  if (!entry || typeof entry.type !== "string") return null;
  return entry.type === "idle";
}

/**
 * Whether a v2 `/api/session/active` payload ({data:{[id]:{type}}})
 * reports this session not running (null = unknown shape).
 */
export function sessionActiveV2Idle(
  payload: unknown,
  sessionId: string,
): boolean | null {
  const data = asRecord(asRecord(payload)?.data);
  if (!data) return null;
  return !(sessionId in data);
}

export interface ModelSelection {
  providerID: string;
  modelID: string;
  label: string;
  /** Reasoning effort level id ("default" = provider default). */
  effort?: string;
}

export interface ProviderEntry {
  id: string;
  name: string;
  models: { id: string; label: string; efforts?: string[] }[];
}

export interface ModelCatalog {
  providers: ProviderEntry[];
  connected: string[];
  defaults: Record<string, string>;
  offline?: boolean;
  offlineReason?: string;
}

/** Parse GET /provider (1.x): { all: [{id,name,models:{id:{id,name}}}], connected, default }. */
export function parseProviderCatalog(payload: unknown): ModelCatalog {
  const root = asRecord(payload);
  // /config/providers answers { providers, default } (small);
  // /provider answers { all, connected, default } (multi-MB catalog).
  const allRaw = Array.isArray(root?.all)
    ? root.all
    : Array.isArray(root?.providers)
      ? root.providers
      : [];
  const connectedRaw = Array.isArray(root?.connected)
    ? root.connected.filter((x): x is string => typeof x === "string")
    : [];
  const connected = connectedRaw.length
    ? connectedRaw
    : allRaw
        .map((e) => asRecord(e)?.id)
        .filter((x): x is string => typeof x === "string");
  const connectedSet = new Set(connected);
  const providers: ProviderEntry[] = [];
  for (const entry of allRaw) {
    const p = asRecord(entry);
    if (!p || typeof p.id !== "string") continue;
    if (!connectedSet.has(p.id)) continue;
    const modelsObj = asRecord(p.models) ?? {};
    const models: { id: string; label: string; efforts?: string[] }[] = [];
    for (const [modelId, modelValue] of Object.entries(modelsObj)) {
      const m = asRecord(modelValue);
      const variantIds = variantIdsOf(m?.variants);
      models.push({
        id: typeof m?.id === "string" ? m.id : modelId,
        label: typeof m?.name === "string" && m.name ? m.name : modelId,
        ...(variantIds.length ? { efforts: ["default", ...variantIds] } : {}),
      });
    }
    providers.push({
      id: p.id,
      name: typeof p.name === "string" && p.name ? p.name : p.id,
      models,
    });
  }
  // (connected computed above)
  const defaults: Record<string, string> = {};
  const rawDefaults = asRecord(root?.default);
  if (rawDefaults) {
    for (const [k, v] of Object.entries(rawDefaults)) {
      if (typeof v === "string") defaults[k] = v;
    }
  }
  return { providers, connected, defaults };
}

export const CATALOG_STORAGE_KEY = "t1code-nsh.catalog.v1";

export interface CatalogProviderInstanceFilter {
  id?: string;
  driver: string;
  enabled?: boolean;
  agentId?: string;
  customModels?: CustomModelDefinition[];
  hiddenModels?: string[];
}

/**
 * Whether a catalog provider belongs to an added (present + enabled)
 * provider instance, mirroring the original picker which lists only
 * configured instance entries (isProviderInstancePickerVisible =
 * enabled). OpenCode sub-providers (anthropic/openai/...) are served
 * by the OpenCode instance; stdio/ACP ids map to their drivers.
 * Replay always counts as visible here; callers hide it when real
 * providers exist. Undefined instances = no filtering (legacy callers).
 */
export function catalogProviderVisible(
  providerId: string,
  instances: CatalogProviderInstanceFilter[] | undefined,
): boolean {
  if (!instances) return true;
  if (providerId === REPLAY_PROVIDER.id) return true;
  const enabled = instances.filter((i) => i.enabled !== false);
  if (providerId.startsWith("acp:")) {
    const agentId = providerId.slice(4);
    return enabled.some(
      (i) => i.driver === "acpRegistry" && (i.agentId === agentId || i.id === agentId),
    );
  }
  if (providerId === "claudeAgent") {
    return enabled.some((i) => i.driver === "claudeAgent" || i.driver === "claude");
  }
  if (providerId === "custom") {
    return enabled.some((i) => i.driver === "custom");
  }
  if (["codex", "pi", "fx", "kiro", "antigravity"].includes(providerId)) {
    return enabled.some((i) => i.driver === providerId);
  }
  if (enabled.some((i) => i.driver === "opencode")) return true;
  return enabled.some((i) => i.id === providerId);
}

/** Append the synthetic Replay provider (dedupe by id). */
export function withReplayProvider(catalog: ModelCatalog): ModelCatalog {
  return {
    ...catalog,
    providers: [
      ...catalog.providers.filter((p) => p.id !== REPLAY_PROVIDER.id),
      REPLAY_PROVIDER,
    ],
    connected: [
      ...catalog.connected.filter((c) => c !== REPLAY_PROVIDER.id),
      REPLAY_PROVIDER.id,
    ],
  };
}

function isProviderEntry(v: unknown): v is ProviderEntry {
  const r = asRecord(v);
  return (
    !!r &&
    typeof r.id === "string" &&
    Array.isArray(r.models) &&
    r.models.every(
      (m) =>
        typeof asRecord(m)?.id === "string" &&
        typeof asRecord(m)?.label === "string",
    )
  );
}

/** Last successful server catalog snapshot (real providers only). */
export async function loadCatalogCache(): Promise<ModelCatalog | null> {
  try {
    const raw = await Storage.getItem(CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const providers = Array.isArray(data.providers)
      ? data.providers.filter(isProviderEntry)
      : [];
    if (!providers.length) return null;
    return {
      providers,
      connected: providers.map((p) => p.id),
      defaults: {},
    };
  } catch {
    return null;
  }
}

async function saveCatalogCache(catalog: ModelCatalog): Promise<void> {
  try {
    await Storage.setItem(
      CATALOG_STORAGE_KEY,
      JSON.stringify({
        providers: catalog.providers.filter(
          (p) => p.id !== REPLAY_PROVIDER.id,
        ),
      }),
    );
  } catch {
    // best-effort cache
  }
}

let cachedCatalog: ModelCatalog | null = null;

/** Static Claude model aliases (Claude Code --model accepts familiy aliases). */
export const CLAUDE_CATALOG_PROVIDER: ProviderEntry = {
  id: "claudeAgent",
  name: "Claude",
  models: [
    { id: "opus", label: "Opus", efforts: ["default", "low", "medium", "high", "xhigh", "max"] },
    { id: "sonnet", label: "Sonnet", efforts: ["default", "low", "medium", "high", "xhigh", "max"] },
    { id: "haiku", label: "Haiku", efforts: ["default", "low", "medium", "high", "xhigh", "max"] },
  ],
};

const STDIO_PROVIDER_IDS = new Set(["claudeAgent", "codex", "fx", "kiro", "antigravity", "custom"]);

/**
 * Merge the stdio-transport providers into a catalog: Claude (static
 * aliases), Codex (live model/list when a codex instance is configured,
 * static fallback otherwise), and the ACP family (learned models from
 * prior sessions, seeded with a provider-default entry so the provider
 * is selectable before its first session).
 */
export async function withStdioProviders(
  catalog: ModelCatalog,
  instances?: ProviderInstanceOptions[],
): Promise<ModelCatalog> {
  const learnedStored = await loadLearnedAcpModels();
  const learned: Record<string, AcpLearnedModel[]> = { ...learnedStored };
  for (const [k, v] of acpLearnedModels) learned[k] = v;
  const providers = catalog.providers.filter(
    (pr) => !STDIO_PROVIDER_IDS.has(pr.id) && !pr.id.startsWith("acp:"),
  );
  const connected = new Set(
    catalog.connected.filter((c) => !STDIO_PROVIDER_IDS.has(c) && !c.startsWith("acp:")),
  );
  const add = (entry: ProviderEntry) => {
    providers.push(entry);
    connected.add(entry.id);
  };
  add(CLAUDE_CATALOG_PROVIDER);
  const codexInst = instances?.find((i) => i.driver === "codex") ?? null;
  const liveCodex = codexInst ? await fetchCodexModels(codexInst) : [];
  add({
    id: "codex",
    name: "Codex",
    models: liveCodex.length ? liveCodex : CODEX_STATIC_MODELS,
  });
  const seedFor = (pid: string, name: string, fallbackLabel: string): ProviderEntry => {
    const models = learned[pid];
    return {
      id: pid,
      name,
      models: models?.length
        ? models
        : [{ id: "default", label: fallbackLabel }],
    };
  };
  add(seedFor("fx", "fx", "fx default"));
  add(seedFor("kiro", "Kiro", "Kiro default"));
  add(seedFor("antigravity", "Antigravity", "Antigravity default"));
  const acpPids = new Set<string>();
  for (const inst of instances ?? []) {
    if (inst.driver === "acpRegistry" && inst.agentId) acpPids.add(`acp:${inst.agentId}`);
    if (inst.driver === "custom") acpPids.add("custom");
  }
  for (const pid of Object.keys(learned)) {
    if (pid.startsWith("acp:")) acpPids.add(pid);
  }
  for (const pid of acpPids) {
    if (pid === "custom") {
      add(seedFor("custom", "Custom (ACP)", "Provider default"));
    } else {
      add(seedFor(pid, pid.slice(4), "Provider default"));
    }
  }
  return { ...catalog, providers, connected: [...connected] };
}

async function fetchServeCatalog(target: ServeTarget): Promise<ModelCatalog> {
  const v2 = isServerV2For(target);
  const fetchT = (path: string, init?: RequestInit) => fetchJson(path, init, target);
  let catalog: ModelCatalog;
  if (v2) {
      // Mirrors t1-code settleOpenCode2Catalog (provider-opencode status.ts:571-591):
      // a cold OpenCode v2 server first returns an unsettled pre-auth snapshot
      // (e.g. 87 models under only `opencode` with activation="auto") for ~3-5s
      // until auth/provider plugins finish activating (settling to connected
      // providers like opencode + opencode-go = 33 models). Wait until provider
      // activation settles (or up to 10s), then require two agreeing reads.
      const fingerprint = (list: ProviderEntry[]) =>
        list
          .flatMap((p) => p.models.map((m) => `${p.id}/${m.id}`))
          .sort()
          .join("\n");
      const providersActivating = async (list: ProviderEntry[]): Promise<boolean> => {
        if (!(list.length === 1 && list[0].id === "opencode" && list[0].models.length > 30)) {
          return false;
        }
        try {
          const prov = asRecord(await fetchT("/api/provider"));
          const arr = Array.isArray(prov?.data) ? prov.data : [];
          return !arr.some((p) => asRecord(p)?.activation === "enabled");
        } catch {
          return false;
        }
      };
      let v2Providers = parseV2ModelList(await fetchT("/api/model"));
      for (let attempt = 0; attempt < 20 && !v2Providers.length; attempt++) {
        await delay(500);
        v2Providers = parseV2ModelList(await fetchT("/api/model"));
      }
      if (!v2Providers.length) throw new Error("v2 model list is empty");
      let prevFp = fingerprint(v2Providers);
      for (let settle = 0; settle < 20; settle++) {
        const stillCold = await providersActivating(v2Providers);
        await delay(500);
        const next = parseV2ModelList(await fetchT("/api/model"));
        if (next.length) {
          const nextFp = fingerprint(next);
          v2Providers = next;
          if (!stillCold && nextFp === prevFp) break;
          prevFp = nextFp;
        }
      }
      // Sub-provider display names (OpenCode Go / OpenCode API / ...)
      // for the picker source badges (original subProviderLabelFor).
      try {
        const prov = asRecord(await fetchT("/api/provider"));
        const arr = Array.isArray(prov?.data) ? prov.data : [];
        const names = new Map<string, string>();
        for (const e of arr) {
          const r = asRecord(e);
          if (typeof r?.id === "string" && typeof r?.name === "string" && r.name) {
            names.set(r.id, r.name);
          }
        }
        if (names.size) {
          v2Providers = parseV2ModelList(await fetchT("/api/model"), names);
        }
      } catch {}
      const v2Defaults: Record<string, string> = {};
      try {
        const def = asRecord(asRecord(await fetchT("/api/model/default"))?.data);
        if (typeof def?.providerID === "string" && typeof def?.modelID === "string") {
          v2Defaults[def.providerID] = def.modelID;
        }
      } catch {
        // defaults are cosmetic for the picker
      }
      catalog = {
        providers: v2Providers,
        connected: v2Providers.map((p) => p.id),
        defaults: v2Defaults,
      };
    } else {
      // /config/providers is the small effective-config catalog;
      // /provider is a multi-MB full catalog and only a fallback.
      catalog = parseProviderCatalog(await fetchT("/config/providers"));
      if (!catalog.providers.length) {
        catalog = parseProviderCatalog(await fetchT("/provider"));
      }
    }
    return catalog;
}

export async function fetchModelCatalog(opts?: {
  refresh?: boolean;
  instances?: ProviderInstanceOptions[];
  env?: EnvironmentRecord;
}): Promise<ModelCatalog> {
  if (opts?.env) {
    const env = opts.env;
    if (!opts.refresh) {
      const hit = remoteCatalogCache.get(env.id);
      if (hit) return hit;
    }
    try {
      const availabilityNow = await ensureOpenCode(env);
      if (!availabilityNow.ok) throw new Error(availabilityNow.reason);
      const target = serveTargetFor(env);
      if (!target) throw new Error(`opencode serve unavailable on ${env.label}`);
      const catalog = await fetchServeCatalog(target);
      remoteCatalogCache.set(env.id, catalog);
      return catalog;
    } catch (e) {
      return {
        providers: [],
        connected: [],
        defaults: {},
        offline: true,
        offlineReason: errorText(e),
      };
    }
  }
  if (opts?.refresh) cachedCatalog = null;
  if (cachedCatalog) return cachedCatalog;
  try {
    const availabilityNow = await ensureOpenCode();
    if (!availabilityNow.ok) throw new Error(availabilityNow.reason);
    const catalog = await fetchServeCatalog(localServeTarget());
    cachedCatalog = withReplayProvider(catalog);
    void saveCatalogCache(catalog);
    void withPiProvider(catalog).then(async (merged) => {
      cachedCatalog = withReplayProvider(
        await withStdioProviders(merged, opts?.instances),
      );
    });
    return cachedCatalog;
  } catch (e) {
    // Offline-capable: the replay provider needs no server at all.
    const offline: ModelCatalog = {
      providers: [REPLAY_PROVIDER],
      connected: ["replay"],
      defaults: {},
      offline: true,
      offlineReason: errorText(e),
    };
    void withPiProvider(offline).then(async (merged) => {
      cachedCatalog = withReplayProvider(
        await withStdioProviders(merged, opts?.instances),
      );
    });
    return offline;
  }
}

export type PermissionMode = "supervised" | "auto-edits" | "full";

export const PERMISSION_MODE_LABELS: Record<PermissionMode, TranslationKey> = {
  supervised: "Supervised",
  "auto-edits": "Auto-accept edits",
  full: "Full access",
};

/** Ruleset per mode, from the original adapter's runtime-policy mapping:
 * supervised = ask rules; auto-edits adds edit allow; full = the
 * full-access allow-all pair. */
export function permissionRulesForMode(
  mode: PermissionMode,
): { permission: string; pattern: string; action: string }[] {
  if (mode === "full") {
    return [
      { permission: "*", pattern: "*", action: "allow" },
      { permission: "external_directory", pattern: "*", action: "allow" },
    ];
  }
  if (mode === "auto-edits") {
    return [
      ...DEFAULT_PERMISSION_RULES,
      { permission: "edit", pattern: "*", action: "allow" },
    ];
  }
  return DEFAULT_PERMISSION_RULES;
}

/** Convert v1 rules {permission,pattern,action} to v2 {action,resource,effect}. */
export function toV2Rules(
  rules: { permission: string; pattern: string; action: string }[],
): { action: string; resource: string; effect: string }[] {
  return rules.map((r) => ({
    action: r.permission,
    resource: r.pattern,
    effect: r.action,
  }));
}

/** Parse GET /api/model ({data:[{modelID/id,providerID,name}]}) grouped by provider. */
/** Variant ids from a catalog entry's variants (records or strings). */
function variantIdsOf(variants: unknown): string[] {
  if (!Array.isArray(variants)) return [];
  const ids: string[] = [];
  for (const v of variants) {
    if (typeof v === "string" && v) ids.push(v);
    else {
      const id = asRecord(v)?.id;
      if (typeof id === "string" && id) ids.push(id);
    }
  }
  return ids;
}

/** Display label for an effort level (original reasoningVariantLabel). */
export function effortLabel(level: string): string {
  if (level === "xhigh") return "Extra High";
  return level
    .split(/[-_]/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

const EFFORT_SPECIALS = new Set(["ultracode", "max", "default", "ultra"]);
const EFFORT_OFF = new Set(["off", "none"]);

/**
 * Composer effort glyph (port of resolveEffortGlyph): named levels
 * (max/default/ultra/ultracode) show their label; ordinary levels map
 * to filled bars. Returns null when nothing should show.
 */
export function effortGlyphFor(
  levels: string[] | undefined,
  effort: string | undefined,
): { label: string } | { bars: { count: number; filled: number } } | null {
  if (!effort || !levels?.length) return null;
  if (EFFORT_SPECIALS.has(effort)) return { label: effortLabel(effort) };
  const listed = levels.filter((l) => !EFFORT_SPECIALS.has(l));
  const ordered = EFFORT_OFF.has(listed[listed.length - 1])
    ? [...listed].reverse()
    : listed;
  if (ordered.length < 2 || ordered.length > 7)
    return { label: effortLabel(effort) };
  const startsAtOff = EFFORT_OFF.has(ordered[0]);
  const count = startsAtOff ? ordered.length - 1 : ordered.length;
  const idx = ordered.indexOf(effort);
  if (idx < 0) return { label: effortLabel(effort) };
  return { bars: { count, filled: startsAtOff ? idx : idx + 1 } };
}

function catalogEffortsFor(
  providerID: string,
  modelID: string,
): string[] | undefined {
  return cachedCatalog?.providers
    .find((p) => p.id === providerID)
    ?.models.find((m) => m.id === modelID)?.efforts;
}

/** Validated effort for sending: listed for the model, non-default. */
function sendableEffort(sel: ModelSelection | null | undefined): string | undefined {
  const effort = sel?.effort;
  if (!sel || !effort || effort === "default") return undefined;
  const levels = catalogEffortsFor(sel.providerID, sel.modelID);
  return levels && levels.includes(effort) ? effort : undefined;
}

export function parseV2ModelList(
  payload: unknown,
  providerNames?: Map<string, string>,
): ProviderEntry[] {
  const root = asRecord(payload);
  const arr = Array.isArray(root?.data) ? root.data : Array.isArray(payload) ? payload : [];
  const byProvider = new Map<string, ProviderEntry>();
  for (const entry of arr) {
    const m = asRecord(entry);
    const providerID = typeof m?.providerID === "string" ? m.providerID : null;
    const modelId =
      typeof m?.modelID === "string"
        ? m.modelID
        : typeof m?.id === "string"
          ? m.id
          : null;
    if (!providerID || !modelId) continue;
    let provider = byProvider.get(providerID);
    if (!provider) {
      provider = {
        id: providerID,
        name: providerNames?.get(providerID) ?? providerID,
        models: [],
      };
      byProvider.set(providerID, provider);
    }
    const variantIds = variantIdsOf(m?.variants);
    provider.models.push({
      id: modelId,
      label: typeof m?.name === "string" && m.name ? m.name : modelId,
      ...(variantIds.length ? { efforts: ["default", ...variantIds] } : {}),
    });
  }
  return [...byProvider.values()];
}

/** Parse a v2 permission.asked event's data payload. */
export function parsePermissionRequestV2(
  data: unknown,
): PermissionRequest | null {
  const d = asRecord(data);
  if (!d || typeof d.id !== "string" || typeof d.action !== "string") return null;
  return {
    id: d.id,
    sessionID: typeof d.sessionID === "string" ? d.sessionID : "",
    permission: d.action,
    patterns: Array.isArray(d.resources)
      ? d.resources.filter((x): x is string => typeof x === "string")
      : [],
  };
}

function v2MessageEntries(payload: unknown): JsonRecord[] {
  const root = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data as unknown[] | undefined);
  if (!Array.isArray(root)) return [];
  return root.filter((e): e is JsonRecord => asRecord(e) !== null).map((e) => asRecord(e)!);
}

function v2EntryTime(entry: JsonRecord): number {
  const t = asRecord(entry.time);
  return typeof t?.created === "number" ? t.created : 0;
}

/** Latest assistant message id in a v2 messages payload (by created time). */
export function lastAssistantIdV2(payload: unknown): string | null {
  let best: JsonRecord | null = null;
  for (const entry of v2MessageEntries(payload)) {
    if (entry.type !== "assistant") continue;
    if (!best || v2EntryTime(entry) >= v2EntryTime(best)) best = entry;
  }
  return best && typeof best.id === "string" ? best.id : null;
}

/**
 * Parse a v2 messages payload. Entries arrive newest-first-ish and
 * include a terminal {type:"idle"} marker; `completed` means that
 * marker exists at-or-after the latest assistant message.
 */
export function parseStreamSnapshotV2(
  payload: unknown,
  excludeAssistantId?: string | null,
  sinceCreatedMs?: number,
): StreamSnapshot {
  const entries = v2MessageEntries(payload);
  let lastAssistant: JsonRecord | null = null;
  for (const entry of entries) {
    if (entry.type !== "assistant") continue;
    if (excludeAssistantId && entry.id === excludeAssistantId) continue;
    if (
      sinceCreatedMs != null &&
      typeof asRecord(entry.time)?.created === "number" &&
      (asRecord(entry.time)?.created as number) < sinceCreatedMs
    ) {
      continue;
    }
    if (!lastAssistant || v2EntryTime(entry) >= v2EntryTime(lastAssistant)) {
      lastAssistant = entry;
    }
  }
  if (!lastAssistant) {
    return { found: false, text: "", tools: [], completed: false };
  }
  const content = Array.isArray(lastAssistant.content)
    ? lastAssistant.content
    : [];
  const text = content
    .map((c) => {
      const p = asRecord(c);
      return p?.type === "text" && typeof p.text === "string" ? p.text : "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
  const tools: StreamToolPart[] = [];
  for (const c of content) {
    const p = asRecord(c);
    if (p?.type !== "tool") continue;
    const state = asRecord(p.state);
    const detail = toolInputDetail(state?.input);
    const output = toolOutputText(state);
    tools.push({
      id: typeof p.id === "string" ? p.id : "",
      label: typeof p.name === "string" ? p.name : "tool",
      text: typeof state?.status === "string" ? state.status : "",
      ...(detail ? { detail } : {}),
      ...(output ? { output } : {}),
    });
  }
  const lastCreated = v2EntryTime(lastAssistant);
  const hasIdleAfter = entries.some(
    (e) => e.type === "idle" && v2EntryTime(e) >= lastCreated,
  );
  return {
    found: true,
    text,
    tools,
    completed: hasIdleAfter,
    ...(typeof lastAssistant.id === "string"
      ? { assistantId: lastAssistant.id }
      : {}),
  };
}

async function ensureSessionId(
  threadKey: string,
  title: string,
  permissionMode: PermissionMode = "supervised",
  target?: ServeTarget,
): Promise<string> {
  const rules = permissionRulesForMode(permissionMode);
  const t = target ?? localServeTarget();
  const v2 = isServerV2For(t);
  const fetchT = (path: string, init?: RequestInit) => fetchJson(path, init, t);
  let sessionId = sessionByThread.get(threadKey);
  if (!sessionId) {
    const created = await fetchT(v2 ? "/api/session" : "/session", {
      method: "POST",
      body: JSON.stringify(
        v2
          ? { title, permissions: toV2Rules(rules) }
          : { title, permission: rules },
      ),
    });
    const id = extractSessionId(created);
    if (!id) throw new Error("opencode session create returned no id");
    sessionId = id;
    sessionByThread.set(threadKey, id);
    lastRulesKeyBySession.set(sessionId, permissionMode);
  } else if (lastRulesKeyBySession.get(sessionId) !== permissionMode) {
    // Restored or mode-changed session: PATCH appends server-side, so
    // only patch when the mode actually changed in this app process.
    try {
      await fetchT(
        v2 ? `/api/session/${sessionId}` : `/session/${sessionId}`,
        {
          method: "PATCH",
          body: JSON.stringify(
            v2
              ? { permissions: toV2Rules(rules) }
              : { permission: rules },
          ),
        },
      );
      lastRulesKeyBySession.set(sessionId, permissionMode);
    } catch {
      // server may not accept permission on PATCH; create-time rules
      // already applied for sessions created by this build.
    }
  }
  return sessionId;
}

/** Apply a new permission mode to an existing session, if one exists. */
export async function setPermissionMode(
  threadKey: string,
  mode: PermissionMode,
  env?: EnvironmentRecord,
): Promise<void> {
  const sessionId = sessionByThread.get(threadKey);
  if (!sessionId) return;
  if (lastRulesKeyBySession.get(sessionId) === mode) return;
  const rules = permissionRulesForMode(mode);
  const target = serveTargetFor(env) ?? localServeTarget();
  const v2 = isServerV2For(target);
  await fetchJson(
    v2 ? `/api/session/${sessionId}` : `/session/${sessionId}`,
    {
      method: "PATCH",
      body: JSON.stringify(
        v2 ? { permissions: toV2Rules(rules) } : { permission: rules },
      ),
    },
    target,
  );
  lastRulesKeyBySession.set(sessionId, mode);
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const numOr0 = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Pure: OpenCode step-finish part tokens ({input, output, reasoning, cache:{read,write}}). */
export function parseStepFinishTokens(part: unknown): TokenUsage | null {
  const p = (typeof part === "object" && part !== null ? part : {}) as Record<string, unknown>;
  if (p.type !== "step-finish") return null;
  const tokens = (typeof p.tokens === "object" && p.tokens !== null ? p.tokens : {}) as Record<string, unknown>;
  const cache = (typeof tokens.cache === "object" && tokens.cache !== null ? tokens.cache : {}) as Record<string, unknown>;
  const usage: TokenUsage = {
    input: numOr0(tokens.input),
    output: numOr0(tokens.output),
    cacheRead: numOr0(cache.read),
    cacheWrite: numOr0(cache.write),
  };
  return usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0 ? usage : null;
}

/** Pure: Claude stream-json result usage ({input_tokens, output_tokens, cache_*_input_tokens}). */
export function parseClaudeUsage(ev: unknown): TokenUsage | null {
  const e = (typeof ev === "object" && ev !== null ? ev : {}) as Record<string, unknown>;
  const usage = (typeof e.usage === "object" && e.usage !== null ? e.usage : {}) as Record<string, unknown>;
  const parsed: TokenUsage = {
    input: numOr0(usage.input_tokens),
    output: numOr0(usage.output_tokens),
    cacheRead: numOr0(usage.cache_read_input_tokens),
    cacheWrite: numOr0(usage.cache_creation_input_tokens),
  };
  return parsed.input + parsed.output + parsed.cacheRead + parsed.cacheWrite > 0 ? parsed : null;
}

export interface StreamHandlers {
  onText: (fullText: string) => void;
  onTool: (tool: StreamToolPart) => void;
  onPermission?: (req: PermissionRequest) => void;
  /** Full accumulated reasoning so far (pre-answer phase only). */
  onReasoning?: (fullReasoning: string) => void;
  /** Token usage for the turn, when the transport reports it. */
  onUsage?: (usage: TokenUsage) => void;
}

/**
 * Stream a reply by submitting via prompt_async and polling the session
 * messages until the assistant message completes. Falls back to the
 * blocking prompt when the async endpoint is unavailable (a 200 HTML
 * SPA fallback from a wrong route is treated as unavailable, hence the
 * raw status check: prompt_async answers 204).
 */
export interface SseState {
  assistantIds: Set<string>;
  partTypes: Map<string, string>;
  textByPart: Map<string, string>;
  reasoningByPart: Map<string, string>;
  seenTools: Set<string>;
  pendingTools: StreamToolPart[];
  seenPermissions: Set<string>;
  pendingPermissions: PermissionRequest[];
  idle: boolean;
  usage: TokenUsage;
}

export function newSseState(): SseState {
  return {
    assistantIds: new Set(),
    partTypes: new Map(),
    textByPart: new Map(),
    reasoningByPart: new Map(),
    seenTools: new Set(),
    pendingTools: [],
    seenPermissions: new Set(),
    pendingPermissions: [],
    idle: false,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

/** Split an SSE buffer into complete frames; returns leftover partial frame. */
export function parseSseFrames(buffer: string): {
  events: unknown[];
  rest: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const frames = normalized.split("\n\n");
  const rest = frames.pop() ?? "";
  const events: unknown[] = [];
  for (const frame of frames) {
    const dataLines = frame
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    if (!dataLines.length) continue;
    try {
      events.push(JSON.parse(dataLines.join("\n")));
    } catch {
      // keepalive / partial JSON: skip the frame
    }
  }
  return { events, rest };
}

/**
 * Fold one raw server event into the streaming state. Only events for
 * this session whose message belongs to an assistant message announced
 * after subscribe count, so the user's own text parts are ignored.
 */
export function applySseEvent(
  state: SseState,
  event: unknown,
  sessionId: string,
): void {
  const ev = asRecord(event);
  const props = asRecord(ev?.properties);
  if (!ev || !props || props.sessionID !== sessionId) return;
  const type = typeof ev.type === "string" ? ev.type : "";
  if (type === "session.idle") {
    state.idle = true;
    return;
  }
  if (type === "permission.asked") {
    const req = parsePermissionRequest(props);
    if (req && !state.seenPermissions.has(req.id)) {
      state.seenPermissions.add(req.id);
      state.pendingPermissions.push(req);
    }
    return;
  }
  if (type === "message.updated") {
    const info = asRecord(props.info);
    if (info?.role === "assistant" && typeof info.id === "string") {
      state.assistantIds.add(info.id);
      if (asRecord(info.time)?.completed != null) state.idle = true;
    }
    return;
  }
  if (type === "message.part.updated") {
    const part = asRecord(props.part);
    if (!part || typeof part.messageID !== "string") return;
    if (!state.assistantIds.has(part.messageID)) return;
    if (typeof part.id === "string" && typeof part.type === "string") {
      state.partTypes.set(part.id, part.type);
    }
    if (part.type === "step-finish") {
      const stepUsage = parseStepFinishTokens(part);
      if (stepUsage) {
        state.usage.input += stepUsage.input;
        state.usage.output += stepUsage.output;
        state.usage.cacheRead += stepUsage.cacheRead;
        state.usage.cacheWrite += stepUsage.cacheWrite;
      }
    }
    if (part.type === "text" && typeof part.id === "string") {
      state.textByPart.set(part.id, typeof part.text === "string" ? part.text : "");
    } else if (part.type === "reasoning" && typeof part.id === "string") {
      state.reasoningByPart.set(
        part.id,
        typeof part.text === "string" ? part.text : "",
      );
    } else if (part.type === "tool" && typeof part.id === "string") {
      const toolState = asRecord(part.state);
      const detail = toolInputDetail(toolState?.input);
      const output = toolOutputText(toolState);
      state.pendingTools.push({
        id: part.id,
        label: typeof part.tool === "string" ? part.tool : "tool",
        text: typeof toolState?.status === "string" ? toolState.status : "",
        ...(detail ? { detail } : {}),
        ...(output ? { output } : {}),
      });
    }
    return;
  }
  if (type === "message.part.delta") {
    if (typeof props.messageID !== "string") return;
    if (!state.assistantIds.has(props.messageID)) return;
    if (
      props.field === "text" &&
      typeof props.partID === "string" &&
      typeof props.delta === "string"
    ) {
      // Deltas carry no part type: route by the type registered from
      // the part's creation event, so reasoning deltas never leak
      // into the visible assistant text.
      const partType = state.partTypes.get(props.partID);
      if (partType === "text") {
        state.textByPart.set(
          props.partID,
          (state.textByPart.get(props.partID) ?? "") + props.delta,
        );
      } else if (partType === "reasoning") {
        state.reasoningByPart.set(
          props.partID,
          (state.reasoningByPart.get(props.partID) ?? "") + props.delta,
        );
      }
    }
  }
}

export function sseText(state: SseState): string {
  return [...state.textByPart.values()].filter(Boolean).join("\n").trim();
}

export function sseReasoningTail(state: SseState): string {
  const all = [...state.reasoningByPart.values()].filter(Boolean).join("\n").trim();
  if (all.length <= 200) return all;
  const tail = all.slice(-200);
  const cut = tail.indexOf(" ");
  return cut > 0 ? tail.slice(cut + 1) : tail;
}

/** Full accumulated reasoning text across parts (for the expanded trace). */
export function sseReasoningFull(state: SseState): string {
  return [...state.reasoningByPart.values()].filter(Boolean).join("\n").trim();
}

/**
 * One-line live preview of reasoning, mirroring liveThoughtLine
 * (packages/client-runtime/src/work-log/presentation.ts): a leading
 * bold heading line wins; otherwise flatten Markdown and keep the
 * first sentence (full-width CJK terminators included).
 */
export function thoughtPreviewLine(markdown: string): string {
  const heading = /^\s*\*\*([^\*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/.exec(markdown)?.[1];
  let text = (heading ?? markdown)
    .replace(/!?\[([^\]]*)\]\((?:\\.|[^\()]|\((?:\\.|[^\()])*\))*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/[`*_~>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (heading !== undefined) return text;
  const end = /[.?!]["'”’)]?(?=\s)|[。！？]["'”’）」』]?/.exec(text);
  return end ? text.slice(0, end.index + end[0].length) : text;
}

/**
 * Stream a reply: subscribe to the server event stream first, submit via
 * prompt_async, then surface incremental text/tool/reasoning updates as
 * they arrive, with the message poll as completion detector and fallback
 * (also used wholesale when the async endpoint is unavailable).
 */
/** Instance config for the stdio transports (claude/codex/acp/pi). */
export interface ProviderInstanceOptions {
  driver: string;
  executable: string;
  env: { name: string; value: string }[];
  launchArgs?: string;
  agentId?: string;
}

export interface StreamOptions {
  model?: ModelSelection | null;
  permissionMode?: PermissionMode;
  timeoutMs?: number;
  workspace?: string;
  attachments?: AttachmentInput[];
  /** Pi provider executable (instance config), defaults to "pi". */
  piExecutable?: string;
  piEnv?: { name: string; value: string }[];
  piLaunchArgs?: string;
  /** Resolved provider instance for stdio transports. */
  providerInstance?: ProviderInstanceOptions | null;
  /** SSH environment for remote execution; undefined = this machine. */
  env?: EnvironmentRecord;
}

/** Fold one v2 envelope event ({type,data}) into the streaming state. */
export function applySseEventV2(
  state: SseState,
  event: unknown,
  sessionId: string,
): void {
  const ev = asRecord(event);
  const data = asRecord(ev?.data) ?? asRecord(ev?.properties) ?? {};
  if (typeof data.sessionID === "string" && data.sessionID !== sessionId) return;
  const type = typeof ev?.type === "string" ? ev.type : "";
  if (
    type === "session.execution.succeeded" ||
    type === "session.execution.failed" ||
    type === "session.execution.interrupted"
  ) {
    if (data.sessionID === sessionId) state.idle = true;
    return;
  }
  if (type === "permission.asked") {
    const req = parsePermissionRequestV2(data);
    if (req && !state.seenPermissions.has(req.id)) {
      state.seenPermissions.add(req.id);
      state.pendingPermissions.push(req);
    }
    return;
  }
  const mid = typeof data.assistantMessageID === "string" ? data.assistantMessageID : null;
  if (!mid) return;
  if (type === "session.step.started" || type === "session.text.started") {
    state.assistantIds.add(mid);
    return;
  }
  if (!state.assistantIds.has(mid)) return;
  if (type === "session.text.delta" && typeof data.delta === "string") {
    const key = `${mid}:${typeof data.ordinal === "number" ? data.ordinal : 0}`;
    state.textByPart.set(key, (state.textByPart.get(key) ?? "") + data.delta);
    return;
  }
  if (type.includes("reasoning") && type.includes("delta") && typeof data.delta === "string") {
    state.reasoningByPart.set(
      mid,
      (state.reasoningByPart.get(mid) ?? "") + data.delta,
    );
  }
}

export interface SlashCommand {
  name: string;
  description?: string;
}

export interface SkillEntry {
  id: string;
  name: string;
  description?: string;
}

/** Client-side built-in (original COMPACT_SLASH_COMMAND). */
export const COMPACT_COMMAND: SlashCommand = {
  name: "compact",
  description: "Summarize the conversation and reduce context usage",
};

/** Parse a command-list payload (v2 {data:[...]} or v1 array), compact first. */
export function parseSlashCommands(payload: unknown): SlashCommand[] {
  const arr = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data as unknown[] | undefined);
  const out: SlashCommand[] = [COMPACT_COMMAND];
  const seen = new Set([COMPACT_COMMAND.name]);
  if (Array.isArray(arr)) {
    for (const entry of arr) {
      const rec = asRecord(entry);
      const name = typeof rec?.name === "string" ? rec.name.trim() : "";
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const description =
        typeof rec?.description === "string" && rec.description.trim()
          ? rec.description.trim()
          : undefined;
      out.push({ name, ...(description ? { description } : {}) });
    }
  }
  return out;
}

/** Parse a skill-list payload, sorted by display name like the original. */
export function parseSkills(payload: unknown): SkillEntry[] {
  const arr = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data as unknown[] | undefined);
  const out: SkillEntry[] = [];
  if (Array.isArray(arr)) {
    for (const entry of arr) {
      const rec = asRecord(entry);
      const id = typeof rec?.id === "string" ? rec.id.trim() : "";
      if (!id) continue;
      const name =
        typeof rec?.name === "string" && rec.name.trim() ? rec.name.trim() : id;
      const description =
        typeof rec?.description === "string" && rec.description.trim()
          ? rec.description.trim()
          : undefined;
      out.push({ id, name, ...(description ? { description } : {}) });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

let slashCache: { commands: SlashCommand[]; skills: SkillEntry[] } | null = null;
let slashInFlight: Promise<{ commands: SlashCommand[]; skills: SkillEntry[] }> | null =
  null;

/**
 * Slash commands + skills for the composer menus. Lists come from the
 * server (v2 /api/command + /api/skill; v1 /command only — no v1 skill
 * list endpoint in the SDK we mirror). Cached per app run; failures
 * leave just the built-in compact command and are not cached.
 */
export function fetchSlashData(): Promise<{
  commands: SlashCommand[];
  skills: SkillEntry[];
}> {
  if (slashCache) return Promise.resolve(slashCache);
  if (slashInFlight) return slashInFlight;
  slashInFlight = (async () => {
    const fallback = { commands: [COMPACT_COMMAND], skills: [] as SkillEntry[] };
    try {
      const avail = await ensureOpenCode();
      if (!avail.ok) return fallback;
      let commands = [COMPACT_COMMAND];
      let skills: SkillEntry[] = [];
      try {
        commands = parseSlashCommands(
          await fetchJson(isServerV2() ? "/api/command" : "/command"),
        );
      } catch {}
      if (isServerV2()) {
        try {
          skills = parseSkills(await fetchJson("/api/skill"));
        } catch {}
      }
      slashCache = { commands, skills };
      return slashCache;
    } catch {
      return fallback;
    } finally {
      slashInFlight = null;
    }
  })();
  return slashInFlight;
}

/** Parse "/name args" at the start of a bare (attachment-free) prompt. */
export function parseSlashCommand(
  text: string,
): { name: string; args: string } | null {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { name: m[1], args: m[2] ?? "" } : null;
}

// Ported from the original SKILL_MENTION_PATTERN (shared/composerInlineTokens):
// $name tokens, excluding currency-like amounts.
const SKILL_MENTION_RE = new RegExp(
  /(^|\s)\p{Sc}(?![0-9][0-9_]*(?:[kKmMbBtT]|[eE][0-9]+)?(?:\s|$))(?=[a-zA-Z0-9:_-]*[a-zA-Z])([a-zA-Z0-9][a-zA-Z0-9:_-]*)/u.source +
    "(?=\\s|$)",
  "gu",
);

export function skillMentionsOf(text: string): string[] {
  return [...new Set([...text.matchAll(SKILL_MENTION_RE)].map((m) => m[2]))];
}

/** Message ids present in a v2 messages payload (steer sighting check). */
export function messageIdsInPayload(payload: unknown): string[] {
  const msgs = asRecord(payload)?.data;
  if (!Array.isArray(msgs)) return [];
  const ids: string[] = [];
  for (const m of msgs) {
    const id = asRecord(m)?.id;
    if (typeof id === "string") ids.push(id);
  }
  return ids;
}

/** Pending v2 steer prompts per thread (original: turn.steers inbox set). */
const steerIdsByThread = new Map<string, Set<string>>();

/**
 * Deliver a follow-up into the running v2 execution (original
 * OpenCode2Adapter.steerTurn: prompt with delivery "steer" and a
 * deterministic inbox id). The running stream loop keeps the turn open
 * until this id is sighted in session messages. Returns false when the
 * server is not v2 or the prompt was not accepted (caller falls back).
 */
export async function steerOpenCode(
  threadKey: string,
  title: string,
  text: string,
  opts: { attachments?: AttachmentInput[]; env?: EnvironmentRecord } = {},
): Promise<boolean> {
  if (opts.env) {
    const avail = await ensureOpenCode(opts.env);
    if (!avail.ok) return false;
  }
  const target = serveTargetFor(opts.env) ?? localServeTarget();
  if (!isServerV2For(target)) return false;
  try {
    const sessionId = await ensureSessionId(threadKey, title, "supervised", target);
    let skillIds: string[] = [];
    const mentions = skillMentionsOf(text);
    if (mentions.length) {
      try {
        const known = new Set((await fetchSlashData()).skills.map((s) => s.id));
        skillIds = mentions.filter((m) => known.has(m));
      } catch {}
    }
    const id = `msg_t3_steer_${sessionId}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const res = await fetch(`${target.baseUrl}/api/session/${sessionId}/prompt`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(target.password
          ? { authorization: basicAuthHeader(target.password) }
          : {}),
      },
      body: JSON.stringify({
        ...buildV2Prompt(text, opts.attachments ?? []),
        id,
        delivery: "steer",
        ...(skillIds.length ? { skills: skillIds.map((sid) => ({ id: sid })) } : {}),
      }),
    });
    if (!res.ok) return false;
    const body = await res.text();
    if (body.trimStart().startsWith("<")) return false;
    let set = steerIdsByThread.get(threadKey);
    if (!set) {
      set = new Set();
      steerIdsByThread.set(threadKey, set);
    }
    set.add(id);
    return true;
  } catch {
    return false;
  }
}

export async function promptOpenCodeStreaming(
  threadKey: string,
  title: string,
  text: string,
  handlers: StreamHandlers,
  opts: StreamOptions = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  stopRequested.delete(threadKey);
  steerIdsByThread.delete(threadKey);
  if (opts.model?.providerID === "pi") {
    return piPromptStreaming(threadKey, text, handlers, opts);
  }
  if (opts.env && opts.model?.providerID === "replay") {
    throw new Error(`Replay is not available on remote environment "${opts.env.label}".`);
  }
  if (opts.model?.providerID === "replay") {
    const replaySessionId = `replay-${threadKey}`;
    sessionByThread.set(threadKey, replaySessionId);
    clearReplayCancel(threadKey);
    // Replay playback cannot be interrupted mid-frame; after a stop
    // request its remaining events are suppressed and the text
    // shown so far is what lands.
    let replayText = "";
    const wrapped: StreamHandlers = {
      onText: (full) => {
        if (stopRequested.has(threadKey)) return;
        replayText = full;
        handlers.onText(full);
      },
      onTool: (tool) => {
        if (!stopRequested.has(threadKey)) handlers.onTool(tool);
      },
      ...(handlers.onReasoning
        ? {
            onReasoning: (r: string) => {
              if (!stopRequested.has(threadKey)) handlers.onReasoning?.(r);
            },
          }
        : {}),
      ...(handlers.onPermission
        ? {
            onPermission: (req) => {
              if (!stopRequested.has(threadKey)) handlers.onPermission?.(req);
            },
          }
        : {}),
    };
    const out = await playReplayTurn(
      threadKey,
      opts.model.modelID,
      replaySessionId,
      opts.workspace ?? "",
      wrapped,
    );
    return stopRequested.delete(threadKey) ? replayText : out;
  }
  if (opts.model?.providerID === "claudeAgent") {
    return claudePromptStreaming(threadKey, text, handlers, opts);
  }
  if (opts.model?.providerID === "codex") {
    return codexPromptStreaming(threadKey, text, handlers, opts);
  }
  if (isAcpProviderID(opts.model?.providerID)) {
    return acpPromptStreaming(threadKey, text, handlers, opts);
  }
  if (opts.env) {
    const avail = await ensureOpenCode(opts.env);
    if (!avail.ok) throw new Error(avail.reason);
  }
  const target = serveTargetFor(opts.env) ?? localServeTarget();
  const v2 = isServerV2For(target);
  const fetchT = (path: string, init?: RequestInit) => fetchJson(path, init, target);
  const sessionId = await ensureSessionId(
    threadKey,
    title,
    opts.permissionMode ?? "supervised",
    target,
  );
  // Baseline: the previous turn's assistant message is already
  // "completed" — without excluding it, the first poll would return
  // the old reply instantly instead of waiting for the new one.
  const messagesPath = v2
    ? `/api/session/${sessionId}/message`
    : `/session/${sessionId}/message`;
  let baselineAssistantId: string | null = null;
  try {
    const baselinePayload = await fetchT(messagesPath);
    baselineAssistantId = v2
      ? lastAssistantIdV2(baselinePayload)
      : lastAssistantId(baselinePayload);
  } catch {
    baselineAssistantId = null;
  }
  const submittedAt = Date.now();

  // SSE subscription (best-effort): established before submitting so no
  // early deltas are missed. Any failure just leaves polling in charge.
  const sseState = newSseState();
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  let lastRealText = "";
  let lastShownText = "";
  const emitReal = (t: string) => {
    if (t && t !== lastShownText) {
      lastRealText = t;
      lastShownText = t;
      handlers.onText(t);
    }
  };
  // Poll snapshots only ever carry the LATEST assistant message;
  // record each message's text by server id and emit the joined
  // whole-turn text ("\n" like sseText) so poll and SSE channels
  // agree on one cumulative string the app can segment by appends.
  const pollSegments = new Map<string, string>();
  const recordSnap = (snap: StreamSnapshot): string => {
    if (snap.assistantId && snap.text) {
      pollSegments.set(snap.assistantId, snap.text);
      return [...pollSegments.values()].join("\n");
    }
    return snap.text;
  };
  const emitReasoning = () => {
    if (lastRealText) return;
    if (handlers.onReasoning) {
      const full = sseReasoningFull(sseState);
      if (full && full !== lastShownText) {
        lastShownText = full;
        handlers.onReasoning(full);
      }
      return;
    }
    const tail = sseReasoningTail(sseState);
    if (!tail) return;
    const shown = `Working… ${tail}`;
    if (shown !== lastShownText) {
      lastShownText = shown;
      handlers.onText(shown);
    }
  };
  // No dedupe here: tool status progresses (pending -> running ->
  // completed) across sightings, and the app updates the existing
  // tool row in place by part id.
  const emitTool = (tool: StreamToolPart) => {
    handlers.onTool(tool);
  };
  const drainSseTools = () => {
    for (const tool of sseState.pendingTools) emitTool(tool);
    sseState.pendingTools.length = 0;
  };
  const seenPermissionIds = new Set<string>();
  const emitPermission = (req: PermissionRequest) => {
    if (seenPermissionIds.has(req.id)) return;
    seenPermissionIds.add(req.id);
    handlers.onPermission?.(req);
  };
  const drainPermissions = () => {
    for (const req of sseState.pendingPermissions) emitPermission(req);
    sseState.pendingPermissions.length = 0;
  };
  const sseTask = (async () => {
    try {
      const res = await fetch(
        v2 ? `${target.baseUrl}/api/event` : `${target.baseUrl}/event`,
        {
        headers: {
          accept: "text/event-stream",
          ...(target.password
            ? { authorization: basicAuthHeader(target.password) }
            : {}),
        },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSseFrames(buffer);
        buffer = rest;
        for (const ev of events) {
          if (v2) applySseEventV2(sseState, ev, sessionId);
          else applySseEvent(sseState, ev, sessionId);
          drainSseTools();
          drainPermissions();
          const text = sseText(sseState);
          if (text) emitReal(text);
          else emitReasoning();
        }
      }
    } catch {
      // SSE unavailable in this runtime/server: polling below still works.
    }
  })();
  // Give the subscription a moment to establish before submitting.
  await Promise.race([sseTask.then(() => undefined), delay(1200)]);

  let asyncAccepted = false;
  let asyncError: string | null = null;
  const bare = (opts.attachments ?? []).length === 0;
  const cmd = bare ? parseSlashCommand(text) : null;
  let isCompactCmd = false;
  let goalDone = false;
  let skillIds: string[] = [];
  try {
    if (cmd) {
      const list =
        (await fetchSlashData().catch(() => null))?.commands ??
        [COMPACT_COMMAND];
      isCompactCmd = cmd.name === "compact" && !cmd.args.trim();
      const knownCmd =
        isCompactCmd || list.some((c) => c.name === cmd.name);
      if (isCompactCmd) {
        if (v2) {
          await fetchT(`/api/session/${sessionId}/compact`, {
            method: "POST",
            body: JSON.stringify({}),
          });
        } else {
          await fetchT(`/session/${sessionId}/summarize`, {
            method: "POST",
            body: JSON.stringify({
              ...(opts.model
                ? {
                    providerID: opts.model.providerID,
                    modelID: opts.model.modelID,
                  }
                : {}),
            }),
          });
        }
        asyncAccepted = true;
      } else if (knownCmd) {
        const args = cmd.args;
        const isGoalControl =
          cmd.name === "goal" &&
          (args.trim() === "pause" || args.trim() === "clear");
        try {
          if (v2) {
            await fetchT(`/api/session/${sessionId}/command`, {
              method: "POST",
              body: JSON.stringify({ name: cmd.name, text: args }),
            });
          } else {
            await fetchT(`/session/${sessionId}/command`, {
              method: "POST",
              body: JSON.stringify({ command: cmd.name, arguments: args }),
            });
          }
        } catch (e) {
          if (!(isGoalControl && errorText(e).includes("No goal is set"))) {
            throw e;
          }
        }
        if (isGoalControl) goalDone = true;
        asyncAccepted = true;
      }
    }
    if (!cmd && v2) {
      const mentions = skillMentionsOf(text);
      if (mentions.length) {
        try {
          const known = new Set(
            (await fetchSlashData()).skills.map((s) => s.id),
          );
          skillIds = mentions.filter((m) => known.has(m));
        } catch {}
      }
    }
    if (!asyncAccepted && !goalDone) {
    if (v2) {
      const res = await fetch(`${target.baseUrl}/api/session/${sessionId}/prompt`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(target.password
            ? { authorization: basicAuthHeader(target.password) }
            : {}),
        },
        body: JSON.stringify({
          ...buildV2Prompt(text, opts.attachments ?? []),
          ...(opts.model
            ? {
                model: {
                  id: opts.model.modelID,
                  providerID: opts.model.providerID,
                  ...(sendableEffort(opts.model)
                    ? { variant: sendableEffort(opts.model) }
                    : {}),
                },
              }
            : {}),
          ...(skillIds.length
            ? { skills: skillIds.map((id) => ({ id })) }
            : {}),
        }),
      });
      if (res.ok) {
        const body = await res.text();
        asyncAccepted = !body.trimStart().startsWith("<");
        if (!asyncAccepted) asyncError = `prompt returned HTTP ${res.status} (HTML fallback)`;
      } else {
        asyncError = `prompt failed HTTP ${res.status}`;
      }
    } else {
      const res = await fetch(`${target.baseUrl}/session/${sessionId}/prompt_async`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(target.password
            ? { authorization: basicAuthHeader(target.password) }
            : {}),
        },
        body: JSON.stringify({
          ...(opts.model
            ? {
                model: {
                  providerID: opts.model.providerID,
                  modelID: opts.model.modelID,
                },
              }
            : {}),
          ...(sendableEffort(opts.model ?? null)
            ? { variant: sendableEffort(opts.model ?? null) }
            : {}),
          parts: buildV1Parts(text, opts.attachments ?? []),
        }),
      });
      asyncAccepted = res.status === 204 || res.status === 200;
      if (asyncAccepted) {
        const body = await res.text();
        if (body.trimStart().startsWith("<")) asyncAccepted = false;
      }
    }
    }
  } catch (e) {
    asyncError = errorText(e);
    asyncAccepted = false;
  }
  if (!asyncAccepted) {
    try {
      if (v2) {
        throw new Error(asyncError ?? "v2 prompt not accepted");
      }
      const full = await promptOpenCode(
        threadKey,
        title,
        text,
        opts.model ?? null,
        opts.permissionMode ?? "supervised",
        opts.attachments ?? [],
      );
      handlers.onText(full);
      return full;
    } finally {
      controller?.abort();
    }
  }
  let lastText = "";
  const deadline = Date.now() + timeoutMs;
  const pendingSteerCount = () =>
    steerIdsByThread.get(threadKey)?.size ?? 0;
  const consumeSteerIds = (payload: unknown) => {
    const set = steerIdsByThread.get(threadKey);
    if (!set?.size) return;
    for (const mid of messageIdsInPayload(payload)) set.delete(mid);
  };
  let steerIdlePolls = 0;
  const finalSnapshotText = async (): Promise<string> => {
    try {
      const payload = await fetchT(messagesPath);
      consumeSteerIds(payload);
      const snap = v2
        ? parseStreamSnapshotV2(payload, baselineAssistantId, submittedAt - 2000)
        : parseStreamSnapshot(payload, baselineAssistantId, submittedAt - 2000);
      return recordSnap(snap);
    } catch {
      return "";
    }
  };
  if (goalDone) {
    controller?.abort();
    return lastRealText || lastText;
  }
  if (isCompactCmd) {
    const compactDeadline = Date.now() + 30000;
    while (Date.now() < compactDeadline) {
      if (stopRequested.delete(threadKey)) {
        controller?.abort();
        return lastRealText || lastText;
      }
      drainSseTools();
      drainPermissions();
      try {
        const idleNow = v2
          ? sessionActiveV2Idle(
              await fetchT("/api/session/active"),
              sessionId,
            )
          : sessionStatusIdle(
              await fetchT("/session/status"),
              sessionId,
            );
        if (idleNow === true) break;
      } catch {}
      await delay(600);
    }
    controller?.abort();
    return lastRealText || lastText || t("Conversation compacted");
  }
  try {
    while (Date.now() < deadline) {
      if (stopRequested.delete(threadKey)) {
        return lastRealText || lastText;
      }
      drainSseTools();
      drainPermissions();
      try {
        const pending = await fetchT(
          v2
            ? `/api/session/${sessionId}/permission`
            : `/session/${sessionId}/permission`,
        );
        const list = Array.isArray(pending)
          ? pending
          : (asRecord(pending)?.data as unknown[] | undefined);
        if (Array.isArray(list)) {
          for (const entry of list) {
            const req = v2
              ? parsePermissionRequestV2(entry)
              : parsePermissionRequest(entry);
            if (req) emitPermission(req);
          }
        }
      } catch {
        // No pending-permissions list on this server version: SSE above
        // is the primary channel, polling messages is the fallback.
      }
      const sseNow = sseText(sseState);
      if (sseNow) emitReal(sseNow);
      else emitReasoning();
      if (sseState.idle) {
        if (pendingSteerCount() === 0) {
          return (await finalSnapshotText()) || lastRealText || lastText;
        }
        // A steer is still undelivered: the next execution belongs to
        // this turn (original: steers.size > 0 holds the end open).
        sseState.idle = false;
      }
      const payload = await fetchT(messagesPath);
      consumeSteerIds(payload);
      const snap = v2
        ? parseStreamSnapshotV2(payload, baselineAssistantId, submittedAt - 2000)
        : parseStreamSnapshot(payload, baselineAssistantId, submittedAt - 2000);
      if (snap.found) {
        const joined = recordSnap(snap);
        if (joined && joined !== lastText) {
          lastText = joined;
          emitReal(joined);
        }
        for (const tool of snap.tools) emitTool(tool);
        if (snap.completed && snap.text) {
          // A completed step does not mean the turn is over (tool-call
          // steps complete with no text, then a final step speaks).
          // Only the session-level status distinguishes them.
          let idle: boolean | null = null;
          try {
            idle = v2
              ? sessionActiveV2Idle(
                  await fetchT("/api/session/active"),
                  sessionId,
                )
              : sessionStatusIdle(
                  await fetchT("/session/status"),
                  sessionId,
                );
          } catch {
            idle = null;
          }
          if (idle === true) {
            if (pendingSteerCount() > 0) {
              steerIdlePolls += 1;
              if (steerIdlePolls > 40) {
                // Stranded steer: server never started its execution
                // within ~24s of going idle. End the turn (deviation:
                // original cancels stranded steers via rollback APIs).
                steerIdsByThread.delete(threadKey);
                return lastText || lastRealText;
              }
            } else {
              return lastText || lastRealText;
            }
          }
          if (idle === null) return lastText || lastRealText;
        }
      }
      if (sseState.idle && pendingSteerCount() === 0) {
        return (await finalSnapshotText()) || lastRealText || lastText;
      }
      if (pendingSteerCount() === 0) steerIdlePolls = 0;
      await delay(600);
    }
  } finally {
    if (
      sseState.usage.input + sseState.usage.output + sseState.usage.cacheRead + sseState.usage.cacheWrite > 0
    ) {
      handlers.onUsage?.({ ...sseState.usage });
    }
    steerIdsByThread.delete(threadKey);
    controller?.abort();
  }
  throw new Error("streaming timed out waiting for the assistant reply");
}