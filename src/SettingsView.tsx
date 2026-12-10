import { appInfo, Clipboard, colorScheme, effect, keymap, Scroll, signal, Storage, Text, View, type JSX, type InputRef } from "nsh";
import { platform } from "process";
import { Notifications } from "nsh";
import { AlertDialog, Button, Input, Select, Slider, Switch } from "nsh/base";
import { brandIconName, Icon } from "./Icon";
import {
  CATALOG_STORAGE_KEY,
  PERMISSION_MODE_LABELS,
  deleteMcpServer,
  describeSchedule,
  discoverMcpServers,
  errorText,
  listMcpSources,
  probeMcpServer,
  probeProviderBinary,
  type LocalSimulatorProbe,
  type SshProbeResult,
  saveMcpServer,
  splitCommandArgs,
  type McpServerEntry,
  type ModelCatalog,
  type ModelSelection,
  type PermissionMode,
  type ProviderProbe,
} from "./agent";
import { Speech } from "nsh-extra";
import {
  ACCENTS,
  type AppearanceSettings,
} from "./theme";
import {
  nativeLanguageName,
  SUPPORTED_LOCALES,
  SYSTEM_LANGUAGE,
  t,
  type TranslationKey,
} from "./i18n";
import type {
  GeneralSettings,
  NotificationMode,
  ProjectAction,
  ProjectDefaults,
  ProjectSettingsMap,
  ProviderDriverKind,
  ProviderInstance,
  SourceControlSettings,
  ThreadDefaults,
  SnoozePresetSetting,
  BotRecord,
  DeviceHost,
  DeviceHostsState,
  SecretProviderEntry,
  SshDeviceHost,
  BrowserSettings,
  LabsSettings,
  ScheduledTask,
  ScheduledTaskRun,
  SnapShotSettings,
  WorktreeCleanupRules,
  WorktreeSettings,
  NavigationEntries,
} from "./persistence";
import type { Thread } from "./data";
import {
  BROWSER_SETTINGS_KEY,
  DEFAULT_BROWSER_SETTINGS,
  GENERAL_STORAGE_KEY,
  LABS_SETTINGS_KEY,
  MODEL_PREFS_KEY,
  PROJECT_SETTINGS_KEY,
  PROVIDER_INSTANCES_KEY,
  SCHEDULED_TASKS_KEY,
  SNAP_SHOT_SETTINGS_KEY,
  SOURCE_CONTROL_SETTINGS_KEY,
  STORAGE_KEY,
  THREAD_DEFAULTS_KEY,
  WORKTREE_SETTINGS_KEY,
  DEFAULT_SNOOZE_PRESETS,
  classifySecretProvider,
  deviceHostIdFromLabel,
  fallbackSecretProviderId,
  isValidBotMemoryFilePath,
  isValidDeviceHostId,
  secretProviderIdFromName,
  defaultProjectDefaults,
  deriveAvailableInstanceId,
  deriveInstanceId,
  isSourceControlProviderOffered,
  resolveWizardNavigation,
  SOURCE_CONTROL_PROVIDERS,
  validateInstanceId,
} from "./persistence";
import { TerminalPane } from "./TerminalPane";
import { BOT_TEMPLATES, DEFAULT_BOT_MAX_MEMORY_BYTES, DEFAULT_BOT_MAX_SOUL_BYTES, formatByteCount, utf8ByteLength, type BotTemplateId } from "./bots";
import { BROWSER_HISTORY_KEY, BROWSER_TABS_KEY } from "./BrowserPanel";

const SWITCH_TRACK =
  "w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary";
const SWITCH_THUMB =
  "size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform";

const KIND_BIN_NAMES: Record<string, string> = {
  opencode: "opencode",
  claude: "claude",
  claudeAgent: "claude",
  codex: "codex",
  pi: "pi",
  antigravity: "agy",
  fx: "fx",
  kiro: "kiro-cli",
};

/** Shell line that signs in to a provider instance (env exported first). */
function loginCommandFor(inst: ProviderInstance): string {
  const bin = inst.executable.trim() || KIND_BIN_NAMES[inst.driver] || "";
  if (!bin) return "";
  const suffix =
    inst.driver === "codex"
      ? "login"
      : inst.driver === "opencode" ||
          inst.driver === "claudeAgent" ||
          inst.driver === "pi"
        ? "auth login"
        : "";
  if (!suffix) return "";
  const sq = (s: string) => `'${s.replace(/'/g, `'\''`)}'`;
  const prefix = inst.env
    .filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name))
    .map((e) => `${e.name}=${sq(e.value)} `)
    .join("");
  return `${prefix}${sq(bin)} ${suffix}\n`;
}


interface NavEntry {
  id: string;
  label: TranslationKey;
  icon: string;
  group?: TranslationKey;
}

const SECTIONS: NavEntry[] = [
  { id: "general", label: "General", icon: "settings-2" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "chat", label: "Chat", icon: "message-square-text" },
  { id: "diffs", label: "Diffs & pull requests", icon: "file-diff" },
  { id: "keybindings", label: "Keybindings", icon: "keyboard" },
  { id: "voice", label: "Voice", icon: "mic" },
  { id: "snap-shot", label: "SnapShots", icon: "camera" },
  { id: "providers", label: "Providers", icon: "bot", group: "Agents" },
  { id: "bots", label: "Bots", icon: "bot" },
  { id: "tools", label: "Tools", icon: "plug" },
  { id: "threads", label: "Threads", icon: "messages-square" },
  { id: "browser", label: "Browser", icon: "globe" },
  { id: "devices", label: "Devices", icon: "smartphone" },
  { id: "scheduled-tasks", label: "Scheduled tasks", icon: "calendar-clock" },
  { id: "projects", label: "Projects", icon: "panels-top-left", group: "Code" },
  { id: "source-control", label: "Source control & issues", icon: "git-branch" },
  { id: "worktrees", label: "Worktrees", icon: "folder-tree" },
  { id: "connections", label: "Environments", icon: "server", group: "Connections" },
  { id: "access", label: "Sharing & access", icon: "shield-check" },
  { id: "secrets", label: "Secrets", icon: "key-round" },
  { id: "maintenance", label: "Maintenance", icon: "wrench" },
  { id: "labs", label: "Labs", icon: "flask-conical" },
  { id: "about", label: "About", icon: "info" },
  { id: "archived", label: "Archive", icon: "archive" },
];

function SegmentedOption(props: {
  label: string;
  selected: boolean;
  small?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      class={`flex-1 h-8 items-center justify-center rounded-md ${
        props.selected ? "bg-card shadow-sm" : ""
      }`}
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      <Text
        class={`${props.small ? "text-xs" : "text-sm"} ${
          props.selected
            ? "font-medium text-foreground"
            : "text-muted-foreground"
        }`}
      >
        {props.label}
      </Text>
    </Button>
  );
}

function SettingRow(props: {
  label: string;
  description: string;
  first?: boolean;
  children?: JSX.Element;
}) {
  return (
    <View
      class={`flex-row items-start gap-4 py-4 ${
        props.first ? "" : "border-t border-border/60"
      }`}
    >
      <View class="flex-1 gap-1">
        <Text class="text-sm font-medium text-foreground">{props.label}</Text>
        <Text class="text-sm text-muted-foreground">{props.description}</Text>
      </View>
      <View class="w-[240px] shrink-0">{props.children}</View>
    </View>
  );
}

function SliderControl(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <View class="flex-row items-center gap-2">
      <Slider
        class="flex-1"
        value={props.value}
        min={props.min}
        max={props.max}
        step={1}
        accessibilityLabel={props.label}
        onChange={(e) => props.onChange(Number(e.value))}
      />
      <Text class="w-12 text-right text-sm text-foreground tabular-nums">
        {props.format ? props.format(props.value) : props.value}
      </Text>
    </View>
  );
}

function SettingsSwitch(props: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View class="flex-row justify-end">
      <Switch
        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
        checked={props.checked}
        accessibilityLabel={props.label}
        onChange={(e) => props.onChange(e.checked)}
      />
    </View>
  );
}

function MiniSelect(props: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  accessibilityLabel: string;
}) {
  const current = props.options.find((o) => o.value === props.value) ?? props.options[0];
  return (
    <Select
      class="w-full"
      placement="bottom"
      align="end"
      cover={false}
      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
      listClass="max-h-[320px]"
      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
      trigger={
        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
          <Text class="flex-1 text-sm text-foreground">{current?.label ?? ""}</Text>
          <Icon name="chevron-down" size={14} />
        </View>
      }
      value={props.value}
      onChange={(e) => {
        if (e.value != null) props.onChange(e.value);
      }}
      items={props.options.map((o) => ({ value: o.value, title: o.label }))}
      accessibilityLabel={props.accessibilityLabel}
    />
  );
}

/** Model picker select for settings rows (catalog-driven, no effort editor). */
function ModelSelect(props: {
  catalog: ModelCatalog | null;
  value: ModelSelection | null;
  onChange: (sel: ModelSelection | null) => void;
  noneLabel?: string;
  accessibilityLabel: string;
}) {
  const entries: { value: string; label: string; sel: ModelSelection }[] = [];
  for (const provider of props.catalog?.providers ?? []) {
    if (provider.id === "replay") continue;
    for (const m of provider.models) {
      entries.push({
        value: `${provider.id}::${m.id}`,
        label: `${provider.name} · ${m.label}`,
        sel: { providerID: provider.id, modelID: m.id, label: m.label },
      });
    }
  }
  if (!entries.length && !props.noneLabel) {
    return <Text class="text-sm text-muted-foreground">{t("No providers available")}</Text>;
  }
  const NONE = "__none__";
  const currentValue = props.value
    ? `${props.value.providerID}::${props.value.modelID}`
    : NONE;
  const currentEntry = entries.find((e) => e.value === currentValue);
  const currentLabel = props.value
    ? (currentEntry?.label ?? `${props.value.providerID} · ${props.value.modelID}`)
    : (props.noneLabel ?? "");
  const options = [
    ...(props.noneLabel ? [{ value: NONE, label: props.noneLabel }] : []),
    ...entries.map((e) => ({ value: e.value, label: e.label })),
  ];
  return (
    <Select
      class="w-full"
      placement="bottom"
      align="end"
      cover={false}
      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
      listClass="max-h-[320px]"
      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
      trigger={
        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
          <Text class="flex-1 text-sm text-foreground">{currentLabel}</Text>
          <Icon name="chevron-down" size={14} />
        </View>
      }
      value={props.value ? currentValue : (options[0]?.value ?? NONE)}
      onChange={(e) => {
        if (e.value == null) return;
        if (e.value === NONE) {
          props.onChange(null);
          return;
        }
        const hit = entries.find((en) => en.value === e.value);
        if (hit) {
          const same =
            props.value &&
            props.value.providerID === hit.sel.providerID &&
            props.value.modelID === hit.sel.modelID;
          props.onChange(same ? props.value : hit.sel);
        }
      }}
      items={options.map((o) => ({ value: o.value, title: o.label }))}
      accessibilityLabel={props.accessibilityLabel}
    />
  );
}


/** Text input with a local draft (wizard exeDraft pattern): controlled
 * props-straight-to-Input loses fast-typed characters in NSH because
 * the parent round-trip resets the field mid-typing. External value
 * changes (programmatic resets) sync back via lastSent tracking. */
function DraftInput(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  accessibilityLabel: string;
}) {
  const draft = signal(props.value);
  let lastSent = props.value;
  effect(() => {
    const v = props.value;
    if (v !== lastSent) {
      lastSent = v;
      draft.set(v);
    }
  });
  return (
    <Input
      value={draft()}
      onChange={(e) => {
        draft.set(e.value);
        lastSent = e.value;
        props.onChange(e.value);
      }}
      placeholder={props.placeholder}
      accessibilityLabel={props.accessibilityLabel}
      class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
    />
  );
}

function RetentionInput(props: {
  label: string;
  value: number | null;
  min: number;
  onChange: (n: number | null) => void;
}) {
  const draft = signal(props.value == null ? "" : String(props.value));
  let lastSent = props.value;
  effect(() => {
    if (props.value !== lastSent) {
      lastSent = props.value;
      draft.set(props.value == null ? "" : String(props.value));
    }
  });
  return (
    <Input
      value={draft()}
      placeholder={t("Never")}
      onChange={(e) => {
        draft.set(e.value);
        const raw = e.value.trim();
        if (!raw) {
          lastSent = null;
          props.onChange(null);
          return;
        }
        if (/^\d+$/.test(raw)) {
          const n = Number(raw);
          if (n >= props.min) {
            lastSent = n;
            props.onChange(n);
          }
        }
      }}
      accessibilityLabel={props.label}
      class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
    />
  );
}

function FontRow(props: {
  label: string;
  description: string;
  family: string;
  onFamily: (v: string) => void;
  size: number;
  minSize: number;
  maxSize: number;
  onSize: (v: number) => void;
  first?: boolean;
}) {
  return (
    <SettingRow label={props.label} description={props.description} first={props.first}>
      <View class="gap-2">
        <Input
          value={props.family}
          onChange={(e) => props.onFamily(e.value)}
          placeholder={t("Default")}
          class="text-sm px-2 py-1.5 border border-border rounded-md"
          accessibilityLabel={`${props.label} family`}
        />
        <SliderControl
          label={`${props.label} size`}
          value={props.size}
          min={props.minSize}
          max={props.maxSize}
          onChange={props.onSize}
        />
      </View>
    </SettingRow>
  );
}

export function SettingsView(props: {
  settings: AppearanceSettings;
  onChange: (patch: Partial<AppearanceSettings>) => void;
  onRestoreDefaults: () => void;
  onClose: () => void;
  language: string;
  onLanguageChange: (value: string) => void;
  general: GeneralSettings;
  onGeneralChange: (patch: Partial<GeneralSettings>) => void;
  providers: ProviderInstance[];
  onProvidersChange: (list: ProviderInstance[]) => void;
  projects: { id: string; name: string }[];
  projectSettings: ProjectSettingsMap;
  onProjectChange: (projectId: string, patch: Partial<ProjectDefaults>) => void;
  worktree: WorktreeSettings;
  onWorktreeChange: (patch: Partial<WorktreeSettings>) => void;
  sourceControl: SourceControlSettings;
  onSourceControlChange: (patch: Partial<SourceControlSettings>) => void;
  catalog: ModelCatalog | null;
  onRunProjectAction: (projectId: string, action: ProjectAction) => void;
  threadDefaults: ThreadDefaults;
  onThreadDefaultsChange: (patch: Partial<ThreadDefaults>) => void;
  threads: Thread[];
  onUnarchiveThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  scheduledTasks: ScheduledTask[];
  scheduledRuns: ScheduledTaskRun[];
  onUpsertTask: (task: ScheduledTask) => void;
  onSetTaskEnabled: (id: string, enabled: boolean) => void;
  onDeleteScheduledTask: (id: string) => void;
  onRunTaskNow: (id: string) => void;
  onOpenThread: (id: string) => void;
  bots: BotRecord[];
  botMemoryTarget: string | null;
  botEditTarget: string | null;
  onCreateBot: (input: { name: string; purpose: string; template: BotTemplateId; model: ModelSelection | null }) => BotRecord;
  onUpdateBot: (slug: string, patch: { title?: string; purpose?: string; model?: ModelSelection | null }) => void;
  onDeleteBot: (slug: string) => void;
  onSaveBotFiles: (slug: string, files: { soul: string; memory: string; memoryFiles: BotRecord["memoryFiles"] }) => void;
  onOpenBotHomeChat: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onConsumeBotTargets: () => void;
  onRestoreAppearanceDefaults: () => void;
  secretProviders: SecretProviderEntry[];
  onUpsertSecretProvider: (entry: SecretProviderEntry) => void;
  onDeleteSecretProvider: (id: string) => void;
  deviceHosts: DeviceHostsState;
  onUpsertDeviceHost: (host: DeviceHost) => void;
  onDeleteDeviceHost: (kind: DeviceHost["kind"], id: string) => void;
  onProbeSshHost: (host: SshDeviceHost) => Promise<SshProbeResult>;
  onProbeLocalSimulators: () => Promise<LocalSimulatorProbe>;
  labsSettings: LabsSettings;
  onLabsChange: (patch: Partial<LabsSettings>) => void;
  snapShotSettings: SnapShotSettings;
  onSnapShotChange: (patch: Partial<SnapShotSettings>) => void;
  browserSettings: BrowserSettings;
  onBrowserSettingsChange: (patch: Partial<BrowserSettings>) => void;
  onDeleteArchivedThreads: () => void;
  onOpenSection: (id: string) => void;
  initialSection?: string;
}) {
  const section = signal(props.initialSection ?? "appearance");
  let settingsSearchRef: InputRef | null = null;
  keymap.bind(
    "/",
    () => settingsSearchRef?.focus(),
    { when: "notEditing" },
  );
  effect(() => {
    const s = props.initialSection;
    if (s) section.set(s);
  });
  const loginFor = signal<ProviderInstance | null>(null);
  const SETTINGS_SEARCH_INDEX: { section: string; label: TranslationKey; keywords?: string }[] = [
    { section: "appearance", label: "Chat width" },
    { section: "appearance", label: "Interface font" },
    { section: "appearance", label: "Monospace font" },
    { section: "appearance", label: "Code font" },
    { section: "appearance", label: "Contrast" },
    { section: "appearance", label: "Glass opacity" },
    { section: "appearance", label: "HTML preview width" },
    { section: "appearance", label: "Font smoothing" },
    { section: "appearance", label: "Environment identification" },
    { section: "appearance", label: "Effort display" },
    { section: "appearance", label: "Keep composer context" },
    { section: "chat", label: "Rich text composer" },
    { section: "chat", label: "Send shortcut" },
    { section: "chat", label: "Show skills in slash menu" },
    { section: "chat", label: "Timestamp format", keywords: "time clock 12-hour 24-hour" },
    { section: "chat", label: "Follow-up behavior" },
    { section: "general", label: "In-app notifications" },
    { section: "diffs", label: "Diff layout" },
    { section: "diffs", label: "Diff colors" },
    { section: "diffs", label: "Hide whitespace changes by default" },
    { section: "diffs", label: "Default diff file state" },
    { section: "voice", label: "Dictation shortcut" },
    { section: "providers", label: "Executable path" },
    { section: "providers", label: "Environment variables", keywords: "env secrets api key" },
    { section: "providers", label: "Launch arguments" },
    { section: "providers", label: "Display name" },
    { section: "providers", label: "Instance ID" },
    { section: "bots", label: "Default model" },
    { section: "bots", label: "Persona & memory" },
    { section: "bots", label: "Home chat" },
    { section: "threads", label: "Model" },
    { section: "threads", label: "Fallback model" },
    { section: "threads", label: "Default permissions" },
    { section: "threads", label: "Workspace" },
    { section: "threads", label: "Snooze presets", keywords: "snooze wake" },
    { section: "threads", label: "Resume after usage limits" },
    { section: "threads", label: "Snooze until limits reset" },
    { section: "threads", label: "Auto-settle merged threads" },
    { section: "projects", label: "Add project base directory" },
    { section: "projects", label: "Clone into host folders" },
    { section: "worktrees", label: "Automatic worktree cleanup" },
    { section: "worktrees", label: "Delete merged worktrees" },
    { section: "worktrees", label: "Branch prefix" },
    { section: "source-control", label: "Default pull request merge method" },
    { section: "source-control", label: "Commit and pull request writing" },
    { section: "source-control", label: "Automatically pull" },
    { section: "browser", label: "Homepage" },
    { section: "browser", label: "Search engine" },
    { section: "browser", label: "Custom search URL" },
    { section: "browser", label: "Default zoom factor" },
    { section: "browser", label: "Restore previous tabs" },
    { section: "snap-shot", label: "Enable snapshots" },
    { section: "snap-shot", label: "Snapshot shortcut" },
    { section: "snap-shot", label: "Play sound" },
    { section: "secrets", label: "Secret providers", keywords: "1password credentials" },
    { section: "devices", label: "Device sources" },
    { section: "devices", label: "Local simulators" },
    { section: "devices", label: "Test connection", keywords: "ssh probe" },
    { section: "connections", label: "Network exposure" },
    { section: "connections", label: "Provider server" },
    { section: "access", label: "Authorized clients" },
    { section: "access", label: "T3 Connect devices" },
    { section: "diagnostics", label: "Copy diagnostics" },
    { section: "maintenance", label: "Delete archived threads" },
    { section: "maintenance", label: "Check provider versions" },
    { section: "maintenance", label: "Keep awake while agents work", keywords: "caffeinate sleep" },
    { section: "maintenance", label: "Clear browser history" },
    { section: "maintenance", label: "Export threads JSON" },
    { section: "labs", label: "Thread groups" },
    { section: "labs", label: "Fast worktree checkout" },
    { section: "labs", label: "Agent feedback" },
    { section: "labs", label: "MCP gateway" },
    { section: "archived", label: "Archived threads" },
  ];
  const settingsSearchResults = () => {
    const q = query().trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_SEARCH_INDEX.filter(
      (entry) =>
        entry.label.toLowerCase().includes(q) ||
        t(entry.label).toLowerCase().includes(q) ||
        (entry.keywords ?? "").includes(q),
    ).slice(0, 24);
  };
  const sectionLabelOf = (id: string) => SECTIONS.find((x) => x.id === id)?.label ?? id;
  const query = signal("");
  return (
    <View class="flex-1 bg-background flex-row" style={{ position: "relative" }}>
      <View class="w-[256px] shrink-0 border-r border-border bg-sidebar">
        <View class="flex-row items-center gap-2 px-3 pt-3 pb-2">
          <View class="flex-1 flex-row items-center gap-2 border border-border rounded-md bg-background px-2">
            <Icon name="search" size={14} />
            <Input
              ref={(r) => {
                settingsSearchRef = r;
              }}
              value={query()}
              onChange={(e) => query.set(e.value)}
              placeholder={props.language ? t("Search settings") : t("Search settings")}
              class="flex-1 text-sm py-1.5"
              accessibilityLabel={t("Search settings")}
            />
            <View class="border border-border rounded px-1.5 py-0.5 bg-muted">
              <Text class="text-[10px] text-muted-foreground">/</Text>
            </View>
          </View>
        </View>
        <Scroll class="flex-1">
          <View class="px-2 pb-2 gap-0.5">
            {query() ? (
              <View class="pb-2 gap-0.5">
                {settingsSearchResults().map((entry) => (
                  <Button
                    class="h-8 flex-row items-center gap-2 rounded-md px-2.5 hover:bg-accent"
                    accessibilityLabel={entry.label}
                    onPress={() => section.set(entry.section)}
                  >
                    <Text class="flex-1 text-sm text-foreground">{t(entry.label)}</Text>
                    <Text class="text-xs text-muted-foreground">{t(sectionLabelOf(entry.section) as TranslationKey)}</Text>
                  </Button>
                ))}
                {settingsSearchResults().length ? null : (
                  <Text class="px-2.5 py-1 text-xs text-muted-foreground">{t("No matching settings.")}</Text>
                )}
              </View>
            ) : null}
            {SECTIONS.filter((s) => {
              const q = query().trim().toLowerCase();
              return (
                t(s.label).toLowerCase().includes(q) ||
                s.label.toLowerCase().includes(q)
              );
            }).map((item) => {
              const selected = item.id === section();
              return (
                <View class="gap-0.5">
                  {item.group ? (
                    <Text class="text-[11px] font-medium text-muted-foreground px-2.5 pt-3 pb-1">
                      {t(item.group)}
                    </Text>
                  ) : null}
                  <Button
                    class={`flex-row items-center gap-2.5 rounded-md px-2.5 h-8 ${
                      selected ? "bg-accent" : "hover:bg-accent/60"
                    }`}
                    accessibilityLabel={t(item.label)}
                    onPress={() => section.set(item.id)}
                  >
                    <Icon name={item.icon} size={16} />
                    <Text
                      class={`flex-1 text-sm ${
                        selected
                          ? "font-medium text-foreground"
                          : "text-foreground/80"
                      }`}
                    >
                      {t(item.label)}
                    </Text>
                  </Button>
                </View>
              );
            })}
          </View>
        </Scroll>
      </View>
      {props.language === "zh" ? (
        <SettingsContentZh
          settings={props.settings}
          onChange={props.onChange}
          onRestoreDefaults={props.onRestoreDefaults}
          onClose={props.onClose}
          language={props.language}
          onLanguageChange={props.onLanguageChange}
          general={props.general}
          onGeneralChange={props.onGeneralChange}
          providers={props.providers}
          onProvidersChange={props.onProvidersChange}
          projects={props.projects}
          projectSettings={props.projectSettings}
          onProjectChange={props.onProjectChange}
          worktree={props.worktree}
          onWorktreeChange={props.onWorktreeChange}
          sourceControl={props.sourceControl}
          onSourceControlChange={props.onSourceControlChange}
          catalog={props.catalog}
          onRunProjectAction={props.onRunProjectAction}
          threadDefaults={props.threadDefaults}
          onThreadDefaultsChange={props.onThreadDefaultsChange}
          threads={props.threads}
          onUnarchiveThread={props.onUnarchiveThread}
          onDeleteThread={props.onDeleteThread}
          scheduledTasks={props.scheduledTasks}
          scheduledRuns={props.scheduledRuns}
          onUpsertTask={props.onUpsertTask}
          onSetTaskEnabled={props.onSetTaskEnabled}
          onDeleteScheduledTask={props.onDeleteScheduledTask}
          onRunTaskNow={props.onRunTaskNow}
          onOpenThread={props.onOpenThread}
          bots={props.bots}
          botMemoryTarget={props.botMemoryTarget}
          botEditTarget={props.botEditTarget}
          onCreateBot={props.onCreateBot}
          onUpdateBot={props.onUpdateBot}
          onDeleteBot={props.onDeleteBot}
          onSaveBotFiles={props.onSaveBotFiles}
          onOpenBotHomeChat={props.onOpenBotHomeChat}
          onConsolidateBot={props.onConsolidateBot}
          onOpenBotMemory={props.onOpenBotMemory}
          onConsumeBotTargets={props.onConsumeBotTargets}
          onRestoreAppearanceDefaults={props.onRestoreAppearanceDefaults}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          onUpsertDeviceHost={props.onUpsertDeviceHost}
          onDeleteDeviceHost={props.onDeleteDeviceHost}
          onProbeSshHost={props.onProbeSshHost}
          onProbeLocalSimulators={props.onProbeLocalSimulators}
          labsSettings={props.labsSettings}
          onLabsChange={props.onLabsChange}
          snapShotSettings={props.snapShotSettings}
          onSnapShotChange={props.onSnapShotChange}
          browserSettings={props.browserSettings}
          onBrowserSettingsChange={props.onBrowserSettingsChange}
          onDeleteArchivedThreads={props.onDeleteArchivedThreads}
          onOpenSection={props.onOpenSection}
          onLoginRequest={(inst) => loginFor.set(inst)}
          section={section}
        />
      ) : (
        <SettingsContentEn
          settings={props.settings}
          onChange={props.onChange}
          onRestoreDefaults={props.onRestoreDefaults}
          onClose={props.onClose}
          language={props.language}
          onLanguageChange={props.onLanguageChange}
          general={props.general}
          onGeneralChange={props.onGeneralChange}
          providers={props.providers}
          onProvidersChange={props.onProvidersChange}
          projects={props.projects}
          projectSettings={props.projectSettings}
          onProjectChange={props.onProjectChange}
          worktree={props.worktree}
          onWorktreeChange={props.onWorktreeChange}
          sourceControl={props.sourceControl}
          onSourceControlChange={props.onSourceControlChange}
          catalog={props.catalog}
          onRunProjectAction={props.onRunProjectAction}
          threadDefaults={props.threadDefaults}
          onThreadDefaultsChange={props.onThreadDefaultsChange}
          threads={props.threads}
          onUnarchiveThread={props.onUnarchiveThread}
          onDeleteThread={props.onDeleteThread}
          scheduledTasks={props.scheduledTasks}
          scheduledRuns={props.scheduledRuns}
          onUpsertTask={props.onUpsertTask}
          onSetTaskEnabled={props.onSetTaskEnabled}
          onDeleteScheduledTask={props.onDeleteScheduledTask}
          onRunTaskNow={props.onRunTaskNow}
          onOpenThread={props.onOpenThread}
          bots={props.bots}
          botMemoryTarget={props.botMemoryTarget}
          botEditTarget={props.botEditTarget}
          onCreateBot={props.onCreateBot}
          onUpdateBot={props.onUpdateBot}
          onDeleteBot={props.onDeleteBot}
          onSaveBotFiles={props.onSaveBotFiles}
          onOpenBotHomeChat={props.onOpenBotHomeChat}
          onConsolidateBot={props.onConsolidateBot}
          onOpenBotMemory={props.onOpenBotMemory}
          onConsumeBotTargets={props.onConsumeBotTargets}
          onRestoreAppearanceDefaults={props.onRestoreAppearanceDefaults}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          onUpsertDeviceHost={props.onUpsertDeviceHost}
          onDeleteDeviceHost={props.onDeleteDeviceHost}
          onProbeSshHost={props.onProbeSshHost}
          onProbeLocalSimulators={props.onProbeLocalSimulators}
          labsSettings={props.labsSettings}
          onLabsChange={props.onLabsChange}
          snapShotSettings={props.snapShotSettings}
          onSnapShotChange={props.onSnapShotChange}
          browserSettings={props.browserSettings}
          onBrowserSettingsChange={props.onBrowserSettingsChange}
          onDeleteArchivedThreads={props.onDeleteArchivedThreads}
          onOpenSection={props.onOpenSection}
          onLoginRequest={(inst) => loginFor.set(inst)}
          section={section}
        />
      )}
      {loginFor() ? (
        <View
          class="items-center justify-center bg-black/40"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 }}
        >
          <View class="w-[720px] h-[460px] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Sign in to %{name}", { name: loginFor()!.displayName })}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => loginFor.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <TerminalPane
              note=""
              toolbar={false}
              initialInput={loginCommandFor(loginFor()!)}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

