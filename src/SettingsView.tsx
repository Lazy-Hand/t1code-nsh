import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Notifications } from "nsh";
import { Button, Input, Select, Slider, Switch } from "nsh/base";
import { Icon } from "./Icon";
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
import type { GeneralSettings, NotificationMode } from "./persistence";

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
  { id: "diffs", label: "Diffs", icon: "file-diff" },
  { id: "keybindings", label: "Keybindings", icon: "keyboard" },
  { id: "voice", label: "Voice", icon: "mic" },
  { id: "snap-shot", label: "Snap-shot", icon: "camera" },
  { id: "providers", label: "Providers", icon: "bot", group: "Agents" },
  { id: "bots", label: "Bots", icon: "bot" },
  { id: "tools", label: "Tools", icon: "plug" },
  { id: "threads", label: "Threads", icon: "messages-square" },
  { id: "browser", label: "Browser", icon: "globe" },
  { id: "devices", label: "Devices", icon: "smartphone" },
  { id: "scheduled-tasks", label: "Scheduled tasks", icon: "calendar-clock" },
  { id: "projects", label: "Projects", icon: "panels-top-left", group: "Code" },
  { id: "source-control", label: "Source control", icon: "git-branch" },
  { id: "worktrees", label: "Worktrees", icon: "folder-tree" },
  { id: "connections", label: "Connections", icon: "server", group: "Connection" },
  { id: "access", label: "Access", icon: "shield-check" },
  { id: "secrets", label: "Secrets", icon: "key-round" },
  { id: "diagnostics", label: "Diagnostics", icon: "wrench" },
  { id: "maintenance", label: "Maintenance", icon: "wrench" },
  { id: "labs", label: "Labs", icon: "flask-conical" },
  { id: "archived", label: "Archived threads", icon: "archive" },
  { id: "about", label: "About", icon: "info" },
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
}) {
  const section = signal("appearance");
  const query = signal("");
  return (
    <View class="flex-1 bg-background flex-row">
      <View class="w-[256px] shrink-0 border-r border-border bg-sidebar">
        <View class="flex-row items-center gap-2 px-3 pt-3 pb-2">
          <View class="flex-1 flex-row items-center gap-2 border border-border rounded-md bg-background px-2">
            <Icon name="search" size={14} />
            <Input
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
          section={section}
        />
      )}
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

function SettingsContent(props: SettingsContentProps) {
  const set = props.onChange;
  const permMsg = signal<string | null>(null);
  const section = props.section;
  const activeLabel = () =>
    t(SECTIONS.find((s) => s.id === section())?.label ?? "Appearance");
  return (
      <Scroll class="flex-1">
        <View class="w-full max-w-[720px] self-center px-6 py-4 gap-6">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm text-muted-foreground">{t("Settings")}</Text>
            <Text class="text-sm text-muted-foreground">/</Text>
            <Text class="flex-1 text-sm font-medium text-foreground">
              {activeLabel()}
            </Text>
            <Button
              class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
              accessibilityLabel={props.language ? t("Restore defaults") : t("Restore defaults")}
              onPress={props.onRestoreDefaults}
            >
              <Icon name="rotate-ccw" size={13} />
              <Text class="text-xs text-foreground">{props.language ? t("Restore defaults") : t("Restore defaults")}</Text>
            </Button>
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={t("Close settings")}
              onPress={props.onClose}
            >
              <Icon name="x" size={16} />
            </Button>
          </View>
          {section() === "general" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Notifications")}
                </Text>
                <View class="border border-border rounded-xl px-4">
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
                <View class="border border-border rounded-xl px-4">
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
                </View>
              </View>
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {props.language ? t("Display") : t("Display")}
                </Text>
                <View class="border border-border rounded-xl px-4">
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
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  {t("Follow-ups")}
                </Text>
                <View class="border border-border rounded-xl px-4">
                  <SettingRow
                    first
                    label={t("Follow-up behavior")}
                    description={t(
                      "Queue follow-ups while the agent runs or steer the current run. Press Cmd + Enter to do the opposite for one message.",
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
          ) : section() === "appearance" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">{props.language ? t("Colors & themes") : t("Colors & themes")}</Text>
                <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                  <SegmentedOption
                    label={props.language ? t("System") : t("System")}
                    selected={props.settings.mode === "system"}
                    onPress={() => set({ mode: "system" })}
                  />
                  <SegmentedOption
                    label={props.language ? t("Light") : t("Light")}
                    selected={props.settings.mode === "light"}
                    onPress={() => set({ mode: "light" })}
                  />
                  <SegmentedOption
                    label={props.language ? t("Dark") : t("Dark")}
                    selected={props.settings.mode === "dark"}
                    onPress={() => set({ mode: "dark" })}
                  />
                </View>
                <View class="flex-row items-center gap-3 pt-1">
                  {ACCENTS.map((accent) => {
                    const selected = props.settings.accent === accent.id;
                    return (
                      <Button
                        class="rounded-full"
                        accessibilityLabel={`${accent.label} accent`}
                        onPress={() => set({ accent: accent.id })}
                      >
                        <View
                          class={`rounded-full p-0.5 border-2 ${
                            selected ? "border-foreground" : "border-transparent"
                          }`}
                        >
                          <View
                            class="size-7 rounded-full"
                            style={{ backgroundColor: accent.light }}
                          />
                        </View>
                      </Button>
                    );
                  })}
                  <Text class="text-sm text-muted-foreground">
                    {
                      ACCENTS.find((a) => a.id === props.settings.accent)
                        ?.label
                    }
                  </Text>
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
                <View class="border border-border rounded-xl px-4">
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
                <View class="border border-border rounded-xl px-4">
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
      section={props.section}
    />
  );
}
