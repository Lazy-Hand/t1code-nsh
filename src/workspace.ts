import { readdir, readFile } from "fs/promises";
import { execViaServer } from "./serverExec";
import { run as processRun, type CommandOutput } from "process";

/** Local command execution delegates to the environment server
 * (source: the server process runs git in the environment); the
 * direct spawn remains only for non-git commands on this machine. */
async function run(
  command: string,
  args: string[],
  opts?: Parameters<typeof processRun>[2],
): Promise<CommandOutput> {
  if (command === "git") {
    const result = await execViaServer({
      argv: [command, ...args],
      cwd: opts?.cwd,
      timeoutMs: opts?.timeoutMs ?? 15000,
    });
    if (!result) {
      return { code: null, stdout: "", stderr: "environment server unavailable" };
    }
    return { code: result.code, stdout: result.stdout, stderr: result.stderr };
  }
  return processRun(command, args, opts);
}
import {
  normalizeProjectActionFields,
  type EnvironmentRecord,
  type ProjectAction,
} from "./persistence";
import {
  branchNameProblem,
  parseLocalBranches,
  type BranchInfo,
} from "./branchPicker";
import { parseRemoteRefs, type VcsRefLike } from "./baseRefChoices";

// Real workspace reads, with demo fallback.
// fs reads and the git child's cwd need capabilities.fs roots for the
// project directory in nsh.json; when denied (e.g. headless test runner),
// callers fall back to the demo listings and surface the reason.
//
// Remote (SSH environment) reads run the same operations on the
// environment machine over ssh: tree/preview/listing via a python3
// one-liner (formatting identical to the local walk), diff via git,
// t3.json via cat. Every path is single-quote escaped; "~/..." paths
// are expanded by the remote side. Phase 2 of the Environments plan.

const SKIP = new Set([
  "node_modules",
  ".git",
  "target",
  ".nsh",
  "dist",
  "dist-electron",
  ".vite",
]);

const SSH_BINARY = "/usr/bin/ssh";
const REMOTE_PATH_PREFIX = "export PATH=\"/opt/homebrew/bin:/usr/local/bin:$PATH\"; ";

/** Pure: single-quote a shell word. */
export function shellQuote(s: string): string {
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

/** Pure: shell snippet assigning p (the resolved remote path) from path. */
export function remotePathResolveSnippet(path: string): string {
  return (
    "p=" +
    shellQuote(path) +
    "; case \"$p\" in \"~\") p=\"$HOME\";; \"~/\"*) p=\"$HOME/${p#\\~/}\";; esac; "
  );
}

/** ssh argv running one command on an environment (BatchMode, no prompts). */
export function sshExecArgs(env: EnvironmentRecord, command: string): string[] {
  const args = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "StrictHostKeyChecking=no",
  ];
  if (env.port) args.push("-p", String(env.port));
  if (env.identityFile) args.push("-i", env.identityFile);
  args.push(env.target, command);
  return args;
}

async function runRemote(
  env: EnvironmentRecord,
  command: string,
  timeoutMs = 20000,
): Promise<CommandOutput> {
  // The environment server runs the ssh child (source: the server
  // process owns execution in the environment); no direct spawn.
  const result = await execViaServer({
    argv: [SSH_BINARY, ...sshExecArgs(env, command)],
    timeoutMs,
  });
  if (!result) {
    return { code: null, stdout: "", stderr: "environment server unavailable" };
  }
  return { code: result.code, stdout: result.stdout, stderr: result.stderr };
}

function remoteError(stderr: string | undefined, code: number | null | undefined, fallback: string): Error {
  const line = (stderr ?? "").trim().split("\n").filter(Boolean).pop();
  return new Error(line ? fallback + ": " + line : fallback + " (exit " + String(code ?? "?") + ")");
}

// Remote python one-liners. They deliberately contain no single quotes
// so shellQuote() can wrap them verbatim.
const REMOTE_TREE_SCRIPT = [
  "import os,sys",
  "root=os.path.expanduser(sys.argv[1])",
  "maxd=int(sys.argv[2]); maxl=int(sys.argv[3])",
  'skip={"node_modules",".git","target",".nsh","dist","dist-electron",".vite"}',
  "out=[]",
  "def walk(d,depth):",
  "    if depth>maxd or len(out)>=maxl: return",
  "    try: entries=list(os.scandir(d))",
  "    except OSError: return",
  "    entries=[e for e in entries if e.name not in skip]",
  "    entries.sort(key=lambda e:(0 if e.is_dir(follow_symlinks=False) else 1, e.name))",
  "    for e in entries:",
  "        if len(out)>=maxl: return",
  "        isdir=e.is_dir(follow_symlinks=False)",
  '        out.append("  "*depth+e.name+("/" if isdir else ""))',
  "        if isdir: walk(e.path,depth+1)",
  "walk(root,0)",
  "sys.stdout.write(chr(10).join(out))",
].join("\n");

