import { Clipboard, colorScheme, effect, keymap, Scroll, signal, Text, token, View, type JSX } from "nsh";
import { homedir } from "os";
import { platform } from "process";
import {
  resolveSidebarRowLayout,
  resolveSidebarRowLines,
  type SidebarRowLayout,
  type SidebarRowToken,
  type StoredSidebarRowLayout,
} from "./sidebarRowLayout";
import { canSnoozeThread, isThreadSnoozed, machineName, orderThreadsForJump, resolveSnoozePresets, snoozeWakeLabel } from "./agent";
import type { BotRecord, NavigationEntries, SnoozePresetSetting } from "./persistence";
import { Button, ContextMenu, HoverCard, Input, Menu, MenuItem, MenuSeparator, Submenu, TitleBar } from "nsh/base";
import { terminalThreads } from "./terminalSessions";
import {
  clearBulkSelection,
  isBulkSelected,
  rangeBulkSelection,
  toggleBulkSelection,
} from "./threadSelection";
import { Menu as DesktopMenu } from "nsh/desktop";
import { isUsageLimitError, projectIconColorHex, projectMonogramStyle, type Project, type Thread } from "./data";
import { brandIconName, Icon } from "./Icon";
import { formatWorkingDuration, t } from "./i18n";

function IconButton(props: {
  icon: string;
  label: string;
  color?: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <Button
      class={
        "size-8 items-center justify-center rounded-lg hover:bg-sidebar-row-hover" +
        (props.active ? " bg-accent" : "")
      }
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Button>
  );
}

// Plain functions (not JSX components) so list rows re-execute when the
// parent re-renders — nested component instances are reused by position.
function renderProjectBadge(project: Project, scheme: "light" | "dark") {
  const icon = project.icon;
  if (icon?.kind === "lucide" && icon.name) {
    const hex = projectIconColorHex(icon.color);
    return (
      <View
        class="size-4 items-center justify-center rounded-[4px] shrink-0"
        style={{ backgroundColor: hex + "24" }}
      >
        <Icon name={icon.name} size={11} color={hex} scheme={scheme} />
      </View>
    );
  }
  if (icon?.kind === "monogram" && icon.text) {
    const hex = projectIconColorHex(icon.color);
    return (
      <View
        class="size-4 items-center justify-center rounded-[4px] shrink-0"
        style={{ backgroundColor: hex + "24" }}
      >
        <Text class="font-mono text-[9px] font-bold leading-none" style={{ color: hex }}>
          {icon.text}
        </Text>
      </View>
    );
  }
  const mono = projectMonogramStyle(project.name, scheme);
  return (
    <View
      class="size-4 items-center justify-center rounded-[4px] shrink-0"
      style={{ backgroundColor: mono.bg }}
    >
      <Text
        class="font-mono text-[9px] font-bold leading-none"
        style={{ color: mono.fg }}
      >
        {mono.text}
      </Text>
    </View>
  );
}

// Shared clock for the Working duration label (original: per-row secondTick
// subscription in SidebarThreadRow's WorkingDurationLabel). Read only by
// running rows, so only they re-render on tick.
const sidebarNow = signal(Date.now());
setInterval(() => sidebarNow.set(Date.now()), 1000);

function renderStatusRight(thread: Thread) {
  if (thread.status === "waiting") {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="shield-alert" size={14} />
        <Text class="text-xs font-medium text-warning-foreground">{t("Approval")}</Text>
      </View>
    );
  }
  if (thread.wokeAt) {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="history" size={14} color={token("warning-foreground")} />
        <Text class="text-xs font-medium text-warning-foreground">{t("Woke")}</Text>
      </View>
    );
  }
  if (thread.snoozedUntil != null) {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="history" size={12} color={token("secondary-label")} />
        <Text class="text-xs" style={{ color: token("secondary-label") }}>
          {snoozeWakeLabel(thread.snoozedUntil, Date.now())}
        </Text>
      </View>
    );
  }
  if (thread.status === "running") {
    // Original precedence: a pending approval outranks Working.
    if (
      thread.messages.some((m) => m.role === "approval" && m.approvalState === "pending")
    ) {
      return (
        <View class="flex-row items-center gap-1 shrink-0">
          <Icon name="shield-alert" size={14} />
          <Text class="text-xs font-medium text-warning-foreground">{t("Approval")}</Text>
        </View>
      );
    }
    const info = token("info-foreground");
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="circle-dashed" size={14} color={info} />
        <Text class="text-xs font-medium" style={{ color: info }}>
          {t("Working")}
        </Text>
        {thread.runStartedAt ? (
          <Text class="text-xs font-medium tabular-nums" style={{ color: info }}>
            {formatWorkingDuration(sidebarNow() - thread.runStartedAt)}
          </Text>
        ) : null}
      </View>
    );
  }
  if (thread.status === "idle" && thread.unread) {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="circle-check" size={14} />
        <Text class="text-xs font-medium" style={{ color: token("success-foreground") }}>{t("Done")}</Text>
      </View>
    );
  }
  return null;
}

// No sidebar-header tint: the original's stage backdrop is SVG art
// (dev blueprint / nightly sky in SidebarStageBackdrop.tsx) resolved by
// channel, and the release channel — the original desktop app included —
// resolves to no backdrop at all. NSH is a desktop shell, so the header
// stays uncolored (dev/nightly backdrop art is not ported; see PLAN.md).

const machineNameText = (): string =>
  machineName() ?? homedir().split("/").filter(Boolean).pop() ?? "This machine";

/**
 * Token-driven sidebar thread-row lines (sidebarRowLayout.ts): renders the
 * visible top/middle/bottom lines for one thread. Plain function like
 * renderThreadRow so rows re-execute when the parent re-renders; the
 * settings layout preview reuses it with sample threads.
 */
