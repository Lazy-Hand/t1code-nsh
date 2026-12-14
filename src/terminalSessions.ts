// Threads with terminal sessions, for the sidebar's terminals indicator.
//
// The original reads the server's known terminal sessions (state/
// terminalSessions.ts: selectRunningSubprocessTerminalIds) and shows a
// terminal glyph in the row's trailing status while one runs. NSH's PTY
// broker keeps a session per drawer pane and those sessions survive pane
// unmounts and app restarts, so the app records which threads opened one
// and how many panes they had; the sidebar shows the glyph for those.
import { signal, Storage } from "nsh";

export const TERMINAL_THREADS_KEY = "t1code-nsh.terminal-threads.v1";

/** threadId -> number of terminal panes it has opened. */
export const terminalThreads = signal<Record<string, number>>({});

export function parseTerminalThreads(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "number" && value > 0) out[key] = Math.floor(value);
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadTerminalThreads(): Promise<void> {
  try {
    terminalThreads.set(parseTerminalThreads(await Storage.getItem(TERMINAL_THREADS_KEY)));
  } catch {}
}

export function noteTerminalThread(threadId: string, paneCount: number): void {
  const current = terminalThreads();
  const next = { ...current };
  if (paneCount > 0) next[threadId] = paneCount;
  else delete next[threadId];
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  terminalThreads.set(next);
  void Storage.setItem(TERMINAL_THREADS_KEY, JSON.stringify(next)).catch(() => {});
}
