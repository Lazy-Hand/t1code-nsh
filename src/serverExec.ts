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

/**
 * Pure: split a shell command string into argv the way a POSIX shell
 * would for the simple shapes this app builds (bare words, single- and
 * double-quoted segments, backslash escapes — shellQuote output included).
 * Returns null for anything else (unquoted metacharacters, unterminated
 * quotes), so the caller can fall back to running a shell.
 */
export function splitShellWords(input: string): string[] | null {
  const DQ = String.fromCharCode(34);
  const SQ = String.fromCharCode(39);
  const BS = String.fromCharCode(92);
  const META = "|&;<>()$" + String.fromCharCode(96);
  const words: string[] = [];
  let cur = "";
  let has = false;
  const push = () => {
    if (has) {
      words.push(cur);
      cur = "";
      has = false;
    }
  };
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const code = ch.charCodeAt(0);
    if (ch === " " || code === 9 || code === 10 || code === 13) {
      push();
      i += 1;
      continue;
    }
    if (ch === DQ || ch === SQ) {
      const quote = ch;
      i += 1;
      let closed = false;
      while (i < input.length) {
        const c = input[i];
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        if (quote === DQ && c === BS) {
          const next = input[i + 1];
          if (
            next === "$" ||
            next === String.fromCharCode(96) ||
            next === DQ ||
            next === BS
          ) {
            cur += next;
            i += 2;
            continue;
          }
          if (next !== undefined && next.charCodeAt(0) === 10) {
            i += 2;
            continue;
          }
        }
        cur += c;
        i += 1;
      }
      if (!closed) return null;
      has = true;
      continue;
    }
    if (ch === BS) {
      const next = input[i + 1];
      if (next === undefined) return null;
      if (next.charCodeAt(0) !== 10) cur += next;
      has = true;
      i += 2;
      continue;
    }
    if (META.includes(ch)) return null;
    cur += ch;
    has = true;
    i += 1;
  }
  push();
  return words.length ? words : null;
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