export function SidebarRowLines(props: {
  thread: Thread;
  project: Project;
  layout: SidebarRowLayout;
  scheme: "light" | "dark";
  selected?: boolean;
  hasDraft?: boolean;
  /** Unsent-draft preview shown instead of the title (original
   * SidebarDraftRow: the composer's first line, or an attachment count). */
  draftPreview?: string;
  jumpIndex?: number;
  /** Title generation in flight (original titleRegeneration): the
   * title renders at 55% opacity until the generated title lands. */
  titleRegenerating?: boolean;
  renderEditor?: () => JSX.Element;
}) {
  const thread = props.thread;
  const project = props.project;
  const secondary = token("secondary-label");
  const statusRight = renderStatusRight(thread);
  const emphasized =
    Boolean(props.selected) ||
    thread.status !== "idle" ||
    Boolean(thread.unread) ||
    Boolean(thread.wokeAt);
  const brandName = brandIconName(thread.model?.split("/")[0] ?? "opencode");
  const hasContent = (token: SidebarRowToken): boolean => {
    switch (token.id) {
      case "environment":
        return Boolean(machineNameText());
      case "branch":
        return Boolean(thread.branch);
      case "pullRequest":
        return (thread.prs?.length ?? 0) > 0;
      case "time":
        return Boolean(thread.updatedAt) || statusRight !== null;
      case "terminals":
        return (terminalThreads()[thread.id] ?? 0) > 0;
      case "issues":
      case "subagents":
        // NSH threads carry no linked-issue or subagent counts.
        return false;
      default:
        return true;
    }
  };
  const renderToken = (token: SidebarRowToken) => {
    switch (token.id) {
      case "spacer":
        return <View class="flex-1" />;
      case "projectIcon":
        return renderProjectBadge(project, props.scheme);
      case "projectName":
        return (
          <Text class="flex-1 text-xs" style={{ color: secondary, numberOfLines: 1 }}>
            {project.name}
          </Text>
        );
      case "title":
        if (props.renderEditor) return props.renderEditor();
        return (
          <Text
            class={`text-sm leading-5 ${
              emphasized ? "font-medium text-foreground" : "font-normal text-foreground/75"
            } ${token.form === "truncate" ? "flex-1 min-w-0" : "flex-1"}${
              props.titleRegenerating ? " opacity-55" : ""
            }`}
            style={token.form === "truncate" ? { numberOfLines: 1 } : undefined}
          >
            {props.draftPreview ?? thread.title}
          </Text>
        );
      case "environment":
        return token.form === "compact" ? (
          <View tooltip={machineNameText()} class="shrink-0">
            <Icon name="laptop" size={12} color={secondary} />
          </View>
        ) : (
          <View class="flex-row items-center gap-1 shrink-0" tooltip={machineNameText()}>
            <Icon name="laptop" size={12} color={secondary} />
            <Text class="text-xs" style={{ color: secondary, numberOfLines: 1 }}>
              {machineNameText()}
            </Text>
          </View>
        );
      case "branch":
        return token.form === "compact" ? (
          <View tooltip={thread.branch} class="shrink-0">
            <Icon name="git-branch" size={12} color={secondary} />
          </View>
        ) : (
          <View class="flex-row items-center gap-1 min-w-0">
            <Icon name="git-branch" size={12} color={secondary} />
            <Text class="text-xs" style={{ color: secondary, numberOfLines: 1 }}>
              {thread.branch}
            </Text>
          </View>
        );
      case "pullRequest":
        return (thread.prs?.length ?? 0) > 0 ? (
          <View tooltip={thread.prs![0]} class="shrink-0">
            <Icon name="git-pull-request" size={12} color="#7c3aed" />
          </View>
        ) : null;
      case "terminals": {
        const count = terminalThreads()[thread.id] ?? 0;
        if (count <= 0) return null;
        const label =
          count === 1
            ? t("Terminal running")
            : t("%{count} terminals running", { count: String(count) });
        return (
          <View tooltip={label} accessibilityLabel={label} class="shrink-0">
            <Icon name="terminal" size={12} color={secondary} />
          </View>
        );
      }
      case "agents":
        return brandName ? (
          <View class="opacity-60 shrink-0">
            <Icon name={brandName} size={13} scheme={props.scheme} />
          </View>
        ) : (
          <View class="shrink-0">
            <Icon
              name="asterisk"
              size={13}
              color={thread.status === "running" ? "#c2410c" : "#8e8e93"}
            />
          </View>
        );
      case "time":
        return statusRight ?? (
          <Text class="shrink-0 tabular-nums text-xs" style={{ color: secondary }}>
            {thread.updatedAt}
          </Text>
        );
      default:
        return null;
    }
  };
  const layout = props.layout;
  const titleLine =
    (["top", "middle", "bottom"] as const).find((line) =>
      layout[line].some((t) => t.id === "title"),
    ) ?? "middle";
  const lines = resolveSidebarRowLines({
    lines: { top: layout.top, middle: layout.middle, bottom: layout.bottom },
    titleLine,
    keepLines: layout.keepLines,
    hasContent,
  });
  const timeVisible = (["top", "middle", "bottom"] as const).some((line) =>
    lines[line]?.some((t) => t.id === "time"),
  );
  const jumpHint =
    props.jumpIndex != null && props.jumpIndex >= 0 && props.jumpIndex < 9 ? (
      <Text class="text-[10px] text-muted-foreground shrink-0">
        {keymap.label("mod+" + String(props.jumpIndex + 1))}
      </Text>
    ) : null;
  const lineClass = (line: "top" | "middle" | "bottom") =>
    line === "top"
      ? "flex-row items-center gap-1.5 h-5"
      : line === "bottom"
        ? "flex-row items-center gap-1.5 mt-0.5 min-h-4 text-xs"
        : "flex-row items-center gap-1.5";
  return (
    <View class="gap-0.5">
      {lines.top ? (
        <View class={lineClass("top")}>
          {lines.top.map((token) => renderToken(token))}
          {props.hasDraft ? (
            <View tooltip={t("Unsent draft")} class="shrink-0">
              <Icon name="square-pen" size={12} color={secondary} />
            </View>
          ) : null}
          {thread.pinned ? (
            <Icon name="star" size={12} color={secondary} />
          ) : null}
          {!timeVisible && statusRight ? statusRight : null}
        </View>
      ) : null}
      {lines.middle ? (
        <View class={lineClass("middle")}>
          {lines.middle.map((token) => renderToken(token))}
          {!lines.bottom ? jumpHint : null}
        </View>
      ) : null}
      {lines.bottom ? (
        <View class={lineClass("bottom")}>
          {lines.bottom.map((token) => renderToken(token))}
          {jumpHint}
        </View>
      ) : null}
    </View>
  );
}

export type SidebarBlock =
  | { kind: "thread"; thread: Thread }
  | { kind: "group"; group: { id: string; name: string }; members: Thread[] };

/** Group members render adjacently at the first member's position
 * (port of adjacentGroupMembers in client-runtime threadGroups.ts). */
export function buildSidebarBlocks(threads: Thread[]): SidebarBlock[] {
  const groups = new Map<string, Thread[]>();
  for (const t of threads) {
    if (!t.group) continue;
    const members = groups.get(t.group.id);
    if (members) members.push(t);
    else groups.set(t.group.id, [t]);
  }
  if (!groups.size) return threads.map((thread) => ({ kind: "thread" as const, thread }));
  const seen = new Set<string>();
  const out: SidebarBlock[] = [];
  for (const t of threads) {
    if (!t.group) {
      out.push({ kind: "thread", thread: t });
    } else if (!seen.has(t.group.id)) {
      seen.add(t.group.id);
      out.push({ kind: "group", group: t.group, members: groups.get(t.group.id) ?? [] });
    }
  }
  return out;
}

