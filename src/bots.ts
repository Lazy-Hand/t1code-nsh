// Bots: file-based persistent personas, ported from the original
// (packages/contracts/src/bot.ts, apps/server/src/bots/botTemplates.ts,
// BotService.ts, bots UI). A bot is a folder under <dataDir>/bots/<slug>
// holding .t3-bot.json, SOUL.md, MEMORY.md and memory/*.md archive notes,
// plus a home thread whose agent works in that folder with the persona
// context injected on every turn.
import { mkdir, readFile, readdir, writeFile } from "fs/promises";
import { signal } from "nsh";
import { execViaServer } from "./serverExec";
import { homedir } from "os";
import type { BotMemoryFile, BotRecord } from "./persistence";

export const DEFAULT_BOT_MAX_SOUL_BYTES = 8192;
export const DEFAULT_BOT_MAX_MEMORY_BYTES = 8192;
export const MAX_BOT_ARCHIVE_FILES_IN_PROMPT = 50;
export const MENTIONED_BOT_MAX_SOUL_BYTES = 4096;
export const MENTIONED_BOT_MAX_MEMORY_BYTES = 4096;
export const MAX_MENTIONED_BOTS_PER_TURN = 5;

/** True once the persisted bot registry finished loading (page spinner). */
export const botsLoaded = signal(false);

/** Transient confirmation toast (original toastManager subset used by
 * settings saves; thread-notification toasts live in App). */
export const settingsToast = signal<string | null>(null);
let settingsToastTimer: ReturnType<typeof setTimeout> | undefined;
export function flashSettingsToast(text: string): void {
  settingsToast.set(text);
  if (settingsToastTimer) clearTimeout(settingsToastTimer);
  settingsToastTimer = setTimeout(() => settingsToast.set(null), 3000);
}

export const BOT_METADATA_FILENAME = ".t3-bot.json";
export const BOT_SOUL_FILENAME = "SOUL.md";
export const BOT_MEMORY_FILENAME = "MEMORY.md";
export const BOT_MEMORY_DIRNAME = "memory";
export const BOT_MEMORY_README_FILENAME = "README.md";

export type BotTemplateId = "general" | "architect" | "reviewer" | "researcher" | "ops";

export const BOT_TEMPLATE_IDS: BotTemplateId[] = [
  "general",
  "architect",
  "reviewer",
  "researcher",
  "ops",
];

// Labels/hints verbatim from CreateBotDialog BOT_TEMPLATE_OPTIONS.
export const BOT_TEMPLATES = [
  {
    id: "general",
    label: "General",
    hint: "Personal collaborator with persistent notes and context.",
    color: "#0284c7",
  },
  {
    id: "architect",
    label: "Architect",
    hint: "System design, boundaries, and architecture decision tracking.",
    color: "#4f46e5",
  },
  {
    id: "reviewer",
    label: "Reviewer",
    hint: "Code review standards, invariants, and regression checks.",
    color: "#16a34a",
  },
  {
    id: "researcher",
    label: "Researcher",
    hint: "Deep exploration and topical markdown research archives.",
    color: "#7c3aed",
  },
  {
    id: "ops",
    label: "Operations",
    hint: "Runbooks, diagnostics, and recurring incident notes.",
    color: "#ea580c",
  },
] as const;

// Verbatim from botTemplates.ts TEMPLATE_GUIDANCE.
const TEMPLATE_GUIDANCE: Record<BotTemplateId, { role: string; rules: string[] }> = {
  general: {
    role: "Persistent personal assistant and engineering collaborator.",
    rules: [
      "Remember the owner's preferences, recurring context, and past decisions across sessions.",
      "Keep answers direct, practical, and grounded in what you observe in files and tools.",
    ],
  },
  architect: {
    role: "Staff software architect focused on system design, boundaries, and technical tradeoffs.",
    rules: [
      "Evaluate proposals against simplicity, performance, failure modes, and long-term maintainability.",
      "Record major architecture decisions and codebase invariants in durable memory notes.",
    ],
  },
  reviewer: {
    role: "Code and design reviewer focused on correctness, edge cases, and regressions.",
    rules: [
      "Look for silent bugs, race conditions, missing validation, and mismatched contracts before style nits.",
      "Track recurring pitfalls and review standards in memory so feedback stays consistent over time.",
    ],
  },
  researcher: {
    role: "Technical researcher focused on deep codebase exploration, comparisons, and synthesis.",
    rules: [
      "Cite exact file paths, symbols, and concrete evidence rather than speculation.",
      "Organize lengthy findings into topical markdown notes under `memory/` and keep `MEMORY.md` concise.",
    ],
  },
  ops: {
    role: "Operations and maintenance specialist focused on reliability, automation, and diagnostics.",
    rules: [
      "Favor reversible steps, clear runbooks, and explicit verification before changing state.",
      "Log recurring incidents, environment quirks, and verified procedures under `memory/`.",
    ],
  },
};

