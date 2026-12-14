/**
 * Foreground-process titles for terminal tabs, ported from the original
 * apps/server/src/terminal/Manager.ts terminalWireLabel +
 * packages/shared/src/terminalLabelsCopy.ts resolveTerminalSessionLabel:
 * the label is the running child command name while a subprocess owns the
 * pty, and the translated "Terminal N" default when the shell is idle.
 *
 * The PTY broker reports the name as RS-prefixed magic lines in the byte
 * stream (RESIZE/KILL already use RS in the other direction), so the pane
 * splits them out before writing to the emulator.
 */
export const TERMINAL_TITLE_MAGIC = "\u001eTITLE:";

export interface TerminalTitleSplit {
  /** Terminal output with the title lines removed. */
  data: string;
  /** Trailing partial magic sequence to prepend to the next chunk. */
  carry: string;
  /** Reported titles in order; an empty string means the shell is idle. */
  titles: string[];
}

/** Pure: split title magic lines out of a PTY output chunk. */
export function splitTerminalTitles(chunk: string, carry = ""): TerminalTitleSplit {
  let buf = carry + chunk;
  let data = "";
  const titles: string[] = [];
  for (;;) {
    const index = buf.indexOf(TERMINAL_TITLE_MAGIC);
    if (index < 0) {
      // Hold a possible partial magic prefix for the next chunk.
      let keep = 0;
      const max = Math.min(TERMINAL_TITLE_MAGIC.length - 1, buf.length);
      for (let k = max; k > 0; k--) {
        if (buf.endsWith(TERMINAL_TITLE_MAGIC.slice(0, k))) {
          keep = k;
          break;
        }
      }
      data += buf.slice(0, buf.length - keep);
      return { data, carry: buf.slice(buf.length - keep), titles };
    }
    data += buf.slice(0, index);
    const rest = buf.slice(index + TERMINAL_TITLE_MAGIC.length);
    const newline = rest.indexOf("\n");
    if (newline < 0) return { data, carry: buf.slice(index), titles };
    titles.push(rest.slice(0, newline).replace(/\r$/, "").trim());
    buf = rest.slice(newline + 1);
  }
}

/** Pure: tab label for a pane (original resolveTerminalSessionLabel). */
export function terminalTabLabel(title: string | undefined, baseLabel: string): string {
  const trimmed = (title ?? "").trim();
  return trimmed.length > 0 ? trimmed : baseLabel;
}
