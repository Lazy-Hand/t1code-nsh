/**
 * Provider processes of the environment server (server/src/provider.rs): the
 * server spawns and supervises the agent CLI (the source's provider drivers),
 * the app still speaks its HTTP protocol.
 */
import { environmentFetch } from "./server";
import { rpcCall, rpcStream } from "./rpcClient";

export interface ProviderStartInfo {
  key: string;
  pid: number;
  port: number | null;
  baseUrl: string | null;
}

export interface StartProviderInput {
  key: string;
  argv: string[];
  cwd?: string | null;
  env?: [string, string][];
  readinessMs?: number;
  /** NSH MCP settings; the server builds OPENCODE_CONFIG_CONTENT from them. */
  mcpServers?: Record<string, unknown>;
  /** Browser preview config JSON merged under the preview client's own MCP entries. */
  previewContent?: string | null;
}

/** Pure: the start endpoint body. */
export function providerStartBody(input: StartProviderInput): string {
  return JSON.stringify({
    key: input.key,
    argv: input.argv,
    ...(input.cwd ? { cwd: input.cwd } : {}),
    env: input.env ?? [],
    readinessMs: input.readinessMs ?? 40000,
    ...(input.mcpServers !== undefined ? { mcpServers: input.mcpServers } : {}),
    ...(input.previewContent !== undefined ? { previewContent: input.previewContent } : {}),
  });
}

/** Pure: the stop endpoint body. */
export function providerStopBody(key: string): string {
  return JSON.stringify({ key });
}

/** Pure: the status endpoint path. */
export function providerStatusPath(key: string): string {
  return "/api/provider/status?key=" + encodeURIComponent(key);
}

/** Pure: parse a start result, rejecting an unknown shape. */
export function parseProviderStart(payload: unknown): ProviderStartInfo | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return null;
  const result = record.result;
  if (!result || typeof result !== "object") return null;
  const data = result as Record<string, unknown>;
  const port = typeof data.port === "number" ? data.port : null;
  return {
    key: typeof data.key === "string" ? data.key : "",
    pid: typeof data.pid === "number" ? data.pid : 0,
    port,
    baseUrl:
      typeof data.baseUrl === "string"
        ? data.baseUrl
        : port
          ? "http://127.0.0.1:" + String(port)
          : null,
  };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** Starts (or restarts) a provider and waits for its listening line. */
export async function startProviderOnServer(
  input: StartProviderInput,
): Promise<ProviderStartInfo | null> {
  const response = await environmentFetch("/api/provider/start", {
    method: "POST",
    headers: JSON_HEADERS,
    body: providerStartBody(input),
  });
  if (!response || !response.ok) return null;
  try {
    return parseProviderStart(await response.json());
  } catch {
    return null;
  }
}

export async function stopProviderOnServer(key: string): Promise<boolean> {
  const response = await environmentFetch("/api/provider/stop", {
    method: "POST",
    headers: JSON_HEADERS,
    body: providerStopBody(key),
  });
  return Boolean(response && response.ok);
}

/** Stdio driver transports over RPC: the server spawns and supervises
 * the process; the client keeps the wire protocol. */
/** SSH environment target for a server-owned remote driver session. */
export interface ProviderSshTarget {
  target: string;
  port?: number;
  identityFile?: string;
}

export async function openProviderTransport(
  key: string,
  argv: string[],
  cwd?: string,
  env?: [string, string][],
  ssh?: ProviderSshTarget,
): Promise<boolean> {
  const result = await rpcCall("provider.open", {
    key,
    argv,
    ...(cwd ? { cwd } : {}),
    ...(env?.length ? { env } : {}),
    ...(ssh ? { ssh } : {}),
  });
  return result.ok;
}

export async function writeProviderLine(key: string, line: string): Promise<boolean> {
  const result = await rpcCall("provider.write", { key, line });
  return result.ok;
}