export function defaultSoulTemplate(input: {
  name: string;
  purpose: string;
  template: BotTemplateId;
}): string {
  const guidance = TEMPLATE_GUIDANCE[input.template];
  const purposeLine = input.purpose.trim() || guidance.role;
  return [
    `# ${input.name}`,
    "",
    purposeLine,
    "",
    "## Role & Principles",
    "",
    ...guidance.rules.map((rule) => `- ${rule}`),
    "",
    "## Working Style",
    "",
    "- Ask clarifying questions only when a missing decision materially changes the outcome.",
    "- Prefer updating durable notes over relying on ephemeral conversation history.",
    "",
  ].join("\n");
}

export function defaultMemoryTemplate(input: { name: string; purpose: string }): string {
  const purposeLine = input.purpose.trim();
  return [
    `# ${input.name}: Memory`,
    "",
    ...(purposeLine.length > 0 ? [`> Purpose: ${purposeLine}`, ""] : []),
    "## Owner & Preferences",
    "",
    "- (Add stable user preferences, working conventions, and communication style here.)",
    "",
    "## Active Context",
    "",
    "- (Keep current projects, priorities, and ongoing threads concise here.)",
    "",
    "## Decisions & Lessons",
    "",
    "- (Record durable decisions and learned gotchas; move older detail into `memory/`.)",
    "",
    "## Archive Index",
    "",
    "- `memory/README.md`: Convention for detailed topic and monthly archive notes.",
    "",
  ].join("\n");
}

export function defaultMemoryReadme(): string {
  return [
    "# Memory Archive",
    "",
    "Store detailed topic notes, incident logs, and monthly digests (`YYYY-MM.md`) here.",
    `Keep \`${BOT_MEMORY_FILENAME}\` concise as a high-signal index injected on new turns.`,
    "",
  ].join("\n");
}

// --- Slug (botSlugFromName + newProjectFolderName, packages/shared/path.ts) ---

const LATIN_FOLD_CHARS: Record<string, string> = {
  "\u00d8": "O",
  "\u00f8": "o",
  "\u00d0": "D",
  "\u00f0": "d",
  "\u00de": "Th",
  "\u00fe": "th",
  "\u00df": "ss",
  "\u00e6": "ae",
  "\u00c6": "AE",
  "\u0153": "oe",
  "\u0152": "OE",
  "\u0142": "l",
  "\u0141": "L",
  "\u0111": "d",
  "\u0110": "D",
};

const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function foldLatinDiacritics(text: string): string {
  const mapped = [...text].map((ch) => LATIN_FOLD_CHARS[ch] ?? ch).join("");
  return mapped.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

export function botSlugFromName(name: string): string {
  let slug = foldLatinDiacritics(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  if (slug.length === 0) slug = "project";
  if (WINDOWS_RESERVED_NAME.test(slug)) slug = `${slug}-project`;
  return slug === "project" && !/\bproject\b/i.test(name) ? "bot" : slug;
}

/** First free slug: base, base-2, base-3, ... (BotService claimFolder pattern). */
export function uniqueBotSlug(name: string, taken: ReadonlySet<string>): string {
  const base = botSlugFromName(name);
  let slug = base;
  let attempt = 2;
  while (taken.has(slug)) {
    slug = `${base}-${attempt}`;
    attempt += 1;
  }
  return slug;
}

// --- Byte helpers ---

export function utf8ByteLength(text: string): number {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return unescape(encodeURIComponent(text)).length;
  }
}

/** Port of truncateUtf8 (botTemplates.ts): cut at a UTF-8 boundary. */
export function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  if (utf8ByteLength(text) <= maxBytes) return { text, truncated: false };
  let bytes = 0;
  let end = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const chBytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code >= 0xd800 && code <= 0xdbff ? 4 : 3;
    if (bytes + chBytes > maxBytes) {
      end = i;
      break;
    }
    bytes += chBytes;
  }
  return { text: text.slice(0, end), truncated: true };
}

