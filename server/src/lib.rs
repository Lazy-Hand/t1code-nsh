//! The local environment server the NSH app talks to. The source architecture
//! (apps/server) is a separate process the desktop shell supervises; this crate
//! is the same boundary for the NSH rewrite.
//!
//! Module boundaries mirror the source's apps/server for the slices this
//! sidecar owns: environment readiness plus launcher supervision
//! (launcherWatch, serverOwnership), terminal sessions, provider processes,
//! usage-history scans, and command execution. The source's typed WS RPC
//! surface is not recreated; the NSH client speaks these loopback HTTP
//! routes instead, authenticated with the token in the runtime file.
//! The readiness-proof route mirrors the source's desktopReadinessProof
//! (HMAC-SHA256 over a challenge, keyed by the runtime token).

use std::collections::BTreeMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::Sha256;

#[cfg(unix)]
pub mod provider;
pub mod codex_tier;
#[cfg(unix)]
pub mod opencode;
pub mod pull_request;
#[cfg(unix)]
pub mod rpc;
#[cfg(unix)]
pub mod terminal;
pub mod usage;

/// Bumped when the wire shapes change; the client refuses an unknown one.
pub const PROTOCOL_VERSION: u32 = 1;

/// How long the server may go without an authenticated request before it ends
/// itself (the client heartbeats every few seconds).
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(30);

/// Distinct exit code when another server already owns the data dir
/// (contracts desktopBootstrap.ts SERVER_EXIT_CODE_STATE_DIR_OWNED), so a
/// supervisor stops restarting an already-owned server.
pub const SERVER_EXIT_CODE_STATE_DIR_OWNED: i32 = 78;

/// Launcher-loss poll and shutdown grace, verbatim from the source's
/// launcherWatch defaults (2s poll, 5s grace before a forced exit).
pub const LAUNCHER_POLL_INTERVAL: Duration = Duration::from_secs(2);
pub const LAUNCHER_SHUTDOWN_GRACE: Duration = Duration::from_secs(5);

/// Desktop readiness proof, verbatim from the source's shared
/// desktopReadinessProof: where a backend launched without a control
/// channel proves which launch it belongs to.
pub const DESKTOP_READINESS_PROOF_PATH: &str = "/.well-known/t3/desktop-readiness";
pub const DESKTOP_READINESS_CHALLENGE_PARAM: &str = "challenge";
pub const DESKTOP_READINESS_CHALLENGE_MAX_LENGTH: usize = 128;

/// HMAC-SHA256(secret, "t3-desktop-readiness:<challenge>") hex — the
/// source's desktopReadinessProof derivation.
pub fn desktop_readiness_proof(secret: &str, challenge: &str) -> String {
    let mut mac =
        Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("an HMAC key of any size");
    mac.update(format!("t3-desktop-readiness:{challenge}").as_bytes());
    mac.finalize()
        .into_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// True when the launcher pid captured at startup no longer matches the
/// current parent pid (launcherWatch: any parent change signals launcher
/// loss; pid <= 1 means an init-launched backend, which is skipped).
pub fn launcher_lost(launcher_pid: u32, parent_pid: u32) -> bool {
    launcher_pid > 1 && parent_pid != launcher_pid
}

/// The current parent pid (0 where the platform does not report one).
#[cfg(unix)]
pub fn current_ppid() -> u32 {
    let pid = unsafe { libc::getppid() };
    if pid > 0 { pid as u32 } else { 0 }
}

#[cfg(not(unix))]
pub fn current_ppid() -> u32 {
    0
}

#[derive(Clone, Debug)]
pub struct ServerConfig {
    pub data_dir: PathBuf,
    pub port: u16,
    pub version: String,
}

impl ServerConfig {
    pub fn new(data_dir: PathBuf, port: u16) -> Self {
        Self {
            data_dir,
            port,
            version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }

    pub fn runtime_path(&self) -> PathBuf {
        self.data_dir.join("run").join("server-runtime.json")
    }
}

fn default_schema_version() -> u32 {
    1
}

/// The persisted runtime state (source: serverRuntimeState's
/// PersistedServerRuntimeState fields, plus the NSH client's token and
/// protocol extension fields). The client reads it to find the port.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RuntimeInfo {
    #[serde(rename = "version", default = "default_schema_version")]
    pub schema_version: u32,
    pub pid: u32,
    #[serde(rename = "ownerId", default)]
    pub owner_id: String,
    #[serde(default)]
    pub host: String,
    pub port: u16,
    pub token: String,
    #[serde(rename = "serverVersion", default)]
    pub version: String,
    pub protocol: u32,
    pub started_at_ms: u64,
    #[serde(rename = "startedAt", default)]
    pub started_at: String,
    /// Loopback origin of this launch.
    #[serde(default)]
    pub origin: String,
}

/// What readiness (/.well-known/t3/environment) answers, as the source's
/// desktop backend readiness check does.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EnvironmentInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub protocol: u32,
}

