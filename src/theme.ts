import { colorScheme, setTheme, Storage } from "nsh";
import type { TranslationKey } from "./i18n";

// Appearance settings — every field mirrors the original's
// packages/contracts/src/settings.ts (ranges/defaults verbatim) and
// apps/web/src/appearanceFonts.ts (font stack resolution).
// LIGHT_VARS / DARK_VARS mirror the theme in nsh.json; keep them in sync.

export type AppearanceMode = "system" | "light" | "dark";
export type BuiltInThemeId = "default" | "t3-chat" | "grove" | "ocean" | "ember" | "iris";
/** A user-imported palette (original custom theme): the same token names as
 * the built-in palettes, per appearance. */
export interface CustomThemePalette {
  light: Record<string, string>;
  dark: Record<string, string>;
}
export type ThemeId = BuiltInThemeId | "custom";
export type AccentId = "indigo" | "teal" | "orange" | "rose" | "pink" | "green" | "blue" | "violet";
export type ChatWidth = "comfortable" | "wide" | "full";
export type HtmlPreviewWidth = "chat" | "wide" | "full";
export type EffortDisplay = "label" | "bars";
export type DiffColorScheme = "red-green" | "blue-orange";
export type EnvironmentIdentification =
  | "artwork"
  | "nightly-artwork"
  | "dev-artwork"
  | "pill"
  | "none";

export interface AppearanceSettings {
  mode: AppearanceMode;
  themeId: ThemeId;
  /** Imported palette, used when themeId is "custom". */
  customTheme: CustomThemePalette | null;
  accent: AccentId;
  /** 50..200, default 100 (contracts MIN/MAX_APPEARANCE_CONTRAST). */
  contrast: number;
  /** 40..100, default 80 (MIN/MAX_GLASS_OPACITY). */
  glassOpacity: number;
  /** 0..400 ms, default 0. Stored only: NSH has no global panel-transition duration. */
  panelAnimationMs: number;
  chatWidth: ChatWidth;
  htmlPreviewWidth: HtmlPreviewWidth;
  effortDisplay: EffortDisplay;
  diffColorScheme: DiffColorScheme;
  /** mathRenderingEnabled, default false (opt-in TeX in contracts). */
  renderMath: boolean;
  environmentIdentification: EnvironmentIdentification;
  /** persistComposerContextStrip, default false. */
  composerContext: boolean;
  /** wordWrap, default true. */
  wordWrap: boolean;
  /** Stored only: NSH text rendering has no font-smoothing switch. */
  fontSmoothing: boolean;
  separateFonts: boolean;
  fontSans: string;
  fontPrompt: string;
  fontCode: string;
  fontTerminal: string;
  /** 12..20 default 16. Stored: NSH text sizes are fixed points, no root scale. */
  interfaceSize: number;
  /** 12..20 default 14 — applied to the composer input when separate. */
  promptSize: number;
  /** 10..18 default 13 — applied to diff/code text. */
  codeSize: number;
  /** 8..20 default 12 — applied to terminals (or follows code when not separate). */
  terminalSize: number;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  mode: "system",
  themeId: "default",
  customTheme: null,
  accent: "indigo",
  contrast: 100,
  glassOpacity: 80,
  panelAnimationMs: 0,
  chatWidth: "comfortable",
  htmlPreviewWidth: "chat",
  effortDisplay: "label",
  diffColorScheme: "red-green",
  renderMath: false,
  environmentIdentification: "artwork",
  composerContext: false,
  wordWrap: true,
  fontSmoothing: true,
  separateFonts: false,
  fontSans: "",
  fontPrompt: "",
  fontCode: "",
  fontTerminal: "",
  interfaceSize: 16,
  promptSize: 14,
  codeSize: 13,
  terminalSize: 12,
};

/** Pure: validate an imported palette (original theme import): every value
 * must be a string, and unknown token names are dropped. */
export function parseCustomTheme(raw: unknown): CustomThemePalette | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { light?: unknown; dark?: unknown };
  const clean = (value: unknown): Record<string, string> | null => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (typeof entry !== "string" || !entry.trim()) continue;
      if (!(key in LIGHT_VARS)) continue;
      out[key] = entry.trim();
    }
    return Object.keys(out).length > 0 ? out : null;
  };
  const light = clean(record.light);
  const dark = clean(record.dark);
  if (!light || !dark) return null;
  return { light, dark };
}

/** Pure: the theme as JSON, for copying or importing elsewhere. */
export function exportThemeJson(settings: AppearanceSettings): string {
  const custom =
    settings.themeId === "custom" && settings.customTheme ? settings.customTheme : null;
  const entry =
    BUILT_IN_THEME_PALETTES.find((t) => t.id === settings.themeId) ??
    BUILT_IN_THEME_PALETTES[0];
  return JSON.stringify(
    {
      id: "custom",
      label: "Custom",
      accent: settings.accent,
      light: custom ? { ...LIGHT_VARS, ...custom.light } : entry.light,
      dark: custom ? { ...DARK_VARS, ...custom.dark } : entry.dark,
    },
    null,
    2,
  );
}

/** Pure: an import's text to a palette, or an error message key. */
export function parseThemeImport(
  text: string,
): { palette: CustomThemePalette } | { error: "json" | "shape" } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: "json" };
  }
  const palette = parseCustomTheme(raw);
  return palette ? { palette } : { error: "shape" };
}

/** The token order of the per-color theme editor (palette keys). */
export const THEME_COLOR_SCHEMES = ["light", "dark"] as const;
export type ThemeColorScheme = (typeof THEME_COLOR_SCHEMES)[number];

const TOKEN_LABELS: Record<string, TranslationKey> = {
  background: "Background",
  foreground: "Text",
  card: "Card",
  "card-foreground": "Card text",
  popover: "Popover",
  "popover-foreground": "Popover text",
  primary: "Primary",
  "primary-foreground": "Primary text",
  muted: "Muted",
  "muted-foreground": "Muted text",
  accent: "Accent",
  "accent-foreground": "Accent text",
  border: "Border",
  input: "Input border",
  ring: "Focus ring",
  sidebar: "Sidebar",
  "sidebar-foreground": "Sidebar text",
  "sidebar-accent": "Sidebar accent",
  "sidebar-accent-foreground": "Sidebar accent text",
  "sidebar-border": "Sidebar border",
  "sidebar-row-hover": "Sidebar row hover",
  "sidebar-row-active": "Sidebar row active",
  "sidebar-row-selected": "Sidebar row selected",
  "secondary-label": "Secondary text",
  success: "Success",
  "success-foreground": "Success text",
  message: "User message",
  "message-foreground": "User message text",
  "info-foreground": "Info text",
  destructive: "Destructive",
  "destructive-foreground": "Destructive text",
  error: "Error",
  "error-foreground": "Error text",
  warning: "Warning",
  "warning-foreground": "Warning text",
};