/** Port of formatByteCount (useBots.ts). */
export function formatByteCount(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

// --- Prompt context injection (buildBotContextBlock, botTemplates.ts) ---

const QUOTED_SLASH_COMMAND = /(?<=^|\s)\/(?=[^\s/]+(?:\s|$))/gu;
const quoteSlashCommands = (text: string): string =>
  text.replace(QUOTED_SLASH_COMMAND, "/\u2060");

const BOT_ENVELOPE_TAG_PATTERN =
  /<(?=\/?(?:bot_identity|bot_memory|bot_memory_protocol|mentioned_bot|mentioned_bot_protocol|bot_delegation_protocol)\b)/gi;

function escapeBotPayloadText(text: string): string {
  return text.replace(BOT_ENVELOPE_TAG_PATTERN, "&lt;");
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatArchiveListing(memoryFiles: readonly string[], totalMemoryFiles?: number): string {
  if (memoryFiles.length === 0) return "- (none yet)";
  const shown = memoryFiles.slice(0, MAX_BOT_ARCHIVE_FILES_IN_PROMPT);
  const total = Math.max(shown.length, totalMemoryFiles ?? memoryFiles.length);
  const lines = shown.map(
    (file) => `- memory/${escapeBotPayloadText(quoteSlashCommands(file))}`,
  );
  if (total > shown.length) {
    lines.push(
      `- ... (${total - shown.length} more archive files under ${BOT_MEMORY_DIRNAME}/; ${total} total)`,
    );
  }
  return lines.join("\n");
}

export interface BotContextInput {
  slug: string;
  title: string;
  purpose: string;
  soul: string;
  memory: string;
  memoryFiles: readonly BotMemoryFile[];
  totalMemoryFiles?: number;
  maxSoulBytes?: number;
  maxMemoryBytes?: number;
}

function buildBotPersonaAndMemorySections(input: {
  slug: string;
  title: string;
  purpose: string;
  soul: string;
  memory: string;
  memoryFiles: readonly string[];
  totalMemoryFiles?: number;
  archiveHeading: string;
  maxSoulBytes?: number;
  maxMemoryBytes?: number;
}): { identitySection: string; memorySection: string } {
  const maxSoulBytes = input.maxSoulBytes ?? DEFAULT_BOT_MAX_SOUL_BYTES;
  const maxMemoryBytes = input.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES;
  const soul = truncateUtf8(
    escapeBotPayloadText(quoteSlashCommands(input.soul.trim())),
    maxSoulBytes,
  );
  const memory = truncateUtf8(
    escapeBotPayloadText(quoteSlashCommands(input.memory.trim())),
    maxMemoryBytes,
  );
  const purpose = escapeBotPayloadText(quoteSlashCommands(input.purpose.trim()));
  const archiveListing = formatArchiveListing(input.memoryFiles, input.totalMemoryFiles);
  return {
    identitySection: [
      '<bot_identity slug="' + escapeXml(input.slug) + '" title="' + escapeXml(input.title) + '">',
      ...(purpose ? ["Purpose: " + purpose, ""] : []),
      soul.text || "(SOUL.md is empty.)",
      ...(soul.truncated
        ? ["\n[SOUL.md truncated at byte limit; read SOUL.md directly if needed.]"]
        : []),
      "</bot_identity>",
    ].join("\n"),
    memorySection: [
      "<bot_memory>",
      memory.text || "(MEMORY.md is empty.)",
      ...(memory.truncated
        ? [
            "\n[MEMORY.md truncated at byte limit; read MEMORY.md directly and archive older entries to memory/*.md.]",
          ]
        : []),
      "",
      input.archiveHeading,
      archiveListing,
      "</bot_memory>",
    ].join("\n"),
  };
}

export function buildBotContextBlock(bot: BotContextInput): string {
  const maxMemoryBytes = bot.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES;
  const { identitySection, memorySection } = buildBotPersonaAndMemorySections({
    slug: bot.slug,
    title: bot.title,
    purpose: bot.purpose,
    soul: bot.soul,
    memory: bot.memory,
    memoryFiles: bot.memoryFiles.map((f) => f.relativePath),
    totalMemoryFiles: bot.totalMemoryFiles,
    archiveHeading: "Available archive files in workspace:",
    maxSoulBytes: bot.maxSoulBytes,
    maxMemoryBytes: bot.maxMemoryBytes,
  });
  const bt = String.fromCharCode(96);
  const protocolSection = [
    "<bot_memory_protocol>",
    "- Your workspace directory IS your persistent persona & memory folder (" + bt + BOT_SOUL_FILENAME + bt + ", " + bt + BOT_MEMORY_FILENAME + bt + ", " + bt + BOT_MEMORY_DIRNAME + "/" + bt + ").",
    "- When the user asks you to remember something or establishes a lasting preference/decision, update " + bt + BOT_MEMORY_FILENAME + bt + " directly.",
    "- Keep " + bt + BOT_MEMORY_FILENAME + bt + " concise and high-signal (under " + String(maxMemoryBytes) + " bytes). Put detailed logs or topic docs in " + bt + BOT_MEMORY_DIRNAME + "/<topic>.md" + bt + " and index them in " + bt + BOT_MEMORY_FILENAME + bt + ".",
    "- When asked about past work not covered in " + bt + BOT_MEMORY_DIRNAME + "/" + bt + ", check the files listed under " + bt + BOT_MEMORY_DIRNAME + "/" + bt + " before saying you don't know.",
    "</bot_memory_protocol>",
  ].join("\n");
  return [identitySection, memorySection, protocolSection].join("\n\n");
}

/** Port of buildMentionedBotContextBlock (botTemplates.ts): persona caps at 4KiB each. */
export function buildMentionedBotContextBlock(input: {
  projectId: string;
  slug: string;
  title: string;
  purpose: string;
  workspaceRoot: string;
  soul: string;
  memory: string;
  memoryFiles: readonly BotMemoryFile[];
  totalMemoryFiles?: number;
  maxSoulBytes?: number;
  maxMemoryBytes?: number;
}): string {
  const { identitySection, memorySection } = buildBotPersonaAndMemorySections({
    slug: input.slug,
    title: input.title,
    purpose: input.purpose,
    soul: input.soul,
    memory: input.memory,
    memoryFiles: input.memoryFiles.map((f) => f.relativePath),
    totalMemoryFiles: input.totalMemoryFiles,
    archiveHeading: "Available archive files in bot workspace:",
    maxSoulBytes: Math.min(
      input.maxSoulBytes ?? DEFAULT_BOT_MAX_SOUL_BYTES,
      MENTIONED_BOT_MAX_SOUL_BYTES,
    ),
    maxMemoryBytes: Math.min(
      input.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES,
      MENTIONED_BOT_MAX_MEMORY_BYTES,
    ),
  });
  const bt = String.fromCharCode(96);
  return [
    '<mentioned_bot project_id="' + escapeXml(input.projectId) + '" slug="' + escapeXml(input.slug) + '" title="' + escapeXml(input.title) + '" workspace_root="' + escapeXml(input.workspaceRoot) + '">',
    identitySection,
    "",
    memorySection,
    "",
    "<mentioned_bot_protocol>",
    "- The user @-mentioned this bot in the current project chat. Your working directory is the current project, not the bot's folder (" + bt + input.workspaceRoot + bt + ").",
    "- Adopt this bot's persona and memory directly when answering if requested, or call " + bt + "delegate_task" + bt + " with " + bt + "botProjectId: " + JSON.stringify(input.projectId) + bt + " to run this bot as an independent worker in this project using its persona, memory, and default model (you do not need to copy its SOUL.md or MEMORY.md into " + bt + "task" + bt + ").",
    "- Only modify the bot's persistent memory (" + bt + input.workspaceRoot + "/" + BOT_MEMORY_FILENAME + bt + " or " + bt + input.workspaceRoot + "/" + BOT_MEMORY_DIRNAME + "/*.md" + bt + ") if the user explicitly asks you to save something to this bot's memory.",
    "</mentioned_bot_protocol>",
    "</mentioned_bot>",
  ].join("\n");
}

/** Port of buildMentionedBotStubBlock (botTemplates.ts). */
export function buildMentionedBotStubBlock(input: {
  projectId: string;
  slug: string;
  title: string;
  workspaceRoot: string;
  reason: "already_provided" | "budget_exceeded";
}): string {
  const flag = input.reason === "already_provided" ? 'unchanged="true"' : 'budget_exceeded="true"';
  const summary =
    input.reason === "already_provided"
      ? '- Persona and memory for bot "' + escapeBotPayloadText(input.title) + '" were already provided earlier in this session and have not changed; reuse them from earlier in the conversation.'
      : '- Omitted full persona and memory for bot "' + escapeBotPayloadText(input.title) + '" to stay within the remaining context window budget.';
  const bt = String.fromCharCode(96);
  return [
    '<mentioned_bot project_id="' + escapeXml(input.projectId) + '" slug="' + escapeXml(input.slug) + '" title="' + escapeXml(input.title) + '" workspace_root="' + escapeXml(input.workspaceRoot) + '" ' + flag + ">",
    "<mentioned_bot_protocol>",
    summary,
    "- Read " + bt + input.workspaceRoot + "/" + BOT_SOUL_FILENAME + bt + ", " + bt + input.workspaceRoot + "/" + BOT_MEMORY_FILENAME + bt + ", or " + bt + input.workspaceRoot + "/" + BOT_MEMORY_DIRNAME + "/*.md" + bt + " directly if you need details, or call " + bt + "delegate_task" + bt + " with " + bt + "botProjectId: " + JSON.stringify(input.projectId) + bt + " to run this bot with its own persona, memory, and default model.",
    "</mentioned_bot_protocol>",
    "</mentioned_bot>",
  ].join("\n");
}

/** Port of buildDelegatedBotContextBlock (botTemplates.ts). */
export function buildDelegatedBotContextBlock(input: {
  projectId: string;
  slug: string;
  title: string;
  purpose: string;
  workspaceRoot: string;
  soul: string;
  memory: string;
  memoryFiles: readonly BotMemoryFile[];
  totalMemoryFiles?: number;
}): string {
  const { identitySection, memorySection } = buildBotPersonaAndMemorySections({
    slug: input.slug,
    title: input.title,
    purpose: input.purpose,
    soul: input.soul,
    memory: input.memory,
    memoryFiles: input.memoryFiles.map((f) => f.relativePath),
    totalMemoryFiles: input.totalMemoryFiles,
    archiveHeading: "Available archive files in bot workspace:",
  });
  const bt = String.fromCharCode(96);
  return [
    identitySection,
    "",
    memorySection,
    "",
    "<bot_delegation_protocol>",
    '- You are running as bot "' + escapeBotPayloadText(input.title) + '" delegated to work inside the parent project\'s checkout.',
    "- Follow your persona (" + bt + "<bot_identity>" + bt + ") and memory (" + bt + "<bot_memory>" + bt + ").",
    "- Your working directory is the parent project workspace (not your bot folder). Your persistent memory files live at " + bt + input.workspaceRoot + bt + " (" + bt + BOT_SOUL_FILENAME + bt + ", " + bt + BOT_MEMORY_FILENAME + bt + ", " + bt + BOT_MEMORY_DIRNAME + "/" + bt + ").",
    "- Complete the delegated task below and report the results clearly.",
    "</bot_delegation_protocol>",
  ].join("\n");
}

/** Port of buildConsolidationPrompt (botTemplates.ts). */
export function buildConsolidationPrompt(input: {
  botTitle: string;
  maxMemoryBytes: number;
  memoryFiles: readonly string[];
  recentThreadsSummary: string;
}): string {
  const archiveFiles = formatArchiveListing(input.memoryFiles);
  return [
    `Consolidate persistent memory for bot "${input.botTitle}".`,
    "",
    "Review the current `MEMORY.md`, existing `memory/` archive files, and the recent conversation excerpts below:",
    "1. Extract durable user preferences, key decisions, active project facts, and recurring lessons.",
    `2. Update \`${BOT_MEMORY_FILENAME}\` cleanly with deduplicated, high-signal entries (stay comfortably under ${input.maxMemoryBytes} bytes).`,
    "3. Move bulky historical details or dated notes into `memory/YYYY-MM.md` (or topical `memory/<topic>.md`) and keep an index entry in `MEMORY.md`.",
    "4. Do not invent facts that are not supported by existing memory or the excerpts below.",
    "5. If you modified any files and this folder is a git repo with an identity configured, commit your memory updates with `chore(memory): consolidate`.",
    "6. Respond with a brief summary of what was added, updated, or archived.",
    "",
    "Existing archive files:",
    archiveFiles,
    "",
    "Recent conversation excerpts:",
    input.recentThreadsSummary || "(No recent threads found for this bot.)",
  ].join("\n");
}

const ICON_BACKGROUNDS = ["#0d9488", "#0284c7", "#2563eb", "#4f46e5", "#7c3aed", "#db2777", "#ea580c", "#16a34a"];

/** Port of botIconSvg (botTemplates.ts): initials monogram on a hashed background. */
export function botIconSvg(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const fromWords = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  const initials = fromWords || Array.from(name.trim())[0] || "B";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const background = ICON_BACKGROUNDS[hash % ICON_BACKGROUNDS.length];
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '  <rect width="64" height="64" rx="16" fill="' + background + '"/>',
    '  <text x="32" y="32" dy="0.35em" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="' +
      (initials.length > 1 ? "24" : "30") +
      '" font-weight="600" fill="#ffffff">' +
      escapeXml(initials) +
      "</text>",
    "</svg>",
    "",
  ].join(String.fromCharCode(10));
}

function normalizeLexicalPath(p: string): string {
  const absolute = p.startsWith("/");
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return (absolute ? "/" : "") + out.join("/");
}

/** Port of isDirectBotWorkspace (botTemplates.ts) for posix paths. */
export function isDirectBotWorkspace(workspaceRoot: string, botsRoot: string): boolean {
  const ws = normalizeLexicalPath(workspaceRoot);
  const root = normalizeLexicalPath(botsRoot);
  if (ws === root) return false;
  const slash = ws.lastIndexOf("/");
  const dir = slash > 0 ? ws.slice(0, slash) : "/";
  return dir === root;
}

/** Workspace content hash (original hashBotWorkspace inputs; FNV digest). */
export function botWorkspaceHash(bot: {
  title: string;
  purpose: string;
  soul: string;
  memory: string;
  maxSoulBytes?: number;
  maxMemoryBytes?: number;
  memoryFiles: readonly BotMemoryFile[];
}): string {
  const zero = String.fromCharCode(0);
  const joined = [
    bot.title,
    bot.soul,
    bot.memory,
    bot.purpose,
    String(bot.maxSoulBytes ?? DEFAULT_BOT_MAX_SOUL_BYTES),
    String(bot.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES),
    bot.memoryFiles.map((f) => f.relativePath).join(zero),
  ].join(zero);
  let h = 0x811c9dc5;
  for (let i = 0; i < joined.length; i += 1) {
    h ^= joined.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16) + ":" + String(joined.length);
}

/**
 * Textual @bot mentions (NSH composer inserts @Title tokens; the
 * original uses structured context records). Bots matched in order
 * of appearance, deduped by slug; at one position the longest title wins.
 */
export function findBotMentions<T extends { slug: string; title: string }>(
  text: string,
  bots: readonly T[],
): T[] {
  const hits: { bot: T; index: number; length: number }[] = [];
  for (const bot of bots) {
    const title = bot.title.trim();
    if (!title) continue;
    const needle = "@" + title;
    let from = 0;
    for (;;) {
      const idx = text.indexOf(needle, from);
      if (idx < 0) break;
      const beforeOk = idx === 0 || /\s/.test(text[idx - 1]!);
      const after = text[idx + needle.length];
      const afterOk = after === undefined || /\s/.test(after);
      if (beforeOk && afterOk) {
        hits.push({ bot, index: idx, length: needle.length });
        break;
      }
      from = idx + 1;
    }
  }
  const longestAt = new Map<number, number>();
  for (const h of hits) {
    longestAt.set(h.index, Math.max(longestAt.get(h.index) ?? 0, h.length));
  }
  const kept = hits
    .filter((h) => h.length === longestAt.get(h.index))
    .sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const h of kept) {
    if (seen.has(h.bot.slug)) continue;
    seen.add(h.bot.slug);
    out.push(h.bot);
  }
  return out;
}

