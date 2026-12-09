import { readdir } from "fs/promises";
import { run } from "process";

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