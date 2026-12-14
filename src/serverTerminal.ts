/**
 * The environment server's terminal endpoints (server/src/terminal.rs): the
 * server owns the PTY, the pane creates a session by key, polls its output and
 * sends input/resize/kill. The python broker stays the fallback when no server
 * is running (headless, or a desktop that failed to start one).
 */
import { connect } from "websocket";
import { authHeader, environmentFetch, environmentSocket } from "./server";

export interface TerminalOutput {
  seq: number;
  data: string;
  exited: boolean;
  exitCode: number | null;
}

export interface TerminalSessionInfo {
  id: string;
  pid: number;
  key: string;
}

export interface CreateTerminalInput {
  key: string;
  argv?: string[];
  cwd?: string | null;
  cols: number;
  rows: number;
}

/** Pure: the create endpoint body. */
export function terminalCreateBody(input: CreateTerminalInput): string {
  return JSON.stringify({
    key: input.key,
    argv: input.argv ?? [],
    cols: input.cols,
    rows: input.rows,
    ...(input.cwd ? { cwd: input.cwd } : {}),
  });
}

/** Pure: the input endpoint body. */
export function terminalInputBody(key: string, data: string): string {
  return JSON.stringify({ key, data });
}

/** Pure: the resize endpoint body. */
export function terminalResizeBody(key: string, cols: number, rows: number): string {
  return JSON.stringify({ key, cols, rows });
}

/** Pure: the kill endpoint body. */
export function terminalKillBody(key: string): string {
  return JSON.stringify({ key });
}

/** Pure: the streaming endpoint path. */
export function terminalStreamPath(key: string, after: number): string {
  return (
    "/api/terminal/stream?key=" + encodeURIComponent(key) + "&after=" + String(Math.max(0, after))
  );
}

/** Pure: one stream frame (the socket is authenticated by its handshake, so a
 * frame has no envelope). */
export function parseTerminalStreamFrame(text: string): TerminalOutput | null {
  if (!text) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;
  if (typeof data.seq !== "number" || typeof data.data !== "string") return null;
  return {
    seq: data.seq,
    data: data.data,
    exited: data.exited === true,
    exitCode: typeof data.exitCode === "number" ? data.exitCode : null,
  };
}

/** Pure: the output endpoint path. */
export function terminalOutputPath(key: string, after: number): string {
  return (
    "/api/terminal/output?key=" + encodeURIComponent(key) + "&after=" + String(Math.max(0, after))
  );
}

/** Pure: parse an output payload, rejecting a foreign shape. */
export function parseTerminalOutput(payload: unknown): TerminalOutput | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return null;
  const result = record.result;
  if (!result || typeof result !== "object") return null;
  const data = result as Record<string, unknown>;
  if (typeof data.seq !== "number" || typeof data.data !== "string") return null;
  return {
    seq: data.seq,
    data: data.data,
    exited: data.exited === true,
    exitCode: typeof data.exitCode === "number" ? data.exitCode : null,
  };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function createTerminalSession(
  input: CreateTerminalInput,
): Promise<TerminalSessionInfo | null> {
  const response = await environmentFetch("/api/terminal/create", {
    method: "POST",
    headers: JSON_HEADERS,
    body: terminalCreateBody(input),
  });
  if (!response || !response.ok) return null;
  try {
    const payload = (await response.json()) as {
      ok?: boolean;
      result?: TerminalSessionInfo;
    };
    return payload.ok && payload.result ? payload.result : null;
  } catch {
    return null;
  }
}

export async function sendTerminalInput(key: string, data: string): Promise<boolean> {
  const response = await environmentFetch("/api/terminal/input", {
    method: "POST",
    headers: JSON_HEADERS,
    body: terminalInputBody(key, data),
  });
  return Boolean(response && response.ok);
}

export async function resizeTerminal(
  key: string,
  cols: number,
  rows: number,
): Promise<boolean> {
  const response = await environmentFetch("/api/terminal/resize", {
    method: "POST",
    headers: JSON_HEADERS,
    body: terminalResizeBody(key, cols, rows),
  });
  return Boolean(response && response.ok);
}

export async function killTerminal(key: string): Promise<boolean> {
  const response = await environmentFetch("/api/terminal/kill", {
    method: "POST",
    headers: JSON_HEADERS,
    body: terminalKillBody(key),
  });
  return Boolean(response && response.ok);
}

/** A live stream of a session's output. */
export interface TerminalStreamHandle {
  close(): void;
}

/** Streams a session's output over the server's WebSocket (the source streams
 * terminal deltas; polling stays the fallback). Null when the server is not
 * running or refused the handshake, so the caller can poll instead. */
export async function openTerminalStream(
  key: string,
  after: number,
  onOutput: (output: TerminalOutput) => void,
  onEnd?: () => void,
): Promise<TerminalStreamHandle | null> {
  const target = environmentSocket(terminalStreamPath(key, after));
  if (!target) return null;
  let connection;
  try {
    connection = await connect(target.url, { headers: authHeader(target.token) });
  } catch {
    return null;
  }
  let closed = false;
  let callerClosed = false;
  let exited = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      void connection.close();
    } catch {}
  };
  void (async () => {
    try {
      for (;;) {
        const message = await connection.read();
        if (message === null) break;
        if (typeof message !== "string") continue;
        const parsed = parseTerminalStreamFrame(message);
        if (!parsed) continue;
        onOutput(parsed);
        if (parsed.exited) {
          exited = true;
          break;
        }
      }
    } catch {
      // A dropped stream leaves the session to the poller (onEnd below).
    }
    close();
    // A stream that ended on its own (server restart, a dropped socket) hands
    // the session back to the poller; the caller's own close does not.
    if (!callerClosed && !exited) onEnd?.();
  })();
  return {
    close() {
      callerClosed = true;
      close();
    },
  };
}

export async function readTerminalOutput(
  key: string,
  after: number,
): Promise<TerminalOutput | null> {
  const response = await environmentFetch(terminalOutputPath(key, after));
  if (!response || !response.ok) return null;
  try {
    return parseTerminalOutput(await response.json());
  } catch {
    return null;
  }
}
