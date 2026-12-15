// Remappable app shortcuts (original KeybindingsSettings + clientSettings
// keybindings): every command keeps its default keystroke and the user may
// record another one per device. The app binds from here, so a change takes
// effect at once.
import { signal, Storage } from "nsh";
import type { TranslationKey } from "./i18n";

export const KEYBINDINGS_STORAGE_KEY = "t1code-nsh.keybinding-overrides.v1";

export interface KeybindingCommand {
  id: string;
  label: TranslationKey;
  key: string;
}

export const KEYBINDING_COMMANDS: readonly KeybindingCommand[] = [
  { id: "sidebar.toggle", label: "Sidebar: Toggle", key: "mod+b" },
  { id: "terminal.toggle", label: "Terminal: Toggle", key: "mod+j" },
  { id: "diff.toggle", label: "Diff: Toggle", key: "mod+d" },
  { id: "preview.toggle", label: "Preview: Toggle", key: "mod+shift+j" },
  { id: "rightPanel.close", label: "Right Panel: Close", key: "mod+w" },
  { id: "navigation.back", label: "Navigation: Back", key: "mod+[" },
  { id: "navigation.forward", label: "Navigation: Forward", key: "mod+]" },
  { id: "filePicker.toggle", label: "File Picker: Toggle", key: "mod+p" },
  { id: "usage.toggle", label: "Usage: Toggle", key: "mod+u" },
  { id: "palette.toggle", label: "Command Palette: Toggle", key: "mod+k" },
  { id: "threadPanel.toggle", label: "Thread Panel: Toggle", key: "mod+shift+b" },
  { id: "rightPanel.toggle", label: "Right Panel: Toggle", key: "mod+alt+b" },
  { id: "rightPanel.newTerminal", label: "Right Panel: New", key: "mod+t" },
  { id: "chat.new", label: "Chat: New", key: "mod+n" },
  { id: "chat.newLocal", label: "Chat: New Local", key: "mod+shift+n" },
  { id: "chat.newWithoutProject", label: "Chat: New Without Project", key: "mod+alt+n" },
  { id: "thread.previous", label: "Thread: Previous", key: "mod+shift+[" },
  { id: "thread.next", label: "Thread: Next", key: "mod+shift+]" },
  { id: "thread.settle", label: "Thread: Settle", key: "mod+shift+s" },
  { id: "thread.pin", label: "Thread: Pin", key: "mod+shift+p" },
  { id: "thread.undo", label: "Thread: Undo", key: "mod+z" },
  { id: "editor.openFavorite", label: "Editor: Open Favorite", key: "mod+o" },
  { id: "appearance.cycle", label: "Appearance: Cycle", key: "mod+alt+shift+a" },
];

/** command id -> recorded keystroke (only where it differs from the default). */
export const keybindingOverrides = signal<Record<string, string>>({});

export function parseKeybindingOverrides(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const known = new Set(KEYBINDING_COMMANDS.map((command) => command.id));
    const out: Record<string, string> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (known.has(id) && typeof value === "string" && value.trim()) {
        out[id] = value.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadKeybindingOverrides(): Promise<void> {
  try {
    keybindingOverrides.set(
      parseKeybindingOverrides(await Storage.getItem(KEYBINDINGS_STORAGE_KEY)),
    );
  } catch {}
}

export function saveKeybindingOverrides(next: Record<string, string>): void {
  keybindingOverrides.set(next);
  void Storage.setItem(KEYBINDINGS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}

export function keybindingKey(id: string): string {
  const command = KEYBINDING_COMMANDS.find((entry) => entry.id === id);
  return keybindingOverrides()[id] ?? command?.key ?? "";
}

/** The command recorded on this keystroke, if any (the app does not bind a
 * key twice; a recording replaces the other command's binding). */
export function commandForKey(key: string, exceptId?: string): string | null {
  for (const command of KEYBINDING_COMMANDS) {
    if (command.id === exceptId) continue;
    if (keybindingKey(command.id) === key) return command.id;
  }
  return null;
}

/** A KeyEvent's keystroke, as nsh/keymap spells it; null for a modifier alone. */
export function keystrokeFromEvent(event: {
  key: string;
  modifiers: { control: boolean; alt: boolean; shift: boolean; platform: boolean };
}): string | null {
  const raw = event.key;
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (["shift", "control", "alt", "meta", "capslock", "fn"].includes(lower)) return null;
  const named: Record<string, string> = {
    " ": "space",
    "+": "plus",
    "=": "plus",
    "-": "minus",
    arrowup: "up",
    arrowdown: "down",
    arrowleft: "left",
    arrowright: "right",
    escape: "escape",
    esc: "escape",
    enter: "enter",
    return: "enter",
    tab: "tab",
    backspace: "backspace",
    delete: "delete",
    home: "home",
    end: "end",
    pageup: "pageup",
    pagedown: "pagedown",
  };
  const key = named[lower] ?? (raw.length === 1 ? lower : lower);
  const parts: string[] = [];
  if (event.modifiers.platform || event.modifiers.control) parts.push("mod");
  if (event.modifiers.alt) parts.push("alt");
  if (event.modifiers.shift) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

/** Keystrokes the platform keeps: recording them would throw in keymap.bind. */
export function isReservedKeystroke(key: string): boolean {
  const normalized = key.toLowerCase().replace(/\s+/g, "");
  return [
    "mod+q",
    "mod+h",
    "mod+m",
    "ctrl+mod+f",
    "ctrl+q",
    "alt+f4",
    "f11",
  ].includes(normalized);
}
