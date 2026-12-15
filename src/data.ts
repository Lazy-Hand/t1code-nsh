import { t } from "./i18n";
export type Role = "user" | "assistant" | "tool" | "approval" | "reasoning";

/**
 * Attachment shown on a user message (original TimelineUserMessageRow:
 * image media above the bubble, file rows inside it). `dataUrl` is
 * kept in memory for image thumbnails; persistence strips it (see
 * persistence.ts currentPersisted) so Storage stays small.
 */
export interface MessageAttachment {
  name: string;
  mime: string;
  size: number;
  dataUrl?: string;
}

export interface Message {
  id: string;
  role: Role;
  /** assistant: body text. tool: input detail. reasoning: full thought text. */
  text: string;
  /** user messages: attachments sent with the turn, shown on the bubble. */
  attachments?: MessageAttachment[];
  label?: string;
  time?: string;
  /** Epoch ms the message was sent (original createdAt); drives the row timestamp. */
  createdAt?: number;
  /** Epoch ms the assistant message last updated (original updatedAt; meta-row timestamp). */
  updatedAt?: number;
  /** reasoning/tool rows: expanded detail shown. */
  expanded?: boolean;
  /** reasoning rows: turn still running (label Thinking vs Thought). */
  active?: boolean;
  /** tool rows: raw tool name (bash/read/edit/...) for the activity icon. */
  toolName?: string;
  /** tool rows: lifecycle status (pending/running/completed/error). */
  toolStatus?: string;
  /** tool rows: tool output text shown in the expanded detail. */
  output?: string;
  /** tool rows: edit/write patch for the two-text DiffView. */
  toolPatch?: { path?: string; oldText?: string; newText?: string; text?: string };
  /** First message of a turn: when the turn started (drives the duration header). */
  turnStartedAt?: number;
  /** Header-carrying message of a finished turn: elapsed ms. */
  durationMs?: number;
  /** Header-carrying message of a stopped turn. */
  stopped?: boolean;
  // approval messages only:
  permissionId?: string;
  permissionType?: string;
  patterns?: string[];
  approvalSessionId?: string;
  approvalState?: "pending" | "once" | "session" | "reject" | "expired" | "cancel";
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  /** Display-only statuses for the demo shell; real ones will come from the agent process. */
  status: "idle" | "running" | "waiting";
  /** Epoch ms when the current run started (original latestRun.startedAt); drives the sidebar Working duration. */
  runStartedAt?: number;
  /** Epoch ms the thread was created (original createdAt). */
  createdAt?: number;
  /** Unsent draft (original DraftThreadState with promotedTo == null): not a
   * thread record yet — hidden from the sidebar while the composer is empty,
   * not persisted, and promoted (draft cleared) by the first send. */
  draft?: boolean;
  /** Epoch ms the thread was archived (original archivedAt). */
  archivedAt?: number;
  /** Archived threads leave the sidebar lists and live on the Archived settings page. */
  archived?: boolean;
  /** Side chat forked from this thread (original forkSideChat source). */
  sideChatOf?: string;
  /** True until the first side prompt is sent; closing the side-chat
   * tab discards the still-empty fork (original onlyIfUnused delete). */
  sideChatPending?: boolean;
  /** Pinned threads sort to the top of the sidebar list. */
  pinned?: boolean;
  /** Settled threads collect in the sidebar Settled shelf (original thread-settled state). */
  settled?: boolean;
  /** Per-thread auto-settle opt-out (original autoSettleDisabledAt): true = Never. */
  autoSettleDisabled?: boolean;
  /** Unread completion marker: cleared when the thread is selected. */
  unread?: boolean;
  /** Last turn's failure message (original thread.runtime.lastError), cleared
   * by the next successful turn; the sidebar hover card reports it. */
  lastError?: string;
  /** Thread environment (original ThreadEnvMode): local checkout or a linked worktree. */
  envMode?: "local" | "worktree";
  /** Linked worktree path for worktree threads (display style, ~/...), set once created. */
  workspacePath?: string;
  /** Logical thread group (original ThreadGroup: embedded id+name snapshot). */
  group?: { id: string; name: string };
  /** Owning scheduled task when this thread was created/bound by a scheduled run. */
  scheduledTaskId?: string;
  /** Owning bot slug when this thread lives in a bot workspace (home/session/consolidation). */
  botSlug?: string;
  /** Snoozed until this epoch ms (original snoozedUntil); indefinite uses the 9999 sentinel. */
  snoozedUntil?: number;
  /** Set when a snooze elapses (original woke status) until the thread is visited. */
  wokeAt?: number;
  updatedAt: string;
  branch: string;
  model: string;
  /** e.g. "Worked for 2m 14s" — the collapsible activity header in the original. */
  activityLabel?: string;
  /** Last provider-reported token usage (original ContextWindowSnapshot inputs);
   * persisted so the details-card context row survives restarts. */
  lastUsage?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  changedFiles?: { count: number; additions: number; deletions: number; dir: string };
  prs?: string[];
  messages: Message[];
}

/** Pseudo-project for no-project drafts (original scratch project opened by
 * projects.openScratch; NSH synthesizes it under the app data dir). */
export const SCRATCH_PROJECT_ID = "__scratch__";

/** Pending permission approval on this thread (approval message not yet resolved). */
/** Whether a failure was a provider usage/rate limit (original
 * lastErrorClass "usage_limit": the hover card says "Usage limit reached"). */
export function isUsageLimitError(message: string | undefined): boolean {
  return /usage limit|rate limit|quota|too many requests|429/i.test(message ?? "");
}

export function threadPendingApproval(thread: Thread): boolean {
  return thread.messages.some(
    (m) => m.role === "approval" && (!m.approvalState || m.approvalState === "pending"),
  );
}

