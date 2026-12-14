//! The local environment server the NSH app talks to. The source architecture
//! (apps/server) is a separate process the desktop shell supervises; this crate
//! is the same boundary for the NSH rewrite.
//!
//! Protocol slice 1: readiness (unauthenticated), health, and an RPC envelope
//! authenticated with the token in the runtime file. Later slices add the
//! terminal, provider, pull-request and usage modules behind the same envelope.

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
use serde_json::{json, Value};

#[cfg(unix)]
pub mod provider;
#[cfg(unix)]
pub mod terminal;
pub mod usage;

/// Bumped when the wire shapes change; the client refuses an unknown one.
pub const PROTOCOL_VERSION: u32 = 1;

/// How long the server may go without an authenticated request before it ends
/// itself (the client heartbeats every few seconds).
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(30);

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
        self.data_dir.join("run").join("server.json")
    }
}

/// The file the client reads to find the port and the token.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RuntimeInfo {
    pub pid: u32,
    pub port: u16,
    pub token: String,
    pub version: String,
    pub protocol: u32,
    pub started_at_ms: u64,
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

fn hostname() -> String {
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

#[derive(Debug, Deserialize)]
struct RpcRequest {
    method: String,
    #[serde(default)]
    params: Value,
}

fn rpc_result(state: &AppState, method: &str, params: &Value) -> Result<Value, String> {
    match method {
        "environment.info" => Ok(json!({
            "environment": state.environment,
            "startedAtMs": state.started_at_ms,
        })),
        "echo" => Ok(params.clone()),
        other => Err(format!("unknown method: {other}")),
    }
}

async fn rpc(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<RpcRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    match rpc_result(&state, &request.method, &request.params) {
        Ok(result) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "result": result })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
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
struct TerminalCreateRequest {
    key: String,
    #[serde(default)]
    argv: Vec<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    cols: Option<u16>,
    #[serde(default)]
    rows: Option<u16>,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct TerminalInputRequest {
    key: String,
    data: String,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct TerminalResizeRequest {
    key: String,
    cols: u16,
    rows: u16,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct TerminalKeyRequest {
    key: String,
}

#[cfg(unix)]
#[derive(Debug, Deserialize)]
struct TerminalOutputQuery {
    key: String,
    #[serde(default)]
    after: u64,
}

#[cfg(unix)]
fn default_shell_argv() -> Vec<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    vec![shell, "-i".to_string()]
}

#[cfg(unix)]
async fn terminal_create(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<TerminalCreateRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let argv = if request.argv.is_empty() {
        default_shell_argv()
    } else {
        request.argv
    };
    match state.terminals.ensure(
        &request.key,
        argv,
        request.cwd.map(PathBuf::from),
        request.cols.unwrap_or(80),
        request.rows.unwrap_or(24),
    ) {
        Ok(session) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "result": { "id": session.id, "pid": session.pid, "key": session.key },
            })),
        ),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": error.to_string() })),
        ),
    }
}

#[cfg(unix)]
async fn terminal_input(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<TerminalInputRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let Some(session) = state.terminals.get(&request.key) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "no session" })),
        );
    };
    match session.write_input(&request.data) {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": error.to_string() })),
        ),
    }
}

#[cfg(unix)]
async fn terminal_resize(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<TerminalResizeRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let Some(session) = state.terminals.get(&request.key) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "no session" })),
        );
    };
    match session.resize(request.cols, request.rows) {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": error.to_string() })),
        ),
    }
}

#[cfg(unix)]
async fn terminal_kill(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<TerminalKeyRequest>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let killed = state.terminals.kill(&request.key);
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "killed": killed })),
    )
}

#[cfg(unix)]
async fn terminal_output(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    axum::extract::Query(query): axum::extract::Query<TerminalOutputQuery>,
) -> impl IntoResponse {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        );
    }
    state.touch();
    let Some(session) = state.terminals.get(&query.key) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "no session" })),
        );
    };
    let snapshot = session.output_after(query.after);
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "result": {
                "seq": snapshot.seq,
                "data": snapshot.data,
                "exited": snapshot.exited,
                "exitCode": snapshot.exit_code,
            },
        })),
    )
}

