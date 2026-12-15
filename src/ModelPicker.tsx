import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import { Button, Input, Menu, MenuItem, MenuSeparator } from "nsh/base";
import {
  catalogProviderVisible,
  getDefaultServerModelSlug,
  isRuntimeModelDefaultAlias,
  resolveSelectableModelId,
  RUNTIME_MODEL_CATALOG_DRIVERS,
  sortModelsByOrder,
  errorText,
  fetchModelCatalog,
  loadCatalogCache,
  pickModelSelection,
  withReplayProvider,
  effortLabel,
  PERMISSION_MODE_LABELS,
  type CatalogModelItem,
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

const MODE_ORDER: PermissionMode[] = ["supervised", "auto-edits", "auto", "full"];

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
  const highlighted = signal(0);
  const highlightInit = signal(false);
  const expandedSubs = signal<Record<string, boolean>>({});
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
  const driverKindForProvider = (providerId: string): string =>
    providerId.startsWith("acp:")
      ? "acpRegistry"
      : isOpenCodeSubProvider(providerId)
        ? "opencode"
        : providerId;
  const modelsForProvider = (provider: { id: string; models: CatalogModelItem[] }) => {
    const inst = instanceForProvider(provider.id);
    const isStdio = STDIO_CATALOG_IDS.has(provider.id) || provider.id.startsWith("acp:");
    const hidden = new Set(inst?.hiddenModels ?? []);
    const keyOf = (modelId: string) =>
      inst?.driver === "opencode" && !isStdio ? provider.id + "/" + modelId : modelId;
    const built = provider.models.filter((m) => !hidden.has(keyOf(m.id)));
    const includeCustoms =
      inst !== undefined &&
      (inst.driver !== "opencode" ? true : provider.id === "opencode");
    const builtIds = new Set(built.map((m) => m.id));
    const seenCustom = new Set<string>();
    const customs = includeCustoms
      ? (inst.customModels ?? []).filter((c) => {
          if (!c.slug || c.slug.length > 256 || builtIds.has(c.slug) || seenCustom.has(c.slug)) {
            return false;
          }
          seenCustom.add(c.slug);
          return true;
        })
      : [];
    const merged = [
      ...built.map((m) => ({ ...m })),
      ...customs.map((c) => ({ id: c.slug, label: c.name || c.slug })),
    ];
    const sel = props.selected;
    if (sel && sel.providerID === provider.id) {
      const slug = typeof sel.modelID === "string" ? sel.modelID.trim() || null : null;
      const driverKind = driverKindForProvider(provider.id);
      if (
        slug &&
        RUNTIME_MODEL_CATALOG_DRIVERS.has(driverKind) &&
        !isRuntimeModelDefaultAlias(driverKind, slug) &&
        !hidden.has(keyOf(slug)) &&
        !merged.some((m) => m.id === slug)
      ) {
        merged.push({ id: slug, label: slug });
      }
    }
    return sortModelsByOrder(merged, inst?.modelOrder);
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
  const selectedDescriptors = () => {
    const sel = props.selected;
    if (!sel) return [];
    const inst = instanceForProvider(sel.providerID);
    const c = inst?.customModels?.find((x) => x.slug === sel.modelID);
    if (c?.descriptors?.length) return c.descriptors;
    return (
      catalog()
        ?.providers.find((p) => p.id === sel.providerID)
        ?.models.find((m) => m.id === sel.modelID)?.descriptors ?? []
    );
  };
  const customSelEntry = () => {
    const selectable = selectedDescriptors().filter(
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
      descId: desc.id,
    };
  };
  // Non-effort option descriptors (original TraitsPicker menu groups):
  // remaining selects render as radio groups, booleans as On/Off.
  const traitSelects = () => {
    const entry = customSelEntry();
    const effortDescId =
      entry?.descId ??
      selectedDescriptors().find(
        (d) =>
          d.type === "select" &&
          ["variant", "effort", "reasoningEffort", "thinking", "reasoning"].includes(d.id),
      )?.id;
    return selectedDescriptors().filter(
      (d) => d.type === "select" && (d.options?.length ?? 0) > 0 && d.id !== effortDescId,
    );
  };
  const traitBooleans = () =>
    selectedDescriptors().filter((d) => d.type === "boolean");
  const traitValue = (d: ReturnType<typeof selectedDescriptors>[number]) =>
    props.selected?.options?.[d.id] ??
    (d.type === "boolean"
      ? (d.currentBooleanValue ?? false)
      : (d.currentValue ?? d.options?.find((o) => o.isDefault)?.id));
  const traitCurrentLabel = (d: ReturnType<typeof selectedDescriptors>[number]) => {
    const v = traitValue(d);
    if (d.type === "boolean") {
      return v === true
        ? t("%{label} On", { label: d.label })
        : t("%{label} Off", { label: d.label });
    }
    return d.options?.find((o) => o.id === v)?.label ?? String(v ?? "");
  };
  const traitsTriggerLabel = () =>
    [...traitSelects().map(traitCurrentLabel), ...traitBooleans().map(traitCurrentLabel)]
      .filter(Boolean)
      .join(" · ");
  const setTraitValue = (
    d: ReturnType<typeof selectedDescriptors>[number],
    v: string | boolean,
  ) => {
    const sel = props.selected;
    if (!sel) return;
    props.onSelect({ ...sel, options: { ...(sel.options ?? {}), [d.id]: v } });
  };
  const selEntry = () => {
    const sel = props.selected;
    if (!sel || !catalog()) return customSelEntry();
    const found =
      catalog()!.providers
        .find((p) => p.id === sel.providerID)
        ?.models.find((m) => m.id === sel.modelID) ?? null;
    if (found?.efforts?.length) return found;
    if (found?.descriptors?.length) {
      const d =
        found.descriptors.find(
          (x) =>
            x.type === "select" &&
            ["variant", "effort", "reasoningEffort", "thinking", "reasoning"].includes(x.id),
        ) ?? found.descriptors.find((x) => x.type === "select");
      if (d?.options?.length) {
        return {
          efforts: d.options.map((o) => o.id),
          effortDefault: d.currentValue ?? d.options.find((o) => o.isDefault)?.id,
        };
      }
    }
    return found ?? customSelEntry();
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
    model: CatalogModelItem;
    jumpIndex: number;
  }[] => {
    const rail = effectiveRail();
    const q = query().trim().toLowerCase();
    const rows: ReturnType<typeof visibleRows> = [];
    let jump = 0;
    for (const provider of visibleProviders()) {
      if (rail !== "favorites" && railKeyFor(provider.id) !== rail) continue;
      // Collapsed sub-provider sections (OpenCode rail, not searching)
      // hide their models from the visible list, like the original.
      if (
        rail === "opencode" &&
        !q &&
        isOpenCodeSubProvider(provider.id) &&
        expandedSubs()[provider.id] !== true
      ) {
        continue;
      }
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
    const legacy = rows.filter((r) => r.model.isLegacy);
    if (!legacy.length) return rows;
    const main = rows.filter((r) => !r.model.isLegacy);
    let j = main.length;
    for (const r of legacy) {
      r.jumpIndex = j < 9 ? j : -1;
      j += 1;
    }
    return [...main, ...legacy];
  };
  const legacyExpanded = signal(false);
  const legacySection = () => {
    const legacy = visibleRows().filter((r) => r.model.isLegacy);
    if (!legacy.length || query().trim()) return null;
    const expanded = legacyExpanded();
    return (
      <View>
        <Button
          class="w-full flex-row items-center gap-2 rounded-md px-2 h-8 hover:bg-accent"
          accessibilityLabel={t("Legacy")}
          aria-expanded={expanded}
          onPress={() => legacyExpanded.set(!expanded)}
        >
          <Text class="flex-1 text-left text-sm text-foreground">{t("Legacy")}</Text>
          <Text class="text-xs text-muted-foreground">
            {legacy.length === 1
              ? t("%{count} model", { count: "1" })
              : t("%{count} models", { count: String(legacy.length) })}
          </Text>
          <Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} />
        </Button>
        {expanded ? legacy.map(renderModelRow) : null}
      </View>
    );
  };
  const selectHighlighted = () => {
    const rows = visibleRows();
    const row = rows[Math.min(highlighted(), rows.length - 1)];
    if (!row) return;
    props.onSelect(
      pickModelSelection(props.selected, {
        providerID: row.provider.id,
        modelID: row.model.id,
        label: row.model.label,
      }),
    );
  };
  const groupingActive = () =>
    effectiveRail() === "opencode" &&
    query().trim() === "" &&
    visibleProviders().filter((p) => railKeyFor(p.id) === "opencode").length > 1;
  effect(() => {
    if (highlightInit()) return;
    const rows = visibleRows();
    if (!rows.length) return;
    let idx = -1;
    const selNow = props.selected;
    if (selNow) {
      const resolved = resolveSelectableModelId(
        driverKindForProvider(selNow.providerID),
        selNow.modelID,
        rows
          .filter((r) => r.provider.id === selNow.providerID)
          .map((r) => ({ slug: r.model.id, name: r.model.label })),
      );
      const targetId = resolved ?? selNow.modelID;
      idx = rows.findIndex(
        (r) => r.provider.id === selNow.providerID && r.model.id === targetId,
      );
    }
    if (idx < 0) {
      const railProvider = visibleProviders().find(
        (p) => railKeyFor(p.id) === effectiveRail(),
      );
      if (railProvider) {
        const defSlug = getDefaultServerModelSlug(
          driverKindForProvider(railProvider.id),
          modelsForProvider(railProvider),
        );
        const di = rows.findIndex(
          (r) => r.provider.id === railProvider.id && r.model.id === defSlug,
        );
        if (di >= 0) idx = di;
      }
    }
    highlighted.set(idx >= 0 ? idx : 0);
    highlightInit.set(true);
    const sel = props.selected;
    if (sel && isOpenCodeSubProvider(sel.providerID)) {
      expandedSubs.set({ [sel.providerID]: true });
    }
  });
  const renderModelRow = (row: ReturnType<typeof visibleRows>[number]) => {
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
                  (resolveSelectableModelId(
                    driverKindForProvider(sel.providerID),
                    props.selected?.modelID,
                    modelsForProvider(provider).map((m) => ({ slug: m.id, name: m.label })),
                  ) ??
                    props.selected?.modelID) === sel.modelID;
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
                const displayName = (() => {
                  if (!showSubBadge) return model.label;
                  const base = model.label.trim();
                  const suffix = subLabel.trim().toLowerCase();
                  for (const sep of [" · ", " • ", " - ", " / ", "·", "•", "-", "/"]) {
                    if (base.toLowerCase().endsWith(sep + suffix)) {
                      return
                        base.slice(0, base.length - sep.length - suffix.length).trim() || base;
                    }
                  }
                  return base;
                })();
                const isHighlighted =
                  visibleRows().findIndex(
                    (r) => r.provider.id === provider.id && r.model.id === model.id,
                  ) === highlighted();
                const starVisible =
                  isFav && effectiveRail() !== "favorites";
                return (
                  <View class="group flex-row items-center">
                    <Button
                      class={`flex-1 flex-row items-center gap-2 rounded-md px-2 h-7 ${
                        (isSelected || isHighlighted) ? "bg-accent" : "hover:bg-accent"
                      }`}
                      accessibilityLabel={displayName + ", " + provider.name}
                      onPress={() => {
                        // Original handleModelSelect never closes the
                        // popup; selection (and the effort bar) update
                        // in place. Close via X, trigger toggle, or
                        // outside press (NSH: X/trigger only for now).
                        props.onSelect(pickModelSelection(props.selected, sel));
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
                        {displayName}
                      </Text>
                      {model.badge ? (
                        <View class="shrink rounded-full bg-muted px-1.5 py-0.5">
                          <Text class="text-[10px] leading-none text-muted-foreground" style={{ numberOfLines: 1 }}>
                            {model.badge}
                          </Text>
                        </View>
                      ) : null}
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
                      accessibilityLabel={
                          isFav ? t("Remove from favorites") : t("Add to favorites")
                        }
                        tooltip={isFav ? t("Remove from favorites") : t("Add to favorites")}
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
  };
  keymap.bind("escape", () => {
    props.onClose();
  });
  const moveHighlight = (delta: number) => {
    const count = visibleRows().length;
    if (!count) return;
    highlighted.set(
      Math.min(Math.max(highlighted() + delta, 0), count - 1),
    );
  };
  for (const name of ["down", "ArrowDown", "arrowdown", "Down"]) {
    keymap.bind(name, () => moveHighlight(1));
  }
  for (const name of ["up", "ArrowUp", "arrowup", "Up"]) {
    keymap.bind(name, () => moveHighlight(-1));
  }
  for (let i = 1; i <= 9; i++) {
  const moveProviderHighlight = (delta: number) => {
    const rows = visibleRows();
    if (!rows.length) return;
    const providerIds: string[] = [];
    for (const row of rows) {
      if (!providerIds.includes(row.provider.id)) providerIds.push(row.provider.id);
    }
    const current = rows[Math.min(highlighted(), rows.length - 1)]?.provider.id;
    const idx = providerIds.indexOf(current ?? "");
    const nextProvider =
      providerIds[(idx + delta + providerIds.length) % providerIds.length];
    const target = rows.findIndex((r) => r.provider.id === nextProvider);
    if (target >= 0) highlighted.set(target);
  };
  for (const name of ["mod+shift+ArrowUp", "mod+shift+arrowup", "mod+shift+up"]) {
    keymap.bind(name, () => moveProviderHighlight(-1));
  }
  for (const name of ["mod+shift+ArrowDown", "mod+shift+arrowdown", "mod+shift+down"]) {
    keymap.bind(name, () => moveProviderHighlight(1));
  }
    keymap.bind(`mod+${i}`, () => {
      const row = visibleRows()[i - 1];
      if (!row) return;
      props.onSelect(
        pickModelSelection(props.selected, {
          providerID: row.provider.id,
          modelID: row.model.id,
          label: row.model.label,
        }),
      );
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
          onPress={() => {
            rail.set("favorites");
            highlighted.set(0);
          }}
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
            onPress={() => {
              rail.set(provider.id);
              highlighted.set(0);
            }}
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
            onChange={(e) => {
              query.set(e.value);
              highlighted.set(0);
            }}
            onSubmit={() => selectHighlighted()}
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
            ) : groupingActive() ? (
              <View>
              {visibleProviders()
                .filter((p) => railKeyFor(p.id) === "opencode")
                .map((provider) => {
                  const groupRows = visibleRows().filter(
                    (r) => r.provider.id === provider.id && !r.model.isLegacy,
                  );
                  const expanded = expandedSubs()[provider.id] === true;
                  const count = modelsForProvider(provider).length;
                  return (
                    <View>
                      <Button
                        class="w-full flex-row items-center gap-2 rounded-md px-2 h-8 hover:bg-accent"
                        accessibilityLabel={provider.name}
                        aria-expanded={expanded}
                        onPress={() =>
                          expandedSubs.set({
                            ...expandedSubs(),
                            [provider.id]: !expanded,
                          })
                        }
                      >
                        <View class="flex-1 min-w-0">
                          <Text
                            class="text-sm text-foreground"
                            style={{ numberOfLines: 1 }}
                          >
                            {provider.name}
                          </Text>
                          <Text class="text-xs text-muted-foreground">
                            {count === 1
                              ? t("%{count} model", { count: "1" })
                              : t("%{count} models", { count: String(count) })}
                          </Text>
                        </View>
                        <Icon
                          name={expanded ? "chevron-down" : "chevron-right"}
                          size={16}
                        />
                      </Button>
                      {expanded ? groupRows.map(renderModelRow) : null}
                    </View>
                  );
                })}
              {legacySection()}
              </View>
            ) : (
              <View>
                {visibleRows().filter((r) => !r.model.isLegacy).map(renderModelRow)}
                {legacySection()}
              </View>
            )}
            {catalog() && !error() && !groupingActive() && visibleRows().length === 0 ? (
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
          {traitSelects().length || traitBooleans().length ? (
            <Menu
              trigger={
                <View
                  class="flex-row items-center gap-1.5 rounded-md px-2 py-1 hover:bg-accent"
                  accessibilityLabel={traitsTriggerLabel()}
                  tooltip={traitsTriggerLabel()}
                >
                  <Icon name="sliders-horizontal" size={14} />
                  <Text class="text-xs text-foreground" style={{ numberOfLines: 1 }}>
                    {traitsTriggerLabel()}
                  </Text>
                </View>
              }
              popupClass="min-w-60 rounded-lg bg-popover border border-border p-1 shadow-md"
            >
              {traitSelects().map((d) => (
                <View>
                  <Text class="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                    {d.label}
                  </Text>
                  {(d.options ?? []).map((o) => (
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      onSelect={() => setTraitValue(d, o.id)}
                    >
                      <Text>{o.label ?? o.id}</Text>
                      {traitValue(d) === o.id ? (
                        <>
                          <View class="flex-1" />
                          <Icon name="check" size={14} />
                        </>
                      ) : null}
                    </MenuItem>
                  ))}
                </View>
              ))}
              {traitBooleans().map((d) => (
                <View>
                  <Text class="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                    {d.label}
                  </Text>
                  {(["on", "off"] as const).map((v) => (
                    <MenuItem
                      class="flex-row items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent"
                      onSelect={() => setTraitValue(d, v === "on")}
                    >
                      <Text>
                        {v === "on"
                          ? t("%{label} On", { label: d.label })
                          : t("%{label} Off", { label: d.label })}
                      </Text>
                      {traitValue(d) === (v === "on") ? (
                        <>
                          <View class="flex-1" />
                          <Icon name="check" size={14} />
                        </>
                      ) : null}
                    </MenuItem>
                  ))}
                </View>
              ))}
            </Menu>
          ) : null}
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
