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
  // Strip attachment dataUrls: they can be megabytes each; persisted
  // threads keep name/mime/size and render file rows instead of
  // image thumbnails after a reload.
  const stripped = threads.map((t) => ({
    ...t,
    messages: t.messages.map((m) =>
      m.attachments?.length
        ? {
            ...m,
            attachments: m.attachments.map((a) => ({
              name: a.name,
              mime: a.mime,
              size: a.size,
            })),
          }
        : m,
    ),
  }));
  return { threads: stripped, selectedId, sessions: snapshotSessionIds() };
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

// Projects / Worktrees / Source control settings. Sources: original
// ProjectDefaultsSettings.tsx (New threads + Repositories sections),
// WorktreesSettings.tsx + StorageSettings.tsx cleanup rows,
// SourceControlSettings.tsx + SourceControlWritingSettings.tsx, and
// contracts settings.ts defaults (worktreeKeepWhen, branch naming,
// writing style...). NSH is single-device, so the original's scoped
// (machine/project/checkout) settings collapse to one local store;
// per-project values key by NSH project id.

export type WorktreeSubmodulesMode = "recursive" | "top-level" | "none";
export type WorktreeKeepWhen =
  | "any-local-files"
  | "uncommitted-changes"
  | "tracked-changes";

export interface WorktreeCleanupRules {
  keepWhen: WorktreeKeepWhen;
  afterDays: number | null;
  settledAfterDays: number | null;
  onMerge: boolean;
  onDelete: boolean;
  unchanged: boolean;
}

export const DEFAULT_WORKTREE_CLEANUP_RULES: WorktreeCleanupRules = {
  keepWhen: "uncommitted-changes",
  afterDays: null,
  settledAfterDays: null,
  onMerge: false,
  onDelete: false,
  unchanged: false,
};

export type BranchNamingMode = "static" | "semantic" | "custom";

export interface WorktreeSettings {
  worktreesDirectory: string;
  startFromOrigin: boolean;
  submodules: WorktreeSubmodulesMode | null;
  branchNamingMode: BranchNamingMode;
  branchNamePrefix: string;
  branchNameInstructions: string;
  cleanup: WorktreeCleanupRules;
}

export const DEFAULT_WORKTREE_SETTINGS: WorktreeSettings = {
  worktreesDirectory: "",
  startFromOrigin: true,
  submodules: null,
  branchNamingMode: "static",
  branchNamePrefix: "t3",
  branchNameInstructions: "",
  cleanup: { ...DEFAULT_WORKTREE_CLEANUP_RULES },
};

export interface ProjectAction {
  id: string;
  name: string;
  command: string;
}

export interface ProjectDefaults {
  model: ModelSelection | null;
  permissionMode: PermissionMode | null;
  envMode: "local" | "worktree" | null;
  autoPull: boolean;
  removeAgentCredits: boolean;
  prMergeMethod: "merge" | "squash" | "rebase" | null;
  worktreeSubmodules: WorktreeSubmodulesMode | null;
  worktreeCleanupMode: "inherit" | "off" | "custom";
  worktreeCleanupRules: WorktreeCleanupRules;
  actions: ProjectAction[];
}

export function defaultProjectDefaults(): ProjectDefaults {
  return {
    model: null,
    permissionMode: null,
    envMode: null,
    autoPull: false,
    removeAgentCredits: false,
    prMergeMethod: null,
    worktreeSubmodules: null,
    worktreeCleanupMode: "inherit",
    worktreeCleanupRules: { ...DEFAULT_WORKTREE_CLEANUP_RULES },
    actions: [],
  };
}

export type ProjectSettingsMap = Record<string, ProjectDefaults>;

export type SourceControlWritingStyleMode =
  | "repo_conventions"
  | "conventional_commits"
  | "custom";

export interface SourceControlSettings {
  offeredProviders: Record<string, boolean>;
  writingStyleMode: SourceControlWritingStyleMode;
  writingStyleCustom: string;
  followChangeRequestTemplates: boolean;
  reviewGuidesEnabled: boolean;
  reviewGuideModel: ModelSelection | null;
  reviewGuideInstructions: string;
  writerModel: ModelSelection | null;
}

export const DEFAULT_SOURCE_CONTROL_SETTINGS: SourceControlSettings = {
  offeredProviders: {},
  writingStyleMode: "repo_conventions",
  writingStyleCustom: "",
  followChangeRequestTemplates: true,
  reviewGuidesEnabled: false,
  reviewGuideModel: null,
  reviewGuideInstructions: "",
  writerModel: null,
};

/** Source-control provider kinds (packages/source-control-* definitions). */
export const SOURCE_CONTROL_PROVIDERS: { kind: string; label: string; bin?: string }[] = [
  { kind: "github", label: "GitHub", bin: "gh" },
  { kind: "gitlab", label: "GitLab", bin: "glab" },
  { kind: "bitbucket", label: "Bitbucket" },
  { kind: "azure-devops", label: "Azure DevOps" },
  { kind: "forgejo", label: "Forgejo" },
  { kind: "gitcafe", label: "Gitcafé" },
  { kind: "tanstack-source", label: "TanStack Source" },
];

