// `nsh test` runs this file headless: sending tries real OpenCode first and
// falls back to a demo reply (with the reason) when unavailable — this
// asserts that degradation is visible, whichever path the machine takes.
import { expect, open, test } from "nsh/test";
import { formatDayAwareTimestamp, formatWorkingDuration } from "./src/i18n";
import {
  GENERAL_STORAGE_KEY,
  MODEL_PREFS_KEY,
  parseGeneralSettings,
  parseProjectSettings,
  parseProviderInstances,
  PROVIDER_INSTANCES_KEY,
  PROVIDER_PROBES_KEY,
  TEXT_GENERATORS_KEY,
  USAGE_SOURCES_KEY,
  deriveInstanceId,
  deriveAvailableInstanceId,
  validateInstanceId,
  resolveWizardNavigation,
  STORAGE_KEY,
  PROJECT_SETTINGS_KEY,
  WORKTREE_SETTINGS_KEY,
  SOURCE_CONTROL_SETTINGS_KEY,
  THREAD_DEFAULTS_KEY,
  SCHEDULED_TASKS_KEY,
  BOTS_KEY,
  SECRET_PROVIDERS_KEY,
  DEVICE_HOSTS_KEY,
  LABS_SETTINGS_KEY,
  SNAP_SHOT_SETTINGS_KEY,
  BROWSER_SETTINGS_KEY,
  MCP_SERVERS_STORAGE_KEY,
  ENVIRONMENTS_STORAGE_KEY,
} from "./src/persistence";
import { deriveThreadTitle, type Message } from "./src/data";
import { parseT3ProjectScripts } from "./src/workspace";
import {
  toolRunAt,
  toolRunSummaryParts,
} from "./src/ThreadView";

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
  // SquareMenu toggles the resident details card, PanelRight the third
  // column. The card is visible by default in the wide state.
  await app.press("Toggle terminal drawer");
  await app.waitFor("label:Terminal");
  await app.press("Toggle terminal drawer");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
  await app.press("Changes");
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("diff head") || t.includes("git diff HEAD")) ||
      app.texts().some((t) => t.includes("Demo patch")),
    { timeout: 15000 },
  );
  await app.press("label:New panel tab");
  await app.press("text:Terminal");
  await app.waitFor("label:Terminal");
  await app.press("label:New panel tab");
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
  await app.waitUntil(() => app.texts().some((t) => t.includes("Color scheme")), {
    timeout: 15000,
  });
  await app.press("Dark");
  await app.press("Grove");
  // Diff colors lives on the Diffs page in the original.
  await app.press("Diffs & pull requests");
  await app.press("label:Diff colors");
  await app.press("Blue & orange");
  await app.press("Appearance");
  await app.press("label:Chat width");
  await app.press("Wide >> nth=0");
  await app.press("label:Effort display");
  await app.press("Bars");
  await app.press("Close settings");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Worked for")),
    { timeout: 15000 },
  );
});

test("built-in themes have full palettes and persist all 6 themeIds", async () => {
  const {
    APPEARANCE_STORAGE_KEY,
    BUILT_IN_THEME_PALETTES,
    DEFAULT_APPEARANCE,
    loadAppearance,
    saveAppearance,
  } = await import("./src/theme");
  expect(BUILT_IN_THEME_PALETTES.map((x) => x.id)).toEqual([
    "default",
    "t3-chat",
    "grove",
    "ocean",
    "ember",
    "iris",
  ]);
  for (const theme of BUILT_IN_THEME_PALETTES) {
    for (const key of ["background", "foreground", "sidebar", "message", "border", "primary"]) {
      expect(typeof theme.light[key]).toBe("string");
      expect(typeof theme.dark[key]).toBe("string");
    }
    await saveAppearance({ ...DEFAULT_APPEARANCE, themeId: theme.id, accent: theme.accent, mode: "dark" });
    const loaded = await loadAppearance();
    expect(loaded.themeId).toBe(theme.id);
    expect(loaded.accent).toBe(theme.accent);
    expect(loaded.mode).toBe("dark");
  }
  const { Storage } = await import("nsh");
  await Storage.removeItem(APPEARANCE_STORAGE_KEY);
});

test("projectMonogram derives t1-code style initials and 14%-tinted palette", async () => {
  const { projectMonogram, projectMonogramStyle } = await import("./src/data");
  expect(projectMonogram("t1-code")).toBe("T1");
  expect(projectMonogram("t1code-nsh")).toBe("T1");
  expect(projectMonogram("my app")).toBe("MA");
  expect(projectMonogram("我的项目")).toBe("我");
  const light = projectMonogramStyle("t1code-nsh", "light");
  const dark = projectMonogramStyle("t1code-nsh", "dark");
  expect(light.text).toBe("T1");
  expect(light.bg).toContain("0.14)");
  expect(light.fg).not.toBe(dark.fg);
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
    sessionActiveV2Idle,
    parseProviderCatalog,
    parseStreamSnapshotV2,
    parsePermissionRequestV2,
    parseV2ModelList,
    toV2Rules,
    permissionRulesForMode,
    toolDisplayLabel,
    thoughtPreviewLine,
    toolInputDetail,
    buildV1Parts,
    buildV2Prompt,
    isTextAttachment,
    parseSlashCommand,
    parseSlashCommands,
    parseSkills,
    skillMentionsOf,
  } = await import("./src/agent");
  const { t: tr, setLanguageSetting, formatDuration } = await import(
    "./src/i18n"
  );
  setLanguageSetting("zh");
  expect(tr("Search")).toBe("搜索");
  expect(tr("%{count} changed files", { count: 3 })).toBe("3 个已更改文件");
  expect(formatDuration(5800)).toBe("5.8 秒");
  expect(formatDuration(125000)).toBe("2分 5秒");
  expect(formatDuration(500)).toBe("500毫秒");
  setLanguageSetting("en");
  expect(tr("Search")).toBe("Search");
  expect(formatDuration(5800)).toBe("5.8s");
  expect(formatDuration(125000)).toBe("2m 5s");
  expect(formatDuration(3723000)).toBe("1h 2m 3s");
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
  // v2 shapes: grouped model list, message snapshot, permission parse.
  const v2Models = parseV2ModelList({
    data: [
      { modelID: "big-pickle", providerID: "opencode", name: "Big Pickle" },
      { id: "other-1", providerID: "opencode" },
      { modelID: "grok-1", providerID: "xai", name: "Grok" },
    ],
  });
  expect(v2Models.map((p) => p.id)).toEqual(["opencode", "xai"]);
  expect(v2Models[0].models).toEqual([
    { id: "big-pickle", label: "Big Pickle" },
    { id: "other-1", label: "other-1" },
  ]);
  expect(toV2Rules([{ permission: "bash", pattern: "*", action: "ask" }])).toEqual([
    { action: "bash", resource: "*", effect: "ask" },
  ]);
  const v2Snap = parseStreamSnapshotV2({
    data: [
      { id: "e2", type: "idle", time: { created: 50 } },
      {
        id: "a2",
        type: "assistant",
        time: { created: 40, completed: 45 },
        content: [
          { type: "reasoning", text: "" },
          { type: "text", text: "final answer" },
          { type: "tool", id: "c1", name: "bash", state: { status: "completed" } },
        ],
      },
      {
        id: "a1",
        type: "assistant",
        time: { created: 10, completed: 20 },
        content: [{ type: "tool", id: "c0", name: "read", state: { status: "completed" } }],
      },
    ],
  });
  expect(v2Snap.text).toBe("final answer");
  expect(v2Snap.completed).toBe(true);
  expect(v2Snap.tools).toEqual([{ id: "c1", label: "bash", text: "completed" }]);
  expect(
    parsePermissionRequestV2({
      id: "per_1",
      sessionID: "s1",
      action: "edit",
      resources: ["probe-x.txt"],
    }),
  ).toEqual({
    id: "per_1",
    sessionID: "s1",
    permission: "edit",
    patterns: ["probe-x.txt"],
  });
  // Work-row labels (original presentation verbs) + thought preview.
  expect(toolDisplayLabel("bash", "bash", "ls -la", "running")).toBe("Running command");
  expect(toolDisplayLabel("bash", "bash", "ls -la", "completed")).toBe("Ran command");
  expect(toolDisplayLabel("read", "read", "src/a.ts", "completed")).toBe(
    "Read file src/a.ts",
  );
  expect(toolDisplayLabel("edit", "edit", undefined, "pending")).toBe("Editing file");
  expect(toolDisplayLabel("Read package.json", "Read package.json", undefined, "completed")).toBe(
    "Read package.json",
  );
  expect(toolInputDetail({ command: "ls -la" })).toBe("ls -la");
  expect(toolInputDetail({ filePath: "/x/y.ts" })).toBe("/x/y.ts");
  expect(toolInputDetail("nope")).toBeUndefined();
  expect(isTextAttachment("text/plain", "a.txt")).toBe(true);
  expect(isTextAttachment("application/octet-stream", "a.md")).toBe(true);
  expect(isTextAttachment("image/png", "a.png")).toBe(false);
  expect(parseSlashCommands({ data: [{ name: "review", description: "review changes" }, { name: "compact" }] })[0].name).toBe("compact");
  expect(parseSlashCommands({ data: [{ name: "review", description: "review changes" }] }).length).toBe(2);
  expect(parseSkills({ data: [{ id: "z", name: "zeta" }, { id: "a", name: "alpha" }] }).map((s) => s.id)).toEqual(["a", "z"]);
  expect(parseSlashCommand("/review branch x")).toEqual({ name: "review", args: "branch x" });
  expect(parseSlashCommand("hello")).toBeNull();
  expect(skillMentionsOf("use $frontend-doctor please")).toEqual(["frontend-doctor"]);
  expect(skillMentionsOf("costs $5 and $10")).toEqual([]);
  const v2Text = buildV2Prompt("hi", [
    { name: "note.txt", mime: "text/plain", size: 5, textContent: "hello body" },
  ]);
  expect(v2Text.text).toContain("[Attached file: note.txt]");
  expect(v2Text.text).toContain("hello body");
  expect(v2Text.files).toBeUndefined();
  const v2Img = buildV2Prompt("hi", [
    { name: "cat.png", mime: "image/png", size: 4, dataUrl: "data:image/png;base64,AAAA" },
  ]);
  expect(v2Img.files).toEqual([
    { uri: "data:image/png;base64,AAAA", name: "cat.png" },
  ]);
  const v1 = buildV1Parts("hi", [
    { name: "note.txt", mime: "text/plain", size: 5, dataUrl: "data:text/plain;base64,aGk=" },
    { name: "big.bin", mime: "application/octet-stream", size: 30 * 1024 * 1024, dataUrl: "data:x" },
    { name: "app.exe", mime: "application/octet-stream", size: 10, dataUrl: "data:y" },
  ]);
  expect(v1).toEqual([
    { type: "text", text: "hi" },
    {
      type: "file",
      mime: "text/plain",
      filename: "note.txt",
      url: "data:text/plain;base64,aGk=",
    },
  ]);
  expect(thoughtPreviewLine("**Checking the files**\nthen more detail here")).toBe(
    "Checking the files",
  );
  expect(thoughtPreviewLine("First sentence. Second one.")).toBe("First sentence.");
  expect(thoughtPreviewLine("plain thought without terminator")).toBe(
    "plain thought without terminator",
  );
  // Model catalog parsing + permission mode rulesets.
  const catalog = parseProviderCatalog({
    all: [
      {
        id: "opencode",
        name: "OpenCode",
        models: {
          "big-pickle": { id: "big-pickle", name: "Big Pickle" },
          plain: {},
        },
      },
      { id: "xai", name: "SpaceXSI", models: { grok: { id: "grok", name: "Grok" } } },
    ],
    connected: ["opencode"],
    default: { opencode: "big-pickle" },
  });
  expect(catalog.connected).toEqual(["opencode"]);
  expect(catalog.providers[0].models).toEqual([
    { id: "big-pickle", label: "Big Pickle" },
    { id: "plain", label: "plain" },
  ]);
  expect(catalog.defaults.opencode).toBe("big-pickle");
  // Non-connected providers are dropped before building model lists.
  expect(catalog.providers.map((p) => p.id)).toEqual(["opencode"]);
  const fromConfig = parseProviderCatalog({
    providers: [
      {
        id: "opencode",
        name: "OpenCode",
        models: { "big-pickle": { id: "big-pickle", name: "Big Pickle" } },
      },
    ],
    default: { opencode: "big-pickle" },
  });
  expect(fromConfig.providers[0].models).toEqual([
    { id: "big-pickle", label: "Big Pickle" },
  ]);
  expect(permissionRulesForMode("full")).toEqual([
    { permission: "*", pattern: "*", action: "allow" },
    { permission: "external_directory", pattern: "*", action: "allow" },
  ]);
  const autoRules = permissionRulesForMode("auto-edits");
  expect(autoRules[autoRules.length - 1]).toEqual({
    permission: "edit",
    pattern: "*",
    action: "allow",
  });
  expect(permissionRulesForMode("supervised").length).toBeGreaterThan(10);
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
  expect(parseStreamSnapshot(multiStep).assistantId).toBe("a2");
  const toolOut = parseStreamSnapshot([
    {
      info: { id: "msg_x", role: "assistant", time: { completed: 9 } },
      parts: [
        {
          type: "tool",
          id: "prt9",
          tool: "bash",
          state: {
            status: "completed",
            input: { command: "ls -la" },
            output: "a.txt\nb.txt",
          },
        },
      ],
    },
  ]);
  expect(toolOut.assistantId).toBe("msg_x");
  expect(toolOut.tools).toEqual([
    {
      id: "prt9",
      label: "bash",
      text: "completed",
      detail: "ls -la",
      output: "a.txt\nb.txt",
    },
  ]);
  expect(sessionStatusIdle({ s1: { type: "busy" } }, "s1")).toBe(false);
  expect(sessionStatusIdle({ s1: { type: "idle" } }, "s1")).toBe(true);
  expect(sessionStatusIdle({}, "s1")).toBeNull();
  expect(sessionStatusIdle(null, "s1")).toBeNull();
  expect(sessionActiveV2Idle({ data: {} }, "s1")).toBe(true);
  expect(
    sessionActiveV2Idle({ data: { s1: { type: "running" } } }, "s1"),
  ).toBe(false);
  expect(sessionActiveV2Idle({ data: { s2: { type: "running" } } }, "s1")).toBe(
    true,
  );
  expect(sessionActiveV2Idle(null, "s1")).toBeNull();
  expect(parseGeneralSettings(null)).toEqual({
    timestampFormat: "locale",
    confirmThreadDelete: true,
    confirmThreadArchive: false,
    confirmThreadUnpin: false,
    confirmTerminalClose: true,
    sidebarRowLayout: {},
    threadDetailsItems: {},
    sideThreadOpenTarget: "panel",
    toolCallVisibility: "showAll",
    screenReaderAnnouncements: "status",
    screenReaderWindowTitle: false,
    sidebarWorkingShelfEnabled: true,
    sidebarProjectSortOrder: "updated_at",
    navigationEntries: { pullRequests: true, issues: true, usage: true },
    notificationMode: "off",
    inAppNotificationsEnabled: false,
    sidebarProjectGroupingMode: "repository",
    followUpBehavior: "steer",
    sendShortcut: "enter",
    composerRichTextEnabled: true,
    showSkillsInSlashMenu: true,
    diffLayout: "stacked",
    diffIgnoreWhitespace: true,
    diffFilesCollapsed: true,
    voiceShortcutMode: "auto",
    providerHealthRefreshIntervalSec: 300,
    idleCompaction: "onReturn",
    loadBalancingEnabled: false,
    loadBalancingWeights: {},
    pullRequestRouting: {},
  });
  expect(
    parseGeneralSettings(
      JSON.stringify({
        notificationMode: "sound",
        inAppNotificationsEnabled: true,
        sidebarProjectGroupingMode: "separate",
      }),
    ),
  ).toEqual({
    timestampFormat: "locale",
    confirmThreadDelete: true,
    confirmThreadArchive: false,
    confirmThreadUnpin: false,
    confirmTerminalClose: true,
    sidebarRowLayout: {},
    threadDetailsItems: {},
    sideThreadOpenTarget: "panel",
    toolCallVisibility: "showAll",
    screenReaderAnnouncements: "status",
    screenReaderWindowTitle: false,
    sidebarWorkingShelfEnabled: true,
    sidebarProjectSortOrder: "updated_at",
    navigationEntries: { pullRequests: true, issues: true, usage: true },
    notificationMode: "sound",
    inAppNotificationsEnabled: true,
    sidebarProjectGroupingMode: "separate",
    followUpBehavior: "steer",
    sendShortcut: "enter",
    composerRichTextEnabled: true,
    showSkillsInSlashMenu: true,
    diffLayout: "stacked",
    diffIgnoreWhitespace: true,
    diffFilesCollapsed: true,
    voiceShortcutMode: "auto",
    providerHealthRefreshIntervalSec: 300,
    idleCompaction: "onReturn",
    loadBalancingEnabled: false,
    loadBalancingWeights: {},
    pullRequestRouting: {},
  });
  expect(parseGeneralSettings("not json").notificationMode).toBe("off");
  expect(parseGeneralSettings(null).followUpBehavior).toBe("steer");
  expect(
    parseGeneralSettings(JSON.stringify({ followUpBehavior: "queue" }))
      .followUpBehavior,
  ).toBe("queue");
  expect(deriveThreadTitle("Short title")).toBe("Short title");
  expect(deriveThreadTitle("# Heading\n\nbody text")).toBe("Heading");
  expect(
    deriveThreadTitle("Please refactor the sidebar grouping logic completely now"),
  ).toBe("Please refactor the sidebar grouping logic…");
  expect(deriveThreadTitle("   ")).toBe("Untitled thread");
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

test("model picker shows offline replay models headless", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Model picker");
  // No server in headless: the offline Replay (dev) provider still lists.
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Showcase")),
    { timeout: 15000 },
  );
  await app.press("Close model picker");
});

test("replay approval scenario asks then resumes", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Model picker");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Write approval")),
    { timeout: 15000 },
  );
  await app.press("Write approval");
  await app.press("Close model picker");
  await app.type("Ask anything. @ files, $ skills, / commands", "go");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.press("Approve");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Approved once")),
    { timeout: 15000 },
  );
});

test("showcase turn interleaves answer segments and tool rows", async () => {
  // Seed the Replay Showcase selection via storage prefs: pressing the
  // picker row is flaky on the macOS target (row has no native view).
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "showcase",
            label: "Showcase",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  // Composer chip shows the seeded label once prefs finish loading.
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Showcase")),
    { timeout: 15000 },
  );
  await app.type("Ask anything. @ files, $ skills, / commands", "go-tour");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Waiting for approval")),
    { timeout: 30000 },
  );
  await app.press("Approve");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("I added")),
    { timeout: 30000 },
  );
  const texts = app.texts();
  const userIdx = texts.findIndex((x) => x.includes("go-tour"));
  const firstSeg = texts.findIndex(
    (x, i) => i > userIdx && x.includes("single math module"),
  );
  const editIdx = texts.findIndex(
    (x, i) => i > userIdx && x.includes("Edit src/math.ts"),
  );
  const doneIdx = texts.findIndex(
    (x, i) => i > editIdx && x.includes("I added"),
  );
  expect(userIdx).toBeGreaterThan(-1);
  expect(firstSeg).toBeGreaterThan(userIdx);
  expect(editIdx).toBeGreaterThan(firstSeg);
  expect(doneIdx).toBeGreaterThan(editIdx);
  // No duplication: the first segment's sentence appears in exactly one row.
  const seg1Mentions = texts.filter(
    (x, i) => i > userIdx && x.includes("single math module"),
  );
  expect(seg1Mentions.length).toBe(1);
});

test("stop generation ends a replay turn without later text", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "showcase",
            label: "Showcase",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Showcase")),
    { timeout: 15000 },
  );
  await app.type("Ask anything. @ files, $ skills, / commands", "go-tour-stop");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("Read package.json")),
    { timeout: 20000 },
  );
  try {
    await app.press("Stop generation");
  } catch {
    // macOS target: the label has no native view; tap the icon instead.
    await app.press("stop-square");
  }
  await app.waitUntil(() => app.texts().some((t) => t.includes("Stopping")), {
    timeout: 30000,
  });
  await app.waitUntil(
    () => app.texts().some((t) => t.includes("You stopped after")),
    { timeout: 30000 },
  );
  // Replay playback continues silently to the end of the turn; give it
  // time to drain, then the composer must offer Send again.
  try {
    await app.waitUntil(() => false, { timeout: 10000 });
  } catch {}
  expect(app.texts().some((t) => t.includes("I added"))).toBe(false);
  await app.press("Send message");
});

