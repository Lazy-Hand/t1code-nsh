import { Clipboard, colorScheme, effect, Image, Scroll, signal, Storage, Text, token, View } from "nsh";
import { BrowserPanel } from "./BrowserPanel";
import { Button, DiffView, Input, Menu, MenuItem, MenuSeparator, Submenu, Switch, type DiffFile, type DiffViewRef } from "nsh/base";
import {
  describeSchedule,
  EDITOR_DEFINITIONS,
  probeMachineLoad,
  scheduledNextRunLabel,
  type GitActionId,
  type GitQuickAction,
  type MachineLoadSnapshot,
  type SshProbeResult,
} from "./agent";
import { type Project, type Thread } from "./data";
import { Icon } from "./Icon";
import { t, type TranslationKey } from "./i18n";
import { PROJECT_ACTION_ICON_NAMES, type DeviceHostsState, type EnvironmentRecord, type ProjectAction, type ScheduledTask, type SshDeviceHost } from "./persistence";
import { panelTerminalSessionKey, TerminalPane } from "./TerminalPane";
import { branchNameProblem, filterBranches, type BranchInfo } from "./branchPicker";
import type { BaseRefChoice } from "./baseRefChoices";
import { Menu as DesktopMenu } from "nsh/desktop";
import {
  diffStats,
  filterPatchTestFiles,
  isTestChangedFile,
  NO_CHANGES_PATCH,
  parsePatchFiles,
} from "./workspace";
import { THREAD_DETAILS_ITEMS, type ThreadDetailsItemId } from "./threadDetailsItems";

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
  ariaLabel?: string;
  trailing?: string;
  chevron?: boolean;
  onPress?: () => void;
}) {
  return (
    <Button
      class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
      accessibilityLabel={props.ariaLabel ?? props.label}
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
// (THREAD_DETAILS_CARD_GAP), width 17.5rem (--thread-details-panel-width;
// 280px at the default 16px interface size, scaled by the caller),
// clearance 32 (DETAILS_CARD_CLEARANCE), lane padding 48 (chat lane probe
// ps-12 at sm+), min chat width 640 (probe min-w-[40rem]), minimum card
// height 160.
export const THREAD_DETAILS_CARD_GAP = 12;
export const THREAD_DETAILS_CARD_WIDTH = 280;
export const THREAD_DETAILS_CARD_CLEARANCE = 32;
export const THREAD_DETAILS_LANE_PADDING = 48;
export const THREAD_DETAILS_MIN_CHAT_WIDTH = 640;
export const THREAD_DETAILS_CARD_MIN_HEIGHT = 160;

export function resolveThreadDetailsCardMode(
  canvasWidth: number,
  canvasHeight: number,
  cardWidth: number = THREAD_DETAILS_CARD_WIDTH,
): "inline" | "popover" {
  const fitsWidth =
    canvasWidth -
      cardWidth -
      THREAD_DETAILS_CARD_GAP -
      THREAD_DETAILS_CARD_CLEARANCE -
      THREAD_DETAILS_LANE_PADDING >=
    THREAD_DETAILS_MIN_CHAT_WIDTH;
  const fitsHeight =
    canvasHeight - THREAD_DETAILS_CARD_GAP * 2 >= THREAD_DETAILS_CARD_MIN_HEIGHT;
  return fitsWidth && fitsHeight ? "inline" : "popover";
}

/** Verbatim from threadDetailsCardLayout.ts: full density when the full
 * content fits the available height, compact when only the compact
 * rendering does, else essential. A zero height means not measured yet. */
export function resolveThreadDetailsCardDensity(
  height: number,
  content: { full: number; compact: number },
): "full" | "compact" | "essential" {
  if (content.full === 0 || content.full <= height) return "full";
  if (content.compact === 0 || content.compact <= height) return "compact";
  return "essential";
}

/** Port of formatContextWindowTokens (lib/contextWindow.ts). */
export function formatContextWindowTokens(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "0";
  if (value < 1_000) return String(Math.round(value));
  if (value < 10_000) return String(parseFloat((Math.round(value) / 1_000).toFixed(1))) + "k";
  if (value < 999_500) return String(Math.round(value / 1_000)) + "k";
  return String(parseFloat((Math.round(value / 100_000) / 10).toFixed(1))) + "m";
}

/** Port of formatBytes (lib/formatBytes.ts) without locale grouping. */
export function formatBytes(value: number): string {
  if (Math.round(value) < 1_024) return String(Math.round(value)) + " B";
  const units = ["KB", "MB", "GB", "TB"] as const;
  const roundScaled = (v: number): { rounded: number; digits: number } => {
    const two = Number(v.toFixed(2));
    if (two < 10) return { rounded: two, digits: 2 };
    const one = Number(v.toFixed(1));
    if (one < 100) return { rounded: one, digits: 1 };
    return { rounded: Number(v.toFixed(0)), digits: 0 };
  };
  let next = value / 1_024;
  let unitIndex = 0;
  let scaled = roundScaled(next);
  while (scaled.rounded >= 1_024 && unitIndex < units.length - 1) {
    next /= 1_024;
    unitIndex += 1;
    scaled = roundScaled(next);
  }
  return scaled.rounded.toFixed(scaled.digits) + " " + units[unitIndex];
}

/** Port of formatDiffCount (client-runtime diffCount.ts). */
export function formatDiffCount(count: number): string {
  return new Intl.NumberFormat().format(count);
}

export interface DetailsContextUsage {
  usedTokens: number;
  maxTokens: number | null;
  /** Auto-compact threshold in tokens (original snapshot): the bar tick. */
  autoCompactTokens?: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
}

function DetailsBarRow(props: {
  label: string;
  fillPct: number | null;
  fillColor?: string;
  /** Marker position 0..100 on the bar (original UsageRow tick). */
  tickPct?: number | null;
  value: string;
  ariaLabel?: string;
  tooltip?: string;
}) {
  return (
    <Button
      class="flex-row items-center gap-3 px-2.5 h-6 rounded-lg hover:bg-accent"
      accessibilityLabel={props.ariaLabel ?? props.label}
      tooltip={props.tooltip}
      onPress={() => {}}
    >
      <Text class="w-14 shrink-0 truncate text-xs text-muted-foreground">{props.label}</Text>
      {props.fillPct !== null ? (
        <View class="flex-1 relative">
          <View class="flex-row h-[3px] rounded-full bg-muted-foreground/30 overflow-hidden">
            {props.fillPct > 0 ? (
              <View
                class="h-full rounded-full bg-muted-foreground"
                style={{
                  flex: props.fillPct,
                  ...(props.fillColor ? { backgroundColor: props.fillColor } : {}),
                }}
              />
            ) : null}
            {props.fillPct < 100 ? <View style={{ flex: 100 - props.fillPct }} /> : null}
          </View>
          {props.tickPct != null ? (
            <View
              class="bg-foreground/60"
              style={{
                position: "absolute",
                top: -3,
                height: 9,
                width: 1,
                left: `${props.tickPct}%`,
              }}
            />
          ) : null}
        </View>
      ) : (
        <View class="flex-1" />
      )}
      <Text class="text-xs font-medium text-foreground/80">{props.value}</Text>
    </Button>
  );
}

const AUTOMATION_STATUS_DOT_COLORS: Record<ScheduledTask["lastRunStatus"], string> = {
  never: "#a1a1aa",
  running: "#0ea5e9",
  succeeded: "#10b981",
  failed: "#dc2626",
};

/** The thread-details card: a floating card over the chat, top-right —
 *  resident inline by default, popover-anchored when the canvas is narrow.
 *  Density scales with the available height (original ThreadDetailsCard):
 *  full shows every section, compact drops the full-only ones (environment,
 *  servers, automations, relationships), essential keeps the core rows. */
export function DetailsCard(props: {
  project: Project;
  editorPath: string;
  onOpenEditor: (app: string) => void;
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
  /** Available card height in px (density input); 0/undefined = unbounded. */
  availableHeight?: number;
  /** Changes when the rendered item set changes (density measurement key). */
  contentKey?: string;
  /** Run-context (workspace) state for the environment row. */
  envMode?: "local" | "worktree";
  workspacePath?: string | null;
  envLocked?: boolean;
  onEnvModeChange?: (mode: "local" | "worktree") => void;
  /** Detected editor ids; undefined hides the open-in row until probed. */
  availableEditors?: string[];
  preferredEditorId?: string | null;
  onPreferredEditorChange?: (editorId: string) => void;
  /** Scheduled tasks bound to this thread (automations block). */
  automations?: ScheduledTask[];
  timestampFormat?: "locale" | "12-hour" | "24-hour";
  onRunAutomation?: (taskId: string) => void;
  onToggleAutomation?: (taskId: string, enabled: boolean) => void;
  onOpenAutomations?: () => void;
  onEditAutomation?: (taskId: string) => void;
  /** Context-window usage for the context row (original snapshot). */
  contextUsage?: DetailsContextUsage | null;
  /** Items-menu callbacks (empty-card "Choose what to show" menu). */
  onToggleDetailsItem?: (id: ThreadDetailsItemId, visible: boolean) => void;
  onResetDetailsItems?: () => void;
  detailsIsDefault?: boolean;
  /** Branch picker (original BranchPicker): branches of this checkout. */
  branches?: BranchInfo[];
  branchesLoading?: boolean;
  branchesError?: string | null;
  onLoadBranches?: () => void;
  /** Switch to (or create) a branch; the app confirms on uncommitted changes. */
  onSwitchBranch?: (name: string, create?: boolean) => void;
  /** Base refs the diff can compare against (local/remote branch choices). */
  baseRefChoices?: BaseRefChoice[];
  onLoadBaseRefs?: () => void;
  onSelectBaseRef?: (ref: string | null) => void;
}) {
  const prsExpanded = signal(true);
  const branchQuery = signal("");
  const newBranchOpen = signal(false);
  const newBranchName = signal("");
  const newBranchProblem = () => branchNameProblem(newBranchName());
  const vis = (id: ThreadDetailsItemId) =>
    props.visibility?.[id] ??
    THREAD_DETAILS_ITEMS.find((item) => item.id === id)?.defaultVisible ??
    true;
  const measured = signal<{ key: string; full: number; compact: number }>({
    key: "",
    full: 0,
    compact: 0,
  });
  const loadSnap = signal<MachineLoadSnapshot | null>(null);
  const contentHeight = signal(0);
  const density = (): "full" | "compact" | "essential" => {
    const m = measured();
    const key = props.contentKey ?? "";
    const base = m.key === key ? m : { key, full: 0, compact: 0 };
    return resolveThreadDetailsCardDensity(props.availableHeight ?? 0, {
      full: base.full,
      compact: base.compact,
    });
  };
  effect(() => {
    if (!vis("machineLoad")) return;
    // Kept fresh while the row shows (original reads the server's pushed
    // host resources continuously); NSH samples the machine itself, so it
    // re-probes on an interval instead of once.
    const MACHINE_LOAD_REFRESH_MS = 5000;
    let live = true;
    const sample = () => {
      void probeMachineLoad().then((snap) => {
        if (live && snap) loadSnap.set(snap);
      });
    };
    sample();
    const timer = setInterval(sample, MACHINE_LOAD_REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  });
  const showEnv = () => density() === "full" && vis("environment");
  const showOpen = () =>
    density() !== "essential" && vis("openIn") && props.availableEditors !== undefined;
  const showScripts = () => vis("scripts");
  const showBranch = () => vis("branch");
  const showGit = () => vis("gitActions");
  const showChanges = () => vis("changes");
  const boundAutomations = () => props.automations ?? [];
  const showAuto = () =>
    density() === "full" && vis("automations") && boundAutomations().length > 0;
  const showContext = () => vis("context") && props.contextUsage != null;
  const showLoad = () => vis("machineLoad") && loadSnap() !== null;
  const wsShown = () => showEnv() || showOpen() || showScripts();
  const vcShown = () => showBranch() || showGit() || showChanges();
  const beforeAuto = () => wsShown() || vcShown();
  const beforeContext = () => beforeAuto() || showAuto();
  const anyShown = () =>
    wsShown() || vcShown() || showAuto() || showContext() || showLoad();
  const envModeNow = () => props.envMode ?? "local";
  const workspaceLabel = () =>
    envModeNow() === "worktree"
      ? props.workspacePath
        ? t("Current worktree")
        : t("New worktree")
      : t("Current checkout");
  const workspaceIconName = () =>
    envModeNow() === "worktree"
      ? "folder-git-2"
      : props.workspacePath
        ? "folder-git-2"
        : "folder";
  const editorDefs = () =>
    EDITOR_DEFINITIONS.filter((d) => (props.availableEditors ?? []).includes(d.id));
  const preferredDef = () =>
    editorDefs().find((d) => d.id === props.preferredEditorId) ?? null;
  const openInLabel = () => {
    const def = preferredDef();
    return def ? t("Open in %{editor}", { editor: def.label }) : t("Open in editor");
  };
  const automationLine = (task: ScheduledTask) => {
    const base = describeSchedule(task.schedule, props.timestampFormat ?? "locale");
    if (!task.enabled) return t("%{schedule} · paused", { schedule: base });
    if (task.nextRunAt !== null) {
      return t("%{schedule} · next %{relative}", {
        schedule: base,
        relative: scheduledNextRunLabel(task.nextRunAt),
      });
    }
    return base;
  };
  const diffAdditions = () => diffStats(props.diffText).additions;
  const diffDeletions = () => diffStats(props.diffText).deletions;
  const measureContent = (height: number) => {
    if (!(height > 0)) return;
    if (contentHeight() !== height) contentHeight.set(height);
    const d = density();
    if (d === "essential") return;
    const key = props.contentKey ?? "";
    const cur = measured();
    const base = cur.key === key ? cur : { key, full: 0, compact: 0 };
    if (base[d] === height) return;
    measured.set({ ...base, [d]: height });
  };
  /** Right-click on the card opens the items list (the settings row says so;
   * original ThreadDetailsItemsRow menu). */
  const openItemsMenu = (point: { x: number; y: number }) => {
    void DesktopMenu.popup(
      [
        ...THREAD_DETAILS_ITEMS.map((item) => ({
          label: t(item.label),
          checked: vis(item.id),
          onSelect: () => props.onToggleDetailsItem?.(item.id, !vis(item.id)),
        })),
        { type: "separator" as const },
        {
          label: t("Reset to default"),
          disabled: props.detailsIsDefault === true,
          onSelect: () => props.onResetDetailsItems?.(),
        },
      ],
      point,
    );
  };
  const ctxUsage = () => props.contextUsage ?? null;
  const ctxUsedPct = () => {
    const c = ctxUsage();
    if (!c || !c.maxTokens || c.maxTokens <= 0) return null;
    return Math.min(100, Math.round((c.usedTokens / c.maxTokens) * 100));
  };
  const ctxToneColor = () => {
    const used = ctxUsedPct();
    if (used === null) return undefined;
    if (used >= 90) return "#dc2626";
    if (used >= 80) return "#d97706";
    return undefined;
  };
  /** Auto-compact tick position (original ThreadDetailsContext tick). */
  const ctxTickPct = () => {
    const c = ctxUsage();
    if (!c?.autoCompactTokens || !c.maxTokens || c.maxTokens <= 0) return null;
    const t = c.autoCompactTokens;
    return t > 0 && t < c.maxTokens ? (t / c.maxTokens) * 100 : null;
  };
  const ctxValue = () => {
    const c = ctxUsage();
    if (!c) return "";
    return c.maxTokens && c.maxTokens > 0
      ? formatContextWindowTokens(c.usedTokens) + " / " + formatContextWindowTokens(c.maxTokens)
      : formatContextWindowTokens(c.usedTokens);
  };
  const ctxAria = () => {
    const c = ctxUsage();
    if (!c) return "";
    const used = ctxUsedPct();
    return used !== null
      ? t("Context: %{used}% used", { used: String(used) })
      : t("%{usedTokens} tokens used", { usedTokens: formatContextWindowTokens(c.usedTokens) });
  };
  const ctxTooltip = () => {
    const c = ctxUsage();
    if (!c) return undefined;
    const lines: string[] = [ctxAria()];
    if (c.maxTokens && c.maxTokens > 0) {
      lines.push(
        t("%{used} of %{max} tokens", {
          used: c.usedTokens.toLocaleString(),
          max: c.maxTokens.toLocaleString(),
        }),
      );
    }
    if (c.autoCompactTokens && c.autoCompactTokens > 0) {
      lines.push(
        t("Compacts automatically at about %{tokens} tokens.", {
          tokens: c.autoCompactTokens.toLocaleString("en-US"),
        }),
      );
    }
    return lines.join(String.fromCharCode(10));
  };
  const ROW_CLASS = "flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent";
  const boxHeight = () => {
    const h = contentHeight();
    if (!(h > 0)) return undefined;
    const avail = props.availableHeight ?? 0;
    return avail > 0 ? Math.min(h, avail) : h;
  };
  return (
    <View
      class="border border-border bg-card rounded-2xl shadow-md overflow-hidden"
      style={{
        ...(boxHeight() !== undefined ? { height: boxHeight() } : {}),
        ...(props.availableHeight && props.availableHeight > 0
          ? { maxHeight: props.availableHeight }
          : {}),
      }}
      onContextMenu={(e) => openItemsMenu(e.pagePosition)}
    >
      <Scroll class="flex-1" scrollbar={false}>
        <View
          class="px-1.5 py-1.5 gap-0.5"
          onLayout={({ bounds }) => measureContent(bounds.size.height)}
        >
          {showEnv() ? (
            props.envLocked || !props.onEnvModeChange ? (
              <Button
                class={ROW_CLASS}
                accessibilityLabel={t("Run context: %{context}", {
                  context: workspaceLabel(),
                })}
                tooltip={props.editorPath || undefined}
                onPress={() => {}}
              >
                <Icon name={workspaceIconName()} size={15} />
                <Text class="flex-1 text-sm text-foreground">{workspaceLabel()}</Text>
              </Button>
            ) : (
              <Menu
                trigger={
                  <View
                    class={ROW_CLASS}
                    accessibilityLabel={t("Run context: %{context}", {
                      context: workspaceLabel(),
                    })}
                  >
                    <Icon name={workspaceIconName()} size={15} />
                    <Text class="flex-1 text-sm text-foreground">{workspaceLabel()}</Text>
                    <Icon name="chevron-down" size={14} />
                  </View>
                }
                popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-md"
              >
                <View class="px-2.5 pt-1.5 pb-1">
                  <Text class="text-[10px] font-medium text-muted-foreground">
                    {t("Workspace")}
                  </Text>
                </View>
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => props.onEnvModeChange?.("local")}
                >
                  <Icon name={props.workspacePath ? "folder-git-2" : "folder"} size={14} />
                  <Text class="flex-1">
                    {props.workspacePath ? t("Current worktree") : t("Current checkout")}
                  </Text>
                  {envModeNow() === "local" ? <Icon name="check" size={14} /> : null}
                </MenuItem>
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => props.onEnvModeChange?.("worktree")}
                >
                  <Icon name="folder-git-2" size={14} />
                  <Text class="flex-1">{t("New worktree")}</Text>
                  {envModeNow() === "worktree" ? <Icon name="check" size={14} /> : null}
                </MenuItem>
              </Menu>
            )
          ) : null}
          {showOpen() ? (
            <View class="flex-row items-center">
              <Button
                class="flex-1 flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
                accessibilityLabel={openInLabel()}
                disabled={!preferredDef()}
                onPress={() => {
                  const def = preferredDef();
                  if (def) props.onOpenEditor(def.app);
                }}
              >
                <Icon name="square-arrow-out-up-right" size={15} />
                <Text class="flex-1 text-sm text-foreground">{openInLabel()}</Text>
              </Button>
              <Menu
                trigger={
                  <View
                    class="size-8 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Choose editor")}
                  >
                    <Icon name="chevron-down" size={14} />
                  </View>
                }
                popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
              >
                {editorDefs().length === 0 ? (
                  <MenuItem
                    disabled
                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground"
                  >
                    <Text>{t("No installed editors found")}</Text>
                  </MenuItem>
                ) : (
                  editorDefs().map((def) => (
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      onSelect={() => props.onPreferredEditorChange?.(def.id)}
                    >
                      <Text class="flex-1">{def.label}</Text>
                      {def.id === props.preferredEditorId ? (
                        <Icon name="check" size={14} />
                      ) : null}
                    </MenuItem>
                  ))
                )}
              </Menu>
            </View>
          ) : null}
          {showScripts() ? (
            <>
              {(props.projectActions ?? []).map((a) => (
                <DetailRow
                  icon={PROJECT_ACTION_ICON_NAMES[a.icon ?? "play"]}
                  label={a.name || a.command}
                  ariaLabel={t("Run %{name}", { name: a.name || a.command })}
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
          {wsShown() && vcShown() && density() === "full" ? (
            <View class="border-t border-border/60 my-1.5" />
          ) : null}
          {showBranch() ? (
            <>
              {props.onSwitchBranch ? (
                <Menu
                  trigger={
                    <View
                      class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
                      accessibilityLabel={t("Branch: %{branch}", {
                        branch: props.branch || t("(detached HEAD)"),
                      })}
                    >
                      <Icon name="git-branch" size={15} />
                      <Text class="flex-1 text-sm text-foreground">
                        {props.branch || t("(detached HEAD)")}
                      </Text>
                      <Icon name="chevron-down" size={13} color={token("muted-foreground")} />
                    </View>
                  }
                  onOpenChange={(event: { open: boolean }) => {
                    if (event.open) {
                      branchQuery.set("");
                      props.onLoadBranches?.();
                    }
                  }}
                  popupClass="min-w-56 rounded-lg bg-popover border border-border p-1 shadow-lg"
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
                    filterBranches(props.branches ?? [], branchQuery()).map((branch) => (
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        accessibilityLabel={branch.name}
                        onSelect={() => props.onSwitchBranch?.(branch.name)}
                      >
                        <Icon name="git-branch" size={13} />
                        <Text class="flex-1" style={{ numberOfLines: 1 }}>
                          {branch.name}
                        </Text>
                        {branch.current ? <Icon name="check" size={13} /> : null}
                      </MenuItem>
                    ))
                  )}
                  <MenuSeparator class="my-1 h-px bg-border" />
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                    accessibilityLabel={t("New branch…")}
                    onSelect={() => {
                      newBranchName.set("");
                      newBranchOpen.set(true);
                    }}
                  >
                    <Icon name="git-branch-plus" size={13} />
                    <Text>{t("New branch…")}</Text>
                  </MenuItem>
                </Menu>
              ) : (
                <View class="flex-row items-center gap-2.5 rounded-md px-2 h-8">
                  <Icon name="git-branch" size={15} />
                  <Text class="flex-1 text-sm text-foreground">
                    {props.branch || t("(detached HEAD)")}
                  </Text>
                </View>
              )}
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
          {showGit() ? (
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
          {showChanges() ? (
            <Button
              class="flex-row items-center gap-2.5 rounded-md px-2 h-8 hover:bg-accent"
              accessibilityLabel={t("Changes")}
              onPress={props.onOpenDiff}
            >
              <Icon name="file-diff" size={15} />
              <Text class="text-sm text-foreground">{t("Changes")}</Text>
              <Text class="text-xs text-muted-foreground">{t("Uncommitted")}</Text>
              <View class="flex-1" />
              <View
                class="flex-row gap-2"
                accessibilityLabel={t("%{additions} additions, %{deletions} deletions", {
                  additions: String(diffAdditions()),
                  deletions: String(diffDeletions()),
                })}
              >
                <Text class="text-xs font-medium" style={{ color: "#16a34a" }}>
                  +{formatDiffCount(diffAdditions())}
                </Text>
                <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
                  -{formatDiffCount(diffDeletions())}
                </Text>
              </View>
            </Button>
          ) : null}
          {showAuto() ? (
            <>
              {beforeAuto() ? <View class="border-t border-border/60 my-1.5" /> : null}
              <View class="flex-row items-center justify-between gap-2 px-2.5 min-h-8">
                <Text class="text-[10px] font-medium text-muted-foreground">
                  {t("Automations")}
                </Text>
                <Button
                  class="size-6 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={t("Manage scheduled tasks")}
                  tooltip={t("Manage scheduled tasks")}
                  onPress={() => props.onOpenAutomations?.()}
                >
                  <Icon name="settings-2" size={14} />
                </Button>
              </View>
              <View>
                {boundAutomations().map((task) => (
                  <View class="flex-row items-start gap-2 px-2.5 py-1.5">
                    <View class="relative size-4 shrink-0 items-center justify-center mt-0.5">
                      <Icon name="calendar-clock" size={15} />
                      <View
                        style={{
                          position: "absolute",
                          right: -3,
                          top: -3,
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: AUTOMATION_STATUS_DOT_COLORS[task.lastRunStatus],
                        }}
                      />
                    </View>
                    <View class="flex-1 min-w-0">
                      <Text class="text-sm font-medium text-foreground/80 truncate">{task.title}</Text>
                      <Text class="text-[10px] text-muted-foreground truncate">
                        {automationLine(task)}
                      </Text>
                    </View>
                    <Button
                      class="size-6 items-center justify-center rounded-md hover:bg-accent shrink-0"
                      accessibilityLabel={t("Edit %{title}", { title: task.title })}
                      tooltip={t("Edit automation")}
                      onPress={() => props.onEditAutomation?.(task.id)}
                    >
                      <Icon name="pencil" size={13} />
                    </Button>
                    {(
                      <Button
                        class="size-6 items-center justify-center rounded-md hover:bg-accent shrink-0"
                        accessibilityLabel={t("Run %{title} now", { title: task.title })}
                        tooltip={t("Run now")}
                        disabled={task.lastRunStatus === "running"}
                        onPress={() => props.onRunAutomation?.(task.id)}
                      >
                        <Icon name="play" size={13} />
                      </Button>
                    )}
                    <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary shrink-0"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                      checked={task.enabled}
                      accessibilityLabel={
                        task.enabled
                          ? t("Pause %{title}", { title: task.title })
                          : t("Resume %{title}", { title: task.title })
                      }
                      onChange={(e) => props.onToggleAutomation?.(task.id, e.checked)}
                    />
                  </View>
                ))}
              </View>
            </>
          ) : null}
          {showContext() ? (
            <>
              {beforeContext() ? <View class="border-t border-border/60 my-1.5" /> : null}
              <View class="pb-1.5">
                <DetailsBarRow
                  label={t("Context")}
                  fillPct={ctxUsedPct()}
                  fillColor={ctxToneColor()}
                  tickPct={ctxTickPct()}
                  value={ctxValue()}
                  ariaLabel={ctxAria()}
                  tooltip={ctxTooltip()}
                />
              </View>
            </>
          ) : null}
          {showLoad() ? (
            <>
              {beforeContext() || showContext() ? (
                <View class="border-t border-border/60 my-1.5" />
              ) : null}
              <View class="pb-1.5 gap-0.5">
                <DetailsBarRow
                  label={t("CPU")}
                  fillPct={
                    loadSnap()?.cpuUtilization != null
                      ? Math.round(loadSnap()!.cpuUtilization! * 100)
                      : null
                  }
                  value={
                    loadSnap()?.cpuUtilization != null
                      ? String(Math.round(loadSnap()!.cpuUtilization! * 100)) + "%"
                      : t("Unavailable")
                  }
                  ariaLabel={
                    t("CPU") +
                    ": " +
                    (loadSnap()?.cpuUtilization != null
                      ? String(Math.round(loadSnap()!.cpuUtilization! * 100)) + "%"
                      : t("Unavailable"))
                  }
                  tooltip={
                    loadSnap() && loadSnap()!.cpuCount === 1
                      ? t("1 CPU")
                      : t("%{count} CPUs", {
                          count: String(loadSnap()?.cpuCount ?? 0),
                        })
                  }
                />
                <DetailsBarRow
                  label={t("Memory")}
                  fillPct={
                    loadSnap() && loadSnap()!.totalMemoryBytes > 0
                      ? Math.round(
                          ((loadSnap()!.totalMemoryBytes - loadSnap()!.availableMemoryBytes) /
                            loadSnap()!.totalMemoryBytes) *
                            100,
                        )
                      : null
                  }
                  value={
                    loadSnap()
                      ? formatBytes(loadSnap()!.totalMemoryBytes - loadSnap()!.availableMemoryBytes) +
                        " / " +
                        formatBytes(loadSnap()!.totalMemoryBytes)
                      : ""
                  }
                  ariaLabel={
                    t("Memory") +
                    ": " +
                    (loadSnap()
                      ? formatBytes(loadSnap()!.totalMemoryBytes - loadSnap()!.availableMemoryBytes) +
                        " / " +
                        formatBytes(loadSnap()!.totalMemoryBytes)
                      : "")
                  }
                  tooltip={
                    loadSnap()
                      ? t("%{available} available", {
                          available: formatBytes(loadSnap()!.availableMemoryBytes),
                        })
                      : undefined
                  }
                />
                {loadSnap()?.diskTotalBytes != null ? (
                  <DetailsBarRow
                    label={t("Disk")}
                    fillPct={Math.round(
                      ((loadSnap()!.diskUsedBytes ?? 0) / loadSnap()!.diskTotalBytes!) * 100,
                    )}
                    value={
                      formatBytes(loadSnap()!.diskUsedBytes ?? 0) +
                      " / " +
                      formatBytes(loadSnap()!.diskTotalBytes!)
                    }
                    ariaLabel={
                      t("Disk") +
                      ": " +
                      t("%{used} of %{total} used, %{free} free", {
                        used: formatBytes(loadSnap()!.diskUsedBytes ?? 0),
                        total: formatBytes(loadSnap()!.diskTotalBytes!),
                        free: formatBytes(loadSnap()!.diskFreeBytes ?? 0),
                      })
                    }
                    tooltip={
                      t("Disk") +
                      ": " +
                      t("%{used} of %{total} used, %{free} free", {
                        used: formatBytes(loadSnap()!.diskUsedBytes ?? 0),
                        total: formatBytes(loadSnap()!.diskTotalBytes!),
                        free: formatBytes(loadSnap()!.diskFreeBytes ?? 0),
                      })
                    }
                  />
                ) : null}
              </View>
            </>
          ) : null}
          {!anyShown() ? (
            <View class="p-2">
              <Menu
                trigger={
                  <View
                    class="flex-row items-center gap-2 px-2 h-8 rounded-md hover:bg-accent"
                    accessibilityLabel={t("Choose what to show")}
                  >
                    <Icon name="sliders-horizontal" size={14} />
                    <Text class="text-sm text-foreground">{t("Choose what to show")}</Text>
                  </View>
                }
                popupClass="min-w-56 rounded-lg bg-popover border border-border p-1 shadow-md"
              >
                <View class="px-2.5 pt-1.5 pb-1">
                  <Text class="text-[10px] font-medium text-muted-foreground">
                    {t("Show in thread details")}
                  </Text>
                </View>
                {THREAD_DETAILS_ITEMS.map((item) => (
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => props.onToggleDetailsItem?.(item.id, !vis(item.id))}
                  >
                    <Text class="flex-1">{t(item.label)}</Text>
                    {vis(item.id) ? <Icon name="check" size={14} /> : null}
                  </MenuItem>
                ))}
                <MenuSeparator class="border-t border-border/60 my-1" />
                <MenuItem
                  disabled={props.detailsIsDefault}
                  class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                  onSelect={() => props.onResetDetailsItems?.()}
                >
                  <Text>{t("Reset to default")}</Text>
                </MenuItem>
              </Menu>
            </View>
          ) : null}
        </View>
      </Scroll>
      {newBranchOpen() ? (
        <View class="fixed inset-0 items-center justify-center" style={{ zIndex: 90 }}>
          <View
            class="absolute inset-0 bg-background/60"
            onPress={() => newBranchOpen.set(false)}
          />
          <View
            class="w-[440px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl p-6 gap-3"
            style={{ zIndex: 91 }}
          >
            <Text class="text-base font-semibold text-foreground">{t("New branch")}</Text>
            <Text class="text-xs text-muted-foreground">
              {t("Creates the branch from the current HEAD and switches to it.")}
            </Text>
            <Input
              value={newBranchName()}
              onChange={(e) => newBranchName.set(e.value)}
              accessibilityLabel={t("Branch name")}
              placeholder="feat/my-change"
              class="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
            />
            {newBranchProblem() ? (
              <Text class="text-xs" style={{ color: "#dc2626" }}>
                {newBranchProblem() === "empty"
                  ? t("Enter a branch name.")
                  : t("That branch name is not valid.")}
              </Text>
            ) : null}
            <View class="flex-row justify-end gap-2">
              <Button
                class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => newBranchOpen.set(false)}
              >
                <Text class="text-xs text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 items-center justify-center rounded-md bg-primary px-3 disabled:opacity-40"
                accessibilityLabel={t("Create branch")}
                disabled={newBranchProblem() !== null}
                onPress={() => {
                  const name = newBranchName().trim();
                  if (!name || branchNameProblem(name) !== null) return;
                  props.onSwitchBranch?.(name, true);
                  newBranchOpen.set(false);
                }}
              >
                <Text class="text-xs font-medium text-primary-foreground">{t("Create")}</Text>
              </Button>
            </View>
          </View>
        </View>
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
  browserDefaultAppearance?: "system" | "light" | "dark";
  browserDefaultViewport?:
    | { kind: "fill" }
    | { kind: "sized"; width: number; height: number; presetId?: string };
  requestedPreview?: { seq: number; url: string } | null;
  onOpenBrowserMiniPlayer?: (payload: { url: string; title: string; zoom: number }) => void;
  sidecarClient?: import("./browserSidecar").BrowserSidecarClient | null;
  agentTabId?: string | null;
  agentTabs?: import("./browserSidecar").SidecarTabSummary[];
  onSelectAgentTab?: (tabId: string | null) => void;
  onPopoutBrowserWindow?: (payload: { url: string; title: string; zoom: number }) => void;
  diffColorScheme: string;
  onSelectFile?: (relPath: string) => void;
  onClearPreviewFile?: () => void;
  onRefreshFiles?: () => void;
  previewFile?: { path: string; kind: string; content: string; absPath: string; truncated: boolean } | null;
  cwd?: string;
  terminalEnv?: EnvironmentRecord;
  diffLayout?: "split" | "unified";
  diffIgnoreWhitespace?: boolean;
  diffExpandAll?: boolean;
  diffTruncated?: boolean;
  /** Commit the diff is compared against (the scope menu's Commits row). */
  diffBase?: string | null;
  /** Commits offered in the scope menu, newest first. */
  commitOptions?: { sha: string; subject: string }[];
  /** Compare against this commit (null: the working tree against HEAD). */
  onSelectDiffBase?: (sha: string | null) => void;
  /** Re-read the patch past the preview cap (the notice's button). */
  onLoadFullDiff?: () => void;
  /** Base refs the diff can compare against (local/remote branch choices). */
  baseRefChoices?: BaseRefChoice[];
  onLoadBaseRefs?: () => void;
  onSelectBaseRef?: (ref: string | null) => void;
  diffTotals?: { additions: number; deletions: number };
  branchDiffText?: string | null;
  branchDiffTruncated?: boolean;
  branchDiffTotals?: { additions: number; deletions: number };
  onRequestBranchDiff?: () => void;
  onRefreshDiff?: () => void | Promise<void>;
  onDiffLayoutChange?: (layout: "stacked" | "split") => void;
  fileEditorLabel?: string | null;
  onOpenFileInEditor?: (absPath: string) => void;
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
  const DIFF_FILE_TREE_STORAGE_KEY = "t1code-nsh.diff-file-tree-open.v1";
  const diffScope = signal<"uncommitted" | "branch">("uncommitted");
  const wordWrapOverride = signal<boolean | null>(null);
  const wsOverride = signal<boolean | null>(null);
  const hideTestFiles = signal(false);
  const fileTreeOpen = signal(false);
  /** File tree width in points (original tree resize handle; 208 by default). */
  const treeWidth = signal(208);
  let treeDrag: { startX: number; startW: number } | null = null;
  const clampTreeWidth = (value: number) => Math.min(420, Math.max(160, Math.round(value)));
  const diffRef = signal<DiffViewRef | null>(null);
  const collapsedPaths = signal<string[]>([]);
  const selectedFilePath = signal<string | null>(null);
  const dirCollapsed = signal<Record<string, boolean>>({});
  const copiedFilePath = signal<string | null>(null);
  const diffRefreshing = signal(false);
  const contentsCopied = signal(false);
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

  const activePatch = () =>
    diffScope() === "branch" ? (props.branchDiffText ?? "") : props.diffText;
  const activeTruncated = () =>
    diffScope() === "branch" ? !!props.branchDiffTruncated : !!props.diffTruncated;
  const activeTotals = () => {
    if (diffScope() === "branch") return props.branchDiffTotals ?? diffStats(activePatch());
    return props.diffTotals ?? diffStats(props.diffText);
  };
  const baseShort = () =>
    props.diffBase
      ? props.diffBase.length > 12
        ? props.diffBase.slice(0, 7)
        : props.diffBase
      : "";
  const scopeLabel = () =>
    diffScope() === "branch"
      ? t("Changes")
      : props.diffBase
        ? t("Since %{sha}", { sha: baseShort() })
        : t("Uncommitted");
  const parsedEntries = () => parsePatchFiles(activePatch());
  const testFileCount = () => parsedEntries().filter((e) => isTestChangedFile(e.path)).length;
  const shownFilter = () =>
    filterPatchTestFiles(activePatch(), hideTestFiles(), selectedFilePath());
  const shownPatch = () => shownFilter().patch;
  const shownEntries = () =>
    parsedEntries().filter(
      (e) => !hideTestFiles() || e.path === selectedFilePath() || !isTestChangedFile(e.path),
    );
  const effectiveWrap = () => wordWrapOverride() ?? props.wordWrap ?? false;
  const effectiveIgnoreWs = () => wsOverride() ?? props.diffIgnoreWhitespace ?? false;
  const allDiffFilesCollapsed = () => {
    const paths = parsedEntries().map((e) => e.path);
    return paths.length > 0 && paths.every((p) => collapsedPaths().includes(p));
  };
  const emptyDiffText = () => {
    const p = activePatch();
    return !p.trim() || p.trim() === NO_CHANGES_PATCH
      ? t("No net changes in this selection.")
      : t("No patch available for this selection.");
  };
  const patchStatusMeta = (status: string) =>
    status === "added"
      ? { letter: "A", color: "#16a34a" }
      : status === "deleted"
        ? { letter: "D", color: "#dc2626" }
        : status === "renamed"
          ? { letter: "R", color: "#2563eb" }
          : status === "copied"
            ? { letter: "C", color: "#2563eb" }
            : { letter: "M", color: "#d97706" };
  const copyFilePath = (path: string) => {
    const cwd = props.cwd ?? "";
    const abs = cwd.startsWith("/") ? cwd.replace(/\/$/, "") + "/" + path : path;
    void Clipboard.writeText(abs)
      .then(() => {
        copiedFilePath.set(path);
        setTimeout(() => {
          if (copiedFilePath() === path) copiedFilePath.set(null);
        }, 2000);
      })
      .catch(() => {});
  };
  const copyPreviewContents = () => {
    const pf = props.previewFile;
    if (!pf) return;
    void Clipboard.writeText(pf.content)
      .then(() => {
        contentsCopied.set(true);
        setTimeout(() => contentsCopied.set(false), 2000);
      })
      .catch(() => {});
  };
  const toggleDiffFileTree = () => {
    const next = !fileTreeOpen();
    fileTreeOpen.set(next);
    void Storage.setItem(DIFF_FILE_TREE_STORAGE_KEY, next ? "true" : "false").catch(() => {});
  };
  const toggleAllDiffFiles = async () => {
    const ref = diffRef();
    if (!ref) return;
    const fs = await ref.files().catch(() => []);
    if (!fs.length) return;
    const allCollapsed = fs.every((f) => f.collapsed);
    for (const f of fs) {
      if (allCollapsed) ref.expandFile(f.path);
      else ref.collapseFile(f.path);
    }
  };
  const refreshDiff = async () => {
    if (diffRefreshing()) return;
    diffRefreshing.set(true);
    try {
      await props.onRefreshDiff?.();
    } finally {
      diffRefreshing.set(false);
    }
  };
  const treeGroups = () => {
    const map = new Map<string, ReturnType<typeof parsePatchFiles>>();
    for (const e of shownEntries()) {
      const dir = e.path.includes("/") ? e.path.slice(0, e.path.lastIndexOf("/")) : "";
      const arr = map.get(dir) ?? [];
      arr.push(e);
      map.set(dir, arr);
    }
    return Array.from(map.entries()).map(([dir, files]) => ({ dir, files }));
  };
  const allDiffDirsExpanded = () => treeGroups().every((g) => !dirCollapsed()[g.dir]);
  const toggleAllDiffDirs = () => {
    const expand = !allDiffDirsExpanded();
    const next: Record<string, boolean> = {};
    if (!expand) {
      for (const g of treeGroups()) next[g.dir] = true;
    }
    dirCollapsed.set(next);
  };
  const fileHeader = (value: DiffFile) => {
    const meta = patchStatusMeta(value.status);
    const copied = copiedFilePath() === value.path;
    return (
      <View class="flex-row items-center gap-1 px-2 h-8 bg-muted/40 border-y border-border/60">
        <Button
          class="size-6 items-center justify-center rounded hover:bg-accent shrink-0"
          accessibilityLabel={
            value.collapsed
              ? t("Expand %{path}", { path: value.path })
              : t("Collapse %{path}", { path: value.path })
          }
          tooltip={value.collapsed ? t("Expand diff") : t("Collapse diff")}
          onPress={() => diffRef()?.toggleFile(value.path)}
        >
          <Icon name={value.collapsed ? "chevron-right" : "chevron-down"} size={14} />
        </Button>
        <Text
          class="w-3 text-center text-[10px] font-bold shrink-0"
          style={{ color: meta.color }}
        >
          {meta.letter}
        </Text>
        <Text class="flex-1 truncate text-xs font-medium text-foreground">{value.path}</Text>
        <Text
          class="text-[10px] font-medium tabular-nums shrink-0"
          style={{ color: "#16a34a" }}
        >
          +{formatDiffCount(value.added)}
        </Text>
        <Text class="text-[10px] font-medium tabular-nums shrink-0" style={{ color: "#dc2626" }}>
          -{formatDiffCount(value.deleted)}
        </Text>
        <Button
          class="size-6 items-center justify-center rounded hover:bg-accent shrink-0"
          accessibilityLabel={t("Copy file path")}
          tooltip={copied ? t("Copied") : t("Copy path")}
          onPress={() => copyFilePath(value.path)}
        >
          <Icon name={copied ? "check" : "copy"} size={12} />
        </Button>
      </View>
    );
  };
  effect(() => {
    void Storage.getItem(DIFF_FILE_TREE_STORAGE_KEY)
      .then((v) => {
        if (v === "true") fileTreeOpen.set(true);
      })
      .catch(() => {});
  });
  effect(() => {
    if (props.tab === "diff" && diffScope() === "branch" && props.branchDiffText == null) {
      props.onRequestBranchDiff?.();
    }
  });
  effect(() => {
    const patch = shownPatch();
    const ref = diffRef();
    if (!ref || !patch || patch.trim() === NO_CHANGES_PATCH) return;
    void ref
      .files()
      .then((fs) => {
        collapsedPaths.set(fs.filter((f) => f.collapsed).map((f) => f.path));
      })
      .catch(() => {});
  });
  effect(() => {
    props.previewFile?.path;
    contentsCopied.set(false);
  });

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
            env={props.terminalEnv}
            maxWidth={props.htmlPreviewMaxWidth}
            homepage={props.browserHomepage}
            restoreTabs={props.browserRestoreTabs}
            searchTemplate={props.browserSearchTemplate}
            defaultZoomFactor={props.browserDefaultZoomFactor}
            defaultAppearance={props.browserDefaultAppearance}
            defaultViewport={props.browserDefaultViewport}
            requestedPreview={props.requestedPreview}
            onOpenMiniPlayer={props.onOpenBrowserMiniPlayer}
            sidecarClient={props.sidecarClient}
            agentTabId={props.agentTabId}
            agentTabs={props.agentTabs}
            onSelectAgentTab={props.onSelectAgentTab}
            onPopoutWindow={props.onPopoutBrowserWindow}
          />
        </View>
      ) : props.tab === "diff" ? (
        <View class="flex-1 min-h-0 flex-col">
          <View class="flex-row items-center gap-1 px-2 pt-2 pb-1.5">
            <Menu
              trigger={
                <View
                  class="flex-row items-center gap-1 h-7 px-2 rounded-md bg-accent/60 hover:bg-accent shrink-0"
                  accessibilityLabel={t("Diff scope: %{scope}", { scope: scopeLabel() })}
                >
                  <Text class="text-xs font-medium text-foreground">{scopeLabel()}</Text>
                  <Icon name="chevron-down" size={13} />
                </View>
              }
              popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
            >
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                onSelect={() => diffScope.set("branch")}
              >
                <Text class="flex-1">{t("Changes")}</Text>
                {diffScope() === "branch" ? <Icon name="check" size={14} /> : null}
              </MenuItem>
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                onSelect={() => diffScope.set("uncommitted")}
              >
                <Text class="flex-1">{t("Uncommitted")}</Text>
                {diffScope() === "uncommitted" ? <Icon name="check" size={14} /> : null}
              </MenuItem>
              <MenuItem
                disabled
                class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground"
              >
                <Text class="flex-1">{t("Latest turn")}</Text>
              </MenuItem>
              {props.onSelectDiffBase ? (
                <Submenu
                  trigger={
                    <View class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent justify-between">
                      <Text class="flex-1">{t("Commits")}</Text>
                      <Icon name="chevron-right" size={13} />
                    </View>
                  }
                  back={
                    <View class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground">
                      <Icon name="undo-2" size={13} />
                      <Text>{t("Back")}</Text>
                    </View>
                  }
                >
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => props.onSelectDiffBase?.(null)}
                  >
                    <Text class="flex-1">{t("Uncommitted")}</Text>
                    {props.diffBase ? null : <Icon name="check" size={14} />}
                  </MenuItem>
                  {(props.commitOptions ?? []).map((commit) => (
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      onSelect={() => props.onSelectDiffBase?.(commit.sha)}
                    >
                      <Text class="text-xs tabular-nums" style={{ color: token("muted-foreground") }}>
                        {commit.sha.slice(0, 7)}
                      </Text>
                      <Text class="flex-1" style={{ numberOfLines: 1 }}>
                        {commit.subject}
                      </Text>
                      {props.diffBase === commit.sha ? <Icon name="check" size={14} /> : null}
                    </MenuItem>
                  ))}
                </Submenu>
              ) : null}
              {props.onSelectBaseRef ? (
                <Submenu
                  trigger={
                    <View class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent justify-between">
                      <Text class="flex-1">{t("Base branch")}</Text>
                      <Text class="text-xs text-muted-foreground" style={{ maxWidth: 120, numberOfLines: 1 }}>
                        {props.diffBase ? baseShort() : t("HEAD")}
                      </Text>
                      <Icon name="chevron-right" size={13} />
                    </View>
                  }
                  onOpenChange={(event: { open: boolean }) => {
                    if (event.open) props.onLoadBaseRefs?.();
                  }}
                  back={
                    <View class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground">
                      <Icon name="undo-2" size={13} />
                      <Text>{t("Back")}</Text>
                    </View>
                  }
                >
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => props.onSelectBaseRef?.(null)}
                  >
                    <Text class="flex-1">{t("Working tree against HEAD")}</Text>
                    {props.diffBase ? null : <Icon name="check" size={14} />}
                  </MenuItem>
                  {(props.baseRefChoices ?? []).map((choice: BaseRefChoice) => {
                    const value = choice.local?.name ?? choice.remote?.name ?? null;
                    return (
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        onSelect={() => props.onSelectBaseRef?.(value)}
                      >
                        <Text class="flex-1" style={{ numberOfLines: 1 }}>
                          {choice.label}
                        </Text>
                        {choice.local === null ? (
                          <Text class="text-[10px] text-muted-foreground">{t("Remote only")}</Text>
                        ) : null}
                        {value !== null && props.diffBase === value ? (
                          <Icon name="check" size={14} />
                        ) : null}
                      </MenuItem>
                    );
                  })}
                </Submenu>
              ) : null}
            </Menu>
            <Text class="flex-1 min-w-0 truncate text-[11px] text-muted-foreground">
              {props.diffNote}
            </Text>
            {parsedEntries().length > 0 ? (
              <View class="flex-row items-center gap-2 shrink-0 pr-1">
                <Text class="text-[11px] font-medium tabular-nums" style={{ color: "#16a34a" }}>
                  +{formatDiffCount(activeTotals().additions)}
                </Text>
                <Text class="text-[11px] font-medium tabular-nums" style={{ color: "#dc2626" }}>
                  -{formatDiffCount(activeTotals().deletions)}
                </Text>
              </View>
            ) : null}
            <Button
              class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
              accessibilityLabel={diffRefreshing() ? t("Refreshing diff") : t("Refresh diff")}
              tooltip={diffRefreshing() ? t("Refreshing diff…") : t("Refresh diff")}
              onPress={() => void refreshDiff()}
            >
              <Icon name="rotate-cw" size={14} />
            </Button>
            {parsedEntries().length > 0 ? (
              <Button
                class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                accessibilityLabel={
                  allDiffFilesCollapsed() ? t("Expand all files") : t("Collapse all files")
                }
                tooltip={allDiffFilesCollapsed() ? t("Expand all files") : t("Collapse all files")}
                onPress={() => void toggleAllDiffFiles()}
              >
                <Icon
                  name={allDiffFilesCollapsed() ? "chevrons-up-down" : "chevrons-down-up"}
                  size={14}
                />
              </Button>
            ) : null}
            <View
              class="flex-row items-center rounded-md border border-border bg-muted p-0.5 gap-0.5 shrink-0"
              accessibilityLabel={t("Diff layout")}
            >
              <Button
                class={
                  "size-6 items-center justify-center rounded " +
                  ((props.diffLayout ?? "unified") === "unified" ? "bg-card" : "")
                }
                accessibilityLabel={t("Stacked diff view")}
                tooltip={t("Stacked diff view")}
                onPress={() => props.onDiffLayoutChange?.("stacked")}
              >
                <Icon name="square-split-horizontal" size={13} />
              </Button>
              <Button
                class={
                  "size-6 items-center justify-center rounded " +
                  ((props.diffLayout ?? "unified") === "split" ? "bg-card" : "")
                }
                accessibilityLabel={t("Split diff view")}
                tooltip={t("Split diff view")}
                onPress={() => props.onDiffLayoutChange?.("split")}
              >
                <Icon name="square-split-vertical" size={13} />
              </Button>
            </View>
            <Button
              class={
                "size-7 items-center justify-center rounded-md hover:bg-accent shrink-0" +
                (effectiveWrap() ? " bg-accent" : "")
              }
              accessibilityLabel={
                effectiveWrap() ? t("Disable diff line wrapping") : t("Enable diff line wrapping")
              }
              tooltip={
                effectiveWrap() ? t("Disable line wrapping") : t("Enable line wrapping")
              }
              onPress={() => wordWrapOverride.set(!effectiveWrap())}
            >
              <Icon name="text-search" size={14} />
            </Button>
            <Button
              class={
                "size-7 items-center justify-center rounded-md hover:bg-accent shrink-0" +
                (effectiveIgnoreWs() ? " bg-accent" : "")
              }
              accessibilityLabel={
                effectiveIgnoreWs() ? t("Show whitespace changes") : t("Hide whitespace changes")
              }
              tooltip={
                effectiveIgnoreWs() ? t("Show whitespace changes") : t("Hide whitespace changes")
              }
              onPress={() => wsOverride.set(!effectiveIgnoreWs())}
            >
              <Icon name="minus" size={14} />
            </Button>
            {testFileCount() > 0 ? (
              <Button
                class={
                  "size-7 items-center justify-center rounded-md hover:bg-accent shrink-0" +
                  (hideTestFiles() ? " bg-accent" : "")
                }
                accessibilityLabel={t("Hide test files")}
                tooltip={
                  hideTestFiles()
                    ? testFileCount() === 1
                      ? t("Show %{count} hidden test file", {
                          count: String(testFileCount()),
                        })
                      : t("Show %{count} hidden test files", {
                          count: String(testFileCount()),
                        })
                    : t("Hide test files")
                }
                onPress={() => hideTestFiles.set(!hideTestFiles())}
              >
                <Icon name="flask-conical" size={14} />
              </Button>
            ) : null}
            {parsedEntries().length > 0 ? (
              <Button
                class={
                  "size-7 items-center justify-center rounded-md hover:bg-accent shrink-0" +
                  (fileTreeOpen() ? " bg-accent" : "")
                }
                accessibilityLabel={
                  fileTreeOpen() ? t("Hide file tree") : t("Show file tree")
                }
                tooltip={fileTreeOpen() ? t("Hide file tree") : t("Show file tree")}
                onPress={() => toggleDiffFileTree()}
              >
                <Icon name="folder-tree" size={14} />
              </Button>
            ) : null}
          </View>
          {activeTruncated() && parsedEntries().length > 0 ? (
            <View class="border-b border-border/60 bg-muted/40 px-3 py-1.5 flex-row items-center gap-2">
              <Text class="flex-1 text-[10px] text-muted-foreground">
                {t("This preview exceeds the size limit. Changes shown are incomplete. Totals include all changes.")}
              </Text>
              {props.onLoadFullDiff ? (
                <Button
                  class="h-6 items-center justify-center rounded-md border border-border bg-background px-2"
                  accessibilityLabel={t("Load the full diff")}
                  onPress={() => props.onLoadFullDiff?.()}
                >
                  <Text class="text-[10px] text-foreground">{t("Load the full diff")}</Text>
                </Button>
              ) : null}
            </View>
          ) : null}
          <View class="flex-1 min-h-0 flex-row">
            <View class="flex-1 min-w-0 min-h-0">
              {diffScope() === "branch" && props.branchDiffText == null ? (
                <View class="flex-1 items-center justify-center px-3">
                  <Text class="text-xs text-muted-foreground">{t("Loading changes...")}</Text>
                </View>
              ) : parsedEntries().length === 0 ? (
                <View class="flex-1 items-center justify-center px-3">
                  <Text class="text-xs text-muted-foreground">{emptyDiffText()}</Text>
                </View>
              ) : shownEntries().length === 0 ? (
                <View class="flex-1 flex-row flex-wrap items-center justify-center gap-2 px-3">
                  <Text class="text-xs text-muted-foreground">
                    {testFileCount() === 1
                      ? t("%{count} test file hidden", { count: String(testFileCount()) })
                      : t("%{count} test files hidden", { count: String(testFileCount()) })}
                  </Text>
                  <Button
                    class="px-1.5 h-6 items-center justify-center rounded hover:bg-accent"
                    accessibilityLabel={t("Show test files")}
                    onPress={() => hideTestFiles.set(false)}
                  >
                    <Text class="text-xs text-foreground underline">{t("Show test files")}</Text>
                  </Button>
                </View>
              ) : (
                <DiffView
                  ref={(r) => diffRef.set(r)}
                  patch={shownPatch()}
                  class="flex-1"
                  fontFamily={props.codeFontFamily}
                  fontSize={props.codeFontSize}
                  softWrap={effectiveWrap()}
                  layout={props.diffLayout ?? "unified"}
                  ignoreWhitespace={effectiveIgnoreWs()}
                  expandAll={props.diffExpandAll}
                  renderFileHeader={(value) => fileHeader(value)}
                  onFileToggle={(e) => {
                    const path = e.file.path;
                    const next = collapsedPaths().filter((p) => p !== path);
                    if (e.file.collapsed) next.push(path);
                    collapsedPaths.set(next);
                  }}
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
              )}
            </View>
            {fileTreeOpen() && shownEntries().length > 0 ? (
              <View
                class="w-[5px] shrink-0 bg-transparent hover:bg-accent/60"
                style={{ cursor: "col-resize" }}
                accessibilityLabel={t("Resize file tree")}
                onStartShouldSetResponder={() => true}
                onResponderGrant={(e) => {
                  treeDrag = { startX: e.pageX, startW: treeWidth() };
                }}
                onResponderMove={(e) => {
                  if (!treeDrag) return;
                  treeWidth.set(clampTreeWidth(treeDrag.startW - (e.pageX - treeDrag.startX)));
                }}
                onResponderRelease={() => {
                  treeDrag = null;
                }}
              />
            ) : null}
            {fileTreeOpen() && shownEntries().length > 0 ? (
              <View
                testID="diff-file-tree"
                style={{ width: treeWidth() }}
                class="shrink-0 min-h-0 flex-col"
              >
                <View class="flex-row items-center gap-1 px-2 h-10 border-b border-border/60">
                  <Text class="px-1 text-xs font-medium text-foreground">{t("Files")}</Text>
                  <Text class="ml-auto text-xs tabular-nums text-muted-foreground">
                    {shownEntries().length}
                  </Text>
                  {treeGroups().some((g) => g.dir) ? (
                    <Button
                      class="size-6 items-center justify-center rounded hover:bg-accent shrink-0"
                      accessibilityLabel={
                        allDiffDirsExpanded() ? t("Collapse all folders") : t("Expand all folders")
                      }
                      tooltip={
                        allDiffDirsExpanded() ? t("Collapse all folders") : t("Expand all folders")
                      }
                      onPress={() => toggleAllDiffDirs()}
                    >
                      <Icon
                        name={allDiffDirsExpanded() ? "chevrons-down-up" : "chevrons-up-down"}
                        size={13}
                      />
                    </Button>
                  ) : null}
                </View>
                <Scroll class="flex-1">
                  <View class="py-1 gap-0.5">
                    {treeGroups().map((g) => (
                      <View>
                        {g.dir ? (
                          <Button
                            class="flex-row items-center gap-1.5 px-2 h-7 hover:bg-accent"
                            accessibilityLabel={g.dir}
                            onPress={() =>
                              dirCollapsed.set({
                                ...dirCollapsed(),
                                [g.dir]: !dirCollapsed()[g.dir],
                              })
                            }
                          >
                            <Icon
                              name={dirCollapsed()[g.dir] ? "chevron-right" : "chevron-down"}
                              size={13}
                            />
                            <Icon name="folder" size={13} />
                            <Text class="flex-1 truncate text-xs text-foreground">{g.dir}</Text>
                          </Button>
                        ) : null}
                        {dirCollapsed()[g.dir]
                          ? []
                          : g.files.map((e) => {
                              const meta = patchStatusMeta(e.status);
                              const sel = selectedFilePath() === e.path;
                              return (
                                <Button
                                  class={
                                    "flex-row items-center gap-1.5 px-2 h-7 hover:bg-accent" +
                                    (sel ? " bg-accent" : "")
                                  }
                                  accessibilityLabel={e.path}
                                  onPress={() => {
                                    selectedFilePath.set(e.path);
                                    diffRef()?.scrollToFile(e.path);
                                  }}
                                >
                                  {g.dir ? <View style={{ width: 14 }} /> : null}
                                  <Text
                                    class="w-3 text-center text-[10px] font-bold shrink-0"
                                    style={{ color: meta.color }}
                                  >
                                    {meta.letter}
                                  </Text>
                                  <Text class="flex-1 truncate text-xs text-foreground">
                                    {e.path.includes("/")
                                      ? e.path.slice(e.path.lastIndexOf("/") + 1)
                                      : e.path}
                                  </Text>
                                  <Text
                                    class="text-[10px] font-medium tabular-nums shrink-0"
                                    style={{ color: "#16a34a" }}
                                  >
                                    +{formatDiffCount(e.added)}
                                  </Text>
                                  <Text
                                    class="text-[10px] font-medium tabular-nums shrink-0"
                                    style={{ color: "#dc2626" }}
                                  >
                                    -{formatDiffCount(e.deleted)}
                                  </Text>
                                </Button>
                              );
                            })}
                      </View>
                    ))}
                  </View>
                </Scroll>
              </View>
            ) : null}
          </View>
        </View>
      ) : 
props.tab === "terminal" ? (
        <View class="flex-1 px-3 py-3">
          <TerminalPane
            note="Shell in a PTY (python broker) — resize follows the pane"
            fontFamily={props.terminalFontFamily}
            fontSize={props.terminalFontSize}
            cwd={props.cwd}
            env={props.terminalEnv}
            sessionKey={panelTerminalSessionKey(props.cwd, props.terminalEnv?.id)}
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
              <Button
                class="size-6 items-center justify-center rounded hover:bg-accent shrink-0"
                accessibilityLabel={t("Copy contents")}
                tooltip={contentsCopied() ? t("Copied") : t("Copy contents")}
                onPress={() => copyPreviewContents()}
              >
                <Icon name={contentsCopied() ? "check" : "copy"} size={12} />
              </Button>
              {props.onOpenFileInEditor ? (
                <Button
                  class="size-6 items-center justify-center rounded hover:bg-accent shrink-0"
                  accessibilityLabel={
                    props.fileEditorLabel
                      ? t("Open in %{editor}", { editor: props.fileEditorLabel })
                      : t("Open in editor")
                  }
                  tooltip={
                    props.fileEditorLabel
                      ? t("Open in %{editor}", { editor: props.fileEditorLabel })
                      : t("Open in editor")
                  }
                  onPress={() => props.onOpenFileInEditor?.(props.previewFile!.absPath)}
                >
                  <Icon name="square-arrow-out-up-right" size={12} />
                </Button>
              ) : null}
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
