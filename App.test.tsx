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
  PROJECT_OVERRIDES_KEY,
  WORKTREE_SETTINGS_KEY,
  SOURCE_CONTROL_SETTINGS_KEY,
  THREAD_DEFAULTS_KEY,
  SCHEDULED_TASKS_KEY,
  LAST_EDITOR_STORAGE_KEY,
  BOTS_KEY,
  SECRET_PROVIDERS_KEY,
  DEVICE_HOSTS_KEY,
  LABS_SETTINGS_KEY,
  SNAP_SHOT_SETTINGS_KEY,
  BROWSER_SETTINGS_KEY,
  MCP_SERVERS_STORAGE_KEY,
  ENVIRONMENTS_STORAGE_KEY,
} from "./src/persistence";
import { deriveThreadTitle, formatThreadTitleContext, isRetryableTitleGenerationFailure, titleGenerationRetryDelayMs, truncateTitle, type Message } from "./src/data";
import { parseT3ProjectScripts } from "./src/workspace";
import {
  toolRunAt,
  toolRunSummaryParts,
} from "./src/ThreadView";

/** Opens a new right-panel tab: the strip lays out a frame after the panel
 * changes, so pressing immediately lands on the transition (reported covered). */
async function openPanelTab(app: Awaited<ReturnType<typeof open>>): Promise<void> {
  await app.wait(150);
  await app.press("label:New panel tab");
}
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
  await app.waitFor("label:Terminal 1");
  await app.press("Toggle terminal drawer");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  await app.press("Changes");
  await app.waitUntil(
    () =>
      app.texts().some((t) => t.includes("diff head") || t.includes("git diff HEAD")) ||
      app.texts().some((t) => t.includes("Demo patch")),
    { timeout: 15000 },
  );
  // The tab strip settles a frame after the diff panel opens.
  await openPanelTab(app);
  await app.press("text:Terminal");
  await app.waitFor("label:Terminal");
  await openPanelTab(app);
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
    sidebarProjectOrder: [],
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
    confirmQuit: "hold",
    usageLimitsShowUsed: false,
    proactivePanelsEnabled: false,
    pullRequestLinksOpenInApp: true,
    loadBalancingEnabled: false,
    loadBalancingWeights: {},
    pullRequestRouting: {},
    enableDeviceSupport: false,
    enableAgentDeviceAccess: false,
    speechPostProcessingModel: null,
    speechLanguage: "",
    readAloudProvider: "off",
    readAloudVoice: "",
    readAloudSpeed: 1,
    readAloudSkipCodeBlocks: true,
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
    sidebarProjectOrder: [],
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
    confirmQuit: "hold",
    usageLimitsShowUsed: false,
    proactivePanelsEnabled: false,
    pullRequestLinksOpenInApp: true,
    loadBalancingEnabled: false,
    loadBalancingWeights: {},
    pullRequestRouting: {},
    enableDeviceSupport: false,
    enableAgentDeviceAccess: false,
    speechPostProcessingModel: null,
    speechLanguage: "",
    readAloudProvider: "off",
    readAloudVoice: "",
    readAloudSpeed: 1,
    readAloudSkipCodeBlocks: true,
  });
  expect(parseGeneralSettings("not json").notificationMode).toBe("off");
  expect(parseGeneralSettings(null).followUpBehavior).toBe("steer");
  expect(
    parseGeneralSettings(JSON.stringify({ followUpBehavior: "queue" }))
      .followUpBehavior,
  ).toBe("queue");
  expect(deriveThreadTitle("Short title")).toBe("Short title");
  // Whole prompt normalized onto one line (no first-line/markdown rules).
  expect(deriveThreadTitle("# Heading\n\nbody text")).toBe("# Heading body text");
  expect(deriveThreadTitle("line one\nline two")).toBe("line one line two");
  expect(
    deriveThreadTitle("Please refactor the sidebar grouping logic completely now"),
  ).toBe("Please refactor the sidebar grouping logic complet...");
  expect(deriveThreadTitle("   ")).toBe("New thread");
  expect(deriveThreadTitle("", [{ name: "shot.png", mime: "image/png" }])).toBe(
    "Attached image",
  );
  expect(
    deriveThreadTitle("", [
      { name: "a.png", mime: "image/png" },
      { name: "b.png", mime: "image/png" },
    ]),
  ).toBe("Attached images");
  expect(deriveThreadTitle("", [{ name: "notes.md", mime: "text/markdown" }])).toBe(
    "File: notes.md",
  );
  expect(deriveThreadTitle("", [], ["  Fallback label  "])).toBe("Fallback label");
  // Title generation context: budget-selected ROLE sections.
  expect(
    formatThreadTitleContext([
      { role: "user", text: "hello world" },
      { role: "assistant", text: "hi there" },
      { role: "reasoning", text: "thinking" },
    ]).message,
  ).toBe("USER:\nhello world\n\nASSISTANT:\nhi there");
  // Grapheme-safe cuts: combining marks, flags and ZWJ emoji never split.
  expect(truncateTitle("a" + "e\u0301".repeat(30))).toBe("a" + "e\u0301".repeat(24) + "...");
  expect(truncateTitle("x" + "🇺🇸".repeat(30))).toBe("x" + "🇺🇸".repeat(24) + "...");
  const family = "👨‍👩‍👧";
  expect(truncateTitle("a" + family.repeat(20))).toBe("a" + family.repeat(9) + "...");
  // Context references become labels; image references seed attachment titles.
  expect(deriveThreadTitle("see [the guide](t3-context://v1/file/abc) now")).toBe(
    "see the guide now",
  );
  expect(deriveThreadTitle("![alt](t3-context://v1/image/xyz)")).toBe("Attached image");
  // References inside closed code fences stay verbatim.
  expect(deriveThreadTitle("```\n[the guide](t3-context://v1/file/abc)\n```")).toBe(
    "``` [the guide](t3-context://v1/file/abc) ```",
  );
  // File links become basenames only when the label already is the basename.
  expect(deriveThreadTitle("[foo.ts](src/foo.ts) please")).toBe("foo.ts please");
  expect(deriveThreadTitle("[site](https://example.com) please")).toBe(
    "[site](https://example.com) please",
  );
  // Plain @mentions become paths; emails and scoped packages stay verbatim.
  expect(deriveThreadTitle("fix @src/foo.ts bug")).toBe("fix src/foo.ts bug");
  expect(deriveThreadTitle("mail me at a@b.com today")).toBe("mail me at a@b.com today");
  // NSH plain-text adaptation: scoped-looking paths are inserted mentions.
  expect(deriveThreadTitle("see @scope/pkg thing")).toBe("see scope/pkg thing");
  // Model mentions become slugs.
  expect(deriveThreadTitle("use model:opencode/gpt-5 please")).toBe("use gpt-5 please");
  // Assistant citations become their quoted text.
  const citationParams = new URLSearchParams({
    text: "quoted words",
    start: "0",
    end: "5",
    prefix: "",
    suffix: "",
  });
  expect(
    deriveThreadTitle(
      "see [Assistant quote](t3-citation://v1/env1/thread1/msg1?" + citationParams + ") now",
    ),
  ).toBe("see quoted words now");
  // Initial generation retry policy: 2 retries, exponential from 2s, never on refusals.
  expect(isRetryableTitleGenerationFailure("401 Unauthorized")).toBe(false);
  expect(isRetryableTitleGenerationFailure("quota exceeded")).toBe(false);
  expect(isRetryableTitleGenerationFailure("network timeout")).toBe(true);
  expect(titleGenerationRetryDelayMs(0)).toBe(2000);
  expect(titleGenerationRetryDelayMs(1)).toBe(4000);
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
    () => app.texts().some((t) => t.includes("Command approval")),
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
    () => app.texts().some((t) => t.includes("Decline")),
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
  await app.type("label:Search threads", "grouping");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Fix sidebar thread grouping")),
  );
  expect(app.texts().some((x) => x.includes("Review approval flow"))).toBe(false);
  await app.clear("label:Search threads");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Review approval flow")),
  );
  // New thread: first completed turn auto-titles from the user text.
  // With two seed projects open, chat.new shows the project picker first;
  // Enter takes the current (preferred) project.
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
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
    app.texts().some((x) => x === "Please refactor the sidebar grouping logic complet..."),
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
  await app.press("Fork from this response");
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

test("markdown link opens browser preview; empty assistant shows placeholder", async () => {
  const { BROWSER_TABS_KEY } = await import("./src/BrowserPanel");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-link",
            projectId: "p-t1code",
            title: "Link test",
            status: "idle",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              { id: "m1", role: "user", text: "hi", createdAt: 1700000000000 },
              {
                id: "m2",
                role: "assistant",
                createdAt: 1700000001000,
                text: "# Heading One\n\n[site](https://example.com)\n\n```js\nconst x = 1;\n```",
              },
              { id: "m3", role: "assistant", text: "   ", createdAt: 1700000002000 },
            ],
          },
        ],
        selectedId: "t-link",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Heading One"));
  expect(app.texts().some((x) => x.includes("const x = 1"))).toBe(true);
  expect(app.texts().includes("(empty response)")).toBe(true);
  await app.press("site");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_TABS_KEY] ?? "").includes("https://example.com"),
  );
});

test("pending approval renders card with more-options menu", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-appr",
            projectId: "p-t1code",
            title: "Approval test",
            status: "waiting",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              { id: "m1", role: "user", text: "run it", createdAt: 1700000000000 },
              {
                id: "m2",
                role: "approval",
                text: "bash",
                permissionType: "bash",
                patterns: ["rm -rf /tmp/x"],
                createdAt: 1700000001000,
              },
            ],
          },
        ],
        selectedId: "t-appr",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Command approval"));
  expect(app.texts().some((x) => x.includes("rm -rf /tmp/x"))).toBe(true);
  await app.press("More approval options");
  await app.waitUntil(() => app.texts().includes("Always allow this session"));
});

test("edit from here truncates the turn and restores the draft", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-edit",
            projectId: "p-t1code",
            title: "Edit test",
            status: "idle",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              { id: "m1", role: "user", text: "first question here", createdAt: 1700000000000 },
              { id: "m2", role: "assistant", text: "first answer marker", createdAt: 1700000001000 },
            ],
          },
        ],
        selectedId: "t-edit",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().some((x) => x.includes("first answer marker")));
  await app.press("Edit from here");
  await app.waitUntil(
    () => !app.texts().some((x) => x.includes("first answer marker")),
  );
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

test("chat attachment limits match contracts caps", async () => {
  const {
    chatAttachmentLimitError,
    isSupportedImageMime,
    MAX_CHAT_ATTACHMENTS,
    MAX_PROMPT_CHARS,
  } = await import("./src/agent");
  expect(MAX_CHAT_ATTACHMENTS).toBe(100);
  expect(MAX_PROMPT_CHARS).toBe(120000);
  expect(isSupportedImageMime("image/png")).toBe(true);
  expect(isSupportedImageMime("image/svg+xml")).toBe(false);
  const many = Array.from({ length: 101 }, () => ({ mime: "text/plain", size: 1 }));
  expect(chatAttachmentLimitError(many)).toBe("count");
  const bigImages = [
    { mime: "image/png", size: 50 * 1024 * 1024 },
    { mime: "image/png", size: 40 * 1024 * 1024 },
  ];
  expect(chatAttachmentLimitError(bigImages)).toBe("total-images");
  expect(
    chatAttachmentLimitError([{ mime: "image/png", size: 1024 }]),
  ).toBeNull();
});

test("composer prompt over 120k chars shows validation and blocks send", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.paste("id:composer-input", { text: "a".repeat(120001) });
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Shorten or split it before sending.")),
  );
  await app.keyboard.press("enter");
  await new Promise((r) => setTimeout(r, 600));
  expect((app.storage()[STORAGE_KEY] ?? "").includes("aaaa")).toBe(false);
});

test("slash menu: arrow down then Enter picks second command", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.type("Ask anything. @ files, $ skills, / commands", "/");
  await app.waitUntil(() => app.texts().includes("/compact"));
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.texts().includes("/compact"));
});

test("expanded image viewer navigates gallery and closes on Escape", async () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-img",
            projectId: "p-t1code",
            title: "Image test",
            status: "idle",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              {
                id: "m1",
                role: "user",
                text: "look",
                createdAt: 1700000000000,
                attachments: [
                  { name: "a.png", mime: "image/png", size: 100, dataUrl: png },
                  { name: "b.png", mime: "image/png", size: 100, dataUrl: png },
                ],
              },
            ],
          },
        ],
        selectedId: "t-img",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("look"));
  await app.press("a.png");
  await app.waitUntil(() => app.texts().includes("Next media") || app.texts().some((x) => x.includes("a.png")));
  await app.press("Next media");
  await app.waitUntil(() => app.texts().some((x) => x.includes("b.png")));
  await app.keyboard.press("escape");
  await app.waitUntil(
    () => !app.texts().some((x) => x.includes("Close image preview")),
  );
});

test("model picker search filter then click selects the row", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().includes("Showcase"));
  await app.paste("label:Search models", { text: "plan and reads" });
  await app.waitUntil(() => !app.texts().includes("Showcase"));
  await app.press("Plan and reads");
  await app.waitUntil(() =>
    (app.storage()[MODEL_PREFS_KEY] ?? "").includes("Plan and reads"),
  );
});

test("model picker rails switch between providers", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "claudeAgent",
            name: "Claude Agent",
            models: [
              { id: "a1", label: "A One" },
              { id: "a2", label: "A Two" },
            ],
          },
          {
            id: "codex",
            name: "Codex",
            models: [{ id: "o1", label: "O One" }],
          },
        ],
        connected: ["claudeAgent", "codex"],
        defaults: {},
      }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "claudeAgent",
            modelID: "a1",
            label: "A One",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().includes("A One"));
  expect(app.texts().some((x) => x.includes("O One"))).toBe(false);
  await app.press("Codex");
  await app.waitUntil(() => app.texts().some((x) => x.includes("O One")));
});

test("model picker traits menu writes non-effort descriptor options", async () => {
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
          customModels: [
            {
              slug: "my-model",
              name: "My Model",
              descriptors: [
                {
                  id: "effort",
                  label: "Effort",
                  type: "select",
                  options: [
                    { id: "low", label: "Low" },
                    { id: "high", label: "High" },
                  ],
                },
                {
                  id: "style",
                  label: "Style",
                  type: "select",
                  options: [
                    { id: "plain", label: "Plain" },
                    { id: "fancy", label: "Fancy" },
                  ],
                },
                { id: "fast", label: "Fast mode", type: "boolean" },
              ],
            },
          ],
        },
      ]),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "opencode",
            modelID: "my-model",
            label: "My Model",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Fast mode Off")));
  await app.press("Fast mode Off");
  await app.waitUntil(() => app.texts().includes("Style"));
  await app.press("Fancy");
  await app.waitUntil(() =>
    (app.storage()[MODEL_PREFS_KEY] ?? "").includes('"style":"fancy"'),
  );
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
  await app.waitUntil(() => app.layout("id:terminal-pane >> nth=0") !== null);
  const beforeH = app.layout("id:terminal-drawer")?.height ?? 0;
  expect(beforeH).toBeGreaterThan(200);
  await app.drag("id:terminal-drawer >> label:Resize panel", { y: -120 });
  await app.waitUntil(
    () => (app.layout("id:terminal-drawer")?.height ?? 0) > beforeH + 80,
  );
  const fullW = app.layout("id:terminal-pane >> nth=0")?.width ?? 0;
  expect(fullW).toBeGreaterThan(600);
  await app.press("Split Terminal Horizontally");
  await app.waitUntil(
    () =>
      (app.layout("id:terminal-pane >> nth=0")?.width ?? 9999) < fullW * 0.75,
  );
  await app.press("label:Close Terminal 2");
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
      () => app.texts().some((x) => x.includes("Decline")),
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
    () => app.texts().some((x) => x.includes("Decline")),
    { timeout: 20000 },
  );
  await app.press("Approve");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Approved once")));
  // Drain starts the queued turn, which asks for approval again.
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Decline")),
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
  // The select's popup closes asynchronously; its backdrop would cover the nav.
  await new Promise((r) => setTimeout(r, 250));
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
    () => app.texts().some((x) => x.includes("Decline")),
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
  expect(app.texts().some((x) => x.includes("Decline"))).toBe(true);
  await app.press("Approve");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Approved once")));
  // Queue drains: the flipped message runs and asks again.
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("Decline")),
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
    () => app.texts().some((x) => x.includes("Decline")),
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
  expect(app.texts().includes("Sidebar: Toggle")).toBe(true);
  expect(app.texts().includes("Navigation")).toBe(true);
  expect(app.texts().includes("Thread: Jump: 1-9")).toBe(true);
  await app.type("label:Search keybindings", "zzz-no-match");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("No matching actions.")),
  );
});

test("read aloud helpers: speeds, say argv, voices and code blocks", async () => {
  const R = await import("./src/readAloud");
  expect(R.clampReadAloudSpeed(0.8)).toBe(0.75);
  expect(R.clampReadAloudSpeed(1.2)).toBe(1.25);
  expect(R.clampReadAloudSpeed(9)).toBe(1.5);
  expect(R.clampReadAloudSpeed(Number.NaN)).toBe(1);
  expect(R.readAloudWpm(1)).toBe(175);
  expect(R.readAloudWpm(0.75)).toBe(131);
  expect(R.readAloudWpm(1.5)).toBe(263);
  expect(R.speakArgs("hi", "", 1)).toEqual(["-r", "175", "hi"]);
  expect(R.speakArgs("hi", "Alex", 1.5)).toEqual(["-v", "Alex", "-r", "263", "hi"]);
  expect(
    R.parseSayVoices(
      [
        "Alex                en_US    # Most people recognize me by my voice.",
        "Bad News            en_US    # Hello.",
        "junk line",
      ].join(String.fromCharCode(10)),
    ),
  ).toEqual([
    { name: "Alex", language: "en_US" },
    { name: "Bad News", language: "en_US" },
  ]);
  expect(R.parseSayVoices("junk line")).toEqual([]);
  const BT = String.fromCharCode(96);
  const fence = BT + BT + BT;
  const markdown =
    "# Title\n\nHello **world** [link](https://x.y).\n\n" +
    fence +
    "js\nconst x = 1;\n" +
    fence +
    "\n\nTail " +
    BT +
    "code" +
    BT +
    ".";
  expect(R.speechTextFor(markdown, true)).toBe("Title\n\nHello world link.\n\nTail code.");
  expect(R.speechTextFor(markdown, false).includes("const x = 1;")).toBe(true);
  expect(R.SPEECH_LANGUAGES[0]?.code).toBe("");
  expect(R.SPEECH_LANGUAGES.some((language) => language.code === "zh-CN")).toBe(true);
});

test("voice settings: dictation language and read-aloud options persist", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  type Stored = {
    speechLanguage?: string;
    readAloudProvider?: string;
    readAloudSpeed?: number;
    readAloudSkipCodeBlocks?: boolean;
  };
  const general = () =>
    JSON.parse(app.storage()["t1code-nsh.general.v1"] ?? "{}") as Stored;
  await app.press("Settings");
  await app.press("Voice");
  await app.waitUntil(() => app.texts().includes("Dictation language"));
  await app.press("label:Dictation language");
  await app.press("中文（简体）");
  // The menu closes with an animation; wait so the next row is pressable.
  await app.wait(400);
  await app.waitUntil(() => general().speechLanguage === "zh-CN");
  await app.press("label:Read-aloud provider");
  await app.press("System voices");
  await app.wait(400);
  await app.waitUntil(() => general().readAloudProvider === "system");
  await app.waitUntil(() => app.texts().includes("Read-aloud voice"));
  await app.press("label:Speed");
  await app.press("1.25×");
  await app.wait(400);
  await app.waitUntil(() => general().readAloudSpeed === 1.25);
  // Skip code blocks starts on (original default) and flips off.
  await app.press("label:Skip code blocks");
  await app.waitUntil(() => general().readAloudSkipCodeBlocks === false);
  // Headless cannot spawn say, so the row reports it instead of failing.
  await app.press("label:Test voice");
  await app.waitUntil(() =>
    app.texts().includes("Read aloud is unavailable on this target."),
  );
});

test("voice settings: the dictation language reaches Speech.start", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        voiceShortcutMode: "toggle",
        speechLanguage: "ja-JP",
      }),
    },
  });
  let fakeOk = true;
  try {
    await app.fake("nsh-extra/speech", "requests", []);
  } catch {
    fakeOk = false;
  }
  if (!fakeOk) return;
  await app.press("Dictate");
  await app.fake("nsh-extra/speech", "hear", ["こんにちは"]);
  await app.wait(600);
  const requests = await app.fake("nsh-extra/speech", "requests", []);
  expect(JSON.stringify(requests)).toContain("ja-JP");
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
    await app.press("label:Dictation shortcut mode");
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
  // Original Codex catalog items carry a reasoning-variant descriptor.
  expect(models[0]).toMatchObject({ id: "gpt-x", label: "GPT X", efforts: ["default", "high"] });
  expect(models[0]?.descriptors?.[0]).toMatchObject({
    id: "variant",
    type: "select",
    currentValue: "default",
  });
  expect(codexTurnPolicy("supervised")).toEqual({
    approvalPolicy: "untrusted",
    approvalsReviewer: "user",
    sandboxPolicy: { type: "readOnly" },
  });
  expect(codexTurnPolicy("auto-edits").approvalPolicy).toBe("on-request");
  expect(codexTurnPolicy("auto")).toEqual({
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    sandboxPolicy: { type: "workspaceWrite" },
  });
  expect(codexTurnPolicy("full").sandboxPolicy).toEqual({ type: "dangerFullAccess" });
  expect(codexApprovalDecision("once")).toBe("accept");
  expect(codexApprovalDecision("always")).toBe("acceptForSession");
  expect(codexApprovalDecision("reject")).toBe("decline");
  // Claude helpers.
  expect(claudePermissionModeFor("supervised")).toBe("default");
  expect(claudePermissionModeFor("auto-edits")).toBe("acceptEdits");
  expect(claudePermissionModeFor("auto")).toBe("auto");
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
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose icon")));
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
  // Repositories defaults live at the top of this page (original
  // ProjectDefaultsSettings category="source-control").
  await app.waitUntil(() => app.texts().some((x) => x.includes("Automatically pull")));
  await app.press("Default automatic pull");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_SETTINGS_KEY] ?? "").includes('"autoPull":true'),
  );
  await app.press("Offer GitHub when adding or publishing a project");
  await app.waitUntil(() =>
    (app.storage()[SOURCE_CONTROL_SETTINGS_KEY] ?? "").includes('"github":false'),
  );
});

test("code pages: row resets, project rename/pin/archive/icon/remove", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [WORKTREE_SETTINGS_KEY]: JSON.stringify({
        startFromOrigin: false,
        branchNamingMode: "semantic",
        branchNamePrefix: "zz",
      }),
      [PROJECT_SETTINGS_KEY]: JSON.stringify({ "__all": { autoPull: true } }),
      [SOURCE_CONTROL_SETTINGS_KEY]: JSON.stringify({
        writingStyleMode: "custom",
        writingStyleCustom: "x",
      }),
    },
  });
  await app.press("Settings");
  await app.press("Worktrees");
  await app.press("Reset branch naming to default");
  await app.waitUntil(() =>
    (app.storage()[WORKTREE_SETTINGS_KEY] ?? "").includes('"branchNamingMode":"static"'),
  );
  await app.press("Reset branch prefix to default");
  await app.waitUntil(() =>
    (app.storage()[WORKTREE_SETTINGS_KEY] ?? "").includes('"branchNamePrefix":"t3"'),
  );
  await app.press("Reset new worktrees start from remote to default");
  await app.waitUntil(() =>
    (app.storage()[WORKTREE_SETTINGS_KEY] ?? "").includes('"startFromOrigin":true'),
  );
  await app.press("Source control & issues");
  await app.press("Reset default automatic pull to default");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_SETTINGS_KEY] ?? "").includes('"autoPull":false'),
  );
  await app.press("Reset commit and pull request writing to default");
  await app.waitUntil(() =>
    (app.storage()[SOURCE_CONTROL_SETTINGS_KEY] ?? "").includes(
      '"writingStyleMode":"repo_conventions"',
    ),
  );
  await app.press("text:Projects");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose a project")));
  await app.press("text:~/workspace/t1-code");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose icon")));
  await app.paste("label:Project name", { text: "2" });
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes('"name":"t1-code2"'),
  );
  await app.press("Pin project");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes('"pinned":true'),
  );
  await app.press("Choose a project icon");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Choose an icon or monogram.")));
  await app.press("Terminal");
  await app.press("Save icon");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes(
      '"icon":{"kind":"lucide","name":"terminal"',
    ),
  );
  await app.press("Archive >> nth=1");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes('"archived":true'),
  );
  await app.press("Remove project");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes('Remove project "t1-code2"')),
  );
  await app.press("text:Remove project >> nth=2");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes('"removed":true'),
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

test("thread selection store: toggle takes the open thread, range, clear", async () => {
  const Sel = await import("./src/threadSelection");
  Sel.clearBulkSelection();
  // The first Cmd-click takes the open thread along.
  Sel.toggleBulkSelection("b", "a");
  expect([...Sel.bulkSelectedIds()].sort()).toEqual(["a", "b"]);
  Sel.toggleBulkSelection("b", "a");
  expect([...Sel.bulkSelectedIds()]).toEqual(["a"]);
  Sel.clearBulkSelection();
  // Shift-click takes the range between anchor and target.
  Sel.toggleBulkSelection("b", "a");
  Sel.rangeBulkSelection("d", ["a", "b", "c", "d"], "a");
  expect([...Sel.bulkSelectedIds()].sort()).toEqual(["a", "b", "c", "d"]);
  Sel.clearBulkSelection();
  expect([...Sel.bulkSelectedIds()]).toEqual([]);
});