test("language setting switches the UI to Chinese", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("General");
  try {
    await app.press("label:Language");
  } catch {
    await app.press("English");
  }
  await app.press("中文（简体）");
  await app.waitUntil(() => app.texts().some((x) => x.includes("通用")), {
    timeout: 15000,
  });
  expect(app.texts().some((x) => x.includes("设置"))).toBe(true);
  expect(app.texts().some((x) => x.includes("外观"))).toBe(true);
  expect(app.texts().some((x) => x.includes("语言"))).toBe(true);
});

test("thread management: search, auto-title, copy, fork, undo", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  // Sidebar search filters by title.
  await app.type("label:Search", "grouping");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Fix sidebar thread grouping")),
  );
  expect(app.texts().some((x) => x.includes("Review approval flow"))).toBe(false);
  await app.clear("label:Search");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Review approval flow")),
  );
  // New thread: first completed turn auto-titles from the user text.
  await app.press("New thread");
  const userText = "Please refactor the sidebar grouping logic completely now";
  await app.type("Ask anything. @ files, $ skills, / commands", userText);
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
  await app.waitUntil(() =>
    app.texts().some((x) => x === "Please refactor the sidebar grouping logic…"),
  );
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Worked for")),
  );
  // Copy must not throw (clipboard may be unavailable headless).
  await app.press("Copy message >> nth=0");
  await app.press("Copy message");
  // In-thread find bar searches messages and reports match count.
  await app.keyboard.press("mod+f");
  await app.type("id:thread-find-input", "refactor");
  await app.waitUntil(() => app.texts().some((x) => x === "1/1"));
  await app.press("Close");
  // Fork from the assistant reply.
  await app.press("Fork thread");
  await app.waitUntil(() => app.texts().some((x) => x.includes("(fork)")));
  // Undo on the fork: turn dropped, user text restored as draft.
  await app.press("Undo");
  await app.waitUntil(() =>
    (app.value("id:composer-input") ?? "").includes(
      "Please refactor",
    ),
  );
  expect(app.texts().some((x) => x.includes("Demo reply"))).toBe(false);
});

test("tool runs group consecutive tools only", () => {
  const tool = (id: string, toolName: string): Message => ({
    id,
    role: "tool",
    text: "",
    label: toolName,
    toolName,
  });
  const messages: Message[] = [
    { id: "u1", role: "user", text: "go" },
    tool("t1", "bash"),
    tool("t2", "bash"),
    tool("t3", "read"),
    tool("t4", "task"),
    { id: "a1", role: "assistant", text: "done" },
    tool("t5", "read"),
  ];
  const run = toolRunAt(messages, 2);
  expect(run?.firstId).toBe("t1");
  expect(run?.children.map((c) => c.id)).toEqual(["t1", "t2", "t3", "t4"]);
  expect(toolRunAt(messages, 0)).toBeNull();
  expect(toolRunAt(messages, 5)).toBeNull();
  expect(toolRunAt(messages, 6)).toBeNull();
  const parts = toolRunSummaryParts(run!.children);
  expect(parts.segments).toEqual([
    { action: "command", count: 2 },
    { action: "read", count: 1 },
  ]);
  expect(parts.remaining).toBe(1);
});

test("composer attachment chip via picker (headless onPick)", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  app.onPick(() => [
    {
      name: "note.txt",
      type: "text/plain",
      data: new TextEncoder().encode("secret body"),
    },
  ]);
  await app.press("Attach file");
  let chipOk = true;
  try {
    await app.waitUntil(() => app.texts().some((x) => x.includes("note.txt")), {
      timeout: 2500,
    });
  } catch {
    chipOk = false;
  }
  // macOS target shows the real system picker (onPick is headless-only);
  // the chip flow is covered by the headless run.
  if (!chipOk) return;
  await app.type("Ask anything. @ files, $ skills, / commands", "see attached");
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
  // The sent user bubble keeps the attachment as a file row
  // (original TimelineUserMessageRow), so the name stays visible
  // after the composer chip clears.
  expect(app.texts().some((x) => x.includes("note.txt"))).toBe(true);
});

test("composer @file mention inserts workspace path", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.type(
    "Ask anything. @ files, $ skills, / commands",
    "look at @app",
  );
  await app.waitUntil(() => app.texts().some((x) => x.includes("App.tsx")));
  await app.press("App.tsx");
  await app.waitUntil(() =>
    (app.value("id:composer-input") ?? "").includes("@App.tsx"),
  );
});

test("terminal drawer drag resizes, panes split and close", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle terminal drawer");
  await app.waitFor("label:Terminal");
  const beforeH = app.layout("id:terminal-drawer")?.height ?? 0;
  expect(beforeH).toBeGreaterThan(200);
  await app.drag("id:terminal-drawer >> label:Resize panel", { y: -120 });
  await app.waitUntil(
    () => (app.layout("id:terminal-drawer")?.height ?? 0) > beforeH + 80,
  );
  const fullW = app.layout("id:terminal-pane >> nth=0")?.width ?? 0;
  expect(fullW).toBeGreaterThan(600);
  await app.press("New Terminal");
  await app.waitUntil(
    () =>
      (app.layout("id:terminal-pane >> nth=0")?.width ?? 9999) < fullW * 0.75,
  );
  await app.press("Close Terminal");
  // Drawer pane close asks first (confirmTerminalClose, default on).
  await app.waitUntil(() => app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  await app.press("Close terminal");
  await app.waitUntil(
    () => (app.layout("id:terminal-pane >> nth=0")?.width ?? 0) > fullW * 0.9,
  );
});

test("queue mode holds follow-up until turn ends, then drains", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "approval",
            label: "Write approval",
          },
        },
        modes: {},
        favorites: [],
      }),
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        notificationMode: "off",
        inAppNotificationsEnabled: false,
        sidebarProjectGroupingMode: "repository",
        followUpBehavior: "queue",
      }),
    },
  });
  await app.waitUntil(() => app.texts().some((x) => x.includes("Write approval")));
  await app.type("Ask anything. @ files, $ skills, / commands", "first");
  await app.press("Send message");
  // Queue the follow-up immediately, before the approval appears.
  await app.type("Ask anything. @ files, $ skills, / commands", "second-message");
  await app.press("Send message");
  await app.wait(1500);
  const steered = app.texts().some((x) => x.includes("Declined"));
  if (steered) {
    // Approval was already pending at send time: original semantics
    // force steer (decline + redirect). The steered turn then asks again.
    await app.waitUntil(
      () => app.texts().some((x) => x.includes("Waiting for approval")),
      { timeout: 20000 },
    );
    await app.press("Approve");
    await app.waitUntil(() =>
      app.texts().some((x) => x.includes("Created the requested probe file")),
    );
    return;
  }
  await app.waitUntil(() => app.texts().some((x) => x.includes("second-message")));
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.press("Approve");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Approved once")));
  // Drain starts the queued turn, which asks for approval again.
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.press("Approve");
});

test("chat settings send shortcut persists; providers page lists catalog", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Chat >> nth=0");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Send shortcut")));
  try {
    await app.press("label:Send shortcut");
  } catch {
    await app.press("Enter");
  }
  await app.press("⌘ + Enter always");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.general.v1"] ?? "").includes("mod-enter"),
  );
  await app.press("Providers");
  await app.waitUntil(() => app.texts().some((x) => x.includes("OpenCode")));
});

test("mod-enter send shortcut: plain Enter does not send, Cmd+Enter sends", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ sendShortcut: "mod-enter" }),
    },
  });
  await app.type(
    "Ask anything. @ files, $ skills, / commands",
    "via mod enter",
  );
  await app.submit("id:composer-input");
  await app.press("Toggle thread details");
  await app.press("Toggle thread details");
  expect(app.texts().some((t) => t.includes("Demo reply"))).toBe(false);
  await app.type("id:composer-input", "");
  await app.keyboard.press("mod+enter");
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("Demo reply")) ||
      app.texts().some((t) => t.startsWith("OpenCode unavailable")),
    { timeout: 20000 },
  );
  expect(app.texts().join(" ").includes("via mod")).toBe(true);
});

test("mod+enter flips follow-up behavior while a turn runs (enter mode)", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "approval",
            label: "Write approval",
          },
        },
        modes: {},
        favorites: [],
      }),
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        followUpBehavior: "steer",
        sendShortcut: "enter",
      }),
    },
  });
  await app.type("Ask anything. @ files, $ skills, / commands", "first");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.type(
    "Ask anything. @ files, $ skills, / commands",
    "flip-queued-msg",
  );
  await app.keyboard.press("mod+enter");
  // Flip: steer (default) inverted to queue — chip appears, approval
  // is NOT declined the way a steer send would decline it.
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("flip-queued-msg")),
  );
  await app.wait(800);
  expect(app.texts().some((x) => x.includes("Declined"))).toBe(false);
  expect(app.texts().some((x) => x.includes("Waiting for approval"))).toBe(true);
  await app.press("Approve");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Approved once")));
  // Queue drains: the flipped message runs and asks again.
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.press("Approve");
});

test("mod+shift+enter flips while running in mod-enter mode", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "approval",
            label: "Write approval",
          },
        },
        modes: {},
        favorites: [],
      }),
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        followUpBehavior: "steer",
        sendShortcut: "mod-enter",
      }),
    },
  });
  await app.type("Ask anything. @ files, $ skills, / commands", "first");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Waiting for approval")),
    { timeout: 20000 },
  );
  await app.type(
    "Ask anything. @ files, $ skills, / commands",
    "shift-flip-msg",
  );
  await app.keyboard.press("mod+shift+enter");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("shift-flip-msg")),
  );
  await app.wait(800);
  expect(app.texts().some((x) => x.includes("Declined"))).toBe(false);
  await app.press("Approve");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Approved once")));
});

test("keybindings page lists wired shortcuts and filters", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Keybindings");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Opposite Queue or Steer")),
  );
  await app.type("label:Search keybindings", "zzz-no-match");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("No matching actions.")),
  );
});

test("voice settings shortcut mode persists", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ voiceShortcutMode: "auto" }),
    },
  });
  await app.press("Settings");
  await app.press("Voice");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Dictation shortcut")),
  );
  try {
    await app.press("label:Dictation shortcut");
  } catch {
    await app.press("Auto");
  }
  await app.press("Hold");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.general.v1"] ?? "").includes(
      '"voiceShortcutMode":"hold"',
    ),
  );
});

test("dictation interim transcript lands in the draft and sends", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ voiceShortcutMode: "toggle" }),
    },
  });
  // The speech fake exists only headless; on a real engine the mic would
  // prompt, so bail out before touching it there.
  let fakeOk = true;
  try {
    await app.fake("nsh-extra/speech", "requests", []);
  } catch {
    fakeOk = false;
  }
  if (!fakeOk) return;
  await app.press("Dictate");
  await app.fake("nsh-extra/speech", "hear", ["hello dictation"]);
  await app.wait(800);
  await app.press("Stop dictation");
  await app.wait(800);
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("Demo reply")) ||
      app.texts().some((t) => t.startsWith("OpenCode unavailable")),
    { timeout: 30000 },
  );
  expect(app.texts().join(" ").includes("hello dictation")).toBe(true);
});

test("v2 steer: payload id sighting + non-v2 fallback", async () => {
  const { messageIdsInPayload, steerOpenCode } = await import("./src/agent");
  expect(
    messageIdsInPayload({
      data: [
        { id: "msg_t3_steer_ses_1:abc", type: "user" },
        { id: "msg_2", type: "assistant" },
        { noId: true },
      ],
    }),
  ).toEqual(["msg_t3_steer_ses_1:abc", "msg_2"]);
  expect(messageIdsInPayload(null)).toEqual([]);
  expect(messageIdsInPayload({ data: "nope" })).toEqual([]);
  // Headless has no v2 server: steer delivery declines cleanly.
  expect(await steerOpenCode("t", "t", "hi")).toBe(false);
});

test("provider instances parse defaults and validate", () => {
  const def = parseProviderInstances(null);
  expect(def.length).toBe(8);
  expect(def[0].id).toBe("opencode");
  expect(def[0].enabled).toBe(true);
  expect(def.map((d) => d.driver)).toContain("claudeAgent");
  expect(def.map((d) => d.driver)).toContain("codex");
  expect(def.map((d) => d.driver)).toContain("antigravity");
  expect(def.find((d) => d.id === "omp")?.agentId).toBe("omp");
  const parsed = parseProviderInstances(
    JSON.stringify([
      { id: "claude-1", driver: "claude", displayName: "My Claude", executable: "claude", enabled: false, usageAccess: "allowed", env: [{ name: "A", value: "1" }, { bad: 1 }] },
      { id: "reg-1", driver: "acpRegistry", displayName: "devin", agentId: "devin", env: [] },
      { nope: true },
    ]),
  );
  // A stored list is authoritative (deletions stick; no default
  // resurrection); legacy "claude" migrates to claudeAgent.
  expect(parsed[0].id).toBe("claude-1");
  expect(parsed[0].driver).toBe("claudeAgent");
  expect(parsed[0].enabled).toBe(false);
  expect(parsed[0].env).toEqual([{ name: "A", value: "1" }]);
  expect(parsed[1].agentId).toBe("devin");
  expect(parsed.map((d) => d.id)).toEqual(["claude-1", "reg-1"]);
  expect(parseProviderInstances("junk")[0].id).toBe("opencode");
});

test("providers page: add instance persists", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().some((x) => x.includes("OpenCode")));
  await app.press("Add provider >> nth=0");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Identity")));
  // nth=1: the providers list behind also has a "Claude" row.
  await app.press("Claude >> nth=1");
  await app.press("Identity");
  await app.press("Next");
  await app.press("label:Add instance");
  await app.waitUntil(() =>
    (app.storage()[PROVIDER_INSTANCES_KEY] ?? "").includes('"driver":"claudeAgent"'),
  );
  // The default claudeAgent instance already exists, so the wizard
  // derives a suffixed id for the second Claude instance.
  await app.waitUntil(() =>
    (app.storage()[PROVIDER_INSTANCES_KEY] ?? "").includes('"id":"claudeAgent_2"'),
  );
});

test("pi rpc helpers: lines, models, tool parts", async () => {
  const {
    parsePiRpcLine,
    parsePiListModels,
    resolvePiModelPair,
    piToolPartFromEvent,
  } = await import("./src/agent");
  expect(parsePiRpcLine('{"type":"agent_start"}')?.type).toBe("agent_start");
  expect(parsePiRpcLine("not json")).toBeNull();
  expect(
    parsePiListModels(
      "provider  model  context  max-out\nmagpie    opencode-go/glm-5.3  1M  131K\nmagpie    opencode-go/deepseek-v4.1-flash  1M  384K\n",
    ),
  ).toEqual([
    { provider: "magpie", id: "opencode-go/glm-5.3" },
    { provider: "magpie", id: "opencode-go/deepseek-v4.1-flash" },
  ]);
  const reported = [{ provider: "magpie", id: "opencode-go/glm-5.3" }];
  expect(resolvePiModelPair("magpie/opencode-go/glm-5.3", reported)).toEqual({
    provider: "magpie",
    modelId: "opencode-go/glm-5.3",
  });
  expect(resolvePiModelPair("anthropic/claude-x", reported)).toEqual({
    provider: "anthropic",
    modelId: "claude-x",
  });
  expect(resolvePiModelPair("noslash", reported)).toBeNull();
  expect(
    piToolPartFromEvent({
      type: "tool_execution_start",
      toolCallId: "t1",
      toolName: "bash",
      args: { command: "ls" },
    }),
  ).toMatchObject({ id: "t1", label: "bash", text: "running", detail: "ls" });
  expect(
    piToolPartFromEvent({
      type: "tool_execution_end",
      toolCallId: "t1",
      toolName: "bash",
      result: { content: [{ type: "text", text: "file.txt" }] },
    }),
  ).toMatchObject({ text: "completed", output: "file.txt" });
  expect(piToolPartFromEvent({ type: "agent_start" })).toBeNull();
});

test("effort levels: catalog parse, glyph math, picker persistence", async () => {
  const { parseV2ModelList, effortGlyphFor, effortLabel } = await import(
    "./src/agent"
  );
  const catalog = parseV2ModelList({
    data: [
      {
        providerID: "opencode",
        modelID: "m1",
        name: "Model One",
        variants: [{ id: "low" }, { id: "medium" }, { id: "high" }, { id: "xhigh" }],
      },
      { providerID: "opencode", modelID: "m2", name: "Model Two", variants: [] },
    ],
  });
  expect(catalog[0].models[0].efforts).toEqual([
    "default",
    "low",
    "medium",
    "high",
    "xhigh",
  ]);
  expect(catalog[0].models[1].efforts).toBeUndefined();
  expect(effortLabel("xhigh")).toBe("Extra High");
  expect(effortGlyphFor(["default", "low", "medium", "high"], "medium")).toEqual({
    bars: { count: 3, filled: 2 },
  });
  expect(effortGlyphFor(["default", "low"], "default")).toEqual({
    label: "Default",
  });
  expect(effortGlyphFor(["off", "low", "high"], "low")).toEqual({
    bars: { count: 2, filled: 1 },
  });
  expect(effortGlyphFor(undefined, "high")).toBeNull();
  expect(effortGlyphFor(["low", "high"], undefined)).toBeNull();

  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.catalog.v1": JSON.stringify({
        providers: [
          {
            id: "opencode",
            name: "OpenCode",
            models: [
              {
                id: "m1",
                label: "Model One",
                efforts: ["default", "low", "high"],
              },
            ],
          },
        ],
      }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "opencode",
            modelID: "m1",
            label: "Model One",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Default")),
  );
  await app.press("label:High");
  await app.waitUntil(() =>
    (app.storage()[MODEL_PREFS_KEY] ?? "").includes('"effort":"high"'),
  );
});

test("wizard helpers: instance id derivation and navigation", () => {
  expect(deriveInstanceId("claude", "My Claude")).toBe("claude_my_claude");
  expect(deriveInstanceId("pi", "  ")).toBe("");
  expect(
    deriveAvailableInstanceId(
      (l) => deriveInstanceId("claude", l) || "claude",
      "My Claude",
      new Set(["claude_my_claude"]),
    ),
  ).toBe("claude_my_claude_2");
  expect(validateInstanceId("", new Set())).toBe("required");
  expect(validateInstanceId("1bad", new Set())).toBe("pattern");
  expect(validateInstanceId("ok_id", new Set(["ok_id"]))).toBe("exists");
  expect(validateInstanceId("ok_id", new Set())).toBeNull();
  expect(resolveWizardNavigation(0, 1, 3, true)).toEqual({
    kind: "navigate",
    step: 1,
  });
  expect(resolveWizardNavigation(1, 2, 3, true)).toEqual({
    kind: "blocked",
    step: 1,
  });
  expect(resolveWizardNavigation(1, 0, 3, true).kind).toBe("navigate");
});

