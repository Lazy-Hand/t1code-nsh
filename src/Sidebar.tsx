import { Clipboard, colorScheme, keymap, Scroll, signal, Text, token, View } from "nsh";
import { canSnoozeThread, isThreadSnoozed, orderThreadsForJump, resolveSnoozePresets, snoozeWakeLabel } from "./agent";
import type { BotRecord, NavigationEntries, SnoozePresetSetting } from "./persistence";
import { Button, ContextMenu, Input, Menu, MenuItem, MenuSeparator, Submenu, TitleBar } from "nsh/base";
import { Menu as DesktopMenu } from "nsh/desktop";
import type { Project, Thread } from "./data";
import { Icon } from "./Icon";
import { t } from "./i18n";

function IconButton(props: {
  icon: string;
  label: string;
  color?: string;
  onPress?: () => void;
}) {
  return (
    <Button
      class="size-8 items-center justify-center rounded-lg hover:bg-sidebar-row-hover"
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Button>
  );
}

// Plain functions (not JSX components) so list rows re-execute when the
// parent re-renders — nested component instances are reused by position.
function renderProjectBadge(project: Project) {
  return (
    <View
      class="size-4 items-center justify-center rounded-[4px] shrink-0"
      style={{ backgroundColor: project.badgeColor }}
    >
      <Text class="text-[9px] font-bold text-white">{project.initials}</Text>
    </View>
  );
}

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

