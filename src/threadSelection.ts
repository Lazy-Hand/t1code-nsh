// Sidebar thread selection (original threadSelectionStore.ts): Cmd-click
// toggles a row in the selection (taking the open thread with the first
// one), Shift-click selects the range from the anchor, and the row menus act
// on the whole selection.
import { signal } from "nsh";

export const bulkSelectedIds = signal<ReadonlySet<string>>(new Set<string>());
export const bulkAnchorId = signal<string | null>(null);

export function toggleBulkSelection(threadId: string, openThreadId: string | null): void {
  const next = new Set(bulkSelectedIds());
  if (next.size === 0 && openThreadId !== null && openThreadId !== threadId) {
    next.add(openThreadId);
    next.add(threadId);
  } else if (next.has(threadId)) {
    next.delete(threadId);
  } else {
    next.add(threadId);
  }
  const anchor = bulkAnchorId();
  bulkSelectedIds.set(next);
  bulkAnchorId.set(next.has(threadId) ? threadId : anchor === threadId ? null : anchor);
}

export function rangeBulkSelection(
  threadId: string,
  orderedIds: readonly string[],
  openThreadId: string | null,
): void {
  const current = bulkSelectedIds();
  const anchor = current.size === 0 ? openThreadId : bulkAnchorId();
  const next = new Set(current);
  if (anchor === null) {
    next.add(threadId);
    bulkSelectedIds.set(next);
    bulkAnchorId.set(threadId);
    return;
  }
  const from = orderedIds.indexOf(anchor);
  const to = orderedIds.indexOf(threadId);
  if (from === -1 || to === -1) {
    next.add(threadId);
    bulkSelectedIds.set(next);
    bulkAnchorId.set(threadId);
    return;
  }
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  for (let i = start; i <= end; i++) {
    const id = orderedIds[i];
    if (id !== undefined) next.add(id);
  }
  bulkSelectedIds.set(next);
  bulkAnchorId.set(anchor);
}

export function clearBulkSelection(): void {
  if (bulkSelectedIds().size === 0 && bulkAnchorId() === null) return;
  bulkSelectedIds.set(new Set<string>());
  bulkAnchorId.set(null);
}

export function isBulkSelected(threadId: string): boolean {
  return bulkSelectedIds().has(threadId);
}

export function bulkSelectionList(): string[] {
  return [...bulkSelectedIds()];
}

/** The rows a row action applies to: the selection when it holds this row. */
export function bulkTargetsFor(threadId: string): string[] {
  return isBulkSelected(threadId) ? bulkSelectionList() : [threadId];
}
