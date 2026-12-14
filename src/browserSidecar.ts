// Agent browser sidecar client (dev-mode): spawns the Rust
// t1code-browser-server (Chromium via CDP) as a loopback process and
// drives it over HTTP — the NSH analogue of the original
// server-owned ServerBrowser + preview_* MCP toolkit. Frame stream
// is polled over HTTP (jpeg frames); reveal events drive the
// floating mini-player (original agentOpenedPreviews rules).

import { mkdir, readFile, stat, writeFile } from "fs/promises";
import { homedir } from "os";
import { spawn } from "process";
import { signal } from "nsh";
import { appDataDir } from "./bots";

export interface BrowserSidecarClient {
  baseUrl: string;
  token: string;
  port: number;
}

export const browserSidecarClient = signal<BrowserSidecarClient | null>(null);

export interface SidecarTabSummary {
  tabId: string;
  threadId: string;
  url: string;
  title: string;
  loading: boolean;
  reveal: boolean;
  dialog: { kind: string; message: string; defaultPrompt: string } | null;
}

export interface RevealEvent {
  seq: number;
  tabId: string;
  threadId: string;
}

export function sidecarBaseUrl(port: number): string {
  return "http://127.0.0.1:" + String(port);
}

export function sidecarBinaryCandidates(home: string | null, dataDir: string): string[] {
  const out = [dataDir + "/browser-server/t1code-browser-server"];
  if (home) {
    out.push(
      home + "/workspace/project/t1code-nsh/ext/browser-server/target/release/t1code-browser-server",
      home + "/workspace/project/t1code-nsh/ext/browser-server/target/debug/t1code-browser-server",
    );
  }
  return out;
}

export function frameDataUrl(jpegB64: string): string {
  return "data:image/jpeg;base64," + jpegB64;
}

/** Port of the revealServerTabs decision (agentOpenedPreviews.ts). */
export function decideReveal(input: {
  autoShow: boolean;
  force: boolean;
  panelShowsTab: boolean;
  panelOpen: boolean;
}): "float" | "focus-panel" | "none" {
  if (input.force && input.panelShowsTab) return "focus-panel";
  if (!input.autoShow && !input.force) return "none";
  if (!input.panelShowsTab || !input.panelOpen) return "float";
  return "none";
}