test("manual project order: pure ordering and move helpers", async () => {
  const P = await import("./src/persistence");
  const projects = [{ id: "a" }, { id: "b" }, { id: "c" }];
  expect(P.orderProjectsByIds(projects, []).map((p) => p.id)).toEqual(["a", "b", "c"]);
  expect(P.orderProjectsByIds(projects, ["c", "a"]).map((p) => p.id)).toEqual([
    "c",
    "a",
    "b",
  ]);
  expect(P.orderProjectsByIds(projects, ["x"]).map((p) => p.id)).toEqual(["a", "b", "c"]);
  expect(P.moveProjectInOrder(["a", "b", "c"], "c", 0, ["a", "b", "c"])).toEqual([
    "c",
    "a",
    "b",
  ]);
  expect(P.moveProjectInOrder(["a", "b", "c"], "a", 2, ["a", "b", "c"])).toEqual([
    "b",
    "c",
    "a",
  ]);
  expect(P.moveProjectInOrder(["a", "b", "c"], "a", 0, ["a", "b", "c"])).toEqual([
    "a",
    "b",
    "c",
  ]);
});

test("manual project order: arrows move a project and persist the order", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const order = () =>
    (JSON.parse(app.storage()[GENERAL_STORAGE_KEY] ?? "{}") as {
      sidebarProjectOrder?: string[];
    }).sidebarProjectOrder ?? [];
  await app.press("Settings");
  await app.press("General");
  await app.waitUntil(() => app.texts().includes("Project order"));
  await app.press("label:Project order");
  await app.press("Manual");
  await app.waitUntil(() =>
    app.texts().includes("Move projects with the arrows; the order is used by project pickers."),
  );
  await app.press("label:Move t1code-nsh up");
  await app.waitUntil(() => order()[0] === "p-nsh");
  expect(order()).toEqual(["p-nsh", "p-t1code"]);
  // The list follows the stored order (number 1 on the moved project).
  await app.waitUntil(() => app.texts().includes("t1code-nsh"));
  await app.press("label:Move t1code-nsh down");
  await app.waitUntil(() => order()[0] === "p-t1code");
});

test("terminal titles: split magic lines and fall back to the pane label", async () => {
  const T = await import("./src/terminalTitle");
  const RS = String.fromCharCode(30);
  const NL = String.fromCharCode(10);
  const first = T.splitTerminalTitles("hello" + RS + "TITLE:" + NL + "world");
  expect(first.data).toBe("helloworld");
  expect(first.titles).toEqual([""]);
  expect(first.carry).toBe("");
  // A title split across chunks keeps the partial magic sequence as carry.
  const a = T.splitTerminalTitles("abc" + RS + "TIT");
  expect(a.data).toBe("abc");
  expect(a.carry).toBe(RS + "TIT");
  const b = T.splitTerminalTitles("LE:node" + NL + "rest", a.carry);
  expect(b.data).toBe("rest");
  expect(b.titles).toEqual(["node"]);
  // Several titles in one chunk, output preserved.
  const many = T.splitTerminalTitles(
    RS + "TITLE:zsh" + NL + RS + "TITLE:npm" + NL + "out",
  );
  expect(many.titles).toEqual(["zsh", "npm"]);
  expect(many.data).toBe("out");
  // An unfinished title line waits for its newline.
  const partial = T.splitTerminalTitles(RS + "TITLE:vim");
  expect(partial.titles).toEqual([]);
  expect(partial.data).toBe("");
  expect(partial.carry).toBe(RS + "TITLE:vim");
  // Label fallback mirrors resolveTerminalSessionLabel.
  expect(T.terminalTabLabel("", "Terminal 1")).toBe("Terminal 1");
  expect(T.terminalTabLabel(undefined, "Terminal 2")).toBe("Terminal 2");
  expect(T.terminalTabLabel("  npm  ", "Terminal 1")).toBe("npm");
});

test("terminal groups: persisted shape with migration from flat panes", async () => {
  const { parseTerminalGroups } = await import("./src/ThreadView");
  const NUL = String.fromCharCode(0);
  // Flat legacy record becomes one group.
  const flat = parseTerminalGroups(
    JSON.stringify({ t1: { ids: ["term-1", "term-2"], active: "term-2", orientation: "column" } }),
  );
  expect(flat["t1"]?.groups.length).toBe(1);
  expect(flat["t1"]?.groups[0]).toMatchObject({
    ids: ["term-1", "term-2"],
    active: "term-2",
    orientation: "column",
  });
  expect(flat["t1"]?.activeGroup).toBe(0);
  // Grouped record keeps groups, clamps the active index and keeps sizes.
  const grouped = parseTerminalGroups(
    JSON.stringify({
      t2: {
        groups: [
          { ids: ["term-1"], active: "term-1", orientation: "row", sizes: [1] },
          { ids: ["term-2", "term-3"], active: "term-9", orientation: "column", sizes: [0.4] },
        ],
        activeGroup: 9,
      },
    }),
  );
  expect(grouped["t2"]?.groups.length).toBe(2);
  expect(grouped["t2"]?.activeGroup).toBe(1);
  expect(grouped["t2"]?.groups[1]?.active).toBe("term-2");
  expect(grouped["t2"]?.groups[1]?.sizes).toBeUndefined();
  expect(parseTerminalGroups("junk")).toEqual({});
});

test("terminal groups: the drawer switches and closes groups", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const grouped = () => {
    const raw = app.storage()["t1code-nsh.terminal-panes.v1"] ?? "{}";
    const data = JSON.parse(raw) as Record<string, { groups?: { ids: string[] }[] }>;
    const first = Object.values(data)[0];
    return first?.groups ?? [];
  };
  await app.press("label:Toggle terminal drawer");
  await app.waitUntil(() => app.layout("id:terminal-pane >> nth=0") !== null);
  // A new terminal is a new group; the sidebar then lists both groups.
  await app.press("label:New Terminal");
  await app.waitUntil(() => grouped().length === 2);
  await app.waitUntil(() => app.texts().includes("Terminal 2"));
  // The new group holds the new terminal; the first group still has Terminal 1.
  expect(grouped()[1]?.ids).toEqual(["term-2"]);
  await app.press("label:Single 1");
  await app.waitUntil(() => app.texts().includes("Terminal 1"));
  // Closing a group's only terminal removes the group.
  await app.press("label:Close Terminal");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Close terminal")));
  await app.press("Close terminal");
  await app.waitUntil(() => grouped().length === 1);
});

test("diff base refs: pairing, remote-only entries and filtering", async () => {
  const B = await import("./src/baseRefChoices");
  const choices = B.buildBaseRefChoices(
    [{ name: "main" }, { name: "feat/x" }],
    [
      { name: "origin/main", remoteName: "origin" },
      { name: "origin/feat/x", remoteName: "origin" },
      { name: "origin/release", remoteName: "origin" },
    ],
  );
  expect(choices.map((c) => c.id)).toEqual([
    "local:main",
    "local:feat/x",
    "remote:origin/release",
  ]);
  expect(choices[0]?.remote?.name).toBe("origin/main");
  expect(choices[2]).toMatchObject({ local: null, label: "origin/release" });
  // Upstream preference: origin wins over another remote of the same name.
  const prefer = B.buildBaseRefChoices(
    [{ name: "main" }],
    [
      { name: "fork/main", remoteName: "fork" },
      { name: "origin/main", remoteName: "origin" },
    ],
  );
  expect(prefer[0]?.remote?.name).toBe("origin/main");
  expect(
    B.parseRemoteRefs(
      ["origin/main", "origin/HEAD -> origin/main", "upstream/x"].join(String.fromCharCode(10)),
    ),
  ).toEqual([
    { name: "origin/main", remoteName: "origin" },
    { name: "upstream/x", remoteName: "upstream" },
  ]);
});

test("diff scope menu: the Base submenu offers the working tree against HEAD", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.press("Diff");
  await app.waitUntil(() => app.texts().includes("Uncommitted"));
  await app.press("label:Diff scope: Uncommitted");
  await app.waitUntil(() => app.texts().includes("Base branch"));
  await app.press("Base branch");
  await app.waitUntil(() => app.texts().includes("Working tree against HEAD"));
});

test("snapshot: capture arguments and the composer button", async () => {
  const A = await import("./src/agent");
  expect(A.snapshotArgs("/tmp/snap.png")).toEqual(["-x", "-t", "png", "/tmp/snap.png"]);
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [SNAP_SHOT_SETTINGS_KEY]: JSON.stringify({ enabled: true }),
    },
  });
  await app.waitUntil(() => app.layout("label:Take snapshot") !== null);
  await app.press("label:Take snapshot");
  // Headless cannot spawn screencapture; the failure is reported, not silent.
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("process is available on desktop hosts")),
  );
});

test("branch picker: parse, ranking and name validation", async () => {
  const B = await import("./src/branchPicker");
  const parsed = B.parseLocalBranches(
    "main" + String.fromCharCode(0) + "*" + String.fromCharCode(10) +
      "feat/a" + String.fromCharCode(0) + " " + String.fromCharCode(10) +
      "fix/b" + String.fromCharCode(0) + String.fromCharCode(10),
  );
  expect(parsed).toEqual([
    { name: "main", current: true },
    { name: "feat/a", current: false },
    { name: "fix/b", current: false },
  ]);
  const list = [
    { name: "feature/login", current: false },
    { name: "main", current: true },
    { name: "feat/login-timeout", current: false },
  ];
  expect(B.filterBranches(list, "").map((b) => b.name)[0]).toBe("main");
  expect(B.filterBranches(list, "login").map((b) => b.name)).toEqual([
    "feat/login-timeout",
    "feature/login",
  ]);
  expect(B.filterBranches(list, "FEAT").map((b) => b.name)).toEqual([
    "feat/login-timeout",
    "feature/login",
  ]);
  expect(B.filterBranches(list, "zzz")).toEqual([]);
  expect(B.branchNameProblem("")).toBe("empty");
  expect(B.branchNameProblem("feat/ok")).toBeNull();
  for (const bad of ["-x", "/x", "x/", "x..y", "x y", "a~b", "a^", "a:b", "a?", "a*", "a[", "a//b"]) {
    expect(B.branchNameProblem(bad)).toBe("invalid");
  }
});

test("branch picker: the details branch opens the picker and the new branch dialog", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("feat/nsh-rewrite"));
  await app.press("label:Branch: feat/nsh-rewrite");
  await app.waitUntil(() => app.texts().includes("New branch…"));
  expect(app.layout("label:Search branches")).toBeTruthy();
  await app.press("label:New branch…");
  await app.waitUntil(() => app.texts().includes("Creates the branch from the current HEAD and switches to it."));
  await app.waitUntil(() => app.texts().includes("Enter a branch name."));
  await app.type("label:Branch name", "bad name");
  await app.waitUntil(() => app.texts().includes("That branch name is not valid."));
  await app.press("label:Cancel");
  await app.waitUntil(
    () => !app.texts().includes("Creates the branch from the current HEAD and switches to it."),
  );
});

test("theme colors: value validation, labels and override merge", async () => {
  const T = await import("./src/theme");
  const base = { ...T.DEFAULT_APPEARANCE };
  for (const ok of [
    "#fff",
    "#11223344",
    "rgb(1 2 3)",
    "hsl(1 2% 3%)",
    "oklch(0.5 0.1 200)",
    "var(--x)",
    "ReD",
    "color(srgb 1 0 0)",
    "transparent",
  ]) {
    expect(T.isThemeColorValue(ok)).toBe(true);
  }
  for (const bad of [
    "",
    "   ",
    "#12",
    "#12345",
    "rgb()",
    "url(x)",
    "red;",
    "background: red",
    "nope",
    "rgb(abc)",
    "var(x)",
  ]) {
    expect(T.isThemeColorValue(bad)).toBe(false);
  }
  expect(T.themeColorLabel("background")).toBe("Background");
  expect(T.themeColorLabel("sidebar-row-hover")).toBe("Sidebar row hover");
  expect(T.THEME_TOKEN_KEYS.includes("primary")).toBe(true);
  expect(T.THEME_TOKEN_KEYS.length > 20).toBe(true);
  const custom = {
    ...base,
    themeId: "custom" as const,
    customTheme: { light: { background: "#111" }, dark: { background: "#222" } },
  };
  expect(T.paletteForScheme(custom, "light").background).toBe("#111");
  expect(T.paletteForScheme(custom, "dark").background).toBe("#222");
  expect(Boolean(T.paletteForScheme(custom, "light").foreground)).toBe(true);
  const withLight = T.withThemeColor(base, "light", "background", "#333");
  expect(withLight.light.background).toBe("#333");
  expect(T.withThemeColor(base, "dark", "primary", "red").dark.primary).toBe("red");
  const cleared = T.withThemeColor(
    { ...base, customTheme: withLight },
    "light",
    "background",
    "  ",
  );
  expect(cleared.light.background).toBeUndefined();
});

test("theme colors: edit, reject invalid values and reset one token", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  type Stored = {
    themeId?: string;
    customTheme?: { light: Record<string, string>; dark: Record<string, string> };
  };
  const appearance = () =>
    JSON.parse(app.storage()["t1code-nsh.appearance.v1"] ?? "{}") as Stored;
  await app.press("Settings");
  await app.waitUntil(() => app.texts().includes("Themes"));
  await app.press("label:Edit theme colors");
  await app.waitUntil(() => app.texts().includes("Theme colors"));
  await app.waitUntil(() => appearance().themeId === "custom");
  // The editor seeds both schemes from the selected built-in theme.
  expect(Object.keys(appearance().customTheme?.light ?? {}).length > 20).toBe(true);
  await app.clear("label:Background color");
  await app.paste("label:Background color", { text: "#123456" });
  await app.waitUntil(() => appearance().customTheme?.light.background === "#123456");
  // Invalid values are reported and never committed.
  await app.type("label:Background color", "nope");
  await app.waitUntil(() => app.texts().includes("That is not a color."));
  expect(appearance().customTheme?.light.background).toBe("#123456");
  // Each scheme edits its own tokens.
  await app.press("label:Dark Theme colors");
  await app.clear("label:Background color");
  await app.paste("label:Background color", { text: "#0a0a0a" });
  await app.waitUntil(() => appearance().customTheme?.dark.background === "#0a0a0a");
  expect(appearance().customTheme?.light.background).toBe("#123456");
  // Resetting clears the current scheme only.
  await app.press("label:Reset Background color");
  await app.waitUntil(() => appearance().customTheme?.dark.background === undefined);
  expect(appearance().customTheme?.light.background).toBe("#123456");
});

test("custom themes: parse, import errors and export round-trip", async () => {
  const T = await import("./src/theme");
  const valid = { light: { background: "#101010" }, dark: { background: "#202020" } };
  expect(T.parseCustomTheme(valid)).toEqual(valid);
  // Unknown token names are dropped, and a side without colors is invalid.
  expect(T.parseCustomTheme({ light: { nope: "#fff" }, dark: { background: "#000" } })).toBeNull();
  expect(T.parseCustomTheme({ light: valid.light })).toBeNull();
  expect(T.parseCustomTheme(null)).toBeNull();
  expect(T.parseThemeImport("not json")).toEqual({ error: "json" });
  expect(T.parseThemeImport(JSON.stringify({ light: {} }))).toEqual({ error: "shape" });
  const imported = T.parseThemeImport(JSON.stringify(valid));
  expect("palette" in imported && imported.palette).toEqual(valid);
  const exported = JSON.parse(T.exportThemeJson({ ...T.DEFAULT_APPEARANCE })) as {
    light: Record<string, string>;
    dark: Record<string, string>;
  };
  expect(exported.light.background).toBeTruthy();
  expect(T.parseCustomTheme(exported)).not.toBeNull();
});

test("appearance: import a theme applies it and remove restores the default", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const appearance = () =>
    JSON.parse(app.storage()["t1code-nsh.appearance.v1"] ?? "{}") as {
      themeId?: string;
      customTheme?: unknown;
    };
  await app.press("Settings");
  await app.waitUntil(() => app.texts().includes("Themes"));
  await app.press("label:Import theme…");
  await app.waitUntil(() => app.texts().includes("Import a theme"));
  await app.paste("label:Theme JSON", {
    text: JSON.stringify({ light: { background: "#101010" }, dark: { background: "#202020" } }),
  });
  await app.press("label:Apply theme");
  await app.waitUntil(() => appearance().themeId === "custom");
  expect(appearance().customTheme).toEqual({
    light: { background: "#101010" },
    dark: { background: "#202020" },
  });
  await app.waitUntil(() => app.texts().includes("Custom theme"));
  await app.press("label:Remove custom theme");
  await app.waitUntil(() => appearance().themeId === "default");
  expect(appearance().customTheme).toBeNull();
});

test("resource history: ring buffer, percents and snapshot mapping", async () => {
  const R = await import("./src/resourceHistory");
  const sample = (at: number) => ({
    at,
    cpuPercent: 10,
    memoryUsedBytes: 1,
    memoryTotalBytes: 2,
    diskFreeBytes: 3,
    diskTotalBytes: 4,
  });
  expect(R.pushResourceSample([], sample(1), 3).map((s) => s.at)).toEqual([1]);
  expect(
    R.pushResourceSample([sample(1), sample(2), sample(3)], sample(4), 3).map((s) => s.at),
  ).toEqual([2, 3, 4]);
  expect(R.usedPercentOf(1, 4)).toBe(25);
  expect(R.usedPercentOf(null, 4)).toBeNull();
  expect(R.usedPercentOf(1, 0)).toBeNull();
  const mapped = R.sampleFromLoad(
    {
      cpuUtilization: 0.42,
      totalMemoryBytes: 100,
      availableMemoryBytes: 40,
      diskFreeBytes: 30,
      diskTotalBytes: 90,
    },
    1234,
  );
  expect(mapped).toMatchObject({
    at: 1234,
    cpuPercent: 42,
    memoryUsedBytes: 60,
    memoryTotalBytes: 100,
    diskFreeBytes: 30,
    diskTotalBytes: 90,
  });
  expect(R.sampleFromLoad(null, 7).cpuPercent).toBeNull();
});

test("diagnostics page takes resource samples", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Maintenance");
  await app.waitUntil(() => app.texts().includes("View diagnostics"));
  await app.press("label:View diagnostics");
  await app.waitUntil(() => app.texts().includes("Resource history"));
  await app.press("label:Take a sample");
  await app.waitUntil(() => !app.texts().includes("No samples yet."));
  await app.waitUntil(() => app.texts().some((x) => x.startsWith("CPU ")));
});

test("usage page shows its skeleton while the scan runs", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Usage");
  await app.waitUntil(() => app.layout("id:usage-skeleton") !== null);
  await app.waitUntil(() => app.layout("id:usage-skeleton") === null, { timeout: 15000 });
});

test("terminal shortcuts act while the drawer has the focus", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Toggle terminal drawer");
  await app.waitUntil(() => app.layout("id:terminal-pane >> nth=0") !== null);
  // Focus the terminal, then the terminal-scoped shortcuts split and close.
  await app.press("id:terminal-pane >> nth=0");
  await app.wait(200);
  await app.keyboard.press("mod+shift+d");
  await app.waitUntil(() => app.texts().includes("Terminal 2"));
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Close terminal")));
});

test("terminal split panes resize from the divider", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Toggle terminal drawer");
  await app.waitUntil(() => app.texts().includes("Resize terminal pane") === false);
  await app.press("label:Split Terminal Horizontally");
  await app.waitUntil(() => app.layout("label:Resize terminal pane") !== null);
  // Let the split settle so the divider is where the drag lands.
  await new Promise((r) => setTimeout(r, 300));
  const first = () => app.layout("id:terminal-pane >> nth=0")?.width ?? 0;
  const before = first();
  expect(before).toBeGreaterThan(0);
  await app.drag("label:Resize terminal pane", { x: 90, y: 0 });
  await app.waitUntil(() => first() > before + 4);
  // The split keeps the dragged fractions (stored in the active group).
  await app.waitUntil(() => {
    const raw = app.storage()["t1code-nsh.terminal-panes.v1"] ?? "";
    const panes = JSON.parse(raw) as Record<
      string,
      { groups?: { sizes?: number[] }[] }
    >;
    const group = Object.values(panes)[0]?.groups?.[0];
    return Boolean(group?.sizes && group.sizes[0] !== group.sizes[1]);
  });
});

test("keybinding overrides: parse, keystroke composition, reserved keys", async () => {
  const K = await import("./src/keybindings");
  expect(K.parseKeybindingOverrides(null)).toEqual({});
  expect(K.parseKeybindingOverrides("not json")).toEqual({});
  expect(
    K.parseKeybindingOverrides(
      JSON.stringify({ "sidebar.toggle": "mod+shift+y", "unknown.command": "mod+x" }),
    ),
  ).toEqual({ "sidebar.toggle": "mod+shift+y" });
  const keystroke = (key: string, mods: Partial<Record<"control" | "alt" | "shift" | "platform", boolean>>) =>
    K.keystrokeFromEvent({
      key,
      modifiers: { control: false, alt: false, shift: false, platform: false, ...mods },
    });
  expect(keystroke("b", { platform: true })).toBe("mod+b");
  expect(keystroke("B", { platform: true, shift: true })).toBe("mod+shift+b");
  expect(keystroke("Enter", {})).toBe("enter");
  expect(keystroke("Shift", { shift: true })).toBeNull();
  expect(K.isReservedKeystroke("mod+q")).toBe(true);
  expect(K.isReservedKeystroke("mod+b")).toBe(false);
});

test("keybinding overrides: recording a key rebinds the app shortcut", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const overrides = () =>
    JSON.parse(app.storage()["t1code-nsh.keybinding-overrides.v1"] ?? "{}") as Record<
      string,
      string
    >;
  await app.waitUntil(() => app.texts().includes("Bots"));
  await app.press("Settings");
  await app.press("Keybindings");
  await app.waitUntil(() => app.texts().includes("Sidebar: Toggle"));
  await app.press("label:Change shortcut for Sidebar: Toggle");
  await app.waitUntil(() => app.texts().includes("Choose the new shortcut"));
  // Command + Shift + Y, chosen from the shortcut picker.
  await app.press("label:Shift");
  await app.press("label:Key");
  await app.press("h");
  await app.press("label:Save shortcut");
  await app.waitUntil(() => overrides()["sidebar.toggle"] === "mod+shift+h");
  // The dialog closes; the chosen key toggles the sidebar, the default no longer does.
  await app.waitUntil(() => !app.texts().includes("Choose the new shortcut"));
  await app.press("label:Close settings");
  await app.waitUntil(() => app.texts().includes("Bots"));
  await app.keyboard.press("mod+shift+h");
  await app.waitUntil(() => !app.texts().includes("Bots"));
  await app.keyboard.press("mod+b");
  await app.waitUntil(() => !app.texts().includes("Bots"));
  await app.keyboard.press("mod+shift+h");
  await app.waitUntil(() => app.texts().includes("Bots"));
});

test("thread details card: right-click opens the items list", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  await app.waitUntil(() => app.texts().includes("Current checkout"));
  await app.rightClick("text:Current checkout");
  await app.waitUntil(() => (app.menu() ?? []).length > 0);
  const labels = (app.menu() ?? []).map((entry) => entry.label);
  expect(labels).toContain("Environment and worktree");
  expect(labels).toContain("Open in editor");
  expect(labels).toContain("Reset to default");
});

test("diff file tree: the resize handle changes its width", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.press("Diff");
  await app.waitUntil(() => app.texts().includes("Uncommitted"));
  await new Promise((r) => setTimeout(r, 400));
  await app.press("label:Show file tree");
  await app.waitUntil(() => (app.layout("id:diff-file-tree")?.width ?? 0) > 0);
  const before = app.layout("id:diff-file-tree")?.width ?? 0;
  await app.drag("label:Resize file tree", { x: -60, y: 0 }, { hold: 200 });
  await app.waitUntil(
    () => (app.layout("id:diff-file-tree")?.width ?? 0) > before + 20,
  );
});

test("bulk selection: a row action applies to every selected thread", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  const stored = (id: string) =>
    (JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? []).find(
      (t: { id: string }) => t.id === id,
    );
  await app.waitUntil(() => app.texts().includes("Fix sidebar thread grouping"));
  const row = "id:sidebar-thread-t-fix-sidebar";
  await app.keyboard.down("mod");
  await app.press(row);
  await app.keyboard.up("mod");
  await app.wait(200);
  // Cmd-click does not open the thread: the first one stays selected.
  expect(app.texts().includes("Rewrite t1-code desktop in nsh")).toBe(true);
  await app.rightClick(row);
  await app.waitUntil(() => app.texts().includes("Archive thread"));
  await app.press("Archive thread");
  await app.waitUntil(() => stored("t-fix-sidebar")?.archived === true);
  // The open thread came with the first Cmd-click, so it archived too.
  await app.waitUntil(() => stored("t-desktop-rewrite")?.archived === true);
});

test("thread group menu: snooze group applies a preset to every member", async () => {
  const A = await import("./src/agent");
  const firstPreset = A.resolveSnoozePresets(undefined, Date.now())[0]!;
  const grouped = (id: string, title: string) => ({
    id,
    projectId: "p-t1code",
    title,
    status: "idle",
    createdAt: Date.now() - 60000,
    updatedAt: "now",
    branch: "main",
    model: "opencode (demo)",
    group: { id: "g-1", name: "Release" },
    messages: [{ id: id + "-m", role: "user", text: "hi", createdAt: 1700000000000 }],
  });
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [grouped("t-g1", "First group thread"), grouped("t-g2", "Second group thread")],
        selectedId: "t-g1",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Release"));
  await app.press("label:Group actions for Release");
  await app.waitUntil(() => app.texts().includes("Snooze group"));
  await app.press("Snooze group");
  await app.waitUntil(() => app.texts().includes(firstPreset.label));
  await app.press(firstPreset.label);
  await app.waitUntil(() => {
    const raw = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}") as {
      threads?: { id: string; snoozedUntil?: number }[];
    };
    const list = raw.threads ?? [];
    return list.every((th) => (th.snoozedUntil ?? 0) > Date.now());
  });
});

