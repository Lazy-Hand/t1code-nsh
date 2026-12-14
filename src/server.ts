/**
 * The local environment server (the source's apps/server boundary): a separate
 * process the app supervises, discovered through <dataDir>/run/server.json and
 * reached over loopback HTTP with a bearer token.
 *
 * The binary is spawned through the login shell so its path (the app data dir,
 * copied from the repo build in development) needs no process capability entry;
 * the server ends itself when the app stops heartbeating, so a killed app leaves
 * no orphan. See server/ for the Rust implementation and docs/PLAN.md.
 */
import { mkdir, readFile, stat, writeFile } from "fs/promises";
import { homedir } from "os";
import { spawn } from "process";
import { signal } from "nsh";
import { errorText } from "./agent";
import { appDataDir } from "./bots";

export const SERVER_PROTOCOL = 1;
export const SERVER_BINARY_NAME = "t1code-nsh-server";
export const SERVER_HEARTBEAT_MS = 5000;
const SERVER_READY_TIMEOUT_MS = 8000;
const SERVER_BINARY_MIN_BYTES = 100_000;

export interface EnvironmentRuntime {
  pid: number;
  port: number;
  token: string;
  version: string;
  protocol: number;
  started_at_ms: number;
}

export interface EnvironmentHealth {
  ok: boolean;
  version: string;
  protocol: number;
  uptimeMs: number;
  environmentId: string;
}

export type EnvironmentServerPhase = "stopped" | "starting" | "ready" | "unavailable";

export interface EnvironmentServerStatus {
  phase: EnvironmentServerPhase;
  version?: string;
  port?: number;
  pid?: number;
  environmentId?: string;
  error?: string;
}

/** The server's state for the UI (one signal for the whole app). */
export const environmentServer = signal<EnvironmentServerStatus>({ phase: "stopped" });

/** Pure: where the server writes its port and token. */
export function serverRuntimePath(dataDir: string): string {
  return dataDir + "/run/server.json";
}

/** Pure: where the app keeps its copy of the server binary. */
export function serverBinaryPath(dataDir: string): string {
  return dataDir + "/server/" + SERVER_BINARY_NAME;
}

/** Pure: binaries the app may copy from, in development order. */
export function serverBinaryCandidates(home: string, dataDir: string): string[] {
  const repo = home + "/workspace/project/t1code-nsh/server/target";
  return [
    serverBinaryPath(dataDir),
    // A packaged app installs (or a developer puts) the binary here; the repo
    // build is the development source until packaging copies it into the app.
    home + "/.local/bin/" + SERVER_BINARY_NAME,
    repo + "/release/" + SERVER_BINARY_NAME,
    repo + "/debug/" + SERVER_BINARY_NAME,
  ];
}

/** Pure: parse the runtime file, rejecting an incomplete or foreign one. */
export function parseRuntimeInfo(text: string | null): EnvironmentRuntime | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    const port = data.port;
    const token = data.token;
    if (typeof port !== "number" || !Number.isFinite(port) || port <= 0 || port > 65535) {
      return null;
    }
    if (typeof token !== "string" || token.length < 16) return null;
    return {
      pid: typeof data.pid === "number" ? data.pid : 0,
      port,
      token,
      version: typeof data.version === "string" ? data.version : "",
      protocol: typeof data.protocol === "number" ? data.protocol : 0,
      started_at_ms: typeof data.started_at_ms === "number" ? data.started_at_ms : 0,
    };
  } catch {
    return null;
  }
}

/** Pure: a loopback URL on the server's port. */
export function serverUrl(port: number, path: string): string {
  return "http://127.0.0.1:" + String(port) + path;
}

/** Pure: the bearer header every authenticated call carries. */
export function authHeader(token: string): Record<string, string> {
  return { Authorization: "Bearer " + token };
}

/** Pure: a loopback WebSocket URL on the server's port. */
export function serverSocketUrl(port: number, path: string): string {
  return "ws://127.0.0.1:" + String(port) + path;
}

/** The running server's socket URL for a path and its token; null when no
 * server is running. */
