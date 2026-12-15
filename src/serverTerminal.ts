/**
 * Terminal sessions over the environment server's typed RPC
 * (contracts terminal.* methods; server/src/rpc.rs owns the PTYs).
 * The pane falls back to the python broker when no server is running
 * (headless, or a desktop that failed to start one).
 */
import { homedir } from "os";
import { rpcCall, rpcStream } from "./rpcClient";

export interface TerminalOutput {
  seq: number;
  data: string;
  exited: boolean;
  exitCode: number | null;
  /** True when data is the attach snapshot's history. */
  snapshot?: boolean;
  /** Parser state at the end of the snapshot history (skip the next
   * output chunk's continuation with it). */
  historySequenceState?: number;
  generation?: string;
  closed?: boolean;
  cleared?: boolean;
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

/** Pure: the (threadId, terminalId) a pane session key names. */
export function idsForKey(key: string): { threadId: string; terminalId: string } {
  if (key.startsWith("drawer:")) {
    const rest = key.slice("drawer:".length);
    const sep = rest.indexOf(":");
    const threadId = sep >= 0 ? rest.slice(0, sep) : rest;
    const terminalId = sep >= 0 ? rest.slice(sep + 1) : "";
    if (threadId) return { threadId, terminalId: terminalId || "term-1" };
  }
  return { threadId: key, terminalId: key };
}

export async function createTerminalSession(
  input: CreateTerminalInput,
): Promise<TerminalSessionInfo | null> {
  const ids = idsForKey(input.key);
  const result = await rpcCall("terminal.open", {
    threadId: ids.threadId,
    terminalId: input.key,
    cwd: input.cwd ?? homedir() ?? "/",
    cols: input.cols,
    rows: input.rows,
    ...(input.argv && input.argv.length ? { argv: input.argv } : {}),
  });
  if (!result.ok) return null;
  const snap =
    typeof result.value === "object" && result.value !== null
      ? (result.value as Record<string, unknown>)
      : null;
  return {
    id: typeof snap?.terminalId === "string" ? snap.terminalId : ids.terminalId,
    pid: typeof snap?.pid === "number" ? snap.pid : 0,
    key: input.key,
  };
}

export async function sendTerminalInput(key: string, data: string): Promise<boolean> {
  const ids = idsForKey(key);
  for (const chunk of chunkTerminalWrite(data)) {
    const result = await rpcCall("terminal.write", {
      threadId: ids.threadId,
      terminalId: key,
      data: chunk,
    });
    if (!result.ok) return false;
  }
  return true;
}

export async function resizeTerminal(
  key: string,
  cols: number,
  rows: number,
): Promise<boolean> {
  const ids = idsForKey(key);
  const result = await rpcCall("terminal.resize", {
    threadId: ids.threadId,
    terminalId: key,
    cols,
    rows,
  });
  return result.ok;
}

export async function killTerminal(key: string): Promise<boolean> {
  const ids = idsForKey(key);
  const result = await rpcCall("terminal.close", {
    threadId: ids.threadId,
    terminalId: key,
    deleteHistory: true,
  });
  return result.ok;
}

/** Pure: map one terminal attach event (contracts
 * TerminalAttachStreamEvent) to pane output. Activity events carry no
 * output and map to null. */
export function parseTerminalStreamEvent(value: unknown): TerminalOutput | null {
  if (!value || typeof value !== "object") return null;
  const ev = value as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const numOrNull = (v: unknown) => (typeof v === "number" ? v : null);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  switch (ev.type) {
    case "snapshot": {
      const snap =
        typeof ev.snapshot === "object" && ev.snapshot !== null
          ? (ev.snapshot as Record<string, unknown>)
          : {};
      return {
        seq: num(snap.sequence),
        data: str(snap.history),
        exited: false,
        exitCode: numOrNull(snap.exitCode),
        snapshot: true,
        historySequenceState:
          numOrNull(snap.historySequenceState) ?? undefined,
        generation:
          typeof snap.sessionGeneration === "string"
            ? snap.sessionGeneration
            : undefined,
      };
    }
    case "output":
      return { seq: num(ev.sequence), data: str(ev.data), exited: false, exitCode: null };
    case "exited":
      return { seq: num(ev.sequence), data: "", exited: true, exitCode: numOrNull(ev.exitCode) };
    case "closed":
      return { seq: num(ev.sequence), data: "", exited: false, exitCode: null, closed: true };
    case "cleared":
      return { seq: num(ev.sequence), data: "", exited: false, exitCode: null, cleared: true };
    case "error":
      return { seq: 0, data: str(ev.message), exited: false, exitCode: null };
    default:
      return null;
  }
}

export interface TerminalStreamHandle {
  close(): void;
}

const generationsByKey = new Map<string, string>();

/** Attaches to a session's event stream (terminal.attach); null when no
 * server is configured. Reattach passes the last cursor + generation so
 * the snapshot is incremental. */
export function openTerminalStream(
  key: string,
  after: number,
  onOutput: (output: TerminalOutput) => void,
  onDone?: () => void,
): TerminalStreamHandle | null {
  const ids = idsForKey(key);
  const generation = generationsByKey.get(key);
  return rpcStream(
    "terminal.attach",
    {
      threadId: ids.threadId,
      terminalId: key,
      supportsSnapshotSequenceState: true,
      maxHistoryBytes: 512 * 1024,
      afterSequence: after,
      ...(generation ? { sessionGeneration: generation } : {}),
    },
    (value) => {
      const out = parseTerminalStreamEvent(value);
      if (!out) return;
      if (out.generation) generationsByKey.set(key, out.generation);
      onOutput(out);
    },
    () => onDone?.(),
  );
}

// ---------------------------------------------------------------------------
// Terminal sequence state machine (contracts terminal.ts, ported): the
// parser states below mirror libghostty-vt states as merged there.
// ---------------------------------------------------------------------------

export const TERMINAL_SEQUENCE_GROUND = 0;
const SEQUENCE_ESCAPE = 1;
const SEQUENCE_ESCAPE_INTERMEDIATE = 2;
const SEQUENCE_CSI = 3;
const SEQUENCE_DCS = 4;
const SEQUENCE_SOS_PM_APC = 5;
const SEQUENCE_OSC = 6;

function nextTerminalSequenceState(
  state: number,
  unit: number,
  onC1?: (byte: number, remaining: number) => void,
): number {
  if (unit === 0x1b) return SEQUENCE_ESCAPE;
  if (state === TERMINAL_SEQUENCE_GROUND || unit === 0x18 || unit === 0x1a) {
    return TERMINAL_SEQUENCE_GROUND;
  }
  let mode = state & 7;
  if (unit < 0x80) {
    switch (mode) {
      case SEQUENCE_ESCAPE:
        if (unit < 0x20 || unit === 0x7f) return mode;
        if (unit < 0x30) return SEQUENCE_ESCAPE_INTERMEDIATE;
        if (unit === 0x5b) return SEQUENCE_CSI;
        if (unit === 0x5d) return SEQUENCE_OSC;
        if (unit === 0x50) return SEQUENCE_DCS;
        return unit === 0x58 || unit === 0x5e || unit === 0x5f
          ? SEQUENCE_SOS_PM_APC
          : TERMINAL_SEQUENCE_GROUND;
      case SEQUENCE_ESCAPE_INTERMEDIATE:
        return unit >= 0x30 && unit !== 0x7f ? TERMINAL_SEQUENCE_GROUND : mode;
      case SEQUENCE_CSI:
        return unit >= 0x40 && unit !== 0x7f ? TERMINAL_SEQUENCE_GROUND : mode;
      case SEQUENCE_OSC:
        return unit === 0x07 ? TERMINAL_SEQUENCE_GROUND : mode;
      default:
        return mode;
    }
  }
  if (mode === SEQUENCE_OSC) return mode;
  if (unit >= 0xd800 && unit <= 0xdbff) return mode | (unit << 3);
  let codePoint = unit;
  if (unit >= 0xdc00 && unit <= 0xdfff) {
    if (state < 8) return mode;
    codePoint = 0x10000 + (((state >> 3) - 0xd800) << 10) + (unit - 0xdc00);
  }
  for (let shift = codePoint > 0xffff ? 12 : codePoint > 0x7ff ? 6 : 0; shift >= 0; shift -= 6) {
    const byte = 0x80 | ((codePoint >> shift) & 0x3f);
    if (byte >= 0xa0) continue;
    if (byte === 0x9d) return SEQUENCE_OSC;
    if (byte === 0x90) mode = SEQUENCE_DCS;
    else if (byte === 0x9b) mode = SEQUENCE_CSI;
    else if (byte === 0x98 || byte >= 0x9e) mode = SEQUENCE_SOS_PM_APC;
    else {
      onC1?.(byte, shift / 6);
      return TERMINAL_SEQUENCE_GROUND;
    }
  }
  return mode;
}

/** The parser state after text.slice(start, end) entered in state. */
export function terminalSequenceStateAfter(
  state: number,
  text: string,
  start = 0,
  end = text.length,
): number {
  if (end <= start) return state;
  let from = start;
  let current = state;
  const escape = text.lastIndexOf("\u001b", end - 1);
  if (escape >= start) {
    current = SEQUENCE_ESCAPE;
    from = escape + 1;
  }
  for (let index = from; index < end && current !== TERMINAL_SEQUENCE_GROUND; index += 1) {
    current = nextTerminalSequenceState(current, text.charCodeAt(index));
  }
  return current;
}

function scanSnapshotContinuation(state: number, data: string, limit: number) {
  let control = "";
  let replacementCount = 0;
  let executed = "";
  let current = state;
  let end = 0;
  while (current !== TERMINAL_SEQUENCE_GROUND && end < limit) {
    const unit = data.charCodeAt(end);
    if ((current & 7) === SEQUENCE_CSI && unit < 0x10) executed += data[end];
    current = nextTerminalSequenceState(current, unit, (byte, remaining) => {
      if (byte === 0x84 || byte === 0x85 || byte === 0x88 || byte === 0x8d) {
        control = "\u001b" + String.fromCharCode(byte - 0x40);
      }
      replacementCount = remaining;
    });
    end += 1;
  }
  return { state: current, end, control: executed + control, replacementCount };
}

/** Skip the continuation of an omitted snapshot prefix, retaining any
 * new escape sequence (contracts skipTerminalSnapshotContinuation). */
export function skipTerminalSnapshotContinuation(
  state: number,
  data: string,
): { state: number; data: string } {
  if (data.length === 0) return { state, data };
  if (state === SEQUENCE_ESCAPE) {
    return data[0] === "\\"
      ? { state: TERMINAL_SEQUENCE_GROUND, data: data.slice(1) }
      : { state: TERMINAL_SEQUENCE_GROUND, data: "\u001b" + data };
  }
  const escape = data.indexOf("\u001b");
  const { state: next, end, control, replacementCount } = scanSnapshotContinuation(
    state,
    data,
    escape < 0 ? data.length : escape,
  );
  if (next === TERMINAL_SEQUENCE_GROUND || end === data.length) {
    return {
      state: next,
      data: control + "\ufffd".repeat(replacementCount) + data.slice(end),
    };
  }
  if (end + 1 === data.length) return { state: SEQUENCE_ESCAPE, data: control };
  return {
    state: TERMINAL_SEQUENCE_GROUND,
    data: control + data.slice(data[end + 1] === "\\" ? end + 2 : end),
  };
}

/** Longest data one terminal.write carries, in UTF-16 code units. */
export const TERMINAL_WRITE_MAX_LENGTH = 65_536;

/** Splits oversized writes so every chunk fits the contract. */
export function chunkTerminalWrite(data: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < data.length) {
    let end = Math.min(start + TERMINAL_WRITE_MAX_LENGTH, data.length);
    const last = data.charCodeAt(end - 1);
    if (end < data.length && last >= 0xd800 && last <= 0xdbff) {
      end -= 1;
    }
    chunks.push(data.slice(start, end));
    start = end;
  }
  return chunks;
}