const REMOTE_LIST_SCRIPT = [
  "import os,sys",
  'p=os.path.expanduser(sys.argv[1] or "~")',
  "try: entries=list(os.scandir(p))",
  "except OSError as e: sys.stderr.write(str(e)); sys.exit(1)",
  "entries.sort(key=lambda e:(0 if e.is_dir(follow_symlinks=False) else 1, e.name.lower()))",
  "for e in entries[:400]:",
  '    sys.stdout.write(("d" if e.is_dir(follow_symlinks=False) else "f")+chr(9)+e.name+chr(10))',
].join("\n");

const REMOTE_PREVIEW_SCRIPT = [
  "import os,sys",
  "p=os.path.expanduser(sys.argv[1]); cap=int(sys.argv[2])",
  "try: f=open(p,\"rb\")",
  "except OSError as e: sys.stderr.write(str(e)); sys.exit(1)",
  "data=f.read(cap+1); f.close()",
  "trunc=1 if len(data)>cap else 0",
  "data=data[:cap]",
  "binary=1 if bytes([0]) in data[:8192] else 0",
  'sys.stdout.write("NSH1 %d %d"%(trunc,binary)+chr(10))',
  "sys.stdout.flush()",
  "if not binary: sys.stdout.buffer.write(data)",
].join("\n");

/** Pure: remote tree command (python3 walker, local-identical output). */
export function buildRemoteTreeCommand(root: string, maxDepth: number, maxLines: number): string {
  return (
    REMOTE_PATH_PREFIX +
    "python3 -c " +
    shellQuote(REMOTE_TREE_SCRIPT) +
    " " +
    shellQuote(root) +
    " " +
    String(maxDepth) +
    " " +
    String(maxLines)
  );
}

/** Pure: remote git diff command. */
export function buildRemoteDiffCommand(cwd: string): string {
  return REMOTE_PATH_PREFIX + remotePathResolveSnippet(cwd) + "git -C \"$p\" diff HEAD";
}

/** Pure: remote cat command for a path (tilde resolved first). */
export function buildRemoteCatCommand(path: string): string {
  return REMOTE_PATH_PREFIX + remotePathResolveSnippet(path) + "cat -- \"$p\"";
}

/** Pure: remote preview command (header line + raw bytes). */
export function buildRemotePreviewCommand(absPath: string, capBytes: number): string {
  return (
    REMOTE_PATH_PREFIX +
    "python3 -c " +
    shellQuote(REMOTE_PREVIEW_SCRIPT) +
    " " +
    shellQuote(absPath) +
    " " +
    String(capBytes)
  );
}

export interface RemoteDirEntry {
  name: string;
  isDir: boolean;
}

/** Pure: parse `d<TAB>name` / `f<TAB>name` listing lines. */
export function parseRemoteDirListing(text: string): RemoteDirEntry[] {
  return text
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const tab = line.indexOf("\t");
      if (tab <= 0) return [];
      return [{ name: line.slice(tab + 1), isDir: line.slice(0, tab) === "d" }];
    });
}

/** List one remote directory (dirs first) for the add-project browser. */
export async function listRemoteDirectory(
  env: EnvironmentRecord,
  path: string,
): Promise<RemoteDirEntry[]> {
  const r = await runRemote(
    env,
    REMOTE_PATH_PREFIX + "python3 -c " + shellQuote(REMOTE_LIST_SCRIPT) + " " + shellQuote(path),
    15000,
  );
  if (r.code !== 0) throw remoteError(r.stderr, r.code, "ssh directory listing failed");
  return parseRemoteDirListing(r.stdout);
}

/** Depth-limited, indent-formatted listing for the Files tab. */
export async function loadProjectFiles(
  root: string,
  maxDepth = 2,
  maxLines = 200,
  env?: EnvironmentRecord,
): Promise<string[]> {
  if (env) {
    const r = await runRemote(env, buildRemoteTreeCommand(root, maxDepth, maxLines));
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "ssh tree read failed");
    return r.stdout
      .split("\n")
      .filter((l) => l.length > 0)
      .slice(0, maxLines);
  }
  const out: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > maxDepth || out.length >= maxLines) return;
    const entries = await readdir(dir, { withFileTypes: true });
    const sorted = [...entries]
      .filter((e) => !SKIP.has(e.name))
      .sort((a, b) => {
        const ad = a.isDirectory() ? 0 : 1;
        const bd = b.isDirectory() ? 0 : 1;
        return ad - bd || a.name.localeCompare(b.name);
      });
    for (const entry of sorted) {
      if (out.length >= maxLines) return;
      const label = `${"  ".repeat(depth)}${entry.name}${entry.isDirectory() ? "/" : ""}`;
      out.push(label);
      if (entry.isDirectory()) {
        await walk(`${dir}/${entry.name}`, depth + 1);
      }
    }
  };
  await walk(root, 0);
  return out;
}

