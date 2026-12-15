//! The typed WebSocket RPC endpoint (source: apps/server/src/ws.ts on /ws).
//! Frame shapes are the Effect RPC protocol vocabulary (effect/rpc
//! RpcMessage) over the JSON serialization layer the source uses
//! (RpcSerialization.layerJson): Request/Ack/Interrupt/Ping from the
//! client, Chunk/Exit/Pong back. Method names and payloads are the
//! contracts WS_METHODS terminal.* set plus server.probe; the ack
//! window and frame-parts splitting mirror shared/socketFrameParts and
//! terminal/OutputProtocol.
//!
//! One deliberate deviation: `sequence` on terminal events is the
//! session's output byte cursor, where the source stamps an event
//! counter. The NSH client consumes the same attach contract either
//! way (snapshot floor + incremental cursor), and no other client
//! speaks to this server.

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Query, State, WebSocketUpgrade};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{mpsc, Mutex};

use crate::terminal::{
    registry_key_for, retain_terminal_snapshot_history, take_chunk_str,
    terminal_sequence_state_after, TerminalSession, DEFAULT_TERMINAL_ID, SEQUENCE_GROUND,
};
use crate::AppState;

pub const ORCHESTRATION_PROTOCOL_VERSION: &str = "2";
const MAX_SOCKET_ACK_WINDOW: usize = 4;
/// OutputProtocol: at most 8 pending chunks or 64 KiB unacked per stream.
const MAX_PENDING_CHUNKS: usize = 8;
const MAX_PENDING_BYTES: usize = 64 * 1024;
const EVENT_OVERHEAD: usize = 128;
/// socketHeartbeat: a Pong frame after 20s idle.
const SOCKET_HEARTBEAT_INTERVAL: Duration = Duration::from_secs(20);
/// socketFrameParts: WebSocket messages arrive whole; parts cap at 48 KiB.
const SOCKET_FRAME_PART_BYTES: usize = 48 * 1024;
/// Snapshot history retention default (contracts
/// DEFAULT_MAX_TERMINAL_BUFFER_BYTES).
const DEFAULT_MAX_HISTORY_BYTES: usize = 512 * 1024;
/// contracts TERMINAL_WRITE_MAX_LENGTH, in UTF-16 code units.
const TERMINAL_WRITE_MAX_LENGTH: usize = 65_536;

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RpcParams {
    pub token: Option<String>,
    pub orchestration_protocol: Option<String>,
    pub ack_window: Option<String>,
    pub frame_parts: Option<String>,
}

/// parseSocketAckWindow: missing/invalid is 1, clamped to 1..=4.
fn parse_ack_window(value: Option<&str>) -> usize {
    match value {
        Some(text) if !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit()) => {
            text.parse::<usize>().unwrap_or(1).clamp(1, MAX_SOCKET_ACK_WINDOW)
        }
        _ => 1,
    }
}

/// splitSocketFrame: string frames longer than one part travel as
/// consecutive parts, every part but the last prefixed with U+001E.
pub fn split_socket_frame(frame: &str) -> Vec<String> {
    if frame.len() <= SOCKET_FRAME_PART_BYTES {
        return vec![frame.to_string()];
    }
    let prefix = char::from_u32(0x1e).unwrap();
    let mut parts = Vec::new();
    let mut cur = String::new();
    let mut cur_bytes = prefix.len_utf8();
    for ch in frame.chars() {
        let size = ch.len_utf8();
        if cur_bytes + size > SOCKET_FRAME_PART_BYTES {
            parts.push(format!("{prefix}{cur}"));
            cur = String::new();
            cur_bytes = prefix.len_utf8();
        }
        cur.push(ch);
        cur_bytes += size;
    }
    parts.push(cur);
    parts
}

struct StreamHandle {
    ack_tx: mpsc::UnboundedSender<()>,
    cancelled: AtomicBool,
}

type Streams = Arc<Mutex<HashMap<String, Arc<StreamHandle>>>>;
type Sender = mpsc::UnboundedSender<String>;

static CONNECTION_COUNTER: AtomicU64 = AtomicU64::new(1);

/// GET /ws — the RPC upgrade (source: ws.ts HttpRouter.add("GET", "/ws")).
pub async fn ws_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<RpcParams>,
    upgrade: WebSocketUpgrade,
) -> Response {
    if params.orchestration_protocol.as_deref() != Some(ORCHESTRATION_PROTOCOL_VERSION) {
        return (
            StatusCode::UPGRADE_REQUIRED,
            Json(json!({
                "code": "orchestration_protocol_incompatible",
                "message": format!(
                    "Update this client to one that supports orchestration protocol {ORCHESTRATION_PROTOCOL_VERSION}."
                ),
                "orchestrationProtocolVersion": 2,
            })),
        )
            .into_response();
    }
    let header_token = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    let authed = header_token == Some(state.token.as_str())
        || params.token.as_deref() == Some(state.token.as_str());
    if !authed {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        )
            .into_response();
    }
    state.touch();
    let ack_window = parse_ack_window(params.ack_window.as_deref());
    let frame_parts = params.frame_parts.as_deref() == Some("1");
    upgrade
        .on_upgrade(move |socket| handle_socket(socket, state, ack_window, frame_parts))
        .into_response()
}

