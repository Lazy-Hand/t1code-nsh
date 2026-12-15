/**
 * Typed WebSocket RPC client for the environment server (source:
 * client-runtime rpc/session.ts): one socket, JSON frames in the Effect
 * RPC protocol vocabulary (Request/Chunk/Exit/Ack/Interrupt/Ping/Pong),
 * ack-window flow control, frame-parts joining, and the server's 20s
 * Pong liveness frames. The server is the source's apps/server boundary
 * for the slices the NSH sidecar owns.
 */
import { connect, type WebSocketConnection } from "websocket";
import { authHeader, environmentSocket } from "./server";

export type RpcResult =
  | { ok: true; value: unknown }
  | { ok: false; error?: string };

interface PendingCall {
  kind: "call";
  resolve: (result: RpcResult) => void;
}

interface PendingStream {
  kind: "stream";
  tag: string;
  onValue: (value: unknown) => void;
  onDone?: (error?: string) => void;
  chunks: number;
}

type Pending = PendingCall | PendingStream;

interface RpcConn {
  ws: WebSocketConnection;
  pending: Map<string, Pending>;
  nextId: number;
}

let connState: { conn: RpcConn } | null = null;
let connecting: Promise<RpcConn | null> | null = null;

const FRAME_PART_PREFIX = String.fromCharCode(30);
const ACK_WINDOW = 4;
/** Byte-windowed streams ack 1-for-1 (shared/socketFrameParts). */
const BYTE_WINDOWED_TAGS: ReadonlySet<string> = new Set([
  "terminal.attach",
  "terminal.observe",
]);

function rpcWsUrl(): { url: string; token: string } | null {
  const target = environmentSocket("/ws");
  if (!target) return null;
  const sep = target.url.includes("?") ? "&" : "?";
  const url =
    target.url +
    sep +
    "token=" +
    encodeURIComponent(target.token) +
    "&orchestrationProtocol=2&frameParts=1&ackWindow=" +
    String(ACK_WINDOW);
  return { url, token: target.token };
}

async function openConnection(): Promise<RpcConn | null> {
  const target = rpcWsUrl();
  if (!target) return null;
  let ws: WebSocketConnection;
  try {
    ws = await connect(target.url, { headers: authHeader(target.token) });
  } catch {
    return null;
  }
  const conn: RpcConn = { ws, pending: new Map(), nextId: 1 };
  connState = { conn };
  void readLoop(conn);
  return conn;
}

async function ensureConnection(): Promise<RpcConn | null> {
  if (connState) return connState.conn;
  if (!connecting) {
    connecting = openConnection().then((conn) => {
      connecting = null;
      return conn;
    });
  }
  return connecting;
}

/** Whether an environment server endpoint is configured (started). */
export function rpcAvailable(): boolean {
  return rpcWsUrl() !== null;
}

function failAll(conn: RpcConn, error: string) {
  if (connState?.conn === conn) connState = null;
  for (const pending of conn.pending.values()) {
    if (pending.kind === "call") pending.resolve({ ok: false, error });
    else pending.onDone?.(error);
  }
  conn.pending.clear();
}

function sendAck(conn: RpcConn, key: string) {
  void conn.ws
    .write(JSON.stringify({ _tag: "Ack", requestId: key }))
    .catch(() => {});
}

function handleFrame(conn: RpcConn, frame: unknown) {
  if (!frame || typeof frame !== "object") return;
  const f = frame as Record<string, unknown>;
  if (f._tag === "Pong") return;
  if (f._tag === "ClientProtocolError") {
    failAll(conn, "rpc protocol error");
    return;
  }
  const key = String(f.requestId ?? "");
  const pending = conn.pending.get(key);
  if (f._tag === "Chunk") {
    if (!pending || pending.kind !== "stream") return;
    const values = Array.isArray(f.values) ? f.values : [];
    for (const value of values) pending.onValue(value);
    pending.chunks += 1;
    if (BYTE_WINDOWED_TAGS.has(pending.tag)) {
      sendAck(conn, key);
    } else if (pending.chunks >= ACK_WINDOW) {
      pending.chunks = 0;
      sendAck(conn, key);
    }
    return;
  }
  if (f._tag === "Exit") {
    if (!pending) return;
    conn.pending.delete(key);
    const exit =
      typeof f.exit === "object" && f.exit !== null
        ? (f.exit as Record<string, unknown>)
        : null;
    if (exit?._tag === "Success") {
      if (pending.kind === "call") pending.resolve({ ok: true, value: exit.value ?? null });
      else pending.onDone?.();
      return;
    }
    const cause = Array.isArray(exit?.cause) ? (exit!.cause as unknown[]) : [];
    const first =
      cause.length > 0 && typeof cause[0] === "object" && cause[0] !== null
        ? (cause[0] as Record<string, unknown>)
        : null;
    const errorText =
      first?.error !== undefined ? JSON.stringify(first.error) : "rpc failed";
    if (pending.kind === "call") pending.resolve({ ok: false, error: errorText });
    else pending.onDone?.(errorText);
  }
}

async function readLoop(conn: RpcConn) {
  let pending = "";
  try {
    for (;;) {
      const message = await conn.ws.read();
      if (message === null) break;
      if (typeof message !== "string") continue;
      let text = message;
      if (text.startsWith(FRAME_PART_PREFIX)) {
        pending += text.slice(1);
        continue;
      }
      if (pending) {
        text = pending + text;
        pending = "";
      }
      let frame: unknown;
      try {
        frame = JSON.parse(text);
      } catch {
        continue;
      }
      handleFrame(conn, frame);
    }
    failAll(conn, "rpc socket closed");
  } catch (error) {
    failAll(conn, error instanceof Error ? error.message : String(error));
  }
}

/** One unary RPC call; {ok:false} when no server is running or it refused. */
export async function rpcCall(tag: string, payload: unknown): Promise<RpcResult> {
  const conn = await ensureConnection();
  if (!conn) return { ok: false, error: "no environment server" };
  const id = conn.nextId++;
  const key = String(id);
  return new Promise<RpcResult>((resolve) => {
    conn.pending.set(key, { kind: "call", resolve });
    void conn.ws
      .write(JSON.stringify({ _tag: "Request", id, tag, payload }))
      .catch(() => {
        conn.pending.delete(key);
        resolve({ ok: false, error: "rpc write failed" });
      });
  });
}

export interface RpcStreamHandle {
  close(): void;
}

/** Subscribes to a streaming RPC (Chunk values until Exit). Null when no
 * server is configured; connection failure reports through onDone. */
export function rpcStream(
  tag: string,
  payload: unknown,
  onValue: (value: unknown) => void,
  onDone?: (error?: string) => void,
): RpcStreamHandle | null {
  if (!rpcWsUrl()) return null;
  let closed = false;
  void (async () => {
    const conn = await ensureConnection();
    if (!conn) {
      if (!closed) onDone?.("no environment server");
      return;
    }
    const id = conn.nextId++;
    const key = String(id);
    conn.pending.set(key, { kind: "stream", tag, onValue, onDone, chunks: 0 });
    try {
      await conn.ws.write(JSON.stringify({ _tag: "Request", id, tag, payload }));
    } catch (error) {
      conn.pending.delete(key);
      if (!closed) onDone?.(error instanceof Error ? error.message : String(error));
      return;
    }
    if (closed) {
      conn.pending.delete(key);
      void conn.ws
        .write(JSON.stringify({ _tag: "Interrupt", requestId: id, interruptors: [] }))
        .catch(() => {});
    }
  })();
  return {
    close: () => {
      closed = true;
    },
  };
}