test("stdio transports: acp/codex/claude pure helpers", async () => {
  const {
    parseAcpSessionModels,
    acpToolPartFromUpdate,
    acpPermissionOptionId,
    acpSpecFor,
    isAcpProviderID,
    parseCodexModelList,
    codexTurnPolicy,
    codexApprovalDecision,
    claudePermissionModeFor,
    claudeControlResponse,
    withStdioProviders,
  } = await import("./src/agent");
  // ACP session/new learning: v1 availableModels and v2 configOptions.
  const v1 = parseAcpSessionModels({
    sessionId: "s1",
    models: {
      currentModelId: "m1",
      availableModels: [{ modelId: "m1", name: "Model 1" }],
    },
  });
  expect(v1.currentModelId).toBe("m1");
  expect(v1.models).toEqual([{ id: "m1", label: "Model 1" }]);
  const v2 = parseAcpSessionModels({
    sessionId: "s2",
    configOptions: [
      {
        id: "model",
        category: "model",
        currentValue: "auto",
        options: [{ value: "auto", name: "Auto" }, { value: "pro", name: "Pro" }],
      },
    ],
  });
  expect(v2.currentModelId).toBe("auto");
  expect(v2.models.map((m) => m.id)).toEqual(["auto", "pro"]);
  // Tool parts + permission option mapping.
  const part = acpToolPartFromUpdate({
    sessionUpdate: "tool_call",
    toolCallId: "t1",
    title: "Read README",
    kind: "read",
    status: "completed",
    rawInput: { path: "README.md" },
    content: [{ type: "content", content: { type: "text", text: "# hi" } }],
  });
  expect(part?.label).toBe("Read README");
  expect(part?.text).toBe("completed");
  expect(part?.detail).toBe("README.md");
  expect(part?.output).toBe("# hi");
  const opts = [
    { optionId: "o1", kind: "allow_once" },
    { optionId: "o2", kind: "allow_always" },
    { optionId: "o3", kind: "reject_once" },
  ];
  expect(acpPermissionOptionId(opts, "once")).toBe("o1");
  expect(acpPermissionOptionId(opts, "always")).toBe("o2");
  expect(acpPermissionOptionId(opts, "reject")).toBe("o3");
  expect(acpPermissionOptionId(opts.slice(0, 1), "always")).toBe("o1");
  // Launch specs (fx/kiro/antigravity from original acpSupport; omp probe-verified).
  expect(acpSpecFor("fx", null)).toEqual({ bin: "fx", args: ["acp"] });
  expect(acpSpecFor("kiro", null)?.args).toEqual(["acp", "--agent-engine=v3", "--auth-method=cli"]);
  expect(acpSpecFor("antigravity", null)).toEqual({ bin: "agy", args: ["acp"] });
  expect(acpSpecFor("acp:omp", null)).toEqual({ bin: "omp", args: ["acp"] });
  expect(acpSpecFor("acp:devin", null)).toBeNull();
  expect(acpSpecFor("custom", { driver: "custom", executable: "my-agent", env: [] }))
    .toEqual({ bin: "my-agent", args: [] });
  expect(isAcpProviderID("acp:omp")).toBe(true);
  expect(isAcpProviderID("codex")).toBe(false);
  // Codex helpers.
  const models = parseCodexModelList({
    data: [
      { id: "gpt-x", displayName: "GPT X", supportedReasoningEfforts: [{ reasoningEffort: "high" }] },
      { id: "hidden-1", displayName: "Hidden", hidden: true },
    ],
  });
  expect(models).toEqual([{ id: "gpt-x", label: "GPT X", efforts: ["default", "high"] }]);
  expect(codexTurnPolicy("supervised")).toEqual({
    approvalPolicy: "untrusted",
    sandboxPolicy: { type: "readOnly" },
  });
  expect(codexTurnPolicy("auto-edits").approvalPolicy).toBe("on-request");
  expect(codexTurnPolicy("full").sandboxPolicy).toEqual({ type: "dangerFullAccess" });
  expect(codexApprovalDecision("once")).toBe("accept");
  expect(codexApprovalDecision("always")).toBe("acceptForSession");
  expect(codexApprovalDecision("reject")).toBe("decline");
  // Claude helpers.
  expect(claudePermissionModeFor("supervised")).toBe("default");
  expect(claudePermissionModeFor("auto-edits")).toBe("acceptEdits");
  expect(claudePermissionModeFor("full")).toBe("bypassPermissions");
  const allow = claudeControlResponse("r1", "once", { a: 1 }) as any;
  expect(allow.response.response.behavior).toBe("allow");
  expect(allow.response.response.updatedInput).toEqual({ a: 1 });
  const deny = claudeControlResponse("r2", "reject", {}) as any;
  expect(deny.response.response.behavior).toBe("deny");
  // Catalog merge seeds the stdio providers (no live codex spawn without
  // a codex instance in the list).
  const merged = await withStdioProviders(
    { providers: [], connected: [], defaults: {} },
    [{ driver: "acpRegistry", executable: "", env: [], agentId: "omp" }],
  );
  const ids = merged.providers.map((p) => p.id);
  expect(ids).toContain("claudeAgent");
  expect(ids).toContain("codex");
  expect(ids).toContain("fx");
  expect(ids).toContain("antigravity");
  expect(ids).toContain("acp:omp");
  expect(merged.providers.find((p) => p.id === "fx")?.models[0].id).toBe("default");
});

test("projects/worktrees/source-control settings parse", async () => {
  const {
    parseProjectSettings,
    parseWorktreeSettings,
    parseSourceControlSettings,
    isSourceControlProviderOffered,
    DEFAULT_WORKTREE_SETTINGS,
  } = await import("./src/persistence");
  expect(parseWorktreeSettings(null)).toEqual(DEFAULT_WORKTREE_SETTINGS);
  const wt = parseWorktreeSettings(
    JSON.stringify({
      worktreesDirectory: "~/wt",
      startFromOrigin: false,
      submodules: "none",
      branchNamingMode: "semantic",
      branchNamePrefix: "zz",
      branchNameInstructions: "hi",
      cleanup: { keepWhen: "tracked-changes", afterDays: 7, settledAfterDays: 0, onMerge: true },
    }),
  );
  expect(wt.worktreesDirectory).toBe("~/wt");
  expect(wt.startFromOrigin).toBe(false);
  expect(wt.submodules).toBe("none");
  expect(wt.branchNamingMode).toBe("semantic");
  expect(wt.cleanup.keepWhen).toBe("tracked-changes");
  expect(wt.cleanup.afterDays).toBe(7);
  expect(wt.cleanup.settledAfterDays).toBe(0);
  expect(wt.cleanup.onDelete).toBe(false);
  // Invalid values fall back to contracts defaults.
  const bad = parseWorktreeSettings(JSON.stringify({ branchNamingMode: "nope", submodules: "nope", cleanup: { afterDays: -3, settledAfterDays: "x" } }));
  expect(bad.branchNamingMode).toBe("static");
  expect(bad.submodules).toBeNull();
  expect(bad.cleanup.afterDays).toBeNull();
  expect(bad.cleanup.settledAfterDays).toBeNull();
  const projects = parseProjectSettings(null);
  expect(projects).toEqual({});
  const pp = parseProjectSettings(
    JSON.stringify({
      "p-nsh": {
        autoPull: true,
        prMergeMethod: "squash",
        permissionMode: "auto-edits",
        worktreeCleanupMode: "custom",
        actions: [{ id: "a1", name: "Test", command: "npm test" }, { nope: 1 }],
        model: { providerID: "pi", modelID: "x/y", label: "X" },
      },
    }),
  );
  expect(pp["p-nsh"].autoPull).toBe(true);
  expect(pp["p-nsh"].prMergeMethod).toBe("squash");
  expect(pp["p-nsh"].permissionMode).toBe("auto-edits");
  expect(pp["p-nsh"].actions).toEqual([{ id: "a1", name: "Test", command: "npm test", icon: "play" }]);
  expect(pp["p-nsh"].model?.modelID).toBe("x/y");
  expect(pp["p-nsh"].worktreeCleanupMode).toBe("custom");
  const sc = parseSourceControlSettings(null);
  expect(sc.writingStyleMode).toBe("repo_conventions");
  expect(sc.followChangeRequestTemplates).toBe(true);
  expect(isSourceControlProviderOffered(sc.offeredProviders, "github")).toBe(true);
  expect(isSourceControlProviderOffered(sc.offeredProviders, "gitlab")).toBe(false);
  const sc2 = parseSourceControlSettings(JSON.stringify({ offeredProviders: { github: false, gitlab: true }, writingStyleMode: "custom" }));
  expect(isSourceControlProviderOffered(sc2.offeredProviders, "github")).toBe(false);
  expect(isSourceControlProviderOffered(sc2.offeredProviders, "gitlab")).toBe(true);
  expect(sc2.writingStyleMode).toBe("custom");
});

test("settings projects/worktrees/source-control pages persist", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("text:Projects");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose a project")));
  await app.press("text:~/workspace/t1-code");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Automatically pull")));
  await app.press("Automatically pull");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_SETTINGS_KEY] ?? "").includes('"autoPull":true'),
  );
  await app.press("Worktrees");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Branch prefix")));
  // Two type calls with a render gap: one batched app.type("zz") loses
  // the second character against the controlled value round-trip.
  await app.type("label:Branch prefix", "z");
  await new Promise((r) => setTimeout(r, 400));
  await app.type("label:Branch prefix", "z");
  await app.waitUntil(() =>
    (app.storage()[WORKTREE_SETTINGS_KEY] ?? "").includes('"branchNamePrefix":"t3zz"'),
  );
  await app.press("Source control & issues");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Version Control")));
  await app.press("GitHub >> nth=0");
  await app.waitUntil(() =>
    (app.storage()[SOURCE_CONTROL_SETTINGS_KEY] ?? "").includes('"github":false'),
  );
});

test("thread defaults parse", async () => {
  const { parseThreadDefaults, DEFAULT_THREAD_DEFAULTS } =
    await import("./src/persistence");
  expect(parseThreadDefaults(null)).toEqual(DEFAULT_THREAD_DEFAULTS);
  expect(DEFAULT_THREAD_DEFAULTS.sidebarAutoSettleAfterDays).toBe(7);
  expect(DEFAULT_THREAD_DEFAULTS.sidebarAutoSettleOnMerge).toBe(true);
  expect(DEFAULT_THREAD_DEFAULTS.responseStreamingMode).toBe("paragraph");
  const parsed = parseThreadDefaults(
    JSON.stringify({
      autoResumeLimitedThreads: true,
      sidebarAutoSettleAfterDays: 3,
      responseStreamingMode: "turn",
      permissionMode: "full",
      titleInstructions: "short titles",
    }),
  );
  expect(parsed.autoResumeLimitedThreads).toBe(true);
  expect(parsed.sidebarAutoSettleAfterDays).toBe(3);
  expect(parsed.responseStreamingMode).toBe("turn");
  expect(parsed.permissionMode).toBe("full");
  expect(parsed.titleInstructions).toBe("short titles");
  const off = parseThreadDefaults(
    JSON.stringify({ sidebarAutoSettleAfterDays: null, responseStreamingMode: "nope" }),
  );
  expect(off.sidebarAutoSettleAfterDays).toBeNull();
  expect(off.responseStreamingMode).toBe("paragraph");
  // Missing permission mode falls back to the original default ("full-access").
  expect(off.permissionMode).toBe("full");
  expect(parseThreadDefaults(JSON.stringify({ permissionMode: "nope" })).permissionMode).toBe("full");
  expect(parseThreadDefaults(JSON.stringify({ permissionMode: "supervised" })).permissionMode).toBe("supervised");
});

test("threads page: original section order, defaults and per-row resets", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [THREAD_DEFAULTS_KEY]: JSON.stringify({
        ghqCloneLayout: true,
        permissionMode: "supervised",
        autoResumeLimitedThreads: true,
      }),
    },
  });
  await app.press("Settings");
  await app.press("Threads");
  await app.waitUntil(() => app.texts().includes("Clone into host folders"));
  // Sections follow the original Threads panel order; Updates and Background
  // activity live on the Maintenance page, not here.
  expect(app.texts()).not.toContain("Check provider versions");
  expect(app.texts()).not.toContain("Keep awake while agents work");
  // Dirty rows show their reset (original resetAction); pressing it restores
  // the contract default and persists.
  await app.press("Reset clone into host folders to default");
  await app.waitUntil(
    () =>
      (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"ghqCloneLayout":false'),
  );
  await app.press("Reset default permissions to default");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"permissionMode":"full"'),
  );
});

test("archive thread from details, restore from Archived page", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  // Archive lives in the thread context menu (the details popover has no
  // Archive row in the original either).
  await app.rightClick("Rewrite t1-code desktop in nsh >> nth=0");
  await app.waitUntil(() => app.texts().includes("Archive thread"));
  await app.press("Archive thread");
  await app.waitUntil(() =>
    (app.storage()[STORAGE_KEY] ?? "").includes('"archived":true'),
  );
  await app.press("Settings");
  await app.press("Archive");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Rewrite t1-code desktop in nsh")),
  );
  await app.press("Unarchive");
  await app.waitUntil(() =>
    !(app.storage()[STORAGE_KEY] ?? "").includes('"archived":true'),
  );
  await app.press("Threads");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Usage limits")));
  await app.press("Resume after usage limits");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes(
      '"autoResumeLimitedThreads":true',
    ),
  );
});

test("sidebar row operations: rename, regenerate, delete via context menu", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: { [GENERAL_STORAGE_KEY]: JSON.stringify({ confirmThreadDelete: false }) },
  });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((t: any) => t.id === id);
  };
  const openMenu = async (titleSel: string) => {
    await app.rightClick(titleSel);
    await app.waitUntil(() => app.texts().includes("Pin thread"));
  };
  await openMenu("Rewrite t1-code desktop in nsh >> nth=0");
  await app.press("Rename thread");
  await app.type("label:Thread title", "!");
  await app.press("Rename");
  await app.waitUntil(() =>
    (app.storage()[STORAGE_KEY] ?? "").includes("Rewrite t1-code desktop in nsh!"),
  );
  // Regenerate restores the locally derived title from the first user message.
  await openMenu("Rewrite t1-code desktop in nsh! >> nth=0");
  await app.press("Regenerate title");
  await app.waitUntil(() =>
    storedThread("t-desktop-rewrite")?.title?.startsWith("Use nsh to rewrite t1-code"),
  );
  const regenerated: string = storedThread("t-desktop-rewrite").title;
  expect(regenerated.endsWith("!")).toBe(false);
  // Delete confirms via dialog by default; this test seeds it off (below).
  await openMenu(regenerated + " >> nth=0");
  await app.press("Delete");
  await app.waitUntil(() => storedThread("t-desktop-rewrite") === undefined);
  await app.press("Settled");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Settled")));
  await app.press("Settings");
  await app.press("text:Projects");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose a project")));
  await app.press("label:Add project");
  await app.waitUntil(() => app.count("id:add-project-dialog") === 1);
});

test("sidebar row context menu: pin/unread/settle/copy/move/archive", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
  });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((t: any) => t.id === id);
  };
  const titleSel = "Rewrite t1-code desktop in nsh >> nth=0";
  const openMenu = async () => {
    await app.rightClick(titleSel);
    await app.waitUntil(() =>
      app.texts().includes("Pin thread") || app.texts().includes("Unpin thread"),
    );
  };
  await openMenu();
  await app.press("Pin thread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.pinned === true);
  await openMenu();
  await app.press("Unpin thread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.pinned !== true);
  // Draft discard: type a draft, then discard it from the row menu.
  await app.type("Ask anything. @ files, $ skills, / commands", "draft!");
  await openMenu();
  await app.waitUntil(() => app.texts().includes("Discard draft"));
  await app.press("Discard draft");
  await openMenu();
  await app.waitUntil(() => app.texts().includes("Pin thread"));
  expect(app.texts().includes("Discard draft")).toBe(false);
  // Mark unread, then selecting the thread clears it.
  await app.press("Mark unread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.unread === true);
  await app.press(titleSel);
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.unread !== true);
  // Settle collects the thread in the Settled shelf; un-settle returns it.
  await openMenu();
  await app.press("Settle thread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.settled === true);
  await app.press("Settled");
  await app.waitUntil(() => app.texts().includes("Un-settle thread") === false);
  await openMenu();
  await app.waitUntil(() => app.texts().includes("Un-settle thread"));
  await app.press("Un-settle thread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.settled !== true);
  // Copy submenu: choosing Branch fires the copy (the headless fake
  // clipboard does not record writes, same limitation as the message
  // Copy test — assert the menu closed on selection instead).
  await openMenu();
  await app.press("Copy");
  await app.waitUntil(() => app.texts().includes("Thread ID"));
  await app.press("Branch");
  await app.waitUntil(() => !app.texts().includes("Thread ID"));
  // Move to project via submenu.
  await openMenu();
  await app.press("Move to project…");
  await app.waitUntil(() => app.texts().includes("t1-code"));
  // nth=2: the two existing t1-code sidebar rows precede the submenu item.
  await app.press("t1-code >> nth=2");
  await app.waitUntil(
    () => storedThread("t-desktop-rewrite")?.projectId === "p-t1code",
  );
  // Archive from the menu.
  await openMenu();
  await app.press("Archive thread");
  await app.waitUntil(() => storedThread("t-desktop-rewrite")?.archived === true);
});

test("git quick action resolution and parsers", async () => {
  const {
    resolveGitQuickAction,
    gitMenuItems,
    parseGitPorcelain,
    parseGitNumstat,
    buildCommitPrompt,
    parseGeneratedPr,
    parsePrUrl,
  } = await import("./src/agent");
  const mk = (patch: any): any => ({
    branch: "feat/x",
    hasUpstream: true,
    upstreamBranch: "feat/x",
    ahead: 0,
    behind: 0,
    isDefaultBranch: false,
    hasRemote: true,
    hasChanges: false,
    files: [],
    ...patch,
  });
  expect(resolveGitQuickAction(null, false).hint).toBe("Git status is unavailable.");
  expect(resolveGitQuickAction(mk({}), true).hint).toBe("Git action in progress.");
  expect(resolveGitQuickAction(mk({ branch: null }), false).disabled).toBe(true);
  expect(resolveGitQuickAction(mk({ hasChanges: true, behind: 2 }), false)).toMatchObject({
    label: "Commit",
    action: "commit",
  });
  expect(resolveGitQuickAction(mk({ hasChanges: true, isDefaultBranch: true }), false).action).toBe("commit_push");
  expect(resolveGitQuickAction(mk({ hasChanges: true }), false).action).toBe("commit_push_pr");
  expect(resolveGitQuickAction(mk({ hasUpstream: false, hasRemote: false, ahead: 1 }), false)).toMatchObject({
    label: "Publish repository",
    disabled: true,
  });
  expect(resolveGitQuickAction(mk({ hasUpstream: false, ahead: 0 }), false).hint).toBe("No local commits to push.");
  expect(resolveGitQuickAction(mk({ hasUpstream: false, ahead: 2 }), false).action).toBe("create_pr");
  expect(resolveGitQuickAction(mk({ ahead: 1, behind: 1 }), false).label).toBe("Sync ref");
  expect(resolveGitQuickAction(mk({ behind: 1 }), false).action).toBe("pull");
  expect(resolveGitQuickAction(mk({ ahead: 1, isDefaultBranch: true }), false).action).toBe("push");
  expect(resolveGitQuickAction(mk({ ahead: 1 }), false).action).toBe("create_pr");
  expect(resolveGitQuickAction(mk({}), false).hint).toBe("Branch is up to date. No action needed.");
  const menu = gitMenuItems(mk({ hasChanges: true, ahead: 1 }), false);
  expect(menu.map((m) => m.id)).toEqual(["commit", "push", "create_pr"]);
  expect(menu.every((m) => !m.disabled)).toBe(true);
  const noRemote = gitMenuItems(mk({ hasRemote: false, hasUpstream: false, hasChanges: true }), false);
  expect(noRemote.map((m) => m.id)).toEqual(["commit"]);
  expect(parseGitPorcelain(" M src/a.ts\n?? new.txt\nR  old.ts -> renamed.ts")).toEqual([
    { path: "src/a.ts", staged: false, untracked: false },
    { path: "new.txt", staged: false, untracked: true },
    { path: "renamed.ts", staged: true, untracked: false },
  ]);
  expect(parseGitNumstat("3\t1\tsrc/a.ts\n-\t-\tbin.dat").get("src/a.ts")).toEqual({ additions: 3, deletions: 1 });
  const conventional = buildCommitPrompt({ styleMode: "conventional_commits", customInstructions: "", diff: "diff body", recentSubjects: [] });
  expect(conventional).toContain("Use Conventional Commits");
  const repo = buildCommitPrompt({ styleMode: "repo_conventions", customInstructions: "", diff: "d", recentSubjects: ["fix: old style"] });
  expect(repo).toContain("fix: old style");
  expect(parseGeneratedPr("feat: add x\n\nbody line")).toEqual({ title: "feat: add x", body: "body line" });
  expect(parsePrUrl("created https://github.com/o/r/pull/42 ok")).toBe("https://github.com/o/r/pull/42");
});

test("details git section shows disabled hint headless", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().some((x) => x.includes("Git status is unavailable.") || x.includes("Detached HEAD")));
  await app.press("Git action options");
  await app.waitUntil(() => app.texts().includes("Commit"));
});

test("details card mode and visibility parsing follow the original", async () => {
  const { resolveThreadDetailsCardMode } = await import("./src/RightPanel");
  // Inline fits exactly at the original threshold (280 card + 12 gap + 32
  // clearance + 48 lane padding + 640 min chat width = 1012) and height 184.
  expect(resolveThreadDetailsCardMode(1344, 848)).toBe("inline");
  expect(resolveThreadDetailsCardMode(1012, 848)).toBe("inline");
  expect(resolveThreadDetailsCardMode(1011, 848)).toBe("popover");
  expect(resolveThreadDetailsCardMode(1344, 184)).toBe("inline");
  expect(resolveThreadDetailsCardMode(1344, 183)).toBe("popover");
  expect(resolveThreadDetailsCardMode(0, 0)).toBe("popover");
  const { parseThreadPanelVisibility } = await import("./src/persistence");
  expect(parseThreadPanelVisibility(null)).toEqual({});
  expect(parseThreadPanelVisibility("not json")).toEqual({});
  // Persisted sanitization keeps only explicitly-closed-inline entries,
  // normalized to popoverOpen:false (rightPanelStore.ts).
  expect(
    parseThreadPanelVisibility(
      '{"a":{"inlineOpen":false,"popoverOpen":true},"b":{"inlineOpen":true,"popoverOpen":false},"c":{"x":1},"d":null}',
    ),
  ).toEqual({ a: { inlineOpen: false, popoverOpen: false } });
});

