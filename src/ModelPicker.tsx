import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  errorText,
  fetchModelCatalog,
  loadCatalogCache,
  withReplayProvider,
  PERMISSION_MODE_LABELS,
  type ModelCatalog,
  type ModelSelection,
  type PermissionMode,
} from "./agent";
import { Icon } from "./Icon";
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
  onSelect: (sel: ModelSelection) => void;
  onToggleFavorite: (key: string) => void;
  onPermissionMode: (mode: PermissionMode) => void;
  onClose: () => void;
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
    let cancelled = false;
    void (async () => {
      // 1) Instant cached snapshot (real providers from last session),
      // merged over the synchronous replay-only initial catalog.
      try {
        const cached = await loadCatalogCache();
        if (!cancelled && cached) catalog.set(withReplayProvider(cached));
      } catch {
        // no cache yet: replay-only is fine
      }
      // 2) Fresh server catalog when it arrives.
      try {
        const cat = await fetchModelCatalog();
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
  const visibleProviders = () => {
    const cat = catalog();
    if (!cat) return [];
    return cat.connected.length
      ? cat.providers.filter((p) => cat.connected.includes(p.id))
      : cat.providers;
  };
  const effectiveRail = () => {
    const providers = visibleProviders();
    const wanted = rail() || props.selected?.providerID || "";
    if (wanted === "favorites") return "favorites";
    if (providers.some((p) => p.id === wanted)) return wanted;
    return providers[0]?.id ?? "favorites";
  };
  return (
    <View class="w-[420px] h-[460px] border border-border bg-popover rounded-2xl shadow-xl flex-row overflow-hidden">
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
        {visibleProviders().map((provider) => (
          <Button
            class={`size-9 items-center justify-center rounded-lg ${
              effectiveRail() === provider.id
                ? "bg-accent"
                : "hover:bg-accent"
            }`}
            accessibilityLabel={provider.name}
            onPress={() => rail.set(provider.id)}
          >
            <Text class="text-xs font-bold text-foreground">
              {provider.name.slice(0, 1)}
            </Text>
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
          <View class="p-1.5 gap-0.5">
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
              visibleProviders()
                .filter(
                  (p) =>
                    effectiveRail() === "favorites" ||
                    p.id === effectiveRail(),
                )
                .flatMap((provider) =>
                  provider.models
                    .filter((m) => {
                      const key = `${provider.id}/${m.id}`;
                      if (
                        effectiveRail() === "favorites" &&
                        !props.favorites.includes(key)
                      ) {
                        return false;
                      }
                      const q = query().trim().toLowerCase();
                      return (
                        !q ||
                        m.label.toLowerCase().includes(q) ||
                        provider.name.toLowerCase().includes(q) ||
                        m.id.toLowerCase().includes(q)
                      );
                    })
                    .map((model) => {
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
                      return (
                        <View class="flex-row items-center">
                          <Button
                            class={`flex-1 flex-row items-center gap-2 rounded-lg px-2.5 h-9 ${
                              isSelected ? "bg-accent" : "hover:bg-accent"
                            }`}
                            accessibilityLabel={model.label}
                            onPress={() => {
                              props.onSelect(sel);
                              props.onClose();
                            }}
                          >
                            <View class="size-[18px] items-center justify-center rounded-[5px] bg-muted shrink-0">
                              <Text class="text-[9px] font-bold text-muted-foreground">
                                {provider.name.slice(0, 1)}
                              </Text>
                            </View>
                            <Text class="flex-1 text-sm text-foreground">
                              {model.label}
                            </Text>
                            {isSelected ? (
                              <Icon name="check" size={16} color="#16a34a" />
                            ) : null}
                          </Button>
                          <Button
                            class="size-8 items-center justify-center rounded-md hover:bg-accent shrink-0"
                            accessibilityLabel={t("Favorite %{label}", { label: model.label })}
                            onPress={() => props.onToggleFavorite(key)}
                          >
                            <Icon
                              name="star"
                              size={14}
                              color={isFav ? "#d97706" : "#8e8e93"}
                            />
                          </Button>
                        </View>
                      );
                    }),
                )
            )}
            {catalog() && !error() ? (
              <Text class="text-xs text-muted-foreground px-2 py-2">
                {effectiveRail() === "favorites"
                  ? t("Star a model to pin it here.")
                  : visibleProviders().find((p) => p.id === effectiveRail())
                      ?.name}
              </Text>
            ) : null}
          </View>
        </Scroll>
        <View class="flex-row items-center px-2 h-11 border-t border-border">
          <View class="flex-1" />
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