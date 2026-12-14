// t1code-browser-server: agent-operated browser sidecar (dev-mode).
// Hosts a real Chromium via CDP (chromiumoxide) and exposes an HTTP
// API for the NSH app: tab control, DOM snapshot, act, evaluate,
// wait, resize, screenshot, dialogs, frame-recording, and screencast
// frame polling — the NSH analogue of the original server-owned
// ServerBrowser + preview MCP toolkit. Loopback only, token auth.
// Prints "PORT <n>" on stdout once listening.
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    middleware::{self, Next},
    response::{IntoResponse, Json},
    routing::{get, post},
    Router,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chromiumoxide::{
    browser::{Browser, BrowserConfig},
    cdp::browser_protocol::{
        emulation::{ClearDeviceMetricsOverrideParams, SetDeviceMetricsOverrideParams},
        input::{
            DispatchKeyEventParams, DispatchKeyEventType, DispatchMouseEventParams,
            DispatchMouseEventType, InsertTextParams, MouseButton,
        },
        page::{
            CaptureScreenshotFormat, EventJavascriptDialogOpening, EventScreencastFrame,
            HandleJavaScriptDialogParams, ScreencastFrameAckParams, StartScreencastFormat,
            StartScreencastParams,
        },
    },
    cdp::js_protocol::runtime::EvaluateParams,
    page::ScreenshotParams,
    Page,
};
use futures::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
    sync::Arc,
    time::Duration,
};
use tokio::sync::Mutex;

#[derive(Clone)]
struct Frame {
    seq: u64,
    jpeg_b64: String,
    width: f64,
    height: f64,
}

#[derive(Clone)]
struct DialogPending {
    kind: String,
    message: String,
    default_prompt: String,
}

struct Tab {
    id: String,
    thread_id: String,
    page: Page,
    selector_by_ref: HashMap<String, String>,
    frames: VecDeque<Frame>,
    frame_seq: u64,
    reveal: bool,
    dialog: Option<DialogPending>,
    recording_dir: Option<PathBuf>,
    recording_frames: usize,
}

struct RevealEvent {
    seq: u64,
    tab_id: String,
    thread_id: String,
}

struct AppState {
    browser: Browser,
    token: String,
    data_dir: PathBuf,
    tabs: Mutex<HashMap<String, Arc<Mutex<Tab>>>>,
    events: Mutex<VecDeque<RevealEvent>>,
    event_seq: AtomicU64,
    tab_counter: AtomicU64,
}

#[derive(Deserialize)]
struct OpenInput {
    #[serde(rename = "threadId", default)]
    thread_id: String,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    reveal: Option<bool>,
}

#[derive(Deserialize)]
struct NavigateInput {
    url: String,
}

#[derive(Deserialize)]
struct ActInput {
    action: String,
    #[serde(rename = "ref", default)]
    ref_: Option<String>,
    selector: Option<String>,
    text: Option<String>,
    key: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
}

#[derive(Deserialize)]
struct EvaluateInput {
    expression: String,
}

#[derive(Deserialize)]
struct WaitInput {
    predicate: String,
    #[serde(rename = "timeoutMs", default)]
    timeout_ms: Option<u64>,
}

#[derive(Deserialize)]
struct ResizeInput {
    mode: String,
    width: Option<i64>,
    height: Option<i64>,
    preset: Option<String>,
    orientation: Option<String>,
}

#[derive(Deserialize)]
struct DialogInput {
    #[serde(rename = "promptText", default)]
    prompt_text: Option<String>,
    #[serde(default)]
    accept: Option<bool>,
}

#[derive(Deserialize)]
struct InputForward {
    #[serde(rename = "type")]
    kind: String,
    x: Option<f64>,
    y: Option<f64>,
    text: Option<String>,
    key: Option<String>,
}

#[derive(Deserialize)]
struct FrameQuery {
    since: Option<u64>,
}

#[derive(Deserialize)]
struct EventsQuery {
    since: Option<u64>,
}

#[derive(Deserialize)]
struct TabsQuery {
    #[serde(rename = "threadId", default)]
    thread_id: Option<String>,
}

fn err(status: StatusCode, msg: &str) -> axum::response::Response {
    (status, Json(json!({ "error": msg }))).into_response()
}