export function subscribeProviderLines(
  key: string,
  after: number,
  onLine: (line: string) => void,
  onDone?: () => void,
): { close(): void } | null {
  return rpcStream(
    "provider.lines",
    { key, afterSequence: after },
    (value) => {
      if (typeof value === "object" && value !== null) {
        const line = (value as { line?: unknown }).line;
        if (typeof line === "string") onLine(line);
      }
    },
    onDone,
  );
}

export async function closeProviderTransport(key: string): Promise<boolean> {
  const result = await rpcCall("provider.close", { key });
  return result.ok;
}

export async function providerTransportStatus(key: string): Promise<boolean> {
  const result = await rpcCall("provider.status", { key });
  if (!result.ok) return false;
  return (result.value as { running?: unknown } | null)?.running === true;
}

export interface OpenCodeEnsureInfo {
  baseUrl: string;
  major: number | null;
  pid: number;
}

export interface OpenCodeEnvSpec {
  id: string;
  target: string;
  port?: number;
  identityFile?: string;
  tunnelPort: number;
  remoteServePort: number;
}

/** Server-owned OpenCode serve lifecycle (discovery + spawn/health in
 * Rust, source OpenCodeRuntime). Returns the error message on failure. */
export async function ensureOpenCodeOnServer(input: {
  env?: OpenCodeEnvSpec | null;
  executable?: string | null;
  mcpServers?: Record<string, unknown>;
  previewContent?: string | null;
}): Promise<{ info: OpenCodeEnsureInfo | null; error: string | null }> {
  const result = await rpcCall("opencode.ensure", {
    envId: input.env?.id ?? "local",
    ...(input.env ? { env: input.env } : {}),
    ...(input.executable ? { executable: input.executable } : {}),
    ...(input.mcpServers !== undefined ? { mcpServers: input.mcpServers } : {}),
    ...(input.previewContent !== undefined ? { previewContent: input.previewContent } : {}),
  });
  if (!result.ok) {
    return { info: null, error: result.error ?? "environment server unavailable" };
  }
  const value = (result.value ?? {}) as Record<string, unknown>;
  const baseUrl = typeof value.baseUrl === "string" ? value.baseUrl : null;
  if (!baseUrl) return { info: null, error: "environment server returned no serve address" };
  return {
    info: {
      baseUrl,
      major: typeof value.major === "number" ? value.major : null,
      pid: typeof value.pid === "number" ? value.pid : 0,
    },
    error: null,
  };
}

export async function stopOpenCodeOnServer(envId: string | null): Promise<boolean> {
  const result = await rpcCall("opencode.stop", { envId: envId ?? "local" });
  return result.ok;
}

export interface OpenCodeGatewayResponse {
  status: number;
  text: string;
  json: unknown;
  assistantText?: string;
}

/** One unary HTTP call to the server-owned serve, executed in Rust. */
export async function openCodeRequest(
  envId: string | null,
  method: string,
  path: string,
  body?: unknown,
  accept?: string,
  opts?: { extractAssistantText?: boolean },
): Promise<OpenCodeGatewayResponse> {
  const result = await rpcCall("opencode.request", {
    envId: envId ?? "local",
    method,
    path,
    ...(body !== undefined ? { body } : {}),
    ...(accept ? { accept } : {}),
    ...(opts?.extractAssistantText ? { extractAssistantText: true } : {}),
  });
  if (!result.ok) {
    throw new Error(result.error ?? "opencode gateway unavailable");
  }
  const value = (result.value ?? {}) as Record<string, unknown>;
  return {
    status: typeof value.status === "number" ? value.status : 0,
    text: typeof value.text === "string" ? value.text : "",
    json: value.json ?? null,
    ...(typeof value.assistantText === "string" ? { assistantText: value.assistantText } : {}),
  };
}

/** SSE subscription relayed by the server as normalized events
 * (the server folds raw serve frames; source adapter normalization). */
export function subscribeOpenCodeStream(
  envId: string | null,
  path: string,
  sessionId: string,
  v2: boolean,
  onEvent: (event: Record<string, unknown>) => void,
  onDone?: () => void,
): { close(): void } | null {
  return rpcStream(
    "opencode.stream",
    { envId: envId ?? "local", path, sessionId, v2 },
    (value) => {
      if (typeof value === "object" && value !== null) {
        const event = (value as { event?: unknown }).event;
        if (typeof event === "object" && event !== null) {
          onEvent(event as Record<string, unknown>);
        }
      }
    },
    onDone,
  );
}

