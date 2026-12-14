# t1code-nsh — agent notes

NSH app: TSX entry plus a Rust native module (nshm). No npm/Node project, no
lint, formatter, CI, or pre-commit config in this repo — don't invent scripts.

## Rewrite fidelity rule (read source first)

This repo is a rewrite of `/Users/lazyhand/workspace/t1-code`. Before
implementing any UI or feature, read the original source for that exact
thing first — the component, its CSS variables, and the constants in
`packages/contracts` / `apps/web/src` (ranges, defaults, labels,
option values). Cite the source files you used (in `docs/PLAN.md` status
notes or your summary) and use the original's values verbatim; do not
invent approximations from memory or from screenshots alone. If NSH
cannot support something the original does, implement the closest
equivalent and record the deviation + source reference explicitly —
never silently fake it or quietly drop it.

After reading the original source, also check the NSH documentation
(https://nsh.dev/zh-CN/docs/ — the platform capability may already
exist natively: i18n, formatting, components, bridge semantics)
before writing custom infrastructure. Prefer the documented native
mechanism; cite the docs page you used alongside the original
source. The generated types in `.nsh/types/` are a hint, not a
substitute for the docs. If you skip the docs check, say so
explicitly instead of implying coverage.

## Layout

- `App.tsx` — entry (mounted via `mount(App)` from `nsh`): the desktop shell
  for rewriting `/Users/lazyhand/workspace/t1-code` (T3 Code) in nsh, desktop
  only, macOS first. Two-column layout (sidebar + chat) under a
  hidden-system-titlebar `TitleBar` in the sidebar header; the third
  column (right panel) starts collapsed. Header buttons, left→right:
  Play (run commands, leading), SquareMenu (details popover, floating
  card over chat), PanelBottom (bottom terminal drawer in ThreadView),
  PanelRight (collapsible third column: picker menu when no surface
  selected, else Diff/Terminal/Files tabs) — mapping verified against
  the original's PanelLayoutControls.tsx. PanelRight does NOT open the
  popover; SquareMenu does.
- `src/data.ts` — demo seed projects/threads/messages/patch (also the
  fallback when real reads are unavailable). `src/Sidebar.tsx`,
  `src/ThreadView.tsx`, `src/RightPanel.tsx` (Diff / Terminal / Files tabs)
  render it. Plan: `docs/PLAN.md` (M0–M4 implemented; see status notes there).
- `src/SettingsView.tsx` + `src/theme.ts` — settings as a full-window
  modal (gear in sidebar footer opens it; dim backdrop closes on click):
  grouped category sidebar with search, Appearance page functional
  (scheme/accent/chat-width/effort/font via `setTheme` overrides,
  persisted in Storage), other categories are labeled placeholders.
- macOS dev host currently fails to load the `t1code-nsh-native` specifier
  from the TS bundle at all (`only registered native modules…` — even the
  original `Format` import fails; headless runner is fine). Do not import
  the crate from TS until that's resolved; the Rust `Binaries` discovery
  module exists and is unit-tested, but `agent.ts` discovers the binary
  in TS via login-shell `command -v` + known dirs instead.
