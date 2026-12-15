// Usage page, restored against the original
// (apps/web/src/components/usage/UsagePage.tsx, UsageProviderChart.tsx,
// UsageShareBar.tsx, UsageLimitsPooled.tsx, UsageModelDialog.tsx,
// usageBreakdown.ts, usageProviders.ts, usageShortcuts.ts and
// AppRouteModal): wide route modal (max 80rem), breadcrumb header with
// environment/provider filters, period + metric segmented toggles,
// provider overview with smooth chart, totals, cost/token share bars,
// model/time breakdown tables, limits cards, and the model dialog.
// Data comes from usageScan.ts (local transcript scan via python broker
// + LiteLLM pricing); limits tab reuses the cliproxy/http source
// collector from agent.ts. Local-machine scan only (multi-environment
// merge is a recorded deviation).

import { colorScheme, effect, Image, keymap, locale, Scroll, signal, Storage, Text, View } from "nsh";
import { Button, Input, Menu, MenuItem, MenuSeparator } from "nsh/base";
import { Icon, brandIconName } from "./Icon";
import { t } from "./i18n";
import {
  aggregateUsage,
  chartNiceScale,
  chartSmoothPath,
  chartValueToY,
  CHART_PLOT_TOP,
  CHART_VIEW_HEIGHT,
  CHART_VIEW_WIDTH,
  formatPercentShare,
  formatTokenCount,
  formatUsd,
  loadPriceOverrides,
  mergeUsageSummaries,
  bucketMsOf,
  scanUsageEnvironments,
  savePriceOverrides,
  summaryRefreshing,
  usageWindowForDays,
  type AggregatedUsage,
  type ModelRates,
  type PriceOverrides,
  type UsageSummary,
  type UsageWindow,
  type UsageEnvironmentScan,
  type UsageModelTotal,
} from "./usageScan";
import {
  fetchUsageLimitSource,
  openExternalUrl,
  type UsageLimitAccount,
  type UsageLimitSourceFetch,
  type UsageLimitWindow,
} from "./agent";
import type { EnvironmentRecord, UsageSource } from "./persistence";
import {
  CHATGPT_USAGE_URL,
  limitPoolDetail,
  poolLimitAccounts,
} from "./usageLimits";

export const USAGE_PAGE_PREFS_KEY = "t1code-nsh.usage-page-prefs.v1";

type UsageMetric = "cost" | "tokens" | "limits";
type BreakdownMode = "model" | "time";

interface UsagePagePreferences {
  windowDays: number;
  metric: UsageMetric;
  hiddenProviders: string[];
}

const DEFAULT_PREFS: UsagePagePreferences = {
  windowDays: 1,
  metric: "cost",
  hiddenProviders: [],
};

const WINDOW_OPTIONS = [
  { days: 1, label: "Past 24h" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
] as const;

const METRIC_OPTIONS = [
  { value: "cost", label: "Cost", shortcut: "c" },
  { value: "tokens", label: "Tokens", shortcut: "t" },
  { value: "limits", label: "Limits", shortcut: "l" },
] as const;

const PROVIDER_ORDER = ["codex", "claude", "grok", "cursor", "opencode", "antigravity", "pi", "muse"];

const PROVIDER_LABELS: Record<string, string> = {
  codex: "Codex",
  claude: "Claude Code",
  grok: "Grok",
  cursor: "Grok Build",
  opencode: "OpenCode",
  antigravity: "Antigravity",
  pi: "Pi",
  muse: "Muse Code",
};

function providerColor(provider: string, scheme: string): string {
  switch (provider) {
    case "claude":
      return "#d97757";
    case "opencode":
      return "#5b9bbd";
    case "antigravity":
      return "#8c7bd1";
    case "pi":
      return "#4d9f8a";
    case "cursor":
      return "#8b8b8b";
    case "muse":
      return "#0866ff";
    case "grok":
      return scheme === "dark" ? "#b2b2b2" : "#55565c";
    case "codex":
      return scheme === "dark" ? "#f5f5f5" : "#18181b";
    default:
      return "#71717a";
  }
}

/** color-mix(in oklab, foreground pct%, background) approximated in sRGB. */
function inkColor(pct: number, scheme: string): string {
  const fg = scheme === "dark" ? "#f5f5f5" : "#18181b";
  const bg = scheme === "dark" ? "#000000" : "#fcfcfd";
  return mixHex(bg, fg, pct / 100);
}

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
}

function parsePrefs(raw: string | null): UsagePagePreferences {
  try {
    const d = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!d) return DEFAULT_PREFS;
    const days = [1, 7, 30, 90].includes(d.windowDays as number)
      ? (d.windowDays as number)
      : DEFAULT_PREFS.windowDays;
    const metric =
      d.metric === "tokens" || d.metric === "limits" ? (d.metric as UsageMetric) : "cost";
    const hidden = Array.isArray(d.hiddenProviders)
      ? (d.hiddenProviders as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    return { windowDays: days, metric, hiddenProviders: hidden };
  } catch {
    return DEFAULT_PREFS;
  }
}

function enumeratePeriods(startMs: number, nowMs: number, hourly: boolean): number[] {
  const out: number[] = [];
  const d = new Date(startMs);
  if (hourly) d.setMinutes(0, 0, 0);
  else d.setHours(0, 0, 0, 0);
  let guard = 0;
  while (d.getTime() <= nowMs && guard++ < 400) {
    out.push(d.getTime());
    if (hourly) d.setHours(d.getHours() + 1);
    else d.setDate(d.getDate() + 1);
  }
  return out;
}

