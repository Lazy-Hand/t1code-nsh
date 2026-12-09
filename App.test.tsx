// `nsh test` runs this file headless: sending tries real OpenCode first and
// falls back to a demo reply (with the reason) when unavailable — this
// asserts that degradation is visible, whichever path the machine takes.
import { expect, open, test } from "nsh/test";
import { STORAGE_KEY } from "./src/persistence";

test("shows a thread and replies to a message (real or demo fallback)", async () => {
  // Desktop viewport: the default headless size is a phone (390pt), which
  // squeezes the right panel out of the three-pane layout.
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  expect(app.texts()).toContain("Rewrite t1-code desktop in nsh");
  expect(app.texts()).toContain("Use nsh to rewrite t1-code, desktop only for now.");

  await app.press("Fix sidebar thread grouping");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Threads in a project should group by status")),
    { timeout: 15000 },
  );

  await app.type("Ask anything. @ files, $ skills, / commands", "hello from test");
  await app.press("Send message");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("hello from test")),
  );
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("Demo reply")) ||
      app.texts().some((t) => t.startsWith("OpenCode unavailable")),
    { timeout: 30000 },
  );
  const replied =
    app.texts().some((t) => t.includes("Demo reply")) ||
    app.texts().some((t) => t.startsWith("OpenCode unavailable")) === false;
  expect(app.texts().some((t) => t.includes("hello from test"))).toBe(true);
  expect(replied === true || app.texts().some((t) => t.includes("Demo reply"))).toBe(true);

  // Header buttons: PanelBottom toggles the terminal drawer,
  // SquareMenu toggles the details popover, PanelRight the third column.
  await app.press("Toggle terminal drawer");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Shell over pipes")),
    { timeout: 15000 },
  );
  await app.press("Toggle terminal drawer");
  await app.press("Toggle thread details");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in editor")), {
    timeout: 15000,
  });
  await app.press("Changes");
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("diff head") || t.includes("git diff HEAD")) ||
      app.texts().some((t) => t.includes("Demo patch")),
    { timeout: 15000 },
  );
  await app.press("text:Terminal");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Shell over pipes")),
    { timeout: 15000 },
  );
  await app.press("text:Files");
  // Real listing (project path note) or demo fallback — either proves the
  // panel loaded; which one depends on host fs/process availability.
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("App.tsx")) ||
      app.texts().some((t) => t.includes("— /Users/")) ||
      app.texts().some((t) => t.includes("Demo file tree")),
    { timeout: 15000 },
  );
});

test("loads persisted threads from storage", async () => {
  const persisted = JSON.stringify({
    threads: [
      {
        id: "t-persisted",
        projectId: "p-nsh",
        title: "Persisted thread from storage",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: "opencode (demo)",
        messages: [
          { id: "pm1", role: "user", text: "restored message" },
        ],
      },
    ],
    selectedId: "t-persisted",
    sessions: {},
  });
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [STORAGE_KEY]: persisted },
  });
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Persisted thread from storage")),
    { timeout: 15000 },
  );
  await app.waitUntil(() => app.texts().some((t) => t.includes("restored message")), {
    timeout: 15000,
  });
});

test("appearance settings: open, switch scheme/accent/width, close", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Colors & themes")), {
    timeout: 15000,
  });
  await app.press("Dark");
  await app.press("Teal accent");
  await app.press("Blue-orange");
  await app.press("Wide >> nth=0");
  await app.press("Bars");
  await app.press("Close settings");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Worked for")),
    { timeout: 15000 },
  );
});