/** Added/removed line counts of a unified patch (file headers excluded). */
export function diffStats(patch: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return { additions, deletions };
}

/** Pure: cap a diff body at whole hunks (shared by local + remote reads). */
export function capDiffText(body: string, maxChars = 20000): string {
  if (body.length <= maxChars) return body;
  const cut = body.lastIndexOf("\n@@ ", maxChars);
  return (cut > 0 ? body.slice(0, cut) : body.slice(0, maxChars)).trimEnd();
}

/** `git diff HEAD` summary plus the patch body, capped for display. */
export const NO_CHANGES_PATCH = "(no changes against HEAD)";
export const DIFF_PREVIEW_MAX_CHARS = 20000;

/** The whole diff past the preview cap (the panel pulls it on demand). */
export const FULL_DIFF_MAX_CHARS = 2_000_000;

export interface DiffLoadResult {
  patch: string;
  truncated: boolean;
  additions: number;
  deletions: number;
}

/** Pure: count +/- lines of a patch body (headers excluded). */
export function countPatchLines(body: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of body.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }
  return { additions, deletions };
}

function finishDiffResult(body: string, maxChars = DIFF_PREVIEW_MAX_CHARS): DiffLoadResult {
  const trimmed = body.trim();
  const counts = countPatchLines(trimmed);
  return {
    patch: trimmed ? capDiffText(trimmed, maxChars) : NO_CHANGES_PATCH,
    truncated: trimmed.length > maxChars,
    additions: counts.additions,
    deletions: counts.deletions,
  };
}

async function appendUntrackedLocal(cwd: string, body: string): Promise<string> {
  try {
    const { stdout } = await run(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z"],
      { cwd, timeoutMs: 10000 },
    );
    const files = stdout.split(String.fromCharCode(0)).filter(Boolean).slice(0, 50);
    let out = body;
    for (const f of files) {
      try {
        const r = await run("git", ["diff", "--no-index", "--", "/dev/null", "--", f], {
          cwd,
          timeoutMs: 10000,
        });
        const text = r.stdout.trim();
        if (text) out += (out ? "\n" : "") + text;
      } catch {}
    }
    return out;
  } catch {
    return body;
  }
}

async function runGitQuiet(args: string[], cwd: string): Promise<string | null> {
  try {
    const r = await run("git", args, { cwd, timeoutMs: 10000 });
    return r.code === 0 ? r.stdout : null;
  } catch {
    return null;
  }
}

async function resolveBaseRefLocal(cwd: string): Promise<string> {
  const headRef = (await runGitQuiet(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], cwd))?.trim();
  const defaultBranch = headRef?.startsWith("origin/") ? headRef.slice("origin/".length) : null;
  const candidates = [defaultBranch, "main", "master"].filter(
    (c): c is string => !!c,
  );
  for (const cand of candidates) {
    const mb = (await runGitQuiet(["merge-base", "HEAD", "origin/" + cand], cwd))?.trim();
    if (mb) return mb;
  }
  for (const cand of candidates) {
    const mb = (await runGitQuiet(["merge-base", "HEAD", cand], cwd))?.trim();
    if (mb) return mb;
  }
  return defaultBranch ? "origin/" + defaultBranch : "origin/main";
}

/** Remote git diff including untracked files (original uncommitted scope). */
export function buildRemoteDiffCommandWithUntracked(cwd: string): string {
  return (
    REMOTE_PATH_PREFIX +
    remotePathResolveSnippet(cwd) +
    'git -C "$p" diff HEAD; git -C "$p" ls-files --others --exclude-standard -z | while IFS= read -r -d "" f; do git -C "$p" diff --no-index -- /dev/null -- "$f"; done; true'
  );
}

/** Remote branch-range diff: working tree against the merge-base with the
 * default branch (original Changes scope), untracked files included. */
export function buildRemoteBranchDiffCommand(cwd: string): string {
  return (
    REMOTE_PATH_PREFIX +
    remotePathResolveSnippet(cwd) +
    'base=$(git -C "$p" symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed "s/^origin\///"); [ -n "$base" ] || base=main; mb=$(git -C "$p" merge-base HEAD "origin/$base" 2>/dev/null) || mb="origin/$base"; git -C "$p" diff "$mb"; git -C "$p" ls-files --others --exclude-standard -z | while IFS= read -r -d "" f; do git -C "$p" diff --no-index -- /dev/null -- "$f"; done; true'
  );
}

