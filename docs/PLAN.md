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
- Plan (module comparison programme): the remaining place-by-place
  alignment work is now tracked in docs/MODULE-COMPARISON.md —
  31 modules (shell/sidebar/chat/composer/picker/right panel/
  settings pages by group/provider mainline/terminal/browser/
  environments/bots/usage/persistence/theme/i18n/keybindings/native)
  each with NSH files, original source paths, known-deviation starting
  points and per-item checklists in waves A-H. Work proceeds one
  module at a time under the usual verification gate; each module
  closes with checklist ticks there and deviation notes in this file.
  Also fixed in passing: About zh label was wrongly 主题, now 关于.
- Fix (M02 settings shell, WAVE A start): nav groups now match the
  original spacing model (gap-1 items; visible group headings
  text-xs px-2 with pt-3; hidden More group spacer before
  Maintenance; Preferences heading hidden). Search now replaces
  the nav while querying (results only, centered "No settings
  found"), result rows carry the section icon + stacked
  title/section caption with active highlight, keyboard up/down
  cycles (wrapping), Enter opens the active result via onSubmit,
  Escape in the input clears, a clear X button replaces the "/"
  kbd while searching, placeholder is "Search". Global Escape
  closes palette then settings modal (App keymap); close button
  tooltip is "Close (Esc)". The "/" focus shortcut already
  existed. Deviations: search index is still the hand-written
  subset (per-page modules M10-M16 extend it; original registers
  every row), no reveal-highlight on the target row, no
  hover-set-active (NSH has no mouse-move prop precedent), Tools
  and Secrets nav entries stay always-visible (original gates
  Tools on an MCP-gateway environment and Secrets on a
  secret-providers environment; NSH Tools page covers MCP servers
  beyond the gateway), no T3 Connect sign-in/avatar footer.
  Verified: deep-search test green, new keyboard/clear/esc test,
  macOS screenshots (nav + results, probe removed).
- Fix (M10 general/appearance/chat/diffs group): General —
  confirmation switches now carry the original aria labels
  (Confirm thread unpinning/archiving/deletion, Confirm terminal
  closing); added the Quit shortcut row (Confirmations;
  direct/hold/double-click, default hold per contracts
  DEFAULT_QUIT_CONFIRMATION_MODE, reset included) and the Show
  usage consumed row (first in Display; default false). Chat —
  modifier label is now platform-derived (macos -> Cmd symbol,
  else Ctrl) instead of hard-coded, matching the original
  isMacPlatform logic in send-shortcut labels, follow-up and
  side-thread descriptions. Diffs page restructured into the
  original Diffs + Pull requests sections with headings; added
  per-row resets (layout/whitespace/file state), visible title
  "Hide whitespace changes" (switch keeps the "by default" aria),
  and the Pull requests section rows (proactive panels default
  false; open PR links in T3 Code default true). Prompt
  suggestions row belongs to Threads (M13), not Diffs. Search
  index gained the M10 rows (Color scheme, Themes, Render math,
  Show usage consumed, Quit shortcut, proactive panels, PR
  links; fixed stale Composer context / Hide whitespace titles).
  Deviations: confirmQuit, usageLimitsShowUsed,
  proactivePanelsEnabled and pullRequestLinksOpenInApp are
  storage-only in NSH (no quit interception, usage-bar direction,
  proactive panel opening, or PR-link routing consumers yet);
  Appearance keeps the earlier custom-theme-editor deviation
  (artwork notes). Defaults verified against contracts
  (steer/showAll/status/red-green/stacked...). Verified: new
  general+diffs persistence UI test, defaults literals updated,
  macOS screenshot of Diffs page (probe removed). Full suite
  after this round: see test log.
- Fix (M11 keybindings/voice/snapshot): Keybindings page now lists
  every shortcut NSH actually binds, grouped and titled like the
  original catalog (Navigation: sidebar toggle, back/forward,
  right-panel close, command palette, file picker; Threads:
  jump 1-9 summary row, Chat: Find; Composer: dynamic send rows
  plus model-picker jumps; Terminal: Toggle; Preview & diff:
  Diff/Preview toggles) with search filtering across labels,
  keys and group titles. Deviation: original page supports
  remapping with capture/conflict handling; NSH bindings are
  hard-coded literals across App/ThreadView/ModelPicker and the
  page stays read-only (existing on-page note), jump rows are
  summarized 1-9 instead of per-digit rows, and the explanatory
  "Send message" row is NSH-added (original primary send is not a
  catalog command). Voice: dictation-shortcut select a11y is now
  "Dictation shortcut mode" (hints already matched: Record while
  held / Tap to start, tap to stop / Tap to toggle, hold to talk;
  default auto). Deviation: transcription destination, microphone
  selection/test, speech models/hardware/streaming, silence and
  filler filtering, dictionaries, post-processing and the whole
  Read-aloud section are not ported (NSH Speech surface is
  availability + dictation only; noted on-page already).
  SnapShot: descriptions and visible titles now match the
  original registry/rows (Capture a window and attach it to your
  current draft. / Include text and controls... / Capture the
  window you're using without switching apps. / Choose the sound
  played when capture starts. / Show a gentle cue... / Animate
  captured windows into your draft.); dependent rows render only
  when enabled; Play sound switch + sound select merged into the
  original Off / Whoosh (Default) / Click selection (mapped onto
  playSound+sound storage); modifier labels follow the original
  platform tables (Shift/Command/Control/Option on macOS,
  Shift/Super/Ctrl/Alt elsewhere). Deviations unchanged: shortcut
  recorder, setup wizard/status and capture runtime not ported
  (settings stored only, noted on-page); NSH split kind/modifier
  selects stand in for the recorder. Search index snap-shot
  entries renamed to registry titles. Verified: keybindings/
  voice/sweep tests (selectors/assertions updated), macOS
  screenshot of the expanded keybindings page (probe removed).
  Full suite after this round: see test log.
- Fix (M12 bots + tools, audit-driven): Bots — section copy
  restored to git-backed (writeBotFiles now writes assets/icon.svg
  and git init + commit "chore(bot): initialize" on first write);
  page loading spinner (botsLoaded signal in bots.ts, disk refresh
  for all bots after load); empty state gained its New bot button;
  rows title-sorted with template-color initial avatars, separate
  SOUL/MEMORY/archive stat spans (no invented separators), pencil
  edit + red delete icon buttons with per-bot aria labels, layers
  consolidate icon (added to Icon.tsx from lucide 0.564) with
  disabled state while running. Create panel: description,
  placeholders, field order Name/Purpose/Default model/Template,
  model helper texts with Use default option, disabled Create on
  empty name, trimmed purpose, opens the new bot home chat +
  "Bot created" toast. Edit panel reduced to the original
  Name-only set (+ description, dirty/empty gating, "Enter a bot
  name." inline error); Purpose moved to the memory editor where
  the original keeps it. Memory editor: bot-title header with
  Reload bot files, description, Purpose field, SOUL/MEMORY/memory
  tabs with byte-count badges (warning when over; the hard
  byte-limit save block removed), add-note normalization (strip
  leading /, auto .md, "# name" seed, silent reselect on
  duplicate, original invalid-path strings), per-chip delete
  buttons, footer Consolidate memory + Close + dirty-gated Save
  that stays open with a "Saved" toast. Delete dialog uses a
  Checkbox and toasts "Bot removed". Home thread title is now the
  plain bot title. Deviations: Kubai icon field/picker and
  per-bot metadata limits, environment picker/labels and repo
  counts have no NSH data source; permission gating none; save
  failure toasts/timeout states approximated (local writes);
  consolidate thread title remains NSH-local.
  Tools/MCP — gatewayLikeOf now uses the original credential
  destination rule (HTTPS anywhere OK, plain HTTP loopback-only
  incl *.localhost/127.*/::1, userinfo refused) with original
  precedence turned-off > insecure > labs-off (remote HTTPS no
  longer misclassified). Discovery: literal env/header values are
  blanked to empty sensitive variables (references kept), Codex
  passthrough/bearer/env_http_headers preserved as reference
  variables, dropped unknown keys tracked and warned in the
  import dialog, empty command/URL entries dropped, non-string
  variables skipped, merge key length-prefixed, source disabled
  carried, CLAUDE_CONFIG_DIR/CODEX_HOME/CURSOR_CONFIG_DIR/FX_HOME
  honored via login-shell env, dead write-back/probe code removed
  (+ comment corrected). Page: load-error row with Try again,
  turned-off name dimming, i18n menu aria, partial-failure banner
  in the agent section, disabledAgentMcpServers persisted
  (global + per-env record) driving Turn on buttons and unlisted
  off rows, project-scope notice + disabled add actions with the
  verbatim reason. Dialog: import title uses the suggested name,
  removed-server guard with verbatim alert, save failure stays
  open with an inline error, success/failure/removal toasts via a
  shared settings toast (bots.ts). Persistence: MCP server names
  validated on parse (pattern/max/reserved), whitespace-only
  transports dropped, OAuth secret sensitive respected,
  load/save MCP propagate storage errors. Deviations: gateway
  OAuth sign-in/sign-out/check controls and auto-sign-in have no
  NSH broker (derived signed-out state stays); per-server icons
  and container-query table layout not ported; OpenCode remains a
  seventh discovery source (NSH addition, empty-state sentence
  adjusted accordingly); permission/managed-policy gating absent;
  JSONC parsing still hand-rolled (validation aligned).
  Verified: subagent audits (bots 37 items, tools 26 items, all
  dispositioned), updated parser/logic expectations (blanked
  secrets, http insecure fixture), new Turn on persistence test,
  bots UI flow updated for create-opens-home-chat, macOS
  screenshots (bots page + memory tabs, probe removed). Full
  suite after this round: see test log.
- Fix (M13 threads/archived/scheduled group): Threads — Suggest
  next prompt row moved from Labs to the Text generation section
  (new ThreadDefaults.promptSuggestionsEnabled, default true per
  contracts, reset included; Labs copy removed, field kept in
  storage unused). Snooze section now hidden in project scope;
  menu line includes Indefinitely again; empty preset lists now
  persist (parser no longer resurrects defaults); amount is a
  stepper (Amount/Decrease/Increase) with sticky per-row unit and
  sort-on-blur by resolved wake time; Add uses aria-disabled
  pattern. Model/Fallback/Text-generation rows gained catalog
  effort selectors and the original automatic/defaults-differ
  status copy; "App default" none-labels replaced (Automatic /
  Use default); text-generation empty catalog now shows
  "No text generation providers available." Workspace options
  relabeled Current checkout/New worktree with reset gated to
  non-project scope. Fallback reset fires in mixed scope too.
  Add-project base directory now runs resolvePastedPath (ported)
  on change; title-instructions reset fires in mixed scope;
  response-streaming shows the mixed description sentence;
  auto-settle days commits on blur/Enter/Escape with 1-90 clamp
  (parser clamps too). Providers: Compact idle threads gained
  its reset-to-default button. Deviations: no "Auto" permission
  mode (no distinct NSH transport mapping), TraitsPicker is an
  effort-only MiniSelect, mixed-scope pickers stay static boxes,
  workspace inherit (null/t3.json) unrepresentable (local/worktree
  only), auto-settle/compact runtime absent (storage only),
  text-generation default identity (codex gpt-6-luna/low) not
  adopted (NSH targets are OpenCode catalog models).
  Archived — Thread gained createdAt/archivedAt epochs (stamped
  in App archive/unarchive; legacy rows fall back gracefully);
  rows show "Archived {rel} [· Created {rel}]" via the ported
  relative-label helper, sorted desc by archivedAt??createdAt
  with id tiebreak; group headers carry project monograms;
  orphan threads hidden except bot threads (grouped under the
  bot title); row actions are icon-only Unarchive/Delete with
  per-thread aria labels, right-click DesktopMenu (Unarchive /
  destructive Delete) on the title cell; the in-row arm-click is
  gone — Delete goes straight to the App confirm dialog (which
  already honors confirmThreadDelete). Empty state gained the
  original description. Deviations: multi-environment logical
  grouping/env prefix skipped (single device), no loading/error
  states, no row virtualization.
  Scheduled — describeSchedule ported to original scheduleLabel
  strings (Every {n} min/sec, Once, {when}, Daily/Weekdays/named
  days at {time}, timestampFormat-aware via new i18n helpers
  formatDateTimeTimestamp/formatTimeOfDay) + scheduledNextRunLabel
  port (in under a minute / in {n}m|h|d / past relative). Task
  rows restructured to the original: prompt as description (no
  project name), scheduleLabel + status line (Paused / Next run
  {rel} / Not scheduled), run-status badge only when not never,
  destructive last-run error, bound-thread link from
  threadId/threadMode; actions are enable switch + overflow menu
  (Edit / Run now / Delete) with the verbatim delete confirm
  dialog. Editor: description line, field order Name →
  Destination (mode select + project-filtered thread picker with
  original detail/warning texts and pick-switches-project) →
  Project → Workspace (Use the project checkout / Create a new
  worktree) → Prompt (multiline) → Model (required, no none
  option, effort select) → Schedule segmented At a time/Once/
  Every interval with weekday chips refusing an empty set →
  Enabled with help text; invented Default permissions field
  removed (stored value preserved on edit). New-task defaults
  now fixed/15min/Mon-Fri/worktree/next-whole-hour. Validation
  uses the original incomplete/invalid toasts text and allows
  fractional intervals and past once-times. SettingsModalDialog
  scroll now shrinks (flex-1 min-h-0) so long dialogs keep their
  footer reachable. Deviations: webhook mode + deliveries,
  gate script, base-branch/checkout-path workspace strategies,
  Runs-on environment picker, traits beyond effort, deep links,
  environment-scope states, and permission/managed gating have
  no NSH counterpart; parse-all-weekdays displays Daily;
  legacy threadMode derivation now defaults to continue when a
  threadId is stored without a mode. Verified: threads/snooze/
  archived/scheduled targeted tests (two harness interaction
  fixes: archived buttons got testIDs — headless label matching
  does not resolve them on the macos-emulation platform —
  and the taller dialog viewport after the scroll fix), macOS
  screenshots (archived row, scheduled editor + popup; probes
  removed). Full suite after this round: see test log.

  Code group (M14) — Projects: name is editable (DraftInput, blur-equivalent
  live write via onRenameProject; empty ignored), reset clears the name
  override; Project icon row shows the original lucide/monogram description
  ("{name} · {color}" / "Automatic"), Choose icon opens a picker dialog
  (Icons/Monogram modes, 18 original colors, search over the NSH Lucide
  subset, Save icon writes an icon override; sidebar/settings badges render
  it), reset clears it; Pin row and Archive/Unarchive row added with the
  original descriptions; Checkouts section (grouping-rule intro + one row
  per checkout path) and Danger section (Remove project) added; delete goes
  through the App confirm dialog with the verbatim planProjectRemoval
  strings (thread counts, Path line, provider-sessions line, cannot-be-undone)
  and cascades thread deletion + projectSettings cleanup. New threads drops
  the misplaced Default permissions row (it lives on Threads), workspace
  options renamed to the original Current checkout/New worktree labels, Model
  row gained its reset. The autoPull/agent-credits/merge-method Repositories
  rows moved to the top of Source control (their original home). Actions:
  description now "...checkout or its worktree, with optional shortcuts.",
  preview badge is "preview · desktop only", edit aria is "Edit {name}".
  Overrides (name/pinned/archived/icon/removed) persist in
  t1code-nsh.project-overrides.v1 and merge over seed+user projects in App
  (pinned first); archived projects are filtered from the settings scope
  menu and sidebar project pickers.
  Source control: Repositories section (Automatically pull / Remove agent
  credits / Default PR merge method) bound to the scope-picked project or
  the global record, with original project/global descriptions, arias and
  resets. Version Control section gains a real Git probe row (disabled
  availability switch, Available / Not available install-hint summary) and
  the Rescan icon button (aria "Rescan server environment", tooltip
  "Rescan Git and hosting integrations"); providers moved to their own
  "Source control providers" section with original itemSummary forms
  (Authenticated [· detail] / not-authenticated sign-in text /
  Could not verify / Not available install hints verbatim for gh/glab) and
  the "Offer {label} when adding or publishing a project" switch aria.
  Writing section: custom instructions moved into the style row preview
  (original placeholder), style reset added, review-guide model + writer
  model rows merged into single picker+switch rows with the original
  descriptions, instructions textareas moved to row previews with original
  placeholders, follow-templates reset added, templates+writer rows folded
  into Advanced. Deviations: no server discovery (only gh/glab/git probed;
  other providers read "Not checked"), no per-provider host-settings panels,
  no Issue trackers section (no server tracker RPC/credentials surface), no
  Jujutsu VCS row or skeleton/empty discovery states, TraitsPicker effort
  controls absent (ModelSelection carries no options), mixed writing flows
  collapsed to static Mixed boxes, scan button has no spinner.
  Worktrees: every row gained its original reset (location, start-from-remote,
  submodules non-project only, branch naming/prefix/instructions); location
  input runs resolvePastedPath and is hidden in project scope; submodules
  folded into Advanced with scope-aware description; branch-naming semantic
  text is the status line (description no longer swaps), prefix/instructions
  hidden while the mode is mixed, instructions moved to a row preview with
  the original mixed placeholder; cleanup settled/unchanged/keep-when rows
  folded into Advanced; project scope shows the Automatic worktree cleanup
  mode row + per-project rules on this page.
  Deviations: tracked folders (Repositories) and worktree layout commands
  sections absent (no server project record / t3.json layout runtime),
  checkout grouping select absent (single checkout), favicon file picker and
  Kubai/emoji picker modes absent (NSH icon subset; emoji mode skipped per
  the no-emoji-icons rule), picker default color is gray (no name-derived
  automatic color), branch naming/start-from-origin/submodules still edit the
  global record in project scope (no per-project fields), archived projects
  remain listed on the Projects settings page itself so they can be
  unarchived, sidebar shelves still show archived projects' threads.
  Verified: nsh check clean; targeted code-pages test (resets, rename, pin,
  icon picker, archive, remove-with-confirm) plus updated projects/actions
  tests; full suite green (see test log).

  Connections group (M15) — Browser: page rebuilt to the original
  Agent access / Browsing / Recordings sections. Agent browser access switch
  (project/global descriptions by scope, reset to the true default), Open
  links in (system/app with original labels + reset), Auto-show floating
  preview (reset to true), Search engine (all seven engines incl. Brave/Kagi/
  Ecosia templates, custom URL row with the original invalid-template status
  and isValidSearchUrlTemplate port, combined reset), and an Advanced fold
  with Default browser viewport (Fill/Responsive/full preset list with
  W×H inputs + Rotate, dimension/area validation, reset to fill), zoom
  as a level select (original PREVIEW_ZOOM_LEVELS + percent labels, reset to
  100%), and appearance (System/Light/Dark, reset). Recordings: frame-rate
  select (30/60 fps + reset) and key/mouse press switches. BrowserSettings
  gained agentBrowserAccess/linkTarget/autoShowFloatingPreview/viewport/
  appearance/recording fields with original defaults; appearance and viewport
  now initialize the panel (scheme script + preset/custom size), zoom/homepage/
  restore/search already applied. Homepage/Restore rows kept as consumed NSH
  additions. Deviations: Browser profiles row absent (no Electron partitions
  or cookie import surface), agent-access/link-target/auto-show/recording
  preferences are storage-only, viewport preset list has no Standard group
  header.
  Secrets: account now renders the ported redactedPlaceholder (deterministic
  fake chars preserving @ . - _) instead of fixed bullets, Reveal/Hide button
  carries the original tooltips; removed the invented in-row uses line —
  uses now appear only in the delete dialog with the original "These read
  from {label} and will be unset..." text, and secretProviderUsesFor matches
  op:// references by provider id across provider env/config, EAS and Simlock
  tokens. Project scope is read-only with the original notice. Editor dialog:
  titles are "Add a 1Password provider" / "Edit {label}", description names
  the scope environment, Name placeholder "Personal", Account placeholder
  my.1password.com with the original hint, per-field errors, submit is
  "Add provider" / "Save changes". Deviation: op resolution runtime absent
  (providers registered locally), reveal toggle is an adjacent button
  (SettingRow description is a plain string in NSH).
  Devices: new Devices section with Use devices (Device hub aria) and Agents
  can use devices (Agent device access aria) switches bound to new
  GeneralSettings fields (both default false; turning the hub off cascades
  agent access off, agent switch disabled while hub off). Device sources:
  the three add buttons became the original "Add source" header menu
  (Machine over SSH / Expo Simulators / Simlock pool (alpha)); Local
  simulators is now the first row of the same card (original description,
  iOS/Android status lines, Refresh kept in-row); host rows use text
  Edit/Remove buttons. Editors: per-kind titles (Add/Edit device host, Expo
  host, Simlock host), per-kind descriptions, SSH target label + SSH options
  subhead + port hint + in-dialog Test connection, Expo access token label +
  Optional placeholder + Session minutes/Sessions at once labels + paid-account
  and restart hints, Simlock gateway placeholder .ts.net + token hint +
  Devices at once/Lease minutes labels + lease hints, submit is "Save host".
  Deviations: hub/agent tool versions + Check versions/Update actions absent
  (no device hub runtime), host rows have no per-environment grouping,
  platform chips or status tones, editors have no pre-save check flow,
  Expo account check/project picker, or secret-reference token fields.
  Access: picker now carries the "Showing access for" label and only appears
  with more than one candidate; the invented T3 Connect devices section is
  gone; Authorized clients is the original folded section (summary "0
  clients", empty text "No pairing links or client sessions."); local Network
  access row uses the original loopback description. Deviations: no pairing
  links/client-session server (loopback per-launch password), no relay/cloud
  link or connect-device approvals, no preview-tunnel row, no session
  permissions details, no LAN/Tailscale/WSL exposure controls, version row
  is probe-based rather than server-version · URL.
  Environments (Connections page): list empty state aligned to the original
  ("No saved remote environments" / Click "Add environment"...). Map internals,
  routes UI and cloud rows remain for M24; the This app local toggle stays
  disabled (no restart-without-local-server mode). Verified: nsh check clean;
  targeted browser/devices/access/secrets/connections tests; full suite green
  (see test log).

  System group (M16) — Maintenance restructured to the original
  Updates / Background activity / Artifacts and logs / Cleanup / Diagnostics
  sections: all three update/background switches gained their original
  resets (provider update checks, continue-after-restarts, keep-awake, all
  default true); the missing Background activity profile row was added
  (Balanced/Performance/Battery saver select with the original descriptions,
  mixed state, reset to balanced; Advanced interval dialog not ported);
  Artifacts and logs carries the original two retention rows
  (browserArtifactsAfterDays / logsAfterDays, 1..3650 validation, stored in
  ThreadDefaults); the invented NSH storage-cleanup action rows now sit
  under the original Cleanup title (Delete archived threads with confirm,
  Clear browser history, Reset browser tabs, Export threads JSON are real
  NSH actions with no original counterpart); the Diagnostics row uses the
  original scope-dependent descriptions. Deviations: background profile and
  retention days are storage-only (no server sweep or probe gating), the
  original CleanupSection Delete-now run and Last run report are absent.
  Labs rebuilt in original row order: Boring sidebar (group by project) with
  its Two-line folder rows subrow, Thread groups, Thread pop-out windows,
  Guest links (description flattened, no Sharing & access link), Workflows
  with Skipped runs kept now gated on workflowsEnabled (orig: hidden while
  off) + reset, MCP gateway, Simlock device hosts (alpha), Fast worktree
  checkout (description now the original curly-quote text), Agent feedback
  with the original mixed-mode description. New LabsSettings fields default
  false like the contracts. Deviations: boring-sidebar/popout/guest/workflows/
  simlock toggles are storage-only (NSH sidebar always groups by project;
  no pop-out windows, guest sharing, workflow runner, or Simlock gating);
  Fast worktree/Agent feedback capability gating collapsed (NSH is macOS-first
  desktop).
  Diagnostics rebuilt around the original Live Processes section: the page
  reads this app’s opencode serve pid file and walks the real process
  tree via ps (new agent.ts probeServeProcesses + parsers), rendering the
  original stat rows (Child Processes / CPU / Memory / Server PID) and
  per-process rows (name, PID, CPU, RSS), with the original loading
  ("Loading live processes...") and empty ("No live descendant processes
  found.") texts and a refresh icon button. The NSH Storage usage listing
  stays as an NSH-specific section (orig DatabaseStorageNotice lives on the
  storage page NSH does not have). Deviations: Resource History sampling,
  Trace Diagnostics spans/logs/failure tables, process signal actions and
  Open logs folder are absent (no server sampler/trace store in NSH);
  stats exclude the server root like the original.
  About aligned to AboutVersionSection structure minus the updater: Version
  row title carries the version string with the original "Current version of
  the application." description; Legal gains the Privacy policy row with the
  original description; the invented platform row and license-list lines are
  gone. Deviations: no Check for Updates/update track (NSH has no desktop
  updater), no View policy/View licenses buttons (no external-open or licenses
  page surface), no Organization/Mobile/Welcome rows (no managed-policy,
  mobile pairing, or welcome page in NSH).
  Verified: nsh check clean; targeted labs/maintenance/diagnostics/about
  tests plus sweep/parse regressions; full suite green (see test log).

  Sidebar shell (M03) — Width now persists (t1code-nsh.sidebar-width.v1)
  via the panel onResize hook, loads clamped to the original minimum
  max(208, 13 × interfaceSize) and a viewport-minus-640 maximum
  (origins: threadSidebarWidth.ts defaults 256 / min 13rem / main-content
  min 40rem). Collapsed state persists too (sidebar-open.v1, loaded-flag
  guarded effect). Brand is now a button (aria "T3 Code home", opens a new
  thread draft like the original home link); history buttons gained
  shortcut tooltips (⌘[ / ⌘] on macOS, Ctrl elsewhere); search
  input aria is the original “Search threads”. Project scope menu:
  trigger aria carries scoped names ("Projects: {names}"), the popup gained
  the original search field (“Search projects” / “Search
  projects...”) with name filtering and the “No matching
  projects.” empty text, per-row pin toggle (“Pin/Unpin {name}”,
  persists through project overrides) and project-settings gear. Footer
  gained the provider-update pill (warning tone, original “still
  needs an update” titles/descriptions, dismiss until the outdated set
  changes, click opens Providers) driven by the existing version advisories
  when provider update checks are on. Deviations: collapsed hides the panel
  instead of the original icon rail; brand-width probe term dropped from
  the minimum; scope multi-select (Shift-click) and environment badges not
  ported (NSH Menu is single-select); search-results combobox (dropdown
  results with keyboard navigation) not ported — NSH filters inline;
  stage pill remains Dev-only; host-pressure warning absent (no host
  pressure sampler in NSH).
  Thread rows/menus (M04) — Context menu reordered/gated to
  threadActionMenu.logic.ts: Find in thread is first (gated on the find
  handler), then New thread on branch, Pin, Settle, Snooze/Wake, Groups,
  Rename, Regenerate, Mark unread, Move, Continue elsewhere, Filter,
  Auto-settle, Copy, Project settings, Archive, Delete — the bot-chat
  short menu already matched (pin, rename for sessions only, archive
  disabled while running, delete). Copy submenu children gained their
  original icons (Path/Branch/Thread); snooze Custom separator only appears
  when presets exist. HoverCard: environment row now shows the project’s
  environment (server icon + label for SSH projects, local machine name
  otherwise), and the branch-mismatch warning row was added behind a real
  per-project current-branch probe (agent.ts probeCurrentBranch via
  gitStatusSummary; local projects only) with the original local-checkout
  condition and text. Deviations: host-pressure, handed-off-from,
  terminal-count and last-error hover rows have no NSH data source (no
  host sampler, provider history, per-thread terminal registry, or
  structured lastError); PR footer stays text-only (rich mini-list with
  status icons needs a PR data model); branch-mismatch and copy/group/
  unread icons are substitutes from the NSH icon subset (circle-alert,
  hash, list-tree, mail-open absent); popout/guest-share/turn-into-project
  menu items absent (no surfaces); the draft-placeholder menu variant is
  not applied because NSH drafts are composer text on real threads
  (Discard draft stays in the full menu); Regenerate-title busy state is
  not tracked in the sidebar.
  Verified: nsh check clean; targeted sidebar/menu/pill/process-tree tests;
  full suite green (see test log).

  Chat rendering (M05) — Assistant and reasoning rows already render via
  the native TextView Markdown (headings/lists/tables/code/quotes); this
  round wired the remaining presentation behaviors: streaming option while
  a message is active, built-in code-block copy action, link presses routed
  to the app (http(s) opens the in-app browser preview tab, relative paths
  open in Files; anchors and other schemes ignored), image presses open the
  expanded attachment viewer, empty finished assistant messages render
  “(empty response)” (original TimelineAssistantRows text), and the
  meta row matches the original action set/order — Copy, “Fork from
  this response” (renamed from Fork thread; NSH fork semantics already
  clone up to the message), Undo (NSH addition, kept), Read aloud (now
  hidden while streaming), timestamp with a full-datetime tooltip. User
  rows: images are now clickable into the expanded viewer, long messages
  collapse past ~176px with Show full message/Show less (original
  CollapsibleUserMessageBody thresholds approximated by characters/lines),
  and Edit from here was added (reverts to just before the user message and
  restores its text/attachments as the draft, reusing undoTurn). Pending
  approvals are now the original card: warning-tone shield + kind title
  (Command/File change/File read/App permission approval), bordered detail
  box with the patterns, and right-aligned Decline / More approval options
  (Always allow this session) / Approve actions. Deviations: user message
  bodies stay plain text (original renders markdown with preserved breaks;
  NSH TextView has no soft-break preservation, so plain text keeps breaks),
  sr-only author headings and timestamp-tooltip format differ slightly,
  host-pressure/handed-off/terminal-count/last-error hover rows and the
  rich PR mini-list have no NSH data source, popout/guest-share/
  turn-into-project menu surfaces absent (from M04), draft-menu variant
  not applicable (see M04), tool-row detail panes stay plain mono text
  (origina’s kind-specific result renderers are M08 territory).
  Verified: nsh check clean; targeted markdown-link/approval/edit-from-here
  tests; full suite green (see test log).

  Composer (M06) — Attachment limits now follow contracts
  chatAttachment.ts: at most 100 files per message (UI note uses the
  composer plural text “You can attach up to 100 files per message.”
  and truncates), images capped at 10 MiB each (NSH skips instead of the
  web app’s downscale prep), total supported-image bytes capped at
  80 MiB with the contracts error text, other files at 50 MiB (picker and
  paste caps raised from the old uniform 20 MiB). Unsupported image MIME
  types (outside gif/jpeg/png/webp) are treated as files for limits and
  thumbnails. Prompt length: drafts over 120,000 trimmed characters show
  the original singular/plural validation line (locale-formatted numbers)
  and block sending. Suggestion menus: slash/skill/@mention now support
  ArrowUp/ArrowDown selection with accent highlight, Enter/Tab acceptance
  of the highlighted item (previously always the first match), and Escape
  dismissal until the draft changes; empty states render the original
  “No matching command.”, “No skills found. Try / to browse
  provider commands.” and “No matching files or folders.”
  Expanded image viewer is now a gallery over the source list: Previous/
  Next media buttons (disabled at the ends), “Close image preview”
  aria/tooltip, Escape closes, timeline and markdown images open it too
  (previously only composer-strip thumbs). Deviations: no image
  downscale prep, no zoom/pan or draw-on-image annotation (NSH Image has
  no zoom/canvas surface), no video/snapshot/accessibility preview modes,
  @mentions insert plain “@path ” text (no rich file chips in the
  plain composer), mention search stays a local filename filter (original
  searches the server workspace with loading states), slash-menu server
  search/PR matching absent.
  Verified: nsh check clean; targeted limits/length/menu/gallery tests;
  full suite green (see test log).

  Model picker (M07) — Keyboard navigation: the list now tracks a
  highlighted row (initialised to the selected model, reset on query/rail
  changes), ArrowUp/ArrowDown move it (keymap binds registered while the
  picker is mounted; the headless harness dispatches arrow keys to keymap
  handlers asynchronously, so the suite covers Enter-selection and the
  highlight is verified by screenshot), Enter (search submit) selects the
  highlighted row without closing (original handleModelSelect semantics),
  Escape closes. Sub-provider sections: on the OpenCode rail (not
  searching) models are grouped by sub-provider under collapsible headers
  (name + “{n} model(s)” + chevron; only the selected model’s
  section starts expanded, matching the original initial state); jump
  labels count visible rows only. Rows: display name strips a trailing
  sub-provider suffix when the badge shows it (original
  formatRowModelName), accessible name appends “, {provider}”,
  favorite aria/tooltip are the original “Add/Remove from favorites”.
  Traits: ModelSelection gained an options record (persisted via model
  prefs); when the selected model is a custom model with descriptors, the
  picker footer effort bar keeps the effort-like select axis and a new
  Traits button (sliders icon, label = joined current trait labels with
  “{label} On/Off” for booleans) opens radio groups for the
  remaining select descriptors and On/Off groups for booleans, writing
  into selection.options. Deviations: built-in catalog models expose only
  the effort axis in NSH (server option descriptors are not retained by
  the catalog parse, so no traits button for built-ins); settings-page
  model rows remain effort-only selects (their traits surface is M18/M21
  territory); section headers are mouse-operated only (keyboard highlight
  moves between models, not headers); provider prev/next commands have
  no default bindings in the original either, so none are bound; legacy
  model sections and New/Unavailable badges need catalog flags NSH does
  not carry; options are stored and picker-managed but transport mapping
  beyond the effort axis is not wired.
  Verified: nsh check clean; targeted keyboard/filter/grouping/traits
  tests; full suite green (see test log).

  Details card (M09) — Density: ported resolveThreadDetailsCardDensity
  verbatim; the card measures its content height via onLayout (full and
  compact renderings recorded separately, keyed by the visible-item set
  like the original contentKey) and drops full-only blocks as height
  shrinks: environment, servers, automations and relationships are
  full-only; open-in and repositories hide at essential. Sections now
  follow ThreadDetailsPanel/Blocks grouping: Workspace (environment,
  open-in, scripts), Version Control (branch, git actions, changes),
  then Automations, Context and Machine load as their own sections,
  with dividers only after a section that renders (the Version Control
  divider follows the original rule: only at full density). Placement
  threshold re-checked: card width is 17.5rem scaled by the interface
  size (280px at 16), resolveThreadDetailsCardMode gained the width
  parameter, and the 1012px/184px boundaries at the default size still
  pass the existing unit test.
  Field-by-field: Environment is now the panel RunContext row —
  “Current checkout” / “Current worktree” / “New worktree” labels
  (BranchToolbar.logic), folder/folder-git-2 icons, locked static row
  with “Run context: {label}” aria and the path as tooltip once the
  thread has messages (the composer rule), otherwise a Workspace menu
  switching envMode; the previous machine-name row is gone (NSH is
  local-machine only, no environment picker). Open-in is the panel
  split row: “Open in {preferred}” primary (opens via open -a) plus a
  “Choose editor” chevron menu over the detected editors
  (EDITOR_DEFINITIONS ports contracts EDITORS ids/labels/commands;
  probeAvailableEditors checks CLI names and /Applications bundles —
  its printf quoting bug from the abandoned edit is fixed); the
  preferred editor persists (LAST_EDITOR_STORAGE_KEY, original
  “last-editor” semantics: stored id if available else first EDITORS
  entry). Scripts keep the NSH action rows (run aria “Run {name}”) —
  no primary-script split or t3.json import surface yet. Branch row is
  now a plain label (“(detached HEAD)” when empty) — no checkout
  picker in the card; PR rows and the collapse toggle stay. Changes
  totals now read “vs HEAD” data correctly as “Uncommitted” (the old
  hardcoded “vs origin/main” did not match the git-diff-HEAD totals),
  with formatDiffCount grouping and the
  “{additions} additions, {deletions} deletions” group aria.
  Automations block implemented from real data: tasks bound to the
  thread (threadId), heading with the “Manage scheduled tasks”
  settings-2 action, per-row status dot (never/running/succeeded/
  failed), schedule line via describeSchedule +
  “· next {relative}” / “· paused”, Edit (aria “Edit {title}”),
  Run now (aria, disabled while running), and the enable Switch
  (aria Pause/Resume {title}). Context block implemented:
  ThreadDetailsContext row with bar/tone (80% warning, 90% error),
  “{used} / {max}” value via the ported formatContextWindowTokens,
  typed aria (“Context: {used}% used”), and the multi-line tooltip
  (used/max, input+cached, output); usedTokens is the OpenCode last
  usage sum (input+output+cache read/write), maxTokens from the
  catalog limit.context (parseProviderCatalog now retains it), and
  lastUsage is persisted on the thread so the row survives restarts.
  Machine load implemented as a macOS shell probe (top CPU idle,
  sysctl hw.memsize/hw.ncpu, vm_stat available pages, df -k /) with a
  pure parser (parseMachineLoadOutput), sampled when the block is
  shown; rows are CPU/Memory/Disk UsageRows with the ported
  formatBytes, no pressure tones. Empty card (nothing renders) now
  shows the original “Choose what to show” button opening the
  ThreadDetailsItemsMenuItems menu (Show in thread details checkboxes
  wired to the same setThreadDetailsItem store as Settings, Reset to
  default).
  Deviations: blocks cannot be reordered (no drag grips or
  threadDetailsOrder storage; fixed original default order);
  repositories block renders nothing (no tracked-folder/task-folder
  data model); servers block renders nothing (BrowserPanel port probe
  is machine-wide, not per-thread discovered ports); relationships
  block absent (no parent/child/side-chat linkage fields on Thread);
  tasks block absent (no retained todowrite plan); usage-limits block
  absent (NSH has no provider limit-window snapshots); context row has
  no auto-compact threshold tick (no threshold source) and its
  usedTokens is the last-turn OpenCode usage rather than a provider
  context snapshot; open-in is macOS-local only (no SSH/remote editor
  routing, no brand editor icons, no editor.openFavorite shortcut
  label); branch selector/checkout absent; card right-click items
  menu absent (empty-state menu only); machine-load sampling is
  one-shot per open instead of live polling, and pressure tones are
  not computed; density measurement counts list heights toward the
  full height (the original excludes its scrollable lists), so tall
  automation lists can drop density earlier; preview-miniplayer
  overlap avoidance for the inline card is not implemented (M22).
  Verified: nsh check clean; new tests for density/width/formatters,
  machine-load parsing, preferred-editor flow, environment lock and
  switch, automations toggle/run, context rendering, and the
  empty-card items menu; macOS screenshot shows the full card with
  real machine-load values.

  Diff panel (M08) — Header rebuilt to the original ThreadDetailsPanel
  sibling DiffPanel header: scope menu (Changes = branch-range vs the
  merge-base with the default branch, Uncommitted = working tree vs
  HEAD; Latest turn shipped disabled — no turn-diff data in NSH),
  full-change totals (formatDiffCount grouping) that stay complete
  when the preview is truncated, Refresh diff (rotate-cw; reloads the
  git diff result and clears the branch cache), Expand/Collapse all
  files (chevrons-up-down/down-up, driven by the DiffView ref files()
  list and onFileToggle state), Diff layout segmented toggle writing
  through to the persisted general diffLayout setting (stacked/split;
  NSH unified maps to the original stacked), word-wrap toggle (local
  override over the appearance setting, original override semantics),
  whitespace toggle (local override over the settings default, which
  is ignore=true in both), Hide test files toggle (only when test
  files are present, with the “Show {n} hidden test file(s)” tooltip
  and the all-hidden empty state with its Show test files button),
  and the Show/Hide file tree toggle (persisted to
  t1code-nsh.diff-file-tree-open.v1, original default off).
  Data layer (src/workspace.ts): loadGitDiffResult/loadBranchDiffResult
  return patch + truncated flag + full +/- totals; the local loaders
  now include untracked files (git ls-files --others +
  diff --no-index per file, capped at 50) which git diff HEAD alone
  missed; the remote variants run the same inclusion over ssh
  (buildRemoteDiffCommandWithUntracked / buildRemoteBranchDiffCommand;
  the original buildRemoteDiffCommand is unchanged). When the 20k-char
  preview cap cuts the patch, the panel shows the verbatim
  “This preview exceeds the size limit…” notice while header totals
  still count every change. Pure helpers ported: parsePatchFiles
  (per-file path/status/oldPath/counts from diff headers, including
  rename/copy and /dev/null added/deleted), splitPatchSections,
  filterPatchTestFiles (display-only filtering; a selected test file
  stays visible, per the original isFileShown), and
  classifyChangedFile/isTestChangedFile verbatim from
  packages/shared changedFileKind.ts (generated/mocks/tests/docs
  buckets). File tree: right-side pane like the original
  (Files header + shown count + Collapse/Expand all folders over
  directory groups), rows show Pierre-style status letters
  (A green / M amber / D red / R+C blue), basename, and per-file
  +/- counts; clicking scrolls the DiffView to the file
  (scrollToFile) and marks it selected. Per-file headers are custom
  (renderFileHeader): collapse toggle with Expand/Collapse {path}
  aria and Expand/Collapse diff tooltips, status letter, path,
  counts, and the Copy file path button (copies the workspace-joined
  path, check feedback). Empty states follow the original: clean
  selection → “No net changes in this selection.”, unparseable/empty
  branch load → “No patch available for this selection.”, branch
  scope loading → “Loading changes...”. Files tab linkage: the
  preview header gained Copy contents (with Copied feedback) and an
  Open in {preferred editor} button (preferred editor from M09,
  opens the absolute path). Timeline tool rows: expanded outputs that
  carry a unified patch (diff --git header, fenced diff block, or a
  bare hunk) now render through DiffView instead of plain text.
  Syntax highlighting comes from NSH DiffView itself (per-file
  language from the patch), verified by macOS screenshot on the real
  repo diff (11k-line truncated preview, totals, notice, tree).
  Deviations: no per-file lazy loading or paging (the 20k cap cuts
  the whole patch, so the tree/header counts cover only the shown
  prefix); no Latest turn / Turn submenu / Commits submenu and no
  commit-sha display; no comparison-target (base ref) picker or
  Remote only toggle — Changes always targets the merge-base with
  the origin default branch; no multi-repository selector (single
  project repo); the file tree is a fixed-width grouped list, not a
  resizable Pierre tree (no resize handle, no per-folder persistence,
  folders are single-level groups by full directory path); no
  sticky-header intersection lazy-load and no too-large-file
  info/retry affordance; icon substitutes where the extracted Lucide
  set lacks the glyph (square-split-horizontal/vertical for
  Rows3/Columns2, text-search for TextWrap, minus for Pilcrow,
  flask-conical for FlaskConicalOff, rotate-cw for RefreshCw);
  untracked remote inclusion breaks on filenames with newlines;
  tool-call diffs are detected from output text only (no recorded
  diffStr/changes metadata, raw added/deleted file contents are not
  synthesized into patches, and the diff comment/annotation surface
  is not wired); Files preview still has no in-place editing
  (original CodeMirror editing/save flow absent) and no word-wrap
  toggle of its own.
  Verified: nsh check clean; new tests for patch parsing/classification/
  filtering, the full panel interaction sequence (scope, layout
  persistence, wrap/whitespace toggles, tree select, collapse-all,
  copy path, refresh, scope switch), Files preview actions, and
  timeline tool-diff rendering; macOS screenshot of the panel on the
  real repo diff.

  Terminals (M22) — The broker is now a daemon, mirroring the
  original server-owned PTY sessions: pty-broker.py gained
  serve/attach/kill modes. The daemon owns the shell on a real PTY
  (controlling tty, winsize), serves it over a unix socket in the app
  data dir, keeps a 512KB scrollback ring (the original
  DEFAULT_MAX_TERMINAL_BUFFER_BYTES) replayed to each new attach
  client, and handles the existing RS RESIZE control line plus a new
  RS KILL line; short-lived commands that exit before the first
  client attaches keep their output and exit code until a client
  arrives (EXIT control line carries the code to the pane's
  “[shell exited code N]” notice). Panes now spawn the attach client,
  so unmounting a pane (tab switch, thread switch, drawer close)
  only detaches — the shell keeps running and reattach replays
  scrollback; sessions also survive app restarts (sockets live in the
  data dir; a stale socket is rebound by the next serve).
  Session identity is stable: drawer panes use
  drawer:{threadId}:{paneId}, the right-panel tab uses
  panel:{cwd}|{envId}, project-action runs use action:{runId} (the
  actionRun record gained an id). Socket filenames are a 16-hex
  dual-hash of the key (sun_path limits). Toolbar Restart and Close
  now terminate the session (KILL + detach) instead of just killing
  the client; closing a drawer tab or the panel Terminal tab ends
  its session via killTerminalSession (fire-and-forget broker kill
  mode), still behind the existing confirmTerminalClose dialog.
  Drawer alignment: pane ids now use the original term-{n} scheme
  (nextTerminalId ported from terminalLabels.ts, first pane term-1 =
  DEFAULT_TERMINAL_ID), tab labels come from the ported
  getTerminalLabel (“Terminal {n}”, falling back to the raw id),
  a tab strip above the panes shows each terminal with its label,
  active highlight, click-to-activate, and a per-tab Close
  {label} button (confirm-gated like the toolbar close); the
  terminal accessibility label is the session label. Per-thread
  pane state (ids/active/orientation) is persisted in Storage
  (t1code-nsh.terminal-panes.v1, validated by parseTerminalPanes)
  and restored on launch, so labels and sessions line up across
  restarts. The right-panel terminal tab gained SSH environment
  launching (terminalEnv prop from App ), joining the drawer’s
  existing ssh -tt broker exec (winsize drives remote window
  change). Resize sync is unchanged in mechanism (pane onResize ->
  RS RESIZE line -> daemon winsize ioctl) and now also applies to
  reattached sessions.
  Deviations: no Find in terminal (NSH TerminalRef exposes no
  search/highlight API; the original FindBar needs xterm search);
  no multi-group drawer (NSH keeps the single group with split
  orientation + tabs; original multiple ThreadTerminalGroups with
  per-group tab strips absent); split/new/close shortcut labels are
  not rendered in tab aria (only mod+j toggle is bound in NSH;
  original keybindings for split/new/close/cycle are not bound);
  tab labels are static “Terminal {n}” (no running-process name from
  a server summary — NSH has no session metadata feed); panel-tab
  sessions key by cwd+environment, so two threads in the same
  checkout share one panel terminal (original sessions are
  per-thread); daemonized sessions are not swept on app exit (an
  orphaned daemon keeps its shell until killed via the pane close
  paths or manually; socket files are reclaimed on rebind); pane
  splits are equal fractions without per-pane resize handles
  (drawer height drag only); the pipe-shell fallback (web/headless)
  is unchanged and non-persistent by nature.
  Verified: broker protocol exercised directly (echo exit code,
  interactive persistence across client kills, scrollback replay on
  reattach, kill ends the session and the socket, fresh attach
  after kill); nsh check clean; new tests for terminalNumber/
  nextTerminalId/labels, pane-state parsing, session keys and socket
  names, and the drawer tab add/close/persist flow; macOS screenshot
  shows two real shells (daemon-backed) in the drawer with
  Terminal 1/2 tabs after a close/reopen cycle.

  Browser (M23) — URL rules aligned to packages/shared preview.ts:
  normalizeBrowserInput now handles protocol-relative //host,
  *.localhost/0.0.0.0/[::1] loopback hosts over http (original
  LOOPBACK_PREFIX_PATTERN + endsWith .localhost), bare host:port,
  and rejects non-web schemes (about:/data:/chrome:...) instead of
  falling through to search; file-path handling and the settings
  search template stay NSH additions on top. Local server discovery
  replaced the fixed DEV_PORTS fetch probe with a real scanner
  (probeLocalServers in agent.ts): lsof -iTCP -sTCP:LISTEN -F pcn
  parsed by parseLsofListenOutput (loopback/wildcard tokens from the
  original LSOF_LOCAL_HOST_TOKENS, deduped by port with
  loopback-specific binds winning), then HTTP confirmation per port
  via curl through the login shell (NSH fetch is
  capability-scoped to declared hosts and cannot confirm arbitrary
  loopback ports — discovered in the macOS test host); a 16-candidate
  cap sorted by port, with the old DEV_PORTS fetch probe kept only as
  fallback when the scan finds nothing. The empty-state server list
  now matches PreviewLocalServerCard: process name (or “Listening”)
  as title and host:port as description, opening
  http://{host}:{port}/ on click; for SSH-environment threads the
  probe is skipped entirely (local listeners would be the wrong
  machine). Chrome row: added the original “Open in system browser”
  button after the URL input; the element picker button now carries
  the original annotate labels (“Annotate preview” /
  “Cancel annotation”, tooltips “Annotate elements, regions, and
  drawings” / “Cancel annotation (Esc)”) over the existing picker
  behavior. Preview menu restructured to the original order/items:
  Find on page, Hard reload, Open separate preview window,
  Show/Hide device toolbar, Appearance (cycle), Zoom in/out/Reset
  (flat items), Clear cookies and Clear cache as separate items
  (JS-injected approximations); the NSH-only Copy URL, Open in
  external browser, and combined Clear browsing data items were
  removed. Device toolbar: added the “Dimensions” caption, fixed
  the preset Select aria to “Browser device preset” (it previously
  read “Show device toolbar”), localized the literal
  Viewport width/height labels, added the aspect-ratio lock toggle
  (link icon; commitCustomDimensions preserves the locked ratio on
  custom-dimension edits, rotation recomputes it), renamed Rotate
  to “Rotate viewport”, removed the NSH-only zoom cluster (zoom
  lives in the menu + ZoomIndicator, as in the original), and made
  Close (“Close device toolbar”) stop resetting the viewport preset
  to Responsive. Mini player aligned to previewMiniPlayerLayout:
  default box 320x320 (PREVIEW_MINI_PLAYER_DEFAULT_BOX), edge gaps
  12, bottom-left anchored at the left edge; the header is now
  draggable (responder drag offsets on top of the corner anchor,
  replacing nothing — the NSH Move corner cycle button stays as an
  addition); aria labels match the original (“Open preview in
  right panel”, “Close floating preview”); pop-out still opens the
  separate native Window and docks back via Open in panel.
  Deviations: the browser import wizard is not ported — it needs the
  desktop bridge/full-disk-access + keychain cookie-store reads and
  server browser profiles (none exist in NSH; capabilities do not
  grant other browsers’ profile directories); no screenshot or
  video recording button (NSH WebViewRef has no capture API);
  no Open DevTools menu item (no WebView devtools API); Appearance
  and Zoom are flat cycling/menu items instead of submenus; mini
  player has no free resize (fixed compact/expanded sizes, min-size
  240x150 not enforced), no obstacle avoidance against the composer
  or details card (fixed anchor offsets instead), and no drag
  across corners (offset from the anchor only); pop-out state is
  not tracked (the separate-window item does not toggle to Close);
  discovered servers are machine-wide scans, not per-thread
  terminal/agent-attributed ports (no origin/process-owner thread
  attribution, no configured-URL merge from project settings);
  remote-environment previews still load loopback URLs locally (no
  preview tunnel/gateway — the empty-state server probe is merely
  suppressed for SSH threads); annotation remains element-pick to
  clipboard/composer text (no region/drawing annotations, no
  annotation attachments).
  Verified: nsh check clean; new tests for URL normalization
  (loopback subdomains, protocol-relative, scheme rejection, search
  template, file paths), lsof parsing, chrome system-browser button
  and menu clear items, and the aspect-ratio lock math (390x844 ->
  780x1688); macOS screenshot of the empty state listing real
  machine listeners (process names + host:port) via the lsof scan.

  Provider auth flows (M19) — The original flow is server-driven
  (providerAuthState phases idle/starting/waiting/verifying/
  succeeded/failed/cancelled with browser/deviceCode/terminal/
  credentials interactions pushed to ProviderAuthenticationSection);
  NSH has no auth server, so the Account row in the Providers page
  was restructured around the flows NSH can actually run, reusing
  its probe + terminal machinery:
  - accountKindFor (pure, exported) classifies an instance as
    signedIn (probe authenticated), terminal (codex/claude CLI login
    command exists and binary probed), credentials (antigravity with
    gemini-api-key/agent-platform authMethod), acp (antigravity OAuth
    or acpRegistry with a probed binary), or none. Cursor is
    explicitly none: NSH has no cursor transport (the original flow
    drives the Cursor SDK login and creates an SDK API key), so its
    CURSOR_API_KEY env field remains the only path, as before.
  - Descriptions follow the original copy table subset: signed-in
    shows “Signed in as {email}” with the redacted-until-click email
    (redactedPlaceholder port already in persistence; toggle aria
    “Toggle account email visibility”, reveal/hide tooltips;
    claude auth-status JSON now captures emailAddress/email into
    ProviderProbe.email, persisted via CachedProviderProbe.email —
    codex status reports no email, so codex shows plain
    “Signed in.”), credentials shows “Connect on {machine} to load
    models.”, otherwise “Sign in on {machine}.” (machineName signal,
    the NSH equivalent of the original environment label).
  - Controls: signed-in terminal drivers get Change account
    (reopens the login terminal) and Sign out (inline confirm row
    with the original warning copy; AlertDialog.show does not render
    in the headless test host and NSH settings dialogs otherwise use
    inline confirms — deviation), running the real CLI logout
    (codex logout / claude auth logout via providerLogoutArgs +
    runProviderLogout through the login shell) then re-probing.
    Credentials Connect re-probes after the live-saved API key field
    (the NSH runtime field below the row is the credential store).
    ACP/antigravity-OAuth Sign in runs acpAuthenticateOnce: a
    throwaway ACP session (ensureAcpSession) whose initialize
    authMethods are now retained on the session, explicitly
    authenticating the chosen/first agent-or-env_var method, then
    disposing the session and re-probing; the outcome message shows
    in the row description (authNotes keyed by instance).
  - The sign-in terminal modal gained a stable broker session key
    (auth:{instanceId}, so reopening reattaches the same login
    shell), a session label, a Cancel sign-in button that KILLs the
    broker session (vs Close/X which only detaches), and re-probes
    the instance on close so the Account row reflects the result.
  Deviations: no server auth state machine — phases
  starting/verifying/failed/cancelled and their status copy are not
  tracked (the terminal modal is the flow; failure surfaces as the
  probe staying unauthenticated); no Sign-in method Select (ACP
  method choice is automatic first agent/env_var method; multiple
  advertised methods are not listed); browser and deviceCode ACP
  interactions are not driven (only agent/env_var authenticate is
  attempted; a browser-method agent will fail the authenticate call
  and the error text shows in the row); no paste-the-code/callback
  URL form (claude/codex terminal flows complete in the terminal
  itself); no Open browser/Copy sign-in link buttons (no
  authorizationUrl source in NSH flows); sign-out does not stop
  running threads (original server logout does) and uses an inline
  confirm instead of the desktop dialog; signed-in email exists
  only for claude (codex status has no email); cursor sign-in is
  absent entirely (no NSH cursor transport).
  Verified: nsh check clean; new tests for accountKindFor gating
  (terminal/signedIn/credentials/acp/none incl. cursor exclusion),
  providerLogoutArgs, the signed-in email reveal + sign-out confirm
  cancel flow, and the sign-in modal Cancel path; macOS screenshot
  of the Codex Account row (redacted email, Sign out + Change
  account) on a seeded authenticated probe.

  Probes & maintenance (M18) — Compatibility advisory is NOT always
  empty in the original: apps/server ships bundled policies in
  model-manifest.json (compatibility array: codex/claudeAgent/cursor/
  opencode/antigravity/kiro/pi/muse/fx ranges keyed by T3 version)
  and applies them server-side (providerCompatibility.ts), with a
  remote manifest refresh on top. NSH now bundles the same policies
  verbatim (BUNDLED_COMPATIBILITY_POLICIES) and ports
  resolveProviderCompatibility + satisfiesSemverRange (shared
  semver.ts comparator logic incl. ^ ranges) + the Homebrew
  stale-metadata suffix (latestVersionStatus and the
  “brew update && …” message when the detected update command is a
  brew upgrade and both current and latest rate unsupported/broken).
  Matching uses NSH app version 1.0.0 for t3CodeRange (satisfies the
  newest policy rows; deviation: NSH has no remote manifest fetch,
  so policies never evolve past the bundled copy). The advisory now
  drives providerVersionAdvisory presentation first (original
  precedence): graceful/unsupported/broken versions show
  Limited support / Unsupported version / Known broken version with
  the policy message (or “Use {recommendation} for full support.”),
  latest-incompatible suppresses the plain Update-available path,
  and the existing behind-latest logic follows. Broken versions also
  refuse new turns: App send() checks the selected provider's
  advisory and surfaces brokenVersionDetail (“{name} {version} does
  not work with this T3 Code release. Update {name} to {target},
  then retry.”) via agentNote instead of starting the turn (queued
  follow-ups to a running turn unaffected, mirroring session-open
  refusal).
  Install-method detection ported path-based from
  maintenanceResolver.ts: mise installs/shims/command-wrappers
  (manual-only when the driver's mise upgrade is disabled — opencode
  v1, whose mise tool would cross generations), Nix store (manual),
  native self-update gates (opencode curl installer path
  ~/.opencode/bin with HOME redirected to the install home; claude
  native launcher paths; codex standalone-home path with CODEX_HOME
  set to the owning home), then vite-plus (vp i -g), bun (BUN_INSTALL
  derived from the bin path), pnpm, yarn, volta (image-packages path),
  npm-global proven by lib/node_modules prefix (npm install -g
  --prefix … --allow-scripts=…), and Homebrew kegs (brew upgrade /
  --cask; fx only for the fx-agent formula, otherwise manual) —
  resolution order mise → nix → native → package managers → npm →
  homebrew → fallback (manual when the driver requires a native path
  or the binary lives under node_modules, else native). Per-driver
  definitions: opencode (opencode-ai / @opencode/cli by generation,
  upgrade --method curl), claudeAgent (@anthropic-ai/claude-code,
  update), codex (@openai/codex, update), pi
  (@earendil-works/pi-coding-agent, update --self), fx (native
  upgrade, brew fx-agent special case). updateProviderCli now probes
  the binary, detects the method from its path, and runs the
  detected command (manager names resolved through the login shell
  PATH); manual-only installs run nothing and report failure.
  Probe environment gained MISE_OFFLINE=1 (original
  providerProbeEnvironment) so mise shims never download during
  status probes.
  Deviations: detection uses only the probed command path — no
  realpath/shim following, no mise ls/which ownership verification
  (mise-upgrade eligibility is path-shape only), no wrapper-script
  reading (mise exec wrappers, pi bun-binary release detection, muse
  launcher sync update), no MacPorts detection, no brew prefix
  confirmation via brew --prefix, no pnpm --allow-build version gate
  (pnpm ≥10.4 flag omitted), manager executables resolved via login
  shell PATH instead of absolute resolved paths, no remote manifest
  refresh for compatibility policies, no managed (T3-installed)
  install source tracking (ProviderInstallState managed/local and
  targeted-version installs are not modeled; NSH installs stay the
  curl/npm terminal flows from the Install rows), no compatibility
  banner in chat (the refusal note at send time is the surface), and
  latest-version lookups remain the existing four-driver registry/
  channel probes (brew info / npm outdated / mise latest lookups
  from the resolver are not ported, so brew- and mise-managed
  installs may show behind-latest from the npm registry answer
  instead of their manager's answer).
  Verified: nsh check clean; new tests for semver ranges, policy
  resolution across drivers (incl. cursor date pattern, muse
  revision pattern, antigravity patterns), the Homebrew stale-
  metadata suffix, brokenVersionDetail, install-method detection
  (native opencode/codex homes, mise manual gate, npm prefix proof,
  bun BUN_INSTALL, pnpm, brew cask/formula incl. fx-agent gate, nix
  manual), and the broken-version send refusal; macOS screenshot of
  the Known broken version advisory on a seeded codex 0.140.0 probe.

  Transports (M20) — Audit outcome per driver against the original
  packages, then three steering implementations landed:
  - Pi (provider-pi rpc): set_model + set_thinking_level from the
    composer effort already existed; missing were mid-turn steering
    and extension UI. steerPi now sends the prompt record with
    streamingBehavior "steer" (original PiAdapter.steerTurn shape:
    prompt + streamingBehavior steer, fire-and-forget under the
    session permit) reusing the extracted piPromptPayload builder
    (message + base64 images, text files inlined). extension_ui_request
    is handled in the prompt listener: confirm maps onto the standard
    permission flow (extension_ui_response {confirmed} via a new
    piPermPending resolver wired into replyPermission under the
    "pi:" session prefix); input/select/editor are answered
    {cancelled: true} (NSH StreamHandlers has no user-input surface —
    deviation); notify/setStatus/setWidget/setTitle are ignored
    (original emits system notices/setStatus state — deviation); no
    expiry handling for timed extension requests.
  - Codex app-server (effect-codex-app-server protocol): the session
    now tracks activeTurnId (captured from turn/start result and
    turn/started notifications, cleared on settle) and steerCodex
    issues turn/steer {threadId, expectedTurnId, input} with the
    shared buildCodexInput builder (text + image items, file
    attachments inlined as text, as in turn/start). Approvals,
    compact (thread/compact/start), model/effort on turn/start and
    stop (turn/interrupt) already matched the original shapes.
  - Claude stream-json: steerClaude writes a user record to the
    long-lived stdin mid-turn via the extracted buildClaudeContent
    builder (the CLI queues it into the active turn); control_request
    can_use_tool approvals, --resume from the persisted session id,
    --effort/--model spawn flags and interrupt-on-stop already
    matched. ACP (provider-acp): session/new + set_model/set_config_
    option + permission reverse requests already matched; fs/terminal
    client capabilities stay false (original AcpSessionRuntime also
    defaults fs read/write false and terminal false — only specific
    flavors such as copilot enable a client filesystem, deviation);
    ACP has no steer primitive, so App keeps the queued-chip path for
    ACP provider ids. OpenCode v1/v2: v2 true steer already existed
    (steerOpenCode delivery:"steer" + sighting); v1 keeps the legacy
    concurrent-loop steer (a second prompt loop on the same session;
    original v1 adapter steers through the same prompt_async queue —
    deviation: NSH may double-render overlapping polling windows in
    rare races). App send() now dispatches true steer for pi/codex/
    claudeAgent (user row lands immediately, steer transport invoked,
    failure removes the row and falls back to a queued chip — the v2
    pattern generalized), ACP queues, replay/v1 keep legacy loops.
  Positioning verified: cursor has no NSH transport (original drives
  the Cursor SDK login/session APIs; NSH cursor models can only arrive
  through another backend such as OpenCode sub-providers), grok is
  the cursor driver under the Grok Build name in the original
  (provider-cursor), muse uses the proprietary MSP SDK protocol
  (@muse-code/sdk spawnMspConnection) which NSH does not implement —
  muse turns fall through to the OpenCode transport and fail visibly
  as unavailable rather than silently (deviation).
  Verified: nsh check clean; new pure tests for the three payload
  builders (pi/codex/claude shapes incl. image items and inlined
  files); existing queue-mode and v2-steer suites green; full suite
  green. No macOS screenshot this round (steering is protocol-level;
  the dev machine has no pi/codex/claude auth session to drive a live
  steer against — recorded here instead of faking one).

  Catalog & selection (M21) — Audit against shared/model.ts,
  web modelSelection.ts/providerModels.ts/modelOrdering.ts and
  contracts model.ts, then four alignment fixes:
  - Alias-aware resolution ported: normalizeModelSlug (trim +
    MODEL_SLUG_ALIASES_BY_PROVIDER codex/cursor maps verbatim) and
    resolveSelectableModelId (exact slug -> case-insensitive name ->
    case-insensitive alias -> alias-normalized slug), exported from
    agent.ts. The picker now resolves the stored selection through
    it for both initial highlight and row selected state, so a stored
    "gpt-5-codex" highlights/selects the gpt-5.4 row as the original
    draft resolution does. (Send paths already passed the stored
    slug through untouched, matching resolveEffectiveDefaultModel-
    Selection's preserve-unavailable behavior for started threads.)
  - Picker model list rules aligned to getAppModelOptionsForInstance:
    custom models are exempt from the hidden-models filter (original
    applyInstanceModelPreferences keeps isCustom rows visible) while
    builtins still honor hiddenModels; customs are normalized
    (slug length cap 256, skip built-in collisions and duplicates —
    previously NSH could double-list a custom that the catalog also
    carried); rows are stable-sorted by the instance modelOrder
    preference (sortModelsByOrder port; favorites remain the separate
    rail as before).
  - Unavailable selection preservation: for runtime-catalog drivers
    (codex/opencode/antigravity/cursor/pi/acpRegistry) a stored
    selection whose slug is missing from the catalog (and not hidden
    and not a runtime default alias such as antigravity-default/
    acpRegistry "default") is appended as its own picker row
    (appendUnavailableDynamicModelSelection port), so the current
    model stays visible instead of silently falling back.
  - Default fallback chain ported: getDefaultServerModelSlug
    implements getDefaultServerModel's tail (first catalog model ->
    DEFAULT_MODEL_BY_PROVIDER -> DEFAULT_MODEL gpt-6.3-astra; the
    isDefault-flag rung has no NSH catalog equivalent) and the picker
    uses it to init the highlight when no stored selection exists.
    CODEX_STATIC_MODELS updated to the original preferred fallback
    order (gpt-6.3-astra, gpt-6-astra, gpt-5.6-sol, gpt-5.6-terra,
    gpt-5.4). Composer modelSelection prop now resolves through the
    same chain the send path uses (per-thread prefs -> project
    defaults -> effective thread defaults by environment) instead of
    per-thread prefs only.
  Catalog sub-provider visibility was re-audited against
  isProviderInstancePickerVisible (entry.enabled) +
  deriveProviderInstanceEntries: catalogProviderVisible already
  mirrors it per driver (enabled instance gates the provider, OpenCode
  sub-providers ride the opencode instance, acp: ids ride their
  acpRegistry instance, replay stays as offline fallback only) — no
  change needed there. Effort sources re-audited: OpenCode variants,
  Pi thinkingLevelMap keys, Codex supportedReasoningEfforts and the
  static Claude alias list (CLAUDE_EFFORT_LEVELS low..max + default)
  match the original descriptor sources NSH can see; per-model
  effort caps from the Claude manifest (supportedEffortLevels per
  slug, settings-source clamping) are not ported — NSH claude models
  are family aliases, so caps were recorded as a deviation rather
  than faked per-alias.
  Deviations: no isDefault-flag rung in default resolution (NSH
  catalog parses carry no isDefault; server catalog.defaults still
  seeds the picker rail); no pickModelSelection option-retention
  semantics beyond the existing effort/options records (re-picking
  the same model keeps options in NSH only where the picker writes
  them back — effort bar/traits paths from M07); hidden custom models
  can still be hidden from the Settings models tab (tab behavior
  unchanged; only the picker exemption matches the original);
  text-generation model options filtering (supportsTextGeneration
  per-model exclusions) not applied in the picker (NSH text-gen
  resolution already defaults separately); remote-manifest catalog
  evolution (ModelManifest refresh replacing bundled models) not
  implemented — NSH catalogs come from the live serve/stdio probes.
  Verified: nsh check clean; new tests for alias/name resolution,
  slug normalization, default-model fallback chain, modelOrder
  sorting, runtime default aliases, and the unavailable-selection
  picker row; existing picker suites (keyboard, sections, traits,
  sub-provider badges) green in the full run. No macOS screenshot
  this round (picker visuals unchanged from M07's verified states;
  the unavailable-row case is covered by the headless picker test).

M24 环境/远程（peer links / 负载均衡 / PR 路由）：
  对照原版 packages/client-runtime/src/state/peerLinks.ts
  （peerLinkHealth/linkThroughRoutes，EXPIRY_WARNING_DAYS=5）、
  linkBatch.ts（linkBackOffer/linkBackBlockLabel）、
  load-balancing.ts（chooseLoadBalancedEnvironment）、
  apps/web/src/components/settings/environmentsMap.logic.ts
  （linkTroubleRank、fleetTwoWayLinks 双向边合并）与
  LinkedEnvironmentsSettings.tsx（对话框文案/续期提示），以及服务端
  apps/server/src/auth/EnvironmentAuth.ts MCP_CLIENT_SESSION_TTL=30 天
  （与 NSH PEER_LINK_EXPIRY_MS 一致，确认无需改值）。
  移植进 src/persistence.ts：linkThroughRoutes（full-access 且健康
  reachable 才成路由，首见优先，跳过源自身）、linkBackOffer
  （hidden/blocked/offered 四阻断枚举原样）、linkTroubleRank +
  worseLinkHealth（expired<failing<unreachable<expiring<fine）、
  chooseLoadBalancedEnvironment（新鲜窗 15s / 未来偏差 5s /
  cpu>=0.95 或可用内存<=5% 剔除，score=weight*cores*(1-cpu)*memAvail，
  alwaysOn 优先于分数）。src/SettingsView.tsx 接线：链接对话框机器
  菜单新增「{label} · via {via}」路由条目（选中显原版经由提示）、
  已链接目标显续期提示、link-back 开关改由 linkBackOffer 门控
  （blocked 显 linkBackBlockLabel 对应原文）；舰队图双向边健康改为
  worseLinkHealth 合并（同访问级别两向合并为一条线的既有逻辑不变）。
  PR 路由（general.pullRequestRouting）与摘要经核对已与原版一致，未改。
  偏差：路由可达性以存储记录健康（lastError/到期）近似原版实时探测；
  无 EnvironmentRoutesList 的账户级连接路由编辑/学习路由；peer 授权
  （pairing code 签发/校验）仍为本地记录模拟，无真实跨机凭据交换；
  远程目录/终端/serve/隧道与真实配对的真机回归需手动执行
  （headless 测试宿主不可 spawn）：SSH 环境打开目录与终端、
  远程 serve 启停与隧道端口、两台真实机器互链与反向链、过期链接
  重联续期。已验证：nsh check 干净；新增纯规则测试（路由过滤/
  首路由优先、link-back 全分支、troubleRank 序、负载均衡剔除条件与
  alwaysOn）与对话框 UI 测试（经由链接落盘、禁用目标阻断文案）；
  全量 172/172 通过；macOS 截图确认舰队图与链接区渲染无回归。

M26 文本生成接线 + 用量源（Wave G）：
  对照原版 apps/web/src/textGenerators.ts（TEXT_GENERATOR_PRESETS/
  textGeneratorDisplayName/textGeneratorBrand/nextTextGeneratorId/
  useTextGenerationTargets/textGeneratorSnapshot）、
  TextGeneratorsSettings.tsx（列表行、两步向导、TASKS 三任务、
  TextGenerationTaskPicker 的 follows/tested 状态）、
  apps/server/src/textGeneration/TextGenerators.ts（test 一次
  "Reply with OK." tiny 请求、haiku/mini 模型挑选仅服务端测试路径）与
  textGeneratorDrivers.ts（chat/completions 与 anthropic messages
  请求体、max_tokens 截断判定、空文本判定）、
  ThreadTitleRegenerationService（标题走 textGenerationModelSelection
  + threadTitleInstructions）。NSH 落地：agent.ts 新增
  buildTextGeneratorChatRequest/parseTextGeneratorCompletion 纯函数与
  runTextGenerator/testTextGeneratorModel/generateTextWithSelection
  （生成器直连端点，其余走既有 OpenCode 文本生成会话；密钥经 env 传
  curl 不进 argv）。App.tsx generationModelFor 链在 writerModel 后加
  textGenerationModel 一档（对齐原版 writer 缺省回落文本生成模型），
  commit/PR/分支名三处生成改走 generateTextWithSelection；标题生成
  （首轮自动命名与重生成）在选中启用生成器时异步走端点并拼入
  titleInstructions，失败回落本地派生标题。SettingsView：文本生成
  目标清单（textGenCatalog）= 目录提供方（同 id 被生成器替换）+
  启用生成器（模型经 listTextGeneratorModels 懒拉，缺失时保留已选模
  型行），Threads 文本生成模型、SourceControl 写作/评审指南选择器与
  firstSelection 改用该清单；向导第二步落地三任务行（各自 Follows
  状态、生成器专属 Test 按钮与 "{model} answered. It works." 回执、
  连接句改原版 Switch any of these 长句）。语音清理新增存储字段
  GeneralSettings.speechPostProcessingModel（原版
  speechPostProcessingModelSelection），NSH 无语音运行时仅存储。
  用量源对照 UsageProviderSettings.tsx / AddUsageLimitSourceDialog
  (.logic sourceIdFromUrl) / contracts providerUsageLimits.ts
  （HttpQuotaResponse v1、UsageLimitSourceAccount）与服务端
  usage/UsageLimitSources.ts + cliproxyApi.ts（管理接口
  v0/management/auth-files、api-call 透传、codex usage/credits、
  claude oauth/usage、grok billing）、provider-core usageLimits.ts
  与 codexUsageLimits.ts/claudeUsageLimits.ts 的窗口转换。NSH 落地：
  UsageSource 形态改 {kind: cliproxy|http, label?, url, key, enabled}
  （旧 relay/name 存储自动迁移），sourceIdFromUrl 原样移植，设置区
  按原版重建（Add hub/Add HTTP source、Hub URL/Endpoint URL、
  Management key/Bearer token (optional)、Label (optional)、原版
  canSave 校验禁用保存、行标题 label||url、CLI Proxy/HTTP quota
  source + Disabled 后缀、移除改行内确认原文案）；采集
  fetchUsageLimitSource 经 curl 拉取（HTTP 配额 v1 解析；hub 走
  auth-files + 逐账号 api-call 读 codex/claude/grok 窗口/重置额度/
  路由模型，账号级失败降级 unavailable probeFailed 行），快照展示于
  源行下（账号名 + 窗口百分比 + 重置额度数）。偏差：无用量轮询与
  重置额度兑换、无本地转录历史用量扫描（UsageService）、用量页/
  Composer 横幅/详情卡额度面未移植（快照仅 Providers 页）；向导第
  二步与 hub 采集依赖 spawn+真实端点，headless 不可达（纯函数与选择
  器保留行由测试覆盖，真实端点手动回归）；标题提示词为 NSH 短指令。
  已验证：nsh check 干净；新增测试（请求体/响应解析、选择器生成器行
  与保留行、usage 源迁移/sourceIdFromUrl/三转换器/配额解析/UI 添加
  与行内确认删除）；全量 174 例复跑确认（新增 speech 字段同步更新
  两处整形断言）。

M25 Bots 会话/记忆/预算（Wave G）：
  对照原版 apps/server/src/bots/botTemplates.ts（buildBotContextBlock/
  buildMentionedBotContextBlock/buildMentionedBotStubBlock/
  buildDelegatedBotContextBlock/buildConsolidationPrompt/botIconSvg/
  isDirectBotWorkspace、MENTIONED 4KiB 上限）、BotContextService.ts
  （prepareTurnContext/prepareMentionedBotsContext 的哈希缓存交付语义：
  未变不重发、提及降级 stub、每轮至多 5、失败回滚）、BotService.ts
  （metadata.memory 逐机器人预算、ensureHomeChat/consolidateMemory）、
  apps/web Bots UI（BotMemoryDrawer 字节徽章按 metadata 预算、
  BotContextChip 结构化提及）。NSH 落地：src/bots.ts 抽出共享的
  persona/memory 区块构建并补齐三构建器、botIconSvg（首字母+哈希背景
  色，writeBotFiles 改用）、isDirectBotWorkspace、botWorkspaceHash
  （原版哈希输入项同集）、findBotMentions（文本 @Title 解析：顺序、
  去重、同位最长标题优先）、planBotDelivery 纯计划器（直连上下文与
  提及块按哈希门控、提及未变 stub、至多 5）；BotRecord 新增
  maxSoulBytes/maxMemoryBytes（解析默认 8192、写入 .t3-bot.json、
  记忆抽屉徽章与上下文截断改用记录值）；App 发送主路径接入交付计划
  并在回合失败时回滚哈希（stdio 各传输共用同一 promptText，一处接入
  全覆盖）；ThreadView @ 菜单合并机器人条目（bot 图标、标题/slug 匹
  配、插入 @Title），App 传入 bots() 列表。偏差：提及为文本令牌非结构
  化 chips、无 delegate_task 工具与委托会话运行（委托构建器仅纯函数）、
  交付缓存不跨重启且不按原生会话/压缩计数分键、提及预算不接模型窗
  handoff 计算（budget_exceeded stub 不自动触发）、steering 续发不注
  入上下文。已验证：nsh check 干净；新增测试（四构建器文案与截断、
  图标首字母/字号、工作区判定、提及解析边界、交付计划去重/变更重发/
  5 上限、Composer @ 菜单插入令牌），既有 bots 纯函数与 UI 套件回归绿。

M17 命令面板（Wave G）：
  对照原版 apps/web/src/components/CommandPalette.logic.ts
  （buildRootGroups/filterCommandPaletteGroups/buildNestedSearchItems/
  RECENT_THREAD_LIMIT=12、占位符文案）、CommandPaletteResults.tsx
  （分组标签行、空状态双文案、高亮行渲染）、shortcuts/
  commandPaletteCommands.ts，以及 packages/shared/src/paletteSearch.ts
  （foldCharacter/foldInPlace/foldWords/foldSearchQuery 与
  scoreSearchTerms/rankSearchGroups 的质量分层、PALETTE_THREAD_LIMIT=20、
  PALETTE_MESSAGE_LIMIT=10）。NSH 落地：新增 src/paletteSearch.ts
  移植折叠四函数与分层评分（整名 100 / 短语词首整词 85 / 全词 70 /
  全词出现 65 / 词首前缀 60 / 词中短语 50 / 子序列 45，含双引号精确
  查询语义）与稳定排序；App 面板重建为分组列表——空查询 Actions +
  Recent Threads(12)，查询时 Actions/Threads(20)/Projects/Settings/
  In messages(10) 多源组按组内最高分排序（平局固定序），"> " 前缀仅
  操作组；线程项可按项目名命中（分数-5），消息项给原消息片段；行渲染
  图标+分段高亮+右侧提示，组头标签行，占位符与双空状态文案对齐原版，
  键盘上下环绕。项目项打开其最近线程或在该项目新建（newThread 项目
  参数化）。偏差：无 typo 容忍/近端加权/子菜单（动作子菜单、主题项、
  Suggestions 嵌套搜索）/文件与内容搜索覆盖层/拖拽定位；消息搜索仅
  短语包含无质量分级行。已验证：nsh check 干净；新增纯函数测试
  （折叠/各档分数/精确查询/排序与高亮范围）与 UI 测试（mod+k 打开、
  分组可见、查询过滤、> 仅操作、回车执行关闭）；macOS 截图确认分组、
  图标、高亮与提示渲染。

Wave G 尾项判定与落地（自动安顿 / 空闲压缩 / 更新动作 / 图片缩放）：
  自动安顿对照服务端 orchestration-v2/ThreadSettlementService.ts
  （isAutoSettlementCandidate 候选门、resolveAutoSettlementAt 不活跃
  分支与延后唤醒锚、pullRequestSettles 合并分支）：NSH 落地不活跃分支
  ——src/persistence.ts 新增 shouldAutoSettleThread/threadLastActivityMs
  纯判定（归档/settled 覆盖/置顶/autoSettleDisabled/运行中/排队/延后
  未到期为门，activity 取 createdAt 与末消息 createdAt、延后到期时间
  晚于两者时为锚，天数阈值取 sidebarAutoSettleAfterDays），App 在持久化
  加载完成（persistenceReady 后）扫描安顿过期线程，demo 种子不经此路；
  合并安顿因 NSH 线程不存 PR 快照不可达（hasPullRequest 恒 false，
  keepPullRequests 门保留待数据）。空闲压缩对照 IdleCompactionService/
  IdleCompaction.ts（仅 Claude、需 promptCacheExpiresAt 与 ≥100K token
  用量）：NSH 无缓存过期数据面，判定不可达，手动 /compact 已有。
  更新运行动作对照桌面 bridge.downloadUpdate：NSH 无应用内更新通道
  （nsh 工具链更新），提供方 CLI 更新已运行。展开图片缩放对照
  ZoomableImage（1..8x、点击切换、ctrl+wheel、拖拽、键盘 +/-/0）：NSH
  落地點擊切换 1x<->2x 与导航复位（Image onPress + 宽度百分比缩放，
  testID=expanded-image）；键盘裸键名绑定 enter/+/-//0 在 NSH keymap
  下使 ThreadView 挂载抛错，已移除（点击路径保留）；滚轮/捏合/平移/
  标注未移植。已验证：nsh check 干净；新增测试（安顿谓词全门、加载扫
  安顿落盘、图片点击缩放布局变化），并回归画廊导航测试。

M30 快捷键全表审计（Wave H）：
  对照原版 packages/shared/src/keybindings.ts DEFAULT_KEYBINDINGS
  全表与 KeybindingsSettings.logic.ts COMMAND_LABELS，逐条映射 NSH
  keymap 绑定（App/ThreadView/ModelPicker/SettingsView）。新增绑定：
  mod+shift+b（toggleDetails）、mod+alt+b（setColumnOpen）、mod+t
  （openRightTab terminal）、mod+n/mod+shift+o（newThread）、
  mod+shift+[/]（cycleThreadByKey 环绕切线程）、mod+shift+s
  （setThreadSettled）、mod+shift+p（togglePinThread）、mod+z（末条
  用户消息 undoTurn，运行中跳过）、mod+o（preferredEditorDef +
  openInEditor）、mod+alt+shift+a（外观 system→light→dark 循环，
  对齐 APPEARANCE_OPTIONS 顺序）、Escape 在面板全关时 stopGeneration、
  ModelPicker 内 mod+shift+ArrowUp/Down（moveProviderHighlight 按
  provider 分区环绕高亮）。设置页 kbGroups 同步新增行与 locale。
  偏差：终端/预览聚焦门控类绑定未接（NSH 无聚焦态）、F6 焦点循环、
  composer 弹层类、mod+shift+m、usage/themeEditor/reopenClosed 无表
  面、newLocal/newWithoutProject 无参数面、ctrl+enter 未映射；裸键
  名绑定（enter/+/-）在 NSH keymap 下使 ThreadView 挂载抛错（实测），
  已移除该类绑定（图片缩放键盘步进随之放弃，保留点击切换）。
  已验证：nsh check 干净；新增 UI 测试（mod+n 新建、mod+shift+p 置顶
  落盘、mod+shift+] 切线程）。

M29 文案全量审计（Wave H）：
  脚本审计 locales/app.yml（2156 键）：zh 缺失 0，zh==en 的 27 键均为
  专名/缩略术语；与原版 i18n/translations/en.json+zh.json 按英文原文
  对齐 1644 条，635 条差异中绝大多数是 NSH 既定术语（线程/拉取请求/
  worktree/Bot/落定/休眠）对原版译法（会话/PR/工作树/机器人/搞定/稍后
  处理）的系统性选择，保持不改（同英文多 id 的一对多映射另见 About：
  原版两个 About 分别译主题/关于，NSH 关于为设置页语境正解）。明确错译
  修正 8 处：重启后续续线程→重启后继续线程（叠字）、Not installed 去尾随
  句号、Conventional Commits→约定式提交、Sync ref 同步分支→同步引用、
  Issues 的 zh 残留英文 issue→议题、裸 Settle/Un-settle 的搞定→落定/
  取消落定（与全站 settle 术语统一）、on settle 回合结束→安定时（延后
  时机组标签）、补录路径→笔记路径。未引用键清理：全仓双/单引号字面量扫
  描删除 191 键，nsh check 类型兜底（期间误删 4 个含转义引号的确认键
  Close/Delete/Unpin/Archive thread "%{..}"?，已按原格式与引号样式补回
  并复检无其他转义引号键遗漏）。踩坑：语言包首行 _version: 2 被块切分
  脚本吞掉会导致 rust-i18n 降级 v1 解析、Translations 类型全键带 .en/.zh
  后缀而全站报错——已补回，后续任何整文件重写须保留首行。已验证：
  nsh check 干净；全量回归确认无运行时缺失键回退异常。

M28 主题 token 与图标（Wave H）：
  Token 对照原版 apps/web/src/index.css 全部 --* 变量（290）：NSH 的
  31 个语义 token（nsh.json cssVars 与 theme.ts LIGHT/DARK_VARS 同集）
  与原版核心语义层一致；逐项核 NSH 实际引用面（class 名与 token()
  调用）后仅 destructive/error 家族未定义，已按原版值补齐（light：
  destructive/error=#ef4444、foreground=#b91c1c；dark 按原版
  color-mix(in srgb, red-500 90%, white) 近似 #f15757、foreground
  red-400 #f87171）。其余原版变量为 Tailwind color-* 别名、动画、舞台/
  玻璃效果与对比度派生层，NSH 无引用面，未移植。图标对照原版实际从
  lucide-react 导入的 228 个图标名与 NSH Icon.tsx 的 110 个：从原版
  node_modules lucide-react 0.564.0 的 dist ESM 生成图标节点补齐 137
  个缺失项（含 alert-triangle→triangle-alert 等别名文件解析、clock3/
  code2 等数字别名连字符化、anchor 手工补），现 247 个，覆盖原版全部
  实际导入（create-lucide 为工厂函数误报不计）；NSH 代码字面引用的图
  标此前仅 refresh-cw 缺失（文本生成器「刷新」按钮渲染为空），本次修复。
  已验证：nsh check 干净；新增图标覆盖测试（247 名单含 refresh-cw 等
  抽样）；token 补齐经主题既有测试回归。

M27 数据模型审计（Wave H）：
  脚本对账原版 packages/contracts/src/settings.ts ServerSettings 的
  99 个字段与 NSH src/persistence.ts、src/theme.ts、src/data.ts、
  src/bots.ts 全部接口字段：43 个同名或经改名对应（逐项映射见
  MODULE-COMPARISON M27 行，含 providerModelPreferences 并入 NSH
  ModelPrefs、usageLimitSources 对应 UsageSource、textGenerators
  对应 TextGeneratorEntry 记录、projectSettingsOverrides 对应
  ProjectDefaults 按项目映射等结构性对应），共享字段默认值抽样核对
  一致（sidebarAutoSettleAfterDays=7、keepAwakeWhileAgentsWork/
  enableProviderUpdateChecks/promptSuggestionsEnabled=true、
  snoozeLimitedThreads/autoResumeLimitedThreads=false、
  responseStreamingMode=paragraph、fastWorktreeCheckout=false）。
  无 NSH 对应面的字段均为无表面项（语音运行时字段、用量页定价/别名/
  过滤、环境默认主题与外观、迁移标志、设备引导完成与 GitHub 星标提示、
  自动 git 拉取间隔、隐藏标签、禁用技能列表、后台压缩开关、MCP 登录
  忽略、observability、sourceControlHosts 存储（NSH 改实时探测）、
  previousWorktreesDirectories、projectAgentBrowserAccessOverrides、
  cloudSpeechCredentials 等），不新增无源字段。NSH 独有字段限于结构
  性记录（会话 id 恢复、环境记录、探测缓存），均有原版出处或模块轮次
  记录。本轮无代码变更（审计结论：形状对齐现状成立）。
M31 原生能力审计（Wave H）：
  回溯各模块系统能力实现并对照 NSH 原生机制：已用原生者——i18n
  （t/setLocale，引 nsh.dev/zh-CN/docs/i18n）、List 访问器响应式、
  Popover/Menu/Select、原生 TextView Markdown 与 DiffView、Storage、
  keymap、fetch（OpenCode 回环）。自研且有实证限制者——PTY：Rust
  nshm PTY 在 macOS 开发宿主不可加载（AGENTS.md 探索记录），故用
  python3 broker 守护进程；文本生成/用量源/本地服务器探测：NSH fetch
  仅授权 127.0.0.1 作用域，任意回环端口确认与公网端点不可达，故走登录
  shell curl（密钥经 env）；git/机器负载（top/sysctl/vm_stat/df）无
  原生面，走 spawn。能力面盘点 nsh.json：process.execute 为精确二进制
  清单（含 /bin/zsh 登录壳），network 仅 127.0.0.1 http GET/POST，
  fs 读含 ${homeDir} 整目录——原因是 MCP 配置源需读 ~/.claude.json
  而单文件授权在 NSH fs 返回 ENOTDIR（agent.ts 注释存证），若 NSH
  后续支持文件级授权应收紧为点文件清单；写面限 dataDir/两项目根/
  .config/opencode 与各提供方点目录。Rust crate
  ext/t1code-nsh-native（Badge/Format/Counter）保留但 macOS 宿主下
  TS 不可导入，应用零引用。方法论偏差：多数既往轮次 PLAN 未逐条引
  NSH 文档页（当时直接使用原生组件），后续轮次按 AGENTS.md 先查文档
  再自研并在 PLAN 引用。本轮无代码变更。

Agent 操作内置浏览器（sidecar 子集，续 M23）：
  对照原版 apps/server/src/preview/ServerBrowser.ts（Playwright 服务端
  浏览器+screencast）、apps/server/src/mcp/toolkits/preview/
  （preview_status/open/dialog/navigate/resize/set_appearance/
  snapshot/act/evaluate/wait_for/recording_start/stop 共 12 工具）、
  packages/provider-core orchestrationInstructions（preview 优先
  规则）、apps/web/src/components/preview/agentOpenedPreviews.ts
  （revealServerTabs/followPreviewSessions/floatPanelSurfaceOnClose
  的浮窗决策）、previewMiniPlayerStore 与 ThreadPreviewMiniPlayer
  （同 surface 平移、拖拽缩放、设备来源）。NSH 落地（开发态，不含分发/
  签名）：新增 Rust sidecar crate ext/browser-server
  （t1code-browser-server，chromiumoxide 0.7/CDP，系统 Chrome 发现：
  CHROME_PATH /Applications 下 Chrome/Chromium/Edge/Brave/Arc / PATH；
  回环 HTTP API：health、tabs 列表/打开/导航/关闭、snapshot（DOM 序
  列化+CSS locator，400 上限）、act（click/type/fill/hover/press/
  select，ref 或 selector 或坐标）、evaluate（awaitPromise+byValue）、
  wait（谓词轮询）、resize（freeform/preset/fill 经 Emulation）、
  screenshot（CDP PNG）、dialog（JavascriptDialogOpening 监听 +
  HandleJavaScriptDialog 应答）、recording（screencast 帧落盘
  index.json）、frame 长轮询（seq/width/height）、events reveal 流；
  token 头鉴权，PORT 行输出实际端口）。src/browserSidecar.ts 客户端：
  二进制发现（dataDir 副本优先、仓库 release 路径经 cp 落盘）、登录
  shell spawn（token/dataDir 经 env）、运行时 MCP 注入（零用户配置文件写入，对齐原版 adapter 的 SDK/config/env 注入方式）：stdio python 脚本 browser-mcp.py（标准库 JSON-RPC MCP 服务端，12 工具转发 HTTP）写进 dataDir；Claude 会话 spawn 加 --mcp-config <dataDir 临时文件>（per-thread env 含 threadId）；Codex thread/start 配置覆盖 mcp_servers.t3-code-preview；ACP session/new mcpServers 数组；OpenCode serve env OPENCODE_CONFIG_CONTENT。agentBrowserAccess 门控。UI：AgentBrowserFrame 帧视图（90ms
  帧轮询、Image contain、measure 坐标映射点击、文本 delta 与
  Enter/Escape/Tab/Backspace 转发、dialog 横幅应答）供面板与浮窗共用
  同一 sidecar 会话；BrowserPanel 新增 Agent browser 模式切换与 agent
  tab 头（URL/关闭）；浮窗 state 增加 tabId sidecar 模式，dock 回面板
  选同一 tab；App 2.5s 轮询 events：decideReveal 按 revealServerTabs
  规则浮窗/聚焦面板（threadId 为 default 时归属当前选中线程），
  pending reveal 切线程时补浮，关面板（autoShowFloatingPreview 开）转
  浮窗，均只作用于已打开的 agent tab。浏览器设置页尾注文案同步更新。
  偏差：帧流走 HTTP 长轮询而非 WS 串流（能力面未新增 ws 授权）；snapshot
  为 DOM 快照非 AX 树；无 Chromium 内嵌与签名公证（系统 Chrome 发现，
  按要求跳过发布路径）；MCP 运行时注入覆盖 Claude/Codex/ACP/OpenCode/Pi 五面（Pi 经 --extension 扩展直连 sidecar HTTP），threadId 靠工具参数/env（原版为网关上下文注入）；录制仅帧序列
  无 webm 合成；浮窗无自由缩放与设备来源；对话框在自动应答前状态靠
  2s 轮询感知。已验证：cargo release 构建通过；curl+MCP stdio 双通道
  冒烟（open/snapshot/act 点击跳转 iana.org/status/frame JPEG 1280x657
  截图人眼核对）；nsh check 干净；新增纯函数测试（reveal 决策表、路径
  候选、帧 URL、MCP 脚本工具面）与降级 UI 测试（无 sidecar 时面板无
  Agent browser 入口）；既有浏览器/画廊套件回归绿。

Pi 扩展注入补齐（续 agent browser sidecar）：
  对照原版 packages/provider-pi/src/server/mcpExtensionSource.ts
  （PI_T3_MCP_EXTENSION_SOURCE 扩展源码、materializePiT3McpExtension
  落盘、adapter spawn --extension <path> + T3_MCP_* env，扩展内注册
  mcp__t3-code__ 前缀工具并桥连 McpHttpServer）：NSH 落地同形态子集
  ——src/browserSidecar.ts 新增 BROWSER_PI_EXTENSION_SOURCE（零导入
  扩展源码：top-level env consts + fetch 直连 sidecar HTTP 的 12 个
  preview_* 工具 registerTool 注册）与 writeBrowserPiExtension（写
  dataDir/browser-server/pi-preview-extension.ts）；agent.ts
  ensurePiSession 在本地 spawn（非 SSH remote）时注入
  --extension <path> 与 T1CODE_BROWSER_URL/TOKEN/THREAD_ID env 前缀
  （threadKey 即 threadId 绑定），已存在的 Pi 会话不重启（切换开关后
  新会话生效）。工具名为裸 preview_*（无原版 mcp__t3-code__ 前缀与
  alias/延期曝光逻辑），工具实现直连 sidecar HTTP 而非进程内 MCP
  客户端桥接，记偏差。另修 sidecar PORT 行输出缓冲：println 后显式
  flush（管道模式下行缓冲会延迟端口行到达 App）。已验证：真机 E2E
  （本机 Pi 1.10.0 + 系统 Chrome）：模型自主调用 preview_open 打开
  example.com 并 preview_snapshot 拿到节点（ref e0 Learn more），
  两次 tool_execution_end 均 isError=false；nsh check 干净；既有
  sidecar 纯函数测试扩展覆盖扩展源码工具面后回归。

NSH 0.9.0 升级（2026-12-14）：
  本地 CLI 由 0.8.1 经旧语义 nsh update 升至 0.9.0（24aaed6），nsh.lock
  中 nsh-extra 0.8.1 -> 0.9.0（新语义 nsh update），ext crate 的
  nsh-core/nsh-base Cargo.toml 同步 0.9.0（lockstep；crate 未使用被删
  旧名，编译零修改通过）。TSX 侧：助手/推理行 TextView 接入 0.9 流式
  选项（options.streaming=true 增量解析、分块保留，助手行 active 时
  streamingCaret 尾随块），替掉每 chunk 整段重解析。发布说明中与本仓
  相关项的取舍：性能红利（线性挂载/销毁、懒列表、layout 剪枝）升级
  即得；Updater API 在 0.8 类型已存在，0.9 增 AbortSignal 与暂存刷新，
  但接线仍卡在 feed 与签名密钥的分发决策（未做）；keymap JSON 改绑
  （0.9 新）对应快捷键设置页只读偏差，列为后续项；app.clock 测试时钟
  与 DiffView selectLineOnPress 列为后续项；容器查询/calc·var 对
  details 密度（高度逻辑）不适用，未改。风险项已核：ios: 类本仓零使
  用（0.9 起在 macOS 不生效无影响）、未用 RichEditor、单波浪线删除线
  语义变化仅影响助手渲染的 ~x~ 文本（与原版 GFM 一致）。全量回归见
  本条提交时的测试结果。
  （0.9 回归修正：bot chat row menu 测试在 0.9 macOS 宿主下 waitUntil
  轮询 texts() 时菜单未稳定出现，改固定等待 + keyboard Escape 关闭后
  复跑通过；全量 185/185，耗时 1m40s，较 0.8 的 2m28s 明显缩短。）


用量页实现（2026-12-14，承接 M26）：
  原版依据：apps/web/src/components/usage/UsagePage.tsx 与
  routes/_chat.usage（全窗路由页：环境/提供方筛选、24h/7d/30d/90d
  时间窗、Cost/Tokens/Limits 指标、provider 汇总与占比条、SVG
  图表+逐桶悬停、Totals、Model/Hour 明细、模型复制价格对话框、
  usageShortcuts.ts 的 c/t/l 与 mod+shift+1..4）、
  apps/server/src/usage/UsageService.ts（LiteLLM 定价
  model_prices_and_context_window.json、聚合口径）、
  packages/provider-opencode 与 provider-pi 的 usage.ts
  （本地转录格式）。NSH 实现：src/UsagePage.tsx（全窗模态，
  侧边栏 Usage 按钮与 mod+u 打开，Escape 关闭，筛选与窗
  口径 prefs 持久化 t1code-nsh.usage-page-prefs.v1）+
  src/usageScan.ts。数据层为 PTY broker 同款的 python3 进程
  （USAGE_BROKER_PY 写入数据目录后 spawn，请求行含 days/
  home/env 目录覆盖）：Codex ~/.codex/sessions rollout 的
  token_count 累计差分、Claude ~/.claude/projects 的
  message.usage、Pi ~/.pi/agent/sessions 的 usage 条目、
  OpenCode storage/message 与 opencode.db 的 message/
  session_message 表（只读 sqlite，按 id 去重，modelID 可为
  {id,providerID} 对象）；env 覆盖经登录 shell 读取
  CODEX_HOME/CLAUDE_CONFIG_DIR/OPENCODE_DATA_DIR/XDG_DATA_HOME。
  定价：LiteLLM 5.6MB 表经 curl 落临时文件再 readFile 解析
  （进程 stdout 不可靠），Storage 缓存 7 天，用户覆盖价存
  t1code-nsh.usage-price-overrides.v1；模型匹配为 exact ->
  裸名 -> 大小写不敏感 -> LiteLLM 后缀段匹配（opencode-go/
  deepseek-v4.1-flash -> coralbricks/deepseek-v4.1-flash）。
  Limits 指标复用既有 fetchUsageLimitSource 采集器展示已配
  置源的账号窗口条。快捷键页新增 Usage 分组（Toggle/Cost/
  Tokens/Limits/Period: *，对齐原版 COMMAND_LABELS）。
  偏差（记于此）：仅本机扫描，无多环境合并、无 SSH 环境扫描
  （环境菜单仅本机一项置灰）；grok/cursor/antigravity/muse
  无本地转录扫描；图表为 SVG polyline（原版 Recharts），
  横轴按首末桶补零垫齐；无 ChatGPT 共享用量按钮、无并发
  复制分享线；价格对话框仅四档单价（无缓存 5m/1h 拆分、无
  上下文阶梯与快速档）；Limits 无直连提供方额度（未配源时
  文案提示）；无用量横幅/详情卡额度面。残余风险：图表面板
  悬停在 headless 不可达，仅 macOS 截图核验渲染。
  验证：broker 本机 1d/90d 直跑产出 claude/opencode/pi
  真实聚合；nsh check 干净；新增聚合纯函数测试与页面降级
  测试（headless 无 spawn 显示错误行后 testID 关闭）；全量
  187/187 通过；macOS 截图（--target macos）确认真实数据
  渲染（Pi/OpenCode 会话、576M token、费用 $0.01、图表线与
  明细行）。


用量页 UI 完全还原（2026-12-14，承接上条）：
  依据原版 UsagePage.tsx 全文、UsageProviderChart.tsx（960x260
  视图、monotone 平滑曲线、niceScale、面积填充 0.12、悬停竖线与
  浮层定位）、UsageShareBar.tsx 与 usageBreakdown.ts（ink 色阶
  color-mix、Cost/Tokens by type）、UsageLimitsPooled.tsx
  （窗口卡片 11rem 左栏 + 3xl 百分比 + pace 图标 + 32px 条 +
  重置徽章、pace 竖线）、UsageModelDialog.tsx（统计格、单提供
  方图表、双 ShareBar）、AppRouteModal（max-w-80rem/max-h-60rem/
  rounded-2xl）与 WorkspacePageContainer wide（max-w-5xl）、
  usageFormat 的 formatTokens/formatPercent 原样移植。
  NSH 侧重写 src/UsagePage.tsx：80rem 模态卡、面包屑筛选
  （品牌图标、提供方勾选菜单含 All/No providers 规则）、
  Limits 模式隐藏时间窗（原版行为）、18rem 左栏大数字与提供方
  行（品牌 mark、未定价 info 提示）、平滑曲线图（整窗枚举、
  y 轴刻度、悬停竖线与浮层、x 轴首中尾）、Totals 五列、
  Cost/Tokens by type 分段条与图例、Model 明细（份额下划横条、
  Unpriced 态）与 Hour/Day 时间明细（逐提供方列+Total+Tokens）、
  Limits 卡片（Show used 设置生效、pace 图标与竖线、重置徽章）、
  模型对话框（四格统计、单系图、双分段条、未定价脚注）。
  关键坑：NSH Image 对 SVG 按固有宽高比 contain 裁剪（忽略
  preserveAspectRatio="none" 效果），960x260 图表在 648x224
  框内被裁掉两端——图表改用 onLayout 实测宽度生成 viewBox
  （宽=实测 px、高=224），任意窗宽下曲线完整。
  数据层补强：broker 新增 records 计数、聚合新增分类费用
  （input/cacheRead/cacheWrite/output）与未定价记录占比，
  HTTP 配额解析透传 driver 与 windowDurationMins。
  偏差（记于此）：悬停浮层位置按列取中近似（原版跟随光标 x/y
  并翻转）；pace 竖线无 6px 透明切口；Limits 无 refill 条纹、
  无多账号池化与段落 popover、无重置额度兑换；无 Cost by
  speed 分段条（本地转录无速度档数据）；价格编辑仍为对话框
  内联编辑区（原版为独立 Model prices 对话框，且脚注仅未定价
  模型显示，NSH 全模型可见入口）；骨架屏以加载文本代替。
  验证：nsh check 干净；全量回归见提交记录；macOS 截图核验
  24h/7d/Tokens/时间明细/模型对话框/Limits 卡片（本地配额
  服务造数）六态与原版截图逐项对齐。


PR 与 Issues 页面实现（2026-12-14）：
  原版依据：routes/_chat.pull-requests.tsx 与 _chat.issues.tsx、
  components/pullRequest/PullRequestsPage.tsx、
  PullRequestsColumn.tsx（WorkspacePageHeader 面包屑 + 工具行：
  搜索、Sort、Filters、SavedViews、Host(Plug2 All)、Refresh）、
  PullRequestListRow/PullRequestRow（glyph 状态色、checks/review
  信号、diff 统计、标签槽位、相对时间）、pullRequestList.logic
  （按参与分组 Authored/Review requested/Others、merge readiness
  与 blocked 排序层级移植）、pullRequestListOptions（STATE/
  INVOLVEMENT/SORT 选项）、PullRequestListFilters（State/
  Involvement/Author/Labels/Draft/Review/Checks/Project 子菜单
  与 filterCount）、pullRequestSavedViews + SavedViewsMenu、
  PullRequestsUnavailableState / PullRequestListEmptyState、
  components/issue/IssuesPage.tsx + IssueRow.tsx +
  issuePresentation.tsx（tracker 分组头、状态 glyph 色、assignee
  头像重叠、评论数）。
  NSH 实现：src/GitHubPages.tsx（两页全列替换 ThreadView，
  侧边栏页脚按钮切换，选线程/Escape 关闭，prefs 持久化）+
  src/agent.ts gh 采集（git remote 推导 repo、gh pr/issue list
  --json、gh api user 取 viewer、pr/issue view 详情、open 外部
  链接）。行与工具栏按原版尺寸色值（glyph 16px emerald/violet/
  red、标签徽章 color-mix 8%/30%（dark 12%/45%）、diff 统计
  emerald/red mono、组头 11px muted/70 + 分隔线）。筛选菜单
  平铺 sections 实现（NSH Menu 无子菜单），保存视图为菜单 +
  命名对话框（80 字符/重名校验对齐 savedViews.ts）。
  偏差（记于此）：仅本机 gh 数据（原版服务端多环境合并；
  SSH 项目跳过）；详情为右侧面板近似（body 纯文本渲染，无
  Markdown/Diff/评论/审查动作与 checks popover）；头像为首字
  圆（原版真实头像图，NSH 远程图不可达）；Issues 的 mentioned
  经 gh --search mentions:viewer 获取；分页为 limit 递增
  重取（原版游标）；紧凑顶栏（condensed）形态未实现，桌面
  宽度恒用页内工具行；未接命令面板/快捷键注册。
  验证：nsh check 干净；gh 解析纯函数测试 + 两页降级测试；
  macOS 截图核验 PR 列表/详情与 Issues 分组头/错误行/空状态
  （本机两仓库 issues 均不可读/为空，行渲染由解析测试覆盖）。


PR/Issues 对齐补强（2026-12-14，承接上条，消除行为偏差）：
  数据层改 GraphQL 游标分页（gh api graphql，pullRequests/
  issues connection + pageInfo.endCursor，Load more 按项目游标
  续取并去重；mentions 走 search 连接）；SSH 环境项目经 ssh
  在远端执行 gh（git remote 推导、viewer 按环境缓存、详情/动作
  同通道）；头像经 curl 下载到数据目录 avatars 缓存后本地
  加载（失败回退首字圆）。详情面板改为 Summary/Timeline/Code
  页签：Summary 含 MetaRow（Author/Reviewers/Labels/Branches）、
  Approve/Request changes/Merge 动作（gh pr review/merge）、
  Description 分区（TextView Markdown 渲染）、Checks 分区；
  Timeline 为评论+审查条目合并时间线（Markdown）+ 评论框
  （gh pr comment）；Code 为 gh pr diff 经 DiffView 渲染。
  Issues 详情按原版分区：MetaRow（Author/Assignees/Labels）、
  Close/Reopen 动作、Description、Activity（评论卡片 +
  gh issue comment）。PR 页头实现滚动紧缩（Scroll onScroll
  偏移过工具行标记线后切紧凑顶栏：面包屑 + State/Involvement
  紧凑菜单 + 可展开搜索 + 刷新，原版 IntersectionObserver
  标记同机制）；两页页头加 PanelRight 开关（未选行禁用并提示
  先选行）；侧边栏页脚 PR/Issues 按钮 active 态。
  剩余偏差（平台限制，记于此）：Guide 页签未实现（服务端
  AI 导览生成 NSH 无对应服务）；详情动作无确认弹层（原版
  合并走 MergeMethod 菜单与自动合并，NSH 直合并）；评论框为
  单行 Input（原版富文本编辑器）；checks 行不可点开详情、无
  fix-check 动作；已保存视图无重命名/删除（原版菜单可改名）；
  紧凑顶栏的搜索聚焦交接简化（无 blur 收起）。
  验证：nsh check 干净；GraphQL 解析与分页游标纯函数测试；
  macOS 截图核验列表真实头像、Summary（Markdown/动作行）、
  Code（DiffView 真实 diff）；全量回归见提交记录。

偏差清零轮（2026-12-14，承接上方 PR/Issues 补强；按四条审计清单逐项消除 PLAN 记录的偏差）：
  方法：把既往 PLAN 里所有“偏差/未实现”条目汇总成清单，按四组并行审计
  （agent/chat 数据面、ThreadView、外壳/设置、diff/浏览器/bots/用量/面板/
  快捷键/i18n）逐条判定“可做/平台阻塞”，可做项分批落地，每批 nsh check +
  目标测试，里程碑跑全量。原版引用写在每条内。
  批次 1a（agent 数据面）：轮询快照解析全部助手消息
  （parseStreamSnapshots/parseStreamSnapshotsV2，单数版取末条，出处
  packages/provider-opencode/src/server/OpenCodeRuntime.ts 的 messages 遍历）；
  v1 阻塞式 prompt 可中止（promptAbortByThread + stopGeneration abort）；
  pickModelSelection 抽成纯函数供行/高亮/mod+N 三处共用（出处
  components/chat/modelPicker.logic.ts）。
  批次 1b（目录 traits）：CatalogModelItem 增 descriptors/isDefault/badge/
  isLegacy/isUnavailable/supportsTextGeneration；移植
  openCodeVariantDescriptors/inferDefaultVariant/reasoningVariantLabel/
  titleCaseSlug（v1+v2+Codex 解析均接入，出处 provider-opencode 与
  provider-codex 的 model 目录构造）；Pi 思考档位移植
  （supportedPiThinkingLevels/clampPiThinkingLevel、thinking + serviceTier
  descriptors、两阶段 RPC cat→get_state、supportsTextGeneration:false，
  出处 provider-pi/src/server/）；getDefaultServerModelSlug 增 isDefault 档；
  v1/v2 请求体带 modelOptionAgent；ModelPicker 消费 descriptors（选中项
  descriptors 回退、traitSelects 排除 effort 轴、badge 徽章、Legacy 折叠
  区），设置页 effortControl 渲染非 effort trait 选择器。
  批次 2a（ThreadView 停止/转向）：停止分阶段（pending 10s→timedOut、
  landed 500ms 发送守卫、提示 Stopping…/Interrupt，出处
  components/chat/useStopGeneration 与 StopButton）；thread.steerQueuedMessage
  （App dispatchSteer 抽出、fromQueue 队首回填、steerNextQueued、
  ThreadView onSteerQueued，mod+shift+enter 先查队列再翻转）；用户消息改
  TextView preserveLineBreaks（原版 composer 多行语义）。
  批次 2b（输入面）：workspace.searchProjectFiles（本地递归走查 + 远程 find，
  skip 集沿用 loadProjectFiles，上限 80）供 @ 提及；src/slashSearch.ts 移植
  原版 packages/shared/src/searchRanking.ts + composerSlashCommandSearch.ts
  + providerSkillSearch.ts 的评分基线与并列规则（normalizeSearchQuery/
  scoreSubsequenceMatch/scoreQueryMatch/insertRankedSearchResult/
  scoreProviderSkill）；ThreadView 斜杠菜单改为统一排名项（内置 /model
  /side /btw /clear + provider 命令 + 技能，出处 useComposerMenuItems.ts），
  内置项行为按原版（/model 开选择器、/side|/btw 新侧聊、/clear
  resetProviderSession）；# 触发 PR 搜索（listPullRequestsPage 缓存 + 编号/
  标题过滤，插入 #编号 + URL，出处 useComposerMenuItems 的
  COMPOSER_PULL_REQUEST_RESULT_LIMIT=12 与 mention 插入规则）。
  批次 2c（查看器/工具行/审批）：图片查看器补滚轮（Ctrl 缩放、否则平移）、
  捏合缩放、拖拽平移、键盘 +/-/0（transform scale/translate，布局尺寸不变，
  出处 components/chat/ZoomableImage.tsx）；工具行携带 toolPatch
  （toolPatchFields 从 edit/write 输入取 path/oldText/newText，ACP diff 内容
  与 Codex fileChange diff 文本，v1/v2/Pi/Claude/ACP 各转换点接入），展开时
  用两文本 DiffView 渲染并置于 280px 内滚动区；审批更多菜单补 Cancel 项
  （replyPermission 把 cancel 归一为 reject，出处
  provider-opencode/OpenCodeRuntime.ts toOpenCodePermissionReply）。
  批次 3（设置/外壳，已完成部分）：设置搜索索引改为原版静态表逐项移植
  （src/settingsSearchData.ts，182 项，含 title/targetId/searchTerms/scope/
  平台与能力标记；NSH 独有行保留在 settingsSearch 的 NSH_ONLY 列表并去重），
  排序移植原版 searchSettings（normalizeSearchText NFKD 去重音、token 全含
  判定、titleMatchRank 5/4/3/2、非 secondary 优先、原索引序）；结果行悬停
  置为当前项（onMouseMove 置 active 并停自动滚动，出处 SettingsSidebarNav
  的 onMouseMove/setScrollActiveResult）、↑↓ 滚动当前项入视野（ViewRef.reveal
  nearest）、选中结果揭示目标（settingsSearchTarget 信号 + SettingRow 按
  title/searchId 匹配后 reveal center 并短暂高亮，1.6s 清除；AdvancedSettings
  按 targetIds 自动展开，separate-fonts 目标先打开该开关，出处
  settingsLayout.tsx scrollAndFocusSettingsTarget + AdvancedSettings
  targetIds）；Tools/Secrets 搜索侧按能力过滤（secretProvidersOnly/
  mcpGatewayOnly 标记）。退出确认落地（src/quitHold.ts：direct 立即退出、
  hold 1200ms 窗、double-click 500ms 窗，第二请求即退出，常量与判定出处
  apps/desktop/src/window/QuitHold.ts；App 用 Application.on("quitRequest")
  + cancelQuitRequest 等待，提示浮层文案/位置按 QuitHoldOverlay.tsx：顶部
  22% 居中胶囊，Hold ⌘Q or press twice to quit / Press ⌘Q again to quit）。
  PR 链接按设置走应用内页面（general.pullRequestLinksOpenInApp，默认 true；
  parsePullRequestWebUrl 认 GitHub pull / GitLab merge_requests / Bitbucket
  pull-requests，App 打开 PR 页并选中该编号，出处 lib/openPullRequestLink.ts
  + DesktopWebLinkCoordinator）；主动面板（general.proactivePanelsEnabled：
  回合成功后刷新 git，diff 非空则开 diff 页签；用户自回合开始后动过面板则
  不抢，出处 hooks/useProactivePanels.ts 的 observeProactivePanelUserChoice）；
  命令面板打字错误容忍（paletteSearch 新增 typoMatch：词首、保留首字母、单次
  增删改、纯数字不模糊，评分 55 介于前缀与子序列之间，出处
  packages/shared/src/paletteSearch.ts 的 matchToken typo 段）。
  验证：nsh check 干净；新增测试（设置搜索排序、退出判定表与提示、PR 链接
  路由、主动面板、palette 错字、斜杠菜单）与既有套件目标回归绿；全量见下。
  阻塞/待办（本轮判定，仍未做）：Tools/Secrets 导航门控（原版按服务端
  serverConfig 特性开关隐藏，NSH 无服务端配置面，隐藏会让唯一管理入口
  不可达——保留入口并记偏差）；全局字体平滑（NSH 仅 TextStyle.fontSmoothing
  逐 Text 生效，无 document 级开关，出处 .nsh/types/nsh/types.d.ts:459）；
  自定义主题编辑器/导入；面板动画时长应用面；键盘改绑注册表（keymap.load
  已具备，设置页仍只读）；其余按各 Wave 待办清单（侧边栏批量/拖拽、终端
  多组、diff 懒加载与提交子菜单、浏览器子菜单/迷你播放器障碍、bots 预算、
  用量 SSH 合并、i18n 九语种等）逐条保留在 MODULE-COMPARISON 对应模块。
  注：headless 下 Application.quit() 为 no-op（探针实测 app.quit() 恒 false），
  退出确认的按键判定改由纯函数单测覆盖，提示浮层由 UI 测试覆盖。
  补记（同轮，Submenu 可用性）：NSH 0.9 的 nsh/base 提供 Submenu（触发项+子菜单弹层，
  sheet 下带返回行，出处 .nsh/types/nsh/base.d.ts:5269-5287），原版“菜单子菜单”
  类偏差不再属平台限制，本轮已改：浏览器更多菜单按 PreviewMoreMenu.tsx 重排
  （Appearance 改单选子菜单 System/Light/Dark 带勾选，Zoom 改单行内联 −/百分比/
  +/重置按钮，两组之间加分隔线）；PR 筛选按 PullRequestListFilters.tsx 改为子菜单
  （每组触发行=图标+组名+当前选择+右箭头，选项在子菜单内，带 Back 行），
  Issues 筛选按 IssueListFilterPickers.tsx 同样处理。仍待改：命令面板的线程/项目
  动作与主题选择子菜单（面板行结构需重构）。

P0 小项批次（2026-12-14，承接偏差清零轮）：
  面板动画时长生效：右侧面板切换前对面板内容 `ViewRef.animateLayout({duration: panelAnimationMs})`，
  终端抽屉开合前 `LayoutAnimation.configureNext({duration, create/update/delete})`（同轮动画，
  出处 settings.panelAnimationMs 与 NSH 类型 types.d.ts:1738 / index.d.ts:1817）；命令面板补主题与
  配色动作（Theme: {name} 六套内置、Color scheme: System/Light/Dark，改外观存储，出处
  CommandPalette 主题源 + theme.select）；mod+shift+m 开模型选择器（原版 DEFAULT_KEYBINDINGS
  modelPicker.toggle）；远程未跟踪文件改用 `ls-files -z` + `read -d ""`（原版 git 走 NUL 分隔，
  换行文件名可用）；详情卡机器负载改为显示期间每 5s 重新采样（原版为服务端 host resources 推送，
  NSH 自采样）。判定不作：`Auto` 访问等级属 MCP 客户端配对（contracts/auth.ts AuthMcpClientAccess
  read-only/approval-required/auto-accept-edits/auto/full-access），NSH 无配对访问等级面，记阻塞；
  设置页自定义模型本就未按 hidden 过滤（无需改）。仍在 P1：归档页 List 虚拟化、Mixed 三态可点选择器、
  项目默认 workspace 的 inherit 空值（数据模型改动）。
  验证：nsh check 干净；新增命令面板主题/配色与 mod+shift+m 测试；全量见提交记录。

快捷键进搜索索引（2026-12-14，接 P0 批次）：
  原版 settingsSearch.ts 的 KEYBINDING_SEARCH_ITEMS 把 STATIC_KEYBINDING_COMMANDS 的
  标签与 DEFAULT_KEYBINDINGS 的默认按键做成搜索项（secondary，排在普通设置之后）。
  NSH 只索引本应用真正绑定的命令，故从设置页快捷键表生成
  src/keybindingSearchData.ts（30 条：Navigation/Threads/Composer/Terminal/Preview/Usage
  各行的标签 + keymap 键名），并入 SETTINGS_SEARCH_INDEX；搜索 "mod+b" 命中
  Sidebar: Toggle，回车落到 Keybindings 页。未绑定项（终端聚焦类、F6 等）不入索引，
  避免搜到无法使用的命令（与 M30 偏差清单一致）。
  验证：纯函数与 UI 测试（settings search finds keybinding commands by their keys）。

已保存视图重命名/删除（2026-12-14，补 PR/Issues 页面剩余偏差）：
  对照 apps/web/src/components/SavedViewsMenu.tsx 与
  packages/client-runtime/src/savedViews.ts：选中视图后菜单出现 Update saved view
  （把当前筛选写回该视图，仅在与视图不一致时出现）、Rename view…（编辑名沿用
  savedViewNameError 的三条校验：空、超过 80 字、与其他视图重名忽略自身 id）、
  Delete view（破坏性行，删除后清空选择）；触发按钮沿用"最后选中视图"而非仅
  按筛选相等推导，筛选改动后仍显示视图名并带 * 修改标记（原版 modified）。
  验证：新增测试 saved views: save, rename and delete from the views menu。

Mixed 行改为可点选择器（2026-12-14，P0 批次续）：
  原版混合作用域下设置控件本身仍可操作：Select 的 value 为 null、触发处显示
  Mixed，选中项即写入所有已选目标（ProjectDefaultsSettings.tsx 的 SelectValue
  渲染与 updateSettings 语义）。NSH 此前是静态 MixedSelectBox（点了没反应）。
  本轮：MiniSelect 支持 value: string | null + placeholder（null 时显示 Mixed），
  ModelSelect 增 triggerLabel（混合时触发处显示 Mixed、选项不含 Mixed），
  RetentionInput 增 placeholder；逐处替换 13 个混合行（Agents 的 Agent feedback、
  Background activity profile、Threads 的 Model/Fallback model/Permissions/
  Workspace/Text generation model/Response streaming、Source control 的写作方式/
  Review guide model/writer model、Worktrees 的 Submodules/分支命名、Labs 的
  Skipped runs kept），混合时隐藏 effort 选择器（原版同样不显示 traits）。
  Cleanup rules 仍为静态 Mixed 行（该行原版是整块规则集而非单一选择器，留待
  cleanup 规则集选择面）。另：项目默认 workspace 的 Inherit 选项此前已实现
  （Projects 页 envMode 选择器含 __inherit → null，见 11684 行），无需改动。
  验证：新增测试 mixed select rows: choosing a value applies to every scoped target
  （本地 full vs build-box supervised → 显示 Mixed → 选择 Full access 后写入所有环境）。

侧边栏"运行中终端"指示（2026-12-14）：
  原版由服务端终端会话推断（state/terminalSessions.ts 的
  selectRunningSubprocessTerminalIds + ThreadStatusIndicators.tsx 的
  ThreadRowTrailingStatus：有运行中终端时行尾显示 TerminalIcon 与标签）。
  NSH 的 PTY broker 会话按抽屉 pane 存在且跨重载/重启存活，故新增
  src/terminalSessions.ts（Storage t1code-nsh.terminal-threads.v1，threadId → pane 数，
  noteTerminalThread 去重写盘），ThreadView 在抽屉打开后回报 pane 数，
  App 启动加载；Sidebar 的 terminals 令牌由"恒 false"改为按记录渲染终端字形
  （tooltip/aria：Terminal running / %{count} terminals running），默认底行本就含
  terminals 令牌，无需改默认布局。issues/subagents 令牌仍无数据源（NSH 无关联
  issue 与子代理模型），记偏差。
  验证：新增测试 sidebar terminals glyph（开抽屉后记录 pane 数，关抽屉保留）。

侧边栏悬停卡：上次错误与终端行（2026-12-14）：
  原版 sidebar/SidebarThreadRow.tsx 的悬停卡在分支/模型之外还有终端行
  （terminalProcessLabel(terminalProcessCount)）与上次错误行
  （thread.runtime.lastError → "Error occurred" 或 usage_limit 时的
  "Usage limit reached"，红色/警告色）。NSH：Thread 增 lastError 字段（回合失败
  写入 availability 原因或 catch 的错误文本，成功回合清除；持久化随线程记录往返），
  data.ts 加 isUsageLimitError（/usage limit|rate limit|quota|too many requests|429/i）
  判定展示形态；悬停卡在 worktree 行后插入终端行（复用 terminalThreads 记录与
  "Terminal running"/"%{count} terminals running" 文案）、在模型行后插入错误行。
  移交来源（handed off from）无数据模型（NSH 无 provider handoff），继续记偏差。
  为可测试性给侧边栏行加 testID=sidebar-thread-<id>。
  验证：新增测试 sidebar hover card: last error and running terminals rows
  （usage limit 文案 + 终端计数）。

Diff 截断后的"加载完整差异"（2026-12-14）：
  原版对过大文件给逐文件 Load anyway 重试；NSH 的截断发生在整包
  （workspace.capDiffText 20k 字符，按 hunk 边界切），故在截断提示行给出等效入口：
  提示行改为 flex 行 + "Load the full diff" 按钮，点击以 FULL_DIFF_MAX_CHARS
  （2MB）重读同一 diff 并刷新 patch/总数/截断标志（loadGitDiffResult 增
  options.maxChars，capDiffText/finishDiffResult 支持自定义上限）。逐文件懒加载仍
  不可控：NSH 的 DiffView 以整包 patch 渲染并把逐文件展开收起放在原生侧
  （ref.files/expandFile/collapseFile），TS 侧没有逐文件取数面，记偏差。
  验证：capDiffText 新参数的纯函数断言（FULL_DIFF_MAX_CHARS > DIFF_PREVIEW_MAX_CHARS）。

归档页改为虚拟化列表（2026-12-14，P0 批次续）：
  原版 ArchivedThreadsPanel 是整页虚拟化列表；NSH 此前在设置内容区的单个 Scroll 里
  map 分组与行，既没有虚拟化也不能独立滚动。改法：设置内容区按 section 分支——
  archived 不再走外层 Scroll，而是渲染自己的 List（testID archived-threads，
  contentClass 保持 896px 居中与内边距），行数据扁平化为组头 + 线程行
  （按项目分组、bot 会话排在项目之后、组内按归档时间与 id 排序），行内容与
  行为保持不变（归档时间/创建时间描述、行右键 Unarchive/Delete、行尾两个按钮）；
  空状态走 List 的 empty 槽（"No archived threads" 原文案）。
  验证：新增测试 archived page is a virtualized list with an empty state；
  既有 archive/restore 套件回归绿。

PR 合并方式菜单（2026-12-14）：
  原版合并不是单一按钮：PullRequestActionsMenu 用 MergeMethod 选择（
  pullRequestDetail.logic.ts 的 PULL_REQUEST_MERGE_METHOD_LABELS：Merge /
  Squash and merge / Rebase and merge / Fast-forward merge，最后一项 gh 无对应
  命令故不提供）。NSH 的 Merge 按钮改为菜单，三个方法分别跑
  gh pr merge --merge/--squash/--rebase（agent.ts mergePullRequest 增 method 参数），
  忙碌/已关闭/草稿态用半透明 + pointerEvents none 禁用触发。自动合并
  （enable-auto-merge）与合并前确认弹层仍无（NSH 无 auto-merge 面），记偏差。
  验证：既有 PR/Issues 降级套件回归绿；nsh check 干净。

PR checks 行可点开（2026-12-14）：
  原版 checks 行点开详情 popover 并带 fix-check 动作；NSH 数据层从
  gh pr view --json statusCheckRollup 已拿到 CheckRun.detailsUrl 与
  StatusContext.targetUrl，本轮把它解析进 PullRequestDetailCheck.detailsUrl，
  详情面板的 checks 行改为可点行（accessibilityLabel=检查名、tooltip
  "Open check details"、点击用系统浏览器打开该 run 页面）。
  未做：popover 详情与 fix-check（需 checks API 与写权限动作），记偏差。
  验证：nsh check 干净；PR/Issues 套件回归绿。

P0 收尾三项（2026-12-14）：
  1) 设置搜索/页面作用域提示：新增 scopeIgnoredHere()——当前作用域选了某个项目、
  但该页（providers/tools/secrets/browser/devices/labs/maintenance 等，非
  source-control/worktrees/threads/projects，也非设备专属页）本身按环境存储时，
  在"Applying settings for"下显示提示行"This page applies to the whole environment,
  not a single project."并给"All projects"按钮一键切回（原版 SettingsScopeNotice 的
  同义提示；原版是按 scope 需求给出候选列表，NSH 是单机作用域故选按钮形式）。
  2) 工作树清理模式：WorktreeSettings 增 cleanupMode（null=inherit / "off" /
  "custom"，出处 contracts settings.ts 的 WorktreeCleanup = null | {mode:"off"} |
  {mode:"custom",rules}）；Worktrees 页环境作用域新增"Automatic worktree cleanup"
  选择行（Inherit/Off/Custom，混合时触发处显示 Mixed 并可点选），Off 时隐藏规则行；
  项目作用域沿用既有的 per-project override 行。偏差：该选择行在环境作用域也显示
  （原版仅项目作用域显示，环境作用域直接用服务端值），因为 NSH 的模式按环境存储，
  不给入口就无法撤销 Off。
  3) 分组休眠/唤醒：分组菜单补"Snooze group"子菜单（休眠预设列表，逐成员写入
  snoozedUntil，预设来自 snoozePresetsForProject）与任一成员已休眠时的
  "Wake group"（全部唤醒），出处 sidebar/SidebarThreadGroup.tsx 的同名项。
  验证：新增 settings scope notice / worktree cleanup mode / thread group menu
  snooze 三个测试；nsh check 干净。

Diff 作用域与文件树、侧边栏多选（2026-12-14，P1 批次 1）：
  1) Diff 对比提交：workspace.ts 新增 listRecentCommits（git log --format=%H%x00%s，
  远程同款）与 parseRecentCommits（NUL 分隔解析、sha 校验）、loadGitDiffSinceResult
  （git diff <sha>，拒绝非 sha 参数）；右栏作用域菜单在 Latest turn 之后加 Commits
  子菜单（Uncommitted 复位 + 最近 20 条 commit 的短 sha/标题，当前基准打勾），
  选中后 App 以该提交为基准重读 diff、diffNote 显示 git diff <short>，刷新路径同样
  走基准（出处 DiffPanel 的 scope 菜单与 commits 子菜单语义；Latest turn 仍无
  checkpoint 数据，保持禁用）。
  2) 文件树宽度拖拽：文件树左侧加 5px 拖拽手柄（col-resize、上下限 160–420），
  宽度存组件状态（原版亦为会话内），树加 testID。
  3) 侧边栏多选：新增 src/threadSelection.ts（原版 threadSelectionStore.ts 语义：
  首次 Cmd 点击带上当前打开线程、再点取消、Shift 按 anchor 取区间、clear），
  侧边栏行 onPress 读 e.modifiers：Cmd/Ctrl 切换、Shift 区间、普通点击清空并打开；
  选中行加 ring。App 的行级动作（归档/删除/固定/落定/未读）经 runBulkAction 展开到
  整个选择并在完成后清空（原版行菜单对 selectedThreadKeys 生效的等价实现）。
  验证：新增 thread selection store / bulk selection / diff file tree 三个测试；
  nsh check 干净。

