import { Clipboard, colorScheme, effect, Image, Scroll, signal, Text, View } from "nsh";
import { BrowserPanel } from "./BrowserPanel";
import { Button, DiffView, Input, Menu, MenuItem } from "nsh/base";
import type { GitActionId, GitQuickAction, SshProbeResult } from "./agent";
import { type Project, type Thread } from "./data";
import { Icon } from "./Icon";
import { t, type TranslationKey } from "./i18n";
import { PROJECT_ACTION_ICON_NAMES, type DeviceHostsState, type ProjectAction, type SshDeviceHost } from "./persistence";
import { TerminalPane } from "./TerminalPane";
import { diffStats } from "./workspace";
import type { ThreadDetailsItemId } from "./threadDetailsItems";

export type RightTab =
  | "diff"
  | "terminal"
  | "files"
  | "preview"
  | "pr"
  | "linked"
  | "devices"
  | "side-chat";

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

// Thread details card placement, from the original threadDetailsCardLayout.ts
// + canvasStore.ts: the card is a resident inline floating card when the
// canvas fits it beside the chat lane, and falls back to a popover anchored
// to the SquareMenu toggle when it does not. Values verbatim: gap 12
// (THREAD_DETAILS_CARD_GAP), width 280 (--thread-details-panel-width:
// 17.5rem), clearance 32 (DETAILS_CARD_CLEARANCE), lane padding 48
// (chat lane probe ps-12 at sm+), min chat width 640 (probe min-w-[40rem]),
// minimum card height 160.
export const THREAD_DETAILS_CARD_GAP = 12;
export const THREAD_DETAILS_CARD_WIDTH = 280;
export const THREAD_DETAILS_CARD_CLEARANCE = 32;
export const THREAD_DETAILS_LANE_PADDING = 48;
export const THREAD_DETAILS_MIN_CHAT_WIDTH = 640;
export const THREAD_DETAILS_CARD_MIN_HEIGHT = 160;

export function resolveThreadDetailsCardMode(
  canvasWidth: number,
  canvasHeight: number,
): "inline" | "popover" {
  const fitsWidth =
    canvasWidth -
      THREAD_DETAILS_CARD_WIDTH -
      THREAD_DETAILS_CARD_GAP -
      THREAD_DETAILS_CARD_CLEARANCE -
      THREAD_DETAILS_LANE_PADDING >=
    THREAD_DETAILS_MIN_CHAT_WIDTH;
  const fitsHeight =
    canvasHeight - THREAD_DETAILS_CARD_GAP * 2 >= THREAD_DETAILS_CARD_MIN_HEIGHT;
  return fitsWidth && fitsHeight ? "inline" : "popover";
}