/** Uncommitted diff result: tracked changes vs HEAD plus untracked files,
 * with full totals and truncation flag (original preview semantics). */
export async function loadGitDiffResult(
  cwd: string,
  env?: EnvironmentRecord,
  options?: { maxChars?: number },
): Promise<DiffLoadResult> {
  const maxChars = options?.maxChars ?? DIFF_PREVIEW_MAX_CHARS;
  if (env) {
    const r = await runRemote(env, buildRemoteDiffCommandWithUntracked(cwd));
    const body = r.stdout.trim();
    if (body) return finishDiffResult(body, maxChars);
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "git diff failed");
    return finishDiffResult("", maxChars);
  }
  const { stdout, stderr } = await run("git", ["diff", "HEAD"], { cwd, timeoutMs: 15000 });
  const body = stdout.trim();
  if (!body && stderr.trim()) throw new Error(stderr.trim().slice(0, 300));
  return finishDiffResult(await appendUntrackedLocal(cwd, body), maxChars);
}

/** A commit the diff can be compared against (panel Commits scope). */
export interface GitCommitRef {
  sha: string;
  subject: string;
}

const COMMIT_SHA = /^[0-9a-fA-F]{4,40}$/;
/** A branch, tag or remote ref the diff may compare against. */
const SAFE_GIT_REF = /^[A-Za-z0-9._/-]{1,200}$/;
export function isSafeGitRef(ref: string): boolean {
  return (
    SAFE_GIT_REF.test(ref) &&
    !ref.startsWith("-") &&
    !ref.startsWith("/") &&
    !ref.includes("..") &&
    !ref.includes("//") &&
    !ref.includes("@{")
  );
}

/** Recent commits, newest first, for the scope menu. */
export async function listRecentCommits(
  cwd: string,
  env?: EnvironmentRecord,
  limit = 20,
): Promise<GitCommitRef[]> {
  const count = Math.max(1, Math.min(100, Math.floor(limit)));
  if (env) {
    const r = await runRemote(
      env,
      'git -C "$p" log --format=%H%x00%s -n ' + String(count) + ' 2>/dev/null | cat',
    );
    return parseRecentCommits(r.stdout);
  }
  const res = await run(
    "git",
    ["log", "--format=%H" + String.fromCharCode(0) + "%s", "-n", String(count)],
    { cwd, timeoutMs: 10000 },
  ).catch(() => ({ stdout: "" }));
  return parseRecentCommits(res.stdout);
}

/** Pure: parse NUL-separated sha + subject lines. */
export function parseRecentCommits(text: string): GitCommitRef[] {
  const out: GitCommitRef[] = [];
  for (const line of text.split(String.fromCharCode(10))) {
    const parts = line.split(String.fromCharCode(0));
    const sha = (parts[0] ?? "").trim();
    if (!COMMIT_SHA.test(sha)) continue;
    out.push({ sha, subject: parts.slice(1).join(String.fromCharCode(0)).trim() });
  }
  return out;
}

/** Diff of the working tree and HEAD against one commit. */
export async function loadGitDiffSinceResult(
  cwd: string,
  base: string,
  env?: EnvironmentRecord,
): Promise<DiffLoadResult> {
  if (!COMMIT_SHA.test(base) && !isSafeGitRef(base)) throw new Error("invalid ref");
  if (env) {
    const r = await runRemote(
      env,
      'git -C "$p" diff ' + shellQuote(base) + ' 2>/dev/null | cat',
    );
    if (r.code !== 0 && !r.stdout.trim()) throw remoteError(r.stderr, r.code, "git diff failed");
    return finishDiffResult(r.stdout);
  }
  const { stdout, stderr } = await run("git", ["diff", base], { cwd, timeoutMs: 15000 });
  if (!stdout.trim() && stderr.trim()) throw new Error(stderr.trim().slice(0, 300));
  return finishDiffResult(stdout);
}

/** Local branches, the current one flagged (branch picker). */
export async function listLocalBranches(
  cwd: string,
  env?: EnvironmentRecord,
): Promise<BranchInfo[]> {
  const format = "%(refname:short)%00%(HEAD)";
  if (env) {
    const r = await runRemote(
      env,
      'git -C "$p" for-each-ref --format=' + shellQuote(format) + ' refs/heads | cat',
    );
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "git branches failed");
    return parseLocalBranches(r.stdout);
  }
  const { stdout } = await run(
    "git",
    ["for-each-ref", "--format=" + format, "refs/heads"],
    { cwd, timeoutMs: 10000 },
  );
  return parseLocalBranches(stdout);
}

