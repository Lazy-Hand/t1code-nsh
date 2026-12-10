import { Storage } from "nsh";
import { restoreSessionIds, snapshotSessionIds, type ModelSelection, type PermissionMode } from "./agent";
import type { Thread } from "./data";

// Thread persistence (Milestone 4 of docs/PLAN.md) via NSH Storage.
// Missing or corrupted data falls back to the demo seed in App.tsx.

export const STORAGE_KEY = "t1code-nsh.threads.v1";

export interface PersistedState {
  threads: Thread[];
  selectedId: string;
  sessions: Record<string, string>;
}

function isThread(value: unknown): value is Thread {
  if (typeof value !== "object" || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === "string" &&
    typeof t.title === "string" &&
    typeof t.projectId === "string" &&
    Array.isArray(t.messages) &&
    t.messages.every(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        typeof (m as Record<string, unknown>).text === "string",
    )
  );
}

export function parsePersisted(raw: string | null): PersistedState | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!Array.isArray(data.threads) || !data.threads.every(isThread)) {
      return null;
    }
    const threads = data.threads as Thread[];
    if (!threads.length) return null;
    const selectedId =
      typeof data.selectedId === "string" &&
      threads.some((t) => t.id === data.selectedId)
        ? data.selectedId
        : threads[0].id;
    const sessions: Record<string, string> = {};
    if (typeof data.sessions === "object" && data.sessions !== null) {
      for (const [k, v] of Object.entries(data.sessions)) {
        if (typeof v === "string") sessions[k] = v;
      }
    }
    return { threads, selectedId, sessions };
  } catch {
    return null;
  }
}

export async function loadPersisted(): Promise<PersistedState | null> {
  try {
    return parsePersisted(await Storage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export async function savePersisted(state: PersistedState): Promise<void> {
  try {
    await Storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // quota/blocked storage: persistence is best-effort, UI keeps working
  }
}

export function currentPersisted(
  threads: Thread[],
  selectedId: string,
): PersistedState {
  return { threads, selectedId, sessions: snapshotSessionIds() };
}

export function applyPersistedSessions(state: PersistedState): void {
  restoreSessionIds(state.sessions);
}


export interface ModelPrefs {
  models: Record<string, ModelSelection>;
  modes: Record<string, PermissionMode>;
  favorites: string[];
}

export const DEFAULT_MODEL_PREFS: ModelPrefs = {
  models: {},
  modes: {},
  favorites: [],
};

export const MODEL_PREFS_KEY = "t1code-nsh.modelprefs.v1";

function isModelSelection(v: unknown): v is ModelSelection {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r.providerID === "string" && typeof r.modelID === "string" && typeof r.label === "string";
}

export function parseModelPrefs(raw: string | null): ModelPrefs {
  if (!raw) return DEFAULT_MODEL_PREFS;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const models: Record<string, ModelSelection> = {};
    if (typeof data.models === "object" && data.models !== null) {
      for (const [k, v] of Object.entries(data.models)) {
        if (isModelSelection(v)) models[k] = v;
      }
    }
    const modes: Record<string, PermissionMode> = {};
    if (typeof data.modes === "object" && data.modes !== null) {
      for (const [k, v] of Object.entries(data.modes)) {
        if (v === "supervised" || v === "auto-edits" || v === "full") modes[k] = v;
      }
    }
    const favorites = Array.isArray(data.favorites)
      ? data.favorites.filter((x): x is string => typeof x === "string")
      : [];
    return { models, modes, favorites };
  } catch {
    return DEFAULT_MODEL_PREFS;
  }
}

export async function loadModelPrefs(): Promise<ModelPrefs> {
  try {
    return parseModelPrefs(await Storage.getItem(MODEL_PREFS_KEY));
  } catch {
    return DEFAULT_MODEL_PREFS;
  }
}

export async function saveModelPrefs(prefs: ModelPrefs): Promise<void> {
  try {
    await Storage.setItem(MODEL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // best-effort
  }
}

// General settings (notifications + sidebar grouping), mirroring
// the original contracts defaults: notificationMode "off",
// inAppNotificationsEnabled false, grouping "repository".
export type NotificationMode =
  | "off"
  | "notifications"
  | "sound"
  | "notifications-and-sound";
export type SidebarProjectGroupingMode =
  | "repository"
  | "repository_path"
  | "separate";

export type SendShortcut = "enter" | "mod-enter" | "mod-enter-multiline";

export type VoiceShortcutMode = "auto" | "hold" | "toggle";

export interface GeneralSettings {
  notificationMode: NotificationMode;
  inAppNotificationsEnabled: boolean;
  sidebarProjectGroupingMode: SidebarProjectGroupingMode;
  followUpBehavior: "queue" | "steer";
  sendShortcut: SendShortcut;
  composerRichTextEnabled: boolean;
  showSkillsInSlashMenu: boolean;
  diffLayout: "stacked" | "split";
  diffIgnoreWhitespace: boolean;
  diffFilesCollapsed: boolean;
  voiceShortcutMode: VoiceShortcutMode;
}

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  notificationMode: "off",
  inAppNotificationsEnabled: false,
  sidebarProjectGroupingMode: "repository",
  followUpBehavior: "steer",
  sendShortcut: "enter",
  composerRichTextEnabled: true,
  showSkillsInSlashMenu: true,
  diffLayout: "stacked",
  diffIgnoreWhitespace: true,
  diffFilesCollapsed: true,
  voiceShortcutMode: "auto",
};

export const GENERAL_STORAGE_KEY = "t1code-nsh.general.v1";

export function parseGeneralSettings(raw: string | null): GeneralSettings {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const mode = data?.notificationMode;
    const grouping = data?.sidebarProjectGroupingMode;
    return {
      notificationMode:
        mode === "notifications" ||
        mode === "sound" ||
        mode === "notifications-and-sound"
          ? mode
          : "off",
      inAppNotificationsEnabled: data?.inAppNotificationsEnabled === true,
      sidebarProjectGroupingMode:
        grouping === "repository_path" || grouping === "separate"
          ? grouping
          : "repository",
      followUpBehavior: data?.followUpBehavior === "queue" ? "queue" : "steer",
      sendShortcut:
        data?.sendShortcut === "mod-enter" ||
        data?.sendShortcut === "mod-enter-multiline"
          ? data.sendShortcut
          : "enter",
      composerRichTextEnabled: data?.composerRichTextEnabled !== false,
      showSkillsInSlashMenu: data?.showSkillsInSlashMenu !== false,
      diffLayout: data?.diffLayout === "split" ? "split" : "stacked",
      diffIgnoreWhitespace: data?.diffIgnoreWhitespace !== false,
      diffFilesCollapsed: data?.diffFilesCollapsed !== false,
      voiceShortcutMode:
        data?.voiceShortcutMode === "hold" ||
        data?.voiceShortcutMode === "toggle"
          ? data.voiceShortcutMode
          : "auto",
    };
  } catch {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
}

export async function loadGeneralSettings(): Promise<GeneralSettings> {
  try {
    return parseGeneralSettings(await Storage.getItem(GENERAL_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
}

export async function saveGeneralSettings(s: GeneralSettings): Promise<void> {
  try {
    await Storage.setItem(GENERAL_STORAGE_KEY, JSON.stringify(s));
  } catch {
    // best-effort
  }
}
