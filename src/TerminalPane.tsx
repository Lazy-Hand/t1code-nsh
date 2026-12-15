import { effect, signal, Text, View } from "nsh";
import { spawn } from "process";
import { Button, Terminal, type TerminalRef } from "nsh/base";
import { homedir } from "os";
import type { EnvironmentRecord } from "./persistence";
import { remotePathResolveSnippet } from "./workspace";
import { t } from "./i18n";
import { Icon } from "./Icon";
import { mkdir, unlink, writeFile } from "fs/promises";
import { splitTerminalTitles } from "./terminalTitle";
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
 * PTY broker (python3 stdlib): a small daemon owns the shell on a
 * real pty slave (controlling tty, winsize set) and serves it over a
 * unix socket; each pane spawns an attach client relaying bytes, so
 * sessions survive pane unmounts and app restarts and replay their
 * buffered scrollback (512KB ring) on reattach. Resize and session
 * kill arrive as magic control lines (RS byte + RESIZE:/KILL)
 * intercepted by the daemon. NSH cannot allocate a pty itself and
 * its Rust modules do not load on the macOS dev host, so the broker
 * runs as a python3 child. Falls back to a plain pipe shell (with
 * manual echo), then to demo lines.
 */
const PTY_BROKER = `
import os, pty, select, sys, fcntl, termios, struct, signal, json, socket, subprocess, time
NL = bytes([10])
MAGIC_R = bytes([30]) + b"RESIZE:"
MAGIC_K = bytes([30]) + b"KILL"
MAGIC_E = bytes([30]) + b"EXIT:"
MAGIC_T = bytes([30]) + b"TITLE:"
BUFFER_MAX = 512 * 1024
def set_winsize(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
def shell_argv(argv_json):
    if argv_json:
        try:
            a = json.loads(argv_json)
            if isinstance(a, list) and a:
                return [str(x) for x in a]
        except Exception:
            pass
    shell = os.environ.get("SHELL", "/bin/zsh")
    return [shell, "-i"]
def fork_shell(argv, cols="80", rows="24"):
    master, slave = pty.openpty()
    try:
        set_winsize(master, int(cols or "80"), int(rows or "24"))
    except Exception:
        pass
    pid = os.fork()
    if pid == 0:
        try:
            os.close(master)
            os.setsid()
            fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
            os.dup2(slave, 0)
            os.dup2(slave, 1)
            os.dup2(slave, 2)
            if slave > 2:
                os.close(slave)
            env = dict(os.environ)
            if not env.get("TERM"):
                env["TERM"] = "xterm-256color"
            try:
                os.execvpe(argv[0], argv, env)
            except Exception:
                os._exit(127)
        except Exception:
            os._exit(127)
    os.close(slave)
    os.set_blocking(master, False)
    return pid, master
def reap(pid):
    try:
        wpid, st = os.waitpid(pid, os.WNOHANG)
    except ChildProcessError:
        return 1
    except Exception:
        return None
    if wpid != pid:
        return None
    try:
        code = os.waitstatus_to_exitcode(st)
    except Exception:
        return 1
    return code if isinstance(code, int) and code >= 0 else 1
def process_name(pid):
    try:
        with open("/proc/" + str(pid) + "/comm") as f:
            name = f.read().strip()
        if name:
            return name
    except OSError:
        pass
    try:
        out = subprocess.check_output(
            ["ps", "-o", "comm=", "-p", str(pid)], stderr=subprocess.DEVNULL, timeout=1
        )
        first = out.decode("utf-8", "ignore").strip().splitlines()[0].strip()
        return os.path.basename(first)
    except Exception:
        return ""
def foreground_title(master, shell_pid):
    fg = 0
    try:
        fg = os.tcgetpgrp(master)
    except OSError:
        fg = 0
    if not fg or fg <= 0:
        try:
            out = subprocess.check_output(
                ["ps", "-o", "tpgid=", "-p", str(shell_pid)], stderr=subprocess.DEVNULL, timeout=1
            )
            fg = int(out.decode("ascii", "ignore").strip() or "0")
        except Exception:
            fg = 0
    if not fg or fg <= 0 or fg == shell_pid:
        return ""
    return process_name(fg)[:60]
def serve(sock_path, argv_json, cols="80", rows="24"):
    try:
        os.unlink(sock_path)
    except OSError:
        pass
    pid, master = fork_shell(shell_argv(argv_json), cols, rows)
    lsock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        lsock.bind(sock_path)
    except OSError:
        try:
            os.kill(pid, signal.SIGHUP)
        except OSError:
            pass
        return
    lsock.listen(1)
    lsock.setblocking(False)
    client = None
    buf = bytearray()
    pending = b""
    exit_code = None
    last_title = None
    last_title_at = 0.0
    sweep_path = os.path.join(os.path.dirname(sock_path), ".terminals-sweep")
    def send_exit():
        if client is not None and exit_code is not None:
            try:
                client.sendall(MAGIC_E + str(exit_code).encode() + NL)
            except OSError:
                pass
    def cleanup():
        try:
            os.unlink(sock_path)
        except OSError:
            pass
    while True:
        fds = [lsock, master] + ([client] if client is not None else [])
        try:
            ready, _, _ = select.select(fds, [], [], 0.2)
        except (OSError, ValueError):
            break
        if exit_code is None:
            c = reap(pid)
            if c is not None:
                exit_code = c
        if client is not None and exit_code is None:
            title_at = time.time()
            if last_title is None or title_at - last_title_at >= 1.0:
                title = foreground_title(master, pid)
                if title != last_title:
                    try:
                        client.sendall(MAGIC_T + title.encode("utf-8", "ignore") + NL)
                        last_title = title
                    except OSError:
                        pass
                last_title_at = title_at
        # App quit sweep: the app writes a marker beside the sockets and every
        # daemon ends its shell (and the foreground job) soon after.
        try:
            sweeping = os.path.exists(sweep_path)
        except OSError:
            sweeping = False
        if sweeping:
            for target in (pid,):
                try:
                    groups = set()
                    try:
                        groups.add(os.getpgid(target))
                    except OSError:
                        pass
                    try:
                        fg = os.tcgetpgrp(master)
                        if fg and fg > 0:
                            groups.add(fg)
                    except OSError:
                        pass
                    for group in groups:
                        try:
                            os.killpg(group, signal.SIGKILL)
                        except OSError:
                            pass
                    os.kill(target, signal.SIGKILL)
                except OSError:
                    pass
            cleanup()
            return
        if lsock in ready:
            try:
                conn, _ = lsock.accept()
                conn.setblocking(False)
                if client is not None:
                    try:
                        client.close()
                    except OSError:
                        pass
                client = conn
                if buf:
                    try:
                        client.sendall(bytes(buf))
                    except OSError:
                        pass
                if exit_code is not None:
                    send_exit()
                last_title = None
            except OSError:
                pass
        if client is not None and client in ready:
            try:
                data = client.recv(65536)
            except OSError:
                data = b""
            if not data:
                try:
                    client.close()
                except OSError:
                    pass
                client = None
            else:
                pending += data
                killed = False
                while NL in pending:
                    line, pending = pending.split(NL, 1)
                    if line.startswith(MAGIC_R):
                        try:
                            txt = line[len(MAGIC_R):].decode("ascii", "ignore").strip()
                            c_part, r_part = txt.split("x")
                            set_winsize(master, int(c_part), int(r_part))
                        except Exception:
                            pass
                        continue
                    if line.startswith(MAGIC_K):
                        killed = True
                        break
                    try:
                        os.write(master, line + NL)
                    except OSError:
                        pass
                if killed:
                    try:
                        os.kill(pid, signal.SIGHUP)
                    except OSError:
                        pass
                    code = None
                    for _ in range(50):
                        code = reap(pid)
                        if code is not None:
                            break
                        time.sleep(0.02)
                    if code is None:
                        try:
                            os.kill(pid, signal.SIGKILL)
                        except OSError:
                            pass
                        try:
                            os.waitpid(pid, 0)
                        except Exception:
                            pass
                        code = 137
                    exit_code = code
                    send_exit()
                    cleanup()
                    return
                if pending and not MAGIC_R.startswith(pending) and not MAGIC_K.startswith(pending):
                    try:
                        os.write(master, pending)
                    except OSError:
                        pass
                    pending = b""
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                data = b""
            if data:
                buf += data
                if len(buf) > BUFFER_MAX:
                    del buf[:len(buf) - BUFFER_MAX]
                if client is not None:
                    try:
                        client.sendall(data)
                    except OSError:
                        pass
        if exit_code is not None and client is None:
            # A short-lived command may exit before the first client
            # attaches; keep the buffer + exit state until one does.
            continue
        if exit_code is not None:
            # Drain any remaining output, then finish.
            for _ in range(10):
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                buf += data
                if client is not None:
                    try:
                        client.sendall(data)
                    except OSError:
                        pass
            send_exit()
            cleanup()
            return
    if exit_code is None:
        try:
            os.kill(pid, signal.SIGHUP)
        except OSError:
            pass
    cleanup()
def attach(sock_path, argv_json, cols="80", rows="24"):
    sock = None
    for attempt in range(60):
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.connect(sock_path)
            sock = s
            break
        except OSError:
            if attempt == 0:
                try:
                    subprocess.Popen(
                        [sys.executable, os.path.abspath(__file__), "serve", sock_path, argv_json or "", str(cols), str(rows)],
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        start_new_session=True,
                    )
                except Exception:
                    pass
            time.sleep(0.05)
    if sock is None:
        return 1
    os.set_blocking(0, False)
    sock.setblocking(False)
    tail = b""
    code = 0
    while True:
        try:
            ready, _, _ = select.select([0, sock], [], [], 0.2)
        except (OSError, ValueError):
            break
        if 0 in ready:
            try:
                data = os.read(0, 65536)
            except OSError:
                data = b""
            if not data:
                break
            try:
                sock.sendall(data)
            except OSError:
                break
        if sock in ready:
            try:
                data = sock.recv(65536)
            except OSError:
                data = b""
            if not data:
                break
            buf = tail + data
            idx = buf.find(MAGIC_E)
            if idx >= 0:
                if idx > 0:
                    try:
                        os.write(1, buf[:idx])
                    except OSError:
                        pass
                rest = buf[idx + len(MAGIC_E):]
                nl = rest.find(NL)
                code_txt = rest[:nl] if nl >= 0 else rest
                try:
                    code = int(code_txt.decode("ascii", "ignore").strip() or "1")
                except Exception:
                    code = 1
                break
            hold = 0
            for k in range(1, len(MAGIC_E)):
                if buf.endswith(MAGIC_E[:k]):
                    hold = k
                    break
            if hold:
                try:
                    os.write(1, buf[:-hold])
                except OSError:
                    pass
                tail = buf[-hold:]
            else:
                try:
                    os.write(1, buf)
                except OSError:
                    pass
                tail = b""
    try:
        sock.close()
    except OSError:
        pass
    return code
def kill(sock_path):
    for attempt in range(20):
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.connect(sock_path)
            s.sendall(MAGIC_K + NL)
            s.close()
            return 0
        except OSError:
            time.sleep(0.05)
    return 0
def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "serve":
        serve(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "", sys.argv[4] if len(sys.argv) > 4 else "80", sys.argv[5] if len(sys.argv) > 5 else "24")
        return
    if mode == "attach":
        sys.exit(attach(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "", sys.argv[4] if len(sys.argv) > 4 else "80", sys.argv[5] if len(sys.argv) > 5 else "24"))
    if mode == "kill":
        sys.exit(kill(sys.argv[2]))
    sys.exit(2)
main()
`;