/** The thread-details card: a floating card over the chat, top-right —
 *  resident inline by default, popover-anchored when the canvas is narrow. */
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
  projectActions?: ProjectAction[];
  onRunProjectAction?: (action: ProjectAction) => void;
  onOpenProjectSettings?: () => void;
  onOpenPr?: () => void;
  branch: string;
  prs: string[];
  diffText: string;
  onOpenDiff: () => void;
  gitQuickAction: GitQuickAction;
  gitMenuItems: { id: GitActionId; label: GitQuickAction["label"]; disabled: boolean }[];
  onGitAction: (id: GitActionId) => void;
  onGitQuickPress: () => void;
  /** Thread-details item visibility (threadDetailsItems.ts); missing = shown. */
  visibility?: Partial<Record<ThreadDetailsItemId, boolean>>;
}) {
  const prsExpanded = signal(true);
  const machineExpanded = signal(false);
  const vis = (id: ThreadDetailsItemId) => props.visibility?.[id] ?? true;
  return (
    <View class="border border-border bg-card rounded-2xl shadow-md px-1.5 py-1.5 gap-0.5">
      {vis("environment") ? (
        <>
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
        </>
      ) : null}
      {vis("openIn") ? (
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
      ) : null}
      {vis("scripts") ? (
        <>
      {(props.projectActions ?? []).map((a) => (
        <DetailRow
          icon={PROJECT_ACTION_ICON_NAMES[a.icon ?? "play"]}
          label={a.name || a.command}
          trailing={a.keybinding}
          onPress={() => props.onRunProjectAction?.(a)}
        />
      ))}
      <DetailRow
        icon="plus"
        label={t("Add project script")}
        onPress={props.onOpenProjectSettings}
      />
        </>
      ) : null}
      {vis("scripts") && (vis("branch") || vis("gitActions") || vis("changes")) ? (
        <View class="border-t border-border/60 my-1.5" />
      ) : null}
      {vis("branch") ? (
        <>
      <DetailRow icon="git-branch" label={props.branch} chevron />
      {prsExpanded()
        ? props.prs.map((pr) => (
            <DetailRow
              icon="git-pull-request"
              iconColor="#7c3aed"
              label={pr}
              onPress={props.onOpenPr}
            />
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
        </>
      ) : null}
      {vis("branch") && (vis("gitActions") || vis("changes")) ? (
        <View class="border-t border-border/60 my-1.5" />
      ) : null}
      {vis("gitActions") ? (
        <>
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
        </>
      ) : null}
      {vis("changes") ? (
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
      ) : null}
    </View>
  );
}

const PICKER_ROWS: { icon: string; label: TranslationKey; shortcut: string; tab: RightTab }[] = [
  { icon: "globe", label: "Browser", shortcut: "B", tab: "preview" },
  { icon: "terminal", label: "Terminal", shortcut: "T", tab: "terminal" },
  { icon: "folder", label: "Files", shortcut: "F", tab: "files" },
  { icon: "file-diff", label: "Diff", shortcut: "D", tab: "diff" },
  { icon: "git-pull-request", label: "PR", shortcut: "P", tab: "pr" },
  { icon: "link-2", label: "Linked items", shortcut: "L", tab: "linked" },
  { icon: "smartphone", label: "Devices", shortcut: "M", tab: "devices" },
  { icon: "message-square", label: "Side chat", shortcut: "S", tab: "side-chat" },
];

/** The collapsible third column: surface picker when nothing is selected,
 *  multi-tab strip + 8 surfaces aligned with t1-code RightPanelTabs & RightPanelSurfaceContent. */
export function RightColumn(props: {
  tab: RightTab | null;
  openTabs: RightTab[];
  onOpenTab: (tab: RightTab) => void;
  onCloseTab: (tab: RightTab) => void;
  onSelectTab: (tab: RightTab | null) => void;
  onClose: () => void;
  scheme?: "light" | "dark";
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
  browserDefaultZoomFactor?: number;
  requestedPreview?: { seq: number; url: string } | null;
  onOpenBrowserMiniPlayer?: (payload: { url: string; title: string; zoom: number }) => void;
  onPopoutBrowserWindow?: (payload: { url: string; title: string; zoom: number }) => void;
  diffColorScheme: string;
  onSelectFile?: (relPath: string) => void;
  onClearPreviewFile?: () => void;
  onRefreshFiles?: () => void;
  previewFile?: { path: string; kind: string; content: string; absPath: string; truncated: boolean } | null;
  cwd?: string;
  diffLayout?: "split" | "unified";
  diffIgnoreWhitespace?: boolean;
  diffExpandAll?: boolean;
  branch?: string;
  prs?: string[];
  changedFiles?: { count: number; additions: number; deletions: number; dir: string };
  onAddPr?: (ref: string) => void;
  gitQuickAction?: GitQuickAction;
  onGitQuickPress?: () => void;
  relatedThreads?: Thread[];
  onSelectThread?: (id: string) => void;
  onInsertDraft?: (text: string) => void;
  deviceHosts?: DeviceHostsState;
  onProbeSshHost?: (host: SshDeviceHost) => Promise<SshProbeResult>;
  onOpenDevicesSettings?: () => void;
  /** Ask before the terminal pane's close button stops its shell. */
  confirmTerminalClose?: boolean;
  onTerminalCloseRequest?: (proceed: () => void) => void;
  requestedSideThreadId?: string | null;
  sideThreadOpenTarget?: "panel" | "main";
}) {
  const filesFilter = signal("");
  const expandedDirs = signal<Record<string, boolean>>({});
  const localDiffLayout = signal<"split" | "unified" | null>(null);
  const prInput = signal("");
  const probeResults = signal<Record<string, SshProbeResult>>({});
  const probingId = signal<string | null>(null);
  const sideMode = signal<"scratchpad" | string>("scratchpad");
  effect(() => {
    const requested = props.requestedSideThreadId;
    if (requested && (props.relatedThreads ?? []).some((th) => th.id === requested)) {
      sideMode.set(requested);
    }
  });
  const sideScratchNotes = signal<string[]>([]);
  const sideInput = signal("");

  const openOrActivateTab = (tab: RightTab) => props.onOpenTab(tab);

  const closeTab = (tab: RightTab) => props.onCloseTab(tab);

  const parsedFileNodes = () => {
    const stack: string[] = [];
    const out: {
      depth: number;
      name: string;
      isDir: boolean;
      path: string;
      ancestors: string[];
    }[] = [];
    for (const label of props.files) {
      const depth = Math.floor((label.length - label.trimStart().length) / 2);
      const trimmed = label.trim();
      if (!trimmed || trimmed === "(empty directory)") continue;
      const isDir = trimmed.endsWith("/");
      const name = isDir ? trimmed.slice(0, -1) : trimmed;
      stack.length = depth;
      const ancestors: string[] = [];
      for (let i = 0; i < depth; i++) {
        if (stack[i]) ancestors.push(stack.slice(0, i + 1).join("/"));
      }
      const path = [...stack.slice(0, depth), name].join("/");
      if (isDir) stack[depth] = name;
      out.push({ depth, name, isDir, path, ancestors });
    }
    return out;
  };

  const allDirPaths = () =>
    parsedFileNodes()
      .filter((n) => n.isDir)
      .map((n) => n.path);

  const allExpanded = () => {
    const dirs = allDirPaths();
    return dirs.length > 0 && dirs.every((d) => Boolean(expandedDirs()[d]));
  };

  const toggleAllDirs = () => {
    if (allExpanded()) {
      expandedDirs.set({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const d of allDirPaths()) next[d] = true;
    expandedDirs.set(next);
  };

  const visibleTreeRows = () => {
    const q = filesFilter().trim().toLowerCase();
    const nodes = parsedFileNodes();
    if (q) {
      return nodes.filter(
        (r) => !r.isDir && (r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q)),
      );
    }
    const expanded = expandedDirs();
    return nodes.filter((r) => r.ancestors.every((a) => Boolean(expanded[a])));
  };

  const fileIconFor = (name: string): { icon: string; color?: string } => {
    const lower = name.toLowerCase();
    if (lower.endsWith(".md") || lower.endsWith(".mdx")) return { icon: "file-text", color: "#2563eb" };
    if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(lower)) return { icon: "file-code", color: "#0284c7" };
    if (/\.(rs|go|py|sh|zsh)$/.test(lower)) return { icon: "file-code", color: "#d97706" };
    if (/\.(json|jsonc)$/.test(lower)) return { icon: "braces", color: "#ca8a04" };
    if (/\.(yml|yaml|toml)$/.test(lower) || lower === ".env" || lower.startsWith(".env.")) {
      return { icon: "sliders-horizontal", color: "#7c3aed" };
    }
    if (lower === ".gitignore" || lower === ".gitattributes" || lower === ".gitmodules") {
      return { icon: "git-branch", color: "#ea580c" };
    }
    if (/\.(png|jpg|jpeg|svg|webp|gif|ico)$/.test(lower)) return { icon: "image", color: "#9333ea" };
    return { icon: "file-text" };
  };

  const submitPr = () => {
    const val = prInput().trim();
    if (!val || !props.onAddPr) return;
    props.onAddPr(val);
    prInput.set("");
  };

  const effectiveDiffLayout = () => localDiffLayout() ?? props.diffLayout ?? "unified";

  const surfaceMeta = (tab: RightTab) =>
    PICKER_ROWS.find((r) => r.tab === tab) ?? PICKER_ROWS[0];

  const activeSideThread = () =>
    (props.relatedThreads ?? []).find((th) => th.id === sideMode()) ?? null;

  const totalDevices = () => {
    const d = props.deviceHosts;
    if (!d) return 0;
    return d.ssh.length + d.eas.length + d.simlock.length;
  };

  return (
    <View class="flex-1 bg-background">
      <View class="h-[52px] flex-row items-center gap-1 px-2 border-b border-border/50">
        {props.openTabs.length > 0 && props.tab !== null ? (
          <Scroll horizontal scrollbar={false} class="flex-1 min-w-0">
            <View class="flex-row items-center gap-1 pr-1">
              {props.openTabs.map((tab) => {
                const meta = surfaceMeta(tab);
                const active = props.tab === tab;
                return (
                  <View
                    class={`flex-row items-center gap-1 rounded-md px-1.5 h-7 border ${
                      active
                        ? "bg-accent border-border/70"
                        : "border-transparent hover:bg-accent/60"
                    }`}
                  >
                    <Button
                      class="flex-row items-center gap-1.5 px-1 h-7"
                      accessibilityLabel={t(meta.label)}
                      onPress={() => props.onSelectTab(tab)}
                    >
                      <Icon name={meta.icon} size={13} />
                      <Text
                        class={`text-xs ${
                          active ? "font-medium text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {t(meta.label)}
                      </Text>
                    </Button>
                    <Button
                      class="size-4 items-center justify-center rounded hover:bg-foreground/10"
                      accessibilityLabel={t("Close tab")}
                      onPress={() => closeTab(tab)}
                    >
                      <Icon name="x" size={11} />
                    </Button>
                  </View>
                );
              })}
            </View>
          </Scroll>
        ) : (
          <View class="flex-1" />
        )}
        <Menu
          trigger={
            <View
              class="size-8 items-center justify-center rounded-md hover:bg-accent shrink-0"
              accessibilityLabel={t("New panel tab")}
            >
              <Icon name="plus" size={15} />
            </View>
          }
          popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
          {PICKER_ROWS.map((row) => (
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => openOrActivateTab(row.tab)}
            >
              <Icon name={row.icon} size={14} />
              <Text class="flex-1">{t(row.label)}</Text>
              <Text class="text-[10px] text-muted-foreground font-mono">{row.shortcut}</Text>
            </MenuItem>
          ))}
        </Menu>
        <Button
          class="size-8 items-center justify-center rounded-md hover:bg-accent shrink-0"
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
              onPress={() => openOrActivateTab(row.tab)}
            >
              <Icon name={row.icon} size={15} />
              <Text class="flex-1 text-sm text-foreground">{t(row.label)}</Text>
              {row.label === "Browser" ? (
                <Icon name="chevron-down" size={14} />
              ) : null}
              <View class="border border-border rounded px-1.5 py-0.5 bg-muted">
                <Text class="text-[10px] text-muted-foreground font-mono">
                  {row.shortcut}
                </Text>
              </View>
            </Button>
          ))}
        </View>
      ) : props.tab === "preview" ? (
        <View class="flex-1 px-3 py-3">
          <BrowserPanel
            cwd={props.cwd}
            maxWidth={props.htmlPreviewMaxWidth}
            homepage={props.browserHomepage}
            restoreTabs={props.browserRestoreTabs}
            searchTemplate={props.browserSearchTemplate}
            defaultZoomFactor={props.browserDefaultZoomFactor}
            requestedPreview={props.requestedPreview}
            onOpenMiniPlayer={props.onOpenBrowserMiniPlayer}
            onPopoutWindow={props.onPopoutBrowserWindow}
          />
        </View>
      ) : props.tab === "diff" ? (
        <View class="flex-1 px-3 py-3 gap-2">
          <View class="flex-row items-center gap-2">
            <Text class="flex-1 text-xs text-muted-foreground">{props.diffNote}</Text>
            <Text class="text-xs font-medium tabular-nums" style={{ color: "#16a34a" }}>
              +{diffStats(props.diffText).additions}
            </Text>
            <Text class="text-xs font-medium tabular-nums" style={{ color: "#dc2626" }}>
              -{diffStats(props.diffText).deletions}
            </Text>
            <View class="flex-row items-center rounded-md border border-border bg-muted p-0.5 gap-0.5">
              <Button
                class={`px-2 h-6 items-center justify-center rounded ${
                  effectiveDiffLayout() === "unified" ? "bg-card" : ""
                }`}
                accessibilityLabel={t("Unified")}
                onPress={() => localDiffLayout.set("unified")}
              >
                <Text class="text-[11px] text-foreground">{t("Unified")}</Text>
              </Button>
              <Button
                class={`px-2 h-6 items-center justify-center rounded ${
                  effectiveDiffLayout() === "split" ? "bg-card" : ""
                }`}
                accessibilityLabel={t("Split")}
                onPress={() => localDiffLayout.set("split")}
              >
                <Text class="text-[11px] text-foreground">{t("Split")}</Text>
              </Button>
            </View>
          </View>
          <DiffView
            patch={props.diffText}
            class="flex-1"
            fontFamily={props.codeFontFamily}
            fontSize={props.codeFontSize}
            softWrap={props.wordWrap}
            layout={effectiveDiffLayout()}
            ignoreWhitespace={props.diffIgnoreWhitespace}
            expandAll={props.diffExpandAll}
            styles={
              props.diffColorScheme === "blue-orange"
                ? (props.scheme ?? colorScheme()) === "dark"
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
            confirmClose={props.confirmTerminalClose}
            onCloseRequest={props.onTerminalCloseRequest}
          />
        </View>
      ) : props.tab === "files" ? (
        props.previewFile ? (
          <View class="flex-1 min-h-0">
            <View class="h-9 flex-row items-center gap-1.5 px-2 border-b border-border/50">
              <Button
                class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                accessibilityLabel={t("Back to files")}
                onPress={props.onClearPreviewFile}
              >
                <Icon name="arrow-left" size={14} />
              </Button>
              <Icon
                name={fileIconFor(props.previewFile.path).icon}
                size={14}
                color={fileIconFor(props.previewFile.path).color}
              />
              <Text class="flex-1 text-xs font-medium text-foreground">
                {props.previewFile.path}
              </Text>
              <Button
                class="h-6 px-2 flex-row items-center gap-1 rounded border border-border hover:bg-accent shrink-0"
                accessibilityLabel={t("Copy path")}
                onPress={() => {
                  void Clipboard.writeText(props.previewFile!.path).catch(() => {});
                }}
              >
                <Icon name="copy" size={11} />
                <Text class="text-[11px] text-foreground">{t("Copy path")}</Text>
              </Button>
            </View>
            <View class="flex-1 p-3 min-h-0">
              {props.previewFile.kind === "image" ? (
                <Image src={props.previewFile.absPath} class="flex-1" />
              ) : props.previewFile.kind === "text" ? (
                <Scroll class="flex-1">
                  <Text
                    class="text-xs leading-5 text-foreground font-mono"
                    style={{
                      fontFamily: props.codeFontFamily,
                      fontSize: props.codeFontSize,
                      userSelect: "text",
                    }}
                  >
                    {props.previewFile.content}
                  </Text>
                </Scroll>
              ) : props.previewFile.kind === "binary" ? (
                <Text class="text-xs text-muted-foreground">{t("Binary file — preview not available.")}</Text>
              ) : (
                <Text class="text-xs text-red-600">{props.previewFile.content}</Text>
              )}
              {props.previewFile.truncated ? (
                <Text class="text-xs text-muted-foreground pt-1">{t("Preview truncated.")}</Text>
              ) : null}
            </View>
          </View>
        ) : (
          <View class="flex-1 min-h-0">
            <View class="flex-row items-center gap-1 px-2 py-2 border-b border-border/40">
              <Button
                class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                accessibilityLabel={t("Refresh files")}
                onPress={props.onRefreshFiles}
              >
                <Icon name="rotate-ccw" size={13} />
              </Button>
              <View class="flex-1 flex-row items-center gap-1.5 rounded-md border border-border bg-card px-2 h-7">
                <Icon name="search" size={12} />
                <Input
                  testID="right-files-filter"
                  value={filesFilter()}
                  onChange={(e) => filesFilter.set(e.value)}
                  placeholder={t("Search files")}
                  class="flex-1 text-xs"
                />
                {filesFilter().length > 0 ? (
                  <Button
                    class="size-4 items-center justify-center rounded hover:bg-accent"
                    accessibilityLabel={t("Clear")}
                    onPress={() => filesFilter.set("")}
                  >
                    <Icon name="x" size={11} />
                  </Button>
                ) : null}
              </View>
              {allDirPaths().length > 0 ? (
                <Button
                  class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                  accessibilityLabel={
                    allExpanded() ? t("Collapse all folders") : t("Expand all folders")
                  }
                  onPress={toggleAllDirs}
                >
                  <Icon
                    name={allExpanded() ? "chevrons-down-up" : "chevrons-up-down"}
                    size={14}
                  />
                </Button>
              ) : null}
            </View>
            <Scroll class="flex-1">
              <View class="px-1.5 py-1.5 gap-0.5">
                {filesFilter().trim() && visibleTreeRows().length === 0 ? (
                  <Text class="px-2 py-3 text-xs text-muted-foreground">
                    {t("No matching files.")}
                  </Text>
                ) : (
                  visibleTreeRows().map((row) => {
                    const fi = row.isDir ? null : fileIconFor(row.name);
                    const dot = row.name.startsWith(".");
                    return (
                      <Button
                        class="h-7 flex-row items-center gap-1.5 rounded-md px-1.5 hover:bg-accent"
                        accessibilityLabel={row.isDir ? row.name : row.path}
                        onPress={() => {
                          if (row.isDir) {
                            expandedDirs.set({
                              ...expandedDirs(),
                              [row.path]: !expandedDirs()[row.path],
                            });
                          } else if (props.onSelectFile) {
                            props.onSelectFile(row.path);
                          }
                        }}
                      >
                        <View style={{ width: filesFilter().trim() ? 0 : row.depth * 14 }} />
                        {row.isDir ? (
                          <Icon
                            name={expandedDirs()[row.path] ? "chevron-down" : "chevron-right"}
                            size={13}
                          />
                        ) : (
                          <Icon name={fi!.icon} size={14} color={fi!.color} />
                        )}
                        <Text
                          class={`text-[13px] text-foreground ${dot ? "opacity-60" : ""}`}
                        >
                          {filesFilter().trim() ? row.path : row.name}
                        </Text>
                      </Button>
                    );
                  })
                )}
                {props.filesNote.startsWith("Demo") || props.filesNote.includes("failed") ? (
                  <Text class="px-2 pt-2 text-[11px] text-muted-foreground">{props.filesNote}</Text>
                ) : null}
              </View>
            </Scroll>
          </View>
        )
      ) : props.tab === "pr" ? (
        <Scroll class="flex-1">
          <View class="p-3 gap-3">
            <View class="rounded-lg border border-border bg-card p-3 gap-2">
              <View class="flex-row items-center gap-2">
                <Icon name="git-branch" size={14} />
                <Text class="flex-1 text-sm font-medium text-foreground">
                  {props.branch || "main"}
                </Text>
                <Button
                  class="flex-row items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
                  accessibilityLabel={t("Open diff")}
                  onPress={() => openOrActivateTab("diff")}
                >
                  <Text class="text-xs font-medium tabular-nums" style={{ color: "#16a34a" }}>
                    +{diffStats(props.diffText).additions}
                  </Text>
                  <Text class="text-xs font-medium tabular-nums" style={{ color: "#dc2626" }}>
                    -{diffStats(props.diffText).deletions}
                  </Text>
                </Button>
              </View>
              {props.gitQuickAction && props.onGitQuickPress ? (
                <Button
                  class="flex-row items-center gap-2 rounded-md border border-border px-2.5 h-8 hover:bg-accent"
                  accessibilityLabel={t(props.gitQuickAction.label)}
                  onPress={props.onGitQuickPress}
                >
                  <Icon name="git-commit-horizontal" size={14} />
                  <Text class="text-xs text-foreground">{t(props.gitQuickAction.label)}</Text>
                </Button>
              ) : null}
            </View>
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("PR")}</Text>
              {!(props.prs ?? []).length ? (
                <Text class="text-xs text-muted-foreground py-2">
                  {t("No pull requests on this branch yet.")}
                </Text>
              ) : (
                (props.prs ?? []).map((pr) => (
                  <View class="flex-row items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2">
                    <Icon name="git-pull-request" size={14} color="#7c3aed" />
                    <Text class="flex-1 text-sm text-foreground">{pr}</Text>
                  </View>
                ))
              )}
            </View>
            <View class="flex-row items-center gap-1.5">
              <Input
                testID="right-pr-input"
                value={prInput()}
                onChange={(e) => prInput.set(e.value)}
                onSubmit={submitPr}
                placeholder={t("Link PR or issue…")}
                class="flex-1 h-8 rounded-md border border-border bg-card px-2.5 text-xs"
              />
              <Button
                class="h-8 px-3 rounded-md bg-primary items-center justify-center"
                accessibilityLabel={t("Add")}
                onPress={submitPr}
              >
                <Text class="text-xs font-medium text-primary-foreground">{t("Add")}</Text>
              </Button>
            </View>
          </View>
        </Scroll>
      ) : props.tab === "linked" ? (
        <Scroll class="flex-1">
          <View class="p-3 gap-4">
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("PR")}</Text>
              {(props.prs ?? []).map((pr) => (
                <Button
                  class="flex-row items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2 hover:bg-accent"
                  accessibilityLabel={pr}
                  onPress={() => openOrActivateTab("pr")}
                >
                  <Icon name="git-pull-request" size={14} color="#7c3aed" />
                  <Text class="flex-1 text-sm text-foreground">{pr}</Text>
                  <Icon name="chevron-right" size={13} />
                </Button>
              ))}
              <View class="flex-row items-center gap-1.5 pt-1">
                <Input
                  testID="right-linked-input"
                  value={prInput()}
                  onChange={(e) => prInput.set(e.value)}
                  onSubmit={submitPr}
                  placeholder={t("Link PR or issue…")}
                  class="flex-1 h-8 rounded-md border border-border bg-card px-2.5 text-xs"
                />
                <Button
                  class="h-8 px-3 rounded-md bg-primary items-center justify-center"
                  accessibilityLabel={t("Add")}
                  onPress={submitPr}
                >
                  <Text class="text-xs font-medium text-primary-foreground">{t("Add")}</Text>
                </Button>
              </View>
            </View>
            {props.changedFiles ? (
              <View class="gap-1.5">
                <Text class="text-xs font-medium text-muted-foreground">{t("Changes")}</Text>
                <Button
                  class="flex-row items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2 hover:bg-accent"
                  accessibilityLabel={t("Open diff")}
                  onPress={() => openOrActivateTab("diff")}
                >
                  <Icon name="file-diff" size={14} />
                  <Text class="flex-1 text-sm text-foreground">
                    {t("%{count} changed files", { count: props.changedFiles.count })}
                  </Text>
                  <Text class="text-xs font-medium tabular-nums" style={{ color: "#16a34a" }}>
                    +{props.changedFiles.additions}
                  </Text>
                  <Text class="text-xs font-medium tabular-nums" style={{ color: "#dc2626" }}>
                    -{props.changedFiles.deletions}
                  </Text>
                </Button>
              </View>
            ) : null}
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Related threads")}</Text>
              {!(props.relatedThreads ?? []).length && !(props.prs ?? []).length && !props.changedFiles ? (
                <Text class="text-xs text-muted-foreground py-2">{t("No linked items yet.")}</Text>
              ) : (
                (props.relatedThreads ?? []).map((th) => (
                  <Button
                    class="flex-row items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2 hover:bg-accent"
                    accessibilityLabel={th.title}
                    onPress={() => props.onSelectThread?.(th.id)}
                  >
                    <Icon name="message-square" size={14} />
                    <View class="flex-1 gap-0.5">
                      <Text class="text-sm text-foreground">{th.title}</Text>
                      <Text class="text-xs text-muted-foreground">{th.branch}</Text>
                    </View>
                    <Icon name="chevron-right" size={13} />
                  </Button>
                ))
              )}
            </View>
          </View>
        </Scroll>
      ) : props.tab === "devices" ? (
        <Scroll class="flex-1">
          <View class="p-3 gap-3">
            {totalDevices() === 0 ? (
              <View class="rounded-lg border border-border bg-card p-4 gap-3 items-center">
                <Icon name="smartphone" size={20} />
                <Text class="text-xs text-muted-foreground text-center">
                  {t("No device hosts configured yet.")}
                </Text>
              </View>
            ) : (
              <View class="gap-2">
                {(props.deviceHosts?.ssh ?? []).map((host) => (
                  <View class="rounded-lg border border-border bg-card p-2.5 gap-1.5">
                    <View class="flex-row items-center gap-2">
                      <Icon name="server" size={14} />
                      <Text class="flex-1 text-sm font-medium text-foreground">{host.label}</Text>
                      <Text class="text-[11px] text-muted-foreground font-mono">SSH</Text>
                      {props.onProbeSshHost ? (
                        <Button
                          class="h-6 px-2 rounded border border-border hover:bg-accent items-center justify-center"
                          accessibilityLabel={t("Probe")}
                          onPress={() => {
                            probingId.set(host.id);
                            void props.onProbeSshHost!(host)
                              .then((res) => {
                                probeResults.set({ ...probeResults(), [host.id]: res });
                              })
                              .finally(() => {
                                if (probingId() === host.id) probingId.set(null);
                              });
                          }}
                        >
                          <Text class="text-xs text-foreground">
                            {probingId() === host.id ? "…" : t("Probe")}
                          </Text>
                        </Button>
                      ) : null}
                    </View>
                    <Text class="text-xs text-muted-foreground font-mono">{host.target}</Text>
                    {probeResults()[host.id] ? (
                      <Text
                        class={`text-xs ${
                          probeResults()[host.id].ok ? "text-success-foreground" : "text-warning-foreground"
                        }`}
                      >
                        {probeResults()[host.id].detail}
                      </Text>
                    ) : null}
                  </View>
                ))}
                {(props.deviceHosts?.eas ?? []).map((host) => (
                  <View class="rounded-lg border border-border bg-card p-2.5 gap-1">
                    <View class="flex-row items-center gap-2">
                      <Icon name="smartphone" size={14} />
                      <Text class="flex-1 text-sm font-medium text-foreground">{host.label}</Text>
                      <Text class="text-[11px] text-muted-foreground font-mono">EAS</Text>
                    </View>
                    <Text class="text-xs text-muted-foreground">{host.appId ?? "EAS"}</Text>
                  </View>
                ))}
                {(props.deviceHosts?.simlock ?? []).map((host) => (
                  <View class="rounded-lg border border-border bg-card p-2.5 gap-1">
                    <View class="flex-row items-center gap-2">
                      <Icon name="smartphone" size={14} />
                      <Text class="flex-1 text-sm font-medium text-foreground">{host.label}</Text>
                      <Text class="text-[11px] text-muted-foreground font-mono">Simlock</Text>
                    </View>
                    <Text class="text-xs text-muted-foreground font-mono">{host.gatewayUrl}</Text>
                  </View>
                ))}
              </View>
            )}
            {props.onOpenDevicesSettings ? (
              <Button
                class="h-8 px-3 rounded-md border border-border hover:bg-accent items-center justify-center"
                accessibilityLabel={t("Open Devices settings")}
                onPress={props.onOpenDevicesSettings}
              >
                <Text class="text-xs font-medium text-foreground">{t("Open Devices settings")}</Text>
              </Button>
            ) : null}
          </View>
        </Scroll>
      ) : (
        <View class="flex-1 p-3 gap-2">
          <View class="flex-row items-center gap-1.5">
            <Scroll horizontal scrollbar={false} class="flex-1">
              <View class="flex-row items-center gap-1">
                <Button
                  class={`px-2.5 h-7 rounded-md items-center justify-center border ${
                    sideMode() === "scratchpad"
                      ? "bg-accent border-border"
                      : "border-transparent hover:bg-accent/60"
                  }`}
                  accessibilityLabel={t("Side scratchpad")}
                  onPress={() => sideMode.set("scratchpad")}
                >
                  <Text class="text-xs text-foreground">{t("Side scratchpad")}</Text>
                </Button>
                {(props.relatedThreads ?? []).map((th) => (
                  <Button
                    class={`px-2.5 h-7 rounded-md items-center justify-center border ${
                      sideMode() === th.id
                        ? "bg-accent border-border"
                        : "border-transparent hover:bg-accent/60"
                    }`}
                    accessibilityLabel={th.title}
                    onPress={() =>
                      props.sideThreadOpenTarget === "main"
                        ? props.onSelectThread?.(th.id)
                        : sideMode.set(th.id)
                    }
                  >
                    <Text class="text-xs text-foreground">{th.title}</Text>
                  </Button>
                ))}
              </View>
            </Scroll>
            {activeSideThread() && props.onSelectThread ? (
              <Button
                class="h-7 px-2 rounded-md border border-border hover:bg-accent items-center justify-center shrink-0"
                accessibilityLabel={t("Open in main view")}
                onPress={() => props.onSelectThread!(activeSideThread()!.id)}
              >
                <Text class="text-xs text-foreground">{t("Open in main view")}</Text>
              </Button>
            ) : null}
          </View>
          {activeSideThread() ? (
            <Scroll class="flex-1">
              <View class="gap-2 pb-2">
                {activeSideThread()!.messages
                  .filter((m) => m.role === "user" || m.role === "assistant")
                  .map((m) => (
                    <View
                      class={`rounded-xl px-3 py-2 border border-border/70 ${
                        m.role === "user" ? "bg-message" : "bg-card"
                      }`}
                    >
                      <Text class="text-[11px] font-medium text-muted-foreground pb-0.5">
                        {m.role === "user" ? t("You") : "Assistant"}
                      </Text>
                      <Text class="text-xs leading-relaxed text-foreground">{m.text}</Text>
                    </View>
                  ))}
              </View>
            </Scroll>
          ) : (
            <>
              <Scroll class="flex-1">
                <View class="gap-2 pb-2">
                  {sideScratchNotes().map((note) => (
                    <View class="rounded-xl border border-border bg-card p-2.5 gap-1.5">
                      <Text class="text-xs leading-relaxed text-foreground">{note}</Text>
                      {props.onInsertDraft ? (
                        <Button
                          class="self-end h-6 px-2 rounded border border-border hover:bg-accent items-center justify-center"
                          accessibilityLabel={t("Send to main composer")}
                          onPress={() => props.onInsertDraft!(note)}
                        >
                          <Text class="text-[11px] text-foreground">{t("Send to main composer")}</Text>
                        </Button>
                      ) : null}
                    </View>
                  ))}
                </View>
              </Scroll>
              <View class="flex-row items-center gap-1.5 pt-1 border-t border-border/60">
                <Input
                  testID="side-chat-input"
                  value={sideInput()}
                  onChange={(e) => sideInput.set(e.value)}
                  onSubmit={() => {
                    const txt = sideInput().trim();
                    if (!txt) return;
                    sideScratchNotes.set([...sideScratchNotes(), txt]);
                    sideInput.set("");
                  }}
                  placeholder={t("Add note or side prompt…")}
                  class="flex-1 h-8 rounded-md border border-border bg-card px-2.5 text-xs"
                />
                {props.onInsertDraft ? (
                  <Button
                    class="h-8 px-2.5 rounded-md bg-primary items-center justify-center"
                    accessibilityLabel={t("Send to main composer")}
                    onPress={() => {
                      const txt = sideInput().trim();
                      if (!txt) return;
                      sideScratchNotes.set([...sideScratchNotes(), txt]);
                      props.onInsertDraft!(txt);
                      sideInput.set("");
                    }}
                  >
                    <Icon name="arrow-up" size={13} color="#ffffff" />
                  </Button>
                ) : null}
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
}
