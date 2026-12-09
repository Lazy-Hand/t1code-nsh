import { homedir } from "os";
import { platform, run, spawn } from "process";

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
  const res = await fetch(`${OPENCODE_BASE_URL}${path}`, {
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
  const fromLoginShell = await runQuiet(
    "/bin/zsh",
    ["-ilc", "command -v opencode"],
    10000,
  );
  lastDiscoveryDetail = `login-shell: ${
    fromLoginShell ? fromLoginShell.trim().split("\n").pop() || "empty" : "failed"
  }`;
  const found = fromLoginShell
    ?.split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("/") && l.endsWith("/opencode"))
    .pop();
  if (found) return found;
  const home = safeHomedir();
  const dirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(home ? [`${home}/.local/bin`, `${home}/.opencode/bin`] : []),
  ];
  const script = dirs
    .map((d) => `[ -x "${d}/opencode" ] && echo "${d}/opencode"`)
    .join("; ");
  // Known dirs need no rc files: -c (non-interactive) only tests files.
  const fromKnownDirs = await runQuiet("/bin/zsh", ["-c", script], 4000);
  lastDiscoveryDetail += `; known-dirs: ${
    fromKnownDirs?.trim() ? "found" : "none"
  }`;
  return (
    fromKnownDirs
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

export async function ensureOpenCode(): Promise<AgentAvailability> {
  if (availability) return availability;
  // Binary discovery mirrors the original desktop shell-environment
  // probe: ask the login shell (`command -v`), then check the known
  // CLI dirs. (The Rust Binaries module does the same in-process and is
  // unit-tested, but importing t1code-nsh-native from the TS bundle
  // currently breaks module loading on the macOS dev host — headless
  // works — so the bundle does not import it; see AGENTS.md.)
  const binary = (await discoverOpenCodeBinary()) ?? "opencode";
  try {
    await run(binary, ["--version"], { timeoutMs: 5000 });
  } catch (e) {
    availability = {
      ok: false,
      reason: `opencode binary unavailable (${errorText(e)}; discovery: ${lastDiscoveryDetail})`,
    };
    return availability;
  }
  try {
    servePassword = generateServePassword();
    const isoData = isolatedDataDir();
    const home = safeHomedir();
    const q = (s: string) => `"${s.replace(/"/g, '\"')}"`;
    const copyAuth = home
      ? `[ -f ${q(`${home}/.local/share/opencode/auth.json`)} ] && [ ! -f ${q(`${isoData}/opencode/auth.json`)} ] && cp ${q(`${home}/.local/share/opencode/auth.json`)} ${q(`${isoData}/opencode/auth.json`)}; `
      : "";
    const serveScript =
      `mkdir -p ${q(`${isoData}/opencode`)}; ${copyAuth}` +
      `export XDG_DATA_HOME=${q(isoData)} OPENCODE_SERVER_PASSWORD=${q(servePassword)}; exec ${q(binary)} serve --hostname 127.0.0.1 --port ${OPENCODE_PORT}`;
    serverChild = spawn("/bin/zsh", ["-c", serveScript], { lines: true });
    // Capture serve output so a startup crash (e.g. an incompatible
    // opencode data DB) surfaces its own message instead of a bare
    // connect failure, and fail fast when the child exits.
    const serveOutput: string[] = [];
    let exitInfo: string | null = null;
    const note = (line: string) => {
      serveOutput.push(line);
      if (serveOutput.length > 12) serveOutput.shift();
    };
    serverChild.on("stdout", note);
    serverChild.on("stderr", note);
    serverChild.on("exit", (r) => {
      exitInfo = `exit code=${r.code ?? "null"} signal=${r.signal ?? "null"}`;
    });
    let lastError = "health check timed out";
    for (let i = 0; i < 40; i++) {
      if (exitInfo) break;
      try {
        await fetchJson("/global/health");
        availability = { ok: true };
        return availability;
      } catch (e) {
        lastError = errorText(e);
        await delay(250);
      }
    }
    const tail = serveOutput.join(" ").replace(/\s+/g, " ").trim().slice(-300);
    throw new Error(
      exitInfo ? `${exitInfo}${tail ? `: ${tail}` : ""}` : lastError,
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
): Promise<string> {
  let sessionId = sessionByThread.get(threadKey);
  if (!sessionId) {
    const created = await fetchJson("/session", {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    const id = extractSessionId(created);
    if (!id) throw new Error("opencode session create returned no id");
    sessionId = id;
    sessionByThread.set(threadKey, id);
  }
  const reply = await fetchJson(`/session/${sessionId}/message`, {
    method: "POST",
    body: JSON.stringify({ parts: [{ type: "text", text }] }),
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

export function stopOpenCodeServer(): void {
  try {
    serverChild?.kill();
  } catch {
    // already gone
  }
  serverChild = null;
}