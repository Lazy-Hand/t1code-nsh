/**
 * Provider processes of the environment server (server/src/provider.rs): the
 * server spawns and supervises the agent CLI (the source's provider drivers),
 * the app still speaks its HTTP protocol.
 */
import { environmentFetch } from "./server";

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
}

/** Pure: the start endpoint body. */
export function providerStartBody(input: StartProviderInput): string {
  return JSON.stringify({
    key: input.key,
    argv: input.argv,
    ...(input.cwd ? { cwd: input.cwd } : {}),
    env: input.env ?? [],
    readinessMs: input.readinessMs ?? 40000,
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