async fn auth(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
    next: Next,
) -> axum::response::Response {
    let given = req
        .headers()
        .get("x-t1code-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if given != state.token {
        return err(StatusCode::UNAUTHORIZED, "bad token");
    }
    next.run(req).await
}

fn discover_chrome() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("CHROME_PATH") {
        let pb = PathBuf::from(&p);
        if pb.exists() {
            return Some(pb);
        }
    }
    let candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Arc.app/Contents/MacOS/Arc",
    ];
    for c in candidates {
        let pb = PathBuf::from(c);
        if pb.exists() {
            return Some(pb);
        }
    }
    for name in ["google-chrome", "chromium", "chromium-browser", "chrome"] {
        if let Ok(out) = std::process::Command::new("/usr/bin/which").arg(name).output() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                let pb = PathBuf::from(s);
                if pb.exists() {
                    return Some(pb);
                }
            }
        }
    }
    None
}

async fn eval_value(page: &Page, expr: &str) -> Result<Value, String> {
    let params = EvaluateParams::builder()
        .expression(expr.to_string())
        .await_promise(true)
        .return_by_value(true)
        .build()
        .map_err(|e| format!("evaluate params: {e}"))?;
    let result = page
        .execute(params)
        .await
        .map_err(|e| format!("evaluate failed: {e}"))?;
    if let Some(exc) = &result.exception_details {
        let text = exc
            .exception
            .as_ref()
            .and_then(|e| e.description.clone())
            .unwrap_or_else(|| "page exception".to_string());
        return Err(text);
    }
    Ok(result.result.result.value.unwrap_or(Value::Null))
}

async fn eval_string(page: &Page, expr: &str) -> String {
    match eval_value(page, expr).await {
        Ok(v) => v.as_str().unwrap_or("").to_string(),
        Err(_) => String::new(),
    }
}

async fn tab_status(tab: &Tab) -> Value {
    let url = eval_string(&tab.page, "location.href").await;
    let title = eval_string(&tab.page, "document.title").await;
    let ready = eval_string(&tab.page, "document.readyState").await;
    json!({
        "tabId": tab.id,
        "threadId": tab.thread_id,
        "url": url,
        "title": title,
        "loading": ready != "complete",
        "reveal": tab.reveal,
        "dialog": tab.dialog.as_ref().map(|d| json!({
            "kind": d.kind,
            "message": d.message,
            "defaultPrompt": d.default_prompt,
        })),
    })
}

async fn health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({ "ok": true, "tabs": state.tabs.lock().await.len() }))
}

async fn list_tabs(
    State(state): State<Arc<AppState>>,
    Query(q): Query<TabsQuery>,
) -> impl IntoResponse {
    let map = state.tabs.lock().await;
    let mut out = Vec::new();
    for tab in map.values() {
        let t = tab.lock().await;
        if let Some(filter) = &q.thread_id {
            if t.thread_id != *filter {
                continue;
            }
        }
        out.push(tab_status(&t).await);
    }
    Json(json!({ "tabs": out }))
}

async fn get_tab(state: &Arc<AppState>, id: &str) -> Option<Arc<Mutex<Tab>>> {
    state.tabs.lock().await.get(id).cloned()
}

async fn push_reveal(state: &Arc<AppState>, tab_id: &str, thread_id: &str) {
    let seq = state.event_seq.fetch_add(1, Ordering::SeqCst) + 1;
    let mut events = state.events.lock().await;
    events.push_back(RevealEvent {
        seq,
        tab_id: tab_id.to_string(),
        thread_id: thread_id.to_string(),
    });
    while events.len() > 256 {
        events.pop_front();
    }
}

async fn open_tab(
    State(state): State<Arc<AppState>>,
    Json(input): Json<OpenInput>,
) -> impl IntoResponse {
    let counter = state.tab_counter.fetch_add(1, Ordering::SeqCst);
    let tab_id = format!("tab-{}-{}", counter, std::process::id());
    let url = input
        .url
        .clone()
        .unwrap_or_else(|| "about:blank".to_string());
    let page = match state.browser.new_page(&url).await {
        Ok(p) => p,
        Err(e) => {
            return err(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("new_page failed: {e}"),
            )
        }
    };
    let reveal = input.reveal.unwrap_or(true);
    let tab = Arc::new(Mutex::new(Tab {
        id: tab_id.clone(),
        thread_id: input.thread_id.clone(),
        page: page.clone(),
        selector_by_ref: HashMap::new(),
        frames: VecDeque::new(),
        frame_seq: 0,
        reveal,
        dialog: None,
        recording_dir: None,
        recording_frames: 0,
    }));
    state.tabs.lock().await.insert(tab_id.clone(), tab.clone());
    spawn_screencast(state.clone(), tab.clone());
    spawn_dialog_watcher(tab.clone());
    if reveal {
        push_reveal(&state, &tab_id, &input.thread_id).await;
    }
    let t = tab.lock().await;
    (StatusCode::OK, Json(tab_status(&t).await)).into_response()
}

