import { effect, signal, Text, View } from "nsh";
import { Button, Terminal, type TerminalRef } from "nsh/base";
import { homedir } from "os";
import type { EnvironmentRecord } from "./persistence";
import { remotePathResolveSnippet } from "./workspace";
import { t } from "./i18n";
import { Icon } from "./Icon";
import { stripPromptEolMark } from "./terminalOutput";
import { environmentServer, environmentServerReady } from "./server";
import {
  createTerminalSession,
  killTerminal,
  openTerminalStream,
  resizeTerminal,
  sendTerminalInput,
  skipTerminalSnapshotContinuation,
  type TerminalOutput,
  type TerminalStreamHandle,
} from "./serverTerminal";

/**
 * Terminal pane: the environment server owns the PTY (source: the
 * server terminal Manager); sessions are keyed and persist server-side
 * across mounts, replaying scrollback on reattach.
 */

/** Session key for a drawer pane (stable across restarts). */
export function drawerTerminalSessionKey(threadId: string, paneId: string): string {
  return "drawer:" + threadId + ":" + paneId;
}

/** Session key for the right-panel terminal tab surface. */
export function panelTerminalSessionKey(cwd: string | undefined, envId: string | undefined): string {
  return "panel:" + (cwd ?? "") + "|" + (envId ?? "local");
}

/**
 * Ends a terminal session by key in the environment server
 * (fire-and-forget; used when a pane is closed without a live view).
 */
export async function killTerminalSession(key: string): Promise<void> {
  if (environmentServerReady()) void killTerminal(key);
}

/** Pure: ssh argv for a remote terminal (the server execs this instead
 * of a local shell; winsize ioctl on the local PTY slave drives ssh's
 * window-change forwarding to the remote PTY). */
export function buildSshTerminalArgv(env: EnvironmentRecord, cwd?: string): string[] {
  const opts = ["-tt", "-o", "StrictHostKeyChecking=no"];
  if (env.port) opts.push("-p", String(env.port));
  if (env.identityFile) opts.push("-i", env.identityFile);
  const remoteCmd =
    (cwd ? remotePathResolveSnippet(cwd) + "cd -- \"$p\" && " : "") +
    "exec \"${SHELL:-zsh}\" -i";
  return ["/usr/bin/ssh", ...opts, env.target, remoteCmd];
}

