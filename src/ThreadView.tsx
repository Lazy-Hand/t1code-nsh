import {
  Clipboard,
  colorScheme,
  effect,
  Image,
  keymap,
  List,
  Picker,
  signal,
  Storage,
  Text,
  View,
  windowSize,
} from "nsh";
import { Button, Input, Menu, MenuItem, Popover, TextView } from "nsh/base";
import { projectMonogramStyle, threadPendingApproval, type Message, type Project, type Thread } from "./data";
import { brandIconName, Icon } from "./Icon";
import { ModelPicker } from "./ModelPicker";
import { TerminalPane } from "./TerminalPane";
import {
  isTextAttachment,
  thoughtPreviewLine,
  type AttachmentInput,
  type SkillEntry,
  type SlashCommand,
  type ModelSelection,
  type PermissionMode,
} from "./agent";
import { speakText, stopSpeaking } from "./agent";
import { PERMISSION_MODE_LABELS } from "./agent";
import { formatDayAwareTimestamp, formatDuration, t } from "./i18n";
import { diffStats } from "./workspace";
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
    decision: "once" | "session" | "reject",
  ) => void;
  onToggleExpand: (messageId: string) => void;
  draft: string;
  queued: QueuedMessage[];
  onDequeue: (id: string) => void;
  onEditQueued: (item: QueuedMessage) => void;
  onDraftChange: (value: string) => void;
  onFork: (messageId: string) => void;
  onUndo: (messageId: string) => void;
  attachments: AttachmentInput[];
  onAttachmentsChange: (list: AttachmentInput[]) => void;
  files: string[];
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
  providerInstances?: ProviderInstance[];
  /** SSH environment of the thread's project; undefined = local. */
  env?: EnvironmentRecord;
}) {
  const stopping = signal(false);
  const nowTick = signal(Date.now());
  setInterval(() => nowTick.set(Date.now()), 250);
  effect(() => {
    if (props.thread.status !== "running") stopping.set(false);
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
  };
  const panesByThread = signal<Record<string, PaneState>>({});
  const newPaneId = () =>
    `p-${Date.now()}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  const paneStateOf = (tid: string): PaneState =>
    panesByThread()[tid] ??
    { ids: [`p-${tid}-1`], active: `p-${tid}-1`, orientation: "row" };
  const setPaneState = (tid: string, s: PaneState) =>
    panesByThread.set({ ...panesByThread(), [tid]: s });
  const addPane = (orientation: "row" | "column") => {
    const tid = props.thread.id;
    const cur = paneStateOf(tid);
    if (cur.ids.length >= 4) return;
    const id = newPaneId();
    setPaneState(tid, { ids: [...cur.ids, id], active: id, orientation });
  };
  const closeActivePane = () => {
    const proceed = () => {
      const tid = props.thread.id;
      const cur = paneStateOf(tid);
      if (cur.ids.length <= 1) {
        const id = newPaneId();
        setPaneState(tid, { ...cur, ids: [id], active: id });
        return;
      }
      const ids = cur.ids.filter((x) => x !== cur.active);
      setPaneState(tid, { ...cur, ids, active: ids[ids.length - 1] });
    };
    if (props.confirmTerminalClose && props.onTerminalCloseRequest) {
      props.onTerminalCloseRequest(proceed);
    } else {
      proceed();
    }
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
        <View style={{ marginLeft: 28 }} class="gap-1 pt-1 pb-1">
          {msg.text ? (
            <Text class="text-xs font-mono leading-5 text-foreground" style={{ userSelect: "text" }}>
              {msg.text}
            </Text>
          ) : null}
          {msg.output ? (
            <Text class="text-xs font-mono leading-5 text-foreground" style={{ userSelect: "text" }}>
              {msg.output}
            </Text>
          ) : null}
          {msg.toolStatus ? (
            <Text class="text-xs text-muted-foreground">{msg.toolStatus}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
  // User-message attachments (original TimelineUserMessageRow): image
  // media above the bubble, file rows inside it.
  const userImages = (msg: Message) =>
    (msg.attachments ?? []).filter(
      (a) => a.mime.startsWith("image/") && a.dataUrl,
    );
  const userFiles = (msg: Message) => {
    const images = new Set(userImages(msg));
    return (msg.attachments ?? []).filter((a) => !images.has(a));
  };
  const pickerOpen = signal(false);
  // @file mention: a trailing "@query" token at the end of the draft.
  const mentionOf = (): { query: string; start: number } | null => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(props.draft);
    return m ? { query: m[1], start: props.draft.length - m[1].length - 1 } : null;
  };
  const mentionFiles = (): string[] => {
    const m = mentionOf();
    if (!m) return [];
    const q = m.query.toLowerCase();
    return props.files
      .map((f) => f.trim())
      .filter((f) => f && !f.endsWith("/") && f.toLowerCase().includes(q))
      .slice(0, 8);
  };
  const insertMention = (path: string) => {
    const m = mentionOf();
    if (!m) return;
    props.onDraftChange(props.draft.slice(0, m.start) + "@" + path + " ");
  };
  const slashOf = (): string | null => {
    const m = /^\/([^\s]*)$/.exec(props.draft);
    return m ? m[1].toLowerCase() : null;
  };
  const slashMatches = (): SlashCommand[] => {
    const q = slashOf();
    return q === null
      ? []
      : props.slashCommands
          .filter((c) => c.name.toLowerCase().includes(q))
          .slice(0, 8);
  };
  const slashSkillMatches = (): SkillEntry[] => {
    if (!props.showSkillsInSlashMenu) return [];
    const q = slashOf();
    if (q === null) return [];
    return props.skills
      .filter(
        (s) =>
          s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
      )
      .slice(0, 8);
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
      session = Speech.start({ interim: true });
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
  const send = (flip = false) => {
    // Enter picks the first slash/skill/@mention match instead of sending.
    if (slashOf() !== null && slashMatches().length) {
      props.onDraftChange("/" + slashMatches()[0].name + " ");
      return;
    }
    if (slashOf() !== null && slashSkillMatches().length) {
      insertSkill(slashSkillMatches()[0].id);
      return;
    }
    if (skillOf() !== null && skillMatches().length) {
      insertSkill(skillMatches()[0].id);
      return;
    }
    const mention = mentionOf();
    if (mention) {
      const first = mentionFiles()[0];
      if (first) {
        insertMention(first);
        return;
      }
    }
    if (dictSession) abortDictation();
    const text = props.draft.trim();
    if (!text && props.attachments.length === 0) return;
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
  const expandedAttachment = signal<AttachmentInput | null>(null);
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
  keymap.bind(
    "escape",
    () => {
      if (expandedAttachment()) expandedAttachment.set(null);
    },
    { when: "always" },
  );
  keymap.bind(
    "mod+shift+enter",
    () => {
      if (composerFocused() && composerRequiresModifier()) send(true);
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
      if (f.size > 20 * 1024 * 1024) continue;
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
    if (items.length) {
      props.onAttachmentsChange([...props.attachments, ...items]);
    }
  };
  const composerBlock = (
      <View class="px-6 pb-5 pt-2">
        <View
          class="w-full self-center gap-2"
          style={{ maxWidth: props.chatMaxWidth, position: "relative", zIndex: 30 }}
        >
          {slashOf() !== null &&
          (slashMatches().length || slashSkillMatches().length) ? (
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
                {slashMatches().map((c) => (
                  <Button
                    class="w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent"
                    accessibilityLabel={"/" + c.name}
                    onPress={() => props.onDraftChange("/" + c.name + " ")}
                  >
                    <Text class="text-sm font-medium text-foreground">
                      {"/" + c.name}
                    </Text>
                    {c.description ? (
                      <Text class="flex-1 text-xs text-muted-foreground">
                        {c.description}
                      </Text>
                    ) : null}
                  </Button>
                ))}
                {slashSkillMatches().map((s) => (
                  <Button
                    class="w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent"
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
              </View>
            </View>
          ) : null}
          {skillOf() !== null && skillMatches().length ? (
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
                {skillMatches().map((s) => (
                  <Button
                    class="w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent"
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
              </View>
            </View>
          ) : null}
          {mentionOf() && mentionFiles().length ? (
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
                {mentionFiles().map((path) => (
                  <Button
                    class="w-full flex-row items-center gap-2 rounded-lg px-2 h-8 hover:bg-accent"
                    accessibilityLabel={path}
                    onPress={() => insertMention(path)}
                  >
                    <Icon name="file-diff" size={13} />
                    <Text class="flex-1 text-sm text-foreground">{path}</Text>
                  </Button>
                ))}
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
                  a.mime.startsWith("image/") && a.dataUrl ? (
                    <View class="size-10 shrink-0" style={{ position: "relative" }}>
                      <Button
                        class="size-10 shrink-0"
                        accessibilityLabel={t("Preview image")}
                        onPress={() => expandedAttachment.set(a)}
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
            {dictError() ? (
              <Text class="text-xs text-warning-foreground px-1">
                {dictError()}
              </Text>
            ) : null}
            <Input
              testID="composer-input"
              value={props.draft}
              onChange={(e) => props.onDraftChange(e.value)}
              onSubmit={() => send()}
              pasteMaxSize={20 * 1024 * 1024}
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
              <IconButton
                icon="paperclip"
                label={t("Attach file")}
                onPress={() => {
                  void (async () => {
                    try {
                      const picked = await Picker.pickFiles({
                        multiple: true,
                        maxSize: 20 * 1024 * 1024,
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
                  onPress={() => send()}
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
                  accessibilityLabel={stopping() ? t("Stopping") : t("Stop generation")}
                  onPress={() => {
                    stopping.set(true);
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
          <View class="flex-row items-center gap-4 px-1 pt-1">
            <View class="flex-row items-center gap-1.5">
              <Icon name="folder" size={12} />
              <Text class="text-xs text-muted-foreground">
                {(props.workspacePath ?? "").split("/").filter(Boolean).pop() || t("Current checkout")}
              </Text>
            </View>
            {props.thread.branch ? (
              <View class="flex-row items-center gap-1.5">
                <Icon name="git-branch" size={12} />
                <Text class="text-xs text-muted-foreground">{props.thread.branch}</Text>
              </View>
            ) : null}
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
            <Button
              class="flex-row items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-accent"
              accessibilityLabel={t(PERMISSION_MODE_LABELS[props.permissionMode])}
              onPress={() => {
                const modes = ["supervised", "auto-edits", "full"] as const;
                const idx = modes.indexOf(props.permissionMode);
                props.onPermissionMode(modes[(idx + 1) % modes.length]);
              }}
            >
              <Icon name="shield" size={12} />
              <Text class="text-xs text-muted-foreground">
                {t(PERMISSION_MODE_LABELS[props.permissionMode])}
              </Text>
              <Icon name="chevron-down" size={11} />
            </Button>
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
        {props.thread.messages.length === 0 && props.onEnvModeChange ? (
          <View class="flex-row items-center rounded-full border border-border p-0.5 gap-0.5 shrink-0">
            {(["local", "worktree"] as const).map((mode) => (
              <Button
                class={`h-6 px-2 items-center justify-center rounded-full ${
                  (props.thread.envMode ?? "local") === mode
                    ? "bg-accent"
                    : ""
                }`}
                accessibilityLabel={mode === "local" ? t("Local") : t("Worktree")}
                onPress={() => props.onEnvModeChange!(mode)}
              >
                <Text
                  class={`text-xs ${
                    (props.thread.envMode ?? "local") === mode
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  {mode === "local" ? t("Local") : t("Worktree")}
                </Text>
              </Button>
            ))}
          </View>
        ) : props.thread.envMode === "worktree" ? (
          <View class="rounded-full border border-border px-2 py-0.5 shrink-0">
            <Text class="text-xs text-muted-foreground">{t("Worktree")}</Text>
          </View>
        ) : null}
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
              <Text class="text-[28px] font-medium text-foreground">
                {t("What should we build?")}
              </Text>
              <Text class="text-base text-foreground">{props.project.name}</Text>
              <Text class="text-sm text-muted-foreground">
                {t("or start without a project")}
              </Text>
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
              <View class="flex-row gap-1.5 px-0.5">
                <View class="w-6 shrink-0 items-center justify-center">
                  <Icon name={workIconForName(item().permissionType)} size={16} />
                </View>
                <Text
                  class="flex-1 text-xs font-mono leading-5 text-foreground"
                  style={{ userSelect: "text" }}
                >
                  {(item().patterns ?? []).join("\n")}
                </Text>
              </View>
              {item().approvalState === "once" ||
              item().approvalState === "session" ||
              item().approvalState === "reject" ||
              item().approvalState === "expired" ? (
                <View style={{ marginLeft: 30 }} class="flex-row items-center gap-1.5 pt-1">
                  <Icon
                    name={item().approvalState === "reject" || item().approvalState === "expired" ? "x" : "circle-check"}
                    size={14}
                    color={item().approvalState === "reject" ? "#dc2626" : item().approvalState === "expired" ? "#8e8e93" : "#16a34a"}
                  />
                  <Text class="text-xs text-muted-foreground">
                    {item().approvalState === "expired"
                      ? t("Expired")
                      : item().approvalState === "reject"
                        ? t("Declined")
                        : item().approvalState === "session"
                          ? t("Approved for session")
                          : t("Approved once")}
                  </Text>
                </View>
              ) : (
                <View style={{ marginLeft: 30 }} class="gap-1 pt-1">
                  <View class="flex-row items-center gap-1">
                    <Icon name="shield" size={12} color="#d97706" />
                    <Text class="text-xs" style={{ color: "#d97706" }}>{t("Waiting for approval")}</Text>
                  </View>
                  <View class="flex-row flex-wrap items-center gap-2 pt-1">
                    <Button
                      class="h-8 px-3 rounded-md border border-border items-center justify-center hover:bg-accent"
                      accessibilityLabel={t("Decline")}
                      onPress={() => props.onApprovalReply(item().id, "reject")}
                    >
                      <Text class="text-sm text-foreground">{t("Decline")}</Text>
                    </Button>
                    <Button
                      class="h-8 px-3 rounded-md border border-border items-center justify-center hover:bg-accent"
                      accessibilityLabel={t("Always allow this session")}
                      onPress={() => props.onApprovalReply(item().id, "session")}
                    >
                      <Text class="text-sm text-foreground">{t("Always allow this session")}</Text>
                    </Button>
                    <Button
                      class="h-8 px-3 rounded-md bg-primary items-center justify-center"
                      accessibilityLabel={t("Approve")}
                      onPress={() => props.onApprovalReply(item().id, "once")}
                    >
                      <Text class="text-sm font-medium text-primary-foreground">{t("Approve")}</Text>
                    </Button>
                  </View>
                </View>
              )}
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
                    options={{ math: props.renderMath }}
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
            <View class="pb-5">
              <View class="flex-col items-end gap-1">
                {userImages(item()).length ? (
                  <View class="max-w-[80%] flex-row flex-wrap justify-end gap-1 pb-1">
                    {userImages(item()).map((a) => (
                      <Image
                        src={a.dataUrl}
                        accessibilityLabel={a.name}
                        style={{ width: 180, borderRadius: 12 }}
                      />
                    ))}
                  </View>
                ) : null}
                {item().text || userFiles(item()).length ? (
                  <View
                    class={`max-w-[80%] rounded-2xl bg-message px-3 py-3 ${
                      userImages(item()).length ? "rounded-tr-md" : ""
                    }`}
                  >
                    {userFiles(item()).length ? (
                      <View class="flex-col gap-1 pb-2">
                        {userFiles(item()).map((a) => (
                          <View class="flex-row items-center gap-2 py-1">
                            <Icon name="file-diff" size={16} />
                            <Text class="flex-1 text-sm text-message-foreground">{a.name}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {item().text ? (
                      <Text class="text-sm leading-relaxed text-message-foreground" style={{ userSelect: "text" }}>{item().text}</Text>
                    ) : null}
                  </View>
                ) : null}
                {hasMessageTime(item()) || item().text ? (
                  <View class="flex-row items-center justify-end gap-1.5 pt-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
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
              <TextView
                markdown={item().text}
                selectable
                options={{ math: props.renderMath }}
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
                    accessibilityLabel={t("Fork thread")}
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
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={speakingId() === item().id ? t("Stop reading") : t("Read aloud")}
                    onPress={() => {
                      if (speakingId() === item().id) {
                        stopSpeaking();
                        speakingId.set(null);
                      } else if (speakText(item().text)) {
                        speakingId.set(item().id);
                      }
                    }}
                  >
                    <Icon name={speakingId() === item().id ? "stop-square" : "play"} size={13} />
                  </Button>
                  <Text class="text-xs text-muted-foreground tabular-nums pl-1">
                    {messageTimeLabel(item())}
                  </Text>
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
          <View
            class={`flex-1 min-h-0 ${
              paneStateOf(props.thread.id).orientation === "column"
                ? "flex-col"
                : "flex-row"
            }`}
          >
            {paneStateOf(props.thread.id).ids.map((id) => (
              <View
                testID="terminal-pane"
                class="flex-1 min-w-0 min-h-0"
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
                />
              </View>
            ))}
          </View>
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
              onPress={() =>
                addPane(paneStateOf(props.thread.id).orientation)
              }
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
        </View>
      ) : null}
      {expandedAttachment() ? (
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
          onPress={() => expandedAttachment.set(null)}
        >
          <Image
            src={expandedAttachment()!.dataUrl}
            accessibilityLabel={expandedAttachment()!.name}
            style={{ width: "90%", height: "82%", objectFit: "contain", borderRadius: 8 }}
          />
          <Button
            class="size-9 items-center justify-center rounded-full"
            style={{ position: "absolute", top: 16, right: 16, backgroundColor: "rgba(0,0,0,0.55)" }}
            accessibilityLabel={t("Close")}
            onPress={() => expandedAttachment.set(null)}
          >
            <Icon name="x" size={16} color="#ffffff" />
          </Button>
          <View
            class="flex-row items-center gap-1.5 rounded-md px-2 py-1"
            style={{ position: "absolute", bottom: 20, backgroundColor: "rgba(0,0,0,0.55)" }}
          >
            <Text class="text-xs text-white">{expandedAttachment()!.name}</Text>
            <Icon name="pencil" size={12} color="#ffffff" />
          </View>
        </View>
      ) : null}
    </View>
  );
}