# t1code-nsh rewrite plan — desktop only

Rewriting `/Users/lazyhand/workspace/t1-code` (T3 Code: Electron shell +
React web client + Node/Effect server) as a native NSH desktop app.
Decisions (2026-12-09): native NSH UI, no Node server / RPC — talk to agents
and the OS directly; macOS first; OpenCode is the first provider. Original
branding is not reused (its TRADEMARK.md requires forks to rebrand).

Status key: [ ] todo · [~] in progress · [x] done + verified

## Milestone 0 — desktop shell with demo data [x]

- `App.tsx` + `src/{data,Sidebar,ThreadView,RightPanel}`: three-pane layout
  (projects/threads, conversation, Diff/Terminal/Files tabs), fake data,
  fake send/reply. `nsh check` + `nsh test` pass.

## Milestone 1 — real OpenCode connection [x] (protocol verified; see note)

Research basis: the original's `packages/provider-opencode` spawns
`opencode serve --hostname 127.0.0.1 --port <n>`, sets
`OPENCODE_SERVER_PASSWORD` in the child env, and talks HTTP (Basic auth
`opencode:<password>`): `POST /session`, then
`POST /session/{id}/message` with `{parts:[{type:"text",text}]}`; health via
`GET /global/health`.

- [x] `nsh.json` capabilities: `process.execute` (opencode, git, shell),
      `process.env` (OPENCODE_SERVER_PASSWORD), `fs.read` project roots,
      `fs.write`/`read` `${dataDir}`, `network` 127.0.0.1 http GET/POST.
- [x] `src/agent.ts`: spawn `opencode serve`, poll health, create session,
      prompt, extract assistant text from response parts. Pure helpers
      (response parsing, auth header) separated for headless tests.
- [x] Wire composer: on send, try real OpenCode; on any failure (binary
      missing, capability denied, timeout) fall back to demo reply and show
      the reason in the sidebar status — never a silent hang.
