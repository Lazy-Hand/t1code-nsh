/**
 * zsh marks a line that does not end with a newline with PROMPT_SP: an
 * inverse "%" and spaces the terminal is meant to erase with carriage
 * returns. NSH's terminal keeps the mark visible (the app shows a stray "%"
 * line there), so the app strips the sequence before writing.
 */
const PROMPT_EOL_MARK =
  "\u001b[1m\u001b[7m%\u001b[27m\u001b[1m\u001b[0m";

/** Pure: drop zsh's visible PROMPT_SP end-of-line marks and their erases. */
export function stripPromptEolMark(data: string): string {
  if (!data.includes(PROMPT_EOL_MARK)) return data;
  let out = "";
  let rest = data;
  for (;;) {
    const at = rest.indexOf(PROMPT_EOL_MARK);
    if (at < 0) {
      out += rest;
      return out;
    }
    out += rest.slice(0, at);
    let after = at + PROMPT_EOL_MARK.length;
    while (rest.charAt(after) === " ") after += 1;
    if (rest.startsWith("\r \r", after)) after += 3;
    rest = rest.slice(after);
  }
}