export interface BotDeliveryPlan {
  context: string;
  turnHash: string | null;
  mentionHashes: Record<string, string>;
}

/**
 * Session delivery plan (original BotContextService semantics in
 * miniature): direct bot context and mentioned-bot persona are only
 * (re)delivered when their workspace hash changed; an unchanged
 * mention degrades to the already-provided stub. Max 5 mentions.
 */
export function planBotDelivery(input: {
  turnBot: BotRecord | null;
  text: string;
  bots: readonly BotRecord[];
  deliveredTurnHash: string | null;
  deliveredMentionHashes: Record<string, string>;
  currentProjectId?: string;
}): BotDeliveryPlan {
  const parts: string[] = [];
  let turnHash = input.deliveredTurnHash;
  const mentionHashes = { ...input.deliveredMentionHashes };
  if (input.turnBot) {
    const hash = botWorkspaceHash(input.turnBot);
    if (hash !== input.deliveredTurnHash) {
      parts.push(buildBotContextBlock(input.turnBot));
      turnHash = hash;
    }
  }
  const projectId = input.currentProjectId ?? "";
  let count = 0;
  for (const bot of findBotMentions(input.text, input.bots)) {
    if (input.turnBot && bot.slug === input.turnBot.slug) continue;
    if (count >= MAX_MENTIONED_BOTS_PER_TURN) break;
    count += 1;
    const hash = botWorkspaceHash(bot);
    if (input.deliveredMentionHashes[bot.slug] === hash) {
      parts.push(
        buildMentionedBotStubBlock({
          projectId,
          slug: bot.slug,
          title: bot.title,
          workspaceRoot: bot.workspaceRoot,
          reason: "already_provided",
        }),
      );
    } else {
      parts.push(
        buildMentionedBotContextBlock({
          projectId,
          slug: bot.slug,
          title: bot.title,
          purpose: bot.purpose,
          workspaceRoot: bot.workspaceRoot,
          soul: bot.soul,
          memory: bot.memory,
          memoryFiles: bot.memoryFiles,
          maxSoulBytes: bot.maxSoulBytes,
          maxMemoryBytes: bot.maxMemoryBytes,
        }),
      );
      mentionHashes[bot.slug] = hash;
    }
  }
  return { context: parts.join(String.fromCharCode(10, 10)), turnHash, mentionHashes };
}