test("worktree cleanup mode: inherit/off/custom switches the rule rows", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Worktrees");
  await app.waitUntil(() => app.texts().includes("Automatic worktree cleanup"));
  expect(app.texts()).toContain("Delete worktrees with deleted threads");
  await app.press("label:Automatic worktree cleanup");
  await app.press("Off");
  await app.waitUntil(
    () => !app.texts().includes("Delete worktrees with deleted threads"),
  );
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.worktree-settings.v1"] ?? "").includes('"cleanupMode":"off"'),
  );
  await app.press("label:Automatic worktree cleanup");
  await app.press("Custom");
  await app.waitUntil(() => app.texts().includes("Delete worktrees with deleted threads"));
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.worktree-settings.v1"] ?? "").includes('"cleanupMode":"custom"'),
  );
});

test("settings scope notice: an environment-wide page names the scope and offers all projects", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Threads");
  await app.waitUntil(() => app.texts().includes("Applying settings for"));
  // Narrow the scope to one project, then open an environment-wide page.
  await app.press("label:Project: All projects");
  await app.press("label:t1-code");
  await app.press("Providers");
  await app.waitUntil(() =>
    app.texts().includes("This page applies to the whole environment, not a single project."),
  );
  await app.press("label:Apply to all projects");
  await app.waitUntil(
    () => !app.texts().includes("This page applies to the whole environment, not a single project."),
  );
});

test("archived page is a virtualized list with an empty state", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Archive");
  await app.waitUntil(() => app.texts().includes("No archived threads"));
  expect(app.layout("id:archived-threads")).toBeTruthy();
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
  const archivedId = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads?.find((t: any) => t.archived)?.id;
  await app.press("id:unarchive-" + archivedId);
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
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  await app.press("Toggle thread details");
  await app.waitUntil(() => !app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  // Another thread has its own visibility (default visible); returning to
  // the first thread restores its hidden state.
  await app.press("Fix sidebar thread grouping");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  await app.press("Rewrite t1-code desktop in nsh");
  await app.waitUntil(() => !app.texts().some((t) => t.startsWith("Open in ")), {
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

test("new thread workspace selector switches to worktree and send degrades gracefully", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  // The strip's workspace selector (original BranchToolbarEnvModeSelector)
  // switches the draft to a new worktree.
  await app.waitUntil(() => app.texts().includes("Current checkout"));
  await app.press("label:Workspace");
  await app.waitUntil(() => app.texts().some((x) => x === "New worktree"));
  await app.press("New worktree");
  await app.waitUntil(() => app.texts().some((x) => x === "New worktree"));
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
  // The env mode lands on the persisted record once the send promotes the draft.
  await app.waitUntil(() =>
    (app.storage()[STORAGE_KEY] ?? "").includes('"envMode":"worktree"'),
  );
});

test("composer strip: workspace, branch and permission selectors", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().includes("Current checkout"));
  // Workspace menu lists both modes; the trigger names the local checkout.
  await app.press("label:Workspace");
  await app.waitUntil(() => app.texts().some((x) => x === "New worktree"));
  await app.keyboard.press("Escape");
  // Permission menu names the current mode and describes it; picking
  // Supervised closes the menu and relabels the trigger.
  await app.waitUntil(() => app.texts().includes("Full access"));
  await app.press("label:Permissions: Full access");
  await app.waitUntil(() =>
    app.texts().some((x) => x === "Allow commands and edits without prompts."),
  );
  await app.press("label:Supervised");
  await app.waitUntil(() => app.texts().some((x) => x === "Supervised"));
  // Branch menu opens its search field (loading or its error/headless list).
  // Close the details card first so its branch row is not a second match.
  await app.press("Toggle thread details");
  await app.press("label:Branch: main");
  await app.waitUntil(() => app.count("label:Search branches") >= 1);
  await app.keyboard.press("Escape");
});

test("new thread stays a draft until the first message is sent", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.press("New thread");
  // With more than one project open, chat.new first shows the project
  // picker (original new-thread-in page): current project marked, a
  // "No project" row, then Enter takes the preferred project.
  await app.waitUntil(() => app.texts().includes("Projects"));
  expect(app.texts().some((x) => x === "No project")).toBe(true);
  expect(app.texts().some((x) => x.includes("Current · Local"))).toBe(true);
  await app.keyboard.press("Enter");
  // The draft opens in the main pane without a sidebar record or a
  // persisted thread (original DraftThreadState before promotion).
  await app.waitUntil(() => app.texts().some((x) => x.includes("What should we build in")));
  // Only the chat header names it; no sidebar row yet.
  expect(app.texts().filter((x) => x === "Untitled thread").length).toBe(1);
  expect((app.storage()[STORAGE_KEY] ?? "").includes("Untitled thread")).toBe(false);
  // Typed content lists the draft row with its preview (SidebarDraftBlock).
  await app.type(
    "Ask anything. @ files, $ skills, / commands",
    "Draft preview sentence here",
  );
  await app.waitUntil(() => app.texts().some((x) => x === "Draft preview sentence here"));
  expect((app.storage()[STORAGE_KEY] ?? "").includes('"title":"Draft preview sentence here"')).toBe(false);
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
  await app.waitUntil(() =>
    (JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? []).some(
      (t: { title: string; draft?: boolean }) =>
        t.title === "Draft preview sentence here" && !t.draft,
    ),
  );
  // Picking "No project" starts a scratch draft instead.
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.press("No project");
  await app.waitUntil(() => app.texts().some((x) => x === "What should we work on?"));
  await app.type("Ask anything. @ files, $ skills, / commands", "Scratch hello");
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
  await app.waitUntil(() =>
    (JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? []).some(
      (t: { title?: string; projectId?: string }) => t.projectId === "__scratch__",
    ),
  );
});

test("sidebar title goes home to the most recent project, bypassing the picker", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  // Original: the title is a Link to "/" — the index landing opens a draft
  // in the most recently active project (seed list ends in t1-code), never
  // the project picker, regardless of the sidebar scope.
  await app.press("label:T3 Code home");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("What should we build in t1-code?")),
  );
  expect(app.texts().includes("Projects")).toBe(false);
});

test("new thread reopens the project's empty draft", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const selId = () =>
    (JSON.parse(app.storage()[STORAGE_KEY] ?? "{}") as { selectedId?: string }).selectedId;
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().includes("Current checkout"));
  const firstId = selId();
  expect(firstId).toBeTruthy();
  // Switch the open draft to a worktree, then New again: the already-open
  // empty draft is kept as-is (same id, workspace untouched).
  await app.press("label:Workspace");
  await app.press("New worktree");
  await app.waitUntil(() => app.texts().some((x) => x === "New worktree"));
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().some((x) => x === "New worktree"));
  expect(selId()).toBe(firstId);
  // From another thread, New reopens the same empty draft but resets its
  // workspace context to the project default (local checkout).
  await app.press("Rewrite t1-code desktop in nsh");
  await app.waitUntil(() => selId() !== firstId);
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => selId() === firstId);
  await app.waitUntil(() => app.texts().filter((x) => x === "Current checkout").length >= 2);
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
  await app.paste("label:Search or enter URL", { text: "127.0.0.1:9" });
  await app.keyboard.press("enter");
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
  expect(json[0].transport).toEqual({ type: "stdio", command: "npx", args: ["-y", "srv"], env: [{ name: "K", value: "", sensitive: true }] });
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
  const insecure = gatewayLikeOf("c", http("http://203.0.113.9/mcp") as never, true);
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
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const seeded = {
    id: "task-seed-1",
    title: "Nightly check",
    prompt: "summarize changes",
    enabled: true,
    schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [1, 2, 3, 4, 5] },
    projectId: "t1code-nsh",
    threadId: null,
    threadMode: "new_thread",
    envMode: "worktree",
    model: { providerID: "opencode", modelID: "m1", label: "Model One" },
    permissionMode: null,
    createdAt: 1765000000000,
    updatedAt: 1765000000000,
    nextRunAt: 1765100000000,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "opencode",
            name: "OpenCode",
            models: [{ id: "m1", label: "Model One" }],
          },
        ],
      }),
      [SCHEDULED_TASKS_KEY]: JSON.stringify({ tasks: [seeded], runs: [] }),
    },
  });
  await app.press("Settings");
  await app.press("Scheduled tasks");
  await app.waitUntil(() => app.texts().includes("summarize changes"));
  expect(app.texts().some((x) => x.includes("Weekdays at"))).toBe(true);
  // Create without a model is incomplete (original validation).
  await app.press("New task");
  await app.waitUntil(() => app.texts().includes("At a time"));
  await app.type("label:Name", "Other task");
  await app.type("label:Prompt", "do a thing");
  await app.press("Create task");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Scheduled task is incomplete")),
  );
  await app.press("Cancel");
  // Edit the seeded task and save (model already set).
  await app.press("label:Actions for Nightly check");
  await app.press("Edit");
  await app.waitUntil(() => app.texts().includes("Edit task"));
  await app.press("Save task");
  await app.waitUntil(() => !app.texts().includes("Edit task"));
  await app.press("label:Actions for Nightly check");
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
  await app.waitUntil(() => app.texts().includes("Capture sound"));
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("Homepage"));
  // app.type loses characters after the first against controlled
  // inputs in this harness; paste delivers the full text at once.
  await app.paste("label:Homepage", { text: "https://example.com" });
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes("https://example.com"),
  );
});

test("labs page: boring subrow, workflows gate, simlock and guest toggles persist", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Labs");
  await app.waitUntil(() => app.texts().includes("Boring sidebar (group by project)"));
  expect(app.texts()).not.toContain("Skipped runs kept");
  expect(app.texts()).not.toContain("Two-line folder rows");
  await app.press("Boring sidebar (group by project)");
  await app.waitUntil(() => app.texts().includes("Two-line folder rows"));
  await app.press("Workflows");
  await app.waitUntil(() => app.texts().includes("Skipped runs kept"));
  await app.press("Simlock device hosts");
  await app.waitUntil(() =>
    (app.storage()[LABS_SETTINGS_KEY] ?? "").includes('"simlockDeviceHostsEnabled":true'),
  );
  await app.press("Guest links");
  await app.waitUntil(() =>
    (app.storage()[LABS_SETTINGS_KEY] ?? "").includes('"guestSharingEnabled":true'),
  );
});

test("maintenance page: resets, background profile, retention persist", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [THREAD_DEFAULTS_KEY]: JSON.stringify({
        checkProviderUpdates: false,
        keepAwake: false,
        backgroundActivityProfile: "performance",
        storageLogsAfterDays: 30,
      }),
    },
  });
  await app.press("Settings");
  await app.press("Maintenance");
  await app.waitUntil(() => app.texts().includes("Background activity"));
  await app.press("Reset provider update checks to default");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"checkProviderUpdates":true'),
  );
  await app.press("Reset keep awake while agents work to default");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"keepAwake":true'),
  );
  await app.press("Background activity profile");
  await app.press("Battery saver");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"backgroundActivityProfile":"battery-saver"'),
  );
  await app.press("Reset background activity to default");
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"backgroundActivityProfile":"balanced"'),
  );
  await app.paste("label:Delete old rotated logs", { text: "0" });
  await app.waitUntil(() =>
    (app.storage()[THREAD_DEFAULTS_KEY] ?? "").includes('"storageLogsAfterDays":300'),
  );
});

test("diagnostics page renders live processes empty state headless", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Maintenance");
  await app.waitUntil(() => app.texts().includes("View diagnostics"));
  await app.press("View diagnostics");
  await app.waitUntil(() => app.texts().includes("Live Processes"));
  await app.waitUntil(() => app.texts().includes("No live descendant processes found."));
  await app.waitUntil(() => app.texts().includes("Storage"));
});

test("about page shows version and legal rows", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("About");
  await app.waitUntil(() => app.texts().includes("Current version of the application."));
  await app.waitUntil(() => app.texts().includes("Privacy policy"));
  await app.waitUntil(() => app.texts().includes("Open source licenses"));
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

test("bots mentioned/delegated contexts, icon, workspace gate and delivery dedupe", async () => {
  const B = await import("./src/bots");
  const rec = (slug: string, title: string, over: Record<string, unknown> = {}) =>
    ({
      slug,
      title,
      purpose: "Purpose of " + title,
      template: "general",
      workspaceRoot: "/data/bots/" + slug,
      homeThreadId: null,
      soul: "Soul of " + title,
      memory: "Memory of " + title,
      memoryFiles: [{ relativePath: "notes.md", content: "n" }],
      model: null,
      maxSoulBytes: 8192,
      maxMemoryBytes: 8192,
      createdAt: 1,
      updatedAt: 1,
      ...over,
    }) as never;
  const ada = rec("ada", "Ada") as never;
  const longSoul = "x".repeat(6000);
  const mentioned = B.buildMentionedBotContextBlock({
    projectId: "p1",
    slug: "ada",
    title: "Ada",
    purpose: "Reviews",
    workspaceRoot: "/data/bots/ada",
    soul: longSoul,
    memory: "mem",
    memoryFiles: [],
  });
  expect(mentioned).toContain('<mentioned_bot project_id="p1" slug="ada" title="Ada" workspace_root="/data/bots/ada">');
  expect(mentioned).toContain("Available archive files in bot workspace:");
  expect(mentioned).toContain("[SOUL.md truncated at byte limit;");
  expect(mentioned.length).toBeLessThan(6000);
  expect(mentioned).toContain("delegate_task");
  expect(mentioned).toContain('botProjectId: "p1"');
  const stub = B.buildMentionedBotStubBlock({
    projectId: "p1",
    slug: "ada",
    title: "Ada",
    workspaceRoot: "/data/bots/ada",
    reason: "already_provided",
  });
  expect(stub).toContain('unchanged="true"');
  expect(stub).toContain("were already provided earlier in this session");
  const stub2 = B.buildMentionedBotStubBlock({
    projectId: "p1",
    slug: "ada",
    title: "Ada",
    workspaceRoot: "/data/bots/ada",
    reason: "budget_exceeded",
  });
  expect(stub2).toContain('budget_exceeded="true"');
  const delegated = B.buildDelegatedBotContextBlock({
    projectId: "p1",
    slug: "ada",
    title: "Ada",
    purpose: "Reviews",
    workspaceRoot: "/data/bots/ada",
    soul: "s",
    memory: "m",
    memoryFiles: [],
  });
  expect(delegated).toContain("<bot_delegation_protocol>");
  expect(delegated).toContain("delegated to work inside the parent project's checkout");
  expect(delegated).toContain("Available archive files in bot workspace:");
  const icon = B.botIconSvg("Ada Lovelace");
  expect(icon).toContain(">AL</text>");
  expect(icon).toContain('font-size="24"');
  expect(B.botIconSvg("Ada Lovelace")).toBe(icon);
  expect(B.botIconSvg("Ada")).toContain('font-size="30"');
  expect(B.isDirectBotWorkspace("/data/bots/ada", "/data/bots")).toBe(true);
  expect(B.isDirectBotWorkspace("/data/bots/ada/", "/data/bots")).toBe(true);
  expect(B.isDirectBotWorkspace("/data/bots", "/data/bots")).toBe(false);
  expect(B.isDirectBotWorkspace("/data/bots/ada/sub", "/data/bots")).toBe(false);
  expect(B.isDirectBotWorkspace("/elsewhere/ada", "/data/bots")).toBe(false);
  const bots = [
    { slug: "bot", title: "Bot" },
    { slug: "bot-pro", title: "Bot Pro" },
    { slug: "ada", title: "Ada" },
  ];
  expect(B.findBotMentions("ask @Bot Pro about @Ada", bots).map((b) => b.slug)).toEqual([
    "bot-pro",
    "ada",
  ]);
  expect(B.findBotMentions("mail me@Bot please", bots)).toEqual([]);
  expect(B.findBotMentions("@Ada @Ada again", bots).map((b) => b.slug)).toEqual(["ada"]);
  const plan1 = B.planBotDelivery({
    turnBot: ada,
    text: "hi @Ada",
    bots: [ada],
    deliveredTurnHash: null,
    deliveredMentionHashes: {},
    currentProjectId: "p1",
  });
  expect(plan1.context).toContain("<bot_memory_protocol>");
  expect(plan1.turnHash).not.toBe(null);
  const plan2 = B.planBotDelivery({
    turnBot: ada,
    text: "hi @Ada",
    bots: [ada],
    deliveredTurnHash: plan1.turnHash,
    deliveredMentionHashes: plan1.mentionHashes,
    currentProjectId: "p1",
  });
  expect(plan2.context).toBe("");
  const grace = rec("grace", "Grace");
  const plan3 = B.planBotDelivery({
    turnBot: null,
    text: "ask @Grace please",
    bots: [grace],
    deliveredTurnHash: null,
    deliveredMentionHashes: {},
    currentProjectId: "p1",
  });
  expect(plan3.context).toContain("<mentioned_bot ");
  expect(plan3.context).not.toContain('unchanged="true"');
  const plan4 = B.planBotDelivery({
    turnBot: null,
    text: "ask @Grace please",
    bots: [grace],
    deliveredTurnHash: null,
    deliveredMentionHashes: plan3.mentionHashes,
    currentProjectId: "p1",
  });
  expect(plan4.context).toContain('unchanged="true"');
  const changed = rec("grace", "Grace", { soul: "New soul" });
  const plan5 = B.planBotDelivery({
    turnBot: null,
    text: "ask @Grace please",
    bots: [changed],
    deliveredTurnHash: null,
    deliveredMentionHashes: plan3.mentionHashes,
    currentProjectId: "p1",
  });
  expect(plan5.context).not.toContain('unchanged="true"');
  const many = ["B1", "B2", "B3", "B4", "B5", "B6"].map((t) => rec(t.toLowerCase(), t));
  const plan6 = B.planBotDelivery({
    turnBot: null,
    text: "@B1 @B2 @B3 @B4 @B5 @B6",
    bots: many,
    deliveredTurnHash: null,
    deliveredMentionHashes: {},
    currentProjectId: "p1",
  });
  expect(plan6.context.split("<mentioned_bot ").length - 1).toBe(5);
});

test("bots: composer @ menu offers bots and inserts the mention token", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [BOTS_KEY]: JSON.stringify([
        {
          slug: "zzbot-prime",
          title: "Zzbot Prime",
          purpose: "QA",
          template: "general",
          workspaceRoot: "/tmp/zzbot-prime",
          homeThreadId: null,
          soul: "Soul",
          memory: "Memory",
          memoryFiles: [],
          model: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ]),
    },
  });
  await app.type("Ask anything. @ files, $ skills, / commands", "ask @Zzbot");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Zzbot Prime")));
  await app.press("label:Zzbot Prime >> nth=0");
  await app.waitUntil(() =>
    (app.value("id:composer-input") ?? "").includes("@Zzbot Prime"),
  );
});

test("kubai icons: catalog, filtering, painted URIs and bot defaults", async () => {
  const K = await import("./src/kubaiIcons");
  const P = await import("./src/persistence");
  expect(K.KUBAI_ICON_ENTRIES.length).toBe(51);
  expect(K.filterKubaiIconNames("").length).toBe(51);
  expect(K.filterKubaiIconNames("bot").includes("bot-sparkle")).toBe(true);
  expect(K.filterKubaiIconNames("robot").includes("bot-heart")).toBe(true);
  expect(K.filterKubaiIconNames("mars").length).toBe(0);
  const uri = K.kubaiIconUri("bot", "#ef4444") ?? "";
  expect(uri.startsWith("data:image/svg+xml")).toBe(true);
  const svg = decodeURIComponent(uri.split(",")[1] ?? "");
  expect(svg.includes("#ef4444")).toBe(true);
  expect(svg.includes("currentColor")).toBe(false);
  expect(svg.includes("__K__")).toBe(false);
  expect(svg.includes("color-mix")).toBe(false);
  expect(K.kubaiIconUri("nope", "#000")).toBe(null);
  // Every catalog icon paints without unresolved package vars.
  for (const entry of K.KUBAI_ICON_ENTRIES) {
    const painted = decodeURIComponent(
      (K.kubaiIconUri(entry.name, "#ef4444") ?? "").split(",")[1] ?? "",
    );
    const problem = painted.includes("color-mix(")
      ? ":color-mix"
      : painted.includes("var(")
        ? ":var"
        : painted.includes("currentColor")
          ? ":currentColor"
          : painted.length < 100
            ? ":empty"
            : "";
    expect(entry.name + problem).toBe(entry.name);
  }
  // An unknown icon still renders the default bot.
  const fallback = decodeURIComponent(K.botIconUri("nope", "rose").split(",")[1] ?? "");
  expect(fallback.includes("#f43f5e")).toBe(true);
  const bots = P.parseBots(
    JSON.stringify([
      { slug: "a", title: "A", icon: "rocket", iconColor: "rose" },
      { slug: "b", title: "B", iconColor: "nope" },
    ]),
  );
  expect(bots[0]?.icon).toBe("rocket");
  expect(bots[0]?.iconColor).toBe("rose");
  expect(bots[1]?.icon).toBe("bot");
  expect(bots[1]?.iconColor).toBe("gray");
});

test("bots UI: the create dialog picks a Kubai icon and colour", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const storedBots = () => JSON.parse(app.storage()[BOTS_KEY] ?? "[]");
  await app.press("Settings");
  await app.press("Bots >> nth=2");
  await app.press("New bot >> nth=1");
  await app.waitUntil(() => app.texts().includes("Template"));
  await app.paste("label:Name", { text: "Rocket Bot" });
  await app.paste("label:Search icons", { text: "rocket" });
  await app.press("label:rocket");
  await app.press("label:rose");
  await app.press("Create bot");
  await app.waitUntil(() =>
    (app.storage()[BOTS_KEY] ?? "").includes('"slug":"rocket-bot"'),
  );
  expect(storedBots()[0]?.icon).toBe("rocket");
  expect(storedBots()[0]?.iconColor).toBe("rose");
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
  // Creation opens the bot home chat (original behavior); reopen Bots.
  await app.press("Settings");
  await app.press("Bots >> nth=2");
  await app.waitUntil(() => app.texts().includes("Ada Lovelace"));
  await app.press("Persona & memory");
  await app.waitUntil(() => app.texts().includes("SOUL.md"));
  await app.paste("label:SOUL.md content", { text: "# Ada Lovelace\n\nEdited soul line." });
  await app.press("Save");
  await app.waitUntil(() => (storedBots()[0]?.soul ?? "").includes("Edited soul line."));
  expect(storedBots()[0].template).toBe("general");
  expect(storedBots()[0].memoryFiles.length).toBe(1);
  await app.press("Home chat");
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
  await app.press("label:Delete Ada Lovelace");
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
  await app.press("Add provider >> nth=1");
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
  await app.waitUntil(() => app.texts().includes("Device sources"));
  await app.waitUntil(() => app.texts().includes("Local simulators"));
  await app.press("Add source");
  await app.press("Machine over SSH");
  await app.waitUntil(() => app.texts().includes("SSH target"));
  await app.paste("label:Name", { text: "Build box" });
  await app.paste("label:SSH target", { text: "user@build.local" });
  await app.press("Save host");
  await app.waitUntil(() =>
    (app.storage()[DEVICE_HOSTS_KEY] ?? "").includes('"target":"user@build.local"'),
  );
  await app.waitUntil(() => app.texts().includes("Build box"));
});

test("browser page: resets, agent access, viewport, recordings persist", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [BROWSER_SETTINGS_KEY]: JSON.stringify({
        searchEngine: "brave",
        customSearchUrl: "notaurl",
        defaultZoomFactor: 1.5,
        linkTarget: "app",
        appearance: "dark",
        recordingFrameRate: 60,
      }),
    },
  });
  await app.press("Settings");
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("Agent browser access"));
  await app.press("Reset search engine to default");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"searchEngine":"duckduckgo"'),
  );
  await app.press("Advanced");
  await app.press("Reset default browser zoom to default");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"defaultZoomFactor":1'),
  );
  await app.press("Reset link target to default");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"linkTarget":"system"'),
  );
  await app.press("Advanced");
  await app.press("Reset default browser appearance to default");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"appearance":"system"'),
  );
  await app.press("Reset browser recording frame rate to default");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"recordingFrameRate":30'),
  );
  await app.press("Agent browser access");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"agentBrowserAccess":false'),
  );
  await app.press("Show key presses in recordings");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"recordingShowKeyPresses":true'),
  );
  await app.press("Advanced");
  await app.press("Default browser viewport");
  await app.press("Responsive");
  await app.waitUntil(() =>
    (app.storage()[BROWSER_SETTINGS_KEY] ?? "").includes('"kind":"sized"'),
  );
});

test("devices page: hub switch cascades agent access off", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        enableDeviceSupport: true,
        enableAgentDeviceAccess: true,
      }),
    },
  });
  await app.press("Settings");
  await app.press("Devices");
  await app.waitUntil(() => app.texts().includes("Use devices"));
  await app.press("Device hub");
  await app.waitUntil(() => {
    const raw = app.storage()[GENERAL_STORAGE_KEY] ?? "";
    return raw.includes('"enableDeviceSupport":false') && raw.includes('"enableAgentDeviceAccess":false');
  });
});

