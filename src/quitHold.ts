// Quit shortcut confirmation, ported from the original
// apps/desktop/src/window/QuitHold.ts constants and press rules:
// hold quits when the key is held 1200 ms (or on two quick presses),
// double press quits on two presses within 500 ms, direct quits at once.
//
// NSH's quitRequest carries no key state (no auto-repeat or key-up), so
// a held key arrives as repeated requests: the second request inside the
// window is treated as the hold (macOS repeats the quit key while held).

export const QUIT_HOLD_DURATION_MS = 1200;
export const QUIT_DOUBLE_PRESS_MS = 500;

export type QuitConfirmationMode = "direct" | "hold" | "double-click";

export interface QuitRequestDecision {
  action: "quit" | "ask";
  /** How long a single press waits for the second one. */
  windowMs: number;
}

/**
 * Decide what a quit request does. The previous request time is 0 when
 * none is pending; a second request inside the window quits.
 */
export function resolveQuitRequest(
  mode: QuitConfirmationMode,
  previousRequestAt: number,
  now: number,
): QuitRequestDecision {
  if (mode === "direct") return { action: "quit", windowMs: 0 };
  const windowMs = mode === "double-click" ? QUIT_DOUBLE_PRESS_MS : QUIT_HOLD_DURATION_MS;
  const withinWindow = previousRequestAt !== 0 && now - previousRequestAt <= windowMs;
  return { action: withinWindow ? "quit" : "ask", windowMs };
}