/** Pure: human label for a palette token (original role labels). */
export function themeColorLabel(token: string): TranslationKey {
  const known = TOKEN_LABELS[token];
  if (known) return known;
  const words = token.split("-");
  return words
    .map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ") as TranslationKey;
}

const NAMED_COLORS = new Set([
  "transparent",
  "currentcolor",
  "black",
  "white",
  "red",
  "green",
  "blue",
  "gray",
  "grey",
  "orange",
  "yellow",
  "purple",
  "pink",
  "teal",
  "cyan",
  "magenta",
  "brown",
  "navy",
  "olive",
  "maroon",
  "silver",
  "lime",
  "aqua",
  "fuchsia",
  "gold",
  "indigo",
  "violet",
  "crimson",
  "seagreen",
  "tomato",
  "slategray",
  "rebeccapurple",
]);

const COLOR_FUNCTIONS = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "var",
]);

/** Pure: a CSS color the theme editor accepts (hex, function, named, var). */
export function isThemeColorValue(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.length > 80) return false;
  if (/[;{}<>]/.test(value)) return false;
  if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return true;
  if (NAMED_COLORS.has(value.toLowerCase())) return true;
  const match = /^([a-z]+)\(([^()]*)\)$/i.exec(value);
  if (!match) return false;
  const fn = (match[1] ?? "").toLowerCase();
  const body = match[2] ?? "";
  if (!COLOR_FUNCTIONS.has(fn) || !body.trim()) return false;
  return fn === "var" ? body.trim().startsWith("--") : /[0-9]/.test(body);
}

/** Pure: the palette shown for a scheme (custom overrides over the built-in). */
export function paletteForScheme(
  settings: AppearanceSettings,
  scheme: ThemeColorScheme,
): Record<string, string> {
  const custom =
    settings.themeId === "custom" && settings.customTheme ? settings.customTheme : null;
  if (custom) {
    return scheme === "dark"
      ? { ...DARK_VARS, ...custom.dark }
      : { ...LIGHT_VARS, ...custom.light };
  }
  const entry =
    BUILT_IN_THEME_PALETTES.find((t) => t.id === settings.themeId) ??
    BUILT_IN_THEME_PALETTES[0];
  return scheme === "dark" ? { ...entry.dark } : { ...entry.light };
}

/** Pure: set or clear one token override in a scheme (empty clears it). */
export function withThemeColor(
  settings: AppearanceSettings,
  scheme: ThemeColorScheme,
  token: string,
  value: string,
): CustomThemePalette {
  const base = settings.customTheme ?? { light: {}, dark: {} };
  const next: CustomThemePalette = { light: { ...base.light }, dark: { ...base.dark } };
  const trimmed = value.trim();
  if (!trimmed) delete next[scheme][token];
  else next[scheme][token] = trimmed;
  return next;
}

/** Comfortable 46rem, wide 72rem, full = no cap (original CSS values). */
export const CHAT_WIDTH_PX: Record<ChatWidth, number | undefined> = {
  comfortable: 736,
  wide: 1152,
  full: undefined,
};

export const HTML_PREVIEW_WIDTH_PX: Record<HtmlPreviewWidth, number | undefined> = {
  chat: 736,
  wide: 1152,
  full: undefined,
};

// DEFAULT_SANS_FONT_STACK / DEFAULT_CODE_FONT_STACK from appearanceFonts.ts.
export const DEFAULT_SANS_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", system-ui, sans-serif';
export const DEFAULT_CODE_FONT_STACK =
  '"SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';

const LIGHT_VARS: Record<string, string> = {
  background: "#fcfcfd",
  foreground: "#18181b",
  card: "#ffffff",
  "card-foreground": "#18181b",
  popover: "#ffffff",
  "popover-foreground": "#18181b",
  primary: "oklch(0.488 0.217 264)",
  "primary-foreground": "#ffffff",
  muted: "#fafafa",
  "muted-foreground": "#71717a",
  accent: "#f4f4f5",
  "accent-foreground": "#18181b",
  border: "#e4e4e7",
  input: "#d4d4d8",
  ring: "oklch(0.488 0.217 264)",
  sidebar: "#fafafa",
  "sidebar-foreground": "#18181b",
  "sidebar-accent": "#ffffff",
  "sidebar-accent-foreground": "#18181b",
  "sidebar-border": "#e4e4e7",
  "sidebar-row-hover": "#fcfcfd",
  "sidebar-row-active": "#ffffff",
  "sidebar-row-selected": "#ffffff",
  "secondary-label": "#71717a",
  success: "#10b981",
  "success-foreground": "#047857",
  message: "#ebebed",
  "message-foreground": "#18181b",
  "info-foreground": "#1d4ed8",
  destructive: "#ef4444",
  "destructive-foreground": "#b91c1c",
  error: "#ef4444",
  "error-foreground": "#b91c1c",
  warning: "#f59e0b",
  "warning-foreground": "#b45309",
};

const DARK_VARS: Record<string, string> = {
  background: "#000000",
  foreground: "#f5f5f5",
  card: "#111111",
  "card-foreground": "#f5f5f5",
  popover: "#111111",
  "popover-foreground": "#f5f5f5",
  primary: "oklch(0.571 0.21 264)",
  "primary-foreground": "#ffffff",
  muted: "#080808",
  "muted-foreground": "#a3a3a3",
  accent: "#0a0a0a",
  "accent-foreground": "#f5f5f5",
  border: "#141414",
  input: "#1c1c1c",
  ring: "oklch(0.571 0.21 264)",
  sidebar: "#111111",
  "sidebar-foreground": "#f5f5f5",
  "sidebar-accent": "#1c1c1c",
  "sidebar-accent-foreground": "#f5f5f5",
  "sidebar-border": "#141414",
  "sidebar-row-hover": "#141414",
  "sidebar-row-active": "#1c1c1c",
  "sidebar-row-selected": "#121212",
  "secondary-label": "#8f8f8f",
  success: "#10b981",
  "success-foreground": "#34d399",
  message: "#1d1d1d",
  "message-foreground": "#f5f5f5",
  "info-foreground": "#60a5fa",
  destructive: "#f15757",
  "destructive-foreground": "#f87171",
  error: "#f15757",
  "error-foreground": "#f87171",
  warning: "#f59e0b",
  "warning-foreground": "#fbbf24",
};

