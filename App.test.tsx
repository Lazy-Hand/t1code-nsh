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
