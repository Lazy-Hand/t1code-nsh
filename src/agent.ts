import { homedir } from "os";
import { platform, run, spawn } from "process";
import { Storage } from "nsh";
import { t, type TranslationKey } from "./i18n";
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

async function fetchJson(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  const res = await fetch(`${serveBaseUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(servePassword
        ? { authorization: basicAuthHeader(servePassword) }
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
}

const KIND_BINS: Record<string, string> = {
  opencode: "opencode",
  claude: "claude",
  pi: "pi",
};

/**
 * Detect a provider CLI: resolve its path (known dirs, then login shell,
 * like discoverOpenCodeBinary), read `--version`, and probe sign-in state
 * with the driver's own CLI (opencode auth list / claude auth status /
 * pi auth print-api-key). Instance env vars are exported in the login
 * shell script, mirroring the serve spawn wrapper.
 */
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
  };
  const binName = KIND_BINS[kind] ?? executable.trim();
  if (!binName) return probe;
  const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
  const home = safeHomedir();
  let path: string | null = null;
  if (binName.includes("/")) {
    const ok = await runQuiet(
      "/bin/zsh",
      ["-c", `[ -x ${q(binName)} ] && echo ${q(binName)}`],
      4000,
    );
    if (ok?.includes(binName)) path = binName;
  } else {
    const dirs = [
      "/opt/homebrew/bin",
      "/usr/local/bin",
      ...(home ? [`${home}/.local/bin`, `${home}/.opencode/bin`, `${home}/.bun/bin`] : []),
    ];
    const script = dirs
      .map((d) => `[ -x ${q(`${d}/${binName}`)} ] && echo ${q(`${d}/${binName}`)}`)
      .join("; ");
    const fromKnown = await runQuiet("/bin/zsh", ["-c", script], 4000);
    path =
      fromKnown
        ?.split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("/") && l.endsWith(`/${binName}`))
        .pop() ?? null;
    if (!path) {
      const fromLogin = await runQuiet(
        "/bin/zsh",
        ["-ilc", `command -v ${binName}`],
        10000,
      );
      path =
        fromLogin
          ?.split("\n")
          .map((l) => l.trim())
          .filter((l) => l.startsWith("/") && l.endsWith(`/${binName}`))
          .pop() ?? null;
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
  } else if (kind === "claude") {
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
  }
  return probe;
}

let ensureInFlight: Promise<AgentAvailability> | null = null;

export function ensureOpenCode(): Promise<AgentAvailability> {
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
    const copyAuth = home
      ? `[ -f ${q(`${home}/.local/share/opencode/auth.json`)} ] && [ ! -f ${q(`${isoData}/opencode/auth.json`)} ] && cp ${q(`${home}/.local/share/opencode/auth.json`)} ${q(`${isoData}/opencode/auth.json`)}; `
      : "";
    const pidFile = `${isoData}/opencode.pid`;
    const killStale = `[ -f ${q(pidFile)} ] && kill $(cat ${q(pidFile)}) 2>/dev/null && /bin/sleep 1; `;
    const serveScript =
      `mkdir -p ${q(`${isoData}/opencode`)}; ${killStale}${copyAuth}` +
      `echo $$ > ${q(pidFile)}; ` +
      `export XDG_DATA_HOME=${q(isoData)} OPENCODE_SERVER_PASSWORD=${q(servePassword)}; exec ${q(binary)} serve --hostname 127.0.0.1 --port 0 --print-logs`;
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

/** Send one prompt on the thread's OpenCode session; returns reply text. */
export async function promptOpenCode(
  threadKey: string,
  title: string,
  text: string,
  model?: ModelSelection | null,
  permissionMode: PermissionMode = "supervised",
  attachments: AttachmentInput[] = [],
): Promise<string> {
  if (isServerV2()) {
    return promptOpenCodeStreaming(
      threadKey,
      title,
      text,
      { onText: () => {}, onTool: () => {} },
      { model: model ?? null, permissionMode },
    );
  }
  const sessionId = await ensureSessionId(threadKey, title, permissionMode);
  const reply = await fetchJson(`/session/${sessionId}/message`, {
    method: "POST",
    body: JSON.stringify({
      ...(model
        ? { model: { providerID: model.providerID, modelID: model.modelID } }
        : {}),
      parts: buildV1Parts(text, attachments),
    }),
  });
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
export async function stopGeneration(threadKey: string): Promise<void> {
  stopRequested.add(threadKey);
  const sessionId = sessionByThread.get(threadKey);
  if (!sessionId) return;
  if (sessionId.startsWith("replay-")) {
    cancelReplayTurn(threadKey);
    return;
  }
  try {
    if (isServerV2()) {
      await fetchJson(`/api/session/${sessionId}/interrupt`, { method: "POST" });
    } else {
      await fetchJson(`/session/${sessionId}/abort`, { method: "POST" });
    }
  } catch {
    // The local flag still ends our stream loop with partial text.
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
): Promise<void> {
  if (sessionId.startsWith("replay-")) {
    if (!resolveReplayPermission(permissionId, reply)) {
      throw new Error(`replay permission ${permissionId} is no longer pending`);
    }
    return;
  }
  if (isServerV2()) {
    await fetchJson(`/api/session/${sessionId}/permission/${permissionId}/reply`, {
      method: "POST",
      body: JSON.stringify({ decision: reply }),
    });
    return;
  }
  await fetchJson(`/session/${sessionId}/permissions/${permissionId}`, {
    method: "POST",
    body: JSON.stringify({ response: reply }),
  });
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
}

export interface ProviderEntry {
  id: string;
  name: string;
  models: { id: string; label: string }[];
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
    const models: { id: string; label: string }[] = [];
    for (const [modelId, modelValue] of Object.entries(modelsObj)) {
      const m = asRecord(modelValue);
      models.push({
        id: typeof m?.id === "string" ? m.id : modelId,
        label: typeof m?.name === "string" && m.name ? m.name : modelId,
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

export async function fetchModelCatalog(opts?: {
  refresh?: boolean;
}): Promise<ModelCatalog> {
  if (opts?.refresh) cachedCatalog = null;
  if (cachedCatalog) return cachedCatalog;
  try {
    const availabilityNow = await ensureOpenCode();
    if (!availabilityNow.ok) throw new Error(availabilityNow.reason);
    let catalog: ModelCatalog;
    if (isServerV2()) {
      // The v2 model catalog populates asynchronously after serve
      // startup (models-dev refresh); an empty list right after boot
      // is transient, so retry briefly before giving up. Provider
      // display names are cosmetic (id is used), so no extra fetch.
      let v2Providers = parseV2ModelList(await fetchJson("/api/model"));
      for (let attempt = 0; attempt < 20 && !v2Providers.length; attempt++) {
        await delay(1000);
        v2Providers = parseV2ModelList(await fetchJson("/api/model"));
      }
      if (!v2Providers.length) throw new Error("v2 model list is empty");
      const v2Defaults: Record<string, string> = {};
      try {
        const def = asRecord(asRecord(await fetchJson("/api/model/default"))?.data);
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
      catalog = parseProviderCatalog(await fetchJson("/config/providers"));
      if (!catalog.providers.length) {
        catalog = parseProviderCatalog(await fetchJson("/provider"));
      }
    }
    cachedCatalog = withReplayProvider(catalog);
    void saveCatalogCache(catalog);
    return cachedCatalog;
  } catch (e) {
    // Offline-capable: the replay provider needs no server at all.
    return {
      providers: [REPLAY_PROVIDER],
      connected: ["replay"],
      defaults: {},
      offline: true,
      offlineReason: errorText(e),
    };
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
    provider.models.push({
      id: modelId,
      label: typeof m?.name === "string" && m.name ? m.name : modelId,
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
): Promise<string> {
  const rules = permissionRulesForMode(permissionMode);
  let sessionId = sessionByThread.get(threadKey);
  if (!sessionId) {
    const created = await fetchJson(isServerV2() ? "/api/session" : "/session", {
      method: "POST",
      body: JSON.stringify(
        isServerV2()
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
      await fetchJson(
        isServerV2() ? `/api/session/${sessionId}` : `/session/${sessionId}`,
        {
          method: "PATCH",
          body: JSON.stringify(
            isServerV2()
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
): Promise<void> {
  const sessionId = sessionByThread.get(threadKey);
  if (!sessionId) return;
  if (lastRulesKeyBySession.get(sessionId) === mode) return;
  const rules = permissionRulesForMode(mode);
  await fetchJson(
    isServerV2() ? `/api/session/${sessionId}` : `/session/${sessionId}`,
    {
      method: "PATCH",
      body: JSON.stringify(
        isServerV2() ? { permissions: toV2Rules(rules) } : { permission: rules },
      ),
    },
  );
  lastRulesKeyBySession.set(sessionId, mode);
}

export interface StreamHandlers {
  onText: (fullText: string) => void;
  onTool: (tool: StreamToolPart) => void;
  onPermission?: (req: PermissionRequest) => void;
  /** Full accumulated reasoning so far (pre-answer phase only). */
  onReasoning?: (fullReasoning: string) => void;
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
export interface StreamOptions {
  model?: ModelSelection | null;
  permissionMode?: PermissionMode;
  timeoutMs?: number;
  workspace?: string;
  attachments?: AttachmentInput[];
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
  opts: { attachments?: AttachmentInput[] } = {},
): Promise<boolean> {
  if (!isServerV2()) return false;
  try {
    const sessionId = await ensureSessionId(threadKey, title, "supervised");
    let skillIds: string[] = [];
    const mentions = skillMentionsOf(text);
    if (mentions.length) {
      try {
        const known = new Set((await fetchSlashData()).skills.map((s) => s.id));
        skillIds = mentions.filter((m) => known.has(m));
      } catch {}
    }
    const id = `msg_t3_steer_${sessionId}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const res = await fetch(`${serveBaseUrl}/api/session/${sessionId}/prompt`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(servePassword
          ? { authorization: basicAuthHeader(servePassword) }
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
  const sessionId = await ensureSessionId(
    threadKey,
    title,
    opts.permissionMode ?? "supervised",
  );
  // Baseline: the previous turn's assistant message is already
  // "completed" — without excluding it, the first poll would return
  // the old reply instantly instead of waiting for the new one.
  const messagesPath = isServerV2()
    ? `/api/session/${sessionId}/message`
    : `/session/${sessionId}/message`;
  let baselineAssistantId: string | null = null;
  try {
    const baselinePayload = await fetchJson(messagesPath);
    baselineAssistantId = isServerV2()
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
        isServerV2() ? `${serveBaseUrl}/api/event` : `${serveBaseUrl}/event`,
        {
        headers: {
          accept: "text/event-stream",
          ...(servePassword
            ? { authorization: basicAuthHeader(servePassword) }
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
          if (isServerV2()) applySseEventV2(sseState, ev, sessionId);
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
        if (isServerV2()) {
          await fetchJson(`/api/session/${sessionId}/compact`, {
            method: "POST",
            body: JSON.stringify({}),
          });
        } else {
          await fetchJson(`/session/${sessionId}/summarize`, {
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
          if (isServerV2()) {
            await fetchJson(`/api/session/${sessionId}/command`, {
              method: "POST",
              body: JSON.stringify({ name: cmd.name, text: args }),
            });
          } else {
            await fetchJson(`/session/${sessionId}/command`, {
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
    if (!cmd && isServerV2()) {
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
    if (isServerV2()) {
      const res = await fetch(`${serveBaseUrl}/api/session/${sessionId}/prompt`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(servePassword
            ? { authorization: basicAuthHeader(servePassword) }
            : {}),
        },
        body: JSON.stringify({
          ...buildV2Prompt(text, opts.attachments ?? []),
          ...(opts.model
            ? {
                model: {
                  id: opts.model.modelID,
                  providerID: opts.model.providerID,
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
      const res = await fetch(`${serveBaseUrl}/session/${sessionId}/prompt_async`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(servePassword
            ? { authorization: basicAuthHeader(servePassword) }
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
      if (isServerV2()) {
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
      const payload = await fetchJson(messagesPath);
      consumeSteerIds(payload);
      const snap = isServerV2()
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
        const idleNow = isServerV2()
          ? sessionActiveV2Idle(
              await fetchJson("/api/session/active"),
              sessionId,
            )
          : sessionStatusIdle(
              await fetchJson("/session/status"),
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
        const pending = await fetchJson(
          isServerV2()
            ? `/api/session/${sessionId}/permission`
            : `/session/${sessionId}/permission`,
        );
        const list = Array.isArray(pending)
          ? pending
          : (asRecord(pending)?.data as unknown[] | undefined);
        if (Array.isArray(list)) {
          for (const entry of list) {
            const req = isServerV2()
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
      const payload = await fetchJson(messagesPath);
      consumeSteerIds(payload);
      const snap = isServerV2()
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
            idle = isServerV2()
              ? sessionActiveV2Idle(
                  await fetchJson("/api/session/active"),
                  sessionId,
                )
              : sessionStatusIdle(
                  await fetchJson("/session/status"),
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
    steerIdsByThread.delete(threadKey);
    controller?.abort();
  }
  throw new Error("streaming timed out waiting for the assistant reply");
}