fn spawn_dialog_watcher(tab: Arc<Mutex<Tab>>) {
    tokio::spawn(async move {
        let page = { tab.lock().await.page.clone() };
        let mut stream = match page.event_listener::<EventJavascriptDialogOpening>().await {
            Ok(s) => s,
            Err(_) => return,
        };
        while let Some(event) = stream.next().await {
            let kind = serde_json::to_value(&event.r#type)
                .ok()
                .and_then(|v| v.as_str().map(|s| s.to_string()))
                .unwrap_or_else(|| "alert".to_string());
            let mut t = tab.lock().await;
            t.dialog = Some(DialogPending {
                kind,
                message: event.message.clone(),
                default_prompt: event.default_prompt.clone().unwrap_or_default(),
            });
        }
    });
}

fn spawn_screencast(state: Arc<AppState>, tab: Arc<Mutex<Tab>>) {
    tokio::spawn(async move {
        let page = { tab.lock().await.page.clone() };
        let params = StartScreencastParams::builder()
            .format(StartScreencastFormat::Jpeg)
            .quality(80)
            .every_nth_frame(2)
            .max_width(1280)
            .max_height(800)
            .build();
        if page.execute(params).await.is_err() {
            return;
        }
        let mut stream = match page.event_listener::<EventScreencastFrame>().await {
            Ok(s) => s,
            Err(_) => return,
        };
        while let Some(event) = stream.next().await {
            let session_id = event.session_id;
            let jpeg_b64: String = <chromiumoxide::Binary as AsRef<str>>::as_ref(&event.data).to_string();
            {
                let mut t = tab.lock().await;
                t.frame_seq += 1;
                let seq = t.frame_seq;
                let fw = event.metadata.device_width;
                let fh = event.metadata.device_height;
                t.frames.push_back(Frame { seq, jpeg_b64, width: fw, height: fh });
                while t.frames.len() > 120 {
                    t.frames.pop_front();
                }
                if let Some(dir) = t.recording_dir.clone() {
                    let n = t.recording_frames;
                    t.recording_frames += 1;
                    let path = dir.join(format!("frame-{n:05}.jpg"));
                    let raw = t.frames.back().map(|f| f.jpeg_b64.clone()).unwrap_or_default();
                    if let Ok(bytes) = B64.decode(&raw) {
                        let _ = std::fs::write(path, bytes);
                    }
                }
            }
            let _ = page
                .execute(ScreencastFrameAckParams::new(session_id))
                .await;
            let _ = &state;
        }
    });
}

async fn navigate_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<NavigateInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let page = { tab.lock().await.page.clone() };
    match page.goto(&input.url).await {
        Ok(_) => {
            let t = tab.lock().await;
            (StatusCode::OK, Json(tab_status(&t).await)).into_response()
        }
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, &format!("navigate failed: {e}")),
    }
}

async fn close_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let removed = state.tabs.lock().await.remove(&id);
    match removed {
        Some(tab) => {
            let page = { tab.lock().await.page.clone() };
            let _ = page.close().await;
            Json(json!({ "ok": true })).into_response()
        }
        None => err(StatusCode::NOT_FOUND, "tab not found"),
    }
}

async fn events_since(
    State(state): State<Arc<AppState>>,
    Query(q): Query<EventsQuery>,
) -> impl IntoResponse {
    let since = q.since.unwrap_or(0);
    let events = state.events.lock().await;
    let out: Vec<Value> = events
        .iter()
        .filter(|e| e.seq > since)
        .map(|e| json!({ "seq": e.seq, "tabId": e.tab_id, "threadId": e.thread_id, "kind": "reveal" }))
        .collect();
    Json(json!({ "events": out }))
}

