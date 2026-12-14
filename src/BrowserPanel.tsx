import {
  Clipboard,
  effect,
  openUrl,
  Scroll,
  signal,
  Storage,
  Text,
  View,
  WebView,
  type WebViewNavigation,
  type WebViewRef,
} from "nsh";
import { Button, Input, Menu, MenuItem, MenuSeparator, Select, Submenu } from "nsh/base";
import { homedir } from "os";
import { Icon } from "./Icon";
import { t } from "./i18n";
import { probeLocalServers } from "./agent";
import type { EnvironmentRecord } from "./persistence";
import { AgentBrowserFrame } from "./BrowserMiniPlayer";
import {
  agentStatusByTab,
  sidecarCloseTab,
  type BrowserSidecarClient,
  type SidecarTabSummary,
} from "./browserSidecar";

// Preview browser for the right panel & pop-out window (original
// PreviewPanel / PreviewChromeRow / PreviewFindBar / PreviewMoreMenu /
// BrowserDeviceToolbar / ZoomIndicator / PreviewEmptyState):
// - Chrome row: Back / Forward / Reload-Stop / Address / Element Picker /
//   Device Toolbar toggle / Floating Mini-Player / More Menu.
// - In-page Find bar (PreviewFindBar) via WebView evaluate + window.find.
// - Device viewport toolbar (BrowserDeviceToolbar + previewViewport.ts):
//   Responsive + Chrome DevTools device presets, custom W×H, Rotate, Reset.
// - Zoom (25%-300%, 10% steps) via CSS zoom + zoomable WebView + ZoomIndicator.
// - Appearance override (System / Light / Dark) via injected color-scheme CSS.
// - Element picker via injected overlay + window.nsh.postMessage -> onMessage.
// - Pop-out into floating mini-player or native separate desktop Window.
// Deviations from original: no Electron DevTools inspector, no server-side
// browser surface or video recording compositor (NSH uses local WKWebView).

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
}

export interface BrowserHistoryEntry {
  url: string;
  title: string;
}

export interface BrowserViewportPreset {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export const PREVIEW_VIEWPORT_MIN_DIMENSION = 160;
export const PREVIEW_VIEWPORT_MAX_DIMENSION = 3840;

// Chrome DevTools CSS viewport sizes (packages/shared/src/previewViewport.ts).
export const PREVIEW_VIEWPORT_PRESETS: readonly BrowserViewportPreset[] = [
  { id: "iphone-se", label: "iPhone SE", width: 375, height: 667 },
  { id: "iphone-xr", label: "iPhone XR", width: 414, height: 896 },
  { id: "iphone-12-pro", label: "iPhone 12 Pro", width: 390, height: 844 },
  { id: "iphone-14-pro-max", label: "iPhone 14 Pro Max", width: 430, height: 932 },
  { id: "pixel-7", label: "Pixel 7", width: 412, height: 915 },
  { id: "ipad-mini", label: "iPad Mini", width: 768, height: 1024 },
  { id: "ipad-air", label: "iPad Air", width: 820, height: 1180 },
  { id: "ipad-pro", label: "iPad Pro", width: 1024, height: 1366 },
];

export function clampZoomFactor(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.min(3, Math.max(0.25, value)) * 100) / 100;
}

export const BROWSER_TABS_KEY = "t1code-nsh.browser-tabs.v1";
export const BROWSER_HISTORY_KEY = "t1code-nsh.browser-history.v1";

const DEV_PORTS = [5173, 5174, 5175, 3000, 3001, 4173, 4321, 8080, 8000, 5000, 4200, 9000];

/** Pure: loopback host check for user-typed input (original
 * LOOPBACK_PREFIX_PATTERN + *.localhost handling in preview.ts). */
export function isLoopbackInputHost(text: string): boolean {
  const hostPart = text.split("/")[0].split("?")[0].split("#")[0].toLowerCase();
  const host = hostPart.startsWith("[")
    ? hostPart.slice(0, hostPart.indexOf("]") + 1)
    : hostPart.split(":")[0];
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]"
  );
}