/// Streams a session's output over a WebSocket: the source streams terminal
/// deltas to its clients, and polling stays as the fallback. Each frame is one
/// snapshot past the client's mark; the socket ends with the session.
#[cfg(unix)]
async fn terminal_stream(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    axum::extract::Query(query): axum::extract::Query<TerminalOutputQuery>,
    upgrade: axum::extract::WebSocketUpgrade,
) -> axum::response::Response {
    if !authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        )
            .into_response();
    }
    state.touch();
    let Some(session) = state.terminals.get(&query.key) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "no session" })),
        )
            .into_response();
    };
    let after = query.after;
    upgrade
        .on_upgrade(move |socket| stream_terminal(session, socket, after))
        .into_response()
}

#[cfg(unix)]
async fn stream_terminal(
    session: Arc<terminal::TerminalSession>,
    mut socket: axum::extract::ws::WebSocket,
    mut after: u64,
) {
    use axum::extract::ws::Message;
    loop {
        // Register first: a chunk that lands between the read and the wait
        // still wakes it (notify_one keeps a permit).
        let notified = session.notify().notified();
        let snapshot = session.output_after(after);
        after = snapshot.seq;
        let frame = json!({
            "seq": snapshot.seq,
            "data": snapshot.data,
            "exited": snapshot.exited,
            "exitCode": snapshot.exit_code,
        })
        .to_string();
        if socket.send(Message::Text(frame)).await.is_err() {
            return;
        }
        if snapshot.exited {
            let _ = socket.close().await;
            return;
        }
        tokio::select! {
            _ = notified => {}
            // A ping also finds a client that went away without a close frame.
            _ = tokio::time::sleep(Duration::from_secs(2)) => {
                if socket.send(Message::Ping(Vec::new())).await.is_err() {
                    return;
                }
            }
        }
    }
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
    let started = tokio::task::spawn_blocking(move || {
        state.providers.start(
            &key,
            request.argv,
            request.cwd.map(PathBuf::from),
            request.env,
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
    };
    match tokio::task::spawn_blocking(move || usage::scan(&scan_request)).await {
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
        .route("/api/health", get(health))
        .route("/api/rpc", post(rpc))
        .route("/api/shutdown", post(shutdown));
    #[cfg(unix)]
    let router = router
        .route("/api/terminal/create", post(terminal_create))
        .route("/api/terminal/input", post(terminal_input))
        .route("/api/terminal/resize", post(terminal_resize))
        .route("/api/terminal/kill", post(terminal_kill))
        .route("/api/terminal/output", get(terminal_output))
        .route("/api/terminal/stream", get(terminal_stream))
        .route("/api/provider/start", post(provider_start))
        .route("/api/provider/status", get(provider_status))
        .route("/api/provider/stop", post(provider_stop));
    let router = router
        .route("/api/usage/scan", post(usage_scan))
        .route("/api/exec", post(exec));
    router.with_state(state)
}

/// Writes the runtime file the client discovers the server by.
pub fn write_runtime_file(config: &ServerConfig, runtime: &RuntimeInfo) -> std::io::Result<()> {
    let path = config.runtime_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(runtime).unwrap_or_default();
    std::fs::write(&path, text)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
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
    use tower::ServiceExt;

    #[cfg(unix)]
    async fn start_test_server() -> (Arc<AppState>, u16) {
        let state = test_state();
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = app(Arc::clone(&state));
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (state, port)
    }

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
    async fn rpc_echoes_and_rejects_unknown_methods() {
        let state = test_state();
        let router = app(state);
        let echo = router
            .clone()
            .oneshot(
                Request::post("/api/rpc")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "method": "echo", "params": { "text": "hi" } }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(echo.status(), StatusCode::OK);
        assert_eq!(body_json(echo).await["result"]["text"], "hi");

        let unknown = router
            .oneshot(
                Request::post("/api/rpc")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "method": "nope" }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unknown.status(), StatusCode::BAD_REQUEST);
        assert_eq!(body_json(unknown).await["ok"], false);
    }

    #[tokio::test]
    async fn rpc_rejects_a_missing_token() {
        let response = app(test_state())
            .oneshot(
                Request::post("/api/rpc")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "method": "echo" }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn terminal_routes_create_input_and_stream_output() {
        let state = test_state();
        let router = app(state);
        let auth = |request: axum::http::request::Builder| {
            request.header(header::AUTHORIZATION, "Bearer secret-token")
        };
        let create = router
            .clone()
            .oneshot(
                auth(Request::post("/api/terminal/create"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "key": "drawer:t1:term-1", "argv": ["/bin/cat"], "cols": 80, "rows": 24 })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create.status(), StatusCode::OK);
        let created = body_json(create).await;
        assert_eq!(created["ok"], true);
        assert_eq!(created["result"]["key"], "drawer:t1:term-1");

        let input = router
            .clone()
            .oneshot(
                auth(Request::post("/api/terminal/input"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "key": "drawer:t1:term-1", "data": "route hello\n" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(input.status(), StatusCode::OK);

        let mut seen = String::new();
        for _ in 0..100 {
            let output = router
                .clone()
                .oneshot(
                    auth(Request::get(
                        "/api/terminal/output?key=drawer:t1:term-1&after=0",
                    ))
                    .body(Body::empty())
                    .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(output.status(), StatusCode::OK);
            let body = body_json(output).await;
            seen = body["result"]["data"].as_str().unwrap_or("").to_string();
            if seen.contains("route hello") {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        assert!(seen.contains("route hello"), "output was {seen:?}");

        let resize = router
            .clone()
            .oneshot(
                auth(Request::post("/api/terminal/resize"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "key": "drawer:t1:term-1", "cols": 120, "rows": 40 }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resize.status(), StatusCode::OK);

        let kill = router
            .oneshot(
                auth(Request::post("/api/terminal/kill"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "key": "drawer:t1:term-1" }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(kill.status(), StatusCode::OK);
        assert_eq!(body_json(kill).await["killed"], true);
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
    async fn terminal_stream_sends_output_over_a_websocket() {
        use tokio_tungstenite::tungstenite::client::IntoClientRequest;

        let (state, port) = start_test_server().await;

        let session = state
            .terminals
            .ensure("stream-key", vec!["/bin/sh".to_string()], None, 80, 24)
            .expect("a session");
        session
            .write_input("printf 'hello-from-stream\\n'\n")
            .unwrap();

        let mut request = format!(
            "ws://127.0.0.1:{port}/api/terminal/stream?key=stream-key&after=0"
        )
        .into_client_request()
        .unwrap();
        request.headers_mut().insert(
            header::AUTHORIZATION,
            "Bearer secret-token".parse().unwrap(),
        );
        let (mut socket, _) = tokio_tungstenite::connect_async(request).await.unwrap();

        // The first frame carries what the shell wrote before the socket
        // opened; later ones carry it once it arrives.
        use futures_util::StreamExt;
        let mut frames = String::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        while !frames.contains("hello-from-stream") {
            let next = tokio::time::timeout_at(deadline, socket.next())
                .await
                .expect("a frame before the deadline");
            match next {
                Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) => {
                    frames.push_str(&text);
                }
                Some(Ok(tokio_tungstenite::tungstenite::Message::Close(_))) | None => break,
                Some(Ok(_)) => {}
                Some(Err(error)) => panic!("the socket failed: {error}"),
            }
        }
        assert!(frames.contains("hello-from-stream"), "frames: {frames}");
        state.terminals.kill_all();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn terminal_stream_refuses_a_wrong_token() {
        use tokio_tungstenite::tungstenite::client::IntoClientRequest;

        let (state, port) = start_test_server().await;
        state
            .terminals
            .ensure("stream-key", vec!["/bin/sh".to_string()], None, 80, 24)
            .expect("a session");

        let mut request = format!(
            "ws://127.0.0.1:{port}/api/terminal/stream?key=stream-key&after=0"
        )
        .into_client_request()
        .unwrap();
        request.headers_mut().insert(
            header::AUTHORIZATION,
            "Bearer wrong-token".parse().unwrap(),
        );
        let error = tokio_tungstenite::connect_async(request)
            .await
            .expect_err("the handshake must be refused");
        match error {
            tokio_tungstenite::tungstenite::Error::Http(response) => {
                assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
            }
            other => panic!("unexpected error: {other}"),
        }
        state.terminals.kill_all();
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