export interface Project {
  id: string;
  name: string;
  path: string;
  initials: string;
  badgeColor: string;
  /** SSH environment id for remote projects; undefined = local machine. */
  envId?: string;
  /** Project organization (original ProjectSettingsPanel Pin row). */
  pinned?: boolean;
  /** Hidden from project pickers (original Archive row). */
  archived?: boolean;
  /** User-chosen icon override (original ProjectIconPickerDialog). */
  icon?: ProjectIconOverride | null;
}

export type ProjectIconColor =
  | "gray" | "red" | "orange" | "amber" | "yellow" | "lime" | "green"
  | "emerald" | "teal" | "cyan" | "sky" | "blue" | "indigo" | "violet"
  | "purple" | "fuchsia" | "pink" | "rose";

export interface ProjectIconOverride {
  kind: "lucide" | "monogram";
  /** Lucide icon name when kind is "lucide". */
  name?: string;
  /** One or two letters/numbers when kind is "monogram". */
  text?: string;
  color: ProjectIconColor;
}

/** Original PROJECT_ICON_COLORS values (apps/web/src/projectIconColors.ts);
 * hex is the Tailwind swatch (bg-*-500) the original renders. */
export const PROJECT_ICON_COLORS: { value: ProjectIconColor; hex: string }[] = [
  { value: "gray", hex: "#6b7280" },
  { value: "red", hex: "#ef4444" },
  { value: "orange", hex: "#f97316" },
  { value: "amber", hex: "#f59e0b" },
  { value: "yellow", hex: "#eab308" },
  { value: "lime", hex: "#84cc16" },
  { value: "green", hex: "#22c55e" },
  { value: "emerald", hex: "#10b981" },
  { value: "teal", hex: "#14b8a6" },
  { value: "cyan", hex: "#06b6d4" },
  { value: "sky", hex: "#0ea5e9" },
  { value: "blue", hex: "#3b82f6" },
  { value: "indigo", hex: "#6366f1" },
  { value: "violet", hex: "#8b5cf6" },
  { value: "purple", hex: "#a855f7" },
  { value: "fuchsia", hex: "#d946ef" },
  { value: "pink", hex: "#ec4899" },
  { value: "rose", hex: "#f43f5e" },
];

export function projectIconColorHex(color: ProjectIconColor): string {
  return PROJECT_ICON_COLORS.find((c) => c.value === color)?.hex ?? "#6b7280";
}

/**
 * Thread title seed from the first send (port of the original
 * deriveThreadTitleSeed in packages/client-runtime/src/operations/
 * threadTitle.ts + ChatView deriveComposerSendTitle): the whole prompt
 * normalized onto one line, truncated at 50 chars with "...", with
 * attached-image / file / fallback-label seeds when there is no text.
 * Deviations: NSH's composer is plain text, so composer context
 * references and model mentions arrive already flattened (markdown
 * links unwrap to their label; no reference/image-token handling);
 * fallbacks are English literals (the original localizes via gt).
 */
export interface ThreadTitleSeedAttachment {
  name: string;
  mime?: string;
}

// --- Grapheme-safe truncation (port of packages/shared/src/String.ts) ---
// Thai/Lao AM vowels (U+0E33, U+0EB3) are Lo letters with SpacingMark grapheme-break class.
const TITLE_EXTENDER = /[\p{M}\p{Grapheme_Extend}\p{Emoji_Modifier}\u0e33\u0eb3]/u;
const TITLE_EMOJI_EXTENDER = /[\p{Grapheme_Extend}\p{Emoji_Modifier}]/u;
const TITLE_PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const TITLE_PREPEND =
  /[\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u0D4E\u{110BD}\u{110CD}\u{111C2}\u{111C3}\u{113D1}\u{1193F}\u{11941}\u{11A84}-\u{11A89}\u{11D46}\u{11F02}]/u;
const TITLE_CONTROL =
  /^(?:[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]|(?=\p{Cn})\p{Default_Ignorable_Code_Point})$/u;
const TITLE_ZWJ = "\u200d";
// UAX #29 GB9c: Linker and Consonant come from Unicode 17.0 DerivedCoreProperties.txt.
const TITLE_CONJUNCT_LINKER =
  /[\u094D\u09CD\u0ACD\u0B4D\u0C4D\u0D4D\u1039\u17D2\u1A60\u1B44\u1BAB\uA9C0\uAAF6\u{10A3F}\u{11133}\u{113D0}\u{1193E}\u{11A47}\u{11A99}\u{11F42}]/u;
const TITLE_CONJUNCT_CONSONANT =
  /[\u0915-\u0939\u0958-\u095F\u0978-\u097F\u0995-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09DC-\u09DD\u09DF\u09F0-\u09F1\u0A95-\u0AA8\u0AAA-\u0AB0\u0AB2-\u0AB3\u0AB5-\u0AB9\u0AF9\u0B15-\u0B28\u0B2A-\u0B30\u0B32-\u0B33\u0B35-\u0B39\u0B5C-\u0B5D\u0B5F\u0B71\u0C15-\u0C28\u0C2A-\u0C39\u0C58-\u0C5A\u0D15-\u0D3A\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065-\u1066\u106E-\u1070\u1075-\u1081\u108E\u1780-\u17B3\u1A20-\u1A54\u1B0B-\u1B0C\u1B13-\u1B33\u1B45-\u1B4C\u1B83-\u1BA0\u1BAE-\u1BAF\u1BBB-\u1BBD\uA989-\uA98B\uA98F-\uA9B2\uA9E0-\uA9E4\uA9E7-\uA9EF\uA9FA-\uA9FE\uAA60-\uAA6F\uAA71-\uAA73\uAA7A\uAA7E-\uAA7F\uAAE0-\uAAEA\uABC0-\uABDA\u{10A00}\u{10A10}-\u{10A13}\u{10A15}-\u{10A17}\u{10A19}-\u{10A35}\u{11103}-\u{11126}\u{11144}\u{11147}\u{11380}-\u{11389}\u{1138B}\u{11390}-\u{113B5}\u{11900}-\u{11906}\u{11909}\u{1190C}-\u{11913}\u{11915}-\u{11916}\u{11918}-\u{1192F}\u{11A00}\u{11A0B}-\u{11A32}\u{11A50}\u{11A5C}-\u{11A83}\u{11F04}-\u{11F10}\u{11F12}-\u{11F33}]/u;