pub struct AppState {
    pub config: ServerConfig,
    pub token: String,
    pub environment: EnvironmentInfo,
    pub started_at_ms: u64,
    pub last_seen_ms: AtomicU64,
    /// Notified when the server should stop (client request or idle).
    pub shutdown: tokio::sync::Notify,
    /// PTY sessions this server owns (the source's terminal Manager).
    #[cfg(unix)]
    pub terminals: terminal::TerminalRegistry,
    /// Agent CLI processes this server owns (the source's provider drivers).
    #[cfg(unix)]
    pub providers: provider::ProviderRegistry,
    /// OpenCode serve instances this server owns (discovery, lifecycle,
    /// HTTP gateway; source OpenCodeRuntime).
    #[cfg(unix)]
    pub opencode: Arc<opencode::OpenCodeRegistry>,
}

impl AppState {
    pub fn new(config: ServerConfig, token: String) -> Arc<Self> {
        let started_at_ms = now_ms();
        let environment = EnvironmentInfo {
            id: format!("env-{}-{}", std::process::id(), started_at_ms),
            name: hostname(),
            version: config.version.clone(),
            protocol: PROTOCOL_VERSION,
        };
        Arc::new(Self {
            config,
            token,
            environment,
            started_at_ms,
            last_seen_ms: AtomicU64::new(started_at_ms),
            shutdown: tokio::sync::Notify::new(),
            #[cfg(unix)]
            terminals: terminal::TerminalRegistry::new(),
            #[cfg(unix)]
            providers: provider::ProviderRegistry::new(),
            #[cfg(unix)]
            opencode: Arc::new(opencode::OpenCodeRegistry::default()),
        })
    }

    fn touch(&self) {
        self.last_seen_ms.store(now_ms(), Ordering::Relaxed);
    }

    /// How long since the last authenticated request.
    pub fn idle_for(&self) -> Duration {
        let seen = self.last_seen_ms.load(Ordering::Relaxed);
        Duration::from_millis(now_ms().saturating_sub(seen))
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn hostname() -> String {
    std::env::var("HOSTNAME")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "this machine".to_string())
}

/// A 128-bit token from /dev/urandom (the client sends it as a bearer token);
/// a time- and pid-derived fallback where that file is unreadable.
pub fn new_token() -> String {
    if let Ok(mut file) = std::fs::File::open("/dev/urandom") {
        let mut bytes = [0u8; 16];
        if file.read_exact(&mut bytes).is_ok() {
            return bytes.iter().map(|byte| format!("{byte:02x}")).collect();
        }
    }
    format!("{:016x}{:08x}", now_ms(), std::process::id())
}

fn authorized(state: &AppState, headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::AUTHORIZATION) else {
        return false;
    };
    let Ok(value) = value.to_str() else {
        return false;
    };
    let Some(token) = value.strip_prefix("Bearer ") else {
        return false;
    };
    token == state.token
}

async fn readiness(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.environment.clone())
}

#[derive(Debug, Deserialize)]
struct ReadinessProofQuery {
    #[serde(default)]
    challenge: Option<String>,
}

/// Answers only a well-formed challenge (source: layerDesktopReadinessProofRoute):
/// no challenge, or one over 128 chars, is a 404 with an empty body.
async fn readiness_proof(
    State(state): State<Arc<AppState>>,
    axum::extract::Query(query): axum::extract::Query<ReadinessProofQuery>,
) -> impl IntoResponse {
    let challenge = query.challenge.unwrap_or_default();
    if challenge.is_empty() || challenge.len() > DESKTOP_READINESS_CHALLENGE_MAX_LENGTH {
        return (StatusCode::NOT_FOUND, String::new()).into_response();
    }
    (
        StatusCode::OK,
        desktop_readiness_proof(&state.token, &challenge),
    )
        .into_response()
}

