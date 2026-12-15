import { appInfo, colorScheme, effect, keymap, LayoutAnimation, locale, mount, Notifications, Scroll, signal, Sound, Storage, Text, token, View, type ViewRef } from "nsh";
import { Button, Checkbox, Input, ResizablePanel, ResizablePanelGroup, Scrollbar, Switch } from "nsh/base";
import { Application, Window, currentWindow } from "nsh/desktop";
import { homedir } from "os";
import { mkdir } from "fs/promises";
import {
  ensureOpenCode,
  fetchModelCatalog,
  machineName,
  probeMachineName,
  loadCatalogCache,
  errorText,
  promptOpenCodeStreaming,
  applyServeConfig,
  providerVersionAdvisory,
  probeCurrentBranch,
  withPiProvider,
  withReplayProvider,
  withStdioProviders,
  isAcpProviderID,
  type ProviderInstanceOptions,
  effortGlyphFor,
  effortLabel,
  type ModelCatalog,
  isServerV2,
  steerOpenCode,
  steerPi,
  steerCodex,
  steerClaude,
  replyPermission,
  setPermissionMode,
  stopGeneration,
  captureScreenSnapshot,
  toolDisplayLabel,
  fetchSlashData,
  parseSlashCommand,
  type AttachmentInput,
  type SkillEntry,
  type SlashCommand,
  type PermissionRequest,
  autoPullProject,
  buildBranchNamePrompt,
  buildCommitPrompt,
  createGitWorktree,
  removeGitWorktree,
  sanitizeGeneratedBranch,
  staticBranchName,
  buildPrPrompt,
  createGhPr,
  generateTextWithModel,
  generateTextWithSelection,
  gitCommitFiles,
  gitCommitsAhead,
  ghRun,
  openExternalUrl,
  gitDiffForPaths,
  gitMenuItems,
  gitPull,
  gitPush,
  gitRecentSubjects,
  gitStatusSummary,
  parseGeneratedPr,
  readPrTemplate,
  resolveGitQuickAction,
  type GitActionId,
  type GitStatusSummary,
  type ModelSelection,
  isMissedFixedTimeRun,
  nextRunAfterRun,
  nextScheduledRunAt,
  orderThreadsForJump,
  probeLocalSimulators,
  probeAvailableEditors,
  brokenVersionDetail,
  providerCompatibilityAdvisory,
  EDITOR_DEFINITIONS,
  setKeepAwake,
  openInEditor,
  speakText,
  stopSpeaking,
  probeSshDeviceHost,
  stopRemoteServe,
  resetProviderSession,
  setProviderMcpServers,
} from "./src/agent";
import {
  DEFAULT_BOT_MAX_MEMORY_BYTES,
  botWorkspaceDir,
  planBotDelivery,
  buildConsolidationPrompt,
  defaultMemoryReadme,
  defaultMemoryTemplate,
  defaultSoulTemplate,
  deleteBotFiles,
  readBotFiles,
  uniqueBotSlug,
  writeBotFiles,
  botsLoaded,
  flashSettingsToast,
  type BotTemplateId,
  appDataDir,
} from "./src/bots";
import { foldSearchQuery, foldInPlace, newThreadNoProjectIndex, rankPaletteItems, RECENT_THREAD_LIMIT, PALETTE_THREAD_LIMIT, PALETTE_MESSAGE_LIMIT, type SearchRange } from "./src/paletteSearch";
import { demoFiles, demoPatch, deriveThreadTitle, formatThreadTitleContext, initialThreads, isRetryableTitleGenerationFailure, projectMonogramStyle, projects, SCRATCH_PROJECT_ID, threadPendingApproval, titleGenerationRetryDelayMs, type Message, type Project, type ProjectIconColor, type Thread } from "./src/data";
import {
  DetailsCard,
  resolveThreadDetailsCardMode,
  RightColumn,
  THREAD_DETAILS_CARD_GAP,
  type RightTab,
} from "./src/RightPanel";
import {
  isDefaultThreadDetailsVisibility,
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "./src/threadDetailsItems";
import {
  BrowserMiniPlayer,
  openSeparateBrowserWindow,
  type BrowserMiniPlayerState,
} from "./src/BrowserMiniPlayer";
import { UsagePage } from "./src/UsagePage";
import { IssuesPage, parsePullRequestWebUrl, PullRequestsPage } from "./src/GitHubPages";
import {
  browserSidecarClient,
  decideReveal,
  ensureBrowserSidecar,
  sidecarEvents,
  sidecarListTabs,
  type SidecarTabSummary,
} from "./src/browserSidecar";
import { Sidebar } from "./src/Sidebar";
import { Icon } from "./src/Icon";
import {
  applyPersistedSessions,
  currentPersisted,
  DEFAULT_GENERAL_SETTINGS,
  DEFAULT_MODEL_PREFS,
  loadGeneralSettings,
  saveGeneralSettings,
  LAST_EDITOR_STORAGE_KEY,
  loadProviderInstances,
  loadProviderProbes,
  loadUsageSources,
  loadTextGenerators,
  saveProviderInstances,
  saveProviderProbes,
  saveUsageSources,
  saveTextGenerators,
  DEFAULT_PROVIDER_INSTANCES,
  type ProviderInstance,
  type CachedProviderProbe,
  loadModelPrefs,
  loadPersisted,
  shouldAutoSettleThread,
  loadThreadPanelVisibility,
  saveModelPrefs,
  savePersisted,
  saveThreadPanelVisibility,
  DEFAULT_THREAD_PANEL_VISIBILITY,
  type ThreadPanelVisibility,
  type GeneralSettings,
  type ModelPrefs,
  DEFAULT_SOURCE_CONTROL_SETTINGS,
  DEFAULT_WORKTREE_SETTINGS,
  defaultProjectDefaults,
  DEFAULT_BROWSER_SETTINGS,
  DEFAULT_LABS_SETTINGS,
  DEFAULT_SNAP_SHOT_SETTINGS,
  DEFAULT_THREAD_DEFAULTS,
  browserSearchTemplate,
  loadProjectSettings,
  loadBrowserSettings,
  loadBots,
  loadDeviceHosts,
  loadEnvironments,
  loadEnvironmentSettings,
  loadMcpServers,
  loadPeerLinks,
  savePeerLinks,
  saveEnvironmentSettings,
  sparseDiff,
  scopedMixed,
  effectiveThreadDefaults,
  effectiveSourceControl,
  effectiveWorktree,
  effectiveLabs,
  loadUserProjects,
  userProjectInitials,
  userProjectBadgeColor,
  LOCAL_ENVIRONMENT_ID,
  DEFAULT_REMOTE_SERVE_PORT,
  loadLabsSettings,
  loadSecretProviders,
  loadScheduledTasks,
  loadSnapShotSettings,
  loadSourceControlSettings,
  loadThreadDefaults,
  loadWorktreeSettings,
  saveThreadDefaults,
  saveProjectSettings,
  saveBrowserSettings,
  saveBots,
  saveDeviceHosts,
  saveEnvironments,
  saveUserProjects, loadProjectOverrides, saveProjectOverrides,
  saveLabsSettings,
  saveSecretProviders,
  saveScheduledTasks,
  saveSnapShotSettings,
  saveSourceControlSettings,
  saveWorktreeSettings,
  type ProjectAction, type ProjectOverride, type ProjectOverridesMap,
  type ProjectDefaults,
  type ProjectSettingsMap,
  type SourceControlSettings,
  type ThreadDefaults,
  type BotRecord,
  type DeviceHost,
  type DeviceHostsState,
  type EnvironmentRecord,
  type EnvironmentSettingsMap,
  type EnvironmentSettingsRecord,
  type PeerLinkRecord,
  type UserProjectRecord,
  type UsageSource,
  type TextGeneratorEntry,
  type SecretProviderEntry,
  type BrowserSettings,
  type LabsSettings,
  type ScheduledTask,
  type ScheduledTasksState,
  type SnapShotSettings,
  type WorktreeSettings,
  orderProjectsByIds,
} from "./src/persistence";
import {
  killTerminalSession,
  panelTerminalSessionKey,
  clearTerminalSweepMarker,
  sweepTerminalSessions,
  TerminalPane,
} from "./src/TerminalPane";
import { SettingsView } from "./src/SettingsView";
import { startEnvironmentServer, stopEnvironmentServer } from "./src/server";
import {
  languageSetting,
  applyLanguageSetting,
  loadLanguageSetting,
  setLanguageSetting,
  t,
} from "./src/i18n";
import { ThreadView, type QueuedMessage } from "./src/ThreadView";
import { loadTerminalThreads, noteTerminalThread } from "./src/terminalSessions";
import type { BranchInfo } from "./src/branchPicker";
import { buildBaseRefChoices, type BaseRefChoice } from "./src/baseRefChoices";
import { bulkTargetsFor, clearBulkSelection } from "./src/threadSelection";
import {
  keybindingKey,
  keybindingOverrides,
  loadKeybindingOverrides,
} from "./src/keybindings";
import {
  applyAppearance,
  BUILT_IN_THEME_PALETTES,
  CHAT_WIDTH_PX,
  DEFAULT_APPEARANCE,
  loadAppearance,
  resolveFonts,
  resolvedSchemeOf,
  saveAppearance,
  HTML_PREVIEW_WIDTH_PX,
  type AppearanceSettings,
} from "./src/theme";
import {
  countPatchLines,
  loadBranchDiffResult,
  loadGitDiffResult,
  loadGitDiffSinceResult,
  checkoutBranch,
  listLocalBranches,
  listRemoteRefs,
  workingTreeDirty,
  listRecentCommits,
  FULL_DIFF_MAX_CHARS,
  loadProjectFiles,
  loadFilePreview,
} from "./src/workspace";

/** Tiny generated WAV beep for sound-mode notifications. */
function makeBeepWav(): Uint8Array {
  const rate = 22050;
  const frames = Math.floor(rate * 0.25);
  const buf = new Uint8Array(44 + frames * 2);
  const dv = new DataView(buf.buffer);
  const wstr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i);
  };
  wstr(0, "RIFF");
  dv.setUint32(4, 36 + frames * 2, true);
  wstr(8, "WAVE");
  wstr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  wstr(36, "data");
  dv.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    const env = Math.exp(-3 * i / frames);
    const v = Math.sin((2 * Math.PI * 880 * i) / rate) * env * 0.5;
    dv.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return buf;
}