type SettingsContentProps = {
  settings: AppearanceSettings;
  onChange: (patch: Partial<AppearanceSettings>) => void;
  onRestoreDefaults: () => void;
  onClose: () => void;
  language: string;
  onLanguageChange: (value: string) => void;
  general: GeneralSettings;
  onGeneralChange: (patch: Partial<GeneralSettings>) => void;
  providers: ProviderInstance[];
  onProvidersChange: (list: ProviderInstance[]) => void;
  projects: { id: string; name: string }[];
  projectSettings: ProjectSettingsMap;
  onProjectChange: (projectId: string, patch: Partial<ProjectDefaults>) => void;
  worktree: WorktreeSettings;
  onWorktreeChange: (patch: Partial<WorktreeSettings>) => void;
  sourceControl: SourceControlSettings;
  onSourceControlChange: (patch: Partial<SourceControlSettings>) => void;
  catalog: ModelCatalog | null;
  onRunProjectAction: (projectId: string, action: ProjectAction) => void;
  threadDefaults: ThreadDefaults;
  onThreadDefaultsChange: (patch: Partial<ThreadDefaults>) => void;
  threads: Thread[];
  onUnarchiveThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  scheduledTasks: ScheduledTask[];
  scheduledRuns: ScheduledTaskRun[];
  onUpsertTask: (task: ScheduledTask) => void;
  onSetTaskEnabled: (id: string, enabled: boolean) => void;
  onDeleteScheduledTask: (id: string) => void;
  onRunTaskNow: (id: string) => void;
  onOpenThread: (id: string) => void;
  bots: BotRecord[];
  botMemoryTarget: string | null;
  botEditTarget: string | null;
  onCreateBot: (input: { name: string; purpose: string; template: BotTemplateId; model: ModelSelection | null }) => BotRecord;
  onUpdateBot: (slug: string, patch: { title?: string; purpose?: string; model?: ModelSelection | null }) => void;
  onDeleteBot: (slug: string) => void;
  onSaveBotFiles: (slug: string, files: { soul: string; memory: string; memoryFiles: BotRecord["memoryFiles"] }) => void;
  onOpenBotHomeChat: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onConsumeBotTargets: () => void;
  onRestoreAppearanceDefaults: () => void;
  secretProviders: SecretProviderEntry[];
  onUpsertSecretProvider: (entry: SecretProviderEntry) => void;
  onDeleteSecretProvider: (id: string) => void;
  deviceHosts: DeviceHostsState;
  onUpsertDeviceHost: (host: DeviceHost) => void;
  onDeleteDeviceHost: (kind: DeviceHost["kind"], id: string) => void;
  onProbeSshHost: (host: SshDeviceHost) => Promise<SshProbeResult>;
  onProbeLocalSimulators: () => Promise<LocalSimulatorProbe>;
  labsSettings: LabsSettings;
  onLabsChange: (patch: Partial<LabsSettings>) => void;
  snapShotSettings: SnapShotSettings;
  onSnapShotChange: (patch: Partial<SnapShotSettings>) => void;
  browserSettings: BrowserSettings;
  onBrowserSettingsChange: (patch: Partial<BrowserSettings>) => void;
  onDeleteArchivedThreads: () => void;
  onOpenSection: (id: string) => void;
  onLoginRequest: (inst: ProviderInstance) => void;
  section: () => string;
};

// Extracted so a language switch can remount the content subtree
// (distinct component types below): NSH evaluates branch content
// once at mount, so t() updates alone leave stale strings behind.
const NOTIFICATION_MODE_KEYS: Record<NotificationMode, TranslationKey> = {
  off: "Off",
  notifications: "Notifications only",
  sound: "Sound only",
  "notifications-and-sound": "Notifications with sound",
};

/**
 * Add-provider wizard (original AddProviderInstanceDialog):
 * Provider -> Identity -> Config steps in a modal. Instance id is
 * derived from the label (deriveAvailableInstanceId, reserved
 * codex/claudeAgent ids) and validated before leaving Identity.
 * Deviations: no ACP registry search step (Custom covers a local
 * executable), no environment scope (single device), no sign-in
 * step inside the wizard (use Sign in on the detail pane),
 * accent colors are theme presets instead of a custom picker.
 */