async fn health(State(state): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        );
    }
    state.touch();
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "version": state.config.version,
            "protocol": PROTOCOL_VERSION,
            "uptimeMs": now_ms().saturating_sub(state.started_at_ms),
            "environmentId": state.environment.id,
        })),
    )
}

async fn shutdown(State(state): State<Arc<AppState>>, headers: HeaderMap) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false })));
    }
    state.touch();
    state.shutdown.notify_one();
    (StatusCode::OK, Json(json!({ "ok": true })))
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProviderStartRequest {
    key: String,
    argv: Vec<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    env: Vec<(String, String)>,
    #[serde(default)]
    readiness_ms: Option<u64>,
    #[serde(default, rename = "mcpServers")]
    mcp_servers: Option<serde_json::Map<String, Value>>,
    #[serde(default, rename = "previewContent")]
    preview_content: Option<String>,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct ProviderKeyRequest {
    key: String,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct ProviderStatusQuery {
    key: String,
}

#[cfg(unix)]
async fn provider_start(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<ProviderStartRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let readiness =
        std::time::Duration::from_millis(request.readiness_ms.unwrap_or(40_000).min(180_000));
    let key = request.key.clone();
    let mut env = request.env;
    if request.mcp_servers.is_some() || request.preview_content.is_some() {
        if let Some(content) = provider::opencode_config_content(
            request.preview_content.as_deref(),
            request.mcp_servers.as_ref(),
        ) {
            env.retain(|(name, _)| name != "OPENCODE_CONFIG_CONTENT");
            env.push(("OPENCODE_CONFIG_CONTENT".to_string(), content));
        }
    }
    let started = tokio::task::spawn_blocking(move || {
        state.providers.start(
            &key,
            request.argv,
            request.cwd.map(PathBuf::from),
            env,
            readiness,
        )
    })
    .await;
    match started {
        Ok(Ok(session)) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "result": {
                    "key": session.key,
                    "pid": session.pid,
                    "port": session.port(),
                    "baseUrl": session.port().map(|port| format!("http://127.0.0.1:{port}")),
                },
            })),
        ),
        Ok(Err(error)) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "ok": false, "error": error })),
        ),
        Err(error) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "ok": false, "error": format!("provider task failed: {error}") })),
        ),
    }
}

#[cfg(unix)]
async fn provider_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    axum::extract::Query(query): axum::extract::Query<ProviderStatusQuery>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    match state.providers.get(&query.key) {
        Some(session) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "result": {
                    "pid": session.pid,
                    "port": session.port(),
                    "exited": session.exited(),
                    "output": session.output(),
                },
            })),
        ),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "no provider" })),
        ),
    }
}

#[cfg(unix)]
async fn provider_stop(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<ProviderKeyRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let stopped = state.providers.stop(&request.key);
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "stopped": stopped })),
    )
}

#[derive(Debug, Deserialize, Default)]
struct UsageDirsRequest {
    #[serde(default, rename = "codexHome")]
    codex_home: Option<String>,
    #[serde(default, rename = "claudeDir")]
    claude_dir: Option<String>,
    #[serde(default, rename = "opencodeData")]
    opencode_data: Option<String>,
    #[serde(default, rename = "museHome")]
    muse_home: Option<String>,
    #[serde(default, rename = "grokHome")]
    grok_home: Option<String>,
    #[serde(default, rename = "antigravityData")]
    antigravity_data: Option<String>,
    #[serde(default, rename = "piDir")]
    pi_dir: Option<String>,
}

impl From<UsageDirsRequest> for usage::UsageDirs {
    fn from(request: UsageDirsRequest) -> Self {
        usage::UsageDirs {
            codex_home: request.codex_home,
            claude_dir: request.claude_dir,
            opencode_data: request.opencode_data,
            pi_dir: request.pi_dir,
            muse_home: request.muse_home,
            grok_home: request.grok_home,
            antigravity_data: request.antigravity_data,
        }
    }
}

