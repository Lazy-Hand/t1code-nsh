/**
 * Internationalization via NSH's native system (docs: nsh.dev/docs/i18n):
 * catalogs live in locales/app.yml (rust-i18n v2 format, en+zh);
 * t() from "nsh/i18n" is reactive and falls back zh -> en.
 *
 * This module only adds what NSH leaves to the app: the original
 * t1-code locale list and native names (gt.config.json +
 * client-runtime locales.ts), the "system" setting, Default "en"
 * (contracts settings.ts), and persistence via Storage with
 * setLocale applied at startup (docs: the choice is in-memory
 * per surface; apps persist it themselves).
 */
import { locale, signal, Storage } from "nsh";
import { setLocale, t } from "nsh/i18n";

export { t };
export type { TranslationKey } from "nsh/i18n";

export const DEFAULT_LOCALE = "en";
export const SYSTEM_LANGUAGE = "system";
// Only locales with translations in locales/app.yml are offered; the
// original ships 11, NSH currently translates en + zh (others would
// silently fall back to English).
export const SUPPORTED_LOCALES: readonly string[] = ["en", "zh"];

const NATIVE_LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  ja: "日本語",
  ko: "한국어",
  pl: "Polski",
  "pt-BR": "Português (Brasil)",
  ru: "Русский",
  sv: "Svenska",
  zh: "中文（简体）",
};

export function nativeLanguageName(locale: string): string {
  return NATIVE_LANGUAGE_NAMES[locale] ?? locale;
}

/**
 * The selected language setting ("system", a supported locale, or the
 * default "en"). Mirrors the persisted choice for controlled UI
 * (the picker value); the display language itself lives in NSH
 * (setLocale) and is what t() follows.
 */
export const languageSetting = signal<string>(DEFAULT_LOCALE);

export const LANGUAGE_STORAGE_KEY = "t1code-nsh.language.v1";

export async function loadLanguageSetting(): Promise<string> {
  try {
    const raw = await Storage.getItem(LANGUAGE_STORAGE_KEY);
    if (raw && (raw === SYSTEM_LANGUAGE || SUPPORTED_LOCALES.includes(raw))) {
      return raw;
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_LOCALE;
}

/** Apply a setting to NSH: "system" follows the device language. */
export function applyLanguageSetting(setting: string): void {
  setLocale(setting === SYSTEM_LANGUAGE ? null : setting);
}

export function setLanguageSetting(value: string): void {
  languageSetting.set(value);
  applyLanguageSetting(value);
  void Storage.setItem(LANGUAGE_STORAGE_KEY, value).catch(() => {});
}

/**
 * Duration format ported from the original formatDuration
 * (packages/shared/src/orchestrationTimingCopy.ts): ms under 1s,
 * one-decimal seconds under 10s, then s / m+s / h+m+s. Unit words
 * follow the display locale (zh uses 毫秒/秒/分/小时).
 */
export function formatDuration(durationMs: number): string {
  const zh = locale().toLowerCase().startsWith("zh");
  const ms = (n: number) => (zh ? `${n}毫秒` : `${n}ms`);
  const s1 = (n: number) => (zh ? `${n} 秒` : `${n}s`);
  const s = (n: number) => (zh ? `${n}秒` : `${n}s`);
  const m = (n: number) => (zh ? `${n}分` : `${n}m`);
  const h = (n: number) => (zh ? `${n}小时` : `${n}h`);
  if (!Number.isFinite(durationMs) || durationMs < 0) return ms(0);
  if (durationMs < 1000) return ms(Math.max(1, Math.round(durationMs)));
  if (durationMs < 10000) return s1(Math.round(durationMs / 100) / 10);
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 60) return s(totalSeconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours === 0) return `${m(minutes)} ${s(seconds)}`;
  if (minutes > 0) return `${h(hours)} ${m(minutes)} ${s(seconds)}`;
  return seconds > 0 ? `${h(hours)} ${s(seconds)}` : h(hours);
}

/** Sidebar working-duration label ported from the original's
 * workingDurationShownMs + formatWorkingDurationLabel (models.ts):
 * whole seconds under a minute, whole minutes under an hour, else Hh Mm. */
/** Day-aware chat timestamp ported from the original's
 * formatDayAwareTimestamp (timestampFormat.ts): today shows time only,
 * yesterday is named, older shows numeric date + time (with year when
 * the message is from another year). */
export function formatDayAwareTimestamp(
  ms: number,
  timestampFormat: "locale" | "12-hour" | "24-hour" = "locale",
  nowMs: number = Date.now(),
): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString(locale(), {
    hour: "numeric",
    minute: "2-digit",
    ...(timestampFormat === "locale" ? {} : { hour12: timestampFormat === "12-hour" }),
  });
  const dayIndex = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const dayDiff = dayIndex(new Date(nowMs)) - dayIndex(date);
  if (dayDiff <= 0) return time;
  if (dayDiff === 1) return t("yesterday at %{time}", { time });
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  const datePart = date.toLocaleDateString(
    locale(),
    sameYear ? { month: "numeric", day: "numeric" } : { month: "numeric", day: "numeric", year: "numeric" },
  );
  return `${datePart} ${time}`;
}

/** Original formatRelativeTimeLabel (timestampFormat.ts): just now /
 * {n}m ago / {n}h ago / {n}d ago against a live clock. */
export function formatRelativeElapsedLabel(ms: number, nowMs: number = Date.now()): string {
  const seconds = Math.floor((nowMs - ms) / 1000);
  if (!Number.isFinite(seconds) || seconds < 60) return t("just now");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("%{count}m ago", { count: String(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("%{count}h ago", { count: String(hours) });
  return t("%{count}d ago", { count: String(Math.floor(hours / 24)) });
}

/** Original formatDateTimeTimestamp: medium date + short time. */
export function formatDateTimeTimestamp(
  ms: number,
  timestampFormat: "locale" | "12-hour" | "24-hour" = "locale",
): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timestampFormat === "locale" ? {} : { hour12: timestampFormat === "12-hour" }),
  });
}

/** Original formatTimeOfDay: wall-clock H:MM rendered in the chosen clock. */
export function formatTimeOfDay(
  timeOfDay: string,
  timestampFormat: "locale" | "12-hour" | "24-hour" = "locale",
): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeOfDay);
  if (!match) return timeOfDay;
  return new Date(2000, 0, 1, Number(match[1]), Number(match[2])).toLocaleTimeString(locale(), {
    hour: "numeric",
    minute: "2-digit",
    ...(timestampFormat === "locale" ? {} : { hour12: timestampFormat === "12-hour" }),
  });
}

export function formatWorkingDuration(elapsedMs: number): string {
  const zh = locale().toLowerCase().startsWith("zh");
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  if (seconds < 60) return zh ? `${seconds} 秒` : `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return zh ? `${minutes} 分钟` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return zh ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours}h ${minutes % 60}m`;
}