快捷键改绑（2026-12-14，P1-d）：
  原版 KeybindingsSettings 让每条命令录制一个新按键并存进 clientSettings；NSH 此前
  只有只读清单（"Shortcuts are fixed…"）。本轮落地：src/keybindings.ts 注册表
  （21 条命令：id、原版 COMMAND_LABELS 文案、默认键），overrides 存
  t1code-nsh.keybinding-overrides.v1（只存与默认不同的项，未知 id 丢弃）；
  App 的这 21 个快捷键改为从注册表绑定（effect 监听 overrides，先解绑再按当前键
  重绑，mod+shift+o 作为 Chat: New 的第二默认键保留），录制时若撞上其他命令的键会
  清掉对方；设置页每行显示当前键（keymap.label）、"Change" 与（改过的）"Reset"，
  底部 "Restore all"。改键对话框为修饰键（Command/Option/Shift）+ 按键下拉 +
  实时预览。
  偏差（记于此）：原版录制"按下任意键"，NSH 改为选择修饰键 + 从候选键列表选择——
  测试宿主与聚焦 View 的 onKeyDown 不可用（实测 headless 不投递），故用可验证的
  选择器；系统保留键（Command-Q/H/M、Ctrl+Q、Alt+F4、F11）拒绝并提示。
  验证：新增 keybinding overrides 两个测试（解析/合成/保留键；改绑后新键生效、
  旧键失效、持久化）。