function brokerPath(): Promise<string> {
  const proc = (globalThis as { process?: { dataDir?: string } }).process;
  const home = homedir();
  const base =
    proc?.dataDir ||
    (home ? `${home}/Library/Application Support/com.example.t1codensh` : ".");
  const dir = `${base}/pty`;
  return mkdir(dir, { recursive: true }).then(async () => {
    const path = `${dir}/pty-broker.py`;
    await writeFile(path, PTY_BROKER);
    return path;
  });
}

function brokerSocketPath(brokerFile: string, key: string): string {
  const dir = brokerFile.slice(0, brokerFile.lastIndexOf("/"));
  return dir + "/" + terminalSocketName(key) + ".sock";
}

/** Pure: the marker every broker daemon watches for an app quit sweep. */
export function terminalSweepMarkerPath(dir: string): string {
  return dir + "/.terminals-sweep";
}

/** Quit sweep: broker daemons end their shells within a second of the marker
 * appearing (original: the server's terminals die with the app). */
export async function sweepTerminalSessions(): Promise<void> {
  try {
    const broker = await brokerPath();
    const dir = broker.slice(0, broker.lastIndexOf("/"));
    await writeFile(terminalSweepMarkerPath(dir), String(Date.now()));
  } catch {}
}

/** Startup: drop a stale marker so restored sessions keep running. */
export async function clearTerminalSweepMarker(): Promise<void> {
  try {
    const broker = await brokerPath();
    const dir = broker.slice(0, broker.lastIndexOf("/"));
    await unlink(terminalSweepMarkerPath(dir)).catch(() => {});
  } catch {}
}