async fn frame_poll(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(q): Query<FrameQuery>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let since = q.since.unwrap_or(0);
    let deadline = std::time::Instant::now() + Duration::from_millis(2500);
    loop {
        {
            let t = tab.lock().await;
            if let Some(frame) = t.frames.iter().rev().find(|f| f.seq > since) {
                return Json(json!({ "seq": frame.seq, "jpegBase64": frame.jpeg_b64, "width": frame.width, "height": frame.height })).into_response();
            }
            if t.frames.is_empty() && since == 0 {
                let status = tab_status(&t).await;
                return Json(json!({ "seq": 0, "jpegBase64": "", "status": status })).into_response();
            }
        }
        if std::time::Instant::now() > deadline {
            let t = tab.lock().await;
            let newest = t.frames.back().map(|f| f.seq).unwrap_or(0);
            return Json(json!({ "seq": newest, "jpegBase64": "" })).into_response();
        }
        tokio::time::sleep(Duration::from_millis(60)).await;
    }
}

const SNAPSHOT_JS: &str = r#"(() => {
  const els = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"],h1,h2,h3,[tabindex]'));
  const out = [];
  const seen = new Set();
  function selFor(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let node = el;
    for (let d = 0; node && d < 6; d++) {
      let s = node.tagName.toLowerCase();
      const p = node.parentElement;
      if (p) {
        const sibs = Array.from(p.children).filter(function (c) { return c.tagName === node.tagName; });
        if (sibs.length > 1) s += ':nth-of-type(' + (sibs.indexOf(node) + 1) + ')';
      }
      parts.unshift(s);
      node = node.parentElement;
      if (node && node.id) { parts.unshift('#' + CSS.escape(node.id)); break; }
    }
    return parts.join(' > ');
  }
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const role = el.getAttribute('role') || el.tagName.toLowerCase();
    const raw = el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '';
    const name = String(raw).trim().slice(0, 120);
    const sel = selFor(el);
    if (seen.has(sel)) continue;
    seen.add(sel);
    out.push({role: role, name: name, tag: el.tagName.toLowerCase(), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), selector: sel});
    if (out.length >= 400) break;
  }
  return JSON.stringify({url: location.href, title: document.title, nodes: out});
})()"#;

async fn snapshot_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let raw = {
        let t = tab.lock().await;
        eval_string(&t.page, SNAPSHOT_JS).await
    };
    let parsed: Value = serde_json::from_str(&raw).unwrap_or(json!({ "nodes": [] }));
    let Some(nodes) = parsed.get("nodes").and_then(|v| v.as_array()) else {
        return Json(json!({ "url": "", "title": "", "nodes": [] })).into_response();
    };
    let mut out_nodes = Vec::new();
    let mut map = HashMap::new();
    for (i, n) in nodes.iter().enumerate() {
        let selector = n.get("selector").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let ref_id = format!("e{i}");
        map.insert(ref_id.clone(), selector.clone());
        out_nodes.push(json!({
            "ref": ref_id,
            "role": n.get("role"),
            "name": n.get("name"),
            "tag": n.get("tag"),
            "x": n.get("x"),
            "y": n.get("y"),
            "w": n.get("w"),
            "h": n.get("h"),
            "selector": selector,
        }));
    }
    {
        let mut t = tab.lock().await;
        t.selector_by_ref = map;
    }
    Json(json!({
        "url": parsed.get("url"),
        "title": parsed.get("title"),
        "nodes": out_nodes,
    }))
    .into_response()
}

