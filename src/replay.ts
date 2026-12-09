import type { PermissionRequest, StreamHandlers, StreamToolPart } from "./agent";
import { REPLAY_SCENARIOS } from "./replayTranscripts";

// Offline replay transport, ported from the original's dev replay agent
// (apps/server/scripts/dev-replay-agent.ts): recorded ACP transcripts
// play back as streaming text/tool/permission events, so the whole UI
// runs without a real model. Each scenario is a "model" of the
// synthetic "replay" provider. The bench-stream scenario (351KB of
// frames) is intentionally not embedded. Plan frames have no NSH
// counterpart yet and are skipped.

export interface ReplayEntry {
  type?: string;
  frame?: {
    kind?: string;
    method?: string;
    params?: unknown;
    result?: unknown;
    [key: string]: unknown;
  };
  afterMs?: number;
  [key: string]: unknown;
}

interface ReplayFrame {
  kind?: string;
  method?: string;
  params?: unknown;
  result?: unknown;
}

interface ReplayTurn {
  frames: { frame: ReplayFrame; afterMs?: number }[];
  stopReason: string;
}

const REPLAYED_UPDATES = new Set([
  "agent_message_chunk",
  "agent_thought_chunk",
  "tool_call",
  "tool_call_update",
  "plan",
  "plan_update",
  "plan_removed",
  "session_info_update",
  "usage_update",
]);

const REPLAYED_REQUESTS = new Set([
  "session/request_permission",
  "elicitation/create",
]);

const CHUNK_DELAY_MS = 30;
const FRAME_DELAY_MS = 250;
const MAX_RECORDED_DELAY_MS = 2000;
const WORDS_PER_CHUNK = 3;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Split streamed text into small chunks so the client sees real deltas. */
export function streamChunks(text: string): string[] {
  const words = text.match(/\S+\s*|\s+/g) ?? [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += WORDS_PER_CHUNK) {
    chunks.push(words.slice(i, i + WORDS_PER_CHUNK).join(""));
  }
  return chunks.length === 0 ? [text] : chunks;
}

function isReplayedFrame(frame: ReplayFrame): boolean {
  if (frame.kind === "request") return REPLAYED_REQUESTS.has(frame.method ?? "");
  if (frame.kind !== "notification" || frame.method !== "session/update") {
    return false;
  }
  const update = (frame.params as { update?: { sessionUpdate?: unknown } } | undefined)
    ?.update;
  return typeof update?.sessionUpdate === "string" && REPLAYED_UPDATES.has(update.sessionUpdate);
}

/** Split recorded entries into the turns that follow each session/prompt. */
export function parseReplayTurns(entries: ReplayEntry[]): ReplayTurn[] {
  const turns: ReplayTurn[] = [];
  let turn: ReplayTurn | undefined;
  for (const entry of entries) {
    const frame = entry.frame;
    if (!frame) continue;
    if (
      entry.type === "expect_outbound" &&
      frame.kind === "request" &&
      frame.method === "session/prompt"
    ) {
      turn = { frames: [], stopReason: "end_turn" };
      turns.push(turn);
      continue;
    }
    if (entry.type !== "emit_inbound" || turn === undefined) continue;
    if (frame.kind === "response" && frame.method === "session/prompt") {
      const stopReason = (frame.result as { stopReason?: unknown } | undefined)
        ?.stopReason;
      if (typeof stopReason === "string") turn.stopReason = stopReason;
      turn = undefined;
      continue;
    }
    if (isReplayedFrame(frame)) {
      turn.frames.push(
        entry.afterMs === undefined ? { frame } : { frame, afterMs: entry.afterMs },
      );
    }
  }
  return turns;
}

/** Fills live session/workspace/tool ids so repeated turns add fresh rows. */
function materialize(
  value: unknown,
  live: { sessionId: string; workspace: string; turnKey: string },
): unknown {
  if (typeof value === "string") {
    return value.replaceAll("<workspace>", () => live.workspace);
  }
  if (Array.isArray(value)) return value.map((e) => materialize(e, live));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      key === "sessionId"
        ? live.sessionId
        : key === "toolCallId"
          ? `${live.turnKey}-${String(entry)}`
          : materialize(entry, live),
    ]),
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.min(ms, MAX_RECORDED_DELAY_MS)));
}