/** Palette tokens in editor order (the original lists roles in this order). */
export const THEME_TOKEN_KEYS: readonly string[] = Object.keys(LIGHT_VARS);

export type BuiltInThemeLabel = "T3 Code" | "T3 Chat" | "Grove" | "Ocean" | "Ember" | "Iris";

export interface BuiltInThemePalette {
  id: BuiltInThemeId;
  label: BuiltInThemeLabel;
  accent: AccentId;
  light: Record<string, string>;
  dark: Record<string, string>;
}

interface RawThemeColors {
  canvas: string;
  surface: string;
  surfaceOverlay: string;
  text: string;
  border: string;
  input: string;
  focus: string;
  muted: string;
  mutedForeground: string;
  secondaryLabel: string;
  warning: string;
  warningForeground: string;
  accentSurface: string;
  accentSurfaceForeground: string;
  messageSurface: string;
  messageForeground: string;
  messageAction: string;
  messageActionForeground: string;
  sidebar: string;
  sidebarForeground: string;
  sidebarRowHover: string;
  sidebarRowActive: string;
  sidebarRowSelected: string;
  sidebarBorder: string;
}

function mapThemeColorsToVars(
  c: RawThemeColors,
  appearance: "light" | "dark",
): Record<string, string> {
  return {
    background: c.canvas,
    foreground: c.text,
    card: c.surface,
    "card-foreground": c.text,
    popover: c.surfaceOverlay,
    "popover-foreground": c.text,
    primary: c.messageAction,
    "primary-foreground": c.messageActionForeground,
    muted: c.muted,
    "muted-foreground": c.mutedForeground,
    accent: c.accentSurface,
    "accent-foreground": c.accentSurfaceForeground,
    border: c.border,
    input: c.input,
    ring: c.focus,
    sidebar: c.sidebar,
    "sidebar-foreground": c.sidebarForeground,
    "sidebar-accent": c.sidebarRowActive,
    "sidebar-accent-foreground": c.sidebarForeground,
    "sidebar-border": c.sidebarBorder,
    "sidebar-row-hover": c.sidebarRowHover,
    "sidebar-row-active": c.sidebarRowActive,
    "sidebar-row-selected": c.sidebarRowSelected,
    "secondary-label": c.secondaryLabel,
    success: "#10b981",
    "success-foreground": appearance === "dark" ? "#34d399" : "#047857",
    message: c.messageSurface,
    "message-foreground": c.messageForeground,
    "info-foreground": appearance === "dark" ? "#60a5fa" : "#1d4ed8",
    warning: c.warning,
    "warning-foreground": c.warningForeground,
  };
}