test("details card is resident by default and toggles per thread", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  // Resident inline card in the normal wide state, before any toggle press
  // (original DEFAULT_THREAD_PANEL_VISIBILITY inlineOpen:true).
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
  await app.press("Toggle thread details");
  await app.waitUntil(() => !app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
  // Another thread has its own visibility (default visible); returning to
  // the first thread restores its hidden state.
  await app.press("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
  await app.press("Rewrite t1-code desktop in nsh");
  await app.waitUntil(() => !app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
});

test("worktree naming and target path helpers", async () => {
  const {
    staticBranchName,
    sanitizeGeneratedBranch,
    worktreeTargetPath,
    buildBranchNamePrompt,
  } = await import("./src/agent");
  expect(staticBranchName("Add search feature!", "t3")).toBe("t3/add-search-feature");
  expect(staticBranchName("Add search feature!", "t3/")).toBe("t3/add-search-feature");
  expect(staticBranchName("Fix login", "")).toBe("fix-login");
  expect(staticBranchName("!!!", "t3")).toBe("t3/thread");
  expect(sanitizeGeneratedBranch("feat/cool-thing", "fallback text", "t3")).toBe("feat/cool-thing");
  expect(sanitizeGeneratedBranch("not a branch!", "fallback text", "t3")).toBe("t3/fallback-text");
  expect(sanitizeGeneratedBranch("a..b", "fallback text", "t3")).toBe("t3/fallback-text");
  expect(buildBranchNamePrompt({ mode: "static", instructions: "", userText: "x" })).toBeNull();
  expect(buildBranchNamePrompt({ mode: "semantic", instructions: "", userText: "Add x" })).toContain("semantic prefix");
  expect(buildBranchNamePrompt({ mode: "custom", instructions: "Use julius/ prefix", userText: "Add x" })).toContain("Use julius/ prefix");
  expect(worktreeTargetPath("/home/u/proj", "feat/x", "")).toBe("/home/u/proj/.git/t1code-worktrees/feat-x");
  expect(worktreeTargetPath("/home/u/proj", "feat/x", "/home/u/proj/wts")).toBe("/home/u/proj/wts/feat-x");
  expect(() => worktreeTargetPath("/home/u/proj", "b", "/elsewhere")).toThrow();
});

test("new thread env chip switches to worktree and send degrades gracefully", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Worktree"));
  await app.press("Worktree");
  await app.waitUntil(() =>
    (app.storage()[STORAGE_KEY] ?? "").includes('"envMode":"worktree"'),
  );
  await app.type("Ask anything. @ files, $ skills, / commands", "hello from worktree");
  await app.press("Send message");
  // Headless has no process spawn: worktree creation fails with a visible
  // reason and the send still lands as the demo fallback reply.
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
});

test("browser input normalization and origin helpers", async () => {
  const { normalizeBrowserInput, originOf, parseBrowserTabs, parseBrowserHistory } =
    await import("./src/BrowserPanel");
  expect(normalizeBrowserInput("example.com/x", "/home/u/proj")).toBe("https://example.com/x");
  expect(normalizeBrowserInput("127.0.0.1:5173", "/home/u/proj")).toBe("http://127.0.0.1:5173");
  expect(normalizeBrowserInput("localhost:3000/app", "/home/u/proj")).toBe("http://localhost:3000/app");
  expect(normalizeBrowserInput("https://a.b/c", "/home/u/proj")).toBe("https://a.b/c");
  expect(normalizeBrowserInput("ftp://a.b/c", "/home/u/proj")).toBeNull();
  expect(normalizeBrowserInput("just words here", "/home/u/proj")).toBeNull();
  expect(normalizeBrowserInput("./index.html", "/home/u/proj")).toContain("file:///home/u/proj/index.html");
  expect(normalizeBrowserInput("/tmp/a.html", "/home/u/proj")).toContain("file:///tmp/a.html");
  expect(originOf("http://127.0.0.1:5173/x")).toBe("http://127.0.0.1:5173");
  expect(originOf("file:///tmp/a.html")).toBeUndefined();
  expect(parseBrowserTabs(null)).toBeNull();
  expect(parseBrowserTabs(JSON.stringify({ tabs: [{ id: "t1", url: "https://a.b", title: "A" }], activeId: "missing" }))).toEqual({ tabs: [{ id: "t1", url: "https://a.b", title: "A" }], activeId: "t1" });
  expect(parseBrowserHistory(JSON.stringify([{ url: "https://a.b" }, { nope: 1 }]))).toEqual([{ url: "https://a.b", title: "https://a.b" }]);
});

test("browser panel navigates and persists tabs", async () => {
  const { BROWSER_TABS_KEY } = await import("./src/BrowserPanel");
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("No preview yet"));
  await app.type("label:Search or enter URL", "127.0.0.1:9");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts().includes("127.0.0.1"));
  await app.waitUntil(() =>
    (app.storage()[BROWSER_TABS_KEY] ?? "").includes("http://127.0.0.1:9"),
  );
  await app.press("New tab");
  await app.waitUntil(() => app.texts().includes("New tab"));
});

test("mcp config parsers and editors", async () => {
  const {
    parseJsonMcpServers,
    parseClaudeMcpServers,
    parseOpencodeMcp,
    parseCodexToml,
    applyCodexTomlEdit,
    applyJsonMcpEdit,
    splitCommandArgs,
  } = await import("./src/agent");
  const json = parseJsonMcpServers(
    JSON.stringify({
      mcpServers: {
        a: { command: "npx", args: ["-y", "srv"], env: { K: "V" } },
        b: { url: "https://x.example/mcp", headers: { Authorization: "Bearer z" }, disabled: true },
        c: { type: "sse", url: "https://y.example/sse" },
      },
    }),
    "fx",
    "fx",
  );
  expect(json.length).toBe(3);
  expect(json[0].transport).toEqual({ type: "stdio", command: "npx", args: ["-y", "srv"], env: [{ name: "K", value: "V" }] });
  expect(json[1].disabled).toBe(true);
  expect(json[1].transport.type).toBe("http");
  expect(json[2].transport).toEqual({ type: "unsupported", kind: "sse" });
  const claude = parseClaudeMcpServers(
    JSON.stringify({
      mcpServers: { top: { command: "x" } },
      projects: { "/home/u/proj": { mcpServers: { local: { command: "y" } } } },
    }),
    "claudeAgent",
    "Claude",
  );
  expect(claude.map((e) => e.name)).toEqual(["top", "local"]);
  expect(claude[1].project).toBe("/home/u/proj");
  const oc = parseOpencodeMcp(
    JSON.stringify({
      mcp: {
        one: { type: "local", command: ["node", "srv.js"], environment: { A: "1" } },
        two: { type: "remote", url: "https://r.example/mcp", enabled: false },
      },
    }),
    "opencode",
    "OpenCode",
  );
  expect(oc[0].transport).toMatchObject({ type: "stdio", command: "node", args: ["srv.js"] });
  expect(oc[1].disabled).toBe(true);
  const toml = [
    'model = "gpt-x"',
    "",
    "[mcp_servers.dbx]",
    'command = "dbx-mcp"',
    'args = ["--stdio"]',
    "",
    "[mcp_servers.dbx.env]",
    'TOKEN = "secret"',
    'PASSTHRU = "${HOME:-}"',
    "",
    "[mcp_servers.remote1]",
    'url = "https://r.example/mcp"',
    'bearer_token_env_var = "RTOKEN"',
    "enabled = false",
    "",
  ].join("\n");
  const codex = parseCodexToml(toml, "codex", "Codex");
  expect(codex.map((e) => e.name)).toEqual(["dbx", "remote1"]);
  expect(codex[0].transport).toMatchObject({ type: "stdio", command: "dbx-mcp", envPassthrough: ["HOME"] });
  expect(codex[1].disabled).toBe(true);
  expect(codex[1].transport).toMatchObject({ type: "http", bearerEnvVar: "RTOKEN" });
  const entry: any = {
    sourceId: "codex",
    sourceLabel: "Codex",
    name: "newone",
    disabled: false,
    transport: { type: "stdio", command: "srv", args: ["-x"], env: [{ name: "K", value: "V" }] },
  };
  const inserted = applyCodexTomlEdit(toml, "newone", entry);
  expect(inserted).toContain('[mcp_servers.newone]');
  expect(inserted).toContain('model = "gpt-x"');
  const reparsed = parseCodexToml(inserted, "codex", "Codex");
  expect(reparsed.map((e) => e.name)).toContain("newone");
  const deleted = applyCodexTomlEdit(inserted, "dbx", null);
  expect(parseCodexToml(deleted, "codex", "Codex").map((e) => e.name)).toEqual(["remote1", "newone"]);
  expect(deleted).toContain('[mcp_servers.remote1]');
  const jsonEdited = applyJsonMcpEdit(
    JSON.stringify({ mcpServers: { a: { command: "old", custom: 1 } } }),
    "json",
    "a",
    { sourceId: "fx", sourceLabel: "fx", name: "a", disabled: true, transport: { type: "stdio", command: "new", args: [], env: [] } },
  );
  const editedParsed = parseJsonMcpServers(jsonEdited, "fx", "fx");
  expect(editedParsed[0].disabled).toBe(true);
  expect(editedParsed[0].transport).toMatchObject({ command: "new" });
  expect(JSON.parse(jsonEdited).mcpServers.a.custom).toBe(1);
  expect(splitCommandArgs("-y @scope/pkg --flag 'two words' \"three words\"")).toEqual(["-y", "@scope/pkg", "--flag", "two words", "three words"]);
});

test("tools page renders both sections and the add form", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Tools");
  // Discovery outcome depends on the host machine's real agent configs
  // (entries, empty state, or read errors) — both section titles always render.
  await app.waitUntil(() => app.texts().includes("Found in your agents"));
  expect(app.texts()).toContain("MCP servers");
  await app.press("Add server");
  await app.waitUntil(() => app.texts().includes("Add an MCP server"));
});

test("mcp servers logic: grouping, notes, import detection, form validation", async () => {
  const {
    gatewayLikeOf,
    groupMcpServers,
    mcpServerNote,
    isAgentMcpServerInT3,
    suggestMcpServerName,
  } = await import("./src/mcpServers");
  const { draftOf, draftProblem, configOf } = await import("./src/mcpServerForm");
  const stdio = (command: string, env: never[] = []) => ({
    enabled: true,
    transport: { type: "stdio" as const, command, args: [] as string[], env },
  });
  const http = (url: string, headers: never[] = []) => ({
    enabled: true,
    transport: { type: "http" as const, url, headers },
  });
  const local = gatewayLikeOf("a", stdio("npx") as never, true);
  expect(local.signIn).toBe("no-sign-in");
  expect(mcpServerNote(local, local.config)?.kind).toBe("local");
  const remote = gatewayLikeOf("b", http("https://localhost:8080/mcp") as never, true);
  expect(mcpServerNote(remote, remote.config)).toBeNull();
  const grouped = groupMcpServers([local, remote]);
  expect(grouped.showGroupHeaders).toBe(true);
  expect(grouped.groups.map((g) => g.group)).toEqual(["needs-sign-in", "other"]);
  const insecure = gatewayLikeOf("c", http("https://203.0.113.9/mcp") as never, true);
  expect(mcpServerNote(insecure, insecure.config)?.kind).toBe("insecure");
  const off = gatewayLikeOf("d", { ...stdio("npx"), enabled: false } as never, true);
  expect(mcpServerNote(off, off.config)?.kind).toBe("turned-off");
  expect(suggestMcpServerName("My Server!", new Set())).toBe("my-server");
  expect(suggestMcpServerName("My Server!", new Set(["my-server"]))).toBe("my-server-2");
  const found = {
    name: "dbx",
    transport: { type: "stdio", command: "dbx-mcp", args: ["-x"], env: [{ name: "K", value: "V" }] },
    sources: [{ driver: "codex", agent: "Codex", file: "~/.codex/config.toml" }],
  };
  const saved = {
    dbx: {
      enabled: true,
      transport: {
        type: "stdio",
        command: "dbx-mcp",
        args: ["-x"],
        env: [{ name: "K", value: "V", sensitive: false }],
      },
    },
  };
  expect(isAgentMcpServerInT3(found as never, saved as never)).toBe(true);
  expect(
    isAgentMcpServerInT3(
      { ...found, transport: { ...found.transport, command: "other" } } as never,
      saved as never,
    ),
  ).toBe(false);
  // Form validation + config round-trip.
  expect(draftProblem(draftOf(""), new Set())?.field).toBe("name");
  expect(draftProblem(draftOf("Bad Name"), new Set())?.field).toBe("name");
  expect(draftProblem(draftOf("srv", http("https://example.com/mcp").transport), new Set(["srv"]))?.reason).toBe("taken");
  expect(draftProblem(draftOf("srv", http("https://example.com/mcp").transport), new Set())).toBeUndefined();
  const roundTrip = configOf(draftOf("srv", stdio("npx").transport));
  expect(roundTrip.transport).toEqual(stdio("npx").transport);
});

test("tools page: add server validates then saves to the registry", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Tools");
  await app.waitUntil(() => app.texts().includes("MCP servers"));
  await app.press("Add server");
  await app.waitUntil(() => app.texts().includes("Add an MCP server"));
  // Empty submit surfaces the name problem (original attempted-state validation).
  await app.press("Add server >> nth=1");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("starting with a letter")),
  );
  await app.type("label:Name", "myserver");
  await app.type("label:Command", "npx");
  await app.press("Add server >> nth=1");
  await app.waitUntil(() =>
    (app.storage()[MCP_SERVERS_STORAGE_KEY] ?? "").includes('"myserver"'),
  );
  await app.waitUntil(() => app.texts().includes("myserver"));
});

test("tools page: edit and remove a stored server", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MCP_SERVERS_STORAGE_KEY]: JSON.stringify({
        srv: {
          enabled: true,
          transport: { type: "stdio", command: "srv", args: [], env: [] },
        },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Tools");
  await app.waitUntil(() => app.texts().includes("srv"));
  await app.press("More for srv");
  await app.press("Edit");
  await app.waitUntil(() => app.texts().includes("Edit srv"));
  await app.press("Cancel");
  await app.waitUntil(() => !app.texts().includes("Edit srv"));
  await app.press("More for srv");
  await app.press("Remove");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Remove srv?")));
  await app.press("Remove");
  await app.waitUntil(() => !(app.storage()[MCP_SERVERS_STORAGE_KEY] ?? "").includes('"srv"'));
});

test("sidebar blocks group members adjacently", async () => {
  const { buildSidebarBlocks } = await import("./src/Sidebar");
  const t = (id: string, group?: { id: string; name: string }): any => ({
    id,
    title: id,
    projectId: "p1",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    model: "x",
    messages: [],
    ...(group ? { group } : {}),
  });
  const blocks = buildSidebarBlocks([
    t("a"),
    t("b", { id: "g1", name: "G" }),
    t("c"),
    t("d", { id: "g1", name: "G" }),
    t("e", { id: "g2", name: "H" }),
  ]);
  expect(blocks.map((b: any) => b.kind)).toEqual(["thread", "group", "thread", "group"]);
  expect(blocks[1]).toMatchObject({ group: { id: "g1" }, members: [{ id: "b" }, { id: "d" }] });
  expect(blocks[3]).toMatchObject({ group: { id: "g2" }, members: [{ id: "e" }] });
  const single = buildSidebarBlocks([t("x")] as any);
  expect(single.length).toBe(1);
  expect(single[0].kind).toBe("thread");
});

test("thread groups: add, collapse, pin group, dissolve", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((x: any) => x.id === id);
  };
  const { initialThreads } = await import("./src/data");
  const groupedId = initialThreads.find(
    (x) => x.title === "Fix sidebar thread grouping",
  )!.id;
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Add to group…"));
  await app.press("Add to group…");
  await app.waitUntil(() => app.texts().includes("Cancel"));
  await app.type("label:Group name", "Trip");
  await app.press("Add to group");
  await app.waitUntil(() => storedThread(groupedId)?.group?.name === "Trip");
  await app.waitUntil(() => app.texts().includes("Trip"));
  // Collapse the group from its header.
  await app.press("Trip");
  await app.waitUntil(() => !app.texts().includes("Fix sidebar thread grouping"));
  await app.press("Trip");
  await app.waitUntil(() => app.texts().includes("Fix sidebar thread grouping"));
  // Pin the whole group from its actions menu.
  await app.press("Group actions for Trip");
  await app.waitUntil(() => app.texts().includes("Pin group"));
  await app.press("Pin group");
  await app.waitUntil(() => storedThread(groupedId)?.pinned === true);
  // Dissolve via the group menu + confirm dialog.
  await app.press("Group actions for Trip");
  await app.waitUntil(() => app.texts().includes("Ungroup threads"));
  await app.press("Ungroup threads");
  await app.waitUntil(() => app.texts().includes("Threads stay in their current lists."));
  await app.press("Ungroup threads");
  await app.waitUntil(() => storedThread(groupedId)?.group === undefined);
});

test("scheduled task scheduling math", async () => {
  const {
    nextScheduledRunAt,
    nextRunAfterRun,
    isMissedFixedTimeRun,
    describeSchedule,
  } = await import("./src/agent");
  const { parseScheduledTasks } = await import("./src/persistence");
  const t0 = new Date(2026, 11, 10, 8, 0, 0).getTime(); // Thu 08:00 local
  expect(nextScheduledRunAt({ type: "interval", everyMs: 1000 }, t0)).toBe(t0 + 60000);
  expect(nextScheduledRunAt({ type: "interval", everyMs: 3600000 }, t0)).toBe(t0 + 3600000);
  expect(nextScheduledRunAt({ type: "fixed_time", timeOfDay: "09:30" }, t0)).toBe(new Date(2026, 11, 10, 9, 30).getTime());
  expect(nextScheduledRunAt({ type: "fixed_time", timeOfDay: "07:00" }, t0)).toBe(new Date(2026, 11, 11, 7, 0).getTime());
  // Weekdays: 0=Sunday; from Thu, next Monday 09:00 when only Mondays (1) allowed.
  expect(nextScheduledRunAt({ type: "fixed_time", timeOfDay: "09:00", weekdays: [1] }, t0)).toBe(new Date(2026, 11, 14, 9, 0).getTime());
  const future = new Date(t0 + 3600000).toISOString();
  expect(nextScheduledRunAt({ type: "once", runAt: future }, t0)).toBe(Date.parse(future));
  expect(nextScheduledRunAt({ type: "once", runAt: new Date(t0 - 1000).toISOString() }, t0)).toBeNull();
  // Manual early run of a once task does not consume it.
  expect(nextRunAfterRun({ type: "once", runAt: future }, t0, t0 + 1000)).toBe(Date.parse(future));
  expect(isMissedFixedTimeRun({ type: "fixed_time", timeOfDay: "09:00" }, t0, t0 + 11 * 60000)).toBe(true);
  expect(isMissedFixedTimeRun({ type: "fixed_time", timeOfDay: "09:00" }, t0, t0 + 5 * 60000)).toBe(false);
  expect(describeSchedule({ type: "interval", everyMs: 1800000 })).toContain("30");
  const parsed = parseScheduledTasks(JSON.stringify({
    tasks: [{
      id: "task-1", title: "Night", prompt: "check", enabled: true,
      schedule: { type: "interval", everyMs: 1000 }, projectId: "p-nsh",
      threadId: null, threadMode: "new_thread", envMode: "local",
      model: null, permissionMode: null, createdAt: 1, updatedAt: 1,
      nextRunAt: 999, lastRunAt: 5, lastRunStatus: "running", lastRunError: null, runCount: 2,
    }],
    runs: [{ id: "r1", taskId: "task-1", threadId: "t1", startedAt: 5, finishedAt: null, status: "running" }],
  }));
  expect(parsed.tasks.length).toBe(1);
  expect(parsed.tasks[0].lastRunStatus).toBe("failed");
  expect(parsed.runs[0].status).toBe("failed");
  expect(parseScheduledTasks("junk")).toEqual({ tasks: [], runs: [] });
});

test("scheduled tasks page creates and runs a task", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Scheduled tasks");
  await app.waitUntil(() => app.texts().includes("No scheduled tasks"));
  await app.press("New task");
  await app.waitUntil(() => app.texts().includes("Schedule type"));
  await app.type("label:Title", "Nightly check");
  await app.type("label:Prompt", "summarize changes");
  await app.press("Create task");
  await app.waitUntil(() =>
    (app.storage()[SCHEDULED_TASKS_KEY] ?? "").includes("Nightly check"),
  );
  await app.press("Run now");
  await app.waitUntil(() =>
    (app.storage()[SCHEDULED_TASKS_KEY] ?? "").includes('"runCount":1'),
  );
  await app.waitUntil(
    () => (app.storage()[SCHEDULED_TASKS_KEY] ?? "").includes('"status":"failed"'),
    { timeout: 30000 },
  );
});