终端分屏可调（2026-12-14，P1-c）：
  原版 TerminalGroup 的每个 pane 有自己的尺寸；NSH 此前分屏恒等分。本轮：PaneState
  增 sizes（比例，缺省等分），分屏容器 onLayout 记录轴向尺寸，pane 之间插入 5px
  分隔手柄（行/列两种方向、col-resize/row-resize 指针、aria "Resize terminal pane"），
  拖动按比例分配相邻两格（各不小于 10%），比例随 pane 状态持久化
  （t1code-nsh.terminal-panes.v1），pane 按 flexGrow 渲染。
  验证：新增测试 terminal split panes resize from the divider（拖动手柄后首格变宽、
  存储中的 sizes 不再等分）；既有终端抽屉/标签套件回归。

终端聚焦快捷键、多行评论框、用量骨架屏（2026-12-14，P1 批次 2）：
  1) 终端聚焦快捷键：抽屉根节点 onFocusIn/onFocusOut 记录 terminalFocus
  （原版 terminalFocus），聚焦时绑定 mod+d 横向分屏、mod+shift+d 纵向分屏、
  mod+n 新终端、mod+w 关当前 pane、mod+shift+[ / ] 循环 pane（原文
  DEFAULT_KEYBINDINGS 的 terminal.* 键位与 when 条件），失焦或关抽屉即解绑，
  不抢 App 的同名键（mod+n 新建线程、mod+w 关面板）。
  2) PR/Issues 评论框改 multiline（submitBehavior newline，min-h-16），
  原版为富文本编辑器，仍记偏差。
  3) 用量页加载态改为骨架屏（左侧统计块 + 图表块 + 明细行占位，testID
  usage-skeleton），并给扫描加 150ms 最短展示，避免快速失败时闪烁。
  验证：新增 terminal shortcuts act while the drawer has the focus 与
  usage page shows its skeleton 两个测试；nsh check 干净。