test("parseStreamSnapshot extracts text/tools/completion", async () => {
  const {
    parseStreamSnapshot,
    basicAuthHeader,
    lastAssistantId,
    newSseState,
    parseSseFrames,
    applySseEvent,
    sseText,
    sessionStatusIdle,
  } = await import("./src/agent");
  expect(basicAuthHeader("pw")).toBe("Basic " + btoa("opencode:pw"));
  const running = parseStreamSnapshot({
    data: [
      { info: { role: "user" }, parts: [{ type: "text", text: "hi" }] },
      {
        info: { role: "assistant", time: { created: 1 } },
        parts: [
          { type: "step-start" },
          { type: "text", text: "partial" },
          {
            type: "tool",
            id: "prt1",
            tool: "bash",
            state: { status: "running" },
          },
        ],
      },
    ],
  });
  expect(running.found).toBe(true);
  expect(running.text).toBe("partial");
  expect(running.completed).toBe(false);
  expect(running.tools).toEqual([
    { id: "prt1", label: "bash", text: "running" },
  ]);
  const done = parseStreamSnapshot([
    {
      info: { role: "assistant", time: { completed: 2 } },
      parts: [{ type: "text", text: "final" }],
    },
  ]);
  expect(done.completed).toBe(true);
  expect(done.text).toBe("final");
  expect(parseStreamSnapshot({ data: [] }).found).toBe(false);
  // Excluding the previous turn's assistant id must not resurrect its
  // (already completed) reply as the new turn's result.
  const twoTurns = [
    {
      info: { id: "msg_old", role: "assistant", time: { completed: 1 } },
      parts: [{ type: "text", text: "old reply" }],
    },
    {
      info: { id: "msg_new", role: "assistant", time: { created: 2 } },
      parts: [{ type: "text", text: "new partial" }],
    },
  ];
  expect(lastAssistantId(twoTurns)).toBe("msg_new");
  const excluded = parseStreamSnapshot(twoTurns, "msg_old");
  expect(excluded.text).toBe("new partial");
  expect(excluded.completed).toBe(false);
  expect(parseStreamSnapshot(twoTurns, "msg_new").text).toBe("old reply");
  expect(
    parseStreamSnapshot([twoTurns[0]], "msg_old").found,
  ).toBe(false);
  // A still-running previous assistant (created before this submit)
  // must be skipped by the since filter even without an id baseline.
  const stillRunningPrev = parseStreamSnapshot(
    [
      {
        info: { id: "msg_prev", role: "assistant", time: { created: 1000 } },
        parts: [{ type: "text", text: "prev partial" }],
      },
    ],
    null,
    5000,
  );
  expect(stillRunningPrev.found).toBe(false);

  // SSE reducer: user text parts ignored, deltas accumulate, idle ends.
  const state = newSseState();
  const frames = parseSseFrames(
    'data: {"type":"message.updated","properties":{"sessionID":"s1","info":{"id":"m1","role":"assistant"}}}\n\n' +
      'data: {"type":"message.part.updated","properties":{"sessionID":"s1","part":{"id":"p1","messageID":"m1","type":"text","text":""}}}\n\n' +
      'data: {"type":"message.part.delta","properties":{"sessionID":"s1","messageID":"m1","partID":"p1","field":"text","delta":"Hel"}}\n\n' +
      'data: {"type":"message.part.delta","properties":{"sessionID":"s1","messageID":"m1","partID":"p1","field":"text","delta":"lo"}}\n\npartial-fr',
  );
  expect(frames.events.length).toBe(4);
  expect(frames.rest).toBe("partial-fr");
  for (const ev of frames.events) applySseEvent(state, ev, "s1");
  expect(sseText(state)).toBe("Hello");
  applySseEvent(
    state,
    {
      type: "message.part.updated",
      properties: {
        sessionID: "s1",
        part: { id: "p2", messageID: "m1", type: "text", text: "USER-ECHO-SKIP" },
      },
    },
    "other-session",
  );
  expect(sseText(state)).toBe("Hello");
  applySseEvent(
    state,
    { type: "session.idle", properties: { sessionID: "s1" } },
    "s1",
  );
  expect(state.idle).toBe(true);
  // Reasoning deltas must not leak into the visible text: the delta
  // event carries field:"text" even for reasoning parts, so routing
  // is by the part type registered at creation.
  const rs = newSseState();
  applySseEvent(
    rs,
    {
      type: "message.updated",
      properties: {
        sessionID: "s1",
        info: { id: "m9", role: "assistant" },
      },
    },
    "s1",
  );
  applySseEvent(
    rs,
    {
      type: "message.part.updated",
      properties: {
        sessionID: "s1",
        part: { id: "rp1", messageID: "m9", type: "reasoning", text: "" },
      },
    },
    "s1",
  );
  applySseEvent(
    rs,
    {
      type: "message.part.delta",
      properties: {
        sessionID: "s1",
        messageID: "m9",
        partID: "rp1",
        field: "text",
        delta: "secret thinking",
      },
    },
    "s1",
  );
  expect(sseText(rs)).toBe("");
  expect(rs.reasoningByPart.get("rp1")).toBe("secret thinking");
  // Multi-step turn: intermediate assistant completed with no text,
  // final assistant carries the answer; session status decides done.
  const multiStep = [
    {
      info: { id: "a1", role: "assistant", time: { created: 10, completed: 20 } },
      parts: [{ type: "tool", id: "t1", tool: "bash", state: { status: "completed" } }],
    },
    {
      info: { id: "a2", role: "assistant", time: { created: 30, completed: 40 } },
      parts: [{ type: "text", text: "ls output summary" }],
    },
  ];
  expect(parseStreamSnapshot(multiStep).text).toBe("ls output summary");
  expect(sessionStatusIdle({ s1: { type: "busy" } }, "s1")).toBe(false);
  expect(sessionStatusIdle({ s1: { type: "idle" } }, "s1")).toBe(true);
  expect(sessionStatusIdle({}, "s1")).toBeNull();
  expect(sessionStatusIdle(null, "s1")).toBeNull();
  // permission.asked folds into pendingPermissions exactly once.
  const ps = newSseState();
  const permEvent = {
    type: "permission.asked",
    properties: {
      id: "per_1",
      sessionID: "s1",
      permission: "bash",
      patterns: ["ls"],
      metadata: { command: "ls" },
    },
  };
  applySseEvent(ps, permEvent, "s1");
  applySseEvent(ps, permEvent, "s1");
  expect(ps.pendingPermissions).toEqual([
    { id: "per_1", sessionID: "s1", permission: "bash", patterns: ["ls"] },
  ]);
});

test("persisted pending approvals load as expired", async () => {
  const persisted = JSON.stringify({
    threads: [
      {
        id: "t-exp",
        projectId: "p-nsh",
        title: "Expiry check",
        status: "idle",
        updatedAt: "now",
        branch: "main",
        model: "opencode (demo)",
        messages: [
          {
            id: "ap1",
            role: "approval",
            text: "ls",
            permissionId: "per_old",
            permissionType: "bash",
            patterns: ["ls"],
            approvalSessionId: "ses_old",
            approvalState: "pending",
          },
        ],
      },
    ],
    selectedId: "t-exp",
    sessions: {},
  });
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [STORAGE_KEY]: persisted },
  });
  await app.waitUntil(() => app.texts().some((t) => t.includes("Expired")), {
    timeout: 15000,
  });
});