- [x] Session id per thread kept in memory (persisted in Milestone 4).
- [x] Verify: `nsh check`, `nsh test` pass. Protocol smoked against a real
      `opencode serve` 1.19.6 via curl: `/global/health`, `POST /session`
      (returns `{id,...}` directly) and `POST /session/{id}/message`
      (returns `{info, parts:[{type:"text",...}]}`) all match the client.
      Caveats: NSH `spawn` has no env option, so the server runs
      unauthenticated on loopback (no OPENCODE_SERVER_PASSWORD); the binary
      must be on the host PATH (`~/.opencode/bin` after the official
      installer); a stale/foreign opencode data dir can make `serve` fail
      at startup (observed: "Database is not empty and has no session
      table" — smoke used an isolated XDG_DATA_HOME). In-app real path is
      not exercisable headless: process is desktop-hosts only there, so
      tests assert the visible demo fallback. Manual `nsh run` check on
      macOS remains for a human at a real desktop.

## Milestone 2 — real files and git diff [x] (code + fallback verified; real path desktop-only)

- [x] Files tab: `fs/promises` readdir under the selected project root
      (capability roots in `nsh.json`), depth-limited, demo list as fallback.
- [x] Diff tab: `process.run("git", ["diff", "HEAD"])` / `git status` in the
      project cwd (grant `fs.write` root only if git needs it), demo patch
      as fallback; errors shown in the panel, not thrown into the UI.
- [x] Verify: `nsh check`, `nsh test` pass (desktop-width viewport in
      tests; headless process/fs degradation asserts demo fallback with
      reason). Real macOS host verified via `nsh test --target macos`
      screenshot after the white-screen fix (mount pattern +
      `windows`/`application` capabilities; see AGENTS.md): the Diff tab
      shows the real `git diff HEAD` of this repo.
      Note: git's cwd must sit inside a `capabilities.fs.write` root, so
      the two project dirs are granted read+write — intended for a coding
      agent shell, keep least-privilege beyond that.

## Milestone 3 — real terminal [x] (pipe shell; PTY follow-up noted)

- [x] Replace the echo-only demo terminal with a spawned shell
      (`/bin/zsh`, `stdin:"pipe"`): terminal `onData` → child stdin,
      child stdout/stderr lines → `Terminal.write`. This is a pipe, not a
      PTY: no tty ioctl/resize semantics — full-screen programs will look
      wrong. A Rust nshm PTY backend (e.g. `portable-pty`) is the follow-up
      if interactive full-screen use is required; note it, don't fake it.
- [x] Fall back to demo lines when spawn is denied/unavailable.
- [x] Verify: `nsh check`, `nsh test` pass (Terminal tab mounts; spawn
      failure is caught inside the panel). Interactive pipe behaviour is
      desktop-run only (headless has no process).

## Milestone 4 — persistence [x]

- [x] Persist threads (including OpenCode session ids from Milestone 1) to
      NSH `Storage` (`threads.v1` key, JSON); load at startup, save on
      send/new-thread; corrupted/missing data falls back to demo seed.
- [x] Verify: `nsh check`, `nsh test` pass — second test seeds
      `Storage` via `open({storage})` and asserts the persisted thread
      loads. Manual restart check under `nsh run` if time permits.

## Standing rules

- `nsh check` after every step; `nsh test` after every step that touches UI.
- Capabilities stay least-privilege: exact binary names, project roots only,
  loopback network only. Never edit `.nsh/**` (generated).
- Anything capability-denied at runtime degrades to the demo path with the
  reason visible; tests assert that degradation, not a specific machine.
## Milestone 5 — restore the real UI first [x]

Done before further feature work, per user direction. Structure/sizes/theme
match the original desktop (sidebar 256px flat thread rows with project
badges + branch + status, 52px breadcrumb header, 736px chat column with
activity header + changed-files card, composer with model chip + circular
send, details popover (SquareMenu) + collapsible third column
(PanelRight, collapsed by default) + bottom terminal drawer
(PanelBottom) — two-column by default, matching the original), in both light
and dark themes (nsh.json cssVars mirroring its zinc/oklch palette).
Verified with macOS-host screenshots (light + dark) against the original's
hero image and a user screenshot of the real app. Assistant messages now
render via NSH TextView markdown (bold/bullets/tables). Known deviations:
changed-files card width is content-driven in the NSH List footer;
"Tokens is not supported on this platform" warning on macOS (harmless —
token classes still resolve); sidebar group headers (bots/projects) and
the timeline minimap are not reproduced; composer shows model + effort
but no fake tok/s readout.

## Milestone 6 — settings page (appearance only) [x]

- Settings opens from the sidebar gear as an overlay over the main column:
  category sidebar (search filters the list) + content pane with
  breadcrumb and Restore defaults. Categories mirror the original's
  (General, Appearance, Chat, Diffs, Projects, Providers, Tools, Threads,
  Keybindings, Voice, Browser, Devices, Scheduled tasks, Source control,
  Worktrees, Bots, Snap-shot, Connections, Access, Secrets, Diagnostics,
  Maintenance, Labs, Archived threads, About); non-Appearance pages are
  labeled placeholders.
- Functional appearance controls (src/theme.ts, persisted to Storage):
  color scheme System/Light/Dark (runtime setTheme override of the
  packaged palettes), accent preset (Indigo/Teal/Orange/Rose),
  chat width Comfortable 736 / Wide 1152 / Full, effort display
  Word/Bars in the composer chip, interface font System/Serif/Monospace
  via font-sans cssVar. Contrast/glass/panel-animation/diff-colors/math
  are explicitly noted as not wired in NSH yet.
- Verified: headless + macOS tests (open settings, Dark, Teal accent,
  Wide, close); macOS screenshots confirm forced dark + wide column.
- Follow-up (all remaining Appearance controls wired): contrast slider
  (50-200, original color-mix formula from appearanceContrast.ts +
  index.css), glass opacity (40-100, solid-mix approximation for
  popover/card — NSH has no backdrop blur), HTML preview width +
  Browser preview surface (WebView demo page), render-math toggle
  (TextView math option; nsh-base "math" feature enabled in our crate),
  environment identification (pill/artwork tints in sidebar header),
  keep-composer-context strip, diff colors via DiffViewStyles
  lineAdded/wordAdded/etc (blue-600/orange-600 light, 400s dark),
  typography section (interface/prompt/code/terminal family+size with
  separate-fonts resolution from appearanceFonts.ts, wrap toggle via
  DiffView softWrap). Stored-only deviations (NSH has no API): panel
  animation duration, font smoothing, interface font size; original
  custom-theme import/editor not ported (accent presets instead).

## Milestone 7 — streaming replies (P1) [x]

Source first: original v1 uses client.event.subscribe (GET /event SSE)
+ session.promptAsync (adapter.ts:3352, 3689); v2 uses GET /api/event.
Verified against the real 1.19.6 serve: POST /session/{id}/prompt_async
answers 204 (the SDK-newer /message/async route returns the SPA HTML),
and GET /session/{id}/message polls show the assistant message going
running -> completed with parts. NSH feasibility: TS polling chosen -
a Rust nshm streaming client (reqwest + poll API on a class) is
possible but currently unreachable from TS on the macOS dev host
(module-load failure, see AGENTS.md) and heavier; fetch streaming
(Response.body) exists in types but is unverified in the NSH runtime,
so deterministic polling (600ms) ships first.
Implementation (src/agent.ts): promptOpenCodeStreaming submits via
prompt_async (raw status check; HTML fallback = not accepted), polls
and emits onText/onTool; parseStreamSnapshot is a pure exported helper.
App.tsx renders a placeholder assistant message updated in place,
tool parts appended as tool rows, thread status running -> idle.
Fallback to the blocking prompt if prompt_async is unavailable.
Deviation: tool rows appear after the streaming text block (not
interleaved chronologically). Verified: curl-level protocol probe +
headless/macos tests (incl. pure snapshot parsing test); in-app real
streaming verified by the user via nsh run.
- Follow-up: curl polling proved the server only flushes the text part
  at completion (text_len 0 -> full), so polling alone cannot stream.
  Added SSE as primary channel: subscribe GET /event before submit,
  fold message.part.delta/part.updated via applySseEvent (assistant-
  message-id filtered), reasoning parts surface as Working... updates;
  the 600ms poll remains as completion detector + fallback when SSE
  is unavailable. Verified empirically inside the NSH runtime: a
  macos-target probe with platform macos + live network sampled an
  intermediate reply state (counting reached 15 before 29 existed),
  which polling alone cannot produce. Probe test removed after
  verification (depends on a real model call).
- Follow-up (P2 permissions): sessions are created with the original's
  default approval ruleset (deny seed -> ask -> always-allowed
  whitelist; adapter.ts openCodePermissionRules). permission.asked
  events (SSE) and the /api pending-permissions poll both feed
  onPermission; the chat shows an APPROVAL NEEDED card (Allow once /
  Allow session / Decline) and replies via POST
  /session/{id}/permissions/{id} {response}.allow-session maps to
  "once" on v1 exactly like the original toOpenCodePermissionReply
  (v1 "always" is project-wide). Verified against a live 1.19.6
  serve with curl, and end-to-end inside the app by a macOS-target
  probe (platform macos, live network): bash prompt -> card ->
  Allow once -> resolved state (probe removed after verification).
- Follow-up (model picker): composer chip opens a popover like the
  original (ProviderModelPicker): favorites rail + connected-provider
  rail, search filter, model rows with favorite stars, footer
  permission-mode cycler (Supervised / Auto-accept edits / Full
  access). Catalog from GET /provider (parseProviderCatalog);
  selection sent as {providerID, modelID} on prompt_async/blocking
  prompts (verified against 1.19.6: the OpenAPI ModelRef "id" field
  is wrong, the server wants modelID). Per-thread model + mode +
  favorites persisted (modelprefs.v1). Default mode stays Supervised
  here (original defaults new threads to Full access - documented
  deviation so approvals remain visible). Provider rail tiles use
  name initials instead of brand icons. Verified headlessly (pure
  parsing + picker unavailable state) and by a macOS-target probe
  (real catalog listed, Flint 40B Free selected, chip updated;
  probe removed after verification).
- Follow-up (OpenCode v2 transport): binary upgraded to v2.5.0 on the
  dev machine; v1 routes return SPA HTML. agent.ts now detects the
  major version from --version (dev = 2) and branches: health
  GET /api/provider, catalog GET /api/model (+ /api/model/default,
  empty-while-warming retries, no empty caching), session create
  permissions [{action,resource,effect}], prompt
  POST /api/session/{id}/prompt {text, model:{id,providerID}},
  messages GET .../message {data:[content[]]} with idle-entry
  completion, SSE GET /api/event (session.text.delta,
  session.execution.* terminal), permission reply
  POST .../permission/{id}/reply {decision}. v1 paths untouched for
  1.x binaries. Verified against a live isolated v2 serve (curl
  probes incl. permission round-trip) and a macOS-target probe
  (catalog merge, Flint 40B Free selected, streamed reply).
- Follow-up (picker speed): picker shows Replay models synchronously
  on open, merges a Storage-cached catalog snapshot next
  (t1code-nsh.catalog.v1), then the fresh server catalog; App warms
  serve+catalog in the background at startup (ensureOpenCode is
  in-flight memoized). Port is locked only from the listening line
  (later log lines mentioning other 127.0.0.1 ports previously
  retargeted requests); health budget is 30s before lock, fail-fast
  after lock. Verified by macOS probe (models visible <5s after
  open, Replay + opencode rails both reachable).
- Follow-up (conversation styling): restyled thread rows to the
  original timeline shapes (sources: TimelineUserMessageRow.tsx
  max-w-[80%] rounded-2xl bg-message p-3; index.css
  --message-surface zinc color-mix, computed to #ebebed light /
  #1e1e1e dark, added as message/warning tokens in nsh.json +
  theme.ts mirrors; TimelineAssistantRows.tsx px-1 py-0.5 bare
  markdown + mt-1.5 text-xs meta, "(empty response)";
  WorkLog.tsx min-h-6 rows, w-6 icon box, details at ms-7;
  TimelineWorkGroupRows live thought preview + Thinking/Thought;
  presentation.ts liveThoughtLine + Ran/Read/Edited verbs;
  TimelinePendingApprovalRow + ApprovalText +
  ComposerPendingApprovalActions: kind icon, mono detail
  (text-xs leading-5), ms-7.5 indent, shield "Waiting for
  approval", Approve (primary) / Decline (outline)). Streaming:
  a reasoning row lands first (working indicator), the assistant
  row is created at the first real text delta and updates in
  place (chronological landing), tool rows update by part id;
  List follows appends via maintainVisibleContentPosition +
  initialScrollAtEnd. Deviations: approval "more options" menu
  is an inline "Always allow this session" button; one assistant
  row per turn merges later text segments in place (tools after
  the first segment sit below the whole answer); expanded
  details scroll with the list instead of an inner scroller;
  message meta is always visible (NSH has no hover here);
  warning/message tokens are static hex (contrast/glass
  overrides do not adjust them); no ticking Working timer.
  Follow-up (segment interleaving): a tool/approval row now
  closes the current assistant segment (stamped with its time);
  the next streamed text starts a new segment after it, so
  text/tool/approval rows stay chronological within a turn.
  Poll snapshots record per-server-message text (assistantId) and
  emit joined whole-turn text matching the SSE cumulative
  stream. Tool rows carry state.output into the expanded detail
  (capped 6000 chars). Deviation: segment text is derived from
  the cumulative stream by prefix slicing, so a poll that first
  sees a later server message without its predecessors loses
  those segments in poll-only mode (SSE unaffected).
  Follow-up (stop generation): composer shows the original
  red round Stop button (bg destructive red-500 #ef4444,
  12px filled rounded square, labels Stop generation ->
  Stopping) while a turn runs. agent stopGeneration flags the
  local stream loop to return partial text and interrupts the
  server (v1 POST /session/{id}/abort per SDK gen; v2 POST
  /api/session/{id}/interrupt, live-verified 200
  {interrupted:true} + SSE session.execution.interrupted).
  Replay playback checks the cancellation between frames and
  races permission waits against it. Also fixed latent v2
  path bugs found by probing: session create/PATCH and the
  permission-list poll used v1 paths (405 on v2), and the
  idle check now reads /api/session/active on v2
  (sessionActiveV2Idle). Deviations: no 10s timedOut /
  landed click-guard phases from the original; the blocking
  fallback prompt cannot be locally cancelled (server abort
  only); demo seed thread status is idle (was fake running).
  Follow-up (scrollbar): the conversation List now spans the full
  pane (chat width applied per row + footer) so its scrollbar sits
  at the pane right edge instead of mid-window at the 736px column
  edge; scrollbar theme mirrors the original ScrollArea: 6px lane,
  rounded #d9d9d9 thumb, mode scrolling (idle 1200ms, exit 300ms).
  Deviation: single static thumb hex (original dark is white 36%).
  Verified: headless 10/10, macOS App.test 7/7, macOS Replay
  showcase probe screenshots (inline approval, thought expand,
  landed answer; probe removed).
  Follow-up (PTY terminal): the drawer/right-pane terminal now
  runs under a real PTY via a python3 stdlib broker (written to
  the app data dir, spawned as /usr/bin/python3, added to
  capabilities): forks $SHELL -i on a pty slave with controlling
  tty, relays bytes, resize via an RS-prefixed control line
  from Terminal onResize. Rust nshm path is blocked: on the
  macOS dev host only UI components from app crates are
  registered, JS module/class exports fail to load ("only
  registered native modules...", reproduced on 0.8.1; headless
  runner works). Falls back to the previous pipe shell, then
  demo lines. Verified: standalone broker (tty = /dev/ttysNNN,
  stty size follows resize magic, vim fullscreen renders and
  quits cleanly) and a macOS probe screenshot (zsh + theme
  prompt in the project cwd). Deviations: broker spawns
  python3 (not available on web target -> pipe/demo fallback
  there); stdin/stdout are decoded UTF-8 by the host spawn
  layer, so invalid byte sequences may mangle; resize magic
  is in-band on stdin (a literal RS+RESIZE line in pasted
  input would be intercepted).
  Drawer layout follows the original ThreadTerminalDrawer:
  below the composer, full pane width, default height 280,
  no border box or heading note (note only on spawn failure).
  Deviation: drag-resize (PanResponder handle, height
  persisted, min 180 / max 75% viewport) done; multi-terminal
  panes added as a single group (max 4) with horizontal/
  vertical split toggle, new, and close-active (last pane
  close recreates it), shells die when the drawer unmounts
  (original keeps them mounted per thread).
  Follow-up (i18n): language setting mirrors the original
  (packages/contracts default "en", gt.config locale list
  en+de/es/fr/ja/ko/pl/pt-BR/ru/sv/zh, native names and
  system resolution from client-runtime locales.ts; picker in
  Settings > General > Display). Only en+zh catalogs ship
  (zh from the original translations/zh.json by English-source
  lookup, plus hand translations in matching terminology) —
  the other nine locales are listed but fall back to English.
  Catalogs now live in locales/app.yml (rust-i18n v2) consumed
  by NSH's native t()/setLocale (nsh.dev/zh-CN/docs/i18n):
  "system" follows the device via setLocale(null) +
  localeSettings().languages, keys/params type-checked against
  generated translations.d.ts. src/i18n.ts is a thin shim
  (persistence + picker list).
  Keys are English source strings (gt-style); demo thread
  content and demo-fallback replies stay English. NSH Select
  renders nothing without a styled trigger, so both selects
  got custom triggers (env-identification was invisibly broken
  before); settings content remounts on zh<->en switch because
  NSH branch content evaluates once at mount.
  Follow-up (thread management): first completed turn auto-
  titles an "Untitled thread" from the first user message
  (local derivation, original uses model generation);
  sidebar search is a real filter (title/project);
  message meta Copy (Clipboard.writeText) / Fork (clone up
  to that message into a new thread) / Undo (truncate the
  turn, restore its user text as the draft) are wired;
  drafts are per-thread (in-memory only, not persisted).
  Follow-up (composer attachments/@file): paperclip uses NSH
  Picker.pickFiles (picker capability granted in nsh.json;
  docs checked: nsh.dev llms/types — Picker in core types).
  Encoding mirrors the original (OpenCodeRuntime
  toOpenCodeFileParts / v2 promptFiles): 20MB cap; v1 file
  parts (image/text-plain/pdf, data: URLs since the picker
  gives bytes not paths); v2 files[] for images/pdf,
  text files inlined into prompt text (probed: v2 does not
  read data: text parts, file:// paths work but picker has
  none). @mention popover inserts workspace paths as text
  tokens; Enter picks the first match. $skills//commands
  menus remain placeholders (follow-up).
  Follow-up (turn timing): each turn stamps turnStartedAt on
  its first message; ThreadView shows a ticking "Working for
  {duration}" row while running (250ms interval, format:"ms<
  1s, one-decimal s <10s, then s/m+s/h+m+s per original
  formatDuration; zh units 毫秒/秒/分/小时） and a "Worked for
  {duration}" / "You stopped after {duration}" header when
  done (stopped via stopGeneration mark). Deviations: header
  is not collapsible (original folds the work group); demo
  seed activityLabel still shows for seeded turns.
  Follow-up (settings General): Notifications section
  (mode off/notifications/sound/notifications-and-sound per
  contracts, permission flow via NSH Notifications (macOS
  dev host reports unavailable per NSH docs); sound plays a
  generated WAV beep via Sound.load; in-app toast for
  other-thread finish/fail/approval, 5s dismiss, click
  selects) and Sidebar project-grouping switch
  (repository/separate; repository_path rides along in the
  stored value only, toggle mirrors the original). All
  settings Switches now styled (NSH Switch renders nothing
  unstyled — appearance switches were invisibly broken).
  Follow-up (composer $skills//commands): slash menu from
  the server command list (v2 /api/command, v1 /command;
  built-in /compact always prepended per original
  COMPACT_SLASH_COMMAND) and $skill menu from /api/skill
  (v2 only; v1 has no skill list in the SDK mirrored).
  Sending a bare "/name args" routes to the session command
  endpoint (v2 /api/session/{id}/command {name,text}; v1
  {command,arguments}); /compact uses the compact/summarize
  endpoints; goal pause/clear swallows "No goal is set"
  like the original. $mentions filter to known skill ids
  and ride the v2 prompt skills field ($ tokens stay in
  text). Deviations: lists fetched without the location
  object param (server-cwd scoped; client encoding of the
  object param not replicated); compact completion lands
  as "Conversation compacted" text instead of a compaction
  timeline item; v1 skills menu unavailable.
  Follow-up (queue/steer): while a turn runs, Send stays
  available beside Stop. followUpBehavior (default steer,
  General > Follow-ups) decides: steer starts a concurrent
  turn on the same session (pending approvals are declined
  first, as original); queue holds chips above the composer
  (edit loads back into the draft, x removes) and drains
  one per completed turn (not after Stop). /compact forces
  queue. Deviations: Cmd+Enter flip not wired (NSH button/
  submit events carry no modifiers); steer runs a second
  concurrent stream loop rather than true in-run steering.
  Follow-up (settings Chat/Diffs/Providers): Chat page
  added — Composer section (rich-text toggle, send-
  shortcut select enter/mod-enter/mod-enter-multiline,
  show-skills-in-slash-menu switch) and Follow-ups moved
  from General (description varies by sendShortcut per
  original templates). Sources: original
  SettingsPanels.tsx + contracts settings.ts defaults +
  composer-logic.ts composerRequiresModifier (mod-enter
  always requires the modifier; mod-enter-multiline only
  for multiline drafts; Shift+Enter never sends). NSH:
  Input.onKeyPress carries no modifiers (docs "Forms and
  the keyboard"), so Cmd+Enter goes through keymap.bind
  (docs nsh module, "keyboard shortcuts") with
  when:"always" (default suppresses it while the input
  owns Enter) scoped by composer focus; submitBehavior
  switches submit/newline per mode + draft. Skills join
  the / menu when the switch is on ($ menu unchanged).
  Diffs page: layout (stacked->DiffLayout "unified",
  split->"split"), hide-whitespace default, default file
  state (collapsed<->expandAll), diff colors reusing the
  appearance diffColorScheme — all passed to DiffView.
  Providers page (read-only subset; original manages
  instances/auth): connected providers from the model
  catalog (initial letter, name, default model, model
  count) with Refresh (fetchModelCatalog cache bypass)
  and offline reason line. Deviations: rich-text toggle
  is stored-only (NSH composer is a plain Input; no
  formatted-Markdown rendering while typing); Providers
  has no instance/auth management. Cmd-flip wired next:
  composer.sendAlternate via keymap — mod+enter flips
  while running unless the send mode requires the
  modifier, then mod+shift+enter flips (original
  resolveShortcutForComposerModifier in
  packages/shared/src/keybindings.ts). Deviation:
  thread.steerQueuedMessage (default mod+shift+enter:
  steer the first queued message now) not wired — in
  mod-enter modes that keystroke flips instead, as the
  original's modifier resolution also reassigns it.
  Follow-up (settings Keybindings, read-only subset):
  page lists only shortcuts actually wired in NSH —
  Send message and Composer: Opposite Queue or Steer
  Action (original label) — with keystroke chips from
  keymap.label() following the Chat send-shortcut mode
  (mod-enter-multiline shows both contexts), plus the
  original's search box ("Search keybindings", "No
  matching actions."). Deviation: original is a full
  remapping editor over ~80 default commands persisted
  server-side (KeybindingsSettings.tsx); NSH has no
  such store and most of those commands don't exist
  here, so the page is a truthful read-only list of the
  two wired bindings with a fixed-shortcuts note.
  Follow-up (sidebar style alignment): thread cards
  now rounded-md with bg-sidebar-row-active/hover
  tokens (original --sidebar-row-* values in nsh.json:
  light zinc-25/white, dark fg color-mix 8/11% over
  card), px-2.5/py-2 content (row-content-inset
  0.625rem / content-inset 0.5rem), top line h-5,
  title medium unless idle, bottom meta mt-0.5
  min-h-4; status slot text-xs medium with
  warning-foreground / emerald success colors;
  no folder headers — flat card list in both
  grouping modes, matching the original default
  (folder headers + slim rows exist only under
  boringSidebarEnabled, default false in contracts
  settings.ts; NSH does not implement that mode);
  search field h-8 with size-7
  header icon buttons; Settled shelf header h-8
  CollapsibleSectionHeader styling (no rule, count +
  chevron right); footer utility row = Settings/Bots/
  Usage size-8 rounded-lg left-packed, no top border;
  sidebar min width 208 (original 13rem min, 256
  default). Sources: SidebarThreadRow.tsx,
  SidebarChrome.tsx, SidebarThreadHeader.tsx,
  SidebarProjectFolderHeader.tsx, SidebarListMarkers
  + ui/collapsible-section-header, ui/sidebar
  variants, index.css tokens, threadSidebarWidth.ts.
  Deviations: NSH host does not generate
  text-secondary-label/text-success-foreground
  classes (verified: unknown-class warnings persist
  despite tokens in nsh.json and generated
  tokens.d.ts) — those colors go through token()
  reads (documented TSX mechanism); meta text that
  the original colors via sidebar-muted-foreground
  uses text-muted-foreground (same token value both
  modes). theme.ts LIGHT_VARS/DARK_VARS duplicate
  nsh.json and must mirror every token — explicit
  light/dark appearance via setTheme otherwise drops
  missing tokens to host defaults (verified: dark
  mode sidebar meta text went near-black until the
  new tokens were added to both tables); selected
  selected light ring is an inset boxShadow with
  token("sidebar-border") in light scheme only
  (ring-{token} classes rendered near-black in the
  dev host; original is light:ring-1 ring-inset
  ring-sidebar-border/70); Bots sidebar section
  (SidebarBotsSection) not reproduced — NSH has no
  bot registry/conversations yet; footer omits
  Pull requests/Issues (conditional in original,
  unsupported here); card height content-driven
  (~78px natural) not forced; agentNote diagnostic
  line retained (no original counterpart).
  Follow-up (settings Voice + composer dictation):
  Voice page subset — Dictation shortcut select
  (auto/hold/toggle, original labels+hints from
  VoiceSettingsPanel SHORTCUT_MODES; default auto
  per contracts) persisted in GeneralSettings, plus
  Speech.available() status row. Composer mic wired
  to the nsh-extra speech module (added via
  nsh add nsh-extra --features speech; capability
  "speech": true): interim results replace the
  segment after the draft captured at start (space-
  joined), stop finalizes, send aborts keeping the
  interim text, results captured for a previous
  thread are dropped. Modes: toggle = tap start/stop;
  hold = press-down/up; auto = tap toggles, >=500ms
  hold stops on release (keyboard press toggles).
  Errors surface as inline warning text under the
  composer. Sources: original VoiceSettingsPanel
  SHORTCUT_MODES, contracts voiceShortcutMode/
  speechLanguage defaults; NSH nsh-extra speech
  module docs in its crate (Speech.start/on/stop/
  abort, available, fake for nsh/test). Deviations:
  on-device system recognizer instead of the
  original's environment/cloud speech engines; no
  microphone selection/order or mic test (module has
  no device API, system default mic); no language
  picker (system language via lang omitted); no
  cloud transcription, read aloud, filler-word or
  post-processing options (footer note on the page);
  submission is not blocked while dictating
  (original blocks, then submits after dictation) —
  NSH aborts the session on send instead; hold mode
  is pointer-only (keyboard press toggles in
  toggle/auto).
  Follow-up (provider mainline: true v2 steer):
  steer now delivers into the running execution
  instead of a second concurrent stream loop.
  Per original OpenCode2Adapter.steerTurn
  (packages/provider-opencode/src/server/v2/
  adapter.ts): prompt with delivery:"steer" and a
  deterministic inbox id (msg_t3_steer_{session}:
  {rand}); the running turn stays open while its
  steers set is non-empty and ends on execution end
  only once sighted (user message id in session
  messages). NSH: steerOpenCode in src/agent.ts
  (registry steerIdsByThread; loop holds sseState
  .idle / session-idle returns while pending,
  consumes sighted ids via messageIdsInPayload);
  App appends the user row immediately and queues a
  chip instead if the steer POST fails. Probed
  against an isolated serve copy: POST prompt with
  {id, delivery:"steer"} -> 200, custom id preserved
  on the user message. Deviations: stranded steers
  (server never starts their execution) end the turn
  after ~40 idle polls instead of the original's
  rollback-based cancellation; v1 transport and the
  replay provider keep the legacy concurrent-loop
  steer; steer sends carry no model (session model
  continues, as in the original).
  Follow-up (provider mainline: Providers page &
  instances): the read-only catalog list is replaced
  by the original's two-pane instance management
  (ProviderSettingsPanel.tsx structure): left list
  with enable switches, version + auth status from
  live CLI probes (probeProviderBinary in agent.ts:
  path via known dirs/login shell, --version, and
  per-driver sign-in probes — opencode auth list
  "stored", claude auth status JSON loggedIn +
  apiProvider, pi auth print-api-key); right detail
  always with Status switch, Display name, Usage
  access switch (persisted only), Executable path
  (committed on blur; the OpenCode instance drives
  serve discovery override + enable gate via
  applyServeConfig), Environment variables editor
  (exported into probe/login shells), Account with
  Provider-default select and Sign in opening a
  terminal overlay running `<bin> auth login`
  (TerminalPane initialInput), and two-step Delete
  (default OpenCode instance cannot be deleted).
  Add provider form: display name, driver kind
  (OpenCode/Claude Code/Pi/Custom), executable.
  Instances persist in Storage
  (t1code-nsh.provider-instances.v1, shape mirrors
  contracts providerInstance.ts). Deviations:
  single-device (no environment/project scope
  selectors, no install/update management — runtime
  rows degrade to executable+env); other drivers
  are detected/recorded only — chat still runs
  solely on the OpenCode serve (Claude/Pi/Codex
  agent transports are separate provider packages
  not yet ported); pi auth probe uses
  print-api-key presence (no generic check);
  custom executable paths outside
  capabilities.process.execute grants fail version
  probes through run() but still spawn serve/login
  via the granted login shell; account select has
  only Provider default (no multi-account store);
  delete has no server sync (local only).
  Follow-up (provider mainline: Pi transport): pi
  is now a working chat provider alongside OpenCode
  and Replay. Per packages/provider-pi rpc.ts:
  one long-lived `pi --mode rpc` child per thread
  (login-shell wrapper with instance env), JSONL
  requests (prompt, set_model via resolvePiModelPair
  on get_available_models pairs, compact, abort),
  events mapped to the timeline (message_update
  text/thinking deltas -> cumulative onText/
  onReasoning, tool_execution_* -> tool rows via
  piToolPartFromEvent, agent_end resolves,
  assistant errorMessage rejects). /compact maps to
  the RPC compact request. Catalog: pi models merged
  from `pi --list-models` (parsePiListModels) into
  fetchModelCatalog (fire-and-forget after the
  OpenCode catalog, also on the offline path);
  picker selection providerID "pi", modelID
  "{provider}/{id}". App no longer gates pi turns
  on OpenCode serve availability (spawn failure
  degrades to the demo row with reason, as elsewhere).
  Verified by a protocol probe over the same
  login-shell spawn (get_state/get_available_models/
  set_model/prompt -> agent_end, ~23s mostly model
  latency) and a macOS picker screenshot showing
  the Pi rail with real models; a live-chat suite
  test was not kept because the 30s test cap is
  below model latency under the test host.
  Deviations: pi tools run without approval gating
  (extension_ui requests ignored; original adapter
  maps some to approvals); subagent/background/
  compaction items not mapped (compaction_end
  ignored beyond the compact command); one pi
  process per thread kept for the app lifetime (no
  idle reaping); catalog pi entry uses command
  resolution, not a custom instance executable
  path (session spawn does use instance
  executable/env).
  Follow-up (model picker reasoning effort): models
  that list reasoning levels now expose them in the
  picker, per the original trait system
  (ComposerModelEffort/ComposerEffortColumn,
  descriptor label "Reasoning" for OpenCode;
  status.ts openCodeVariantDescriptors prepends a
  Default choice and labels levels via
  reasoningVariantLabel, xhigh = "Extra High").
  Catalog: v2 models carry efforts=["default",
  ...variant ids] from /api/model variants; v1
  parse reads a variants array defensively; Pi
  entries come from RPC get_available_models
  thinkingLevelMap (canonical Pi order, non-null
  only; --list-models table as fallback without
  levels). Picker: Reasoning section under the
  list for the hovered/selected model ("No effort
  levels" when none), Default first for OpenCode;
  choosing a level selects that model+effort and
  closes. Selection persists effort in modelPrefs.
  Composer shows the level label (label mode) or
  filled bars (bars mode) via effortGlyphFor, a
  port of resolveEffortGlyph (max/default/ultra/
  ultracode are named labels; off-first lists count
  from the off level). Sending: v2 model ref gets
  variant when the level is listed for the model
  (adapter modelRef guard); v1 prompt payloads get
  top-level variant; Pi sends set_thinking_level
  after set_model when the level is a known Pi
  level. Deviations: picker effort UI is the footer
  segmented bar bound to the selected model's
  traits (original ComposerEffortBar; hover does
  not change it — ModelPickerContent picks a
  highlighted model before moving focus there);
  the legacy side-column variant
  (ComposerEffortColumn, test-only in the original)
  is not reproduced; model selection does not close
  the picker (original handleModelSelect never
  closes; NSH closes via X/trigger toggle only — no
  outside-press dismissal yet);
  switching models resets effort (original traits
  are per-model selections); v1 catalog efforts
  only when the payload carries variants; no
  Default reset to a Pi baseline level (Pi default
  choice omitted, unset = session default).
  Follow-up (provider brand logos): provider
  surfaces show brand marks like the original's
  ProviderInstanceIcon (bundled Icons.tsx marks +
  per-package client icons with light/dark fills).
  NSH: BRAND_ICONS in src/Icon.tsx with verbatim
  paths/fills — OpenCode (provider-opencode
  client.ts: frame #211E1E/#F1ECEC, inner
  #CFCECD/#4B4646), Pi (provider-pi client.ts:
  #0F0F0F/#F5F5F5, evenodd), Claude (Icons.tsx
  ClaudeAI, #d97757), Anthropic (Icons.tsx A mark,
  black/white), OpenAI (Icons.tsx knot,
  black/white). brandIconName maps driver kinds
  and catalog provider ids (opencode-go ->
  OpenCode). Used in the model picker rail + rows,
  Providers settings list, and the composer chip
  (replacing the generic asterisk when the
  selection's provider has a brand). Scheme comes
  from the appearance setting resolved at the App
  layer, not colorScheme() alone (host scheme does
  not follow setTheme overrides — verified dark-mode
  fills were wrong until threaded through).
  Deviations: Antigravity (PNG data-URL asset) and
  other ACP-registry agent logos not bundled
  (initial-letter fallback); instance accent colors
  and logo badges from the original not reproduced.
  Follow-up (provider mainline: Add Provider wizard):
  the inline add form is replaced by the original's
  modal wizard (AddProviderInstanceDialog +
  AddProviderInstanceDialog.logic): Provider ->
  Identity -> Config steps with step-header
  navigation gated by instance-id validation
  (resolveWizardNavigation ported to persistence.ts
  with deriveInstanceId/deriveAvailableInstanceId/
  validateInstanceId; reserved ids codex/
  claudeAgent). Step 1 picks a driver from brand
  cards (featured drivers; Custom under Show more).
  Step 2 Identity: Label (prefilled with the driver
  label), derived Instance ID (editable override,
  errors shown after a blocked advance), Accent
  color (theme preset swatches; stored on the
  instance and used as its list tile background).
  Step 3 Config: Binary path (per-driver original
  descriptions; honored by serve override/probes/
  login), Pi Launch arguments (appended to the RPC
  spawn), Environment variables editor; Custom
  requires an executable. Create persists
  enabled:true and selects the new instance.
  Deviations: no ACP Registry search step (Custom
  covers a local executable); no environment
  scope (single device); no in-wizard sign-in step
  (Sign in lives on the detail pane; Codex's direct
  sign-in shortcut has no NSH equivalent yet); no
  serverUrl/serverPassword/claude-home fields
  (not honored by NSH transports); accent colors
  are theme presets, not the original custom color
  picker; step summaries simplified to labels.
- Follow-up (provider mainline: stdio transports — ACP/Codex/Claude):
  the remaining driver kinds gain real chat transports. Driver slugs
  now mirror contracts model.ts (codex, claudeAgent, cursor, grok, fx,
  kiro, muse, pi, acpRegistry, opencode, antigravity; legacy NSH
  "claude" migrates to claudeAgent on parse) and default instances are
  seeded for opencode/claudeAgent/codex/pi/antigravity/fx/kiro plus an
  acpRegistry "omp" instance (deviation: seeded enabled, contracts
  defaults several disabled — users can toggle in Providers).
  ACP (provider-acp AcpSessionRuntime shapes; fx \`fx acp\`, kiro
  \`kiro-cli acp --agent-engine=v3 --auth-method=cli\`, antigravity
  \`agy acp\`): initialize (protocolVersion 2, fs/terminal caps false),
  session/new, session/prompt, model learning from session/new
  (availableModels or model configOption, persisted
  t1code-nsh.acp-models.v1 and merged into the picker catalog),
  session/set_model / set_config_option, fx mode mapping
  (ask/auto/full-access), session/request_permission → approval card
  (option kinds allow_once/always/reject mapped; auto modes
  auto-answer), session/cancel on stop. Codex (effect-codex-app-server
  NDJSON framing + generated schema; CodexAdapterV2 defaults):
  initialize + initialized, thread/start, turn/start with per-mode
  approvalPolicy/sandboxPolicy (untrusted+readOnly / on-request+
  workspaceWrite / full-access granular+dangerFullAccess),
  item/agentMessage/delta + reasoning deltas, item started/completed
  tool parts, the three requestApproval reverse requests, bare
  /compact via thread/compact/start, turn/interrupt on stop, catalog
  via live model/list with static fallback. Claude (ClaudeAdapterV2 +
  Agent SDK spawn shape): long-lived stream-json child with
  --permission-prompt-tool=stdio; can_use_tool control requests map
  to the approval card (allow with updatedInput / deny), text/
  thinking deltas stream, tool_use/tool_result become tool rows,
  --resume respawns on model/effort/mode change, interrupt on stop
  with an 8s grace kill. Wizard gains Codex/Antigravity/fx/Kiro/
  ACP Registry (Agent ID field) cards; probes cover codex login
  status; catalog merges Claude aliases + Codex + ACP seeds/learned
  models even offline. Steer on stdio transports queues a chip
  (one turn at a time per session) instead of concurrent loops.
  Verified: headless 30/30 App.test (incl. pure-helper suite for all
  three transports); wire shapes probe-verified against the real
  binaries with standalone NDJSON probes (agy 1.5.27 ACP turn +
  omp 19.4.9 ACP turn over configOptions models; claude 2.1.337
  stream-json text turn and a permission-gated Write approved via
  control_response that really landed on disk). The NSH test host
  blocks process spawn even with --target macos (run and spawn both
  ERR_FEATURE_UNAVAILABLE), so in-app live turns remain a manual
  \`nsh run\` check, same as prior milestones.
  Deviations: cursor/grok/muse driver kinds register/probe but have
  no transport (Muse custom protocol and Cursor SDK not ported);
  ACP Registry distribution download/install not supported (network
  is loopback-only) — only locally-verified specs ship (omp,
  antigravity-acp) plus explicit instance executables for other
  agentIds; ACP plan/available_commands/usage updates have no NSH
  surface; Codex permissions approval echoes the requested profile;
  Claude AskUserQuestion gets a generic deny (no question UI);
  stdio native session ids are in-memory only (no cross-restart
  resume except Claude within a run); antigravity/fx/kiro probes
  are version-only (no stable auth-status command wired).
- Follow-up (settings Projects/Source control/Worktrees): the three
  remaining Code-group pages are wired (single-device collapse of the
  original scoped panels; sources: ProjectDefaultsSettings.tsx New
  threads/Repositories sections, ProjectsSettings.tsx +
  ProjectActionsSettings.tsx, WorktreesSettings.tsx +
  BranchNamingSettings.tsx + StorageSettings.tsx cleanup rows,
  SourceControlSettings.tsx + SourceControlWritingSettings.tsx;
  defaults from contracts settings.ts). Projects: project chips
  (NSH projects are the data.ts pair), per-project default model
  (App default = no override) and default permissions wired as
  send-time fallbacks in App.tsx when a thread has no per-thread
  pref, Automatically pull / remove-agent-credits / PR merge method
  / worktree submodules switches+selects, per-project automatic
  worktree cleanup mode (inherit/off/custom + shared cleanup rules
  rows), and Actions (add/edit/delete/run; Run executes in a modal
  PTY terminal in the project cwd — the login-overlay pattern —
  instead of the bottom drawer). Worktrees: location, start-from-
  origin (default on), submodules, branch naming (static prefix /
  semantic status text / custom instructions), cleanup rules
  (keep-when select, inactive/settled retention day inputs with
  Never placeholder, on-delete/on-merge/unchanged switches).
  Source control: provider rows (github/gitlab/bitbucket/
  azure-devops/forgejo/gitcafe/tanstack-source) with live gh/glab
  auth probes and offered-in-picker switches (unset = off except
  github, per contracts), plus the Commits & pull requests writing
  section (style mode + custom instructions, review guides +
  separate model + instructions, follow-templates, separate writer
  model). New settings persist in three Storage keys
  (project-settings/worktree-settings/source-control v1) with
  parse-clamped defaults; ~100 new locale keys (en+zh). Text inputs
  use a local-draft DraftInput (wizard exeDraft precedent):
  controlled straight-to-props inputs lose batched keystrokes
  against the parent round-trip (probe-verified; two app.type
  calls with a render gap land both chars).
  Deviations: no machine/project/checkout scoping (one device);
  Workspace (local/worktree env mode) row omitted — NSH threads
  have no env modes; project name/icon/repository editing omitted
  (projects are the fixed data.ts pair, capability roots fixed);
  action shortcuts and t3.json-declared actions not supported;
  auto-pull/credits/merge-method/submodules/cleanup/writing/
  review-guide settings are stored but not enforced (no pull,
  worktree-creation, PR, or text-generation surfaces in NSH yet);
  fallback-model (global, usage-based) not ported; instruction
  fields are single-line Inputs (no NSH Textarea); bite-size
  probes only cover gh/glab. Verified: nsh check green; headless
  tests incl. parse suite (contracts defaults/clamping) and a UI
  test persisting autoPull, branch prefix, and a GitHub offer
  toggle. Manual macOS screenshot pass still pending (same class
  of check as prior milestones).
- Follow-up (settings Threads + Archived threads): thread lifecycle
  completion. Threads page (original ThreadsSettingsPanel sections,
  contracts defaults): New projects (base directory + ghq clone
  layout), New threads global defaults (model/fallback/permissions
  from ProjectDefaultsSettings category "general"; precedence is
  now thread pref > project default > global default, wired at
  send time in App.tsx), Usage limits (auto-resume/snooze
  switches), Auto-settle (merged switch, inactive switch + days
  input defaulting to 7, keep-with-PR switch), Text generation
  (text-generation model, title instructions, response streaming
  turn/paragraph select), Updates (provider version checks,
  continue after restarts), Background activity (keep awake).
  Archived threads: Thread.archived flag (persisted via the
  existing spread), sidebar lists filter archived out, archiving
  from the details card re-selects the first active thread (and
  load-time selection skips archived), Archived settings page
  groups archived threads by project with Unarchive and two-step
  Delete (inline Confirm delete) actions. New keys ~46 (en+zh).
  Deviations: Workspace (local/worktree) row omitted (NSH threads
  have no env modes); Snooze presets section omitted (no snooze
  surface); Diagnostics/App/Legal sections of the original panel
  stay with their own NSH placeholder pages; usage-limit,
  auto-settle, updates, background, title-instruction, streaming-
  mode, fallback-model and new-projects settings are stored but
  not enforced (no server-side counterparts; NSH titles are
  derived locally, threads carry no activity timestamps or PR
  state); archive entry point is the details card button (no
  sidebar row menu in NSH); archived list is unvirtualized
  (original chunks rows for thousands of threads). Verified:
  nsh check green; headless parse test (contracts defaults/
  clamping) + UI test (archive from details card -> Archived
  page -> unarchive -> storage assertions, Threads toggle
  persisted).
- Follow-up (sidebar operations): thread rows gain always-visible
  inline operations (original SidebarThreadRow hover actions +
  context menu, NSH-adapted): pin/unpin (star; pinned threads sort
  first and carry a star marker), inline rename (draft input with
  confirm/cancel, persisted), archive, and two-step permanent
  delete (armed trash icon, same pattern as the Archived page).
  The Settled shelf is now a working toggle: expanding it moves
  idle unpinned threads out of the main list into the shelf
  section (closed by default keeps the full list; deviation: NSH
  idle status stands in for the original settled state). Header
  wiring completed: panel-left toggles the sidebar (mirrored by a
  new panel-left button in the ThreadView header), Add project
  opens Settings at the Projects page (SettingsView now takes an
  initialSection; the gear resets it to Appearance), footer Bots
  opens the Bots settings page, and the global New thread button
  now creates threads in the selected thread's project instead of
  a hardcoded one (so project default model/permissions apply).
  Deviations: row operations live in the right-click context menu
  (onContextMenu + Menu.popup; corrected after a docs check of
  .nsh/types — an earlier always-visible icon-button iteration was
  removed at user request, keeping rows clean like the original);
  pin uses a star icon
  (no lucide pin path in the local icon set); no snooze/draft/
  wake row actions, no drag reorder, no folder headers or Bots /
  Pull requests / Issues sidebar sections (Usage footer button
  still unwired — no Usage settings page exists yet). Verified:
  nsh check green; UI test pin->unpin, inline rename, row archive
  and Add-project navigation all persist as expected; full
  headless suite green (existing title-press selection flows
  unaffected by the Button->View row restructure).
- Follow-up (sidebar re-audit, source -> NSH docs -> code): the
  sidebar was re-audited in the mandated order after the context-
  menu miss. Original sources: SidebarThreadRow.tsx (2499 lines:
  pin marker/unpin-on-hover, settle/unsettle, snooze menu, inline
  rename, draft indicator, branch/subagent/provider markers,
  jump hints, drag sort), threadActionMenu.logic.ts (the full
  thread menu item set), SidebarThreadGroup.tsx (logical group
  headers + group menu), SidebarChrome.tsx (header/footer).
  NSH docs consulted (official .md pages, not generated types):
  elements/menu.md (ContextMenu/MenuItem/Submenu are the
  documented app-styled menus; cascades must use Submenu) and
  modules/nsh.md Clipboard section. Decision: row menus moved
  from the native Menu.popup to the drawn ContextMenu component
  (app-styled like the original; testable via rightClick + press).
  Implemented on top of the previous pass: full thread menu
  (Pin/Unpin, Settle/Un-settle, Rename, Regenerate title via
  local derivation, Mark unread/read gated like the original
  hasCompletedRun && !isRunning, New thread on {branch}, Move to
  project submenu (disabled while running), Copy submenu
  (Path/Branch/Thread/Thread ID via Clipboard.writeText), Discard
  draft when a draft exists, Project settings, Archive thread,
  two-step Delete), a real settled flag (settled threads leave
  the main list for the Settled shelf; pinning clears settled,
  mirroring the original promotion rule), unread semantics
  (Done status only when unread, cleared on select), unsent-
  draft indicator with tooltip, search now matches message text,
  and the dead Usage footer button removed. Deviations:
  logical groups, snooze/wake, pop-out, share-guest,
  continue-elsewhere, turn-into-project, find-in-thread,
  auto-settle submenu, bulk selection actions, drag reorder,
  jump hints + keyboard jump, Electron back/forward, Bots
  section, PR/Issues footer entries and hover-only row actions
  are not ported (server/multi-window concepts or superseded by
  the user-directed menu-only rows); clipboard contents cannot
  be asserted in the headless harness (fake clipboard records
  nothing — same limitation as the message Copy test, so the
  Copy submenu test asserts selection/menu-close instead);
  mark-read item is an NSH addition (original only marks unread).
  Verified: nsh check green; menu tests drive the drawn
  ContextMenu end-to-end (pin/unpin, draft discard, mark
  unread + clear-on-select, settle/unsettle via shelf, copy
  submenu selection, move-to-project submenu, archive) plus
  rename/regenerate/delete flow.
- Follow-up (Git actions surface): the stored Source control /
  Projects settings gain their execution surface, ported from
  GitActionsControl.logic (resolveQuickAction status machine and
  Commit/Push/Create PR menu gating), GitActionsControl.tsx
  commit dialog (file checklist, blank message auto-generates),
  serverRuntimeStartup.autoPullProjects semantics, and
  TextGenerationPresets instruction strings (verbatim). NSH
  surface: DetailsCard gains a Git section (primary quick-action
  button mirroring the original state machine, ellipsis Menu with
  Commit/Push/Create PR, disabled hints rendered inline);
  Commit dialog (per-file include toggles with numstat counts,
  blank message generates via the writer model selection —
  falling back to the thread/project/global model — through a
  one-shot temp-key prompt on the existing transports, disposed
  after); PR dialog (push if needed, generated title/body with
  optional repo PR template when followChangeRequestTemplates is
  on, gh pr create with body file, URL surfaced in agentNote);
  auto-pull at startup for opted-in projects using the original
  skip conditions (default branch + upstream + not ahead + behind
  + clean tree -> pull --ff-only; NSH runs it once at startup
  instead of startup + fetch interval). Docs consulted: NSH
  elements/menu.md + modules/nsh.md (Clipboard) in the previous
  pass, elements/dialog.md here (Dialog exists; new dialogs keep
  the app's established custom-overlay pattern for consistency);
  git/gh execute via run() (git grant) and the login shell (gh).
  Deviations: no Publish-repository wizard (no-remote case shows
  a disabled hint), no open-PR awareness (Push & create PR on a
  branch with an existing PR fails at gh with its error shown),
  no per-host drivers (gh only), PR body/model inputs single-line
  (no NSH multiline Input in use), push has no confirm dialog,
  generation runs on the chat provider instead of a dedicated
  text-generation driver, merge-method/credits settings remain
  stored-only (no merge surface). Verified: nsh check green;
  pure tests for the quick-action matrix, menu gating,
  porcelain/numstat parsers and prompt builders; headless UI
  test for the disabled-hint state and options menu; git command
  output shapes sanity-checked against this repo. Live
  push/commit/PR round-trips need a real remote + `nsh run`
  (test host cannot spawn processes). One bundler gotcha found:
  two conditional JSX blocks on the same line are misread as a
  text node ("text in <View>") — keep conditionals line-separated.
- Follow-up (worktree creation flow): stored worktree settings gain
  execution. Sources first (ThreadLaunchService base resolution +
  branch-conflict rules, BranchNamingSettings modes, contracts
  defaultThreadEnvMode null -> t3.json -> local), then NSH docs
  (sandbox-and-capabilities: fs roots gate every path, picker
  grants no fs access; process cwd must sit in an fs.write root).
  Design: threads carry envMode (resolved at creation from
  per-project override > global ThreadDefaults, both new
  Workspace settings rows; default local) and workspacePath.
  Worktree threads create their checkout lazily on first send
  (closer to the original first-message naming): branch name from
  the first user message (static prefix slug; semantic/custom via
  a one-shot text generation with sanitized fallback to static),
  base ref via startFromOrigin fetch of the remote default branch
  with local-default/HEAD fallbacks, submodules per setting
  (--init / --init --recursive / skip, best-effort). Default
  location <project>/.git/t1code-worktrees/<slug> — inside the
  capability root and invisible to the main checkout's git
  status (probe-verified in a scratch repo); a custom
  worktreesDirectory is honored only inside the project root and
  rejected otherwise with a visible reason. ThreadView header
  shows a Local/Worktree segmented chip for unstarted threads
  (switching is creation-time only; started worktree threads show
  a static Worktree chip); loaders, diff, terminal and agent
  spawns all resolve through workspacePath. Permanent thread
  deletion removes the worktree when cleanup.onDelete is on
  (git worktree remove, no --force; failure is noted, never
  silent). Deviations: no per-project worktree layout commands,
  no fast checkout cache, no glovebox/scratch strategies or
  multi-repository projects, auto-settle/cleanup sweeps remain
  stored-only (only the on-delete removal is wired), semantic/
  custom naming falls back to static on generation failure,
  worktree creation failure degrades to the local checkout with
  the reason in agentNote. Verified: nsh check green; pure tests
  (branch naming, sanitization, target-path rules) and a UI test
  (env chip -> worktree mode persisted -> send degrades
  gracefully headless); full suite green. Live worktree creation
  needs `nsh run` (test host cannot spawn git).
- Follow-up (real Browser panel): the demo HTML preview surface is
  replaced by a working browser (sources first:
  components/preview PreviewPanel/PreviewView/PreviewChromeRow/
  PreviewEmptyState + browser/webUrl.ts loopback rules; then NSH
  docs: elements/web-view.md — src/allowOrigin/
  onNavigationStateChange/ref methods — and
  sandbox-and-capabilities.md webview section). New
  src/BrowserPanel.tsx: tab strip (add/close/select, labels from
  page title or hostname), chrome row (Back/Forward/Stop-or-
  Refresh wired to the WebView ref, address input with Enter to
  navigate), capability-gated navigation via per-tab allowOrigin
  from the entered URL's origin with capabilities.webview
  runtimeOrigin declared (hosts stays empty; in-page navigations
  to other origins are denied by the platform and surface via
  onError), empty state with persistently stored recently-used
  URLs (max 8, removable) and local dev servers discovered by
  loopback port probe (5173/3000/5174/4173/4321/8080/8000/5000/
  4200/9000...), and Storage-persisted tabs (restored on mount;
  page state itself is not preserved across panel switches).
  URL normalization follows the original loopback heuristics:
  bare hosts -> https, localhost/127.0.0.1 -> http, ./ ../ ~/
  absolute and .html paths -> file:// (resolved against the
  project cwd), other schemes and free text rejected with a
  visible hint (no search engine). Deviations: local WebView
  only (no Electron/server browser surfaces, no agent browser
  control), no find bar, zoom/device toolbars, annotations,
  recording or mini-player, no Files-tab click-to-preview
  wiring (typed paths only; NSH Picker returns bytes, not
  paths), only the active tab's web view is mounted, single-line
  body-less chrome (no per-tab favicons). Verified: nsh check
  green; pure tests for normalization/origin/tab+history parsing;
  UI test navigates to a loopback URL, sees the tab chip, and
  confirms persisted tabs. Live page rendering needs `nsh run`
  (test host cannot load real pages).
- Follow-up (Tools settings — MCP management): the Tools page is
  wired as direct management of the agents' own config files
  (sources first: ToolsSettingsPanel.tsx managed + "Found in your
  agents" sections and server-side mcp/AgentMcpServers.ts
  discovery; then NSH docs: standard-modules.md fs roots +
  sandbox-and-capabilities.md). Discovery reads the same six
  files as the original (Claude ~/.claude.json incl. per-project
  entries, Codex ~/.codex/config.toml, Grok Build ~/.cursor/
  mcp.json, Kiro ~/.kiro/settings/mcp.json, Antigravity
  ~/.gemini/antigravity/mcp_config.json, fx ~/.fx/mcp.json) plus
  OpenCode ~/.config/opencode/opencode.json (NSH addition: it is
  the file the opencode serve actually reads; also verified
  against this machine's real configs). New agent.ts layer:
  unified McpServerEntry model, JSON/JSONC + TOML section parsers
  (Codex env passthrough and bearer-token patterns preserved),
  pure textual editors (JSON re-serialized merged in place;
  TOML sections replaced textually so the rest of the file is
  byte-preserved), per-source enable semantics (opencode
  enabled, Codex enabled=false, others disabled flag), and an
  MCP probe (stdio initialize/tools/list over JSON-RPC with env
  expansion through the login shell, or HTTP initialize +
  tools/list with session-id propagation). UI: grouped-by-agent
  rows with transport summary, agent filter, Test/Edit/Delete
  (two-step), enable switches, add/edit form (stdio/http, args
  quote-aware split, env/header KV rows), loading/error/empty
  states matching the original strings. nsh.json fs roots gain
  the exact config paths (dirs + ~/.claude.json file). Pi is not
  a source (no mcpServers config; MCP comes via extensions).
  Deviations: no T3-managed MCP gateway/registry section and no
  sign-in/OAuth flow (the page footnote says so); Claude
  per-project entries are read-only; editors normalize JSON
  formatting on save and drop unknown Codex section keys when a
  section is rewritten; Claude/Codex env-var override dirs
  (CLAUDE_CONFIG_DIR/CODEX_HOME/FX_HOME) are ignored (defaults
  only); probe uses the login-shell environment. Verified:
  nsh check green; pure parser/editor tests (JSON shapes,
  Codex TOML round-trip incl. subtable delete, JSONC tolerance,
  args splitting); UI test renders the page against this host's
  real configs (discovery found Grok Build + OpenCode servers
  live in the test run) and opens the add form.
- Follow-up (sidebar logical groups): NSH now has the original's
  thread groups (sources first: contracts ThreadGroup {id,name}
  embedded on the thread, client-runtime threadGroups.ts
  adjacentGroupMembers placement, SidebarThreadGroup header +
  group menu, ThreadGroupDialog add/rename/dissolve flows,
  threadActionMenu group items; then NSH docs elements/menu.md
  drawn ContextMenu/Submenu, already read in the sidebar pass).
  Model: Thread.group?: {id,name} persisted with the thread (no
  separate registry — groups derive from threads like the
  original); group rename/dissolve rewrite all members; Pin/
  Settle group fan out to members (pinning clears settled,
  mirroring the original promotion rule). Rendering: exported
  pure buildSidebarBlocks pulls each group's members adjacent at
  the first member's position under a collapsible header
  (chevron, folder-tree icon, status dot from member states,
  count, actions menu with New thread in group per-project
  submenu / Pin / Settle / Rename / Ungroup, also on right-click
  via Menu.popup); collapsed ids persist in Storage. Settled
  groups collect in the Settled shelf (all members settled),
  partially settled groups show their settled members in the
  shelf and the rest in the main list. Thread menu gains the
  Add/Move to group submenu (existing groups by name + New
  group...) and Remove from group; the App-level group dialog
  handles add (typing an existing name joins it, quick list),
  rename and dissolve ("Threads stay in their current lists.").
  Deviations: no snooze/wake (group or thread), no bulk
  selection actions, no drag reorder of groups/threads, no
  multi-environment destinations (projects only), no group
  diffs display, collapse is instant (no animation), header dot
  simplified. Verified: nsh check green; pure blocks test +
  UI flow test (add via dialog, collapse/expand from header,
  pin group, dissolve) green; full suite green.
- Follow-up (Scheduled tasks): the Scheduled tasks settings page
  and an in-app scheduler, ported from contracts
  scheduledTask.ts (interval >=60s, fixed_time HH:MM + weekdays,
  once ISO, webhook excluded), server Schedule.ts semantics
  (next-run computation, 10-minute fixed-time grace, missed
  slots skipped rather than caught up, already-running
  occurrences held/rescheduled, once tasks count from run start
  so manual early runs do not consume them), and
  ScheduledTasksSettings panel fields. NSH model in
  persistence.ts (t1code-nsh.scheduled-tasks.v1: tasks + capped
  run history; runs left "running" by a dead session are failed
  on load). Scheduler ticks every 20s while the app is open:
  due tasks launch runs through the normal startTurn path
  (new thread per run, bound thread continue, or fresh_session
  via provider-session reset), with per-task model/permission/
  env-mode applied; completion is recorded from startTurn's
  outcome (including the demo-fallback "failed" landing), and
  other-thread finishes reuse the existing toast path. Settings
  UI: task rows (schedule summary, next run, last-run status +
  error, enabled switch, Run now, edit, two-step delete) and an
  add/edit form (title/prompt, schedule kind with interval
  minutes / time + weekday chips / once datetime, project,
  destination thread mode + thread picker, workspace, model,
  permissions). Runs stamp their thread with scheduledTaskId
  (sidebar clock presence via the thread itself; no extra
  marker UI). Deviations: tasks fire only while the app is open
  (no server scheduler; missed slots follow the original
  skip-not-catch-up rule on next launch), no webhook triggers,
  no Snooze integration, prompt is a single-line Input (no NSH
  multiline in use), once-time input is a text field parsed as
  local time, manual early runs of interval/fixed tasks still
  reschedule from the run start. Verified: nsh check green;
  pure tests for next-run math (interval clamp, fixed-time
  weekday search, once, grace window, after-run rules) and
  parse/clamp behavior; UI test creates a task, runs it now,
  and asserts the failed demo-fallback run record persists.
- Verification round (2026-12-10, Codex excluded per user
  direction — not installed and won't be): live-verified this
  round — (1) git command chains the app issues, run verbatim
  against a scratch repo with a bare origin: worktree add inside
  .git/t1code-worktrees from origin/main, commit+push from the
  worktree, worktree remove, and the auto-pull condition set
  (rev-list behind/ahead counts, clean-tree pull --ff-only);
  (2) gh pr create with --title/--body-file against a real
  throwaway GitHub repo (created, PR #1 opened with the returned
  URL matching parsePrUrl; repo deletion needs the delete_repo
  scope the account lacks — left for the user to remove);
  (3) the in-app scheduler on the macOS host: a seeded due task
  fired on load (startup tick added to match the server's
  startup due-scan), created its thread, recorded the run, and
  advanced nextRunAt by the interval; (4) the Browser panel on
  the macOS host: navigating to example.com updated the tab
  title/URL from real navigation events (the test-host
  screenshot does not composite the native WebView layer, so
  pixels could not be confirmed — layout uses the documented
  flex style). Still manual-only under `nsh run`: in-app chat
  round-trips per provider (Claude/Pi/agy/omp/OpenCode — wire
  protocols probe-verified standalone in their milestone
  rounds; the test host blocks process spawn entirely), the
  commit dialog's generated message, worktree creation from the
  composer, and visual Browser rendering. GUI automation via
  Orca was unavailable in this environment (CLI not installed).
- Follow-up (cheap settings sweep): About, Labs, Diagnostics,
  Maintenance, Snap-shot and Browser settings pages wired.
  About: app version/platform rows (appInfo + process.platform)
  and a Legal section listing dependency names (full license
  texts ship with each package; NSH has no privacy-policy URL,
  so that row is omitted). Labs ("Beta" section of the
  original): Thread groups toggle now actually gates the
  sidebar group rendering (default on in NSH — deviation: the
  original defaults it off per machine), Fast worktree checkout,
  Agent feedback (off/on-request/auto with the original
  descriptions), Suggest next prompt, MCP gateway and workflow
  skipped-runs-kept are stored only (no NSH surfaces); rows
  whose surfaces do not exist in NSH (boring sidebar, pop-out
  windows, guest links, linked environments, workflows,
  simlock) are omitted rather than faked. Diagnostics: live
  provider CLI probe summary (reusing probeProviderBinary),
  per-key Storage usage with totals, app info, and a Copy
  diagnostics JSON action. Maintenance: the Updates/Background
  rows shared with the Threads page, plus real storage actions
  (delete archived threads two-step, clear browser history,
  reset browser tabs, export threads JSON to clipboard, storage
  usage) and a View diagnostics jump (SettingsView now syncs
  its section from the initialSection prop so deep links work
  while open). Snap-shot: enable/include-accessibility/
  shortcut (both-shift-keys or modifier pair)/sound/flash/
  animations toggles stored only (no capture API in NSH).
  Browser settings: Homepage (wired into new browser tabs),
  Restore previous tabs (wired into BrowserPanel mount), search
  engine select incl. custom URL template (wired into address
  normalization for bare-text searches), default zoom factor
  stored only (no WebView zoom API). New persisted slices:
  labs/snapshot/browser-settings v1 keys. Verified: nsh check
  green; parse tests for the three new settings stores; UI
  test drives About (version visible), Labs toggle, Snap-shot
  enable and Browser homepage persistence.
- Follow-up (snooze + jump keys): thread snooze ported from the
  original (client-runtime threadSettled.ts + Sidebar.snooze.ts).
  Threads gain snoozedUntil (epoch ms, 9999 sentinel for
  Indefinitely) and wokeAt; presets live in ThreadDefaults
  (snoozePresets, parsed/capped like the contracts schema with
  the original defaults: 1h, 3h, today 18:00, tomorrow 09:00,
  Monday 09:00). The thread context menu gains a Snooze submenu
  (resolved presets soonest-first, one row per wake minute, plus
  Indefinitely, plus Custom… opening a minutes dialog) gated by
  canSnooze (not running, no pending approval, not settled);
  snoozed rows show the wake label (20m/3h/2d/now/infinity) and
  move to a Snoozed shelf above Settled with a Wake thread now
  menu item. The 20s scheduler tick (and startup) converts
  elapsed snoozes to woke state: a Woke badge in the row status
  area until the thread is selected (clears on visit) or
  Dismiss Woke notification is chosen. Jump keys: mod+1..9
  bound via NSH keymap to the main-list order (pinned first,
  settled/snoozed/archived out, same order as the original's
  jumpLabel assignment) and the rendered hint (keymap.label)
  is shown at the end of each row's meta line. Settings >
  Threads gains a Snooze section editing the presets (In
  <amount> <unit> rows and weekday+time rows, add via the
  original candidate list, remove, max 8). Deviation: preset
  rows save immediately in list order instead of the original's
  draft-then-sort-on-blur; wake transitions only run while the
  app is open (same limit as scheduled tasks). Verified: nsh
  check green; parse/resolve math tests (dedupe, passed-today
  drop, indefinite last, wake labels, canSnooze, jump order),
  UI tests for preset snooze -> shelf -> wake, custom dialog,
  and presets-editor persistence; jump hints visible on rows
  in the test host (mod+1..3 rendered).
- Follow-up (Bots): persistent persona bots ported from the
  original (contracts bot.ts, server BotService/botTemplates,
  web bots UI). A bot is a folder under <dataDir>/bots/<slug>
  (the original's botsFolderRoot layout) holding .t3-bot.json,
  SOUL.md, MEMORY.md and memory/*.md archive notes, created
  from the five verbatim templates (general/architect/
  reviewer/researcher/ops soul+memory+README generators) with
  the original slug rules (botSlugFromName/newProjectFolderName,
  collision suffixes). Registry persists in Storage
  (t1code-nsh.bots.v1); folder files mirror it and are re-read
  when the memory editor opens (the agent may edit them in the
  home thread). Each bot is also a project (bot:<slug>) whose
  home thread (`<title> \u00b7 Home`) runs in the bot folder with
  buildBotContextBlock injected into every first turn (identity
  + memory + archive listing + memory protocol, byte-capped
  like the original; steer turns and @mention injection are
  not ported). Sidebar gains a Bots section (bot rows with
  home-chat sessions, context menu: Home chat / Persona &
  memory / Edit bot / Consolidate memory / Open bot settings /
  Delete bot, mirroring buildBotActionMenuItems); bot threads
  leave the main/snoozed/settled shelves and jump-key order.
  Settings > Bots: list rows (purpose, SOUL/MEMORY byte counts,
  archive count), New bot panel (name/purpose/template/default
  model), Persona & memory editor (multiline SOUL.md/MEMORY.md,
  archive note add/edit/delete, 8192-byte caps), Edit panel,
  Consolidate (launches a "Consolidate memory" thread in the
  bot project with the verbatim consolidation prompt built
  from the bot's recent threads, like the server), and
  two-step delete (folder removed best-effort via a guarded
  shell delete since NSH fs/promises has no rm). Deviations:
  no git init/commit of bot folders, no icon picker (template
  color instead), no tracked folders, no @mention/delegation,
  create/edit are inline panels instead of dialogs, delete
  always removes files (no keep-files option), section
  description drops "git-backed". NSH docs consulted:
  device-and-environment (process.dataDir / ${dataDir}),
  forms-and-keyboard (Input multiline), sandbox-and-capabilities
  (fs roots; ${dataDir} added to fs.read). Verified: nsh check
  green; pure tests (slug/template/context/consolidation/
  parse); UI test drives create -> SOUL edit+save -> home chat
  -> consolidate thread -> two-step delete.
- Follow-up (secrets/devices/connections/access): the last four
  placeholder settings pages implemented as local equivalents.
  Secrets: local secret-provider registry (t1code-nsh.
  secret-providers.v1) mirroring contracts SecretProviderConfig
  (id slug rules + generic fallback ids ported from
  SecretProviderDialog.logic; one_password account pattern
  ported; unknown kinds round-trip read-only/removable),
  list/add/edit/remove with account reveal toggle and
  op:// env-reference uses. Deviation: resolving references
  through the op CLI is not wired (transports do not inject
  resolved secrets yet; `op` is not installed on the dev host
  either), so registration only.
  Devices: device-host registry (t1code-nsh.device-hosts.v1)
  mirroring contracts device.ts ssh/eas/simlock configs with
  their defaults and ranges (eas idle<session rule enforced,
  simlock gateway pattern, ssh target pattern), inline editors
  per kind, SSH connection test via /usr/bin/ssh BatchMode
  (new process grants for ssh/xcrun), and a Local simulators
  section probing this machine through the login shell
  (simctl -j counts + adb devices, pure parser tested).
  Deviation: Expo/Simlock credential checks that need their
  cloud accounts are not probed; tokens are stored in the
  local registry (the original keeps them in its secret
  store). Connections: original is environment/network-access
  management (network exposure, Tailscale HTTPS, pairing
  revoke, WSL backends); NSH single-device renders what is
  true locally - This machine + Local, provider server probe
  (opencode binary/version + 127.0.0.1:14096, reusing the
  diagnostics probe), loopback-only exposure row, This app
  version/platform, and a note that server-backed controls
  are unavailable. Access: AuthorizedClientsSettings +
  ConnectDeviceApprovalSettings equivalents - authorized
  clients and T3 Connect devices sections render their
  verbatim empty states (No pairing links or client sessions.
  / No device has connected through T3 Connect yet.) with
  the NSH reason (no server to pair with; per-launch loopback
  password). Verified: nsh check green; pure tests (provider
  slug/classify/parse, device-host parse/defaults/unique ids,
  ssh args, simulator output parse); UI tests for secret
  provider creation + reveal, SSH host creation + local
  simulators section, connections/access rendering.
- Fix (bots sidebar section always mounted): the Bots section
  only rendered with at least one bot, so on a fresh profile
  the sidebar looked unwired. It now always renders (header +
  count + New bot button opening Bots settings, No bots yet
  row when empty), matching SidebarBotsSection, which renders
  whenever the environment is bot-capable.
- Audit follow-up (2026-12-10 gap sweep vs original source +
  NSH preview docs): full re-comparison of implemented
  features and UI against /Users/lazyhand/workspace/t1-code.
  NSH preview server only serves docs for NSH 0.7.2/0.8.0
  (installed CLI is 0.8.1; .nsh/types is authoritative for
  0.8.1) and its runtime is single-file web NSH, so this
  multi-file native app cannot be previewed there; audit is
  source-based. Confirmed aligned: theme tokens (primary
  oklch both schemes verbatim, zinc ladder, dark sidebar=
  card), font stacks (verbatim), layout metrics (256/52/
  736/320), composer feature set (model picker, effort,
  permission mode, slash+skills, dictation, queue/steer,
  attachments, branch chip), terminal splits, header button
  mapping, user bubble rounded-2xl. Gaps to close in this
  batch: (1) command palette (mod+k) - absent; (2) file
  picker/quick-open (mod+p) - absent, Files tab is a flat
  filename list with no preview; (3) read-aloud per assistant
  message - absent (Speech is recognition-only in NSH, so
  macOS `say` via process spawn at /usr/bin/say); (4) composer
  context/token meter - absent (capture OpenCode step-finish
  tokens + Claude result usage); (5) keybindings beyond
  mod+1-9/send variants - panel toggles (mod+b sidebar,
  mod+j terminal, mod+d diff, mod+shift+j browser,
  mod+w close panel), navigation back/forward (mod+[/]),
  settings search focus (/); (6) settings search is
  section-name only - add per-setting index with deep links
  to sections; (7) i18n lists 11 locales but app.yml has
  en+zh only - trim SUPPORTED_LOCALES to what is translated;
  (8) timestampFormat (locale/12-hour/24-hour from contracts)
  missing - add setting + apply to message times;
  (9) keepAwake stored-only - wire caffeinate while agents
  run; continueAfterRestarts/autoResumeLimitedThreads/
  snoozeLimitedThreads have no underlying signal in NSH -
  mark stored-only in copy (sessions already resume via
  stored provider session ids); normalize stale `running`
  thread status on load; (10) style sweep: card/dialog
  radius rounded-xl -> rounded-lg (--radius 0.5rem), menu
  shadow-lg -> shadow-md, sidebar meta line shows branch +
  relative time together (original row structure). Verified
  per batch below as implemented.
  Implemented: (1) command palette mod+k (overlay, filter,
  arrow keys via Input onKeyPress, Enter/click run; commands:
  new thread, panel toggles, nav back/forward, current-thread
  archive/pin/settle, all settings sections, thread switch);
  (2) Files tab tree rows (depth from loadProjectFiles labels)
  + click preview (text capped 256KB, image via Image, binary
  sniff) and mod+p quick-open picker reusing the preview;
  (3) read-aloud via macOS `say` spawn (NSH Speech is
  recognition-only), play/stop toggle on assistant messages;
  (4) token meter: OpenCode step-finish tokens accumulated
  per turn + Claude result usage, shown as in/out counts in
  the composer (hidden when a transport reports nothing);
  (5) keybindings mod+b/j/d, mod+shift+j, mod+w, mod+[/]
  with a selection-history stack, terminal drawer state
  lifted to App, and "/" focusing settings search
  (keymap when:notEditing + InputRef.focus);
  (6) settings deep-search index (~60 rows) listed above the
  section nav while typing, click navigates to the section
  (no per-row scroll/highlight - NSH has no scroll-to-row);
  (7) SUPPORTED_LOCALES trimmed to en/zh (the translated
  ones); (8) timestampFormat (locale/12-hour/24-hour)
  added to GeneralSettings + Chat settings row, applied in
  nowTime; (9) keepAwake wired via caffeinate spawn while
  any thread runs (new grants: caffeinate, say, ssh, xcrun),
  continue/auto-resume/snooze-until-reset copy now states
  the NSH truth, stale `running` statuses normalized to
  idle on load; (10) radius sweep rounded-xl->rounded-lg
  in Settings/App dialogs (71+7 sites), menu shadow-lg->md,
  sidebar meta line now shows branch \u00b7 relative time
  (time removed from the title row). Verified: nsh check
  green; pure tests (timestamp parse, step-finish/Claude
  usage parsers, preview classification/binary sniff,
  keepAwake/speak guards); UI tests (Files preview click,
  read-aloud button renders, deep-search navigation +
  timestamp persistence). Not harness-verifiable (no
  keyboard dispatch in nsh/test): mod+k/mod+p/mod+b/mod+j/
  mod+d/mod+w/mod+[/] bindings and palette arrow keys,
  caffeinate/say spawns, live token shapes from OpenCode
  step-finish parts - all need a desktop run check.
- Fix (delete confirmations are dialogs, not two-step arms):
  sidebar thread delete now opens a confirmation dialog
  matching the original (api.dialogs.confirm title/body:
  Delete thread "<title>"? / This permanently clears
  conversation history for this thread.), gated by the new
  confirmThreadDelete client setting (default on, original
  default) with a General settings row (Confirm thread
  deletion); confirmThreadArchive (default off) gates the
  archive dialog the same way. Bot deletion likewise follows
  BotDeleteDialog (title/body + Also delete bot files on
  disk switch, default off - files now kept unless checked;
  previously always deleted). Secret-provider removal uses
  AlertDialog.show with the uses list (original AlertDialog
  copy), and Maintenance delete-archived confirms via
  AlertDialog.show. Device-host removal is now immediate,
  matching the original menu action. The thread/bot dialogs
  are app-styled overlays (NSH Dialog pattern) rather than
  platform AlertDialog.show because the test host cannot
  drive platform alerts; secrets/maintenance keep
  AlertDialog.show. Verified: nsh check green; UI tests for
  the delete gate (cancel keeps, confirm deletes, setting
  off deletes immediately), bot dialog delete flow, and the
  updated parse expectations.
- Fix (button text vertical centering): fixed-height buttons
  written as `h-8 px-3 items-center` in column flex only
  centered horizontally; with no justify-center the label sat
  at the top (visible in dialogs/settings panels). Sweep:
  every h-7/h-8/h-9 class with items-center and no
  justify-center gained justify-center, and flex-row fixed-
  height buttons gained items-center (App.tsx +
  SettingsView.tsx, ~50 sites). Verified by macOS-host
  screenshots (probe files removed after): delete dialog and
  create-bot panel buttons now center; remaining h-* hits in
  the sweep are native Inputs/separators, not buttons.
- Fix (settings header fixed): the Settings page header
  (breadcrumb, Restore defaults, close) lived inside the
  content Scroll and scrolled away. SettingsContent now
  renders a fixed header block on top and only the section
  content scrolls below it. Verified by macOS-host
  screenshot after scrolling the Appearance page (header
  stays, content moves); probe files removed.
- Style (unified thin scrollbars): one global
  Scrollbar.setTheme (nsh/base) at app startup - mode
  always, min thumb 32, track w-3/h-3 with 3px padding,
  thumb rounded-full bg-neutral-400 (hover neutral-500) on
  both axes. Applies to every Scroll/List (scrollbar prop
  defaults true). Verified by macOS-host screenshot:
  settings content/nav show the thin light-gray thumb.
  Terminal scroll bars are drawn by the terminal itself
  (NSH docs) and are unaffected.
- Fix (chat text drag-selection): user-message Text and
  tool-row/approval mono Texts now carry userSelect:"text"
  (NSH Text style), and the messages List is wrapped in a
  `selectable` View so the whole timeline shares one
  browser-like selection across messages (List itself warns
  `unsupported prop selectable` on this host; TextView
  assistant/reasoning rows were already selectable). The
  chat List's per-view scrollbar theme was also removed so
  the global Scrollbar.setTheme applies (unified thin bars).
  Verified by macOS-host drag screenshot: selection spans
  user bubble, tool rows, and assistant paragraph in one
  drag; probe files removed.
- Follow-up (UI alignment sweep from screenshot comparison):
  implemented in recommended order, verified with macOS-host
  screenshots against the original running on an isolated
  dev instance (fresh home, empty state): (a) settings nav
  labels/order match the original (Diffs & pull requests,
  SnapShots, Source control & issues, Environments /
  Sharing & access under Connections, Archive; Diagnostics
  leaves the nav, still reachable from Maintenance);
  header Restore button now only on General as "Restore
  device defaults" (resets the general slice), Appearance
  has its own in-page Restore defaults; (b) General page:
  Sidebar section gains Navigation entries chips (stored +
  sidebar footer PR/Issues/Usage icons wired to diff/source-
  control/providers surfaces), Project order select
  (sidebarProjectSortOrder, stored; thread order unchanged),
  Working section switch (sidebarWorkingShelfEnabled,
  default on: running/waiting threads fold into a Working
  shelf above Snoozed); confirmations moved into their own
  Confirmations section (Delete/Archive/Unpin, original
  titles/descriptions) with the unpin gate wired through the
  thread confirm dialog; (c) Composer: box radius 24px +
  min-height, gradient send button (sky->blue, original
  precedent), effort word always in the model button,
  meta row under the composer (Current checkout/basename,
  branch, permission-mode cycle chip; diff stats kept only
  when composerContext is on), and a centered hero empty
  state (What should we build? + project + composer) when
  the thread has no messages; (d) Appearance: scheme
  preview cards (System/Light/Dark sketches), Themes grid
  (T3 Code/T3 Chat/Grove/Ocean/Ember/Iris preset accents -
  pink/green/blue/violet added to ACCENTS; custom theme
  creation still not ported), Contrast % slider format;
  (e) details popover: machine row (hostname from homedir +
  folder button opening Files + expandable path),
  Open in <editor> submenu (Zed/VS Code/Sublime/Terminal via
  `open -a`), git quick row chevron menu instead of
  ellipsis, Archive row removed (archive lives in the thread
  menu). Known remaining: sidebar icon-rail collapse mode,
  original active-thread chat screenshots were empty-state
  only (fresh instance), custom theme editor.
- Fix (model picker shows only added providers): the composer
  ModelPicker previously listed every catalog provider the
  OpenCode server reported as connected (plus always-added
  stdio synthetics), ignoring Settings > Providers. It now
  receives providerInstances from App (via ThreadView) and
  filters with the pure catalogProviderVisible helper
  (agent.ts): a catalog provider shows only when a present +
  enabled instance maps to it - stdio drivers by driver
  (claude alias included), ACP by agentId, OpenCode
  sub-providers (anthropic/openai/...) gated by the OpenCode
  instance, custom by driver/id. Disabled instances are
  hidden, matching the original's
  isProviderInstancePickerVisible (= enabled) over configured
  instance entries. Replay (dev) now shows only when no real
  provider is visible (offline fallback). Settings-page
  model dropdowns keep using the unfiltered catalog
  (deviation: they also list currently-unadded providers).
  Verified: nsh check green; pure mapping tests + existing
  picker/effort/replay UI tests pass; macOS-host screenshot
  shows the picker opening on the offline fallback.
- Fix (deleted provider instances stay deleted):
  parseProviderInstances previously appended any missing
  default instances (enabled) to the stored list, so deleting
  a default provider in Settings > Providers silently
  resurrected it on restart and it kept showing in the model
  picker. A stored list is now authoritative (defaults only
  seed a fresh install with no/unreadable stored value).
  Note the remaining picker entries after this fix are by
  design: seeded default instances that were never deleted,
  and OpenCode sub-providers (anthropic/openai/zen/...) which
  are gated by the single OpenCode instance, not per-provider
  NSH instances.
- Fix (provider probes + status semantics): probe discovery
  was fragile in the real app: known-dir checks interpolated
  homedir() (empty under the GUI host) and the joined test
  script exited non-zero when the binary was absent from the
  last dir, discarding stdout; `command -v agy` also prints a
  bare alias name that the path filter rejected. Discovery
  now runs zsh scripts using $HOME (zsh repopulates it from
  passwd), always ends `true`, tries known dirs then
  login+interactive and login shells with whence -p
  fallback. On the dev machine opencode/claude/pi/omp/agy
  resolve under ~/.opencode/bin, ~/.bun/bin, ~/.local/bin;
  codex/fx/kiro-cli are genuinely absent -> Not found.
  Status presentation ported from the original
  providerStatus.ts: summarizeProviderStatus (Disabled /
  Not found / Not authenticated \u00b7 method / Authenticated
  \u00b7 label / Available / Installed \u00b7 Sign-in not checked
  + details) with status dots in the Providers list, the
  duplicated detail-panel Status switch removed, Account
  row's fake "Provider default" select replaced by the
  headline plus a Sign-in button only when a login command
  exists and the probe is not authenticated, and
  getProviderVersionLabel ported (antigravity date form).
  Still not aligned: ProviderModelsSection (per-instance
  model management/custom models), server version advisories,
  authenticated-as email. Note the macOS test host cannot
  spawn, so probes there settle on Not found - layout only
  is screenshot-verifiable there.
- Fix (provider probe still Not found in the real app for
  installed CLIs, e.g. ~/.opencode/bin/opencode): stat-based
  discovery inside the spawned zsh is sandboxed to the app's
  fs roots, so [ -x ]/command -v outside the granted roots
  fail even though exec works (serve spawn proves it).
  nsh.json fs.read now also grants the CLI bin dirs
  (${homeDir}/.opencode/bin, .local/bin, .bun/bin, .pi -
  read-only; capability changes need an app restart), and
  probeProviderBinary gained a last-resort exec probe:
  run `<candidate> --version` at each known-dir candidate
  (providerBinaryCandidates) and treat any version banner
  as found. Verified the exec path against the real
  opencode/claude/pi/agy/omp binaries in a shell; pure
  candidate-list test added. Settings-page status now uses
  the original providerStatus semantics (summarizeProvider-
  Status: dot key + headline + detail, getProviderVersion-
  Label ported incl. antigravity dates), the duplicated
  Status switch removed, and the Account row's fake
  "Provider default" select replaced with the headline plus
  a Sign-in button only when a login command exists and the
  probe is not authenticated. Still unaligned: per-instance
  ProviderModelsSection, server version advisories, and
  authenticated-as email (all server-snapshot driven).
- Fix + alignment (provider probes and Providers page):
  stat-based discovery inside spawned zsh is sandboxed to
  the app fs roots, so [ -x ]/command -v under ~/.local/bin,
  ~/.bun/bin, ~/.opencode/bin failed in the real app even
  though exec works (serve spawn proves it). nsh.json fs.read
  now also grants those CLI bin dirs plus ~/.pi (read-only;
  capability changes need an app restart), discovery scripts
  use shell-expanded $HOME and end with `true`, whence -p
  resolves alias-only binaries (agy), and a last-resort exec
  probe runs `<candidate> --version` (providerBinary-
  Candidates). Providers page status now follows the
  original providerStatus semantics (summarizeProvider-
  Status: dot key + headline + detail; antigravity
  sign-in-unchecked neutral state; getProviderVersionLabel
  ported), probe results are cached in App state + Storage
  (provider-probes.v1, 10-minute TTL, Refresh forces) instead
  of re-probing on every settings open like the original
  server snapshots, the duplicated Status switch is gone,
  and the Account row's fake Provider-default select became
  the status headline plus a Sign-in button only when a
  login command exists and the probe is not authenticated.
  Detail panel gains the original card body pieces that fit
  NSH: accent color picker in the Display name row, and a
  Models section (catalog models for the instance with
  favorite star, hide/show eye toggles stored as
  hiddenModels, Disable/Enable all, and custom models
  add/delete stored as customModels; the model picker now
  applies hiddenModels and appends custom models). Still
  unaligned: full ProviderModelsSection ordering/editor,
  server version advisories, authenticated-as email (all
  server-snapshot driven), and specfic driver setup/runtime
  form sections. Verified: nsh check green; pure tests for
  status summary, version labels, candidates, and
  custom/hidden/probe-cache parsing; UI tests for custom
  model persistence and existing picker/provider flows;
  macOS-host screenshots confirm layouts (probes themselves
  cannot spawn in the test host and settle on Not found
  there - layout only).
- Alignment (Providers page vs original screenshots):
  header gains the inline + add button, Update all (runs
  per-driver self-update commands via updateProviderCli),
  and a Checked <relative> label from cached probe times;
  list rows show only the headline when no probe completed
  (no Checking-detail clutter). Display name accent becomes
  a +/color menu button (original inline picker affordance)
  instead of always-visible dots squeezing the input. The
  executable card is now a Runtime section whose first row,
  for a completed probe with no binary and a known install
  command, offers Install <name> opening the sign-in
  terminal overlay prefilled with the install command
  (opencode/claude curl installers, codex npm). Add-provider
  wizard matches the original flow: numbered stepper pills,
  Codex-first featured grid incl. Grok Build + Muse Code
  (fx/Kiro under Show more, Kiro badged Early Access),
  footer Manual config + Sign in <driver> (creates the
  instance then opens the auth terminal) replacing Next on
  step 1 when a login command exists, and a live ACP
  Registry section (curl latest.json via zsh, search +
  Add per agent; Manual entry / Local ACP command select
  acpRegistry and jump to Config). Page bottom gains the
  Usage data providers section (relay/HTTP sources stored
  in usage-sources.v1 with add/delete; collection not
  wired). Verified: nsh check green; targeted tests
  (usage sources parse+UI, custom model add, picker
  filtering, provider flows); macOS-host screenshots confirm
  the wizard and page layout and show live probe detection
  (Authenticated for opencode/claude on this machine).
- Follow-up (details card resident by default): the card was a
  SquareMenu-opened popover starting closed; the original
  (rightPanelStore.ts DEFAULT_THREAD_PANEL_VISIBILITY
  inlineOpen:true / popoverOpen:false, persisted per thread;
  threadDetailsCardLayout.ts + canvasStore.ts) renders it as a
  resident inline floating card whenever the canvas fits the
  280px card (280 + 12 gap + 32 clearance + 48 lane padding +
  640 min chat width, height >= 184), demoting to a SquareMenu
  popover below that. NSH surface: per-thread visibility in
  Storage (t1code-nsh.thread-panel-visibility.v1, sanitized like
  the original — only closed-inline entries persist), canvas
  measured via View onLayout (NSH docs elements/view),
  placement right 12 / top 52+12 (find-bar inset 36+12 while
  open) / width 280, SquareMenu pressed while shown; opening
  the right panel clears only the popover flag, closing it
  promotes popover->inline (updateThread), and Diff/PR/project-
  settings actions no longer close a resident card. Deviations:
  density section-dropping (full/compact/essential) not ported —
  the card is capped by placement max-height only; popover mode
  uses the same absolute overlay (no anchored popup or
  outside-press dismissal); no open/closed-panel measurement
  cache (live width). Verified: nsh check green (no unknown-class
  warnings); pure mode/parse tests and resident + per-thread UI
  test headless; macOS-host screenshots light/dark via a
  temporary shot test (removed; card resident, SquareMenu
  pressed). Full headless suite 78/81 — the 3 failures are
  pre-existing in the working tree (project-action icon parse
  expectation, `Projects` press ambiguity with Sidebar.tsx:831,
  Projects settings page flow), and `nsh test --target macos
  App.test.tsx` currently fails to bundle on the nsh-extra
  import at ThreadView.tsx:35 from the working tree's Voice
  work (the macOS host itself runs the app fine).
- Follow-up (General settings page aligned): SettingsPanels.tsx
  GeneralSettingsPanel + NotificationSettings + SidebarNavigationSettings
  + settingsLayout (SettingsSection/Row/ResetButton) + contracts
  defaults as source. Sidebar order fixed to navigation entries
  (Menu button "X of 3 on" with checkable PR/issue/usage items,
  closeOnSelect false), project grouping (toggle now remembers the
  last enabled repository/repository_path mode in Storage, like
  SettingsPanels.logic), project order, working section (desc gains
  the boring-sidebar sentence); Confirmations reordered to unpin /
  archive / delete / terminal-close with original copy, and
  confirmTerminalClose (default true) is wired into the terminal
  pane close button, drawer pane close, and right-panel Terminal
  tab close via the in-app confirm overlay (singular copy from
  lib/terminalCloseConfirm; NSH panes are unnamed so the label is
  "Terminal"); Display gains the Time format row (moved off the
  Chat page's invented Timestamps section) and System default
  labeling; per-row reset buttons (undo-2, shown only when
  non-default, original aria labels) added through SettingRow
  (controlWidth prop for the original 224/176/160 select widths);
  section/card/row metrics aligned to settingsLayout (px-4 titles,
  rounded-xl border/60 bg-card/40 cards, py-3 rows, text-xs
  descriptions); zh copy corrected to zh.json values (导航项,
  项目排序, 最后一条用户消息, 工作中分组, 确认操作, PR/issue).
  Deviations: Quit shortcut row omitted — original is Electron
  main-process before-input interception (hold 1200ms + window
  conceal + IPC hints, apps/desktop QuitHold.ts); NSH quitRequest
  conflates the Quit menu item with Cmd+Q and exposes no key-repeat
  stream, so hold mode cannot be gated faithfully — no fake control
  shipped. Thread-notifications description keeps the generic
  "the app" wording instead of T3 Code. Panel hide/close does not
  prompt for terminals (NSH keeps tab state; original confirms on
  surface close). Settings shell category labels (Diffs & pull
  requests, Secrets, Archived...) are a separate alignment round.
  Verified: nsh check green (no unknown-class warnings); new UI
  tests (row order, nav menu toggle, resets, grouping memory,
  time format, terminal-close confirm cancel/confirm) plus updated
  deep-search, drawer, and right-panel tests headless; macOS-host
  screenshots zh-light (nav menu open) and en-dark via a temporary
  shot test (removed). Full headless suite back to the pre-existing
  3 failures listed above.
- Follow-up (dialog backdrop is not a black scrim): original
  DialogBackdrop uses the `dialog-backdrop` utility (index.css:529):
  color-mix(in srgb, var(--background) 60%, transparent) (64% dark)
  with backdrop-filter: blur(4px); media variant stays bg-black/75.
  All NSH in-app modal backdrops were bg-black/40 (black scrim):
  settings shell (AppRouteModal equivalent), SettingsModalDialog,
  install/sign-in terminals, add-provider host, commit/PR/group/
  palette/file-picker/confirm/bot-delete/snooze/run-action overlays.
  NSH ViewStyle does expose backdropFilter, so the equivalent is
  bg-background/60 + backdropFilter blur(4px) everywhere (dark uses
  60% vs the original 64% — no dark: variant in use in this codebase).
  Verified: nsh check green; macOS-host screenshots (settings light,
  settings dark, command palette) via a temporary shot test
  (removed). Correction from visual follow-up: bg-background/60 +
  backdropFilter alone rendered as an opaque material wash on the
  macOS host (underlying UI invisible); per the NSH types docs for
  maskImage, adding a fully-opaque maskImage gradient makes the
  backdrop blur draw untinted (pure Gaussian), after which the
  blurred content behind is visible in both schemes — the mask is
  part of every backdrop style now; targeted headless tests pass.
- Follow-up (Appearance page aligned): AppearanceSettingsPanel +
  TypographySettings + AdvancedSettings + SettingsFontPreviews +
  ThreadDetailsItemsRow/Menu + SidebarRowLayoutRow + threadRowLayout
  logic as sources. Interface: contrast/glass sliders keep ranges
  (50-200/40-100) with per-row resets; chat width / HTML preview /
  effort become Selects with original labels incl. "(default)"
  popup items; Diff colors removed from Appearance (original lives
  on Diffs — ours now a Select with color dots there); panel
  animations / environment identification (stage-dependent options
  via appInfo().development) / composer context moved into the
  collapsed Advanced fold with a PanelAnimationsPreview toggle;
  section/card metrics match SettingsSection/Group. Typography:
  simple vs advanced modes (Separate fonts fold row), font family
  text inputs with resolved default labels (SF Pro/SF Mono) and
  size Selects over the contract ranges, resets per row, static
  Prompt/Code/Terminal previews (originals are live editor/DiffView/
  Ghostty surfaces — NSH stand-ins are static text/DiffView with the
  same content and fonts). Thread details row: 15-item visibility
  menu stored as deviations and applied to the DetailsCard groups
  NSH has (environment/openIn/scripts/branch/gitActions/changes);
  repositories/servers/automations/lineage/sideChats/tasks/usage/
  context/machineLoad have no card sections in NSH (stored only).
  Sidebar thread rows: layout logic ported (src/sidebarRowLayout.ts),
  sidebar rows now render from tokens (default layout hides branch,
  shows environment + time/status on top — matching the original
  default), editor dialog with preview/lanes/form menus/row-height
  choice simplified from drag to move buttons (no drag, no preview
  width handle/shuffle; terminals/issues/subagents tokens render
  nothing — NSH threads carry no such counts). Deviations: font
  family picker is a text input (no installed-font enumeration in
  NSH; original falls back to Input when enumeration is denied);
  search does not auto-open Advanced folds; panel animation
  duration and font smoothing remain stored-only (in-page note
  updated). Verified: nsh check green (no warnings); new UI tests
  (page order/selects/fold/typography/previews, details toggle,
  layout editor move) and full headless suite back to the same
  pre-existing 3 failures; macOS screenshots (appearance lower
  half, row-layout dialog) via a temporary shot test (removed).
- Follow-up (Chat settings page aligned): ChatSettingsPanel +
  ToolCallVisibilityRow + ScreenReader rows + contracts defaults as
  source. Composer card gains the Advanced fold (skills-in-slash-
  menu moved into it); every row gains its original reset button.
  New sections: Subagents and side chats (sideThreadOpenTarget
  stored and applied in openRelatedThread — panel opens the
  side-chat tab on the thread via requestedSideThreadId, main
  selects it; the side-chat picker's own list stays panel-local),
  Activity (toolCallVisibility wired into ThreadView message
  filtering: hideSuccessful keeps failures/running, hideAll hides
  tools, zen hides tools+reasoning; approvals always show),
  Screen reader (announcements level + window-title switch stored;
  ThreadView announces status transitions (Working/Needs approval/
  Needs your input/Done) through polite live regions, with
  finished-message and per-step detail at messages/everything
  levels — coarser than the original queueing/holds and label
  builders; window title follows resolveWindowTitle via
  currentWindow().set (desktop format always, status-prefixed when
  the screen-reader title is on). Deviations: Cmd/middle-click
  inversion for side-thread opening not available (NSH Button has
  no modifier info); zen keeps all assistant messages (NSH turns
  are single final texts) rather than the original retained-reply
  derivation; announcement step labels are tool name + first detail
  line instead of liveWorkEntryLabel forms; Failed/Stopped outcomes
  announce as Done (NSH thread status has no run outcome).
  Verified: nsh check green; new tests (page structure/fold/select
  persistence, visibility filter units, side-thread target both
  ways); full headless suite 85/88 with the same pre-existing 3
  failures; macOS screenshots of the Chat page (top + scrolled)
  via a temporary shot test (removed).
- Follow-up (settings modal size): AppRouteModal viewport is
  centered with sm:p-6 (pt = max(1.5rem, native titlebar height))
  and lg:p-10; the popup caps at 80rem x 60rem (1280x960) with
  rounded-2xl border + shadow. Ours was max-w 1152px with p-6 on
  every side and full-height flex-1 (grew past 960px on tall
  windows). Now: viewport measured via onLayout, padding 24px
  (top = max(24, titlebar height via currentWindow().titleBar()))
  or 40px at >=1024px width, card max-w 1280px / max-h 960px
  centered. Settings header aligned to the route layout (full-
  width h-12 bar with border-b, ps-5/pe-2) instead of a centered
  max-width row; page content now max-w-4xl (896px) with
  px-6/pt-6/pb-12 per WorkspacePageContainer readable.
  Verified: nsh check green; settings-related tests pass; macOS
  screenshots at 1600x900 (1280 wide, 40px insets) and 1600x1300
  (960px height cap, vertically centered) via a temporary shot
  test (removed).
- Follow-up (Tools page aligned): ToolsSettingsPanel +
  toolsSettings.logic + McpServerDialog/mcpServerForm.logic as
  sources. The old NSH model (editing agent config files in place)
  is replaced by the original registry model: a persisted
  mcpServers record (persistence.ts McpServerConfig incl. oauth
  manual registration, redacted secrets) shown as the "MCP servers"
  table (group headers signed-in/needs-sign-in/other derived from
  config alone, note badges local/headers/no-sign-in/insecure/
  turned-off, gateway-off banner from the Labs flag with Open Labs,
  ellipsis Edit/Remove with confirm dialog), and "Found in your
  agents" aggregating the existing agent.ts discoveries by
  name+address with sources, agent filter, Added/Unsupported/Add
  states and import into the registry via the ported dialog
  (validation from mcpServerForm.logic). Deviations: no MCP
  gateway in NSH, so no OAuth sign-in/sign-out/check-again controls
  (http servers group as needs-sign-in; the banner derives from
  the Labs flag + http presence); stored servers are not yet
  injected into agent sessions (agent config files remain the
  runtime source, importable from Found-in-agents; the old
  file-writing helpers in agent.ts are now unused by the UI);
  import dropped-settings note omitted (NSH parsers don't track
  dropped keys; bearerEnvVar is dropped on import); managed-policy
  locks and permission gating don't exist in NSH (single device,
  always editable). Verified: nsh check green; new tests (page
  renders both sections, add-form validation + registry save,
  edit/remove flow, pure grouping/note/import/form logic); macOS
  screenshots (tools page with seeded servers + gateway-off
  banner, add dialog) via a temporary shot test (removed).
  Discovery follow-up: Claude entries initially failed with
  ENOTDIR — NSH fs cannot read an exact-file grant
  (${homeDir}/.claude.json); the read grant is now ${homeDir}
  (read-only; write grants unchanged), after which discovery
  finds the same servers as the original (Claude/Grok/OpenCode
  configs; spawn-based fallback was not needed and test hosts
  cannot spawn anyway). Partial per-source failures no longer
  hide other sources' entries (error row only when nothing was
  found). Aggregation key now includes variable name/value pairs
  (original sameServerKey), so same-name servers with different
  env stay separate rows.
- Follow-up (Threads/会话 settings page aligned):
  SettingsPanels.tsx ThreadsSettingsPanel + CompactIdleThreadsRow
  (Providers page — not this page), ProjectDefaultsSettings.tsx
  (general category: Model/Fallback/Permissions/Workspace),
  SnoozePresetsSettings.tsx (+logic), ThreadTitleInstructionsSettings,
  runtimeModeConfig.ts and contracts DEFAULT_* values as sources.
  NSH renderThreads rewritten to the original: section order New
  projects → New threads → Snooze → Usage limits → Auto-settle →
  Text generation (Chrome/Chat card classes), per-row reset buttons
  with the original reset labels/defaults (usage-limit and
  days/keep-PR rows have none, as in the original), searchable
  titles as visible labels ("Add project starts in", "Permissions",
  "Snooze options"), snooze editor with per-row wake previews
  (Passed/Duplicate/Same-time states), "Menu now:" line, Add option
  + up-to-8 note, kind-switch memory and order-insensitive reset,
  title instructions as a full-width multiline field inside the
  Advanced fold with response streaming, and the duplicated
  Updates/Background-activity sections removed (they already live
  on the Maintenance page, their original home). ThreadDefaults
  permissionMode is now a concrete mode defaulting to "full"
  (original DEFAULT_RUNTIME_MODE full-access; the invented
  null/"App default" option is gone, and null/invalid stored
  values migrate to "full"; the composer fallback follows the
  same default). Deviations: the original 4th "Auto" runtime mode
  (provider-approved actions) has no NSH runtime mapping yet, so
  the row lists NSH's 3 modes label-only (no rich two-line popup
  items or trigger icon — NSH Select items are single-line);
  Model/Fallback/Text-generation rows keep the plain ModelSelect
  (no TraitsPicker effort editor, no automatic-model presentation,
  no server-scope Mixed/connect-an-environment states — single
  device); snooze rows keep stored order instead of sorting on
  blur (previews still show wake times) and the duration unit is
  derived from the value rather than sticky per row; days input
  commits live number-only (no NumberField steppers/blur commit);
  "Keep threads with a PR" shows whenever inactivity settle is on
  (original also requires the server threadAutoSettlementScope
  capability, which NSH has no counterpart for); usage-limit rows
  remain stored-only as before. Verified: nsh check green (no
  unknown-class warnings); full headless suite 86/89 with the
  same 3 pre-existing failures; new/updated tests (defaults
  parse migration, section order + no Updates duplication,
  reset flows persisting contract defaults, snooze editor with
  Menu-now line); macOS screenshots (page top, snooze editor,
  advanced fold) via a temporary shot test (removed)."

## Environments (SSH remote) — full plan (2026-12-11)

Sources read: original ConnectionsSettings.tsx (1988 lines:
This machine section, Authorized clients fold, Environments
list/map section with SavedBackendListRow, EnvironmentRoutesList),
AddEnvironmentDialog.tsx (Remote link tab: host+pairing code;
SSH tab: saved backends from desktop SSH config + manual host,
SSH-managed tunnels), LocalEnvironmentSetting.tsx,
EnvironmentsMap.tsx (diagram view), contracts settings scopes
(environment-defaults = serverScoped keys). NSH touchpoints:
SettingsView renderConnections (hardcoded Local row only),
renderDevices device-host editors + agent.ts probeSshDeviceHost/
sshProbeArgs (reusable SSH probe), nsh.json already grants
/usr/bin/ssh execute.

Concept mapping: an original environment is a machine running
the T3 backend server; the NSH equivalent is a machine running
opencode serve (NSH's agent transport), reachable directly
(local) or over an SSH-managed tunnel. Routes collapse to one
SSH route per environment. Pairing codes, T3 Connect relay,
Tailscale HTTPS and the map view have no NSH backend and are
NOT faked — recorded deviations.

### Data model (Phase 1)
- Storage key t1code-nsh.environments.v1: { list: EnvRecord[] }
  holding only SSH environments; "local" is implicit/reserved
  (mirrors the device-host id rule forbidding "local").
- EnvRecord { id (slug from label via deviceHostIdFromLabel),
  label, kind: "ssh", target (ssh alias or user@host), identityFile?,
  port? (ssh port), enabled, pinned, tunnelPort (allocated
  14196+ at creation), remoteServePort (default 14096),
  createdAt }. Parse sanitizes like device hosts; invalid →
  dropped.
- Thread/Project gain optional envId (undefined = "local") — no
  migration of stored JSON needed. Threads inherit their
  project's envId; the new-project flow picks the environment.

### Phase 1 — registry + page (no execution)
- renderConnections rewritten to the original structure:
  environment selector (aria "Environment") driving a
  This machine section for the selected env (Version row;
  server/connection state row; Local-environment row shown as
  state text for local since NSH local is always on — deviation
  from the original restart toggle), Authorized clients folded
  section and This app section kept as-is, then an Environments
  section (list only; map view omitted deviation): rows with
  label, target summary, connection state, enabled switch,
  pin, Test/Edit/Remove, Pinned/Other headings when any pinned
  (original semantics).
- Add-environment dialog on the device-editor pattern (SSH tab
  only): label (id derived), target, ssh port, identity file,
  Test connection (probeSshDeviceHost), Add environment.
  Saved-backends-from-ssh-config alias list deferred (needs a
  ~/.ssh read grant + parser); Remote link tab omitted.
- Editor supports rename (label edit; id stays stable). Remove
  is immediate (original saved-backend removal also immediate;
  no tunnel cleanup needed yet).
- Tests: registry parse/slug/allocation pure tests; headless UI
  with seeded envs (page sections, selector switch, add dialog
  validation+save, rename/remove; connection test settles on
  visible failure in test hosts, layout-only as on Devices).

### Phase 2 — remote workspace transport
- workspace.ts splits behind a transport resolved by project
  envId: local impl = current fs/git functions; ssh impl runs
  ssh <target> zsh -lc '<script>' (runQuiet-style, BatchMode)
  with a single-quote shell quoting helper applied to every
  path (pure-tested):
  - loadProjectFiles: remote find with SKIP pruning, capped
    output, client formats the same indent lines.
  - loadFilePreview: remote cat with byte cap (head -c) +
    client binary sniff; images over SSH deferred (error
    kind with reason) unless base64 path proves cheap.
  - loadGitDiff: remote git -C <path> diff HEAD, same
    20k whole-hunk cap client-side.
  - loadT3ProjectScripts: remote cat of t3.json.
- New-project flow gains an environment choice (Local default);
  for SSH, a minimal remote path entry (text + parent-dir ls
  listing) instead of the local directory browser.
- No UI file writes exist today (writes happen via agent and
  terminal on the env machine) — transport stays read-only.
- Tests: command builders + tree-output parser pure tests;
  headless UI with a seeded remote project (demo fallback with
  reason, as local does today).

### Phase 3a — OpenCode serve over SSH (execution)
- agent.ts serve singleton becomes a per-environment record map
  (local = current behavior untouched, including --port 0
  listening-line parse). SSH env: remote binary discovery
  (ssh zsh -lc 'command -v opencode' + known dirs + --version,
  mirroring probeProviderBinary; cached per env with the
  10-min probe TTL precedent), then one ssh child combining
  tunnel + remote serve:
  ssh -L <tunnelPort>:127.0.0.1:<remoteServePort> <target>
  "zsh -lc '<serveScript>'" where serveScript mirrors the
  local one (XDG isolation for v1 binaries using the REMOTE
  $HOME, generated OPENCODE_SERVER_PASSWORD export) but with
  the fixed remoteServePort instead of --port 0. Startup
  output captured like local (last lines shown on failure).
- HTTP client unchanged: per-env baseUrl
  http://127.0.0.1:<tunnelPort> with Basic auth. Session maps
  are thread-keyed already; send path resolves the thread's
  envId → ensure server → serve opts.
- Catalog: cachedCatalog becomes Map<envId, ModelCatalog>;
  fetchModelCatalog({envId}) ensures that env's server. App
  catalogCache resolves per selected thread/project env for
  the composer; settings ModelSelects keep the local catalog
  (deviation recorded).
- Sidebar: non-local thread rows get an environment chip;
  grouping by environment deferred.
- Removing an environment stops its tunnel/serve child and
  clears its catalog/session entries.

### Phase 3b — direct-CLI providers over SSH (follow-up)
Claude/Codex/Pi/ACP drivers spawn local binaries today
(ensureClaudeSession etc. via /bin/zsh -ilc exec). Over SSH the
same stdio pipes work through ssh <target> zsh -lc 'exec …':
remote binary discovery per driver + instance env export in
the remote command string. Until a driver is wrapped, sending
to it on an SSH env returns a clear unavailable reason (no
silent local fallback — that would run on the wrong machine).

### Phase 3c — terminal over SSH
TerminalPane's python broker forks the shell; parameterize the
broker argv: for SSH envs it forks
ssh -tt <target> with a remote cd + login shell command (no
local cwd). Resize control lines set winsize on the local PTY
slave; ssh forwards window size to the remote PTY. Verify
interactively on a real host.

### Phase 4 (optional, deferred decision) — per-environment settings scope
Original stores environment-defaults-scoped settings ON the
environment server; NSH holds them globally. Emulation:
t1code-nsh.environment-settings.v1 Map<envId, record> layered
over global for the serverScoped key set only. This is a
cross-cutting refactor of every settings surface — only worth
it if multi-environment use becomes primary. Until then the
Connections selector drives only its own page sections.

### Verification & acceptance
- Per phase: nsh check green (no unknown-class warnings),
  pure-logic tests for builders/parsers/registry, targeted
  headless UI tests, macOS screenshots via temporary shot test.
- Test hosts cannot spawn ssh — connection/execution paths
  verify only in the real desktop app. Acceptance checklist
  (manual, real SSH host with opencode installed): add env →
  Test shows Connected + remote version/path → create remote
  project → Files tree + Diff render → send a message (answer
  via tunnel serve) → terminal opens remote shell → remove
  env kills tunnel (port freed, no orphan ssh/serve).
- Known risks: GUI ssh auth (no agent/keychain access ⇒
  explicit identityFile or ~/.ssh/config alias required;
  BatchMode failures surface last stderr line), remote PATH
  (zsh -lc for login PATH, same precedent as local probes),
  remote port 14096 taken by user's own serve (startup logs
  surface the clash; remoteServePort editable per env),
  multiple tunnel children on quit (kill on env remove;
  app-exit cleanup mirrors stopOpenCodeServer).

Phase 1 implemented (uncommitted): EnvironmentRecord registry in
persistence.ts (parse sanitizes like device hosts, "local" reserved,
tunnelPort allocation from 14196, remoteServePort default 14096,
formatSshTarget), Loading in App.tsx (environments signal +
upsert/delete persisted), renderConnections rewritten to the
original structure (environment selector, This machine section per
selected env with Version/connection state, Local environment state
row + Network access row for local, Environments list with
Pinned/Other groups, pin buttons, enabled switches, ellipsis
menus with Test/Edit/Pin/Remove, SSH add/edit dialog reusing
probeSshDeviceHost), search index aligned to original searchable
titles, pin/pin-off lucide icons added to Icon.tsx. Deviations
beyond the plan: connection state is ephemeral per session (test
results are not persisted, matching the original's live phase);
This machine Version row for SSH shows probe state text (no
server-push version in NSH) and drops the old hardcoded
127.0.0.1:14096 claim for local (serve uses --port 0). Verified:
nsh check green; full headless suite 88/91 with the same 3
pre-existing failures; new tests (registry parse/allocation,
pin groups + selector test + switch/remove/add-dialog flow);
macOS screenshots (page, dialog) via a temporary shot test
(removed). Phases 2-4 remain as planned above.

Phase 2 implemented (uncommitted): remote workspace transport in
workspace.ts — ssh exec helper (BatchMode args mirroring
sshProbeArgs, PATH prefix, single-quote shellQuote, tilde-resolve
snippet with escaped-pattern fix), python3 one-liners for tree
walker (local-identical indent/dirs-first/SKIP output), directory
listing, and preview (NSH1 header protocol; stdout flush ordering
verified live); git diff and t3.json cat over ssh with the shared
capDiffText whole-hunk cap. loadProjectFiles/loadGitDiff/
loadFilePreview/loadT3ProjectScripts gain an optional env param;
local behavior unchanged. Project.envId + persisted user projects
(persistence.ts parseUserProjects, storage key
t1code-nsh.user-projects.v1) merged over the seed projects in
App allProjects(); SettingsView now receives seed+user projects
(bots excluded). App resolves the selected project's env (missing
env → target-less ssh record so reads fail visibly, never silently
local), skips local ~ expansion for remote roots, and threads the
env through load/preview/refresh calls. Projects page gains an
Add project dialog (Environment select of enabled envs, Path,
optional Name derived from the folder basename, remote parent-dir
Browse listing via listRemoteDirectory). Deviations: no native
folder picker exists in NSH, so both local and remote paths are
text entries (remote adds parent listing); image previews over
SSH return an error note; git status summary and git actions stay
local-only this phase (remote projects report unavailable);
preview cap is byte-based remotely vs char-based locally; the
t3-scripts effect still passes display paths locally (pre-existing).
Also fixed a pre-existing reactivity bug found by screenshot:
MiniSelect/ModelSelect derived their trigger label from props in
the component body, so labels went stale after external value
changes — both now read props at the JSX use site.
Verified: nsh check green; remote python scripts executed against
a temp tree locally (tree/list/preview incl. binary + truncation,
shell-quoted through sh); full headless suite 90/93 with the same
3 pre-existing failures; new tests (quoting/builders/parsers,
user-project parse, remote-project ssh-attempt fallback proof,
add-project dialog envId persistence); macOS screenshots
(Projects page, dialog with SSH env + Browse) via a temporary
shot test (removed). Live ssh execution still needs a real host
per the plan acceptance checklist.
Phase 3 implemented (uncommitted): remote execution.
3a (serve): agent.ts serve globals gain a per-environment record
map (remoteServes) — local path untouched. fetchJson takes an
optional ServeTarget {baseUrl,password,major}; isServerV2For
derives protocol from the target. SSH discovery probes remote
command -v opencode + known dirs + --version over ssh
(zsh -lc), one ssh child combines -L tunnel (env.tunnelPort) with
the remote serve on the fixed env.remoteServePort
(buildRemoteServeCommand mirrors the local script incl. v1 XDG
isolation + auth copy against the REMOTE $HOME); health loop and
output capture mirror local. stopRemoteServe kills the child and
clears the per-env catalog cache; App deleteEnvironment calls it.
fetchServeCatalog extracted from fetchModelCatalog and shared;
remote catalogs are serve-only (no local pi/stdio merges, no
replay, no disk cache) and fail to an empty offline catalog.
ensureSessionId/promptOpenCode/promptOpenCodeStreaming/
steerOpenCode/replyPermission/setPermissionMode/stopGeneration
thread the target; StreamOptions.env carries the record from App
(startTurn availability + opts, steer, both reply sites, composer
mode change, stop button; scheduled tasks ride startTurn).
ModelPicker takes env: skips the local disk catalog, fetches the
env catalog, resets its rail; App passes no providerInstances for
remote threads (unfiltered serve providers).
3b (direct CLI): spawnStdioShell (Claude/Codex/ACP) and the Pi
session spawn wrap over sshRemoteCommandArgs when opts.env is
set — same login-shell script, remote cwd via the tilde snippet,
local spawn unchanged otherwise. Replay on a remote env throws a
clear error. MCP stdio bridges/probes stay local (deviation:
remote serve sessions do not get local stdio MCP servers).
3c (terminal): PTY broker execs a JSON argv when given one;
TerminalPane env prop builds ssh -tt argv (buildSshTerminalArgv)
with remote cd + exec of the remote $SHELL; spawn failure writes
an unavailable line instead of falling back to a local shell.
Project-action runner terminal stays local (deviation).
Verified: nsh check green; full headless suite 92/95 same 3
pre-existing failures; new tests (remote serve command incl.
password quoting + v1 XDG branch, ssh args, terminal argv,
remote-thread send naming the environment in the unavailable
reason); macOS screenshots (remote thread view, terminal tab)
via temporary shot test (removed). Live verification still needs
a real SSH host per the plan acceptance checklist — tunnel,
serve, stdio and PTY paths are only exercised in the desktop app
against a real machine.
Phase 4 implemented (uncommitted): per-environment settings scope,
following the original scoped-settings model (SettingsScopeContext,
scopedSettings, useScopedSettings, SettingsScopeSentence, contracts
ServerSettings vs ClientSettings key split).
- Storage: t1code-nsh.environment-settings.v1 holds sparse per-SSH-env
  records (only fields differing from contract defaults, mirroring the
  original wire patch set/reset semantics). The local environment's
  record remains the existing global stores. Fields scoped per-env:
  threadDefaults (all server keys), sourceControl, worktree, labs,
  providerInstances, mcpServers, usageSources, secretProviders,
  deviceHosts. Client settings (general, appearance, chat, browser,
  snapshots, model prefs incl. favorites which the original resolves
  client-wins via the unified merge) stay device-global.
- Scope UI: the original scope sentence (Applying settings for
  [project] on/across [environment]) under the settings header, hidden
  on the original device-only sections (general, appearance, chat,
  diffs, snap-shot, bots, connections, access, about). Providers,
  Tools and Secrets pages force single-environment scope exactly like
  the original route. NSH bundler rejects a ternary-wrapped sentence
  block ("text in <View>"), so it renders via a renderScopeSentence()
  helper — same output, noted here because the pattern is not obvious.
- Writes: App handlers route server patches by scope — all-environments
  writes every target (local store + each env record), single-env
  writes that env's sparse record, resets sparse-delete back to
  defaults. Project scope writes the four project-default keys
  (model, fallback model hidden, permissions, workspace) to the
  existing project settings map with project-variant descriptions;
  other rows stay env-scoped (deviation: original resolves project
  overrides for all ProjectScopedServerSettingKeys through t3.json).
- Mixed: all-environments scope compares effective values per env;
  switches show a Mixed caption, selects become Mixed boxes, text
  inputs show the Mixed placeholder (Threads, Maintenance,
  SourceControl, Worktrees cleanup, Labs). Devices page under
  all-scope shows the primary (local) list while writes fan out to
  every env (deviation: original merges per-env lists).
- Runtime resolution: thread defaults (model/permission fallbacks),
  snooze presets (per-thread menu), source-control writer model and
  worktree settings (creation + delete cleanup) resolve through the
  thread's project environment. Machine-local behaviors (keep-awake,
  update checks) stay on the local record. Found-in-agents MCP
  discovery still scans the local machine only (deviation).
Verified: nsh check green (no unknown-class warnings); full headless
suite 94/97 with the same 3 pre-existing failures; new tests
(sparse parse/effective/mixed pure logic; scope sentence mixed row,
single-env write isolation, local write); macOS screenshots
(sentence across-all with Mixed caption, sentence on Build box with
scoped value) via a temporary shot test (removed).
Map view follow-up (uncommitted): Environments page restructured to the
original Connections layout per user screenshot review. Connections now
shows This app (Local environment row with a checked disabled switch —
NSH local cannot be turned off) then Environments with the original
Map/List toggle (map default), machine search, zoom out/in/fit controls,
route-state legend (In use/Standby/Not connected), fleet summary footer
(N machines, no links), and the saved-environment rows below the diagram
in both views. The map is a faithful subset of the original fleet graph
(EnvironmentsMap + environmentsMap.logic metrics REGULAR: app 136x44,
pill 82x18, card 164x56): client node, primary pill, per-env cards with
presence dot + status subtext and edit (+) button, orthogonal wires
colored by probe state (in-use success, standby muted, trying warning,
down/idle muted faded). Deviations: no peer-link edges or link-several
flow (NSH environments hold no peer links; linked-environments sections
and load-balancing/PR-routing sections of the original Connections page
remain unimplemented); no dotted canvas background (NSH ViewStyle has
no backgroundSize); stack folding for many machines not implemented.
Access page now matches the original split: environment selector +
This machine section (Version/connection state) moved there, Authorized
clients and T3 Connect cards below. The NSH bundler rejects a
ternary-wrapped sentence block ("text in <View>"); the scope sentence
renders via renderScopeSentence() instead — same output.
Verified: nsh check green; full headless suite 94/97 same 3 pre-existing
failures; updated environments/connections tests (map default, List
toggle groups, selector on Access); macOS screenshot (zh map with
client/pill/cards/legend/count) via a temporary shot test (removed).Linked environments + load balancing + PR routing (uncommitted): the
remaining original Connections page sections, per
LinkedEnvironmentsSettings.tsx / LinkSeveralEnvironments.tsx /
LoadBalancingSettings.tsx / PullRequestRoutingSettings.tsx and
contracts peerLink.ts + client-runtime peerLinks.ts (peerLinkHealth,
EXPIRY_WARNING_DAYS = 5). Peer links are records in
t1code-nsh.peer-links.v1 keyed by source environment id ("local" for
This machine): target env id, label, urls, access level
(approval-required -> Supervised / full -> Full access), linkedAt,
expiry (linkedAt + 30 days), lastReachedAt/lastError. Health derives
(expired > unreachable > failing > reachable, warning inside 5 days);
DOT colors follow. List view gains one "Linked environments · <source>"
section per machine (all machines, even empty) with Link / Link several…
actions, link rows (status dot, label, access · status, urls, Forget)
and the original empty-state copy. Map view draws one elbow edge per
unordered linked pair between registry machines (color by worst
health), card subtexts read "N links out" for probed machines, footer
counts machines and links. Single Link dialog (Machine picker incl.
local when source is remote, "Another address…" free-target entry
stored unreachable until the target becomes a registry environment,
access MiniSelect, reciprocal-link checkbox); Link several dialog
multi-selects targets; Forget confirm dialog (description: agents here
stop working there, session ends too if it answers). Link creation
probes the target over ssh (registry targets) and records
lastReachedAt/lastError. Load balancing and PR routing are client
general settings (loadBalancingEnabled, loadBalancingWeights with
100/50/25/0 preferences, pullRequestRouting off/read/read-write) shown
as folded sections when 2+ machines exist, summaries "Off" or the
non-default preferences / per-machine permissions; LB rows inert
while the master switch is off. Deleting an environment also stops its
remote serve and drops its peer links (both directions).
Deviations: no pairing-code handshake / relay / Tailscale transports —
registry targets are reached via the existing ssh environments;
manual-address links start unreachable and never auto-resolve; LB
preference rows are storage/UI only (NSH projects are pinned to one
environment; no cross-machine thread placement); PR routing is
storage/UI only (no cross-machine source-control calls); link edges
draw only between registry machines. NSH bundler notes: a wrapper
<View> around multi-child map edges and an empty-fragment dialog body
both trip the spurious "text in <View>" build error — edges return a
Fragment and the forget dialog body is an empty View; the three
sections render via renderLinkedSections/renderLoadBalancingSection/
renderPrSection helpers inside renderConnections.
Verified: nsh check green; full headless suite 96/99 with the same 3
pre-existing failures; new tests (peer-link health/parse/load-
preference pure logic; create + forget flow, LB switch + preference
persistence, PR routing persistence UI test); macOS screenshots
(map with green peer edge, "1 link out", "3 machines, 1 link" footer;
list with per-source linked sections) via a temporary shot test
(removed).
- Fix (sidebar bottom shelves pinned): Working/Snoozed/Settled shelf
  headers now pin to the sidebar bottom like the original's mt-auto
  headers (Sidebar.tsx working-header/snoozed-header/settled-header in
  one flex-1 ul; first non-empty bottom section wins). NSH: the Scroll
  content View is flex-1 and a flex-1 spacer precedes the first
  non-empty bottom shelf (working > snoozed > settled). Working
  threads already partition out of the active list when the working
  shelf is enabled, so their cards live only in the bottom shelf.
  Verified by macOS screenshot (Working card + Settled row at the
  bottom above the footer icons; probe removed); suite unchanged at
  96/99 (same 3 pre-existing failures).
- Fix (sidebar Working status label + duration): running threads now
  show the original's top status in the row time slot — circle-dashed
  icon + "Working" + whole-unit elapsed duration ("45s" / "1m" /
  "1h 5m", zh "45 秒" / "1 分钟" / "1 小时 5 分钟") in
  info-foreground, per SidebarThreadRow.tsx WorkingDurationLabel +
  models.ts formatWorkingDurationLabel/workingDurationShownMs.
  Thread.runStartedAt (original latestRun.startedAt) is stamped on
  transitions into running (appendToThread/updateMessage/
  appendApproval) and round-trips through persisted threads; a
  per-second sidebar clock re-renders running rows only. A pending
  approval message outranks Working, matching the original's
  approval > working precedence. (NSH "waiting" status already maps
  to the original's Approval pill.) Verified: pure formatting test,
  replay-showcase UI test (running window observable; the instant
  demo fallback flips back to idle between polls), macOS screenshot
  showing "Working 0s" on the running card (probe removed).
- Fix (sidebar header stage tint removed): the invented translucent
  teal/violet envTint is gone. Original SidebarStageBackdrop resolves
  by channel (artwork mode + dev/nightly stage, or forced
  dev/nightly-artwork) to SVG art (dev blueprint / nightly sky); the
  release channel resolves to no backdrop — matching the original
  desktop app, which shows no color. NSH (desktop shell) now renders
  no header color in any mode; dev/nightly backdrop SVG art is not
  ported (deviation). The identification pill likewise only shows on
  the dev channel ("Dev"), per resolveEnvironmentIdentificationPillLabel
  (release -> no pill; NSH has no nightly channel). Verified by
  macOS screenshot (plain header in the dev host; probe removed).
- Fix (sidebar titlebar row + back/forward buttons): Window now sets
  titleBar height 52 (titleBar={{style:"hidden",height:52}}), which
  centers the system window controls in the bar — traffic lights,
  panel toggle, wordmark, and history buttons share one row like the
  original Electron header (SidebarChrome.tsx SidebarChromeHeader;
  trafficLightPosition equivalent). The 76px left pad is kept (host
  auto-padding is superseded by app padding, verified by screenshot).
  Back/forward icon buttons (arrow-left/right, 28px ghost, disabled
  at history ends, labels Go back/Go forward) wire to the app's
  navigation history, extended from thread-only to locations
  {threadId, settingsSection|null} recorded by an effect (settings
  section mirrored up via SettingsView onSectionChange); mod+[ /
  mod+] and the palette entries share navGo. Deviation: the settings
  modal is centered over the whole window and covers the sidebar
  header buttons while open (original modal sits in the content
  pane), so pointer back/forward is unavailable then (keyboard navGo
  still works). Settings modal top padding now resolves to the 52px
  bar height (was the platform default). Verified: new UI test
  (thread back/forward, settings section recorded and reopened on
  back), macOS screenshot (one-row header; probe removed).
- Fix (titlebar traffic-light overlap + chat header icons + composer
  context strip visibility): Window titleBar now also sets
  controlsOffset {x:12,y:19}, pinning macOS traffic lights on the
  52px header axis beside the 76px content pad (no title/panel-icon
  overlap). Chat header drops the extra Toggle-sidebar and
  Find-in-thread icon buttons to match PanelLayoutControls
  (leading run-commands Play, SquareMenu, PanelBottom, PanelRight);
  in-thread find remains available via chat.find (mod+f, keybindings.ts)
  and the sidebar thread action menu (useThreadActionMenu canFind),
  wired through App threadFindOpen -> ThreadView findOpen.
  Composer context strip (checkout/branch/diff/permission row) now
  follows BranchToolbar.logic shouldShowComposerContextStrip:
  shown on new/draft threads, hidden in existing threads unless
  persistComposerContextStrip (appearance().composerContext) is on.
  NSH approximates draft-hero as messages.length===0 (original:
  isLocalDraftThread && no timeline entries && !working).
  Verified: keyboard mod+f and sidebar-menu find UI tests, strip
  visibility UI test, macOS screenshots existing vs new thread
  (probe removed).
- Fix (message meta rows hover-only + day-aware timestamps + collapsed
  sidebar expand button): user/assistant action rows (copy/fork/undo/
  read-aloud + timestamp) now render at opacity 0 and reveal on
  group-hover/focus-within, matching TimelineUserMessageRow /
  TimelineAssistantRows (opacity-0 group-hover:opacity-100); NSH has
  no pointer-coarse variant, desktop-only shell. Message gains
  createdAt/updatedAt epoch fields (appendToThread stamps createdAt;
  assistant segment close/land stamps updatedAt; approval rows stamp
  createdAt) and rows render formatDayAwareTimestamp (port of
  timestampFormat.ts): today time-only, yesterday named, older
  numeric date + time with year across years, honoring the
  timestampFormat setting (ThreadView prop from general settings).
  Legacy time strings remain fallback; demo seeds carry fixed
  Dec 2026 epochs so they render as dates. When the sidebar is
  collapsed, the chat header keeps the panel-left expand button after
  a 76px pad (original workspace top bar), so traffic lights +
  expander + breadcrumb share the row. Verified: pure day-aware
  formatting test, hover effectiveOpacity 0->1 UI test, collapsed
  expand/retract UI test, macOS screenshots (meta hidden without
  hover; collapsed header with expander; probes removed). Also fixed
  the linked-environments UI test's wait predicate (it waited on the
  composer strip's Full-access chip, now correctly strip-hidden in
  existing threads; it now waits on the link row urls).
- Feat (sidebar thread hover card): rows now open the original's
  ThreadHoverCard (SidebarThreadTooltip) after a 600ms rest, via
  NSH's native HoverCard (placement right, align start, offset 4,
  closeDelay 100 per shared-tooltip CLOSE_GRACE_MS; glass popup
  approximated with the solid popover/shadow-xl popup precedent).
  Content: title, project badge+name, environment (laptop +
  MACHINE_NAME, the same approximation as the row environment token),
  branch, worktree leaf folder (folder-git-2 icon + formatWorktree-
  PathForDisplay last-segment port), provider/model row (brand icon
  or asterisk + thread.model), and a PR footer listing thread.prs
  when present. Disabled while renaming like the original; layout-
  preview rows draw SidebarRowLines directly so they stay card-free.
  Deviations: host-pressure / branch-mismatch / terminal-count /
  handed-off-from / last-error rows omitted (no NSH data source);
  PR footer rows are plain text (no per-PR state icons/links).
  Verified: hover-card UI test (appears after rest, branch shown),
  sidebar context-menu test still green, macOS screenshot matching
  the original layout (probe removed).
- Feat (sidebar right-click menu alignment + composer image paste):
  thread row menu rebuilt to buildFullThreadActionMenuItems order:
  new-thread-on-branch (message-square-plus), pin/unpin (pin/pin-off),
  find (text-search), settle/unsettle, snooze submenu (Wake thread
  when snoozed; disabled when it cannot snooze now), groups
  (dialog item when none exist, submenu + remove when grouped,
  only when groups are enabled), rename (separatorBefore, pencil),
  regenerate title, mark unread (Mark read and Dismiss-Woke items
  dropped to match), move to project, continue on another machine,
  filter by/show all projects (project scope filter), auto-settle
  behavior submenu (Follow settings / Never, per-thread
  autoSettleDisabled, checked marks), copy submenu, project settings,
  Discard draft (NSH keeps it in the thread menu for threads with a
  draft; the original has a separate draft-row menu), archive
(disabled while running), delete. Bot chats use the short
  buildBotChatActionMenuItems menu (pin, rename sessions only,
  archive, delete); bot header menu already matched. Continue on
  another machine opens a handoff dialog (ThreadHandoffDialog copy):
  targets are the source machine's peer-linked registry environments;
  choosing one moves the thread to the same-path project there
  (cloning the project record when absent). Deviations: guest share,
  pop-out windows and turn-into-project have no NSH equivalent;
  handoff keeps a single local thread record (no read-only source
  copy); auto-settle preference is stored per thread but NSH has no
  auto-settle runtime yet. Composer Input now handles onPaste:
  pasted files (screenshots) convert through the same
  addAttachmentFiles path as the file picker (20MB cap), and image
  attachments render as 40px thumbnails with a remove badge in the
  composer strip (original ComposerImageThumbnail). Verified: new
  UI tests (menu auto-settle/filter/handoff move, bot short menu,
  paste-to-thumbnail + remove), groups/snooze/context-menu suites
  still green, macOS menu screenshot (probe removed; real-platform
  paste simulation is unavailable in the harness, covered headless).
- Feat (sidebar row hover actions + composer image preview): thread
  rows reveal the original's time-slot hover controls (SnoozeMenuButton
  presets menu, Settle check+label, Un-settle undo, Wake when snoozed,
  Discard-draft X) as an opacity-0 group-hover overlay covering the
  time, rendered after the row lines so it takes hits; disabled while
  renaming. Clicking a composer image thumbnail opens a full-window
  preview overlay (dark backdrop, contain-fit image, close button,
  filename caption; backdrop click or Escape closes) via ThreadView
  expandedAttachment state. Deviations: the original
  ExpandedImageDialog's zoom/annotation/media-action tooling is not
  ported; hover overlay background is the row hover/active token
  (original is transparent over the row surface). Verified: hover
  opacity + snooze-preset UI test, paste->preview->Escape UI test,
  macOS screenshot of the hover actions (probe removed; real-platform
  paste simulation unavailable, covered headless).
- Feat (model picker sub-provider source badges): model rows under the
  OpenCode instance now show the dashed source pill (ModelListRow
  subProvider) with the sub-provider display name (OpenCode Go /
  OpenCode API / Anthropic / ...), hidden when the name is just
  "OpenCode" (subProviderLabelFor). The v2 catalog fetch now also
  pulls /api/provider display names into parseV2ModelList so badges
  read names, not ids. Search already matched provider names.
  Verified: seeded-catalog UI test asserting both badges.
- Fix (model picker row right cluster + effort fill end): rows now
  mirror ModelListRow's right cluster — favorite star is hover-only
  for non-favorites (and in the Favorites rail, per
  favoriteStarOnHover), followed by \u2318N jump labels for the first
  nine visible models and the selected check. Rows come from a new
  visibleRows() flattening (rail + search + favorites filtering in
  display order), and mod+1..9 while the picker is mounted selects
  the nth visible model (modelPicker.jump commands; newest binding
  wins over thread jumps and is removed on unmount). The effort
  stream fill gained rounded-full so its right end is a semicircle
  (original effort-stream-fill), not a flat edge. Hover-action
  buttons keep short accessibility names (Settle/Un-settle) so they
  do not collide with the same-named context-menu items in tests;
  tooltips keep the full names. Verified: seeded-catalog UI test
  (badges, jump labels, star opacity 0->1 on hover, mod+2 selects),
  macOS screenshot (probe removed).
- Fix (model picker popup size): width 480px (original max-w-[30rem],
  was 420px), height 346px (original max-h-86.5 popup cap, was a fixed
  460px), popup radius rounded-lg (was rounded-2xl), rows h-7 px-2
  rounded-md (original ComboboxItem min-h-7 desktop), and the list
  footer provider-name text removed (original notices area is empty
  when models exist; empty states are No favorites yet / No models
  found). Verified: picker tests + macOS screenshot (probe removed).
- Fix (model picker outside-press close): a transparent backdrop
  covering the chat pane closes the picker on outside press (picker
  keeps zIndex above it). The backdrop carries a testID only (no
  accessibility label, which collided with the picker's own close
  button). Clicks in the sidebar/right panel are outside the chat
  pane and do not dismiss (original popover dismisses everywhere).
  Verified: outside-press UI test, badge/replay picker tests green.
- Fix (model picker is a native Popover): selecting a model no longer
  closes the popup (and effort picks in the footer stay one click
  away). The picker now mounts as a controlled NSH Popover on the
  composer model button (placement top, align end): trigger toggles,
  outside press and Escape close (desktop outside press also reaches
  the pressed element), model/jump/star selections never close. The
  earlier transparent-backdrop approach was removed because in the
  real host it covered the picker subtree and closed on row select.
  Verified: badge test asserts the popup stays open after mod+2
  selection; macOS-target probe (press row stays open, press
  Toggle-sidebar outside closes) — headless harness cannot drive
  Popover outside-press/Escape dismissal, so no permanent test.
- Tests (three long-standing failures fixed): parse expectation now
  includes the default action icon; Projects-settings test selects a
  project row first (autoPull row only renders for a selected
  project) and uses the text selector for the nav item (sidebar scope
  button shares the Projects label); row-operations test now drives
  Settings -> Projects -> Add project dialog (sidebar scope-menu Add
  project opens the settings page, whose button opens the dialog).
  Full suite 113/113.
- Fix (providers page alignment pass): scope sentence connector now
  uses the forced single-environment value (was: "across" + "This
  machine" mismatch on single-env pages); local environment label is
  the probed computer name (scutil --get ComputerName, hostname
  fallback; machineName signal in agent.ts, started in App) in the
  scope menu and sidebar environment rows instead of the username /
  "This machine"; env trigger icon follows machine kind. Checked-at
  text mirrors ProviderLastChecked (Checked just now / Checked
  {value} ago with localized units). Status row drops the invented
  model-count suffix (headline + server detail only). Models section
  (ProviderModelsSection): favorites/visible/hidden grouping with
  Favorites/All/Hidden-from-picker headers, count text with
  favorite/hidden suffixes, No-reasoning capability label when other
  models expose reasoning controls, custom badge, h-7 rows, and
  up/down reorder persisted as instance modelOrder (parse preserved).
  Deviations: per-instance update icons/advisories and Antigravity
  Google sign-in state have no NSH data source (probes are
  version/auth-CLI based); custom-model pencil editor not ported
  (delete only); instance delete is tap-to-arm instead of the
  original confirm dialog; scope project trigger always shows the
  folder-tree icon. Verified: new grouped/reorder providers test,
  providers/scope suites green, macOS screenshot (probe removed).
  Full suite after this round: see test log.
- Fix (providers three-items round): (1) Instance delete and
  reset-to-default now use platform AlertDialog confirms with the
  original copy ("Remove the {provider} provider instance?" /
  "Reset the {provider} provider to its defaults?" + "Its saved
  settings, including any custom binary path, will be removed.",
  destructive action) replacing tap-to-arm deleteArmed.
  (2) Custom-model pencil editor ported (CustomModelEditor +
  customModelEditor.logic): display name, option descriptors
  (select/boolean, choices with default switch, per-driver presets
  for codex/claudeAgent/cursor/pi/opencode, copy-from-built-in from
  catalog efforts minus the pseudo "default"), validation messages,
  persisted as instance customModels[].descriptors
  (CustomModelDescriptor, parse-preserved). Picker effort axis
  consumes the effort-like select descriptor (effortDefault =
  currentValue/default choice). Deviations: generic multi-option
  composer controls beyond the effort axis are not rendered (only
  the effort-like descriptor is consumed); editor Esc/Enter
  keyboard handling not ported; copy-from labels are effort ids
  (NSH catalog carries no descriptor labels).
  (3) Version advisory: original enriches only opencode/pi/fx/muse;
  NSH probes latest versions for those four (npm registry by
  generation package for opencode, @earendil-works/pi-coding-agent,
  releases.fx.sh for fx, muse channel manifest for muse) via the
  granted zsh spawn (app fetch is loopback-only), cached as probe
  latestVersion; circle-arrow-up icon + Popover (title "Update
  available", manual-update detail with install path) in the list
  row and detail header, semver/muse-revision compare ported.
  Deviations: no install-method detection, so no run-update action
  or update command (manual message only); compatibility advisories
  skipped (original lookup defaults to noCompatibilityPolicy in the
  OSS server). Also added muse to probe binary names.
  Correction to the previous round's note: Antigravity status is
  NOT a divergence — original getProviderSummary shows the same
  "Installed · Sign-in not checked" for unknown oauth sign-in
  (providerStatus.ts), which NSH already mirrors; the remaining
  gap is the in-app sign-in flow (ProviderAuthenticationSection
  ACP authenticate interactions), while NSH's ACP transport already
  auto-authenticates with the first method at session start.
  AlertDialog confirms are not drivable in the headless harness
  (fake auto-answer), so the delete/reset paths have no UI test;
  advisory popover, editor save, and descriptor/probe parsing are
  covered. Verified: nsh check clean, new tests green, macOS
  screenshot sane (probe removed). Full suite after this round:
  see test log.
- Fix (providers lower sections + copy/grant fixes): added the
  Text generators section (TextGeneratorsSettings) below Usage data
  providers — rows with brand icon/display name/host description,
  overflow menu (Edit / Show models / Remove via AlertDialog with
  the original copy), enable switch; inline add/edit form with the
  four service presets (openai/openrouter/anthropic/custom),
  conditional Base URL, API key and optional name; Connect checks
  by listing models through the granted zsh spawn (curl
  {baseUrl}/models, key via env) and saves to
  t1code-nsh.text-generators.v1 with per-environment scoping like
  usage sources; Show models inline panel with search/refresh.
  Deviations: wizard is an inline form (NSH usage-source precedent),
  no modal/second step — NSH has no text-generation model selection
  settings for the "Use it" task pickers, so generators are not yet
  wired as selectable text-generation targets; API keys stored
  inline (original uses secret storage with redaction markers).
  Added the Advanced section: Health check interval stepper
  (default 300s, step 30, min 0, reset-to-default when changed)
  persisted as general providerHealthRefreshIntervalSec and wired
  as the probe cache TTL (0 disables auto-probe; Refresh still
  forces), and the Compact idle threads global row (onReturn /
  beforeCacheExpires / off, default onReturn) persisted as general
  idleCompaction; per-instance override already existed.
  Deviations: no background-activity policy gating (interval is
  the TTL directly) and no idle-compaction runtime (storage only);
  original rows are per-environment scoped with Mixed state, NSH
  stores both globally. Copy fixes: "Add variable" zh is now
  添加变量 (was 添加环境变量), usage-sources empty zh is now
  未配置用量来源。 (was 尚未配置用量来源。). Grant fix:
  /usr/bin/scutil and /bin/hostname added to nsh.json
  process.execute so the machine-name probe works in the real app
  (scope sentence previously always fell back to "This machine").
  Verified: new parse/UI tests (row toggle, stepper and select
  persistence, empty state + form), macOS screenshot (probe
  removed). Full suite after this round: see test log.