export interface OpenCodeToolPart {
  id: string;
  label: string;
  text: string;
  detail?: string;
  output?: string;
  patch?: { path?: string; oldText?: string; newText?: string };
}

export interface OpenCodeSnapshot {
  found: boolean;
  text: string;
  tools: OpenCodeToolPart[];
  completed: boolean;
  assistantId?: string;
}

export interface OpenCodeMessages {
  snapshots: OpenCodeSnapshot[];
  lastAssistantId: string | null;
  messageIds: string[];
}

/** Server-normalized session messages (snapshots + id lists). */
export async function openCodeMessages(
  envId: string | null,
  sessionId: string,
  v2: boolean,
  excludeAssistantId?: string | null,
  sinceMs?: number | null,
): Promise<OpenCodeMessages> {
  const result = await rpcCall("opencode.messages", {
    envId: envId ?? "local",
    sessionId,
    v2,
    ...(excludeAssistantId ? { excludeAssistantId } : {}),
    ...(sinceMs != null ? { sinceMs } : {}),
  });
  if (!result.ok) {
    throw new Error(result.error ?? "opencode messages unavailable");
  }
  const value = (result.value ?? {}) as Record<string, unknown>;
  return {
    snapshots: Array.isArray(value.snapshots) ? (value.snapshots as OpenCodeSnapshot[]) : [],
    lastAssistantId: typeof value.lastAssistantId === "string" ? value.lastAssistantId : null,
    messageIds: Array.isArray(value.messageIds) ? (value.messageIds as string[]) : [],
  };
}

export interface OpenCodePermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
}

/** Server-normalized pending permission requests for a session. */
export async function openCodePermissions(
  envId: string | null,
  sessionId: string,
  v2: boolean,
): Promise<OpenCodePermissionRequest[]> {
  const result = await rpcCall("opencode.permissions", {
    envId: envId ?? "local",
    sessionId,
    v2,
  });
  if (!result.ok) {
    throw new Error(result.error ?? "opencode permissions unavailable");
  }
  const value = (result.value ?? {}) as Record<string, unknown>;
  return Array.isArray(value.requests) ? (value.requests as OpenCodePermissionRequest[]) : [];
}

/** Server-evaluated session idle state (null = unknown shape). */
export async function openCodeSessionIdle(
  envId: string | null,
  sessionId: string,
  v2: boolean,
): Promise<boolean | null> {
  const result = await rpcCall("opencode.sessionIdle", {
    envId: envId ?? "local",
    sessionId,
    v2,
  });
  if (!result.ok) return null;
  const value = (result.value ?? {}) as Record<string, unknown>;
  return typeof value.idle === "boolean" ? value.idle : null;
}

/** Server-normalized model catalog (the server fetches and parses
 * the serve catalog incl. v2 settling; source settleOpenCode2Catalog). */
export async function fetchOpenCodeCatalog(
  envId: string | null,
  v2: boolean,
): Promise<unknown> {
  const result = await rpcCall("opencode.catalog", { envId: envId ?? "local", v2 });
  if (!result.ok) {
    throw new Error(result.error ?? "opencode catalog unavailable");
  }
  return result.value;
}

/** Creates a session through the server gateway; returns its id. */
export async function createOpenCodeSession(
  envId: string | null,
  v2: boolean,
  title: string,
  rules: unknown,
): Promise<string> {
  const result = await rpcCall("opencode.createSession", {
    envId: envId ?? "local",
    v2,
    title,
    rules,
  });
  if (!result.ok) {
    throw new Error(result.error ?? "opencode session create failed");
  }
  const value = (result.value ?? {}) as Record<string, unknown>;
  if (typeof value.sessionId !== "string" || !value.sessionId) {
    throw new Error("opencode session create returned no id");
  }
  return value.sessionId;
}
