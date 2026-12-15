// Palette search folding + ranking, ported in subset from the original
// packages/shared/src/paletteSearch.ts (foldCharacter/foldInPlace/
// foldWords/foldSearchQuery semantics; scoring tiers mirror the original
// quality classes — exact > phrase > whole-word > prefix > subsequence —
// without its accent-index phrase machinery or recency boosting, which
// are recorded deviations; a single typo per word is tolerated).

export interface SearchRange {
  start: number;
  end: number;
}

export const RECENT_THREAD_LIMIT = 12;
export const PALETTE_THREAD_LIMIT = 20;
export const PALETTE_MESSAGE_LIMIT = 10;

const COMBINING_MARKS = /[̀-ͯ]/g;
const STROKE_LETTERS: Record<string, string> = {
  "ł": "l",
  "ø": "o",
  "đ": "d",
  "ð": "d",
  "ħ": "h",
  "ı": "i",
};

export function foldCharacter(character: string): string {
  return character
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace("ς", "σ")
    .replace(/[‘’]/g, "'")
    .replace(/[łøđðħı]/g, (letter) => STROKE_LETTERS[letter] ?? letter);
}

/** One UTF-16 unit at a time, so offsets still read from the source text. */
export function foldInPlace(text: string): string {
  return text
    .replace(/[-￿]/g, (character) => {
      const folded = foldCharacter(character);
      return folded.length === 1 ? folded : character;
    })
    .toLowerCase();
}

export function foldWords(text: string): string {
  return foldInPlace(text.normalize("NFC"))
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .join(" ");
}