// Indic_Conjunct_Break=Extend: grapheme extenders and ZWJ, but not ZWNJ, which explicitly breaks the conjunct.
const TITLE_CONJUNCT_EXTEND = /(?!\u200c)[\p{Grapheme_Extend}\p{Emoji_Modifier}\u200d]/u;
// UAX #29 GB6-GB8: conjoining jamo ranges come from Unicode 17.0 HangulSyllableType.txt.
const TITLE_HANGUL_L = /[\u1100-\u115F\uA960-\uA97C]/u;
const TITLE_HANGUL_V = /[\u1160-\u11A7\uD7B0-\uD7C6]/u;
const TITLE_HANGUL_T = /[\u11A8-\u11FF\uD7CB-\uD7FB]/u;
const TITLE_HANGUL_JOIN = /^(?:L (?:L|V|LV|LVT)|(?:LV|V) [VT]|(?:LVT|T) T)$/;

function hangulSyllableType(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  // Every 28th precomposed syllable from U+AC00 has no final consonant.
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? "LV" : "LVT";
  if (TITLE_HANGUL_L.test(character)) return "L";
  if (TITLE_HANGUL_V.test(character)) return "V";
  return TITLE_HANGUL_T.test(character) ? "T" : "";
}

/** Trims a cut prefix, also dropping trailing Prepend characters that would join the next char (UAX #29 GB9b). */
export function trimTitleCutPrefix(prefix: string, next: string): string {
  const trimmed = prefix.trimEnd();
  const after = trimmed.length < prefix.length ? prefix.slice(trimmed.length) : next;
  const cp = after.codePointAt(0);
  const c = cp === undefined ? "" : String.fromCodePoint(cp);
  if (
    !c ||
    (TITLE_CONTROL.test(c) && !TITLE_PREPEND.test(c) && !TITLE_EXTENDER.test(c) && c !== TITLE_ZWJ)
  ) {
    return trimmed;
  }
  let end = trimmed.length;
  while (end > 0) {
    const ch = Array.from(trimmed.slice(Math.max(0, end - 2), end)).at(-1) ?? "";
    if (!TITLE_PREPEND.test(ch)) break;
    end -= ch.length;
  }
  return end === trimmed.length
    ? trimmed
    : trimTitleCutPrefix(trimmed.slice(0, end), trimmed.slice(end));
}

/** Moves a cut before characters[end] back so it does not split a grapheme cluster (UAX #29). */
export function graphemeCutIndex(characters: readonly string[], end: number): number {
  // GB9: a joiner always belongs to the character before it.
  while (end > 0 && (TITLE_EXTENDER.test(characters[end] ?? "") || characters[end] === TITLE_ZWJ)) {
    end -= 1;
  }
  while (
    end > 0 &&
    TITLE_HANGUL_JOIN.test(
      hangulSyllableType(characters[end - 1] ?? "") + " " + hangulSyllableType(characters[end] ?? ""),
    )
  ) {
    end -= 1;
  }
  while (end > 0 && TITLE_CONJUNCT_CONSONANT.test(characters[end] ?? "")) {
    let start = end - 1;
    let linked = false;
    while (start > 0) {
      const character = characters[start] ?? "";
      const isLinker = TITLE_CONJUNCT_LINKER.test(character);
      if (!isLinker && !TITLE_CONJUNCT_EXTEND.test(character)) break;
      linked ||= isLinker;
      start -= 1;
    }
    if (!linked || !TITLE_CONJUNCT_CONSONANT.test(characters[start] ?? "")) break;
    end = start;
  }
  while (end > 0) {
    const joiner = end - 1;
    if (characters[joiner] !== TITLE_ZWJ || !TITLE_PICTOGRAPHIC.test(characters[end] ?? "")) break;

    let start = joiner - 1;
    while (TITLE_EMOJI_EXTENDER.test(characters[start] ?? "")) {
      start -= 1;
    }
    if (!TITLE_PICTOGRAPHIC.test(characters[start] ?? "")) break;
    end = start;
  }

  // Regional indicators pair up from the start of their run, so an odd count
  // before the cut means it would split a flag.
  if (/\p{RI}/u.test(characters[end] ?? "")) {
    let pairedIndicators = 0;
    while (/\p{RI}/u.test(characters[end - 1 - pairedIndicators] ?? "")) {
      pairedIndicators += 1;
    }
    end -= pairedIndicators % 2;
  }
  return end;
}

/** Port of shared/String truncate (default 50): grapheme-safe cut + "...". */
export function truncateTitle(text: string, maxLength = 50): string {
  const trimmed = text.trim();
  let end = Math.trunc(maxLength);
  const characters: string[] = [];
  for (const character of trimmed) {
    characters.push(character);
    if (maxLength >= 0 && characters.length === end + 1) break;
  }
  if (characters.length <= maxLength) {
    return trimmed;
  }
  end = graphemeCutIndex(characters, end);
  return trimTitleCutPrefix(characters.slice(0, end).join(""), characters[end] ?? "") + "...";
}