/** Remote-tracking branches (branch choices for the diff base). */
export async function listRemoteRefs(
  cwd: string,
  env?: EnvironmentRecord,
): Promise<VcsRefLike[]> {
  if (env) {
    const r = await runRemote(env, 'git -C "$p" for-each-ref --format=%(refname:short) refs/remotes | cat');
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "git remote refs failed");
    return parseRemoteRefs(r.stdout);
  }
  const { stdout } = await run(
    "git",
    ["for-each-ref", "--format=%(refname:short)", "refs/remotes"],
    { cwd, timeoutMs: 10000 },
  );
  return parseRemoteRefs(stdout);
}

/** Whether the checkout has uncommitted changes (original BranchRestoreConfirm). */
export async function workingTreeDirty(cwd: string, env?: EnvironmentRecord): Promise<boolean> {
  if (env) {
    const r = await runRemote(env, 'git -C "$p" status --porcelain 2>/dev/null | head -n 1 | cat');
    return r.stdout.trim().length > 0;
  }
  const { stdout } = await run("git", ["status", "--porcelain"], { cwd, timeoutMs: 10000 });
  return stdout.trim().length > 0;
}

/** Switch to an existing branch, or create and switch to a new one. */
export async function checkoutBranch(
  cwd: string,
  name: string,
  options?: { create?: boolean; env?: EnvironmentRecord },
): Promise<void> {
  const problem = branchNameProblem(name);
  if (problem) throw new Error(problem === "empty" ? "branch name is empty" : "invalid branch name");
  const args = options?.create ? ["checkout", "-b", name] : ["checkout", name];
  const env = options?.env;
  if (env) {
    const r = await runRemote(
      env,
      "git -C " + shellQuote(cwd) + " " + args.map((a) => shellQuote(a)).join(" ") + " 2>&1 | cat",
    );
    if (r.code !== 0) throw remoteError(r.stdout || r.stderr, r.code, "git checkout failed");
    return;
  }
  const { stderr, stdout } = await run("git", args, { cwd, timeoutMs: 20000 });
  const text = (stderr || stdout).trim();
  if (text && /error:|fatal:/i.test(text)) throw new Error(text.slice(0, 300));
}

/** Branch-range diff result (original Changes scope). */
export async function loadBranchDiffResult(
  cwd: string,
  env?: EnvironmentRecord,
): Promise<DiffLoadResult> {
  if (env) {
    const r = await runRemote(env, buildRemoteBranchDiffCommand(cwd));
    const body = r.stdout.trim();
    if (body) return finishDiffResult(body);
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "git diff failed");
    return finishDiffResult("");
  }
  const base = await resolveBaseRefLocal(cwd);
  const { stdout, stderr } = await run("git", ["diff", base], { cwd, timeoutMs: 15000 });
  const body = stdout.trim();
  if (!body && stderr.trim()) throw new Error(stderr.trim().slice(0, 300));
  return finishDiffResult(await appendUntrackedLocal(cwd, body));
}

export type PatchFileStatus = "modified" | "added" | "deleted" | "renamed" | "copied";

export interface PatchFileEntry {
  path: string;
  oldPath: string | null;
  status: PatchFileStatus;
  added: number;
  deleted: number;
}

function stripGitPathPrefix(p: string): string {
  let s = p.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      s = JSON.parse(s) as string;
    } catch {}
  }
  if (s === "/dev/null") return s;
  if (s.startsWith("a/") || s.startsWith("b/")) return s.slice(2);
  return s;
}

function splitDiffGitHeader(line: string): { aPath: string; bPath: string } | null {
  const rest = line.slice("diff --git ".length).trim();
  const tokens: string[] = [];
  let i = 0;
  while (i < rest.length && tokens.length < 2) {
    while (i < rest.length && rest[i] === " ") i += 1;
    if (i >= rest.length) break;
    if (rest[i] === '"') {
      let j = i + 1;
      while (j < rest.length && rest[j] !== '"') {
        if (rest[j] === "\\") j += 1;
        j += 1;
      }
      tokens.push(rest.slice(i, j + 1));
      i = j + 1;
    } else {
      let j = rest.indexOf(" ", i);
      if (j < 0) j = rest.length;
      tokens.push(rest.slice(i, j));
      i = j;
    }
  }
  if (tokens.length < 2) return null;
  return { aPath: stripGitPathPrefix(tokens[0]), bPath: stripGitPathPrefix(tokens[1]) };
}