手动项目顺序（2026-12-14，P1-a）：
  原版 Project order=Manual 时项目在侧边栏与选择器里按用户顺序排列，并可拖动项目行
  重排。NSH 的 sidebarProjectSortOrder 之前只有存储。本轮：GeneralSettings 增
  sidebarProjectOrder（项目 id 数组，解析时丢弃非字符串/空串），persistence 增
  orderProjectsByIds（列出的在前、未列出的保持原序）与 moveProjectInOrder
  （把某 id 移到目标位并补齐缺失 id）；App 的 allProjects() 在 manual 下按该顺序
  排序（项目选择器、新建线程菜单、设置页项目列表随之变化）；设置页 General 的
  Project order 行在 manual 时展开项目顺序卡（行号 + 上移/下移按钮，写回存储）。
  偏差（记于此）：原版拖动项目行，NSH 用行内上下箭头——设置内容区是单个 Scroll，
  指针手势会被 Scroll 抢占，拖拽在测试宿主不可靠（探针实测 responder 仅收到一次
  移动），箭头同时可键盘操作。
  验证：新增 manual project order 两个测试（纯排序/移动；改 Manual 后上移一项、
  存储顺序变化、下移还原）；nsh check 干净。

自定义主题导入/导出（2026-12-14，P1-d）：
  原版 AppearanceSettingsPanel 有自定义主题编辑器与导入导出（themePalettes +
  ThemeEditorPanel）。NSH 本轮落地导入/导出子集：AppearanceSettings 增
  themeId "custom" 与 customTheme {light,dark}（token 名沿用内置调色板），
  applyAppearance 在 custom 时以内置 palette 为底叠加用户颜色；parseCustomTheme
  只接受字符串、丢弃未知 token 名、要求 light 与 dark 都有颜色；parseThemeImport
  区分 JSON 与形状错误；exportThemeJson 输出与内置卡片"复制"同形
  （id/label/accent/light/dark）。设置页 Themes 行加"Copy theme JSON"与
  "Import theme…"（对话框粘贴 JSON → 应用/错误提示），应用后显示"Custom theme"
  行可移除（回 default）。
  偏差（记于此）：原版有逐颜色编辑的主题编辑器面板，NSH 只做导入/导出（编辑器留待
  后续）；自定义主题的侧边栏/预览缩略图按标准色显示。
  验证：新增 custom themes（解析/错误/导出回环）与 appearance import 两个测试。