test("labs/snapshot/browser settings parse", async () => {
  const { parseLabsSettings, parseSnapShotSettings, parseBrowserSettings, browserSearchTemplate, DEFAULT_LABS_SETTINGS, DEFAULT_SNAP_SHOT_SETTINGS, DEFAULT_BROWSER_SETTINGS } =
    await import("./src/persistence");
  expect(parseLabsSettings(null)).toEqual(DEFAULT_LABS_SETTINGS);
  expect(DEFAULT_LABS_SETTINGS.threadGroupsEnabled).toBe(true);
  expect(DEFAULT_LABS_SETTINGS.workflowSkippedRunsKept).toBe(500);
  const labs = parseLabsSettings(JSON.stringify({ threadGroupsEnabled: false, agentFeedbackMode: "auto", workflowSkippedRunsKept: 99999 }));
  expect(labs.threadGroupsEnabled).toBe(false);
  expect(labs.agentFeedbackMode).toBe("auto");
  expect(labs.workflowSkippedRunsKept).toBe(10000);
  expect(parseSnapShotSettings(null)).toEqual(DEFAULT_SNAP_SHOT_SETTINGS);
  const snap = parseSnapShotSettings(JSON.stringify({ enabled: true, sound: "camera-shutter", shortcutKind: "modifier-pair", shortcutModifier: "alt" }));
  expect(snap.enabled).toBe(true);
  expect(snap.sound).toBe("camera-shutter");
  expect(snap.shortcutModifier).toBe("alt");
  expect(parseBrowserSettings(null)).toEqual(DEFAULT_BROWSER_SETTINGS);
  const bs = parseBrowserSettings(JSON.stringify({ homepage: "https://example.com", searchEngine: "google", restoreTabs: false }));
  expect(bs.homepage).toBe("https://example.com");
  expect(bs.restoreTabs).toBe(false);
  expect(browserSearchTemplate(bs)).toContain("google.com/search?q=");
  expect(browserSearchTemplate({ ...bs, searchEngine: "custom", customSearchUrl: "https://s.example/?q=%s" })).toBe("https://s.example/?q=%s");
});

test("settings sweep pages persist", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("About");
  await app.waitUntil(() => app.texts().some((x) => x.includes("1.0.0")));
  await app.press("Labs");
  await app.waitUntil(() => app.texts().includes("Thread groups"));
  await app.press("Thread groups");
  await app.waitUntil(() =>
    (app.storage()[LABS_SETTINGS_KEY] ?? "").includes('"threadGroupsEnabled":false'),
  );
  await app.press("SnapShots");
  await app.waitUntil(() => app.texts().includes("Enable snapshots"));
  await app.press("Enable snapshots");
  await app.waitUntil(() =>
    (app.storage()[SNAP_SHOT_SETTINGS_KEY] ?? "").includes('"enabled":true'),
  );
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("Homepage"));
  // app.type loses characters after the first against controlled
  // inputs in this harness; paste delivers the full text at once.
  await app.paste("label:Homepage", { text: "https://example.com" });
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes("https://example.com"),
  );
});

test("snooze preset parse and resolve math", async () => {
  const { parseThreadDefaults, DEFAULT_SNOOZE_PRESETS } = await import("./src/persistence");
  const {
    resolveSnoozePresets,
    snoozeWakeLabel,
    canSnoozeThread,
    orderThreadsForJump,
    INDEFINITE_SNOOZE_UNTIL,
  } = await import("./src/agent");
  expect(parseThreadDefaults(null).snoozePresets).toEqual(DEFAULT_SNOOZE_PRESETS);
  const td = parseThreadDefaults(
    JSON.stringify({
      snoozePresets: [
        { kind: "after", minutes: 30 },
        { kind: "after", minutes: 0 },
        { kind: "at", day: "monday", time: "09:00" },
        { kind: "at", day: "funday", time: "09:00" },
        { kind: "at", day: "today", time: "9:00" },
      ],
    }),
  );
  expect(td.snoozePresets).toEqual([
    { kind: "after", minutes: 30 },
    { kind: "at", day: "monday", time: "09:00" },
    { kind: "at", day: "today", time: "9:00" },
  ]);
  const now = Date.parse("2026-12-10T10:00:00");
  const resolved = resolveSnoozePresets(
    [
      { kind: "after", minutes: 180 },
      { kind: "after", minutes: 60 },
      { kind: "at", day: "today", time: "09:00" },
      { kind: "after", minutes: 60 },
    ],
    now,
  );
  expect(resolved.map((r) => r.label)).toEqual(["In 1 hour", "In 3 hours", "Indefinitely"]);
  expect(resolved[0].snoozedUntil).toBe(now + 60 * 60000);
  expect(resolved[2].snoozedUntil).toBe(INDEFINITE_SNOOZE_UNTIL);
  expect(snoozeWakeLabel(now + 30 * 60000, now)).toBe("30m");
  expect(snoozeWakeLabel(now + 2 * 3600 * 1000, now)).toBe("2h");
  expect(snoozeWakeLabel(INDEFINITE_SNOOZE_UNTIL, now)).toBe("\u221e");
  expect(canSnoozeThread({ status: "running", messages: [] })).toBe(false);
  expect(
    canSnoozeThread({ status: "idle", messages: [{ approvalState: "pending" }] }),
  ).toBe(false);
  expect(canSnoozeThread({ status: "idle", messages: [] })).toBe(true);
  const mk = (id: string, extra: any = {}): any => ({
    id,
    projectId: "p",
    title: id,
    branch: "main",
    envMode: "local",
    status: "idle",
    messages: [],
    ...extra,
  });
  const ordered = orderThreadsForJump(
    [
      mk("a"),
      mk("b", { pinned: true }),
      mk("c", { snoozedUntil: now + 1000 }),
      mk("d", { settled: true }),
      mk("e", { archived: true }),
      mk("f", { botSlug: "ada" }),
    ],
    now,
  );
  expect(ordered.map((t: any) => t.id)).toEqual(["b", "a"]);
});

test("thread snooze: preset, shelf, wake", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((x: any) => x.id === id);
  };
  const { initialThreads } = await import("./src/data");
  const targetId = initialThreads.find(
    (x) => x.title === "Fix sidebar thread grouping",
  )!.id;
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Snooze"));
  await app.press("Snooze");
  await app.waitUntil(() => app.texts().includes("In 1 hour"));
  await app.press("In 1 hour");
  await app.waitUntil(() => (storedThread(targetId)?.snoozedUntil ?? 0) > Date.now());
  await app.press("Snoozed");
  await app.waitUntil(() => app.texts().includes("Fix sidebar thread grouping"));
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Wake thread"));
  await app.press("Wake thread");
  await app.waitUntil(() => storedThread(targetId)?.snoozedUntil == null);
});

test("custom snooze dialog and presets editor persist", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((x: any) => x.id === id);
  };
  const { initialThreads } = await import("./src/data");
  const targetId = initialThreads.find(
    (x) => x.title === "Fix sidebar thread grouping",
  )!.id;
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Snooze"));
  await app.press("Snooze");
  await app.waitUntil(() => app.texts().includes("Custom\u2026"));
  await app.press("Custom\u2026");
  await app.waitUntil(() => app.texts().includes("Custom snooze"));
  await app.paste("label:Minutes", { text: "5" });
  await app.press("Snooze");
  await app.waitUntil(() => (storedThread(targetId)?.snoozedUntil ?? 0) > Date.now() + 4 * 60000);
  await app.press("Settings");
  await app.press("Threads");
  await app.waitUntil(() => app.texts().includes("Snooze options"));
  await app.waitUntil(() => app.texts().some((x) => x.includes("Menu now:")));
  await app.press("Add option");
  await app.waitUntil(() => {
    const raw = app.storage()[THREAD_DEFAULTS_KEY] ?? "";
    return raw.includes('"minutes":30');
  });
});

test("bots pure helpers: slug, templates, context, parse", async () => {
  const {
    botSlugFromName,
    uniqueBotSlug,
    defaultSoulTemplate,
    defaultMemoryTemplate,
    buildBotContextBlock,
    buildConsolidationPrompt,
    formatByteCount,
  } = await import("./src/bots");
  const { parseBots, isValidBotMemoryFilePath, BOTS_KEY } = await import("./src/persistence");
  expect(typeof BOTS_KEY).toBe("string");
  expect(botSlugFromName("Ada Lovelace")).toBe("ada-lovelace");
  expect(botSlugFromName("  Caf\u00e9   Bot!! ")).toBe("cafe-bot");
  expect(botSlugFromName("!!!")).toBe("bot");
  expect(botSlugFromName("My Project")).toBe("my-project");
  expect(botSlugFromName("con")).toBe("con-project");
  expect(uniqueBotSlug("Ada", new Set(["ada", "ada-2"])) ).toBe("ada-3");
  const soul = defaultSoulTemplate({ name: "Ada", purpose: "", template: "reviewer" });
  expect(soul.startsWith("# Ada\n\nCode and design reviewer")).toBe(true);
  expect(soul).toContain("## Role & Principles");
  const memory = defaultMemoryTemplate({ name: "Ada", purpose: "Reviews PRs" });
  expect(memory).toContain("# Ada: Memory");
  expect(memory).toContain("> Purpose: Reviews PRs");
  expect(isValidBotMemoryFilePath("notes.md")).toBe(true);
  expect(isValidBotMemoryFilePath("../evil.md")).toBe(false);
  expect(isValidBotMemoryFilePath("/abs.md")).toBe(false);
  expect(isValidBotMemoryFilePath("notes.txt")).toBe(false);
  const bots = parseBots(JSON.stringify([
    {
      slug: "ada",
      title: "Ada",
      purpose: "Reviews PRs",
      template: "reviewer",
      workspaceRoot: "/tmp/ada",
      homeThreadId: "t1",
      soul: "# Ada",
      memory: "# Memory",
      memoryFiles: [
        { relativePath: "inbox.md", content: "hi" },
        { relativePath: "../evil.md", content: "x" },
      ],
      model: null,
      createdAt: 1,
      updatedAt: 2,
    },
    { slug: "", title: "No slug" },
    { slug: "bad-template", title: "BT", template: "wizard" },
  ]));
  expect(bots.length).toBe(2);
  expect(bots[0].memoryFiles).toEqual([{ relativePath: "inbox.md", content: "hi" }]);
  expect(bots[1].template).toBe("general");
  const ctx = buildBotContextBlock({
    slug: "ada",
    title: "Ada",
    purpose: "Reviews PRs",
    soul: "# Ada\nBe precise.",
    memory: "# Memory\nPrefers short answers.",
    memoryFiles: [{ relativePath: "inbox.md", content: "hi" }],
  });
  expect(ctx).toContain('<bot_identity slug="ada" title="Ada">');
  expect(ctx).toContain("Purpose: Reviews PRs");
  expect(ctx).toContain("- memory/inbox.md");
  expect(ctx).toContain("<bot_memory_protocol>");
  const prompt = buildConsolidationPrompt({
    botTitle: "Ada",
    maxMemoryBytes: 8192,
    memoryFiles: ["inbox.md"],
    recentThreadsSummary: "### Thread: X",
  });
  expect(prompt).toContain('Consolidate persistent memory for bot "Ada".');
  expect(prompt).toContain("Recent conversation excerpts:");
  expect(formatByteCount(512)).toBe("512 B");
  expect(formatByteCount(2048)).toBe("2.0 KB");
});

test("bots UI: create, edit memory, home chat, consolidate, delete", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const storedBots = () => JSON.parse(app.storage()[BOTS_KEY] ?? "[]");
  const storedThreads = () => JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
  await app.press("Settings");
  await app.press("Bots >> nth=2");
  await app.waitUntil(() => app.texts().includes("No bots yet"));
  await app.press("New bot >> nth=1");
  await app.waitUntil(() => app.texts().includes("Template"));
  await app.paste("label:Name", { text: "Ada Lovelace" });
  await app.press("Create bot");
  await app.waitUntil(() => (app.storage()[BOTS_KEY] ?? "").includes('"slug":"ada-lovelace"'));
  await app.waitUntil(() => app.texts().includes("Ada Lovelace"));
  await app.press("Persona & memory");
  await app.waitUntil(() => app.texts().includes("SOUL.md"));
  await app.paste("label:SOUL.md content", { text: "# Ada Lovelace\n\nEdited soul line." });
  await app.press("Save");
  await app.waitUntil(() => (storedBots()[0]?.soul ?? "").includes("Edited soul line."));
  expect(storedBots()[0].template).toBe("general");
  expect(storedBots()[0].memoryFiles.length).toBe(1);
  await app.press("Home chat");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Ada Lovelace \u00b7 Home")));
  await app.waitUntil(() => storedBots()[0]?.homeThreadId != null);
  const homeId = storedBots()[0].homeThreadId;
  expect(storedThreads().some((t: any) => t.id === homeId && t.botSlug === "ada-lovelace")).toBe(true);
  // Consolidate from the settings row launches a consolidation thread.
  await app.press("Settings");
  await app.press("Bots >> nth=2");
  await app.waitUntil(() => app.texts().includes("Ada Lovelace"));
  await app.press("Consolidate");
  await app.waitUntil(() =>
    storedThreads().some(
      (t: any) =>
        t.title === "Consolidate memory" &&
        t.messages.some((m: any) => (m.text ?? "").includes("Consolidate persistent memory")),
    ),
  );
  // Delete the bot (two-step) to clean up.
  await app.press("Settings");
  await app.press("Bots >> nth=2");
  await app.waitUntil(() => app.texts().includes("Ada Lovelace"));
  await app.press("Delete bot");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Delete Ada Lovelace?")));
  await app.press("text:Delete bot");
  await app.waitUntil(() => storedBots().length === 0);
});

test("secrets/devices pure helpers", async () => {
  const {
    parseSecretProviders,
    classifySecretProvider,
    secretProviderIdFromName,
    fallbackSecretProviderId,
  } = await import("./src/persistence");
  const { parseDeviceHosts, deviceHostIdFromLabel, isValidDeviceHostId } = await import(
    "./src/persistence"
  );
  const { sshProbeArgs, parseSimulatorProbeOutput } = await import("./src/agent");
  expect(secretProviderIdFromName("Work 1Password")).toBe("work-1password");
  expect(secretProviderIdFromName("\u4e2d\u6587\u540d")).toBe(null);
  expect(fallbackSecretProviderId(new Set(["one-password"]))).toBe("one-password-2");
  expect(classifySecretProvider({ kind: "one_password", config: { account: "work" } })).toEqual({
    kind: "one_password",
    account: "work",
  });
  expect(classifySecretProvider({ kind: "vault99", config: {} })).toEqual({ kind: "unsupported" });
  expect(classifySecretProvider({ kind: "one_password", config: { account: "-bad" } })).toEqual({
    kind: "unsupported",
  });
  const providers = parseSecretProviders(
    JSON.stringify([
      { id: "work", kind: "one_password", label: "Work", config: { account: "work" } },
      { id: "work", kind: "one_password", label: "Dupe", config: { account: "x" } },
      { id: "bad id!", kind: "one_password", label: "Bad" },
      { id: "future", kind: "future_kind", label: "Future", config: { any: true } },
    ]),
  );
  expect(providers.map((e) => e.id)).toEqual(["work", "future"]);
  expect(isValidDeviceHostId("build-box")).toBe(true);
  expect(isValidDeviceHostId("local")).toBe(false);
  expect(deviceHostIdFromLabel("Local", new Set())).toBe("host");
  expect(deviceHostIdFromLabel("Build Box", new Set(["build-box"]))).toBe("build-box-2");
  const hosts = parseDeviceHosts(
    JSON.stringify({
      ssh: [
        { id: "build", label: "Build", target: "user@build.local", port: 2222 },
        { id: "bad", label: "Bad", target: "-oProxyCommand=evil" },
        { id: "build", label: "Dupe", target: "a@b" },
      ],
      eas: [{ id: "expo1", label: "Expo", maxSessionMinutes: 30, idleMinutes: 45 }],
      simlock: [
        { id: "sim1", label: "Sim", gatewayUrl: "https://gw.example.com:4700" },
        { id: "sim2", label: "Bad", gatewayUrl: "ftp://nope" },
      ],
    }),
  );
  expect(hosts.ssh.length).toBe(1);
  expect(hosts.ssh[0].port).toBe(2222);
  expect(hosts.eas[0]).toMatchObject({ maxSessionMinutes: 30, idleMinutes: 29, maxConcurrentSessions: 2 });
  expect(hosts.simlock.length).toBe(1);
  expect(hosts.simlock[0].maxLeaseMinutes).toBe(60);
  const args = sshProbeArgs({ target: "user@h", identityFile: "~/.ssh/id", port: 2222 });
  expect(args).toContain("BatchMode=yes");
  expect(args.slice(-2)).toEqual(["user@h", "true"]);
  const sim = parseSimulatorProbeOutput(
    JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-17-0": [{}, {}], "com.apple.CoreSimulator.SimRuntime.watchOS": [{}] } }) +
      "\n__SIMCTL_END__\nList of devices attached\nemulator-5554\tdevice product:sdk model:Pixel\n0a1b\toffline\n",
  );
  expect(sim.ios).toMatchObject({ available: true, count: 3 });
  expect(sim.android).toMatchObject({ available: true, count: 1 });
  const none = parseSimulatorProbeOutput("");
  expect(none.ios.available).toBe(false);
  expect(none.android.detail).toBe("Not set up on this machine.");
});

test("secrets page creates a provider", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Secrets");
  await app.waitUntil(() => app.texts().includes("No secret providers configured."));
  await app.press("Add provider");
  await app.waitUntil(() => app.texts().includes("Account"));
  await app.paste("label:Name", { text: "Work 1Password" });
  await app.paste("label:Account", { text: "work-acct" });
  await app.press("Save");
  await app.waitUntil(() =>
    (app.storage()[SECRET_PROVIDERS_KEY] ?? "").includes('"id":"work-1password"'),
  );
  await app.waitUntil(() => app.texts().includes("Work 1Password"));
  await app.press("Reveal");
  await app.waitUntil(() => app.texts().some((x) => x.includes("work-acct")));
});

test("devices page adds ssh host + local simulators section", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Devices");
  await app.waitUntil(() => app.texts().includes("No device hosts configured."));
  await app.waitUntil(() => app.texts().includes("Local simulators"));
  await app.press("Add SSH host");
  await app.waitUntil(() => app.texts().includes("Target"));
  await app.paste("label:Name", { text: "Build box" });
  await app.paste("label:Target", { text: "user@build.local" });
  await app.press("Save");
  await app.waitUntil(() =>
    (app.storage()[DEVICE_HOSTS_KEY] ?? "").includes('"target":"user@build.local"'),
  );
  await app.waitUntil(() => app.texts().includes("Build box"));
});

test("connections and access pages render local state", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Environments");
  await app.waitUntil(() => app.texts().includes("Local environment"));
  await app.waitUntil(() => app.texts().some((x) => x.includes("1 machine, no links")));
  await app.press("List");
  await app.waitUntil(() => app.texts().includes("No remote environments yet."));
  await app.press("Sharing & access");
  await app.waitUntil(() => app.texts().includes("No pairing links or client sessions."));
  await app.waitUntil(() => app.texts().includes("No device has connected through T3 Connect yet."));
});

test("environments registry parse, allocation, formatting", async () => {
  const { parseEnvironments, allocateTunnelPort, formatSshTarget, ENVIRONMENTS_STORAGE_KEY: ENV_KEY } =
    await import("./src/persistence");
  expect(ENV_KEY).toBe("t1code-nsh.environments.v1");
  expect(parseEnvironments(null)).toEqual([]);
  const parsed = parseEnvironments(
    JSON.stringify({
      list: [
        { id: "a-box", label: "A", kind: "ssh", target: "u@h1", tunnelPort: 14196 },
        { id: "local", label: "Local", kind: "ssh", target: "u@h2" },
        { id: "a-box", label: "dup", kind: "ssh", target: "u@h3" },
        { id: "bad", label: "Bad", kind: "eas", target: "u@h4" },
        { id: "spaced", label: "S", kind: "ssh", target: "has space" },
        { id: "b-box", label: "B", kind: "ssh", target: "u@h5", port: 2222, identityFile: "~/.ssh/id", enabled: false, pinned: true },
      ],
    }),
  );
  expect(parsed.map((e) => e.id)).toEqual(["a-box", "b-box"]);
  expect(parsed[0].enabled).toBe(true);
  expect(parsed[0].remoteServePort).toBe(14096);
  expect(parsed[1].tunnelPort).toBe(14197);
  expect(parsed[1].enabled).toBe(false);
  expect(parsed[1].pinned).toBe(true);
  expect(allocateTunnelPort(parsed)).toBe(14198);
  expect(formatSshTarget(parsed[1])).toBe("u@h5:2222");
  expect(formatSshTarget(parsed[0])).toBe("u@h1");
});

