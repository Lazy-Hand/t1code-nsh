import { effect, signal, Text, View } from "nsh";
import { spawn } from "process";
import { Button, Terminal, type TerminalRef } from "nsh/base";
import { homedir } from "os";
import type { EnvironmentRecord } from "./persistence";
import { remotePathResolveSnippet } from "./workspace";
import { t } from "./i18n";
import { Icon } from "./Icon";
import { mkdir, writeFile } from "fs/promises";

/**
 * PTY broker (python3 stdlib): forks the shell onto a real pty slave
 * (controlling tty, winsize set), relays stdin/stdout bytes between
 * the app pipe and the pty master. Resize arrives as a magic control
 * line on stdin (RS byte + "RESIZE:COLSxROWS") intercepted here
 * instead of reaching the program. NSH cannot allocate a pty itself
 * and its Rust modules do not load on the macOS dev host, so the
 * broker runs as a child process. Falls back to a plain pipe shell
 * (with manual echo), then to demo lines.
 */
const PTY_BROKER = `
import os, pty, select, sys, fcntl, termios, struct, signal, json
NL = bytes([10])
MAGIC = bytes([30]) + b"RESIZE:"
def set_winsize(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
def main():
    cols = int(os.environ.get("PTY_COLS", "80"))
    rows = int(os.environ.get("PTY_ROWS", "24"))
    master, slave = pty.openpty()
    set_winsize(master, cols, rows)
    pid = os.fork()
    if pid == 0:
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
        argv = None
        if len(sys.argv) > 1:
            try: argv = json.loads(sys.argv[1])
            except Exception: argv = None
        try:
            if argv:
                os.execvpe(argv[0], argv, env)
            else:
                shell = env.get("SHELL", "/bin/zsh")
                os.execvpe(shell, [shell, "-i"], env)
        except Exception:
            os._exit(127)
    os.close(slave)
    os.set_blocking(master, False)
    os.set_blocking(0, False)
    pending = b""
    status = 1
    while True:
        try:
            ready, _, _ = select.select([0, master], [], [], 0.2)
        except (OSError, ValueError):
            break
        if 0 in ready:
            try:
                data = os.read(0, 65536)
            except OSError:
                data = b""
            if not data:
                break
            pending += data
            while NL in pending:
                line, pending = pending.split(NL, 1)
                if line.startswith(MAGIC):
                    try:
                        txt = line[len(MAGIC):].decode("ascii", "ignore").strip()
                        c_part, r_part = txt.split("x")
                        set_winsize(master, int(c_part), int(r_part))
                    except Exception:
                        pass
                    continue
                os.write(master, line + NL)
            if pending and not MAGIC.startswith(pending):
                os.write(master, pending)
                pending = b""
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                break
            if not data:
                break
            try:
                os.write(1, data)
            except OSError:
                break
    try:
        os.kill(pid, signal.SIGHUP)
    except OSError:
        pass
    try:
        _, st = os.waitpid(pid, 0)
        code = os.waitstatus_to_exitcode(st)
        status = code if isinstance(code, int) and code >= 0 else 1
    except Exception:
        pass
    sys.exit(status)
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
  /** Ask before the toolbar close button stops the shell (confirmTerminalClose). */
  confirmClose?: boolean;
  onCloseRequest?: (proceed: () => void) => void;
}) {
  let terminal: TerminalRef | null = null;
  let started = false;
  let shell: ReturnType<typeof spawn> | null = null;
  let ptyMode = false;
  let lastSize: { cols: number; rows: number } | null = null;
  let bufferedInput: string[] = [];
  if (props.initialInput) bufferedInput.push(props.initialInput);
  const failed = signal(false);
  const sendInput = (data: string) => {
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
  let generation = 0;
  const launch = async () => {
    const gen = ++generation;
      try {
        const broker = await brokerPath();
        if (gen !== generation) return;
        shell = props.env
          ? spawn(
              "/usr/bin/python3",
              [broker, JSON.stringify(buildSshTerminalArgv(props.env, props.cwd))],
              { stdin: "pipe" },
            )
          : spawn("/usr/bin/python3", [broker], {
              stdin: "pipe",
              // Project paths are stored display-style ("~/..."); spawn
              // needs a real directory or it fails with ENOENT.
              cwd: (() => {
                const home = homedir();
                const cwd = props.cwd ?? null;
                if (!cwd || !home) return cwd;
                if (cwd === "~") return home;
                return cwd.startsWith("~/") ? `${home}/${cwd.slice(2)}` : cwd;
              })(),
            });
        ptyMode = true;
        shell.on("stdout", (chunk) => terminal?.write(chunk));
        shell.on("stderr", (chunk) => terminal?.write(chunk));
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
  const startTerminal = (ref: TerminalRef) => {
    terminal = ref;
    if (started || !terminal) return;
    started = true;
    // Focus so the emulator draws its block cursor and keys go to
    // the shell (original focuses the terminal when the drawer opens).
    if (props.active !== false) {
      try {
        terminal.focus();
      } catch {}
    }
    void launch();
  };
  const restartShell = () => {
    generation++;
    try {
      shell?.kill();
    } catch {}
    shell = null;
    ptyMode = false;
    bufferedInput = [];
    try {
      terminal?.reset();
    } catch {}
    void launch();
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
                props.onCloseRequest(killShell);
              } else {
                killShell();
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
        accessibilityLabel={t("Terminal")}
        cursorClass="bg-foreground/60"
        ref={startTerminal}
        fontFamily={props.fontFamily}
        fontSize={props.fontSize}
        onData={(e) => sendInput(e.data)}
        onResize={(e) => {
          lastSize = { cols: e.cols, rows: e.rows };
          if (ptyMode) {
            try {
              shell?.write(`\u001eRESIZE:${e.cols}x${e.rows}\n`);
            } catch {}
          }
        }}
        class="flex-1 px-1.5"
      />
    </View>
  );
}