- `src/agent.ts` — OpenCode client: binary discovery (login shell +
  known dirs), then spawn `opencode serve` on 127.0.0.1:14096 through a
  zsh wrapper setting `XDG_DATA_HOME` (isolated dir under the app data
  dir — the user's main DB may be a newer schema than the binary) and a
  generated `OPENCODE_SERVER_PASSWORD` (Basic auth). `POST /session`,
  `POST /session/{id}/message`. Any failure falls back to a demo reply
  with the reason (incl. captured serve output) shown.
- `src/workspace.ts` — real file tree (`fs/promises`) + `git diff HEAD`;
  demo fallback on error. `src/persistence.ts` — threads + OpenCode session
  ids in NSH `Storage` key `t1code-nsh.threads.v1`.
- Terminal (drawer + right-panel tab) runs in a real PTY via a python3
  broker (`src/TerminalPane.tsx` writes `pty-broker.py` into the data
  dir and spawns `/usr/bin/python3`; resize arrives as an RS-prefixed
  control line). Rust nshm PTY is not viable yet: JS module/class
  exports from app crates fail to load on the macOS dev host (only UI
  components register there; headless works). Pipe-shell spawn is the
  fallback when python3 is unavailable (web target). `nsh.json` `capabilities` grants exact binaries
  (opencode/git//bin/zsh), read+write on the two project roots,
  loopback http only — keep it that way. Declaring a `capabilities` block
  also removes default grants: `windows: true` and `application: true`
  must be listed explicitly or the macOS host white-screens (`Uninitialized`
  / “windows … not granted”). (`mount(App)` returning `<Window>` is fine
  once capabilities are granted — verified on the macOS host.)
- NSH reactivity: components run once; read `props.*` at each JSX use site.
  A `const` derived from props in the body (or `const m = item()` in a
  `List` row) snapshots stale values and the UI silently stops updating
  (thread switching was the symptom). For lists use `List` with accessor
  rows `(item, index) => ...` reading `item()`/`index()` at use sites.
- UI restoration (done before further features): sizes from the original
  — sidebar 256px, topbar 52px, chat column max 736px, details 320px;
  theme in `nsh.json` mirrors its zinc + oklch primary (light/dark);
  `src/Icon.tsx` renders Lucide paths (extracted from the original's
  lucide-react) as SVG data URIs — no emoji icons. Assistant markdown is
  plain text for now; the changed-files card sits in the `List` footer
  whose width is content-driven (narrower than the column).
  `process.env.HOME` is empty on the macOS host — use `os.homedir()`
  (`"homeDir": true` capability; grants no file access by itself). Verify
  desktop rendering with `nsh test --target macos` (+ `app.screenshot()`),
  not only headless tests, which pass on setups that white-screen on macOS.
- `App.test.tsx` — the only test file; imports `nsh/test`, `open("./App.tsx")`.
- `server/` — the local environment server (Rust, axum): the source's
  `apps/server` boundary as a supervised sidecar. `src/server.ts` copies its
  binary into the app data dir and spawns it through zsh, discovers the port and
  bearer token in `<dataDir>/run/server.json`, and talks loopback HTTP
  (`/.well-known/t3/environment`, `/api/health`, `/api/rpc`). Slice 1 carries
  readiness/health/RPC + idle exit; terminal, provider, pull-request and usage
  modules move behind it next. Build it with
  `cargo build --release --manifest-path server/Cargo.toml` (binary at
  `server/target/release/t1code-nsh-server`); `nsh test` cannot spawn, so the
  client reports "Unavailable" there and the diagnostics row says why.
- `ext/t1code-nsh-native/` — the app's sole Rust crate (`src/lib.rs`,
  `Cargo.toml` with its own empty `[workspace]`, edition 2024). It exports
  `Badge` (component), `Format` (module), `Counter` (class) to TSX as
  `t1code-nsh-native`.
- `nsh.json` — app metadata (`name`/`id`/`version`/`build`) and the path
  dependency on the crate. `nsh.lock` is generated by `nsh add`/builds.

## Commands (run from repo root; `nsh` 0.8.1 installed)

```sh
nsh check                              # cargo-checks/builds the Rust crate, regenerates its .d.ts, then type-checks TSX (pinned TS 7, downloaded once; no Node needed)
nsh test                               # headless App.test.tsx
nsh test App.test.tsx --filter "counts presses"   # single file / tests whose name contains the filter
cargo test --manifest-path ext/t1code-nsh-native/Cargo.toml   # Rust tests only (crate is standalone)
cargo build --release --manifest-path server/Cargo.toml     # local environment server (sidecar)
cargo test --manifest-path server/Cargo.toml                # sidecar protocol tests (offline)
nsh run                                # dev host on this machine, hot reload (--target ios|android|web|macos|linux|windows|gpui|tui|...)
nsh package --target web               # or ios|android|macos|linux|windows; output in .nsh/out/
nsh add --path ext/<name>              # after `cargo new --lib ext/<name>`; updates nsh.json + nsh.lock, don't hand-wire a new crate
```

Use `nsh check` + `nsh test` as the verification gate. TSX edits hot-update
under `nsh run`; Rust edits rebuild and restart the app.

## Generated code — do not edit

- `.nsh/` is gitignored: generated `tsconfig.json` (root `tsconfig.json`
  merely extends it — override TS settings there), generated type declarations
  in `.nsh/types/`, runner sources in `.nsh/rust/`, packages in `.nsh/out/`.
- `.nsh/types/t1code-nsh-native.d.ts` is generated from the Rust types and doc
  comments on first build / `nsh check`. To change TS-visible API or docs,
  edit `ext/t1code-nsh-native/src/lib.rs` and re-run `nsh check`, never the `.d.ts`.
- `target/` (root pattern also covers `ext/**/target/`) is gitignored; cargo
  respects an existing `CARGO_TARGET_DIR`.

## Rust ↔ TSX bridge (the non-obvious part)

Register exports in the `#[native_module("t1code-nsh-native")]` fn in
`ext/t1code-nsh-native/src/lib.rs`: `registry.register::<…>()` (component),
`.module::<…>()`, `.class::<…>()`. Doc comments become the TS declarations'
docs; a `#[derive(Props)]` struct's fields become props, `#[derive(Event)]`
enum variants become callbacks (e.g. `BadgeEvent::Press` → `onPress`).

Call semantics follow the Rust signature: non-`async` fns/members run inline
and return a value (`Format.times(2)`, `counter.count` via `#[getter]`);
`async fn` returns a Promise running as a task; a module fn taking
`cx: &mut ModuleCx` returns a Promise ordered with the UI.

Keep the crate's `nsh-core`/`nsh-base` versions in `Cargo.toml` (currently
`0.8.1`) in lockstep with the installed `nsh` version when upgrading `nsh`.

## Tests

`nsh/test` API: `await open(entry)`, `app.press("Press me")` (selector =
testID, accessibility label, or on-screen text), `app.texts()`, `expect(...)`
(Jest-style matchers). Each test gets its own engine; apps close at test end.
`App.test.tsx` asserts thread switching, send (real or visible demo
fallback), right-panel tabs, and loading persisted threads from `Storage`.
Headless gotchas: default viewport is a phone (pass `width:1600,height:900`
to `open()` or the right panel is squeezed out); process spawn/run is
unavailable headless (`ERR_FEATURE_UNAVAILABLE_ON_PLATFORM`) regardless of
capabilities, so real agent/git/shell paths cannot be exercised by
`nsh test` — they degrade to demo with the reason on screen. Don't pass
`platform:"macos"` to `open()` (observed app throw).
First `nsh test` on a cold build cache builds the headless runner (~2 min
observed) before running tests — not a hang; later runs reuse the cache.
