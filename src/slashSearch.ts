// Ranked slash/skill search, ported from the original
// packages/shared/src/searchRanking.ts + composerSlashCommandSearch.ts
// + providerSkillSearch.ts (score bases and tie-breakers verbatim).

export function normalizeSearchQuery(
  input: string,
  options?: { trimLeadingPattern?: RegExp },
): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  return options?.trimLeadingPattern
    ? trimmed.replace(options.trimLeadingPattern, "").toLowerCase()
    : trimmed.toLowerCase();
}

export function scoreSubsequenceMatch(
  value: string,
  query: string,
  options?: { ignorePosition?: boolean },
): number | null {
  if (!query) return 0;
  let queryIndex = 0;
  let queryCodePoint = query.codePointAt(0);
  let firstMatchIndex = -1;
  let previousMatchIndex = -1;
  let gapPenalty = 0;
  for (let valueIndex = 0, valueStep = 1; valueIndex < value.length; valueIndex += valueStep) {
    const valueCodePoint = value.codePointAt(valueIndex)!;
    valueStep = valueCodePoint > 0xffff ? 2 : 1;
    if (valueCodePoint !== queryCodePoint) continue;
    if (firstMatchIndex === -1) firstMatchIndex = valueIndex;
    if (previousMatchIndex !== -1) gapPenalty += valueIndex - previousMatchIndex - 1;
    previousMatchIndex = valueIndex + valueStep - 1;
    queryIndex += valueStep;
    if (queryIndex === query.length) {
      const spanPenalty = previousMatchIndex - firstMatchIndex + 1 - query.length;
      if (options?.ignorePosition) return gapPenalty * 3 + spanPenalty;
      const lengthPenalty = Math.min(64, value.length - query.length);
      return firstMatchIndex * 2 + gapPenalty * 3 + spanPenalty + lengthPenalty;
    }
    queryCodePoint = query.codePointAt(queryIndex);
  }
  return null;
}

function lengthPenalty(value: string, query: string): number {
  return Math.min(64, Math.max(0, value.length - query.length));
}

function findBoundaryMatchIndex(
  value: string,
  query: string,
  boundaryMarkers: readonly string[],
): number | null {
  let bestIndex: number | null = null;
  for (const marker of boundaryMarkers) {
    const index = value.indexOf(marker + query);
    if (index === -1) continue;
    const matchIndex = index + marker.length;
    if (bestIndex === null || matchIndex < bestIndex) bestIndex = matchIndex;
  }
  return bestIndex;
}

export function scoreQueryMatch(input: {
  value: string;
  query: string;
  exactBase: number;
  prefixBase?: number;
  boundaryBase?: number;
  includesBase?: number;
  fuzzyBase?: number;
  boundaryMarkers?: readonly string[];
  ignorePosition?: boolean;
}): number | null {
  const { value, query } = input;
  const ignorePosition = input.ignorePosition === true;
  const penalty = ignorePosition ? 0 : lengthPenalty(value, query);
  if (!value || !query) return null;
  if (value === query) return input.exactBase;
  if (input.prefixBase !== undefined && value.startsWith(query)) {
    return input.prefixBase + penalty;
  }
  if (input.boundaryBase !== undefined) {
    const boundaryIndex = findBoundaryMatchIndex(
      value,
      query,
      input.boundaryMarkers ?? [" ", "-", "_", "/"],
    );
    if (boundaryIndex !== null) {
      return input.boundaryBase + (ignorePosition ? 0 : boundaryIndex * 2) + penalty;
    }
  }
  if (input.includesBase !== undefined) {
    const includesIndex = value.indexOf(query);
    if (includesIndex !== -1) {
      return input.includesBase + (ignorePosition ? 0 : includesIndex * 2) + penalty;
    }
  }
  if (input.fuzzyBase !== undefined) {
    const fuzzyScore = scoreSubsequenceMatch(value, query, { ignorePosition });
    if (fuzzyScore !== null) return input.fuzzyBase + fuzzyScore;
  }
  return null;
}

export interface RankedSearchResult<T> {
  item: T;
  score: number;
  tieBreaker: string;
}

function compareRankedSearchResults<T>(left: RankedSearchResult<T>, right: RankedSearchResult<T>): number {
  const scoreDelta = left.score - right.score;
  if (scoreDelta !== 0) return scoreDelta;
  return left.tieBreaker.localeCompare(right.tieBreaker);
}

