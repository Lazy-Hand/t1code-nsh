/**
 * Command execution in the environment server (the source's server runs gh,
 * git and other long tasks; the app keeps the same boundary over RPC).
 */
import { environmentFetch } from "./server";

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface ExecInput {
  argv: string[];
  cwd?: string | null;
  env?: [string, string][];
  stdin?: string;
  timeoutMs?: number;
}

/** Pure: the exec endpoint body. */
export function execBody(input: ExecInput): string {
  return JSON.stringify({
    argv: input.argv,
    ...(input.cwd ? { cwd: input.cwd } : {}),
    env: input.env ?? [],
    ...(input.stdin === undefined ? {} : { stdin: input.stdin }),
    timeoutMs: input.timeoutMs ?? 120000,
  });
}

/** Pure: parse an exec result, rejecting an unknown shape. */
export function parseExecResult(payload: unknown): ExecResult | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return null;
  const result = record.result;
  if (!result || typeof result !== "object") return null;
  const data = result as Record<string, unknown>;
  return {
    code: typeof data.code === "number" ? data.code : null,
    stdout: typeof data.stdout === "string" ? data.stdout : "",
    stderr: typeof data.stderr === "string" ? data.stderr : "",
    timedOut: data.timedOut === true,
  };
}

/** Runs one command on the server; null when no server is running. */
export async function execViaServer(input: ExecInput): Promise<ExecResult | null> {
  const response = await environmentFetch("/api/exec", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: execBody(input),
  });
  if (!response || !response.ok) return null;
  try {
    return parseExecResult(await response.json());
  } catch {
    return null;
  }
}