interface PendingPermission {
  resolve: (reply: "once" | "always" | "reject") => void;
  options: { optionId: string; kind: string }[];
}

const pendingPermissions = new Map<string, PendingPermission>();
let permissionSeq = 0;

/** Route a UI permission reply to the waiting replay turn. */
export function resolveReplayPermission(
  permissionId: string,
  reply: "once" | "always" | "reject",
): boolean {
  const pending = pendingPermissions.get(permissionId);
  if (!pending) return false;
  pendingPermissions.delete(permissionId);
  pending.resolve(reply);
  return true;
}

// Cancellation: stopGeneration marks the session key; the frame loop
// checks between frames/chunks and permission waits race a cancel
// promise so a stopped replay turn ends promptly with partial text.
const cancelledTurns = new Set<string>();
const cancelWaiters = new Map<string, () => void>();

export function cancelReplayTurn(sessionKey: string): void {
  cancelledTurns.add(sessionKey);
  cancelWaiters.get(sessionKey)?.();
}

export function clearReplayCancel(sessionKey: string): void {
  cancelledTurns.delete(sessionKey);
  cancelWaiters.delete(sessionKey);
}

function raceWithCancel<T>(
  sessionKey: string,
  promise: Promise<T>,
  fallback: T,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      cancelWaiters.set(sessionKey, () => resolve(fallback));
    }),
  ]).then((v) => {
    cancelWaiters.delete(sessionKey);
    return v;
  });
}

const turnsCache = new Map<string, ReplayTurn[]>();
function loadTurns(scenarioId: string): ReplayTurn[] {
  const cached = turnsCache.get(scenarioId);
  if (cached) return cached;
  const scenario =
    REPLAY_SCENARIOS.find((s) => s.id === scenarioId) ?? REPLAY_SCENARIOS[0];
  const turns = parseReplayTurns(scenario.entries);
  turnsCache.set(scenarioId, turns);
  return turns;
}

const promptCounts = new Map<string, number>();

/**
 * Play the next recorded turn for a scenario into the streaming handlers.
 * Returns the accumulated assistant text for the turn.
 */
