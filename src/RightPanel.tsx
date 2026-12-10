import { colorScheme, Scroll, signal, Text, View, Image } from "nsh";
import { BrowserPanel } from "./BrowserPanel";
import { Button, DiffView, Menu, MenuItem, Tab, Tabs } from "nsh/base";
import type { GitActionId, GitQuickAction } from "./agent";
import { type Project } from "./data";
import { Icon } from "./Icon";
import { t, type TranslationKey } from "./i18n";
import { TerminalPane } from "./TerminalPane";
import { diffStats } from "./workspace";

export type RightTab = "diff" | "terminal" | "files" | "preview";

function DetailRow(props: {
  icon: string;
  iconColor?: string;
  label: string;
  trailing?: string;
  chevron?: boolean;
  onPress?: () => void;
}) {
  return (
    <Button
      class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      <Icon name={props.icon} size={15} color={props.iconColor} />
      <Text class="flex-1 text-sm text-foreground">{props.label}</Text>
      {props.trailing ? (
        <Text class="text-xs text-muted-foreground">{props.trailing}</Text>
      ) : null}
      {props.chevron ? <Icon name="chevron-down" size={14} /> : null}
    </Button>
  );
}

/** The thread-details popover: a floating card over the chat, top-right. */
const EDITOR_APPS = [
  { name: "Zed", app: "Zed" },
  { name: "VS Code", app: "Visual Studio Code" },
  { name: "Sublime Text", app: "Sublime Text" },
  { name: "Terminal", app: "Terminal" },
] as const;

export function DetailsCard(props: {
  project: Project;
  machineName: string;
  editorPath: string;
  onOpenEditor: (app: string) => void;
  onOpenFiles: () => void;
  branch: string;
  prs: string[];
  diffText: string;
  onOpenDiff: () => void;
  gitQuickAction: GitQuickAction;
  gitMenuItems: { id: GitActionId; label: GitQuickAction["label"]; disabled: boolean }[];
  onGitAction: (id: GitActionId) => void;
  onGitQuickPress: () => void;
}) {
  const prsExpanded = signal(true);
  const machineExpanded = signal(false);
  return (
    <View class="border border-border bg-card rounded-2xl shadow-md px-1.5 py-1.5 gap-0.5">
      <View class="flex-row items-center gap-2.5 rounded-md px-2 h-8">
        <Icon name="monitor" size={15} />
        <Text class="flex-1 text-sm text-foreground">{props.machineName}</Text>
        <Button
          class="size-7 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={t("Open files")}
          onPress={props.onOpenFiles}
        >
          <Icon name="folder" size={14} />
        </Button>
        <Button
          class="size-7 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={machineExpanded() ? t("Collapse") : t("Expand")}
          onPress={() => machineExpanded.set(!machineExpanded())}
        >
          <Icon name={machineExpanded() ? "chevron-up" : "chevron-down"} size={14} />
        </Button>
      </View>
      {machineExpanded() ? (
        <Text class="px-2 pb-1 text-xs text-muted-foreground">{props.editorPath || props.project.path}</Text>
      ) : null}
      <Menu
        trigger={
          <View class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent">
            <Icon name="square-arrow-out-up-right" size={15} />
            <Text class="flex-1 text-sm text-foreground">
              {t("Open in %{editor}", { editor: "Zed" })}
            </Text>
            <Icon name="chevron-down" size={14} />
          </View>
        }
        popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
      >
        {EDITOR_APPS.map((editor) => (
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => props.onOpenEditor(editor.app)}
          >
            <Text>{t(editor.name)}</Text>
          </MenuItem>
        ))}
      </Menu>
      <DetailRow icon="plus" label={t("Add project script")} />
      <View class="border-t border-border/60 my-1.5" />
      <DetailRow icon="git-branch" label={props.branch} chevron />
      {prsExpanded()
        ? props.prs.map((pr) => (
            <DetailRow icon="git-pull-request" iconColor="#7c3aed" label={pr} />
          ))
        : []}
      {props.prs.length ? (
        <Button
          class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
          accessibilityLabel={prsExpanded() ? t("Collapse pull requests") : t("Expand pull requests")}
          onPress={() => prsExpanded.set(!prsExpanded())}
        >
          <Icon name={prsExpanded() ? "chevron-up" : "chevron-down"} size={15} />
          <Text class="flex-1 text-sm text-foreground">
            {prsExpanded() ? t("Collapse") : t("Expand")}
          </Text>
        </Button>
      ) : null}
      <View class="border-t border-border/60 my-1.5" />
      <View class="flex-row items-center gap-1 px-2 pt-1">
        <Button
          class="flex-1 flex-row items-center gap-2 rounded-md px-2 h-8 hover:bg-accent"
          accessibilityLabel={t(props.gitQuickAction.label)}
          onPress={props.onGitQuickPress}
        >
          <Icon name="git-commit-horizontal" size={15} />
          <Text class="text-sm text-foreground">{t(props.gitQuickAction.label)}</Text>
        </Button>
        <Menu
          trigger={
            <View
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Git action options")}
            >
              <Icon name="chevron-down" size={15} />
            </View>
          }
          popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
        >
          {props.gitMenuItems.map((item) => (
            <MenuItem
              disabled={item.disabled}
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => props.onGitAction(item.id)}
            >
              <Text>{t(item.label)}</Text>
            </MenuItem>
          ))}
        </Menu>
      </View>
      {props.gitQuickAction.disabled && props.gitQuickAction.hint ? (
        <Text class="px-2 pb-1 text-xs text-muted-foreground">
          {t(props.gitQuickAction.hint)}
        </Text>
      ) : null}
      <Button
        class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
        accessibilityLabel={t("Changes")}
        onPress={props.onOpenDiff}
      >
        <Icon name="file-diff" size={15} />
        <Text class="text-sm text-foreground">{t("Changes")}</Text>
        <Text class="text-xs text-muted-foreground">{t("vs origin/main")}</Text>
        <View class="flex-1" />
        <Text class="text-xs font-medium" style={{ color: "#16a34a" }}>
          +{diffStats(props.diffText).additions}
        </Text>
        <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
          -{diffStats(props.diffText).deletions}
        </Text>
      </Button>
    </View>
  );
}

