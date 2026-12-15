// Pull requests / issues pages, restored against the original
// (components/pullRequest/PullRequestsPage.tsx + PullRequestsColumn.tsx
// + PullRequestRow(s).tsx + pullRequestListOptions/Preferences/
// SavedViews + PullRequestDetailPanel/SummaryTab/TimelineTab/
// CodeTab, and components/issue/IssuesPage.tsx + IssueRow.tsx +
// IssueDetailPanel.tsx): full-column pages with breadcrumb header
// (condensed topbar on scroll for PRs), search + Sort/Filters/
// Views/host toolbar, grouped cursor-paginated rows, and a tabbed
// detail panel (Summary/Timeline/Code for PRs, sections for
// issues). Data comes from agent.ts gh GraphQL collectors (local
// or over ssh by project environment). Detail Guide tab is not
// implemented (server-side review-guide generation has no NSH
// equivalent); avatars download once via curl and cache on disk.

import { colorScheme, effect, Image, Scroll, signal, Storage, Text, token, View, type JSX } from "nsh";
import {
  Button,
  DiffView,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Submenu,
  TextView,
} from "nsh/base";
import { Icon } from "./Icon";
import { formatRelativeElapsedLabel, t } from "./i18n";
import {
  cachedGithubAvatar,
  ensureGithubAvatar,
  fetchGhViewerLogin,
  fetchIssueDetail,
  fetchPullRequestDetail,
  fetchPullRequestDiff,
  fetchPullRequestDiffSlice,
  type PullRequestDiffSlice,
  listIssuesPage,
  listPullRequestsPage,
  mergePullRequest,
  openExternalUrl,
  postIssueComment,
  postPullRequestComment,
  reviewPullRequest,
  setIssueState,
  setPullRequestAutoMerge,
  type GhEnvInput,
  type GhLabel,
  type IssueDetail,
  type IssueListItem,
  type PullRequestDetail,
  type PullRequestDetailCheck,
  type PullRequestListItem,
} from "./agent";

export interface GitHubProjectRef {
  id: string;
  title: string;
  path: string;
  envId?: string;
}

function schemeNow(): string {
  return colorScheme();
}

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
}

function themeFg(scheme: string): string {
  return scheme === "dark" ? "#f5f5f5" : "#18181b";
}

function themeBg(scheme: string): string {
  return scheme === "dark" ? "#000000" : "#fcfcfd";
}

function formatDiffCount(n: number): string {
  try {
    return new Intl.NumberFormat().format(n);
  } catch {
    return String(n);
  }
}

function relativeTime(iso: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return formatRelativeElapsedLabel(ms);
}

export function ActorAvatar(props: { login: string; size?: number }) {
  const size = props.size ?? 14;
  const login = props.login;
  const localPath = signal<string | null>(cachedGithubAvatar(login));
  void (async () => {
    if (!localPath() && login && login !== "ghost") {
      const p = await ensureGithubAvatar(login);
      if (p) localPath.set(p);
    }
  })();
  if (localPath()) {
    return (
      <Image
        src={localPath()!}
        accessibilityLabel=""
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          flexShrink: 0,
          backgroundColor: schemeNow() === "dark" ? "#1c1c1c" : "#e4e4e7",
        }}
      />
    );
  }
  const first = (login?.[0] ?? "?").toUpperCase();
  return (
    <View
      class="rounded-full items-center justify-center shrink-0"
      style={{ width: size, height: size, backgroundColor: schemeNow() === "dark" ? "#1c1c1c" : "#f4f4f5" }}
    >
      <Text class="text-[10px] font-medium text-muted-foreground">{first}</Text>
    </View>
  );
}

function MarkdownBody(props: { text: string }) {
  return (
    <TextView
      markdown={props.text}
      selectable
      classes={{
        root: "text-sm leading-relaxed text-foreground",
        heading: "font-semibold text-foreground",
        heading1: "text-xl leading-snug",
        heading2: "text-lg leading-snug",
        heading3: "text-base leading-snug",
        heading4: "text-sm leading-snug",
        heading5: "text-sm leading-snug",
        heading6: "text-sm leading-snug text-muted-foreground",
      }}
    />
  );
}

export function LabelChip(props: { label: GhLabel; extra?: string }) {
  const scheme = schemeNow();
  const hex = (props.label.color ?? "").trim().replace("#", "");
  const valid = /^[0-9a-fA-F]{6}$/.test(hex);
  if (!valid) {
    return (
      <View class="h-4 px-[3px] flex-row items-center rounded-[4px] bg-muted shrink-0" style={{ maxWidth: 160 }}>
        <Text class="text-[10px] leading-none text-muted-foreground" style={{ numberOfLines: 1 }}>
          {props.label.name}
          {props.extra ?? ""}
        </Text>
      </View>
    );
  }
  const color = "#" + hex;
  const bg = mixHex(themeBg(scheme), color, scheme === "dark" ? 0.12 : 0.08);
  const fg = mixHex(themeFg(scheme), color, scheme === "dark" ? 0.45 : 0.3);
  return (
    <View
      class="h-4 px-[3px] flex-row items-center rounded-[4px] shrink-0"
      style={{ backgroundColor: bg, maxWidth: 160 }}
      tooltip={props.label.description ?? undefined}
    >
      <Text class="text-[10px] leading-none" style={{ color: fg, numberOfLines: 1 }}>
        {props.label.name}
        {props.extra ?? ""}
      </Text>
    </View>
  );
}

function RowLabels(props: { labels: GhLabel[]; max?: number }) {
  const max = props.max ?? 3;
  if (!props.labels.length) return <View />;
  return (
    <View class="flex-row items-center gap-1 min-w-0">
      {props.labels.slice(0, max).map((label, i) => (
        <LabelChip
          label={label}
          extra={i === max - 1 && props.labels.length > max ? " +" + String(props.labels.length - max) : ""}
        />
      ))}
    </View>
  );
}

function DiffStat(props: { additions: number; deletions: number }) {
  if (props.additions === 0 && props.deletions === 0) return <View />;
  const scheme = schemeNow();
  const addColor = scheme === "dark" ? "#34d399" : "#047857";
  const delColor = scheme === "dark" ? "#f87171" : "#b91c1c";
  return (
    <View class="flex-row items-baseline gap-1 tabular-nums shrink-0">
      <Text class="font-mono text-[11px]" style={{ color: addColor }}>
        {"+" + formatDiffCount(props.additions)}
      </Text>
      <Text class="font-mono text-[11px]" style={{ color: delColor }}>
        {"-" + formatDiffCount(props.deletions)}
      </Text>
    </View>
  );
}

type PrStateKey = "open" | "draft" | "closed" | "merged";

function prStateOf(item: PullRequestListItem): PrStateKey {
  if (item.state === "merged") return "merged";
  if (item.state === "closed") return "closed";
  return item.isDraft ? "draft" : "open";
}

function prStateIcon(key: PrStateKey): string {
  switch (key) {
    case "draft":
      return "git-pull-request-draft";
    case "closed":
      return "git-pull-request-closed";
    case "merged":
      return "git-merge";
    default:
      return "git-pull-request-arrow";
  }
}

function prStateColor(key: PrStateKey): string {
  const dark = schemeNow() === "dark";
  switch (key) {
    case "draft":
      return dark ? "#a1a1aa" : "#71717a";
    case "closed":
      return dark ? "#fca5a5" : "#dc2626";
    case "merged":
      return dark ? "#c4b5fd" : "#7c3aed";
    default:
      return dark ? "#6ee7b7" : "#059669";
  }
}