分支选择器（2026-12-14，P1-a）：
  原版分支工具栏/BranchPicker 列出本地分支并可新建，切到有未提交改动的分支前
  BranchRestoreConfirm 二次确认。NSH 此前详情卡分支行是静态文本。本轮：
  src/branchPicker.ts（parseLocalBranches 解析 for-each-ref 的 name+HEAD、
  filterBranches 精确/前缀/包含排序且当前分支优先、branchNameProblem 覆盖
  check-ref-format 的常见拒绝规则）；workspace.ts 增 listLocalBranches、
  workingTreeDirty（status --porcelain）、checkoutBranch（checkout / checkout -b，
  本地与 SSH 两路）；详情卡分支行改为菜单：搜索框 + 分支列表（当前打勾）+
  "New branch…"对话框（名称校验内联提示），选中后 App 先查脏状态，脏则弹
  "Switch to X?" 确认（文案沿原版），确认后 checkout、更新线程 branch、
  刷新 diff 与分支列表。
  偏差（记于此）：原版选择器带上游 ahead/behind 与 worktree 归属，NSH 只列本地
  分支名；切换走当前 checkout（不创建/切换 worktree）；headless 不能 spawn git，
  切换路径仅在真实桌面可验证（纯解析/排序/校验与 UI 菜单有测试）。
  验证：新增 branch picker 两个测试（解析/排序/名称校验；菜单打开、搜索框存在、
  新建分支对话框的空名与非法名提示）。