const PICKER_ROWS: { icon: string; label: TranslationKey; shortcut: string; tab?: RightTab }[] = [
  { icon: "globe", label: "Browser", shortcut: "B", tab: "preview" },
  { icon: "terminal", label: "Terminal", shortcut: "T", tab: "terminal" },
  { icon: "folder", label: "Files", shortcut: "F", tab: "files" },
  { icon: "file-diff", label: "Diff", shortcut: "D", tab: "diff" },
  { icon: "git-pull-request", label: "PR", shortcut: "P" },
  { icon: "link-2", label: "Linked items", shortcut: "L" },
  { icon: "smartphone", label: "Devices", shortcut: "M" },
  { icon: "message-square", label: "Side chat", shortcut: "S" },
];

/** The collapsible third column: surface picker when nothing is selected. */
export function RightColumn(props: {
  tab: RightTab | null;
  onSelectTab: (tab: RightTab) => void;
  onClose: () => void;
  files: string[];
  filesNote: string;
  diffText: string;
  diffNote: string;
  codeFontFamily: string;
  codeFontSize: number;
  wordWrap: boolean;
  terminalFontFamily: string;
  terminalFontSize: number;
  htmlPreviewMaxWidth?: number;
  browserHomepage?: string;
  browserRestoreTabs?: boolean;
  browserSearchTemplate?: string;
  diffColorScheme: string;
  onSelectFile?: (relPath: string) => void;
  previewFile?: { path: string; kind: string; content: string; absPath: string; truncated: boolean } | null;
  cwd?: string;
  diffLayout?: "split" | "unified";
  diffIgnoreWhitespace?: boolean;
  diffExpandAll?: boolean;
}) {
  const fileRows = () => {
    const stack: string[] = [];
    return props.files.map((label) => {
      const depth = Math.floor((label.length - label.trimStart().length) / 2);
      const trimmed = label.trim();
      const isDir = trimmed.endsWith("/");
      const name = isDir ? trimmed.slice(0, -1) : trimmed;
      stack.length = depth;
      const relPath = isDir ? "" : [...stack.slice(0, depth), name].join("/");
      if (isDir) stack[depth] = name;
      return { depth, name, isDir, relPath };
    });
  };
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row items-center px-2 py-1.5">
        <Button
          class="size-8 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={t("New panel tab")}
        >
          <Icon name="plus" size={15} />
        </Button>
        <View class="flex-1" />
        <Button
          class="size-8 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={t("Close panel")}
          onPress={props.onClose}
        >
          <Icon name="panel-right" size={15} />
        </Button>
      </View>
      {props.tab === null ? (
        <View class="flex-1 px-6 pt-16 gap-1">
          <Text class="text-sm font-medium text-foreground text-center pb-3">{t("Open panel")}</Text>
          {PICKER_ROWS.map((row) => (
            <Button
              class="flex-row items-center gap-2.5 rounded-md px-2 h-9 hover:bg-accent"
              accessibilityLabel={t(row.label)}
              onPress={row.tab ? () => props.onSelectTab(row.tab as RightTab) : undefined}
            >
              <Icon name={row.icon} size={15} />
              <Text class="flex-1 text-sm text-foreground">{t(row.label)}</Text>
              {row.label === "Browser" ? (
                <Icon name="chevron-down" size={14} />
              ) : null}
              <View class="border border-border rounded px-1.5 py-0.5 bg-muted">
                <Text class="text-[10px] text-muted-foreground">
                  {row.shortcut}
                </Text>
              </View>
            </Button>
          ))}
        </View>
      ) : (
        <View class="flex-1">
          <Tabs class="flex-row gap-1 px-3 py-1 border-b border-border/60">
            <Tab
              selected={props.tab === "preview"}
              onPress={() => props.onSelectTab("preview")}
              class="px-2 py-1 flex-row items-center gap-1.5"
            >
              <Icon name="globe" size={14} />
              <Text class="text-sm text-foreground">Browser</Text>
            </Tab>
            <Tab
              selected={props.tab === "diff"}
              onPress={() => props.onSelectTab("diff")}
              class="px-2 py-1 flex-row items-center gap-1.5"
            >
              <Icon name="file-diff" size={14} />
              <Text class="text-sm text-foreground">Diff</Text>
            </Tab>
            <Tab
              selected={props.tab === "terminal"}
              onPress={() => props.onSelectTab("terminal")}
              class="px-2 py-1 flex-row items-center gap-1.5"
            >
              <Icon name="terminal" size={14} />
              <Text class="text-sm text-foreground">Terminal</Text>
            </Tab>
            <Tab
              selected={props.tab === "files"}
              onPress={() => props.onSelectTab("files")}
              class="px-2 py-1 flex-row items-center gap-1.5"
            >
              <Icon name="folder" size={14} />
              <Text class="text-sm text-foreground">Files</Text>
            </Tab>
          </Tabs>
          {props.tab === "preview" ? (
            <View class="flex-1 px-3 py-3">
              <BrowserPanel
                cwd={props.cwd}
                maxWidth={props.htmlPreviewMaxWidth}
                homepage={props.browserHomepage}
                restoreTabs={props.browserRestoreTabs}
                searchTemplate={props.browserSearchTemplate}
              />
            </View>
          ) : props.tab === "diff" ? (
            <View class="flex-1 px-3 py-3 gap-2">
              <Text class="text-xs text-muted-foreground">{props.diffNote}</Text>
              <DiffView
              patch={props.diffText}
              class="flex-1"
              fontFamily={props.codeFontFamily}
              fontSize={props.codeFontSize}
              softWrap={props.wordWrap}
              layout={props.diffLayout}
              ignoreWhitespace={props.diffIgnoreWhitespace}
              expandAll={props.diffExpandAll}
              styles={
                props.diffColorScheme === "blue-orange"
                  ? colorScheme() === "dark"
                    ? {
                        lineAdded: { backgroundColor: "#1e3a5f" },
                        wordAdded: { color: "#60a5fa" },
                        indicatorAdded: { backgroundColor: "#60a5fa" },
                        lineDeleted: { backgroundColor: "#431407" },
                        wordDeleted: { color: "#fb923c" },
                        indicatorDeleted: { backgroundColor: "#fb923c" },
                      }
                    : {
                        lineAdded: { backgroundColor: "#dbeafe" },
                        wordAdded: { color: "#2563eb" },
                        indicatorAdded: { backgroundColor: "#2563eb" },
                        lineDeleted: { backgroundColor: "#ffedd5" },
                        wordDeleted: { color: "#ea580c" },
                        indicatorDeleted: { backgroundColor: "#ea580c" },
                      }
                  : undefined
              }
            />
            </View>
          ) : props.tab === "terminal" ? (
            <View class="flex-1 px-3 py-3">
              <TerminalPane
                note="Shell in a PTY (python broker) — resize follows the pane"
                fontFamily={props.terminalFontFamily}
                fontSize={props.terminalFontSize}
                cwd={props.cwd}
              />
            </View>
          ) : (
            <View class="flex-1 px-3 py-3 gap-1">
              <Text class="text-xs text-muted-foreground pb-1">{props.filesNote}</Text>
              <Scroll class="max-h-[42%]">
                <View class="gap-0.5 pb-2">
                  {fileRows().map((row) => (
                    <Button
                      class="h-6 flex-row items-center gap-1.5 rounded-md px-1.5 hover:bg-accent"
                      accessibilityLabel={row.relPath || row.name}
                      onPress={() => {
                        if (!row.isDir && props.onSelectFile) props.onSelectFile(row.relPath);
                      }}
                    >
                      <View style={{ width: row.depth * 14 }} />
                      {row.isDir ? (
                        <Icon name="folder" size={13} />
                      ) : (
                        <View class="w-[13px]" />
                      )}
                      <Text class={`text-xs text-foreground ${row.isDir ? "font-medium" : "font-mono"}`}>
                        {row.name}
                      </Text>
                    </Button>
                  ))}
                </View>
              </Scroll>
              {props.previewFile ? (
                <View class="flex-1 border-t border-border pt-2 gap-1 min-h-0">
                  <Text class="text-xs font-medium text-foreground">{props.previewFile.path}</Text>
                  {props.previewFile.kind === "image" ? (
                    <Image src={props.previewFile.absPath} class="flex-1" />
                  ) : props.previewFile.kind === "text" ? (
                    <Scroll class="flex-1">
                      <Text class="text-xs text-foreground font-mono">{props.previewFile.content}</Text>
                    </Scroll>
                  ) : props.previewFile.kind === "binary" ? (
                    <Text class="text-xs text-muted-foreground">{t("Binary file — preview not available.")}</Text>
                  ) : (
                    <Text class="text-xs text-red-600">{props.previewFile.content}</Text>
                  )}
                  {props.previewFile.truncated ? (
                    <Text class="text-xs text-muted-foreground">{t("Preview truncated.")}</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </View>
      )}
    </View>
  );
}