function AddProviderDialog(props: {
  providers: ProviderInstance[];
  onProvidersChange: (list: ProviderInstance[]) => void;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const FEATURED: { kind: ProviderDriverKind; label: string }[] = [
    { kind: "opencode", label: "OpenCode" },
    { kind: "claudeAgent", label: "Claude" },
    { kind: "codex", label: "Codex" },
    { kind: "pi", label: "Pi" },
    { kind: "antigravity", label: "Antigravity" },
    { kind: "fx", label: "fx" },
    { kind: "kiro", label: "Kiro" },
  ];
  const step = signal(0);
  const driver = signal<ProviderDriverKind>("opencode");
  const label = signal("OpenCode");
  const idOverride = signal<string | null>(null);
  const accent = signal("");
  const exe = signal("");
  const agentId = signal("omp");
  const launchArgs = signal("");
  const envRows = signal<{ name: string; value: string }[]>([]);
  const attempted = signal(false);
  const showMore = signal(false);
  const saving = signal(false);
  const driverLabel = (k: ProviderDriverKind) =>
    k === "opencode"
      ? "OpenCode"
      : k === "claudeAgent"
        ? "Claude"
        : k === "codex"
          ? "Codex"
          : k === "pi"
            ? "Pi"
            : k === "antigravity"
              ? "Antigravity"
              : k === "fx"
                ? "fx"
                : k === "kiro"
                  ? "Kiro"
                  : k === "acpRegistry"
                    ? "ACP Registry"
                    : t("Custom");
  const existingIds = () =>
    new Set(["codex", "claudeAgent", ...props.providers.map((p) => p.id)]);
  const instanceId = () =>
    idOverride() ??
    deriveAvailableInstanceId(
      (candidate) =>
        candidate === driverLabel(driver())
          ? driver()
          : deriveInstanceId(driver(), candidate) || driver(),
      label(),
      existingIds(),
    );
  const idError = () => validateInstanceId(instanceId(), existingIds());
  const idErrorText = () => {
    const e = idError();
    return e === "required"
      ? t("Instance ID is required.")
      : e === "too-long"
        ? t("Instance ID must be 64 characters or fewer.")
        : e === "pattern"
          ? t("Instance ID must start with a letter and use only letters, digits, '-', or '_'.")
          : e === "exists"
            ? t("An instance named '%{id}' already exists.", { id: instanceId() })
            : null;
  };
  const navigateTo = (target: number) => {
    const r = resolveWizardNavigation(step(), target, 3, idError() !== null);
    if (r.kind === "blocked") attempted.set(true);
    step.set(r.step);
  };
  const selectDriver = (k: ProviderDriverKind) => {
    driver.set(k);
    label.set(driverLabel(k));
    idOverride.set(null);
    attempted.set(false);
  };
  const binaryDescription = () =>
    driver() === "opencode"
      ? t("Path to the OpenCode binary.")
      : driver() === "pi"
        ? t("Path to the Pi coding agent binary.")
        : driver() === "claudeAgent"
          ? t("Path to the Claude binary used by this instance.")
          : driver() === "codex"
            ? t("Path to the Codex binary.")
            : driver() === "antigravity"
              ? t("Path to the Antigravity (agy) binary.")
              : driver() === "fx"
                ? t("Path to the fx binary.")
                : driver() === "kiro"
                  ? t("Path to the Kiro CLI binary.")
                  : driver() === "acpRegistry"
                    ? t("Optional executable override for the ACP agent.")
                    : t("The executable this instance uses.");
  const create = () => {
    if (saving()) return;
    attempted.set(true);
    if (idError()) return;
    if (driver() === "custom" && !exe().trim()) return;
    if (driver() === "acpRegistry" && !agentId().trim()) return;
    saving.set(true);
    const inst: ProviderInstance = {
      id: instanceId(),
      driver: driver(),
      displayName: label().trim() || driverLabel(driver()),
      executable: exe().trim(),
      enabled: true,
      usageAccess: null,
      env: envRows().filter((e) => e.name.trim()),
      ...(accent() ? { accentColor: accent() } : {}),
      ...(launchArgs().trim() ? { launchArgs: launchArgs().trim() } : {}),
      ...(driver() === "acpRegistry" && agentId().trim()
        ? { agentId: agentId().trim() }
        : {}),
    };
    props.onProvidersChange([...props.providers, inst]);
    props.onCreated(inst.id);
    props.onClose();
  };
  const stepLabels = [t("Provider"), t("Identity"), t("Config")];
  const driverCard = (kind: ProviderDriverKind, name: string) => (
    <Button
      class={`w-[48%] flex-row items-center gap-3 rounded-lg border px-3 py-3 ${driver() === kind ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-accent"}`}
      accessibilityLabel={name}
      onPress={() => selectDriver(kind)}
    >
      {brandIconName(kind) ? (
        <Icon name={brandIconName(kind)!} size={20} />
      ) : (
        <Text class="text-sm font-bold text-muted-foreground">
          {name.slice(0, 1)}
        </Text>
      )}
      <Text class="flex-1 text-sm font-medium text-foreground">{name}</Text>
      <View
        class={`size-5 rounded-full items-center justify-center ${driver() === kind ? "bg-primary" : "border border-border"}`}
      >
        {driver() === kind ? <Icon name="check" size={12} color="#ffffff" /> : null}
      </View>
    </Button>
  );
  return (
    <View class="w-[640px] max-w-[94%] h-[540px] max-h-[88%] bg-background border border-border rounded-lg shadow-xl flex-col overflow-hidden">
      <View class="px-5 pt-4 pb-3 border-b border-border/60 gap-1">
        <Text class="text-base font-semibold text-foreground">{t("Add provider")}</Text>
        <Text class="text-xs text-muted-foreground">
          {t("Add an account or configure a provider on %{environment}.", {
            environment: t("this device"),
          })}
        </Text>
        <View class="flex-row items-center gap-4 pt-2">
          {stepLabels.map((s, i) => (
            <Button
              class="rounded-md px-1 py-0.5"
              accessibilityLabel={s}
              onPress={() => navigateTo(i)}
            >
              <Text
                class={`text-xs ${step() === i ? "font-medium text-foreground" : "text-muted-foreground"}`}
              >
                {s}
              </Text>
            </Button>
          ))}
        </View>
      </View>
      <Scroll class="flex-1">
        <View class="px-5 py-4 gap-4">
          {step() === 0 ? (
            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{t("Provider")}</Text>
              <View class="flex-row flex-wrap gap-2">
                {FEATURED.map((o) => driverCard(o.kind, o.label))}
              </View>
              <Button
                class="flex-row items-center gap-1 self-start rounded-md px-1 py-0.5 hover:bg-accent"
                accessibilityLabel={showMore() ? t("Show less") : t("Show more")}
                onPress={() => showMore.set(!showMore())}
              >
                <Text class="text-xs text-muted-foreground">
                  {showMore() ? t("Show less") : t("Show more")}
                </Text>
                <Icon name="chevron-down" size={13} color="#8e8e93" />
              </Button>
              {showMore() ? (
                <View class="flex-row flex-wrap gap-2">
                  {driverCard("acpRegistry", "ACP Registry")}
                  {driverCard("custom", t("Custom"))}
                </View>
              ) : null}
            </View>
          ) : null}
          {step() === 1 ? (
            <View class="border border-border rounded-lg px-4">
              <SettingRow first label={t("Label")} description={t("Shown in the provider list.")}>
                <Input
                  value={label()}
                  onChange={(e) => label.set(e.value)}
                  onSubmit={() => navigateTo(2)}
                  placeholder={t("e.g. Work")}
                  accessibilityLabel={t("Label")}
                  class="w-full text-sm"
                />
              </SettingRow>
              <SettingRow label={t("Instance ID")} description={t("Letters, digits, '-', or '_'.")}>
                <Input
                  value={instanceId()}
                  onChange={(e) => idOverride.set(e.value)}
                  onSubmit={() => navigateTo(2)}
                  accessibilityLabel={t("Instance ID")}
                  class="w-full text-sm"
                />
              </SettingRow>
              {attempted() && idErrorText() ? (
                <Text class="text-xs pb-2" style={{ color: "#dc2626" }}>
                  {idErrorText()}
                </Text>
              ) : null}
              <SettingRow label={t("Accent color")} description={t("Optional marker shown in the picker.")}>
                <View class="flex-row items-center gap-1.5">
                  <Button
                    class={`size-7 rounded-full border border-border items-center justify-center ${accent() === "" ? "bg-accent" : ""}`}
                    accessibilityLabel={t("None")}
                    onPress={() => accent.set("")}
                  >
                    <Icon name="x" size={12} color="#8e8e93" />
                  </Button>
                  {ACCENTS.map((a) => (
                    <Button
                      class={`size-7 rounded-full ${accent() === a.light ? "ring-2 ring-foreground/60" : ""}`}
                      style={{ backgroundColor: a.light }}
                      accessibilityLabel={a.label}
                      onPress={() => accent.set(a.light)}
                    >
                      {accent() === a.light ? (
                        <Icon name="check" size={12} color="#ffffff" />
                      ) : null}
                    </Button>
                  ))}
                </View>
              </SettingRow>
            </View>
          ) : null}
          {step() === 2 ? (
            <View class="gap-3">
              <View class="border border-border rounded-lg px-4">
                <SettingRow first label={t("Binary path")} description={binaryDescription()}>
                  <Input
                    value={exe()}
                    onChange={(e) => exe.set(e.value)}
                    placeholder={KIND_BIN_NAMES[driver()] ?? ""}
                    accessibilityLabel={t("Binary path")}
                    class="w-full text-sm"
                  />
                </SettingRow>
                {driver() === "custom" && attempted() && !exe().trim() ? (
                  <Text class="text-xs pb-2" style={{ color: "#dc2626" }}>
                    {t("Executable is required.")}
                  </Text>
                ) : null}
                {driver() === "acpRegistry" ? (
                  <SettingRow label={t("Agent ID")} description={t("ACP Registry agent identifier, e.g. omp.")}>
                    <Input
                      value={agentId()}
                      onChange={(e) => agentId.set(e.value)}
                      placeholder="omp"
                      accessibilityLabel={t("Agent ID")}
                      class="w-full text-sm"
                    />
                  </SettingRow>
                ) : null}
                {driver() === "acpRegistry" && attempted() && !agentId().trim() ? (
                  <Text class="text-xs pb-2" style={{ color: "#dc2626" }}>
                    {t("Agent ID is required.")}
                  </Text>
                ) : null}
                {driver() !== "opencode" ? (
                  <SettingRow label={t("Launch arguments")} description={t("Additional CLI arguments passed on session start.")}>
                    <Input
                      value={launchArgs()}
                      onChange={(e) => launchArgs.set(e.value)}
                      accessibilityLabel={t("Launch arguments")}
                      class="w-full text-sm"
                    />
                  </SettingRow>
                ) : null}
              </View>
              <View class="border border-border rounded-lg px-4 py-3 gap-2">
                <Text class="text-sm font-medium text-foreground">
                  {t("Environment variables")}
                </Text>
                {envRows().map((ev, idx) => (
                  <View class="flex-row items-center gap-2">
                    <Input
                      value={ev.name}
                      onChange={(e) =>
                        envRows.set(envRows().map((x, xi) => (xi === idx ? { ...x, name: e.value } : x)))
                      }
                      placeholder="NAME"
                      accessibilityLabel={t("Environment variables")}
                      class="w-[140px] text-sm"
                    />
                    <Input
                      value={ev.value}
                      onChange={(e) =>
                        envRows.set(envRows().map((x, xi) => (xi === idx ? { ...x, value: e.value } : x)))
                      }
                      accessibilityLabel={t("Environment variables")}
                      class="flex-1 text-sm"
                    />
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Delete provider")}
                      onPress={() => envRows.set(envRows().filter((_, xi) => xi !== idx))}
                    >
                      <Icon name="x" size={14} />
                    </Button>
                  </View>
                ))}
                <Button
                  class="flex-row items-center gap-1.5 self-start rounded-md px-2 py-1 hover:bg-accent"
                  accessibilityLabel={t("Add variable")}
                  onPress={() => envRows.set([...envRows(), { name: "", value: "" }])}
                >
                  <Icon name="plus" size={13} />
                  <Text class="text-xs text-foreground">{t("Add variable")}</Text>
                </Button>
              </View>
            </View>
          ) : null}
        </View>
      </Scroll>
      <View class="flex-row items-center gap-2 px-5 py-3 border-t border-border">
        <Button
          class={`h-8 items-center justify-center rounded-md px-3 ${step() === 0 ? "hover:bg-accent" : "border border-border hover:bg-accent"}`}
          accessibilityLabel={step() === 0 ? t("Cancel") : t("Back")}
          onPress={() => {
            if (step() === 0) props.onClose();
            else step.set(step() - 1);
          }}
        >
          <Text class="text-sm text-muted-foreground">
            {step() === 0 ? t("Cancel") : t("Back")}
          </Text>
        </Button>
        <View class="flex-1" />
        {step() < 2 ? (
          <Button
            class="h-8 items-center justify-center rounded-md bg-primary px-4"
            accessibilityLabel={t("Next")}
            onPress={() => navigateTo(step() + 1)}
          >
            <Text class="text-sm text-primary-foreground">{t("Next")}</Text>
          </Button>
        ) : (
          <Button
            class="h-8 items-center justify-center rounded-md bg-primary px-4"
            accessibilityLabel={saving() ? t("Adding...") : t("Add instance")}
            onPress={create}
          >
            <Text class="text-sm text-primary-foreground">
              {saving() ? t("Adding...") : t("Add instance")}
            </Text>
          </Button>
        )}
      </View>
    </View>
  );
}

function SettingsContent(props: SettingsContentProps) {
  const set = props.onChange;
  const permMsg = signal<string | null>(null);
  const followDesc = () =>
    props.general.sendShortcut === "mod-enter-multiline"
      ? t(
          "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Enter for single-line prompts or %{modifier} + Shift + Enter for multiline prompts to do the opposite for one message.",
          { modifier: "⌘" },
        )
      : props.general.sendShortcut === "mod-enter"
        ? t(
            "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Shift + Enter to do the opposite for one message.",
            { modifier: "⌘" },
          )
        : t(
            "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Enter to do the opposite for one message.",
            { modifier: "⌘" },
          );
  const createBotOpen = signal(false);
  const createBotName = signal("");
  const createBotPurpose = signal("");
  const createBotTemplate = signal<BotTemplateId>("general");
  const createBotModel = signal<ModelSelection | null>(null);
  const editBotSlug = signal<string | null>(null);
  const editBotName = signal("");
  const editBotPurpose = signal("");
  const editBotModel = signal<ModelSelection | null>(null);
  const memorySlug = signal<string | null>(null);
  const soulDraft = signal("");
  const memoryDraft = signal("");
  const archiveDrafts = signal<Record<string, string>>({});
  const selectedArchive = signal<string | null>(null);
  const newArchiveName = signal("");
  const memoryError = signal("");
  const memoryDirty = signal(false);
  const memorySyncedFor = signal("");
  const syncMemoryDrafts = (bot: BotRecord) => {
    soulDraft.set(bot.soul);
    memoryDraft.set(bot.memory);
    const map: Record<string, string> = {};
    for (const f of bot.memoryFiles) map[f.relativePath] = f.content;
    archiveDrafts.set(map);
    selectedArchive.set(bot.memoryFiles[0]?.relativePath ?? null);
    newArchiveName.set("");
    memoryError.set("");
    memorySyncedFor.set(bot.slug + "@" + String(bot.updatedAt));
    memoryDirty.set(false);
  };
  effect(() => {
    const target = props.botMemoryTarget;
    if (target) {
      const bot = props.bots.find((b) => b.slug === target);
      if (bot) {
        memorySlug.set(target);
        syncMemoryDrafts(bot);
      }
      props.onConsumeBotTargets();
    }
    const editTarget = props.botEditTarget;
    if (editTarget) {
      const bot = props.bots.find((b) => b.slug === editTarget);
      if (bot) {
        editBotSlug.set(editTarget);
        editBotName.set(bot.title);
        editBotPurpose.set(bot.purpose);
        editBotModel.set(bot.model);
      }
      props.onConsumeBotTargets();
    }
  });
  effect(() => {
    const slug = memorySlug();
    if (!slug || memoryDirty()) return;
    const bot = props.bots.find((b) => b.slug === slug);
    if (bot && memorySyncedFor() !== bot.slug + "@" + String(bot.updatedAt)) {
      syncMemoryDrafts(bot);
    }
  });
  const secretPanelOpen = signal(false);
  const secretEditId = signal<string | null>(null);
  const secretNameDraft = signal("");
  const secretAccountDraft = signal("");
  const secretError = signal("");
  const revealedSecretId = signal<string | null>(null);
  const deviceEdit = signal<{ kind: DeviceHost["kind"]; id: string | null } | null>(null);
  const devLabel = signal("");
  const devTarget = signal("");
  const devIdentityFile = signal("");
  const devPort = signal("");
  const devAppId = signal("");
  const devAccessToken = signal("");
  const devMaxSession = signal("30");
  const devIdle = signal("10");
  const devMaxConcurrent = signal("2");
  const devGatewayUrl = signal("");
  const devAgentToken = signal("");
  const devMaxLeases = signal("2");
  const devMaxLeaseMinutes = signal("60");
  const deviceError = signal("");
  const sshProbeById = signal<Record<string, { testing: boolean; ok: boolean | null; detail: string }>>({});
  const localSimProbe = signal<LocalSimulatorProbe | null>(null);
  const localSimLoaded = signal(false);
  effect(() => {
    if (section() === "devices" && !localSimLoaded()) {
      localSimLoaded.set(true);
      void props.onProbeLocalSimulators().then((r) => localSimProbe.set(r)).catch(() => localSimProbe.set(null));
    }
  });
  const kbQuery = signal("");
  // Read-only subset: only shortcuts actually wired in NSH (ThreadView
  // keymap bindings). Keystroke labels follow the Chat send-shortcut
  // mode, mirroring the original's resolveShortcutForComposerModifier.
  const kbRows = () => {
    const q = kbQuery().trim().toLowerCase();
    const mode = props.general.sendShortcut;
    const rows = [
      {
        label: t("Send message"),
        keys:
          mode === "mod-enter"
            ? keymap.label("mod+enter")
            : mode === "mod-enter-multiline"
              ? `${keymap.label("enter")} / ${keymap.label("mod+enter")}`
              : keymap.label("enter"),
      },
      {
        label: t("Composer: Opposite Queue or Steer Action"),
        keys:
          mode === "mod-enter"
            ? keymap.label("mod+shift+enter")
            : mode === "mod-enter-multiline"
              ? `${keymap.label("mod+enter")} / ${keymap.label("mod+shift+enter")}`
              : keymap.label("mod+enter"),
      },
    ];
    return rows.filter(
      (r) =>
        !q ||
        r.label.toLowerCase().includes(q) ||
        r.keys.toLowerCase().includes(q),
    );
  };
  const speechAvail = signal<boolean | null>(null);
  effect(() => {
    if (section() === "voice" && speechAvail() === null) {
      void Speech.available()
        .then((v) => speechAvail.set(v))
        .catch(() => speechAvail.set(false));
    }
  });
  const voiceHint = () =>
    props.general.voiceShortcutMode === "hold"
      ? t("Record while held.")
      : props.general.voiceShortcutMode === "toggle"
        ? t("Tap to start, tap to stop.")
        : t("Tap to toggle, hold to talk.");
  // Providers page: instance selection, CLI probes, add form.
  const selectedProvider = signal("opencode");
  const addingProvider = signal(false);
  const deleteArmed = signal(false);
  const exeDraft = signal("");
  const probes = signal<Record<string, ProviderProbe>>({});
  const probeKey = (i: ProviderInstance) => `${i.id}|${i.executable}`;
  const runProbes = () => {
    for (const inst of props.providers) {
      const k = probeKey(inst);
      if (probes()[k]) continue;
      void probeProviderBinary(
        inst.driver,
        inst.driver === "acpRegistry"
          ? inst.executable || inst.agentId || ""
          : inst.executable,
        inst.env,
      )
        .then((pr) => probes.set({ ...probes(), [k]: pr }))
        .catch(() =>
          probes.set({
            ...probes(),
            [k]: { path: null, version: null, authenticated: null, authDetail: null },
          }),
        );
    }
  };
  effect(() => {
    if (section() === "providers") runProbes();
  });
  effect(() => {
    deleteArmed.set(false);
    const inst = props.providers.find((i) => i.id === selectedProvider());
    exeDraft.set(inst?.executable ?? "");
  });
  const selectedInstance = () =>
    props.providers.find((i) => i.id === selectedProvider()) ?? props.providers[0];
  const updateInstance = (id: string, patch: Partial<ProviderInstance>) =>
    props.onProvidersChange(
      props.providers.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    );
  const probeOf = (inst: ProviderInstance) => probes()[probeKey(inst)];
  const providerStatus = (inst: ProviderInstance): string => {
    if (!inst.enabled) return t("Disabled");
    const pr = probeOf(inst);
    if (!pr) return "";
    if (!pr.path) return t("Not installed");
    if (pr.authenticated === true)
      return pr.authDetail
        ? `${t("Authenticated")} · ${pr.authDetail}`
        : t("Authenticated");
    if (pr.authenticated === false) return t("Not signed in");
    return t("Enabled");
  };
  const section = props.section;
  const activeLabel = () =>
    t(SECTIONS.find((s) => s.id === section())?.label ?? "Appearance");
const storageInfo = signal<{ key: string; bytes: number }[]>([]);
const diagProbes = signal<Record<string, ProviderProbe>>({});
const diagLoaded = signal(false);
const formatBytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1024 * 1024
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;
const loadDiagnostics = async () => {
  diagLoaded.set(true);
  const keys = [
    STORAGE_KEY,
    MODEL_PREFS_KEY,
    GENERAL_STORAGE_KEY,
    PROVIDER_INSTANCES_KEY,
    CATALOG_STORAGE_KEY,
    PROJECT_SETTINGS_KEY,
    WORKTREE_SETTINGS_KEY,
    SOURCE_CONTROL_SETTINGS_KEY,
    THREAD_DEFAULTS_KEY,
    SCHEDULED_TASKS_KEY,
    LABS_SETTINGS_KEY,
    SNAP_SHOT_SETTINGS_KEY,
    BROWSER_SETTINGS_KEY,
    BROWSER_TABS_KEY,
    BROWSER_HISTORY_KEY,
  ];
  const rows: { key: string; bytes: number }[] = [];
  for (const k of keys) {
    try {
      const v = await Storage.getItem(k);
      if (v) rows.push({ key: k, bytes: v.length });
    } catch {}
  }
  storageInfo.set(rows);
  const seen = new Set<string>();
  for (const inst of props.providers) {
    if (!inst.enabled || seen.has(inst.driver)) continue;
    seen.add(inst.driver);
    const driver = inst.driver;
    const executable =
      driver === "acpRegistry" ? inst.executable || inst.agentId || "" : inst.executable;
    void probeProviderBinary(driver, executable, inst.env)
      .then((pr) => diagProbes.set({ ...diagProbes(), [driver]: pr }))
      .catch(() =>
        diagProbes.set({
          ...diagProbes(),
          [driver]: { path: null, version: null, authenticated: null, authDetail: null },
        }),
      );
  }
};
effect(() => {
  const sec = section();
  if ((sec === "diagnostics" || sec === "maintenance" || sec === "connections") && !diagLoaded()) {
    void loadDiagnostics();
  }
});
const storageRows = () => (
  <View class="border border-border rounded-lg px-4">
    {storageInfo().map((row, idx) => (
      <View
        class={`flex-row items-center gap-2 py-2 ${idx === 0 ? "" : "border-t border-border/60"}`}
      >
        <Text class="flex-1 text-xs text-muted-foreground">{row.key}</Text>
        <Text class="text-xs tabular-nums text-foreground">{formatBytes(row.bytes)}</Text>
      </View>
    ))}
    <View class="flex-row items-center gap-2 py-2 border-t border-border/60">
      <Text class="flex-1 text-xs font-medium text-foreground">{t("Total")}</Text>
      <Text class="text-xs tabular-nums font-medium text-foreground">
        {formatBytes(storageInfo().reduce((a, r) => a + r.bytes, 0))}
      </Text>
    </View>
  </View>
);
const renderAbout = () => (
  <View class="gap-6">
    <View class="gap-3">
      <Text class="text-base font-semibold text-foreground">{t("App")}</Text>
      <View class="border border-border rounded-lg px-4">
        <SettingRow
          first
          label={t("Version")}
          description={`${appInfo().name ?? "t1code-nsh"} ${appInfo().version ?? ""}`}
        />
        <SettingRow label={t("Platform")} description={platform} />
      </View>
    </View>
    <View class="gap-3">
      <Text class="text-base font-semibold text-foreground">{t("Legal")}</Text>
      <View class="border border-border rounded-lg px-4">
        <SettingRow
          first
          label={t("Open source licenses")}
          description={t("Notices for dependencies, assets, and optional tools used by T3 Code.")}
        />
        <View class="border-t border-border/60 py-2 gap-1">
          <Text class="text-xs text-muted-foreground">
            Native Shell (nsh) · nsh-extra · nsh-core · nsh-base · t1code-nsh-native
          </Text>
          <Text class="text-xs text-muted-foreground">
            {t("Dependency notices are listed by name; full texts ship with each package.")}
          </Text>
        </View>
      </View>
    </View>
  </View>
);
const renderLabs = () => {
  const labs = props.labsSettings;
  const setLabs = (patch: Partial<LabsSettings>) => props.onLabsChange(patch);
  const feedbackDesc =
    labs.agentFeedbackMode === "on-request"
      ? t(
          "When you ask, agents show you a short report about T3 Code and send it to the T3 team if you approve.",
        )
      : labs.agentFeedbackMode === "auto"
        ? t(
            "Agents also report T3 Code problems they hit on their own, such as a T3 tool that failed.",
          )
        : t("Agents send no feedback to the T3 team.");
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Beta")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Thread groups")}
            description={t(
              "Keep this machine's related threads together in the sidebar, with threads from other projects and machines. Its agents can read and change groups. Turn it on for each machine. While off, its threads keep their groups but nothing shows them.",
            )}
          >
            <SettingsSwitch
              checked={labs.threadGroupsEnabled}
              label={t("Thread groups")}
              onChange={(v) => setLabs({ threadGroupsEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Fast worktree checkout")}
            description={t(
              "On a Mac, clone new worktrees from a checkout cached in the T3 home folder instead of writing every file. Uses Git's normal checkout when it can't. Turning it off deletes the cache.",
            )}
          >
            <SettingsSwitch
              checked={labs.fastWorktreeCheckout}
              label={t("Fast worktree checkout")}
              onChange={(v) => setLabs({ fastWorktreeCheckout: v })}
            />
          </SettingRow>
          <SettingRow label={t("Agent feedback")} description={feedbackDesc}>
            <MiniSelect
              value={labs.agentFeedbackMode}
              options={[
                { value: "off", label: t("Off") },
                { value: "on-request", label: t("When I ask") },
                { value: "auto", label: t("Automatic") },
              ]}
              accessibilityLabel={t("Agent feedback")}
              onChange={(v) =>
                setLabs({
                  agentFeedbackMode:
                    v === "on-request" || v === "auto" ? v : "off",
                })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Suggest next prompt")}
            description={t(
              "Show a predicted next message in the empty composer after a Claude or Codex turn. Tab uses it. Each is an extra cached request on your plan. Needs Codex 0.165+. Claude threads update on restart.",
            )}
          >
            <SettingsSwitch
              checked={labs.promptSuggestionsEnabled}
              label={t("Suggest next prompt")}
              onChange={(v) => setLabs({ promptSuggestionsEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("MCP gateway")}
            description={t(
              "Agents reach HTTP MCP servers through T3 Code, which signs them in and keeps the sign-in out of the agent's config. Servers signed in elsewhere sign in again here. Open threads switch over when their agent restarts.",
            )}
          >
            <SettingsSwitch
              checked={labs.mcpGatewayEnabled}
              label={t("MCP gateway")}
              onChange={(v) => setLabs({ mcpGatewayEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Skipped runs kept")}
            description={t(
              "How many skipped runs each workflow keeps in its history. Older skipped runs are deleted; runs that did something are always kept.",
            )}
          >
            <RetentionInput
              label={t("Skipped runs kept")}
              value={labs.workflowSkippedRunsKept}
              min={0}
              onChange={(n) => setLabs({ workflowSkippedRunsKept: n ?? 500 })}
            />
          </SettingRow>
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t("Labs rows without an NSH surface are stored only.")}
      </Text>
    </View>
  );
};
const renderDiagnostics = () => {
  const copied = signal(false);
  const providerRows = props.providers.filter((i) => i.enabled);
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Providers")}
          </Text>
          <Button
            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Refresh")}
            onPress={() => {
              diagLoaded.set(false);
              void loadDiagnostics();
            }}
          >
            <Text class="text-sm text-foreground">{t("Refresh")}</Text>
          </Button>
          <Button
            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Copy diagnostics")}
            onPress={() => {
              void Clipboard.writeText(
                JSON.stringify(
                  {
                    app: appInfo().name ?? "t1code-nsh",
                    version: appInfo().version ?? "",
                    platform,
                    providers: diagProbes(),
                    storage: storageInfo(),
                  },
                  null,
                  2,
                ),
              )
                .then(() => {
                  copied.set(true);
                  setTimeout(() => copied.set(false), 2000);
                })
                .catch(() => {});
            }}
          >
            <Text class="text-sm text-foreground">
              {copied() ? t("Copied") : t("Copy diagnostics")}
            </Text>
          </Button>
        </View>
        <View class="border border-border rounded-lg px-4">
          {providerRows.map((inst, idx) => {
            const pr = diagProbes()[inst.driver];
            const status = !pr
              ? ""
              : !pr.path
                ? t("Not installed")
                : pr.authenticated
                  ? t("Authenticated")
                  : pr.authenticated === false
                    ? t("Not signed in")
                    : t("Enabled");
            return (
              <SettingRow
                first={idx === 0}
                label={inst.displayName}
                description={
                  [pr?.version ? `v${pr.version}` : "", status].filter(Boolean).join(" · ") ||
                  t("Checking…")
                }
              />
            );
          })}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Storage")}</Text>
        {storageRows()}
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("App")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Version")}
            description={`${appInfo().name ?? "t1code-nsh"} ${appInfo().version ?? ""}`}
          />
          <SettingRow label={t("Platform")} description={platform} />
        </View>
      </View>
    </View>
  );
};
const renderMaintenance = () => {
  const archivedCount = props.threads.filter((x) => x.archived).length;
  const note = signal("");
  const flash = (text: string) => {
    note.set(text);
    setTimeout(() => note.set(""), 3000);
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Updates")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Check provider versions")}
            description={t(
              "Check installed provider CLIs for newer available versions and fetch model catalog updates. When off, new models may not appear.",
            )}
          >
            <SettingsSwitch
              checked={props.threadDefaults.checkProviderUpdates}
              label={t("Check provider versions")}
              onChange={(v) => props.onThreadDefaultsChange({ checkProviderUpdates: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Continue threads after restarts")}
            description={t(
              "Automatically resume interrupted threads after an update, crash, or machine restart on the selected environments.",
            )}
          >
            <SettingsSwitch
              checked={props.threadDefaults.continueAfterRestarts}
              label={t("Continue threads after restarts")}
              onChange={(v) => props.onThreadDefaultsChange({ continueAfterRestarts: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">
          {t("Background activity")}
        </Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Keep awake while agents work")}
            description={t(
              "Stop the computer from going to sleep while agents are working, and let it sleep once they finish. Closing a laptop lid still puts it to sleep.",
            )}
          >
            <SettingsSwitch
              checked={props.threadDefaults.keepAwake}
              label={t("Keep awake while agents work")}
              onChange={(v) => props.onThreadDefaultsChange({ keepAwake: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Storage cleanup")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Delete archived threads")}
            description={t("Permanently delete all archived threads.")}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Delete archived threads")}
              onPress={() => {
                void AlertDialog.show({
                  title: t("Delete archived threads"),
                  description: t("Permanently delete all archived threads."),
                  actions: [
                    { id: "cancel", label: t("Cancel"), role: "cancel" },
                    { id: "delete", label: t("Delete"), role: "destructive" },
                  ],
                })
                  .then((r) => {
                    if (r.action === "delete") {
                      props.onDeleteArchivedThreads();
                      flash(t("Archived threads deleted."));
                    }
                  })
                  .catch(() => {});
              }}
            >
              <Text class="text-sm text-foreground">{`${t("Delete")} (${archivedCount})`}</Text>
            </Button>
          </SettingRow>
          <SettingRow
            label={t("Clear browser history")}
            description={t("Forget recently used browser URLs.")}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Clear browser history")}
              onPress={() => {
                void Storage.setItem(BROWSER_HISTORY_KEY, "[]")
                  .then(() => flash(t("Browser history cleared.")))
                  .catch(() => {});
              }}
            >
              <Text class="text-sm text-foreground">{t("Clear")}</Text>
            </Button>
          </SettingRow>
          <SettingRow
            label={t("Reset browser tabs")}
            description={t("Close all browser tabs and start with a blank one.")}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Reset browser tabs")}
              onPress={() => {
                void Storage.setItem(
                  BROWSER_TABS_KEY,
                  JSON.stringify({
                    tabs: [{ id: "t1", url: "", title: "" }],
                    activeId: "t1",
                  }),
                )
                  .then(() => flash(t("Browser tabs reset.")))
                  .catch(() => {});
              }}
            >
              <Text class="text-sm text-foreground">{t("Clear")}</Text>
            </Button>
          </SettingRow>
          <SettingRow
            label={t("Export threads JSON")}
            description={t("Copy all threads (including archived) as JSON to the clipboard.")}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Export threads JSON")}
              onPress={() => {
                void Clipboard.writeText(JSON.stringify(props.threads, null, 2))
                  .then(() => flash(t("Threads JSON copied to clipboard.")))
                  .catch(() => {});
              }}
            >
              <Text class="text-sm text-foreground">{t("Copy")}</Text>
            </Button>
          </SettingRow>
        </View>
        {note() ? (
          <Text class="text-xs text-muted-foreground">{note()}</Text>
        ) : null}
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Diagnostics")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Diagnostics")}
            description={t(
              "Inspect provider status, storage use, and app information on this device.",
            )}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("View diagnostics")}
              onPress={() => props.onOpenSection("diagnostics")}
            >
              <Text class="text-sm text-foreground">{t("View diagnostics")}</Text>
            </Button>
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Storage")}</Text>
        {storageRows()}
      </View>
    </View>
  );
};
const renderSnapShot = () => {
  const snap = props.snapShotSettings;
  const setSnap = (patch: Partial<SnapShotSettings>) => props.onSnapShotChange(patch);
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("SnapShots")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Enable snapshots")}
            description={t("Capture snapshots with the shortcut below.")}
          >
            <SettingsSwitch
              checked={snap.enabled}
              label={t("Enable snapshots")}
              onChange={(v) => setSnap({ enabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Include app text in snapshots")}
            description={t("Include app text in captured snapshots.")}
          >
            <SettingsSwitch
              checked={snap.includeAccessibility}
              label={t("Include app text in snapshots")}
              onChange={(v) => setSnap({ includeAccessibility: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Snapshot shortcut")}
            description={t("Modifier pair that captures a snapshot.")}
          >
            <View class="gap-2">
              <MiniSelect
                value={snap.shortcutKind}
                options={[
                  { value: "both-shift-keys", label: t("Both Shift keys") },
                  { value: "modifier-pair", label: t("Modifier pair") },
                ]}
                accessibilityLabel={t("Snapshot shortcut")}
                onChange={(v) =>
                  setSnap({
                    shortcutKind: v === "modifier-pair" ? "modifier-pair" : "both-shift-keys",
                  })
                }
              />
              {snap.shortcutKind === "modifier-pair" ? (
                <MiniSelect
                  value={snap.shortcutModifier}
                  options={["shift", "meta", "control", "alt"].map((m) => ({
                    value: m,
                    label: m.charAt(0).toUpperCase() + m.slice(1),
                  }))}
                  accessibilityLabel={t("Snapshot shortcut")}
                  onChange={(v) => setSnap({ shortcutModifier: v })}
                />
              ) : null}
            </View>
          </SettingRow>
          <SettingRow
            label={t("Play sound")}
            description={t("Play a sound when a snapshot is captured.")}
          >
            <SettingsSwitch
              checked={snap.playSound}
              label={t("Play sound")}
              onChange={(v) => setSnap({ playSound: v })}
            />
          </SettingRow>
          {snap.playSound ? (
            <SettingRow
              label={t("Snapshot sound")}
              description={t("Sound played when a snapshot is captured.")}
            >
              <MiniSelect
                value={snap.sound}
                options={[
                  { value: "soft-pop", label: t("Soft pop") },
                  { value: "camera-shutter", label: t("Camera shutter") },
                ]}
                accessibilityLabel={t("Snapshot sound")}
                onChange={(v) =>
                  setSnap({ sound: v === "camera-shutter" ? "camera-shutter" : "soft-pop" })
                }
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("Flash captured window")}
            description={t("Flash the captured window when a snapshot is taken.")}
          >
            <SettingsSwitch
              checked={snap.flash}
              label={t("Flash captured window")}
              onChange={(v) => setSnap({ flash: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Animate snapshots")}
            description={t("Animate snapshot capture.")}
          >
            <SettingsSwitch
              checked={snap.animations}
              label={t("Animate snapshots")}
              onChange={(v) => setSnap({ animations: v })}
            />
          </SettingRow>
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t("Snapshot capture itself is not available in NSH yet; these settings are stored only.")}
      </Text>
    </View>
  );
};
const renderBrowserSettings = () => {
  const bs = props.browserSettings;
  const setBs = (patch: Partial<BrowserSettings>) => props.onBrowserSettingsChange(patch);
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Browser")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Homepage")}
            description={t("Opened in new browser tabs.")}
          >
            <DraftInput
              value={bs.homepage}
              onChange={(v) => setBs({ homepage: v })}
              placeholder="https://example.com"
              accessibilityLabel={t("Homepage")}
            />
          </SettingRow>
          <SettingRow
            label={t("Restore previous tabs")}
            description={t("Restore previous tabs when the browser panel opens.")}
          >
            <SettingsSwitch
              checked={bs.restoreTabs}
              label={t("Restore previous tabs")}
              onChange={(v) => setBs({ restoreTabs: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Search engine")}
            description={t("Used when the address bar text is not a URL.")}
          >
            <MiniSelect
              value={bs.searchEngine}
              options={[
                { value: "duckduckgo", label: "DuckDuckGo" },
                { value: "google", label: "Google" },
                { value: "bing", label: "Bing" },
                { value: "custom", label: t("Custom") },
              ]}
              accessibilityLabel={t("Search engine")}
              onChange={(v) =>
                setBs({
                  searchEngine:
                    v === "google" || v === "bing" || v === "custom" ? v : "duckduckgo",
                })
              }
            />
          </SettingRow>
          {bs.searchEngine === "custom" ? (
            <SettingRow
              label={t("Custom search URL")}
              description={t("Use %s where the query goes.")}
            >
              <DraftInput
                value={bs.customSearchUrl}
                onChange={(v) => setBs({ customSearchUrl: v })}
                placeholder="https://example.com/?q=%s"
                accessibilityLabel={t("Custom search URL")}
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("Default zoom factor")}
            description={t("Default zoom for new browser tabs.")}
          >
            <DraftInput
              value={String(bs.defaultZoomFactor)}
              onChange={(v) => {
                const n = Number(v);
                if (Number.isFinite(n) && n > 0) setBs({ defaultZoomFactor: n });
              }}
              accessibilityLabel={t("Default zoom factor")}
            />
          </SettingRow>
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t("Default zoom factor is stored for now — NSH WebView has no zoom API.")}
      </Text>
    </View>
  );
};
const taskFormOpen = signal(false);
const editingTaskId = signal<string | null>(null);
const fTitle = signal("");
const fPrompt = signal("");
const fKind = signal<"interval" | "fixed_time" | "once">("interval");
const fIntervalMin = signal("60");
const fTime = signal("09:00");
const fWeekdays = signal<number[]>([]);
const fOnce = signal("");
const fProject = signal("");
const fThreadMode = signal<"new_thread" | "continue" | "fresh_session">("new_thread");
const fThreadId = signal("");
const fEnvMode = signal<"local" | "worktree">("local");
const fModel = signal<ModelSelection | null>(null);
const fPermission = signal<string>("__none");
const fEnabled = signal(true);
const fError = signal("");
const armedDeleteTask = signal<string | null>(null);
const localInputValue = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const openNewTask = () => {
  editingTaskId.set(null);
  fTitle.set("");
  fPrompt.set("");
  fKind.set("interval");
  fIntervalMin.set("60");
  fTime.set("09:00");
  fWeekdays.set([]);
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setHours(9, 0, 0, 0);
  fOnce.set(localInputValue(tomorrow));
  fProject.set(props.projects[0]?.id ?? "");
  fThreadMode.set("new_thread");
  fThreadId.set("");
  fEnvMode.set("local");
  fModel.set(null);
  fPermission.set("__none");
  fEnabled.set(true);
  fError.set("");
  taskFormOpen.set(true);
};
const openEditTask = (task: ScheduledTask) => {
  editingTaskId.set(task.id);
  fTitle.set(task.title);
  fPrompt.set(task.prompt);
  fKind.set(task.schedule.type);
  if (task.schedule.type === "interval") {
    fIntervalMin.set(String(Math.round(task.schedule.everyMs / 60000)));
  } else if (task.schedule.type === "fixed_time") {
    fTime.set(task.schedule.timeOfDay);
    fWeekdays.set([...(task.schedule.weekdays ?? [])]);
  } else {
    fOnce.set(localInputValue(new Date(task.schedule.runAt)));
  }
  fProject.set(task.projectId);
  fThreadMode.set(task.threadMode);
  fThreadId.set(task.threadId ?? "");
  fEnvMode.set(task.envMode);
  fModel.set(task.model);
  fPermission.set(task.permissionMode ?? "__none");
  fEnabled.set(task.enabled);
  fError.set("");
  taskFormOpen.set(true);
};
const saveTaskForm = () => {
  const title = fTitle().trim();
  const prompt = fPrompt().trim();
  if (!title) {
    fError.set(t("Title is required."));
    return;
  }
  if (!prompt) {
    fError.set(t("Prompt is required."));
    return;
  }
  let schedule: ScheduledTask["schedule"];
  if (fKind() === "interval") {
    const minutes = Number(fIntervalMin());
    if (!Number.isFinite(minutes) || minutes < 1) {
      fError.set(t("Interval must be at least 1 minute."));
      return;
    }
    schedule = { type: "interval", everyMs: Math.round(minutes) * 60000 };
  } else if (fKind() === "fixed_time") {
    if (!/^([01]?\d|2[0-3]):([0-5]\d)$/.test(fTime().trim())) {
      fError.set(t("Enter a time as HH:MM."));
      return;
    }
    schedule = {
      type: "fixed_time",
      timeOfDay: fTime().trim(),
      ...(fWeekdays().length ? { weekdays: [...fWeekdays()].sort((a, b) => a - b) } : {}),
    };
  } else {
    const when = new Date(fOnce().trim());
    if (Number.isNaN(when.getTime())) {
      fError.set(t("Enter a date and time."));
      return;
    }
    schedule = { type: "once", runAt: when.toISOString() };
    if (fEnabled() && when.getTime() <= Date.now()) {
      fError.set(t("The run time has passed. Pick a time in the future."));
      return;
    }
  }
  const now = Date.now();
  props.onUpsertTask({
    id: editingTaskId() ?? `task-${now}`,
    title,
    prompt,
    enabled: fEnabled(),
    schedule,
    projectId: fProject(),
    threadId: fThreadMode() === "new_thread" ? null : fThreadId() || null,
    threadMode: fThreadMode(),
    envMode: fEnvMode(),
    model: fModel(),
    permissionMode:
      fPermission() === "supervised" ||
      fPermission() === "auto-edits" ||
      fPermission() === "full"
        ? (fPermission() as PermissionMode)
        : null,
    createdAt: now,
    updatedAt: now,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
  });
  taskFormOpen.set(false);
  editingTaskId.set(null);
};
const RUN_STATUS_LABELS: Record<ScheduledTask["lastRunStatus"], TranslationKey> = {
  never: "Never run",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
};
const renderScheduled = () => {
  const tasks = props.scheduledTasks;
  const weekdayLabel = (d: number) =>
    new Date(2024, 0, 7 + d).toLocaleDateString(
      props.language === "zh" ? "zh-CN" : undefined,
      { weekday: "short" },
    );
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Scheduled tasks")}
          </Text>
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("New task")}
            onPress={openNewTask}
          >
            <Icon name="plus" size={13} />
            <Text class="text-sm text-foreground">{t("New task")}</Text>
          </Button>
        </View>
        <Text class="text-xs text-muted-foreground">
          {t("Tasks run while the app is open. Webhook triggers are not supported in NSH.")}
        </Text>
        {taskFormOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Title")}</Text>
              <Input
                value={fTitle()}
                onChange={(e) => fTitle.set(e.value)}
                accessibilityLabel={t("Title")}
                class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Prompt")}</Text>
              <Input
                value={fPrompt()}
                onChange={(e) => fPrompt.set(e.value)}
                accessibilityLabel={t("Prompt")}
                class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Schedule type")}</Text>
              <MiniSelect
                value={fKind()}
                options={[
                  { value: "interval", label: t("Interval") },
                  { value: "fixed_time", label: t("Fixed time") },
                  { value: "once", label: t("Once") },
                ]}
                accessibilityLabel={t("Schedule type")}
                onChange={(v) =>
                  fKind.set(v === "fixed_time" || v === "once" ? v : "interval")
                }
              />
            </View>
            {fKind() === "interval" ? (
              <View class="flex-row items-center gap-2">
                <Text class="w-36 shrink-0 text-sm text-foreground">
                  {t("Interval (minutes)")}
                </Text>
                <Input
                  value={fIntervalMin()}
                  onChange={(e) => fIntervalMin.set(e.value)}
                  accessibilityLabel={t("Interval (minutes)")}
                  class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                />
              </View>
            ) : null}
            {fKind() === "fixed_time" ? (
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Text class="w-36 shrink-0 text-sm text-foreground">{t("Time")}</Text>
                  <Input
                    value={fTime()}
                    onChange={(e) => fTime.set(e.value)}
                    placeholder="09:00"
                    accessibilityLabel={t("Time")}
                    class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                </View>
                <View class="flex-row items-center gap-2">
                  <Text class="w-36 shrink-0 text-sm text-foreground">
                    {t("Days to run")}
                  </Text>
                  <View class="flex-row flex-wrap gap-1.5">
                    {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                      <Button
                        class={`h-7 px-2.5 items-center rounded-full border ${
                          fWeekdays().includes(d)
                            ? "border-primary bg-primary/10"
                            : "border-border hover:bg-accent"
                        }`}
                        accessibilityLabel={weekdayLabel(d)}
                        onPress={() =>
                          fWeekdays.set(
                            fWeekdays().includes(d)
                              ? fWeekdays().filter((x) => x !== d)
                              : [...fWeekdays(), d],
                          )
                        }
                      >
                        <Text class="text-xs text-foreground">{weekdayLabel(d)}</Text>
                      </Button>
                    ))}
                  </View>
                </View>
              </View>
            ) : null}
            {fKind() === "once" ? (
              <View class="flex-row items-center gap-2">
                <Text class="w-36 shrink-0 text-sm text-foreground">{t("Run at")}</Text>
                <Input
                  value={fOnce()}
                  onChange={(e) => fOnce.set(e.value)}
                  placeholder="2026-12-11T09:00"
                  accessibilityLabel={t("Run at")}
                  class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                />
              </View>
            ) : null}
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Project")}</Text>
              <MiniSelect
                value={fProject()}
                options={props.projects.map((p) => ({ value: p.id, label: p.name }))}
                accessibilityLabel={t("Project")}
                onChange={(v) => fProject.set(v)}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">
                {t("Destination thread")}
              </Text>
              <MiniSelect
                value={fThreadMode()}
                options={[
                  { value: "new_thread", label: t("New thread each run") },
                  {
                    value: "continue",
                    label: t("One thread, continuing the conversation"),
                  },
                  {
                    value: "fresh_session",
                    label: t("One thread, fresh session each run"),
                  },
                ]}
                accessibilityLabel={t("Destination thread")}
                onChange={(v) =>
                  fThreadMode.set(
                    v === "continue" || v === "fresh_session" ? v : "new_thread",
                  )
                }
              />
            </View>
            {fThreadMode() !== "new_thread" ? (
              <View class="flex-row items-center gap-2">
                <Text class="w-36 shrink-0 text-sm text-foreground">{t("Thread")}</Text>
                <MiniSelect
                  value={fThreadId()}
                  options={[
                    { value: "", label: t("None (start a new thread)") },
                    ...props.threads.map((x) => ({
                      value: x.id,
                      label: `${x.title} · ${props.projects.find((p) => p.id === x.projectId)?.name ?? ""}`,
                    })),
                  ]}
                  accessibilityLabel={t("Thread")}
                  onChange={(v) => fThreadId.set(v)}
                />
              </View>
            ) : null}
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Workspace")}</Text>
              <MiniSelect
                value={fEnvMode()}
                options={[
                  { value: "local", label: t("Local") },
                  { value: "worktree", label: t("Worktree") },
                ]}
                accessibilityLabel={t("Workspace")}
                onChange={(v) => fEnvMode.set(v === "worktree" ? "worktree" : "local")}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Model")}</Text>
              <ModelSelect
                catalog={props.catalog}
                value={fModel()}
                noneLabel={t("App default")}
                accessibilityLabel={t("Model")}
                onChange={(sel) => fModel.set(sel)}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">
                {t("Default permissions")}
              </Text>
              <MiniSelect
                value={fPermission()}
                options={[
                  { value: "__none", label: t("App default") },
                  ...(["supervised", "auto-edits", "full"] as PermissionMode[]).map((m) => ({
                    value: m,
                    label: t(PERMISSION_MODE_LABELS[m]),
                  })),
                ]}
                accessibilityLabel={t("Default permissions")}
                onChange={(v) => fPermission.set(v)}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm text-foreground">{t("Enabled")}</Text>
              <SettingsSwitch
                checked={fEnabled()}
                label={t("Enabled")}
                onChange={(v) => fEnabled.set(v)}
              />
            </View>
            {fError() ? (
              <Text class="text-xs" style={{ color: "#dc2626" }}>
                {fError()}
              </Text>
            ) : null}
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => {
                  taskFormOpen.set(false);
                  editingTaskId.set(null);
                }}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={editingTaskId() ? t("Save task") : t("Create task")}
                onPress={() => saveTaskForm()}
              >
                <Text class="text-sm text-primary-foreground">
                  {editingTaskId() ? t("Save task") : t("Create task")}
                </Text>
              </Button>
            </View>
          </View>
        ) : null}
        {tasks.length === 0 && !taskFormOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-1">
            <Text class="text-sm font-medium text-foreground">
              {t("No scheduled tasks")}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {t("Schedule a prompt to run on its own — for example a nightly check.")}
            </Text>
          </View>
        ) : null}
        {tasks.length ? (
          <View class="border border-border rounded-lg px-4">
            {tasks.map((task, idx) => {
              const projName =
                props.projects.find((p) => p.id === task.projectId)?.name ?? task.projectId;
              const lastRun = [...props.scheduledRuns]
                .reverse()
                .find((r) => r.taskId === task.id);
              return (
                <View
                  class={`flex-row items-start gap-2 py-3 ${idx === 0 ? "" : "border-t border-border/60"}`}
                >
                  <View class="flex-1 gap-0.5 min-w-0">
                    <Text class="text-sm font-medium text-foreground">{task.title}</Text>
                    <Text class="text-xs text-muted-foreground">
                      {describeSchedule(task.schedule)} · {projName}
                    </Text>
                    <Text class="text-xs text-muted-foreground" >
                      {task.nextRunAt
                        ? `${t("Next run")} ${new Date(task.nextRunAt).toLocaleString()}`
                        : t("No next run")}
                      {` · ${t(RUN_STATUS_LABELS[task.lastRunStatus])}`}
                      {task.lastRunError ? ` · ${task.lastRunError}` : ""}
                    </Text>
                    {lastRun?.threadId ? (
                      <Button
                        class="self-start rounded px-1 py-0.5 hover:bg-accent"
                        accessibilityLabel={t("Open thread")}
                        onPress={() => props.onOpenThread(lastRun.threadId!)}
                      >
                        <Text class="text-xs text-primary">{t("Open thread")}</Text>
                      </Button>
                    ) : null}
                  </View>
                  <Button
                    class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Run now")}
                    onPress={() => props.onRunTaskNow(task.id)}
                  >
                    <Icon name="play" size={14} />
                  </Button>
                  <Button
                    class="h-8 px-2.5 shrink-0 items-center justify-center rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Edit")}
                    onPress={() => openEditTask(task)}
                  >
                    <Text class="text-sm text-foreground">{t("Edit")}</Text>
                  </Button>
                  <SettingsSwitch
                    checked={task.enabled}
                    label={task.title}
                    onChange={(v) => props.onSetTaskEnabled(task.id, v)}
                  />
                  <Button
                    class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Delete")}
                    onPress={() => {
                      if (armedDeleteTask() === task.id) {
                        armedDeleteTask.set(null);
                        props.onDeleteScheduledTask(task.id);
                      } else {
                        armedDeleteTask.set(task.id);
                      }
                    }}
                  >
                    <Icon
                      name="trash-2"
                      size={14}
                      color={armedDeleteTask() === task.id ? "#dc2626" : undefined}
                    />
                  </Button>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
};
const mcpEntries = signal<McpServerEntry[]>([]);
const mcpLoaded = signal(false);
const mcpErrors = signal<string[]>([]);
const mcpFilter = signal("all");
const mcpTestResults = signal<Record<string, { ok: boolean; detail: string }>>({});
const mcpArmedDelete = signal<string | null>(null);
const mcpFormOpen = signal(false);
const mcpEditingKey = signal<string | null>(null);
const mcpFormSource = signal("opencode");
const mcpFormName = signal("");
const mcpFormTransport = signal<"stdio" | "http">("stdio");
const mcpFormCommand = signal("");
const mcpFormArgs = signal("");
const mcpFormUrl = signal("");
const mcpFormEnv = signal<{ name: string; value: string }[]>([]);
const mcpFormHeaders = signal<{ name: string; value: string }[]>([]);
const mcpFormEnabled = signal(true);
const mcpFormError = signal("");
const mcpKey = (e: McpServerEntry) => `${e.sourceId}|${e.name}|${e.project ?? ""}`;
const loadMcp = async () => {
  try {
    const r = await discoverMcpServers();
    mcpEntries.set(r.entries);
    mcpErrors.set(r.errors.map((e) => `${e.sourceId}: ${e.message}`));
  } catch (e) {
    mcpErrors.set([errorText(e)]);
  }
  mcpLoaded.set(true);
};
effect(() => {
  if (section() === "tools" && !mcpLoaded()) void loadMcp();
});
const openMcpFormForNew = () => {
  mcpEditingKey.set(null);
  mcpFormSource.set(listMcpSources()[0]?.id ?? "opencode");
  mcpFormName.set("");
  mcpFormTransport.set("stdio");
  mcpFormCommand.set("");
  mcpFormArgs.set("");
  mcpFormUrl.set("");
  mcpFormEnv.set([]);
  mcpFormHeaders.set([]);
  mcpFormEnabled.set(true);
  mcpFormError.set("");
  mcpFormOpen.set(true);
};
const openMcpFormForEdit = (entry: McpServerEntry) => {
  mcpEditingKey.set(mcpKey(entry));
  mcpFormSource.set(entry.sourceId);
  mcpFormName.set(entry.name);
  mcpFormEnabled.set(!entry.disabled);
  mcpFormError.set("");
  if (entry.transport.type === "stdio") {
    mcpFormTransport.set("stdio");
    mcpFormCommand.set(entry.transport.command);
    mcpFormArgs.set(entry.transport.args.join(" "));
    mcpFormEnv.set(entry.transport.env.map((e) => ({ ...e })));
    mcpFormHeaders.set([]);
  } else if (entry.transport.type === "http") {
    mcpFormTransport.set("http");
    mcpFormUrl.set(entry.transport.url);
    mcpFormHeaders.set(entry.transport.headers.map((h) => ({ ...h })));
    mcpFormEnv.set([]);
  }
  mcpFormOpen.set(true);
};
const saveMcpForm = async () => {
  const name = mcpFormName().trim();
  if (!name) {
    mcpFormError.set(t("Server name is required."));
    return;
  }
  const sourceId = mcpFormSource();
  const sourceLabel =
    listMcpSources().find((d) => d.id === sourceId)?.label ?? sourceId;
  let transport: McpServerEntry["transport"];
  if (mcpFormTransport() === "stdio") {
    const command = mcpFormCommand().trim();
    if (!command) {
      mcpFormError.set(t("Command is required."));
      return;
    }
    transport = {
      type: "stdio",
      command,
      args: splitCommandArgs(mcpFormArgs()),
      env: mcpFormEnv().filter((e) => e.name.trim()),
    };
  } else {
    const url = mcpFormUrl().trim();
    if (!url) {
      mcpFormError.set(t("URL is required."));
      return;
    }
    transport = {
      type: "http",
      url,
      headers: mcpFormHeaders().filter((h) => h.name.trim()),
    };
  }
  try {
    await saveMcpServer({
      sourceId,
      sourceLabel,
      name,
      disabled: !mcpFormEnabled(),
      transport,
    });
    mcpFormOpen.set(false);
    mcpEditingKey.set(null);
    await loadMcp();
  } catch (e) {
    mcpFormError.set(errorText(e));
  }
};
const renderTools = () => {
  const entries = mcpEntries();
  const sources = listMcpSources();
  const presentIds = sources.map((d) => d.id).filter((id) => entries.some((e) => e.sourceId === id));
  const shown =
    mcpFilter() !== "all" && presentIds.includes(mcpFilter()) ? mcpFilter() : "all";
  const kvRows = (
    rows: { name: string; value: string }[],
    setRows: (rows: { name: string; value: string }[]) => void,
    label: string,
  ) => (
    <View class="gap-2">
      {rows.map((row, idx) => (
        <View class="flex-row items-center gap-2">
          <Input
            value={row.name}
            onChange={(e) =>
              setRows(rows.map((r, i) => (i === idx ? { ...r, name: e.value } : r)))
            }
            placeholder="NAME"
            accessibilityLabel={label}
            class="w-[140px] text-sm px-2 py-1.5 border border-border rounded-md"
          />
          <Input
            value={row.value}
            onChange={(e) =>
              setRows(rows.map((r, i) => (i === idx ? { ...r, value: e.value } : r)))
            }
            accessibilityLabel={label}
            class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
          />
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Delete")}
            onPress={() => setRows(rows.filter((_, i) => i !== idx))}
          >
            <Icon name="x" size={13} />
          </Button>
        </View>
      ))}
      <Button
        class="flex-row items-center gap-1.5 self-start rounded-md px-2 py-1 hover:bg-accent"
        accessibilityLabel={t("Add variable")}
        onPress={() => setRows([...rows, { name: "", value: "" }])}
      >
        <Icon name="plus" size={13} />
        <Text class="text-sm text-foreground">{t("Add variable")}</Text>
      </Button>
    </View>
  );
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Found in your agents")}
          </Text>
          {presentIds.length > 1 ? (
            <View class="w-44 shrink-0">
              <MiniSelect
                value={shown}
                options={[
                  { value: "all", label: t("All agents") },
                  ...presentIds.map((id) => ({
                    value: id,
                    label: sources.find((d) => d.id === id)?.label ?? id,
                  })),
                ]}
                accessibilityLabel={t("Show servers from")}
                onChange={(v) => mcpFilter.set(v)}
              />
            </View>
          ) : null}
          <Button
            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Refresh")}
            onPress={() => {
              mcpLoaded.set(false);
              void loadMcp();
            }}
          >
            <Text class="text-sm text-foreground">{t("Refresh")}</Text>
          </Button>
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Add server")}
            onPress={openMcpFormForNew}
          >
            <Icon name="plus" size={13} />
            <Text class="text-sm text-foreground">{t("Add server")}</Text>
          </Button>
        </View>
        <Text class="text-xs text-muted-foreground">
          {t(
            "Servers from your agents' own configs. Changes take effect on next session start.",
          )}
        </Text>
        {mcpFormOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            {!mcpEditingKey() ? (
              <SettingRow
                first
                label={t("Agent")}
                description={t("Which agent config to write to.")}
              >
                <MiniSelect
                  value={mcpFormSource()}
                  options={sources.map((d) => ({ value: d.id, label: d.label }))}
                  accessibilityLabel={t("Agent")}
                  onChange={(v) => mcpFormSource.set(v)}
                />
              </SettingRow>
            ) : null}
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Server name")}</Text>
              <Input
                value={mcpFormName()}
                onChange={(e) => mcpFormName.set(e.value)}
                accessibilityLabel={t("Server name")}
                class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-36 shrink-0 text-sm text-foreground">{t("Transport")}</Text>
              <MiniSelect
                value={mcpFormTransport()}
                options={[
                  { value: "stdio", label: t("Stdio") },
                  { value: "http", label: t("HTTP") },
                ]}
                accessibilityLabel={t("Transport")}
                onChange={(v) => mcpFormTransport.set(v === "http" ? "http" : "stdio")}
              />
            </View>
            {mcpFormTransport() === "stdio" ? (
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Text class="w-36 shrink-0 text-sm text-foreground">{t("Command")}</Text>
                  <Input
                    value={mcpFormCommand()}
                    onChange={(e) => mcpFormCommand.set(e.value)}
                    accessibilityLabel={t("Command")}
                    class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                </View>
                <View class="flex-row items-center gap-2">
                  <Text class="w-36 shrink-0 text-sm text-foreground">{t("Arguments")}</Text>
                  <Input
                    value={mcpFormArgs()}
                    onChange={(e) => mcpFormArgs.set(e.value)}
                    placeholder="-y @upstash/context7-mcp"
                    accessibilityLabel={t("Arguments")}
                    class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                </View>
                <Text class="text-xs text-muted-foreground">{t("Environment variables")}</Text>
                {kvRows(mcpFormEnv(), mcpFormEnv.set, t("Environment variables"))}
              </View>
            ) : (
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Text class="w-36 shrink-0 text-sm text-foreground">{t("URL")}</Text>
                  <Input
                    value={mcpFormUrl()}
                    onChange={(e) => mcpFormUrl.set(e.value)}
                    placeholder="https://example.com/mcp"
                    accessibilityLabel={t("URL")}
                    class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                </View>
                <Text class="text-xs text-muted-foreground">{t("Headers")}</Text>
                {kvRows(mcpFormHeaders(), mcpFormHeaders.set, t("Headers"))}
              </View>
            )}
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm text-foreground">{t("Enabled")}</Text>
              <SettingsSwitch
                checked={mcpFormEnabled()}
                label={t("Enabled")}
                onChange={(v) => mcpFormEnabled.set(v)}
              />
            </View>
            {mcpFormError() ? (
              <Text class="text-xs" style={{ color: "#dc2626" }}>
                {mcpFormError()}
              </Text>
            ) : null}
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => {
                  mcpFormOpen.set(false);
                  mcpEditingKey.set(null);
                }}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={() => void saveMcpForm()}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        {!mcpLoaded() ? (
          <View class="border border-border rounded-lg px-4 py-3">
            <Text class="text-sm text-muted-foreground">
              {t("Reading your agents' configs…")}
            </Text>
          </View>
        ) : entries.length === 0 ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-2">
            <Text class="text-sm font-medium text-foreground">
              {mcpErrors().length
                ? t("Couldn't read your agents' configs")
                : t("No MCP servers found")}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {mcpErrors().length
                ? mcpErrors()[0]
                : t(
                    "None of Claude, Codex, Grok Build, Kiro, Antigravity, fx or OpenCode names one in its config.",
                  )}
            </Text>
          </View>
        ) : (
          sources
            .filter((d) => shown === "all" || d.id === shown)
            .map((def) => {
              const list = entries.filter((e) => e.sourceId === def.id);
              if (!list.length) return null;
              return (
                <View class="gap-2">
                  <Text class="text-sm font-medium text-muted-foreground">
                    {def.label} · {list.length}
                  </Text>
                  <View class="border border-border rounded-lg px-4">
                    {list.map((entry, idx) => {
                      const key = mcpKey(entry);
                      const test = mcpTestResults()[key];
                      const readOnly = !!entry.project;
                      const summary =
                        entry.transport.type === "stdio"
                          ? [entry.transport.command, ...entry.transport.args].join(" ")
                          : entry.transport.type === "http"
                            ? entry.transport.url
                            : entry.transport.kind;
                      return (
                        <View
                          class={`flex-row items-center gap-2 py-3 ${idx === 0 ? "" : "border-t border-border/60"}`}
                        >
                          <View class="flex-1 gap-0.5 min-w-0">
                            <Text class="text-sm font-medium text-foreground">
                              {entry.name}
                              {entry.disabled ? ` · ${t("Disabled")}` : ""}
                            </Text>
                            <Text class="text-xs text-muted-foreground">{summary}</Text>
                            {entry.project ? (
                              <Text class="text-xs text-muted-foreground">
                                {entry.project}
                              </Text>
                            ) : null}
                            {test ? (
                              <Text
                                class="text-xs"
                                style={{ color: test.ok ? "#047857" : "#dc2626" }}
                              >
                                {test.detail}
                              </Text>
                            ) : null}
                          </View>
                          <Button
                            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                            accessibilityLabel={t("Test")}
                            onPress={async () => {
                              mcpTestResults.set({
                                ...mcpTestResults(),
                                [key]: { ok: true, detail: t("Testing…") },
                              });
                              const r = await probeMcpServer(entry);
                              mcpTestResults.set({
                                ...mcpTestResults(),
                                [key]: r,
                              });
                            }}
                          >
                            <Text class="text-sm text-foreground">{t("Test")}</Text>
                          </Button>
                          {!readOnly ? (
                            <Button
                              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                              accessibilityLabel={t("Edit")}
                              onPress={() => openMcpFormForEdit(entry)}
                            >
                              <Text class="text-sm text-foreground">{t("Edit")}</Text>
                            </Button>
                          ) : null}
                          {!readOnly ? (
                            <SettingsSwitch
                              checked={!entry.disabled}
                              label={entry.name}
                              onChange={async (v) => {
                                try {
                                  await saveMcpServer({ ...entry, disabled: !v });
                                  mcpEntries.set(
                                    mcpEntries().map((x) =>
                                      mcpKey(x) === key ? { ...x, disabled: !v } : x,
                                    ),
                                  );
                                } catch (e) {
                                  mcpTestResults.set({
                                    ...mcpTestResults(),
                                    [key]: { ok: false, detail: errorText(e) },
                                  });
                                }
                              }}
                            />
                          ) : null}
                          {!readOnly ? (
                            <Button
                              class="size-8 items-center justify-center rounded-md hover:bg-accent"
                              accessibilityLabel={t("Delete")}
                              onPress={async () => {
                                if (mcpArmedDelete() === key) {
                                  mcpArmedDelete.set(null);
                                  try {
                                    await deleteMcpServer(entry.sourceId, entry.name);
                                    mcpEntries.set(
                                      mcpEntries().filter((x) => mcpKey(x) !== key),
                                    );
                                  } catch (e) {
                                    mcpTestResults.set({
                                      ...mcpTestResults(),
                                      [key]: { ok: false, detail: errorText(e) },
                                    });
                                  }
                                } else {
                                  mcpArmedDelete.set(key);
                                }
                              }}
                            >
                              <Icon
                                name="trash-2"
                                size={14}
                                color={mcpArmedDelete() === key ? "#dc2626" : undefined}
                              />
                            </Button>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })
        )}
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "T3-managed MCP gateway servers are not part of NSH; managing the agent config files above is the equivalent surface.",
        )}
      </Text>
    </View>
  );
};
const deleteArmedId = signal<string | null>(null);
const schemeSketch = (kind: "system" | "light" | "dark") => {
  const bar = (dark: boolean, w: number) => (
    <View
      class="rounded-full"
      style={{ height: 6, width: w, backgroundColor: dark ? "#3f3f46" : "#e4e4e7" }}
    />
  );
  const pane = (dark: boolean) => (
    <View
      class="flex-1 flex-row"
      style={{ backgroundColor: dark ? "#09090b" : "#ffffff" }}
    >
      <View
        class="gap-1.5 p-2"
        style={{ width: "32%", backgroundColor: dark ? "#27272a" : "#fafafa" }}
      >
        {bar(dark, 26)}
        {bar(dark, 32)}
        {bar(dark, 22)}
      </View>
      <View class="flex-1 gap-1.5 p-2">
        {bar(dark, 18)}
        {bar(dark, 34)}
        {bar(dark, 28)}
        <View class="flex-1" />
        <View
          class="flex-row items-center justify-end rounded-full border px-1.5 py-1"
          style={{ borderColor: dark ? "#3f3f46" : "#e4e4e7" }}
        >
          <View class="rounded-full" style={{ width: 10, height: 10, backgroundColor: "#2563eb" }} />
        </View>
      </View>
    </View>
  );
  return kind === "system" ? (
    <View class="flex-row" style={{ height: 92 }}>
      {pane(false)}
      {pane(true)}
    </View>
  ) : (
    <View style={{ height: 92 }}>{pane(kind === "dark")}</View>
  );
};
const APPEARANCE_THEMES = [
  { name: "T3 Code", accent: "indigo" },
  { name: "T3 Chat", accent: "pink" },
  { name: "Grove", accent: "green" },
  { name: "Ocean", accent: "blue" },
  { name: "Ember", accent: "orange" },
  { name: "Iris", accent: "violet" },
] as const;
const secretProviderUsesFor = (entry: SecretProviderEntry): string[] => {
  const classified = classifySecretProvider(entry);
  if (classified.kind !== "one_password") return [];
  const uses: string[] = [];
  for (const inst of props.providers) {
    for (const variable of inst.env ?? []) {
      if ((variable.value ?? "").startsWith("op://")) {
        uses.push(inst.displayName + " · " + variable.name);
      }
    }
  }
  return uses;
};
const renderSecrets = () => {
  const openSecretPanel = (entry: SecretProviderEntry | null) => {
    secretPanelOpen.set(true);
    secretEditId.set(entry?.id ?? null);
    secretNameDraft.set(entry?.label ?? "");
    const classified = entry ? classifySecretProvider(entry) : null;
    secretAccountDraft.set(classified?.kind === "one_password" ? classified.account : "");
    secretError.set("");
  };
  const saveSecretPanel = () => {
    const name = secretNameDraft().trim();
    const account = secretAccountDraft().trim();
    if (!name || name.length > 64) {
      secretError.set(t("Enter a name."));
      return;
    }
    if (!account || account.length > 253 || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(account)) {
      secretError.set(t("Enter the 1Password account."));
      return;
    }
    const existingIds = new Set(props.secretProviders.map((e) => e.id));
    let id = secretEditId();
    if (!id) {
      id = secretProviderIdFromName(name) ?? fallbackSecretProviderId(existingIds);
      if (existingIds.has(id)) {
        secretError.set(t("A secret provider with this name exists."));
        return;
      }
    }
    props.onUpsertSecretProvider({ id, kind: "one_password", label: name, config: { account } });
    secretPanelOpen.set(false);
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Secret providers")}</Text>
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Add provider")}
            onPress={() => openSecretPanel(null)}
          >
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add provider")}</Text>
          </Button>
        </View>
        {secretPanelOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <Text class="text-sm font-medium text-foreground">
              {secretEditId() ? t("Edit provider") : t("Add provider")}
            </Text>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput value={secretNameDraft()} onChange={(v) => secretNameDraft.set(v)} accessibilityLabel={t("Name")} />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Account")}</Text>
              <DraftInput value={secretAccountDraft()} onChange={(v) => secretAccountDraft.set(v)} placeholder="my-account" accessibilityLabel={t("Account")} />
            </View>
            {secretError() ? (
              <Text class="text-xs text-red-600">{secretError()}</Text>
            ) : null}
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => secretPanelOpen.set(false)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={() => saveSecretPanel()}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        <View class="border border-border rounded-lg px-4">
          {props.secretProviders.length ? (
            props.secretProviders.map((entry, idx) => {
              const classified = classifySecretProvider(entry);
              const uses = secretProviderUsesFor(entry);
              return (
                <SettingRow
                  first={idx === 0}
                  label={entry.label}
                  description={
                    classified.kind === "one_password"
                      ? "1Password · " + (revealedSecretId() === entry.id ? classified.account : "••••••••")
                      : t("Unsupported provider (%{kind})", { kind: entry.kind })
                  }
                >
                  <View class="flex-row items-center gap-1.5">
                    {classified.kind === "one_password" ? (
                      <Button
                        class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Toggle account visibility")}
                        onPress={() => revealedSecretId.set(revealedSecretId() === entry.id ? null : entry.id)}
                      >
                        <Text class="text-xs text-foreground">{revealedSecretId() === entry.id ? t("Hide") : t("Reveal")}</Text>
                      </Button>
                    ) : null}
                    {classified.kind === "one_password" ? (
                      <Button
                        class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Edit")}
                        onPress={() => openSecretPanel(entry)}
                      >
                        <Text class="text-xs text-foreground">{t("Edit")}</Text>
                      </Button>
                    ) : null}
                    <Button
                      class="h-7 px-2 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Remove")}
                      onPress={() => {
                        const usesNow = secretProviderUsesFor(entry);
                        void AlertDialog.show({
                          title: t("Remove %{label}?", { label: entry.label }),
                          description:
                            usesNow.length > 0
                              ? usesNow.join("\n")
                              : t("Nothing reads from %{label}. The secrets themselves are untouched.", { label: entry.label }),
                          actions: [
                            { id: "cancel", label: t("Cancel"), role: "cancel" },
                            { id: "remove", label: t("Remove provider"), role: "destructive" },
                          ],
                        })
                          .then((r) => {
                            if (r.action === "remove") props.onDeleteSecretProvider(entry.id);
                          })
                          .catch(() => {});
                      }}
                    >
                      <Text class="text-xs text-foreground">{t("Remove")}</Text>
                    </Button>
                  </View>
                  {uses.length ? (
                    <Text class="text-xs text-muted-foreground">{uses.join(", ")}</Text>
                  ) : null}
                </SettingRow>
              );
            })
          ) : (
            <SettingRow
              first
              label={t("No secret providers configured.")}
              description={t("Add a 1Password account, then pick it as the source of a provider variable.")}
            />
          )}
        </View>
        <Text class="text-xs text-muted-foreground">
          {t("The secret itself is never stored. Resolving op:// references through the op CLI is not wired in NSH yet; providers are registered locally in the meantime.")}
        </Text>
      </View>
    </View>
  );
};
const allDeviceHosts = (): DeviceHost[] => [
  ...props.deviceHosts.ssh,
  ...props.deviceHosts.eas,
  ...props.deviceHosts.simlock,
];
const openDeviceEditor = (host: DeviceHost | null, kind: DeviceHost["kind"]) => {
  deviceEdit.set({ kind, id: host?.id ?? null });
  deviceError.set("");
  devLabel.set(host?.label ?? "");
  devTarget.set(host?.kind === "ssh" ? host.target : "");
  devIdentityFile.set(host?.kind === "ssh" ? host.identityFile ?? "" : "");
  devPort.set(host?.kind === "ssh" && host.port ? String(host.port) : "");
  devAppId.set(host?.kind === "eas" ? host.appId ?? "" : "");
  devAccessToken.set(host?.kind === "eas" ? host.accessToken : "");
  devMaxSession.set(host?.kind === "eas" ? String(host.maxSessionMinutes) : "30");
  devIdle.set(host?.kind === "eas" ? String(host.idleMinutes) : "10");
  devMaxConcurrent.set(host?.kind === "eas" ? String(host.maxConcurrentSessions) : "2");
  devGatewayUrl.set(host?.kind === "simlock" ? host.gatewayUrl : "");
  devAgentToken.set(host?.kind === "simlock" ? host.agentToken : "");
  devMaxLeases.set(host?.kind === "simlock" ? String(host.maxLeases) : "2");
  devMaxLeaseMinutes.set(host?.kind === "simlock" ? String(host.maxLeaseMinutes) : "60");
};
const saveDeviceEditor = () => {
  const edit = deviceEdit();
  if (!edit) return;
  const label = devLabel().trim();
  if (!label) {
    deviceError.set(t("Enter a name."));
    return;
  }
  const taken = new Set(allDeviceHosts().map((h) => h.id));
  const id = edit.id ?? deviceHostIdFromLabel(label, taken);
  if (edit.kind === "ssh") {
    const target = devTarget().trim();
    if (!target || /^[-\s]/.test(target) || /\s/.test(target)) {
      deviceError.set(t("Enter a target like user@host."));
      return;
    }
    const portNum = devPort().trim() ? Number(devPort()) : undefined;
    if (portNum !== undefined && (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535)) {
      deviceError.set(t("Enter a port between 1 and 65535."));
      return;
    }
    const host: DeviceHost = {
      kind: "ssh",
      id,
      label,
      target,
      ...(devIdentityFile().trim() ? { identityFile: devIdentityFile().trim() } : {}),
      ...(portNum !== undefined ? { port: portNum } : {}),
    };
    props.onUpsertDeviceHost(host);
  } else if (edit.kind === "eas") {
    const maxSession = Math.min(115, Math.max(1, Math.round(Number(devMaxSession()) || 30)));
    const idle = Math.min(60, Math.max(1, Math.round(Number(devIdle()) || 10)));
    if (idle >= maxSession) {
      deviceError.set(t("Idle minutes must be smaller than session minutes."));
      return;
    }
    props.onUpsertDeviceHost({
      kind: "eas",
      id,
      label,
      ...(devAppId().trim() ? { appId: devAppId().trim() } : {}),
      accessToken: devAccessToken(),
      maxSessionMinutes: maxSession,
      idleMinutes: idle,
      maxConcurrentSessions: Math.min(20, Math.max(1, Math.round(Number(devMaxConcurrent()) || 2))),
    });
  } else {
    const gatewayUrl = devGatewayUrl().trim();
    if (!/^https?:\/\/[^\s/]+\/?$/.test(gatewayUrl)) {
      deviceError.set(t("Enter a gateway URL like https://gateway.example.com:4700."));
      return;
    }
    props.onUpsertDeviceHost({
      kind: "simlock",
      id,
      label,
      gatewayUrl,
      agentToken: devAgentToken(),
      maxLeases: Math.min(20, Math.max(1, Math.round(Number(devMaxLeases()) || 2))),
      maxLeaseMinutes: Math.min(240, Math.max(5, Math.round(Number(devMaxLeaseMinutes()) || 60))),
    });
  }
  deviceEdit.set(null);
};
const renderDevices = () => {
  const hosts = allDeviceHosts();
  const sim = localSimProbe();
  const refreshSimulators = () => {
    localSimLoaded.set(true);
    void props.onProbeLocalSimulators().then((r) => localSimProbe.set(r)).catch(() => {});
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Device sources")}</Text>
        </View>
        <View class="flex-row flex-wrap items-center gap-1.5">
          <Button class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent" accessibilityLabel={t("Add SSH host")} onPress={() => openDeviceEditor(null, "ssh")}>
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add SSH host")}</Text>
          </Button>
          <Button class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent" accessibilityLabel={t("Add Expo host")} onPress={() => openDeviceEditor(null, "eas")}>
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add Expo host")}</Text>
          </Button>
          <Button class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent" accessibilityLabel={t("Add Simlock host")} onPress={() => openDeviceEditor(null, "simlock")}>
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add Simlock host")}</Text>
          </Button>
        </View>
        {deviceEdit() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <Text class="text-sm font-medium text-foreground">
              {deviceEdit()!.id ? t("Edit host") : t("Add host")}
            </Text>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput value={devLabel()} onChange={(v) => devLabel.set(v)} accessibilityLabel={t("Name")} />
            </View>
            {deviceEdit()!.kind === "ssh" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Target")}</Text>
                  <DraftInput value={devTarget()} onChange={(v) => devTarget.set(v)} placeholder={t("user@host or SSH alias")} accessibilityLabel={t("Target")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Identity file")}</Text>
                  <DraftInput value={devIdentityFile()} onChange={(v) => devIdentityFile.set(v)} placeholder={t("SSH config default")} accessibilityLabel={t("Identity file")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Port")}</Text>
                  <DraftInput value={devPort()} onChange={(v) => devPort.set(v)} placeholder={t("Default")} accessibilityLabel={t("Port")} />
                </View>
              </>
            ) : null}
            {deviceEdit()!.kind === "eas" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("App ID")}</Text>
                  <DraftInput value={devAppId()} onChange={(v) => devAppId.set(v)} accessibilityLabel={t("App ID")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Access token")}</Text>
                  <DraftInput value={devAccessToken()} onChange={(v) => devAccessToken.set(v)} accessibilityLabel={t("Access token")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Max session minutes")}</Text>
                  <DraftInput value={devMaxSession()} onChange={(v) => devMaxSession.set(v)} accessibilityLabel={t("Max session minutes")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Idle minutes")}</Text>
                  <DraftInput value={devIdle()} onChange={(v) => devIdle.set(v)} accessibilityLabel={t("Idle minutes")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Max concurrent sessions")}</Text>
                  <DraftInput value={devMaxConcurrent()} onChange={(v) => devMaxConcurrent.set(v)} accessibilityLabel={t("Max concurrent sessions")} />
                </View>
              </>
            ) : null}
            {deviceEdit()!.kind === "simlock" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Gateway URL")}</Text>
                  <DraftInput value={devGatewayUrl()} onChange={(v) => devGatewayUrl.set(v)} placeholder="https://gateway.example.com:4700" accessibilityLabel={t("Gateway URL")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Agent token")}</Text>
                  <DraftInput value={devAgentToken()} onChange={(v) => devAgentToken.set(v)} accessibilityLabel={t("Agent token")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Max leases")}</Text>
                  <DraftInput value={devMaxLeases()} onChange={(v) => devMaxLeases.set(v)} accessibilityLabel={t("Max leases")} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Max lease minutes")}</Text>
                  <DraftInput value={devMaxLeaseMinutes()} onChange={(v) => devMaxLeaseMinutes.set(v)} accessibilityLabel={t("Max lease minutes")} />
                </View>
              </>
            ) : null}
            {deviceError() ? (
              <Text class="text-xs text-red-600">{deviceError()}</Text>
            ) : null}
            <View class="flex-row items-center gap-2 justify-end">
              <Button class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent" accessibilityLabel={t("Cancel")} onPress={() => deviceEdit.set(null)}>
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button class="h-8 px-3 items-center justify-center rounded-md bg-primary" accessibilityLabel={t("Save")} onPress={() => saveDeviceEditor()}>
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        <View class="border border-border rounded-lg px-4">
          {hosts.length ? (
            hosts.map((host, idx) => {
              const probe = host.kind === "ssh" ? sshProbeById()[host.id] : undefined;
              const description =
                host.kind === "ssh"
                  ? host.target
                  : host.kind === "eas"
                    ? host.appId ?? t("Expo host")
                    : host.gatewayUrl;
              return (
                <SettingRow first={idx === 0} label={host.label} description={description}>
                  <View class="gap-1 items-end">
                    {probe ? (
                      <Text class="text-xs text-muted-foreground">
                        {probe.testing ? t("Testing connection") : probe.detail}
                      </Text>
                    ) : null}
                    <View class="flex-row items-center gap-1.5">
                      {host.kind === "ssh" ? (
                        <Button
                          class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                          accessibilityLabel={t("Test connection")}
                          onPress={() => {
                            const sshHost = host as SshDeviceHost;
                            sshProbeById.set({ ...sshProbeById(), [host.id]: { testing: true, ok: null, detail: "" } });
                            void props.onProbeSshHost(sshHost).then((r) =>
                              sshProbeById.set({ ...sshProbeById(), [host.id]: { testing: false, ok: r.ok, detail: r.detail } }),
                            );
                          }}
                        >
                          <Text class="text-xs text-foreground">{t("Test connection")}</Text>
                        </Button>
                      ) : null}
                      <Button
                        class="size-7 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Edit host")}
                        onPress={() => openDeviceEditor(host, host.kind)}
                      >
                        <Icon name="square-pen" size={14} />
                      </Button>
                      <Button
                        class="size-7 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Remove")}
                        onPress={() => props.onDeleteDeviceHost(host.kind, host.id)}
                      >
                        <Icon name="trash-2" size={14} />
                      </Button>
                    </View>
                  </View>
                </SettingRow>
              );
            })
          ) : (
            <SettingRow
              first
              label={t("No device hosts configured.")}
              description={t("Add an SSH, Expo, or Simlock host to reach simulators and devices.")}
            />
          )}
        </View>
      </View>
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Local simulators")}</Text>
          <Button
            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Refresh")}
            onPress={() => refreshSimulators()}
          >
            <Text class="text-sm text-foreground">{t("Refresh")}</Text>
          </Button>
        </View>
        <View class="border border-border rounded-lg px-4">
          <SettingRow first label="iOS" description={sim ? sim.ios.detail : t("Checking…")}>
            <Text class={`text-xs ${sim?.ios.available ? "text-foreground" : "text-muted-foreground"}`}>
              {sim?.ios.available ? t("Available") : t("Not available")}
            </Text>
          </SettingRow>
          <SettingRow label="Android" description={sim ? sim.android.detail : t("Checking…")}>
            <Text class={`text-xs ${sim?.android.available ? "text-foreground" : "text-muted-foreground"}`}>
              {sim?.android.available ? t("Available") : t("Not available")}
            </Text>
          </SettingRow>
          <View class="py-2">
            <Text class="text-xs text-muted-foreground">
              {t("Simulators and emulators installed on this environment's machine.")}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};
const renderConnections = () => {
  const opencodeProbe = diagProbes()["opencode"];
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("This machine")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow first label={t("Environment")} description={t("This machine")}>
            <Text class="text-xs text-foreground">{t("Local")}</Text>
          </SettingRow>
          <SettingRow
            label={t("Provider server")}
            description={
              opencodeProbe
                ? opencodeProbe.path
                  ? [opencodeProbe.version ? "v" + opencodeProbe.version : "", "127.0.0.1:14096"].filter(Boolean).join(" · ")
                  : t("Not installed")
                : t("Checking…")
            }
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Refresh")}
              onPress={() => {
                diagLoaded.set(false);
                void loadDiagnostics();
              }}
            >
              <Text class="text-sm text-foreground">{t("Refresh")}</Text>
            </Button>
          </SettingRow>
          <SettingRow
            label={t("Network exposure")}
            description={t("Loopback only. NSH agents run on this machine; nothing remote can connect.")}
          />
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("This app")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow first label={t("Version")} description={(appInfo().name ?? "t1code-nsh") + " " + (appInfo().version ?? "")} />
          <SettingRow label={t("Platform")} description={platform} />
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t("Pairing, Tailscale HTTPS, and multi-environment controls from the original need a server and are not available in NSH.")}
      </Text>
    </View>
  );
};
const renderAccess = () => (
  <View class="gap-6">
    <View class="gap-3">
      <Text class="text-base font-semibold text-foreground">{t("Authorized clients")}</Text>
      <View class="border border-border rounded-lg px-4">
        <SettingRow
          first
          label={t("No pairing links or client sessions.")}
          description={t("This app has no server to pair with: agents run locally and the loopback provider server uses a per-launch password.")}
        />
      </View>
    </View>
    <View class="gap-3">
      <Text class="text-base font-semibold text-foreground">{t("T3 Connect devices")}</Text>
      <View class="border border-border rounded-lg px-4">
        <SettingRow
          first
          label={t("No device has connected through T3 Connect yet.")}
          description={t("Connect-device approvals need a T3 server, which NSH does not run.")}
        />
      </View>
    </View>
  </View>
);
const renderBots = () => {
  const closeCreate = () => {
    createBotOpen.set(false);
    createBotName.set("");
    createBotPurpose.set("");
    createBotTemplate.set("general");
    createBotModel.set(null);
  };
  const openMemoryEditor = (slug: string) => {
    props.onOpenBotMemory(slug);
    const bot = props.bots.find((b) => b.slug === slug);
    if (bot) {
      memorySlug.set(slug);
      syncMemoryDrafts(bot);
    }
  };
  const saveMemoryEditor = () => {
    const slug = memorySlug();
    if (!slug) return;
    if (utf8ByteLength(soulDraft()) > DEFAULT_BOT_MAX_SOUL_BYTES) {
      memoryError.set(t("SOUL.md is over the %{limit}-byte limit.", { limit: String(DEFAULT_BOT_MAX_SOUL_BYTES) }));
      return;
    }
    if (utf8ByteLength(memoryDraft()) > DEFAULT_BOT_MAX_MEMORY_BYTES) {
      memoryError.set(t("MEMORY.md is over the %{limit}-byte limit.", { limit: String(DEFAULT_BOT_MAX_MEMORY_BYTES) }));
      return;
    }
    const memoryFiles = Object.keys(archiveDrafts())
      .sort()
      .map((relativePath) => ({ relativePath, content: archiveDrafts()[relativePath] ?? "" }));
    props.onSaveBotFiles(slug, { soul: soulDraft(), memory: memoryDraft(), memoryFiles });
    memorySlug.set(null);
    memoryDirty.set(false);
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Bots")}</Text>
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("New bot")}
            onPress={() => createBotOpen.set(true)}
          >
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("New bot")}</Text>
          </Button>
        </View>
        <Text class="text-sm text-muted-foreground">
          {t("Persistent roles with SOUL.md personas and MEMORY.md knowledge injected automatically across sessions and models.")}
        </Text>
        {createBotOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <Text class="text-sm font-medium text-foreground">{t("New bot")}</Text>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={createBotName()}
                onChange={(v) => createBotName.set(v)}
                accessibilityLabel={t("Name")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Purpose")}</Text>
              <DraftInput
                value={createBotPurpose()}
                onChange={(v) => createBotPurpose.set(v)}
                accessibilityLabel={t("Purpose")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Template")}</Text>
              <MiniSelect
                value={createBotTemplate()}
                options={BOT_TEMPLATES.map((tpl) => ({ value: tpl.id, label: t(tpl.label) }))}
                accessibilityLabel={t("Template")}
                onChange={(v) => createBotTemplate.set(v as BotTemplateId)}
              />
              <Text class="text-xs text-muted-foreground">
                {t(BOT_TEMPLATES.find((tpl) => tpl.id === createBotTemplate())?.hint ?? BOT_TEMPLATES[0].hint)}
              </Text>
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Default model")}</Text>
              <ModelSelect
                catalog={props.catalog}
                value={createBotModel()}
                noneLabel={t("App default")}
                accessibilityLabel={t("Default model")}
                onChange={(sel) => createBotModel.set(sel)}
              />
            </View>
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => closeCreate()}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Create bot")}
                onPress={() => {
                  if (!createBotName().trim()) return;
                  props.onCreateBot({
                    name: createBotName().trim(),
                    purpose: createBotPurpose(),
                    template: createBotTemplate(),
                    model: createBotModel(),
                  });
                  closeCreate();
                }}
              >
                <Text class="text-sm text-primary-foreground">{t("Create bot")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        {props.bots.length ? (
          <View class="border border-border rounded-lg px-4">
            {props.bots.map((bot, idx) => {
              const archiveCount = bot.memoryFiles.length;
              return (
                <SettingRow
                  first={idx === 0}
                  label={bot.title}
                  description={bot.purpose || t("No purpose description set.")}
                >
                  <View class="gap-1 items-end">
                    <Text class="text-xs text-muted-foreground">
                      {"SOUL " + formatByteCount(utf8ByteLength(bot.soul)) + " · MEMORY " + formatByteCount(utf8ByteLength(bot.memory)) + " · " + (archiveCount === 1 ? t("%{n} archive note", { n: String(archiveCount) }) : t("%{n} archive notes", { n: String(archiveCount) }))}
                    </Text>
                    <View class="flex-row items-center gap-1.5">
                      <Button
                        class="h-7 px-2 flex-row items-center gap-1 rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Home chat")}
                        onPress={() => props.onOpenBotHomeChat(bot.slug)}
                      >
                        <Icon name="message-square" size={13} />
                        <Text class="text-xs text-foreground">{t("Home chat")}</Text>
                      </Button>
                      <Button
                        class="h-7 px-2 flex-row items-center gap-1 rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Persona & memory")}
                        onPress={() => openMemoryEditor(bot.slug)}
                      >
                        <Icon name="brain" size={13} />
                        <Text class="text-xs text-foreground">{t("Persona & memory")}</Text>
                      </Button>
                      <Button
                        class="h-7 px-2 flex-row items-center gap-1 rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Consolidate memory")}
                        onPress={() => props.onConsolidateBot(bot.slug)}
                      >
                        <Icon name="archive" size={13} />
                        <Text class="text-xs text-foreground">{t("Consolidate")}</Text>
                      </Button>
                      <Button
                        class="size-7 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Edit bot")}
                        onPress={() => {
                          editBotSlug.set(bot.slug);
                          editBotName.set(bot.title);
                          editBotPurpose.set(bot.purpose);
                          editBotModel.set(bot.model);
                        }}
                      >
                        <Icon name="square-pen" size={14} />
                      </Button>
                      <Button
                        class="size-7 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Delete bot")}
                        onPress={() => props.onDeleteBot(bot.slug)}
                      >
                        <Icon name="trash-2" size={14} />
                      </Button>
                    </View>
                  </View>
                </SettingRow>
              );
            })}
          </View>
        ) : (
          <View class="border border-border rounded-lg px-4 py-8 items-center gap-1">
            <Icon name="bot" size={24} color={"#71717a"} />
            <Text class="text-sm font-medium text-foreground">{t("No bots yet")}</Text>
            <Text class="text-sm text-muted-foreground text-center">{t("Create a bot to give an assistant a durable role, long-term memory, and a dedicated home chat.")}</Text>
          </View>
        )}
        {editBotSlug() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <Text class="text-sm font-medium text-foreground">{t("Edit bot")}</Text>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={editBotName()}
                onChange={(v) => editBotName.set(v)}
                accessibilityLabel={t("Name")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Purpose")}</Text>
              <DraftInput
                value={editBotPurpose()}
                onChange={(v) => editBotPurpose.set(v)}
                accessibilityLabel={t("Purpose")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Default model")}</Text>
              <ModelSelect
                catalog={props.catalog}
                value={editBotModel()}
                noneLabel={t("App default")}
                accessibilityLabel={t("Default model")}
                onChange={(sel) => editBotModel.set(sel)}
              />
            </View>
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => editBotSlug.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={() => {
                  const slug = editBotSlug();
                  if (!slug || !editBotName().trim()) return;
                  props.onUpdateBot(slug, {
                    title: editBotName().trim(),
                    purpose: editBotPurpose(),
                    model: editBotModel(),
                  });
                  editBotSlug.set(null);
                }}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        {memorySlug() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <View class="flex-row items-center gap-2">
              <Icon name="brain" size={15} />
              <Text class="flex-1 text-sm font-medium text-foreground">{t("Persona & memory")}</Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => memorySlug.set(null)}
              >
                <Icon name="x" size={15} />
              </Button>
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">SOUL.md</Text>
              <Input
                multiline
                value={soulDraft()}
                onChange={(e) => {
                  soulDraft.set(e.value);
                  memoryDirty.set(true);
                }}
                accessibilityLabel={"SOUL.md content"}
                class="w-full h-[180px] text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">MEMORY.md</Text>
              <Input
                multiline
                value={memoryDraft()}
                onChange={(e) => {
                  memoryDraft.set(e.value);
                  memoryDirty.set(true);
                }}
                accessibilityLabel={"MEMORY.md content"}
                class="w-full h-[180px] text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="gap-2">
              <Text class="text-xs font-medium text-muted-foreground">{t("Archive notes")}</Text>
              {Object.keys(archiveDrafts()).length ? (
                <View class="flex-row flex-wrap items-center gap-1.5">
                  {Object.keys(archiveDrafts()).sort().map((path) => (
                    <Button
                      class={`h-7 px-2 items-center justify-center rounded-md ${selectedArchive() === path ? "bg-accent" : "border border-border"}`}
                      accessibilityLabel={path}
                      onPress={() => selectedArchive.set(path)}
                    >
                      <Text class="text-xs text-foreground">{path}</Text>
                    </Button>
                  ))}
                </View>
              ) : (
                <Text class="text-xs text-muted-foreground">{t("No archive notes yet. Add a note or run memory consolidation.")}</Text>
              )}
              {selectedArchive() ? (
                <View class="gap-2">
                  <Input
                    multiline
                    value={archiveDrafts()[selectedArchive()!] ?? ""}
                    onChange={(e) => {
                      const path = selectedArchive();
                      if (!path) return;
                      archiveDrafts.set({ ...archiveDrafts(), [path]: e.value });
                      memoryDirty.set(true);
                    }}
                    accessibilityLabel={t("Archive note content")}
                    class="w-full h-[140px] text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent self-start"
                    accessibilityLabel={t("Delete note")}
                    onPress={() => {
                      const path = selectedArchive();
                      if (!path) return;
                      const next = { ...archiveDrafts() };
                      delete next[path];
                      archiveDrafts.set(next);
                      selectedArchive.set(Object.keys(next).sort()[0] ?? null);
                      memoryDirty.set(true);
                    }}
                  >
                    <Icon name="trash-2" size={14} />
                    <Text class="text-sm text-foreground">{t("Delete note")}</Text>
                  </Button>
                </View>
              ) : null}
              <View class="flex-row items-center gap-2">
                <View class="flex-1">
                  <DraftInput
                    value={newArchiveName()}
                    onChange={(v) => newArchiveName.set(v)}
                    placeholder="notes.md"
                    accessibilityLabel={t("Archive note name")}
                  />
                </View>
                <Button
                  class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Add note")}
                  onPress={() => {
                    const name = newArchiveName().trim();
                    if (!isValidBotMemoryFilePath(name)) {
                      memoryError.set(t("Invalid archive note name."));
                      return;
                    }
                    if (archiveDrafts()[name] !== undefined) {
                      memoryError.set(t("An archive note with that name already exists."));
                      return;
                    }
                    archiveDrafts.set({ ...archiveDrafts(), [name]: "" });
                    selectedArchive.set(name);
                    newArchiveName.set("");
                    memoryError.set("");
                    memoryDirty.set(true);
                  }}
                >
                  <Text class="text-sm text-foreground">{t("Add note")}</Text>
                </Button>
              </View>
            </View>
            {memoryError() ? (
              <Text class="text-xs text-red-600">{memoryError()}</Text>
            ) : null}
            <Text class="text-xs text-muted-foreground">
              {t("Saving writes SOUL.md, MEMORY.md and the archive notes into the bot folder.")}
            </Text>
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => memorySlug.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={() => saveMemoryEditor()}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};
const renderThreads = () => {
  const td = (): ThreadDefaults => props.threadDefaults;
  const setTd = (patch: Partial<ThreadDefaults>) => props.onThreadDefaultsChange(patch);
  const snoozePresetId = (preset: SnoozePresetSetting) =>
    preset.kind === "after" ? "after:" + String(preset.minutes) : "at:" + preset.day + ":" + preset.time;
  const setSnoozePreset = (idx: number, preset: SnoozePresetSetting) => {
    const list = [...td().snoozePresets];
    list[idx] = preset;
    setTd({ snoozePresets: list });
  };
  const addSnoozePreset = () => {
    const list = td().snoozePresets;
    if (list.length >= 8) return;
    const used = new Set(list.map(snoozePresetId));
    const candidates: SnoozePresetSetting[] = [
      ...DEFAULT_SNOOZE_PRESETS,
      { kind: "after", minutes: 30 },
      { kind: "at", day: "saturday", time: "09:00" },
      { kind: "after", minutes: 1440 },
    ];
    const next = candidates.find((c) => !used.has(snoozePresetId(c))) ?? {
      kind: "after" as const,
      minutes: 60,
    };
    setTd({ snoozePresets: [...list, next] });
  };
  const removeSnoozePreset = (idx: number) =>
    setTd({ snoozePresets: td().snoozePresets.filter((_, i) => i !== idx) });
  const snoozeWhenOptions = [
    { value: "after", label: t("In") },
    { value: "today", label: t("Today") },
    { value: "tomorrow", label: t("Tomorrow") },
    { value: "monday", label: t("Monday") },
    { value: "tuesday", label: t("Tuesday") },
    { value: "wednesday", label: t("Wednesday") },
    { value: "thursday", label: t("Thursday") },
    { value: "friday", label: t("Friday") },
    { value: "saturday", label: t("Saturday") },
    { value: "sunday", label: t("Sunday") },
  ];
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("New projects")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Add project base directory")}
            description={t("Leave empty to use \"~/\" when the Add Project browser opens.")}
          >
            <DraftInput
              value={td().addProjectBaseDirectory}
              onChange={(v) => setTd({ addProjectBaseDirectory: v })}
              placeholder="~/"
              accessibilityLabel={t("Add project base directory")}
            />
          </SettingRow>
          <SettingRow
            label={t("Clone into host folders")}
            description={t("Clones go to github.com/owner/repo under the folder above, like ghq.")}
          >
            <SettingsSwitch
              checked={td().ghqCloneLayout}
              label={t("Clone into host folders")}
              onChange={(v) => setTd({ ghqCloneLayout: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("New threads")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Model")}
            description={t("Default model for new threads. Projects can override it.")}
          >
            <ModelSelect
              catalog={props.catalog}
              value={td().model}
              noneLabel={t("App default")}
              accessibilityLabel={t("Model")}
              onChange={(sel) => setTd({ model: sel })}
            />
          </SettingRow>
          <SettingRow
            label={t("Fallback model")}
            description={t(
              "Used for new threads when the default model's provider is out of usage.",
            )}
          >
            <ModelSelect
              catalog={props.catalog}
              value={td().fallbackModel}
              noneLabel={t("None")}
              accessibilityLabel={t("Fallback model")}
              onChange={(sel) => setTd({ fallbackModel: sel })}
            />
          </SettingRow>
          <SettingRow
            label={t("Default permissions")}
            description={t("Default permissions for new threads. Projects can override them.")}
          >
            <MiniSelect
              value={td().permissionMode ?? "__none"}
              options={[
                { value: "__none", label: t("App default") },
                ...(["supervised", "auto-edits", "full"] as PermissionMode[]).map((m) => ({
                  value: m,
                  label: t(PERMISSION_MODE_LABELS[m]),
                })),
              ]}
              accessibilityLabel={t("Default permissions")}
              onChange={(v) =>
                setTd({ permissionMode: v === "__none" ? null : (v as PermissionMode) })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Workspace")}
            description={t(
              "Where new threads start. Projects and their t3.json can override it.",
            )}
          >
            <MiniSelect
              value={td().envMode}
              options={[
                { value: "local", label: t("Local") },
                { value: "worktree", label: t("Worktree") },
              ]}
              accessibilityLabel={t("Default workspace")}
              onChange={(v) => setTd({ envMode: v === "worktree" ? "worktree" : "local" })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Usage limits")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Resume after usage limits")}
            description={t(
              "Automatically resume threads when their usage limits reset. You can cancel auto-resume in each thread.",
            )}
          >
            <SettingsSwitch
              checked={td().autoResumeLimitedThreads}
              label={t("Resume after usage limits")}
              onChange={(v) => setTd({ autoResumeLimitedThreads: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Snooze until limits reset")}
            description={t(
              "Snooze threads until their usage limits reset. Enable auto-resume to continue the agent after the reset.",
            )}
          >
            <SettingsSwitch
              checked={td().snoozeLimitedThreads}
              label={t("Snooze until limits reset")}
              onChange={(v) => setTd({ snoozeLimitedThreads: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Auto-settle")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Auto-settle merged threads")}
            description={t(
              "Settle a thread when its pull request merges. Closed pull requests still settle automatically.",
            )}
          >
            <SettingsSwitch
              checked={td().sidebarAutoSettleOnMerge}
              label={t("Auto-settle merged threads")}
              onChange={(v) => setTd({ sidebarAutoSettleOnMerge: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Auto-settle inactive threads")}
            description={t("Sidebar threads with no activity for this long settle automatically.")}
          >
            <SettingsSwitch
              checked={td().sidebarAutoSettleAfterDays !== null}
              label={t("Auto-settle inactive threads")}
              onChange={(v) => setTd({ sidebarAutoSettleAfterDays: v ? 7 : null })}
            />
          </SettingRow>
          {td().sidebarAutoSettleAfterDays !== null ? (
            <SettingRow
              label={t("Days of inactivity before auto-settle")}
              description={t("Any new activity un-settles a thread automatically.")}
            >
              <RetentionInput
                label={t("Days of inactivity before auto-settle")}
                value={td().sidebarAutoSettleAfterDays}
                min={1}
                onChange={(n) => setTd({ sidebarAutoSettleAfterDays: n })}
              />
            </SettingRow>
          ) : null}
          {td().sidebarAutoSettleAfterDays !== null ? (
            <SettingRow
              label={t("Keep threads with a PR")}
              description={t(
                "Inactivity does not settle threads with a pull request. Merge and close still do.",
              )}
            >
              <SettingsSwitch
                checked={td().sidebarAutoSettleKeepPullRequests}
                label={t("Keep threads with a PR")}
                onChange={(v) => setTd({ sidebarAutoSettleKeepPullRequests: v })}
              />
            </SettingRow>
          ) : null}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Snooze")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Snooze presets")}
            description={t("Wake-up options in the thread menu Snooze submenu.")}
          >
            <View class="gap-2 w-[460px]">
              {td().snoozePresets.map((preset, idx) => {
                const unitFactor =
                  preset.kind === "after"
                    ? preset.minutes % 1440 === 0
                      ? 1440
                      : preset.minutes % 60 === 0
                        ? 60
                        : 1
                    : 1;
                const amount = preset.kind === "after" ? preset.minutes / unitFactor : 1;
                return (
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1">
                      <MiniSelect
                        value={preset.kind === "after" ? "after" : preset.day}
                        options={snoozeWhenOptions}
                        accessibilityLabel={t("Snooze presets")}
                        onChange={(v) =>
                          setSnoozePreset(
                            idx,
                            v === "after"
                              ? { kind: "after", minutes: preset.kind === "after" ? preset.minutes : 60 }
                              : { kind: "at", day: v, time: preset.kind === "at" ? preset.time : "09:00" },
                          )
                        }
                      />
                    </View>
                    {preset.kind === "after" ? (
                      <>
                        <View class="w-[76px]">
                          <DraftInput
                            value={String(amount)}
                            onChange={(v) => {
                              const n = Number(v);
                              if (Number.isInteger(n) && n >= 1) {
                                setSnoozePreset(idx, {
                                  kind: "after",
                                  minutes: Math.min(n * unitFactor, 43200),
                                });
                              }
                            }}
                            accessibilityLabel={t("Minutes")}
                          />
                        </View>
                        <View class="w-[110px]">
                          <MiniSelect
                            value={String(unitFactor)}
                            options={[
                              { value: "1", label: t("minutes") },
                              { value: "60", label: t("hours") },
                              { value: "1440", label: t("days") },
                            ]}
                            accessibilityLabel={t("Snooze presets")}
                            onChange={(v) =>
                              setSnoozePreset(idx, {
                                kind: "after",
                                minutes: Math.min(amount * Number(v), 43200),
                              })
                            }
                          />
                        </View>
                      </>
                    ) : (
                      <View class="w-[110px]">
                        <DraftInput
                          value={preset.time}
                          onChange={(v) => {
                            if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
                              setSnoozePreset(idx, { kind: "at", day: preset.day, time: v });
                            }
                          }}
                          placeholder="09:00"
                          accessibilityLabel={t("Snooze presets")}
                        />
                      </View>
                    )}
                    <Button
                      class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Remove preset")}
                      onPress={() => removeSnoozePreset(idx)}
                    >
                      <Icon name="x" size={14} />
                    </Button>
                  </View>
                );
              })}
              {td().snoozePresets.length < 8 ? (
                <Button
                  class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent self-start"
                  accessibilityLabel={t("Add preset")}
                  onPress={() => addSnoozePreset()}
                >
                  <Icon name="plus" size={14} />
                  <Text class="text-sm text-foreground">{t("Add preset")}</Text>
                </Button>
              ) : null}
            </View>
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Text generation")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Text generation model")}
            description={t(
              "For thread titles and other generated text. Source control has its own setting. Text generators from Providers also appear here.",
            )}
          >
            <ModelSelect
              catalog={props.catalog}
              value={td().textGenerationModel}
              noneLabel={t("App default")}
              accessibilityLabel={t("Text generation model")}
              onChange={(sel) => setTd({ textGenerationModel: sel })}
            />
          </SettingRow>
          <SettingRow
            label={t("Thread title instructions")}
            description={t("Appended to the prompt for new and regenerated thread titles.")}
          >
            <DraftInput
              value={td().titleInstructions}
              onChange={(v) => setTd({ titleInstructions: v })}
              placeholder={t("Keep titles to a few words. Lead with the main subject.")}
              accessibilityLabel={t("Thread title instructions")}
            />
          </SettingRow>
          <SettingRow
            label={t("Response streaming")}
            description={t(
              td().responseStreamingMode === "turn"
                ? "Text appears once the agent finishes its turn."
                : "Each paragraph or code block appears as soon as it is complete.",
            )}
          >
            <MiniSelect
              value={td().responseStreamingMode}
              options={[
                { value: "turn", label: t("Wait for the full response") },
                { value: "paragraph", label: t("Show finished paragraphs") },
              ]}
              accessibilityLabel={t("Response streaming")}
              onChange={(v) =>
                setTd({ responseStreamingMode: v === "turn" ? "turn" : "paragraph" })
              }
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Updates")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Check provider versions")}
            description={t(
              "Check installed provider CLIs for newer available versions and fetch model catalog updates. When off, new models may not appear.",
            )}
          >
            <SettingsSwitch
              checked={td().checkProviderUpdates}
              label={t("Check provider versions")}
              onChange={(v) => setTd({ checkProviderUpdates: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Continue threads after restarts")}
            description={t(
              "Automatically resume interrupted threads after an update, crash, or machine restart on the selected environments.",
            )}
          >
            <SettingsSwitch
              checked={td().continueAfterRestarts}
              label={t("Continue threads after restarts")}
              onChange={(v) => setTd({ continueAfterRestarts: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">
          {t("Background activity")}
        </Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Keep awake while agents work")}
            description={t(
              "Stop the computer from going to sleep while agents are working, and let it sleep once they finish. Closing a laptop lid still puts it to sleep.",
            )}
          >
            <SettingsSwitch
              checked={td().keepAwake}
              label={t("Keep awake while agents work")}
              onChange={(v) => setTd({ keepAwake: v })}
            />
          </SettingRow>
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Usage limits, auto-settle, updates and background settings are stored for now — NSH has no server-side counterparts yet. The fallback model is not enforced when a provider is out of usage.",
        )}
      </Text>
    </View>
  );
};
const renderArchived = () => {
  const archived = props.threads.filter((x) => x.archived);
  const groups: { projectId: string; name: string; threads: Thread[] }[] = [];
  for (const p of props.projects) {
    const ts = archived.filter((x) => x.projectId === p.id);
    if (ts.length) groups.push({ projectId: p.id, name: p.name, threads: ts });
  }
  const orphans = archived.filter(
    (x) => !props.projects.some((p) => p.id === x.projectId),
  );
  if (orphans.length) groups.push({ projectId: "", name: "", threads: orphans });
  return (
    <View class="gap-6">
      {archived.length === 0 ? (
        <View class="border border-border rounded-lg px-4 py-4">
          <Text class="text-sm text-muted-foreground">{t("No archived threads")}</Text>
        </View>
      ) : null}
      {groups.map((g) => (
        <View class="gap-3">
          {g.name ? (
            <Text class="text-base font-semibold text-foreground">{g.name}</Text>
          ) : null}
          <View class="border border-border rounded-lg px-4">
            {g.threads.map((x, idx) => (
              <View
                class={`flex-row items-center gap-2 py-3 ${idx === 0 ? "" : "border-t border-border/60"}`}
              >
                <View class="flex-1 gap-0.5">
                  <Text class="text-sm text-foreground">{x.title}</Text>
                  <Text class="text-xs text-muted-foreground">{x.updatedAt}</Text>
                </View>
                <Button
                  class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Unarchive")}
                  onPress={() => props.onUnarchiveThread(x.id)}
                >
                  <Text class="text-sm text-foreground">{t("Unarchive")}</Text>
                </Button>
                <Button
                  class="h-8 px-2.5 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={
                    deleteArmedId() === x.id ? t("Confirm delete") : t("Delete")
                  }
                  onPress={() => {
                    if (deleteArmedId() === x.id) {
                      deleteArmedId.set(null);
                      props.onDeleteThread(x.id);
                    } else {
                      deleteArmedId.set(x.id);
                    }
                  }}
                >
                  <Text
                    class={`text-sm ${deleteArmedId() === x.id ? "text-red-600 font-medium" : "text-foreground"}`}
                  >
                    {deleteArmedId() === x.id ? t("Confirm delete") : t("Delete")}
                  </Text>
                </Button>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};
const renderSourceControl = () => {
  const setSc = (patch: Partial<SourceControlSettings>) =>
    props.onSourceControlChange(patch);
  const styleDesc =
    props.sourceControl.writingStyleMode === "conventional_commits"
      ? t("Conventional Commit prefixes, with short pull request titles and descriptions.")
      : props.sourceControl.writingStyleMode === "custom"
        ? t("Your instructions shape commit messages and pull request titles and descriptions.")
        : t("Commit messages and pull request titles and descriptions match each project's history.");
  const firstSelection = (): ModelSelection | null => {
    for (const p of props.catalog?.providers ?? []) {
      if (p.id === "replay") continue;
      const m = p.models[0];
      if (m) return { providerID: p.id, modelID: m.id, label: m.label };
    }
    return null;
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Version Control")}
          </Text>
          <Button
            class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Refresh")}
            onPress={() => scProbes.set({})}
          >
            <Text class="text-sm text-foreground">{t("Refresh")}</Text>
          </Button>
        </View>
        <View class="border border-border rounded-lg px-4">
          {SOURCE_CONTROL_PROVIDERS.map((sp, idx) => {
            const pr = sp.bin ? scProbes()[sp.kind] : undefined;
            const status = !sp.bin
              ? t("Not checked")
              : !pr
                ? ""
                : !pr.path
                  ? t("Not installed")
                  : pr.authenticated
                    ? t("Authenticated")
                    : pr.authenticated === false
                      ? t("Not authenticated")
                      : t("Status unknown");
            return (
              <SettingRow
                first={idx === 0}
                label={sp.label}
                description={status || sp.bin || ""}
              >
                <SettingsSwitch
                  checked={isSourceControlProviderOffered(props.sourceControl.offeredProviders, sp.kind)}
                  label={sp.label}
                  onChange={(v) =>
                    setSc({ offeredProviders: { ...props.sourceControl.offeredProviders, [sp.kind]: v } })
                  }
                />
              </SettingRow>
            );
          })}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">
          {t("Commits & pull requests")}
        </Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Commit and pull request writing")}
            description={styleDesc}
          >
            <MiniSelect
              value={props.sourceControl.writingStyleMode}
              options={[
                { value: "repo_conventions", label: t("Repository conventions") },
                { value: "conventional_commits", label: t("Conventional Commits") },
                { value: "custom", label: t("Custom instructions") },
              ]}
              accessibilityLabel={t("Commit and pull request writing")}
              onChange={(v) =>
                setSc({
                  writingStyleMode:
                    v === "conventional_commits" || v === "custom" ? v : "repo_conventions",
                })
              }
            />
          </SettingRow>
          {props.sourceControl.writingStyleMode === "custom" ? (
            <SettingRow
              label={t("Custom instructions")}
              description={t(
                "Your instructions shape commit messages and pull request titles and descriptions.",
              )}
            >
                            <DraftInput
                value={props.sourceControl.writingStyleCustom}
                onChange={(v) => setSc({ writingStyleCustom: v })}
                accessibilityLabel={t("Custom instructions")}
                placeholder={t("Write the instructions each selected environment should use.")}
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("Review guides")}
            description={t(
              "Add a Guide tab to pull requests. An agent explains the changes and points out decisions that need review.",
            )}
          >
            <SettingsSwitch
              checked={props.sourceControl.reviewGuidesEnabled}
              label={t("Review guides")}
              onChange={(v) => setSc({ reviewGuidesEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Use a separate review guide model")}
            description={t(
              "Must be a coding agent: it reads the pull request over many steps. Off uses the writer model, or Codex or Claude if that model is a text generator.",
            )}
          >
            <SettingsSwitch
              checked={props.sourceControl.reviewGuideModel !== null}
              label={t("Use a separate review guide model")}
              onChange={(v) => setSc({ reviewGuideModel: v ? firstSelection() : null })}
            />
          </SettingRow>
          {props.sourceControl.reviewGuideModel ? (
            <SettingRow
              label={t("Review guide model")}
              description={t("Model that writes pull request review guides.")}
            >
              <ModelSelect
                catalog={props.catalog}
                value={props.sourceControl.reviewGuideModel}
                accessibilityLabel={t("Review guide model")}
                onChange={(sel) => setSc({ reviewGuideModel: sel ?? firstSelection() })}
              />
            </SettingRow>
          ) : null}
          {props.sourceControl.reviewGuidesEnabled ? (
            <SettingRow
              label={t("Review guide instructions")}
              description={t(
                "Your preferences for review guides: what to show first, dwell on, or skip. The guide's format and coverage stay the same.",
              )}
            >
                            <DraftInput
                value={props.sourceControl.reviewGuideInstructions}
                onChange={(v) => setSc({ reviewGuideInstructions: v })}
                accessibilityLabel={t("Review guide instructions")}
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("Follow pull request templates")}
            description={t("Use the repository's pull request template when it has one.")}
          >
            <SettingsSwitch
              checked={props.sourceControl.followChangeRequestTemplates}
              label={t("Follow pull request templates")}
              onChange={(v) => setSc({ followChangeRequestTemplates: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Use a separate source control writer model")}
            description={t(
              "Model for commit messages, pull request text, and branch or bookmark names. When disabled, use the text generation model configured for this environment.",
            )}
          >
            <SettingsSwitch
              checked={props.sourceControl.writerModel !== null}
              label={t("Use a separate source control writer model")}
              onChange={(v) => setSc({ writerModel: v ? firstSelection() : null })}
            />
          </SettingRow>
          {props.sourceControl.writerModel ? (
            <SettingRow
              label={t("Source control writer model")}
              description={t("Model for commit messages, pull request text, and branch names.")}
            >
              <ModelSelect
                catalog={props.catalog}
                value={props.sourceControl.writerModel}
                accessibilityLabel={t("Source control writer model")}
                onChange={(sel) => setSc({ writerModel: sel ?? firstSelection() })}
              />
            </SettingRow>
          ) : null}
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Provider sign-in probes run on this device. Commit/PR writing and review guides are stored for now — NSH has no source-control generation surface yet.",
        )}
      </Text>
    </View>
  );
};
const renderWorktrees = () => {
  const setWt = (patch: Partial<WorktreeSettings>) => props.onWorktreeChange(patch);
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Creation")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Worktree location")}
            description={t(
              "Folder where new worktrees are created, on any drive, such as D:\\worktrees or ~/worktrees. Existing worktrees stay where they are. Leave empty to use the T3 home folder.",
            )}
          >
                        <DraftInput
              value={props.worktree.worktreesDirectory}
              onChange={(v) => setWt({ worktreesDirectory: v })}
              accessibilityLabel={t("Worktree location")}
              placeholder={t("Default")}
            />
          </SettingRow>
          <SettingRow
            label={t("Start new worktrees from remote by default")}
            description={t(
              "Uses the latest commit of the base branch's tracked remote branch, even if its name differs. Otherwise uses the same-named branch on origin. Uses your local branch if that remote branch is missing.",
            )}
          >
            <SettingsSwitch
              checked={props.worktree.startFromOrigin}
              label={t("Start new worktrees from remote by default")}
              onChange={(v) => setWt({ startFromOrigin: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Worktree submodules")}
            description={t(
              "How new worktrees populate git submodules. Projects and their t3.json can override it.",
            )}
          >
            <MiniSelect
              value={props.worktree.submodules ?? "__inherit"}
              options={submodulesOptions(true)}
              accessibilityLabel={t("Worktree submodules")}
              onChange={(v) =>
                setWt({
                  submodules:
                    v === "recursive" || v === "top-level" || v === "none" ? v : null,
                })
              }
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Branches")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Worktree branch naming")}
            description={
              props.worktree.branchNamingMode === "semantic"
                ? t(
                    "The model chooses a prefix that describes the work, such as feat/add-search, fix/login-timeout, or refactor/auth.",
                  )
                : t("Choose how new worktree branches are named from your first message.")
            }
          >
            <MiniSelect
              value={props.worktree.branchNamingMode}
              options={[
                { value: "static", label: t("Static prefix") },
                { value: "semantic", label: t("Semantic prefix") },
                { value: "custom", label: t("Custom instructions") },
              ]}
              accessibilityLabel={t("Worktree branch naming")}
              onChange={(v) =>
                setWt({
                  branchNamingMode:
                    v === "semantic" || v === "custom" ? v : "static",
                })
              }
            />
          </SettingRow>
          {props.worktree.branchNamingMode === "static" ? (
            <SettingRow
              label={t("Branch prefix")}
              description={t(
                "For example, t3 or t3/ produces t3/add-search. Leave empty for no prefix.",
              )}
            >
                            <DraftInput
                value={props.worktree.branchNamePrefix}
                onChange={(v) => setWt({ branchNamePrefix: v })}
                accessibilityLabel={t("Branch prefix")}
                placeholder={t("No prefix")}
              />
            </SettingRow>
          ) : null}
          {props.worktree.branchNamingMode === "custom" ? (
            <SettingRow
              label={t("Branch naming instructions")}
              description={t(
                "Appended to the naming prompt. The model returns the complete branch name; no prefix or suffix is added.",
              )}
            >
                            <DraftInput
                value={props.worktree.branchNameInstructions}
                onChange={(v) => setWt({ branchNameInstructions: v })}
                accessibilityLabel={t("Branch naming instructions")}
                placeholder={t("Use julius/ followed by the issue ID and a short description.")}
              />
            </SettingRow>
          ) : null}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Cleanup")}</Text>
        {cleanupRows(props.worktree.cleanup, (patch) => setWt({ cleanup: { ...props.worktree.cleanup, ...patch } }), true)}
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Worktree creation and cleanup rules are stored for now — NSH does not create worktrees yet.",
        )}
      </Text>
    </View>
  );
};
// Projects / Source control / Worktrees pages (single-device collapse of the
// original scoped panels; sources cited in persistence.ts).
const projId = signal("");
const editActionId = signal<string | null>(null);
const scProbes = signal<Record<string, ProviderProbe>>({});
effect(() => {
  if (!projId() && props.projects.length) projId.set(props.projects[0].id);
});
effect(() => {
  if (section() !== "source-control") return;
  for (const kind of ["github", "gitlab"]) {
    if (scProbes()[kind]) continue;
    void probeProviderBinary(kind, "", [])
      .then((pr) => scProbes.set({ ...scProbes(), [kind]: pr }))
      .catch(() =>
        scProbes.set({
          ...scProbes(),
          [kind]: { path: null, version: null, authenticated: null, authDetail: null },
        }),
      );
  }
});
const pd = (): ProjectDefaults =>
  props.projectSettings[projId()] ?? defaultProjectDefaults();
const setPd = (patch: Partial<ProjectDefaults>) =>
  props.onProjectChange(projId(), patch);
const cleanupRows = (
  rules: WorktreeCleanupRules,
  update: (patch: Partial<WorktreeCleanupRules>) => void,
  first: boolean,
) => (
  <View class="border border-border rounded-lg px-4">
    <SettingRow
      first={first}
      label={t("Delete worktrees with deleted threads")}
      description={t(
        "Remove unused worktrees when active or archived threads are deleted. Worktrees with local changes are kept.",
      )}
    >
      <SettingsSwitch
        checked={rules.onDelete}
        label={t("Delete worktrees with deleted threads")}
        onChange={(v) => update({ onDelete: v })}
      />
    </SettingRow>
    <SettingRow
      label={t("Delete merged worktrees")}
      description={t(
        "Remove worktrees whose pull request is merged and whose commits are included in the default branch.",
      )}
    >
      <SettingsSwitch
        checked={rules.onMerge}
        label={t("Delete merged worktrees")}
        onChange={(v) => update({ onMerge: v })}
      />
    </SettingRow>
    <SettingRow
      label={t("Delete inactive worktrees")}
      description={t(
        "Remove worktrees after their threads have been inactive for this many days. Branches and thread history are kept.",
      )}
    >
      <RetentionInput
        label={t("Delete inactive worktrees")}
        value={rules.afterDays}
        min={1}
        onChange={(n) => update({ afterDays: n })}
      />
    </SettingRow>
    <SettingRow
      label={t("Delete settled worktrees")}
      description={t(
        "Remove worktrees this many days after their thread settles. Set 0 days to remove them at the next cleanup. Branches and thread history are kept.",
      )}
    >
      <RetentionInput
        label={t("Delete settled worktrees")}
        value={rules.settledAfterDays}
        min={0}
        onChange={(n) => update({ settledAfterDays: n })}
      />
    </SettingRow>
    <SettingRow
      label={t("Delete unchanged worktrees")}
      description={t("Remove worktrees with no commits beyond the default branch.")}
    >
      <SettingsSwitch
        checked={rules.unchanged}
        label={t("Delete unchanged worktrees")}
        onChange={(v) => update({ unchanged: v })}
      />
    </SettingRow>
    <SettingRow
      label={t("Keep worktrees with local changes")}
      description={t(
        rules.keepWhen === "any-local-files"
          ? "Includes ignored files, except node_modules."
          : rules.keepWhen === "tracked-changes"
            ? "Deletes untracked and ignored files, including .env."
            : "Keeps edits and untracked files. Deletes ignored files, including .env.",
      )}
    >
      <MiniSelect
        value={rules.keepWhen}
        options={[
          { value: "any-local-files", label: t("Any local files") },
          { value: "uncommitted-changes", label: t("Uncommitted changes") },
          { value: "tracked-changes", label: t("Edited tracked files") },
        ]}
        accessibilityLabel={t("Keep worktrees with local changes")}
        onChange={(v) => update({ keepWhen: v as WorktreeCleanupRules["keepWhen"] })}
      />
    </SettingRow>
  </View>
);
const submodulesOptions = (allowInherit: boolean) => [
  ...(allowInherit ? [{ value: "__inherit", label: t("Inherit") }] : []),
  { value: "recursive", label: t("Recursive") },
  { value: "top-level", label: t("Top level only") },
  { value: "none", label: t("Skip") },
];
const renderProjects = () => {
  const editAct = () => pd().actions.find((a) => a.id === editActionId()) ?? null;
  return (
    <View class="gap-6">
      <View class="flex-row flex-wrap gap-2">
        {props.projects.map((p) => (
          <Button
            class={`h-8 px-3 items-center rounded-md border ${projId() === p.id ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}
            accessibilityLabel={p.name}
            onPress={() => {
              projId.set(p.id);
              editActionId.set(null);
            }}
          >
            <Text class="text-sm text-foreground">{p.name}</Text>
          </Button>
        ))}
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("New threads")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Model")}
            description={t("Model for new threads in this project.")}
          >
            <ModelSelect
              catalog={props.catalog}
              value={pd().model}
              noneLabel={t("App default")}
              accessibilityLabel={t("Model")}
              onChange={(sel) => setPd({ model: sel })}
            />
          </SettingRow>
          <SettingRow
            label={t("Default permissions")}
            description={t("Permissions for new threads in this project.")}
          >
            <MiniSelect
              value={pd().permissionMode ?? "__none"}
              options={[
                { value: "__none", label: t("App default") },
                ...(["supervised", "auto-edits", "full"] as PermissionMode[]).map((m) => ({
                  value: m,
                  label: t(PERMISSION_MODE_LABELS[m]),
                })),
              ]}
              accessibilityLabel={t("Default permissions")}
              onChange={(v) =>
                setPd({ permissionMode: v === "__none" ? null : (v as PermissionMode) })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Workspace")}
            description={t("Where new threads in this project start.")}
          >
            <MiniSelect
              value={pd().envMode ?? "__inherit"}
              options={[
                { value: "__inherit", label: t("Inherit") },
                { value: "local", label: t("Local") },
                { value: "worktree", label: t("Worktree") },
              ]}
              accessibilityLabel={t("Default workspace")}
              onChange={(v) =>
                setPd({
                  envMode: v === "worktree" || v === "local" ? v : null,
                })
              }
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Repositories")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Automatically pull")}
            description={t(
              "Keeps this project's default branch current when the checkout has no local changes or commits.",
            )}
          >
            <SettingsSwitch
              checked={pd().autoPull}
              label={t("Automatically pull")}
              onChange={(v) => setPd({ autoPull: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Remove agent credits when merging")}
            description={t(
              "Remove recognized agent credit lines from merge and squash messages on hosts that support it, keeping human co-authors. Includes auto-merge. Excludes merge queues, stack merges, and existing commits.",
            )}
          >
            <SettingsSwitch
              checked={pd().removeAgentCredits}
              label={t("Remove agent credits when merging")}
              onChange={(v) => setPd({ removeAgentCredits: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Default pull request merge method")}
            description={t("Pull requests in this project start with this method.")}
          >
            <MiniSelect
              value={pd().prMergeMethod ?? "__last"}
              options={[
                { value: "__last", label: t("Last selected") },
                { value: "merge", label: t("Merge") },
                { value: "squash", label: t("Squash and merge") },
                { value: "rebase", label: t("Rebase and merge") },
              ]}
              accessibilityLabel={t("Default pull request merge method")}
              onChange={(v) =>
                setPd({
                  prMergeMethod:
                    v === "merge" || v === "squash" || v === "rebase" ? v : null,
                })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Worktree submodules")}
            description={t("How new worktrees in this project populate git submodules.")}
          >
            <MiniSelect
              value={pd().worktreeSubmodules ?? "__inherit"}
              options={submodulesOptions(true)}
              accessibilityLabel={t("Worktree submodules")}
              onChange={(v) =>
                setPd({
                  worktreeSubmodules:
                    v === "recursive" || v === "top-level" || v === "none" ? v : null,
                })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Automatic worktree cleanup")}
            description={t(
              pd().worktreeCleanupMode === "off"
                ? "Keep this project's worktrees until you delete them manually."
                : pd().worktreeCleanupMode === "custom"
                  ? "Use these rules for this project."
                  : "Use each machine's worktree cleanup settings.",
            )}
          >
            <MiniSelect
              value={pd().worktreeCleanupMode}
              options={[
                { value: "inherit", label: t("Inherit") },
                { value: "off", label: t("Off") },
                { value: "custom", label: t("Custom") },
              ]}
              accessibilityLabel={t("Automatic worktree cleanup")}
              onChange={(v) =>
                setPd({
                  worktreeCleanupMode:
                    v === "off" || v === "custom" ? v : "inherit",
                })
              }
            />
          </SettingRow>
        </View>
        {pd().worktreeCleanupMode === "custom"
          ? cleanupRows(
              pd().worktreeCleanupRules,
              (patch) =>
                setPd({
                  worktreeCleanupRules: { ...pd().worktreeCleanupRules, ...patch },
                }),
              false,
            )
          : null}
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Actions")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Actions")}
            description={t("Commands that run in this project's checkout.")}
          >
            <View class="flex-row justify-end">
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Add action")}
                onPress={() => {
                  const id = `a-${Date.now()}`;
                  setPd({ actions: [...pd().actions, { id, name: "", command: "" }] });
                  editActionId.set(id);
                }}
              >
                <Text class="text-sm text-foreground">{t("Add action")}</Text>
              </Button>
            </View>
          </SettingRow>
          {pd().actions.map((a) => (
            <View class="flex-row items-center gap-2 py-2.5 border-t border-border/60">
              <Button
                class="flex-1 items-start"
                accessibilityLabel={a.name || t("Untitled action")}
                onPress={() => editActionId.set(a.id)}
              >
                <Text class="text-sm text-foreground">{a.name || t("Untitled action")}</Text>
                <Text class="text-xs text-muted-foreground">{a.command}</Text>
              </Button>
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Run")}
                onPress={() => props.onRunProjectAction(projId(), a)}
              >
                <Text class="text-sm text-foreground">{t("Run")}</Text>
              </Button>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Delete")}
                onPress={() => {
                  setPd({ actions: pd().actions.filter((x) => x.id !== a.id) });
                  if (editActionId() === a.id) editActionId.set(null);
                }}
              >
                <Icon name="x" size={14} />
              </Button>
            </View>
          ))}
          {editAct() ? (
            <View class="gap-2 py-3 border-t border-border/60">
                            <DraftInput
                value={editAct()!.name}
                onChange={(v) =>
                  setPd({
                    actions: pd().actions.map((x) =>
                      x.id === editAct()!.id ? { ...x, name: v } : x,
                    ),
                  })}
                accessibilityLabel={t("Name")}
                placeholder={t("Name")}
              />
                            <DraftInput
                value={editAct()!.command}
                onChange={(v) =>
                  setPd({
                    actions: pd().actions.map((x) =>
                      x.id === editAct()!.id ? { ...x, command: v } : x,
                    ),
                  })}
                accessibilityLabel={t("Command")}
                placeholder={t("Command")}
              />
            </View>
          ) : null}
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Automatically pull, agent-credit removal and merge method are stored for now — NSH has no pull or pull-request surface yet.",
        )}
      </Text>
    </View>
  );
};
  return (
    <View class="flex-1">
      <View class="w-full max-w-[960px] self-center px-6 pt-4 pb-3">
        <View class="flex-row items-center gap-2">
            <Text class="text-sm text-muted-foreground">{t("Settings")}</Text>
            <Text class="text-sm text-muted-foreground">/</Text>
            <Text class="flex-1 text-sm font-medium text-foreground">
              {activeLabel()}
            </Text>
            {section() === "general" ? (
              <Button
                class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
                accessibilityLabel={t("Restore device defaults")}
                onPress={props.onRestoreDefaults}
              >
                <Icon name="rotate-ccw" size={13} />
                <Text class="text-xs text-foreground">{t("Restore device defaults")}</Text>
              </Button>
            ) : null}
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Close settings")}
              onPress={props.onClose}
            >
              <Icon name="x" size={16} />
            </Button>
        </View>
      </View>
      <Scroll class="flex-1">
        <View class="w-full max-w-[960px] self-center px-6 pb-4 gap-6">
          {section() === "general" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Notifications")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Thread notifications")}
                    description={
                      permMsg() ??
                      t(
                        "System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while the app is open.",
                      )
                    }
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      listClass="max-h-[320px]"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {t(NOTIFICATION_MODE_KEYS[props.general.notificationMode])}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.notificationMode}
                      onChange={async (e) => {
                        const v = e.value as NotificationMode | null;
                        if (!v) return;
                        permMsg.set(null);
                        if (v === "notifications" || v === "notifications-and-sound") {
                          let perm = "unavailable";
                          try {
                            perm = await Notifications.requestPermission();
                          } catch {}
                          if (perm !== "granted") {
                            permMsg.set(
                              perm === "denied"
                                ? t(
                                    "Allow notifications in your system settings, then choose this option again. Sound only is still available.",
                                  )
                                : t(
                                    "Notifications are unavailable on this platform. Sound only is still available.",
                                  ),
                            );
                            return;
                          }
                        }
                        props.onGeneralChange({ notificationMode: v });
                      }}
                      items={(
                        Object.keys(NOTIFICATION_MODE_KEYS) as NotificationMode[]
                      ).map((m) => ({ value: m, title: t(NOTIFICATION_MODE_KEYS[m]) }))}
                      accessibilityLabel={t("Thread notifications")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("In-app notifications")}
                    description={t(
                      "Show a toast when another thread finishes, fails, or needs input or approval while this app has focus.",
                    )}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.inAppNotificationsEnabled}
                        accessibilityLabel={t("In-app notifications")}
                        onChange={(e) =>
                          props.onGeneralChange({
                            inAppNotificationsEnabled: e.checked,
                          })
                        }
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Sidebar")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Project grouping")}
                    description={t(
                      "Combine matching repositories across environments.",
                    )}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.sidebarProjectGroupingMode !== "separate"}
                        accessibilityLabel={t("Project grouping")}
                        onChange={(e) =>
                          props.onGeneralChange({
                            sidebarProjectGroupingMode: e.checked
                              ? "repository"
                              : "separate",
                          })
                        }
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Navigation entries")}
                    description={t(
                      "Choose which links appear in the sidebar. Settings always stays visible. Saved on this device.",
                    )}
                  >
                    <View class="flex-row items-center gap-1.5">
                      {(
                        [
                          ["pullRequests", t("Pull requests")],
                          ["issues", t("Issues")],
                          ["usage", t("Usage")],
                        ] as [keyof NavigationEntries, string][]
                      ).map(([key, label]) => (
                        <Button
                          class={`h-7 px-2 items-center justify-center rounded-full ${props.general.navigationEntries[key] ? "bg-primary" : "border border-border"}`}
                          accessibilityLabel={label}
                          onPress={() =>
                            props.onGeneralChange({
                              navigationEntries: {
                                ...props.general.navigationEntries,
                                [key]: !props.general.navigationEntries[key],
                              },
                            })
                          }
                        >
                          <Text class={`text-xs ${props.general.navigationEntries[key] ? "text-primary-foreground" : "text-foreground"}`}>
                            {label}
                          </Text>
                        </Button>
                      ))}
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Project order")}
                    description={t(
                      "Order of projects in the sidebar project picker and command palette.",
                    )}
                  >
                    <MiniSelect
                      value={props.general.sidebarProjectSortOrder}
                      options={[
                        { value: "updated_at", label: t("Last user message") },
                        { value: "created_at", label: t("Created") },
                        { value: "manual", label: t("Manual") },
                      ]}
                      accessibilityLabel={t("Project order")}
                      onChange={(v) =>
                        props.onGeneralChange({
                          sidebarProjectSortOrder:
                            v === "created_at" || v === "manual" ? v : "updated_at",
                        })
                      }
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Working section")}
                    description={t(
                      "Fold working and monitoring threads into a Working section. They return to the top of the inbox when they need you.",
                    )}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.sidebarWorkingShelfEnabled}
                        accessibilityLabel={t("Working section")}
                        onChange={(e) => props.onGeneralChange({ sidebarWorkingShelfEnabled: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Confirmations")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Delete confirmation")}
                    description={t("Ask before deleting a thread and its chat history.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadDelete}
                        accessibilityLabel={t("Delete confirmation")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadDelete: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Archive confirmation")}
                    description={t("Ask before archiving a thread.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadArchive}
                        accessibilityLabel={t("Archive confirmation")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadArchive: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Unpin confirmation")}
                    description={t("Ask before unpinning a thread from the pinned section.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadUnpin}
                        accessibilityLabel={t("Unpin confirmation")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadUnpin: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {props.language ? t("Display") : t("Display")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={props.language ? t("Language") : t("Language")}
                    description={t(
                      "System default follows your browser or OS language.",
                    )}
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      listClass="max-h-[320px]"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {props.language === SYSTEM_LANGUAGE
                              ? t("System")
                              : nativeLanguageName(props.language)}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.language}
                      onChange={(e) => {
                        if (e.value) props.onLanguageChange(e.value);
                      }}
                      items={[
                        { value: SYSTEM_LANGUAGE, title: t("System") },
                        ...SUPPORTED_LOCALES.map((l) => ({
                          value: l,
                          title: nativeLanguageName(l),
                        })),
                      ]}
                      accessibilityLabel={t("Language")}
                    />
                  </SettingRow>
                </View>
              </View>

            </View>
          ) : section() === "chat" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Composer")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Rich text composer")}
                    description={t("Show formatted Markdown as you type.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.composerRichTextEnabled}
                        accessibilityLabel={t("Rich text composer")}
                        onChange={(e) =>
                          props.onGeneralChange({
                            composerRichTextEnabled: e.checked,
                          })
                        }
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Send shortcut")}
                    description={t(
                      "Choose when Enter sends a prompt or inserts a new line",
                    )}
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      listClass="max-h-[320px]"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {props.general.sendShortcut === "mod-enter"
                              ? t("⌘ + Enter always")
                              : props.general.sendShortcut === "mod-enter-multiline"
                                ? t("⌘ + Enter for multiline prompts")
                                : t("Enter")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.sendShortcut}
                      onChange={(e) => {
                        if (
                          e.value === "enter" ||
                          e.value === "mod-enter" ||
                          e.value === "mod-enter-multiline"
                        ) {
                          props.onGeneralChange({ sendShortcut: e.value });
                        }
                      }}
                      items={[
                        { value: "enter", title: t("Enter") },
                        {
                          value: "mod-enter-multiline",
                          title: t("⌘ + Enter for multiline prompts"),
                        },
                        { value: "mod-enter", title: t("⌘ + Enter always") },
                      ]}
                      accessibilityLabel={t("Send shortcut")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Show skills in slash menu")}
                    description={t(
                      "Also include skills in the / command menu. Skills always appear when you type $.",
                    )}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.showSkillsInSlashMenu}
                        accessibilityLabel={t("Show skills in slash menu")}
                        onChange={(e) =>
                          props.onGeneralChange({
                            showSkillsInSlashMenu: e.checked,
                          })
                        }
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Timestamps")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Timestamp format")}
                    description={t("How message times are shown.")}
                  >
                    <MiniSelect
                      value={props.general.timestampFormat}
                      options={[
                        { value: "locale", label: t("System locale") },
                        { value: "12-hour", label: t("12-hour") },
                        { value: "24-hour", label: t("24-hour") },
                      ]}
                      accessibilityLabel={t("Timestamp format")}
                      onChange={(v) =>
                        props.onGeneralChange({
                          timestampFormat:
                            v === "12-hour" || v === "24-hour" ? v : "locale",
                        })
                      }
                    />
                  </SettingRow>
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Follow-ups")}
                </Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Follow-up behavior")}
                    description={followDesc()}
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      listClass="max-h-[320px]"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {props.general.followUpBehavior === "queue"
                              ? t("Queue")
                              : t("Steer")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.followUpBehavior}
                      onChange={(e) => {
                        if (e.value === "queue" || e.value === "steer") {
                          props.onGeneralChange({
                            followUpBehavior: e.value,
                          });
                        }
                      }}
                      items={[
                        { value: "queue", title: t("Queue") },
                        { value: "steer", title: t("Steer") },
                      ]}
                      accessibilityLabel={t("Follow-up behavior")}
                    />
                  </SettingRow>
                </View>
              </View>
            </View>
          ) : section() === "diffs" ? (
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={t("Diff layout")}
                description={t(
                  "Show diffs stacked or side by side. The toggle in the diff toolbar changes this too.",
                )}
              >
                <Select
                  class="w-full"
                  placement="bottom"
                  align="end"
                  cover={false}
                  popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                  listClass="max-h-[320px]"
                  itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                  trigger={
                    <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                      <Text class="flex-1 text-sm text-foreground">
                        {props.general.diffLayout === "split"
                          ? t("Split")
                          : t("Stacked")}
                      </Text>
                      <Icon name="chevron-down" size={14} />
                    </View>
                  }
                  value={props.general.diffLayout}
                  onChange={(e) => {
                    if (e.value === "stacked" || e.value === "split") {
                      props.onGeneralChange({ diffLayout: e.value });
                    }
                  }}
                  items={[
                    { value: "stacked", title: t("Stacked") },
                    { value: "split", title: t("Split") },
                  ]}
                  accessibilityLabel={t("Diff layout")}
                />
              </SettingRow>
              <SettingRow
                label={t("Hide whitespace changes by default")}
                description={t(
                  "Set whether the diff panel ignores whitespace-only edits by default.",
                )}
              >
                <View class="flex-row justify-end">
                  <Switch
                    trackClass={SWITCH_TRACK}
                    thumbClass={SWITCH_THUMB}
                    checked={props.general.diffIgnoreWhitespace}
                    accessibilityLabel={t("Hide whitespace changes by default")}
                    onChange={(e) =>
                      props.onGeneralChange({
                        diffIgnoreWhitespace: e.checked,
                      })
                    }
                  />
                </View>
              </SettingRow>
              <SettingRow
                label={t("Default diff file state")}
                description={t(
                  "Start with files expanded or collapsed when opening diffs or a pull request's Code tab.",
                )}
              >
                <Select
                  class="w-full"
                  placement="bottom"
                  align="end"
                  cover={false}
                  popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                  listClass="max-h-[320px]"
                  itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                  trigger={
                    <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                      <Text class="flex-1 text-sm text-foreground">
                        {props.general.diffFilesCollapsed
                          ? t("Collapsed")
                          : t("Expanded")}
                      </Text>
                      <Icon name="chevron-down" size={14} />
                    </View>
                  }
                  value={props.general.diffFilesCollapsed ? "collapsed" : "expanded"}
                  onChange={(e) => {
                    if (e.value === "expanded" || e.value === "collapsed") {
                      props.onGeneralChange({
                        diffFilesCollapsed: e.value === "collapsed",
                      });
                    }
                  }}
                  items={[
                    { value: "expanded", title: t("Expanded") },
                    { value: "collapsed", title: t("Collapsed") },
                  ]}
                  accessibilityLabel={t("Default diff file state")}
                />
              </SettingRow>
              <SettingRow label={t("Diff colors")} description="">
                <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                  <SegmentedOption
                    label={t("Red-green")}
                    small
                    selected={props.settings.diffColorScheme === "red-green"}
                    onPress={() => set({ diffColorScheme: "red-green" })}
                  />
                  <SegmentedOption
                    label={t("Blue-orange")}
                    small
                    selected={props.settings.diffColorScheme === "blue-orange"}
                    onPress={() => set({ diffColorScheme: "blue-orange" })}
                  />
                </View>
              </SettingRow>
            </View>
           ) : section() === "providers" ? (
            <View class="gap-3" style={{ position: "relative" }}>
              <View class="flex-row items-center gap-2">
                <Text class="flex-1 text-base font-semibold text-foreground">
                  {t("Providers")}
                </Text>
                <Button
                  class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
                  accessibilityLabel={t("Refresh")}
                  onPress={() => {
                    probes.set({});
                    runProbes();
                  }}
                >
                  <Icon name="rotate-cw" size={13} />
                  <Text class="text-xs text-foreground">{t("Refresh")}</Text>
                </Button>
              </View>
              <View class="flex-row gap-3 items-start">
                <View class="w-[240px] shrink-0 border border-border rounded-lg p-1 gap-0.5 bg-card">
                  {props.providers.map((inst) => (
                    <View class="flex-row items-center gap-1">
                      <Button
                        class={`flex-1 flex-row items-center gap-2.5 rounded-lg px-2 py-2 ${selectedProvider() === inst.id ? "bg-muted" : "hover:bg-accent/60"}`}
                        onPress={() => {
                          selectedProvider.set(inst.id);
                          addingProvider.set(false);
                        }}
                      >
                        <View
                          class="size-7 items-center justify-center rounded-md bg-muted shrink-0"
                          style={inst.accentColor ? { backgroundColor: inst.accentColor } : undefined}
                        >
                          {brandIconName(inst.driver) ? (
                            <Icon
                              name={brandIconName(inst.driver)!}
                              size={16}
                              scheme={
                                props.settings.mode === "system"
                                  ? colorScheme()
                                  : props.settings.mode
                              }
                            />
                          ) : (
                            <Text class="text-[11px] font-bold text-muted-foreground">
                              {inst.displayName.slice(0, 1).toUpperCase()}
                            </Text>
                          )}
                        </View>
                        <View class="flex-1 gap-0.5 min-w-0">
                          <View class="flex-row items-baseline gap-1.5">
                            <Text class="text-sm font-medium text-foreground">
                              {inst.displayName}
                            </Text>
                            {probeOf(inst)?.version ? (
                              <Text class="text-[11px] text-muted-foreground">
                                v{probeOf(inst)!.version}
                              </Text>
                            ) : null}
                          </View>
                          <Text class="text-[11px] text-muted-foreground">
                            {providerStatus(inst)}
                          </Text>
                        </View>
                      </Button>
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={inst.enabled}
                        accessibilityLabel={inst.displayName}
                        onChange={(e) =>
                          updateInstance(inst.id, { enabled: e.checked })
                        }
                      />
                    </View>
                  ))}
                  <Button
                    class="flex-row items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-accent/60"
                    accessibilityLabel={t("Add provider")}
                    onPress={() => {
                      addingProvider.set(true);
                      deleteArmed.set(false);
                    }}
                  >
                    <Icon name="plus" size={14} />
                    <Text class="text-sm text-muted-foreground">
                      {t("Add provider")}
                    </Text>
                  </Button>
                </View>
                <View class="flex-1 min-w-0 gap-3">
                  {selectedInstance() ? (
                    <View class="gap-3">
                      <View class="border border-border rounded-lg px-4">
                        <SettingRow first label={t("Status")} description={providerStatus(selectedInstance()!)}>
                          <Switch
                            trackClass={SWITCH_TRACK}
                            thumbClass={SWITCH_THUMB}
                            checked={selectedInstance()!.enabled}
                            accessibilityLabel={t("Status")}
                            onChange={(e) =>
                              updateInstance(selectedInstance()!.id, { enabled: e.checked })
                            }
                          />
                        </SettingRow>
                        <SettingRow label={t("Display name")} description="">
                          <Input
                            value={selectedInstance()!.displayName}
                            onChange={(e) =>
                              updateInstance(selectedInstance()!.id, { displayName: e.value })
                            }
                            accessibilityLabel={t("Display name")}
                            class="w-full text-sm"
                          />
                        </SettingRow>
                        <SettingRow label={t("Usage access")} description={t("Read its conversation history.")}>
                          <Switch
                            trackClass={SWITCH_TRACK}
                            thumbClass={SWITCH_THUMB}
                            checked={selectedInstance()!.usageAccess === "allowed"}
                            accessibilityLabel={t("Usage access")}
                            onChange={(e) =>
                              updateInstance(selectedInstance()!.id, {
                                usageAccess: e.checked ? "allowed" : "denied",
                              })
                            }
                          />
                        </SettingRow>
                      </View>
                      <Text class="text-base font-semibold text-foreground">
                        {t("Settings")}
                      </Text>
                      <View class="border border-border rounded-lg px-4">
                        <SettingRow first label={t("Executable path")} description={probeOf(selectedInstance()!)?.path ?? t("The executable this instance uses.")}>
                          <Input
                            value={exeDraft()}
                            onChange={(e) => exeDraft.set(e.value)}
                            onBlur={() =>
                              updateInstance(selectedInstance()!.id, { executable: exeDraft().trim() })
                            }
                            placeholder={KIND_BIN_NAMES[selectedInstance()!.driver] ?? ""}
                            accessibilityLabel={t("Executable path")}
                            class="w-full text-sm"
                          />
                        </SettingRow>
                        <SettingRow label={t("Environment variables")} description="">
                          <View class="gap-2 w-full">
                            {selectedInstance()!.env.map((ev, idx) => (
                              <View class="flex-row items-center gap-2">
                                <Input
                                  value={ev.name}
                                  onChange={(e) =>
                                    updateInstance(selectedInstance()!.id, {
                                      env: selectedInstance()!.env.map((x, xi) => xi === idx ? { ...x, name: e.value } : x),
                                    })
                                  }
                                  placeholder="NAME"
                                  accessibilityLabel={t("Environment variables")}
                                  class="w-[140px] text-sm"
                                />
                                <Input
                                  value={ev.value}
                                  onChange={(e) =>
                                    updateInstance(selectedInstance()!.id, {
                                      env: selectedInstance()!.env.map((x, xi) => xi === idx ? { ...x, value: e.value } : x),
                                    })
                                  }
                                  accessibilityLabel={t("Environment variables")}
                                  class="flex-1 text-sm"
                                />
                                <Button
                                  class="size-7 items-center justify-center rounded-md hover:bg-accent"
                                  accessibilityLabel={t("Delete provider")}
                                  onPress={() =>
                                    updateInstance(selectedInstance()!.id, {
                                      env: selectedInstance()!.env.filter((_, xi) => xi !== idx),
                                    })
                                  }
                                >
                                  <Icon name="x" size={14} />
                                </Button>
                              </View>
                            ))}
                            <Button
                              class="flex-row items-center gap-1.5 self-start rounded-md px-2 py-1 hover:bg-accent"
                              accessibilityLabel={t("Add variable")}
                              onPress={() =>
                                updateInstance(selectedInstance()!.id, {
                                  env: [...selectedInstance()!.env, { name: "", value: "" }],
                                })
                              }
                            >
                              <Icon name="plus" size={13} />
                              <Text class="text-xs text-foreground">{t("Add variable")}</Text>
                            </Button>
                          </View>
                        </SettingRow>
                      </View>
                      <View class="border border-border rounded-lg px-4">
                        <SettingRow first label={t("Account")} description={t("Sign in on this device.")}>
                          <View class="flex-row items-center gap-2">
                            <Select
                              class="w-[180px]"
                              placement="bottom"
                              align="end"
                              cover={false}
                              popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                              listClass="max-h-[320px]"
                              itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                              trigger={
                                <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                                  <Text class="flex-1 text-sm text-foreground">
                                    {t("Provider default")}
                                  </Text>
                                  <Icon name="chevron-down" size={14} />
                                </View>
                              }
                              value="default"
                              items={[{ value: "default", title: t("Provider default") }]}
                              accessibilityLabel={t("Account")}
                            />
                            {selectedInstance()!.driver !== "custom" ? (
                              <Button
                                class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
                                accessibilityLabel={t("Sign in")}
                                onPress={() => props.onLoginRequest(selectedInstance()!)}
                              >
                                <Text class="text-sm text-foreground">{t("Sign in")}</Text>
                              </Button>
                            ) : null}
                          </View>
                        </SettingRow>
                      </View>
                      {selectedInstance()!.id !== "opencode" ? (
                        <Button
                          class="self-start rounded-md px-2 py-1 hover:bg-accent"
                          accessibilityLabel={deleteArmed() ? t("Confirm delete") : t("Delete provider")}
                          onPress={() => {
                            if (!deleteArmed()) {
                              deleteArmed.set(true);
                              return;
                            }
                            const sid = selectedInstance()!.id;
                            props.onProvidersChange(props.providers.filter((i) => i.id !== sid));
                            selectedProvider.set("opencode");
                            deleteArmed.set(false);
                          }}
                        >
                          <Text class="text-sm" style={{ color: "#dc2626" }}>
                            {deleteArmed() ? t("Confirm delete") : t("Delete provider")}
                          </Text>
                        </Button>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
              {addingProvider() ? (
                <View
                  class="items-center justify-start pt-10 bg-black/40"
                  style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 40 }}
                >
                  <AddProviderDialog
                    providers={props.providers}
                    onProvidersChange={props.onProvidersChange}
                    onClose={() => addingProvider.set(false)}
                    onCreated={(id) => selectedProvider.set(id)}
                  />
                </View>
              ) : null}
            </View>
          ) : section() === "keybindings" ? (
            <View class="gap-3">
              <View class="flex-row items-center gap-2 border border-border rounded-md bg-background px-2">
                <Icon name="search" size={14} />
                <Input
                  value={kbQuery()}
                  onChange={(e) => kbQuery.set(e.value)}
                  placeholder={t("Search keybindings")}
                  accessibilityLabel={t("Search keybindings")}
                  class="flex-1 text-sm py-1.5"
                />
              </View>
              <Text class="text-base font-semibold text-foreground">
                {t("Composer")}
              </Text>
              {kbRows().length ? (
                <View class="border border-border rounded-lg px-4">
                  {kbRows().map((r, i) => (
                    <View
                      class={`flex-row items-center gap-2 py-3 ${i > 0 ? "border-t border-border/60" : ""}`}
                    >
                      <Text class="flex-1 text-sm text-foreground">
                        {r.label}
                      </Text>
                      <View class="rounded-md border border-border bg-muted px-2 py-1">
                        <Text class="text-xs text-foreground">{r.keys}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <Text class="text-sm text-muted-foreground">
                  {t("No matching actions.")}
                </Text>
              )}
              <Text class="text-xs text-muted-foreground">
                {t(
                  "Shortcuts are fixed in this app — remapping is not available yet.",
                )}
              </Text>
            </View>
          ) : section() === "voice" ? (
            <View class="gap-3">
              <View class="border border-border rounded-lg px-4">
                <SettingRow
                  first
                  label={t("Dictation shortcut")}
                  description={voiceHint()}
                >
                  <Select
                    class="w-full"
                    placement="bottom"
                    align="end"
                    cover={false}
                    popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                    listClass="max-h-[320px]"
                    itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                    trigger={
                      <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                        <Text class="flex-1 text-sm text-foreground">
                          {props.general.voiceShortcutMode === "hold"
                            ? t("Hold")
                            : props.general.voiceShortcutMode === "toggle"
                              ? t("Toggle")
                              : t("Auto")}
                        </Text>
                        <Icon name="chevron-down" size={14} />
                      </View>
                    }
                    value={props.general.voiceShortcutMode}
                    onChange={(e) => {
                      if (
                        e.value === "auto" ||
                        e.value === "hold" ||
                        e.value === "toggle"
                      ) {
                        props.onGeneralChange({ voiceShortcutMode: e.value });
                      }
                    }}
                    items={[
                      { value: "auto", title: t("Auto") },
                      { value: "hold", title: t("Hold") },
                      { value: "toggle", title: t("Toggle") },
                    ]}
                    accessibilityLabel={t("Dictation shortcut")}
                  />
                </SettingRow>
                <SettingRow label={t("Speech recognition")} description="">
                  <Text class="text-sm text-muted-foreground">
                    {speechAvail() === null
                      ? t("Checking…")
                      : speechAvail()
                        ? t("Available")
                        : t("Not available")}
                  </Text>
                </SettingRow>
              </View>
              <Text class="text-xs text-muted-foreground">
                {t(
                  "Microphone selection, cloud transcription, and read aloud are not available in this app yet.",
                )}
              </Text>
            </View>
          ) : section() === "appearance" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">{t("Color scheme")}</Text>
                <View class="flex-row gap-3">
                  {(["system", "light", "dark"] as const).map((mode) => (
                    <Button
                      class={`flex-1 rounded-xl border-2 p-1.5 gap-1.5 ${props.settings.mode === mode ? "border-primary" : "border-border"}`}
                      accessibilityLabel={t(mode === "system" ? "System" : mode === "light" ? "Light" : "Dark")}
                      onPress={() => set({ mode })}
                    >
                      <View class="rounded-lg overflow-hidden border border-border">{schemeSketch(mode)}</View>
                      <Text class="text-sm text-foreground text-center">
                        {t(mode === "system" ? "System" : mode === "light" ? "Light" : "Dark")}
                      </Text>
                    </Button>
                  ))}
                </View>
                <View class="flex-row items-center gap-2 pt-1">
                  <Text class="flex-1 text-base font-semibold text-foreground">{t("Themes")}</Text>
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Restore defaults")}
                    onPress={props.onRestoreAppearanceDefaults}
                  >
                    <Icon name="rotate-ccw" size={13} />
                    <Text class="text-sm text-foreground">{t("Restore defaults")}</Text>
                  </Button>
                </View>
                <View class="gap-3">
                  {[0, 2, 4].map((rowStart) => (
                    <View class="flex-row gap-3">
                      {APPEARANCE_THEMES.slice(rowStart, rowStart + 2).map((theme) => {
                        const accent = ACCENTS.find((a) => a.id === theme.accent) ?? ACCENTS[0];
                        const selected = props.settings.accent === theme.accent;
                        return (
                          <Button
                            class={`flex-1 rounded-xl border-2 px-3 py-3 gap-2 ${selected ? "border-primary" : "border-border"}`}
                            accessibilityLabel={t(theme.name)}
                            onPress={() => set({ accent: theme.accent })}
                          >
                            <View class="flex-row items-center justify-center gap-2 py-1">
                              <View
                                class="size-11 rounded-full"
                                style={{ backgroundImage: "radial-gradient(circle at 35% 35%, " + accent.light + " 0%, " + accent.light + " 55%, transparent 100%)" }}
                              />
                              <View
                                class="size-11 rounded-full"
                                style={{ backgroundImage: "radial-gradient(circle at 35% 35%, " + accent.dark + " 0%, " + accent.dark + " 55%, transparent 100%)" }}
                              />
                            </View>
                            <Text class="text-sm text-foreground">{t(theme.name)}</Text>
                          </Button>
                        );
                      })}
                    </View>
                  ))}
                </View>
                <View class="flex-row items-center gap-3 pt-1">
                  <Text class="text-sm text-foreground w-[110px]">{t("Diff colors")}</Text>
                  <View class="flex-row flex-1 border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                    <SegmentedOption
                      label={t("Red-green")}
                      small
                      selected={props.settings.diffColorScheme === "red-green"}
                      onPress={() => set({ diffColorScheme: "red-green" })}
                    />
                    <SegmentedOption
                      label={t("Blue-orange")}
                      small
                      selected={props.settings.diffColorScheme === "blue-orange"}
                      onPress={() => set({ diffColorScheme: "blue-orange" })}
                    />
                  </View>
                </View>
              </View>
              <View>
                <Text class="text-base font-semibold text-foreground pb-1">{props.language ? t("Interface") : t("Interface")}</Text>
                <View class="border border-border rounded-lg px-4">
                  <SettingRow
                    first
                    label={t("Contrast")}
                    description={t("Adjust the contrast of colors and borders across the interface.")}
                  >
                    <SliderControl
                      label={t("Contrast")}
                      value={props.settings.contrast}
                      min={50}
                      max={200}
                      format={(v) => `${v}%`}
                      onChange={(v) => set({ contrast: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Glass opacity")}
                    description={t("Higher values make menus, dialogs, and the composer more solid.")}
                  >
                    <SliderControl
                      label={t("Glass opacity")}
                      value={props.settings.glassOpacity}
                      min={40}
                      max={100}
                      format={(v) => `${v}%`}
                      onChange={(v) => set({ glassOpacity: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Chat width")}
                    description={t("Set how wide messages and the composer can grow on large screens.")}
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label={t("Comfortable")} small selected={props.settings.chatWidth === "comfortable"} onPress={() => set({ chatWidth: "comfortable" })} />
                      <SegmentedOption label={t("Wide")} small selected={props.settings.chatWidth === "wide"} onPress={() => set({ chatWidth: "wide" })} />
                      <SegmentedOption label={t("Full")} small selected={props.settings.chatWidth === "full"} onPress={() => set({ chatWidth: "full" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("HTML preview width")}
                    description={t("Let HTML previews in a chat grow wider than its messages, which stay centered.")}
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label={t("Chat")} small selected={props.settings.htmlPreviewWidth === "chat"} onPress={() => set({ htmlPreviewWidth: "chat" })} />
                      <SegmentedOption label={t("Wide")} small selected={props.settings.htmlPreviewWidth === "wide"} onPress={() => set({ htmlPreviewWidth: "wide" })} />
                      <SegmentedOption label={t("Full")} small selected={props.settings.htmlPreviewWidth === "full"} onPress={() => set({ htmlPreviewWidth: "full" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Effort display")}
                    description={t("Show reasoning effort in the composer as its name, such as High, or as bars.")}
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label={t("Word")} small selected={props.settings.effortDisplay === "label"} onPress={() => set({ effortDisplay: "label" })} />
                      <SegmentedOption label={t("Bars")} small selected={props.settings.effortDisplay === "bars"} onPress={() => set({ effortDisplay: "bars" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Render math")}
                    description={t("Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        testID="render-math-switch"
                        checked={props.settings.renderMath}
                        accessibilityLabel={t("Render math")}
                        onChange={(e) => set({ renderMath: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Panel animations")}
                    description={t("Set how fast panels open and close.")}
                  >
                    <SliderControl
                      label={t("Panel animation duration")}
                      value={props.settings.panelAnimationMs}
                      min={0}
                      max={400}
                      format={(v) => (v === 0 ? t("Off") : `${v}ms`)}
                      onChange={(v) => set({ panelAnimationMs: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Environment identification")}
                    description={t("Show Dev or Nightly artwork in the sidebar header.")}
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      listClass="max-h-[320px]"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {t(props.settings.environmentIdentification === "artwork"
                              ? "Artwork"
                              : props.settings.environmentIdentification === "nightly-artwork"
                                ? "Nightly artwork"
                                : props.settings.environmentIdentification === "dev-artwork"
                                  ? "Dev artwork"
                                  : props.settings.environmentIdentification === "pill"
                                    ? "Version pill"
                                    : "None")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.settings.environmentIdentification}
                      onChange={(e) =>
                        set({
                          environmentIdentification: e.value as AppearanceSettings["environmentIdentification"],
                        })
                      }
                      items={[
                        { value: "artwork", title: t("Artwork") },
                        { value: "nightly-artwork", title: t("Nightly artwork") },
                        { value: "dev-artwork", title: t("Dev artwork") },
                        { value: "pill", title: t("Version pill") },
                        { value: "none", title: t("None") },
                      ]}
                      accessibilityLabel={t("Environment identification")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Keep composer context")}
                    description={t("Keep branch and worktree controls below the composer after a thread starts.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        testID="composer-context-switch"
                        checked={props.settings.composerContext}
                        accessibilityLabel={t("Keep composer context visible in active threads")}
                        onChange={(e) => set({ composerContext: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View>
                <Text class="text-base font-semibold text-foreground pb-1">{props.language ? t("Typography") : t("Typography")}</Text>
                <View class="border border-border rounded-lg px-4">
                  <FontRow
                    first
                    label={t("Interface font")}
                    description={t("Everything outside code blocks and the terminal.")}
                    family={props.settings.fontSans}
                    onFamily={(v) => set({ fontSans: v })}
                    size={props.settings.interfaceSize}
                    minSize={12}
                    maxSize={20}
                    onSize={(v) => set({ interfaceSize: v })}
                  />
                  {props.settings.separateFonts ? (
                    <View>
                      <FontRow
                        label={t("Prompt font")}
                        description={t("Only the box you write prompts in. Mono works well here.")}
                        family={props.settings.fontPrompt}
                        onFamily={(v) => set({ fontPrompt: v })}
                        size={props.settings.promptSize}
                        minSize={12}
                        maxSize={20}
                        onSize={(v) => set({ promptSize: v })}
                      />
                      <FontRow
                        label={t("Code font")}
                        description={t("Code blocks, diffs, and file previews.")}
                        family={props.settings.fontCode}
                        onFamily={(v) => set({ fontCode: v })}
                        size={props.settings.codeSize}
                        minSize={10}
                        maxSize={18}
                        onSize={(v) => set({ codeSize: v })}
                      />
                      <FontRow
                        label={t("Terminal font")}
                        description={t("Terminal output, independent from code blocks and diffs.")}
                        family={props.settings.fontTerminal}
                        onFamily={(v) => set({ fontTerminal: v })}
                        size={props.settings.terminalSize}
                        minSize={8}
                        maxSize={20}
                        onSize={(v) => set({ terminalSize: v })}
                      />
                    </View>
                  ) : (
                    <FontRow
                      label={t("Monospace font")}
                      description={t("Code blocks, diffs, file previews, and the terminal.")}
                      family={props.settings.fontCode}
                      onFamily={(v) => set({ fontCode: v })}
                      size={props.settings.codeSize}
                      minSize={10}
                      maxSize={18}
                      onSize={(v) => set({ codeSize: v })}
                    />
                  )}
                  <SettingRow
                    label={t("Wrap code")}
                    description={t("Wrap long lines in code blocks, diffs, and file previews by default.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.settings.wordWrap}
                        accessibilityLabel={t("Wrap code, diffs, and file previews by default")}
                        onChange={(e) => set({ wordWrap: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Separate fonts")}
                    description={t("Set the prompt, code, and terminal fonts separately instead of one monospace font.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.settings.separateFonts}
                        accessibilityLabel={t("Separate fonts")}
                        onChange={(e) => set({ separateFonts: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Font smoothing")}
                    description={t("Use thinner grayscale text smoothing instead of the macOS default.")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.settings.fontSmoothing}
                        accessibilityLabel={t("Font smoothing")}
                        onChange={(e) => set({ fontSmoothing: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
                <Text class="text-xs text-muted-foreground pt-3">
                  {t("Panel animation duration, interface font size and font smoothing are stored, but NSH has no global switch for them yet. Custom theme import/editor from the original is not ported — accent presets above cover the built-in color choices.")}
                </Text>
              </View>
            </View>
          ) : section() === "projects" ? (
            renderProjects()
          ) : section() === "source-control" ? (
            renderSourceControl()
          ) : section() === "worktrees" ? (
            renderWorktrees()
          ) : section() === "threads" ? (
            renderThreads()
          ) : section() === "archived" ? (
            renderArchived()
          ) : section() === "tools" ? (
            renderTools()
          ) : section() === "scheduled-tasks" ? (
            renderScheduled()
          ) : section() === "about" ? (
            renderAbout()
          ) : section() === "labs" ? (
            renderLabs()
          ) : section() === "diagnostics" ? (
            renderDiagnostics()
          ) : section() === "maintenance" ? (
            renderMaintenance()
          ) : section() === "snap-shot" ? (
            renderSnapShot()
          ) : section() === "bots" ? (
            renderBots()
          ) : section() === "secrets" ? (
            renderSecrets()
          ) : section() === "devices" ? (
            renderDevices()
          ) : section() === "connections" ? (
            renderConnections()
          ) : section() === "access" ? (
            renderAccess()
          ) : section() === "browser" ? (
            renderBrowserSettings()
          ) : (
            <View class="gap-2 py-4">
              <Text class="text-base font-semibold text-foreground">
                {activeLabel()}
              </Text>
              <Text class="text-sm text-muted-foreground">
                {t("Not implemented yet — this milestone only wires the Appearance settings. Everything else on this page is a visual placeholder.")}
              </Text>
            </View>
          )}
        </View>
      </Scroll>
    </View>
  );
}

function SettingsContentZh(props: SettingsContentProps) {
  return (
    <SettingsContent
      settings={props.settings}
      onChange={props.onChange}
      onRestoreDefaults={props.onRestoreDefaults}
      onClose={props.onClose}
      language={props.language}
      onLanguageChange={props.onLanguageChange}
      general={props.general}
      onGeneralChange={props.onGeneralChange}
      providers={props.providers}
      onProvidersChange={props.onProvidersChange}
      projects={props.projects}
      projectSettings={props.projectSettings}
      onProjectChange={props.onProjectChange}
      worktree={props.worktree}
      onWorktreeChange={props.onWorktreeChange}
      sourceControl={props.sourceControl}
      onSourceControlChange={props.onSourceControlChange}
      catalog={props.catalog}
      onRunProjectAction={props.onRunProjectAction}
      threadDefaults={props.threadDefaults}
      onThreadDefaultsChange={props.onThreadDefaultsChange}
      threads={props.threads}
      onUnarchiveThread={props.onUnarchiveThread}
      onDeleteThread={props.onDeleteThread}
          scheduledTasks={props.scheduledTasks}
          scheduledRuns={props.scheduledRuns}
          onUpsertTask={props.onUpsertTask}
          onSetTaskEnabled={props.onSetTaskEnabled}
          onDeleteScheduledTask={props.onDeleteScheduledTask}
          onRunTaskNow={props.onRunTaskNow}
          onOpenThread={props.onOpenThread}
          bots={props.bots}
          botMemoryTarget={props.botMemoryTarget}
          botEditTarget={props.botEditTarget}
          onCreateBot={props.onCreateBot}
          onUpdateBot={props.onUpdateBot}
          onDeleteBot={props.onDeleteBot}
          onSaveBotFiles={props.onSaveBotFiles}
          onOpenBotHomeChat={props.onOpenBotHomeChat}
          onConsolidateBot={props.onConsolidateBot}
          onOpenBotMemory={props.onOpenBotMemory}
          onConsumeBotTargets={props.onConsumeBotTargets}
          onRestoreAppearanceDefaults={props.onRestoreAppearanceDefaults}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          onUpsertDeviceHost={props.onUpsertDeviceHost}
          onDeleteDeviceHost={props.onDeleteDeviceHost}
          onProbeSshHost={props.onProbeSshHost}
          onProbeLocalSimulators={props.onProbeLocalSimulators}
          labsSettings={props.labsSettings}
          onLabsChange={props.onLabsChange}
          snapShotSettings={props.snapShotSettings}
          onSnapShotChange={props.onSnapShotChange}
          browserSettings={props.browserSettings}
          onBrowserSettingsChange={props.onBrowserSettingsChange}
          onDeleteArchivedThreads={props.onDeleteArchivedThreads}
          onOpenSection={props.onOpenSection}
      onLoginRequest={props.onLoginRequest}
      section={props.section}
    />
  );
}

function SettingsContentEn(props: SettingsContentProps) {
  return (
    <SettingsContent
      settings={props.settings}
      onChange={props.onChange}
      onRestoreDefaults={props.onRestoreDefaults}
      onClose={props.onClose}
      language={props.language}
      onLanguageChange={props.onLanguageChange}
      general={props.general}
      onGeneralChange={props.onGeneralChange}
      providers={props.providers}
      onProvidersChange={props.onProvidersChange}
      projects={props.projects}
      projectSettings={props.projectSettings}
      onProjectChange={props.onProjectChange}
      worktree={props.worktree}
      onWorktreeChange={props.onWorktreeChange}
      sourceControl={props.sourceControl}
      onSourceControlChange={props.onSourceControlChange}
      catalog={props.catalog}
      onRunProjectAction={props.onRunProjectAction}
      threadDefaults={props.threadDefaults}
      onThreadDefaultsChange={props.onThreadDefaultsChange}
      threads={props.threads}
      onUnarchiveThread={props.onUnarchiveThread}
      onDeleteThread={props.onDeleteThread}
          scheduledTasks={props.scheduledTasks}
          scheduledRuns={props.scheduledRuns}
          onUpsertTask={props.onUpsertTask}
          onSetTaskEnabled={props.onSetTaskEnabled}
          onDeleteScheduledTask={props.onDeleteScheduledTask}
          onRunTaskNow={props.onRunTaskNow}
          onOpenThread={props.onOpenThread}
          bots={props.bots}
          botMemoryTarget={props.botMemoryTarget}
          botEditTarget={props.botEditTarget}
          onCreateBot={props.onCreateBot}
          onUpdateBot={props.onUpdateBot}
          onDeleteBot={props.onDeleteBot}
          onSaveBotFiles={props.onSaveBotFiles}
          onOpenBotHomeChat={props.onOpenBotHomeChat}
          onConsolidateBot={props.onConsolidateBot}
          onOpenBotMemory={props.onOpenBotMemory}
          onConsumeBotTargets={props.onConsumeBotTargets}
          onRestoreAppearanceDefaults={props.onRestoreAppearanceDefaults}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          onUpsertDeviceHost={props.onUpsertDeviceHost}
          onDeleteDeviceHost={props.onDeleteDeviceHost}
          onProbeSshHost={props.onProbeSshHost}
          onProbeLocalSimulators={props.onProbeLocalSimulators}
          labsSettings={props.labsSettings}
          onLabsChange={props.onLabsChange}
          snapShotSettings={props.snapShotSettings}
          onSnapShotChange={props.onSnapShotChange}
          browserSettings={props.browserSettings}
          onBrowserSettingsChange={props.onBrowserSettingsChange}
          onDeleteArchivedThreads={props.onDeleteArchivedThreads}
          onOpenSection={props.onOpenSection}
      onLoginRequest={props.onLoginRequest}
      section={props.section}
    />
  );
}