test("access page: picker label appears with a saved environment", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: JSON.stringify({
        list: [{ id: "a-box", label: "A", kind: "ssh", target: "u@h1" }],
      }),
    },
  });
  await app.press("Settings");
  await app.press("Sharing & access");
  await app.waitUntil(() => app.texts().includes("Showing access for"));
});

test("connections and access pages render local state", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Environments");
  await app.waitUntil(() => app.texts().includes("Local environment"));
  await app.waitUntil(() => app.texts().some((x) => x.includes("1 machine, no links")));
  await app.press("List");
  await app.waitUntil(() => app.texts().includes("No saved remote environments"));
  await app.press("Sharing & access");
  await app.waitUntil(() => app.texts().includes("Authorized clients"));
  await app.waitUntil(() => app.texts().includes("0 clients"));
  await app.press("Authorized clients");
  await app.waitUntil(() => app.texts().includes("No pairing links or client sessions."));
});

test("serve process tree parse and descendant walk", async () => {
  const { parseServeProcessList, serveProcessTree } = await import("./src/agent");
  const all = parseServeProcessList(
    [
      "  100     1  0.0  0.1  1000 /bin/zsh -c serve",
      "  200   100 12.5  2.0 20480 opencode serve --port 0",
      "  300   200  1.5  0.5  4096 /path/to/worker --flag x",
      "  400     1  0.0  0.1   512 something else",
    ].join("\n"),
  );
  expect(all).toHaveLength(4);
  expect(all[1]!.command).toBe("opencode serve --port 0");
  const tree = serveProcessTree(all, 100);
  expect(tree.map((p) => p.pid)).toEqual([100, 200, 300]);
  expect(serveProcessTree(all, 999)).toEqual([]);
});

test("sidebar collapsed state persists across open", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.sidebar-open.v1": "false",
      "t1code-nsh.sidebar-width.v1": "300",
    },
  });
  // Collapsed on load: only the main-area toggle exists, sidebar header gone.
  await app.press("Toggle sidebar");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.sidebar-open.v1"] ?? "") === "true",
  );
  await app.waitUntil(() => app.texts().includes("Settled"));
});

test("sidebar scope menu: search filter and empty text", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Projects");
  await app.waitUntil(() => app.texts().includes("All projects"));
  await app.paste("label:Search projects", { text: "zzz" });
  await app.waitUntil(() => app.texts().includes("No matching projects."));
});

test("sidebar scope menu: pin button persists override", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Projects");
  await app.waitUntil(() => app.texts().includes("All projects"));
  await app.press("Pin t1-code");
  await app.waitUntil(() =>
    (app.storage()[PROJECT_OVERRIDES_KEY] ?? "").includes('"pinned":true'),
  );
});

test("sidebar provider update pill shows and dismisses", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROVIDER_PROBES_KEY]: JSON.stringify({
        opencode: {
          path: "/usr/local/bin/opencode",
          version: "1.0.0",
          latestVersion: "2.0.0",
          authenticated: true,
          authDetail: null,
          at: 0,
        },
      }),
    },
  });
  await app.waitUntil(() => app.texts().some((x) => x.includes("still needs an update")));
  await app.press("Dismiss provider update notice");
  await app.waitUntil(
    () => !app.texts().some((x) => x.includes("still needs an update")),
  );
});

test("thread context menu: Find is first, before new-thread-on-branch", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900, platform: "macos" });
  await app.rightClick("Rewrite t1-code desktop in nsh >> nth=0");
  await app.waitUntil(() => app.texts().includes("Find in thread"));
  const texts = app.texts();
  expect(texts.indexOf("Find in thread")).toBeLessThan(
    texts.indexOf("New thread on feat/nsh-rewrite"),
  );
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

test("mixed select rows: choosing a value applies to every scoped target", async () => {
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
        "build-box": { threadDefaults: { permissionMode: "supervised" } },
      }),
    },
  });
  const envMap = () => JSON.parse(app.storage()["t1code-nsh.environment-settings.v1"] ?? "{}");
  await app.press("Settings");
  await app.press("Threads");
  await app.waitUntil(() => app.texts().includes("Permissions"));
  // Local default (full) vs Build box (supervised) reads Mixed in the select.
  await app.waitUntil(() => app.texts().includes("Mixed"));
  await app.press("label:Default permissions");
  await app.press("Full access");
  await app.waitUntil(
    () => envMap()["build-box"]?.threadDefaults?.permissionMode !== "supervised",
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
  // The panel's "load the full diff" raises the cap for the same body.
  expect(ws.capDiffText(longDiff, ws.FULL_DIFF_MAX_CHARS)).toBe(longDiff);
  expect(ws.FULL_DIFF_MAX_CHARS).toBeGreaterThan(ws.DIFF_PREVIEW_MAX_CHARS);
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
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), { timeout: 15000 });
  await app.press("Changes");
  await openPanelTab(app);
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
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), { timeout: 15000 });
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
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")));
  await app.press("Changes");
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes("git diff HEAD") || t.includes("Demo patch")),
  );
  await openPanelTab(app);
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
  await app.type("label:Search settings", "timestamp");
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
  await app.waitUntil(() => !app.texts().includes("Show in thread details"));
  await app.press("Close settings");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
});

test("details card density, width scaling and format helpers follow the original", async () => {
  const {
    resolveThreadDetailsCardDensity,
    resolveThreadDetailsCardMode,
    formatContextWindowTokens,
    formatBytes,
    formatDiffCount,
  } = await import("./src/RightPanel");
  expect(resolveThreadDetailsCardDensity(500, { full: 400, compact: 300 })).toBe("full");
  expect(resolveThreadDetailsCardDensity(350, { full: 400, compact: 300 })).toBe("compact");
  expect(resolveThreadDetailsCardDensity(250, { full: 400, compact: 300 })).toBe("essential");
  expect(resolveThreadDetailsCardDensity(100, { full: 0, compact: 0 })).toBe("full");
  // 17.5rem card at interface size 20 = 350px: threshold 350+12+32+48+640.
  expect(resolveThreadDetailsCardMode(1082, 848, 350)).toBe("inline");
  expect(resolveThreadDetailsCardMode(1081, 848, 350)).toBe("popover");
  expect(formatContextWindowTokens(0)).toBe("0");
  expect(formatContextWindowTokens(999)).toBe("999");
  expect(formatContextWindowTokens(1500)).toBe("1.5k");
  expect(formatContextWindowTokens(10000)).toBe("10k");
  expect(formatContextWindowTokens(999499)).toBe("999k");
  expect(formatContextWindowTokens(1500000)).toBe("1.5m");
  expect(formatContextWindowTokens(null)).toBe("0");
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(1024)).toBe("1.00 KB");
  expect(formatBytes(1536)).toBe("1.50 KB");
  expect(formatBytes(1048576)).toBe("1.00 MB");
  expect(formatDiffCount(1234567)).toBe("1,234,567");
  const { parseMachineLoadOutput } = await import("./src/agent");
  const NL = String.fromCharCode(10);
  const snap = parseMachineLoadOutput(
    [
      "CPU usage: 12.34% user, 8.76% sys, 78.90% idle",
      "17179869184" + NL + "10",
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)" +
        NL +
        "Pages free:                               100000." +
        NL +
        "Pages inactive:                          200000." +
        NL +
        "Pages speculative:                        50000.",
      "Filesystem 1K-blocks    Used Available Capacity Mounted on" +
        NL +
        "/dev/disk3s1         1000000  400000    600000      40%    /",
    ].join("---SECTION---"),
  );
  expect(snap !== null).toBe(true);
  expect(Math.abs((snap?.cpuUtilization ?? -1) - 0.211) < 0.001).toBe(true);
  expect(snap?.cpuCount).toBe(10);
  expect(snap?.totalMemoryBytes).toBe(17179869184);
  expect(snap?.availableMemoryBytes).toBe(350000 * 16384);
  expect(snap?.diskTotalBytes).toBe(1024000000);
  expect(snap?.diskUsedBytes).toBe(409600000);
  expect(snap?.diskFreeBytes).toBe(614400000);
  expect(parseMachineLoadOutput("hello")).toBe(null);
});

test("details card open-in follows the preferred editor", async () => {
  const { LAST_EDITOR_STORAGE_KEY } = await import("./src/persistence");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [LAST_EDITOR_STORAGE_KEY]: "zed" },
  });
  await app.waitUntil(() => app.texts().includes("Open in Zed"), { timeout: 15000 });
  await app.press("label:Choose editor");
  await app.press("Cursor");
  await app.waitUntil(() => app.storage()[LAST_EDITOR_STORAGE_KEY] === "cursor");
  await app.waitUntil(() => app.texts().includes("Open in Cursor"));
});

test("details card environment row locks after messages and switches mode before", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Current checkout"), { timeout: 15000 });
  await app.press("label:Run context: Current checkout");
  await new Promise((r) => setTimeout(r, 400));
  expect(app.texts().includes("New worktree")).toBe(false);
});

test("details card environment row switches a fresh thread to a new worktree", async () => {
  const thread = {
    id: "t-empty",
    title: "Fresh thread",
    projectId: "p-lab2",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [],
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-lab2", name: "Lab2", path: "~/lab2" }],
      }),
      [STORAGE_KEY]: JSON.stringify({ threads: [thread], selectedId: "t-empty", sessions: {} }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Current checkout"), { timeout: 15000 });
  await app.press("label:Run context: Current checkout");
  await app.press("New worktree");
  await app.waitUntil(() =>
    (app.storage()[STORAGE_KEY] ?? "").includes('"envMode":"worktree"'),
  );
  await app.waitUntil(() => app.texts().includes("New worktree"));
});

test("details card automations block toggles and runs the bound task", async () => {
  const now = Date.now();
  const task = {
    id: "task-nightly",
    title: "Nightly cleanup",
    prompt: "clean up",
    enabled: true,
    schedule: { type: "interval", everyMs: 1800000 },
    projectId: "p-nsh",
    threadId: "t-desktop-rewrite",
    threadMode: "continue",
    envMode: "local",
    model: null,
    permissionMode: null,
    createdAt: now - 1000,
    updatedAt: now - 1000,
    nextRunAt: now + 3600000,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [SCHEDULED_TASKS_KEY]: JSON.stringify({ tasks: [task], runs: [] }) },
  });
  await app.waitUntil(() => app.texts().includes("Automations"), { timeout: 15000 });
  await app.waitUntil(() => app.texts().includes("Nightly cleanup"));
  await app.press("label:Pause Nightly cleanup");
  await app.waitUntil(() =>
    (app.storage()[SCHEDULED_TASKS_KEY] ?? "").includes('"enabled":false'),
  );
  await app.press("label:Run Nightly cleanup now");
  await app.waitUntil(() =>
    (app.storage()[SCHEDULED_TASKS_KEY] ?? "").includes('"runCount":1'),
  );
});

test("details card context row renders usage against the catalog window", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const thread = {
    id: "t-ctx",
    title: "Context thread",
    projectId: "p-lab2",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [{ id: "m1", role: "user", text: "hi" }],
    lastUsage: { input: 50000, output: 10000, cacheRead: 20000, cacheWrite: 0 },
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-lab2", name: "Lab2", path: "~/lab2" }],
      }),
      [STORAGE_KEY]: JSON.stringify({ threads: [thread], selectedId: "t-ctx", sessions: {} }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: { "t-ctx": { providerID: "opencode", modelID: "m1", label: "GPT-5" } },
        modes: {},
        favorites: [],
      }),
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "opencode",
            name: "OpenCode API",
            models: [{ id: "m1", label: "GPT-5", contextWindow: 200000 }],
          },
        ],
      }),
      [GENERAL_STORAGE_KEY]: JSON.stringify({
        threadDetailsItems: { context: true },
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("80k / 200k"), { timeout: 15000 });
  expect(app.texts().includes("Context")).toBe(true);
});

test("details card empty state offers the items menu", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const thread = {
    id: "t-ctx",
    title: "Context thread",
    projectId: "p-lab2",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [{ id: "m1", role: "user", text: "hi" }],
    lastUsage: { input: 50000, output: 10000, cacheRead: 20000, cacheWrite: 0 },
  };
  const allOff: Record<string, boolean> = {};
  for (const id of [
    "environment",
    "openIn",
    "scripts",
    "branch",
    "gitActions",
    "repositories",
    "changes",
    "servers",
    "automations",
    "lineage",
    "sideChats",
    "tasks",
    "usage",
    "context",
    "machineLoad",
  ]) {
    allOff[id] = false;
  }
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-lab2", name: "Lab2", path: "~/lab2" }],
      }),
      [STORAGE_KEY]: JSON.stringify({ threads: [thread], selectedId: "t-ctx", sessions: {} }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: { "t-ctx": { providerID: "opencode", modelID: "m1", label: "GPT-5" } },
        modes: {},
        favorites: [],
      }),
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "opencode",
            name: "OpenCode API",
            models: [{ id: "m1", label: "GPT-5", contextWindow: 200000 }],
          },
        ],
      }),
      [GENERAL_STORAGE_KEY]: JSON.stringify({ threadDetailsItems: allOff }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Choose what to show"), {
    timeout: 15000,
  });
  await app.press("label:Choose what to show");
  await app.press("Context window");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"context":true'),
  );
  await app.waitUntil(() => app.texts().includes("80k / 200k"));
});

test("diff patch parsing: files, statuses, test filtering", async () => {
  const ws = await import("./src/workspace");
  const NL = String.fromCharCode(10);
  const patch = [
    "diff --git a/src/App.tsx b/src/App.tsx",
    "--- a/src/App.tsx",
    "+++ b/src/App.tsx",
    "@@ -1 +1 @@",
    "-old",
    "+new",
    "diff --git a/src/new.ts b/src/new.ts",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/src/new.ts",
    "@@ -0,0 +1 @@",
    "+hello",
    "diff --git a/src/before.ts b/src/renamed.ts",
    "similarity index 90%",
    "rename from src/before.ts",
    "rename to src/renamed.ts",
    "--- a/src/before.ts",
    "+++ b/src/renamed.ts",
    "@@ -1 +1 @@",
    " ctx",
    "diff --git a/src/foo.test.ts b/src/foo.test.ts",
    "--- a/src/foo.test.ts",
    "+++ b/src/foo.test.ts",
    "@@ -1 +1 @@",
    "-a",
    "+b",
  ].join(NL);
  const files = ws.parsePatchFiles(patch);
  expect(files.map((f) => f.path)).toEqual([
    "src/App.tsx",
    "src/new.ts",
    "src/renamed.ts",
    "src/foo.test.ts",
  ]);
  expect(files.map((f) => f.status)).toEqual(["modified", "added", "renamed", "modified"]);
  expect(files[2].oldPath).toBe("src/before.ts");
  expect({ added: files[0].added, deleted: files[0].deleted }).toEqual({
    added: 1,
    deleted: 1,
  });
  expect(ws.parsePatchFiles(ws.NO_CHANGES_PATCH)).toEqual([]);
  expect(ws.isTestChangedFile("src/foo.test.ts")).toBe(true);
  expect(ws.isTestChangedFile("src/__tests__/x.ts")).toBe(true);
  expect(ws.isTestChangedFile("src/__fixtures__/a.json")).toBe(true);
  expect(ws.isTestChangedFile("FooTest.java")).toBe(true);
  expect(ws.isTestChangedFile("Latest.java")).toBe(false);
  expect(ws.isTestChangedFile("src/foo.ts")).toBe(false);
  expect(ws.isTestChangedFile("docs/readme.md")).toBe(false);
  expect(ws.classifyChangedFile("package-lock.json")).toBe("generated");
  expect(ws.classifyChangedFile("README.md")).toBe("docs");
  const hidden = ws.filterPatchTestFiles(patch, true, null);
  expect(hidden.testCount).toBe(1);
  expect(hidden.fileCount).toBe(4);
  expect(hidden.patch.includes("src/foo.test.ts")).toBe(false);
  expect(hidden.patch.includes("src/App.tsx")).toBe(true);
  const kept = ws.filterPatchTestFiles(patch, true, "src/foo.test.ts");
  expect(kept.patch.includes("src/foo.test.ts")).toBe(true);
  expect(ws.countPatchLines(patch)).toEqual({ additions: 3, deletions: 2 });
});

test("diff panel: scope, layout, wrap, whitespace, tree, collapse-all, refresh", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  await app.press("Changes");
  await app.waitUntil(() => app.count("label:Stacked diff view") === 1, {
    timeout: 15000,
  });
  expect(app.count("label:Split diff view")).toBe(1);
  expect(app.count("label:Refresh diff")).toBe(1);
  await app.waitUntil(
    () =>
      app.count("label:Enable diff line wrapping") +
        app.count("label:Disable diff line wrapping") ===
      1,
  );
  const wrapWasOff = app.count("label:Enable diff line wrapping") === 1;
  await app.press(
    wrapWasOff ? "label:Enable diff line wrapping" : "label:Disable diff line wrapping",
  );
  await app.waitUntil(() =>
    app.count(wrapWasOff ? "label:Disable diff line wrapping" : "label:Enable diff line wrapping") ===
    1,
  );
  await app.waitUntil(
    () =>
      app.count("label:Hide whitespace changes") +
        app.count("label:Show whitespace changes") ===
      1,
  );
  const wsWasOff = app.count("label:Hide whitespace changes") === 1;
  await app.press(wsWasOff ? "label:Hide whitespace changes" : "label:Show whitespace changes");
  await app.waitUntil(() =>
    app.count(wsWasOff ? "label:Show whitespace changes" : "label:Hide whitespace changes") ===
    1,
  );
  await app.press("label:Show file tree");
  await app.waitUntil(() => app.texts().includes("Files"));
  await app.press("label:App.tsx");
  await app.waitUntil(() => app.count("label:Collapse all files") === 1);
  await app.press("label:Collapse all files");
  await app.waitUntil(() => app.count("label:Expand all files") === 1);
  await app.press("label:Expand all files");
  await app.waitUntil(() => app.count("label:Collapse all files") === 1);
  await app.press("label:Copy file path");
  await app.press("label:Split diff view");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"diffLayout":"split"'),
  );
  await app.press("label:Refresh diff");
  await new Promise((r) => setTimeout(r, 600));
  expect(app.count("label:Stacked diff view")).toBe(1);
  await app.press("label:Diff scope: Uncommitted");
  await app.press("Changes");
  await app.waitUntil(() => app.count("label:Diff scope: Changes") === 1);
});

test("files preview: copy contents and open in editor actions", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Open in ")), {
    timeout: 15000,
  });
  await app.press("Changes");
  await app.waitUntil(() => app.count("label:Stacked diff view") === 1, {
    timeout: 15000,
  });
  await openPanelTab(app);
  await app.press("text:Files");
  await app.waitUntil(() => app.texts().includes("App.tsx"), { timeout: 15000 });
  await app.press("text:App.tsx");
  await app.waitUntil(() => app.count("label:Copy contents") === 1, { timeout: 15000 });
  expect(app.count("label:Open in Cursor")).toBe(1);
  await app.press("label:Copy contents");
  await app.press("label:Open in Cursor");
});

test("timeline tool output with a patch renders as a diff", async () => {
  const NL = String.fromCharCode(10);
  const fence = String.fromCharCode(96, 96, 96);
  const patch = [
    "diff --git a/App.tsx b/App.tsx",
    "--- a/App.tsx",
    "+++ b/App.tsx",
    "@@ -1 +1 @@",
    "-alpha-old",
    "+beta-new",
  ].join(NL);
  const thread = {
    id: "t-tool-diff",
    title: "Tool diff thread",
    projectId: "p-lab2",
    status: "idle",
    updatedAt: "now",
    branch: "main",
    messages: [
      { id: "m1", role: "user", text: "hi" },
      {
        id: "m2",
        role: "tool",
        text: "Edited file",
        label: "Edited App.tsx",
        toolName: "edit",
        expanded: true,
        output: "Updated App.tsx" + NL + fence + "diff" + NL + patch + NL + fence,
      },
    ],
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.user-projects.v1": JSON.stringify({
        list: [{ id: "p-lab2", name: "Lab2", path: "~/lab2" }],
      }),
      [STORAGE_KEY]: JSON.stringify({
        threads: [thread],
        selectedId: "t-tool-diff",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().some((x) => x.includes("beta-new")), {
    timeout: 15000,
  });
  expect(app.texts().some((x) => x.includes("alpha-old"))).toBe(true);
});

test("terminal labels, pane ids and session keys follow the original", async () => {
  const { terminalNumber, nextTerminalId, parseTerminalPanes, getTerminalLabel } =
    await import("./src/ThreadView");
  const { terminalSocketName, drawerTerminalSessionKey, panelTerminalSessionKey } =
    await import("./src/TerminalPane");
  expect(terminalNumber("term-1")).toBe("1");
  expect(terminalNumber("terminal-12")).toBe("12");
  expect(terminalNumber("term-1-123e4567-e89b-12d3-a456-426614174000")).toBe("1");
  expect(terminalNumber("p-foo-1")).toBe(undefined);
  expect(nextTerminalId([])).toBe("term-1");
  expect(nextTerminalId(["term-1", "term-3"])).toBe("term-2");
  expect(nextTerminalId(["term-1", "term-2"])).toBe("term-3");
  expect(getTerminalLabel("term-2")).toBe("Terminal 2");
  expect(getTerminalLabel("weird-id")).toBe("weird-id");
  expect(parseTerminalPanes(null)).toEqual({});
  expect(parseTerminalPanes("junk")).toEqual({});
  expect(
    parseTerminalPanes(
      JSON.stringify({
        "t-1": { ids: ["term-1", "term-2"], active: "term-2", orientation: "column" },
        "t-2": { ids: ["term-1"], active: "missing", orientation: "bogus" },
        "t-3": { ids: [], active: "x" },
      }),
    ),
  ).toEqual({
    "t-1": { ids: ["term-1", "term-2"], active: "term-2", orientation: "column" },
    "t-2": { ids: ["term-1"], active: "term-1", orientation: "row" },
  });
  expect(terminalSocketName("drawer:t-1:term-1")).toBe(
    terminalSocketName("drawer:t-1:term-1"),
  );
  expect(terminalSocketName("drawer:t-1:term-1")).not.toBe(
    terminalSocketName("drawer:t-1:term-2"),
  );
  expect(terminalSocketName("a/b:c d").includes("/")).toBe(false);
  expect(terminalSocketName("a/b:c d").length).toBe(16);
  expect(drawerTerminalSessionKey("t1", "term-2")).toBe("drawer:t1:term-2");
  expect(panelTerminalSessionKey("~/x", undefined)).toBe("panel:~/x|local");
  expect(panelTerminalSessionKey(undefined, "env-9")).toBe("panel:|env-9");
});

test("terminal drawer tabs: labels, add, close, persisted pane state", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle terminal drawer");
  await app.waitUntil(() => app.layout("id:terminal-pane >> nth=0") !== null, {
    timeout: 15000,
  });
  // One terminal fills the drawer; splitting reveals the terminal sidebar.
  await app.press("Split Terminal Horizontally");
  await app.waitUntil(() => app.texts().includes("Terminal 2"));
  expect(app.texts().includes("Terminal 1")).toBe(true);
  await app.press("text:Terminal 2");
  await app.waitUntil(() =>
    (app.storage()["t1code-nsh.terminal-panes.v1"] ?? "").includes('"active":"term-2"'),
  );
  await app.press("label:Close Terminal 2");
  await app.waitUntil(() => app.texts().some((x) => x.includes('Close terminal "Terminal"?')));
  await app.press("Close terminal");
  await app.waitUntil(() => !(app.storage()["t1code-nsh.terminal-panes.v1"] ?? "").includes("term-2"));
  // A single terminal again: the drawer's sidebar list is gone (the pane keeps
  // its own accessibility label).
  await app.waitUntil(() => app.layout("text:Terminal 1") === null);
});

test("browser URL normalization and lsof server parsing follow the original", async () => {
  const { normalizeBrowserInput, isLoopbackInputHost } = await import("./src/BrowserPanel");
  const cwd = "/home/dev/project";
  expect(normalizeBrowserInput("localhost:5173", cwd)).toBe("http://localhost:5173");
  expect(normalizeBrowserInput("foo.localhost:3000/x", cwd)).toBe("http://foo.localhost:3000/x");
  expect(normalizeBrowserInput("127.0.0.1:8080", cwd)).toBe("http://127.0.0.1:8080");
  expect(normalizeBrowserInput("[::1]:9000/a", cwd)).toBe("http://[::1]:9000/a");
  expect(normalizeBrowserInput("example.com/path", cwd)).toBe("https://example.com/path");
  expect(normalizeBrowserInput("myhost:3000", cwd)).toBe("https://myhost:3000");
  expect(normalizeBrowserInput("//example.com/x", cwd)).toBe("https://example.com/x");
  expect(normalizeBrowserInput("https://example.com/a?b=1", cwd)).toBe("https://example.com/a?b=1");
  expect(normalizeBrowserInput("about:blank", cwd)).toBe(null);
  expect(normalizeBrowserInput("data:text/html,hi", cwd)).toBe(null);
  expect(normalizeBrowserInput("some search terms", cwd, "https://duckduckgo.com/?q=%s")).toBe(
    "https://duckduckgo.com/?q=some%20search%20terms",
  );
  expect(normalizeBrowserInput("./index.html", cwd)).toContain("/home/dev/project/index.html");
  expect(isLoopbackInputHost("foo.localhost:5173")).toBe(true);
  expect(isLoopbackInputHost("example.com")).toBe(false);
  const { parseLsofListenOutput } = await import("./src/agent");
  const NL = String.fromCharCode(10);
  const parsed = parseLsofListenOutput(
    [
      "p1111",
      "cnode",
      "n*:5173",
      "n127.0.0.1:3000",
      "p2222",
      "cpython3.11",
      "n[::1]:7000",
      "n:9999",
      "p3333",
      "cpostgres",
      "n127.0.0.1:5432",
      "n10.0.0.5:8080",
    ].join(NL),
  );
  expect(parsed.map((e) => e.port)).toEqual([3000, 5173, 7000, 5432].sort((a, b) => a - b));
  expect(parsed.find((e) => e.port === 5173)?.processName).toBe("node");
  expect(parsed.find((e) => e.port === 5173)?.host).toBe("localhost");
  expect(parsed.find((e) => e.port === 7000)?.host).toBe("localhost");
  expect(parseLsofListenOutput("")).toEqual([]);
});

