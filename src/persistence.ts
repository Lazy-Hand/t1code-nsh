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

// Thread details card visibility, mirroring the original rightPanelStore
// (DEFAULT_THREAD_PANEL_VISIBILITY inlineOpen:true / popoverOpen:false,
// per-thread, persisted). The original's persisted-state sanitization
// keeps only entries the user explicitly closed inline, normalized to
// popoverOpen:false, so a popover left open at quit never reopens unasked.
export interface ThreadPanelVisibility {
  inlineOpen: boolean;
  popoverOpen: boolean;
}

export const DEFAULT_THREAD_PANEL_VISIBILITY: ThreadPanelVisibility = {
  inlineOpen: true,
  popoverOpen: false,
};

export const THREAD_PANEL_VISIBILITY_STORAGE_KEY =
  "t1code-nsh.thread-panel-visibility.v1";

export function parseThreadPanelVisibility(
  raw: string | null,
): Record<string, ThreadPanelVisibility> {
  if (!raw) return {};
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (typeof data !== "object" || data === null) return {};
    const out: Record<string, ThreadPanelVisibility> = {};
    for (const [key, value] of Object.entries(data)) {
      if (!value || typeof value !== "object" || !("inlineOpen" in value)) continue;
      if ((value as { inlineOpen?: unknown }).inlineOpen === false) {
        out[key] = { inlineOpen: false, popoverOpen: false };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadThreadPanelVisibility(): Promise<
  Record<string, ThreadPanelVisibility>
> {
  try {
    return parseThreadPanelVisibility(
      await Storage.getItem(THREAD_PANEL_VISIBILITY_STORAGE_KEY),
    );
  } catch {
    return {};
  }
}

export async function saveThreadPanelVisibility(
  map: Record<string, ThreadPanelVisibility>,
): Promise<void> {
  try {
    await Storage.setItem(
      THREAD_PANEL_VISIBILITY_STORAGE_KEY,
      JSON.stringify(map),
    );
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

export type ToolCallVisibility = "showAll" | "hideSuccessful" | "hideAll" | "zen";
export type ScreenReaderAnnouncements = "status" | "messages" | "everything";

export type VoiceShortcutMode = "auto" | "hold" | "toggle";

export type TimestampFormat = "locale" | "12-hour" | "24-hour";

export type SidebarProjectSortOrder = "updated_at" | "created_at" | "manual";

export interface NavigationEntries {
  pullRequests: boolean;
  issues: boolean;
  usage: boolean;
}

export interface GeneralSettings {
  sidebarRowLayout: import("./sidebarRowLayout").StoredSidebarRowLayout;
  /** Deviations from the thread-details defaults, by item id. */
  threadDetailsItems: Record<string, boolean>;
  timestampFormat: TimestampFormat;
  confirmThreadDelete: boolean;
  confirmThreadArchive: boolean;
  confirmThreadUnpin: boolean;
  confirmTerminalClose: boolean;
  sidebarWorkingShelfEnabled: boolean;
  sidebarProjectSortOrder: SidebarProjectSortOrder;
  navigationEntries: NavigationEntries;
  notificationMode: NotificationMode;
  inAppNotificationsEnabled: boolean;
  sidebarProjectGroupingMode: SidebarProjectGroupingMode;
  followUpBehavior: "queue" | "steer";
  sideThreadOpenTarget: "panel" | "main";
  toolCallVisibility: ToolCallVisibility;
  screenReaderAnnouncements: ScreenReaderAnnouncements;
  screenReaderWindowTitle: boolean;
  sendShortcut: SendShortcut;
  composerRichTextEnabled: boolean;
  showSkillsInSlashMenu: boolean;
  diffLayout: "stacked" | "split";
  diffIgnoreWhitespace: boolean;
  diffFilesCollapsed: boolean;
  voiceShortcutMode: VoiceShortcutMode;
  /** Provider health-refresh interval in seconds (original
   * providerHealthRefreshInterval, default 5min; 0 disables). */
  providerHealthRefreshIntervalSec: number;
  /** Global idle-session compaction mode (original idleCompaction). */
  idleCompaction: "onReturn" | "beforeCacheExpires" | "off";
  loadBalancingEnabled: boolean;
  loadBalancingWeights: Record<string, number>;
  pullRequestRouting: Record<string, PullRequestRoutingPermission>;
}

export type PullRequestRoutingPermission = "off" | "read" | "read-write";

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  sidebarRowLayout: {},
  threadDetailsItems: {},
  timestampFormat: "locale",
  confirmThreadDelete: true,
  confirmThreadArchive: false,
  confirmThreadUnpin: false,
  confirmTerminalClose: true,
  sidebarWorkingShelfEnabled: true,
  sidebarProjectSortOrder: "updated_at",
  navigationEntries: { pullRequests: true, issues: true, usage: true },
  notificationMode: "off",
  inAppNotificationsEnabled: false,
  sidebarProjectGroupingMode: "repository",
  followUpBehavior: "steer",
  sideThreadOpenTarget: "panel",
  toolCallVisibility: "showAll",
  screenReaderAnnouncements: "status",
  screenReaderWindowTitle: false,
  sendShortcut: "enter",
  composerRichTextEnabled: true,
  showSkillsInSlashMenu: true,
  diffLayout: "stacked",
  diffIgnoreWhitespace: true,
  diffFilesCollapsed: true,
  voiceShortcutMode: "auto",
  providerHealthRefreshIntervalSec: 300,
  idleCompaction: "onReturn",
  loadBalancingEnabled: false,
  loadBalancingWeights: {},
  pullRequestRouting: {},
};

export const GENERAL_STORAGE_KEY = "t1code-nsh.general.v1";

function parseLoadBalancingWeights(v: unknown): Record<string, number> {
  if (typeof v !== "object" || v === null) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "number" && Number.isFinite(val)) out[k] = Math.min(100, Math.max(0, val));
  }
  return out;
}

function parsePullRequestRouting(v: unknown): Record<string, PullRequestRoutingPermission> {
  if (typeof v !== "object" || v === null) return {};
  const out: Record<string, PullRequestRoutingPermission> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (val === "read" || val === "read-write") out[k] = val;
  }
  return out;
}

/** Pure: load-balancing preference bucket for a weight (original). */
export function loadPreferenceForWeight(weight: number | undefined): 100 | 50 | 25 | 0 {
  if (weight === undefined || weight === 50) return 50;
  if (weight === 0) return 0;
  return weight < 50 ? 25 : 100;
}

export function parseGeneralSettings(raw: string | null): GeneralSettings {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const mode = data?.notificationMode;
    const grouping = data?.sidebarProjectGroupingMode;
    return {
      timestampFormat:
        data?.timestampFormat === "12-hour" || data?.timestampFormat === "24-hour"
          ? data.timestampFormat
          : "locale",
      confirmThreadDelete: data?.confirmThreadDelete !== false,
      confirmThreadArchive: data?.confirmThreadArchive === true,
      confirmThreadUnpin: data?.confirmThreadUnpin === true,
      confirmTerminalClose: data?.confirmTerminalClose !== false,
      sidebarWorkingShelfEnabled: data?.sidebarWorkingShelfEnabled !== false,
      sidebarProjectSortOrder:
        data?.sidebarProjectSortOrder === "created_at" || data?.sidebarProjectSortOrder === "manual"
          ? data.sidebarProjectSortOrder
          : "updated_at",
      navigationEntries: (() => {
        const ne = (typeof data?.navigationEntries === "object" && data?.navigationEntries !== null
          ? data.navigationEntries
          : {}) as Record<string, unknown>;
        return {
          pullRequests: ne.pullRequests !== false,
          issues: ne.issues !== false,
          usage: ne.usage !== false,
        };
      })(),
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
      sideThreadOpenTarget: data?.sideThreadOpenTarget === "main" ? "main" : "panel",
      toolCallVisibility:
        data?.toolCallVisibility === "hideSuccessful" ||
        data?.toolCallVisibility === "hideAll" ||
        data?.toolCallVisibility === "zen"
          ? data.toolCallVisibility
          : "showAll",
      screenReaderAnnouncements:
        data?.screenReaderAnnouncements === "messages" ||
        data?.screenReaderAnnouncements === "everything"
          ? data.screenReaderAnnouncements
          : "status",
      screenReaderWindowTitle: data?.screenReaderWindowTitle === true,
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
      providerHealthRefreshIntervalSec:
        typeof data?.providerHealthRefreshIntervalSec === "number" &&
        Number.isFinite(data.providerHealthRefreshIntervalSec) &&
        data.providerHealthRefreshIntervalSec >= 0
          ? Math.floor(data.providerHealthRefreshIntervalSec)
          : 300,
      idleCompaction:
        data?.idleCompaction === "beforeCacheExpires" || data?.idleCompaction === "off"
          ? data.idleCompaction
          : "onReturn",
      loadBalancingEnabled: data?.loadBalancingEnabled === true,
      loadBalancingWeights: parseLoadBalancingWeights(data?.loadBalancingWeights),
      pullRequestRouting: parsePullRequestRouting(data?.pullRequestRouting),
      sidebarRowLayout: (() => {
        const raw = data?.sidebarRowLayout;
        if (typeof raw !== "object" || raw === null) return {};
        const out: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string");
        }
        return out;
      })(),
      threadDetailsItems: (() => {
        const raw = data?.threadDetailsItems;
        if (typeof raw !== "object" || raw === null) return {};
        const out: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (typeof v === "boolean") out[k] = v;
        }
        return out;
      })(),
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

// T3-managed MCP servers (original contracts McpServerConfig): stored
// in NSH settings and shown on the Tools page; agents runtime injection
// is not wired yet (see docs/PLAN.md deviation). Variables whose value
// lives in the secret store come back redacted (valueRedacted).
export interface McpVariableConfig {
  name: string;
  value: string;
  sensitive: boolean;
  valueRedacted?: boolean;
  storedAs?: { server: string; variable: string };
}

export interface McpOAuthConfig {
  clientId: string;
  issuer?: string;
  tokenEndpoint?: string;
  clientSecret?: { value: string; sensitive: boolean; valueRedacted?: boolean };
}

export type McpTransportConfig =
  | { type: "stdio"; command: string; args: string[]; env: McpVariableConfig[] }
  | { type: "http"; url: string; headers: McpVariableConfig[]; oauth?: McpOAuthConfig };

export interface McpServerConfig {
  enabled: boolean;
  transport: McpTransportConfig;
}

export const MCP_SERVERS_STORAGE_KEY = "t1code-nsh.mcp-servers.v1";

function parseMcpVariables(raw: unknown): McpVariableConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: McpVariableConfig[] = [];
  for (const v of raw) {
    if (typeof v !== "object" || v === null) continue;
    const r = v as Record<string, unknown>;
    if (typeof r.name !== "string" || !r.name) continue;
    out.push({
      name: r.name,
      value: typeof r.value === "string" ? r.value : "",
      sensitive: r.sensitive === true,
      ...(r.valueRedacted === true ? { valueRedacted: true } : {}),
      ...(typeof r.storedAs === "object" && r.storedAs !== null
        ? {
            storedAs: {
              server: String((r.storedAs as Record<string, unknown>).server ?? ""),
              variable: String((r.storedAs as Record<string, unknown>).variable ?? ""),
            },
          }
        : {}),
    });
  }
  return out;
}