export function normalizeBrowserInput(
  raw: string,
  cwdAbs: string,
  searchTemplate?: string,
): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text;
  if (/^\/\/[^/?#\s]/.test(text)) return "https:" + text;
  const schemeMatch = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(text);
  if (schemeMatch && !/^https?$/i.test(schemeMatch[1])) {
    if (!/^\d+([/?#]|$)/.test(schemeMatch[2])) return null;
  }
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
    else if (!abs.startsWith("/")) abs = cwdAbs + "/" + abs;
    try {
      return new URL(abs, "file://" + cwdAbs + "/").href;
    } catch {
      return "file://" + encodeURI(abs);
    }
  }
  if (isLoopbackInputHost(text)) {
    return "http://" + text;
  }
  const hostPart = text.split("/")[0];
  if (!/\s/.test(text) && (hostPart.includes(".") || hostPart.includes(":"))) {
    return "https://" + text;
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
    const arr = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((x) => {
        const r = x as Record<string, unknown>;
        return typeof r?.url === "string" && r.url
          ? { url: r.url, title: typeof r.title === "string" && r.title ? r.title : r.url }
          : null;
      })
      .filter((x): x is BrowserHistoryEntry => x !== null)
      .slice(0, 8);
  } catch {
    return [];
  }
}

function buildZoomAndSchemeScript(zoom: number, scheme: "system" | "light" | "dark"): string {
  const z = clampZoomFactor(zoom);
  const cs = scheme === "system" ? "" : scheme;
  return `(() => {
    try {
      document.documentElement.style.zoom = ${JSON.stringify(String(z))};
      document.documentElement.style.colorScheme = ${JSON.stringify(cs)};
    } catch {}
  })();`;
}

function buildElementPickerScript(enable: boolean): string {
  if (!enable) {
    return `(() => {
      if (window.__t1PickerCleanup) { window.__t1PickerCleanup(); window.__t1PickerCleanup = null; }
    })();`;
  }
  return `(() => {
    if (window.__t1PickerCleanup) window.__t1PickerCleanup();
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #2563eb;background:rgba(37,99,235,0.12);border-radius:3px;transition:all 60ms ease;';
    document.documentElement.appendChild(box);
    const cssPath = (el) => {
      if (!el || el.nodeType !== 1) return '';
      if (el.id) return '#' + CSS.escape(el.id);
      const parts = [];
      let cur = el;
      while (cur && cur.nodeType === 1 && parts.length < 4) {
        let sel = cur.tagName.toLowerCase();
        if (cur.classList && cur.classList.length) {
          sel += '.' + Array.from(cur.classList).slice(0, 2).map((c) => CSS.escape(c)).join('.');
        }
        parts.unshift(sel);
        if (cur.id) break;
        cur = cur.parentElement;
      }
      return parts.join(' > ');
    };
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === box) return;
      const r = el.getBoundingClientRect();
      box.style.left = r.left + 'px';
      box.style.top = r.top + 'px';
      box.style.width = r.width + 'px';
      box.style.height = r.height + 'px';
    };
    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      const payload = {
        type: 't1-element-picked',
        selector: cssPath(el),
        tag: el && el.tagName ? el.tagName.toLowerCase() : '',
        text: el && el.innerText ? String(el.innerText).trim().slice(0, 120) : '',
      };
      cleanup();
      if (window.nsh && typeof window.nsh.postMessage === 'function') {
        window.nsh.postMessage(JSON.stringify(payload));
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    const cleanup = () => {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      if (box.parentNode) box.parentNode.removeChild(box);
      window.__t1PickerCleanup = null;
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    window.__t1PickerCleanup = cleanup;
  })();`;
}

let tabSeq = 0;

export function BrowserPanel(props: {
  cwd?: string;
  env?: EnvironmentRecord;
  maxWidth?: number;
  homepage?: string;
  restoreTabs?: boolean;
  searchTemplate?: string;
  defaultZoomFactor?: number;
  defaultAppearance?: "system" | "light" | "dark";
  defaultViewport?:
    | { kind: "fill" }
    | { kind: "sized"; width: number; height: number; presetId?: string };
  initialUrl?: string;
  requestedPreview?: { seq: number; url: string } | null;
  hideMiniPlayerAction?: boolean;
  onOpenMiniPlayer?: (payload: { url: string; title: string; zoom: number }) => void;
  onPopoutWindow?: (payload: { url: string; title: string; zoom: number }) => void;
  onElementPicked?: (summary: string) => void;
  agentTabId?: string | null;
  agentTabs?: SidecarTabSummary[];
  sidecarClient?: BrowserSidecarClient | null;
  onSelectAgentTab?: (tabId: string | null) => void;
}) {
  const tabs = signal<BrowserTab[]>(
    props.initialUrl
      ? [{ id: "t1", url: props.initialUrl, title: "" }]
      : [{ id: "t1", url: "", title: "" }],
  );
  const activeId = signal("t1");
  const urlDraft = signal(props.initialUrl ?? "");
  const nav = signal<WebViewNavigation | null>(null);
  const loadError = signal<string | null>(null);
  const history = signal<BrowserHistoryEntry[]>([]);
  const servers = signal<{ host: string; port: number; processName: string; url: string }[]>([]);
  const refs: Record<string, WebViewRef | undefined> = {};
  let lastSyncedUrl = props.initialUrl ?? "";
  let lastHandledPreviewSeq = 0;

  // Advanced preview state
  const zoom = signal(clampZoomFactor(props.defaultZoomFactor ?? 1));
  const zoomIndicatorVisible = signal(false);
  let zoomTimer: ReturnType<typeof setTimeout> | null = null;
  const previewScheme = signal<"system" | "light" | "dark">(
    props.defaultAppearance ?? "system",
  );
  const findOpen = signal(false);
  const findQuery = signal("");
  const findMatches = signal<{ active: number; total: number } | null>(null);
  const deviceToolbarOpen = signal(false);
  const initViewport = (() => {
    const v = props.defaultViewport;
    if (!v || v.kind === "fill") {
      return { preset: "responsive", width: 390, height: 844 };
    }
    const inPanel =
      v.presetId && PREVIEW_VIEWPORT_PRESETS.some((p) => p.id === v.presetId);
    return {
      preset: inPanel ? (v.presetId as string) : "custom",
      width: v.width,
      height: v.height,
    };
  })();
  const viewportPreset = signal(initViewport.preset);
  const viewportWidth = signal(initViewport.width);
  const viewportHeight = signal(initViewport.height);
  const aspectLocked = signal(false);
  const aspectRatio = signal<number | null>(null);
  const lastEditedDim = signal<"width" | "height">("width");
  const widthDraft = signal(String(initViewport.width));
  const heightDraft = signal(String(initViewport.height));
  const pickActive = signal(false);
  const statusNotice = signal<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;

  const flashNotice = (msg: string) => {
    statusNotice.set(msg);
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => statusNotice.set(null), 2400);
  };

  const applyZoomAndScheme = (ref?: WebViewRef) => {
    const target = ref ?? refs[activeId()];
    if (!target) return;
    target.injectJavaScript(buildZoomAndSchemeScript(zoom(), previewScheme()));
  };

  const setZoom = (next: number) => {
    const clamped = clampZoomFactor(next);
    zoom.set(clamped);
    applyZoomAndScheme();
    zoomIndicatorVisible.set(true);
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => zoomIndicatorVisible.set(false), 1500);
  };

  const setScheme = (next: "system" | "light" | "dark") => {
    previewScheme.set(next);
    applyZoomAndScheme();
  };

  const runFind = (query: string, forward: boolean, resetOrdinal = false) => {
    const ref = refs[activeId()];
    if (!ref || !query) {
      findMatches.set(null);
      return;
    }
    const qJson = JSON.stringify(query);
    const script = `(() => {
      try {
        const q = ${qJson};
        const text = (document.body && document.body.innerText) || '';
        const lower = text.toLowerCase();
        const ql = q.toLowerCase();
        let total = 0, pos = 0;
        while (ql && (pos = lower.indexOf(ql, pos)) !== -1) { total++; pos += ql.length; }
        const found = typeof window.find === 'function' ? window.find(q, false, ${!forward}, true, false, false, false) : false;
        return { total, found };
      } catch { return { total: 0, found: false }; }
    })()`;
    void ref
      .evaluate(script)
      .then((res) => {
        const val = (res?.value ?? {}) as { total?: number; found?: boolean };
        const total = typeof val.total === "number" ? val.total : 0;
        if (total === 0) {
          findMatches.set({ active: 0, total: 0 });
          return;
        }
        const prev = findMatches();
        const nextActive = resetOrdinal || !prev || prev.total !== total
          ? 1
          : forward
            ? (prev.active % total) + 1
            : ((prev.active - 2 + total) % total) + 1;
        findMatches.set({ active: nextActive, total });
      })
      .catch(() => {
        ref.injectJavaScript(
          `try { window.find(${qJson}, false, ${!forward}, true); } catch {}`,
        );
      });
  };

  const togglePicker = (next?: boolean) => {
    const target = next ?? !pickActive();
    pickActive.set(target);
    refs[activeId()]?.injectJavaScript(buildElementPickerScript(target));
  };

  const activeTab = (): BrowserTab =>
    tabs().find((x) => x.id === activeId()) ?? tabs()[0];

  const persistTabs = () => {
    if (props.initialUrl) return;
    void Storage.setItem(
      BROWSER_TABS_KEY,
      JSON.stringify({ tabs: tabs(), activeId: activeId() }),
    ).catch(() => {});
  };
  const persistHistory = (entries: BrowserHistoryEntry[]) => {
    void Storage.setItem(BROWSER_HISTORY_KEY, JSON.stringify(entries)).catch(() => {});
  };

  void (async () => {
    if (!props.initialUrl && !lastHandledPreviewSeq) {
      try {
        const restored =
          props.restoreTabs === false
            ? null
            : parseBrowserTabs(await Storage.getItem(BROWSER_TABS_KEY));
        if (lastHandledPreviewSeq > 0) return;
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
    }
    try {
      history.set(parseBrowserHistory(await Storage.getItem(BROWSER_HISTORY_KEY)));
    } catch {}
    if (!props.env) {
      const entries = await probeLocalServers().catch(() => []);
      if (entries.length) {
        servers.set(
          entries.map((e) => ({
            host: e.host,
            port: e.port,
            processName: e.processName,
            url: "http://" + e.host + ":" + e.port + "/",
          })),
        );
      } else {
        const found: { host: string; port: number; processName: string }[] = [];
        for (const port of DEV_PORTS) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 350);
            await fetch("http://127.0.0.1:" + port + "/", { signal: ctrl.signal });
            clearTimeout(timer);
            found.push({ host: "localhost", port, processName: "" });
            if (found.length >= 3) break;
          } catch {}
        }
        if (found.length) {
          servers.set(
            found.map((e) => ({ ...e, url: "http://localhost:" + e.port + "/" })),
          );
        }
      }
    }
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
    pickActive.set(false);
    setTab(activeId(), { url });
    urlDraft.set(url);
    lastSyncedUrl = url;
  };
  effect(() => {
    const req = props.requestedPreview;
    if (req && req.seq > lastHandledPreviewSeq && req.url.trim()) {
      lastHandledPreviewSeq = req.seq;
      navigate(req.url);
    }
  });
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
    pickActive.set(false);
    findOpen.set(false);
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
      pickActive.set(false);
    }
    persistTabs();
  };

  const applyViewportPreset = (id: string) => {
    viewportPreset.set(id);
    if (id === "responsive") return;
    const preset = PREVIEW_VIEWPORT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    viewportWidth.set(preset.width);
    viewportHeight.set(preset.height);
    widthDraft.set(String(preset.width));
    heightDraft.set(String(preset.height));
  };

  const commitCustomDimensions = () => {
    const w = parseInt(widthDraft(), 10);
    const h = parseInt(heightDraft(), 10);
    const valid = (v: number) =>
      Number.isInteger(v) &&
      v >= PREVIEW_VIEWPORT_MIN_DIMENSION &&
      v <= PREVIEW_VIEWPORT_MAX_DIMENSION;
    let nextW = valid(w) ? w : viewportWidth();
    let nextH = valid(h) ? h : viewportHeight();
    if (aspectLocked() && aspectRatio() !== null) {
      const ratio = aspectRatio()!;
      if (lastEditedDim() === "width" && valid(w)) {
        nextH = Math.round(w / ratio);
      } else if (lastEditedDim() === "height" && valid(h)) {
        nextW = Math.round(h * ratio);
      }
    }
    nextW = Math.min(
      PREVIEW_VIEWPORT_MAX_DIMENSION,
      Math.max(PREVIEW_VIEWPORT_MIN_DIMENSION, nextW),
    );
    nextH = Math.min(
      PREVIEW_VIEWPORT_MAX_DIMENSION,
      Math.max(PREVIEW_VIEWPORT_MIN_DIMENSION, nextH),
    );
    viewportWidth.set(nextW);
    viewportHeight.set(nextH);
    viewportPreset.set("custom");
    widthDraft.set(String(nextW));
    heightDraft.set(String(nextH));
  };

  const rotateViewport = () => {
    const nextW = viewportHeight();
    const nextH = viewportWidth();
    viewportWidth.set(nextW);
    viewportHeight.set(nextH);
    widthDraft.set(String(nextW));
    heightDraft.set(String(nextH));
    if (aspectLocked()) aspectRatio.set(nextW / Math.max(1, nextH));
  };

  const chromeBtn =
    "size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent disabled:opacity-40";
  const menuItemClass =
    "flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent";
  const isFixedViewport = () => deviceToolbarOpen() && viewportPreset() !== "responsive";

  return (
    <View
      class="w-full self-center flex-1 min-h-0"
      style={props.maxWidth ? { maxWidth: props.maxWidth } : undefined}
    >
      {/* Tab strip */}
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
              pickActive.set(false);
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

      {/* Chrome row (PreviewChromeRow.tsx) */}
      <View class="flex-row items-center gap-1 px-2 py-1.5 border-b border-border/60">
        <Button
          class={chromeBtn}
          accessibilityLabel={t("Back")}
          disabled={!nav()?.canGoBack}
          onPress={() => refs[activeId()]?.goBack()}
        >
          <Icon name="chevron-left" size={15} />
        </Button>
        <Button
          class={chromeBtn}
          accessibilityLabel={t("Forward")}
          disabled={!nav()?.canGoForward}
          onPress={() => refs[activeId()]?.goForward()}
        >
          <Icon name="chevron-right" size={15} />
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
          <Icon name={nav()?.loading ? "x" : "rotate-cw"} size={14} />
        </Button>
        <Input
          value={urlDraft()}
          onChange={(e) => urlDraft.set(e.value)}
          onSubmit={() => navigate(urlDraft())}
          placeholder={t("Search or enter URL")}
          accessibilityLabel={t("Search or enter URL")}
          class="flex-1 h-7 text-xs px-2 border border-border rounded-md bg-background"
        />
        <Button
          class={chromeBtn}
          accessibilityLabel={t("Open in system browser")}
          tooltip={t("Open in system browser")}
          disabled={!activeTab().url}
          onPress={() => {
            if (activeTab().url) void openUrl(activeTab().url).catch(() => {});
          }}
        >
          <Icon name="square-arrow-out-up-right" size={14} />
        </Button>
        {/* Pick element */}
        <Button
          class={`${chromeBtn} ${pickActive() ? "bg-accent" : ""}`}
          accessibilityLabel={pickActive() ? t("Cancel annotation") : t("Annotate preview")}
          tooltip={
            pickActive()
              ? t("Cancel annotation (Esc)")
              : t("Annotate elements, regions, and drawings")
          }
          disabled={!activeTab().url}
          onPress={() => togglePicker()}
        >
          <Icon name="mouse-pointer-click" size={14} />
        </Button>
        {/* Device viewport toolbar toggle */}
        <Button
          class={`${chromeBtn} ${deviceToolbarOpen() ? "bg-accent" : ""}`}
          accessibilityLabel={
            deviceToolbarOpen() ? t("Hide device toolbar") : t("Show device toolbar")
          }
          disabled={!activeTab().url}
          onPress={() => deviceToolbarOpen.set(!deviceToolbarOpen())}
        >
          <Icon name="smartphone" size={14} />
        </Button>
        {/* Floating mini-player */}
        {!props.hideMiniPlayerAction && props.onOpenMiniPlayer ? (
          <Button
            class={chromeBtn}
            accessibilityLabel={t("Floating browser preview")}
            disabled={!activeTab().url}
            onPress={() =>
              props.onOpenMiniPlayer?.({
                url: activeTab().url,
                title: browserTabLabel(activeTab()),
                zoom: zoom(),
              })
            }
          >
            <Icon name="picture-in-picture-2" size={14} />
          </Button>
        ) : null}
        {props.sidecarClient ? (
          <Button
            testID="agent-browser-toggle"
            class={chromeBtn + (props.agentTabId ? " bg-accent" : "")}
            accessibilityLabel={t("Agent browser")}
            tooltip={t("Agent browser")}
            disabled={!(props.agentTabs && props.agentTabs.length)}
            onPress={() => {
              if (props.agentTabId) props.onSelectAgentTab?.(null);
              else props.onSelectAgentTab?.(props.agentTabs?.[0]?.tabId ?? null);
            }}
          >
            <Icon name="bot" size={14} />
          </Button>
        ) : null}
        {/* PreviewMoreMenu */}
        <Menu
          trigger={
            <View class={chromeBtn} accessibilityLabel={t("Preview menu")}>
              <Icon name="more-vertical" size={14} />
            </View>
          }
          popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-md"
        >
          <MenuItem
            class="flex-row items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => {
              if (!activeTab().url) return;
              findOpen.set(true);
            }}
          >
            <Text>{t("Find on page")}</Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => {
              const ref = refs[activeId()];
              if (!ref) return;
              ref.injectJavaScript("location.reload(true);");
            }}
          >
            <Text>{t("Hard reload")}</Text>
          </MenuItem>
          {props.onPopoutWindow ? (
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
              onSelect={() => {
                if (!activeTab().url) return;
                props.onPopoutWindow?.({
                  url: activeTab().url,
                  title: browserTabLabel(activeTab()),
                  zoom: zoom(),
                });
              }}
            >
              <Text>{t("Open separate preview window")}</Text>
            </MenuItem>
          ) : null}
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => deviceToolbarOpen.set(!deviceToolbarOpen())}
          >
            <Text>
              {deviceToolbarOpen() ? t("Hide device toolbar") : t("Show device toolbar")}
            </Text>
          </MenuItem>
          {/* Original PreviewMoreMenu: Appearance is a radio submenu and
              Zoom a row with its own -/percent/+/reset controls. */}
          <Submenu
            trigger={
              <View class={menuItemClass + " justify-between"}>
                <Text>{t("Appearance")}</Text>
                <Icon name="chevron-right" size={13} />
              </View>
            }
            back={
              <View class={menuItemClass}>
                <Icon name="undo-2" size={13} />
                <Text>{t("Back")}</Text>
              </View>
            }
          >
            {(["system", "light", "dark"] as const).map((value) => (
              <MenuItem
                class={menuItemClass}
                role="menuitemradio"
                checked={previewScheme() === value}
                indicator={<Icon name="check" size={13} />}
                onSelect={() => setScheme(value)}
              >
                <Text>
                  {value === "system" ? t("System") : value === "light" ? t("Light") : t("Dark")}
                </Text>
              </MenuItem>
            ))}
          </Submenu>
          <MenuSeparator />
          <MenuItem class={menuItemClass + " justify-between"} closeOnSelect={false}>
            <Text>{t("Zoom")}</Text>
            <View class="flex-row items-center gap-1">
              <Button
                class="size-5 items-center justify-center rounded border border-border hover:bg-accent"
                accessibilityLabel={t("Zoom out")}
                onPress={() => setZoom(zoom() - 0.1)}
              >
                <Icon name="minus" size={11} />
              </Button>
              <Text
                class="text-xs tabular-nums text-muted-foreground"
                style={{ width: 40, textAlign: "center" }}
              >
                {Math.round(zoom() * 100) + "%"}
              </Text>
              <Button
                class="size-5 items-center justify-center rounded border border-border hover:bg-accent"
                accessibilityLabel={t("Zoom in")}
                onPress={() => setZoom(zoom() + 0.1)}
              >
                <Icon name="plus" size={11} />
              </Button>
              <Button
                class="size-5 items-center justify-center rounded hover:bg-accent"
                accessibilityLabel={t("Reset zoom")}
                onPress={() => setZoom(1)}
              >
                <Icon name="rotate-ccw" size={11} />
              </Button>
            </View>
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => {
              refs[activeId()]?.injectJavaScript(
                'try { document.cookie.split(";").forEach(function (c) { var n = c.split("=")[0].trim(); if (n) document.cookie = n + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/"; }); } catch {}',
              );
            }}
          >
            <Text>{t("Clear cookies")}</Text>
          </MenuItem>
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-accent focus:bg-accent"
            onSelect={() => {
              refs[activeId()]?.injectJavaScript(
                "try { localStorage.clear(); sessionStorage.clear(); } catch {}",
              );
            }}
          >
            <Text>{t("Clear cache")}</Text>
          </MenuItem>
        </Menu>
      </View>

      {/* Device Viewport Toolbar (BrowserDeviceToolbar.tsx) */}
      {deviceToolbarOpen() && activeTab().url ? (
        <View class="flex-row items-center gap-1.5 px-2 py-1 border-b border-border/60 bg-muted/30">
          <Text class="text-xs text-muted-foreground">{t("Dimensions")}</Text>
          <View class="w-[120px]">
            <Select
              class="w-full"
              placement="bottom"
              align="start"
              cover={false}
              popupClass="bg-popover border border-border rounded-lg shadow-lg p-1"
              listClass="max-h-[280px]"
              itemClass="h-7 px-2 rounded-md flex-row items-center text-xs text-foreground hover:bg-accent focus:bg-accent selected:bg-accent selected:font-medium"
              trigger={
                <View class="w-full h-7 flex-row items-center gap-1 rounded-md border border-border bg-background px-2">
                  <Text class="flex-1 text-xs text-foreground" style={{ numberOfLines: 1 }}>
                    {viewportPreset() === "responsive"
                      ? t("Responsive")
                      : (PREVIEW_VIEWPORT_PRESETS.find((p) => p.id === viewportPreset())?.label ??
                        t("Responsive"))}
                  </Text>
                  <Icon name="chevron-down" size={12} />
                </View>
              }
              value={viewportPreset()}
              onChange={(e) => {
                if (e.value != null) applyViewportPreset(e.value);
              }}
              items={[
                { value: "responsive", title: t("Responsive") },
                ...PREVIEW_VIEWPORT_PRESETS.map((p) => ({
                  value: p.id,
                  title: `${p.label} (${p.width}×${p.height})`,
                })),
              ]}
              accessibilityLabel={t("Browser device preset")}
            />
          </View>
          <Input
            value={widthDraft()}
            onChange={(e) => {
              widthDraft.set(e.value);
              lastEditedDim.set("width");
            }}
            onBlur={commitCustomDimensions}
            onSubmit={commitCustomDimensions}
            accessibilityLabel={t("Viewport width")}
            class="w-[48px] h-7 text-xs text-center px-1 border border-border rounded-md bg-background font-mono"
          />
          <Text class="text-xs text-muted-foreground">×</Text>
          <Input
            value={heightDraft()}
            onChange={(e) => {
              heightDraft.set(e.value);
              lastEditedDim.set("height");
            }}
            onBlur={commitCustomDimensions}
            onSubmit={commitCustomDimensions}
            accessibilityLabel={t("Viewport height")}
            class="w-[48px] h-7 text-xs text-center px-1 border border-border rounded-md bg-background font-mono"
          />
                    <Button
            class={chromeBtn + (aspectLocked() ? " bg-accent" : "")}
            accessibilityLabel={
              aspectLocked() ? t("Unlock viewport aspect ratio") : t("Lock viewport aspect ratio")
            }
            tooltip={aspectLocked() ? t("Unlock aspect ratio") : t("Lock aspect ratio")}
            onPress={() => {
              const on = !aspectLocked();
              aspectLocked.set(on);
              if (on) aspectRatio.set(viewportWidth() / Math.max(1, viewportHeight()));
            }}
          >
            <Icon name="link-2" size={13} />
          </Button>
<Button
            class={chromeBtn}
            accessibilityLabel={t("Rotate viewport")}
            onPress={rotateViewport}
          >
            <Icon name="rotate-cw" size={13} />
          </Button>
          <View class="flex-1" />
          <Button
            class={chromeBtn}
            accessibilityLabel={t("Close device toolbar")}
            tooltip={t("Close device toolbar")}
            onPress={() => {
              deviceToolbarOpen.set(false);
            }}
          >
            <Icon name="x" size={13} />
          </Button>
        </View>
      ) : null}

      {loadError() ? (
        <Text class="px-2 py-1 text-xs" style={{ color: "#dc2626" }}>
          {loadError()}
        </Text>
      ) : null}
      {statusNotice() ? (
        <View class="px-3 py-1 bg-muted/60 border-b border-border/50 flex-row items-center justify-between">
          <Text class="text-xs text-foreground" style={{ numberOfLines: 1 }}>
            {statusNotice()}
          </Text>
          <Button
            class="size-5 items-center justify-center rounded hover:bg-accent"
            accessibilityLabel={t("Close")}
            onPress={() => statusNotice.set(null)}
          >
            <Icon name="x" size={11} />
          </Button>
        </View>
      ) : null}

      {props.agentTabId && props.sidecarClient ? (
        <View class="flex-1 min-h-0 flex-col">
          <View class="flex-row items-center gap-2 px-2 py-1 border-b border-border/60">
            <Icon name="bot" size={13} />
            <Text class="flex-1 text-xs text-foreground" style={{ numberOfLines: 1 }}>
              {agentStatusByTab()[props.agentTabId]?.url ?? props.agentTabId}
            </Text>
            <Button
              class={chromeBtn}
              accessibilityLabel={t("Close tab")}
              onPress={() => {
                void sidecarCloseTab(props.sidecarClient!, props.agentTabId!);
                props.onSelectAgentTab?.(null);
              }}
            >
              <Icon name="x" size={12} />
            </Button>
          </View>
          <AgentBrowserFrame client={props.sidecarClient} tabId={props.agentTabId} />
        </View>
      ) : activeTab().url ? (
        <View class="flex-1 min-h-0" style={{ position: "relative" }}>
          {isFixedViewport() ? (
            <Scroll class="flex-1 bg-muted/30">
              <View class="items-center py-4 px-3">
                <View
                  class="rounded-lg border border-border bg-background overflow-hidden shadow-sm"
                  style={{ width: viewportWidth(), height: viewportHeight() }}
                >
                  <WebView
                    ref={(r: WebViewRef) => {
                      refs[activeTab().id] = r;
                    }}
                    src={activeTab().url}
                    allowOrigin={originOf(activeTab().url)}
                    zoomable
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
                      applyZoomAndScheme();
                    }}
                    onMessage={(e) => {
                      try {
                        const msg = JSON.parse(e.data) as {
                          type?: string;
                          selector?: string;
                          text?: string;
                        };
                        if (msg.type === "t1-element-picked" && msg.selector) {
                          pickActive.set(false);
                          const summary = msg.text
                            ? `${msg.selector} ("${msg.text}")`
                            : msg.selector;
                          void Clipboard.writeText(msg.selector).catch(() => {});
                          props.onElementPicked?.(summary);
                          flashNotice(`${t("Copied element selector")}: ${msg.selector}`);
                        }
                      } catch {}
                    }}
                    onError={(e) => loadError.set(e.message)}
                  />
                </View>
              </View>
            </Scroll>
          ) : (
            <WebView
              ref={(r: WebViewRef) => {
                refs[activeTab().id] = r;
              }}
              src={activeTab().url}
              allowOrigin={originOf(activeTab().url)}
              zoomable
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
                applyZoomAndScheme();
              }}
              onMessage={(e) => {
                try {
                  const msg = JSON.parse(e.data) as {
                    type?: string;
                    selector?: string;
                    text?: string;
                  };
                  if (msg.type === "t1-element-picked" && msg.selector) {
                    pickActive.set(false);
                    const summary = msg.text
                      ? `${msg.selector} ("${msg.text}")`
                      : msg.selector;
                    void Clipboard.writeText(msg.selector).catch(() => {});
                    props.onElementPicked?.(summary);
                    flashNotice(`${t("Copied element selector")}: ${msg.selector}`);
                  }
                } catch {}
              }}
              onError={(e) => loadError.set(e.message)}
            />
          )}

          {/* In-page Find bar (PreviewFindBar.tsx) */}
          {findOpen() ? (
            <View
              class="flex-row items-center gap-1 rounded-lg border border-border bg-popover px-2 py-1 shadow-md"
              style={{ position: "absolute", top: 10, right: 10, zIndex: 30, width: 300 }}
            >
              <Input
                value={findQuery()}
                onChange={(e) => {
                  findQuery.set(e.value);
                  runFind(e.value, true, true);
                }}
                onSubmit={() => runFind(findQuery(), true)}
                placeholder={t("Find in page")}
                accessibilityLabel={t("Find in page")}
                class="flex-1 h-7 text-xs px-1.5 bg-background rounded border border-border"
              />
              {findMatches() ? (
                <Text class="text-[11px] font-mono text-muted-foreground px-1">
                  {`${findMatches()!.total === 0 ? 0 : findMatches()!.active}/${findMatches()!.total}`}
                </Text>
              ) : null}
              <Button
                class="size-6 items-center justify-center rounded hover:bg-accent"
                accessibilityLabel={t("Previous match")}
                onPress={() => runFind(findQuery(), false)}
              >
                <Icon name="chevron-up" size={13} />
              </Button>
              <Button
                class="size-6 items-center justify-center rounded hover:bg-accent"
                accessibilityLabel={t("Next match")}
                onPress={() => runFind(findQuery(), true)}
              >
                <Icon name="chevron-down" size={13} />
              </Button>
              <Button
                class="size-6 items-center justify-center rounded hover:bg-accent"
                accessibilityLabel={t("Close find")}
                onPress={() => {
                  findOpen.set(false);
                  findQuery.set("");
                  findMatches.set(null);
                }}
              >
                <Icon name="x" size={13} />
              </Button>
            </View>
          ) : null}

          {/* Transient ZoomIndicator pill (ZoomIndicator.tsx) */}
          {zoomIndicatorVisible() && !findOpen() ? (
            <View
              class="rounded-full border border-border bg-popover px-2.5 py-1 shadow-sm"
              style={{ position: "absolute", top: 10, right: 10, zIndex: 25 }}
            >
              <Text class="text-xs font-medium text-foreground">
                {`${Math.round(zoom() * 100)}%`}
              </Text>
            </View>
          ) : null}
        </View>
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
                  {servers().map((server, idx) => (
                    <Button
                      class={"w-full flex-row items-center gap-2 py-2.5" + (idx === 0 ? "" : " border-t border-border/60")}
                      accessibilityLabel={server.processName || t("Listening")}
                      onPress={() => navigate(server.url)}
                    >
                      <Icon name="globe" size={13} />
                      <View class="flex-1 min-w-0">
                        <Text class="text-sm text-foreground">{server.processName || t("Listening")}</Text>
                        <Text class="text-xs text-muted-foreground">{server.host}:{server.port}</Text>
                      </View>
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