/** Unset hosts are off except the default provider (contracts settings.ts). */
export function isSourceControlProviderOffered(
  offered: Record<string, boolean>,
  kind: string,
): boolean {
  return offered[kind] ?? kind === "github";
}

export const PROJECT_SETTINGS_KEY = "t1code-nsh.project-settings.v1";
export const WORKTREE_SETTINGS_KEY = "t1code-nsh.worktree-settings.v1";
export const SOURCE_CONTROL_SETTINGS_KEY = "t1code-nsh.source-control.v1";

function parseCleanupRules(v: unknown): WorktreeCleanupRules {
  const r = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const days = (x: unknown, min: number): number | null =>
    typeof x === "number" && Number.isFinite(x) && x >= min ? Math.floor(x) : null;
  return {
    keepWhen:
      r.keepWhen === "any-local-files" || r.keepWhen === "tracked-changes"
        ? r.keepWhen
        : "uncommitted-changes",
    afterDays: days(r.afterDays, 1),
    settledAfterDays: days(r.settledAfterDays, 0),
    onMerge: r.onMerge === true,
    onDelete: r.onDelete === true,
    unchanged: r.unchanged === true,
  };
}

function parseSubmodules(v: unknown): WorktreeSubmodulesMode | null {
  return v === "recursive" || v === "top-level" || v === "none" ? v : null;
}

function parseProjectDefaults(v: unknown): ProjectDefaults {
  const r = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const actions: ProjectAction[] = Array.isArray(r.actions)
    ? r.actions
        .map((a) => {
          const rec = (typeof a === "object" && a !== null ? a : {}) as Record<string, unknown>;
          return typeof rec.id === "string" && rec.id
            ? {
                id: rec.id,
                name: typeof rec.name === "string" ? rec.name : "",
                command: typeof rec.command === "string" ? rec.command : "",
              }
            : null;
        })
        .filter((x): x is ProjectAction => x !== null)
    : [];
  return {
    model: isModelSelection(r.model) ? r.model : null,
    permissionMode:
      r.permissionMode === "supervised" ||
      r.permissionMode === "auto-edits" ||
      r.permissionMode === "full"
        ? r.permissionMode
        : null,
    envMode: r.envMode === "worktree" || r.envMode === "local" ? r.envMode : null,
    autoPull: r.autoPull === true,
    removeAgentCredits: r.removeAgentCredits === true,
    prMergeMethod:
      r.prMergeMethod === "merge" || r.prMergeMethod === "squash" || r.prMergeMethod === "rebase"
        ? r.prMergeMethod
        : null,
    worktreeSubmodules: parseSubmodules(r.worktreeSubmodules),
    worktreeCleanupMode:
      r.worktreeCleanupMode === "off" || r.worktreeCleanupMode === "custom"
        ? r.worktreeCleanupMode
        : "inherit",
    worktreeCleanupRules: parseCleanupRules(r.worktreeCleanupRules),
    actions,
  };
}

export function parseProjectSettings(raw: string | null): ProjectSettingsMap {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const out: ProjectSettingsMap = {};
    for (const [k, v] of Object.entries(data ?? {})) {
      out[k] = parseProjectDefaults(v);
    }
    return out;
  } catch {
    return {};
  }
}

export function parseWorktreeSettings(raw: string | null): WorktreeSettings {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_WORKTREE_SETTINGS };
    return {
      worktreesDirectory: typeof r.worktreesDirectory === "string" ? r.worktreesDirectory : "",
      startFromOrigin: r.startFromOrigin !== false,
      submodules: parseSubmodules(r.submodules),
      branchNamingMode:
        r.branchNamingMode === "semantic" || r.branchNamingMode === "custom"
          ? r.branchNamingMode
          : "static",
      branchNamePrefix: typeof r.branchNamePrefix === "string" ? r.branchNamePrefix : "t3",
      branchNameInstructions:
        typeof r.branchNameInstructions === "string" ? r.branchNameInstructions : "",
      cleanup: parseCleanupRules(r.cleanup),
    };
  } catch {
    return { ...DEFAULT_WORKTREE_SETTINGS };
  }
}

export function parseSourceControlSettings(raw: string | null): SourceControlSettings {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_SOURCE_CONTROL_SETTINGS };
    const offered: Record<string, boolean> = {};
    const rawOffered = (typeof r.offeredProviders === "object" && r.offeredProviders !== null
      ? r.offeredProviders
      : {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(rawOffered)) {
      if (typeof v === "boolean") offered[k] = v;
    }
    return {
      offeredProviders: offered,
      writingStyleMode:
        r.writingStyleMode === "conventional_commits" || r.writingStyleMode === "custom"
          ? r.writingStyleMode
          : "repo_conventions",
      writingStyleCustom:
        typeof r.writingStyleCustom === "string" ? r.writingStyleCustom : "",
      followChangeRequestTemplates: r.followChangeRequestTemplates !== false,
      reviewGuidesEnabled: r.reviewGuidesEnabled === true,
      reviewGuideModel: isModelSelection(r.reviewGuideModel) ? r.reviewGuideModel : null,
      reviewGuideInstructions:
        typeof r.reviewGuideInstructions === "string" ? r.reviewGuideInstructions : "",
      writerModel: isModelSelection(r.writerModel) ? r.writerModel : null,
    };
  } catch {
    return { ...DEFAULT_SOURCE_CONTROL_SETTINGS };
  }
}

