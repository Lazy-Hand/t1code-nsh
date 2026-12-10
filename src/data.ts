export type Role = "user" | "assistant" | "tool" | "approval" | "reasoning";

/**
 * Attachment shown on a user message (original TimelineUserMessageRow:
 * image media above the bubble, file rows inside it). `dataUrl` is
 * kept in memory for image thumbnails; persistence strips it (see
 * persistence.ts currentPersisted) so Storage stays small.
 */
export interface MessageAttachment {
  name: string;
  mime: string;
  size: number;
  dataUrl?: string;
}

export interface Message {
  id: string;
  role: Role;
  /** assistant: body text. tool: input detail. reasoning: full thought text. */
  text: string;
  /** user messages: attachments sent with the turn, shown on the bubble. */
  attachments?: MessageAttachment[];
  label?: string;
  time?: string;
  /** reasoning/tool rows: expanded detail shown. */
  expanded?: boolean;
  /** reasoning rows: turn still running (label Thinking vs Thought). */
  active?: boolean;
  /** tool rows: raw tool name (bash/read/edit/...) for the activity icon. */
  toolName?: string;
  /** tool rows: lifecycle status (pending/running/completed/error). */
  toolStatus?: string;
  /** tool rows: tool output text shown in the expanded detail. */
  output?: string;
  /** First message of a turn: when the turn started (drives the duration header). */
  turnStartedAt?: number;
  /** Header-carrying message of a finished turn: elapsed ms. */
  durationMs?: number;
  /** Header-carrying message of a stopped turn. */
  stopped?: boolean;
  // approval messages only:
  permissionId?: string;
  permissionType?: string;
  patterns?: string[];
  approvalSessionId?: string;
  approvalState?: "pending" | "once" | "session" | "reject" | "expired";
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  /** Display-only statuses for the demo shell; real ones will come from the agent process. */
  status: "idle" | "running" | "waiting";
  /** Archived threads leave the sidebar lists and live on the Archived settings page. */
  archived?: boolean;
  /** Pinned threads sort to the top of the sidebar list. */
  pinned?: boolean;
  /** Settled threads collect in the sidebar Settled shelf (original thread-settled state). */
  settled?: boolean;
  /** Unread completion marker: cleared when the thread is selected. */
  unread?: boolean;
  /** Thread environment (original ThreadEnvMode): local checkout or a linked worktree. */
  envMode?: "local" | "worktree";
  /** Linked worktree path for worktree threads (display style, ~/...), set once created. */
  workspacePath?: string;
  /** Logical thread group (original ThreadGroup: embedded id+name snapshot). */
  group?: { id: string; name: string };
  /** Owning scheduled task when this thread was created/bound by a scheduled run. */
  scheduledTaskId?: string;
  /** Owning bot slug when this thread lives in a bot workspace (home/session/consolidation). */
  botSlug?: string;
  /** Snoozed until this epoch ms (original snoozedUntil); indefinite uses the 9999 sentinel. */
  snoozedUntil?: number;
  /** Set when a snooze elapses (original woke status) until the thread is visited. */
  wokeAt?: number;
  updatedAt: string;
  branch: string;
  model: string;
  /** e.g. "Worked for 2m 14s" — the collapsible activity header in the original. */
  activityLabel?: string;
  changedFiles?: { count: number; additions: number; deletions: number; dir: string };
  prs?: string[];
  messages: Message[];
}

export interface Project {
  id: string;
  name: string;
  path: string;
  initials: string;
  badgeColor: string;
}

/**
 * Local thread title from the first user message (deviation: the
 * original generates titles with the model; NSH derives locally
 * with no extra round-trip). First line, markdown markers stripped,
 * whitespace collapsed, cut at a word boundary around 48 chars.
 */
export function deriveThreadTitle(text: string): string {
  const firstLine = text.split("\n").find((l) => l.trim()) ?? "";
  const clean = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s?/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "Untitled thread";
  if (clean.length <= 48) return clean;
  const cut = clean.slice(0, 48);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

export const projects: Project[] = [
  { id: "p-t1code", name: "t1-code", path: "~/workspace/t1-code", initials: "T1", badgeColor: "#0d9488" },
  { id: "p-nsh", name: "t1code-nsh", path: "~/workspace/project/t1code-nsh", initials: "NS", badgeColor: "#7c3aed" },
];

export const initialThreads: Thread[] = [
  {
    id: "t-desktop-rewrite",
    projectId: "p-nsh",
    title: "Rewrite t1-code desktop in nsh",
    status: "idle",
    updatedAt: "now",
    branch: "feat/nsh-rewrite",
    model: "opencode (demo)",
    activityLabel: "Worked for 2m 14s",
    changedFiles: { count: 3, additions: 71, deletions: 2, dir: "src" },
    prs: [
      "#8 feat(nsh): native desktop shell",
      "#7 feat(nsh): opencode client",
      "#6 refactor(nsh): persist threads",
    ],
    messages: [
      { id: "m1", role: "user", text: "Use nsh to rewrite t1-code, desktop only for now." },
      {
        id: "m2",
        role: "tool",
        label: "Explored workspace",
        text: "apps/desktop (Electron shell), apps/web (React client), apps/server (orchestration + providers)",
      },
      {
        id: "m3",
        role: "assistant",
        time: "10:35 AM",
        text: [
          "**Plan.** Native nsh desktop shell first, fake data only. Drop the Node server and RPC layers; wire OpenCode directly in a later milestone.",
          "",
          "- **Shell first.** Restore the real desktop UI before features.",
          "- **No server.** Talk to the agent process directly over loopback.",
          "",
          "| Step | State |",
          "| --- | --- |",
          "| UI shell | Done |",
          "| OpenCode client | Wired, demo fallback |",
          "",
          "The composer keeps TeX source editable: $x^2 + y^2 = z^2$.",
        ].join("\n"),
      },
    ],
  },
  {
    id: "t-fix-sidebar",
    projectId: "p-t1code",
    title: "Fix sidebar thread grouping",
    status: "idle",
    updatedAt: "2h",
    branch: "fix/sidebar-grouping",
    model: "opencode (demo)",
    messages: [
      { id: "m4", role: "user", text: "Threads in a project should group by status, not by host." },
      { id: "m5", role: "assistant", time: "9:12 AM", text: "Demo data only in this milestone — no agent is connected yet." },
    ],
  },
  {
    id: "t-approval",
    projectId: "p-t1code",
    title: "Review approval flow",
    status: "waiting",
    updatedAt: "1d",
    branch: "main",
    model: "opencode (demo)",
    messages: [
      { id: "m6", role: "user", text: "Show me the permission modes again." },
      { id: "m7", role: "assistant", time: "Yesterday", text: "Waiting state is demo-only here; approvals will come from the real agent process later." },
    ],
  },
];

export const demoPatch = [
  "diff --git a/App.tsx b/App.tsx",
  "--- a/App.tsx",
  "+++ b/App.tsx",
  "@@ -1,2 +1,2 @@",
  ' import { mount } from "nsh";',
  "-// old demo counter",
  "+// t1code-nsh desktop shell (demo data)",
].join("\n");

export const demoFiles: string[] = [
  "App.tsx",
  "App.test.tsx",
  "src/",
  "  data.ts",
  "  Sidebar.tsx",
  "  ThreadView.tsx",
  "  RightPanel.tsx",
  "ext/t1code-nsh-native/src/lib.rs",
  "nsh.json",
];

export const demoTerminalLines = [
  "t1code-nsh demo terminal (no shell attached yet)",
  "$ nsh check",
  "ok demo only — real PTY/process wiring lands with the OpenCode milestone",
  "",
].join("\n");