export function TerminalPane(props: {
  note: string;
  fontFamily?: string;
  fontSize?: number;
  cwd?: string;
  /** SSH environment: run the shell on that machine via ssh -tt. */
  env?: EnvironmentRecord;
  /** Show the restart/close toolbar (false inside multi-pane drawer). */
  toolbar?: boolean;
  /** Focus this pane when it becomes the active one. */
  active?: boolean;
  /** Typed into the shell as soon as it starts (e.g. a login command). */
  initialInput?: string;
  /** Stable terminal session identity; sessions persist across mounts. */
  sessionKey?: string;
  /** Screen-reader label for the terminal (original session label). */
  label?: string;
  /** Ask before the toolbar close button stops the shell (confirmTerminalClose). */
  confirmClose?: boolean;
  onCloseRequest?: (proceed: () => void) => void;
  /** Foreground process name reported by the terminal ("Terminal N" when idle). */
  onTitle?: (title: string) => void;
}) {
  let terminal: TerminalRef | null = null;
  let started = false;
  let lastSize: { cols: number; rows: number } | null = null;
  let bufferedInput: string[] = [];
  if (props.initialInput) bufferedInput.push(props.initialInput);
  const failed = signal(false);
  // The desktop path: the environment server owns the PTY (serverTerminal.ts).
  let sidecarKey: string | null = null;
  let sidecarSeq = 0;
  let sidecarStream: TerminalStreamHandle | null = null;
  let sidecarSeqState = 0;
  let sidecarExited = false;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const stopSidecarStream = () => {
    sidecarStream?.close();
    sidecarStream = null;
  };
  /** One RPC stream event from the server: snapshot history, output
   * deltas, and lifecycle (cleared/closed/exited). */
  const applySidecarOutput = (gen: number, out: TerminalOutput) => {
    if (gen !== generation) return;
    if (out.historySequenceState !== undefined) {
      sidecarSeqState = out.historySequenceState;
    }
    if (out.cleared) {
      const esc = String.fromCharCode(27);
      terminal?.write(esc + "[2J" + esc + "[H");
    }
    let data = out.data;
    if (!out.snapshot && sidecarSeqState !== 0 && data) {
      const skipped = skipTerminalSnapshotContinuation(sidecarSeqState, data);
      sidecarSeqState = skipped.state;
      data = skipped.data;
    }
    if (data) {
      terminal?.write(stripPromptEolMark(data));
    }
    if (out.snapshot || data) sidecarSeq = out.seq;
    if (out.closed) {
      sidecarExited = true;
      stopSidecarStream();
      return;
    }
    if (out.exited) {
      sidecarExited = true;
      stopSidecarStream();
      terminal?.write(
        "\r\n[shell exited" +
          (out.exitCode != null ? " code " + String(out.exitCode) : "") +
          "]\r\n",
      );
    }
  };
  /** Attaches to the session event stream; a dropped stream reattaches
   * with the same cursor + generation (the source resubscribes). */
  const startSidecarStream = (gen: number) => {
    stopSidecarStream();
    const key = sidecarKey;
    if (!key) return;
    const scheduleReattach = () => {
      setTimeout(() => {
        if (gen === generation && !sidecarExited) startSidecarStream(gen);
      }, 500);
    };
    const handle = openTerminalStream(
      key,
      sidecarSeq,
      (out) => applySidecarOutput(gen, out),
      () => {
        if (gen !== generation) return;
        sidecarStream = null;
        scheduleReattach();
      },
    );
    if (handle && gen === generation) {
      sidecarStream = handle;
      return;
    }
    handle?.close();
    if (gen === generation) scheduleReattach();
  };
  const sendInput = (data: string) => {
    if (sidecarKey) {
      void sendTerminalInput(sidecarKey, data);
      return;
    }
    bufferedInput.push(data);
  };
  /** The pty is resized once the pane has settled: transient sizes while a
   * split lays out (and sizes under two cells) garble the shell's redraw. */
  const queueResize = (cols: number, rows: number) => {
    lastSize = { cols, rows };
    if (cols < 2 || rows < 2) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (sidecarKey) {
        void resizeTerminal(sidecarKey, cols, rows);
        return;
      }
    }, 80);
  };
  let generation = 0;
  const sessionKeyNow = () =>
    props.sessionKey ?? "plain:" + (props.env?.id ?? "local") + ":" + (props.cwd ?? "");
  const expandedCwd = () => {
    const home = homedir();
    const cwd = props.cwd ?? null;
    if (!cwd || !home) return cwd;
    if (cwd === "~") return home;
    return cwd.startsWith("~/") ? home + "/" + cwd.slice(2) : cwd;
  };
  const launch = async () => {
    const gen = ++generation;
    // The environment server owns the PTY; without it the pane
    // reports unavailable instead of spawning a client-side shell.
    // A drawer opened during startup waits for it rather than splitting paths.
    if (!environmentServerReady() && environmentServer().phase === "starting") {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (environmentServer().phase !== "starting") break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (gen !== generation) return;
    }
    if (environmentServerReady()) {
      const key = sessionKeyNow();
      const created = await createTerminalSession({
        key,
        argv: props.env ? buildSshTerminalArgv(props.env, props.cwd) : [],
        cwd: props.env ? null : expandedCwd(),
        cols: lastSize?.cols ?? 80,
        rows: lastSize?.rows ?? 24,
      });
      if (gen !== generation) return;
      if (created) {
        sidecarKey = key;
        sidecarSeq = 0;
        sidecarSeqState = 0;
        sidecarExited = false;
        startSidecarStream(gen);
        const queued = bufferedInput;
        bufferedInput = [];
        for (const data of queued) void sendTerminalInput(key, data);
        return;
      }
    }
      // No server: the terminal is unavailable (source: terminals
      // live in the server process; there is no client-side shell).
      if (props.env) {
        // Never fall back to a local shell for a remote environment:
        // commands would silently run on the wrong machine.
        failed.set(true);
        terminal?.write(t("Remote shell unavailable on this target.") + "\r\n");
        return;
      }
      failed.set(true);
      terminal?.write(
        t("Shell unavailable on this target.") +
          "\r\n" +
          "environment server unavailable\r\n",
      );
  };
  let startFallback: ReturnType<typeof setTimeout> | null = null;
  const beginSession = () => {
    if (started || !terminal) return;
    started = true;
    if (startFallback) {
      clearTimeout(startFallback);
      startFallback = null;
    }
    void launch();
  };
  const startTerminal = (ref: TerminalRef) => {
    terminal = ref;
    if (started || !terminal) return;
    // Focus so the emulator draws its block cursor and keys go to
    // the shell (original focuses the terminal when the drawer opens).
    if (props.active !== false) {
      try {
        terminal.focus();
      } catch {}
    }
    // Wait for the pane's first size: a resize before the shell's first
    // prompt makes zsh print its EOL mark (a stray "%" line). The timeout
    // covers hosts that never report a layout.
    startFallback = setTimeout(beginSession, 300);
  };
  const terminateSession = () => {
    if (sidecarKey) {
      const key = sidecarKey;
      sidecarKey = null;
      stopSidecarStream();
      sidecarSeq = 0;
      sidecarSeqState = 0;
      sidecarExited = false;
      bufferedInput = [];
      void killTerminal(key);
      return;
    }
    bufferedInput = [];
  };
  const restartShell = () => {
    const gen = ++generation;
    terminateSession();
    try {
      terminal?.reset();
    } catch {}
    setTimeout(() => {
      if (gen === generation) void launch();
    }, 150);
  };
  effect(() => {
    if (props.active && terminal) {
      try {
        terminal.focus();
      } catch {}
    }
  });
  effect(() => {
    return () => {
      // The server keeps the session for a reattach; only the view leaves.
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = null;
      if (startFallback) clearTimeout(startFallback);
      startFallback = null;
      stopSidecarStream();
      sidecarKey = null;
    };
  });
  return (
    <View class="flex-1" style={{ position: "relative" }}>
      {props.toolbar !== false ? (
        <View
          style={{ position: "absolute", top: 8, right: 8, zIndex: 20 }}
          class="flex-row items-center rounded-md border border-border/80 bg-background shadow-xs overflow-hidden"
        >
          <Button
            class="size-7 items-center justify-center hover:bg-accent"
            accessibilityLabel={t("Restart terminal")}
            onPress={restartShell}
          >
            <Icon name="rotate-cw" size={14} />
          </Button>
          <View class="w-px h-4 bg-border/80" />
          <Button
            class="size-7 items-center justify-center hover:bg-accent"
            accessibilityLabel={t("Close terminal")}
            onPress={() => {
              if (props.confirmClose && props.onCloseRequest) {
                props.onCloseRequest(terminateSession);
              } else {
                terminateSession();
              }
            }}
          >
            <Icon name="x" size={14} />
          </Button>
        </View>
      ) : null}
      {failed() ? (
        <Text class="text-xs text-muted-foreground px-2 pt-1.5">
          {t(
            "Shell unavailable on this target — run the desktop app (nsh run) for a PTY terminal",
          )}
        </Text>
      ) : null}
      <Terminal
        accessibilityLabel={props.label ?? t("Terminal")}
        cursorClass="bg-foreground/60"
        ref={startTerminal}
        fontFamily={props.fontFamily}
        fontSize={props.fontSize}
        onData={(e) => sendInput(e.data)}
        onResize={(e) => {
          lastSize = { cols: e.cols, rows: e.rows };
          if (!started) {
            beginSession();
            return;
          }
          queueResize(e.cols, e.rows);
        }}
        class="flex-1 px-1.5"
      />
    </View>
  );
}