export function parseMcpServers(raw: string | null): Record<string, McpServerConfig> {
  if (!raw) return {};
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (typeof data !== "object" || data === null) return {};
    const out: Record<string, McpServerConfig> = {};
    for (const [name, value] of Object.entries(data)) {
      if (typeof value !== "object" || value === null) continue;
      const cfg = value as Record<string, unknown>;
      const t = cfg.transport as Record<string, unknown> | undefined;
      if (!t || typeof t !== "object") continue;
      if (t.type === "stdio" && typeof t.command === "string" && t.command) {
        out[name] = {
          enabled: cfg.enabled !== false,
          transport: {
            type: "stdio",
            command: t.command,
            args: Array.isArray(t.args)
              ? t.args.filter((a): a is string => typeof a === "string")
              : [],
            env: parseMcpVariables(t.env),
          },
        };
      } else if (t.type === "http" && typeof t.url === "string" && t.url) {
        const oauthRaw = t.oauth as Record<string, unknown> | undefined;
        const oauth =
          oauthRaw && typeof oauthRaw === "object" && typeof oauthRaw.clientId === "string"
            ? {
                clientId: oauthRaw.clientId,
                ...(typeof oauthRaw.issuer === "string" && oauthRaw.issuer
                  ? { issuer: oauthRaw.issuer }
                  : {}),
                ...(typeof oauthRaw.tokenEndpoint === "string" && oauthRaw.tokenEndpoint
                  ? { tokenEndpoint: oauthRaw.tokenEndpoint }
                  : {}),
                ...(typeof oauthRaw.clientSecret === "object" && oauthRaw.clientSecret !== null
                  ? {
                      clientSecret: {
                        value: String(
                          (oauthRaw.clientSecret as Record<string, unknown>).value ?? "",
                        ),
                        sensitive: true,
                        ...((oauthRaw.clientSecret as Record<string, unknown>)
                          .valueRedacted === true
                          ? { valueRedacted: true }
                          : {}),
                      },
                    }
                  : {}),
              }
            : undefined;
        out[name] = {
          enabled: cfg.enabled !== false,
          transport: {
            type: "http",
            url: t.url,
            headers: parseMcpVariables(t.headers),
            ...(oauth ? { oauth } : {}),
          },
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadMcpServers(): Promise<Record<string, McpServerConfig>> {
  try {
    return parseMcpServers(await Storage.getItem(MCP_SERVERS_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function saveMcpServers(servers: Record<string, McpServerConfig>): Promise<void> {
  try {
    await Storage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify(servers));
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

export type ProjectActionIcon = "play" | "test" | "lint" | "configure" | "build" | "debug";

export const PROJECT_ACTION_ICON_NAMES: Record<ProjectActionIcon, string> = {
  play: "play",
  test: "flask-conical",
  lint: "list-checks",
  configure: "wrench",
  build: "hammer",
  debug: "bug",
};

export interface ProjectAction {
  id: string;
  name: string;
  command: string;
  icon?: ProjectActionIcon;
  runOnWorktreeCreate?: boolean;
  waitForSetup?: boolean;
  runOnSettle?: boolean;
  stopOnSettle?: boolean;
  keybinding?: string;
  previewUrl?: string;
  autoOpenPreview?: boolean;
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

export function parseProjectActionIcon(v: unknown): ProjectActionIcon {
  return v === "test" || v === "lint" || v === "configure" || v === "build" || v === "debug"
    ? v
    : "play";
}

export function normalizeProjectActionFields(rec: Record<string, unknown>): Omit<ProjectAction, "id"> {
  const name = typeof rec.name === "string" ? rec.name : "";
  const command = typeof rec.command === "string" ? rec.command : "";
  const icon = parseProjectActionIcon(rec.icon);
  const runOnWorktreeCreate = rec.runOnWorktreeCreate === true;
  const waitForSetup = runOnWorktreeCreate && rec.waitForSetup === true;
  const runOnSettle = rec.runOnSettle === true;
  const stopOnSettle = rec.stopOnSettle === true;
  const keybinding = typeof rec.keybinding === "string" ? rec.keybinding.trim() : "";
  const previewUrl = typeof rec.previewUrl === "string" ? rec.previewUrl.trim() : "";
  const autoOpenPreview = Boolean(previewUrl) && rec.autoOpenPreview === true;
  return {
    name,
    command,
    icon,
    ...(runOnWorktreeCreate ? { runOnWorktreeCreate: true } : {}),
    ...(waitForSetup ? { waitForSetup: true } : {}),
    ...(runOnSettle ? { runOnSettle: true } : {}),
    ...(stopOnSettle ? { stopOnSettle: true } : {}),
    ...(keybinding ? { keybinding } : {}),
    ...(previewUrl ? { previewUrl } : {}),
    ...(autoOpenPreview ? { autoOpenPreview: true } : {}),
  };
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
                ...normalizeProjectActionFields(rec),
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
  permissionMode: PermissionMode;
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
  // Original DEFAULT_RUNTIME_MODE = "full-access" (providerPolicy.ts).
  permissionMode: "full",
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
          : "full",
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

/** Stored option choices of a custom-model descriptor (original
 * ProviderOptionDescriptor.options, customModelEditor.logic). */
export interface CustomModelOption {
  id: string;
  label: string;
  isDefault?: boolean;
}

/** One composer option on a custom model; picker effort axis consumes the
 * first select descriptor (generic multi-option composer not ported). */
export interface CustomModelDescriptor {
  id: string;
  label: string;
  type: "select" | "boolean";
  options?: CustomModelOption[];
  currentValue?: string;
  currentBooleanValue?: boolean;
}

export interface CustomModelDefinition {
  slug: string;
  name?: string;
  descriptors?: CustomModelDescriptor[];
}

export interface ProviderInstance {
  id: string;
  driver: ProviderDriverKind;
  displayName: string;
  executable: string;
  enabled: boolean;
  usageAccess: "allowed" | "denied" | null;
  env: ProviderEnvVar[];
  customModels?: CustomModelDefinition[];
  hiddenModels?: string[];
  /** Model display order keys (providerId/slug), original modelOrder. */
  modelOrder?: string[];
  accentColor?: string;
  launchArgs?: string;
  /** OpenCode remote/existing server URL (OpenCodeSettings.serverUrl). */
  serverUrl?: string;
  /** OpenCode server password (OpenCodeSettings.serverPassword). */
  serverPassword?: string;
  /** Driver-specific settings fields (mirrors original instance.config). */
  config?: Record<string, string>;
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
    ...(typeof v.serverUrl === "string" && v.serverUrl
      ? { serverUrl: v.serverUrl }
      : {}),
    ...(typeof v.serverPassword === "string" && v.serverPassword
      ? { serverPassword: v.serverPassword }
      : {}),
    ...(typeof v.config === "object" && v.config !== null && !Array.isArray(v.config)
      ? {
          config: Object.fromEntries(
            Object.entries(v.config as Record<string, unknown>).filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === "string" && entry[1].length > 0,
            ),
          ),
        }
      : {}),
    ...(typeof v.agentId === "string" && v.agentId ? { agentId: v.agentId } : {}),
    env,
    ...(Array.isArray(v.customModels) && v.customModels.length
      ? {
          customModels: v.customModels.flatMap((c) => {
            const r = (typeof c === "object" && c !== null ? c : {}) as Record<string, unknown>;
            const slug = typeof r.slug === "string" ? r.slug.trim() : "";
            if (!slug) return [];
            const name = typeof r.name === "string" ? r.name.trim() : "";
            const descriptors: CustomModelDescriptor[] = [];
            if (Array.isArray(r.descriptors)) {
              const seenDesc = new Set<string>();
              for (const d of r.descriptors) {
                const dr =
                  typeof d === "object" && d !== null ? (d as Record<string, unknown>) : {};
                const id = typeof dr.id === "string" ? dr.id.trim() : "";
                if (!id || seenDesc.has(id)) continue;
                seenDesc.add(id);
                const label =
                  typeof dr.label === "string" && dr.label.trim() ? dr.label.trim() : id;
                const type: CustomModelDescriptor["type"] =
                  dr.type === "boolean" ? "boolean" : "select";
                const options: CustomModelOption[] = [];
                if (type === "select" && Array.isArray(dr.options)) {
                  const seenOpt = new Set<string>();
                  for (const o of dr.options) {
                    const orc =
                      typeof o === "object" && o !== null
                        ? (o as Record<string, unknown>)
                        : ({} as Record<string, unknown>);
                    const oid = typeof orc.id === "string" ? orc.id.trim() : "";
                    if (!oid || seenOpt.has(oid)) continue;
                    seenOpt.add(oid);
                    const olabel =
                      typeof orc.label === "string" && orc.label.trim()
                        ? orc.label.trim()
                        : oid;
                    options.push({
                      id: oid,
                      label: olabel,
                      ...(orc.isDefault === true ? { isDefault: true } : {}),
                    });
                  }
                }
                descriptors.push({
                  id,
                  label,
                  type,
                  ...(type === "select" && options.length ? { options } : {}),
                  ...(type === "select" &&
                  typeof dr.currentValue === "string" &&
                  dr.currentValue
                    ? { currentValue: dr.currentValue }
                    : {}),
                  ...(type === "boolean" && typeof dr.currentBooleanValue === "boolean"
                    ? { currentBooleanValue: dr.currentBooleanValue }
                    : {}),
                });
              }
            }
            return [
              {
                slug,
                ...(name ? { name } : {}),
                ...(descriptors.length ? { descriptors } : {}),
              },
            ];
          }),
        }
      : {}),
    ...(Array.isArray(v.hiddenModels) && v.hiddenModels.length
      ? { hiddenModels: v.hiddenModels.filter((x): x is string => typeof x === "string" && x.length > 0) }
      : {}),
    ...(Array.isArray(v.modelOrder) && v.modelOrder.length
      ? { modelOrder: v.modelOrder.filter((x): x is string => typeof x === "string" && x.length > 0) }
      : {}),
  };
}

export function parseProviderInstances(raw: string | null): ProviderInstance[] {
  try {
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(data)) return [...DEFAULT_PROVIDER_INSTANCES];
    // A stored list is authoritative: instances the user deleted stay
    // deleted (previously missing defaults were re-appended enabled,
    // resurrecting removals on every restart). Defaults only seed a
    // fresh install (no stored value / unreadable).
    return data
      .map(parseProviderInstance)
      .filter((x): x is ProviderInstance => x !== null);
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

// --- Text generators (original TextGeneratorsSettings entries) --------
// Model API endpoints for short generated text; entries only in NSH
// (selection/runtime wiring recorded as a deviation in PLAN).

export interface TextGeneratorEntry {
  kind: "openaiCompatible" | "anthropic";
  label?: string;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
}

export const TEXT_GENERATORS_KEY = "t1code-nsh.text-generators.v1";

export function parseTextGenerators(raw: string | null): Record<string, TextGeneratorEntry> {
  try {
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, TextGeneratorEntry> = {};
    for (const [id, value] of Object.entries(data as Record<string, unknown>)) {
      if (!id) continue;
      const r = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
      const baseUrl = typeof r.baseUrl === "string" ? r.baseUrl.trim() : "";
      if (!baseUrl) continue;
      const label = typeof r.label === "string" ? r.label.trim() : "";
      out[id] = {
        kind: r.kind === "anthropic" ? "anthropic" : "openaiCompatible",
        ...(label ? { label } : {}),
        baseUrl,
        apiKey: typeof r.apiKey === "string" ? r.apiKey : "",
        enabled: r.enabled !== false,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadTextGenerators(): Promise<Record<string, TextGeneratorEntry>> {
  try {
    return parseTextGenerators(await Storage.getItem(TEXT_GENERATORS_KEY));
  } catch {
    return {};
  }
}

export async function saveTextGenerators(map: Record<string, TextGeneratorEntry>): Promise<void> {
  try {
    await Storage.setItem(TEXT_GENERATORS_KEY, JSON.stringify(map));
  } catch {}
}

// --- Provider probe cache (Settings > Providers status snapshots) --------
// The original reads status from server snapshots maintained continuously;
// NSH probes via spawned CLIs, so results are cached (memory + Storage)
// and only re-probed when stale or on Refresh, instead of every open.

export interface CachedProviderProbe {
  path: string | null;
  version: string | null;
  authenticated: boolean | null;
  authDetail: string | null;
  /** Latest published version when the 4-driver advisory lookup ran. */
  latestVersion?: string | null;
  at: number;
}

export const PROVIDER_PROBES_KEY = "t1code-nsh.provider-probes.v1";

// --- Usage data providers (original UsageProviderSettings sources) --------
// Relay stations / HTTP sources for usage reporting. NSH stores the
// entries only; usage collection against them is not wired.

export interface UsageSource {
  id: string;
  kind: "relay" | "http";
  name: string;
  url: string;
}

export const USAGE_SOURCES_KEY = "t1code-nsh.usage-sources.v1";

export function parseUsageSources(raw: string | null): UsageSource[] {
  try {
    const arr = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(arr)) return [];
    const out: UsageSource[] = [];
    for (const item of arr) {
      const r = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const id = typeof r.id === "string" ? r.id.trim() : "";
      const name = typeof r.name === "string" ? r.name.trim() : "";
      const url = typeof r.url === "string" ? r.url.trim() : "";
      if (!id || !name || !url) continue;
      out.push({ id, kind: r.kind === "http" ? "http" : "relay", name, url });
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadUsageSources(): Promise<UsageSource[]> {
  try {
    return parseUsageSources(await Storage.getItem(USAGE_SOURCES_KEY));
  } catch {
    return [];
  }
}

export async function saveUsageSources(list: UsageSource[]): Promise<void> {
  try {
    await Storage.setItem(USAGE_SOURCES_KEY, JSON.stringify(list));
  } catch {}
}

export function parseProviderProbes(raw: string | null): Record<string, CachedProviderProbe> {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, CachedProviderProbe> = {};
    for (const [key, value] of Object.entries(data)) {
      const r = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
      out[key] = {
        path: typeof r.path === "string" ? r.path : null,
        version: typeof r.version === "string" ? r.version : null,
        authenticated:
          r.authenticated === true ? true : r.authenticated === false ? false : null,
        authDetail: typeof r.authDetail === "string" ? r.authDetail : null,
        latestVersion: typeof r.latestVersion === "string" ? r.latestVersion : null,
        at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadProviderProbes(): Promise<Record<string, CachedProviderProbe>> {
  try {
    return parseProviderProbes(await Storage.getItem(PROVIDER_PROBES_KEY));
  } catch {
    return {};
  }
}

export async function saveProviderProbes(map: Record<string, CachedProviderProbe>): Promise<void> {
  try {
    await Storage.setItem(PROVIDER_PROBES_KEY, JSON.stringify(map));
  } catch {}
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

// --- Secret providers (contracts settings.ts secretProviders + secretReference.ts) ---
// The secret itself is never stored; a provider entry only points at an
// external store (1Password account). NSH registers providers locally;
// resolving references through the `op` CLI is not wired yet (see PLAN).

export interface SecretProviderEntry {
  id: string;
  kind: string;
  label: string;
  config: unknown;
}

export const SECRET_PROVIDERS_KEY = "t1code-nsh.secret-providers.v1";

export const SECRET_PROVIDER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

/** Port of secretProviderIdFromName (SecretProviderDialog.logic.ts). */
export function secretProviderIdFromName(name: string): string | null {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/, "");
  return slug && slug.length <= 64 && SECRET_PROVIDER_ID_PATTERN.test(slug) ? slug : null;
}

/** Names with no Latin letter or digit take the first free generic id. */
export function fallbackSecretProviderId(existingIds: ReadonlySet<string>): string {
  for (let n = 1; ; n += 1) {
    const id = n === 1 ? "one-password" : "one-password-" + String(n);
    if (!existingIds.has(id)) return id;
  }
}

export type ClassifiedSecretProvider =
  | { kind: "one_password"; account: string }
  | { kind: "unsupported" };

const ONE_PASSWORD_ACCOUNT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Port of classifySecretProvider: unknown kinds stay read-only but removable. */
export function classifySecretProvider(entry: { kind: string; config: unknown }): ClassifiedSecretProvider {
  if (entry.kind !== "one_password") return { kind: "unsupported" };
  const config = (typeof entry.config === "object" && entry.config !== null ? entry.config : {}) as Record<string, unknown>;
  const account = config.account;
  if (typeof account === "string" && account.length <= 253 && ONE_PASSWORD_ACCOUNT_PATTERN.test(account)) {
    return { kind: "one_password", account };
  }
  return { kind: "unsupported" };
}

export function parseSecretProviders(raw: string | null): SecretProviderEntry[] {
  try {
    const arr = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(arr)) return [];
    const out: SecretProviderEntry[] = [];
    const seen = new Set<string>();
    for (const item of arr) {
      const r = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const id = typeof r.id === "string" ? r.id.trim() : "";
      const kind = typeof r.kind === "string" ? r.kind.trim() : "";
      const label = typeof r.label === "string" ? r.label.trim().slice(0, 64) : "";
      if (!id || id.length > 64 || !SECRET_PROVIDER_ID_PATTERN.test(id) || !kind || !label) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, kind, label, config: r.config });
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadSecretProviders(): Promise<SecretProviderEntry[]> {
  try {
    return parseSecretProviders(await Storage.getItem(SECRET_PROVIDERS_KEY));
  } catch {
    return [];
  }
}

export async function saveSecretProviders(list: SecretProviderEntry[]): Promise<void> {
  try {
    await Storage.setItem(SECRET_PROVIDERS_KEY, JSON.stringify(list));
  } catch {}
}

// --- Device hosts (contracts device.ts: ssh / eas / simlock host configs) ---

export interface SshDeviceHost {
  kind: "ssh";
  id: string;
  label: string;
  target: string;
  identityFile?: string;
  port?: number;
}

export interface EasDeviceHost {
  kind: "eas";
  id: string;
  label: string;
  appId?: string;
  accessToken: string;
  maxSessionMinutes: number;
  idleMinutes: number;
  maxConcurrentSessions: number;
}

export interface SimlockDeviceHost {
  kind: "simlock";
  id: string;
  label: string;
  gatewayUrl: string;
  agentToken: string;
  maxLeases: number;
  maxLeaseMinutes: number;
}

export type DeviceHost = SshDeviceHost | EasDeviceHost | SimlockDeviceHost;

export interface DeviceHostsState {
  ssh: SshDeviceHost[];
  eas: EasDeviceHost[];
  simlock: SimlockDeviceHost[];
}

export const EMPTY_DEVICE_HOSTS: DeviceHostsState = { ssh: [], eas: [], simlock: [] };

export const DEVICE_HOSTS_KEY = "t1code-nsh.device-hosts.v1";

export const DEVICE_HOST_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export function isValidDeviceHostId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && DEVICE_HOST_ID_PATTERN.test(id) && id !== "local";
}

/** Slug id from a label, collision-suffixed (the editors derive ids from labels). */
export function deviceHostIdFromLabel(label: string, taken: ReadonlySet<string>): string {
  let slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
  if (!slug || slug === "local") slug = "host";
  let id = slug;
  let n = 2;
  while (taken.has(id)) {
    id = slug + "-" + String(n);
    n += 1;
  }
  return id;
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.round(v)))
    : fallback;
}

function strField(r: Record<string, unknown>, key: string): string {
  return typeof r[key] === "string" ? (r[key] as string).trim() : "";
}

export function parseDeviceHosts(raw: string | null): DeviceHostsState {
  try {
    const r0 = raw ? (JSON.parse(raw) as unknown) : null;
    const r = (typeof r0 === "object" && r0 !== null ? r0 : {}) as Record<string, unknown>;
    const taken = new Set<string>();
    const ssh: SshDeviceHost[] = [];
    if (Array.isArray(r.ssh)) {
      for (const item of r.ssh) {
        const h = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
        const id = strField(h, "id");
        const label = strField(h, "label");
        const target = strField(h, "target");
        if (!isValidDeviceHostId(id) || !label || !target || /^[-\s]/.test(target) || /\s/.test(target)) continue;
        if (taken.has(id)) continue;
        taken.add(id);
        const host: SshDeviceHost = { kind: "ssh", id, label, target };
        const identityFile = strField(h, "identityFile");
        if (identityFile) host.identityFile = identityFile;
        if (typeof h.port === "number" && h.port >= 1 && h.port <= 65535) host.port = Math.round(h.port);
        ssh.push(host);
      }
    }
    const eas: EasDeviceHost[] = [];
    if (Array.isArray(r.eas)) {
      for (const item of r.eas) {
        const h = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
        const id = strField(h, "id");
        const label = strField(h, "label");
        if (!isValidDeviceHostId(id) || !label) continue;
        if (taken.has(id)) continue;
        taken.add(id);
        const maxSessionMinutes = clampInt(h.maxSessionMinutes, 1, 115, 30);
        let idleMinutes = clampInt(h.idleMinutes, 1, 60, 10);
        if (idleMinutes >= maxSessionMinutes) idleMinutes = Math.max(1, maxSessionMinutes - 1);
        const host: EasDeviceHost = {
          kind: "eas",
          id,
          label,
          accessToken: typeof h.accessToken === "string" ? h.accessToken : "",
          maxSessionMinutes,
          idleMinutes,
          maxConcurrentSessions: clampInt(h.maxConcurrentSessions, 1, 20, 2),
        };
        const appId = strField(h, "appId");
        if (appId) host.appId = appId;
        eas.push(host);
      }
    }
    const simlock: SimlockDeviceHost[] = [];
    if (Array.isArray(r.simlock)) {
      for (const item of r.simlock) {
        const h = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
        const id = strField(h, "id");
        const label = strField(h, "label");
        const gatewayUrl = strField(h, "gatewayUrl");
        if (!isValidDeviceHostId(id) || !label || !/^https?:\/\/[^\s/]+\/?$/.test(gatewayUrl)) continue;
        if (taken.has(id)) continue;
        taken.add(id);
        simlock.push({
          kind: "simlock",
          id,
          label,
          gatewayUrl,
          agentToken: typeof h.agentToken === "string" ? h.agentToken : "",
          maxLeases: clampInt(h.maxLeases, 1, 20, 2),
          maxLeaseMinutes: clampInt(h.maxLeaseMinutes, 5, 240, 60),
        });
      }
    }
    return { ssh, eas, simlock };
  } catch {
    return { ssh: [], eas: [], simlock: [] };
  }
}

export async function loadDeviceHosts(): Promise<DeviceHostsState> {
  try {
    return parseDeviceHosts(await Storage.getItem(DEVICE_HOSTS_KEY));
  } catch {
    return { ssh: [], eas: [], simlock: [] };
  }
}

export async function saveDeviceHosts(state: DeviceHostsState): Promise<void> {
  try {
    await Storage.setItem(DEVICE_HOSTS_KEY, JSON.stringify(state));
  } catch {}
}

// --- Environments (original Connections: saved backends) ------------------
// Phase 1 registry: SSH machines NSH can later run agents on. The built-in
// local environment is implicit (id "local", never stored — same
// reservation as device hosts). See docs/PLAN.md Environments plan.

export interface EnvironmentRecord {
  id: string;
  label: string;
  kind: "ssh";
  target: string;
  identityFile?: string;
  port?: number;
  enabled: boolean;
  pinned: boolean;
  tunnelPort: number;
  remoteServePort: number;
  createdAt: number;
}

export const ENVIRONMENTS_STORAGE_KEY = "t1code-nsh.environments.v1";
export const LOCAL_ENVIRONMENT_ID = "local";
export const DEFAULT_TUNNEL_PORT = 14196;
export const DEFAULT_REMOTE_SERVE_PORT = 14096;

/** First free local tunnel port at/after the allocation floor. */
export function allocateTunnelPort(list: readonly EnvironmentRecord[]): number {
  const used = new Set(list.map((e) => e.tunnelPort));
  let port = DEFAULT_TUNNEL_PORT;
  while (used.has(port)) port += 1;
  return port;
}

/** user@host[:port] display form (original formatDesktopSshTarget). */
export function formatSshTarget(env: { target: string; port?: number }): string {
  return env.port ? `${env.target}:${env.port}` : env.target;
}

export function parseEnvironments(raw: string | null): EnvironmentRecord[] {
  try {
    const r0 = raw ? (JSON.parse(raw) as unknown) : null;
    const items = Array.isArray(r0)
      ? r0
      : typeof r0 === "object" && r0 !== null && Array.isArray((r0 as Record<string, unknown>).list)
        ? ((r0 as Record<string, unknown>).list as unknown[])
        : [];
    const taken = new Set<string>([LOCAL_ENVIRONMENT_ID]);
    const out: EnvironmentRecord[] = [];
    let nextTunnel = DEFAULT_TUNNEL_PORT;
    for (const item of items) {
      const h = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const id = strField(h, "id");
      const label = strField(h, "label");
      const target = strField(h, "target");
      if (h.kind !== "ssh") continue;
      if (!isValidDeviceHostId(id) || !label || !target || /^[-\s]/.test(target) || /\s/.test(target)) continue;
      if (taken.has(id)) continue;
      taken.add(id);
      const tunnelPort = clampInt(h.tunnelPort, 1024, 65535, nextTunnel);
      const rec: EnvironmentRecord = {
        id,
        label,
        kind: "ssh",
        target,
        enabled: h.enabled !== false,
        pinned: h.pinned === true,
        tunnelPort,
        remoteServePort: clampInt(h.remoteServePort, 1024, 65535, DEFAULT_REMOTE_SERVE_PORT),
        createdAt:
          typeof h.createdAt === "number" && Number.isFinite(h.createdAt) ? h.createdAt : 0,
      };
      const identityFile = strField(h, "identityFile");
      if (identityFile) rec.identityFile = identityFile;
      if (typeof h.port === "number" && h.port >= 1 && h.port <= 65535) rec.port = Math.round(h.port);
      out.push(rec);
      nextTunnel = Math.max(nextTunnel, tunnelPort + 1);
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadEnvironments(): Promise<EnvironmentRecord[]> {
  try {
    return parseEnvironments(await Storage.getItem(ENVIRONMENTS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export async function saveEnvironments(list: EnvironmentRecord[]): Promise<void> {
  try {
    await Storage.setItem(ENVIRONMENTS_STORAGE_KEY, JSON.stringify({ list }));
  } catch {}
}

// --- Per-environment scoped settings (original ServerSettings) -----------
// Sparse per-SSH-environment records: only fields differing from the
// contracts defaults are stored (the original wire patch sends set{}
// for changed keys and reset{} for defaults). The local environment's
// record is the existing global stores (thread defaults, providers,
// ...), which act as this machine's server settings. Effective value
// for an SSH env = defaults overlaid with its sparse record.

export interface EnvironmentSettingsRecord {
  threadDefaults?: Partial<ThreadDefaults>;
  sourceControl?: Partial<SourceControlSettings>;
  worktree?: Partial<WorktreeSettings>;
  labs?: Partial<LabsSettings>;
  providerInstances?: ProviderInstance[];
  mcpServers?: Record<string, McpServerConfig>;
  usageSources?: UsageSource[];
  textGenerators?: Record<string, TextGeneratorEntry>;
  secretProviders?: SecretProviderEntry[];
  deviceHosts?: DeviceHostsState;
}

export type EnvironmentSettingsMap = Record<string, EnvironmentSettingsRecord>;

export const ENVIRONMENT_SETTINGS_STORAGE_KEY = "t1code-nsh.environment-settings.v1";

/** Pure: fields of next that differ from defaults (JSON equality). */
export function sparseDiff<T extends object>(next: T, defaults: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    if (JSON.stringify(next[k]) !== JSON.stringify(defaults[k])) out[k] = next[k];
  }
  return out;
}

/** Pure: per-key disagreement across scoped values (original Mixed). */
export function scopedMixed<T extends object>(
  values: T[],
  keys: (keyof T)[],
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const k of keys) {
    const first = JSON.stringify(values[0]?.[k]);
    out[String(k)] = values.some((v) => JSON.stringify(v[k]) !== first);
  }
  return out;
}

export function effectiveThreadDefaults(
  envId: string | undefined,
  globalTd: ThreadDefaults,
  map: EnvironmentSettingsMap,
): ThreadDefaults {
  if (!envId || envId === LOCAL_ENVIRONMENT_ID) return globalTd;
  return { ...DEFAULT_THREAD_DEFAULTS, ...(map[envId]?.threadDefaults ?? {}) };
}

export function effectiveSourceControl(
  envId: string | undefined,
  globalSc: SourceControlSettings,
  map: EnvironmentSettingsMap,
): SourceControlSettings {
  if (!envId || envId === LOCAL_ENVIRONMENT_ID) return globalSc;
  return { ...DEFAULT_SOURCE_CONTROL_SETTINGS, ...(map[envId]?.sourceControl ?? {}) };
}

export function effectiveWorktree(
  envId: string | undefined,
  globalWt: WorktreeSettings,
  map: EnvironmentSettingsMap,
): WorktreeSettings {
  if (!envId || envId === LOCAL_ENVIRONMENT_ID) return globalWt;
  return { ...DEFAULT_WORKTREE_SETTINGS, ...(map[envId]?.worktree ?? {}) };
}

export function effectiveLabs(
  envId: string | undefined,
  globalLabs: LabsSettings,
  map: EnvironmentSettingsMap,
): LabsSettings {
  if (!envId || envId === LOCAL_ENVIRONMENT_ID) return globalLabs;
  return { ...DEFAULT_LABS_SETTINGS, ...(map[envId]?.labs ?? {}) };
}

export function parseEnvironmentSettings(raw: string | null): EnvironmentSettingsMap {
  try {
    const r0 = raw ? (JSON.parse(raw) as unknown) : null;
    const r = (typeof r0 === "object" && r0 !== null ? r0 : {}) as Record<string, unknown>;
    const out: EnvironmentSettingsMap = {};
    for (const [envId, value] of Object.entries(r)) {
      if (!isValidDeviceHostId(envId)) continue;
      const rec = (typeof value === "object" && value !== null ? value : {}) as Record<
        string,
        unknown
      >;
      const parsed: EnvironmentSettingsRecord = {};
      if (typeof rec.threadDefaults === "object" && rec.threadDefaults !== null) {
        parsed.threadDefaults = sparseDiff(
          parseThreadDefaults(JSON.stringify(rec.threadDefaults)),
          DEFAULT_THREAD_DEFAULTS,
        );
      }
      if (typeof rec.sourceControl === "object" && rec.sourceControl !== null) {
        parsed.sourceControl = sparseDiff(
          parseSourceControlSettings(JSON.stringify(rec.sourceControl)),
          DEFAULT_SOURCE_CONTROL_SETTINGS,
        );
      }
      if (typeof rec.worktree === "object" && rec.worktree !== null) {
        parsed.worktree = sparseDiff(
          parseWorktreeSettings(JSON.stringify(rec.worktree)),
          DEFAULT_WORKTREE_SETTINGS,
        );
      }
      if (typeof rec.labs === "object" && rec.labs !== null) {
        parsed.labs = sparseDiff(
          parseLabsSettings(JSON.stringify(rec.labs)),
          DEFAULT_LABS_SETTINGS,
        );
      }
      if (Array.isArray(rec.providerInstances)) {
        parsed.providerInstances = parseProviderInstances(
          JSON.stringify(rec.providerInstances),
        );
      }
      if (typeof rec.mcpServers === "object" && rec.mcpServers !== null) {
        parsed.mcpServers = parseMcpServers(JSON.stringify(rec.mcpServers));
      }
      if (Array.isArray(rec.usageSources)) {
        parsed.usageSources = parseUsageSources(JSON.stringify(rec.usageSources));
      }
      if (typeof rec.textGenerators === "object" && rec.textGenerators !== null) {
        parsed.textGenerators = parseTextGenerators(JSON.stringify(rec.textGenerators));
      }
      if (Array.isArray(rec.secretProviders)) {
        parsed.secretProviders = parseSecretProviders(JSON.stringify(rec.secretProviders));
      }
      if (typeof rec.deviceHosts === "object" && rec.deviceHosts !== null) {
        parsed.deviceHosts = parseDeviceHosts(JSON.stringify(rec.deviceHosts));
      }
      out[envId] = parsed;
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadEnvironmentSettings(): Promise<EnvironmentSettingsMap> {
  try {
    return parseEnvironmentSettings(await Storage.getItem(ENVIRONMENT_SETTINGS_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function saveEnvironmentSettings(map: EnvironmentSettingsMap): Promise<void> {
  try {
    await Storage.setItem(ENVIRONMENT_SETTINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}
// --- Peer links (original peerLink.ts / LinkedEnvironmentsSettings) ------
// A link from one environment to another: this environment signed in to the
// peer as an outside agent, so its agents can work there. NSH stores link
// records per source environment (local + SSH registry targets, or manual
// addresses); expiry defaults to 30 days from linking (original expiry is
// issued by the peer server at pairing time).

export type PeerLinkAccess =
  | "read-only"
  | "approval-required"
  | "auto-accept-edits"
  | "auto"
  | "full-access";

export interface PeerLinkRecord {
  environmentId: string;
  label: string;
  urls: string[];
  access: PeerLinkAccess;
  linkedAt: number;
  expiresAt: number;
  lastReachedAt: number | null;
  lastError: string | null;
}

export const PEER_LINKS_STORAGE_KEY = "t1code-nsh.peer-links.v1";
export const PEER_LINK_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
const PEER_LINK_EXPIRY_WARNING_DAYS = 5;

export type PeerLinkHealth =
  | { kind: "reachable"; expiresInDays: number | null }
  | { kind: "expired" }
  | { kind: "unreachable"; detail: string | null }
  | { kind: "failing"; detail: string };

/** Pure mirror of the original peerLinkHealth (status + expiry + error). */
export function peerLinkHealth(
  link: PeerLinkRecord,
  nowMs: number,
  reachable: boolean,
): PeerLinkHealth {
  if (link.expiresAt <= nowMs) return { kind: "expired" };
  if (!reachable) return { kind: "unreachable", detail: link.lastError };
  if (link.lastError !== null) return { kind: "failing", detail: link.lastError };
  const days = Math.ceil((link.expiresAt - nowMs) / (24 * 60 * 60 * 1000));
  return { kind: "reachable", expiresInDays: days <= PEER_LINK_EXPIRY_WARNING_DAYS ? days : null };
}

const PEER_LINK_ACCESS_VALUES = new Set([
  "read-only",
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
]);

export function parsePeerLinks(raw: string | null): Record<string, PeerLinkRecord[]> {
  try {
    const r0 = raw ? (JSON.parse(raw) as unknown) : null;
    const r = (typeof r0 === "object" && r0 !== null ? r0 : {}) as Record<string, unknown>;
    const out: Record<string, PeerLinkRecord[]> = {};
    for (const [sourceId, value] of Object.entries(r)) {
      if (!Array.isArray(value)) continue;
      const links: PeerLinkRecord[] = [];
      const seen = new Set<string>();
      for (const item of value) {
        const h = (typeof item === "object" && item !== null ? item : {}) as Record<
          string,
          unknown
        >;
        const environmentId = strField(h, "environmentId");
        const label = strField(h, "label");
        if (!environmentId || !label || seen.has(environmentId)) continue;
        seen.add(environmentId);
        const urls = Array.isArray(h.urls)
          ? h.urls.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
          : [];
        const access = strField(h, "access");
        links.push({
          environmentId,
          label,
          urls,
          access: PEER_LINK_ACCESS_VALUES.has(access)
            ? (access as PeerLinkAccess)
            : "approval-required",
          linkedAt: typeof h.linkedAt === "number" && Number.isFinite(h.linkedAt) ? h.linkedAt : 0,
          expiresAt:
            typeof h.expiresAt === "number" && Number.isFinite(h.expiresAt)
              ? h.expiresAt
              : 0,
          lastReachedAt:
            typeof h.lastReachedAt === "number" && Number.isFinite(h.lastReachedAt)
              ? h.lastReachedAt
              : null,
          lastError: typeof h.lastError === "string" && h.lastError ? h.lastError : null,
        });
      }
      out[sourceId] = links;
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadPeerLinks(): Promise<Record<string, PeerLinkRecord[]>> {
  try {
    return parsePeerLinks(await Storage.getItem(PEER_LINKS_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function savePeerLinks(
  links: Record<string, PeerLinkRecord[]>,
): Promise<void> {
  try {
    await Storage.setItem(PEER_LINKS_STORAGE_KEY, JSON.stringify(links));
  } catch {}
}
// --- User projects (created in Settings > Projects; the seed projects in
// data.ts stay built-in) ---------------------------------------------------

export interface UserProjectRecord {
  id: string;
  name: string;
  path: string;
  envId?: string;
}

export const USER_PROJECTS_STORAGE_KEY = "t1code-nsh.user-projects.v1";

const USER_PROJECT_BADGE_COLORS = [
  "#0d9488",
  "#7c3aed",
  "#2563eb",
  "#d97706",
  "#db2777",
  "#059669",
  "#7c2d12",
  "#1d4ed8",
];

export function userProjectInitials(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
  return initials || "?";
}

export function userProjectBadgeColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash += name.charCodeAt(i);
  return USER_PROJECT_BADGE_COLORS[hash % USER_PROJECT_BADGE_COLORS.length];
}

export function parseUserProjects(raw: string | null): UserProjectRecord[] {
  try {
    const r0 = raw ? (JSON.parse(raw) as unknown) : null;
    const items = Array.isArray(r0)
      ? r0
      : typeof r0 === "object" && r0 !== null && Array.isArray((r0 as Record<string, unknown>).list)
        ? ((r0 as Record<string, unknown>).list as unknown[])
        : [];
    const taken = new Set<string>();
    const out: UserProjectRecord[] = [];
    for (const item of items) {
      const h = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
      const id = strField(h, "id");
      const name = strField(h, "name");
      const path = strField(h, "path");
      if (!id || !name || !path || taken.has(id)) continue;
      taken.add(id);
      const rec: UserProjectRecord = { id, name, path };
      const envId = strField(h, "envId");
      if (envId && envId !== LOCAL_ENVIRONMENT_ID) rec.envId = envId;
      out.push(rec);
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadUserProjects(): Promise<UserProjectRecord[]> {
  try {
    return parseUserProjects(await Storage.getItem(USER_PROJECTS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export async function saveUserProjects(list: UserProjectRecord[]): Promise<void> {
  try {
    await Storage.setItem(USER_PROJECTS_STORAGE_KEY, JSON.stringify({ list }));
  } catch {}
}