fn js_string(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

async fn dispatch_mouse_moved(page: &Page, x: f64, y: f64) -> Result<(), String> {
    let params = DispatchMouseEventParams::builder()
        .r#type(DispatchMouseEventType::MouseMoved)
        .x(x)
        .y(y)
        .build()
        .map_err(|e| e.to_string())?;
    page.execute(params)
        .await
        .map_err(|e| format!("mouseMoved failed: {e}"))?;
    Ok(())
}

async fn dispatch_click(page: &Page, x: f64, y: f64) -> Result<(), String> {
    for ty in [DispatchMouseEventType::MousePressed, DispatchMouseEventType::MouseReleased] {
        let params = DispatchMouseEventParams::builder()
            .r#type(ty)
            .x(x)
            .y(y)
            .button(MouseButton::Left)
            .click_count(1)
            .build()
            .map_err(|e| e.to_string())?;
        page.execute(params)
            .await
            .map_err(|e| format!("mouse event failed: {e}"))?;
    }
    Ok(())
}

async fn dispatch_key(page: &Page, key: &str) -> Result<(), String> {
    if key.chars().count() == 1 {
        page.execute(InsertTextParams::new(key.to_string()))
            .await
            .map_err(|e| format!("insertText failed: {e}"))?;
        return Ok(());
    }
    for ty in [DispatchKeyEventType::KeyDown, DispatchKeyEventType::KeyUp] {
        let params = DispatchKeyEventParams::builder()
            .r#type(ty)
            .key(key.to_string())
            .build()
            .map_err(|e| e.to_string())?;
        page.execute(params)
            .await
            .map_err(|e| format!("key event failed: {e}"))?;
    }
    Ok(())
}

async fn act_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<ActInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let t = tab.lock().await;
    let selector: Option<String> = match (&input.selector, &input.ref_) {
        (Some(s), _) => Some(s.clone()),
        (None, Some(r)) => t.selector_by_ref.get(r).cloned(),
        (None, None) => None,
    };
    let page = &t.page;
    let result: Result<Value, String> = (async {
        match input.action.as_str() {
            "click" => {
                if let (Some(x), Some(y)) = (input.x, input.y) {
                    dispatch_click(page, x, y).await?;
                    return Ok(json!({ "ok": true }));
                }
                let sel = selector.ok_or("no locator: pass ref or selector")?;
                let script = format!(
                    "(() => {{ const el = document.querySelector({}); if (!el) return 'notfound'; el.scrollIntoView({{block:'center'}}); el.click(); return 'ok'; }})()",
                    js_string(&sel)
                );
                let v = eval_value(page, &script).await?;
                if v.as_str() == Some("ok") {
                    Ok(json!({ "ok": true }))
                } else {
                    Err("element not found".to_string())
                }
            }
            "type" | "fill" => {
                let sel = selector.ok_or("no locator: pass ref or selector")?;
                let text = input.text.clone().unwrap_or_default();
                let focus_script = format!(
                    "(() => {{ const el = document.querySelector({}); if (!el) return 'notfound'; el.focus(); if ('select' in el) {{ try {{ el.select(); }} catch {{}} }} return 'ok'; }})()",
                    js_string(&sel)
                );
                let v = eval_value(page, &focus_script).await?;
                if v.as_str() != Some("ok") {
                    return Err("element not found".to_string());
                }
                if input.action == "fill" {
                    let set_script = format!(
                        "(() => {{ const el = document.querySelector({}); if (!el) return 'notfound'; el.value = {}; el.dispatchEvent(new Event('input', {{bubbles:true}})); el.dispatchEvent(new Event('change', {{bubbles:true}})); return 'ok'; }})()",
                        js_string(&sel),
                        js_string(&text)
                    );
                    let v = eval_value(page, &set_script).await?;
                    if v.as_str() != Some("ok") {
                        return Err("element not found".to_string());
                    }
                } else {
                    page.execute(InsertTextParams::new(text))
                        .await
                        .map_err(|e| format!("insertText failed: {e}"))?;
                }
                Ok(json!({ "ok": true }))
            }
            "hover" => {
                let sel = selector.ok_or("no locator: pass ref or selector")?;
                let script = format!(
                    "(() => {{ const el = document.querySelector({}); if (!el) return 'notfound'; const r = el.getBoundingClientRect(); return JSON.stringify({{x: r.x + r.width / 2, y: r.y + r.height / 2}}); }})()",
                    js_string(&sel)
                );
                let v = eval_value(page, &script).await?;
                let parsed: Value =
                    serde_json::from_str(v.as_str().unwrap_or("{}")).unwrap_or(json!({}));
                let x = parsed.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let y = parsed.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
                dispatch_mouse_moved(page, x, y).await?;
                Ok(json!({ "ok": true }))
            }
            "press" => {
                let key = input.key.clone().unwrap_or_default();
                dispatch_key(page, &key).await?;
                Ok(json!({ "ok": true }))
            }
            "select" => {
                let sel = selector.ok_or("no locator: pass ref or selector")?;
                let text = input.text.clone().unwrap_or_default();
                let script = format!(
                    "(() => {{ const el = document.querySelector({}); if (!el) return 'notfound'; el.value = {}; el.dispatchEvent(new Event('input', {{bubbles:true}})); el.dispatchEvent(new Event('change', {{bubbles:true}})); return 'ok'; }})()",
                    js_string(&sel),
                    js_string(&text)
                );
                let v = eval_value(page, &script).await?;
                if v.as_str() == Some("ok") {
                    Ok(json!({ "ok": true }))
                } else {
                    Err("element not found".to_string())
                }
            }
            other => Err(format!("unknown action: {other}")),
        }
    })
    .await;
    match result {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(StatusCode::BAD_REQUEST, &e),
    }
}