function findInsertionIndex<T>(rankedEntries: RankedSearchResult<T>[], candidate: RankedSearchResult<T>): number {
  let low = 0;
  let high = rankedEntries.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const current = rankedEntries[middle];
    if (!current) break;
    if (compareRankedSearchResults(candidate, current) < 0) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function insertRankedSearchResult<T>(
  rankedEntries: RankedSearchResult<T>[],
  candidate: RankedSearchResult<T>,
  limit: number,
): void {
  if (limit <= 0) return;
  const insertionIndex = findInsertionIndex(rankedEntries, candidate);
  if (rankedEntries.length < limit) {
    rankedEntries.splice(insertionIndex, 0, candidate);
    return;
  }
  if (insertionIndex >= limit) return;
  rankedEntries.splice(insertionIndex, 0, candidate);
  rankedEntries.pop();
}

export interface SlashSkillLike {
  id: string;
  name: string;
  description?: string;
  scope?: string;
}

function skillSearchText(v: string | undefined): string {
  return (v ?? "").normalize("NFC").toLowerCase();
}

export function scoreProviderSkill(skill: SlashSkillLike, rawQuery: string): number | null {
  const query = skillSearchText(rawQuery);
  const normalizedName = skillSearchText(skill.name);
  const normalizedLabel = skillSearchText(skill.name);
  const normalizedShortDescription = skillSearchText(skill.description);
  const normalizedDescription = normalizedShortDescription;
  const normalizedScope = skillSearchText(skill.scope);
  const scores = [
    scoreQueryMatch({
      value: normalizedName,
      query,
      exactBase: 0,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      fuzzyBase: 100,
      boundaryMarkers: ["-", "_", "/"],
    }),
    scoreQueryMatch({
      value: normalizedLabel,
      query,
      exactBase: 1,
      prefixBase: 3,
      boundaryBase: 5,
      includesBase: 7,
      fuzzyBase: 110,
    }),
    scoreQueryMatch({
      value: normalizedShortDescription,
      query,
      exactBase: 20,
      prefixBase: 22,
      boundaryBase: 24,
      includesBase: 26,
    }),
    scoreQueryMatch({
      value: normalizedDescription,
      query,
      exactBase: 30,
      prefixBase: 32,
      boundaryBase: 34,
      includesBase: 36,
    }),
    scoreQueryMatch({
      value: normalizedScope,
      query,
      exactBase: 40,
      prefixBase: 42,
      boundaryBase: 44,
      includesBase: 46,
    }),
  ].filter((s): s is number => s !== null);
  return scores.length ? Math.min(...scores) : null;
}

export type SlashRankItem<T> =
  | { kind: "builtin"; command: string; item: T }
  | { kind: "provider"; name: string; description?: string; item: T }
  | { kind: "skill"; skill: SlashSkillLike; item: T };

function scoreSlashRankItem<T>(entry: SlashRankItem<T>, query: string): number | null {
  if (entry.kind === "skill") {
    if (query === "skill") return 0;
    const skillQuery = query.startsWith("skill:") ? query.slice("skill:".length) : query;
    const skillScore = skillQuery ? scoreProviderSkill(entry.skill, skillQuery) : 0;
    if (skillScore !== null) return skillScore;
    return "skill".startsWith(query) ? Number.MAX_SAFE_INTEGER : null;
  }
  const primaryValue =
    entry.kind === "builtin" ? entry.command.toLowerCase() : entry.name.normalize("NFC").toLowerCase();
  const description = (entry.kind === "provider" ? (entry.description ?? "") : "").normalize("NFC").toLowerCase();
  const commandQuery = query.normalize("NFC");
  const scores = [
    scoreQueryMatch({
      value: primaryValue,
      query: commandQuery,
      exactBase: 0,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      fuzzyBase: 100,
      boundaryMarkers: ["-", "_", "/"],
    }),
    scoreQueryMatch({
      value: description,
      query: commandQuery,
      exactBase: 20,
      prefixBase: 22,
      boundaryBase: 24,
      includesBase: 26,
    }),
  ].filter((s): s is number => s !== null);
  return scores.length ? Math.min(...scores) : null;
}

export function searchSlashRankItems<T>(items: SlashRankItem<T>[], query: string): T[] {
  const normalizedQuery = normalizeSearchQuery(query, { trimLeadingPattern: /^\/+$/ });
  if (!normalizedQuery) return items.map((e) => e.item);
  const ranked: Array<RankedSearchResult<T>> = [];
  for (const entry of items) {
    const score = scoreSlashRankItem(entry, normalizedQuery);
    if (score === null) continue;
    insertRankedSearchResult(
      ranked,
      {
        item: entry.item,
        score,
        tieBreaker:
          entry.kind === "builtin"
            ? "0\u0000" + entry.command
            : entry.kind === "provider"
              ? "1\u0000" + entry.name
              : "2\u0000" + entry.skill.name,
      },
      Number.POSITIVE_INFINITY,
    );
  }
  return ranked.map((r) => r.item);
}