test("environments page: pin groups, selector test, switch, remove, add flow", async () => {
  const seeded = JSON.stringify({
    list: [
      { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: true, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
      { id: "dev-vm", label: "Dev VM", kind: "ssh", target: "dev@vm.local", port: 2222, enabled: true, pinned: false, tunnelPort: 14197, remoteServePort: 14096, createdAt: 2 },
    ],
  });
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [ENVIRONMENTS_STORAGE_KEY]: seeded },
  });
  const storedEnvs = () =>
    (JSON.parse(app.storage()[ENVIRONMENTS_STORAGE_KEY] ?? '{"list":[]}').list ?? []) as any[];
  await app.press("Settings");
  await app.press("Environments");
  await app.waitUntil(() => app.texts().includes("Build box"));
  // Map is the default view: client node, primary pill, env cards, count.
  await app.waitUntil(() => app.texts().includes("This device"));
  expect(app.texts().some((x) => x.includes("3 machines, no links"))).toBe(true);
  expect(app.texts().some((x) => x.includes("Not connected"))).toBe(true);
  // List view carries the pinned groups and target subtitles.
  await app.press("List");
  await app.waitUntil(() => app.texts().includes("Pinned"));
  await app.waitUntil(() => app.texts().includes("Other environments"));
  expect(app.texts().some((x) => x.includes("SSH user@build.local"))).toBe(true);
  // The environment selector lives on Sharing & access (original split);
  // Test connection settles on a visible failure in the test host.
  await app.press("Sharing & access");
  await app.waitUntil(() => app.texts().includes("This machine"));
  await app.press("Environment");
  await app.press("Dev VM");
  await app.waitUntil(() => app.texts().includes("SSH dev@vm.local:2222"));
  await app.press("Test connection");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Connection failed")));
  // Enabled switch persists (back on the Environments list).
  await app.press("Environments");
  await app.waitUntil(() => app.texts().includes("Dev VM"));
  await app.press("Switch off Dev VM");
  await app.waitUntil(() => storedEnvs().find((e) => e.id === "dev-vm")?.enabled === false);
  // Ellipsis menu remove persists.
  await app.press("More actions for Build box");
  await app.press("Remove");
  await app.waitUntil(() => !storedEnvs().some((e) => e.id === "build-box"));
  // Add flow: empty submit validates, then valid save allocates next tunnel port.
  await app.press("Add environment");
  await app.waitUntil(() => app.texts().includes("Identity file"));
  await app.press("Save");
  await app.waitUntil(() => app.texts().includes("Enter a name."));
  await app.type("label:Name", "Lab");
  await app.type("label:Target", "lab@host.local");
  await app.press("Save");
  await app.waitUntil(() => storedEnvs().some((e) => e.target === "lab@host.local"));
  // Build box (14196) was removed above, so allocation reuses the first free port.
  expect(storedEnvs().find((e) => e.target === "lab@host.local")?.tunnelPort).toBe(14196);
});

test("environment settings: sparse parse, effective layering, mixed detection", async () => {
  const P = await import("./src/persistence");
  expect(P.parseEnvironmentSettings(null)).toEqual({});
  const map = P.parseEnvironmentSettings(
    JSON.stringify({
      "build-box": {
        threadDefaults: {
          ghqCloneLayout: true,
          model: { providerID: "opencode", modelID: "x", label: "X" },
        },
        labs: { mcpGatewayEnabled: true },
        bogus: 1,
      },
      local: { threadDefaults: { ghqCloneLayout: true } },
      "bad id!": { threadDefaults: { ghqCloneLayout: true } },
    }),
  );
  expect(Object.keys(map)).toEqual(["build-box"]);
  expect(map["build-box"].threadDefaults?.ghqCloneLayout).toBe(true);
  expect(map["build-box"].labs).toEqual({ mcpGatewayEnabled: true });
  const global = { ...P.DEFAULT_THREAD_DEFAULTS };
  const eff = P.effectiveThreadDefaults("build-box", global, map);
  expect(eff.ghqCloneLayout).toBe(true);
  expect(eff.model?.modelID).toBe("x");
  expect(eff.responseStreamingMode).toBe("paragraph");
  expect(P.effectiveThreadDefaults("local", global, map)).toBe(global);
  expect(P.effectiveThreadDefaults(undefined, global, map)).toBe(global);
  const mixed = P.scopedMixed([global, eff], ["ghqCloneLayout", "responseStreamingMode"]);
  expect(mixed.ghqCloneLayout).toBe(true);
  expect(mixed.responseStreamingMode).toBe(false);
  const merged = { ...eff, ghqCloneLayout: false };
  expect(P.sparseDiff(merged, P.DEFAULT_THREAD_DEFAULTS).ghqCloneLayout).toBeUndefined();
});

test("settings scope: all-environments mixed row, single-env write, local write", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: JSON.stringify({
        list: [
          { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
        ],
      }),
      "t1code-nsh.environment-settings.v1": JSON.stringify({
        "build-box": { threadDefaults: { ghqCloneLayout: true } },
      }),
    },
  });
  const envMap = () => JSON.parse(app.storage()["t1code-nsh.environment-settings.v1"] ?? "{}");
  await app.press("Settings");
  await app.press("Threads");
  await app.waitUntil(() => app.texts().includes("Applying settings for"));
  await app.waitUntil(() => app.texts().includes("Clone into host folders"));
  // Default scope is all environments: local (false) vs build-box (true) = Mixed.
  await app.waitUntil(() => app.texts().includes("Mixed"));
  // Narrow scope to Build box, toggle the switch off there only.
  await app.press("text:All environments");
  await app.press("text:Build box");
  await app.waitUntil(() => !app.texts().includes("Mixed"));
  await app.press("Clone into host folders");
  await app.waitUntil(() => envMap()["build-box"]?.threadDefaults?.ghqCloneLayout !== true);
  expect(THREAD_DEFAULTS_KEY).toBeTruthy();
  expect((app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"ghqCloneLayout":true')).toBe(false);
  // Back to This machine: toggling writes the global (local) record.
  await app.press("text:Build box");
  await app.press("text:This machine");
  await app.waitUntil(() => app.texts().includes("Clone into host folders"));
  await app.press("Clone into host folders");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"ghqCloneLayout":true'),
  );
});

test("peer links: health derivation, parse, load preference buckets", async () => {
  const P = await import("./src/persistence");
  const now = 1700000000000;
  const base = {
    environmentId: "build-box",
    label: "Build box",
    urls: ["user@build.local"],
    access: "full-access" as const,
    linkedAt: now - 1000,
    expiresAt: now + 40 * 24 * 3600 * 1000,
    lastReachedAt: now - 1000,
    lastError: null,
  };
  expect(P.peerLinkHealth(base, now, true)).toEqual({ kind: "reachable", expiresInDays: null });
  expect(P.peerLinkHealth({ ...base, expiresAt: now - 1 }, now, true)).toEqual({ kind: "expired" });
  expect(P.peerLinkHealth(base, now, false)).toEqual({ kind: "unreachable", detail: null });
  expect(P.peerLinkHealth({ ...base, lastError: "boom" }, now, true)).toEqual({ kind: "failing", detail: "boom" });
  expect(P.peerLinkHealth({ ...base, expiresAt: now + 2 * 86400000 }, now, true)).toEqual({
    kind: "reachable",
    expiresInDays: 2,
  });
  const parsed = P.parsePeerLinks(
    JSON.stringify({
      local: [
        base,
        { ...base },
        { environmentId: "", label: "x", urls: [], access: "auto", linkedAt: 1, expiresAt: 2, lastReachedAt: null, lastError: null },
        { environmentId: "m1", label: "Manual", urls: ["h"], access: "bogus" as never, linkedAt: 1, expiresAt: 2, lastReachedAt: null, lastError: null },
      ],
    }),
  );
  expect(parsed.local.map((l) => l.environmentId)).toEqual(["build-box", "m1"]);
  expect(parsed.local[1].access).toBe("approval-required");
  expect(P.loadPreferenceForWeight(undefined)).toBe(50);
  expect(P.loadPreferenceForWeight(50)).toBe(50);
  expect(P.loadPreferenceForWeight(0)).toBe(0);
  expect(P.loadPreferenceForWeight(25)).toBe(25);
  expect(P.loadPreferenceForWeight(80)).toBe(100);
});

test("linked environments: create + forget; load balancing and PR routing persist", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: JSON.stringify({
        list: [
          { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
          { id: "dev-vm", label: "Dev VM", kind: "ssh", target: "dev@vm.local", port: 2222, enabled: true, pinned: false, tunnelPort: 14197, remoteServePort: 14096, createdAt: 2 },
        ],
      }),
    },
  });
  const storedLinks = () =>
    (JSON.parse(app.storage()["t1code-nsh.peer-links.v1"] ?? "{}").local ?? []) as any[];
  await app.press("Settings");
  await app.press("Environments");
  await app.press("List");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Linked environments")));
  // First Link button is the This machine (local) section header action.
  await app.press("Link >> nth=0");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Link This machine to Build box")));
  await app.press("Link >> nth=3");
  await app.waitUntil(() => storedLinks().some((l) => l.environmentId === "build-box"));
  // Row rendered with target urls (status is the ssh probe failure in
  // the test host; the composer permission chip is strip-hidden here).
  await app.waitUntil(() => app.texts().includes("user@build.local"));
  // Forget flow with confirm dialog.
  await app.press("Forget");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Forget Build box?")));
  await app.press("Forget >> nth=1");
  await app.waitUntil(() => !storedLinks().some((l) => l.environmentId === "build-box"));
  // Load balancing folded section (client settings).
  await app.press("Load balancing");
  await app.waitUntil(() => app.texts().includes("Dev VM"));
  await app.press("Automatically balance load");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"loadBalancingEnabled":true'),
  );
  await app.press("Dev VM load preference");
  await app.press("Prefer");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"dev-vm":100'),
  );
  // Pull request sharing folded section.
  await app.press("Pull request sharing");
  await app.press("Build box pull request routing");
  await app.press("Read PRs");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"build-box":"read"'),
  );
});

test("remote execution: serve command, ssh args, terminal argv", async () => {
  const { buildRemoteServeCommand, sshRemoteCommandArgs, sshProbeArgs } =
    await import("./src/agent");
  const { buildSshTerminalArgv } = await import("./src/TerminalPane");
  const env = {
    id: "build-box",
    label: "Build box",
    kind: "ssh" as const,
    target: "user@build.local",
    port: 2222,
    identityFile: "~/.ssh/id",
    enabled: true,
    pinned: false,
    tunnelPort: 14196,
    remoteServePort: 14096,
    createdAt: 0,
  };
  const v2 = buildRemoteServeCommand(env, "/opt/homebrew/bin/opencode", "pw", true);
  expect(v2).toContain("exec '/opt/homebrew/bin/opencode' serve --hostname 127.0.0.1 --port 14096 --print-logs");
  expect(v2).toContain("export OPENCODE_SERVER_PASSWORD='pw';");
  expect(v2).not.toContain("XDG_DATA_HOME");
  const v1 = buildRemoteServeCommand(env, "opencode", "p'w", false);
  expect(v1).toContain("XDG_DATA_HOME=");
  expect(v1).toContain("auth.json");
  expect(v1).toContain("'p'\\''w'");
  const args = sshRemoteCommandArgs(env, "exec claude", "~/proj");
  expect(args).toContain("user@build.local");
  expect(args[args.length - 1].startsWith("zsh -lc '")).toBe(true);
  expect(args.join(" ")).toContain("cd --");
  expect(sshProbeArgs(env)).toEqual([
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=5",
    "-o",
    "StrictHostKeyChecking=no",
    "-p",
    "2222",
    "-i",
    "~/.ssh/id",
    "user@build.local",
    "true",
  ]);
  const term = buildSshTerminalArgv(env, "~/proj");
  expect(term[0]).toBe("/usr/bin/ssh");
  expect(term).toContain("-tt");
  expect(term[term.length - 2]).toBe("user@build.local");
  expect(term[term.length - 1]).toContain("exec \"${SHELL:-zsh}\" -i");
  expect(term[term.length - 1]).toContain("cd --");
});

test("remote workspace: quoting, command builders, parsers, user projects", async () => {
  const ws = await import("./src/workspace");
  expect(ws.shellQuote("plain")).toBe("'plain'");
  expect(ws.shellQuote("a'b")).toBe("'a'\\''b'");
  const snippet = ws.remotePathResolveSnippet("~/x y");
  expect(snippet).toContain("p='~/x y';");
  expect(snippet).toContain("${p#\\~/}");
  const tree = ws.buildRemoteTreeCommand("~/proj", 2, 200);
  expect(tree.startsWith("export PATH=")).toBe(true);
  expect(tree).toContain("python3 -c 'import os,sys");
  expect(tree.endsWith("'~/proj' 2 200")).toBe(true);
  const diff = ws.buildRemoteDiffCommand("~/repo");
  expect(diff).toContain("git -C \"$p\" diff HEAD");
  expect(diff).toContain("case \"$p\"");
  expect(ws.buildRemoteCatCommand("~/repo/t3.json")).toContain("cat -- \"$p\"");
  expect(ws.parseRemoteDirListing("d\tsub\nf\ta.ts\n\nbadline\n")).toEqual([
    { name: "sub", isDir: true },
    { name: "a.ts", isDir: false },
  ]);
  const text = ws.parseRemotePreview("NSH1 0 0\nhello\n", "a.ts", "/x/a.ts");
  expect(text.kind).toBe("text");
  expect(text.content).toBe("hello\n");
  expect(ws.parseRemotePreview("NSH1 0 1\n", "b.dat", "/x/b.dat").kind).toBe("binary");
  const trunc = ws.parseRemotePreview("NSH1 1 0\nabc", "c.ts", "/x/c.ts");
  expect(trunc.truncated).toBe(true);
  expect(trunc.content).toBe("abc");
  expect(ws.parseRemotePreview("garbage", "d.ts", "/x/d.ts").kind).toBe("error");
  const longDiff = "x".repeat(19990) + "\n@@ -1 +1 @@\n" + "y".repeat(200);
  const capped = ws.capDiffText(longDiff);
  expect(capped.length).toBe(19990);
  expect(capped.endsWith("xxx")).toBe(true);
  expect(ws.capDiffText("short")).toBe("short");
  expect(ws.buildRemotePreviewCommand("/x/a.ts", 1024).endsWith("'/x/a.ts' 1024")).toBe(true);
  const { parseUserProjects } = await import("./src/persistence");
  expect(parseUserProjects(null)).toEqual([]);
  const recs = parseUserProjects(
    JSON.stringify({
      list: [
        { id: "p1", name: "One", path: "~/one" },
        { id: "p1", name: "Dup", path: "~/dup" },
        { id: "p2", name: "Two", path: "~/two", envId: "local" },
        { id: "p3", name: "", path: "~/three" },
        { id: "p4", name: "Four", path: "~/four", envId: "build-box" },
      ],
    }),
  );
  expect(recs.map((r) => r.id)).toEqual(["p1", "p2", "p4"]);
  expect(recs[1].envId).toBeUndefined();
  expect(recs[2].envId).toBe("build-box");
});

test("remote project: files load attempts ssh transport; add-project dialog persists envId", async () => {
  const envSeed = JSON.stringify({
    list: [
      { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
    ],
  });
  const remoteThread = {
    id: "t-remote",
    title: "Remote work",
    projectId: "p-remote",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [{ id: "m1", role: "user", text: "hi" }],
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: envSeed,
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-remote", name: "RemoteProj", path: "~/remote-proj", envId: "build-box" }],
      }),
      [STORAGE_KEY]: JSON.stringify({ threads: [remoteThread], selectedId: "t-remote", sessions: {} }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Open in Zed"), { timeout: 15000 });
  await app.press("Changes");
  await app.press("label:New panel tab");
  await app.press("text:Files");
  // ssh spawn is unavailable in the test host: the demo fallback carries
  // the platform error, proving the remote transport was attempted
  // (a local read of ~/remote-proj would fail with a path error instead).
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM")),
    { timeout: 15000 },
  );
  // Add-project dialog: choose the SSH environment, path fills the name.
  await app.press("Settings");
  await app.press("Projects >> nth=1");
  await app.waitUntil(() => app.texts().includes("Applying settings for"));
  await app.press("Add project");
  await app.waitUntil(() => app.texts().includes("Environment"));
  await app.press("label:Environment");
  await app.press("Build box");
  await app.type("label:Path", "~/lab-proj");
  await app.press("Add project >> nth=1");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.user-projects.v1"] ?? "").includes('"envId":"build-box"'),
  );
  const saved = JSON.parse(app.storage()["t1code-nsh.user-projects.v1"]).list;
  const lab = saved.find((p: any) => p.path === "~/lab-proj");
  expect(lab?.name).toBe("lab-proj");
});

test("remote thread send: serve-backed model fails visibly naming the environment", async () => {
  const envSeed = JSON.stringify({
    list: [
      { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
    ],
  });
  const remoteThread = {
    id: "t-remote",
    title: "Remote work",
    projectId: "p-remote",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [{ id: "m1", role: "user", text: "hi" }],
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: envSeed,
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-remote", name: "RemoteProj", path: "~/remote-proj", envId: "build-box" }],
      }),
      [STORAGE_KEY]: JSON.stringify({ threads: [remoteThread], selectedId: "t-remote", sessions: {} }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: { "t-remote": { providerID: "opencode", modelID: "gpt-5", label: "GPT-5" } },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Open in Zed"), { timeout: 15000 });
  await app.type("Ask anything. @ files, $ skills, / commands", "hello remote");
  await app.press("Send message");
  // Test hosts cannot spawn ssh: discovery fails and the unavailable
  // reason names the environment instead of silently using the local serve.
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("opencode serve unavailable on Build box")),
    { timeout: 30000 },
  );
});

test("gap sweep pure helpers: timestamp, usage, preview", async () => {
  const { parseGeneralSettings, DEFAULT_GENERAL_SETTINGS } = await import("./src/persistence");
  const { parseStepFinishTokens, parseClaudeUsage, setKeepAwake, stopSpeaking } = await import("./src/agent");
  const { classifyPreviewPath, looksBinary } = await import("./src/workspace");
  expect(DEFAULT_GENERAL_SETTINGS.timestampFormat).toBe("locale");
  expect(parseGeneralSettings(null).timestampFormat).toBe("locale");
  expect(parseGeneralSettings(JSON.stringify({ timestampFormat: "24-hour" })).timestampFormat).toBe("24-hour");
  expect(parseGeneralSettings(JSON.stringify({ timestampFormat: "bogus" })).timestampFormat).toBe("locale");
  expect(
    parseStepFinishTokens({ type: "step-finish", tokens: { input: 1200, output: 300, cache: { read: 4000, write: 0 } } }),
  ).toEqual({ input: 1200, output: 300, cacheRead: 4000, cacheWrite: 0 });
  expect(parseStepFinishTokens({ type: "text", tokens: { input: 5 } })).toBe(null);
  expect(parseStepFinishTokens({ type: "step-finish", tokens: {} })).toBe(null);
  expect(
    parseClaudeUsage({ usage: { input_tokens: 900, output_tokens: 123, cache_read_input_tokens: 4000, cache_creation_input_tokens: 12 } }),
  ).toEqual({ input: 900, output: 123, cacheRead: 4000, cacheWrite: 12 });
  expect(parseClaudeUsage({})).toBe(null);
  expect(classifyPreviewPath("src/App.tsx")).toBe("text");
  expect(classifyPreviewPath("shot.PNG")).toBe("image");
  expect(looksBinary("ab\u0000cd")).toBe(true);
  expect(looksBinary("plain text")).toBe(false);
  setKeepAwake(true);
  setKeepAwake(false);
  stopSpeaking();
});

test("files tab preview opens on file click", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in Zed")));
  await app.press("Changes");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("git diff HEAD") || t.includes("Demo patch")),
  );
  await app.press("label:New panel tab");
  await app.press("text:Files");
  await app.waitUntil(() => app.texts().includes("App.tsx"), { timeout: 15000 });
  // Folders start collapsed by default (t1-code alignment): nested files aren't shown until expanded.
  expect(app.texts().includes("Sidebar.tsx")).toBe(false);
  await app.press("text:src");
  await app.waitUntil(() => app.texts().includes("Sidebar.tsx"), { timeout: 15000 });
  await app.press("nsh.json");
  await app.waitUntil(
    () => app.texts().includes("Back to files") || app.texts().some((x) => x.includes('"name": "t1code-nsh"')),
    { timeout: 15000 },
  );
  await app.press("label:Back to files");
  await app.waitUntil(() => app.texts().includes("App.tsx"), { timeout: 15000 });
});

test("read aloud button exists on assistant messages", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  // press throws when no match exists; reaching here proves the button rendered.
  await app.press("Read aloud");
  expect(app.texts().some((t) => t.includes("opencode (demo)"))).toBe(true);
});

test("settings deep search navigates and timestamp format persists", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.paste("label:Search settings", { text: "timestamp" });
  await app.waitUntil(() => app.texts().includes("Time format"));
  await app.press("Time format");
  await app.waitUntil(() => app.texts().includes("In-app notifications"));
  await app.press("label:Time format >> nth=1");
  await app.press("24-hour");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"timestampFormat":"24-hour"'),
  );
});