const QUOTE_OR_SPACE = /["'“”‘’\s]/;
const DOUBLE_QUOTE = /["“”]/;

function unwrapQuery(query: string): string {
  let start = 0;
  let end = query.length;
  while (start < end && QUOTE_OR_SPACE.test(query[start]!)) start++;
  while (end > start && QUOTE_OR_SPACE.test(query[end - 1]!)) end--;
  return query.slice(start, end);
}

function isExactQuery(query: string): boolean {
  const trimmed = query.trim();
  return trimmed.length > 2 && DOUBLE_QUOTE.test(trimmed[0]!) && DOUBLE_QUOTE.test(trimmed.at(-1)!);
}

/** Folded, whitespace-collapsed query; exact (double-quoted) queries keep their quotes. */
export function foldSearchQuery(query: string): string {
  const words = foldWords(unwrapQuery(query));
  return words.length > 0 && isExactQuery(query) ? '"' + words + '"' : words;
}

function isAlphanumeric(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch);
}

function wordStartsOf(folded: string): boolean[] {
  const starts: boolean[] = [];
  for (let i = 0; i < folded.length; i++) {
    starts.push(i === 0 || !isAlphanumeric(folded[i - 1]!));
  }
  return starts;
}

export interface PaletteLabelMatch {
  score: number;
  ranges: SearchRange[];
}

/** Numbers never match with a typo (original: pull request numbers must
 * stay distinct); a word with digits ("t3code") still may. */
function isAllDigits(token: string): boolean {
  return /^[0-9]+$/.test(token);
}

/** One insertion, deletion or substitution apart (original typo pass). */
function withinOneEdit(query: string, candidate: string): boolean {
  if (query === candidate) return true;
  const [shorter, longer] =
    query.length <= candidate.length ? [query, candidate] : [candidate, query];
  if (longer.length - shorter.length > 1) return false;
  let i = 0;
  while (i < shorter.length && shorter[i] === longer[i]) i++;
  if (shorter.length === longer.length) {
    return shorter.slice(i + 1) === longer.slice(i + 1);
  }
  return shorter.slice(i) === longer.slice(i + 1);
}

/**
 * Typo tier (original matchToken's typo pass): a single mistyped letter at
 * a word start, keeping the first letter, unless the token is all digits.
 */
function typoMatch(
  phrase: string,
  folded: string,
  starts: boolean[],
): PaletteLabelMatch | null {
  const token = phrase.trim();
  if (token.length < 3 || token.includes(" ") || isAllDigits(token)) return null;
  for (let i = 0; i < folded.length; i++) {
    if (!starts[i]) continue;
    for (const len of [token.length - 1, token.length, token.length + 1]) {
      if (len < 2 || i + len > folded.length) continue;
      const candidate = folded.slice(i, i + len);
      if (candidate[0] !== token[0]) continue;
      if (withinOneEdit(token, candidate)) {
        return { score: 55, ranges: [{ start: i, end: i + len }] };
      }
    }
  }
  return null;
}

function subsequenceMatch(phrase: string, folded: string): PaletteLabelMatch | null {
  const needle = phrase.replace(/\s+/g, "");
  if (!needle) return null;
  const ranges: SearchRange[] = [];
  let pos = 0;
  for (const ch of needle) {
    const idx = folded.indexOf(ch, pos);
    if (idx < 0) return null;
    ranges.push({ start: idx, end: idx + ch.length });
    pos = idx + ch.length;
  }
  return { score: 45, ranges };
}

/**
 * Score one label against a folded query. Tiers: whole-name exact (100),
 * quoted/phrase substring (85 at a word start, else 75), all words whole
 * (70), all words present (65), word-prefix (60), subsequence (45).
 */
export function scorePaletteLabel(foldedQuery: string, label: string): PaletteLabelMatch | null {
  if (!foldedQuery) return null;
  const folded = foldInPlace(label);
  const starts = wordStartsOf(folded);
  const quoted =
    foldedQuery.length > 2 && foldedQuery[0] === '"' && foldedQuery.endsWith('"');
  const phrase = quoted ? foldedQuery.slice(1, -1) : foldedQuery;
  if (folded === phrase) {
    return { score: 100, ranges: [{ start: 0, end: folded.length }] };
  }
  const phraseIdx = folded.indexOf(phrase);
  if (phraseIdx >= 0) {
    const endIdx = phraseIdx + phrase.length;
    const wholeWord = endIdx >= folded.length || !isAlphanumeric(folded[endIdx]!);
    return {
      score: starts[phraseIdx] ? (wholeWord ? 85 : 60) : 50,
      ranges: [{ start: phraseIdx, end: endIdx }],
    };
  }
  if (quoted) return null;
  const words = phrase.split(" ").filter(Boolean);
  const wordRanges: SearchRange[] = [];
  let allWhole = words.length > 0;
  let allPresent = words.length > 0;
  for (const word of words) {
    let found: SearchRange | null = null;
    let whole: SearchRange | null = null;
    let from = 0;
    for (;;) {
      const idx = folded.indexOf(word, from);
      if (idx < 0) break;
      if (!found) found = { start: idx, end: idx + word.length };
      const beforeOk = idx === 0 || starts[idx];
      const afterIdx = idx + word.length;
      const afterOk = afterIdx >= folded.length || !isAlphanumeric(folded[afterIdx]!);
      if (beforeOk && afterOk) {
        whole = { start: idx, end: afterIdx };
        break;
      }
      from = idx + 1;
    }
    if (!found) {
      allPresent = false;
      allWhole = false;
      return typoMatch(phrase, folded, starts) ?? subsequenceMatch(phrase, folded);
    }
    if (whole) wordRanges.push(whole);
    else {
      allWhole = false;
      wordRanges.push(found);
    }
  }
  if (allWhole) return { score: 70, ranges: wordRanges };
  if (allPresent) return { score: 65, ranges: wordRanges };
  for (const word of words) {
    if (word.length < 2) continue;
    for (let i = 0; i < folded.length; i++) {
      if (starts[i] && folded.startsWith(word, i)) {
        return { score: 60, ranges: [{ start: i, end: i + word.length }] };
      }
    }
  }
  return typoMatch(phrase, folded, starts) ?? subsequenceMatch(phrase, folded);
}

/** Score-filter + stable sort by descending score, keeping the match ranges. */
export function rankPaletteItems<T>(
  items: readonly T[],
  foldedQuery: string,
  labelOf: (item: T) => string,
): { item: T; score: number; ranges: SearchRange[] }[] {
  const scored: { item: T; score: number; ranges: SearchRange[]; order: number }[] = [];
  items.forEach((item, order) => {
    const match = scorePaletteLabel(foldedQuery, labelOf(item));
    if (match) scored.push({ item, score: match.score, ranges: match.ranges, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map(({ item, score, ranges }) => ({ item, score, ranges }));
}

/**
 * Where "No project" goes among the new-thread picker's real projects
 * (original CommandPalette.logic newThreadNoProjectIndex): at the scratch
 * project's own place when it is pinned or preferred, else after the pinned
 * projects and the first unpinned one.
 */
export function newThreadNoProjectIndex(
  entries: ReadonlyArray<{
    readonly isScratch: boolean;
    readonly pinned: boolean;
    readonly isPreferred: boolean;
  }>,
): number {
  const projects = entries.filter((entry) => !entry.isScratch);
  const scratchAt = entries.findIndex((entry) => entry.isScratch);
  const scratch = entries[scratchAt];
  if (scratch && (scratch.pinned || scratch.isPreferred)) {
    return entries.slice(0, scratchAt).filter((entry) => !entry.isScratch).length;
  }
  const pinnedCount = projects.filter((entry) => entry.pinned).length;
  return Math.min(pinnedCount + 1, projects.length);
}
