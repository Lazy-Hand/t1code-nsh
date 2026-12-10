import { colorScheme, setTheme, Storage } from "nsh";

// Appearance settings — every field mirrors the original's
// packages/contracts/src/settings.ts (ranges/defaults verbatim) and
// apps/web/src/appearanceFonts.ts (font stack resolution).
// LIGHT_VARS / DARK_VARS mirror the theme in nsh.json; keep them in sync.

export type AppearanceMode = "system" | "light" | "dark";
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
  warning: "#f59e0b",
  "warning-foreground": "#b45309",
};

const DARK_VARS: Record<string, string> = {
  background: "#000000",
  foreground: "#f5f5f5",
  card: "#0d0d0d",
  "card-foreground": "#f5f5f5",
  popover: "#0d0d0d",
  "popover-foreground": "#f5f5f5",
  primary: "oklch(0.571 0.21 264)",
  "primary-foreground": "#ffffff",
  muted: "#111111",
  "muted-foreground": "#a3a3a3",
  accent: "#171717",
  "accent-foreground": "#f5f5f5",
  border: "#232323",
  input: "#2e2e2e",
  ring: "oklch(0.571 0.21 264)",
  sidebar: "#0d0d0d",
  "sidebar-foreground": "#f5f5f5",
  "sidebar-accent": "#1c1c1c",
  "sidebar-accent-foreground": "#f5f5f5",
  "sidebar-border": "#232323",
  "sidebar-row-hover": "#202020",
  "sidebar-row-active": "#272727",
  "sidebar-row-selected": "#1d1d1d",
  "secondary-label": "#8f8f8f",
  success: "#10b981",
  "success-foreground": "#34d399",
  message: "#1e1e1e",
  "message-foreground": "#f5f5f5",
  warning: "#f59e0b",
  "warning-foreground": "#fbbf24",
};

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

function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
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
  const ca = parseHex(a);
  const cb = parseHex(b);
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
  const toward = (color: string) =>
    mixHex(mixHex(color, bg, base), target, boost);
  const borderSide = (color: string) =>
    mixHex(mixHex(color, bg, base), fg, borderBoost);
  return {
    foreground: toward(fg),
    "muted-foreground": toward(palette["muted-foreground"]),
    "card-foreground": toward(palette["card-foreground"]),
    border: borderSide(palette.border),
    input: borderSide(palette.input),
    accent: borderSide(palette.accent),
    sidebar: borderSide(palette.sidebar),
    "sidebar-border": borderSide(palette["sidebar-border"]),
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
    promptSize: s.separateFonts ? s.promptSize : 14,
    codeSize: s.codeSize,
    terminalSize: s.separateFonts ? s.terminalSize : s.codeSize,
  };
}

/**
 * Apply appearance settings at runtime via a theme-layer override.
 * system+all-defaults resets to the packaged nsh.json theme.
 */
export function applyAppearance(settings: AppearanceSettings): void {
  const accent = ACCENTS.find((a) => a.id === settings.accent) ?? ACCENTS[0];
  const resolved: "light" | "dark" =
    settings.mode === "system" ? colorScheme() : settings.mode;
  const palette = resolved === "dark" ? DARK_VARS : LIGHT_VARS;
  const fonts = resolveFonts(settings);
  const vars: Record<string, string> = {
    ...(settings.mode === "light"
      ? LIGHT_VARS
      : settings.mode === "dark"
        ? DARK_VARS
        : {}),
    primary: resolved === "dark" ? accent.dark : accent.light,
    ring: resolved === "dark" ? accent.dark : accent.light,
    ...contrastOverrides(palette, settings.contrast, resolved),
    ...glassOverrides(palette, settings.glassOpacity),
  };
  if (settings.fontSans.trim()) vars["font-sans"] = fonts.sans;
  if (settings.interfaceSize !== 16) {
    vars["font-size"] = `${settings.interfaceSize}px`;
  }
  const isDefault =
    settings.mode === "system" &&
    settings.accent === "indigo" &&
    settings.contrast === 100 &&
    settings.glassOpacity === 80 &&
    settings.diffColorScheme === "red-green" &&
    !settings.fontSans.trim() &&
    settings.interfaceSize === 16;
  if (isDefault) {
    setTheme(null);
    return;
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

/** Load persisted appearance settings; invalid fields fall back to defaults. */
export async function loadAppearance(): Promise<AppearanceSettings> {
  try {
    const raw = await Storage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const effortRaw = data.effortDisplay === "word" ? "label" : data.effortDisplay;
    return {
      ...DEFAULT_APPEARANCE,
      mode: pick(data.mode, ["system", "light", "dark"] as const, "system"),
      accent: pick(data.accent, ["indigo", "teal", "orange", "rose"] as const, "indigo"),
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