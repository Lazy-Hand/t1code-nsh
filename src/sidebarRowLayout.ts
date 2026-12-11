/**
 * Sidebar thread-row layout, ported from the original
 * packages/client-runtime/src/threadRowLayout.ts (ids are stored in
 * client settings, so never rename one). Stored form: Record<line,
 * "id"|"id:form"[]> plus "keep" for kept lines; a layout equal to the
 * default stores as {} so later default changes still reach it.
 */
import type { TranslationKey } from "./i18n";

export const SIDEBAR_ROW_LINES = ["top", "middle", "bottom", "hidden"] as const;
export type SidebarRowLine = (typeof SIDEBAR_ROW_LINES)[number];

export const SIDEBAR_ROW_ITEMS = [
  { id: "title", label: "Thread title" },
  { id: "projectIcon", label: "Project icon" },
  { id: "projectName", label: "Project name" },
  { id: "environment", label: "Environment" },
  { id: "branch", label: "Branch and worktree" },
  { id: "terminals", label: "Running terminals" },
  { id: "pullRequest", label: "Pull request" },
  { id: "issues", label: "Linked issues" },
  { id: "agents", label: "Provider" },
  { id: "subagents", label: "Running subagents" },
  { id: "time", label: "Time and status" },
  { id: "spacer", label: "Spacer" },
] as const satisfies ReadonlyArray<{ id: string; label: TranslationKey }>;

export type SidebarRowItemId = (typeof SIDEBAR_ROW_ITEMS)[number]["id"];
export type SidebarRowItemForm = "wide" | "compact" | "truncate" | "wrap";

export const SIDEBAR_ROW_ITEM_FORMS: Partial<
  Record<SidebarRowItemId, ReadonlyArray<SidebarRowItemForm>>
> = {
  environment: ["wide", "compact"],
  branch: ["wide", "compact"],
  title: ["truncate", "wrap"],
};

export function sidebarRowItemForms(id: SidebarRowItemId): ReadonlyArray<SidebarRowItemForm> {
  return SIDEBAR_ROW_ITEM_FORMS[id] ?? [];
}

export interface SidebarRowToken {
  readonly id: SidebarRowItemId;
  readonly form: SidebarRowItemForm | null;
  readonly key: string;
}

export type SidebarRowCollapsibleLine = "middle" | "bottom";

export type SidebarRowLayout = Readonly<
  Record<SidebarRowLine, ReadonlyArray<SidebarRowToken>>
> & {
  readonly keepLines: ReadonlyArray<SidebarRowCollapsibleLine>;
};

export type StoredSidebarRowLayout = Readonly<Record<string, ReadonlyArray<string>>>;
type DefaultStoredLayout = Readonly<Record<SidebarRowLine, ReadonlyArray<string>>> & {
  readonly keep?: ReadonlyArray<SidebarRowCollapsibleLine>;
};

const DEFAULT_STORED_LAYOUT: DefaultStoredLayout = {
  top: ["projectIcon", "projectName", "spacer", "time"],
  middle: ["title"],
  bottom: ["environment:wide", "spacer", "terminals", "subagents", "pullRequest", "issues", "agents"],
  hidden: ["branch:wide"],
};

const ITEM_IDS = new Set<string>(SIDEBAR_ROW_ITEMS.map((item) => item.id));

function parseToken(stored: string): Omit<SidebarRowToken, "key"> | null {
  const [id, form] = stored.split(":");
  if (id === undefined || !ITEM_IDS.has(id)) return null;
  const forms = SIDEBAR_ROW_ITEM_FORMS[id as SidebarRowItemId];
  return {
    id: id as SidebarRowItemId,
    form: forms ? (forms.find((candidate) => candidate === form) ?? forms[0] ?? null) : null,
  };
}

type MutableLayout = Record<SidebarRowLine, SidebarRowToken[]> & {
  keepLines: ReadonlyArray<SidebarRowCollapsibleLine>;
};

export function resolveSidebarRowLayout(
  stored: StoredSidebarRowLayout,
  defaults: DefaultStoredLayout = DEFAULT_STORED_LAYOUT,
): SidebarRowLayout {
  const placed = new Set<string>();
  let spacers = 0;
  const layout: MutableLayout = { top: [], middle: [], bottom: [], hidden: [], keepLines: [] };
  const place = (line: SidebarRowLine, token: Omit<SidebarRowToken, "key">) => {
    if (token.id === "spacer") {
      if (line !== "hidden") layout[line].push({ ...token, key: `spacer-${spacers++}` });
      return;
    }
    if (placed.has(token.id)) return;
    placed.add(token.id);
    layout[token.id === "title" && line === "hidden" ? "middle" : line].push({
      ...token,
      key: token.id,
    });
  };
  const hasStored = SIDEBAR_ROW_LINES.some((line) => (stored[line]?.length ?? 0) > 0);
  const keep = hasStored ? stored.keep : defaults.keep;
  layout.keepLines = keep?.some((line) => line === "middle" || line === "bottom")
    ? ["middle", "bottom"]
    : [];
  for (const line of SIDEBAR_ROW_LINES) {
    for (const value of (hasStored ? stored[line] : defaults[line]) ?? []) {
      const token = parseToken(value);
      if (token) place(line, token);
    }
  }
  for (const line of SIDEBAR_ROW_LINES) {
    for (const value of defaults[line]) {
      const token = parseToken(value);
      if (token && token.id !== "spacer") place(line, token);
    }
  }
  return layout;
}

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveSidebarRowLayout({});