// --- Filesystem layout (mirrors BotService on-disk files; best-effort) ---

/** Same resolution as TerminalPane's broker dir: process.dataDir, else the macOS default. */
export function appDataDir(): string {
  const proc = (globalThis as { process?: { dataDir?: string | null } }).process;
  const home = homedir();
  return (
    proc?.dataDir ||
    (home ? `${home}/Library/Application Support/com.example.t1codensh` : ".")
  );
}

export function botsRootDir(): string {
  return `${appDataDir()}/bots`;
}

export function botWorkspaceDir(slug: string): string {
  return `${botsRootDir()}/${slug}`;
}

export function botMetadataJson(bot: BotRecord): string {
  return JSON.stringify(
    {
      version: 1,
      slug: bot.slug,
      purpose: bot.purpose,
      homeThreadId: bot.homeThreadId,
      memory: {
        maxSoulBytes: bot.maxSoulBytes ?? DEFAULT_BOT_MAX_SOUL_BYTES,
        maxMemoryBytes: bot.maxMemoryBytes ?? DEFAULT_BOT_MAX_MEMORY_BYTES,
        consolidationTaskId: null,
      },
    },
    null,
    2,
  );
}

export const BOT_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>';

/** Write the bot folder files; failures are swallowed (registry stays the source of truth). */
export async function writeBotFiles(bot: BotRecord): Promise<void> {
  try {
    const root = bot.workspaceRoot;
    await mkdir(`${root}/${BOT_MEMORY_DIRNAME}`, { recursive: true });
    await writeFile(`${root}/${BOT_METADATA_FILENAME}`, botMetadataJson(bot));
    await writeFile(`${root}/${BOT_SOUL_FILENAME}`, bot.soul);
    await writeFile(`${root}/${BOT_MEMORY_FILENAME}`, bot.memory);
    for (const file of bot.memoryFiles) {
      const target = `${root}/${BOT_MEMORY_DIRNAME}/${file.relativePath}`;
      const slash = target.lastIndexOf("/");
      if (slash > 0) {
        try {
          await mkdir(target.slice(0, slash), { recursive: true });
        } catch {}
      }
      await writeFile(target, file.content);
    }
    try {
      await mkdir(root + "/assets", { recursive: true });
      await writeFile(root + "/assets/icon.svg", botIconSvg(bot.title));
    } catch {}
    try {
      let hasGit = true;
      try {
        await readdir(root + "/.git");
      } catch {
        hasGit = false;
      }
      if (!hasGit) {
        await execViaServer({ argv: ["git", "-C", root, "init", "-q"], timeoutMs: 15000 });
        await execViaServer({ argv: ["git", "-C", root, "add", "-A"], timeoutMs: 15000 });
        await execViaServer({
          argv: ["git", "-C", root, "commit", "-q", "-m", "chore(bot): initialize"],
          timeoutMs: 15000,
        });
      }
    } catch {}
  } catch {}
}

