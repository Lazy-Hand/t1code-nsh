import { effect, signal, Storage, Text, View, WebView, type WebViewNavigation, type WebViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import { homedir } from "os";
import { Icon } from "./Icon";
import { t } from "./i18n";

// Real preview browser for the right panel (original PreviewPanel /
// PreviewView / PreviewEmptyState): chrome row (back/forward/reload or
// stop, address field), tab strip, and an empty state with recently
// used URLs and discovered local dev servers. NSH docs consulted:
// elements/web-view.md (src/allowOrigin/onNavigationStateChange/ref
// methods) and sandbox-and-capabilities.md (webview.hosts +
// runtimeOrigin). Deviations from the original: local WebView only
// (no Electron/server surfaces, agent browser control, find bar,
// zoom/device toolbars, annotations, recording or mini-player);
// only the active tab's web view is mounted (switching tabs reloads
// the page); a custom worktreesDirectory-style path is not involved;
// local-server discovery is a loopback port probe instead of the
// server-side scanner + configured URLs.

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
}

export interface BrowserHistoryEntry {
  url: string;
  title: string;
}

export const BROWSER_TABS_KEY = "t1code-nsh.browser-tabs.v1";
export const BROWSER_HISTORY_KEY = "t1code-nsh.browser-history.v1";

const DEV_PORTS = [5173, 5174, 5175, 3000, 3001, 4173, 4321, 8080, 8000, 5000, 4200, 9000];

export function normalizeBrowserInput(
  raw: string,
  cwdAbs: string,
  searchTemplate?: string,
): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null;
  const isPath =
    text.startsWith("/") ||
    text.startsWith("~/") ||
    text === "~" ||
    text.startsWith("./") ||
    text.startsWith("../") ||
    /\.html?($|[?#])/i.test(text);
  if (isPath) {
    let abs = text;
    if (abs === "~") abs = homedir() ?? abs;
    else if (abs.startsWith("~/")) abs = (homedir() ?? "~") + abs.slice(1);
    else if (!abs.startsWith("/")) abs = `${cwdAbs}/${abs}`;
    try {
      return new URL(abs, `file://${cwdAbs}/`).href;
    } catch {
      return `file://${encodeURI(abs)}`;
    }
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(text)) {
    return `http://${text}`;
  }
  const hostPart = text.split("/")[0];
  if (!/\s/.test(text) && (hostPart.includes(".") || hostPart.includes(":"))) {
    return `https://${text}`;
  }
  if (searchTemplate) {
    return searchTemplate.replace("%s", encodeURIComponent(text));
  }
  return null;
}

export function originOf(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : undefined;
  } catch {
    return undefined;
  }
}

export function browserTabLabel(tab: BrowserTab): string {
  if (tab.title.trim()) return tab.title.trim();
  try {
    const host = new URL(tab.url).hostname;
    if (host) return host;
  } catch {}
  return t("New tab");
}

export function parseBrowserTabs(
  raw: string | null,
): { tabs: BrowserTab[]; activeId: string } | null {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const list = Array.isArray(data?.tabs)
      ? data.tabs
          .map((x) => {
            const r = x as Record<string, unknown>;
            return typeof r?.id === "string" && r.id && typeof r?.url === "string"
              ? {
                  id: r.id,
                  url: r.url,
                  title: typeof r.title === "string" ? r.title : "",
                }
              : null;
          })
          .filter((x): x is BrowserTab => x !== null)
      : [];
    if (!list.length) return null;
    const activeId =
      typeof data?.activeId === "string" && list.some((x) => x.id === data.activeId)
        ? data.activeId
        : list[0].id;
    return { tabs: list, activeId };
  } catch {
    return null;
  }
}

export function parseBrowserHistory(raw: string | null): BrowserHistoryEntry[] {
  try {
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(data)) return [];
    return data
      .map((x) => {
        const r = x as Record<string, unknown>;
        return typeof r?.url === "string" && r.url
          ? { url: r.url, title: typeof r.title === "string" ? r.title : r.url }
          : null;
      })
      .filter((x): x is BrowserHistoryEntry => x !== null)
      .slice(0, 8);
  } catch {
    return [];
  }
}

let tabSeq = 0;