function storedLines(layout: SidebarRowLayout): Record<SidebarRowLine | "keep", string[]> {
  return {
    ...(Object.fromEntries(
      SIDEBAR_ROW_LINES.map((line) => [
        line,
        layout[line].map((token) => (token.form ? `${token.id}:${token.form}` : token.id)),
      ]),
    ) as Record<SidebarRowLine, string[]>),
    keep: [...layout.keepLines],
  };
}

export function isDefaultSidebarRowLayout(
  layout: SidebarRowLayout,
  defaults: DefaultStoredLayout = DEFAULT_STORED_LAYOUT,
) {
  const stored = storedLines(layout);
  const expected = storedLines(resolveSidebarRowLayout({}, defaults));
  return (
    stored.keep.join() === expected.keep.join() &&
    SIDEBAR_ROW_LINES.every((line) => stored[line].join() === expected[line].join())
  );
}

export function storedSidebarRowLayout(
  layout: SidebarRowLayout,
  defaults: DefaultStoredLayout = DEFAULT_STORED_LAYOUT,
): StoredSidebarRowLayout {
  return isDefaultSidebarRowLayout(layout, defaults) ? {} : storedLines(layout);
}

export function findSidebarRowToken(layout: SidebarRowLayout, key: string) {
  for (const line of SIDEBAR_ROW_LINES) {
    const index = layout[line].findIndex((token) => token.key === key);
    const token = layout[line][index];
    if (token) return { line, index, token };
  }
  return null;
}

function mapLines(
  layout: SidebarRowLayout,
  map: (tokens: ReadonlyArray<SidebarRowToken>) => SidebarRowToken[],
): MutableLayout {
  return {
    ...(Object.fromEntries(SIDEBAR_ROW_LINES.map((line) => [line, map(layout[line])])) as Record<
      SidebarRowLine,
      SidebarRowToken[]
    >),
    keepLines: layout.keepLines,
  };
}

function withoutToken(layout: SidebarRowLayout, key: string) {
  return mapLines(layout, (tokens) => tokens.filter((token) => token.key !== key));
}

export function moveSidebarRowToken(
  layout: SidebarRowLayout,
  key: string,
  line: SidebarRowLine,
  index: number,
): SidebarRowLayout {
  const found = findSidebarRowToken(layout, key);
  if (!found || (found.token.id === "title" && line === "hidden")) return layout;
  const next = withoutToken(layout, key);
  if (found.token.id === "spacer" && line === "hidden") return next;
  next[line].splice(Math.max(0, Math.min(index, next[line].length)), 0, found.token);
  return next;
}

export function setSidebarRowTokenForm(
  layout: SidebarRowLayout,
  key: string,
  form: SidebarRowItemForm,
): SidebarRowLayout {
  return mapLines(layout, (tokens) =>
    tokens.map((token) =>
      token.key === key && sidebarRowItemForms(token.id).includes(form)
        ? { ...token, form }
        : token,
    ),
  );
}

export function setSidebarRowLineKept(
  layout: SidebarRowLayout,
  line: SidebarRowCollapsibleLine,
  kept: boolean,
): SidebarRowLayout {
  const others = layout.keepLines.filter((candidate) => candidate !== line);
  return { ...layout, keepLines: kept ? [...others, line] : others };
}

export function insertSidebarRowSpacer(
  layout: SidebarRowLayout,
  line: Exclude<SidebarRowLine, "hidden">,
  index: number,
): { layout: SidebarRowLayout; key: string } {
  const used = new Set(SIDEBAR_ROW_LINES.flatMap((name) => layout[name].map((t) => t.key)));
  let n = 0;
  while (used.has(`spacer-${n}`)) n++;
  const key = `spacer-${n}`;
  const next = withoutToken(layout, key);
  next[line].splice(Math.max(0, Math.min(index, next[line].length)), 0, {
    id: "spacer",
    form: null,
    key,
  });
  return { layout: next, key };
}

export type SidebarRowVisibleLine = Exclude<SidebarRowLine, "hidden">;

export function resolveSidebarRowLines(input: {
  readonly lines: Readonly<Record<SidebarRowVisibleLine, ReadonlyArray<SidebarRowToken>>>;
  readonly titleLine: SidebarRowVisibleLine;
  readonly keepLines: ReadonlyArray<SidebarRowCollapsibleLine>;
  readonly hasContent: (token: SidebarRowToken) => boolean;
}): Record<SidebarRowVisibleLine, ReadonlyArray<SidebarRowToken> | null> {
  const folds = (line: SidebarRowVisibleLine) => {
    const tokens = input.lines[line];
    const kept = line !== "top" && input.keepLines.includes(line) && tokens.length > 0;
    return (
      line !== "top" &&
      line !== input.titleLine &&
      !kept &&
      !tokens.some(
        (token) => token.id !== "agents" && token.id !== "spacer" && input.hasContent(token),
      )
    );
  };
  const folded = (["middle", "bottom"] as const).filter(folds);
  const foldedAgents = folded.flatMap((line) =>
    input.lines[line].filter((token) => token.id === "agents"),
  );
  const resolve = (line: SidebarRowVisibleLine) =>
    folded.includes(line as SidebarRowCollapsibleLine)
      ? null
      : line === input.titleLine
        ? [...input.lines[line], ...foldedAgents]
        : input.lines[line];
  return { top: resolve("top"), middle: resolve("middle"), bottom: resolve("bottom") };
}