SnapShot 截屏附件（2026-12-14，P1-d）：
  原版 SnapShot 用系统截屏把图片作为附件塞进 composer（设置面已有 enabled/
  includeAccessibility/快捷键/声音/闪光/动画）。NSH 本轮落地捕获子集：
  agent.ts 增 snapshotArgs（-x -t png <path>，纯函数可测）与
  captureScreenSnapshot（写到数据目录 snapshots/snap-<ts>.png，读回转
  data:image/png;base64，返回 name/mime/size/dataUrl）；nsh.json 的
  process.execute 精确清单加入 /usr/sbin/screencapture；App 的 takeSnapshot
  把结果并入当前线程的附件列表（失败写 agentNote，侧边栏可见）；ThreadView 在
  snapShotSettings.enabled 时于回形针左侧显示相机按钮（aria "Take snapshot"）。
  偏差（记于此）：只截主屏（原版可选窗口/区域）；includeAccessibility、按键组合
  快捷键触发、快门声/闪光/动画未接；测试宿主不能 spawn，捕获路径仅桌面可验证，
  测试覆盖参数与按钮-错误路径。
  验证：新增 snapshot 测试（参数 + 启用后按钮出现、点击上报无法 spawn 的原因）。

Diff 基准分支选择（2026-12-14，P1-b）：
  原版 DiffPanel 的基准是 base-ref 选择器：src/lib/baseRefChoices.ts 把本地分支与同名
  远程分支配对（优先 origin），没有本地对应项的远程分支作为 remote-only 条目列出，
  remote-only 在行尾以图标标注 "Remote only"。NSH 之前只有 Changes/Uncommitted 两个
  作用域。本轮：新增 src/baseRefChoices.ts（buildBaseRefChoices 原样移植配对规则、
  parseRemoteRefs 解析 for-each-ref 输出并跳过 HEAD/符号引用、filterBaseRefChoices
  按小写 token 全含过滤）；workspace.ts 增 listRemoteRefs（本地/SSH），
  loadGitDiffSinceResult 的校验放宽为安全 ref 字符集（commit sha 是子集，仍拒绝
  ".."、前导 "-"、空白等）；右栏作用域菜单在 Commits 之后加 "Base branch" 子菜单
  （首项 "Working tree against HEAD"，分支条目 remote-only 标注、当前基准打勾，
  打开时加载分支列表），选中后以该 ref 为基准重读 diff，作用域标签显示
  "Since <ref>"；diffNote 同步。
  偏差（记于此）：原版基准选择器带搜索输入与本地/远程切换开关（同一 choice 选
  local 或 remote），NSH 取本地优先、无本地时用远程；no base-ref 缓存。
  验证：新增 diff base refs（配对/remote-only/过滤/解析）与 Base 子菜单 UI 两个测试。

终端多分组抽屉（2026-12-14，P1-c）：
  原版 ThreadTerminalDrawer 每个线程可有多个 terminal group，每组有自己的
  pane/分屏；NSH 之前每组恒一个。本轮：持久化结构升级为
  { threadId: { groups: PaneState[], activeGroup } }（单元格 ids/active/orientation/
  sizes 不变），parseTerminalGroups 兼容旧的扁平记录（迁移为单组）、对 activeGroup
  做夹取、sizes 仅在长度与 ids 一致时保留；ThreadView 的 pane 帮助函数改为
  组感知（paneStateOf 取当前组、allPaneIds 跨组生成新 pane id、setPaneState 只改
  当前组），新增 activateGroup / addGroup（最多 4 组，新组一个全新终端）/
  closeGroup（走既有的关闭确认，逐个 kill broker 会话后删组并夹取当前组）；
  抽屉工具栏加组切换行（数字 chip + 新建 + 关闭当前组）。侧边栏终端计数改用
  跨组 pane 总数。
  偏差（记于此）：原版组带名称/颜色与拖拽排序，NSH 只按序号切换；组内布局
  仍是单一分屏方向（沿用既有实现）。
  验证：新增 terminal groups 两个测试（解析/迁移/夹取与 sizes 规则；新建组、
  切换组、关闭组并确认，存储中 groups 变化）。

终端进程标题（2026-12-14，P1-c）：
  原版终端标签显示 pty 的前台子进程名（apps/server/src/terminal/Manager.ts
  terminalWireLabel + deriveSubprocessInspectResult：foreground pgrp 的 comm，
  仅在 hasRunningSubprocess 时使用；空闲回退 packages/shared/src/terminalLabelsCopy.ts
  resolveTerminalSessionLabel 的 "Terminal N"）。NSH 之前标签是静态
  getTerminalLabel(id)。本轮：broker 的 serve 循环每秒取前台进程组
  （os.tcgetpgrp(master)，失败回落 ps -o tpgid= -p <shell pid>），非 shell 自身时读
  /proc/<pid>/comm 或 ps -o comm=，变化时向 attach 客户端发 RS+"TITLE:"+name+NL
  （新客户端接入立即补发当前值）；src/terminalTitle.ts 提供 splitTerminalTitles
  （从输出流剥离控制行，处理跨 chunk 的半截 magic，返回值保留其余字节）与
  terminalTabLabel（空串回退 "Terminal N"，对应原版 idle 判定）；TerminalPane 的
  stdout 先过剥离器再写终端，经 onTitle 上报；ThreadView 存 terminalTitleByPane
  并用于抽屉标签文本与无障碍名。
  偏差（记于此）：本机 pty 才报标题（pipe 回退与 SSH 晚到的前端进程不刷新）；
  轮询间隔 1s（原版随进程表轮询）；控制行借用 RS 前缀（与 RESIZE/KILL 同通道），
  理论上前台程序输出裸 RS+TITLE: 会被吞掉。
  验证：新增 terminal titles 测试（多标题剥离、跨 chunk 半截 magic、未换行标题
  暂存、标签回退）；另用真实 broker 在本机跑 attach 验证：空闲 "" → sleep 作业
  "sleep" → 结束后回 ""（三段 TITLE 行，输出中无残留 RS）。

逐颜色主题编辑器（2026-12-14，P1-d）：
  原版 Appearance 的主题编辑器（ThemeEditorPanel + ThemeColorPicker + themeInspector）按
  颜色角色逐项调色，颜色来自内置主题的 custom 副本。NSH 之前只有导入/导出。本轮：
  theme.ts 增 THEME_COLOR_SCHEMES、THEME_TOKEN_KEYS（LIGHT_VARS 顺序）、
  themeColorLabel（TOKEN_LABELS 覆盖 34 个 token，英文文案入 locales）、
  isThemeColorValue（hex 3/4/6/8、rgb/rgba/hsl/hsla/hwb/lab/lch/oklab/oklch/color/var(--x)、
  常用颜色名；拒绝 ; { } < > 与无数字的函数体）、paletteForScheme（custom 覆盖叠在
  LIGHT/DARK_VARS 上）、withThemeColor（写入/清空单个 token，不动另一套）；
  设置外观页主题行加 "Edit theme colors"（非 custom 时可见，从当前内置主题派生
  customTheme 并切到 custom），custom 横幅下加编辑卡：Light/Dark 切换、两列 token
  行（色块 + 标签 + 覆盖时出现重置钮 + 文本输入），非法输入显示 "That is not a color."
  且不提交（草稿按 scheme:token 暂存，避免输入过程被回写），合法值即时 setTheme。
  偏差（记于此）：原版是 HSV 色轮/滑块 + 透明度与角色高亮，NSH 用文本输入（与
  设置 Scroll 抢占指针手势一致）；无 CSS 编辑器与 VS Code 主题导入。
  验证：新增 theme colors 两个测试（校验/标签/合并/写入清空；从内置主题派生、编辑
  light 与 dark、非法值报错不落库、逐 token 重置只影响当前 scheme）。

语音设置面（2026-12-14，P1-d）：
  原版 Voice 页 = 听写（模式/麦克风/语言/转写模型/云端）+ 朗读（provider/voice/
  speed/language/skipCodeBlocks/backgroundPlayback，常量见
  packages/contracts/src/readAloud.ts：速度 0.75/1/1.25/1.5、skipCodeBlocks 默认 true）。
  NSH 此前只有听写模式与 Speech 可用性两行。本轮落地真实可运行子集：
  src/readAloud.ts（READ_ALOUD_SPEEDS、clampReadAloudSpeed、readAloudWpm 以 say
  默认 175 wpm 乘速度、speakArgs、stripCodeBlocks/plainSpeechText/speechTextFor
  把 markdown 归一成朗读文本并截 8000 字、parseSayVoices 解析 say -v ? 行、
  SPEECH_LANGUAGES 18 个 BCP 47 语言）；persistence.GeneralSettings 增
  speechLanguage、readAloudProvider(off|system)、readAloudVoice、readAloudSpeed、
  readAloudSkipCodeBlocks（全部带解析校验与默认值）；agent.speakText 接
  {voice,speed,skipCodeBlocks} 并走 speakArgs，新增 listSayVoices；
  ThreadView 的 Speech.start 透传 lang、消息朗读按钮按设置朗读；设置 Voice 页加
  听写语言 Select、朗读 provider Select、系统语音 Select（打开页面时加载 say -v ?）、
  速度 Select、跳过代码块开关、Test voice 按钮（失败在行描述里报"此目标上无法朗读"）。
  偏差（记于此）：provider 仅 off/system（无本地模型与 xAI/OpenRouter/ElevenLabs
  合成）；无麦克风选择与顺序、无转写模型/云端转写/转写后处理、无朗读语言
  （say 用语音自带语言）、无 backgroundPlayback 与词级高亮；语言表为静态 18 项
  （原版用 Intl.DisplayNames + Apple 语音语言求交集）；朗读文本归一为轻量 markdown
  清理（原版用 remark AST 生成逐句文本与字符映射）；headless 不能 spawn，朗读与
  say -v 列表仅桌面可验证（测试覆盖参数、语音行解析与失败提示）。
  验证：新增 read aloud helpers（速度夹取/argv/语音解析/代码块与 markdown 归一/语言表）、
  voice settings（各控件落库、跳过代码块默认开→关、Test voice 报不可用）、
  听写语言透传 Speech.start（headless speech fake 的 requests 为
  {"interim":true,"lang":"ja-JP"}）三个测试。

终端退出清扫（2026-12-14，P1-c）：
  原版终端由 server 拥有，App 退出即终止 PTY；NSH 的 broker 是有意常驻的
  （会话跨重启存活），此前退出后孤儿 daemon 只能靠关闭路径或手动 kill。本轮：
  broker serve 循环每轮（0.2s select 后）检查 socket 目录下的 ".terminals-sweep"
  标记，存在则对该 shell 与 pty 前台进程组同时 SIGKILL、删除 socket 并退出
  （attach 客户端随之结束）；src/TerminalPane.tsx 增 terminalSweepMarkerPath（纯函数）、
  sweepTerminalSessions（退出前写标记）、clearTerminalSweepMarker（启动时清除上次残留，
  避免误杀本次恢复的会话）；App 的两条真正退出路径（direct 与二次确认）改为
  quitApplication：先 sweep 再 Application.quit。
  偏差（记于此）：清扫是协作式的（daemon 自检标记，最多 ~1s 延迟），不是父进程
  kill；SSH 会话的远程进程随 ssh 退出由远端 PTY 关闭回收（与原版一致）。
  验证：新增 quit sweep 测试（标记路径与直接退出不出现二次确认提示）；另用真实
  broker 在本机验证：attach 中运行 sleep 97 → 写标记后 socket 消失、sleep 97 进程数
  归零、daemon 进程数归零、attach 正常退出。