function formatDayShort(ms: number, loc: string): string {
  const d = new Date(ms);
  try {
    return new Intl.DateTimeFormat(loc, { month: "short", day: "numeric" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatHourShort(ms: number, loc: string): string {
  const d = new Date(ms);
  try {
    return new Intl.DateTimeFormat(loc, { hour: "numeric" }).format(d);
  } catch {
    return d.toISOString().slice(11, 13) + ":00";
  }
}

function formatDateTimeShort(ms: number, loc: string): string {
  const d = new Date(ms);
  try {
    return new Intl.DateTimeFormat(loc, { month: "short", day: "numeric", hour: "numeric" }).format(d);
  } catch {
    return d.toISOString().slice(0, 16);
  }
}

/** Original formatRelativeHourShort: "{hour} today/yesterday", else date+time. */
function formatTooltipPeriod(ms: number, nowMs: number, hourly: boolean, loc: string): string {
  if (!hourly) return formatDayShort(ms, loc);
  const dayStart = (v: number) => {
    const d = new Date(v);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const daysAgo = Math.round((dayStart(nowMs) - dayStart(ms)) / 86400000);
  const hour = formatHourShort(ms, loc);
  if (daysAgo === 0) return t("%{hour} today", { hour });
  if (daysAgo === 1) return t("%{hour} yesterday", { hour });
  return formatDateTimeShort(ms, loc);
}

function ProviderMark(props: { provider: string; size: number }) {
  const brand = brandIconName(props.provider);
  if (brand) return <Icon name={brand} size={props.size} />;
  return <View style={{ width: props.size, height: props.size, flexShrink: 0 }} />;
}

interface ShareSegment {
  label: string;
  value: number;
  color: string;
}

function UsageShareBar(props: {
  label: string;
  segments: ShareSegment[];
  format: (v: number) => string;
}) {
  const visible = props.segments.filter((s) => s.value > 0);
  const total = visible.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) return <View />;
  return (
    <View class="flex-col gap-2.5">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <View class="flex-row h-2 gap-[2px]">
        {visible.map((s, idx) => (
          <View
            class="h-2"
            style={{
              flexGrow: Math.max(0.01, (s.value / total) * 100),
              backgroundColor: s.color,
              borderRadius: idx === 0 || idx === visible.length - 1 ? 4 : 2,
            }}
          />
        ))}
      </View>
      <View class="flex-row flex-wrap gap-x-4 gap-y-1">
        {visible.map((s) => (
          <View class="flex-row items-center gap-1.5">
            <View
              class="size-2"
              style={{ backgroundColor: s.color, borderRadius: 2, flexShrink: 0 }}
            />
            <Text class="text-xs text-muted-foreground">{s.label}</Text>
            <Text class="text-xs text-foreground tabular-nums">{props.format(s.value)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

interface ChartSeries {
  provider: string;
  values: number[];
  total: number;
}

interface ChartBuild {
  periods: number[];
  columns: { bucketMs: number; bands: { provider: string; value: number }[]; total: number }[];
  providers: string[];
  scale: { max: number; ticks: number[] };
  stepX: number;
  viewW: number;
  viewH: number;
  paths: { provider: string; line: string; area: string; total: number }[];
}

function buildChart(
  periods: number[],
  series: ChartSeries[],
  providers: string[],
  minStep: number,
  viewW: number = CHART_VIEW_WIDTH,
  viewH: number = CHART_VIEW_HEIGHT,
): ChartBuild {
  const columns = periods.map((bucketMs, i) => {
    const bands = providers.map((p) => ({
      provider: p,
      value: series.find((s) => s.provider === p)?.values[i] ?? 0,
    }));
    return { bucketMs, bands, total: bands.reduce((sum, b) => sum + b.value, 0) };
  });
  const peak = columns.reduce(
    (m, c) => c.bands.reduce((mm, b) => Math.max(mm, b.value), m),
    0,
  );
  const scale = chartNiceScale(peak, 4, minStep);
  const stepX = periods.length < 2 ? 0 : viewW / (periods.length - 1);
  const paths = series
    .map((s) => {
      const pts = s.values.map((v, i) => ({ x: i * stepX, y: chartValueToY(v, scale.max, viewH) }));
      const line = chartSmoothPath(pts);
      return {
        provider: s.provider,
        line,
        area: line ? line + " L" + String(Math.round(viewW)) + "," + String(Math.round(viewH)) + " L0," + String(Math.round(viewH)) + " Z" : "",
        total: s.total,
      };
    })
    .sort((a, b) => b.total - a.total);
  return { periods, columns, providers, scale, stepX, viewW, viewH, paths };
}

function buildChartSvg(
  chart: ChartBuild,
  hoverIndex: number | null,
  scheme: string,
): string {
  const border = scheme === "dark" ? "#141414" : "#e4e4e7";
  const guide = scheme === "dark" ? "#a3a3a3" : "#71717a";
  let svg = "";
  for (const tick of chart.scale.ticks) {
    const y = chartValueToY(tick, chart.scale.max, chart.viewH).toFixed(2);
    svg +=
      '<line x1="0" y1="' + y + '" x2="' + String(Math.round(chart.viewW)) + '" y2="' + y +
      '" stroke="' + border + '" stroke-width="1" vector-effect="non-scaling-stroke"/>';
  }
  for (const p of chart.paths) {
    if (p.area) {
      svg += '<path d="' + p.area + '" fill="' + providerColor(p.provider, scheme) + '" fill-opacity="0.12"/>';
    }
  }
  for (const p of chart.paths) {
    if (p.line) {
      svg +=
        '<path d="' + p.line + '" fill="none" stroke="' + providerColor(p.provider, scheme) +
        '" stroke-width="2"/>';
    }
  }
  if (hoverIndex !== null && chart.periods.length > 1) {
    const x = (hoverIndex * chart.stepX).toFixed(2);
    svg +=
      '<line x1="' + x + '" y1="' + String(CHART_PLOT_TOP) + '" x2="' + x + '" y2="' +
      String(Math.round(chart.viewH)) + '" stroke="' + guide + '" stroke-width="1" vector-effect="non-scaling-stroke"/>';
  }
  const full =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + String(Math.round(chart.viewW)) + " " +
    String(Math.round(chart.viewH)) + '" preserveAspectRatio="none">' + svg + "</svg>";
  return "data:image/svg+xml;utf8," + encodeURIComponent(full);
}

function formatDuration(ms: number): string {
  const remaining = Math.max(0, ms);
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining % 86400000) / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  if (days > 0) return t("%{days}d %{hours}h", { days: String(days), hours: String(hours) });
  if (hours > 0) return t("%{hours}h %{minutes}m", { hours: String(hours), minutes: String(minutes) });
  return t("%{minutes}m", { minutes: String(remaining > 0 ? Math.max(1, minutes) : 0) });
}

/** Original formatResetsIn with "refill" style. */
function formatRefillsIn(w: UsageLimitWindow, now: number): string | null {
  if (!w.resetsAt) return null;
  const at = Date.parse(w.resetsAt);
  if (!Number.isFinite(at)) return null;
  if (at <= now) return t("resets now");
  if (at - now < 60000) return t("Resets momentarily");
  return t("↻ %{duration}", { duration: formatDuration(at - now) });
}

function paceOfWindow(w: UsageLimitWindow, now: number): "ahead" | "on" | "under" | null {
  if (!w.resetsAt || w.windowDurationMins === undefined) return null;
  const at = Date.parse(w.resetsAt);
  if (!Number.isFinite(at)) return null;
  const length = w.windowDurationMins * 60000;
  if (length <= 0) return null;
  const elapsed = Math.max(0, Math.min(1, (length - (at - now)) / length));
  const gap = w.usedPercent - elapsed * 100;
  if (gap > 5) return "ahead";
  if (gap < -5) return "under";
  return "on";
}

function paceRemainingPercent(w: UsageLimitWindow, now: number): number | null {
  if (!w.resetsAt || w.windowDurationMins === undefined) return null;
  const at = Date.parse(w.resetsAt);
  if (!Number.isFinite(at)) return null;
  const length = w.windowDurationMins * 60000;
  if (length <= 0) return null;
  const elapsed = Math.max(0, Math.min(1, (length - (at - now)) / length));
  return Math.round((1 - elapsed) * 100);
}

export function UsagePage(props: {
  onClose: () => void;
  usageSources: UsageSource[];
  limitsShowUsed: boolean;
  /** SSH environments scanned alongside this machine (original merge). */
  environments?: EnvironmentRecord[];
}) {
  const prefs = signal<UsagePagePreferences>(DEFAULT_PREFS);
  const scan = signal<UsageSummary | null>(null);
  const usageWindow = signal<UsageWindow | null>(null);
  /** Per-environment scans; the filter picks one or merges them all. */
  const envScans = signal<UsageEnvironmentScan[]>([]);
  const selectedEnv = signal<string>("all");
  const overrides = signal<PriceOverrides>({});
  const aggregated = signal<AggregatedUsage | null>(null);
  const loading = signal(true);
  /** Placeholder blocks while the scan runs (original usage skeletons). */
  const skeletonBar = (width: `${number}%`, height: number) => (
    <View
      class="rounded-md bg-muted"
      style={{ width, height, opacity: 0.7 }}
    />
  );
  const skeletonView = () => (
    <View class="flex-col gap-6" testID="usage-skeleton">
      <View class="flex-row gap-6">
        <View class="w-72 flex-col gap-3">
          {skeletonBar("55%", 14)}
          {skeletonBar("80%", 30)}
          {skeletonBar("45%", 12)}
          {skeletonBar("70%", 12)}
        </View>
        <View class="flex-1 rounded-xl border border-border/60 bg-card/40 p-4 flex-col gap-3">
          {skeletonBar("100%", 224)}
        </View>
      </View>
      <View class="rounded-xl border border-border/60 bg-card/40 p-4 flex-col gap-3">
        {[0, 1, 2, 3, 4].map(() => skeletonBar("100%", 16))}
      </View>
    </View>
  );
  const loadError = signal("");
  const limitsBySource = signal<Record<string, UsageLimitSourceFetch>>({});
  const hoverBucket = signal<number | null>(null);
  const plotWidth = signal(648);
  const breakdownMode = signal<BreakdownMode>("model");
  const selectedModel = signal<UsageModelTotal | null>(null);
  const localeNow = () => {
    try {
      return locale();
    } catch {
      return undefined;
    }
  };

  const accessNoticeText = (): string | null => {
    const requests = scan()?.accessRequests ?? [];
    if (!requests.length) return null;
    const providers = [...new Set(requests.map((r) => PROVIDER_LABELS[r.provider] ?? r.provider))];
    return t("Usage access is not granted for %{providers}. Enable it in Settings > Providers.", {
      providers: providers.join(", "),
    });
  };
  const selectedScan = (): UsageSummary | null => {
    const list = envScans();
    if (!list.length) return scan();
    if (selectedEnv() === "all") {
      return mergeUsageSummaries(list.map((entry) => entry.summary));
    }
    return list.find((entry) => entry.id === selectedEnv())?.summary ?? null;
  };
  /** Limits loaded for at least one Codex account (ChatGPT manages them). */
  const limitsHasCodex = () =>
    Object.values(limitsBySource()).some((snapshot) =>
      snapshot.accounts.some((account) => account.driver === "codex"),
    );
  const envFilterLabel = () => {
    const id = selectedEnv();
    if (id === "all") return t("All environments");
    const entry = envScans().find((candidate) => candidate.id === id);
    if (!entry) return t("All environments");
    return entry.id === "local" ? t("This machine (local scan)") : entry.label;
  };
  const recompute = () => {
    const s = selectedScan();
    scan.set(s);
    if (!s) {
      aggregated.set(null);
      return;
    }
    aggregated.set(aggregateUsage(s, new Set(prefs().hiddenProviders)));
  };

  const loadAll = async (forceRates: boolean) => {
    // The skeleton shows for at least this long, so a fast scan does not
    // flash the placeholder row by row (original usage skeletons).
    const SKELETON_MIN_MS = 150;
    const startedAt = Date.now();
    loading.set(true);
    loadError.set("");
    try {
      const nextOverrides = await loadPriceOverrides();
      const win = usageWindowForDays(prefs().windowDays);
      usageWindow.set(win);
      const memoryScans = await scanUsageEnvironments(
        prefs().windowDays,
        props.environments ?? [],
        { window: win, provisional: true },
      );
      const applyScans = (scans: UsageEnvironmentScan[]) => {
        envScans.set(scans);
        scan.set(mergeUsageSummaries(scans.map((entry) => entry.summary)));
        overrides.set(nextOverrides);
        if (!scans.some((entry) => entry.id === selectedEnv())) {
          selectedEnv.set("all");
        }
        const local = scans.find((entry) => entry.id === "local");
        const missing = scans.filter((entry) => entry.summary === null).length;
        if (!local || local.summary === null) {
          loadError.set(t("Could not read local usage history."));
        } else if (missing > 0) {
          loadError.set(
            t("Could not read usage on %{count} environment(s).", {
              count: String(missing),
            }),
          );
        }
      };
      applyScans(memoryScans);
      if (summaryRefreshing(memoryScans.find((entry) => entry.id === "local")?.summary ?? null)) {
        const freshScans = await scanUsageEnvironments(
          prefs().windowDays,
          props.environments ?? [],
          { window: win, awaitRefresh: true },
        );
        applyScans(freshScans);
      }
    } catch {
      loadError.set(t("Could not read local usage history."));
    }
    const elapsed = Date.now() - startedAt;
    if (elapsed < SKELETON_MIN_MS) {
      await new Promise((resolve) => setTimeout(resolve, SKELETON_MIN_MS - elapsed));
    }
    loading.set(false);
    recompute();
  };

  const loadLimits = async () => {
    const next: Record<string, UsageLimitSourceFetch> = {};
    for (const src of props.usageSources) {
      if (!src.enabled) continue;
      next[src.id] = await fetchUsageLimitSource(src);
    }
    limitsBySource.set(next);
  };

  void (async () => {
    try {
      prefs.set(parsePrefs(await Storage.getItem(USAGE_PAGE_PREFS_KEY)));
    } catch {}
    await loadAll(false);
  })();

  effect(() => {
    if (prefs().metric === "limits") void loadLimits();
  });

  const savePrefs = (patch: Partial<UsagePagePreferences>) => {
    const next = { ...prefs(), ...patch };
    prefs.set(next);
    void Storage.setItem(USAGE_PAGE_PREFS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const selectWindow = (days: number) => {
    if (prefs().windowDays === days) return;
    savePrefs({ windowDays: days });
    void loadAll(false);
  };

  const selectMetric = (m: UsageMetric) => savePrefs({ metric: m });

  const toggleProvider = (provider: string) => {
    const hidden = new Set(prefs().hiddenProviders);
    if (hidden.has(provider)) hidden.delete(provider);
    else hidden.add(provider);
    savePrefs({ hiddenProviders: [...hidden] });
    recompute();
  };

  keymap.bind("c", () => selectMetric("cost"), { when: "notEditing" });
  keymap.bind("t", () => selectMetric("tokens"), { when: "notEditing" });
  keymap.bind("l", () => selectMetric("limits"), { when: "notEditing" });
  keymap.bind("mod+shift+1", () => selectWindow(1));
  keymap.bind("mod+shift+2", () => selectWindow(7));
  keymap.bind("mod+shift+3", () => selectWindow(30));
  keymap.bind("mod+shift+4", () => selectWindow(90));

  const agg = () => aggregated();
  const metric = () => prefs().metric;
  const loc = () => localeNow();
  const money = (v: number) => formatUsd(v, loc());
  const scheme = () => colorScheme();

  const segGroup = (selected: boolean) =>
    "h-6 px-2.5 items-center justify-center rounded-md " +
    (selected
      ? "bg-background text-foreground shadow-sm"
      : "text-muted-foreground hover:bg-background/55 hover:text-foreground");
  const segText = (selected: boolean) =>
    "text-xs " + (selected ? "text-foreground" : "text-muted-foreground");

  const activeProviders = () => {
    const a = agg();
    if (!a) return [];
    return PROVIDER_ORDER.filter((p) =>
      a.providers.some((x) => x.provider === p && (x.processed > 0 || x.costUsd > 0)),
    );
  };

  const rankedProviders = () => {
    const a = agg();
    if (!a) return [];
    const key = metric() === "cost" ? "costUsd" : "processed";
    return [...a.providers]
      .filter((p) => p.processed > 0 || p.costUsd > 0)
      .sort((x, y) => y[key] - x[key]);
  };

  const chart = () => {
    const a = agg();
    const sc = scan();
    const win = usageWindow();
    if (!a || !sc || !win) return null;
    const hourly = win.hourly;
    const periods = enumeratePeriods(win.startMs, win.untilMs, hourly);
    const byBucket = new Map(a.buckets.map((b) => [b.bucketMs, b]));
    const providers = activeProviders();
    const series: ChartSeries[] = providers.map((p) => {
      const values = periods.map((ms) => {
        const bp = byBucket.get(ms)?.byProvider[p];
        return metric() === "cost" ? (bp?.cost ?? 0) : (bp?.tokens ?? 0);
      });
      return { provider: p, values, total: values.reduce((s, v) => s + v, 0) };
    });
    return buildChart(periods, series, providers, metric() === "tokens" ? 1 : 0.01, Math.max(200, Math.round(plotWidth())), 224);
  };

  const chartFormat = (v: number) =>
    metric() === "cost" ? money(v) : formatTokenCount(v);

  const hoveredColumn = () => {
    const c = chart();
    const idx = hoverBucket();
    if (!c || idx === null) return null;
    return c.columns[idx] ?? null;
  };

  const providerShareOf = (provider: string) => {
    const a = agg();
    if (!a) return 0;
    const p = a.providers.find((x) => x.provider === provider);
    if (!p) return 0;
    const denom = metric() === "cost" ? a.totals.costUsd : a.totals.processed;
    const num = metric() === "cost" ? p.costUsd : p.processed;
    return denom > 0 ? num / denom : 0;
  };

  const modelShareOf = (m: UsageModelTotal) => {
    const a = agg();
    if (!a) return null;
    if (metric() === "tokens") {
      return a.totals.processed > 0 ? m.processed / a.totals.processed : 0;
    }
    if (!m.costKnown || a.totals.costUsd <= 0) return a.totals.costUsd > 0 && m.costKnown ? m.costUsd / a.totals.costUsd : null;
    return m.costUsd / a.totals.costUsd;
  };

  const breakdownModels = () => {
    const a = agg();
    if (!a) return [];
    const list = [...a.models];
    if (metric() === "tokens") {
      list.sort((x, y) => y.processed - x.processed || y.costUsd - x.costUsd);
    } else {
      list.sort((x, y) => y.costUsd - x.costUsd || y.processed - x.processed);
    }
    return list;
  };

  const breakdownPeak = () => {
    const key = metric() === "cost" ? "costUsd" : "processed";
    return breakdownModels().reduce((peak, m) => Math.max(peak, m[key]), 0);
  };

  const sessionText = (n: number) =>
    n === 1 ? t("1 session") : t("%{count} sessions", { count: String(n) });

  const providerFilterLabel = () => {
    const hidden = prefs().hiddenProviders;
    const visible = PROVIDER_ORDER.filter((p) => !hidden.includes(p));
    if (visible.length === PROVIDER_ORDER.length) return t("All providers");
    if (visible.length === 0) return t("No providers");
    if (visible.length === 1) return PROVIDER_LABELS[visible[0]] ?? visible[0];
    return t("%{count} providers", { count: String(visible.length) });
  };

  const toggleGroup = (
    children: { key: string; label: string; selected: boolean; shortcut?: string; onPress: () => void }[],
  ) => (
    <View class="flex-row gap-[2px] rounded-lg bg-input/40 p-[2px]">
      {children.map((o) => (
        <Button
          class={segGroup(o.selected)}
          accessibilityLabel={o.label}
          tooltip={o.shortcut ? o.label + " (" + o.shortcut + ")" : undefined}
          onPress={o.onPress}
        >
          <Text class={segText(o.selected)}>{o.label}</Text>
        </Button>
      ))}
    </View>
  );

  const chartView = () => {
    const c = chart();
    if (!c) return <View />;
    const hourly = Boolean(usageWindow()?.hourly);
    const l = loc() ?? "";
    const fmtPeriod = (ms: number) => (hourly ? formatHourShort(ms, l) : formatDayShort(ms, l));
    const hoverIdx = hoverBucket();
    const col = hoveredColumn();
    const frac = hoverIdx !== null && c.periods.length > 1 ? hoverIdx / (c.periods.length - 1) : 0;
    return (
      <View class="flex-col gap-1">
        <View class="flex-row gap-2">
          <View class="relative h-56 w-14 shrink-0">
            {c.scale.ticks.map((tick) => (
              <Text
                class="absolute text-[10px] text-muted-foreground tabular-nums"
                style={{
                  right: 0,
                  top: `${Number(((chartValueToY(tick, c.scale.max, c.viewH) / c.viewH) * 100).toFixed(2))}%`,
                  marginTop: -6,
                }}
              >
                {tick === 0 ? "0" : chartFormat(tick)}
              </Text>
            ))}
          </View>
          <View
            class="relative h-56 flex-1"
            onLayout={({ bounds }) => {
              const w = Math.round(bounds.size.width);
              if (w > 0 && w !== plotWidth()) plotWidth.set(w);
            }}
          >
            <Image
              src={buildChartSvg(c, hoverIdx, scheme())}
              accessibilityLabel={t("Chart")}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100%",
                height: "100%",
              }}
            />
            <View class="absolute inset-0 flex-row">
              {c.periods.map((ms, i) => (
                <View
                  class="flex-1"
                  onMouseEnter={() => hoverBucket.set(i)}
                  onPress={() => hoverBucket.set(i)}
                />
              ))}
            </View>
            {col && hoverIdx !== null ? (
              <View
                class="absolute top-2 min-w-[144px] rounded-xl border border-border/50 bg-popover px-2.5 py-2 shadow-lg flex-col gap-1"
                style={
                  frac <= 0.55
                    ? { left: `${Number((frac * 100).toFixed(2))}%`, marginLeft: 12 }
                    : { right: `${Number(((1 - frac) * 100).toFixed(2))}%`, marginRight: 12 }
                }
              >
                <Text class="text-xs text-muted-foreground mb-1">
                  {formatTooltipPeriod(col.bucketMs, usageWindow()?.untilMs ?? Date.now(), hourly, l)}
                </Text>
                {c.providers.map((provider) => (
                  <View class="flex-row items-center justify-between gap-3">
                    <View class="flex-row items-center gap-1.5">
                      <ProviderMark provider={provider} size={12} />
                      <Text class="text-xs text-muted-foreground">
                        {PROVIDER_LABELS[provider] ?? provider}
                      </Text>
                    </View>
                    <Text class="text-xs text-foreground tabular-nums">
                      {chartFormat(col.bands.find((b) => b.provider === provider)?.value ?? 0)}
                    </Text>
                  </View>
                ))}
                <View class="flex-row items-center justify-between gap-3 border-t border-border pt-1 mt-1">
                  <Text class="text-xs text-muted-foreground">{t("Total")}</Text>
                  <Text class="text-xs text-foreground tabular-nums">{chartFormat(col.total)}</Text>
                </View>
              </View>
            ) : null}
          </View>
        </View>
        <View class="flex-row pl-16">
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-left">
            {c.periods[0] !== undefined ? fmtPeriod(c.periods[0]) : ""}
          </Text>
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-center">
            {c.periods[Math.floor(c.periods.length / 2)] !== undefined
              ? fmtPeriod(c.periods[Math.floor(c.periods.length / 2)])
              : ""}
          </Text>
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-right">
            {c.periods[c.periods.length - 1] !== undefined
              ? fmtPeriod(c.periods[c.periods.length - 1])
              : ""}
          </Text>
        </View>
      </View>
    );
  };

  const windowCard = (kind: string, w: UsageLimitWindow, detail?: string) => {
    const now = Date.now();
    const remaining = Math.round(100 - Math.max(0, Math.min(100, w.usedPercent)));
    const showUsed = props.limitsShowUsed;
    const displayed = showUsed ? 100 - remaining : remaining;
    const pace = paceOfWindow(w, now);
    const timeLeft = paceRemainingPercent(w, now);
    const paceDisplayed = timeLeft === null ? null : showUsed ? 100 - timeLeft : timeLeft;
    const refill = formatRefillsIn(w, now);
    const color = providerColor(kind, scheme());
    const mutedTrack = scheme() === "dark" ? "#080808" : "#fafafa";
    const tint = mixHex(mutedTrack, color, 0.35);
    return (
      <View class="flex-col gap-1.5 rounded-lg border border-border/60 p-4">
        <View class="flex-row items-center gap-x-6">
        <View class="w-[176px] shrink-0 flex-col gap-1">
          <Text class="text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {w.label}
          </Text>
          <View class="flex-row items-baseline gap-2">
            <Text class="text-3xl font-semibold text-foreground tabular-nums">{String(displayed) + "%"}</Text>
            <Text class="text-sm text-muted-foreground">{showUsed ? t("used") : t("left")}</Text>
            {pace ? (
              <Icon
                name={pace === "ahead" ? "trending-up" : pace === "under" ? "trending-down" : "gauge"}
                size={14}
              />
            ) : null}
          </View>
        </View>
        <View class="relative flex-1 h-8 rounded-md bg-muted overflow-hidden">
          <View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: `${displayed}%`,
              backgroundColor: tint,
              borderRadius: 6,
            }}
          />
          {paceDisplayed !== null ? (
            <View
              style={{
                position: "absolute",
                left: `${Math.max(0, Math.min(100, paceDisplayed))}%`,
                top: 4,
                bottom: 4,
                width: 2,
                backgroundColor: scheme() === "dark" ? "#f5f5f5" : "#18181b",
                borderRadius: 1,
              }}
            />
          ) : null}
          <View class="flex-row items-center justify-end h-full pr-2">
            {refill ? (
              <View class="rounded-[4px] bg-background/85 px-1.5 py-0.5">
                <Text class="text-[11px] text-foreground tabular-nums">{refill}</Text>
              </View>
            ) : null}
          </View>
        </View>
        </View>
        {detail ? (
          <Text class="text-[11px] text-muted-foreground" style={{ numberOfLines: 1 }}>
            {detail}
          </Text>
        ) : null}
      </View>
    );
  };

  const limitsView = () => {
    const enabled = props.usageSources.filter((s) => s.enabled);
    if (!enabled.length) {
      return (
        <Text class="text-sm text-muted-foreground">
          {t("No provider on the selected environments reports subscription limits.")}
        </Text>
      );
    }
    const snapshots = limitsBySource();
    const sections: { kind: string; label: string; body: ReturnType<typeof windowCard>[]; note?: string }[] = [];
    const accounts: UsageLimitAccount[] = [];
    let anyLoaded = false;
    for (const src of enabled) {
      const snap = snapshots[src.id];
      if (!snap) continue;
      anyLoaded = true;
      if (snap.error) {
        sections.push({
          kind: "",
          label: src.label?.trim() || src.url,
          body: [],
          note: t("Could not read usage from this source."),
        });
        continue;
      }
      accounts.push(...snap.accounts);
    }
    // Accounts of one driver pool per window, weighted by plan capacity
    // (original collectLimitPools); a lone account renders as before.
    for (const pool of poolLimitAccounts(accounts)) {
      const kind = pool.driver === "claudeAgent" ? "claude" : pool.driver;
      const credits = pool.resetCredits?.available ?? 0;
      const notes: string[] = [];
      if (pool.unavailable) notes.push(pool.unavailable);
      if (credits > 0) {
        notes.push(
          credits === 1
            ? t("1 reset available")
            : t("%{count} resets available", { count: String(credits) }),
        );
      }
      sections.push({
        kind,
        label: PROVIDER_LABELS[kind] ?? (pool.plan?.trim() || pool.driver),
        body: pool.windows.map((w) =>
          windowCard(
            kind,
            {
              id: w.key,
              kind: w.kind,
              label: w.label,
              usedPercent: w.usedPercent,
              ...(w.resetsAt ? { resetsAt: w.resetsAt } : {}),
            },
            limitPoolDetail(w) ?? undefined,
          ),
        ),
        note: notes.length ? notes.join(" · ") : undefined,
      });
    }
    if (!anyLoaded) {
      return <Text class="text-sm text-muted-foreground">{t("Loading...")}</Text>;
    }
    if (!sections.length) {
      return (
        <Text class="text-sm text-muted-foreground">
          {t("No provider on the selected environments reports subscription limits.")}
        </Text>
      );
    }
    return (
      <View class="flex-col gap-8">
        {sections.map((s) => (
          <View class="flex-col gap-3">
            <View class="flex-row items-center gap-2">
              {s.kind ? <ProviderMark provider={s.kind} size={16} /> : null}
              <Text class="text-sm font-medium text-foreground">{s.label}</Text>
            </View>
            {s.body}
            {s.note ? <Text class="text-xs text-muted-foreground">{s.note}</Text> : null}
          </View>
        ))}
      </View>
    );
  };

  const modelTable = () => {
    const models = breakdownModels();
    const peak = breakdownPeak();
    const sch = scheme();
    return (
      <View>
        <View class="flex-row items-center border-b border-border text-xs text-muted-foreground">
          <Text class="w-9 pl-2 pr-3 py-2 text-left font-normal">#</Text>
          <Text class="flex-1 py-2 text-left font-normal">{t("Model")}</Text>
          <Text class="w-28 pl-6 py-2 text-right font-normal">{t("Cost")}</Text>
          <Text class="w-20 pl-6 py-2 text-right font-normal">{t("Share")}</Text>
          <Text class="w-28 pl-6 pr-2 py-2 text-right font-normal">{t("Tokens")}</Text>
        </View>
        {models.length ? (
          models.map((m, idx) => {
            const val = metric() === "cost" ? m.costUsd : m.processed;
            const hasBar = val > 0 && peak > 0;
            const share = modelShareOf(m);
            return (
              <View class="flex-row items-center border-b border-border/50 hover:bg-muted/50">
                <Text class="w-9 pl-2 pr-3 py-2.5 text-left text-xs text-muted-foreground tabular-nums">
                  {String(idx + 1)}
                </Text>
                <View class="flex-1 py-2.5 min-w-0">
                  <View class="flex-row items-center gap-2" onPress={() => selectedModel.set(m)}>
                    <ProviderMark provider={m.provider} size={14} />
                    <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
                      {m.model}
                    </Text>
                  </View>
                  {hasBar ? (
                    <View style={{ height: 2, maxWidth: 192, marginTop: 6 }}>
                      <View
                        style={{
                          height: 2,
                          width: `${Math.max(2, (val / peak) * 100)}%`,
                          backgroundColor: providerColor(m.provider, sch),
                          borderRadius: 1,
                        }}
                      />
                    </View>
                  ) : null}
                </View>
                <Text
                  class={
                    "w-28 pl-6 py-2.5 text-right text-sm tabular-nums " +
                    (m.costKnown ? "text-foreground" : "text-muted-foreground")
                  }
                >
                  {m.costKnown ? money(m.costUsd) : t("Unpriced")}
                </Text>
                <Text class="w-20 pl-6 py-2.5 text-right text-sm text-muted-foreground tabular-nums" style={{ numberOfLines: 1 }}>
                  {share === null ? "" : formatPercentShare(share, loc())}
                </Text>
                <Text class="w-28 pl-6 pr-2 py-2.5 text-right text-sm text-muted-foreground tabular-nums">
                  {formatTokenCount(m.processed)}
                </Text>
              </View>
            );
          })
        ) : (
          <Text class="py-6 text-center text-sm text-muted-foreground">
            {t("No activity in this window.")}
          </Text>
        )}
      </View>
    );
  };

  const timeTable = () => {
    const a = agg()!;
    const l = loc() ?? "";
    const hourly = usageWindow()?.hourly ?? false;
    const periods = enumeratePeriods(
      usageWindow()?.startMs ?? Date.now(),
      usageWindow()?.untilMs ?? Date.now(),
      hourly,
    );
    const byBucket = new Map(a.buckets.map((b) => [b.bucketMs, b]));
    const providers = activeProviders();
    const reversed = [...periods].reverse();
    return (
      <View>
        <View class="flex-row items-center border-b border-border text-xs text-muted-foreground">
          <Text class="flex-1 pl-2 py-2 text-left font-normal">{hourly ? t("Hour") : t("Day")}</Text>
          {providers.map((p) => (
            <Text class="w-28 pl-4 py-2 text-right font-normal">{PROVIDER_LABELS[p] ?? p}</Text>
          ))}
          <Text class="w-28 pl-4 py-2 text-right font-normal">{t("Total")}</Text>
          <Text class="w-28 pl-4 pr-2 py-2 text-right font-normal">{t("Tokens")}</Text>
        </View>
        {reversed.length ? (
          reversed.map((ms) => {
            const bp = byBucket.get(ms);
            let totalCost = 0;
            let totalTokens = 0;
            for (const p of providers) {
              totalCost += bp?.byProvider[p]?.cost ?? 0;
              totalTokens += bp?.byProvider[p]?.tokens ?? 0;
            }
            return (
              <View class="flex-row items-center border-b border-border/50 hover:bg-muted/50">
                <Text class="flex-1 pl-2 py-2 text-sm text-foreground">
                  {hourly ? formatHourShort(ms, l) : formatDayShort(ms, l)}
                </Text>
                {providers.map((p) => (
                  <Text class="w-28 pl-4 py-2 text-right text-sm text-muted-foreground tabular-nums">
                    {money(bp?.byProvider[p]?.cost ?? 0)}
                  </Text>
                ))}
                <Text class="w-28 pl-4 py-2 text-right text-sm text-foreground tabular-nums">
                  {money(totalCost)}
                </Text>
                <Text class="w-28 pl-4 pr-2 py-2 text-right text-sm text-muted-foreground tabular-nums">
                  {formatTokenCount(totalTokens)}
                </Text>
              </View>
            );
          })
        ) : (
          <Text class="py-6 text-center text-sm text-muted-foreground">
            {t("No activity in this window.")}
          </Text>
        )}
      </View>
    );
  };

  const overviewView = () => {
    const a = agg()!;
    const hourly = Boolean(usageWindow()?.hourly);
    const totals = a.totals;
    const sch = scheme();
    const typeSegs: ShareSegment[] =
      metric() === "cost"
        ? [
            { label: t("Input"), value: totals.costInput, color: inkColor(60, sch) },
            { label: t("Cache read"), value: totals.costCacheRead, color: inkColor(30, sch) },
            { label: t("Cache write"), value: totals.costCacheWrite, color: inkColor(72, sch) },
            { label: t("Output"), value: totals.costOutput, color: inkColor(100, sch) },
          ]
        : [
            { label: t("Input"), value: totals.input, color: inkColor(60, sch) },
            { label: t("Cache read"), value: totals.cachedInput, color: inkColor(30, sch) },
            { label: t("Cache write"), value: totals.cacheWrite, color: inkColor(72, sch) },
            { label: t("Output"), value: totals.output, color: inkColor(100, sch) },
          ];
    const totalMetrics: [string, string][] = [
      [t("Processed tokens"), formatTokenCount(totals.processed)],
      [t("Cached input"), formatTokenCount(totals.cachedInput)],
      [t("Uncached input"), formatTokenCount(totals.input)],
      [t("Output"), formatTokenCount(totals.output)],
      [t("Cache savings"), money(totals.cacheSavingsUsd)],
    ];
    return (
      <View class="flex-col gap-6">
        <View class="flex-row gap-6">
          <View class="w-72 shrink-0 flex-col gap-5">
            <View class="flex-col gap-1">
              <Text class="text-4xl font-semibold text-foreground tabular-nums">
                {metric() === "cost" ? money(totals.costUsd) : formatTokenCount(totals.processed)}
              </Text>
              <View class="flex-row items-center gap-1">
                <Text class="text-xs text-muted-foreground">
                  {metric() === "cost"
                    ? t("%{sessions} · API estimate", { sessions: sessionText(a.sessions) })
                    : sessionText(a.sessions)}
                </Text>
                {metric() === "cost" && a.unpricedShare > 0 ? (
                  <Button
                    class="size-4 items-center justify-center"
                    accessibilityLabel={t("Unpriced usage details")}
                    tooltip={t("API estimate excludes %{share} unpriced records.", {
                      share: formatPercentShare(a.unpricedShare, loc()),
                    })}
                    onPress={() => {}}
                  >
                    <Icon name="info" size={12} />
                  </Button>
                ) : null}
              </View>
            </View>
            {rankedProviders().map((p) => (
              <View class="flex-col gap-1">
                <View class="flex-row items-baseline justify-between gap-4">
                  <View class="flex-row items-center gap-2 min-w-0">
                    <View
                      class="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: providerColor(p.provider, sch) }}
                    />
                    <ProviderMark provider={p.provider} size={16} />
                    <View class="flex-row items-baseline gap-1.5 min-w-0">
                      <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
                        {PROVIDER_LABELS[p.provider] ?? p.provider}
                      </Text>
                      <Text class="text-[11px] text-muted-foreground tabular-nums shrink-0">
                        {sessionText(p.sessions)}
                      </Text>
                    </View>
                  </View>
                  <Text class="text-sm font-medium text-foreground tabular-nums shrink-0">
                    {metric() === "cost" ? money(p.costUsd) : formatTokenCount(p.processed)}
                  </Text>
                </View>
                <Text class="text-xs text-muted-foreground">
                  {metric() === "cost"
                    ? t("%{share} of cost · %{tokens} tokens", {
                        share: formatPercentShare(providerShareOf(p.provider), loc()),
                        tokens: formatTokenCount(p.processed),
                      })
                    : t("%{share} of tokens · %{cost}", {
                        share: formatPercentShare(providerShareOf(p.provider), loc()),
                        cost: money(p.costUsd),
                      })}
                </Text>
              </View>
            ))}
          </View>
          <View class="flex-1 min-w-0 flex-col gap-3">
            <Text class="text-sm font-medium text-foreground">
              {hourly
                ? metric() === "tokens"
                  ? t("Hourly processed tokens")
                  : t("Hourly cost")
                : metric() === "tokens"
                  ? t("Daily processed tokens")
                  : t("Daily cost")}
            </Text>
            {chartView()}
          </View>
        </View>

        <View class="flex-col gap-2">
          <Text class="text-sm font-medium text-foreground">{t("Totals")}</Text>
          <View class="flex-row flex-wrap gap-x-6 gap-y-4 pt-1">
            {totalMetrics.map(([label, value]) => (
              <View class="flex-col gap-0.5 flex-1 min-w-[140px]">
                <Text class="text-xs text-muted-foreground">{label}</Text>
                <Text class="text-base font-medium text-foreground tabular-nums">{value}</Text>
              </View>
            ))}
          </View>
        </View>

        {totals.processed > 0 ? (
          <View class="flex-row flex-wrap gap-x-12 gap-y-8">
            <View class="w-1/2" style={{ minWidth: 300 }}>
              <UsageShareBar
                label={metric() === "cost" ? t("Cost by type") : t("Tokens by type")}
                segments={typeSegs}
                format={metric() === "cost" ? money : formatTokenCount}
              />
            </View>
          </View>
        ) : null}

        <View class="flex-col gap-3">
          <View class="flex-row items-center justify-between gap-3">
            <Text class="flex-1 text-sm font-medium text-foreground">{t("Breakdown")}</Text>
            {toggleGroup([
              {
                key: "model",
                label: t("Model"),
                selected: breakdownMode() === "model",
                onPress: () => breakdownMode.set("model"),
              },
              {
                key: "time",
                label: hourly ? t("Hour") : t("Day"),
                selected: breakdownMode() === "time",
                onPress: () => breakdownMode.set("time"),
              },
            ])}
          </View>
          {breakdownMode() === "model" ? modelTable() : timeTable()}
        </View>
      </View>
    );
  };

  return (
    <View
      class="items-center justify-center bg-background/60"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 70,
      }}
      onPress={props.onClose}
    >
      <View
        class="w-[1280px] max-w-[94%] bg-background border border-border rounded-2xl shadow-2xl overflow-hidden flex-col"
        style={{ height: 960, maxHeight: "92%" }}
      >
        <View class="flex-row items-center gap-3 h-12 border-b border-border pl-5 pr-2 shrink-0">
          <Text class="text-sm font-medium text-muted-foreground">{t("Usage")}</Text>
          <Text class="text-sm text-muted-foreground">/</Text>
          <Menu
            trigger={
              <View
                class="flex-row items-center gap-1 rounded-md px-1 py-1 hover:bg-accent"
                accessibilityLabel={t("Usage environment filter")}
              >
                <Text class="text-sm text-muted-foreground">{envFilterLabel()}</Text>
                <Icon name="chevron-down" size={14} />
              </View>
            }
            popupClass="min-w-44 rounded-lg bg-popover border border-border p-1 shadow-lg"
          >
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
              onSelect={() => {
                selectedEnv.set("all");
                recompute();
              }}
            >
              <View class="size-[18px] items-center justify-center">
                {selectedEnv() === "all" ? <Icon name="check" size={14} /> : null}
              </View>
              <Text>{t("All environments")}</Text>
            </MenuItem>
            <MenuSeparator class="my-1 h-px bg-border" />
            {envScans().map((entry) => (
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                onSelect={() => {
                  selectedEnv.set(entry.id);
                  recompute();
                }}
              >
                <View class="size-[18px] items-center justify-center">
                  {selectedEnv() === entry.id ? <Icon name="check" size={14} /> : null}
                </View>
                <Text class="flex-1" style={{ numberOfLines: 1 }}>
                  {entry.id === "local" ? t("This machine (local scan)") : entry.label}
                </Text>
                {entry.summary === null ? (
                  <Text class="text-xs text-muted-foreground">{t("Unavailable")}</Text>
                ) : null}
              </MenuItem>
            ))}
          </Menu>
          <Text class="text-sm text-muted-foreground">/</Text>
          <Menu
            trigger={
              <View class="flex-row items-center gap-1 rounded-md px-1 py-1 hover:bg-accent">
                <Text class="text-sm text-foreground">{providerFilterLabel()}</Text>
                <Icon name="chevron-down" size={14} />
              </View>
            }
            popupClass="min-w-48 rounded-lg bg-popover border border-border p-1 shadow-md"
          >
            <MenuItem
              class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
              onSelect={() => {
                savePrefs({ hiddenProviders: [] });
                recompute();
              }}
            >
              <View class="size-[18px] items-center justify-center">
                {prefs().hiddenProviders.length === 0 ? <Icon name="check" size={14} /> : null}
              </View>
              <Text>{t("All providers")}</Text>
            </MenuItem>
            <MenuSeparator class="my-1 h-px bg-border" />
            {PROVIDER_ORDER.map((provider) => (
              <MenuItem
                class="flex-row items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-foreground hover:bg-accent"
                onSelect={() => toggleProvider(provider)}
              >
                <View class="size-[18px] items-center justify-center">
                  {prefs().hiddenProviders.includes(provider) ? null : (
                    <Icon name="check" size={14} />
                  )}
                </View>
                <ProviderMark provider={provider} size={14} />
                <Text>{PROVIDER_LABELS[provider] ?? provider}</Text>
              </MenuItem>
            ))}
          </Menu>
          <View class="flex-1" />
          <View class="flex-row items-center gap-2">
            {metric() !== "limits"
              ? toggleGroup(
                  WINDOW_OPTIONS.map((o) => ({
                    key: String(o.days),
                    label: t(o.label),
                    selected: prefs().windowDays === o.days,
                    shortcut: "mod+shift+" + String(WINDOW_OPTIONS.indexOf(o) + 1),
                    onPress: () => selectWindow(o.days),
                  })),
                )
              : null}
            {toggleGroup(
              METRIC_OPTIONS.map((o) => ({
                key: o.value,
                label: t(o.label),
                selected: metric() === o.value,
                shortcut: o.shortcut,
                onPress: () => selectMetric(o.value),
              })),
            )}
            {metric() === "limits" && limitsHasCodex() ? (
              <Button
                class="h-7 px-2 flex-row items-center gap-1 rounded-md border border-border hover:bg-accent"
                accessibilityLabel={t("Manage usage")}
                onPress={() => void openExternalUrl(CHATGPT_USAGE_URL)}
              >
                <Text class="text-xs text-foreground">{t("Manage usage")}</Text>
                <Icon name="external-link" size={12} />
              </Button>
            ) : null}
            <Button
              class="size-7 items-center justify-center rounded-md hover:bg-accent"
              accessibilityLabel={metric() === "limits" ? t("Refresh limits") : t("Refresh usage")}
              disabled={loading()}
              onPress={() => {
                if (metric() === "limits") void loadLimits();
                else void loadAll(true);
              }}
            >
              <Icon name="refresh-cw" size={16} />
            </Button>
          </View>
          <Button
            testID="usage-close"
            class="size-7 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Close")}
            onPress={props.onClose}
          >
            <Icon name="x" size={16} />
          </Button>
        </View>

        <Scroll class="flex-1">
          <View class="w-full items-center px-6">
            <View class="w-full max-w-[1024px] flex-col gap-6 pt-6 pb-12">
              {metric() === "limits" ? (
                limitsView()
              ) : loading() && !agg() ? (
                skeletonView()
              ) : loadError() && !agg() ? (
                <View class="py-16 items-center">
                  <Text class="text-sm text-muted-foreground">{loadError()}</Text>
                </View>
              ) : agg() ? (
                <View class="flex-col gap-6">
                  {accessNoticeText() ? (
                    <Text class="text-sm text-muted-foreground">{accessNoticeText()}</Text>
                  ) : null}
                  {overviewView()}
                </View>
              ) : null}
            </View>
          </View>
        </Scroll>
      </View>
      {selectedModel() ? (
        <UsageModelDialog
          model={selectedModel()!}
          summary={scan()}
          window={usageWindow()}
          overrides={overrides()}
          metric={metric() === "tokens" ? "tokens" : "cost"}
          shareText={
            selectedModel()!.costKnown && agg() && agg()!.totals.costUsd > 0
              ? formatPercentShare(selectedModel()!.costUsd / agg()!.totals.costUsd, loc())
              : null
          }
          money={money}
          onClose={() => selectedModel.set(null)}
          onSavePrice={(model, price) => {
            const next = { ...overrides() };
            if (price) next[model] = price;
            else delete next[model];
            overrides.set(next);
            void savePriceOverrides(next).then(() => recompute());
            selectedModel.set(null);
          }}
        />
      ) : null}
    </View>
  );
}

function UsageModelDialog(props: {
  model: UsageModelTotal;
  summary: UsageSummary | null;
  window: UsageWindow | null;
  overrides: PriceOverrides;
  metric: "cost" | "tokens";
  shareText: string | null;
  money: (v: number) => string;
  onClose: () => void;
  onSavePrice: (model: string, price: ModelRates | null) => void;
}) {
  const sch = colorScheme();
  const editing = signal(false);
  const dialogPlotWidth = signal(656);
  const current = props.overrides[props.model.model] ?? null;
  const fallback = null as ModelRates | null;
  const inDraft = signal(current ? String(current.input) : fallback ? String(fallback.input) : "");
  const outDraft = signal(current ? String(current.output) : fallback ? String(fallback.output) : "");
  const readDraft = signal(
    current ? String(current.cacheRead) : fallback ? String(fallback.cacheRead) : "",
  );
  const writeDraft = signal(
    current ? String(current.cacheWrite) : fallback ? String(fallback.cacheWrite) : "",
  );
  const parseDraft = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const save = () => {
    const input = parseDraft(inDraft());
    const output = parseDraft(outDraft());
    const cacheRead = parseDraft(readDraft());
    const cacheWrite = parseDraft(writeDraft());
    if (input === null || output === null || cacheRead === null || cacheWrite === null) {
      props.onSavePrice(props.model.model, null);
      return;
    }
    props.onSavePrice(props.model.model, { input, output, cacheRead, cacheWrite });
  };
  const field = (label: string, draft: () => string, set: (v: string) => void) => (
    <View class="flex-col gap-1 flex-1">
      <Text class="text-xs text-muted-foreground">{label}</Text>
      <Input
        value={draft()}
        onChange={(e) => set(e.value)}
        accessibilityLabel={label}
        class="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground"
      />
    </View>
  );

  const m = props.model;
  const pricedTokens = m.processed - m.unpricedTokens;
  const perMillion =
    pricedTokens > 0 && m.costKnown ? props.money((m.costUsd / pricedTokens) * 1e6) : null;
  const hitInput = m.input + m.cachedInput + m.cacheWrite;
  const hitRate = hitInput > 0 ? m.cachedInput / hitInput : null;
  const stats: [string, string][] = [
    [t("Cost"), m.costKnown ? props.money(m.costUsd) : t("Unpriced")],
    [t("Tokens"), formatTokenCount(m.processed)],
  ];
  if (perMillion !== null) stats.push([t("Per 1M tokens"), perMillion]);
  if (hitRate !== null) stats.push([t("Cache hit"), formatPercentShare(hitRate)]);

  const dialogChart = () => {
    const sc = props.summary;
    const win = props.window;
    if (!sc || !win) return <View />;
    const hourly = win.hourly;
    const periods = enumeratePeriods(win.startMs, win.untilMs, hourly);
    const useTokens = !m.costKnown || props.metric === "tokens";
    const byBucket = new Map<number, number>();
    for (const b of sc.buckets) {
      if (b.provider !== m.provider || b.model !== m.model) continue;
      const v = useTokens
        ? b.totals.uncachedInputTokens +
          b.totals.cachedInputTokens +
          b.totals.cacheCreationTokens +
          b.totals.outputTokens
        : b.costUsd;
      const ms = bucketMsOf(b);
      byBucket.set(ms, (byBucket.get(ms) ?? 0) + v);
    }
    const values = periods.map((ms) => byBucket.get(ms) ?? 0);
    const c = buildChart(
      periods,
      [{ provider: m.provider, values, total: values.reduce((s, v) => s + v, 0) }],
      [m.provider],
      useTokens ? 1 : 0.01,
      Math.max(200, Math.round(dialogPlotWidth())),
      224,
    );
    const fmt = (v: number) => (useTokens ? formatTokenCount(v) : props.money(v));
    let locStr = "";
    try {
      locStr = locale() ?? "";
    } catch {}
    return (
      <View class="flex-col gap-1">
        <View class="flex-row gap-2">
          <View class="relative h-56 w-14 shrink-0">
            {c.scale.ticks.map((tick) => (
              <Text
                class="absolute text-[10px] text-muted-foreground tabular-nums"
                style={{
                  right: 0,
                  top: `${Number(((chartValueToY(tick, c.scale.max, c.viewH) / c.viewH) * 100).toFixed(2))}%`,
                  marginTop: -6,
                }}
              >
                {tick === 0 ? "0" : fmt(tick)}
              </Text>
            ))}
          </View>
          <View
            class="relative h-56 flex-1"
            onLayout={({ bounds }) => {
              const w = Math.round(bounds.size.width);
              if (w > 0 && w !== dialogPlotWidth()) dialogPlotWidth.set(w);
            }}
          >
            <Image
              src={buildChartSvg(c, null, sch)}
              accessibilityLabel={t("Chart")}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100%",
                height: "100%",
              }}
            />
          </View>
        </View>
        <View class="flex-row pl-16">
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-left">
            {c.periods[0] !== undefined ? (hourly ? formatHourShort(c.periods[0], locStr) : formatDayShort(c.periods[0], locStr)) : ""}
          </Text>
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-center">
            {c.periods[Math.floor(c.periods.length / 2)] !== undefined
              ? hourly
                ? formatHourShort(c.periods[Math.floor(c.periods.length / 2)], locStr)
                : formatDayShort(c.periods[Math.floor(c.periods.length / 2)], locStr)
              : ""}
          </Text>
          <Text class="flex-1 text-[10px] text-muted-foreground uppercase text-right">
            {c.periods[c.periods.length - 1] !== undefined
              ? hourly
                ? formatHourShort(c.periods[c.periods.length - 1], locStr)
                : formatDayShort(c.periods[c.periods.length - 1], locStr)
              : ""}
          </Text>
        </View>
      </View>
    );
  };

  const costTypeSegs: ShareSegment[] = [
    { label: t("Input"), value: m.costInput, color: inkColor(60, sch) },
    { label: t("Cache read"), value: m.costCacheRead, color: inkColor(30, sch) },
    { label: t("Cache write"), value: m.costCacheWrite, color: inkColor(72, sch) },
    { label: t("Output"), value: m.costOutput, color: inkColor(100, sch) },
  ];
  const tokenTypeSegs: ShareSegment[] = [
    { label: t("Input"), value: m.input, color: inkColor(60, sch) },
    { label: t("Cache read"), value: m.cachedInput, color: inkColor(30, sch) },
    { label: t("Cache write"), value: m.cacheWrite, color: inkColor(72, sch) },
    { label: t("Output"), value: m.output, color: inkColor(100, sch) },
  ];

  const unpricedNote =
    m.unpricedTokens > 0
      ? Math.round(m.unpricedTokens) === 1
        ? t("%{tokens} token has no known price", { tokens: formatTokenCount(m.unpricedTokens) })
        : t("%{tokens} tokens have no known price", { tokens: formatTokenCount(m.unpricedTokens) })
      : null;

  return (
    <View
      class="absolute inset-0 items-center justify-center bg-background/60"
      style={{ zIndex: 80 }}
      onPress={props.onClose}
    >
      <View
        class="w-[768px] max-w-[94%] rounded-2xl border border-border bg-background shadow-2xl overflow-hidden flex-col"
        style={{ height: 640, maxHeight: "92%" }}
      >
        <View class="flex-col gap-2 px-6 pt-6 pb-3">
          <View class="flex-row items-center gap-2">
            <ProviderMark provider={m.provider} size={20} />
            <Text class="flex-1 text-xl font-semibold text-foreground leading-snug" style={{ numberOfLines: 2 }}>
              {m.model}
            </Text>
            <Button
              testID="usage-model-close"
              class="size-8 items-center justify-center rounded-md hover:bg-accent shrink-0"
              accessibilityLabel={t("Close")}
              onPress={props.onClose}
            >
              <Icon name="x" size={16} />
            </Button>
          </View>
          <Text class="text-sm text-muted-foreground">
            {(PROVIDER_LABELS[m.provider] ?? m.provider) +
              (props.shareText ? " · " + t("%{share} of cost", { share: props.shareText }) : "")}
          </Text>
        </View>
        <Scroll class="flex-1">
          <View class="flex-col gap-8 px-6 pt-1 pb-6">
            <View class="flex-row flex-wrap gap-x-6 gap-y-4">
              {stats.map(([label, value]) => (
                <View class="flex-col gap-0.5 flex-1 min-w-[140px]">
                  <Text class="text-xs text-muted-foreground">{label}</Text>
                  <Text class="text-2xl font-semibold text-foreground tabular-nums">{value}</Text>
                </View>
              ))}
            </View>
            {dialogChart()}
            <View class="flex-row flex-wrap gap-x-10 gap-y-8">
              {m.costKnown ? (
                <View class="w-1/2" style={{ minWidth: 260 }}>
                  <UsageShareBar label={t("Cost by type")} segments={costTypeSegs} format={props.money} />
                </View>
              ) : null}
              <View class="w-1/2" style={{ minWidth: 260 }}>
                <UsageShareBar label={t("Tokens by type")} segments={tokenTypeSegs} format={formatTokenCount} />
              </View>
            </View>
            {editing() ? (
              <View class="flex-col gap-3 border-t border-border/60 pt-4">
                <Text class="text-sm font-medium text-foreground">{t("Price per 1M tokens (USD)")}</Text>
                <View class="flex-row gap-2">
                  {field(t("Input"), inDraft, (v) => inDraft.set(v))}
                  {field(t("Output"), outDraft, (v) => outDraft.set(v))}
                </View>
                <View class="flex-row gap-2">
                  {field(t("Cache read"), readDraft, (v) => readDraft.set(v))}
                  {field(t("Cache write"), writeDraft, (v) => writeDraft.set(v))}
                </View>
                <Text class="text-[11px] text-muted-foreground">
                  {t("Leave all fields empty to clear the override and use published rates.")}
                </Text>
                <View class="flex-row justify-end gap-2">
                  <Button
                    class="h-8 px-3 items-center justify-center rounded-md border border-border hover:bg-accent"
                    accessibilityLabel={t("Cancel")}
                    onPress={() => editing.set(false)}
                  >
                    <Text class="text-xs text-foreground">{t("Cancel")}</Text>
                  </Button>
                  <Button
                    class="h-8 px-3 items-center justify-center rounded-md bg-primary"
                    accessibilityLabel={t("Set price")}
                    onPress={save}
                  >
                    <Text class="text-xs font-medium text-primary-foreground">{t("Set price")}</Text>
                  </Button>
                </View>
              </View>
            ) : null}
          </View>
        </Scroll>
        <View class="flex-row items-center gap-3 px-6 py-4">
          {unpricedNote ? (
            <Text class="flex-1 text-xs text-muted-foreground">{unpricedNote}</Text>
          ) : (
            <View class="flex-1" />
          )}
          <Button
            class="h-8 px-3 items-center justify-center rounded-md bg-primary"
            accessibilityLabel={t("Set price")}
            onPress={() => editing.set(true)}
          >
            <Text class="text-xs font-medium text-primary-foreground">{t("Set price")}</Text>
          </Button>
        </View>
      </View>
    </View>
  );
}
