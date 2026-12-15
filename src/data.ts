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

const TITLE_EXTENDER = /[\uFE00-\uFE0F\u{1F3FB}-\u{1F3FF}\u0300-\u036F\u20D0-\u20FF]/u;

/** Port of shared/String truncate (default 50) with grapheme back-off:
 * the cut moves back so it never splits a combining sequence, ZWJ
 * chain, variation selector or skin-tone modifier. */
export function truncateTitle(text: string, maxLength = 50): string {
  const trimmed = text.trim();
  const characters = Array.from(trimmed);
  if (characters.length <= maxLength) return trimmed;
  let end = Math.trunc(maxLength);
  while (
    end > 0 &&
    (TITLE_EXTENDER.test(characters[end] ?? "") || characters[end] === "\u200d")
  ) {
    end -= 1;
  }
  const prefix = characters.slice(0, end).join("").trimEnd();
  return prefix + "...";
}

function normalizeTitleSeed(value: string): string {
  return value
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFC");
}

export function deriveThreadTitle(
  text: string,
  attachments: readonly ThreadTitleSeedAttachment[] = [],
  fallbackLabels: readonly (string | null | undefined)[] = [],
): string {
  const clean = normalizeTitleSeed(text);
  if (clean) return truncateTitle(clean);
  const images = attachments.filter((a) => (a.mime ?? "").startsWith("image/"));
  if (images.length > 0) {
    return images.length === 1 ? "Attached image" : "Attached images";
  }
  const attachmentName = normalizeTitleSeed(attachments[0]?.name ?? "");
  if (attachmentName) return truncateTitle("File: " + attachmentName);
  for (const label of fallbackLabels) {
    const normalized = normalizeTitleSeed(label ?? "");
    if (normalized) return truncateTitle(normalized);
  }
  return "New thread";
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