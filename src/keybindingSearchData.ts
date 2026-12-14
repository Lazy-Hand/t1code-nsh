// Keybinding entries for the settings search index (original
// KEYBINDING_SEARCH_ITEMS: each command finds by its label and its
// default keys). Generated from the keybindings page table, so every
// listed command is one this app actually binds.
import type { SettingsSearchItem } from "./settingsSearch";

const KEYBINDING_ROWS: { label: string; keys: string[] }[] = [
  { label: "Sidebar: Toggle", keys: ["mod+b"] },
  { label: "Navigation: Back", keys: ["mod+["] },
  { label: "Navigation: Forward", keys: ["mod+]"] },
  { label: "Right Panel: Close", keys: ["mod+w"] },
  { label: "Command Palette: Toggle", keys: ["mod+k"] },
  { label: "File Picker: Toggle", keys: ["mod+p"] },
  { label: "Right Panel: Toggle", keys: ["mod+alt+b"] },
  { label: "Right Panel: New", keys: ["mod+t"] },
  { label: "Thread Panel: Toggle", keys: ["mod+shift+b"] },
  { label: "Editor: Open Favorite", keys: ["mod+o"] },
  { label: "Appearance: Cycle", keys: ["mod+alt+shift+a"] },
  { label: "Thread: Jump: %{range}", keys: ["mod+1", "mod+9"] },
  { label: "Chat: Find", keys: ["mod+f"] },
  { label: "Chat: New", keys: ["mod+n", "mod+shift+o"] },
  { label: "Thread: Previous", keys: ["mod+shift+["] },
  { label: "Thread: Next", keys: ["mod+shift+]"] },
  { label: "Thread: Settle", keys: ["mod+shift+s"] },
  { label: "Thread: Pin", keys: ["mod+shift+p"] },
  { label: "Thread: Undo", keys: ["mod+z"] },
  { label: "Model Picker: Jump: %{range}", keys: ["mod+1", "mod+9"] },
  { label: "Model Picker: Previous Provider", keys: ["mod+shift+arrowup"] },
  { label: "Model Picker: Next Provider", keys: ["mod+shift+arrowdown"] },
  { label: "Terminal: Toggle", keys: ["mod+j"] },
  { label: "Diff: Toggle", keys: ["mod+d"] },
  { label: "Preview: Toggle", keys: ["mod+shift+j"] },
  { label: "Usage: Toggle", keys: ["mod+u"] },
  { label: "Usage: Period: Past 24h", keys: ["mod+shift+1"] },
  { label: "Usage: Period: 7 days", keys: ["mod+shift+2"] },
  { label: "Usage: Period: 30 days", keys: ["mod+shift+3"] },
  { label: "Usage: Period: 90 days", keys: ["mod+shift+4"] },
];

export const KEYBINDING_SEARCH_ITEMS: SettingsSearchItem[] = KEYBINDING_ROWS.map(
  (row) => ({
    id: "keybinding-" + row.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    section: "keybindings",
    title: row.label,
    secondary: true,
    searchTerms: row.keys,
  }),
);
