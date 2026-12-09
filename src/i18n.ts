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
import { signal, Storage } from "nsh";
import { setLocale, t } from "nsh/i18n";

export { t };
export type { TranslationKey } from "nsh/i18n";

export const DEFAULT_LOCALE = "en";
export const SYSTEM_LANGUAGE = "system";
export const SUPPORTED_LOCALES: readonly string[] = [
  "en", "de", "es", "fr", "ja", "ko", "pl", "pt-BR", "ru", "sv", "zh",
];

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
