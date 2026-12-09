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
// The serve port is assigned by the server (--port 0) and parsed from its
// listening line, because a previous app session's serve child can
// outlive it and keep holding the fixed port.
let serveBaseUrl = OPENCODE_BASE_URL;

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
const patchedSessions = new Set<string>();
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
    const pidFile = `${isoData}/opencode.pid`;
    const killStale = `[ -f ${q(pidFile)} ] && kill $(cat ${q(pidFile)}) 2>/dev/null; /bin/sleep 1; `;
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
      const m = /127\.0\.0\.1:(\d+)/.exec(line);
      if (m) serveBaseUrl = `http://127.0.0.1:${m[1]}`;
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

export interface StreamToolPart {
  id: string;
  label: string;
  text: string;
}

export interface StreamSnapshot {
  found: boolean;
  text: string;
  tools: StreamToolPart[];
  completed: boolean;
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
    tools.push({
      id: typeof p.id === "string" ? p.id : "",
      label: typeof p.tool === "string" ? p.tool : "tool",
      text: typeof state?.status === "string" ? state.status : "",
    });
  }
  const info = asRecord(lastAssistant.info);
  const time = asRecord(info?.time);
  return {
    found: true,
    text,
    tools,
    completed: time?.completed != null,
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

async function ensureSessionId(
  threadKey: string,
  title: string,
): Promise<string> {
  let sessionId = sessionByThread.get(threadKey);
  if (!sessionId) {
    const created = await fetchJson("/session", {
      method: "POST",
      body: JSON.stringify({ title, permission: DEFAULT_PERMISSION_RULES }),
    });
    const id = extractSessionId(created);
    if (!id) throw new Error("opencode session create returned no id");
    sessionId = id;
    sessionByThread.set(threadKey, id);
  } else if (!patchedSessions.has(sessionId)) {
    // Session restored from persisted storage may predate the ruleset:
    // re-apply it once per app session (the server appends rather than
    // replaces, so repeating this bloats the stored ruleset).
    patchedSessions.add(sessionId);
    try {
      await fetchJson(`/session/${sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({ permission: DEFAULT_PERMISSION_RULES }),
      });
    } catch {
      // server may not accept permission on PATCH; create-time rules
      // already applied for sessions created by this build.
    }
  }
  return sessionId;
}

export interface StreamHandlers {
  onText: (fullText: string) => void;
  onTool: (tool: StreamToolPart) => void;
  onPermission?: (req: PermissionRequest) => void;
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
      state.pendingTools.push({
        id: part.id,
        label: typeof part.tool === "string" ? part.tool : "tool",
        text: typeof toolState?.status === "string" ? toolState.status : "",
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

/**
 * Stream a reply: subscribe to the server event stream first, submit via
 * prompt_async, then surface incremental text/tool/reasoning updates as
 * they arrive, with the message poll as completion detector and fallback
 * (also used wholesale when the async endpoint is unavailable).
 */
export async function promptOpenCodeStreaming(
  threadKey: string,
  title: string,
  text: string,
  handlers: StreamHandlers,
  timeoutMs = 10 * 60 * 1000,
): Promise<string> {
  const sessionId = await ensureSessionId(threadKey, title);
  // Baseline: the previous turn's assistant message is already
  // "completed" — without excluding it, the first poll would return
  // the old reply instantly instead of waiting for the new one.
  let baselineAssistantId: string | null = null;
  try {
    baselineAssistantId = lastAssistantId(
      await fetchJson(`/session/${sessionId}/message`),
    );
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
  const emitReasoning = () => {
    if (lastRealText) return;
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
      const res = await fetch(`${serveBaseUrl}/event`, {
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
          applySseEvent(sseState, ev, sessionId);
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
  try {
    const res = await fetch(`${serveBaseUrl}/session/${sessionId}/prompt_async`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(servePassword
          ? { authorization: basicAuthHeader(servePassword) }
          : {}),
      },
      body: JSON.stringify({ parts: [{ type: "text", text }] }),
    });
    asyncAccepted = res.status === 204 || res.status === 200;
    if (asyncAccepted) {
      const body = await res.text();
      if (body.trimStart().startsWith("<")) asyncAccepted = false;
    }
  } catch {
    asyncAccepted = false;
  }
  if (!asyncAccepted) {
    try {
      const full = await promptOpenCode(threadKey, title, text);
      handlers.onText(full);
      return full;
    } finally {
      controller?.abort();
    }
  }
  let lastText = "";
  const deadline = Date.now() + timeoutMs;
  const finalSnapshotText = async (): Promise<string> => {
    try {
      const snap = parseStreamSnapshot(
        await fetchJson(`/session/${sessionId}/message`),
        baselineAssistantId,
        submittedAt - 2000,
      );
      return snap.text;
    } catch {
      return "";
    }
  };
  try {
    while (Date.now() < deadline) {
      drainSseTools();
      drainPermissions();
      try {
        const pending = await fetchJson(`/api/session/${sessionId}/permission`);
        const list = Array.isArray(pending)
          ? pending
          : (asRecord(pending)?.data as unknown[] | undefined);
        if (Array.isArray(list)) {
          for (const entry of list) {
            const req = parsePermissionRequest(entry);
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
        return (await finalSnapshotText()) || lastRealText || lastText;
      }
      const payload = await fetchJson(`/session/${sessionId}/message`);
      const snap = parseStreamSnapshot(
        payload,
        baselineAssistantId,
        submittedAt - 2000,
      );
      if (snap.found) {
        if (snap.text && snap.text !== lastText) {
          lastText = snap.text;
          emitReal(snap.text);
        }
        for (const tool of snap.tools) emitTool(tool);
        if (snap.completed && snap.text) {
          // A completed step does not mean the turn is over (tool-call
          // steps complete with no text, then a final step speaks).
          // Only the session-level status distinguishes them.
          let idle: boolean | null = null;
          try {
            idle = sessionStatusIdle(
              await fetchJson("/session/status"),
              sessionId,
            );
          } catch {
            idle = null;
          }
          if (idle === true) {
            return snap.text || lastRealText || lastText;
          }
          if (idle === null) return snap.text;
        }
      }
      if (sseState.idle) {
        return (await finalSnapshotText()) || lastRealText || lastText;
      }
      await delay(600);
    }
  } finally {
    controller?.abort();
  }
  throw new Error("streaming timed out waiting for the assistant reply");
}