#[derive(Debug, Deserialize)]
struct UsageScanRequest {
    days: i64,
    #[serde(default)]
    home: Option<String>,
    #[serde(default)]
    dirs: UsageDirsRequest,
    /// Per-million-token rates by model (the client already fetched and
    /// cached the LiteLLM table); when present, buckets come back priced.
    #[serde(default)]
    rates: std::collections::BTreeMap<String, usage::ModelRates>,
    #[serde(default)]
    overrides: std::collections::BTreeMap<String, usage::ModelRates>,
    #[serde(default, rename = "cursorApiKey")]
    cursor_api_key: String,
    #[serde(default, rename = "fromMemory")]
    from_memory: bool,
    #[serde(default, rename = "maxStaleMs")]
    max_stale_ms: Option<i64>,
    #[serde(default, rename = "sinceDay")]
    since_day: Option<String>,
    #[serde(default, rename = "untilDay")]
    until_day: Option<String>,
    #[serde(default, rename = "timeZone")]
    time_zone: Option<String>,
    #[serde(default)]
    resolution: Option<String>,
    #[serde(default, rename = "sinceTime")]
    since_time: Option<String>,
    #[serde(default, rename = "untilTime")]
    until_time: Option<String>,
    #[serde(default)]
    provisional: bool,
    #[serde(default, rename = "awaitRefresh")]
    await_refresh: bool,
    #[serde(default, rename = "ifRevision")]
    if_revision: Option<String>,
    #[serde(default, rename = "modelFilter")]
    model_filter: Option<Value>,
    #[serde(default, rename = "startMs")]
    start_ms: Option<i64>,
    #[serde(default, rename = "untilMs")]
    until_ms: Option<i64>,
    #[serde(default)]
    ssh: Option<UsageSshRequest>,
    #[serde(default)]
    instances: Option<Vec<UsageInstanceRequest>>,
}

#[derive(Debug, Clone, Deserialize)]
struct UsageSshRequest {
    target: String,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default, rename = "identityFile")]
    identity_file: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsageInstanceRequest {
    instance_id: String,
    driver: String,
    provider: String,
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    usage_access: Option<String>,
    #[serde(default, rename = "cursorApiKey")]
    cursor_api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UsageOverridesRequest {
    #[serde(default)]
    overrides: std::collections::BTreeMap<String, usage::ModelRates>,
}

async fn usage_overrides_get(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let stored = usage::load_persisted_overrides(
        Some(&state.config.data_dir.join("run")),
    );
    let mut overrides = serde_json::Map::new();
    for (model, rates) in stored {
        overrides.insert(
            model,
            json!({
                "input": rates.input,
                "output": rates.output,
                "cacheRead": rates.cache_read,
                "cacheWrite": rates.cache_write,
            }),
        );
    }
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "result": { "overrides": overrides } })),
    )
}

async fn usage_overrides_post(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<UsageOverridesRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    usage::save_persisted_overrides(
        &state.config.data_dir.join("run"),
        &request.overrides,
    );
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "result": { "overrides": request.overrides.len() } })),
    )
}

