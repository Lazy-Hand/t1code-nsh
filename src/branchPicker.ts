// Branch picker helpers (original BranchPicker / BranchToolbar): the local
// branches a thread can switch to, how a query ranks them, and which new
// branch names git accepts.
export interface BranchInfo {
  name: string;
  current: boolean;
}

/** Pure: parse local branches from
 * git for-each-ref --format=%(refname:short)%00%(HEAD) output. */
export function parseLocalBranches(stdout: string): BranchInfo[] {
  const out: BranchInfo[] = [];
  for (const line of stdout.split(String.fromCharCode(10))) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(String.fromCharCode(0));
    const name = (parts[0] ?? "").trim();
    if (!name || name.startsWith("(")) continue;
    out.push({ name, current: (parts[1] ?? "").trim() === "*" });
  }
  return out;
}

/** Pure: rank branches for the picker: exact, prefix, then substring, all
 * case-insensitive; the current branch comes first when nothing is typed. */
export function filterBranches(
  branches: readonly BranchInfo[],
  query: string,
  limit = 50,
): BranchInfo[] {
  const q = query.trim().toLowerCase();
  const cap = Math.max(1, Math.floor(limit));
  if (!q) {
    return [...branches]
      .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name))
      .slice(0, cap);
  }
  const scored = branches.flatMap((branch) => {
    const name = branch.name.toLowerCase();
    const score = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : -1;
    return score === -1 ? [] : [{ branch, score }];
  });
  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        Number(b.branch.current) - Number(a.branch.current) ||
        a.branch.name.localeCompare(b.branch.name),
    )
    .slice(0, cap)
    .map((entry) => entry.branch);
}

/** Pure: why a new branch name is refused, or null when git would take it
 * (a subset of check-ref-format the picker surfaces inline). */
export function branchNameProblem(name: string): "empty" | "invalid" | null {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > 200) return "invalid";
  if (
    trimmed.startsWith("-") ||
    trimmed.startsWith("/") ||
    trimmed.endsWith("/") ||
    trimmed.endsWith(".") ||
    trimmed.includes("..") ||
    trimmed.includes("//") ||
    trimmed.includes("@{") ||
    trimmed.includes(String.fromCharCode(92)) ||
    trimmed.includes("~") ||
    trimmed.includes("^") ||
    trimmed.includes(":") ||
    trimmed.includes("?") ||
    trimmed.includes("*") ||
    trimmed.includes("[") ||
    trimmed.includes(" ") ||
    trimmed === "@"
  ) {
    return "invalid";
  }
  for (const ch of trimmed) {
    if (ch.charCodeAt(0) < 32) return "invalid";
  }
  return null;
}