export function Sidebar(props: {
  projects: Project[];
  threads: Thread[];
  selectedId: string;
  agentNote: string;
  onSelect: (id: string) => void;
  /** New thread, optionally scoped to the sidebar's single scoped project
   * (original resolveScopedNewThreadProjectRef: a one-project scope skips
   * the project picker). */
  onNewThread: (projectId?: string) => void;
  /** Sidebar title ("T3 Code home", original Link to "/"): goes home to a
   * draft in the most recently active project — never the picker. */
  onHome: () => void;
  onOpenSettings: () => void;
  onArchiveThread: (id: string) => void;
  onTogglePinThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onRenameThread: (id: string, title: string) => void;
  onToggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onFindInThread?: (threadId: string) => void;
  onSetThreadAutoSettle?: (threadId: string, enabled: boolean) => void;
  canContinueElsewhere?: (thread: Thread) => boolean;
  onContinueOnMachine?: (threadId: string) => void;
  onAddProject: () => void;
  onOpenBots: () => void;
  draftThreadIds: string[];
  draftPreviews?: Record<string, string>;
  onSettleThread: (id: string, settled: boolean) => void;
  onMarkUnread: (id: string, unread: boolean) => void;
  onMoveThreadToProject: (id: string, projectId: string) => void;
  onNewThreadOnBranch: (id: string) => void;
  onRegenerateTitle: (id: string) => void;
  /** Threads whose title is generating (original titleRegeneration). */
  titleRegeneratingIds?: string[];
  onDiscardDraft: (id: string) => void;
  onOpenProjectSettings: () => void;
  onToggleProjectPin: (project: Project) => void;
  onUnarchiveProject: (project: Project) => void;
  onOpenProviders: () => void;
  providerUpdates: { name: string; latestVersion: string }[];
  groupsEnabled: boolean;
  snoozePresetsForProject: (projectId: string) => SnoozePresetSetting[];
  onSnoozeThread: (id: string, untilMs: number) => void;
  onWakeThread: (id: string) => void;
  onDismissWoke: (id: string) => void;
  onCustomSnooze: (id: string) => void;
  collapsedGroupIds: string[];
  onToggleGroup: (id: string) => void;
  onSetThreadGroup: (id: string, group: { id: string; name: string } | null) => void;
  onAddToGroupDialog: (threadId: string) => void;
  onRenameGroupDialog: (group: { id: string; name: string }) => void;
  onDissolveGroupDialog: (group: { id: string; name: string }) => void;
  onPinGroup: (id: string, pinned: boolean) => void;
  onSettleGroup: (id: string, settled: boolean) => void;
  onNewThreadInGroup: (group: { id: string; name: string }, projectId: string) => void;
  workingShelfEnabled: boolean;
  navigationEntries: NavigationEntries;
  onOpenPullRequests: () => void;
  onOpenIssues: () => void;
  pullRequestsActive?: boolean;
  issuesActive?: boolean;
  onOpenUsage: () => void;
  bots: BotRecord[];
  onOpenBotHomeChat: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onEditBot: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onDeleteBot: (slug: string) => void;
  envMode: string;
  groupingMode: string;
  rowLayout?: StoredSidebarRowLayout;
  envIsDev: boolean;
  envVersion?: string;
  onProbeCurrentBranch?: (project: Project) => Promise<string | null>;
  environmentLabel?: (envId: string) => string | undefined;
  scheme?: "light" | "dark";
}) {
  const query = signal("");
  const searchHistory = signal<string[]>([]);
  const scopedProjectId = signal<string | null>(null);
  const scopeQuery = signal("");
  const pillDismissedKey = signal<string | null>(null);
  const providerPillKey = () =>
    props.providerUpdates.map((u) => u.name + "@" + u.latestVersion).join("|");
  const providerPillVisible = () =>
    props.providerUpdates.length > 0 && pillDismissedKey() !== providerPillKey();
  const projectOf = (id: string) =>
    props.projects.find((p) => p.id === id) ?? props.projects[0];
  const currentBranchByProject = signal<Record<string, string | null>>({});
  effect(() => {
    for (const p of props.projects) {
      if (!p.path || p.id in currentBranchByProject()) continue;
      void props.onProbeCurrentBranch?.(p)
        .then((b) =>
          currentBranchByProject.set({ ...currentBranchByProject(), [p.id]: b }),
        )
        .catch(() =>
          currentBranchByProject.set({ ...currentBranchByProject(), [p.id]: null }),
        );
    }
  });
  const recordSearch = (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    searchHistory.set([q, ...searchHistory().filter((x) => x !== q)].slice(0, 8));
  };
  // Flat card list in both grouping modes: project folder headers only
  // exist in the original's boring-sidebar mode (boringSidebarEnabled,
  // default false — contracts settings.ts), which NSH does not implement;
  // groupingMode only scopes logical projects there, and NSH threads
  // carry a single project. Deviation recorded in docs/PLAN.md.
  void props.groupingMode;
  const editingId = signal<string | null>(null);
  const renameDraft = signal("");
  const settledOpen = signal(false);
  const snoozedOpen = signal(false);
  const workingOpen = signal(true);
  const botsOpen = signal(false);
  const collapsedBotSlugs = signal<string[]>([]);
  const filteredThreads = (): Thread[] => {
    const q = query().trim().toLowerCase();
    const scope = scopedProjectId();
    const list = props.threads.filter(
      (th) =>
        !th.botSlug &&
        (!scope || th.projectId === scope) &&
        (!q ||
          th.title.toLowerCase().includes(q) ||
          projectOf(th.projectId).name.toLowerCase().includes(q) ||
          th.messages.some((m) => m.text.toLowerCase().includes(q))),
    );
    return props.groupsEnabled ? list : list.map((t) => ({ ...t, group: undefined }));
  };
  // Pinned threads first; within a tier, threads of pinned projects
  // first (original #26154: pinned project groups sort to the top).
  const byPinned = (list: Thread[]): Thread[] => {
    const pinnedProjects = new Set(props.projects.filter((p) => p.pinned).map((p) => p.id));
    return [...list].sort(
      (a, b) =>
        Number(b.pinned ?? false) - Number(a.pinned ?? false) ||
        Number(pinnedProjects.has(b.projectId)) -
          Number(pinnedProjects.has(a.projectId)),
    );
  };
  const visibleThreads = (): Thread[] =>
    byPinned(
      filteredThreads().filter(
        (t) =>
          !t.settled &&
          !isThreadSnoozed(t, Date.now()) &&
          !(props.workingShelfEnabled && (t.status === "running" || t.status === "waiting")),
      ),
    );
  const workingThreads = (): Thread[] =>
    byPinned(
      filteredThreads().filter((t) => t.status === "running" || t.status === "waiting"),
    );
  const snoozedThreads = (): Thread[] =>
    byPinned(filteredThreads().filter((t) => isThreadSnoozed(t, Date.now())));
  const settledThreads = (): Thread[] =>
    byPinned(filteredThreads().filter((t) => t.settled));
  const opButton = (icon: string, label: string, color: string | undefined, onPress: () => void) => (
    <Button
      class="size-6 shrink-0 items-center justify-center rounded hover:bg-sidebar-row-hover"
      accessibilityLabel={label}
      onPress={onPress}
    >
      <Icon name={icon} size={13} color={color} />
    </Button>
  );
  const commitRename = (thread: Thread) => {
    const name = renameDraft().trim();
    if (name) props.onRenameThread(thread.id, name);
    editingId.set(null);
  };
  type GroupMenuDef = {
    label: string;
    icon: string;
    onSelect: () => void;
    submenu?: { label: string; onSelect: () => void }[];
  };
  const groupMenuDefs = (
    group: { id: string; name: string },
    members: Thread[],
  ): GroupMenuDef[] => {
    const allPinned = members.every((m) => m.pinned);
    const allSettled = members.every((m) => m.settled);
    return [
      {
        label: t("New thread in group"),
        icon: "square-pen",
        onSelect: () => {},
        submenu: props.projects.filter((p) => !p.archived).map((p) => ({
          label: p.name,
          onSelect: () => props.onNewThreadInGroup(group, p.id),
        })),
      },
      {
        label: allPinned ? t("Unpin group") : t("Pin group"),
        icon: "star",
        onSelect: () => props.onPinGroup(group.id, !allPinned),
      },
      {
        label: allSettled ? t("Reopen group") : t("Settle group"),
        icon: "circle-check",
        onSelect: () => props.onSettleGroup(group.id, !allSettled),
      },
      ...(members.some((m) => isThreadSnoozed(m, Date.now()))
        ? [
            {
              label: t("Wake group"),
              icon: "alarm-clock-off",
              onSelect: () => members.forEach((m) => props.onWakeThread(m.id)),
            },
          ]
        : [
            {
              label: t("Snooze group"),
              icon: "clock",
              onSelect: () => {},
              submenu: resolveSnoozePresets(
                props.snoozePresetsForProject(members[0]?.projectId ?? ""),
                Date.now(),
              ).map((preset) => ({
                label: preset.label,
                onSelect: () =>
                  members.forEach((m) => props.onSnoozeThread(m.id, preset.snoozedUntil)),
              })),
            },
          ]),
      {
        label: t("Rename group"),
        icon: "square-pen",
        onSelect: () => props.onRenameGroupDialog(group),
      },
      {
        label: t("Ungroup threads"),
        icon: "undo-2",
        onSelect: () => props.onDissolveGroupDialog(group),
      },
    ];
  };
  const renderGroupBlock = (block: Extract<SidebarBlock, { kind: "group" }>) => {
    const { group, members } = block;
    const collapsed = props.collapsedGroupIds.includes(group.id);
    const defs = groupMenuDefs(group, members);
    const dotColor = members.some((m) => m.status === "waiting")
      ? "#d97706"
      : members.some((m) => m.unread)
        ? token("success")
        : members.some((m) => m.status === "running")
          ? token("secondary-label")
          : null;
    const menuItemClass =
      "flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent";
    return (
      <View class="gap-1">
        <View
          class="flex-row items-center gap-1.5 rounded-md px-2.5 h-9 hover:bg-sidebar-row-hover"
          onPress={() => props.onToggleGroup(group.id)}
          onContextMenu={(e) => {
            void DesktopMenu.popup(
              defs.map((d) =>
                d.submenu
                  ? { label: d.label, submenu: d.submenu }
                  : { label: d.label, onSelect: d.onSelect },
              ),
              e.pagePosition,
            );
          }}
        >
          <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={14} />
          <Icon name="folder-tree" size={14} color={token("secondary-label")} />
          <Text class="flex-1 text-sm font-medium text-foreground">{group.name}</Text>
          {dotColor ? (
            <View
              class="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          ) : null}
          <Text class="text-xs tabular-nums" style={{ color: token("secondary-label") }}>
            {members.length}
          </Text>
          <Menu
            trigger={
              <View
                class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
                accessibilityLabel={t("Group actions for %{name}", { name: group.name })}
              >
                <Icon name="ellipsis" size={14} />
              </View>
            }
            popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
          >
            {defs.map((d) =>
              d.submenu ? (
                <Submenu
                  trigger={
                    <View class={menuItemClass + " justify-between"}>
                      <View class="flex-row items-center gap-2">
                        <Icon name={d.icon} size={14} />
                        <Text>{d.label}</Text>
                      </View>
                      <Icon name="chevron-right" size={14} />
                    </View>
                  }
                  back={
                    <View class={menuItemClass}>
                      <Text>{t("Back")}</Text>
                    </View>
                  }
                >
                  {d.submenu.map((item) => (
                    <MenuItem class={menuItemClass} onSelect={item.onSelect}>
                      <Text>{item.label}</Text>
                    </MenuItem>
                  ))}
                </Submenu>
              ) : (
                <MenuItem class={menuItemClass} onSelect={d.onSelect}>
                  <Icon name={d.icon} size={14} />
                  <Text>{d.label}</Text>
                </MenuItem>
              ),
            )}
          </Menu>
        </View>
        {collapsed ? null : members.map((m) => renderThreadRow(m))}
      </View>
    );
  };
  const renderThreadRow = (thread: Thread) => {
    const selected = thread.id === props.selectedId;
    const project = projectOf(thread.projectId);
    const editing = editingId() === thread.id;
    const hasDraft = props.draftThreadIds.includes(thread.id);
    const jumpIndex = orderThreadsForJump(props.threads, Date.now()).findIndex(
      (x) => x.id === thread.id,
    );
    const hasCompletedRun = thread.messages.some((m) => m.role === "assistant");
    const firstUser = thread.messages.find((m) => m.role === "user");
    const otherProjects = props.projects.filter((p) => p.id !== thread.projectId);
    const copy = (text: string) => void Clipboard.writeText(text).catch(() => {});
    const itemClass =
      "flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent";
    const submenuTrigger = (label: string, icon: string) => (
      <View class={itemClass + " justify-between"}>
        <View class="flex-row items-center gap-2">
          <Icon name={icon} size={14} />
          <Text>{label}</Text>
        </View>
        <Icon name="chevron-right" size={14} />
      </View>
    );
    const backRow = (
      <View class={itemClass}>
        <Icon name="undo-2" size={14} />
        <Text>{t("Back")}</Text>
      </View>
    );
    const emphasized =
      selected || thread.status !== "idle" || Boolean(thread.unread) || Boolean(thread.wokeAt);
    const activeScheme = props.scheme ?? colorScheme();
    // Hover actions in the time slot (original: snooze menu + settle /
    // unsettle / wake buttons revealed on row hover, covering the time).
    const hoverActions = editing ? null : (
      <View
        class="flex-row items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100"
        style={{
          position: "absolute",
          top: 4,
          right: 6,
          height: 24,
          backgroundColor: selected ? token("sidebar-row-active") : token("sidebar-row-hover"),
        }}
      >
        {isThreadSnoozed(thread, Date.now()) ? (
          <Button
            class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Wake thread now")}
            tooltip={t("Wake thread now")}
            onPress={() => props.onWakeThread(thread.id)}
          >
            <Icon name="clock" size={12} />
          </Button>
        ) : thread.settled ? (
          <Button
            class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Un-settle")}
            tooltip={t("Un-settle thread")}
            onPress={() => props.onSettleThread(thread.id, false)}
          >
            <Icon name="undo-2" size={12} />
          </Button>
        ) : (
          <>
            {hasDraft ? (
              <Button
                class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Discard draft")}
                tooltip={t("Discard draft")}
                onPress={() => props.onDiscardDraft(thread.id)}
              >
                <Icon name="x" size={12} />
              </Button>
            ) : null}
            {canSnoozeThread(thread) ? (
              <Menu
                trigger={
                  <Button
                    class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Snooze thread")}
                    tooltip={t("Snooze thread")}
                  >
                    <Icon name="clock" size={12} />
                  </Button>
                }
                popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
              >
                {resolveSnoozePresets(props.snoozePresetsForProject(thread.projectId), Date.now()).map((preset) => (
                  <MenuItem
                    class={itemClass}
                    onSelect={() => props.onSnoozeThread(thread.id, preset.snoozedUntil)}
                  >
                    <Text>{preset.label}</Text>
                    {preset.whenLabel ? (
                      <>
                        <View class="flex-1" />
                        <Text class="text-xs text-muted-foreground">{preset.whenLabel}</Text>
                      </>
                    ) : null}
                  </MenuItem>
                ))}
                <MenuSeparator class="my-1 h-px bg-border" />
                <MenuItem class={itemClass} onSelect={() => props.onCustomSnooze(thread.id)}>
                  <Text>{t("Custom…")}</Text>
                </MenuItem>
              </Menu>
            ) : null}
            <Button
              class="flex-row h-7 shrink-0 items-center gap-1 rounded-md px-1.5 hover:bg-accent"
              accessibilityLabel={t("Settle")}
              tooltip={t("Settle thread")}
              onPress={() => props.onSettleThread(thread.id, true)}
            >
              <Icon name="check" size={12} />
              <Text class="text-xs text-muted-foreground">{t("Settle")}</Text>
            </Button>
          </>
        )}
      </View>
    );
    const rowView = (
      <View
        testID={"sidebar-thread-" + thread.id}
        class={`group rounded-md px-2.5 py-2 border ${
          selected
            ? activeScheme === "light"
              ? "bg-sidebar-row-active border-sidebar-border/70"
              : "bg-sidebar-row-active border-transparent"
            : "border-transparent hover:bg-sidebar-row-hover"
        }` + (isBulkSelected(thread.id) ? " ring-1 ring-primary/50" : "")}
        style={{ position: "relative" }}
        onPress={(e) => {
          // Cmd-click toggles the row in the selection, Shift-click takes the
          // range from the anchor; a plain click opens it and clears.
          if (e.modifiers.platform || e.modifiers.control) {
            toggleBulkSelection(thread.id, props.selectedId);
            return;
          }
          if (e.modifiers.shift) {
            rangeBulkSelection(
              thread.id,
              orderThreadsForJump(props.threads, Date.now()).map((x) => x.id),
              props.selectedId,
            );
            return;
          }
          clearBulkSelection();
          props.onSelect(thread.id);
        }}
      >
        <SidebarRowLines
          thread={thread}
          project={project}
          layout={resolveSidebarRowLayout(props.rowLayout ?? {})}
          scheme={activeScheme}
          selected={selected}
          hasDraft={hasDraft}
          draftPreview={thread.draft ? props.draftPreviews?.[thread.id] : undefined}
          jumpIndex={jumpIndex}
          titleRegenerating={props.titleRegeneratingIds?.includes(thread.id)}
          renderEditor={
            editing
              ? () => (
                  <View class="flex-row items-center gap-1 flex-1">
                    <Input
                      value={renameDraft()}
                      onChange={(e) => renameDraft.set(e.value)}
                      onSubmit={() => commitRename(thread)}
                      accessibilityLabel={t("Thread title")}
                      class="flex-1 h-7 text-sm px-1.5 border border-border rounded-md bg-background"
                    />
                    {opButton("check", t("Rename"), undefined, () => commitRename(thread))}
                    {opButton("x", t("Cancel"), undefined, () => editingId.set(null))}
                  </View>
                )
              : undefined
          }
        />
        {hoverActions}
      </View>
    );
    // Thread hover card (original SidebarThreadTooltip via
    // ThreadHoverCardTrigger): title + project/environment/branch/
    // worktree/model rows, PR footer when present. Host-pressure,
    // branch-mismatch, terminal-count and provider-history rows have
    // no NSH data source (see PLAN.md deviations).
    const hoverBrand = brandIconName(thread.model?.split("/")[0] ?? "opencode");
    const worktreeLeaf = (thread.workspacePath ?? "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/\/+$/, "")
      .split("/")
      .filter(Boolean)
      .pop();
    const hoverMono = projectMonogramStyle(project.name, activeScheme);
    const hoverCard = (
      <View class="gap-2 px-3 py-3">
        <Text class="text-xs font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {thread.title}
        </Text>
        <View class="gap-1.5 pl-0.5">
          <View class="flex-row items-center gap-2">
            <View
              class="size-3 items-center justify-center rounded-[3px] shrink-0"
              style={{ backgroundColor: hoverMono.bg }}
            >
              <Text class="font-mono text-[7px] font-bold leading-none" style={{ color: hoverMono.fg }}>
                {hoverMono.text}
              </Text>
            </View>
            <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
              {project.name}
            </Text>
          </View>
          <View class="flex-row items-center gap-2">
            <Icon
              name={project.envId ? "server" : "laptop"}
              size={12}
              color={token("muted-foreground")}
            />
            <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
              {(project.envId ? props.environmentLabel?.(project.envId) : undefined) ??
                machineNameText()}
            </Text>
          </View>
          {thread.branch ? (
            <View class="flex-row items-center gap-2">
              <Icon name="git-branch" size={12} color={token("muted-foreground")} />
              <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
                {thread.branch}
              </Text>
            </View>
          ) : null}
          {worktreeLeaf ? (
            <View class="flex-row items-center gap-2">
              <Icon name="folder-git-2" size={12} color={token("muted-foreground")} />
              <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
                {worktreeLeaf}
              </Text>
            </View>
          ) : null}
          {(terminalThreads()[thread.id] ?? 0) > 0 ? (
            <View class="flex-row items-center gap-2">
              <Icon name="terminal" size={12} color={token("muted-foreground")} />
              <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
                {(terminalThreads()[thread.id] ?? 0) === 1
                  ? t("Terminal running")
                  : t("%{count} terminals running", {
                      count: String(terminalThreads()[thread.id]),
                    })}
              </Text>
            </View>
          ) : null}
          {!thread.workspacePath &&
          thread.branch &&
          currentBranchByProject()[project.id] &&
          currentBranchByProject()[project.id] !== thread.branch ? (
            <View class="flex-row items-start gap-2">
              <Icon name="info" size={12} color={token("warning")} />
              <Text class="flex-1 text-xs text-warning-foreground">
                {t("You're currently checked out on another branch.")}
              </Text>
            </View>
          ) : null}
          {thread.model ? (
            <View class="flex-row items-center gap-2">
              {hoverBrand ? (
                <View class="opacity-60 shrink-0">
                  <Icon name={hoverBrand} size={12} scheme={activeScheme} />
                </View>
              ) : (
                <Icon
                  name="asterisk"
                  size={12}
                  color={thread.status === "running" ? "#c2410c" : "#8e8e93"}
                />
              )}
              <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
                {thread.model}
              </Text>
            </View>
          ) : null}
          {thread.lastError ? (
            <View class="flex-row items-center gap-2">
              <Icon
                name="circle-alert"
                size={12}
                color={isUsageLimitError(thread.lastError) ? token("warning") : "#dc2626"}
              />
              <Text
                class="flex-1 text-xs"
                style={{
                  numberOfLines: 1,
                  color: isUsageLimitError(thread.lastError) ? token("warning") : "#dc2626",
                }}
              >
                {isUsageLimitError(thread.lastError) ? t("Usage limit reached") : t("Error occurred")}
              </Text>
            </View>
          ) : null}
        </View>
        {(thread.prs?.length ?? 0) > 0 ? (
          <View class="gap-1.5 border-t border-border/60 pt-2 pl-0.5">
            {thread.prs!.map((pr) => (
              <View class="flex-row items-center gap-2">
                <Icon name="git-pull-request" size={12} color={token("muted-foreground")} />
                <Text class="flex-1 text-xs text-foreground/75" style={{ numberOfLines: 1 }}>
                  {pr}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
    // Bot chats keep the original's short menu (buildBotChatActionMenuItems):
    // pin, rename (sessions only; the home chat's title is bot-owned),
    // archive, delete. Everything else gets the full menu below.
    const isBotHome =
      Boolean(thread.botSlug) &&
      props.bots.find((b) => b.slug === thread.botSlug)?.homeThreadId === thread.id;
    const allGroups = [
      ...new Map(
        props.threads.flatMap((x) => (x.group ? [[x.group.id, x.group] as const] : [])),
      ).values(),
    ].sort((a, b) => a.name.localeCompare(b.name));
    let menu: JSX.Element;
    if (thread.botSlug) {
      menu = (
      <ContextMenu
        trigger={rowView}
        popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
      >
        <MenuItem class={itemClass} onSelect={() => props.onTogglePinThread(thread.id)}>
          <Icon name={thread.pinned ? "pin-off" : "pin"} size={14} />
          <Text>{thread.pinned ? t("Unpin thread") : t("Pin thread")}</Text>
        </MenuItem>
        {isBotHome ? null : (
          <MenuItem
            class={itemClass}
            onSelect={() => {
              renameDraft.set(thread.title);
              editingId.set(thread.id);
            }}
          >
            <Icon name="pencil" size={14} />
            <Text>{t("Rename thread")}</Text>
          </MenuItem>
        )}
        <MenuSeparator class="my-1 h-px bg-border" />
        <MenuItem
          class={itemClass}
          disabled={thread.status === "running"}
          onSelect={() => props.onArchiveThread(thread.id)}
        >
          <Icon name="archive" size={14} />
          <Text>{t("Archive thread")}</Text>
        </MenuItem>
        <MenuItem
          destructive
          class={itemClass + " text-red-600"}
          onSelect={() => props.onDeleteThread(thread.id)}
        >
          <Icon name="trash-2" size={14} />
          <Text>{t("Delete")}</Text>
        </MenuItem>
      </ContextMenu>
      );
    } else {
      menu = (
        <ContextMenu
          trigger={rowView}
          popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
        {props.onFindInThread ? (
          <MenuItem class={itemClass} onSelect={() => props.onFindInThread?.(thread.id)}>
            <Icon name="text-search" size={14} />
            <Text>{t("Find in thread")}</Text>
          </MenuItem>
        ) : null}
        {thread.branch ? (
          <MenuItem class={itemClass} onSelect={() => props.onNewThreadOnBranch(thread.id)}>
            <Icon name="message-square-plus" size={14} />
            <Text>{t("New thread on %{branch}", { branch: thread.branch })}</Text>
          </MenuItem>
        ) : null}
        <MenuItem class={itemClass} onSelect={() => props.onTogglePinThread(thread.id)}>
          <Icon name={thread.pinned ? "pin-off" : "pin"} size={14} />
          <Text>{thread.pinned ? t("Unpin thread") : t("Pin thread")}</Text>
        </MenuItem>
        <MenuItem
          class={itemClass}
          onSelect={() => props.onSettleThread(thread.id, !thread.settled)}
        >
          <Icon name="circle-check" size={14} />
          <Text>{thread.settled ? t("Un-settle thread") : t("Settle thread")}</Text>
        </MenuItem>
        {isThreadSnoozed(thread, Date.now()) ? (
          <MenuItem class={itemClass} onSelect={() => props.onWakeThread(thread.id)}>
            <Icon name="clock" size={14} />
            <Text>{t("Wake thread")}</Text>
          </MenuItem>
        ) : (
          <Submenu
            disabled={!canSnoozeThread(thread)}
            trigger={submenuTrigger(t("Snooze"), "clock")}
            back={backRow}
          >
            {resolveSnoozePresets(props.snoozePresetsForProject(thread.projectId), Date.now()).map((preset) => (
              <MenuItem
                class={itemClass}
                onSelect={() => props.onSnoozeThread(thread.id, preset.snoozedUntil)}
              >
                <Text>{preset.label}</Text>
                {preset.whenLabel ? (
                  <>
                    <View class="flex-1" />
                    <Text class="text-xs text-muted-foreground">{preset.whenLabel}</Text>
                  </>
                ) : null}
              </MenuItem>
            ))}
            {resolveSnoozePresets(props.snoozePresetsForProject(thread.projectId), Date.now())
              .length > 0 ? (
                <MenuSeparator class="my-1 h-px bg-border" />
              ) : null}
            <MenuItem class={itemClass} onSelect={() => props.onCustomSnooze(thread.id)}>
              <Text>{t("Custom…")}</Text>
            </MenuItem>
          </Submenu>
        )}
        {props.groupsEnabled ? (
          <>
            {allGroups.length === 0 ? (
              <MenuItem class={itemClass} onSelect={() => props.onAddToGroupDialog(thread.id)}>
                <Icon name="folder-tree" size={14} />
                <Text>{thread.group ? t("Move to group…") : t("Add to group…")}</Text>
              </MenuItem>
            ) : (
              <Submenu
                trigger={submenuTrigger(
                  thread.group ? t("Move to group") : t("Add to group"),
                  "folder-tree",
                )}
                back={backRow}
              >
                {allGroups
                  .filter((g) => g.id !== thread.group?.id)
                  .map((g) => (
                    <MenuItem
                      class={itemClass}
                      onSelect={() => props.onSetThreadGroup(thread.id, g)}
                    >
                      <Text>{g.name}</Text>
                    </MenuItem>
                  ))}
                <MenuSeparator class="my-1 h-px bg-border" />
                <MenuItem class={itemClass} onSelect={() => props.onAddToGroupDialog(thread.id)}>
                  <Text>{t("New group…")}</Text>
                </MenuItem>
              </Submenu>
            )}
            {thread.group ? (
              <MenuItem class={itemClass} onSelect={() => props.onSetThreadGroup(thread.id, null)}>
                <Icon name="undo-2" size={14} />
                <Text>{t("Remove from group")}</Text>
              </MenuItem>
            ) : null}
          </>
        ) : null}
        <MenuSeparator class="my-1 h-px bg-border" />
        <MenuItem
          class={itemClass}
          onSelect={() => {
            renameDraft.set(thread.title);
            editingId.set(thread.id);
          }}
        >
          <Icon name="pencil" size={14} />
          <Text>{t("Rename thread")}</Text>
        </MenuItem>
        <MenuItem class={itemClass} onSelect={() => props.onRegenerateTitle(thread.id)}>
          <Icon name="rotate-cw" size={14} />
          <Text>{t("Regenerate title")}</Text>
        </MenuItem>
        {hasCompletedRun && thread.status !== "running" ? (
          <MenuItem class={itemClass} onSelect={() => props.onMarkUnread(thread.id, true)}>
            <Icon name="eye" size={14} />
            <Text>{t("Mark unread")}</Text>
          </MenuItem>
        ) : null}
        {otherProjects.length ? (
          <Submenu
            disabled={thread.status === "running"}
            trigger={submenuTrigger(t("Move to project…"), "folder")}
            back={backRow}
          >
            {otherProjects.map((p) => (
              <MenuItem
                class={itemClass}
                onSelect={() => props.onMoveThreadToProject(thread.id, p.id)}
              >
                <Text>{p.name}</Text>
              </MenuItem>
            ))}
          </Submenu>
        ) : null}
        {props.canContinueElsewhere?.(thread) ? (
          <MenuItem
            class={itemClass}
            disabled={thread.status === "running"}
            onSelect={() => props.onContinueOnMachine?.(thread.id)}
          >
            <Icon name="monitor-up" size={14} />
            <Text>{t("Continue on another machine…")}</Text>
          </MenuItem>
        ) : null}
        <MenuItem
          class={itemClass}
          onSelect={() =>
            scopedProjectId.set(scopedProjectId() === thread.projectId ? null : thread.projectId)
          }
        >
          <Icon name="folder-tree" size={14} />
          <Text>
            {scopedProjectId() === thread.projectId
              ? t("Show all projects")
              : t("Filter by %{project}", { project: project.name })}
          </Text>
        </MenuItem>
        <Submenu trigger={submenuTrigger(t("Auto-settle behavior"), "timer")} back={backRow}>
          <MenuItem
            class={itemClass}
            onSelect={() => props.onSetThreadAutoSettle?.(thread.id, true)}
          >
            <Text>{t("Follow settings")}</Text>
            {!thread.autoSettleDisabled ? (
              <>
                <View class="flex-1" />
                <Icon name="check" size={14} />
              </>
            ) : null}
          </MenuItem>
          <MenuItem
            class={itemClass}
            onSelect={() => props.onSetThreadAutoSettle?.(thread.id, false)}
          >
            <Text>{t("Never")}</Text>
            {thread.autoSettleDisabled ? (
              <>
                <View class="flex-1" />
                <Icon name="check" size={14} />
              </>
            ) : null}
          </MenuItem>
        </Submenu>
        <MenuSeparator class="my-1 h-px bg-border" />
        <Submenu trigger={submenuTrigger(t("Copy"), "copy")} back={backRow}>
          <MenuItem class={itemClass} onSelect={() => copy(project.path)}>
            <Icon name="folder" size={14} />
            <Text>{t("Path")}</Text>
          </MenuItem>
          {thread.branch ? (
            <MenuItem class={itemClass} onSelect={() => copy(thread.branch)}>
              <Icon name="git-branch" size={14} />
              <Text>{t("Branch")}</Text>
            </MenuItem>
          ) : null}
          <MenuItem
            class={itemClass}
            onSelect={() =>
              copy([thread.title, ...thread.messages.map((m) => m.text)].join("\n\n"))
            }
          >
            <Icon name="message-square" size={14} />
            <Text>{t("Thread")}</Text>
          </MenuItem>
          <MenuItem class={itemClass} onSelect={() => copy(thread.id)}>
            <Text>{t("Thread ID")}</Text>
          </MenuItem>
        </Submenu>
        <MenuItem class={itemClass} onSelect={() => props.onOpenProjectSettings()}>
          <Icon name="settings" size={14} />
          <Text>{t("Project settings")}</Text>
        </MenuItem>
        {hasDraft ? (
          <MenuItem class={itemClass} onSelect={() => props.onDiscardDraft(thread.id)}>
            <Icon name="trash-2" size={14} />
            <Text>{t("Discard draft")}</Text>
          </MenuItem>
        ) : null}
        <MenuSeparator class="my-1 h-px bg-border" />
        <MenuItem
          class={itemClass}
          disabled={thread.status === "running"}
          onSelect={() => props.onArchiveThread(thread.id)}
        >
          <Icon name="archive" size={14} />
          <Text>{t("Archive thread")}</Text>
        </MenuItem>
        <MenuItem
          destructive
          class={itemClass + " text-red-600"}
          onSelect={() => props.onDeleteThread(thread.id)}
        >
          <Icon name="trash-2" size={14} />
          <Text>{t("Delete")}</Text>
        </MenuItem>
      </ContextMenu>
      );
    }
    // Original disables the hover card while renaming (and dragging /
    // in layout previews, which NSH draws straight from SidebarRowLines).
    if (editing) return menu;
    return (
      <HoverCard
        trigger={menu}
        placement="right"
        align="start"
        offset={4}
        openDelay={600}
        closeDelay={100}
        popupClass="max-w-80 rounded-md border border-border bg-popover shadow-xl"
      >
        {hoverCard}
      </HoverCard>
    );
  };
  const renderBotRow = (bot: BotRecord) => {
    const itemClass =
      "flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent";
    const collapsed = collapsedBotSlugs().includes(bot.slug);
    const sessions = props.threads.filter((t) => t.botSlug === bot.slug && !t.archived);
    const botRowView = (
      <View class="rounded-md px-2.5 py-2 border border-transparent hover:bg-sidebar-row-hover">
        <Button
          class="flex-row items-center gap-2"
          accessibilityLabel={bot.title}
          onPress={() => props.onOpenBotHomeChat(bot.slug)}
        >
          <Icon name="bot" size={16} />
          <Text class="flex-1 text-sm text-foreground">
            {bot.title}
          </Text>
        </Button>
      </View>
    );
    return (
      <View>
        <View class="flex-row items-center">
          <Button
            class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
            accessibilityLabel={bot.title}
            onPress={() =>
              collapsedBotSlugs.set(
                collapsed
                  ? collapsedBotSlugs().filter((x) => x !== bot.slug)
                  : [...collapsedBotSlugs(), bot.slug],
              )
            }
          >
            <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={12} />
          </Button>
          <ContextMenu
            trigger={botRowView}
            popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
          >
            <MenuItem class={itemClass} onSelect={() => props.onOpenBotHomeChat(bot.slug)}>
              <Icon name="message-square" size={14} />
              <Text>{t("Home chat")}</Text>
            </MenuItem>
            <MenuItem class={itemClass} onSelect={() => props.onOpenBotMemory(bot.slug)}>
              <Icon name="brain" size={14} />
              <Text>{t("Persona & memory")}</Text>
            </MenuItem>
            <MenuItem class={itemClass} onSelect={() => props.onEditBot(bot.slug)}>
              <Icon name="square-pen" size={14} />
              <Text>{t("Edit bot")}</Text>
            </MenuItem>
            <MenuItem class={itemClass} onSelect={() => props.onConsolidateBot(bot.slug)}>
              <Icon name="archive" size={14} />
              <Text>{t("Consolidate memory")}</Text>
            </MenuItem>
            <MenuSeparator class="my-1 h-px bg-border" />
            <MenuItem class={itemClass} onSelect={() => props.onOpenBots()}>
              <Icon name="settings" size={14} />
              <Text>{t("Open bot settings")}</Text>
            </MenuItem>
            <MenuItem
              destructive
              class={itemClass + " text-red-600"}
              onSelect={() => props.onDeleteBot(bot.slug)}
            >
              <Icon name="trash-2" size={14} />
              <Text>{t("Delete bot")}</Text>
            </MenuItem>
          </ContextMenu>
        </View>
        {collapsed
          ? null
          : sessions.map((thread) => (
              <View class="pl-6">{renderThreadRow(thread)}</View>
            ))}
      </View>
    );
  };
  return (
    <View class="flex-1 bg-sidebar">
      {/* Window titleBar height 52 + controlsOffset {12,19} put the
          system traffic lights on this row's axis; the 76px left pad
          clears them so the panel toggle/title never overlap. */}
      <TitleBar class="h-[52px] flex-row items-center gap-1 pl-[76px] pr-3">
        <IconButton icon="panel-left" label={t("Toggle sidebar")} onPress={props.onToggleSidebar} />
        <Button
          class="rounded-md px-1 py-0.5 hover:bg-sidebar-row-hover"
          accessibilityLabel={t("T3 Code home")}
          onPress={() => props.onHome()}
        >
          <Text class="text-sm font-medium tracking-tight text-sidebar-foreground">
            t1code-nsh
          </Text>
        </Button>
        {props.envMode === "pill" && props.envIsDev ? (
          <View class="border border-border rounded-full px-1.5 py-0.5 bg-background">
            <Text class="text-[10px] font-medium text-foreground">{t("Dev")}</Text>
          </View>
        ) : null}
        <Button
          class={`size-7 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover${props.canGoBack ? "" : " opacity-50"}`}
          accessibilityLabel={t("Go back")}
          tooltip={t("Go back") + " (" + (platform === "macos" ? "⌘" : "Ctrl+") + "[)"}
          disabled={!props.canGoBack}
          onPress={props.onGoBack}
        >
          <Icon name="arrow-left" size={14} />
        </Button>
        <Button
          class={`size-7 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover${props.canGoForward ? "" : " opacity-50"}`}
          accessibilityLabel={t("Go forward")}
          tooltip={t("Go forward") + " (" + (platform === "macos" ? "⌘" : "Ctrl+") + "])"}
          disabled={!props.canGoForward}
          onPress={props.onGoForward}
        >
          <Icon name="arrow-right" size={14} />
        </Button>
      </TitleBar>
      {/* SidebarThreadHeader: rounded search pill + Project scope menu + New thread */}
      <View class="flex-row items-center px-2 pt-1.5 pb-1.5 gap-1">
        <View class="flex-1 h-8 flex-row items-center gap-1.5 rounded-md px-2 hover:bg-sidebar-row-hover">
          <Icon name="search" size={15} color={token("secondary-label")} />
          <Input
            value={query()}
            onChange={(e) => query.set(e.value)}
            onSubmit={() => recordSearch(query())}
            placeholder={t("Search")}
            accessibilityLabel={t("Search threads")}
            class="flex-1 h-7 text-sm font-medium text-foreground"
          />
          {searchHistory().length > 0 ? (
            <Menu
              trigger={
                <View
                  class="size-5 shrink-0 items-center justify-center rounded hover:bg-sidebar-row-hover"
                  accessibilityLabel={t("Recent searches")}
                >
                  <Icon name="history" size={12} color={token("secondary-label")} />
                </View>
              }
              popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-md"
            >
              {searchHistory().map((q) => (
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => query.set(q)}
                >
                  <Text>{q}</Text>
                </MenuItem>
              ))}
              <MenuSeparator class="my-1 h-px bg-border" />
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-accent focus:bg-accent"
                onSelect={() => {
                  query.set("");
                  searchHistory.set([]);
                }}
              >
                <Text>{t("Clear search history")}</Text>
              </MenuItem>
            </Menu>
          ) : null}
          {query().length > 0 ? (
            <Button
              class="size-5 shrink-0 items-center justify-center rounded hover:bg-sidebar-row-hover"
              accessibilityLabel={t("Clear thread search")}
              onPress={() => query.set("")}
            >
              <Icon name="x" size={12} color={token("secondary-label")} />
            </Button>
          ) : null}
        </View>
        {/* Project scope filter menu (SidebarProjectScopeMenu): searchable
            combobox in the original; NSH Menu + filter input. Multi-select
            (Shift-click) has no NSH Menu equivalent and is not supported. */}
        <Menu
          trigger={
            <View
              class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
              accessibilityLabel={
                scopedProjectId()
                  ? t("Projects: %{projects}", {
                      projects: projectOf(scopedProjectId()!).name,
                    })
                  : t("Projects")
              }
            >
              {scopedProjectId() ? (
                renderProjectBadge(projectOf(scopedProjectId()!), props.scheme ?? colorScheme())
              ) : (
                <Icon name="folder" size={15} />
              )}
            </View>
          }
          popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
          <View class="px-2 py-1.5">
            <Input
              value={scopeQuery()}
              onChange={(e) => scopeQuery.set(e.value)}
              placeholder={t("Search projects...")}
              accessibilityLabel={t("Search projects")}
              class="w-full h-8 text-sm px-2 border border-border rounded-md bg-background text-foreground"
            />
          </View>
          {scopeQuery().trim() === "" ? (
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => scopedProjectId.set(null)}
            >
              <Icon name="folder" size={13} />
              <Text class="flex-1">{t("All projects")}</Text>
              {scopedProjectId() === null ? <Icon name="check" size={13} /> : null}
            </MenuItem>
          ) : null}
          {props.projects
            .filter((p) => !p.archived)
            .filter(
              (p) =>
                scopeQuery().trim() === "" ||
                p.name.toLowerCase().includes(scopeQuery().trim().toLowerCase()),
            )
            .sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false))
            .map((p) => (
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                onSelect={() => scopedProjectId.set(p.id)}
              >
                {renderProjectBadge(p, props.scheme ?? colorScheme())}
                <Text class="flex-1">{p.name}</Text>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={
                    p.pinned
                      ? t("Unpin %{name}", { name: p.name })
                      : t("Pin %{name}", { name: p.name })
                  }
                  tooltip={
                    p.pinned
                      ? t("Unpin %{name}", { name: p.name })
                      : t("Pin %{name}", { name: p.name })
                  }
                  onPress={() => props.onToggleProjectPin(p)}
                >
                  <Icon
                    name="pin"
                    size={13}
                    color={p.pinned ? token("foreground") : token("secondary-label")}
                  />
                </Button>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={t("Project settings for %{project}", { project: p.name })}
                  tooltip={t("Project settings for %{project}", { project: p.name })}
                  onPress={() => props.onOpenProjectSettings()}
                >
                  <Icon name="settings" size={13} color={token("secondary-label")} />
                </Button>
                {scopedProjectId() === p.id ? <Icon name="check" size={13} /> : null}
              </MenuItem>
            ))}
          {scopeQuery().trim() !== "" &&
          !props.projects
            .filter((p) => !p.archived)
            .some((p) => p.name.toLowerCase().includes(scopeQuery().trim().toLowerCase())) ? (
            <Text class="px-3 py-2 text-xs text-muted-foreground">
              {t("No matching projects.")}
            </Text>
          ) : null}
          {scopeQuery().trim() === "" && props.projects.some((p) => p.archived) ? (
            <>
              <MenuSeparator class="my-1 h-px bg-border" />
              <Text class="px-2.5 pt-1 pb-0.5 text-xs font-medium text-muted-foreground">
                {t("Archived projects")}
              </Text>
              {props.projects
                .filter((p) => p.archived)
                .map((p) => (
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => scopedProjectId.set(p.id)}
                  >
                    {renderProjectBadge(p, props.scheme ?? colorScheme())}
                    <Text class="flex-1">{p.name}</Text>
                    <Button
                      class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Unarchive %{name}", { name: p.name })}
                      tooltip={t("Unarchive %{name}", { name: p.name })}
                      onPress={() => props.onUnarchiveProject(p)}
                    >
                      <Icon name="archive-restore" size={13} color={token("secondary-label")} />
                    </Button>
                  </MenuItem>
                ))}
            </>
          ) : null}
          <MenuSeparator class="my-1 h-px bg-border" />
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={props.onAddProject}
          >
            <Icon name="folder-plus" size={13} />
            <Text>{t("Add project")}</Text>
          </MenuItem>
        </Menu>
        <Button
          class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
          accessibilityLabel={t("New thread")}
          onPress={() => props.onNewThread(scopedProjectId() ?? undefined)}
        >
          <Icon name="square-pen" size={15} />
        </Button>
      </View>

      <Scroll class="flex-1">
        <View class="px-2 pt-1 pb-2 gap-1 flex-1">
          {/* Bots section (SidebarBotsSection.tsx) */}
          {!query().trim() ? (
            <View class="pb-1">
              <View class="flex-row items-center">
                <Button
                  class="h-8 flex-1 flex-row items-center gap-2 px-2 hover:bg-sidebar-row-hover rounded-md"
                  accessibilityLabel={t("Bots")}
                  onPress={() => botsOpen.set(!botsOpen())}
                >
                  <Text
                    class={`text-xs font-medium ${
                      props.bots.length > 0 ? "text-foreground/80" : "text-muted-foreground"
                    }`}
                  >
                    {t("Bots")}
                  </Text>
                  <View class="flex-1" />
                  <Text class="text-xs tabular-nums text-muted-foreground">
                    {props.bots.length}
                  </Text>
                  <Icon
                    name={botsOpen() ? "chevron-down" : "chevron-right"}
                    size={12}
                    color={token("secondary-label")}
                  />
                </Button>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
                  accessibilityLabel={t("New bot")}
                  onPress={() => props.onOpenBots()}
                >
                  <Icon name="plus" size={13} />
                </Button>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
                  accessibilityLabel={t("Open bots")}
                  onPress={() => props.onOpenBots()}
                >
                  <Icon name="external-link" size={12} />
                </Button>
              </View>
              {botsOpen() ? (
                props.bots.length ? (
                  props.bots.map((bot) => renderBotRow(bot))
                ) : (
                  <View class="px-1.5 pt-0.5 pb-1">
                    <Button
                      class="h-7 w-full flex-row items-center gap-2 rounded-md border border-dashed border-sidebar-border px-2 hover:bg-sidebar-row-hover"
                      accessibilityLabel={t("Create a bot")}
                      onPress={() => props.onOpenBots()}
                    >
                      <Icon name="bot" size={13} color={token("secondary-label")} />
                      <Text class="text-xs text-muted-foreground">{t("Create a bot")}</Text>
                    </Button>
                  </View>
                )
              ) : null}
            </View>
          ) : null}

          {/* Active threads */}
          {buildSidebarBlocks(visibleThreads()).map((b) =>
            b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
          )}

          {/* Bottom shelves pin to the sidebar bottom like the original's mt-auto
              headers (working > snoozed > settled, first non-empty wins). */}
          {props.workingShelfEnabled && workingThreads().length > 0 ? (
            <View class="flex-1" />
          ) : null}
          {/* Working shelf (inline above its threads, only shown when non-empty) */}
          {props.workingShelfEnabled && workingThreads().length > 0 ? (
            <View class="pt-2 gap-1">
              <Button
                class="h-8 w-full flex-row items-center gap-2 px-2 rounded-md hover:bg-sidebar-row-hover"
                accessibilityLabel={t("Working")}
                onPress={() => workingOpen.set(!workingOpen())}
              >
                <Text class="text-xs font-medium text-muted-foreground">{t("Working")}</Text>
                <View class="flex-1" />
                <Text class="text-xs tabular-nums text-muted-foreground">
                  {workingThreads().length}
                </Text>
                <Icon
                  name={workingOpen() ? "chevron-down" : "chevron-right"}
                  size={12}
                  color={token("secondary-label")}
                />
              </Button>
              {workingOpen()
                ? buildSidebarBlocks(workingThreads()).map((b) =>
                    b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
                  )
                : null}
            </View>
          ) : null}

          {!(props.workingShelfEnabled && workingThreads().length > 0) &&
          snoozedThreads().length > 0 ? (
            <View class="flex-1" />
          ) : null}
          {/* Snoozed shelf (inline above its threads, only shown when non-empty) */}
          {snoozedThreads().length > 0 ? (
            <View class="pt-2 gap-1">
              <Button
                class="h-8 w-full flex-row items-center gap-2 px-2 rounded-md hover:bg-sidebar-row-hover"
                accessibilityLabel={t("Snoozed")}
                onPress={() => snoozedOpen.set(!snoozedOpen())}
              >
                <Text class="text-xs font-medium text-muted-foreground">{t("Snoozed")}</Text>
                <View class="flex-1" />
                <Text class="text-xs tabular-nums text-muted-foreground">
                  {snoozedThreads().length}
                </Text>
                <Icon
                  name={snoozedOpen() ? "chevron-down" : "chevron-right"}
                  size={12}
                  color={token("secondary-label")}
                />
              </Button>
              {snoozedOpen()
                ? buildSidebarBlocks(snoozedThreads()).map((b) =>
                    b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
                  )
                : null}
            </View>
          ) : null}

          {!(props.workingShelfEnabled && workingThreads().length > 0) &&
          snoozedThreads().length === 0 ? (
            <View class="flex-1" />
          ) : null}
          {/* Settled shelf (inline above its threads, matching Sidebar.tsx:4351-4369) */}
          <View class="pt-2 gap-1">
            <Button
              class="h-8 w-full flex-row items-center gap-2 px-2 rounded-md hover:bg-sidebar-row-hover"
              accessibilityLabel={t("Settled")}
              onPress={() => settledOpen.set(!settledOpen())}
            >
              <Text class="text-xs font-medium text-muted-foreground">{t("Settled")}</Text>
              <View class="flex-1" />
              <Text class="text-xs tabular-nums text-muted-foreground">
                {settledThreads().length}
              </Text>
              <Icon
                name={settledOpen() ? "chevron-down" : "chevron-right"}
                size={12}
                color={token("secondary-label")}
              />
            </Button>
            {settledOpen()
              ? buildSidebarBlocks(settledThreads()).map((b) =>
                  b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
                )
              : null}
          </View>
        </View>
      </Scroll>

      {props.agentNote ? (
        <View class="px-3 pb-1">
          <Text class="text-[11px] text-muted-foreground">
            {props.agentNote}
          </Text>
        </View>
      ) : null}
      {providerPillVisible() ? (
        <View class="mx-2 mb-1 flex-row items-center gap-2 rounded-lg border border-amber-600/25 bg-amber-500/10 px-2 py-1.5">
          <Icon name="info" size={13} color={token("warning")} />
          <Button
            class="flex-1 min-w-0"
            accessibilityLabel={
              props.providerUpdates.length === 1
                ? t("%{providers} still appears outdated. Review provider settings for details.", {
                    providers: props.providerUpdates[0]!.name,
                  })
                : t("%{providers} still appear outdated. Review provider settings for details.", {
                    providers: props.providerUpdates.map((u) => u.name).join(", "),
                  })
            }
            tooltip={
              props.providerUpdates.length === 1
                ? t("%{providers} still appears outdated. Review provider settings for details.", {
                    providers: props.providerUpdates[0]!.name,
                  })
                : t("%{providers} still appear outdated. Review provider settings for details.", {
                    providers: props.providerUpdates.map((u) => u.name).join(", "),
                  })
            }
            onPress={() => props.onOpenProviders()}
          >
            <Text class="text-xs font-medium text-amber-700 dark:text-amber-300">
              {props.providerUpdates.length === 1
                ? t("%{provider} still needs an update", {
                    provider: props.providerUpdates[0]!.name,
                  })
                : t("%{count} providers still need updates", {
                    count: String(props.providerUpdates.length),
                  })}
            </Text>
          </Button>
          <Button
            class="size-5 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Dismiss provider update notice")}
            tooltip={t("Dismiss until provider status changes")}
            onPress={() => pillDismissedKey.set(providerPillKey())}
          >
            <Icon name="x" size={12} color={token("secondary-label")} />
          </Button>
        </View>
      ) : null}
      <View class="flex-row items-center gap-1 border-t border-sidebar-border/50 px-2 py-1.5">
        <IconButton icon="settings" label={t("Settings")} onPress={props.onOpenSettings} />
        <IconButton icon="bot" label={t("Bots")} onPress={props.onOpenBots} />
        {props.navigationEntries.pullRequests ? (
          <IconButton icon="git-pull-request" label={t("Pull requests")} active={props.pullRequestsActive} onPress={props.onOpenPullRequests} />
        ) : null}
        {props.navigationEntries.issues ? (
          <IconButton icon="info" label={t("Issues")} active={props.issuesActive} onPress={props.onOpenIssues} />
        ) : null}
        {props.navigationEntries.usage ? (
          <IconButton icon="chart-column" label={t("Usage")} onPress={props.onOpenUsage} />
        ) : null}
      </View>
    </View>
  );
}