async fn usage_scan(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<UsageScanRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let home = request
        .home
        .filter(|value| !value.trim().is_empty())
        .or_else(|| std::env::var("HOME").ok())
        .unwrap_or_default();
    let scan_request = usage::ScanRequest {
        days: request.days,
        home,
        dirs: request.dirs.into(),
        cache_dir: Some(state.config.data_dir.join("run")),
        rates: request.rates,
        overrides: request.overrides,
        cursor_api_key: request.cursor_api_key.clone(),
        from_memory: request.from_memory,
        max_stale_ms: request.max_stale_ms,
        since_day: request.since_day.clone(),
        until_day: request.until_day.clone(),
        time_zone: request.time_zone.clone(),
        resolution: request.resolution.clone(),
        since_time: request.since_time.clone(),
        until_time: request.until_time.clone(),
        provisional: request.provisional,
        await_refresh: request.await_refresh,
        if_revision: request.if_revision.clone(),
        model_filter: request.model_filter.clone(),
        start_ms_override: request.start_ms,
        until_ms_override: request.until_ms,
        ssh: request.ssh.as_ref().map(|ssh| usage::RemoteScanTarget {
            target: ssh.target.clone(),
            port: ssh.port,
            identity_file: ssh.identity_file.clone(),
        }),
        instances: request.instances.as_ref().map(|list| {
            list.iter()
                .map(|inst| usage::UsageInstanceRef {
                    instance_id: inst.instance_id.clone(),
                    driver: inst.driver.clone(),
                    provider: inst.provider.clone(),
                    enabled: inst.enabled,
                    usage_access: inst.usage_access.clone(),
                    cursor_api_key: inst.cursor_api_key.clone(),
                })
                .collect()
        }),
        ..Default::default()
    };
    let remote = scan_request.ssh.is_some();
    match tokio::task::spawn_blocking(move || {
        if remote {
            usage::scan_remote(&scan_request)
        } else {
            usage::scan(&scan_request)
        }
    })
    .await {
        Ok(result) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "result": result })),
        ),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": format!("usage scan failed: {error}") })),
        ),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecRequest {
    argv: Vec<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    env: Vec<(String, String)>,
    #[serde(default)]
    stdin: Option<String>,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

/// Runs one command for the app (source: the server runs gh/git and other
/// long tasks). The output is capped like the app's own process module.
async fn exec(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<ExecRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "ok": false, "error": "unauthorized" })));
    }
    state.touch();
    if request.argv.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "ok": false, "error": "an empty command" })));
    }
    let timeout = std::time::Duration::from_millis(request.timeout_ms.unwrap_or(120_000).min(600_000));
    let mut command = tokio::process::Command::new(&request.argv[0]);
    command
        .args(&request.argv[1..])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .stdin(if request.stdin.is_some() {
            std::process::Stdio::piped()
        } else {
            std::process::Stdio::null()
        })
        .kill_on_drop(true);
    if let Some(dir) = request.cwd.as_ref() {
        command.current_dir(dir);
    } else {
        command.current_dir(&state.config.data_dir);
    }
    for (name, value) in &request.env {
        command.env(name, value);
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "ok": false, "error": format!("cannot start {}: {error}", request.argv[0]) })),
            )
        }
    };
    if let Some(input) = request.stdin.as_ref() {
        if let Some(mut stdin) = child.stdin.take() {
            use tokio::io::AsyncWriteExt;
            let _ = stdin.write_all(input.as_bytes()).await;
            let _ = stdin.shutdown().await;
        }
    }
    const MAX_OUTPUT: usize = 8 * 1024 * 1024;
    match tokio::time::timeout(timeout, child.wait_with_output()).await {
        Ok(Ok(output)) => {
            let mut stdout = output.stdout;
            let mut stderr = output.stderr;
            stdout.truncate(MAX_OUTPUT);
            stderr.truncate(MAX_OUTPUT);
            (
                StatusCode::OK,
                Json(json!({
                    "ok": true,
                    "result": {
                        "code": output.status.code(),
                        "stdout": String::from_utf8_lossy(&stdout),
                        "stderr": String::from_utf8_lossy(&stderr),
                        "timedOut": false,
                    },
                })),
            )
        }
        Ok(Err(error)) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "ok": false, "error": format!("the command failed to run: {error}") })),
        ),
        Err(_) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "result": { "code": null, "stdout": "", "stderr": "", "timedOut": true },
            })),
        ),
    }
}

/// The router, with the state it needs.
pub fn app(state: Arc<AppState>) -> Router {
    let router = Router::new()
        .route("/.well-known/t3/environment", get(readiness))
        .route(DESKTOP_READINESS_PROOF_PATH, get(readiness_proof))
        .route("/api/health", get(health))
        .route("/api/shutdown", post(shutdown))
        .route("/api/pull-requests/diff", post(pull_request::diff_handler));
    #[cfg(unix)]
    let router = router
        .route("/ws", get(rpc::ws_handler))
        .route("/api/provider/start", post(provider_start))
        .route("/api/provider/status", get(provider_status))
        .route("/api/provider/stop", post(provider_stop));
    let router = router
        .route("/api/usage/scan", post(usage_scan))
        .route("/api/usage/overrides", get(usage_overrides_get).post(usage_overrides_post))
        .route("/api/exec", post(exec));
    router.with_state(state)
}

