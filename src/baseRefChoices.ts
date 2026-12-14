// Base-ref choices for the diff scope menu, ported from the original
// apps/web/src/lib/baseRefChoices.ts: local branches pair with the remote
// branch of the same name (origin preferred), and remotes without a local
// counterpart are listed as remote-only.
export interface VcsRefLike {
  name: string;
  remoteName?: string;
}

export interface BaseRefChoice {
  id: string;
  label: string;
  local: VcsRefLike | null;
  remote: VcsRefLike | null;
}

function remoteBranchName(ref: VcsRefLike): string {
  if (ref.remoteName && ref.name.startsWith(ref.remoteName + "/")) {
    return ref.name.slice(ref.remoteName.length + 1);
  }
  return ref.name;
}

export function buildBaseRefChoices(
  localRefs: readonly VcsRefLike[],
  remoteRefs: readonly VcsRefLike[],
): BaseRefChoice[] {
  const unusedRemoteRefs = new Set(remoteRefs);
  const pairedChoices = localRefs.map((local) => {
    const matches = remoteRefs.filter(
      (remote) => unusedRemoteRefs.has(remote) && remoteBranchName(remote) === local.name,
    );
    const remote =
      matches.find((candidate) => candidate.remoteName === "origin") ?? matches[0] ?? null;
    if (remote) unusedRemoteRefs.delete(remote);
    return { id: "local:" + local.name, label: local.name, local, remote };
  });
  const remoteOnlyChoices = remoteRefs
    .filter((remote) => unusedRemoteRefs.has(remote))
    .map((remote) => ({
      id: "remote:" + remote.name,
      label: remote.name,
      local: null,
      remote,
    }));
  return [...pairedChoices, ...remoteOnlyChoices];
}

/** Pure: parse remote branch names (origin/main) into refs with their remote. */
export function parseRemoteRefs(stdout: string): VcsRefLike[] {
  const out: VcsRefLike[] = [];
  for (const line of stdout.split(String.fromCharCode(10))) {
    const name = line.trim();
    if (!name || name.includes("->") || name.endsWith("/HEAD")) continue;
    const slash = name.indexOf("/");
    if (slash <= 0) continue;
    const remoteName = name.slice(0, slash);
    out.push({ name, remoteName });
  }
  return out;
}

/** Pure: case-insensitive token match over the label and both ref names. */
export function filterBaseRefChoices(
  choices: readonly BaseRefChoice[],
  query: string,
): BaseRefChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...choices];
  const tokens = q.split(/ +/).filter(Boolean);
  return choices.filter((choice) => {
    const hay = [
      choice.label,
      choice.local?.name ?? "",
      choice.remote?.name ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => hay.includes(token));
  });
}