test("browser chrome: system browser button, menu clear actions, aspect lock", async () => {
  const { BROWSER_TABS_KEY } = await import("./src/BrowserPanel");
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
  expect(app.count("label:Open in system browser")).toBe(1);
  expect(app.count("label:Annotate preview")).toBe(1);
  await app.press("label:Preview menu");
  await app.waitUntil(() => app.texts().includes("Clear cookies"));
  expect(app.texts().includes("Clear cache")).toBe(true);
  expect(app.texts().includes("Copy URL")).toBe(false);
  await app.press("Clear cookies");
  await app.press("label:Show device toolbar");
  await app.waitUntil(() => app.count("label:Lock viewport aspect ratio") === 1);
  await app.press("label:Lock viewport aspect ratio");
  await app.type("label:Viewport width", "");
  await app.keyboard.press("backspace");
  await app.keyboard.press("backspace");
  await app.keyboard.press("backspace");
  await app.type("label:Viewport width", "780");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.value("label:Viewport height") === "1688");
});

test("provider account kind and logout args follow the original gates", async () => {
  const { accountKindFor, usesAntigravityCredentials } = await import("./src/SettingsView");
  const { providerLogoutArgs } = await import("./src/agent");
  const mk = (driver: string, extra: Record<string, unknown> = {}) =>
    ({
      id: driver,
      driver,
      displayName: driver,
      executable: "",
      enabled: true,
      usageAccess: null,
      env: [],
      ...extra,
    }) as never;
  const probe = (over: Record<string, unknown>) =>
    ({ path: "/usr/local/bin/x", version: "1.0.0", authenticated: false, authDetail: null, ...over }) as never;
  expect(accountKindFor(mk("codex"), probe({}))).toBe("terminal");
  expect(accountKindFor(mk("codex"), probe({ authenticated: true }))).toBe("signedIn");
  expect(accountKindFor(mk("codex"), probe({ path: null }))).toBe("none");
  expect(accountKindFor(mk("claudeAgent"), probe({ authenticated: true }))).toBe("signedIn");
  expect(accountKindFor(mk("antigravity"), probe({}))).toBe("acp");
  expect(
    accountKindFor(
      mk("antigravity", { config: { authMethod: "gemini-api-key" } }),
      probe({}),
    ),
  ).toBe("credentials");
  expect(
    accountKindFor(
      mk("antigravity", { config: { authMethod: "oauth-personal" } }),
      probe({ authenticated: true }),
    ),
  ).toBe("signedIn");
  expect(accountKindFor(mk("acpRegistry", { agentId: "omp" }), probe({ path: "/usr/bin/omp" }))).toBe("acp");
  expect(accountKindFor(mk("acpRegistry", { agentId: "omp" }), probe({ path: null }))).toBe("none");
  expect(accountKindFor(mk("cursor"), probe({ authenticated: true }))).toBe("none");
  expect(accountKindFor(mk("opencode"), probe({ authenticated: true }))).toBe("none");
  expect(usesAntigravityCredentials(mk("antigravity", { config: { authMethod: "agent-platform" } }))).toBe(true);
  expect(usesAntigravityCredentials(mk("antigravity", { config: { authMethod: "oauth-business" } }))).toBe(false);
  expect(providerLogoutArgs("codex")).toEqual(["logout"]);
  expect(providerLogoutArgs("claudeAgent")).toEqual(["auth", "logout"]);
  expect(providerLogoutArgs("pi")).toBe(null);
});

test("providers account row: signed-in email reveal and sign-out confirm", async () => {
  const now = Date.now();
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROVIDER_PROBES_KEY]: JSON.stringify({
        "codex|": {
          path: "/usr/local/bin/codex",
          version: "1.0.0",
          authenticated: true,
          authDetail: null,
          email: "dev@example.com",
          at: now,
        },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.press("text:Codex");
  await app.waitUntil(() => app.texts().includes("Signed in as"), { timeout: 15000 });
  expect(app.texts().some((x) => x.includes("dev@example.com"))).toBe(false);
  expect(
    app.texts().some((x) => x.length === "dev@example.com".length && x.includes("@")),
  ).toBe(true);
  await app.press("label:Toggle account email visibility");
  await app.waitUntil(() => app.texts().some((x) => x.includes("dev@example.com")));
  await app.press("label:Sign out");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Sign out of Codex on")));
  await app.press("text:Cancel");
  await app.waitUntil(() => !app.texts().some((x) => x.includes("Sign out of Codex on")));
  expect(app.texts().includes("Signed in as")).toBe(true);
});

test("providers sign-in modal cancel terminates and closes", async () => {
  const now = Date.now();
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROVIDER_PROBES_KEY]: JSON.stringify({
        "codex|": {
          path: "/usr/local/bin/codex",
          version: "1.0.0",
          authenticated: false,
          authDetail: null,
          at: now,
        },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Providers");
  await app.press("text:Codex");
  await app.waitUntil(() => app.count("label:Sign in") >= 1, { timeout: 15000 });
  await app.press("label:Sign in");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Sign in to Codex")));
  await app.press("label:Cancel sign-in");
  await app.waitUntil(() => !app.texts().some((x) => x.includes("Sign in to Codex")));
});

test("compatibility policies, semver ranges and broken detail follow the original", async () => {
  const {
    satisfiesSemverRange,
    resolveProviderCompatibility,
    providerCompatibilityAdvisory,
    brokenVersionDetail,
  } = await import("./src/agent");
  expect(satisfiesSemverRange("1.2.3", ">=1.0.0 <2.0.0")).toBe(true);
  expect(satisfiesSemverRange("2.0.0", ">=1.0.0 <2.0.0")).toBe(false);
  expect(satisfiesSemverRange("1.4.5", "=1.4.5 || =1.4.1")).toBe(true);
  expect(satisfiesSemverRange("1.5.1", "^1.5.1")).toBe(true);
  expect(satisfiesSemverRange("2.0.0", "^1.5.1")).toBe(false);
  expect(satisfiesSemverRange("v0.149.0", ">=0.149.0 <0.156.0")).toBe(true);
  const codexOld = resolveProviderCompatibility("codex", "0.140.0");
  expect(codexOld?.status).toBe("broken");
  expect(codexOld?.message).toContain("known to be incompatible");
  expect(codexOld?.message).toContain(">=0.159.0");
  expect(resolveProviderCompatibility("codex", "0.150.0")?.status).toBe("unsupported");
  expect(resolveProviderCompatibility("codex", "0.160.0")?.status).toBe("supported");
  expect(resolveProviderCompatibility("codex", "0.160.0")?.message).toBe(null);
  expect(resolveProviderCompatibility("opencode", "1.2.3")?.status).toBe("broken");
  expect(resolveProviderCompatibility("opencode", "1.14.19")?.status).toBe("graceful");
  expect(resolveProviderCompatibility("opencode", "2.0.18")?.status).toBe("supported");
  expect(resolveProviderCompatibility("antigravity", "1.5.0")?.status).toBe("broken");
  expect(resolveProviderCompatibility("antigravity", "1.5.5")?.status).toBe("supported");
  expect(resolveProviderCompatibility("cursor", "2026.05.09-abc1234")?.status).toBe("supported");
  expect(resolveProviderCompatibility("muse", "1.4.1-R3")?.status).toBe("unknown");
  expect(resolveProviderCompatibility("pi", "0.90.0")?.status).toBe("supported");
  expect(resolveProviderCompatibility("unknown-driver", "1.0.0")).toBe(undefined);
  const brewAdv = providerCompatibilityAdvisory("codex", "0.140.0", "0.150.0", "brew upgrade codex");
  expect(brewAdv?.latestVersionStatus).toBe("unsupported");
  expect(brewAdv?.message).toContain("brew update && brew upgrade codex");
  const detail = brokenVersionDetail({
    name: "Codex",
    version: "0.140.0",
    advisory: codexOld,
  });
  expect(detail).toContain("does not work with this T3 Code release");
  expect(
    brokenVersionDetail({ name: "Codex", version: "0.160.0", advisory: resolveProviderCompatibility("codex", "0.160.0") }),
  ).toBe(undefined);
});

test("install-method detection selects the original update commands", async () => {
  const {
    detectProviderUpdate,
    homebrewOwnershipFromCommandPath,
    npmGlobalPrefixFromCommandPath,
  } = await import("./src/agent");
  const native = detectProviderUpdate("opencode", "/Users/x/.opencode/bin/opencode", "1.2.3");
  expect(native.kind).toBe("native");
  expect(native.command).toContain("upgrade --method curl");
  expect(native.env.HOME).toBe("/Users/x");
  expect(detectProviderUpdate("opencode", "/Users/x/.local/share/mise/installs/opencode/1.0/bin/opencode", "1.2.3").command).toBe(null);
  const npmCmd = detectProviderUpdate("opencode", "/opt/homebrew/lib/node_modules/opencode-ai/bin/opencode", "1.2.3");
  expect(npmCmd.kind).toBe("npm-global");
  expect(npmCmd.command).toContain("--prefix /opt/homebrew");
  expect(npmCmd.command).toContain("opencode-ai@latest");
  const codexStandalone = detectProviderUpdate("codex", "/Users/x/.codex/packages/standalone/current/codex", "0.160.0");
  expect(codexStandalone.kind).toBe("native");
  expect(codexStandalone.env.CODEX_HOME).toBe("/Users/x/.codex");
  const bun = detectProviderUpdate("pi", "/Users/x/.bun/bin/pi", "1.0.0");
  expect(bun.kind).toBe("bun");
  expect(bun.env.BUN_INSTALL).toBe("/Users/x/.bun");
  expect(detectProviderUpdate("pi", "/Users/x/.local/share/pnpm/pi", "1.0.0").kind).toBe("pnpm");
  expect(detectProviderUpdate("pi", "/Users/x/.volta/bin/pi", "1.0.0").command).toContain("update --self");
  const brewClaude = detectProviderUpdate("claudeAgent", "/opt/homebrew/Caskroom/claude-code/1.0/claude", "2.1.300");
  expect(brewClaude.kind).toBe("homebrew");
  expect(brewClaude.command).toBe("brew upgrade --cask claude-code");
  expect(homebrewOwnershipFromCommandPath("/opt/homebrew/Cellar/fx-agent/0.1/bin/fx")?.name).toBe("fx-agent");
  expect(detectProviderUpdate("fx", "/opt/homebrew/Cellar/fx-agent/0.1/bin/fx", "0.0.13").command).toBe("brew upgrade fx-agent");
  expect(detectProviderUpdate("fx", "/opt/homebrew/Cellar/other/0.1/bin/fx", "0.0.13").command).toBe(null);
  expect(detectProviderUpdate("opencode", "/nix/store/abc-opencode/bin/opencode", "1.2.3").command).toBe(null);
  expect(detectProviderUpdate("cursor", "/usr/local/bin/cursor-agent", "1.0.0").command).toBe(null);
  expect(
    npmGlobalPrefixFromCommandPath("/opt/homebrew/lib/node_modules/opencode-ai/bin/opencode", "opencode-ai"),
  ).toBe("/opt/homebrew");
  expect(
    npmGlobalPrefixFromCommandPath("/Users/x/.local/share/mise/installs/pnpm/1/lib/node_modules/opencode-ai/bin/opencode", "opencode-ai"),
  ).toBe(null);
});

test("broken provider version blocks sending with the refusal detail", async () => {
  const now = Date.now();
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": { providerID: "codex", modelID: "gpt-5-codex", label: "GPT-5 Codex" },
        },
        modes: {},
        favorites: [],
      }),
      [PROVIDER_PROBES_KEY]: JSON.stringify({
        "codex|": {
          path: "/usr/local/bin/codex",
          version: "0.140.0",
          authenticated: true,
          authDetail: null,
          at: now,
        },
      }),
    },
  });
  await app.type("Ask anything. @ files, $ skills, / commands", "hello broken");
  await app.press("Send message");
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("does not work with this T3 Code release")),
    { timeout: 15000 },
  );
});

test("stdio steer payload builders match transport shapes", async () => {
  const { piPromptPayload, buildCodexInput, buildClaudeContent } = await import("./src/agent");
  const atts = [
    { name: "shot.png", mime: "image/png", size: 10, dataUrl: "data:image/png;base64,QUJD" },
    { name: "note.txt", mime: "text/plain", size: 5, textContent: "hello file" },
  ];
  const piPayload = piPromptPayload("look at this", atts as never);
  expect(piPayload.message).toContain("[Attached file: note.txt]");
  expect(piPayload.message).toContain("hello file");
  expect(piPayload.images).toEqual([{ type: "image", data: "QUJD", mimeType: "image/png" }]);
  const codexInput = buildCodexInput("look at this", atts as never);
  expect((codexInput[0] as { type: string }).type).toBe("text");
  expect((codexInput[0] as { text: string }).text).toContain("[Attached file: note.txt]");
  expect(codexInput[1]).toEqual({ type: "image", url: "data:image/png;base64,QUJD" });
  const claudeContent = buildClaudeContent("look at this", atts as never);
  expect((claudeContent[0] as { type: string }).type).toBe("text");
  expect(claudeContent[1]).toEqual({
    type: "image",
    source: { type: "base64", media_type: "image/png", data: "QUJD" },
  });
  const bare = piPromptPayload("plain", []);
  expect(bare).toEqual({ message: "plain", images: [] });
});

test("model selection resolution: aliases, defaults, ordering follow the original", async () => {
  const {
    resolveSelectableModelId,
    normalizeModelSlug,
    getDefaultServerModelSlug,
    sortModelsByOrder,
    isRuntimeModelDefaultAlias,
    CODEX_STATIC_MODELS,
  } = await import("./src/agent");
  const opts = [
    { slug: "gpt-5.4", name: "GPT-5.4" },
    { slug: "gpt-5.3-codex", name: "GPT-5.3 Codex" },
    { slug: "composer-2.5", name: "Composer 2.5" },
  ];
  expect(resolveSelectableModelId("codex", "gpt-5.4", opts)).toBe("gpt-5.4");
  expect(resolveSelectableModelId("codex", "gpt-5.4 ", opts)).toBe("gpt-5.4");
  expect(resolveSelectableModelId("codex", "GPT-5.4", opts)).toBe("gpt-5.4");
  expect(resolveSelectableModelId("codex", "gpt-5-codex", opts)).toBe("gpt-5.4");
  expect(resolveSelectableModelId("codex", "5.3", opts)).toBe("gpt-5.3-codex");
  expect(resolveSelectableModelId("cursor", "composer", opts)).toBe("composer-2.5");
  expect(resolveSelectableModelId("codex", "missing-model", opts)).toBe(null);
  expect(resolveSelectableModelId("codex", "", opts)).toBe(null);
  expect(normalizeModelSlug(" gpt-5-codex ", "codex")).toBe("gpt-5.4");
  expect(normalizeModelSlug("gpt-5-codex", "opencode")).toBe("gpt-5-codex");
  expect(getDefaultServerModelSlug("codex", [{ id: "gpt-5.4" }, { id: "gpt-5.3-codex" }])).toBe("gpt-5.4");
  expect(getDefaultServerModelSlug("codex", [])).toBe("gpt-6.3-astra");
  expect(getDefaultServerModelSlug("claudeAgent", [])).toBe("claude-opus-5-5");
  expect(getDefaultServerModelSlug("pi", [])).toBe("default");
  expect(CODEX_STATIC_MODELS[0].id).toBe("gpt-6.3-astra");
  expect(
    sortModelsByOrder([{ id: "b" }, { id: "a" }, { id: "c" }, { id: "d" }], ["c", "a"]).map(
      (m) => m.id,
    ),
  ).toEqual(["c", "a", "b", "d"]);
  expect(isRuntimeModelDefaultAlias("antigravity", "antigravity-default")).toBe(true);
  expect(isRuntimeModelDefaultAlias("acpRegistry", "default")).toBe(true);
  expect(isRuntimeModelDefaultAlias("codex", "default")).toBe(false);
});

test("model picker keeps an unavailable runtime selection visible", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "codex",
            name: "Codex",
            models: [{ id: "gpt-6.3-astra", label: "gpt-6.3-astra" }],
          },
        ],
      }),
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": { providerID: "codex", modelID: "gpt-9-nonexistent", label: "GPT-9" },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().includes("gpt-9-nonexistent"), { timeout: 15000 });
});

test("peer link routes, link-back offers and load balancing follow the original", async () => {
  const P = await import("./src/persistence");
  const now = 1700000000000;
  const rec = (environmentId: string, over: Record<string, unknown> = {}) =>
    ({
      environmentId,
      label: environmentId,
      urls: ["https://x.example"],
      access: "full-access",
      linkedAt: now - 1000,
      expiresAt: now + 20 * 86400000,
      lastReachedAt: now - 1000,
      lastError: null,
      ...over,
    }) as never;
  const routes = P.linkThroughRoutes(
    "local",
    [
      { environmentId: "local", links: [rec("zzz")] },
      {
        environmentId: "host-a",
        links: [
          rec("machine-c", { label: "Machine C" }),
          rec("machine-d", { access: "read-only" }),
          rec("machine-e", { lastError: "boom" }),
          rec("machine-f", { expiresAt: now - 1 }),
          rec("local"),
        ],
      },
      {
        environmentId: "host-b",
        links: [rec("machine-c", { label: "Machine C Again" })],
      },
    ] as never,
    now,
  );
  expect(routes.get("machine-c")?.viaEnvironmentId).toBe("host-a");
  expect(routes.get("machine-c")?.label).toBe("Machine C");
  expect(routes.has("machine-d")).toBe(false);
  expect(routes.has("machine-e")).toBe(false);
  expect(routes.has("machine-f")).toBe(false);
  expect(routes.has("local")).toBe(false);
  expect(routes.has("zzz")).toBe(false);
  const src = { environmentId: "local", connected: true, writable: true, urls: ["loopback"] };
  const tgt = (over: Record<string, unknown> = {}) =>
    ({ connected: true, offersLinks: true, writable: true, links: [], ...over }) as never;
  expect(P.linkBackOffer({ target: tgt(), source: src, now })).toEqual({ kind: "offered" });
  expect(P.linkBackOffer({ target: null, source: src, now })).toEqual({ kind: "hidden" });
  expect(P.linkBackOffer({ target: tgt({ connected: false }), source: src, now })).toEqual({ kind: "hidden" });
  expect(P.linkBackOffer({ target: tgt({ offersLinks: false }), source: src, now })).toEqual({
    kind: "blocked",
    reason: "target_links_off",
  });
  expect(P.linkBackOffer({ target: tgt({ writable: false }), source: src, now })).toEqual({
    kind: "blocked",
    reason: "target_no_access",
  });
  expect(P.linkBackOffer({ target: tgt(), source: { ...src, writable: false }, now })).toEqual({
    kind: "blocked",
    reason: "source_no_access",
  });
  expect(P.linkBackOffer({ target: tgt(), source: { ...src, urls: [] }, now })).toEqual({
    kind: "blocked",
    reason: "source_no_address",
  });
  expect(
    P.linkBackOffer({
      target: tgt({ links: [{ environmentId: "local", expiresAt: now + 1000 }] }),
      source: src,
      now,
    }),
  ).toEqual({ kind: "hidden" });
  expect(
    P.linkBackOffer({
      target: tgt({ links: [{ environmentId: "local", expiresAt: now - 1000 }] }),
      source: src,
      now,
    }),
  ).toEqual({ kind: "offered" });
  expect(P.linkBackOffer({ target: tgt({ links: null }), source: src, now })).toEqual({ kind: "hidden" });
  const health = (kind: string, extra: Record<string, unknown> = {}) => ({ kind, ...extra }) as never;
  expect(P.linkTroubleRank(health("expired"))).toBe(0);
  expect(P.linkTroubleRank(health("failing", { detail: "x" }))).toBe(1);
  expect(P.linkTroubleRank(health("unreachable", { detail: null }))).toBe(2);
  expect(P.linkTroubleRank(health("reachable", { expiresInDays: 3 }))).toBe(3);
  expect(P.linkTroubleRank(health("reachable", { expiresInDays: null }))).toBe(4);
  expect(
    P.worseLinkHealth(health("reachable", { expiresInDays: null }), health("expired")),
  ).toEqual({ kind: "expired" });
  const res = (cpu: number, memAvail = 0.8, cores = 8) => ({
    cpuUtilization: cpu,
    cpuCount: cores,
    totalMemoryBytes: 1000,
    availableMemoryBytes: memAvail * 1000,
  });
  const cands = [
    { environmentId: "busy", resources: res(0.9), receivedAt: now, weight: 50 },
    { environmentId: "idle", resources: res(0.1), receivedAt: now, weight: 50 },
    { environmentId: "mid", resources: res(0.5), receivedAt: now, weight: 100 },
  ];
  expect(P.chooseLoadBalancedEnvironment(cands as never, now)).toBe("mid");
  expect(
    P.chooseLoadBalancedEnvironment(
      [
        { environmentId: "hot", resources: res(0.96), receivedAt: now, weight: 100 },
        { environmentId: "lowmem", resources: res(0.1, 0.04), receivedAt: now, weight: 100 },
        { environmentId: "stale", resources: res(0.1), receivedAt: now - 20000, weight: 100 },
        { environmentId: "future", resources: res(0.1), receivedAt: now + 20000, weight: 100 },
        { environmentId: "zeroweight", resources: res(0.1), receivedAt: now, weight: 0 },
        { environmentId: "ok", resources: res(0.5), receivedAt: now, weight: 50 },
      ] as never,
      now,
    ),
  ).toBe("ok");
  expect(
    P.chooseLoadBalancedEnvironment(
      [
        { environmentId: "flaky", resources: res(0.05), receivedAt: now, weight: 100, alwaysOn: false },
        { environmentId: "stable", resources: res(0.8), receivedAt: now, weight: 50 },
      ] as never,
      now,
    ),
  ).toBe("stable");
  expect(P.chooseLoadBalancedEnvironment([] as never, now)).toBe(null);
});

test("link dialog: through-route machine links without a code; disabled target blocks link-back", async () => {
  const now = Date.now();
  const future = now + 20 * 86400000;
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [ENVIRONMENTS_STORAGE_KEY]: JSON.stringify({
        list: [
          { id: "build-box", label: "Build box", kind: "ssh", target: "user@build.local", enabled: true, pinned: false, tunnelPort: 14196, remoteServePort: 14096, createdAt: 1 },
          { id: "dev-vm", label: "Dev VM", kind: "ssh", target: "dev@vm.local", enabled: false, pinned: false, tunnelPort: 14197, remoteServePort: 14096, createdAt: 2 },
        ],
      }),
      "t1code-nsh.peer-links.v1": JSON.stringify({
        local: [
          {
            environmentId: "build-box",
            label: "Build box",
            urls: ["user@build.local"],
            access: "full-access",
            linkedAt: now - 1000,
            expiresAt: future,
            lastReachedAt: now - 1000,
            lastError: null,
          },
        ],
        "build-box": [
          {
            environmentId: "manual-c",
            label: "Machine C",
            urls: ["https://c.example"],
            access: "full-access",
            linkedAt: now - 1000,
            expiresAt: future,
            lastReachedAt: now - 1000,
            lastError: null,
          },
        ],
      }),
    },
  });
  await app.press("Settings");
  await app.press("Environments");
  await app.press("List");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Linked environments")));
  await app.press("Link >> nth=0");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Link This machine to")));
  await app.press("label:Machine");
  await app.waitUntil(() => app.texts().some((x) => x.includes("via Build box")));
  await app.press("text:Machine C · via Build box");
  await app.waitUntil(
    () => app.texts().some((x) => x.includes("full access, so it gets the pairing code")),
  );
  await app.press("Link >> nth=3");
  await app.waitUntil(() =>
    ((JSON.parse(app.storage()["t1code-nsh.peer-links.v1"] ?? "{}").local ?? []) as { environmentId: string }[]).some(
      (l) => l.environmentId === "manual-c",
    ),
  );
  // Disabled target: link-back is blocked with the original reason copy.
  await app.press("Link >> nth=0");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Link This machine to")));
  await app.press("label:Machine");
  await app.press("text:Dev VM");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("cannot link back: Linked environments is off there")),
  );
});

test("text generator chat request and completion parsing follow the original drivers", async () => {
  const A = await import("./src/agent");
  const openai = A.buildTextGeneratorChatRequest(
    "openaiCompatible",
    "https://api.openai.com/v1/",
    "gpt-x",
    "Hello",
  );
  expect(openai.url).toBe("https://api.openai.com/v1/chat/completions");
  expect(JSON.parse(openai.body)).toEqual({
    model: "gpt-x",
    messages: [{ role: "user", content: "Hello" }],
  });
  const anthropic = A.buildTextGeneratorChatRequest(
    "anthropic",
    "https://api.anthropic.com/v1",
    "claude-x",
    "Hello",
  );
  expect(anthropic.url).toBe("https://api.anthropic.com/v1/messages");
  expect(anthropic.headers["anthropic-version"]).toBe("2023-06-01");
  expect(JSON.parse(anthropic.body)).toEqual({
    model: "claude-x",
    max_tokens: 8192,
    messages: [{ role: "user", content: "Hello" }],
  });
  expect(
    A.parseTextGeneratorCompletion("openaiCompatible", {
      choices: [{ message: { content: "  hi there " } }],
    }),
  ).toBe("hi there");
  expect(
    A.parseTextGeneratorCompletion("anthropic", {
      stop_reason: "end_turn",
      content: [
        { type: "text", text: "Hel" },
        { type: "thinking", text: "ignored" },
        { type: "text", text: "lo" },
      ],
    }),
  ).toBe("Hello");
  expect(
    A.parseTextGeneratorCompletion("anthropic", {
      stop_reason: "max_tokens",
      content: [{ type: "text", text: "partial" }],
    }),
  ).toBe("");
  expect(A.parseTextGeneratorCompletion("openaiCompatible", { choices: [] })).toBe("");
  expect(A.parseTextGeneratorCompletion("anthropic", null)).toBe("");
});

