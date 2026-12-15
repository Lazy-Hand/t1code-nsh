import {
  Clipboard,
  colorScheme,
  effect,
  Image,
  keymap,
  List,
  Picker,
  Scroll,
  signal,
  Storage,
  Text,
  View,
  token,
  locale,
  windowSize,
} from "nsh";
import { Button, DiffView, Input, Menu, MenuItem, Popover, TextView } from "nsh/base";
import { projectMonogramStyle, SCRATCH_PROJECT_ID, threadPendingApproval, type Message, type Project, type Thread } from "./data";
import { brandIconName, Icon } from "./Icon";
import { ModelPicker } from "./ModelPicker";
import {
  drawerTerminalSessionKey,
  killTerminalSession,
  TerminalPane,
} from "./TerminalPane";
import { terminalTabLabel } from "./terminalTitle";
import {
  isTextAttachment,
  isSupportedImageMime,
  chatAttachmentLimitError,
  MAX_CHAT_ATTACHMENTS,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_FILE_BYTES,
  MAX_PROMPT_CHARS,
  thoughtPreviewLine,
  type AttachmentInput,
  type SkillEntry,
  type SlashCommand,
  type ModelSelection,
  type PermissionMode,
} from "./agent";
import { speakText, stopSpeaking } from "./agent";
import { PERMISSION_MODE_LABELS, PERMISSION_MODE_META } from "./agent";
import { branchNameProblem, filterBranches, type BranchInfo } from "./branchPicker";
import { formatDateTimeTimestamp, formatDayAwareTimestamp, formatDuration, t } from "./i18n";
import { diffStats, searchProjectFiles } from "./workspace";
import { searchSlashRankItems, type SlashRankItem } from "./slashSearch";
import { listPullRequestsPage, type PullRequestListItem } from "./agent";
import type { EffortDisplay } from "./theme";
import { PROJECT_ACTION_ICON_NAMES, type EnvironmentRecord, type ProjectAction, type ProviderInstance, type ScreenReaderAnnouncements, type SendShortcut, type ToolCallVisibility, type TimestampFormat, type VoiceShortcutMode } from "./persistence";
import { Speech, type SpeechSession } from "nsh-extra";

function IconButton(props: {
  icon: string;
  label: string;
  color?: string;
  onPress?: () => void;
  onPressDown?: () => void;
  onPressUp?: () => void;
}) {
  return (
    <Button
      class="size-8 items-center justify-center rounded-md hover:bg-accent"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      onPressDown={props.onPressDown}
      onPressUp={props.onPressUp}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Button>
  );
}

function ChangedFilesCard(props: {
  changed: NonNullable<Thread["changedFiles"]>;
  onOpenDiff: () => void;
}) {
  return (
    <View class="w-full border border-border bg-card rounded-xl px-4 py-3 gap-2">
      <View class="flex-row items-center gap-2">
        <Text class="text-sm font-medium text-foreground">
          {t("%{count} changed files", { count: props.changed.count })}
        </Text>
        <Text class="text-xs font-medium" style={{ color: "#16a34a" }}>
          +{props.changed.additions}
        </Text>
        <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
          -{props.changed.deletions}
        </Text>
        <View class="flex-1" />
        <Button
          class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
          accessibilityLabel={t("Open diff")}
          onPress={props.onOpenDiff}
        >
          <Icon name="file-diff" size={14} />
          <Text class="text-xs text-foreground">{t("Open diff")}</Text>
        </Button>
      </View>
      <View class="flex-row items-center gap-1.5">
        <Icon name="chevron-right" size={14} />
        <Icon name="folder" size={14} />
        <Text class="flex-1 text-sm text-foreground">{props.changed.dir}</Text>
        <Text class="text-xs" style={{ color: "#16a34a" }}>
          +{props.changed.additions}
        </Text>
        <Text class="text-xs" style={{ color: "#dc2626" }}>
          -{props.changed.deletions}
        </Text>
      </View>
    </View>
  );
}


/** Activity icon for a tool/permission name (original APPROVAL_PRESENTATION /
 * TimelineToolActivityIcon mapping: terminal, square-pen, eye, search, wrench). */