async fn handle_socket(
    socket: axum::extract::ws::WebSocket,
    state: Arc<AppState>,
    ack_window: usize,
    frame_parts: bool,
) {
    use axum::extract::ws::Message;
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let writer = tokio::spawn(async move {
        while let Some(text) = rx.recv().await {
            if frame_parts {
                for part in split_socket_frame(&text) {
                    if sender.send(Message::Text(part)).await.is_err() {
                        return;
                    }
                }
            } else if sender.send(Message::Text(text)).await.is_err() {
                return;
            }
        }
    });
    let heartbeat_tx = tx.clone();
    let heartbeat = tokio::spawn(async move {
        loop {
            tokio::time::sleep(SOCKET_HEARTBEAT_INTERVAL).await;
            if heartbeat_tx.send("{\"_tag\":\"Pong\"}".to_string()).is_err() {
                return;
            }
        }
    });
    let streams: Streams = Arc::new(Mutex::new(HashMap::new()));
    let conn_id = format!(
        "conn-{}-{}",
        std::process::id(),
        CONNECTION_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let part_prefix = char::from_u32(0x1e).unwrap();
    let mut pending_parts = String::new();
    while let Some(next) = receiver.next().await {
        let Ok(message) = next else { break };
        let text = match message {
            Message::Text(text) => text,
            Message::Binary(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Message::Ping(_) => {
                let _ = tx.send("{\"_tag\":\"Pong\"}".to_string());
                continue;
            }
            Message::Pong(_) => continue,
            Message::Close(_) => break,
        };
        state.touch();
        let frame_text = if frame_parts && text.starts_with(part_prefix) {
            pending_parts.push_str(&text[part_prefix.len_utf8()..]);
            continue;
        } else if frame_parts && !pending_parts.is_empty() {
            let whole = format!("{pending_parts}{text}");
            pending_parts.clear();
            whole
        } else {
            text
        };
        let Ok(frame) = serde_json::from_str::<Value>(&frame_text) else {
            continue;
        };
        match frame.get("_tag").and_then(Value::as_str) {
            Some("Request") => {
                let state = Arc::clone(&state);
                let tx = tx.clone();
                let streams = Arc::clone(&streams);
                let conn_id = conn_id.clone();
                tokio::spawn(async move {
                    handle_request(state, tx, streams, conn_id, ack_window, frame).await;
                });
            }
            Some("Ack") => {
                let key = id_key(frame.get("requestId"));
                let handle = streams.lock().await.get(&key).cloned();
                if let Some(handle) = handle {
                    let _ = handle.ack_tx.send(());
                }
            }
            Some("Interrupt") => {
                let key = id_key(frame.get("requestId"));
                if let Some(handle) = streams.lock().await.remove(&key) {
                    handle.cancelled.store(true, Ordering::Relaxed);
                }
            }
            Some("Ping") => {
                let _ = tx.send("{\"_tag\":\"Pong\"}".to_string());
            }
            Some("Eof") => break,
            _ => {}
        }
    }
    heartbeat.abort();
    writer.abort();
}

fn id_key(id: Option<&Value>) -> String {
    match id {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        Some(other) => other.to_string(),
        None => String::new(),
    }
}

fn send_frame(tx: &Sender, frame: Value) {
    let _ = tx.send(frame.to_string());
}

fn send_exit_success(tx: &Sender, id: &Value, value: Value) {
    send_frame(
        tx,
        json!({"_tag": "Exit", "requestId": id, "exit": {"_tag": "Success", "value": value}}),
    );
}

fn send_exit_fail(tx: &Sender, id: &Value, error: Value) {
    send_frame(
        tx,
        json!({"_tag": "Exit", "requestId": id, "exit": {"_tag": "Failure", "cause": [{"_tag": "Fail", "error": error}]}}),
    );
}

fn send_chunk(tx: &Sender, id: &Value, values: Vec<Value>) {
    send_frame(tx, json!({"_tag": "Chunk", "requestId": id, "values": values}));
}

fn req_str<'a>(payload: &'a Value, key: &str) -> Option<&'a str> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
}

fn payload_ids(payload: &Value) -> (String, String) {
    (
        req_str(payload, "threadId").unwrap_or("").to_string(),
        req_str(payload, "terminalId").unwrap_or(DEFAULT_TERMINAL_ID).to_string(),
    )
}

fn lookup_error(thread_id: &str, terminal_id: &str) -> Value {
    json!({"_tag": "TerminalSessionLookupError", "threadId": thread_id, "terminalId": terminal_id})
}

fn default_shell_argv() -> Vec<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    vec![shell, "-i".to_string()]
}

struct AttachView {
    supports_sequence_state: bool,
    after_sequence: Option<u64>,
    generation: Option<String>,
    max_history_bytes: usize,
}

impl AttachView {
    fn from_payload(payload: &Value) -> Self {
        Self {
            supports_sequence_state: payload
                .get("supportsSnapshotSequenceState")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            after_sequence: payload.get("afterSequence").and_then(Value::as_u64),
            generation: payload
                .get("sessionGeneration")
                .and_then(Value::as_str)
                .map(str::to_string),
            max_history_bytes: payload
                .get("maxHistoryBytes")
                .and_then(Value::as_u64)
                .map(|n| n as usize)
                .unwrap_or(DEFAULT_MAX_HISTORY_BYTES),
        }
    }
}

/// Builds the contracts TerminalSessionSnapshot for a session, honoring
/// the attach view (incremental delta + history retention).
fn snapshot_value(session: &TerminalSession, view: &AttachView) -> Value {
    let full = session.output_after(0);
    let total = full.seq;
    let generation = session.generation_string();
    let incremental = view.after_sequence.is_some()
        && view.generation.as_deref() == Some(generation.as_str());
    let (history, sequence_state) = if incremental {
        let after = view.after_sequence.unwrap_or(0);
        let oldest = total.saturating_sub(full.data.len() as u64);
        let start_total = after.max(oldest);
        let start_byte = (start_total - oldest) as usize;
        let initial = terminal_sequence_state_after(0, &full.data, 0, start_byte);
        retain_terminal_snapshot_history(
            initial,
            &full.data[start_byte..],
            view.max_history_bytes,
            view.supports_sequence_state,
        )
    } else {
        retain_terminal_snapshot_history(
            SEQUENCE_GROUND,
            &full.data,
            view.max_history_bytes,
            view.supports_sequence_state,
        )
    };
    let cwd = session
        .cwd
        .as_ref()
        .map(|path| path.to_string_lossy().into_owned())
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| std::env::var("HOME").unwrap_or_else(|_| "/".to_string()));
    let mut snapshot = json!({
        "threadId": session.thread_id,
        "terminalId": session.terminal_id,
        "cwd": cwd,
        "worktreePath": null,
        "status": if session.exited() { "exited" } else { "running" },
        "pid": session.pid,
        "history": history,
        "exitCode": full.exit_code,
        "exitSignal": null,
        "label": session.key.chars().take(128).collect::<String>(),
        "updatedAt": chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        "sequence": total,
        "sessionGeneration": generation,
        "cols": session.grid().0,
        "rows": session.grid().1,
    });
    if incremental {
        snapshot["incremental"] = json!(true);
    }
    if let Some(state) = sequence_state {
        snapshot["historySequenceState"] = json!(state);
    }
    snapshot
}