function envTint(mode: string, isDev: boolean): string | undefined {
  // Original artwork modes tint the sidebar header backdrop. NSH has no
  // artwork asset here, so a solid translucent tint stands in (dev teal /
  // nightly violet); "artwork" follows the channel like the original.
  if (mode === "dev-artwork" || (mode === "artwork" && isDev)) {
    return "rgba(13,148,136,0.12)";
  }
  if (mode === "nightly-artwork") return "rgba(124,58,237,0.12)";
  return undefined;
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
  onNewThread: () => void;
  onOpenSettings: () => void;
  onArchiveThread: (id: string) => void;
  onTogglePinThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onRenameThread: (id: string, title: string) => void;
  onToggleSidebar: () => void;
  onAddProject: () => void;
  onOpenBots: () => void;
  draftThreadIds: string[];
  onSettleThread: (id: string, settled: boolean) => void;
  onMarkUnread: (id: string, unread: boolean) => void;
  onMoveThreadToProject: (id: string, projectId: string) => void;
  onNewThreadOnBranch: (id: string) => void;
  onRegenerateTitle: (id: string) => void;
  onDiscardDraft: (id: string) => void;
  onOpenProjectSettings: () => void;
  groupsEnabled: boolean;
  snoozePresets: SnoozePresetSetting[];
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
  onOpenUsage: () => void;
  bots: BotRecord[];
  onOpenBotHomeChat: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onEditBot: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onDeleteBot: (slug: string) => void;
  envMode: string;
  groupingMode: string;
  envIsDev: boolean;
  envVersion?: string;
}) {
  const query = signal("");
  const projectOf = (id: string) =>
    props.projects.find((p) => p.id === id) ?? props.projects[0];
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
  const botsOpen = signal(true);
  const collapsedBotSlugs = signal<string[]>([]);
  const filteredThreads = (): Thread[] => {
    const q = query().trim().toLowerCase();
    const list = props.threads.filter(
      (th) =>
        !th.botSlug &&
        (!q ||
        th.title.toLowerCase().includes(q) ||
        projectOf(th.projectId).name.toLowerCase().includes(q) ||
        th.messages.some((m) => m.text.toLowerCase().includes(q))),
    );
    return props.groupsEnabled ? list : list.map((t) => ({ ...t, group: undefined }));
  };
  const byPinned = (list: Thread[]): Thread[] =>
    [...list].sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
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
        submenu: props.projects.map((p) => ({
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
    const rowView = (
      <View
        class={`rounded-md px-2.5 py-2 border border-transparent ${
          selected ? "bg-sidebar-row-active" : "hover:bg-sidebar-row-hover"
        }`}
        style={
          selected && colorScheme() === "light"
            ? { boxShadow: `inset 0 0 0 1px ${token("sidebar-border")}` }
            : undefined
        }
        onPress={() => props.onSelect(thread.id)}
      >
        <View class="gap-1">
          <View class="flex-row items-center gap-1.5 h-5">
            {renderProjectBadge(project)}
            <Text class="flex-1 text-xs" style={{ color: token("secondary-label") }}>
              {project.name}
            </Text>
            {hasDraft ? (
              <View tooltip={t("Unsent draft")}>
                <Icon name="square-pen" size={12} color={token("secondary-label")} />
              </View>
            ) : null}
            {thread.pinned ? (
              <Icon name="star" size={12} color={token("secondary-label")} />
            ) : null}
            {renderStatusRight(thread)}
          </View>
          {editing ? (
            <View class="flex-row items-center gap-1">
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
          ) : (
            <Text
              class={`text-sm leading-5 text-foreground ${
                selected || thread.status !== "idle" || thread.unread
                  ? "font-medium"
                  : ""
              }`}
            >
              {thread.title}
            </Text>
          )}
          <View class="flex-row items-center gap-1.5 mt-0.5 min-h-4 text-xs">
            <Icon name="git-branch" size={12} color={token("secondary-label")} />
            <Text style={{ color: token("secondary-label") }}>
              {thread.branch}
            </Text>
            {thread.updatedAt ? (
              <>
                <Text class="shrink-0" style={{ color: token("secondary-label") }}>
                  {"\u00b7"}
                </Text>
                <Text class="shrink-0 tabular-nums" style={{ color: token("secondary-label") }}>
                  {thread.updatedAt}
                </Text>
              </>
            ) : null}
            <View class="flex-1" />
            {jumpIndex >= 0 && jumpIndex < 9 ? (
              <Text class="text-[10px] text-muted-foreground">
                {keymap.label("mod+" + String(jumpIndex + 1))}
              </Text>
            ) : null}
            <Icon
              name="asterisk"
              size={14}
              color={thread.status === "running" ? "#c2410c" : "#8e8e93"}
            />
          </View>
        </View>
      </View>
    );
    return (
      <ContextMenu
        trigger={rowView}
        popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
      >
        {props.groupsEnabled && thread.group ? (
          <MenuItem class={itemClass} onSelect={() => props.onSetThreadGroup(thread.id, null)}>
            <Icon name="undo-2" size={14} />
            <Text>{t("Remove from group")}</Text>
          </MenuItem>
        ) : null}
        <Submenu
          trigger={submenuTrigger(
            thread.group ? t("Move to group…") : t("Add to group…"),
            "folder-tree",
          )}
          back={backRow}
        >
          {[...new Map(props.threads.filter((x) => x.group?.id !== thread.group?.id).flatMap((x) => (x.group ? [[x.group.id, x.group] as const] : []))).values()]
            .sort((a, b) => a.name.localeCompare(b.name))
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
        <MenuItem class={itemClass} onSelect={() => props.onTogglePinThread(thread.id)}>
          <Icon name="star" size={14} />
          <Text>{thread.pinned ? t("Unpin thread") : t("Pin thread")}</Text>
        </MenuItem>
        <MenuItem
          class={itemClass}
          onSelect={() => props.onSettleThread(thread.id, !thread.settled)}
        >
          <Icon name="circle-check" size={14} />
          <Text>{thread.settled ? t("Un-settle thread") : t("Settle thread")}</Text>
        </MenuItem>
        {!thread.settled && canSnoozeThread(thread) && !isThreadSnoozed(thread, Date.now()) ? (
          <Submenu trigger={submenuTrigger(t("Snooze"), "history")} back={backRow}>
            {resolveSnoozePresets(props.snoozePresets, Date.now()).map((preset) => (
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
          </Submenu>
        ) : null}
        {isThreadSnoozed(thread, Date.now()) ? (
          <MenuItem class={itemClass} onSelect={() => props.onWakeThread(thread.id)}>
            <Icon name="play" size={14} />
            <Text>{t("Wake thread now")}</Text>
          </MenuItem>
        ) : null}
        {thread.wokeAt ? (
          <MenuItem class={itemClass} onSelect={() => props.onDismissWoke(thread.id)}>
            <Icon name="x" size={14} />
            <Text>{t("Dismiss Woke notification")}</Text>
          </MenuItem>
        ) : null}
        <MenuItem
          class={itemClass}
          onSelect={() => {
            renameDraft.set(thread.title);
            editingId.set(thread.id);
          }}
        >
          <Icon name="square-pen" size={14} />
          <Text>{t("Rename thread")}</Text>
        </MenuItem>
        {firstUser ? (
          <MenuItem class={itemClass} onSelect={() => props.onRegenerateTitle(thread.id)}>
            <Icon name="rotate-cw" size={14} />
            <Text>{t("Regenerate title")}</Text>
          </MenuItem>
        ) : null}
        {hasCompletedRun && thread.status !== "running" && !thread.unread ? (
          <MenuItem class={itemClass} onSelect={() => props.onMarkUnread(thread.id, true)}>
            <Icon name="eye" size={14} />
            <Text>{t("Mark unread")}</Text>
          </MenuItem>
        ) : null}
        {thread.unread ? (
          <MenuItem class={itemClass} onSelect={() => props.onMarkUnread(thread.id, false)}>
            <Icon name="eye" size={14} />
            <Text>{t("Mark read")}</Text>
          </MenuItem>
        ) : null}
        {thread.branch ? (
          <MenuItem class={itemClass} onSelect={() => props.onNewThreadOnBranch(thread.id)}>
            <Icon name="git-branch" size={14} />
            <Text>{t("New thread on %{branch}", { branch: thread.branch })}</Text>
          </MenuItem>
        ) : null}
        {props.groupsEnabled && otherProjects.length ? (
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
        <Submenu trigger={submenuTrigger(t("Copy"), "copy")} back={backRow}>
          <MenuItem class={itemClass} onSelect={() => copy(project.path)}>
            <Text>{t("Path")}</Text>
          </MenuItem>
          {thread.branch ? (
            <MenuItem class={itemClass} onSelect={() => copy(thread.branch)}>
              <Text>{t("Branch")}</Text>
            </MenuItem>
          ) : null}
          <MenuItem
            class={itemClass}
            onSelect={() =>
              copy([thread.title, ...thread.messages.map((m) => m.text)].join("\n\n"))
            }
          >
            <Text>{t("Thread")}</Text>
          </MenuItem>
          <MenuItem class={itemClass} onSelect={() => copy(thread.id)}>
            <Text>{t("Thread ID")}</Text>
          </MenuItem>
        </Submenu>
        {hasDraft ? (
          <MenuItem class={itemClass} onSelect={() => props.onDiscardDraft(thread.id)}>
            <Icon name="x" size={14} />
            <Text>{t("Discard draft")}</Text>
          </MenuItem>
        ) : null}
        <MenuItem class={itemClass} onSelect={() => props.onOpenProjectSettings()}>
          <Icon name="settings-2" size={14} />
          <Text>{t("Project settings")}</Text>
        </MenuItem>
        <MenuSeparator class="my-1 h-px bg-border" />
        <MenuItem class={itemClass} onSelect={() => props.onArchiveThread(thread.id)}>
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
      <TitleBar
        class="h-[52px] flex-row items-center gap-1 pl-[76px] pr-3"
        style={{ backgroundColor: envTint(props.envMode, props.envIsDev) }}
      >
        <IconButton icon="panel-left" label={t("Toggle sidebar")} onPress={props.onToggleSidebar} />
        <Text class="text-sm font-medium tracking-tight text-sidebar-foreground">
          t1code-nsh
        </Text>
        {props.envMode === "pill" ? (
          <View class="border border-border rounded-full px-1.5 py-0.5 bg-background">
            <Text class="text-[10px] font-medium text-foreground">
              {props.envIsDev ? t("Dev") : (props.envVersion ?? t("Release"))}
            </Text>
          </View>
        ) : null}
      </TitleBar>
      <View class="flex-row items-center px-2 pt-2 pb-2 gap-1">
        <View class="pl-2 shrink-0">
          <Icon name="search" size={16} />
        </View>
        <Input
          value={query()}
          onChange={(e) => query.set(e.value)}
          placeholder={t("Search")}
          accessibilityLabel={t("Search")}
          class="flex-1 h-8 text-sm font-medium"
        />
        <Button
          class="size-7 items-center justify-center rounded-lg hover:bg-sidebar-row-hover"
          accessibilityLabel={t("Add project")}
          onPress={props.onAddProject}
        >
          <Icon name="folder-plus" size={16} />
        </Button>
        <Button
          class="size-7 items-center justify-center rounded-lg hover:bg-sidebar-row-hover"
          accessibilityLabel={t("New thread")}
          onPress={props.onNewThread}
        >
          <Icon name="square-pen" size={16} />
        </Button>
      </View>
      <Scroll class="flex-1">
        <View class="px-2 pt-2 pb-2 gap-1">
          {buildSidebarBlocks(visibleThreads()).map((b) =>
            b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
          )}
          <View class="pt-2">
            <View class="flex-row items-center">
              <Button
                class="h-7 flex-1 flex-row items-center gap-1.5 px-1 hover:bg-sidebar-row-hover rounded-md"
                accessibilityLabel={t("Bots")}
                onPress={() => botsOpen.set(!botsOpen())}
              >
                <Icon name={botsOpen() ? "chevron-down" : "chevron-right"} size={12} />
                <Text class="text-xs font-medium text-muted-foreground">{t("Bots")}</Text>
                <Text class="text-xs tabular-nums text-muted-foreground">
                  {props.bots.length}
                </Text>
              </Button>
              <Button
                class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-row-hover"
                accessibilityLabel={t("New bot")}
                onPress={() => props.onOpenBots()}
              >
                <Icon name="plus" size={14} />
              </Button>
            </View>
            {botsOpen()
              ? props.bots.length
                ? props.bots.map((bot) => renderBotRow(bot))
                : (
                    <Text class="px-2 py-1 text-xs text-muted-foreground">{t("No bots yet")}</Text>
                  )
              : []}
          </View>
          {props.workingShelfEnabled && workingOpen()
            ? buildSidebarBlocks(workingThreads()).map((b) =>
                b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
              )
            : []}
          {snoozedOpen()
            ? buildSidebarBlocks(snoozedThreads()).map((b) =>
                b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
              )
            : []}
          {settledOpen()
            ? buildSidebarBlocks(settledThreads()).map((b) =>
              b.kind === "group" ? renderGroupBlock(b) : renderThreadRow(b.thread),
            )
            : []}
        </View>
      </Scroll>
      {props.agentNote ? (
        <View class="px-3 pb-1">
          <Text class="text-[11px] text-muted-foreground">
            {props.agentNote}
          </Text>
        </View>
      ) : null}
      {props.workingShelfEnabled ? (
        <Button
          class="h-8 w-full flex-row items-center gap-2 px-[10px] hover:bg-sidebar-row-hover"
          accessibilityLabel={t("Working")}
          onPress={() => workingOpen.set(!workingOpen())}
        >
          <Text class="text-xs font-medium text-muted-foreground">{t("Working")}</Text>
          <View class="flex-1" />
          <Text class="text-xs tabular-nums text-muted-foreground">
            {props.threads.filter((t) => t.status === "running" || t.status === "waiting").length}
          </Text>
          <Icon name={workingOpen() ? "chevron-down" : "chevron-right"} size={12} />
        </Button>
      ) : null}
      <Button
        class="h-8 w-full flex-row items-center gap-2 px-[10px] hover:bg-sidebar-row-hover"
        accessibilityLabel={t("Snoozed")}
        onPress={() => snoozedOpen.set(!snoozedOpen())}
      >
        <Text class="text-xs font-medium text-muted-foreground">{t("Snoozed")}</Text>
        <View class="flex-1" />
        <Text class="text-xs tabular-nums text-muted-foreground">
          {props.threads.filter((t) => isThreadSnoozed(t, Date.now())).length}
        </Text>
        <Icon name={snoozedOpen() ? "chevron-down" : "chevron-right"} size={12} />
      </Button>
      <Button
        class="h-8 w-full flex-row items-center gap-2 px-[10px] hover:bg-sidebar-row-hover"
        accessibilityLabel={t("Settled")}
        onPress={() => settledOpen.set(!settledOpen())}
      >
        <Text class="text-xs font-medium text-muted-foreground">{t("Settled")}</Text>
        <View class="flex-1" />
        <Text class="text-xs tabular-nums text-muted-foreground">
          {props.threads.filter((t) => t.settled).length}
        </Text>
        <Icon name={settledOpen() ? "chevron-down" : "chevron-right"} size={12} />
      </Button>
      <View class="flex-row items-center gap-1 px-2 pt-1 pb-2">
        <IconButton icon="settings" label={t("Settings")} onPress={props.onOpenSettings} />
        <IconButton icon="bot" label={t("Bots")} onPress={props.onOpenBots} />
        {props.navigationEntries.pullRequests ? (
          <IconButton icon="git-pull-request" label={t("Pull requests")} onPress={props.onOpenPullRequests} />
        ) : null}
        {props.navigationEntries.issues ? (
          <IconButton icon="info" label={t("Issues")} onPress={props.onOpenIssues} />
        ) : null}
        {props.navigationEntries.usage ? (
          <IconButton icon="chart-column" label={t("Usage")} onPress={props.onOpenUsage} />
        ) : null}
      </View>
    </View>
  );
}