/** Pure: per-file summary of a unified patch (path, status, +/- counts). */
export function parsePatchFiles(patch: string): PatchFileEntry[] {
  if (!patch || patch.trim() === NO_CHANGES_PATCH) return [];
  const entries: PatchFileEntry[] = [];
  let cur: PatchFileEntry | null = null;
  let aPath: string | null = null;
  let bPath: string | null = null;
  let sawNew = false;
  let sawDeleted = false;
  let renameFrom: string | null = null;
  let copyFrom: string | null = null;
  const finish = () => {
    if (!cur) return;
    if (sawDeleted) {
      cur.status = "deleted";
      cur.path = aPath ?? cur.path;
    } else if (bPath && bPath !== "/dev/null") {
      cur.path = bPath;
    }
    if (renameFrom) {
      cur.status = "renamed";
      cur.oldPath = renameFrom;
    } else if (copyFrom) {
      cur.status = "copied";
      cur.oldPath = copyFrom;
    } else if (sawNew) {
      cur.status = "added";
    }
    entries.push(cur);
  };
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      finish();
      const heads = splitDiffGitHeader(line);
      aPath = heads?.aPath ?? null;
      bPath = heads?.bPath ?? null;
      sawNew = false;
      sawDeleted = false;
      renameFrom = null;
      copyFrom = null;
      cur = {
        path: bPath ?? aPath ?? "",
        oldPath: null,
        status: "modified",
        added: 0,
        deleted: 0,
      };
      continue;
    }
    if (!cur) {
      if (line.startsWith("--- ")) {
        const p = stripGitPathPrefix(line.slice(4));
        cur = { path: p, oldPath: null, status: "modified", added: 0, deleted: 0 };
        aPath = p === "/dev/null" ? null : p;
        bPath = null;
        sawNew = p === "/dev/null";
      }
      continue;
    }
    if (line.startsWith("new file")) sawNew = true;
    else if (line.startsWith("deleted file")) sawDeleted = true;
    else if (line.startsWith("rename from ")) renameFrom = stripGitPathPrefix(line.slice("rename from ".length));
    else if (line.startsWith("copy from ")) copyFrom = stripGitPathPrefix(line.slice("copy from ".length));
    else if (line.startsWith("--- ")) {
      const p = stripGitPathPrefix(line.slice(4));
      if (p === "/dev/null") sawNew = true;
      else aPath = p;
    } else if (line.startsWith("+++ ")) {
      const p = stripGitPathPrefix(line.slice(4));
      if (p === "/dev/null") sawDeleted = true;
      else bPath = p;
    } else if (line.startsWith("+")) cur.added += 1;
    else if (line.startsWith("-")) cur.deleted += 1;
  }
  finish();
  return entries.filter((e) => e.path && e.path !== "/dev/null");
}

/** Pure: split a patch into per-file sections (order aligned with
 * parsePatchFiles). A preamble before the first file header joins the
 * first section. */
export function splitPatchSections(patch: string): { path: string; text: string }[] {
  const entries = parsePatchFiles(patch);
  if (entries.length === 0) return [];
  const lines = patch.split("\n");
  const sections: { path: string; lines: string[] }[] = [];
  let cur: { path: string; lines: string[] } | null = null;
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      cur = { path: entries[sections.length]?.path ?? "", lines: [line] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      cur = { path: entries[0].path, lines: [line] };
      sections.push(cur);
    }
  }
  return sections.map((s) => ({ path: s.path, text: s.lines.join("\n") }));
}

/** Port of classifyChangedFile (packages/shared changedFileKind.ts). */
export function classifyChangedFile(path: string): "code" | "tests" | "mocks" | "generated" | "docs" {
  const segments = path.split("/");
  const name = segments.pop() ?? "";
  const dirs = segments.map((segment) => segment.toLowerCase());
  const inDir = (set: ReadonlySet<string>) => dirs.some((dir) => set.has(dir));
  const GENERATED_FILES = new Set([
    ".terraform.lock.hcl", "bun.lock", "bun.lockb", "cargo.lock", "composer.lock",
    "deno.lock", "flake.lock", "gemfile.lock", "go.sum", "gradle.lockfile",
    "mix.lock", "npm-shrinkwrap.json", "package-lock.json", "package.resolved",
    "packages.lock.json", "pdm.lock", "pipfile.lock", "poetry.lock", "pubspec.lock",
    "uv.lock", "yarn.lock",
  ]);
  const GENERATED_NAME =
    /(^zz_generated\.|\.generated\.|\.gen\.|\.(g|freezed)\.dart$|\.pb\.(gw\.)?go$|\.(pb|grpc)\.swift$|\.pb(grpc|enum|json|server)?\.dart$|_pb2(_grpc)?\.pyi?$|_pb\.(js|ts|d\.ts)$|\.pb\.(cc|h)$|\.min\.(js|css)$|\.([cm]?js|jsx|d\.[cm]?ts|css)\.map$)/i;
  const GENERATED_DIRS = new Set(["__generated__", "_generated", "generated"]);
  const MOCK_NAME = /(\.snap$|\.(mocks?|fixtures?|stubs?|fakes?)\.[^.]+$)/i;
  const MOCK_PREFIX = /^([Mm]ocks?|[Ff]ixtures?|[Ss]tubs?|[Ff]akes?)([-_.A-Z]|$)/;
  const MOCK_DIRS = new Set([
    "__fixtures__", "__mocks__", "__snapshots__", "fakes", "fixture",
    "fixtures", "mock", "mocks", "stubs", "testdata",
  ]);
  const TEST_NAME =
    /(\.(test|spec|e2e|eval|stories)\.[^.]+$|\.(test|spec)-d\.[cm]?[jt]sx?$|\.cy\.[cm]?[jt]sx?$|_(tests?|spec)\.[^.]+$|^test_.+\.py$|^tests\.py$|^conftest\.py$|^(vitest|jest)\.setup\.[^.]+$)/i;
  const CLASS_TEST_NAME = /(Tests?|Spec)\.(java|kt|kts|scala|groovy|cs|php|swift|m)$/;
  const TEST_DIRS = new Set([
    "__tests__", "__test__", "cypress", "e2e", "evals", "spec", "specs", "test", "tests",
  ]);
  const DOCS_NAME = /\.(md|mdx|markdown|rst|adoc|txt)$/i;
  const NOT_DOCS_NAME = /^(requirements.*|constraints.*|CMakeLists|robots|llms)\.txt$/i;
  if (GENERATED_FILES.has(name.toLowerCase()) || GENERATED_NAME.test(name) || inDir(GENERATED_DIRS))
    return "generated";
  if (MOCK_NAME.test(name) || MOCK_PREFIX.test(name) || inDir(MOCK_DIRS)) return "mocks";
  if (TEST_NAME.test(name) || CLASS_TEST_NAME.test(name) || inDir(TEST_DIRS)) return "tests";
  if (DOCS_NAME.test(name) && !NOT_DOCS_NAME.test(name)) return "docs";
  return "code";
}