// Verbatim built-in palettes from /Users/lazyhand/workspace/t1-code/packages/shared/src/themePalettes.ts
export const BUILT_IN_THEME_PALETTES: readonly BuiltInThemePalette[] = [
  {
    id: "default",
    label: "T3 Code",
    accent: "indigo",
    light: LIGHT_VARS,
    dark: DARK_VARS,
  },
  {
    id: "t3-chat",
    label: "T3 Chat",
    accent: "pink",
    light: mapThemeColorsToVars(
      {
        canvas: "oklch(0.982446 0.010114 325.653)",
        surface: "oklch(0.971835 0.012884 321.894)",
        surfaceOverlay: "oklch(1 0 0)",
        text: "oklch(0.325698 0.116116 325.037)",
        border: "oklch(0.923531 0.021247 328.096)",
        input: "oklch(0.851713 0.055822 336.6)",
        focus: "oklch(0.591646 0.217985 0.584)",
        muted: "oklch(0.802407 0.090963 345.892)",
        mutedForeground: "oklch(0.428932 0.163929 354.332)",
        secondaryLabel: "oklch(0.494754 0.190937 354.544)",
        warning: "oklch(0.76859 0.164659 70.08)",
        warningForeground: "oklch(0.54612 0.143036 48.949)",
        accentSurface: "oklch(0.939552 0.024286 321.664)",
        accentSurfaceForeground: "oklch(0.396296 0.025134 285.196)",
        messageSurface: "oklch(0.926746 0.037898 332.6)",
        messageForeground: "oklch(0.354591 0.093575 307.568)",
        messageAction: "oklch(0.591646 0.217985 0.584)",
        messageActionForeground: "oklch(1 0 0)",
        sidebar: "oklch(0.928886 0.031178 322.592)",
        sidebarForeground: "oklch(0.396296 0.025134 285.196)",
        sidebarRowHover: "oklch(0.978851 0.001321 106.424)",
        sidebarRowActive: "oklch(0.978851 0.001321 106.424)",
        sidebarRowSelected: "oklch(0.978851 0.001321 106.424)",
        sidebarBorder: "oklch(0.938313 0.002552 48.717)",
      },
      "light",
    ),
    dark: mapThemeColorsToVars(
      {
        canvas: "oklch(0.22813 0.020366 307.469)",
        surface: "oklch(0.267101 0.02016 311.799)",
        surfaceOverlay: "oklch(0.154761 0.01316 338.901)",
        text: "oklch(0.980735 0.004092 301.426)",
        border: "oklch(0.266943 0.015262 302.425)",
        input: "oklch(0.266817 0.02897 344.461)",
        focus: "oklch(0.591646 0.217985 0.584)",
        muted: "oklch(0.360924 0.021469 316.83)",
        mutedForeground: "oklch(0.880303 0.03077 342.696)",
        secondaryLabel: "oklch(0.880303 0.03077 342.696)",
        warning: "oklch(0.76859 0.164659 70.08)",
        warningForeground: "oklch(0.836861 0.164422 84.429)",
        accentSurface: "oklch(0.364912 0.050794 308.491)",
        accentSurfaceForeground: "oklch(0.964695 0.009139 341.803)",
        messageSurface: "oklch(0.273791 0.025541 309.079)",
        messageForeground: "oklch(0.949872 0.021269 306.838)",
        messageAction: "oklch(0.460685 0.185347 4.099)",
        messageActionForeground: "oklch(0.901233 0.057189 343.694)",
        sidebar: "oklch(0.185778 0.019368 322.159)",
        sidebarForeground: "oklch(0.967434 0.001326 286.375)",
        sidebarRowHover: "oklch(0.23366 0.026081 338.196)",
        sidebarRowActive: "oklch(0.23366 0.026081 338.196)",
        sidebarRowSelected: "oklch(0.23366 0.026081 338.196)",
        sidebarBorder: "oklch(0.269132 0.030766 351.067)",
      },
      "dark",
    ),
  },
  {
    id: "grove",
    label: "Grove",
    accent: "green",
    light: mapThemeColorsToVars(
      {
        canvas: "oklch(0.972369 0.005497 157.15)",
        surface: "oklch(0.972369 0.005497 157.15)",
        surfaceOverlay: "oklch(0.932695 0.003778 160.944)",
        text: "oklch(0.222003 0.03479 328.979)",
        border: "oklch(0.864831 0.01312 167.255)",
        input: "oklch(0.829746 0.016084 168.234)",
        focus: "oklch(0.523295 0.112292 158.089)",
        muted: "oklch(0.945455 0.012308 162.879)",
        mutedForeground: "oklch(0.527266 0.012309 320.683)",
        secondaryLabel: "oklch(0.540472 0.014944 326.176)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.545036 0.155019 45.359)",
        accentSurface: "oklch(0.909438 0.021521 164.612)",
        accentSurfaceForeground: "oklch(0.222003 0.03479 328.979)",
        messageSurface: "oklch(0.891377 0.026164 164.929)",
        messageForeground: "oklch(0.222003 0.03479 328.979)",
        messageAction: "oklch(0.535028 0.106403 77.549)",
        messageActionForeground: "oklch(0.990339 0.008411 325.64)",
        sidebar: "oklch(0.936464 0.014601 163.554)",
        sidebarForeground: "oklch(0.222003 0.03479 328.979)",
        sidebarRowHover: "oklch(0.886676 0.027374 164.983)",
        sidebarRowActive: "oklch(0.85335 0.03597 165.158)",
        sidebarRowSelected: "oklch(0.836654 0.040284 165.149)",
        sidebarBorder: "oklch(0.860274 0.010287 168.339)",
      },
      "light",
    ),
    dark: mapThemeColorsToVars(
      {
        canvas: "oklch(0.260865 0.02152 162.75)",
        surface: "oklch(0.260865 0.02152 162.75)",
        surfaceOverlay: "oklch(0.411828 0.014378 166.627)",
        text: "oklch(0.990339 0.008411 325.64)",
        border: "oklch(0.457475 0.044046 160.971)",
        input: "oklch(0.519849 0.049896 160.863)",
        focus: "oklch(0.796228 0.133058 157.319)",
        muted: "oklch(0.339728 0.039456 160.274)",
        mutedForeground: "oklch(0.715427 0.010896 171.428)",
        secondaryLabel: "oklch(0.666747 0.004239 187.292)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.829017 0.171221 81.038)",
        accentSurface: "oklch(0.437021 0.060312 158.962)",
        accentSurfaceForeground: "oklch(0.990339 0.008411 325.64)",
        messageSurface: "oklch(0.470111 0.067221 158.676)",
        messageForeground: "oklch(0.990339 0.008411 325.64)",
        messageAction: "oklch(0.791603 0.129713 83.299)",
        messageActionForeground: "oklch(0.222003 0.03479 328.979)",
        sidebar: "oklch(0.309925 0.032827 160.944)",
        sidebarForeground: "oklch(0.990339 0.008411 325.64)",
        sidebarRowHover: "oklch(0.374959 0.047124 159.686)",
        sidebarRowActive: "oklch(0.41688 0.056069 159.165)",
        sidebarRowSelected: "oklch(0.437466 0.060406 158.958)",
        sidebarBorder: "oklch(0.569253 0.015933 167.062)",
      },
      "dark",
    ),
  },
  {
    id: "ocean",
    label: "Ocean",
    accent: "blue",
    light: mapThemeColorsToVars(
      {
        canvas: "oklch(0.974199 0.002856 241.597)",
        surface: "oklch(0.974199 0.002856 241.597)",
        surfaceOverlay: "oklch(0.934442 0.003181 269.1)",
        text: "oklch(0.222003 0.03479 328.979)",
        border: "oklch(0.867646 0.013482 252.362)",
        input: "oklch(0.832939 0.017389 252.598)",
        focus: "oklch(0.536684 0.120219 247.01)",
        muted: "oklch(0.948004 0.009649 241.695)",
        mutedForeground: "oklch(0.528741 0.01828 313.823)",
        secondaryLabel: "oklch(0.541555 0.017468 323.531)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.546927 0.155556 45.359)",
        accentSurface: "oklch(0.91295 0.018827 241.836)",
        accentSurfaceForeground: "oklch(0.222003 0.03479 328.979)",
        messageSurface: "oklch(0.895373 0.023469 241.913)",
        messageForeground: "oklch(0.222003 0.03479 328.979)",
        messageAction: "oklch(0.493961 0.08175 201.584)",
        messageActionForeground: "oklch(0.990339 0.008411 325.64)",
        sidebar: "oklch(0.939254 0.01193 241.729)",
        sidebarForeground: "oklch(0.222003 0.03479 328.979)",
        sidebarRowHover: "oklch(0.890798 0.024681 241.933)",
        sidebarRowActive: "oklch(0.858363 0.033325 242.089)",
        sidebarRowSelected: "oklch(0.842113 0.037689 242.174)",
        sidebarBorder: "oklch(0.862823 0.011384 256.926)",
      },
      "light",
    ),
    dark: mapThemeColorsToVars(
      {
        canvas: "oklch(0.242641 0.024125 250.573)",
        surface: "oklch(0.242641 0.024125 250.573)",
        surfaceOverlay: "oklch(0.398517 0.018232 255.72)",
        text: "oklch(0.990339 0.008411 325.64)",
        border: "oklch(0.438653 0.039496 245.44)",
        input: "oklch(0.500905 0.043574 244.781)",
        focus: "oklch(0.758933 0.105833 241.548)",
        muted: "oklch(0.319287 0.036766 246.065)",
        mutedForeground: "oklch(0.691936 0.016294 261.588)",
        secondaryLabel: "oklch(0.652227 0.01149 273.31)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.829017 0.171221 81.038)",
        accentSurface: "oklch(0.413315 0.051874 243.855)",
        accentSurfaceForeground: "oklch(0.990339 0.008411 325.64)",
        messageSurface: "oklch(0.445224 0.056936 243.413)",
        messageForeground: "oklch(0.990339 0.008411 325.64)",
        messageAction: "oklch(0.793363 0.105022 199.893)",
        messageActionForeground: "oklch(0.222003 0.03479 328.979)",
        sidebar: "oklch(0.290387 0.032043 247.274)",
        sidebarForeground: "oklch(0.990339 0.008411 325.64)",
        sidebarRowHover: "oklch(0.353381 0.042285 245.043)",
        sidebarRowActive: "oklch(0.393878 0.048778 244.179)",
        sidebarRowSelected: "oklch(0.413744 0.051943 243.848)",
        sidebarBorder: "oklch(0.55859 0.019001 256.223)",
      },
      "dark",
    ),
  },
  {
    id: "ember",
    label: "Ember",
    accent: "orange",
    light: mapThemeColorsToVars(
      {
        canvas: "oklch(0.976527 0.002685 60.725)",
        surface: "oklch(0.976527 0.002685 60.725)",
        surfaceOverlay: "oklch(0.936659 0.002879 29.96)",
        text: "oklch(0.222003 0.03479 328.979)",
        border: "oklch(0.870631 0.013204 39.431)",
        input: "oklch(0.836213 0.017153 38.661)",
        focus: "oklch(0.552831 0.129438 44.656)",
        muted: "oklch(0.950842 0.009273 51.528)",
        mutedForeground: "oklch(0.530413 0.018453 341.181)",
        secondaryLabel: "oklch(0.543023 0.017316 331.964)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.549154 0.156188 45.359)",
        accentSurface: "oklch(0.916502 0.01832 49.597)",
        accentSurfaceForeground: "oklch(0.222003 0.03479 328.979)",
        messageSurface: "oklch(0.899296 0.022939 49.163)",
        messageForeground: "oklch(0.222003 0.03479 328.979)",
        messageAction: "oklch(0.516323 0.161628 24.82)",
        messageActionForeground: "oklch(0.990339 0.008411 325.64)",
        sidebar: "oklch(0.942267 0.01151 50.785)",
        sidebarForeground: "oklch(0.222003 0.03479 328.979)",
        sidebarRowHover: "oklch(0.894819 0.024151 49.073)",
        sidebarRowActive: "oklch(0.863104 0.032855 48.586)",
        sidebarRowSelected: "oklch(0.84723 0.037292 48.403)",
        sidebarBorder: "oklch(0.865593 0.011154 35.246)",
      },
      "light",
    ),
    dark: mapThemeColorsToVars(
      {
        canvas: "oklch(0.245899 0.019144 42.044)",
        surface: "oklch(0.245899 0.019144 42.044)",
        surfaceOverlay: "oklch(0.401111 0.014308 34.896)",
        text: "oklch(0.990339 0.008411 325.64)",
        border: "oklch(0.44099 0.040202 48.807)",
        input: "oklch(0.503003 0.045721 49.44)",
        focus: "oklch(0.762174 0.124117 52.082)",
        muted: "oklch(0.322144 0.03574 48.309)",
        mutedForeground: "oklch(0.692479 0.015227 30.963)",
        secondaryLabel: "oklch(0.654017 0.009505 13.287)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.829017 0.171221 81.038)",
        accentSurface: "oklch(0.416048 0.055354 50.484)",
        accentSurfaceForeground: "oklch(0.990339 0.008411 325.64)",
        messageSurface: "oklch(0.447961 0.061874 50.849)",
        messageForeground: "oklch(0.990339 0.008411 325.64)",
        messageAction: "oklch(0.747955 0.135578 29.432)",
        messageActionForeground: "oklch(0.222003 0.03479 328.979)",
        sidebar: "oklch(0.293349 0.029554 46.882)",
        sidebarForeground: "oklch(0.990339 0.008411 325.64)",
        sidebarRowHover: "oklch(0.356163 0.042933 49.385)",
        sidebarRowActive: "oklch(0.396617 0.051353 50.201)",
        sidebarRowSelected: "oklch(0.416477 0.055442 50.489)",
        sidebarBorder: "oklch(0.560372 0.016998 36.179)",
      },
      "dark",
    ),
  },
  {
    id: "iris",
    label: "Iris",
    accent: "violet",
    light: mapThemeColorsToVars(
      {
        canvas: "oklch(0.976531 0.003855 303.226)",
        surface: "oklch(0.976531 0.003855 303.226)",
        surfaceOverlay: "oklch(0.936665 0.005041 310.132)",
        text: "oklch(0.222003 0.03479 328.979)",
        border: "oklch(0.869608 0.018226 303.859)",
        input: "oklch(0.834773 0.023405 303.676)",
        focus: "oklch(0.525348 0.15373 294.176)",
        muted: "oklch(0.950194 0.011956 300.733)",
        mutedForeground: "oklch(0.529955 0.022319 321.556)",
        secondaryLabel: "oklch(0.543042 0.018894 325.652)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.549154 0.156188 45.359)",
        accentSurface: "oklch(0.914882 0.022965 299.986)",
        accentSurfaceForeground: "oklch(0.222003 0.03479 328.979)",
        messageSurface: "oklch(0.897143 0.028558 299.758)",
        messageForeground: "oklch(0.222003 0.03479 328.979)",
        messageAction: "oklch(0.516084 0.185229 340.776)",
        messageActionForeground: "oklch(0.990339 0.008411 325.64)",
        sidebar: "oklch(0.941387 0.014687 300.474)",
        sidebarForeground: "oklch(0.222003 0.03479 328.979)",
        sidebarRowHover: "oklch(0.892522 0.030022 299.704)",
        sidebarRowActive: "oklch(0.85971 0.040501 299.36)",
        sidebarRowSelected: "oklch(0.843236 0.045818 299.198)",
        sidebarBorder: "oklch(0.864805 0.015938 305.371)",
      },
      "light",
    ),
    dark: mapThemeColorsToVars(
      {
        canvas: "oklch(0.225975 0.031062 293.741)",
        surface: "oklch(0.225975 0.031062 293.741)",
        surfaceOverlay: "oklch(0.386739 0.024023 297.509)",
        text: "oklch(0.990339 0.008411 325.64)",
        border: "oklch(0.40874 0.058536 295.893)",
        input: "oklch(0.46756 0.065775 296.265)",
        focus: "oklch(0.671712 0.169136 293.929)",
        muted: "oklch(0.291515 0.05276 294.209)",
        mutedForeground: "oklch(0.663321 0.025932 301.862)",
        secondaryLabel: "oklch(0.640465 0.016197 304.171)",
        warning: "oklch(0.772406 0.172798 65.367)",
        warningForeground: "oklch(0.829017 0.171221 81.038)",
        accentSurface: "oklch(0.372436 0.07841 294.204)",
        accentSurfaceForeground: "oklch(0.990339 0.008411 325.64)",
        messageSurface: "oklch(0.399975 0.086965 294.177)",
        messageForeground: "oklch(0.990339 0.008411 325.64)",
        messageAction: "oklch(0.789904 0.130063 337.621)",
        messageActionForeground: "oklch(0.222003 0.03479 328.979)",
        sidebar: "oklch(0.266743 0.044689 294.138)",
        sidebarForeground: "oklch(0.990339 0.008411 325.64)",
        sidebarRowHover: "oklch(0.320808 0.062152 294.23)",
        sidebarRowActive: "oklch(0.355677 0.073167 294.217)",
        sidebarRowSelected: "oklch(0.372806 0.078525 294.203)",
        sidebarBorder: "oklch(0.545895 0.027522 299.871)",
      },
      "dark",
    ),
  },
];

