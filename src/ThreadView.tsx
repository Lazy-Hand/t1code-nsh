import { Clipboard, effect, List, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type { Project, Thread } from "./data";
import { Icon } from "./Icon";
import { ModelPicker } from "./ModelPicker";
import { TerminalPane } from "./TerminalPane";
import { thoughtPreviewLine, type ModelSelection, type PermissionMode } from "./agent";
import { t } from "./i18n";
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
          {t("%{count} changed files", { count: props.changed.count })}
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
          accessibilityLabel={t("Open diff")}
          onPress={props.onOpenDiff}
        >
          <Icon name="file-diff" size={14} />
          <Text class="text-xs text-foreground">{t("Open diff")}</Text>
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


/** Activity icon for a tool/permission name (original APPROVAL_PRESENTATION /
 * TimelineToolActivityIcon mapping: terminal, square-pen, eye, search, wrench). */
function workIconForName(name: string | undefined): string {
  switch ((name ?? "").toLowerCase()) {
    case "bash":
    case "shell":
    case "execute":
      return "terminal";
    case "read":
      return "eye";
    case "edit":
    case "write":
      return "square-pen";
    case "grep":
    case "search":
    case "glob":
      return "search";
    default:
      return "wrench";
  }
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
  onToggleExpand: (messageId: string) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onFork: (messageId: string) => void;
  onUndo: (messageId: string) => void;
  onStop: () => void;
  modelLabel: string;
  modelSelection: ModelSelection | null;
  favorites: string[];
  permissionMode: PermissionMode;
  onSelectModel: (sel: ModelSelection) => void;
  onToggleFavorite: (key: string) => void;
  onPermissionMode: (mode: PermissionMode) => void;
}) {
  const stopping = signal(false);
  effect(() => {
    if (props.thread.status !== "running") stopping.set(false);
  });
  const terminalOpen = signal(false);
  const pickerOpen = signal(false);
  const send = () => {
    const text = props.draft.trim();
    if (!text) return;
    props.onDraftChange("");
    props.onSend(text);
  };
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
        <IconButton icon="play" label={t("Run commands")} />
        <IconButton
          icon="square-menu"
          label={t("Toggle thread details")}
          onPress={props.onToggleDetails}
        />
        <IconButton
          icon="panel-bottom"
          label={t("Toggle terminal drawer")}
          onPress={() => terminalOpen.set(!terminalOpen())}
        />
        <IconButton
          icon="panel-right"
          label={t("Toggle right panel")}
          onPress={props.onToggleRightPanel}
        />
      </View>
      <List
        class="flex-1 w-full"
        contentClass="px-6 py-6"
        // The list itself spans the full pane so its scrollbar sits at
        // the pane's right edge (original ScrollArea is size-full);
        // the chat column width is applied per row below instead.
        // Scrollbar look mirrors the original: 6px lane, rounded
        // rgb(217,217,217) thumb, visible only while scrolling.
        scrollbar={{
          mode: "scrolling",
          motion: { idle: 1200, enter: 100, exit: 300 },
          vertical: {
            style: { width: 6 },
            thumbClass: "rounded-full",
            thumbStyle: { backgroundColor: "#d9d9d9" },
          },
        }}
        each={props.thread.messages}
        initialScrollAtEnd
        maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 80 }}
        keyExtractor={(item) => item.id}
        footer={
          props.thread.messages.some((x) => x.role === "assistant") && props.thread.changedFiles ? (
            <View
              class="px-6 pb-6"
              style={{
                width: "100%",
                maxWidth: props.chatMaxWidth,
                alignSelf: "center",
              }}
            >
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
          // The branch ternary must stay inside this wrapper View: as the
          // root expression it is fixed at cell creation and recycled
          // cells keep rendering the wrong branch.
          // Row shapes mirror the original timeline: user messages are
          // bg-message bubbles (TimelineUserMessageRow), assistant rows
          // are bare markdown with a meta row (TimelineAssistantRows),
          // and tool/reasoning/approval entries are WorkLog rows
          // (WorkLog.tsx) with details indented 28px (ms-7).
          <View
            style={{
              width: "100%",
              maxWidth: props.chatMaxWidth,
              alignSelf: "center",
            }}
          >
            {item().role === "approval" ? (
            <View class="pb-2">
              <View class="flex-row gap-1.5 px-0.5">
                <View class="w-6 shrink-0 items-center justify-center">
                  <Icon name={workIconForName(item().permissionType)} size={16} />
                </View>
                <Text class="flex-1 text-xs font-mono leading-5 text-foreground">
                  {(item().patterns ?? []).join("\n")}
                </Text>
              </View>
              {item().approvalState === "once" ||
              item().approvalState === "session" ||
              item().approvalState === "reject" ||
              item().approvalState === "expired" ? (
                <View style={{ marginLeft: 30 }} class="flex-row items-center gap-1.5 pt-1">
                  <Icon
                    name={item().approvalState === "reject" || item().approvalState === "expired" ? "x" : "circle-check"}
                    size={14}
                    color={item().approvalState === "reject" ? "#dc2626" : item().approvalState === "expired" ? "#8e8e93" : "#16a34a"}
                  />
                  <Text class="text-xs text-muted-foreground">
                    {item().approvalState === "expired"
                      ? t("Expired")
                      : item().approvalState === "reject"
                        ? t("Declined")
                        : item().approvalState === "session"
                          ? t("Approved for session")
                          : t("Approved once")}
                  </Text>
                </View>
              ) : (
                <View style={{ marginLeft: 30 }} class="gap-1 pt-1">
                  <View class="flex-row items-center gap-1">
                    <Icon name="shield" size={12} color="#d97706" />
                    <Text class="text-xs" style={{ color: "#d97706" }}>{t("Waiting for approval")}</Text>
                  </View>
                  <View class="flex-row flex-wrap items-center gap-2 pt-1">
                    <Button
                      class="h-8 px-3 rounded-md border border-border items-center justify-center hover:bg-accent"
                      accessibilityLabel={t("Decline")}
                      onPress={() => props.onApprovalReply(item().id, "reject")}
                    >
                      <Text class="text-sm text-foreground">{t("Decline")}</Text>
                    </Button>
                    <Button
                      class="h-8 px-3 rounded-md border border-border items-center justify-center hover:bg-accent"
                      accessibilityLabel={t("Always allow this session")}
                      onPress={() => props.onApprovalReply(item().id, "session")}
                    >
                      <Text class="text-sm text-foreground">{t("Always allow this session")}</Text>
                    </Button>
                    <Button
                      class="h-8 px-3 rounded-md bg-primary items-center justify-center"
                      accessibilityLabel={t("Approve")}
                      onPress={() => props.onApprovalReply(item().id, "once")}
                    >
                      <Text class="text-sm font-medium text-primary-foreground">{t("Approve")}</Text>
                    </Button>
                  </View>
                </View>
              )}
            </View>
          ) : item().role === "reasoning" ? (
            <View class="pb-1">
              <Button
                class="w-full flex-row items-center gap-1.5 min-h-6 px-0.5 rounded-md"
                accessibilityLabel={
                  item().expanded
                    ? item().active
                      ? t("Thinking")
                      : t("Thought")
                    : thoughtPreviewLine(item().text) ||
                      (item().active ? t("Thinking") : t("Thought"))
                }
                onPress={() => props.onToggleExpand(item().id)}
              >
                <View class="w-6 shrink-0 items-center justify-center">
                  <Icon name="brain" size={16} />
                </View>
                <Text class="flex-1 text-sm text-muted-foreground">
                  {item().expanded
                    ? item().active
                      ? t("Thinking")
                      : t("Thought")
                    : thoughtPreviewLine(item().text) ||
                      (item().active ? t("Thinking") : t("Thought"))}
                </Text>
              </Button>
              {item().expanded && item().text ? (
                <View style={{ marginLeft: 28 }} class="pt-1 pb-1">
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
                </View>
              ) : null}
            </View>
          ) : item().role === "user" ? (
            <View class="pb-5">
              <View class="flex-col items-end gap-1">
                <View class="max-w-[80%] rounded-2xl bg-message px-3 py-3">
                  <Text class="text-[15px] leading-6">{item().text}</Text>
                </View>
                {item().time ? (
                  <Text class="text-xs text-muted-foreground">{item().time}</Text>
                ) : null}
              </View>
            </View>
          ) : item().role === "tool" ? (
            <View class="pb-1">
              <Button
                class="w-full flex-row items-center gap-1.5 min-h-6 px-0.5 rounded-md"
                accessibilityLabel={item().label ?? t("Tool call")}
                onPress={() => props.onToggleExpand(item().id)}
              >
                <View class="w-6 shrink-0 items-center justify-center">
                  <Icon name={workIconForName(item().toolName ?? item().label)} size={16} />
                </View>
                <Text class="flex-1 text-sm text-muted-foreground">
                  {item().label ?? t("Tool call")}
                </Text>
                {item().toolStatus === "running" || item().toolStatus === "pending" ? (
                  <Text class="text-xs text-muted-foreground">{item().toolStatus}</Text>
                ) : null}
              </Button>
              {item().expanded ? (
                <View style={{ marginLeft: 28 }} class="gap-1 pt-1 pb-1">
                  {item().text ? (
                    <Text class="text-xs font-mono leading-5 text-foreground">
                      {item().text}
                    </Text>
                  ) : null}
                  {item().output ? (
                    <Text class="text-xs font-mono leading-5 text-foreground">
                      {item().output}
                    </Text>
                  ) : null}
                  {item().toolStatus ? (
                    <Text class="text-xs text-muted-foreground">{item().toolStatus}</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : (
            <View class="px-1 pt-0.5 pb-5">
              {item().role === "assistant" &&
              index() ===
                props.thread.messages.findIndex(
                  (x) => x.role === "assistant",
                ) &&
              props.thread.activityLabel ? (
                <View class="flex-row items-center gap-1 pb-2">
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
                <View class="flex-row items-center gap-2 pt-1.5">
                  <Button
                    class="size-7 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Copy message")}
                    onPress={() => {
                      void Clipboard.writeText(item().text).catch(() => {});
                    }}
                  >
                    <Icon name="copy" size={14} />
                  </Button>
                  <Button
                    class="size-7 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Fork thread")}
                    onPress={() => props.onFork(item().id)}
                  >
                    <Icon name="git-fork" size={14} />
                  </Button>
                  <Button
                    class="size-7 items-center justify-center rounded-md hover:bg-accent"
                    accessibilityLabel={t("Undo")}
                    onPress={() => props.onUndo(item().id)}
                  >
                    <Icon name="undo-2" size={14} />
                  </Button>
                  <Text class="text-xs text-muted-foreground tabular-nums">
                    {item().time}
                  </Text>
                </View>
              ) : null}
            </View>
            )}
          </View>
        )}
      </List>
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
              testID="composer-input"
              value={props.draft}
              onChange={(e) => props.onDraftChange(e.value)}
              onSubmit={send}
              submitBehavior="submit"
              multiline
              placeholder={t("Ask anything. @ files, $ skills, / commands")}
              class="text-[15px] min-h-7"
              style={{
                fontFamily: props.promptFontFamily,
                fontSize: props.promptFontSize,
              }}
            />
            <View class="flex-row items-center h-8">
              <IconButton icon="paperclip" label={t("Attach file")} />
              <View class="flex-1" />
              <View class="flex-row items-center gap-1 px-1">
                <Button
                  class="flex-row items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-accent"
                  accessibilityLabel={t("Model picker")}
                  onPress={() => pickerOpen.set(!pickerOpen())}
                >
                  <Icon name="asterisk" size={16} color="#c2410c" />
                  <Text class="text-sm text-foreground">{props.modelLabel}</Text>
                </Button>
                {props.thread.status === "running" &&
                props.effortDisplay === "label" ? (
                  <Text class="text-sm text-muted-foreground">{t("High")}</Text>
                ) : props.thread.status === "running" ? (
                  <View class="flex-row items-end gap-[3px] px-1">
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 6 }} />
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 10 }} />
                    <View class="w-[3px] rounded-full bg-foreground/70" style={{ height: 14 }} />
                  </View>
                ) : null}
              </View>
              <IconButton icon="mic" label={t("Dictate")} />
              {props.thread.status === "running" ? (
                <Button
                  class="size-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: "#ef4444" }}
                  accessibilityLabel={stopping() ? t("Stopping") : t("Stop generation")}
                  onPress={() => {
                    stopping.set(true);
                    props.onStop();
                  }}
                >
                  <Icon name="stop-square" size={12} />
                </Button>
              ) : (
                <Button
                  class={`size-8 items-center justify-center rounded-full ${
                    props.draft.trim().length > 0 ? "bg-primary" : "bg-muted"
                  }`}
                  accessibilityLabel={t("Send message")}
                  onPress={send}
                >
                  <Icon
                    name="arrow-up"
                    size={16}
                    color={props.draft.trim().length > 0 ? "#ffffff" : "#8e8e93"}
                  />
                </Button>
              )}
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
      {terminalOpen() ? (
        // Bottom drawer under the composer, full pane width
        // (original ThreadTerminalDrawer: default height 280,
        // no centered column, no border box).
        <View class="h-[280px] border-t border-border">
          <TerminalPane
            note="Shell in a PTY (python broker) — resize follows the pane"
            fontFamily={props.terminalFontFamily}
            fontSize={props.terminalFontSize}
            cwd={props.project.path}
          />
        </View>
      ) : null}
    </View>
  );
}