test("text generation picker lists text generators with selected-model retention", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.text-generators.v1": JSON.stringify({
        mygen: {
          kind: "openaiCompatible",
          label: "My local LLM",
          baseUrl: "http://localhost:11434/v1",
          apiKey: "",
          enabled: true,
        },
        offgen: {
          kind: "openaiCompatible",
          label: "Off generator",
          baseUrl: "https://off.example/v1",
          apiKey: "k",
          enabled: false,
        },
      }),
      "t1code-nsh.thread-defaults.v1": JSON.stringify({
        textGenerationModel: { providerID: "mygen", modelID: "llama-x", label: "llama-x" },
      }),
    },
  });
  await app.press("Settings");
  await app.press("text:Threads");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Text generation model")));
  await app.waitUntil(() => app.texts().some((x) => x.includes("My local LLM")));
});

test("palette search folding and ranking tiers follow the original classes", async () => {
  const P = await import("./src/paletteSearch");
  expect(P.foldSearchQuery("  Café   Tools ")).toBe("cafe tools");
  expect(P.foldSearchQuery('"fix sidebar"')).toBe('"fix sidebar"');
  expect(P.foldInPlace("Łódź").toLowerCase()).toBe("lodz");
  expect(P.scorePaletteLabel("settings", "Settings")?.score).toBe(100);
  expect(P.scorePaletteLabel("arch", "Archive thread")?.score).toBe(60);
  expect(P.scorePaletteLabel("sidebar thread", "Thread sidebar")?.score).toBe(70);
  expect(P.scorePaletteLabel("thre sett", "Thread settings")?.score).toBe(65);
  expect(P.scorePaletteLabel("set", "Thread settings")?.score).toBe(60);
  expect(P.scorePaletteLabel("nwt", "New thread")?.score).toBe(45);
  expect(P.scorePaletteLabel('"thread sidebar"', "Thread settings")).toBe(null);
  expect(P.scorePaletteLabel("zzz", "New thread")).toBe(null);
  const ranked = P.rankPaletteItems(
    ["Thread settings", "Settings", "Set theme"],
    P.foldSearchQuery("settings"),
    (x) => x,
  );
  expect(ranked.map((r) => r.item)).toEqual(["Settings", "Thread settings"]);
  expect(ranked[1].ranges).toEqual([{ start: 7, end: 15 }]);
  // "No project" placement among picker projects (original
  // newThreadNoProjectIndex): preferred scratch leads; otherwise after the
  // pinned projects and the first unpinned one.
  const at = (over: { isScratch?: boolean; pinned?: boolean; isPreferred?: boolean } = {}) => ({
    isScratch: false,
    pinned: false,
    isPreferred: false,
    ...over,
  });
  expect(
    P.newThreadNoProjectIndex([
      at({ isScratch: true, isPreferred: true }),
      at(),
      at(),
      at(),
    ]),
  ).toBe(0);
  expect(
    P.newThreadNoProjectIndex([at({ isScratch: true, pinned: true }), at(), at()]),
  ).toBe(0);
  expect(P.newThreadNoProjectIndex([at({ pinned: true }), at(), at()])).toBe(2);
  expect(P.newThreadNoProjectIndex([at({ pinned: true }), at({ pinned: true }), at()])).toBe(3);
  expect(P.newThreadNoProjectIndex([at(), at()])).toBe(1);
});

test("command palette: grouped root, ranked search, actions-only filter", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.texts().includes("Actions"));
  await app.waitUntil(() => app.texts().includes("Recent Threads"));
  await app.type("label:Command palette", "arch");
  await app.waitUntil(() => app.texts().join("").includes("Archive thread"));
  await app.waitUntil(() => !app.texts().includes("Recent Threads"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => !app.texts().includes("Actions"));
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.texts().includes("Actions"));
  await app.type("label:Command palette", ">arch");
  await app.waitUntil(() => app.texts().join("").includes("Archive thread"));
  await app.waitUntil(() => !app.texts().includes("Settings"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => !app.texts().includes("Actions"));
});

test("auto-settle predicate follows candidate gates and inactivity anchor", async () => {
  const P = await import("./src/persistence");
  const now = 1800000000000;
  const day = 86400000;
  const th = (over: Record<string, unknown> = {}) =>
    ({
      createdAt: now - 30 * day,
      messages: [{ createdAt: now - 20 * day }],
      ...over,
    }) as never;
  const base = {
    nowMs: now,
    afterDays: 7,
    keepPullRequests: false,
    hasPullRequest: false,
    isRunning: false,
    hasQueued: false,
  };
  expect(P.shouldAutoSettleThread({ thread: th(), ...base })).toBe(true);
  expect(P.shouldAutoSettleThread({ thread: th({ pinned: true }), ...base })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th({ autoSettleDisabled: true }), ...base })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th({ settled: false }), ...base })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th({ archived: true }), ...base })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th(), ...base, isRunning: true })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th(), ...base, hasQueued: true })).toBe(false);
  expect(P.shouldAutoSettleThread({ thread: th(), ...base, afterDays: null })).toBe(false);
  expect(
    P.shouldAutoSettleThread({
      thread: th({ messages: [{ createdAt: now - day }] }),
      ...base,
    }),
  ).toBe(false);
  expect(
    P.shouldAutoSettleThread({
      thread: th({ snoozedUntil: now + day }),
      ...base,
    }),
  ).toBe(false);
  // A wake in the past anchors activity then, deferring settlement.
  expect(
    P.shouldAutoSettleThread({
      thread: th({ snoozedUntil: now - 2 * day }),
      ...base,
    }),
  ).toBe(false);
  expect(
    P.shouldAutoSettleThread({
      thread: th(),
      ...base,
      keepPullRequests: true,
      hasPullRequest: true,
    }),
  ).toBe(false);
  expect(P.threadLastActivityMs(th())).toBe(now - 20 * day);
});

test("auto-settle sweep settles idle persisted threads on load", async () => {
  const now = Date.now();
  const day = 86400000;
  const mk = (id: string, title: string, ageDays: number) => ({
    id,
    projectId: "p-t1code",
    title,
    status: "idle",
    createdAt: now - ageDays * day,
    updatedAt: "now",
    branch: "main",
    model: "opencode (demo)",
    messages: [
      { id: id + "-m1", role: "user", text: "hi", createdAt: now - ageDays * day },
    ],
  });
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [mk("t-old", "Old idle thread", 30), mk("t-fresh", "Fresh thread", 1)],
        selectedId: "t-fresh",
        sessions: {},
      }),
      "t1code-nsh.thread-defaults.v1": JSON.stringify({ sidebarAutoSettleAfterDays: 7 }),
    },
  });
  await app.waitUntil(() => {
    const threads = JSON.parse(app.storage()[STORAGE_KEY] ?? "{}").threads ?? [];
    const old = threads.find((t: { id: string }) => t.id === "t-old");
    const fresh = threads.find((t: { id: string }) => t.id === "t-fresh");
    return old?.settled === true && fresh?.settled !== true;
  });
});

test("expanded image viewer zoom toggles by click fit to double (transform scale)", async () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-img",
            projectId: "p-t1code",
            title: "Image test",
            status: "idle",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              {
                id: "m1",
                role: "user",
                text: "look",
                createdAt: Date.now() - 1000,
                attachments: [
                  { name: "a.png", mime: "image/png", size: 100, dataUrl: png },
                ],
              },
            ],
          },
        ],
        selectedId: "t-img",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("look"));
  await app.press("a.png");
  await app.waitUntil(() => (app.layout("id:expanded-image")?.width ?? 0) > 0);
  const before = app.layout("id:expanded-image")?.width ?? 0;
  expect(before).toBeGreaterThan(0);
  await app.press("id:expanded-image");
  // Transform scale does not change layout size (original ZoomableImage
  // also scales visually); the image stays laid out at the same box.
  await new Promise((r) => setTimeout(r, 300));
  expect(app.layout("id:expanded-image")).toBeTruthy();
  expect(Math.abs((app.layout("id:expanded-image")?.width ?? 0) - before) < 4).toBe(true);
  await app.press("id:expanded-image");
  await new Promise((r) => setTimeout(r, 300));
  expect(app.layout("id:expanded-image")).toBeTruthy();
});

test("keybindings: new thread, pin and thread cycle wired", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const rawThreads = () => JSON.parse(app.storage()[STORAGE_KEY] ?? "{}");
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  // A new thread is an unsent draft: no sidebar record until it is sent.
  await app.waitUntil(() => app.texts().some((x) => x.includes("What should we build in")));
  // Only the chat header names it; no sidebar row yet.
  expect(app.texts().filter((x) => x === "Untitled thread").length).toBe(1);
  await app.type("Ask anything. @ files, $ skills, / commands", "Pin this thread please");
  await app.press("Send message");
  await app.waitUntil(
    () =>
      app.texts().some((x) => x.includes("Demo reply")) ||
      app.texts().some((x) => x.includes("OpenCode unavailable")),
    { timeout: 30000 },
  );
  await app.keyboard.press("mod+shift+p");
  await app.waitUntil(() =>
    (rawThreads().threads ?? []).some(
      (t: { title: string; pinned?: boolean }) =>
        t.title === "Pin this thread please" && t.pinned === true,
    ),
  );
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().some((x) => x.includes("What should we build in")));
  const selBefore = rawThreads().selectedId as string;
  await app.keyboard.press("mod+shift+]");
  await app.waitUntil(() => rawThreads().selectedId !== selBefore);
});

test("icon set covers the original lucide names incl. refresh-cw", async () => {
  const { lucideIconNames } = await import("./src/Icon");
  const names = lucideIconNames();
  expect(names.length).toBeGreaterThanOrEqual(240);
  for (const required of ["refresh-cw", "zap", "triangle-alert", "anchor", "gauge", "workflow"]) {
    expect(names).toContain(required);
  }
});

test("browser sidecar helpers: reveal decision, candidates, MCP script surface", async () => {
  const S = await import("./src/browserSidecar");
  const base = { autoShow: true, force: false, panelShowsTab: false, panelOpen: false };
  expect(S.decideReveal(base)).toBe("float");
  expect(S.decideReveal({ ...base, panelShowsTab: true, panelOpen: true })).toBe("none");
  expect(S.decideReveal({ ...base, force: true, panelShowsTab: true, panelOpen: true })).toBe(
    "focus-panel",
  );
  expect(S.decideReveal({ ...base, autoShow: false })).toBe("none");
  expect(S.decideReveal({ ...base, autoShow: false, force: true })).toBe("float");
  expect(S.decideReveal({ ...base, panelShowsTab: true, panelOpen: false })).toBe("float");
  expect(S.sidecarBaseUrl(8791)).toBe("http://127.0.0.1:8791");
  expect(S.frameDataUrl("QUJD")).toBe("data:image/jpeg;base64,QUJD");
  const candidates = S.sidecarBinaryCandidates("/Users/test", "/data/app");
  expect(candidates[0]).toBe("/data/app/browser-server/t1code-browser-server");
  expect(candidates[1]).toContain("ext/browser-server/target/release/t1code-browser-server");
  const toolNames = [
    "preview_status",
    "preview_open",
    "preview_navigate",
    "preview_snapshot",
    "preview_act",
    "preview_evaluate",
    "preview_wait_for",
    "preview_resize",
    "preview_set_appearance",
    "preview_dialog",
    "preview_recording_start",
    "preview_recording_stop",
  ];
  for (const name of toolNames) {
    expect(S.BROWSER_MCP_SCRIPT).toContain(name);
    expect(S.BROWSER_PI_EXTENSION_SOURCE).toContain(name);
  }
  expect(S.BROWSER_PI_EXTENSION_SOURCE).toContain("registerTool");
});

test("browser panel hides agent toggle when sidecar is unavailable", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Toggle right panel");
  await app.press("Browser");
  await app.waitUntil(() => app.texts().some((x) => x.includes("No preview yet")));
  expect(app.texts().includes("Agent browser")).toBe(false);
});

test("usage aggregation prices buckets and formats like the original", async () => {
  const U = await import("./src/usageScan");
  expect(U.formatTokenCount(587000000)).toBe("587M");
  expect(U.formatTokenCount(2980000)).toBe("2.98M");
  expect(U.formatTokenCount(937000)).toBe("937K");
  expect(U.formatTokenCount(1500)).toBe("1.50K");
  expect(U.formatTokenCount(6400000)).toBe("6.40M");
  expect(U.formatTokenCount(41500000)).toBe("41.5M");
  expect(U.formatTokenCount(3100000000)).toBe("3.10B");
  expect(U.formatTokenCount(999999)).toBe("1M");
  expect(U.formatPercentShare(0.406)).toBe("40.6%");
  expect(U.formatPercentShare(0.0005)).toBe("<0.1%");
  expect(U.formatPercentShare(0.99995)).toBe(">99.9%");
  expect(U.formatPercentShare(1)).toBe("100.0%");
  expect(U.formatPercentShare(0)).toBe("0.0%");
  const scale = U.chartNiceScale(25, 4, 0.01);
  expect(scale.max).toBe(30);
  expect(scale.ticks).toEqual([0, 10, 20, 30]);
  const smooth = U.chartSmoothPath([{ x: 0, y: 260 }, { x: 480, y: 100 }, { x: 960, y: 260 }]);
  expect(smooth.startsWith("M0,260")).toBe(true);
  expect(smooth.includes(" C")).toBe(true);
  expect(smooth.endsWith("960,260")).toBe(true);
  expect(U.formatTokenCount(42)).toBe("42");
  const rates = U.parseLiteLlmRates({
    "gpt-x": {
      input_cost_per_token: 0.000003,
      output_cost_per_token: 0.000015,
      cache_read_input_token_cost: 0.0000003,
      cache_creation_input_token_cost: 0.00000375,
    },
    "no-price": { max_tokens: 100 },
  });
  expect(rates["gpt-x"]).toEqual({ input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 });
  expect(rates["no-price"]).toBe(undefined);
  expect(U.ratesForModel("prov/gpt-x", rates, {})?.input).toBe(3);
  expect(U.ratesForModel("gpt-x", rates, { "gpt-x": { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 } })?.input).toBe(9);
  const scan = {
    startMs: 0,
    nowMs: 86400000,
    hourly: true,
    providers: {
      opencode: {
        sessions: 3,
        buckets: [
          { bucketMs: 3600000, model: "gpt-x", input: 1000, cachedInput: 100000, cacheWrite: 0, output: 500, records: 5 },
          { bucketMs: 7200000, model: "gpt-x", input: 0, cachedInput: 0, cacheWrite: 2000, output: 100, records: 2 },
          { bucketMs: 3600000, model: "free-model", input: 10, cachedInput: 0, cacheWrite: 0, output: 5, records: 3 },
        ],
      },
      pi: { sessions: 1, buckets: [{ bucketMs: 3600000, model: "gpt-x", input: 100, cachedInput: 0, cacheWrite: 0, output: 0, records: 1 }] },
    },
  } as never;
  const agg = U.aggregateUsage(scan, rates, {}, new Set());
  // m1 cost: (1000*3 + 100000*0.3 + 500*15)/1e6 = 0.0405 ; + (2000*3.75+100*15)/1e6 = 0.009
  const oc = agg.providers.find((p) => p.provider === "opencode");
  expect(Math.abs((oc?.costInput ?? -1) - 0.003) < 1e-9).toBe(true);
  expect(Math.abs((oc?.costCacheRead ?? -1) - 0.03) < 1e-9).toBe(true);
  expect(Math.abs((oc?.costCacheWrite ?? -1) - 0.0075) < 1e-9).toBe(true);
  expect(Math.abs((oc?.costOutput ?? -1) - 0.009) < 1e-9).toBe(true);
  expect(Math.abs(agg.unpricedShare - 3 / 11) < 1e-9).toBe(true);
  const ocCost = oc?.costUsd ?? -1;
  expect(ocCost > 0.0494 && ocCost < 0.0496).toBe(true);
  expect(agg.providers.find((p) => p.provider === "opencode")?.processed).toBe(103615);
  expect(agg.providers.find((p) => p.provider === "opencode")?.costKnown).toBe(false);
  expect(agg.sessions).toBe(4);
  expect(agg.buckets).toHaveLength(2);
  expect(agg.buckets[0].byProvider.opencode.tokens).toBe(101515);
  const hidden = U.aggregateUsage(scan, rates, {}, new Set(["pi"]));
  expect(hidden.providers.map((p) => p.provider)).toEqual(["opencode"]);
  expect(hidden.sessions).toBe(3);
  const overrides = U.parsePriceOverrides(JSON.stringify({ m1: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }));
  expect(overrides.m1).toEqual({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 });
  expect(U.parsePriceOverrides("garbage")).toEqual({});
  // Server-priced buckets (environment server with rates supplied) keep
  // their components and stay "known" even with an empty local table.
  const pricedScan = {
    startMs: 0,
    nowMs: 86400000,
    hourly: true,
    providers: {
      opencode: {
        sessions: 1,
        buckets: [
          {
            bucketMs: 3600000,
            model: "gpt-x",
            input: 1000,
            cachedInput: 100000,
            cacheWrite: 0,
            output: 500,
            records: 5,
            costInput: 0.003,
            costCacheRead: 0.03,
            costCacheWrite: 0,
            costOutput: 0.0075,
            costUsd: 0.0405,
            cacheSavingsUsd: 0.27,
          },
        ],
      },
    },
  } as never;
  const pricedAgg = U.aggregateUsage(pricedScan, {}, {}, new Set());
  const pricedTotal = pricedAgg.providers[0];
  expect(Math.abs((pricedTotal?.costUsd ?? -1) - 0.0405) < 1e-9).toBe(true);
  expect(Math.abs((pricedTotal?.cacheSavingsUsd ?? -1) - 0.27) < 1e-9).toBe(true);
  expect(pricedTotal?.costKnown).toBe(true);
  expect(pricedAgg.unpricedShare).toBe(0);
});

test("usage merge: environment scans concatenate buckets and sum sessions", async () => {
  const U = await import("./src/usageScan");
  const one = {
    startMs: 100,
    nowMs: 200,
    hourly: true,
    providers: {
      codex: { sessions: 2, buckets: [{ bucketMs: 1, model: "gpt", input: 4, cachedInput: 0, cacheWrite: 0, output: 1, records: 1 }] },
    },
  };
  const two = {
    startMs: 50,
    nowMs: 300,
    hourly: true,
    providers: {
      codex: { sessions: 3, buckets: [{ bucketMs: 2, model: "gpt", input: 8, cachedInput: 0, cacheWrite: 0, output: 2, records: 1 }] },
      claude: { sessions: 1, buckets: [] },
    },
  };
  const merged = U.mergeRawUsageScans([one, null, two]);
  expect(merged?.startMs).toBe(50);
  expect(merged?.nowMs).toBe(300);
  expect(merged?.hourly).toBe(true);
  expect(merged?.providers.codex?.sessions).toBe(5);
  expect(merged?.providers.codex?.buckets.length).toBe(2);
  expect(merged?.providers.claude?.sessions).toBe(1);
  expect(U.mergeRawUsageScans([null, undefined])).toBeNull();
  expect(U.mergeRawUsageScans([])).toBeNull();
  // Without the environment server the scan falls back to the python broker.
  expect(await U.runUsageScanViaServer(1)).toBe(null);
  // Mixed windows are not hourly (the page only offers one window at a time).
  const mixed = U.mergeRawUsageScans([{ ...one, hourly: false }, two]);
  expect(mixed?.hourly).toBe(false);
});

test("usage limits: accounts pool per window weighted by plan capacity", async () => {
  const L = await import("./src/usageLimits");
  const win = (
    kind: string,
    id: string,
    usedPercent: number,
    extra: Record<string, unknown> = {},
  ) => ({ id, kind, label: kind + " limit", usedPercent, ...extra });
  const plus = {
    id: "a",
    driver: "codex",
    email: "a@x",
    plan: "ChatGPT Plus Subscription",
    windows: [win("session", "session", 40)],
  };
  const pro = {
    id: "b",
    driver: "codex",
    email: "b@x",
    plan: "ChatGPT Pro 100 Subscription",
    windows: [win("session", "session", 60), win("weekly", "weekly", 20)],
  };
  const pools = L.poolLimitAccounts([plus, pro]);
  expect(pools.length).toBe(1);
  expect(pools[0]?.accountCount).toBe(2);
  // (40*1 + 60*5) / 6 = 56.67 -> 57; the weekly window only the Pro reports.
  expect(pools[0]?.windows.map((entry) => entry.key)).toEqual(["session", "weekly"]);
  expect(pools[0]?.windows[0]?.usedPercent).toBe(57);
  expect(pools[0]?.windows[1]?.usedPercent).toBe(20);
  expect(pools[0]?.windows[0]?.members.length).toBe(2);
  expect(L.limitPoolDetail(pools[0]!.windows[0]!)).toBe("a@x 40% · b@x 60%");
  // A lone account keeps its own percent and has no detail line.
  const solo = L.poolLimitAccounts([pro]);
  expect(solo[0]?.windows[0]?.usedPercent).toBe(60);
  expect(L.limitPoolDetail(solo[0]!.windows[0]!)).toBe(null);
  // Claude weights the session window only; codex weights session and weekly.
  expect(L.limitPlanWeight("claudeAgent", "Max", "session")).toBe(5);
  expect(L.limitPlanWeight("claudeAgent", "Max", "weekly")).toBe(1);
  expect(L.limitPlanWeight("codex", "ChatGPT Pro 200 Subscription", "weekly")).toBe(20);
  expect(L.limitPlanWeight("opencode", "Max", "session")).toBe(1);
  expect(L.limitPlanWeight("codex", undefined, "session")).toBe(1);
  // Codex ids name slots (pool by kind); other drivers pool by window id.
  expect(L.limitPoolKey("claudeAgent", win("session", "five-hour", 0))).toBe(
    "session:five-hour",
  );
  expect(L.limitPoolKey("codex", win("session", "x", 0))).toBe("session");
  // Percent values clamp, and an unavailable account still pools.
  const clamped = L.poolLimitAccounts([
    { id: "c", driver: "cursor", windows: [win("other", "o", -5)] },
  ]);
  expect(clamped[0]?.windows[0]?.usedPercent).toBe(0);
  const blocked = L.poolLimitAccounts([
    {
      id: "d",
      driver: "claudeAgent",
      plan: "Pro",
      unavailable: { reason: "auth", message: "Sign in again." },
      windows: [win("session", "s", 10)],
    },
  ]);
  expect(blocked[0]?.unavailable).toBe("Sign in again.");
  // Reset credits sum across the pool; the earliest expiry wins.
  const withCredits = L.poolLimitAccounts([
    {
      id: "e",
      driver: "codex",
      plan: "ChatGPT Plus Subscription",
      windows: [win("session", "session", 10)],
      resetCredits: { availableCount: 2, nextExpiresAt: "2027-01-01T00:00:00Z" },
    },
    {
      id: "f",
      driver: "codex",
      plan: "ChatGPT Pro 100 Subscription",
      windows: [win("session", "session", 20)],
      resetCredits: { availableCount: 1, nextExpiresAt: "2026-12-20T00:00:00Z" },
    },
  ]);
  expect(withCredits[0]?.resetCredits).toEqual({
    available: 3,
    nextExpiresAt: "2026-12-20T00:00:00Z",
  });
  expect(
    L.poolLimitAccounts([
      { id: "g", driver: "claudeAgent", windows: [win("session", "s", 10)] },
    ])[0]?.resetCredits,
  ).toBeUndefined();
  // Codex limits are managed on ChatGPT (original CHATGPT_USAGE_URL).
  expect(L.CHATGPT_USAGE_URL).toBe("https://chatgpt.com/#settings/Usage");
});

test("usage page: the environment filter lists this machine", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Usage");
  await app.waitUntil(() => app.texts().includes("Past 24h"));
  await app.press("label:Usage environment filter");
  await app.waitUntil(() => app.texts().includes("This machine (local scan)"));
  await app.press("This machine (local scan)");
  await app.waitUntil(() => app.texts().includes("This machine (local scan)"));
  // Headless cannot spawn the scan broker; the filter reports it per machine.
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Could not read local usage history")),
  );
});

test("usage page opens from sidebar and degrades without a spawnable broker", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Usage");
  await app.waitUntil(() => app.texts().includes("Past 24h"));
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("Could not read local usage history")),
  );
  await app.press("id:usage-close");
  await new Promise((r) => setTimeout(r, 800));
  expect(app.texts().includes("Past 24h")).toBe(false);
});

