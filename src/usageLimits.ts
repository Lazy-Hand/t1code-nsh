/**
 * Usage limit pooling, ported from the original
 * packages/shared/src/usageLimits.ts collectLimitPools: accounts of one
 * driver pool per window, weighted by the plan's capacity (an Anthropic
 * Max account holds five Pro slots; a ChatGPT Pro 200 twenty Plus slots).
 * Reset credits and merge-queue details stay out (NSH has no source).
 */
import type { UsageLimitAccount, UsageLimitWindow } from "./agent";
import { clampPercent } from "./agent";

/** Where ChatGPT's own plan usage lives (original CHATGPT_USAGE_URL). */
export const CHATGPT_USAGE_URL = "https://chatgpt.com/#settings/Usage";

const CODEX_PLAN_CAPACITY: Record<string, number> = {
  "ChatGPT Plus Subscription": 1,
  "ChatGPT Pro 100 Subscription": 5,
  "ChatGPT Pro 200 Subscription": 20,
};

const CLAUDE_SESSION_CAPACITY: Record<string, number> = {
  Pro: 1,
  Max: 5,
  Ultra: 20,
};

/** Pure: capacity slots of one account for a window kind (original planCapacity). */
export function limitPlanWeight(
  driver: string,
  plan: string | undefined,
  kind: string,
): number {
  if (!plan) return 1;
  if (driver === "codex" && (kind === "session" || kind === "weekly")) {
    return CODEX_PLAN_CAPACITY[plan] ?? 1;
  }
  if ((driver === "claudeAgent" || driver === "claude") && kind === "session") {
    return CLAUDE_SESSION_CAPACITY[plan] ?? 1;
  }
  return 1;
}

/** Pure: the window a pool row groups by (codex ids name slots). */
export function limitPoolKey(driver: string, window: UsageLimitWindow): string {
  return driver === "codex" ? window.kind : window.kind + ":" + window.id;
}

const WINDOW_KIND_ORDER: Record<string, number> = {
  session: 0,
  weekly: 1,
  monthly: 2,
  other: 3,
};

export interface LimitPoolMember {
  accountId: string;
  /** Email when the source reports one, else the plan or the id. */
  label: string;
  plan?: string;
  weight: number;
  usedPercent: number;
  resetsAt?: string;
}

export interface LimitPoolWindow {
  key: string;
  /** The first account's label for this window (e.g. "5 hour limit"). */
  label: string;
  kind: string;
  /** Weighted used percent across the pool, rounded. */
  usedPercent: number;
  /** Earliest reset among the members that report one. */
  resetsAt?: string;
  members: LimitPoolMember[];
}

export interface LimitPool {
  driver: string;
  /** The account used to title the pool (first by plan size). */
  label: string;
  plan?: string;
  windows: LimitPoolWindow[];
  unavailable?: string;
  accountCount: number;
  /** Sum of the members' reset credits and the earliest expiry. */
  resetCredits?: { available: number; nextExpiresAt?: string };
}

function memberLabel(account: UsageLimitAccount): string {
  return account.email?.trim() || account.plan?.trim() || account.id;
}

/** Pure: pool usage-limit accounts of the same driver (original collectLimitPools). */
export function poolLimitAccounts(accounts: readonly UsageLimitAccount[]): LimitPool[] {
  const byDriver = new Map<string, UsageLimitAccount[]>();
  for (const account of accounts) {
    const list = byDriver.get(account.driver);
    if (list) list.push(account);
    else byDriver.set(account.driver, [account]);
  }
  const pools: LimitPool[] = [];
  for (const [driver, members] of byDriver) {
    const ordered = [...members].sort(
      (left, right) =>
        limitPlanWeight(driver, right.plan, "session") -
        limitPlanWeight(driver, left.plan, "session"),
    );
    const allWindows = members
      .flatMap((account) => account.windows)
      .slice()
      .sort(
        (left, right) =>
          (WINDOW_KIND_ORDER[left.kind] ?? 3) - (WINDOW_KIND_ORDER[right.kind] ?? 3) ||
          left.id.localeCompare(right.id),
      );
    const windows: LimitPoolWindow[] = [];
    const seen = new Set<string>();
    for (const window of allWindows) {
      const key = limitPoolKey(driver, window);
      if (seen.has(key)) continue;
      seen.add(key);
      const rows: { account: UsageLimitAccount; window: UsageLimitWindow }[] = [];
      for (const account of members) {
        const match = account.windows.find(
          (candidate) => limitPoolKey(driver, candidate) === key,
        );
        if (match) rows.push({ account, window: match });
      }
      if (!rows.length) continue;
      let totalWeight = 0;
      let weighted = 0;
      const poolMembers: LimitPoolMember[] = rows.map(({ account, window: entry }) => {
        const weight = limitPlanWeight(driver, account.plan, entry.kind);
        totalWeight += weight;
        weighted += weight * clampPercent(entry.usedPercent);
        return {
          accountId: account.id,
          label: memberLabel(account),
          ...(account.plan ? { plan: account.plan } : {}),
          weight,
          usedPercent: clampPercent(entry.usedPercent),
          ...(entry.resetsAt ? { resetsAt: entry.resetsAt } : {}),
        };
      });
      const resets = poolMembers
        .map((member) => member.resetsAt)
        .filter((value): value is string => Boolean(value))
        .sort();
      windows.push({
        key,
        label: rows[0]!.window.label,
        kind: rows[0]!.window.kind,
        usedPercent:
          totalWeight > 0 ? Math.round(weighted / totalWeight) : 0,
        ...(resets.length ? { resetsAt: resets[0]! } : {}),
        members: poolMembers,
      });
    }
    const unavailable = members.find((account) => account.unavailable)?.unavailable
      ?.message;
    const head = ordered[0]!;
    const credits = members
      .map((account) => account.resetCredits)
      .filter((value): value is { availableCount: number; nextExpiresAt?: string } =>
        Boolean(value && value.availableCount > 0),
      );
    const creditCount = credits.reduce(
      (total, value) => total + value.availableCount,
      0,
    );
    const creditExpiry = credits
      .map((value) => value.nextExpiresAt)
      .filter((value): value is string => Boolean(value))
      .sort()[0];
    pools.push({
      driver,
      label: memberLabel(head),
      ...(head.plan ? { plan: head.plan } : {}),
      windows,
      ...(unavailable ? { unavailable } : {}),
      accountCount: members.length,
      ...(creditCount > 0
        ? {
            resetCredits: {
              available: creditCount,
              ...(creditExpiry ? { nextExpiresAt: creditExpiry } : {}),
            },
          }
        : {}),
    });
  }
  return pools;
}

/** Pure: the per-account line under a pooled card ("a@x 20% · b@x 40%"). */
export function limitPoolDetail(window: LimitPoolWindow): string | null {
  if (window.members.length < 2) return null;
  return window.members
    .map((member) => member.label + " " + String(Math.round(member.usedPercent)) + "%")
    .join(" · ");
}