/** Port of isTestChangedFile (changedFileKind.ts): tests and mocks count. */
export function isTestChangedFile(path: string): boolean {
  const kind = classifyChangedFile(path);
  return kind === "tests" || kind === "mocks";
}

/** Pure: the patch as shown with test files optionally hidden (a selected
 * test file stays visible, matching the original isFileShown rule). */
export function filterPatchTestFiles(
  patch: string,
  hideTests: boolean,
  selectedPath: string | null,
): { patch: string; testCount: number; fileCount: number } {
  const entries = parsePatchFiles(patch);
  const testCount = entries.filter((e) => isTestChangedFile(e.path)).length;
  if (!hideTests || testCount === 0) return { patch, testCount, fileCount: entries.length };
  const sections = splitPatchSections(patch);
  if (sections.length !== entries.length) return { patch, testCount, fileCount: entries.length };
  const shown = sections.filter(
    (s) => s.path === selectedPath || !isTestChangedFile(s.path),
  );
  return { patch: shown.map((s) => s.text).join("\n"), testCount, fileCount: entries.length };
}

/** Back-compat wrapper: patch text only. */
/** Composer @-mention path search (original server searchEntries):
 * recursive walk with the loadProjectFiles skip set, substring match
 * on relative paths, capped at the composer limit (80). */
export async function searchProjectFiles(
  query: string,
  root: string,
  env?: EnvironmentRecord,
  limit = 80,
): Promise<string[]> {
  const q = query.trim().toLowerCase();
  if (env) {
    const prune = [...SKIP].map((d) => "-name " + shellQuote(d)).join(" -o ");
    const r = await runRemote(
      env,
      "find " + shellQuote(root) + " \( " + prune + " \) -prune -o -type d -print -o -type f -print 2>/dev/null | head -n 4000",
      20000,
    );
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "ssh path search failed");
    const base = root.replace(/\/$/, "");
    return r.stdout
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .map((l) => (l.startsWith(base + "/") ? l.slice(base.length + 1) : l))
      .filter((rel) => !q || rel.toLowerCase().includes(q))
      .slice(0, limit);
  }
  const out: string[] = [];
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > 12 || out.length >= limit) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const sorted = [...entries]
      .filter((e) => !SKIP.has(e.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (out.length >= limit) return;
      const childRel = rel ? rel + "/" + entry.name : entry.name;
      if (!q || childRel.toLowerCase().includes(q)) {
        out.push(childRel + (entry.isDirectory() ? "/" : ""));
        if (out.length >= limit) return;
      }
      if (entry.isDirectory()) await walk(dir + "/" + entry.name, childRel, depth + 1);
    }
  };
  await walk(root, "", 0);
  return out;
}

export async function loadGitDiff(cwd: string, env?: EnvironmentRecord): Promise<string> {
  return (await loadGitDiffResult(cwd, env)).patch;
}

// --- File preview (Files tab) ------------------------------------------------