function PrGlyph(props: { item: PullRequestListItem }) {
  const key = prStateOf(props.item);
  const conflict = props.item.state === "open" && props.item.mergeable === "conflicting";
  return (
    <View class="w-4 shrink-0 items-center" style={{ marginTop: 3 }}>
      <View class="relative">
        <Icon name={prStateIcon(key)} size={16} color={prStateColor(key)} />
        {conflict ? (
          <View style={{ position: "absolute", right: -4, bottom: -4 }}>
            <Icon name="triangle-alert" size={12} color="#d97706" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ChecksGlyph(props: { state: PullRequestListItem["checksState"] }) {
  if (!props.state) return null;
  const dark = schemeNow() === "dark";
  if (props.state === "passing") return <Icon name="circle-check" size={14} color={dark ? "#6ee7b7" : "#059669"} />;
  if (props.state === "failing") return <Icon name="circle-x" size={14} color={dark ? "#f87171" : "#dc2626"} />;
  return <Icon name="circle-dot" size={14} color={dark ? "#fbbf24" : "#d97706"} />;
}

function ReviewGlyph(props: { decision: PullRequestListItem["reviewDecision"] }) {
  if (!props.decision) return null;
  const dark = schemeNow() === "dark";
  if (props.decision === "approved") return <Icon name="user-check" size={14} color={dark ? "#6ee7b7" : "#059669"} />;
  if (props.decision === "changes-requested") return <Icon name="user-round-x" size={14} color={dark ? "#fbbf24" : "#d97706"} />;
  return <Icon name="user-round" size={14} color="#a1a1aa" />;
}

const TOOLBAR_BTN =
  "h-9 px-3 flex-row items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent";
const TOOLBAR_TEXT = "text-sm text-foreground";

function MenuSectionLabel(props: { children: string }) {
  return (
    <MenuItem disabled class="flex-row items-center rounded-md px-2.5 pt-2 pb-1">
      <Text class="text-xs font-medium text-muted-foreground">{props.children}</Text>
    </MenuItem>
  );
}

function MenuCheckRow(props: {
  checked: boolean;
  label: string;
  icon?: string;
  iconColor?: string;
  onSelect: () => void;
}) {
  return (
    <MenuItem
      class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
      onSelect={props.onSelect}
    >
      <View class="size-[18px] items-center justify-center shrink-0">
        {props.checked ? <Icon name="check" size={14} /> : null}
      </View>
      {props.icon ? <Icon name={props.icon} size={16} color={props.iconColor} /> : null}
      <Text class="flex-1" style={{ numberOfLines: 1 }}>
        {props.label}
      </Text>
    </MenuItem>
  );
}

export function SearchInput(props: {
  value: string;
  placeholder: string;
  label: string;
  onChange: (v: string) => void;
  widthClass?: string;
}) {
  return (
    <View class={"relative " + (props.widthClass ?? "flex-1 min-w-[200px]")}>
      <View class="absolute" style={{ left: 10, top: 10, zIndex: 1 }}>
        <Icon name="search" size={16} color={schemeNow() === "dark" ? "#a3a3a3" : "#71717a"} />
      </View>
      <Input
        value={props.value}
        onChange={(e) => props.onChange(e.value)}
        accessibilityLabel={props.label}
        placeholder={props.placeholder}
        class="h-9 w-full rounded-md border border-border bg-background pl-9 pr-2.5 text-sm text-foreground"
      />
    </View>
  );
}

interface SavedView {
  id: string;
  name: string;
  prefs: Record<string, unknown>;
}

function savedViewMatches(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function SavedViewsMenu(props: {
  storageKey: string;
  current: Record<string, unknown>;
  suggestedName: string;
  viewTitle: string;
  /** The editor's title while renaming (original Rename PR/issue view). */
  renameTitle: string;
  description: string;
  placeholder: string;
  onApply: (prefs: Record<string, unknown>) => void;
}) {
  const views = signal<SavedView[]>([]);
  void (async () => {
    try {
      const raw = await Storage.getItem(props.storageKey);
      const parsed = raw ? (JSON.parse(raw) as SavedView[]) : [];
      if (Array.isArray(parsed)) views.set(parsed.filter((v) => v && typeof v.name === "string" && v.prefs));
    } catch {}
  })();
  const editorOpen = signal(false);
  /** The view being renamed (original savedViewNameError's editing id). */
  const editorId = signal<string | null>(null);
  /** The view last applied or saved, kept selected after its filters are
   * changed (original: a modified view keeps its name with a marker). */
  const selectedId = signal<string | null>(null);
  const nameDraft = signal("");
  const nameError = signal("");
  const persistViews = (next: SavedView[]) => {
    views.set(next);
    void Storage.setItem(props.storageKey, JSON.stringify(next)).catch(() => {});
  };
  const selectedView = () =>
    views().find((v) => v.id === selectedId()) ??
    views().find((v) => savedViewMatches(v.prefs, props.current)) ??
    null;
  const modified = () => {
    const view = selectedView();
    return view !== null && !savedViewMatches(view.prefs, props.current);
  };
  const saveView = () => {
    const name = nameDraft().trim();
    if (!name) {
      nameError.set(t("Enter a name for this view."));
      return;
    }
    if (name.length > 80) {
      nameError.set(t("Use %{max} characters or fewer.", { max: "80" }));
      return;
    }
    const editingId = editorId();
    if (
      views().some(
        (v) => v.id !== editingId && v.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      nameError.set(t("A view with this name already exists."));
      return;
    }
    if (editingId) {
      persistViews(views().map((v) => (v.id === editingId ? { ...v, name } : v)));
      selectedId.set(editingId);
    } else {
      const id = name + ":" + String(Date.now());
      persistViews([...views(), { id, name, prefs: { ...props.current } }]);
      selectedId.set(id);
    }
    editorId.set(null);
    editorOpen.set(false);
  };
  const openEditor = (id: string | null, name: string) => {
    editorId.set(id);
    nameDraft.set(name);
    nameError.set("");
    editorOpen.set(true);
  };
  return (
    <View>
      <Menu
        trigger={
          <View class={TOOLBAR_BTN}>
            <Icon name="bookmark" size={16} />
            <Text class={TOOLBAR_TEXT} style={{ numberOfLines: 1 }}>
              {(selectedView()?.name ?? t("Views")) + (modified() ? " *" : "")}
            </Text>
            <Icon name="chevron-down" size={14} />
          </View>
        }
        popupClass="min-w-56 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        {views().length ? (
          views().map((v) => (
            <MenuCheckRow
              checked={selectedView()?.id === v.id && !modified()}
              label={v.name}
              icon="bookmark"
              onSelect={() => {
                selectedId.set(v.id);
                props.onApply(v.prefs);
              }}
            />
          ))
        ) : (
          <MenuItem disabled class="flex-row items-center rounded-md px-2.5 py-1.5">
            <Text class="text-sm text-muted-foreground">{t("Views")}</Text>
          </MenuItem>
        )}
        <MenuSeparator class="my-1 h-px bg-border" />
        <MenuItem
          class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
          onSelect={() => openEditor(null, props.suggestedName)}
        >
          <Icon name="bookmark" size={16} />
          <Text>{t("Save current view…")}</Text>
        </MenuItem>
        {modified() ? (
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
            onSelect={() => {
              const view = selectedView();
              if (!view) return;
              persistViews(
                views().map((v) =>
                  v.id === view.id ? { ...v, prefs: { ...props.current } } : v,
                ),
              );
            }}
          >
            <Icon name="refresh-cw" size={16} />
            <Text>{t("Update saved view")}</Text>
          </MenuItem>
        ) : null}
        {selectedView() ? (
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
            onSelect={() => {
              const view = selectedView();
              if (view) openEditor(view.id, view.name);
            }}
          >
            <Icon name="pencil" size={16} />
            <Text>{t("Rename view…")}</Text>
          </MenuItem>
        ) : null}
        {selectedView() ? (
          <MenuItem
            class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-destructive hover:bg-accent"
            destructive
            onSelect={() => {
              const view = selectedView();
              if (!view) return;
              persistViews(views().filter((v) => v.id !== view.id));
              if (selectedId() === view.id) selectedId.set(null);
            }}
          >
            <Icon name="trash-2" size={16} />
            <Text>{t("Delete view")}</Text>
          </MenuItem>
        ) : null}
      </Menu>
      {editorOpen() ? (
        <View class="fixed inset-0 items-center justify-center" style={{ zIndex: 90 }}>
          <View class="absolute inset-0 bg-background/60" onPress={() => editorOpen.set(false)} />
          <View
            class="w-[440px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl flex-col"
            style={{ zIndex: 91 }}
          >
            <View class="flex-col gap-2 px-6 pt-6 pb-3">
              <Text class="text-xl font-semibold text-foreground">
                {editorId() ? props.renameTitle : props.viewTitle}
              </Text>
              <Text class="text-sm text-muted-foreground">{props.description}</Text>
            </View>
            <View class="flex-col gap-2 px-6 pt-1 pb-6">
              <Text class="text-sm font-medium text-foreground">{t("View name")}</Text>
              <Input
                value={nameDraft()}
                onChange={(e) => {
                  nameDraft.set(e.value);
                  nameError.set("");
                }}
                accessibilityLabel={t("View name")}
                placeholder={props.placeholder}
                class="h-9 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
              />
              {nameError() ? (
                <Text class="text-sm" style={{ color: schemeNow() === "dark" ? "#f87171" : "#b91c1c" }}>
                  {nameError()}
                </Text>
              ) : null}
            </View>
            <View class="flex-row justify-end gap-2 px-6 py-4">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Cancel")}
                onPress={() => editorOpen.set(false)}
              >
                <Text class="text-xs text-foreground">{t("Cancel")}</Text>
              </Button>
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Save")}
                onPress={saveView}
              >
                <Text class="text-xs font-medium text-primary-foreground">{t("Save")}</Text>
              </Button>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function GroupHeader(props: { icon: string; label: string; count?: number; extra?: string }) {
  return (
    <View class="flex-row items-center gap-2 px-3 pb-1">
      <Icon name={props.icon} size={14} />
      <Text class="text-xs font-medium text-muted-foreground shrink-0">{props.label}</Text>
      {props.extra ? (
        <Text class="text-xs font-normal text-muted-foreground shrink-0" style={{ numberOfLines: 1 }}>
          {props.extra}
        </Text>
      ) : null}
      {props.count !== undefined ? (
        <Text class="text-xs text-muted-foreground tabular-nums shrink-0">{String(props.count)}</Text>
      ) : null}
      {props.count !== undefined ? <View class="flex-1 h-px bg-border" style={{ minWidth: 8 }} /> : null}
    </View>
  );
}

function UnavailableState(props: {
  title: string;
  error: string;
  onRetry?: () => void;
}) {
  return (
    <View class="flex-1 items-center justify-center py-16 px-6">
      <View class="flex-col items-center gap-4 max-w-[420px]">
        <View class="size-10 rounded-full bg-muted items-center justify-center">
          <Icon name="git-pull-request-arrow" size={20} />
        </View>
        <View class="flex-col items-center gap-1.5">
          <Text class="text-base font-semibold text-foreground text-center">{props.title}</Text>
          <Text class="text-sm text-muted-foreground text-center">{props.error}</Text>
        </View>
        {props.onRetry ? (
          <Button
            class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Retry")}
            onPress={props.onRetry}
          >
            <Icon name="refresh-cw" size={14} />
            <Text class="text-sm text-foreground">{t("Retry")}</Text>
          </Button>
        ) : null}
      </View>
    </View>
  );
}

function matchesQueryTokens(haystack: string, terms: string[]): boolean {
  const h = haystack.toLowerCase();
  return terms.every((term) => h.includes(term.toLowerCase()));
}

function parseQueryLabels(q: string): { text: string; labels: string[] } {
  const labels: string[] = [];
  const rest: string[] = [];
  for (const token of q.split(" ")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase().startsWith("label:")) {
      const name = trimmed.slice(6).trim();
      if (name) labels.push(name);
    } else {
      rest.push(trimmed);
    }
  }
  return { text: rest.join(" "), labels };
}

function toSortableTs(iso: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function byRecency(a: PullRequestListItem, b: PullRequestListItem): number {
  const la = toSortableTs(a.updatedAt);
  const lb = toSortableTs(b.updatedAt);
  if (la === null && lb === null) return 0;
  if (la === null) return 1;
  if (lb === null) return -1;
  return lb - la;
}

function envForProject(
  project: GitHubProjectRef,
  environments: GhEnvInput[],
): GhEnvInput | null {
  if (!project.envId || project.envId === "local") return null;
  return environments.find((e) => e.id === project.envId) ?? null;
}

function PanelToggle(props: {
  visible: boolean;
  enabled: boolean;
  selectFirstLabel: string;
  onToggle: () => void;
}) {
  return (
    <Button
      class={
        "size-8 items-center justify-center rounded-md hover:bg-accent shrink-0" +
        (props.visible && props.enabled ? " bg-accent" : "")
      }
      accessibilityLabel={t("Right panel")}
      tooltip={props.enabled ? undefined : props.selectFirstLabel}
      disabled={!props.enabled}
      onPress={props.onToggle}
    >
      <Icon name="panel-right" size={16} />
    </Button>
  );
}

function DetailSection(props: { title: string; children: unknown }) {
  return (
    <View class="flex-col gap-2">
      <Text class="text-sm font-medium text-foreground">{props.title}</Text>
      {props.children as never}
    </View>
  );
}

function MetaRow(props: { icon: string; label: string; children: unknown }) {
  return (
    <View class="flex-row items-center gap-2" style={{ minHeight: 24 }}>
      <View class="flex-row items-center gap-1.5 w-24 shrink-0">
        <Icon name={props.icon} size={14} />
        <Text class="text-xs text-muted-foreground">{props.label}</Text>
      </View>
      <View class="flex-1 min-w-0 flex-row flex-wrap items-center gap-1.5">
        {props.children as never}
      </View>
    </View>
  );
}

type PrSort = "ready" | "blocked" | "updated" | "newest" | "oldest" | "largest" | "smallest";

interface PrPrefs {
  state: string;
  involvement: string;
  sort: string;
  q: string;
  draft?: string;
  review?: string;
  checks?: string;
  author?: string;
  labels: string[];
  projectId?: string;
  host?: string;
}

const PR_PREFS_KEY = "t1code-nsh.pull-requests-prefs.v1";
const PR_VIEWS_KEY = "t1code-nsh.pull-requests-saved-views.v1";

function normalizePrPrefs(p: Partial<PrPrefs>): PrPrefs {
  const sort = (["ready", "blocked", "updated", "newest", "oldest", "largest", "smallest"] as string[]).includes(p.sort ?? "")
    ? (p.sort as string)
    : "ready";
  return {
    state: p.state === "closed" || p.state === "merged" || p.state === "all" ? p.state : "open",
    involvement: p.involvement === "reviewing" || p.involvement === "authored" ? p.involvement : "all",
    sort,
    q: typeof p.q === "string" ? p.q : "",
    draft: p.draft === "only" || p.draft === "hide" ? p.draft : undefined,
    review:
      p.review === "approved" || p.review === "changes-requested" || p.review === "review-required" || p.review === "none"
        ? p.review
        : undefined,
    checks: p.checks === "passing" || p.checks === "failing" ? p.checks : undefined,
    author: typeof p.author === "string" && p.author ? p.author : undefined,
    labels: Array.isArray(p.labels) ? p.labels.filter((x): x is string => typeof x === "string").slice(0, 10) : [],
    projectId: typeof p.projectId === "string" && p.projectId ? p.projectId : undefined,
    host: typeof p.host === "string" && p.host ? p.host : undefined,
  };
}

const PR_SORT_OPTIONS = [
  { value: "ready", label: "Merge readiness", icon: "list-checks" },
  { value: "blocked", label: "Blocked on me", icon: "user-lock" },
  { value: "updated", label: "Recently updated", icon: "clock" },
  { value: "newest", label: "Newest shown", icon: "calendar-arrow-down" },
  { value: "oldest", label: "Oldest shown", icon: "calendar-arrow-up" },
  { value: "largest", label: "Largest shown", icon: "maximize-2" },
  { value: "smallest", label: "Smallest shown", icon: "minimize-2" },
] as const satisfies ReadonlyArray<{ value: PrSort; label: string; icon: string }>;

function rankByReadyTier(a: PullRequestListItem, b: PullRequestListItem): number {
  const tier = (e: PullRequestListItem) => {
    if (e.mergeable === "conflicting") return 4;
    if (e.state !== "open") return 3;
    if (e.isDraft) return 2;
    if (e.checksState === "passing" && e.reviewDecision === "approved") return 0;
    if (e.checksState === "passing") return 1;
    return 2;
  };
  const byTier = tier(a) - tier(b);
  if (byTier !== 0) return byTier;
  const measured = Number(b.additions + b.deletions > 0) - Number(a.additions + a.deletions > 0);
  const sized = a.additions + a.deletions - (b.additions + b.deletions);
  return measured || sized || byRecency(a, b);
}

function rankBlockedAuthor(a: PullRequestListItem, b: PullRequestListItem): number {
  const tier = (e: PullRequestListItem) => {
    if (e.state !== "open") return 6;
    if (e.mergeable === "conflicting") return 0;
    if (e.reviewDecision === "changes-requested") return 1;
    if (e.checksState === "failing") return 2;
    if (e.isDraft) return 3;
    if (e.checksState === "passing" && e.reviewDecision === "approved") return 5;
    return 4;
  };
  const byTier = tier(a) - tier(b);
  return byTier !== 0 ? byTier : byRecency(a, b);
}

function sortPrItems(items: PullRequestListItem[], sort: string, searching: boolean): PullRequestListItem[] {
  const list = [...items];
  if (sort === "ready") {
    if (searching) return list;
    list.sort(rankByReadyTier);
  } else if (sort === "blocked") {
    if (searching) return list;
    list.sort(rankBlockedAuthor);
  } else if (sort === "newest" || sort === "oldest") {
    const dir = sort === "newest" ? -1 : 1;
    list.sort((a, b) => {
      const la = toSortableTs(a.createdAt) ?? 0;
      const lb = toSortableTs(b.createdAt) ?? 0;
      return dir * (la - lb) || byRecency(a, b);
    });
  } else if (sort === "largest" || sort === "smallest") {
    const dir = sort === "largest" ? -1 : 1;
    list.sort((a, b) => dir * (a.additions + a.deletions - (b.additions + b.deletions)) || byRecency(a, b));
  } else {
    list.sort(byRecency);
  }
  return list;
}

type PrDetailTab = "summary" | "timeline" | "code";

/** A change-request URL the app can open itself (original
 * resolveChangeRequestLinkTarget): a GitHub pull, GitLab merge request
 * or Bitbucket pull request link. */
export function parsePullRequestWebUrl(
  url: string,
): { number: number; host: string } | null {
  const gh = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)/i.exec(url);
  if (gh) return { number: Number(gh[4]), host: gh[1].toLowerCase() };
  const gl = /^https?:\/\/([^/]+)\/(.+)\/merge_requests\/(\d+)/i.exec(url);
  if (gl) return { number: Number(gl[3]), host: gl[1].toLowerCase() };
  const bb = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)/i.exec(url);
  if (bb) return { number: Number(bb[4]), host: bb[1].toLowerCase() };
  return null;
}

export interface PullRequestChecksSummary {
  total: number;
  passed: number;
  failing: number;
  pending: number;
  actionRequired: number;
  skipped: number;
  cancelled: number;
}

/** Pure: check counts for the Checks section's summary line. */
export function pullRequestChecksSummary(
  checks: readonly { status: string }[],
): PullRequestChecksSummary | null {
  if (!checks.length) return null;
  const summary: PullRequestChecksSummary = {
    total: checks.length,
    passed: 0,
    failing: 0,
    pending: 0,
    actionRequired: 0,
    skipped: 0,
    cancelled: 0,
  };
  for (const check of checks) {
    if (check.status === "success") summary.passed += 1;
    else if (check.status === "failure") summary.failing += 1;
    else if (check.status === "pending") summary.pending += 1;
    else if (check.status === "action-required") summary.actionRequired += 1;
    else if (check.status === "skipped") summary.skipped += 1;
    else if (check.status === "cancelled") summary.cancelled += 1;
  }
  return summary;
}

/** Pure: the prompt a "fix failing checks" run starts with (original fix
 * findings: the failing checks and where their logs are). */
export function fixChecksPrompt(
  detail: Pick<PullRequestDetail, "url" | "checks">,
  number?: number,
): string | null {
  const failing = detail.checks.filter(
    (check) => check.status === "failure" || check.status === "action-required",
  );
  if (!failing.length) return null;
  const target =
    (number ? "pull request #" + String(number) : "this pull request") +
    (detail.url ? " (" + detail.url + ")" : "");
  return [
    "Fix the failing checks on " + target + ".",
    "",
    ...failing.map(
      (check) =>
        "- " +
        check.name +
        " (" +
        check.status +
        ")" +
        (check.detailsUrl ? " " + check.detailsUrl : ""),
    ),
    "",
    "Read the failing logs, fix the cause, run the checks locally, and summarize what changed.",
  ].join(String.fromCharCode(10));
}

export function PullRequestsPage(props: {
  projects: GitHubProjectRef[];
  environments: GhEnvInput[];
  onAddProject: () => void;
  /** A PR a link asked for (original pullRequestLinksOpenInApp). */
  openTarget?: { number: number } | null;
  onOpenTargetConsumed?: () => void;
  /** Start a fix run for failing checks (original fix findings). */
  onFixChecks?: (projectId: string, prompt: string) => void;
}) {
  const prefs = signal<PrPrefs>(normalizePrPrefs({}));
  const items = signal<PullRequestListItem[]>([]);
  const errors = signal<{ projectId: string; projectTitle: string; message: string }[]>([]);
  const viewer = signal<string | null>(null);
  const loading = signal(true);
  const loadingMore = signal(false);
  const cursors = signal<Record<string, string | null>>({});
  const hasNext = signal(false);
  const selected = signal<PullRequestListItem | null>(null);
  const hoverKey = signal<string | null>(null);
  const detailVisible = signal(true);
  const condensed = signal(false);
  const searchOpen = signal(false);
  const detail = signal<PullRequestDetail | null>(null);
  const detailLoading = signal(false);
  const detailTab = signal<PrDetailTab>("summary");
  const diffSlice = signal<PullRequestDiffSlice | null>(null);
  const diffLoadingMore = signal(false);
  const commentDraft = signal("");
  const actionBusy = signal(false);
  const actionNote = signal("");

  const savePrefs = (patch: Partial<PrPrefs>) => {
    const next = normalizePrPrefs({ ...prefs(), ...patch });
    prefs.set(next);
    void Storage.setItem(PR_PREFS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const envFor = (projectId: string): GhEnvInput | null => {
    const project = props.projects.find((p) => p.id === projectId);
    return project ? envForProject(project, props.environments) : null;
  };

  const load = async (append: boolean) => {
    if (append) loadingMore.set(true);
    else loading.set(true);
    const p = prefs();
    const projects = p.projectId ? props.projects.filter((x) => x.id === p.projectId) : props.projects;
    const cur = append ? cursors() : {};
    const settled = await Promise.allSettled(
      projects.map(async (project) => {
        const page = await listPullRequestsPage(project, envForProject(project, props.environments), p.state, append ? cur[project.id] ?? null : null);
        return { project, page };
      }),
    );
    const nextCursors: Record<string, string | null> = { ...cur };
    let anyNext = false;
    const fetched: PullRequestListItem[] = [];
    const errs: { projectId: string; projectTitle: string; message: string }[] = [];
    let pageViewer: string | null = viewer();
    settled.forEach((r, i) => {
      if (r.status === "fulfilled") {
        fetched.push(...r.value.page.items);
        nextCursors[r.value.project.id] = r.value.page.endCursor;
        if (r.value.page.hasNextPage) anyNext = true;
      } else {
        errs.push({ projectId: projects[i].id, projectTitle: projects[i].title, message: t("Could not load pull requests for this project.") });
      }
    });
    if (!append) {
      items.set(fetched);
      errors.set(errs);
    } else {
      const seen = new Set(items().map((x) => x.envId + ":" + x.repository + "#" + String(x.number)));
      items.set([...items(), ...fetched.filter((x) => !seen.has(x.envId + ":" + x.repository + "#" + String(x.number)))]);
      errors.set(errs);
    }
    cursors.set(nextCursors);
    hasNext.set(anyNext);
    if (!append && projects[0]) {
      pageViewer = await fetchGhViewerLogin(envForProject(projects[0], props.environments));
      viewer.set(pageViewer);
    }
    void pageViewer;
    loading.set(false);
    loadingMore.set(false);
  };

  void (async () => {
    try {
      const raw = await Storage.getItem(PR_PREFS_KEY);
      if (raw) prefs.set(normalizePrPrefs(JSON.parse(raw) as Partial<PrPrefs>));
    } catch {}
    await load(false);
  })();

  // A PR link clicked in chat opens its detail here instead of the browser.
  effect(() => {
    const target = props.openTarget;
    if (!target) return;
    const pool = items();
    if (!pool.length) return;
    const match =
      pool.find(
        (item) =>
          item.number === target.number &&
          (!prefs().projectId || item.projectId === prefs().projectId),
      ) ?? pool.find((item) => item.number === target.number);
    props.onOpenTargetConsumed?.();
    if (match) selectItem(match);
  });

  const reloadDetail = (item: PullRequestListItem) => {
    detailLoading.set(true);
    detail.set(null);
    void fetchPullRequestDetail(item.repository, item.number, envFor(item.projectId), props.projects.find((p) => p.id === item.projectId)?.path).then((d) => {
      detail.set(d);
      detailLoading.set(false);
    });
  };

  const selectItem = (item: PullRequestListItem) => {
    selected.set(item);
    detailVisible.set(true);
    detailTab.set("summary");
    diffSlice.set(null);
    actionNote.set("");
    reloadDetail(item);
  };

  const openCodeTab = (item: PullRequestListItem) => {
    detailTab.set("code");
    if (diffSlice() === null) {
      void fetchPullRequestDiffSlice(
        item.repository,
        item.number,
        envFor(item.projectId),
        props.projects.find((p) => p.id === item.projectId)?.path,
      ).then((s) => {
        if (selected()?.number === item.number) diffSlice.set(s);
      });
    }
  };

  /** Appends the next diff page (contracts cursor paging). */
  const loadMoreDiff = () => {
    const item = selected();
    const slice = diffSlice();
    if (!item || !slice?.nextCursor || diffLoadingMore()) return;
    diffLoadingMore.set(true);
    void fetchPullRequestDiffSlice(
      item.repository,
      item.number,
      envFor(item.projectId),
      props.projects.find((p) => p.id === item.projectId)?.path,
      { cursor: slice.nextCursor },
    ).then((next) => {
      diffLoadingMore.set(false);
      if (!next || selected()?.number !== item.number) return;
      diffSlice.set({
        patch: slice.patch + next.patch,
        truncated: next.truncated,
        nextCursor: next.nextCursor,
        omittedFileStats: [
          ...(slice.omittedFileStats ?? []),
          ...(next.omittedFileStats ?? []),
        ],
        withheldFilesReadable: next.withheldFilesReadable ?? slice.withheldFilesReadable,
      });
    });
  };

  /** Second press on "Enable auto-merge" confirms (original inline confirm). */
  const autoMergeConfirm = signal(false);
  const runAction = async (
    kind: "approve" | "request-changes" | "merge" | "auto-merge" | "disable-auto-merge",
    mergeMethod: "merge" | "squash" | "rebase" = "merge",
  ) => {
    const item = selected();
    if (!item || actionBusy()) return;
    actionBusy.set(true);
    actionNote.set("");
    const env = envFor(item.projectId);
    const cwd = props.projects.find((p) => p.id === item.projectId)?.path;
    const ok =
      kind === "merge"
        ? await mergePullRequest(item.repository, item.number, env, cwd, mergeMethod)
        : kind === "auto-merge" || kind === "disable-auto-merge"
          ? await setPullRequestAutoMerge(
              item.repository,
              item.number,
              kind === "auto-merge",
              env,
              cwd,
            )
          : await reviewPullRequest(item.repository, item.number, kind, kind === "request-changes" ? commentDraft() : "", env, cwd);
    autoMergeConfirm.set(false);
    actionBusy.set(false);
    actionNote.set(
      ok
        ? kind === "merge"
          ? t("Pull request merged.")
          : kind === "auto-merge"
            ? t("Auto-merge enabled.")
            : kind === "disable-auto-merge"
              ? t("Auto-merge disabled.")
              : t("Review submitted.")
        : t("Could not complete that action."),
    );
    if (ok) {
      reloadDetail(item);
      void load(false);
    }
  };

  const postComment = async () => {
    const item = selected();
    const body = commentDraft().trim();
    if (!item || !body || actionBusy()) return;
    actionBusy.set(true);
    const ok = await postPullRequestComment(item.repository, item.number, body, envFor(item.projectId), props.projects.find((p) => p.id === item.projectId)?.path);
    actionBusy.set(false);
    if (ok) {
      commentDraft.set("");
      reloadDetail(item);
    } else {
      actionNote.set(t("Could not post the comment."));
    }
  };

  const facets = () => {
    const authors = new Map<string, number>();
    const labels = new Map<string, GhLabel & { count: number }>();
    for (const item of items()) {
      authors.set(item.authorLogin, (authors.get(item.authorLogin) ?? 0) + 1);
      for (const l of item.labels) {
        const cur = labels.get(l.name);
        if (cur) cur.count += 1;
        else labels.set(l.name, { ...l, count: 1 });
      }
    }
    return {
      authors: [...authors.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      labels: [...labels.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  };

  const filteredGroups = () => {
    const p = prefs();
    const v = viewer();
    const parsed = parseQueryLabels(p.q);
    const wantedLabels = [...new Set([...p.labels, ...parsed.labels].map((x) => x.toLowerCase()))];
    const terms = parsed.text.split(" ").filter(Boolean);
    let rows = items().filter((item) => {
      if (p.host && item.host.toLowerCase() !== p.host.toLowerCase()) return false;
      if (p.draft === "only" && !item.isDraft) return false;
      if (p.draft === "hide" && item.isDraft) return false;
      if (p.review === "approved" && item.reviewDecision !== "approved") return false;
      if (p.review === "changes-requested" && item.reviewDecision !== "changes-requested") return false;
      if (p.review === "review-required" && item.reviewDecision !== "review-required") return false;
      if (p.review === "none" && item.reviewDecision !== null) return false;
      if (p.checks === "passing" && item.checksState !== "passing") return false;
      if (p.checks === "failing" && item.checksState !== "failing") return false;
      if (p.author && item.authorLogin !== p.author) return false;
      if (wantedLabels.length) {
        const mine = item.labels.map((l) => l.name.toLowerCase());
        if (!wantedLabels.every((w) => mine.includes(w))) return false;
      }
      if (v) {
        if (p.involvement === "authored" && item.authorLogin !== v) return false;
        if (p.involvement === "reviewing" && !item.reviewRequestLogins.includes(v)) return false;
      }
      if (terms.length) {
        const haystack = "#" + String(item.number) + " " + item.title + " " + item.repository + " " + item.headRefName + " " + item.authorLogin;
        if (!matchesQueryTokens(haystack, terms)) return false;
      }
      return true;
    });
    rows = sortPrItems(rows, p.sort, parsed.text.trim().length > 0);
    type Group = { key: string; label: string; icon: string; entries: PullRequestListItem[] };
    if (p.involvement !== "all") {
      return rows.length ? [{ key: "others", label: "", icon: "users", entries: rows }] : [];
    }
    const authored: PullRequestListItem[] = [];
    const reviewRequested: PullRequestListItem[] = [];
    const others: PullRequestListItem[] = [];
    for (const r of rows) {
      if (v && r.authorLogin === v) authored.push(r);
      else if (v && r.reviewRequestLogins.includes(v)) reviewRequested.push(r);
      else others.push(r);
    }
    const groups: Group[] = [];
    if (authored.length) groups.push({ key: "authored", label: t("Authored"), icon: "pen-line", entries: authored });
    if (reviewRequested.length) groups.push({ key: "reviewRequested", label: t("Review requested"), icon: "eye", entries: reviewRequested });
    if (others.length) groups.push({ key: "others", label: t("Others"), icon: "users", entries: others });
    return groups;
  };

  const filterCount = () => {
    const p = prefs();
    return [
      p.state !== "open",
      p.involvement !== "all",
      p.host,
      p.projectId,
      p.draft,
      p.review,
      p.checks,
      p.author,
      ...p.labels,
    ].filter(Boolean).length;
  };

  const hasActiveFilters = () => {
    const p = prefs();
    return Boolean(p.draft || p.review || p.checks || p.author || p.labels.length || p.projectId || p.host || p.state !== "open" || p.involvement !== "all");
  };

  const prRow = (item: PullRequestListItem) => {
    const key = item.envId + ":" + item.repository + "#" + String(item.number);
    const isSel = selected()?.repository === item.repository && selected()?.number === item.number && selected()?.envId === item.envId;
    const isHover = hoverKey() === key;
    const stateKey = prStateOf(item);
    const stateLabel = stateKey === "draft" ? t("Draft") : stateKey === "closed" ? t("Closed") : stateKey === "merged" ? t("Merged") : t("Open");
    return (
      <View
        class={"flex-row items-start gap-2 rounded-md px-3 py-2.5 " + (isSel || isHover ? "bg-accent" : "hover:bg-accent/60")}
        onMouseEnter={() => hoverKey.set(key)}
        onMouseLeave={() => hoverKey.set(null)}
        onPress={() => selectItem(item)}
      >
        <PrGlyph item={item} />
        <View class="flex-1 min-w-0">
          <View class="flex-row items-center gap-1.5">
            <Text class="font-mono text-xs tabular-nums text-muted-foreground shrink-0">
              {"#" + String(item.number)}
            </Text>
            <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
              {item.title}
            </Text>
            <View class="flex-row items-center gap-1 shrink-0">
              {item.checksState ? (
                <View
                  tooltip={
                    item.checksState === "passing"
                      ? t("All checks have passed")
                      : item.checksState === "failing"
                        ? t("Some checks were not successful")
                        : t("Some checks haven't completed yet")
                  }
                >
                  <ChecksGlyph state={item.checksState} />
                </View>
              ) : null}
              {item.reviewDecision ? (
                <View
                  tooltip={
                    item.reviewDecision === "approved"
                      ? t("Approved")
                      : item.reviewDecision === "changes-requested"
                        ? t("Changes requested")
                        : t("Review required")
                  }
                >
                  <ReviewGlyph decision={item.reviewDecision} />
                </View>
              ) : null}
            </View>
            <View class="flex-row items-center gap-1 shrink-0" tooltip={stateLabel}>
              <DiffStat additions={item.additions} deletions={item.deletions} />
            </View>
          </View>
          <View class="flex-row items-center gap-1.5 overflow-hidden" style={{ marginTop: 2 }}>
            <ActorAvatar login={item.authorLogin} />
            <Text class="text-[11px] text-muted-foreground shrink-0" style={{ numberOfLines: 1, maxWidth: 160 }}>
              {item.authorLogin}
            </Text>
            <Text class="text-[11px] text-muted-foreground" style={{ numberOfLines: 1 }}>
              {item.repository}
            </Text>
            <RowLabels labels={item.labels} />
            <View class="flex-1" />
            <Text class="text-[11px] text-muted-foreground tabular-nums shrink-0">
              {relativeTime(item.updatedAt)}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  const detailPanel = () => {
    const item = selected();
    if (!item || !detailVisible()) return null;
    const d = detail();
    const stateKey = prStateOf(item);
    const tab = detailTab();
    const tabBtn = (value: PrDetailTab, label: string) => (
      <Button
        class={
          "h-6 px-2.5 items-center justify-center rounded-md " +
          (tab === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/55 hover:text-foreground")
        }
        accessibilityLabel={label}
        onPress={() => (value === "code" ? openCodeTab(item) : detailTab.set(value))}
      >
        <Text class={"text-xs " + (tab === value ? "text-foreground" : "text-muted-foreground")}>{label}</Text>
      </Button>
    );
    const checkIcon = (status: string) => {
      const dark = schemeNow() === "dark";
      if (status === "success") return <Icon name="circle-check" size={14} color={dark ? "#6ee7b7" : "#059669"} />;
      if (status === "failure") return <Icon name="circle-x" size={14} color={dark ? "#f87171" : "#dc2626"} />;
      if (status === "cancelled") return <Icon name="octagon-x" size={14} color="#a1a1aa" />;
      if (status === "skipped") return <Icon name="circle-slash" size={14} color="#a1a1aa" />;
      return <Icon name="circle-dot" size={14} color={dark ? "#fbbf24" : "#d97706"} />;
    };
    const checkLabel = (status: string) =>
      status === "success"
        ? t("Passed")
        : status === "failure"
          ? t("Failed")
          : status === "pending"
            ? t("Running")
            : status === "action-required"
              ? t("Awaiting action")
              : status === "cancelled"
                ? t("Cancelled")
                : t("Skipped");
    const checksSummaryText = (checks: PullRequestDetailCheck[]): string | null => {
      const summary = pullRequestChecksSummary(checks);
      if (!summary) return null;
      if (
        summary.failing === 0 &&
        summary.pending === 0 &&
        summary.actionRequired === 0
      ) {
        return t("All checks have passed");
      }
      const counts = t("%{passed} of %{total} checks passed", {
        passed: String(summary.passed),
        total: String(summary.total),
      });
      const failing =
        summary.failing === 0
          ? ""
          : summary.failing === 1
            ? " · " + t("1 failing")
            : " · " + t("%{count} failing", { count: String(summary.failing) });
      return counts + failing;
    };
    const summaryView = () =>
      detailLoading() ? (
        <Text class="text-sm text-muted-foreground">{t("Loading...")}</Text>
      ) : d ? (
        <View class="flex-col gap-4">
          <View class="flex-col gap-1.5">
            <MetaRow icon="user-round" label={t("Author")}>
              <ActorAvatar login={d.authorLogin} size={16} />
              <Text class="text-xs text-foreground">{d.authorLogin}</Text>
              <Text class="text-xs text-muted-foreground">{relativeTime(d.updatedAt)}</Text>
            </MetaRow>
            <MetaRow icon="users" label={t("Reviewers")}>
              {d.reviewDecision ? (
                <View class="flex-row items-center gap-1.5">
                  <ReviewGlyph decision={d.reviewDecision} />
                  <Text class="text-xs text-foreground">
                    {d.reviewDecision === "approved"
                      ? t("Approved")
                      : d.reviewDecision === "changes-requested"
                        ? t("Changes requested")
                        : t("Review required")}
                  </Text>
                </View>
              ) : (
                <Text class="text-xs text-muted-foreground">{t("None")}</Text>
              )}
            </MetaRow>
            <MetaRow icon="tag" label={t("Labels")}>
              {d.labels.length ? (
                d.labels.map((l) => <LabelChip label={l} />)
              ) : (
                <Text class="text-xs text-muted-foreground">{t("None")}</Text>
              )}
            </MetaRow>
            <MetaRow icon="git-branch" label={t("Branches")}>
              <Text class="font-mono text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
                {d.headRefName}
              </Text>
              <Text class="text-[11px] text-muted-foreground">→</Text>
              <Text class="font-mono text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
                {d.baseRefName}
              </Text>
              <DiffStat additions={d.additions} deletions={d.deletions} />
            </MetaRow>
          </View>
          <View class="flex-row flex-wrap gap-2">
            <Button
              class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Approve")}
              disabled={actionBusy() || d.state !== "open"}
              onPress={() => void runAction("approve")}
            >
              <Icon name="user-check" size={14} />
              <Text class="text-sm text-foreground">{t("Approve")}</Text>
            </Button>
            <Button
              class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Request changes")}
              disabled={actionBusy() || d.state !== "open"}
              onPress={() => void runAction("request-changes")}
            >
              <Icon name="user-round-x" size={14} />
              <Text class="text-sm text-foreground">{t("Request changes")}</Text>
            </Button>
            {/* Original merge goes through a merge-method menu. */}
            <Menu
              trigger={
                <View
                  class={
                    "h-8 px-3 flex-row items-center gap-1.5 rounded-md bg-primary" +
                    (actionBusy() || d.state !== "open" || d.isDraft ? " opacity-50" : "")
                  }
                  style={
                    actionBusy() || d.state !== "open" || d.isDraft
                      ? { pointerEvents: "none" }
                      : undefined
                  }
                  accessibilityLabel={t("Merge")}
                >
                  <Text class="text-sm font-medium text-primary-foreground">{t("Merge")}</Text>
                  <Icon name="chevron-down" size={13} color={token("primary-foreground")} />
                </View>
              }
              popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-lg"
            >
              {d.autoMerge ? (
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                  onSelect={() => void runAction("disable-auto-merge")}
                >
                  <Text class="flex-1">{t("Disable auto-merge")}</Text>
                  <Text class="text-xs text-muted-foreground">{d.autoMerge}</Text>
                </MenuItem>
              ) : (
                <MenuItem
                  class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                  onSelect={() =>
                    autoMergeConfirm()
                      ? void runAction("auto-merge")
                      : autoMergeConfirm.set(true)
                  }
                >
                  <Text>
                    {autoMergeConfirm()
                      ? t("Confirm auto-merge?")
                      : t("Enable auto-merge")}
                  </Text>
                </MenuItem>
              )}
              <MenuSeparator class="my-1 h-px bg-border" />
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                onSelect={() => void runAction("merge", "merge")}
              >
                <Text>{t("Merge")}</Text>
              </MenuItem>
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                onSelect={() => void runAction("merge", "squash")}
              >
                <Text>{t("Squash and merge")}</Text>
              </MenuItem>
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                onSelect={() => void runAction("merge", "rebase")}
              >
                <Text>{t("Rebase and merge")}</Text>
              </MenuItem>
            </Menu>
          </View>
          {d.autoMerge ? (
            <Text class="text-xs text-muted-foreground">
              {t("Auto-merge is on (%{method}).", { method: d.autoMerge })}
            </Text>
          ) : null}
          {actionNote() ? <Text class="text-xs text-muted-foreground">{actionNote()}</Text> : null}
          <DetailSection title={t("Description")}>
            {d.body.trim() ? (
              <MarkdownBody text={d.body} />
            ) : (
              <MarkdownBody text={"_No description provided._"} />
            )}
          </DetailSection>
          <DetailSection title={t("Checks")}>
            {checksSummaryText(d.checks) ? (
              <Text class="text-xs text-muted-foreground">
                {checksSummaryText(d.checks)}
              </Text>
            ) : null}
            {d.checks.length ? (
              <View class="flex-col gap-1">
                {d.checks.map((c) => (
                  <View
                    class="flex-row items-center gap-2 rounded-md px-2 py-2 hover:bg-accent/60"
                    accessibilityLabel={c.name}
                    onPress={
                      c.detailsUrl
                        ? () => void openExternalUrl(c.detailsUrl!)
                        : undefined
                    }
                    tooltip={c.detailsUrl ? t("Open check details") : undefined}
                  >
                    {checkIcon(c.status)}
                    <Text class="flex-1 text-xs leading-5 text-foreground" style={{ numberOfLines: 1 }}>
                      {c.name}
                    </Text>
                    <Text class="text-xs text-muted-foreground shrink-0">{checkLabel(c.status)}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text class="text-xs text-muted-foreground">{t("No checks reported.")}</Text>
            )}
            {props.onFixChecks && fixChecksPrompt(d, item.number) ? (
              <Button
                class="mt-2 h-8 self-start px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Fix failing checks")}
                onPress={() =>
                  props.onFixChecks?.(
                    item.projectId,
                    fixChecksPrompt(d, item.number) ?? "",
                  )
                }
              >
                <Icon name="wrench" size={13} />
                <Text class="text-sm text-foreground">{t("Fix failing checks")}</Text>
              </Button>
            ) : null}
          </DetailSection>
        </View>
      ) : (
        <Text class="text-sm text-muted-foreground">{t("Could not load pull requests.")}</Text>
      );
    const timelineView = () => {
      if (detailLoading()) return <Text class="text-sm text-muted-foreground">{t("Loading...")}</Text>;
      if (!d) return <Text class="text-sm text-muted-foreground">{t("Could not load pull requests.")}</Text>;
      type Entry =
        | { kind: "comment"; at: string; authorLogin: string; body: string }
        | { kind: "review"; at: string; authorLogin: string; body: string; state: string };
      const entries: Entry[] = [
        ...d.comments.map((c): Entry => ({ kind: "comment", at: c.createdAt, authorLogin: c.authorLogin, body: c.body })),
        ...d.reviews.map((r): Entry => ({ kind: "review", at: r.submittedAt, authorLogin: r.authorLogin, body: r.body, state: r.state })),
      ].sort((a, b) => (toSortableTs(a.at) ?? 0) - (toSortableTs(b.at) ?? 0));
      return (
        <View class="flex-col gap-4">
          {entries.length ? (
            entries.map((e) => (
              <View class="flex-col gap-2 rounded-lg border border-border/60 p-3">
                <View class="flex-row items-center gap-1.5">
                  <ActorAvatar login={e.authorLogin} />
                  <Text class="text-xs font-medium text-foreground">{e.authorLogin}</Text>
                  {e.kind === "review" ? (
                    <Text class="text-[10px] text-muted-foreground">
                      {e.state === "APPROVED"
                        ? t("Approved")
                        : e.state === "CHANGES_REQUESTED"
                          ? t("Changes requested")
                          : e.state === "COMMENTED"
                            ? t("Commented")
                            : e.state}
                    </Text>
                  ) : null}
                  <Text class="text-[11px] text-muted-foreground">{relativeTime(e.at)}</Text>
                </View>
                {e.body ? <MarkdownBody text={e.body} /> : null}
              </View>
            ))
          ) : (
            <Text class="text-sm text-muted-foreground">{t("Nothing has happened here yet.")}</Text>
          )}
          <View class="flex-col gap-2">
            <Input
              value={commentDraft()}
              onChange={(ev) => commentDraft.set(ev.value)}
              multiline
              submitBehavior="newline"
              accessibilityLabel={t("Comment")}
              placeholder={t("Leave a comment")}
              class="min-h-16 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-foreground"
            />
            <View class="flex-row justify-end">
              <Button
                class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                accessibilityLabel={t("Comment")}
                disabled={actionBusy() || !commentDraft().trim()}
                onPress={() => void postComment()}
              >
                <Text class="text-xs font-medium text-primary-foreground">{t("Comment")}</Text>
              </Button>
            </View>
            {actionNote() ? <Text class="text-xs text-muted-foreground">{actionNote()}</Text> : null}
          </View>
        </View>
      );
    };
    return (
      <View class="w-[560px] shrink-0 border-l border-border flex-col bg-background">
        <View class="flex-row items-center gap-2 px-4 h-12 border-b border-border shrink-0">
          <Icon name={prStateIcon(stateKey)} size={16} color={prStateColor(stateKey)} />
          <Text class="text-sm text-muted-foreground font-mono">{"#" + String(item.number)}</Text>
          <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
            {item.title}
          </Text>
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
            accessibilityLabel={t("Close")}
            onPress={() => selected.set(null)}
          >
            <Icon name="x" size={16} />
          </Button>
        </View>
        <View class="flex-row items-center gap-2 border-t border-border/60 px-4 py-2 shrink-0">
          <View class="flex-row gap-[2px] rounded-lg bg-input/40 p-[2px]">
            {tabBtn("summary", t("Summary"))}
            {tabBtn("timeline", t("Timeline"))}
            {tabBtn("code", t("Code"))}
          </View>
        </View>
        {tab === "code" ? (
          diffSlice() === null ? (
            <View class="flex-1 items-center justify-center">
              <Text class="text-sm text-muted-foreground">{t("Loading...")}</Text>
            </View>
          ) : diffSlice()?.patch ? (
            <View class="flex-col flex-1 min-h-0">
              <DiffView patch={diffSlice()!.patch} layout="unified" class="flex-1" />
              {diffSlice()?.nextCursor ? (
                <View class="flex-row items-center gap-2 px-3 py-2 border-t border-border/60 shrink-0">
                  <Button
                    class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                    disabled={diffLoadingMore()}
                    onPress={loadMoreDiff}
                  >
                    <Text class="text-sm">{diffLoadingMore() ? t("Loading...") : t("Load more")}</Text>
                  </Button>
                  {diffSlice()?.omittedFileStats?.length ? (
                    <Text class="text-xs text-muted-foreground">
                      {t("%{count} file(s) omitted from this diff", {
                        count: String(diffSlice()!.omittedFileStats!.length),
                      })}
                    </Text>
                  ) : null}
                </View>
              ) : diffSlice()?.omittedFileStats?.length ? (
                <View class="px-3 py-2 border-t border-border/60 shrink-0">
                  <Text class="text-xs text-muted-foreground">
                    {t("%{count} file(s) omitted from this diff", {
                      count: String(diffSlice()!.omittedFileStats!.length),
                    })}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View class="flex-1 items-center justify-center">
              <Text class="text-sm text-muted-foreground">{t("Nothing has happened here yet.")}</Text>
            </View>
          )
        ) : (
          <Scroll class="flex-1">
            <View class="flex-col gap-4 px-5 py-4">
              {tab === "summary" ? summaryView() : timelineView()}
            </View>
          </Scroll>
        )}
        <View class="flex-row items-center gap-2 px-5 py-3 border-t border-border shrink-0">
          <Button
            class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Open in browser")}
            onPress={() => void openExternalUrl(item.url)}
          >
            <Icon name="external-link" size={14} />
            <Text class="text-sm text-foreground">{t("Open in browser")}</Text>
          </Button>
        </View>
      </View>
    );
  };

  const sortMenu = () => (
    <Menu
      trigger={
        <View class={TOOLBAR_BTN}>
          <Icon name="arrow-down-up" size={16} />
          <Text class={TOOLBAR_TEXT}>{t("Sort")}</Text>
          <Icon name="chevron-down" size={14} />
        </View>
      }
      popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-lg"
    >
      {PR_SORT_OPTIONS.map((o) => (
        <MenuCheckRow
          checked={prefs().sort === o.value}
          label={t(o.label)}
          icon={o.icon}
          onSelect={() => savePrefs({ sort: o.value })}
        />
      ))}
    </Menu>
  );

  const filterCountNow = () => filterCount();
  /** One Filters group as the original's submenu: group, icon and the
   * current choice on the trigger, the choices inside. */
  const filterSubmenu = (
    label: string,
    icon: string,
    current: string,
    rows: JSX.Element[],
  ) => (
    <Submenu
      trigger={
        <View class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent">
          <Icon name={icon} size={16} />
          <Text class="flex-1" style={{ numberOfLines: 1 }}>
            {label}
          </Text>
          <Text
            class="text-xs text-muted-foreground"
            style={{ maxWidth: 128, numberOfLines: 1 }}
          >
            {current}
          </Text>
          <Icon name="chevron-right" size={13} color={token("muted-foreground")} />
        </View>
      }
      back={
        <View class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground">
          <Icon name="undo-2" size={14} />
          <Text>{t("Back")}</Text>
        </View>
      }
    >
      {rows}
    </Submenu>
  );

  const filtersMenu = () => {
    const p = prefs();
    const f = facets();
    const stateOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("All"), icon: "layers" },
      { value: "open", label: t("Open"), icon: "git-pull-request-arrow" },
      { value: "closed", label: t("Closed"), icon: "git-pull-request-closed" },
      { value: "merged", label: t("Merged"), icon: "git-merge" },
    ];
    const involvementOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("All"), icon: "layers" },
      { value: "reviewing", label: t("Reviewing"), icon: "eye" },
      { value: "authored", label: t("Authored"), icon: "pen-line" },
    ];
    const draftOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("All"), icon: "layers" },
      { value: "only", label: t("Drafts only"), icon: "git-pull-request-draft" },
      { value: "hide", label: t("Hide drafts"), icon: "eye-off" },
    ];
    const reviewOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("All"), icon: "layers" },
      { value: "approved", label: t("Approved"), icon: "circle-check" },
      { value: "changes-requested", label: t("Changes requested"), icon: "circle-x" },
      { value: "review-required", label: t("Review required"), icon: "circle-dashed" },
      { value: "none", label: t("No reviews"), icon: "circle-slash" },
    ];
    const checksOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("All"), icon: "layers" },
      { value: "passing", label: t("Passing"), icon: "circle-check" },
      { value: "failing", label: t("Failing"), icon: "circle-x" },
    ];
    return (
      <Menu
        trigger={
          <View class={TOOLBAR_BTN}>
            <Icon name="list-filter" size={16} />
            <Text class={TOOLBAR_TEXT}>{t("Filters")}</Text>
            {filterCountNow() > 0 ? (
              <View class="rounded-full bg-muted px-1.5">
                <Text class="text-xs text-muted-foreground tabular-nums">{String(filterCountNow())}</Text>
              </View>
            ) : null}
          </View>
        }
        popupClass="min-w-60 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        {/* Original PullRequestListFilters: each group is a submenu whose
            trigger shows the group and its current choice. */}
        {filterSubmenu(
          t("State"),
          stateOpts.find((o) => o.value === p.state)?.icon ?? "circle",
          stateOpts.find((o) => o.value === p.state)?.label ?? t("Open"),
          stateOpts.map((o) => (
            <MenuCheckRow
              checked={p.state === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => {
                savePrefs({ state: o.value });
                void load(false);
              }}
            />
          )),
        )}
        {filterSubmenu(
          t("Involvement"),
          involvementOpts.find((o) => o.value === p.involvement)?.icon ?? "users",
          involvementOpts.find((o) => o.value === p.involvement)?.label ?? t("All"),
          involvementOpts.map((o) => (
            <MenuCheckRow
              checked={p.involvement === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => savePrefs({ involvement: o.value })}
            />
          )),
        )}
        {filterSubmenu(
          t("Author"),
          "user-round",
          p.author ?? t("Anyone"),
          [
            <MenuCheckRow
              checked={!p.author}
              label={t("All authors")}
              icon="users"
              onSelect={() => savePrefs({ author: undefined })}
            />,
            ...f.authors.map(([login]) => (
              <MenuCheckRow
                checked={p.author === login}
                label={login}
                onSelect={() => savePrefs({ author: login })}
              />
            )),
          ],
        )}
        {f.labels.length
          ? filterSubmenu(
              t("Labels"),
              "tag",
              p.labels.length ? p.labels.join(", ") : t("None"),
              f.labels.map((l) => {
                const on = p.labels.map((x) => x.toLowerCase()).includes(l.name.toLowerCase());
                return (
                  <MenuCheckRow
                    checked={on}
                    label={l.name}
                    icon="tag"
                    onSelect={() =>
                      savePrefs({
                        labels: on
                          ? p.labels.filter((x) => x.toLowerCase() !== l.name.toLowerCase())
                          : [...p.labels, l.name].slice(0, 10),
                      })
                    }
                  />
                );
              }),
            )
          : null}
        {filterSubmenu(
          t("Draft"),
          "file-text",
          draftOpts.find((o) => o.value === (p.draft ?? "all"))?.label ?? t("All"),
          draftOpts.map((o) => (
            <MenuCheckRow
              checked={(p.draft ?? "all") === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => savePrefs({ draft: o.value === "all" ? undefined : o.value })}
            />
          )),
        )}
        {filterSubmenu(
          t("Review"),
          "eye",
          reviewOpts.find((o) => o.value === (p.review ?? "all"))?.label ?? t("All"),
          reviewOpts.map((o) => (
            <MenuCheckRow
              checked={(p.review ?? "all") === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => savePrefs({ review: o.value === "all" ? undefined : o.value })}
            />
          )),
        )}
        {filterSubmenu(
          t("Checks"),
          "circle-check",
          checksOpts.find((o) => o.value === (p.checks ?? "all"))?.label ?? t("All"),
          checksOpts.map((o) => (
            <MenuCheckRow
              checked={(p.checks ?? "all") === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => savePrefs({ checks: o.value === "all" ? undefined : o.value })}
            />
          )),
        )}
        {filterSubmenu(
          t("Project"),
          "folder-git-2",
          props.projects.find((x) => x.id === p.projectId)?.title ?? t("All projects"),
          [
            <MenuCheckRow
              checked={!p.projectId}
              label={t("All projects")}
              icon="layers"
              onSelect={() => {
                savePrefs({ projectId: undefined });
                void load(false);
              }}
            />,
            ...props.projects.map((pr) => (
              <MenuCheckRow
                checked={p.projectId === pr.id}
                label={pr.title}
                icon="folder-git-2"
                onSelect={() => {
                  savePrefs({ projectId: pr.id });
                  void load(false);
                }}
              />
            )),
          ],
        )}
      </Menu>
    );
  };

  const hostMenu = () => {
    const hosts = [...new Set(items().map((i) => i.host))];
    const p = prefs();
    return (
      <Menu
        trigger={
          <View class={TOOLBAR_BTN}>
            <Icon name="plug" size={16} />
            <Text class={TOOLBAR_TEXT}>{p.host ?? t("All")}</Text>
            <Icon name="chevron-down" size={14} />
          </View>
        }
        popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        <MenuCheckRow
          checked={!p.host}
          label={t("All")}
          icon="plug"
          onSelect={() => savePrefs({ host: undefined })}
        />
        {hosts.map((h) => (
          <MenuCheckRow
            checked={p.host === h}
            label={h}
            icon="github"
            onSelect={() => savePrefs({ host: h })}
          />
        ))}
      </Menu>
    );
  };

  const compactMenu = (
    label: string,
    value: string,
    options: { value: string; label: string; icon: string }[],
    onChange: (v: string) => void,
  ) => {
    const current = options.find((o) => o.value === value) ?? options[0];
    return (
      <Menu
        trigger={
          <View class="flex-row items-center gap-1 rounded-md px-2 py-1 hover:bg-accent shrink-0">
            <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
              {current.label}
            </Text>
            <Icon name="chevron-down" size={14} />
          </View>
        }
        popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        {options.map((o) => (
          <MenuCheckRow checked={value === o.value} label={o.label} icon={o.icon} onSelect={() => onChange(o.value)} />
        ))}
      </Menu>
    );
  };

  const skeletonRows = () => (
    <View class="flex-col gap-2 py-2">
      {[0, 1, 2, 3, 4].map(() => (
        <View class="flex-col gap-2 px-3 py-2">
          <View class="h-4 rounded bg-muted" style={{ width: "55%" }} />
          <View class="h-3 rounded bg-muted" style={{ width: "35%" }} />
        </View>
      ))}
    </View>
  );

  const emptyState = () => {
    const p = prefs();
    const q = parseQueryLabels(p.q).text.trim();
    if (!props.projects.length) {
      return (
        <View class="items-center justify-center py-16 px-6">
          <View class="flex-col items-center gap-4 max-w-[420px]">
            <Icon name="git-pull-request-arrow" size={40} color="#a1a1aa" />
            <View class="flex-col items-center gap-1.5">
              <Text class="text-base font-semibold text-foreground text-center">{t("No projects in this workspace")}</Text>
              <Text class="text-sm text-muted-foreground text-center">
                {t("Add a project, and the pull requests from its repository appear here.")}
              </Text>
            </View>
            <Button
              class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
              accessibilityLabel={t("Add project")}
              onPress={props.onAddProject}
            >
              <Icon name="plus" size={14} />
              <Text class="text-sm text-foreground">{t("Add project")}</Text>
            </Button>
          </View>
        </View>
      );
    }
    if (q) {
      return (
        <View class="items-center justify-center py-16 px-6">
          <View class="flex-col items-center gap-4 max-w-[460px]">
            <Icon name="git-pull-request-arrow" size={40} color="#a1a1aa" />
            <View class="flex-col items-center gap-1.5">
              <Text class="text-base font-semibold text-foreground text-center">
                {t("Nothing matches “%{query}”", { query: q.length > 48 ? q.slice(0, 48) + "…" : q })}
              </Text>
              <Text class="text-sm text-muted-foreground text-center">
                {t("The hosts were searched for it. Try fewer words, or search by number, author or branch.")}
              </Text>
            </View>
            <View class="flex-row gap-2">
              <Button
                class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Clear search")}
                onPress={() => savePrefs({ q: "" })}
              >
                <Icon name="search" size={14} />
                <Text class="text-sm text-foreground">{t("Clear search")}</Text>
              </Button>
              <Button
                class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Check again")}
                disabled={loading()}
                onPress={() => void load(false)}
              >
                <Icon name="refresh-cw" size={14} />
                <Text class="text-sm text-foreground">{loading() ? t("Checking...") : t("Check again")}</Text>
              </Button>
            </View>
          </View>
        </View>
      );
    }
    const filtered = hasActiveFilters();
    return (
      <View class="items-center justify-center py-16 px-6">
        <View class="flex-col items-center gap-4 max-w-[460px]">
          <Icon name="git-pull-request-arrow" size={40} color="#a1a1aa" />
          <View class="flex-col items-center gap-1.5">
            <Text class="text-base font-semibold text-foreground text-center">
              {filtered ? t("Nothing under these filters") : t("No pull requests")}
            </Text>
            <Text class="text-sm text-muted-foreground text-center">
              {filtered
                ? t("Widen the state, involvement or project filter to see more.")
                : t("Pull requests from every project in this workspace appear here.")}
            </Text>
          </View>
          <Button
            class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Check again")}
            disabled={loading()}
            onPress={() => void load(false)}
          >
            <Icon name="refresh-cw" size={14} />
            <Text class="text-sm text-foreground">{loading() ? t("Checking...") : t("Check again")}</Text>
          </Button>
        </View>
      </View>
    );
  };

  const groups = () => filteredGroups();

  return (
    <View class="flex-row flex-1 min-w-0 bg-background">
      <View class="flex-col flex-1 min-w-0">
        {condensed() ? (
          <View class="flex-row items-center gap-1.5 h-12 border-b border-border px-5 shrink-0">
            <Text class="text-sm font-medium text-foreground shrink-0">{t("Pull requests")}</Text>
            <Text class="text-sm text-muted-foreground shrink-0">/</Text>
            {compactMenu(
              t("State"),
              prefs().state,
              [
                { value: "all", label: t("All"), icon: "layers" },
                { value: "open", label: t("Open"), icon: "git-pull-request-arrow" },
                { value: "closed", label: t("Closed"), icon: "git-pull-request-closed" },
                { value: "merged", label: t("Merged"), icon: "git-merge" },
              ],
              (v) => {
                savePrefs({ state: v });
                void load(false);
              },
            )}
            {compactMenu(
              t("Involvement"),
              prefs().involvement,
              [
                { value: "all", label: t("All"), icon: "layers" },
                { value: "reviewing", label: t("Reviewing"), icon: "eye" },
                { value: "authored", label: t("Authored"), icon: "pen-line" },
              ],
              (v) => savePrefs({ involvement: v }),
            )}
            <View class="flex-1" />
            {searchOpen() || prefs().q ? (
              <SearchInput
                value={prefs().q}
                placeholder={t("Search pull requests, or label:bug")}
                label={t("Search pull requests")}
                onChange={(v) => savePrefs({ q: v })}
                widthClass="w-56 shrink-0"
              />
            ) : (
              <Button
                class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
                accessibilityLabel={t("Search pull requests")}
                onPress={() => searchOpen.set(true)}
              >
                <Icon name="search" size={16} />
              </Button>
            )}
            <Button
              class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
              accessibilityLabel={t("Refresh pull requests")}
              disabled={loading()}
              onPress={() => void load(false)}
            >
              <Icon name="refresh-cw" size={16} />
            </Button>
            <PanelToggle
              visible={detailVisible()}
              enabled={selected() !== null}
              selectFirstLabel={t("Select a pull request first")}
              onToggle={() => detailVisible.set(!detailVisible())}
            />
          </View>
        ) : (
          <View class="flex-row items-center h-12 border-b border-border px-5 shrink-0">
            <Text class="text-sm font-medium text-foreground">{t("Pull requests")}</Text>
            <View class="flex-1" />
            <PanelToggle
              visible={detailVisible()}
              enabled={selected() !== null}
              selectFirstLabel={t("Select a pull request first")}
              onToggle={() => detailVisible.set(!detailVisible())}
            />
          </View>
        )}
        <Scroll
          class="flex-1"
          onScroll={(e) => {
            const next = e.offset.y > 56;
            if (next !== condensed()) condensed.set(next);
          }}
        >
          <View class="w-full items-center px-6">
            <View class="w-full max-w-[1152px] flex-col gap-4 pt-6 pb-12">
              <View class="flex-row flex-wrap items-center gap-2">
                <SearchInput
                  value={prefs().q}
                  placeholder={t("Search pull requests, or label:bug")}
                  label={t("Search pull requests")}
                  onChange={(v) => savePrefs({ q: v })}
                />
                {sortMenu()}
                {filtersMenu()}
                <SavedViewsMenu
                  storageKey={PR_VIEWS_KEY}
                  current={normalizePrPrefs(prefs()) as unknown as Record<string, unknown>}
                  suggestedName={prefs().involvement === "reviewing" ? t("PRs Requesting My Review") : ""}
                  viewTitle={t("Save PR view")}
                  renameTitle={t("Rename PR view")}
                  description={t("Save your search, filters, and sort order on this device.")}
                  placeholder={t("PRs Requesting My Review")}
                  onApply={(p) => {
                    prefs.set(normalizePrPrefs(p as Partial<PrPrefs>));
                    void Storage.setItem(PR_PREFS_KEY, JSON.stringify(prefs())).catch(() => {});
                    void load(false);
                  }}
                />
                {hostMenu()}
                <Button
                  class="size-9 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                  accessibilityLabel={t("Refresh pull requests")}
                  disabled={loading()}
                  onPress={() => void load(false)}
                >
                  <Icon name="refresh-cw" size={16} />
                </Button>
              </View>
              {loading() && !items().length ? (
                skeletonRows()
              ) : errors().length && errors().length >= props.projects.length && props.projects.length > 0 ? (
                <UnavailableState
                  title={t("Could not load pull requests")}
                  error={errors()[0].projectTitle + ": " + errors()[0].message}
                  onRetry={() => void load(false)}
                />
              ) : groups().length ? (
                <View class="flex-col gap-3">
                  {errors().length ? (
                    <View class="flex-col gap-1">
                      {errors().map((e) => (
                        <Text class="px-3 text-[11px]" style={{ color: schemeNow() === "dark" ? "#f87171" : "#b91c1c" }}>
                          {e.projectTitle + ": " + e.message}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                  {groups().map((g) => (
                    <View class="flex-col gap-[2px]">
                      {g.label ? <GroupHeader icon={g.icon} label={g.label} count={g.entries.length} /> : null}
                      {g.entries.map((item) => prRow(item))}
                    </View>
                  ))}
                  {hasNext() ? (
                    <View class="flex-row justify-center pt-2">
                      <Button
                        class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Load more pull requests")}
                        disabled={loadingMore()}
                        onPress={() => void load(true)}
                      >
                        <Text class="text-sm text-muted-foreground">
                          {loadingMore() ? t("Loading...") : t("Load more pull requests")}
                        </Text>
                      </Button>
                    </View>
                  ) : null}
                </View>
              ) : (
                emptyState()
              )}
            </View>
          </View>
        </Scroll>
      </View>
      {selected() ? detailPanel() : null}
    </View>
  );
}

interface IssuePrefs {
  status: string;
  who: string;
  order: string;
  q: string;
  labels: string[];
  assignee?: string;
  hideProjects: string[];
  host?: string;
}

const ISSUE_PREFS_KEY = "t1code-nsh.issues-prefs.v1";
const ISSUE_VIEWS_KEY = "t1code-nsh.issues-saved-views.v1";

function normalizeIssuePrefs(p: Partial<IssuePrefs>): IssuePrefs {
  return {
    status: p.status === "closed" || p.status === "all" ? p.status : "open",
    who:
      p.who === "assigned" || p.who === "authored" || p.who === "mentioned" ? p.who : "all",
    order: p.order === "created" ? "created" : "updated",
    q: typeof p.q === "string" ? p.q : "",
    labels: Array.isArray(p.labels) ? p.labels.filter((x): x is string => typeof x === "string") : [],
    assignee: typeof p.assignee === "string" && p.assignee ? p.assignee : undefined,
    hideProjects: Array.isArray(p.hideProjects)
      ? p.hideProjects.filter((x): x is string => typeof x === "string")
      : [],
    host: typeof p.host === "string" && p.host ? p.host : undefined,
  };
}

function issueGlyphOf(item: IssueListItem): { icon: string; color: string } {
  const dark = schemeNow() === "dark";
  if (item.state === "open") return { icon: "circle-dot", color: dark ? "#6ee7b7" : "#059669" };
  if (item.closeReason === "COMPLETED" || item.closeReason === null) {
    return { icon: "circle-check", color: dark ? "#c4b5fd" : "#7c3aed" };
  }
  return { icon: "circle-slash", color: dark ? "#a1a1aa" : "#71717a" };
}

export function IssuesPage(props: {
  projects: GitHubProjectRef[];
  environments: GhEnvInput[];
  onAddProject: () => void;
}) {
  const prefs = signal<IssuePrefs>(normalizeIssuePrefs({}));
  const items = signal<IssueListItem[]>([]);
  const errors = signal<{ projectId: string; projectTitle: string; message: string }[]>([]);
  const viewer = signal<string | null>(null);
  const loading = signal(true);
  const loadingMore = signal(false);
  const cursors = signal<Record<string, string | null>>({});
  const hasNext = signal(false);
  const selected = signal<IssueListItem | null>(null);
  const hoverKey = signal<string | null>(null);
  const detailVisible = signal(true);
  const detail = signal<IssueDetail | null>(null);
  const detailLoading = signal(false);
  const commentDraft = signal("");
  const actionBusy = signal(false);
  const actionNote = signal("");

  const savePrefs = (patch: Partial<IssuePrefs>) => {
    const next = normalizeIssuePrefs({ ...prefs(), ...patch });
    prefs.set(next);
    void Storage.setItem(ISSUE_PREFS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const envFor = (projectId: string): GhEnvInput | null => {
    const project = props.projects.find((p) => p.id === projectId);
    return project ? envForProject(project, props.environments) : null;
  };

  const load = async (append: boolean) => {
    if (append) loadingMore.set(true);
    else loading.set(true);
    const p = prefs();
    const parsed = parseQueryLabels(p.q);
    const searchParts: string[] = [];
    if (p.who === "mentioned" && viewer()) searchParts.push("mentions:" + viewer());
    if (parsed.text) searchParts.push(parsed.text);
    const search = searchParts.join(" ");
    const cur = append ? cursors() : {};
    const settled = await Promise.allSettled(
      props.projects.map(async (project) => {
        const page = await listIssuesPage(project, envForProject(project, props.environments), p.status, append ? cur[project.id] ?? null : null, search);
        return { project, page };
      }),
    );
    const nextCursors: Record<string, string | null> = { ...cur };
    let anyNext = false;
    const fetched: IssueListItem[] = [];
    const errs: { projectId: string; projectTitle: string; message: string }[] = [];
    settled.forEach((r, i) => {
      if (r.status === "fulfilled") {
        fetched.push(...r.value.page.items);
        nextCursors[r.value.project.id] = r.value.page.endCursor;
        if (r.value.page.hasNextPage) anyNext = true;
      } else {
        errs.push({ projectId: props.projects[i].id, projectTitle: props.projects[i].title, message: t("This tracker cannot be read right now.") });
      }
    });
    if (!append) {
      items.set(fetched);
      errors.set(errs);
    } else {
      const seen = new Set(items().map((x) => x.envId + ":" + x.repository + "#" + String(x.number)));
      items.set([...items(), ...fetched.filter((x) => !seen.has(x.envId + ":" + x.repository + "#" + String(x.number)))]);
      if (errs.length) errors.set(errs);
    }
    cursors.set(nextCursors);
    hasNext.set(anyNext);
    if (!append && props.projects[0]) {
      viewer.set(await fetchGhViewerLogin(envForProject(props.projects[0], props.environments)));
    }
    loading.set(false);
    loadingMore.set(false);
  };

  void (async () => {
    try {
      const raw = await Storage.getItem(ISSUE_PREFS_KEY);
      if (raw) prefs.set(normalizeIssuePrefs(JSON.parse(raw) as Partial<IssuePrefs>));
    } catch {}
    await load(false);
  })();

  const reloadDetail = (item: IssueListItem) => {
    detailLoading.set(true);
    detail.set(null);
    void fetchIssueDetail(item.repository, item.number, envFor(item.projectId), props.projects.find((p) => p.id === item.projectId)?.path).then((d) => {
      detail.set(d);
      detailLoading.set(false);
    });
  };

  const selectItem = (item: IssueListItem) => {
    selected.set(item);
    detailVisible.set(true);
    actionNote.set("");
    reloadDetail(item);
  };

  const postComment = async () => {
    const item = selected();
    const body = commentDraft().trim();
    if (!item || !body || actionBusy()) return;
    actionBusy.set(true);
    const ok = await postIssueComment(item.repository, item.number, body, envFor(item.projectId), props.projects.find((p) => p.id === item.projectId)?.path);
    actionBusy.set(false);
    if (ok) {
      commentDraft.set("");
      reloadDetail(item);
    } else {
      actionNote.set(t("Could not post the comment."));
    }
  };

  const toggleState = async () => {
    const item = selected();
    const d = detail();
    if (!item || !d || actionBusy()) return;
    actionBusy.set(true);
    const ok = await setIssueState(item.repository, item.number, d.state === "closed", envFor(item.projectId), props.projects.find((p) => p.id === item.projectId)?.path);
    actionBusy.set(false);
    if (ok) {
      reloadDetail(item);
      void load(false);
    } else {
      actionNote.set(t("Could not complete that action."));
    }
  };

  const facets = () => {
    const labels = new Map<string, GhLabel & { count: number }>();
    const assignees = new Set<string>();
    for (const item of items()) {
      for (const l of item.labels) {
        const cur = labels.get(l.name);
        if (cur) cur.count += 1;
        else labels.set(l.name, { ...l, count: 1 });
      }
      for (const a of item.assignees) assignees.add(a);
    }
    return {
      labels: [...labels.values()].sort((a, b) => a.name.localeCompare(b.name)),
      assignees: [...assignees].sort(),
    };
  };

  const filteredRows = () => {
    const p = prefs();
    const v = viewer();
    const parsed = parseQueryLabels(p.q);
    const wantedLabels = [...new Set([...p.labels, ...parsed.labels].map((x) => x.toLowerCase()))];
    const terms = parsed.text.split(" ").filter(Boolean);
    let rows = items().filter((item) => {
      if (p.host && item.host.toLowerCase() !== p.host.toLowerCase()) return false;
      if (p.hideProjects.includes(item.projectId)) return false;
      if (p.who === "assigned" && !(v && item.assignees.includes(v))) return false;
      if (p.who === "authored" && item.authorLogin !== v) return false;
      if (p.assignee && !item.assignees.includes(p.assignee)) return false;
      if (wantedLabels.length) {
        const mine = item.labels.map((l) => l.name.toLowerCase());
        if (!wantedLabels.every((w) => mine.includes(w))) return false;
      }
      if (terms.length) {
        const haystack = "#" + String(item.number) + " " + item.title + " " + item.repository + " " + item.authorLogin;
        if (!matchesQueryTokens(haystack, terms)) return false;
      }
      return true;
    });
    rows = [...rows].sort((a, b) => {
      const ka = toSortableTs(p.order === "created" ? a.createdAt : a.updatedAt) ?? 0;
      const kb = toSortableTs(p.order === "created" ? b.createdAt : b.updatedAt) ?? 0;
      return kb - ka;
    });
    return rows;
  };

  /** One Filters group as the original's submenu (group, icon and the
   * current choice on the trigger, the choices inside). */
  const issueFilterSubmenu = (
    label: string,
    icon: string,
    current: string,
    rows: JSX.Element[],
  ) => (
    <Submenu
      trigger={
        <View class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent">
          <Icon name={icon} size={16} />
          <Text class="flex-1" style={{ numberOfLines: 1 }}>
            {label}
          </Text>
          <Text
            class="text-xs text-muted-foreground"
            style={{ maxWidth: 128, numberOfLines: 1 }}
          >
            {current}
          </Text>
          <Icon name="chevron-right" size={13} color={token("muted-foreground")} />
        </View>
      }
      back={
        <View class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground">
          <Icon name="undo-2" size={14} />
          <Text>{t("Back")}</Text>
        </View>
      }
    >
      {rows}
    </Submenu>
  );
  const filterCount = () => {
    const p = prefs();
    return [
      p.status !== "open",
      p.who !== "all",
      p.host,
      p.assignee,
      ...p.labels,
      ...p.hideProjects,
    ].filter(Boolean).length;
  };

  const issueRow = (item: IssueListItem) => {
    const key = item.envId + ":" + item.repository + "#" + String(item.number);
    const isSel = selected()?.repository === item.repository && selected()?.number === item.number && selected()?.envId === item.envId;
    const isHover = hoverKey() === key;
    const glyph = issueGlyphOf(item);
    return (
      <View
        class={"flex-row items-start gap-2 rounded-md px-3 py-2.5 " + (isSel || isHover ? "bg-accent" : "hover:bg-accent/60")}
        onMouseEnter={() => hoverKey.set(key)}
        onMouseLeave={() => hoverKey.set(null)}
        onPress={() => selectItem(item)}
      >
        <View class="w-4 shrink-0 items-center" style={{ marginTop: 3 }}>
          <Icon name={glyph.icon} size={16} color={glyph.color} />
        </View>
        <View class="flex-1 min-w-0">
          <View class="flex-row items-center gap-1.5">
            <Text class="font-mono text-xs tabular-nums text-muted-foreground shrink-0">
              {"#" + String(item.number)}
            </Text>
            <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
              {item.title}
            </Text>
            <View class="flex-row items-center gap-1 shrink-0">
              {item.assignees.slice(0, 3).map((login, i) => (
                <View style={{ marginLeft: i === 0 ? 0 : -4 }}>
                  <ActorAvatar login={login} />
                </View>
              ))}
              {item.commentCount > 0 ? (
                <View class="flex-row items-center gap-0.5">
                  <Icon name="message-square" size={12} />
                  <Text class="text-[11px] text-muted-foreground tabular-nums">
                    {String(item.commentCount)}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <View class="flex-row items-center gap-1.5 overflow-hidden" style={{ marginTop: 2 }}>
            <ActorAvatar login={item.authorLogin} />
            <Text class="text-[11px] text-muted-foreground shrink-0" style={{ numberOfLines: 1, maxWidth: 160 }}>
              {item.authorLogin}
            </Text>
            <RowLabels labels={item.labels} />
            <View class="flex-1" />
            <Text class="text-[11px] text-muted-foreground tabular-nums shrink-0">
              {relativeTime(item.updatedAt)}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  const detailPanel = () => {
    const item = selected();
    if (!item || !detailVisible()) return null;
    const d = detail();
    const glyph = issueGlyphOf(item);
    return (
      <View class="w-[560px] shrink-0 border-l border-border flex-col bg-background">
        <View class="flex-row items-center gap-2 px-4 h-12 border-b border-border shrink-0">
          <Icon name={glyph.icon} size={16} color={glyph.color} />
          <Text class="text-sm text-muted-foreground font-mono">{"#" + String(item.number)}</Text>
          <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
            {item.title}
          </Text>
          <Button
            class="size-7 items-center justify-center rounded-md hover:bg-accent shrink-0"
            accessibilityLabel={t("Close")}
            onPress={() => selected.set(null)}
          >
            <Icon name="x" size={16} />
          </Button>
        </View>
        <Scroll class="flex-1">
          <View class="flex-col gap-4 px-5 py-4">
            {detailLoading() ? (
              <Text class="text-sm text-muted-foreground">{t("Loading...")}</Text>
            ) : d ? (
              <View class="flex-col gap-4">
                <View class="flex-col gap-1.5">
                  <MetaRow icon="user-round" label={t("Author")}>
                    <ActorAvatar login={d.authorLogin} size={16} />
                    <Text class="text-xs text-foreground">{d.authorLogin}</Text>
                    <Text class="text-xs text-muted-foreground">{relativeTime(d.updatedAt)}</Text>
                  </MetaRow>
                  <MetaRow icon="users" label={t("Assignees")}>
                    {d.assignees.length ? (
                      d.assignees.map((login) => (
                        <View class="flex-row items-center gap-1">
                          <ActorAvatar login={login} />
                          <Text class="text-xs text-foreground">{login}</Text>
                        </View>
                      ))
                    ) : (
                      <Text class="text-xs text-muted-foreground">{t("None")}</Text>
                    )}
                  </MetaRow>
                  <MetaRow icon="tag" label={t("Labels")}>
                    {d.labels.length ? (
                      d.labels.map((l) => <LabelChip label={l} />)
                    ) : (
                      <Text class="text-xs text-muted-foreground">{t("None")}</Text>
                    )}
                  </MetaRow>
                </View>
                <View class="flex-row gap-2">
                  <Button
                    class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={d.state === "open" ? t("Close issue") : t("Reopen issue")}
                    disabled={actionBusy()}
                    onPress={() => void toggleState()}
                  >
                    <Icon name={d.state === "open" ? "circle-slash" : "circle-dot"} size={14} />
                    <Text class="text-sm text-foreground">
                      {d.state === "open" ? t("Close issue") : t("Reopen issue")}
                    </Text>
                  </Button>
                </View>
                {actionNote() ? <Text class="text-xs text-muted-foreground">{actionNote()}</Text> : null}
                <DetailSection title={t("Description")}>
                  {d.body.trim() ? (
                    <MarkdownBody text={d.body} />
                  ) : (
                    <MarkdownBody text={"_No description provided._"} />
                  )}
                </DetailSection>
                <DetailSection
                  title={
                    d.comments.length > 0
                      ? t("Activity (%{count})", { count: String(d.comments.length) })
                      : t("Activity")
                  }
                >
                  <View class="flex-col gap-3">
                    {d.comments.length ? (
                      d.comments.map((c) => (
                        <View class="flex-col gap-2 rounded-lg border border-border/60 p-3">
                          <View class="flex-row items-center gap-1.5">
                            <ActorAvatar login={c.authorLogin} size={16} />
                            <Text class="text-xs font-medium text-foreground">{c.authorLogin}</Text>
                            <Text class="text-[11px] text-muted-foreground">{relativeTime(c.createdAt)}</Text>
                          </View>
                          {c.body ? <MarkdownBody text={c.body} /> : null}
                        </View>
                      ))
                    ) : (
                      <Text class="text-sm text-muted-foreground">{t("Nothing has happened here yet.")}</Text>
                    )}
                    <View class="flex-col gap-2">
                      <Input
                        value={commentDraft()}
                        onChange={(ev) => commentDraft.set(ev.value)}
                        multiline
                        submitBehavior="newline"
                        accessibilityLabel={t("Comment")}
                        placeholder={t("Leave a comment")}
                        class="min-h-16 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-foreground"
                      />
                      <View class="flex-row justify-end">
                        <Button
                          class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                          accessibilityLabel={t("Comment")}
                          disabled={actionBusy() || !commentDraft().trim()}
                          onPress={() => void postComment()}
                        >
                          <Text class="text-xs font-medium text-primary-foreground">{t("Comment")}</Text>
                        </Button>
                      </View>
                    </View>
                  </View>
                </DetailSection>
              </View>
            ) : (
              <Text class="text-sm text-muted-foreground">{t("Could not load issues.")}</Text>
            )}
          </View>
        </Scroll>
        <View class="flex-row items-center gap-2 px-5 py-3 border-t border-border shrink-0">
          <Button
            class="h-8 px-3 flex-row items-center gap-1.5 rounded-md border border-border hover:bg-accent"
            accessibilityLabel={t("Open in browser")}
            onPress={() => void openExternalUrl(item.url)}
          >
            <Icon name="external-link" size={14} />
            <Text class="text-sm text-foreground">{t("Open in browser")}</Text>
          </Button>
        </View>
      </View>
    );
  };

  const sortMenu = () => (
    <Menu
      trigger={
        <View class={TOOLBAR_BTN}>
          <Icon name="arrow-down-up" size={16} />
          <Text class={TOOLBAR_TEXT}>{t("Sort")}</Text>
          <Icon name="chevron-down" size={14} />
        </View>
      }
      popupClass="min-w-52 rounded-lg bg-popover border border-border p-1 shadow-lg"
    >
      <MenuCheckRow
        checked={prefs().order === "updated"}
        label={t("Recently updated")}
        icon="clock"
        onSelect={() => savePrefs({ order: "updated" })}
      />
      <MenuCheckRow
        checked={prefs().order === "created"}
        label={t("Newest")}
        icon="calendar-arrow-down"
        onSelect={() => savePrefs({ order: "created" })}
      />
    </Menu>
  );

  const filtersMenu = () => {
    const p = prefs();
    const f = facets();
    const stateOpts: { value: string; label: string; icon: string }[] = [
      { value: "open", label: t("Open"), icon: "circle-dot" },
      { value: "closed", label: t("Closed"), icon: "circle-check" },
      { value: "all", label: t("All"), icon: "layers" },
    ];
    const whoOpts: { value: string; label: string; icon: string }[] = [
      { value: "all", label: t("Everyone"), icon: "users" },
      { value: "assigned", label: t("Assigned to me"), icon: "user-check" },
      { value: "authored", label: t("Opened by me"), icon: "pen-line" },
      { value: "mentioned", label: t("Mentioning me"), icon: "at-sign" },
    ];
    return (
      <Menu
        trigger={
          <View class={TOOLBAR_BTN}>
            <Icon name="list-filter" size={16} />
            <Text class={TOOLBAR_TEXT}>{t("Filters")}</Text>
            {filterCount() > 0 ? (
              <View class="rounded-full bg-muted px-1.5">
                <Text class="text-xs text-muted-foreground tabular-nums">{String(filterCount())}</Text>
              </View>
            ) : null}
          </View>
        }
        popupClass="min-w-60 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        {/* Original IssueListFilterPickers: each group is a submenu with
            its current choice on the trigger. */}
        {issueFilterSubmenu(
          t("State"),
          stateOpts.find((o) => o.value === p.status)?.icon ?? "circle",
          stateOpts.find((o) => o.value === p.status)?.label ?? t("Open"),
          stateOpts.map((o) => (
            <MenuCheckRow
              checked={p.status === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => {
                savePrefs({ status: o.value });
                void load(false);
              }}
            />
          )),
        )}
        {issueFilterSubmenu(
          t("Involvement"),
          whoOpts.find((o) => o.value === p.who)?.icon ?? "users",
          whoOpts.find((o) => o.value === p.who)?.label ?? t("All"),
          whoOpts.map((o) => (
            <MenuCheckRow
              checked={p.who === o.value}
              label={o.label}
              icon={o.icon}
              onSelect={() => {
                savePrefs({ who: o.value });
                if (o.value === "mentioned") void load(false);
              }}
            />
          )),
        )}
        {f.assignees.length
          ? issueFilterSubmenu(
              t("Assignees"),
              "user-round",
              p.assignee ?? t("Anyone"),
              [
                <MenuCheckRow
                  checked={!p.assignee}
                  label={t("Everyone")}
                  icon="users"
                  onSelect={() => savePrefs({ assignee: undefined })}
                />,
                ...f.assignees.map((login) => (
                  <MenuCheckRow
                    checked={p.assignee === login}
                    label={login}
                    onSelect={() => savePrefs({ assignee: login })}
                  />
                )),
              ],
            )
          : null}
        {f.labels.length
          ? issueFilterSubmenu(
              t("Labels"),
              "tag",
              p.labels.length ? p.labels.join(", ") : t("None"),
              f.labels.map((l) => {
                const on = p.labels.map((x) => x.toLowerCase()).includes(l.name.toLowerCase());
                return (
                  <MenuCheckRow
                    checked={on}
                    label={l.name}
                    icon="tag"
                    onSelect={() =>
                      savePrefs({
                        labels: on
                          ? p.labels.filter((x) => x.toLowerCase() !== l.name.toLowerCase())
                          : [...p.labels, l.name],
                      })
                    }
                  />
                );
              }),
            )
          : null}
        {issueFilterSubmenu(
          t("Project"),
          "folder-git-2",
          p.hideProjects.length
            ? t("%{count} hidden", { count: String(p.hideProjects.length) })
            : t("All projects"),
          props.projects.map((pr) => {
            const hidden = p.hideProjects.includes(pr.id);
            return (
              <MenuCheckRow
                checked={hidden}
                label={pr.title}
                icon="folder-git-2"
                onSelect={() =>
                  savePrefs({
                    hideProjects: hidden
                      ? p.hideProjects.filter((x) => x !== pr.id)
                      : [...p.hideProjects, pr.id],
                  })
                }
              />
            );
          }),
        )}
      </Menu>
    );
  };

  const hostMenu = () => {
    const hosts = [...new Set(items().map((i) => i.host))];
    const p = prefs();
    return (
      <Menu
        trigger={
          <View class={TOOLBAR_BTN}>
            <Icon name="plug" size={16} />
            <Text class={TOOLBAR_TEXT}>{p.host ?? t("All")}</Text>
            <Icon name="chevron-down" size={14} />
          </View>
        }
        popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
      >
        <MenuCheckRow
          checked={!p.host}
          label={t("All")}
          icon="plug"
          onSelect={() => savePrefs({ host: undefined })}
        />
        {hosts.map((h) => (
          <MenuCheckRow
            checked={p.host === h}
            label={h}
            icon="github"
            onSelect={() => savePrefs({ host: h })}
          />
        ))}
      </Menu>
    );
  };

  const rows = () => filteredRows();
  const projectCount = () => new Set([...items().map((i) => i.projectId), ...errors().map((e) => e.projectId)]).size;

  return (
    <View class="flex-row flex-1 min-w-0 bg-background">
      <View class="flex-col flex-1 min-w-0">
        <View class="flex-row items-center h-12 border-b border-border px-5 shrink-0">
          <Text class="text-sm font-medium text-foreground">{t("issues")}</Text>
          <View class="flex-1" />
          <PanelToggle
            visible={detailVisible()}
            enabled={selected() !== null}
            selectFirstLabel={t("Select an issue first")}
            onToggle={() => detailVisible.set(!detailVisible())}
          />
        </View>
        <Scroll class="flex-1">
          <View class="w-full items-center px-6">
            <View class="w-full max-w-[1152px] flex-col gap-4 pt-6 pb-12">
              <View class="flex-row flex-wrap items-center gap-2">
                <SearchInput
                  value={prefs().q}
                  placeholder={t("Search issues")}
                  label={t("Search issues")}
                  onChange={(v) => savePrefs({ q: v })}
                />
                {sortMenu()}
                {filtersMenu()}
                <SavedViewsMenu
                  storageKey={ISSUE_VIEWS_KEY}
                  current={normalizeIssuePrefs(prefs()) as unknown as Record<string, unknown>}
                  suggestedName=""
                  viewTitle={t("Save issue view")}
                  renameTitle={t("Rename issue view")}
                  description={t("Save your search, filters, and sort order on this device.")}
                  placeholder={t("Search issues")}
                  onApply={(p) => {
                    prefs.set(normalizeIssuePrefs(p as Partial<IssuePrefs>));
                    void Storage.setItem(ISSUE_PREFS_KEY, JSON.stringify(prefs())).catch(() => {});
                    void load(false);
                  }}
                />
                {hostMenu()}
                <Button
                  class="size-9 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
                  accessibilityLabel={t("Refresh issues")}
                  disabled={loading()}
                  onPress={() => void load(false)}
                >
                  <Icon name="refresh-cw" size={16} />
                </Button>
              </View>
              {loading() && !items().length ? (
                <View class="flex-col gap-2 py-2">
                  {[0, 1, 2, 3, 4].map(() => (
                    <View class="flex-col gap-2 px-3 py-2">
                      <View class="h-4 rounded bg-muted" style={{ width: "55%" }} />
                      <View class="h-3 rounded bg-muted" style={{ width: "35%" }} />
                    </View>
                  ))}
                </View>
              ) : errors().length && errors().length >= props.projects.length && props.projects.length > 0 ? (
                <UnavailableState
                  title={t("Could not load issues")}
                  error={errors()[0].projectTitle + ": " + errors()[0].message}
                  onRetry={() => void load(false)}
                />
              ) : (
                <View class="flex-col gap-1">
                  <GroupHeader
                    icon="github"
                    label="GitHub"
                    extra={
                      "· github.com · " +
                      (projectCount() === 1
                        ? t("%{count} project", { count: String(projectCount()) })
                        : t("%{count} projects", { count: String(projectCount()) }))
                    }
                  />
                  {errors().map((e) => (
                    <Text class="px-3 text-[11px]" style={{ color: schemeNow() === "dark" ? "#f87171" : "#b91c1c" }}>
                      {e.projectTitle + ": " + e.message}
                    </Text>
                  ))}
                  {rows().length ? (
                    rows().map((item) => issueRow(item))
                  ) : (
                    <Text class="px-3 py-2 text-sm text-muted-foreground">
                      {prefs().q ? t("Nothing matches that.") : t("No issues under these filters.")}
                    </Text>
                  )}
                  {hasNext() && rows().length ? (
                    <View class="flex-row pt-2">
                      <Button
                        class="h-8 px-3 items-center justify-center rounded-md hover:bg-accent"
                        accessibilityLabel={t("Load more")}
                        disabled={loadingMore()}
                        onPress={() => void load(true)}
                      >
                        <Text class="text-sm text-muted-foreground">
                          {loadingMore() ? t("Loading...") : t("Load more")}
                        </Text>
                      </Button>
                    </View>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        </Scroll>
      </View>
      {selected() ? detailPanel() : null}
    </View>
  );
}
