import { Clipboard, colorScheme, Scroll, signal, Text, token, View } from "nsh";
import { Button, ContextMenu, Input, MenuItem, MenuSeparator, Submenu, TitleBar } from "nsh/base";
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
  if (thread.status === "idle" && thread.unread) {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="circle-check" size={14} />
        <Text class="text-xs font-medium" style={{ color: token("success-foreground") }}>{t("Done")}</Text>
      </View>
    );
  }
  return (
    <Text class="text-xs tabular-nums shrink-0" style={{ color: token("secondary-label") }}>
      {thread.updatedAt}
    </Text>
  );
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
  const armedDeleteId = signal<string | null>(null);
  const settledOpen = signal(false);
  const filteredThreads = (): Thread[] => {
    const q = query().trim().toLowerCase();
    return props.threads.filter(
      (th) =>
        !q ||
        th.title.toLowerCase().includes(q) ||
        projectOf(th.projectId).name.toLowerCase().includes(q) ||
        th.messages.some((m) => m.text.toLowerCase().includes(q)),
    );
  };
  const byPinned = (list: Thread[]): Thread[] =>
    [...list].sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
  const visibleThreads = (): Thread[] =>
    byPinned(filteredThreads().filter((t) => !t.settled));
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
  const renderThreadRow = (thread: Thread) => {
    const selected = thread.id === props.selectedId;
    const project = projectOf(thread.projectId);
    const editing = editingId() === thread.id;
    const hasDraft = props.draftThreadIds.includes(thread.id);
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
            <Text class="flex-1" style={{ color: token("secondary-label") }}>
              {thread.branch}
            </Text>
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
        popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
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
          onSelect={() => {
            if (armedDeleteId() === thread.id) {
              armedDeleteId.set(null);
              props.onDeleteThread(thread.id);
            } else {
              armedDeleteId.set(thread.id);
            }
          }}
        >
          <Icon name="trash-2" size={14} />
          <Text>{armedDeleteId() === thread.id ? t("Confirm delete") : t("Delete")}</Text>
        </MenuItem>
      </ContextMenu>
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
          {visibleThreads().map((thread) => renderThreadRow(thread))}
          {settledOpen()
            ? settledThreads().map((thread) => renderThreadRow(thread))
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
      </View>
    </View>
  );
}