export interface FilePreview {
  path: string;
  kind: "text" | "image" | "binary" | "error";
  content: string;
  absPath: string;
  truncated: boolean;
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"]);
const TEXT_PREVIEW_MAX_BYTES = 256 * 1024;

/** Pure: classify a preview by extension. */
export function classifyPreviewPath(path: string): "text" | "image" {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) ? "image" : "text";
}

/** Pure: binary sniff over the first chunk (NUL byte). */
export function looksBinary(content: string): boolean {
  return content.slice(0, 8192).includes("\u0000");
}

/** Pure: parse the remote preview protocol (NSH1 header + raw content). */
export function parseRemotePreview(
  stdout: string,
  clean: string,
  absPath: string,
): FilePreview {
  const nl = stdout.indexOf("\n");
  const head = nl >= 0 ? stdout.slice(0, nl) : stdout;
  const rest = nl >= 0 ? stdout.slice(nl + 1) : "";
  const m = /^NSH1 ([01]) ([01])$/.exec(head.trim());
  if (!m) {
    return { path: clean, kind: "error", content: "Unexpected remote preview output.", absPath, truncated: false };
  }
  if (m[2] === "1") {
    return { path: clean, kind: "binary", content: "", absPath, truncated: false };
  }
  const truncated = m[1] === "1" || rest.length > TEXT_PREVIEW_MAX_BYTES;
  return {
    path: clean,
    kind: "text",
    content: truncated ? rest.slice(0, TEXT_PREVIEW_MAX_BYTES) : rest,
    absPath,
    truncated,
  };
}

export async function loadFilePreview(
  rootAbs: string,
  relPath: string,
  env?: EnvironmentRecord,
): Promise<FilePreview | null> {
  const clean = relPath.replace(/^\.\//, "");
  if (!clean || clean.split("/").includes("..")) return null;
  const absPath = rootAbs.endsWith("/") ? rootAbs + clean : rootAbs + "/" + clean;
  const kind = classifyPreviewPath(clean);
  if (kind === "image") {
    return env
      ? { path: clean, kind: "error", content: "Image previews are not available for remote projects yet.", absPath, truncated: false }
      : { path: clean, kind: "image", content: "", absPath, truncated: false };
  }
  if (env) {
    try {
      const r = await runRemote(env, buildRemotePreviewCommand(absPath, TEXT_PREVIEW_MAX_BYTES));
      if (r.code !== 0) throw remoteError(r.stderr, r.code, "ssh read failed");
      return parseRemotePreview(r.stdout, clean, absPath);
    } catch (e) {
      return {
        path: clean,
        kind: "error",
        content: e instanceof Error ? e.message : String(e),
        absPath,
        truncated: false,
      };
    }
  }
  try {
    const raw = await readFile(absPath, "utf8");
    if (looksBinary(raw)) {
      return { path: clean, kind: "binary", content: "", absPath, truncated: false };
    }
    const truncated = raw.length > TEXT_PREVIEW_MAX_BYTES;
    return {
      path: clean,
      kind: "text",
      content: truncated ? raw.slice(0, TEXT_PREVIEW_MAX_BYTES) : raw,
      absPath,
      truncated,
    };
  } catch (e) {
    return {
      path: clean,
      kind: "error",
      content: e instanceof Error ? e.message : String(e),
      absPath,
      truncated: false,
    };
  }
}

/** Pure: parse `t3.json` `scripts` entries into importable project actions. */
export function parseT3ProjectScripts(raw: string): Omit<ProjectAction, "id">[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { scripts?: unknown }).scripts)) {
      return [];
    }
    const scripts = (parsed as { scripts: unknown[] }).scripts;
    const out: Omit<ProjectAction, "id">[] = [];
    for (const entry of scripts) {
      if (!entry || typeof entry !== "object") continue;
      const normalized = normalizeProjectActionFields(entry as Record<string, unknown>);
      const name = normalized.name.trim();
      const command = normalized.command.trim();
      if (!name || !command) continue;
      out.push({ ...normalized, name, command });
    }
    return out;
  } catch {
    return [];
  }
}

/** Load importable scripts from `<projectRoot>/t3.json`; returns [] on error or missing file. */
export async function loadT3ProjectScripts(
  rootAbs: string,
  env?: EnvironmentRecord,
): Promise<Omit<ProjectAction, "id">[]> {
  const base = rootAbs.replace(/\/+$/, "");
  if (!base) return [];
  if (env) {
    try {
      const r = await runRemote(env, buildRemoteCatCommand(base + "/t3.json"), 10000);
      return r.code === 0 ? parseT3ProjectScripts(r.stdout) : [];
    } catch {
      return [];
    }
  }
  try {
    const raw = await readFile(`${base}/t3.json`, "utf8");
    return parseT3ProjectScripts(raw);
  } catch {
    return [];
  }
}
