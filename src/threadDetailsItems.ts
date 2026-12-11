/**
 * Thread details card items, ported from the original
 * apps/web/src/components/chat/threadDetailsItems.ts. Ids are stored
 * in client settings, so never rename one. Only deviations from the
 * default are stored. NSH has no legacy threadDetailsUsageEnabled
 * flag, so usage/context keep their item defaults (off).
 */
import type { TranslationKey } from "./i18n";

export const THREAD_DETAILS_ITEMS = [
  { id: "environment", label: "Environment and worktree", defaultVisible: true },
  { id: "openIn", label: "Open in editor", defaultVisible: true },
  { id: "scripts", label: "Project scripts", defaultVisible: true },
  { id: "branch", label: "Branch and pull request", defaultVisible: true },
  { id: "gitActions", label: "Git actions", defaultVisible: true },
  { id: "repositories", label: "Repositories", defaultVisible: true },
  { id: "changes", label: "Changes", defaultVisible: true },
  { id: "servers", label: "Servers", defaultVisible: true },
  { id: "automations", label: "Automations", defaultVisible: true },
  { id: "lineage", label: "Lineage", defaultVisible: true },
  { id: "sideChats", label: "Side chats", defaultVisible: true },
  { id: "tasks", label: "Agent tasks", defaultVisible: false },
  { id: "usage", label: "Usage limits", defaultVisible: false },
  { id: "context", label: "Context window", defaultVisible: false },
  { id: "machineLoad", label: "Machine load", defaultVisible: false },
] as const satisfies ReadonlyArray<{
  id: string;
  label: TranslationKey;
  defaultVisible: boolean;
}>;

export type ThreadDetailsItemId = (typeof THREAD_DETAILS_ITEMS)[number]["id"];
export type ThreadDetailsVisibility = Record<ThreadDetailsItemId, boolean>;
type ThreadDetailsItem = (typeof THREAD_DETAILS_ITEMS)[number];

function defaultVisibleFor(
  item: ThreadDetailsItem,
  stored: Record<string, boolean>,
): boolean {
  if (item.id === "repositories") return stored.gitActions ?? true;
  return item.defaultVisible;
}

export function resolveThreadDetailsVisibility(
  stored: Record<string, boolean>,
): ThreadDetailsVisibility {
  return Object.fromEntries(
    THREAD_DETAILS_ITEMS.map((item) => [
      item.id,
      stored[item.id] ?? defaultVisibleFor(item, stored),
    ]),
  ) as Record<ThreadDetailsItemId, boolean>;
}

export function setThreadDetailsItem(
  stored: Record<string, boolean>,
  item: ThreadDetailsItem,
  visible: boolean,
): Record<string, boolean> {
  const { [item.id]: _previous, ...rest } = stored;
  const next =
    visible === defaultVisibleFor(item, stored) ? rest : { ...rest, [item.id]: visible };
  return item.id === "gitActions" && rest.repositories === undefined
    ? { ...next, repositories: stored.gitActions ?? true }
    : next;
}

export function isDefaultThreadDetailsVisibility(visibility: ThreadDetailsVisibility) {
  return THREAD_DETAILS_ITEMS.every((item) => visibility[item.id] === item.defaultVisible);
}