function App() {
  const threads = signal<Thread[]>(initialThreads);
  const drafts = signal<Record<string, string>>({});
  const attachmentsByThread = signal<Record<string, AttachmentInput[]>>({});
  /** Original draft threads (composerDraftStore DraftThreadState, promotedTo
   * == null): a new thread is a draft until its first send; it joins the
   * sidebar only once the composer holds content (SidebarDraftBlock
   * useSidebarDrafts), and empty drafts are dropped when another new
   * thread starts for the same project/group. */
  const draftHasContent = (id: string) =>
    Boolean(drafts()[id]?.trim()) || (attachmentsByThread()[id]?.length ?? 0) > 0;
  const draftPreviewFor = (id: string): string => {
    const firstLine = drafts()[id]?.split("\n")[0]?.trim() ?? "";
    if (firstLine) return firstLine;
    const count = attachmentsByThread()[id]?.length ?? 0;
    return count === 1
      ? t("%{count} attachment", { count: String(count) })
      : t("%{count} attachments", { count: String(count) });
  };
  const withoutEmptyDrafts = (projectId: string, groupId?: string) =>
    threads().filter(
      (t) =>
        !(
          t.draft &&
          t.projectId === projectId &&
          (groupId === undefined ? !t.group : t.group?.id === groupId) &&
          t.messages.length === 0 &&
          !draftHasContent(t.id)
        ),
    );
  /** Original handleNewThread reuse: the project's existing EMPTY draft
   * (same group, for group drafts) is reopened instead of minting a new
   * one. A draft with composer content stays listed and a fresh draft
   * starts beside it. */
  const reusableEmptyDraft = (projectId: string, groupId?: string) =>
    threads().find(
      (t) =>
        t.draft &&
        t.projectId === projectId &&
        (groupId === undefined ? !t.group : t.group?.id === groupId) &&
        t.messages.length === 0 &&
        !draftHasContent(t.id),
    );
  const stopMarks = new Set<string>();
  const activeStreams = new Set<string>();
  const activeCompact = new Set<string>();
  const queuedByThread = signal<Record<string, QueuedMessage[]>>({});
  const slashData = signal<{ commands: SlashCommand[]; skills: SkillEntry[] }>({
    commands: [],
    skills: [],
  });
  effect(() => {
    // Touch selected() so this reloads per thread; the agent caches
    // per app run, so repeat selections are free.
    void selected().projectId;
    void fetchSlashData()
      .then((d) => slashData.set(d))
      .catch(() => {});
  });
  const general = signal<GeneralSettings>({ ...DEFAULT_GENERAL_SETTINGS });
  // Quit confirmation (original QuitHold.ts + QuitHoldOverlay.tsx):
  // direct quits at once; hold/double-press ask for a second quit
  // request. NSH's quitRequest carries no key state (no auto-repeat or
  // key-up), so the hold is approximated by a second request inside
  // the hold window (macOS repeats the quit key while it is held).
  const QUIT_HOLD_WINDOW_MS = 1200;
  const QUIT_DOUBLE_PRESS_WINDOW_MS = 500;
  const quitHint = signal<"hold" | "double-click" | null>(null);
  let quitPendingAt = 0;
  let quitHintTimer: ReturnType<typeof setTimeout> | null = null;
  const clearQuitHint = () => {
    quitPendingAt = 0;
    quitHint.set(null);
    if (quitHintTimer) {
      clearTimeout(quitHintTimer);
      quitHintTimer = null;
    }
  };
  /** Quit: broker shells die with the app (original terminal shutdown). */
  const quitApplication = () => {
    void stopEnvironmentServer()
      .catch(() => {})
      .then(() => sweepTerminalSessions())
      .finally(() => {
        try {
          Application.quit();
        } catch {}
      });
  };
  const handleQuitRequest = () => {
    const mode = general().confirmQuit;
    if (mode === "direct") {
      clearQuitHint();
      quitApplication();
      return;
    }
    const now = Date.now();
    const windowMs =
      mode === "double-click" ? QUIT_DOUBLE_PRESS_WINDOW_MS : QUIT_HOLD_WINDOW_MS;
    const previous = quitPendingAt;
    if (previous !== 0 && now - previous <= windowMs) {
      clearQuitHint();
      setTimeout(quitApplication, 0);
      return;
    }
    quitPendingAt = now;
    quitHint.set(mode);
    try {
      Application.cancelQuitRequest();
    } catch {}
    if (quitHintTimer) clearTimeout(quitHintTimer);
    quitHintTimer = setTimeout(() => {
      if (quitPendingAt === now) clearQuitHint();
    }, windowMs);
  };
  try {
    Application.on("quitRequest", handleQuitRequest);
  } catch {}
  const updateGeneral = (patch: Partial<GeneralSettings>) => {
    general.set({ ...general(), ...patch });
    void saveGeneralSettings(general());
  };
  const providerInstances = signal<ProviderInstance[]>([
    ...DEFAULT_PROVIDER_INSTANCES,
  ]);
  const providerProbes = signal<Record<string, CachedProviderProbe>>({});
  const usageSources = signal<UsageSource[]>([]);
  const textGenerators = signal<Record<string, TextGeneratorEntry>>({});
  const applyProviderServe = (list: ProviderInstance[]) => {
    const oc = list.find((i) => i.id === "opencode");
    applyServeConfig({
      enabled: oc?.enabled ?? true,
      binary: oc?.executable || null,
    });
  };
  const updateProviders = (list: ProviderInstance[]) => {
    const envId = singleScopeEnvId();
    if (envId === LOCAL_ENVIRONMENT_ID) {
      providerInstances.set(list);
      void saveProviderInstances(list);
      applyProviderServe(list);
    } else {
      patchEnvRecord(envId, { providerInstances: list });
    }
  };
  const updateUsageSources = (next: UsageSource[]) => {
    const envId = singleScopeEnvId();
    if (envId === LOCAL_ENVIRONMENT_ID) {
      usageSources.set(next);
      void saveUsageSources(next);
    } else {
      patchEnvRecord(envId, { usageSources: next });
    }
  };
  const updateTextGenerators = (next: Record<string, TextGeneratorEntry>) => {
    const envId = singleScopeEnvId();
    if (envId === LOCAL_ENVIRONMENT_ID) {
      textGenerators.set(next);
      void saveTextGenerators(next);
    } else {
      patchEnvRecord(envId, { textGenerators: next });
    }
  };
  /** Instance config for a model selection's provider (stdio transports). */
  const instanceOptsFor = (
    providerID?: string | null,
  ): ProviderInstanceOptions | null => {
    const list = providerInstances().filter((i) => i.enabled);
    let inst: ProviderInstance | undefined;
    if (providerID?.startsWith("acp:")) {
      const agentId = providerID.slice(4);
      inst =
        list.find((i) => i.driver === "acpRegistry" && i.agentId === agentId) ??
        list.find((i) => i.id === agentId);
    } else if (providerID) {
      inst =
        list.find((i) => i.driver === providerID) ??
        list.find((i) => i.id === providerID);
    }
    return inst
      ? {
          driver: inst.driver,
          executable: inst.executable,
          env: inst.env,
          launchArgs: inst.launchArgs,
          agentId: inst.agentId,
        }
      : null;
  };
  const catalogInstances = (): ProviderInstanceOptions[] =>
    providerInstances()
      .filter((i) => i.enabled)
      .map((i) => ({
        driver: i.driver,
        executable: i.executable,
        env: i.env,
        launchArgs: i.launchArgs,
        agentId: i.agentId,
      }));
  const projectSettings = signal<ProjectSettingsMap>({});
  const updateProject = (projectId: string, patch: Partial<ProjectDefaults>) => {
    const next = {
      ...projectSettings(),
      [projectId]: { ...(projectSettings()[projectId] ?? defaultProjectDefaults()), ...patch },
    };
    projectSettings.set(next);
    void saveProjectSettings(next);
  };
  const worktreeSettings = signal<WorktreeSettings>({ ...DEFAULT_WORKTREE_SETTINGS });
  const updateWorktree = (patch: Partial<WorktreeSettings>) => {
    for (const envId of scopeEnvIds()) writeWorktreeForEnv(envId, patch);
  };
  const sourceControlSettings = signal<SourceControlSettings>({
    ...DEFAULT_SOURCE_CONTROL_SETTINGS,
  });
  const updateSourceControl = (patch: Partial<SourceControlSettings>) => {
    for (const envId of scopeEnvIds()) writeSourceControlForEnv(envId, patch);
  };
  /** Project defaults for a thread (send-time fallback for model/mode). */
  const projectDefaultsFor = (threadId: string): ProjectDefaults | null => {
    const pid = threads().find((x) => x.id === threadId)?.projectId;
    return pid ? (projectSettings()[pid] ?? null) : null;
  };
  const threadDefaults = signal<ThreadDefaults>({ ...DEFAULT_THREAD_DEFAULTS });
  /** Remember the last failure for the sidebar hover card (original
   * thread.runtime.lastError); a successful turn clears it. */
  const setThreadError = (threadId: string, message: string | null) => {
    threads.set(
      threads().map((t) => {
        if (t.id !== threadId) return t;
        if (message === null) {
          if (t.lastError === undefined) return t;
          const { lastError: _drop, ...rest } = t;
          return rest;
        }
        return { ...t, lastError: message };
      }),
    );
  };
  const updateThreadDefaults = (patch: Partial<ThreadDefaults>) => {
    let rest: Partial<ThreadDefaults> = { ...patch };
    const pid = settingsScopeProject();
    if (pid) {
      const projPatch: Partial<ProjectDefaults> = {};
      if ("model" in patch) projPatch.model = patch.model ?? null;
      if ("permissionMode" in patch) projPatch.permissionMode = patch.permissionMode;
      if ("envMode" in patch) projPatch.envMode = patch.envMode;
      if (Object.keys(projPatch).length) updateProject(pid, projPatch);
      delete rest.model;
      delete rest.fallbackModel;
      delete rest.permissionMode;
      delete rest.envMode;
    }
    if (!Object.keys(rest).length) return;
    for (const envId of scopeEnvIds()) writeThreadDefaultsForEnv(envId, rest);
  };
  /** A sidebar row action on a row inside the bulk selection applies to
   * every selected thread, then clears the selection (original row menus
   * acting on selectedThreadKeys). */
  const runBulkAction = (threadId: string, act: (id: string) => void): boolean => {
    const ids = bulkTargetsFor(threadId);
    if (ids.length <= 1) return false;
    for (const id of ids) act(id);
    clearBulkSelection();
    return true;
  };
  const requestDeleteThread = (threadId: string) => {
    const thread = threads().find((x) => x.id === threadId);
    if (!thread) return;
    if (runBulkAction(threadId, deleteThread)) return;
    if (!general().confirmThreadDelete) {
      deleteThread(threadId);
      return;
    }
    threadConfirmTarget.set({ kind: "delete", id: threadId });
  };
  // Original ProjectSettingsPanel Danger row: always confirm (planProjectRemoval).
  const requestRemoveProject = (projectId: string) => {
    threadConfirmTarget.set({ kind: "remove-project", id: projectId });
  };
  const doRemoveProject = (projectId: string) => {
    for (const t of threads().filter((x) => x.projectId === projectId)) {
      deleteThread(t.id);
    }
    updateProjectOverride(projectId, { removed: true });
    const ps = { ...projectSettings() };
    if (projectId in ps) {
      delete ps[projectId];
      projectSettings.set(ps);
      void saveProjectSettings(ps);
    }
    if (settingsScopeProject() === projectId) settingsScopeProject.set("");
  };
  const removeProjectConfirm = (projectId: string) => {
    const proj = allProjects().find((p) => p.id === projectId);
    return {
      label: proj?.name ?? projectId,
      path: proj?.path ?? "",
      count: threads().filter((x) => x.projectId === projectId).length,
    };
  };
  const requestTogglePinThread = (threadId: string) => {
    const thread = threads().find((x) => x.id === threadId);
    if (runBulkAction(threadId, (id) => togglePinThread(id))) return;
    if (thread?.pinned && general().confirmThreadUnpin) {
      threadConfirmTarget.set({ kind: "unpin", id: threadId });
      return;
    }
    togglePinThread(threadId);
  };
  const requestArchiveThread = (threadId: string) => {
    const thread = threads().find((x) => x.id === threadId);
    if (thread && runBulkAction(threadId, (id) => archiveThread(id))) return;
    if (!thread || !general().confirmThreadArchive) {
      archiveThread(threadId);
      return;
    }
    threadConfirmTarget.set({ kind: "archive", id: threadId });
  };
  const requestTerminalClose = (proceed: () => void) => {
    if (!general().confirmTerminalClose) {
      proceed();
      return;
    }
    threadConfirmTarget.set({ kind: "terminal-close", id: "terminal", proceed });
  };
  const requestDeleteBot = (slug: string) => {
    botDeleteFiles.set(false);
    botDeleteTarget.set(slug);
  };
  const archiveThread = (threadId: string) => {
    const next = threads().map((t) =>
      t.id === threadId
        ? { ...t, archived: true, archivedAt: Date.now(), status: "idle" as const }
        : t,
    );
    threads.set(next);
    if (selectedId() === threadId) {
      const fallback = next.find((t) => !t.archived);
      if (fallback) selectedId.set(fallback.id);
    }
  };
  const unarchiveThread = (threadId: string) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId ? { ...t, archived: false, archivedAt: undefined } : t,
      ),
    );
  };
  const deleteThread = (threadId: string) => {
    const doomed = threads().find((t) => t.id === threadId);
    const doomedProj = allProjects().find((p) => p.id === doomed?.projectId);
    if (
      doomed?.workspacePath &&
      effectiveWorktree(doomedProj?.envId, worktreeSettings(), envSettings()).cleanup.onDelete
    ) {
      const proj = doomedProj;
      if (proj) {
        void removeGitWorktree(proj.path, doomed.workspacePath).then((ok) => {
          if (!ok) {
            agentNote.set(
              t("Worktree kept (remove failed): %{path}", {
                path: doomed.workspacePath as string,
              }),
            );
          }
        });
      }
    }
    const next = threads().filter((t) => t.id !== threadId);
    threads.set(next);
    if (threadId in detailsVisibility()) {
      const visMap = { ...detailsVisibility() };
      delete visMap[threadId];
      detailsVisibility.set(visMap);
    }
    if (selectedId() === threadId) {
      const fallback = next.find((t) => !t.archived) ?? next[0];
      if (fallback) selectedId.set(fallback.id);
    }
  };  const togglePinThread = (threadId: string) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId
          ? { ...t, pinned: !t.pinned, settled: !t.pinned ? false : t.settled }
          : t,
      ),
    );
  };
  const renameThread = (threadId: string, title: string) => {
    threads.set(threads().map((t) => (t.id === threadId ? { ...t, title } : t)));
  };
  const sidebarOpen = signal(true);
  const sidebarStateLoaded = signal(false);
  const sidebarWidth = signal(256);
  const sidebarMinWidth = () =>
    Math.max(208, Math.round(13 * appearance().interfaceSize));
  const persistSidebarWidth = (w: number) => {
    sidebarWidth.set(w);
    void Storage.setItem("t1code-nsh.sidebar-width.v1", String(Math.round(w)));
  };
  effect(() => {
    if (!sidebarStateLoaded()) return;
    void Storage.setItem(
      "t1code-nsh.sidebar-open.v1",
      sidebarOpen() ? "true" : "false",
    );
  });
  const settingsSection = signal("appearance");
  const openSettingsAt = (section: string) => {
    settingsSection.set(section);
    settingsOpen.set(true);
  };
  const setThreadSettled = (threadId: string, settled: boolean) => {
    if (runBulkAction(threadId, (id) => setThreadSettledOne(id, settled))) return;
    setThreadSettledOne(threadId, settled);
  };
  const setThreadSettledOne = (threadId: string, settled: boolean) => {
    threads.set(
      threads().map((t) => (t.id === threadId ? { ...t, settled } : t)),
    );
  };
  const setThreadUnread = (threadId: string, unread: boolean) => {
    if (runBulkAction(threadId, (id) => setThreadUnreadOne(id, unread))) return;
    setThreadUnreadOne(threadId, unread);
  };
  const setThreadUnreadOne = (threadId: string, unread: boolean) => {
    threads.set(
      threads().map((t) => (t.id === threadId ? { ...t, unread } : t)),
    );
  };
  const moveThreadToProject = (threadId: string, projectId: string) => {
    threads.set(
      threads().map((t) => (t.id === threadId ? { ...t, projectId } : t)),
    );
  };
  const newThreadOnBranch = (threadId: string) => {
    const src = threads().find((t) => t.id === threadId);
    if (!src) return;
    // Explicit branch option: reuse the empty draft, applying the branch
    // (original emptyStoredDraftThread with explicit workspace options).
    const existingBranchDraft = reusableEmptyDraft(src.projectId);
    if (existingBranchDraft) {
      threads.set(
        threads().map((t) =>
          t.id === existingBranchDraft.id ? { ...t, branch: src.branch } : t,
        ),
      );
      selectedId.set(existingBranchDraft.id);
      return;
    }
    const id = `t-new-${Date.now()}`;
    threads.set([
      ...withoutEmptyDrafts(src.projectId),
      {
        id,
        projectId: src.projectId,
        branch: src.branch,
        title: "Untitled thread",
        status: "idle",
        updatedAt: "now",
        model: draftModelLabelFor(src.projectId),
        messages: [],
        draft: true,
      },
    ]);
    selectedId.set(id);
  };
  const textGenTitleFor = (threadId: string) => {
    const t = threads().find((x) => x.id === threadId);
    if (!t) return null;
    const envId = workspaceEnvForProject(t.projectId)?.id;
    const td = effectiveThreadDefaults(envId, threadDefaults(), envSettings());
    const sel = td.textGenerationModel;
    if (!sel) return null;
    const entry = scopedTextGenerators()[sel.providerID];
    return entry && entry.enabled ? { sel, td } : null;
  };
  const generateThreadTitleAttempt = async (
    threadId: string,
  ): Promise<{ ok: true; title: string | null } | { ok: false; error: string }> => {
    const hit = textGenTitleFor(threadId);
    if (!hit) return { ok: true, title: null };
    const t = threads().find((x) => x.id === threadId);
    if (!t) return { ok: true, title: null };
    const proj = allProjects().find((p) => p.id === t.projectId);
    // Original generation context: budget-selected USER:/ASSISTANT:
    // sections through the relevant run (formatThreadTitleContext).
    const context = formatThreadTitleContext(t.messages);
    if (!context.message) return { ok: true, title: null };
    const prompt = [
      "Write a short title for a coding thread. Reply with the title only, no quotes.",
      hit.td.titleInstructions ? "Instructions: " + hit.td.titleInstructions : "",
      proj ? "Project: " + proj.name : "",
      context.message,
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      const out = await generateTextWithSelection({
        selection: hit.sel,
        generators: scopedTextGenerators(),
        workspace: proj?.path ?? "",
        prompt,
      });
      const title = out.split("\n")[0].trim().replace(/^"+|"+$/g, "");
      // A generated placeholder keeps the seed (original service treats a
      // "New thread" result as unchanged).
      return { ok: true, title: title && title !== "New thread" ? title : null };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  };
  const generateThreadTitle = async (threadId: string): Promise<string | null> => {
    const result = await generateThreadTitleAttempt(threadId);
    return result.ok ? result.title : null;
  };
  const regenerateThreadTitle = (threadId: string) => {
    const thread = threads().find((x) => x.id === threadId);
    const firstUser = thread?.messages.find((m) => m.role === "user");
    if (!thread || !firstUser) return;
    // With a text-generation model configured, the current title stands
    // until the generated one lands (original regeneration keeps the
    // title on failure); without one, fall back to the local derivation.
    if (textGenTitleFor(threadId)) {
      setTitleRegenerating(threadId, true);
      void (async () => {
        try {
          const generated = await generateThreadTitle(threadId);
          if (!generated) {
            agentNote.set(t("Could not generate a title."));
            return;
          }
          threads.set(
            threads().map((x) => (x.id === threadId ? { ...x, title: generated } : x)),
          );
        } finally {
          setTitleRegenerating(threadId, false);
        }
      })();
      return;
    }
    const title = deriveThreadTitle(firstUser.text, firstUser.attachments ?? []);
    threads.set(threads().map((x) => (x.id === threadId ? { ...x, title } : x)));
  };
  const discardThreadDraft = (threadId: string) => {
    // Discarding a draft thread drops the draft itself (original
    // discardComposerDraft); a real thread only loses its composer text.
    if (threads().find((x) => x.id === threadId)?.draft) {
      const remaining = threads().filter((x) => x.id !== threadId);
      threads.set(remaining);
      const nextDrafts = { ...drafts() };
      delete nextDrafts[threadId];
      drafts.set(nextDrafts);
      const nextAtts = { ...attachmentsByThread() };
      delete nextAtts[threadId];
      attachmentsByThread.set(nextAtts);
      if (selectedId() === threadId) {
        const fallback =
          remaining.find((x) => !x.draft && !x.archived) ?? remaining[0];
        if (fallback) selectedId.set(fallback.id);
      }
      return;
    }
    drafts.set({ ...drafts(), [threadId]: "" });
  };
  // Back/forward history over locations (original router history): the
  // selected thread plus the settings overlay section (null = chat).
  type NavLoc = { threadId: string; section: string | null };
  const navHistory = signal<NavLoc[]>([]);
  const navIndex = signal(-1);
  let navReplay = false;
  let navCurrent: NavLoc | null = null;
  const selectThread = (threadId: string) => {
    closeGitHubPages();
    selectedId.set(threadId);
    const t = threads().find((x) => x.id === threadId);
    if (t?.unread || t?.wokeAt) {
      threads.set(
        threads().map((x) =>
          x.id === threadId ? { ...x, unread: false, wokeAt: undefined } : x,
        ),
      );
    }
  };  const gitStatus = signal<GitStatusSummary | null>(null);
  const gitBusy = signal(false);
  const commitDialog = signal<{ pushAfter: boolean; createPrAfter: boolean } | null>(null);
  const commitSelected = signal<string[]>([]);
  const commitMessage = signal("");
  const commitError = signal("");
  const commitGenerating = signal(false);
  const commitTotals = () => {
    const files = (gitStatus()?.files ?? []).filter((f) =>
      commitSelected().includes(f.path),
    );
    return files.reduce(
      (acc, f) => ({
        additions: acc.additions + f.additions,
        deletions: acc.deletions + f.deletions,
      }),
      { additions: 0, deletions: 0 },
    );
  };
  const prDialogOpen = signal(false);
  const prTitle = signal("");
  const prBody = signal("");
  const prError = signal("");
  let lastRootDir = "";
  let lastWorkspaceEnv: EnvironmentRecord | undefined;
  const selectedProjectPath = () =>
    allProjects().find((p) => p.id === selected().projectId)?.path ?? "";
  const generationModelFor = (): ModelSelection | null => {
    const envId = workspaceEnvForProject(selected().projectId)?.id;
    return (
      effectiveSourceControl(envId, sourceControlSettings(), envSettings()).writerModel ??
      effectiveThreadDefaults(envId, threadDefaults(), envSettings()).textGenerationModel ??
      modelPrefs().models[selected().id] ??
      projectDefaultsFor(selected().id)?.model ??
      effectiveThreadDefaults(envId, threadDefaults(), envSettings()).model
    );
  };
  /** Catalog default selection (original automatic catalog model):
   * first connected provider's default (or first) model. Last
   * fallback when no per-thread/project/thread default is set, so
   * new threads show a real model instead of the demo placeholder. */
  const catalogDefaultSelection = (): ModelSelection | null => {
    const catalog = catalogCache();
    if (!catalog) return null;
    for (const pid of catalog.connected) {
      if (pid === "replay") continue;
      const provider = catalog.providers.find((p) => p.id === pid);
      if (!provider?.models.length) continue;
      const entry =
        provider.models.find((m) => m.id === catalog.defaults[pid]) ??
        provider.models[0];
      if (entry) {
        return { providerID: provider.id, modelID: entry.id, label: entry.label };
      }
    }
    return null;
  };
  /** The selection the composer shows for a thread: per-thread pick,
   * then project defaults, then thread defaults (original new-thread
   * inheritance). Label, effort and picker all read this chain. */
  const effectiveModelSelection = (threadId: string): ModelSelection | null => {
    const thread = threads().find((x) => x.id === threadId);
    const envId = thread ? workspaceEnvForProject(thread.projectId)?.id : undefined;
    return (
      modelPrefs().models[threadId] ??
      projectDefaultsFor(threadId)?.model ??
      effectiveThreadDefaults(envId, threadDefaults(), envSettings()).model ??
      catalogDefaultSelection()
    );
  };
  /** Effective default model label for a fresh draft in a project
   * (project default, then thread defaults); stamped onto draft
   * threads so fallback displays never show the demo placeholder. */
  const draftModelLabelFor = (pid: string): string =>
    projectSettings()[pid]?.model?.label ??
    effectiveThreadDefaults(
      workspaceEnvForProject(pid)?.id,
      threadDefaults(),
      envSettings(),
    ).model?.label ??
    catalogDefaultSelection()?.label ??
    "opencode (demo)";
  /** Pull the patch past the preview cap (the diff panel's notice button). */
  const loadFullDiff = () => {
    if (!lastRootDir) return;
    void loadGitDiffResult(lastRootDir, lastWorkspaceEnv, {
      maxChars: FULL_DIFF_MAX_CHARS,
    })
      .then((result) => {
        diffText.set(result.patch);
        diffTruncated.set(result.truncated);
        diffTotals.set({ additions: result.additions, deletions: result.deletions });
      })
      .catch(() => {});
  };
  /** Branch picker state (original BranchPicker): loaded when the menu opens. */
  const branches = signal<BranchInfo[]>([]);
  const branchesLoading = signal(false);
  const branchesError = signal<string | null>(null);
  const branchSwitchTarget = signal<string | null>(null);
  const branchRoot = () => lastRootDir || selectedProjectPath();
  const branchEnv = () =>
    lastWorkspaceEnv ?? workspaceEnvForProject(selected().projectId);
  const loadBranches = () => {
    const root = branchRoot();
    if (!root) return;
    branchesLoading.set(true);
    branchesError.set(null);
    void listLocalBranches(root, branchEnv())
      .then((list) => {
        branches.set(list);
        branchesLoading.set(false);
      })
      .catch((e) => {
        branches.set([]);
        branchesError.set(errorText(e));
        branchesLoading.set(false);
      });
  };
  const switchBranchNow = (name: string, create = false) => {
    const root = branchRoot();
    if (!root) return;
    void checkoutBranch(root, name, { create, env: branchEnv() })
      .then(() => {
        threads.set(
          threads().map((t) => (t.id === selectedId() ? { ...t, branch: name } : t)),
        );
        void refreshGit();
        loadBranches();
      })
      .catch((e) => agentNote.set(errorText(e)));
  };
  const requestSwitchBranch = (name: string, create = false) => {
    const root = branchRoot();
    if (!root) return;
    if (create) {
      switchBranchNow(name, true);
      return;
    }
    void workingTreeDirty(root, branchEnv())
      .then((dirty) => {
        if (dirty) branchSwitchTarget.set(name);
        else switchBranchNow(name);
      })
      .catch(() => switchBranchNow(name));
  };
  /** Strip branch pick (original BranchToolbarBranchSelector): a worktree
   * draft only records its base branch (the worktree is created at send);
   * other threads check the branch out via requestSwitchBranch. */
  const stripSelectBranch = (name: string, create = false) => {
    const t = selected();
    if (t.draft && (t.envMode ?? "local") === "worktree") {
      threads.set(threads().map((x) => (x.id === t.id ? { ...x, branch: name } : x)));
      return;
    }
    requestSwitchBranch(name, create);
  };
  /** Latest worktree thread of the draft's project (original previous-
   * worktree seed; NSH takes the last match in list order). */
  const previousWorktreeSeedFor = (threadId: string) => {
    const t = threads().find((x) => x.id === threadId);
    if (!t || !t.draft || t.workspacePath) return null;
    return (
      [...threads()]
        .reverse()
        .find(
          (x) =>
            x.id !== t.id &&
            x.projectId === t.projectId &&
            Boolean(x.workspacePath) &&
            !x.archived,
        ) ?? null
    );
  };
  const previousWorktreeLabelFor = (threadId: string) => {
    const seed = previousWorktreeSeedFor(threadId);
    if (!seed) return null;
    return seed.branch
      ? t("Previous worktree (%{branch})", { branch: seed.branch })
      : t("Previous worktree");
  };
  const usePreviousWorktreeForDraft = () => {
    const t = selected();
    const seed = previousWorktreeSeedFor(t.id);
    if (!seed?.workspacePath) return;
    threads.set(
      threads().map((x) =>
        x.id === t.id
          ? {
              ...x,
              envMode: "worktree" as const,
              workspacePath: seed.workspacePath,
              branch: seed.branch ?? x.branch,
            }
          : x,
      ),
    );
  };
  /** SnapShot: capture the screen and attach it to the composer. */
  const takeSnapshot = () => {
    void captureScreenSnapshot()
      .then((snap) => {
        const list = attachmentsByThread()[selectedId()] ?? [];
        attachmentsByThread.set({
          ...attachmentsByThread(),
          [selectedId()]: [
            ...list,
            { name: snap.name, mime: snap.mime, size: snap.size, dataUrl: snap.dataUrl },
          ],
        });
      })
      .catch((e) => agentNote.set(errorText(e)));
  };
  const refreshGit = async () => {
    if (!lastRootDir) return;
    const summary = await gitStatusSummary(lastRootDir).catch(() => null);
    gitStatus.set(summary);
    try {
      const base = diffBase();
      const result = base
        ? await loadGitDiffSinceResult(lastRootDir, base, lastWorkspaceEnv)
        : await loadGitDiffResult(lastRootDir, lastWorkspaceEnv);
      diffText.set(result.patch);
      diffTruncated.set(result.truncated);
      diffTotals.set({ additions: result.additions, deletions: result.deletions });
      branchDiffText.set(null);
      diffNote.set(
        base
          ? "git diff " + base.slice(0, 7) + " — " + selected().projectId
          : "git diff HEAD — " + selected().projectId,
      );
      void listRecentCommits(lastRootDir, lastWorkspaceEnv)
        .then((commits) => commitOptions.set(commits))
        .catch(() => commitOptions.set([]));
    } catch {}
  };
  const selectDiffBase = (sha: string | null) => {
    diffBase.set(sha);
    void refreshGit();
  };
  const loadBaseRefs = () => {
    if (!lastRootDir) return;
    void Promise.all([
      listLocalBranches(lastRootDir, lastWorkspaceEnv),
      listRemoteRefs(lastRootDir, lastWorkspaceEnv),
    ])
      .then(([locals, remotes]) =>
        baseRefChoices.set(
          buildBaseRefChoices(
            locals.map((branch) => ({ name: branch.name })),
            remotes,
          ),
        ),
      )
      .catch(() => baseRefChoices.set([]));
  };
  const loadBranchDiff = () => {
    if (branchDiffText() !== null || branchDiffLoading()) return;
    if (!lastRootDir) return;
    branchDiffLoading.set(true);
    void loadBranchDiffResult(lastRootDir, lastWorkspaceEnv)
      .then((result) => {
        branchDiffText.set(result.patch);
        branchDiffTruncated.set(result.truncated);
        branchDiffTotals.set({ additions: result.additions, deletions: result.deletions });
      })
      .catch(() => {
        branchDiffText.set("");
      })
      .finally(() => branchDiffLoading.set(false));
  };
  /** Run a git operation with busy state + agentNote result; always refreshes. */
  const runGitBusy = async (fn: () => Promise<string>) => {
    if (gitBusy()) return;
    gitBusy.set(true);
    try {
      agentNote.set(await fn());
    } catch (e) {
      agentNote.set(t("Git action failed: %{reason}", { reason: errorText(e) }));
    } finally {
      gitBusy.set(false);
      void refreshGit();
    }
  };
  const openCreatePr = async () => {
    if (gitBusy()) return;
    gitBusy.set(true);
    try {
      const cwd = selectedProjectPath();
      const status = await gitStatusSummary(cwd);
      if (!status?.hasUpstream || status.ahead > 0) await gitPush(cwd);
      const sc = sourceControlSettings();
      const [commits, template] = await Promise.all([
        gitCommitsAhead(cwd),
        sc.followChangeRequestTemplates
          ? readPrTemplate(cwd)
          : Promise.resolve(null),
      ]);
      const generated = await generateTextWithSelection({
        selection: generationModelFor(),
        generators: scopedTextGenerators(),
        workspace: cwd,
        prompt: buildPrPrompt({
          styleMode: sc.writingStyleMode,
          customInstructions: sc.writingStyleCustom,
          commits,
          diffStat: "",
          template,
        }),
      });
      const parsed = parseGeneratedPr(generated);
      if (!parsed.title) throw new Error(t("Generation returned an empty title."));
      prTitle.set(parsed.title);
      prBody.set(parsed.body);
      prError.set("");
      prDialogOpen.set(true);
    } catch (e) {
      agentNote.set(t("Git action failed: %{reason}", { reason: errorText(e) }));
    } finally {
      gitBusy.set(false);
      void refreshGit();
    }
  };
  const handleGitAction = (action: GitActionId) => {
    const cwd = selectedProjectPath();
    if (action === "commit" || action === "commit_push" || action === "commit_push_pr") {
      commitSelected.set((gitStatus()?.files ?? []).map((f) => f.path));
      commitMessage.set("");
      commitError.set("");
      commitDialog.set({
        pushAfter: action !== "commit",
        createPrAfter: action === "commit_push_pr",
      });
      return;
    }
    if (action === "pull") {
      void runGitBusy(async () => {
        await gitPull(cwd);
        return t("Pulled latest changes.");
      });
      return;
    }
    if (action === "push") {
      void runGitBusy(async () => {
        await gitPush(cwd);
        return t("Pushed.");
      });
      return;
    }
    if (action === "create_pr") {
      void openCreatePr();
    }
  };
  const handleGitQuickPress = () => {
    const quick = resolveGitQuickAction(gitStatus(), gitBusy());
    if (quick.disabled) {
      if (quick.hint) agentNote.set(t(quick.hint));
      return;
    }
    if (quick.action) handleGitAction(quick.action);
  };
  const confirmCommit = async () => {
    const dlg = commitDialog();
    if (!dlg || gitBusy() || commitGenerating()) return;
    const cwd = selectedProjectPath();
    gitBusy.set(true);
    try {
      let message = commitMessage().trim();
      if (!message) {
        commitGenerating.set(true);
        const sc = sourceControlSettings();
        const [recent, diff] = await Promise.all([
          gitRecentSubjects(cwd),
          gitDiffForPaths(cwd, commitSelected()),
        ]);
        message = (
          await generateTextWithSelection({
            selection: generationModelFor(),
            generators: scopedTextGenerators(),
            workspace: cwd,
            prompt: buildCommitPrompt({
              styleMode: sc.writingStyleMode,
              customInstructions: sc.writingStyleCustom,
              diff,
              recentSubjects: recent,
            }),
          })
        )
          .split("\n")[0]
          .trim()
          .replace(/^"+|"+$/g, "");
        commitGenerating.set(false);
        if (!message) throw new Error(t("Generation returned an empty message."));
      }
      await gitCommitFiles(cwd, commitSelected(), message);
      if (dlg.pushAfter || dlg.createPrAfter) await gitPush(cwd);
      commitDialog.set(null);
      agentNote.set(t("Committed: %{subject}", { subject: message }));
      if (dlg.createPrAfter) void openCreatePr();
    } catch (e) {
      commitGenerating.set(false);
      commitError.set(errorText(e));
      agentNote.set(t("Git action failed: %{reason}", { reason: errorText(e) }));
    } finally {
      gitBusy.set(false);
      void refreshGit();
    }
  };
  const confirmPr = async () => {
    if (gitBusy() || !prTitle().trim()) return;
    gitBusy.set(true);
    prError.set("");
    try {
      const url = await createGhPr(selectedProjectPath(), prTitle().trim(), prBody());
      prDialogOpen.set(false);
      agentNote.set(t("Pull request created: %{url}", { url }));
    } catch (e) {
      prError.set(errorText(e));
    } finally {
      gitBusy.set(false);
      void refreshGit();
    }
  };  const ensureThreadWorktree = async (threadId: string, firstText: string) => {
    const thread = threads().find((x) => x.id === threadId);
    if (!thread || thread.workspacePath || thread.envMode !== "worktree") return;
    const proj = allProjects().find((p) => p.id === thread.projectId);
    if (!proj) return;
    const wt = effectiveWorktree(
      workspaceEnvForProject(thread.projectId)?.id,
      worktreeSettings(),
      envSettings(),
    );
    let branch = staticBranchName(firstText, wt.branchNamePrefix);
    if (wt.branchNamingMode !== "static") {
      try {
        const prompt = buildBranchNamePrompt({
          mode: wt.branchNamingMode,
          instructions: wt.branchNameInstructions,
          userText: firstText,
        });
        if (prompt) {
          const generated = await generateTextWithSelection({
            selection: generationModelFor(),
            generators: scopedTextGenerators(),
            workspace: proj.path,
            prompt,
          });
          branch = sanitizeGeneratedBranch(generated, firstText, wt.branchNamePrefix);
        }
      } catch {
        // fall through with the static name
      }
    }
    const created = await createGitWorktree(proj.path, branch, {
      worktreesDirectory: wt.worktreesDirectory,
      startFromOrigin: wt.startFromOrigin,
      submodules: wt.submodules,
    });
    threads.set(
      threads().map((x) =>
        x.id === threadId
          ? { ...x, workspacePath: created.path, branch: created.branch }
          : x,
      ),
    );
    agentNote.set(t("Worktree created on %{branch}", { branch: created.branch }));
  };  const setThreadGroup = (threadId: string, group: { id: string; name: string } | null) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId ? { ...t, group: group ?? undefined } : t,
      ),
    );
  };
  const renameGroup = (groupId: string, name: string) => {
    threads.set(
      threads().map((t) =>
        t.group?.id === groupId ? { ...t, group: { id: groupId, name } } : t,
      ),
    );
  };
  const dissolveGroup = (groupId: string) => {
    threads.set(
      threads().map((t) => (t.group?.id === groupId ? { ...t, group: undefined } : t)),
    );
  };
  const pinGroup = (groupId: string, pinned: boolean) => {
    threads.set(
      threads().map((t) =>
        t.group?.id === groupId
          ? { ...t, pinned, settled: pinned ? false : t.settled }
          : t,
      ),
    );
  };
  const settleGroup = (groupId: string, settled: boolean) => {
    threads.set(
      threads().map((t) => (t.group?.id === groupId ? { ...t, settled } : t)),
    );
  };
  const newThreadInGroup = (group: { id: string; name: string }, projectId: string) => {
    const id = `t-new-${Date.now()}`;
    const envMode =
      projectSettings()[projectId]?.envMode ?? threadDefaults().envMode;
    const existingGroupDraft = reusableEmptyDraft(projectId, group.id);
    if (existingGroupDraft) {
      if (existingGroupDraft.id !== selectedId()) {
        threads.set(
          threads().map((t) =>
            t.id === existingGroupDraft.id ? { ...t, envMode, branch: "main" } : t,
          ),
        );
      }
      selectedId.set(existingGroupDraft.id);
      return;
    }
    threads.set([
      ...withoutEmptyDrafts(projectId, group.id),
      {
        id,
        projectId,
        envMode,
        group,
        title: "Untitled thread",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: draftModelLabelFor(projectId),
        messages: [],
        draft: true,
      },
    ]);
    selectedId.set(id);
  };
  const collapsedGroups = signal<string[]>([]);
  const toggleGroupCollapsed = (groupId: string) => {
    const next = collapsedGroups().includes(groupId)
      ? collapsedGroups().filter((x) => x !== groupId)
      : [...collapsedGroups(), groupId];
    collapsedGroups.set(next);
    void Storage.setItem(
      "t1code-nsh.sidebar-collapsed-groups.v1",
      JSON.stringify(next),
    ).catch(() => {});
  };
  const groupDialog = signal<{
    kind: "add" | "rename" | "dissolve";
    threadId?: string;
    groupId?: string;
  } | null>(null);
  const groupDialogName = signal("");
  const existingGroups = () => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const t of threads()) {
      if (t.group && !byId.has(t.group.id)) byId.set(t.group.id, t.group);
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  };
  const applyGroupDialog = () => {
    const dlg = groupDialog();
    if (!dlg) return;
    if (dlg.kind === "dissolve" && dlg.groupId) {
      dissolveGroup(dlg.groupId);
    } else if (dlg.kind === "rename" && dlg.groupId) {
      const name = groupDialogName().trim();
      if (name) renameGroup(dlg.groupId, name);
    } else if (dlg.kind === "add" && dlg.threadId) {
      const name = groupDialogName().trim();
      if (!name) return;
      const existing = threads()
        .map((t) => t.group)
        .find((g) => g && g.name.toLowerCase() === name.toLowerCase());
      const group = existing ?? { id: `g-${Date.now()}`, name };
      setThreadGroup(dlg.threadId, group);
    }
    groupDialog.set(null);
  };  const scheduledState = signal<ScheduledTasksState>({ tasks: [], runs: [] });
  const scheduledLoaded = signal(false);
  const scheduledRunByThread = new Map<string, string>();
  const persistScheduled = (next: ScheduledTasksState) => {
    scheduledState.set(next);
    void saveScheduledTasks(next);
  };
  const upsertScheduledTask = (task: ScheduledTask) => {
    const state = scheduledState();
    const prev = state.tasks.find((x) => x.id === task.id);
    const scheduleChanged =
      !prev ||
      JSON.stringify(prev.schedule) !== JSON.stringify(task.schedule) ||
      prev.enabled !== task.enabled;
    const nextRunAt = !task.enabled
      ? null
      : scheduleChanged
        ? nextScheduledRunAt(task.schedule, Date.now())
        : prev.nextRunAt;
    const updated: ScheduledTask = {
      ...task,
      nextRunAt,
      updatedAt: Date.now(),
      createdAt: prev?.createdAt ?? task.createdAt,
      lastRunAt: prev?.lastRunAt ?? null,
      lastRunStatus: prev?.lastRunStatus ?? "never",
      lastRunError: prev?.lastRunError ?? null,
      runCount: prev?.runCount ?? 0,
    };
    persistScheduled({
      ...state,
      tasks: prev
        ? state.tasks.map((x) => (x.id === task.id ? updated : x))
        : [...state.tasks, updated],
    });
  };
  const setTaskEnabled = (id: string, enabled: boolean) => {
    const state = scheduledState();
    persistScheduled({
      ...state,
      tasks: state.tasks.map((x) =>
        x.id === id
          ? {
              ...x,
              enabled,
              nextRunAt: enabled ? nextScheduledRunAt(x.schedule, Date.now()) : null,
              updatedAt: Date.now(),
            }
          : x,
      ),
    });
  };
  const deleteScheduledTask = (id: string) => {
    const state = scheduledState();
    persistScheduled({
      tasks: state.tasks.filter((x) => x.id !== id),
      runs: state.runs.filter((r) => r.taskId !== id),
    });
  };
  const finishScheduledRun = (runId: string, failed: boolean, error: string | null) => {
    const state = scheduledState();
    const run = state.runs.find((r) => r.id === runId);
    if (!run) return;
    persistScheduled({
      runs: state.runs.map((r) =>
        r.id === runId
          ? {
              ...r,
              finishedAt: Date.now(),
              status: failed ? ("failed" as const) : ("succeeded" as const),
              ...(failed && error ? { error } : {}),
            }
          : r,
      ),
      tasks: state.tasks.map((x) =>
        x.id === run.taskId
          ? {
              ...x,
              lastRunStatus: failed ? ("failed" as const) : ("succeeded" as const),
              lastRunError: failed ? error : null,
            }
          : x,
      ),
    });
  };
  const runScheduledTask = (taskId: string, manual: boolean) => {
    const state = scheduledState();
    const task = state.tasks.find((x) => x.id === taskId);
    if (!task) return;
    if (state.runs.some((r) => r.taskId === taskId && r.status === "running")) {
      if (manual) agentNote.set(t("Schedule task is already running."));
      return;
    }
    const now = Date.now();
    let threadId = task.threadId;
    let thread = threadId ? threads().find((x) => x.id === threadId) : undefined;
    if (thread && task.threadMode === "fresh_session") {
      resetProviderSession(thread.id);
    }
    if (!thread || task.threadMode === "new_thread") {
      threadId = `t-new-${now}-sched`;
      const created: Thread = {
        id: threadId,
        projectId: task.projectId,
        envMode: task.envMode,
        scheduledTaskId: task.id,
        title: "Untitled thread",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: draftModelLabelFor(task.projectId),
        messages: [],
      };
      threads.set([...threads(), created]);
      thread = created;
    } else if (!thread.scheduledTaskId) {
      const existingId = thread.id;
      threads.set(
        threads().map((x) => (x.id === existingId ? { ...x, scheduledTaskId: task.id } : x)),
      );
    }
    const finalThreadId = thread!.id;
    const runId = `run-${now}`;
    scheduledRunByThread.set(finalThreadId, runId);
    persistScheduled({
      tasks: state.tasks.map((x) =>
        x.id === taskId
          ? {
              ...x,
              threadId: finalThreadId,
              lastRunAt: now,
              lastRunStatus: "running" as const,
              lastRunError: null,
              runCount: x.runCount + 1,
              nextRunAt: nextRunAfterRun(x.schedule, now, now),
              updatedAt: now,
            }
          : x,
      ),
      runs: [
        ...state.runs,
        { id: runId, taskId, threadId: finalThreadId, startedAt: now, finishedAt: null, status: "running" as const },
      ].slice(-200),
    });
    if (task.model) {
      modelPrefs.set({
        ...modelPrefs(),
        models: { ...modelPrefs().models, [finalThreadId]: task.model },
      });
    }
    if (task.permissionMode) {
      modelPrefs.set({
        ...modelPrefs(),
        modes: { ...modelPrefs().modes, [finalThreadId]: task.permissionMode },
      });
    }
    if (manual) {
      settingsOpen.set(false);
      selectedId.set(finalThreadId);
    }
    startTurn(finalThreadId, task.prompt, []);
  };
  const tickScheduledTasks = () => {
    processSnoozeWakes();
    if (!scheduledLoaded()) return;
    const now = Date.now();
    for (const task of [...scheduledState().tasks]) {
      if (!task.enabled || task.nextRunAt == null || task.nextRunAt > now) continue;
      const running = scheduledState().runs.some(
        (r) => r.taskId === task.id && r.status === "running",
      );
      if (
        running ||
        (task.schedule.type === "fixed_time" &&
          isMissedFixedTimeRun(task.schedule, task.nextRunAt, now))
      ) {
        // Missed or held occurrences are skipped, not caught up.
        const state = scheduledState();
        persistScheduled({
          ...state,
          tasks: state.tasks.map((x) =>
            x.id === task.id
              ? { ...x, nextRunAt: nextScheduledRunAt(x.schedule, now) }
              : x,
          ),
        });
        continue;
      }
      runScheduledTask(task.id, false);
    }
  };
  setInterval(() => tickScheduledTasks(), 20000);  const labsSettings = signal<LabsSettings>({ ...DEFAULT_LABS_SETTINGS });
  const updateLabs = (patch: Partial<LabsSettings>) => {
    for (const envId of scopeEnvIds()) writeLabsForEnv(envId, patch);
  };
  const snapShotSettings = signal<SnapShotSettings>({ ...DEFAULT_SNAP_SHOT_SETTINGS });
  const updateSnapShot = (patch: Partial<SnapShotSettings>) => {
    const next = { ...snapShotSettings(), ...patch };
    snapShotSettings.set(next);
    void saveSnapShotSettings(next);
  };
  const browserSettings = signal<BrowserSettings>({ ...DEFAULT_BROWSER_SETTINGS });
  const miniPlayer = signal<BrowserMiniPlayerState | null>(null);
  const usageOpen = signal(false);
  const pullRequestsOpen = signal(false);
  const issuesOpen = signal(false);
  const prOpenTarget = signal<{ number: number } | null>(null);
  const closeGitHubPages = () => {
    pullRequestsOpen.set(false);
    issuesOpen.set(false);
  };
  const agentTabByThread = signal<Record<string, string>>({});
  const pendingRevealByThread = signal<Record<string, string>>({});
  const agentTabsByThread = signal<Record<string, SidecarTabSummary[]>>({});
  let lastRevealSeq = 0;
  let prevColumnOpenForAgent = false;
  const tickAgentBrowser = async () => {
    const client = browserSidecarClient();
    if (!client) return;
    const sel = selected().id;
    const tabs = await sidecarListTabs(client, sel);
    agentTabsByThread.set({ ...agentTabsByThread(), [sel]: tabs });
    const events = await sidecarEvents(client, lastRevealSeq);
    for (const ev of events) {
      lastRevealSeq = Math.max(lastRevealSeq, ev.seq);
      const threadId =
        ev.threadId && threads().some((t) => t.id === ev.threadId) ? ev.threadId : sel;
      const panelShows =
        columnOpen() &&
        surfaceTab() === "preview" &&
        agentTabByThread()[threadId] === ev.tabId;
      const decision = decideReveal({
        autoShow: browserSettings().autoShowFloatingPreview,
        force: false,
        panelShowsTab: panelShows,
        panelOpen: columnOpen(),
      });
      if (decision === "float") {
        if (threadId === sel) {
          miniPlayer.set({
            url: "",
            title: tabs.find((t) => t.tabId === ev.tabId)?.title ?? "",
            zoom: 1,
            tabId: ev.tabId,
          });
        } else {
          pendingRevealByThread.set({ ...pendingRevealByThread(), [threadId]: ev.tabId });
        }
      } else if (decision === "focus-panel") {
        agentTabByThread.set({ ...agentTabByThread(), [threadId]: ev.tabId });
        if (threadId === sel) openRightTab("preview");
      }
    }
    const pending = pendingRevealByThread()[sel];
    if (pending && browserSettings().autoShowFloatingPreview && !miniPlayer()) {
      miniPlayer.set({ url: "", title: "", zoom: 1, tabId: pending });
      const next = { ...pendingRevealByThread() };
      delete next[sel];
      pendingRevealByThread.set(next);
    }
    if (
      prevColumnOpenForAgent &&
      !columnOpen() &&
      browserSettings().autoShowFloatingPreview &&
      agentTabByThread()[sel] &&
      !miniPlayer()
    ) {
      miniPlayer.set({ url: "", title: "", zoom: 1, tabId: agentTabByThread()[sel] });
    }
    prevColumnOpenForAgent = columnOpen();
  };
  setInterval(() => void tickAgentBrowser(), 2500);
  const updateBrowserSettings = (patch: Partial<BrowserSettings>) => {
    const next = { ...browserSettings(), ...patch };
    browserSettings.set(next);
    void saveBrowserSettings(next);
  };
  const deleteArchivedThreads = () => {
    const next = threads().filter((t) => !t.archived);
    threads.set(next);
    if (!next.some((t) => t.id === selectedId())) {
      const fallback = next.find((t) => t.pinned) ?? next[0];
      if (fallback) selectedId.set(fallback.id);
    }
  };  const snoozeThread = (threadId: string, untilMs: number) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId ? { ...t, snoozedUntil: untilMs, wokeAt: undefined } : t,
      ),
    );
  };
  const wakeThreadNow = (threadId: string) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId ? { ...t, snoozedUntil: undefined } : t,
      ),
    );
  };
  const dismissWoke = (threadId: string) => {
    threads.set(
      threads().map((t) => (t.id === threadId ? { ...t, wokeAt: undefined } : t)),
    );
  };
  const processSnoozeWakes = () => {
    const now = Date.now();
    if (!threads().some((t) => t.snoozedUntil != null && t.snoozedUntil <= now)) {
      return;
    }
    threads.set(
      threads().map((t) =>
        t.snoozedUntil != null && t.snoozedUntil <= now
          ? { ...t, snoozedUntil: undefined, wokeAt: now }
          : t,
      ),
    );
  };
  const snoozeDialogThread = signal<string | null>(null);
  const snoozeDialogMinutes = signal("60");
  const snoozeDialogError = signal("");
  const applyCustomSnooze = () => {
    const threadId = snoozeDialogThread();
    if (!threadId) return;
    const minutes = Number(snoozeDialogMinutes());
    if (!Number.isFinite(minutes) || minutes <= 0) {
      snoozeDialogError.set(t("Enter a number of minutes."));
      return;
    }
    snoozeThread(threadId, Date.now() + Math.round(minutes) * 60000);
    snoozeDialogThread.set(null);
  };
  const bots = signal<BotRecord[]>([]);
  // Bot context delivery hashes (original BotContextService cache in
  // miniature): direct/mentioned persona is re-sent only on change.
  const botTurnDelivered = new Map<string, string>();
  const botMentionDelivered = new Map<string, string>();
  const secretProviders = signal<SecretProviderEntry[]>([]);
  const deviceHosts = signal<DeviceHostsState>({ ssh: [], eas: [], simlock: [] });
  const environments = signal<EnvironmentRecord[]>([]);
  const userProjects = signal<UserProjectRecord[]>([]);
  const projectOverrides = signal<ProjectOverridesMap>({});
  const updateProjectOverride = (projectId: string, patch: Partial<ProjectOverride>) => {
    const next = {
      ...projectOverrides(),
      [projectId]: { ...(projectOverrides()[projectId] ?? {}), ...patch },
    };
    projectOverrides.set(next);
    void saveProjectOverrides(next);
  };
  const providerUpdateList = (): { name: string; latestVersion: string }[] => {
    if (!threadDefaults().checkProviderUpdates) return [];
    const probes = providerProbes();
    const out: { name: string; latestVersion: string }[] = [];
    for (const inst of providerInstances()) {
      const adv = providerVersionAdvisory(inst, probes[inst.driver]);
      if (adv) out.push({ name: inst.displayName, latestVersion: adv.latestVersion });
    }
    return out;
  };
  const renameProject = (projectId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    updateProjectOverride(projectId, { name: trimmed });
  };
  const envSettings = signal<EnvironmentSettingsMap>({});
  const peerLinks = signal<Record<string, PeerLinkRecord[]>>({});
  const settingsScopeEnv = signal<string>("all");
  const settingsScopeProject = signal<string>("");
  const botMemoryTarget = signal<string | null>(null);
  const botEditTarget = signal<string | null>(null);
  const setBots = (next: BotRecord[]) => {
    bots.set(next);
    void saveBots(next);
  };
  const botProjectOf = (bot: BotRecord): Project => ({
    id: "bot:" + bot.slug,
    name: bot.title,
    path: bot.workspaceRoot,
    initials:
      bot.title
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join("") || "B",
    badgeColor: "#0284c7",
  });
  const withProjectOverrides = (list: Project[]): Project[] => {
    const ov = projectOverrides();
    const merged: Project[] = [];
    for (const p of list) {
      const o = ov[p.id];
      if (o?.removed) continue;
      if (!o) {
        merged.push(p);
        continue;
      }
      merged.push({
        ...p,
        ...(o.name ? { name: o.name, initials: userProjectInitials(o.name) } : {}),
        ...(o.pinned ? { pinned: true } : {}),
        ...(o.archived ? { archived: true } : {}),
        ...("icon" in o ? { icon: o.icon } : {}),
      });
    }
    // Original: pinned projects come first in project pickers.
    return [...merged.filter((p) => p.pinned), ...merged.filter((p) => !p.pinned)];
  };
  const mergedSettingsProjects = (): Project[] =>
    withProjectOverrides([...projects, ...userProjects().map(userProjectOf)]);
  const allProjects = (): Project[] => {
    const list = [...mergedSettingsProjects(), ...bots().map(botProjectOf)];
    // The no-project pseudo-project exists only once a thread uses it (it is
    // a picker row, not a sidebar section of its own from the start).
    if (threads().some((t) => t.projectId === SCRATCH_PROJECT_ID)) {
      list.push({
        id: SCRATCH_PROJECT_ID,
        name: t("No project"),
        path: appDataDir() + "/scratch",
        initials: "",
        badgeColor: "gray",
      });
    }
    // Manual project order: listed projects first, the rest keep their order.
    return general().sidebarProjectSortOrder === "manual"
      ? orderProjectsByIds(list, general().sidebarProjectOrder)
      : list;
  };
  for (let i = 1; i <= 9; i++) {
    keymap.bind(`mod+${i}`, () => {
      // While the project picker is open, ⌘1-9 pick its rows (original
      // palette jump numbers); otherwise they jump between threads.
      if (paletteOpen() && paletteMode() === "new-thread-in") {
        const item = paletteFiltered().items[i - 1];
        if (item) runPaletteCommand(item);
        return;
      }
      const target = orderThreadsForJump(threads(), Date.now())[i - 1];
      if (target) selectThread(target.id);
    });
  }  const navGo = (delta: number) => {
    const hist = navHistory();
    const next = Math.min(hist.length - 1, Math.max(0, navIndex() + delta));
    if (next === navIndex() || !hist[next]) return;
    navIndex.set(next);
    const loc = hist[next];
    navReplay = true;
    if (threads().some((t) => t.id === loc.threadId)) selectThread(loc.threadId);
    if (loc.section !== null) {
      settingsSection.set(loc.section);
      settingsOpen.set(true);
    } else {
      settingsOpen.set(false);
    }
    navCurrent = loc;
    navReplay = false;
  };
  keymap.bind(
    "escape",
    () => {
      if (pullRequestsOpen() || issuesOpen()) closeGitHubPages();
      else if (usageOpen()) usageOpen.set(false);
      else if (paletteOpen()) {
        paletteOpen.set(false);
        paletteMode.set("root");
      }
      else if (settingsOpen()) settingsOpen.set(false);
      else if (activeStreams.has(selectedId())) {
        void stopGeneration(selectedId(), workspaceEnvForProject(selected().projectId));
      }
    },
    { when: "always" },
  );
  // Remaining default keybindings (original DEFAULT_KEYBINDINGS subset
  // wired to existing NSH surfaces; see docs/PLAN.md M30 for the rest).
  const cycleThreadByKey = (delta: number) => {
    const list = threads().filter((t) => !t.archived);
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === selectedId());
    const next = list[(idx + delta + list.length) % list.length];
    if (next) selectThread(next.id);
  };

  // Remappable shortcuts (src/keybindings.ts): the settings page records a
  // keystroke per command and the app rebuilds these bindings when it does.
  const appKeybindingHandlers: Record<string, () => void> = {
    "sidebar.toggle": () => sidebarOpen.set(!sidebarOpen()),
    "terminal.toggle": () => toggleBottomTerminal(),
    "diff.toggle": () => {
      if (surfaceTab() === "diff" && columnOpen()) setColumnOpen(false);
      else openRightTab("diff");
    },
    "preview.toggle": () => {
      if (surfaceTab() === "preview" && columnOpen()) setColumnOpen(false);
      else openRightTab("preview");
    },
    "rightPanel.close": () => {
      if (settingsOpen()) settingsOpen.set(false);
      else if (columnOpen()) setColumnOpen(false);
    },
    "navigation.back": () => navGo(-1),
    "navigation.forward": () => navGo(1),
    "filePicker.toggle": () => {
      filePickerOpen.set(!filePickerOpen());
      if (filePickerOpen()) filePickerQuery.set("");
    },
    "usage.toggle": () => {
      usageOpen.set(!usageOpen());
    },
    "palette.toggle": () => {
      paletteOpen.set(!paletteOpen());
      if (paletteOpen()) {
        paletteMode.set("root");
        paletteQuery.set("");
        paletteSel.set(0);
      }
    },
    "threadPanel.toggle": () => toggleDetails(),
    "rightPanel.toggle": () => setColumnOpen(!columnOpen()),
    "rightPanel.newTerminal": () => {
      openRightTab("terminal");
      setColumnOpen(true);
    },
    "chat.new": () => requestNewThread(),
    "chat.newLocal": () => newThread(),
    "chat.newWithoutProject": () => {
      if (paletteOpen() && paletteMode() === "new-thread-in") {
        const item = paletteFiltered().items.find((i) => i.noProject);
        if (item) runPaletteCommand(item);
        return;
      }
      startScratchThread();
    },
    "thread.previous": () => cycleThreadByKey(-1),
    "thread.next": () => cycleThreadByKey(1),
    "thread.settle": () => {
      const cur = selected();
      setThreadSettled(cur.id, cur.settled !== true);
    },
    "thread.pin": () => togglePinThread(selected().id),
    "thread.undo": () => {
      const t = selected();
      if (activeStreams.has(t.id)) return;
      const lastUser = [...t.messages].reverse().find((m) => m.role === "user");
      if (lastUser) undoTurn(t.id, lastUser.id);
    },
    "editor.openFavorite": () => {
      const def = preferredEditorDef();
      const path =
        selected().workspacePath ??
        allProjects().find((p) => p.id === selected().projectId)?.path ??
        "";
      if (def && path) void openInEditor(def.app, path);
    },
    "appearance.cycle": () => {
      const order = ["system", "light", "dark"] as const;
      const next = order[(order.indexOf(appearance().mode) + 1) % order.length];
      appearance.set({ ...appearance(), mode: next });
    },
  };
  let appKeybindingDisposers: Array<() => void> = [];
  effect(() => {
    void keybindingOverrides();
    for (const dispose of appKeybindingDisposers) dispose();
    appKeybindingDisposers = [];
    for (const [id, handler] of Object.entries(appKeybindingHandlers)) {
      const key = keybindingKey(id);
      if (!key) continue;
      try {
        appKeybindingDisposers.push(keymap.bind(key, handler));
      } catch {}
    }
  });
  // Chat: New also keeps the original's second default key.
  keymap.bind("mod+shift+o", () => requestNewThread());

  const requestedPreview = signal<{ seq: number; url: string } | null>(null);
  let previewReqSeq = 0;
  const actionRun = signal<{ name: string; command: string; cwd: string; id: string } | null>(null);
  const runProjectAction = (projectId: string, action: ProjectAction) => {
    if (!action.command.trim()) return;
    const cwd = allProjects().find((p) => p.id === projectId)?.path ?? "";
    settingsOpen.set(false);
    actionRun.set({
      name: action.name || action.command,
      command: action.command,
      cwd,
      id: "action-" + Date.now(),
    });
    if (action.autoOpenPreview && action.previewUrl?.trim()) {
      requestedPreview.set({ seq: ++previewReqSeq, url: action.previewUrl.trim() });
      openRightTab("preview");
    }
  };
  const activeProjectActions = () => [
    ...(projectSettings()["__all"]?.actions ?? []),
    ...(projectSettings()[selected().projectId]?.actions ?? []),
  ];  const toast = signal<{ threadId: string; title: string; body: string } | null>(null);
  let toastTimer: number | undefined;
  /** Threads with a title generation in flight (original
   * titleRegeneration); sidebar row titles dim while generating. */
  const titleRegeneratingIds = signal<string[]>([]);
  const setTitleRegenerating = (threadId: string, on: boolean) => {
    const cur = titleRegeneratingIds();
    titleRegeneratingIds.set(
      on
        ? cur.includes(threadId)
          ? cur
          : [...cur, threadId]
        : cur.filter((x) => x !== threadId),
    );
  };
  // GitHub star prompt (original GitHubStarPrompt): after more than
  // five sent prompts, ask once per session until dismissed, unless
  // the GitHub account already starred pingdotgg/t3code.
  const STAR_PROMPT_SENT_KEY = "t1code-nsh.github-star-prompt.sent.v1";
  const STAR_PROMPT_DISMISSED_KEY = "t1code-nsh.github-star-prompt.dismissed.v1";
  const starPromptShown = signal(false);
  let starPromptShownThisSession = false;
  const dismissStarPrompt = () => {
    starPromptShown.set(false);
    void Storage.setItem(STAR_PROMPT_DISMISSED_KEY, "true").catch(() => {});
  };
  const recordStarPromptSent = () => {
    if (starPromptShownThisSession) return;
    void (async () => {
      try {
        if ((await Storage.getItem(STAR_PROMPT_DISMISSED_KEY)) === "true") return;
        const sent = Number((await Storage.getItem(STAR_PROMPT_SENT_KEY)) ?? "0") + 1;
        await Storage.setItem(STAR_PROMPT_SENT_KEY, String(sent));
        if (sent <= 5) return;
      } catch {
        return;
      }
      starPromptShownThisSession = true;
      try {
        const starred = await ghRun("api /user/starred/pingdotgg/t3code", null);
        if (starred !== null) {
          dismissStarPrompt();
          return;
        }
      } catch {
        // fall through and ask
      }
      try {
        if ((await Storage.getItem(STAR_PROMPT_DISMISSED_KEY)) === "true") return;
      } catch {
        return;
      }
      starPromptShown.set(true);
    })();
  };
  let beepSound: Sound | null = null;
  let beepLoading: Promise<Sound> | null = null;
  const playBeep = () => {
    try {
      if (!beepSound) {
        if (!beepLoading) {
          beepLoading = (async () => {
            if (!(await Sound.available().catch(() => false))) {
              throw new Error("unavailable");
            }
            return Sound.load(makeBeepWav());
          })();
        }
        void beepLoading
          .then((s) => {
            beepSound = s;
            s.play();
          })
          .catch(() => {});
        return;
      }
      beepSound.play();
    } catch {}
  };
  const notifyThread = (
    threadId: string,
    kind: "finished" | "failed" | "approval",
  ) => {
    if (threadId === selectedId()) return;
    const thread = threads().find((x) => x.id === threadId);
    if (!thread) return;
    const body =
      kind === "approval"
        ? t("Waiting for approval")
        : kind === "failed"
          ? t("Failed")
          : t("Done");
    const g = general();
    if (g.inAppNotificationsEnabled) {
      toast.set({ threadId, title: thread.title, body });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.set(null), 5000);
    }
    if (
      g.notificationMode === "notifications" ||
      g.notificationMode === "notifications-and-sound"
    ) {
      void Notifications.show({
        id: `thread-${threadId}`,
        title: thread.title,
        body,
      }).catch(() => {});
    }
    if (g.notificationMode === "sound" || g.notificationMode === "notifications-and-sound") {
      playBeep();
    }
  };
  const selectedId = signal(initialThreads[0].id);
  const openRightTabs = signal<RightTab[]>([]);
  const surfaceTab = signal<RightTab | null>(null);
  // Proactive panels (original useProactivePanels +
  // observeProactivePanelUserChoice): a panel the user opened, closed
  // or switched since the turn started wins over the automatic one.
  const panelUserActionRev = signal(0);
  const notePanelUserAction = () => panelUserActionRev.set(panelUserActionRev() + 1);
  // Panel open/close motion (original settings.panelAnimationMs): NSH has
  // no animated resizable panels, so the frames the change moves are
  // animated for that duration before the toggle commits.
  let rightPanelRef: ViewRef | null = null;
  const animatePanelFrames = () => {
    const ms = appearance().panelAnimationMs;
    if (!ms || !rightPanelRef) return;
    try {
      rightPanelRef.animateLayout({ duration: ms });
    } catch {}
  };
  const openRightTab = (tab: RightTab) => {
    if (!openRightTabs().includes(tab)) {
      openRightTabs.set([...openRightTabs(), tab]);
    }
    surfaceTab.set(tab);
    setColumnOpen(true);
  };
  const requestedSideThreadId = signal<string | null>(null);
  const openRelatedThread = (tid: string) => {
    if (general().sideThreadOpenTarget === "main") {
      selectThread(tid);
      return;
    }
    requestedSideThreadId.set(tid);
    openRightTab("side-chat");
  };
  const closeRightTab = (tab: RightTab, force = false) => {
    notePanelUserAction();
    if (tab === "side-chat") {
      // Closing the side-chat tab discards a still-empty side fork of
      // the current thread (original onlyIfUnused delete).
      const sourceId = selected()?.id;
      if (sourceId) {
        threads.set(
          threads().filter((x) => !(x.sideChatPending && x.sideChatOf === sourceId)),
        );
      }
    }
    if (
      tab === "terminal" &&
      !force &&
      general().confirmTerminalClose &&
      openRightTabs().includes(tab)
    ) {
      requestTerminalClose(() => closeRightTab(tab, true));
      return;
    }
    if (tab === "terminal") {
      void killTerminalSession(
        panelTerminalSessionKey(
          selected().workspacePath ??
            (selected().projectId
              ? (allProjects().find((p) => p.id === selected().projectId)?.path ?? "")
              : ""),
          workspaceEnvForProject(selected().projectId)?.id,
        ),
      );
    }
    const remaining = openRightTabs().filter((x) => x !== tab);
    openRightTabs.set(remaining);
    if (surfaceTab() === tab) {
      surfaceTab.set(remaining.length > 0 ? remaining[remaining.length - 1] : null);
    }
  };
  // Two-column by default: the third column (right panel) starts
  // collapsed — PanelRight toggles the third column, not the details card.
  // The details card follows the original rightPanelStore semantics:
  // per-thread visibility defaulting to inlineOpen:true / popoverOpen:false,
  // so in the normal (wide-enough) state the card is a resident inline
  // floating card, and only narrow canvases demote it to a SquareMenu
  // popover (resolveThreadDetailsCardMode; the canvas is measured with
  // onLayout below). SquareMenu toggles whichever presentation is active.
  const detailsVisibility = signal<Record<string, ThreadPanelVisibility>>({});
  const canvasSize = signal({ width: 0, height: 0 });
  const threadFindOpen = signal(false);
  const columnOpen = signal(false);
  const detailsVisFor = (id: string): ThreadPanelVisibility =>
    detailsVisibility()[id] ?? DEFAULT_THREAD_PANEL_VISIBILITY;
  const setDetailsVis = (id: string, patch: Partial<ThreadPanelVisibility>) => {
    if (!id) return;
    const cur = detailsVisFor(id);
    const next = { ...cur, ...patch };
    if (next.inlineOpen === cur.inlineOpen && next.popoverOpen === cur.popoverOpen) return;
    const map = { ...detailsVisibility() };
    // Mirror updateThreadPanelVisibilityMap: the default-equivalent state
    // is represented by having no entry at all.
    if (next.inlineOpen && !next.popoverOpen) delete map[id];
    else map[id] = next;
    detailsVisibility.set(map);
  };
  // Canvas height excludes the 52px thread header inside ThreadView.
  const detailsCardWidth = () => Math.round(17.5 * appearance().interfaceSize);
  const detailsCardMode = () =>
    resolveThreadDetailsCardMode(
      canvasSize().width,
      canvasSize().height - 52,
      detailsCardWidth(),
    );
  const detailsCardMaxHeight = () => {
    const canvasHeight = canvasSize().height - 52;
    if (canvasHeight <= 0) return 0;
    const topInset = threadFindOpen() ? 36 + THREAD_DETAILS_CARD_GAP : 0;
    return Math.max(
      0,
      canvasHeight - THREAD_DETAILS_CARD_GAP - topInset - THREAD_DETAILS_CARD_GAP,
    );
  };
  const setThreadEnvMode = (mode: "local" | "worktree") => {
    const id = selectedId();
    threads.set(threads().map((t) => (t.id === id ? { ...t, envMode: mode } : t)));
  };
  const detailsCardOpen = () => {
    const vis = detailsVisFor(selectedId());
    return detailsCardMode() === "inline" ? vis.inlineOpen : vis.popoverOpen;
  };
  const toggleDetails = () => {
    const id = selectedId();
    const vis = detailsVisFor(id);
    if (detailsCardMode() === "inline") {
      // ThreadDetailsCard clears a stale popover flag when the card is inline.
      setDetailsVis(id, { inlineOpen: !vis.inlineOpen, popoverOpen: false });
    } else {
      setDetailsVis(id, { popoverOpen: !vis.popoverOpen });
    }
  };
  const dismissDetailsPopover = () =>
    setDetailsVis(selectedId(), { popoverOpen: false });
  // Placement below the 52px header: gap 12 from the canvas top, pushed
  // under the find bar by its reserved height (36 + gap) while it is open.
  const detailsCardStyle = () => {
    const topInset = threadFindOpen() ? 36 + THREAD_DETAILS_CARD_GAP : 0;
    const canvasHeight = canvasSize().height - 52;
    const style: {
      position: "absolute";
      top: number;
      right: number;
      width: number;
      zIndex: number;
      maxHeight?: number;
    } = {
      position: "absolute",
      top: 52 + THREAD_DETAILS_CARD_GAP + topInset,
      right: THREAD_DETAILS_CARD_GAP,
      width: detailsCardWidth(),
      zIndex: 20,
    };
    if (canvasHeight > 0) {
      style.maxHeight = detailsCardMaxHeight();
    }
    return style;
  };
  // Mirror the original updateThread transitions: opening the right panel
  // clears the popover flag; closing it promotes a popover-only request
  // back to a resident inline card.
  /** The terminal drawer's open/close motion at the panel animation
   * duration (settings.panelAnimationMs); LayoutAnimation animates the
   * insertion/removal the toggle causes. */
  const toggleBottomTerminal = () => {
    const ms = appearance().panelAnimationMs;
    if (ms) {
      try {
        LayoutAnimation.configureNext({
          duration: ms,
          create: { duration: ms, property: "opacity" },
          update: { duration: ms },
          delete: { duration: ms, property: "opacity" },
        });
      } catch {}
    }
    bottomTerminalOpen.set(!bottomTerminalOpen());
  };
  const setColumnOpen = (next: boolean) => {
    const cur = columnOpen();
    if (cur === next) return;
    notePanelUserAction();
    animatePanelFrames();
    columnOpen.set(next);
    const vis = detailsVisFor(selectedId());
    if (!cur && next && vis.popoverOpen) {
      setDetailsVis(selectedId(), { popoverOpen: false });
    } else if (cur && !next && vis.popoverOpen && !vis.inlineOpen) {
      setDetailsVis(selectedId(), { inlineOpen: true });
    }
  };
  effect(() => {
    if (detailsCardMode() !== "inline") return;
    const id = selectedId();
    if (detailsVisFor(id).popoverOpen) setDetailsVis(id, { popoverOpen: false });
  });
  const bottomTerminalOpen = signal(false);
  const lastUsageByThread = signal<Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>>({});
  const availableEditors = signal<string[] | undefined>(undefined);
  const lastEditorId = signal<string | null>(null);
  const preferredEditorDef = () => {
    const avail = availableEditors() ?? [];
    const stored = lastEditorId();
    if (stored && avail.includes(stored)) {
      return EDITOR_DEFINITIONS.find((d) => d.id === stored) ?? null;
    }
    return EDITOR_DEFINITIONS.find((d) => avail.includes(d.id)) ?? null;
  };
  const settingsOpen = signal(false);
  // Record navigation locations (thread switches, settings open/page
  // changes) unless navGo is replaying one.
  effect(() => {
    const loc: NavLoc = {
      threadId: selectedId(),
      section: settingsOpen() ? settingsSection() : null,
    };
    if (navReplay) {
      navCurrent = loc;
      return;
    }
    if (
      navCurrent !== null &&
      navCurrent.threadId === loc.threadId &&
      navCurrent.section === loc.section
    ) {
      return;
    }
    navCurrent = loc;
    const hist = navHistory();
    const idx = navIndex();
    const next = [...hist.slice(0, idx + 1), loc].slice(-100);
    navHistory.set(next);
    navIndex.set(next.length - 1);
  });
  const settingsViewport = signal({ width: 0, height: 0 });
  // AppRouteModal viewport padding: p-6 (pt below the native titlebar),
  // lg:p-10 at >=1024px; popup caps at 80rem x 60rem.
  const settingsPad = () => {
    const pad = settingsViewport().width >= 1024 ? 40 : 24;
    let tb = 0;
    try {
      tb = currentWindow().titleBar().height;
    } catch {}
    return { pad, top: Math.max(pad, tb) };
  };
  const appearance = signal<AppearanceSettings>(DEFAULT_APPEARANCE);
  const modelPrefs = signal<ModelPrefs>(DEFAULT_MODEL_PREFS);
  const openDiff = () => {
    // Opening the panel clears only the popover flag (updateThread); a
    // resident inline card stays, unless the narrower canvas demotes it.
    openRightTab("diff");
  };
  const agentNote = signal("");
  const files = signal<string[]>(demoFiles);
  const previewFile = signal<{ path: string; kind: string; content: string; absPath: string; truncated: boolean } | null>(null);
  const filePickerOpen = signal(false);
  const paletteOpen = signal(false);
  /** Palette page: root results, or the "new-thread-in" project picker the
   * original opens from chat.new (CommandPalette open: "new-thread-in"). */
  const paletteMode = signal<"root" | "new-thread-in">("root");
  const botDeleteTarget = signal<string | null>(null);
  const threadConfirmTarget = signal<{
    kind: "delete" | "archive" | "unpin" | "terminal-close" | "remove-project";
    id: string;
    proceed?: () => void;
  } | null>(null);
  const botDeleteFiles = signal(false);
  const paletteQuery = signal("");
  const paletteSel = signal(0);
  const filePickerQuery = signal("");
  const selectFile = (relPath: string) => {
    const root = lastRootDir;
    if (!root || !relPath) return;
    void loadFilePreview(root, relPath, lastWorkspaceEnv).then((preview) => {
      if (preview) previewFile.set(preview);
    });
  };
  const refreshFiles = () => {
    const root = lastRootDir;
    if (!root) return;
    void loadProjectFiles(root, 2, 200, lastWorkspaceEnv)
      .then((list) => {
        files.set(list.length ? list : ["(empty directory)"]);
      })
      .catch((e) => {
        filesNote.set(`Demo file tree — real read failed (${errorText(e)})`);
      });
  };
  const filePickerRows = () => {
    const q = filePickerQuery().trim().toLowerCase();
    const stack: string[] = [];
    const rows: { relPath: string; name: string }[] = [];
    for (const label of files()) {
      const depth = Math.floor((label.length - label.trimStart().length) / 2);
      const trimmed = label.trim();
      const isDir = trimmed.endsWith("/");
      const name = isDir ? trimmed.slice(0, -1) : trimmed;
      stack.length = depth;
      if (isDir) {
        stack[depth] = name;
      } else if (name && name !== "(empty directory)") {
        const relPath = [...stack.slice(0, depth), name].join("/");
        if (!q || relPath.toLowerCase().includes(q)) rows.push({ relPath, name });
      }
    }
    return rows.slice(0, 80);
  };
  const pickFile = (relPath: string) => {
    filePickerOpen.set(false);
    filePickerQuery.set("");
    openRightTab("files");
    selectFile(relPath);
  };
  const filesNote = signal("Demo file tree (loading real files…)");
  const diffText = signal(demoPatch);
  /** The commit the uncommitted diff is compared against (diff panel scope). */
  const diffBase = signal<string | null>(null);
  const commitOptions = signal<{ sha: string; subject: string }[]>([]);
  /** Local/remote branch choices for the diff base (original base refs). */
  const baseRefChoices = signal<BaseRefChoice[]>([]);
  const diffNote = signal("Demo patch (loading git diff…)");
  const diffTruncated = signal(false);
  const diffTotals = signal(countPatchLines(demoPatch));
  const branchDiffText = signal<string | null>(null);
  const branchDiffTruncated = signal(false);
  const branchDiffTotals = signal({ additions: 0, deletions: 0 });
  const branchDiffLoading = signal(false);

  // Milestone 4: load persisted threads once, then save on every change.
  // `persistenceReady` guards the race where the save effect would
  // otherwise overwrite stored state with the demo seed before load ends.
  let persistenceReady = false;
  let modelPrefsReady = false;
  let detailsVisibilityReady = false;
  void (async () => {
    appearance.set(await loadAppearance());
    const lang = await loadLanguageSetting();
    languageSetting.set(lang);
    applyLanguageSetting(lang);
    general.set(await loadGeneralSettings());
    void loadTerminalThreads();
    void loadKeybindingOverrides();
    try {
      const lastEditor = await Storage.getItem(LAST_EDITOR_STORAGE_KEY);
      if (lastEditor) lastEditorId.set(lastEditor);
    } catch {}
    void probeAvailableEditors().then((ids) => availableEditors.set(ids));
    const loadedProviders = await loadProviderInstances();
    providerInstances.set(loadedProviders);
    providerProbes.set(await loadProviderProbes());
    usageSources.set(await loadUsageSources());
    textGenerators.set(await loadTextGenerators());
    applyProviderServe(loadedProviders);
    try {
      Notifications.on("press", ({ id }) => {
        const tid = id.startsWith("thread-") ? id.slice("thread-".length) : null;
        if (tid && threads().some((x) => x.id === tid)) selectedId.set(tid);
      });
    } catch {}
    modelPrefs.set(await loadModelPrefs());
    modelPrefsReady = true;
    detailsVisibility.set(await loadThreadPanelVisibility());
    detailsVisibilityReady = true;
    projectSettings.set(await loadProjectSettings());
    worktreeSettings.set(await loadWorktreeSettings());
    sourceControlSettings.set(await loadSourceControlSettings());
    threadDefaults.set(await loadThreadDefaults());
    scheduledState.set(await loadScheduledTasks());
    scheduledLoaded.set(true);
    labsSettings.set(await loadLabsSettings());
    void probeMachineName().then((n) => {
      if (n) machineName.set(n);
    });
    bots.set(
      (await loadBots()).map((b) =>
        b.workspaceRoot ? b : { ...b, workspaceRoot: botWorkspaceDir(b.slug) },
      ),
    );
    botsLoaded.set(true);
    secretProviders.set(await loadSecretProviders());
    deviceHosts.set(await loadDeviceHosts());
    environments.set(await loadEnvironments());
    userProjects.set(await loadUserProjects());
    projectOverrides.set(await loadProjectOverrides());
    envSettings.set(await loadEnvironmentSettings());
    // The Tools MCP servers the provider sees: the OpenCode config content is
    // assembled when serve starts, so seed them before the first turn.
    try {
      setProviderMcpServers(
        envSettings()[LOCAL_ENVIRONMENT_ID]?.mcpServers ?? (await loadMcpServers()),
      );
    } catch {}
    peerLinks.set(await loadPeerLinks());
    snapShotSettings.set(await loadSnapShotSettings());
    // A sweep marker left by the last quit must not kill this run's shells.
    void clearTerminalSweepMarker();
    // The local environment server (source: a supervised backend process).
    void startEnvironmentServer();
    browserSettings.set(await loadBrowserSettings());
    if (browserSettings().agentBrowserAccess) {
      void ensureBrowserSidecar();
    }
    tickScheduledTasks();
    try {
      const rawCollapsed = await Storage.getItem(
        "t1code-nsh.sidebar-collapsed-groups.v1",
      );
      const parsed = rawCollapsed ? (JSON.parse(rawCollapsed) as unknown) : null;
      if (Array.isArray(parsed)) {
        collapsedGroups.set(parsed.filter((x): x is string => typeof x === "string"));
      }
    } catch {}
    try {
      const rawWidth = await Storage.getItem("t1code-nsh.sidebar-width.v1");
      const w = rawWidth ? parseInt(rawWidth, 10) : NaN;
      if (Number.isFinite(w)) {
        sidebarWidth.set(Math.max(208, w));
      }
      const rawOpen = await Storage.getItem("t1code-nsh.sidebar-open.v1");
      if (rawOpen === "false") sidebarOpen.set(false);
    } catch {}
    sidebarStateLoaded.set(true);
    // Startup auto-pull for projects that opted in (original runs at
    // startup and on the fetch interval; NSH: startup only).
    for (const proj of projects) {
      if (projectSettings()[proj.id]?.autoPull) {
        void autoPullProject(proj.path).then((res) => {
          if (res.pulled) {
            agentNote.set(t("Auto-pulled %{name}", { name: proj.name }));
          } else if (res.reason !== "up-to-date") {
            agentNote.set(
              t("Auto-pull skipped for %{name}: %{reason}", {
                name: proj.name,
                reason: res.reason,
              }),
            );
          }
        });
      }
    }
    const saved = await loadPersisted();
    if (saved) {
      applyPersistedSessions(saved);
      // Pending approvals persisted from a previous app session can no
      // longer be answered (their generation ended with that session):
      // render them as expired instead of live buttons.
      threads.set(
        saved.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.role === "approval" && m.approvalState === "pending"
              ? { ...m, approvalState: "expired" as const }
              : m,
          ),
        })),
      );
      selectedId.set(saved.selectedId);
      if (threads().find((t) => t.id === selectedId())?.archived) {
        const firstActive = threads().find((t) => !t.archived);
        if (firstActive) selectedId.set(firstActive.id);
      }
    }
    // No stream survives a restart: a persisted `running` status is stale.
    if (threads().some((t) => t.status === "running")) {
      threads.set(threads().map((t) => (t.status === "running" ? { ...t, status: "idle" as const } : t)));
    }
    persistenceReady = true;
    // Auto-settle sweep (original ThreadSettlementService): persisted
    // threads idle beyond sidebarAutoSettleAfterDays settle on load.
    // Demo seeds never reach this branch (saved is null for them).
    if (saved) {
      const tdNow = threadDefaults();
      const days = tdNow.sidebarAutoSettleAfterDays;
      if (days !== null) {
        const nowMs = Date.now();
        threads.set(
          threads().map((t) =>
            shouldAutoSettleThread({
              thread: t,
              nowMs,
              afterDays: days,
              keepPullRequests: tdNow.sidebarAutoSettleKeepPullRequests,
              hasPullRequest: false,
              isRunning: t.status === "running",
              hasQueued: false,
            })
              ? { ...t, settled: true }
              : t,
          ),
        );
      }
    }
    processSnoozeWakes();
  })();
  effect(() => {
    const anyRunning = threads().some((t) => t.status === "running");
    setKeepAwake(anyRunning && threadDefaults().keepAwake);
  });
  effect(() => {
    const snapshot = currentPersisted(threads(), selectedId());
    if (persistenceReady) void savePersisted(snapshot);
  });
  let appearanceReady = false;
  void loadAppearance().then((loaded) => {
    appearance.set(loaded);
    appearanceReady = true;
  });
  effect(() => {
    const current = appearance();
    applyAppearance(current);
    applyScrollbarTheme(resolvedSchemeOf(current.mode));
    if (appearanceReady) void saveAppearance(current);
  });
  // Window title (original resolveWindowTitle): desktop format is
  // "{project} / {thread}"; the screen-reader variant prefixes the
  // thread status and reads "{thread} - {project}".
  effect(() => {
    const srOn = general().screenReaderWindowTitle;
    const th = selected();
    const proj = allProjects().find((p) => p.id === th.projectId);
    const statusWord = !srOn
      ? null
      : threadPendingApproval(th)
        ? t("Needs approval")
        : th.status === "waiting"
          ? t("Needs your input")
          : th.status === "running"
            ? t("Working")
            : null;
    const title = !th.title
      ? statusWord
        ? `${statusWord}: t1code-nsh`
        : "t1code-nsh"
      : srOn
        ? `${statusWord ? `${statusWord}: ` : ""}${th.title}${proj ? ` - ${proj.name}` : ""}`
        : proj
          ? `${proj.name} / ${th.title}`
          : th.title;
    try {
      currentWindow().set({ title });
    } catch {}
  });
  effect(() => {
    const prefs = modelPrefs();
    if (modelPrefsReady) void saveModelPrefs(prefs);
  });
  effect(() => {
    const map = detailsVisibility();
    if (detailsVisibilityReady) void saveThreadPanelVisibility(map);
  });
  const catalogCache = signal<ModelCatalog | null>(null);
  // Warm the OpenCode serve + model catalog in the background at
  // startup so the model picker and first send don't pay for it.
  effect(() => {
    void loadCatalogCache().then((c) => {
      if (c) catalogCache.set(c);
    });
    void ensureOpenCode().then((a) => {
      if (a.ok) {
        void fetchModelCatalog({ instances: catalogInstances() })
          .then(async (c) => {
            catalogCache.set(c);
            const merged = await withPiProvider(c);
            const stdio = await withStdioProviders(merged, catalogInstances());
            catalogCache.set(withReplayProvider(stdio));
          })
          .catch(() => {});
      }
    });
  });

  const selected = () =>
    threads().find((t) => t.id === selectedId()) ?? threads()[0];

  // Milestone 2: real tree + diff for the selected thread's project,
  // demo data as fallback (reason shown in the panel note).
  let loadToken = 0;
  effect(() => {
    const thread = selected();
    const project = allProjects().find((p) => p.id === thread.projectId);
    if (!project) return;
    const token = ++loadToken;
    let home = "~";
    try {
      // process.env.HOME is empty on the macOS host; os.homedir() needs
      // capabilities.homeDir (grants no file access by itself).
      home = homedir() || process.env.HOME || "~";
    } catch {
      try {
        home = process.env.HOME ?? "~";
      } catch {
        // keep ~: loads below fall back to demo data with the reason
      }
    }
    const wsEnv = workspaceEnvForProject(project.id);
    const rawRoot = thread.workspacePath ?? project.path;
    const rootDir = wsEnv ? rawRoot : rawRoot.replace(/^~/, home);
    lastRootDir = rootDir;
    lastWorkspaceEnv = wsEnv;
    void (async () => {
      try {
        const [list, diffResult, summary] = await Promise.all([
          loadProjectFiles(rootDir, 2, 200, wsEnv),
          loadGitDiffResult(rootDir, wsEnv),
          gitStatusSummary(rootDir),
        ]);
        if (token !== loadToken) return;
        files.set(list.length ? list : ["(empty directory)"]);
        previewFile.set(null);
        filesNote.set(`${project.name} — ${rootDir}`);
        diffText.set(diffResult.patch);
        diffTruncated.set(diffResult.truncated);
        diffTotals.set({ additions: diffResult.additions, deletions: diffResult.deletions });
        branchDiffText.set(null);
        diffNote.set(`git diff HEAD — ${project.name}`);
        gitStatus.set(summary);
      } catch (e) {
        if (token !== loadToken) return;
        files.set(demoFiles);
        previewFile.set(null);
        filesNote.set(`Demo file tree — real read failed (${errorText(e)})`);
        diffText.set(demoPatch);
        diffTruncated.set(false);
        diffTotals.set(countPatchLines(demoPatch));
        branchDiffText.set(null);
        diffNote.set(`Demo patch — git diff failed (${errorText(e)})`);
        gitStatus.set(null);
      }
    })();
  });

  const appendToThread = (
    threadId: string,
    role: Message["role"],
    text: string,
    status: Thread["status"] = "idle",
    label?: string,
    extra?: Partial<Message>,
  ): string => {
    const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    threads.set(
      threads().map((t) =>
        t.id !== threadId
          ? t
          : {
              ...t,
              status,
              ...(status === "running" && t.status !== "running"
                ? { runStartedAt: Date.now() }
                : {}),
              messages: [
                ...t.messages,
                { id, role, text, label, createdAt: extra?.createdAt ?? Date.now(), ...extra },
              ],
            },
      ),
    );
    return id;
  };

  const patchMessage = (
    threadId: string,
    messageId: string,
    patch: Partial<Message>,
  ) => {
    threads.set(
      threads().map((t) =>
        t.id !== threadId
          ? t
          : {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, ...patch } : m,
              ),
            },
      ),
    );
  };

  /** Expand/collapse a work row (reasoning trace / tool detail). */
  const toggleExpand = (messageId: string) => {
    threads.set(
      threads().map((t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === messageId ? { ...m, expanded: !m.expanded } : m,
        ),
      })),
    );
  };

  const updateMessage = (
    threadId: string,
    messageId: string,
    text: string,
    status: Thread["status"] = "running",
  ) => {
    threads.set(
      threads().map((t) =>
        t.id !== threadId
          ? t
          : {
              ...t,
              status,
              ...(status === "running" && t.status !== "running"
                ? { runStartedAt: Date.now() }
                : {}),
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, text } : m,
              ),
            },
      ),
    );
  };

  const appendApproval = (threadId: string, req: PermissionRequest) => {
    const id = `approval-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    threads.set(
      threads().map((t) =>
        t.id !== threadId
          ? t
          : {
              ...t,
              status: "running" as const,
              ...(t.status !== "running" ? { runStartedAt: Date.now() } : {}),
              messages: [
                ...t.messages,
                {
                  id,
                  role: "approval" as const,
                  createdAt: Date.now(),
                  text: req.patterns.join("\n"),
                  permissionId: req.id,
                  permissionType: req.permission,
                  patterns: req.patterns,
                  approvalSessionId: req.sessionID,
                  approvalState: "pending" as const,
                },
              ],
            },
      ),
    );
    notifyThread(threadId, "approval");
    return id;
  };

  // Original adapter mapping (toOpenCodePermissionReply): for the v1
  // server both "Allow once" and "Allow session" reply "once" (v1
  // "always" is project-wide, broader than a session).
  const replyApproval = (
    messageId: string,
    decision: "once" | "session" | "reject" | "cancel",
  ) => {
    let target: { sessionId: string; permissionId: string; threadId: string } | null = null;
    for (const thread of threads()) {
      for (const m of thread.messages) {
        if (m.id === messageId && m.role === "approval" && m.permissionId) {
          target = {
            sessionId: m.approvalSessionId ?? "",
            permissionId: m.permissionId,
            threadId: thread.id,
          };
        }
      }
    }
    if (!target) return;
    const { sessionId, permissionId, threadId: targetThreadId } = target;
    void (async () => {
      try {
        await replyPermission(
          sessionId,
          permissionId,
          decision === "reject" ? "reject" : "once",
          workspaceEnvForProject(
            threads().find((t) => t.id === targetThreadId)?.projectId ?? "",
          ),
        );
        threads.set(
          threads().map((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === messageId ? { ...m, approvalState: decision } : m,
            ),
          })),
        );
      } catch (e) {
        agentNote.set(`Permission reply failed: ${errorText(e)}`);
      }
    })();
  };

  // Milestone 1: try real OpenCode; fall back to a demo reply with the
  // reason attached. The fallback keeps the shell usable (and testable
  // headless) on machines without opencode or without the capabilities.
  const toolMessageByPart = new Map<string, string>();

  function drainQueue(threadId: string) {
    const q = queuedByThread()[threadId];
    if (!q?.length || activeStreams.has(threadId)) return;
    const [first, ...rest] = q;
    queuedByThread.set({ ...queuedByThread(), [threadId]: rest });
    startTurn(threadId, first.text, first.attachments);
  }
  const startTurn = (
    threadId: string,
    text: string,
    sendAttachments: AttachmentInput[],
  ) => {
    // The first send promotes a draft to a thread record (original
    // markDraftThreadPromoting in composerDraftStore) and seeds its title
    // (original deriveComposerSendTitle at promotion): a placeholder-
    // titled, message-less thread takes the derived seed immediately; a
    // chosen title (renamed, forked) is kept.
    const seedTitle = (() => {
      const cur = threads().find((x) => x.id === threadId);
      if (!cur || cur.messages.length > 0) return null;
      const current = cur.title.trim();
      if (
        current !== "" &&
        current !== "Untitled thread" &&
        current !== "New thread"
      ) {
        return null;
      }
      return deriveThreadTitle(text, sendAttachments);
    })();
    if (threads().find((x) => x.id === threadId)?.draft) {
      threads.set(
        threads().map((x) =>
          x.id === threadId
            ? { ...x, draft: false, ...(seedTitle ? { title: seedTitle } : {}) }
            : x,
        ),
      );
    } else if (seedTitle) {
      threads.set(
        threads().map((x) => (x.id === threadId ? { ...x, title: seedTitle } : x)),
      );
    }
    const title = threads().find((x) => x.id === threadId)?.title ?? "";
    agentNote.set(t("OpenCode · connecting…"));
    appendToThread(threadId, "user", text, "running", undefined, {
      attachments: sendAttachments.map((a) => ({
        name: a.name,
        mime: a.mime,
        size: a.size,
        ...(a.dataUrl ? { dataUrl: a.dataUrl } : {}),
      })),
    });
    recordStarPromptSent();
    activeStreams.add(threadId);
    if (parseSlashCommand(text)?.name === "compact") {
      activeCompact.add(threadId);
    }
    // The reasoning row lands first and doubles as the working row
    // (original: WorkingTimelineRow / live thought entry). It is
    // removed again if no reasoning ever arrives; otherwise it
    // settles as "Thought" when the turn ends. The assistant row is
    // only created when the first real answer text streams in, so
    // work rows stay in chronological order and the answer lands in
    // place instead of overwriting a placeholder.
    const turnStart = Date.now();
    const panelRevAtTurnStart = panelUserActionRev();
    let stoppedFlag = false;
    let turnFailed = false;
    let turnError = "";
    let reasoningId: string | null = appendToThread(
      threadId,
      "reasoning",
      "",
      "running",
      "Thinking",
      { active: true, turnStartedAt: turnStart },
    );
    let headerMsgId: string | null = reasoningId;
    let assistantId: string | null = null;
    const finalizeReasoning = () => {
      if (!reasoningId) return;
      const id = reasoningId;
      reasoningId = null;
      const msg = threads()
        .find((x) => x.id === threadId)
        ?.messages.find((m) => m.id === id);
      if (!msg || !msg.text.trim()) {
        if (headerMsgId === id) headerMsgId = assistantId;
        threads.set(
          threads().map((x) =>
            x.id !== threadId
              ? x
              : { ...x, messages: x.messages.filter((m) => m.id !== id) },
          ),
        );
      } else {
        patchMessage(threadId, id, { label: "Thought", active: false });
      }
    };
    // Answer text streams in as one cumulative whole-turn string.
    // A tool/approval row closing the current segment makes the
    // next text append start AFTER it, so segments interleave with
    // work rows chronologically like the original timeline.
    let segBaseLen = 0;
    let lastFull = "";
    let segTextNow = "";
    const closeSegment = () => {
      if (assistantId) patchMessage(threadId, assistantId, { updatedAt: Date.now() });
      assistantId = null;
      // Next segment starts after everything streamed so far.
      segBaseLen = lastFull.length;
    };
    const onStreamText = (full: string) => {
      let segText: string;
      if (lastFull && full.startsWith(lastFull)) {
        segText = full.slice(segBaseLen);
      } else {
        segBaseLen = 0;
        segText = full;
      }
      if (!assistantId) {
        const lead = /^\n+/.exec(segText)?.[0].length ?? 0;
        segBaseLen += lead;
        segText = segText.slice(lead);
      }
      if (!segText.trim()) {
        lastFull = full;
        return;
      }
      if (!assistantId) {
        const firstOfTurn = headerMsgId === null;
        assistantId = appendToThread(
          threadId,
          "assistant",
          segText,
          "running",
          undefined,
          firstOfTurn ? { turnStartedAt: turnStart } : undefined,
        );
        if (firstOfTurn) headerMsgId = assistantId;
      } else {
        updateMessage(threadId, assistantId, segText);
      }
      segTextNow = segText;
      lastFull = full;
    };
    // The seed title stands until the configured text-generation model
    // replaces it after the turn (original initial title generation);
    // without a model the seed is the title.
    const autoTitle = () => {
      if (!seedTitle || !textGenTitleFor(threadId)) return;
      // Original initial generation: 2 retries, exponential from 2s,
      // never for provider refusals; the seed stands on final failure.
      setTitleRegenerating(threadId, true);
      void (async () => {
        try {
          for (let attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0) {
              await new Promise((resolve) =>
                setTimeout(resolve, titleGenerationRetryDelayMs(attempt - 1)),
              );
            }
            const result = await generateThreadTitleAttempt(threadId);
            if (!result.ok) {
              if (attempt < 2 && isRetryableTitleGenerationFailure(result.error)) {
                continue;
              }
              return;
            }
            if (!result.title) return;
            const generated = result.title;
            threads.set(
              threads().map((x) =>
                x.id === threadId && x.title === seedTitle ? { ...x, title: generated } : x,
              ),
            );
            return;
          }
        } finally {
          setTitleRegenerating(threadId, false);
        }
      })();
    };
    const landAssistant = (
      full: string,
      kind: "finished" | "failed" = "finished",
    ) => {
      if (kind === "failed") turnFailed = true;
      onStreamText(full);
      if (!assistantId) {
        const firstOfTurn = headerMsgId === null;
        assistantId = appendToThread(
          threadId,
          "assistant",
          full || "(empty response)",
          "idle",
          undefined,
          firstOfTurn ? { turnStartedAt: turnStart } : undefined,
        );
        if (firstOfTurn) headerMsgId = assistantId;
      } else {
        updateMessage(threadId, assistantId, segTextNow, "idle");
      }
      patchMessage(threadId, assistantId, { updatedAt: Date.now() });
      const wasStopped = stopMarks.delete(threadId);
      stoppedFlag = wasStopped;
      const headerTarget = headerMsgId ?? assistantId;
      if (headerTarget) {
        patchMessage(threadId, headerTarget, {
          durationMs: Date.now() - turnStart,
          ...(wasStopped ? { stopped: true } : {}),
        });
      }
      assistantId = null;
      notifyThread(threadId, kind);
    };
    void (async () => {
      try {
      try {
        await ensureThreadWorktree(threadId, text);
      } catch (e) {
        agentNote.set(
          t("Worktree creation failed: %{reason}", { reason: errorText(e) }),
        );
      }
      const replaySel = modelPrefs().models[threadId];
      const isReplay = replaySel?.providerID === "replay";
      const isPi = replaySel?.providerID === "pi";
      const selPid = replaySel?.providerID;
      const isStdio =
        isReplay ||
        isPi ||
        selPid === "claudeAgent" ||
        selPid === "codex" ||
        isAcpProviderID(selPid);
      const stdioLabel =
        selPid === "claudeAgent"
          ? "Claude"
          : selPid === "codex"
            ? "Codex"
            : selPid === "fx"
              ? "fx"
              : selPid === "kiro"
                ? "Kiro"
                : selPid === "antigravity"
                  ? "Antigravity"
                  : selPid?.startsWith("acp:")
                    ? selPid.slice(4)
                    : selPid === "custom"
                      ? "Custom"
                      : "Pi";
      const availability = isStdio
        ? ({ ok: true } as const)
        : await ensureOpenCode(
            workspaceEnvForProject(
              threads().find((t) => t.id === threadId)?.projectId ?? "",
            ),
          );
      if (!availability.ok) {
        turnError = availability.reason;
        setThreadError(threadId, availability.reason);
        agentNote.set(t("OpenCode unavailable: %{reason}", { reason: availability.reason }));
        finalizeReasoning();
        landAssistant(
          `Demo reply — OpenCode is not connected yet (${availability.reason}). Next milestone wires the real agent.`,
          "failed",
        );
        autoTitle();
        return;
      }
      agentNote.set(
        isReplay
          ? t("Replay (dev) · offline")
          : isStdio
            ? t("%{name} · connected", { name: stdioLabel })
            : t("OpenCode · connected"),
      );
      let botDeliveryRollback: (() => void) | null = null;
      try {
        const tdForEnv = effectiveThreadDefaults(
          workspaceEnvForProject(threads().find((t) => t.id === threadId)?.projectId ?? "")?.id,
          threadDefaults(),
          envSettings(),
        );
        const botSlugForThread = threads().find((x) => x.id === threadId)?.botSlug;
        const botRecordForThread = botSlugForThread
          ? bots().find((b) => b.slug === botSlugForThread)
          : undefined;
        const prevMentionHashes: Record<string, string> = {};
        for (const [key, value] of botMentionDelivered) {
          if (key.startsWith(threadId + ":")) {
            prevMentionHashes[key.slice(threadId.length + 1)] = value;
          }
        }
        const prevTurnHash = botTurnDelivered.get(threadId) ?? null;
        const deliveryPlan = planBotDelivery({
          turnBot: botRecordForThread ?? null,
          text,
          bots: bots(),
          deliveredTurnHash: prevTurnHash,
          deliveredMentionHashes: prevMentionHashes,
          currentProjectId: threads().find((t) => t.id === threadId)?.projectId ?? "",
        });
        botTurnDelivered.set(threadId, deliveryPlan.turnHash ?? "");
        for (const [slug, hash] of Object.entries(deliveryPlan.mentionHashes)) {
          botMentionDelivered.set(threadId + ":" + slug, hash);
        }
        botDeliveryRollback = () => {
          botTurnDelivered.set(threadId, prevTurnHash ?? "");
          for (const key of [...botMentionDelivered.keys()]) {
            if (key.startsWith(threadId + ":")) botMentionDelivered.delete(key);
          }
          for (const [slug, hash] of Object.entries(prevMentionHashes)) {
            botMentionDelivered.set(threadId + ":" + slug, hash);
          }
        };
        const promptText = deliveryPlan.context
          ? deliveryPlan.context + String.fromCharCode(10, 10) + text
          : text;
        const reply = await promptOpenCodeStreaming(threadId, title, promptText, {
          onText: (full) => {
            // Legacy fallback path: reasoning arrived as "Working…" text.
            if (full.startsWith("Working… ")) {
              if (reasoningId) {
                patchMessage(threadId, reasoningId, {
                  text: full.slice("Working… ".length),
                  label: "Thinking",
                  active: true,
                });
              }
              return;
            }
            onStreamText(full);
          },
          onUsage: (usage) => {
            lastUsageByThread.set({ ...lastUsageByThread(), [threadId]: usage });
            threads.set(
              threads().map((t) => (t.id === threadId ? { ...t, lastUsage: usage } : t)),
            );
          },
          onReasoning: (full) => {
            if (!reasoningId) {
              reasoningId = appendToThread(
                threadId,
                "reasoning",
                full,
                "running",
                "Thinking",
                { active: true },
              );
              return;
            }
            patchMessage(threadId, reasoningId, {
              text: full,
              label: "Thinking",
              active: true,
            });
          },
          onPermission: (req) => {
            appendApproval(threadId, req);
            closeSegment();
          },
          onTool: (tool) => {
            const rawName = tool.tool ?? tool.label;
            // Live tools carry the raw name as their label; replay tools
            // carry human titles, which are kept as-is.
            const label =
              tool.label === rawName
                ? toolDisplayLabel(rawName, tool.label, tool.detail, tool.text)
                : tool.label;
            // Updates may carry only a new status: missing detail/output
            // must not erase what an earlier sighting provided.
            const extra: Partial<Message> = {
              label,
              toolName: rawName,
              ...(tool.detail ? { text: tool.detail } : {}),
              ...(tool.text ? { toolStatus: tool.text } : {}),
              ...(tool.output ? { output: tool.output } : {}),
              ...(tool.patch ? { toolPatch: tool.patch } : {}),
            };
            const existing = tool.id ? toolMessageByPart.get(tool.id) : undefined;
            if (existing) {
              patchMessage(threadId, existing, extra);
            } else {
              const msgId = appendToThread(
                threadId,
                "tool",
                tool.detail ?? "",
                "running",
                label,
                {
                  toolName: rawName,
                  ...(tool.text ? { toolStatus: tool.text } : {}),
                  ...(tool.patch ? { toolPatch: tool.patch } : {}),
                },
              );
              if (tool.id) toolMessageByPart.set(tool.id, msgId);
            }
            closeSegment();
          },
        }, {
          model:
            modelPrefs().models[threadId] ??
            projectDefaultsFor(threadId)?.model ??
            tdForEnv.model ??
            null,
          permissionMode:
            modelPrefs().modes[threadId] ??
            projectDefaultsFor(threadId)?.permissionMode ??
            tdForEnv.permissionMode ??
            "supervised",
          workspace:
            threads().find((t) => t.id === threadId)?.workspacePath ??
            allProjects().find(
              (p) => p.id === threads().find((t) => t.id === threadId)?.projectId,
            )?.path ??
            "",
          attachments: sendAttachments,
          piExecutable:
            providerInstances().find((i) => i.driver === "pi" && i.enabled)
              ?.executable || undefined,
          piEnv:
            providerInstances().find((i) => i.driver === "pi" && i.enabled)
              ?.env ?? [],
          piLaunchArgs:
            providerInstances().find((i) => i.driver === "pi" && i.enabled)
              ?.launchArgs ?? "",
          providerInstance: instanceOptsFor(replaySel?.providerID),
          env: workspaceEnvForProject(
            threads().find((t) => t.id === threadId)?.projectId ?? "",
          ),
        });
        finalizeReasoning();
        landAssistant(reply || "(empty response)");
        setThreadError(threadId, null);
        autoTitle();
      } catch (e) {
        botDeliveryRollback?.();
        turnFailed = true;
        turnError = errorText(e);
        setThreadError(threadId, errorText(e));
        finalizeReasoning();
        closeSegment();
        landAssistant(
          isStdio
            ? t("Demo reply — %{name} prompt failed (%{reason}).", {
                name: stdioLabel,
                reason: errorText(e),
              })
            : `Demo reply — OpenCode prompt failed (${errorText(e)}).`,
          "failed",
        );
        autoTitle();
      }
      } finally {
        activeStreams.delete(threadId);
        activeCompact.delete(threadId);
        const scheduledRunId = scheduledRunByThread.get(threadId);
        if (scheduledRunId) {
          scheduledRunByThread.delete(threadId);
          finishScheduledRun(
            scheduledRunId,
            turnFailed || stoppedFlag,
            turnFailed ? turnError : stoppedFlag ? t("The run was stopped.") : null,
          );
        }
        // Proactive diff panel after a completed turn that changed
        // files (original resolveProactiveTurnDiffAction; NSH has the
        // working-tree diff, not per-turn checkpoints).
        if (
          general().proactivePanelsEnabled === true &&
          !turnFailed &&
          !stoppedFlag &&
          threadId === selectedId() &&
          panelUserActionRev() === panelRevAtTurnStart
        ) {
          void refreshGit().then(() => {
            if (diffText().trim()) openRightTab("diff");
          });
        }
        if (!stoppedFlag) drainQueue(threadId);
      }
    })();
  };

  /** Dispatch a composer send: start a turn, steer the running one, or queue it. */
  // Broken provider versions refuse new turns (original
  // brokenRuntimeError at session open); queued follow-ups to a
  // running turn are unaffected.
  const brokenProviderBlock = (): string | null => {
    const sel = modelPrefs().models[selectedId()];
    if (!sel) return null;
    const inst =
      providerInstances().find((i) => i.id === sel.providerID || i.driver === sel.providerID) ??
      (sel.providerID.startsWith("acp:")
        ? providerInstances().find(
            (i) => i.driver === "acpRegistry" && i.agentId === sel.providerID.slice(4),
          )
        : undefined);
    if (!inst) return null;
    const pr = providerProbes()[inst.id + "|" + inst.executable];
    if (!pr?.version) return null;
    const advisory = providerCompatibilityAdvisory(inst.driver, pr.version, pr.latestVersion ?? null, null);
    return brokenVersionDetail({ name: inst.displayName, version: pr.version, advisory }) ?? null;
  };
  /** Steer dispatch shared by composer send and thread.steerQueuedMessage:
   * decline pending approvals, then ACP queues a chip, legacy starts a
   * concurrent turn, true steer lands the user row now. */
  const dispatchSteer = (threadId: string, text: string, atts: AttachmentInput[], fromQueue = false) => {
    const pendingApprovals =
      threads()
        .find((x) => x.id === threadId)
        ?.messages.filter(
          (m) => m.role === "approval" && m.approvalState === "pending",
        ) ?? [];
    // Steer: decline visible pending approvals to redirect the run.
    for (const m of pendingApprovals) {
      if (m.permissionId) {
        void replyPermission(m.approvalSessionId ?? "", m.permissionId, "reject", workspaceEnvForProject(threads().find((t) => t.id === threadId)?.projectId ?? "")).catch(
          () => {},
        );
      }
      patchMessage(threadId, m.id, { approvalState: "reject" });
    }
attachmentsByThread.set({ ...attachmentsByThread(), [threadId]: [] });
    const steerModel = modelPrefs().models[threadId] ?? null;
    const steerPid = steerModel?.providerID;
    if (isAcpProviderID(steerPid)) {
      // ACP has no steer primitive: hold the follow-up as a queued
      // chip until the running turn drains it.
      const item: QueuedMessage = {
        id: "q-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
        text,
        attachments: atts,
      };
      queuedByThread.set({
        ...queuedByThread(),
        [threadId]: fromQueue ? [item, ...(queuedByThread()[threadId] ?? [])] : [...(queuedByThread()[threadId] ?? []), item],
      });
      return;
    }
    const isStdioSteer =
      steerPid === "pi" || steerPid === "codex" || steerPid === "claudeAgent";
    if (steerPid === "replay" || (!isStdioSteer && !isServerV2())) {
      // Legacy concurrent-loop steer (replay provider / v1 transport).
      startTurn(threadId, text, atts);
      return;
    }
    // True steer (OpenCode v2 / pi / codex / claude): the user row
    // lands now and the running stream loop stays open. If the steer
    // fails, the row is replaced by a queued chip.
    const steerMsgId = appendToThread(threadId, "user", text, "running");
    const steerTitle =
      threads().find((x) => x.id === threadId)?.title ?? "";
    const steerPromise: Promise<boolean> =
      steerPid === "pi"
        ? Promise.resolve(steerPi(threadId, text, atts))
        : steerPid === "codex"
          ? steerCodex(threadId, text, atts)
          : steerPid === "claudeAgent"
            ? Promise.resolve(steerClaude(threadId, text, atts))
            : steerOpenCode(threadId, steerTitle, text, {
                attachments: atts,
                env: workspaceEnvForProject(
                  threads().find((t) => t.id === threadId)?.projectId ?? "",
                ),
              });
    void steerPromise.then((ok) => {
      if (ok) return;
      threads.set(
        threads().map((x) =>
          x.id !== threadId
            ? x
            : {
                ...x,
                messages: x.messages.filter((m) => m.id !== steerMsgId),
              },
        ),
      );
      const item: QueuedMessage = {
        id: "q-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
        text,
        attachments: atts,
      };
      queuedByThread.set({
        ...queuedByThread(),
        [threadId]: fromQueue ? [item, ...(queuedByThread()[threadId] ?? [])] : [...(queuedByThread()[threadId] ?? []), item],
      });
    });
  };

  /** thread.steerQueuedMessage: keep the chord while a queued head
   * exists; dispatch it as a steer unless the key is being held
   * (repeat) or a compact is running. Returns whether the chord was
   * consumed (false lets the composer flip/send fall through). */
  const steerNextQueued = (repeat = false): boolean => {
    const tid = selectedId();
    const q = queuedByThread()[tid] ?? [];
    if (!q.length) return false;
    if (repeat || activeCompact.has(tid)) return true;
    const [first, ...rest] = q;
    queuedByThread.set({ ...queuedByThread(), [tid]: rest });
    dispatchSteer(tid, first.text, first.attachments, true);
    return true;
  };

  const send = (text: string, flip = false) => {
    const threadId = selectedId();
    const atts = attachmentsByThread()[threadId] ?? [];
    const clearAtts = () => {
      if (atts.length) {
        attachmentsByThread.set({ ...attachmentsByThread(), [threadId]: [] });
      }
    };
    if (!activeStreams.has(threadId)) {
      const block = brokenProviderBlock();
      if (block) {
        agentNote.set(block);
        return;
      }
      clearAtts();
      startTurn(threadId, text, atts);
      return;
    }
    const pendingApprovals =
      threads()
        .find((x) => x.id === threadId)
        ?.messages.filter(
          (m) => m.role === "approval" && m.approvalState === "pending",
        ) ?? [];
    let behavior = general().followUpBehavior;
    if (pendingApprovals.length) behavior = "steer";
    if (flip) behavior = behavior === "queue" ? "steer" : "queue";
    const canSteer = !activeCompact.has(threadId);
    if (behavior === "queue" || !canSteer) {
      const item: QueuedMessage = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text,
        attachments: atts,
      };
      queuedByThread.set({
        ...queuedByThread(),
        [threadId]: [...(queuedByThread()[threadId] ?? []), item],
      });
      clearAtts();
      return;
    }
    dispatchSteer(threadId, text, atts);
  };

  /** Fork: clone the thread up to (and including) the given message. */
  const forkThread = (fromThreadId: string, upToMessageId: string) => {
    const source = threads().find((x) => x.id === fromThreadId);
    if (!source) return;
    const idx = source.messages.findIndex((m) => m.id === upToMessageId);
    if (idx < 0) return;
    const id = `t-fork-${Date.now()}`;
    const fork: Thread = {
      ...source,
      id,
      title: `${source.title} (fork)`,
      status: "idle",
      updatedAt: "now",
      activityLabel: undefined,
      changedFiles: undefined,
      messages: source.messages.slice(0, idx + 1).map((m) => ({ ...m })),
    };
    const at = threads().findIndex((x) => x.id === fromThreadId);
    const next = [...threads()];
    next.splice(at + 1, 0, fork);
    threads.set(next);
    selectedId.set(id);
  };

  /** Side chats (original useSideChat.open): fork the current thread
   * at its latest point into a new "Side chat" thread, optionally send
   * the first prompt there, and open the side-chat tab without
   * changing the main selection. The first turn runs supervised
   * (original runtimeMode approval-required) whatever the inherited
   * mode; NSH has no per-turn mode, so the side thread keeps it. */
  const startSideChat = (prompt?: string) => {
    const source = selected();
    if (!source) return;
    const id = "t-side-" + Date.now();
    const text = prompt?.trim() ?? "";
    const fork: Thread = {
      ...source,
      id,
      title: t("Side chat"),
      status: "idle",
      updatedAt: "now",
      activityLabel: undefined,
      changedFiles: undefined,
      draft: false,
      unread: undefined,
      lastError: undefined,
      runStartedAt: undefined,
      sideChatOf: source.id,
      sideChatPending: text === "",
      messages: source.messages.map((m) => ({ ...m })),
    };
    const at = threads().findIndex((x) => x.id === source.id);
    const next = [...threads()];
    next.splice(at + 1, 0, fork);
    threads.set(next);
    modelPrefs.set({
      ...modelPrefs(),
      modes: { ...modelPrefs().modes, [id]: "supervised" },
    });
    if (text) startTurn(id, text, []);
    requestedSideThreadId.set(id);
    openRightTab("side-chat");
  };
  const sendSideChat = (threadId: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (threads().find((x) => x.id === threadId)?.sideChatPending) {
      threads.set(
        threads().map((x) => (x.id === threadId ? { ...x, sideChatPending: false } : x)),
      );
    }
    startTurn(threadId, trimmed, []);
  };
  const deleteSideChat = (threadId: string) => {
    threads.set(threads().filter((x) => x.id !== threadId));
  };

  /** Undo: drop the turn containing the given message, restore its user text as the draft. */
  const undoTurn = (threadId: string, messageId: string) => {
    const thread = threads().find((x) => x.id === threadId);
    if (!thread) return;
    const idx = thread.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    let userIdx = -1;
    for (let i = idx; i >= 0; i--) {
      if (thread.messages[i].role === "user") { userIdx = i; break; }
    }
    if (userIdx < 0) return;
    const userText = thread.messages[userIdx].text;
    const userAttachments = thread.messages[userIdx].attachments ?? [];
    threads.set(
      threads().map((x) =>
        x.id === threadId
          ? { ...x, status: "idle" as const, messages: x.messages.slice(0, userIdx) }
          : x,
      ),
    );
    drafts.set({ ...drafts(), [threadId]: userText });
    if (userAttachments.length) {
      attachmentsByThread.set({
        ...attachmentsByThread(),
        [threadId]: userAttachments.map((a) => ({ ...a })),
      });
    }
  };

  const createBot = (input: {
    name: string;
    purpose: string;
    template: BotTemplateId;
    model: ModelSelection | null;
    icon: string;
    iconColor: ProjectIconColor;
  }): BotRecord => {
    const slug = uniqueBotSlug(input.name, new Set(bots().map((b) => b.slug)));
    const now = Date.now();
    const record: BotRecord = {
      slug,
      title: input.name.trim().slice(0, 128),
      purpose: input.purpose.trim(),
      template: input.template,
      workspaceRoot: botWorkspaceDir(slug),
      homeThreadId: null,
      soul: defaultSoulTemplate({ name: input.name.trim(), purpose: input.purpose, template: input.template }),
      memory: defaultMemoryTemplate({ name: input.name.trim(), purpose: input.purpose }),
      memoryFiles: [{ relativePath: "README.md", content: defaultMemoryReadme() }],
      model: input.model,
      icon: input.icon.trim() || "bot",
      iconColor: input.iconColor,
      maxSoulBytes: 8192,
      maxMemoryBytes: 8192,
      createdAt: now,
      updatedAt: now,
    };
    setBots([...bots(), record]);
    void writeBotFiles(record);
    return record;
  };
  const updateBot = (slug: string, patch: { title?: string; purpose?: string; model?: ModelSelection | null }) => {
    const next = bots().map((b) => {
      if (b.slug !== slug) return b;
      const updated: BotRecord = {
        ...b,
        ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 128) } : {}),
        ...(patch.purpose !== undefined ? { purpose: patch.purpose.trim() } : {}),
        ...(patch.model !== undefined ? { model: patch.model } : {}),
        updatedAt: Date.now(),
      };
      void writeBotFiles(updated);
      return updated;
    });
    setBots(next);
  };
  const saveBotFiles = (
    slug: string,
    files: { soul: string; memory: string; memoryFiles: BotRecord["memoryFiles"]; purpose?: string },
  ) => {
    const next = bots().map((b) => {
      if (b.slug !== slug) return b;
      const updated: BotRecord = { ...b, ...files, updatedAt: Date.now() };
      void writeBotFiles(updated);
      return updated;
    });
    setBots(next);
  };
  const refreshBotFromDisk = async (slug: string) => {
    const bot = bots().find((b) => b.slug === slug);
    if (!bot) return;
    const files = await readBotFiles(bot.workspaceRoot);
    if (!files) return;
    if (files.soul === bot.soul && files.memory === bot.memory && JSON.stringify(files.memoryFiles) === JSON.stringify(bot.memoryFiles)) return;
    setBots(bots().map((b) => (b.slug === slug ? { ...b, ...files, updatedAt: Date.now() } : b)));
  };
  const deleteBot = (slug: string, deleteFiles = false) => {
    const bot = bots().find((b) => b.slug === slug);
    if (!bot) return;
    setBots(bots().filter((b) => b.slug !== slug));
    const remaining = threads().filter((t) => t.botSlug !== slug && t.projectId !== "bot:" + slug);
    threads.set(remaining);
    if (!remaining.some((t) => t.id === selectedId())) {
      const fallback = remaining.find((t) => t.pinned) ?? remaining[0];
      if (fallback) selectedId.set(fallback.id);
    }
    if (botMemoryTarget() === slug) botMemoryTarget.set(null);
    if (botEditTarget() === slug) botEditTarget.set(null);
    if (deleteFiles) void deleteBotFiles(bot);
  };
  effect(() => {
    if (botsLoaded()) {
      for (const b of bots()) void refreshBotFromDisk(b.slug);
    }
  });
  const setSecretProviders = (next: SecretProviderEntry[]) => {
    secretProviders.set(next);
    void saveSecretProviders(next);
  };
  const upsertSecretProvider = (entry: SecretProviderEntry) => {
    const envId = singleScopeEnvId();
    const list = scopedSecretProviders();
    const idx = list.findIndex((e) => e.id === entry.id);
    const next = idx >= 0 ? list.map((e, i) => (i === idx ? entry : e)) : [...list, entry];
    if (envId === LOCAL_ENVIRONMENT_ID) setSecretProviders(next);
    else patchEnvRecord(envId, { secretProviders: next });
  };
  const deleteSecretProvider = (id: string) => {
    const envId = singleScopeEnvId();
    const next = scopedSecretProviders().filter((e) => e.id !== id);
    if (envId === LOCAL_ENVIRONMENT_ID) setSecretProviders(next);
    else patchEnvRecord(envId, { secretProviders: next });
  };
  const setDeviceHostsState = (next: DeviceHostsState) => {
    deviceHosts.set(next);
    void saveDeviceHosts(next);
  };
  const upsertDeviceHost = (host: DeviceHost) => {
    for (const envId of scopeEnvIds()) {
      const state =
        envId === LOCAL_ENVIRONMENT_ID
          ? deviceHosts()
          : (envSettings()[envId]?.deviceHosts ?? deviceHosts());
      const list = state[host.kind] as DeviceHost[];
      const idx = list.findIndex((h) => h.id === host.id);
      const nextList = idx >= 0 ? list.map((h, i) => (i === idx ? host : h)) : [...list, host];
      if (envId === LOCAL_ENVIRONMENT_ID) {
        setDeviceHostsState({ ...state, [host.kind]: nextList });
      } else {
        patchEnvRecord(envId, { deviceHosts: { ...state, [host.kind]: nextList } });
      }
    }
  };
  const deleteDeviceHost = (kind: DeviceHost["kind"], id: string) => {
    for (const envId of scopeEnvIds()) {
      const state =
        envId === LOCAL_ENVIRONMENT_ID
          ? deviceHosts()
          : (envSettings()[envId]?.deviceHosts ?? deviceHosts());
      const list = (state[kind] as DeviceHost[]).filter((h) => h.id !== id);
      if (envId === LOCAL_ENVIRONMENT_ID) {
        setDeviceHostsState({ ...state, [kind]: list });
      } else {
        patchEnvRecord(envId, { deviceHosts: { ...state, [kind]: list } });
      }
    }
  };
  const setEnvironmentsState = (next: EnvironmentRecord[]) => {
    environments.set(next);
    void saveEnvironments(next);
  };
  const upsertEnvironment = (env: EnvironmentRecord) => {
    const list = environments();
    const idx = list.findIndex((e) => e.id === env.id);
    const next = idx >= 0 ? list.map((e, i) => (i === idx ? env : e)) : [...list, env];
    setEnvironmentsState(next);
  };
  const deleteEnvironment = (id: string) => {
    stopRemoteServe(id);
    if (envSettings()[id]) {
      const nextSettings = { ...envSettings() };
      delete nextSettings[id];
      envSettings.set(nextSettings);
      void saveEnvironmentSettings(nextSettings);
    }
    if (settingsScopeEnv() === id) settingsScopeEnv.set("all");
    setEnvironmentsState(environments().filter((e) => e.id !== id));
  };
  const patchEnvRecord = (envId: string, patch: Partial<EnvironmentSettingsRecord>) => {
    const next = { ...envSettings(), [envId]: { ...envSettings()[envId], ...patch } };
    envSettings.set(next);
    void saveEnvironmentSettings(next);
  };
  const setPeerLinksState = (next: Record<string, PeerLinkRecord[]>) => {
    peerLinks.set(next);
    void savePeerLinks(next);
  };
  const linkEnvironment = (sourceId: string, link: PeerLinkRecord) => {
    const list = [
      ...(peerLinks()[sourceId] ?? []).filter((l) => l.environmentId !== link.environmentId),
      link,
    ];
    setPeerLinksState({ ...peerLinks(), [sourceId]: list });
  };
  const unlinkEnvironment = (sourceId: string, targetId: string) => {
    const list = (peerLinks()[sourceId] ?? []).filter((l) => l.environmentId !== targetId);
    setPeerLinksState({ ...peerLinks(), [sourceId]: list });
  };
  /** Environment targets for settings writes at the current scope. */
  const scopeEnvIds = (): string[] => {
    const pid = settingsScopeProject();
    if (pid) {
      const envId = allProjects().find((p) => p.id === pid)?.envId;
      return [envId && envId !== LOCAL_ENVIRONMENT_ID ? envId : LOCAL_ENVIRONMENT_ID];
    }
    return settingsScopeEnv() === "all"
      ? [LOCAL_ENVIRONMENT_ID, ...environments().map((e) => e.id)]
      : [singleScopeEnvId()];
  };
  /** Primary environment for single-environment pages and prop display. */
  const singleScopeEnvId = (): string => {
    const v = settingsScopeEnv();
    if (v === "all" || v === LOCAL_ENVIRONMENT_ID) return LOCAL_ENVIRONMENT_ID;
    return environments().some((e) => e.id === v) ? v : LOCAL_ENVIRONMENT_ID;
  };
  const writeThreadDefaultsForEnv = (envId: string, patch: Partial<ThreadDefaults>) => {
    if (envId === LOCAL_ENVIRONMENT_ID) {
      const next = { ...threadDefaults(), ...patch };
      threadDefaults.set(next);
      void saveThreadDefaults(next);
    } else {
      const merged = {
        ...effectiveThreadDefaults(envId, threadDefaults(), envSettings()),
        ...patch,
      };
      patchEnvRecord(envId, { threadDefaults: sparseDiff(merged, DEFAULT_THREAD_DEFAULTS) });
    }
  };
  const writeSourceControlForEnv = (envId: string, patch: Partial<SourceControlSettings>) => {
    if (envId === LOCAL_ENVIRONMENT_ID) {
      const next = { ...sourceControlSettings(), ...patch };
      sourceControlSettings.set(next);
      void saveSourceControlSettings(next);
    } else {
      const merged = {
        ...effectiveSourceControl(envId, sourceControlSettings(), envSettings()),
        ...patch,
      };
      patchEnvRecord(envId, {
        sourceControl: sparseDiff(merged, DEFAULT_SOURCE_CONTROL_SETTINGS),
      });
    }
  };
  const writeWorktreeForEnv = (envId: string, patch: Partial<WorktreeSettings>) => {
    if (envId === LOCAL_ENVIRONMENT_ID) {
      const next = { ...worktreeSettings(), ...patch };
      worktreeSettings.set(next);
      void saveWorktreeSettings(next);
    } else {
      const merged = {
        ...effectiveWorktree(envId, worktreeSettings(), envSettings()),
        ...patch,
      };
      patchEnvRecord(envId, { worktree: sparseDiff(merged, DEFAULT_WORKTREE_SETTINGS) });
    }
  };
  const writeLabsForEnv = (envId: string, patch: Partial<LabsSettings>) => {
    if (envId === LOCAL_ENVIRONMENT_ID) {
      const next = { ...labsSettings(), ...patch };
      labsSettings.set(next);
      void saveLabsSettings(next);
    } else {
      const merged = { ...effectiveLabs(envId, labsSettings(), envSettings()), ...patch };
      patchEnvRecord(envId, { labs: sparseDiff(merged, DEFAULT_LABS_SETTINGS) });
    }
  };
  const scopedThreadDefaults = (): ThreadDefaults => {
    const pid = settingsScopeProject();
    if (pid) {
      const envId = allProjects().find((p) => p.id === pid)?.envId;
      let eff = effectiveThreadDefaults(envId, threadDefaults(), envSettings());
      const pd = projectSettings()[pid];
      if (pd) {
        eff = {
          ...eff,
          model: pd.model ?? eff.model,
          permissionMode: pd.permissionMode ?? eff.permissionMode,
          envMode: pd.envMode ?? eff.envMode,
        };
      }
      return eff;
    }
    return effectiveThreadDefaults(singleScopeEnvId(), threadDefaults(), envSettings());
  };
  const scopedSourceControl = () =>
    effectiveSourceControl(singleScopeEnvId(), sourceControlSettings(), envSettings());
  const scopedWorktree = () =>
    effectiveWorktree(singleScopeEnvId(), worktreeSettings(), envSettings());
  const scopedLabs = () => effectiveLabs(singleScopeEnvId(), labsSettings(), envSettings());
  const scopedProviderInstances = (): ProviderInstance[] => {
    const id = singleScopeEnvId();
    return id === LOCAL_ENVIRONMENT_ID
      ? providerInstances()
      : (envSettings()[id]?.providerInstances ?? providerInstances());
  };
  const scopedTextGenerators = (): Record<string, TextGeneratorEntry> => {
    const id = singleScopeEnvId();
    return id === LOCAL_ENVIRONMENT_ID
      ? textGenerators()
      : (envSettings()[id]?.textGenerators ?? textGenerators());
  };
  const scopedUsageSources = (): UsageSource[] => {
    const id = singleScopeEnvId();
    return id === LOCAL_ENVIRONMENT_ID
      ? usageSources()
      : (envSettings()[id]?.usageSources ?? usageSources());
  };
  const scopedSecretProviders = (): SecretProviderEntry[] => {
    const id = singleScopeEnvId();
    return id === LOCAL_ENVIRONMENT_ID
      ? secretProviders()
      : (envSettings()[id]?.secretProviders ?? secretProviders());
  };
  const scopedDeviceHosts = (): DeviceHostsState => {
    const id = singleScopeEnvId();
    return id === LOCAL_ENVIRONMENT_ID
      ? deviceHosts()
      : (envSettings()[id]?.deviceHosts ?? deviceHosts());
  };
  const settingsMixedMap = (): Record<string, boolean> => {
    if (settingsScopeProject() || settingsScopeEnv() !== "all") return {};
    const ids = [LOCAL_ENVIRONMENT_ID, ...environments().map((e) => e.id)];
    const withPrefix = <T extends object>(
      prefix: string,
      values: T[],
      keys: (keyof T)[],
    ): Record<string, boolean> =>
      Object.fromEntries(
        Object.entries(scopedMixed(values, keys)).map(([k, v]) => [`${prefix}.${k}`, v]),
      );
    return {
      ...withPrefix(
        "threadDefaults",
        ids.map((id) => effectiveThreadDefaults(id, threadDefaults(), envSettings())),
        Object.keys(DEFAULT_THREAD_DEFAULTS) as (keyof ThreadDefaults)[],
      ),
      ...withPrefix(
        "sourceControl",
        ids.map((id) => effectiveSourceControl(id, sourceControlSettings(), envSettings())),
        Object.keys(DEFAULT_SOURCE_CONTROL_SETTINGS) as (keyof SourceControlSettings)[],
      ),
      ...withPrefix(
        "worktree",
        ids.map((id) => effectiveWorktree(id, worktreeSettings(), envSettings())),
        Object.keys(DEFAULT_WORKTREE_SETTINGS) as (keyof WorktreeSettings)[],
      ),
      ...withPrefix(
        "labs",
        ids.map((id) => effectiveLabs(id, labsSettings(), envSettings())),
        Object.keys(DEFAULT_LABS_SETTINGS) as (keyof LabsSettings)[],
      ),
    };
  };
  const userProjectOf = (rec: UserProjectRecord): Project => ({
    id: rec.id,
    name: rec.name,
    path: rec.path,
    initials: userProjectInitials(rec.name),
    badgeColor: userProjectBadgeColor(rec.name),
    ...(rec.envId ? { envId: rec.envId } : {}),
  });
  const addUserProject = (rec: UserProjectRecord) => {
    const next = [...userProjects().filter((p) => p.id !== rec.id), rec];
    userProjects.set(next);
    void saveUserProjects(next);
  };
  // Continue on another machine (original ThreadHandoffDialog): targets
  // are this machine's peer-linked registry environments. Moving points
  // the thread at the same-path project on the target (cloning the
  // project record when the target has none); the conversation carries
  // over because threads are local records. The original's read-only
  // source copy has no NSH equivalent (single local thread list).
  const handoffThreadId = signal<string | null>(null);
  const handoffTargetId = signal<string | null>(null);
  const handoffTargetsFor = (thread: Thread): { id: string; label: string }[] => {
    const srcEnv =
      allProjects().find((p) => p.id === thread.projectId)?.envId ?? LOCAL_ENVIRONMENT_ID;
    return (peerLinks()[srcEnv] ?? []).flatMap((l) => {
      const e = environments().find((x) => x.id === l.environmentId);
      return e && e.id !== srcEnv ? [{ id: e.id, label: e.label }] : [];
    });
  };
  const canContinueElsewhere = (thread: Thread): boolean =>
    !thread.botSlug && handoffTargetsFor(thread).length > 0;
  const moveThreadToMachine = () => {
    const tid = handoffThreadId();
    const targetId = handoffTargetId();
    if (!tid || !targetId) return;
    const thread = threads().find((t) => t.id === tid);
    if (!thread) return;
    const sourceProject = allProjects().find((p) => p.id === thread.projectId) ?? projects[0];
    let targetProject = allProjects().find(
      (p) => p.envId === targetId && p.path === sourceProject.path,
    );
    if (!targetProject) {
      const rec: UserProjectRecord = {
        id: `p-${targetId}-${Date.now()}`,
        name: sourceProject.name,
        path: sourceProject.path,
        envId: targetId,
      };
      addUserProject(rec);
      targetProject = userProjectOf(rec);
    }
    const targetProjectId = targetProject.id;
    threads.set(
      threads().map((t) => (t.id === tid ? { ...t, projectId: targetProjectId } : t)),
    );
    handoffThreadId.set(null);
    handoffTargetId.set(null);
    selectThread(tid);
  };
  const setThreadAutoSettle = (threadId: string, enabled: boolean) => {
    threads.set(
      threads().map((t) =>
        t.id === threadId ? { ...t, autoSettleDisabled: enabled ? undefined : true } : t,
      ),
    );
  };
  const settingsProjects = (): Project[] => mergedSettingsProjects();
  /** SSH transport target for a project, or undefined for local reads. A
   * deleted environment resolves to a target-less record so reads fail
   * visibly instead of silently falling back to the local filesystem. */
  const workspaceEnvForProject = (projectId: string): EnvironmentRecord | undefined => {
    const envId = allProjects().find((p) => p.id === projectId)?.envId;
    if (!envId || envId === LOCAL_ENVIRONMENT_ID) return undefined;
    const found = environments().find((e) => e.id === envId);
    if (found) return found;
    return {
      id: envId,
      label: envId,
      kind: "ssh",
      target: "",
      enabled: true,
      pinned: false,
      tunnelPort: 0,
      remoteServePort: DEFAULT_REMOTE_SERVE_PORT,
      createdAt: 0,
    };
  };
  const openBotHomeChat = (slug: string) => {
    const bot = bots().find((b) => b.slug === slug);
    if (!bot) return;
    settingsOpen.set(false);
    if (bot.homeThreadId && threads().some((t) => t.id === bot.homeThreadId)) {
      selectedId.set(bot.homeThreadId);
      return;
    }
    const id = "t-bot-home-" + slug + "-" + String(Date.now());
    threads.set([
      ...threads(),
      {
        id,
        projectId: "bot:" + slug,
        botSlug: slug,
        envMode: "local",
        title: bot.title,
        status: "idle",
        updatedAt: "now",
        branch: "",
        model: bot.model ? bot.model.providerID + " · " + bot.model.modelID : "opencode (demo)",
        messages: [],
      },
    ]);
    setBots(bots().map((b) => (b.slug === slug ? { ...b, homeThreadId: id, updatedAt: Date.now() } : b)));
    selectedId.set(id);
  };
  const consolidateBot = (slug: string) => {
    const bot = bots().find((b) => b.slug === slug);
    if (!bot) return;
    settingsOpen.set(false);
    const botThreads = threads()
      .filter((t) => t.botSlug === slug && t.title !== "Consolidate memory")
      .slice(-8);
    let totalChars = 0;
    const sections: string[] = [];
    for (const thread of botThreads) {
      if (totalChars >= 20000) break;
      const lines: string[] = [];
      for (const m of thread.messages) {
        if (m.role !== "user" && m.role !== "assistant") continue;
        const trimmed = (m.text ?? "").trim();
        if (!trimmed) continue;
        lines.push("[" + m.role + "] " + trimmed.slice(0, 1200));
      }
      if (lines.length === 0) continue;
      const section = "### Thread: " + thread.title + " (" + thread.id + ")\n" + lines.slice(-10).join("\n");
      const clipped = section.slice(0, Math.max(0, 20000 - totalChars));
      sections.push(clipped);
      totalChars += clipped.length;
    }
    const prompt = buildConsolidationPrompt({
      botTitle: bot.title,
      maxMemoryBytes: DEFAULT_BOT_MAX_MEMORY_BYTES,
      memoryFiles: bot.memoryFiles.map((f) => f.relativePath),
      recentThreadsSummary: sections.join("\n\n"),
    });
    const id = "t-bot-consolidate-" + slug + "-" + String(Date.now());
    threads.set([
      ...threads(),
      {
        id,
        projectId: "bot:" + slug,
        botSlug: slug,
        envMode: "local",
        title: "Consolidate memory",
        status: "idle",
        updatedAt: "now",
        branch: "",
        model: bot.model ? bot.model.providerID + " · " + bot.model.modelID : "opencode (demo)",
        messages: [],
      },
    ]);
    selectedId.set(id);
    send(prompt);
  };
  type PaletteItem = {
    label: string;
    hint: string;
    icon?: string;
    /** Secondary line under the label (project-picker rows). */
    sub?: string;
    /** Project whose monogram badge the row shows instead of an icon. */
    badgeProject?: Project;
    /** The picker's "No project" row (⌥⌘N target). */
    noProject?: boolean;
    ranges?: SearchRange[];
    run: () => void;
  };
  type PaletteGroup = { id: string; label: string; items: PaletteItem[]; start: number };
  const paletteCoreItems = (): PaletteItem[] => {
    const sel = threads().find((t) => t.id === selectedId());
    return [
      {
        label: t("New thread"),
        hint: "",
        icon: "square-pen",
        run: () => openNewThreadPicker(),
      },
      {
        label: t("Toggle sidebar"),
        hint: "mod+b",
        icon: "panel-left",
        run: () => sidebarOpen.set(!sidebarOpen()),
      },
      {
        label: t("Toggle terminal"),
        hint: "mod+j",
        icon: "terminal",
        run: () => toggleBottomTerminal(),
      },
      {
        label: t("Toggle diff"),
        hint: "mod+d",
        icon: "file-diff",
        run: () => {
          if (surfaceTab() === "diff" && columnOpen()) setColumnOpen(false);
          else openRightTab("diff");
        },
      },
      {
        label: t("Toggle browser preview"),
        hint: "mod+shift+j",
        icon: "globe",
        run: () => {
          if (surfaceTab() === "preview" && columnOpen()) setColumnOpen(false);
          else openRightTab("preview");
        },
      },
      ...BUILT_IN_THEME_PALETTES.map((theme) => ({
        label: t("Theme: %{name}", { name: t(theme.label) }),
        hint: "",
        icon: "palette",
        run: () => appearance.set({ ...appearance(), themeId: theme.id, accent: theme.accent }),
      })),
      ...(["system", "light", "dark"] as const).map((mode) => ({
        label: t("Color scheme: %{mode}", {
          mode: t(mode === "system" ? "System" : mode === "light" ? "Light" : "Dark"),
        }),
        hint: "mod+alt+a",
        icon: "sun",
        run: () => appearance.set({ ...appearance(), mode }),
      })),
      { label: t("Go back"), hint: "mod+[", icon: "chevron-left", run: () => navGo(-1) },
      { label: t("Go forward"), hint: "mod+]", icon: "chevron-right", run: () => navGo(1) },
      ...(sel
        ? [
            {
              label: t("Archive thread"),
              hint: sel.title,
              icon: "archive",
              run: () => archiveThread(sel.id),
            },
            {
              label: sel.pinned ? t("Unpin thread") : t("Pin thread"),
              hint: sel.title,
              icon: "pin",
              run: () => togglePinThread(sel.id),
            },
            {
              label: sel.settled ? t("Unsettle thread") : t("Settle thread"),
              hint: sel.title,
              icon: "check",
              run: () => setThreadSettled(sel.id, !sel.settled),
            },
          ]
        : []),
    ];
  };
  const paletteSectionCmds = (): PaletteItem[] =>
    (
      [
        ["Appearance", "appearance"],
        ["General", "general"],
        ["Chat", "chat"],
        ["Diffs", "diffs"],
        ["Providers", "providers"],
        ["Bots", "bots"],
        ["Tools", "tools"],
        ["Threads", "threads"],
        ["Browser", "browser"],
        ["Devices", "devices"],
        ["Scheduled tasks", "scheduled-tasks"],
        ["Projects", "projects"],
        ["Source control", "source-control"],
        ["Worktrees", "worktrees"],
        ["Connections", "connections"],
        ["Access", "access"],
        ["Secrets", "secrets"],
        ["Diagnostics", "diagnostics"],
        ["Maintenance", "maintenance"],
        ["Labs", "labs"],
        ["Archived threads", "archived"],
        ["About", "about"],
      ] as const
    ).map(([label, id]) => ({
      label: t(label),
      hint: t("Settings"),
      icon: "settings",
      run: () => openSettingsAt(id),
    }));
  const paletteThreadItems = (): PaletteItem[] =>
    threads()
      .filter((th) => !th.archived)
      .map((th) => ({
        label: th.title,
        hint: allProjects().find((p) => p.id === th.projectId)?.name ?? "",
        icon: "message-square",
        run: () => {
          settingsOpen.set(false);
          selectThread(th.id);
        },
      }));
  const paletteRecentThreadItems = (): PaletteItem[] =>
    [...threads().filter((th) => !th.archived)]
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, RECENT_THREAD_LIMIT)
      .map((th) => ({
        label: th.title,
        hint: allProjects().find((p) => p.id === th.projectId)?.name ?? "",
        icon: "message-square",
        run: () => {
          settingsOpen.set(false);
          selectThread(th.id);
        },
      }));
  const paletteProjectItems = (): PaletteItem[] =>
    allProjects().map((p) => ({
      label: p.name,
      hint: p.path,
      icon: "folder",
      run: () => {
        settingsOpen.set(false);
        const th = threads()
          .filter((x) => x.projectId === p.id && !x.archived)
          .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
        if (th) selectThread(th.id);
        else newThread(p.id);
      },
    }));
  /** The "new-thread-in" picker rows (original CommandPalette submenu):
   * preferred (current) project first, then pinned, then the rest in
   * sidebar order; "No project" inserted per newThreadNoProjectIndex and
   * excluded from the ⌘1-9 numbering (rows renumber as shown). */
  const newThreadPickerItems = (): PaletteItem[] => {
    const projectsList = allProjects().filter(
      (p) => !p.archived && p.id !== SCRATCH_PROJECT_ID,
    );
    const preferredId =
      threads().find((t) => t.id === selectedId())?.projectId ?? projectsList[0]?.id;
    const preferred = projectsList.find((p) => p.id === preferredId);
    const rest = projectsList.filter((p) => p !== preferred);
    const entries = [
      ...(preferred ? [preferred] : []),
      ...rest.filter((p) => p.pinned),
      ...rest.filter((p) => !p.pinned),
    ];
    const indexEntries = entries.map((p) => ({
      isScratch: false,
      pinned: p.pinned === true,
      isPreferred: p.id === preferredId,
    }));
    if (preferredId === SCRATCH_PROJECT_ID) {
      indexEntries.unshift({ isScratch: true, pinned: false, isPreferred: true });
    }
    const noAt = newThreadNoProjectIndex(indexEntries);
    const items: PaletteItem[] = [];
    const pushProject = (p: Project) => {
      const location = p.envId
        ? (environments().find((e) => e.id === p.envId)?.label ?? t("Remote"))
        : t("Local");
      items.push({
        label: p.name,
        sub:
          (p.id === preferredId ? t("Current") + " · " : "") + location + " · " + p.path,
        hint: "",
        badgeProject: p,
        run: () => newThread(p.id),
      });
    };
    entries.slice(0, noAt).forEach(pushProject);
    items.push({
      label: t("No project"),
      hint: "⌥⌘N",
      icon: "message-square-dashed",
      noProject: true,
      run: () => startScratchThread(),
    });
    entries.slice(noAt).forEach(pushProject);
    const query = foldSearchQuery(paletteQuery());
    const filtered = query
      ? items.filter((i) => foldInPlace(i.label + " " + (i.sub ?? "")).includes(query))
      : items;
    let jump = 0;
    return filtered.map((i) => {
      if (i.noProject) return i;
      jump += 1;
      return jump <= 9 ? { ...i, hint: "⌘" + String(jump) } : i;
    });
  };
  const paletteGroups = (): PaletteGroup[] => {
    const raw = paletteQuery();
    const trimmed = raw.trim();
    const actionsOnly = trimmed.startsWith(">");
    const folded = foldSearchQuery(actionsOnly ? trimmed.slice(1) : raw);
    const withStarts = (groups: PaletteGroup[]): PaletteGroup[] => {
      let start = 0;
      return groups.map((g) => {
        const out = { ...g, start };
        start += g.items.length;
        return out;
      });
    };
    if (paletteMode() === "new-thread-in") {
      const items = newThreadPickerItems();
      return withStarts(
        items.length ? [{ id: "projects", label: t("Projects"), items, start: 0 }] : [],
      );
    }
    if (!folded) {
      const groups: PaletteGroup[] = [
        { id: "actions", label: t("Actions"), items: paletteCoreItems(), start: 0 },
      ];
      if (!actionsOnly) {
        const recent = paletteRecentThreadItems();
        if (recent.length) {
          groups.push({ id: "recent-threads", label: t("Recent Threads"), items: recent, start: 0 });
        }
      }
      return withStarts(groups.filter((g) => g.items.length > 0));
    }
    const rank = (items: PaletteItem[]): { item: PaletteItem; score: number }[] =>
      rankPaletteItems(items, folded, (i) => i.label).map((r) => ({
        item: { ...r.item, ranges: r.ranges },
        score: r.score,
      }));
    const core = rank(paletteCoreItems());
    const candidates: { id: string; label: string; items: PaletteItem[]; best: number; order: number }[] = [
      { id: "actions", label: t("Actions"), items: core.map((r) => r.item), best: core[0]?.score ?? -1, order: 0 },
    ];
    if (!actionsOnly) {
      const allThreads = paletteThreadItems();
      const threadRanked = rank(allThreads);
      const matchedLabels = new Set(threadRanked.map((r) => r.item.label));
      for (const item of allThreads) {
        if (matchedLabels.has(item.label) || !item.hint) continue;
        const byProject = rankPaletteItems([item], folded, (i) => i.hint);
        if (byProject[0]) {
          threadRanked.push({ item, score: byProject[0].score - 5 });
          matchedLabels.add(item.label);
        }
      }
      threadRanked.sort((a, b) => b.score - a.score);
      const threadItems = threadRanked.slice(0, PALETTE_THREAD_LIMIT).map((r) => r.item);
      candidates.push({
        id: "threads-search",
        label: t("Threads"),
        items: threadItems,
        best: threadRanked[0]?.score ?? -1,
        order: 1,
      });
      const projects = rank(paletteProjectItems());
      candidates.push({
        id: "projects-search",
        label: t("Projects"),
        items: projects.map((r) => r.item),
        best: projects[0]?.score ?? -1,
        order: 2,
      });
      const settings = rank(paletteSectionCmds());
      candidates.push({
        id: "settings-search",
        label: t("Settings"),
        items: settings.map((r) => r.item),
        best: settings[0]?.score ?? -1,
        order: 3,
      });
      const phrase = folded.replace(/^"/, "").replace(/"$/, "");
      const messageItems: PaletteItem[] = [];
      if (phrase) {
        for (const th of threads()) {
          if (th.archived || matchedLabels.has(th.title)) continue;
          for (const msg of th.messages) {
            const idx = foldInPlace(msg.text).indexOf(phrase);
            if (idx < 0) continue;
            const from = Math.max(0, idx - 30);
            const snippet =
              (from > 0 ? "..." : "") +
              msg.text.slice(from, idx + phrase.length + 30).replace(/ +/g, " ").trim() +
              "...";
            messageItems.push({
              label: th.title,
              hint: snippet,
              icon: "message-square",
              run: () => {
                settingsOpen.set(false);
                selectThread(th.id);
              },
            });
            break;
          }
          if (messageItems.length >= PALETTE_MESSAGE_LIMIT) break;
        }
      }
      if (messageItems.length) {
        candidates.push({
          id: "threads-messages",
          label: t("In messages"),
          items: messageItems,
          best: -1,
          order: 4,
        });
      }
    }
    const groups = candidates
      .filter((c) => c.items.length > 0)
      .sort((a, b) => b.best - a.best || a.order - b.order)
      .map(({ id, label, items }) => ({ id, label, items, start: 0 }));
    return withStarts(groups);
  };
  const paletteFiltered = () => {
    const groups = paletteGroups();
    const items = groups.flatMap((g) => g.items);
    return {
      groups,
      items,
      sel: items.length ? Math.min(paletteSel(), items.length - 1) : 0,
    };
  };
  const paletteSegments = (item: PaletteItem): { text: string; hit: boolean }[] => {
    const segs: { text: string; hit: boolean }[] = [];
    let pos = 0;
    const ranges = [...(item.ranges ?? [])].sort((a, b) => a.start - b.start);
    for (const r of ranges) {
      if (r.start > pos) segs.push({ text: item.label.slice(pos, r.start), hit: false });
      if (r.end > pos) segs.push({ text: item.label.slice(r.start, r.end), hit: true });
      pos = Math.max(pos, r.end);
    }
    if (pos < item.label.length) segs.push({ text: item.label.slice(pos), hit: false });
    return segs;
  };
  const runPaletteCommand = (item: PaletteItem | undefined) => {
    if (!item) return;
    paletteOpen.set(false);
    paletteMode.set("root");
    paletteQuery.set("");
    paletteSel.set(0);
    item.run();
  };
  const runPaletteItem = () => {
    const filtered = paletteFiltered();
    runPaletteCommand(filtered.items[filtered.sel]);
  };
  /** Opens the palette on its project-picker page (original
   * openCommandPalette({ open: "new-thread-in" })). */
  const openNewThreadPicker = () => {
    paletteOpen.set(true);
    paletteMode.set("new-thread-in");
    paletteQuery.set("");
    paletteSel.set(0);
  };
  /**
   * Original chat.new (chatRouteCommands + Sidebar shouldCreateNewThread-
   * InCurrentProject): a one-project sidebar scope, or at most one open
   * project, creates directly; otherwise the project picker opens first.
   * The folder-sidebar/shift-click picker forcing is not ported (NSH press
   * events carry no shift state) — see PLAN.md.
   */
  const requestNewThread = (scopeProjectId?: string) => {
    if (scopeProjectId) {
      newThread(scopeProjectId);
      return;
    }
    const openCount = allProjects().filter(
      (p) => !p.archived && p.id !== SCRATCH_PROJECT_ID,
    ).length;
    if (openCount <= 1) {
      newThread();
      return;
    }
    openNewThreadPicker();
  };
  /** Original startScratchThread (projects.openScratch): a no-project draft
   * in the app-owned scratch folder, NSH's local stand-in for the server
   * scratch root. */
  const startScratchThread = () => {
    void mkdir(appDataDir() + "/scratch", { recursive: true }).catch(() => {});
    newThread(SCRATCH_PROJECT_ID);
  };
  /** Hero "or start without a project": replace the empty draft with a
   * no-project one (original DraftHeroHeadline startScratch). */
  const startScratchFromDraft = () => {
    const cur = selected();
    if (cur.projectId === SCRATCH_PROJECT_ID) return;
    if (cur.draft && cur.messages.length === 0) {
      threads.set(threads().filter((t) => t.id !== cur.id));
      const nextDrafts = { ...drafts() };
      delete nextDrafts[cur.id];
      drafts.set(nextDrafts);
    }
    startScratchThread();
  };
  /** Sidebar title ("T3 Code home" Link to "/"): the index landing opens
   * a draft in the most recently active project (original _chat.index
   * IndexDraftLanding) — never the picker, and the sidebar scope does not
   * apply. NSH approximates "most recent" by thread list order (its
   * updatedAt is a display string). */
  const goHome = () => {
    const open = allProjects().filter(
      (p) => !p.archived && p.id !== SCRATCH_PROJECT_ID,
    );
    if (!open.length) {
      openNewThreadPicker();
      return;
    }
    let target = open[0];
    for (let i = threads().length - 1; i >= 0; i--) {
      const p = open.find((x) => x.id === threads()[i].projectId);
      if (p) {
        target = p;
        break;
      }
    }
    newThread(target.id);
  };
  const newThread = (pidOverride?: string, opts?: { fresh?: boolean }) => {
    const id = `t-new-${Date.now()}`;
    const pid =
      pidOverride ??
      threads().find((t) => t.id === selectedId())?.projectId ??
      projects[1].id;
    const envMode =
      projectSettings()[pid]?.envMode ?? threadDefaults().envMode;
    // Stamp the effective default model's label on the draft so every
    // display path (composer fallback, hover card) agrees with the
    // project/thread defaults instead of the demo placeholder.
    const draftModelLabel = draftModelLabelFor(pid);
    if (!opts?.fresh) {
      const existing = reusableEmptyDraft(pid);
      if (existing) {
        // Reopen the empty draft; a not-open draft's workspace context
        // resets to the project default (original emptyStoredDraftThread).
        if (existing.id !== selectedId()) {
          threads.set(
            threads().map((t) =>
              t.id === existing.id
                ? { ...t, envMode, branch: "main", model: draftModelLabel }
                : t,
            ),
          );
        }
        selectedId.set(existing.id);
        return;
      }
    }
    threads.set([
      ...withoutEmptyDrafts(pid),
      {
        id,
        projectId: pid,
        envMode,
        title: "Untitled thread",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: draftModelLabel,
        messages: [],
        draft: true,
      },
    ]);
    selectedId.set(id);
  };

  /** Start a thread in a project with a first prompt (PR fix findings). */
  const startThreadWithPrompt = (projectId: string, prompt: string) => {
    newThread(projectId, { fresh: true });
    if (prompt.trim()) send(prompt);
  };

  return (
    <Window id="main" titleBar={{ style: "hidden", height: 52, controlsOffset: { x: 12, y: 19 } }}>
      <View class="flex-1 bg-background">
        <ResizablePanelGroup
          class="flex-1"
          handleClass="bg-border"
          handleAccessibilityLabel="Resize panel"
        >
          <ResizablePanel
            size={sidebarWidth()}
            minSize={sidebarMinWidth()}
            maxSize={
              canvasSize().width > 0
                ? Math.max(sidebarMinWidth(), canvasSize().width - 640)
                : undefined
            }
            onResize={(e) => persistSidebarWidth(e.size)}
            fixed
            visible={sidebarOpen()}
            class="border-r border-sidebar-border"
          >
            <Sidebar
              projects={allProjects()}
              threads={threads().filter(
                (t) => !t.archived && (!t.draft || draftHasContent(t.id)),
              )}
              selectedId={selectedId()}
              agentNote={agentNote()}
              onSelect={selectThread}
              onNewThread={requestNewThread}
              onHome={goHome}
              onOpenSettings={() => openSettingsAt("appearance")}
              onArchiveThread={requestArchiveThread}
              onTogglePinThread={requestTogglePinThread}
              onDeleteThread={requestDeleteThread}
              onRenameThread={renameThread}
              onSettleThread={setThreadSettled}
              onMarkUnread={setThreadUnread}
              onMoveThreadToProject={moveThreadToProject}
              onNewThreadOnBranch={newThreadOnBranch}
              onRegenerateTitle={regenerateThreadTitle}
              titleRegeneratingIds={titleRegeneratingIds()}
              onDiscardDraft={discardThreadDraft}
              onOpenProjectSettings={() => openSettingsAt("projects")}
              onToggleProjectPin={(p) =>
                updateProjectOverride(p.id, { pinned: p.pinned !== true })
              }
              onUnarchiveProject={(p) => updateProjectOverride(p.id, { archived: false })}
              onOpenProviders={() => openSettingsAt("providers")}
              onProbeCurrentBranch={(p) =>
                p.path && (!p.envId || p.envId === LOCAL_ENVIRONMENT_ID)
                  ? probeCurrentBranch(p.path)
                  : Promise.resolve(null)
              }
              environmentLabel={(id) =>
                environments().find((e) => e.id === id)?.label
              }
              providerUpdates={providerUpdateList()}
              groupsEnabled={labsSettings().threadGroupsEnabled}
              bots={bots()}
              onOpenBotHomeChat={openBotHomeChat}
              onOpenBotMemory={(slug) => {
                void refreshBotFromDisk(slug);
                botMemoryTarget.set(slug);
                openSettingsAt("bots");
              }}
              onEditBot={(slug) => {
                botEditTarget.set(slug);
                openSettingsAt("bots");
              }}
              onConsolidateBot={consolidateBot}
              onDeleteBot={deleteBot}
              snoozePresetsForProject={(pid) =>
                  effectiveThreadDefaults(
                    allProjects().find((p) => p.id === pid)?.envId,
                    threadDefaults(),
                    envSettings(),
                  ).snoozePresets
                }
              onSnoozeThread={snoozeThread}
              onWakeThread={wakeThreadNow}
              onDismissWoke={dismissWoke}
              onCustomSnooze={(id) => {
                snoozeDialogMinutes.set('60');
                snoozeDialogError.set('');
                snoozeDialogThread.set(id);
              }}
              draftThreadIds={Object.keys(drafts()).filter((id) => drafts()[id]?.trim())}
              draftPreviews={Object.fromEntries(
                threads()
                  .filter((t) => t.draft)
                  .map((t) => [t.id, draftPreviewFor(t.id)]),
              )}
              collapsedGroupIds={collapsedGroups()}
              onToggleGroup={toggleGroupCollapsed}
              onSetThreadGroup={setThreadGroup}
              onAddToGroupDialog={(threadId) => {
                groupDialogName.set("");
                groupDialog.set({ kind: "add", threadId });
              }}
              onRenameGroupDialog={(g) => {
                groupDialogName.set(g.name);
                groupDialog.set({ kind: "rename", groupId: g.id });
              }}
              onDissolveGroupDialog={(g) => {
                groupDialog.set({ kind: "dissolve", groupId: g.id });
              }}
              onPinGroup={pinGroup}
              onSettleGroup={settleGroup}
              onNewThreadInGroup={newThreadInGroup}
              onToggleSidebar={() => sidebarOpen.set(!sidebarOpen())}
              canGoBack={navIndex() > 0}
              canGoForward={navIndex() < navHistory().length - 1}
              onGoBack={() => navGo(-1)}
              onGoForward={() => navGo(1)}
              onFindInThread={(id) => {
                selectThread(id);
                threadFindOpen.set(true);
              }}
              onSetThreadAutoSettle={setThreadAutoSettle}
              canContinueElsewhere={canContinueElsewhere}
              onContinueOnMachine={(id) => {
                handoffTargetId.set(null);
                handoffThreadId.set(id);
              }}
              onAddProject={() => openSettingsAt("projects")}
              onOpenBots={() => openSettingsAt("bots")}
              envMode={appearance().environmentIdentification}
              envIsDev={appInfo().development}
              envVersion={appInfo().version ?? undefined}
              groupingMode={general().sidebarProjectGroupingMode}
              workingShelfEnabled={general().sidebarWorkingShelfEnabled}
              rowLayout={general().sidebarRowLayout}
              navigationEntries={general().navigationEntries}
              onOpenPullRequests={() => {
                issuesOpen.set(false);
                pullRequestsOpen.set(!pullRequestsOpen());
              }}
              onOpenIssues={() => {
                pullRequestsOpen.set(false);
                issuesOpen.set(!issuesOpen());
              }}
              pullRequestsActive={pullRequestsOpen()}
              issuesActive={issuesOpen()}
              onOpenUsage={() => usageOpen.set(true)}
              scheme={resolvedSchemeOf(appearance().mode)}
            />
          </ResizablePanel>
          <ResizablePanel minSize={320}>
            <View
              class="flex-1"
              onLayout={({ bounds }) => {
                const { width, height } = bounds.size;
                const cur = canvasSize();
                if (cur.width !== width || cur.height !== height) {
                  canvasSize.set({ width, height });
                }
              }}
            >
              {pullRequestsOpen() ? (
                <PullRequestsPage
                  projects={allProjects()
                    .filter((p) => !p.archived)
                    .map((p) => ({ id: p.id, title: p.name, path: p.path, envId: p.envId }))}
                  environments={environments()}
                  onAddProject={() => openSettingsAt("projects")}
                  openTarget={prOpenTarget()}
                  onOpenTargetConsumed={() => prOpenTarget.set(null)}
                  onFixChecks={(projectId, prompt) => {
                    closeGitHubPages();
                    startThreadWithPrompt(projectId, prompt);
                  }}
                />
              ) : issuesOpen() ? (
                <IssuesPage
                  projects={allProjects()
                    .filter((p) => !p.archived)
                    .map((p) => ({ id: p.id, title: p.name, path: p.path, envId: p.envId }))}
                  environments={environments()}
                  onAddProject={() => openSettingsAt("projects")}
                />
              ) : null}
              {!pullRequestsOpen() && !issuesOpen() ? (
              <ThreadView
                bots={bots().map((b) => ({ slug: b.slug, title: b.title }))}
                thread={selected()}
                project={
                  allProjects().find((p) => p.id === selected().projectId) ?? projects[0]
                }
                onSend={send}
                onStartWithoutProject={startScratchFromDraft}
                branches={branches()}
                branchesLoading={branchesLoading()}
                branchesError={branchesError()}
                onLoadBranches={loadBranches}
                onSelectBranch={stripSelectBranch}
                previousWorktreeLabel={previousWorktreeLabelFor(selectedId())}
                onUsePreviousWorktree={usePreviousWorktreeForDraft}
                onSteerQueued={steerNextQueued}
                onSideChat={(text) => startSideChat(text || undefined)}
                snapShotEnabled={snapShotSettings().enabled}
                onTakeSnapshot={takeSnapshot}
                speechLanguage={general().speechLanguage}
                readAloudVoice={general().readAloudVoice}
                readAloudSpeed={general().readAloudSpeed}
                readAloudSkipCodeBlocks={general().readAloudSkipCodeBlocks}
                onClearSession={() => {
                  resetProviderSession(selectedId());
                  agentNote.set(t("Session cleared. The next message starts a fresh session."));
                }}
                onToggleDetails={toggleDetails}
                threadPanelOpen={detailsCardOpen()}
                onFindOpenChange={(open) => threadFindOpen.set(open)}
                findOpen={threadFindOpen()}
                sidebarCollapsed={!sidebarOpen()}
                onExpandSidebar={() => sidebarOpen.set(true)}
                timestampFormat={general().timestampFormat}
                confirmTerminalClose={general().confirmTerminalClose}
                onTerminalCloseRequest={requestTerminalClose}
                terminalOpen={bottomTerminalOpen()}
                onToggleTerminal={toggleBottomTerminal}
                onTerminalPanes={(threadId, count) => noteTerminalThread(threadId, count)}
                projectActions={activeProjectActions()}
                onRunProjectAction={(a) => runProjectAction(selected().projectId, a)}
                onOpenProjectActions={() => openSettingsAt("projects")}
                lastUsage={lastUsageByThread()[selected().id] ?? null}
                workspacePath={selected().workspacePath}
                onEnvModeChange={setThreadEnvMode}
                onToggleRightPanel={() => {
                  notePanelUserAction();
                  setColumnOpen(!columnOpen());
                }}
                onOpenDiff={openDiff}
                chatMaxWidth={CHAT_WIDTH_PX[appearance().chatWidth]}
                effortDisplay={appearance().effortDisplay}
                scheme={resolvedSchemeOf(appearance().mode)}
                effortLabel={(() => {
                  const sel = effectiveModelSelection(selected().id);
                  const g = effortGlyphFor(
                    catalogCache()?.providers
                      .find((p) => p.id === (sel?.providerID ?? ""))
                      ?.models.find((m) => m.id === sel?.modelID)?.efforts,
                    sel?.effort,
                  );
                  if (g && "label" in g) return g.label;
                  const lv = sel?.effort;
                  return lv ? effortLabel(lv) : null;
                })()}
                effortBars={(() => {
                  const sel = effectiveModelSelection(selected().id);
                  const g = effortGlyphFor(
                    catalogCache()?.providers
                      .find((p) => p.id === (sel?.providerID ?? ""))
                      ?.models.find((m) => m.id === sel?.modelID)?.efforts,
                    sel?.effort,
                  );
                  return g && "bars" in g ? g.bars : null;
                })()}
                renderMath={appearance().renderMath}
                toolCallVisibility={general().toolCallVisibility}
                screenReaderAnnouncements={general().screenReaderAnnouncements}
                composerContext={appearance().composerContext}
                diffText={diffText()}
                promptFontFamily={resolveFonts(appearance()).prompt}
                promptFontSize={resolveFonts(appearance()).promptSize}
                codeFontFamily={resolveFonts(appearance()).code}
                codeFontSize={resolveFonts(appearance()).codeSize}
                wordWrap={appearance().wordWrap}
                terminalFontFamily={resolveFonts(appearance()).terminal}
                terminalFontSize={resolveFonts(appearance()).terminalSize}
                onApprovalReply={replyApproval}
                onToggleExpand={toggleExpand}
                draft={drafts()[selected().id] ?? ""}
                onDraftChange={(v) =>
                  drafts.set({ ...drafts(), [selected().id]: v })
                }
                onFork={(messageId) => forkThread(selected().id, messageId)}
                onUndo={(messageId) => undoTurn(selected().id, messageId)}
                onEditFromHere={(messageId) => undoTurn(selected().id, messageId)}
                onOpenLink={(urlRaw) => {
                  const url = urlRaw.trim();
                  if (!url || url.startsWith("#")) return;
                  // Pull request links open the in-app page when the
                  // setting says so (original pullRequestLinksOpenInApp).
                  const prLink = parsePullRequestWebUrl(url);
                  if (prLink && general().pullRequestLinksOpenInApp !== false) {
                    prOpenTarget.set({ number: prLink.number });
                    issuesOpen.set(false);
                    pullRequestsOpen.set(true);
                    return;
                  }
                  if (/^https?:\/\//i.test(url)) {
                    requestedPreview.set({ seq: ++previewReqSeq, url });
                    openRightTab("preview");
                    return;
                  }
                  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return;
                  const clean = url.split("#")[0].split("?")[0];
                  if (!clean || clean.startsWith("/")) return;
                  selectFile(clean.replace(/^\.\//, ""));
                  openRightTab("files");
                }}
                attachments={attachmentsByThread()[selected().id] ?? []}
                onAttachmentsChange={(list) =>
                  attachmentsByThread.set({
                    ...attachmentsByThread(),
                    [selected().id]: list,
                  })
                }
                files={files()}
                queued={queuedByThread()[selected().id] ?? []}
                onDequeue={(id) =>
                  queuedByThread.set({
                    ...queuedByThread(),
                    [selected().id]: (
                      queuedByThread()[selected().id] ?? []
                    ).filter((q) => q.id !== id),
                  })
                }
                onEditQueued={(item) => {
                  const tid = selected().id;
                  queuedByThread.set({
                    ...queuedByThread(),
                    [tid]: (queuedByThread()[tid] ?? []).filter(
                      (q) => q.id !== item.id,
                    ),
                  });
                  drafts.set({
                    ...drafts(),
                    [tid]: drafts()[tid] ? drafts()[tid] + "\n" + item.text : item.text,
                  });
                  if (item.attachments.length) {
                    attachmentsByThread.set({
                      ...attachmentsByThread(),
                      [tid]: [
                        ...(attachmentsByThread()[tid] ?? []),
                        ...item.attachments,
                      ],
                    });
                  }
                }}
                slashCommands={slashData().commands}
                sendShortcut={general().sendShortcut}
                showSkillsInSlashMenu={general().showSkillsInSlashMenu}
                voiceShortcutMode={general().voiceShortcutMode}
                skills={slashData().skills}
                onStop={() => {
                  stopMarks.add(selected().id);
                  agentNote.set(t("Stopping…"));
                  void stopGeneration(selectedId(), workspaceEnvForProject(selected().projectId));
                }}
                modelLabel={
                  effectiveModelSelection(selected().id)?.label ?? selected().model
                }
                modelSelection={effectiveModelSelection(selected().id)}
                favorites={modelPrefs().favorites}
                permissionMode={
                  modelPrefs().modes[selected().id] ??
                  projectDefaultsFor(selected().id)?.permissionMode ??
                  effectiveThreadDefaults(
                    workspaceEnvForProject(selected().projectId)?.id,
                    threadDefaults(),
                    envSettings(),
                  ).permissionMode
                }
                onSelectModel={(sel) =>
                  modelPrefs.set({
                    ...modelPrefs(),
                    models: { ...modelPrefs().models, [selectedId()]: sel },
                  })
                }
                onToggleFavorite={(key) => {
                  const favs = modelPrefs().favorites;
                  modelPrefs.set({
                    ...modelPrefs(),
                    favorites: favs.includes(key)
                      ? favs.filter((f) => f !== key)
                      : [...favs, key],
                  });
                }}
                providerInstances={
                  workspaceEnvForProject(selected().projectId)
                    ? undefined
                    : providerInstances()
                }
                env={workspaceEnvForProject(selected().projectId)}
                onPermissionMode={(mode) => {
                  const threadId = selectedId();
                  modelPrefs.set({
                    ...modelPrefs(),
                    modes: { ...modelPrefs().modes, [threadId]: mode },
                  });
                  void setPermissionMode(threadId, mode, workspaceEnvForProject(threads().find((t) => t.id === threadId)?.projectId ?? "")).catch((e) =>
                    agentNote.set(
                      `Permission mode failed: ${errorText(e)}`,
                    ),
                  );
                }}
              />
              ) : null}
              {detailsCardOpen() && !pullRequestsOpen() && !issuesOpen() ? (
                <View style={detailsCardStyle()}>
                  <DetailsCard
                    project={
                      allProjects().find((p) => p.id === selected().projectId) ??
                      projects[0]
                    }
                    branch={selected().branch}
                    prs={selected().prs ?? []}
                    diffText={diffText()}
                    onOpenDiff={openDiff}
                    editorPath={
                      selected().workspacePath ??
                      allProjects().find((p) => p.id === selected().projectId)?.path ??
                      ""
                    }
                    onOpenEditor={(app) => {
                      void openInEditor(
                        app,
                        selected().workspacePath ??
                          allProjects().find((p) => p.id === selected().projectId)?.path ??
                          "",
                      );
                    }}
                    availableHeight={detailsCardMaxHeight()}
                    contentKey={(() => {
                      const v = resolveThreadDetailsVisibility(general().threadDetailsItems);
                      return THREAD_DETAILS_ITEMS.filter((i) => v[i.id])
                        .map((i) => i.id)
                        .join();
                    })()}
                    envMode={selected().envMode ?? "local"}
                    workspacePath={selected().workspacePath ?? null}
                    envLocked={selected().messages.length > 0}
                    onEnvModeChange={setThreadEnvMode}
                    availableEditors={availableEditors()}
                    preferredEditorId={preferredEditorDef()?.id ?? null}
                    onPreferredEditorChange={(id) => {
                      lastEditorId.set(id);
                      void Storage.setItem(LAST_EDITOR_STORAGE_KEY, id).catch(() => {});
                    }}
                    automations={scheduledState().tasks.filter(
                      (task) => task.threadId === selected().id,
                    )}
                    timestampFormat={general().timestampFormat}
                    onRunAutomation={(id) => runScheduledTask(id, true)}
                    onToggleAutomation={setTaskEnabled}
                    onOpenAutomations={() => {
                      dismissDetailsPopover();
                      openSettingsAt("scheduled-tasks");
                    }}
                    onEditAutomation={() => {
                      dismissDetailsPopover();
                      openSettingsAt("scheduled-tasks");
                    }}
                    contextUsage={(() => {
                      const usage =
                        lastUsageByThread()[selected().id] ?? selected().lastUsage;
                      if (!usage) return null;
                      const sel = modelPrefs().models[selected().id];
                      const model = sel
                        ? catalogCache()
                            ?.providers.find((p) => p.id === sel.providerID)
                            ?.models.find((m) => m.id === sel.modelID)
                        : undefined;
                      return {
                        usedTokens:
                          usage.input + usage.cacheRead + usage.cacheWrite + usage.output,
                        maxTokens: model?.contextWindow ?? null,
                        autoCompactTokens: model?.autoCompactThreshold ?? null,
                        inputTokens: usage.input,
                        cachedInputTokens: usage.cacheRead,
                        outputTokens: usage.output,
                      };
                    })()}
                    onToggleDetailsItem={(id, visible) => {
                      const item = THREAD_DETAILS_ITEMS.find((i) => i.id === id);
                      if (item) {
                        updateGeneral({
                          threadDetailsItems: setThreadDetailsItem(
                            general().threadDetailsItems,
                            item,
                            visible,
                          ),
                        });
                      }
                    }}
                    onResetDetailsItems={() => updateGeneral({ threadDetailsItems: {} })}
                    branches={branches()}
                    branchesLoading={branchesLoading()}
                    branchesError={branchesError()}
                    onLoadBranches={loadBranches}
                    onSwitchBranch={requestSwitchBranch}
                    detailsIsDefault={isDefaultThreadDetailsVisibility(
                      resolveThreadDetailsVisibility(general().threadDetailsItems),
                    )}
                    projectActions={activeProjectActions()}
                    onRunProjectAction={(a) => {
                      runProjectAction(selected().projectId, a);
                    }}
                    onOpenProjectSettings={() => {
                      dismissDetailsPopover();
                      openSettingsAt("projects");
                    }}
                    onOpenPr={() => {
                      openRightTab("pr");
                    }}
                    gitQuickAction={resolveGitQuickAction(gitStatus(), gitBusy())}
                    gitMenuItems={gitMenuItems(gitStatus(), gitBusy())}
                    onGitAction={handleGitAction}
                    onGitQuickPress={handleGitQuickPress}
                    visibility={resolveThreadDetailsVisibility(general().threadDetailsItems)}
                  />
                </View>
              ) : null}
            </View>
          </ResizablePanel>
          <ResizablePanel
            size={440}
            minSize={320}
            visible={columnOpen()}
            class="border-l border-border"
          >
            <View
              ref={(r) => {
                rightPanelRef = r;
              }}
              class="flex-1 min-h-0"
            >
            <RightColumn
              tab={surfaceTab()}
              openTabs={openRightTabs()}
              onOpenTab={openRightTab}
              onCloseTab={closeRightTab}
              onSelectTab={(tab) => {
                notePanelUserAction();
                if (tab === null) surfaceTab.set(null);
                else openRightTab(tab);
              }}
              scheme={resolvedSchemeOf(appearance().mode)}
              files={files()}
              filesNote={filesNote()}
              onSelectFile={selectFile}
              onClearPreviewFile={() => previewFile.set(null)}
              onRefreshFiles={refreshFiles}
              previewFile={previewFile()}
              diffText={diffText()}
              diffNote={diffNote()}
              codeFontFamily={resolveFonts(appearance()).code}
              codeFontSize={resolveFonts(appearance()).codeSize}
              wordWrap={appearance().wordWrap}
              terminalFontFamily={resolveFonts(appearance()).terminal}
              terminalFontSize={resolveFonts(appearance()).terminalSize}
              htmlPreviewMaxWidth={HTML_PREVIEW_WIDTH_PX[appearance().htmlPreviewWidth]}
              browserHomepage={browserSettings().homepage}
              browserRestoreTabs={browserSettings().restoreTabs}
              browserSearchTemplate={browserSearchTemplate(browserSettings())}
              browserDefaultZoomFactor={browserSettings().defaultZoomFactor}
              browserDefaultAppearance={browserSettings().appearance}
              browserDefaultViewport={browserSettings().viewport}
              requestedPreview={requestedPreview()}
              onOpenBrowserMiniPlayer={(payload) => {
                miniPlayer.set(payload);
                setColumnOpen(false);
              }}
              sidecarClient={browserSidecarClient()}
              agentTabId={agentTabByThread()[selected().id] ?? null}
              agentTabs={agentTabsByThread()[selected().id] ?? []}
              onSelectAgentTab={(id) => {
                const cur = { ...agentTabByThread() };
                if (id) cur[selected().id] = id;
                else delete cur[selected().id];
                agentTabByThread.set(cur);
              }}
              onPopoutBrowserWindow={(payload) => {
                openSeparateBrowserWindow({
                  ...payload,
                  cwd:
                    selected().workspacePath ??
                    (selected().projectId
                      ? (allProjects().find((p) => p.id === selected().projectId)?.path ?? "")
                      : ""),
                  searchTemplate: browserSearchTemplate(browserSettings()),
                });
              }}
              diffColorScheme={appearance().diffColorScheme}
              diffLayout={general().diffLayout === "split" ? "split" : "unified"}
              diffIgnoreWhitespace={general().diffIgnoreWhitespace}
              diffExpandAll={!general().diffFilesCollapsed}
              diffTruncated={diffTruncated()}
              diffTotals={diffTotals()}
              branchDiffText={branchDiffText()}
              branchDiffTruncated={branchDiffTruncated()}
              branchDiffTotals={branchDiffTotals()}
              onRequestBranchDiff={loadBranchDiff}
              onRefreshDiff={() => refreshGit()}
              onLoadFullDiff={loadFullDiff}
              diffBase={diffBase()}
              commitOptions={commitOptions()}
              onSelectDiffBase={selectDiffBase}
              baseRefChoices={baseRefChoices()}
              onLoadBaseRefs={loadBaseRefs}
              onSelectBaseRef={selectDiffBase}
              onDiffLayoutChange={(layout) => updateGeneral({ diffLayout: layout })}
              fileEditorLabel={preferredEditorDef()?.label ?? null}
              onOpenFileInEditor={(absPath) => {
                const def = preferredEditorDef();
                if (def) void openInEditor(def.app, absPath);
              }}
              cwd={selected().workspacePath ?? (selected().projectId ? (allProjects().find((p) => p.id === selected().projectId)?.path ?? "") : "")}
              terminalEnv={workspaceEnvForProject(selected().projectId)}
              branch={selected().branch}
              prs={selected().prs ?? []}
              changedFiles={selected().changedFiles}
              onAddPr={(ref) => {
                const tid = selectedId();
                threads.set(
                  threads().map((th) =>
                    th.id === tid && !(th.prs ?? []).includes(ref)
                      ? { ...th, prs: [...(th.prs ?? []), ref] }
                      : th,
                  ),
                );
              }}
              gitQuickAction={resolveGitQuickAction(gitStatus(), gitBusy())}
              onGitQuickPress={handleGitQuickPress}
              relatedThreads={threads().filter(
                (th) => !th.archived && th.id !== selected().id && th.projectId === selected().projectId,
              )}
              onSelectThread={openRelatedThread}
              requestedSideThreadId={requestedSideThreadId()}
              onStartSideChat={(text) => startSideChat(text)}
              onSendSideChat={(threadId, text) => sendSideChat(threadId, text)}
              onDeleteSideChat={(threadId) => deleteSideChat(threadId)}
              sideThreadOpenTarget={general().sideThreadOpenTarget}
              deviceHosts={deviceHosts()}
              onProbeSshHost={(host) => probeSshDeviceHost(host)}
              onOpenDevicesSettings={() => openSettingsAt("devices")}
              confirmTerminalClose={general().confirmTerminalClose}
              onTerminalCloseRequest={requestTerminalClose}
              onClose={() => setColumnOpen(false)}
            />
            </View>
          </ResizablePanel>
        </ResizablePanelGroup>
      {branchSwitchTarget() ? (
        <View class="fixed inset-0 items-center justify-center" style={{ zIndex: 92 }}>
          <View
            class="absolute inset-0 bg-background/60"
            onPress={() => branchSwitchTarget.set(null)}
          />
          <View
            class="w-[440px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl p-6 gap-3"
            style={{ zIndex: 93 }}
          >
            <Text class="text-base font-semibold text-foreground">
              {t("Switch to %{branch}?", { branch: branchSwitchTarget() ?? "" })}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {t(
                "You have uncommitted changes. They carry over to the other branch, or block the switch if they conflict.",
              )}
            </Text>
            <View class="flex-row justify-end gap-2">
              <Button
                class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => branchSwitchTarget.set(null)}
              >
                <Text class="text-xs text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 items-center justify-center rounded-md bg-primary px-3"
                accessibilityLabel={t("Switch branch")}
                onPress={() => {
                  const name = branchSwitchTarget();
                  branchSwitchTarget.set(null);
                  if (name) switchBranchNow(name);
                }}
              >
                <Text class="text-xs font-medium text-primary-foreground">
                  {t("Switch branch")}
                </Text>
              </Button>
            </View>
          </View>
        </View>
      ) : null}
      {usageOpen() ? (
        <UsagePage
          limitsShowUsed={general().usageLimitsShowUsed === true}
          usageSources={scopedUsageSources()}
          environments={environments()}
          onClose={() => usageOpen.set(false)}
        />
      ) : null}
      {miniPlayer() ? (
        <BrowserMiniPlayer
          state={miniPlayer()!}
          client={browserSidecarClient()}
          cwd={
            selected().workspacePath ??
            (selected().projectId
              ? (allProjects().find((p) => p.id === selected().projectId)?.path ?? "")
              : "")
          }
          searchTemplate={browserSearchTemplate(browserSettings())}
          onDockToPanel={(state) => {
            if (state.tabId) {
              agentTabByThread.set({
                ...agentTabByThread(),
                [selected().id]: state.tabId,
              });
            }
            miniPlayer.set(null);
            openRightTab("preview");
          }}
          onClose={() => miniPlayer.set(null)}
        />
      ) : null}
      {commitDialog() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[640px] max-w-[94%] max-h-[86%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Commit changes")}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => commitDialog.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <View class="px-4 py-3 gap-3">
              <Text class="text-sm text-muted-foreground">
                {t(
                  "Review and confirm your commit. Leave the message blank to auto-generate one.",
                )}
              </Text>
              <Button
                class="flex-row items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                accessibilityLabel={t("Include all files")}
                onPress={() => {
                  const all = (gitStatus()?.files ?? []).map((f) => f.path);
                  commitSelected.set(
                    commitSelected().length === all.length ? [] : all,
                  );
                }}
              >
                <View class="size-4 items-center justify-center rounded border border-border">
                  {commitSelected().length ===
                  (gitStatus()?.files ?? []).length &&
                  commitSelected().length > 0 ? (
                    <Icon name="check" size={12} />
                  ) : null}
                </View>
                <Text class="flex-1 text-sm text-foreground">
                  {t("Include all files")}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  +{commitTotals().additions} -{commitTotals().deletions}
                </Text>
              </Button>
              <Scroll class="max-h-56">
                <View class="gap-0.5">
                  {(gitStatus()?.files ?? []).map((f) => {
                    const selected = commitSelected().includes(f.path);
                    return (
                      <Button
                        class="flex-row items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                        accessibilityLabel={f.path}
                        onPress={() =>
                          commitSelected.set(
                            selected
                              ? commitSelected().filter((x) => x !== f.path)
                              : [...commitSelected(), f.path],
                          )
                        }
                      >
                        <View class="size-4 items-center justify-center rounded border border-border">
                          {selected ? <Icon name="check" size={12} /> : null}
                        </View>
                        <Text class="flex-1 text-sm text-foreground">{f.path}</Text>
                        <Text class="text-xs text-muted-foreground">
                          +{f.additions} -{f.deletions}
                        </Text>
                      </Button>
                    );
                  })}
                </View>
              </Scroll>
              <Input
                value={commitMessage()}
                onChange={(e) => commitMessage.set(e.value)}
                placeholder={t("Leave empty to auto-generate")}
                accessibilityLabel={t("Commit message")}
                class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
              />
              {commitGenerating() ? (
                <Text class="text-xs text-muted-foreground">{t("Generating…")}</Text>
              ) : null}
              {commitError() ? (
                <Text class="text-xs text-red-600">{commitError()}</Text>
              ) : null}
              <View class="flex-row items-center gap-2 justify-end">
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Cancel")}
                  onPress={() => commitDialog.set(null)}
                >
                  <Text class="text-sm text-foreground">{t("Cancel")}</Text>
                </Button>
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={
                    commitDialog()!.createPrAfter
                      ? t("Commit, push & PR")
                      : commitDialog()!.pushAfter
                        ? t("Commit & push")
                        : t("Commit")
                  }
                  onPress={() => void confirmCommit()}
                >
                  <Text class="text-sm text-primary-foreground">
                    {commitDialog()!.createPrAfter
                      ? t("Commit, push & PR")
                      : commitDialog()!.pushAfter
                        ? t("Commit & push")
                        : t("Commit")}
                  </Text>
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : null}
      {prDialogOpen() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[640px] max-w-[94%] max-h-[86%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Create pull request")}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => prDialogOpen.set(false)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <View class="px-4 py-3 gap-3">
              <Text class="text-sm text-muted-foreground">{t("Pull request title")}</Text>
              <Input
                value={prTitle()}
                onChange={(e) => prTitle.set(e.value)}
                placeholder={t("Pull request title")}
                accessibilityLabel={t("Pull request title")}
                class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
              />
              <Text class="text-sm text-muted-foreground">{t("Body")}</Text>
              <Input
                value={prBody()}
                onChange={(e) => prBody.set(e.value)}
                placeholder={t("Body")}
                accessibilityLabel={t("Body")}
                class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
              />
              {prError() ? (
                <Text class="text-xs text-red-600">{prError()}</Text>
              ) : null}
              <View class="flex-row items-center gap-2 justify-end">
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Cancel")}
                  onPress={() => prDialogOpen.set(false)}
                >
                  <Text class="text-sm text-foreground">{t("Cancel")}</Text>
                </Button>
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={t("Create pull request")}
                  onPress={() => void confirmPr()}
                >
                  <Text class="text-sm text-primary-foreground">
                    {t("Create pull request")}
                  </Text>
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : null}
      {handoffThreadId() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[480px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Icon name="monitor-up" size={15} />
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Continue on another machine")}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => {
                  handoffThreadId.set(null);
                  handoffTargetId.set(null);
                }}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <View class="px-4 py-3 gap-3">
              <Text class="text-sm text-muted-foreground">
                {t(
                  "The thread moves with its conversation and its code, including commits you have not pushed and uncommitted changes. This copy becomes read-only.",
                )}
              </Text>
              {(() => {
                const th = threads().find((x) => x.id === handoffThreadId());
                const targets = th ? handoffTargetsFor(th) : [];
                return targets.length === 0 ? (
                  <Text class="text-sm text-muted-foreground">
                    {t("This machine has no linked machines.")}
                  </Text>
                ) : (
                  <View class="gap-1">
                    {targets.map((target) => (
                      <Button
                        class="flex-row items-center gap-2.5 rounded-md px-2 py-2 hover:bg-accent"
                        accessibilityLabel={target.label}
                        onPress={() => handoffTargetId.set(target.id)}
                      >
                        <View class="size-4 shrink-0 items-center justify-center rounded-full border border-border">
                          {handoffTargetId() === target.id ? (
                            <View class="size-2 rounded-full bg-primary" />
                          ) : null}
                        </View>
                        <Icon name="server" size={14} color={token("muted-foreground")} />
                        <Text class="flex-1 text-sm font-medium text-foreground">{target.label}</Text>
                      </Button>
                    ))}
                  </View>
                );
              })()}
              <View class="flex-row items-center gap-2 justify-end">
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Cancel")}
                  onPress={() => {
                    handoffThreadId.set(null);
                    handoffTargetId.set(null);
                  }}
                >
                  <Text class="text-sm text-foreground">{t("Cancel")}</Text>
                </Button>
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  disabled={!handoffTargetId()}
                  accessibilityLabel={t("Move thread")}
                  onPress={() => moveThreadToMachine()}
                >
                  <Text class="text-sm font-medium text-primary-foreground">
                    {(() => {
                      const th = threads().find((x) => x.id === handoffThreadId());
                      const tg = th
                        ? handoffTargetsFor(th).find((x) => x.id === handoffTargetId())
                        : undefined;
                      return tg ? t("Move to %{machine}", { machine: tg.label }) : t("Move thread");
                    })()}
                  </Text>
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : null}
      {groupDialog() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[480px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Icon name="folder-tree" size={15} />
              <Text class="flex-1 text-sm font-medium text-foreground">
                {groupDialog()!.kind === "rename"
                  ? t("Rename group")
                  : groupDialog()!.kind === "dissolve"
                    ? t("Ungroup threads")
                    : t("Add to group")}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => groupDialog.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <View class="px-4 py-3 gap-3">
              {groupDialog()!.kind === "dissolve" ? (
                <Text class="text-sm text-muted-foreground">
                  {t("Threads stay in their current lists.")}
                </Text>
              ) : (
                <View class="gap-2">
                  <Input
                    value={groupDialogName()}
                    onChange={(e) => groupDialogName.set(e.value)}
                    onSubmit={() => applyGroupDialog()}
                    placeholder={t("Group name")}
                    accessibilityLabel={t("Group name")}
                    class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                  {groupDialog()!.kind === "add"
                    ? existingGroups()
                        .filter((g) =>
                          g.name
                            .toLowerCase()
                            .includes(groupDialogName().trim().toLowerCase()),
                        )
                        .map((g) => (
                          <Button
                            class="flex-row items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                            accessibilityLabel={g.name}
                            onPress={() => {
                              setThreadGroup(groupDialog()!.threadId!, g);
                              groupDialog.set(null);
                            }}
                          >
                            <Icon name="folder-tree" size={14} />
                            <Text class="text-sm text-foreground">{g.name}</Text>
                          </Button>
                        ))
                    : null}
                </View>
              )}
              <View class="flex-row items-center gap-2 justify-end">
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Cancel")}
                  onPress={() => groupDialog.set(null)}
                >
                  <Text class="text-sm text-foreground">{t("Cancel")}</Text>
                </Button>
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={
                    groupDialog()!.kind === "dissolve"
                      ? t("Ungroup threads")
                      : groupDialog()!.kind === "rename"
                        ? t("Save")
                        : t("Add to group")
                  }
                  onPress={() => applyGroupDialog()}
                >
                  <Text class="text-sm text-primary-foreground">
                    {groupDialog()!.kind === "dissolve"
                      ? t("Ungroup threads")
                      : groupDialog()!.kind === "rename"
                        ? t("Save")
                        : t("Add to group")}
                  </Text>
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : null}
      {paletteOpen() ? (
        <View
          class="items-center justify-start bg-background/60 pt-[12%]"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 60 }}
        >
          <View class="w-[560px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 py-2 border-b border-border">
              {paletteMode() === "new-thread-in" ? (
                <Button
                  class="size-8 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={t("Back")}
                  onPress={() => {
                    paletteMode.set("root");
                    paletteQuery.set("");
                    paletteSel.set(0);
                  }}
                >
                  <Icon name="arrow-left" size={15} />
                </Button>
              ) : (
                <Icon name="search" size={15} />
              )}
              <Input
                autoFocus
                value={paletteQuery()}
                onChange={(e) => {
                  paletteQuery.set(e.value);
                  paletteSel.set(0);
                }}
                onKeyPress={(e) => {
                  const count = paletteFiltered().items.length;
                  if (
                    paletteMode() === "new-thread-in" &&
                    e.key === "backspace" &&
                    !paletteQuery()
                  ) {
                    paletteMode.set("root");
                    paletteSel.set(0);
                  } else if (e.key === "down" && count) {
                    paletteSel.set((paletteFiltered().sel + 1) % count);
                  } else if (e.key === "up" && count) {
                    paletteSel.set((paletteFiltered().sel - 1 + count) % count);
                  }
                }}
                onSubmit={() => runPaletteItem()}
                placeholder={
                  paletteMode() === "new-thread-in"
                    ? t("Search...")
                    : t("Search commands, projects, and threads...")
                }
                accessibilityLabel={t("Command palette")}
                class="flex-1 text-sm px-1 py-1.5"
              />
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => paletteOpen.set(false)}
              >
                <Icon name="x" size={15} />
              </Button>
            </View>
            <Scroll class="max-h-[340px]">
              <View class="p-1 gap-0.5">
                {paletteFiltered().groups.map((group) => (
                  <View class="gap-0.5">
                    <Text class="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                      {group.label}
                    </Text>
                    {group.items.map((item, idx) => (
                      <Button
                        class={
                          (item.sub ? "py-1.5 " : "h-8 ") +
                          "flex-row items-center gap-2 rounded-md px-2 " +
                          (group.start + idx === paletteFiltered().sel ? "bg-accent" : "hover:bg-accent")
                        }
                        accessibilityLabel={item.label}
                        onPress={() => runPaletteCommand(item)}
                      >
                        {item.badgeProject ? (
                          <View
                            class="size-5 shrink-0 items-center justify-center rounded"
                            style={{
                              backgroundColor: projectMonogramStyle(
                                item.badgeProject.name,
                                colorScheme(),
                              ).bg,
                            }}
                          >
                            <Text
                              class="font-mono text-[10px] font-bold leading-none"
                              style={{
                                color: projectMonogramStyle(item.badgeProject.name, colorScheme())
                                  .fg,
                              }}
                            >
                              {projectMonogramStyle(item.badgeProject.name, colorScheme()).text}
                            </Text>
                          </View>
                        ) : item.icon ? (
                          <Icon name={item.icon} size={16} />
                        ) : null}
                        {item.sub ? (
                          <View class="flex-1 min-w-0">
                            <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
                              {item.label}
                            </Text>
                            <Text
                              class="text-xs text-muted-foreground"
                              style={{ numberOfLines: 1 }}
                            >
                              {item.sub}
                            </Text>
                          </View>
                        ) : item.ranges && item.ranges.length ? (
                          <View class="flex-1 min-w-0 flex-row items-center">
                            {paletteSegments(item).map((seg) => (
                              <Text
                                class={
                                  seg.hit
                                    ? "text-sm font-semibold text-foreground"
                                    : "text-sm text-foreground"
                                }
                                style={{ numberOfLines: 1 }}
                              >
                                {seg.text}
                              </Text>
                            ))}
                          </View>
                        ) : (
                          <Text
                            class="flex-1 text-sm text-foreground"
                            style={{ numberOfLines: 1 }}
                          >
                            {item.label}
                          </Text>
                        )}
                        {item.hint ? (
                          <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                            {item.hint}
                          </Text>
                        ) : null}
                      </Button>
                    ))}
                  </View>
                ))}
                {paletteFiltered().items.length ? null : (
                  <Text class="px-2 py-10 text-center text-sm text-muted-foreground">
                    {paletteMode() === "new-thread-in"
                      ? t("No matching projects.")
                      : paletteQuery().trim().startsWith(">")
                        ? t("No matching actions.")
                        : t("No matching commands, projects, or threads.")}
                  </Text>
                )}
              </View>
            </Scroll>
            {paletteMode() === "new-thread-in" ? (
              <View class="flex-row items-center gap-4 px-3 py-2 border-t border-border">
                <Text class="text-xs text-muted-foreground">{"↑↓ " + t("Move")}</Text>
                <Text class="text-xs text-muted-foreground">{"Enter " + t("Select")}</Text>
                <Text class="text-xs text-muted-foreground">{"Backspace " + t("Back")}</Text>
                <Text class="text-xs text-muted-foreground">{"Esc " + t("Close")}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      {filePickerOpen() ? (
        <View
          class="items-center justify-start bg-background/60 pt-[12%]"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 55 }}
        >
          <View class="w-[560px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="px-3 py-2 border-b border-border">
              <Input
                autoFocus
                value={filePickerQuery()}
                onChange={(e) => filePickerQuery.set(e.value)}
                onSubmit={() => {
                  const first = filePickerRows()[0];
                  if (first) pickFile(first.relPath);
                }}
                placeholder={t("Open file...")}
                accessibilityLabel={t("Open file...")}
                class="w-full text-sm px-2 py-1.5"
              />
            </View>
            <Scroll class="max-h-[320px]">
              <View class="p-1 gap-0.5">
                {filePickerRows().map((row) => (
                  <Button
                    class="h-8 flex-row items-center gap-2 rounded-md px-2 hover:bg-accent"
                    accessibilityLabel={row.relPath}
                    onPress={() => pickFile(row.relPath)}
                  >
                    <Text class="text-sm text-foreground">{row.name}</Text>
                    <Text class="flex-1 text-xs text-muted-foreground">{row.relPath}</Text>
                  </Button>
                ))}
                {filePickerRows().length ? null : (
                  <Text class="px-2 py-3 text-sm text-muted-foreground">{t("No matching files.")}</Text>
                )}
              </View>
            </Scroll>
          </View>
        </View>
      ) : null}
      {threadConfirmTarget() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 57 }}
        >
          <View class="w-[440px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="px-4 py-3 gap-2">
              <Text class="text-sm font-medium text-foreground">
                {threadConfirmTarget()!.kind === "remove-project"
                  ? (() => {
                      const c = removeProjectConfirm(threadConfirmTarget()!.id);
                      return c.count === 1
                        ? t('Remove project "%{label}" and delete its %{count} thread?', c)
                        : c.count > 1
                          ? t('Remove project "%{label}" and delete its %{count} threads?', c)
                          : t('Remove project "%{label}"?', c);
                    })()
                  : threadConfirmTarget()!.kind === "terminal-close"
                  ? t(`Close terminal "%{label}"?`, { label: t("Terminal") })
                  : threadConfirmTarget()!.kind === "delete"
                  ? t(`Delete thread "%{title}"?`, {
                      title: threads().find((x) => x.id === threadConfirmTarget()!.id)?.title ?? "",
                    })
                  : threadConfirmTarget()!.kind === "unpin"
                    ? t(`Unpin thread "%{title}"?`, {
                        title: threads().find((x) => x.id === threadConfirmTarget()!.id)?.title ?? "",
                      })
                    : t(`Archive thread "%{title}"?`, {
                        title: threads().find((x) => x.id === threadConfirmTarget()!.id)?.title ?? "",
                      })}
              </Text>
              {threadConfirmTarget()!.kind === "delete" ? (
                <Text class="text-xs text-muted-foreground">
                  {t("This permanently clears conversation history for this thread.")}
                </Text>
              ) : threadConfirmTarget()!.kind === "terminal-close" ? (
                <Text class="text-xs text-muted-foreground">
                  {t("This stops the running process and clears its history.")}
                </Text>
              ) : threadConfirmTarget()!.kind === "remove-project" ? (
                <View class="gap-1">
                  {removeProjectConfirm(threadConfirmTarget()!.id).path ? (
                    <Text class="text-xs text-muted-foreground">
                      {t("Path: %{path}", {
                        path: removeProjectConfirm(threadConfirmTarget()!.id).path,
                      })}
                    </Text>
                  ) : null}
                  <Text class="text-xs text-muted-foreground">
                    {removeProjectConfirm(threadConfirmTarget()!.id).count > 0
                      ? t(
                          "Those threads and any archived threads are deleted from T3 Code. Provider sessions are kept.",
                        )
                      : t(
                          "Any archived threads are deleted from T3 Code. Provider sessions are kept.",
                        )}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {t("This removes only the project entries, not the files on disk.")}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {t("This action cannot be undone.")}
                  </Text>
                </View>
              ) : null}
            </View>
            <View class="flex-row items-center gap-2 justify-end px-4 py-3 border-t border-border">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => threadConfirmTarget.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              {threadConfirmTarget()!.kind === "delete" ? (
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                  accessibilityLabel={t("Delete")}
                  onPress={() => {
                    const target = threadConfirmTarget();
                    threadConfirmTarget.set(null);
                    if (target) deleteThread(target.id);
                  }}
                >
                  <Text class="text-sm font-medium text-white">{t("Delete")}</Text>
                </Button>
              ) : threadConfirmTarget()!.kind === "remove-project" ? (
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                  accessibilityLabel={t("Remove project")}
                  onPress={() => {
                    const target = threadConfirmTarget();
                    threadConfirmTarget.set(null);
                    if (target) doRemoveProject(target.id);
                  }}
                >
                  <Text class="text-sm font-medium text-white">{t("Remove project")}</Text>
                </Button>
              ) : threadConfirmTarget()!.kind === "unpin" ? (
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={t("Unpin thread")}
                  onPress={() => {
                    const target = threadConfirmTarget();
                    threadConfirmTarget.set(null);
                    if (target) togglePinThread(target.id);
                  }}
                >
                  <Text class="text-sm text-primary-foreground">{t("Unpin thread")}</Text>
                </Button>
              ) : threadConfirmTarget()!.kind === "terminal-close" ? (
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                  accessibilityLabel={t("Close terminal")}
                  onPress={() => {
                    const target = threadConfirmTarget();
                    threadConfirmTarget.set(null);
                    target?.proceed?.();
                  }}
                >
                  <Text class="text-sm font-medium text-white">{t("Close terminal")}</Text>
                </Button>
              ) : (
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={t("Archive thread")}
                  onPress={() => {
                    const target = threadConfirmTarget();
                    threadConfirmTarget.set(null);
                    if (target) archiveThread(target.id);
                  }}
                >
                  <Text class="text-sm text-primary-foreground">{t("Archive thread")}</Text>
                </Button>
              )}
            </View>
          </View>
        </View>
      ) : null}
      {botDeleteTarget() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 58 }}
        >
          <View class="w-[440px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="px-4 py-3 gap-2 border-b border-border">
              <Text class="text-sm font-medium text-foreground">
                {t("Delete %{title}?", { title: bots().find((b) => b.slug === botDeleteTarget())?.title ?? "" })}
              </Text>
              <Text class="text-xs text-muted-foreground">
                {t("This removes the bot project and its threads from T3 Code. Optionally delete its markdown workspace folder from disk as well.")}
              </Text>
            </View>
            <View class="px-4 py-3">
              <View class="flex-row items-center gap-2">
                <Checkbox
                  checked={botDeleteFiles()}
                  onChange={(e) => botDeleteFiles.set(e.checked)}
                  accessibilityLabel={t("Also delete bot files on disk")}
                  class="flex-row items-center gap-2 shrink-0"
                  indicatorClass="size-4 rounded border border-border items-center justify-center checked:bg-primary opacity-100"
                  indicator={<Icon name="check" size={11} />}
                >
                  <Text class="text-sm text-foreground">{t("Also delete bot files on disk")}</Text>
                </Checkbox>
              </View>
            </View>
            <View class="flex-row items-center gap-2 justify-end px-4 py-3 border-t border-border">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => botDeleteTarget.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                accessibilityLabel={t("Delete bot")}
                onPress={() => {
                  const slug = botDeleteTarget();
                  botDeleteTarget.set(null);
                  if (slug) {
                    deleteBot(slug, botDeleteFiles());
                    flashSettingsToast(t("Bot removed"));
                  }
                }}
              >
                <Text class="text-sm font-medium text-white">{t("Delete bot")}</Text>
              </Button>
            </View>
          </View>
        </View>
      ) : null}
      {snoozeDialogThread() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[420px] max-w-[94%] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Icon name="history" size={15} />
              <Text class="flex-1 text-sm font-medium text-foreground">{t("Custom snooze")}</Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => snoozeDialogThread.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <View class="px-4 py-3 gap-3">
              <Text class="text-sm text-muted-foreground">{t("Minutes")}</Text>
              <Input
                value={snoozeDialogMinutes()}
                onChange={(e) => snoozeDialogMinutes.set(e.value)}
                onSubmit={() => applyCustomSnooze()}
                placeholder="60"
                accessibilityLabel={t("Minutes")}
                class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
              />
              {snoozeDialogError() ? (
                <Text class="text-xs text-red-600">{snoozeDialogError()}</Text>
              ) : null}
              <View class="flex-row items-center gap-2 justify-end">
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Cancel")}
                  onPress={() => snoozeDialogThread.set(null)}
                >
                  <Text class="text-sm text-foreground">{t("Cancel")}</Text>
                </Button>
                <Button
                  class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                  accessibilityLabel={t("Snooze")}
                  onPress={() => applyCustomSnooze()}
                >
                  <Text class="text-sm text-primary-foreground">{t("Snooze")}</Text>
                </Button>
              </View>
            </View>
          </View>
        </View>
      ) : null}
      {toast() ? (
                <View
                  style={{
                    position: "absolute",
                    top: 64,
                    alignSelf: "center",
                    zIndex: 40,
                  }}
                >
                  <View class="flex-row items-center gap-1 rounded-xl border border-border bg-popover shadow-lg px-2 py-1.5">
                    <Button
                      class="flex-row items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent"
                      accessibilityLabel={toast()!.title}
                      onPress={() => {
                        selectedId.set(toast()!.threadId);
                        toast.set(null);
                      }}
                    >
                      <Icon name="info" size={16} />
                      <View>
                        <Text class="text-sm font-medium text-foreground">
                          {toast()!.title}
                        </Text>
                        <Text class="text-xs text-muted-foreground">
                          {toast()!.body}
                        </Text>
                      </View>
                    </Button>
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Close panel")}
                      onPress={() => toast.set(null)}
                    >
                      <Icon name="x" size={13} />
                    </Button>
                  </View>
                </View>
              ) : null}
              {starPromptShown() ? (
                <View
                  style={{
                    position: "absolute",
                    top: 112,
                    alignSelf: "center",
                    zIndex: 40,
                  }}
                >
                  <View class="flex-row items-start gap-2.5 rounded-xl border border-border bg-popover shadow-lg px-3.5 py-3 w-[340px]">
                    <View class="pt-0.5 shrink-0">
                      <Icon name="star" size={16} color="#d97706" />
                    </View>
                    <View class="flex-1 gap-2">
                      <View>
                        <Text class="text-sm font-medium text-foreground">
                          {t("Enjoying T3 Code?")}
                        </Text>
                        <Text class="text-xs text-muted-foreground">
                          {t("Give us a star on GitHub to let us know!")}
                        </Text>
                      </View>
                      <View class="flex-row items-center justify-end gap-1.5">
                        <Button
                          class="h-7 px-2.5 rounded-md items-center justify-center hover:bg-accent"
                          accessibilityLabel={t("Dismiss")}
                          onPress={dismissStarPrompt}
                        >
                          <Text class="text-xs text-foreground">{t("Dismiss")}</Text>
                        </Button>
                        <Button
                          class="h-7 px-2.5 rounded-md bg-primary items-center justify-center"
                          accessibilityLabel={t("Star on GitHub")}
                          onPress={() => {
                            dismissStarPrompt();
                            void openExternalUrl("https://github.com/pingdotgg/t3code").catch(() => {});
                          }}
                        >
                          <Text class="text-xs font-medium text-primary-foreground">
                            {t("Star on GitHub")}
                          </Text>
                        </Button>
                      </View>
                    </View>
                  </View>
                </View>
              ) : null}
              {settingsOpen() ? (
                <View
                  class="bg-background/60"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backdropFilter: "blur(4px)",
                    maskImage: "linear-gradient(#000000, #000000)",
                  }}
                  onLayout={({ bounds }) => {
                    const { width, height } = bounds.size;
                    const cur = settingsViewport();
                    if (cur.width !== width || cur.height !== height) {
                      settingsViewport.set({ width, height });
                    }
                  }}
                >
                  <View
                    class="absolute inset-0"
                    accessibilityLabel={t("Close settings backdrop")}
                    onPress={() => settingsOpen.set(false)}
                  />
                  <View
                    class="flex-1 items-center justify-center"
                    style={{
                      paddingTop: settingsPad().top,
                      paddingLeft: settingsPad().pad,
                      paddingRight: settingsPad().pad,
                      paddingBottom: settingsPad().pad,
                    }}
                  >
                    <View class="w-full max-w-[1280px] max-h-[960px] flex-1 rounded-2xl border border-border shadow-2xl overflow-hidden bg-background">
<SettingsView
                    settings={appearance()}
                    onChange={(patch) => appearance.set({ ...appearance(), ...patch })}
                    onRestoreDefaults={() => updateGeneral({ ...DEFAULT_GENERAL_SETTINGS, navigationEntries: { ...DEFAULT_GENERAL_SETTINGS.navigationEntries } })}
                    onRestoreAppearanceDefaults={() => appearance.set(DEFAULT_APPEARANCE)}
                    providerProbes={providerProbes()}
                    onProviderProbesChange={(next) => {
                      providerProbes.set(next);
                      void saveProviderProbes(next);
                    }}
                    onRefreshCatalog={() => {
                      void fetchModelCatalog({
                        refresh: true,
                        instances: catalogInstances(),
                      })
                        .then(async (c) => {
                          catalogCache.set(c);
                          const merged = await withPiProvider(c);
                          const stdio = await withStdioProviders(
                            merged,
                            catalogInstances(),
                          );
                          catalogCache.set(withReplayProvider(stdio));
                        })
                        .catch(() => {});
                    }}
                    usageSources={scopedUsageSources()}
                    textGenerators={scopedTextGenerators()}
                    onTextGeneratorsChange={updateTextGenerators}
                    onUsageSourcesChange={updateUsageSources}
                    favorites={modelPrefs().favorites}
                    onToggleFavoriteModel={(key) => {
                      const favs = modelPrefs().favorites;
                      modelPrefs.set({
                        ...modelPrefs(),
                        favorites: favs.includes(key) ? favs.filter((f) => f !== key) : [...favs, key],
                      });
                    }}
                    onClose={() => settingsOpen.set(false)}
                    language={languageSetting()}
                    onLanguageChange={setLanguageSetting}
                    general={general()}
                    onGeneralChange={updateGeneral}
                    providers={scopedProviderInstances()}
                    onProvidersChange={updateProviders}
                    projects={settingsProjects()}
                    projectSettings={projectSettings()}
                    onProjectChange={updateProject}
                    worktree={scopedWorktree()}
                    onWorktreeChange={updateWorktree}
                    sourceControl={scopedSourceControl()}
                    onSourceControlChange={updateSourceControl}
                    catalog={catalogCache()}
                    onRunProjectAction={runProjectAction}
                    onRenameProject={renameProject}
                    onProjectOverrideChange={updateProjectOverride}
                    onRemoveProject={requestRemoveProject}
                    projectOverrides={projectOverrides()}
                    threadDefaults={scopedThreadDefaults()}
                    onThreadDefaultsChange={updateThreadDefaults}
                    threads={threads()}
                    onUnarchiveThread={unarchiveThread}
                    onDeleteThread={requestDeleteThread}
                    scheduledTasks={scheduledState().tasks}
                    scheduledRuns={scheduledState().runs}
                    onUpsertTask={upsertScheduledTask}
                    onSetTaskEnabled={setTaskEnabled}
                    onDeleteScheduledTask={deleteScheduledTask}
                    onRunTaskNow={(id) => runScheduledTask(id, true)}
                    onOpenThread={(id) => {
                      settingsOpen.set(false);
                      selectedId.set(id);
                    }}
                    labsSettings={scopedLabs()}
                    onLabsChange={updateLabs}
                    snapShotSettings={snapShotSettings()}
                    onSnapShotChange={updateSnapShot}
                    browserSettings={browserSettings()}
                    onBrowserSettingsChange={updateBrowserSettings}
                    onDeleteArchivedThreads={deleteArchivedThreads}
                    onOpenSection={(id) => {
                      settingsSection.set(id);
                      settingsOpen.set(true);
                    }}
                    onSectionChange={(id) => {
                      if (settingsSection() !== id) settingsSection.set(id);
                    }}
                    bots={bots()}
                    botMemoryTarget={botMemoryTarget()}
                    botEditTarget={botEditTarget()}
                    onCreateBot={createBot}
                    onUpdateBot={updateBot}
                    onDeleteBot={requestDeleteBot}
                    onSaveBotFiles={saveBotFiles}
                    onOpenBotHomeChat={(slug) => {
                      settingsOpen.set(false);
                      openBotHomeChat(slug);
                    }}
                    onConsolidateBot={(slug) => {
                      settingsOpen.set(false);
                      consolidateBot(slug);
                    }}
                    onOpenBotMemory={(slug) => {
                      void refreshBotFromDisk(slug);
                      botMemoryTarget.set(slug);
                    }}
                    onConsumeBotTargets={() => {
                      botMemoryTarget.set(null);
                      botEditTarget.set(null);
                    }}
                    secretProviders={scopedSecretProviders()}
                    onUpsertSecretProvider={upsertSecretProvider}
                    onDeleteSecretProvider={deleteSecretProvider}
                    deviceHosts={scopedDeviceHosts()}
                    onUpsertDeviceHost={upsertDeviceHost}
                    onDeleteDeviceHost={deleteDeviceHost}
                    envSettings={envSettings()}
                    onEnvSettingsChange={patchEnvRecord}
                    settingsScopeEnv={settingsScopeEnv()}
                    settingsScopeProject={settingsScopeProject()}
                    onSettingsScopeChange={(envId, projectId) => {
                      settingsScopeEnv.set(envId);
                      settingsScopeProject.set(projectId);
                    }}
                    settingsMixed={settingsMixedMap()}
                    peerLinks={peerLinks()}
                    onLinkEnvironment={linkEnvironment}
                    onUnlinkEnvironment={unlinkEnvironment}
                    environments={environments()}
                    onUpsertEnvironment={upsertEnvironment}
                    onDeleteEnvironment={deleteEnvironment}
                    onAddUserProject={addUserProject}
                    onProbeSshHost={(host) => probeSshDeviceHost(host)}
                    onProbeLocalSimulators={() => probeLocalSimulators()}
                    initialSection={settingsSection()}
                  />
                    </View>
                  </View>
                </View>
              ) : null}
      {quitHint() ? (
        <View
          class="items-center bg-transparent"
          style={{ position: "absolute", top: "22%", left: 0, right: 0, zIndex: 150 }}
        >
          <View class="rounded-full bg-foreground px-8 py-4 shadow-xl">
            <Text class="text-2xl font-bold text-background">
              {quitHint() === "hold"
                ? t("Hold %{shortcut} or press twice to quit", { shortcut: quitShortcutLabel() })
                : t("Press %{shortcut} again to quit", { shortcut: quitShortcutLabel() })}
            </Text>
          </View>
        </View>
      ) : null}
      {actionRun() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[720px] h-[460px] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {actionRun()!.name}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => actionRun.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <TerminalPane
              note=""
              toolbar={false}
              cwd={actionRun()!.cwd}
              sessionKey={"action:" + actionRun()!.id}
              initialInput={`${actionRun()!.command}\n`}
            />
          </View>
        </View>
      ) : null}
      </View>
    </Window>
  );
}

/** The quit shortcut as the platform shows it (original QuitHoldOverlay). */
function quitShortcutLabel(): string {
  return keymap.label("mod+q");
}

// One thin scrollbar matching the active appearance scheme (light/dark).
function applyScrollbarTheme(scheme: "light" | "dark"): void {
  const thumb =
    scheme === "dark"
      ? "rounded-full bg-white/35 hover:bg-white/45"
      : "rounded-full bg-neutral-400/70 hover:bg-neutral-500/80";
  Scrollbar.setTheme({
    mode: "always",
    minThumbLength: 32,
    vertical: {
      class: "absolute inset-y-0 right-0 w-3 p-[3px]",
      thumbClass: `w-full ${thumb}`,
    },
    horizontal: {
      class: "absolute inset-x-0 bottom-0 h-3 p-[3px]",
      thumbClass: `h-full ${thumb}`,
    },
  });
}

applyScrollbarTheme(colorScheme());

mount(App);