用量页多环境合并扫描（2026-12-14，P1-f）：
  原版用量页合并各环境扫描（服务端在每个环境跑同一采集器）。NSH 之前只扫本机，
  页头环境筛选是静态禁用项。本轮：usageScan.ts 增 mergeRawUsageScans（合并各扫描
  的 providers：bucket 拼接、sessions 累加、startMs 取最小/nowMs 取最大、hourly
  取与）与 runRemoteUsageScan（同一 python broker 经 sshExecArgs 以
  "python3 -c <脚本>" 在远端执行、stdin 送 {days}，远端 broker 自己展开 ~，
  180s 超时；workspace.sshExecArgs 改为导出）以及 scanUsageEnvironments
  （本机 + 已启用 SSH 环境并行，返回逐环境 {id,label,scan}）；UsagePage 增
  environments 属性与 envScans/selectedEnv 状态，recompute 按当前环境选择合并后
  聚合（All environments = 合并全部），页头环境菜单改为真实列表（All environments /
  This machine (local scan) / 各环境名，当前项打勾，扫描失败的环境标注 Unavailable，
  触发处加无障碍标签），加载后若所选环境消失回退 All，远端失败显示
  "有 N 个环境无法读取用量"（本机失败仍显示原"无法读取本地用量历史"）。
  偏差（记于此）：远端要求 python3 与 `~` 下的历史目录可读（无远端探测/回退）；
  失败与"无数据"都表现为 null（只能按环境计数上报）；环境按 selected 过滤是合并后
  再聚合，不是逐环境的独立汇总表；SSH 路径在 headless 不可验证（纯合并函数与
  菜单交互有测试）。
  验证：新增 usage merge（合并/空值/hourly 与）与 usage page 环境筛选
  （菜单列出本机、可选、headless 下报告无法读取）两个测试。

PR 自动合并（2026-12-14，P1-f）：
  原版详情动作有 enable-auto-merge/disable-auto-merge（服务端 GraphQL 设置
  autoMergeRequest，菜单二次确认，启用后主按钮显示 Auto-merge）。NSH 之前只有
  三种合并方式。本轮：agent.ts 的 pr view JSON 增 autoMergeRequest，
  parseAutoMergeMethod 归一为 merge/squash/rebase（未知/null → null）；
  新增 autoMergeCommand（"pr merge <n> --repo <repo> --auto" / "--disable-auto"，
  纯函数）与 setPullRequestAutoMerge（ghRun 60s）；GitHubPages 合并菜单在自动合并
  开启时显示 Disable auto-merge（附当前方式），关闭时显示 Enable auto-merge →
  第二次点击变 Confirm auto-merge? 才执行（原版 inline confirm），动作提示
  "已开启/已关闭自动合并"，成功刷新详情与列表；动作行下显示
  "自动合并已开启（{method}）"。
  偏差（记于此）：不传所选合并方式（原版把菜单选中的 method 传给 GraphQL；
  gh CLI 的 --auto 用仓库默认方式）；不区分 merge queue（原版 Remove from queue）；
  无权限预检提示；headless 无 gh，菜单/动作仅桌面可验证（命令构造与解析有测试）。
  验证：新增 auto-merge 测试（--auto/--disable-auto 命令文本、autoMergeRequest
  三种方式与空值解析）。

探针 realpath/shim（2026-12-14，P1-e）：
  原版 localBinaryProbe.isLauncherExecutable 把 mise/volta-shim/aqua-proxy 与
  #! 包装脚本识别为 launcher，并用 realExecutablePath 做缓存指纹。NSH 之前只用发现
  到的路径直接探测。本轮：agent.ts 增 binaryShimName（basename → mise/volta/aqua，
  纯函数）与 resolveBinaryRealPath（zsh 的 ${1:A} 解析软链，4s），probeBinary 在成功
  路径后记录 realPath（与 path 不同才存）并按真实路径 basename 判定 shim；
  ProviderProbe/CachedProviderProbe 增 realPath/shim 并可持久化（parseProviderProbes
  校验）；Provider 版本行在检测到 launcher 时追加"经 X 转发"，并新增
  Installation location 行显示真实路径。
  偏差（记于此）：未读取文件头识别 #! 包装脚本（需 fs 读 home 下的二进制，capability
  未授权）；未做 mise ls/which 归属验证与 brew 前缀确认；未按 size/mtime 指纹做探测
  缓存（仍按时间缓存）；真实探测在 headless 不可验证（纯函数与持久化有测试）。
  验证：新增 provider probes 测试（shim 名识别、mise shim 自身不算 launcher、缓存
  解析 realPath/shim 与非法值归零）。

用量 Limits 多账号池化（2026-12-14，P1-f）：
  原版 collectLimitPools（packages/shared/src/usageLimits.ts）把同一 driver 的多个
  账号按窗口池化：codex 的 id 表示槽位故按 kind 聚合，其他驱动按 kind:id；plan
  容量权重（ChatGPT Plus=1 / Pro 100=5 / Pro 200=20；Claude Pro=1 / Max=5 /
  Ultra=20，仅 session 窗口）用于加权平均使用率。NSH 之前逐账号分段显示。
  本轮：新增 src/usageLimits.ts（limitPlanWeight、limitPoolKey、poolLimitAccounts、
  limitPoolDetail，窗口按 session/weekly/monthly/other 排序，resetsAt 取池内最早，
  unavailable 透传）；UsagePage 的 Limits 先把所有已启用源的成功账号收集起来再池化，
  每个池一张卡（provider 名 + 每个窗口的加权百分比/节奏标记/refill），池内多于一个
  账号时卡底显示 "email 40% · email 60%" 明细行；出错源仍保留逐源的错误卡。
  偏差（记于此）：无重置额度（reset credits）列表与兑换、无池化 popover 的逐账号
  分段条与列布局、无零额度账号占位、无 merge-queue 相关提示；权重表取自原版常量，
  未按账户级 models/workspace 细分；headless 下 limits 源不可达，纯池化数学有测试。
  验证：新增 usage limits 池化测试（加权 57%、窗口并集、单账号不变、权重表、
  codex/其它 pool key、clamp、unavailable 透传）。

PR 失败检查修复（2026-12-14，P1-f）：
  原版详情有 canFixFindings/startFixFindings：勾选 findings 后启动 agent 修复。
  NSH 本轮落地可运行近似：GitHubPages 导出 fixChecksPrompt（纯函数，取 failure/
  action-required 的检查，生成 "Fix the failing checks on pull request #N (url)" +
  逐条 "- name (status) detailsUrl" + 要求读日志、修因、跑检查、总结；无失败返回 null），
  Checks 段末尾在存在失败检查且传入 onFixChecks 时显示 "Fix failing checks" 按钮；
  App 新增 startThreadWithPrompt（newThread(projectId) 后 send(prompt)）并作为
  onFixChecks 传入，点击先关闭 PR 页再新开线程发送。
  偏差（记于此）：一次性提示词而非勾选 findings；不自动附上检查日志正文（只给链接，
  需 agent 自己拉取）；不区分 stack/多 PR；headless 无 gh，按钮仅桌面可见（提示词
  构造有测试）。
  验证：新增 fix failing checks 测试（失败/待处理检查入选、通过项排除、URL 与
  detailsUrl、无失败返回 null、无编号时用 this pull request）。