export const ACCENTS: {
  id: AccentId;
  label: string;
  light: string;
  dark: string;
}[] = [
  { id: "indigo", label: "Indigo", light: "oklch(0.488 0.217 264)", dark: "oklch(0.571 0.21 264)" },
  { id: "teal", label: "Teal", light: "#0f766e", dark: "#2dd4bf" },
  { id: "orange", label: "Orange", light: "#c2410c", dark: "#fb923c" },
  { id: "rose", label: "Rose", light: "#be123c", dark: "#fb7185" },
  { id: "pink", label: "Pink", light: "#db2777", dark: "#f472b6" },
  { id: "green", label: "Green", light: "#16a34a", dark: "#4ade80" },
  { id: "blue", label: "Blue", light: "#2563eb", dark: "#60a5fa" },
  { id: "violet", label: "Violet", light: "#7c3aed", dark: "#a78bfa" },
];

export function resolvedSchemeOf(mode: AppearanceMode): "light" | "dark" {
  return mode === "system" ? colorScheme() : mode;
}

function linearChannelToSrgb(channel: number): number {
  const c = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function oklchToRgbUnclamped(L: number, C: number, h: number): { r: number; g: number; b: number } {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const bb = C * Math.sin(hr);
  const l = (L + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * bb) ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

function oklchToRgb(L: number, C: number, h: number): [number, number, number] {
  const isInGamut = (c: number) => {
    const lin = oklchToRgbUnclamped(L, c, h);
    return [lin.r, lin.g, lin.b].every((ch) => ch >= -0.0001 && ch <= 1.0001);
  };
  let mappedC = C;
  if (!isInGamut(C)) {
    let low = 0;
    let high = C;
    for (let step = 0; step < 20; step++) {
      const mid = (low + high) / 2;
      if (isInGamut(mid)) low = mid;
      else high = mid;
    }
    mappedC = low;
  }
  const lin = oklchToRgbUnclamped(L, mappedC, h);
  return [
    linearChannelToSrgb(lin.r),
    linearChannelToSrgb(lin.g),
    linearChannelToSrgb(lin.b),
  ];
}

function parseColorRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const oklchMatch = /^oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)$/i.exec(trimmed);
  if (oklchMatch) {
    const L = parseFloat(oklchMatch[1]);
    const C = parseFloat(oklchMatch[2]);
    const h = parseFloat(oklchMatch[3]);
    if (Number.isFinite(L) && Number.isFinite(C) && Number.isFinite(h)) {
      return oklchToRgb(L, C, h);
    }
  }
  return null;
}

