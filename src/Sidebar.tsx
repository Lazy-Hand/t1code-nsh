import { colorScheme, Scroll, signal, Text, token, View } from "nsh";
import { Button, Input, TitleBar } from "nsh/base";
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
  if (thread.status === "idle") {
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
  const visibleThreads = (): Thread[] => {
    const q = query().trim().toLowerCase();
    return props.threads.filter(
      (th) =>
        !q ||
        th.title.toLowerCase().includes(q) ||
        projectOf(th.projectId).name.toLowerCase().includes(q),
    );
  };
  return (
    <View class="flex-1 bg-sidebar">
      <TitleBar
        class="h-[52px] flex-row items-center gap-1 pl-[76px] pr-3"
        style={{ backgroundColor: envTint(props.envMode, props.envIsDev) }}
      >
        <IconButton icon="panel-left" label={t("Toggle sidebar")} />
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
          {visibleThreads().map((thread) => {
            const selected = thread.id === props.selectedId;
            const project = projectOf(thread.projectId);
            return (
              <Button
                class={`rounded-md px-2.5 py-2 border border-transparent text-left ${
                  selected
                    ? "bg-sidebar-row-active"
                    : "hover:bg-sidebar-row-hover"
                }`}
                style={
                  selected && colorScheme() === "light"
                    ? {
                        boxShadow: `inset 0 0 0 1px ${token("sidebar-border")}`,
                      }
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
                    {renderStatusRight(thread)}
                  </View>
                  <Text
                    class={`text-sm leading-5 text-foreground ${
                      selected || thread.status !== "idle" ? "font-medium" : ""
                    }`}
                  >
                    {thread.title}
                  </Text>
                  <View class="flex-row items-center gap-1.5 mt-0.5 min-h-4 text-xs">
                    <Icon name="git-branch" size={12} color={token("secondary-label")} />
                    <Text class="flex-1" style={{ color: token("secondary-label") }}>
                      {thread.branch}
                    </Text>
                    <Icon
                      name="asterisk"
                      size={14}
                      color={
                        thread.status === "running" ? "#c2410c" : "#8e8e93"
                      }
                    />
                  </View>
                </View>
              </Button>
            );
          })}
        </View>
      </Scroll>
      {props.agentNote ? (
        <View class="px-3 pb-1">
          <Text class="text-[11px] text-muted-foreground">
            {props.agentNote}
          </Text>
        </View>
      ) : null}
      <View class="h-8 flex-row items-center gap-2 px-[10px]">
        <Text class="text-xs font-medium text-muted-foreground">{t("Settled")}</Text>
        <View class="flex-1" />
        <Text class="text-xs tabular-nums text-muted-foreground">
          {props.threads.filter((t) => t.status === "idle").length}
        </Text>
        <Icon name="chevron-right" size={12} />
      </View>
      <View class="flex-row items-center gap-1 px-2 pt-1 pb-2">
        <IconButton icon="settings" label={t("Settings")} onPress={props.onOpenSettings} />
        <IconButton icon="bot" label={t("Bots")} />
        <IconButton icon="chart-column" label={t("Usage")} />
      </View>
    </View>
  );
}