async fn evaluate_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<EvaluateInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let t = tab.lock().await;
    match eval_value(&t.page, &input.expression).await {
        Ok(v) => Json(json!({ "ok": true, "value": v })).into_response(),
        Err(e) => err(StatusCode::BAD_REQUEST, &e),
    }
}

async fn wait_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<WaitInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let timeout = Duration::from_millis(input.timeout_ms.unwrap_or(10_000));
    let deadline = std::time::Instant::now() + timeout;
    loop {
        let ok = {
            let t = tab.lock().await;
            matches!(eval_value(&t.page, &input.predicate).await, Ok(v) if v.as_bool() == Some(true))
        };
        if ok {
            return Json(json!({ "ok": true })).into_response();
        }
        if std::time::Instant::now() > deadline {
            return err(StatusCode::REQUEST_TIMEOUT, "wait timed out");
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn resize_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<ResizeInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let t = tab.lock().await;
    let page = &t.page;
    let result: Result<(), String> = (async {
        match input.mode.as_str() {
            "freeform" => {
                let w = input.width.unwrap_or(1280);
                let h = input.height.unwrap_or(800);
                page.execute(SetDeviceMetricsOverrideParams::new(w, h, 1.0, false))
                    .await
                    .map_err(|e| format!("setDeviceMetrics failed: {e}"))?;
                Ok(())
            }
            "preset" => {
                let (w, h, mobile) = match input.preset.as_deref() {
                    Some("iphone-se") => (375i64, 667i64, true),
                    Some("iphone-12-pro") => (390, 844, true),
                    Some("iphone-14-pro-max") => (430, 932, true),
                    Some("pixel-7") => (412, 915, true),
                    Some("ipad-mini") => (768, 1024, true),
                    Some("ipad-air") => (820, 1180, true),
                    Some("ipad-pro") => (1024, 1366, true),
                    _ => (1280, 800, false),
                };
                let (w, h) = if input.orientation.as_deref() == Some("landscape") {
                    (h, w)
                } else {
                    (w, h)
                };
                page.execute(SetDeviceMetricsOverrideParams::new(w, h, 2.0, mobile))
                    .await
                    .map_err(|e| format!("setDeviceMetrics failed: {e}"))?;
                Ok(())
            }
            _ => {
                page.execute(ClearDeviceMetricsOverrideParams::default())
                    .await
                    .map_err(|e| format!("clearDeviceMetrics failed: {e}"))?;
                Ok(())
            }
        }
    })
    .await;
    match result {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, &e),
    }
}

async fn screenshot_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let t = tab.lock().await;
    let params = ScreenshotParams::builder()
        .format(CaptureScreenshotFormat::Png)
        .build();
    match t.page.screenshot(params).await {
        Ok(bytes) => Json(json!({ "pngBase64": B64.encode(bytes) })).into_response(),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, &format!("screenshot failed: {e}")),
    }
}

async fn input_forward(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<InputForward>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let t = tab.lock().await;
    let page = &t.page;
    let result: Result<(), String> = (async {
        match input.kind.as_str() {
            "click" => dispatch_click(page, input.x.unwrap_or(0.0), input.y.unwrap_or(0.0)).await,
            "text" => {
                let text = input.text.clone().unwrap_or_default();
                page.execute(InsertTextParams::new(text))
                    .await
                    .map_err(|e| format!("insertText failed: {e}"))?;
                Ok(())
            }
            "key" => dispatch_key(page, &input.key.clone().unwrap_or_default()).await,
            _ => Err("unknown input type".to_string()),
        }
    })
    .await;
    match result {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(e) => err(StatusCode::BAD_REQUEST, &e),
    }
}

async fn dialog_tab(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<DialogInput>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let page = { tab.lock().await.page.clone() };
    let mut params = HandleJavaScriptDialogParams::new(input.accept.unwrap_or(true));
    if let Some(text) = &input.prompt_text {
        params.prompt_text = Some(text.clone());
    }
    match page.execute(params).await {
        Ok(_) => {
            let mut t = tab.lock().await;
            t.dialog = None;
            Json(json!({ "ok": true })).into_response()
        }
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, &format!("dialog failed: {e}")),
    }
}

