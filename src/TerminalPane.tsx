import { Text, View } from "nsh";
import { spawn } from "process";
import { Terminal, type TerminalRef } from "nsh/base";
import { demoTerminalLines } from "./data";

/**
 * A terminal over a spawned shell through pipes (not a PTY): typed input is
 * echoed here because a piped shell does not echo it, and full-screen
 * programs will look wrong. Spawn failure falls back to demo lines.
 */
export function TerminalPane(props: { note: string; fontFamily?: string; fontSize?: number }) {
  let terminal: TerminalRef | null = null;
  let started = false;
  let shell: ReturnType<typeof spawn> | null = null;
  const startTerminal = (ref: TerminalRef) => {
    terminal = ref;
    if (started || !terminal) return;
    started = true;
    try {
      shell = spawn("/bin/zsh", [], { stdin: "pipe", lines: true });
      shell.on("stdout", (line) => terminal?.write(`${line}\n`));
      shell.on("stderr", (line) => terminal?.write(`${line}\n`));
      shell.on("exit", (r) => {
        terminal?.write(
          `\n[shell exited${r.code != null ? ` code ${r.code}` : ""}]\n`,
        );
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      terminal.write(
        `shell spawn unavailable (${message}); demo terminal:\n${demoTerminalLines}`,
      );
    }
  };
  return (
    <View class="flex-1 gap-2">
      <Text class="text-xs text-muted-foreground">{props.note}</Text>
      <Terminal
        ref={startTerminal}
        fontFamily={props.fontFamily}
        fontSize={props.fontSize}
        onData={(e) => {
          terminal?.write(e.data);
          try {
            shell?.write(e.data);
          } catch {
            // shell gone: echo above is all we can do
          }
        }}
        class="flex-1 border border-border"
      />
    </View>
  );
}