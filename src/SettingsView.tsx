import { appInfo, Clipboard, colorScheme, effect, Image, keymap, List, Scroll, signal, Storage, Text, token, View, type JSX, type InputRef, type ViewRef } from "nsh";
import { platform } from "process";
import { Notifications } from "nsh";
import { AlertDialog, Button, Checkbox, ContextMenu, DiffView, Input, Menu, MenuItem, MenuSeparator, Popover, Select, Slider, Switch } from "nsh/base";
import { Menu as DesktopMenu } from "nsh/desktop";
import { brandIconName, Icon, lucideIconNames } from "./Icon";
import {
  CATALOG_STORAGE_KEY,
  PERMISSION_MODE_LABELS,
  describeSchedule,
  scheduledNextRunLabel,
  resolvePastedPath,
  resolveSnoozePreset,
  resolveSnoozePresets,
  discoverMcpServers,
  errorText,
  listMcpSources,
  fetchAcpRegistry,
  type AcpRegistryAgent,
  probeProviderBinary,
  acpAuthenticateOnce,
  providerLogoutArgs,
  runProviderLogout,
  probeServeProcesses,
  probeMachineLoad,
  type ServeProcessInfo,
  updateProviderCli,
  type LocalSimulatorProbe,
  type SshProbeResult,
  splitCommandArgs,
  type McpServerEntry,
  type ModelCatalog,
  type ModelSelection,
  type PermissionMode,
  type ProviderProbe,
  getProviderVersionLabel,
  summarizeProviderStatus,
  providerVersionAdvisory,
  listTextGeneratorModels,
  fetchUsageLimitSource,
  type UsageLimitSourceFetch,
  testTextGeneratorModel,
  machineName,
  openCodeProviderStatus,
  restartOpenCodeProvider,
  listSayVoices,
  speakText,
  type ProviderStatusKey,
} from "./agent";
import {
  READ_ALOUD_SPEEDS,
  SPEECH_LANGUAGES,
  type SayVoice,
} from "./readAloud";
import { Speech } from "nsh-extra";
import {
  ACCENTS,
  BUILT_IN_THEME_PALETTES,
  resolveFonts,
  resolvedSchemeOf,
  themePreviewColors,
  themePreviewOrbUri,
  type AppearanceSettings,
  type BuiltInThemeId,
  type ThemeId,
  exportThemeJson,
  isThemeColorValue,
  paletteForScheme,
  parseThemeImport,
  THEME_COLOR_SCHEMES,
  THEME_TOKEN_KEYS,
  themeColorLabel,
  withThemeColor,
  type ThemeColorScheme,
} from "./theme";
import {
  insertSidebarRowSpacer,
  isDefaultSidebarRowLayout,
  moveSidebarRowToken,
  resolveSidebarRowLayout,
  setSidebarRowLineKept,
  setSidebarRowTokenForm,
  SIDEBAR_ROW_ITEMS,
  SIDEBAR_ROW_LINES,
  sidebarRowItemForms,
  storedSidebarRowLayout,
  type SidebarRowItemId,
  type SidebarRowLayout,
  type SidebarRowLine,
  type SidebarRowToken,
} from "./sidebarRowLayout";
import {
  isDefaultThreadDetailsVisibility,
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "./threadDetailsItems";
import { SidebarRowLines } from "./Sidebar";
import {
  aggregateAgentMcpServers,
  formatAgentSourcesCompact,
  formatAgentSourcesDetail,
  gatewayLikeOf,
  gatewayOffImpact,
  groupMcpServers,
  isAgentMcpServerInT3,
  mcpServerNote,
  mcpServerTransportSummary,
  sortAgentMcpServers,
  suggestMcpServerName,
  type AgentMcpServerLike,
  type McpGatewayLike,
  type McpServerGroup,
  type McpServerNoteKind,
} from "./mcpServers";
import {
  configOf,
  draftOf,
  draftProblem,
  keepsSavedValue,
  newVariableDraft,
  type McpServerDraft,
  type McpServerDraftProblem,
  type McpVariableDraft,
} from "./mcpServerForm";
import { formatRelativeElapsedLabel,
  formatTimeOfDay,
  nativeLanguageName,
  SUPPORTED_LOCALES,
  SYSTEM_LANGUAGE,
  t,
  type TranslationKey,
} from "./i18n";
import type {
  McpServerConfig,
  GeneralSettings,
  NotificationMode,
  ProjectAction,
  ProjectActionIcon,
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
import type { CachedProviderProbe, CustomModelDefinition, CustomModelDescriptor, TextGeneratorEntry, UsageSource } from "./persistence";
import { sourceIdFromUrl } from "./persistence";
import { PROJECT_ICON_COLORS, projectIconColorHex, projectMonogramStyle, type Project, type ProjectIconColor, type ProjectIconOverride, type Thread } from "./data";
import { botIconUri, filterKubaiIconNames } from "./kubaiIcons";
import { environmentServer, restartEnvironmentServer } from "./server";
import {
  BROWSER_SETTINGS_KEY,
  DEFAULT_BROWSER_SETTINGS,
  GENERAL_STORAGE_KEY,
  loadMcpServers,
  loadDisabledAgentMcpServers,
  saveMcpServers,
  saveDisabledAgentMcpServers,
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
  allocateTunnelPort,
  formatSshTarget,
  LOCAL_ENVIRONMENT_ID,
  DEFAULT_REMOTE_SERVE_PORT,
  type EnvironmentRecord,
  type UserProjectRecord,
  type PeerLinkRecord,
  type LinkBackOffer,
  linkBackOffer,
  linkThroughRoutes,
  worseLinkHealth,
  type PeerLinkAccess,
  type PeerLinkHealth,
  peerLinkHealth,
  PEER_LINK_EXPIRY_MS,
  loadPreferenceForWeight,
  moveProjectInOrder,
  orderProjectsByIds,
  type EnvironmentSettingsMap,
  type EnvironmentSettingsRecord,
  fallbackSecretProviderId,
  isValidBotMemoryFilePath,
  isValidDeviceHostId,
  secretProviderIdFromName,
  defaultProjectDefaults,
  deriveAvailableInstanceId,
  deriveInstanceId,
  isSourceControlProviderOffered,
  PROJECT_ACTION_ICON_NAMES,
  resolveWizardNavigation,
  SOURCE_CONTROL_PROVIDERS, type ProjectOverride, type ProjectOverridesMap,
  PREVIEW_ZOOM_LEVELS, PREVIEW_VIEWPORT_PRESETS, isValidSearchUrlTemplate,
  redactedPlaceholder, type BrowserViewportSetting,
  validateInstanceId,
} from "./persistence";
import { listRemoteDirectory, loadT3ProjectScripts, type RemoteDirEntry } from "./workspace";
import { killTerminalSession, TerminalPane } from "./TerminalPane";
import { BOT_TEMPLATES, botsLoaded, DEFAULT_BOT_MAX_MEMORY_BYTES, DEFAULT_BOT_MAX_SOUL_BYTES, flashSettingsToast, formatByteCount, settingsToast, utf8ByteLength, type BotTemplateId } from "./bots";
import {
  ADVANCED_TYPOGRAPHY_TARGET_IDS,
  clearSettingsSearchTarget,
  filterSettingsSearchItems,
  normalizeSearchText,
  revealSettingsSearchTarget,
  searchSettingsItems,
  settingsSearchTarget,
  type SettingsSearchItem,
} from "./settingsSearch";
import { SETTINGS_SEARCH_ITEMS as PORTED_SETTINGS_SEARCH_ITEMS } from "./settingsSearchData";
import { KEYBINDING_SEARCH_ITEMS } from "./keybindingSearchData";
import {
  isReservedKeystroke,
  KEYBINDING_COMMANDS,
  keybindingKey,
  keybindingOverrides,
  saveKeybindingOverrides,
} from "./keybindings";
import { BROWSER_HISTORY_KEY, BROWSER_TABS_KEY } from "./BrowserPanel";
import {
  pushResourceSample,
  sampleFromLoad,
  usedPercentOf,
  type ResourceSample,
} from "./resourceHistory";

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

// --- Custom-model editor (original CustomModelEditor + customModelEditor.logic) ---
interface CustomEditChoice {
  key: string;
  id: string;
  label: string;
  isDefault: boolean;
}
interface CustomEditDescriptor {
  key: string;
  type: "select" | "boolean";
  id: string;
  label: string;
  choices: CustomEditChoice[];
  currentBooleanValue?: boolean;
}
interface CustomEditDraft {
  slug: string;
  name: string;
  descriptors: CustomEditDescriptor[];
}
interface DescriptorPresetDef {
  id: string;
  label: TranslationKey;
  type: "select" | "boolean";
  choices?: { id: string; label: TranslationKey; isDefault?: boolean }[];
}
const CUSTOM_EFFORT_CHOICES: NonNullable<DescriptorPresetDef["choices"]> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium", isDefault: true },
  { id: "high", label: "High" },
  { id: "xhigh", label: "Extra High" },
];
const DESCRIPTOR_PRESETS: Partial<Record<string, DescriptorPresetDef[]>> = {
  codex: [
    { id: "reasoningEffort", label: "Reasoning", type: "select", choices: CUSTOM_EFFORT_CHOICES },
    {
      id: "serviceTier",
      label: "Speed",
      type: "select",
      choices: [
        { id: "default", label: "Standard", isDefault: true },
        { id: "fast", label: "Fast" },
      ],
    },
  ],
  claudeAgent: [
    {
      id: "effort",
      label: "Reasoning",
      type: "select",
      choices: [
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium" },
        { id: "high", label: "High", isDefault: true },
        { id: "xhigh", label: "Extra High" },
        { id: "max", label: "Max" },
      ],
    },
    { id: "fastMode", label: "Fast Mode", type: "boolean" },
    { id: "thinking", label: "Thinking", type: "boolean" },
  ],
  cursor: [
    { id: "reasoning", label: "Reasoning", type: "select", choices: CUSTOM_EFFORT_CHOICES },
    { id: "fastMode", label: "Fast Mode", type: "boolean" },
    { id: "thinking", label: "Thinking", type: "boolean" },
  ],
  pi: [
    {
      id: "thinking",
      label: "Thinking",
      type: "select",
      choices: [
        { id: "off", label: "Off" },
        { id: "minimal", label: "Minimal" },
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium", isDefault: true },
        { id: "high", label: "High" },
        { id: "xhigh", label: "Extra High" },
        { id: "max", label: "Max" },
      ],
    },
  ],
  opencode: [
    { id: "variant", label: "Reasoning", type: "select", choices: CUSTOM_EFFORT_CHOICES },
    {
      id: "agent",
      label: "Agent",
      type: "select",
      choices: [
        { id: "build", label: "Build", isDefault: true },
        { id: "plan", label: "Plan" },
      ],
    },
  ],
};
let customEditKeySeq = 0;
const nextCustomEditKey = (): string => "k" + String(++customEditKeySeq);
const CUSTOM_DESCRIPTOR_ID_VALUE = "__custom__";
const CUSTOM_START_FROM_NONE = "__none__";
function descriptorPresetFor(driver: string): DescriptorPresetDef[] {
  return DESCRIPTOR_PRESETS[driver] ?? [];
}
function descriptorFromPresetDef(preset: DescriptorPresetDef): CustomEditDescriptor {
  return {
    key: nextCustomEditKey(),
    type: preset.type,
    id: preset.id,
    label: t(preset.label),
    choices: (preset.choices ?? []).map((c) => ({
      key: nextCustomEditKey(),
      id: c.id,
      label: t(c.label),
      isDefault: !!c.isDefault,
    })),
  };
}
function emptyCustomDescriptor(): CustomEditDescriptor {
  return { key: nextCustomEditKey(), type: "select", id: "", label: "", choices: [] };
}
function emptyCustomChoice(): CustomEditChoice {
  return { key: nextCustomEditKey(), id: "", label: "", isDefault: false };
}
function draftFromDefinition(entry: CustomModelDefinition): CustomEditDraft {
  return {
    slug: entry.slug,
    name: entry.name && entry.name !== entry.slug ? entry.name : "",
    descriptors: (entry.descriptors ?? []).map((d) => {
      const opts = d.options ?? [];
      const defId =
        d.type === "select" ? (d.currentValue ?? opts.find((o) => o.isDefault)?.id) : undefined;
      return {
        key: nextCustomEditKey(),
        type: d.type,
        id: d.id,
        label: d.label,
        ...(d.type === "boolean" && d.currentBooleanValue !== undefined
          ? { currentBooleanValue: d.currentBooleanValue }
          : {}),
        choices:
          d.type === "select"
            ? opts.map((o) => ({
                key: nextCustomEditKey(),
                id: o.id,
                label: o.label,
                isDefault: o.id === defId,
              }))
            : [],
      };
    }),
  };
}
function definitionFromDraft(draft: CustomEditDraft): CustomModelDefinition {
  const descriptors: CustomModelDescriptor[] = draft.descriptors.map((descriptor) => {
    const id = descriptor.id.trim();
    const label = descriptor.label.trim();
    if (descriptor.type === "boolean") {
      return {
        id,
        label,
        type: "boolean" as const,
        ...(descriptor.currentBooleanValue !== undefined
          ? { currentBooleanValue: descriptor.currentBooleanValue }
          : {}),
      };
    }
    const options = descriptor.choices.map((choice) => ({
      id: choice.id.trim(),
      label: choice.label.trim() || choice.id.trim(),
      ...(choice.isDefault ? { isDefault: true } : {}),
    }));
    const currentValue = options.find((o) => o.isDefault)?.id;
    return {
      id,
      label,
      type: "select" as const,
      options,
      ...(currentValue ? { currentValue } : {}),
    };
  });
  const name = draft.name.trim();
  return {
    slug: draft.slug,
    ...(name && name !== draft.slug ? { name } : {}),
    ...(descriptors.length ? { descriptors } : {}),
  };
}
function validateCustomDraft(draft: CustomEditDraft): string | null {
  const seenIds = new Set<string>();
  for (const [index, descriptor] of draft.descriptors.entries()) {
    const position = String(index + 1);
    const id = descriptor.id.trim();
    if (!id) return t("Option %{position} needs an id.", { position });
    if (seenIds.has(id))
      return t('Option %{position}: id "%{id}" is used twice.', { position, id });
    seenIds.add(id);
    if (!descriptor.label.trim())
      return t("Option %{position} needs a label.", { position });
    if (descriptor.type !== "select") continue;
    if (descriptor.choices.length === 0)
      return t("Option %{position} needs at least one choice.", { position });
    const seenChoices = new Set<string>();
    for (const choice of descriptor.choices) {
      const choiceId = choice.id.trim();
      if (!choiceId) return t("Option %{position} has a choice without a value.", { position });
      if (seenChoices.has(choiceId))
        return t('Option %{position}: choice "%{choiceId}" is used twice.', {
          position,
          choiceId,
        });
      seenChoices.add(choiceId);
    }
  }
  return null;
}

/** Shell line that signs in to a provider instance (env exported first). */
const INSTALL_COMMANDS: Record<string, string> = {
  opencode: "curl -fsSL https://opencode.ai/install | bash",
  claudeAgent: "curl -fsSL https://claude.ai/install.sh | bash",
  claude: "curl -fsSL https://claude.ai/install.sh | bash",
  codex: "npm install -g @openai/codex",
};

function installCommandFor(inst: ProviderInstance): string {
  return INSTALL_COMMANDS[inst.driver] ?? "";
}

function loginCommandFor(inst: ProviderInstance): string {
  const bin = inst.executable.trim() || KIND_BIN_NAMES[inst.driver] || "";
  if (!bin) return "";
  // Mirrors t1-code driver setup.canAuthenticate:
  // codex, claudeAgent, antigravity, cursor, acpRegistry support in-app sign-in;
  // opencode, pi, fx, kiro do NOT have a Setup/Account sign-in section.
  const suffix =
    inst.driver === "codex"
      ? "login"
      : inst.driver === "claudeAgent"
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

function canAuthenticateDriver(driver: ProviderInstance["driver"]): boolean {
  return (
    driver === "claudeAgent" ||
    driver === "codex" ||
    driver === "antigravity" ||
    driver === "cursor" ||
    driver === "acpRegistry"
  );
}

/** Pure: CLI logout argv per driver joined for display/gating. */
export function logoutCommandFor(inst: ProviderInstance): string {
  const args = providerLogoutArgs(inst.driver);
  return args ? args.join(" ") : "";
}

export function usesAntigravityCredentials(inst: ProviderInstance): boolean {
  if (inst.driver !== "antigravity") return false;
  const method = readRuntimeField(inst, "authMethod", "oauth-personal");
  return method === "gemini-api-key" || method === "agent-platform";
}

export type AccountKind = "signedIn" | "terminal" | "credentials" | "acp" | "none";

/** Pure: which Account-row flow applies (original ProviderAuthenticationSection
 * state subset NSH can run: terminal CLI login, antigravity credentials,
 * ACP authenticate; cursor has no NSH transport). */
export function accountKindFor(
  inst: ProviderInstance,
  probe: ProviderProbe | null | undefined,
): AccountKind {
  if (!canAuthenticateDriver(inst.driver)) return "none";
  if (inst.driver === "cursor") return "none";
  if (probe?.authenticated === true) return "signedIn";
  if (inst.driver === "antigravity") {
    return usesAntigravityCredentials(inst) ? "credentials" : "acp";
  }
  if (inst.driver === "acpRegistry") {
    return probe?.path ? "acp" : "none";
  }
  if (!probe?.path) return "none";
  return loginCommandFor(inst) ? "terminal" : "none";
}

/** Re-run one instance probe and publish it through onChange. */
export async function reprobeProviderInstance(
  inst: ProviderInstance,
  base: Record<string, CachedProviderProbe>,
  onChange: (next: Record<string, CachedProviderProbe>) => void,
): Promise<void> {
  const key = inst.id + "|" + inst.executable;
  try {
    const pr = await probeProviderBinary(
      inst.driver,
      inst.driver === "acpRegistry" ? inst.executable || inst.agentId || "" : inst.executable,
      inst.env,
      base[key],
    );
    onChange({ ...base, [key]: { ...pr, at: Date.now() } });
  } catch {
    onChange({
      ...base,
      [key]: { path: null, version: null, authenticated: null, authDetail: null, email: null, at: Date.now() },
    });
  }
}

interface ProviderRuntimeFieldSpec {
  key: string;
  label: TranslationKey;
  description: string;
  placeholder?: string;
  control: "text" | "password" | "select";
  options?: { value: string; label: TranslationKey }[];
  defaultValue?: string;
}

interface ProviderEnvFieldSpec {
  name: string;
  label: TranslationKey;
  description: TranslationKey;
  placeholder: TranslationKey;
}

const DRIVER_ENV_FIELDS: Partial<Record<ProviderInstance["driver"], ProviderEnvFieldSpec[]>> = {
  kiro: [
    {
      name: "KIRO_API_KEY",
      label: "Kiro API key",
      description: "Optional. Signs in without `kiro-cli login` (Kiro Pro and above).",
      placeholder: "Paste API key",
    },
  ],
  cursor: [
    {
      name: "CURSOR_API_KEY",
      label: "Grok Build API key",
      description: "Optional. Overrides browser sign-in for this provider.",
      placeholder: "Paste API key",
    },
  ],
};

function readRuntimeField(inst: ProviderInstance, key: string, defaultValue = ""): string {
  if (key === "binaryPath") return inst.executable;
  if (key === "launchArgs") return inst.launchArgs ?? "";
  if (key === "serverUrl") return inst.serverUrl ?? "";
  if (key === "serverPassword") return inst.serverPassword ?? "";
  if (key === "agentId") return inst.agentId ?? "";
  return inst.config?.[key] ?? defaultValue;
}

function patchRuntimeField(
  inst: ProviderInstance,
  key: string,
  raw: string,
): Partial<ProviderInstance> {
  const trimmed = raw.trim();
  if (key === "binaryPath") return { executable: trimmed };
  if (key === "launchArgs") return { launchArgs: trimmed || undefined };
  if (key === "serverUrl") return { serverUrl: trimmed || undefined };
  if (key === "serverPassword") return { serverPassword: trimmed || undefined };
  if (key === "agentId") return { agentId: trimmed || undefined };
  const nextConfig = { ...(inst.config ?? {}) };
  if (trimmed) nextConfig[key] = trimmed;
  else delete nextConfig[key];
  return { config: Object.keys(nextConfig).length > 0 ? nextConfig : undefined };
}

function runtimeFieldsFor(inst: ProviderInstance): ProviderRuntimeFieldSpec[] {
  switch (inst.driver) {
    case "opencode":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: "OpenCode" }),
          placeholder: "opencode",
          control: "text",
        },
        {
          key: "serverUrl",
          label: "Server URL",
          description: t("Leave blank to let T3 Code spawn the server when needed."),
          placeholder: "http://127.0.0.1:4096",
          control: "text",
        },
        {
          key: "serverPassword",
          label: "Server password",
          description: t("Stored separately on the host."),
          placeholder: t("Not set"),
          control: "password",
        },
      ];
    case "claudeAgent":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: "Claude" }),
          placeholder: "claude",
          control: "text",
        },
        {
          key: "homePath",
          label: "CLAUDE_CONFIG_DIR path",
          description: t(
            "Custom Claude home and config directory. Keeps .claude.json and .claude separate.",
          ),
          placeholder: "~/.claude",
          control: "text",
        },
        {
          key: "autoCompactWindow",
          label: "Auto-compact after",
          description: t(
            "Compact after 100,000 to 1,000,000 tokens. Leave empty to use Claude's default.",
          ),
          placeholder: "e.g. 300000",
          control: "text",
        },
        {
          key: "idleCompaction",
          label: "Compact idle threads",
          description: t(
            "When to compact an idle thread over 200,000 tokens: after you return, just before its prompt cache expires, or never. Overrides the default in Providers > Advanced.",
          ),
          control: "select",
          defaultValue: "default",
          options: [
            { value: "default", label: "Use default" },
            { value: "onReturn", label: "When you return" },
            { value: "beforeCacheExpires", label: "Before the cache expires (beta)" },
            { value: "off", label: "Never" },
          ],
        },
        {
          key: "launchArgs",
          label: "Launch arguments",
          description: t("Additional CLI arguments passed on session start."),
          placeholder: "e.g. --chrome",
          control: "text",
        },
      ];
    case "codex":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: "Codex" }),
          placeholder: "codex",
          control: "text",
        },
        {
          key: "homePath",
          label: "CODEX_HOME path",
          description: t("Custom Codex home and config directory."),
          placeholder: "~/.codex",
          control: "text",
        },
        {
          key: "shadowHomePath",
          label: "Shadow home path",
          description: t(
            "Account-specific Codex home. Keeps auth.json separate while sharing state from CODEX_HOME.",
          ),
          placeholder: "~/.codex-t3/personal",
          control: "text",
        },
        {
          key: "launchArgs",
          label: "Launch arguments",
          description: t("Additional CLI arguments passed to codex app-server on session start."),
          control: "text",
        },
      ];
    case "antigravity": {
      const authMethod = readRuntimeField(inst, "authMethod", "oauth-personal");
      const fields: ProviderRuntimeFieldSpec[] = [
        {
          key: "authMethod",
          label: "Sign-in method",
          description: t(
            "Google account and Gemini Enterprise use your existing plan. Gemini API key and Agent Platform charge per use to your key or Google Cloud project.",
          ),
          control: "select",
          defaultValue: "oauth-personal",
          options: [
            { value: "oauth-personal", label: "Google account" },
            { value: "oauth-business", label: "Gemini Enterprise" },
            { value: "gemini-api-key", label: "Gemini API key" },
            { value: "agent-platform", label: "Agent Platform (Vertex AI)" },
          ],
        },
      ];
      if (authMethod === "gemini-api-key" || authMethod === "agent-platform") {
        fields.push({
          key: "apiKey",
          label: "API key",
          description: t("Gemini or Vertex AI express key. Stored separately on the host."),
          placeholder: t("Not set"),
          control: "password",
        });
      }
      if (authMethod === "oauth-business" || authMethod === "agent-platform") {
        fields.push(
          {
            key: "gcpProject",
            label: "GCP project",
            description: t(
              "Required for Gemini Enterprise. Agent Platform uses it when no API key is set.",
            ),
            placeholder: "my-project-id",
            control: "text",
          },
          {
            key: "gcpLocation",
            label: "GCP location",
            description: t("Region for Gemini Enterprise or Agent Platform."),
            placeholder: "us-central1",
            control: "text",
          },
        );
      }
      fields.push({
        key: "binaryPath",
        label: "Executable path",
        description: t("Custom ACP executable. Leave empty to select automatically."),
        placeholder: t("Automatic"),
        control: "text",
      });
      return fields;
    }
    case "pi":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: "Pi" }),
          placeholder: "pi",
          control: "text",
        },
        {
          key: "launchArgs",
          label: "Launch arguments",
          description: t("Additional CLI arguments passed to pi --mode rpc on session start."),
          control: "text",
        },
      ];
    case "fx":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the fx binary. All fx instances on this machine share its fx login."),
          placeholder: "fx",
          control: "text",
        },
      ];
    case "kiro":
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: "Kiro" }),
          placeholder: "kiro-cli",
          control: "text",
        },
      ];
    case "acpRegistry":
      return [
        {
          key: "acpSource",
          label: "ACP source",
          description: "",
          control: "select",
          defaultValue: "registry",
          options: [
            { value: "registry", label: "ACP Registry" },
            { value: "local", label: "Local command" },
          ],
        },
        {
          key: "agentId",
          label: "Registry agent ID",
          description: t(
            "Agent identifier from the official ACP Registry, for example 'devin'.",
          ),
          placeholder: "devin",
          control: "text",
        },
        {
          key: "binaryPath",
          label: "Executable override",
          description: t(
            "Executable on this environment. For registry agents, this overrides the distribution executable while keeping its arguments and environment.",
          ),
          placeholder: t("Registry default"),
          control: "text",
        },
        {
          key: "authMethodId",
          label: "Authentication method",
          description: t(
            "Optional ACP authentication method ID. By default, the first agent-managed method is selected.",
          ),
          placeholder: "auto",
          control: "text",
        },
      ];
    case "cursor":
      return [];
    default:
      return [
        {
          key: "binaryPath",
          label: "Executable path",
          description: t("Path to the %{name} executable.", { name: inst.displayName }),
          placeholder: KIND_BIN_NAMES[inst.driver] ?? "",
          control: "text",
        },
      ];
  }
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
  { id: "maintenance", label: "Maintenance", icon: "wrench", group: "More" },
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
  controlWidth?: number;
  onReset?: () => void;
  resetLabel?: string;
  preview?: JSX.Element;
  children?: JSX.Element;
  searchId?: string;
}) {
  let rowRef: ViewRef | null = null;
  const isTarget = () => {
    const tg = settingsSearchTarget();
    if (!tg) return false;
    if (props.searchId && tg.id === props.searchId) return true;
    return normalizeSearchText(tg.title) === normalizeSearchText(props.label);
  };
  effect(() => {
    if (!isTarget() || !rowRef) return;
    const nonce = settingsSearchTarget()?.nonce;
    rowRef.reveal({ vertical: "center" });
    if (nonce !== undefined) {
      setTimeout(() => clearSettingsSearchTarget(nonce), 1600);
    }
  });
  return (
    <View
      ref={(r) => {
        rowRef = r;
      }}
      testID={isTarget() ? "settings-search-target" : undefined}
      class={
        (props.first ? "" : "border-t border-border/50") +
        (isTarget() ? " bg-accent/40 rounded-md" : "")
      }
    >
    <View class="flex-row items-start gap-8 py-3">
      <View class="flex-1 min-w-0 gap-1">
        <View class="flex-row items-center gap-1.5">
          <Text class="text-sm font-medium text-foreground">{props.label}</Text>
          {props.onReset ? (
            <Button
              class="size-5 items-center justify-center rounded hover:bg-accent"
              accessibilityLabel={props.resetLabel ?? t("Reset to default")}
              tooltip={t("Reset to default")}
              onPress={props.onReset}
            >
              <Icon name="undo-2" size={12} />
            </Button>
          ) : null}
        </View>
        <Text class="text-xs leading-normal text-muted-foreground">{props.description}</Text>
      </View>
      <View class="shrink-0" style={{ width: props.controlWidth ?? 240 }}>
        {props.children}
      </View>
    </View>
    {props.preview}
    </View>
  );
}

function SettingsModalDialog(props: {
  title: string;
  description?: string;
  width?: number;
  testID?: string;
  onClose: () => void;
  footer: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <View
      class="items-center justify-center bg-background/60 p-6"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 45 }}
    >
      <View
        testID={props.testID}
        class="max-w-[94%] max-h-[86%] bg-background border border-border rounded-xl overflow-hidden flex-col"
        style={{ width: props.width ?? 520 }}
      >
        <View class="px-5 py-3.5 border-b border-border/60 flex-row items-start gap-3">
          <View class="flex-1 gap-0.5">
            <Text class="text-base font-semibold text-foreground">{props.title}</Text>
            {props.description ? (
              <Text class="text-xs text-muted-foreground">{props.description}</Text>
            ) : null}
          </View>
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Close")}
            onPress={props.onClose}
          >
            <Icon name="x" size={15} />
          </Button>
        </View>
        <Scroll class="flex-1 min-h-0 max-h-[640px]">
          <View class="px-5 py-4 gap-3">{props.children}</View>
        </Scroll>
        <View class="px-5 py-3 border-t border-border/60 flex-row items-center justify-end gap-2">
          {props.footer}
        </View>
      </View>
    </View>
  );
}

function SliderControl(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <View class="flex-row items-center gap-3">
      <View class="min-w-12 rounded-md bg-muted px-2 py-1 items-center justify-center">
        <Text class="font-mono text-xs font-medium tabular-nums text-foreground">
          {props.format ? props.format(props.value) : props.value}
        </Text>
      </View>
      <Slider
        class="flex-1"
        trackClass="h-6 justify-center"
        indicatorClass="h-1.5 rounded-full bg-border"
        rangeClass="rounded-full bg-primary"
        thumbClass="size-4 rounded-full border-2 border-primary bg-background"
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        accessibilityLabel={props.label}
        onChange={(e) => props.onChange(Number(e.value))}
      />
    </View>
  );
}

function SettingsSwitch(props: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View class="flex-row justify-end">
      <Switch
        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
        checked={props.checked}
        disabled={props.disabled}
        accessibilityLabel={props.label}
        onChange={(e) => props.onChange(e.checked)}
      />
    </View>
  );
}

/** Switch for scoped (server) settings: shows a Mixed caption when the
 * all-environments scope disagrees across environments. */
function ScopedSettingsSwitch(props: {
  checked: boolean;
  mixed?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return props.mixed ? (
    <View class="flex-row items-center gap-2 justify-end">
      <Text class="text-xs text-muted-foreground">{t("Mixed")}</Text>
      <SettingsSwitch checked={props.checked} label={props.label} onChange={props.onChange} />
    </View>
  ) : (
    <SettingsSwitch checked={props.checked} label={props.label} onChange={props.onChange} />
  );
}

/** Static Mixed select box (original Mixed trigger label). */
function MixedSelectBox(props: { label: string }) {
  return (
    <View
      class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2"
      accessibilityLabel={props.label}
    >
      <Text class="flex-1 text-sm text-muted-foreground">{t("Mixed")}</Text>
      <Icon name="chevron-down" size={14} />
    </View>
  );
}
/** Folded settings section (original FoldedSettingsSection, inside variant):
 * header row with title, summary and optional control; card body when open. */
function FoldedSettingsSection(props: {
  title: string;
  summary?: string | null;
  control?: JSX.Element;
  children?: JSX.Element;
}) {
  const open = signal(false);
  return (
    <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 overflow-hidden">
      <View class="flex-row items-center gap-2 px-4 py-2">
        <Button
          class="flex-1 flex-row items-center gap-2 min-w-0 h-8"
          accessibilityLabel={props.title}
          onPress={() => open.set(!open())}
        >
          <Icon name={open() ? "chevron-down" : "chevron-right"} size={16} color={token("muted-foreground")} />
          <Text class="text-sm font-medium text-foreground shrink-0">{props.title}</Text>
          {props.summary ? (
            <Text class="flex-1 text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
              {props.summary}
            </Text>
          ) : null}
        </Button>
        {props.control}
      </View>
      {open() ? <View class="border-t border-border/60 px-4">{props.children}</View> : null}
    </View>
  );
}

const PEER_ACCESS_META: Record<
  PeerLinkAccess,
  { label: TranslationKey; description: TranslationKey; icon: string }
> = {
  "read-only": {
    label: "Read only",
    description: "Read projects and threads. Cannot start, message or change anything.",
    icon: "eye",
  },
  "approval-required": {
    label: "Supervised",
    description: "Ask before commands and file changes.",
    icon: "shield",
  },
  "auto-accept-edits": {
    label: "Auto-accept edits",
    description: "Auto-approve edits, ask before other actions.",
    icon: "square-pen",
  },
  auto: {
    label: "Auto",
    description: "Supported providers approve routine actions; others still ask.",
    icon: "shield-check",
  },
  "full-access": {
    label: "Full access",
    description: "Allow commands and edits without prompts.",
    icon: "shield-off",
  },
};
function MiniSelect(props: {
  /** null shows the placeholder (the original "Mixed" trigger label). */
  value: string | null;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  accessibilityLabel: string;
  placeholder?: string;
}) {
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
          <Text class="flex-1 text-sm text-foreground">
            {props.value === null
              ? (props.placeholder ?? "")
              : (props.options.find((o) => o.value === props.value)?.label ??
                props.options[0]?.label ??
                "")}
          </Text>
          <Icon name="chevron-down" size={14} />
        </View>
      }
      value={props.value ?? undefined}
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
  /** Effective selection shown in the trigger while value is null (the
   * original settings rows resolve the inherited default model). */
  displayValue?: ModelSelection | null;
  /** Compact trigger like the original ProviderModelPicker in settings:
   * provider brand icon + model label, no chevron. */
  brandIcon?: boolean;
  onChange: (sel: ModelSelection | null) => void;
  noneLabel?: string;
  /** Shown in the trigger instead of the value (the original "Mixed"). */
  triggerLabel?: string;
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
  const options = [
    ...(props.noneLabel ? [{ value: NONE, label: props.noneLabel }] : []),
    ...entries.map((e) => ({ value: e.value, label: e.label })),
  ];
  const shownSelection = props.value ?? props.displayValue ?? null;
  const shownBrand =
    props.brandIcon && shownSelection ? brandIconName(shownSelection.providerID) : null;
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
          {shownBrand ? <Icon name={shownBrand} size={14} /> : null}
          <Text class="flex-1 text-sm text-foreground">
            {props.triggerLabel !== undefined
              ? props.triggerLabel
              : props.brandIcon
                ? (shownSelection?.label ?? props.noneLabel ?? "")
                : props.value
                  ? (entries.find(
                      (e) =>
                        e.value === `${props.value!.providerID}::${props.value!.modelID}`,
                    )?.label ?? `${props.value.providerID} · ${props.value.modelID}`)
                  : (props.noneLabel ?? "")}
          </Text>
          {props.brandIcon ? null : <Icon name="chevron-down" size={14} />}
        </View>
      }
      value={
        props.value
          ? `${props.value.providerID}::${props.value.modelID}`
          : (options[0]?.value ?? NONE)
      }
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
  class?: string;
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
      class={props.class ?? "w-full text-sm px-2 py-1.5 border border-border rounded-md"}
    />
  );
}

/** Multiline sibling of DraftInput (local-draft pattern, fixed height). */
function DraftMultilineInput(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  accessibilityLabel: string;
  class?: string;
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
      multiline
      value={draft()}
      onChange={(e) => {
        draft.set(e.value);
        lastSent = e.value;
        props.onChange(e.value);
      }}
      placeholder={props.placeholder}
      accessibilityLabel={props.accessibilityLabel}
      class={
        props.class ??
        "w-full h-[104px] text-sm px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
      }
    />
  );
}

function RetentionInput(props: {
  label: string;
  value: number | null;
  min: number;
  onChange: (n: number | null) => void;
  /** Shown while the targets differ (the original "Mixed" label). */
  placeholder?: string;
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
      placeholder={props.placeholder ?? t("Never")}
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

/** Folds power-user rows at the end of a section (original AdvancedSettings). */
function AdvancedSettings(props: { children?: JSX.Element; targetIds?: string[] }) {
  const open = signal(false);
  effect(() => {
    const tg = settingsSearchTarget();
    if (tg && props.targetIds?.includes(tg.id)) open.set(true);
  });
  return (
    <View>
      <Button
        class={`flex-row items-center gap-1.5 h-10 w-full px-4 ${open() ? "" : "rounded-b-xl"}`}
        accessibilityLabel={t("Advanced")}
        onPress={() => open.set(!open())}
      >
        <Icon name={open() ? "chevron-down" : "chevron-right"} size={14} />
        <Text class="flex-1 text-xs font-medium text-muted-foreground">{t("Advanced")}</Text>
      </Button>
      {open() ? <View>{props.children}</View> : null}
    </View>
  );
}

function PanelAnimationsPreview(props: { durationMs: number }) {
  const open = signal(true);
  const animStyle = (width?: number, height?: number): Record<string, unknown> => ({
    ...(width !== undefined ? { width: open() ? width : 0 } : {}),
    ...(height !== undefined ? { height: open() ? height : 0 } : {}),
    transitionProperty: "all",
    transitionDuration: `${props.durationMs}ms`,
    transitionTimingFunction: "ease-out",
  });
  return (
    <Button
      class="h-10 w-full flex-row overflow-hidden rounded-lg border border-border bg-background p-1 shadow-xs/5"
      accessibilityLabel={t("Replay panel animation preview")}
      onPress={() => open.set(!open())}
    >
      <View class="h-full shrink-0 overflow-hidden rounded-md bg-sidebar" style={animStyle(16)} />
      <View class="flex-1 min-w-0 flex-col px-1">
        <View class="flex-1 min-h-0 flex-col gap-1 pt-1">
          <View class="h-0.5 w-full rounded-full bg-muted-foreground/25" />
          <View class="h-0.5 w-4/5 rounded-full bg-muted-foreground/20" />
          <View class="h-0.5 w-3/5 rounded-full bg-muted-foreground/15" />
        </View>
        <View
          class="flex shrink-0 items-center overflow-hidden bg-foreground/5 px-2"
          style={{ ...animStyle(undefined, 8), borderTopWidth: open() ? 1 : 0 }}
        >
          <View class="h-px w-2/3 rounded-full bg-muted-foreground/25" />
        </View>
      </View>
      <View class="h-full shrink-0 overflow-hidden rounded-md bg-muted" style={animStyle(20)} />
    </Button>
  );
}

/** Font family text input with a local draft, committed on blur/Enter
 *  (original FontFamilySettingsRow text-entry fallback; NSH has no
 *  installed-font enumeration, so the picker is a text field whose
 *  placeholder is the resolved default family label). */
function FontFamilyInput(props: {
  value: string;
  placeholder: string;
  accessibilityLabel: string;
  onCommit: (v: string) => void;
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
  const commit = () => {
    const v = draft().trim();
    lastSent = v;
    draft.set(v);
    props.onCommit(v);
  };
  return (
    <Input
      value={draft()}
      onChange={(e) => draft.set(e.value)}
      onBlur={commit}
      onSubmit={commit}
      placeholder={props.placeholder}
      accessibilityLabel={props.accessibilityLabel}
      class="w-full text-sm px-2 py-1.5 border border-border rounded-md bg-background"
    />
  );
}

const DIFF_PREVIEW_PATCH = [
  "diff --git a/src/formatUser.ts b/src/formatUser.ts",
  "--- a/src/formatUser.ts",
  "+++ b/src/formatUser.ts",
  "@@ -1,3 +1,3 @@",
  " export function formatUser(user: User) {",
  "-  return user.name.toUpperCase();",
  "+  return `${user.name} <${user.email}>`; // 0O 1lI",
  " }",
  "",
].join("\n");

/** Static stand-in for the original live composer preview (SettingsFontPreviews). */
function PromptFontPreview(props: { settings: AppearanceSettings }) {
  const fonts = resolveFonts(props.settings);
  const chip = (color: string) => ({
    color,
    backgroundColor: color + "1f",
    fontFamily: fonts.prompt,
  });
  return (
    <View class="mt-1 mb-2 rounded-lg border border-border bg-background px-3 py-2">
      <Text style={{ fontFamily: fonts.prompt, fontSize: fonts.promptSize }}>
        Use <Text style={chip("#7c3aed")}>$frontend-design</Text> to fix the flaky test in{" "}
        <Text style={chip("#ea580c")}>surface.test.ts</Text> and align the header with{" "}
        <Text style={chip("#2563eb")}>SettingsPanels.tsx</Text> before shipping.
      </Text>
    </View>
  );
}

function CodeFontPreview(props: { settings: AppearanceSettings }) {
  const fonts = resolveFonts(props.settings);
  return (
    <View class="mt-1 mb-2">
      <DiffView
        patch={DIFF_PREVIEW_PATCH}
        layout="unified"
        fontFamily={fonts.code}
        fontSize={fonts.codeSize}
        softWrap={props.settings.wordWrap}
        class="w-full"
        style={{ height: 168 }}
      />
    </View>
  );
}

/** Static stand-in for the original Ghostty terminal preview (SettingsFontPreviews transcript). */
function TerminalFontPreview(props: { settings: AppearanceSettings }) {
  const fonts = resolveFonts(props.settings);
  const dim = token("muted-foreground");
  const green = "#22c55e";
  const cyan = "#06b6d4";
  const blue = "#3b82f6";
  const red = "#ef4444";
  const yellow = "#eab308";
  const prompt = (
    <>
      <Text style={{ color: green, fontWeight: "bold" }}>→</Text>{" "}
      <Text style={{ color: cyan, fontWeight: "bold" }}>t3code</Text>{" "}
      <Text style={{ color: blue, fontWeight: "bold" }}>git:(</Text>
      <Text style={{ color: red, fontWeight: "bold" }}>main</Text>
      <Text style={{ color: blue, fontWeight: "bold" }}>)</Text>{" "}
      <Text style={{ color: yellow, fontWeight: "bold" }}>✗</Text>{" "}
    </>
  );
  const line = (children: JSX.Element) => (
    <Text style={{ fontFamily: fonts.terminal, fontSize: fonts.terminalSize }}>{children}</Text>
  );
  return (
    <View class="mt-1 mb-2 rounded-lg border border-border bg-background px-3 py-2">
      {line(
        <>
          {prompt}
          {"vpr dev"}
        </>,
      )}
      {line(<>{""}</>)}
      {line(
        <>
          {"  "}
          <Text style={{ color: green, fontWeight: "bold" }}>VITE</Text>
          <Text style={{ color: green }}> v7.1.1</Text>
          <Text style={{ color: dim }}>{"  ready in "}</Text>
          <Text style={{ fontWeight: "bold" }}>1.24s</Text>
        </>,
      )}
      {line(<>{""}</>)}
      {line(
        <>
          {"  "}
          <Text style={{ color: green }}>→</Text>
          <Text style={{ color: dim }}> Local:</Text>
          {"    "}
          <Text style={{ color: cyan, textDecorationLine: "underline" }}>http://127.0.0.1:5173/</Text>
        </>,
      )}
      {line(
        <>
          {"  "}
          <Text style={{ color: green }}>→</Text>
          <Text style={{ color: dim }}> Network:</Text>
          {"  "}
          <Text style={{ color: cyan, textDecorationLine: "underline" }}>http://192.168.1.24:5173/</Text>
        </>,
      )}
      {line(<>{""}</>)}
      {line(
        <>
          {"  "}
          <Text style={{ color: green, fontWeight: "bold" }}>✓ 85 passed</Text>
          {"   "}
          <Text style={{ color: yellow, fontWeight: "bold" }}>△ 2 warnings</Text>
          {"   "}
          <Text style={{ color: red, fontWeight: "bold" }}>✗ 0 failed</Text>
        </>,
      )}
      {line(<>{""}</>)}
      {line(
        <>
          {" "}
          <Text style={{ backgroundColor: green, color: "#000000" }}> READY </Text>
          <Text style={{ color: dim }}>{" watching for changes, press "}</Text>
          <Text style={{ fontWeight: "bold" }}>q</Text>
          <Text style={{ color: dim }}> to quit</Text>
        </>,
      )}
      {line(<>{prompt}</>)}
    </View>
  );
}

const ROW_ITEM_ICONS: Record<Exclude<SidebarRowItemId, "spacer">, string> = {
  title: "type",
  projectIcon: "square-dashed",
  projectName: "folder",
  environment: "laptop",
  branch: "git-branch",
  terminals: "terminal",
  pullRequest: "git-pull-request",
  issues: "info",
  agents: "cpu",
  subagents: "bot",
  time: "clock",
};

const SKETCH_ROWS: ReadonlyArray<{ key: string; lines: ReadonlyArray<boolean> }> = [
  { key: "full", lines: [true, true, true] },
  { key: "title-only", lines: [false, true, false] },
  { key: "no-last-line", lines: [true, true, false] },
];
const SKETCH_LINE_WIDTHS = ["60%", "100%", "80%"] as const;

function HeightSketch(props: { same: boolean }) {
  return (
    <View class="shrink-0 flex-col gap-1 rounded-md bg-muted p-1.5 border border-border" style={{ width: 96 }}>
      {SKETCH_ROWS.map((row) => (
        <View class="flex-col gap-1 rounded-sm bg-background px-2 py-1.5 border border-border/70">
          {row.lines.map((present, line) =>
            present || props.same ? (
              <View
                class="h-1 rounded-full"
                style={{
                  width: SKETCH_LINE_WIDTHS[line],
                  backgroundColor: present
                    ? line === 1
                      ? token("foreground")
                      : token("muted-foreground")
                    : undefined,
                  opacity: present ? (line === 1 ? 0.7 : 0.5) : 0,
                }}
              />
            ) : null,
          )}
        </View>
      ))}
    </View>
  );
}

function FontRow(props: {
  label: string;
  description: string;
  family: string;
  defaultFamilyLabel: string;
  onFamily: (v: string) => void;
  size: number;
  minSize: number;
  maxSize: number;
  onSize: (v: number) => void;
  defaultSize: number;
  onResetRow: () => void;
  resetLabel: string;
  first?: boolean;
  preview?: JSX.Element;
}) {
  const showReset = props.family.trim() !== "" || props.size !== props.defaultSize;
  const sizeOptions: { value: string; label: string }[] = [];
  for (let px = props.minSize; px <= props.maxSize; px++) {
    sizeOptions.push({ value: String(px), label: `${px} px` });
  }
  return (
    <SettingRow
      label={props.label}
      description={props.description}
      first={props.first}
      controlWidth={272}
      preview={props.preview}
      onReset={showReset ? props.onResetRow : undefined}
      resetLabel={props.resetLabel}
    >
      <View class="flex-row items-center gap-2">
        <View class="flex-1 min-w-0" style={{ width: 176 }}>
          <FontFamilyInput
            value={props.family}
            placeholder={props.defaultFamilyLabel}
            accessibilityLabel={`${props.label} family`}
            onCommit={props.onFamily}
          />
        </View>
        <View style={{ width: 88 }} class="shrink-0">
          <MiniSelect
            value={String(props.size)}
            options={sizeOptions}
            accessibilityLabel={`${props.label} size`}
            onChange={(v) => {
              const n = Number(v);
              if (Number.isInteger(n) && n >= props.minSize && n <= props.maxSize) props.onSize(n);
            }}
          />
        </View>
      </View>
    </SettingRow>
  );
}


type McpDialogMode =
  | { kind: "add" }
  | { kind: "edit"; name: string; config: McpServerConfig }
  | { kind: "import"; name: string; server: AgentMcpServerLike };

function mcpServerNoteCopy(kind: McpServerNoteKind): { label: string; detail: string } {
  switch (kind) {
    case "signed-in-turned-off":
      return {
        label: t("Turned off"),
        detail: t("Turned off in settings. T3 Code still holds its sign-in."),
      };
    case "signed-in-local":
      return {
        label: t("Local"),
        detail: t("Runs on this machine. T3 Code still holds its sign-in."),
      };
    case "signed-in-insecure":
      return {
        label: t("Plain HTTP"),
        detail: t("Plain HTTP to another machine; T3 Code won't send it a sign-in. T3 Code still holds its sign-in."),
      };
    case "unreachable":
      return {
        label: t("Unreachable"),
        detail: t("Couldn't reach it to check for a sign-in."),
      };
    case "headers":
      return {
        label: t("Uses headers"),
        detail: t("Uses the headers set here. Every agent gets it."),
      };
    case "no-sign-in":
      return {
        label: t("No sign-in"),
        detail: t("Needs no sign-in. Every agent gets it."),
      };
    case "local":
      return {
        label: t("Local"),
        detail: t("Runs on this machine; agents start it themselves."),
      };
    case "insecure":
      return {
        label: t("Plain HTTP"),
        detail: t("Plain HTTP to another machine; T3 Code won't send it a sign-in."),
      };
    case "turned-off":
      return { label: t("Turned off"), detail: t("Turned off in settings.") };
  }
}

function mcpProblemText(problem: McpServerDraftProblem): string {
  switch (problem.field) {
    case "name":
      return problem.reason === "taken"
        ? t("T3 Code already has a server with this name.")
        : t("Use lowercase letters, digits, - and _, starting with a letter.");
    case "command":
      return t("Enter the command that starts the server.");
    case "url":
      return problem.reason === "missing"
        ? t("Enter the server's URL.")
        : t("Enter an http:// or https:// URL.");
    case "clientId":
      return t("Enter the client ID you registered.");
    case "issuer":
    case "tokenEndpoint":
      return t("Enter an http:// or https:// URL.");
    case "variable":
      return problem.reason === "name"
        ? t("Give it a name without spaces.")
        : problem.reason === "duplicate"
          ? t("This name is already used above.")
          : t("Enter a value, or remove it.");
  }
}

function McpField(props: {
  label: string;
  problem?: McpServerDraftProblem;
  children?: JSX.Element;
}) {
  return (
    <View class="gap-1.5">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      {props.children}
      {props.problem ? (
        <Text class="text-xs" style={{ color: "#dc2626" }}>
          {mcpProblemText(props.problem)}
        </Text>
      ) : null}
    </View>
  );
}

const MCP_INPUT_CLASS =
  "w-full h-8 text-sm px-2.5 border border-border rounded-md bg-background text-foreground";

function McpVariableRow(props: {
  variable: McpVariableDraft;
  http: boolean;
  problem?: McpServerDraftProblem;
  onChange: (patch: Partial<McpVariableDraft>) => void;
  onRemove: () => void;
}) {
  const saved = keepsSavedValue(props.variable);
  return (
    <View class="gap-1">
      <View class="flex-row items-center gap-2">
        <View style={{ width: 176 }} class="shrink-0">
          <Input
            value={props.variable.name}
            onChange={(e) => props.onChange({ name: e.value })}
            placeholder={props.http ? "Authorization" : "API_KEY"}
            accessibilityLabel={props.http ? t("Header name") : t("Variable name")}
            class={MCP_INPUT_CLASS}
          />
        </View>
        <Input
          value={props.variable.value}
          masked={props.variable.sensitive}
          onChange={(e) => props.onChange({ value: e.value })}
          placeholder={saved ? t("Saved. Type to replace it.") : t("Value")}
          accessibilityLabel={
            props.http
              ? t("Value of header %{name}", { name: props.variable.name })
              : t("Value of %{name}", { name: props.variable.name })
          }
          class="flex-1 min-w-0 h-8 text-sm px-2.5 border border-border rounded-md bg-background text-foreground"
        />
        <Checkbox
          checked={props.variable.sensitive}
          disabled={saved}
          onChange={(e) => props.onChange({ sensitive: e.checked })}
          accessibilityLabel={t("Secret")}
          class="flex-row items-center gap-2 shrink-0"
          indicatorClass="size-4 rounded border border-border items-center justify-center checked:bg-primary opacity-100"
          indicator={<Icon name="check" size={11} />}
        >
          <Text class="text-sm text-foreground">{t("Secret")}</Text>
        </Checkbox>
        <Button
          class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={props.http ? t("Remove header") : t("Remove variable")}
          onPress={props.onRemove}
        >
          <Icon name="x" size={14} color="#dc2626" />
        </Button>
      </View>
      {props.problem ? (
        <Text class="text-xs" style={{ color: "#dc2626" }}>
          {mcpProblemText(props.problem)}
        </Text>
      ) : null}
    </View>
  );
}

function McpServerDialogView(props: {
  mode: McpDialogMode;
  takenNames: ReadonlySet<string>;
  serverExists: boolean;
  onClose: () => void;
  onSave: (name: string, config: McpServerConfig) => Promise<boolean>;
}) {
  const mode = props.mode;
  const initialDraft: McpServerDraft =
    mode.kind === "add"
      ? draftOf("")
      : mode.kind === "edit"
        ? draftOf(mode.name, mode.config.transport)
        : draftOf(mode.name, mode.server.transport);
  const draft = signal<McpServerDraft>(initialDraft);
  const attempted = signal(false);
  const saveError = signal<string | null>(null);
  const removed = mode.kind === "edit" && !props.serverExists;
  const problem = () => (attempted() ? draftProblem(draft(), props.takenNames) : undefined);
  const update = (patch: Partial<McpServerDraft>) => draft.set({ ...draft(), ...patch });
  const updateVariable = (id: number, patch: Partial<McpVariableDraft>) =>
    update({
      variables: draft().variables.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    });
  const submit = async () => {
    attempted.set(true);
    if (removed) return;
    if (draftProblem(draft(), props.takenNames) !== undefined) return;
    const name = draft().name.trim();
    const ok = await props.onSave(
      name,
      configOf(draft(), mode.kind === "edit" ? mode.config : undefined),
    );
    if (ok) props.onClose();
    else saveError.set(t("Could not save MCP server."));
  };
  const http = draft().kind === "http";
  const title =
    mode.kind === "add"
      ? t("Add an MCP server")
      : mode.kind === "edit"
        ? t("Edit %{server}", { server: mode.name })
        : t("Add %{server} to T3 Code", { server: mode.name });
  const description =
    mode.kind === "import"
      ? t("Every agent gets it from T3 Code. The agent's own config stays as it is.")
      : t("Every agent in this environment gets it.");
  return (
    <SettingsModalDialog
      testID="mcp-server-dialog"
      title={title}
      description={description}
      width={576}
      onClose={props.onClose}
      footer={
        <>
          <Button
            class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Cancel")}
            onPress={props.onClose}
          >
            <Text class="text-sm text-foreground">{t("Cancel")}</Text>
          </Button>
          <Button
            class="h-8 px-3 items-center justify-center rounded-md bg-primary"
            accessibilityLabel={mode.kind === "edit" ? t("Save") : t("Add server")}
            disabled={removed}
            onPress={() => void submit()}
          >
            <Text class="text-sm font-medium text-primary-foreground">
              {mode.kind === "edit" ? t("Save") : t("Add server")}
            </Text>
          </Button>
        </>
      }
    >
      <View class="gap-4">
        {mode.kind === "import" && mode.server.dropped?.length ? (
          <Text class="text-xs text-muted-foreground">
            {t("T3 Code doesn't keep these settings: %{dropped}.", {
              dropped: mode.server.dropped.join(", "),
            })}
          </Text>
        ) : null}
        {removed ? (
          <Text class="text-xs text-red-600">{t("This MCP server no longer exists.")}</Text>
        ) : null}
        {saveError() ? <Text class="text-xs text-red-600">{saveError()}</Text> : null}
        <McpField label={t("Name")} problem={problem()?.field === "name" ? problem() : undefined}>
          <Input
            value={draft().name}
            disabled={mode.kind === "edit"}
            onChange={(e) => update({ name: e.value })}
            accessibilityLabel={t("Name")}
            class={MCP_INPUT_CLASS}
          />
        </McpField>
        {mode.kind === "add" ? (
          <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5" style={{ width: 220 }}>
            <SegmentedOption
              label={t("Command")}
              small
              selected={draft().kind === "stdio"}
              onPress={() => update({ kind: "stdio" })}
            />
            <SegmentedOption
              label={t("URL")}
              small
              selected={draft().kind === "http"}
              onPress={() => update({ kind: "http" })}
            />
          </View>
        ) : null}
        {http ? (
          <McpField label={t("URL")} problem={problem()?.field === "url" ? problem() : undefined}>
            <Input
              value={draft().url}
              onChange={(e) => update({ url: e.value })}
              placeholder="https://"
              accessibilityLabel={t("URL")}
              class={MCP_INPUT_CLASS}
            />
          </McpField>
        ) : (
          <>
            <McpField
              label={t("Command")}
              problem={problem()?.field === "command" ? problem() : undefined}
            >
              <Input
                value={draft().command}
                onChange={(e) => update({ command: e.value })}
                placeholder="npx"
                accessibilityLabel={t("Command")}
                class={MCP_INPUT_CLASS}
              />
            </McpField>
            <McpField label={t("Arguments, one per line")}>
              <Input
                multiline
                value={draft().args}
                onChange={(e) => update({ args: e.value })}
                accessibilityLabel={t("Arguments, one per line")}
                class="w-full h-[76px] text-sm px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              />
            </McpField>
          </>
        )}
        <View class="gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-sm font-medium text-foreground">
              {http ? t("Headers") : t("Environment variables")}
            </Text>
            <Button
              class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent"
              accessibilityLabel={http ? t("Add header") : t("Add variable")}
              onPress={() =>
                update({ variables: [...draft().variables, newVariableDraft()] })
              }
            >
              <Icon name="plus" size={13} />
              <Text class="text-sm text-foreground">{http ? t("Add header") : t("Add variable")}</Text>
            </Button>
          </View>
          {draft().variables.map((variable) => {
            const prob = problem();
            return (
            <McpVariableRow
              variable={variable}
              http={http}
              problem={prob?.field === "variable" && prob.id === variable.id ? prob : undefined}
              onChange={(patch) => updateVariable(variable.id, patch)}
              onRemove={() =>
                update({ variables: draft().variables.filter((v) => v.id !== variable.id) })
              }
            />
            );
          })}
          <Text class="text-xs text-muted-foreground">
            {t("Write %{name} to read a value from the environment's variables instead of saving it here.", {
              name: "${NAME}",
            })}
          </Text>
        </View>
        {http ? (
          <View class="gap-3">
            <View class="flex-row items-center justify-between gap-2">
              <Text class="text-sm font-medium text-foreground">{t("Client registration")}</Text>
              <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5" style={{ width: 220 }}>
                <SegmentedOption
                  label={t("Automatic")}
                  small
                  selected={!draft().oauth.manual}
                  onPress={() => update({ oauth: { ...draft().oauth, manual: false } })}
                />
                <SegmentedOption
                  label={t("Manual")}
                  small
                  selected={draft().oauth.manual}
                  onPress={() => update({ oauth: { ...draft().oauth, manual: true } })}
                />
              </View>
            </View>
            <Text class="text-xs text-muted-foreground">
              {draft().oauth.manual
                ? t("Use a client you registered with the server, for servers such as Google's that don't let T3 Code register one.")
                : t("T3 Code registers a client itself when the server signs in with OAuth and allows it.")}
            </Text>
            {draft().oauth.manual ? (
              <>
                <McpField
                  label={t("Client ID")}
                  problem={problem()?.field === "clientId" ? problem() : undefined}
                >
                  <Input
                    value={draft().oauth.clientId}
                    onChange={(e) => update({ oauth: { ...draft().oauth, clientId: e.value } })}
                    accessibilityLabel={t("Client ID")}
                    class={MCP_INPUT_CLASS}
                  />
                </McpField>
                <McpField label={t("Client secret")}>
                  <Input
                    value={draft().oauth.clientSecret}
                    masked
                    onChange={(e) => update({ oauth: { ...draft().oauth, clientSecret: e.value } })}
                    placeholder={
                      draft().oauth.secretSaved
                        ? t("Saved. Type to replace it.")
                        : t("Only if the client has one")
                    }
                    accessibilityLabel={t("Client secret")}
                    class={MCP_INPUT_CLASS}
                  />
                </McpField>
                <McpField
                  label={t("Issuer, if not the server's own")}
                  problem={problem()?.field === "issuer" ? problem() : undefined}
                >
                  <Input
                    value={draft().oauth.issuer}
                    onChange={(e) => update({ oauth: { ...draft().oauth, issuer: e.value } })}
                    placeholder="https://"
                    accessibilityLabel={t("Issuer, if not the server's own")}
                    class={MCP_INPUT_CLASS}
                  />
                </McpField>
                <McpField
                  label={t("Token endpoint, if not on the issuer's address")}
                  problem={problem()?.field === "tokenEndpoint" ? problem() : undefined}
                >
                  <Input
                    value={draft().oauth.tokenEndpoint}
                    onChange={(e) => update({ oauth: { ...draft().oauth, tokenEndpoint: e.value } })}
                    placeholder="https://"
                    accessibilityLabel={t("Token endpoint, if not on the issuer's address")}
                    class={MCP_INPUT_CLASS}
                  />
                </McpField>
              </>
            ) : null}
          </View>
        ) : null}
      </View>
    </SettingsModalDialog>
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
  projects: { id: string; name: string; path?: string; envId?: string; pinned?: boolean; archived?: boolean; icon?: ProjectIconOverride | null }[];
  projectSettings: ProjectSettingsMap;
  onProjectChange: (projectId: string, patch: Partial<ProjectDefaults>) => void;
  worktree: WorktreeSettings;
  onWorktreeChange: (patch: Partial<WorktreeSettings>) => void;
  sourceControl: SourceControlSettings;
  onSourceControlChange: (patch: Partial<SourceControlSettings>) => void;
  catalog: ModelCatalog | null;
  onRunProjectAction: (projectId: string, action: ProjectAction) => void;
  onRenameProject: (projectId: string, name: string) => void;
  onProjectOverrideChange: (projectId: string, patch: Partial<ProjectOverride>) => void;
  onRemoveProject: (projectId: string) => void;
  projectOverrides: ProjectOverridesMap;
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
  onCreateBot: (input: { name: string; purpose: string; template: BotTemplateId; model: ModelSelection | null; icon: string; iconColor: ProjectIconColor }) => BotRecord;
  onUpdateBot: (slug: string, patch: { title?: string; purpose?: string; model?: ModelSelection | null }) => void;
  onDeleteBot: (slug: string) => void;
  onSaveBotFiles: (slug: string, files: { soul: string; memory: string; memoryFiles: BotRecord["memoryFiles"]; purpose?: string }) => void;
  onOpenBotHomeChat: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onConsumeBotTargets: () => void;
  onRestoreAppearanceDefaults: () => void;
  providerProbes: Record<string, CachedProviderProbe>;
  onProviderProbesChange: (next: Record<string, CachedProviderProbe>) => void;
  onRefreshCatalog?: () => void;
  favorites: string[];
  onToggleFavoriteModel: (key: string) => void;
  usageSources: UsageSource[];
  onUsageSourcesChange: (next: UsageSource[]) => void;
  textGenerators: Record<string, TextGeneratorEntry>;
  onTextGeneratorsChange: (next: Record<string, TextGeneratorEntry>) => void;
  onInstallRequest?: (inst: ProviderInstance) => void;
  secretProviders: SecretProviderEntry[];
  onUpsertSecretProvider: (entry: SecretProviderEntry) => void;
  onDeleteSecretProvider: (id: string) => void;
  deviceHosts: DeviceHostsState;
  onUpsertDeviceHost: (host: DeviceHost) => void;
  onDeleteDeviceHost: (kind: DeviceHost["kind"], id: string) => void;
  environments: EnvironmentRecord[];
  onUpsertEnvironment: (env: EnvironmentRecord) => void;
  onDeleteEnvironment: (id: string) => void;
  onAddUserProject: (rec: UserProjectRecord) => void;
  envSettings: EnvironmentSettingsMap;
  onEnvSettingsChange: (envId: string, patch: Partial<EnvironmentSettingsRecord>) => void;
  settingsScopeEnv: string;
  settingsScopeProject: string;
  onSettingsScopeChange: (envId: string, projectId: string) => void;
  settingsMixed: Record<string, boolean>;
  peerLinks: Record<string, PeerLinkRecord[]>;
  onLinkEnvironment: (sourceId: string, link: PeerLinkRecord) => void;
  onUnlinkEnvironment: (sourceId: string, targetId: string) => void;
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
  onSectionChange?: (id: string) => void;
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
  // Mirror the visible section up so the app's back/forward history can
  // record settings-page locations (guarded against the echo above).
  let lastSentSection = section();
  effect(() => {
    const s = section();
    if (s !== lastSentSection) {
      lastSentSection = s;
      props.onSectionChange?.(s);
    }
  });
  const loginFor = signal<ProviderInstance | null>(null);
  const installFor = signal<ProviderInstance | null>(null);
  const NSH_ONLY_RAW: { section: string; label: TranslationKey; keywords?: string }[] = [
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
    { section: "appearance", label: "Composer context" },
    { section: "appearance", label: "Thread details" },
    { section: "appearance", label: "Sidebar thread rows" },
    { section: "appearance", label: "Panel animations" },
    { section: "appearance", label: "Prompt font" },
    { section: "appearance", label: "Terminal font" },
    { section: "appearance", label: "Word wrap" },
    { section: "appearance", label: "Separate fonts" },
    { section: "chat", label: "Rich text composer" },
    { section: "chat", label: "Send shortcut" },
    { section: "chat", label: "Show skills in slash menu" },
    { section: "general", label: "Time format", keywords: "timestamp time clock 12-hour 24-hour" },
    { section: "chat", label: "Follow-up behavior" },
    { section: "chat", label: "Open subagents and side chats in" },
    { section: "chat", label: "Tool calls in chat" },
    { section: "chat", label: "Screen reader announcements" },
    { section: "chat", label: "Screen reader window title" },
    { section: "general", label: "In-app notifications" },
    { section: "general", label: "Thread notifications" },
    { section: "general", label: "Navigation entries" },
    { section: "general", label: "Project grouping" },
    { section: "general", label: "Project order" },
    { section: "general", label: "Working section" },
    { section: "general", label: "Unpin confirmation" },
    { section: "general", label: "Archive confirmation" },
    { section: "general", label: "Delete confirmation" },
    { section: "general", label: "Terminal close confirmation" },
    { section: "general", label: "Language" },
    { section: "diffs", label: "Diff layout" },
    { section: "diffs", label: "Diff colors" },
    { section: "diffs", label: "Hide whitespace changes" },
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
    { section: "threads", label: "Add project starts in", keywords: "base directory folder browser path home" },
    { section: "threads", label: "Clone into host folders", keywords: "ghq clone destination host owner repository root layout" },
    { section: "threads", label: "Default model", keywords: "model new thread project provider reasoning effort" },
    { section: "threads", label: "Fallback model", keywords: "fallback agent provider out of usage new threads" },
    { section: "threads", label: "Permissions", keywords: "default permissions new thread default runtime mode supervised approvals auto accept edits full access" },
    { section: "threads", label: "New threads", keywords: "workspace default mode draft local worktree" },
    { section: "threads", label: "Snooze options", keywords: "snooze presets times later tonight tomorrow next week remind wake" },
    { section: "threads", label: "Resume after usage limits", keywords: "usage quota rate limit reset recover continue" },
    { section: "threads", label: "Snooze until limits reset", keywords: "usage quota rate limit reset wake recover continue" },
    { section: "threads", label: "Auto-settle merged threads", keywords: "pull request merge closed automatically sidebar" },
    { section: "threads", label: "Auto-settle inactive threads", keywords: "sidebar inactivity days no activity automatically" },
    { section: "threads", label: "Days of inactivity before auto-settle", keywords: "thread timeout activity sidebar" },
    { section: "threads", label: "Text generation model", keywords: "generated thread titles source control content default provider" },
    { section: "threads", label: "Thread title instructions", keywords: "generated thread titles prompt custom style naming rename regenerate" },
    { section: "threads", label: "Response streaming", keywords: "output token paragraph buffered wait turn legacy" },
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
    { section: "snap-shot", label: "Include app text" },
    { section: "snap-shot", label: "Capture shortcut" },
    { section: "snap-shot", label: "Capture sound" },
    { section: "snap-shot", label: "Capture flash" },
    { section: "snap-shot", label: "Capture animations" },
    { section: "secrets", label: "Secret providers", keywords: "1password credentials" },
    { section: "devices", label: "Device sources" },
    { section: "devices", label: "Local simulators" },
    { section: "devices", label: "Test connection", keywords: "ssh probe" },
    { section: "connections", label: "Environments", keywords: "add pair backend host code ssh config agent tunnel saved remote" },
    { section: "connections", label: "Local environment", keywords: "turn off on disable enable local server agents remote only restart" },
    { section: "connections", label: "Network access", keywords: "expose backend remote pairing local machine interfaces host restart" },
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
    { section: "appearance", label: "Color scheme" },
    { section: "appearance", label: "Themes" },
    { section: "appearance", label: "Render math" },
    { section: "general", label: "Show usage consumed", keywords: "usage limits bars direction used remaining quota percent" },
    { section: "general", label: "Quit shortcut", keywords: "confirmation desktop app exit direct hold double click press twice" },
    { section: "diffs", label: "Open subagents, pull requests, and changes panels proactively" },
    { section: "diffs", label: "Open pull requests in T3 Code", keywords: "pr commit links github browser external click default pull request view panel" },
  ];
  const NSH_ONLY_SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = NSH_ONLY_RAW.map((entry) => ({
    id: "nsh-" + entry.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    section: entry.section,
    title: entry.label,
    ...(entry.keywords ? { searchTerms: [entry.keywords] } : {}),
  }));
  const portedSearchKeys = new Set(
    PORTED_SETTINGS_SEARCH_ITEMS.map((item) => item.section + "|" + normalizeSearchText(item.title)),
  );
  const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
    ...PORTED_SETTINGS_SEARCH_ITEMS,
    ...KEYBINDING_SEARCH_ITEMS,
    ...NSH_ONLY_SETTINGS_SEARCH_ITEMS.filter(
      (item) => !portedSearchKeys.has(item.section + "|" + normalizeSearchText(item.title)),
    ),
  ];
  const availableSettingsSearchItems = () =>
    filterSettingsSearchItems(SETTINGS_SEARCH_INDEX, {
      secretProvidersOnlyAvailable: props.secretProviders.length > 0,
      mcpGatewayAvailable: props.labsSettings.mcpGatewayEnabled === true,
    });
  const settingsSearchResults = () =>
    searchSettingsItems(
      query(),
      availableSettingsSearchItems(),
      (message) => t(message as TranslationKey),
      (section) => sectionLabelOf(section),
    );
  const searchActiveClamped = () => {
    const r = settingsSearchResults();
    return r.length ? Math.min(searchActive(), r.length - 1) : 0;
  };
  const sectionLabelOf = (id: string) =>
    SECTIONS.find((x) => x.id === id)?.label ?? (id === "diagnostics" ? "Diagnostics" : id);
  const query = signal("");
  const searchActive = signal(0);
  const searchScrollActive = signal(true);
  const searchResultRefs = new Map<string, ViewRef>();
  effect(() => {
    const results = settingsSearchResults();
    if (!results.length || !searchScrollActive()) return;
    const item = results[Math.min(searchActive(), results.length - 1)];
    if (item) searchResultRefs.get(item.id)?.reveal({ vertical: "nearest" });
  });
  const pickSettingsSearchResult = (entry: SettingsSearchItem) => {
    const targetId = entry.targetId ?? entry.id;
    if (ADVANCED_TYPOGRAPHY_TARGET_IDS.has(targetId) && !props.settings.separateFonts) {
      props.onChange({ separateFonts: true });
    }
    revealSettingsSearchTarget(targetId, t(entry.title as TranslationKey));
    section.set(entry.section);
  };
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
              onChange={(e) => {
                query.set(e.value);
                searchActive.set(0);
                searchScrollActive.set(true);
              }}
              onKeyPress={(e) => {
                const results = settingsSearchResults();
                if (e.key === "down" && results.length) {
                  searchScrollActive.set(true);
                  searchActive.set((searchActiveClamped() + 1) % results.length);
                } else if (e.key === "up" && results.length) {
                  searchScrollActive.set(true);
                  searchActive.set(
                    (searchActiveClamped() - 1 + results.length) % results.length,
                  );
                } else if (e.key === "escape" || e.key === "esc") {
                  query.set("");
                  searchActive.set(0);
                }
              }}
              onSubmit={() => {
                const r = settingsSearchResults()[searchActiveClamped()];
                if (r) pickSettingsSearchResult(r);
              }}
              placeholder={t("Search")}
              class="flex-1 text-sm py-1.5"
              accessibilityLabel={t("Search settings")}
            />
            {query() ? (
              <Button
                class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Clear settings search")}
                onPress={() => {
                  query.set("");
                  searchActive.set(0);
                  settingsSearchRef?.focus();
                }}
              >
                <Icon name="x" size={12} />
              </Button>
            ) : (
              <View class="border border-border rounded px-1.5 py-0.5 bg-muted">
                <Text class="text-[10px] text-muted-foreground">/</Text>
              </View>
            )}
          </View>
        </View>
        <Scroll class="flex-1">
                    <View class="px-2 pb-2 gap-1">
            {query().trim() ? (
              <View class="flex flex-col gap-1">
                {settingsSearchResults().map((entry, idx) => {
                  const sec = SECTIONS.find((s) => s.id === entry.section);
                  const active = idx === searchActiveClamped();
                  return (
                    <Button
                      ref={(r) => {
                        if (r) searchResultRefs.set(entry.id, r);
                      }}
                      class={
                        "flex-row items-center gap-2.5 rounded-md px-2.5 py-1.5 min-h-10 " +
                        (active ? "bg-accent" : "hover:bg-accent/60")
                      }
                      accessibilityLabel={t(entry.title as TranslationKey)}
                      onMouseMove={() => {
                        searchScrollActive.set(false);
                        searchActive.set(idx);
                      }}
                      onPress={() => pickSettingsSearchResult(entry)}
                    >
                      <Icon name={sec?.icon ?? "settings-2"} size={16} />
                      <View class="flex-1 min-w-0">
                        <Text
                          class="text-sm font-medium text-foreground"
                          style={{ numberOfLines: 1 }}
                        >
                          {t(entry.title as TranslationKey)}
                        </Text>
                        <Text
                          class="text-[10px] text-muted-foreground"
                          style={{ numberOfLines: 1 }}
                        >
                          {t(sectionLabelOf(entry.section) as TranslationKey)}
                        </Text>
                      </View>
                    </Button>
                  );
                })}
                {settingsSearchResults().length ? null : (
                  <Text class="px-2 py-6 text-center text-xs text-muted-foreground">
                    {t("No settings found")}
                  </Text>
                )}
              </View>
            ) : (
              SECTIONS.filter((s) => {
                const q = query().trim().toLowerCase();
                return (
                  t(s.label).toLowerCase().includes(q) ||
                  s.label.toLowerCase().includes(q)
                );
              }).map((item) => {
                const selected = item.id === section();
                return (
                  <View class="flex flex-col gap-1">
                    {item.group ? (
                      item.group === "More" ? (
                        <View class="h-3" />
                      ) : (
                        <Text class="px-2 pt-3 text-xs font-medium text-muted-foreground">
                          {t(item.group)}
                        </Text>
                      )
                    ) : null}
                    <Button
                      class={
                        "flex-row items-center gap-2.5 rounded-md px-2.5 h-8 " +
                        (selected ? "bg-accent" : "hover:bg-accent/60")
                      }
                      accessibilityLabel={t(item.label)}
                      onPress={() => section.set(item.id)}
                    >
                      <Icon name={item.icon} size={16} />
                      <Text
                        class={
                          "flex-1 text-sm " +
                          (selected ? "font-medium text-foreground" : "text-foreground/80")
                        }
                      >
                        {t(item.label)}
                      </Text>
                    </Button>
                  </View>
                );
              })
            )}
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
          onRenameProject={props.onRenameProject}
          onProjectOverrideChange={props.onProjectOverrideChange}
          onRemoveProject={props.onRemoveProject}
          projectOverrides={props.projectOverrides}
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
          providerProbes={props.providerProbes}
          onProviderProbesChange={props.onProviderProbesChange}
          onRefreshCatalog={props.onRefreshCatalog}
          favorites={props.favorites}
          onToggleFavoriteModel={props.onToggleFavoriteModel}
          usageSources={props.usageSources}
          textGenerators={props.textGenerators}
          onUsageSourcesChange={props.onUsageSourcesChange}
          onTextGeneratorsChange={props.onTextGeneratorsChange}
          onInstallRequest={(inst) => installFor.set(inst)}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          environments={props.environments}
          onUpsertEnvironment={props.onUpsertEnvironment}
          onDeleteEnvironment={props.onDeleteEnvironment}
          onAddUserProject={props.onAddUserProject}
          envSettings={props.envSettings}
          onEnvSettingsChange={props.onEnvSettingsChange}
          settingsScopeEnv={props.settingsScopeEnv}
          settingsScopeProject={props.settingsScopeProject}
          onSettingsScopeChange={props.onSettingsScopeChange}
          settingsMixed={props.settingsMixed}
          peerLinks={props.peerLinks}
          onLinkEnvironment={props.onLinkEnvironment}
          onUnlinkEnvironment={props.onUnlinkEnvironment}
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
          onRenameProject={props.onRenameProject}
          onProjectOverrideChange={props.onProjectOverrideChange}
          onRemoveProject={props.onRemoveProject}
          projectOverrides={props.projectOverrides}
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
          providerProbes={props.providerProbes}
          onProviderProbesChange={props.onProviderProbesChange}
          onRefreshCatalog={props.onRefreshCatalog}
          favorites={props.favorites}
          onToggleFavoriteModel={props.onToggleFavoriteModel}
          usageSources={props.usageSources}
          textGenerators={props.textGenerators}
          onUsageSourcesChange={props.onUsageSourcesChange}
          onTextGeneratorsChange={props.onTextGeneratorsChange}
          onInstallRequest={(inst) => installFor.set(inst)}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          environments={props.environments}
          onUpsertEnvironment={props.onUpsertEnvironment}
          onDeleteEnvironment={props.onDeleteEnvironment}
          onAddUserProject={props.onAddUserProject}
          envSettings={props.envSettings}
          onEnvSettingsChange={props.onEnvSettingsChange}
          settingsScopeEnv={props.settingsScopeEnv}
          settingsScopeProject={props.settingsScopeProject}
          onSettingsScopeChange={props.onSettingsScopeChange}
          settingsMixed={props.settingsMixed}
          peerLinks={props.peerLinks}
          onLinkEnvironment={props.onLinkEnvironment}
          onUnlinkEnvironment={props.onUnlinkEnvironment}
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
      {installFor() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[720px] h-[460px] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Install %{name}", { name: installFor()!.displayName })}
              </Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => installFor.set(null)}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <TerminalPane
              note=""
              toolbar={false}
              initialInput={installCommandFor(installFor()!)}
            />
          </View>
        </View>
      ) : null}
      {loginFor() ? (
        <View
          class="items-center justify-center bg-background/60"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 50 }}
        >
          <View class="w-[720px] h-[460px] bg-background border border-border rounded-lg overflow-hidden">
            <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
              <Text class="flex-1 text-sm font-medium text-foreground">
                {t("Sign in to %{name}", { name: loginFor()!.displayName })}
              </Text>
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md hover:bg-accent shrink-0"
                accessibilityLabel={t("Cancel sign-in")}
                onPress={() => {
                  const inst = loginFor()!;
                  void killTerminalSession("auth:" + inst.id);
                  loginFor.set(null);
                  void reprobeProviderInstance(
                    inst,
                    props.providerProbes,
                    props.onProviderProbesChange,
                  );
                }}
              >
                <Text class="text-xs text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => {
                  const inst = loginFor()!;
                  loginFor.set(null);
                  void reprobeProviderInstance(
                    inst,
                    props.providerProbes,
                    props.onProviderProbesChange,
                  );
                }}
              >
                <Icon name="x" size={16} />
              </Button>
            </View>
            <TerminalPane
              note=""
              toolbar={false}
              sessionKey={"auth:" + loginFor()!.id}
              label={t("Sign in to %{name}", { name: loginFor()!.displayName })}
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
  projects: { id: string; name: string; path?: string; envId?: string; pinned?: boolean; archived?: boolean; icon?: ProjectIconOverride | null }[];
  projectSettings: ProjectSettingsMap;
  onProjectChange: (projectId: string, patch: Partial<ProjectDefaults>) => void;
  worktree: WorktreeSettings;
  onWorktreeChange: (patch: Partial<WorktreeSettings>) => void;
  sourceControl: SourceControlSettings;
  onSourceControlChange: (patch: Partial<SourceControlSettings>) => void;
  catalog: ModelCatalog | null;
  onRunProjectAction: (projectId: string, action: ProjectAction) => void;
  onRenameProject: (projectId: string, name: string) => void;
  onProjectOverrideChange: (projectId: string, patch: Partial<ProjectOverride>) => void;
  onRemoveProject: (projectId: string) => void;
  projectOverrides: ProjectOverridesMap;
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
  onCreateBot: (input: { name: string; purpose: string; template: BotTemplateId; model: ModelSelection | null; icon: string; iconColor: ProjectIconColor }) => BotRecord;
  onUpdateBot: (slug: string, patch: { title?: string; purpose?: string; model?: ModelSelection | null }) => void;
  onDeleteBot: (slug: string) => void;
  onSaveBotFiles: (slug: string, files: { soul: string; memory: string; memoryFiles: BotRecord["memoryFiles"]; purpose?: string }) => void;
  onOpenBotHomeChat: (slug: string) => void;
  onConsolidateBot: (slug: string) => void;
  onOpenBotMemory: (slug: string) => void;
  onConsumeBotTargets: () => void;
  onRestoreAppearanceDefaults: () => void;
  providerProbes: Record<string, CachedProviderProbe>;
  onProviderProbesChange: (next: Record<string, CachedProviderProbe>) => void;
  onRefreshCatalog?: () => void;
  favorites: string[];
  onToggleFavoriteModel: (key: string) => void;
  usageSources: UsageSource[];
  onUsageSourcesChange: (next: UsageSource[]) => void;
  textGenerators: Record<string, TextGeneratorEntry>;
  onTextGeneratorsChange: (next: Record<string, TextGeneratorEntry>) => void;
  onInstallRequest: (inst: ProviderInstance) => void;
  secretProviders: SecretProviderEntry[];
  onUpsertSecretProvider: (entry: SecretProviderEntry) => void;
  onDeleteSecretProvider: (id: string) => void;
  deviceHosts: DeviceHostsState;
  onUpsertDeviceHost: (host: DeviceHost) => void;
  onDeleteDeviceHost: (kind: DeviceHost["kind"], id: string) => void;
  environments: EnvironmentRecord[];
  onUpsertEnvironment: (env: EnvironmentRecord) => void;
  onDeleteEnvironment: (id: string) => void;
  onAddUserProject: (rec: UserProjectRecord) => void;
  envSettings: EnvironmentSettingsMap;
  onEnvSettingsChange: (envId: string, patch: Partial<EnvironmentSettingsRecord>) => void;
  settingsScopeEnv: string;
  settingsScopeProject: string;
  onSettingsScopeChange: (envId: string, projectId: string) => void;
  settingsMixed: Record<string, boolean>;
  peerLinks: Record<string, PeerLinkRecord[]>;
  onLinkEnvironment: (sourceId: string, link: PeerLinkRecord) => void;
  onUnlinkEnvironment: (sourceId: string, targetId: string) => void;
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
  onLoginRequest?: (inst: ProviderInstance) => void;
}) {
  const FEATURED: { kind: ProviderDriverKind; label: string }[] = [
    { kind: "codex", label: "Codex" },
    { kind: "claudeAgent", label: "Claude" },
    { kind: "cursor", label: "Grok Build" },
    { kind: "opencode", label: "OpenCode" },
    { kind: "antigravity", label: "Antigravity" },
    { kind: "muse", label: "Muse Code" },
    { kind: "pi", label: "Pi" },
  ];
  const step = signal(0);
  const driver = signal<ProviderDriverKind>("codex");
  const label = signal("Codex");
  const idOverride = signal<string | null>(null);
  const accent = signal("");
  const exe = signal("");
  const agentId = signal("");
  const launchArgs = signal("");
  const serverUrl = signal("");
  const serverPassword = signal("");
  const configDraft = signal<Record<string, string>>({});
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
                  : k === "cursor" || k === "grok"
                    ? "Grok Build"
                    : k === "muse"
                      ? "Muse Code"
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
    exe.set("");
    launchArgs.set("");
    serverUrl.set("");
    serverPassword.set("");
    configDraft.set({});
    attempted.set(false);
  };
  const draftInst = (): ProviderInstance => ({
    id: instanceId(),
    driver: driver(),
    displayName: label().trim() || driverLabel(driver()),
    executable: exe().trim(),
    enabled: true,
    usageAccess: null,
    env: envRows().filter((e) => e.name.trim()),
    ...(accent() ? { accentColor: accent() } : {}),
    ...(launchArgs().trim() ? { launchArgs: launchArgs().trim() } : {}),
    ...(serverUrl().trim() ? { serverUrl: serverUrl().trim() } : {}),
    ...(serverPassword().trim() ? { serverPassword: serverPassword().trim() } : {}),
    ...(Object.keys(configDraft()).length > 0 ? { config: configDraft() } : {}),
    ...(driver() === "acpRegistry" && agentId().trim()
      ? { agentId: agentId().trim() }
      : {}),
  });
  const writeDraftField = (key: string, raw: string) => {
    const trimmed = raw.trim();
    if (key === "binaryPath") {
      exe.set(trimmed);
      return;
    }
    if (key === "launchArgs") {
      launchArgs.set(trimmed);
      return;
    }
    if (key === "serverUrl") {
      serverUrl.set(trimmed);
      return;
    }
    if (key === "serverPassword") {
      serverPassword.set(trimmed);
      return;
    }
    if (key === "agentId") {
      agentId.set(trimmed);
      return;
    }
    const next = { ...configDraft() };
    if (trimmed) next[key] = trimmed;
    else delete next[key];
    configDraft.set(next);
  };
  const buildInstance = (): ProviderInstance | null => {
    if (idError()) return null;
    if (driver() === "acpRegistry") {
      const isLocal = configDraft().acpSource === "local";
      if (isLocal && !exe().trim()) return null;
      if (!isLocal && !agentId().trim()) return null;
    }
    return draftInst();
  };
  const create = () => {
    if (saving()) return;
    attempted.set(true);
    const inst = buildInstance();
    if (!inst) return;
    saving.set(true);
    props.onProvidersChange([...props.providers, inst]);
    props.onCreated(inst.id);
    props.onClose();
  };
  const signInAndAdd = () => {
    attempted.set(true);
    const inst = buildInstance();
    if (!inst) return;
    props.onProvidersChange([...props.providers, inst]);
    props.onCreated(inst.id);
    props.onClose();
    props.onLoginRequest?.(inst);
  };
  const registryAgents = signal<AcpRegistryAgent[]>([]);
  const registryLoaded = signal(false);
  const registryQuery = signal("");
  effect(() => {
    void fetchAcpRegistry().then((list) => {
      registryAgents.set(list);
      registryLoaded.set(true);
    });
  });
  const stepLabels = [t("Provider"), t("Identity"), t("Config")];
  const driverCard = (kind: ProviderDriverKind, name: string, badge?: string) => (
    <Button
      class={`w-[48%] flex-row items-center gap-3 rounded-lg border px-3 py-3 ${driver() === kind ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-accent"}`}
      accessibilityLabel={name}
      onPress={() => selectDriver(kind)}
    >
      {brandIconName(kind) ? (
        <Icon name={brandIconName(kind)!} size={18} />
      ) : (
        <Text class="text-sm font-bold text-muted-foreground">
          {name.slice(0, 1)}
        </Text>
      )}
      <Text class="flex-1 text-sm font-medium text-foreground">{name}</Text>
      {badge ? (
        <Text class="text-[10px] font-medium text-amber-600">{badge}</Text>
      ) : null}
      <View
        class={`size-5 rounded-full items-center justify-center ${driver() === kind ? "bg-primary" : "border border-border"}`}
      >
        {driver() === kind ? <Icon name="check" size={12} color="#ffffff" /> : null}
      </View>
    </Button>
  );
  return (
    <View class="w-[640px] max-w-[94%] h-[540px] max-h-[88%] bg-background border border-border rounded-xl shadow-xl flex-col overflow-hidden">
      <View class="px-5 pt-4 pb-3 border-b border-border/60 gap-1">
        <Text class="text-base font-semibold text-foreground">{t("Add provider")}</Text>
        <Text class="text-xs text-muted-foreground">
          {t("Add an account or configure a provider on %{environment}.", {
            environment: t("this device"),
          })}
        </Text>
        <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5 mt-2">
          {stepLabels.map((s, i) => (
            <Button
              class={`flex-1 h-8 flex-row items-center justify-center gap-1.5 rounded-md ${step() === i ? "bg-card shadow-sm" : "hover:bg-accent/60"}`}
              accessibilityLabel={s}
              onPress={() => navigateTo(i)}
            >
              <View
                class={`size-5 rounded-full items-center justify-center ${step() === i ? "bg-primary" : "border border-border"}`}
              >
                <Text class={`text-[11px] ${step() === i ? "text-primary-foreground" : "text-muted-foreground"}`}>
                  {i + 1}
                </Text>
              </View>
              <Text class={`text-sm ${step() === i ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                {s}
              </Text>
            </Button>
          ))}
        </View>
      </View>
      <Scroll class="flex-1">
        <View class="px-5 py-4 gap-4">
          {step() === 0 ? (
            <View class="gap-2.5">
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
                <Icon name={showMore() ? "chevron-up" : "chevron-down"} size={13} color="#8e8e93" />
              </Button>
              {showMore() ? (
                <View class="gap-3 pt-1">
                  <View class="flex-row flex-wrap gap-2">
                    {driverCard("fx", "fx")}
                    {driverCard("kiro", "Kiro", t("Early Access"))}
                  </View>
                  <View class="flex-row items-center gap-3 pt-1">
                    <View class="flex-1 border-t border-border" />
                    <Text class="text-xs text-muted-foreground">{t("Or choose from the ACP Registry")}</Text>
                    <View class="flex-1 border-t border-border" />
                  </View>
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1 flex-row items-center gap-2 rounded-md border border-border px-2">
                      <Icon name="search" size={14} />
                      <Input
                        value={registryQuery()}
                        onChange={(e) => registryQuery.set(e.value)}
                        placeholder={t("Search agents...")}
                        accessibilityLabel={t("Search agents...")}
                        class="flex-1 text-sm py-1.5"
                      />
                    </View>
                    <Button
                      class="h-8 px-2.5 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Manual entry")}
                      onPress={() => {
                        selectDriver("acpRegistry");
                        configDraft.set({ acpSource: "registry" });
                        navigateTo(1);
                      }}
                    >
                      <Text class="text-xs text-foreground">{t("Manual entry")}</Text>
                    </Button>
                    <Button
                      class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                      accessibilityLabel={t("Local ACP command")}
                      onPress={() => {
                        selectDriver("acpRegistry");
                        label.set("Local ACP");
                        configDraft.set({ acpSource: "local" });
                        navigateTo(1);
                      }}
                    >
                      <Text class="text-xs text-foreground">{t("Local ACP command")}</Text>
                    </Button>
                  </View>
                  {registryAgents()
                    .filter(
                      (a) =>
                        !registryQuery() ||
                        (a.name + " " + a.id + " " + a.description)
                          .toLowerCase()
                          .includes(registryQuery().trim().toLowerCase()),
                    )
                    .slice(0, 30)
                    .map((a) => (
                      <View class="flex-row items-center gap-2.5 py-1.5">
                        <View class="size-8 shrink-0 items-center justify-center rounded-full border border-border">
                          <Text class="text-xs font-bold text-muted-foreground">
                            {a.name.slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                        <View class="flex-1 min-w-0">
                          <Text class="text-sm font-medium text-foreground">{a.name}</Text>
                          {a.description ? (
                            <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                              {a.description}
                            </Text>
                          ) : null}
                        </View>
                        <Icon name="square-arrow-out-up-right" size={13} color="#8e8e93" />
                        <Button
                          class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent shrink-0"
                          accessibilityLabel={t("Add")}
                          onPress={() => {
                            selectDriver("acpRegistry");
                            agentId.set(a.id);
                            label.set(a.name);
                            navigateTo(1);
                          }}
                        >
                          <Text class="text-xs text-foreground">{t("Add")}</Text>
                        </Button>
                      </View>
                    ))}
                  {registryAgents().length ? null : (
                    <Text class="text-xs text-muted-foreground">
                      {registryLoaded() ? t("Registry unavailable.") : t("Loading registry…")}
                    </Text>
                  )}
                </View>
              ) : null}
            </View>
          ) : null}
          {step() === 1 ? (
            <View>
              <View class="flex-row items-center justify-between gap-4 py-3">
                <View class="flex-1 gap-0.5 min-w-0">
                  <Text class="text-sm font-medium text-foreground">{t("Label")}</Text>
                  <Text class="text-xs text-muted-foreground">{t("Shown in the provider list.")}</Text>
                </View>
                <Input
                  value={label()}
                  onChange={(e) => label.set(e.value)}
                  onSubmit={() => navigateTo(2)}
                  placeholder={t("e.g. Work")}
                  accessibilityLabel={t("Label")}
                  class="w-[224px] h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground shrink-0"
                />
              </View>
              <View class="flex-row items-center justify-between gap-4 py-3 border-t border-border/50">
                <View class="flex-1 gap-0.5 min-w-0">
                  <Text class="text-sm font-medium text-foreground">{t("Instance ID")}</Text>
                  <Text class="text-xs text-muted-foreground">{t("Letters, digits, '-', or '_'.")}</Text>
                  {attempted() && idErrorText() ? (
                    <Text class="text-xs pt-0.5" style={{ color: "#dc2626" }}>
                      {idErrorText()}
                    </Text>
                  ) : null}
                </View>
                <Input
                  value={instanceId()}
                  onChange={(e) => idOverride.set(e.value)}
                  onSubmit={() => navigateTo(2)}
                  placeholder={`${driver()}_work`}
                  accessibilityLabel={t("Instance ID")}
                  class="w-[224px] h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground shrink-0"
                />
              </View>
              <View class="flex-row items-center justify-between gap-4 py-3 border-t border-border/50">
                <View class="flex-1 gap-0.5 min-w-0">
                  <Text class="text-sm font-medium text-foreground">{t("Accent color")}</Text>
                  <Text class="text-xs text-muted-foreground">
                    {t("Optional marker shown in the picker.")}
                  </Text>
                </View>
                <View class="flex-row items-center gap-1.5 shrink-0">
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
              </View>
            </View>
          ) : null}
          {step() === 2 ? (
            <View>
              {runtimeFieldsFor(draftInst()).length > 0 ? (
                runtimeFieldsFor(draftInst()).map((field, idx) => (
                  <View
                    class={`flex-row items-center justify-between gap-4 py-3 ${
                      idx > 0 ? "border-t border-border/50" : ""
                    }`}
                  >
                    <View class="flex-1 gap-0.5 min-w-0">
                      <Text class="text-sm font-medium text-foreground">{t(field.label)}</Text>
                      {field.description ? (
                        <Text class="text-xs text-muted-foreground">{field.description}</Text>
                      ) : null}
                    </View>
                    <View class="w-[224px] shrink-0">
                      {field.control === "select" && field.options ? (
                        <Select
                          class="w-full"
                          placement="bottom"
                          align="end"
                          cover={false}
                          popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                          listClass="max-h-[320px]"
                          itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                          trigger={
                            <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5">
                              <Text class="flex-1 text-sm text-foreground">
                                {t(
                                  (
                                    field.options.find(
                                      (o) =>
                                        o.value ===
                                        readRuntimeField(draftInst(), field.key, field.defaultValue),
                                    ) ?? field.options[0]
                                  ).label,
                                )}
                              </Text>
                              <Icon name="chevron-down" size={14} />
                            </View>
                          }
                          value={readRuntimeField(draftInst(), field.key, field.defaultValue)}
                          onChange={(e) => {
                            if (e.value != null) writeDraftField(field.key, e.value);
                          }}
                          items={field.options.map((o) => ({ value: o.value, title: t(o.label) }))}
                          accessibilityLabel={t(field.label)}
                        />
                      ) : (
                        <DraftInput
                          value={readRuntimeField(draftInst(), field.key, field.defaultValue)}
                          onChange={(v) => writeDraftField(field.key, v)}
                          placeholder={field.placeholder ?? ""}
                          accessibilityLabel={t(field.label)}
                        />
                      )}
                    </View>
                  </View>
                ))
              ) : (
                <Text class="text-sm text-muted-foreground py-2">
                  {t("This driver has no required configuration. You can add the instance now.")}
                </Text>
              )}
              {driver() === "acpRegistry" && attempted() && configDraft().acpSource !== "local" && !agentId().trim() ? (
                <Text class="text-xs pt-2" style={{ color: "#dc2626" }}>
                  {t("Agent ID is required.")}
                </Text>
              ) : null}
              {driver() === "acpRegistry" && attempted() && configDraft().acpSource === "local" && !exe().trim() ? (
                <Text class="text-xs pt-2" style={{ color: "#dc2626" }}>
                  {t("Executable is required.")}
                </Text>
              ) : null}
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
        {step() === 0 && driver() === "codex" ? (
          <>
            <Button
              class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
              accessibilityLabel={t("Configure manually")}
              onPress={() => navigateTo(1)}
            >
              <Text class="text-sm text-foreground">{t("Configure manually")}</Text>
            </Button>
            <Button
              class="h-8 items-center justify-center rounded-md bg-primary px-4"
              accessibilityLabel={t("Sign in to Codex")}
              onPress={() => signInAndAdd()}
            >
              <Text class="text-sm text-primary-foreground">
                {saving() ? t("Adding...") : t("Sign in to Codex")}
              </Text>
            </Button>
          </>
        ) : step() < 2 ? (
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
  const LAST_ENABLED_GROUPING_MODE_KEY = "t1code-nsh.last-enabled-project-grouping-mode.v1";
  /** Manual project order drag (original sidebar project drag): preview while
   * dragging, persisted on release. */
  // Imported themes (original theme import): paste a palette JSON and apply.
  const themeImportOpen = signal(false);
  const themeImportText = signal("");
  const themeImportError = signal("");
  const themeNote = signal("");
  const applyThemeImport = () => {
    const parsed = parseThemeImport(themeImportText());
    if ("error" in parsed) {
      themeImportError.set(
        parsed.error === "json"
          ? t("That is not valid JSON.")
          : t("A theme needs light and dark color objects."),
      );
      return;
    }
    props.onChange({
      themeId: "custom",
      customTheme: parsed.palette,
      mode: props.settings.mode === "system" ? "dark" : props.settings.mode,
    });
    themeImportError.set("");
    themeImportOpen.set(false);
    themeNote.set(t("Custom theme applied."));
  };
  // Per-color theme editor (original ThemeColorPicker over the palette
  // roles). The settings scroll owns pointer gestures, so colors are typed
  // instead of picked from a hue plane.
  const themeColorScheme = signal<ThemeColorScheme>("light");
  const themeColorDrafts = signal<Record<string, string>>({});
  const themeColorKey = (token: string) => themeColorScheme() + ":" + token;
  const themeColorValue = (token: string) =>
    themeColorDrafts()[themeColorKey(token)] ??
    paletteForScheme(props.settings, themeColorScheme())[token] ??
    "";
  const themeColorInvalid = () =>
    Object.entries(themeColorDrafts()).some(
      ([key, value]) =>
        key.startsWith(themeColorScheme() + ":") &&
        value.trim() !== "" &&
        !isThemeColorValue(value),
    );
  const themeColorOverridden = (token: string) =>
    Boolean(props.settings.customTheme?.[themeColorScheme()][token]);
  const themeColorSwatch = (token: string) => {
    const value = themeColorValue(token).trim();
    if (isThemeColorValue(value)) return value;
    return paletteForScheme(props.settings, themeColorScheme())[token] ?? "transparent";
  };
  const applyThemeColor = (token: string, raw: string) => {
    themeColorDrafts.set({ ...themeColorDrafts(), [themeColorKey(token)]: raw });
    const trimmed = raw.trim();
    if (trimmed !== "" && !isThemeColorValue(trimmed)) return;
    set({
      customTheme: withThemeColor(props.settings, themeColorScheme(), token, trimmed),
    });
  };
  const resetThemeColor = (token: string) => {
    const next = { ...themeColorDrafts() };
    delete next[themeColorKey(token)];
    themeColorDrafts.set(next);
    set({ customTheme: withThemeColor(props.settings, themeColorScheme(), token, "") });
  };
  /** Seed a custom palette from the selected built-in theme (original
   * "edit this theme" entry). */
  const startCustomThemeColors = () => {
    const entry =
      BUILT_IN_THEME_PALETTES.find((t) => t.id === props.settings.themeId) ??
      BUILT_IN_THEME_PALETTES[0];
    const current = props.settings.customTheme;
    set({
      themeId: "custom",
      customTheme: {
        light: { ...(current?.light ?? entry.light) },
        dark: { ...(current?.dark ?? entry.dark) },
      },
    });
    themeNote.set(t("Custom theme applied."));
  };
  // The settings scroll owns pointer gestures, so the order is moved with
  // the row arrows (the original drags a project row).
  const orderableProjects = () =>
    props.projects.filter((p) => !p.archived && !p.id.startsWith("bot:"));
  const currentProjectOrder = () =>
    orderProjectsByIds(
      orderableProjects().map((p) => ({ id: p.id })),
      props.general.sidebarProjectOrder,
    ).map((entry) => entry.id);
  const orderedProjects = () => {
    const byId = new Map(props.projects.map((p) => [p.id, p] as const));
    return currentProjectOrder().flatMap((id) => {
      const project = byId.get(id);
      return project ? [project] : [];
    });
  };
  const mutedFg = () => token("muted-foreground");
  const SETTINGS_DEVICE_ONLY_SECTIONS = new Set([
    "general",
    "appearance",
    "chat",
    "diffs",
    "snap-shot",
    "bots",
    "connections",
    "access",
    "about",
  ]);
  const singleEnvPage = () =>
    section() === "providers" || section() === "tools" || section() === "secrets";
  /** Sections whose rows are stored per project (original SettingsScopeNotice:
   * a page outside these ignores the project scope, so the sentence says so). */
  const PROJECT_SCOPED_SECTIONS = new Set(["source-control", "worktrees", "threads", "projects"]);
  const scopeIgnoredHere = () =>
    props.settingsScopeProject !== "" &&
    !PROJECT_SCOPED_SECTIONS.has(section()) &&
    !SETTINGS_DEVICE_ONLY_SECTIONS.has(section());
  const scopeEnvValue = (): string => {
    const v = props.settingsScopeEnv;
    if (singleEnvPage()) return v === "all" ? LOCAL_ENVIRONMENT_ID : v;
    return v;
  };
  const selectedScopeProject = () =>
    props.settingsScopeProject
      ? props.projects.find((p) => p.id === props.settingsScopeProject)
      : undefined;
  const scopeEnvLabel = (): string => {
    const v = scopeEnvValue();
    if (v === "all") return t("All environments");
    if (v === LOCAL_ENVIRONMENT_ID) return machineName() ?? t("This machine");
    return props.environments.find((e) => e.id === v)?.label ?? t("This machine");
  };
  const tdMixed = (key: string) => props.settingsMixed[`threadDefaults.${key}`] === true;
  const renderScopeSentence = () => {
    if (SETTINGS_DEVICE_ONLY_SECTIONS.has(section())) return null;
    const projectScope = () => (
      <View class="w-full max-w-[896px] self-center px-6 pb-1 flex-row items-center gap-2">
        <Icon name="info" size={13} color={token("muted-foreground")} />
        <Text class="flex-1 text-xs text-muted-foreground">
          {t("This page applies to the whole environment, not a single project.")}
        </Text>
        <Button
          class="h-7 items-center justify-center rounded-md border border-border bg-background px-2 hover:bg-accent"
          accessibilityLabel={t("Apply to all projects")}
          onPress={() => props.onSettingsScopeChange(props.settingsScopeEnv, "")}
        >
          <Text class="text-xs text-foreground">{t("All projects")}</Text>
        </Button>
      </View>
    );
    return (
      <>
        <View class="w-full max-w-[896px] self-center px-6 py-2 flex-row flex-wrap items-center gap-x-1.5">
          <Text class="text-sm text-muted-foreground shrink-0">{t("Applying settings for")}</Text>
          <Menu
            trigger={
              <View
                class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent"
                accessibilityLabel={t("Project") + ": " + (selectedScopeProject()?.name ?? t("All projects"))}
              >
                <Icon name="folder-tree" size={14} />
                <Text class="text-sm text-foreground">{selectedScopeProject()?.name ?? t("All projects")}</Text>
                <Icon name="chevron-down" size={13} />
              </View>
            }
            popupClass="min-w-60 rounded-lg bg-popover border border-border p-1 shadow-lg"
          >
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("All projects")}
              onSelect={() => props.onSettingsScopeChange(props.settingsScopeEnv, "")}
            >
              <Icon name="folder-tree" size={14} />
              <Text class="flex-1 text-sm text-foreground">{t("All projects")}</Text>
              {props.settingsScopeProject === "" ? <Icon name="check" size={13} /> : null}
            </MenuItem>
            {props.projects.filter((p) => !p.archived).map((p) => (
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                accessibilityLabel={p.name}
                onSelect={() => props.onSettingsScopeChange(props.settingsScopeEnv, p.id)}
              >
                <View class="flex-1">
                  <Text class="text-sm text-foreground">{p.name}</Text>
                  {p.path ? <Text class="text-[11px] text-muted-foreground">{p.path}</Text> : null}
                </View>
                {props.settingsScopeProject === p.id ? <Icon name="check" size={13} /> : null}
              </MenuItem>
            ))}
          </Menu>
          <Text class="text-sm text-muted-foreground">
            {scopeEnvValue() !== "all" ? t("on") : t("across")}
          </Text>
          <Menu
            trigger={
              <View
                class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent"
                accessibilityLabel={t("Environment") + ": " + scopeEnvLabel()}
              >
                <Icon name={scopeEnvValue() === LOCAL_ENVIRONMENT_ID ? "laptop" : "server"} size={14} />
                <Text class="text-sm text-foreground">{scopeEnvLabel()}</Text>
                <Icon name="chevron-down" size={13} />
              </View>
            }
            popupClass="min-w-60 rounded-lg bg-popover border border-border p-1 shadow-lg"
          >
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("All environments")}
              onSelect={() => props.onSettingsScopeChange("all", props.settingsScopeProject)}
            >
              <Icon name="server" size={14} />
              <Text class="flex-1 text-sm text-foreground">{t("All environments")}</Text>
              {scopeEnvValue() === "all" ? <Icon name="check" size={13} /> : null}
            </MenuItem>
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("This machine")}
              onSelect={() => props.onSettingsScopeChange(LOCAL_ENVIRONMENT_ID, props.settingsScopeProject)}
            >
              <Icon name="laptop" size={14} />
              <Text class="flex-1 text-sm text-foreground">{machineName() ?? t("This machine")}</Text>
              {scopeEnvValue() === LOCAL_ENVIRONMENT_ID ? <Icon name="check" size={13} /> : null}
            </MenuItem>
            {props.environments.map((e) => (
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                accessibilityLabel={e.label}
                onSelect={() => props.onSettingsScopeChange(e.id, props.settingsScopeProject)}
              >
                <Icon name="server" size={14} />
                <View class="flex-1">
                  <Text class="text-sm text-foreground">{e.label}</Text>
                  <Text class="text-[11px] text-muted-foreground">{formatSshTarget(e)}</Text>
                </View>
                {scopeEnvValue() === e.id ? <Icon name="check" size={13} /> : null}
              </MenuItem>
            ))}
          </Menu>
        </View>
        {scopeIgnoredHere() ? projectScope() : null}
      </>
    );
  };
  const navVisibleCount = () =>
    [
      props.general.navigationEntries.pullRequests,
      props.general.navigationEntries.issues,
      props.general.navigationEntries.usage,
    ].filter(Boolean).length;
  const threadDetailsVisibility = () =>
    resolveThreadDetailsVisibility(props.general.threadDetailsItems);
  const rowLayoutResolved = () => resolveSidebarRowLayout(props.general.sidebarRowLayout);
  const saveRowLayout = (layout: SidebarRowLayout) =>
    props.onGeneralChange({ sidebarRowLayout: storedSidebarRowLayout(layout) });
  const rowLayoutOpen = signal(false);
  const envIdOptions = (): [string, string][] =>
    appInfo().development
      ? [
          ["artwork", "Dev artwork"],
          ["nightly-artwork", "Nightly artwork"],
          ["pill", "Version pill"],
          ["none", "None"],
        ]
      : [
          ["artwork", "None"],
          ["nightly-artwork", "Nightly artwork"],
          ["dev-artwork", "Dev artwork"],
        ];
  const permMsg = signal<string | null>(null);
  const modifierLabel = platform === "macos" ? "⌘" : "Ctrl";
  const followDesc = () =>
    props.general.sendShortcut === "mod-enter-multiline"
      ? t(
          "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Enter for single-line prompts or %{modifier} + Shift + Enter for multiline prompts to do the opposite for one message.",
          { modifier: modifierLabel },
        )
      : props.general.sendShortcut === "mod-enter"
        ? t(
            "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Shift + Enter to do the opposite for one message.",
            { modifier: modifierLabel },
          )
        : t(
            "Queue follow-ups while the agent runs or steer the current run. Press %{modifier} + Enter to do the opposite for one message.",
            { modifier: modifierLabel },
          );
  const createBotOpen = signal(false);
  const createBotName = signal("");
  const createBotPurpose = signal("");
  const createBotTemplate = signal<BotTemplateId>("general");
  const createBotModel = signal<ModelSelection | null>(null);
  const createBotIcon = signal("bot");
  const createBotIconColor = signal<ProjectIconColor>("gray");
  const createBotIconQuery = signal("");
  const editBotSlug = signal<string | null>(null);
  const editBotName = signal("");
  const purposeDraft = signal("");
  const memoryTab = signal<"soul" | "memory" | "archive">("soul");
  const consolidatingSlug = signal<string | null>(null);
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
    purposeDraft.set(bot.purpose ?? "");
    memoryTab.set("soul");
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
  const secretNameError = signal("");
  const secretAccountError = signal("");
  const revealedSecretId = signal<string | null>(null);
  const deviceEdit = signal<{ kind: DeviceHost["kind"]; id: string | null } | null>(null);
  const devLabel = signal("");
  const devTestProbe = signal<{ testing: boolean; ok: boolean | null; detail: string }>({
    testing: false,
    ok: null,
    detail: "",
  });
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
  const envEdit = signal<{ id: string | null } | null>(null);
  const envLabel = signal("");
  const envTarget = signal("");
  const envIdentityFile = signal("");
  const envPort = signal("");
  const envError = signal("");
  const envProbeById = signal<Record<string, { testing: boolean; ok: boolean | null; detail: string }>>({});
  const envDraftProbe = signal<{ testing: boolean; ok: boolean | null; detail: string }>({ testing: false, ok: null, detail: "" });
  const linkDialog = signal<{ sourceId: string } | null>(null);
  const linkChoice = signal("");
  const linkAddress = signal("");
  const linkLabelDraft = signal("");
  const linkAccessState = signal<PeerLinkAccess>("approval-required");
  const linkAlsoBack = signal(false);
  const linkBusy = signal(false);
  const linkError = signal("");
  const linkSeveralSource = signal<string | null>(null);
  const severalSelected = signal<Record<string, boolean>>({});
  const severalAccess = signal<PeerLinkAccess>("approval-required");
  const severalBusy = signal(false);
  const forgetTarget = signal<{ sourceId: string; link: PeerLinkRecord } | null>(null);
  const selectedEnvironmentId = signal<string>(LOCAL_ENVIRONMENT_ID);
  const envView = signal<"map" | "list">("map");
  const envSearch = signal("");
  const envZoom = signal(1);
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
  /** The command whose shortcut is being recorded (original KeybindingsSettings). */
  const capturingCommand = signal<string | null>(null);
  const captureError = signal("");
  const captureKey = signal("b");
  const captureMods = signal({ mod: true, alt: false, shift: false });
  const CAPTURE_KEYS: readonly string[] = [
    ..."abcdefghijklmnopqrstuvwxyz".split(""),
    ..."0123456789".split(""),
    "[",
    "]",
    "/",
    "space",
    "tab",
    "enter",
    "backspace",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "pageup",
    "pagedown",
    ...Array.from({ length: 12 }, (_, i) => "f" + String(i + 1)),
  ];
  const captureKeystroke = (): string => {
    const mods = captureMods();
    const parts: string[] = [];
    if (mods.mod) parts.push("mod");
    if (mods.alt) parts.push("alt");
    if (mods.shift) parts.push("shift");
    parts.push(captureKey());
    return parts.join("+");
  };
  const applyCapture = () => {
    const id = capturingCommand();
    if (!id) return;
    const keystroke = captureKeystroke();
    if (isReservedKeystroke(keystroke)) {
      captureError.set(t("That shortcut belongs to the system."));
      return;
    }
    const next: Record<string, string> = { ...keybindingOverrides() };
    for (const command of KEYBINDING_COMMANDS) {
      if (command.id !== id && next[command.id] === keystroke) delete next[command.id];
    }
    const fallback = KEYBINDING_COMMANDS.find((command) => command.id === id)?.key;
    if (keystroke === fallback) delete next[id];
    else next[id] = keystroke;
    saveKeybindingOverrides(next);
    captureError.set("");
    capturingCommand.set(null);
  };
  // Read-only subset: only shortcuts actually wired in NSH (ThreadView
  // keymap bindings). Keystroke labels follow the Chat send-shortcut
  // mode, mirroring the original's resolveShortcutForComposerModifier.
  const kbGroups = () => {
    const q = kbQuery().trim().toLowerCase();
    const mode = props.general.sendShortcut;
    const groups: { title: TranslationKey; rows: { label: string; keys: string }[] }[] = [
      {
        title: "Navigation",
        rows: [
          { label: t("Sidebar: Toggle"), keys: keymap.label("mod+b") },
          { label: t("Navigation: Back"), keys: keymap.label("mod+[") },
          { label: t("Navigation: Forward"), keys: keymap.label("mod+]") },
          { label: t("Right Panel: Close"), keys: keymap.label("mod+w") },
          { label: t("Command Palette: Toggle"), keys: keymap.label("mod+k") },
          { label: t("File Picker: Toggle"), keys: keymap.label("mod+p") },
          { label: t("Right Panel: Toggle"), keys: keymap.label("mod+alt+b") },
          { label: t("Right Panel: New"), keys: keymap.label("mod+t") },
          { label: t("Thread Panel: Toggle"), keys: keymap.label("mod+shift+b") },
          { label: t("Editor: Open Favorite"), keys: keymap.label("mod+o") },
          { label: t("Appearance: Cycle"), keys: keymap.label("mod+alt+shift+a") },
        ],
      },
      {
        title: "Threads",
        rows: [
          {
            label: t("Thread: Jump: %{range}", { range: "1-9" }),
            keys: keymap.label("mod+1") + "-" + keymap.label("mod+9"),
          },
          { label: t("Chat: Find"), keys: keymap.label("mod+f") },
          {
            label: t("Chat: New"),
            keys: keymap.label("mod+n") + " / " + keymap.label("mod+shift+o"),
          },
          { label: t("Thread: Previous"), keys: keymap.label("mod+shift+[") },
          { label: t("Thread: Next"), keys: keymap.label("mod+shift+]") },
          { label: t("Thread: Settle"), keys: keymap.label("mod+shift+s") },
          { label: t("Thread: Pin"), keys: keymap.label("mod+shift+p") },
          { label: t("Thread: Undo"), keys: keymap.label("mod+z") },
        ],
      },
      {
        title: "Composer",
        rows: [
          {
            label: t("Send message"),
            keys:
              mode === "mod-enter"
                ? keymap.label("mod+enter")
                : mode === "mod-enter-multiline"
                  ? keymap.label("enter") + " / " + keymap.label("mod+enter")
                  : keymap.label("enter"),
          },
          {
            label: t("Composer: Opposite Queue or Steer Action"),
            keys:
              mode === "mod-enter"
                ? keymap.label("mod+shift+enter")
                : mode === "mod-enter-multiline"
                  ? keymap.label("mod+enter") + " / " + keymap.label("mod+shift+enter")
                  : keymap.label("mod+enter"),
          },
          {
            label: t("Model Picker: Jump: %{range}", { range: "1-9" }),
            keys: keymap.label("mod+1") + "-" + keymap.label("mod+9"),
          },
          {
            label: t("Model Picker: Previous Provider"),
            keys: keymap.label("mod+shift+arrowup"),
          },
          {
            label: t("Model Picker: Next Provider"),
            keys: keymap.label("mod+shift+arrowdown"),
          },
        ],
      },
      {
        title: "Terminal",
        rows: [{ label: t("Terminal: Toggle"), keys: keymap.label("mod+j") }],
      },
      {
        title: "Preview & diff",
        rows: [
          { label: t("Diff: Toggle"), keys: keymap.label("mod+d") },
          { label: t("Preview: Toggle"), keys: keymap.label("mod+shift+j") },
        ],
      },
      {
        title: "Usage",
        rows: [
          { label: t("Usage: Toggle"), keys: keymap.label("mod+u") },
          { label: t("Usage: Cost"), keys: "c" },
          { label: t("Usage: Tokens"), keys: "t" },
          { label: t("Usage: Limits"), keys: "l" },
          { label: t("Usage: Period: Past 24h"), keys: keymap.label("mod+shift+1") },
          { label: t("Usage: Period: 7 days"), keys: keymap.label("mod+shift+2") },
          { label: t("Usage: Period: 30 days"), keys: keymap.label("mod+shift+3") },
          { label: t("Usage: Period: 90 days"), keys: keymap.label("mod+shift+4") },
        ],
      },
    ];
    if (!q) return groups;
    return groups
      .map((g) => ({
        title: g.title,
        rows: g.rows.filter(
          (r) =>
            r.label.toLowerCase().includes(q) ||
            r.keys.toLowerCase().includes(q) ||
            t(g.title).toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.rows.length);
  };
  const speechAvail = signal<boolean | null>(null);
  effect(() => {
    if (section() === "voice" && speechAvail() === null) {
      void Speech.available()
        .then((v) => speechAvail.set(v))
        .catch(() => speechAvail.set(false));
    }
  });
  // Read aloud uses the system voices (macOS say); the host lists them
  // when the Voice page opens with the system provider selected.
  const sayVoices = signal<SayVoice[] | null>(null);
  const voiceNote = signal("");
  effect(() => {
    if (
      section() === "voice" &&
      props.general.readAloudProvider === "system" &&
      sayVoices() === null
    ) {
      void listSayVoices()
        .then((list) => sayVoices.set(list))
        .catch(() => sayVoices.set([]));
    }
  });
  const testReadAloud = () => {
    const ok = speakText("This is how replies will be read aloud.", {
      voice: props.general.readAloudVoice,
      speed: props.general.readAloudSpeed,
      skipCodeBlocks: props.general.readAloudSkipCodeBlocks,
    });
    voiceNote.set(ok ? t("Speaking…") : t("Read aloud is unavailable on this target."));
  };
  const voiceHint = () =>
    props.general.voiceShortcutMode === "hold"
      ? t("Record while held.")
      : props.general.voiceShortcutMode === "toggle"
        ? t("Tap to start, tap to stop.")
        : t("Tap to toggle, hold to talk.");
  // Providers page: instance selection, CLI probes, add form.
  const selectedProvider = signal("opencode");
  const addingProvider = signal(false);
  const customSlugDraft = signal("");
  const customModelError = signal("");
  const addingCustomModel = signal(false);
  const editingCustomSlug = signal<string | null>(null);
  const customEditDraft = signal<CustomEditDraft | null>(null);
  const customEditError = signal("");
  const advisoryOpenFor = signal<string | null>(null);
  const modelFilter = signal("");
  const usageAdding = signal<"" | "cliproxy" | "http">("");
  const usageUrlDraft = signal("");
  const usageKeyDraft = signal("");
  const usageLabelDraft = signal("");
  const usageRemoving = signal<string | null>(null);
  const usageSnapshots = signal<Record<string, UsageLimitSourceFetch>>({});
  const usageFetchNonce = signal(0);
  const usageCacheKey = (src: UsageSource) =>
    [src.id, src.kind, src.url, src.key].join(String.fromCharCode(10));
  effect(() => {
    usageFetchNonce();
    for (const src of props.usageSources) {
      if (!src.enabled) continue;
      const key = usageCacheKey(src);
      if (usageSnapshots()[key]) continue;
      usageSnapshots.set({
        ...usageSnapshots(),
        [key]: { sourceId: src.id, checkedAt: "", accounts: [] },
      });
      void fetchUsageLimitSource(src).then((res) => {
        usageSnapshots.set({ ...usageSnapshots(), [key]: res });
      });
    }
  });
  const usageSnapshotOf = (src: UsageSource) => usageSnapshots()[usageCacheKey(src)];
  const usageSourceLabelOf = (src: UsageSource) => src.label?.trim() || src.url;
  const usageCanSave = (): boolean => {
    const kind = usageAdding();
    const url = usageUrlDraft().trim();
    if (kind === "http") {
      try {
        const u = new URL(url);
        return (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password;
      } catch {
        return false;
      }
    }
    return url.length > 0 && usageKeyDraft().trim() !== "";
  };
  const updatingAll = signal(false);
  const exeDraft = signal("");
  const serverUrlDraft = signal("");
  const serverPasswordDraft = signal("");
  const displayNameDraft = signal("");
  const probeKey = (i: ProviderInstance) => `${i.id}|${i.executable}`;
  const probeTtlMs = () => (props.general.providerHealthRefreshIntervalSec ?? 300) * 1000;
  const runProbes = (force = false) => {
    const ttlMs = probeTtlMs();
    if (!force && ttlMs === 0) return;
    const now = Date.now();
    const base: Record<string, CachedProviderProbe> = { ...props.providerProbes };
    for (const inst of props.providers) {
      const k = probeKey(inst);
      const cached = base[k];
      if (!force && cached && now - cached.at < ttlMs) continue;
      void probeProviderBinary(
        inst.driver,
        inst.driver === "acpRegistry"
          ? inst.executable || inst.agentId || ""
          : inst.executable,
        inst.env,
        cached,
      )
        .then((pr) => {
          base[k] = { ...pr, at: Date.now() };
          props.onProviderProbesChange({ ...base });
        })
        .catch(() => {
          base[k] = { path: null, version: null, authenticated: null, authDetail: null, at: Date.now() };
          props.onProviderProbesChange({ ...base });
        });
    }
  };
  effect(() => {
    if (section() === "providers") runProbes();
  });
  const checkedAgoText = () => {
    const ats = Object.values(props.providerProbes).map((p) => p.at).filter((at) => at > 0);
    if (!ats.length) return null;
    const diff = Date.now() - Math.max(...ats);
    if (diff < 45_000) return t("Checked %{when}", { when: t("just now") });
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return t("Checked %{value} ago", { value: t("%{n}m", { n: String(mins) }) });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return t("Checked %{value} ago", { value: t("%{n}h", { n: String(hrs) }) });
    return t("Checked %{value} ago", {
      value: t("%{n}d", { n: String(Math.floor(hrs / 24)) }),
    });
  };
  const updateAllProviders = async () => {
    if (updatingAll()) return;
    updatingAll.set(true);
    for (const inst of props.providers) {
      if (!inst.enabled) continue;
      await updateProviderCli(
        inst.driver,
        inst.driver === "acpRegistry" ? inst.executable || inst.agentId || "" : inst.executable,
        inst.env,
      ).catch(() => false);
    }
    updatingAll.set(false);
    runProbes(true);
  };
  effect(() => {
    editingCustomSlug.set(null); customEditDraft.set(null); customEditError.set("");
    addingCustomModel.set(false);
    modelFilter.set("");
    customSlugDraft.set("");
    customModelError.set("");
    const inst = props.providers.find((i) => i.id === selectedProvider()) ?? props.providers[0];
    exeDraft.set(inst?.executable ?? "");
    serverUrlDraft.set(inst?.serverUrl ?? "");
    serverPasswordDraft.set(inst?.serverPassword ?? "");
    displayNameDraft.set(inst?.displayName ?? "");
  });
  const usageAccessDescriptionFor = (driver: ProviderInstance["driver"]): string => {
    switch (driver) {
      case "opencode":
        return t("Reads its usage database, and its Go key to ask OpenCode for your Go limits.");
      case "claudeAgent":
        return t("Reads its session history, and its sign-in to match limits to your account and ask Anthropic for your reset credits.");
      case "antigravity":
        return t("Reads its conversation history, and its sign-in to ask Google for your limits.");
      default:
        return t("Reads its session history.");
    }
  };
  const DEFAULT_PROVIDER_IDS = new Set([
    "opencode",
    "claudeAgent",
    "codex",
    "pi",
    "antigravity",
    "fx",
    "kiro",
    "omp",
  ]);
  const isDefaultInstance = (inst: ProviderInstance) => DEFAULT_PROVIDER_IDS.has(inst.id);
  const isDefaultInstanceDirty = (inst: ProviderInstance) => {
    if (!isDefaultInstance(inst)) return false;
    return Boolean(
      inst.executable.trim() ||
      inst.launchArgs?.trim() ||
      inst.serverUrl?.trim() ||
      inst.serverPassword?.trim() ||
      (inst.config && Object.keys(inst.config).length > 0) ||
      inst.accentColor ||
      inst.env.length > 0,
    );
  };
  const resetDefaultInstance = (inst: ProviderInstance) => {
    updateInstance(inst.id, {
      executable: "",
      launchArgs: undefined,
      serverUrl: undefined,
      serverPassword: undefined,
      config: undefined,
      accentColor: undefined,
      env: [],
    });
    exeDraft.set("");
    serverUrlDraft.set("");
    serverPasswordDraft.set("");
  };
  const writeRuntimeField = (inst: ProviderInstance, key: string, raw: string) =>
    updateInstance(inst.id, patchRuntimeField(inst, key, raw));
  const showSetupInstallFor = (inst: ProviderInstance) => {
    const canInstall =
      (inst.driver === "claudeAgent" && ["", "claude"].includes(inst.executable.trim())) ||
      (inst.driver === "codex" && ["", "codex"].includes(inst.executable.trim())) ||
      (inst.driver === "antigravity" && inst.executable.trim() === "");
    return canInstall && showInstallFor(inst);
  };
  const showSetupAccountFor = (inst: ProviderInstance) => {
    if (!canAuthenticateDriver(inst.driver)) return false;
    if (inst.driver === "cursor" && inst.env.some((e) => e.name === "CURSOR_API_KEY" && e.value.trim())) {
      return false;
    }
    if (inst.driver === "acpRegistry" && !probeOf(inst)?.path) return false;
    return Boolean(loginCommandFor(inst)) && probeOf(inst)?.authenticated !== true;
  };
  const envFieldsFor = (inst: ProviderInstance) => DRIVER_ENV_FIELDS[inst.driver] ?? [];
  const genericEnvFor = (inst: ProviderInstance) => {
    const dedicated = new Set(envFieldsFor(inst).map((f) => f.name));
    return inst.env.filter((e) => !dedicated.has(e.name));
  };
  const setDedicatedEnvField = (inst: ProviderInstance, name: string, value: string) => {
    const trimmed = value.trim();
    const rest = inst.env.filter((e) => e.name !== name);
    updateInstance(inst.id, {
      env: trimmed ? [{ name, value: trimmed }, ...rest] : rest,
    });
  };
  const updateGenericEnv = (inst: ProviderInstance, nextGeneric: { name: string; value: string }[]) => {
    const dedicatedNames = new Set(envFieldsFor(inst).map((f) => f.name));
    const dedicated = inst.env.filter((e) => dedicatedNames.has(e.name));
    updateInstance(inst.id, { env: [...dedicated, ...nextGeneric] });
  };
  const selectedInstance = () =>
    props.providers.find((i) => i.id === selectedProvider()) ?? props.providers[0];
  const updateInstance = (id: string, patch: Partial<ProviderInstance>) =>
    props.onProvidersChange(
      props.providers.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    );
  const probeOf = (inst: ProviderInstance) => props.providerProbes[probeKey(inst)];
  const authNotes = signal<Record<string, string>>({});
  const authBusyFor = signal<string | null>(null);
  const emailVisibleFor = signal<string | null>(null);
  const signOutForId = signal<string | null>(null);
  const showAccountFor = (inst: ProviderInstance) => accountKindFor(inst, probeOf(inst)) !== "none";
  const reprobeInst = (inst: ProviderInstance) =>
    reprobeProviderInstance(inst, props.providerProbes, props.onProviderProbesChange);
  const runAcpAuth = async (inst: ProviderInstance) => {
    if (authBusyFor()) return;
    authBusyFor.set(inst.id);
    try {
      const result = await acpAuthenticateOnce({
        providerID: inst.driver === "antigravity" ? "antigravity" : "acp:" + (inst.agentId ?? ""),
        instance: {
          driver: inst.driver,
          executable: inst.executable,
          env: inst.env,
          agentId: inst.agentId,
          launchArgs: inst.launchArgs,
        },
        workspace: props.projects.find((p) => p.path)?.path ?? "",
      });
      authNotes.set({
        ...authNotes(),
        [inst.id]: result.ok
          ? t("Signed in.")
          : result.message || t("Provider sign-in failed. Try again."),
      });
      await reprobeInst(inst);
    } finally {
      authBusyFor.set(null);
    }
  };
  const signOutInstance = (inst: ProviderInstance) => {
    signOutForId.set(inst.id);
  };
  const confirmSignOut = async (inst: ProviderInstance) => {
    signOutForId.set(null);
    await runProviderLogout(inst.driver, inst.executable, inst.env);
    await reprobeInst(inst);
  };
  const accountDescriptionNode = (inst: ProviderInstance) => {
    const kind = accountKindFor(inst, probeOf(inst));
    const email = probeOf(inst)?.email?.trim();
    if (kind === "signedIn" && email) {
      const shown = emailVisibleFor() === inst.id;
      return (
        <View class="flex-row items-center gap-1">
          <Text class="text-xs text-muted-foreground">{t("Signed in as")}</Text>
          <Button
            accessibilityLabel={t("Toggle account email visibility")}
            tooltip={shown ? t("Click to hide email") : t("Click to reveal email")}
            onPress={() => emailVisibleFor.set(shown ? null : inst.id)}
          >
            <Text class="text-xs font-mono text-muted-foreground">
              {shown ? email : redactedPlaceholder(email)}
            </Text>
          </Button>
        </View>
      );
    }
    const note = authNotes()[inst.id];
    const text =
      kind === "signedIn"
        ? t("Signed in.")
        : note
          ? note
          : kind === "credentials"
            ? t("Connect on %{environment} to load models.", {
                environment: machineName() ?? t("This machine"),
              })
            : t("Sign in on %{environment}.", {
                environment: machineName() ?? t("This machine"),
              });
    return <Text class="text-xs text-muted-foreground">{text}</Text>;
  };
  const primaryAccountButton = (inst: ProviderInstance) => {
    const kind = accountKindFor(inst, probeOf(inst));
    const btnClass =
      "h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent shrink-0";
    if (kind === "terminal" || kind === "signedIn") {
      if (!loginCommandFor(inst)) return null;
      return (
        <Button
          class={btnClass}
          accessibilityLabel={t("Sign in")}
          onPress={() => props.onLoginRequest(inst)}
        >
          <Text class="text-xs font-medium text-foreground">
            {kind === "signedIn" ? t("Change account") : t("Sign in")}
          </Text>
        </Button>
      );
    }
    if (kind === "credentials") {
      return (
        <Button
          class={btnClass}
          accessibilityLabel={t("Connect")}
          onPress={() => void reprobeInst(inst)}
        >
          <Text class="text-xs font-medium text-foreground">{t("Connect")}</Text>
        </Button>
      );
    }
    if (kind === "acp") {
      return (
        <Button
          class={btnClass}
          accessibilityLabel={t("Sign in")}
          disabled={authBusyFor() === inst.id}
          onPress={() => void runAcpAuth(inst)}
        >
          <Text class="text-xs font-medium text-foreground">{t("Sign in")}</Text>
        </Button>
      );
    }
    return null;
  };
  // --- Text generators + Advanced (Providers page lower sections) ---
  const tgEditing = signal<{ id: string } | "new" | null>(null);
  const tgPreset = signal("openai");
  const tgBaseUrlDraft = signal("");
  const tgLabelDraft = signal("");
  const tgKeyDraft = signal("");
  const tgFormError = signal("");
  const tgConnecting = signal(false);
  const tgConnected = signal<{ name: string; count: number } | null>(null);
  const tgViewing = signal<string | null>(null);
  const tgModels = signal<{ id: string; name: string }[] | null>(null);
  const tgModelsError = signal("");
  const tgRefreshing = signal(false);
  const tgSearchDraft = signal("");
  const tgModelCache = signal<Record<string, { id: string; name: string }[]>>({});
  const tgTestResult = signal<{ key: string; error: string | null } | null>(null);
  const tgTesting = signal(false);
  const tgCacheKey = (id: string, entry: TextGeneratorEntry) =>
    [id, entry.kind, entry.baseUrl, entry.apiKey].join(String.fromCharCode(10));
  effect(() => {
    const gens = props.textGenerators;
    for (const [id, entry] of Object.entries(gens)) {
      if (!entry.enabled) continue;
      const key = tgCacheKey(id, entry);
      if (tgModelCache()[key]) continue;
      tgModelCache.set({ ...tgModelCache(), [key]: [] });
      void listTextGeneratorModels(entry.baseUrl, entry.apiKey, entry.kind).then((models) => {
        tgModelCache.set({ ...tgModelCache(), [key]: models ?? [] });
      });
    }
  });
  const tgModelsOf = (id: string) => {
    const entry = props.textGenerators[id];
    if (!entry) return [];
    return tgModelCache()[tgCacheKey(id, entry)] ?? [];
  };
  // Text generation targets (original useTextGenerationTargets): catalog
  // providers plus enabled text generators as picker stand-ins. A
  // generator replaces a catalog provider with the same id; a selected
  // model missing from the loaded list keeps its row while loading.
  const textGenCatalog = (): ModelCatalog => {
    const gens = props.textGenerators;
    const base = props.catalog;
    const providers = (base?.providers ?? []).filter((p) => !(p.id in gens));
    const selectedSlugs = (providerId: string): string[] => {
      const slugs: string[] = [];
      const sels = [
        props.threadDefaults.textGenerationModel,
        props.sourceControl.writerModel,
        props.sourceControl.reviewGuideModel,
        props.general.speechPostProcessingModel,
      ];
      for (const s of sels) {
        if (s && s.providerID === providerId && s.modelID && !slugs.includes(s.modelID)) {
          slugs.push(s.modelID);
        }
      }
      return slugs;
    };
    for (const [id, entry] of Object.entries(gens)) {
      if (!entry.enabled) continue;
      const models = tgModelsOf(id).map((m) => ({ id: m.id, label: m.name }));
      for (const slug of selectedSlugs(id)) {
        if (!models.some((m) => m.id === slug)) models.push({ id: slug, label: slug });
      }
      providers.push({ id, name: tgDisplayName(entry), models });
    }
    return { providers, connected: base?.connected ?? [], defaults: base?.defaults ?? {} };
  };

  const healthIntervalDraft = signal<string | null>(null);
  const TG_PRESETS: {
    id: string;
    label: string;
    customLabel?: boolean;
    kind: TextGeneratorEntry["kind"];
    baseUrl: string;
  }[] = [
    { id: "openai", label: "OpenAI", kind: "openaiCompatible", baseUrl: "https://api.openai.com/v1" },
    {
      id: "openrouter",
      label: "OpenRouter",
      kind: "openaiCompatible",
      baseUrl: "https://openrouter.ai/api/v1",
    },
    {
      id: "anthropic",
      label: "Anthropic",
      kind: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
    },
    { id: "custom", label: "Custom (OpenAI-compatible)", customLabel: true, kind: "openaiCompatible", baseUrl: "" },
  ];
  const tgHostOf = (baseUrl: string): string => {
    try {
      return new URL(baseUrl).host;
    } catch {
      return baseUrl;
    }
  };
  const tgDisplayName = (entry: TextGeneratorEntry): string => {
    if (entry.label) return entry.label;
    const preset = TG_PRESETS.find((p) => p.baseUrl === entry.baseUrl && p.kind === entry.kind);
    if (preset) return preset.customLabel ? t("Custom (OpenAI-compatible)") : preset.label;
    return tgHostOf(entry.baseUrl);
  };
  const tgBrand = (entry: TextGeneratorEntry): string => {
    if (entry.kind === "anthropic") return "anthropic";
    let url: URL | null = null;
    try {
      url = new URL(entry.baseUrl);
    } catch {}
    const host = url?.hostname ?? "";
    if (host === "openrouter.ai" || host.endsWith(".openrouter.ai")) return "openrouter";
    if (host === "api.openai.com") return "openai";
    if (url?.port === "11434" || host.includes("ollama")) return "ollama";
    return "openaiCompatible";
  };
  const nextTgId = (base: string): string => {
    const taken = new Set<string>([
      ...Object.keys(props.textGenerators),
      ...props.providers.map((p) => p.id),
      "opencode",
      "claudeAgent",
      "codex",
      "pi",
      "antigravity",
      "fx",
      "kiro",
      "acpRegistry",
      "cursor",
      "grok",
      "muse",
      "custom",
    ]);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = base + "-" + String(suffix);
    return id;
  };
  // One wizard "Use it" task row (original TextGenerationTaskPicker):
  // label + follows/test status, picker over text generation targets,
  // and a Test button when the effective selection is a generator.
  const renderTgTaskRow = (row: {
    label: string;
    own: ModelSelection | null;
    effective: ModelSelection | null;
    noneLabel: string;
    onChange: (sel: ModelSelection | null) => void;
  }) => {
    const testKey = row.effective
      ? row.effective.providerID + ":" + row.effective.modelID
      : "";
    const entry = row.effective ? props.textGenerators[row.effective.providerID] : undefined;
    const shown = tgTestResult() && tgTestResult()!.key === testKey ? tgTestResult() : null;
    return (
      <View class="flex-row items-start justify-between gap-3">
        <View class="flex-1 min-w-0 gap-0.5">
          <Text class="text-sm text-foreground">{row.label}</Text>
          {shown?.error ? (
            <Text class="text-xs text-red-600">{shown.error}</Text>
          ) : shown && row.effective ? (
            <Text class="text-xs text-muted-foreground">
              {t("%{model} answered. It works.", { model: row.effective.modelID })}
            </Text>
          ) : row.own === null && row.effective ? (
            <Text class="text-xs text-muted-foreground">
              {t("Follows the text generation model")}
            </Text>
          ) : null}
        </View>
        <View class="w-56 shrink-0">
          <ModelSelect
            catalog={textGenCatalog()}
            value={row.effective}
            noneLabel={row.noneLabel}
            accessibilityLabel={row.label}
            onChange={(sel) => row.onChange(sel)}
          />
        </View>
        {entry && row.effective ? (
          <Button
            class="h-8 px-3 shrink-0 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Test")}
            disabled={tgTesting()}
            onPress={() => {
              const ent = entry!;
              const model = row.effective!.modelID;
              const key = testKey;
              tgTesting.set(true);
              void testTextGeneratorModel(ent, model).then((error) => {
                tgTesting.set(false);
                tgTestResult.set({ key, error });
              });
            }}
          >
            <Text class="text-xs font-medium text-foreground">{t("Test")}</Text>
          </Button>
        ) : null}
      </View>
    );
  };
  const openTgEditor = (target: { id: string; entry: TextGeneratorEntry } | null) => {
    tgFormError.set("");
    tgConnected.set(null);
    tgKeyDraft.set("");
    if (target) {
      tgEditing.set({ id: target.id });
      tgBaseUrlDraft.set(target.entry.baseUrl);
      tgLabelDraft.set(target.entry.label ?? "");
    } else {
      tgEditing.set("new");
      const preset = TG_PRESETS[0];
      tgPreset.set(preset.id);
      tgBaseUrlDraft.set(preset.baseUrl);
      tgLabelDraft.set("");
    }
  };
  const tgConnect = async () => {
    const editing = tgEditing();
    if (!editing || tgConnecting()) return;
    const existing = editing === "new" ? null : props.textGenerators[editing.id];
    if (editing !== "new" && !existing) return;
    const preset = TG_PRESETS.find((p) => p.id === tgPreset()) ?? TG_PRESETS[0];
    const kind = existing?.kind ?? preset.kind;
    const baseUrl = tgBaseUrlDraft().trim();
    const label = tgLabelDraft().trim();
    const apiKey = tgKeyDraft().trim() || existing?.apiKey || "";
    if (!baseUrl) return;
    tgConnecting.set(true);
    tgFormError.set("");
    const models = await listTextGeneratorModels(baseUrl, apiKey, kind);
    tgConnecting.set(false);
    if (!models) {
      tgFormError.set(t("Could not connect to the model API."));
      return;
    }
    const id = editing === "new" ? nextTgId(preset.id) : editing.id;
    const entry: TextGeneratorEntry = {
      kind,
      ...(label ? { label } : {}),
      baseUrl,
      apiKey,
      enabled: existing?.enabled ?? true,
    };
    props.onTextGeneratorsChange({ ...props.textGenerators, [id]: entry });
    tgConnected.set({ name: tgDisplayName(entry), count: models.length });
  };
  const tgLoadModels = async (id: string, refresh: boolean) => {
    const entry = props.textGenerators[id];
    if (!entry) return;
    if (refresh) tgRefreshing.set(true);
    tgModelsError.set("");
    const models = await listTextGeneratorModels(entry.baseUrl, entry.apiKey, entry.kind);
    tgRefreshing.set(false);
    if (!models) {
      tgModelsError.set(t("The model list couldn't load."));
      return;
    }
    tgModels.set(models);
  };
  const commitHealthInterval = (seconds: number) => {
    healthIntervalDraft.set(null);
    props.onGeneralChange({
      providerHealthRefreshIntervalSec: Math.max(0, Math.floor(seconds)),
    });
  };
  const advisoryOf = (inst: ProviderInstance) => providerVersionAdvisory(inst, probeOf(inst));
  const renderAdvisory = (inst: ProviderInstance) => {
    const adv = advisoryOf(inst);
    if (!adv) return null;
    return (
      <Popover
        open={advisoryOpenFor() === inst.id}
        onOpenChange={(e) => advisoryOpenFor.set(e.open ? inst.id : null)}
        placement="bottom"
        align="end"
        offset={8}
        trigger={
          <Button
            class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Update available, view details")}
            tooltip={adv.title}
          >
            <Icon name="circle-arrow-up" size={14} />
          </Button>
        }
      >
        <View class="w-[320px] px-3 py-2.5 gap-1">
          <Text class="text-sm font-semibold text-foreground">{adv.title}</Text>
          <Text class="text-xs text-muted-foreground">{adv.detail}</Text>
        </View>
      </Popover>
    );
  };
  const updateCustomDraft = (fn: (d: CustomEditDraft) => CustomEditDraft) => {
    const cur = customEditDraft();
    if (!cur) return;
    customEditError.set("");
    customEditDraft.set(fn(cur));
  };
  const renderCustomEditor = (inst: ProviderInstance) => {
    const draft = customEditDraft();
    if (!draft) return null;
    const presets = descriptorPresetFor(inst.driver);
    const startFromCandidates = modelsForInstance(inst).filter(
      (r) => !r.isCustom && (r.efforts?.length ?? 0) > 0,
    );
    const updateDescriptor = (key: string, patch: Partial<CustomEditDescriptor>) =>
      updateCustomDraft((cur) => ({
        ...cur,
        descriptors: cur.descriptors.map((d) => (d.key === key ? { ...d, ...patch } : d)),
      }));
    const updateChoice = (dk: string, ck: string, patch: Partial<CustomEditChoice>) =>
      updateCustomDraft((cur) => ({
        ...cur,
        descriptors: cur.descriptors.map((d) =>
          d.key !== dk
            ? d
            : {
                ...d,
                choices: d.choices.map((c) =>
                  c.key === ck ? { ...c, ...patch } : patch.isDefault ? { ...c, isDefault: false } : c,
                ),
              },
        ),
      }));
    const idSelectValue = (descriptor: CustomEditDescriptor) =>
      presets.some((p) => p.id === descriptor.id) ? descriptor.id : CUSTOM_DESCRIPTOR_ID_VALUE;
    const applyPresetId = (descriptor: CustomEditDescriptor, value: string) => {
      if (value === CUSTOM_DESCRIPTOR_ID_VALUE) {
        updateDescriptor(descriptor.key, { id: "" });
        return;
      }
      const preset = presets.find((p) => p.id === value);
      if (!preset) return;
      updateDescriptor(descriptor.key, {
        id: preset.id,
        label: t(preset.label),
        type: preset.type,
        choices: (preset.choices ?? []).map((c) => ({
          key: nextCustomEditKey(),
          id: c.id,
          label: t(c.label),
          isDefault: !!c.isDefault,
        })),
        currentBooleanValue: undefined,
      });
    };
    const handleSave = () => {
      const problem = validateCustomDraft(draft);
      if (problem) {
        customEditError.set(problem);
        return;
      }
      const next = definitionFromDraft(draft);
      updateInstance(inst.id, {
        customModels: (inst.customModels ?? []).map((c) => (c.slug === draft.slug ? next : c)),
      });
      editingCustomSlug.set(null);
      customEditDraft.set(null);
      customEditError.set("");
    };
    const cancelEdit = () => {
      editingCustomSlug.set(null);
      customEditDraft.set(null);
      customEditError.set("");
    };
    const selectTrigger = (label: string) => (
      <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5">
        <Text class="flex-1 text-sm text-foreground">{label}</Text>
        <Icon name="chevron-down" size={14} />
      </View>
    );
    const editorSelect = (
      label: string,
      value: string,
      items: { value: string; title: string }[],
      onVal: (v: string) => void,
      a11y: string,
    ) => (
      <Select
        class="w-full"
        placement="bottom"
        align="end"
        cover={false}
        popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
        listClass="max-h-[320px]"
        itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
        trigger={selectTrigger(label)}
        value={value}
        onChange={(e) => {
          if (e.value != null) onVal(e.value);
        }}
        items={items}
        accessibilityLabel={a11y}
      />
    );
    const inputClass =
      "h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground";
    return (
      <View class="mx-2 mt-1 mb-2 flex flex-col gap-3 rounded-md border border-border bg-muted/20 p-3">
        <View class="flex flex-col gap-1">
          <Text class="text-xs text-muted-foreground">{t("Display name")}</Text>
          <Input
            value={draft.name}
            onChange={(e) => updateCustomDraft((cur) => ({ ...cur, name: e.value }))}
            placeholder={draft.slug}
            accessibilityLabel={t("Display name")}
            class={"w-72 " + inputClass}
          />
        </View>
        <View class="flex flex-col gap-2">
          <View class="flex flex-wrap flex-row items-center justify-between gap-2">
            <Text class="text-xs text-muted-foreground">{t("Options shown in the composer")}</Text>
            {startFromCandidates.length ? (
              <View class="w-44 shrink-0">
                {editorSelect(
                  t("Copy from…"),
                  CUSTOM_START_FROM_NONE,
                  [
                    { value: CUSTOM_START_FROM_NONE, title: t("Copy from…") },
                    ...startFromCandidates.map((r) => ({ value: r.slug, title: r.label })),
                  ],
                  (v) => {
                    if (v === CUSTOM_START_FROM_NONE) return;
                    const row = startFromCandidates.find((r) => r.slug === v);
                    const eff = (row?.efforts ?? []).filter((id) => id !== "default");
                    if (!eff.length) return;
                    updateCustomDraft((cur) => ({
                      ...cur,
                      descriptors: [
                        {
                          key: nextCustomEditKey(),
                          type: "select",
                          id: presets[0]?.id ?? "effort",
                          label: presets[0] ? t(presets[0].label) : t("Reasoning"),
                          choices: eff.map((id) => ({
                            key: nextCustomEditKey(),
                            id,
                            label: id,
                            isDefault: false,
                          })),
                        },
                      ],
                    }));
                  },
                  t("Copy options from a built-in model"),
                )}
              </View>
            ) : null}
          </View>
          {draft.descriptors.length === 0 ? (
            <Text class="text-xs text-muted-foreground/70">
              {t("No custom options. The composer uses the provider's default options.")}
            </Text>
          ) : null}
          {draft.descriptors.map((descriptor, index) => (
            <View class="flex flex-col gap-2 rounded-md border border-border/60 bg-background/40 p-2.5">
              <View class="flex flex-wrap flex-row items-center gap-2">
                <Text class="w-14 shrink-0 text-xs text-muted-foreground">
                  {t("Option %{number}", { number: String(index + 1) })}
                </Text>
                {presets.length ? (
                  <View class="w-40 shrink-0">
                    {editorSelect(
                      idSelectValue(descriptor) === CUSTOM_DESCRIPTOR_ID_VALUE
                        ? t("Custom…")
                        : descriptor.id,
                      idSelectValue(descriptor),
                      [
                        ...presets.map((p) => ({ value: p.id, title: p.id })),
                        { value: CUSTOM_DESCRIPTOR_ID_VALUE, title: t("Custom…") },
                      ],
                      (v) => applyPresetId(descriptor, v),
                      t("Option id"),
                    )}
                  </View>
                ) : null}
                {idSelectValue(descriptor) === CUSTOM_DESCRIPTOR_ID_VALUE ? (
                  <Input
                    value={descriptor.id}
                    onChange={(e) => updateDescriptor(descriptor.key, { id: e.value })}
                    placeholder="optionId"
                    accessibilityLabel={t("Option id")}
                    class={"w-36 shrink-0 font-mono " + inputClass}
                  />
                ) : null}
                <Input
                  value={descriptor.label}
                  onChange={(e) => updateDescriptor(descriptor.key, { label: e.value })}
                  placeholder={t("Label")}
                  accessibilityLabel={t("Option label")}
                  class={"flex-1 min-w-0 " + inputClass}
                />
                <View class="w-32 shrink-0">
                  {editorSelect(
                    descriptor.type === "boolean" ? t("Toggle") : t("Choices"),
                    descriptor.type,
                    [
                      { value: "select", title: t("Choices") },
                      { value: "boolean", title: t("Toggle") },
                    ],
                    (v) =>
                      updateDescriptor(descriptor.key, {
                        type: v === "boolean" ? "boolean" : "select",
                      }),
                    t("Option type"),
                  )}
                </View>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                  accessibilityLabel={t("Remove option %{number}", {
                    number: String(index + 1),
                  })}
                  onPress={() =>
                    updateCustomDraft((cur) => ({
                      ...cur,
                      descriptors: cur.descriptors.filter((d) => d.key !== descriptor.key),
                    }))
                  }
                >
                  <Icon name="x" size={12} />
                </Button>
              </View>
              {descriptor.type === "select" ? (
                <View class="flex flex-col gap-1.5 pl-16">
                  {descriptor.choices.map((choice) => (
                    <View class="flex flex-row items-center gap-2">
                      <Input
                        value={choice.id}
                        onChange={(e) =>
                          updateChoice(descriptor.key, choice.key, { id: e.value })
                        }
                        placeholder={t("value")}
                        accessibilityLabel={t("Choice value")}
                        class={"w-28 shrink-0 font-mono " + inputClass}
                      />
                      <Input
                        value={choice.label}
                        onChange={(e) =>
                          updateChoice(descriptor.key, choice.key, { label: e.value })
                        }
                        placeholder={t("Label")}
                        accessibilityLabel={t("Choice label")}
                        class={"flex-1 min-w-0 " + inputClass}
                      />
                      <View class="flex flex-row shrink-0 items-center gap-1.5">
                        <Switch
                          trackClass={SWITCH_TRACK}
                          thumbClass={SWITCH_THUMB}
                          checked={choice.isDefault}
                          accessibilityLabel={t("Default choice")}
                          onChange={(e) =>
                            updateChoice(descriptor.key, choice.key, { isDefault: e.checked })
                          }
                        />
                        <Text class="text-xs text-muted-foreground">{t("Default")}</Text>
                      </View>
                      <Button
                        class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Remove choice")}
                        onPress={() =>
                          updateDescriptor(descriptor.key, {
                            choices: descriptor.choices.filter((c) => c.key !== choice.key),
                          })
                        }
                      >
                        <Icon name="x" size={12} />
                      </Button>
                    </View>
                  ))}
                  <Button
                    class="flex-row items-center gap-1 self-start h-6 px-1 rounded-md hover:bg-accent"
                    accessibilityLabel={t("Add choice")}
                    onPress={() =>
                      updateDescriptor(descriptor.key, {
                        choices: [...descriptor.choices, emptyCustomChoice()],
                      })
                    }
                  >
                    <Icon name="plus" size={12} />
                    <Text class="text-xs text-muted-foreground">{t("Add choice")}</Text>
                  </Button>
                </View>
              ) : null}
            </View>
          ))}
          <View class="flex flex-wrap flex-row gap-1">
            {presets
              .filter((p) => !draft.descriptors.some((d) => d.id === p.id))
              .map((preset) => (
                <Button
                  class="flex-row items-center gap-1 h-6 px-1.5 rounded-md hover:bg-accent"
                  accessibilityLabel={t(preset.label)}
                  onPress={() =>
                    updateCustomDraft((cur) => ({
                      ...cur,
                      descriptors: [...cur.descriptors, descriptorFromPresetDef(preset)],
                    }))
                  }
                >
                  <Icon name="plus" size={12} />
                  <Text class="text-xs text-muted-foreground">{t(preset.label)}</Text>
                </Button>
              ))}
            <Button
              class="flex-row items-center gap-1 h-6 px-1.5 rounded-md hover:bg-accent"
              accessibilityLabel={t("Custom option")}
              onPress={() =>
                updateCustomDraft((cur) => ({
                  ...cur,
                  descriptors: [...cur.descriptors, emptyCustomDescriptor()],
                }))
              }
            >
              <Icon name="plus" size={12} />
              <Text class="text-xs text-muted-foreground">{t("Custom option")}</Text>
            </Button>
          </View>
        </View>
        {customEditError() ? (
          <Text class="text-xs text-red-600">{customEditError()}</Text>
        ) : null}
        <View class="flex flex-row gap-2">
          <Button
            class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Save")}
            onPress={handleSave}
          >
            <Text class="text-xs font-medium text-foreground">{t("Save")}</Text>
          </Button>
          <Button
            class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Cancel")}
            onPress={cancelEdit}
          >
            <Text class="text-xs text-foreground">{t("Cancel")}</Text>
          </Button>
        </View>
      </View>
    );
  };
  const STDIO_CATALOG_IDS = new Set(["claudeAgent", "codex", "pi", "fx", "kiro", "antigravity", "custom"]);
  const providerCatalogMatchesInstance = (providerId: string, inst: ProviderInstance) => {
    if (providerId.startsWith("acp:")) {
      const agentId = providerId.slice(4);
      return inst.driver === "acpRegistry" && (inst.agentId === agentId || inst.id === agentId);
    }
    if (inst.driver === "opencode") {
      return !STDIO_CATALOG_IDS.has(providerId) && !providerId.startsWith("acp:");
    }
    if (inst.driver === "acpRegistry") return providerId === `acp:${inst.agentId ?? ""}`;
    if (inst.driver === "custom") return providerId === "custom";
    const want = inst.driver;
    return providerId === want;
  };
  const modelsForInstance = (inst: ProviderInstance) => {
    const rows: { key: string; slug: string; label: string; providerId: string; isCustom: boolean; efforts?: string[] }[] = [];
    for (const provider of props.catalog?.providers ?? []) {
      if (provider.id === "replay") continue;
      if (!providerCatalogMatchesInstance(provider.id, inst)) continue;
      for (const m of provider.models) {
        rows.push({
          key: inst.driver === "opencode" ? `${provider.id}/${m.id}` : m.id,
          slug: m.id,
          label: m.label,
          providerId: provider.id,
          isCustom: false,
          ...(m.efforts ? { efforts: m.efforts } : {}),
        });
      }
    }
    for (const c of inst.customModels ?? []) {
      rows.push({ key: c.slug, slug: c.slug, label: c.name || c.slug, providerId: "", isCustom: true });
    }
    // Original modelOrder preference ranks listed models first;
    // unlisted keep catalog order (sortModelsForProviderInstance).
    const order = inst.modelOrder ?? [];
    if (order.length) {
      const rank = new Map(order.map((k, i) => [k, i]));
      return rows
        .map((row, idx) => ({ row, idx }))
        .sort((a, b) => {
          const ra = rank.get(a.row.key) ?? Number.MAX_SAFE_INTEGER;
          const rb = rank.get(b.row.key) ?? Number.MAX_SAFE_INTEGER;
          return ra - rb || a.idx - b.idx;
        })
        .map((x) => x.row);
    }
    return rows;
  };
  const STATUS_DOT_COLORS: Record<ProviderStatusKey, string> = {
    disabled: "#a1a1aa",
    error: "#dc2626",
    neutral: "#71717a",
    ready: "#16a34a",
    warning: "#d97706",
  };
  const providerStatusInfo = (inst: ProviderInstance) =>
    summarizeProviderStatus(inst, probeOf(inst));
  const showInstallFor = (inst: ProviderInstance) => {
    const pr = probeOf(inst);
    return !!pr && !pr.path && !!installCommandFor(inst);
  };
  const providerStatus = (inst: ProviderInstance): string => {
    const info = providerStatusInfo(inst);
    const pr = probeOf(inst);
    return pr && info.detail && (info.key === "error" || info.key === "warning")
      ? info.headline + " · " + info.detail
      : info.headline;
  };
  const section = props.section;
  const activeLabel = () =>
    t(SECTIONS.find((s) => s.id === section())?.label ?? "Appearance");
const storageInfo = signal<{ key: string; bytes: number }[]>([]);
const diagProbes = signal<Record<string, ProviderProbe>>({});
const diagLoaded = signal(false);
  /** Host samples taken while the Diagnostics page is open (original
   * resource history). */
  const resourceHistory = signal<ResourceSample[]>([]);
  const resourceSampling = signal(false);
  const takeResourceSample = () => {
    resourceSampling.set(true);
    void probeMachineLoad()
      .then((snapshot) => {
        resourceHistory.set(
          pushResourceSample(resourceHistory(), sampleFromLoad(snapshot)),
        );
      })
      .catch(() => {
        resourceHistory.set(
          pushResourceSample(resourceHistory(), sampleFromLoad(null)),
        );
      })
      .finally(() => resourceSampling.set(false));
  };
  effect(() => {
    if (props.section() !== "diagnostics") return;
    takeResourceSample();
    const timer = setInterval(takeResourceSample, 10000);
    return () => clearInterval(timer);
  });
const diagProcesses = signal<{
  rootPid: number | null;
  processes: ServeProcessInfo[];
} | null>(null);
const loadDiagProcesses = () => {
  diagProcesses.set(null);
  void probeServeProcesses()
    .then((r) => diagProcesses.set(r))
    .catch(() => diagProcesses.set({ rootPid: null, processes: [] }));
};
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
  if (sec === "diagnostics" && diagProcesses() === null) {
    loadDiagProcesses();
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
const renderAbout = () => {
  const version = appInfo().version ?? "";
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("App")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Version")}
            description={t("Current version of the application.")}
          >
            {version ? (
              <Button
                class="h-7 px-1.5 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Copy version %{version}", { version })}
                tooltip={t("Copy version")}
                onPress={() => {
                  void Clipboard.writeText(version)
                    .then(() => flashSettingsToast(t("Copied")))
                    .catch(() => flashSettingsToast(t("Could not copy version")));
                }}
              >
                <Text class="text-xs font-medium text-muted-foreground">{version}</Text>
              </Button>
            ) : null}
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Legal")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Privacy policy")}
            description={t(
              "How we handle your data, including the pseudonymous product usage data T3 Code collects.",
            )}
          />
          <SettingRow
            label={t("Open source licenses")}
            description={t("Notices for dependencies, assets, and optional tools used by T3 Code.")}
          />
        </View>
      </View>
    </View>
  );
};

const renderLabs = () => {
  const labs = props.labsSettings;
  const setLabs = (patch: Partial<LabsSettings>) => props.onLabsChange(patch);
  const feedbackDesc = props.settingsMixed["labs.agentFeedbackMode"]
    ? t("The selected machines use different agent feedback modes.")
    : labs.agentFeedbackMode === "on-request"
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
            label={t("Boring sidebar (group by project)")}
            description={t(
              "Group sidebar threads into project folders. Pinned threads stay on top, and Snoozed and Settled stay below the folders.",
            )}
          >
            <SettingsSwitch
              checked={labs.boringSidebarEnabled}
              label={t("Boring sidebar (group by project)")}
              onChange={(v) => setLabs({ boringSidebarEnabled: v })}
            />
          </SettingRow>
          {labs.boringSidebarEnabled ? (
            <SettingRow
              label={t("Two-line folder rows")}
              description={t(
                "Show folder threads on two lines: the title, then the items you place on the sidebar thread card in Appearance.",
              )}
            >
              <SettingsSwitch
                checked={labs.boringSidebarMultilineRows}
                label={t("Two-line folder rows")}
                onChange={(v) => setLabs({ boringSidebarMultilineRows: v })}
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("Thread groups")}
            description={t(
              "Keep this machine's related threads together in the sidebar, with threads from other projects and machines. Its agents can read and change groups. Turn it on for each machine. While off, its threads keep their groups but nothing shows them.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.threadGroupsEnabled}
              mixed={props.settingsMixed["labs.threadGroupsEnabled"] === true}
              label={t("Thread groups")}
              onChange={(v) => setLabs({ threadGroupsEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Thread pop-out windows")}
            description={t("Right-click a thread to open it in its own window.")}
          >
            <SettingsSwitch
              checked={labs.threadPopoutWindowsEnabled}
              label={t("Thread pop-out windows")}
              onChange={(v) => setLabs({ threadPopoutWindowsEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Guest links")}
            description={t(
              "Share a thread with a guest who watches it live in a browser and sends messages you approve. Needs T3 Connect: sign in and link this machine in Sharing & access. Turning it off stops every guest link.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.guestSharingEnabled}
              mixed={props.settingsMixed["labs.guestSharingEnabled"] === true}
              label={t("Guest links")}
              onChange={(v) => setLabs({ guestSharingEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Workflows")}
            description={t(
              "Run multi-step workflows from files in the workflows folder of this server's T3 home. Open them from the command palette. While off, nothing in that folder runs; runs wait until it is on again.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.workflowsEnabled}
              mixed={props.settingsMixed["labs.workflowsEnabled"] === true}
              label={t("Workflows")}
              onChange={(v) => setLabs({ workflowsEnabled: v })}
            />
          </SettingRow>
          {labs.workflowsEnabled ? (
            <SettingRow
              label={t("Skipped runs kept")}
              description={t(
                "How many skipped runs each workflow keeps in its history. Older skipped runs are deleted; runs that did something are always kept.",
              )}
              onReset={
                props.settingsMixed["labs.workflowSkippedRunsKept"] ||
                labs.workflowSkippedRunsKept !== 500
                  ? () => setLabs({ workflowSkippedRunsKept: 500 })
                  : undefined
              }
              resetLabel={t("Reset skipped runs kept to default")}
            >
              <RetentionInput
                label={t("Skipped runs kept")}
                value={
                  props.settingsMixed["labs.workflowSkippedRunsKept"]
                    ? null
                    : labs.workflowSkippedRunsKept
                }
                placeholder={
                  props.settingsMixed["labs.workflowSkippedRunsKept"] ? t("Mixed") : undefined
                }
                min={0}
                onChange={(n) => setLabs({ workflowSkippedRunsKept: n ?? 500 })}
              />
            </SettingRow>
          ) : null}
          <SettingRow
            label={t("MCP gateway")}
            description={t(
              "Agents reach HTTP MCP servers through T3 Code, which signs them in and keeps the sign-in out of the agent's config. Servers signed in elsewhere sign in again here. Open threads switch over when their agent restarts.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.mcpGatewayEnabled}
              mixed={props.settingsMixed["labs.mcpGatewayEnabled"] === true}
              label={t("MCP gateway")}
              onChange={(v) => setLabs({ mcpGatewayEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Simlock device hosts (alpha)")}
            description={t(
              "Let the Device panel lease simulators and emulators from your own Simlock pool, added in Devices. An alpha that may change or break. T3 Code never installs Simlock.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.simlockDeviceHostsEnabled}
              mixed={props.settingsMixed["labs.simlockDeviceHostsEnabled"] === true}
              label={t("Simlock device hosts")}
              onChange={(v) => setLabs({ simlockDeviceHostsEnabled: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Fast worktree checkout")}
            description={t(
              "On a Mac, clone new worktrees from a checkout cached in the T3 home folder instead of writing every file. Uses Git’s normal checkout when it can’t. Turning it off deletes the cache.",
            )}
          >
            <ScopedSettingsSwitch
              checked={labs.fastWorktreeCheckout}
              mixed={props.settingsMixed["labs.fastWorktreeCheckout"] === true}
              label={t("Fast worktree checkout")}
              onChange={(v) => setLabs({ fastWorktreeCheckout: v })}
            />
          </SettingRow>
          <SettingRow label={t("Agent feedback")} description={feedbackDesc}>
            <MiniSelect
              value={
                props.settingsMixed["labs.agentFeedbackMode"] ? null : labs.agentFeedbackMode
              }
              placeholder={t("Mixed")}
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
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t("Labs rows without an NSH surface are stored only.")}
      </Text>
    </View>
  );
};

const renderDiagnostics = () => {
  const diag = diagProcesses();
  const procs = diag?.processes ?? [];
  const rootPid = diag?.rootPid ?? null;
  const children = procs.filter((p) => p.pid !== rootPid);
  const cpuTotal = children.reduce((a, p) => a + p.cpu, 0);
  const rssTotal = children.reduce((a, p) => a + p.rssKb, 0);
  const procName = (command: string) => {
    const first = command.split(" ")[0] ?? command;
    const base = first.split("/").pop() ?? first;
    return base || command;
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">
          {t("Environment server")}
        </Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Local environment server")}
            description={
              environmentServer().phase === "ready"
                ? t("Running v%{version} on 127.0.0.1:%{port}.", {
                    version: environmentServer().version ?? "",
                    port: String(environmentServer().port ?? 0),
                  })
                : environmentServer().phase === "starting"
                  ? t("Starting…")
                  : environmentServer().phase === "stopped"
                    ? t("Stopped.")
                    : t("Unavailable: %{reason}", {
                        reason: environmentServer().error ?? "",
                      })
            }
          >
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Restart environment server")}
              tooltip={t("Restart environment server")}
              onPress={() => void restartEnvironmentServer()}
            >
              <Icon name="rotate-cw" size={14} />
            </Button>
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Agent provider")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Provider process")}
            description={(() => {
              const status = openCodeProviderStatus();
              if (!status.running) return t("Not running.");
              return (
                "opencode serve · 127.0.0.1:" +
                String(status.port ?? 0) +
                (status.viaServer ? " · " + t("environment server") : "") +
                (status.pid ? " · pid " + String(status.pid) : "")
              );
            })()}
          >
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Restart agent provider")}
              onPress={() => void restartOpenCodeProvider()}
            >
              <Text class="text-sm text-foreground">{t("Restart")}</Text>
            </Button>
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Live Processes")}
          </Text>
          <Button
            class="size-8 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Refresh process diagnostics")}
            tooltip={t("Refresh process diagnostics")}
            onPress={() => loadDiagProcesses()}
          >
            <Icon name="rotate-cw" size={14} />
          </Button>
        </View>
        <View class="border border-border rounded-lg px-4">
          {diag === null ? (
            <SettingRow first label={t("Loading live processes...")} description={""} />
          ) : procs.length === 0 ? (
            <SettingRow
              first
              label={t("No live descendant processes found.")}
              description={""}
            />
          ) : (
            <>
              <SettingRow
                first
                label={t("Child Processes")}
                description={String(children.length)}
              />
              <SettingRow
                label={t("CPU")}
                description={cpuTotal.toFixed(1) + "%"}
              />
              <SettingRow
                label={t("Memory")}
                description={formatBytes(rssTotal * 1024)}
              />
              <SettingRow
                label={t("Server PID")}
                description={rootPid !== null ? String(rootPid) : ""}
              />
              {procs.map((p) => (
                <SettingRow
                  label={procName(p.command)}
                  description={
                    "PID " +
                    String(p.pid) +
                    " · " +
                    p.cpu.toFixed(1) +
                    "% CPU · " +
                    formatBytes(p.rssKb * 1024)
                  }
                />
              ))}
            </>
          )}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Resource history")}</Text>
        <View class="border border-border rounded-lg px-4">
          <View class="flex-row items-center gap-2 py-2.5">
            <Text class="flex-1 text-xs text-muted-foreground">
              {t("CPU, memory and disk, sampled while this page is open.")}
            </Text>
            <Button
              class="h-8 items-center justify-center rounded-md border border-border bg-background px-2.5 hover:bg-accent"
              accessibilityLabel={t("Take a sample")}
              disabled={resourceSampling()}
              onPress={() => takeResourceSample()}
            >
              <Text class="text-sm text-foreground">
                {resourceSampling() ? t("Sampling…") : t("Take a sample")}
              </Text>
            </Button>
          </View>
          {resourceHistory().length === 0 ? (
            <Text class="text-xs text-muted-foreground pb-3">
              {t("No samples yet.")}
            </Text>
          ) : (
            resourceHistory()
              .slice()
              .reverse()
              .slice(0, 8)
              .map((sample: ResourceSample, index: number) => {
                const memoryPct = usedPercentOf(
                  sample.memoryUsedBytes,
                  sample.memoryTotalBytes,
                );
                const diskPct = usedPercentOf(
                  sample.diskTotalBytes !== null && sample.diskFreeBytes !== null
                    ? sample.diskTotalBytes - sample.diskFreeBytes
                    : null,
                  sample.diskTotalBytes,
                );
                return (
                  <View
                    class={
                      "flex-row items-center gap-3 py-2 " +
                      (index === 0 ? "" : "border-t border-border/60")
                    }
                  >
                    <Text class="w-20 text-xs tabular-nums text-muted-foreground">
                      {formatTimeOfDay(
                        new Date(sample.at).getHours() +
                          ":" +
                          String(new Date(sample.at).getMinutes()).padStart(2, "0"),
                      )}
                    </Text>
                    <Text class="flex-1 text-xs text-foreground">
                      {t("CPU %{value}", {
                        value: sample.cpuPercent === null ? "—" : sample.cpuPercent + "%",
                      })}
                    </Text>
                    <Text class="flex-1 text-xs text-foreground">
                      {t("Memory %{value}", {
                        value: memoryPct === null ? "—" : memoryPct + "%",
                      })}
                    </Text>
                    <Text class="flex-1 text-xs text-foreground">
                      {t("Disk %{value}", {
                        value:
                          diskPct === null
                            ? "—"
                            : diskPct + "% · " + formatBytes(sample.diskFreeBytes ?? 0) + " free",
                      })}
                    </Text>
                  </View>
                );
              })
          )}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Storage")}</Text>
        {storageRows()}
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Trace diagnostics need a trace store; the local environment server does not record traces yet. Live Processes reads this app's opencode serve process tree on this machine.",
        )}
      </Text>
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
  const td = () => props.threadDefaults;
  const setTdRow = (patch: Partial<ThreadDefaults>) => props.onThreadDefaultsChange(patch);
  const profileDesc =
    td().backgroundActivityProfile === "performance"
      ? t(
          "Allows scoped background probes while any subscribed client remains connected.",
        )
      : td().backgroundActivityProfile === "battery-saver"
        ? t(
            "Also pauses background probes when the host or client is on battery.",
          )
        : t("Pauses probes for idle clients, locked hosts, or low power mode.");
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
            onReset={
              !td().checkProviderUpdates
                ? () => setTdRow({ checkProviderUpdates: true })
                : undefined
            }
            resetLabel={t("Reset provider update checks to default")}
          >
            <ScopedSettingsSwitch
              checked={td().checkProviderUpdates}
              mixed={props.settingsMixed["threadDefaults.checkProviderUpdates"] === true}
              label={t("Check provider versions")}
              onChange={(v) => setTdRow({ checkProviderUpdates: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Continue threads after restarts")}
            description={t(
              "Automatically resume interrupted threads after an update, crash, or machine restart on the selected environments.",
            )}
            onReset={
              !td().continueAfterRestarts
                ? () => setTdRow({ continueAfterRestarts: true })
                : undefined
            }
            resetLabel={t("Reset continue threads after restarts to default")}
          >
            <ScopedSettingsSwitch
              checked={td().continueAfterRestarts}
              mixed={props.settingsMixed["threadDefaults.continueAfterRestarts"] === true}
              label={t("Continue threads after restarts")}
              onChange={(v) => setTdRow({ continueAfterRestarts: v })}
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
            label={t("Background activity")}
            description={profileDesc}
            onReset={
              td().backgroundActivityProfile !== "balanced"
                ? () => setTdRow({ backgroundActivityProfile: "balanced" })
                : undefined
            }
            resetLabel={t("Reset background activity to default")}
          >
            <MiniSelect
              value={
                props.settingsMixed["threadDefaults.backgroundActivityProfile"]
                  ? null
                  : td().backgroundActivityProfile
              }
              placeholder={t("Mixed")}
              options={[
                { value: "balanced", label: t("Balanced") },
                { value: "performance", label: t("Performance") },
                { value: "battery-saver", label: t("Battery saver") },
              ]}
              accessibilityLabel={t("Background activity profile")}
              onChange={(v) =>
                setTdRow({
                  backgroundActivityProfile:
                    v === "performance" || v === "battery-saver" ? v : "balanced",
                })
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Keep awake while agents work")}
            description={t(
              "Stop the computer from going to sleep while agents are working, and let it sleep once they finish. Closing a laptop lid still puts it to sleep.",
            )}
            onReset={
              !td().keepAwake ? () => setTdRow({ keepAwake: true }) : undefined
            }
            resetLabel={t("Reset keep awake while agents work to default")}
          >
            <ScopedSettingsSwitch
              checked={td().keepAwake}
              mixed={props.settingsMixed["threadDefaults.keepAwake"] === true}
              label={t("Keep awake while agents work")}
              onChange={(v) => setTdRow({ keepAwake: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Artifacts and logs")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Delete old browser artifacts")}
            description={t(
              "Delete saved browser captures after this many days. Older capture links will no longer open.",
            )}
          >
            <RetentionInput
              label={t("Delete old browser artifacts")}
              value={td().storageBrowserArtifactsAfterDays}
              min={1}
              onChange={(n) => setTdRow({ storageBrowserArtifactsAfterDays: n })}
            />
          </SettingRow>
          <SettingRow
            label={t("Delete old rotated logs")}
            description={t(
              "Delete inactive rotated log files after this many days. Current logs are kept.",
            )}
          >
            <RetentionInput
              label={t("Delete old rotated logs")}
              value={td().storageLogsAfterDays}
              min={1}
              onChange={(n) => setTdRow({ storageLogsAfterDays: n })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Cleanup")}</Text>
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
              <Text class="text-sm text-foreground">
                {t("Delete") + " (" + String(archivedCount) + ")"}
              </Text>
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
            description={
              props.settingsScopeEnv !== "all"
                ? t("Inspect processes, resource use, and logs on this environment.")
                : t("Inspect processes, resource use, and logs on one environment at a time.")
            }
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
      <Text class="text-xs text-muted-foreground">
        {t(
          "The background activity profile and the artifact/log retention days are stored for now — NSH has no server-side sweep or probe gating yet.",
        )}
      </Text>
    </View>
  );
};

const renderSnapShot = () => {
  const snap = props.snapShotSettings;
  const setSnap = (patch: Partial<SnapShotSettings>) => props.onSnapShotChange(patch);
  const appleModifierLabels =
    platform === "macos"
      ? [
          { value: "shift", label: "Shift" },
          { value: "meta", label: "Command" },
          { value: "control", label: "Control" },
          { value: "alt", label: "Option" },
        ]
      : [
          { value: "shift", label: "Shift" },
          { value: "meta", label: "Super" },
          { value: "control", label: "Ctrl" },
          { value: "alt", label: "Alt" },
        ];
  const soundSelection = snap.playSound ? snap.sound : "off";
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("SnapShots")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Enable snapshots")}
            description={t("Capture a window and attach it to your current draft.")}
          >
            <SettingsSwitch
              checked={snap.enabled}
              label={t("Enable snapshots")}
              onChange={(v) => setSnap({ enabled: v })}
            />
          </SettingRow>
          {snap.enabled ? (
            <>
              <SettingRow
                label={t("Include app text")}
                description={t("Include text and controls when the app makes them available.")}
              >
                <SettingsSwitch
                  checked={snap.includeAccessibility}
                  label={t("Include app text in snapshots")}
                  onChange={(v) => setSnap({ includeAccessibility: v })}
                />
              </SettingRow>
              <SettingRow
                label={t("Capture shortcut")}
                description={t("Capture the window you're using without switching apps.")}
              >
                <View class="gap-2">
                  <MiniSelect
                    value={snap.shortcutKind}
                    options={[
                      { value: "both-shift-keys", label: t("Both Shift keys") },
                      { value: "modifier-pair", label: t("Modifier pair") },
                    ]}
                    accessibilityLabel={t("Capture shortcut")}
                    onChange={(v) =>
                      setSnap({
                        shortcutKind: v === "modifier-pair" ? "modifier-pair" : "both-shift-keys",
                      })
                    }
                  />
                  {snap.shortcutKind === "modifier-pair" ? (
                    <MiniSelect
                      value={snap.shortcutModifier}
                      options={appleModifierLabels}
                      accessibilityLabel={t("Capture shortcut")}
                      onChange={(v) => setSnap({ shortcutModifier: v })}
                    />
                  ) : null}
                </View>
              </SettingRow>
              <SettingRow
                label={t("Capture sound")}
                description={t("Choose the sound played when capture starts.")}
              >
                <MiniSelect
                  value={soundSelection}
                  options={[
                    { value: "off", label: t("Off") },
                    { value: "soft-pop", label: t("Whoosh (Default)") },
                    { value: "camera-shutter", label: t("Click") },
                  ]}
                  accessibilityLabel={t("Capture sound")}
                  onChange={(v) => {
                    if (v === "off") setSnap({ playSound: false });
                    else if (v === "camera-shutter")
                      setSnap({ playSound: true, sound: "camera-shutter" });
                    else setSnap({ playSound: true, sound: "soft-pop" });
                  }}
                />
              </SettingRow>
              <SettingRow
                label={t("Capture flash")}
                description={t("Show a gentle cue on the captured window.")}
              >
                <SettingsSwitch
                  checked={snap.flash}
                  label={t("Flash captured window")}
                  onChange={(v) => setSnap({ flash: v })}
                />
              </SettingRow>
              <SettingRow
                label={t("Capture animations")}
                description={t("Animate captured windows into your draft.")}
              >
                <SettingsSwitch
                  checked={snap.animations}
                  label={t("Animate snapshots")}
                  onChange={(v) => setSnap({ animations: v })}
                />
              </SettingRow>
            </>
          ) : null}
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
  const zoomLabel = (level: number) => String(Math.round(level * 100)) + "%";
  const viewport = bs.viewport;
  const viewportValue =
    viewport.kind === "fill"
      ? "__fill"
      : viewport.presetId
        ? viewport.presetId
        : "__responsive";
  const selectViewport = (value: string) => {
    if (value === "__fill") {
      setBs({ viewport: { kind: "fill" } });
      return;
    }
    if (value === "__responsive") {
      setBs({
        viewport:
          viewport.kind === "sized"
            ? { kind: "sized", width: viewport.width, height: viewport.height }
            : { kind: "sized", width: 1280, height: 800 },
      });
      return;
    }
    const preset = PREVIEW_VIEWPORT_PRESETS.find((p) => p.id === value);
    if (preset) {
      setBs({
        viewport: {
          kind: "sized",
          width: preset.width,
          height: preset.height,
          presetId: preset.id,
        },
      });
    }
  };
  const commitDimension = (axis: "width" | "height", raw: string) => {
    if (viewport.kind !== "sized") return;
    const n = Number(raw.trim());
    if (!Number.isInteger(n)) return;
    const next = {
      width: axis === "width" ? n : viewport.width,
      height: axis === "height" ? n : viewport.height,
    };
    if (
      next.width < 240 || next.width > 3840 ||
      next.height < 240 || next.height > 3840 ||
      next.width * next.height > 3840 * 2160
    ) {
      return;
    }
    setBs({ viewport: { kind: "sized", width: next.width, height: next.height } });
  };
  const customUrlInvalid =
    bs.searchEngine === "custom" && !isValidSearchUrlTemplate(bs.customSearchUrl);
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Agent access")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Agent browser access")}
            description={
              props.settingsScopeProject
                ? t(
                    "Allow agents in this project to use the shared browser. Applies when the agent session next starts.",
                  )
                : t("Allow agents to use the shared browser. Projects can override it.")
            }
            onReset={
              !bs.agentBrowserAccess
                ? () => setBs({ agentBrowserAccess: true })
                : undefined
            }
            resetLabel={t("Reset default browser access to default")}
          >
            <SettingsSwitch
              checked={bs.agentBrowserAccess}
              label={t("Agent browser access")}
              onChange={(v) => setBs({ agentBrowserAccess: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Browsing")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Open links in")}
            description={t(
              "Where links in the chat and terminal open. Hold ⌘ or Ctrl while clicking a link to open it in your default browser either way.",
            )}
            onReset={
              bs.linkTarget !== "system" ? () => setBs({ linkTarget: "system" }) : undefined
            }
            resetLabel={t("Reset link target to default")}
          >
            <MiniSelect
              value={bs.linkTarget}
              options={[
                { value: "system", label: t("Your default browser") },
                { value: "app", label: "T3 Code" },
              ]}
              accessibilityLabel={t("Open links in")}
              onChange={(v) => setBs({ linkTarget: v === "app" ? "app" : "system" })}
            />
          </SettingRow>
          <SettingRow
            label={t("Auto-show floating preview")}
            description={t(
              "Show the floating preview when an agent opens a browser or device unless the agent says otherwise, and when you close the right panel.",
            )}
            onReset={
              !bs.autoShowFloatingPreview
                ? () => setBs({ autoShowFloatingPreview: true })
                : undefined
            }
            resetLabel={t("Reset auto-show floating preview to default")}
          >
            <SettingsSwitch
              checked={bs.autoShowFloatingPreview}
              label={t("Auto-show floating preview")}
              onChange={(v) => setBs({ autoShowFloatingPreview: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Search engine")}
            description={t(
              "What the address bar searches when you type something that isn't a URL.",
            )}
            onReset={
              bs.searchEngine !== "duckduckgo" || bs.customSearchUrl !== ""
                ? () => setBs({ searchEngine: "duckduckgo", customSearchUrl: "" })
                : undefined
            }
            resetLabel={t("Reset search engine to default")}
          >
            <MiniSelect
              value={bs.searchEngine}
              options={[
                { value: "duckduckgo", label: "DuckDuckGo" },
                { value: "google", label: "Google" },
                { value: "bing", label: "Bing" },
                { value: "brave", label: "Brave Search" },
                { value: "kagi", label: "Kagi" },
                { value: "ecosia", label: "Ecosia" },
                { value: "custom", label: t("Custom") },
              ]}
              accessibilityLabel={t("Search engine")}
              onChange={(v) =>
                setBs({
                  searchEngine:
                    v === "google" || v === "bing" || v === "brave" ||
                    v === "kagi" || v === "ecosia" || v === "custom"
                      ? v
                      : "duckduckgo",
                })
              }
            />
          </SettingRow>
          {bs.searchEngine === "custom" ? (
            <SettingRow
              label={t("Custom search URL")}
              description={
                t("Use %s where the search terms go.") +
                (customUrlInvalid
                  ? " " +
                    t(
                      "Enter an http or https URL containing %s. Searches use DuckDuckGo until then.",
                    )
                  : "")
              }
            >
              <DraftInput
                value={bs.customSearchUrl}
                onChange={(v) => setBs({ customSearchUrl: v })}
                placeholder="https://example.com/search?q=%s"
                accessibilityLabel={t("Custom search URL")}
              />
            </SettingRow>
          ) : null}
          <SettingRow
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
          <AdvancedSettings targetIds={["browser-default-viewport"]}>
            <View>
              <SettingRow
                controlWidth={320}
                label={t("Default browser viewport")}
                description={t(
                  "Tab size for you and agents. Fill fits the panel; other sizes show the device toolbar.",
                )}
                onReset={
                  viewport.kind !== "fill"
                    ? () => setBs({ viewport: { kind: "fill" } })
                    : undefined
                }
                resetLabel={t("Reset default browser viewport to default")}
              >
                <View class="gap-2 items-end">
                  <MiniSelect
                    value={viewportValue}
                    options={[
                      { value: "__fill", label: t("Fill panel") },
                      { value: "__responsive", label: t("Responsive") },
                      ...PREVIEW_VIEWPORT_PRESETS.map((p) => ({
                        value: p.id,
                        label: p.label + " (" + p.detail + ")",
                      })),
                    ]}
                    accessibilityLabel={t("Default browser viewport")}
                    onChange={selectViewport}
                  />
                  {viewport.kind === "sized" ? (
                    <View class="flex-row items-center gap-1 justify-end">
                      <DraftInput
                        value={String(viewport.width)}
                        onChange={(v) => commitDimension("width", v)}
                        accessibilityLabel={t("Default viewport width")}
                        class="w-20 text-sm px-2 py-1.5 border border-border rounded-md"
                      />
                      <Text class="text-xs text-muted-foreground">{"×"}</Text>
                      <DraftInput
                        value={String(viewport.height)}
                        onChange={(v) => commitDimension("height", v)}
                        accessibilityLabel={t("Default viewport height")}
                        class="w-20 text-sm px-2 py-1.5 border border-border rounded-md"
                      />
                      <Button
                        class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={
                          viewport.height >= viewport.width
                            ? t("Rotate to landscape")
                            : t("Rotate to portrait")
                        }
                        tooltip={t("Rotate")}
                        onPress={() =>
                          setBs({
                            viewport: {
                              kind: "sized",
                              width: viewport.height,
                              height: viewport.width,
                            },
                          })
                        }
                      >
                        <Icon name="rotate-cw" size={14} />
                      </Button>
                    </View>
                  ) : null}
                </View>
              </SettingRow>
              <SettingRow
                label={t("Default browser zoom")}
                description={t("Page zoom applied to new browser tabs.")}
                onReset={
                  bs.defaultZoomFactor !== 1
                    ? () => setBs({ defaultZoomFactor: 1 })
                    : undefined
                }
                resetLabel={t("Reset default browser zoom to default")}
              >
                <MiniSelect
                  value={String(bs.defaultZoomFactor)}
                  options={PREVIEW_ZOOM_LEVELS.map((level) => ({
                    value: String(level),
                    label: zoomLabel(level),
                  }))}
                  accessibilityLabel={t("Default browser zoom")}
                  onChange={(v) => {
                    const n = Number(v);
                    if (Number.isFinite(n)) setBs({ defaultZoomFactor: n });
                  }}
                />
              </SettingRow>
              <SettingRow
                label={t("Default browser appearance")}
                description={t(
                  "The color scheme pages are told to prefer. System follows your OS setting.",
                )}
                onReset={
                  bs.appearance !== "system"
                    ? () => setBs({ appearance: "system" })
                    : undefined
                }
                resetLabel={t("Reset default browser appearance to default")}
              >
                <MiniSelect
                  value={bs.appearance}
                  options={[
                    { value: "system", label: t("System") },
                    { value: "light", label: t("Light") },
                    { value: "dark", label: t("Dark") },
                  ]}
                  accessibilityLabel={t("Default browser appearance")}
                  onChange={(v) =>
                    setBs({
                      appearance: v === "light" || v === "dark" ? v : "system",
                    })
                  }
                />
              </SettingRow>
            </View>
          </AdvancedSettings>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Recordings")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Browser recording frame rate")}
            description={t(
              "Maximum recording rate. 30 fps saves CPU and storage; 60 fps is smoother.",
            )}
            onReset={
              bs.recordingFrameRate !== 30
                ? () => setBs({ recordingFrameRate: 30 })
                : undefined
            }
            resetLabel={t("Reset browser recording frame rate to default")}
          >
            <MiniSelect
              value={String(bs.recordingFrameRate)}
              options={[
                { value: "30", label: "30 fps" },
                { value: "60", label: "60 fps" },
              ]}
              accessibilityLabel={t("Browser recording frame rate")}
              onChange={(v) => setBs({ recordingFrameRate: v === "60" ? 60 : 30 })}
            />
          </SettingRow>
          <SettingRow
            label={t("Show key presses in recordings")}
            description={t(
              "Show pressed keys and shortcuts in new recordings. Password fields are excluded.",
            )}
          >
            <SettingsSwitch
              checked={bs.recordingShowKeyPresses}
              label={t("Show key presses in recordings")}
              onChange={(v) => setBs({ recordingShowKeyPresses: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Show mouse presses in recordings")}
            description={t(
              "Highlight mouse presses and held buttons in new recordings.",
            )}
          >
            <SettingsSwitch
              checked={bs.recordingShowMousePresses}
              label={t("Show mouse presses in recordings")}
              onChange={(v) => setBs({ recordingShowMousePresses: v })}
            />
          </SettingRow>
        </View>
      </View>
      <Text class="text-xs text-muted-foreground">
        {t(
          "Agent access drives the sidecar browser (Rust + system Chrome in dev builds); link target, viewport, appearance, and recording preferences are stored for now. Zoom, homepage, tab restore, and search apply in the browser panel.",
        )}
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
const deleteTaskTarget = signal<string | null>(null);
const armedDeleteTask = signal<string | null>(null);
const localInputValue = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const openNewTask = () => {
  editingTaskId.set(null);
  fTitle.set("");
  fPrompt.set("");
  fKind.set("fixed_time");
  fIntervalMin.set("15");
  fTime.set("09:00");
  fWeekdays.set([1, 2, 3, 4, 5]);
  const nextHour = new Date(Math.ceil(Date.now() / 3600000) * 3600000);
  fOnce.set(localInputValue(nextHour));
  fProject.set(props.projects[0]?.id ?? "");
  fThreadMode.set("new_thread");
  fThreadId.set("");
  fEnvMode.set("worktree");
  fModel.set(null);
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
    fIntervalMin.set(String(task.schedule.everyMs / 60000));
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
  fEnabled.set(task.enabled);
  fError.set("");
  taskFormOpen.set(true);
};
const saveTaskForm = () => {
  const title = fTitle().trim();
  const prompt = fPrompt().trim();
  if (!title || !prompt || !fProject() || !fModel()) {
    fError.set(
      t("Scheduled task is incomplete") + " " + t("Add a title, prompt, project, and model."),
    );
    return;
  }
  let schedule: ScheduledTask["schedule"];
  if (fKind() === "interval") {
    const minutes = Number(fIntervalMin());
    if (!Number.isFinite(minutes) || minutes < 1) {
      fError.set(
        t("Invalid interval") + " " + t("Enter an interval of at least one minute."),
      );
      return;
    }
    schedule = { type: "interval", everyMs: Math.round(minutes * 60000) };
  } else if (fKind() === "fixed_time") {
    const time = fTime().trim();
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(time);
    if (!m || Number(m[1]) > 23) {
      fError.set(t("Invalid run time") + " " + t("Pick a date and time."));
      return;
    }
    schedule = {
      type: "fixed_time",
      timeOfDay: time.length === 4 ? "0" + time : time,
      ...(fWeekdays().length ? { weekdays: [...fWeekdays()].sort((a, b) => a - b) } : {}),
    };
  } else {
    const when = new Date(fOnce().trim());
    if (Number.isNaN(when.getTime())) {
      fError.set(t("Invalid run time") + " " + t("Pick a date and time."));
      return;
    }
    schedule = { type: "once", runAt: when.toISOString() };
  }
  const now = Date.now();
  const existing = editingTaskId()
    ? props.scheduledTasks.find((x) => x.id === editingTaskId())
    : undefined;
  props.onUpsertTask({
    id: editingTaskId() ?? "task-" + String(now),
    title,
    prompt,
    enabled: fEnabled(),
    schedule,
    projectId: fProject(),
    threadId: fThreadMode() === "new_thread" ? null : fThreadId() || null,
    threadMode: fThreadMode(),
    envMode: fEnvMode(),
    model: fModel(),
    permissionMode: existing?.permissionMode ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    nextRunAt: existing?.nextRunAt ?? null,
    lastRunAt: existing?.lastRunAt ?? null,
    lastRunStatus: existing?.lastRunStatus ?? "never",
    lastRunError: existing?.lastRunError ?? null,
    runCount: existing?.runCount ?? 0,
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
const weekdayLabel = (d: number) =>
  new Date(2024, 0, 7 + d).toLocaleDateString(
    props.language === "zh" ? "zh-CN" : undefined,
    { weekday: "short" },
  );
const renderScheduled = () => {
  const tasks = props.scheduledTasks;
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
        {tasks.length === 0 ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-1">
            <Text class="text-sm font-medium text-foreground">
              {t("No scheduled tasks")}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {t("No tasks match this environment and project selection.")}
            </Text>
          </View>
        ) : null}
        {tasks.length ? (
          <View class="border border-border rounded-lg px-4">
            {tasks.map((task, idx) => {
              const boundThread =
                task.threadId && task.threadMode !== "new_thread"
                  ? props.threads.find((x) => x.id === task.threadId)
                  : undefined;
              const statusText = !task.enabled
                ? t("Paused")
                : task.nextRunAt
                  ? t("Next run") + " " + scheduledNextRunLabel(task.nextRunAt)
                  : t("Not scheduled");
              return (
                <View
                  class={
                    "flex-row items-start gap-2 py-3 " +
                    (idx === 0 ? "" : "border-t border-border/60")
                  }
                >
                  <View class="flex-1 gap-0.5 min-w-0">
                    <View class="flex-row flex-wrap items-center gap-2">
                      <Text class="text-sm font-medium text-foreground">{task.title}</Text>
                      {task.lastRunStatus !== "never" ? (
                        <View class="rounded-full border border-border px-1.5 py-0.5">
                          <Text class="text-[10px] text-muted-foreground">
                            {t(RUN_STATUS_LABELS[task.lastRunStatus])}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 2 }}>
                      {task.prompt}
                    </Text>
                    <Text class="text-xs text-muted-foreground">
                      {describeSchedule(task.schedule, props.general.timestampFormat) +
                        " \u00b7 " +
                        statusText}
                    </Text>
                    {task.lastRunError ? (
                      <Text class="text-xs text-red-600">{task.lastRunError}</Text>
                    ) : null}
                    {task.threadId && task.threadMode !== "new_thread" ? (
                      <Button
                        class="self-start rounded px-1 py-0.5 hover:bg-accent"
                        accessibilityLabel={boundThread?.title ?? t("Open thread")}
                        onPress={() => props.onOpenThread(task.threadId!)}
                      >
                        <Text class="text-xs text-primary">
                          {boundThread?.title ?? t("Open thread")}
                        </Text>
                      </Button>
                    ) : null}
                  </View>
                  <SettingsSwitch
                    checked={task.enabled}
                    label={t("Enable %{title}", { title: task.title })}
                    onChange={(v) => props.onSetTaskEnabled(task.id, v)}
                  />
                  <Menu
                    trigger={
                      <Button
                        class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Actions for %{title}", { title: task.title })}
                      >
                        <Icon name="ellipsis" size={15} />
                      </Button>
                    }
                    popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
                  >
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      accessibilityLabel={t("Edit")}
                      onSelect={() => openEditTask(task)}
                    >
                      <Text class="text-sm text-foreground">{t("Edit")}</Text>
                    </MenuItem>
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      accessibilityLabel={t("Run now")}
                      onSelect={() => props.onRunTaskNow(task.id)}
                    >
                      <Text class="text-sm text-foreground">{t("Run now")}</Text>
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-accent focus:bg-accent"
                      accessibilityLabel={t("Delete")}
                      onSelect={() => deleteTaskTarget.set(task.id)}
                    >
                      <Text class="text-sm text-red-600">{t("Delete")}</Text>
                    </MenuItem>
                  </Menu>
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
const mcpServers = signal<Record<string, McpServerConfig>>({});
const mcpServersReady = signal(false);
const toolsSingleEnvId = (): string => {
  const v = props.settingsScopeEnv;
  if (v === "all" || v === LOCAL_ENVIRONMENT_ID) return LOCAL_ENVIRONMENT_ID;
  return props.environments.some((e) => e.id === v) ? v : LOCAL_ENVIRONMENT_ID;
};
const mcpLoadError = signal<string | null>(null);
const disabledAgentMcp = signal<string[]>([]);
const loadToolsServers = async () => {
  const envId = toolsSingleEnvId();
  if (envId !== LOCAL_ENVIRONMENT_ID) {
    mcpServers.set(props.envSettings[envId]?.mcpServers ?? {});
    disabledAgentMcp.set(props.envSettings[envId]?.disabledAgentMcpServers ?? []);
    mcpLoadError.set(null);
    mcpServersReady.set(true);
    return;
  }
  try {
    const [servers, disabled] = await Promise.all([
      loadMcpServers(),
      loadDisabledAgentMcpServers(),
    ]);
    if (toolsSingleEnvId() !== LOCAL_ENVIRONMENT_ID) return;
    mcpServers.set(servers);
    disabledAgentMcp.set(disabled);
    mcpLoadError.set(null);
  } catch (e) {
    if (toolsSingleEnvId() === LOCAL_ENVIRONMENT_ID) mcpLoadError.set(errorText(e));
  }
  mcpServersReady.set(true);
};
effect(() => {
  void loadToolsServers();
});
const saveMcpServersLocal = async (
  next: Record<string, McpServerConfig>,
): Promise<boolean> => {
  mcpServers.set(next);
  const envId = toolsSingleEnvId();
  if (envId === LOCAL_ENVIRONMENT_ID) {
    try {
      await saveMcpServers(next);
      return true;
    } catch {
      return false;
    }
  }
  props.onEnvSettingsChange(envId, { mcpServers: next });
  return true;
};
const saveDisabledAgentMcpLocal = async (next: string[]): Promise<boolean> => {
  disabledAgentMcp.set(next);
  const envId = toolsSingleEnvId();
  if (envId === LOCAL_ENVIRONMENT_ID) {
    try {
      await saveDisabledAgentMcpServers(next);
      return true;
    } catch {
      return false;
    }
  }
  props.onEnvSettingsChange(envId, { disabledAgentMcpServers: next });
  return true;
};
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
const mcpDialog = signal<McpDialogMode | null>(null);
const mcpRemoveTarget = signal<string | null>(null);
const renderTools = () => {
  const configs = mcpServers();
  const gatewayEnabled = props.labsSettings.mcpGatewayEnabled;
  const projectScoped = props.settingsScopeProject !== "";
  const gatewayServers = Object.entries(configs).map(([name, config]) =>
    gatewayLikeOf(name, config, gatewayEnabled),
  );
  const { groups, showGroupHeaders } = groupMcpServers(gatewayServers);
  const offImpact = gatewayOffImpact(gatewayEnabled, gatewayServers);
  const anyNote = gatewayServers.some((s) => mcpServerNote(s, s.config) !== null);
  const agentServers = aggregateAgentMcpServers(mcpEntries(), listMcpSources());
  const agents = [
    ...new Map(agentServers.flatMap((s) => s.sources).map((src) => [src.driver, src])).values(),
  ];
  const shownFilter = agents.some((a) => a.driver === mcpFilter()) ? mcpFilter() : "all";
  const shownAgentServers = sortAgentMcpServers(
    agentServers.filter(
      (s) => shownFilter === "all" || s.sources.some((src) => src.driver === shownFilter),
    ),
    configs,
  );
  const unlistedOff =
    shownFilter === "all"
      ? disabledAgentMcp().filter((n) => !agentServers.some((s) => s.name === n))
      : [];
  const noteBadge = (server: McpGatewayLike) => {
    const note = mcpServerNote(server, server.config);
    if (note === null) return null;
    const { label, detail } = mcpServerNoteCopy(note.kind);
    const toneClass =
      note.tone === "warning"
        ? "bg-warning"
        : note.tone === "error"
          ? "bg-destructive"
          : note.tone === "muted"
            ? "bg-muted-foreground/30"
            : "bg-muted-foreground/45";
    return (
      <View class="flex-row items-center gap-1.5 min-w-0" tooltip={detail}>
        <View class={`size-2 shrink-0 rounded-full ${toneClass}`} />
        <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
          {label}
        </Text>
      </View>
    );
  };
  const serverRow = (server: McpGatewayLike, divided: boolean) => (
    <View
      class={`flex-row items-center gap-4 px-4 py-2 min-h-[42px] hover:bg-muted/25 ${
        divided ? "border-t border-border/50" : ""
      }`}
    >
      <View class="w-[208px] shrink-0 flex-row items-center gap-2">
        <View style={server.unavailable === "turned-off" ? { opacity: 0.55 } : undefined}>
          <Icon
            name={server.config.transport.type === "stdio" ? "terminal" : "globe"}
            size={16}
            color={mutedFg()}
          />
        </View>
        <Text
          class={
            "flex-1 text-sm font-medium " +
            (server.config.enabled ? "text-foreground" : "text-muted-foreground")
          }
          style={{ numberOfLines: 1 }}
        >
          {server.name}
        </Text>
      </View>
      <View class="flex-1 min-w-0">
        <Text
          class="font-mono text-xs text-muted-foreground"
          style={{ numberOfLines: 1 }}
          tooltip={server.summary}
        >
          {server.summary}
        </Text>
      </View>
      {anyNote ? (
        <View class="w-[170px] shrink-0">{noteBadge(server)}</View>
      ) : null}
      <View class="shrink-0">
        <Menu
          trigger={
            <View
              class="size-7 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("More for %{name}", { name: server.name })}
            >
              <Icon name="ellipsis" size={15} />
            </View>
          }
          popupClass="min-w-36 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
            accessibilityLabel={t("Edit")}
            onSelect={() => mcpDialog.set({ kind: "edit", name: server.name, config: server.config })}
          >
            <Text class="text-sm text-foreground">{t("Edit")}</Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-accent focus:bg-accent"
            destructive
            accessibilityLabel={t("Remove")}
            onSelect={() => mcpRemoveTarget.set(server.name)}
          >
            <Text class="text-sm text-red-600">{t("Remove")}</Text>
          </MenuItem>
        </Menu>
      </View>
    </View>
  );
  const groupLabel = (group: McpServerGroup) =>
    group === "signed-in" ? t("Signed in") : group === "needs-sign-in" ? t("Needs sign-in") : t("Other servers");
  return (
    <View class="gap-8">
      <View class="gap-2.5">
        <View class="flex-row items-center gap-3 px-4">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("MCP servers")}</Text>
          <Button
            class="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5 h-8 hover:bg-accent"
            accessibilityLabel={t("Add server")}
            disabled={projectScoped}
            onPress={() => mcpDialog.set({ kind: "add" })}
          >
            <Icon name="plus" size={13} />
            <Text class="text-sm text-foreground">{t("Add server")}</Text>
          </Button>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 overflow-hidden">
          {projectScoped ? (
            <View class="px-4 py-2.5 border-b border-border/50">
              <Text class="text-xs text-muted-foreground">
                {t("MCP servers apply to the whole environment. Select All projects to change them.")}
              </Text>
            </View>
          ) : null}
          {!mcpServersReady() ? (
            <View class="px-4 py-3">
              <Text class="text-sm text-muted-foreground">{t("Checking your MCP servers…")}</Text>
            </View>
          ) : mcpLoadError() ? (
            <View class="px-4 py-3 flex-row items-center gap-4">
              <View class="flex-1 gap-1 min-w-0">
                <Text class="text-sm font-medium text-foreground">
                  {t("Couldn't check your MCP servers")}
                </Text>
                <Text class="text-xs text-muted-foreground">{mcpLoadError()}</Text>
              </View>
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent shrink-0"
                accessibilityLabel={t("Try again")}
                onPress={() => void loadToolsServers()}
              >
                <Text class="text-sm text-foreground">{t("Try again")}</Text>
              </Button>
            </View>
          ) : gatewayServers.length === 0 ? (
            <View class="px-4 py-3">
              <Text class="text-sm font-medium text-foreground">{t("No MCP servers")}</Text>
              <Text class="text-xs text-muted-foreground pt-1">
                {t("Add one here, or from the servers your agents use below.")}
              </Text>
            </View>
          ) : (
            <>
              {offImpact !== null ? (
                <View class="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
                  <Text class="flex-1 min-w-0 text-xs text-muted-foreground">
                    {offImpact === "sign-in-and-use"
                      ? t("The MCP gateway is off. Turn it on in Labs to use sign-ins here.")
                      : offImpact === "sign-in"
                        ? t("The MCP gateway is off, so you can't sign in here.")
                        : t("The MCP gateway is off, so agents don't use these sign-ins.")}
                  </Text>
                  <Button
                    class="h-8 px-2.5 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                    accessibilityLabel={t("Open Labs")}
                    onPress={() => props.onOpenSection("labs")}
                  >
                    <Text class="text-sm text-foreground">{t("Open Labs")}</Text>
                  </Button>
                </View>
              ) : null}
              <View class="flex-row items-center gap-4 px-4 py-2 border-b border-border/50">
                <Text class="w-[208px] shrink-0 text-xs text-muted-foreground/75">{t("Server")}</Text>
                <Text class="flex-1 text-xs text-muted-foreground/75">{t("Address or command")}</Text>
                {anyNote ? <View class="w-[170px] shrink-0" /> : null}
                <View class="w-[100px] shrink-0" />
              </View>
              {groups.flatMap(({ group, servers }, groupIndex) => [
                ...(showGroupHeaders
                  ? [
                      <Text
                        class={`px-4 pt-2.5 pb-1 text-xs font-medium text-muted-foreground ${
                          groupIndex > 0 ? "border-t border-border/50" : ""
                        }`}
                      >
                        {groupLabel(group)}
                      </Text>,
                    ]
                  : []),
                ...servers.map((server, rowIndex) =>
                  serverRow(
                    server,
                    rowIndex > 0 || (!showGroupHeaders && groupIndex > 0),
                  ),
                ),
              ])}
            </>
          )}
        </View>
      </View>
      <View class="gap-2.5">
        <View class="flex-row items-center gap-3 px-4">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Found in your agents")}</Text>
          {agents.length > 1 ? (
            <View style={{ width: 160 }} class="shrink-0">
              <MiniSelect
                value={shownFilter}
                options={[
                  { value: "all", label: t("All agents") },
                  ...agents.map((a) => ({ value: a.driver, label: a.agent })),
                ]}
                accessibilityLabel={t("Show servers from")}
                onChange={(v) => mcpFilter.set(v)}
              />
            </View>
          ) : null}
        </View>
        <Text class="px-4 text-xs text-muted-foreground">
          {t("Servers from your agents' own configs. Adding one copies it to T3 Code without changing their files.")}
        </Text>
        {mcpErrors().length && agentServers.length ? (
          <Text class="px-4 text-xs text-red-600">
            {t("Couldn't read your agents' configs")}: {mcpErrors()[0]}
          </Text>
        ) : null}
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 overflow-hidden">
          {!mcpLoaded() ? (
            <View class="px-4 py-3">
              <Text class="text-sm text-muted-foreground">{t("Reading your agents' configs…")}</Text>
            </View>
          ) : agentServers.length === 0 && mcpErrors().length ? (
            <View class="px-4 py-3 flex-row items-center gap-4">
              <View class="flex-1 gap-1 min-w-0">
                <Text class="text-sm font-medium text-foreground">{t("Couldn't read your agents' configs")}</Text>
                <Text class="text-xs text-muted-foreground">{mcpErrors()[0]}</Text>
              </View>
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border bg-background hover:bg-accent shrink-0"
                accessibilityLabel={t("Try again")}
                onPress={() => {
                  mcpLoaded.set(false);
                  void loadMcp();
                }}
              >
                <Text class="text-sm text-foreground">{t("Try again")}</Text>
              </Button>
            </View>
          ) : shownAgentServers.length === 0 && unlistedOff.length === 0 ? (
            <View class="px-4 py-3">
              <Text class="text-sm font-medium text-foreground">{t("No MCP servers found")}</Text>
              <Text class="text-xs text-muted-foreground pt-1">
                {t("None of Claude, Codex, Grok Build, Kiro, Antigravity, fx or OpenCode names one in its config.")}
              </Text>
            </View>
          ) : (
            <>
              <View class="flex-row items-center gap-4 px-4 py-2 border-b border-border/50">
                <Text class="w-[208px] shrink-0 text-xs text-muted-foreground/75">{t("Server")}</Text>
                <Text class="flex-1 text-xs text-muted-foreground/75">{t("Address or command")}</Text>
                <Text class="w-[184px] shrink-0 text-xs text-muted-foreground/75">{t("From")}</Text>
                <View class="w-[110px] shrink-0" />
              </View>
              {shownAgentServers.map((server, index) => {
                const added = isAgentMcpServerInT3(server, configs);
                const unsupported = server.transport === undefined;
                const off = disabledAgentMcp().includes(server.name);
                const quiet = added || unsupported || off;
                const compactSources = formatAgentSourcesCompact(server.sources);
                const detailSources = formatAgentSourcesDetail(server.sources);
                return (
                  <View
                    class={`flex-row items-center gap-4 px-4 py-2 min-h-[42px] hover:bg-muted/25 ${
                      index > 0 ? "border-t border-border/50" : ""
                    }`}
                  >
                    <View class="w-[208px] shrink-0 flex-row items-center gap-2">
                      <View style={quiet ? { opacity: 0.55 } : undefined}>
                        <Icon
                          name={server.transport?.type === "stdio" ? "terminal" : "globe"}
                          size={16}
                          color={mutedFg()}
                        />
                      </View>
                      <Text
                        class={`flex-1 text-sm font-medium ${
                          quiet ? "text-muted-foreground" : "text-foreground"
                        }`}
                        style={{ numberOfLines: 1 }}
                      >
                        {server.name}
                      </Text>
                    </View>
                    <View class="flex-1 min-w-0">
                      {server.transport ? (
                        <Text
                          class="font-mono text-xs text-muted-foreground"
                          style={{ numberOfLines: 1 }}
                          tooltip={mcpServerTransportSummary(server.transport)}
                        >
                          {mcpServerTransportSummary(server.transport)}
                        </Text>
                      ) : server.unsupported === "sse" ? (
                        <Text class="text-xs text-muted-foreground">{t("SSE transport")}</Text>
                      ) : null}
                    </View>
                    <View class="w-[184px] shrink-0 flex-row items-center gap-1.5 min-w-0" tooltip={detailSources}>
                      <View class="flex-row items-center gap-1 shrink-0" style={quiet ? { opacity: 0.6 } : undefined}>
                        {[...new Map(server.sources.map((s) => [s.driver, s])).values()].map((src) => (
                          <Icon
                            name={brandIconName(src.driver) ?? "bot"}
                            size={14}
                            scheme={resolvedSchemeOf(props.settings.mode)}
                          />
                        ))}
                      </View>
                      <Text class="flex-1 min-w-0 text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                        {compactSources}
                      </Text>
                    </View>
                    <View class="w-[110px] shrink-0 items-end">
                      {off ? (
                        <Button
                          class="h-8 px-2.5 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                          accessibilityLabel={t("Turn %{name} back on for agents in T3 Code", {
                            name: server.name,
                          })}
                          disabled={projectScoped}
                          onPress={() =>
                            void saveDisabledAgentMcpLocal(
                              disabledAgentMcp().filter((n) => n !== server.name),
                            )
                          }
                        >
                          <Text class="text-sm text-foreground">{t("Turn on")}</Text>
                        </Button>
                      ) : added ? (
                        <View class="flex-row items-center gap-1" tooltip={t("Already in T3 Code.")}>
                          <Icon name="check" size={14} color={mutedFg()} />
                          <Text class="text-xs text-muted-foreground">{t("Added")}</Text>
                        </View>
                      ) : unsupported ? (
                        <View class="flex-row items-center gap-1.5" tooltip={t("Uses SSE, which T3 Code doesn't support.")}>
                          <View class="size-2 shrink-0 rounded-full bg-warning" />
                          <Text class="text-xs text-muted-foreground">{t("Unsupported")}</Text>
                        </View>
                      ) : (
                        <Button
                          class="h-8 px-2.5 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                          accessibilityLabel={t("Add %{server} to T3 Code", { server: server.name })}
                          disabled={projectScoped}
                          onPress={() =>
                            mcpDialog.set({
                              kind: "import",
                              server,
                              name: suggestMcpServerName(
                                server.name,
                                new Set(Object.keys(configs)),
                              ),
                            })
                          }
                        >
                          <Text class="text-sm text-foreground">{t("Add")}</Text>
                        </Button>
                      )}
                    </View>
                  </View>
                );
              })}
              {unlistedOff.map((name) => (
                <View
                  class="flex-row items-center gap-4 px-4 py-2 min-h-[42px] hover:bg-muted/25 border-t border-border/50"
                >
                  <View class="w-[208px] shrink-0 flex-row items-center gap-2">
                    <View style={{ opacity: 0.55 }}>
                      <Icon name="globe" size={16} color={mutedFg()} />
                    </View>
                    <Text
                      class="flex-1 text-sm font-medium text-muted-foreground"
                      style={{ numberOfLines: 1 }}
                    >
                      {name}
                    </Text>
                  </View>
                  <View class="flex-1 min-w-0" />
                  <View class="w-[184px] shrink-0" />
                  <View class="w-[110px] shrink-0 items-end">
                    <Button
                      class="h-8 px-2.5 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                      accessibilityLabel={t("Turn %{name} back on for agents in T3 Code", {
                        name,
                      })}
                      disabled={projectScoped}
                      onPress={() =>
                        void saveDisabledAgentMcpLocal(disabledAgentMcp().filter((n) => n !== name))
                      }
                    >
                      <Text class="text-sm text-foreground">{t("Turn on")}</Text>
                    </Button>
                  </View>
                </View>
              ))}
            </>
          )}
        </View>
      </View>
    </View>
  );
};
const deleteArmedId = signal<string | null>(null);
const schemeSketch = (kind: "system" | "light" | "dark", themeId: ThemeId) => {
  const line = "rgba(127, 127, 127, 0.24)";
  const light = themePreviewColors(themeId, "light");
  const dark = themePreviewColors(themeId, "dark");
  const pane = (c: ReturnType<typeof themePreviewColors>) => (
    <View class="flex-1" style={{ position: "relative", backgroundColor: c.canvas }}>
      <View
        class="p-1.5 gap-1.5"
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: 0,
          width: "22%",
          backgroundColor: c.sidebar,
          borderRightWidth: 1,
          borderRightColor: line,
        }}
      >
        <View
          class="rounded-md"
          style={{
            height: 8,
            backgroundColor: c.surface,
            borderWidth: 1,
            borderColor: line,
          }}
        />
        <View class="rounded-md" style={{ height: 7, backgroundColor: c.accentSurface }} />
        <View
          class="rounded-md"
          style={{ height: 7, backgroundColor: c.messageSurface, opacity: 0.7 }}
        />
        <View
          class="rounded-md"
          style={{ height: 7, backgroundColor: c.messageSurface, opacity: 0.5 }}
        />
      </View>
      <View
        class="rounded-md"
        style={{
          position: "absolute",
          right: "28%",
          top: "12%",
          width: "24%",
          height: "9%",
          backgroundColor: c.messageSurface,
        }}
      />
      <View
        class="rounded-sm"
        style={{
          position: "absolute",
          left: "27%",
          top: "30%",
          width: "34%",
          height: 5,
          backgroundColor: line,
        }}
      />
      <View
        class="rounded-sm"
        style={{
          position: "absolute",
          left: "27%",
          top: "40%",
          width: "26%",
          height: 5,
          backgroundColor: line,
        }}
      />
      <View
        class="flex-row items-center justify-between rounded-md px-1.5"
        style={{
          position: "absolute",
          bottom: "9%",
          left: "26%",
          right: "6%",
          height: 16,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: line,
        }}
      >
        <View
          class="rounded-full"
          style={{ width: "34%", height: 4, backgroundColor: line, opacity: 0.8 }}
        />
        <View
          class="rounded-full"
          style={{ width: 9, height: 9, backgroundColor: c.messageAction }}
        />
      </View>
      <View
        class="rounded-md px-1.5 py-1.5 justify-between"
        style={{
          position: "absolute",
          right: "5%",
          top: "9%",
          width: "20%",
          height: "46%",
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: line,
        }}
      >
        {(["#34d399", c.messageAction, "#fbbf24"] as const).map((dotColor) => (
          <View class="flex-row items-center gap-1">
            <View
              class="rounded-full"
              style={{ width: 4, height: 4, backgroundColor: dotColor, opacity: 0.7 }}
            />
            <View class="flex-1 rounded-sm" style={{ height: 4, backgroundColor: line }} />
          </View>
        ))}
      </View>
    </View>
  );
  if (kind === "system") {
    return (
      <View class="flex-row" style={{ height: 112 }}>
        <View
          class="flex-1 overflow-hidden"
          style={{ borderRightWidth: 1, borderRightColor: line }}
        >
          <View style={{ width: "200%", height: "100%" }}>{pane(light)}</View>
        </View>
        <View class="flex-1 overflow-hidden">
          <View style={{ width: "200%", height: "100%", marginLeft: "-100%" }}>{pane(dark)}</View>
        </View>
      </View>
    );
  }
  return <View style={{ height: 112 }}>{pane(kind === "dark" ? dark : light)}</View>;
};
const secretProviderUsesFor = (entry: SecretProviderEntry): string[] => {
  const classified = classifySecretProvider(entry);
  if (classified.kind !== "one_password") return [];
  const uses: string[] = [];
  const refPrefix = "op://" + entry.id + "/";
  const isRef = (v: unknown): v is string =>
    typeof v === "string" && v.trim().startsWith(refPrefix);
  const scan = (owner: string, value: unknown) => {
    if (isRef(value)) {
      uses.push(owner);
    } else if (Array.isArray(value)) {
      for (const item of value) scan(owner, item);
    } else if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        scan(owner + " · " + key, v);
      }
    }
  };
  for (const inst of props.providers) {
    for (const variable of inst.env ?? []) {
      if (isRef(variable.value ?? "")) {
        uses.push(inst.displayName + " · " + variable.name);
      }
    }
    if (inst.config) scan(inst.displayName, inst.config);
  }
  for (const host of props.deviceHosts.eas) {
    if (isRef(host.accessToken)) uses.push(host.label + " · " + t("Expo access token"));
  }
  for (const host of props.deviceHosts.simlock) {
    if (isRef(host.agentToken)) uses.push(host.label + " · " + t("Agent token"));
  }
  return uses;
};
const saveSecretPanel = () => {
  const name = secretNameDraft().trim();
  const account = secretAccountDraft().trim();
  let bad = false;
  if (!name || name.length > 64) {
    secretNameError.set(t("Enter a name."));
    bad = true;
  }
  if (!account || account.length > 253 || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(account)) {
    secretAccountError.set(t("Enter the 1Password account."));
    bad = true;
  }
  if (bad) return;
  const existingIds = new Set(props.secretProviders.map((e) => e.id));
  let id = secretEditId();
  if (!id) {
    id = secretProviderIdFromName(name) ?? fallbackSecretProviderId(existingIds);
    if (existingIds.has(id)) {
      secretNameError.set(t("A secret provider with this name exists."));
      return;
    }
  }
  props.onUpsertSecretProvider({ id, kind: "one_password", label: name, config: { account } });
  secretPanelOpen.set(false);
};
const renderSecrets = () => {
  const openSecretPanel = (entry: SecretProviderEntry | null) => {
    secretPanelOpen.set(true);
    secretEditId.set(entry?.id ?? null);
    secretNameDraft.set(entry?.label ?? "");
    const classified = entry ? classifySecretProvider(entry) : null;
    secretAccountDraft.set(classified?.kind === "one_password" ? classified.account : "");
    secretNameError.set("");
    secretAccountError.set("");
  };
  return (
    <View class="gap-6">
      <View class="gap-3">
        {props.settingsScopeProject ? (
          <Text class="text-xs text-muted-foreground">
            {t("Environment-wide setting. Select an environment to change it.")}
          </Text>
        ) : null}
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Secret providers")}</Text>
          {props.settingsScopeProject ? null : (
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Add provider")}
            onPress={() => openSecretPanel(null)}
          >
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add provider")}</Text>
          </Button>
          )}
        </View>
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
                      ? "1Password · " +
                        (revealedSecretId() === entry.id
                          ? classified.account
                          : redactedPlaceholder(classified.account))
                      : t("Unsupported provider (%{kind})", { kind: entry.kind })
                  }
                >
                  <View class="flex-row items-center gap-1.5">
                    {classified.kind === "one_password" ? (
                      <Button
                        class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Toggle account visibility")}
                        tooltip={
                          revealedSecretId() === entry.id
                            ? t("Click to hide account")
                            : t("Click to reveal account")
                        }
                        onPress={() => revealedSecretId.set(revealedSecretId() === entry.id ? null : entry.id)}
                      >
                        <Text class="text-xs text-foreground">{revealedSecretId() === entry.id ? t("Hide") : t("Reveal")}</Text>
                      </Button>
                    ) : null}
                    {!props.settingsScopeProject && classified.kind === "one_password" ? (
                      <Button
                        class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                        accessibilityLabel={t("Edit")}
                        onPress={() => openSecretPanel(entry)}
                      >
                        <Text class="text-xs text-foreground">{t("Edit")}</Text>
                      </Button>
                    ) : null}
                    {!props.settingsScopeProject ? (
                    <Button
                      class="h-7 px-2 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Remove")}
                      onPress={() => {
                        const usesNow = secretProviderUsesFor(entry);
                        void AlertDialog.show({
                          title: t("Remove %{label}?", { label: entry.label }),
                          description:
                            usesNow.length > 0
                              ? t(
                                  "These read from %{label} and will be unset. The secrets themselves are untouched.",
                                  { label: entry.label },
                                ) +
                                "\n" +
                                usesNow.join("\n")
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
                    ) : null}
                  </View>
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
  devTestProbe.set({ testing: false, ok: null, detail: "" });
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
const testDeviceDraft = () => {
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
  deviceError.set("");
  devTestProbe.set({ testing: true, ok: null, detail: "" });
  void props
    .onProbeSshHost({
      kind: "ssh",
      id: deviceEdit()?.id ?? "device-draft",
      label: devLabel().trim() || "device",
      target,
      ...(devIdentityFile().trim() ? { identityFile: devIdentityFile().trim() } : {}),
      ...(portNum !== undefined ? { port: portNum } : {}),
    })
    .then((r) => devTestProbe.set({ testing: false, ok: r.ok, detail: r.detail }));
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
const openEnvEditor = (env: EnvironmentRecord | null) => {
  envEdit.set({ id: env?.id ?? null });
  envError.set("");
  envDraftProbe.set({ testing: false, ok: null, detail: "" });
  envLabel.set(env?.label ?? "");
  envTarget.set(env?.target ?? "");
  envIdentityFile.set(env?.identityFile ?? "");
  envPort.set(env?.port ? String(env.port) : "");
};
const envEditorTarget = (): { target: string; identityFile?: string; port?: number } | null => {
  const target = envTarget().trim();
  if (!target || /^[-\s]/.test(target) || /\s/.test(target)) return null;
  const portNum = envPort().trim() ? Number(envPort()) : undefined;
  if (portNum !== undefined && (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535)) return null;
  return {
    target,
    ...(envIdentityFile().trim() ? { identityFile: envIdentityFile().trim() } : {}),
    ...(portNum !== undefined ? { port: portNum } : {}),
  };
};
const testEnvDraft = () => {
  const target = envEditorTarget();
  if (!target) {
    envError.set(t("Enter a target like user@host."));
    return;
  }
  envError.set("");
  envDraftProbe.set({ testing: true, ok: null, detail: "" });
  void props
    .onProbeSshHost({ kind: "ssh", id: "env-draft", label: envLabel().trim() || "env", ...target })
    .then((r) => envDraftProbe.set({ testing: false, ok: r.ok, detail: r.detail }));
};
const testEnvironment = (env: EnvironmentRecord) => {
  envProbeById.set({ ...envProbeById(), [env.id]: { testing: true, ok: null, detail: "" } });
  void props.onProbeSshHost(env).then((r) =>
    envProbeById.set({ ...envProbeById(), [env.id]: { testing: false, ok: r.ok, detail: r.detail } }),
  );
};
  const peerHealthOf = (link: PeerLinkRecord): PeerLinkHealth => {
    const target =
      link.environmentId === LOCAL_ENVIRONMENT_ID
        ? undefined
        : props.environments.find((e) => e.id === link.environmentId);
    const probe = target ? envProbeById()[target.id] : undefined;
    const reachable = target
      ? probe
        ? probe.ok === true
        : target.enabled
      : link.lastReachedAt !== null && link.lastError === null;
    return peerLinkHealth(link, Date.now(), reachable);
  };
  const peerStatusTextOf = (h: PeerLinkHealth): string =>
    h.kind === "expired"
      ? t("Expired. Link it again with a new pairing code.")
      : h.kind === "unreachable"
        ? (h.detail ?? t("Not answering right now."))
        : h.kind === "failing"
          ? h.detail
          : h.expiresInDays !== null
            ? h.expiresInDays === 1
              ? t("Expires in %{days} day. Link it again to renew.", { days: "1" })
              : t("Expires in %{days} days. Link it again to renew.", {
                  days: String(h.expiresInDays),
                })
            : t("Reachable");
  const linksOutText = (sourceId: string): string => {
    const n = props.peerLinks[sourceId]?.length ?? 0;
    return n === 0
      ? t("No links out")
      : n === 1
        ? t("%{n} link out", { n: "1" })
        : t("%{n} links out", { n: String(n) });
  };
  const envLabelOf = (envId: string): string =>
    envId === LOCAL_ENVIRONMENT_ID
      ? t("This machine")
      : (props.environments.find((e) => e.id === envId)?.label ?? envId);
  const isSshTargetLike = (s: string): boolean =>
    s.length > 0 && !/\s/.test(s) && !s.includes("://") && !s.startsWith("-");
  const probeLinkTarget = async (
    targetId: string,
    label: string,
    address: string,
  ): Promise<{ lastReachedAt: number | null; lastError: string | null }> => {
    const rec =
      targetId === LOCAL_ENVIRONMENT_ID
        ? undefined
        : props.environments.find((e) => e.id === targetId);
    if (targetId === LOCAL_ENVIRONMENT_ID) return { lastReachedAt: Date.now(), lastError: null };
    const host =
      rec ??
      (isSshTargetLike(address)
        ? { kind: "ssh" as const, id: targetId, label, target: address }
        : undefined);
    if (!host) return { lastReachedAt: null, lastError: null };
    try {
      const r = await props.onProbeSshHost(host);
      return r.ok
        ? { lastReachedAt: Date.now(), lastError: null }
        : { lastReachedAt: null, lastError: r.detail };
    } catch (e) {
      return { lastReachedAt: null, lastError: errorText(e) };
    }
  };
  const openLinkDialog = (sourceId: string, presetTargetId?: string) => {
    linkDialog.set({ sourceId });
    const others = [
      ...(sourceId !== LOCAL_ENVIRONMENT_ID ? [LOCAL_ENVIRONMENT_ID] : []),
      ...props.environments.filter((e) => e.id !== sourceId).map((e) => e.id),
    ];
    linkChoice.set(presetTargetId ?? others[0] ?? "__another__");
    linkAddress.set("");
    linkLabelDraft.set("");
    linkAccessState.set("approval-required");
    linkAlsoBack.set(false);
    linkBusy.set(false);
    linkError.set("");
  };
  const linkRoutesFor = (sourceId: string) =>
    linkThroughRoutes(
      sourceId,
      [LOCAL_ENVIRONMENT_ID, ...props.environments.map((e) => e.id)].map((id) => ({
        environmentId: id,
        links: props.peerLinks[id] ?? [],
      })),
      Date.now(),
    );
  const selectedRoute = () => {
    const dlg = linkDialog();
    const choice = linkChoice();
    if (!dlg || !choice.startsWith("route:")) return null;
    return linkRoutesFor(dlg.sourceId).get(choice.slice("route:".length)) ?? null;
  };
  const linkBackForChoice = (): LinkBackOffer => {
    const dlg = linkDialog();
    const choice = linkChoice();
    if (!dlg || !choice || choice === "__another__" || choice.startsWith("route:")) {
      return { kind: "hidden" };
    }
    const targetEnv =
      choice === LOCAL_ENVIRONMENT_ID
        ? undefined
        : props.environments.find((e) => e.id === choice);
    if (choice !== LOCAL_ENVIRONMENT_ID && !targetEnv) return { kind: "hidden" };
    const sourceEnv =
      dlg.sourceId === LOCAL_ENVIRONMENT_ID
        ? undefined
        : props.environments.find((e) => e.id === dlg.sourceId);
    return linkBackOffer({
      target: {
        connected: true,
        offersLinks: choice === LOCAL_ENVIRONMENT_ID ? true : !!targetEnv?.enabled,
        writable: true,
        links: props.peerLinks[choice] ?? [],
      },
      source: {
        environmentId: dlg.sourceId,
        connected: true,
        writable: true,
        urls: [sourceEnv ? formatSshTarget(sourceEnv) : "loopback"],
      },
      now: Date.now(),
    });
  };
  const linkBackBlockText = (offer: LinkBackOffer): string => {
    if (offer.kind !== "blocked") return "";
    const target = envLabelOf(linkChoice());
    const source = envLabelOf(linkDialog()?.sourceId ?? "");
    switch (offer.reason) {
      case "target_links_off":
        return t("%{target} cannot link back: Linked environments is off there.", { target });
      case "target_no_access":
        return t("%{target} cannot link back: your session there cannot create links.", { target });
      case "source_no_access":
        return t(
          "%{target} cannot link back: your session on %{source} cannot create pairing codes.",
          { target, source },
        );
      case "source_no_address":
        return t(
          "%{target} cannot link back: this app has no address for %{source} it can reach.",
          { target, source },
        );
    }
  };
  const submitLinkDialog = async () => {
    const dlg = linkDialog();
    if (!dlg || linkBusy()) return;
    const sourceId = dlg.sourceId;
    const choice = linkChoice();
    let targetId: string;
    let label: string;
    let urls: string[];
    const route = selectedRoute();
    if (route) {
      targetId = route.environmentId;
      label = route.label;
      urls = [...route.urls];
    } else if (choice === "__another__") {
      const addr = linkAddress().trim();
      if (!addr) {
        linkError.set(t("Enter an address."));
        return;
      }
      label = linkLabelDraft().trim() || addr;
      targetId =
        "manual:" +
        deviceHostIdFromLabel(
          label,
          new Set([
            LOCAL_ENVIRONMENT_ID,
            ...props.environments.map((e) => e.id),
            ...Object.values(props.peerLinks)
              .flat()
              .map((l) => l.environmentId),
          ]),
        );
      urls = [addr];
    } else {
      const target =
        choice === LOCAL_ENVIRONMENT_ID
          ? undefined
          : props.environments.find((e) => e.id === choice);
      targetId = choice;
      label = target ? target.label : t("This machine");
      urls = [target ? formatSshTarget(target) : "loopback"];
    }
    linkBusy.set(true);
    linkError.set("");
    const probed = await probeLinkTarget(targetId, label, urls[0] ?? "");
    const now = Date.now();
    const access = linkAccessState();
    props.onLinkEnvironment(sourceId, {
      environmentId: targetId,
      label,
      urls,
      access,
      linkedAt: now,
      expiresAt: now + PEER_LINK_EXPIRY_MS,
      lastReachedAt: probed.lastReachedAt,
      lastError: probed.lastError,
    });
    if (linkAlsoBack()) {
      const sourceEnv =
        sourceId === LOCAL_ENVIRONMENT_ID
          ? undefined
          : props.environments.find((e) => e.id === sourceId);
      props.onLinkEnvironment(targetId, {
        environmentId: sourceId,
        label: envLabelOf(sourceId),
        urls: [sourceEnv ? formatSshTarget(sourceEnv) : "loopback"],
        access,
        linkedAt: now,
        expiresAt: now + PEER_LINK_EXPIRY_MS,
        lastReachedAt: probed.lastReachedAt,
        lastError: probed.lastError,
      });
    }
    linkBusy.set(false);
    linkDialog.set(null);
  };
  const openLinkSeveral = (sourceId: string) => {
    linkSeveralSource.set(sourceId);
    severalSelected.set({});
    severalAccess.set("approval-required");
    severalBusy.set(false);
  };
  const submitLinkSeveral = async () => {
    const sourceId = linkSeveralSource();
    if (!sourceId || severalBusy()) return;
    const chosen = props.environments.filter(
      (e) => e.id !== sourceId && severalSelected()[e.id] === true,
    );
    if (!chosen.length) return;
    severalBusy.set(true);
    const access = severalAccess();
    const linkedIds = new Set(
      (props.peerLinks[sourceId] ?? []).map((l) => l.environmentId),
    );
    for (const target of chosen) {
      if (linkedIds.has(target.id)) continue;
      const probed = await probeLinkTarget(target.id, target.label, formatSshTarget(target));
      const now = Date.now();
      props.onLinkEnvironment(sourceId, {
        environmentId: target.id,
        label: target.label,
        urls: [formatSshTarget(target)],
        access,
        linkedAt: now,
        expiresAt: now + PEER_LINK_EXPIRY_MS,
        lastReachedAt: probed.lastReachedAt,
        lastError: probed.lastError,
      });
    }
    severalBusy.set(false);
    linkSeveralSource.set(null);
  };
const saveEnvEditor = () => {
  const edit = envEdit();
  if (!edit) return;
  const label = envLabel().trim();
  if (!label) {
    envError.set(t("Enter a name."));
    return;
  }
  const target = envTarget().trim();
  if (!target || /^[-\s]/.test(target) || /\s/.test(target)) {
    envError.set(t("Enter a target like user@host."));
    return;
  }
  const portNum = envPort().trim() ? Number(envPort()) : undefined;
  if (portNum !== undefined && (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535)) {
    envError.set(t("Enter a port between 1 and 65535."));
    return;
  }
  const existing = edit.id ? props.environments.find((e) => e.id === edit.id) : undefined;
  const identityFile = envIdentityFile().trim();
  const rec: EnvironmentRecord = existing
    ? {
        ...existing,
        label,
        target,
        ...(identityFile ? { identityFile } : {}),
        ...(portNum !== undefined ? { port: portNum } : {}),
      }
    : {
        id: deviceHostIdFromLabel(label, new Set(props.environments.map((e) => e.id))),
        label,
        kind: "ssh",
        target,
        ...(identityFile ? { identityFile } : {}),
        ...(portNum !== undefined ? { port: portNum } : {}),
        enabled: true,
        pinned: false,
        tunnelPort: allocateTunnelPort(props.environments),
        remoteServePort: DEFAULT_REMOTE_SERVE_PORT,
        createdAt: Date.now(),
      };
  if (existing && !identityFile) delete rec.identityFile;
  if (existing && portNum === undefined) delete rec.port;
  props.onUpsertEnvironment(rec);
  envEdit.set(null);
};
  const openAddProjectDialog = () => {
    projAddOpen.set(true);
    projPathDraft.set("");
    projNameDraft.set("");
    projEnvDraft.set(LOCAL_ENVIRONMENT_ID);
    projAddError.set("");
    projRemoteList.set({ loading: false, error: "", dir: "", entries: [] });
  };
  const selectedAddEnv = (): EnvironmentRecord | undefined =>
    projEnvDraft() === LOCAL_ENVIRONMENT_ID
      ? undefined
      : props.environments.find((e) => e.id === projEnvDraft());
  const parentRemotePath = (p: string): string => {
    const trimmed = p.trim().replace(/\/+$/, "");
    if (!trimmed || trimmed === "~") return "~";
    const idx = trimmed.lastIndexOf("/");
    if (idx < 0) return "~";
    return idx === 0 ? "/" : trimmed.slice(0, idx);
  };
  const browseRemoteParent = () => {
    const env = selectedAddEnv();
    if (!env) return;
    const dir = parentRemotePath(projPathDraft());
    projRemoteList.set({ loading: true, error: "", dir, entries: [] });
    void listRemoteDirectory(env, dir)
      .then((entries) => projRemoteList.set({ loading: false, error: "", dir, entries }))
      .catch((e) =>
        projRemoteList.set({
          loading: false,
          error: e instanceof Error ? e.message : String(e),
          dir,
          entries: [],
        }),
      );
  };
  const saveAddProject = () => {
    const path = projPathDraft().trim();
    if (!path) {
      projAddError.set(t("Enter a path."));
      return;
    }
    const name =
      projNameDraft().trim() || path.replace(/\/+$/, "").split("/").pop() || path;
    const taken = new Set(props.projects.map((p) => p.id));
    props.onAddUserProject({
      id: deviceHostIdFromLabel(name, taken),
      name,
      path,
      ...(projEnvDraft() !== LOCAL_ENVIRONMENT_ID ? { envId: projEnvDraft() } : {}),
    });
    projAddOpen.set(false);
  };
const renderDevices = () => {
  const hosts = allDeviceHosts();
  const sim = localSimProbe();
  const refreshSimulators = () => {
    localSimLoaded.set(true);
    void props.onProbeLocalSimulators().then((r) => localSimProbe.set(r)).catch(() => {});
  };
  const gen = props.general;
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Devices")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Use devices")}
            description={t("Open simulators and emulators in the Device panel.")}
          >
            <SettingsSwitch
              checked={gen.enableDeviceSupport}
              label={t("Device hub")}
              onChange={(v) =>
                props.onGeneralChange(
                  v
                    ? { enableDeviceSupport: true }
                    : { enableDeviceSupport: false, enableAgentDeviceAccess: false },
                )
              }
            />
          </SettingRow>
          <SettingRow
            label={t("Agents can use devices")}
            description={t("New agent sessions can open and drive these devices.")}
          >
            <SettingsSwitch
              checked={gen.enableAgentDeviceAccess}
              disabled={!gen.enableDeviceSupport}
              label={t("Agent device access")}
              onChange={(v) => props.onGeneralChange({ enableAgentDeviceAccess: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Device sources")}</Text>
          <Menu
            trigger={
              <View
                class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Add source")}
              >
                <Icon name="plus" size={14} />
                <Text class="text-sm text-foreground">{t("Add source")}</Text>
                <Icon name="chevron-down" size={13} />
              </View>
            }
            popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-lg"
          >
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("Machine over SSH")}
              onSelect={() => openDeviceEditor(null, "ssh")}
            >
              <Text class="text-sm text-foreground">{t("Machine over SSH")}</Text>
            </MenuItem>
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("Expo Simulators")}
              onSelect={() => openDeviceEditor(null, "eas")}
            >
              <Text class="text-sm text-foreground">{t("Expo Simulators")}</Text>
            </MenuItem>
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
              accessibilityLabel={t("Simlock pool (alpha)")}
              onSelect={() => openDeviceEditor(null, "simlock")}
            >
              <Text class="text-sm text-foreground">{t("Simlock pool (alpha)")}</Text>
            </MenuItem>
          </Menu>
        </View>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Local simulators")}
            description={t(
              "Simulators and emulators installed on this environment's machine.",
            )}
          >
            <View class="gap-1 items-end">
              <Text class="text-xs text-muted-foreground">
                {"iOS · " +
                  (sim
                    ? sim.ios.available
                      ? t("Available")
                      : sim.ios.detail || t("Not available")
                    : t("Checking…"))}
              </Text>
              <Text class="text-xs text-muted-foreground">
                {"Android · " +
                  (sim
                    ? sim.android.available
                      ? t("Available")
                      : sim.android.detail || t("Not available")
                    : t("Checking…"))}
              </Text>
              <Button
                class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Refresh")}
                onPress={() => refreshSimulators()}
              >
                <Text class="text-xs text-foreground">{t("Refresh")}</Text>
              </Button>
            </View>
          </SettingRow>
          {hosts.map((host, idx) => {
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
                      class="h-7 px-2 items-center justify-center rounded-md border border-border hover:bg-accent"
                      accessibilityLabel={t("Edit")}
                      onPress={() => openDeviceEditor(host, host.kind)}
                    >
                      <Text class="text-xs text-foreground">{t("Edit")}</Text>
                    </Button>
                    <Button
                      class="h-7 px-2 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Remove")}
                      onPress={() => props.onDeleteDeviceHost(host.kind, host.id)}
                    >
                      <Text class="text-xs text-red-600">{t("Remove")}</Text>
                    </Button>
                  </View>
                </View>
              </SettingRow>
            );
          })}
        </View>
      </View>
    </View>
  );
};

const renderConnections = () => {
  const envs = props.environments;
  const statusText = (e: EnvironmentRecord) => {
    if (!e.enabled) return t("Off");
    const p = envProbeById()[e.id];
    if (p?.testing) return t("Testing connection");
    if (p && p.ok !== null)
      return p.ok ? t("Connected") : t("Connection failed: %{error}", { error: p.detail });
    return t("Not connected");
  };
  const envRow = (env: EnvironmentRecord, first: boolean) => (
    <View class={`flex-row items-center gap-3 py-2.5 ${first ? "" : "border-t border-border/50"}`}>
      <Icon name="server" size={16} color={mutedFg()} />
      <View class="flex-1 min-w-0">
        <Text
          class="text-sm font-medium text-foreground"
          style={{ numberOfLines: 1 }}
        >
          {env.label}
        </Text>
        <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
          {"SSH " + formatSshTarget(env) + " \u00b7 " + statusText(env)}
        </Text>
      </View>
      <Button
        class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
        accessibilityLabel={
          env.pinned
            ? t("Unpin %{label}", { label: env.label })
            : t("Pin %{label}", { label: env.label })
        }
        onPress={() => props.onUpsertEnvironment({ ...env, pinned: !env.pinned })}
      >
        <Icon
          name={env.pinned ? "pin" : "pin"}
          size={14}
          color={env.pinned ? token("foreground") : mutedFg()}
        />
      </Button>
      <SettingsSwitch
        checked={env.enabled}
        label={
          env.enabled
            ? t("Switch off %{label}", { label: env.label })
            : t("Switch on %{label}", { label: env.label })
        }
        onChange={(v) => props.onUpsertEnvironment({ ...env, enabled: v })}
      />
      <View class="shrink-0">
        <Menu
          trigger={
            <View
              class="size-7 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("More actions for %{label}", { label: env.label })}
            >
              <Icon name="ellipsis" size={15} />
            </View>
          }
          popupClass="min-w-36 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
            accessibilityLabel={t("Test connection")}
            onSelect={() => testEnvironment(env)}
          >
            <Icon name="rotate-cw" size={14} />
            <Text class="text-sm text-foreground">{t("Test connection")}</Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
            accessibilityLabel={
              env.pinned
                ? t("Unpin %{label}", { label: env.label })
                : t("Pin %{label}", { label: env.label })
            }
            onSelect={() => props.onUpsertEnvironment({ ...env, pinned: !env.pinned })}
          >
            <Icon name={env.pinned ? "pin-off" : "pin"} size={14} />
            <Text class="text-sm text-foreground">
              {env.pinned ? t("Unpin") : t("Pin")}
            </Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
            accessibilityLabel={t("Edit")}
            onSelect={() => openEnvEditor(env)}
          >
            <Icon name="square-pen" size={14} />
            <Text class="text-sm text-foreground">{t("Edit")}</Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
            accessibilityLabel={t("Remove")}
            onSelect={() => props.onDeleteEnvironment(env.id)}
          >
            <Icon name="trash-2" size={14} />
            <Text class="text-sm text-foreground">{t("Remove")}</Text>
          </MenuItem>
        </Menu>
      </View>
    </View>
  );
  const pinnedEnvs = envs.filter((e) => e.pinned);
  const otherEnvs = envs.filter((e) => !e.pinned);
  const lbSummary = (): string | null => {
    const parts = [LOCAL_ENVIRONMENT_ID, ...envs.map((e) => e.id)].flatMap((id) => {
      const pref = loadPreferenceForWeight(props.general.loadBalancingWeights[id]);
      return pref === 50
        ? []
        : [
            pref === 100
              ? t("%{environment} prefer", { environment: envLabelOf(id) })
              : pref === 25
                ? t("%{environment} less often", { environment: envLabelOf(id) })
                : t("%{environment} manual only", { environment: envLabelOf(id) }),
          ];
    });
    return parts.length ? parts.join(" · ") : null;
  };
  const prSummary = (): string | null => {
    const entries = [LOCAL_ENVIRONMENT_ID, ...envs.map((e) => e.id)].map((id) => ({
      label: envLabelOf(id),
      permission: props.general.pullRequestRouting[id] ?? ("off" as const),
    }));
    const groups = (["read-write", "read"] as const).flatMap((p) => {
      const labels = entries.filter((e) => e.permission === p).map((e) => e.label);
      return labels.length === 0
        ? []
        : [
            p === "read-write"
              ? t("%{machines} read and act", { machines: labels.join(", ") })
              : t("%{machines} read PRs", { machines: labels.join(", ") }),
          ];
    });
    return groups.length ? groups.join(" · ") : null;
  };
  const view = envView();
  const renderLinkedSections = () => {
    if (view !== "list") return null;
    return (
        [LOCAL_ENVIRONMENT_ID, ...envs.map((e) => e.id)].map((sourceId) => {
            const links = props.peerLinks[sourceId] ?? [];
            const hostsTotal = 1 + envs.length;
            return (
              <View class="gap-2.5">
                <View class="px-4 flex-row items-center gap-2">
                  <Text class="flex-1 text-base font-semibold text-foreground">
                    {hostsTotal > 1
                      ? t("Linked environments") + " \u00b7 " + envLabelOf(sourceId)
                      : t("Linked environments")}
                  </Text>
                  {envs.length >= 2 ? (
                    <Button
                      class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                      accessibilityLabel={t("Link several…")}
                      onPress={() => openLinkSeveral(sourceId)}
                    >
                      <Text class="text-sm text-foreground">{t("Link several…")}</Text>
                    </Button>
                  ) : null}
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md bg-primary"
                    accessibilityLabel={t("Link")}
                    onPress={() => openLinkDialog(sourceId)}
                  >
                    <Icon name="plus" size={14} color={token("primary-foreground")} />
                    <Text class="text-sm text-primary-foreground">{t("Link")}</Text>
                  </Button>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  {links.length === 0 ? (
                    <SettingRow
                      first
                      label={t("No linked environments")}
                      description={t(
                        "Link another machine running T3 Code, such as a VPS, so agents here can launch and drive threads there.",
                      )}
                    />
                  ) : (
                    links.map((link, idx) => {
                      const health = peerHealthOf(link);
                      const dotColor =
                        health.kind === "reachable"
                          ? health.expiresInDays === null
                            ? token("success-foreground")
                            : token("warning")
                          : health.kind === "expired" || health.kind === "failing"
                            ? token("destructive")
                            : token("muted-foreground");
                      return (
                        <View
                          class={`flex-row items-start gap-3 py-2.5 ${idx === 0 ? "" : "border-t border-border/50"}`}
                        >
                          <View class="flex-1 min-w-0">
                            <View class="flex-row items-center gap-1.5">
                              <View
                                class="size-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor: dotColor,
                                  opacity: health.kind === "unreachable" ? 0.35 : 1,
                                }}
                              />
                              <Text class="text-sm font-medium text-foreground">{link.label}</Text>
                            </View>
                            <Text class="text-xs text-muted-foreground">
                              {t(PEER_ACCESS_META[link.access].label) + " \u00b7 " + peerStatusTextOf(health)}
                            </Text>
                            <Text class="text-xs text-muted-foreground/80" style={{ numberOfLines: 1 }}>
                              {link.urls.join(", ")}
                            </Text>
                          </View>
                          <Button
                            class="h-7 px-2.5 shrink-0 items-center justify-center rounded-md border border-red-300 hover:bg-accent"
                            accessibilityLabel={t("Forget")}
                            onPress={() => forgetTarget.set({ sourceId, link })}
                          >
                            <Text class="text-sm text-red-600">{t("Forget")}</Text>
                          </Button>
                        </View>
                      );
                    })
                  )}
                </View>
              </View>
            );
          })
    );
  };
  const renderLoadBalancingSection = () => {
    if (1 + envs.length < 2) return null;
    return (
        <FoldedSettingsSection
          title={t("Load balancing")}
          summary={props.general.loadBalancingEnabled ? lbSummary() : t("Off")}
          control={
            <Switch
              trackClass={SWITCH_TRACK}
              thumbClass={SWITCH_THUMB}
              checked={props.general.loadBalancingEnabled}
              accessibilityLabel={t("Automatically balance load")}
              onChange={(e) => props.onGeneralChange({ loadBalancingEnabled: e.checked })}
            />
          }
        >
          <>
            <Text class="py-2.5 text-xs text-muted-foreground">
              {t(
                "New threads in shared projects start on the machine with the most free CPU and memory, weighted by each machine's preference.",
              )}
            </Text>
            {[{ id: LOCAL_ENVIRONMENT_ID, label: envLabelOf(LOCAL_ENVIRONMENT_ID), sub: t("This machine") }, ...envs.map((e) => ({ id: e.id, label: e.label, sub: "SSH " + formatSshTarget(e) }))].map((h, idx) => (
              <View
                class={`flex-row items-center gap-3 py-2.5 ${idx === 0 ? "" : "border-t border-border/50"}`}
                style={{ opacity: props.general.loadBalancingEnabled ? 1 : 0.5 }}
              >
                <Icon name={h.id === LOCAL_ENVIRONMENT_ID ? "laptop" : "server"} size={16} color={mutedFg()} />
                <View class="flex-1 min-w-0">
                  <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
                    {h.label}
                  </Text>
                  <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                    {h.sub}
                  </Text>
                </View>
                <View style={{ width: 128 }}>
                  <MiniSelect
                    value={String(loadPreferenceForWeight(props.general.loadBalancingWeights[h.id]))}
                    options={[
                      { value: "100", label: t("Prefer") },
                      { value: "50", label: t("Normal") },
                      { value: "25", label: t("Less often") },
                      { value: "0", label: t("Manual only") },
                    ]}
                    accessibilityLabel={t("%{label} load preference", { label: h.label })}
                    onChange={(v) => {
                      if (!props.general.loadBalancingEnabled) return;
                      props.onGeneralChange({
                        loadBalancingWeights: {
                          ...props.general.loadBalancingWeights,
                          [h.id]: Number(v),
                        },
                      });
                    }}
                  />
                </View>
              </View>
            ))}
          </>
        </FoldedSettingsSection>
    );
  };
  const renderPrSection = () => {
    if (1 + envs.length < 2) return null;
    return (
        <FoldedSettingsSection
          title={t("Pull request sharing")}
          summary={prSummary() ?? t("Off")}
        >
          <>
            <Text class="py-2.5 text-xs text-muted-foreground">
              {t(
                "Machines you trust here can read PR data through each other's source control access. Enable both machines. Read and act may use broader permissions than the machine that owns them. This applies only to this device.",
              )}
            </Text>
            {[{ id: LOCAL_ENVIRONMENT_ID, label: envLabelOf(LOCAL_ENVIRONMENT_ID), sub: t("This machine") }, ...envs.map((e) => ({ id: e.id, label: e.label, sub: "SSH " + formatSshTarget(e) }))].map((h, idx) => {
              const isLocal = h.id === LOCAL_ENVIRONMENT_ID;
              return (
                <View
                  class={`flex-row items-center gap-3 py-2.5 ${idx === 0 ? "" : "border-t border-border/50"}`}
                  style={{ opacity: isLocal ? 0.5 : 1 }}
                >
                  <Icon name={isLocal ? "laptop" : "server"} size={16} color={mutedFg()} />
                  <View class="flex-1 min-w-0">
                    <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
                      {h.label}
                    </Text>
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {h.sub}
                    </Text>
                  </View>
                  <View style={{ width: 128 }}>
                    <MiniSelect
                      value={props.general.pullRequestRouting[h.id] ?? "off"}
                      options={[
                        { value: "off", label: t("Off") },
                        { value: "read", label: t("Read PRs") },
                        { value: "read-write", label: t("Read and act") },
                      ]}
                      accessibilityLabel={t("%{label} pull request routing", { label: h.label })}
                      onChange={(v) => {
                        if (isLocal) return;
                        props.onGeneralChange({
                          pullRequestRouting: {
                            ...props.general.pullRequestRouting,
                            [h.id]: v === "read" || v === "read-write" ? v : "off",
                          },
                        });
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </>
        </FoldedSettingsSection>
    );
  };
  const allHosts: { id: string; label: string; sub: string; state: string; record?: EnvironmentRecord }[] = [
    {
      id: LOCAL_ENVIRONMENT_ID,
      label: t("This machine"),
      sub: linksOutText(LOCAL_ENVIRONMENT_ID),
      state: "in-use",
    },
    ...envs.map((e) => ({
      id: e.id,
      label: e.label,
      sub: envProbeById()[e.id]?.ok === true ? linksOutText(e.id) : statusText(e),
      state: !e.enabled
        ? "idle"
        : envProbeById()[e.id]?.testing
          ? "trying"
          : envProbeById()[e.id]?.ok === true
            ? "in-use"
            : envProbeById()[e.id] && envProbeById()[e.id].ok === false
              ? "down"
              : "standby",
      record: e,
    })),
  ];
  const query = envSearch().trim().toLowerCase();
  const visibleHosts = allHosts.filter(
    (h) =>
      h.id === LOCAL_ENVIRONMENT_ID ||
      !query ||
      h.label.toLowerCase().includes(query) ||
      (h.record ? formatSshTarget(h.record).toLowerCase().includes(query) : false),
  );
  const zoom = envZoom();
  const appW = Math.round(136 * zoom);
  const pillW = Math.round(82 * zoom);
  const cardW = Math.round(164 * zoom);
  const cardH = Math.round(56 * zoom);
  const wire = Math.max(16, Math.round(72 * zoom));
  const pillGap = Math.round(20 * zoom);
  const padX = 16;
  const padY = 20;
  const rowPitch = cardH + Math.round(28 * zoom);
  const rows = Math.max(1, visibleHosts.length);
  const canvasH = padY * 2 + rows * cardH + (rows - 1) * (rowPitch - cardH);
  const clientX = padX;
  const pillX = clientX + appW + wire;
  const railX = pillX + pillW + Math.round(pillGap / 2);
  const cardX = pillX + pillW + pillGap + wire;
  const rowCenterY = (i: number) => padY + i * rowPitch + cardH / 2;
  const pillCenterY = rowCenterY(0);
  const wireColor = (state: string) =>
    state === "in-use"
      ? token("success-foreground")
      : state === "trying"
        ? token("warning")
        : token("muted-foreground");
  const wireOpacity = (state: string) =>
    state === "in-use" ? 1 : state === "standby" ? 0.6 : state === "trying" ? 0.7 : 0.4;
  const renderEnvMap = () => {
    const drawnLinks: { from: string; to: string; fromIdx: number; toIdx: number; health: PeerLinkHealth }[] = [];
    {
      const seenPairs = new Set<string>();
      for (const sourceId of [LOCAL_ENVIRONMENT_ID, ...envs.map((e) => e.id)]) {
        for (const link of props.peerLinks[sourceId] ?? []) {
          if (!visibleHosts.some((h) => h.id === link.environmentId)) continue;
          const pairKey = [sourceId, link.environmentId].sort().join("|");
          if (seenPairs.has(pairKey)) {
            const existing = drawnLinks.find(
              (d) =>
                (d.from === sourceId && d.to === link.environmentId) ||
                (d.from === link.environmentId && d.to === sourceId),
            );
            if (existing) existing.health = worseLinkHealth(existing.health, peerHealthOf(link));
            continue;
          }
          seenPairs.add(pairKey);
          drawnLinks.push({
            from: sourceId,
            to: link.environmentId,
            fromIdx: visibleHosts.findIndex((h) => h.id === sourceId),
            toIdx: visibleHosts.findIndex((h) => h.id === link.environmentId),
            health: peerHealthOf(link),
          });
        }
      }
    }
    return (
    <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 overflow-hidden">
      <View class="flex-row items-center gap-2 px-3 py-2 border-b border-border/60">
        <View class="flex-1 flex-row items-center gap-2 rounded-md border border-border bg-background px-2 h-8">
          <Icon name="search" size={14} color={mutedFg()} />
          <Input
            value={envSearch()}
            onChange={(e) => envSearch.set(e.value)}
            placeholder={t("Find a machine")}
            accessibilityLabel={t("Find a machine")}
            class="flex-1 text-sm text-foreground"
          />
        </View>
      </View>
      <View
        class="relative overflow-hidden"
        style={{
          height: canvasH,
          backgroundColor: token("muted"),
          opacity: 1,
        }}
      >
        <View
          class="absolute rounded-full"
          style={{
            left: clientX + appW,
            top: pillCenterY - 1,
            width: wire,
            height: 2,
            backgroundColor: token("success-foreground"),
          }}
        />
        <View
          class="absolute rounded-full"
          style={{
            left: pillX + pillW,
            top: pillCenterY - 1,
            width: railX - (pillX + pillW),
            height: 2,
            backgroundColor: token("muted-foreground"),
            opacity: 0.6,
          }}
        />
        {visibleHosts.length > 1 ? (
          <View
            class="absolute"
            style={{
              left: railX - 1,
              top: pillCenterY,
              width: 2,
              height: rowCenterY(visibleHosts.length - 1) - pillCenterY,
              backgroundColor: token("muted-foreground"),
              opacity: 0.45,
            }}
          />
        ) : null}
        <View
          class="absolute flex-row items-center justify-center gap-2 rounded-full border border-border bg-background px-3"
          style={{ left: clientX, top: pillCenterY - Math.round((44 * zoom) / 2), width: appW, height: Math.round(44 * zoom) }}
        >
          <Icon name="monitor" size={14} color={mutedFg()} />
          <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {t("This app")}
          </Text>
        </View>
        <View
          class="absolute flex-row items-center justify-center rounded-full border bg-background px-2"
          style={{
            left: pillX,
            top: pillCenterY - Math.round((18 * zoom) / 2),
            width: pillW,
            height: Math.max(18, Math.round(18 * zoom)),
            borderColor: token("success-foreground"),
          }}
        >
          <Text class="text-[11px] font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {t("This device")}
          </Text>
        </View>
        {visibleHosts.map((h, i) => {
          const cy = rowCenterY(i);
          const isLocal = h.id === LOCAL_ENVIRONMENT_ID;
          return (
            <>
              <View
                class="absolute rounded-full"
                style={{
                  left: railX,
                  top: cy - 1,
                  width: Math.max(8, cardX - railX),
                  height: 2,
                  backgroundColor: wireColor(h.state),
                  opacity: wireOpacity(h.state),
                }}
              />
              <Button
                class="absolute rounded-lg border border-border bg-background px-2.5 py-1.5 flex-row items-center gap-2 hover:bg-accent"
                style={{ left: cardX, top: cy - cardH / 2, width: cardW, height: cardH }}
                accessibilityLabel={h.label}
                onPress={() => selectedEnvironmentId.set(h.id)}
              >
                <Icon name={isLocal ? "laptop" : "server"} size={16} color={mutedFg()} />
                <View class="flex-1 min-w-0">
                  <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
                    {h.label}
                  </Text>
                  <View class="flex-row items-center gap-1.5">
                    <View
                      class="size-1.5 rounded-full"
                      style={{ backgroundColor: wireColor(h.state), opacity: wireOpacity(h.state) }}
                    />
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {h.sub}
                    </Text>
                  </View>
                </View>
                <Button
                  class="size-6 shrink-0 items-center justify-center rounded-full bg-primary"
                  accessibilityLabel={t("Link")}
                  onPress={() => openLinkDialog(h.id)}
                >
                  <Icon name="plus" size={13} color={token("primary-foreground")} />
                </Button>
              </Button>
            </>
          );
        })}
        {drawnLinks.map((l) => {
          const y1 = rowCenterY(l.fromIdx);
          const y2 = rowCenterY(l.toIdx);
          const rail2X = cardX + cardW + 24;
          const color =
            l.health.kind === "reachable"
              ? token("success-foreground")
              : l.health.kind === "expired" || l.health.kind === "failing"
                ? token("destructive")
                : token("muted-foreground");
          const op = l.health.kind === "reachable" ? 0.9 : 0.55;
          return (
            <>
              <View
                class="absolute rounded-full"
                style={{ left: cardX + cardW, top: y1 - 1, width: rail2X - (cardX + cardW), height: 2, backgroundColor: color, opacity: op }}
              />
              <View
                class="absolute"
                style={{
                  left: rail2X - 1,
                  top: Math.min(y1, y2),
                  width: 2,
                  height: Math.abs(y2 - y1),
                  backgroundColor: color,
                  opacity: op,
                }}
              />
              <View
                class="absolute rounded-full"
                style={{ left: cardX + cardW, top: y2 - 1, width: rail2X - (cardX + cardW), height: 2, backgroundColor: color, opacity: op }}
              />
            </>
          );
        })}
        {visibleHosts.length === 0 ? (
          <View class="absolute inset-0 items-center justify-center">
            <Text class="text-sm text-muted-foreground">{t("No machine by that name")}</Text>
          </View>
        ) : null}
      </View>
      <View class="flex-row items-center justify-between gap-3 px-3 py-1 border-t border-border/60">
        <View class="flex-row items-center gap-3">
          <View class="flex-row items-center gap-1.5">
            <View class="rounded-full" style={{ width: 18, height: 2, backgroundColor: token("success-foreground") }} />
            <Text class="text-[11px] text-muted-foreground">{t("In use")}</Text>
          </View>
          <View class="flex-row items-center gap-1.5">
            <View class="rounded-full" style={{ width: 18, height: 2, backgroundColor: token("muted-foreground"), opacity: 0.6 }} />
            <Text class="text-[11px] text-muted-foreground">{t("Standby")}</Text>
          </View>
          <View class="flex-row items-center gap-1.5">
            <View class="rounded-full" style={{ width: 18, height: 2, backgroundColor: token("muted-foreground"), opacity: 0.35 }} />
            <Text class="text-[11px] text-muted-foreground">{t("Not connected")}</Text>
          </View>
        </View>
        <View class="flex-row items-center gap-1 rounded-lg border border-border/60 bg-popover p-0.5">
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Zoom out")}
            onPress={() => envZoom.set(Math.max(0.5, Math.round(envZoom() * 0.8 * 100) / 100))}
          >
            <Icon name="minus" size={14} />
          </Button>
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Zoom in")}
            onPress={() => envZoom.set(Math.min(1.75, Math.round(envZoom() * 1.25 * 100) / 100))}
          >
            <Icon name="plus" size={14} />
          </Button>
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Fit the map to view")}
            onPress={() => envZoom.set(1)}
          >
            <Icon name="maximize" size={14} />
          </Button>
        </View>
      </View>
      <View class="px-3 py-2 border-t border-border/60">
        <Text class="text-sm text-muted-foreground">
          {(1 + envs.length === 1 ? t("%{n} machine", { n: "1" }) : t("%{n} machines", { n: String(1 + envs.length) })) +
            ", " +
            (drawnLinks.length === 0
              ? t("no links")
              : drawnLinks.length === 1
                ? t("%{n} link", { n: "1" })
                : t("%{n} links", { n: String(drawnLinks.length) }))}
        </Text>
      </View>
      {envs.length ? (
        <View class="px-4 border-t border-border/60">
          {envs.map((e, i) => envRow(e, i === 0))}
        </View>
      ) : null}
    </View>
    );
  };
  return (
    <View class="gap-8">
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("This app")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Local environment")}
            description={t(
              "Run agents on this computer. Turn off to use T3 Code only with remote environments.",
            )}
          >
            <View class="flex-row justify-end">
              <Switch
                trackClass={SWITCH_TRACK}
                thumbClass={SWITCH_THUMB}
                checked={true}
                disabled={true}
                accessibilityLabel={t("Local environment")}
                onChange={() => {}}
              />
            </View>
          </SettingRow>
        </View>
      </View>
      <View class="gap-2.5">
        <View class="px-4 flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">{t("Environments")}</Text>
          <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
            <Button
              class={`h-7 px-2.5 items-center justify-center rounded-md ${view === "map" ? "bg-card shadow-sm" : ""}`}
              accessibilityLabel={t("Map")}
              onPress={() => envView.set("map")}
            >
              <Text class={`text-xs ${view === "map" ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                {t("Map")}
              </Text>
            </Button>
            <Button
              class={`h-7 px-2.5 items-center justify-center rounded-md ${view === "list" ? "bg-card shadow-sm" : ""}`}
              accessibilityLabel={t("List")}
              onPress={() => envView.set("list")}
            >
              <Text class={`text-xs ${view === "list" ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                {t("List")}
              </Text>
            </Button>
          </View>
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Add environment")}
            onPress={() => openEnvEditor(null)}
          >
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add environment")}</Text>
          </Button>
        </View>
        {view === "map" ? renderEnvMap() : (
          <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
            {envs.length === 0 ? (
              <SettingRow
                first
                label={t("No saved remote environments")}
                description={t("Click “Add environment” to pair another environment.")}
              />
            ) : pinnedEnvs.length ? (
              <>
                <View class="py-1.5 bg-muted/20 -mx-4 px-4">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Pinned")}</Text>
                </View>
                {pinnedEnvs.map((e, i) => envRow(e, i === 0))}
                <View class="py-1.5 bg-muted/20 -mx-4 px-4 border-t border-border/50">
                  <Text class="text-xs font-medium text-muted-foreground">
                    {t("Other environments")}
                  </Text>
                </View>
                {otherEnvs.map((e, i) => envRow(e, i === 0))}
              </>
            ) : (
              envs.map((e, i) => envRow(e, i === 0))
            )}
          </View>
        )}
      </View>
            {renderLinkedSections()}
      {renderLoadBalancingSection()}
      {renderPrSection()}
    </View>
  );
};

const renderAccess = () => {
  const opencodeProbe = diagProbes()["opencode"];
  const envs = props.environments;
  const selectedId = envs.some((e) => e.id === selectedEnvironmentId())
    ? selectedEnvironmentId()
    : LOCAL_ENVIRONMENT_ID;
  const selected = envs.find((e) => e.id === selectedId) ?? null;
  const selectedProbe = selected ? envProbeById()[selected.id] : undefined;
  return (
    <View class="gap-8">
      {envs.length ? (
        <View class="flex-row items-center gap-1.5 px-4">
          <Text class="text-sm text-muted-foreground">{t("Showing access for")}</Text>
          <View style={{ width: 288 }}>
            <MiniSelect
              value={selectedId}
              options={[
                { value: LOCAL_ENVIRONMENT_ID, label: t("This machine") },
                ...envs.map((e) => ({ value: e.id, label: e.label })),
              ]}
              accessibilityLabel={t("Environment")}
              onChange={(v) => selectedEnvironmentId.set(v)}
            />
          </View>
        </View>
      ) : null}
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">
            {selected ? selected.label : t("This machine")}
          </Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          {selected ? (
            <>
              <SettingRow
                first
                label={t("Version")}
                description={
                  selectedProbe?.testing
                    ? t("Testing connection")
                    : selectedProbe && selectedProbe.ok !== null
                      ? selectedProbe.ok
                        ? t("Connected")
                        : t("Connection failed: %{error}", { error: selectedProbe.detail })
                      : t("Not connected")
                }
              >
                <Button
                  class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Test connection")}
                  onPress={() => testEnvironment(selected)}
                >
                  <Text class="text-sm text-foreground">{t("Test connection")}</Text>
                </Button>
              </SettingRow>
              <SettingRow
                label={t("Connection")}
                description={"SSH " + formatSshTarget(selected)}
              />
            </>
          ) : (
            <>
              <SettingRow
                first
                label={t("Version")}
                description={
                  opencodeProbe
                    ? opencodeProbe.path
                      ? (opencodeProbe.version ? "v" + opencodeProbe.version : "") +
                        (opencodeProbe.shim
                          ? " · " +
                            t("via %{launcher}", { launcher: opencodeProbe.shim })
                          : "")
                      : t("Not installed")
                    : t("Checking\u2026")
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
              {opencodeProbe?.realPath ? (
                <SettingRow
                  label={t("Install location")}
                  description={opencodeProbe.realPath}
                />
              ) : null}
              <SettingRow
                label={t("Network access")}
                description={t(
                  "Only this machine can connect. Restart with a non-loopback host for remote pairing.",
                )}
              />
            </>
          )}
        </View>
      </View>
      <FoldedSettingsSection title={t("Authorized clients")} summary={t("0 clients")}>
        <Text class="px-4 py-3 text-xs text-muted-foreground">
          {t("No pairing links or client sessions.")}
        </Text>
      </FoldedSettingsSection>
    </View>
  );
};

const renderBots = () => {
  const closeCreate = () => {
    createBotOpen.set(false);
    createBotName.set("");
    createBotPurpose.set("");
    createBotTemplate.set("general");
    createBotModel.set(null);
    createBotIcon.set("bot");
    createBotIconColor.set("gray");
    createBotIconQuery.set("");
  };
  const openMemoryEditor = (slug: string) => {
    props.onOpenBotMemory(slug);
    const bot = props.bots.find((b) => b.slug === slug);
    if (bot) {
      memorySlug.set(slug);
      syncMemoryDrafts(bot);
    }
  };
  const consolidateBotBySlug = (slug: string) => {
    consolidatingSlug.set(slug);
    try {
      props.onConsolidateBot(slug);
    } finally {
      consolidatingSlug.set(null);
    }
  };
  const saveMemoryEditor = () => {
    const slug = memorySlug();
    if (!slug) return;
    const memoryFiles = Object.keys(archiveDrafts())
      .sort()
      .map((relativePath) => ({ relativePath, content: archiveDrafts()[relativePath] ?? "" }));
    props.onSaveBotFiles(slug, {
      soul: soulDraft(),
      memory: memoryDraft(),
      memoryFiles,
      purpose: purposeDraft().trim(),
    });
    memoryDirty.set(false);
    flashSettingsToast(t("Saved"));
  };
  const addArchiveNote = () => {
    const raw = newArchiveName().trim().replace(/^\/+/, "");
    if (!raw) return;
    const normalized = raw.endsWith(".md") ? raw : raw + ".md";
    if (
      normalized.includes("..") ||
      normalized.includes("//") ||
      normalized.includes("\\")
    ) {
      memoryError.set(
        t("Invalid note path") +
          " " +
          t("Use a relative markdown path inside memory/, such as notes.md."),
      );
      return;
    }
    if (archiveDrafts()[normalized] === undefined) {
      archiveDrafts.set({
        ...archiveDrafts(),
        [normalized]: "# " + normalized.replace(/\.md$/, "") + "\n\n",
      });
    }
    selectedArchive.set(normalized);
    newArchiveName.set("");
    memoryError.set("");
    memoryDirty.set(true);
    memoryTab.set("archive");
  };
  const sortedBots = [...props.bots].sort((a, b) => a.title.localeCompare(b.title));
  const editingBot = editBotSlug() ? props.bots.find((b) => b.slug === editBotSlug()) : undefined;
  const editNameTrimmed = editBotName().trim();
  const editChanged = !!editingBot && editNameTrimmed !== editingBot.title;
  const memoryBot = memorySlug() ? props.bots.find((b) => b.slug === memorySlug()) : undefined;
  const soulBytesNow = utf8ByteLength(soulDraft());
  const memoryBytesNow = utf8ByteLength(memoryDraft());
  const byteBadge = (bytes: number, max: number) => (
    <Text
      class={
        "text-[10px] " +
        (bytes > max ? "font-medium text-amber-600" : "text-muted-foreground")
      }
    >
      {formatByteCount(bytes) + " / " + formatByteCount(max)}
    </Text>
  );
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
          {t("Persistent roles with git-backed SOUL.md personas and MEMORY.md knowledge injected automatically across sessions and models.")}
        </Text>
        {createBotOpen() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <View class="gap-1">
              <Text class="text-sm font-medium text-foreground">{t("New bot")}</Text>
              <Text class="text-xs text-muted-foreground">
                {t("Create a persistent role with its own workspace, SOUL.md persona, and cross-session memory.")}
              </Text>
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={createBotName()}
                onChange={(v) => createBotName.set(v)}
                placeholder={t("e.g. Architect, Code Reviewer, Research Lead")}
                accessibilityLabel={t("Name")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Purpose")}</Text>
              <DraftInput
                value={createBotPurpose()}
                onChange={(v) => createBotPurpose.set(v)}
                placeholder={t("One sentence describing what this bot owns")}
                accessibilityLabel={t("Purpose")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Default model")}</Text>
              <ModelSelect
                catalog={props.catalog}
                value={createBotModel()}
                noneLabel={t("Use default")}
                accessibilityLabel={t("Default model")}
                onChange={(sel) => createBotModel.set(sel)}
              />
              <Text class="text-xs text-muted-foreground">
                {createBotModel()
                  ? t("Saved as the default model for this bot.")
                  : t("Uses the environment default model unless overridden.")}
              </Text>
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
              <Text class="text-xs font-medium text-muted-foreground">{t("Icon")}</Text>
              <View class="flex-row items-center gap-1.5">
                <Image
                  src={botIconUri(createBotIcon(), createBotIconColor())}
                  style={{ width: 28, height: 28 }}
                  accessibilityLabel=""
                />
                <Input
                  value={createBotIconQuery()}
                  onChange={(e) => createBotIconQuery.set(e.value)}
                  accessibilityLabel={t("Search icons")}
                  placeholder={t("Search icons")}
                  class="flex-1 h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground"
                />
              </View>
              <View class="flex-row flex-wrap gap-1.5 max-h-40 overflow-hidden">
                {filterKubaiIconNames(createBotIconQuery()).map((name) => (
                  <Button
                    class={
                      "size-8 items-center justify-center rounded-md border " +
                      (createBotIcon() === name
                        ? "border-primary bg-accent/40"
                        : "border-border/60 hover:bg-accent")
                    }
                    accessibilityLabel={name}
                    onPress={() => createBotIcon.set(name)}
                  >
                    <Image
                      src={botIconUri(name, createBotIconColor())}
                      style={{ width: 20, height: 20 }}
                      accessibilityLabel=""
                    />
                  </Button>
                ))}
              </View>
              <View class="flex-row flex-wrap gap-1.5">
                {PROJECT_ICON_COLORS.map((color) => (
                  <Button
                    class={
                      "size-5 rounded-full border-2 " +
                      (createBotIconColor() === color.value
                        ? "border-foreground"
                        : "border-transparent")
                    }
                    style={{ backgroundColor: color.hex }}
                    accessibilityLabel={color.value}
                    onPress={() => createBotIconColor.set(color.value)}
                  />
                ))}
              </View>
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
                class={
                  "h-8 px-3 items-center justify-center rounded-md bg-primary " +
                  (createBotName().trim() ? "" : "opacity-50")
                }
                accessibilityLabel={t("Create bot")}
                disabled={!createBotName().trim()}
                onPress={() => {
                  const bot = props.onCreateBot({
                    name: createBotName().trim(),
                    purpose: createBotPurpose().trim(),
                    template: createBotTemplate(),
                    model: createBotModel(),
                    icon: createBotIcon(),
                    iconColor: createBotIconColor(),
                  });
                  closeCreate();
                  flashSettingsToast(t("Bot created"));
                  props.onOpenBotHomeChat(bot.slug);
                }}
              >
                <Text class="text-sm text-primary-foreground">{t("Create bot")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        {!botsLoaded() && props.bots.length === 0 ? (
          <View class="items-center py-8">
            <Icon name="refresh-cw" size={20} />
          </View>
        ) : sortedBots.length ? (
          <View class="border border-border rounded-lg px-4">
            {sortedBots.map((bot, idx) => {
              const archiveCount = bot.memoryFiles.length;
              const consolidating = consolidatingSlug() === bot.slug;
              return (
                <View
                  class={
                    "flex-row items-center gap-4 px-4 py-3 " +
                    (idx > 0 ? "border-t border-border/60" : "")
                  }
                >
                  <View class="flex-1 min-w-0 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Image
                        src={botIconUri(bot.icon, bot.iconColor)}
                        style={{ width: 22, height: 22 }}
                        accessibilityLabel=""
                      />
                      <Text
                        class="flex-1 min-w-0 text-sm font-medium text-foreground"
                        style={{ numberOfLines: 1 }}
                      >
                        {bot.title}
                      </Text>
                    </View>
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {bot.purpose || t("No purpose description set.")}
                    </Text>
                    <View class="flex-row items-center gap-1.5">
                      <Text class="text-[11px] text-muted-foreground">
                        {"SOUL " + formatByteCount(utf8ByteLength(bot.soul))}
                      </Text>
                      <Text class="text-[11px] text-muted-foreground">
                        {"MEMORY " + formatByteCount(utf8ByteLength(bot.memory))}
                      </Text>
                      <Text class="text-[11px] text-muted-foreground">
                        {archiveCount === 1
                          ? t("%{n} archive note", { n: String(archiveCount) })
                          : t("%{n} archive notes", { n: String(archiveCount) })}
                      </Text>
                    </View>
                  </View>
                  <View class="flex-row items-center gap-1.5 shrink-0">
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
                      class="h-7 px-2 flex-row items-center gap-1 rounded-md hover:bg-accent"
                      accessibilityLabel={t("Consolidate")}
                      disabled={consolidating}
                      onPress={() => consolidateBotBySlug(bot.slug)}
                    >
                      <Icon name={consolidating ? "refresh-cw" : "layers"} size={13} />
                      <Text class="text-xs text-foreground">{t("Consolidate")}</Text>
                    </Button>
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Edit %{title}", { title: bot.title })}
                      onPress={() => {
                        editBotSlug.set(bot.slug);
                        editBotName.set(bot.title);
                      }}
                    >
                      <Icon name="pencil" size={14} />
                    </Button>
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel={t("Delete %{title}", { title: bot.title })}
                      onPress={() => props.onDeleteBot(bot.slug)}
                    >
                      <Icon name="trash-2" size={14} color="#dc2626" />
                    </Button>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View class="border border-border rounded-lg px-4 py-8 items-center gap-1">
            <Icon name="bot" size={24} color={"#71717a"} />
            <Text class="text-sm font-medium text-foreground">{t("No bots yet")}</Text>
            <Text class="text-sm text-muted-foreground text-center">{t("Create a bot to give an assistant a durable role, long-term memory, and a dedicated home chat.")}</Text>
            <Button
              class="mt-2 h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("New bot")}
              onPress={() => createBotOpen.set(true)}
            >
              <Icon name="plus" size={14} />
              <Text class="text-sm text-foreground">{t("New bot")}</Text>
            </Button>
          </View>
        )}
        {editBotSlug() ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <View class="gap-1">
              <Text class="text-sm font-medium text-foreground">{t("Edit bot")}</Text>
              <Text class="text-xs text-muted-foreground">
                {t("Change how this bot appears in the sidebar and bot lists.")}
              </Text>
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={editBotName()}
                onChange={(v) => editBotName.set(v)}
                accessibilityLabel={t("Name")}
              />
              {!editNameTrimmed ? (
                <Text class="text-xs text-red-600">{t("Enter a bot name.")}</Text>
              ) : null}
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
                class={
                  "h-8 px-3 items-center justify-center rounded-md bg-primary " +
                  (editNameTrimmed && editChanged ? "" : "opacity-50")
                }
                accessibilityLabel={t("Save")}
                disabled={!editNameTrimmed || !editChanged}
                onPress={() => {
                  const slug = editBotSlug();
                  if (!slug || !editNameTrimmed || !editChanged) return;
                  props.onUpdateBot(slug, { title: editNameTrimmed });
                  editBotSlug.set(null);
                }}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        {memorySlug() && memoryBot ? (
          <View class="border border-border rounded-lg px-4 py-3 gap-3">
            <View class="flex-row items-center gap-2">
              <Icon name="brain" size={15} />
              <Text class="flex-1 text-sm font-medium text-foreground">{memoryBot.title}</Text>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Reload bot files")}
                onPress={() => {
                  props.onOpenBotMemory(memoryBot.slug);
                  const fresh = props.bots.find((b) => b.slug === memoryBot.slug);
                  if (fresh) syncMemoryDrafts(fresh);
                }}
              >
                <Icon name="refresh-cw" size={15} />
              </Button>
              <Button
                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => memorySlug.set(null)}
              >
                <Icon name="x" size={15} />
              </Button>
            </View>
            <Text class="text-xs text-muted-foreground">
              {t("Edit persistent instructions and memory. Changes automatically re-inject on the next turn across any model.")}
            </Text>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Purpose")}</Text>
              <DraftInput
                value={purposeDraft()}
                onChange={(v) => {
                  purposeDraft.set(v);
                  memoryDirty.set(true);
                }}
                placeholder={t("One sentence describing this bot's role")}
                accessibilityLabel={t("Purpose")}
              />
            </View>
            <View class="flex-row items-center gap-1">
              <Button
                class={
                  "h-7 px-2 flex-row items-center gap-1.5 rounded-md " +
                  (memoryTab() === "soul" ? "bg-accent" : "hover:bg-accent")
                }
                accessibilityLabel="SOUL.md"
                onPress={() => memoryTab.set("soul")}
              >
                <Text class="text-xs font-medium text-foreground">SOUL.md</Text>
                {byteBadge(soulBytesNow, editingBot?.maxSoulBytes ?? DEFAULT_BOT_MAX_SOUL_BYTES)}
              </Button>
              <Button
                class={
                  "h-7 px-2 flex-row items-center gap-1.5 rounded-md " +
                  (memoryTab() === "memory" ? "bg-accent" : "hover:bg-accent")
                }
                accessibilityLabel="MEMORY.md"
                onPress={() => memoryTab.set("memory")}
              >
                <Text class="text-xs font-medium text-foreground">MEMORY.md</Text>
                {byteBadge(memoryBytesNow, editingBot?.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES)}
              </Button>
              <Button
                class={
                  "h-7 px-2 flex-row items-center gap-1.5 rounded-md " +
                  (memoryTab() === "archive" ? "bg-accent" : "hover:bg-accent")
                }
                accessibilityLabel="memory/"
                onPress={() => memoryTab.set("archive")}
              >
                <Text class="text-xs font-medium text-foreground">memory/</Text>
                <Text class="text-[10px] text-muted-foreground">
                  {String(Object.keys(archiveDrafts()).length)}
                </Text>
              </Button>
            </View>
            {memoryTab() === "soul" ? (
              <Input
                multiline
                value={soulDraft()}
                onChange={(e) => {
                  soulDraft.set(e.value);
                  memoryDirty.set(true);
                }}
                accessibilityLabel="SOUL.md content"
                class="w-full h-[180px] text-sm px-2 py-1.5 border border-border rounded-md"
              />
            ) : memoryTab() === "memory" ? (
              <Input
                multiline
                value={memoryDraft()}
                onChange={(e) => {
                  memoryDraft.set(e.value);
                  memoryDirty.set(true);
                }}
                accessibilityLabel="MEMORY.md content"
                class="w-full h-[180px] text-sm px-2 py-1.5 border border-border rounded-md"
              />
            ) : (
              <View class="gap-2">
                {Object.keys(archiveDrafts()).length ? (
                  <View class="flex-row flex-wrap items-center gap-1.5">
                    {Object.keys(archiveDrafts()).sort().map((path) => (
                      <View
                        class={
                          "flex-row items-center gap-0.5 rounded-md border " +
                          (selectedArchive() === path ? "bg-accent" : "border-border")
                        }
                      >
                        <Button
                          class="h-7 px-2 items-center justify-center rounded-md"
                          accessibilityLabel={path}
                          onPress={() => selectedArchive.set(path)}
                        >
                          <Text class="text-xs text-foreground">{path}</Text>
                        </Button>
                        <Button
                          class="size-7 items-center justify-center rounded-md hover:bg-accent"
                          accessibilityLabel={t("Delete %{path}", { path })}
                          onPress={() => {
                            const next = { ...archiveDrafts() };
                            delete next[path];
                            archiveDrafts.set(next);
                            if (selectedArchive() === path) {
                              selectedArchive.set(Object.keys(next).sort()[0] ?? null);
                            }
                            memoryDirty.set(true);
                          }}
                        >
                          <Icon name="trash-2" size={12} />
                        </Button>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text class="text-xs text-muted-foreground">{t("No archive notes yet. Add a note or run memory consolidation.")}</Text>
                )}
                {selectedArchive() ? (
                  <Input
                    multiline
                    value={archiveDrafts()[selectedArchive()!] ?? ""}
                    onChange={(e) => {
                      const path = selectedArchive();
                      if (!path) return;
                      archiveDrafts.set({ ...archiveDrafts(), [path]: e.value });
                      memoryDirty.set(true);
                    }}
                    accessibilityLabel={selectedArchive() ?? ""}
                    class="w-full h-[140px] text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                ) : null}
                <View class="flex-row items-center gap-2">
                  <View class="flex-1">
                    <Input
                      value={newArchiveName()}
                      onChange={(e) => newArchiveName.set(e.value)}
                      onSubmit={() => addArchiveNote()}
                      placeholder={t("New note filename (e.g. decisions.md)")}
                      accessibilityLabel={t("Archive note name")}
                      class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
                    />
                  </View>
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Add")}
                    onPress={() => addArchiveNote()}
                  >
                    <Icon name="plus" size={13} />
                    <Text class="text-sm text-foreground">{t("Add")}</Text>
                  </Button>
                </View>
              </View>
            )}
            {memoryError() ? (
              <Text class="text-xs text-red-600">{memoryError()}</Text>
            ) : null}
            <View class="flex-row items-center gap-2">
              <Button
                class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Consolidate memory")}
                disabled={consolidatingSlug() === memoryBot.slug}
                onPress={() => consolidateBotBySlug(memoryBot.slug)}
              >
                <Icon
                  name={consolidatingSlug() === memoryBot.slug ? "refresh-cw" : "layers"}
                  size={13}
                />
                <Text class="text-sm text-foreground">{t("Consolidate memory")}</Text>
              </Button>
              <View class="flex-1" />
              <Button
                class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
                accessibilityLabel={t("Close")}
                onPress={() => memorySlug.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Close")}</Text>
              </Button>
              <Button
                class={
                  "h-8 px-3 items-center justify-center rounded-md bg-primary " +
                  (memoryDirty() ? "" : "opacity-50")
                }
                accessibilityLabel={t("Save")}
                disabled={!memoryDirty()}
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
const snoozeKindMemory = signal<Record<number, { minutes: number; time: string }>>({});
const autoSettleDaysDraft = signal<string | null>(null);
const snoozeUnitByIdx = signal<Record<number, number>>({});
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
  // Switching between a duration and a set time keeps the other kind's last
  // value, so a misclick on "When" can be undone without retyping it.
  const withWhen = (
    idx: number,
    preset: SnoozePresetSetting,
    when: string,
  ): SnoozePresetSetting | null => {
    const memory = snoozeKindMemory()[idx] ?? { minutes: 60, time: "09:00" };
    let next: SnoozePresetSetting | null = null;
    if (when === "after") {
      next = preset.kind === "after" ? preset : { kind: "after", minutes: memory.minutes };
    } else if (
      ["today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].includes(when)
    ) {
      next = {
        kind: "at",
        day: when,
        time: preset.kind === "at" ? preset.time : memory.time,
      };
    }
    if (next && next.kind !== preset.kind) {
      snoozeKindMemory.set({
        ...snoozeKindMemory(),
        [idx]:
          preset.kind === "after"
            ? { minutes: preset.minutes, time: memory.time }
            : { minutes: memory.minutes, time: preset.time },
      });
    }
    return next;
  };
  const snoozeNow = Date.now();
  const weekdayLabel = (day: string) => {
    const base: Record<string, number> = {
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
      sunday: 7,
    };
    const name = new Date(Date.UTC(2024, 0, base[day] ?? 1)).toLocaleDateString(undefined, {
      weekday: "long",
      timeZone: "UTC",
    });
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
  const snoozeWhenOptions = [
    { value: "after", label: t("In") },
    { value: "today", label: t("Today") },
    { value: "tomorrow", label: t("Tomorrow") },
    ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map(
      (day) => ({ value: day, label: weekdayLabel(day) }),
    ),
  ];
  const unitLabel = (unit: number, amount: number) =>
    unit === 1440
      ? amount === 1
        ? t("day")
        : t("days")
      : unit === 60
        ? amount === 1
          ? t("hour")
          : t("hours")
        : amount === 1
          ? t("minute")
          : t("minutes");
  const seenSnoozeIds = new Set<string>();
  const seenSnoozeWakes = new Set<number>();
  const snoozePreviews: (
    | { tone: "menu"; label: string; when: string }
    | { tone: "muted"; text: string }
  )[] = td().snoozePresets.map((preset) => {
    const resolved = resolveSnoozePreset(preset, snoozeNow);
    if (!resolved) return { tone: "muted", text: t("Passed for today") };
    if (seenSnoozeIds.has(resolved.id))
      return { tone: "muted", text: t("Duplicate of an option above") };
    const wakeMinute = Math.floor(resolved.snoozedUntil / 60000);
    if (seenSnoozeWakes.has(wakeMinute))
      return { tone: "muted", text: t("Same time as an option above") };
    seenSnoozeIds.add(resolved.id);
    seenSnoozeWakes.add(wakeMinute);
    return { tone: "menu", label: resolved.label, when: resolved.whenLabel };
  });
  const snoozeMenuList = resolveSnoozePresets(td().snoozePresets, snoozeNow);
  const repeatedSnoozeLabels = new Set(
    snoozeMenuList
      .map((p) => p.label)
      .filter((label, index, labels) => labels.indexOf(label) !== index),
  );
  const snoozeMenuOrder = snoozeMenuList.map((p) =>
    repeatedSnoozeLabels.has(p.label) ? p.label + " " + p.whenLabel : p.label,
  );
  const sortSnoozePresets = () => {
    const list = td().snoozePresets;
    const sorted = list
      .map((p, i) => ({
        p,
        i,
        wake: resolveSnoozePreset(p, Date.now())?.snoozedUntil ?? Number.POSITIVE_INFINITY,
      }))
      .sort((a, b) => a.wake - b.wake || a.i - b.i)
      .map((x) => x.p);
    if (sorted.some((p, i) => p !== list[i])) setTd({ snoozePresets: sorted });
  };
  const commitAutoSettleDays = () => {
    const draft = autoSettleDaysDraft();
    if (draft === null) return;
    autoSettleDaysDraft.set(null);
    const n = Number(draft.trim());
    if (Number.isInteger(n) && n >= 1 && n <= 90) setTd({ sidebarAutoSettleAfterDays: n });
  };
  const effortControl = (
    sel: ModelSelection | null,
    apply: (sel: ModelSelection | null) => void,
  ) => {
    if (!sel) return null;
    const catModel = props.catalog?.providers
      .find((p) => p.id === sel.providerID)
      ?.models.find((m) => m.id === sel.modelID);
    const efforts = catModel?.efforts ?? [];
    const traitDescs = (catModel?.descriptors ?? []).filter(
      (d) =>
        d.type === "select" &&
        !["variant", "effort", "reasoningEffort", "thinking", "reasoning"].includes(d.id),
    );
    if (efforts.length <= 1 && !traitDescs.length) return null;
    return (
      <View class="flex-row items-center gap-2">
        {efforts.length > 1 ? (
          <MiniSelect
            value={sel.effort ?? "default"}
            options={[
              { value: "default", label: t("Default") },
              ...efforts.map((e) => ({ value: e, label: e })),
            ]}
            accessibilityLabel={t("Effort")}
            onChange={(v) =>
              apply(v === "default" ? { ...sel, effort: undefined } : { ...sel, effort: v })
            }
          />
        ) : null}
        {traitDescs.map((d) => (
          <MiniSelect
            value={
              (typeof sel.options?.[d.id] === "string" ? (sel.options[d.id] as string) : undefined) ??
              d.currentValue ??
              d.options?.find((o) => o.isDefault)?.id ??
              d.options?.[0]?.id ??
              ""
            }
            options={(d.options ?? []).map((o) => ({ value: o.id, label: o.label ?? o.id }))}
            accessibilityLabel={d.label}
            onChange={(v) =>
              apply({ ...sel, options: { ...(sel.options ?? {}), [d.id]: v } })
            }
          />
        ))}
      </View>
    );
  };
  const sameSnoozePresets = (list: SnoozePresetSetting[]) => {
    const ids = (xs: SnoozePresetSetting[]) => xs.map(snoozePresetId).sort();
    const a = ids(list);
    const b = ids(DEFAULT_SNOOZE_PRESETS);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  };
  return (
    <View class="gap-8">
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("New projects")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Add project starts in")}
            description={t("Leave empty to use \"~/\" when the Add Project browser opens.")}
            controlWidth={288}
            onReset={
              td().addProjectBaseDirectory !== ""
                ? () => setTd({ addProjectBaseDirectory: "" })
                : undefined
            }
            resetLabel={t("Reset add project base directory to default")}
          >
            <DraftInput
              value={tdMixed("addProjectBaseDirectory") ? "" : td().addProjectBaseDirectory}
              onChange={(v) =>
                setTd({
                  addProjectBaseDirectory: resolvePastedPath(td().addProjectBaseDirectory, v),
                })
              }
              placeholder={tdMixed("addProjectBaseDirectory") ? t("Mixed") : "~/"}
              accessibilityLabel={t("Add project base directory")}
            />
          </SettingRow>
          <SettingRow
            label={t("Clone into host folders")}
            description={t("Clones go to github.com/owner/repo under the folder above, like ghq.")}
            onReset={
              td().ghqCloneLayout ? () => setTd({ ghqCloneLayout: false }) : undefined
            }
            resetLabel={t("Reset clone into host folders to default")}
          >
            <ScopedSettingsSwitch
              checked={td().ghqCloneLayout}
              mixed={tdMixed("ghqCloneLayout")}
              label={t("Clone into host folders")}
              onChange={(v) => setTd({ ghqCloneLayout: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("New threads")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Model")}
            description={
              (props.settingsScopeProject !== ""
                ? t("Model for new threads in this project.")
                : td().model === null
                  ? t("Default model for new threads, selected automatically. Projects can override it.")
                  : t("Default model for new threads. Projects can override it.")) +
              (tdMixed("model")
                ? " " +
                  (td().model === null
                    ? t(
                        "Automatic defaults differ. Select one environment or choose a shared model to edit effort.",
                      )
                    : t(
                        "Defaults differ. Select one environment or choose a shared model to edit effort.",
                      ))
                : "")
            }
            onReset={
              td().model !== null ? () => setTd({ model: null }) : undefined
            }
            resetLabel={t("Reset default model to default")}
          >
            <View class="flex flex-col gap-1.5">
              <ModelSelect
                catalog={props.catalog}
                value={tdMixed("model") ? null : td().model}
                noneLabel={t("Automatic")}
                triggerLabel={tdMixed("model") ? t("Mixed") : undefined}
                accessibilityLabel={t("Model")}
                onChange={(sel) => setTd({ model: sel })}
              />
              {tdMixed("model")
                ? null
                : effortControl(td().model, (sel) => setTd({ model: sel }))}
            </View>
          </SettingRow>
          {props.settingsScopeProject !== "" ? null : (
          <SettingRow
            label={t("Fallback model")}
            description={t(
              "Used for new threads when the default model's provider is out of usage.",
            )}
            onReset={
              tdMixed("fallbackModel") || td().fallbackModel !== null
                ? () => setTd({ fallbackModel: null })
                : undefined
            }
            resetLabel={t("Reset fallback model to default")}
          >
            <View class="flex flex-col gap-1.5">
              <ModelSelect
                catalog={props.catalog}
                value={tdMixed("fallbackModel") ? null : td().fallbackModel}
                noneLabel={t("None")}
                triggerLabel={tdMixed("fallbackModel") ? t("Mixed") : undefined}
                accessibilityLabel={t("Fallback model")}
                onChange={(sel) => setTd({ fallbackModel: sel })}
              />
              {tdMixed("fallbackModel")
                ? null
                : effortControl(td().fallbackModel, (sel) => setTd({ fallbackModel: sel }))}
            </View>
          </SettingRow>
          )}
          <SettingRow
            label={t("Permissions")}
            description={
              props.settingsScopeProject !== ""
                ? t("Permissions for new threads in this project.")
                : t("Default permissions for new threads. Projects can override them.")
            }
            controlWidth={160}
            onReset={
              td().permissionMode !== "full" ? () => setTd({ permissionMode: "full" }) : undefined
            }
            resetLabel={t("Reset default permissions to default")}
          >
            <MiniSelect
              value={tdMixed("permissionMode") ? null : td().permissionMode}
              placeholder={t("Mixed")}
              options={(["supervised", "auto-edits", "auto", "full"] as PermissionMode[]).map((m) => ({
                value: m,
                label: t(PERMISSION_MODE_LABELS[m]),
              }))}
              accessibilityLabel={t("Default permissions")}
              onChange={(v) => setTd({ permissionMode: v as PermissionMode })}
            />
          </SettingRow>
          <SettingRow
            label={t("Workspace")}
            description={
              props.settingsScopeProject !== ""
                ? t("Where new threads in this project start.")
                : t("Where new threads start. Projects and their t3.json can override it.")
            }
            controlWidth={160}
            onReset={
              props.settingsScopeProject === "" && td().envMode !== "local"
                ? () => setTd({ envMode: "local" })
                : undefined
            }
            resetLabel={t("Reset default workspace to default")}
          >
            <MiniSelect
              value={tdMixed("envMode") ? null : td().envMode}
              placeholder={t("Mixed")}
              options={[
                { value: "local", label: t("Current checkout") },
                { value: "worktree", label: t("New worktree") },
              ]}
              accessibilityLabel={t("Default workspace")}
              onChange={(v) => setTd({ envMode: v === "worktree" ? "worktree" : "local" })}
            />
          </SettingRow>
        </View>
      </View>
      {props.settingsScopeProject === "" ? (
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("Snooze")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Snooze options")}
            description={t(
              "Choices in every snooze menu, listed soonest first. Weekdays mean the next one after today.",
            )}
            onReset={
              !sameSnoozePresets(td().snoozePresets) || tdMixed("snoozePresets")
                ? () =>
                    setTd({
                      snoozePresets: DEFAULT_SNOOZE_PRESETS.map((p) => ({ ...p })),
                    })
                : undefined
            }
            resetLabel={t("Reset snooze options to default")}
            preview={
              <View class="gap-1.5 pt-3 pb-2">
                {td().snoozePresets.map((preset, idx) => {
                  const derivedUnit =
                    preset.kind === "after"
                      ? preset.minutes % 1440 === 0
                        ? 1440
                        : preset.minutes % 60 === 0
                          ? 60
                          : 1
                      : 1;
                  const unitFactor = snoozeUnitByIdx()[idx] ?? derivedUnit;
                  const amount = preset.kind === "after" ? preset.minutes / unitFactor : 1;
                  const preview = snoozePreviews[idx]!;
                  return (
                    <View class="flex-row flex-wrap items-center gap-2">
                      <View style={{ width: 128 }}>
                        <MiniSelect
                          value={preset.kind === "after" ? "after" : preset.day}
                          options={snoozeWhenOptions}
                          accessibilityLabel={t("When")}
                          onChange={(v) => {
                            const next = withWhen(idx, preset, v);
                            if (next) setSnoozePreset(idx, next);
                          }}
                        />
                      </View>
                      {preset.kind === "after" ? (
                        <>
                          <View class="flex flex-row items-center w-32 h-8 rounded-md border border-border bg-background overflow-hidden">
                            <Button
                              class="w-7 h-8 items-center justify-center hover:bg-accent"
                              accessibilityLabel={t("Decrease amount")}
                              onPress={() =>
                                setSnoozePreset(idx, {
                                  kind: "after",
                                  minutes: Math.max(
                                    unitFactor,
                                    Math.min((amount - 1) * unitFactor, 43200),
                                  ),
                                })
                              }
                            >
                              <Icon name="minus" size={12} />
                            </Button>
                            <Input
                              value={String(amount)}
                              onChange={(e) => {
                                const n = Number(e.value);
                                if (Number.isInteger(n) && n >= 1) {
                                  setSnoozePreset(idx, {
                                    kind: "after",
                                    minutes: Math.min(n * unitFactor, 43200),
                                  });
                                }
                              }}
                              onBlur={() => sortSnoozePresets()}
                              accessibilityLabel={t("Amount")}
                              class="flex-1 min-w-0 h-8 text-center text-sm text-foreground bg-transparent"
                            />
                            <Button
                              class="w-7 h-8 items-center justify-center hover:bg-accent"
                              accessibilityLabel={t("Increase amount")}
                              onPress={() =>
                                setSnoozePreset(idx, {
                                  kind: "after",
                                  minutes: Math.min((amount + 1) * unitFactor, 43200),
                                })
                              }
                            >
                              <Icon name="plus" size={12} />
                            </Button>
                          </View>
                          <View style={{ width: 112 }}>
                            <MiniSelect
                              value={String(unitFactor)}
                              options={[1, 60, 1440].map((u) => ({
                                value: String(u),
                                label: unitLabel(u, amount),
                              }))}
                              accessibilityLabel={t("Unit")}
                              onChange={(v) => {
                                snoozeUnitByIdx.set({
                                  ...snoozeUnitByIdx(),
                                  [idx]: Number(v),
                                });
                                setSnoozePreset(idx, {
                                  kind: "after",
                                  minutes: Math.min(amount * Number(v), 43200),
                                });
                                sortSnoozePresets();
                              }}
                            />
                          </View>
                        </>
                      ) : (
                        <>
                          <Text class="text-xs text-muted-foreground">{t("at")}</Text>
                          <View style={{ width: 128 }}>
                            <DraftInput
                              value={preset.time}
                              onChange={(v) => {
                                if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
                                  setSnoozePreset(idx, { kind: "at", day: preset.day, time: v });
                                }
                              }}
                              placeholder="09:00"
                              accessibilityLabel={t("Time")}
                            />
                          </View>
                        </>
                      )}
                      <View class="flex-1" />
                      {preview.tone === "menu" ? (
                        <View class="flex-row items-center gap-2">
                          <Text class="text-xs text-foreground">{preview.label}</Text>
                          <Text class="text-xs tabular-nums text-muted-foreground">
                            {preview.when}
                          </Text>
                        </View>
                      ) : (
                        <Text class="text-xs text-muted-foreground">{preview.text}</Text>
                      )}
                      <Button
                        class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Remove snooze option %{number}", {
                          number: String(idx + 1),
                        })}
                        onPress={() => removeSnoozePreset(idx)}
                      >
                        <Icon name="x" size={14} />
                      </Button>
                    </View>
                  );
                })}
                <Text class="text-xs text-muted-foreground">
                  {snoozeMenuOrder.length === 0
                    ? t("Menus offer only Custom\u2026")
                    : t("Menu now: %{options}", { options: snoozeMenuOrder.join(" \u00b7 ") })}
                </Text>
                <View class="flex-row items-center">
                  <Button
                    class={
                      "h-8 px-2.5 flex-row items-center gap-1.5 rounded-md hover:bg-accent self-start" +
                      (td().snoozePresets.length >= 8 ? " opacity-50" : "")
                    }
                    accessibilityLabel={t("Add option")}
                    onPress={() => addSnoozePreset()}
                  >
                    <Icon name="plus" size={14} />
                    <Text class="text-sm text-foreground">{t("Add option")}</Text>
                  </Button>
                  {td().snoozePresets.length >= 8 ? (
                    <Text class="text-xs text-muted-foreground ml-2">
                      {t("Up to %{n} options", { n: "8" })}
                    </Text>
                  ) : null}
                </View>
              </View>
            }
          />
        </View>
      </View>
      
      ) : null}
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("Usage limits")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Resume after usage limits")}
            description={t(
              "Automatically resume threads when their usage limits reset. You can cancel auto-resume in each thread.",
            )}
          >
            <ScopedSettingsSwitch
              checked={td().autoResumeLimitedThreads}
              mixed={tdMixed("autoResumeLimitedThreads")}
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
            <ScopedSettingsSwitch
              checked={td().snoozeLimitedThreads}
              mixed={tdMixed("snoozeLimitedThreads")}
              label={t("Snooze until limits reset")}
              onChange={(v) => setTd({ snoozeLimitedThreads: v })}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("Auto-settle")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Auto-settle merged threads")}
            description={t(
              "Settle a thread when its pull request merges. Closed pull requests still settle automatically.",
            )}
            onReset={
              !td().sidebarAutoSettleOnMerge
                ? () => setTd({ sidebarAutoSettleOnMerge: true })
                : undefined
            }
            resetLabel={t("Reset auto-settle on merge to default")}
          >
            <ScopedSettingsSwitch
              checked={td().sidebarAutoSettleOnMerge}
              mixed={tdMixed("sidebarAutoSettleOnMerge")}
              label={t("Auto-settle merged threads")}
              onChange={(v) => setTd({ sidebarAutoSettleOnMerge: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Auto-settle inactive threads")}
            description={t("Sidebar threads with no activity for this long settle automatically.")}
            onReset={
              td().sidebarAutoSettleAfterDays !== 7
                ? () => setTd({ sidebarAutoSettleAfterDays: 7 })
                : undefined
            }
            resetLabel={t("Reset auto-settle to default")}
          >
            <ScopedSettingsSwitch
              checked={td().sidebarAutoSettleAfterDays !== null}
              mixed={tdMixed("sidebarAutoSettleAfterDays")}
              label={t("Auto-settle inactive threads")}
              onChange={(v) => setTd({ sidebarAutoSettleAfterDays: v ? 7 : null })}
            />
          </SettingRow>
          {td().sidebarAutoSettleAfterDays !== null ? (
            <SettingRow
              label={t("Days of inactivity before auto-settle")}
              description={t("Any new activity un-settles a thread automatically.")}
              controlWidth={96}
            >
              <Input
                value={
                  autoSettleDaysDraft() ??
                  (tdMixed("sidebarAutoSettleAfterDays")
                    ? ""
                    : String(td().sidebarAutoSettleAfterDays ?? 7))
                }
                placeholder={tdMixed("sidebarAutoSettleAfterDays") ? t("Mixed") : undefined}
                onChange={(e) => autoSettleDaysDraft.set(e.value)}
                onKeyPress={(e) => {
                  if (e.key === "escape" || e.key === "esc") autoSettleDaysDraft.set(null);
                }}
                onSubmit={() => commitAutoSettleDays()}
                onBlur={() => commitAutoSettleDays()}
                accessibilityLabel={t("Days of inactivity before auto-settle")}
                class="w-full h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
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
              <ScopedSettingsSwitch
                checked={td().sidebarAutoSettleKeepPullRequests}
                mixed={tdMixed("sidebarAutoSettleKeepPullRequests")}
                label={t("Keep threads with a PR")}
                onChange={(v) => setTd({ sidebarAutoSettleKeepPullRequests: v })}
              />
            </SettingRow>
          ) : null}
        </View>
      </View>
      <View class="gap-2.5">
        <View class="px-4">
          <Text class="text-base font-semibold text-foreground">{t("Text generation")}</Text>
        </View>
        <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
          <SettingRow
            first
            label={t("Text generation model")}
            description={t(
              "For thread titles and other generated text. Source control has its own setting. Text generators from Providers also appear here.",
            )}
            onReset={
              td().textGenerationModel !== null
                ? () => setTd({ textGenerationModel: null })
                : undefined
            }
            resetLabel={t("Reset text generation model to default")}
          >
            {textGenCatalog().providers.some((p) => p.id !== "replay" && p.models.length) ? (
              <View class="flex flex-col gap-1.5">
                <ModelSelect
                  catalog={textGenCatalog()}
                  value={tdMixed("textGenerationModel") ? null : td().textGenerationModel}
                  noneLabel={t("Use default")}
                  triggerLabel={tdMixed("textGenerationModel") ? t("Mixed") : undefined}
                  accessibilityLabel={t("Text generation model")}
                  onChange={(sel) => setTd({ textGenerationModel: sel })}
                />
                {tdMixed("textGenerationModel")
                  ? null
                  : effortControl(td().textGenerationModel, (sel) =>
                      setTd({ textGenerationModel: sel }),
                    )}
              </View>
            ) : (
              <Text class="text-sm text-muted-foreground">
                {t("No text generation providers available.")}
              </Text>
            )}
          </SettingRow>
                    <SettingRow
            label={t("Suggest next prompt")}
            description={t(
              "Show a predicted next message in the empty composer after a Claude or Codex turn. Tab uses it. Each is an extra cached request on your plan. Needs Codex 0.165+. Claude threads update on restart.",
            )}
            onReset={
              td().promptSuggestionsEnabled !== true
                ? () => setTd({ promptSuggestionsEnabled: true })
                : undefined
            }
            resetLabel={t("Reset suggest next prompt to default")}
          >
            <View class="flex-row justify-end">
              <Switch
                trackClass={SWITCH_TRACK}
                thumbClass={SWITCH_THUMB}
                checked={td().promptSuggestionsEnabled}
                accessibilityLabel={t("Suggest next prompt")}
                onChange={(e) => setTd({ promptSuggestionsEnabled: e.checked })}
              />
            </View>
          </SettingRow>
          <AdvancedSettings targetIds={["thread-title-instructions", "response-streaming"]}>
            <SettingRow
              label={t("Thread title instructions")}
              description={t("Appended to the prompt for new and regenerated thread titles.")}
              onReset={
                tdMixed("titleInstructions") || td().titleInstructions !== ""
                  ? () => setTd({ titleInstructions: "" })
                  : undefined
              }
              resetLabel={t("Reset thread title instructions to default")}
              preview={
                <View class="mt-3 pb-3.5" style={{ maxWidth: 672 }}>
                  <DraftMultilineInput
                    value={tdMixed("titleInstructions") ? "" : td().titleInstructions}
                    onChange={(v) => setTd({ titleInstructions: v })}
                    placeholder={
                      tdMixed("titleInstructions")
                        ? t("Mixed. Enter instructions to apply to all selected targets.")
                        : t("Keep titles to a few words. Lead with the main subject.")
                    }
                    accessibilityLabel={t("Thread title instructions")}
                  />
                </View>
              }
            />
            <SettingRow
              label={t("Response streaming")}
              description={
                tdMixed("responseStreamingMode")
                  ? t("The selected targets use different streaming modes.")
                  : t(
                      td().responseStreamingMode === "turn"
                        ? "Text appears once the agent finishes its turn."
                        : "Each paragraph or code block appears as soon as it is complete.",
                    )
              }
              controlWidth={224}
              onReset={
                td().responseStreamingMode !== "paragraph"
                  ? () => setTd({ responseStreamingMode: "paragraph" })
                  : undefined
              }
              resetLabel={t("Reset response streaming to default")}
            >
              <MiniSelect
                value={tdMixed("responseStreamingMode") ? null : td().responseStreamingMode}
                placeholder={t("Mixed")}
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
          </AdvancedSettings>
        </View>
      </View>
    </View>
  );
};

/**
 * Archived threads page (original ArchivedThreadsPanel): one virtualized
 * list, grouped by project with bot chats after the projects. Rows keep the
 * per-row Unarchive/Delete actions and the row menu.
 */
type ArchivedRow =
  | { kind: "group"; key: string; name: string }
  | { kind: "thread"; key: string; thread: Thread; first: boolean };

const renderArchivedList = () => {
  const rel = (ms: number) => formatRelativeElapsedLabel(ms);
  const sorted = (ts: Thread[]) =>
    [...ts].sort((a, b) => {
      const aw = a.archivedAt ?? a.createdAt ?? 0;
      const bw = b.archivedAt ?? b.createdAt ?? 0;
      if (bw !== aw) return bw - aw;
      return b.id.localeCompare(a.id);
    });
  const groups: { name: string; threads: Thread[] }[] = [];
  for (const p of props.projects) {
    const ts = sorted(props.threads.filter((x) => x.archived && x.projectId === p.id));
    if (ts.length) groups.push({ name: p.name, threads: ts });
  }
  const botGroups = new Map<string, Thread[]>();
  for (const x of props.threads) {
    if (!x.archived || !x.projectId.startsWith("bot:")) continue;
    if (props.projects.some((p) => p.id === x.projectId)) continue;
    const slug = x.projectId.slice(4);
    const arr = botGroups.get(slug) ?? [];
    arr.push(x);
    botGroups.set(slug, arr);
  }
  for (const [slug, ts] of botGroups) {
    groups.push({
      name: props.bots.find((b) => b.slug === slug)?.title ?? slug,
      threads: sorted(ts),
    });
  }
  const rows: ArchivedRow[] = [];
  groups.forEach((group, gi) => {
    rows.push({ kind: "group", key: "group:" + gi + ":" + group.name, name: group.name });
    group.threads.forEach((thread, idx) =>
      rows.push({ kind: "thread", key: "thread:" + thread.id, thread, first: idx === 0 }),
    );
  });
  const scheme = props.settings.mode === "system" ? colorScheme() : props.settings.mode;
  return (
    <List
      class="flex-1"
      testID="archived-threads"
      each={rows}
      keyExtractor={(row: ArchivedRow) => row.key}
      contentClass="w-full max-w-[896px] self-center px-6 pt-6 pb-12 gap-2"
      empty={
        <View class="border border-border rounded-lg px-4 py-4 gap-0.5">
          <Text class="text-sm font-medium text-foreground">{t("No archived threads")}</Text>
          <Text class="text-xs text-muted-foreground">
            {t("Archived threads will appear here.")}
          </Text>
        </View>
      }
    >
      {(row) => {
        const value = row();
        if (value.kind === "group") {
          const mono = projectMonogramStyle(value.name, scheme);
          return (
            <View class="flex-row items-center gap-2 pt-3 pb-1">
              <View
                class="size-5 shrink-0 items-center justify-center rounded"
                style={{ backgroundColor: mono.bg }}
              >
                <Text class="text-[10px] font-semibold" style={{ color: mono.fg }}>
                  {mono.text}
                </Text>
              </View>
              <Text class="text-base font-semibold text-foreground">{value.name}</Text>
            </View>
          );
        }
        const x = value.thread;
        const archMs = x.archivedAt ?? x.createdAt;
        const createdMs = x.createdAt ?? x.archivedAt;
        const desc =
          archMs && createdMs
            ? t("Archived %{when}", { when: rel(archMs) }) +
              " " +
              "·" +
              " " +
              t("Created %{when}", { when: rel(createdMs) })
            : x.updatedAt;
        return (
          <View
            class={
              "flex-row items-center gap-2 px-4 py-3 border border-border rounded-lg " +
              (value.first ? "" : "mt-1")
            }
          >
            <View
              class="flex-1 gap-0.5 min-w-0"
              onContextMenu={(e) => {
                void DesktopMenu.popup(
                  [
                    { label: t("Unarchive"), onSelect: () => props.onUnarchiveThread(x.id) },
                    {
                      label: t("Delete"),
                      destructive: true,
                      onSelect: () => props.onDeleteThread(x.id),
                    },
                  ],
                  e.pagePosition,
                );
              }}
            >
              <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
                {x.title}
              </Text>
              <Text class="text-xs text-muted-foreground">{desc}</Text>
            </View>
            <Button
              testID={"unarchive-" + x.id}
              class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Unarchive %{title}", { title: x.title })}
              onPress={() => props.onUnarchiveThread(x.id)}
            >
              <Icon name="archive-restore" size={15} />
            </Button>
            <Button
              testID={"delete-archived-" + x.id}
              class="size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Delete %{title}", { title: x.title })}
              onPress={() => props.onDeleteThread(x.id)}
            >
              <Icon name="trash-2" size={15} color="#dc2626" />
            </Button>
          </View>
        );
      }}
    </List>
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
    for (const p of textGenCatalog().providers) {
      if (p.id === "replay") continue;
      const m = p.models[0];
      if (m) return { providerID: p.id, modelID: m.id, label: m.label };
    }
    return null;
  };
  // Repositories (original ProjectDefaultsSettings category="source-control"):
  // the scope-picked project's record, or the global "__all" record.
  const repoProject = props.settingsScopeProject;
  const repoKey = repoProject || "__all";
  const repoRec = (): ProjectDefaults =>
    props.projectSettings[repoKey] ?? defaultProjectDefaults();
  const setRepo = (patch: Partial<ProjectDefaults>) => props.onProjectChange(repoKey, patch);
  const gitHint = t(
    "Install Git from https://git-scm.com/downloads or with your package manager.",
  );
  const providerHint = (kind: string) =>
    kind === "github"
      ? t(
          "Install the GitHub command-line tool (`gh`) via https://cli.github.com/ or your package manager (for example `brew install gh`).",
        )
      : kind === "gitlab"
        ? t(
            "Install the GitLab command-line tool (`glab`) from https://gitlab.com/gitlab-org/cli or your package manager (for example `brew install glab`).",
          )
        : "";
  const providerSummary = (sp: (typeof SOURCE_CONTROL_PROVIDERS)[number]) => {
    if (!sp.bin) return t("Not checked");
    const pr = scProbes()[sp.kind];
    if (!pr) return "";
    if (!pr.path)
      return t("Not available on this server: %{hint}", { hint: providerHint(sp.kind) });
    if (pr.authenticated)
      return pr.authDetail ? t("Authenticated") + " · " + pr.authDetail : t("Authenticated");
    if (pr.authenticated === false)
      return t(
        "%{label} is not authenticated on this server. Sign in or configure credentials using the %{bin} tool on the server host to enable change request features.",
        { label: sp.label, bin: sp.bin },
      );
    return t("Could not verify %{label}. %{detail}", {
      label: sp.label,
      detail: pr.authDetail ?? providerHint(sp.kind),
    });
  };
  const mixedStyleMode = props.settingsMixed["sourceControl.writingStyleMode"] === true;
  const mixedStyleCustom = props.settingsMixed["sourceControl.writingStyleCustom"] === true;
  const mixedReviewGuideModel =
    props.settingsMixed["sourceControl.reviewGuideModel"] === true;
  const mixedReviewGuideInstructions =
    props.settingsMixed["sourceControl.reviewGuideInstructions"] === true;
  const mixedTemplates =
    props.settingsMixed["sourceControl.followChangeRequestTemplates"] === true;
  const mixedWriterModel = props.settingsMixed["sourceControl.writerModel"] === true;
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Repositories")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Automatically pull")}
            description={
              repoProject
                ? t(
                    "Keeps this project's default branch current when the checkout has no local changes or commits.",
                  )
                : t(
                    "Keeps the default branch current when the checkout has no local changes or commits. Projects can override it.",
                  )
            }
            onReset={
              repoRec().autoPull ? () => setRepo({ autoPull: false }) : undefined
            }
            resetLabel={t("Reset default automatic pull to default")}
          >
            <SettingsSwitch
              checked={repoRec().autoPull}
              label={t("Default automatic pull")}
              onChange={(v) => setRepo({ autoPull: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Remove agent credits when merging")}
            description={t(
              "Remove recognized agent credit lines from merge and squash messages on hosts that support it, keeping human co-authors. Includes auto-merge. Excludes merge queues, stack merges, and existing commits.",
            )}
            onReset={
              repoRec().removeAgentCredits
                ? () => setRepo({ removeAgentCredits: false })
                : undefined
            }
            resetLabel={t("Reset agent credit removal to default")}
          >
            <SettingsSwitch
              checked={repoRec().removeAgentCredits}
              label={t("Remove agent credits when merging")}
              onChange={(v) => setRepo({ removeAgentCredits: v })}
            />
          </SettingRow>
          <SettingRow
            label={t("Default pull request merge method")}
            description={
              repoProject
                ? t("Pull requests in this project start with this method.")
                : t(
                    "Pull requests start with this method. Last selected reuses whatever you chose most recently on this device.",
                  )
            }
            onReset={
              repoRec().prMergeMethod !== null
                ? () => setRepo({ prMergeMethod: null })
                : undefined
            }
            resetLabel={t("Reset default merge method to default")}
          >
            <MiniSelect
              value={repoRec().prMergeMethod ?? "__last"}
              options={[
                { value: "__last", label: t("Last selected") },
                { value: "merge", label: t("Merge") },
                { value: "squash", label: t("Squash and merge") },
                { value: "rebase", label: t("Rebase and merge") },
              ]}
              accessibilityLabel={t("Default pull request merge method")}
              onChange={(v) =>
                setRepo({
                  prMergeMethod:
                    v === "merge" || v === "squash" || v === "rebase" ? v : null,
                })
              }
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-base font-semibold text-foreground">
            {t("Version Control")}
          </Text>
          <Button
            class="size-8 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Rescan server environment")}
            tooltip={t("Rescan Git and hosting integrations")}
            onPress={() => scProbes.set({})}
          >
            <Icon name="rotate-cw" size={14} />
          </Button>
        </View>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Git")}
            description={
              !scProbes()["git"]
                ? ""
                : scProbes()["git"]!.path
                  ? t("Available")
                  : t("Not available on this server: %{hint}", { hint: gitHint })
            }
          >
            <SettingsSwitch
              checked={scProbes()["git"]?.path != null}
              label={t("Git availability")}
              onChange={() => {}}
            />
          </SettingRow>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">
          {t("Source control providers")}
        </Text>
        <View class="border border-border rounded-lg px-4">
          {SOURCE_CONTROL_PROVIDERS.map((sp, idx) => (
            <SettingRow first={idx === 0} label={sp.label} description={providerSummary(sp)}>
              <ScopedSettingsSwitch
                checked={isSourceControlProviderOffered(props.sourceControl.offeredProviders, sp.kind)}
                mixed={props.settingsMixed["sourceControl.offeredProviders"] === true}
                label={t("Offer %{label} when adding or publishing a project", {
                  label: sp.label,
                })}
                onChange={(v) =>
                  setSc({ offeredProviders: { ...props.sourceControl.offeredProviders, [sp.kind]: v } })
                }
              />
            </SettingRow>
          ))}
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
            onReset={
              mixedStyleMode ||
              mixedStyleCustom ||
              props.sourceControl.writingStyleMode !== "repo_conventions" ||
              props.sourceControl.writingStyleCustom !== ""
                ? () => setSc({ writingStyleMode: "repo_conventions", writingStyleCustom: "" })
                : undefined
            }
            resetLabel={t("Reset commit and pull request writing to default")}
            preview={
              props.sourceControl.writingStyleMode === "custom" ? (
                <View class="mt-3 pb-3.5" style={{ maxWidth: 672 }}>
                  <DraftMultilineInput
                    value={mixedStyleCustom ? "" : props.sourceControl.writingStyleCustom}
                    placeholder={
                      mixedStyleCustom
                        ? t("Mixed. Enter instructions to apply to all selected targets.")
                        : t(
                            "Keep commit subjects under 60 characters. Keep pull request descriptions short and plain.",
                          )
                    }
                    onChange={(v) => setSc({ writingStyleCustom: v })}
                    accessibilityLabel={t("Custom commit and pull request instructions")}
                  />
                </View>
              ) : undefined
            }
          >
            <MiniSelect
              value={mixedStyleMode ? null : props.sourceControl.writingStyleMode}
              placeholder={t("Mixed")}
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
          <SettingRow
            label={t("Review guides")}
            description={t(
              "Add a Guide tab to pull requests. An agent explains the changes and points out decisions that need review.",
            )}
          >
            <ScopedSettingsSwitch
              checked={props.sourceControl.reviewGuidesEnabled}
              mixed={props.settingsMixed["sourceControl.reviewGuidesEnabled"] === true}
              label={t("Review guides")}
              onChange={(v) => setSc({ reviewGuidesEnabled: v })}
            />
          </SettingRow>
          {props.sourceControl.reviewGuidesEnabled || mixedReviewGuideModel ? (
            <>
              <SettingRow
                label={t("Review guide model")}
                description={t(
                  "Must be a coding agent: it reads the pull request over many steps. Off uses the writer model, or Codex or Claude if that model is a text generator.",
                )}
              >
                <View class="flex-row items-center gap-2 justify-end">
                  {props.sourceControl.reviewGuideModel ? (
                    <ModelSelect
                      catalog={textGenCatalog()}
                      value={
                        mixedReviewGuideModel ? null : props.sourceControl.reviewGuideModel
                      }
                      triggerLabel={mixedReviewGuideModel ? t("Mixed") : undefined}
                      accessibilityLabel={t("Review guide model")}
                      onChange={(sel) => setSc({ reviewGuideModel: sel ?? firstSelection() })}
                    />
                  ) : null}
                  <ScopedSettingsSwitch
                    checked={props.sourceControl.reviewGuideModel !== null}
                    mixed={mixedReviewGuideModel}
                    label={t("Use a separate review guide model")}
                    onChange={(v) => setSc({ reviewGuideModel: v ? firstSelection() : null })}
                  />
                </View>
              </SettingRow>
              <SettingRow
                label={t("Review guide instructions")}
                description={t(
                  "Your preferences for review guides: what to show first, dwell on, or skip. The guide's format and coverage stay the same.",
                )}
                onReset={
                  mixedReviewGuideInstructions || props.sourceControl.reviewGuideInstructions !== ""
                    ? () => setSc({ reviewGuideInstructions: "" })
                    : undefined
                }
                resetLabel={t("Reset review guide instructions to default")}
                preview={
                  <View class="mt-3 pb-3.5" style={{ maxWidth: 672 }}>
                    <DraftMultilineInput
                      value={
                        mixedReviewGuideInstructions
                          ? ""
                          : props.sourceControl.reviewGuideInstructions
                      }
                      placeholder={
                        mixedReviewGuideInstructions
                          ? t("Mixed. Enter instructions to apply to all selected targets.")
                          : t(
                              "Show service interfaces before implementations. Skip test files unless they change behavior. Keep summaries to two sentences.",
                            )
                      }
                      onChange={(v) => setSc({ reviewGuideInstructions: v })}
                      accessibilityLabel={t("Review guide instructions")}
                    />
                  </View>
                }
              >
                <View />
              </SettingRow>
            </>
          ) : null}
          <AdvancedSettings targetIds={["follow-change-request-templates", "source-control-writing-style", "review-guide-model", "review-guide-instructions"]}>
            <View>
              <SettingRow
                label={t("Follow pull request templates")}
                description={t("Use the repository's pull request template when it has one.")}
                onReset={
                  mixedTemplates || !props.sourceControl.followChangeRequestTemplates
                    ? () => setSc({ followChangeRequestTemplates: true })
                    : undefined
                }
                resetLabel={t("Reset pull request templates to default")}
              >
                <ScopedSettingsSwitch
                  checked={props.sourceControl.followChangeRequestTemplates}
                  mixed={mixedTemplates}
                  label={t("Follow pull request templates")}
                  onChange={(v) => setSc({ followChangeRequestTemplates: v })}
                />
              </SettingRow>
              <SettingRow
                label={t("Source control writer model")}
                description={t(
                  "Model for commit messages, pull request text, and branch or bookmark names. When disabled, use the text generation model configured for this environment.",
                )}
              >
                <View class="flex-row items-center gap-2 justify-end">
                  {props.sourceControl.writerModel ? (
                    <ModelSelect
                      catalog={textGenCatalog()}
                      value={mixedWriterModel ? null : props.sourceControl.writerModel}
                      triggerLabel={mixedWriterModel ? t("Mixed") : undefined}
                      accessibilityLabel={t("Source control writer model")}
                      onChange={(sel) => setSc({ writerModel: sel ?? firstSelection() })}
                    />
                  ) : null}
                  <ScopedSettingsSwitch
                    checked={props.sourceControl.writerModel !== null}
                    mixed={mixedWriterModel}
                    label={t("Use a separate source control writer model")}
                    onChange={(v) => setSc({ writerModel: v ? firstSelection() : null })}
                  />
                </View>
              </SettingRow>
            </View>
          </AdvancedSettings>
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
  const scopeProject = props.settingsScopeProject;
  const projectCleanupRec = (): ProjectDefaults =>
    scopeProject
      ? (props.projectSettings[scopeProject] ?? defaultProjectDefaults())
      : defaultProjectDefaults();
  const setProjectCleanup = (patch: Partial<ProjectDefaults>) => {
    if (scopeProject) props.onProjectChange(scopeProject, patch);
  };
  const mixedMode = props.settingsMixed["worktree.branchNamingMode"] === true;
  const mixedPrefix = props.settingsMixed["worktree.branchNamePrefix"] === true;
  const mixedInstructions =
    props.settingsMixed["worktree.branchNameInstructions"] === true;
  return (
    <View class="gap-6">
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Creation")}</Text>
        <View class="border border-border rounded-lg px-4">
          {scopeProject ? null : (
            <SettingRow
              first
              label={t("Worktree location")}
              description={t(
                "Folder where new worktrees are created, on any drive, such as D:\\worktrees or ~/worktrees. Existing worktrees stay where they are. Leave empty to use the T3 home folder.",
              )}
              onReset={
                props.settingsMixed["worktree.worktreesDirectory"] ||
                props.worktree.worktreesDirectory !== ""
                  ? () => setWt({ worktreesDirectory: "" })
                  : undefined
              }
              resetLabel={t("Reset worktree location to default")}
            >
              <DraftInput
                value={props.settingsMixed["worktree.worktreesDirectory"] ? "" : props.worktree.worktreesDirectory}
                onChange={(v) =>
                  setWt({
                    worktreesDirectory: resolvePastedPath(
                      props.worktree.worktreesDirectory,
                      v,
                    ),
                  })
                }
                accessibilityLabel={t("Worktree location")}
                placeholder={props.settingsMixed["worktree.worktreesDirectory"] ? t("Mixed") : t("Default")}
              />
            </SettingRow>
          )}
          <SettingRow
            first={scopeProject !== ""}
            label={t("Start new worktrees from remote by default")}
            description={t(
              "Uses the latest commit of the base branch’s tracked remote branch, even if its name differs. Otherwise uses the same-named branch on origin. Uses your local branch if that remote branch is missing.",
            )}
            onReset={
              props.worktree.startFromOrigin !== true
                ? () => setWt({ startFromOrigin: true })
                : undefined
            }
            resetLabel={t("Reset new worktrees start from remote to default")}
          >
            <ScopedSettingsSwitch
              checked={props.worktree.startFromOrigin}
              mixed={props.settingsMixed["worktree.startFromOrigin"] === true}
              label={t("Start new worktrees from remote by default")}
              onChange={(v) => setWt({ startFromOrigin: v })}
            />
          </SettingRow>
          <AdvancedSettings targetIds={["worktree-submodules"]}>
            <View>
              <SettingRow
                label={t("Worktree submodules")}
                description={
                  scopeProject
                    ? t("How new worktrees in this project populate git submodules.")
                    : t(
                        "How new worktrees populate git submodules. Projects and their t3.json can override it.",
                      )
                }
                onReset={
                  !scopeProject && props.worktree.submodules !== null
                    ? () => setWt({ submodules: null })
                    : undefined
                }
                resetLabel={t("Reset worktree submodules to default")}
              >
                <MiniSelect
                  value={
                    props.settingsMixed["worktree.submodules"]
                      ? null
                      : (props.worktree.submodules ?? "__inherit")
                  }
                  placeholder={t("Mixed")}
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
          </AdvancedSettings>
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Branches")}</Text>
        <View class="border border-border rounded-lg px-4">
          <SettingRow
            first
            label={t("Worktree branch naming")}
            description={
              t("Choose how new worktree branches are named from your first message.") +
              (!mixedMode && props.worktree.branchNamingMode === "semantic"
                ? " " +
                  t(
                    "The model chooses a prefix that describes the work, such as feat/add-search, fix/login-timeout, or refactor/auth.",
                  )
                : "")
            }
            onReset={
              mixedMode || props.worktree.branchNamingMode !== "static"
                ? () => setWt({ branchNamingMode: "static" })
                : undefined
            }
            resetLabel={t("Reset branch naming to default")}
          >
            <MiniSelect
              value={mixedMode ? null : props.worktree.branchNamingMode}
              placeholder={t("Mixed")}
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
          {!mixedMode && props.worktree.branchNamingMode === "static" ? (
            <SettingRow
              label={t("Branch prefix")}
              description={t(
                "For example, t3 or t3/ produces t3/add-search. Leave empty for no prefix.",
              )}
              onReset={
                mixedPrefix || props.worktree.branchNamePrefix !== "t3"
                  ? () => setWt({ branchNamePrefix: "t3" })
                  : undefined
              }
              resetLabel={t("Reset branch prefix to default")}
            >
              <DraftInput
                value={mixedPrefix ? "" : props.worktree.branchNamePrefix}
                placeholder={mixedPrefix ? t("Mixed") : t("No prefix")}
                onChange={(v) => setWt({ branchNamePrefix: v })}
                accessibilityLabel={t("Branch prefix")}
              />
            </SettingRow>
          ) : null}
          {!mixedMode && props.worktree.branchNamingMode === "custom" ? (
            <SettingRow
              label={t("Branch naming instructions")}
              description={t(
                "Appended to the naming prompt. The model returns the complete branch name; no prefix or suffix is added.",
              )}
              onReset={
                mixedInstructions || props.worktree.branchNameInstructions !== ""
                  ? () => setWt({ branchNameInstructions: "" })
                  : undefined
              }
              resetLabel={t("Reset branch naming instructions to default")}
              preview={
                <View class="mt-3 pb-3.5" style={{ maxWidth: 672 }}>
                  <DraftMultilineInput
                    value={mixedInstructions ? "" : props.worktree.branchNameInstructions}
                    placeholder={
                      mixedInstructions
                        ? t("Mixed. Enter instructions to apply to all selected targets.")
                        : t("Use julius/ followed by the issue ID and a short description.")
                    }
                    onChange={(v) => setWt({ branchNameInstructions: v })}
                    accessibilityLabel={t("Branch naming instructions")}
                  />
                </View>
              }
            >
              <View />
            </SettingRow>
          ) : null}
        </View>
      </View>
      <View class="gap-3">
        <Text class="text-base font-semibold text-foreground">{t("Cleanup")}</Text>
        {scopeProject ? (
          <View class="gap-3">
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={t("Automatic worktree cleanup")}
                description={
                  projectCleanupRec().worktreeCleanupMode === "off"
                    ? t("Keep this project's worktrees until you delete them manually.")
                    : projectCleanupRec().worktreeCleanupMode === "custom"
                      ? t("Use these rules for this project.")
                      : t("Use each machine's worktree cleanup settings.")
                }
              >
                <MiniSelect
                  value={projectCleanupRec().worktreeCleanupMode}
                  options={[
                    { value: "inherit", label: t("Inherit") },
                    { value: "off", label: t("Off") },
                    { value: "custom", label: t("Custom") },
                  ]}
                  accessibilityLabel={t("Automatic worktree cleanup")}
                  onChange={(v) =>
                    setProjectCleanup({
                      worktreeCleanupMode:
                        v === "off" || v === "custom" ? v : "inherit",
                    })
                  }
                />
              </SettingRow>
            </View>
            {projectCleanupRec().worktreeCleanupMode === "custom"
              ? cleanupRows(
                  projectCleanupRec().worktreeCleanupRules,
                  (patch) =>
                    setProjectCleanup({
                      worktreeCleanupRules: {
                        ...projectCleanupRec().worktreeCleanupRules,
                        ...patch,
                      },
                    }),
                  false,
                )
              : null}
          </View>
        ) : (
          <View class="gap-3">
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={t("Automatic worktree cleanup")}
                description={
                  props.settingsMixed["worktree.cleanup"]
                    ? t("Cleanup rules differ across environments.")
                    : props.worktree.cleanupMode === "off"
                      ? t("Keep worktrees until you delete them manually.")
                      : t("Use these cleanup rules on every environment.")
                }
              >
                <MiniSelect
                  value={
                    props.settingsMixed["worktree.cleanup"]
                      ? null
                      : (props.worktree.cleanupMode ?? "inherit")
                  }
                  placeholder={t("Mixed")}
                  options={[
                    { value: "inherit", label: t("Inherit") },
                    { value: "off", label: t("Off") },
                    { value: "custom", label: t("Custom") },
                  ]}
                  accessibilityLabel={t("Automatic worktree cleanup")}
                  onChange={(v) =>
                    setWt({ cleanupMode: v === "off" ? "off" : v === "custom" ? "custom" : null })
                  }
                />
              </SettingRow>
            </View>
            {!props.settingsMixed["worktree.cleanup"] && props.worktree.cleanupMode !== "off"
              ? cleanupRows(
                  props.worktree.cleanup,
                  (patch) => setWt({ cleanup: { ...props.worktree.cleanup, ...patch } }),
                  true,
                )
              : null}
          </View>
        )}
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
// The page follows the settings-shell scope bar (one picker, like the
// original SettingsScopeSentence): selecting a project above — or a list
// row below, which writes the same scope — drives this page's detail.
effect(() => {
  if (section() !== "projects") return;
  if (projId() !== props.settingsScopeProject) {
    projId.set(props.settingsScopeProject);
  }
});
const iconPickerOpen = signal(false);
const iconPickerMode = signal<"lucide" | "monogram">("lucide");
const iconPickerName = signal("terminal");
const iconPickerText = signal("");
const iconPickerColor = signal<ProjectIconColor>("gray");
const iconPickerQuery = signal("");
const actionFormOpen = signal(false);
const actionEditId = signal<string | null>(null);
const actionNameDraft = signal("");
const actionCmdDraft = signal("");
const actionIconDraft = signal<ProjectActionIcon>("play");
const actionSetupDraft = signal(false);
const actionWaitDraft = signal(false);
const actionSettleRunDraft = signal(false);
const actionSettleStopDraft = signal(false);
const actionPreviewUrlDraft = signal("");
const actionAutoPreviewDraft = signal(false);
const actionShortcutDraft = signal("");
const actionDraftError = signal<string | null>(null);
const projAddOpen = signal(false);
const projPathDraft = signal("");
const projNameDraft = signal("");
const projEnvDraft = signal<string>(LOCAL_ENVIRONMENT_ID);
const projAddError = signal("");
const projRemoteList = signal<{ loading: boolean; error: string; dir: string; entries: RemoteDirEntry[] }>({ loading: false, error: "", dir: "", entries: [] });
const t3ScriptsByProject = signal<Record<string, Omit<ProjectAction, "id">[]>>({});
const scProbes = signal<Record<string, ProviderProbe>>({});
effect(() => {
  if (section() !== "projects") return;
  const target = props.projects.find((p) => p.id === projId());
  if (!target || !target.path || target.id in t3ScriptsByProject()) return;
  const targetId = target.id;
  const t3Env =
    target.envId && target.envId !== LOCAL_ENVIRONMENT_ID
      ? props.environments.find((e) => e.id === target.envId)
      : undefined;
  void loadT3ProjectScripts(target.path, t3Env)
    .then((scripts) => {
      t3ScriptsByProject.set({ ...t3ScriptsByProject(), [targetId]: scripts });
    })
    .catch(() => {
      t3ScriptsByProject.set({ ...t3ScriptsByProject(), [targetId]: [] });
    });
});
effect(() => {
  if (section() !== "source-control") return;
  for (const kind of ["git", "github", "gitlab"]) {
    if (scProbes()[kind]) continue;
    void probeProviderBinary(kind, kind === "git" ? "git" : "", [])
      .then((pr) => scProbes.set({ ...scProbes(), [kind]: pr }))
      .catch(() =>
        scProbes.set({
          ...scProbes(),
          [kind]: { path: null, version: null, authenticated: null, authDetail: null },
        }),
      );
  }
});
const scopeKey = () => projId() || "__all";
const pd = (): ProjectDefaults =>
  props.projectSettings[scopeKey()] ?? defaultProjectDefaults();
const setPd = (patch: Partial<ProjectDefaults>) =>
  props.onProjectChange(scopeKey(), patch);
const automaticCatalogModel = (): ModelSelection | null => {
  const catalog = props.catalog;
  if (!catalog) return null;
  for (const pid of catalog.connected) {
    const provider = catalog.providers.find((p) => p.id === pid);
    if (!provider?.models.length) continue;
    const entry =
      provider.models.find((m) => m.id === catalog.defaults[pid]) ?? provider.models[0];
    if (entry) {
      return { providerID: provider.id, modelID: entry.id, label: entry.label };
    }
  }
  return null;
};
const effectiveModel = () =>
  pd().model ?? props.threadDefaults.model ?? automaticCatalogModel();
const effectiveModelEntry = () => {
  const m = effectiveModel();
  if (!m) return null;
  return (
    props.catalog?.providers
      .find((p) => p.id === m.providerID)
      ?.models.find((x) => x.id === m.modelID) ?? null
  );
};
const resolvedEffort = () => {
  const entry = effectiveModelEntry();
  if (!entry?.efforts?.length) return null;
  const m = effectiveModel();
  if (m?.effort && m.effort !== "default") return m.effort;
  const desc = entry.descriptors?.find((d) => d.id === "effort");
  if (typeof desc?.currentValue === "string" && desc.currentValue) {
    return desc.currentValue;
  }
  return entry.efforts.find((e) => e !== "default") ?? entry.efforts[0];
};
const effortLabelOf = (e?: string | null) =>
  !e || e === "default" ? t("Default") : e.charAt(0).toUpperCase() + e.slice(1);
const resetActionForm = () => {
  actionFormOpen.set(false);
  actionEditId.set(null);
  actionNameDraft.set("");
  actionCmdDraft.set("");
  actionIconDraft.set("play");
  actionSetupDraft.set(false);
  actionWaitDraft.set(false);
  actionSettleRunDraft.set(false);
  actionSettleStopDraft.set(false);
  actionPreviewUrlDraft.set("");
  actionAutoPreviewDraft.set(false);
  actionShortcutDraft.set("");
  actionDraftError.set(null);
};
const saveActionDraft = () => {
  const name = actionNameDraft().trim();
  const command = actionCmdDraft().trim();
  if (!name || !command) {
    actionDraftError.set(t("Action name and command are required."));
    return;
  }
  const previewUrl = actionPreviewUrlDraft().trim();
  const keybinding = actionShortcutDraft().trim();
  const editId = actionEditId();
  const saved: ProjectAction = {
    id: editId ?? `a-${Date.now()}`,
    name,
    command,
    icon: actionIconDraft(),
    ...(actionSetupDraft() ? { runOnWorktreeCreate: true } : {}),
    ...(actionSetupDraft() && actionWaitDraft() ? { waitForSetup: true } : {}),
    ...(actionSettleRunDraft() ? { runOnSettle: true } : {}),
    ...(actionSettleStopDraft() ? { stopOnSettle: true } : {}),
    ...(keybinding ? { keybinding } : {}),
    ...(previewUrl ? { previewUrl } : {}),
    ...(previewUrl && actionAutoPreviewDraft() ? { autoOpenPreview: true } : {}),
  };
  const exists = editId !== null && pd().actions.some((x) => x.id === editId);
  setPd({
    actions: exists
      ? pd().actions.map((x) => (x.id === saved.id ? saved : x))
      : [...pd().actions, saved],
  });
  resetActionForm();
};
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
    <AdvancedSettings targetIds={["storage-worktrees", "storage-worktree-keep-when"]}>
      <View>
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
    </AdvancedSettings>
  </View>
);
const submodulesOptions = (allowInherit: boolean) => [
  ...(allowInherit ? [{ value: "__inherit", label: t("Inherit") }] : []),
  { value: "recursive", label: t("Recursive") },
  { value: "top-level", label: t("Top level only") },
  { value: "none", label: t("Skip") },
];
const PROJECT_ICON_COLOR_LABELS: Record<ProjectIconColor, TranslationKey> = {
  gray: "Gray", red: "Red", orange: "Orange", amber: "Amber", yellow: "Yellow",
  lime: "Lime", green: "Green", emerald: "Emerald", teal: "Teal", cyan: "Cyan",
  sky: "Sky", blue: "Blue", indigo: "Indigo", violet: "Violet", purple: "Purple",
  fuchsia: "Fuchsia", pink: "Pink", rose: "Rose",
};
const projectIconPickerLabel = (name: string) =>
  name.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
const ACTION_ICON_OPTIONS: { icon: ProjectActionIcon; label: TranslationKey }[] = [
  { icon: "play", label: "Play" },
  { icon: "test", label: "Test" },
  { icon: "lint", label: "Lint" },
  { icon: "configure", label: "Configure" },
  { icon: "build", label: "Build" },
  { icon: "debug", label: "Debug" },
];
const renderProjects = () => {
  const importableScripts = () => {
    const scripts = t3ScriptsByProject()[projId()] ?? [];
    const existing = pd().actions;
    return scripts.filter(
      (s) =>
        !existing.some(
          (a) =>
            a.command.trim() === s.command.trim() ||
            a.name.trim().toLowerCase() === s.name.trim().toLowerCase(),
        ),
    );
  };
  const openNewActionForm = () => {
    resetActionForm();
    actionFormOpen.set(true);
  };
  const openEditActionForm = (a: ProjectAction) => {
    actionEditId.set(a.id);
    actionNameDraft.set(a.name);
    actionCmdDraft.set(a.command);
    actionIconDraft.set(a.icon ?? "play");
    actionSetupDraft.set(a.runOnWorktreeCreate === true);
    actionWaitDraft.set(a.waitForSetup === true);
    actionSettleRunDraft.set(a.runOnSettle === true);
    actionSettleStopDraft.set(a.stopOnSettle === true);
    actionPreviewUrlDraft.set(a.previewUrl ?? "");
    actionAutoPreviewDraft.set(a.autoOpenPreview === true);
    actionShortcutDraft.set(a.keybinding ?? "");
    actionDraftError.set(null);
    actionFormOpen.set(true);
  };
  const importScript = (script: Omit<ProjectAction, "id">, idx: number) => {
    const id = `a-${Date.now()}-${idx}`;
    setPd({ actions: [...pd().actions, { id, ...script }] });
  };
  const activeScheme = (): "light" | "dark" =>
    props.settings.mode === "system" ? colorScheme() : props.settings.mode;
  const selectedProject = () => props.projects.find((p) => p.id === projId()) ?? null;
  const renderMonogram = (name: string, size: "sm" | "md" | "lg") => {
    const st = projectMonogramStyle(name, activeScheme());
    const boxClass =
      size === "lg"
        ? "size-6 rounded-md items-center justify-center shrink-0"
        : size === "md"
          ? "size-5 rounded items-center justify-center shrink-0"
          : "size-4 rounded items-center justify-center shrink-0";
    const textClass =
      size === "lg"
        ? "text-[11px] font-semibold"
        : size === "md"
          ? "text-[10px] font-semibold"
          : "text-[9px] font-semibold";
    return (
      <View class={boxClass} style={{ backgroundColor: st.bg }}>
        <Text class={textClass} style={{ color: st.fg }}>
          {st.text}
        </Text>
      </View>
    );
  };
  const checkoutEnvLabel = () => {
    const p = selectedProject();
    const env = p?.envId
      ? props.environments.find((e) => e.id === p.envId)
      : undefined;
    return env?.label ?? t("Local");
  };
  const importEnvLabel = () => {
    const env =
      props.settingsScopeEnv && props.settingsScopeEnv !== "all"
        ? props.environments.find((e) => e.id === props.settingsScopeEnv)
        : (props.environments.find((e) => e.id === LOCAL_ENVIRONMENT_ID) ??
          props.environments[0]);
    return env?.label ?? t("Local");
  };
  const renderProjectBadge = (
    project: { name: string; icon?: ProjectIconOverride | null },
    size: "sm" | "md" | "lg",
  ) => {
    const icon = project.icon;
    const boxClass =
      size === "lg"
        ? "size-6 rounded-md items-center justify-center shrink-0"
        : size === "md"
          ? "size-5 rounded items-center justify-center shrink-0"
          : "size-4 rounded items-center justify-center shrink-0";
    const textClass =
      size === "lg"
        ? "text-[11px] font-semibold"
        : size === "md"
          ? "text-[10px] font-semibold"
          : "text-[9px] font-semibold";
    if (icon?.kind === "lucide" && icon.name) {
      const hex = projectIconColorHex(icon.color);
      return (
        <View class={boxClass} style={{ backgroundColor: hex + "24" }}>
          <Icon
            name={icon.name}
            size={size === "lg" ? 16 : size === "md" ? 14 : 11}
            color={hex}
            scheme={activeScheme()}
          />
        </View>
      );
    }
    if (icon?.kind === "monogram" && icon.text) {
      const hex = projectIconColorHex(icon.color);
      return (
        <View class={boxClass} style={{ backgroundColor: hex + "24" }}>
          <Text class={textClass} style={{ color: hex }}>
            {icon.text}
          </Text>
        </View>
      );
    }
    return renderMonogram(project.name, size);
  };
  const openIconPicker = () => {
    const proj = selectedProject();
    if (!proj) return;
    const icon = proj.icon;
    iconPickerMode.set(icon?.kind === "monogram" ? "monogram" : "lucide");
    iconPickerName.set(icon?.kind === "lucide" && icon.name ? icon.name : "terminal");
    iconPickerColor.set(icon?.color ?? "gray");
    iconPickerText.set(
      icon?.kind === "monogram" && icon.text
        ? icon.text
        : projectMonogramStyle(proj.name, activeScheme()).text,
    );
    iconPickerQuery.set("");
    iconPickerOpen.set(true);
  };
  const pickerMonogram = () =>
    iconPickerText().normalize("NFKC").trim().toUpperCase();
  const pickerMonogramValid = () => {
    const glyphs = [...pickerMonogram()];
    return (
      glyphs.length >= 1 &&
      glyphs.length <= 2 &&
      glyphs.every((g) => /[0-9A-Za-z]/.test(g))
    );
  };
  const filteredPickerIcons = () => {
    const q = iconPickerQuery().trim().toLowerCase().replaceAll(" ", "-");
    const all = lucideIconNames();
    return q ? all.filter((n) => n.includes(q)) : all;
  };
  const saveIconPicker = () => {
    const id = projId();
    if (!id) return;
    if (iconPickerMode() === "monogram") {
      if (!pickerMonogramValid()) return;
      props.onProjectOverrideChange(id, {
        icon: { kind: "monogram", text: pickerMonogram(), color: iconPickerColor() },
      });
    } else {
      props.onProjectOverrideChange(id, {
        icon: { kind: "lucide", name: iconPickerName(), color: iconPickerColor() },
      });
    }
    iconPickerOpen.set(false);
  };
  const renderActionsCard = () => (
    <View class="gap-3">
      <View class="flex-row items-center gap-2">
        <Text class="flex-1 text-base font-semibold text-foreground">
          {projId() ? t("Actions") : t("Default actions")}
        </Text>
        {projId() && importableScripts().length > 0 ? (
              <Menu
                trigger={
                  <View
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Import scripts")}
                  >
                    <Icon name="folder-plus" size={14} />
                    <Text class="text-sm text-foreground">{t("Import scripts")}</Text>
                  </View>
                }
                popupClass="min-w-56 rounded-lg bg-popover border border-border p-1 shadow-lg"
              >
                {importableScripts().map((s, idx) => (
                  <MenuItem
                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                    onSelect={() => importScript(s, idx)}
                  >
                    <Icon name={PROJECT_ACTION_ICON_NAMES[s.icon ?? "play"]} size={13} />
                    <View class="flex-1">
                      <Text class="text-sm text-foreground">{s.name}</Text>
                      <Text class="text-[11px] font-mono text-muted-foreground">{s.command}</Text>
                    </View>
                  </MenuItem>
                ))}
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground border-t border-border/60 mt-1 pt-2 hover:bg-accent focus:bg-accent"
                  onSelect={() => {
                    const batch = importableScripts();
                    if (!batch.length) return;
                    const baseTs = Date.now();
                    setPd({
                      actions: [
                        ...pd().actions,
                        ...batch.map((s, idx) => ({ id: `a-${baseTs}-${idx}`, ...s })),
                      ],
                    });
                  }}
                >
                  <Icon name="plus" size={13} />
                  <Text class="text-sm font-medium text-foreground">
                    {t("Import from t3.json")}
                  </Text>
                </MenuItem>
              </Menu>
        ) : null}
      </View>
      {!projId() ? (
        <Text class="text-sm text-muted-foreground">
          {t("Inherited by every project on this environment unless overridden.")}
        </Text>
      ) : null}
      <View class="border border-border rounded-lg px-4">
        {pd().actions.map((a, idx) => (
          <View
            class={`flex-row items-center gap-2.5 py-2.5 ${idx > 0 ? "border-t border-border/60" : ""}`}
          >
            <Icon name={PROJECT_ACTION_ICON_NAMES[a.icon ?? "play"]} size={14} />
            <View class="flex-1 gap-0.5">
              <View class="flex-row flex-wrap items-center gap-1.5">
                <Text class="text-sm font-medium text-foreground">
                  {a.name || t("Untitled action")}
                </Text>
                {a.runOnWorktreeCreate ? (
                  <View class="rounded px-1.5 py-0.5 border border-border bg-muted">
                    <Text class="text-[10px] text-muted-foreground">{t("setup")}</Text>
                  </View>
                ) : null}
                {a.runOnSettle ? (
                  <View class="rounded px-1.5 py-0.5 border border-border bg-muted">
                    <Text class="text-[10px] text-muted-foreground">{t("on settle")}</Text>
                  </View>
                ) : null}
                {a.previewUrl ? (
                  <View class="rounded px-1.5 py-0.5 border border-border bg-muted">
                    <Text class="text-[10px] text-muted-foreground">{t("preview · desktop only")}</Text>
                  </View>
                ) : null}
              </View>
              <Text class="text-xs font-mono text-muted-foreground">{a.command}</Text>
            </View>
            {a.keybinding ? (
              <View class="rounded px-1.5 py-0.5 border border-border">
                <Text class="text-[11px] font-mono text-muted-foreground">{a.keybinding}</Text>
              </View>
            ) : null}
            <Button
              class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
              accessibilityLabel={`${t("Run")} ${a.name || t("Untitled action")}`}
              onPress={() => props.onRunProjectAction(projId() || (props.projects[0]?.id ?? ""), a)}
            >
              <Text class="text-sm text-foreground">{t("Run")}</Text>
            </Button>
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Edit %{name}", { name: a.name || t("Untitled action") })}
              onPress={() => openEditActionForm(a)}
            >
              <Icon name="settings" size={14} />
            </Button>
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Delete")}
              onPress={() => {
                setPd({ actions: pd().actions.filter((x) => x.id !== a.id) });
                if (actionEditId() === a.id) resetActionForm();
              }}
            >
              <Icon name="x" size={14} />
            </Button>
          </View>
        ))}
        {pd().actions.length === 0 ? (
          <View class="py-3">
            <Text class="text-sm text-muted-foreground">{t("No actions configured.")}</Text>
          </View>
        ) : null}
        <SettingRow
          label={t("Add action")}
          description={
            projId()
              ? t("Runs in this checkout or its worktree, with an optional shortcut.")
              : t("Runs in each project's checkout or its worktree, with an optional shortcut.")
          }
        >
          <Button
            class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Add action")}
            onPress={openNewActionForm}
          >
            <Icon name="plus" size={14} />
            <Text class="text-sm text-foreground">{t("Add")}</Text>
          </Button>
        </SettingRow>
      </View>
    </View>
  );
  return (
    <View class="gap-6">
      {selectedProject() === null ? (
        <View class="gap-6">
          <View class="items-center gap-3 py-6">
            <View class="size-11 items-center justify-center rounded-lg border border-border bg-background">
              <Icon name="folder-open" size={20} />
            </View>
            <Text class="text-base font-semibold text-foreground">
              {t("Choose a project")}
            </Text>
            <Text class="text-sm text-muted-foreground text-center">
              {t("Choose a project to manage its name, icon, checkouts and actions.")}
            </Text>
            <Button
              class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Add project")}
              onPress={() => openAddProjectDialog()}
            >
              <Icon name="folder-plus" size={14} />
              <Text class="text-sm text-foreground">{t("Add project")}</Text>
            </Button>
          </View>
          <View class="border border-border rounded-lg px-4">
            <SettingRow
              first
              label={t("Import projects and their threads")}
              description={importEnvLabel()}
            >
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Open")}
                onPress={() => openAddProjectDialog()}
              >
                <Text class="text-sm text-foreground">{t("Open")}</Text>
              </Button>
            </SettingRow>
          </View>
          <View class="gap-3">
            <Text class="text-base font-semibold text-foreground">{t("Your projects")}</Text>
            <View class="border border-border rounded-lg overflow-hidden">
              {props.projects.map((p, idx) => (
                <Button
                  testID={`settings-project-row-${p.id}`}
                  class={`flex-row items-center gap-3 px-4 py-3 hover:bg-accent/50 ${
                    idx > 0 ? "border-t border-border/60" : ""
                  }`}
                  accessibilityLabel={p.name}
                  onPress={() => {
                    projId.set(p.id);
                    resetActionForm();
                    props.onSettingsScopeChange(props.settingsScopeEnv, p.id);
                  }}
                >
                  {renderProjectBadge(p, "md")}
                  <Text class="text-sm font-medium text-foreground">{p.name}</Text>
                  {p.path ? (
                    <Text class="flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {p.path}
                    </Text>
                  ) : (
                    <View class="flex-1" />
                  )}
                  <Icon name="chevron-right" size={15} />
                </Button>
              ))}
            </View>
          </View>
          {renderActionsCard()}
        </View>
      ) : (
        <View class="gap-6">
          <View class="flex-row items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
            <Icon name="info" size={14} />
            <Text class="flex-1 text-xs text-muted-foreground">
              {t(
                "Can't find a setting? Keep this project picked above and hop to any other settings page.",
              )}
            </Text>
          </View>
          <View class="border border-border rounded-lg px-4">
            <SettingRow
              first
              label={t("Name")}
              description={t("The shared name for this project group in the sidebar and thread lists.")}
              onReset={
                props.projectOverrides[projId()]?.name
                  ? () => props.onProjectOverrideChange(projId(), { name: undefined })
                  : undefined
              }
              resetLabel={t("Reset project name to default")}
            >
              <DraftInput
                value={selectedProject()!.name}
                accessibilityLabel={t("Project name")}
                onChange={(v) => props.onRenameProject(projId(), v)}
              />
            </SettingRow>
            <SettingRow
              label={t("Project icon")}
              description={
                selectedProject()!.icon?.kind === "lucide"
                  ? (selectedProject()!.icon!.name ?? "") +
                    " · " +
                    selectedProject()!.icon!.color
                  : selectedProject()!.icon?.kind === "monogram"
                    ? (selectedProject()!.icon!.text ?? "") +
                      " · " +
                      selectedProject()!.icon!.color
                    : t("Automatic")
              }
              onReset={
                props.projectOverrides[projId()]?.icon
                  ? () => props.onProjectOverrideChange(projId(), { icon: null })
                  : undefined
              }
              resetLabel={t("Reset project icon to default")}
            >
              <View class="flex-row items-center gap-2 justify-end">
                {renderProjectBadge(selectedProject()!, "lg")}
                <Button
                  class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Choose a project icon")}
                  onPress={openIconPicker}
                >
                  <Text class="text-sm text-foreground">{t("Choose icon")}</Text>
                </Button>
              </View>
            </SettingRow>
            <SettingRow
              label={t("Pin")}
              description={t("Pinned projects come first in project pickers.")}
            >
              <SettingsSwitch
                checked={selectedProject()!.pinned === true}
                label={t("Pin project")}
                onChange={(v) => props.onProjectOverrideChange(projId(), { pinned: v })}
              />
            </SettingRow>
            <SettingRow
              controlWidth={120}
              label={t("Archive")}
              description={
                selectedProject()!.archived
                  ? t("Hidden from project pickers. Threads and files are kept.")
                  : t("Hides the project from project pickers. Threads and files are kept.")
              }
            >
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={
                  selectedProject()!.archived ? t("Unarchive") : t("Archive")
                }
                onPress={() =>
                  props.onProjectOverrideChange(projId(), {
                    archived: selectedProject()!.archived !== true,
                  })
                }
              >
                <Text class="text-sm text-foreground">
                  {selectedProject()!.archived ? t("Unarchive") : t("Archive")}
                </Text>
              </Button>
            </SettingRow>
          </View>

          <View class="gap-3">
            <Text class="text-base font-semibold text-foreground">{t("New threads")}</Text>
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={t("Model")}
                description={t("Model for new threads in this project.")}
                onReset={
                  pd().model !== null ? () => setPd({ model: null }) : undefined
                }
                resetLabel={t("Reset default model to default")}
              >
                <View class="flex-row items-center gap-2 justify-end">
                  <ModelSelect
                    catalog={props.catalog}
                    value={pd().model}
                    displayValue={effectiveModel()}
                    brandIcon
                    noneLabel={t("App default")}
                    accessibilityLabel={t("Model")}
                    onChange={(sel) => setPd({ model: sel })}
                  />
                  {resolvedEffort() ? (
                    <Menu
                      trigger={
                        <View
                          class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent"
                          accessibilityLabel={t("Effort") + ": " + effortLabelOf(resolvedEffort()!)}
                        >
                          <Icon name="gauge" size={13} />
                          <Text class="text-sm text-foreground">
                            {effortLabelOf(resolvedEffort())}
                          </Text>
                        </View>
                      }
                      popupClass="min-w-40 rounded-lg bg-popover border border-border p-1 shadow-lg"
                    >
                      {effectiveModelEntry()!.efforts!.map((e) => (
                        <MenuItem
                          class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                          accessibilityLabel={effortLabelOf(e)}
                          onSelect={() => {
                            const m = effectiveModel();
                            if (m) setPd({ model: { ...m, effort: e } });
                          }}
                        >
                          <Text class="flex-1">{effortLabelOf(e)}</Text>
                          {resolvedEffort() === e ? <Icon name="check" size={13} /> : null}
                        </MenuItem>
                      ))}
                    </Menu>
                  ) : null}
                </View>
              </SettingRow>
              <SettingRow
                label={t("Workspace")}
                description={t("Where new threads in this project start.")}
              >
                <MiniSelect
                  value={pd().envMode ?? props.threadDefaults.envMode ?? "local"}
                  options={[
                    { value: "local", label: t("Current checkout") },
                    { value: "worktree", label: t("New worktree") },
                  ]}
                  accessibilityLabel={t("Default workspace")}
                  onChange={(v) =>
                    setPd({
                      envMode: v === "worktree" ? "worktree" : "local",
                    })
                  }
                />
              </SettingRow>
            </View>
          </View>
          {renderActionsCard()}
          <View class="gap-3">
            <Text class="text-base font-semibold text-foreground">{t("Repositories")}</Text>
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={checkoutEnvLabel()}
                description={selectedProject()!.path ?? ""}
              >
                <Button
                  class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                  accessibilityLabel={t("Add folder")}
                  onPress={() => {
                    openAddProjectDialog();
                    projNameDraft.set(selectedProject()!.name);
                  }}
                >
                  <Icon name="plus" size={14} />
                  <Text class="text-sm text-foreground">{t("Add folder")}</Text>
                </Button>
              </SettingRow>
            </View>
          </View>
          <View class="gap-3">
            <Text class="text-base font-semibold text-foreground">{t("Checkouts")}</Text>
            <View class="border border-border rounded-lg px-4">
              <Text class="py-2.5 text-xs text-muted-foreground">
                {t(
                  "Grouping rule decides how each checkout joins project groups in the sidebar. Changing it can move a checkout to a different project.",
                )}
              </Text>
              {selectedProject()!.path ? (
                <SettingRow label={checkoutEnvLabel()} description={selectedProject()!.path!}>
                  <View />
                </SettingRow>
              ) : null}
            </View>
          </View>
          <View class="gap-3">
            <Text class="text-base font-semibold text-foreground">{t("Danger")}</Text>
            <View class="border border-border rounded-lg px-4">
              <SettingRow
                first
                label={t("Remove project")}
                description={t(
                  "Deletes the project entry and its threads. Files on disk are not touched.",
                )}
              >
                <Button
                  class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-red-600/40 hover:bg-accent"
                  accessibilityLabel={t("Remove project")}
                  onPress={() => props.onRemoveProject(projId())}
                >
                  <Icon name="trash-2" size={14} color="#dc2626" />
                  <Text class="text-sm text-red-600">{t("Remove project")}</Text>
                </Button>
              </SettingRow>
            </View>
          </View>

          <Text class="text-xs text-muted-foreground">
            {t(
              "Worktree layout commands are not available in NSH yet — there is no server project record to store them on. Added folders become sibling projects rather than tracked folders of this project.",
            )}
          </Text>
        </View>
      )}
      {iconPickerOpen() && selectedProject() ? (
        <SettingsModalDialog
          testID="project-icon-picker-dialog"
          title={t("Choose project icon")}
          description={t("Choose an icon or monogram.")}
          width={512}
          onClose={() => iconPickerOpen.set(false)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => iconPickerOpen.set(false)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save icon")}
                disabled={iconPickerMode() === "monogram" && !pickerMonogramValid()}
                onPress={saveIconPicker}
              >
                <Text class="text-sm font-medium text-primary-foreground">
                  {t("Save icon")}
                </Text>
              </Button>
            </>
          }
        >
          <View class="gap-4">
            <View class="flex-row gap-1.5">
              <Button
                class={
                  "h-8 px-3 items-center justify-center rounded-md border " +
                  (iconPickerMode() === "lucide"
                    ? "border-border bg-accent"
                    : "border-border hover:bg-accent")
                }
                accessibilityLabel={t("Icons")}
                onPress={() => iconPickerMode.set("lucide")}
              >
                <Text class="text-sm text-foreground">{t("Icons")}</Text>
              </Button>
              <Button
                class={
                  "h-8 px-3 items-center justify-center rounded-md border " +
                  (iconPickerMode() === "monogram"
                    ? "border-border bg-accent"
                    : "border-border hover:bg-accent")
                }
                accessibilityLabel={t("Monogram")}
                onPress={() => iconPickerMode.set("monogram")}
              >
                <Text class="text-sm text-foreground">{t("Monogram")}</Text>
              </Button>
            </View>
            <View class="gap-2">
              <Text class="text-xs font-medium text-muted-foreground">{t("Color")}</Text>
              <View class="flex-row flex-wrap gap-1.5">
                {PROJECT_ICON_COLORS.map((c) => (
                  <Button
                    class={
                      "size-6 items-center justify-center rounded-full border " +
                      (iconPickerColor() === c.value
                        ? "border-foreground"
                        : "border-transparent")
                    }
                    accessibilityLabel={t(PROJECT_ICON_COLOR_LABELS[c.value])}
                    onPress={() => iconPickerColor.set(c.value)}
                  >
                    <View
                      class="size-4 rounded-full"
                      style={{ backgroundColor: c.hex }}
                    />
                  </Button>
                ))}
              </View>
            </View>
            {iconPickerMode() === "lucide" ? (
              <View class="gap-2">
                <Input
                  value={iconPickerQuery()}
                  onChange={(e) => iconPickerQuery.set(e.value)}
                  placeholder={t("Search all Lucide icons")}
                  accessibilityLabel={t("Search Lucide icons")}
                  class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
                />
                <Scroll class="h-64">
                  {filteredPickerIcons().length === 0 ? (
                    <Text class="py-8 text-center text-sm text-muted-foreground">
                      {t("No icons found.")}
                    </Text>
                  ) : (
                    <View class="flex-row flex-wrap gap-1 p-0.5">
                      {filteredPickerIcons().map((name) => (
                        <Button
                          class={
                            "size-9 items-center justify-center rounded-md border " +
                            (iconPickerName() === name
                              ? "border-border bg-accent"
                              : "border-transparent hover:bg-accent")
                          }
                          accessibilityLabel={projectIconPickerLabel(name)}
                          onPress={() => iconPickerName.set(name)}
                        >
                          <Icon
                            name={name}
                            size={18}
                            color={projectIconColorHex(iconPickerColor())}
                            scheme={activeScheme()}
                          />
                        </Button>
                      ))}
                    </View>
                  )}
                </Scroll>
              </View>
            ) : (
              <View class="flex-row items-center gap-4 py-2">
                <View
                  class="size-12 items-center justify-center rounded-lg shrink-0"
                  style={{
                    backgroundColor: projectIconColorHex(iconPickerColor()) + "24",
                  }}
                >
                  <Text
                    class="text-lg font-semibold"
                    style={{ color: projectIconColorHex(iconPickerColor()) }}
                  >
                    {pickerMonogramValid()
                      ? pickerMonogram()
                      : projectMonogramStyle(selectedProject()!.name, activeScheme()).text}
                  </Text>
                </View>
                <View class="flex-1 gap-2">
                  <Text class="text-sm font-medium text-foreground">{t("Letters")}</Text>
                  <Input
                    value={iconPickerText()}
                    onChange={(e) => iconPickerText.set(e.value)}
                    accessibilityLabel={t("Letters")}
                    class="w-full text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                  <Text class="text-xs text-muted-foreground">
                    {t("One or two letters or numbers.")}
                  </Text>
                </View>
              </View>
            )}
          </View>
        </SettingsModalDialog>
      ) : null}
    </View>
  );
};
  return (
    <View class="flex-1">
      <View class="h-12 w-full flex-row items-center gap-3 border-b border-border pl-5 pr-2">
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
              tooltip={t("Close (Esc)")}
              onPress={props.onClose}
            >
              <Icon name="x" size={16} />
            </Button>
      </View>
              {renderScopeSentence()}
      {section() === "archived" ? (
        renderArchivedList()
      ) : (
      <Scroll class="flex-1">
        <View class="w-full max-w-[896px] self-center px-6 pt-6 pb-12 gap-6">
          {section() === "general" ? (
            <View class="gap-8">
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Notifications")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Thread notifications")}
                    description={
                      permMsg() ??
                      t(
                        "System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while the app is open.",
                      )
                    }
                    controlWidth={224}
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
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Sidebar")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Navigation entries")}
                    description={t(
                      "Choose which links appear in the sidebar. Settings always stays visible. Saved on this device.",
                    )}
                    controlWidth={176}
                    onReset={
                      navVisibleCount() < 3
                        ? () =>
                            props.onGeneralChange({
                              navigationEntries: {
                                pullRequests: true,
                                issues: true,
                                usage: true,
                              },
                            })
                        : undefined
                    }
                    resetLabel={t("Show all navigation entries")}
                  >
                    <Menu
                      trigger={
                        <View
                          class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2"
                          accessibilityLabel={t("Navigation entries: %{enabled} of %{total} on", {
                            enabled: navVisibleCount(),
                            total: 3,
                          })}
                        >
                          <Text class="flex-1 text-sm text-foreground">
                            {t("%{enabled} of %{total} on", {
                              enabled: navVisibleCount(),
                              total: 3,
                            })}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
                    >
                      {(
                        [
                          ["pullRequests", t("Pull requests"), "git-pull-request"],
                          ["issues", t("Issues"), "info"],
                          ["usage", t("Usage"), "chart-column"],
                        ] as [keyof NavigationEntries, string, string][]
                      ).map(([key, label, icon]) => {
                        const visible = props.general.navigationEntries[key];
                        return (
                          <MenuItem
                            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                            checked={visible}
                            closeOnSelect={false}
                            accessibilityLabel={label}
                            onSelect={() =>
                              props.onGeneralChange({
                                navigationEntries: {
                                  ...props.general.navigationEntries,
                                  [key]: !visible,
                                },
                              })
                            }
                          >
                            <View class="flex-row flex-1 items-center gap-2">
                              <Icon name={icon} size={14} />
                              <Text class="flex-1 text-sm text-foreground">{label}</Text>
                              {visible ? (
                                <Icon name="check" size={14} />
                              ) : (
                                <View style={{ width: 14, height: 14 }} />
                              )}
                            </View>
                          </MenuItem>
                        );
                      })}
                    </Menu>
                  </SettingRow>
                  <SettingRow
                    label={t("Project grouping")}
                    description={t(
                      "Combine matching repositories across environments.",
                    )}
                    onReset={
                      props.general.sidebarProjectGroupingMode !== "repository"
                        ? () =>
                            props.onGeneralChange({
                              sidebarProjectGroupingMode: "repository",
                            })
                        : undefined
                    }
                    resetLabel={t("Reset project grouping to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                      trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                      thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.sidebarProjectGroupingMode !== "separate"}
                        accessibilityLabel={t("Project grouping")}
                        onChange={(e) => {
                          const mode = props.general.sidebarProjectGroupingMode;
                          if (!e.checked) {
                            if (mode !== "separate") {
                              void Storage.setItem(
                                LAST_ENABLED_GROUPING_MODE_KEY,
                                mode,
                              ).catch(() => {});
                            }
                            props.onGeneralChange({
                              sidebarProjectGroupingMode: "separate",
                            });
                            return;
                          }
                          void (async () => {
                            let last: "repository" | "repository_path" = "repository";
                            try {
                              const v = await Storage.getItem(
                                LAST_ENABLED_GROUPING_MODE_KEY,
                              );
                              if (v === "repository_path") last = "repository_path";
                            } catch {}
                            props.onGeneralChange({
                              sidebarProjectGroupingMode: last,
                            });
                          })();
                        }}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Project order")}
                    description={t(
                      "Order of projects in the sidebar project picker and command palette.",
                    )}
                    controlWidth={176}
                    onReset={
                      props.general.sidebarProjectSortOrder !== "updated_at"
                        ? () =>
                            props.onGeneralChange({
                              sidebarProjectSortOrder: "updated_at",
                            })
                        : undefined
                    }
                    resetLabel={t("Reset project order to default")}
                  >
                    <MiniSelect
                      value={props.general.sidebarProjectSortOrder}
                      options={[
                        { value: "updated_at", label: t("Last user message") },
                        { value: "created_at", label: t("Created at") },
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
                  {props.general.sidebarProjectSortOrder === "manual" ? (
                    <View class="border-t border-border/50 py-3 gap-1.5">
                      <Text class="text-xs text-muted-foreground">
                        {t("Move projects with the arrows; the order is used by project pickers.")}
                      </Text>
                      <View class="border border-border rounded-lg overflow-hidden">
                        {orderedProjects().map((project, index) => (
                          <View
                            class={
                              "flex-row items-center gap-2 px-3 h-11 " +
                              (index > 0 ? "border-t border-border/60" : "")
                            }
                          >
                            <View class="flex-row items-center gap-0.5">
                              <Button
                                class="size-7 items-center justify-center rounded-md hover:bg-accent disabled:opacity-30"
                                accessibilityLabel={t("Move %{name} up", { name: project.name })}
                                disabled={index === 0}
                                onPress={() => {
                                  const ids = currentProjectOrder();
                                  props.onGeneralChange({
                                    sidebarProjectOrder: moveProjectInOrder(
                                      ids,
                                      project.id,
                                      index - 1,
                                      ids,
                                    ),
                                  });
                                }}
                              >
                                <Icon name="chevron-up" size={13} />
                              </Button>
                              <Button
                                class="size-7 items-center justify-center rounded-md hover:bg-accent disabled:opacity-30"
                                accessibilityLabel={t("Move %{name} down", { name: project.name })}
                                disabled={index === orderedProjects().length - 1}
                                onPress={() => {
                                  const ids = currentProjectOrder();
                                  props.onGeneralChange({
                                    sidebarProjectOrder: moveProjectInOrder(
                                      ids,
                                      project.id,
                                      index + 1,
                                      ids,
                                    ),
                                  });
                                }}
                              >
                                <Icon name="chevron-down" size={13} />
                              </Button>
                            </View>
                            <Text class="flex-1 text-sm text-foreground">{project.name}</Text>
                            <Text class="text-xs tabular-nums text-muted-foreground">
                              {String(index + 1)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}
                  <SettingRow
                    label={t("Working section")}
                    description={t(
                      "Fold working and monitoring threads into a Working section. They return to the top of the inbox when they need you. The boring sidebar in Labs has no Working section.",
                    )}
                    onReset={
                      props.general.sidebarWorkingShelfEnabled !== true
                        ? () =>
                            props.onGeneralChange({
                              sidebarWorkingShelfEnabled: true,
                            })
                        : undefined
                    }
                    resetLabel={t("Reset working section to default")}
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
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Confirmations")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Unpin confirmation")}
                    description={t("Ask before unpinning a thread from the pinned section.")}
                    onReset={
                      props.general.confirmThreadUnpin !== false
                        ? () => props.onGeneralChange({ confirmThreadUnpin: false })
                        : undefined
                    }
                    resetLabel={t("Reset unpin confirmation to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadUnpin}
                        accessibilityLabel={t("Confirm thread unpinning")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadUnpin: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Archive confirmation")}
                    description={t(
                      "Require a second click on the inline archive action before a thread is archived.",
                    )}
                    onReset={
                      props.general.confirmThreadArchive !== false
                        ? () => props.onGeneralChange({ confirmThreadArchive: false })
                        : undefined
                    }
                    resetLabel={t("Reset archive confirmation to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadArchive}
                        accessibilityLabel={t("Confirm thread archiving")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadArchive: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Delete confirmation")}
                    description={t("Ask before deleting a thread and its chat history.")}
                    onReset={
                      props.general.confirmThreadDelete !== true
                        ? () => props.onGeneralChange({ confirmThreadDelete: true })
                        : undefined
                    }
                    resetLabel={t("Reset delete confirmation to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmThreadDelete}
                        accessibilityLabel={t("Confirm thread deletion")}
                        onChange={(e) => props.onGeneralChange({ confirmThreadDelete: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Terminal close confirmation")}
                    description={t(
                      "Ask before closing terminals and stopping their running processes.",
                    )}
                    onReset={
                      props.general.confirmTerminalClose !== true
                        ? () => props.onGeneralChange({ confirmTerminalClose: true })
                        : undefined
                    }
                    resetLabel={t("Reset terminal close confirmation to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass="w-9 h-5 rounded-full border border-border bg-input px-[2px] flex-row items-center checked:bg-primary"
                        thumbClass="size-4 rounded-full bg-white shadow-sm checked:translate-x-4 transition-transform"
                        checked={props.general.confirmTerminalClose}
                        accessibilityLabel={t("Confirm terminal closing")}
                        onChange={(e) => props.onGeneralChange({ confirmTerminalClose: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Quit shortcut")}
                    description={t("Hold mode also quits on two quick presses.")}
                    controlWidth={160}
                    onReset={
                      props.general.confirmQuit !== "hold"
                        ? () => props.onGeneralChange({ confirmQuit: "hold" })
                        : undefined
                    }
                    resetLabel={t("Reset quit shortcut behavior to default")}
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
                            {props.general.confirmQuit === "direct"
                              ? t("Direct")
                              : props.general.confirmQuit === "double-click"
                                ? t("Double press")
                                : t("Hold")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.confirmQuit}
                      onChange={(e) => {
                        if (
                          e.value === "direct" ||
                          e.value === "hold" ||
                          e.value === "double-click"
                        ) {
                          props.onGeneralChange({ confirmQuit: e.value });
                        }
                      }}
                      items={[
                        { value: "direct", title: t("Direct") },
                        { value: "hold", title: t("Hold") },
                        { value: "double-click", title: t("Double press") },
                      ]}
                      accessibilityLabel={t("Quit shortcut behavior")}
                    />
                  </SettingRow>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Display")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Show usage consumed")}
                    description={t(
                      "Fill usage limit bars from 0% to 100% used instead of draining the remaining allowance.",
                    )}
                    onReset={
                      props.general.usageLimitsShowUsed !== false
                        ? () => props.onGeneralChange({ usageLimitsShowUsed: false })
                        : undefined
                    }
                    resetLabel={t("Reset usage limit bar direction to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.usageLimitsShowUsed}
                        accessibilityLabel={t("Show usage consumed")}
                        onChange={(e) =>
                          props.onGeneralChange({ usageLimitsShowUsed: e.checked })
                        }
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Language")}
                    description={t(
                      "System default follows your browser or OS language.",
                    )}
                    controlWidth={160}
                    onReset={
                      props.language !== "en"
                        ? () => props.onLanguageChange("en")
                        : undefined
                    }
                    resetLabel={t("Reset language to default")}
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
                              ? t("System default")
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
                        { value: SYSTEM_LANGUAGE, title: t("System default") },
                        ...SUPPORTED_LOCALES.map((l) => ({
                          value: l,
                          title: nativeLanguageName(l),
                        })),
                      ]}
                      accessibilityLabel={t("Language")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Time format")}
                    description={t(
                      "System default follows your browser or OS clock preference.",
                    )}
                    controlWidth={160}
                    onReset={
                      props.general.timestampFormat !== "locale"
                        ? () => props.onGeneralChange({ timestampFormat: "locale" })
                        : undefined
                    }
                    resetLabel={t("Reset time format to default")}
                  >
                    <MiniSelect
                      value={props.general.timestampFormat}
                      options={[
                        { value: "locale", label: t("System default") },
                        { value: "12-hour", label: t("12-hour") },
                        { value: "24-hour", label: t("24-hour") },
                      ]}
                      accessibilityLabel={t("Time format")}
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

            </View>
          ) : section() === "chat" ? (
            <View class="gap-8">
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Composer")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Rich text composer")}
                    description={t("Show formatted Markdown as you type.")}
                    onReset={
                      props.general.composerRichTextEnabled !== true
                        ? () => props.onGeneralChange({ composerRichTextEnabled: true })
                        : undefined
                    }
                    resetLabel={t("Reset rich text composer to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.composerRichTextEnabled}
                        accessibilityLabel={t("Rich text composer")}
                        onChange={(e) =>
                          props.onGeneralChange({ composerRichTextEnabled: e.checked })
                        }
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Send shortcut")}
                    description={t("Choose when Enter sends a prompt or inserts a new line")}
                    onReset={
                      props.general.sendShortcut !== "enter"
                        ? () => props.onGeneralChange({ sendShortcut: "enter" })
                        : undefined
                    }
                    resetLabel={t("Reset send shortcut to default")}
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
                              ? t("%{modifier} + Enter always", { modifier: modifierLabel })
                              : props.general.sendShortcut === "mod-enter-multiline"
                                ? t("%{modifier} + Enter for multiline prompts", { modifier: modifierLabel })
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
                          title: t("%{modifier} + Enter for multiline prompts", { modifier: modifierLabel }),
                        },
                        { value: "mod-enter", title: t("%{modifier} + Enter always", { modifier: modifierLabel }) },
                      ]}
                      accessibilityLabel={t("Send shortcut")}
                    />
                  </SettingRow>
                  <AdvancedSettings targetIds={["skills-in-slash-menu"]}>
                    <SettingRow
                      label={t("Show skills in slash menu")}
                      description={t(
                        "Also include skills in the / command menu. Skills always appear when you type $.",
                      )}
                      onReset={
                        props.general.showSkillsInSlashMenu !== true
                          ? () => props.onGeneralChange({ showSkillsInSlashMenu: true })
                          : undefined
                      }
                      resetLabel={t("Reset skills in slash menu to default")}
                    >
                      <View class="flex-row justify-end">
                        <Switch
                          trackClass={SWITCH_TRACK}
                          thumbClass={SWITCH_THUMB}
                          checked={props.general.showSkillsInSlashMenu}
                          accessibilityLabel={t("Show skills in slash menu")}
                          onChange={(e) =>
                            props.onGeneralChange({ showSkillsInSlashMenu: e.checked })
                          }
                        />
                      </View>
                    </SettingRow>
                  </AdvancedSettings>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Follow-ups")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Follow-up behavior")}
                    description={followDesc()}
                    controlWidth={160}
                    onReset={
                      props.general.followUpBehavior !== "steer"
                        ? () => props.onGeneralChange({ followUpBehavior: "steer" })
                        : undefined
                    }
                    resetLabel={t("Reset follow-up behavior to default")}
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
                            {props.general.followUpBehavior === "queue" ? t("Queue") : t("Steer")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.followUpBehavior}
                      onChange={(e) => {
                        if (e.value === "queue" || e.value === "steer") {
                          props.onGeneralChange({ followUpBehavior: e.value });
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
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Subagents and side chats")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Open subagents and side chats in")}
                    description={
                      props.general.sideThreadOpenTarget === "panel"
                        ? t(
                            "Where a click opens a subagent, a side chat, or a thread on a linked environment. %{modifier}-click or middle-click opens it in the main view instead.",
                            { modifier: modifierLabel },
                          )
                        : t(
                            "Where a click opens a subagent, a side chat, or a thread on a linked environment. %{modifier}-click or middle-click opens it in the side panel instead.",
                            { modifier: modifierLabel },
                          )
                    }
                    controlWidth={160}
                    onReset={
                      props.general.sideThreadOpenTarget !== "panel"
                        ? () => props.onGeneralChange({ sideThreadOpenTarget: "panel" })
                        : undefined
                    }
                    resetLabel={t("Reset where subagents and side chats open to default")}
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
                            {props.general.sideThreadOpenTarget === "panel"
                              ? t("Side panel")
                              : t("Main view")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.sideThreadOpenTarget}
                      onChange={(e) => {
                        if (e.value === "panel" || e.value === "main") {
                          props.onGeneralChange({ sideThreadOpenTarget: e.value });
                        }
                      }}
                      items={[
                        { value: "panel", title: t("Side panel") },
                        { value: "main", title: t("Main view") },
                      ]}
                      accessibilityLabel={t("Open subagents and side chats in")}
                    />
                  </SettingRow>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Activity")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Tool calls in chat")}
                    description={t(
                      "Hide the commands, edits, and searches agents run. Hide successful keeps failures. Zen shows only final answers. Approvals, questions, and errors always show.",
                    )}
                    controlWidth={160}
                    onReset={
                      props.general.toolCallVisibility !== "showAll"
                        ? () => props.onGeneralChange({ toolCallVisibility: "showAll" })
                        : undefined
                    }
                    resetLabel={t("Reset tool calls in chat to default")}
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
                            {props.general.toolCallVisibility === "hideSuccessful"
                              ? t("Hide successful")
                              : props.general.toolCallVisibility === "hideAll"
                                ? t("Hide all")
                                : props.general.toolCallVisibility === "zen"
                                  ? t("Zen")
                                  : t("Show all")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.toolCallVisibility}
                      onChange={(e) => {
                        if (
                          e.value === "showAll" ||
                          e.value === "hideSuccessful" ||
                          e.value === "hideAll" ||
                          e.value === "zen"
                        ) {
                          props.onGeneralChange({ toolCallVisibility: e.value });
                        }
                      }}
                      items={[
                        { value: "showAll", title: t("Show all") },
                        { value: "hideSuccessful", title: t("Hide successful") },
                        { value: "hideAll", title: t("Hide all") },
                        { value: "zen", title: t("Zen") },
                      ]}
                      accessibilityLabel={t("Tool calls in chat")}
                    />
                  </SettingRow>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Screen reader")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Screen reader announcements")}
                    description={t(
                      "What a screen reader hears from the open thread: a turn starting, needing you, and ending. Status and messages adds what the agent writes before its last message. Everything adds each step.",
                    )}
                    controlWidth={192}
                    onReset={
                      props.general.screenReaderAnnouncements !== "status"
                        ? () => props.onGeneralChange({ screenReaderAnnouncements: "status" })
                        : undefined
                    }
                    resetLabel={t("Reset screen reader announcements to default")}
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
                            {props.general.screenReaderAnnouncements === "messages"
                              ? t("Status and messages")
                              : props.general.screenReaderAnnouncements === "everything"
                                ? t("Everything")
                                : t("Status only")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.screenReaderAnnouncements}
                      onChange={(e) => {
                        if (
                          e.value === "status" ||
                          e.value === "messages" ||
                          e.value === "everything"
                        ) {
                          props.onGeneralChange({ screenReaderAnnouncements: e.value });
                        }
                      }}
                      items={[
                        { value: "status", title: t("Status only") },
                        { value: "messages", title: t("Status and messages") },
                        { value: "everything", title: t("Everything") },
                      ]}
                      accessibilityLabel={t("Screen reader announcements")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Screen reader window title")}
                    description={t(
                      "Start the window title with the thread's status, like Needs approval, and its name, so screen readers read them first when you switch apps. Taskbars, shared screens, and time trackers see it too.",
                    )}
                    onReset={
                      props.general.screenReaderWindowTitle !== false
                        ? () => props.onGeneralChange({ screenReaderWindowTitle: false })
                        : undefined
                    }
                    resetLabel={t("Reset screen reader window title to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.screenReaderWindowTitle}
                        accessibilityLabel={t("Screen reader window title")}
                        onChange={(e) =>
                          props.onGeneralChange({ screenReaderWindowTitle: e.checked })
                        }
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
            </View>

          ) : section() === "diffs" ? (
                        <View class="gap-8">
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Diffs")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Diff layout")}
                    description={t(
                      "Show diffs stacked or side by side. The toggle in the diff toolbar changes this too.",
                    )}
                    controlWidth={160}
                    onReset={
                      props.general.diffLayout !== "stacked"
                        ? () => props.onGeneralChange({ diffLayout: "stacked" })
                        : undefined
                    }
                    resetLabel={t("Reset diff layout to default")}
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
                    label={t("Hide whitespace changes")}
                    description={t(
                      "Set whether the diff panel ignores whitespace-only edits by default.",
                    )}
                    onReset={
                      props.general.diffIgnoreWhitespace !== true
                        ? () => props.onGeneralChange({ diffIgnoreWhitespace: true })
                        : undefined
                    }
                    resetLabel={t("Reset diff whitespace changes to default")}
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
                    controlWidth={160}
                    onReset={
                      props.general.diffFilesCollapsed !== true
                        ? () => props.onGeneralChange({ diffFilesCollapsed: true })
                        : undefined
                    }
                    resetLabel={t("Reset default diff file state to default")}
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
                  <SettingRow
                    label={t("Diff colors")}
                    description={t("Choose colors for additions and deletions, including change counts.")}
                    controlWidth={160}
                    onReset={
                      props.settings.diffColorScheme !== "red-green"
                        ? () => set({ diffColorScheme: "red-green" })
                        : undefined
                    }
                    resetLabel={t("Reset diff colors to default")}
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
                          {props.settings.diffColorScheme === "blue-orange" ? (
                            <>
                              <View class="size-2 rounded-full shrink-0" style={{ backgroundColor: "#2563eb" }} />
                              <View class="size-2 rounded-full shrink-0" style={{ backgroundColor: "#ea580c" }} />
                            </>
                          ) : (
                            <>
                              <View class="size-2 rounded-full shrink-0" style={{ backgroundColor: "#dc2626" }} />
                              <View class="size-2 rounded-full shrink-0" style={{ backgroundColor: "#16a34a" }} />
                            </>
                          )}
                          <Text class="flex-1 text-sm text-foreground">
                            {props.settings.diffColorScheme === "blue-orange"
                              ? t("Blue & orange")
                              : t("Red & green")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.settings.diffColorScheme}
                      onChange={(e) => {
                        if (e.value === "red-green" || e.value === "blue-orange") {
                          set({ diffColorScheme: e.value });
                        }
                      }}
                      items={[
                        { value: "red-green", title: t("Red & green (default)") },
                        { value: "blue-orange", title: t("Blue & orange") },
                      ]}
                      accessibilityLabel={t("Diff colors")}
                    />
                  </SettingRow>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Pull requests")}
                  </Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Open subagents, pull requests, and changes panels proactively")}
                    description={t(
                      "Open active subagents and linked pull requests first. Otherwise, open Changes for edits to at least 3 files or 50 lines.",
                    )}
                    onReset={
                      props.general.proactivePanelsEnabled !== false
                        ? () => props.onGeneralChange({ proactivePanelsEnabled: false })
                        : undefined
                    }
                    resetLabel={t("Reset proactive panels to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.proactivePanelsEnabled}
                        accessibilityLabel={t(
                          "Open subagents, pull requests, and changes panels proactively",
                        )}
                        onChange={(e) =>
                          props.onGeneralChange({ proactivePanelsEnabled: e.checked })
                        }
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label={t("Open pull requests in T3 Code")}
                    description={t(
                      "Clicking a pull request link opens it in T3 Code. Turn off to open pull request links like any other link, on your git host.",
                    )}
                    onReset={
                      props.general.pullRequestLinksOpenInApp !== true
                        ? () => props.onGeneralChange({ pullRequestLinksOpenInApp: true })
                        : undefined
                    }
                    resetLabel={t("Reset open pull requests in T3 Code to default")}
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        trackClass={SWITCH_TRACK}
                        thumbClass={SWITCH_THUMB}
                        checked={props.general.pullRequestLinksOpenInApp}
                        accessibilityLabel={t("Open pull requests in T3 Code")}
                        onChange={(e) =>
                          props.onGeneralChange({ pullRequestLinksOpenInApp: e.checked })
                        }
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
            </View>
) : section() === "providers" ? (
            <View class="gap-8" style={{ position: "relative" }}>
              {/* Providers section: header + single unified split card (ProviderSettingsPanel.tsx) */}
              <View class="gap-2.5">
                <View class="flex-row items-center gap-1 px-1">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Providers")}
                  </Text>
                  <Button
                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Add provider")}
                    onPress={() => {
                      addingProvider.set(true);
                      
                    }}
                  >
                    <Icon name="plus" size={14} />
                  </Button>
                  <View class="flex-1" />
                  <Button
                    class="h-7 px-2 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Update all")}
                    onPress={() => void updateAllProviders()}
                  >
                    <Text class="text-xs text-muted-foreground">
                      {updatingAll() ? t("Updating…") : t("Update all")}
                    </Text>
                  </Button>
                  <Button
                    class="h-7 flex-row items-center gap-1.5 rounded-md px-2 hover:bg-accent"
                    accessibilityLabel={t("Refresh")}
                    onPress={() => {
                      runProbes(true);
                      props.onRefreshCatalog?.();
                    }}
                  >
                    <Icon name="rotate-cw" size={12} />
                    <Text class="text-xs text-muted-foreground">
                      {checkedAgoText() ?? t("Refresh")}
                    </Text>
                  </Button>
                </View>

                {/* Unified master-detail card: left list (272px, bg-muted/10) + right flat detail pane */}
                <View class="flex-row rounded-xl border border-border bg-card overflow-hidden h-[620px]">
                  {/* Left provider list */}
                  <View class="w-[272px] shrink-0 border-r border-border bg-muted/20">
                    <Scroll class="flex-1">
                      <View>
                        {props.providers.map((inst, idx) => {
                          const isSelected = selectedInstance()?.id === inst.id;
                          const status = providerStatusInfo(inst);
                          const showDot = status.key === "warning" || status.key === "error";
                          const version = getProviderVersionLabel(probeOf(inst)?.version);
                          return (
                            <View
                              class={`flex-row items-center gap-3 px-4 py-3 ${
                                idx > 0 ? "border-t border-border/50" : ""
                              } ${isSelected ? "bg-accent" : "hover:bg-accent/40"}`}
                            >
                              <Button
                                class="flex-1 flex-row items-start gap-3 min-w-0"
                                onPress={() => {
                                  selectedProvider.set(inst.id);
                                  addingProvider.set(false);
                                }}
                              >
                                <View
                                  class={`size-5 items-center justify-center shrink-0 mt-0.5 ${
                                    !inst.enabled && !isSelected ? "opacity-60" : ""
                                  }`}
                                  style={{ position: "relative" }}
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
                                    <Text class="text-xs font-semibold text-muted-foreground">
                                      {inst.displayName.slice(0, 1).toUpperCase()}
                                    </Text>
                                  )}
                                  {inst.accentColor ? (
                                    <View
                                      class="size-2 rounded-full"
                                      style={{
                                        position: "absolute",
                                        right: -1,
                                        bottom: -1,
                                        backgroundColor: inst.accentColor,
                                      }}
                                    />
                                  ) : null}
                                </View>
                                <View
                                  class={`flex-1 min-w-0 gap-0.5 ${
                                    !inst.enabled && !isSelected ? "opacity-60" : ""
                                  }`}
                                >
                                  <View class="flex-row items-baseline gap-2">
                                    <Text
                                      class="text-sm font-medium text-foreground"
                                      style={{ numberOfLines: 1 }}
                                    >
                                      {inst.displayName}
                                    </Text>
                                    {version ? (
                                      <Text class="text-xs font-mono text-muted-foreground">
                                        {version}
                                      </Text>
                                    ) : null}
                                  </View>
                                  <View class="flex-row items-center gap-1.5">
                                    {showDot ? (
                                      <View
                                        class="size-1.5 rounded-full shrink-0"
                                        style={{ backgroundColor: STATUS_DOT_COLORS[status.key] }}
                                      />
                                    ) : null}
                                    <Text
                                      class="flex-1 text-xs text-muted-foreground"
                                      style={{ numberOfLines: 1 }}
                                    >
                                      {providerStatus(inst)}
                                    </Text>
                                  </View>
                                </View>
                              </Button>
                              {renderAdvisory(inst)}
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
                          );
                        })}
                        <Button
                          class="flex-row items-center gap-3 px-4 py-3 border-t border-border/50 hover:bg-accent/40"
                          accessibilityLabel={t("Add provider")}
                          onPress={() => {
                            addingProvider.set(true);
                            
                          }}
                        >
                          <Icon name="plus" size={15} />
                          <Text class="text-sm text-muted-foreground">
                            {t("Add provider")}
                          </Text>
                        </Button>
                      </View>
                    </Scroll>
                  </View>

                  {/* Right flat detail pane (ProviderInstanceCard mode="editor") */}
                  <View class="flex-1 min-w-0 bg-card">
                    {selectedInstance() ? (
                      <Scroll class="flex-1">
                        <View class="py-4 gap-6">
                          {/* Section 1: Provider identity, status, display name, usage access */}
                          <View>
                            {/* Instance header row */}
                            <View class="flex-row items-center justify-between gap-2 px-4 pb-2.5">
                              <View class="flex-row items-center gap-2 min-w-0">
                                <View class="size-5 items-center justify-center shrink-0">
                                  {brandIconName(selectedInstance()!.driver) ? (
                                    <Icon
                                      name={brandIconName(selectedInstance()!.driver)!}
                                      size={16}
                                      scheme={
                                        props.settings.mode === "system"
                                          ? colorScheme()
                                          : props.settings.mode
                                      }
                                    />
                                  ) : (
                                    <Text class="text-xs font-semibold text-muted-foreground">
                                      {selectedInstance()!.displayName.slice(0, 1).toUpperCase()}
                                    </Text>
                                  )}
                                </View>
                                <Text class="text-base font-semibold text-foreground">
                                  {selectedInstance()!.displayName}
                                </Text>
                              </View>
                              <View class="flex-row items-center gap-1.5 shrink-0">
                                {getProviderVersionLabel(probeOf(selectedInstance()!)?.version) ? (
                                  <Text class="text-xs font-mono text-muted-foreground">
                                    {getProviderVersionLabel(probeOf(selectedInstance()!)?.version)}
                                  </Text>
                                ) : null}
                                {renderAdvisory(selectedInstance()!)}
                                {isDefaultInstanceDirty(selectedInstance()!) ? (
                                  <Button
                                    class="size-6 items-center justify-center rounded-md hover:bg-accent"
                                    accessibilityLabel={t("Reset to default")}
                                    onPress={() => {
                                      const inst = selectedInstance()!;
                                      void AlertDialog.show({
                                        title: t("Reset the %{provider} provider to its defaults?", {
                                          provider: inst.displayName,
                                        }),
                                        description: t(
                                          "Its saved settings, including any custom binary path, will be removed.",
                                        ),
                                        actions: [
                                          { id: "cancel", label: t("Cancel"), role: "cancel" },
                                          { id: "reset", label: t("Reset"), role: "destructive" },
                                        ],
                                      })
                                        .then((r) => {
                                          if (r.action === "reset") resetDefaultInstance(inst);
                                        })
                                        .catch(() => {});
                                    }}
                                  >
                                    <Icon name="undo-2" size={13} />
                                  </Button>
                                ) : null}
                                {!isDefaultInstance(selectedInstance()!) ? (
                                  <Button
                                    class="h-6 px-1.5 flex-row items-center gap-1 rounded-md hover:bg-accent"
                                    accessibilityLabel={t("Delete provider")}
                                    onPress={() => {
                                      const inst = selectedInstance()!;
                                      void AlertDialog.show({
                                        title: t("Remove the %{provider} provider instance?", {
                                          provider: inst.displayName,
                                        }),
                                        description: t(
                                          "Its saved settings, including any custom binary path, will be removed.",
                                        ),
                                        actions: [
                                          { id: "cancel", label: t("Cancel"), role: "cancel" },
                                          { id: "remove", label: t("Remove"), role: "destructive" },
                                        ],
                                      })
                                        .then((r) => {
                                          if (r.action !== "remove") return;
                                          props.onProvidersChange(
                                            props.providers.filter((i) => i.id !== inst.id),
                                          );
                                          selectedProvider.set("opencode");
                                        })
                                        .catch(() => {});
                                    }}
                                  >
                                    <Icon name="trash-2" size={13} color="#dc2626" />
                                  </Button>
                                ) : null}
                              </View>
                            </View>

                            {/* Row: Status (stacked vertically, matching ProviderInstanceCard) */}
                            <View class="px-4 py-3 gap-1">
                              <Text class="text-sm font-medium text-foreground">
                                {t("Status")}
                              </Text>
                              <View class="flex-row items-center gap-1.5">
                                {providerStatusInfo(selectedInstance()!).key === "warning" ||
                                providerStatusInfo(selectedInstance()!).key === "error" ? (
                                  <View
                                    class="size-1.5 rounded-full shrink-0"
                                    style={{
                                      backgroundColor:
                                        STATUS_DOT_COLORS[providerStatusInfo(selectedInstance()!).key],
                                    }}
                                  />
                                ) : null}
                                <Text class="text-xs text-muted-foreground">
                                  {providerStatusInfo(selectedInstance()!).detail
                                    ? `${providerStatusInfo(selectedInstance()!).headline} · ${providerStatusInfo(selectedInstance()!).detail}`
                                    : providerStatusInfo(selectedInstance()!).headline}
                                </Text>
                              </View>
                            </View>

                            {/* Row: Display name */}
                            <View class="flex-row items-center justify-between gap-4 px-4 py-3 border-t border-border/50">
                              <Text class="text-sm font-medium text-foreground">
                                {t("Display name")}
                              </Text>
                              <View class="flex-row items-center gap-2 shrink-0">
                                <Menu
                                  trigger={
                                    <View
                                      class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                      accessibilityLabel={t("Accent color")}
                                    >
                                      {selectedInstance()!.accentColor ? (
                                        <View
                                          class="size-3.5 rounded-full"
                                          style={{ backgroundColor: selectedInstance()!.accentColor }}
                                        />
                                      ) : (
                                        <Icon name="plus" size={13} />
                                      )}
                                    </View>
                                  }
                                  popupClass="min-w-40 rounded-lg bg-popover border border-border p-1 shadow-md"
                                >
                                  {["#2563eb", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#0f766e"].map((color) => (
                                    <MenuItem
                                      class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                                      onSelect={() => updateInstance(selectedInstance()!.id, { accentColor: color })}
                                    >
                                      <View class="size-3.5 rounded-full" style={{ backgroundColor: color }} />
                                      <Text class="flex-1 font-mono text-xs">{color}</Text>
                                      {selectedInstance()!.accentColor === color ? (
                                        <Icon name="check" size={14} />
                                      ) : null}
                                    </MenuItem>
                                  ))}
                                  <MenuItem
                                    class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                                    onSelect={() => updateInstance(selectedInstance()!.id, { accentColor: undefined })}
                                  >
                                    <Text>{t("Clear accent color")}</Text>
                                  </MenuItem>
                                </Menu>
                                <Input
                                  value={displayNameDraft()}
                                  onChange={(e) => displayNameDraft.set(e.value)}
                                  onBlur={() => {
                                    const next = displayNameDraft().trim();
                                    if (next && next !== selectedInstance()!.displayName) {
                                      updateInstance(selectedInstance()!.id, { displayName: next });
                                    }
                                  }}
                                  placeholder={selectedInstance()!.displayName}
                                  accessibilityLabel={t("Display name")}
                                  class="w-[224px] h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                                />
                              </View>
                            </View>

                            {/* Row: Usage access */}
                            <View class="flex-row items-center justify-between gap-4 px-4 py-3 border-t border-border/50">
                              <View class="flex-1 gap-0.5 min-w-0">
                                <Text class="text-sm font-medium text-foreground">
                                  {t("Usage access")}
                                </Text>
                                <Text class="text-xs text-muted-foreground">
                                  {usageAccessDescriptionFor(selectedInstance()!.driver)}
                                </Text>
                              </View>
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
                            </View>
                          </View>

                          {/* Section 2: Setup (only shown when this driver has install, auth, or dedicated env fields — matches ProviderInstanceCard.tsx) */}
                          {showSetupInstallFor(selectedInstance()!) ||
                          showAccountFor(selectedInstance()!) ||
                          envFieldsFor(selectedInstance()!).length > 0 ? (
                            <View>
                              <Text class="px-4 pb-2 text-base font-semibold text-foreground">
                                {t("Setup")}
                              </Text>
                              {showSetupInstallFor(selectedInstance()!) ? (
                                <View class="flex-row items-center justify-between gap-4 px-4 py-3">
                                  <View class="flex-1 gap-0.5 min-w-0">
                                    <Text class="text-sm font-medium text-foreground">
                                      {t("Runtime")}
                                    </Text>
                                    <Text class="text-xs text-muted-foreground">
                                      {t("Install and run %{name}.", {
                                        name: selectedInstance()!.displayName,
                                      })}
                                    </Text>
                                  </View>
                                  <Button
                                    class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent shrink-0"
                                    accessibilityLabel={t("Install %{name}", {
                                      name: selectedInstance()!.displayName,
                                    })}
                                    onPress={() => props.onInstallRequest(selectedInstance()!)}
                                  >
                                    <Text class="text-xs font-medium text-foreground">
                                      {t("Install %{name}", {
                                        name: selectedInstance()!.displayName,
                                      })}
                                    </Text>
                                  </Button>
                                </View>
                              ) : null}
                              {showAccountFor(selectedInstance()!) ? (
                                <>
                                <View
                                  class={
                                    "flex-row items-center justify-between gap-4 px-4 py-3" +
                                    (showSetupInstallFor(selectedInstance()!)
                                      ? " border-t border-border/50"
                                      : "")
                                  }
                                >
                                  <View class="flex-1 gap-0.5 min-w-0">
                                    <Text class="text-sm font-medium text-foreground">
                                      {t("Account")}
                                    </Text>
                                    {accountDescriptionNode(selectedInstance()!)}
                                  </View>
                                  <View class="flex-row items-center gap-1.5 shrink-0">
                                    {accountKindFor(
                                      selectedInstance()!,
                                      probeOf(selectedInstance()!),
                                    ) === "signedIn" &&
                                    logoutCommandFor(selectedInstance()!) &&
                                    signOutForId() !== selectedInstance()!.id ? (
                                      <Button
                                        class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                        accessibilityLabel={t("Sign out")}
                                        onPress={() => signOutInstance(selectedInstance()!)}
                                      >
                                        <Text class="text-xs text-foreground">{t("Sign out")}</Text>
                                      </Button>
                                    ) : null}
                                    {primaryAccountButton(selectedInstance()!)}
                                  </View>
                                </View>
                                {signOutForId() === selectedInstance()!.id ? (
                                  <View class="flex-row items-center gap-2 px-4 py-2 border-t border-border/50">
                                    <Text class="flex-1 text-xs text-muted-foreground">
                                      {t(
                                        "Sign out of %{provider} on %{environment}? This stops running threads that share this sign-in. Thread history is kept.",
                                        {
                                          provider: selectedInstance()!.displayName,
                                          environment: machineName() ?? t("This machine"),
                                        },
                                      )}
                                    </Text>
                                    <Button
                                      class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                      accessibilityLabel={t("Cancel")}
                                      onPress={() => signOutForId.set(null)}
                                    >
                                      <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                                    </Button>
                                    <Button
                                      class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                      accessibilityLabel={t("Sign out")}
                                      onPress={() => void confirmSignOut(selectedInstance()!)}
                                    >
                                      <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
                                        {t("Sign out")}
                                      </Text>
                                    </Button>
                                  </View>
                                ) : null}
                                </>
                              ) : null}
                              {envFieldsFor(selectedInstance()!).map((ef, idx) => (
                                <View
                                  class={`flex-row items-center justify-between gap-4 px-4 py-3 ${
                                    idx > 0 ||
                                    showSetupInstallFor(selectedInstance()!) ||
                                    showSetupAccountFor(selectedInstance()!)
                                      ? "border-t border-border/50"
                                      : ""
                                  }`}
                                >
                                  <View class="flex-1 gap-0.5 min-w-0">
                                    <Text class="text-sm font-medium text-foreground">
                                      {t(ef.label)}
                                    </Text>
                                    <Text class="text-xs text-muted-foreground">
                                      {t(ef.description)}
                                    </Text>
                                  </View>
                                  <View class="w-[224px] shrink-0">
                                    <DraftInput
                                      value={
                                        selectedInstance()!.env.find((e) => e.name === ef.name)
                                          ?.value ?? ""
                                      }
                                      onChange={(v) =>
                                        setDedicatedEnvField(selectedInstance()!, ef.name, v)
                                      }
                                      placeholder={t(ef.placeholder)}
                                      accessibilityLabel={t(ef.label)}
                                    />
                                  </View>
                                </View>
                              ))}
                            </View>
                          ) : null}

                          {/* Section 3: Runtime (schema-driven per driver, matching ProviderSettingsForm.tsx) */}
                          {runtimeFieldsFor(selectedInstance()!).length > 0 ? (
                            <View>
                              <Text class="px-4 pb-2 text-base font-semibold text-foreground">
                                {t("Runtime")}
                              </Text>
                              {runtimeFieldsFor(selectedInstance()!).map((field, idx) => (
                                <View
                                  class={`flex-row items-center justify-between gap-4 px-4 py-3 ${
                                    idx > 0 ? "border-t border-border/50" : ""
                                  }`}
                                >
                                  <View class="flex-1 gap-0.5 min-w-0">
                                    <Text class="text-sm font-medium text-foreground">
                                      {t(field.label)}
                                    </Text>
                                    {field.description ? (
                                      <Text class="text-xs text-muted-foreground">
                                        {field.description}
                                      </Text>
                                    ) : null}
                                  </View>
                                  <View class="w-[224px] shrink-0">
                                    {field.control === "select" && field.options ? (
                                      <Select
                                        class="w-full"
                                        placement="bottom"
                                        align="end"
                                        cover={false}
                                        popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                                        listClass="max-h-[320px]"
                                        itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                                        trigger={
                                          <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5">
                                            <Text class="flex-1 text-sm text-foreground">
                                              {t(
                                                (
                                                  field.options.find(
                                                    (o) =>
                                                      o.value ===
                                                      readRuntimeField(
                                                        selectedInstance()!,
                                                        field.key,
                                                        field.defaultValue,
                                                      ),
                                                  ) ?? field.options[0]
                                                ).label,
                                              )}
                                            </Text>
                                            <Icon name="chevron-down" size={14} />
                                          </View>
                                        }
                                        value={readRuntimeField(
                                          selectedInstance()!,
                                          field.key,
                                          field.defaultValue,
                                        )}
                                        onChange={(e) => {
                                          if (e.value != null) {
                                            writeRuntimeField(
                                              selectedInstance()!,
                                              field.key,
                                              e.value,
                                            );
                                          }
                                        }}
                                        items={field.options.map((o) => ({
                                          value: o.value,
                                          title: t(o.label),
                                        }))}
                                        accessibilityLabel={t(field.label)}
                                      />
                                    ) : (
                                      <DraftInput
                                        value={readRuntimeField(
                                          selectedInstance()!,
                                          field.key,
                                          field.defaultValue,
                                        )}
                                        onChange={(v) =>
                                          writeRuntimeField(selectedInstance()!, field.key, v)
                                        }
                                        placeholder={field.placeholder ?? ""}
                                        accessibilityLabel={t(field.label)}
                                      />
                                    )}
                                  </View>
                                </View>
                              ))}
                            </View>
                          ) : null}

                          {/* Section 4: Environment -> Variables (ProviderEnvironmentSection) */}
                          <View>
                            <Text class="px-4 pb-2 text-base font-semibold text-foreground">
                              {t("Environment")}
                            </Text>
                            <View class="px-4 py-3 gap-3">
                              <View class="flex-row items-center justify-between gap-4">
                                <View class="flex-1 gap-0.5 min-w-0">
                                  <Text class="text-sm font-medium text-foreground">
                                    {t("Variables")}
                                  </Text>
                                  <Text class="text-xs text-muted-foreground">
                                    {t("API keys, base URLs, and other per-instance CLI settings.")}
                                  </Text>
                                </View>
                                <Button
                                  class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent shrink-0"
                                  accessibilityLabel={t("Add variable")}
                                  onPress={() =>
                                    updateGenericEnv(selectedInstance()!, [
                                      ...genericEnvFor(selectedInstance()!),
                                      { name: "", value: "" },
                                    ])
                                  }
                                >
                                  <Icon name="plus" size={12} />
                                  <Text class="text-xs font-medium text-foreground">
                                    {t("Add variable")}
                                  </Text>
                                </Button>
                              </View>
                              {genericEnvFor(selectedInstance()!).length > 0 ? (
                                <View class="gap-2">
                                  {genericEnvFor(selectedInstance()!).map((ev, idx) => (
                                    <View class="flex-row items-center gap-2">
                                      <Input
                                        value={ev.name}
                                        onChange={(e) =>
                                          updateGenericEnv(
                                            selectedInstance()!,
                                            genericEnvFor(selectedInstance()!).map((x, xi) =>
                                              xi === idx ? { ...x, name: e.value } : x,
                                            ),
                                          )
                                        }
                                        placeholder="ENV_VAR_NAME"
                                        accessibilityLabel={t("Environment variables")}
                                        class="w-[176px] h-8 rounded-md border border-border bg-background px-2.5 font-mono text-xs text-foreground"
                                      />
                                      <Input
                                        value={ev.value}
                                        onChange={(e) =>
                                          updateGenericEnv(
                                            selectedInstance()!,
                                            genericEnvFor(selectedInstance()!).map((x, xi) =>
                                              xi === idx ? { ...x, value: e.value } : x,
                                            ),
                                          )
                                        }
                                        placeholder="Value"
                                        accessibilityLabel={t("Environment variables")}
                                        class="flex-1 h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
                                      />
                                      <Button
                                        class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                        accessibilityLabel={t("Remove")}
                                        onPress={() =>
                                          updateGenericEnv(
                                            selectedInstance()!,
                                            genericEnvFor(selectedInstance()!).filter(
                                              (_, xi) => xi !== idx,
                                            ),
                                          )
                                        }
                                      >
                                        <Icon name="x" size={13} />
                                      </Button>
                                    </View>
                                  ))}
                                </View>
                              ) : null}
                            </View>
                          </View>

                          {/* Section 5: Models (ProviderModelsSection) */}
                          <View>
                            <Text class="px-4 pb-2 text-base font-semibold text-foreground">
                              {t("Models")}
                            </Text>
                            <View class="px-4 py-2 gap-3">
                              <Text class="text-xs text-muted-foreground">
                                {t(
                                  "Model preferences and custom models are saved on the selected environment and shared across connected devices.",
                                )}
                              </Text>
                              {/* Toolbar: filter + bulk toggle + count + add custom model */}
                              <View class="flex-row items-center gap-2">
                                {modelsForInstance(selectedInstance()!).length > 6 ? (
                                  <Input
                                    value={modelFilter()}
                                    onChange={(e) => modelFilter.set(e.value)}
                                    placeholder={t("Filter models")}
                                    accessibilityLabel={t("Filter models")}
                                    class="w-[180px] h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                                  />
                                ) : null}
                                {modelsForInstance(selectedInstance()!).some((r) => !r.isCustom) ? (
                                  <Button
                                    class="h-7 px-2 items-center justify-center rounded-md hover:bg-accent"
                                    accessibilityLabel={
                                      modelsForInstance(selectedInstance()!)
                                        .filter((r) => !r.isCustom)
                                        .every((r) =>
                                          (selectedInstance()!.hiddenModels ?? []).includes(r.key),
                                        )
                                        ? t("Enable all")
                                        : t("Disable all")
                                    }
                                    onPress={() => {
                                      const inst = selectedInstance()!;
                                      const rows = modelsForInstance(inst);
                                      const builtInKeys = rows
                                        .filter((r) => !r.isCustom)
                                        .map((r) => r.key);
                                      const hidden = inst.hiddenModels ?? [];
                                      const allHidden =
                                        builtInKeys.length > 0 &&
                                        builtInKeys.every((k) => hidden.includes(k));
                                      updateInstance(inst.id, {
                                        hiddenModels: allHidden
                                          ? hidden.filter((k) => !builtInKeys.includes(k))
                                          : [...new Set([...hidden, ...builtInKeys])],
                                      });
                                    }}
                                  >
                                    <Text class="text-xs text-muted-foreground">
                                      {modelsForInstance(selectedInstance()!)
                                        .filter((r) => !r.isCustom)
                                        .every((r) =>
                                          (selectedInstance()!.hiddenModels ?? []).includes(r.key),
                                        ) &&
                                      modelsForInstance(selectedInstance()!).some((r) => !r.isCustom)
                                        ? t("Enable all")
                                        : t("Disable all")}
                                    </Text>
                                  </Button>
                                ) : null}
                                <Text class="text-xs text-muted-foreground">
                                  {(() => {
                                    const inst = selectedInstance()!;
                                    const rows = modelsForInstance(inst);
                                    const favCount = rows.filter((r) =>
                                      props.favorites.includes(
                                        r.isCustom
                                          ? `${r.providerId || inst.driver}/${r.slug}`
                                          : `${r.providerId}/${r.slug}`,
                                      ),
                                    ).length;
                                    const hiddenCount = rows.filter(
                                      (r) =>
                                        !r.isCustom &&
                                        (inst.hiddenModels ?? []).includes(r.key),
                                    ).length;
                                    let text =
                                      rows.length === 1
                                        ? t("%{count} model", { count: "1" })
                                        : t("%{count} models", { count: String(rows.length) });
                                    if (favCount > 0) {
                                      text +=
                                        " · " +
                                        (favCount === 1
                                          ? t("%{count} favorite", { count: "1" })
                                          : t("%{count} favorites", {
                                              count: String(favCount),
                                            }));
                                    }
                                    if (hiddenCount > 0) {
                                      text += " · " + t("%{count} hidden", { count: String(hiddenCount) });
                                    }
                                    return text;
                                  })()}
                                </Text>
                                <View class="flex-1" />
                                {selectedInstance()!.driver !== "antigravity" && !addingCustomModel() ? (
                                  <Button
                                    class="h-7 px-2 flex-row items-center gap-1 rounded-md hover:bg-accent"
                                    accessibilityLabel={t("Add custom model")}
                                    onPress={() => {
                                      addingCustomModel.set(true);
                                      customModelError.set("");
                                    }}
                                  >
                                    <Icon name="plus" size={12} />
                                    <Text class="text-xs text-muted-foreground">
                                      {t("Add custom model")}
                                    </Text>
                                  </Button>
                                ) : null}
                              </View>

                              {/* Model rows: grouped favorites / visible / hidden,
                                  capability labels, reorder (ProviderModelsSection) */}
                              <View>
                                {(() => {
                                  const inst = selectedInstance()!;
                                  const q = modelFilter().trim().toLowerCase();
                                  const all = modelsForInstance(inst);
                                  const hiddenSet = new Set(inst.hiddenModels ?? []);
                                  const favKeyOf = (r: typeof all[number]) =>
                                    r.isCustom
                                      ? `${r.providerId || inst.driver}/${r.slug}`
                                      : `${r.providerId}/${r.slug}`;
                                  const isFavRow = (r: typeof all[number]) =>
                                    props.favorites.includes(favKeyOf(r));
                                  const isHiddenRow = (r: typeof all[number]) =>
                                    !r.isCustom && hiddenSet.has(r.key);
                                  const groupOf = (r: typeof all[number]) =>
                                    isFavRow(r) ? "favorite" : isHiddenRow(r) ? "hidden" : "visible";
                                  const groupedAll = [
                                    ...all.filter(isFavRow),
                                    ...all.filter((r) => !isFavRow(r) && !isHiddenRow(r)),
                                    ...all.filter((r) => !isFavRow(r) && isHiddenRow(r)),
                                  ];
                                  const filtered = q
                                    ? groupedAll.filter(
                                        (r) =>
                                          r.label.toLowerCase().includes(q) ||
                                          r.slug.toLowerCase().includes(q),
                                      )
                                    : groupedAll;
                                  if (!filtered.length) {
                                    return (
                                      <Text class="py-2 text-xs text-muted-foreground">
                                        {q
                                          ? t("No models match.")
                                          : t("No models reported for this provider yet.")}
                                      </Text>
                                    );
                                  }
                                  const favoriteCount = all.filter(isFavRow).length;
                                  const flagMissingReasoning = all.some(
                                    (r) => !r.isCustom && (r.efforts?.length ?? 0) > 1,
                                  );
                                  const moveRow = (rowKey: string, dir: -1 | 1) => {
                                    const idx = groupedAll.findIndex((r) => r.key === rowKey);
                                    const other = groupedAll[idx + dir];
                                    if (!other || groupOf(other) !== groupOf(groupedAll[idx])) return;
                                    const next = groupedAll.map((r) => r.key);
                                    [next[idx], next[idx + dir]] = [next[idx + dir], next[idx]];
                                    updateInstance(inst.id, { modelOrder: next });
                                  };
                                  const out: JSX.Element[] = [];
                                  filtered.forEach((row, idx) => {
                                    const hidden = isHiddenRow(row);
                                    const isFav = isFavRow(row);
                                    const g = groupOf(row);
                                    if (
                                      row.isCustom &&
                                      editingCustomSlug() === row.slug &&
                                      customEditDraft()
                                    ) {
                                      out.push(renderCustomEditor(inst));
                                      return;
                                    }
                                    const starts = idx === 0 || groupOf(filtered[idx - 1]) !== g;
                                    const headerLabel =
                                      g === "favorite" && favoriteCount > 0
                                        ? t("Favorites")
                                        : g === "visible" && favoriteCount > 0
                                          ? t("All")
                                          : g === "hidden"
                                            ? t("Hidden from picker")
                                            : null;
                                    if (starts && headerLabel) {
                                      out.push(
                                        <Text
                                          class={`px-2 pb-1.5 text-[10px] text-muted-foreground ${idx === 0 ? "pt-1" : "pt-5"}`}
                                        >
                                          {headerLabel}
                                        </Text>,
                                      );
                                    }
                                    const canUp =
                                      !q && !hidden && idx > 0 && groupOf(filtered[idx - 1]) === g;
                                    const canDown =
                                      !q &&
                                      !hidden &&
                                      idx < filtered.length - 1 &&
                                      groupOf(filtered[idx + 1]) === g;
                                    const showNoReasoning =
                                      !row.isCustom &&
                                      flagMissingReasoning &&
                                      (row.efforts?.length ?? 0) <= 1 &&
                                      row.slug !== "default" &&
                                      row.slug !== "auto";
                                    out.push(
                                      <View
                                        class={`flex-row items-center gap-2 h-7 rounded-md px-2 hover:bg-muted/30 ${
                                          hidden ? "opacity-50" : ""
                                        }`}
                                      >
                                        <Button
                                          class="size-6 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                                          accessibilityLabel={t("Favorite %{label}", {
                                            label: row.label,
                                          })}
                                          onPress={() => props.onToggleFavoriteModel(favKeyOf(row))}
                                        >
                                          <Icon
                                            name="star"
                                            size={12}
                                            color={isFav ? "#d97706" : "#a1a1aa"}
                                          />
                                        </Button>
                                        <View class="flex-1 flex-row items-baseline gap-2 min-w-0">
                                          <Text
                                            class={`shrink-0 text-xs ${
                                              hidden
                                                ? "text-muted-foreground"
                                                : "text-foreground/90"
                                            }`}
                                            style={{ numberOfLines: 1 }}
                                          >
                                            {row.label}
                                          </Text>
                                          {row.label !== row.slug ? (
                                            <Text
                                              class="flex-1 text-[10px] text-muted-foreground/70 font-mono"
                                              style={{ numberOfLines: 1 }}
                                            >
                                              {row.slug}
                                            </Text>
                                          ) : null}
                                          {row.isCustom ? (
                                            <Text class="shrink-0 text-[10px] text-muted-foreground/70">
                                              {t("custom")}
                                            </Text>
                                          ) : null}
                                        </View>
                                        {showNoReasoning ? (
                                          <Text class="shrink-0 text-[10px] text-muted-foreground/70">
                                            {t("No reasoning")}
                                          </Text>
                                        ) : null}
                                        <View class="flex-row shrink-0 items-center gap-0.5">
                                          {!hidden && !q ? (
                                            <>
                                              <Button
                                                class={`size-6 items-center justify-center rounded-md hover:bg-accent ${canUp ? "" : "opacity-40"}`}
                                                disabled={!canUp}
                                                accessibilityLabel={t("Move %{name} up", { name: row.label })}
                                                tooltip={t("Move up")}
                                                onPress={() => moveRow(row.key, -1)}
                                              >
                                                <Icon name="chevron-up" size={12} />
                                              </Button>
                                              <Button
                                                class={`size-6 items-center justify-center rounded-md hover:bg-accent ${canDown ? "" : "opacity-40"}`}
                                                disabled={!canDown}
                                                accessibilityLabel={t("Move %{name} down", { name: row.label })}
                                                tooltip={t("Move down")}
                                                onPress={() => moveRow(row.key, 1)}
                                              >
                                                <Icon name="chevron-down" size={12} />
                                              </Button>
                                            </>
                                          ) : null}
                                          {row.isCustom ? (
                                            <>
                                            <Button
                                              class="size-6 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                              accessibilityLabel={t("Edit %{name}", {
                                                name: row.slug,
                                              })}
                                              tooltip={t("Edit name and options")}
                                              onPress={() => {
                                                const entry = (inst.customModels ?? []).find(
                                                  (c) => c.slug === row.slug,
                                                );
                                                if (!entry) return;
                                                editingCustomSlug.set(row.slug);
                                                customEditError.set("");
                                                customEditDraft.set(draftFromDefinition(entry));
                                              }}
                                            >
                                              <Icon name="pencil" size={12} />
                                            </Button>
                                            <Button
                                              class="size-6 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                              accessibilityLabel={t("Delete custom model")}
                                              onPress={() =>
                                                updateInstance(inst.id, {
                                                  customModels: (inst.customModels ?? []).filter(
                                                    (c) => c.slug !== row.slug,
                                                  ),
                                                  modelOrder: (inst.modelOrder ?? []).filter(
                                                    (k) => k !== row.key,
                                                  ),
                                                })
                                              }
                                            >
                                              <Icon name="x" size={12} />
                                            </Button>
                                          </>
                                          ) : null}
                                        </View>
                                        <Switch
                                          trackClass={SWITCH_TRACK}
                                          thumbClass={SWITCH_THUMB}
                                          checked={!hidden}
                                          disabled={row.isCustom}
                                          accessibilityLabel={
                                            hidden ? t("Show model") : t("Hide model")
                                          }
                                          onChange={(e) => {
                                            if (row.isCustom) return;
                                            const nextHidden = e.checked
                                              ? (inst.hiddenModels ?? []).filter(
                                                  (k) => k !== row.key,
                                                )
                                              : [
                                                  ...new Set([
                                                    ...(inst.hiddenModels ?? []),
                                                    row.key,
                                                  ]),
                                                ];
                                            updateInstance(inst.id, {
                                              hiddenModels: nextHidden,
                                            });
                                          }}
                                        />
                                      </View>,
                                    );
                                  });
                                  return out;
                                })()}
                              </View>

                              {/* Inline custom model input (only shown when + Add custom model clicked) */}
                              {selectedInstance()!.driver !== "antigravity" &&
                              addingCustomModel() ? (
                                <View class="flex-row items-center gap-2 pt-1">
                                  <Input
                                    value={customSlugDraft()}
                                    onChange={(e) => {
                                      customSlugDraft.set(e.value);
                                      customModelError.set("");
                                    }}
                                    placeholder="model-slug"
                                    accessibilityLabel={t("Custom model slug")}
                                    class="flex-1 h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                                  />
                                  <Button
                                    class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                                    accessibilityLabel={t("Add")}
                                    onPress={() => {
                                      const inst = selectedInstance()!;
                                      const slug = customSlugDraft().trim();
                                      if (!slug) {
                                        customModelError.set(t("Enter a model slug."));
                                        return;
                                      }
                                      const exists =
                                        (inst.customModels ?? []).some((c) => c.slug === slug) ||
                                        modelsForInstance(inst).some(
                                          (r) => !r.isCustom && r.slug === slug,
                                        );
                                      if (exists) {
                                        customModelError.set(
                                          t("A model with that slug already exists."),
                                        );
                                        return;
                                      }
                                      updateInstance(inst.id, {
                                        customModels: [...(inst.customModels ?? []), { slug }],
                                      });
                                      customSlugDraft.set("");
                                      customModelError.set("");
                                      addingCustomModel.set(false);
                                    }}
                                  >
                                    <Text class="text-xs font-medium text-foreground">
                                      {t("Add")}
                                    </Text>
                                  </Button>
                                  <Button
                                    class="h-8 px-2.5 items-center justify-center rounded-md hover:bg-accent"
                                    accessibilityLabel={t("Cancel")}
                                    onPress={() => {
                                      customSlugDraft.set("");
                                      customModelError.set("");
                                      addingCustomModel.set(false);
                                    }}
                                  >
                                    <Text class="text-xs text-muted-foreground">
                                      {t("Cancel")}
                                    </Text>
                                  </Button>
                                </View>
                              ) : null}
                              {customModelError() ? (
                                <Text class="text-xs text-red-600">{customModelError()}</Text>
                              ) : null}
                            </View>
                          </View>
                        </View>
                      </Scroll>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* Top-level Section 2: Usage data providers (UsageProviderSettings.tsx) */}
              <View class="gap-2.5">
                <View class="flex-row items-center justify-between gap-2 px-1">
                  <Text class="text-base font-semibold text-foreground">
                    {t("Usage data providers")}
                  </Text>
                  <View class="flex-row items-center gap-2">
                    <Button
                      class="h-7 px-2.5 flex-row items-center gap-1 rounded-md border border-border bg-background hover:bg-accent"
                      accessibilityLabel={t("Add hub")}
                      onPress={() => {
                        usageAdding.set("cliproxy");
                        usageUrlDraft.set("");
                        usageKeyDraft.set("");
                        usageLabelDraft.set("");
                      }}
                    >
                      <Icon name="plus" size={12} />
                      <Text class="text-xs font-medium text-foreground">{t("Add hub")}</Text>
                    </Button>
                    <Button
                      class="h-7 px-2.5 flex-row items-center gap-1 rounded-md border border-border bg-background hover:bg-accent"
                      accessibilityLabel={t("Add HTTP source")}
                      onPress={() => {
                        usageAdding.set("http");
                        usageUrlDraft.set("");
                        usageKeyDraft.set("");
                        usageLabelDraft.set("");
                      }}
                    >
                      <Icon name="plus" size={12} />
                      <Text class="text-xs font-medium text-foreground">
                        {t("Add HTTP source")}
                      </Text>
                    </Button>
                  </View>
                </View>
                <View class="rounded-xl border border-border bg-card overflow-hidden">
                  {usageAdding() ? (
                    <View class="flex-col gap-3 px-4 py-3.5 border-b border-border/50">
                      <View class="flex-col gap-1.5">
                        <Text class="text-sm font-medium text-foreground">
                          {usageAdding() === "http" ? t("Endpoint URL") : t("Hub URL")}
                        </Text>
                        <Input
                          value={usageUrlDraft()}
                          onChange={(e) => usageUrlDraft.set(e.value)}
                          placeholder="https://hub.example.ts.net:8318"
                          accessibilityLabel={
                            usageAdding() === "http" ? t("Endpoint URL") : t("Hub URL")
                          }
                          class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                        />
                      </View>
                      <View class="flex-col gap-1.5">
                        <Text class="text-sm font-medium text-foreground">
                          {usageAdding() === "http"
                            ? t("Bearer token (optional)")
                            : t("Management key")}
                        </Text>
                        <Input
                          value={usageKeyDraft()}
                          onChange={(e) => usageKeyDraft.set(e.value)}
                          accessibilityLabel={
                            usageAdding() === "http"
                              ? t("Bearer token (optional)")
                              : t("Management key")
                          }
                          class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                        />
                      </View>
                      <View class="flex-col gap-1.5">
                        <Text class="text-sm font-medium text-foreground">
                          {t("Label (optional)")}
                        </Text>
                        <Input
                          value={usageLabelDraft()}
                          onChange={(e) => usageLabelDraft.set(e.value)}
                          placeholder={t("Defaults to the hub's host name")}
                          accessibilityLabel={t("Label (optional)")}
                          class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                        />
                      </View>
                      <View class="flex-row gap-2">
                        <Button
                          class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                          accessibilityLabel={t("Cancel")}
                          onPress={() => usageAdding.set("")}
                        >
                          <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                        </Button>
                        <Button
                          class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                          accessibilityLabel={
                            usageAdding() === "http" ? t("Add source") : t("Add hub")
                          }
                          disabled={!usageCanSave()}
                          onPress={() => {
                            if (!usageCanSave()) return;
                            const kind = usageAdding() === "http" ? "http" : "cliproxy";
                            const url = usageUrlDraft().trim();
                            const id = sourceIdFromUrl(url, props.usageSources, kind);
                            const label = usageLabelDraft().trim();
                            const entry: UsageSource = {
                              id,
                              kind,
                              ...(label ? { label } : {}),
                              url,
                              key: usageKeyDraft().trim(),
                              enabled: true,
                            };
                            props.onUsageSourcesChange([
                              ...props.usageSources.filter((x) => x.id !== id),
                              entry,
                            ]);
                            usageAdding.set("");
                            usageUrlDraft.set("");
                            usageKeyDraft.set("");
                            usageLabelDraft.set("");
                          }}
                        >
                          <Text class="text-xs font-medium text-primary-foreground">
                            {usageAdding() === "http" ? t("Add source") : t("Add hub")}
                          </Text>
                        </Button>
                      </View>
                    </View>
                  ) : null}
                  {props.usageSources.length === 0 ? (
                    <View class="px-4 py-3.5">
                      <Text class="text-sm font-medium text-foreground">
                        {t("No usage sources configured.")}
                      </Text>
                    </View>
                  ) : (
                    props.usageSources.map((src, idx) => {
                      const label = usageSourceLabelOf(src);
                      const kindLabel = src.kind === "http" ? t("HTTP quota source") : t("CLI Proxy");
                      const description =
                        (src.enabled ? kindLabel : kindLabel + " · " + t("Disabled")) +
                        (label !== src.url ? " · " + src.url : "");
                      const snapshot = usageSnapshotOf(src);
                      return (
                        <View class={idx > 0 ? "border-t border-border/50" : ""}>
                          {usageRemoving() === src.id ? (
                            <View class="flex-col gap-2 px-4 py-3.5">
                              <Text class="text-sm font-medium text-foreground">
                                {t("Remove %{label}?", { label })}
                              </Text>
                              <Text class="text-xs text-muted-foreground">
                                {t(
                                  "The saved connection and its credentials are removed from this environment.",
                                )}
                              </Text>
                              <View class="flex-row gap-2">
                                <Button
                                  class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                                  accessibilityLabel={t("Cancel")}
                                  onPress={() => usageRemoving.set(null)}
                                >
                                  <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                                </Button>
                                <Button
                                  class="h-8 px-3 items-center justify-center rounded-md border border-red-200 bg-red-600"
                                  accessibilityLabel={t("Remove")}
                                  onPress={() => {
                                    props.onUsageSourcesChange(
                                      props.usageSources.filter((x) => x.id !== src.id),
                                    );
                                    usageRemoving.set(null);
                                  }}
                                >
                                  <Text class="text-xs font-medium text-white">{t("Remove")}</Text>
                                </Button>
                              </View>
                            </View>
                          ) : (
                            <View class="flex-row items-center justify-between gap-4 px-4 py-3">
                              <View class="flex-1 min-w-0 gap-0.5">
                                <Text class="text-sm font-medium text-foreground">{label}</Text>
                                <Text
                                  class="text-xs text-muted-foreground"
                                  style={{ numberOfLines: 1 }}
                                >
                                  {description}
                                </Text>
                              </View>
                              <Button
                                class="h-7 px-2.5 items-center justify-center rounded-md hover:bg-accent shrink-0"
                                accessibilityLabel={t("Remove")}
                                onPress={() => usageRemoving.set(src.id)}
                              >
                                <Text class="text-xs font-medium text-foreground">
                                  {t("Remove")}
                                </Text>
                              </Button>
                            </View>
                          )}
                          {snapshot && snapshot.error ? (
                            <Text class="px-4 pb-3 text-xs text-red-600">
                              {t("Could not read usage from this source.")}
                            </Text>
                          ) : null}
                          {snapshot && !snapshot.error
                            ? snapshot.accounts.map((account) => {
                                const name = account.email || account.plan || account.id;
                                const windowsText = account.windows
                                  .map(
                                    (w) =>
                                      w.label + " " + String(Math.round(w.usedPercent)) + "%",
                                  )
                                  .join(" · ");
                                const creditsText = account.resetCredits
                                  ? String(account.resetCredits.availableCount) +
                                    " " +
                                    t("reset credits available")
                                  : "";
                                const detail =
                                  account.unavailable?.message ||
                                  [windowsText, creditsText].filter(Boolean).join(" · ");
                                return (
                                  <View class="flex-row items-center justify-between gap-4 px-4 pb-2.5">
                                    <Text class="text-xs font-medium text-foreground">
                                      {name}
                                    </Text>
                                    <Text class="text-xs text-muted-foreground">{detail}</Text>
                                  </View>
                                );
                              })
                            : null}
                        </View>
                      );
                    })
                  )}
                </View>
              </View>

              {/* Text generators (TextGeneratorsSettings) */}
              <View class="gap-2.5">
                <View class="flex-row items-center justify-between gap-2 px-1">
                  <Text class="text-base font-semibold text-foreground">{t("Text generators")}</Text>
                  <Button
                    class="h-7 px-2.5 flex-row items-center gap-1 rounded-md border border-border bg-background hover:bg-accent"
                    accessibilityLabel={t("Add generator")}
                    onPress={() => openTgEditor(null)}
                  >
                    <Icon name="plus" size={12} />
                    <Text class="text-xs font-medium text-foreground">{t("Add generator")}</Text>
                  </Button>
                </View>
                <View class="rounded-lg border border-border bg-card">
                  {Object.keys(props.textGenerators).length === 0 && !tgEditing() ? (
                    <View class="px-4 py-3.5 gap-0.5">
                      <Text class="text-sm font-medium text-foreground">
                        {t("No text generators yet")}
                      </Text>
                      <Text class="text-xs text-muted-foreground">
                        {t(
                          "Add a model API to write thread titles, commit messages, and other short text without starting a coding agent.",
                        )}
                      </Text>
                    </View>
                  ) : null}
                  {Object.entries(props.textGenerators).map(([id, entry], idx) => {
                    const name = tgDisplayName(entry);
                    const brand = brandIconName(tgBrand(entry));
                    return (
                      <View
                        class={"flex-row items-center justify-between gap-4 px-4 py-3 " + (idx > 0 ? "border-t border-border/50" : "")}
                      >
                        <View class="flex-1 min-w-0 gap-0.5">
                          <View class="flex-row items-center gap-2.5">
                            {brand ? (
                              <Icon
                                name={brand}
                                size={16}
                                scheme={
                                  props.settings.mode === "system"
                                    ? colorScheme()
                                    : props.settings.mode
                                }
                              />
                            ) : (
                              <Text class="text-xs font-semibold text-muted-foreground">
                                {name.slice(0, 1).toUpperCase()}
                              </Text>
                            )}
                            <Text
                              class="min-w-0 flex-1 text-sm font-medium text-foreground"
                              style={{ numberOfLines: 1 }}
                            >
                              {name}
                            </Text>
                          </View>
                          <Text
                            class="pl-[30px] text-xs text-muted-foreground"
                            style={{ numberOfLines: 1 }}
                          >
                            {(entry.enabled ? "" : t("Off") + " · ") +
                              entry.baseUrl.replace(/^https?:\/\//, "")}
                          </Text>
                        </View>
                        <View class="flex flex-row shrink-0 items-center gap-2">
                          <Menu
                            trigger={
                              <Button
                                class="size-8 items-center justify-center rounded-md hover:bg-accent"
                                accessibilityLabel={t("More actions for %{name}", { name })}
                              >
                                <Icon name="more-vertical" size={16} />
                              </Button>
                            }
                            popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
                          >
                            <MenuItem
                              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                              accessibilityLabel={t("Edit")}
                              onSelect={() => openTgEditor({ id, entry })}
                            >
                              <Text class="flex-1 text-sm text-foreground">{t("Edit")}</Text>
                            </MenuItem>
                            <MenuItem
                              class={
                                "flex-row items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent focus:bg-accent " +
                                (entry.enabled ? "text-foreground" : "text-muted-foreground opacity-50")
                              }
                              accessibilityLabel={t("Show models")}
                              onSelect={() => {
                                if (!entry.enabled) return;
                                tgViewing.set(id);
                                tgModels.set(null);
                                tgModelsError.set("");
                                tgSearchDraft.set("");
                                void tgLoadModels(id, false);
                              }}
                            >
                              <Text class="flex-1 text-sm">{t("Show models")}</Text>
                            </MenuItem>
                            <MenuItem
                              class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-red-600 hover:bg-accent focus:bg-accent"
                              accessibilityLabel={t("Remove")}
                              onSelect={() => {
                                void AlertDialog.show({
                                  title: t("Remove %{name}?", { name }),
                                  description: t(
                                    "This deletes the API key stored on %{environment}. Anything set to use this generator falls back to the text generation model.",
                                    { environment: scopeEnvLabel() },
                                  ),
                                  actions: [
                                    { id: "cancel", label: t("Cancel"), role: "cancel" },
                                    { id: "remove", label: t("Remove"), role: "destructive" },
                                  ],
                                })
                                  .then((r) => {
                                    if (r.action !== "remove") return;
                                    const next = { ...props.textGenerators };
                                    delete next[id];
                                    props.onTextGeneratorsChange(next);
                                    if (tgViewing() === id) tgViewing.set(null);
                                  })
                                  .catch(() => {});
                              }}
                            >
                              <Text class="flex-1 text-sm text-red-600">{t("Remove")}</Text>
                            </MenuItem>
                          </Menu>
                          <Switch
                            trackClass={SWITCH_TRACK}
                            thumbClass={SWITCH_THUMB}
                            checked={entry.enabled}
                            accessibilityLabel={t("Enable %{name}", { name })}
                            onChange={(e) =>
                              props.onTextGeneratorsChange({
                                ...props.textGenerators,
                                [id]: { ...entry, enabled: e.checked },
                              })
                            }
                          />
                        </View>
                      </View>
                    );
                  })}
                  {tgViewing() && props.textGenerators[tgViewing()!] ? (
                    <View class="flex flex-col gap-3 px-4 py-4 border-t border-border/50">
                      <Text class="text-sm font-semibold text-foreground">
                        {t("%{name} models", {
                          name: tgDisplayName(props.textGenerators[tgViewing()!]),
                        })}
                      </Text>
                      {tgModelsError() ? (
                        <Text class="text-xs text-red-600">{tgModelsError()}</Text>
                      ) : tgModels() === null ? (
                        <Text class="text-xs text-muted-foreground">
                          {t("Loading the model list.")}
                        </Text>
                      ) : (
                        <Text class="text-xs text-muted-foreground">
                          {tgModels()!.length === 1
                            ? t("%{count} model available. Pick one in a text generation model picker.", {
                                count: String(tgModels()!.length),
                              })
                            : t("%{count} models available. Pick one in a text generation model picker.", {
                                count: String(tgModels()!.length),
                              })}
                        </Text>
                      )}
                      {tgModels() && tgModels()!.length > 8 ? (
                        <Input
                          value={tgSearchDraft()}
                          onChange={(e) => tgSearchDraft.set(e.value)}
                          placeholder={t("Search models")}
                          accessibilityLabel={t("Search models")}
                          class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                        />
                      ) : null}
                      {tgModels() ? (
                        <View class="rounded-lg border border-border">
                          {tgModels()!
                            .filter((m) => {
                              const q = tgSearchDraft().trim().toLowerCase();
                              return (
                                !q ||
                                m.id.toLowerCase().includes(q) ||
                                m.name.toLowerCase().includes(q)
                              );
                            })
                            .map((m, mi) => (
                              <View
                                class={
                                  "flex flex-col gap-0.5 px-3 py-2 " +
                                  (mi > 0 ? "border-t border-border/50" : "")
                                }
                              >
                                <Text class="text-sm text-foreground">{m.name}</Text>
                                {m.name !== m.id ? (
                                  <Text class="font-mono text-xs text-muted-foreground">
                                    {m.id}
                                  </Text>
                                ) : null}
                              </View>
                            ))}
                          {tgModels()!.filter((m) => {
                            const q = tgSearchDraft().trim().toLowerCase();
                            return (
                              !q ||
                              m.id.toLowerCase().includes(q) ||
                              m.name.toLowerCase().includes(q)
                            );
                          }).length === 0 ? (
                            <Text class="px-3 py-2 text-xs text-muted-foreground">
                              {t("No models match.")}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                      <View class="flex flex-row gap-2">
                        <Button
                          class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                          accessibilityLabel={t("Refresh")}
                          disabled={tgRefreshing()}
                          onPress={() => void tgLoadModels(tgViewing()!, true)}
                        >
                          <Icon name="refresh-cw" size={13} />
                          <Text class="text-xs font-medium text-foreground">{t("Refresh")}</Text>
                        </Button>
                        <Button
                          class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
                          accessibilityLabel={t("Done")}
                          onPress={() => tgViewing.set(null)}
                        >
                          <Text class="text-xs text-foreground">{t("Done")}</Text>
                        </Button>
                      </View>
                    </View>
                  ) : null}
                  {tgEditing() ? (
                    <View class="flex flex-col gap-4 px-4 py-4 border-t border-border/50">
                      {tgConnected() ? (
                        <>
                          <Text class="text-sm text-muted-foreground">
                            {tgConnected()!.count === 1
                              ? t(
                                  "%{name} is connected and lists %{count} model. Switch any of these to it, or keep what they use now.",
                                  {
                                    name: tgConnected()!.name,
                                    count: String(tgConnected()!.count),
                                  },
                                )
                              : t(
                                  "%{name} is connected and lists %{count} models. Switch any of these to it, or keep what they use now.",
                                  {
                                    name: tgConnected()!.name,
                                    count: String(tgConnected()!.count),
                                  },
                                )}
                          </Text>
                          {renderTgTaskRow({
                            label: t("Thread titles and other generated text"),
                            own: props.threadDefaults.textGenerationModel,
                            effective: props.threadDefaults.textGenerationModel,
                            noneLabel: t("Use default"),
                            onChange: (sel) =>
                              props.onThreadDefaultsChange({ textGenerationModel: sel }),
                          })}
                          {renderTgTaskRow({
                            label: t("Commit messages, pull requests, and branch names"),
                            own: props.sourceControl.writerModel,
                            effective:
                              props.sourceControl.writerModel ??
                              props.threadDefaults.textGenerationModel,
                            noneLabel: t("Follows the text generation model"),
                            onChange: (sel) =>
                              props.onSourceControlChange({ writerModel: sel }),
                          })}
                          {renderTgTaskRow({
                            label: t("Voice transcript cleanup"),
                            own: props.general.speechPostProcessingModel,
                            effective:
                              props.general.speechPostProcessingModel ??
                              props.threadDefaults.textGenerationModel,
                            noneLabel: t("Follows the text generation model"),
                            onChange: (sel) =>
                              props.onGeneralChange({ speechPostProcessingModel: sel }),
                          })}
                          <View class="flex flex-row">
                            <Button
                              class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                              accessibilityLabel={t("Done")}
                              onPress={() => {
                                tgEditing.set(null);
                                tgConnected.set(null);
                              }}
                            >
                              <Text class="text-xs font-medium text-primary-foreground">
                                {t("Done")}
                              </Text>
                            </Button>
                          </View>
                        </>
                      ) : (
                        <>
                          <View class="flex flex-col gap-1">
                            <Text class="text-sm font-semibold text-foreground">
                              {tgEditing() === "new"
                                ? t("Add a text generator")
                                : t("Edit %{name}", {
                                    name: tgDisplayName(
                                      props.textGenerators[(tgEditing() as { id: string }).id],
                                    ),
                                  })}
                            </Text>
                            <Text class="text-xs text-muted-foreground">
                              {t(
                                "Writes thread titles, commit messages, and other short text without starting a coding agent. Your API key is stored on this environment.",
                              )}
                            </Text>
                          </View>
                          {tgEditing() === "new" ? (
                            <View class="flex flex-col gap-1.5">
                              <Text class="text-sm font-medium text-foreground">
                                {t("Service")}
                              </Text>
                              <View class="flex flex-row flex-wrap gap-2">
                                {TG_PRESETS.map((preset) => {
                                  const selected = tgPreset() === preset.id;
                                  const brand = preset.customLabel
                                    ? null
                                    : brandIconName(preset.id === "anthropic" ? "anthropic" : preset.id === "openrouter" ? "openrouter" : "openai");
                                  return (
                                    <Button
                                      class={
                                        "w-[120px] flex flex-col items-center gap-2 rounded-lg px-2 py-3 text-sm " +
                                        (selected
                                          ? "border border-primary bg-primary/5 font-medium text-foreground"
                                          : "border border-border bg-background text-muted-foreground hover:bg-accent/50 hover:text-foreground")
                                      }
                                      accessibilityLabel={
                                        preset.customLabel
                                          ? t("Custom (OpenAI-compatible)")
                                          : preset.label
                                      }
                                      onPress={() => {
                                        tgPreset.set(preset.id);
                                        tgBaseUrlDraft.set(preset.baseUrl);
                                        tgFormError.set("");
                                      }}
                                    >
                                      {preset.customLabel ? (
                                        <Icon name="server" size={20} />
                                      ) : brand ? (
                                        <Icon
                                          name={brand}
                                          size={20}
                                          scheme={
                                            props.settings.mode === "system"
                                              ? colorScheme()
                                              : props.settings.mode
                                          }
                                        />
                                      ) : (
                                        <Text class="text-xs font-semibold text-muted-foreground">
                                          {preset.label.slice(0, 1)}
                                        </Text>
                                      )}
                                      <Text class="text-sm">
                                        {preset.customLabel
                                          ? t("Custom (OpenAI-compatible)")
                                          : preset.label}
                                      </Text>
                                    </Button>
                                  );
                                })}
                              </View>
                            </View>
                          ) : null}
                          {tgEditing() === "new"
                            ? tgPreset() === "custom"
                            : !["openai", "anthropic", "openrouter"].includes(
                                tgBrand(
                                  props.textGenerators[(tgEditing() as { id: string }).id],
                                ),
                              ) ? (
                              <View class="flex flex-col gap-1.5">
                                <Text class="text-sm font-medium text-foreground">
                                  {t("Base URL")}
                                </Text>
                                <Input
                                  value={tgBaseUrlDraft()}
                                  onChange={(e) => {
                                    tgBaseUrlDraft.set(e.value);
                                    tgFormError.set("");
                                  }}
                                  placeholder="http://localhost:11434/v1"
                                  accessibilityLabel={t("Base URL")}
                                  class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                                />
                              </View>
                            ) : null}
                          <View class="flex flex-col gap-1.5">
                            <Text class="text-sm font-medium text-foreground">
                              {tgEditing() === "new" && tgPreset() !== "custom"
                                ? t("API key")
                                : t("API key (optional)")}
                            </Text>
                            <Input
                              value={tgKeyDraft()}
                              onChange={(e) => {
                                tgKeyDraft.set(e.value);
                                tgFormError.set("");
                              }}
                              accessibilityLabel={t("API key")}
                              class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                            />
                          </View>
                          <View class="flex flex-col gap-1.5">
                            <Text class="text-sm font-medium text-foreground">
                              {t("Name (optional)")}
                            </Text>
                            <Input
                              value={tgLabelDraft()}
                              onChange={(e) => tgLabelDraft.set(e.value)}
                              placeholder={
                                tgEditing() === "new"
                                  ? tgPreset() === "custom"
                                    ? t("e.g. My local model")
                                    : (TG_PRESETS.find((p) => p.id === tgPreset())?.label ??
                                      "")
                                  : tgDisplayName(
                                      props.textGenerators[
                                        (tgEditing() as { id: string }).id
                                      ],
                                    )
                              }
                              accessibilityLabel={t("Name (optional)")}
                              class="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                            />
                          </View>
                          {tgEditing() !== "new" &&
                          !props.textGenerators[(tgEditing() as { id: string }).id] ? (
                            <Text class="text-xs text-red-600">
                              {t("This text generator no longer exists.")}
                            </Text>
                          ) : null}
                          {tgFormError() ? (
                            <Text class="text-xs text-red-600">{tgFormError()}</Text>
                          ) : null}
                          <View class="flex flex-row gap-2">
                            <Button
                              class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                              accessibilityLabel={t("Cancel")}
                              onPress={() => {
                                tgEditing.set(null);
                                tgConnected.set(null);
                              }}
                            >
                              <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                            </Button>
                            <Button
                              class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                              accessibilityLabel={
                                tgConnecting()
                                  ? t("Connecting")
                                  : tgEditing() === "new"
                                    ? t("Connect")
                                    : t("Save and continue")
                              }
                              disabled={
                                tgConnecting() ||
                                !tgBaseUrlDraft().trim() ||
                                (tgEditing() === "new" &&
                                  tgPreset() !== "custom" &&
                                  !tgKeyDraft().trim()) ||
                                (tgEditing() !== "new" &&
                                  !props.textGenerators[
                                    (tgEditing() as { id: string }).id
                                  ])
                              }
                              onPress={() => void tgConnect()}
                            >
                              <Text class="text-xs font-medium text-primary-foreground">
                                {tgConnecting()
                                  ? t("Connecting")
                                  : tgEditing() === "new"
                                    ? t("Connect")
                                    : t("Save and continue")}
                              </Text>
                            </Button>
                          </View>
                        </>
                      )}
                    </View>
                  ) : null}
                </View>
              </View>

              {/* Advanced (ProviderSettingsPanel) */}
              <View class="gap-2.5">
                <Text class="px-1 text-base font-semibold text-foreground">{t("Advanced")}</Text>
                <View class="rounded-lg border border-border bg-card">
                  <View class="flex-row items-center justify-between gap-4 px-4 py-3">
                    <View class="flex-1 min-w-0 gap-0.5">
                      <View class="flex flex-row items-center gap-1.5">
                        <Text class="text-sm font-medium text-foreground">
                          {t("Health check interval")}
                        </Text>
                        <View
                          tooltip={t(
                            "This interval is configured here, then the shared Background activity policy decides whether provider probes may run when the timer fires. Custom intervals appear as Advanced in Maintenance settings.",
                          )}
                        >
                          <Icon name="info" size={13} />
                        </View>
                        {(props.general.providerHealthRefreshIntervalSec ?? 300) !== 300 ? (
                          <Button
                            class="size-6 items-center justify-center rounded-md hover:bg-accent"
                            accessibilityLabel={t("Reset provider health check interval to default")}
                            tooltip={t("Reset provider health check interval to default")}
                            onPress={() => commitHealthInterval(300)}
                          >
                            <Icon name="undo-2" size={13} />
                          </Button>
                        ) : null}
                      </View>
                      <Text class="text-xs text-muted-foreground">
                        {t(
                          "Refresh provider status, versions, and models in the background. Set to 0 to disable.",
                        )}
                      </Text>
                    </View>
                    <View class="flex flex-row shrink-0 items-center gap-2">
                      <View class="flex flex-row items-center w-32 h-8 rounded-md border border-border bg-background overflow-hidden">
                        <Button
                          class="w-8 h-8 items-center justify-center hover:bg-accent"
                          accessibilityLabel={t("Decrease provider health check interval")}
                          onPress={() =>
                            commitHealthInterval(
                              (props.general.providerHealthRefreshIntervalSec ?? 300) - 30,
                            )
                          }
                        >
                          <Icon name="minus" size={13} />
                        </Button>
                        <Input
                          value={
                            healthIntervalDraft() ??
                            String(props.general.providerHealthRefreshIntervalSec ?? 300)
                          }
                          onChange={(e) => healthIntervalDraft.set(e.value)}
                          onBlur={() => {
                            const draft = healthIntervalDraft();
                            if (draft === null) return;
                            const n = Number.parseInt(draft.trim(), 10);
                            if (Number.isFinite(n)) commitHealthInterval(n);
                            else healthIntervalDraft.set(null);
                          }}
                          accessibilityLabel={t("Provider health check interval in seconds")}
                          class="flex-1 min-w-0 h-8 text-center text-sm text-foreground bg-transparent"
                        />
                        <Button
                          class="w-8 h-8 items-center justify-center hover:bg-accent"
                          accessibilityLabel={t("Increase provider health check interval")}
                          onPress={() =>
                            commitHealthInterval(
                              (props.general.providerHealthRefreshIntervalSec ?? 300) + 30,
                            )
                          }
                        >
                          <Icon name="plus" size={13} />
                        </Button>
                      </View>
                      <Text class="text-xs text-muted-foreground">{t("seconds")}</Text>
                    </View>
                  </View>
                  <View class="flex-row items-center justify-between gap-4 px-4 py-3 border-t border-border/50">
                    <View class="flex-1 min-w-0 gap-0.5">
                      <View class="flex flex-row items-center gap-1.5">
                        <Text class="text-sm font-medium text-foreground">
                          {t("Compact idle threads")}
                        </Text>
                        {props.general.idleCompaction !== "onReturn" ? (
                          <Button
                            class="size-6 items-center justify-center rounded-md hover:bg-accent"
                            accessibilityLabel={t("Reset compact idle threads to default")}
                            tooltip={t("Reset compact idle threads to default")}
                            onPress={() => props.onGeneralChange({ idleCompaction: "onReturn" })}
                          >
                            <Icon name="undo-2" size={13} />
                          </Button>
                        ) : null}
                      </View>
                      <Text class="text-xs text-muted-foreground">
                        {t(
                          "When to compact an idle Claude thread over 200,000 tokens: after you return, just before its prompt cache expires, or never. Each Claude provider can override this.",
                        )}
                      </Text>
                    </View>
                    <View class="w-56 shrink-0">
                      <Select
                        class="w-full"
                        placement="bottom"
                        align="end"
                        cover={false}
                        popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                        listClass="max-h-[320px]"
                        itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                        trigger={
                          <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5">
                            <Text class="flex-1 text-sm text-foreground">
                              {props.general.idleCompaction === "beforeCacheExpires"
                                ? t("Before the cache expires (beta)")
                                : props.general.idleCompaction === "off"
                                  ? t("Never")
                                  : t("When you return")}
                            </Text>
                            <Icon name="chevron-down" size={14} />
                          </View>
                        }
                        value={props.general.idleCompaction ?? "onReturn"}
                        onChange={(e) => {
                          if (
                            e.value === "onReturn" ||
                            e.value === "beforeCacheExpires" ||
                            e.value === "off"
                          ) {
                            props.onGeneralChange({ idleCompaction: e.value });
                          }
                        }}
                        items={[
                          { value: "onReturn", title: t("When you return") },
                          {
                            value: "beforeCacheExpires",
                            title: t("Before the cache expires (beta)"),
                          },
                          { value: "off", title: t("Never") },
                        ]}
                        accessibilityLabel={t("Compact idle threads")}
                      />
                    </View>
                  </View>
                </View>
              </View>

              {addingProvider() ? (
                <View
                  class="items-center justify-start pt-10 bg-background/60"
                  style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backdropFilter: "blur(4px)", maskImage: "linear-gradient(#000000, #000000)", zIndex: 40 }}
                >
                  <AddProviderDialog
                    providers={props.providers}
                    onProvidersChange={props.onProvidersChange}
                    onClose={() => addingProvider.set(false)}
                    onCreated={(id) => selectedProvider.set(id)}
                    onLoginRequest={props.onLoginRequest}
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
                            {kbGroups().length ? (
                kbGroups().map((g) => (
                  <View class="flex flex-col gap-2.5">
                    <Text class="text-base font-semibold text-foreground">{t(g.title)}</Text>
                    <View class="border border-border rounded-lg px-4">
                      {g.rows.map((r, i) => {
                        const command = KEYBINDING_COMMANDS.find((c) => t(c.label) === r.label);
                        const current = command ? keybindingKey(command.id) : "";
                        const overridden = command
                          ? keybindingOverrides()[command.id] !== undefined
                          : false;
                        return (
                          <View
                            class={"flex-row items-center gap-2 py-3 " + (i > 0 ? "border-t border-border/60" : "")}
                          >
                            <Text class="flex-1 text-sm text-foreground">{r.label}</Text>
                            <View class="rounded-md border border-border bg-muted px-2 py-1">
                              <Text class="text-xs text-foreground">
                                {command ? keymap.label(current) : r.keys}
                              </Text>
                            </View>
                            {command ? (
                              <>
                                <Button
                                  class="h-7 items-center justify-center rounded-md border border-border bg-background px-2 hover:bg-accent"
                                  accessibilityLabel={t("Change shortcut for %{name}", { name: r.label })}
                                  onPress={() => {
                                    captureError.set("");
                                    const current = keybindingKey(command.id);
                                    const pieces = current.split("+");
                                    const keyName = pieces.pop() ?? "b";
                                    captureKey.set(CAPTURE_KEYS.includes(keyName) ? keyName : "b");
                                    captureMods.set({
                                      mod: pieces.includes("mod"),
                                      alt: pieces.includes("alt"),
                                      shift: pieces.includes("shift"),
                                    });
                                    capturingCommand.set(command.id);
                                  }}
                                >
                                  <Text class="text-xs text-foreground">{t("Change")}</Text>
                                </Button>
                                {overridden ? (
                                  <Button
                                    class="size-7 items-center justify-center rounded-md hover:bg-accent"
                                    accessibilityLabel={t("Reset shortcut for %{name}", { name: r.label })}
                                    tooltip={t("Reset to default")}
                                    onPress={() => {
                                      const next: Record<string, string> = { ...keybindingOverrides() };
                                      delete next[command.id];
                                      saveKeybindingOverrides(next);
                                    }}
                                  >
                                    <Icon name="undo-2" size={12} />
                                  </Button>
                                ) : null}
                              </>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))
              ) : (
                <Text class="text-sm text-muted-foreground">{t("No matching actions.")}</Text>
              )}
              <View class="flex-row items-center gap-2">
                <Text class="flex-1 text-xs text-muted-foreground">
                  {t("Shortcuts are stored on this device. Recorded keys replace the defaults.")}
                </Text>
                <Button
                  class="h-7 items-center justify-center rounded-md border border-border bg-background px-2 hover:bg-accent"
                  accessibilityLabel={t("Restore all shortcuts")}
                  onPress={() => saveKeybindingOverrides({})}
                >
                  <Text class="text-xs text-foreground">{t("Restore all")}</Text>
                </Button>
              </View>
              {capturingCommand() ? (
                <View class="fixed inset-0 items-center justify-center" style={{ zIndex: 80 }}>
                  <View
                    class="absolute inset-0 bg-background/60"
                    onPress={() => capturingCommand.set(null)}
                  />
                  <View
                    class="w-[420px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl p-6 gap-3"
                    style={{ zIndex: 81 }}
                  >
                    <Text class="text-base font-semibold text-foreground">
                      {t("Choose the new shortcut")}
                    </Text>
                    <Text class="text-xs text-muted-foreground">
                      {t("Command-Q and the other system shortcuts cannot be used.")}
                    </Text>
                    <View class="flex-row items-center gap-4">
                      {(["mod", "alt", "shift"] as const).map((mod) => {
                        const label =
                          mod === "mod" ? t("Command") : mod === "alt" ? t("Option") : t("Shift");
                        return (
                          <Button
                            class={
                              "h-8 flex-row items-center gap-1.5 rounded-md border px-2 " +
                              (captureMods()[mod]
                                ? "border-primary bg-accent/40"
                                : "border-border bg-background hover:bg-accent")
                            }
                            accessibilityLabel={label}
                            accessibilityState={{ checked: captureMods()[mod] }}
                            onPress={() =>
                              captureMods.set({ ...captureMods(), [mod]: !captureMods()[mod] })
                            }
                          >
                            <View
                              class={
                                "size-4 items-center justify-center rounded border " +
                                (captureMods()[mod] ? "border-primary bg-primary" : "border-border")
                              }
                            >
                              {captureMods()[mod] ? (
                                <Icon name="check" size={10} color={token("primary-foreground")} />
                              ) : null}
                            </View>
                            <Text class="text-sm text-foreground">{label}</Text>
                          </Button>
                        );
                      })}
                    </View>
                    <View class="flex-row items-center gap-2">
                      <Text class="text-sm text-foreground">{t("Key")}</Text>
                      <View class="flex-1">
                        <MiniSelect
                          value={captureKey()}
                          options={CAPTURE_KEYS.map((key) => ({ value: key, label: key }))}
                          accessibilityLabel={t("Key")}
                          onChange={(value) => captureKey.set(value)}
                        />
                      </View>
                      <View class="rounded-md border border-border bg-muted px-2 py-1">
                        <Text class="text-xs text-foreground">{keymap.label(captureKeystroke())}</Text>
                      </View>
                    </View>
                    {captureError() ? (
                      <Text class="text-xs" style={{ color: "#dc2626" }}>
                        {captureError()}
                      </Text>
                    ) : null}
                    <View class="flex-row justify-end gap-2">
                      <Button
                        class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
                        accessibilityLabel={t("Cancel")}
                        onPress={() => {
                          captureError.set("");
                          capturingCommand.set(null);
                        }}
                      >
                        <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                      </Button>
                      <Button
                        class="h-8 items-center justify-center rounded-md bg-primary px-3"
                        accessibilityLabel={t("Save shortcut")}
                        onPress={applyCapture}
                      >
                        <Text class="text-xs font-medium text-primary-foreground">
                          {t("Save")}
                        </Text>
                      </Button>
                    </View>
                  </View>
                </View>
              ) : null}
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
                    accessibilityLabel={t("Dictation shortcut mode")}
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
                <SettingRow
                  label={t("Dictation language")}
                  description={t("The language the recognizer listens for.")}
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
                          {SPEECH_LANGUAGES.find(
                            (language) => language.code === props.general.speechLanguage,
                          )?.label ?? t("System default")}
                        </Text>
                        <Icon name="chevron-down" size={14} />
                      </View>
                    }
                    value={props.general.speechLanguage}
                    onChange={(e) => {
                      if (e.value === null) return;
                      props.onGeneralChange({ speechLanguage: String(e.value) });
                    }}
                    items={SPEECH_LANGUAGES.map((language) => ({
                      value: language.code,
                      title: language.code === "" ? t("System default") : language.label,
                    }))}
                    accessibilityLabel={t("Dictation language")}
                  />
                </SettingRow>
                <SettingRow
                  label={t("Read aloud")}
                  description={t("System voices use this Mac's installed voices.")}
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
                          {props.general.readAloudProvider === "system"
                            ? t("System voices")
                            : t("Off")}
                        </Text>
                        <Icon name="chevron-down" size={14} />
                      </View>
                    }
                    value={props.general.readAloudProvider}
                    onChange={(e) => {
                      if (e.value === "off" || e.value === "system") {
                        props.onGeneralChange({ readAloudProvider: e.value });
                      }
                    }}
                    items={[
                      { value: "off", title: t("Off") },
                      { value: "system", title: t("System voices") },
                    ]}
                    accessibilityLabel={t("Read-aloud provider")}
                  />
                </SettingRow>
                {props.general.readAloudProvider === "system" ? (
                  <SettingRow
                    label={t("Read-aloud voice")}
                    description={
                      sayVoices() === null
                        ? t("Loading voices…")
                        : t("The voice that reads assistant replies aloud.")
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
                          <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
                            {props.general.readAloudVoice || t("Default voice")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.general.readAloudVoice}
                      onChange={(e) => {
                        if (e.value === null) return;
                        props.onGeneralChange({ readAloudVoice: String(e.value) });
                      }}
                      items={[
                        { value: "", title: t("Default voice") },
                        ...(sayVoices() ?? []).map((voice) => ({
                          value: voice.name,
                          title: voice.name,
                        })),
                      ]}
                      accessibilityLabel={t("Read-aloud voice")}
                    />
                  </SettingRow>
                ) : null}
                {props.general.readAloudProvider === "system" ? (
                  <SettingRow
                    label={t("Speed")}
                    description={t("How fast replies are read aloud.")}
                  >
                    <Select
                      class="w-full"
                      placement="bottom"
                      align="end"
                      cover={false}
                      popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
                      itemClass="h-8 px-2.5 rounded-md flex-row items-center text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
                      trigger={
                        <View class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2">
                          <Text class="flex-1 text-sm text-foreground">
                            {String(props.general.readAloudSpeed)}×
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={String(props.general.readAloudSpeed)}
                      onChange={(e) => {
                        const speed = Number(e.value);
                        if ((READ_ALOUD_SPEEDS as readonly number[]).includes(speed)) {
                          props.onGeneralChange({ readAloudSpeed: speed });
                        }
                      }}
                      items={READ_ALOUD_SPEEDS.map((speed) => ({
                        value: String(speed),
                        title: String(speed) + "×",
                      }))}
                      accessibilityLabel={t("Speed")}
                    />
                  </SettingRow>
                ) : null}
                {props.general.readAloudProvider === "system" ? (
                  <SettingRow
                    label={t("Skip code blocks")}
                    description={t("Leave fenced code out of what is read aloud.")}
                  >
                    <SettingsSwitch
                      checked={props.general.readAloudSkipCodeBlocks}
                      label={t("Skip code blocks")}
                      onChange={(checked) =>
                        props.onGeneralChange({ readAloudSkipCodeBlocks: checked })
                      }
                    />
                  </SettingRow>
                ) : null}
                {props.general.readAloudProvider === "system" ? (
                  <SettingRow label={t("Test voice")} description={voiceNote()}>
                    <Button
                      class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                      accessibilityLabel={t("Test voice")}
                      onPress={testReadAloud}
                    >
                      <Text class="text-sm text-foreground">{t("Test")}</Text>
                    </Button>
                  </SettingRow>
                ) : null}
              </View>
              <Text class="text-xs text-muted-foreground">
                {t(
                  "Microphone selection and cloud transcription are not available in this app yet.",
                )}
              </Text>
            </View>
          ) : section() === "appearance" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">{t("Color scheme")}</Text>
                <View class="flex-row gap-3">
                  {(["system", "light", "dark"] as const).map((mode) => {
                    const isActive = props.settings.mode === mode;
                    return (
                      <Button
                        class={`flex-1 rounded-xl p-2 gap-1.5 ${
                          isActive
                            ? "border-2 border-primary bg-accent/25"
                            : "border border-border/70 bg-card/60 hover:bg-accent/10"
                        }`}
                        accessibilityLabel={t(mode === "system" ? "System" : mode === "light" ? "Light" : "Dark")}
                        onPress={() => set({ mode })}
                      >
                        <View class="rounded-lg overflow-hidden border border-border/60">
                          {schemeSketch(mode, props.settings.themeId)}
                        </View>
                        <Text
                          class={`text-xs font-medium text-center ${
                            isActive ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {t(mode === "system" ? "System" : mode === "light" ? "Light" : "Dark")}
                        </Text>
                      </Button>
                    );
                  })}
                </View>
                <View class="flex-row items-center gap-2 pt-2">
                  <Text class="flex-1 text-base font-semibold text-foreground">{t("Themes")}</Text>
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Copy theme JSON")}
                    onPress={() => {
                      void Clipboard.writeText(exportThemeJson(props.settings))
                        .then(() => themeNote.set(t("Theme copied.")))
                        .catch(() => {});
                    }}
                  >
                    <Icon name="copy" size={13} />
                    <Text class="text-sm text-foreground">{t("Copy theme JSON")}</Text>
                  </Button>
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Import theme…")}
                    onPress={() => {
                      themeImportError.set("");
                      themeImportText.set("");
                      themeImportOpen.set(true);
                    }}
                  >
                    <Icon name="upload" size={13} />
                    <Text class="text-sm text-foreground">{t("Import theme…")}</Text>
                  </Button>
                  {props.settings.themeId === "custom" ? null : (
                    <Button
                      class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                      accessibilityLabel={t("Edit theme colors")}
                      onPress={startCustomThemeColors}
                    >
                      <Icon name="palette" size={13} />
                      <Text class="text-sm text-foreground">{t("Edit theme colors")}</Text>
                    </Button>
                  )}
                  <Button
                    class="h-8 px-2.5 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Restore defaults")}
                    onPress={props.onRestoreAppearanceDefaults}
                  >
                    <Icon name="rotate-ccw" size={13} />
                    <Text class="text-sm text-foreground">{t("Restore defaults")}</Text>
                  </Button>
                </View>
                <View class="gap-2.5">
                  {[0, 3].map((rowStart) => (
                    <View class="flex-row gap-2.5">
                      {BUILT_IN_THEME_PALETTES.slice(rowStart, rowStart + 3).map((theme) => {
                        const selected = props.settings.themeId === theme.id;
                        return (
                          <View
                            class={`flex-1 rounded-xl border overflow-hidden ${
                              selected
                                ? "border-primary/70 bg-accent/25"
                                : "border-border/70 bg-card/60 hover:bg-accent/10"
                            }`}
                          >
                            <View class="flex-row items-center justify-center gap-3 px-3 pt-3.5 pb-2">
                              {(["light", "dark"] as const).map((variantMode) => {
                                const orbPicked =
                                  selected &&
                                  (props.settings.mode === "system" ||
                                    props.settings.mode === variantMode);
                                return (
                                  <Button
                                    class={`size-[60px] rounded-full items-center justify-center ${
                                      orbPicked ? "border-2 border-primary" : ""
                                    }`}
                                    style={{ position: "relative" }}
                                    accessibilityLabel={`${t(theme.label)} ${t(
                                      variantMode === "light" ? "Light" : "Dark",
                                    )}`}
                                    onPress={() =>
                                      set({
                                        themeId: theme.id,
                                        accent: theme.accent,
                                        ...(props.settings.mode === "system"
                                          ? {}
                                          : { mode: variantMode }),
                                      })
                                    }
                                  >
                                    <Image
                                      src={themePreviewOrbUri(theme.id, variantMode)}
                                      style={{ width: 50, height: 50, borderRadius: 25 }}
                                      accessibilityLabel=""
                                    />
                                    {orbPicked ? (
                                      <View
                                        class="size-5 rounded-full border border-border bg-background items-center justify-center"
                                        style={{ position: "absolute", right: 0, bottom: 0 }}
                                      >
                                        <Icon
                                          name={variantMode === "light" ? "sun" : "moon"}
                                          size={11}
                                        />
                                      </View>
                                    ) : null}
                                  </Button>
                                );
                              })}
                            </View>
                            <View class="flex-row items-center justify-between px-3 pb-2.5 pt-1">
                              <Button
                                class="flex-1 items-start py-0.5"
                                accessibilityLabel={t(theme.label)}
                                onPress={() => set({ themeId: theme.id, accent: theme.accent })}
                              >
                                <Text class="text-sm font-medium text-foreground">
                                  {t(theme.label)}
                                </Text>
                              </Button>
                              <Button
                                class="size-6 items-center justify-center rounded-md hover:bg-accent"
                                accessibilityLabel={`${t("Copy")} ${t(theme.label)}`}
                                onPress={() =>
                                  void Clipboard.writeText(
                                    JSON.stringify(
                                      {
                                        id: theme.id,
                                        label: theme.label,
                                        accent: theme.accent,
                                        light: theme.light,
                                        dark: theme.dark,
                                      },
                                      null,
                                      2,
                                    ),
                                  )
                                }
                              >
                                <Icon name="copy" size={13} />
                              </Button>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Interface")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  <SettingRow
                    first
                    label={t("Contrast")}
                    description={t("Adjust the contrast of colors and borders across the interface.")}
                    controlWidth={208}
                    onReset={
                      props.settings.contrast !== 100
                        ? () => set({ contrast: 100 })
                        : undefined
                    }
                    resetLabel={t("Reset contrast to default")}
                  >
                    <SliderControl
                      label={t("Contrast")}
                      value={props.settings.contrast}
                      min={50}
                      max={200}
                      step={5}
                      format={(v) => `${v}%`}
                      onChange={(v) => set({ contrast: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Glass opacity")}
                    description={t("Higher values make menus, dialogs, and the composer more solid.")}
                    controlWidth={208}
                    onReset={
                      props.settings.glassOpacity !== 80
                        ? () => set({ glassOpacity: 80 })
                        : undefined
                    }
                    resetLabel={t("Reset glass opacity to default")}
                  >
                    <SliderControl
                      label={t("Glass opacity")}
                      value={props.settings.glassOpacity}
                      min={40}
                      max={100}
                      step={5}
                      format={(v) => `${v}%`}
                      onChange={(v) => set({ glassOpacity: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Chat width")}
                    description={t("Set how wide messages and the composer can grow on large screens.")}
                    controlWidth={160}
                    onReset={
                      props.settings.chatWidth !== "comfortable"
                        ? () => set({ chatWidth: "comfortable" })
                        : undefined
                    }
                    resetLabel={t("Reset chat width to default")}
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
                            {props.settings.chatWidth === "wide"
                              ? t("Wide")
                              : props.settings.chatWidth === "full"
                                ? t("Full")
                                : t("Comfortable")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.settings.chatWidth}
                      onChange={(e) => {
                        if (e.value === "comfortable" || e.value === "wide" || e.value === "full") {
                          set({ chatWidth: e.value });
                        }
                      }}
                      items={[
                        { value: "comfortable", title: t("Comfortable (default)") },
                        { value: "wide", title: t("Wide") },
                        { value: "full", title: t("Full") },
                      ]}
                      accessibilityLabel={t("Chat width")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("HTML preview width")}
                    description={t("Let HTML previews in a chat grow wider than its messages, which stay centered.")}
                    controlWidth={160}
                    onReset={
                      props.settings.htmlPreviewWidth !== "chat"
                        ? () => set({ htmlPreviewWidth: "chat" })
                        : undefined
                    }
                    resetLabel={t("Reset HTML preview width to default")}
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
                            {props.settings.htmlPreviewWidth === "wide"
                              ? t("Wide")
                              : props.settings.htmlPreviewWidth === "full"
                                ? t("Full")
                                : t("Match chat")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.settings.htmlPreviewWidth}
                      onChange={(e) => {
                        if (e.value === "chat" || e.value === "wide" || e.value === "full") {
                          set({ htmlPreviewWidth: e.value });
                        }
                      }}
                      items={[
                        { value: "chat", title: t("Match chat (default)") },
                        { value: "wide", title: t("Wide") },
                        { value: "full", title: t("Full") },
                      ]}
                      accessibilityLabel={t("HTML preview width")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Thread details")}
                    description={t("Choose what the thread details card shows. On the card, right-click for this list or drag an item to move it.")}
                    controlWidth={160}
                    onReset={
                      isDefaultThreadDetailsVisibility(threadDetailsVisibility())
                        ? undefined
                        : () => props.onGeneralChange({ threadDetailsItems: {} })
                    }
                    resetLabel={t("Reset thread details to default")}
                  >
                    <Menu
                      trigger={
                        <View
                          class="w-full h-8 flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2"
                          accessibilityLabel={t("Thread details: %{enabled} of %{total} on", {
                            enabled: THREAD_DETAILS_ITEMS.filter((i) => threadDetailsVisibility()[i.id]).length,
                            total: THREAD_DETAILS_ITEMS.length,
                          })}
                        >
                          <Text class="flex-1 text-sm text-foreground">
                            {t("%{enabled} of %{total} on", {
                              enabled: THREAD_DETAILS_ITEMS.filter((i) => threadDetailsVisibility()[i.id]).length,
                              total: THREAD_DETAILS_ITEMS.length,
                            })}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
                    >
                      <Text class="px-2.5 py-1.5 text-xs text-muted-foreground">{t("Show in thread details")}</Text>
                      {THREAD_DETAILS_ITEMS.map((item) => {
                        const visible = threadDetailsVisibility()[item.id];
                        return (
                          <MenuItem
                            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                            checked={visible}
                            closeOnSelect={false}
                            accessibilityLabel={t(item.label)}
                            onSelect={() =>
                              props.onGeneralChange({
                                threadDetailsItems: setThreadDetailsItem(
                                  props.general.threadDetailsItems,
                                  item,
                                  !visible,
                                ),
                              })
                            }
                          >
                            <View class="flex-row flex-1 items-center gap-2">
                              <Text class="flex-1 text-sm text-foreground">{t(item.label)}</Text>
                              {visible ? (
                                <Icon name="check" size={14} />
                              ) : (
                                <View style={{ width: 14, height: 14 }} />
                              )}
                            </View>
                          </MenuItem>
                        );
                      })}
                      <MenuSeparator class="my-1 h-px bg-border" />
                      <MenuItem
                        class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                        disabled={isDefaultThreadDetailsVisibility(threadDetailsVisibility())}
                        accessibilityLabel={t("Reset to default")}
                        onSelect={() => props.onGeneralChange({ threadDetailsItems: {} })}
                      >
                        <Text class="text-sm text-foreground">{t("Reset to default")}</Text>
                      </MenuItem>
                    </Menu>
                  </SettingRow>
                  <SettingRow
                    label={t("Sidebar thread rows")}
                    description={t("Choose what sidebar thread cards show, and where.")}
                    controlWidth={160}
                    onReset={
                      isDefaultSidebarRowLayout(rowLayoutResolved())
                        ? undefined
                        : () => saveRowLayout(resolveSidebarRowLayout({}))
                    }
                    resetLabel={t("Reset sidebar thread rows to default")}
                  >
                    <Button
                      class="w-full h-8 flex-row items-center justify-center rounded-md border border-border bg-background px-2 hover:bg-accent"
                      accessibilityLabel={t("Customize")}
                      onPress={() => rowLayoutOpen.set(true)}
                    >
                      <Text class="text-sm text-foreground">{t("Customize")}</Text>
                    </Button>
                  </SettingRow>
                  <SettingRow
                    label={t("Effort display")}
                    description={t("Show reasoning effort in the composer as its name, such as High, or as bars.")}
                    controlWidth={160}
                    onReset={
                      props.settings.effortDisplay !== "label"
                        ? () => set({ effortDisplay: "label" })
                        : undefined
                    }
                    resetLabel={t("Reset effort display to default")}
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
                            {props.settings.effortDisplay === "bars" ? t("Bars") : t("Word")}
                          </Text>
                          <Icon name="chevron-down" size={14} />
                        </View>
                      }
                      value={props.settings.effortDisplay}
                      onChange={(e) => {
                        if (e.value === "label" || e.value === "bars") {
                          set({ effortDisplay: e.value });
                        }
                      }}
                      items={[
                        { value: "label", title: t("Word (default)") },
                        { value: "bars", title: t("Bars") },
                      ]}
                      accessibilityLabel={t("Effort display")}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("Render math")}
                    description={t("Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.")}
                    onReset={
                      props.settings.renderMath !== false
                        ? () => set({ renderMath: false })
                        : undefined
                    }
                    resetLabel={t("Reset math rendering to default")}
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
                  <AdvancedSettings targetIds={["panel-animations"]}>
                    <SettingRow
                      label={t("Panel animations")}
                      description={t("Set how fast panels open and close.")}
                      controlWidth={336}
                      onReset={
                        props.settings.panelAnimationMs !== 0
                          ? () => set({ panelAnimationMs: 0 })
                          : undefined
                      }
                      resetLabel={t("Reset panel animations to default")}
                    >
                      <View class="flex-row items-center gap-4">
                        <View style={{ width: 112 }} class="shrink-0">
                          <PanelAnimationsPreview durationMs={props.settings.panelAnimationMs} />
                        </View>
                        <View class="flex-1 min-w-0">
                          <SliderControl
                            label={t("Panel animation duration")}
                            value={props.settings.panelAnimationMs}
                            min={0}
                            max={400}
                            step={25}
                            format={(v) => `${v} ms`}
                            onChange={(v) => set({ panelAnimationMs: v })}
                          />
                        </View>
                      </View>
                    </SettingRow>
                    <SettingRow
                      label={t("Environment identification")}
                      description={
                        appInfo().development
                          ? t("Choose how Dev and Nightly environments are identified.")
                          : t("Show Dev or Nightly artwork in the sidebar header.")
                      }
                      controlWidth={160}
                      onReset={
                        props.settings.environmentIdentification !== "artwork"
                          ? () => set({ environmentIdentification: "artwork" })
                          : undefined
                      }
                      resetLabel={t("Reset environment identification to default")}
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
                              {t(
                                (envIdOptions().find(
                                  ([v]) => v === props.settings.environmentIdentification,
                                )?.[1] ??
                                  {
                                    artwork: "Artwork",
                                    "nightly-artwork": "Nightly artwork",
                                    "dev-artwork": "Dev artwork",
                                    pill: "Version pill",
                                    none: "None",
                                  }[props.settings.environmentIdentification] ??
                                  "Artwork") as TranslationKey,
                              )}
                            </Text>
                            <Icon name="chevron-down" size={14} />
                          </View>
                        }
                        value={props.settings.environmentIdentification}
                        onChange={(e) => {
                          if (envIdOptions().some(([v]) => v === e.value)) {
                            set({
                              environmentIdentification:
                                e.value as AppearanceSettings["environmentIdentification"],
                            });
                          }
                        }}
                        items={envIdOptions().map(([v, l]) => ({
                          value: v,
                          title: t(l as TranslationKey),
                        }))}
                        accessibilityLabel={t("Environment identification")}
                      />
                    </SettingRow>
                    <SettingRow
                      label={t("Composer context")}
                      description={t("Keep branch and worktree controls below the composer after a thread starts.")}
                      onReset={
                        props.settings.composerContext !== false
                          ? () => set({ composerContext: false })
                          : undefined
                      }
                      resetLabel={t("Reset composer context to default")}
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
                  </AdvancedSettings>
                </View>
              </View>
              <View class="gap-2.5">
                <View class="px-4">
                  <Text class="text-base font-semibold text-foreground">{t("Typography")}</Text>
                </View>
                <View class="border border-border/60 bg-card/40 rounded-xl shadow-xs/5 px-4">
                  {props.settings.separateFonts ? (
                    <View>
                      <FontRow
                        first
                        label={t("Interface font")}
                        description={t("Everything outside code blocks and the terminal.")}
                        family={props.settings.fontSans}
                        defaultFamilyLabel="SF Pro"
                        onFamily={(v) => set({ fontSans: v })}
                        size={props.settings.interfaceSize}
                        minSize={12}
                        maxSize={20}
                        onSize={(v) => set({ interfaceSize: v })}
                        defaultSize={16}
                        onResetRow={() => set({ fontSans: "", interfaceSize: 16 })}
                        resetLabel={t("Reset interface font to default")}
                      />
                      <FontRow
                        label={t("Prompt font")}
                        description={t("Only the box you write prompts in. Mono works well here.")}
                        family={props.settings.fontPrompt}
                        defaultFamilyLabel={props.settings.fontSans.trim() || "SF Pro"}
                        onFamily={(v) => set({ fontPrompt: v })}
                        size={props.settings.promptSize}
                        minSize={12}
                        maxSize={20}
                        onSize={(v) => set({ promptSize: v })}
                        defaultSize={14}
                        onResetRow={() => set({ fontPrompt: "", promptSize: 14 })}
                        resetLabel={t("Reset prompt font to default")}
                        preview={<PromptFontPreview settings={props.settings} />}
                      />
                      <FontRow
                        label={t("Code font")}
                        description={t("Code blocks, diffs, and file previews.")}
                        family={props.settings.fontCode}
                        defaultFamilyLabel="SF Mono"
                        onFamily={(v) => set({ fontCode: v })}
                        size={props.settings.codeSize}
                        minSize={10}
                        maxSize={18}
                        onSize={(v) => set({ codeSize: v })}
                        defaultSize={13}
                        onResetRow={() => set({ fontCode: "", codeSize: 13 })}
                        resetLabel={t("Reset code font to default")}
                        preview={<CodeFontPreview settings={props.settings} />}
                      />
                      <FontRow
                        label={t("Terminal font")}
                        description={t("Terminal output, independent from code blocks and diffs.")}
                        family={props.settings.fontTerminal}
                        defaultFamilyLabel="SF Mono"
                        onFamily={(v) => set({ fontTerminal: v })}
                        size={props.settings.terminalSize}
                        minSize={8}
                        maxSize={20}
                        onSize={(v) => set({ terminalSize: v })}
                        defaultSize={12}
                        onResetRow={() => set({ fontTerminal: "", terminalSize: 12 })}
                        resetLabel={t("Reset terminal font to default")}
                        preview={<TerminalFontPreview settings={props.settings} />}
                      />
                    </View>
                  ) : (
                    <View>
                      <FontRow
                        first
                        label={t("Interface font")}
                        description={t("Everything outside code blocks and the terminal.")}
                        family={props.settings.fontSans}
                        defaultFamilyLabel="SF Pro"
                        onFamily={(v) => set({ fontSans: v })}
                        size={props.settings.interfaceSize}
                        minSize={12}
                        maxSize={20}
                        onSize={(v) => set({ interfaceSize: v })}
                        defaultSize={16}
                        onResetRow={() => set({ fontSans: "", interfaceSize: 16 })}
                        resetLabel={t("Reset interface font to default")}
                        preview={<PromptFontPreview settings={props.settings} />}
                      />
                      <FontRow
                        label={t("Monospace font")}
                        description={t("Code blocks, diffs, file previews, and the terminal.")}
                        family={props.settings.fontCode}
                        defaultFamilyLabel="SF Mono"
                        onFamily={(v) => set({ fontCode: v })}
                        size={props.settings.codeSize}
                        minSize={10}
                        maxSize={18}
                        onSize={(v) => set({ codeSize: v })}
                        defaultSize={13}
                        onResetRow={() => set({ fontCode: "", codeSize: 13 })}
                        resetLabel={t("Reset monospace font to default")}
                        preview={
                          <View>
                            <CodeFontPreview settings={props.settings} />
                            <TerminalFontPreview settings={props.settings} />
                          </View>
                        }
                      />
                    </View>
                  )}
                  <SettingRow
                    label={t("Word wrap")}
                    description={t("Wrap long lines in code blocks, diffs, and file previews by default.")}
                    onReset={
                      props.settings.wordWrap !== true
                        ? () => set({ wordWrap: true })
                        : undefined
                    }
                    resetLabel={t("Reset word wrapping to default")}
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
                  <AdvancedSettings targetIds={["separate-fonts", "font-smoothing"]}>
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
                      onReset={
                        props.settings.fontSmoothing !== true
                          ? () => set({ fontSmoothing: true })
                          : undefined
                      }
                      resetLabel={t("Reset font smoothing to default")}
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
                  </AdvancedSettings>
                </View>
                <Text class="text-xs text-muted-foreground pt-3">
                  {t("Panel animation duration and font smoothing are stored, but NSH has no global switch for them yet.")}
                </Text>
              </View>
              {rowLayoutOpen() ? (
                <SettingsModalDialog
                  testID="sidebar-row-layout-dialog"
                  title={t("Sidebar thread rows")}
                  description={t("Choose what each thread row shows, and where.")}
                  width={840}
                  onClose={() => rowLayoutOpen.set(false)}
                  footer={
                    <>
                      <Button
                        class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Reset")}
                        disabled={isDefaultSidebarRowLayout(rowLayoutResolved())}
                        onPress={() => saveRowLayout(resolveSidebarRowLayout({}))}
                      >
                        <Text class="text-sm text-foreground">{t("Reset")}</Text>
                      </Button>
                      <Button
                        class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                        accessibilityLabel={t("Done")}
                        onPress={() => rowLayoutOpen.set(false)}
                      >
                        <Text class="text-sm font-medium text-primary-foreground">{t("Done")}</Text>
                      </Button>
                    </>
                  }
                >
                  <View class="gap-5">
                    <View class="gap-2">
                      <Text class="text-xs text-muted-foreground">{t("Preview")}</Text>
                      <View class="rounded-lg border border-border bg-background px-3 py-2 gap-2">
                        {(() => {
                          const baseProject = props.projects[0];
                          const previewProject: Project = baseProject
                            ? {
                                id: baseProject.id,
                                name: baseProject.name,
                                path: baseProject.path ?? "",
                                initials: baseProject.name.slice(0, 2).toUpperCase(),
                                badgeColor: "#18181b",
                              }
                            : {
                                id: "preview",
                                name: "t1code-nsh",
                                path: "",
                                initials: "T1",
                                badgeColor: "#18181b",
                              };
                          const previewThreads: Thread[] = [
                            {
                              id: "preview-1",
                              projectId: previewProject.id,
                              title: "Use nsh to rewrite t1-code, desktop only for now.",
                              status: "running",
                              updatedAt: "now",
                              branch: "feat/nsh-rewrite",
                              model: "opencode/glm-5.1",
                              prs: ["#8 feat(nsh): native desktop shell"],
                              messages: [],
                            },
                            {
                              id: "preview-2",
                              projectId: previewProject.id,
                              title: "Fix sidebar thread grouping",
                              status: "idle",
                              updatedAt: "2h",
                              branch: "fix/sidebar-grouping",
                              model: "opencode/glm-5.1",
                              messages: [],
                            },
                          ];
                          return previewThreads.map((th) => (
                            <View class="rounded-md px-2.5 py-2">
                              <SidebarRowLines
                                thread={th}
                                project={previewProject}
                                layout={rowLayoutResolved()}
                                scheme={resolvedSchemeOf(props.settings.mode)}
                                selected={th.id === "preview-1"}
                              />
                            </View>
                          ));
                        })()}
                      </View>
                    </View>
                    <View class="gap-2">
                      <View class="flex-row items-center justify-between gap-2">
                        <Text class="text-xs text-muted-foreground">{t("Layout · drag items to move them")}</Text>
                        <Button
                          class="h-7 px-2 flex-row items-center gap-1 rounded-md hover:bg-accent"
                          accessibilityLabel={t("Spacer")}
                          onPress={() =>
                            saveRowLayout(
                              insertSidebarRowSpacer(
                                rowLayoutResolved(),
                                "bottom",
                                Number.POSITIVE_INFINITY,
                              ).layout,
                            )
                          }
                        >
                          <Icon name="plus" size={13} />
                          <Text class="text-xs text-foreground">{t("Spacer")}</Text>
                        </Button>
                      </View>
                      <View class="gap-1.5">
                        {SIDEBAR_ROW_LINES.map((line) => {
                          const layoutNow = rowLayoutResolved();
                          const tokens = layoutNow[line];
                          const lineIndex = SIDEBAR_ROW_LINES.indexOf(line);
                          const lineLabel = (
                            { top: "Top", middle: "Middle", bottom: "Bottom", hidden: "Hidden" } as const
                          )[line];
                          return (
                            <View
                              class={`flex-row items-center gap-3 rounded-lg px-3 py-1.5 ${
                                line === "hidden" ? "border border-dashed border-border" : "bg-muted/50"
                              }`}
                            >
                              <Text class="w-10 shrink-0 text-xs text-muted-foreground">{t(lineLabel)}</Text>
                              <View class="flex-1 min-w-0 flex-row flex-wrap items-center gap-1.5">
                                {tokens.map((token, index) => {
                                  const item = SIDEBAR_ROW_ITEMS.find((i) => i.id === token.id)!;
                                  const itemLabel = t(item.label);
                                  const forms = sidebarRowItemForms(token.id);
                                  const move = (targetLine: SidebarRowLine, targetIndex: number) =>
                                    saveRowLayout(moveSidebarRowToken(layoutNow, token.key, targetLine, targetIndex));
                                  const chipBtn = (
                                    icon: string,
                                    label: string,
                                    disabled: boolean,
                                    onPress: () => void,
                                  ) => (
                                    <Button
                                      class="size-5 shrink-0 items-center justify-center rounded hover:bg-accent"
                                      accessibilityLabel={label}
                                      disabled={disabled}
                                      onPress={onPress}
                                    >
                                      <Icon name={icon} size={12} />
                                    </Button>
                                  );
                                  return (
                                    <View
                                      class={`flex-row items-center gap-1.5 h-7 max-w-48 rounded-md border border-border bg-background ps-1 pe-1 ${
                                        token.id === "spacer" ? "w-20 shrink-0 border-dashed justify-center" : ""
                                      }`}
                                    >
                                      <Icon name="grip-vertical" size={12} color={mutedFg()} />
                                      {token.id === "spacer" ? (
                                        <Text class="text-xs text-muted-foreground/60">{t("space")}</Text>
                                      ) : (
                                        <View class="flex-row items-center gap-1.5 flex-1 min-w-0">
                                          <Icon name={ROW_ITEM_ICONS[token.id]} size={14} color={mutedFg()} />
                                          <Text class="flex-1 text-xs text-foreground" style={{ numberOfLines: 1 }}>{itemLabel}</Text>
                                          {token.form ? (
                                            <Text class="text-xs text-muted-foreground/70">
                                              {t(
                                                (token.form === "compact"
                                                  ? "Icon only"
                                                  : token.form === "wide"
                                                    ? "Icon and name"
                                                    : token.form === "truncate"
                                                      ? "One line"
                                                      : "Wrap to two lines") as TranslationKey,
                                              )}
                                            </Text>
                                          ) : null}
                                        </View>
                                      )}
                                      {forms.length > 1 ? (
                                        <Menu
                                          trigger={
                                            <View
                                              class="size-6 shrink-0 items-center justify-center rounded hover:bg-accent"
                                              accessibilityLabel={itemLabel}
                                            >
                                              <Icon name="chevron-down" size={12} />
                                            </View>
                                          }
                                          popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-md"
                                        >
                                          {forms.map((form) => (
                                            <MenuItem
                                              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent focus:bg-accent"
                                              checked={token.form === form}
                                              closeOnSelect={false}
                                              accessibilityLabel={itemLabel}
                                              onSelect={() =>
                                                saveRowLayout(
                                                  setSidebarRowTokenForm(layoutNow, token.key, form),
                                                )
                                              }
                                            >
                                              <View class="flex-row flex-1 items-center gap-2">
                                                <Text class="flex-1 text-sm text-foreground">
                                                  {t(
                                                    (form === "compact"
                                                      ? "Icon only"
                                                      : form === "wide"
                                                        ? "Icon and name"
                                                        : form === "truncate"
                                                          ? "One line"
                                                          : "Wrap to two lines") as TranslationKey,
                                                  )}
                                                </Text>
                                                {token.form === form ? (
                                                  <Icon name="check" size={14} />
                                                ) : (
                                                  <View style={{ width: 14, height: 14 }} />
                                                )}
                                              </View>
                                            </MenuItem>
                                          ))}
                                        </Menu>
                                      ) : null}
                                      {chipBtn("chevron-left", t("Move") + " " + itemLabel, index === 0, () =>
                                        move(line, index - 1),
                                      )}
                                      {chipBtn(
                                        "chevron-right",
                                        t("Move") + " " + itemLabel,
                                        index >= tokens.length - 1,
                                        () => move(line, index + 1),
                                      )}
                                      {chipBtn(
                                        "chevron-up",
                                        t("Move") + " " + itemLabel,
                                        lineIndex === 0 ||
                                          (line === "middle" && false),
                                        () => {
                                          const target = SIDEBAR_ROW_LINES[lineIndex - 1];
                                          if (target) move(target, Math.min(index, layoutNow[target].length));
                                        },
                                      )}
                                      {chipBtn(
                                        "chevron-down",
                                        t("Move") + " " + itemLabel,
                                        lineIndex >= SIDEBAR_ROW_LINES.length - 1,
                                        () => {
                                          const target = SIDEBAR_ROW_LINES[lineIndex + 1];
                                          if (target) move(target, Math.min(index, layoutNow[target].length));
                                        },
                                      )}
                                      {line !== "hidden"
                                        ? chipBtn("x", t("Hide") + " " + itemLabel, token.id === "title", () =>
                                            move("hidden", Number.POSITIVE_INFINITY),
                                          )
                                        : null}
                                    </View>
                                  );
                                })}
                                {line === "hidden" && tokens.length === 0 ? (
                                  <Text class="text-xs text-muted-foreground/70">{t("Drop an item here to hide it.")}</Text>
                                ) : null}
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                    <Text class="text-xs text-muted-foreground">
                      {t("A thread's status, such as Working or Done, shows in place of its time. With the time hidden, the status stays at the end of the top line.")}
                    </Text>
                    <View class="gap-2">
                      <Text class="text-xs text-muted-foreground">{t("Row height")}</Text>
                      <View class="flex-row gap-2">
                        {(["fit", "same"] as const).map((choice) => {
                          const fixed = rowLayoutResolved().keepLines.length > 0;
                          const picked = (choice === "same") === fixed;
                          return (
                            <Button
                              class={`flex-1 flex-row items-center gap-3 rounded-lg border p-2.5 ${
                                picked ? "border-primary/60 bg-accent/40" : "border-border"
                              }`}
                              accessibilityLabel={choice === "same" ? t("Same height") : t("Fit each thread")}
                              onPress={() =>
                                saveRowLayout(
                                  setSidebarRowLineKept(
                                    setSidebarRowLineKept(rowLayoutResolved(), "middle", choice === "same"),
                                    "bottom",
                                    choice === "same",
                                  ),
                                )
                              }
                            >
                              <HeightSketch same={choice === "same"} />
                              <View class="size-4 shrink-0 rounded-full border border-border items-center justify-center">
                                {picked ? <View class="size-2 rounded-full bg-primary" /> : null}
                              </View>
                              <Text class="text-sm text-foreground">
                                {choice === "same" ? t("Same height") : t("Fit each thread")}
                              </Text>
                            </Button>
                          );
                        })}
                      </View>
                    </View>
                  </View>
                </SettingsModalDialog>
              ) : null}
              {props.settings.themeId === "custom" ? (
                <View class="flex-row items-center gap-2 rounded-xl border border-primary/60 bg-accent/20 px-3 py-2">
                  <Icon name="palette" size={14} />
                  <Text class="flex-1 text-sm text-foreground">{t("Custom theme")}</Text>
                  <Button
                    class="h-7 px-2 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                    accessibilityLabel={t("Remove custom theme")}
                    onPress={() => props.onChange({ themeId: "default", customTheme: null })}
                  >
                    <Text class="text-xs text-foreground">{t("Remove")}</Text>
                  </Button>
                </View>
              ) : null}
              {props.settings.themeId === "custom" ? (
                <View class="gap-2 rounded-xl border border-border/70 bg-card/40 p-3">
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1 text-sm font-semibold text-foreground">
                      {t("Theme colors")}
                    </Text>
                    {THEME_COLOR_SCHEMES.map((variant) => {
                      const picked = themeColorScheme() === variant;
                      const variantLabel = variant === "light" ? t("Light") : t("Dark");
                      return (
                        <Button
                          class={
                            "h-7 px-2.5 items-center justify-center rounded-md border " +
                            (picked
                              ? "border-primary/60 bg-accent/40"
                              : "border-border hover:bg-accent")
                          }
                          accessibilityLabel={variantLabel + " " + t("Theme colors")}
                          onPress={() => themeColorScheme.set(variant)}
                        >
                          <Text class="text-xs text-foreground">{variantLabel}</Text>
                        </Button>
                      );
                    })}
                  </View>
                  {Array.from(
                    { length: Math.ceil(THEME_TOKEN_KEYS.length / 2) },
                    (_, row) => THEME_TOKEN_KEYS.slice(row * 2, row * 2 + 2),
                  ).map((pair) => (
                    <View class="flex-row gap-2">
                      {pair.map((token) => (
                        <View class="flex-1 gap-1">
                          <View class="flex-row items-center gap-1.5">
                            <View
                              class="size-3.5 rounded border border-border"
                              style={{ backgroundColor: themeColorSwatch(token) }}
                            />
                            <Text
                              class="flex-1 text-xs text-muted-foreground"
                              style={{ numberOfLines: 1 }}
                            >
                              {t(themeColorLabel(token))}
                            </Text>
                            {themeColorOverridden(token) ? (
                              <Button
                                class="size-5 items-center justify-center rounded hover:bg-accent"
                                accessibilityLabel={t("Reset %{token} color", {
                                  token: t(themeColorLabel(token)),
                                })}
                                onPress={() => resetThemeColor(token)}
                              >
                                <Icon name="rotate-ccw" size={10} />
                              </Button>
                            ) : null}
                          </View>
                          <Input
                            value={themeColorValue(token)}
                            onChange={(e) => applyThemeColor(token, e.value)}
                            accessibilityLabel={t("%{token} color", {
                              token: t(themeColorLabel(token)),
                            })}
                            placeholder="#000000"
                            class="h-7 rounded-md border border-border bg-background px-2 text-xs font-mono text-foreground"
                          />
                        </View>
                      ))}
                    </View>
                  ))}
                  <Text class="text-xs text-muted-foreground">
                    {t(
                      "Color values accept hex, rgb(), hsl() or oklch(), or a named color.",
                    )}
                  </Text>
                  {themeColorInvalid() ? (
                    <Text class="text-xs" style={{ color: "#dc2626" }}>
                      {t("That is not a color.")}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {themeNote() ? (
                <Text class="text-xs text-muted-foreground">{themeNote()}</Text>
              ) : null}
              {themeImportOpen() ? (
                <View class="fixed inset-0 items-center justify-center" style={{ zIndex: 90 }}>
                  <View
                    class="absolute inset-0 bg-background/60"
                    onPress={() => themeImportOpen.set(false)}
                  />
                  <View
                    class="w-[560px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl p-6 gap-3"
                    style={{ zIndex: 91 }}
                  >
                    <Text class="text-base font-semibold text-foreground">
                      {t("Import a theme")}
                    </Text>
                    <Text class="text-xs text-muted-foreground">
                      {t("Paste the JSON theme copied from T3 Code: light and dark token colors.")}
                    </Text>
                    <Input
                      multiline
                      value={themeImportText()}
                      onChange={(e) => themeImportText.set(e.value)}
                      accessibilityLabel={t("Theme JSON")}
                      placeholder={'{ "light": { ... }, "dark": { ... } }'}
                      class="min-h-40 font-mono text-xs border border-border rounded-md px-2 py-1.5 text-foreground"
                    />
                    {themeImportError() ? (
                      <Text class="text-xs" style={{ color: "#dc2626" }}>
                        {themeImportError()}
                      </Text>
                    ) : null}
                    <View class="flex-row justify-end gap-2">
                      <Button
                        class="h-8 items-center justify-center rounded-md border border-border px-3 hover:bg-accent"
                        accessibilityLabel={t("Cancel")}
                        onPress={() => themeImportOpen.set(false)}
                      >
                        <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                      </Button>
                      <Button
                        class="h-8 items-center justify-center rounded-md bg-primary px-3"
                        accessibilityLabel={t("Apply theme")}
                        onPress={applyThemeImport}
                      >
                        <Text class="text-xs font-medium text-primary-foreground">
                          {t("Apply theme")}
                        </Text>
                      </Button>
                    </View>
                  </View>
                </View>
              ) : null}
            </View>
          ) : section() === "projects" ? (
            renderProjects()
          ) : section() === "source-control" ? (
            renderSourceControl()
          ) : section() === "worktrees" ? (
            renderWorktrees()
          ) : section() === "threads" ? (
            renderThreads()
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
      )}
      {actionFormOpen() ? (
        <SettingsModalDialog
          testID="action-editor-dialog"
          title={actionEditId() === null ? t("Add action") : t("Edit action")}
          description={t("Commands that run in this project's checkout or its worktree, with optional shortcuts.")}
          width={560}
          onClose={resetActionForm}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={resetActionForm}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={saveActionDraft}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <Input
                value={actionNameDraft()}
                onChange={(e) => {
                  actionNameDraft.set(e.value);
                  actionDraftError.set(null);
                }}
                accessibilityLabel={t("Name")}
                placeholder={t("Name")}
                class="w-full text-sm px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              />
            </View>
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Command")}</Text>
              <Input
                value={actionCmdDraft()}
                onChange={(e) => {
                  actionCmdDraft.set(e.value);
                  actionDraftError.set(null);
                }}
                accessibilityLabel={t("Command")}
                placeholder={t("Command")}
                class="w-full text-xs font-mono px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              />
            </View>
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Icon")}</Text>
              <View class="flex-row flex-wrap gap-1.5">
                {ACTION_ICON_OPTIONS.map((opt) => (
                  <Button
                    class={`h-7 px-2.5 flex-row items-center gap-1.5 rounded-md border ${
                      actionIconDraft() === opt.icon
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-accent"
                    }`}
                    accessibilityLabel={t(opt.label)}
                    onPress={() => actionIconDraft.set(opt.icon)}
                  >
                    <Icon name={PROJECT_ACTION_ICON_NAMES[opt.icon]} size={13} />
                    <Text class="text-xs text-foreground">{t(opt.label)}</Text>
                  </Button>
                ))}
              </View>
            </View>
            <View class="gap-2 pt-1">
              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-xs text-foreground">{t("Run on worktree create")}</Text>
                <SettingsSwitch
                  checked={actionSetupDraft()}
                  label={t("Run on worktree create")}
                  onChange={(v) => {
                    actionSetupDraft.set(v);
                    if (!v) actionWaitDraft.set(false);
                  }}
                />
              </View>
              {actionSetupDraft() ? (
                <View class="flex-row items-center justify-between gap-2">
                  <Text class="text-xs text-foreground">{t("Wait for setup")}</Text>
                  <SettingsSwitch
                    checked={actionWaitDraft()}
                    label={t("Wait for setup")}
                    onChange={(v) => actionWaitDraft.set(v)}
                  />
                </View>
              ) : null}
              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-xs text-foreground">{t("Run on settle")}</Text>
                <SettingsSwitch
                  checked={actionSettleRunDraft()}
                  label={t("Run on settle")}
                  onChange={(v) => actionSettleRunDraft.set(v)}
                />
              </View>
              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-xs text-foreground">{t("Stop on settle")}</Text>
                <SettingsSwitch
                  checked={actionSettleStopDraft()}
                  label={t("Stop on settle")}
                  onChange={(v) => actionSettleStopDraft.set(v)}
                />
              </View>
            </View>
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Preview URL")}</Text>
              <Input
                value={actionPreviewUrlDraft()}
                onChange={(e) => actionPreviewUrlDraft.set(e.value)}
                accessibilityLabel={t("Preview URL")}
                placeholder="http://localhost:3000"
                class="w-full text-xs font-mono px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              />
            </View>
            {actionPreviewUrlDraft().trim().length > 0 ? (
              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-xs text-foreground">{t("Auto-open preview")}</Text>
                <SettingsSwitch
                  checked={actionAutoPreviewDraft()}
                  label={t("Auto-open preview")}
                  onChange={(v) => actionAutoPreviewDraft.set(v)}
                />
              </View>
            ) : null}
            <View class="gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">{t("Shortcut")}</Text>
              <Input
                value={actionShortcutDraft()}
                onChange={(e) => actionShortcutDraft.set(e.value)}
                accessibilityLabel={t("Shortcut")}
                placeholder="mod+shift+r"
                class="w-full text-xs font-mono px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              />
            </View>
            {actionDraftError() ? (
              <Text class="text-xs text-red-500">{actionDraftError()}</Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
      {mcpDialog() ? (
        <McpServerDialogView
          mode={mcpDialog()!}
          takenNames={
            new Set(
              Object.keys(mcpServers()).filter(
                (n) =>
                  mcpDialog()!.kind !== "edit" ||
                  n !== (mcpDialog() as Extract<McpDialogMode, { kind: "edit" }>).name,
              ),
            )
          }
          onClose={() => mcpDialog.set(null)}
          serverExists={
            mcpDialog()!.kind !== "edit" ||
            Object.hasOwn(
              mcpServers(),
              (mcpDialog() as Extract<McpDialogMode, { kind: "edit" }>).name,
            )
          }
          onSave={async (name, config) => {
            const ok = await saveMcpServersLocal({ ...mcpServers(), [name]: config });
            if (ok) {
              flashSettingsToast(
                mcpDialog()!.kind === "edit"
                  ? t("Saved %{server}", { server: name })
                  : t("Added %{server}", { server: name }),
              );
            }
            return ok;
          }}
        />
      ) : null}
      {mcpRemoveTarget() ? (
        <SettingsModalDialog
          testID="mcp-remove-dialog"
          title={t("Remove %{server}?", { server: mcpRemoveTarget()! })}
          width={440}
          onClose={() => mcpRemoveTarget.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => mcpRemoveTarget.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                accessibilityLabel={t("Remove")}
                onPress={async () => {
                  const name = mcpRemoveTarget();
                  if (!name) return;
                  const next = { ...mcpServers() };
                  delete next[name];
                  const ok = await saveMcpServersLocal(next);
                  if (ok) {
                    flashSettingsToast(t("Removed %{server}", { server: name }));
                    mcpRemoveTarget.set(null);
                  }
                }}
              >
                <Text class="text-sm font-medium text-white">{t("Remove")}</Text>
              </Button>
            </>
          }
        >
          <Text class="text-sm text-muted-foreground">{t("Agents stop getting it from T3 Code.")}</Text>
        </SettingsModalDialog>
      ) : null}
      {settingsToast() ? (
        <View
          class="absolute self-center rounded-md border border-border bg-card px-3 py-2 shadow-lg"
          style={{ bottom: 24, zIndex: 80 }}
        >
          <Text class="text-sm text-foreground">{settingsToast()}</Text>
        </View>
      ) : null}
      {secretPanelOpen() ? (
        <SettingsModalDialog
          testID="secret-editor-dialog"
          title={
            secretEditId()
              ? t("Edit %{label}", {
                  label:
                    props.secretProviders.find((e) => e.id === secretEditId())?.label ?? "",
                })
              : t("Add a 1Password provider")
          }
          description={t(
            "Provider variables on %{environment} can read values from it by name. Values are read with the op CLI on that server when a provider starts.",
            { environment: scopeEnvLabel() },
          )}
          width={460}
          onClose={() => secretPanelOpen.set(false)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => secretPanelOpen.set(false)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={secretEditId() ? t("Save changes") : t("Add provider")}
                onPress={() => saveSecretPanel()}
              >
                <Text class="text-sm font-medium text-primary-foreground">
                  {secretEditId() ? t("Save changes") : t("Add provider")}
                </Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={secretNameDraft()}
                onChange={(v) => {
                  secretNameDraft.set(v);
                  secretNameError.set("");
                }}
                placeholder={t("Personal")}
                accessibilityLabel={t("Name")}
              />
              {secretNameError() ? (
                <Text class="text-xs text-red-600">{secretNameError()}</Text>
              ) : null}
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Account")}</Text>
              <DraftInput
                value={secretAccountDraft()}
                onChange={(v) => {
                  secretAccountDraft.set(v);
                  secretAccountError.set("");
                }}
                placeholder="my.1password.com"
                accessibilityLabel={t("Account")}
              />
              {secretAccountError() ? (
                <Text class="text-xs text-red-600">{secretAccountError()}</Text>
              ) : null}
              <Text class="text-xs text-muted-foreground">
                {t(
                  "The account shorthand, sign-in address without https://, or ID that op account list shows.",
                )}
              </Text>
            </View>
          </>
        </SettingsModalDialog>
      ) : null}
      {deviceEdit() !== null ? (
        <SettingsModalDialog
          testID="device-editor-dialog"
          title={
            deviceEdit()?.kind === "eas"
              ? deviceEdit()?.id
                ? t("Edit Expo host")
                : t("Add Expo host")
              : deviceEdit()?.kind === "simlock"
                ? deviceEdit()?.id
                  ? t("Edit Simlock host")
                  : t("Add Simlock host")
                : deviceEdit()?.id
                  ? t("Edit device host")
                  : t("Add device host")
          }
          description={
            deviceEdit()?.kind === "eas"
              ? t(
                  "The environment's server signs in to Expo and starts the sessions. Without a token here it uses EXPO_TOKEN, then its eas login.",
                )
              : deviceEdit()?.kind === "simlock"
                ? t(
                    "The environment's server leases devices from your Simlock gateway and releases them when they close.",
                  )
                : t("Connect from %{environment}.", { environment: scopeEnvLabel() }) +
                  " " +
                  t("Hosts on the same machine are skipped.")
          }
          width={480}
          onClose={() => deviceEdit.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => deviceEdit.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save host")}
                onPress={() => saveDeviceEditor()}
              >
                <Text class="text-sm font-medium text-primary-foreground">{t("Save host")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={devLabel()}
                onChange={(v) => devLabel.set(v)}
                placeholder={deviceEdit()?.kind === "ssh" ? "Mac mini" : undefined}
                accessibilityLabel={t("Name")}
              />
            </View>
            {deviceEdit()?.kind === "ssh" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("SSH target")}</Text>
                  <DraftInput
                    value={devTarget()}
                    onChange={(v) => devTarget.set(v)}
                    placeholder={t("user@host or SSH alias")}
                    accessibilityLabel={t("SSH target")}
                  />
                </View>
                <Text class="text-xs font-medium text-muted-foreground">{t("SSH options")}</Text>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Identity file")}</Text>
                  <DraftInput
                    value={devIdentityFile()}
                    onChange={(v) => devIdentityFile.set(v)}
                    placeholder={t("SSH config default")}
                    accessibilityLabel={t("Identity file")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Port")}</Text>
                  <DraftInput
                    value={devPort()}
                    onChange={(v) => devPort.set(v)}
                    placeholder={t("Default")}
                    accessibilityLabel={t("Port")}
                  />
                  <Text class="text-xs text-muted-foreground">
                    {t("Optional. Resolved separately on each environment.")}
                  </Text>
                </View>
                <View class="flex-row items-center gap-2">
                  <Button
                    class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Test connection")}
                    onPress={() => testDeviceDraft()}
                  >
                    <Text class="text-sm text-foreground">{t("Test connection")}</Text>
                  </Button>
                  <Text class="text-xs text-muted-foreground">
                    {devTestProbe().testing
                      ? t("Testing connection")
                      : devTestProbe().ok === true
                        ? devTestProbe().detail || t("Connected")
                        : devTestProbe().detail}
                  </Text>
                </View>
              </>
            ) : null}
            {deviceEdit()?.kind === "eas" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("App ID")}</Text>
                  <DraftInput
                    value={devAppId()}
                    onChange={(v) => devAppId.set(v)}
                    accessibilityLabel={t("App ID")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Expo access token")}</Text>
                  <DraftInput
                    value={devAccessToken()}
                    onChange={(v) => devAccessToken.set(v)}
                    placeholder={t("Optional")}
                    accessibilityLabel={t("Expo access token")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">
                    {t("Session minutes")}
                  </Text>
                  <DraftInput
                    value={devMaxSession()}
                    onChange={(v) => devMaxSession.set(v)}
                    accessibilityLabel={t("Session minutes")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Idle minutes")}</Text>
                  <DraftInput
                    value={devIdle()}
                    onChange={(v) => devIdle.set(v)}
                    accessibilityLabel={t("Idle minutes")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">
                    {t("Sessions at once")}
                  </Text>
                  <DraftInput
                    value={devMaxConcurrent()}
                    onChange={(v) => devMaxConcurrent.set(v)}
                    accessibilityLabel={t("Sessions at once")}
                  />
                </View>
                <Text class="text-xs text-muted-foreground">
                  {t(
                    "Expo Simulators needs a paid Expo account. A session runs for up to 115 minutes and stops early when it is idle for the idle minutes, so idle minutes must be less than session minutes.",
                  )}
                </Text>
                {deviceEdit()?.id ? (
                  <Text class="text-xs text-muted-foreground">
                    {t("Saving restarts this host and stops its running sessions.")}
                  </Text>
                ) : null}
              </>
            ) : null}
            {deviceEdit()?.kind === "simlock" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Gateway URL")}</Text>
                  <DraftInput
                    value={devGatewayUrl()}
                    onChange={(v) => devGatewayUrl.set(v)}
                    placeholder="https://gateway.example.ts.net:4700"
                    accessibilityLabel={t("Gateway URL")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Agent token")}</Text>
                  <DraftInput
                    value={devAgentToken()}
                    onChange={(v) => devAgentToken.set(v)}
                    accessibilityLabel={t("Agent token")}
                  />
                </View>
                <Text class="text-xs text-muted-foreground">
                  {t(
                    "Leases, drives, and streams devices. Create one with `simlock --gateway token create --role agent`, or leave it blank to add it later. A blank token uses the machine's `AGENT_DEVICE_DAEMON_AUTH_TOKEN` when its `AGENT_DEVICE_DAEMON_BASE_URL` is this gateway.",
                  )}
                </Text>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Devices at once")}</Text>
                  <DraftInput
                    value={devMaxLeases()}
                    onChange={(v) => devMaxLeases.set(v)}
                    accessibilityLabel={t("Devices at once")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">
                    {t("Lease minutes")}
                  </Text>
                  <DraftInput
                    value={devMaxLeaseMinutes()}
                    onChange={(v) => devMaxLeaseMinutes.set(v)}
                    accessibilityLabel={t("Lease minutes")}
                  />
                </View>
                <Text class="text-xs text-muted-foreground">
                  {deviceEdit()?.id
                    ? t(
                        "A lease ends after the lease minutes even while in use. Saving restarts this host, which releases its devices.",
                      )
                    : t("A lease ends after the lease minutes even while in use.")}
                </Text>
              </>
            ) : null}
            {deviceError() ? (
              <Text class="text-xs text-red-600">{deviceError()}</Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
      {envEdit() !== null ? (
        <SettingsModalDialog
          testID="environment-editor-dialog"
          title={envEdit()?.id ? t("Edit environment") : t("Add Environment")}
          width={480}
          onClose={() => envEdit.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => envEdit.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={() => saveEnvEditor()}
              >
                <Text class="text-sm text-primary-foreground">{t("Save")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={envLabel()}
                onChange={(v) => envLabel.set(v)}
                accessibilityLabel={t("Name")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Target")}</Text>
              <DraftInput
                value={envTarget()}
                onChange={(v) => envTarget.set(v)}
                placeholder={t("user@host or SSH alias")}
                accessibilityLabel={t("Target")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Identity file")}</Text>
              <DraftInput
                value={envIdentityFile()}
                onChange={(v) => envIdentityFile.set(v)}
                placeholder={t("SSH config default")}
                accessibilityLabel={t("Identity file")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Port")}</Text>
              <DraftInput
                value={envPort()}
                onChange={(v) => envPort.set(v)}
                placeholder={t("Default")}
                accessibilityLabel={t("Port")}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Button
                class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Test connection")}
                onPress={() => testEnvDraft()}
              >
                <Text class="text-sm text-foreground">{t("Test connection")}</Text>
              </Button>
              <Text class="text-xs text-muted-foreground">
                {envDraftProbe().testing ? t("Testing connection") : envDraftProbe().detail}
              </Text>
            </View>
            {envError() ? (
              <Text class="text-xs text-red-600">{envError()}</Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
      {projAddOpen() ? (
        <SettingsModalDialog
          testID="add-project-dialog"
          title={t("Add project")}
          width={480}
          onClose={() => projAddOpen.set(false)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => projAddOpen.set(false)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Add project")}
                onPress={() => saveAddProject()}
              >
                <Text class="text-sm text-primary-foreground">{t("Add project")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Environment")}</Text>
              <MiniSelect
                value={projEnvDraft()}
                options={[
                  { value: LOCAL_ENVIRONMENT_ID, label: t("This machine") },
                  ...props.environments
                    .filter((e) => e.enabled)
                    .map((e) => ({ value: e.id, label: e.label })),
                ]}
                accessibilityLabel={t("Environment")}
                onChange={(v) => projEnvDraft.set(v)}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Path")}</Text>
              <DraftInput
                value={projPathDraft()}
                onChange={(v) => projPathDraft.set(v)}
                placeholder="~/workspace/my-project"
                accessibilityLabel={t("Path")}
              />
            </View>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
              <DraftInput
                value={projNameDraft()}
                onChange={(v) => projNameDraft.set(v)}
                placeholder={t("Optional")}
                accessibilityLabel={t("Name")}
              />
            </View>
            {selectedAddEnv() ? (
              <View class="gap-1">
                <View class="flex-row items-center gap-2">
                  <Button
                    class="h-8 px-2.5 items-center justify-center rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Browse")}
                    onPress={() => browseRemoteParent()}
                  >
                    <Text class="text-sm text-foreground">{t("Browse")}</Text>
                  </Button>
                  <Text class="text-xs text-muted-foreground">
                    {projRemoteList().loading
                      ? t("Checking\u2026")
                      : projRemoteList().dir
                        ? projRemoteList().dir
                        : ""}
                  </Text>
                </View>
                {projRemoteList().error ? (
                  <Text class="text-xs text-red-600">{projRemoteList().error}</Text>
                ) : null}
                {projRemoteList().entries.map((entry) => (
                  <Button
                    class="h-8 px-2 flex-row items-center gap-2 rounded-md hover:bg-accent"
                    accessibilityLabel={entry.name}
                    onPress={() => {
                      if (!entry.isDir) return;
                      const dir = projRemoteList().dir;
                      projPathDraft.set(dir.endsWith("/") ? dir + entry.name : dir + "/" + entry.name);
                    }}
                  >
                    <Icon name={entry.isDir ? "folder" : "file-text"} size={14} />
                    <Text class="text-sm text-foreground">{entry.name}</Text>
                  </Button>
                ))}
              </View>
            ) : null}
            {projAddError() ? (
              <Text class="text-xs text-red-600">{projAddError()}</Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
      {linkDialog() !== null ? (
        <SettingsModalDialog
          testID="link-environment-dialog"
          title={
            linkChoice() === "__another__" || linkChoice() === ""
              ? t("Link %{label} to another machine", { label: envLabelOf(linkDialog()!.sourceId) })
              : t("Link %{source} to %{target}", {
                  source: envLabelOf(linkDialog()!.sourceId),
                  target:
                    selectedRoute()?.label ??
                    envLabelOf(
                      linkChoice().startsWith("route:")
                        ? linkChoice().slice("route:".length)
                        : linkChoice(),
                    ),
                })
          }
          width={480}
          onClose={() => linkDialog.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => linkDialog.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 flex-row items-center justify-center gap-1.5 rounded-md bg-primary"
                accessibilityLabel={t("Link")}
                disabled={linkBusy()}
                onPress={() => void submitLinkDialog()}
              >
                <Icon name="plus" size={14} color={token("primary-foreground")} />
                <Text class="text-sm text-primary-foreground">{t("Link")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">{t("Machine")}</Text>
              <MiniSelect
                value={linkChoice()}
                options={[
                  ...(linkDialog()!.sourceId !== LOCAL_ENVIRONMENT_ID
                    ? [{ value: LOCAL_ENVIRONMENT_ID, label: t("This machine") }]
                    : []),
                  ...props.environments
                    .filter((e) => e.id !== linkDialog()!.sourceId)
                    .map((e) => ({ value: e.id, label: e.label })),
                  ...Array.from(linkRoutesFor(linkDialog()!.sourceId).values())
                    .filter(
                      (r) =>
                        r.environmentId !== LOCAL_ENVIRONMENT_ID &&
                        !props.environments.some((e) => e.id === r.environmentId),
                    )
                    .map((r) => ({
                      value: "route:" + r.environmentId,
                      label:
                        r.label +
                        " · " +
                        t("via %{via}", { via: envLabelOf(r.viaEnvironmentId) }),
                    })),
                  { value: "__another__", label: t("Another address…") },
                ]}
                accessibilityLabel={t("Machine")}
                onChange={(v) => linkChoice.set(v)}
              />
            </View>
            {selectedRoute() ? (
              <Text class="text-xs text-muted-foreground">
                {t(
                  "%{via} links to %{target} at full access, so it gets the pairing code. No code to paste.",
                  {
                    via: envLabelOf(selectedRoute()!.viaEnvironmentId),
                    target: selectedRoute()!.label,
                  },
                )}
              </Text>
            ) : null}
            {linkChoice() !== "__another__" &&
            linkChoice() !== "" &&
            !linkChoice().startsWith("route:") &&
            (props.peerLinks[linkDialog()!.sourceId] ?? []).some(
              (l) => l.environmentId === linkChoice() && l.expiresAt > Date.now(),
            ) ? (
              <Text class="text-xs text-muted-foreground">
                {t("Already linked. Linking again renews it with the access you pick.")}
              </Text>
            ) : null}
            {linkChoice() === "__another__" ? (
              <>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Address")}</Text>
                  <DraftInput
                    value={linkAddress()}
                    onChange={(v) => linkAddress.set(v)}
                    placeholder={t("user@host or SSH alias")}
                    accessibilityLabel={t("Address")}
                  />
                </View>
                <View class="gap-1">
                  <Text class="text-xs font-medium text-muted-foreground">{t("Name")}</Text>
                  <DraftInput
                    value={linkLabelDraft()}
                    onChange={(v) => linkLabelDraft.set(v)}
                    placeholder={t("Optional")}
                    accessibilityLabel={t("Name")}
                  />
                </View>
              </>
            ) : null}
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">
                {t("What agents here may do there")}
              </Text>
              <MiniSelect
                value={linkAccessState()}
                options={(Object.keys(PEER_ACCESS_META) as PeerLinkAccess[]).map((a) => ({
                  value: a,
                  label: t(PEER_ACCESS_META[a].label),
                }))}
                accessibilityLabel={t("What agents here may do there")}
                onChange={(v) => linkAccessState.set(v as PeerLinkAccess)}
              />
              <Text class="text-xs text-muted-foreground">
                {t(PEER_ACCESS_META[linkAccessState()].description) +
                  " " +
                  t(
                    "An agent never gets more access there than its own mode here. Below full access, it can change only threads this link started, not that machine's own threads, projects or settings.",
                  )}
              </Text>
            </View>
            {linkBackForChoice().kind === "offered" ? (
              <View class="flex-row items-start gap-2.5">
                <View class="flex-1 min-w-0">
                  <Text class="text-sm font-medium text-foreground">
                    {t("Also link %{target} back to %{source}", {
                      target: envLabelOf(linkChoice()),
                      source: envLabelOf(linkDialog()!.sourceId),
                    })}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {t("Agents on %{target} can then work on %{source} too.", {
                      target: envLabelOf(linkChoice()),
                      source: envLabelOf(linkDialog()!.sourceId),
                    })}
                  </Text>
                </View>
                <SettingsSwitch
                  checked={linkAlsoBack()}
                  label={t("Also link %{target} back to %{source}", {
                    target: envLabelOf(linkChoice()),
                    source: envLabelOf(linkDialog()!.sourceId),
                  })}
                  onChange={(v) => linkAlsoBack.set(v)}
                />
              </View>
            ) : linkBackForChoice().kind === "blocked" ? (
              <Text class="text-xs text-muted-foreground">
                {linkBackBlockText(linkBackForChoice())}
              </Text>
            ) : null}
            {linkError() ? (
              <Text class="text-xs text-red-600">{linkError()}</Text>
            ) : null}
            {linkBusy() ? (
              <Text class="text-xs text-muted-foreground">{t("Checking\u2026")}</Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
                  {linkSeveralSource() !== null ? (
        <SettingsModalDialog
          testID="link-several-dialog"
          title={t("Link several machines from %{source}", {
            source: envLabelOf(linkSeveralSource()!),
          })}
          description={t(
            "Agents here can then launch, message and wait on threads on each machine you pick. Each appears under Authorized clients in that machine's Sharing & access, where it can be revoked.",
          )}
          width={480}
          onClose={() => linkSeveralSource.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => linkSeveralSource.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 flex-row items-center justify-center gap-1.5 rounded-md bg-primary"
                accessibilityLabel={t("Link")}
                disabled={severalBusy()}
                onPress={() => void submitLinkSeveral()}
              >
                <Icon name="plus" size={14} color={token("primary-foreground")} />
                <Text class="text-sm text-primary-foreground">{t("Link")}</Text>
              </Button>
            </>
          }
        >
          <>
            <View class="gap-1">
              <Text class="text-xs font-medium text-muted-foreground">
                {t("What agents here may do there")}
              </Text>
              <MiniSelect
                value={severalAccess()}
                options={(Object.keys(PEER_ACCESS_META) as PeerLinkAccess[]).map((a) => ({
                  value: a,
                  label: t(PEER_ACCESS_META[a].label),
                }))}
                accessibilityLabel={t("What agents here may do there")}
                onChange={(v) => severalAccess.set(v as PeerLinkAccess)}
              />
              <Text class="text-xs text-muted-foreground">
                {t(PEER_ACCESS_META[severalAccess()].description)}
              </Text>
            </View>
            {[
              ...(linkSeveralSource() !== LOCAL_ENVIRONMENT_ID
                ? [{ id: LOCAL_ENVIRONMENT_ID, label: t("This machine"), sub: t("This machine") }]
                : []),
              ...props.environments
                .filter((e) => e.id !== linkSeveralSource())
                .map((e) => ({ id: e.id, label: e.label, sub: "SSH " + formatSshTarget(e) })),
            ].map((m) => {
              const already =
                (props.peerLinks[linkSeveralSource()!] ?? []).some(
                  (l) => l.environmentId === m.id,
                );
              return (
                <View class="flex-row items-center gap-3 py-1.5">
                  <Icon name={m.id === LOCAL_ENVIRONMENT_ID ? "laptop" : "server"} size={16} color={mutedFg()} />
                  <View class="flex-1 min-w-0">
                    <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
                      {m.label}
                    </Text>
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {already ? t("Already linked") : m.sub}
                    </Text>
                  </View>
                  <SettingsSwitch
                    checked={already || severalSelected()[m.id] === true}
                    label={m.label}
                    onChange={(v) => {
                      if (already) return;
                      severalSelected.set({ ...severalSelected(), [m.id]: v });
                    }}
                  />
                </View>
              );
            })}
          </>
        </SettingsModalDialog>
      ) : null}
            {forgetTarget() !== null ? (
        <SettingsModalDialog
          testID="forget-link-dialog"
          title={t("Forget %{label}?", { label: forgetTarget()!.link.label })}
          description={t(
            "Agents here stop working there, and their session on %{label} ends too if it answers.",
            { label: forgetTarget()!.link.label },
          )}
          width={480}
          onClose={() => forgetTarget.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => forgetTarget.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                accessibilityLabel={t("Forget")}
                onPress={() => {
                  props.onUnlinkEnvironment(
                    forgetTarget()!.sourceId,
                    forgetTarget()!.link.environmentId,
                  );
                  forgetTarget.set(null);
                }}
              >
                <Text class="text-sm text-white">{t("Forget")}</Text>
              </Button>
            </>
          }
        >
          <View />
        </SettingsModalDialog>
      ) : null}
            {taskFormOpen() ? (
        <SettingsModalDialog
          testID="task-editor-dialog"
          title={editingTaskId() ? t("Edit task") : t("New task")}
          description={t(
            "Run a prompt automatically on an interval, at a fixed time, once at a set date, or when a webhook is called.",
          )}
          width={560}
          onClose={() => {
            taskFormOpen.set(false);
            editingTaskId.set(null);
          }}
          footer={
            <>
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
            </>
          }
        >
          <>
            <View class="flex-row items-center gap-2">
              <Text class="w-32 shrink-0 text-sm text-foreground">{t("Name")}</Text>
              <Input
                value={fTitle()}
                onChange={(e) => fTitle.set(e.value)}
                placeholder={t("e.g. Check for Sentry issues")}
                accessibilityLabel={t("Name")}
                class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="flex flex-col gap-1.5">
              <Text class="text-sm text-foreground">{t("Destination")}</Text>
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
                accessibilityLabel={t("Destination")}
                onChange={(v) =>
                  fThreadMode.set(
                    v === "continue" || v === "fresh_session" ? v : "new_thread",
                  )
                }
              />
              {fThreadMode() !== "new_thread" ? (
                <MiniSelect
                  value={fThreadId()}
                  options={[
                    {
                      value: "",
                      label:
                        fThreadMode() === "continue" || fThreadMode() === "fresh_session"
                          ? t("Started by the first run")
                          : t("Search all threads..."),
                    },
                    ...props.threads
                      .filter((x) => x.projectId === fProject() && !x.archived)
                      .map((x) => ({
                        value: x.id,
                        label: x.title || t("Untitled thread"),
                      })),
                  ]}
                  accessibilityLabel={t("Destination thread")}
                  onChange={(v) => {
                    fThreadId.set(v);
                    const picked = props.threads.find((x) => x.id === v);
                    if (picked) {
                      fProject.set(picked.projectId);
                      if (fThreadMode() === "new_thread") fThreadMode.set("continue");
                    }
                  }}
                />
              ) : null}
              <Text class="text-xs text-muted-foreground">
                {fThreadMode() === "new_thread"
                  ? t("Each run starts a new thread with the workspace and model below.")
                  : !fThreadId()
                    ? fThreadMode() === "continue"
                      ? t(
                          "The first run starts a thread with the workspace and model below. Later runs continue that conversation.",
                        )
                      : t(
                          "The first run starts a thread with the workspace and model below. Later runs post there, each in a fresh session without earlier runs' context.",
                        )
                    : fThreadMode() === "continue"
                      ? t(
                          "Each run continues this conversation, in its workspace and with its current model.",
                        )
                      : t(
                          "Each run starts a fresh session in this thread, without earlier runs' context.",
                        )}
              </Text>
              {fThreadId() ? (
                <Text class="text-xs text-muted-foreground">
                  {t("Deleting the thread also deletes this task.")}
                </Text>
              ) : null}
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-32 shrink-0 text-sm text-foreground">{t("Project")}</Text>
              <MiniSelect
                value={fProject()}
                options={props.projects.map((p) => ({ value: p.id, label: p.name }))}
                accessibilityLabel={t("Project")}
                onChange={(v) => fProject.set(v)}
              />
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="w-32 shrink-0 text-sm text-foreground">{t("Workspace")}</Text>
              <MiniSelect
                value={fEnvMode()}
                options={[
                  { value: "local", label: t("Use the project checkout") },
                  { value: "worktree", label: t("Create a new worktree") },
                ]}
                accessibilityLabel={t("Workspace")}
                onChange={(v) => fEnvMode.set(v === "worktree" ? "worktree" : "local")}
              />
            </View>
            <View class="flex-row items-start gap-2">
              <Text class="w-32 shrink-0 text-sm text-foreground pt-1.5">{t("Prompt")}</Text>
              <Input
                multiline
                value={fPrompt()}
                onChange={(e) => fPrompt.set(e.value)}
                placeholder={t("What should the agent do each time this runs?")}
                accessibilityLabel={t("Prompt")}
                class="flex-1 h-[76px] text-sm px-2 py-1.5 border border-border rounded-md"
              />
            </View>
            <View class="flex flex-col gap-1.5">
              <Text class="text-sm text-foreground">{t("Model")}</Text>
              <ModelSelect
                catalog={props.catalog}
                value={fModel()}
                accessibilityLabel={t("Model")}
                onChange={(sel) => fModel.set(sel)}
              />
              {(() => {
                const sel = fModel();
                if (!sel) return null;
                const efforts =
                  props.catalog?.providers
                    .find((p) => p.id === sel.providerID)
                    ?.models.find((m) => m.id === sel.modelID)?.efforts ?? [];
                if (efforts.length <= 1) return null;
                return (
                  <MiniSelect
                    value={sel.effort ?? "default"}
                    options={[
                      { value: "default", label: t("Default") },
                      ...efforts.map((e) => ({ value: e, label: e })),
                    ]}
                    accessibilityLabel={t("Effort")}
                    onChange={(v) =>
                      fModel.set(
                        v === "default" ? { ...sel, effort: undefined } : { ...sel, effort: v },
                      )
                    }
                  />
                );
              })()}
            </View>
            <View class="flex flex-col gap-2">
              <View class="flex flex-row flex-wrap items-center justify-between gap-2">
                <Text class="text-sm text-foreground">{t("Schedule")}</Text>
                <View class="flex flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5" style={{ width: 320 }}>
                  <SegmentedOption
                    label={t("At a time")}
                    small
                    selected={fKind() === "fixed_time"}
                    onPress={() => fKind.set("fixed_time")}
                  />
                  <SegmentedOption
                    label={t("Once")}
                    small
                    selected={fKind() === "once"}
                    onPress={() => fKind.set("once")}
                  />
                  <SegmentedOption
                    label={t("Every interval")}
                    small
                    selected={fKind() === "interval"}
                    onPress={() => fKind.set("interval")}
                  />
                </View>
              </View>
              {fKind() === "interval" ? (
                <View class="flex-row items-center gap-2">
                  <Text class="w-32 shrink-0 text-sm text-foreground">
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
                    <Text class="w-32 shrink-0 text-sm text-foreground">{t("Time")}</Text>
                    <Input
                      value={fTime()}
                      onChange={(e) => fTime.set(e.value)}
                      placeholder="09:00"
                      accessibilityLabel={t("Time")}
                      class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                    />
                  </View>
                  <View class="flex-row items-center gap-2">
                    <Text class="w-32 shrink-0 text-sm text-foreground">
                      {t("Days to run")}
                    </Text>
                    <View class="flex-row flex-wrap gap-1.5">
                      {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                        <Button
                          class={
                            "h-7 px-2.5 items-center rounded-full border " +
                            (fWeekdays().includes(d)
                              ? "border-primary bg-primary/10"
                              : "border-border hover:bg-accent")
                          }
                          accessibilityLabel={weekdayLabel(d)}
                          onPress={() => {
                            if (fWeekdays().includes(d)) {
                              if (fWeekdays().length <= 1) return;
                              fWeekdays.set(fWeekdays().filter((x) => x !== d));
                            } else {
                              fWeekdays.set([...fWeekdays(), d]);
                            }
                          }}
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
                  <Text class="w-32 shrink-0 text-sm text-foreground">{t("Run at")}</Text>
                  <Input
                    value={fOnce()}
                    onChange={(e) => fOnce.set(e.value)}
                    placeholder="2026-12-11T09:00"
                    accessibilityLabel={t("Run at")}
                    class="flex-1 text-sm px-2 py-1.5 border border-border rounded-md"
                  />
                </View>
              ) : null}
            </View>
            <View class="flex flex-col gap-1">
              <View class="flex-row items-center gap-2">
                <Text class="flex-1 text-sm text-foreground">{t("Enabled")}</Text>
                <SettingsSwitch
                  checked={fEnabled()}
                  label={t("Enabled")}
                  onChange={(v) => fEnabled.set(v)}
                />
              </View>
              <Text class="text-xs text-muted-foreground">
                {t("Disabled tasks stay saved but do not run.")}
              </Text>
            </View>
            {fError() ? (
              <Text class="text-xs" style={{ color: "#dc2626" }}>
                {fError()}
              </Text>
            ) : null}
          </>
        </SettingsModalDialog>
      ) : null}
      {deleteTaskTarget() ? (
        <SettingsModalDialog
          testID="task-delete-dialog"
          title={t('Delete "%{title}"?', {
            title: props.scheduledTasks.find((x) => x.id === deleteTaskTarget())?.title ?? "",
          })}
          width={440}
          onClose={() => deleteTaskTarget.set(null)}
          footer={
            <>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => deleteTaskTarget.set(null)}
              >
                <Text class="text-sm text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-red-600"
                accessibilityLabel={t("Delete")}
                onPress={() => {
                  const id = deleteTaskTarget();
                  deleteTaskTarget.set(null);
                  if (id) props.onDeleteScheduledTask(id);
                }}
              >
                <Text class="text-sm font-medium text-white">{t("Delete")}</Text>
              </Button>
            </>
          }
        >
          <Text class="text-sm text-muted-foreground">{t("This cannot be undone.")}</Text>
        </SettingsModalDialog>
      ) : null}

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
      onRenameProject={props.onRenameProject}
      onProjectOverrideChange={props.onProjectOverrideChange}
      onRemoveProject={props.onRemoveProject}
      projectOverrides={props.projectOverrides}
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
          providerProbes={props.providerProbes}
          onProviderProbesChange={props.onProviderProbesChange}
          onRefreshCatalog={props.onRefreshCatalog}
          favorites={props.favorites}
          onToggleFavoriteModel={props.onToggleFavoriteModel}
          usageSources={props.usageSources}
          textGenerators={props.textGenerators}
          onUsageSourcesChange={props.onUsageSourcesChange}
          onTextGeneratorsChange={props.onTextGeneratorsChange}
          onInstallRequest={props.onInstallRequest}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          environments={props.environments}
          onUpsertEnvironment={props.onUpsertEnvironment}
          onDeleteEnvironment={props.onDeleteEnvironment}
          onAddUserProject={props.onAddUserProject}
          envSettings={props.envSettings}
          onEnvSettingsChange={props.onEnvSettingsChange}
          settingsScopeEnv={props.settingsScopeEnv}
          settingsScopeProject={props.settingsScopeProject}
          onSettingsScopeChange={props.onSettingsScopeChange}
          settingsMixed={props.settingsMixed}
          peerLinks={props.peerLinks}
          onLinkEnvironment={props.onLinkEnvironment}
          onUnlinkEnvironment={props.onUnlinkEnvironment}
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
      onRenameProject={props.onRenameProject}
      onProjectOverrideChange={props.onProjectOverrideChange}
      onRemoveProject={props.onRemoveProject}
      projectOverrides={props.projectOverrides}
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
          providerProbes={props.providerProbes}
          onProviderProbesChange={props.onProviderProbesChange}
          onRefreshCatalog={props.onRefreshCatalog}
          favorites={props.favorites}
          onToggleFavoriteModel={props.onToggleFavoriteModel}
          usageSources={props.usageSources}
          textGenerators={props.textGenerators}
          onUsageSourcesChange={props.onUsageSourcesChange}
          onTextGeneratorsChange={props.onTextGeneratorsChange}
          onInstallRequest={props.onInstallRequest}
          secretProviders={props.secretProviders}
          onUpsertSecretProvider={props.onUpsertSecretProvider}
          onDeleteSecretProvider={props.onDeleteSecretProvider}
          deviceHosts={props.deviceHosts}
          environments={props.environments}
          onUpsertEnvironment={props.onUpsertEnvironment}
          onDeleteEnvironment={props.onDeleteEnvironment}
          onAddUserProject={props.onAddUserProject}
          envSettings={props.envSettings}
          onEnvSettingsChange={props.onEnvSettingsChange}
          settingsScopeEnv={props.settingsScopeEnv}
          settingsScopeProject={props.settingsScopeProject}
          onSettingsScopeChange={props.onSettingsScopeChange}
          settingsMixed={props.settingsMixed}
          peerLinks={props.peerLinks}
          onLinkEnvironment={props.onLinkEnvironment}
          onUnlinkEnvironment={props.onUnlinkEnvironment}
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