function workIconForName(name: string | undefined): string {
  switch ((name ?? "").toLowerCase()) {
    case "bash":
    case "shell":
    case "execute":
      return "terminal";
    case "read":
      return "eye";
    case "edit":
    case "write":
      return "square-pen";
    case "grep":
    case "search":
    case "glob":
      return "search";
    default:
      return "wrench";
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Turn duration header (original WorkingTimelineRow while running;
 * MessagesTimelineLogic fold label when done: "Worked for …" /
 * "You stopped after …"). Not collapsible yet.
 */
function turnHeader(
  startedAt: number,
  durationMs: number | undefined,
  stopped: boolean | undefined,
  nowMs: number,
) {
  if (durationMs == null) {
    return (
      <View class="border-b border-border/60 pb-2 pt-1">
        <View class="flex h-6 items-baseline gap-2 px-1">
          <Text class="text-sm leading-relaxed text-muted-foreground tabular-nums">
            {t("Working for %{duration}", {
              duration: formatDuration(Math.max(0, nowMs - startedAt)),
            })}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View class="flex-row items-center gap-1 px-1 pb-2">
      <Text class="text-sm text-muted-foreground">
        {stopped
          ? t("You stopped after %{duration}", {
              duration: formatDuration(durationMs),
            })
          : t("Worked for %{duration}", {
              duration: formatDuration(durationMs),
            })}
      </Text>
      <Icon name="chevron-right" size={14} />
    </View>
  );
}

/** One run of consecutive tool rows worth a group toggle (original
 * MessagesTimeline.logic work-toggle rows: a single entry stays a
 * plain row; 2+ entries fold under a summary header). */
export interface ToolRun {
  firstId: string;
  children: Message[];
}

/** The consecutive tool run containing `index`, or null for single
 * tools and non-tool rows. */
/**
 * Tool-call visibility (original MessagesTimeline.logic + work-log
 * presentation): every NSH tool row is a hideable tool call; failed
 * tools always show, approvals/questions are separate roles and stay.
 * Zen additionally hides reasoning (final answers only).
 */
export function messageVisibleByToolVisibility(m: Message, mode: ToolCallVisibility): boolean {
  if (mode === "showAll") return true;
  if (mode === "zen") return m.role !== "tool" && m.role !== "reasoning";
  if (m.role !== "tool") return true;
  if (mode === "hideAll") return false;
  return m.toolStatus !== "completed";
}

/** Port of terminalNumber (packages/shared terminalLabels.ts). */
export function terminalNumber(terminalId: string): string | undefined {
  return /^term(?:inal)?-(\d+)(?:-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})?$/i.exec(
    terminalId,
  )?.[1];
}

export function getTerminalLabel(terminalId: string): string {
  const numericSuffix = terminalNumber(terminalId);
  return numericSuffix ? t("Terminal %{number}", { number: numericSuffix }) : terminalId;
}

/** Port of nextTerminalId (terminalLabels.ts) without the UUID suffix. */
export function nextTerminalId(existingTerminalIds: readonly string[]): string {
  const usedNumbers = new Set(existingTerminalIds.map(terminalNumber));
  let nextIndex = 1;
  while (usedNumbers.has(String(nextIndex))) {
    nextIndex += 1;
  }
  return "term-" + nextIndex;
}

export interface TerminalPaneStateRecord {
  ids: string[];
  active: string;
  orientation: "row" | "column";
  /** Split fractions along the axis (equal when absent). */
  sizes?: number[];
}

export interface TerminalGroupsRecord {
  groups: TerminalPaneStateRecord[];
  activeGroup: number;
}

/** Pure: persisted per-thread drawer pane state (NSH storage). */
export function parseTerminalPanes(raw: string | null): Record<string, TerminalPaneStateRecord> {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, TerminalPaneStateRecord> = {};
    for (const [tid, v] of Object.entries(data)) {
      const rec = v as Record<string, unknown> | null;
      if (!rec || typeof rec !== "object" || !Array.isArray(rec.ids)) continue;
      const ids = rec.ids.filter((x): x is string => typeof x === "string" && x.length > 0);
      if (!ids.length) continue;
      out[tid] = {
        ids,
        active: typeof rec.active === "string" && ids.includes(rec.active) ? rec.active : ids[0],
        orientation: rec.orientation === "column" ? "column" : "row",
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** Pure: persisted per-thread terminal groups. A flat pane record from
 * earlier versions migrates to a single group (original drawer groups). */
export function parseTerminalGroups(raw: string | null): Record<string, TerminalGroupsRecord> {
  const out: Record<string, TerminalGroupsRecord> = {};
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (data && typeof data === "object" && !Array.isArray(data)) {
      for (const [tid, value] of Object.entries(data)) {
        const rec = value as Record<string, unknown> | null;
        if (!rec || typeof rec !== "object" || !Array.isArray(rec.groups)) continue;
        const groups: TerminalPaneStateRecord[] = [];
        for (const rawGroup of rec.groups) {
          const group = rawGroup as Record<string, unknown> | null;
          if (!group || !Array.isArray(group.ids)) continue;
          const ids = group.ids.filter(
            (x): x is string => typeof x === "string" && x.length > 0,
          );
          if (!ids.length) continue;
          const sizes = Array.isArray(group.sizes)
            ? group.sizes.filter((n): n is number => typeof n === "number" && n > 0)
            : undefined;
          groups.push({
            ids,
            active:
              typeof group.active === "string" && ids.includes(group.active)
                ? group.active
                : ids[0]!,
            orientation: group.orientation === "column" ? "column" : "row",
            ...(sizes && sizes.length === ids.length ? { sizes } : {}),
          });
        }
        if (!groups.length) continue;
        const activeGroup =
          typeof rec.activeGroup === "number"
            ? Math.min(groups.length - 1, Math.max(0, Math.floor(rec.activeGroup)))
            : 0;
        out[tid] = { groups, activeGroup };
      }
    }
  } catch {
    return {};
  }
  for (const [tid, pane] of Object.entries(parseTerminalPanes(raw))) {
    if (!out[tid]) out[tid] = { groups: [pane], activeGroup: 0 };
  }
  return out;
}

export function toolRunAt(messages: Message[], index: number): ToolRun | null {
  if (messages[index]?.role !== "tool") return null;
  let start = index;
  while (start > 0 && messages[start - 1].role === "tool") start--;
  let end = index;
  while (end + 1 < messages.length && messages[end + 1].role === "tool") end++;
  if (end - start + 1 < 2) return null;
  return { firstId: messages[start].id, children: messages.slice(start, end + 1) };
}

export type ToolRunAction = "command" | "read" | "edit" | "code-search" | "other";

/** Action category for a tool row (original toolGroupAction subset:
 * command / read / edit / code-search / other). */
export function toolRunActionFor(child: Message): ToolRunAction {
  const name = (child.toolName ?? child.label ?? "").toLowerCase();
  if (["bash", "shell", "execute", "command", "run"].includes(name)) return "command";
  if (name === "read") return "read";
  if (name === "edit" || name === "write") return "edit";
  if (["grep", "glob", "search", "code-search", "web_search", "webfetch"].includes(name)) {
    return "code-search";
  }
  return "other";
}

/** Summary segments for a run (original summarizeToolGroup: at most
 * two action segments by first appearance; the rest is "other"). */
export function toolRunSummaryParts(children: Message[]): {
  segments: { action: ToolRunAction; count: number }[];
  remaining: number;
} {
  const order: ToolRunAction[] = [];
  const counts = new Map<ToolRunAction, number>();
  for (const child of children) {
    const action = toolRunActionFor(child);
    if (!counts.has(action)) order.push(action);
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  const segments = order
    .slice(0, 2)
    .map((action) => ({ action, count: counts.get(action)! }));
  const remaining = children.length - segments.reduce((n, s) => n + s.count, 0);
  return { segments, remaining };
}

/** A follow-up held while a turn runs (queue mode). */
export interface QueuedMessage {
  id: string;
  text: string;
  attachments: AttachmentInput[];
}

export function ThreadView(props: {
  thread: Thread;
  project: Project;
  onSend: (text: string, flip?: boolean) => void;
  /** thread.steerQueuedMessage: returns true when the chord was consumed. */
  onSteerQueued?: (repeat: boolean) => boolean;
  /** Built-in /side and /btw slash commands (absent = unavailable). */
  onSideChat?: (text: string) => void;
  /** Built-in /clear slash command (absent = unavailable). */
  onClearSession?: () => void;
  /** SnapShot: capture the screen into the composer (original SnapShot). */
  snapShotEnabled?: boolean;
  onTakeSnapshot?: () => void;
  /** Dictation language (BCP 47; empty = the system default). */
  speechLanguage?: string;
  /** Read aloud: system voice name ("" = the default) and offered speed. */
  readAloudVoice?: string;
  readAloudSpeed?: number;
  readAloudSkipCodeBlocks?: boolean;
  onToggleDetails: () => void;
  /** SquareMenu pressed state: the details card for this thread is shown. */
  threadPanelOpen?: boolean;
  /** Reports find-in-thread open state so the details card can inset below it. */
  onFindOpenChange?: (open: boolean) => void;
  /** Controlled find-open state (sidebar row menu); synced on prop transitions. */
  findOpen?: boolean;
  /** Sidebar is collapsed: the header keeps the expand button (original
   * workspace top bar) and clears the system window controls. */
  sidebarCollapsed?: boolean;
  onExpandSidebar?: () => void;
  timestampFormat?: TimestampFormat;
  /** Ask before closing a drawer terminal pane stops its shell. */
  confirmTerminalClose?: boolean;
  onTerminalCloseRequest?: (proceed: () => void) => void;
  workspacePath?: string;
  terminalOpen?: boolean;
  /** The thread has terminal panes open (the sidebar's terminals glyph). */
  onTerminalPanes?: (threadId: string, paneCount: number) => void;
  lastUsage?: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
  onToggleTerminal?: () => void;
  projectActions?: ProjectAction[];
  onRunProjectAction?: (action: ProjectAction) => void;
  onOpenProjectActions?: () => void;
  onEnvModeChange?: (mode: "local" | "worktree") => void;
  onToggleRightPanel: () => void;
  onOpenDiff: () => void;
  chatMaxWidth?: number;
  effortDisplay: EffortDisplay;
  scheme?: "light" | "dark";
  effortLabel?: string | null;
  effortBars?: { count: number; filled: number } | null;
  renderMath: boolean;
  toolCallVisibility?: ToolCallVisibility;
  screenReaderAnnouncements?: ScreenReaderAnnouncements;
  composerContext: boolean;
  diffText: string;
  promptFontFamily: string;
  promptFontSize: number;
  codeFontFamily: string;
  codeFontSize: number;
  wordWrap: boolean;
  terminalFontFamily: string;
  terminalFontSize: number;
  onApprovalReply: (
    messageId: string,
    decision: "once" | "session" | "reject" | "cancel",
  ) => void;
  onToggleExpand: (messageId: string) => void;
  draft: string;
  queued: QueuedMessage[];
  onDequeue: (id: string) => void;
  onEditQueued: (item: QueuedMessage) => void;
  onDraftChange: (value: string) => void;
  onFork: (messageId: string) => void;
  /** Open a markdown link (http(s) to the browser panel, relative paths to Files). */
  onOpenLink?: (url: string) => void;
  /** Hero "or start without a project" (original DraftHeroHeadline): turn the
   * empty draft into a no-project (scratch) draft. */
  onStartWithoutProject?: () => void;
  /** Revert to just before this user message and restore its text as the draft. */
  onEditFromHere?: (messageId: string) => void;
  onUndo: (messageId: string) => void;
  attachments: AttachmentInput[];
  onAttachmentsChange: (list: AttachmentInput[]) => void;
  files: string[];
  /** Bots offered in the @ menu (original bot context records). */
  bots?: { slug: string; title: string }[];
  slashCommands: SlashCommand[];
  sendShortcut: SendShortcut;
  showSkillsInSlashMenu: boolean;
  voiceShortcutMode: VoiceShortcutMode;
  skills: SkillEntry[];
  onStop: () => void;
  modelLabel: string;
  modelSelection: ModelSelection | null;
  favorites: string[];
  permissionMode: PermissionMode;
  onSelectModel: (sel: ModelSelection) => void;
  onToggleFavorite: (key: string) => void;
  onPermissionMode: (mode: PermissionMode) => void;
  /** Branch picker (original BranchToolbarBranchSelector): local branches of
   * this checkout, loaded when the strip's branch menu opens. */
  branches?: BranchInfo[];
  branchesLoading?: boolean;
  branchesError?: string | null;
  onLoadBranches?: () => void;
  onSelectBranch?: (name: string, create?: boolean) => void;
  /** Previous-worktree seed for drafts (original BranchToolbarEnvModeSelector). */
  previousWorktreeLabel?: string | null;
  onUsePreviousWorktree?: () => void;
  providerInstances?: ProviderInstance[];
  /** SSH environment of the thread's project; undefined = local. */
  env?: EnvironmentRecord;
}) {
  // Stop phases (original ComposerPrimaryActions useStopPhase): pending
  // disables Stop for up to 10s (then timedOut re-enables it), landed
  // guards the Send button for 500ms after the turn actually ends.
  type StopPhase = "pending" | "timedOut" | "landed" | null;
  const stopPhase = signal<StopPhase>(null);
  const branchQuery = signal("");
  // Composer context strip (original BranchToolbar): workspace selector at
  // the start; branch selector and permissions at the end.
  const stripIsScratch = () => props.project.id === SCRATCH_PROJECT_ID;
  const workspaceIcon = () =>
    (props.thread.envMode ?? "local") === "worktree"
      ? "folder-git-2"
      : props.workspacePath
        ? "folder-git"
        : "folder";
  const workspaceLabel = () =>
    (props.thread.envMode ?? "local") === "worktree"
      ? t("New worktree")
      : props.workspacePath
        ? t("Current worktree")
        : t("Current checkout");
  const workspaceLocked = () =>
    props.thread.messages.length > 0 && Boolean(props.workspacePath);
  const lockedWorkspaceLabel = () =>
    (props.workspacePath ?? "").split("/").filter(Boolean).pop() ?? t("Local checkout");
  const stripBranchLabel = () => {
    const th = props.thread;
    if (th.draft && (th.envMode ?? "local") === "worktree") return th.branch;
    return props.branches?.find((b) => b.current)?.name || th.branch;
  };
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  const armStopTimer = (phase: StopPhase) => {
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (phase === "pending") {
      stopTimer = setTimeout(() => {
        if (stopPhase() === "pending") stopPhase.set("timedOut");
      }, 10000);
    } else if (phase === "landed") {
      stopTimer = setTimeout(() => stopPhase.set(null), 500);
    }
  };
  const nowTick = signal(Date.now());
  setInterval(() => nowTick.set(Date.now()), 250);
  effect(() => {
    const running = props.thread.status === "running";
    const phase = stopPhase();
    if ((phase === "pending" || phase === "timedOut") && !running) {
      stopPhase.set("landed");
      armStopTimer("landed");
    } else if (phase === "landed" && running) {
      stopPhase.set(null);
      armStopTimer(null);
    }
  });
  const localTerminalOpen = signal(false);
  const terminalOpen = () => props.terminalOpen ?? localTerminalOpen();
  const toggleTerminal = () => {
    if (props.onToggleTerminal) props.onToggleTerminal();
    else localTerminalOpen.set(!localTerminalOpen());
  };
  // Multi-terminal panes per thread (original groups, max 4):
  // one shell per pane, all mounted while the drawer is open.
  type PaneState = {
    ids: string[];
    active: string;
    orientation: "row" | "column";
    /** Fractions of the split along its axis (equal when absent). */
    sizes?: number[];
  };
  const terminalGroupsByThread = signal<Record<string, TerminalGroupsRecord>>({});
  // A split before the persisted state finishes loading must not be overwritten.
  let terminalStateEdited = false;
  /** Foreground process name per pane (broker title lines). */
  const terminalTitleByPane = signal<Record<string, string>>({});
  const groupsOf = (tid: string): TerminalGroupsRecord =>
    terminalGroupsByThread()[tid] ?? {
      groups: [{ ids: ["term-1"], active: "term-1", orientation: "row" }],
      activeGroup: 0,
    };
  const activeGroupIndex = (tid: string): number => {
    const state = groupsOf(tid);
    return Math.min(state.groups.length - 1, Math.max(0, state.activeGroup));
  };
  const paneStateOf = (tid: string): PaneState => {
    const state = groupsOf(tid);
    return (
      state.groups[activeGroupIndex(tid)] ?? {
        ids: ["term-1"],
        active: "term-1",
        orientation: "row",
      }
    );
  };
  const allPaneIds = (tid: string): string[] =>
    groupsOf(tid).groups.flatMap((group) => group.ids);
  const newPaneId = (tid: string) => nextTerminalId(allPaneIds(tid));
  const persistTerminalGroups = (next: Record<string, TerminalGroupsRecord>) => {
    terminalStateEdited = true;
    terminalGroupsByThread.set(next);
    void Storage.setItem("t1code-nsh.terminal-panes.v1", JSON.stringify(next)).catch(() => {});
  };
  const setGroupsOf = (tid: string, state: TerminalGroupsRecord) =>
    persistTerminalGroups({ ...terminalGroupsByThread(), [tid]: state });
  const setPaneState = (tid: string, pane: PaneState) => {
    const state = groupsOf(tid);
    const index = activeGroupIndex(tid);
    setGroupsOf(tid, {
      ...state,
      groups: state.groups.map((group, at) => (at === index ? pane : group)),
    });
  };
  const activateGroup = (tid: string, index: number) => {
    const state = groupsOf(tid);
    const next = Math.min(state.groups.length - 1, Math.max(0, index));
    if (next === activeGroupIndex(tid)) return;
    setGroupsOf(tid, { ...state, activeGroup: next });
  };
  /** A new group starts with one fresh terminal (max 4 groups). */
  const addGroup = () => {
    const tid = props.thread.id;
    const state = groupsOf(tid);
    if (state.groups.length >= 4) return;
    const id = newPaneId(tid);
    const groups = [
      ...state.groups,
      { ids: [id], active: id, orientation: "row" as const },
    ];
    setGroupsOf(tid, { groups, activeGroup: groups.length - 1 });
  };
  const closeGroup = (index: number) => {
    const tid = props.thread.id;
    const state = groupsOf(tid);
    if (state.groups.length <= 1) return;
    const group = state.groups[index];
    if (!group) return;
    const proceed = () => {
      for (const paneId of group.ids) {
        void killTerminalSession(drawerTerminalSessionKey(tid, paneId));
      }
      const groups = state.groups.filter((_, at) => at !== index);
      const activeGroup = Math.min(groups.length - 1, Math.max(0, index - 1));
      setGroupsOf(tid, { groups, activeGroup });
    };
    if (props.confirmTerminalClose && props.onTerminalCloseRequest) {
      props.onTerminalCloseRequest(proceed);
    } else {
      proceed();
    }
  };
  /** Pane fractions, equal when the state has none (original split sizing). */
  const paneSizesOf = (tid: string): number[] => {
    const state = paneStateOf(tid);
    const count = state.ids.length;
    const stored = state.sizes;
    return Array.from({ length: count }, (_, index) =>
      stored && stored[index] !== undefined && stored[index]! > 0
        ? stored[index]!
        : 1 / count,
    );
  };
  let paneDrag: { start: number; sizes: number[]; extent: number } | null = null;
  const paneExtent = signal(0);
  /** The terminal drawer holds the keyboard focus (original terminalFocus). */
  const terminalFocus = signal(false);
  let terminalBindDisposers: Array<() => void> = [];
  const cyclePaneBy = (delta: number) => {
    const tid = props.thread.id;
    const state = paneStateOf(tid);
    if (state.ids.length < 2) return;
    const index = state.ids.indexOf(state.active);
    const next = state.ids[(index + delta + state.ids.length) % state.ids.length];
    if (next && next !== state.active) setPaneState(tid, { ...state, active: next });
  };
  effect(() => {
    const active = terminalOpen() && terminalFocus();
    for (const dispose of terminalBindDisposers) dispose();
    terminalBindDisposers = [];
    if (!active) return;
    const tid = props.thread.id;
    terminalBindDisposers.push(
      keymap.bind("mod+d", () => addPane("row")),
      keymap.bind("mod+shift+d", () => addPane("column")),
      keymap.bind("mod+n", () => addPane(paneStateOf(tid).orientation)),
      keymap.bind("mod+w", () => closeActivePane()),
      keymap.bind("mod+shift+[", () => cyclePaneBy(-1)),
      keymap.bind("mod+shift+]", () => cyclePaneBy(1)),
    );
  });
  // A thread that opened its drawer has live broker sessions (they persist
  // across pane unmounts and restarts), which the sidebar row shows.
  effect(() => {
    if (!terminalOpen()) return;
    props.onTerminalPanes?.(props.thread.id, allPaneIds(props.thread.id).length);
  });
  const addPane = (orientation: "row" | "column") => {
    const tid = props.thread.id;
    const cur = paneStateOf(tid);
    if (cur.ids.length >= 4) return;
    const id = newPaneId(tid);
    setPaneState(tid, { ids: [...cur.ids, id], active: id, orientation });
  };
  const closePane = (paneId: string) => {
    const proceed = () => {
      const tid = props.thread.id;
      const cur = paneStateOf(tid);
      void killTerminalSession(drawerTerminalSessionKey(tid, paneId));
      if (cur.ids.length <= 1) {
        // Closing a group's only terminal removes the group (the source
        // derives groups from their terminals); the last group keeps one.
        const state = groupsOf(tid);
        if (state.groups.length > 1) {
          const index = activeGroupIndex(tid);
          const groups = state.groups.filter((_group, at) => at !== index);
          const activeGroup = Math.min(groups.length - 1, Math.max(0, index - 1));
          setGroupsOf(tid, { groups, activeGroup });
          return;
        }
        const id = nextTerminalId(allPaneIds(tid));
        setPaneState(tid, { ...cur, ids: [id], active: id });
        return;
      }
      const ids = cur.ids.filter((x) => x !== paneId);
      const active = cur.active === paneId ? ids[ids.length - 1] : cur.active;
      setPaneState(tid, { ...cur, ids, active });
    };
    if (props.confirmTerminalClose && props.onTerminalCloseRequest) {
      props.onTerminalCloseRequest(proceed);
    } else {
      proceed();
    }
  };
  const closeActivePane = () => closePane(paneStateOf(props.thread.id).active);
  /** The source's drawer lists all groups in a right sidebar when there is
   * more than one terminal (ThreadTerminalDrawer hasTerminalSidebar). */
  const hasTerminalSidebar = () => allPaneIds(props.thread.id).length > 1;
  const showGroupHeaders = () => {
    const state = groupsOf(props.thread.id);
    return state.groups.length > 1 || state.groups.some((group) => group.ids.length > 1);
  };
  const terminalGroupLabel = (index: number) => {
    const group = groupsOf(props.thread.id).groups[index];
    if (!group || group.ids.length <= 1) return t("Single");
    return group.orientation === "column" ? t("Stacked") : t("Side by side");
  };
  const activatePaneInGroup = (groupIndex: number, paneId: string) => {
    const tid = props.thread.id;
    const state = groupsOf(tid);
    const group = state.groups[groupIndex];
    if (!group) return;
    setGroupsOf(tid, {
      ...state,
      groups: state.groups.map((candidate, at) =>
        at === groupIndex ? { ...candidate, active: paneId } : candidate,
      ),
      activeGroup: groupIndex,
    });
  };
  // Drawer height: original default 280, min 180, max 75% of the
  // window (further capped so header+composer keep room).
  const drawerHeight = signal(280);
  let dragState: { startY: number; startH: number } | null = null;
  const clampDrawer = (h: number) => {
    const vh = windowSize().height;
    const max = Math.max(180, Math.min(Math.floor(vh * 0.75), vh - 200));
    return Math.min(Math.max(Math.round(h), 180), max);
  };
  effect(() => {
    void (async () => {
      try {
        const raw = await Storage.getItem("t1code-nsh.terminalHeight.v1");
        const n = raw ? parseInt(raw, 10) : NaN;
        if (Number.isFinite(n)) drawerHeight.set(clampDrawer(n));
        const rawPanes = await Storage.getItem("t1code-nsh.terminal-panes.v1");
        const parsedGroups = parseTerminalGroups(rawPanes);
        if (!terminalStateEdited && Object.keys(parsedGroups).length > 0) {
          terminalGroupsByThread.set(parsedGroups);
        }
      } catch {}
    })();
  });
  // Tool-run grouping (original work-toggle rows): expanded state per
  // run, keyed by the run's first message id.
  const expandedToolGroups = signal<Record<string, boolean>>({});
  // Transient copy feedback for user & assistant message copy buttons.
  const copiedId = signal<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  const copyMessageText = (id: string, text: string) => {
    void Clipboard.writeText(text).catch(() => {});
    copiedId.set(id);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedId() === id) copiedId.set(null);
    }, 1500);
  };
  const openMarkdownLink = (url: string) => {
    props.onOpenLink?.(url);
  };
  const expandImageSrc = (src: string, alt?: string) => {
    const name =
      alt || src.split("/").pop()?.split("?")[0] || src;
    expandedPreview.set({
      items: [{ name, mime: "image/png", size: src.length, dataUrl: src }],
      index: 0,
    });
  };
  const expandedUserIds = signal<Record<string, boolean>>({});
  const visibleMessages = () =>
    props.toolCallVisibility
      ? props.thread.messages.filter((m) =>
          messageVisibleByToolVisibility(m, props.toolCallVisibility!),
        )
      : props.thread.messages;
  // Screen-reader announcements (original ThreadActivityAnnouncer):
  // status turns always announce; messages/everything add detail texts.
  // Coarser than the original queueing/holds — deviation recorded in PLAN.
  const srStatusText = signal("");
  const srDetailText = signal("");
  let srThreadId: string | null = null;
  let srPrevStatus = "";
  let srTurnOpen = false;
  let srApprovalId: string | null = null;
  let srLastToolKey = "";
  let srAnnounced = new Set<string>();
  effect(() => {
    const th = props.thread;
    const level = props.screenReaderAnnouncements ?? "status";
    const pendingApproval = th.messages.find(
      (m) => m.role === "approval" && (!m.approvalState || m.approvalState === "pending"),
    );
    const status =
      th.status === "running"
        ? "working"
        : th.status === "waiting"
          ? pendingApproval
            ? "approval"
            : "input"
          : "idle";
    if (srThreadId !== th.id) {
      srThreadId = th.id;
      srPrevStatus = status;
      srTurnOpen = status !== "idle";
      srApprovalId = pendingApproval?.id ?? null;
      srAnnounced = new Set(th.messages.filter((m) => m.role === "assistant").map((m) => m.id));
      const lastTool = [...th.messages].reverse().find((m) => m.role === "tool" || m.role === "reasoning");
      srLastToolKey = lastTool ? lastTool.id + ":" + (lastTool.toolStatus ?? "") : "";
      return;
    }
    if (status === "approval") {
      if (pendingApproval && pendingApproval.id !== srApprovalId) {
        srStatusText.set(t("Needs approval"));
        srApprovalId = pendingApproval.id;
      }
    } else if (status === "input" && srPrevStatus !== "input") {
      srStatusText.set(t("Needs your input"));
    } else if (status === "working" && !srTurnOpen) {
      srStatusText.set(t("Working"));
    } else if (status === "idle" && srTurnOpen) {
      srStatusText.set(t("Done"));
    }
    if (status === "working") srTurnOpen = true;
    if (status === "idle") srTurnOpen = false;
    srPrevStatus = status;
    if (level === "status") return;
    const msgs = th.messages;
    let lastAssistantIdx = -1;
    msgs.forEach((m, i) => {
      if (m.role === "assistant") lastAssistantIdx = i;
    });
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      if (m.role !== "assistant" || srAnnounced.has(m.id)) continue;
      const finished = status === "idle" || i < msgs.length - 1;
      if (!finished) continue;
      if (level === "messages" && i === lastAssistantIdx) continue;
      srAnnounced.add(m.id);
      srDetailText.set(`${t("Assistant")}: ${(m.text ?? "").replace(/\s+/g, " ").trim().slice(0, 2000)}`);
    }
    if (level === "everything") {
      const lastTool = [...msgs].reverse().find((m) => m.role === "tool" || m.role === "reasoning");
      if (lastTool) {
        const key = lastTool.id + ":" + (lastTool.toolStatus ?? "");
        if (key !== srLastToolKey) {
          srLastToolKey = key;
          if (lastTool.role === "reasoning") {
            srDetailText.set(t("Thinking"));
          } else if (lastTool.toolStatus !== "error") {
            const label = (lastTool.label || `${lastTool.toolName ?? ""} ${(lastTool.text ?? "").split("\n")[0] ?? ""}`)
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 120);
            if (label) srDetailText.set(label);
          }
        }
      }
    }
  });
  // In-thread find bar state (search across messages in the active thread).
  const threadFindOpen = signal(false);
  const threadFindQuery = signal("");
  const threadFindIndex = signal(0);
  const threadFindMatches = () => {
    const q = threadFindQuery().trim().toLowerCase();
    if (!q) return [] as string[];
    return visibleMessages()
      .filter((m) => (m.text ?? "").toLowerCase().includes(q))
      .map((m) => m.id);
  };
  const stepThreadFind = (delta: number) => {
    const matches = threadFindMatches();
    if (!matches.length) return;
    const next = (threadFindIndex() + delta + matches.length) % matches.length;
    threadFindIndex.set(next);
  };
  const setFindOpen = (next: boolean) => {
    threadFindOpen.set(next);
    props.onFindOpenChange?.(next);
    if (!next) {
      threadFindQuery.set("");
      threadFindIndex.set(0);
    }
  };
  const toggleFind = () => setFindOpen(!threadFindOpen());
  // Row timestamp (original formatDayAwareTimestamp): epoch fields win;
  // the legacy display string is the fallback for older persisted rows.
  const messageTimeLabel = (m: Message): string => {
    const ms = m.updatedAt ?? m.createdAt;
    if (ms != null) return formatDayAwareTimestamp(ms, props.timestampFormat ?? "locale");
    return m.time ?? "";
  };
  const hasMessageTime = (m: Message): boolean =>
    m.updatedAt != null || m.createdAt != null || Boolean(m.time);
  // Controlled prop (sidebar row "Find in thread"): apply only on transitions
  // so switching threads does not reopen find from a stale mirror.
  let lastFindProp = props.findOpen;
  effect(() => {
    const v = props.findOpen;
    if (v === undefined || v === lastFindProp) return;
    lastFindProp = v;
    threadFindOpen.set(v);
  });
  const toggleToolGroup = (runId: string) =>
    expandedToolGroups.set({
      ...expandedToolGroups(),
      [runId]: !expandedToolGroups()[runId],
    });
  const toolGroupLabel = (children: Message[]) => {
    const running = [...children]
      .reverse()
      .find((c) => c.toolStatus === "running" || c.toolStatus === "pending");
    if (running?.label) {
      return {
        label: running.label,
        icon: workIconForName(running.toolName ?? running.label),
      };
    }
    const { segments, remaining } = toolRunSummaryParts(children);
    const actionLabel = (action: ToolRunAction, count: number) => {
      switch (action) {
        case "command":
          return count === 1
            ? t("Ran %{count} command", { count })
            : t("Ran %{count} commands", { count });
        case "read":
          return count === 1
            ? t("Read %{count} file", { count })
            : t("Read %{count} files", { count });
        case "edit":
          return count === 1
            ? t("Changed %{count} file", { count })
            : t("Changed %{count} files", { count });
        case "code-search":
          return count === 1
            ? t("Searched code %{count} time", { count })
            : t("Searched code %{count} times", { count });
        default:
          return count === 1
            ? t("Used %{count} tool", { count })
            : t("Used %{count} tools", { count });
      }
    };
    const labels = segments.map((s) => actionLabel(s.action, s.count));
    if (remaining > 0) {
      labels.push(
        remaining === 1
          ? t("Performed %{count} other action", { count: remaining })
          : t("Performed %{count} other actions", { count: remaining }),
      );
    }
    const label = labels
      .map((l, i) => (i === 0 ? l : l.charAt(0).toLowerCase() + l.slice(1)))
      .join(", ");
    return {
      label,
      icon: workIconForName(children[0].toolName ?? children[0].label),
    };
  };
  // One tool row (WorkLog row shape, identical inside and outside a
  // group). Called with the accessor's current message at each JSX
  // use site, so recycled cells always render fresh values.
  // Tool outputs that carry a unified patch (OpenCode edit/write results)
  // render through DiffView instead of plain text (original tool-call diffs).
  const extractPatch = (text?: string): string | null => {
    if (!text) return null;
    const fenceMark = String.fromCharCode(96, 96, 96) + "diff";
    let start = text.indexOf("diff --git ");
    if (start < 0) {
      const fence = text.indexOf(fenceMark);
      if (fence >= 0) {
        const nl = text.indexOf("\n", fence);
        start = nl >= 0 ? nl + 1 : -1;
      }
    }
    if (start < 0) {
      const hunk = text.indexOf("\n@@ ");
      if (hunk >= 0) start = hunk + 1;
    }
    if (start < 0) return null;
    const lines = text.slice(start).split(String.fromCharCode(10));
    while (
      lines.length > 0 &&
      lines[lines.length - 1]!.trim() === String.fromCharCode(96, 96, 96)
    ) {
      lines.pop();
    }
    const sliced = lines.join(String.fromCharCode(10)).trimEnd();
    return sliced || null;
  };
  const renderToolRow = (msg: Message) => (
    <View>
      <Button
        class="w-full flex-row items-center gap-1.5 min-h-6 px-0.5 rounded-md"
        accessibilityLabel={msg.label ?? t("Tool call")}
        onPress={() => props.onToggleExpand(msg.id)}
      >
        <View class="w-6 shrink-0 items-center justify-center">
          <Icon name={workIconForName(msg.toolName ?? msg.label)} size={16} />
        </View>
        <Text class="flex-1 text-sm text-muted-foreground">
          {msg.label ?? t("Tool call")}
        </Text>
        {msg.toolStatus === "running" || msg.toolStatus === "pending" ? (
          <Text class="text-xs text-muted-foreground">{msg.toolStatus}</Text>
        ) : null}
      </Button>
      {msg.expanded ? (
        <Scroll style={{ marginLeft: 28, maxHeight: 280 }} class="pt-1 pb-1">
          <View class="gap-1">
          {msg.toolPatch?.path ? (
            <Text class="text-xs font-mono text-muted-foreground">{msg.toolPatch.path}</Text>
          ) : null}
          {msg.toolPatch?.text ? (
            <DiffView
              patch={msg.toolPatch.text}
              class="h-44"
              fontFamily={props.codeFontFamily}
              fontSize={props.codeFontSize}
              layout="unified"
              softWrap={props.wordWrap}
            />
          ) : msg.toolPatch && (msg.toolPatch.oldText !== undefined || msg.toolPatch.newText !== undefined) ? (
            <DiffView
              oldValue={msg.toolPatch.oldText ?? ""}
              newValue={msg.toolPatch.newText ?? ""}
              class="h-44"
              fontFamily={props.codeFontFamily}
              fontSize={props.codeFontSize}
              layout="unified"
              softWrap={props.wordWrap}
            />
          ) : null}
          {msg.text ? (
            <Text class="text-xs font-mono leading-5 text-foreground" style={{ userSelect: "text" }}>
              {msg.text}
            </Text>
          ) : null}
          {msg.output && !extractPatch(msg.output) && !msg.toolPatch ? (
            <Text class="text-xs font-mono leading-5 text-foreground" style={{ userSelect: "text" }}>
              {msg.output}
            </Text>
          ) : null}
          {extractPatch(msg.output) && !msg.toolPatch ? (
            <DiffView
              patch={extractPatch(msg.output)!}
              class="h-44"
              fontFamily={props.codeFontFamily}
              fontSize={props.codeFontSize}
              layout="unified"
              softWrap={props.wordWrap}
            />
          ) : null}
          {msg.toolStatus ? (
            <Text class="text-xs text-muted-foreground">{msg.toolStatus}</Text>
          ) : null}
          </View>
        </Scroll>
      ) : null}
    </View>
  );
  // User-message attachments (original TimelineUserMessageRow): image
  // media above the bubble, file rows inside it.
  const userImages = (msg: Message) =>
    (msg.attachments ?? []).filter(
      (a) => isSupportedImageMime(a.mime) && a.dataUrl,
    );
  const userFiles = (msg: Message) => {
    const images = new Set(userImages(msg));
    return (msg.attachments ?? []).filter((a) => !images.has(a));
  };
  // Original attachment shapes (TimelineUserMessageRow): snapshot
  // images get their own framed shape, files sent without words get
  // file cards, and back-to-back user messages stack tight with
  // joined corners (groupedWithPrevious/groupedWithNext). NSH has no
  // native audio/video player, so audio/video attachments take the
  // file-card shape instead of the original inline previews.
  const isSnapshotAttachment = (a: { name: string }) => a.name.startsWith("Snapshot ");
  const userSnapshots = (msg: Message) => userImages(msg).filter(isSnapshotAttachment);
  const userMediaImages = (msg: Message) =>
    userImages(msg).filter((a) => !isSnapshotAttachment(a));
  const userFileCardsOnly = (msg: Message) =>
    msg.text.trim() === "" &&
    userFiles(msg).length > 0 &&
    userMediaImages(msg).length === 0 &&
    userSnapshots(msg).length === 0;
  const attachmentKindIcon = (a: { mime: string }) =>
    a.mime.startsWith("audio/")
      ? "volume2"
      : a.mime.startsWith("video/")
        ? "film"
        : "file-text";
  const attachmentExtension = (name: string) =>
    /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toUpperCase() ?? "File";
  const formatAttachmentBytes = (n: number) =>
    n < 1024
      ? n + " B"
      : n < 1024 * 1024
        ? (n / 1024).toFixed(1) + " KB"
        : (n / 1024 / 1024).toFixed(1) + " MB";
  const groupedWithPrevious = (index: () => number) => {
    const list = visibleMessages();
    const i = index();
    return i > 0 && list[i - 1]?.role === "user";
  };
  const groupedWithNext = (index: () => number) => {
    const list = visibleMessages();
    const i = index();
    return i < list.length - 1 && list[i + 1]?.role === "user";
  };
  const pickerOpen = signal(false);
  const menuSel = signal(0);
  const menuDismissedFor = signal<string | null>(null);
  // @file mention: a trailing "@query" token at the end of the draft.
  const mentionOf = (): { query: string; start: number } | null => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(props.draft);
    return m ? { query: m[1], start: props.draft.length - m[1].length - 1 } : null;
  };
  // Server-style path search (original useProjectPathSearch): debounced
  // recursive walk of the workspace, kept fresh per query.
  const mentionResults = signal<string[]>([]);
  let mentionTimer: ReturnType<typeof setTimeout> | null = null;
  let mentionSeq = 0;
  effect(() => {
    const m = mentionOf();
    if (!m) {
      if (mentionResults().length) mentionResults.set([]);
      return;
    }
    // Without a workspace root (demo data, no project path) fall back to
    // the file list the app already holds, as before.
    if (!props.workspacePath) {
      const q = m.query.toLowerCase();
      mentionResults.set(
        props.files
          .map((f) => f.trim())
          .filter((f) => f && !f.endsWith("/") && f.toLowerCase().includes(q))
          .slice(0, 80),
      );
      return;
    }
    if (mentionTimer) clearTimeout(mentionTimer);
    const seq = ++mentionSeq;
    const q = m.query;
    const root = props.workspacePath;
    const env = props.env;
    mentionTimer = setTimeout(() => {
      void searchProjectFiles(q, root, env)
        .then((res) => {
          if (seq === mentionSeq) mentionResults.set(res);
        })
        .catch(() => {
          if (seq === mentionSeq) mentionResults.set([]);
        });
    }, 120);
  });
  const mentionFiles = (): string[] => mentionResults();
  const insertMention = (path: string) => {
    const m = mentionOf();
    if (!m) return;
    props.onDraftChange(props.draft.slice(0, m.start) + "@" + path + " ");
  };
  type MentionItem =
    | { kind: "file"; label: string }
    | { kind: "bot"; label: string; slug: string };
  const mentionItems = (): MentionItem[] => {
    const m = mentionOf();
    if (!m) return [];
    const q = m.query.toLowerCase();
    const files: MentionItem[] = mentionFiles().map((label) => ({ kind: "file", label }));
    const bots: MentionItem[] = (props.bots ?? [])
      .filter(
        (b) => b.title.toLowerCase().includes(q) || b.slug.toLowerCase().includes(q),
      )
      .map((b) => ({ kind: "bot", label: b.title, slug: b.slug }));
    return [...files, ...bots].slice(0, 8);
  };
  const insertMentionBot = (title: string) => {
    const m = mentionOf();
    if (!m) return;
    props.onDraftChange(props.draft.slice(0, m.start) + "@" + title + " ");
  };
  const slashOf = (): string | null => {
    const m = /^\/([^\s]*)$/.exec(props.draft);
    return m ? m[1].toLowerCase() : null;
  };
  type SlashMenuEntry =
    | { kind: "builtin"; command: string; label: string; description: string }
    | { kind: "provider"; name: string; description?: string }
    | { kind: "skill"; skill: SkillEntry };
  const slashMenuItems = (): SlashMenuEntry[] => {
    const q = slashOf();
    if (q === null) return [];
    const ranked: SlashRankItem<SlashMenuEntry>[] = [];
    const builtins: SlashMenuEntry[] = [
      {
        kind: "builtin",
        command: "model",
        label: "/model",
        description: t("Switch response model for this thread"),
      },
    ];
    if (props.onSideChat) {
      builtins.push(
        {
          kind: "builtin",
          command: "side",
          label: "/side",
          description: t("Ask a side question in a new side chat"),
        },
        {
          kind: "builtin",
          command: "btw",
          label: "/btw",
          description: t("Same as /side"),
        },
      );
    }
    if (props.onClearSession) {
      builtins.push({
        kind: "builtin",
        command: "clear",
        label: "/clear",
        description: t("Start a fresh session; earlier messages stay visible"),
      });
    }
    for (const b of builtins) {
      if (b.kind === "builtin") ranked.push({ kind: "builtin", command: b.command, item: b });
    }
    for (const c of props.slashCommands) {
      if (builtins.some((b) => b.kind === "builtin" && b.command === c.name)) continue;
      ranked.push({
        kind: "provider",
        name: c.name,
        description: c.description,
        item: { kind: "provider", name: c.name, description: c.description },
      });
    }
    if (props.showSkillsInSlashMenu) {
      for (const s of props.skills) {
        ranked.push({ kind: "skill", skill: s, item: { kind: "skill", skill: s } });
      }
    }
    return searchSlashRankItems(ranked, q).slice(0, 8);
  };
  const pickSlashItem = (entry: SlashMenuEntry) => {
    if (entry.kind === "skill") {
      insertSkill(entry.skill.id);
      return;
    }
    if (entry.kind === "provider") {
      props.onDraftChange("/" + entry.name + " ");
      return;
    }
    props.onDraftChange("");
    if (entry.command === "model") pickerOpen.set(true);
    else if (entry.command === "side" || entry.command === "btw") props.onSideChat?.("");
    else if (entry.command === "clear") props.onClearSession?.();
  };
  const skillOf = (): string | null => {
    const m = /(?:^|\s)\$([^\s$]*)$/.exec(props.draft);
    return m ? m[1] : null;
  };
  const skillMatches = (): SkillEntry[] => {
    const q = skillOf();
    if (q === null) return [];
    const lq = q.toLowerCase();
    return props.skills
      .filter(
        (s) =>
          s.id.toLowerCase().includes(lq) || s.name.toLowerCase().includes(lq),
      )
      .slice(0, 8);
  };
  const insertSkill = (id: string) => {
    const m = /(?:^|\s)\$([^\s$]*)$/.exec(props.draft);
    if (!m) return;
    const start = props.draft.length - m[1].length - 1;
    props.onDraftChange(props.draft.slice(0, start) + "$" + id + " ");
  };
  // Dictation (original voiceShortcutMode): interim results replace the
  // segment after the draft captured at start; sending aborts the session
  // keeping the current draft text. Results for a previous thread are
  // dropped (single ThreadView instance, props change on switch).
  const dictating = signal(false);
  const speakingId = signal<string | null>(null);
  effect(() => {
    void props.thread.id;
    speakingId.set(null);
    stopSpeaking();
  });
  const formatTokenCount = (n: number) =>
    n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
  const dictError = signal<string | null>(null);
  let dictSession: SpeechSession | null = null;
  let dictBase = "";
  let dictThreadId = "";
  let dictDownAt = 0;
  let dictStartedByPress = false;
  const startDictation = () => {
    if (dictSession && !dictSession.ended) return;
    dictError.set(null);
    dictBase = props.draft;
    dictThreadId = props.thread.id;
    let session: SpeechSession;
    try {
      session = Speech.start({ interim: true, lang: props.speechLanguage || null });
    } catch (e) {
      dictError.set(t("Speech recognition failed (%{error}).", { error: String(e) }));
      return;
    }
    dictSession = session;
    dictating.set(true);
    session.on("result", (r) => {
      if (dictSession !== session || dictThreadId !== props.thread.id) return;
      const join =
        dictBase && !/\s$/.test(dictBase) && r.text ? " " : "";
      props.onDraftChange(dictBase + join + r.text);
    });
    session.on("end", (end) => {
      if (dictSession === session) dictSession = null;
      dictating.set(false);
      if (end.error) {
        dictError.set(
          t("Speech recognition failed (%{error}).", { error: end.error }),
        );
      }
    });
  };
  const stopDictation = () => {
    dictSession?.stop();
  };
  const abortDictation = () => {
    const s = dictSession;
    dictSession = null;
    dictating.set(false);
    s?.abort();
  };
  const micPressDown = () => {
    dictDownAt = Date.now();
    const mode = props.voiceShortcutMode;
    if (mode === "toggle") return;
    if (mode === "hold") {
      startDictation();
      return;
    }
    if (dictating()) {
      dictStartedByPress = false;
    } else {
      startDictation();
      dictStartedByPress = true;
    }
  };
  const micPressUp = () => {
    const mode = props.voiceShortcutMode;
    if (mode === "toggle") return;
    if (mode === "hold") {
      stopDictation();
      return;
    }
    if (dictStartedByPress) {
      if (Date.now() - dictDownAt >= 500) stopDictation();
      dictStartedByPress = false;
    } else {
      stopDictation();
    }
  };
  const micPress = () => {
    const mode = props.voiceShortcutMode;
    if (mode === "toggle") {
      if (dictating()) stopDictation();
      else startDictation();
      return;
    }
    // auto: a pointer tap already handled down/up; a bare press (keyboard)
    // has no recent press-down, so toggle here.
    if (mode === "auto" && Date.now() - dictDownAt > 1000) {
      if (dictating()) stopDictation();
      else startDictation();
    }
  };
  const activeMenu = ():
    | { kind: "slash"; count: number }
    | { kind: "skill"; count: number }
    | { kind: "mention"; count: number }
    | { kind: "pr"; count: number }
    | null => {
    if (menuDismissedFor() === props.draft) return null;
    if (slashOf() !== null) {
      const count = slashMenuItems().length;
      return count > 0 ? { kind: "slash", count } : null;
    }
    if (prTriggerOf() && prResults().length) {
      return { kind: "pr" as const, count: prResults().length };
    }
    if (skillOf() !== null) {
      const count = skillMatches().length;
      return count > 0 ? { kind: "skill", count } : null;
    }
    if (mentionOf()) {
      const count = mentionItems().length;
      return count > 0 ? { kind: "mention", count } : null;
    }
    return null;
  };
  const prTriggerOf = (): { query: string; start: number } | null => {
    const m = /(?:^|\s)#([^\s#]*)$/.exec(props.draft);
    return m ? { query: m[1], start: props.draft.length - m[1].length - 1 } : null;
  };
  const prCache = signal<{ key: string; items: PullRequestListItem[] } | null>(null);
  const prResults = signal<PullRequestListItem[]>([]);
  let prTimer: ReturnType<typeof setTimeout> | null = null;
  let prSeq = 0;
  effect(() => {
    const trig = prTriggerOf();
    if (!trig || !props.workspacePath) {
      if (prResults().length) prResults.set([]);
      return;
    }
    if (prTimer) clearTimeout(prTimer);
    const seq = ++prSeq;
    const q = trig.query;
    const root = props.workspacePath;
    const env = props.env;
    const pid = props.thread.projectId;
    prTimer = setTimeout(() => {
      void (async () => {
        const cacheKey = (env?.id ?? "local") + ":" + pid + ":" + root;
        let pool = prCache()?.key === cacheKey ? prCache()!.items : null;
        if (!pool) {
          try {
            const page = await listPullRequestsPage(
              { id: pid, title: "", path: root, envId: env?.id },
              env ?? null,
              "open",
              null,
              50,
            );
            pool = page.items;
            prCache.set({ key: cacheKey, items: pool });
          } catch {
            pool = [];
          }
        }
        if (seq !== prSeq) return;
        const lq = q.toLowerCase();
        const numeric = /^\d+$/.test(q);
        prResults.set(
          pool
            .filter((pr) =>
              numeric
                ? String(pr.number) === q
                : !lq || pr.title.toLowerCase().includes(lq) || String(pr.number).includes(q),
            )
            .slice(0, 12),
        );
      })();
    }, 120);
  });
  const insertPullRequest = (pr: PullRequestListItem) => {
    const m = prTriggerOf();
    if (!m) return;
    props.onDraftChange(
      props.draft.slice(0, m.start) + "#" + String(pr.number) + " " + pr.url + " ",
    );
  };
  const pickFromMenu = (): boolean => {
    const menu = activeMenu();
    if (!menu) return false;
    const sel = Math.min(menuSel(), menu.count - 1);
    if (sel < 0) return false;
    if (menu.kind === "slash") {
      const entry = slashMenuItems()[sel];
      if (!entry) return false;
      pickSlashItem(entry);
      return true;
    }
    if (menu.kind === "pr") {
      const pr = prResults()[sel];
      if (!pr) return false;
      insertPullRequest(pr);
      return true;
    }
    if (menu.kind === "skill") {
      insertSkill(skillMatches()[sel]!.id);
      return true;
    }
    const item = mentionItems()[sel];
    if (!item) return false;
    if (item.kind === "bot") insertMentionBot(item.label);
    else insertMention(item.label);
    return true;
  };
  const send = (flip = false) => {
    // Enter picks the highlighted slash/skill/@mention match instead of sending.
    if (pickFromMenu()) return;
    if (dictSession) abortDictation();
    const text = props.draft.trim();
    if (text.length > MAX_PROMPT_CHARS) return;
    if (!text && props.attachments.length === 0) return;
    // Typed "/side <prompt>" starts a side chat instead of sending
    // here (original ChatComposer side-chat command).
    const sideMatch =
      props.onSideChat && props.attachments.length === 0
        ? /^\/(?:side|btw)(?:\s+([\s\S]+))?$/.exec(text)
        : null;
    if (sideMatch) {
      props.onDraftChange("");
      props.onSideChat!(sideMatch[1]?.trim() ?? "");
      return;
    }
    props.onDraftChange("");
    props.onSend(text, flip);
  };
  // Send-shortcut setting (original composer-logic.ts): plain Enter submits
  // unless the mode requires the platform modifier (always for mod-enter,
  // only for multiline drafts in mod-enter-multiline); Cmd+Enter always
  // submits. NSH Input.onKeyPress carries no modifiers (docs: forms and
  // keyboard), so ⌘+Enter goes through keymap, scoped to composer focus.
  const composerFocused = signal(false);
  // Clicked composer image attachment, shown in the preview overlay
  // (original ExpandedImageDialog; zoom/annotation actions not ported).
  const expandedPreview = signal<{
    items: AttachmentInput[];
    index: number;
  } | null>(null);
  // ZoomableImage subset: click/Enter toggles fit<->2x, +/- step x1.5
  // (max 8x), 0 resets; pan and ctrl-wheel are not ported.
  const previewZoom = signal(1);
  const previewPan = signal({ x: 0, y: 0 });
  let previewPanDrag: { startX: number; startY: number; panX: number; panY: number } | null = null;
  const setPreviewZoom = (next: number) => {
    const clamped = Math.min(8, Math.max(1, next));
    previewZoom.set(clamped);
    if (clamped <= 1) previewPan.set({ x: 0, y: 0 });
  };
  const openExpandedPreview = (items: AttachmentInput[], index: number) => {
    if (items.length) {
      previewZoom.set(1);
      expandedPreview.set({ items, index });
    }
  };
  const attachmentError = signal("");
  // composer.sendAlternate (flip follow-up behavior for one message):
  // mod+enter normally, mod+shift+enter when the send mode requires the
  // modifier (original resolveShortcutForComposerModifier). When the
  // modifier is required, plain mod+enter is the foreground send.
  const composerRequiresModifier = () =>
    props.sendShortcut === "mod-enter" ||
    (props.sendShortcut === "mod-enter-multiline" && /[\r\n]/.test(props.draft));
  keymap.bind(
    "mod+enter",
    () => {
      if (composerFocused()) send(!composerRequiresModifier());
    },
    { when: "always" },
  );
  // chat.find (original keybindings.ts): ⌘F toggles in-thread find. The
  // header search button was removed to match the original's header
  // (find lives in the thread action menu + this shortcut).
  keymap.bind("mod+f", () => toggleFind(), { when: "always" });
  // modelPicker.toggle (original DEFAULT_KEYBINDINGS).
  keymap.bind("mod+shift+m", () => pickerOpen.set(true), { when: "always" });
  keymap.bind(
    "escape",
    () => {
      if (expandedPreview()) expandedPreview.set(null);
    },
    { when: "always" },
  );
  for (const name of ["plus"]) {
    keymap.bind(
      name,
      () => {
        if (expandedPreview()) setPreviewZoom(previewZoom() * 1.5);
      },
      { when: "always" },
    );
  }
  keymap.bind(
    "minus",
    () => {
      if (expandedPreview()) setPreviewZoom(previewZoom() / 1.5);
    },
    { when: "always" },
  );
  keymap.bind(
    "0",
    () => {
      if (expandedPreview()) setPreviewZoom(1);
    },
    { when: "always" },
  );
  keymap.bind(
    "mod+shift+enter",
    () => {
      if (!composerFocused()) return;
      // thread.steerQueuedMessage takes the chord while a queued head
      // exists; otherwise it flips (when the mode requires the modifier).
      if (props.onSteerQueued?.(false)) return;
      if (composerRequiresModifier()) send(true);
    },
    { when: "always" },
  );
  // NOTE: no consts derived from props here. NSH components run once;
  // read props.* directly at each JSX use site so updates follow along.
  // File picker and clipboard paste share one conversion (20MB cap like
  // the picker); pasted screenshots land here via Input onPaste.
  const addAttachmentFiles = async (
    files: readonly { name: string; type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }[],
  ) => {
    const items: AttachmentInput[] = [];
    for (const f of files) {
      // Original caps (contracts chatAttachment.ts): images 10 MiB (the
      // web app downscales via prepareImageForAttachment; NSH skips
      // oversized images instead), other files 50 MiB.
      if (isSupportedImageMime(f.type) && f.size > MAX_CHAT_IMAGE_BYTES) continue;
      if (!isSupportedImageMime(f.type) && f.size > MAX_CHAT_FILE_BYTES) continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let textContent: string | undefined;
      if (isTextAttachment(f.type, f.name)) {
        try {
          textContent = new TextDecoder().decode(bytes);
        } catch {}
      }
      items.push({
        name: f.name,
        mime: f.type,
        size: f.size,
        dataUrl: "data:" + f.type + ";base64," + bytesToBase64(bytes),
        textContent,
      });
    }
    if (!items.length) return;
    const combined = [...props.attachments, ...items];
    const violation = chatAttachmentLimitError(combined);
    if (violation === "count") {
      attachmentError.set(
        t("You can attach up to %{count} files per message.", {
          count: String(MAX_CHAT_ATTACHMENTS),
        }),
      );
      props.onAttachmentsChange(combined.slice(0, MAX_CHAT_ATTACHMENTS));
      return;
    }
    if (violation === "total-images") {
      attachmentError.set(
        t(
          "Images can total up to 80 MiB per message or question response. Use smaller images or send fewer at once.",
        ),
      );
      return;
    }
    attachmentError.set("");
    props.onAttachmentsChange(combined);
  };
  const composerBlock = (
      <View class="px-6 pb-5 pt-2">
        <View
          class="w-full self-center gap-2"
          style={{ maxWidth: props.chatMaxWidth, position: "relative", zIndex: 30 }}
        >
          {slashOf() !== null && menuDismissedFor() !== props.draft ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                bottom: "100%",
                marginBottom: 8,
                zIndex: 31,
              }}
            >
              <View class="w-[340px] max-h-56 border border-border bg-popover rounded-xl shadow-xl p-1 overflow-hidden">
                {slashMenuItems().map((entry, ei) => (
                  <Button
                    class={
                      "w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent" +
                      (ei === menuSel() ? " bg-accent" : "")
                    }
                    accessibilityLabel={
                      entry.kind === "skill" ? "$" + entry.skill.id : entry.kind === "provider" ? "/" + entry.name : entry.label
                    }
                    onPress={() => pickSlashItem(entry)}
                  >
                    <Text class="text-sm font-medium text-foreground">
                      {entry.kind === "skill" ? "$" + entry.skill.id : entry.kind === "provider" ? "/" + entry.name : entry.label}
                    </Text>
                    <Text class="flex-1 text-xs text-muted-foreground">
                      {entry.kind === "skill" ? (entry.skill.description ?? "") : entry.kind === "provider" ? (entry.description ?? "") : entry.description}
                    </Text>
                  </Button>
                ))}
                {slashMenuItems().length === 0 ? (
                  <Text class="px-2 py-1.5 text-xs text-muted-foreground">
                    {t("No matching command.")}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
          {skillOf() !== null && menuDismissedFor() !== props.draft ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                bottom: "100%",
                marginBottom: 8,
                zIndex: 31,
              }}
            >
              <View class="w-[340px] max-h-56 border border-border bg-popover rounded-xl shadow-xl p-1 overflow-hidden">
                {skillMatches().map((s, si) => (
                  <Button
                    class={
                      "w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent" +
                      (si === menuSel() ? " bg-accent" : "")
                    }
                    accessibilityLabel={"$" + s.id}
                    onPress={() => insertSkill(s.id)}
                  >
                    <Text class="text-sm font-medium text-foreground">
                      {"$" + s.id}
                    </Text>
                    {s.description ? (
                      <Text class="flex-1 text-xs text-muted-foreground">
                        {s.description}
                      </Text>
                    ) : null}
                  </Button>
                ))}
                {skillMatches().length === 0 ? (
                  <Text class="px-2 py-1.5 text-xs text-muted-foreground">
                    {t("No skills found. Try / to browse provider commands.")}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
          {prTriggerOf() && prResults().length && menuDismissedFor() !== props.draft ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                bottom: "100%",
                marginBottom: 8,
                zIndex: 31,
              }}
            >
              <View class="w-[340px] max-h-56 border border-border bg-popover rounded-xl shadow-xl p-1 overflow-hidden">
                {prResults().map((pr, pi) => (
                  <Button
                    class={
                      "w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent" +
                      (pi === menuSel() ? " bg-accent" : "")
                    }
                    accessibilityLabel={"#" + String(pr.number)}
                    onPress={() => insertPullRequest(pr)}
                  >
                    <Icon
                      name={
                        pr.state === "merged"
                          ? "git-merge"
                          : pr.state === "closed"
                            ? "git-pull-request-closed"
                            : pr.isDraft
                              ? "git-pull-request-draft"
                              : "git-pull-request-arrow"
                      }
                      size={13}
                      color={
                        pr.state === "merged"
                          ? "#7c3aed"
                          : pr.state === "closed"
                            ? "#dc2626"
                            : pr.isDraft
                              ? "#71717a"
                              : "#059669"
                      }
                    />
                    <Text class="text-sm font-medium text-foreground">
                      {"#" + String(pr.number)}
                    </Text>
                    <Text class="flex-1 text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {pr.title}
                    </Text>
                  </Button>
                ))}
              </View>
            </View>
          ) : null}
          {mentionOf() && menuDismissedFor() !== props.draft ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                bottom: "100%",
                marginBottom: 8,
                zIndex: 31,
              }}
            >
              <View class="w-[340px] max-h-56 border border-border bg-popover rounded-xl shadow-xl p-1 overflow-hidden">
                {mentionItems().map((item, mi) => (
                  <Button
                    class={
                      "w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent" +
                      (mi === menuSel() ? " bg-accent" : "")
                    }
                    accessibilityLabel={item.label}
                    onPress={() =>
                      item.kind === "bot" ? insertMentionBot(item.label) : insertMention(item.label)
                    }
                  >
                    <Icon name={item.kind === "bot" ? "bot" : "file-diff"} size={13} />
                    <Text class="flex-1 text-sm text-foreground">{item.label}</Text>
                  </Button>
                ))}
                {mentionItems().length === 0 ? (
                  <Text class="px-2 py-1.5 text-xs text-muted-foreground">
                    {t("No matching files or folders.")}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          <View class="border border-border/80 bg-card rounded-2xl shadow-sm px-2 pb-2 gap-1" style={{ minHeight: 92 }}>
            <View class="px-2 pt-3 gap-1">
            {props.queued.length ? (
              <View class="flex-row flex-wrap gap-1.5 pb-1">
                {props.queued.map((q) => (
                  <View class="flex-row items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1">
                    <Icon name="history" size={12} />
                    <Button
                      class="rounded hover:bg-accent px-1"
                      accessibilityLabel={t("Edit queued message")}
                      onPress={() => props.onEditQueued(q)}
                    >
                      <Text class="text-xs text-foreground">{q.text}</Text>
                    </Button>
                    <Button
                      class="size-5 items-center justify-center rounded hover:bg-accent"
                      accessibilityLabel={t("Remove queued message")}
                      onPress={() => props.onDequeue(q.id)}
                    >
                      <Icon name="x" size={11} />
                    </Button>
                  </View>
                  ),
                )}
              </View>
            ) : null}
            {props.attachments.length ? (
              <View class="flex-row flex-wrap gap-1.5 pb-1">
                {props.attachments.map((a) =>
                  isSupportedImageMime(a.mime) && a.dataUrl ? (
                    <View class="size-10 shrink-0" style={{ position: "relative" }}>
                      <Button
                        class="size-10 shrink-0"
                        accessibilityLabel={t("Preview image")}
                        onPress={() => {
                          const imgs = props.attachments.filter(
                            (x) => isSupportedImageMime(x.mime) && x.dataUrl,
                          );
                          openExpandedPreview(imgs, imgs.indexOf(a));
                        }}
                      >
                        <Image
                          src={a.dataUrl}
                          accessibilityLabel={a.name}
                          style={{ width: 40, height: 40, borderRadius: 8 }}
                        />
                      </Button>
                      <Button
                        class="size-[18px] items-center justify-center rounded-full"
                        style={{ position: "absolute", top: -6, right: -6, backgroundColor: "rgba(0,0,0,0.55)" }}
                        accessibilityLabel={t("Remove attachment")}
                        onPress={() =>
                          props.onAttachmentsChange(
                            props.attachments.filter((x) => x !== a),
                          )
                        }
                      >
                        <Icon name="x" size={11} color="#ffffff" />
                      </Button>
                    </View>
                  ) : (
                  <View class="flex-row items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1">
                    <Icon name="paperclip" size={12} />
                    <Text class="text-xs text-foreground">{a.name}</Text>
                    <Text class="text-[11px] text-muted-foreground">
                      {formatBytes(a.size)}
                    </Text>
                    <Button
                      class="size-5 items-center justify-center rounded hover:bg-accent"
                      accessibilityLabel={t("Remove attachment")}
                      onPress={() =>
                        props.onAttachmentsChange(
                          props.attachments.filter((x) => x !== a),
                        )
                      }
                    >
                      <Icon name="x" size={11} />
                    </Button>
                  </View>
                ))}
              </View>
            ) : null}
            {attachmentError() ? (
              <Text class="text-xs text-warning-foreground px-1">
                {attachmentError()}
              </Text>
            ) : null}
            {dictError() ? (
              <Text class="text-xs text-warning-foreground px-1">
                {dictError()}
              </Text>
            ) : null}
            {props.draft.trim().length > MAX_PROMPT_CHARS ? (
              <Text class="text-xs text-red-600 px-1">
                {props.draft.trim().length - MAX_PROMPT_CHARS === 1
                  ? t(
                      "Prompt is %{excess} character over the %{limit}-character limit. Shorten or split it before sending.",
                      {
                        excess: (props.draft.trim().length - MAX_PROMPT_CHARS).toLocaleString(
                          locale(),
                        ),
                        limit: MAX_PROMPT_CHARS.toLocaleString(locale()),
                      },
                    )
                  : t(
                      "Prompt is %{excess} characters over the %{limit}-character limit. Shorten or split it before sending.",
                      {
                        excess: (props.draft.trim().length - MAX_PROMPT_CHARS).toLocaleString(
                          locale(),
                        ),
                        limit: MAX_PROMPT_CHARS.toLocaleString(locale()),
                      },
                    )}
              </Text>
            ) : null}
            <Input
              testID="composer-input"
              value={props.draft}
              onChange={(e) => {
                props.onDraftChange(e.value);
                menuSel.set(0);
              }}
              onKeyDown={(e) => {
                const menu = activeMenu();
                if (!menu) return;
                if (e.key === "ArrowDown") {
                  menuSel.set((menuSel() + 1) % menu.count);
                } else if (e.key === "ArrowUp") {
                  menuSel.set((menuSel() - 1 + menu.count) % menu.count);
                } else if (e.key === "Tab") {
                  pickFromMenu();
                } else if (e.key === "Escape") {
                  menuDismissedFor.set(props.draft);
                }
              }}
              onSubmit={() => send()}
              pasteMaxSize={MAX_CHAT_FILE_BYTES}
              onPaste={(e) => {
                if (e.files.length) void addAttachmentFiles(e.files);
              }}
              onFocus={() => composerFocused.set(true)}
              onBlur={() => composerFocused.set(false)}
              submitBehavior={
                props.sendShortcut === "mod-enter" ||
                (props.sendShortcut === "mod-enter-multiline" &&
                  /[\r\n]/.test(props.draft))
                  ? "newline"
                  : "submit"
              }
              multiline
              placeholder={t("Ask anything. @ files, $ skills, / commands")}
              class="text-sm leading-relaxed text-foreground min-h-7"
              style={{
                fontFamily: props.promptFontFamily,
                fontSize: props.promptFontSize,
              }}
            />
            </View>
            <View class="flex-row items-center h-8">
              {props.snapShotEnabled && props.onTakeSnapshot ? (
                <IconButton
                  icon="camera"
                  label={t("Take snapshot")}
                  onPress={() => props.onTakeSnapshot?.()}
                />
              ) : null}
              <IconButton
                icon="paperclip"
                label={t("Attach file")}
                onPress={() => {
                  void (async () => {
                    try {
                      const picked = await Picker.pickFiles({
                        multiple: true,
                        maxSize: MAX_CHAT_FILE_BYTES,
                      });
                      await addAttachmentFiles(
                        picked.flatMap((f) => (f.file ? [f.file] : [])),
                      );
                    } catch {
                      // picker unavailable/cancelled: no-op
                    }
                  })();
                }}
              />
              <View class="flex-1" />
              <View class="flex-row items-center gap-1 px-1">
                {props.lastUsage ? (
                  <Text
                    class="text-xs tabular-nums text-muted-foreground px-1"
                    accessibilityLabel={t("Context usage")}
                  >
                    {formatTokenCount(props.lastUsage.input + props.lastUsage.cacheRead) + " in · " + formatTokenCount(props.lastUsage.output) + " out"}
                  </Text>
                ) : null}
                <Popover
                  open={pickerOpen()}
                  onOpenChange={(e) => pickerOpen.set(e.open)}
                  placement="top"
                  align="end"
                  offset={8}
                  trigger={
                    <Button
                      class="flex-row items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-accent"
                      accessibilityLabel={t("Model picker")}
                    >
                  {brandIconName(props.modelSelection?.providerID ?? "") ? (
                    <Icon
                      name={brandIconName(props.modelSelection?.providerID ?? "")!}
                      size={16}
                      scheme={props.scheme ?? colorScheme()}
                    />
                  ) : (
                    <Icon name="asterisk" size={16} color="#c2410c" />
                  )}
                      <Text class="text-sm text-foreground">{props.modelLabel}</Text>
                      {props.effortLabel && props.effortDisplay !== "bars" ? (
                        <Text class="text-sm text-muted-foreground">{props.effortLabel}</Text>
                      ) : null}
                    </Button>
                  }
                >
                  <ModelPicker
                    selected={props.modelSelection}
                    scheme={props.scheme}
                    favorites={props.favorites}
                    permissionMode={props.permissionMode}
                    onSelect={(sel) => props.onSelectModel(sel)}
                    onToggleFavorite={(key) => props.onToggleFavorite(key)}
                    onPermissionMode={(mode) => props.onPermissionMode(mode)}
                    onClose={() => pickerOpen.set(false)}
                    providerInstances={props.providerInstances}
                    env={props.env}
                  />
                </Popover>
                {props.effortDisplay !== "label" && props.effortBars ? (
                  <View class="flex-row items-end gap-[3px] px-1">
                    {Array.from({ length: props.effortBars.count }, (_, i) => {
                      const bars = props.effortBars!;
                      const maxBar = 12;
                      const step = Math.max(1, Math.round(maxBar / 2 / Math.max(bars.count - 1, 1)));
                      const h = Math.max(2, maxBar - (bars.count - 1 - i) * step);
                      return (
                        <View
                          class={`w-[3px] rounded-full ${i < bars.filled ? "bg-foreground/70" : "bg-foreground/25"}`}
                          style={{ height: h }}
                        />
                      );
                    })}
                  </View>
                ) : null}
              </View>
              <IconButton
                icon="mic"
                label={dictating() ? t("Stop dictation") : t("Dictate")}
                color={dictating() ? "#dc2626" : undefined}
                onPress={micPress}
                onPressDown={micPressDown}
                onPressUp={micPressUp}
              />
              <View class="flex-row items-center gap-1.5">
                <Button
                  class={`size-8 items-center justify-center rounded-full ${
                    props.draft.trim().length > 0 || props.attachments.length > 0
                      ? "bg-primary"
                      : "bg-foreground/12"
                  }`}
                  accessibilityLabel={t("Send message")}
                  onPress={() => {
                    if (stopPhase() === "landed") return;
                    send();
                  }}
                >
                  <Icon
                    name="arrow-up"
                    size={14}
                    color={props.draft.trim().length > 0 || props.attachments.length > 0 ? "#ffffff" : "#8e8e93"}
                  />
                </Button>
                {props.thread.status === "running" ? (
                  <Button
                  class="size-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: "#ef4444" }}
                  accessibilityLabel={stopPhase() === "pending" ? t("Stopping") : t("Stop generation")}
                  tooltip={stopPhase() === "pending" ? t("Stopping…") : t("Interrupt")}
                  disabled={stopPhase() === "pending"}
                  onPress={() => {
                    if (stopPhase() === "pending") return;
                    stopPhase.set("pending");
                    armStopTimer("pending");
                    props.onStop();
                  }}
                >
                  <Icon name="stop-square" size={12} />
                </Button>
                ) : null}
              </View>
            </View>
          </View>
          {props.thread.messages.length === 0 || props.composerContext ? (
          <View class="flex-row items-center gap-1 px-1 pt-1">
            {stripIsScratch() ? null : workspaceLocked() ? (
              <View
                class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5"
                tooltip={props.workspacePath ?? undefined}
              >
                <Icon name={workspaceIcon()} size={12} />
                <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                  {lockedWorkspaceLabel()}
                </Text>
              </View>
            ) : props.onEnvModeChange ? (
              <Menu
                trigger={
                  <View
                    class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent"
                    accessibilityLabel={t("Workspace")}
                    tooltip={workspaceLabel()}
                  >
                    <Icon name={workspaceIcon()} size={12} />
                    <Text class="text-xs text-muted-foreground">{workspaceLabel()}</Text>
                  </View>
                }
                popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-lg"
              >
                <Text class="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                  {t("Workspace")}
                </Text>
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => props.onEnvModeChange!("local")}
                >
                  <Icon name={props.workspacePath ? "folder-git" : "folder"} size={12} />
                  <Text class="flex-1">
                    {props.workspacePath ? t("Current worktree") : t("Current checkout")}
                  </Text>
                  {(props.thread.envMode ?? "local") === "local" ? (
                    <Icon name="check" size={12} />
                  ) : null}
                </MenuItem>
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => props.onEnvModeChange!("worktree")}
                >
                  <Icon name="folder-git-2" size={12} />
                  <Text class="flex-1">{t("New worktree")}</Text>
                  {(props.thread.envMode ?? "local") === "worktree" ? (
                    <Icon name="check" size={12} />
                  ) : null}
                </MenuItem>
                {props.previousWorktreeLabel && props.onUsePreviousWorktree ? (
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => props.onUsePreviousWorktree!()}
                  >
                    <Icon name="folder-git" size={12} />
                    <Text class="flex-1">{props.previousWorktreeLabel}</Text>
                  </MenuItem>
                ) : null}
              </Menu>
            ) : (
              <View class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5">
                <Icon name={workspaceIcon()} size={12} />
                <Text class="text-xs text-muted-foreground">{workspaceLabel()}</Text>
              </View>
            )}
            <View class="flex-1" />
            {props.composerContext ? (
              <Button
                class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent"
                accessibilityLabel={t("Open diff")}
                onPress={props.onOpenDiff}
              >
                <Icon name="file-diff" size={12} />
                <Text class="text-xs font-medium tabular-nums" style={{ color: "#16a34a" }}>
                  +{diffStats(props.diffText).additions}
                </Text>
                <Text class="text-xs font-medium tabular-nums" style={{ color: "#dc2626" }}>
                  -{diffStats(props.diffText).deletions}
                </Text>
              </Button>
            ) : null}
            {stripIsScratch() ? null : props.onSelectBranch ? (
              <Menu
                trigger={
                  <View
                    class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent"
                    accessibilityLabel={t("Branch: %{branch}", {
                      branch: stripBranchLabel() || t("(detached HEAD)"),
                    })}
                  >
                    <Icon name="git-branch" size={12} />
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {stripBranchLabel() || t("(detached HEAD)")}
                    </Text>
                  </View>
                }
                placement="top"
                align="end"
                onOpenChange={(event: { open: boolean }) => {
                  if (event.open) {
                    branchQuery.set("");
                    props.onLoadBranches?.();
                  }
                }}
                popupClass="w-80 rounded-lg bg-popover border border-border p-1 shadow-lg"
              >
                <View class="px-1.5 py-1">
                  <Input
                    value={branchQuery()}
                    onChange={(e) => branchQuery.set(e.value)}
                    placeholder={t("Search branches")}
                    accessibilityLabel={t("Search branches")}
                    class="h-7 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
                  />
                </View>
                {props.branchesLoading ? (
                  <MenuItem disabled class="px-2.5 py-1.5">
                    <Text class="text-sm text-muted-foreground">{t("Loading branches…")}</Text>
                  </MenuItem>
                ) : props.branchesError ? (
                  <MenuItem disabled class="px-2.5 py-1.5">
                    <Text class="text-sm text-muted-foreground">{props.branchesError}</Text>
                  </MenuItem>
                ) : (
                  <>
                    {filterBranches(props.branches ?? [], branchQuery()).map((branch) => (
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        accessibilityLabel={branch.name}
                        onSelect={() => props.onSelectBranch!(branch.name)}
                      >
                        <Icon name="git-branch" size={13} />
                        <Text class="flex-1" style={{ numberOfLines: 1 }}>
                          {branch.name}
                        </Text>
                        {branch.current || branch.name === props.thread.branch ? (
                          <Icon name="check" size={13} />
                        ) : null}
                      </MenuItem>
                    ))}
                    {branchNameProblem(branchQuery()) === null &&
                    !(props.branches ?? []).some(
                      (b) => b.name === branchQuery().trim(),
                    ) ? (
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        accessibilityLabel={t("Create branch") + ": " + branchQuery().trim()}
                        onSelect={() => props.onSelectBranch!(branchQuery().trim(), true)}
                      >
                        <Icon name="git-branch-plus" size={13} />
                        <Text class="flex-1" style={{ numberOfLines: 1 }}>
                          {t("Create branch")}: {branchQuery().trim()}
                        </Text>
                      </MenuItem>
                    ) : null}
                  </>
                )}
              </Menu>
            ) : props.thread.branch ? (
              <View class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5">
                <Icon name="git-branch" size={12} />
                <Text class="text-xs text-muted-foreground">{props.thread.branch}</Text>
              </View>
            ) : null}
            <Menu
              trigger={
                <View
                  class="flex-row items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent"
                  accessibilityLabel={t("Permissions: %{label}", {
                    label: t(PERMISSION_MODE_LABELS[props.permissionMode]),
                  })}
                  tooltip={t("Permissions")}
                >
                  <Icon name={PERMISSION_MODE_META[props.permissionMode].icon} size={12} />
                  <Text class="text-xs text-muted-foreground">
                    {t(PERMISSION_MODE_LABELS[props.permissionMode])}
                  </Text>
                </View>
              }
              placement="top"
              align="end"
              popupClass="w-72 rounded-lg bg-popover border border-border p-1 shadow-lg"
            >
              <View class="gap-1.5 px-2 py-1.5">
                <Text class="text-xs font-medium text-muted-foreground">{t("Permissions")}</Text>
                <View class="flex-row rounded-lg bg-accent p-0.5">
                  {(["supervised", "auto-edits", "auto", "full"] as PermissionMode[]).map(
                    (mode) => (
                      <MenuItem
                        class={
                          "h-6 flex-1 items-center justify-center rounded-md " +
                          (mode === props.permissionMode
                            ? "bg-background text-foreground"
                            : "text-muted-foreground")
                        }
                        accessibilityLabel={t(PERMISSION_MODE_LABELS[mode])}
                        onSelect={() => props.onPermissionMode(mode)}
                      >
                        <Icon name={PERMISSION_MODE_META[mode].icon} size={14} />
                      </MenuItem>
                    ),
                  )}
                </View>
                <Text class="text-sm font-medium text-foreground">
                  {t(PERMISSION_MODE_LABELS[props.permissionMode])}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {t(PERMISSION_MODE_META[props.permissionMode].description)}
                </Text>
              </View>
            </Menu>
          </View>
          ) : null}
        </View>
      </View>
  );
  return (
    <View class="flex-1 bg-background">
      <View class={`h-[52px] flex-row items-center gap-2 ${props.sidebarCollapsed ? "pl-[76px] pr-3" : "px-3"} border-b border-border/50`}>
        {props.sidebarCollapsed && props.onExpandSidebar ? (
          <IconButton
            icon="panel-left"
            label={t("Toggle sidebar")}
            onPress={props.onExpandSidebar}
          />
        ) : null}
        <View
          class="size-3.5 items-center justify-center rounded-[3.5px] shrink-0"
          style={{
            backgroundColor: projectMonogramStyle(
              props.project.name,
              props.scheme ?? colorScheme(),
            ).bg,
          }}
        >
          <Text
            class="font-mono text-[8px] font-bold leading-none"
            style={{
              color: projectMonogramStyle(
                props.project.name,
                props.scheme ?? colorScheme(),
              ).fg,
            }}
          >
            {projectMonogramStyle(props.project.name, props.scheme ?? colorScheme()).text}
          </Text>
        </View>
        <Text class="text-sm font-medium text-muted-foreground">{props.project.name}</Text>
        <Text class="text-sm text-muted-foreground">/</Text>
        <Text class="flex-1 text-sm font-medium text-foreground">
          {props.thread.title}
        </Text>
        <Menu
          trigger={
            <View
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Run commands")}
            >
              <Icon name="play" size={16} />
            </View>
          }
          popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-lg"
        >
          {(props.projectActions ?? []).map((a) => (
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => props.onRunProjectAction?.(a)}
            >
              <Icon name={PROJECT_ACTION_ICON_NAMES[a.icon ?? "play"]} size={14} />
              <Text class="flex-1 text-sm text-foreground">{a.name || a.command}</Text>
              {a.keybinding ? (
                <Text class="text-[11px] font-mono text-muted-foreground">{a.keybinding}</Text>
              ) : null}
            </MenuItem>
          ))}
          <MenuItem
            class={`flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent ${
              (props.projectActions ?? []).length > 0 ? "border-t border-border/60 mt-1 pt-2" : ""
            }`}
            onSelect={() => toggleTerminal()}
          >
            <Icon name="terminal" size={14} />
            <Text class="text-sm text-foreground">{t("Open terminal")}</Text>
          </MenuItem>
          {props.onOpenProjectActions ? (
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => props.onOpenProjectActions?.()}
            >
              <Icon name="settings" size={14} />
              <Text class="text-sm text-foreground">{t("Manage actions")}</Text>
            </MenuItem>
          ) : null}
        </Menu>
        <Button
          class={`size-8 items-center justify-center rounded-md hover:bg-accent ${
            props.threadPanelOpen ? "bg-accent" : ""
          }`}
          accessibilityLabel={t("Toggle thread details")}
          onPress={props.onToggleDetails}
        >
          <Icon name="square-menu" size={16} />
        </Button>
        <IconButton
          icon="panel-bottom"
          label={t("Toggle terminal drawer")}
          onPress={() => toggleTerminal()}
        />
        <IconButton
          icon="panel-right"
          label={t("Toggle right panel")}
          onPress={props.onToggleRightPanel}
        />
      </View>
      {props.thread.messages.length === 0 ? (
        <View class="flex-1 items-center justify-center px-6">
          <View class="w-full gap-5" style={{ maxWidth: props.chatMaxWidth }}>
            <View class="items-center gap-2">
              {props.project.id === SCRATCH_PROJECT_ID ? (
                <>
                  <Text class="text-[28px] font-medium text-foreground text-center">
                    {t("What should we work on?")}
                  </Text>
                  <Text class="text-sm text-muted-foreground">{t("No project")}</Text>
                </>
              ) : (
                <>
                  <Text class="text-[28px] font-medium text-foreground text-center">
                    {t("What should we build in %{project}?", {
                      project: props.project.name,
                    })}
                  </Text>
                  {props.onStartWithoutProject ? (
                    <Button
                      accessibilityLabel={t("or start without a project")}
                      onPress={props.onStartWithoutProject}
                    >
                      <Text class="text-sm text-muted-foreground">
                        {t("or start without a project")}
                      </Text>
                    </Button>
                  ) : (
                    <Text class="text-sm text-muted-foreground">
                      {t("or start without a project")}
                    </Text>
                  )}
                </>
              )}
            </View>
{composerBlock}
          </View>
        </View>
      ) : (
        <>
      <View selectable class="flex-1" style={{ position: "relative" }}>
      <View accessibilityLiveRegion="polite" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}>
        <Text>{srStatusText()}</Text>
      </View>
      <View accessibilityLiveRegion="polite" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}>
        <Text>{srDetailText()}</Text>
      </View>
      {threadFindOpen() ? (
        <View
          style={{
            position: "absolute",
            top: 10,
            right: 20,
            zIndex: 25,
          }}
          class="flex-row items-center gap-1.5 rounded-xl border border-border bg-popover px-2.5 py-1.5 shadow-md"
        >
          <Icon name="search" size={13} />
          <Input
            testID="thread-find-input"
            value={threadFindQuery()}
            onChange={(e) => {
              threadFindQuery.set(e.value);
              threadFindIndex.set(0);
            }}
            onSubmit={() => stepThreadFind(1)}
            placeholder={t("Find in thread")}
            class="h-6 w-44 text-xs"
          />
          {threadFindQuery().trim() ? (
            <Text class="text-[11px] text-muted-foreground tabular-nums px-1">
              {threadFindMatches().length > 0
                ? `${Math.min(threadFindIndex(), threadFindMatches().length - 1) + 1}/${threadFindMatches().length}`
                : t("No matches")}
            </Text>
          ) : null}
          <Button
            class="size-6 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Previous match")}
            onPress={() => stepThreadFind(-1)}
          >
            <Icon name="chevron-up" size={13} />
          </Button>
          <Button
            class="size-6 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Next match")}
            onPress={() => stepThreadFind(1)}
          >
            <Icon name="chevron-down" size={13} />
          </Button>
          <Button
            class="size-6 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Close")}
            onPress={() => {
              threadFindOpen.set(false);
              props.onFindOpenChange?.(false);
              threadFindQuery.set("");
              threadFindIndex.set(0);
            }}
          >
            <Icon name="x" size={13} />
          </Button>
        </View>
      ) : null}
      <List
        class="flex-1 w-full"
        contentClass="px-6 py-6"
        // The list itself spans the full pane so its scrollbar sits at
        // the pane's right edge (original ScrollArea is size-full);
        // the chat column width is applied per row below instead.
        // Scrollbar look comes from the global Scrollbar.setTheme in
        // App.tsx (thin light-gray, unified), not a per-view theme.
        each={visibleMessages()}
        initialScrollAtEnd
        maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 80 }}
        keyExtractor={(item) => item.id}
        footer={
          props.thread.messages.some((x) => x.role === "assistant") && props.thread.changedFiles ? (
            <View
              class="px-6 pb-6"
              style={{
                width: "100%",
                maxWidth: props.chatMaxWidth,
                alignSelf: "center",
              }}
            >
              <ChangedFilesCard
                changed={props.thread.changedFiles}
                onOpenDiff={props.onOpenDiff}
              />
            </View>
          ) : undefined
        }
      >
        {(item, index) => (
          // Read item()/index() at every use site: the row function runs
          // once per recycled cell, and the accessors change on reuse.
          // The branch ternary must stay inside this wrapper View: as the
          // root expression it is fixed at cell creation and recycled
          // cells keep rendering the wrong branch.
          // Row shapes mirror the original timeline: user messages are
          // bg-message bubbles (TimelineUserMessageRow), assistant rows
          // are bare markdown with a meta row (TimelineAssistantRows),
          // and tool/reasoning/approval entries are WorkLog rows
          // (WorkLog.tsx) with details indented 28px (ms-7).
          <View
            class={
              "group " +
              (threadFindOpen() && threadFindMatches().includes(item().id)
                ? threadFindMatches()[
                    Math.min(threadFindIndex(), Math.max(0, threadFindMatches().length - 1))
                  ] === item().id
                  ? "rounded-xl bg-accent/50 px-1.5"
                  : "rounded-xl bg-accent/25 px-1.5"
                : "")
            }
            style={{
              width: "100%",
              maxWidth: props.chatMaxWidth,
              alignSelf: "center",
            }}
          >
            {item().role === "approval" ? (
            <View class="pb-2">
              <View class="gap-2.5 rounded-xl border border-border/60 bg-card p-3">
                <View class="flex-row items-start gap-2">
                  <Icon name="shield" size={16} color={token("warning")} />
                  <Text class="flex-1 text-sm font-medium text-foreground">
                    {["bash", "shell", "execute"].includes(
                      (item().permissionType ?? "").toLowerCase(),
                    )
                      ? t("Command approval")
                      : ["edit", "write"].includes(
                            (item().permissionType ?? "").toLowerCase(),
                          )
                        ? t("File change approval")
                        : (item().permissionType ?? "").toLowerCase() === "read"
                          ? t("File read approval")
                          : t("App permission approval")}
                  </Text>
                </View>
                <View class="rounded-lg border border-border bg-background px-2.5 py-2">
                  <Text
                    class="text-xs font-mono leading-5 text-foreground"
                    style={{ userSelect: "text" }}
                  >
                    {(item().patterns ?? []).join("\n") || item().label || ""}
                  </Text>
                </View>
                {item().approvalState === "once" ||
                item().approvalState === "session" ||
                item().approvalState === "reject" ||
                item().approvalState === "cancel" ||
                item().approvalState === "expired" ? (
                  <View class="flex-row items-center gap-1.5">
                    <Icon
                      name={item().approvalState === "reject" || item().approvalState === "expired" || item().approvalState === "cancel" ? "x" : "circle-check"}
                      size={14}
                      color={item().approvalState === "reject" ? "#dc2626" : item().approvalState === "expired" || item().approvalState === "cancel" ? "#8e8e93" : "#16a34a"}
                    />
                    <Text class="text-xs text-muted-foreground">
                      {item().approvalState === "expired"
                        ? t("Expired")
                        : item().approvalState === "reject"
                          ? t("Declined")
                          : item().approvalState === "cancel"
                            ? t("Cancelled")
                            : item().approvalState === "session"
                              ? t("Approved for session")
                              : t("Approved once")}
                    </Text>
                  </View>
                ) : (
                  <View class="flex-row flex-wrap items-center justify-end gap-2">
                    <Button
                      class="h-8 px-3 rounded-md border border-border items-center justify-center hover:bg-accent"
                      accessibilityLabel={t("Decline")}
                      onPress={() => props.onApprovalReply(item().id, "reject")}
                    >
                      <Text class="text-sm text-foreground">{t("Decline")}</Text>
                    </Button>
                    <Menu
                      trigger={
                        <View
                          class="size-8 items-center justify-center rounded-md border border-border hover:bg-accent"
                          accessibilityLabel={t("More approval options")}
                          tooltip={t("More approval options")}
                        >
                          <Icon name="ellipsis" size={14} />
                        </View>
                      }
                      popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
                    >
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        onSelect={() => props.onApprovalReply(item().id, "cancel")}
                      >
                        <Text>{t("Cancel")}</Text>
                      </MenuItem>
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        onSelect={() => props.onApprovalReply(item().id, "session")}
                      >
                        <Text>{t("Always allow this session")}</Text>
                      </MenuItem>
                    </Menu>
                    <Button
                      class="h-8 px-3 rounded-md bg-primary items-center justify-center"
                      accessibilityLabel={t("Approve")}
                      onPress={() => props.onApprovalReply(item().id, "once")}
                    >
                      <Text class="text-sm font-medium text-primary-foreground">{t("Approve")}</Text>
                    </Button>
                  </View>
                )}
              </View>
            </View>
          ) : item().role === "reasoning" ? (
            <View class="pb-1">
              {item().turnStartedAt
                ? turnHeader(
                    item().turnStartedAt!,
                    item().durationMs,
                    item().stopped,
                    nowTick(),
                  )
                : null}
              <Button
                class="w-full flex-row items-center gap-1.5 min-h-6 px-0.5 rounded-md"
                accessibilityLabel={
                  item().expanded
                    ? item().active
                      ? t("Thinking")
                      : t("Thought")
                    : thoughtPreviewLine(item().text) ||
                      (item().active ? t("Thinking") : t("Thought"))
                }
                onPress={() => props.onToggleExpand(item().id)}
              >
                <View class="w-6 shrink-0 items-center justify-center">
                  <Icon name="brain" size={16} />
                </View>
                <Text class="flex-1 text-sm text-muted-foreground">
                  {item().expanded
                    ? item().active
                      ? t("Thinking")
                      : t("Thought")
                    : thoughtPreviewLine(item().text) ||
                      (item().active ? t("Thinking") : t("Thought"))}
                </Text>
              </Button>
              {item().expanded && item().text ? (
                <View style={{ marginLeft: 28 }} class="pt-1 pb-1">
                  <TextView
                    markdown={item().text}
                    selectable
                    options={{ math: props.renderMath, streaming: true }}
                    codeBlockActions={[{ id: "copy" }]}
                    onLinkPress={(e) => openMarkdownLink(e.url)}
                    onImagePress={(e) => expandImageSrc(e.image.src, e.image.alt)}
                    classes={{
                      root: "text-sm leading-relaxed text-muted-foreground",
                      heading: "font-semibold text-foreground",
                      heading1: "text-xl leading-snug",
                      heading2: "text-lg leading-snug",
                      heading3: "text-base leading-snug",
                      heading4: "text-sm leading-snug",
                      heading5: "text-sm leading-snug",
                      heading6: "text-sm leading-snug text-muted-foreground",
                    }}
                    styles={{
                      code: {
                        fontFamily: props.codeFontFamily,
                        fontSize: props.codeFontSize,
                      },
                      codeBlockCode: {
                        fontFamily: props.codeFontFamily,
                        fontSize: props.codeFontSize,
                      },
                    }}
                  />
                </View>
              ) : null}
            </View>
          ) : item().role === "user" ? (
            <View class={groupedWithNext(index) ? "pb-1" : "pb-5"}>
              <View class="flex-col items-end gap-1">
                {userSnapshots(item()).length ? (
                  <View class="max-w-[80%] flex-row flex-wrap justify-end gap-1 pb-1">
                    {userSnapshots(item()).map((a) => (
                      <View
                        class="w-[208px] h-[112px] rounded-lg border border-border/80 overflow-hidden bg-card"
                        onPress={() => {
                          const imgs = userSnapshots(item());
                          openExpandedPreview(imgs, imgs.indexOf(a));
                        }}
                      >
                        <Image
                          src={a.dataUrl}
                          accessibilityLabel={a.name}
                          style={{ width: 208, height: 112 }}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
                {userMediaImages(item()).length ? (
                  <View class="max-w-[80%] flex-row flex-wrap justify-end gap-1 pb-1">
                    {userMediaImages(item()).map((a) => (
                      <Image
                        src={a.dataUrl}
                        accessibilityLabel={a.name}
                        style={{ width: 180, borderRadius: 12 }}
                        onPress={() => {
                          const imgs = userMediaImages(item());
                          openExpandedPreview(imgs, imgs.indexOf(a));
                        }}
                      />
                    ))}
                  </View>
                ) : null}
                {userFileCardsOnly(item()) ? (
                  <View class="flex-col items-end gap-1">
                    {userFiles(item()).map((a) => (
                      <View class="flex-row items-center gap-3 w-64 max-w-full rounded-2xl bg-message py-2 px-2">
                        <View class="size-9 shrink-0 items-center justify-center rounded-lg bg-background/60">
                          <Icon name={attachmentKindIcon(a)} size={18} />
                        </View>
                        <View class="flex-1 min-w-0">
                          <Text
                            class="text-sm font-medium text-message-foreground"
                            style={{ numberOfLines: 1 }}
                          >
                            {a.name}
                          </Text>
                          <Text class="text-xs text-muted-foreground tabular-nums">
                            {attachmentExtension(a.name) + " \u00b7 " + formatAttachmentBytes(a.size)}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
                {(item().text || userFiles(item()).length) && !userFileCardsOnly(item()) ? (
                  <View
                    class={`max-w-[80%] rounded-2xl bg-message px-3 py-3 ${
                      userImages(item()).length || groupedWithPrevious(index)
                        ? "rounded-tr-md"
                        : ""
                    }${groupedWithNext(index) ? " rounded-br-md" : ""}`}
                  >
                    {userFiles(item()).length ? (
                      <View class="flex-col gap-1 pb-2">
                        {userFiles(item()).map((a) => (
                          <View class="flex-row items-center gap-2 py-1">
                            <Icon name={attachmentKindIcon(a)} size={16} />
                            <Text class="flex-1 text-sm text-message-foreground">{a.name}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {item().text ? (
                      <View
                        style={
                          !expandedUserIds()[item().id] &&
                          (item().text.split("\n").length > 8 || item().text.length > 700)
                            ? { maxHeight: 176, overflow: "hidden" as const }
                            : undefined
                        }
                      >
                        <TextView
                          markdown={item().text}
                          selectable
                          options={{ preserveLineBreaks: true }}
                          classes={{ root: "text-sm leading-relaxed text-message-foreground" }}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
                {item().text &&
                (item().text.split("\n").length > 8 || item().text.length > 700) ? (
                  <View class="flex-row justify-end pt-1">
                    <Button
                      class="h-6 px-2 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={
                        expandedUserIds()[item().id] ? t("Show less") : t("Show full message")
                      }
                      onPress={() =>
                        expandedUserIds.set({
                          ...expandedUserIds(),
                          [item().id]: !expandedUserIds()[item().id],
                        })
                      }
                    >
                      <Text class="text-xs text-muted-foreground">
                        {expandedUserIds()[item().id]
                          ? t("Show less")
                          : t("Show full message")}
                      </Text>
                    </Button>
                  </View>
                ) : null}
                {hasMessageTime(item()) || item().text ? (
                  <View class="flex-row items-center justify-end gap-1.5 pt-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    {item().text && props.onEditFromHere ? (
                      <Button
                        class="size-6 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Edit from here")}
                        tooltip={t("Edit from here")}
                        onPress={() => props.onEditFromHere?.(item().id)}
                      >
                        <Icon name="pencil" size={13} />
                      </Button>
                    ) : null}
                    {item().text ? (
                      <Button
                        class="size-6 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={copiedId() === item().id ? t("Copied") : t("Copy message")}
                        onPress={() => copyMessageText(item().id, item().text)}
                      >
                        <Icon
                          name={copiedId() === item().id ? "check" : "copy"}
                          size={13}
                          color={copiedId() === item().id ? "#16a34a" : undefined}
                        />
                      </Button>
                    ) : null}
                    {hasMessageTime(item()) ? (
                      <Text class="text-xs text-muted-foreground tabular-nums">{messageTimeLabel(item())}</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          ) : item().role === "tool" ? (
            <View class="pb-1">
              {toolRunAt(visibleMessages(), index()) &&
              toolRunAt(visibleMessages(), index())!.firstId ===
                item().id ? (
                <Button
                  class="w-full flex-row items-center gap-1.5 min-h-6 px-0.5 rounded-md"
                  accessibilityLabel={
                    toolGroupLabel(
                      toolRunAt(visibleMessages(), index())!.children,
                    ).label
                  }
                  onPress={() =>
                    toggleToolGroup(
                      toolRunAt(visibleMessages(), index())!.firstId,
                    )
                  }
                >
                  <View class="w-6 shrink-0 items-center justify-center">
                    <Icon
                      name={
                        toolGroupLabel(
                          toolRunAt(visibleMessages(), index())!.children,
                        ).icon
                      }
                      size={16}
                    />
                  </View>
                  <Text class="flex-1 text-sm text-muted-foreground">
                    {
                      toolGroupLabel(
                        toolRunAt(visibleMessages(), index())!.children,
                      ).label
                    }
                  </Text>
                </Button>
              ) : null}
              {!toolRunAt(visibleMessages(), index()) ||
              expandedToolGroups()[
                toolRunAt(visibleMessages(), index())!.firstId
              ]
                ? renderToolRow(item())
                : null}
            </View>
          ) : (
            <View class="px-1 pt-0.5 pb-5">
              {item().turnStartedAt
                ? turnHeader(
                    item().turnStartedAt!,
                    item().durationMs,
                    item().stopped,
                    nowTick(),
                  )
                : item().role === "assistant" &&
                  index() ===
                    visibleMessages().findIndex(
                      (x) => x.role === "assistant",
                    ) &&
                  props.thread.activityLabel ? (
                <View class="flex-row items-center gap-1 pb-2">
                  <Text class="text-sm text-muted-foreground">
                    {props.thread.activityLabel}
                  </Text>
                  <Icon name="chevron-right" size={14} />
                </View>
              ) : null}
              {item().text.trim() || item().active ? (
              <TextView
                markdown={item().text}
                selectable
                options={{ math: props.renderMath, streaming: true }}
                streamingCaret={
                  item().active ? <View class="w-2 h-4 bg-primary rounded-sm" /> : undefined
                }
                codeBlockActions={[{ id: "copy" }]}
                onLinkPress={(e) => openMarkdownLink(e.url)}
                onImagePress={(e) => expandImageSrc(e.image.src, e.image.alt)}
                classes={{
                  root: "text-sm leading-relaxed text-foreground/90",
                  heading: "font-semibold text-foreground",
                  heading1: "text-xl leading-snug",
                  heading2: "text-lg leading-snug",
                  heading3: "text-base leading-snug",
                  heading4: "text-sm leading-snug",
                  heading5: "text-sm leading-snug",
                  heading6: "text-sm leading-snug text-muted-foreground",
                }}
                styles={{
                  code: {
                    fontFamily: props.codeFontFamily,
                    fontSize: props.codeFontSize,
                  },
                  codeBlockCode: {
                    fontFamily: props.codeFontFamily,
                    fontSize: props.codeFontSize,
                  },
                }}
              />
              ) : (
                <Text class="text-sm text-muted-foreground">{t("(empty response)")}</Text>
              )}
              {hasMessageTime(item()) ? (
                <View class="flex-row items-center gap-1 pt-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={copiedId() === item().id ? t("Copied") : t("Copy message")}
                    onPress={() => copyMessageText(item().id, item().text)}
                  >
                    <Icon
                      name={copiedId() === item().id ? "check" : "copy"}
                      size={13}
                      color={copiedId() === item().id ? "#16a34a" : undefined}
                    />
                  </Button>
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Fork from this response")}
                    tooltip={t("Fork from this response")}
                    onPress={() => props.onFork(item().id)}
                  >
                    <Icon name="git-fork" size={13} />
                  </Button>
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Undo")}
                    onPress={() => props.onUndo(item().id)}
                  >
                    <Icon name="undo-2" size={13} />
                  </Button>
                  {!item().active ? (
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={speakingId() === item().id ? t("Stop reading") : t("Read aloud")}
                    onPress={() => {
                      if (speakingId() === item().id) {
                        stopSpeaking();
                        speakingId.set(null);
                      } else if (
                        speakText(item().text, {
                          voice: props.readAloudVoice,
                          speed: props.readAloudSpeed,
                          skipCodeBlocks: props.readAloudSkipCodeBlocks,
                        })
                      ) {
                        speakingId.set(item().id);
                      }
                    }}
                  >
                    <Icon name={speakingId() === item().id ? "stop-square" : "play"} size={13} />
                  </Button>
                  ) : null}
                  <View
                    tooltip={
                      item().createdAt != null || item().updatedAt != null
                        ? formatDateTimeTimestamp(
                            item().updatedAt ?? item().createdAt ?? 0,
                            props.timestampFormat ?? "locale",
                          )
                        : undefined
                    }
                  >
                    <Text class="text-xs text-muted-foreground tabular-nums pl-1">
                      {messageTimeLabel(item())}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
            )}
          </View>
        )}
      </List>
      </View>
          {composerBlock}
        </>
      )}
      {terminalOpen() ? (
        // Bottom drawer under the composer, full pane width
        // (original ThreadTerminalDrawer: default height 280,
        // no centered column, no border box).
        <View
          testID="terminal-drawer"
          class="border-t border-border"
          style={{ height: drawerHeight(), position: "relative" }}
          onFocusIn={() => terminalFocus.set(true)}
          onFocusOut={() => terminalFocus.set(false)}
        >
          <View
            class="h-[6px]"
            style={{ cursor: "row-resize" }}
            accessibilityLabel={t("Resize panel")}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              dragState = { startY: e.pageY, startH: drawerHeight() };
            }}
            onResponderMove={(e) => {
              if (dragState) {
                drawerHeight.set(
                  clampDrawer(dragState.startH - (e.pageY - dragState.startY)),
                );
              }
            }}
            onResponderRelease={() => {
              if (dragState) {
                dragState = null;
                void Storage.setItem(
                  "t1code-nsh.terminalHeight.v1",
                  String(drawerHeight()),
                ).catch(() => {});
              }
            }}
            onResponderTerminate={() => {
              dragState = null;
            }}
          />
          <View class="flex-1 min-h-0 flex-row">
<View
            class={`flex-1 min-h-0 ${
              paneStateOf(props.thread.id).orientation === "column"
                ? "flex-col"
                : "flex-row"
            }`}
            onLayout={({ bounds }) => {
              const extent =
                paneStateOf(props.thread.id).orientation === "column"
                  ? bounds.size.height
                  : bounds.size.width;
              if (extent > 0 && extent !== paneExtent()) paneExtent.set(extent);
            }}
          >
            {paneStateOf(props.thread.id).ids.map((id, paneIndex) => [
              paneIndex > 0 ? (
                <View
                  class={
                    paneStateOf(props.thread.id).orientation === "column"
                      ? "h-[5px] shrink-0 bg-transparent"
                      : "w-[5px] shrink-0 bg-transparent"
                  }
                  style={{
                    cursor:
                      paneStateOf(props.thread.id).orientation === "column"
                        ? "row-resize"
                        : "col-resize",
                  }}
                  accessibilityLabel={t("Resize terminal pane")}
                  onStartShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={(e) => {
                    paneDrag = {
                      start:
                        paneStateOf(props.thread.id).orientation === "column"
                          ? e.pageY
                          : e.pageX,
                      sizes: [...paneSizesOf(props.thread.id)],
                      // The measured split extent; a sane fallback when the
                      // container has not reported its layout yet.
                      extent: paneExtent() > 0 ? paneExtent() : 400,
                    };
                  }}
                  onResponderMove={(e) => {
                    if (!paneDrag || paneDrag.extent <= 0) return;
                    const tid = props.thread.id;
                    const pos =
                      paneStateOf(tid).orientation === "column" ? e.pageY : e.pageX;
                    const delta = (pos - paneDrag.start) / paneDrag.extent;
                    const sizes = [...paneDrag.sizes];
                    const before = sizes[paneIndex - 1] ?? 0;
                    const after = sizes[paneIndex] ?? 0;
                    const total = before + after;
                    if (total <= 0) return;
                    const nextBefore = Math.min(
                      total - 0.1,
                      Math.max(0.1, before + delta * total),
                    );
                    sizes[paneIndex - 1] = nextBefore;
                    sizes[paneIndex] = total - nextBefore;
                    setPaneState(tid, { ...paneStateOf(tid), sizes });
                  }}
                  onResponderRelease={() => {
                    paneDrag = null;
                  }}
                >
                  <View
                    class={
                      paneStateOf(props.thread.id).orientation === "column"
                        ? "w-full h-px bg-border"
                        : "h-full w-px bg-border"
                    }
                  />
                </View>
              ) : null,
              <View
                testID="terminal-pane"
                class="min-w-0 min-h-0"
                style={{ flexGrow: paneSizesOf(props.thread.id)[paneIndex] ?? 1, flexBasis: 0 }}
                onPress={() => {
                  const tid = props.thread.id;
                  const cur = paneStateOf(tid);
                  if (cur.active !== id) {
                    setPaneState(tid, { ...cur, active: id });
                  }
                }}
              >
                <TerminalPane
                  note="Shell in a PTY (python broker) — resize follows the pane"
                  fontFamily={props.terminalFontFamily}
                  fontSize={props.terminalFontSize}
                  cwd={props.workspacePath ?? props.project.path}
                  env={props.env}
                  toolbar={false}
                  active={id === paneStateOf(props.thread.id).active}
                  sessionKey={drawerTerminalSessionKey(props.thread.id, id)}
                  label={terminalTabLabel(
                    terminalTitleByPane()[id],
                    getTerminalLabel(id),
                  )}
                  onTitle={(title) =>
                    terminalTitleByPane.set({ ...terminalTitleByPane(), [id]: title })
                  }
                />
              </View>,
            ])}
          </View>
            {hasTerminalSidebar() ? (
              <View class="w-36 border-l border-border/70 bg-muted/10 flex-col">
                <View class="h-[22px] flex-row items-center justify-end border-b border-border/70">
                  <Button
                    class="h-full px-1 items-center justify-center hover:bg-accent/70"
                    accessibilityLabel={t("Split Terminal Horizontally")}
                    onPress={() => addPane("row")}
                  >
                    <Icon name="square-split-horizontal" size={12} />
                  </Button>
                  <View class="w-px h-full bg-border/70" />
                  <Button
                    class="h-full px-1 items-center justify-center hover:bg-accent/70"
                    accessibilityLabel={t("Split Terminal Vertically")}
                    onPress={() => addPane("column")}
                  >
                    <Icon name="square-split-vertical" size={12} />
                  </Button>
                  <View class="w-px h-full bg-border/70" />
                  <Button
                    class="h-full px-1 items-center justify-center hover:bg-accent/70"
                    accessibilityLabel={t("New Terminal")}
                    onPress={() => addGroup()}
                  >
                    <Icon name="plus" size={12} />
                  </Button>
                  <View class="w-px h-full bg-border/70" />
                  <Button
                    class="h-full px-1 items-center justify-center hover:bg-accent/70"
                    accessibilityLabel={t("Close Terminal")}
                    onPress={closeActivePane}
                  >
                    <Icon name="trash-2" size={12} />
                  </Button>
                </View>
                <Scroll class="flex-1">
                  <View class="px-1 py-1 gap-0.5">
                    {groupsOf(props.thread.id).groups.map((group, gi) => (
                      <View class="gap-0.5 pb-0.5">
                        {showGroupHeaders() ? (
                          <Button
                            class={
                              "h-[22px] flex-row items-center gap-1 rounded px-1.5 " +
                              (gi === activeGroupIndex(props.thread.id)
                                ? "bg-accent/50"
                                : "hover:bg-accent/40")
                            }
                            accessibilityLabel={terminalGroupLabel(gi) + " " + String(gi + 1)}
                            onPress={() => activateGroup(props.thread.id, gi)}
                          >
                            <Icon
                              name={
                                group.orientation === "column"
                                  ? "square-split-vertical"
                                  : group.ids.length > 1
                                    ? "square-split-horizontal"
                                    : "square"
                              }
                              size={12}
                            />
                            <Text
                              class="flex-1 text-[11px] text-foreground"
                              style={{ numberOfLines: 1 }}
                            >
                              {terminalGroupLabel(gi)}
                            </Text>
                            <Text class="text-[10px] text-muted-foreground">
                              {String(group.ids.length)}
                            </Text>
                          </Button>
                        ) : null}
                        {group.ids.map((id) => {
                          const active =
                            gi === activeGroupIndex(props.thread.id) &&
                            paneStateOf(props.thread.id).active === id;
                          const label = terminalTabLabel(
                            terminalTitleByPane()[id],
                            getTerminalLabel(id),
                          );
                          return (
                            <View
                              class={
                                "h-6 flex-row items-center gap-0.5 rounded-md pl-1.5 " +
                                (active ? "bg-accent" : "hover:bg-accent/60")
                              }
                            >
                              <Button
                                class="size-4 items-center justify-center rounded hover:bg-accent"
                                accessibilityLabel={t("Close %{terminal}", { terminal: label })}
                                onPress={() => {
                                  activatePaneInGroup(gi, id);
                                  closePane(id);
                                }}
                              >
                                <Icon name="x" size={10} />
                              </Button>
                              <Button
                                class="flex-1 h-6 flex-row items-center gap-1"
                                accessibilityLabel={label}
                                onPress={() => activatePaneInGroup(gi, id)}
                              >
                                <Icon name="terminal-square" size={12} />
                                <Text
                                  class="flex-1 text-xs text-foreground"
                                  style={{ numberOfLines: 1 }}
                                >
                                  {label}
                                </Text>
                              </Button>
                            </View>
                          );
                        })}
                      </View>
                    ))}
                  </View>
                </Scroll>
              </View>
            ) : null}
          </View>
          {!hasTerminalSidebar() ? (
          <View
            style={{ position: "absolute", top: 12, right: 8, zIndex: 20 }}
            class="flex-row items-center rounded-md border border-border/80 bg-background shadow-xs overflow-hidden"
          >
            <Button
              class="size-7 items-center justify-center hover:bg-accent"
              accessibilityLabel={t("Split Terminal Horizontally")}
              onPress={() => addPane("row")}
            >
              <Icon name="square-split-horizontal" size={14} />
            </Button>
            <View class="w-px h-4 bg-border/80" />
            <Button
              class="size-7 items-center justify-center hover:bg-accent"
              accessibilityLabel={t("Split Terminal Vertically")}
              onPress={() => addPane("column")}
            >
              <Icon name="square-split-vertical" size={14} />
            </Button>
            <View class="w-px h-4 bg-border/80" />
            <Button
              class="size-7 items-center justify-center hover:bg-accent"
              accessibilityLabel={t("New Terminal")}
              onPress={() => addGroup()}
            >
              <Icon name="plus" size={14} />
            </Button>
            <View class="w-px h-4 bg-border/80" />
            <Button
              class="size-7 items-center justify-center hover:bg-accent"
              accessibilityLabel={t("Close Terminal")}
              onPress={closeActivePane}
            >
              <Icon name="trash-2" size={14} />
            </Button>
          </View>
          ) : null}
        </View>
      ) : null}
      {expandedPreview() ? (
        <View
          class="items-center justify-center"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.72)",
            zIndex: 60,
          }}
          onPress={() => expandedPreview.set(null)}
        >
          <View
            class="w-full h-full items-center justify-center"
            onWheel={(e) => {
              if (e.modifiers.control) {
                setPreviewZoom(previewZoom() * (e.delta.y < 0 ? 1.1 : 1 / 1.1));
              } else if (previewZoom() > 1) {
                previewPan.set({
                  x: previewPan().x - e.delta.x,
                  y: previewPan().y - e.delta.y,
                });
              }
            }}
            onPinch={(e) => setPreviewZoom(previewZoom() * (1 + e.delta))}
            onStartShouldSetResponder={() => previewZoom() > 1}
            onResponderGrant={(e) => {
              previewPanDrag = {
                startX: e.pageX,
                startY: e.pageY,
                panX: previewPan().x,
                panY: previewPan().y,
              };
            }}
            onResponderMove={(e) => {
              if (previewPanDrag) {
                previewPan.set({
                  x: previewPanDrag.panX + (e.pageX - previewPanDrag.startX),
                  y: previewPanDrag.panY + (e.pageY - previewPanDrag.startY),
                });
              }
            }}
            onResponderRelease={() => {
              previewPanDrag = null;
            }}
            onResponderTerminate={() => {
              previewPanDrag = null;
            }}
          >
            <Image
              testID="expanded-image"
              src={expandedPreview()!.items[expandedPreview()!.index]!.dataUrl}
              accessibilityLabel={expandedPreview()!.items[expandedPreview()!.index]!.name}
              onPress={() => setPreviewZoom(previewZoom() > 1 ? 1 : 2)}
              style={{
                width: "90%",
                height: "82%",
                scale: previewZoom(),
                translate: [previewPan().x, previewPan().y],
                objectFit: "contain",
                borderRadius: 8,
              }}
            />
          </View>
          {expandedPreview()!.items.length > 1 ? (
            <>
              <Button
                class="size-9 items-center justify-center rounded-full"
                style={{
                  position: "absolute",
                  left: 16,
                  top: "45%",
                  backgroundColor: "rgba(0,0,0,0.55)",
                }}
                accessibilityLabel={t("Previous media")}
                disabled={expandedPreview()!.index === 0}
                onPress={() => {
                  previewZoom.set(1);
                  expandedPreview.set({
                    items: expandedPreview()!.items,
                    index: Math.max(0, expandedPreview()!.index - 1),
                  });
                }}
              >
                <Icon name="chevron-left" size={16} color="#ffffff" />
              </Button>
              <Button
                class="size-9 items-center justify-center rounded-full"
                style={{
                  position: "absolute",
                  right: 16,
                  top: "45%",
                  backgroundColor: "rgba(0,0,0,0.55)",
                }}
                accessibilityLabel={t("Next media")}
                disabled={
                  expandedPreview()!.index === expandedPreview()!.items.length - 1
                }
                onPress={() => {
                  previewZoom.set(1);
                  expandedPreview.set({
                    items: expandedPreview()!.items,
                    index: Math.min(
                      expandedPreview()!.items.length - 1,
                      expandedPreview()!.index + 1,
                    ),
                  });
                }}
              >
                <Icon name="chevron-right" size={16} color="#ffffff" />
              </Button>
            </>
          ) : null}
          <Button
            class="size-9 items-center justify-center rounded-full"
            style={{ position: "absolute", top: 16, right: 16, backgroundColor: "rgba(0,0,0,0.55)" }}
            accessibilityLabel={t("Close image preview")}
            tooltip={t("Close image preview")}
            onPress={() => expandedPreview.set(null)}
          >
            <Icon name="x" size={16} color="#ffffff" />
          </Button>
          <View
            class="flex-row items-center gap-1.5 rounded-md px-2 py-1"
            style={{ position: "absolute", bottom: 20, backgroundColor: "rgba(0,0,0,0.55)" }}
          >
            <Text class="text-xs text-white">
              {expandedPreview()!.items[expandedPreview()!.index]!.name}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}