fn terminal_open(state: &AppState, payload: &Value) -> Result<Value, Value> {
    let (thread_id, terminal_id) = payload_ids(payload);
    if thread_id.is_empty() {
        return Err(json!({"_tag": "TerminalError", "message": "threadId is required"}));
    }
    let Some(cwd_text) = req_str(payload, "cwd") else {
        return Err(json!({"_tag": "TerminalCwdNotFoundError", "cwd": ""}));
    };
    let cwd = PathBuf::from(cwd_text);
    match cwd.metadata() {
        Err(_) => {
            return Err(json!({"_tag": "TerminalCwdNotFoundError", "cwd": cwd_text}));
        }
        Ok(meta) if !meta.is_dir() => {
            return Err(json!({"_tag": "TerminalCwdNotDirectoryError", "cwd": cwd_text}));
        }
        _ => {}
    }
    let cols = payload
        .get("cols")
        .and_then(Value::as_u64)
        .unwrap_or(80)
        .clamp(1, 1000) as u16;
    let rows = payload
        .get("rows")
        .and_then(Value::as_u64)
        .unwrap_or(24)
        .clamp(1, 500) as u16;
    let argv: Vec<String> = payload
        .get("argv")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<String>>()
        })
        .filter(|items| !items.is_empty())
        .unwrap_or_else(default_shell_argv);
    let key = registry_key_for(&thread_id, &terminal_id);
    let session = state
        .terminals
        .ensure(&key, argv, Some(cwd), cols, rows)
        .map_err(|error| json!({"_tag": "TerminalError", "message": error.to_string()}))?;
    let view = AttachView {
        supports_sequence_state: false,
        after_sequence: None,
        generation: None,
        max_history_bytes: DEFAULT_MAX_HISTORY_BYTES,
    };
    Ok(snapshot_value(&session, &view))
}

fn terminal_write(
    state: &AppState,
    conn_id: &str,
    payload: &Value,
) -> Result<Value, Value> {
    let (thread_id, terminal_id) = payload_ids(payload);
    let Some(session) = state.terminals.get_by_ids(&thread_id, &terminal_id) else {
        return Err(lookup_error(&thread_id, &terminal_id));
    };
    let data = payload.get("data").and_then(Value::as_str).unwrap_or("");
    let write_error = |cause: &str| {
        json!({
            "_tag": "TerminalWriteError",
            "threadId": thread_id,
            "terminalId": terminal_id,
            "terminalPid": session.pid,
            "cause": cause,
        })
    };
    if data.encode_utf16().count() > TERMINAL_WRITE_MAX_LENGTH {
        return Err(write_error("write exceeds TERMINAL_WRITE_MAX_LENGTH"));
    }
    if let Some(expected) = payload.get("expectedPid").and_then(Value::as_u64) {
        if expected != u64::from(session.pid) || session.exited() {
            return Err(json!({"_tag": "TerminalProcessChangedError"}));
        }
    }
    if session.exited() {
        return Ok(Value::Null);
    }
    let bracketed = payload.get("bracketedPaste").and_then(Value::as_str);
    let plain = payload.get("plainWrite").and_then(Value::as_str);
    let phase_name = bracketed.or(plain);
    let is_bracketed = bracketed.is_some();
    if phase_name.is_some()
        && (payload.get("binary").and_then(Value::as_bool).unwrap_or(false)
            || payload.get("reply").and_then(Value::as_bool).unwrap_or(false)
            || (is_bracketed && plain.is_some()))
    {
        return Err(write_error("Invalid split terminal write"));
    }
    let phase = phase_name.map(|name| (name, is_bracketed));
    session
        .write_phased(conn_id, data, phase)
        .map_err(|error| write_error(&error.to_string()))?;
    Ok(Value::Null)
}

fn chunk_charge(event: &Value) -> usize {
    EVENT_OVERHEAD + serde_json::to_string(event).map(|s| s.len()).unwrap_or(0)
}

async fn send_stream_event(
    tx: &Sender,
    id: &Value,
    event: Value,
    window: &mut VecDeque<usize>,
) -> bool {
    let charge = chunk_charge(&event);
    send_chunk(tx, id, vec![event]);
    window.push_back(charge);
    true
}

async fn run_terminal_stream(
    state: Arc<AppState>,
    tx: Sender,
    streams: Streams,
    id: Value,
    payload: Value,
    observe_only: bool,
) {
    let id_key = id_key(Some(&id));
    let (thread_id, terminal_id) = payload_ids(&payload);
    let key = registry_key_for(&thread_id, &terminal_id);
    let mut session = state.terminals.get(&key);
    if session.is_none() && !observe_only {
        let resume = payload.get("resume").and_then(Value::as_bool).unwrap_or(false);
        let has_cwd = req_str(&payload, "cwd").is_some();
        let restart = payload
            .get("restartIfNotRunning")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if resume && !has_cwd && !restart {
            send_chunk(
                &tx,
                &id,
                vec![json!({"type": "closed", "threadId": thread_id, "terminalId": terminal_id})],
            );
            send_exit_success(&tx, &id, Value::Null);
            return;
        }
        if has_cwd || restart {
            match terminal_open(&state, &payload) {
                Ok(_) => session = state.terminals.get(&key),
                Err(error) => {
                    send_exit_fail(&tx, &id, error);
                    return;
                }
            }
        }
    }
    let Some(session) = session else {
        send_exit_fail(&tx, &id, lookup_error(&thread_id, &terminal_id));
        return;
    };
    let (ack_tx, mut ack_rx) = mpsc::unbounded_channel::<()>();
    let handle = Arc::new(StreamHandle {
        ack_tx,
        cancelled: AtomicBool::new(false),
    });
    streams.lock().await.insert(id_key.clone(), Arc::clone(&handle));
    let cleanup = |streams: Streams, id_key: String| async move {
        streams.lock().await.remove(&id_key);
    };

    let view = AttachView::from_payload(&payload);
    let snapshot = snapshot_value(&session, &view);
    let mut after = snapshot.get("sequence").and_then(Value::as_u64).unwrap_or(0);
    let mut window: VecDeque<usize> = VecDeque::new();
    let snapshot_event = json!({"type": "snapshot", "snapshot": snapshot});
    if !send_stream_event(&tx, &id, snapshot_event, &mut window).await {
        cleanup(streams, id_key).await;
        return;
    }
    let mut event_cursor = session.last_event_id();
    loop {
        if handle.cancelled.load(Ordering::Relaxed) {
            break;
        }
        while let Ok(()) = ack_rx.try_recv() {
            window.pop_front();
        }
        let window_full = window.len() >= MAX_PENDING_CHUNKS
            || window.iter().sum::<usize>() >= MAX_PENDING_BYTES;
        if window_full {
            tokio::select! {
                ack = ack_rx.recv() => {
                    if ack.is_none() { break; }
                    window.pop_front();
                }
                _ = tokio::time::sleep(Duration::from_millis(100)) => {}
            }
            continue;
        }
        let events = session.events_after(event_cursor);
        if let Some((event_id, event)) = events.first() {
            let is_closed = event.get("type").and_then(Value::as_str) == Some("closed");
            event_cursor = *event_id;
            if !send_stream_event(&tx, &id, event.clone(), &mut window).await {
                break;
            }
            if is_closed {
                send_exit_success(&tx, &id, Value::Null);
                cleanup(streams, id_key).await;
                return;
            }
            continue;
        }
        let current = session.output_after(after);
        if !current.data.is_empty() {
            let chunk = take_chunk_str(&current.data, MAX_PENDING_BYTES).to_string();
            after += chunk.len() as u64;
            let event = json!({
                "type": "output",
                "threadId": thread_id,
                "terminalId": terminal_id,
                "sequence": after,
                "data": chunk,
            });
            if !send_stream_event(&tx, &id, event, &mut window).await {
                break;
            }
            continue;
        }
        if session.exited() {
            let event = json!({
                "type": "exited",
                "threadId": thread_id,
                "terminalId": terminal_id,
                "exitCode": current.exit_code,
                "exitSignal": null,
            });
            send_stream_event(&tx, &id, event, &mut window).await;
            send_exit_success(&tx, &id, Value::Null);
            cleanup(streams, id_key).await;
            return;
        }
        tokio::select! {
            _ = session.notify().notified() => {}
            ack = ack_rx.recv() => {
                if ack.is_none() { break; }
                window.pop_front();
            }
            _ = tokio::time::sleep(Duration::from_secs(2)) => {}
        }
    }
    cleanup(streams, id_key).await;
}

