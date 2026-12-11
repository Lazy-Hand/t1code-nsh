import { readdir, readFile } from "fs/promises";
import { run } from "process";
import { normalizeProjectActionFields, type ProjectAction } from "./persistence";

// Real workspace reads (Milestone 2 of docs/PLAN.md), with demo fallback.
// fs reads and the git child's cwd need capabilities.fs roots for the
// project directory in nsh.json; when denied (e.g. headless test runner),
// callers fall back to the demo listings and surface the reason.

const SKIP = new Set([
  "node_modules",
  ".git",
  "target",
  ".nsh",
  "dist",
  "dist-electron",
  ".vite",
]);

/** Depth-limited, indent-formatted listing for the Files tab. */
export async function loadProjectFiles(
  root: string,
  maxDepth = 2,
  maxLines = 200,
): Promise<string[]> {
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

/** `git diff HEAD --stat` summary plus the patch body, capped for display. */
export async function loadGitDiff(cwd: string): Promise<string> {
  const { stdout, stderr } = await run(
    "git",
    ["diff", "HEAD"],
    { cwd, timeoutMs: 15000 },
  );
  const body = stdout.trim();
  if (body) {
    if (body.length <= 20000) return body;
    // Keep only whole hunks: cut at the last hunk header before the cap
    // so DiffView never sees a truncated hunk (it renders nothing then).
    const cut = body.lastIndexOf("\n@@ ", 20000);
    return (cut > 0 ? body.slice(0, cut) : body.slice(0, 20000)).trimEnd();
  }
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

export async function loadFilePreview(rootAbs: string, relPath: string): Promise<FilePreview | null> {
  const clean = relPath.replace(/^\.\//, "");
  if (!clean || clean.split("/").includes("..")) return null;
  const absPath = rootAbs.endsWith("/") ? rootAbs + clean : rootAbs + "/" + clean;
  const kind = classifyPreviewPath(clean);
  if (kind === "image") {
    return { path: clean, kind: "image", content: "", absPath, truncated: false };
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
export async function loadT3ProjectScripts(rootAbs: string): Promise<Omit<ProjectAction, "id">[]> {
  const base = rootAbs.replace(/\/+$/, "");
  if (!base) return [];
  try {
    const raw = await readFile(`${base}/t3.json`, "utf8");
    return parseT3ProjectScripts(raw);
  } catch {
    return [];
  }
}
