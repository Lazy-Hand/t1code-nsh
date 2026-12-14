import { Image, signal, Text, View, WebView, type ViewRef, type WebViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import { Window } from "nsh/desktop";
import { BrowserPanel, clampZoomFactor, originOf } from "./BrowserPanel";
import { Icon } from "./Icon";
import { t } from "./i18n";
import {
  agentFrameState,
  agentStatusByTab,
  ensureFramePolling,
  ensureStatusPolling,
  sidecarInput,
  sidecarRequest,
  type BrowserSidecarClient,
} from "./browserSidecar";

// Floating browser mini-player & separate pop-out window (mirrors
// ThreadPreviewMiniPlayer.tsx + previewMiniPlayerLayout.ts):
// - Anchored floating card over the chat canvas (default bottom-right
//   above the composer, borderRadius 12, edge gap 12).
// - Quick controls: Reload, Compact/Expanded size toggle, corner cycle,
//   Pop into separate native desktop <Window>, Dock back into RightPanel,
//   and Close.

export interface BrowserMiniPlayerState {
  url: string;
  title: string;
  zoom: number;
  /** Agent (sidecar) tab id; when set the frame stream replaces the WebView. */
  tabId?: string;
}

type MiniCorner = "bottom-right" | "top-right" | "bottom-left";

export function openSeparateBrowserWindow(opts: {
  url: string;
  title: string;
  zoom: number;
  cwd?: string;
  searchTemplate?: string;
}): boolean {
  try {
    Window.open(
      () => (
        <View class="flex-1 bg-background">
          <BrowserPanel
            initialUrl={opts.url}
            defaultZoomFactor={opts.zoom}
            cwd={opts.cwd}
            searchTemplate={opts.searchTemplate}
            hideMiniPlayerAction
          />
        </View>
      ),
      {
        id: "t1code-browser-popout",
        title: opts.title || t("Browser"),
        defaultSize: { width: 520, height: 700 },
        minSize: { width: 320, height: 320 },
      },
    );
    return true;
  } catch {
    return false;
  }
}


/** Live agent-browser frame view: polls screencast frames from the
 * sidecar, forwards clicks (mapped through the measured box) and
 * typed text/keys back as CDP input. */
export function AgentBrowserFrame(props: {
  client: BrowserSidecarClient;
  tabId: string;
}) {
  ensureFramePolling(props.client, props.tabId);
  ensureStatusPolling(props.client, props.tabId);
  const keyDraft = signal("");
  let lastText = "";
  let containerRef: ViewRef | undefined;
  const frame = () => agentFrameState()[props.tabId];
  const status = () => agentStatusByTab()[props.tabId];
  const onTap = (e: { pageX: number; pageY: number }) => {
    const client = props.client;
    const tabId = props.tabId;
    void containerRef
      ?.measure()
      .then((m) => {
        if (!m || m.bounds.size.width <= 0 || m.bounds.size.height <= 0) return;
        const f = agentFrameState()[tabId];
        const cssW = f?.width ?? 1280;
        const cssH = f?.height ?? 800;
        const x = ((e.pageX - m.pagePosition.x) / m.bounds.size.width) * cssW;
        const y = ((e.pageY - m.pagePosition.y) / m.bounds.size.height) * cssH;
        void sidecarInput(client, tabId, { type: "click", x, y });
      })
      .catch(() => {});
  };
  const answerDialog = (accept: boolean) => {
    void sidecarRequest(props.client, "POST", "/tabs/" + encodeURIComponent(props.tabId) + "/dialog", {
      accept,
    });
  };
  return (
    <View class="flex-1 min-h-0 flex-col">
      {status()?.dialog ? (
        <View class="flex-row items-center gap-2 px-2 py-1.5 border-b border-border/60 bg-muted/40">
          <Text class="flex-1 text-xs text-foreground" style={{ numberOfLines: 1 }}>
            {status()!.dialog!.message}
          </Text>
          <Button
            class="h-6 px-2 items-center justify-center rounded hover:bg-accent shrink-0"
            accessibilityLabel={t("Cancel")}
            onPress={() => answerDialog(false)}
          >
            <Text class="text-xs text-foreground">{t("Cancel")}</Text>
          </Button>
          <Button
            class="h-6 px-2 items-center justify-center rounded bg-primary shrink-0"
            accessibilityLabel={t("OK")}
            onPress={() => answerDialog(true)}
          >
            <Text class="text-xs text-primary-foreground">{t("OK")}</Text>
          </Button>
        </View>
      ) : null}
      <View
        ref={(r: ViewRef) => {
          containerRef = r;
        }}
        class="flex-1 min-h-0"
        onStartShouldSetResponder={() => true}
        onResponderRelease={onTap}
      >
        {frame()?.src ? (
          <Image
            src={frame()!.src}
            accessibilityLabel={t("Floating browser preview")}
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        ) : (
          <View class="flex-1 items-center justify-center">
            <Text class="text-xs text-muted-foreground">{t("Loading agent browser...")}</Text>
          </View>
        )}
      </View>
      <View class="flex-row items-center gap-1 px-2 py-1 border-t border-border/60">
        <Input
          value={keyDraft()}
          onChange={(e) => {
            const v = e.value;
            const delta = v.startsWith(lastText) ? v.slice(lastText.length) : v;
            lastText = "";
            keyDraft.set("");
            if (delta) {
              void sidecarInput(props.client, props.tabId, { type: "text", text: delta });
            }
          }}
          onKeyPress={(e) => {
            const map: Record<string, string> = {
              enter: "Enter",
              escape: "Escape",
              tab: "Tab",
              backspace: "Backspace",
            };
            const key = map[String(e.key).toLowerCase()];
            if (key) {
              void sidecarInput(props.client, props.tabId, { type: "key", key });
            }
          }}
          placeholder={t("Type to send keys to the agent browser")}
          accessibilityLabel={t("Agent browser keys")}
          class="flex-1 h-7 text-xs px-1.5 bg-background rounded border border-border"
        />
      </View>
    </View>
  );
}

export function BrowserMiniPlayer(props: {
  state: BrowserMiniPlayerState;
  client?: BrowserSidecarClient | null;
  cwd?: string;
  searchTemplate?: string;
  onDockToPanel: (state: BrowserMiniPlayerState) => void;
  onClose: () => void;
}) {
  const expanded = signal(false);
  const corner = signal<MiniCorner>("bottom-right");
  let webRef: WebViewRef | undefined;

  const cycleCorner = () => {
    const c = corner();
    corner.set(
      c === "bottom-right" ? "top-right" : c === "top-right" ? "bottom-left" : "bottom-right",
    );
  };

  const dragOffset = signal({ x: 0, y: 0 });
  let dragStart: { px: number; py: number; ox: number; oy: number } | null = null;
  const posStyle = () => {
    const w = expanded() ? 480 : 320;
    const h = expanded() ? 360 : 320;
    const c = corner();
    const off = dragOffset();
    return {
      position: "absolute" as const,
      width: w,
      height: h,
      zIndex: 45,
      ...(c === "top-right"
        ? { top: 64, right: 12 }
        : c === "bottom-left"
          ? { bottom: 120, left: 12 }
          : { bottom: 120, right: 12 }),
      ...(off.x !== 0 ? { marginLeft: off.x } : {}),
      ...(off.y !== 0 ? { marginTop: off.y } : {}),
    };
  };

  const btnCls = "size-6 shrink-0 items-center justify-center rounded hover:bg-accent";

  return (
    <View
      class="rounded-xl border border-border bg-card shadow-xl overflow-hidden flex-col"
      style={posStyle()}
      accessibilityLabel={t("Floating browser preview")}
    >
      <View
        class="h-8 px-2 flex-row items-center gap-1 border-b border-border/60 bg-background"
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          dragStart = { px: e.pageX, py: e.pageY, ox: dragOffset().x, oy: dragOffset().y };
        }}
        onResponderMove={(e) => {
          if (!dragStart) return;
          dragOffset.set({
            x: dragStart.ox + (e.pageX - dragStart.px),
            y: dragStart.oy + (e.pageY - dragStart.py),
          });
        }}
        onResponderRelease={() => {
          dragStart = null;
        }}
        onResponderTerminate={() => {
          dragStart = null;
        }}
      >
        <Icon name="globe" size={12} />
        <Text class="flex-1 text-xs font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {props.state.title || props.state.url}
        </Text>
        <Button
          class={btnCls}
          accessibilityLabel={t("Refresh")}
          onPress={() => webRef?.reload()}
        >
          <Icon name="rotate-cw" size={12} />
        </Button>
        <Button
          class="h-6 px-1.5 items-center justify-center rounded hover:bg-accent shrink-0"
          accessibilityLabel={expanded() ? t("Compact") : t("Expanded")}
          onPress={() => expanded.set(!expanded())}
        >
          <Text class="text-[10px] text-muted-foreground">
            {expanded() ? t("Compact") : t("Expanded")}
          </Text>
        </Button>
        <Button
          class={btnCls}
          accessibilityLabel={t("Move corner")}
          onPress={cycleCorner}
        >
          <Icon name="square-split-horizontal" size={12} />
        </Button>
        <Button
          class={btnCls}
          accessibilityLabel={t("Pop into separate window")}
          onPress={() => {
            if (
              openSeparateBrowserWindow({
                url: props.state.url,
                title: props.state.title,
                zoom: props.state.zoom,
                cwd: props.cwd,
                searchTemplate: props.searchTemplate,
              })
            ) {
              props.onClose();
            }
          }}
        >
          <Icon name="picture-in-picture-2" size={12} />
        </Button>
        <Button
          class={btnCls}
          accessibilityLabel={t("Open preview in right panel")}
          onPress={() => props.onDockToPanel(props.state)}
        >
          <Icon name="panel-right" size={12} />
        </Button>
        <Button
          class={btnCls}
          accessibilityLabel={t("Close floating preview")}
          tooltip={t("Close floating preview")}
          onPress={props.onClose}
        >
          <Icon name="x" size={12} />
        </Button>
      </View>
      {props.state.tabId && props.client ? (
        <AgentBrowserFrame client={props.client} tabId={props.state.tabId} />
      ) : (
      <WebView
        ref={(r: WebViewRef) => {
          webRef = r;
        }}
        src={props.state.url}
        allowOrigin={originOf(props.state.url)}
        zoomable
        style={{ flex: 1 }}
        accessibilityLabel={t("Floating browser preview")}
        onLoad={() => {
          const z = clampZoomFactor(props.state.zoom);
          if (z !== 1) {
            webRef?.injectJavaScript(
              `try { document.documentElement.style.zoom = ${JSON.stringify(String(z))}; } catch {}`,
            );
          }
        }}
      />
      )}
    </View>
  );
}