export async function deleteBotFiles(bot: BotRecord): Promise<void> {
  // NSH fs/promises has no rm; the bot folder is app-managed under
  // <dataDir>/bots/<slug>, so a guarded shell delete is safe here.
  // The slug charset is restricted at creation (botSlugFromName).
  try {
    const root = botsRootDir();
    if (!bot.workspaceRoot.startsWith(root + "/")) return;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(bot.slug)) return;
    await execViaServer({ argv: ["/bin/zsh", "-lc", `rm -rf -- ${root}/${bot.slug}`], timeoutMs: 10000 });
  } catch {}
}

/** Read SOUL.md / MEMORY.md / memory/*.md back (the agent may have edited them). */
export async function readBotFiles(
  workspaceRoot: string,
): Promise<{ soul: string; memory: string; memoryFiles: BotMemoryFile[] } | null> {
  try {
    const readOr = async (path: string): Promise<string> => {
      try {
        return await readFile(path, "utf8");
      } catch {
        return "";
      }
    };
    const soul = await readOr(`${workspaceRoot}/${BOT_SOUL_FILENAME}`);
    const memory = await readOr(`${workspaceRoot}/${BOT_MEMORY_FILENAME}`);
    const memoryFiles: BotMemoryFile[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      let entries: string[] = [];
      try {
        entries = (await readdir(dir)) as unknown as string[];
      } catch {
        return;
      }
      for (const entry of [...entries].sort()) {
        const rel = prefix ? `${prefix}/${entry}` : entry;
        const full = `${dir}/${entry}`;
        if (entry.endsWith(".md")) {
          const content = await readOr(full);
          memoryFiles.push({ relativePath: rel, content });
        } else {
          await walk(full, rel);
        }
      }
    };
    await walk(`${workspaceRoot}/${BOT_MEMORY_DIRNAME}`, "");
    if (!soul && !memory && memoryFiles.length === 0) return null;
    return { soul, memory, memoryFiles };
  } catch {
    return null;
  }
}
