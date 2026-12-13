import { signal, Text, View, WebView, type WebViewRef } from "nsh";
import { Button } from "nsh/base";
import { Window } from "nsh/desktop";
import { BrowserPanel, clampZoomFactor, originOf } from "./BrowserPanel";
import { Icon } from "./Icon";
import { t } from "./i18n";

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

export function BrowserMiniPlayer(props: {
  state: BrowserMiniPlayerState;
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
    </View>
  );
}