// --- Assistant citations (port of shared/assistantCitationsToPlainText) ---
const CITATION_HREF_PREFIX = "t3-citation://v1/";
// 9 * (8000 text + 8000 comment + 3*4096 ids + 2*32 context) + 1000 (contracts).
const CITATION_MAX_HREF_LENGTH = 256_168;
// The original bounds the href by the contract max in the regex itself;
// QuickJS caps quantifiers at 65535, so the match is unbounded here and
// parseAssistantCitationHref enforces the length cap.
const CITATION_LINK = new RegExp(
  "\\[Assistant quote\\]\\((" +
    CITATION_HREF_PREFIX.replace(/\//g, "\\/") +
    "[^\\s)]+)\\)",
  "g",
);

function parseAssistantCitationHref(
  href: string,
): { text: string; comment?: string } | null {
  if (!href.startsWith(CITATION_HREF_PREFIX) || href.length > CITATION_MAX_HREF_LENGTH) {
    return null;
  }
  try {
    const url = new URL(href);
    const parts = href.slice(CITATION_HREF_PREFIX.length).split("?", 1)[0]!.split("/");
    if (
      url.protocol !== "t3-citation:" ||
      url.hostname !== "v1" ||
      parts.length !== 3 ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    ) {
      return null;
    }
    const requiredKeys = ["text", "start", "end", "prefix", "suffix"];
    const comment = url.searchParams.get("comment");
    if (
      url.searchParams.size !== requiredKeys.length + (comment === null ? 0 : 1) ||
      requiredKeys.some((key) => url.searchParams.getAll(key).length !== 1)
    ) {
      return null;
    }
    const start = url.searchParams.get("start") ?? "";
    const end = url.searchParams.get("end") ?? "";
    if (!/^\d{1,16}$/.test(start) || !/^\d{1,16}$/.test(end)) return null;
    const text = url.searchParams.get("text");
    if (text === null) return null;
    return comment === null ? { text } : { text, comment };
  } catch {
    return null;
  }
}

/** Citation links become their quoted text (plus a Comment line when present). */
export function assistantCitationsToPlainText(prompt: string): string {
  return prompt.replace(CITATION_LINK, (source: string, href: string) => {
    const citation = parseAssistantCitationHref(href);
    if (!citation) return source;
    return citation.comment === undefined
      ? citation.text
      : citation.text + "\nComment: " + citation.comment;
  });
}

// --- Composer context references (port of shared/composerContextReferences) ---
const CONTEXT_HREF_PREFIX = "t3-context://v1/";
const CONTEXT_KIND_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
const CONTEXT_ID_PATTERN = /^[a-z0-9_-]{1,128}$/i;
const CONTEXT_LABEL_MAX_CHARS = 200;
const CONTEXT_LINK = new RegExp(
  "(!?)\\[([^\\[\\]\\n]{0,512})\\]\\((t3-context://v1/[^\\s)]{1,200})\\)",
  "g",
);

export interface ComposerContextOccurrence {
  kind: string;
  contextId: string;
  label: string;
  image: boolean;
  source: string;
  start: number;
  end: number;
}

function parseComposerContextHref(
  href: string,
): { kind: string; contextId: string } | null {
  if (!href.startsWith(CONTEXT_HREF_PREFIX)) return null;
  const rest = href.slice(CONTEXT_HREF_PREFIX.length);
  const parts = rest.split("/");
  if (parts.length !== 2) return null;
  const [kind, contextId] = parts as [string, string];
  if (!CONTEXT_KIND_PATTERN.test(kind) || !CONTEXT_ID_PATTERN.test(contextId)) return null;
  return { kind, contextId };
}

export function sanitizeComposerContextLabel(label: string, kind: string): string {
  const normalized = label
    .replace(/[\[\]\\\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.length <= CONTEXT_LABEL_MAX_CHARS) return normalized || kind;
  const characters = Array.from(normalized);
  let end = 0;
  for (let units = 0; units + characters[end]!.length <= CONTEXT_LABEL_MAX_CHARS; end++) {
    units += characters[end]!.length;
  }
  end = graphemeCutIndex(characters, end);
  const cleaned = trimTitleCutPrefix(characters.slice(0, end).join(""), characters[end] ?? "");
  return cleaned.length > 0 ? cleaned : kind;
}

/** Closed-fence ranges by line scan (the original parses markdown with remark;
 * only closed fences suppress references, an unclosed fence does not). */
function closedFenceRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  let fenceChar = "";
  let fenceLen = 0;
  let fenceStart = -1;
  let offset = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.replace(/^\s{0,3}/, "");
    const fence = new RegExp("^(\\x60{3,}|~{3,})").exec(trimmed);
    if (!fenceChar) {
      if (fence) {
        fenceChar = fence[1]![0]!;
        fenceLen = fence[1]!.length;
        fenceStart = offset;
      }
    } else if (fence && fence[1]![0] === fenceChar && fence[1]!.length >= fenceLen) {
      ranges.push({ start: fenceStart, end: offset + line.length });
      fenceChar = "";
      fenceStart = -1;
    }
    offset += line.length + 1;
  }
  return ranges;
}

export function collectComposerContextReferences(
  text: string,
): ComposerContextOccurrence[] {
  const occurrences: ComposerContextOccurrence[] = [];
  if (!text.includes("](t3-context:")) return occurrences;
  const fences = closedFenceRanges(text);
  for (const match of text.matchAll(CONTEXT_LINK)) {
    const start = match.index;
    const end = start + match[0].length;
    if (fences.some((range) => end > range.start && start < range.end)) continue;
    const parsed = parseComposerContextHref(match[3]!);
    if (!parsed) continue;
    occurrences.push({
      ...parsed,
      label: sanitizeComposerContextLabel(match[2]!, parsed.kind),
      image: match[1] === "!",
      source: match[0],
      start,
      end,
    });
  }
  return occurrences;
}