test("general settings page: section/row order, navigation menu, resets, grouping memory", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ sidebarProjectGroupingMode: "repository_path" }),
    },
  });
  await app.press("Settings");
  await app.press("General");
  await app.waitUntil(() => app.texts().includes("In-app notifications"));
  const idx = (s: string) => app.texts().findIndex((x) => x === s);
  // Sidebar rows in original order: navigation, grouping, order, working.
  expect(idx("Navigation entries")).toBeGreaterThan(-1);
  expect(idx("Navigation entries")).toBeLessThan(idx("Project grouping"));
  expect(idx("Project grouping")).toBeLessThan(idx("Project order"));
  expect(idx("Project order")).toBeLessThan(idx("Working section"));
  // Confirmations in original order: unpin, archive, delete, terminal close.
  expect(idx("Unpin confirmation")).toBeLessThan(idx("Archive confirmation"));
  expect(idx("Archive confirmation")).toBeLessThan(idx("Delete confirmation"));
  expect(idx("Delete confirmation")).toBeLessThan(idx("Terminal close confirmation"));
  // Display rows and the navigation count button.
  expect(idx("Language")).toBeGreaterThan(-1);
  expect(idx("Language")).toBeLessThan(idx("Time format"));
  expect(app.texts()).toContain("3 of 3 on");
  // Navigation menu toggles entries and keeps the count current.
  await app.press("3 of 3 on");
  await app.waitUntil(() => app.texts().includes("Usage"));
  await app.press("Usage >> nth=1");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"usage":false'),
  );
  await app.waitUntil(() => app.texts().includes("2 of 3 on"));
  await app.keyboard.press("Escape");
  // Per-row reset restores the default (working shelf).
  await app.press("Working section");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"sidebarWorkingShelfEnabled":false'),
  );
  await app.press("Reset working section to default");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"sidebarWorkingShelfEnabled":true'),
  );
  // Grouping toggle remembers repository_path across off/on (original
  // last-enabled-mode storage), instead of resetting to repository.
  await app.press("Project grouping");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"sidebarProjectGroupingMode":"separate"'),
  );
  await app.press("Project grouping");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes(
      '"sidebarProjectGroupingMode":"repository_path"',
    ),
  );
  // Time format lives on General > Display now.
  await app.press("label:Time format");
  await app.press("24-hour");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"timestampFormat":"24-hour"'),
  );
  await app.press("Reset time format to default");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"timestampFormat":"locale"'),
  );
});

test("terminal close asks for confirmation by default, cancel keeps the pane", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.waitUntil(() => app.texts().includes("Open panel"));
  await app.press("Terminal");
  await app.waitUntil(() => app.texts().some((x) => x.includes("PTY")));
  // Pane toolbar close asks first; Cancel keeps the shell.
  await app.press("Close terminal");
  await app.waitUntil(() => app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  await app.press("Cancel");
  await app.waitUntil(() => !app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  // Closing the Terminal tab asks too; confirming closes it (picker returns).
  await app.press("label:Close tab");
  await app.waitUntil(() => app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  await app.press("Close terminal >> nth=1");
  await app.waitUntil(() => app.texts().includes("Open panel"));
});

test("appearance page: interface selects, advanced fold, typography modes and previews", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Color scheme")), {
    timeout: 15000,
  });
  const idx = (s: string) => app.texts().findIndex((x) => x === s);
  // Interface rows in original order (diff colors moved to Diffs page).
  expect(idx("Contrast")).toBeGreaterThan(-1);
  expect(idx("Contrast")).toBeLessThan(idx("Glass opacity"));
  expect(idx("Glass opacity")).toBeLessThan(idx("Chat width"));
  expect(idx("Chat width")).toBeLessThan(idx("HTML preview width"));
  expect(idx("HTML preview width")).toBeLessThan(idx("Thread details"));
  expect(idx("Thread details")).toBeLessThan(idx("Sidebar thread rows"));
  expect(idx("Sidebar thread rows")).toBeLessThan(idx("Effort display"));
  expect(idx("Effort display")).toBeLessThan(idx("Render math"));
  expect(idx("Diff colors")).toBe(-1);
  // Chat width is a Select with a (default) popup item; reset restores.
  await app.press("label:Chat width");
  await app.press("Wide");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.appearance.v1"] ?? "").includes('"chatWidth":"wide"'),
  );
  await app.press("Reset chat width to default");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.appearance.v1"] ?? "").includes('"chatWidth":"comfortable"'),
  );
  // Advanced fold holds panel animations (Interface fold is the first Advanced).
  expect(app.texts().includes("Panel animations")).toBe(false);
  await app.press("Advanced >> nth=0");
  await app.waitUntil(() => app.texts().includes("Panel animations"));
  await app.press("Advanced >> nth=0");
  // Typography simple mode: interface + monospace rows with previews.
  expect(app.texts().includes("Monospace font")).toBe(true);
  expect(app.texts().includes("Prompt font")).toBe(false);
  expect(app.texts().some((x) => x.includes("frontend-design"))).toBe(true);
  expect(app.texts().some((x) => x.includes("85 passed"))).toBe(true);
  // Separate fonts (in the Typography advanced fold) reveals prompt/code/terminal rows.
  await app.press("Advanced >> nth=1");
  await app.press("Separate fonts");
  await app.waitUntil(() => app.texts().includes("Prompt font"));
  expect(app.texts().includes("Terminal font")).toBe(true);
  // Font size is a Select of px values.
  await app.press("label:Code font size");
  await app.press("18 px");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.appearance.v1"] ?? "").includes('"codeSize":18'),
  );
});

test("thread details items toggle hides card sections and resets", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Thread details")), {
    timeout: 15000,
  });
  expect(app.texts()).toContain("11 of 15 on");
  await app.press("11 of 15 on");
  await app.waitUntil(() => app.texts().includes("Environment and worktree"));
  await app.press("Open in editor");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"openIn":false'),
  );
  await app.waitUntil(() => app.texts().includes("10 of 15 on"));
  await app.press("Reset to default");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"threadDetailsItems":{}'),
  );
  await app.press("Close settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Open in Zed")), {
    timeout: 15000,
  });
});

test("sidebar row layout editor moves branch into the bottom line", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Sidebar thread rows")), {
    timeout: 15000,
  });
  await app.press("Customize");
  await app.waitUntil(() => app.texts().includes("Layout · drag items to move them"));
  // Branch starts Hidden; its chip's up-arrow (3rd Move button) moves it to Bottom.
  await app.press("Move Branch and worktree >> nth=2");
  await app.waitUntil(() => {
    try {
      const raw = JSON.parse(app.storage()[GENERAL_STORAGE_KEY] ?? "{}");
      return (raw.sidebarRowLayout?.bottom ?? []).includes("branch:wide");
    } catch {
      return false;
    }
  });
  await app.press("Done");
  await app.waitUntil(() => !app.texts().includes("Layout · drag items to move them"));
});

test("chat settings page: sections, advanced fold, tool visibility filter", async () => {
  const { messageVisibleByToolVisibility } = await import("./src/ThreadView");
  const tool = (toolStatus?: string) => ({
    id: "t1",
    role: "tool" as const,
    text: "ls",
    toolName: "bash",
    toolStatus,
    messages: [],
  });
  const asMsg = (m: unknown) => m as never;
  // showAll keeps everything; hideSuccessful drops completed tools only.
  expect(messageVisibleByToolVisibility(asMsg(tool("completed")), "showAll")).toBe(true);
  expect(messageVisibleByToolVisibility(asMsg(tool("completed")), "hideSuccessful")).toBe(false);
  expect(messageVisibleByToolVisibility(asMsg(tool("error")), "hideSuccessful")).toBe(true);
  expect(messageVisibleByToolVisibility(asMsg(tool("running")), "hideSuccessful")).toBe(true);
  expect(messageVisibleByToolVisibility(asMsg(tool("error")), "hideAll")).toBe(false);
  // Zen hides tools and reasoning, keeps answers and approvals.
  expect(messageVisibleByToolVisibility(asMsg(tool("error")), "zen")).toBe(false);
  expect(
    messageVisibleByToolVisibility(asMsg({ id: "r", role: "reasoning", text: "hmm", messages: [] }), "zen"),
  ).toBe(false);
  expect(
    messageVisibleByToolVisibility(asMsg({ id: "a", role: "assistant", text: "hi", messages: [] }), "zen"),
  ).toBe(true);
  expect(
    messageVisibleByToolVisibility(asMsg({ id: "p", role: "approval", text: "ok?", messages: [] }), "hideAll"),
  ).toBe(true);

  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Chat");
  await app.waitUntil(() => app.texts().includes("Rich text composer"));
  const idx = (s: string) => app.texts().findIndex((x) => x === s);
  expect(idx("Composer")).toBeGreaterThan(-1);
  expect(idx("Composer")).toBeLessThan(idx("Follow-ups"));
  expect(idx("Follow-ups")).toBeLessThan(idx("Subagents and side chats"));
  expect(idx("Subagents and side chats")).toBeLessThan(idx("Activity"));
  expect(idx("Activity")).toBeLessThan(idx("Screen reader"));
  // Skills row is folded under Advanced in the Composer card.
  expect(app.texts().includes("Show skills in slash menu")).toBe(false);
  await app.press("Advanced");
  await app.waitUntil(() => app.texts().includes("Show skills in slash menu"));
  // Tool visibility select persists.
  await app.press("label:Tool calls in chat");
  await app.press("Hide successful");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"toolCallVisibility":"hideSuccessful"'),
  );
});

test("side thread open target: panel shows it in side chat, main selects it", async () => {
  const storedSelected = (storage: Record<string, string>) => {
    try {
      return (JSON.parse(storage[STORAGE_KEY] ?? "{}") as { selectedId?: string }).selectedId;
    } catch {
      return undefined;
    }
  };
  // Related threads are same-project: start from a t1-code thread so the
  // approval thread appears under Related threads in the Linked tab.
  // Default (panel): the click opens the side-chat tab on it, main stays put.
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Fix sidebar thread grouping");
  await app.press("Toggle right panel");
  await app.press("Linked items");
  await app.waitUntil(() => app.texts().includes("Related threads"));
  await app.press("Review approval flow");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Show me the permission modes again.")), {
    timeout: 15000,
  });
  expect(storedSelected(app.storage())).not.toBe("t-approval");
  // Main target: the same click selects the thread in the main view instead.
  const app2 = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ sideThreadOpenTarget: "main" }),
    },
  });
  await app2.press("Fix sidebar thread grouping");
  await app2.press("Toggle right panel");
  await app2.press("Linked items");
  await app2.waitUntil(() => app2.texts().includes("Related threads"));
  await app2.press("Review approval flow");
  await app2.waitUntil(() => storedSelected(app2.storage()) === "t-approval", {
    timeout: 15000,
  });
});

test("thread delete gated by confirm setting", async () => {
  // Default (confirm on): Delete opens a confirmation dialog; Cancel keeps it.
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Delete"));
  await app.press("Delete");
  await app.waitUntil(() => app.texts().some((x) => x.includes("permanently clears")));
  await app.press("text:Cancel");
  expect(app.texts().includes("Fix sidebar thread grouping")).toBe(true);
  // Reopen and confirm this time.
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Delete"));
  await app.press("Delete");
  await app.waitUntil(() => app.texts().some((x) => x.includes("permanently clears")));
  await app.press("text:Delete");
  await app.waitUntil(() => !app.texts().includes("Fix sidebar thread grouping"));
  // Confirm off (seeded): Delete removes immediately, no dialog.
  const app2 = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: { [GENERAL_STORAGE_KEY]: JSON.stringify({ confirmThreadDelete: false }) },
  });
  await app2.rightClick("Fix sidebar thread grouping");
  await app2.waitUntil(() => app2.texts().includes("Delete"));
  await app2.press("Delete");
  await app2.waitUntil(() => !app2.texts().includes("Fix sidebar thread grouping"));
});


test("model picker only shows added providers", async () => {
  const { catalogProviderVisible } = await import("./src/agent");
  const inst = (driver: string, extra: any = {}) => ({ driver, ...extra });
  // No instance list passed: legacy unfiltered behavior.
  expect(catalogProviderVisible("codex", undefined)).toBe(true);
  // Empty list: nothing added -> nothing real shows (replay fallback only).
  expect(catalogProviderVisible("codex", [])).toBe(false);
  expect(catalogProviderVisible("anthropic", [])).toBe(false);
  expect(catalogProviderVisible("replay", [])).toBe(true);
  // OpenCode instance gates all OpenCode sub-providers.
  const oc = [inst("opencode", { enabled: true })];
  expect(catalogProviderVisible("anthropic", oc)).toBe(true);
  expect(catalogProviderVisible("opencode", oc)).toBe(true);
  expect(catalogProviderVisible("claudeAgent", oc)).toBe(false);
  expect(catalogProviderVisible("codex", oc)).toBe(false);
  // Disabled instances are hidden (original isProviderInstancePickerVisible).
  expect(catalogProviderVisible("codex", [inst("codex", { enabled: false })])).toBe(false);
  expect(catalogProviderVisible("codex", [inst("codex", { enabled: true })])).toBe(true);
  // Claude driver alias + ACP agent matching.
  expect(catalogProviderVisible("claudeAgent", [inst("claude")])).toBe(true);
  expect(catalogProviderVisible("acp:omp", [inst("acpRegistry", { agentId: "omp" })])).toBe(true);
  expect(catalogProviderVisible("acp:other", [inst("acpRegistry", { agentId: "omp" })])).toBe(false);
  expect(catalogProviderVisible("custom", [inst("custom")])).toBe(true);
});


test("provider status summary mirrors original semantics", async () => {
  const { summarizeProviderStatus, getProviderVersionLabel } = await import("./src/agent");
  const inst = (driver: string, enabled = true) => ({ driver, enabled });
  const probe = (extra: any = {}) => ({ path: "/usr/local/bin/x", version: null, authenticated: null, authDetail: null, ...extra });
  expect(summarizeProviderStatus(inst("codex", false), probe()).headline).toBe("Disabled");
  expect(summarizeProviderStatus(inst("codex", false), probe()).key).toBe("disabled");
  expect(summarizeProviderStatus(inst("codex"), probe({ path: null })).headline).toBe("Not found");
  expect(summarizeProviderStatus(inst("codex"), probe({ path: null })).key).toBe("error");
  expect(summarizeProviderStatus(inst("claudeAgent"), probe({ authenticated: false, authDetail: "customEndpoint" })).headline).toBe("Not authenticated · Custom API endpoint");
  expect(summarizeProviderStatus(inst("claudeAgent"), probe({ authenticated: true, authDetail: "customEndpoint" })).headline).toBe("Authenticated · Custom API endpoint");
  expect(summarizeProviderStatus(inst("antigravity"), probe()).headline).toBe("Installed · Sign-in not checked");
  expect(summarizeProviderStatus(inst("pi"), probe()).headline).toBe("Available");
  expect(summarizeProviderStatus(inst("pi"), undefined).headline).toBe("Checking provider status");
  expect(getProviderVersionLabel("1.2.3")).toBe("v1.2.3");
  expect(getProviderVersionLabel("agy_acp_server_20251209_42")).toBe("2025-12-09");
  expect(getProviderVersionLabel(null)).toBe(null);
});


test("provider binary candidates cover install dirs", async () => {
  const { providerBinaryCandidates } = await import("./src/agent");
  const withHome = providerBinaryCandidates("opencode", "/Users/x");
  expect(withHome).toContain("/Users/x/.opencode/bin/opencode");
  expect(withHome).toContain("/Users/x/.local/bin/opencode");
  expect(withHome).toContain("/Users/x/.bun/bin/opencode");
  expect(withHome).toContain("/opt/homebrew/bin/opencode");
  expect(providerBinaryCandidates("claude", null)).toEqual([
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
    "/usr/bin/claude",
  ]);
});


test("provider instances parse custom/hidden models and probe cache", async () => {
  const { parseProviderInstances, parseProviderProbes } = await import("./src/persistence");
  const parsed = parseProviderInstances(
    JSON.stringify([
      {
        id: "claude-1",
        driver: "claude",
        displayName: "C",
        customModels: [
          { slug: "my-model", name: "Mine" },
          { slug: "  " },
          { x: 1 },
          {
            slug: "opt-model",
            descriptors: [
              {
                id: "variant",
                label: "Reasoning",
                type: "select",
                options: [
                  { id: "high", label: "High" },
                  { id: "low" },
                  { id: "high", label: "Dupe" },
                ],
                currentValue: "high",
              },
              { id: "bad", label: "", type: "nope", options: "x" },
              { label: "no-id" },
            ],
          },
        ],
        hiddenModels: ["sonnet", 42, "opus"],
      },
    ]),
  );
  expect(parsed.length).toBe(1);
  expect(parsed[0].customModels).toEqual([
    { slug: "my-model", name: "Mine" },
    {
      slug: "opt-model",
      descriptors: [
        {
          id: "variant",
          label: "Reasoning",
          type: "select",
          options: [
            { id: "high", label: "High" },
            { id: "low", label: "low" },
          ],
          currentValue: "high",
        },
        { id: "bad", label: "bad", type: "select" },
      ],
    },
  ]);
  expect(parsed[0].hiddenModels).toEqual(["sonnet", "opus"]);
  const probes = parseProviderProbes(
    JSON.stringify({
      a: {
        path: "/bin/x",
        version: "1.2.3",
        authenticated: true,
        authDetail: null,
        latestVersion: "9.9.9",
        at: 123,
      },
      b: { bad: true },
    }),
  );
  expect(probes.a.path).toBe("/bin/x");
  expect(probes.a.latestVersion).toBe("9.9.9");
  expect(probes.b.latestVersion).toBe(null);
  expect(probes.a.at).toBe(123);
  expect(probes.b.at).toBe(0);
  expect(parseProviderProbes(null)).toEqual({});
});

test("providers page: custom model add persists", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("Models"));
  await app.press("Add custom model");
  await app.paste("label:Custom model slug", { text: "my-custom-model" });
  await app.press("label:Add");
  await app.waitUntil(() =>
    (app.storage()[PROVIDER_INSTANCES_KEY] ?? "").includes("my-custom-model"),
  );
});


test("usage sources parse and add persists", async () => {
  const { parseUsageSources } = await import("./src/persistence");
  const parsed = parseUsageSources(
    JSON.stringify([
      { id: "r1", kind: "relay", name: "Relay A", url: "https://relay.example.com" },
      { id: "h1", kind: "http", name: "HTTP B", url: "https://h.example.com" },
      { nope: true },
    ]),
  );
  expect(parsed.length).toBe(2);
  expect(parsed[1].kind).toBe("http");
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("Usage data providers"));
  await app.press("Add relay station");
  await app.paste("label:Usage source name", { text: "Relay A" });
  await app.paste("label:URL", { text: "https://relay.example.com" });
  await app.press("Save");
  await app.waitUntil(() =>
    (app.storage()[USAGE_SOURCES_KEY] ?? "").includes("https://relay.example.com"),
  );
});

test("browser preview: device toolbar, zoom clamping, and floating mini-player", async () => {
  const { clampZoomFactor, PREVIEW_VIEWPORT_PRESETS, BROWSER_TABS_KEY } = await import(
    "./src/BrowserPanel"
  );
  expect(clampZoomFactor(0.1)).toBe(0.25);
  expect(clampZoomFactor(5)).toBe(3);
  expect(clampZoomFactor(1.1)).toBe(1.1);
  expect(PREVIEW_VIEWPORT_PRESETS.some((p) => p.id === "iphone-12-pro" && p.width === 390)).toBe(
    true,
  );
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [BROWSER_TABS_KEY]: JSON.stringify({
        tabs: [{ id: "t1", url: "http://127.0.0.1:5173/", title: "Local App" }],
        activeId: "t1",
      }),
    },
  });
  await app.press("Toggle right panel");
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("Local App"));
  await app.press("label:Show device toolbar");
  await app.waitUntil(() => app.texts().includes("Responsive"));
  await app.press("label:Floating browser preview");
  await app.waitUntil(() => app.texts().includes("Expanded"));
  await app.press("label:Open in panel");
  await app.waitUntil(() => app.texts().includes("Local App"));
});