/// The ownership lock file (source: serverOwnership — an exclusive
/// transaction on server-owner.sqlite, held for the server's lifetime;
/// the OS releases it when the process exits, even on SIGKILL).
pub fn owner_lock_path(config: &ServerConfig) -> PathBuf {
    config.data_dir.join("run").join("server-owner.sqlite")
}

/// The held ownership lock. Dropping it ends the transaction and closes
/// the database, releasing the lock.
#[derive(Debug)]
pub struct OwnerLock {
    path: PathBuf,
    #[cfg(unix)]
    identity: (u64, u64),
    #[cfg(unix)]
    #[allow(dead_code)]
    conn: rusqlite::Connection,
    #[cfg(not(unix))]
    _private: (),
}

impl OwnerLock {
    pub fn path(&self) -> &PathBuf {
        &self.path
    }

    /// The (dev, ino) identity captured at acquire (unix; (0, 0) elsewhere).
    pub fn identity(&self) -> (u64, u64) {
        #[cfg(unix)]
        {
            self.identity
        }
        #[cfg(not(unix))]
        {
            (0, 0)
        }
    }

    /// Whether the lock file is still the inode taken at acquire — a
    /// replaced file means another server may share this data dir.
    pub fn identity_intact(&self) -> bool {
        #[cfg(unix)]
        {
            identity_of_path(&self.path) == Some(self.identity)
        }
        #[cfg(not(unix))]
        {
            true
        }
    }
}

#[cfg(unix)]
fn identity_of_path(path: &PathBuf) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::metadata(path).ok()?;
    Some((meta.dev(), meta.ino()))
}

fn already_owned_error() -> std::io::Error {
    std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "the data dir is already owned by a running server",
    )
}

/// Takes the ownership lock for the data dir (source openOwnershipLock):
/// create the file if needed, BEGIN EXCLUSIVE with a short busy timeout
/// (an idle launcher probes the lock), then recheck the file identity.
#[cfg(unix)]
pub fn acquire_owner_lock(config: &ServerConfig) -> std::io::Result<OwnerLock> {
    let path = owner_lock_path(config);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let before = match identity_of_path(&path) {
        Some(identity) => identity,
        None => {
            std::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .open(&path)?;
            identity_of_path(&path)
                .ok_or_else(|| std::io::Error::other("cannot stat the ownership lock"))?
        }
    };
    let conn = rusqlite::Connection::open(&path)
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    conn.busy_timeout(Duration::from_millis(250))
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    match conn.execute_batch("BEGIN EXCLUSIVE;") {
        Ok(()) => {}
        Err(rusqlite::Error::SqliteFailure(err, _))
            if matches!(
                err.code,
                rusqlite::ffi::ErrorCode::DatabaseBusy
                    | rusqlite::ffi::ErrorCode::DatabaseLocked
            ) =>
        {
            return Err(already_owned_error());
        }
        Err(error) => return Err(std::io::Error::other(error.to_string())),
    }
    if identity_of_path(&path) != Some(before) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            "the ownership lock was replaced during acquire",
        ));
    }
    Ok(OwnerLock {
        path,
        identity: before,
        conn,
    })
}

#[cfg(not(unix))]
pub fn acquire_owner_lock(config: &ServerConfig) -> std::io::Result<OwnerLock> {
    Ok(OwnerLock {
        path: owner_lock_path(config),
        _private: (),
    })
}

/// Writes the runtime file the client discovers the server by.
pub fn write_runtime_file(config: &ServerConfig, runtime: &RuntimeInfo) -> std::io::Result<()> {
    let path = config.runtime_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(runtime).unwrap_or_default();
    // Atomic write (source: writeFileStringAtomically): a reader never
    // sees a half-written runtime file; permissions land before the rename.
    let tmp_path = path.with_extension(format!("tmp-{}", std::process::id()));
    std::fs::write(&tmp_path, &text)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&tmp_path, &path)?;
    Ok(())
}

/// Reads the runtime file (the client side of the same contract).
pub fn read_runtime_file(config: &ServerConfig) -> Option<RuntimeInfo> {
    let text = std::fs::read_to_string(config.runtime_path()).ok()?;
    serde_json::from_str(&text).ok()
}

/// Removes the runtime file when the server ends.
pub fn remove_runtime_file(config: &ServerConfig) {
    let _ = std::fs::remove_file(config.runtime_path());
}