function toHex([r, g, b]: [number, number, number]): string {
  const part = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** color-mix(in srgb, a t%, b) with t = amount of `a`, in hex. */
function mixHex(a: string, b: string, t: number): string {
  const ca = parseColorRgb(a);
  const cb = parseColorRgb(b);
  if (!ca || !cb) return a;
  return toHex([
    ca[0] * t + cb[0] * (1 - t),
    ca[1] * t + cb[1] * (1 - t),
    ca[2] * t + cb[2] * (1 - t),
  ]);
}

/**
 * Contrast, mirroring appearanceContrast.ts + index.css token formulas:
 * base = min(c,100)%, boost = max(c-100,0)%, borderBoost = boost/4,
 * target = black (light) / white (dark).
 */
function contrastOverrides(
  palette: Record<string, string>,
  contrast: number,
  resolved: "light" | "dark",
): Record<string, string> {
  if (contrast === 100) return {};
  const base = Math.min(contrast, 100) / 100;
  const boost = Math.max(contrast - 100, 0) / 100;
  const borderBoost = boost / 4;
  const target = resolved === "dark" ? "#ffffff" : "#000000";
  const bg = palette.background;
  const fg = palette.foreground;
  const sidebarBg = palette.sidebar;
  const sidebarFg = palette["sidebar-foreground"];
  const towardOn = (color: string, surface: string) =>
    mixHex(mixHex(color, surface, base), target, boost);
  const borderOn = (color: string, surface: string, ink: string) =>
    mixHex(mixHex(color, surface, base), ink, borderBoost);
  return {
    foreground: towardOn(fg, bg),
    "muted-foreground": towardOn(palette["muted-foreground"], bg),
    "secondary-label": towardOn(palette["secondary-label"], bg),
    "card-foreground": towardOn(palette["card-foreground"], palette.card),
    "popover-foreground": towardOn(palette["popover-foreground"], palette.popover),
    "accent-foreground": towardOn(palette["accent-foreground"], palette.accent),
    "message-foreground": towardOn(palette["message-foreground"], palette.message),
    "sidebar-foreground": towardOn(sidebarFg, sidebarBg),
    border: borderOn(palette.border, bg, fg),
    input: borderOn(palette.input, bg, fg),
    accent: borderOn(palette.accent, bg, fg),
    "sidebar-border": borderOn(palette["sidebar-border"], sidebarBg, sidebarFg),
    "sidebar-row-hover": borderOn(palette["sidebar-row-hover"], sidebarBg, sidebarFg),
    "sidebar-row-active": borderOn(palette["sidebar-row-active"], sidebarBg, sidebarFg),
    "sidebar-row-selected": borderOn(palette["sidebar-row-selected"], sidebarBg, sidebarFg),
  };
}

/** Glass: popover/card surfaces mixed toward the background by (100-glass)%. */
function glassOverrides(
  palette: Record<string, string>,
  glassOpacity: number,
): Record<string, string> {
  if (glassOpacity >= 100) return {};
  const t = glassOpacity / 100;
  return {
    card: mixHex(palette.card, palette.background, t),
    popover: mixHex(palette.popover, palette.background, t),
  };
}

/** appearanceFontStack(custom, fallback) from appearanceFonts.ts. */
export function fontStack(custom: string, fallback: string): string {
  const list = custom
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean)
    .join(", ");
  return list ? `${list}, ${fallback}` : fallback;
}

