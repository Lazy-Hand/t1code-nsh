// Bots: file-based persistent personas, ported from the original
// (packages/contracts/src/bot.ts, apps/server/src/bots/botTemplates.ts,
// BotService.ts, bots UI). A bot is a folder under <dataDir>/bots/<slug>
// holding .t3-bot.json, SOUL.md, MEMORY.md and memory/*.md archive notes,
// plus a home thread whose agent works in that folder with the persona
// context injected on every turn.
import { mkdir, readFile, readdir, writeFile } from "fs/promises";
import { run } from "process";
import { homedir } from "os";
import type { BotMemoryFile, BotRecord } from "./persistence";

export const DEFAULT_BOT_MAX_SOUL_BYTES = 8192;
export const DEFAULT_BOT_MAX_MEMORY_BYTES = 8192;
export const MAX_BOT_ARCHIVE_FILES_IN_PROMPT = 50;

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

export function buildBotContextBlock(bot: {
  slug: string;
  title: string;
  purpose: string;
  soul: string;
  memory: string;
  memoryFiles: readonly BotMemoryFile[];
}): string {
  const soul = truncateUtf8(
    escapeBotPayloadText(quoteSlashCommands(bot.soul.trim())),
    DEFAULT_BOT_MAX_SOUL_BYTES,
  );
  const memory = truncateUtf8(
    escapeBotPayloadText(quoteSlashCommands(bot.memory.trim())),
    DEFAULT_BOT_MAX_MEMORY_BYTES,
  );
  const purpose = escapeBotPayloadText(quoteSlashCommands(bot.purpose.trim()));
  const archiveListing = formatArchiveListing(bot.memoryFiles.map((f) => f.relativePath));
  const identitySection = [
    `<bot_identity slug="${escapeXml(bot.slug)}" title="${escapeXml(bot.title)}">`,
    ...(purpose ? [`Purpose: ${purpose}`, ""] : []),
    soul.text || "(SOUL.md is empty.)",
    ...(soul.truncated
      ? ["\n[SOUL.md truncated at byte limit; read SOUL.md directly if needed.]"]
      : []),
    "</bot_identity>",
  ].join("\n");
  const memorySection = [
    "<bot_memory>",
    memory.text || "(MEMORY.md is empty.)",
    ...(memory.truncated
      ? [
          "\n[MEMORY.md truncated at byte limit; read MEMORY.md directly and archive older entries to memory/*.md.]",
        ]
      : []),
    "",
    "Available archive files in workspace:",
    archiveListing,
    "</bot_memory>",
  ].join("\n");
  const protocolSection = [
    "<bot_memory_protocol>",
    `- Your workspace directory IS your persistent persona & memory folder (\`${BOT_SOUL_FILENAME}\`, \`${BOT_MEMORY_FILENAME}\`, \`${BOT_MEMORY_DIRNAME}/\`).`,
    `- When the user asks you to remember something or establishes a lasting preference/decision, update \`${BOT_MEMORY_FILENAME}\` directly.`,
    `- Keep \`${BOT_MEMORY_FILENAME}\` concise and high-signal (under ${DEFAULT_BOT_MAX_MEMORY_BYTES} bytes). Put detailed logs or topic docs in \`${BOT_MEMORY_DIRNAME}/<topic>.md\` and index them in \`${BOT_MEMORY_FILENAME}\`.`,
    `- When asked about past work not covered in \`${BOT_MEMORY_FILENAME}\`, check the files listed under \`${BOT_MEMORY_DIRNAME}/\` before saying you don't know.`,
    "</bot_memory_protocol>",
  ].join("\n");
  return [identitySection, memorySection, protocolSection].join("\n\n");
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
        maxSoulBytes: DEFAULT_BOT_MAX_SOUL_BYTES,
        maxMemoryBytes: DEFAULT_BOT_MAX_MEMORY_BYTES,
        consolidationTaskId: null,
      },
    },
    null,
    2,
  );
}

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
    await run("/bin/zsh", ["-lc", `rm -rf -- ${root}/${bot.slug}`], { timeoutMs: 10000 });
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