test("right panel: all 8 surfaces open, tab strip switches and closes, PR/side-chat work", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.waitUntil(() => app.texts().includes("Open panel"));
  await app.press("PR");
  await app.waitUntil(() => app.texts().includes("#8 feat(nsh): native desktop shell"));
  await app.type("id:right-pr-input", "#108");
  await app.press("label:Add");
  await app.waitUntil(() => app.texts().includes("#108"));

  await app.press("label:New panel tab");
  await app.press("Linked items");
  await app.waitUntil(() => app.texts().includes("#108"));

  await app.press("label:New panel tab");
  await app.press("Devices");
  await app.waitUntil(() => app.texts().includes("Open Devices settings"));

  await app.press("label:New panel tab");
  await app.press("Side chat");
  await app.type("id:side-chat-input", "side note alpha");
  await app.press("label:Send to main composer");
  await app.waitUntil(() => (app.value("id:composer-input") ?? "").includes("side note alpha"));

  // Close the 4 opened tabs to return to the Open panel launcher.
  for (let i = 0; i < 4; i++) {
    await app.press("label:Close tab >> nth=0");
  }
  await app.waitUntil(() => app.texts().includes("Open panel"));

  // Regression: opening Browser from empty state creates only 1 tab; opening a second tab
  // and closing Browser once removes Browser immediately without needing a second click.
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("No preview yet"));
  expect(app.texts().includes("Terminal")).toBe(false);
  await app.press("label:New panel tab");
  await app.press("Terminal");
  await app.waitUntil(() => app.texts().some((x) => x.includes("PTY")));
  // Now openTabs is [Browser, Terminal]; closing tab 0 (Browser) once must remove Browser completely.
  await app.press("label:Close tab >> nth=0");
  await app.waitUntil(() => !app.texts().includes("Browser") && app.texts().some((x) => x.includes("PTY")));
  await app.press("label:Close tab >> nth=0");
  // Closing the Terminal tab asks first (confirmTerminalClose, default on).
  await app.waitUntil(() => app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  await app.press("Close terminal >> nth=1");
  await app.waitUntil(() => app.texts().includes("Open panel"));
});

test("project actions persistence and t3.json script parsing", () => {
  const parsed = parseProjectSettings(
    JSON.stringify({
      proj1: {
        actions: [
          {
            id: "a1",
            name: "Dev server",
            command: "bun run dev",
            icon: "build",
            runOnWorktreeCreate: true,
            waitForSetup: true,
            runOnSettle: true,
            stopOnSettle: false,
            keybinding: "mod+shift+r",
            previewUrl: "http://localhost:3000",
            autoOpenPreview: true,
          },
          {
            id: "a2",
            name: "Lint",
            command: "bun run lint",
            icon: "invalid-icon",
            runOnWorktreeCreate: false,
            waitForSetup: true,
            previewUrl: "   ",
            autoOpenPreview: true,
          },
        ],
      },
    }),
  );
  expect(parsed.proj1.actions).toEqual([
    {
      id: "a1",
      name: "Dev server",
      command: "bun run dev",
      icon: "build",
      runOnWorktreeCreate: true,
      waitForSetup: true,
      runOnSettle: true,
      keybinding: "mod+shift+r",
      previewUrl: "http://localhost:3000",
      autoOpenPreview: true,
    },
    {
      id: "a2",
      name: "Lint",
      command: "bun run lint",
      icon: "play",
    },
  ]);

  const scripts = parseT3ProjectScripts(
    JSON.stringify({
      scripts: [
        {
          name: "Typecheck",
          command: "nsh check",
          icon: "lint",
          runOnSettle: true,
        },
        { name: "", command: "echo skip" },
        { name: "Missing cmd" },
      ],
    }),
  );
  expect(scripts).toEqual([
    {
      name: "Typecheck",
      command: "nsh check",
      icon: "lint",
      runOnSettle: true,
    },
  ]);
  expect(parseT3ProjectScripts("{bad json")).toEqual([]);
});

test("settings project actions form adds, displays badges, and persists", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Projects >> nth=1");
  await app.waitUntil(
    () =>
      app.texts().includes("Choose a project to manage its name, icon, checkouts and actions.") &&
      app.texts().includes("No actions configured."),
  );
  await app.press("id:settings-project-row-p-nsh");
  await app.waitUntil(
    () =>
      app.texts().includes("New threads") &&
      app.texts().includes("Project icon") &&
      app.texts().includes("No actions configured."),
  );
  await app.press("label:Add action");
  await app.waitUntil(() => app.texts().includes("Run on worktree create"));
  await app.type("label:Name", "Dev server");
  await app.type("label:Command", "bun run dev");
  await app.press("label:Build");
  await app.press("label:Run on worktree create");
  await app.type("label:Preview URL", "http://localhost:3000");
  await app.press("label:Save");
  await app.waitUntil(
    () =>
      app.texts().includes("Dev server") &&
      app.texts().includes("setup") &&
      app.texts().includes("preview"),
  );
  await app.waitUntil(() => {
    const raw = app.storage()[PROJECT_SETTINGS_KEY] ?? "";
    return (
      raw.includes('"name":"Dev server"') &&
      raw.includes('"icon":"build"') &&
      raw.includes('"runOnWorktreeCreate":true') &&
      raw.includes('"previewUrl":"http://localhost:3000"')
    );
  });
  await app.press("label:Back to all projects");
  await app.waitUntil(() =>
    app.texts().includes("Choose a project to manage its name, icon, checkouts and actions."),
  );
});

test("formatWorkingDuration matches original whole-unit labels", () => {
  expect(formatWorkingDuration(0)).toBe("0s");
  expect(formatWorkingDuration(4999)).toBe("4s");
  expect(formatWorkingDuration(59999)).toBe("59s");
  expect(formatWorkingDuration(60000)).toBe("1m");
  expect(formatWorkingDuration(119000)).toBe("1m");
  expect(formatWorkingDuration(3599000)).toBe("59m");
  expect(formatWorkingDuration(3600000)).toBe("1h 0m");
  expect(formatWorkingDuration(3900000)).toBe("1h 5m");
  expect(formatWorkingDuration(Number.NaN)).toBe("0s");
});

test("sidebar running thread shows Working with elapsed duration", async () => {
  // Replay showcase streams slowly, so the running window is observable
  // (the instant demo fallback would flip back to idle between polls).
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "replay",
            modelID: "showcase",
            label: "Showcase",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.waitUntil(() => app.texts().some((t) => t.includes("Showcase")), {
    timeout: 15000,
  });
  await app.type("Ask anything. @ files, $ skills, / commands", "working probe");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((x) => /^\d+[sm]$/.test(x) || /^\d+h \d+m$/.test(x)),
    { timeout: 30000 },
  );
  // Shelf header + row status both read Working while the turn runs.
  expect(app.texts().filter((x) => x === "Working").length).toBeGreaterThanOrEqual(2);
});

test("sidebar back/forward buttons navigate thread + settings history", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Fix sidebar thread grouping");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("Threads in a project should group by status")),
  );
  await app.press("Go back");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("Use nsh to rewrite t1-code, desktop only for now.")),
  );
  await app.press("Go forward");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("Threads in a project should group by status")),
  );
  // Settings locations join the same history. The settings modal covers
  // the sidebar header buttons, so navigate back after closing: going
  // back reopens settings at the recorded section (General).
  await app.press("Settings");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Restore defaults")));
  await app.press("General");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Time format")));
  await app.press("Close settings");
  await app.waitUntil(() => !app.texts().some((t) => t.includes("Restore defaults")));
  await app.press("Go back");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Time format")));
});

test("sidebar row menu Find in thread opens find bar", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  await app.rightClick("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().includes("Find in thread"));
  await app.press("Find in thread");
  await app.type("id:thread-find-input", "group by status");
  await app.waitUntil(() => app.texts().some((x) => x === "1/1"));
});

test("composer context strip only on new thread; chat header drops extra icons", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  // Seeded demo thread already has messages: no checkout row by default.
  await app.waitUntil(() => app.texts().some((x) => x.includes("Worked for")));
  expect(app.texts().includes("Current checkout")).toBe(false);
  expect(app.count("label:Find in thread")).toBe(0);
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Current checkout"));
});

test("formatDayAwareTimestamp matches original day-aware labels", () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime();
  const today = new Date(2026, 11, 11, 14, 13).getTime();
  const yesterday = new Date(2026, 11, 10, 14, 13).getTime();
  const older = new Date(2026, 11, 7, 14, 13).getTime();
  const lastYear = new Date(2025, 11, 31, 14, 13).getTime();
  expect(formatDayAwareTimestamp(today, "24-hour", now)).toBe("14:13");
  expect(formatDayAwareTimestamp(yesterday, "24-hour", now)).toBe("yesterday at 14:13");
  expect(formatDayAwareTimestamp(older, "24-hour", now)).toBe("12/7 14:13");
  expect(formatDayAwareTimestamp(lastYear, "24-hour", now)).toContain("2025");
  expect(formatDayAwareTimestamp(Number.NaN, "24-hour", now)).toBe("");
});

test("collapsed sidebar keeps an expand button in the chat header", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  await app.press("label:Toggle sidebar");
  await app.waitUntil(() => app.count("text:Search") === 0);
  await app.press("label:Toggle sidebar");
  await app.waitUntil(() => app.count("text:Search") === 1);
});

test("message action rows are hover-only", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
  });
  const copySel = "label:Copy message >> nth=1";
  await app.waitUntil(() => (app.viewStyle(copySel)?.effectiveOpacity ?? -1) === 0);
  await app.hover(copySel);
  await app.waitUntil(() => (app.viewStyle(copySel)?.effectiveOpacity ?? -1) === 1);
});

test("sidebar thread hover card appears after rest", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
  });
  await app.hover("text:Fix sidebar thread grouping");
  await app.wait(900);
  await app.waitUntil(
    () => app.texts().filter((x) => x === "Fix sidebar thread grouping").length >= 2,
    { timeout: 15000 },
  );
  expect(app.texts().includes("fix/sidebar-grouping")).toBe(true);
});

test("thread menu: auto-settle, filter by project, continue on another machine", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: JSON.stringify({
        list: [
          { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
        ],
      }),
      "t1code-nsh.peer-links.v1": JSON.stringify({
        local: [
          { environmentId: "build-box", label: "Build box", urls: ["user@build.local"], access: "full-access", linkedAt: 1, expiresAt: 9999999999999, lastReachedAt: 1, lastError: null },
        ],
      }),
    },
  });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((x: any) => x.id === id);
  };
  const { initialThreads } = await import("./src/data");
  const targetId = initialThreads.find(
    (x) => x.title === "Fix sidebar thread grouping",
  )!.id;
  const row = "Fix sidebar thread grouping";
  await app.rightClick(row);
  await app.waitUntil(() => app.texts().includes("Continue on another machine\u2026"));
  await app.press("Auto-settle behavior");
  await app.waitUntil(() => app.texts().includes("Follow settings"));
  await app.press("Never");
  await app.waitUntil(() => storedThread(targetId)?.autoSettleDisabled === true);
  await app.rightClick(row);
  await app.waitUntil(() => app.texts().includes("Filter by t1-code"));
  await app.press("Filter by t1-code");
  await app.waitUntil(() => app.count("text:Rewrite t1-code desktop in nsh") === 1);
  await app.rightClick(row);
  await app.waitUntil(() => app.texts().includes("Show all projects"));
  await app.press("Show all projects");
  await app.waitUntil(() => app.count("text:Rewrite t1-code desktop in nsh") === 2);
  await app.rightClick(row);
  await app.waitUntil(() => app.texts().includes("Continue on another machine\u2026"));
  await app.press("Continue on another machine\u2026");
  await app.waitUntil(() => app.texts().includes("Move thread"));
  await app.press("Build box");
  await app.press("label:Move thread");
  await app.waitUntil(() => storedThread(targetId)?.projectId !== "p-t1code");
  expect((app.storage()["t1code-nsh.user-projects.v1"] ?? "").includes('"envId":"build-box"')).toBe(true);
});

test("bot chat row menu is the short menu", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: {
      [BOTS_KEY]: JSON.stringify([
        { slug: "ada", title: "Ada", homeThreadId: "bot-home" },
      ]),
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          { id: "bot-home", projectId: "bot:ada", botSlug: "ada", title: "Ada \u00b7 Home", status: "idle", updatedAt: "now", branch: "", model: "opencode (demo)", messages: [] },
          { id: "bot-session", projectId: "bot:ada", botSlug: "ada", title: "Deep dive", status: "idle", updatedAt: "now", branch: "", model: "opencode (demo)", messages: [] },
        ],
        selectedId: "bot-home",
      }),
    },
  });
  await app.press("Bots >> nth=0");
  await app.waitUntil(() => app.texts().includes("Deep dive"));
  await app.rightClick("Deep dive");
  await app.waitUntil(() => app.texts().includes("Pin thread"));
  expect(app.texts().includes("Rename thread")).toBe(true);
  expect(app.texts().includes("Archive thread")).toBe(true);
  expect(app.texts().includes("Project settings")).toBe(false);
  expect(app.texts().includes("Copy")).toBe(false);
  await app.press("Escape").catch(() => {});
  await app.rightClick("Ada \u00b7 Home >> nth=0");
  await app.waitUntil(() => app.texts().includes("Pin thread"));
  expect(app.texts().includes("Rename thread")).toBe(false);
});

test("composer paste attaches image file as thumbnail", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const { homedir } = await import("os");
  const pngPath = homedir() + "/workspace/project/t1code-nsh/paste-nsh-test.png";
  const pngB64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const { writeFile } = await import("fs/promises");
  await writeFile(pngPath, Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0)));
  await app.paste("id:composer-input", { files: [pngPath] });
  await app.waitUntil(() => app.count("label:paste-nsh-test.png") >= 1, {
    timeout: 15000,
  });
  await app.press("label:Preview image");
  await app.waitUntil(() => app.texts().includes("paste-nsh-test.png"), {
    timeout: 15000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.texts().includes("paste-nsh-test.png"));
  await app.press("label:Remove attachment");
  await app.waitUntil(() => app.count("label:paste-nsh-test.png") === 0);
  await (await import("fs/promises")).unlink(pngPath);
});

test("sidebar row hover actions: snooze button reveals and presets", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  const storedThread = (id: string) => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    return threads.find((x: any) => x.id === id);
  };
  const { initialThreads } = await import("./src/data");
  const targetId = initialThreads.find(
    (x) => x.title === "Fix sidebar thread grouping",
  )!.id;
  await app.waitUntil(
    () => (app.viewStyle("label:Settle >> nth=1")?.effectiveOpacity ?? -1) === 0,
  );
  await app.hover("text:Fix sidebar thread grouping");
  await app.waitUntil(
    () => (app.viewStyle("label:Settle >> nth=1")?.effectiveOpacity ?? -1) === 1,
    { timeout: 15000 },
  );
  await app.press("label:Snooze thread >> nth=1");
  await app.waitUntil(() => app.texts().includes("In 1 hour"));
  await app.press("In 1 hour");
  await app.waitUntil(() => (storedThread(targetId)?.snoozedUntil ?? 0) > Date.now());
});

test("model picker shows sub-provider source badges", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          { id: "opencode", name: "OpenCode API", models: [{ id: "big-pickle", label: "Big Pickle" }] },
          { id: "opencode-go", name: "OpenCode Go", models: [{ id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" }] },
        ],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().includes("Big Pickle"), { timeout: 15000 });
  expect(app.texts().includes("OpenCode API")).toBe(true);
  expect(app.texts().includes("OpenCode Go")).toBe(true);
  // Favorite star is hover-only for non-favorites; ⌘N jump labels
  // sit at the row's right edge for the first nine visible models.
  expect(
    app.texts().some((x) => /1$/.test(x) && (x.includes("⌘") || x.includes("Ctrl"))),
  ).toBe(true);
  const starSel = "label:Favorite Big Pickle";
  await app.waitUntil(() => (app.viewStyle(starSel)?.effectiveOpacity ?? -1) === 0);
  await app.hover("text:Big Pickle");
  await app.waitUntil(() => (app.viewStyle(starSel)?.effectiveOpacity ?? -1) === 1);
  await app.keyboard.press("mod+2");
  // Selecting a model (row press or jump key) keeps the popup open.
  await app.waitUntil(() => app.texts().includes("Big Pickle"));
  await app.press("Close model picker");
  await app.waitUntil(() => app.texts().includes("DeepSeek V4 Pro"));
});

test("providers models: groups, counts, no-reasoning label, reorder", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "opencode",
            name: "OpenCode",
            models: [
              { id: "a-model", label: "Alpha" },
              { id: "b-model", label: "Beta", efforts: ["default", "high"] },
              { id: "c-model", label: "Gamma", efforts: ["default", "high"] },
              { id: "d-model", label: "Delta", efforts: ["default", "high"] },
            ],
          },
        ],
      }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {},
        modes: {},
        favorites: ["opencode/b-model"],
      }),
      [PROVIDER_INSTANCES_KEY]: JSON.stringify([
        {
          id: "opencode",
          driver: "opencode",
          displayName: "OpenCode",
          executable: "",
          enabled: true,
          usageAccess: null,
          env: [],
          hiddenModels: ["opencode/c-model"],
        },
      ]),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("Hidden from picker"), {
    timeout: 15000,
  });
  expect(app.texts().includes("Favorites")).toBe(true);
  expect(app.texts().includes("All")).toBe(true);
  expect(app.texts().includes("4 models \u00b7 1 favorite \u00b7 1 hidden")).toBe(true);
  expect(app.texts().includes("No reasoning")).toBe(true);
  await app.press("label:Move Alpha down");
  await app.waitUntil(() =>
    (app.storage()[PROVIDER_INSTANCES_KEY] ?? "").includes(
      '"modelOrder":["opencode/b-model","opencode/d-model","opencode/a-model","opencode/c-model"]',
    ),
  );
});

test("providers page: version advisory popover for behind-latest probe", async () => {
  const now = Date.now();
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROVIDER_PROBES_KEY]: JSON.stringify({
        "opencode|": {
          path: "/opt/homebrew/bin/opencode",
          version: "1.2.3",
          authenticated: true,
          authDetail: null,
          latestVersion: "9.9.9",
          at: now,
        },
        "pi|": {
          path: "/opt/homebrew/bin/pi",
          version: "9.9.9",
          authenticated: true,
          authDetail: null,
          latestVersion: "9.9.9",
          at: now,
        },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("OpenCode"));
  await app.press("label:Update available, view details >> nth=0");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("is out. T3 Code runs")),
  );
  expect(app.texts().some((x) => x.includes("Version 9.9.9 is out."))).toBe(true);
});

test("providers page: custom model editor saves display name", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROVIDER_INSTANCES_KEY]: JSON.stringify([
        {
          id: "opencode",
          driver: "opencode",
          displayName: "OpenCode",
          executable: "",
          enabled: true,
          usageAccess: null,
          env: [],
          customModels: [{ slug: "my-model" }],
        },
      ]),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("my-model"));
  await app.press("label:Edit my-model");
  await app.waitUntil(() => app.texts().includes("Options shown in the composer"));
  await app.paste("label:Display name >> nth=1", { text: "My Model" });
  await app.press("label:Save");
  await app.waitUntil(() =>
    (app.storage()[PROVIDER_INSTANCES_KEY] ?? "").includes('"name":"My Model"'),
  );
});

test("text generators parse and general advanced defaults", async () => {
  const { parseTextGenerators } = await import("./src/persistence");
  const parsed = parseTextGenerators(
    JSON.stringify({
      "openai-2": {
        kind: "anthropic",
        label: " Mine ",
        baseUrl: " https://x/v1 ",
        apiKey: "k",
        enabled: false,
      },
      bad: { baseUrl: "" },
      other: { baseUrl: "https://y/v1" },
    }),
  );
  expect(parsed["openai-2"]).toEqual({
    kind: "anthropic",
    label: "Mine",
    baseUrl: "https://x/v1",
    apiKey: "k",
    enabled: false,
  });
  expect(parsed.bad).toBeUndefined();
  expect(parsed.other).toEqual({
    kind: "openaiCompatible",
    baseUrl: "https://y/v1",
    apiKey: "",
    enabled: true,
  });
  const g = parseGeneralSettings("{}");
  expect(g.providerHealthRefreshIntervalSec).toBe(300);
  expect(g.idleCompaction).toBe("onReturn");
  const g2 = parseGeneralSettings(
    JSON.stringify({ providerHealthRefreshIntervalSec: 0, idleCompaction: "off" }),
  );
  expect(g2.providerHealthRefreshIntervalSec).toBe(0);
  expect(g2.idleCompaction).toBe("off");
});

test("providers page: text generator row, health interval stepper, idle compaction persist", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [TEXT_GENERATORS_KEY]: JSON.stringify({
        "custom-2": {
          kind: "openaiCompatible",
          label: "Local",
          baseUrl: "http://localhost:11434/v1",
          apiKey: "",
          enabled: false,
        },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("Text generators"));
  await app.waitUntil(() => app.texts().includes("Health check interval"));
  expect(app.texts().some((x) => x.includes("Off · localhost:11434/v1"))).toBe(true);
  expect(app.texts().includes("Compact idle threads")).toBe(true);
  await app.press("label:Enable Local");
  await app.waitUntil(() =>
    (app.storage()[TEXT_GENERATORS_KEY] ?? "").includes('"enabled":true'),
  );
  await app.press("label:Increase provider health check interval");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes(
      '"providerHealthRefreshIntervalSec":330',
    ),
  );
  await app.press("label:Compact idle threads");
  await app.press("text:Never");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"idleCompaction":"off"'),
  );
});

test("providers page: text generators empty state and add form", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("No text generators yet"));
  await app.press("label:Add generator");
  await app.waitUntil(() => app.texts().includes("Add a text generator"));
  expect(app.texts().includes("Service")).toBe(true);
  expect(app.texts().includes("API key")).toBe(true);
});