async fn run_provider_lines(
    state: Arc<AppState>,
    tx: Sender,
    streams: Streams,
    id: Value,
    payload: Value,
) {
    let id_key = id_key(Some(&id));
    let key = payload
        .get("key")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let Some(session) = state.providers.get(&key) else {
        send_exit_fail(
            &tx,
            &id,
            json!({"_tag": "ProviderError", "message": "no provider session"}),
        );
        return;
    };
    let (ack_tx, mut ack_rx) = mpsc::unbounded_channel::<()>();
    let handle = Arc::new(StreamHandle {
        ack_tx,
        cancelled: AtomicBool::new(false),
    });
    streams.lock().await.insert(id_key.clone(), Arc::clone(&handle));
    let mut after = payload
        .get("afterSequence")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let mut window: VecDeque<usize> = VecDeque::new();
    loop {
        if handle.cancelled.load(Ordering::Relaxed) {
            break;
        }
        while let Ok(()) = ack_rx.try_recv() {
            window.pop_front();
        }
        let window_full = window.len() >= MAX_PENDING_CHUNKS
            || window.iter().sum::<usize>() >= MAX_PENDING_BYTES;
        if window_full {
            tokio::select! {
                ack = ack_rx.recv() => {
                    if ack.is_none() { break; }
                    window.pop_front();
                }
                _ = tokio::time::sleep(Duration::from_millis(100)) => {}
            }
            continue;
        }
        let entries = session.lines_after(after);
        if let Some((seq, line)) = entries.first() {
            after = *seq;
            record_tier_turn(&state, &key, line);
            let event = json!({"line": line, "seq": seq});
            let charge = EVENT_OVERHEAD + serde_json::to_string(&event).map(|s| s.len()).unwrap_or(0);
            send_chunk(&tx, &id, vec![event]);
            window.push_back(charge);
            continue;
        }
        if session.exited() {
            send_exit_success(&tx, &id, Value::Null);
            streams.lock().await.remove(&id_key);
            return;
        }
        tokio::select! {
            _ = session.line_notify().notified() => {}
            ack = ack_rx.recv() => {
                if ack.is_none() { break; }
                window.pop_front();
            }
            _ = tokio::time::sleep(Duration::from_secs(2)) => {}
        }
    }
    streams.lock().await.remove(&id_key);
}

fn provider_open(state: &AppState, payload: &Value) -> Result<Value, String> {
    let key = payload
        .get("key")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "key is required".to_string())?
        .to_string();
    let argv: Vec<String> = payload
        .get("argv")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<String>>()
        })
        .unwrap_or_default();
    if argv.is_empty() {
        return Err("argv is required".to_string());
    }
    let cwd = payload
        .get("cwd")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let env: Vec<(String, String)> = payload
        .get("env")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|entry| {
                    let pair = entry.as_array()?;
                    Some((
                        pair.first()?.as_str()?.to_string(),
                        pair.get(1)?.as_str()?.to_string(),
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    let (argv, cwd, env) = if let Some(ssh_value) = payload.get("ssh") {
        let target = ssh_value
            .get("target")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "ssh.target is required".to_string())?
            .to_string();
        let ssh = crate::provider::SshTarget {
            target,
            port: ssh_value.get("port").and_then(Value::as_u64).map(|port| port as u16),
            identity_file: ssh_value
                .get("identityFile")
                .and_then(Value::as_str)
                .map(str::to_string),
        };
        let remote_cwd = payload.get("cwd").and_then(Value::as_str).filter(|value| !value.is_empty());
        (
            crate::provider::ssh_stdio_argv(&ssh, &argv, remote_cwd, &env),
            None,
            Vec::new(),
        )
    } else {
        (argv, cwd, env)
    };
    let session = state.providers.start_stdio(&key, argv, cwd, env)?;
    Ok(json!({"pid": session.pid, "key": key}))
}

// ---------------------------------------------------------------------------
// Codex service-tier capture (source: CodexUsageHistory reads the first
// running selection from the orchestration store): turn/start lines
// carry the selected tier; turn/started notifications carry the native
// turn id. The server records the pair in its SQLite tier table
// (codex_tier) and the usage scan resolves unresolved tiers from it.
// ---------------------------------------------------------------------------

static TIER_PENDING: std::sync::Mutex<
    Option<HashMap<String, (String, String, String, Option<String>)>>,
> = std::sync::Mutex::new(None);

fn tier_speed_for(service_tier: Option<&str>) -> &'static str {
    match service_tier {
        Some("priority") | Some("fast") => "fast",
        Some("ultrafast") => "ultrafast",
        _ => "standard",
    }
}

