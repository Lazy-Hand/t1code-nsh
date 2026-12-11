import { readdir, readFile } from "fs/promises";
import { run, type CommandOutput } from "process";
import {
  normalizeProjectActionFields,
  type EnvironmentRecord,
  type ProjectAction,
} from "./persistence";

// Real workspace reads (Milestone 2 of docs/PLAN.md), with demo fallback.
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

function sshExecArgs(env: EnvironmentRecord, command: string): string[] {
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
  return run(SSH_BINARY, sshExecArgs(env, command), { timeoutMs });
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
export function capDiffText(body: string): string {
  if (body.length <= 20000) return body;
  const cut = body.lastIndexOf("\n@@ ", 20000);
  return (cut > 0 ? body.slice(0, cut) : body.slice(0, 20000)).trimEnd();
}

/** `git diff HEAD` summary plus the patch body, capped for display. */
export async function loadGitDiff(cwd: string, env?: EnvironmentRecord): Promise<string> {
  if (env) {
    const r = await runRemote(env, buildRemoteDiffCommand(cwd));
    const body = r.stdout.trim();
    if (body) return capDiffText(body);
    if (r.code !== 0) throw remoteError(r.stderr, r.code, "git diff failed");
    return "(no changes against HEAD)";
  }
  const { stdout, stderr } = await run(
    "git",
    ["diff", "HEAD"],
    { cwd, timeoutMs: 15000 },
  );
  const body = stdout.trim();
  if (body) return capDiffText(body);
  if (stderr.trim()) throw new Error(stderr.trim().slice(0, 300));
  return "(no changes against HEAD)";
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