/** Pure: stable short socket name for a session key (sun_path limits). */
export function terminalSocketName(key: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 33) ^ c) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Session key for a drawer pane (stable across restarts). */
export function drawerTerminalSessionKey(threadId: string, paneId: string): string {
  return "drawer:" + threadId + ":" + paneId;
}

/** Session key for the right-panel terminal tab surface. */
export function panelTerminalSessionKey(cwd: string | undefined, envId: string | undefined): string {
  return "panel:" + (cwd ?? "") + "|" + (envId ?? "local");
}

/** End a broker session by key (fire-and-forget; used when a pane is
 * closed without a live attach client). */
export async function killTerminalSession(key: string): Promise<void> {
  if (environmentServerReady()) void killTerminal(key);
  try {
    const broker = await brokerPath();
    spawn("/usr/bin/python3", [broker, "kill", brokerSocketPath(broker, key)], {
      stdin: "pipe",
    });
  } catch {}
}

/** Pure: broker argv for an SSH terminal (the broker execs this instead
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
  /** Stable broker session identity; sessions persist across mounts. */
  sessionKey?: string;
  /** Screen-reader label for the terminal (original session label). */
  label?: string;
  /** Ask before the toolbar close button stops the shell (confirmTerminalClose). */
  confirmClose?: boolean;
  onCloseRequest?: (proceed: () => void) => void;
  /** Foreground process name reported by the broker ("Terminal N" when idle). */
  onTitle?: (title: string) => void;
}) {
  let terminal: TerminalRef | null = null;
  let started = false;
  let shell: ReturnType<typeof spawn> | null = null;
  let ptyMode = false;
  let lastSize: { cols: number; rows: number } | null = null;
  let bufferedInput: string[] = [];
  if (props.initialInput) bufferedInput.push(props.initialInput);
  const failed = signal(false);
  let titleCarry = "";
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
    if (!ptyMode) terminal?.write(data);
    if (shell) {
      try {
        shell.write(data);
      } catch {
        // shell gone: echo above is all we can do (pipe mode)
      }
    } else {
      bufferedInput.push(data);
    }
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
      if (ptyMode) {
        try {
          shell?.write("\u001eRESIZE:" + String(cols) + "x" + String(rows) + "\n");
        } catch {}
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
    // The environment server owns the PTY when it is running (desktop);
    // headless and server-less runs fall back to the python broker below.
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
        ptyMode = true;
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
      try {
        const broker = await brokerPath();
        if (gen !== generation) return;
        const sock = brokerSocketPath(broker, sessionKeyNow());
        const argvJson = props.env
          ? JSON.stringify(buildSshTerminalArgv(props.env, props.cwd))
          : "";
        shell = spawn(
          "/usr/bin/python3",
          [
            broker,
            "attach",
            sock,
            argvJson,
            String(lastSize?.cols ?? 80),
            String(lastSize?.rows ?? 24),
          ],
          {
          stdin: "pipe",
          // Project paths are stored display-style ("~/..."); spawn
          // needs a real directory or it fails with ENOENT. The broker
          // daemon inherits this cwd for its shell.
          cwd: props.env ? undefined : expandedCwd(),
        });
        ptyMode = true;
        shell.on("stdout", (chunk) => {
          const split = splitTerminalTitles(chunk, titleCarry);
          titleCarry = split.carry;
          if (split.data) terminal?.write(stripPromptEolMark(split.data));
          for (const title of split.titles) {
            try {
              props.onTitle?.(title);
            } catch {}
          }
        });
        shell.on("stderr", (chunk) => terminal?.write(stripPromptEolMark(String(chunk))));
        shell.on("exit", (r) => {
          if (gen !== generation) return;
          terminal?.write(
            `\r\n[shell exited${r.code != null ? ` code ${r.code}` : ""}]\r\n`,
          );
        });
        if (lastSize) {
          try {
            shell.write(`\u001eRESIZE:${lastSize.cols}x${lastSize.rows}\n`);
          } catch {}
        }
        const queued = bufferedInput;
        bufferedInput = [];
        for (const data of queued) {
          try {
            shell.write(data);
          } catch {}
        }
      } catch {
        if (props.env) {
          // Never fall back to a local shell for a remote environment:
          // commands would silently run on the wrong machine.
          failed.set(true);
          terminal?.write(t("Remote shell unavailable on this target.") + "\r\n");
          return;
        }
        try {
          shell = spawn("/bin/zsh", [], { stdin: "pipe", lines: true });
          ptyMode = false;
          shell.on("stdout", (line) => terminal?.write(`${line}\r\n`));
          shell.on("stderr", (line) => terminal?.write(`${line}\r\n`));
          shell.on("exit", (r) => {
          if (gen !== generation) return;
            terminal?.write(
              `\r\n[shell exited${r.code != null ? ` code ${r.code}` : ""}]\r\n`,
            );
          });
          const queued = bufferedInput;
          bufferedInput = [];
          for (const data of queued) sendInput(data);
        } catch (e) {
          failed.set(true);
          terminal?.write(
            t("Shell unavailable on this target.") +
              "\r\n" +
              t("Desktop hosts only: the web target") +
              "\r\n" +
              t("cannot spawn processes, so no PTY here.") +
              "\r\n",
          );
        }
      }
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
      void killTerminal(key);
      killShell();
      return;
    }
    try {
      shell?.write("\u001eKILL\n");
    } catch {}
    killShell();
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
  const killShell = () => {
    try {
      shell?.kill();
    } catch {}
    shell = null;
    ptyMode = false;
    bufferedInput = [];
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
      try {
        shell?.kill();
      } catch {}
      shell = null;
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