async fn recording_tab(
    State(state): State<Arc<AppState>>,
    Path((id, action)): Path<(String, String)>,
) -> impl IntoResponse {
    let Some(tab) = get_tab(&state, &id).await else {
        return err(StatusCode::NOT_FOUND, "tab not found");
    };
    let mut t = tab.lock().await;
    match action.as_str() {
        "start" => {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let dir = state
                .data_dir
                .join("recordings")
                .join(format!("{}-{stamp}", id));
            let _ = std::fs::create_dir_all(&dir);
            t.recording_dir = Some(dir.clone());
            t.recording_frames = 0;
            Json(json!({ "ok": true, "dir": dir.to_string_lossy() })).into_response()
        }
        "stop" => {
            let dir = t.recording_dir.take();
            let frames = t.recording_frames;
            let path = dir
                .clone()
                .map(|d| d.join("index.json").to_string_lossy().to_string())
                .unwrap_or_default();
            if let Some(d) = &dir {
                let _ = std::fs::write(
                    d.join("index.json"),
                    json!({ "frames": frames, "tabId": id }).to_string(),
                );
            }
            Json(json!({ "ok": true, "frames": frames, "dir": path })).into_response()
        }
        _ => err(StatusCode::NOT_FOUND, "unknown recording action"),
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let mut port: u16 = std::env::var("BROWSER_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--port" {
            if let Some(v) = args.next() {
                port = v.parse().unwrap_or(port);
            }
        }
    }
    let token = std::env::var("T1CODE_BROWSER_TOKEN").unwrap_or_else(|_| "dev-token".to_string());
    let data_dir = std::env::var("T1CODE_BROWSER_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("t1code-browser-server"));
    let _ = std::fs::create_dir_all(&data_dir);
    let chrome = match discover_chrome() {
        Some(p) => p,
        None => {
            eprintln!("no Chrome/Chromium executable found");
            std::process::exit(2);
        }
    };
    let profile_dir = data_dir.join("profile");
    let config = BrowserConfig::builder()
        .chrome_executable(&chrome)
        .new_headless_mode()
        .user_data_dir(&profile_dir)
        .window_size(1280, 800)
        .build().map_err(|e| anyhow::anyhow!(e))?;
    let (browser, mut handler) = Browser::launch(config).await?;
    tokio::spawn(async move {
        while let Some(h) = handler.next().await {
            match h {
                Ok(_) => continue,
                Err(e) => eprintln!("handler error: {e}"),
            }
        }
        eprintln!("handler stream ended");
    });
    let state = Arc::new(AppState {
        browser,
        token,
        data_dir,
        tabs: Mutex::new(HashMap::new()),
        events: Mutex::new(VecDeque::new()),
        event_seq: AtomicU64::new(0),
        tab_counter: AtomicU64::new(0),
    });
    let app = Router::new()
        .route("/health", get(health))
        .route("/tabs", get(list_tabs))
        .route("/tabs/open", post(open_tab))
        .route("/tabs/:id/navigate", post(navigate_tab))
        .route("/tabs/:id/close", post(close_tab))
        .route("/tabs/:id/snapshot", post(snapshot_tab))
        .route("/tabs/:id/act", post(act_tab))
        .route("/tabs/:id/evaluate", post(evaluate_tab))
        .route("/tabs/:id/wait", post(wait_tab))
        .route("/tabs/:id/resize", post(resize_tab))
        .route("/tabs/:id/screenshot", post(screenshot_tab))
        .route("/tabs/:id/dialog", post(dialog_tab))
        .route("/tabs/:id/input", post(input_forward))
        .route("/tabs/:id/recording/:action", post(recording_tab))
        .route("/tabs/:id/frame", get(frame_poll))
        .route("/events", get(events_since))
        .layer(middleware::from_fn_with_state(state.clone(), auth))
        .with_state(state);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let actual = listener.local_addr()?.port();
    println!("PORT {actual}");
    { use std::io::Write; let _ = std::io::stdout().flush(); }
    axum::serve(listener, app)
        .await
        .map_err(|e| anyhow::anyhow!("serve failed: {e}"))?;
    Ok(())
}