const shellQuote = (s: string) => "'" + s.replace(/'/g, "'\''") + "'";

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

let ensurePromise: Promise<BrowserSidecarClient | null> | null = null;

/** Spawn (once) and connect to the browser sidecar; null when unavailable. */
export function ensureBrowserSidecar(): Promise<BrowserSidecarClient | null> {
  if (browserSidecarClient()) return Promise.resolve(browserSidecarClient());
  if (!ensurePromise) {
    ensurePromise = startBrowserSidecar().catch(() => null);
  }
  return ensurePromise;
}

async function startBrowserSidecar(): Promise<BrowserSidecarClient | null> {
  const home = homedir() ?? null;
  const dataDir = appDataDir() + "/browser-server";
  const candidates = sidecarBinaryCandidates(home, dataDir);
  let bin: string | null = null;
  for (const c of candidates) {
    if (await fileExists(c)) {
      bin = c;
      break;
    }
  }
  if (!bin && candidates.length > 1) {
    // Copy the (prebuilt) release binary into the data dir via the
    // login shell, mirroring the PTY broker's first-use copy.
    const src = candidates[1];
    const dst = candidates[0];
    const copied = await new Promise<boolean>((resolve) => {
      try {
        const child = spawn("/bin/zsh", ["-lc", "mkdir -p " + shellQuote(dataDir) + " && cp " + shellQuote(src) + " " + shellQuote(dst) + " && chmod +x " + shellQuote(dst)], { lines: true });
        child.on("exit", (r: unknown) => {
          const code = (r as { code?: number } | undefined)?.code;
          resolve(code === undefined || code === 0);
        });
        setTimeout(() => resolve(false), 10000);
      } catch {
        resolve(false);
      }
    });
    if (copied && (await fileExists(dst))) bin = dst;
  }
  if (!bin) return null;
  const token =
    "t1code-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
  const env =
    "export T1CODE_BROWSER_TOKEN=" +
    shellQuote(token) +
    "; export T1CODE_BROWSER_DATA_DIR=" +
    shellQuote(dataDir) +
    "; ";
  const port = await new Promise<number | null>((resolve) => {
    try {
      const child = spawn("/bin/zsh", ["-lc", env + "exec " + shellQuote(bin) + " --port 0"], {
        stdin: "null",
        lines: true,
      });
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            child.kill();
          } catch {}
          resolve(null);
        }
      }, 25000);
      child.on("stdout", (line: string) => {
        const m = /^PORT (d+)$/.exec(String(line).trim());
        if (m && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      child.on("exit", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
  if (!port) return null;
  const client: BrowserSidecarClient = { baseUrl: sidecarBaseUrl(port), token, port };
  browserSidecarClient.set(client);
  return client;
}

export async function sidecarRequest(
  client: BrowserSidecarClient,
  method: string,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(client.baseUrl + path, {
      method,
      headers: {
        "x-t1code-token": client.token,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

export async function sidecarListTabs(
  client: BrowserSidecarClient,
  threadId?: string,
): Promise<SidecarTabSummary[]> {
  const path = threadId ? "/tabs?threadId=" + encodeURIComponent(threadId) : "/tabs";
  const res = await sidecarRequest(client, "GET", path);
  const tabs = res?.tabs;
  return Array.isArray(tabs) ? (tabs as SidecarTabSummary[]) : [];
}

export async function sidecarOpenTab(
  client: BrowserSidecarClient,
  input: { threadId: string; url?: string; reveal?: boolean },
): Promise<SidecarTabSummary | null> {
  const res = await sidecarRequest(client, "POST", "/tabs/open", input);
  return res && typeof res.tabId === "string" ? (res as unknown as SidecarTabSummary) : null;
}

export async function sidecarFrame(
  client: BrowserSidecarClient,
  tabId: string,
  since: number,
): Promise<{ seq: number; jpegBase64: string; width?: number; height?: number } | null> {
  const res = await sidecarRequest(
    client,
    "GET",
    "/tabs/" + encodeURIComponent(tabId) + "/frame?since=" + String(since),
  );
  if (!res || typeof res.seq !== "number") return null;
  return {
    seq: res.seq as number,
    jpegBase64: typeof res.jpegBase64 === "string" ? (res.jpegBase64 as string) : "",
    width: typeof res.width === "number" ? (res.width as number) : undefined,
    height: typeof res.height === "number" ? (res.height as number) : undefined,
  };
}

export async function sidecarEvents(
  client: BrowserSidecarClient,
  since: number,
): Promise<RevealEvent[]> {
  const res = await sidecarRequest(client, "GET", "/events?since=" + String(since));
  const events = res?.events;
  return Array.isArray(events) ? (events as RevealEvent[]) : [];
}

export async function sidecarInput(
  client: BrowserSidecarClient,
  tabId: string,
  input: { type: "click" | "text" | "key"; x?: number; y?: number; text?: string; key?: string },
): Promise<boolean> {
  const res = await sidecarRequest(client, "POST", "/tabs/" + encodeURIComponent(tabId) + "/input", input);
  return res?.ok === true;
}

export async function sidecarCloseTab(client: BrowserSidecarClient, tabId: string): Promise<boolean> {
  const res = await sidecarRequest(client, "POST", "/tabs/" + encodeURIComponent(tabId) + "/close", {});
  return res?.ok === true;
}

// --- MCP stdio script (written into the data dir, broker-style) ------------
// Minimal stdlib JSON-RPC MCP server forwarding tools/call to the
// sidecar HTTP API. Thread binding: T1CODE_BROWSER_THREAD_ID env if
// set, else the per-call threadId argument, else "default".

export const BROWSER_MCP_SCRIPT = [
  "import json, os, sys, urllib.request",
  "",
  "BASE = os.environ.get('T1CODE_BROWSER_URL', '')",
  "TOKEN = os.environ.get('T1CODE_BROWSER_TOKEN', '')",
  "THREAD = os.environ.get('T1CODE_BROWSER_THREAD_ID', '')",
  "",
  "def http(method, path, body=None):",
  "    data = None",
  "    headers = {'x-t1code-token': TOKEN}",
  "    if body is not None:",
  "        data = json.dumps(body).encode()",
  "        headers['Content-Type'] = 'application/json'",
  "    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)",
  "    try:",
  "        with urllib.request.urlopen(req, timeout=30) as r:",
  "            return json.loads(r.read().decode() or '{}')",
  "    except urllib.error.HTTPError as e:",
  "        try:",
  "            return {'error': e.read().decode()}",
  "        except Exception:",
  "            return {'error': 'HTTP ' + str(e.code)}",
  "    except Exception as e:",
  "        return {'error': str(e)}",
  "",
  "def thread_of(args):",
  "    return args.get('threadId') or THREAD or 'default'",
  "",
  "def tab_id(args):",
  "    tid = args.get('tabId')",
  "    if tid: return tid",
  "    tabs = http('GET', '/tabs?threadId=' + thread_of(args)).get('tabs') or []",
  "    return tabs[0].get('tabId') if tabs else None",
  "",
  "TOOLS = [",
  "  {'name': 'preview_status', 'description': 'Report sidecar browser tab state for a thread.', 'inputSchema': {'type': 'object', 'properties': {'threadId': {'type': 'string'}, 'tabId': {'type': 'string'}}}},",
  "  {'name': 'preview_open', 'description': 'Open a preview tab and reveal it in the app.', 'inputSchema': {'type': 'object', 'properties': {'threadId': {'type': 'string'}, 'url': {'type': 'string'}, 'open': {'type': 'boolean'}}}},",
  "  {'name': 'preview_navigate', 'description': 'Navigate a tab to a URL.', 'inputSchema': {'type': 'object', 'required': ['url'], 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'url': {'type': 'string'}}}},",
  "  {'name': 'preview_snapshot', 'description': 'DOM snapshot with refs/selectors for locators.', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}}}},",
  "  {'name': 'preview_act', 'description': 'Act on an element: click, type, fill, hover, press, select. Use ref from snapshot.', 'inputSchema': {'type': 'object', 'required': ['action'], 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'action': {'type': 'string'}, 'ref': {'type': 'string'}, 'selector': {'type': 'string'}, 'text': {'type': 'string'}, 'key': {'type': 'string'}}}},",
  "  {'name': 'preview_evaluate', 'description': 'Evaluate JavaScript in the tab.', 'inputSchema': {'type': 'object', 'required': ['expression'], 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'expression': {'type': 'string'}}}},",
  "  {'name': 'preview_wait_for', 'description': 'Wait until a JS predicate is truthy.', 'inputSchema': {'type': 'object', 'required': ['predicate'], 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'predicate': {'type': 'string'}, 'timeoutMs': {'type': 'number'}}}},",
  "  {'name': 'preview_resize', 'description': 'Resize tab viewport: fill, freeform width/height, or preset.', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'mode': {'type': 'string'}, 'width': {'type': 'number'}, 'height': {'type': 'number'}, 'preset': {'type': 'string'}, 'orientation': {'type': 'string'}}}},",
  "  {'name': 'preview_set_appearance', 'description': 'Set page color-scheme (light/dark/system).', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'appearance': {'type': 'string'}}}},",
  "  {'name': 'preview_dialog', 'description': 'Answer a pending JS dialog.', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}, 'promptText': {'type': 'string'}, 'accept': {'type': 'boolean'}}}},",
  "  {'name': 'preview_recording_start', 'description': 'Start recording tab frames to disk.', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}}}},",
  "  {'name': 'preview_recording_stop', 'description': 'Stop recording and return frame count/dir.', 'inputSchema': {'type': 'object', 'properties': {'tabId': {'type': 'string'}, 'threadId': {'type': 'string'}}}},",
  "]",
  "",
  "def call_tool(name, args):",
  "    if name == 'preview_status':",
  "        return http('GET', '/tabs?threadId=' + thread_of(args))",
  "    if name == 'preview_open':",
  "        return http('POST', '/tabs/open', {'threadId': thread_of(args), 'url': args.get('url'), 'reveal': args.get('open', True)})",
  "    tid = tab_id(args)",
  "    if not tid:",
  "        return {'error': 'No preview tab. Call preview_open first.'}",
  "    if name == 'preview_navigate':",
  "        return http('POST', '/tabs/' + tid + '/navigate', {'url': args.get('url')})",
  "    if name == 'preview_snapshot':",
  "        return http('POST', '/tabs/' + tid + '/snapshot', {})",
  "    if name == 'preview_act':",
  "        return http('POST', '/tabs/' + tid + '/act', args)",
  "    if name == 'preview_evaluate':",
  "        return http('POST', '/tabs/' + tid + '/evaluate', {'expression': args.get('expression', '')})",
  "    if name == 'preview_wait_for':",
  "        return http('POST', '/tabs/' + tid + '/wait', {'predicate': args.get('predicate', 'true'), 'timeoutMs': args.get('timeoutMs', 10000)})",
  "    if name == 'preview_resize':",
  "        return http('POST', '/tabs/' + tid + '/resize', args)",
  "    if name == 'preview_set_appearance':",
  "        scheme = args.get('appearance', 'system')",
  "        expr = 'document.documentElement.style.colorScheme = ' + chr(39) + scheme + chr(39)",
  "        return http('POST', '/tabs/' + tid + '/evaluate', {'expression': expr})",
  "    if name == 'preview_dialog':",
  "        return http('POST', '/tabs/' + tid + '/dialog', args)",
  "    if name == 'preview_recording_start':",
  "        return http('POST', '/tabs/' + tid + '/recording/start', {})",
  "    if name == 'preview_recording_stop':",
  "        return http('POST', '/tabs/' + tid + '/recording/stop', {})",
  "    return {'error': 'unknown tool ' + name}",
  "",
  "def send(obj):",
  "    sys.stdout.write(json.dumps(obj) + chr(10))",
  "    sys.stdout.flush()",
  "",
  "for line in sys.stdin:",
  "    line = line.strip()",
  "    if not line: continue",
  "    try: msg = json.loads(line)",
  "    except Exception: continue",
  "    method = msg.get('method')",
  "    mid = msg.get('id')",
  "    if method == 'initialize':",
  "        send({'jsonrpc': '2.0', 'id': mid, 'result': {'protocolVersion': '2024-11-05', 'capabilities': {'tools': {}}, 'serverInfo': {'name': 't3-code-preview', 'version': '0.1.0'}}})",
  "    elif method == 'tools/list':",
  "        send({'jsonrpc': '2.0', 'id': mid, 'result': {'tools': TOOLS}})",
  "    elif method == 'tools/call':",
  "        params = msg.get('params') or {}",
  "        result = call_tool(params.get('name', ''), params.get('arguments') or {})",
  "        is_err = isinstance(result, dict) and 'error' in result",
  "        send({'jsonrpc': '2.0', 'id': mid, 'result': {'content': [{'type': 'text', 'text': json.dumps(result)}], 'isError': is_err}})",
  "    elif mid is not None:",
  "        send({'jsonrpc': '2.0', 'id': mid, 'error': {'code': -32601, 'message': 'method not found'}})",
  "",
].join(String.fromCharCode(10)) + String.fromCharCode(10);

export async function writeBrowserMcpScript(dataDir: string): Promise<string> {
  const path = dataDir + "/browser-mcp.py";
  await mkdir(dataDir, { recursive: true });
  await writeFile(path, BROWSER_MCP_SCRIPT);
  return path;
}

// --- Runtime MCP injection helpers (no user config files touched) ----
// Mirrors the original adapters: Claude gets --mcp-config <file in our
// data dir>, Codex gets mcp_servers.* config overrides at thread/start,
// ACP gets session/new mcpServers, OpenCode serve gets
// OPENCODE_CONFIG_CONTENT env. The stdio script lives in our data dir.

let mcpScriptPromise: Promise<string> | null = null;

export function ensureBrowserMcpScript(dataDir: string): Promise<string> {
  if (!mcpScriptPromise) {
    mcpScriptPromise = writeBrowserMcpScript(dataDir);
  }
  return mcpScriptPromise;
}

function previewEnv(client: BrowserSidecarClient, threadId: string): Record<string, string> {
  return {
    T1CODE_BROWSER_URL: client.baseUrl,
    T1CODE_BROWSER_TOKEN: client.token,
    T1CODE_BROWSER_THREAD_ID: threadId,
  };
}

export async function writeClaudePreviewMcpConfig(
  client: BrowserSidecarClient,
  threadId: string,
): Promise<string | null> {
  try {
    const dataDir = appDataDir() + "/browser-server";
    const scriptPath = await ensureBrowserMcpScript(dataDir);
    const safe = threadId.replace(/[^A-Za-z0-9_-]/g, "_") || "default";
    const path = dataDir + "/browser-mcp/claude-" + safe + ".json";
    await mkdir(dataDir + "/browser-mcp", { recursive: true });
    await writeFile(
      path,
      JSON.stringify(
        {
          mcpServers: {
            "t3-code-preview": {
              command: "/usr/bin/python3",
              args: [scriptPath],
              env: previewEnv(client, threadId),
            },
          },
        },
        null,
        2,
      ) + String.fromCharCode(10),
    );
    return path;
  } catch {
    return null;
  }
}

export async function previewMcpAcpEntry(
  client: BrowserSidecarClient,
  threadId: string,
): Promise<{ name: string; command: string; args: string[]; env: Record<string, string> } | null> {
  try {
    const scriptPath = await ensureBrowserMcpScript(appDataDir() + "/browser-server");
    return {
      name: "t3-code-preview",
      command: "/usr/bin/python3",
      args: [scriptPath],
      env: previewEnv(client, threadId),
    };
  } catch {
    return null;
  }
}

export async function previewCodexMcpConfig(
  client: BrowserSidecarClient,
  threadId: string,
): Promise<Record<string, unknown> | null> {
  try {
    const scriptPath = await ensureBrowserMcpScript(appDataDir() + "/browser-server");
    return {
      "mcp_servers.t3-code-preview": {
        command: "/usr/bin/python3",
        args: [scriptPath],
        env: previewEnv(client, threadId),
      },
    };
  } catch {
    return null;
  }
}

export async function previewOpenCodeConfigContent(
  client: BrowserSidecarClient,
): Promise<string | null> {
  try {
    const scriptPath = await ensureBrowserMcpScript(appDataDir() + "/browser-server");
    return JSON.stringify({
      mcp: {
        "t3-code-preview": {
          type: "local",
          command: ["/usr/bin/python3", scriptPath],
          environment: previewEnv(client, ""),
        },
      },
    });
  } catch {
    return null;
  }
}

// --- Frame/status polling registries --------------------------------------
// One interval per tab for the app lifetime (tabs are few); components
// read the signals at their JSX use sites.

export interface AgentFrame {
  seq: number;
  src: string;
  width: number;
  height: number;
}

export const agentFrameState = signal<Record<string, AgentFrame>>({});
export const agentStatusByTab = signal<Record<string, SidecarTabSummary>>({});

const framePollingTabs = new Set<string>();
const statusPollingTabs = new Set<string>();

export function ensureFramePolling(client: BrowserSidecarClient, tabId: string): void {
  if (framePollingTabs.has(tabId)) return;
  framePollingTabs.add(tabId);
  let seq = agentFrameState()[tabId]?.seq ?? 0;
  setInterval(() => {
    void sidecarFrame(client, tabId, seq).then((frame) => {
      if (!frame || !frame.jpegBase64) return;
      seq = frame.seq;
      agentFrameState.set({
        ...agentFrameState(),
        [tabId]: {
          seq: frame.seq,
          src: frameDataUrl(frame.jpegBase64),
          width: frame.width ?? 1280,
          height: frame.height ?? 800,
        },
      });
    });
  }, 90);
}

export function ensureStatusPolling(client: BrowserSidecarClient, tabId: string): void {
  if (statusPollingTabs.has(tabId)) return;
  statusPollingTabs.add(tabId);
  const tick = () => {
    void sidecarListTabs(client).then((tabs) => {
      const found = tabs.find((t) => t.tabId === tabId);
      if (found) agentStatusByTab.set({ ...agentStatusByTab(), [tabId]: found });
    });
  };
  tick();
  setInterval(tick, 2000);
}

// --- Pi extension injection -----------------------------------------------

export const BROWSER_PI_EXTENSION_SOURCE = [
  'const BASE = process.env.T1CODE_BROWSER_URL || "";',
  'const TOKEN = process.env.T1CODE_BROWSER_TOKEN || "";',
  'const THREAD = process.env.T1CODE_BROWSER_THREAD_ID || "";',
  "async function http(method, path, body) {",
  "  const headers = { 'x-t1code-token': TOKEN };",
  "  if (body !== undefined) headers['Content-Type'] = 'application/json';",
  "  const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });",
  "  const text = await res.text();",
  "  try { return JSON.parse(text); } catch { return { error: text }; }",
  "}",
  "function threadOf(args) { return (args && args.threadId) || THREAD || 'default'; }",
  "async function tabIdOf(args) {",
  "  if (args && args.tabId) return args.tabId;",
  "  const r = await http('GET', '/tabs?threadId=' + encodeURIComponent(threadOf(args)));",
  "  const tabs = r.tabs || [];",
  "  return tabs.length ? tabs[0].tabId : null;",
  "}",
  "async function callTool(name, args) {",
  "  if (name === 'preview_status') return http('GET', '/tabs?threadId=' + encodeURIComponent(threadOf(args)));",
  "  if (name === 'preview_open') return http('POST', '/tabs/open', { threadId: threadOf(args), url: args.url, reveal: args.open !== false });",
  "  const tid = await tabIdOf(args);",
  "  if (!tid) return { error: 'No preview tab. Call preview_open first.' };",
  "  if (name === 'preview_navigate') return http('POST', '/tabs/' + tid + '/navigate', { url: args.url });",
  "  if (name === 'preview_snapshot') return http('POST', '/tabs/' + tid + '/snapshot', {});",
  "  if (name === 'preview_act') return http('POST', '/tabs/' + tid + '/act', args);",
  "  if (name === 'preview_evaluate') return http('POST', '/tabs/' + tid + '/evaluate', { expression: args.expression || '' });",
  "  if (name === 'preview_wait_for') return http('POST', '/tabs/' + tid + '/wait', { predicate: args.predicate || 'true', timeoutMs: args.timeoutMs || 10000 });",
  "  if (name === 'preview_resize') return http('POST', '/tabs/' + tid + '/resize', args);",
  "  if (name === 'preview_set_appearance') return http('POST', '/tabs/' + tid + '/evaluate', { expression: 'document.documentElement.style.colorScheme = ' + String.fromCharCode(39) + (args.appearance || 'system') + String.fromCharCode(39) });",
  "  if (name === 'preview_dialog') return http('POST', '/tabs/' + tid + '/dialog', args);",
  "  if (name === 'preview_recording_start') return http('POST', '/tabs/' + tid + '/recording/start', {});",
  "  if (name === 'preview_recording_stop') return http('POST', '/tabs/' + tid + '/recording/stop', {});",
  "  return { error: 'unknown tool ' + name };",
  "}",
  "const S = (props, required) => ({ type: 'object', properties: props, ...(required ? { required } : {}) });",
  "const str = { type: 'string' };",
  "const TOOLS = [",
  "  ['preview_status', 'Report browser tab state for a thread.', S({ threadId: str, tabId: str })],",
  "  ['preview_open', 'Open a preview tab and reveal it in the app.', S({ threadId: str, url: str, open: { type: 'boolean' } })],",
  "  ['preview_navigate', 'Navigate the chosen tab to a URL.', S({ tabId: str, threadId: str, url: str }, ['url'])],",
  "  ['preview_snapshot', 'DOM snapshot with refs/selectors for locators.', S({ tabId: str, threadId: str })],",
  "  ['preview_act', 'Act on an element: click, type, fill, hover, press, select. Use ref from snapshot.', S({ tabId: str, threadId: str, action: str, ref: str, selector: str, text: str, key: str }, ['action'])],",
  "  ['preview_evaluate', 'Evaluate JavaScript in the tab.', S({ tabId: str, threadId: str, expression: str }, ['expression'])],",
  "  ['preview_wait_for', 'Wait until a JS predicate is truthy.', S({ tabId: str, threadId: str, predicate: str, timeoutMs: { type: 'number' } }, ['predicate'])],",
  "  ['preview_resize', 'Resize tab viewport: fill, freeform width/height, or preset.', S({ tabId: str, threadId: str, mode: str, width: { type: 'number' }, height: { type: 'number' }, preset: str, orientation: str })],",
  "  ['preview_set_appearance', 'Set page color-scheme (light/dark/system).', S({ tabId: str, threadId: str, appearance: str })],",
  "  ['preview_dialog', 'Answer a pending JS dialog.', S({ tabId: str, threadId: str, promptText: str, accept: { type: 'boolean' } })],",
  "  ['preview_recording_start', 'Start recording tab frames to disk.', S({ tabId: str, threadId: str })],",
  "  ['preview_recording_stop', 'Stop recording and return frame count/dir.', S({ tabId: str, threadId: str })],",
  "];",
  "export default function (pi) {",
  "  for (const [name, description, parameters] of TOOLS) {",
  "    pi.registerTool({",
  "      name,",
  "      label: name,",
  "      description,",
  "      parameters,",
  "      async execute(_toolCallId, params) {",
  "        try {",
  "          const r = await callTool(name, params || {});",
  "          return { content: [{ type: 'text', text: JSON.stringify(r) }], details: {}, ...(r && r.error ? { isError: true } : {}) };",
  "        } catch (e) {",
  "          return { content: [{ type: 'text', text: String(e) }], details: {}, isError: true };",
  "        }",
  "      },",
  "    });",
  "  }",
  "}",
  "",
].join(String.fromCharCode(10)) + String.fromCharCode(10);

export async function writeBrowserPiExtension(): Promise<string> {
  const dataDir = appDataDir() + "/browser-server";
  const path = dataDir + "/pi-preview-extension.ts";
  await mkdir(dataDir, { recursive: true });
  await writeFile(path, BROWSER_PI_EXTENSION_SOURCE);
  return path;
}