export function environmentSocket(path: string): { url: string; token: string } | null {
  const info = runtime;
  if (!info) return null;
  return { url: serverSocketUrl(info.port, path), token: info.token };
}

/** Pure: the RPC envelope body. */
export function rpcBody(method: string, params?: unknown): string {
  return JSON.stringify({ method, params: params === undefined ? null : params });
}

let serverChild: ReturnType<typeof spawn> | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let runtime: EnvironmentRuntime | null = null;
let heartbeatFailures = 0;
let lastServerOutput = "";

async function chmodExecutable(path: string): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const child = spawn("/bin/zsh", ["-c", 'chmod +x "$1"', "zsh", path], {
        stdin: "pipe",
      });
      child.on("exit", () => resolve());
    } catch {
      resolve();
    }
  });
}

/** Copy the built server into the data dir when it is missing or stale. A
 * newer candidate (a rebuild, an installed upgrade) replaces the copy, so a
 * development build is never shadowed by yesterday's binary. */
export async function ensureServerBinary(): Promise<string | null> {
  const dataDir = appDataDir();
  const home = homedir() ?? "";
  const target = serverBinaryPath(dataDir);
  const existing = await stat(target).catch(() => null);
  if (existing && existing.size >= SERVER_BINARY_MIN_BYTES) {
    const newer = await Promise.all(
      serverBinaryCandidates(home, dataDir)
        .filter((candidate) => candidate !== target)
        .map((candidate) => stat(candidate).then((info) => info?.mtimeMs ?? 0, () => 0)),
    );
    if (!newer.some((at) => at > (existing.mtimeMs ?? 0))) return target;
  }
  for (const candidate of serverBinaryCandidates(home, dataDir)) {
    if (candidate === target) continue;
    const info = await stat(candidate).catch(() => null);
    if (!info || info.size < SERVER_BINARY_MIN_BYTES) continue;
    const bytes = await readFile(candidate).catch(() => null);
    if (!bytes || bytes.byteLength < SERVER_BINARY_MIN_BYTES) continue;
    try {
      await mkdir(dataDir + "/server", { recursive: true });
      await writeFile(target, bytes);
    } catch {
      continue;
    }
    await chmodExecutable(target);
    return target;
  }
  return null;
}

async function readRuntime(): Promise<EnvironmentRuntime | null> {
  const text = await readFile(serverRuntimePath(appDataDir()), "utf8").catch(() => null);
  return parseRuntimeInfo(text);
}