export interface ResolvedFonts {
  sans: string;
  prompt: string;
  code: string;
  terminal: string;
  promptSize: number;
  codeSize: number;
  terminalSize: number;
}

/** Font resolution mirroring applyAppearanceFontVariables + resolveTerminalFontPreference. */
export function resolveFonts(s: AppearanceSettings): ResolvedFonts {
  const sans = fontStack(s.fontSans, DEFAULT_SANS_FONT_STACK);
  const code = fontStack(s.fontCode, DEFAULT_CODE_FONT_STACK);
  const prompt = s.separateFonts
    ? fontStack(s.fontPrompt, sans)
    : sans;
  const terminal = s.separateFonts
    ? fontStack(s.fontTerminal, code)
    : code;
  return {
    sans,
    prompt,
    code,
    terminal,
    // Not separate: the prompt box follows the interface size (original
    // applyAppearanceFontVariables uses the scaled text-sm, 0.875rem).
    // NSH has no root scale, so 0.875 * interfaceSize (14 at the default 16).
    promptSize: s.separateFonts ? s.promptSize : Math.round(s.interfaceSize * 0.875),
    codeSize: s.codeSize,
    terminalSize: s.separateFonts ? s.terminalSize : s.codeSize,
  };
}

/**
 * Apply appearance settings at runtime via a theme-layer override.
 * system+all-defaults resets to the packaged nsh.json theme.
 */
export function applyAppearance(settings: AppearanceSettings): void {
  const resolved = resolvedSchemeOf(settings.mode);
  const custom =
    settings.themeId === "custom" && settings.customTheme
      ? settings.customTheme
      : null;
  const themeEntry =
    BUILT_IN_THEME_PALETTES.find((t) => t.id === settings.themeId) ??
    BUILT_IN_THEME_PALETTES[0];
  const palette = custom
    ? resolved === "dark"
      ? { ...DARK_VARS, ...custom.dark }
      : { ...LIGHT_VARS, ...custom.light }
    : resolved === "dark"
      ? themeEntry.dark
      : themeEntry.light;
  const fonts = resolveFonts(settings);
  const isDefault =
    settings.mode === "system" &&
    settings.themeId === "default" &&
    settings.customTheme === null &&
    settings.contrast === 100 &&
    settings.glassOpacity === 80 &&
    settings.diffColorScheme === "red-green" &&
    !settings.fontSans.trim() &&
    settings.interfaceSize === 16;
  if (isDefault) {
    setTheme(null);
    return;
  }
  const vars: Record<string, string> = {
    ...palette,
    ...contrastOverrides(palette, settings.contrast, resolved),
    ...glassOverrides(palette, settings.glassOpacity),
  };
  if (settings.fontSans.trim()) vars["font-sans"] = fonts.sans;
  if (settings.interfaceSize !== 16) {
    vars["font-size"] = `${settings.interfaceSize}px`;
  }
  setTheme({ cssVars: { theme: vars } });
}

export const APPEARANCE_STORAGE_KEY = "t1code-nsh.appearance.v1";

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const ACCENT_TO_THEME: Partial<Record<AccentId, BuiltInThemeId>> = {
  pink: "t3-chat",
  green: "grove",
  blue: "ocean",
  orange: "ember",
  violet: "iris",
};

