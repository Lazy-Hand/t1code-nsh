import { Scroll, signal, Text, View } from "nsh";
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
      class="size-8 items-center justify-center rounded-md hover:bg-accent"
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
        <Icon name="shield-alert" size={12} color="#d97706" />
        <Text class="text-[11px] font-medium" style={{ color: "#d97706" }}>{t("Approval")}</Text>
      </View>
    );
  }
  if (thread.status === "idle") {
    return (
      <View class="flex-row items-center gap-1 shrink-0">
        <Icon name="circle-check" size={12} color="#16a34a" />
        <Text class="text-[11px] font-medium" style={{ color: "#16a34a" }}>{t("Done")}</Text>
      </View>
    );
  }
  return (
    <Text class="text-[11px] text-muted-foreground shrink-0">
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
  envIsDev: boolean;
  envVersion?: string;
}) {
  const query = signal("");
  const projectOf = (id: string) =>
    props.projects.find((p) => p.id === id) ?? props.projects[0];
  return (
    <View class="flex-1 bg-sidebar">
      <TitleBar
        class="h-[52px] flex-row items-center gap-1 pl-[76px] pr-2"
        style={{ backgroundColor: envTint(props.envMode, props.envIsDev) }}
      >
        <IconButton icon="panel-left" label={t("Toggle sidebar")} />
        <Text class="text-[15px] font-semibold text-sidebar-foreground">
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
      <View class="flex-row items-center px-3 py-2 gap-1">
        <Icon name="search" size={16} />
        <Input
          value={query()}
          onChange={(e) => query.set(e.value)}
          placeholder={t("Search")}
          accessibilityLabel={t("Search")}
          class="flex-1 text-sm"
        />
        <IconButton icon="folder-plus" label={t("Add project")} />
        <Button
          class="size-8 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={t("New thread")}
          onPress={props.onNewThread}
        >
          <Icon name="square-pen" size={16} />
        </Button>
      </View>
      <Scroll class="flex-1">
        <View class="px-2 pb-2 gap-0.5">
          {props.threads
            .filter((thread) => {
              const q = query().trim().toLowerCase();
              return (
                !q ||
                thread.title.toLowerCase().includes(q) ||
                projectOf(thread.projectId).name.toLowerCase().includes(q)
              );
            })
            .map((thread) => {
            const selected = thread.id === props.selectedId;
            const project = projectOf(thread.projectId);
            return (
              <Button
                class={`rounded-xl px-2.5 py-2 border ${
                  selected
                    ? "bg-sidebar-accent border-border shadow-sm"
                    : "border-transparent hover:bg-accent"
                }`}
                onPress={() => props.onSelect(thread.id)}
              >
                <View class="gap-1">
                  <View class="flex-row items-center gap-1.5">
                    {renderProjectBadge(project)}
                    <Text class="flex-1 text-xs text-muted-foreground">
                      {project.name}
                    </Text>
                    {renderStatusRight(thread)}
                  </View>
                  <Text
                    class={`text-sm leading-5 text-foreground ${
                      selected ? "font-medium" : ""
                    }`}
                  >
                    {thread.title}
                  </Text>
                  <View class="flex-row items-center gap-1.5">
                    <Icon name="git-branch" size={12} />
                    <Text class="flex-1 text-xs text-muted-foreground">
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
      <View class="flex-row items-center px-3 py-1.5">
        <Text class="flex-1 text-xs text-muted-foreground">{t("Settled")}</Text>
        <Text class="text-xs text-muted-foreground">
          {props.threads.filter((t) => t.status === "idle").length}
        </Text>
        <Icon name="chevron-right" size={12} />
      </View>
      <View class="flex-row items-center justify-between px-3 py-1.5 border-t border-sidebar-border">
        <IconButton icon="settings" label={t("Settings")} onPress={props.onOpenSettings} />
        <IconButton icon="package" label={t("Packages")} />
        <IconButton icon="git-branch" label={t("Source control")} />
        <IconButton icon="history" label={t("History")} />
        <IconButton icon="chart-column" label={t("Usage")} />
        <IconButton icon="rotate-cw" label={t("Refresh")} />
      </View>
    </View>
  );
}