test("github parsers map gh json and remotes like the original rows", async () => {
  const A = await import("./src/agent");
  expect(A.parseGitRemoteRepo("https://github.com/Lazy-Hand/t1code-nsh.git")).toEqual({
    host: "github.com",
    repo: "Lazy-Hand/t1code-nsh",
  });
  expect(A.parseGitRemoteRepo("git@github.com:pingdotgg/t3code.git")?.repo).toBe("pingdotgg/t3code");
  expect(A.parseGitRemoteRepo("https://github.com/onlyowner")).toBe(null);
  expect(A.parseGitRemoteRepo("/local/path")).toBe(null);
  const ctx = { host: "github.com", repository: "pingdotgg/t3code", projectId: "p1", projectTitle: "t3code" };
  const prs = A.parseGhPullRequests(
    [
      {
        number: 55299,
        title: "feat(cli): show who sent each message",
        state: "OPEN",
        isDraft: false,
        author: { login: "maria-rcks", name: "Maria" },
        labels: [{ name: "vouch:trusted", color: "0e8a16", description: null }],
        additions: 4,
        deletions: 0,
        createdAt: "2026-12-14T01:00:00Z",
        updatedAt: "2026-12-14T02:00:00Z",
        url: "https://github.com/pingdotgg/t3code/pull/55299",
        headRefName: "feat/x",
        baseRefName: "main",
        reviewDecision: "APPROVED",
        reviewRequests: [{ login: "Lazy-Hand" }],
        mergeable: "MERGEABLE",
        statusCheckRollup: [{ __typename: "CheckRun", name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }],
      },
      {
        number: 7,
        title: "draft one",
        state: "OPEN",
        isDraft: true,
        author: { login: "bob" },
        labels: [],
        additions: 0,
        deletions: 0,
        createdAt: "",
        updatedAt: "",
        url: "",
        headRefName: "b",
        baseRefName: "main",
        reviewDecision: "",
        reviewRequests: [],
        mergeable: "CONFLICTING",
        statusCheckRollup: [{ __typename: "CheckRun", name: "ci", status: "IN_PROGRESS", conclusion: "" }],
      },
    ],
    ctx,
  );
  expect(prs).toHaveLength(2);
  expect(prs[0].state).toBe("open");
  expect(prs[0].reviewDecision).toBe("approved");
  expect(prs[0].checksState).toBe("passing");
  expect(prs[0].reviewRequestLogins).toEqual(["Lazy-Hand"]);
  expect(prs[0].labels[0]).toEqual({ name: "vouch:trusted", color: "0e8a16", description: null });
  expect(prs[1].isDraft).toBe(true);
  expect(prs[1].mergeable).toBe("conflicting");
  expect(prs[1].checksState).toBe("pending");
  expect(prs[1].reviewDecision).toBe(null);
  expect(A.ghChecksState([{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }])).toBe("failing");
  expect(A.ghChecksState([])).toBe(null);
  const issues = A.parseGhIssues(
    [
      {
        number: 55387,
        title: "Antigravity usage card",
        state: "OPEN",
        stateReason: null,
        author: { login: "hiee3" },
        labels: [{ name: "bug", color: "d73a4a", description: "broken" }],
        assignees: [{ login: "Lazy-Hand" }],
        comments: [{}, {}],
        createdAt: "2026-12-14T01:00:00Z",
        updatedAt: "2026-12-14T02:00:00Z",
        url: "https://github.com/pingdotgg/t3code/issues/55387",
      },
    ],
    ctx,
  );
  expect(issues).toHaveLength(1);
  expect(issues[0].state).toBe("open");
  expect(issues[0].commentCount).toBe(2);
  expect(issues[0].assignees).toEqual(["Lazy-Hand"]);
  expect(A.parseGhPullRequests("nope", ctx)).toEqual([]);
});

test("github graphql pages parse nodes and cursors", async () => {
  const A = await import("./src/agent");
  const ctx = { host: "github.com", repository: "pingdotgg/t3code", projectId: "p1", projectTitle: "t3code" };
  const prPage = A.parseGhGraphqlPrPage(
    {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: true, endCursor: "CUR2" },
            nodes: [
              {
                number: 42,
                title: "feat: x",
                state: "OPEN",
                isDraft: false,
                author: { login: "maria-rcks" },
                labels: { nodes: [{ name: "size:S", color: "cccccc", description: null }] },
                additions: 10,
                deletions: 2,
                createdAt: "2026-12-14T01:00:00Z",
                updatedAt: "2026-12-14T02:00:00Z",
                url: "https://github.com/pingdotgg/t3code/pull/42",
                headRefName: "feat/x",
                baseRefName: "main",
                reviewDecision: "APPROVED",
                mergeable: "MERGEABLE",
                reviewRequests: { nodes: [{ requestedReviewer: { login: "Lazy-Hand" } }] },
                statusCheckRollup: {
                  contexts: {
                    nodes: [
                      { __typename: "CheckRun", name: "ci", status: "COMPLETED", conclusion: "SUCCESS" },
                      { __typename: "StatusContext", context: "deploy", state: "PENDING" },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    },
    ctx,
  );
  expect(prPage.hasNextPage).toBe(true);
  expect(prPage.endCursor).toBe("CUR2");
  expect(prPage.items).toHaveLength(1);
  expect(prPage.items[0].envId).toBe("local");
  expect(prPage.items[0].reviewRequestLogins).toEqual(["Lazy-Hand"]);
  expect(prPage.items[0].checksState).toBe("pending");
  expect(prPage.items[0].labels[0].name).toBe("size:S");
  const issuePage = A.parseGhGraphqlIssuePage(
    {
      data: {
        repository: {
          issues: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                number: 55387,
                title: "Antigravity usage card",
                state: "OPEN",
                stateReason: null,
                author: { login: "hiee3" },
                labels: { nodes: [] },
                assignees: { nodes: [{ login: "Lazy-Hand" }] },
                comments: { totalCount: 6 },
                createdAt: "2026-12-14T01:00:00Z",
                updatedAt: "2026-12-14T02:00:00Z",
                url: "https://github.com/pingdotgg/t3code/issues/55387",
              },
            ],
          },
        },
      },
    },
    ctx,
  );
  expect(issuePage.items[0].commentCount).toBe(6);
  expect(issuePage.items[0].assignees).toEqual(["Lazy-Hand"]);
  expect(A.parseGhGraphqlPrPage({}, ctx)).toEqual({ items: [], endCursor: null, hasNextPage: false });
});

test("provider probes: shim detection and the persisted real path", async () => {
  const A = await import("./src/agent");
  const P = await import("./src/persistence");
  // A mise shim is named after the tool; the launcher shows through the target.
  expect(A.binaryShimName("/Users/x/.local/share/mise/shims/opencode")).toBe(null);
  expect(A.binaryShimName("/opt/homebrew/bin/mise")).toBe("mise");
  expect(A.binaryShimName("/Users/x/.volta/bin/volta-shim")).toBe("volta");
  expect(A.binaryShimName("/Users/x/.aqua/bin/aqua-proxy")).toBe("aqua");
  expect(A.binaryShimName("/opt/homebrew/bin/opencode")).toBe(null);
  expect(A.binaryShimName("")).toBe(null);
  // The fingerprint changes when the binary's size or mtime does.
  expect(A.localBinaryFingerprint("/opt/bin/opencode", 42, 1700.9)).toBe(
    "/opt/bin/opencode:42:1700",
  );
  expect(A.localBinaryFingerprint("/opt/bin/opencode", 43, 1700.9)).not.toBe(
    A.localBinaryFingerprint("/opt/bin/opencode", 42, 1700.9),
  );
  const parsed = P.parseProviderProbes(
    JSON.stringify({
      opencode: {
        path: "/Users/x/.local/share/mise/shims/opencode",
        version: "1.2.3",
        authenticated: true,
        authDetail: null,
        realPath: "/opt/homebrew/Cellar/opencode/1.2.3/bin/opencode",
        shim: "mise",
        fingerprint: "/opt/homebrew/Cellar/opencode/1.2.3/bin/opencode:9:1700",
        at: 5,
      },
    }),
  );
  expect(parsed.opencode?.shim).toBe("mise");
  expect(parsed.opencode?.realPath).toBe(
    "/opt/homebrew/Cellar/opencode/1.2.3/bin/opencode",
  );
  expect(parsed.opencode?.fingerprint).toBe(
    "/opt/homebrew/Cellar/opencode/1.2.3/bin/opencode:9:1700",
  );
  const junk = P.parseProviderProbes(
    JSON.stringify({ opencode: { shim: "nope", realPath: 4, fingerprint: 7 } }),
  );
  expect(junk.opencode?.shim).toBe(null);
  expect(junk.opencode?.realPath).toBe(null);
  expect(junk.opencode?.fingerprint).toBe(null);
});

test("fix failing checks: the prompt lists failures and their logs", async () => {
  const G = await import("./src/GitHubPages");
  const detail = {
    url: "https://github.com/acme/app/pull/12",
    checks: [
      { name: "build", status: "failure" as const, detailsUrl: "https://ci/1" },
      { name: "lint", status: "success" as const },
      { name: "codeql", status: "action-required" as const },
    ],
  };
  const prompt = G.fixChecksPrompt(detail, 12);
  expect(prompt).toContain("pull request #12");
  expect(prompt).toContain("https://github.com/acme/app/pull/12");
  expect(prompt).toContain("build (failure) https://ci/1");
  expect(prompt).toContain("codeql (action-required)");
  expect(prompt?.includes("lint")).toBe(false);
  expect(prompt?.includes("Run")).toBe(false);
  expect(
    G.fixChecksPrompt({ url: "", checks: [{ name: "a", status: "success" }] }),
  ).toBe(null);
  expect(G.fixChecksPrompt({ url: "", checks: [] })).toBe(null);
  // Without a number the prompt still names the change request by URL.
  expect(G.fixChecksPrompt(detail)?.includes("this pull request")).toBe(true);
  // The Checks summary counts every state.
  expect(G.pullRequestChecksSummary(detail.checks)).toEqual({
    total: 3,
    passed: 1,
    failing: 1,
    pending: 0,
    actionRequired: 1,
    skipped: 0,
    cancelled: 0,
  });
  expect(
    G.pullRequestChecksSummary([
      { status: "skipped" },
      { status: "cancelled" },
      { status: "pending" },
    ]),
  ).toMatchObject({ skipped: 1, cancelled: 1, pending: 1, total: 3 });
  expect(G.pullRequestChecksSummary([])).toBe(null);
});

test("auto-merge: gh command and autoMergeRequest parsing", async () => {
  const A = await import("./src/agent");
  expect(A.autoMergeCommand("owner/repo", 12, true)).toBe(
    "pr merge 12 --repo 'owner/repo' --auto",
  );
  expect(A.autoMergeCommand("owner/repo", 12, false)).toBe(
    "pr merge 12 --repo 'owner/repo' --disable-auto",
  );
  expect(A.parseAutoMergeMethod({ mergeMethod: "SQUASH" })).toBe("squash");
  expect(A.parseAutoMergeMethod({ mergeMethod: "REBASE" })).toBe("rebase");
  expect(A.parseAutoMergeMethod({ mergeMethod: "MERGE" })).toBe("merge");
  expect(A.parseAutoMergeMethod(null)).toBe(null);
  expect(A.parseAutoMergeMethod({})).toBe(null);
  expect(A.parseAutoMergeMethod({ mergeMethod: "MERGE_QUEUE" })).toBe(null);
});

test("pull requests and issues pages degrade when gh is unavailable", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Pull requests");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Could not load pull requests")));
  await app.press("label:Issues");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Could not load issues")));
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


test("usage sources parse, convert windows, and add persists", async () => {
  const P = await import("./src/persistence");
  const A = await import("./src/agent");
  const parsed = P.parseUsageSources(
    JSON.stringify([
      { id: "r1", kind: "relay", name: "Relay A", url: "https://relay.example.com" },
      { id: "h1", kind: "http", label: "HTTP B", url: "https://h.example.com", key: "tok", enabled: false },
      { nope: true },
    ]),
  );
  expect(parsed.length).toBe(2);
  expect(parsed[0]).toMatchObject({ kind: "cliproxy", label: "Relay A", key: "", enabled: true });
  expect(parsed[1]).toMatchObject({ kind: "http", label: "HTTP B", key: "tok", enabled: false });
  expect(P.sourceIdFromUrl("https://relay.example.com/", parsed, "cliproxy")).toBe(
    "cliproxy-relay.example.com",
  );
  expect(P.sourceIdFromUrl("https://relay.example.com", parsed, "cliproxy")).toBe("r1");
  expect(
    P.sourceIdFromUrl(
      "https://relay.example.com",
      [{ ...parsed[0], id: "cliproxy-relay.example.com", url: "https://other.example.com" }],
      "cliproxy",
    ),
  ).toBe("cliproxy-relay.example.com-2");
  expect(A.cliproxyManagementUrl("https://hub.example.ts.net:8318/management.html", "auth-files")).toBe(
    "https://hub.example.ts.net:8318/v0/management/auth-files",
  );
  expect(A.codexPlanLabel("plus")).toBe("ChatGPT Plus Subscription");
  expect(A.codexPlanLabel("prolite")).toBe("ChatGPT Pro 100 Subscription");
  const codexWindows = A.codexRateLimitsToWindows({
    planType: "plus",
    primary: { usedPercent: 23.4, resetsAt: 1700000000, windowDurationMins: 300 },
    secondary: { usedPercent: 105, resetsAt: null, windowDurationMins: 10080 },
  });
  expect(codexWindows.map((w) => [w.id, w.kind, w.usedPercent])).toEqual([
    ["primary", "session", 23.4],
    ["secondary", "weekly", 100],
  ]);
  const freeWindows = A.codexRateLimitsToWindows({
    planType: "free",
    primary: { usedPercent: 50 },
  });
  expect(freeWindows[0].kind).toBe("monthly");
  const claudeParsed = A.claudeHubUsageToWindows({
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 12, resets_at: "2026-12-13T15:00:00Z" },
      seven_day: { utilization: null },
      model_scoped: [{ display_name: "Opus", utilization: 44, resets_at: null }],
      extra_usage: { is_enabled: true, used_credits: 250, monthly_limit: 1000, utilization: 99 },
    },
  });
  expect(claudeParsed.windows.map((w) => w.id)).toEqual(["five_hour", "seven_day_opus", "monthly_spend"]);
  expect(claudeParsed.windows[2].usedPercent).toBe(25);
  expect(A.claudeHubUsageToWindows({ rate_limits_available: false }).unavailable?.reason).toBe("unsupported");
  const grokWindows = A.grokUsageToWindows({
    config: {
      creditUsagePercent: 33.3,
      currentPeriod: {
        type: "USAGE_PERIOD_TYPE_WEEKLY",
        start: "2026-12-07T00:00:00Z",
        end: "2026-12-14T00:00:00Z",
      },
    },
  });
  expect(grokWindows).toHaveLength(1);
  expect(grokWindows[0]).toMatchObject({ id: "subscription", kind: "weekly", windowDurationMins: 10080 });
  expect(
    A.grokUsageToWindows({
      config: {
        currentPeriod: {
          type: "USAGE_PERIOD_TYPE_MONTHLY",
          start: "2026-12-01T00:00:00Z",
          end: "2026-12-31T00:00:00Z",
        },
      },
    })[0].usedPercent,
  ).toBe(0);
  const quota = A.parseHttpQuotaResponse({
    version: 1,
    accounts: [
      {
        id: "a1",
        label: "Acct 1",
        windows: [{ id: "w1", kind: "weekly", label: "Weekly", usedPercent: 150, resetsAt: "2026-12-20T00:00:00Z" }],
      },
    ],
  });
  expect(quota).toHaveLength(1);
  expect(quota![0].windows[0].usedPercent).toBe(100);
  expect(A.parseHttpQuotaResponse({ version: 2, accounts: [] })).toBe(null);
  const files = A.parseCliproxyAuthFiles({
    files: [
      {
        id: "f1",
        auth_index: "0",
        provider: "codex",
        email: "a@example.com",
        id_token: { chatgpt_account_id: "ws-1", plan_type: "plus" },
      },
      { id: "f2", auth_index: "1", provider: "claude", disabled: true },
      { bad: true },
    ],
  });
  expect(files).toHaveLength(2);
  expect(files[0]).toMatchObject({ email: "a@example.com", chatgptAccountId: "ws-1", planType: "plus" });
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Providers");
  await app.waitUntil(() => app.texts().includes("Usage data providers"));
  await app.press("Add hub");
  await app.paste("label:Hub URL", { text: "https://hub.example.com:8318" });
  await app.paste("label:Management key", { text: "secret-key" });
  await app.press("Add hub >> nth=1");
  await app.waitUntil(() =>
    (app.storage()[USAGE_SOURCES_KEY] ?? "").includes("cliproxy-hub.example.com-8318"),
  );
  await app.waitUntil(() => app.texts().some((x) => x.includes("CLI Proxy")));
  // Remove goes through the inline confirm with the original copy.
  await app.press("label:Remove");
  await app.waitUntil(() => app.texts().some((x) => x.includes("removed from this environment")));
  await app.press("label:Remove");
  await app.waitUntil(() => !(app.storage()[USAGE_SOURCES_KEY] ?? "").includes("hub.example.com"));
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
  await app.press("label:Open preview in right panel");
  await app.waitUntil(() => app.texts().includes("Local App"));
});

test("browser preview menu: Appearance submenu and inline zoom row", async () => {
  const { BROWSER_TABS_KEY } = await import("./src/BrowserPanel");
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
  await app.press("label:Preview menu");
  await app.waitUntil(() => app.texts().includes("Appearance"));
  expect(app.texts()).toContain("Zoom");
  await app.waitUntil(() => app.texts().includes("100%"));
  await app.press("label:Zoom out");
  await app.waitUntil(() => app.texts().includes("90%"));
  await app.press("label:Reset zoom");
  await app.waitUntil(() => app.texts().includes("100%"));
  // The Appearance submenu lists the three schemes with the current one checked.
  await app.press("Appearance");
  await app.waitUntil(() => app.texts().includes("Light") && app.texts().includes("Dark"));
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

  await openPanelTab(app);
  await app.press("Linked items");
  await app.waitUntil(() => app.texts().includes("#108"));

  await openPanelTab(app);
  await app.press("Devices");
  await app.waitUntil(() => app.texts().includes("Open Devices settings"));

  await openPanelTab(app);
  await app.press("Side chat");
  await app.type("id:side-chat-input", "side note alpha");
  await app.press("id:side-chat-send");
  // The prompt starts a real side chat fork and lands in the pane;
  // the main composer stays untouched.
  await app.waitUntil(() => app.texts().includes("side note alpha"));
  expect((app.value("id:composer-input") ?? "").includes("side note alpha")).toBe(false);

  // Close the 4 opened tabs to return to the Open panel launcher. The strip
  // re-lays out after each close, so let it settle before the next press.
  for (let i = 0; i < 4; i++) {
    await app.wait(120);
    await app.press("label:Close tab >> nth=0");
  }
  await app.waitUntil(() => app.texts().includes("Open panel"));

  // Regression: opening Browser from empty state creates only 1 tab; opening a second tab
  // and closing Browser once removes Browser immediately without needing a second click.
  await app.press("Browser");
  await app.waitUntil(() => app.texts().includes("No preview yet"));
  expect(app.texts().includes("Terminal")).toBe(false);
  await openPanelTab(app);
  await app.press("Terminal");
  await app.waitUntil(() => app.texts().some((x) => x.includes("PTY")));
  // Now openTabs is [Browser, Terminal]; closing tab 0 (Browser) once must remove Browser completely.
  await app.wait(150);
  await app.press("label:Close tab >> nth=0");
  await app.waitUntil(() => !app.texts().includes("Browser") && app.texts().some((x) => x.includes("PTY")));
  await app.wait(150);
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
      app.texts().includes("preview · desktop only"),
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
  // Back via the scope bar (the page follows the global scope now).
  await app.press("label:Project: t1code-nsh");
  await app.press("label:All projects");
  await app.waitUntil(() =>
    app.texts().includes("Choose a project to manage its name, icon, checkouts and actions."),
  );
});

test("project model row shows the effective default model", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      "t1code-nsh.thread-defaults.v1": JSON.stringify({
        model: { providerID: "opencode", modelID: "gpt-x", label: "GPT X" },
      }),
    },
  });
  await app.press("Settings");
  await app.press("Projects >> nth=1");
  await app.press("id:settings-project-row-p-nsh");
  // No project model is stored: the row resolves the app default like the
  // original ProviderModelPicker trigger (brand icon + model label).
  await app.waitUntil(() => app.texts().includes("GPT X"));
  expect(app.texts().includes("App default")).toBe(false);
});

test("title seed fallbacks follow the UI locale", async () => {
  const { setLanguageSetting } = await import("./src/i18n");
  setLanguageSetting("zh");
  try {
    expect(deriveThreadTitle("")).toBe("新建会话");
    expect(deriveThreadTitle("", [{ name: "shot.png", mime: "image/png" }])).toBe("附加的图片");
    expect(deriveThreadTitle("", [{ name: "notes.md", mime: "text/markdown" }])).toBe(
      "文件：notes.md",
    );
  } finally {
    setLanguageSetting("en");
  }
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
  // Seeded demo thread already has messages: the composer strip shows no
  // checkout row, but the details card environment row is present (locked).
  await app.waitUntil(() => app.texts().some((x) => x.includes("Worked for")));
  expect(app.texts().filter((x) => x === "Current checkout").length).toBe(1);
  expect(app.count("label:Find in thread")).toBe(0);
  await app.press("New thread");
  await app.waitUntil(() => app.texts().includes("Projects"));
  await app.keyboard.press("Enter");
  await app.waitUntil(
    () => app.texts().filter((x) => x === "Current checkout").length >= 2,
  );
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

test("sidebar hover card: last error and running terminals rows", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    platform: "macos",
    storage: {
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-err",
            projectId: "p-t1code",
            title: "Errored thread",
            status: "idle",
            createdAt: Date.now() - 60000,
            updatedAt: "now",
            settled: false,
            pinned: false,
            archived: false,
            branch: "main",
            model: "opencode (demo)",
            lastError: "provider usage limit exceeded",
            messages: [{ id: "m1", role: "user", text: "hi", createdAt: 1700000000000 }],
          },
        ],
        selectedId: "t-err",
        sessions: {},
      }),
      "t1code-nsh.terminal-threads.v1": JSON.stringify({ "t-err": 2 }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Errored thread"));
  await app.hover("text:Errored thread >> nth=0");
  await app.wait(900);
  // Usage-limit failures read as such, and the terminal count is shown.
  await app.waitUntil(() => app.texts().includes("Usage limit reached"), { timeout: 15000 });
  expect(app.texts().includes("2 terminals running")).toBe(true);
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
  await new Promise((r) => setTimeout(r, 1500));
  expect(app.texts().includes("Pin thread")).toBe(true);
  expect(app.texts().includes("Rename thread")).toBe(true);
  expect(app.texts().includes("Archive thread")).toBe(true);
  expect(app.texts().includes("Project settings")).toBe(false);
  expect(app.texts().includes("Copy")).toBe(false);
  await app.keyboard.press("Escape");
  await app.rightClick("Ada \u00b7 Home >> nth=0");
  await new Promise((r) => setTimeout(r, 3000));
  expect(app.texts().includes("Pin thread")).toBe(true);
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
      [MODEL_PREFS_KEY]: JSON.stringify({
        models: {
          "t-desktop-rewrite": {
            providerID: "opencode",
            modelID: "big-pickle",
            label: "Big Pickle",
          },
        },
        modes: {},
        favorites: [],
      }),
    },
  });
  await app.press("Model picker");
  await app.waitUntil(() => app.texts().includes("Big Pickle"), { timeout: 15000 });
  expect(app.texts().includes("OpenCode API")).toBe(true);
  expect(app.texts().includes("OpenCode Go")).toBe(true);
  // v0.1.6: one flat list — both sub-providers' models are visible
  // immediately, distinguished only by the source badges.
  expect(app.texts().includes("DeepSeek V4 Pro")).toBe(true);
  // Favorite star is hover-only for non-favorites; ⌘N jump labels
  // sit at the row's right edge for the first nine visible models.
  expect(
    app.texts().some((x) => /1$/.test(x) && (x.includes("⌘") || x.includes("Ctrl"))),
  ).toBe(true);
  const starSel = "label:Add to favorites >> nth=0";
  await app.waitUntil(() => (app.viewStyle(starSel)?.effectiveOpacity ?? -1) === 0);
  await app.hover("text:Big Pickle >> nth=1");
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
  await app.waitUntil(() => app.texts().includes("Known broken version"));
  expect(
    app.texts().some((x) => x.includes("known to be incompatible with this T3 Code release")),
  ).toBe(true);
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

test("settings search: results replace nav, keyboard opens, clear, esc closes", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.paste("label:Search settings", { text: "timestamp" });
  await app.waitUntil(() => app.texts().includes("Time format"));
  // Nav list is replaced by results while searching.
  expect(app.texts().includes("Providers")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts().includes("In-app notifications"));
  await app.press("label:Clear settings search");
  await app.waitUntil(() => app.texts().includes("Providers"));
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.texts().includes("Search settings"));
});

test("general quit/usage rows persist; diffs pull-requests section persists", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("General");
  await app.waitUntil(() => app.texts().includes("Quit shortcut"));
  expect(app.texts().includes("Show usage consumed")).toBe(true);
  await app.press("label:Quit shortcut behavior");
  await app.press("Double press");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"confirmQuit":"double-click"'),
  );
  await app.press("label:Show usage consumed");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"usageLimitsShowUsed":true'),
  );
  await app.press("Diffs & pull requests");
  await app.waitUntil(() => app.texts().includes("Pull requests"));
  expect(app.texts().includes("Diffs")).toBe(true);
  await app.press("label:Open pull requests in T3 Code");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"pullRequestLinksOpenInApp":false'),
  );
  await app.press("label:Open subagents, pull requests, and changes panels proactively");
  await app.waitUntil(() =>
    (app.storage()[GENERAL_STORAGE_KEY] ?? "").includes('"proactivePanelsEnabled":true'),
  );
});