/** Load persisted appearance settings; invalid fields fall back to defaults. */
export async function loadAppearance(): Promise<AppearanceSettings> {
  try {
    const raw = await Storage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const effortRaw = data.effortDisplay === "word" ? "label" : data.effortDisplay;
    const accent = pick(
      data.accent,
      ["indigo", "teal", "orange", "rose", "pink", "green", "blue", "violet"] as const,
      "indigo",
    );
    const fallbackTheme = ACCENT_TO_THEME[accent] ?? "default";
    const customTheme = parseCustomTheme((data as { customTheme?: unknown }).customTheme);
    const storedTheme = pick(
      data.themeId,
      ["default", "t3-chat", "grove", "ocean", "ember", "iris"] as const,
      fallbackTheme,
    );
    const themeId: ThemeId =
      data.themeId === "custom" && customTheme !== null ? "custom" : storedTheme;
    return {
      ...DEFAULT_APPEARANCE,
      customTheme,
      mode: pick(data.mode, ["system", "light", "dark"] as const, "system"),
      themeId,
      accent,
      contrast: pickNumber(data.contrast, 50, 200, 100),
      glassOpacity: pickNumber(data.glassOpacity, 40, 100, 80),
      panelAnimationMs: pickNumber(data.panelAnimationMs, 0, 400, 0),
      chatWidth: pick(data.chatWidth, ["comfortable", "wide", "full"] as const, "comfortable"),
      htmlPreviewWidth: pick(data.htmlPreviewWidth, ["chat", "wide", "full"] as const, "chat"),
      effortDisplay: pick(effortRaw, ["label", "bars"] as const, "label"),
      diffColorScheme: pick(data.diffColorScheme, ["red-green", "blue-orange"] as const, "red-green"),
      renderMath: pickBool(data.renderMath, false),
      environmentIdentification: pick(
        data.environmentIdentification,
        ["artwork", "nightly-artwork", "dev-artwork", "pill", "none"] as const,
        "artwork",
      ),
      composerContext: pickBool(data.composerContext, false),
      wordWrap: pickBool(data.wordWrap, true),
      fontSmoothing: pickBool(data.fontSmoothing, true),
      separateFonts: pickBool(data.separateFonts, false),
      fontSans: pickString(data.fontSans),
      fontPrompt: pickString(data.fontPrompt),
      fontCode: pickString(data.fontCode),
      fontTerminal: pickString(data.fontTerminal),
      interfaceSize: pickNumber(data.interfaceSize, 12, 20, 16),
      promptSize: pickNumber(data.promptSize, 12, 20, 14),
      codeSize: pickNumber(data.codeSize, 10, 18, 13),
      terminalSize: pickNumber(data.terminalSize, 8, 20, 12),
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export async function saveAppearance(settings: AppearanceSettings): Promise<void> {
  try {
    await Storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // best-effort, like thread persistence
  }
}

export interface ThemePreviewPalette {
  canvas: string;
  sidebar: string;
  surface: string;
  accentSurface: string;
  messageSurface: string;
  previewAccent: string;
  messageAction: string;
}

/** Resolve oklch() or #hex into a flat #rrggbb hex string for native views/SVGs. */
export function resolveColorHex(value: string, fallback = "#808080"): string {
  const rgb = parseColorRgb(value);
  return rgb ? toHex(rgb) : fallback;
}

// Verbatim STANDARD_THEME_PREVIEW_COLORS from packages/shared/src/themePreview.ts
const STANDARD_PREVIEW_COLORS: Record<"light" | "dark", ThemePreviewPalette> = {
  light: {
    canvas: "#fcfcfc",
    sidebar: "#fafafa",
    surface: "#ffffff",
    accentSurface: "#f4f4f5",
    messageSurface: "#e4e4e7",
    previewAccent: "#f4f4f5",
    messageAction: "#4f46e5",
  },
  dark: {
    canvas: "#0a0a0a",
    sidebar: "#0f0f10",
    surface: "#121212",
    accentSurface: "#27272a",
    messageSurface: "#27272a",
    previewAccent: "#1c1c1f",
    messageAction: "#8b9cff",
  },
};

export function themePreviewColors(
  themeId: ThemeId,
  mode: "light" | "dark",
): ThemePreviewPalette {
  if (themeId === "default" || themeId === "custom") return STANDARD_PREVIEW_COLORS[mode];
  const entry =
    BUILT_IN_THEME_PALETTES.find((x) => x.id === themeId) ?? BUILT_IN_THEME_PALETTES[0];
  const v = mode === "dark" ? entry.dark : entry.light;
  const fb = STANDARD_PREVIEW_COLORS[mode];
  return {
    canvas: resolveColorHex(v.background, fb.canvas),
    sidebar: resolveColorHex(v.sidebar, fb.sidebar),
    surface: resolveColorHex(v.card, fb.surface),
    accentSurface: resolveColorHex(v.accent, fb.accentSurface),
    messageSurface: resolveColorHex(v.message, fb.messageSurface),
    previewAccent: resolveColorHex(v.ring, fb.previewAccent),
    messageAction: resolveColorHex(v.primary, fb.messageAction),
  };
}

const orbUriCache = new Map<string, string>();

/** Radial-gradient theme orb SVG data URI matching ThemePreviewCircles.tsx + THEME_PREVIEW_RENDER_SPECS. */
export function themePreviewOrbUri(
  themeId: ThemeId,
  mode: "light" | "dark",
): string {
  const cacheKey = `${themeId}:${mode}`;
  const hit = orbUriCache.get(cacheKey);
  if (hit) return hit;

  const c = themePreviewColors(themeId, mode);
  const baseTarget = mode === "light" ? "#ffffff" : "#09090b";
  const baseHex = mixHex(c.canvas, baseTarget, 0.8);
  const isLight = mode === "light";
  const accCx = isLight ? "72%" : "28%";
  const accCy = isLight ? "22%" : "78%";
  const accMidOp = isLight ? "0.72" : "0.62";
  const actCx = isLight ? "18%" : "82%";
  const actCy = isLight ? "82%" : "18%";
  const ringStroke = isLight ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.16)";
  const g1 = `g1_${themeId}_${mode}`.replace(/[^a-zA-Z0-9_]/g, "_");
  const g2 = `g2_${themeId}_${mode}`.replace(/[^a-zA-Z0-9_]/g, "_");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 112" width="112" height="112">` +
    `<defs>` +
    `<radialGradient id="${g1}" cx="${accCx}" cy="${accCy}" r="58%">` +
    `<stop offset="0%" stop-color="${c.previewAccent}" stop-opacity="1"/>` +
    `<stop offset="48%" stop-color="${c.previewAccent}" stop-opacity="${accMidOp}"/>` +
    `<stop offset="100%" stop-color="${c.previewAccent}" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<radialGradient id="${g2}" cx="${actCx}" cy="${actCy}" r="55%">` +
    `<stop offset="0%" stop-color="${c.messageAction}" stop-opacity="0.45"/>` +
    `<stop offset="100%" stop-color="${c.messageAction}" stop-opacity="0"/>` +
    `</radialGradient>` +
    `</defs>` +
    `<circle cx="56" cy="56" r="54" fill="${baseHex}"/>` +
    `<circle cx="56" cy="56" r="54" fill="url(#${g1})"/>` +
    `<circle cx="56" cy="56" r="54" fill="url(#${g2})"/>` +
    `<circle cx="56" cy="56" r="53.5" fill="none" stroke="${ringStroke}" stroke-width="1"/>` +
    `</svg>`;
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  orbUriCache.set(cacheKey, uri);
  return uri;
}