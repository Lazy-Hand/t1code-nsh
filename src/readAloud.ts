/**
 * Read-aloud and dictation helpers for the Voice settings page, following
 * the original packages/contracts/src/readAloud.ts constants (speeds 0.75,
 * 1, 1.25, 1.5; skipCodeBlocks default true) and the NSH reality: NSH's
 * Speech module is recognition-only, so read-aloud runs macOS `say` with
 * its system voices (the original's "system" provider).
 */

/** Speeds the original offers (READ_ALOUD_SPEEDS). */
export const READ_ALOUD_SPEEDS = [0.75, 1, 1.25, 1.5] as const;

/** `say`'s default speaking rate in words per minute. */
export const READ_ALOUD_BASE_WPM = 175;

/** Pure: the nearest offered speed to `value` (contracts clamp 0.7..1.5). */
export function clampReadAloudSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(1.5, Math.max(0.7, value));
  let best: number = READ_ALOUD_SPEEDS[0];
  for (const speed of READ_ALOUD_SPEEDS) {
    if (Math.abs(speed - clamped) < Math.abs(best - clamped)) best = speed;
  }
  return best;
}

/** Pure: the rate `say` gets for a speed multiplier. */
export function readAloudWpm(speed: number): number {
  return Math.round(READ_ALOUD_BASE_WPM * clampReadAloudSpeed(speed));
}

/** Pure: `say` argv for the text (no -v = the system default voice). */
export function speakArgs(text: string, voice: string, speed: number): string[] {
  const args: string[] = [];
  const trimmed = voice.trim();
  if (trimmed) args.push("-v", trimmed);
  args.push("-r", String(readAloudWpm(speed)));
  args.push(text);
  return args;
}

/** Pure: drop fenced code blocks (original skipCodeBlocks hides code nodes). */
export function stripCodeBlocks(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ");
}

/** Pure: markdown to the words `say` reads (headings, emphasis, links). */
export function plainSpeechText(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\|/g, " ");
}

/** Pure: the text read aloud for a message (message cap 8000 chars). */
export function speechTextFor(markdown: string, skipCodeBlocks: boolean): string {
  const source = skipCodeBlocks ? stripCodeBlocks(markdown) : markdown;
  return plainSpeechText(source)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 8000);
}

export interface SayVoice {
  name: string;
  language: string;
}

/** Pure: parse `say -v ?` rows ("Alex   en_US   # comment"). */
export function parseSayVoices(stdout: string): SayVoice[] {
  const out: SayVoice[] = [];
  for (const line of stdout.split("\n")) {
    const match = /^(.{1,60}?)\s{2,}([a-z]{2,3}[_-][A-Za-z0-9]{2,})\s*(?:#.*)?$/.exec(
      line.replace(/\r$/, ""),
    );
    if (!match) continue;
    const name = (match[1] ?? "").trim();
    const language = (match[2] ?? "").trim();
    if (!name || !language) continue;
    out.push({ name, language });
  }
  return out;
}

export interface SpeechLanguage {
  /** BCP 47 tag; "" is the system default. */
  code: string;
  /** Native name, shown untranslated as a proper noun. */
  label: string;
}

/** Dictation languages offered (BCP 47 tags for Speech.start's `lang`). */
export const SPEECH_LANGUAGES: readonly SpeechLanguage[] = [
  { code: "", label: "System default" },
  { code: "en-US", label: "English (United States)" },
  { code: "en-GB", label: "English (United Kingdom)" },
  { code: "zh-CN", label: "中文（简体）" },
  { code: "zh-TW", label: "中文（繁體）" },
  { code: "ja-JP", label: "日本語" },
  { code: "ko-KR", label: "한국어" },
  { code: "de-DE", label: "Deutsch" },
  { code: "fr-FR", label: "Français" },
  { code: "es-ES", label: "Español" },
  { code: "it-IT", label: "Italiano" },
  { code: "pt-BR", label: "Português (Brasil)" },
  { code: "ru-RU", label: "Русский" },
  { code: "nl-NL", label: "Nederlands" },
  { code: "pl-PL", label: "Polski" },
  { code: "tr-TR", label: "Türkçe" },
  { code: "hi-IN", label: "हिन्दी" },
  { code: "ar-SA", label: "العربية" },
];