export async function loadProjectSettings(): Promise<ProjectSettingsMap> {
  try {
    return parseProjectSettings(await Storage.getItem(PROJECT_SETTINGS_KEY));
  } catch {
    return {};
  }
}

export async function saveProjectSettings(s: ProjectSettingsMap): Promise<void> {
  try {
    await Storage.setItem(PROJECT_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export async function loadWorktreeSettings(): Promise<WorktreeSettings> {
  try {
    return parseWorktreeSettings(await Storage.getItem(WORKTREE_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_WORKTREE_SETTINGS };
  }
}

export async function saveWorktreeSettings(s: WorktreeSettings): Promise<void> {
  try {
    await Storage.setItem(WORKTREE_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export async function loadSourceControlSettings(): Promise<SourceControlSettings> {
  try {
    return parseSourceControlSettings(await Storage.getItem(SOURCE_CONTROL_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_SOURCE_CONTROL_SETTINGS };
  }
}

export async function saveSourceControlSettings(s: SourceControlSettings): Promise<void> {
  try {
    await Storage.setItem(SOURCE_CONTROL_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

// Threads page settings (original ThreadsSettingsPanel sections:
// New projects, ProjectDefaultsSettings category "general" global
// defaults, Usage limits, Auto-settle, Text generation + title
// instructions, Updates, Background activity; contracts defaults).
export type SnoozePresetSetting =
  | { kind: "after"; minutes: number }
  | { kind: "at"; day: string; time: string };

export const DEFAULT_SNOOZE_PRESETS: SnoozePresetSetting[] = [
  { kind: "after", minutes: 60 },
  { kind: "after", minutes: 180 },
  { kind: "at", day: "today", time: "18:00" },
  { kind: "at", day: "tomorrow", time: "09:00" },
  { kind: "at", day: "monday", time: "09:00" },
];

export interface ThreadDefaults {
  snoozePresets: SnoozePresetSetting[];
  model: ModelSelection | null;
  fallbackModel: ModelSelection | null;
  permissionMode: PermissionMode | null;
  envMode: "local" | "worktree";
  addProjectBaseDirectory: string;
  ghqCloneLayout: boolean;
  autoResumeLimitedThreads: boolean;
  snoozeLimitedThreads: boolean;
  sidebarAutoSettleOnMerge: boolean;
  sidebarAutoSettleAfterDays: number | null;
  sidebarAutoSettleKeepPullRequests: boolean;
  textGenerationModel: ModelSelection | null;
  titleInstructions: string;
  responseStreamingMode: "turn" | "paragraph";
  checkProviderUpdates: boolean;
  continueAfterRestarts: boolean;
  keepAwake: boolean;
}

export const DEFAULT_THREAD_DEFAULTS: ThreadDefaults = {
  snoozePresets: DEFAULT_SNOOZE_PRESETS.map((p) => ({ ...p })),
  model: null,
  fallbackModel: null,
  permissionMode: null,
  envMode: "local",
  addProjectBaseDirectory: "",
  ghqCloneLayout: false,
  autoResumeLimitedThreads: false,
  snoozeLimitedThreads: false,
  sidebarAutoSettleOnMerge: true,
  sidebarAutoSettleAfterDays: 7,
  sidebarAutoSettleKeepPullRequests: false,
  textGenerationModel: null,
  titleInstructions: "",
  responseStreamingMode: "paragraph",
  checkProviderUpdates: true,
  continueAfterRestarts: true,
  keepAwake: true,
};

export const THREAD_DEFAULTS_KEY = "t1code-nsh.thread-defaults.v1";

const SNOOZE_DAYS = new Set([
  "today",
  "tomorrow",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

export function parseSnoozePresets(v: unknown): SnoozePresetSetting[] {
  if (!Array.isArray(v)) return DEFAULT_SNOOZE_PRESETS.map((p) => ({ ...p }));
  const out: SnoozePresetSetting[] = [];
  for (const raw of v) {
    const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    if (r.kind === "after") {
      const minutes = typeof r.minutes === "number" ? Math.floor(r.minutes) : NaN;
      if (Number.isFinite(minutes) && minutes >= 1 && minutes <= 43200) {
        out.push({ kind: "after", minutes });
      }
    } else if (
      r.kind === "at" &&
      typeof r.day === "string" &&
      SNOOZE_DAYS.has(r.day) &&
      typeof r.time === "string" &&
      /^([01]?\d|2[0-3]):([0-5]\d)$/.test(r.time)
    ) {
      out.push({ kind: "at", day: r.day, time: r.time });
    }
    if (out.length >= 8) break;
  }
  return out.length ? out : DEFAULT_SNOOZE_PRESETS.map((p) => ({ ...p }));
}

export function parseThreadDefaults(raw: string | null): ThreadDefaults {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_THREAD_DEFAULTS };
    const days = (x: unknown): number | null =>
      typeof x === "number" && Number.isFinite(x) && x >= 1 ? Math.floor(x) : null;
    return {
      snoozePresets: parseSnoozePresets(r.snoozePresets),
      model: isModelSelection(r.model) ? r.model : null,
      fallbackModel: isModelSelection(r.fallbackModel) ? r.fallbackModel : null,
      permissionMode:
        r.permissionMode === "supervised" ||
        r.permissionMode === "auto-edits" ||
        r.permissionMode === "full"
          ? r.permissionMode
          : null,
      envMode: r.envMode === "worktree" ? "worktree" : "local",
      addProjectBaseDirectory:
        typeof r.addProjectBaseDirectory === "string" ? r.addProjectBaseDirectory : "",
      ghqCloneLayout: r.ghqCloneLayout === true,
      autoResumeLimitedThreads: r.autoResumeLimitedThreads === true,
      snoozeLimitedThreads: r.snoozeLimitedThreads === true,
      sidebarAutoSettleOnMerge: r.sidebarAutoSettleOnMerge !== false,
      sidebarAutoSettleAfterDays:
        r.sidebarAutoSettleAfterDays === null
          ? null
          : (days(r.sidebarAutoSettleAfterDays) ?? 7),
      sidebarAutoSettleKeepPullRequests: r.sidebarAutoSettleKeepPullRequests === true,
      textGenerationModel: isModelSelection(r.textGenerationModel)
        ? r.textGenerationModel
        : null,
      titleInstructions: typeof r.titleInstructions === "string" ? r.titleInstructions : "",
      responseStreamingMode: r.responseStreamingMode === "turn" ? "turn" : "paragraph",
      checkProviderUpdates: r.checkProviderUpdates !== false,
      continueAfterRestarts: r.continueAfterRestarts !== false,
      keepAwake: r.keepAwake !== false,
    };
  } catch {
    return { ...DEFAULT_THREAD_DEFAULTS };
  }
}

export async function loadThreadDefaults(): Promise<ThreadDefaults> {
  try {
    return parseThreadDefaults(await Storage.getItem(THREAD_DEFAULTS_KEY));
  } catch {
    return { ...DEFAULT_THREAD_DEFAULTS };
  }
}

export async function saveThreadDefaults(s: ThreadDefaults): Promise<void> {
  try {
    await Storage.setItem(THREAD_DEFAULTS_KEY, JSON.stringify(s));
  } catch {}
}
// Scheduled tasks (original contracts scheduledTask.ts + server
// ScheduledTaskService/Schedule.ts semantics). NSH is single-device:
// tasks fire only while the app is open (no server scheduler, no
// webhooks); missed slots are skipped like the original.

export type ScheduledTaskSchedule =
  | { type: "interval"; everyMs: number }
  | { type: "fixed_time"; timeOfDay: string; weekdays?: number[] }
  | { type: "once"; runAt: string };

export type ScheduledTaskThreadMode = "new_thread" | "continue" | "fresh_session";

export interface ScheduledTask {
  id: string;
  title: string;
  prompt: string;
  enabled: boolean;
  schedule: ScheduledTaskSchedule;
  projectId: string;
  threadId: string | null;
  threadMode: ScheduledTaskThreadMode;
  envMode: "local" | "worktree";
  model: ModelSelection | null;
  permissionMode: PermissionMode | null;
  createdAt: number;
  updatedAt: number;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastRunStatus: "never" | "running" | "succeeded" | "failed";
  lastRunError: string | null;
  runCount: number;
}

export interface ScheduledTaskRun {
  id: string;
  taskId: string;
  threadId: string | null;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "succeeded" | "failed";
  error?: string;
}

export interface ScheduledTasksState {
  tasks: ScheduledTask[];
  runs: ScheduledTaskRun[];
}

export const SCHEDULED_TASKS_KEY = "t1code-nsh.scheduled-tasks.v1";

function parseSchedule(v: unknown): ScheduledTaskSchedule | null {
  const r = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  if (r.type === "interval") {
    const everyMs = typeof r.everyMs === "number" && r.everyMs > 0 ? Math.floor(r.everyMs) : NaN;
    return Number.isFinite(everyMs) ? { type: "interval", everyMs } : null;
  }
  if (r.type === "fixed_time") {
    if (typeof r.timeOfDay !== "string" || !/^([01]?\d|2[0-3]):([0-5]\d)$/.test(r.timeOfDay)) {
      return null;
    }
    const weekdays = Array.isArray(r.weekdays)
      ? r.weekdays.filter(
          (d): d is number => typeof d === "number" && d >= 0 && d <= 6,
        )
      : undefined;
    return {
      type: "fixed_time",
      timeOfDay: r.timeOfDay,
      ...(weekdays?.length ? { weekdays } : {}),
    };
  }
  if (r.type === "once" && typeof r.runAt === "string" && !Number.isNaN(Date.parse(r.runAt))) {
    return { type: "once", runAt: r.runAt };
  }
  return null;
}

export function parseScheduledTasks(raw: string | null): ScheduledTasksState {
  const empty: ScheduledTasksState = { tasks: [], runs: [] };
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!data) return empty;
    const tasks: ScheduledTask[] = [];
    for (const rawTask of Array.isArray(data.tasks) ? data.tasks : []) {
      const r = (typeof rawTask === "object" && rawTask !== null ? rawTask : {}) as Record<
        string,
        unknown
      >;
      const schedule = parseSchedule(r.schedule);
      if (!schedule || typeof r.id !== "string" || !r.id) continue;
      if (typeof r.title !== "string" || !r.title.trim()) continue;
      if (typeof r.prompt !== "string" || !r.prompt.trim()) continue;
      if (typeof r.projectId !== "string" || !r.projectId) continue;
      tasks.push({
        id: r.id,
        title: r.title,
        prompt: r.prompt,
        enabled: r.enabled !== false,
        schedule,
        projectId: r.projectId,
        threadId: typeof r.threadId === "string" ? r.threadId : null,
        threadMode:
          r.threadMode === "continue" || r.threadMode === "fresh_session"
            ? r.threadMode
            : "new_thread",
        envMode: r.envMode === "worktree" ? "worktree" : "local",
        model: isModelSelection(r.model) ? r.model : null,
        permissionMode:
          r.permissionMode === "supervised" ||
          r.permissionMode === "auto-edits" ||
          r.permissionMode === "full"
            ? r.permissionMode
            : null,
        createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
        updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : Date.now(),
        nextRunAt: typeof r.nextRunAt === "number" ? r.nextRunAt : null,
        lastRunAt: typeof r.lastRunAt === "number" ? r.lastRunAt : null,
        lastRunStatus:
          r.lastRunStatus === "running" ||
          r.lastRunStatus === "succeeded" ||
          r.lastRunStatus === "failed"
            ? r.lastRunStatus
            : "never",
        lastRunError: typeof r.lastRunError === "string" ? r.lastRunError : null,
        runCount: typeof r.runCount === "number" && r.runCount >= 0 ? Math.floor(r.runCount) : 0,
      });
    }
    const runs: ScheduledTaskRun[] = [];
    for (const rawRun of Array.isArray(data.runs) ? data.runs : []) {
      const r = (typeof rawRun === "object" && rawRun !== null ? rawRun : {}) as Record<
        string,
        unknown
      >;
      if (typeof r.id !== "string" || typeof r.taskId !== "string") continue;
      runs.push({
        id: r.id,
        taskId: r.taskId,
        threadId: typeof r.threadId === "string" ? r.threadId : null,
        startedAt: typeof r.startedAt === "number" ? r.startedAt : 0,
        finishedAt: typeof r.finishedAt === "number" ? r.finishedAt : null,
        status:
          r.status === "succeeded" || r.status === "failed" ? r.status : "running",
        ...(typeof r.error === "string" ? { error: r.error } : {}),
      });
    }
    // Runs left "running" by a previous app session are dead: fail them.
    for (const run of runs) {
      if (run.status === "running") {
        run.status = "failed";
        run.finishedAt = run.startedAt;
        run.error = "App closed while the run was in progress.";
      }
    }
    for (const task of tasks) {
      if (task.lastRunStatus === "running") task.lastRunStatus = "failed";
    }
    return { tasks, runs: runs.slice(-200) };
  } catch {
    return empty;
  }
}

export async function loadScheduledTasks(): Promise<ScheduledTasksState> {
  try {
    return parseScheduledTasks(await Storage.getItem(SCHEDULED_TASKS_KEY));
  } catch {
    return { tasks: [], runs: [] };
  }
}

export async function saveScheduledTasks(s: ScheduledTasksState): Promise<void> {
  try {
    await Storage.setItem(SCHEDULED_TASKS_KEY, JSON.stringify(s));
  } catch {}
}
// Labs / Snap-shot / Browser settings (original LabsSettingsPanel,
// SnapShotSettings, contracts browser* fields). Defaults from
// contracts settings.ts unified defaults.

export interface LabsSettings {
  threadGroupsEnabled: boolean;
  fastWorktreeCheckout: boolean;
  agentFeedbackMode: "off" | "on-request" | "auto";
  workflowSkippedRunsKept: number;
  promptSuggestionsEnabled: boolean;
  mcpGatewayEnabled: boolean;
}

export const DEFAULT_LABS_SETTINGS: LabsSettings = {
  // Deviation: original default is false (opt-in per machine); NSH
  // shipped groups visible last round, so the gate defaults on here.
  threadGroupsEnabled: true,
  fastWorktreeCheckout: false,
  agentFeedbackMode: "off",
  workflowSkippedRunsKept: 500,
  promptSuggestionsEnabled: false,
  mcpGatewayEnabled: false,
};

export const LABS_SETTINGS_KEY = "t1code-nsh.labs.v1";

export function parseLabsSettings(raw: string | null): LabsSettings {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_LABS_SETTINGS };
    return {
      threadGroupsEnabled: r.threadGroupsEnabled !== false,
      fastWorktreeCheckout: r.fastWorktreeCheckout === true,
      agentFeedbackMode:
        r.agentFeedbackMode === "on-request" || r.agentFeedbackMode === "auto"
          ? r.agentFeedbackMode
          : "off",
      workflowSkippedRunsKept:
        typeof r.workflowSkippedRunsKept === "number" &&
        Number.isFinite(r.workflowSkippedRunsKept) &&
        r.workflowSkippedRunsKept >= 0
          ? Math.min(Math.floor(r.workflowSkippedRunsKept), 10000)
          : 500,
      promptSuggestionsEnabled: r.promptSuggestionsEnabled === true,
      mcpGatewayEnabled: r.mcpGatewayEnabled === true,
    };
  } catch {
    return { ...DEFAULT_LABS_SETTINGS };
  }
}

export async function loadLabsSettings(): Promise<LabsSettings> {
  try {
    return parseLabsSettings(await Storage.getItem(LABS_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_LABS_SETTINGS };
  }
}

export async function saveLabsSettings(s: LabsSettings): Promise<void> {
  try {
    await Storage.setItem(LABS_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export interface SnapShotSettings {
  enabled: boolean;
  includeAccessibility: boolean;
  shortcutKind: "both-shift-keys" | "modifier-pair";
  shortcutModifier: string;
  playSound: boolean;
  sound: "soft-pop" | "camera-shutter";
  flash: boolean;
  animations: boolean;
}

export const DEFAULT_SNAP_SHOT_SETTINGS: SnapShotSettings = {
  enabled: false,
  includeAccessibility: true,
  shortcutKind: "both-shift-keys",
  shortcutModifier: "shift",
  playSound: true,
  sound: "soft-pop",
  flash: true,
  animations: true,
};

export const SNAP_SHOT_SETTINGS_KEY = "t1code-nsh.snapshot.v1";

export function parseSnapShotSettings(raw: string | null): SnapShotSettings {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_SNAP_SHOT_SETTINGS };
    return {
      enabled: r.enabled === true,
      includeAccessibility: r.includeAccessibility !== false,
      shortcutKind: r.shortcutKind === "modifier-pair" ? "modifier-pair" : "both-shift-keys",
      shortcutModifier:
        typeof r.shortcutModifier === "string" && r.shortcutModifier
          ? r.shortcutModifier
          : "shift",
      playSound: r.playSound !== false,
      sound: r.sound === "camera-shutter" ? "camera-shutter" : "soft-pop",
      flash: r.flash !== false,
      animations: r.animations !== false,
    };
  } catch {
    return { ...DEFAULT_SNAP_SHOT_SETTINGS };
  }
}

export async function loadSnapShotSettings(): Promise<SnapShotSettings> {
  try {
    return parseSnapShotSettings(await Storage.getItem(SNAP_SHOT_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_SNAP_SHOT_SETTINGS };
  }
}

export async function saveSnapShotSettings(s: SnapShotSettings): Promise<void> {
  try {
    await Storage.setItem(SNAP_SHOT_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export type BrowserSearchEngine = "duckduckgo" | "google" | "bing" | "custom";

export interface BrowserSettings {
  homepage: string;
  restoreTabs: boolean;
  searchEngine: BrowserSearchEngine;
  customSearchUrl: string;
  defaultZoomFactor: number;
}

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  homepage: "",
  restoreTabs: true,
  searchEngine: "duckduckgo",
  customSearchUrl: "https://duckduckgo.com/?q=%s",
  defaultZoomFactor: 1,
};

export const BROWSER_SETTINGS_KEY = "t1code-nsh.browser-settings.v1";

/** Resolve the search URL template for bare-text address searches. */
export function browserSearchTemplate(s: BrowserSettings): string {
  switch (s.searchEngine) {
    case "google":
      return "https://www.google.com/search?q=%s";
    case "bing":
      return "https://www.bing.com/search?q=%s";
    case "custom":
      return s.customSearchUrl.includes("%s")
        ? s.customSearchUrl
        : "https://duckduckgo.com/?q=%s";
    default:
      return "https://duckduckgo.com/?q=%s";
  }
}

export function parseBrowserSettings(raw: string | null): BrowserSettings {
  try {
    const r = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!r) return { ...DEFAULT_BROWSER_SETTINGS };
    return {
      homepage: typeof r.homepage === "string" ? r.homepage : "",
      restoreTabs: r.restoreTabs !== false,
      searchEngine:
        r.searchEngine === "google" ||
        r.searchEngine === "bing" ||
        r.searchEngine === "custom"
          ? r.searchEngine
          : "duckduckgo",
      customSearchUrl:
        typeof r.customSearchUrl === "string" && r.customSearchUrl.includes("%s")
          ? r.customSearchUrl
          : DEFAULT_BROWSER_SETTINGS.customSearchUrl,
      defaultZoomFactor:
        typeof r.defaultZoomFactor === "number" &&
        Number.isFinite(r.defaultZoomFactor) &&
        r.defaultZoomFactor > 0
          ? r.defaultZoomFactor
          : 1,
    };
  } catch {
    return { ...DEFAULT_BROWSER_SETTINGS };
  }
}

export async function loadBrowserSettings(): Promise<BrowserSettings> {
  try {
    return parseBrowserSettings(await Storage.getItem(BROWSER_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_BROWSER_SETTINGS };
  }
}

export async function saveBrowserSettings(s: BrowserSettings): Promise<void> {
  try {
    await Storage.setItem(BROWSER_SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}
// Provider instances (Settings > Providers). The original stores a
// per-driver instance map server-side (contracts providerInstance.ts:
// driver, displayName, environment, enabled, usageAccess); NSH keeps the
// same shape in Storage. Only the OpenCode instance drives the serve;
// other kinds record detected CLIs for status/login surfaces.
// Driver kinds mirror the original's ProviderDriverKind slugs
// (packages/contracts/src/model.ts): codex, claudeAgent, cursor, grok,
// fx, kiro, muse, pi, acpRegistry, opencode, antigravity. NSH transports
// exist for opencode/pi (HTTP/RPC), claudeAgent (stream-json), codex
// (app-server) and the ACP family (fx, kiro, antigravity, acpRegistry,
// custom local-command). cursor/grok/muse kinds parse and register but
// have no NSH transport yet (deviation recorded in docs/PLAN.md).
// The legacy NSH slug "claude" migrates to "claudeAgent" on parse.
export type ProviderDriverKind =
  | "opencode"
  | "claudeAgent"
  | "codex"
  | "pi"
  | "antigravity"
  | "fx"
  | "kiro"
  | "acpRegistry"
  | "cursor"
  | "grok"
  | "muse"
  | "custom";

export interface ProviderEnvVar {
  name: string;
  value: string;
}

export interface ProviderInstance {
  id: string;
  driver: ProviderDriverKind;
  displayName: string;
  executable: string;
  enabled: boolean;
  usageAccess: "allowed" | "denied" | null;
  env: ProviderEnvVar[];
  accentColor?: string;
  launchArgs?: string;
  /** ACP Registry agent identifier (driver "acpRegistry"), e.g. "omp". */
  agentId?: string;
}

export const PROVIDER_INSTANCES_KEY = "t1code-nsh.provider-instances.v1";

// Default instances mirror the original's per-driver defaults
// (contracts settings.ts DEFAULT_DISABLED_PROVIDER_DRIVERS +
// DEFAULT_ENABLED_DEFAULT_INSTANCES). Deviation: NSH seeds the
// transport-capable drivers enabled so their CLIs surface in the model
// picker without a settings visit; users can disable any instance.
export const DEFAULT_PROVIDER_INSTANCES: ProviderInstance[] = [
  { id: "opencode", driver: "opencode", displayName: "OpenCode", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "claudeAgent", driver: "claudeAgent", displayName: "Claude", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "codex", driver: "codex", displayName: "Codex", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "pi", driver: "pi", displayName: "Pi", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "antigravity", driver: "antigravity", displayName: "Antigravity", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "fx", driver: "fx", displayName: "fx", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "kiro", driver: "kiro", displayName: "Kiro", executable: "", enabled: true, usageAccess: null, env: [] },
  { id: "omp", driver: "acpRegistry", displayName: "omp (ACP)", executable: "", enabled: true, usageAccess: null, env: [], agentId: "omp" },
];

const PROVIDER_DRIVERS: ProviderDriverKind[] = [
  "opencode",
  "claudeAgent",
  "codex",
  "pi",
  "antigravity",
  "fx",
  "kiro",
  "acpRegistry",
  "cursor",
  "grok",
  "muse",
  "custom",
];

function parseProviderInstance(value: unknown): ProviderInstance | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id) return null;
  const rawDriver = v.driver === "claude" ? "claudeAgent" : v.driver;
  const driver = PROVIDER_DRIVERS.includes(rawDriver as ProviderDriverKind)
    ? (rawDriver as ProviderDriverKind)
    : "custom";
  const env: ProviderEnvVar[] = [];
  if (Array.isArray(v.env)) {
    for (const e of v.env) {
      const r = e as Record<string, unknown>;
      if (typeof r?.name === "string" && r.name) {
        env.push({
          name: r.name,
          value: typeof r.value === "string" ? r.value : "",
        });
      }
    }
  }
  return {
    id: v.id,
    driver,
    displayName:
      typeof v.displayName === "string" && v.displayName
        ? v.displayName
        : v.id,
    executable: typeof v.executable === "string" ? v.executable : "",
    enabled: v.enabled !== false,
    usageAccess:
      v.usageAccess === "allowed" || v.usageAccess === "denied"
        ? v.usageAccess
        : null,
    ...(typeof v.accentColor === "string" && v.accentColor
      ? { accentColor: v.accentColor }
      : {}),
    ...(typeof v.launchArgs === "string" && v.launchArgs
      ? { launchArgs: v.launchArgs }
      : {}),
    ...(typeof v.agentId === "string" && v.agentId ? { agentId: v.agentId } : {}),
    env,
  };
}

export function parseProviderInstances(raw: string | null): ProviderInstance[] {
  try {
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    const list = Array.isArray(data)
      ? data
          .map(parseProviderInstance)
          .filter((x): x is ProviderInstance => x !== null)
      : [];
    // Stored instances win by id; default instances the stored list
    // predates (or never recorded) are appended at the end.
    const storedIds = new Set(list.map((i) => i.id));
    return [
      ...list,
      ...DEFAULT_PROVIDER_INSTANCES.filter((d) => !storedIds.has(d.id)),
    ];
  } catch {
    return [...DEFAULT_PROVIDER_INSTANCES];
  }
}

/** Slugify a label for instance-id derivation (client-runtime providerInstanceIds). */
function slugifyLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

export function deriveInstanceId(driver: string, label: string): string {
  const slug = slugifyLabel(label);
  return slug ? `${driver}_${slug}` : "";
}

export function deriveAvailableInstanceId(
  derive: (label: string) => string,
  label: string,
  existing: ReadonlySet<string>,
): string {
  const base = derive(label);
  if (!base || !existing.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const suffixText = `_${suffix}`;
    const candidate = `${base.slice(0, 64 - suffixText.length)}${suffixText}`;
    if (!existing.has(candidate)) return candidate;
  }
}

export type InstanceIdError = "required" | "too-long" | "pattern" | "exists";

export function validateInstanceId(
  id: string,
  existing: ReadonlySet<string>,
): InstanceIdError | null {
  if (id.length === 0) return "required";
  if (id.length > 64) return "too-long";
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id)) return "pattern";
  if (existing.has(id)) return "exists";
  return null;
}

/** Wizard step navigation (AddProviderInstanceDialog.logic resolveWizardNavigation, non-ACP). */
export function resolveWizardNavigation(
  currentStep: number,
  requestedStep: number,
  stepCount: number,
  hasIdentityError: boolean,
  identityStep = 1,
): { kind: "navigate"; step: number } | { kind: "blocked"; step: number } {
  const lastStep = Math.max(0, stepCount - 1);
  const targetStep = Math.max(0, Math.min(lastStep, requestedStep));
  const movesForwardPastIdentity =
    currentStep <= identityStep && targetStep > identityStep;
  if (movesForwardPastIdentity && hasIdentityError) {
    return { kind: "blocked", step: Math.min(identityStep, lastStep) };
  }
  return { kind: "navigate", step: targetStep };
}

export async function loadProviderInstances(): Promise<ProviderInstance[]> {
  try {
    return parseProviderInstances(
      await Storage.getItem(PROVIDER_INSTANCES_KEY),
    );
  } catch {
    return [...DEFAULT_PROVIDER_INSTANCES];
  }
}

export async function saveProviderInstances(
  list: ProviderInstance[],
): Promise<void> {
  try {
    await Storage.setItem(PROVIDER_INSTANCES_KEY, JSON.stringify(list));
  } catch {
    // best-effort
  }
}

// --- Bots (contracts bot.ts BotSummary/BotDetail, file-backed folders) ----

export type BotTemplateId = "general" | "architect" | "reviewer" | "researcher" | "ops";

export interface BotMemoryFile {
  relativePath: string;
  content: string;
}

export interface BotRecord {
  slug: string;
  title: string;
  purpose: string;
  template: BotTemplateId;
  workspaceRoot: string;
  homeThreadId: string | null;
  soul: string;
  memory: string;
  memoryFiles: BotMemoryFile[];
  model: ModelSelection | null;
  createdAt: number;
  updatedAt: number;
}

export const BOTS_KEY = "t1code-nsh.bots.v1";

const BOT_TEMPLATE_IDS = new Set(["general", "architect", "reviewer", "researcher", "ops"]);

/** Port of BotMemoryFilePath validation (contracts bot.ts). */
export function isValidBotMemoryFilePath(path: string): boolean {
  return (
    path.length >= 1 &&
    path.length <= 240 &&
    /^[^/\\\0].*\.md$/.test(path) &&
    !path.includes("..") &&
    !path.includes("//") &&
    !path.includes("\\")
  );
}

export function parseBots(raw: string | null): BotRecord[] {
  try {
    const arr = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(arr)) return [];
    const out: BotRecord[] = [];
    for (const item of arr) {
      const r = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const slug = typeof r.slug === "string" ? r.slug.trim() : "";
      const title = typeof r.title === "string" ? r.title.trim().slice(0, 128) : "";
      if (!slug || !title) continue;
      const files: BotMemoryFile[] = [];
      if (Array.isArray(r.memoryFiles)) {
        for (const f of r.memoryFiles) {
          const fr = (typeof f === "object" && f !== null ? f : {}) as Record<string, unknown>;
          const rel = typeof fr.relativePath === "string" ? fr.relativePath : "";
          if (isValidBotMemoryFilePath(rel)) {
            files.push({
              relativePath: rel,
              content: typeof fr.content === "string" ? fr.content : "",
            });
          }
          if (files.length >= 200) break;
        }
      }
      out.push({
        slug,
        title,
        purpose: typeof r.purpose === "string" ? r.purpose : "",
        template: BOT_TEMPLATE_IDS.has(r.template as string)
          ? (r.template as BotTemplateId)
          : "general",
        workspaceRoot: typeof r.workspaceRoot === "string" && r.workspaceRoot ? r.workspaceRoot : "",
        homeThreadId: typeof r.homeThreadId === "string" && r.homeThreadId ? r.homeThreadId : null,
        soul: typeof r.soul === "string" ? r.soul : "",
        memory: typeof r.memory === "string" ? r.memory : "",
        memoryFiles: files,
        model: isModelSelection(r.model) ? r.model : null,
        createdAt: typeof r.createdAt === "number" && Number.isFinite(r.createdAt) ? r.createdAt : 0,
        updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadBots(): Promise<BotRecord[]> {
  try {
    return parseBots(await Storage.getItem(BOTS_KEY));
  } catch {
    return [];
  }
}

export async function saveBots(list: BotRecord[]): Promise<void> {
  try {
    await Storage.setItem(BOTS_KEY, JSON.stringify(list));
  } catch {}
}