/// Parses PATH-style args: --data-dir <path> --port <n> [--parent-pid <n>].
pub fn parse_args(args: &[String]) -> Result<(PathBuf, u16, Option<u32>), String> {
    let mut map: BTreeMap<String, String> = BTreeMap::new();
    let mut index = 0;
    while index < args.len() {
        let key = &args[index];
        if !key.starts_with("--") {
            return Err(format!("unexpected argument: {key}"));
        }
        let value = args
            .get(index + 1)
            .ok_or_else(|| format!("missing value for {key}"))?;
        map.insert(key.trim_start_matches("--").to_string(), value.clone());
        index += 2;
    }
    let data_dir = map
        .get("data-dir")
        .map(PathBuf::from)
        .ok_or_else(|| "missing --data-dir".to_string())?;
    let port = map
        .get("port")
        .map(|value| {
            value
                .parse::<u16>()
                .map_err(|_| "invalid --port".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    let parent_pid = map
        .get("parent-pid")
        .map(|value| {
            value
                .parse::<u32>()
                .map_err(|_| "invalid --parent-pid".to_string())
        })
        .transpose()?;
    Ok((data_dir, port, parent_pid))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    fn test_state() -> Arc<AppState> {
        let dir = std::env::temp_dir().join(format!("nsh-server-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).ok();
        AppState::new(ServerConfig::new(dir, 0), "secret-token".to_string())
    }

    async fn body_json(response: axum::response::Response) -> Value {
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    }

    #[tokio::test]
    async fn readiness_needs_no_token() {
        let response = app(test_state())
            .oneshot(
                Request::get("/.well-known/t3/environment")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = body_json(response).await;
        assert_eq!(body["protocol"], PROTOCOL_VERSION);
        assert!(body["id"].as_str().unwrap_or("").starts_with("env-"));
    }

    #[tokio::test]
    async fn readiness_proof_answers_only_a_well_formed_challenge() {
        let missing = app(test_state())
            .oneshot(
                Request::get(DESKTOP_READINESS_PROOF_PATH)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);

        // HMAC-SHA256("secret-token", "t3-desktop-readiness:test-challenge")
        // in hex, computed independently of this crate.
        let ok = app(test_state())
            .oneshot(
                Request::get(format!(
                    "{DESKTOP_READINESS_PROOF_PATH}?challenge=test-challenge"
                ))
                .body(Body::empty())
                .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok.status(), StatusCode::OK);
        let bytes = ok.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(
            String::from_utf8_lossy(&bytes),
            "1b52563145df816e714148f23cde9e320335382b18baffa06adf1b5ce814b8a6"
        );

        let long = "x".repeat(129);
        let too_long = app(test_state())
            .oneshot(
                Request::get(format!(
                    "{DESKTOP_READINESS_PROOF_PATH}?challenge={long}"
                ))
                .body(Body::empty())
                .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(too_long.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn health_requires_the_bearer_token() {
        let state = test_state();
        let router = app(state.clone());
        let unauthorized = router
            .clone()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);
        let authorized = router
            .oneshot(
                Request::get("/api/health")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(authorized.status(), StatusCode::OK);
        let body = body_json(authorized).await;
        assert_eq!(body["ok"], true);
        assert_eq!(body["protocol"], PROTOCOL_VERSION);
    }

    #[tokio::test]
    async fn removed_rpc_route_answers_404() {
        // The stub RPC envelope had no client caller; the typed routes
        // below are the whole surface now.
        let response = app(test_state())
            .oneshot(
                Request::post("/api/rpc")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "method": "echo" }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn launcher_loss_detects_a_parent_change() {
        assert!(!launcher_lost(100, 100));
        assert!(launcher_lost(100, 1));
        assert!(launcher_lost(100, 101));
        // Init-launched backends (pid <= 1) are skipped, as in the source.
        assert!(!launcher_lost(1, 1));
        assert!(!launcher_lost(0, 5));
    }

    #[cfg(unix)]
    #[test]
    fn owner_lock_excludes_a_second_server() {
        let dir = std::env::temp_dir().join(format!(
            "nsh-server-lock-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        let config = ServerConfig::new(dir.clone(), 0);
        let first = acquire_owner_lock(&config).unwrap();
        let second = acquire_owner_lock(&config);
        assert_eq!(
            second.unwrap_err().kind(),
            std::io::ErrorKind::AlreadyExists
        );
        drop(first);
        // The kernel releases the flock asynchronously on some setups;
        // poll briefly instead of requiring it in the same instant.
        let mut released = false;
        for _ in 0..50 {
            if acquire_owner_lock(&config).is_ok() {
                released = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(released);
        std::fs::remove_dir_all(&dir).ok();
    }


    #[tokio::test]
    async fn exec_runs_commands_with_env_cwd_and_a_timeout() {
        let state = test_state();
        let router = app(state);
        let auth = |request: axum::http::request::Builder| {
            request.header(header::AUTHORIZATION, "Bearer secret-token")
        };
        let run = |body: Value| {
            let router = router.clone();
            async move {
                let response = router
                    .oneshot(
                        auth(Request::post("/api/exec"))
                            .header(header::CONTENT_TYPE, "application/json")
                            .body(Body::from(body.to_string()))
                            .unwrap(),
                    )
                    .await
                    .unwrap();
                body_json(response).await
            }
        };
        let echoed = run(json!({ "argv": ["/bin/echo", "hi"] })).await;
        assert_eq!(echoed["result"]["code"], 0);
        assert_eq!(echoed["result"]["stdout"], "hi\n");

        // pwd prints the resolved path (macOS /var is a link to /private/var).
        let dir = std::fs::canonicalize(std::env::temp_dir())
            .unwrap_or_else(|_| std::env::temp_dir());
        let with_env = run(json!({
            "argv": ["/bin/sh", "-c", "printf '%s:%s' \"$FOO\" \"$(pwd)\""],
            "env": [["FOO", "bar"]],
            "cwd": dir.to_string_lossy(),
        }))
        .await;
        assert_eq!(
            with_env["result"]["stdout"].as_str().unwrap_or(""),
            format!("bar:{}", dir.display())
        );

        let failed = run(json!({ "argv": ["/bin/sh", "-c", "echo boom >&2; exit 3"] })).await;
        assert_eq!(failed["result"]["code"], 3);
        assert_eq!(failed["result"]["stderr"], "boom\n");

        let timed_out = run(json!({
            "argv": ["/bin/sh", "-c", "sleep 5"],
            "timeoutMs": 200,
        }))
        .await;
        assert_eq!(timed_out["result"]["timedOut"], true);
    }



    #[cfg(unix)]
    #[tokio::test]
    async fn provider_routes_start_status_and_stop() {
        let state = test_state();
        let router = app(state);
        let auth = |request: axum::http::request::Builder| {
            request.header(header::AUTHORIZATION, "Bearer secret-token")
        };
        let start = router
            .clone()
            .oneshot(
                auth(Request::post("/api/provider/start"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "key": "opencode",
                            "argv": ["/bin/sh", "-c", "echo 'listening on http://127.0.0.1:46123'; sleep 30"],
                            "readinessMs": 5000,
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(start.status(), StatusCode::OK);
        let body = body_json(start).await;
        assert_eq!(body["result"]["port"], 46123);
        assert_eq!(body["result"]["baseUrl"], "http://127.0.0.1:46123");

        let status = router
            .clone()
            .oneshot(
                auth(Request::get("/api/provider/status?key=opencode"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(status.status(), StatusCode::OK);
        assert_eq!(body_json(status).await["result"]["exited"], false);

        let stop = router
            .oneshot(
                auth(Request::post("/api/provider/stop"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "key": "opencode" }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(body_json(stop).await["stopped"], true);
    }

    #[test]
    fn args_parse_data_dir_port_and_parent() {
        let args: Vec<String> = [
            "--data-dir",
            "/tmp/x",
            "--port",
            "14196",
            "--parent-pid",
            "42",
        ]
        .iter()
        .map(|value| value.to_string())
        .collect();
        let (dir, port, parent) = parse_args(&args).unwrap();
        assert_eq!(dir, PathBuf::from("/tmp/x"));
        assert_eq!(port, 14196);
        assert_eq!(parent, Some(42));
        assert!(parse_args(&["--nope".to_string()]).is_err());
    }
}
