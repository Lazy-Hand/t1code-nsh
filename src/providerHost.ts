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
export async function openProviderTransport(
  key: string,
  argv: string[],
  cwd?: string,
  env?: [string, string][],
): Promise<boolean> {
  const result = await rpcCall("provider.open", {
    key,
    argv,
    ...(cwd ? { cwd } : {}),
    ...(env?.length ? { env } : {}),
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