export function BrowserPanel(props: {
  cwd?: string;
  maxWidth?: number;
  homepage?: string;
  restoreTabs?: boolean;
  searchTemplate?: string;
}) {
  const tabs = signal<BrowserTab[]>([{ id: "t1", url: "", title: "" }]);
  const activeId = signal("t1");
  const urlDraft = signal("");
  const nav = signal<WebViewNavigation | null>(null);
  const loadError = signal<string | null>(null);
  const history = signal<BrowserHistoryEntry[]>([]);
  const servers = signal<string[]>([]);
  const refs: Record<string, WebViewRef | undefined> = {};
  let lastSyncedUrl = "";

  const activeTab = (): BrowserTab =>
    tabs().find((x) => x.id === activeId()) ?? tabs()[0];

  const persistTabs = () => {
    void Storage.setItem(
      BROWSER_TABS_KEY,
      JSON.stringify({ tabs: tabs(), activeId: activeId() }),
    ).catch(() => {});
  };
  const persistHistory = (entries: BrowserHistoryEntry[]) => {
    void Storage.setItem(BROWSER_HISTORY_KEY, JSON.stringify(entries)).catch(() => {});
  };

  void (async () => {
    try {
      const restored =
        props.restoreTabs === false
          ? null
          : parseBrowserTabs(await Storage.getItem(BROWSER_TABS_KEY));
      if (!restored && props.homepage) {
        const u = normalizeBrowserInput(
          props.homepage,
          expandCwd(props.cwd ?? ""),
          props.searchTemplate,
        );
        if (u) {
          tabs.set([{ id: "t1", url: u, title: "" }]);
          urlDraft.set(u);
          lastSyncedUrl = u;
        }
      } else if (restored) {
        tabs.set(restored.tabs);
        activeId.set(restored.activeId);
        urlDraft.set(restored.tabs.find((x) => x.id === restored.activeId)?.url ?? "");
        lastSyncedUrl = urlDraft();
      }
    } catch {}
    try {
      history.set(parseBrowserHistory(await Storage.getItem(BROWSER_HISTORY_KEY)));
    } catch {}
    // Local dev-server discovery by loopback port probe (original uses a
    // server-side scanner + configured URLs; NSH probes common ports).
    const found: string[] = [];
    for (const port of DEV_PORTS) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 350);
        await fetch(`http://127.0.0.1:${port}/`, { signal: ctrl.signal });
        clearTimeout(timer);
        found.push(`http://127.0.0.1:${port}/`);
        if (found.length >= 3) break;
      } catch {}
    }
    if (found.length) servers.set(found);
  })();

  effect(() => {
    const tab = activeTab();
    const navUrl = nav()?.url;
    const url = navUrl && tab.id === activeId() ? navUrl : tab.url;
    if (url !== lastSyncedUrl && urlDraft() === lastSyncedUrl) {
      urlDraft.set(url);
    }
    lastSyncedUrl = url;
  });

  const setTab = (id: string, patch: Partial<BrowserTab>) => {
    tabs.set(tabs().map((x) => (x.id === id ? { ...x, ...patch } : x)));
    persistTabs();
  };
  const navigate = (raw: string) => {
    const cwdAbs = expandCwd(props.cwd ?? "");
    const url = normalizeBrowserInput(raw, cwdAbs, props.searchTemplate);
    if (!url) {
      loadError.set(t("Enter a URL or file path"));
      return;
    }
    loadError.set(null);
    setTab(activeId(), { url });
    urlDraft.set(url);
    lastSyncedUrl = url;
  };
  const pushHistory = (url: string, title: string) => {
    if (!/^(https?|file):/.test(url)) return;
    const next = [
      { url, title: title.trim() || url },
      ...history().filter((h) => h.url !== url),
    ].slice(0, 8);
    history.set(next);
    persistHistory(next);
  };
  const newTab = () => {
    const id = `t-${Date.now()}-${++tabSeq}`;
    tabs.set([...tabs(), { id, url: "", title: "" }]);
    activeId.set(id);
    urlDraft.set("");
    lastSyncedUrl = "";
    nav.set(null);
    loadError.set(null);
    persistTabs();
  };
  const closeTab = (id: string) => {
    const remaining = tabs().filter((x) => x.id !== id);
    const next = remaining.length ? remaining : [{ id: "t1", url: "", title: "" }];
    tabs.set(next);
    if (activeId() === id) {
      const fallback = next[next.length - 1];
      activeId.set(fallback.id);
      urlDraft.set(fallback.url);
      lastSyncedUrl = fallback.url;
      nav.set(null);
    }
    persistTabs();
  };
  const chromeBtn =
    "size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent disabled:opacity-40";

  return (
    <View
      class="w-full self-center flex-1 min-h-0"
      style={props.maxWidth ? { maxWidth: props.maxWidth } : undefined}
    >
      <View class="flex-row items-center gap-1 px-2 pt-2">
        {tabs().map((tab) => (
          <View
            class={`flex-row items-center gap-1 rounded-md px-2 py-1 ${
              tab.id === activeId() ? "bg-accent" : "hover:bg-accent"
            }`}
            onPress={() => {
              activeId.set(tab.id);
              urlDraft.set(tab.url);
              lastSyncedUrl = tab.url;
              nav.set(null);
              loadError.set(null);
              persistTabs();
            }}
          >
            <Icon name="globe" size={12} />
            <Text
              class={`text-xs ${tab.id === activeId() ? "font-medium text-foreground" : "text-muted-foreground"}`}
            >
              {browserTabLabel(tab)}
            </Text>
            {tabs().length > 1 ? (
              <Button
                class="size-5 items-center justify-center rounded hover:bg-sidebar-row-hover"
                accessibilityLabel={t("Close tab")}
                onPress={() => closeTab(tab.id)}
              >
                <Icon name="x" size={11} />
              </Button>
            ) : null}
          </View>
        ))}
        <Button
          class="size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent"
          accessibilityLabel={t("New tab")}
          onPress={newTab}
        >
          <Icon name="plus" size={14} />
        </Button>
      </View>
      <View class="flex-row items-center gap-1 px-2 py-1.5">
        <Button
          class={chromeBtn}
          accessibilityLabel={t("Back")}
          disabled={!nav()?.canGoBack}
          onPress={() => refs[activeId()]?.goBack()}
        >
          <Icon name="chevron-left" size={16} />
        </Button>
        <Button
          class={chromeBtn}
          accessibilityLabel={t("Forward")}
          disabled={!nav()?.canGoForward}
          onPress={() => refs[activeId()]?.goForward()}
        >
          <Icon name="chevron-right" size={16} />
        </Button>
        <Button
          class={chromeBtn}
          accessibilityLabel={nav()?.loading ? t("Stop") : t("Refresh")}
          onPress={() => {
            const ref = refs[activeId()];
            if (nav()?.loading) ref?.stopLoading();
            else ref?.reload();
          }}
        >
          <Icon name={nav()?.loading ? "x" : "rotate-cw"} size={15} />
        </Button>
        <Input
          value={urlDraft()}
          onChange={(e) => urlDraft.set(e.value)}
          onSubmit={() => navigate(urlDraft())}
          placeholder={t("Search or enter URL")}
          accessibilityLabel={t("Search or enter URL")}
          class="flex-1 h-8 text-sm px-2 border border-border rounded-md bg-background"
        />
      </View>
      {loadError() ? (
        <Text class="px-2 pb-1 text-xs" style={{ color: "#dc2626" }}>
          {loadError()}
        </Text>
      ) : null}
      {activeTab().url ? (
        <WebView
          ref={(r: WebViewRef) => {
            refs[activeTab().id] = r;
          }}
          src={activeTab().url}
          allowOrigin={originOf(activeTab().url)}
          class="border-t border-border"
          style={{ flex: 1 }}
          accessibilityLabel={t("Browser")}
          onNavigationStateChange={(e) => {
            nav.set(e);
            if (e.url && e.url !== activeTab().url) {
              setTab(activeTab().id, { url: e.url, title: e.title || activeTab().title });
            }
          }}
          onLoad={(e) => {
            pushHistory(e.url, e.title);
            if (e.title) setTab(activeTab().id, { title: e.title });
          }}
          onError={(e) => loadError.set(e.message)}
        />
      ) : (
        <View class="flex-1 min-h-0 px-5 py-8">
          <View class="w-full max-w-xl self-center gap-6">
            <View class="items-center gap-2 py-4">
              <Icon name="globe" size={28} color="#71717a" />
              <Text class="text-sm font-medium text-foreground">{t("No preview yet")}</Text>
              <Text class="text-sm text-muted-foreground text-center">
                {t(
                  "Type a URL above, or run a dev script. Local servers this thread starts will show up here automatically.",
                )}
              </Text>
            </View>
            {history().length ? (
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Icon name="history" size={14} />
                  <Text class="text-sm font-medium text-muted-foreground">
                    {t("Recently used")}
                  </Text>
                </View>
                <View class="border border-border rounded-xl px-4">
                  {history().map((entry, idx) => (
                    <View
                      class={`flex-row items-center gap-2 py-2.5 ${idx === 0 ? "" : "border-t border-border/60"}`}
                    >
                      <Button
                        class="flex-1 items-start"
                        accessibilityLabel={entry.title}
                        onPress={() => navigate(entry.url)}
                      >
                        <Text class="text-sm text-foreground">{entry.title}</Text>
                        <Text class="text-xs text-muted-foreground">{entry.url}</Text>
                      </Button>
                      <Button
                        class="size-7 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Remove")}
                        onPress={() => {
                          const next = history().filter((h) => h.url !== entry.url);
                          history.set(next);
                          persistHistory(next);
                        }}
                      >
                        <Icon name="x" size={13} />
                      </Button>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
            {servers().length ? (
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Icon name="server" size={14} />
                  <Text class="text-sm font-medium text-muted-foreground">
                    {t("Local servers")}
                  </Text>
                </View>
                <View class="border border-border rounded-xl px-4">
                  {servers().map((url, idx) => (
                    <Button
                      class={`w-full flex-row items-center gap-2 py-2.5 ${idx === 0 ? "" : "border-t border-border/60"}`}
                      accessibilityLabel={url}
                      onPress={() => navigate(url)}
                    >
                      <Icon name="globe" size={13} />
                      <Text class="flex-1 text-sm text-foreground text-left">{url}</Text>
                    </Button>
                  ))}
                </View>
                <Text class="px-1 text-xs text-muted-foreground">
                  {t("Select a live local server to open it in this browser tab.")}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      )}
    </View>
  );
}

function expandCwd(cwd: string): string {
  if (!cwd || cwd === "~") return homedir() ?? cwd;
  if (cwd.startsWith("~/")) return (homedir() ?? "~") + cwd.slice(1);
  return cwd;
}