export function replaceComposerContextReferences(
  text: string,
  replace: (occurrence: ComposerContextOccurrence) => string,
): string {
  let result = "";
  let cursor = 0;
  for (const occurrence of collectComposerContextReferences(text)) {
    result += text.slice(cursor, occurrence.start) + replace(occurrence);
    cursor = occurrence.end;
  }
  return result + text.slice(cursor);
}

// --- File links + plain @mentions (NSH composer tokens are plain text) ---
const SCRIPT_PUNCTUATION = /(?=[\u3000-\u303F\uFF00-\uFFEF\u060C\u061B\u061F\u06D4])[\p{P}\p{S}]/u;
const MENTION_TRAILING_CHARS = ".,!?;:\u2026\u2019\u201D\u00BB\u203A";
const MENTION_TRAILING_PUNCTUATION_REGEX = new RegExp(
  "[" + MENTION_TRAILING_CHARS + "]|" + SCRIPT_PUNCTUATION.source,
  "u",
);
const DECORATOR_CALL_REFERENCE_REGEX = /^[\p{ID_Start}_$][\p{ID_Continue}.$\u200c\u200d]*\(/u;
const URI_SCHEME_REGEX = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const WINDOWS_DRIVE_PATH_REGEX = /^[A-Za-z]:[\/\\]/;

function stripTrailingMentionPunctuation(path: string): string {
  let end = path.length;
  const extraCloseParens: Record<string, number> = { ")": 0, "\uFF09": 0 };
  for (const char of path) {
    if (char === ")" || char === "\uFF09") extraCloseParens[char]! += 1;
    else if (char === "(") extraCloseParens[")"]! -= 1;
    else if (char === "\uFF08") extraCloseParens["\uFF09"]! -= 1;
  }
  while (end > 0) {
    const char = path[end - 1] ?? "";
    if (char === ")" || char === "\uFF09") {
      if (extraCloseParens[char]! <= 0) break;
      extraCloseParens[char]! -= 1;
    } else if (char === "\uFF08" || !MENTION_TRAILING_PUNCTUATION_REGEX.test(char)) break;
    end -= 1;
  }
  return path.slice(0, end);
}

function fileLinkBasename(path: string): string {
  const separatorIndex = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return separatorIndex >= 0 ? path.slice(separatorIndex + 1) : path;
}

/** [label](path) file links become their basename when the label already
 * is the basename (port of composerFileLinksToPlainText; the original
 * incremental matcher and its CJK-boundary rules are simplified to a
 * single regex pass). */
export function composerFileLinksToPlainText(text: string): string {
  return text.replace(
    /\[((?:\\.|[^[\]\\]){0,512})\]\(([^)\s]+)\)/g,
    (source: string, rawLabel: string, dest: string) => {
      if (dest.startsWith("//")) return source;
      const label = rawLabel.replace(
        /\\(.)|&#9(1|3);/g,
        (_m: string, escaped?: string, code?: string) => escaped ?? (code === "1" ? "[" : "]"),
      );
      let path = dest;
      try {
        path = decodeURIComponent(dest);
      } catch {}
      const hasExternalScheme =
        URI_SCHEME_REGEX.test(path) && !WINDOWS_DRIVE_PATH_REGEX.test(path);
      if (hasExternalScheme) return source;
      const basename = fileLinkBasename(path);
      return label === basename ? basename : source;
    },
  );
}

/**
 * NSH adaptation: plain @path mention tokens (the NSH composer inserts
 * them as text, where the original editor produces t3-context chips whose
 * labels the title seed keeps) become their path in the title seed.
 * Token rules mirror collectMentionTokens' @ branch.
 */
