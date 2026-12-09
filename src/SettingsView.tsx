import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Button, Input, Select, Slider, Switch } from "nsh/base";
import { Icon } from "./Icon";
import {
  ACCENTS,
  type AppearanceSettings,
} from "./theme";

interface NavEntry {
  id: string;
  label: string;
  icon: string;
  group?: string;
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
          placeholder="Default"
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
}) {
  const section = signal("appearance");
  const query = signal("");
  const activeLabel =
    SECTIONS.find((s) => s.id === section())?.label ?? "Appearance";
  const set = props.onChange;
  return (
    <View class="flex-1 bg-background flex-row">
      <View class="w-[256px] shrink-0 border-r border-border bg-sidebar">
        <View class="flex-row items-center gap-2 px-3 pt-3 pb-2">
          <View class="flex-1 flex-row items-center gap-2 border border-border rounded-md bg-background px-2">
            <Icon name="search" size={14} />
            <Input
              value={query()}
              onChange={(e) => query.set(e.value)}
              placeholder="Search settings"
              class="flex-1 text-sm py-1.5"
              accessibilityLabel="Search settings"
            />
            <View class="border border-border rounded px-1.5 py-0.5 bg-muted">
              <Text class="text-[10px] text-muted-foreground">/</Text>
            </View>
          </View>
        </View>
        <Scroll class="flex-1">
          <View class="px-2 pb-2 gap-0.5">
            {SECTIONS.filter((s) =>
              s.label.toLowerCase().includes(query().trim().toLowerCase()),
            ).map((item) => {
              const selected = item.id === section();
              return (
                <View class="gap-0.5">
                  {item.group ? (
                    <Text class="text-[11px] font-medium text-muted-foreground px-2.5 pt-3 pb-1">
                      {item.group}
                    </Text>
                  ) : null}
                  <Button
                    class={`flex-row items-center gap-2.5 rounded-md px-2.5 h-8 ${
                      selected ? "bg-accent" : "hover:bg-accent/60"
                    }`}
                    accessibilityLabel={item.label}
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
                      {item.label}
                    </Text>
                  </Button>
                </View>
              );
            })}
          </View>
        </Scroll>
      </View>
      <Scroll class="flex-1">
        <View class="w-full max-w-[720px] self-center px-6 py-4 gap-6">
          <View class="flex-row items-center gap-2">
            <Text class="text-sm text-muted-foreground">Settings</Text>
            <Text class="text-sm text-muted-foreground">/</Text>
            <Text class="flex-1 text-sm font-medium text-foreground">
              {activeLabel}
            </Text>
            <Button
              class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
              accessibilityLabel="Restore defaults"
              onPress={props.onRestoreDefaults}
            >
              <Icon name="rotate-ccw" size={13} />
              <Text class="text-xs text-foreground">Restore defaults</Text>
            </Button>
            <Button
              class="size-8 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel="Close settings"
              onPress={props.onClose}
            >
              <Icon name="x" size={16} />
            </Button>
          </View>
          {section() === "appearance" ? (
            <View class="gap-8">
              <View class="gap-3">
                <Text class="text-base font-semibold text-foreground">
                  Colors & themes
                </Text>
                <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                  <SegmentedOption
                    label="System"
                    selected={props.settings.mode === "system"}
                    onPress={() => set({ mode: "system" })}
                  />
                  <SegmentedOption
                    label="Light"
                    selected={props.settings.mode === "light"}
                    onPress={() => set({ mode: "light" })}
                  />
                  <SegmentedOption
                    label="Dark"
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
                  <Text class="text-sm text-foreground w-[110px]">Diff colors</Text>
                  <View class="flex-row flex-1 border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                    <SegmentedOption
                      label="Red-green"
                      small
                      selected={props.settings.diffColorScheme === "red-green"}
                      onPress={() => set({ diffColorScheme: "red-green" })}
                    />
                    <SegmentedOption
                      label="Blue-orange"
                      small
                      selected={props.settings.diffColorScheme === "blue-orange"}
                      onPress={() => set({ diffColorScheme: "blue-orange" })}
                    />
                  </View>
                </View>
              </View>
              <View>
                <Text class="text-base font-semibold text-foreground pb-1">
                  Interface
                </Text>
                <View class="border border-border rounded-xl px-4">
                  <SettingRow
                    first
                    label="Contrast"
                    description="Adjust the contrast of colors and borders across the interface."
                  >
                    <SliderControl
                      label="Contrast"
                      value={props.settings.contrast}
                      min={50}
                      max={200}
                      onChange={(v) => set({ contrast: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label="Glass opacity"
                    description="Higher values make menus, dialogs, and the composer more solid."
                  >
                    <SliderControl
                      label="Glass opacity"
                      value={props.settings.glassOpacity}
                      min={40}
                      max={100}
                      format={(v) => `${v}%`}
                      onChange={(v) => set({ glassOpacity: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label="Chat width"
                    description="Set how wide messages and the composer can grow on large screens."
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label="Comfortable" small selected={props.settings.chatWidth === "comfortable"} onPress={() => set({ chatWidth: "comfortable" })} />
                      <SegmentedOption label="Wide" small selected={props.settings.chatWidth === "wide"} onPress={() => set({ chatWidth: "wide" })} />
                      <SegmentedOption label="Full" small selected={props.settings.chatWidth === "full"} onPress={() => set({ chatWidth: "full" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="HTML preview width"
                    description="Let HTML previews in a chat grow wider than its messages, which stay centered."
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label="Chat" small selected={props.settings.htmlPreviewWidth === "chat"} onPress={() => set({ htmlPreviewWidth: "chat" })} />
                      <SegmentedOption label="Wide" small selected={props.settings.htmlPreviewWidth === "wide"} onPress={() => set({ htmlPreviewWidth: "wide" })} />
                      <SegmentedOption label="Full" small selected={props.settings.htmlPreviewWidth === "full"} onPress={() => set({ htmlPreviewWidth: "full" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="Effort display"
                    description="Show reasoning effort in the composer as its name, such as High, or as bars."
                  >
                    <View class="flex-row border border-border rounded-lg bg-muted p-0.5 gap-0.5">
                      <SegmentedOption label="Word" small selected={props.settings.effortDisplay === "label"} onPress={() => set({ effortDisplay: "label" })} />
                      <SegmentedOption label="Bars" small selected={props.settings.effortDisplay === "bars"} onPress={() => set({ effortDisplay: "bars" })} />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="Render math"
                    description="Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable."
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        testID="render-math-switch"
                        checked={props.settings.renderMath}
                        accessibilityLabel="Render math"
                        onChange={(e) => set({ renderMath: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="Panel animations"
                    description="Set how fast panels open and close."
                  >
                    <SliderControl
                      label="Panel animation duration"
                      value={props.settings.panelAnimationMs}
                      min={0}
                      max={400}
                      format={(v) => (v === 0 ? "Off" : `${v}ms`)}
                      onChange={(v) => set({ panelAnimationMs: v })}
                    />
                  </SettingRow>
                  <SettingRow
                    label="Environment identification"
                    description="Show Dev or Nightly artwork in the sidebar header."
                  >
                    <Select
                      value={props.settings.environmentIdentification}
                      onChange={(e) =>
                        set({
                          environmentIdentification: e.value as AppearanceSettings["environmentIdentification"],
                        })
                      }
                      items={[
                        { value: "artwork", title: "Artwork" },
                        { value: "nightly-artwork", title: "Nightly artwork" },
                        { value: "dev-artwork", title: "Dev artwork" },
                        { value: "pill", title: "Version pill" },
                        { value: "none", title: "None" },
                      ]}
                      accessibilityLabel="Environment identification"
                    />
                  </SettingRow>
                  <SettingRow
                    label="Keep composer context"
                    description="Keep branch and worktree controls below the composer after a thread starts."
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        testID="composer-context-switch"
                        checked={props.settings.composerContext}
                        accessibilityLabel="Keep composer context visible in active threads"
                        onChange={(e) => set({ composerContext: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
              </View>
              <View>
                <Text class="text-base font-semibold text-foreground pb-1">
                  Typography
                </Text>
                <View class="border border-border rounded-xl px-4">
                  <FontRow
                    first
                    label="Interface font"
                    description="Everything outside code blocks and the terminal."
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
                        label="Prompt font"
                        description="Only the box you write prompts in. Mono works well here."
                        family={props.settings.fontPrompt}
                        onFamily={(v) => set({ fontPrompt: v })}
                        size={props.settings.promptSize}
                        minSize={12}
                        maxSize={20}
                        onSize={(v) => set({ promptSize: v })}
                      />
                      <FontRow
                        label="Code font"
                        description="Code blocks, diffs, and file previews."
                        family={props.settings.fontCode}
                        onFamily={(v) => set({ fontCode: v })}
                        size={props.settings.codeSize}
                        minSize={10}
                        maxSize={18}
                        onSize={(v) => set({ codeSize: v })}
                      />
                      <FontRow
                        label="Terminal font"
                        description="Terminal output, independent from code blocks and diffs."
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
                      label="Monospace font"
                      description="Code blocks, diffs, file previews, and the terminal."
                      family={props.settings.fontCode}
                      onFamily={(v) => set({ fontCode: v })}
                      size={props.settings.codeSize}
                      minSize={10}
                      maxSize={18}
                      onSize={(v) => set({ codeSize: v })}
                    />
                  )}
                  <SettingRow
                    label="Wrap code"
                    description="Wrap long lines in code blocks, diffs, and file previews by default."
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        checked={props.settings.wordWrap}
                        accessibilityLabel="Wrap code, diffs, and file previews by default"
                        onChange={(e) => set({ wordWrap: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="Separate fonts"
                    description="Set the prompt, code, and terminal fonts separately instead of one monospace font."
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        checked={props.settings.separateFonts}
                        accessibilityLabel="Separate fonts"
                        onChange={(e) => set({ separateFonts: e.checked })}
                      />
                    </View>
                  </SettingRow>
                  <SettingRow
                    label="Font smoothing"
                    description="Use thinner grayscale text smoothing instead of the macOS default."
                  >
                    <View class="flex-row justify-end">
                      <Switch
                        checked={props.settings.fontSmoothing}
                        accessibilityLabel="Font smoothing"
                        onChange={(e) => set({ fontSmoothing: e.checked })}
                      />
                    </View>
                  </SettingRow>
                </View>
                <Text class="text-xs text-muted-foreground pt-3">
                  Panel animation duration, interface font size and font
                  smoothing are stored, but NSH has no global switch for
                  them yet. Custom theme import/editor from the original
                  is not ported — accent presets above cover the built-in
                  color choices.
                </Text>
              </View>
            </View>
          ) : (
            <View class="gap-2 py-4">
              <Text class="text-base font-semibold text-foreground">
                {activeLabel}
              </Text>
              <Text class="text-sm text-muted-foreground">
                Not implemented yet — this milestone only wires the
                Appearance settings. Everything else on this page is a
                visual placeholder.
              </Text>
            </View>
          )}
        </View>
      </Scroll>
    </View>
  );
}