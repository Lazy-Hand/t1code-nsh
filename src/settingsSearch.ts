import { signal } from "nsh";

// Settings search ranking ported from the original
// apps/web/src/components/settings/settingsSearch.ts
// (normalizeSearchText, titleMatchRank, searchSettings token/rank/sort
// rules) plus the search-target reveal signal (original
// settingsLayout.tsx SettingsSearchTarget: scroll to the row, pulse
// it, then clear the target).

export interface SettingsSearchItem {
  id: string;
  section: string;
  title: string;
  targetId?: string;
  searchTerms?: string[];
  secondary?: boolean;
  scope?: string;
  macOnly?: boolean;
  windowsOnly?: boolean;
  desktopOnly?: boolean;
  environmentOnly?: boolean;
  secretProvidersOnly?: boolean;
  mcpGatewayOnly?: boolean;
  providerSettingsOnly?: boolean;
  cloudOnly?: boolean;
  localEnvironmentOnly?: boolean;
  primaryEnvironmentOnly?: boolean;
  requiresThreadAutoSettlement?: boolean;
}

/** Original normalizeSearchText (lib/utils.ts) verbatim. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(new RegExp("[" + String.fromCharCode(92) + "u0300-" + String.fromCharCode(92) + "u036f]", "g"), "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleMatchRank(title: string, query: string, queryTokens: string[]): number {
  if (title === query) return 5;
  if (title.startsWith(query)) return 4;
  if (title.includes(query)) return 3;
  return queryTokens.every((token) => title.includes(token)) ? 2 : 0;
}

export interface SettingsSearchAvailabilityLike {
  secretProvidersOnlyAvailable?: boolean;
  mcpGatewayAvailable?: boolean;
}

export function filterSettingsSearchItems(
  items: SettingsSearchItem[],
  availability: SettingsSearchAvailabilityLike,
): SettingsSearchItem[] {
  return items.filter(
    (item) =>
      (!item.secretProvidersOnly || availability.secretProvidersOnlyAvailable === true) &&
      (!item.mcpGatewayOnly || availability.mcpGatewayAvailable === true),
  );
}

/**
 * Original searchSettings: every query token must appear in some
 * field (title, displayed title, section label, displayed section
 * label, nav label, or a search term); rank by best title match,
 * non-secondary first, then original index order.
 * sectionLabel/navLabel map a section id to its English label;
 * translate maps a message string to its displayed form.
 */
export function searchSettingsItems(
  query: string,
  items: SettingsSearchItem[],
  translate: (message: string) => string,
  sectionLabel: (section: string) => string,
  navLabel?: (section: string) => string,
): SettingsSearchItem[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];
  const queryTokens = normalizedQuery.split(" ");
  const ranked: { item: SettingsSearchItem; index: number; rank: number }[] = [];
  items.forEach((item, index) => {
    const title = normalizeSearchText(item.title);
    const displayedTitle = normalizeSearchText(translate(item.title));
    const section = sectionLabel(item.section);
    const displayedSection = translate(section);
    const nav = navLabel ? navLabel(item.section) : section;
    const displayedNav = translate(nav);
    const fields = [
      title,
      normalizeSearchText(section),
      displayedTitle,
      normalizeSearchText(displayedSection),
      normalizeSearchText(displayedNav),
      ...(item.searchTerms ?? []).map((term) => normalizeSearchText(term)),
    ];
    if (!queryTokens.every((token) => fields.some((field) => field.includes(token)))) return;
    const rank = Math.max(
      titleMatchRank(title, normalizedQuery, queryTokens),
      titleMatchRank(displayedTitle, normalizedQuery, queryTokens),
      fields.some((field) => field.includes(normalizedQuery)) ? 1 : 0,
    );
    ranked.push({ item, index, rank });
  });
  ranked.sort(
    (left, right) =>
      Number(left.item.secondary ?? false) - Number(right.item.secondary ?? false) ||
      right.rank - left.rank ||
      left.index - right.index,
  );
  return ranked.map((entry) => entry.item);
}

export interface SettingsSearchTarget {
  id: string;
  title: string;
  nonce: number;
}

/**
 * Pending reveal target set when a search result is picked
 * (original: hash targetId + settingsTargetHighlight). Rows whose
 * label matches title (or whose searchId matches id) reveal
 * themselves while this is set.
 */
export const settingsSearchTarget = signal<SettingsSearchTarget | null>(null);

let targetNonce = 0;
export function revealSettingsSearchTarget(id: string, title: string): void {
  settingsSearchTarget.set({ id, title, nonce: ++targetNonce });
}

export function clearSettingsSearchTarget(nonce: number): void {
  if (settingsSearchTarget()?.nonce === nonce) settingsSearchTarget.set(null);
}

/** Advanced typography rows only exist with separate fonts on
 * (original ADVANCED_TYPOGRAPHY_TARGET_IDS + revealSettingsSearchTarget). */
export const ADVANCED_TYPOGRAPHY_TARGET_IDS: ReadonlySet<string> = new Set([
  "prompt-font",
  "terminal-font",
]);