/** Health is also the heartbeat that keeps the server alive. */
export async function fetchServerHealth(): Promise<EnvironmentHealth | null> {
  const info = runtime;
  if (!info) return null;
  try {
    const response = await fetch(serverUrl(info.port, "/api/health"), {
      headers: authHeader(info.token),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as EnvironmentHealth;
    return data && data.ok ? data : null;
  } catch {
    return null;
  }
}

/** Whether the environment server answered health and is usable. */
export function environmentServerReady(): boolean {
  return environmentServer().phase === "ready";
}

/** A loopback request to the running server (bearer auth added); null when
 * the server is not running. */
export async function environmentFetch(
  path: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<Response | null> {
  const info = runtime;
  if (!info) return null;
  try {
    return await fetch(serverUrl(info.port, path), {
      method: init?.method ?? "GET",
      headers: { ...authHeader(info.token), ...(init?.headers ?? {}) },
      ...(init?.body === undefined ? {} : { body: init.body }),
    });
  } catch {
    return null;
  }
}

/** One RPC call; null when the server is not running or refused it. */
export async function callEnvironmentServer<T = unknown>(
  method: string,
  params?: unknown,
): Promise<T | null> {
  const info = runtime;
  if (!info) return null;
  try {
    const response = await fetch(serverUrl(info.port, "/api/rpc"), {
      method: "POST",
      headers: { ...authHeader(info.token), "Content-Type": "application/json" },
      body: rpcBody(method, params),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { ok?: boolean; result?: T };
    return payload.ok ? ((payload.result ?? null) as T | null) : null;
  } catch {
    return null;
  }
}

function stopHeartbeat(): void {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}

async function heartbeatOnce(): Promise<void> {
  const health = await fetchServerHealth();
  if (health) {
    heartbeatFailures = 0;
    return;
  }
  heartbeatFailures += 1;
  if (heartbeatFailures >= 3) {
    stopHeartbeat();
    runtime = null;
    const status: EnvironmentServerStatus = {
      phase: "unavailable",
      error: "the environment server stopped answering",
    };
    environmentServer.set(status);
    try {
      serverChild?.kill();
    } catch {}
    serverChild = null;
  }
}

/** Starts the server and resolves once it answers health (or reports why not). */
export async function startEnvironmentServer(): Promise<EnvironmentServerStatus> {
  const current = environmentServer();
  if (current.phase === "ready" || current.phase === "starting") return current;
  environmentServer.set({ phase: "starting" });
  lastServerOutput = "";
  const dataDir = appDataDir();
  const binary = await ensureServerBinary();
  if (!binary) {
    const status: EnvironmentServerStatus = {
      phase: "unavailable",
      error:
        "the server binary is missing (build it with cargo build --release --manifest-path server/Cargo.toml)",
    };
    environmentServer.set(status);
    return status;
  }
  try {
    const child = spawn(
      "/bin/zsh",
      ["-c", 'bin=$1; shift; exec "$bin" "$@"', "zsh", binary, "--data-dir", dataDir, "--port", "0"],
      { stdin: "pipe" },
    );
    serverChild = child;
    child.on("stdout", (line: string) => {
      lastServerOutput = String(line).trim() || lastServerOutput;
    });
    child.on("stderr", (line: string) => {
      lastServerOutput = String(line).trim() || lastServerOutput;
    });
    child.on("exit", () => {
      if (environmentServer().phase === "ready") {
        stopHeartbeat();
        runtime = null;
        serverChild = null;
        environmentServer.set({
          phase: "unavailable",
          error: lastServerOutput || "the environment server exited",
        });
      }
    });
  } catch (error) {
    const status: EnvironmentServerStatus = { phase: "unavailable", error: errorText(error) };
    environmentServer.set(status);
    return status;
  }
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  let info: EnvironmentRuntime | null = null;
  while (Date.now() < deadline) {
    info = await readRuntime();
    if (info) break;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  if (!info || info.protocol !== SERVER_PROTOCOL) {
    const status: EnvironmentServerStatus = {
      phase: "unavailable",
      error: info
        ? "the environment server speaks a different protocol (" + String(info.protocol) + ")"
        : lastServerOutput || "the environment server did not become ready",
    };
    try {
      serverChild?.kill();
    } catch {}
    serverChild = null;
    environmentServer.set(status);
    return status;
  }
  runtime = info;
  const health = await fetchServerHealth();
  if (!health) {
    try {
      serverChild?.kill();
    } catch {}
    serverChild = null;
    runtime = null;
    const status: EnvironmentServerStatus = {
      phase: "unavailable",
      error: lastServerOutput || "the environment server did not answer health",
    };
    environmentServer.set(status);
    return status;
  }
  heartbeatFailures = 0;
  stopHeartbeat();
  heartbeat = setInterval(() => {
    void heartbeatOnce();
  }, SERVER_HEARTBEAT_MS);
  const status: EnvironmentServerStatus = {
    phase: "ready",
    version: info.version,
    port: info.port,
    pid: info.pid,
    environmentId: health.environmentId,
  };
  environmentServer.set(status);
  return status;
}

/** Asks the server to stop, then ends the process tree. */
export async function stopEnvironmentServer(): Promise<void> {
  stopHeartbeat();
  const info = runtime;
  runtime = null;
  heartbeatFailures = 0;
  if (info) {
    try {
      await fetch(serverUrl(info.port, "/api/shutdown"), {
        method: "POST",
        headers: authHeader(info.token),
      });
    } catch {}
  }
  try {
    serverChild?.kill();
  } catch {}
  serverChild = null;
  environmentServer.set({ phase: "stopped" });
}

/** Stops and starts again (the diagnostics row's button). */
export async function restartEnvironmentServer(): Promise<EnvironmentServerStatus> {
  await stopEnvironmentServer();
  return startEnvironmentServer();
}