export function plainMentionsToLabels(text: string): string {
  const regex = /(^|\s)@(?:"((?:\\.|[^"\\])*)"|([^\s@"]+))(?=\s|$)/g;
  let result = "";
  let cursor = 0;
  for (const match of text.matchAll(regex)) {
    const prefix = match[1] ?? "";
    const quoted = match[2];
    const raw = match[3] ?? "";
    const path =
      quoted !== undefined
        ? quoted.replace(/\\(["\\])/g, "$1")
        : stripTrailingMentionPunctuation(raw);
    // The original also excludes scoped-package typing (@scope/pkg), but
    // NSH-inserted file paths look exactly like that, so the exclusion
    // would defeat the adaptation; only decorator calls stay verbatim.
    if (
      !path ||
      (quoted === undefined && DECORATOR_CALL_REFERENCE_REGEX.test(path))
    ) {
      continue;
    }
    const start = match.index + prefix.length;
    const trimmed = quoted === undefined ? raw.length - path.length : 0;
    const end = start + match[0].length - prefix.length - trimmed;
    result += text.slice(cursor, start) + path;
    cursor = end;
  }
  return result + text.slice(cursor);
}

// --- Model mentions (port of client-runtime composerModelMentions) ---
const MODEL_MENTION_PATTERN = /(?<![^\s,(["'])model:([a-zA-Z][a-zA-Z0-9_-]*)\/([^\s,"']+)/gu;
const MODEL_SENTENCE_PUNCTUATION = ".;:!?";
const MODEL_CLOSING_BRACKETS: Readonly<Record<string, string>> = { ")": "(", "]": "[" };

function trimModelSlug(slug: string): string {
  let end = slug.length;
  const open: string[] = [];
  for (let index = 0; index < end; index += 1) {
    const char = slug[index]!;
    const opening = MODEL_CLOSING_BRACKETS[char];
    if (char === "(" || char === "[") open.push(char);
    else if (opening !== undefined && open.pop() !== opening) end = index;
  }
  while (end > 0 && MODEL_SENTENCE_PUNCTUATION.includes(slug[end - 1]!)) end -= 1;
  return slug.slice(0, end);
}

export interface ComposerModelMentionOccurrence {
  instanceId: string;
  model: string;
  source: string;
  start: number;
  end: number;
}

export function collectComposerModelMentions(
  text: string,
): ReadonlyArray<ComposerModelMentionOccurrence> {
  if (!text.includes("model:")) return [];
  const occurrences: ComposerModelMentionOccurrence[] = [];
  for (const match of text.matchAll(MODEL_MENTION_PATTERN)) {
    const instanceId = match[1]!;
    const model = trimModelSlug(match[2]!);
    if (model.length === 0) continue;
    const start = match.index;
    const end = start + "model:".length + instanceId.length + 1 + model.length;
    occurrences.push({ instanceId, model, source: text.slice(start, end), start, end });
  }
  return occurrences;
}

function modelMentionsAsSlugs(value: string): string {
  let result = "";
  let cursor = 0;
  for (const mention of collectComposerModelMentions(value)) {
    result += value.slice(cursor, mention.start) + mention.model;
    cursor = mention.end;
  }
  return result + value.slice(cursor);
}

function normalizeTitleSeed(value: string): string {
  // Mentioned macOS paths can be NFD; titles show them composed.
  return assistantCitationsToPlainText(value)
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFC");
}

/**
 * Prompt text for the title seed (port of threadTitleTextFromPrompt):
 * context references become labels (image references drop out and are
 * counted), file links become basenames, NSH plain @mentions become
 * paths, model mentions become slugs.
 */
export function threadTitleTextFromPrompt(value: string): {
  text: string;
  imageCount: number;
} {
  const imageIds = new Set<string>();
  let prose = replaceComposerContextReferences(value, (occurrence) => {
    if (occurrence.kind === "image") {
      imageIds.add(occurrence.contextId);
      return "";
    }
    return occurrence.label;
  });
  prose = composerFileLinksToPlainText(prose);
  prose = plainMentionsToLabels(prose);
  prose = modelMentionsAsSlugs(prose);
  return { text: normalizeTitleSeed(prose), imageCount: imageIds.size };
}

function attachedImagesTitle(count: number): string {
  return count === 1 ? t("Attached image") : t("Attached images");
}

/**
 * Local thread title seed from the first send (port of the original
 * deriveThreadTitleSeed in packages/client-runtime/src/operations/
 * threadTitle.ts + ChatView deriveComposerSendTitle): the whole prompt
 * normalized onto one line, truncated at 50 chars with "...", with
 * attached-image / file / fallback-label seeds when there is no text.
 * Deviations: NSH's composer is plain text, so @mentions arrive as
 * plain tokens (converted to labels above) and the original's
 * structured context-reference chips only arrive via pasted text;
 * fence skipping is a line scan, not remark parsing; the file-link
 * matcher is a single regex pass, not the incremental scanner.
 */
export function deriveThreadTitle(
  text: string,
  attachments: readonly ThreadTitleSeedAttachment[] = [],
  fallbackLabels: readonly (string | null | undefined)[] = [],
): string {
  const { text: clean, imageCount } = threadTitleTextFromPrompt(text);
  if (clean) return truncateTitle(clean);
  if (imageCount > 0) {
    return attachedImagesTitle(imageCount);
  }
  const images = attachments.filter((a) => (a.mime ?? "").startsWith("image/"));
  if (images.length > 0) {
    return attachedImagesTitle(images.length);
  }
  const attachmentName = normalizeTitleSeed(attachments[0]?.name ?? "");
  if (attachmentName) return truncateTitle(t("File: %{name}", { name: attachmentName }));
  for (const label of fallbackLabels) {
    const normalized = normalizeTitleSeed(label ?? "");
    if (normalized) return truncateTitle(normalized);
  }
  return t("New thread");
}

/** Initial title generation retries transient failures (original
 * ThreadTitleRegenerationService: 2 retries, exponential from 2s, never
 * for provider refusals). */
const TITLE_PROVIDER_REFUSAL = /\b(?:40[13]|forbidden|unauthori[sz]ed|quota|usage limit)\b/iu;

export function isRetryableTitleGenerationFailure(message: string): boolean {
  return !TITLE_PROVIDER_REFUSAL.test(message);
}

export function titleGenerationRetryDelayMs(attempt: number): number {
  return 2000 * 2 ** attempt;
}

const TITLE_CONTEXT_MAX = 8_000;
const TITLE_CONTEXT_MAX_MESSAGE = 2_000;
const TITLE_CONTEXT_MIN_LATER_USER = 160;
const TITLE_CONTEXT_OMITTED = "[Earlier content truncated]\n\n";
const TITLE_CONTEXT_TRUNCATED = "\n[Content truncated]\n";

/** Port of limitTitleMessage (provider-core threadTitleContext): keep the
 * head and tail of an over-budget message around a truncation marker. */
export function limitTitleMessage(text: string, budget: number): string {
  if (text.length <= budget) return text;
  if (budget <= TITLE_CONTEXT_TRUNCATED.length) return "";
  const available = budget - TITLE_CONTEXT_TRUNCATED.length;
  let head = Math.ceil(available / 2);
  let tail = available - head;
  const last = text.charCodeAt(head - 1);
  if (last >= 0xd800 && last <= 0xdbff) head -= 1;
  const first = text.charCodeAt(text.length - tail);
  if (tail > 0 && first >= 0xdc00 && first <= 0xdfff) tail -= 1;
  return `${text.slice(0, head)}${TITLE_CONTEXT_TRUNCATED}${tail > 0 ? text.slice(-tail) : ""}`;
}

export interface TitleContextMessage {
  role: string;
  text: string;
  attachments?: readonly { name: string }[];
}

/**
 * Port of formatThreadTitleContext (provider-core): budget-selects user
 * and assistant messages into "ROLE:\ntext" sections for the title
 * generation prompt. Deviations: system/reasoning already excluded by
 * role filter; automated notices and attachment ids are not modeled in
 * NSH; assistant citations are left as plain text (no citation strip).
 */
export function formatThreadTitleContext(
  messages: readonly TitleContextMessage[],
): { message: string } {
  const sections = messages.flatMap((message, index) =>
    (message.role === "user" || message.role === "assistant") &&
    (message.text.trim() || message.attachments?.length)
      ? [{ index, message, prefix: `${message.role.toUpperCase()}:\n` }]
      : [],
  );
  const formatted = new Map<number, string>();
  const contentsFor = (section: (typeof sections)[number]) => {
    const cached = formatted.get(section.index);
    if (cached !== undefined) return cached;
    const text = section.message.text.trim();
    const names = section.message.attachments?.map((a) => a.name).join(", ");
    const contents = [text, ...(names ? [`[Attachments: ${names}]`] : [])]
      .filter(Boolean)
      .join("\n");
    formatted.set(section.index, contents);
    return contents;
  };
  const selected = new Map<number, string>();
  let remaining = TITLE_CONTEXT_MAX - TITLE_CONTEXT_OMITTED.length;
  const add = (section: (typeof sections)[number], budget: number) => {
    if (selected.has(section.index)) return;
    const limit = Math.min(budget, remaining) - section.prefix.length - 2;
    if (limit <= TITLE_CONTEXT_TRUNCATED.length) return;
    const contents = limitTitleMessage(contentsFor(section), limit);
    if (!contents) return;
    const text = section.prefix + contents;
    selected.set(section.index, text);
    remaining -= text.length + 2;
  };
  const firstUser = sections.find((s) => s.message.role === "user");
  if (firstUser) add(firstUser, TITLE_CONTEXT_MAX_MESSAGE);
  const laterUsers = sections.filter(
    (s) => s.message.role === "user" && s !== firstUser,
  );
  const share = Math.max(
    TITLE_CONTEXT_MIN_LATER_USER,
    Math.floor((remaining - 2_000) / Math.max(1, laterUsers.length)),
  );
  for (const section of [...laterUsers].reverse()) {
    add(section, Math.min(TITLE_CONTEXT_MAX_MESSAGE, share, remaining - 2_000));
  }
  for (const section of [...sections].reverse()) {
    if (section.message.role === "assistant") add(section, TITLE_CONTEXT_MAX_MESSAGE);
  }
  for (const role of ["user", "assistant"] as const) {
    for (const section of [...sections].reverse()) {
      const previous = selected.get(section.index);
      if (section.message.role !== role || previous === undefined) continue;
      const expanded =
        section.prefix +
        limitTitleMessage(
          contentsFor(section),
          previous.length + remaining - section.prefix.length,
        );
      remaining -= expanded.length - previous.length;
      selected.set(section.index, expanded);
    }
  }
  const retained = sections.filter((s) => selected.has(s.index));
  const truncated = retained.some(
    (s) => selected.get(s.index) !== s.prefix + contentsFor(s),
  );
  return {
    message: `${truncated || retained.length < sections.length ? TITLE_CONTEXT_OMITTED : ""}${retained.map((s) => selected.get(s.index)).join("\n\n")}`,
  };
}

/**
 * Deterministic workspace monogram & 14%-tinted palette, ported verbatim
 * from /Users/lazyhand/workspace/t1-code:
 * - packages/shared/src/projectMonogram.ts
 * - apps/web/src/projectIdentity.ts
 * - apps/web/src/projectIconColors.ts
 * - apps/web/src/components/ProjectMonogram.tsx
 */
const PROJECT_ICON_RGB: readonly {
  readonly light: readonly [number, number, number];
  readonly dark: readonly [number, number, number];
}[] = [
  { light: [75, 85, 99], dark: [156, 163, 175] }, // gray
  { light: [220, 38, 38], dark: [248, 113, 113] }, // red
  { light: [234, 88, 12], dark: [251, 146, 60] }, // orange
  { light: [217, 119, 6], dark: [251, 191, 36] }, // amber
  { light: [202, 138, 4], dark: [250, 204, 21] }, // yellow
  { light: [101, 163, 13], dark: [163, 230, 53] }, // lime
  { light: [22, 163, 74], dark: [74, 222, 128] }, // green
  { light: [5, 150, 105], dark: [52, 211, 153] }, // emerald
  { light: [13, 148, 136], dark: [45, 212, 191] }, // teal
  { light: [8, 145, 178], dark: [34, 211, 238] }, // cyan
  { light: [2, 132, 199], dark: [56, 189, 248] }, // sky
  { light: [37, 99, 235], dark: [96, 165, 250] }, // blue
  { light: [79, 70, 229], dark: [129, 140, 248] }, // indigo
  { light: [124, 58, 237], dark: [167, 139, 250] }, // violet
  { light: [147, 51, 234], dark: [192, 132, 252] }, // purple
  { light: [192, 38, 211], dark: [232, 121, 249] }, // fuchsia
  { light: [219, 39, 119], dark: [244, 114, 182] }, // pink
  { light: [225, 29, 72], dark: [251, 113, 133] }, // rose
];

const SINGLE_GLYPH_SCRIPT = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

/** Derive 1–2 char workspace monogram text (mirrors projectMonogram.ts). */
export function projectMonogram(projectName: string): string {
  const words = projectName.normalize("NFKC").trim().match(/[\p{L}\p{N}]+/gu) ?? [];
  const firstWord = words[0];
  if (!firstWord) return "PR";
  const glyphs = Array.from(firstWord);
  const first = glyphs[0] ?? "P";
  if (SINGLE_GLYPH_SCRIPT.test(first)) return first;
  const second =
    glyphs.slice(1).find((g) => /\p{N}/u.test(g)) ??
    (words.length > 1 ? Array.from(words[words.length - 1] ?? "")[0] : glyphs[glyphs.length - 1]) ??
    first;
  return `${first.toUpperCase()}${second.toUpperCase()}`;
}

/** Deterministic monogram text, foreground color, and 14%-opacity tinted background. */
export function projectMonogramStyle(
  projectName: string,
  scheme: "light" | "dark",
): { text: string; fg: string; bg: string } {
  const seed = projectName.normalize("NFKC").trim().toLocaleLowerCase("en-US") || "project";
  let index = 0;
  for (const glyph of seed) {
    index = (index * 31 + (glyph.codePointAt(0) ?? 0)) % PROJECT_ICON_RGB.length;
  }
  const entry = PROJECT_ICON_RGB[index] ?? PROJECT_ICON_RGB[11];
  const [r, g, b] = scheme === "dark" ? entry.dark : entry.light;
  return {
    text: projectMonogram(projectName),
    fg: `rgb(${r}, ${g}, ${b})`,
    bg: `rgba(${r}, ${g}, ${b}, 0.14)`,
  };
}

const seedTime = (month: number, day: number, hour: number, minute: number): number =>
  new Date(2026, month - 1, day, hour, minute).getTime();

export const projects: Project[] = [
  { id: "p-t1code", name: "t1-code", path: "~/workspace/t1-code", initials: "T1", badgeColor: "#0d9488" },
  { id: "p-nsh", name: "t1code-nsh", path: "~/workspace/project/t1code-nsh", initials: "NS", badgeColor: "#7c3aed" },
];

export const initialThreads: Thread[] = [
  {
    id: "t-desktop-rewrite",
    projectId: "p-nsh",
    title: "Rewrite t1-code desktop in nsh",
    status: "idle",
    updatedAt: "now",
    branch: "feat/nsh-rewrite",
    model: "opencode (demo)",
    activityLabel: "Worked for 2m 14s",
    changedFiles: { count: 3, additions: 71, deletions: 2, dir: "src" },
    prs: [
      "#8 feat(nsh): native desktop shell",
      "#7 feat(nsh): opencode client",
      "#6 refactor(nsh): persist threads",
    ],
    messages: [
      { id: "m1", role: "user", createdAt: seedTime(12, 7, 10, 34), text: "Use nsh to rewrite t1-code, desktop only for now." },
      {
        id: "m2",
        role: "tool",
        label: "Explored workspace",
        text: "apps/desktop (Electron shell), apps/web (React client), apps/server (orchestration + providers)",
      },
      {
        id: "m3",
        role: "assistant",
        updatedAt: seedTime(12, 7, 10, 35),
        text: [
          "**Plan.** Native nsh desktop shell first, fake data only. Drop the Node server and RPC layers; wire OpenCode directly in a later milestone.",
          "",
          "- **Shell first.** Restore the real desktop UI before features.",
          "- **No server.** Talk to the agent process directly over loopback.",
          "",
          "| Step | State |",
          "| --- | --- |",
          "| UI shell | Done |",
          "| OpenCode client | Wired, demo fallback |",
          "",
          "The composer keeps TeX source editable: $x^2 + y^2 = z^2$.",
        ].join("\n"),
      },
    ],
  },
  {
    id: "t-fix-sidebar",
    projectId: "p-t1code",
    title: "Fix sidebar thread grouping",
    status: "idle",
    updatedAt: "2h",
    branch: "fix/sidebar-grouping",
    model: "opencode (demo)",
    messages: [
      { id: "m4", role: "user", createdAt: seedTime(12, 10, 9, 11), text: "Threads in a project should group by status, not by host." },
      { id: "m5", role: "assistant", updatedAt: seedTime(12, 10, 9, 12), text: "Demo data only in this milestone — no agent is connected yet." },
    ],
  },
  {
    id: "t-approval",
    projectId: "p-t1code",
    title: "Review approval flow",
    status: "waiting",
    updatedAt: "1d",
    branch: "main",
    model: "opencode (demo)",
    messages: [
      { id: "m6", role: "user", createdAt: seedTime(12, 9, 18, 0), text: "Show me the permission modes again." },
      { id: "m7", role: "assistant", updatedAt: seedTime(12, 10, 9, 13), text: "Waiting state is demo-only here; approvals will come from the real agent process later." },
    ],
  },
];

export const demoPatch = [
  "diff --git a/App.tsx b/App.tsx",
  "--- a/App.tsx",
  "+++ b/App.tsx",
  "@@ -1,2 +1,2 @@",
  ' import { mount } from "nsh";',
  "-// old demo counter",
  "+// t1code-nsh desktop shell (demo data)",
].join("\n");

export const demoFiles: string[] = [
  "App.tsx",
  "App.test.tsx",
  "src/",
  "  data.ts",
  "  Sidebar.tsx",
  "  ThreadView.tsx",
  "  RightPanel.tsx",
  "ext/t1code-nsh-native/src/lib.rs",
  "nsh.json",
];

export const demoTerminalLines = [
  "t1code-nsh demo terminal (no shell attached yet)",
  "$ nsh check",
  "ok demo only — real PTY/process wiring lands with the OpenCode milestone",
  "",
].join("\n");