import { List, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type { Project, Thread } from "./data";
import { Icon } from "./Icon";
import { ModelPicker } from "./ModelPicker";
import { TerminalPane } from "./TerminalPane";
import type { ModelSelection, PermissionMode } from "./agent";
import { diffStats } from "./workspace";
import type { EffortDisplay } from "./theme";

function IconButton(props: {
  icon: string;
  label: string;
  color?: string;
  onPress?: () => void;
}) {
  return (
    <Button
      class="size-8 items-center justify-center rounded-md hover:bg-accent"
      accessibilityLabel={props.label}
      onPress={props.onPress}
    >
      <Icon name={props.icon} size={16} color={props.color} />
    </Button>
  );
}

function ChangedFilesCard(props: {
  changed: NonNullable<Thread["changedFiles"]>;
  onOpenDiff: () => void;
}) {
  return (
    <View class="w-full border border-border bg-card rounded-xl px-4 py-3 gap-2">
      <View class="flex-row items-center gap-2">
        <Text class="text-sm font-medium text-foreground">
          {props.changed.count} changed files
        </Text>
        <Text class="text-xs font-medium" style={{ color: "#16a34a" }}>
          +{props.changed.additions}
        </Text>
        <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
          -{props.changed.deletions}
        </Text>
        <View class="flex-1" />
        <Button
          class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
          accessibilityLabel="Open diff"
          onPress={props.onOpenDiff}
        >
          <Icon name="file-diff" size={14} />
          <Text class="text-xs text-foreground">Open diff</Text>
        </Button>
      </View>
      <View class="flex-row items-center gap-1.5">
        <Icon name="chevron-right" size={14} />
        <Icon name="folder" size={14} />
        <Text class="flex-1 text-sm text-foreground">{props.changed.dir}</Text>
        <Text class="text-xs" style={{ color: "#16a34a" }}>
          +{props.changed.additions}
        </Text>
        <Text class="text-xs" style={{ color: "#dc2626" }}>
          -{props.changed.deletions}
        </Text>
      </View>
    </View>
  );
}

export function ThreadView(props: {
  thread: Thread;
  project: Project;
  onSend: (text: string) => void;
  onToggleDetails: () => void;
  onToggleRightPanel: () => void;
  onOpenDiff: () => void;
  chatMaxWidth?: number;
  effortDisplay: EffortDisplay;
  renderMath: boolean;
  composerContext: boolean;
  diffText: string;
  promptFontFamily: string;
  promptFontSize: number;
  codeFontFamily: string;
  codeFontSize: number;
  wordWrap: boolean;
  terminalFontFamily: string;
  terminalFontSize: number;
  onApprovalReply: (
    messageId: string,
    decision: "once" | "session" | "reject",
  ) => void;
  modelLabel: string;
  modelSelection: ModelSelection | null;
  favorites: string[];
  permissionMode: PermissionMode;
  onSelectModel: (sel: ModelSelection) => void;
  onToggleFavorite: (key: string) => void;
  onPermissionMode: (mode: PermissionMode) => void;
}) {
  const draft = signal("");
  const terminalOpen = signal(false);
  const pickerOpen = signal(false);
  const send = () => {
    const text = draft().trim();
    if (!text) return;
    draft.set("");
    props.onSend(text);
  };
  const hasDraft = draft().trim().length > 0;
  // NOTE: no consts derived from props here. NSH components run once;
  // read props.* directly at each JSX use site so updates follow along.
  return (
    <View class="flex-1 bg-background">
      <View class="h-[52px] flex-row items-center gap-2 px-3">
        <View
          class="size-4 items-center justify-center rounded-[4px] shrink-0"
          style={{ backgroundColor: props.project.badgeColor }}
        >
          <Text class="text-[9px] font-bold text-white">
            {props.project.initials}
          </Text>
        </View>
        <Text class="text-sm text-muted-foreground">{props.project.name}</Text>
        <Text class="text-sm text-muted-foreground">/</Text>
        <Text class="flex-1 text-sm font-medium text-foreground">
          {props.thread.title}
        </Text>
        <IconButton icon="play" label="Run commands" />
        <IconButton
          icon="square-menu"
          label="Toggle thread details"
          onPress={props.onToggleDetails}
        />
        <IconButton
          icon="panel-bottom"
          label="Toggle terminal drawer"
          onPress={() => terminalOpen.set(!terminalOpen())}
        />
        <IconButton
          icon="panel-right"
          label="Toggle right panel"
          onPress={props.onToggleRightPanel}
        />
      </View>
      <List
        class="flex-1 w-full self-center"
        style={{ maxWidth: props.chatMaxWidth }}
        contentClass="px-6 py-6 gap-5"
        each={props.thread.messages}
        keyExtractor={(item) => item.id}
        footer={
          props.thread.messages.some((x) => x.role === "assistant") && props.thread.changedFiles ? (
            <View class="px-6 pb-6" style={{ alignSelf: "stretch" }}>
              <ChangedFilesCard
                changed={props.thread.changedFiles}
                onOpenDiff={props.onOpenDiff}
              />
            </View>
          ) : undefined
        }
      >
        {(item, index) => (
          // Read item()/index() at every use site: the row function runs
          // once per recycled cell, and the accessors change on reuse.
          <View class="gap-2">
            {item().role === "approval" ? (
              <View class="border border-border bg-card rounded-xl px-4 py-3 gap-2 max-w-[480px]">
                <Text class="text-[11px] font-semibold text-muted-foreground">
                  APPROVAL NEEDED
                </Text>
                <Text class="text-sm font-semibold text-foreground">
                  {item().permissionType}
                </Text>
                <Text class="text-sm font-mono text-foreground">
                  {(item().patterns ?? []).join("\n")}
                </Text>
                {item().approvalState === "once" ||
                item().approvalState === "session" ||
                item().approvalState === "reject" ||
                item().approvalState === "expired" ? (
                  <View class="flex-row items-center gap-1.5 pt-1">
                    <Icon
                      name={item().approvalState === "reject" || item().approvalState === "expired" ? "x" : "circle-check"}
                      size={14}
                      color={item().approvalState === "reject" ? "#dc2626" : item().approvalState === "expired" ? "#8e8e93" : "#16a34a"}
                    />
                    <Text class="text-sm text-muted-foreground">
                      {item().approvalState === "expired"
                        ? "Expired"
                        : item().approvalState === "reject"
                          ? "Declined"
                        : item().approvalState === "session"
                          ? "Allowed for session"
                          : "Allowed once"}
                    </Text>
                  </View>
                ) : (
                  <View class="gap-1.5 pt-1">
                    <Button
                      class="w-full h-9 items-center justify-center rounded-lg bg-primary"
                      accessibilityLabel="Allow once"
                      onPress={() => props.onApprovalReply(item().id, "once")}
                    >
                      <Text class="text-sm font-medium text-primary-foreground">Allow once</Text>
                    </Button>
                    <Button
                      class="w-full h-8 items-center justify-center rounded-lg hover:bg-accent"
                      accessibilityLabel="Allow session"
                      onPress={() => props.onApprovalReply(item().id, "session")}
                    >
                      <Text class="text-sm text-muted-foreground">Allow session</Text>
                    </Button>
                    <Button
                      class="w-full h-9 items-center justify-center rounded-lg bg-destructive/10"
                      accessibilityLabel="Decline"
                      onPress={() => props.onApprovalReply(item().id, "reject")}
                    >
                      <Text class="text-sm font-medium text-destructive">Decline</Text>
                    </Button>
                  </View>
                )}
              </View>
            ) : item().role === "user" ? (
              <View class="self-end max-w-[85%] bg-accent rounded-2xl px-4 py-3">
                <Text class="text-[15px] leading-6 text-foreground">
                  {item().text}
                </Text>
              </View>
            ) : item().role === "tool" ? (
              <View class="gap-1">
                <View class="flex-row items-center gap-1.5">
                  <Icon name="wrench" size={13} />
                  <Text class="text-xs text-muted-foreground">
                    {item().label ?? "Tool call"}
                  </Text>
                  <Icon name="chevron-right" size={12} />
                </View>
                <Text class="text-sm text-muted-foreground">{item().text}</Text>
              </View>
            ) : (
              <View class="gap-2">
                {item().role === "assistant" &&
                index() ===
                  props.thread.messages.findIndex(
                    (x) => x.role === "assistant",
                  ) &&
                props.thread.activityLabel ? (
                  <View class="flex-row items-center gap-1">
                    <Text class="text-sm text-muted-foreground">
                      {props.thread.activityLabel}
                    </Text>
                    <Icon name="chevron-right" size={14} />
                  </View>
                ) : null}
                <TextView
                  markdown={item().text}
                  selectable
                  options={{ math: props.renderMath }}
                  styles={{
                    code: {
                      fontFamily: props.codeFontFamily,
                      fontSize: props.codeFontSize,
                    },
                    codeBlockCode: {
                      fontFamily: props.codeFontFamily,
                      fontSize: props.codeFontSize,
                    },
                  }}
                />
                {item().time ? (
                  <View class="flex-row items-center gap-1 pt-1">
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel="Copy message"
                    >
                      <Icon name="copy" size={14} />
                    </Button>
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel="Fork thread"
                    >
                      <Icon name="git-fork" size={14} />
                    </Button>
                    <Button
                      class="size-7 items-center justify-center rounded-md hover:bg-accent"
                      accessibilityLabel="Undo"
                    >
                      <Icon name="undo-2" size={14} />
                    </Button>
                    <Text class="text-xs text-muted-foreground pl-1">
                      {item().time}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>
        )}
      </List>
      {terminalOpen() ? (
        <View class="h-[240px] border-t border-border px-6 pt-2 pb-2">
          <View class="w-full max-w-[736px] self-center flex-1">
            <TerminalPane
              note="Shell over pipes (not a PTY) — full-screen programs may look wrong"
              fontFamily={props.terminalFontFamily}
              fontSize={props.terminalFontSize}
            />
          </View>
        </View>
      ) : null}
      <View class="px-6 pb-5 pt-2">
        <View
          class="w-full self-center gap-2"
          style={{ maxWidth: props.chatMaxWidth, position: "relative" }}
        >
          {pickerOpen() ? (
            <View
              style={{
                position: "absolute",
                right: 0,
                bottom: "100%",
                marginBottom: 8,
                zIndex: 30,
              }}
            >
              <ModelPicker
                selected={props.modelSelection}
                favorites={props.favorites}
                permissionMode={props.permissionMode}
                onSelect={(sel) => props.onSelectModel(sel)}
                onToggleFavorite={(key) => props.onToggleFavorite(key)}
                onPermissionMode={(mode) => props.onPermissionMode(mode)}
                onClose={() => pickerOpen.set(false)}
              />
            </View>
          ) : null}
          <View class="border border-border bg-card rounded-[20px] shadow-sm px-3.5 pt-2.5 pb-1.5 gap-1">
            <Input
              value={draft()}
              onChange={(e) => draft.set(e.value)}
              onSubmit={send}
              submitBehavior="submit"
              multiline
              placeholder="Ask anything. @ files, $ skills, / commands"
              class="text-[15px] min-h-7"
              style={{
                fontFamily: props.promptFontFamily,
                fontSize: props.promptFontSize,
              }}
            />
            <View class="flex-row items-center h-8">
              <IconButton icon="paperclip" label="Attach file" />
              <View class="flex-1" />
              <View class="flex-row items-center gap-1 px-1">
                <Button
                  class="flex-row items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-accent"
                  accessibilityLabel="Model picker"
                  onPress={() => pickerOpen.set(!pickerOpen())}
                >
                  <Icon name="asterisk" size={16} color="#c2410c" />
                  <Text class="text-sm text-foreground">{props.modelLabel}</Text>
                </Button>
                {props.thread.status === "running" &&
                props.effortDisplay === "label" ? (
                  <Text class="text-sm text-muted-foreground">High</Text>
                ) : props.thread.status === "running" ? (
                  <View class="flex-row items-end gap-[3px] px-1">
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 6 }} />
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 10 }} />
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 14 }} />
                  </View>
                ) : null}
              </View>
              <IconButton icon="mic" label="Dictate" />
              <Button
                class={`size-8 items-center justify-center rounded-full ${
                  hasDraft ? "bg-primary" : "bg-muted"
                }`}
                accessibilityLabel="Send message"
                onPress={send}
              >
                <Icon
                  name="arrow-up"
                  size={16}
                  color={hasDraft ? "#ffffff" : "#8e8e93"}
                />
              </Button>
            </View>
          </View>
          {props.composerContext ? (
            <View class="flex-row items-center gap-4 px-1 pt-1">
              <View class="flex-row items-center gap-1.5">
                <Icon name="git-branch" size={12} />
                <Text class="text-xs text-muted-foreground">{props.thread.branch}</Text>
              </View>
              <View class="flex-row items-center gap-1.5">
                <Icon name="folder" size={12} />
                <Text class="text-xs text-muted-foreground">{props.project.path}</Text>
              </View>
              <View class="flex-row items-center gap-1.5">
                <Icon name="file-diff" size={12} />
                <Text class="text-xs font-medium" style={{ color: "#16a34a" }}>
                  +{diffStats(props.diffText).additions}
                </Text>
                <Text class="text-xs font-medium" style={{ color: "#dc2626" }}>
                  -{diffStats(props.diffText).deletions}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}