fn tier_pending_from_line(line: &str) -> Option<(String, String, String, Option<String>)> {
    let value: Value = serde_json::from_str(line).ok()?;
    if value.get("method").and_then(Value::as_str) != Some("turn/start") {
        return None;
    }
    let params = value.get("params")?;
    let thread_id = params
        .get("threadId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let model = params
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let speed = tier_speed_for(params.get("serviceTier").and_then(Value::as_str)).to_string();
    let selection_json = params
        .get("modelSelection")
        .map(|value| value.to_string())
        .or_else(|| params.get("serviceTier").map(|_| json!({"serviceTier": params.get("serviceTier"), "model": model}).to_string()));
    Some((thread_id, model, speed, selection_json))
}

fn tier_started_turn(line: &str) -> Option<(String, String)> {
    let value: Value = serde_json::from_str(line).ok()?;
    if value.get("method").and_then(Value::as_str) != Some("turn/started") {
        return None;
    }
    let params = value.get("params")?;
    let turn_id = params.get("turn")?.get("id")?.as_str()?.to_string();
    let thread_id = params
        .get("threadId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    Some((thread_id, turn_id))
}

fn capture_tier_pending(key: &str, line: &str) {
    if !key.starts_with("codex:") {
        return;
    }
    if let Some(pending) = tier_pending_from_line(line) {
        let mut guard = TIER_PENDING
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        guard
            .get_or_insert_with(HashMap::new)
            .insert(key.to_string(), pending);
    }
}

fn record_tier_turn(state: &AppState, key: &str, line: &str) {
    if !key.starts_with("codex:") {
        return;
    }
    let Some((param_thread, turn_id)) = tier_started_turn(line) else {
        return;
    };
    let pending = {
        let mut guard = TIER_PENDING
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        guard.as_mut().and_then(|map| map.remove(key))
    };
    let (mut session_id, model, tier, selection_json) = pending.unwrap_or_else(|| {
        (
            param_thread.clone(),
            String::new(),
            "standard".to_string(),
            None,
        )
    });
    if session_id.is_empty() {
        session_id = param_thread;
    }
    let run_dir = state.config.data_dir.join("run");
    crate::codex_tier::record_turn(
        &run_dir,
        &session_id,
        &turn_id,
        &model,
        &tier,
        selection_json.as_deref(),
    );
}


fn opencode_env_key(payload: &Value) -> String {
    payload
        .get("envId")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .unwrap_or("local")
        .to_string()
}

fn opencode_ensure_input(payload: &Value) -> Result<crate::opencode::EnsureInput, String> {
    let env_key = opencode_env_key(payload);
    let ssh = match payload.get("env") {
        Some(env) if env.is_object() => Some(crate::provider::SshTarget {
            target: env
                .get("target")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "env.target is required".to_string())?
                .to_string(),
            port: env.get("port").and_then(Value::as_u64).map(|port| port as u16),
            identity_file: env
                .get("identityFile")
                .and_then(Value::as_str)
                .map(str::to_string),
        }),
        _ => None,
    };
    let env_obj = payload.get("env");
    Ok(crate::opencode::EnsureInput {
        env_key,
        ssh,
        tunnel_port: env_obj
            .and_then(|env| env.get("tunnelPort"))
            .and_then(Value::as_u64)
            .map(|port| port as u16),
        remote_serve_port: env_obj
            .and_then(|env| env.get("remoteServePort"))
            .and_then(Value::as_u64)
            .map(|port| port as u16),
        executable: payload
            .get("executable")
            .and_then(Value::as_str)
            .filter(|value| !value.trim().is_empty())
            .map(str::to_string),
        mcp_servers: payload
            .get("mcpServers")
            .and_then(Value::as_object)
            .cloned(),
        preview_content: payload
            .get("previewContent")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

async fn run_opencode_stream(
    state: Arc<AppState>,
    tx: Sender,
    streams: Streams,
    id: Value,
    payload: Value,
) {
    let id_key = id_key(Some(&id));
    let env_key = opencode_env_key(&payload);
    let path = payload
        .get("path")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let Some(inst) = state.opencode.get(&env_key) else {
        send_exit_fail(
            &tx,
            &id,
            json!({"_tag": "ProviderError", "message": "opencode serve is not running"}),
        );
        return;
    };
    let (ack_tx, mut ack_rx) = mpsc::unbounded_channel::<()>();
    let handle = Arc::new(StreamHandle {
        ack_tx,
        cancelled: AtomicBool::new(false),
    });
    streams.lock().await.insert(id_key.clone(), Arc::clone(&handle));
    // Blocking SSE reader on a side thread; frames bridge back through
    // a std channel and out as RPC chunks under the ack window.
    let (frame_tx, frame_rx) = std::sync::mpsc::channel::<String>();
    let registry = Arc::clone(&state.opencode);
    let thread_path = path.clone();
    let stream_session = payload
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let stream_v2 = payload.get("v2").and_then(Value::as_bool).unwrap_or(false);
    std::thread::spawn(move || {
        let _ = registry.stream_sse_frames(&inst, &thread_path, &stream_session, stream_v2, |frame| {
            frame_tx.send(frame).is_ok()
        });
        let _ = frame_tx.send("\u{1}__done__".to_string());
    });
    let mut window: VecDeque<usize> = VecDeque::new();
    let mut stream_error: Option<String> = None;
    loop {
        if handle.cancelled.load(Ordering::Relaxed) {
            break;
        }
        while let Ok(()) = ack_rx.try_recv() {
            window.pop_front();
        }
        let window_full = window.len() >= MAX_PENDING_CHUNKS
            || window.iter().sum::<usize>() >= MAX_PENDING_BYTES;
        if window_full {
            tokio::select! {
                ack = ack_rx.recv() => {
                    if ack.is_none() { break; }
                    window.pop_front();
                }
                _ = tokio::time::sleep(Duration::from_millis(100)) => {}
            }
            continue;
        }
        match frame_rx.try_recv() {
            Ok(frame) => {
                if frame == "\u{1}__done__" {
                    break;
                }
                let parsed: Value = serde_json::from_str(&frame).unwrap_or(Value::String(frame));
                let event = json!({"event": parsed});
                let charge = EVENT_OVERHEAD
                    + serde_json::to_string(&event).map(|text| text.len()).unwrap_or(0);
                send_chunk(&tx, &id, vec![event]);
                window.push_back(charge);
            }
            Err(std::sync::mpsc::TryRecvError::Empty) => {
                tokio::select! {
                    _ = ack_rx.recv() => { window.pop_front(); }
                    _ = tokio::time::sleep(Duration::from_millis(20)) => {}
                }
            }
            Err(std::sync::mpsc::TryRecvError::Disconnected) => break,
        }
    }
    let _ = &mut stream_error;
    streams.lock().await.remove(&id_key);
    send_exit_success(&tx, &id, Value::Null);
}

async fn handle_request(
    state: Arc<AppState>,
    tx: Sender,
    streams: Streams,
    conn_id: String,
    _ack_window: usize,
    frame: Value,
) {
    let id = frame.get("id").cloned().unwrap_or(Value::Null);
    let tag = frame.get("tag").and_then(Value::as_str).unwrap_or("").to_string();
    let payload = frame.get("payload").cloned().unwrap_or(Value::Null);
    match tag.as_str() {
        "server.probe" => {
            let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            send_exit_success(&tx, &id, json!({"serverTime": now}));
        }
        "pullRequests.list" => {
            match crate::pull_request::list_pull_requests(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => {
                    send_exit_fail(&tx, &id, crate::pull_request::rpc_error_value("list", &error))
                }
            }
        }
        "pullRequests.detail" => {
            match crate::pull_request::pull_request_detail(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => {
                    send_exit_fail(&tx, &id, crate::pull_request::rpc_error_value("detail", &error))
                }
            }
        }
        "issues.list" => {
            match crate::pull_request::list_issues(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => {
                    send_exit_fail(&tx, &id, crate::pull_request::rpc_error_value("list", &error))
                }
            }
        }
        "issues.detail" => {
            match crate::pull_request::issue_detail(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => {
                    send_exit_fail(&tx, &id, crate::pull_request::rpc_error_value("detail", &error))
                }
            }
        }
        "pullRequests.comment" => {
            match crate::pull_request::post_pull_request_comment(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("comment", &error),
                ),
            }
        }
        "pullRequests.submitReview" => {
            match crate::pull_request::submit_pull_request_review(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("submitReview", &error),
                ),
            }
        }
        "pullRequests.runAction" => {
            match crate::pull_request::run_pull_request_action(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("runAction", &error),
                ),
            }
        }
        "pullRequests.create" => {
            match crate::pull_request::create_pull_request(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("create", &error),
                ),
            }
        }
        "issues.comment" => {
            match crate::pull_request::post_issue_comment(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("comment", &error),
                ),
            }
        }
        "issues.setState" => {
            match crate::pull_request::set_issue_state(&payload).await {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    crate::pull_request::rpc_error_value("setState", &error),
                ),
            }
        }
        "provider.open" => match provider_open(&state, &payload) {
            Ok(value) => send_exit_success(&tx, &id, value),
            Err(message) => send_exit_fail(
                &tx,
                &id,
                json!({"_tag": "ProviderError", "message": message}),
            ),
        },
        "provider.write" => {
            let key = payload.get("key").and_then(Value::as_str).unwrap_or("");
            let line = payload.get("line").and_then(Value::as_str).unwrap_or("");
            match state.providers.write_line(key, line) {
                Ok(()) => {
                    capture_tier_pending(key, line);
                    send_exit_success(&tx, &id, Value::Null);
                }
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": error.to_string()}),
                ),
            }
        }
        "provider.lines" => {
            run_provider_lines(state, tx, streams, id, payload).await;
        }
        "provider.close" => {
            let key = payload.get("key").and_then(Value::as_str).unwrap_or("");
            state.providers.stop(key);
            send_exit_success(&tx, &id, Value::Null);
        }
        "opencode.ensure" => {
            match opencode_ensure_input(&payload) {
                Ok(input) => {
                    let state_for_ensure = Arc::clone(&state);
                    let joined = tokio::task::spawn_blocking(move || {
                        state_for_ensure.opencode.ensure(
                            &state_for_ensure.providers,
                            &state_for_ensure.config.data_dir.clone(),
                            &input,
                        )
                    })
                    .await;
                    match joined {
                        Ok(Ok(inst)) => send_exit_success(
                            &tx,
                            &id,
                            json!({
                                "baseUrl": inst.base_url,
                                "major": inst.major,
                                "pid": inst.pid,
                                "viaServer": true,
                            }),
                        ),
                        Ok(Err(message)) => send_exit_fail(
                            &tx,
                            &id,
                            json!({"_tag": "ProviderError", "message": message}),
                        ),
                        Err(error) => send_exit_fail(
                            &tx,
                            &id,
                            json!({"_tag": "ProviderError", "message": error.to_string()}),
                        ),
                    }
                }
                Err(message) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": message}),
                ),
            }
        }
        "opencode.stop" => {
            let env_key = opencode_env_key(&payload);
            state.opencode.stop(&state.providers, &env_key);
            send_exit_success(&tx, &id, Value::Null);
        }
        "opencode.request" => {
            let env_key = opencode_env_key(&payload);
            let method = payload
                .get("method")
                .and_then(Value::as_str)
                .unwrap_or("GET")
                .to_string();
            let path = payload
                .get("path")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let body = payload.get("body").cloned();
            let accept = payload
                .get("accept")
                .and_then(Value::as_str)
                .map(str::to_string);
            let registry = Arc::clone(&state.opencode);
            let joined = tokio::task::spawn_blocking(move || {
                let inst = registry
                    .get(&env_key)
                    .ok_or_else(|| "opencode serve is not running".to_string())?;
                registry.request(&inst, &method, &path, body.as_ref(), accept.as_deref())
            })
            .await;
            match joined {
                Ok(Ok((status, text))) => {
                    let parsed = serde_json::from_str::<Value>(&text).ok();
                    let mut value = json!({"status": status, "text": text, "json": parsed});
                    if payload.get("extractAssistantText").and_then(Value::as_bool) == Some(true) {
                        let assistant_text = parsed
                            .as_ref()
                            .map(crate::opencode::extract_assistant_text)
                            .unwrap_or_default();
                        value["assistantText"] = json!(assistant_text);
                    }
                    send_exit_success(&tx, &id, value);
                }
                Ok(Err(message)) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": message}),
                ),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": error.to_string()}),
                ),
            }
        }
        "opencode.catalog" => {
            let env_key = opencode_env_key(&payload);
            let v2 = payload.get("v2").and_then(Value::as_bool).unwrap_or(false);
            let registry = Arc::clone(&state.opencode);
            let joined = tokio::task::spawn_blocking(move || {
                let inst = registry
                    .get(&env_key)
                    .ok_or_else(|| "opencode serve is not running".to_string())?;
                registry.fetch_catalog(&inst, v2)
            })
            .await;
            match joined {
                Ok(Ok(value)) => send_exit_success(&tx, &id, value),
                Ok(Err(message)) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": message}),
                ),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": error.to_string()}),
                ),
            }
        }
        "opencode.createSession" => {
            let env_key = opencode_env_key(&payload);
            let v2 = payload.get("v2").and_then(Value::as_bool).unwrap_or(false);
            let title = payload
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let rules = payload.get("rules").cloned().unwrap_or(Value::Null);
            let registry = Arc::clone(&state.opencode);
            let joined = tokio::task::spawn_blocking(move || {
                let inst = registry
                    .get(&env_key)
                    .ok_or_else(|| "opencode serve is not running".to_string())?;
                registry.create_session(&inst, v2, &title, &rules)
            })
            .await;
            match joined {
                Ok(Ok(session_id)) => {
                    send_exit_success(&tx, &id, json!({"sessionId": session_id}))
                }
                Ok(Err(message)) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": message}),
                ),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": error.to_string()}),
                ),
            }
        }
        "opencode.messages" | "opencode.permissions" | "opencode.sessionIdle" => {
            let env_key = opencode_env_key(&payload);
            let session_id = payload
                .get("sessionId")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let v2 = payload.get("v2").and_then(Value::as_bool).unwrap_or(false);
            let registry = Arc::clone(&state.opencode);
            let tag_owned = tag.clone();
            let joined = tokio::task::spawn_blocking(move || {
                let inst = registry
                    .get(&env_key)
                    .ok_or_else(|| "opencode serve is not running".to_string())?;
                match tag_owned.as_str() {
                    "opencode.messages" => registry.normalized_messages(
                        &inst,
                        &session_id,
                        v2,
                        payload
                            .get("excludeAssistantId")
                            .and_then(Value::as_str),
                        payload.get("sinceMs").and_then(Value::as_i64),
                    ),
                    "opencode.permissions" => {
                        registry.normalized_permissions(&inst, &session_id, v2)
                    }
                    _ => registry
                        .session_idle(&inst, &session_id, v2)
                        .map(|idle| json!({"idle": idle})),
                }
            })
            .await;
            match joined {
                Ok(Ok(value)) => send_exit_success(&tx, &id, value),
                Ok(Err(message)) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": message}),
                ),
                Err(error) => send_exit_fail(
                    &tx,
                    &id,
                    json!({"_tag": "ProviderError", "message": error.to_string()}),
                ),
            }
        }
        "opencode.stream" => {
            run_opencode_stream(state, tx, streams, id, payload).await;
        }
        "provider.status" => {
            let key = payload.get("key").and_then(Value::as_str).unwrap_or("");
            let value = match state.providers.get(key) {
                Some(session) => json!({
                    "running": !session.exited(),
                    "pid": session.pid,
                    "exited": session.exited(),
                }),
                None => json!({"running": false, "pid": 0, "exited": false}),
            };
            send_exit_success(&tx, &id, value);
        }
        "terminal.open" => match terminal_open(&state, &payload) {
            Ok(snapshot) => send_exit_success(&tx, &id, snapshot),
            Err(error) => send_exit_fail(&tx, &id, error),
        },
        "terminal.attach" => {
            run_terminal_stream(state, tx, streams, id, payload, false).await;
        }
        "terminal.observe" => {
            run_terminal_stream(state, tx, streams, id, payload, true).await;
        }
        "terminal.write" => match terminal_write(&state, &conn_id, &payload) {
            Ok(value) => send_exit_success(&tx, &id, value),
            Err(error) => send_exit_fail(&tx, &id, error),
        },
        "terminal.resize" => {
            let (thread_id, terminal_id) = payload_ids(&payload);
            let cols = payload.get("cols").and_then(Value::as_u64);
            let rows = payload.get("rows").and_then(Value::as_u64);
            let result = match (cols, rows) {
                (Some(c), Some(r)) if (1..=1000).contains(&c) && (1..=500).contains(&r) => {
                    match state.terminals.get_by_ids(&thread_id, &terminal_id) {
                        Some(session) => session
                            .resize(c as u16, r as u16)
                            .map_err(|e| e.to_string())
                            .map(|_| Value::Null),
                        None => Err(serde_json::to_string(&lookup_error(&thread_id, &terminal_id)).unwrap()),
                    }
                }
                _ => Err("cols/rows out of range".to_string()),
            };
            match result {
                Ok(value) => send_exit_success(&tx, &id, value),
                Err(message) => {
                    let error = serde_json::from_str::<Value>(&message)
                        .unwrap_or_else(|_| json!({"_tag": "TerminalResizeError", "threadId": thread_id, "terminalId": terminal_id, "cause": message}));
                    send_exit_fail(&tx, &id, error);
                }
            }
        }
        "terminal.clear" => {
            let (thread_id, terminal_id) = payload_ids(&payload);
            match state.terminals.get_by_ids(&thread_id, &terminal_id) {
                Some(session) => {
                    session.clear();
                    send_exit_success(&tx, &id, Value::Null);
                }
                None => send_exit_fail(&tx, &id, lookup_error(&thread_id, &terminal_id)),
            }
        }
        "terminal.close" => {
            let thread_id = req_str(&payload, "threadId").unwrap_or("").to_string();
            let terminal_id = req_str(&payload, "terminalId").map(str::to_string);
            let delete_history = payload
                .get("deleteHistory")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let closed = state
                .terminals
                .close_by_ids(&thread_id, terminal_id.as_deref(), delete_history);
            if terminal_id.is_some() && !closed {
                send_exit_fail(&tx, &id, lookup_error(&thread_id, terminal_id.as_deref().unwrap_or("")));
            } else {
                send_exit_success(&tx, &id, Value::Null);
            }
        }
        _ => {
            send_exit_fail(&tx, &id, json!({"_tag": "UnknownRpc", "tag": tag}));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::Message as WsMessage;

    async fn start_rpc_server() -> u16 {
        let dir = std::env::temp_dir().join(format!(
            "nsh-rpc-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let state = AppState::new(
            crate::ServerConfig::new(dir, 0),
            "secret-token".to_string(),
        );
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = crate::app(state);
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        port
    }

    async fn connect_ws(
        port: u16,
        query: &str,
    ) -> Result<
        tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
        tokio_tungstenite::tungstenite::Error,
    > {
        let mut request = format!("ws://127.0.0.1:{port}/ws?{query}")
            .into_client_request()
            .unwrap();
        request.headers_mut().insert(
            axum::http::header::AUTHORIZATION,
            "Bearer secret-token".parse().unwrap(),
        );
        tokio_tungstenite::connect_async(request)
            .await
            .map(|(socket, _response)| socket)
    }

    async fn next_frame(
        socket: &mut tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
    ) -> Value {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        loop {
            let next = tokio::time::timeout_at(deadline, socket.next())
                .await
                .expect("a frame before the deadline")
                .expect("socket item");
            match next.expect("socket ok") {
                WsMessage::Text(text) => {
                    let value: Value = serde_json::from_str(&text).unwrap();
                    if value.get("_tag").and_then(Value::as_str) == Some("Pong") {
                        continue;
                    }
                    return value;
                }
                WsMessage::Ping(_) | WsMessage::Pong(_) => continue,
                other => panic!("unexpected frame {other:?}"),
            }
        }
    }

    async fn send_request(
        socket: &mut tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        id: u64,
        tag: &str,
        payload: Value,
    ) {
        socket
            .send(WsMessage::Text(
                json!({"_tag": "Request", "id": id, "tag": tag, "payload": payload}).to_string(),
            ))
            .await
            .unwrap();
    }

    async fn send_ack(
        socket: &mut tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        id: u64,
    ) {
        socket
            .send(WsMessage::Text(
                json!({"_tag": "Ack", "requestId": id}).to_string(),
            ))
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn probe_and_unknown_method_frames() {
        let port = start_rpc_server().await;
        let mut socket = connect_ws(
            port,
            "token=secret-token&orchestrationProtocol=2&ackWindow=4&frameParts=1",
        )
        .await
        .unwrap();
        send_request(&mut socket, 1, "server.probe", json!({})).await;
        let frame = next_frame(&mut socket).await;
        assert_eq!(frame["_tag"], "Exit");
        assert_eq!(frame["exit"]["_tag"], "Success");
        assert!(frame["exit"]["value"]["serverTime"].as_str().is_some());
        send_request(&mut socket, 2, "terminal.nope", json!({})).await;
        let frame = next_frame(&mut socket).await;
        assert_eq!(frame["exit"]["_tag"], "Failure");
        assert_eq!(frame["exit"]["cause"][0]["error"]["_tag"], "UnknownRpc");
    }

    #[tokio::test]
    async fn ws_refuses_incompatible_protocol_and_bad_token() {
        let port = start_rpc_server().await;
        let err = connect_ws(port, "token=secret-token").await.unwrap_err();
        match err {
            tokio_tungstenite::tungstenite::Error::Http(response) => {
                assert_eq!(response.status(), StatusCode::UPGRADE_REQUIRED);
            }
            other => panic!("unexpected {other:?}"),
        }
        let mut request = format!("ws://127.0.0.1:{port}/ws?orchestrationProtocol=2&token=wrong")
            .into_client_request()
            .unwrap();
        request.headers_mut().insert(
            axum::http::header::AUTHORIZATION,
            "Bearer wrong".parse().unwrap(),
        );
        let err = tokio_tungstenite::connect_async(request).await.unwrap_err();
        match err {
            tokio_tungstenite::tungstenite::Error::Http(response) => {
                assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[tokio::test]
    async fn terminal_open_attach_write_clear_close_over_rpc() {
        let port = start_rpc_server().await;
        let cwd = std::env::temp_dir();
        let mut socket =
            connect_ws(port, "token=secret-token&orchestrationProtocol=2&frameParts=1")
                .await
                .unwrap();
        send_request(
            &mut socket,
            1,
            "terminal.open",
            json!({"threadId": "t1", "terminalId": "term-1", "cwd": cwd.to_string_lossy(), "cols": 80, "rows": 24, "argv": ["/bin/cat"]}),
        )
        .await;
        let frame = next_frame(&mut socket).await;
        let snapshot = &frame["exit"]["value"];
        assert_eq!(snapshot["threadId"], "t1", "frame {frame}");
        assert_eq!(snapshot["terminalId"], "term-1");
        assert_eq!(snapshot["status"], "running");

        send_request(
            &mut socket,
            10,
            "terminal.attach",
            json!({"threadId": "t1", "terminalId": "term-1", "supportsSnapshotSequenceState": true}),
        )
        .await;
        let frame = next_frame(&mut socket).await;
        assert_eq!(frame["_tag"], "Chunk", "frame {frame}");
        assert_eq!(frame["values"][0]["type"], "snapshot");
        send_ack(&mut socket, 10).await;

        send_request(
            &mut socket,
            11,
            "terminal.write",
            json!({"threadId": "t1", "terminalId": "term-1", "data": "hello-rpc\n"}),
        )
        .await;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        let mut saw_output = false;
        while tokio::time::Instant::now() < deadline && !saw_output {
            let frame = next_frame(&mut socket).await;
            if frame["_tag"] == "Chunk" {
                send_ack(&mut socket, 10).await;
                for value in frame["values"].as_array().cloned().unwrap_or_default() {
                    if value["type"] == "output"
                        && value["data"].as_str().unwrap_or("").contains("hello-rpc")
                    {
                        saw_output = true;
                    }
                }
            }
        }
        assert!(saw_output, "expected echoed output chunk");

        send_request(
            &mut socket,
            12,
            "terminal.clear",
            json!({"threadId": "t1", "terminalId": "term-1"}),
        )
        .await;
        let mut saw_clear = false;
        while !saw_clear {
            let frame = next_frame(&mut socket).await;
            if frame["_tag"] == "Chunk" {
                send_ack(&mut socket, 10).await;
                for value in frame["values"].as_array().cloned().unwrap_or_default() {
                    if value["type"] == "cleared" {
                        saw_clear = true;
                    }
                }
            }
        }
        assert!(saw_clear, "expected cleared event");

        send_request(
            &mut socket,
            13,
            "terminal.close",
            json!({"threadId": "t1", "terminalId": "term-1", "deleteHistory": true}),
        )
        .await;
        let mut saw_closed = false;
        let mut saw_close_exit = false;
        while !(saw_closed && saw_close_exit) {
            let frame = next_frame(&mut socket).await;
            if frame["_tag"] == "Chunk" {
                send_ack(&mut socket, 10).await;
                for value in frame["values"].as_array().cloned().unwrap_or_default() {
                    if value["type"] == "closed" {
                        saw_closed = true;
                    }
                }
            }
            if frame["_tag"] == "Exit" && frame["requestId"] == 13 {
                saw_close_exit = true;
            }
        }
        assert!(saw_closed, "expected closed event");
    }

    #[test]
    fn split_socket_frame_parts_rejoin() {
        let frame = "x".repeat(200_000);
        let parts = split_socket_frame(&frame);
        assert!(parts.len() > 1);
        let prefix = char::from_u32(0x1e).unwrap();
        for part in &parts[..parts.len() - 1] {
            assert!(part.starts_with(prefix));
            assert!(part.len() <= SOCKET_FRAME_PART_BYTES);
        }
        assert!(!parts[parts.len() - 1].starts_with(prefix));
        let joined: String = parts
            .iter()
            .enumerate()
            .map(|(i, part)| {
                if i + 1 < parts.len() {
                    part[prefix.len_utf8()..].to_string()
                } else {
                    part.clone()
                }
            })
            .collect();
        assert_eq!(joined, frame);
        assert_eq!(split_socket_frame("short"), vec!["short".to_string()]);
    }
}