export async function playReplayTurn(
  sessionKey: string,
  scenarioId: string,
  liveSessionId: string,
  workspace: string,
  handlers: StreamHandlers,
): Promise<string> {
  const count = promptCounts.get(sessionKey) ?? 0;
  const turns = loadTurns(scenarioId);
  const turn = turns[count % Math.max(turns.length, 1)];
  promptCounts.set(sessionKey, count + 1);
  if (!turn) return "";
  const turnKey = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const live = { sessionId: liveSessionId, workspace, turnKey };
  const toolLabels = new Map<string, string>();
  let text = "";
  let reasoning = "";
  let shownReal = false;
  const emitText = (full: string) => {
    text = full;
    shownReal = true;
    handlers.onText(full);
  };
  for (const recorded of turn.frames) {
    if (cancelledTurns.has(sessionKey)) return text;
    const frame = materialize(recorded.frame, live) as ReplayFrame;
    if (frame.kind === "request") {
      await delay(recorded.afterMs ?? FRAME_DELAY_MS);
      const params = (frame.params ?? {}) as Record<string, unknown>;
      const permId = `replay-perm-${++permissionSeq}`;
      let reply: "once" | "always" | "reject" = "reject";
      if (frame.method === "session/request_permission") {
        const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
        const title =
          typeof toolCall.title === "string" ? toolCall.title : "Tool call";
        const rawInput = toolCall.rawInput as Record<string, unknown> | undefined;
        const command =
          rawInput && typeof rawInput.command === "string"
            ? rawInput.command
            : title;
        const options = Array.isArray(params.options)
          ? (params.options as { optionId: string; kind: string }[])
          : [];
        handlers.onPermission?.({
          id: permId,
          sessionID: liveSessionId,
          permission:
            typeof toolCall.kind === "string" ? toolCall.kind : "tool",
          patterns: [command],
        });
        reply = await raceWithCancel(
          sessionKey,
          new Promise<"once" | "always" | "reject">((resolve) => {
            pendingPermissions.set(permId, {
              resolve,
              options,
            });
          }),
          "reject",
        );
        if (cancelledTurns.has(sessionKey)) {
          pendingPermissions.delete(permId);
          return text;
        }
        const chosen = options.find(
          (o) =>
            o.kind ===
            (reply === "reject"
              ? "reject_once"
              : reply === "always"
                ? "allow_always"
                : "allow_once"),
        );
        const rejected =
          reply === "reject" || !chosen || chosen.kind.startsWith("reject");
        if (rejected) {
          const tcId =
            typeof toolCall.toolCallId === "string"
              ? toolCall.toolCallId
              : `${turnKey}-perm`;
          handlers.onTool({
            id: tcId,
            label: toolLabels.get(tcId) ?? title,
            text: "failed",
          });
          return text;
        }
        continue;
      }
      // elicitation/create (question): surface as a permission-style card;
      // any allow answer continues the recorded turn.
      const message =
        typeof params.message === "string" ? params.message : "Input requested";
      handlers.onPermission?.({
        id: permId,
        sessionID: liveSessionId,
        permission: "question",
        patterns: [message],
      });
      reply = await raceWithCancel(
        sessionKey,
        new Promise<"once" | "always" | "reject">((resolve) => {
          pendingPermissions.set(permId, { resolve, options: [] });
        }),
        "reject",
      );
      if (cancelledTurns.has(sessionKey)) {
        pendingPermissions.delete(permId);
        return text;
      }
      if (reply === "reject") return text;
      continue;
    }
    const update = (frame.params as { update?: Record<string, unknown> } | undefined)
      ?.update;
    if (!update) continue;
    const kind = update.sessionUpdate;
    if (kind === "agent_message_chunk" || kind === "agent_thought_chunk") {
      const content = update.content as { type?: string; text?: string } | undefined;
      const chunkText =
        content?.type === "text" && typeof content.text === "string"
          ? content.text
          : undefined;
      const firstDelay =
        recorded.afterMs ??
        (chunkText === undefined ? FRAME_DELAY_MS : CHUNK_DELAY_MS);
      const chunks = chunkText === undefined ? [undefined] : streamChunks(chunkText);
      for (const [index, chunk] of chunks.entries()) {
        await delay(index === 0 ? firstDelay : CHUNK_DELAY_MS);
        if (cancelledTurns.has(sessionKey)) return text;
        if (chunk === undefined) continue;
        if (kind === "agent_message_chunk") {
          emitText(text + chunk);
        } else {
          reasoning += chunk;
          if (!shownReal) {
            if (handlers.onReasoning) {
              handlers.onReasoning(reasoning);
            } else {
              const tail = reasoning.trim().slice(-200);
              const cut = tail.indexOf(" ");
              handlers.onText(`Working… ${cut > 0 ? tail.slice(cut + 1) : tail}`);
            }
          }
        }
      }
      continue;
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      await delay(recorded.afterMs ?? FRAME_DELAY_MS);
      const toolCallId =
        typeof update.toolCallId === "string" ? update.toolCallId : turnKey;
      const label =
        (typeof update.title === "string" && update.title) ||
        (typeof update.kind === "string" && update.kind) ||
        toolLabels.get(toolCallId) ||
        "tool";
      toolLabels.set(toolCallId, label);
      const rawInput = update.rawInput as Record<string, unknown> | undefined;
      const detail =
        rawInput && typeof rawInput.command === "string"
          ? rawInput.command
          : rawInput && typeof rawInput.path === "string"
            ? rawInput.path
            : undefined;
      handlers.onTool({
        id: toolCallId,
        label,
        text: typeof update.status === "string" ? update.status : "",
        ...(typeof update.kind === "string" ? { tool: update.kind } : {}),
        ...(detail ? { detail } : {}),
      });
      continue;
    }
    // plan / usage / session_info updates: no NSH surface yet, skipped.
    await delay(recorded.afterMs ?? FRAME_DELAY_MS);
  }
  return text;
}

/** The synthetic provider entry shown in the model picker. */
export const REPLAY_PROVIDER = {
  id: "replay",
  name: "Replay (dev)",
  models: REPLAY_SCENARIOS.map((s) => ({ id: s.id, label: s.name })),
};