Bots Kubai 图标选择器（2026-12-14，P1-f）：
  原版创建机器人用 KubaiProjectIcon/KubaiIconPicker（kubai-icons-react）：51 个图标 +
  关键词过滤 + 颜色 palette。NSH 之前机器人行是模板色首字母圆点、无图标。本轮：
  src/kubaiIcons.ts（生成文件，来自原版 node_modules 的 kubai-icons 0.21.1
  dist/icons/*.js 的 markup，51 个名称与关键词对齐 kubaiIconCatalog.ts；提供
  KUBAI_ICON_ENTRIES、filterKubaiIconNames、kubaiIconMarkup（解析包内 var(--ki-*)
  回退色、把 color-mix(in srgb, A p%, B) 与 (A, B p%) 两种形式按权重混成 hex、
  替换 __K__/currentColor）、kubaiIconUri（data:image/svg+xml）、botIconUri、
  kubaiColorHex）；BotRecord 增 icon/iconColor（默认 bot/gray，parseBots 校验），
  创建标签输入 icon/iconColor；设置 Bots 创建对话框加图标区（预览 + 搜索框 +
  51 图标网格 + 18 色 palette），机器人列表行改用该图标（替代首字母圆点）。
  偏差（记于此）：颜色按原版 palette 值但不逐色翻译无障碍名；编辑对话框仍只改
  Name（原版同样仅 Name）；图标来自 0.21.1 的 duotone markup，data URI 里已把
  var/color-mix 预解析为 hex（headless SVG 解码器对部分组合图标仍打印 r 警告，
  但图标数据有效）；无 hover/active 动效（原版有 Kubai motion）。
  验证：新增 kubai icons 测试（目录 51、关键词过滤、data URI 上色、全部 51 个
  图标无 var/color-mix/currentColor 残留、未知图标回退默认 bot、parseBots 默认
  与非法颜色）与 bots UI 测试（搜索过滤后选 rocket、选 rose 色、存储 icon/color）。

探针指纹缓存（2026-12-14，P1-e）：
  原版 localBinaryProbe 用 localBinaryFingerprint（realExecutablePath:size:mtime:ino）
  作为探测缓存键：二进制未变时复用版本结果。NSH 之前每次刷新都跑 --version（登录
  shell，最慢 15s）。本轮：agent.ts 增 localBinaryFingerprint（纯函数，
  路径:size:floor(mtimeMs)，NSH 的 stat 无 inode 记偏差）、ProviderProbe.fingerprint；
  probeProviderBinary 在解析 realPath 后 stat 真实二进制写入指纹，并接受可选
  cached {version,fingerprint}：指纹一致且有缓存版本时跳过 --version（认证类探针
  仍照常执行）；CachedProviderProbe.fingerprint 持久化并在 parseProviderProbes 校验；
  reprobeProviderInstance 与设置页定时 runProbes 传入缓存项。
  偏差（记于此）：无 inode 与启动器 TTL/退避策略（仍按
  providerHealthRefreshInterval 的整体 TTL 刷新）；包装脚本内容变化只能靠 mtime；
  真实探针在 headless 不可验证（指纹与持久化有测试）。
  验证：provider probes 测试补充指纹格式、大小/mtime 变化即变化、缓存解析与非法值归零。

Limits 重置额度提示（2026-12-14，P1-f）：
  原版池化卡显示各账号的 reset credits 并可兑换。NSH 的 hub 采集已解析
  resetCredits（availableCount/nextExpiresAt），但页面未展示。本轮：
  src/usageLimits.ts 的 LimitPool 增 resetCredits（池内 availableCount 求和、
  nextExpiresAt 取最早，无额度则不出现）；UsagePage 在池的说明行追加
  "有 N 次重置额度"（与不可用原因以 · 连接，原版文案的计数形态）。
  偏差（记于此）：只展示不兑换（原版 ResetCreditDialog 需服务端 consume 接口）；
  无到期倒计时文案；headless 下 hub 源不可达（池化聚合有测试）。
  验证：usage limits 池化测试补充额度求和与最早到期、无额度时字段缺省。

Limits 的 ChatGPT 用量入口（2026-12-14，P1-f）：
  原版在 Codex 设置区与用量上限错误横幅放 ChatGptUsageButton（"Manage usage"），
  打开 https://chatgpt.com/#settings/Usage（CHATGPT_USAGE_URL）。NSH 本轮在用量页
  Limits 工具行加同一按钮：仅当已加载的 limits 快照里有 codex 账号时出现，
  点击走 openExternalUrl 打开外部链接；常量 ported 到 src/usageLimits.ts。
  偏差（记于此）：原版还出现在 Codex 设置区与线程用量错误横幅，NSH 只在用量页；
  不内嵌 ChatGPT 页面。验证：池化测试断言常量值（headless 下 limits 源不可达，
  按钮出现条件无法端到端验证）。

PR checks 摘要（2026-12-14，P1-f）：
  原版 checks 弹层带通过/失败计数与 fix-check。NSH 在 Checks 段顶部补一行摘要：
  GitHubPages 导出 pullRequestChecksSummary（纯函数，统计 total/passed/failing/
  pending/actionRequired/skipped/cancelled，空列表返回 null），detailPanel 用
  checksSummaryText 渲染 "N of M checks passed · K failing"，全部通过时用原版
  "All checks have passed" 文案。
  偏差（记于此）：仍是段落内联摘要而非 hover 弹层；无 required checks 标记与
  逐行分组折叠。验证：fix failing checks 测试补充计数（各状态、空列表）。

环境服务（Rust sidecar，2026-12-14）：
  架构决定：源码是「桌面壳 + 本地 server 进程」的客户端/服务端模型
  （apps/desktop 用 DesktopBackendManager 拉起并守护 apps/server；web/移动端都是同一
  server 的客户端）。NSH 之前是单壳 + 直连 opencode serve。本轮开始按源码边界补上
  本地环境服务：
  1) server/ 新 Rust crate（axum 0.7 + tokio + serde，独立 [workspace]）：
     - CLI：--data-dir / --port(0=临时) / --parent-pid；
     - 启动后写 <dataDir>/run/server.json {pid,port,token,version,protocol,started_at_ms}
       （0600），SIGTERM 或 /api/shutdown 或 30s 无认证请求（客户端 5s 心跳）即退出并
       删除运行时文件；
     - 协议 slice 1：GET /.well-known/t3/environment（免认证，环境 id/name/version/
       protocol）、GET /api/health（Bearer）、POST /api/rpc（{method,params} →
       {ok,result|error}；已有 environment.info、echo）、POST /api/shutdown；
     - token 从 /dev/urandom 取 16 字节；单测覆盖免认证就绪、Bearer 校验、RPC 回显与
       未知方法、参数解析。
  2) src/server.ts 客户端：解析候选二进制（数据目录副本 → 仓库 server/target/release
     → debug），复制进 <dataDir>/server/（chmod +x），用
     /bin/zsh -c 'bin=$1; shift; exec "$bin" "$@"' 启动（避开动态可执行路径的
     capability 限制），读运行时文件、校验 protocol，health 探活后置 ready，5s 心跳，
     连续 3 次失败或子进程退出置 unavailable；提供 callEnvironmentServer、
     stop/restart。
  3) App：启动时 startEnvironmentServer，退出路径先 stopEnvironmentServer 再清扫终端
     与退出；设置 → Maintenance → Diagnostics 新增「Environment server」行
     （Running v… on 127.0.0.1:… / Starting… / Stopped. / Unavailable: 原因）与重启按钮；
     Diagnostics 底部说明改为 trace 存储缺失而非“NSH 不跑 server”。
  4) nsh.json：fs.read/write 增加开发用数据目录
     homeDir/Library/Application Support/com.example.t1codensh（dev/测试宿主没有
     dataDir，process.dataDir 为 null，授予后复制与运行时文件可写）。
  验证：cargo test（5 项协议测试）；本机真实进程冒烟：端口/令牌文件、就绪、401/200、
  echo、environment.info、未知方法、shutdown 退出与运行时文件删除；含空格路径的
  zsh exec 形式（/bin/zsh -c 'bin=$1; shift; exec "$bin" "$@"'）同样通过；NSH 侧新增
  environment server 两个测试（运行时文件/URL/RPC 纯函数；Diagnostics 行 headless 报
  Unavailable）。
  偏差（记于此）：nsh test 与 macOS 测试宿主都不能 spawn，端到端 spawn/fetch 仅真实
  nsh run/打包应用可验证；打包产物尚未包含 sidecar 二进制（当前从仓库构建复制，
  打包需另加资源步骤）；环境 id 为 pid+启动时间（源码是随机 id）；只有 slice 1 协议，
  终端/provider/PR/usage 模块尚未迁入。

环境服务 sidecar：终端 PTY 核心（2026-12-14）：
  slice 2 前半：终端会话归属迁到 Rust 服务（源码 apps/server/src/terminal/Manager.ts
  的边界）。server/src/terminal.rs：nix openpty + Command pre_exec（setsid、TIOCSCTTY、
  dup2 0/1/2）拉起 shell，会话按客户端 key 复用（同 key 同进程），512KB 环形回放缓冲 +
  字节序号；读线程阻塞读 master，EIO/EOF 置 exited 并回收退出码；write_input / resize
  （TIOCSWINSZ）/ kill（进程组 SIGKILL + wait）。HTTP 端点（均 Bearer）：
  POST /api/terminal/create {key,argv?,cwd?,cols?,rows?}、/input {key,data}、
  /resize {key,cols,rows}、/kill {key}、GET /api/terminal/output?key&after。
  验证：cargo test 8 项（含新增 HTTP 层 create→input→output→resize→kill 流程与
  cat 回显/回放游标）；真实进程冒烟（release server + curl）：创建 sh+cat 会话、
  输出 session-up、写入 ping-through-pty 出现两次（tty echo + cat）、resize、kill 后
  会话 404、shutdown 退出。
  下一步：TerminalPane 客户端改走 sidecar（轮询 output 或 WS 流），python broker 保留
  回退；之后迁移 provider stdio 会话与 MCP 注入。

环境服务 sidecar：终端客户端接线（2026-12-14）：
  slice 2 后半：TerminalPane 在环境服务 ready 时改走 sidecar 终端端点
  （src/serverTerminal.ts：create/input/resize/kill/output 请求形状与输出解析；
  server.ts 增 environmentFetch + environmentServerReady），50ms 轮询 output
  游标写回终端；抽屉在服务仍 starting 时最多等 1s 再决定，避免半路回退；卸载只停
  轮询与本地键，服务端会话保留供重连；关闭/重启走 /kill（服务端进程组 SIGKILL）。
  python broker 仍是回退（headless、服务不可用）。
  验证：纯函数测试（请求体/输出 URL/解析/非法形状）+ 现有终端测试全过
  （抽屉标签/关闭确认/持久化/侧边栏字形）；真实服务端已被 curl 冒烟覆盖
  （create→output→input→resize→kill→404）。桌面端到端（nsh run）留手动回归。

环境服务 sidecar：安装位置（2026-12-14）：
  打包限制：NSH 的 assets 只包含图片/字体/声音（TSX 导入或 crate 的 assets!），
  不能携带可执行文件；`nsh package` 也不支持额外资源清单。因此 sidecar 二进制目前
  按候选路径发现：<dataDir>/server/ 副本 → ~/.local/bin/t1code-nsh-server（安装位置）
  → 仓库 server/target/release|debug（开发）。发布流程需要一个后置步骤把二进制放到
  ~/.local/bin 或随 .app/Contents/MacOS 一起分发，并在需要时写入 dataDir 副本；
  未安装时 Diagnostics 行会显示“server binary is missing”及构建命令。

环境服务 sidecar：provider 进程 + MCP 注入（2026-12-14）：
  slice 3：provider 进程归属迁到 Rust 服务（源码 apps/server/src/provider 的边界）。
  server/src/provider.rs：按 key 管理子进程（Command + stdout/stderr 泵、80 行输出环、
  listening 行解析 127.0.0.1:port、40s 就绪等待、提前退出带输出报错、stop/restart、
  服务退出时 stop_all）；端点 POST /api/provider/start {key,argv,cwd?,env?,readinessMs}、
  GET /api/provider/status?key、POST /api/provider/stop；cargo test 12 项（含 HTTP
  start/status/stop 与失败 provider 的输出）。
  NSH 侧：src/providerHost.ts（请求体/状态 URL/解析）；agent.ts 在环境服务 ready 时
  用 sidecar 启动 opencode serve（argv 仍是现有 zsh 启动脚本：隔离数据目录、pid 文件、
  OPENCODE_SERVER_PASSWORD），返回 baseUrl 后照旧走健康检查；本地无服务时保留原 spawn。
  stopOpenCodeServer 同步停 sidecar provider。
  MCP 注入：agent.ts 新增 providerMcpServers（App 启动时从本地环境的 Tools 设置
  envSettings["local"].mcpServers 或 MCP_SERVERS_KEY 载入）、buildOpenCodeMcpConfig
  （stdio → {type:"local",command:[cmd,...args],environment}，http → {type:"remote",
  url,headers}；禁用的跳过，值被脱敏（valueRedacted）的服务器跳过），
  providerConfigContent 把 preview client 的配置与 MCP 合并后写进
  OPENCODE_CONFIG_CONTENT（preview 的 mcp 条目优先，避免被用户服务器覆盖）。
  验证：真实服务端 curl 冒烟（env 透传 OPENCODE_CONFIG_CONTENT、listening 端口解析、
  status 输出、stop、失败 provider 报错带 stderr）；TS 纯函数测试（MCP 映射/合并/脱敏/
  请求形状）；nsh check 0。偏差：MCP 变更在 provider 下次启动时生效（原版也是启动时
  组装配置）；打包仍未携带 sidecar 二进制。

环境服务 sidecar：Diagnostics 提供方行（2026-12-14）：
  agent.ts 增 openCodeProviderStatus（running/baseUrl/port/pid/viaServer，记录
  sidecar 返回的 pid），Diagnostics 新增「Agent provider」行：未运行时显示
  "Not running."，运行时显示 "opencode serve · 127.0.0.1:<port> · environment server
  · pid N"（本机 spawn 时不带 environment server）。验证：诊断测试断言 headless 下
  running=false 并显示 Not running.。

环境服务 sidecar：provider 重启按钮（2026-12-14）：
  agent.ts 增 restartOpenCodeProvider（stopOpenCodeServer + 清缓存 + ensureOpenCode），
  用于让 MCP/提供方设置在不重启 App 的情况下生效；Diagnostics 的 Agent provider 行加
  Restart 按钮。验证：诊断测试点击重启后 headless 仍 Not running（无 provider 可起）。

环境服务 sidecar：Usage 扫描（2026-12-14）：
  slice 4：用量历史扫描迁到服务端（源码 apps/server 的 usage readers 边界）。
  server/src/usage.rs：输入 {days, home, dirs}，输出与 python broker 相同的
  {startMs, nowMs, hourly, providers}；来源 Codex sessions JSONL（累计 token 差分）、
  Claude projects JSONL、Pi sessions JSONL、OpenCode legacy storage JSON、
  OpenCode opencode*.db（rusqlite 只读、message/session_message、跨库 message id 去重）；
  1 天按本地小时、其余按本地天分桶（bucket_start 纯函数）。端点 POST /api/usage/scan
  （Bearer，spawn_blocking）。客户端 usageScan.ts 增 runUsageScanViaServer，本机扫描
  改为 sidecar 优先、python broker 回退。
  单测：分桶下取整、Codex 累计→差分、Claude/Pi/OpenCode 三源（含时间窗外 DB 行过滤）。
  偏差：时区分桶用 chrono Local（DST 边界与 python time.localtime 可能差一小时）；
  LiteLLM 定价仍在客户端；远程环境扫描尚未走 sidecar。

对齐源码截图：终端抽屉侧栏 + 新会话标题（2026-12-14）：
  对照原版 ThreadTerminalDrawer：有 2 个以上终端时，右侧出现 144px 终端侧栏
  （顶部拆分/新建/关闭按钮 + 分组列表），而不是 NSH 之前的顶部标签页条与数字分组
  chip；单终端时只有右上浮动工具栏。本轮重写抽屉结构：hasTerminalSidebar
  （跨组终端数 > 1）、showGroupHeaders（多组或任一组多 pane）、分组头（图标 +
  单终端/堆叠/并排 + 数量，点击切换组）、终端行（图标 + 进程名标签 + 关闭，点击切换
  pane 并激活所属组）、浮动工具栏仅在单终端时显示；关闭组内最后一个终端会移除该组
  （多组时），最后一组保留一个新终端；持久化加载不再覆盖加载前的手动分屏。
  新会话标题对齐 DraftHeroProjectHeading：标题改为 "What should we build in {project}?"
  单句（项目名内联），下方仍是 "or start without a project"。
  验证：终端相关 13 个测试全部通过（含改写后的抽屉标签/分组/拖拽/快捷键用例），
  nsh check 0；布局与原版截图一致（侧栏 + 单终端浮动工具栏）。

终端：stray "%"、初始尺寸与分隔线（2026-12-14）：
  现象：每次向右分屏，已有终端出现一行 "%"。排查：抓取 pty 原始字节发现开头是
  zsh 的 PROMPT_SP 序列（反显 "%" + 空格 + "\r \r"），终端本应用回车+空格擦除它；
  NSH 的 Terminal 把该行保留成可见的 "%"。同时原版 TerminalSplitPanes 用 pane 的
  border-l/border-t（1px，active 用 border-border、其余 border-border/70）分隔，
  NSH 之前只有 5px 透明拖拽条，看起来“没有边框”。
  修复：src/terminalOutput.ts 的 stripPromptEolMark（纯函数，剥掉 mark + 尾随空格 +
  "\r \r"），TerminalPane 的 sidecar 轮询、broker stdout/stderr 写入前统一过滤；
  分隔条改为 5px 命中区 + 其中 1px 的 bg-border 线（保留拖拽）；终端启动改为等首帧
  布局尺寸后再创建 pty（broker attach 增加 cols/rows 参数，shell 直接以最终尺寸
  fork，避免启动即 resize），并给 resize 加 80ms 防抖与 <2 行列保护。
  验证：macOS 测试宿主复现 3 pane 时 2 个 "%" → 修复后 count=0，截图三 pane 干净带
  分隔线/侧栏；终端测试 14/14（含新的 stripPromptEolMark 测试）。

详情卡去掉滚动条（2026-12-14）：
  用户反馈右上角详情卡右侧有滚动条。DetailsCard 的 Scroll 改为 scrollbar={false}
  （NSH Scroll 支持关闭平台滚动指示），内容超出仍可滚轮滚动，但不再画滚动条；
  卡片高度仍按内容/可用高度收敛。验证：macOS 测试宿主截图确认右缘干净，nsh check 0。

exec 原语进 sidecar（2026-12-14）：
  源码里 gh/git 这类长任务由 apps/server 执行，客户端只走 RPC；NSH 之前是客户端自己 spawn。
  新增 POST /api/exec（server/src/lib.rs）：argv/cwd/env/stdin/timeoutMs，stdout/stderr
  各截断 8MB，超时返回 timedOut=true，未授权 401，空 argv 400，启动失败 502；
  ExecRequest 加 serde camelCase（与其它端点一致）。客户端 src/serverExec.ts 提供
  execBody / parseExecResult（纯函数）与 execViaServer；src/agent.ts 的 ghRun 在
  sidecar 就绪时走 /api/exec（非零退出与超时按失败处理），否则回退本地 zsh。
  git diff/status 仍是本地快进程，未改（差异极小、避免每次 diff 走一次 HTTP）。
  验证：cargo test（server/）16 passed（新增 exec_runs_commands_with_env_cwd_and_a_timeout：
  回显、env+cwd、退出码 3/stderr、200ms 超时）；TS 新增 environment server exec 测试；
  nsh check 0。

终端输出流式（2026-12-14）：
  源码把终端增量经 WS（GET /ws + 票据）推给客户端，NSH 之前是 50ms HTTP 轮询。
  服务端新增 GET /api/terminal/stream?key&after（axum ws）：每个客户端一条 WS，
  帧为 {seq,data,exited,exitCode}，与轮询共用同一 seq 游标（buffer + total）；
  会话加 tokio Notify，pty reader 每读到一块就 notify_waiters+notify_one，流任务
  先注册再读快照（notify_one 保留许可），2s 无数据发 Ping 以发现断开的客户端，
  进程退出后发完最后一帧即关闭。握手用 Authorization 头（源码用票根），未授权 401。
  客户端 src/serverTerminal.ts 的 openTerminalStream（websocket 模块 + authHeader），
  TerminalPane 优先走流；握手被拒、socket 中途断开（服务重启）自动回退 50ms 轮询，
  游标不变，不丢输出；主动关闭不触发回退。
  验证：cargo test（server/）18 passed（新增 terminal_stream_sends_output_over_a_websocket
  真起 loopback 服务 + tokio-tungstenite 读帧、terminal_stream_refuses_a_wrong_token 401）；
  TS 新增 terminalStreamPath/parseTerminalStreamFrame/serverSocketUrl 用例；
  nsh check 0。桌面端（真实 sidecar + WS）需在 nsh run 手动确认。

sidecar 分发与更新（2026-12-14）：
  NSH 打包只收图片/字体/声音，可执行文件不能随 .app 分发，所以 sidecar 需要后置安装：
  新增 server/install.sh（把 release 二进制拷到 ~/.local/bin/t1code-nsh-server 并 chmod +x，
  也可传入自定义二进制路径），与 serverBinaryCandidates 的查找顺序（data dir → ~/.local/bin
  → 仓库 target/release|debug）配套。
  同时修 ensureServerBinary：之前只要 data dir 里有副本就直接返回，重新构建的 sidecar 会被
  旧副本遮住；现在比较候选的 mtime，更新更晚就替换副本（安装升级也会生效）。
  验证：nsh check 0；sh -n install.sh；全量 250 tests。

新建会话先是草稿、发送后才成为线程记录（2026-12-15）：
  用户反馈：点新建会话立即在侧栏生成记录，与原版不符。原版参考：
  apps/web/src/hooks/useHandleNewThread.ts（新建只开 DraftThreadState 路由，不建服务端线程）、
  apps/web/src/composerDraftStore.ts（DraftThreadState.promotedTo，发送时 markDraftThreadPromoting）、
  apps/web/src/components/sidebar/SidebarDraftBlock.tsx（useSidebarDrafts：草稿仅在 composer 有
  用户内容时列出，行显示 SquarePen + 第一行预览 + Discard；空草稿不上侧栏）。
  NSH 修复：Thread 新增 draft 标记（src/data.ts）；newThread/newThreadOnBranch/newThreadInGroup
  建草稿时置 draft:true 并清掉同项目/同组其它空草稿；侧栏过滤 draft 且无 composer 内容/附件的线程，
  有内容的草稿行以 draft 预览（首行或 "N attachment(s)"，新增 locales 键）替代标题，经
  draftPreviews 传入 SidebarRowLines；startTurn 首发时提升（draft:false，meta 对齐
  markDraftThreadPromoting）；currentPersisted 不落盘草稿；Discard draft 对草稿线程整条移除
  并回退选择。偏差：原版“仅有终端的草稿也列出”未移植（ThreadView 的 pane 状态不在 App 侧栏
  过滤器可见范围内）；草稿行仍复用线程行菜单（原版为单独草稿菜单）。
  验证：nsh check 0；新增 "new thread stays a draft until the first message is sent"；
  env chip 与 keybindings 用例按新语义调整（发送提升后才落盘）；sidebar 17/draft 3 全过。

新建会话先弹选项目（2026-12-15）：
  用户反馈：原版点新建先弹出选项目，NSH 直接在当前项目建草稿。原版参考：
  apps/web/src/shortcuts/chatRouteCommands.ts（chat.new：侧栏限定单项目则直建；
  shouldCreateNewThreadInCurrentProject 为假时 openCommandPalette({open:"new-thread-in"})）、
  apps/web/src/components/Sidebar.logic.ts（shouldCreateNewThreadInCurrentProject /
  resolveScopedNewThreadProjectRef）、apps/web/src/components/CommandPalette.tsx（new-thread-in
  子页：preferred 项目置顶、无项目行按 newThreadNoProjectIndex 插入、⌘1-9 编号跳过无项目行、
  ⌥⌘N 无项目快捷键）、apps/web/src/components/chat/DraftHeroHeadline.tsx（hero 的
  "or start without a project" 按钮与 scratch 标题 "What should we work on?"）。
  NSH 实现：paletteMode 新增 "new-thread-in" 页（返回箭头回根列表、Backspace 空查询返回、
  页脚 Move/Select/Back/Close 提示）；requestNewThread 按原规则决策（侧栏限定单项目直建 →
  开放项目数 ≤1 直建 → 否则开选择器），侧栏两个新建按钮把 scopedProjectId 传入；
  ⌘1-9 在选择器打开时选行、否则仍跳线程；新增 chat.newLocal（⌘⇧N 直建）与
  chat.newWithoutProject（⌥⌘N 无项目；选择器开时选无项目行）命令；No project 建
  __scratch__ 伪项目草稿（dataDir/scratch，allProjects 仅在有线程使用时包含它），
  hero 对 scratch 显示 "What should we work on?" + "No project"，非 scratch 时
  "or start without a project" 可点击切换；newThreadNoProjectIndex 原样移植到
  src/paletteSearch.ts 并加单测。
  偏差：Shift 点击强制开选择器未移植（NSH 按压事件无 shift 状态）；hero 项目下拉
  （DraftHeroProjectPicker）未移植，项目在创建时由选择器决定、之后用侧栏移动菜单；
  scratch 路径为本地 dataDir 而非服务端 scratch root；命令面板根没有原版的
  "New thread in {当前项目}" 直达行（由 ⌘⇧N 覆盖）。
  验证：nsh check 0；macOS 宿主截图核对选择器（返回/搜索/Projects/当前置顶/无项目行/
  ⌘编号/页脚）；new thread 4、palette 6、keybindings 2 全过。

聊天框下方上下文条三选择器对齐（2026-12-15）：
  用户对比截图：NSH 条为静态文本（分支在左、权限点击循环切换带箭头、标题栏另有
  本地/Worktree 芯片），原版为三个选择器。原版参考：
  apps/web/src/components/BranchToolbar.tsx（composer 布局：左工作区选择器、右侧
  分支选择器 ml-auto、末尾 trailing 权限）、BranchToolbarEnvModeSelector.tsx（Workspace
  菜单、locked 静态行）、BranchToolbar.logic.ts（resolveCurrentWorkspaceLabel/
  resolveLockedWorkspaceLabel/resolvePreviousWorktreeLabel）、
  BranchToolbarBranchSelector.tsx（BranchPicker 触发器 "Branch: {branch}"）、
  ComposerContextPermissions.tsx + chat/ComposerFooterControls.tsx 的
  ComposerPermissionsSection + chat/runtimeModeConfig.ts（四模式 Supervised/
  Auto-accept edits/Auto/Full access 及描述/图标）、适配器映射
  CodexAdapterV2.ts（auto = on-request + auto_review + workspaceWrite）、
  ClaudeAdapterV2.ts permissionModeForClaudeRuntimePolicy（auto → "auto"）、
  packages/provider-opencode/src/server/v2/adapter.ts sessionRules（非 full-access
  时仅 auto-accept-edits 放行 edit，auto 与 supervised 同为 ask）。
  NSH 改动：条重排为 [工作区选择器/锁定行][弹性][diff(既有)][分支选择器][权限菜单]；
  工作区菜单含 Current checkout/New worktree/Previous worktree（种子为同项目最近
  worktree 线程，NSH 用列表末尾匹配近似原版 updatedAt 排序）；删除标题栏
  Local/Worktree 芯片与 Worktree 徽章（切换统一进条内菜单）；分支菜单接 App 既有
  branches/loadBranches/switchBranchNow（搜索、当前勾选、创建分支行；
  worktree 草稿只记录分支名，本地草稿与已提升线程直接 checkout）；
  权限改为原版式菜单（分段图标 + 模式名/描述、无箭头触发器图标随模式），
  PermissionMode 新增 "auto" 并贯通 agent 映射（OpenCode 同 supervised 规则、
  Codex auto_review、Claude "auto"、fx 同 auto-edits 的 "auto"）/持久化校验/
  设置默认选择器/ModelPicker MODE_ORDER；"Current checkout" zh 校正为原版
  当前工作副本。
  偏差：权限菜单的 hover 预览未移植（NSH 无 hover 回调，描述恒显当前模式）；
  分支创建对本地草稿即时 checkout（原版发送时由服务端生效）；上下文条可见性
  仍为 NSH 既有（空线程或 composerContext 设置），未按原版 git 仓库判定；
  移动端 @xl 紧凑布局未移植。
  验证：nsh check 0；新增 composer strip 三选择器 UI 用例（工作区菜单、权限菜单
  选 Supervised、分支菜单搜索）；env chip 用例改走条内工作区菜单；macOS 宿主
  截图核对条与权限菜单。

侧边栏标题与新建按钮分工 + 空草稿复用（2026-12-15）：
  用户指出原版两者行为不同、NSH 被统一成同一路径。原版参考：
  apps/web/src/components/sidebar/SidebarChrome.tsx（SidebarBrand 是 Link to="/"，
  aria "T3 Code home"）、apps/web/src/routes/_chat.index.tsx（IndexDraftLanding：
  取 sortScopedProjectsForSidebar(未归档项目, threads, "updated_at")[0] 为最近项目，
  handleNewThread(projectRef, {replace:true})，无项目时 NoProjectsHero）、
  apps/web/src/hooks/useHandleNewThread.ts（复用语义：同逻辑项目已存空草稿时复用并
  重置工作区上下文——已打开则不重置；有内容草稿不复用、新建空草稿位于其侧；
  显式 branch/worktree/envMode 选项优先于默认上下文）、
  apps/web/src/components/Sidebar.tsx handleNewThreadClick（新建按钮决策，上一条）。
  NSH 改动：Sidebar 新增独立 onHome，标题按钮改走 goHome（最近项目=线程列表倒序
  首个命中开放项目的线程近似 updated_at 排序，不经选择器、不理会侧栏 scope；
  无开放项目时回退选择器）；newThread/newThreadInGroup 复用同项目(组)空草稿
  （未打开时重置 envMode/branch 到新草稿默认，已打开保持不变），
  newThreadOnBranch 复用并应用源分支，startThreadWithPrompt 用 fresh 绕过复用。
  偏差：最近项目排序以列表序近似（NSH updatedAt 是展示字符串）；无项目时首页
  Hero（NoProjectsHero）未移植，回退选择器（NSH 恒有种子项目，实际难触发）。
  验证：nsh check 0；新增 "sidebar title goes home..." 与 "new thread reopens
  the project's empty draft" 两条用例；new thread 相关 5 条全过。

新聊天标题生成对齐（2026-12-15）：
  用户提出新聊天开始后线程 title 生成问题。原版参考：
  packages/client-runtime/src/operations/threadTitle.ts（deriveThreadTitleSeed：
  整段归一化、50 字 grapheme 安全截断 + "..."、附件兜底 Attached image/File:、
  fallbackLabels、最终 "New thread"）、apps/web/src/components/ChatView.logic.ts
  deriveComposerSendTitle（terminal/review/annotation fallbackLabels）、
  apps/web/src/components/chat/useComposerSend.ts（发送时把 titleSeed 交给创建：
  thread "thread-title.generate" effect kind "initial"，种子立即成为标题）、
  apps/server/src/orchestration-v2/ThreadTitleRegenerationService.ts +
  packages/provider-core/src/server/threadTitleContext.ts（formatThreadTitleContext
  预算选择 USER:/ASSISTANT: 上下文、生成 "New thread" 视为 unchanged、initial
  重试 2 次指数退避、regenerate 失败保标题）。
  NSH 改动：data.ts 移植 deriveThreadTitleSeed（新 deriveThreadTitle 签名
  (text, attachments, fallbackLabels)，truncateTitle、limitTitleMessage、
  formatThreadTitleContext）；startTurn 提升时即种标题（仅消息为空且标题为
  占位符 Untitled/New thread/空时，对齐 hasTitleSetBeforeFirstMessage）；
  autoTitle 改为仅在配置文本生成模型时于首轮结束后以生成标题替换种子；
  手动重生成在配置模型时只等生成结果（失败保标题并 note），无配置才本地派生；
  生成提示词改用 formatThreadTitleContext 上下文（首轮 USER+ASSISTANT 预算选择）
  并纳入项目名，生成结果为 "New thread" 视为无结果。
  偏差：composer 上下文引用/模型提及未建模（纯文本输入，markdown 链接解包为文字）；
  截断 grapheme 回退仅覆盖扩展符/ZWJ/变体选择器/肤色修饰符（原 UAX29 全量含
  Hangul/prepend 未移植）；assistant citations 不剥离；兜底字符串为英文字面量
  （Attached image/File:/New thread，未走 i18n）；初始生成无重试退避；provider
  提示词形态不同（NSH 单提示词 vs 原版结构化输出）。
  验证：nsh check 0；deriveThreadTitle 单元断言按原算法更新（整段归一化、
  50 字 "..."、附件/兜底种子、context 格式化）；thread management 集成用例
  （发送即以种子为标题、fork/undo 不受影响）通过。
  过程注记：truncateTitle 扩展符正则缺 u 标志曾导致误截断，已修复并有断言覆盖。

项目设置页对齐（2026-12-15）：
  用户对照原版截图（选中项目页 + 未选中列表页）指出 NSH 对不上。原版参考：
  apps/web/src/components/settings/SettingsScopeSentence.tsx（全局作用域句条单一选择器）、
  apps/web/src/components/settings/ProjectsSettings.tsx（未选中：PageEmptyState hero +
  ImportProjectsSection + Your projects + ProjectActionsSettings 殿后）、
  ProjectSettingsPanel.tsx（Alert → Project 卡 → ProjectDefaultsSettings →
  ProjectActionsSettings → ProjectRepositoriesSettings → WorktreeLayout →
  Checkouts → Danger）、ProjectDefaultsSettings.tsx（Model 的 ProviderModelPicker +
  TraitsPicker、Workspace 两选项有效值）、ProjectActionsSettings.tsx（Default actions
  标题/继承说明、空状态行、底部添加行）、ProjectRepositoriesSettings.tsx（每 checkout
  行 + 添加文件夹）。
  NSH 改动：删页面内第二行选择器和面包屑项目段，projId 与全局作用域双向同步
  （列表行点击同写全局作用域）；未选中态重排为 hero（文件夹图标/标题/描述/添加项目）
  → 导入卡 → 你的项目（单行名+路径）→ 默认操作殿后；Actions 卡按原版结构
  （章节头导入菜单、默认作用域标题 Default actions + 继承说明、动作行→空行→添加行
  殿后，描述按作用域切换）；Workspace 行去掉 Inherit 选项、显示有效值标签；
  Model 行无选择时显示全局默认模型名；新增 Repositories 段（当前 checkout 行 +
  添加文件夹）。
  偏差：Choose file（favicon 文件模式）仍未移植（既有偏差，Picker 无路径回传）；
  添加文件夹在 NSH 模型下新建同级项目而非跟踪文件夹；Checkouts 分组选择器与
  移除 checkout 未移植（NSH 无分组模型）；Worktree layout 段缺失（页脚注说明）；
  导入卡打开为添加项目对话框（无 welcome 导入页）；Model 行仍为下拉选择器形态
  （effort 按钮仅在已选模型且目录带 efforts 时出现）。
  验证：nsh check 0；macOS 宿主两态截图与原版逐项核对；settings project actions
  集成用例按新回退路径（全局作用域条）更新并通过。

新会话模型行修正（2026-12-15 续）：原版 ProjectDefaultsSettings 的 Model 行是
ProviderModelPicker 触发器（品牌图标 + 模型名）+ TraitsPicker effort 按钮，
显示有效选择（项目显式值 → 全局默认 → 目录自动默认），NSH 之前是下拉框且
无选择时显示 App default。已改：ModelSelect 新增 displayValue/brandIcon
（触发器品牌图标 + 纯模型名、无箭头），项目行传入有效模型（pd.model →
threadDefaults.model → 目录 connected 默认模型）；effort 按钮在有效模型目录
条目带 efforts 时常显（gauge 图标 + 解析后 effort 标签，descriptor 默认值
优先），选择后存显式模型+effort。偏差：effort 标签解析为近似（目录条目无
descriptor 默认值时取首个非 default effort）；下拉菜单本身仍为 NSH Select
列表形态（非原版模型面板）。

标题种子四项偏差对齐（2026-12-15 续）：原版参考 packages/shared/src/String.ts
（UAX29 全量正则类 + graphemeCutIndex/trimCutPrefix）、composerContextReferences.ts
（CONTEXT_LINK/parse/sanitize）、composerInlineTokens.ts（MENTION_TOKEN_REGEX/
fileLinkMatches/stripTrailingMentionPunctuation）、client-runtime
composerModelMentions.ts、shared assistantCitations.ts + contracts 常量、
ThreadTitleRegenerationService.ts（PROVIDER_REFUSAL 与初始生成重试）。
已对齐：grapheme 全量移植（含 Hangul/Conjunct/RI/emoji ZWJ；QuickJS 支持
\p 类与 u 标志）；上下文引用 collect/replace 移植；文件链接 basename 规则移植；
plain @mentions 转标签；模型提及 collect/trim/slug 移植；助手引文解析移植；
兜底字符串改走 t()；初始生成重试移植（autoTitle 最多 3 次、2s 指数退避、
401/403/forbidden/quota 类拒答不重试，种子在最终失败时保留）。
NSH 特有适配与剩余偏差：@提及去掉 scoped-package 排除（NSH 插入路径常形似
@scope/pkg），手打的 @scope/pkg 与 @handle 在标题中丢 @；围栏跳过为行扫描
（非 remark 解析）；文件链接匹配为单趟正则（非增量匹配器，CJK 边界规则简化）；
引文 href 长度上限在解析层校验（正则无界——QuickJS 量词上限 65535），字段级
Schema 长度上限未全量校验；重试错误分类仅按消息正则（NSH 无 TextGenerationError
类型）。验证：派生单元断言新增 grapheme（组合字符/国旗/ZWJ emoji）、上下文引用、
围栏、文件链接、@提及、模型提及、引文、重试策略与中文兜底用例。

0.1.6 功能对齐（2026-12-15 续）：原版参考 v0.1.5..v0.1.6 全部 feat 提交与
2359643（picker Show more）、85bd3f2（隐藏 Ultrathink）、d6d2433（相邻消息合并）、
00b2d0e（提示框字号）、1d690b4（标题生成中行标记）。先前批次已具备、核对无改动：
项目 pin/归档基础、model+effort 一体选择器、diff 本地提交选择、文件树拖宽、
1Password 与环境变量密钥引用、back/forward 按钮。本轮补齐：
- 提示框跟随界面字号（00b2d0e）：非独立字体时 promptSize = round(interfaceSize*0.875)
  （原版为硬性缩放的 text-sm；NSH 无 root scale，默认 16 仍得 14）。
- About 版本复制（bfb44f）：版本行尾按钮复制版本号（原版内嵌于标签），
  成功/失败走 settings toast（原版为锚定 toast 带错误描述）。
- 选择器 Legacy 改尾行 Show more/Show less（2359643），展开模型在开关上方；
  选中不关 picker 原已对齐。
- 上下文条（961026c）：填充口径 + auto-compact 刻度（catalog 带
  autoCompactThreshold 时显示；现行 OpenCode 目录无此字段，刻度暂缺省——
  原版由 provider snapshot 恒提供）；tooltip 改为已用百分比 + 总量 + 阈值行，
  去掉输入/输出行。
- 标题生成中：App 跟踪初生成（含重试）与手动重生成的线程集合，侧边栏行标题
  55% 不透明度（原版 titleRegeneration 标记）。
- 消息附件形态（e57ae5/1da41f/b8397e5/d6d2433）：图片在气泡上方（原已），
  snapshot 独立画框 208x112，无文本文件改文件卡（类型图标 + 扩展名·大小），
  相邻用户消息紧贴堆叠合并圆角，气泡内文件按类型图标。偏差：NSH 无原生
  音视频组件，音视频走文件卡/芯片；snapshot 无无障碍树内容弹层（附件模型
  不带该数据）；pasted-text/voice-note 来源类型 NSH 不建模（粘贴直接成文本/文件）。
- 项目 pin/archive（ffaa1d）：scope 菜单置顶项目在前 + 归档项目区（恢复按钮），
  线程排序同层按所属项目置顶 tiebreak。偏差：NSH 默认侧边栏无项目文件夹头
  （boring 模式既有偏差），归档区落在 scope 菜单。
- 星标提示（d92c437）：发送计数持久化，>5 次后每会话问一次，Dismiss/Star 后
  永久忽略，gh 查到已加星（pingdotgg/t3code）同样永久忽略；Star 打开原仓库。
- 侧聊（50c1c5）：/side、/btw（菜单与手打 " /side <提示>"）fork 当前线程为
  Side chat 并在侧栏面板中发送（主线程不变）、面板输入可续聊、页签关闭丢弃
  未发送的空 fork、面板可删除当前侧聊线程。偏差：单页签 + 线程 chips（原版
  每侧聊一个页签绑定父面板）、无 Bring back 合并、首轮强制审批近似为侧聊线程
  全程 supervised（NSH 无逐轮模式且面板无权限选择器）、启动失败不自动回收。
范围外/不适用：t3 up 设备向导、t3 service protect、server traces、Pi 导入、
移动端、营销页、Android EAS（NSH 无对应面）；assembly 高亮（be5a887）NSH 依赖
原生 DiffView/Markdown 按路径与围栏语言识别、无 NSH 注册表，文件预览纯文本
（既有简化）；Ultrathink 隐藏（85bd3f2）NSH effort 由目录 traits 驱动、无
Claude 专属过滤面，未改；composer 富文本/Markdown 双模式（f48fb51）NSH 纯文本
即 Markdown 源（既有偏差）；trackpad 滑动导航 NSH 类型面无手势钩子。
验证：nsh check 0；新增星标提示集成用例；model picker 全组、thread management、
sidebar 全组、right panel 全表面、side thread open target 通过；全量结果见提交。

选择器分组回退（2026-12-15 续）：OpenCode 子提供商（opencode 与 opencode-go）
折叠分区是原版 v0.1.6 之后的功能（#29388 subProviderSections）；v0.1.6 原版
为单列表 + 每行来源徽章。NSH 撤掉分区渲染与展开状态，恢复单列表（徽章保留）。
