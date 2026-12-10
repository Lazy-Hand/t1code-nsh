import { appInfo, colorScheme, effect, locale, mount, Notifications, signal, Sound, Text, View } from "nsh";
import { Button, ResizablePanel, ResizablePanelGroup } from "nsh/base";
import { Window } from "nsh/desktop";
import { homedir } from "os";
import {
  ensureOpenCode,
  fetchModelCatalog,
  loadCatalogCache,
  errorText,
  promptOpenCodeStreaming,
  applyServeConfig,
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
  replyPermission,
  setPermissionMode,
  stopGeneration,
  toolDisplayLabel,
  fetchSlashData,
  parseSlashCommand,
  type AttachmentInput,
  type SkillEntry,
  type SlashCommand,
  type PermissionRequest,
} from "./src/agent";
import { demoFiles, demoPatch, deriveThreadTitle, initialThreads, projects, type Message, type Thread } from "./src/data";
import { DetailsCard, RightColumn, type RightTab } from "./src/RightPanel";
import { Sidebar } from "./src/Sidebar";
import { Icon } from "./src/Icon";
import {
  applyPersistedSessions,
  currentPersisted,
  DEFAULT_GENERAL_SETTINGS,
  DEFAULT_MODEL_PREFS,
  loadGeneralSettings,
  saveGeneralSettings,
  loadProviderInstances,
  saveProviderInstances,
  DEFAULT_PROVIDER_INSTANCES,
  type ProviderInstance,
  loadModelPrefs,
  loadPersisted,
  saveModelPrefs,
  savePersisted,
  type GeneralSettings,
  type ModelPrefs,
  DEFAULT_SOURCE_CONTROL_SETTINGS,
  DEFAULT_WORKTREE_SETTINGS,
  defaultProjectDefaults,
  loadProjectSettings,
  loadSourceControlSettings,
  loadWorktreeSettings,
  saveProjectSettings,
  saveSourceControlSettings,
  saveWorktreeSettings,
  type ProjectAction,
  type ProjectDefaults,
  type ProjectSettingsMap,
  type SourceControlSettings,
  type WorktreeSettings,
} from "./src/persistence";
import { TerminalPane } from "./src/TerminalPane";
import { SettingsView } from "./src/SettingsView";
import {
  languageSetting,
  applyLanguageSetting,
  loadLanguageSetting,
  setLanguageSetting,
  t,
} from "./src/i18n";
import { ThreadView, type QueuedMessage } from "./src/ThreadView";
import {
  applyAppearance,
  CHAT_WIDTH_PX,
  DEFAULT_APPEARANCE,
  loadAppearance,
  resolveFonts,
  saveAppearance,
  HTML_PREVIEW_WIDTH_PX,
  type AppearanceSettings,
} from "./src/theme";
import { loadGitDiff, loadProjectFiles } from "./src/workspace";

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
  const updateGeneral = (patch: Partial<GeneralSettings>) => {
    general.set({ ...general(), ...patch });
    void saveGeneralSettings(general());
  };
  const providerInstances = signal<ProviderInstance[]>([
    ...DEFAULT_PROVIDER_INSTANCES,
  ]);
  const applyProviderServe = (list: ProviderInstance[]) => {
    const oc = list.find((i) => i.id === "opencode");
    applyServeConfig({
      enabled: oc?.enabled ?? true,
      binary: oc?.executable || null,
    });
  };
  const updateProviders = (list: ProviderInstance[]) => {
    providerInstances.set(list);
    void saveProviderInstances(list);
    applyProviderServe(list);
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
    const next = { ...worktreeSettings(), ...patch };
    worktreeSettings.set(next);
    void saveWorktreeSettings(next);
  };
  const sourceControlSettings = signal<SourceControlSettings>({
    ...DEFAULT_SOURCE_CONTROL_SETTINGS,
  });
  const updateSourceControl = (patch: Partial<SourceControlSettings>) => {
    const next = { ...sourceControlSettings(), ...patch };
    sourceControlSettings.set(next);
    void saveSourceControlSettings(next);
  };
  /** Project defaults for a thread (send-time fallback for model/mode). */
  const projectDefaultsFor = (threadId: string): ProjectDefaults | null => {
    const pid = threads().find((x) => x.id === threadId)?.projectId;
    return pid ? (projectSettings()[pid] ?? null) : null;
  };
  const actionRun = signal<{ name: string; command: string; cwd: string } | null>(null);
  const runProjectAction = (projectId: string, action: ProjectAction) => {
    if (!action.command.trim()) return;
    const cwd = projects.find((p) => p.id === projectId)?.path ?? "";
    settingsOpen.set(false);
    actionRun.set({
      name: action.name || action.command,
      command: action.command,
      cwd,
    });
  };  const toast = signal<{ threadId: string; title: string; body: string } | null>(null);
  let toastTimer: number | undefined;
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
  const surfaceTab = signal<RightTab | null>(null);
  // Two-column by default: the third column (right panel) starts
  // collapsed. The details card is a floating popover over the chat,
  // opened by its own header button (SquareMenu in the original) —
  // PanelRight toggles the third column, not the popover.
  const detailsOpen = signal(false);
  const columnOpen = signal(false);
  const settingsOpen = signal(false);
  const appearance = signal<AppearanceSettings>(DEFAULT_APPEARANCE);
  const modelPrefs = signal<ModelPrefs>(DEFAULT_MODEL_PREFS);
  const openDiff = () => {
    surfaceTab.set("diff");
    columnOpen.set(true);
    detailsOpen.set(false);
  };
  const agentNote = signal("");
  const files = signal<string[]>(demoFiles);
  const filesNote = signal("Demo file tree (loading real files…)");
  const diffText = signal(demoPatch);
  const diffNote = signal("Demo patch (loading git diff…)");

  // Milestone 4: load persisted threads once, then save on every change.
  // `persistenceReady` guards the race where the save effect would
  // otherwise overwrite stored state with the demo seed before load ends.
  let persistenceReady = false;
  let modelPrefsReady = false;
  void (async () => {
    appearance.set(await loadAppearance());
    const lang = await loadLanguageSetting();
    languageSetting.set(lang);
    applyLanguageSetting(lang);
    general.set(await loadGeneralSettings());
    const loadedProviders = await loadProviderInstances();
    providerInstances.set(loadedProviders);
    applyProviderServe(loadedProviders);
    try {
      Notifications.on("press", ({ id }) => {
        const tid = id.startsWith("thread-") ? id.slice("thread-".length) : null;
        if (tid && threads().some((x) => x.id === tid)) selectedId.set(tid);
      });
    } catch {}
    modelPrefs.set(await loadModelPrefs());
    modelPrefsReady = true;
    projectSettings.set(await loadProjectSettings());
    worktreeSettings.set(await loadWorktreeSettings());
    sourceControlSettings.set(await loadSourceControlSettings());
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
    }
    persistenceReady = true;
  })();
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
    if (appearanceReady) void saveAppearance(current);
  });
  effect(() => {
    const prefs = modelPrefs();
    if (modelPrefsReady) void saveModelPrefs(prefs);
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
    const project = projects.find((p) => p.id === thread.projectId);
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
    const rootDir = project.path.replace(/^~/, home);
    void (async () => {
      try {
        const [list, diff] = await Promise.all([
          loadProjectFiles(rootDir),
          loadGitDiff(rootDir),
        ]);
        if (token !== loadToken) return;
        files.set(list.length ? list : ["(empty directory)"]);
        filesNote.set(`${project.name} — ${rootDir}`);
        diffText.set(diff);
        diffNote.set(`git diff HEAD — ${project.name}`);
      } catch (e) {
        if (token !== loadToken) return;
        files.set(demoFiles);
        filesNote.set(`Demo file tree — real read failed (${errorText(e)})`);
        diffText.set(demoPatch);
        diffNote.set(`Demo patch — git diff failed (${errorText(e)})`);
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
              messages: [...t.messages, { id, role, text, label, ...extra }],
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
              messages: [
                ...t.messages,
                {
                  id,
                  role: "approval" as const,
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
    decision: "once" | "session" | "reject",
  ) => {
    let target: { sessionId: string; permissionId: string } | null = null;
    for (const thread of threads()) {
      for (const m of thread.messages) {
        if (m.id === messageId && m.role === "approval" && m.permissionId) {
          target = {
            sessionId: m.approvalSessionId ?? "",
            permissionId: m.permissionId,
          };
        }
      }
    }
    if (!target) return;
    const { sessionId, permissionId } = target;
    void (async () => {
      try {
        await replyPermission(
          sessionId,
          permissionId,
          decision === "reject" ? "reject" : "once",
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
    let stoppedFlag = false;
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
    const nowTime = () =>
      new Date().toLocaleTimeString(locale(), {
        hour: "numeric",
        minute: "2-digit",
      });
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
      if (assistantId) patchMessage(threadId, assistantId, { time: nowTime() });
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
    // First completed turn names an untitled thread (local
    // derivation; the original generates titles with the model).
    const autoTitle = () => {
      const cur = threads().find((x) => x.id === threadId);
      const derived = deriveThreadTitle(text);
      if (cur && cur.title === "Untitled thread" && derived !== "Untitled thread") {
        threads.set(
          threads().map((x) => (x.id === threadId ? { ...x, title: derived } : x)),
        );
      }
    };
    const landAssistant = (
      full: string,
      kind: "finished" | "failed" = "finished",
    ) => {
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
      patchMessage(threadId, assistantId, { time: nowTime() });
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
        : await ensureOpenCode();
      if (!availability.ok) {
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
      try {
        const reply = await promptOpenCodeStreaming(threadId, title, text, {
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
                { toolName: rawName, ...(tool.text ? { toolStatus: tool.text } : {}) },
              );
              if (tool.id) toolMessageByPart.set(tool.id, msgId);
            }
            closeSegment();
          },
        }, {
          model:
            modelPrefs().models[threadId] ??
            projectDefaultsFor(threadId)?.model ??
            null,
          permissionMode:
            modelPrefs().modes[threadId] ??
            projectDefaultsFor(threadId)?.permissionMode ??
            "supervised",
          workspace:
            projects.find((p) => p.id === selected().projectId)?.path ?? "",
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
        });
        finalizeReasoning();
        landAssistant(reply || "(empty response)");
        autoTitle();
      } catch (e) {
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
        if (!stoppedFlag) drainQueue(threadId);
      }
    })();
  };

  /** Dispatch a composer send: start a turn, steer the running one, or queue it. */
  const send = (text: string, flip = false) => {
    const threadId = selectedId();
    const atts = attachmentsByThread()[threadId] ?? [];
    const clearAtts = () => {
      if (atts.length) {
        attachmentsByThread.set({ ...attachmentsByThread(), [threadId]: [] });
      }
    };
    if (!activeStreams.has(threadId)) {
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
    // Steer: decline visible pending approvals to redirect the run.
    for (const m of pendingApprovals) {
      if (m.permissionId) {
        void replyPermission(m.approvalSessionId ?? "", m.permissionId, "reject").catch(
          () => {},
        );
      }
      patchMessage(threadId, m.id, { approvalState: "reject" });
    }
    clearAtts();
    const steerModel = modelPrefs().models[threadId] ?? null;
    const steerPid = steerModel?.providerID;
    if (
      steerPid === "claudeAgent" ||
      steerPid === "codex" ||
      isAcpProviderID(steerPid)
    ) {
      // Stdio transports run one turn at a time per session: hold the
      // follow-up as a queued chip until the running turn drains it.
      const item: QueuedMessage = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text,
        attachments: atts,
      };
      queuedByThread.set({
        ...queuedByThread(),
        [threadId]: [...(queuedByThread()[threadId] ?? []), item],
      });
      return;
    }
    if (steerPid === "replay" || steerPid === "pi" || !isServerV2()) {
      // Legacy concurrent-loop steer (replay provider / v1 transport).
      startTurn(threadId, text, atts);
      return;
    }
    // True steer (v2): the user row lands now and the running stream
    // loop stays open until the server sights the steer prompt. If the
    // steer POST fails, the row is replaced by a queued chip.
    const steerMsgId = appendToThread(threadId, "user", text, "running");
    const steerTitle =
      threads().find((x) => x.id === threadId)?.title ?? "";
    void steerOpenCode(threadId, steerTitle, text, { attachments: atts }).then(
      (ok) => {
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
          id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          text,
          attachments: atts,
        };
        queuedByThread.set({
          ...queuedByThread(),
          [threadId]: [...(queuedByThread()[threadId] ?? []), item],
        });
      },
    );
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

  const newThread = () => {
    const id = `t-new-${Date.now()}`;
    threads.set([
      ...threads(),
      {
        id,
        projectId: projects[1].id,
        title: "Untitled thread",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: "opencode (demo)",
        messages: [],
      },
    ]);
    selectedId.set(id);
  };

  return (
    <Window id="main" titleBar={{ style: "hidden" }}>
      <View class="flex-1 bg-background">
        <ResizablePanelGroup
          class="flex-1"
          handleClass="bg-border"
          handleAccessibilityLabel="Resize panel"
        >
          <ResizablePanel size={256} minSize={208} fixed class="border-r border-sidebar-border">
            <Sidebar
              projects={projects}
              threads={threads()}
              selectedId={selectedId()}
              agentNote={agentNote()}
              onSelect={selectedId.set}
              onNewThread={newThread}
              onOpenSettings={() => settingsOpen.set(true)}
              envMode={appearance().environmentIdentification}
              envIsDev={appInfo().development}
              envVersion={appInfo().version ?? undefined}
              groupingMode={general().sidebarProjectGroupingMode}
            />
          </ResizablePanel>
          <ResizablePanel minSize={320}>
            <View class="flex-1">
              <ThreadView
                thread={selected()}
                project={
                  projects.find((p) => p.id === selected().projectId) ?? projects[0]
                }
                onSend={send}
                onToggleDetails={() => detailsOpen.set(!detailsOpen())}
                onToggleRightPanel={() => columnOpen.set(!columnOpen())}
                onOpenDiff={openDiff}
                chatMaxWidth={CHAT_WIDTH_PX[appearance().chatWidth]}
                effortDisplay={appearance().effortDisplay}
                scheme={appearance().mode === "dark" ? "dark" : appearance().mode === "light" ? "light" : colorScheme()}
                effortLabel={(() => {
                  const g = effortGlyphFor(
                    catalogCache()?.providers
                      .find((p) => p.id === (modelPrefs().models[selected().id]?.providerID ?? ""))
                      ?.models.find(
                        (m) => m.id === modelPrefs().models[selected().id]?.modelID,
                      )?.efforts,
                    modelPrefs().models[selected().id]?.effort,
                  );
                  if (g && "label" in g) return g.label;
                  const lv = modelPrefs().models[selected().id]?.effort;
                  return lv ? effortLabel(lv) : null;
                })()}
                effortBars={(() => {
                  const g = effortGlyphFor(
                    catalogCache()?.providers
                      .find((p) => p.id === (modelPrefs().models[selected().id]?.providerID ?? ""))
                      ?.models.find(
                        (m) => m.id === modelPrefs().models[selected().id]?.modelID,
                      )?.efforts,
                    modelPrefs().models[selected().id]?.effort,
                  );
                  return g && "bars" in g ? g.bars : null;
                })()}
                renderMath={appearance().renderMath}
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
                  void stopGeneration(selectedId());
                }}
                modelLabel={
                  modelPrefs().models[selected().id]?.label ?? selected().model
                }
                modelSelection={modelPrefs().models[selected().id] ?? null}
                favorites={modelPrefs().favorites}
                permissionMode={
                  modelPrefs().modes[selected().id] ?? "supervised"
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
                onPermissionMode={(mode) => {
                  const threadId = selectedId();
                  modelPrefs.set({
                    ...modelPrefs(),
                    modes: { ...modelPrefs().modes, [threadId]: mode },
                  });
                  void setPermissionMode(threadId, mode).catch((e) =>
                    agentNote.set(
                      `Permission mode failed: ${errorText(e)}`,
                    ),
                  );
                }}
              />
              {detailsOpen() ? (
                <View
                  style={{ position: "absolute", top: 60, right: 12, width: 320 }}
                >
                  <DetailsCard
                    project={
                      projects.find((p) => p.id === selected().projectId) ??
                      projects[0]
                    }
                    branch={selected().branch}
                    prs={selected().prs ?? []}
                    diffText={diffText()}
                    onOpenDiff={openDiff}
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
            <RightColumn
              tab={surfaceTab()}
              onSelectTab={surfaceTab.set}
              files={files()}
              filesNote={filesNote()}
              diffText={diffText()}
              diffNote={diffNote()}
              codeFontFamily={resolveFonts(appearance()).code}
              codeFontSize={resolveFonts(appearance()).codeSize}
              wordWrap={appearance().wordWrap}
              terminalFontFamily={resolveFonts(appearance()).terminal}
              terminalFontSize={resolveFonts(appearance()).terminalSize}
              htmlPreviewMaxWidth={HTML_PREVIEW_WIDTH_PX[appearance().htmlPreviewWidth]}
              diffColorScheme={appearance().diffColorScheme}
              diffLayout={general().diffLayout === "split" ? "split" : "unified"}
              diffIgnoreWhitespace={general().diffIgnoreWhitespace}
              diffExpandAll={!general().diffFilesCollapsed}
              cwd={selected().projectId ? (projects.find((p) => p.id === selected().projectId)?.path ?? "") : ""}
              onClose={() => columnOpen.set(false)}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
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
              {settingsOpen() ? (
                <View
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                  }}
                >
                  <Button
                    class="absolute inset-0 bg-black/30"
                    accessibilityLabel={t("Close settings backdrop")}
                    onPress={() => settingsOpen.set(false)}
                  />
                  <View class="flex-1 items-center justify-center p-6">
                    <View class="w-full max-w-[1152px] flex-1 rounded-2xl border border-border shadow-2xl overflow-hidden bg-background">
<SettingsView
                    settings={appearance()}
                    onChange={(patch) => appearance.set({ ...appearance(), ...patch })}
                    onRestoreDefaults={() => appearance.set(DEFAULT_APPEARANCE)}
                    onClose={() => settingsOpen.set(false)}
                    language={languageSetting()}
                    onLanguageChange={setLanguageSetting}
                    general={general()}
                    onGeneralChange={updateGeneral}
                    providers={providerInstances()}
                    onProvidersChange={updateProviders}
                    projects={projects}
                    projectSettings={projectSettings()}
                    onProjectChange={updateProject}
                    worktree={worktreeSettings()}
                    onWorktreeChange={updateWorktree}
                    sourceControl={sourceControlSettings()}
                    onSourceControlChange={updateSourceControl}
                    catalog={catalogCache()}
                    onRunProjectAction={runProjectAction}
                  />
                    </View>
                  </View>
                </View>
              ) : null}
      {actionRun() ? (
        <View
          class="items-center justify-center bg-black/40"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 }}
        >
          <View class="w-[720px] h-[460px] bg-background border border-border rounded-xl overflow-hidden">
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
              initialInput={`${actionRun()!.command}\n`}
            />
          </View>
        </View>
      ) : null}
      </View>
    </Window>
  );
}

mount(App);