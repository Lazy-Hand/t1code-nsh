import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  catalogProviderVisible,
  errorText,
  fetchModelCatalog,
  loadCatalogCache,
  withReplayProvider,
  effortLabel,
  PERMISSION_MODE_LABELS,
  type ModelCatalog,
  type ModelSelection,
  type CatalogProviderInstanceFilter,
  type PermissionMode,
} from "./agent";
import type { EnvironmentRecord } from "./persistence";
import { brandIconName, Icon } from "./Icon";
import { t } from "./i18n";
import { REPLAY_PROVIDER } from "./replay";

function favoriteKey(sel: ModelSelection): string {
  return `${sel.providerID}/${sel.modelID}`;
}

const MODE_ORDER: PermissionMode[] = ["supervised", "auto-edits", "full"];

export function ModelPicker(props: {
  selected: ModelSelection | null;
  favorites: string[];
  permissionMode: PermissionMode;
  scheme?: "light" | "dark";
  onSelect: (sel: ModelSelection) => void;
  onToggleFavorite: (key: string) => void;
  onPermissionMode: (mode: PermissionMode) => void;
  onClose: () => void;
  providerInstances?: CatalogProviderInstanceFilter[];
  /** SSH environment of the open thread; catalog comes from its serve. */
  env?: EnvironmentRecord;
}) {
  // Replay models are local data: show them immediately, then merge
  // in the server catalog when it arrives (instead of a blank list
  // while discovery + serve startup + catalog fetch run).
  const catalog = signal<ModelCatalog | null>({
    providers: [REPLAY_PROVIDER],
    connected: ["replay"],
    defaults: {},
    offline: true,
  });
  const serverDone = signal(false);
  const error = signal("");
  const query = signal("");
  const rail = signal("");
  effect(() => {
    const env = props.env;
    let cancelled = false;
    if (env) rail.set("");
    void (async () => {
      // 1) Instant cached snapshot (real providers from last session),
      // merged over the synchronous replay-only initial catalog.
      // Skipped for SSH environments: the disk cache is the local
      // machine's catalog, not the remote one's.
      if (!env) {
        try {
          const cached = await loadCatalogCache();
          if (!cancelled && cached) catalog.set(withReplayProvider(cached));
        } catch {
          // no cache yet: replay-only is fine
        }
      }
      // 2) Fresh server catalog when it arrives.
      try {
        const cat = env ? await fetchModelCatalog({ env }) : await fetchModelCatalog();
        if (cancelled) return;
        const alreadyRich = (catalog()?.providers.length ?? 0) > 1;
        if (!(cat.offline && alreadyRich)) catalog.set(cat);
        serverDone.set(true);
        if (!rail()) {
          rail.set(
            props.selected?.providerID ??
              cat.connected[0] ??
              cat.providers[0]?.id ??
              "favorites",
          );
        }
      } catch (e) {
        if (!cancelled) {
          error.set(errorText(e));
          serverDone.set(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  });
  const STDIO_CATALOG_IDS = new Set(["claudeAgent", "codex", "pi", "fx", "kiro", "antigravity", "custom"]);
  const isOpenCodeSubProvider = (id: string) =>
    !STDIO_CATALOG_IDS.has(id) && !id.startsWith("acp:") && id !== REPLAY_PROVIDER.id;
  const railKeyFor = (providerId: string) =>
    isOpenCodeSubProvider(providerId) ? "opencode" : providerId;
  const instanceForProvider = (providerId: string) => {
    const list = (props.providerInstances ?? []).filter((i) => i.enabled !== false);
    if (providerId.startsWith("acp:")) {
      const agentId = providerId.slice(4);
      return list.find((i) => i.driver === "acpRegistry" && (i.agentId === agentId || i.id === agentId));
    }
    if (providerId === "claudeAgent") {
      return list.find((i) => i.driver === "claudeAgent" || i.driver === "claude");
    }
    if (STDIO_CATALOG_IDS.has(providerId)) {
      return list.find((i) => i.driver === providerId);
    }
    return list.find((i) => i.driver === "opencode") ?? list.find((i) => i.id === providerId);
  };
  const modelsForProvider = (provider: { id: string; models: { id: string; label: string }[] }) => {
    const inst = instanceForProvider(provider.id);
    const isStdio = STDIO_CATALOG_IDS.has(provider.id) || provider.id.startsWith("acp:");
    const hidden = new Set(inst?.hiddenModels ?? []);
    const keyOf = (modelId: string) =>
      inst?.driver === "opencode" && !isStdio ? `${provider.id}/${modelId}` : modelId;
    const built = provider.models.filter((m) => !hidden.has(keyOf(m.id)));
    const includeCustoms =
      inst !== undefined &&
      (inst.driver !== "opencode" ? true : provider.id === "opencode");
    const customs = includeCustoms
      ? (inst.customModels ?? []).filter((c) => !hidden.has(c.slug))
      : [];
    return [
      ...built.map((m) => ({ id: m.id, label: m.label })),
      ...customs.map((c) => ({ id: c.slug, label: c.name || c.slug })),
    ];
  };
  const visibleProviders = () => {
    const cat = catalog();
    if (!cat) return [];
    const base = cat.connected.length
      ? cat.providers.filter((p) => cat.connected.includes(p.id))
      : cat.providers;
    // Only providers the user added (enabled instances in Settings >
    // Providers) show; Replay stays only as the offline fallback.
    const filtered = base.filter((p) =>
      catalogProviderVisible(p.id, props.providerInstances),
    );
    const nonReplay = filtered.filter((p) => p.id !== REPLAY_PROVIDER.id);
    return nonReplay.length ? nonReplay : filtered;
  };
  const railTabs = () => {
    const seen = new Set<string>();
    const out: { id: string; name: string }[] = [];
    for (const p of visibleProviders()) {
      const key = railKeyFor(p.id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: key,
        name: key === "opencode" ? "OpenCode" : p.name,
      });
    }
    return out;
  };
  const effectiveRail = () => {
    const tabs = railTabs();
    const raw = rail() || props.selected?.providerID || "";
    const wanted = raw === "favorites" ? "favorites" : raw ? railKeyFor(raw) : "";
    if (wanted === "favorites") return "favorites";
    if (tabs.some((tab) => tab.id === wanted)) return wanted;
    return tabs[0]?.id ?? "favorites";
  };
  // Effort bar binds the SELECTED model's traits (original
  // ComposerEffortBar in the picker footer; hover does not change it —
  // ModelPickerContent picks a highlighted model first when moving focus
  // to the effort controls). Picker stays open when a level is chosen.
  // Custom models carry editor-defined option descriptors; the picker
  // effort axis consumes the effort-like select descriptor (original
  // composer renders descriptors as options; NSH effort bar is one axis).
  const customSelEntry = () => {
    const sel = props.selected;
    if (!sel) return null;
    const inst = instanceForProvider(sel.providerID);
    const c = inst?.customModels?.find((x) => x.slug === sel.modelID);
    const selectable = (c?.descriptors ?? []).filter(
      (d) => d.type === "select" && (d.options?.length ?? 0) > 0,
    );
    const desc =
      selectable.find((d) =>
        ["variant", "effort", "reasoningEffort", "thinking", "reasoning"].includes(d.id),
      ) ?? selectable[0];
    if (!desc?.options?.length) return null;
    return {
      efforts: desc.options.map((o) => o.id),
      effortDefault: desc.currentValue ?? desc.options.find((o) => o.isDefault)?.id,
    };
  };
  const selEntry = () => {
    const sel = props.selected;
    if (!sel || !catalog()) return customSelEntry();
    return (
      catalog()!.providers
        .find((p) => p.id === sel.providerID)
        ?.models.find((m) => m.id === sel.modelID) ??
      customSelEntry()
    );
  };
  const effortLevels = (): string[] => selEntry()?.efforts ?? [];
  const effortCurrent = () => {
    const sel = props.selected;
    const entry = selEntry() as { effortDefault?: string } | null;
    if (sel?.effort && sel.effort !== "default") return sel.effort;
    return entry?.effortDefault ?? sel?.effort ?? "default";
  };
  // Flattened visible rows in display order (original visibleModels);
  // the first nine carry ⌘N jump labels and mod+1..9 selection.
  const visibleRows = (): {
    provider: ReturnType<typeof visibleProviders>[number];
    model: { id: string; label: string };
    jumpIndex: number;
  }[] => {
    const rail = effectiveRail();
    const q = query().trim().toLowerCase();
    const rows: ReturnType<typeof visibleRows> = [];
    let jump = 0;
    for (const provider of visibleProviders()) {
      if (rail !== "favorites" && railKeyFor(provider.id) !== rail) continue;
      for (const model of modelsForProvider(provider)) {
        const key = `${provider.id}/${model.id}`;
        if (rail === "favorites" && !props.favorites.includes(key)) continue;
        if (
          q &&
          !model.label.toLowerCase().includes(q) &&
          !provider.name.toLowerCase().includes(q) &&
          !model.id.toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({ provider, model, jumpIndex: jump < 9 ? jump : -1 });
        jump += 1;
      }
    }
    return rows;
  };
  for (let i = 1; i <= 9; i++) {
    keymap.bind(`mod+${i}`, () => {
      const row = visibleRows()[i - 1];
      if (!row) return;
      props.onSelect({
        providerID: row.provider.id,
        modelID: row.model.id,
        label: row.model.label,
      });
    });
  }
  return (
    <View class="w-[480px] h-[346px] border border-border bg-popover rounded-lg shadow-xl flex-row overflow-hidden">
      <View class="w-[52px] shrink-0 border-r border-border flex-col items-center py-2 gap-1">
        <Button
          class={`size-9 items-center justify-center rounded-lg ${
            effectiveRail() === "favorites" ? "bg-accent" : "hover:bg-accent"
          }`}
          accessibilityLabel={t("Favorites")}
          onPress={() => rail.set("favorites")}
        >
          <Icon name="star" size={17} color="#d97706" />
        </Button>
        {railTabs().map((provider) => (
          <Button
            class={`size-9 items-center justify-center rounded-lg ${
              effectiveRail() === provider.id
                ? "bg-accent"
                : "hover:bg-accent"
            }`}
            accessibilityLabel={provider.name}
            onPress={() => rail.set(provider.id)}
          >
            {brandIconName(provider.id) ? (
              <Icon name={brandIconName(provider.id)!} size={18} scheme={props.scheme} />
            ) : (
              <Text class="text-xs font-bold text-foreground">
                {provider.name.slice(0, 1)}
              </Text>
            )}
          </Button>
        ))}
        <View class="flex-1" />
        <Button
          class="size-9 items-center justify-center rounded-lg hover:bg-accent"
          accessibilityLabel={t("Add provider")}
        >
          <Icon name="plus" size={17} />
        </Button>
      </View>
      <View class="flex-1">
        <View class="flex-row items-center gap-2 px-3 h-11 border-b border-border">
          <Icon name="search" size={15} />
          <Input
            value={query()}
            onChange={(e) => query.set(e.value)}
            placeholder={t("Search models...")}
            class="flex-1 text-sm"
            accessibilityLabel={t("Search models")}
          />
        </View>
        <Scroll class="flex-1">
          <View class="py-1.5 pl-1.5 pr-3 gap-0.5">
            {serverDone() && catalog()?.offline ? (
              <Text class="text-xs text-muted-foreground px-2 pt-2">
                {t("Server unavailable — replay models work offline.%{reasonSuffix}", {
                  reasonSuffix: catalog()?.offlineReason
                    ? ` (${catalog()!.offlineReason})`
                    : "",
                })}
              </Text>
            ) : null}
            {error() && !catalog() ? (
              <View class="px-2 py-3 gap-1">
                <Text class="text-sm text-foreground">{t("Models unavailable")}</Text>
                <Text class="text-xs text-muted-foreground">{error()}</Text>
                <Text class="text-xs text-muted-foreground">
                  {t("Start a chat first so the OpenCode server is running, then reopen this picker.")}
                </Text>
              </View>
            ) : !catalog() ? (
              <Text class="text-sm text-muted-foreground px-2 py-3">{t("Loading models…")}</Text>
            ) : (
              visibleRows().map((row) => {
                const provider = row.provider;
                const model = row.model;
                const sel: ModelSelection = {
                  providerID: provider.id,
                  modelID: model.id,
                  label: model.label,
                };
                const key = favoriteKey(sel);
                const isFav = props.favorites.includes(key);
                const isSelected =
                  props.selected?.providerID === sel.providerID &&
                  props.selected?.modelID === sel.modelID;
                // Source badge (original ModelListRow subProvider):
                // the sub-provider's display name under the OpenCode
                // instance, hidden when it is just "OpenCode".
                const subLabel = isOpenCodeSubProvider(provider.id)
                  ? provider.name.trim()
                  : "";
                const showSubBadge =
                  subLabel !== "" && subLabel.toLowerCase() !== "opencode";
                // Original: the favorite star shows on hover (or when
                // favorited outside the Favorites rail); ⌘N jump
                // labels sit right of it for the first nine rows.
                const starVisible =
                  isFav && effectiveRail() !== "favorites";
                return (
                  <View class="group flex-row items-center">
                    <Button
                      class={`flex-1 flex-row items-center gap-2 rounded-md px-2 h-7 ${
                        isSelected ? "bg-accent" : "hover:bg-accent"
                      }`}
                      accessibilityLabel={model.label}
                      onPress={() => {
                        // Original handleModelSelect never closes the
                        // popup; selection (and the effort bar) update
                        // in place. Close via X, trigger toggle, or
                        // outside press (NSH: X/trigger only for now).
                        props.onSelect(sel);
                      }}
                    >
                      <View class="size-[18px] items-center justify-center rounded-[5px] bg-muted shrink-0">
                        {brandIconName(provider.id) ? (
                          <Icon name={brandIconName(provider.id)!} size={12} scheme={props.scheme} />
                        ) : (
                          <Text class="text-[9px] font-bold text-muted-foreground">
                            {provider.name.slice(0, 1)}
                          </Text>
                        )}
                      </View>
                      <Text class="flex-1 text-sm text-foreground">
                        {model.label}
                      </Text>
                      {showSubBadge ? (
                        <View class="shrink rounded-full border border-dashed border-border/80 bg-muted/40 px-1.5 py-0.5">
                          <Text
                            class="text-[10px] leading-none text-muted-foreground"
                            style={{ numberOfLines: 1 }}
                          >
                            {subLabel}
                          </Text>
                        </View>
                      ) : null}
                    </Button>
                    <Button
                      class={`size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent ${
                        starVisible ? "" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                      }`}
                      accessibilityLabel={t("Favorite %{label}", { label: model.label })}
                      onPress={() => props.onToggleFavorite(key)}
                    >
                      <Icon
                        name="star"
                        size={14}
                        color={isFav ? "#d97706" : "#8e8e93"}
                      />
                    </Button>
                    {row.jumpIndex >= 0 ? (
                      <Text class="min-w-4 shrink-0 px-0.5 text-right font-mono text-xs tabular-nums text-muted-foreground/80">
                        {keymap.label(`mod+${row.jumpIndex + 1}`)}
                      </Text>
                    ) : null}
                    {isSelected ? (
                      <Icon name="check" size={16} color="#16a34a" />
                    ) : null}
                  </View>
                );
              })
            )}
            {catalog() && !error() && visibleRows().length === 0 ? (
              <Text class="text-xs text-muted-foreground px-2 py-2">
                {effectiveRail() === "favorites"
                  ? t("No favorites yet")
                  : t("No models found")}
              </Text>
            ) : null}
          </View>
        </Scroll>
        <View class="flex-row items-center px-2 h-11 border-t border-border gap-2">
          {effortLevels().length ? (
            <View class="flex-row items-center gap-2 flex-1 min-w-44">
              <Icon name="brain" size={16} color="#8e8e93" />
              <View
                class="relative flex-1 h-7 flex-row items-center overflow-hidden rounded-full border border-border/70 bg-muted/40"
                accessibilityLabel={t("Reasoning")}
              >
                <View
                  class="absolute inset-y-0 left-0 rounded-full bg-linear-to-r from-[#8b3dff] via-[#c038e8] to-[#ff5ca8]"
                  style={{
                    width: `${Math.round(((effortLevels().indexOf(effortCurrent()) + 1) / effortLevels().length) * 100)}%`,
                  }}
                />
                {effortLevels().map((level, idx) => (
                  <Button
                    class="flex-1 h-full items-center justify-center"
                    accessibilityLabel={effortLabel(level)}
                    onPress={() => {
                      const sel = props.selected;
                      if (!sel) return;
                      props.onSelect({
                        ...sel,
                        effort: level === "default" ? undefined : level,
                      });
                    }}
                  >
                    <View
                      class={`size-1 rounded-full ${idx <= effortLevels().indexOf(effortCurrent()) ? "bg-background/80" : "bg-foreground/25"}`}
                    />
                  </Button>
                ))}
                <View
                  class="absolute inset-0 items-center justify-center"
                  style={{ pointerEvents: "none" }}
                >
                  <View class="flex-row items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-0.5">
                    <View class="size-2.5 rounded-full border-2 border-white/85" />
                    <Text class="text-xs font-medium text-white whitespace-nowrap">
                      {effortLabel(effortCurrent())}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View class="flex-1" />
          )}
          <Button
            class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
            accessibilityLabel={t("Permission mode")}
            onPress={() => {
              const next =
                MODE_ORDER[
                  (MODE_ORDER.indexOf(props.permissionMode) + 1) %
                    MODE_ORDER.length
                ];
              props.onPermissionMode(next);
            }}
          >
            <Icon
              name={props.permissionMode === "full" ? "shield-off" : "shield-check"}
              size={14}
            />
            <Text class="text-xs text-foreground">
              {t(PERMISSION_MODE_LABELS[props.permissionMode])}
            </Text>
            <Icon name="chevron-up" size={13} />
          </Button>
          <Button
            class="size-8 items-center justify-center rounded-md hover:bg-accent"
            accessibilityLabel={t("Close model picker")}
            onPress={props.onClose}
          >
            <Icon name="x" size={15} />
          </Button>
        </View>
      </View>
    </View>
  );
}