test("tools page: unlisted turned-off agent server shows Turn on and persists", async () => {
  const { DISABLED_AGENT_MCP_SERVERS_KEY } = await import("./src/persistence");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [DISABLED_AGENT_MCP_SERVERS_KEY]: JSON.stringify(["ghost-srv"]),
    },
  });
  await app.press("Settings");
  await app.press("Tools");
  await app.waitUntil(() => app.texts().includes("ghost-srv"));
  await app.press("label:Turn ghost-srv back on for agents in T3 Code");
  await app.waitUntil(() =>
    !(app.storage()[DISABLED_AGENT_MCP_SERVERS_KEY] ?? "").includes("ghost-srv"),
  );
});

test("terminal output: zsh PROMPT_SP end-of-line marks are stripped", async () => {
  const T = await import("./src/terminalOutput");
  const mark = "\u001b[1m\u001b[7m%\u001b[27m\u001b[1m\u001b[0m";
  expect(T.stripPromptEolMark("abc" + mark + "   \r \rHELLO")).toBe("abcHELLO");
  expect(T.stripPromptEolMark(mark + " ".repeat(10) + "\r \r")).toBe("");
  expect(T.stripPromptEolMark("plain output")).toBe("plain output");
  expect(T.stripPromptEolMark(mark + "no erase")).toBe("no erase");
});

test("environment server: runtime file, URLs and socket helpers", async () => {
  const S = await import("./src/server");
  const runtime = {
    version: 1,
    pid: 7,
    ownerId: "o-1",
    host: "mbp",
    port: 45678,
    token: "0123456789abcdef0123456789abcdef",
    serverVersion: "0.1.0",
    protocol: 1,
    started_at_ms: 1700,
    startedAt: "2026-12-15T00:00:00.000Z",
    origin: "http://127.0.0.1:45678",
  };
  expect(S.parseRuntimeInfo(JSON.stringify(runtime))).toEqual({
    schemaVersion: 1,
    pid: 7,
    ownerId: "o-1",
    host: "mbp",
    port: 45678,
    token: "0123456789abcdef0123456789abcdef",
    version: "0.1.0",
    protocol: 1,
    started_at_ms: 1700,
    startedAt: "2026-12-15T00:00:00.000Z",
    origin: "http://127.0.0.1:45678",
  });
  expect(S.parseRuntimeInfo(null)).toBe(null);
  expect(S.parseRuntimeInfo("junk")).toBe(null);
  expect(S.parseRuntimeInfo(JSON.stringify({ ...runtime, port: 0 }))).toBe(null);
  expect(S.parseRuntimeInfo(JSON.stringify({ ...runtime, token: "short" }))).toBe(null);
  expect(S.serverRuntimePath("/d")).toBe("/d/run/server-runtime.json");
  expect(S.serverBinaryPath("/d")).toBe("/d/server/t1code-nsh-server");
  const candidates = S.serverBinaryCandidates("/h", "/d");
  expect(candidates[0]).toBe("/d/server/t1code-nsh-server");
  expect(
    candidates.some((candidate) =>
      candidate.includes("/h/workspace/project/t1code-nsh/server/target/release/"),
    ),
  ).toBe(true);
  expect(S.serverUrl(45678, "/api/health")).toBe("http://127.0.0.1:45678/api/health");
  expect(S.authHeader("t")).toEqual({ Authorization: "Bearer t" });
  expect(S.serverSocketUrl(45678, "/api/terminal/stream")).toBe(
    "ws://127.0.0.1:45678/api/terminal/stream",
  );
  expect(S.SERVER_PROTOCOL).toBe(1);
  expect(S.desktopReadinessProof("secret-token", "test-challenge")).toBe(
    "1b52563145df816e714148f23cde9e320335382b18baffa06adf1b5ce814b8a6",
  );
});

test("environment server provider: MCP config and request shapes", async () => {
  const A = await import("./src/agent");
  const H = await import("./src/providerHost");
  const servers = {
    files: {
      enabled: true,
      transport: {
        type: "stdio",
        command: "/usr/local/bin/mcp-files",
        args: ["--root", "/tmp"],
        env: [{ name: "TOKEN", value: "abc", sensitive: true }],
      },
    },
    remote: {
      enabled: true,
      transport: {
        type: "http",
        url: "https://mcp.example/v1",
        headers: [{ name: "Authorization", value: "Bearer t", sensitive: true }],
      },
    },
    off: {
      enabled: false,
      transport: { type: "stdio", command: "x", args: [], env: [] },
    },
    secret: {
      enabled: true,
      transport: {
        type: "stdio",
        command: "y",
        args: [],
        env: [{ name: "K", value: "", sensitive: true, valueRedacted: true }],
      },
    },
  };
  const expected = {
    mcp: {
      files: {
        type: "local",
        command: ["/usr/local/bin/mcp-files", "--root", "/tmp"],
        environment: { TOKEN: "abc" },
        enabled: true,
      },
      remote: {
        type: "remote",
        url: "https://mcp.example/v1",
        headers: { Authorization: "Bearer t" },
        enabled: true,
      },
    },
  };
  expect(A.buildOpenCodeMcpConfig(servers as never)).toEqual(expected);
  A.setProviderMcpServers(servers as never);
  expect(JSON.parse(A.providerConfigContent(null) ?? "null")).toEqual(expected);
  expect(
    JSON.parse(A.providerConfigContent(JSON.stringify({ model: "x" })) ?? "null"),
  ).toEqual({ model: "x", ...expected });
  // The preview client's own MCP entries survive the merge.
  expect(
    JSON.parse(
      A.providerConfigContent(
        JSON.stringify({ mcp: { "t3-browser": { type: "local", command: ["x"] } } }),
      ) ?? "null",
    ),
  ).toEqual({
    mcp: {
      ...expected.mcp,
      "t3-browser": { type: "local", command: ["x"] },
    },
  });
  A.setProviderMcpServers({});
  expect(A.providerConfigContent(null)).toBe(null);
  expect(A.providerConfigContent('{"a":1}')).toBe('{"a":1}');

  expect(
    JSON.parse(H.providerStartBody({ key: "opencode", argv: ["/bin/zsh", "-c", "x"] })),
  ).toEqual({
    key: "opencode",
    argv: ["/bin/zsh", "-c", "x"],
    env: [],
    readinessMs: 40000,
  });
  expect(H.providerStatusPath("op encode")).toBe(
    "/api/provider/status?key=op%20encode",
  );
  expect(JSON.parse(H.providerStopBody("opencode"))).toEqual({ key: "opencode" });
  expect(
    H.parseProviderStart({
      ok: true,
      result: { key: "opencode", pid: 9, port: 14096, baseUrl: "http://127.0.0.1:14096" },
    }),
  ).toEqual({ key: "opencode", pid: 9, port: 14096, baseUrl: "http://127.0.0.1:14096" });
  expect(
    H.parseProviderStart({ ok: true, result: { key: "k", pid: 1, port: 4000 } }),
  ).toEqual({ key: "k", pid: 1, port: 4000, baseUrl: "http://127.0.0.1:4000" });
  expect(H.parseProviderStart({ ok: false })).toBe(null);
  expect(H.parseProviderStart(null)).toBe(null);
});

test("environment server exec: request body and result parsing", async () => {
  const E = await import("./src/serverExec");
  expect(JSON.parse(E.execBody({ argv: ["/bin/echo", "hi"] }))).toEqual({
    argv: ["/bin/echo", "hi"],
    env: [],
    timeoutMs: 120000,
  });
  expect(
    JSON.parse(
      E.execBody({
        argv: ["/bin/zsh", "-lc", "gh pr list"],
        cwd: "/tmp/repo",
        env: [["FOO", "bar"]],
        stdin: "y\n",
        timeoutMs: 5000,
      }),
    ),
  ).toEqual({
    argv: ["/bin/zsh", "-lc", "gh pr list"],
    cwd: "/tmp/repo",
    env: [["FOO", "bar"]],
    stdin: "y\n",
    timeoutMs: 5000,
  });
  expect(
    E.parseExecResult({
      ok: true,
      result: { code: 0, stdout: "out", stderr: "err", timedOut: false },
    }),
  ).toEqual({ code: 0, stdout: "out", stderr: "err", timedOut: false });
  expect(
    E.parseExecResult({ ok: true, result: { code: null, stdout: "", stderr: "", timedOut: true } }),
  ).toEqual({ code: null, stdout: "", stderr: "", timedOut: true });
  expect(E.parseExecResult({ ok: false, error: "unauthorized" })).toBeNull();
  expect(E.parseExecResult(null)).toBeNull();
  expect(E.splitShellWords("gh api user --jq .login")).toEqual([
    "gh",
    "api",
    "user",
    "--jq",
    ".login",
  ]);
  expect(E.splitShellWords("pr diff 12 --repo 'o/r'")).toEqual([
    "pr",
    "diff",
    "12",
    "--repo",
    "o/r",
  ]);
  expect(E.splitShellWords("git -C '/tmp/my repo' remote get-url origin")).toEqual([
    "git",
    "-C",
    "/tmp/my repo",
    "remote",
    "get-url",
    "origin",
  ]);
  expect(E.splitShellWords("gh api graphql -f query='a\"b'")).toEqual([
    "gh",
    "api",
    "graphql",
    "-f",
    "query=a\"b",
  ]);
  expect(E.splitShellWords("git -C 'o'\\''neil' remote")).toEqual([
    "git",
    "-C",
    "o'neil",
    "remote",
  ]);
  expect(E.splitShellWords("gh pr list | head -5")).toBeNull();
  expect(E.splitShellWords("echo 'unterminated")).toBeNull();
  expect(E.splitShellWords("")).toBeNull();
});

test("environment server terminal: request shapes and output parsing", async () => {
  const T = await import("./src/serverTerminal");
  const S = await import("./src/server");
  expect(S.environmentServerReady()).toBe(false);
  // Session-key id mapping (drawer keys name thread + terminal).
  expect(T.idsForKey("drawer:t1:term-1")).toEqual({ threadId: "t1", terminalId: "term-1" });
  expect(T.idsForKey("panel:/tmp|local")).toEqual({
    threadId: "panel:/tmp|local",
    terminalId: "panel:/tmp|local",
  });
  // Typed RPC stream events (contracts TerminalAttachStreamEvent).
  expect(
    T.parseTerminalStreamEvent({
      type: "snapshot",
      snapshot: {
        sequence: 5,
        history: "ls\r\n",
        exitCode: null,
        historySequenceState: 3,
        sessionGeneration: "2",
      },
    }),
  ).toEqual({
    seq: 5,
    data: "ls\r\n",
    exited: false,
    exitCode: null,
    snapshot: true,
    historySequenceState: 3,
    generation: "2",
  });
  expect(
    T.parseTerminalStreamEvent({
      type: "output",
      threadId: "t1",
      terminalId: "term-1",
      sequence: 9,
      data: "hi",
    }),
  ).toEqual({ seq: 9, data: "hi", exited: false, exitCode: null });
  expect(
    T.parseTerminalStreamEvent({
      type: "exited",
      threadId: "t1",
      terminalId: "term-1",
      exitCode: 3,
    }),
  ).toEqual({ seq: 0, data: "", exited: true, exitCode: 3 });
  expect(
    T.parseTerminalStreamEvent({ type: "closed", threadId: "t1", terminalId: "term-1" }),
  ).toEqual({ seq: 0, data: "", exited: false, exitCode: null, closed: true });
  expect(
    T.parseTerminalStreamEvent({
      type: "cleared",
      threadId: "t1",
      terminalId: "term-1",
      sequence: 4,
    }),
  ).toEqual({ seq: 4, data: "", exited: false, exitCode: null, cleared: true });
  expect(
    T.parseTerminalStreamEvent({ type: "activity", threadId: "t1", terminalId: "term-1" }),
  ).toBeNull();
  expect(T.parseTerminalStreamEvent(null)).toBeNull();
  // Snapshot continuation skipping (contracts terminal.test vectors).
  const clippedState = T.terminalSequenceStateAfter(0, "\u001b[3");
  expect(clippedState).toBe(3);
  expect(T.skipTerminalSnapshotContinuation(clippedState, "\r\n1mREADY")).toEqual({
    state: 0,
    data: "\r\nREADY",
  });
  expect(T.skipTerminalSnapshotContinuation(clippedState, "\r\n1\u001b[mREADY")).toEqual({
    state: 0,
    data: "\r\n\u001b[mREADY",
  });
  expect(T.chunkTerminalWrite("y".repeat(65536 * 2 + 5)).map((c) => c.length)).toEqual([
    65536, 65536, 5,
  ]);
  // No server headless: open resolves null so the pane uses the broker.
  expect(await T.createTerminalSession({ key: "drawer:t1:term-1", cols: 80, rows: 24 })).toBeNull();
  expect(S.serverSocketUrl(14096, "/api/terminal/stream?key=k&after=0")).toBe(
    "ws://127.0.0.1:14096/api/terminal/stream?key=k&after=0",
  );
});

test("environment server: the diagnostics row reports the local server", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.press("Maintenance");
  await app.press("label:View diagnostics");
  await app.waitUntil(() => app.texts().includes("Local environment server"));
  await app.waitUntil(() => app.texts().some((x) => x.startsWith("Unavailable:")));
  expect(app.texts().includes("Environment server")).toBe(true);
  // No provider starts in the headless runner.
  const A = await import("./src/agent");
  expect(A.openCodeProviderStatus()).toEqual({
    running: false,
    baseUrl: null,
    port: null,
    pid: null,
    viaServer: false,
  });
  await app.waitUntil(() => app.texts().includes("Not running."));
  // Restarting asks the provider host again; headless has none to start.
  await app.press("label:Restart agent provider");
  await app.wait(400);
  expect(A.openCodeProviderStatus().running).toBe(false);
  expect(app.texts().includes("Not running.")).toBe(true);
});

test("quit sweep: a direct quit writes the broker sweep marker path", async () => {
  const T = await import("./src/TerminalPane");
  expect(T.terminalSweepMarkerPath("/data/pty")).toBe("/data/pty/.terminals-sweep");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ confirmQuit: "direct" }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.quitRequest();
  // A direct quit never shows the second-press hint; the broker sweep itself
  // needs real processes, verified outside the headless runner.
  await app.wait(300);
  expect(app.texts().some((x) => x.includes("again to quit"))).toBe(false);
});

test("quit confirmation: press rules and the double-press hint", async () => {
  // Press rules ported from QuitHold.ts (headless Application.quit is a
  // no-op, so the decision is tested directly).
  const { resolveQuitRequest, QUIT_HOLD_DURATION_MS, QUIT_DOUBLE_PRESS_MS } = await import(
    "./src/quitHold"
  );
  expect(QUIT_HOLD_DURATION_MS).toBe(1200);
  expect(QUIT_DOUBLE_PRESS_MS).toBe(500);
  expect(resolveQuitRequest("direct", 0, 1000).action).toBe("quit");
  expect(resolveQuitRequest("hold", 0, 1000).action).toBe("ask");
  expect(resolveQuitRequest("hold", 1000, 1100).action).toBe("quit");
  expect(resolveQuitRequest("hold", 1000, 2400).action).toBe("ask");
  expect(resolveQuitRequest("double-click", 0, 1000).action).toBe("ask");
  expect(resolveQuitRequest("double-click", 1000, 1400).action).toBe("quit");
  expect(resolveQuitRequest("double-click", 1000, 1600).action).toBe("ask");
  expect(resolveQuitRequest("double-click", 0, 0).windowMs).toBe(500);

  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [GENERAL_STORAGE_KEY]: JSON.stringify({ confirmQuit: "double-click" }) },
  });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.press("Settings");
  await app.press("General");
  await app.waitUntil(() => app.texts().includes("Quit shortcut"));
  expect(app.texts()).toContain("Double press");
  await app.keyboard.press("escape");
  await app.quitRequest();
  // The first press asks; the hint names the shortcut to press again.
  await app.waitUntil(() => app.texts().some((x) => x.includes("again to quit")));
  expect(app.quit()).toBe(false);
});

test("hold mode keeps the app open on one quit request and hints the shortcut", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [GENERAL_STORAGE_KEY]: JSON.stringify({ confirmQuit: "hold" }) },
  });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.press("Settings");
  await app.press("General");
  await app.waitUntil(() => app.texts().includes("Quit shortcut"));
  expect(app.texts()).toContain("Hold");
  await app.keyboard.press("escape");
  await app.quitRequest();
  expect(app.quit()).toBe(false);
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("or press twice to quit")),
  );
});

test("command palette: theme and color scheme actions, mod+shift+m opens the picker", async () => {
  const { APPEARANCE_STORAGE_KEY } = await import("./src/theme");
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Color scheme")));
  await app.type("label:Command palette", "color scheme: dark");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Color scheme: Dark")));
  await app.keyboard.press("enter");
  await app.waitUntil(() =>
    (app.storage()[APPEARANCE_STORAGE_KEY] ?? "").includes('"mode":"dark"'),
  );
  // The themes are palette actions too (original theme.select source).
  await app.keyboard.press("mod+k");
  await app.type("label:Command palette", "theme: grove");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Theme: Grove")));
  await app.keyboard.press("enter");
  await app.waitUntil(() =>
    (app.storage()[APPEARANCE_STORAGE_KEY] ?? "").includes('"themeId":"grove"'),
  );
  // modelPicker.toggle (original DEFAULT_KEYBINDINGS mod+shift+m).
  await app.keyboard.press("mod+shift+m");
  await app.waitUntil(() => app.texts().includes("Showcase"));
});

test("settings search finds keybinding commands by their keys", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("Settings");
  await app.paste("label:Search settings", { text: "mod+b" });
  await app.waitUntil(() => app.texts().includes("Sidebar: Toggle"));
  await app.press("Sidebar: Toggle");
  await app.waitUntil(() => app.texts().includes("No matching actions.") === false);
});

test("palette search tolerates one typo per word but never in numbers", async () => {
  const { scorePaletteLabel, foldSearchQuery } = await import("./src/paletteSearch");
  const score = (query: string, label: string) => {
    const m = scorePaletteLabel(foldSearchQuery(query), label);
    return m ? m.score : null;
  };
  expect(score("settngs", "Settings")).toBe(55);
  expect(score("sttings", "Settings")).toBe(55);
  expect(score("settings", "Settings")).toBe(100);
  // Two typos, or a changed first letter, are no match.
  expect(score("sxttxgs", "Settings")).toBeNull();
  expect(score("xettings", "Settings")).toBeNull();
  // Digits must stay exact so pull request numbers stay distinct.
  expect(score("55298", "#55299")).toBeNull();
  expect(score("55299", "#55299")).not.toBeNull();
});

test("settings search ranking: title beats section match, tokens across fields", async () => {
  const { searchSettingsItems } = await import("./src/settingsSearch");
  const { SETTINGS_SEARCH_ITEMS } = await import("./src/settingsSearchData");
  const ids = (query: string) =>
    searchSettingsItems(
      query,
      SETTINGS_SEARCH_ITEMS,
      (m) => m,
      (section) => section,
    ).map((item) => item.id);
  // A title match ranks above a row that only matches its section.
  expect(ids("fallback")[0]).toBe("fallback-model");
  // Keybinding commands are searchable by label and by their keys, last
  // (original KEYBINDING_SEARCH_ITEMS are secondary).
  const kb = searchSettingsItems(
    "mod+b",
    SETTINGS_SEARCH_ITEMS,
    (m) => m,
    (section) => section,
  );
  expect(kb.length).toBe(0);
  expect(ids("default model")[0]).toBe("default-model");
  // Every token must appear in some field; order is original index.
  expect(ids("remote pairing").length).toBeGreaterThan(0);
  expect(ids("zzz-no-such-setting")).toEqual([]);
});

test("sidebar terminals glyph: a thread that opened its drawer records panes", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  const recorded = () => {
    try {
      return JSON.parse(app.storage()["t1code-nsh.terminal-threads.v1"] ?? "{}") as Record<
        string,
        number
      >;
    } catch {
      return {};
    }
  };
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  expect(Object.keys(recorded()).length).toBe(0);
  await app.press("label:Toggle terminal drawer");
  await app.waitUntil(() => Object.values(recorded()).some((n) => n >= 1));
  // Closing the drawer keeps the sessions (they persist in the broker).
  await app.press("label:Toggle terminal drawer");
  await app.waitUntil(() => Object.values(recorded()).some((n) => n >= 1));
});

test("saved views: save, rename and delete from the views menu", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.press("label:Pull requests");
  await app.waitUntil(() => app.texts().includes("Pull requests"));
  await app.press("Views");
  await app.waitUntil(() => app.texts().includes("Save current view…"));
  await app.press("Save current view…");
  await app.waitUntil(() => app.texts().includes("Save PR view"));
  await app.type("label:View name", "Mine");
  await app.press("Save");
  await app.waitUntil(() => app.texts().includes("Mine"));
  // Renaming keeps the view and its filters.
  await app.press("Mine");
  await app.waitUntil(() => app.texts().includes("Rename view…"));
  await app.press("Rename view…");
  await app.waitUntil(() => app.texts().includes("Rename PR view"));
  // The editor opens with the current name; typing extends it.
  expect(app.value("label:View name")).toBe("Mine");
  await app.type("label:View name", " 2");
  await app.press("Save");
  await app.waitUntil(() => app.texts().includes("Mine 2"));
  // Deleting it returns the trigger to Views.
  await app.press("Mine 2");
  await app.waitUntil(() => app.texts().includes("Delete view"));
  await app.press("Delete view");
  await app.waitUntil(() => app.texts().includes("Views"));
  expect(app.texts().includes("Mine 2")).toBe(false);
});

test("pull request links open the in-app page when the setting allows it", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [GENERAL_STORAGE_KEY]: JSON.stringify({ pullRequestLinksOpenInApp: true }),
      [STORAGE_KEY]: JSON.stringify({
        threads: [
          {
            id: "t-pr-link",
            projectId: "p-t1code",
            title: "PR link",
            status: "idle",
            updatedAt: "now",
            branch: "main",
            model: "opencode (demo)",
            messages: [
              { id: "m1", role: "user", text: "hi", createdAt: 1700000000000 },
              {
                id: "m2",
                role: "assistant",
                createdAt: 1700000001000,
                text: "[PR](https://github.com/acme/repo/pull/42)",
              },
            ],
          },
        ],
        selectedId: "t-pr-link",
        sessions: {},
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("PR"));
  await app.press("PR");
  await app.waitUntil(() => app.texts().includes("Pull requests"));
});

test("proactive panels: a completed turn with changes opens the diff panel", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [GENERAL_STORAGE_KEY]: JSON.stringify({ proactivePanelsEnabled: true }) },
  });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  await app.type("id:composer-input", "make a change");
  await app.submit("id:composer-input");
  await app.waitUntil(() => app.texts().some((x) => x.includes("Demo reply")), {
    timeout: 15000,
  });
  await app.waitUntil(() => app.texts().includes("Changes"));
});


test("github star prompt asks after more than five prompts and dismisses", async () => {
  const app = await open("./App.tsx", { width: 1600, height: 900 });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  for (let i = 1; i <= 6; i++) {
    await app.type("id:composer-input", "star prompt " + i);
    await app.press("Send message");
    await app.waitUntil(() => app.texts().some((t) => t.includes("star prompt " + i)));
  }
  await app.waitUntil(() => app.texts().includes("Enjoying T3 Code?"), { timeout: 15000 });
  expect(app.storage()["t1code-nsh.github-star-prompt.sent.v1"]).toBe("6");
  await app.press("label:Dismiss");
  await app.waitUntil(() => !app.texts().includes("Enjoying T3 Code?"));
  expect(app.storage()["t1code-nsh.github-star-prompt.dismissed.v1"]).toBe("true");
});

test("new thread composer shows the configured default model, not the demo label", async () => {
  const { DEFAULT_THREAD_DEFAULTS } = await import("./src/persistence");
  const td = {
    ...DEFAULT_THREAD_DEFAULTS,
    model: {
      providerID: "anthropic",
      modelID: "claude-sonnet-4-5",
      label: "Claude Sonnet 4.5",
    },
  };
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: { [THREAD_DEFAULTS_KEY]: JSON.stringify(td) },
  });
  await app.waitUntil(() => app.texts().includes("Claude Sonnet 4.5"));
  expect(app.texts().includes("opencode (demo)")).toBe(false);
});

test("project default model shows on a home draft's composer", async () => {
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [PROJECT_SETTINGS_KEY]: JSON.stringify({
        "p-t1code": {
          model: {
            providerID: "opencode-go",
            modelID: "deepseek-v4-pro",
            label: "DeepSeek V4 Pro",
          },
        },
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Rewrite t1-code desktop in nsh"));
  // Sidebar title goes home: a fresh draft in the most recent project
  // (seed list ends in t1-code) must show that project's default model.
  await app.press("label:T3 Code home");
  await app.waitUntil(() =>
    app.texts().some((x) => x.includes("What should we build in t1-code?")),
  );
  await app.waitUntil(() => app.texts().includes("DeepSeek V4 Pro"));
});

test("composer falls back to the catalog default model when nothing is configured", async () => {
  const { CATALOG_STORAGE_KEY } = await import("./src/agent");
  const app = await open("./App.tsx", {
    width: 1600,
    height: 900,
    storage: {
      [CATALOG_STORAGE_KEY]: JSON.stringify({
        providers: [
          {
            id: "opencode-go",
            name: "OpenCode Go",
            models: [
              { id: "glm-5", label: "GLM 5" },
              { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
            ],
          },
        ],
        connected: ["opencode-go"],
        defaults: { "opencode-go": "deepseek-v4-pro" },
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("DeepSeek V4 Pro"));
  expect(app.texts().includes("opencode (demo)")).toBe(false);
});
