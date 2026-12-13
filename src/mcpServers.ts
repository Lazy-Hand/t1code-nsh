/**
 * Tools page logic, ported from the original
 * apps/web/src/components/settings/toolsSettings.logic.ts, adapted to
 * NSH data: stored McpServerConfigs (no gateway sign-in state — http
 * servers are signed-out equivalents, stdio are no-sign-in) and agent
 * config discoveries from agent.ts parsers.
 */
import type { McpSourceDef, McpServerEntry, McpTransport } from "./agent";
import type { McpServerConfig, McpTransportConfig, McpVariableConfig } from "./persistence";

export function mcpServerTransportSummary(transport: McpTransportConfig): string {
  return transport.type === "stdio"
    ? [transport.command, ...transport.args].join(" ")
    : transport.url;
}

const RESERVED_MCP_SERVER_NAMES: ReadonlySet<string> = new Set(["t3-code", "t3-code-direct"]);
const MCP_SERVER_NAME_MAX_CHARS = 48;

/** A name NSH accepts for a server an agent named `name`, unused among `taken`. */
export function suggestMcpServerName(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^[^a-z]+/, "")
      .replace(/-+$/, "")
      .slice(0, MCP_SERVER_NAME_MAX_CHARS) || "server";
  const free = (candidate: string) =>
    !taken.has(candidate) && !RESERVED_MCP_SERVER_NAMES.has(candidate);
  if (free(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base.slice(0, MCP_SERVER_NAME_MAX_CHARS - String(suffix).length - 1)}-${suffix}`;
    if (free(candidate)) return candidate;
  }
}

export type McpServerGroup = "signed-in" | "needs-sign-in" | "other";
const MCP_SERVER_GROUPS: ReadonlyArray<McpServerGroup> = ["signed-in", "needs-sign-in", "other"];

export type McpServerNoteKind =
  | "signed-in-turned-off"
  | "signed-in-local"
  | "signed-in-insecure"
  | "unreachable"
  | "headers"
  | "no-sign-in"
  | "local"
  | "insecure"
  | "turned-off";

export type McpServerNoteTone = "ready" | "muted" | "warning" | "error";

export interface McpServerNote {
  readonly kind: McpServerNoteKind;
  readonly tone: McpServerNoteTone;
}

/** Own entries only: a name such as `constructor` would otherwise read `Object.prototype`. */
export function mcpConfigOf(
  configs: Readonly<Record<string, McpServerConfig>>,
  name: string,
): McpServerConfig | undefined {
  return Object.hasOwn(configs, name) ? configs[name] : undefined;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host.startsWith("127.");
  return host === "::1";
}

/** Where T3 may send an upstream credential (original mcpUpstreamDestination):
 * HTTPS anywhere, plain HTTP only to loopback; userinfo refused. */
function parseCredentialDestination(text: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.protocol === "https:") return url;
  return url.protocol === "http:" && isLoopbackHost(url.hostname) ? url : undefined;
}

/**
 * The gateway-derived state of a stored config, in original terms:
 * http servers are signed-out (NSH has no gateway sign-in), stdio are
 * no-sign-in; unavailable mirrors the original gateway's reasons as
 * far as config alone determines them.
 */
export interface McpGatewayLike {
  readonly name: string;
  readonly config: McpServerConfig;
  readonly summary: string;
  readonly signIn: "signed-out" | "no-sign-in";
  readonly unavailable?: "turned-off" | "runs-locally" | "insecure-address" | "labs-off";
}

export function gatewayLikeOf(
  name: string,
  config: McpServerConfig,
  gatewayEnabled: boolean,
): McpGatewayLike {
  const t = config.transport;
  if (t.type === "stdio") {
    return {
      name,
      config,
      summary: mcpServerTransportSummary(t),
      signIn: "no-sign-in",
      unavailable: config.enabled ? "runs-locally" : "turned-off",
    };
  }
  return {
    name,
    config,
    summary: t.url,
    signIn: "signed-out",
    unavailable: !config.enabled
      ? "turned-off"
      : parseCredentialDestination(t.url) === undefined
        ? "insecure-address"
        : !gatewayEnabled
          ? "labs-off"
          : undefined,
  };
}

export function classifyMcpServerGroup(server: McpGatewayLike): McpServerGroup {
  const unavailable = server.unavailable === "labs-off" ? undefined : server.unavailable;
  return server.signIn === "signed-out" && unavailable === undefined ? "needs-sign-in" : "other";
}

export function mcpServerNote(
  server: McpGatewayLike,
  config: McpServerConfig | undefined,
): McpServerNote | null {
  if (classifyMcpServerGroup(server) === "needs-sign-in") return null;
  switch (server.unavailable) {
    case "turned-off":
      return { kind: "turned-off", tone: "muted" };
    case "runs-locally":
      return { kind: "local", tone: "ready" };
    case "insecure-address":
      return { kind: "insecure", tone: "warning" };
    case "labs-off":
    default:
      if (server.signIn === "no-sign-in") {
        return config?.transport.type === "http" && config.transport.headers.length > 0
          ? { kind: "headers", tone: "ready" }
          : { kind: "no-sign-in", tone: "ready" };
      }
      return null;
  }
}

function serverSortRank(server: McpGatewayLike): number {
  switch (server.unavailable) {
    case "turned-off":
      return 3;
    case "insecure-address":
      return 2;
    case "runs-locally":
      return 1;
    default:
      return 1;
  }
}

export function groupMcpServers(servers: ReadonlyArray<McpGatewayLike>): {
  readonly groups: ReadonlyArray<{ group: McpServerGroup; servers: ReadonlyArray<McpGatewayLike> }>;
  readonly showGroupHeaders: boolean;
} {
  const buckets = new Map<McpServerGroup, Array<McpGatewayLike>>();
  for (const server of servers) {
    const group = classifyMcpServerGroup(server);
    const list = buckets.get(group);
    if (list) list.push(server);
    else buckets.set(group, [server]);
  }
  const groups: Array<{ group: McpServerGroup; servers: ReadonlyArray<McpGatewayLike> }> = [];
  for (const group of MCP_SERVER_GROUPS) {
    const list = buckets.get(group);
    if (!list || list.length === 0) continue;
    groups.push({
      group,
      servers: list.toSorted(
        (left, right) =>
          serverSortRank(left) - serverSortRank(right) || left.name.localeCompare(right.name),
      ),
    });
  }
  const showGroupHeaders =
    groups.length > 1 || (groups.length === 1 && groups[0]!.group !== "other");
  return { groups, showGroupHeaders };
}

/** Which OAuth-backed servers are affected while the Labs MCP gateway switch is off. */
export function gatewayOffImpact(
  enabled: boolean,
  servers: ReadonlyArray<McpGatewayLike>,
): "sign-in-and-use" | "sign-in" | "use" | null {
  if (enabled) return null;
  let hasSignedIn = false;
  let hasSignedOut = false;
  for (const server of servers) {
    if (server.unavailable !== "labs-off") continue;
    if (server.signIn === "signed-out") hasSignedOut = true;
  }
  if (hasSignedOut) return "sign-in";
  if (hasSignedIn) return "use";
  return null;
}

// ── Found in your agents ─────────────────────────────────────────────

export interface AgentMcpSourceLike {
  readonly driver: string;
  readonly agent: string;
  readonly file: string;
  readonly project?: string;
  readonly disabled?: boolean;
}

export interface AgentMcpServerLike {
  readonly name: string;
  readonly transport?: McpTransportConfig;
  readonly unsupported?: string;
  readonly dropped?: ReadonlyArray<string>;
  readonly sources: ReadonlyArray<AgentMcpSourceLike>;
}

function firstByName<T extends { name: string }>(
  entries: ReadonlyArray<T>,
  caseInsensitive = false,
): T[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = caseInsensitive ? entry.name.toLowerCase() : entry.name;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toStoredTransport(t: McpTransport): McpTransportConfig | undefined {
  if (t.type === "stdio") {
    const passthroughVars = (t.envPassthrough ?? []).map((name) => ({
      name,
      value: "$" + "{" + name + ":-}",
      sensitive: false,
    }));
    return {
      type: "stdio",
      command: t.command,
      args: [...t.args],
      env: firstByName([
        ...t.env.map((v) => ({ name: v.name, value: v.value, sensitive: v.sensitive ?? false })),
        ...passthroughVars,
      ]),
    };
  }
  if (t.type === "http") {
    const bearerVar = t.bearerEnvVar
      ? [{ name: "Authorization", value: "Bearer " + "$" + "{" + t.bearerEnvVar + "}", sensitive: false }]
      : [];
    return {
      type: "http",
      url: t.url,
      headers: firstByName(
        [
          ...t.headers.map((v) => ({ name: v.name, value: v.value, sensitive: v.sensitive ?? false })),
          ...bearerVar,
          ...(t.envHttpHeaders ?? []).map((v) => ({
            name: v.name,
            value: v.value,
            sensitive: false,
          })),
        ],
        true,
      ),
    };
  }
  return undefined;
}

function addressKey(t: McpTransport): string {
  // Mirrors the original sameServerKey: name + transport + address +
  // variable name/value pairs, length-prefixed so boundaries cannot collide.
  let parts: string[];
  if (t.type === "stdio") {
    parts = ["stdio", t.command, ...t.args, ...t.env.flatMap((v) => [v.name, v.value])];
  } else if (t.type === "http") {
    parts = ["http", t.url, ...t.headers.flatMap((v) => [v.name, v.value])];
  } else {
    return "unsupported:" + t.kind;
  }
  return parts.map((p) => String(p.length) + ":" + p).join("\u0000");
}

function tildePath(path: string, home: string): string {
  return home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Aggregates per-file discoveries by name + address, collecting every source. */
export function aggregateAgentMcpServers(
  entries: ReadonlyArray<McpServerEntry>,
  defs: ReadonlyArray<McpSourceDef>,
): AgentMcpServerLike[] {
  const firstDefPath = defs[0]?.path ?? "";
  const dotIdx = firstDefPath.indexOf("/.");
  const home = dotIdx > 0 ? firstDefPath.slice(0, dotIdx) : "";
  const byKey = new Map<string, AgentMcpServerLike & { sources: AgentMcpSourceLike[] }>();
  for (const entry of entries) {
    const key = `${entry.name}\n${addressKey(entry.transport)}`;
    const def = defs.find((d) => d.id === entry.sourceId);
    const source: AgentMcpSourceLike = {
      driver: entry.sourceId,
      agent: entry.sourceLabel,
      file: tildePath(def?.path ?? entry.sourceId, home),
      ...(entry.project ? { project: tildePath(entry.project, home) } : {}),
      ...(entry.disabled ? { disabled: true } : {}),
    };
    const existing = byKey.get(key);
    if (existing) {
      if (entry.dropped?.length) {
        const merged = new Set([...(existing.dropped ?? []), ...entry.dropped]);
        (existing as { dropped?: string[] }).dropped = [...merged];
      }
      if (!existing.sources.some((s) => s.driver === source.driver && s.file === source.file && s.project === source.project)) {
        existing.sources.push(source);
      }
      continue;
    }
    const transport = toStoredTransport(entry.transport);
    byKey.set(key, {
      name: entry.name,
      ...(entry.dropped?.length ? { dropped: [...entry.dropped] } : {}),
      ...(transport ? { transport } : {}),
      ...(entry.transport.type === "unsupported" ? { unsupported: entry.transport.kind } : {}),
      sources: [source],
    });
  }
  return [...byKey.values()];
}

const variablesOf = (transport: McpTransportConfig): McpVariableConfig[] =>
  transport.type === "stdio" ? transport.env : transport.headers;

function sameAddress(found: McpTransportConfig, saved: McpTransportConfig): boolean {
  if (found.type === "http" || saved.type === "http") {
    return found.type === "http" && saved.type === "http" && found.url === saved.url;
  }
  return (
    found.command === saved.command &&
    found.args.length === saved.args.length &&
    found.args.every((arg, index) => arg === saved.args[index])
  );
}

function sameVariables(found: McpTransportConfig, saved: McpTransportConfig): boolean {
  const ours = variablesOf(saved);
  const theirs = variablesOf(found);
  return (
    ours.length === theirs.length &&
    theirs.every((variable) =>
      ours.some(
        (own) => own.name === variable.name && (variable.sensitive || own.value === variable.value),
      ),
    )
  );
}

export function isAgentMcpServerInT3(
  server: AgentMcpServerLike,
  configs: Readonly<Record<string, McpServerConfig>>,
): boolean {
  const transport = server.transport;
  if (transport === undefined) return false;
  const base = suggestMcpServerName(server.name, new Set());
  return Object.entries(configs).some(
    ([name, config]) =>
      (name === base ||
        (name.startsWith(`${base}-`) && /^\d+$/.test(name.slice(base.length + 1)))) &&
      sameAddress(transport, config.transport) &&
      sameVariables(transport, config.transport),
  );
}

export function sortAgentMcpServers(
  servers: ReadonlyArray<AgentMcpServerLike>,
  configs: Readonly<Record<string, McpServerConfig>>,
): ReadonlyArray<AgentMcpServerLike> {
  const rank = (server: AgentMcpServerLike) => {
    if (server.transport === undefined) return 2;
    return isAgentMcpServerInT3(server, configs) ? 1 : 0;
  };
  return servers.toSorted(
    (left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name),
  );
}

function fileDisplayName(path: string): string {
  const trimmed = path.replace(/[/\\]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

/** Short label for the From column, using project folder names instead of full paths. */
export function formatAgentSourcesCompact(sources: ReadonlyArray<AgentMcpSourceLike>): string {
  const labels: Array<string> = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const label =
      source.project === undefined
        ? source.agent
        : `${source.agent} · ${fileDisplayName(source.project)}`;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.join(", ");
}

/** Full origin details for hover/focus tooltips, including full project folders and config files. */
export function formatAgentSourcesDetail(sources: ReadonlyArray<AgentMcpSourceLike>): string {
  const lines: Array<string> = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const line =
      source.project === undefined
        ? `${source.agent} (${source.file})`
        : `${source.agent} · ${source.project} (${source.file})`;
    if (!seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join("\n");
}
