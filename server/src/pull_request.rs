//! Typed pull-request diff endpoint (source: PullRequestService.diff +
//! GitHubPullRequestApi.getPullRequestDiff over the files REST API).
//! Transport is the gh CLI in argv form (no shell), matching the
//! source's credential-backed REST calls from the client's side.

use std::io::Read;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::usage::cursor_safe_int;
use crate::AppState;

const DIFF_FILES_PAGE_SIZE: usize = 30;
const DIFF_MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
const WITHHELD_FILE_DIFF_MAX_OUTPUT_BYTES: usize = 32 * 1024 * 1024;
const WITHHELD_FILE_MAX_LINE_LENGTH: usize = 1000;
const DIFF_TIMEOUT: Duration = Duration::from_secs(60);
const ENTRY: &str = "diff --git ";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffRequest {
    /// Accepted for contracts parity; NSH resolves no project registry.
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub repository: String,
    pub number: i64,
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
}

#[derive(Debug)]
pub(crate) enum PrError {
    Operation(String),
    CliMissing,
}

fn operation_response(detail: String) -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "_tag": "PullRequestOperationError",
            "operation": "diff",
            "detail": detail,
        })),
    )
        .into_response()
}

fn unavailable_response() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "_tag": "PullRequestUnavailableError",
            "reason": "cli-missing",
        })),
    )
        .into_response()
}

/// POST /api/pull-requests/diff (contracts EnvironmentPullRequestsHttpApi).
pub async fn diff_handler(
    State(state): State<std::sync::Arc<AppState>>,
    headers: HeaderMap,
    Json(request): Json<DiffRequest>,
) -> Response {
    if !crate::authorized(&state, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "unauthorized" })),
        )
            .into_response();
    }
    state.touch();
    match get_pull_request_diff(&request).await {
        Ok(slice) => Json(slice).into_response(),
        Err(PrError::CliMissing) => unavailable_response(),
        Err(PrError::Operation(detail)) => operation_response(detail),
    }
}

struct GhOut {
    bytes: Vec<u8>,
    truncated: bool,
}

fn run_gh_blocking(
    args: &[String],
    cwd: Option<&str>,
    max_bytes: usize,
    timeout: Duration,
) -> Result<GhOut, PrError> {
    let mut command = std::process::Command::new("gh");
    command.args(args);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    command
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = command.spawn().map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            PrError::CliMissing
        } else {
            PrError::Operation(format!("cannot start gh: {error}"))
        }
    })?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    let mut stderr = child.stderr.take().expect("piped stderr");
    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        let mut buf: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 65536];
        loop {
            match stdout.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.len() > max_bytes {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let _ = tx.send(buf);
    });
    let deadline = Instant::now() + timeout;
    let bytes = loop {
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(buf) => break buf,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(PrError::Operation(
                        "GitHub request timed out.".to_string(),
                    ));
                }
                match child.try_wait() {
                    Ok(Some(_)) => {
                        // Reader thread finishes at EOF; keep collecting.
                    }
                    Ok(None) => {}
                    Err(_) => {
                        let _ = child.kill();
                        return Err(PrError::Operation("GitHub request failed.".to_string()));
                    }
                }
                continue;
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break Vec::new(),
        }
    };
    let status = child.wait().map_err(|error| {
        PrError::Operation(format!("GitHub request failed: {error}"))
    })?;
    if !status.success() {
        let mut err_text = String::new();
        let _ = stderr.read_to_string(&mut err_text);
        let detail = err_text.trim();
        return Err(PrError::Operation(if detail.is_empty() {
            format!("gh api failed (exit {})", status.code().unwrap_or(-1))
        } else {
            format!("gh api failed: {}", &detail[..detail.len().min(500)])
        }));
    }
    let truncated = bytes.len() > max_bytes;
    Ok(GhOut {
        bytes: bytes[..bytes.len().min(max_bytes)].to_vec(),
        truncated,
    })
}

async fn gh_api(path: &str, accept: Option<&str>, max_bytes: usize) -> Result<GhOut, PrError> {
    let mut args = vec!["api".to_string(), path.to_string()];
    if let Some(accept) = accept {
        args.push("-H".to_string());
        args.push(format!("Accept: {accept}"));
    }
    gh_run(args, None, max_bytes, DIFF_TIMEOUT).await
}

async fn gh_run(
    args: Vec<String>,
    cwd: Option<String>,
    max_bytes: usize,
    timeout: Duration,
) -> Result<GhOut, PrError> {
    tokio::task::spawn_blocking(move || run_gh_blocking(&args, cwd.as_deref(), max_bytes, timeout))
        .await
        .map_err(|_| PrError::Operation("GitHub request failed.".to_string()))?
}

fn parse_repository_selector(repository: &str) -> (String, String) {
    let parts: Vec<&str> = repository.trim().split('/').filter(|p| !p.is_empty()).collect();
    let name = parts.last().copied().unwrap_or("").to_string();
    let owner = if parts.len() >= 2 {
        parts[parts.len() - 2].to_string()
    } else {
        String::new()
    };
    (owner, name)
}

/// diffCursorPage: ^[1-9][0-9]{0,6}$
fn diff_cursor_page(cursor: &str) -> Option<i64> {
    let bytes = cursor.as_bytes();
    if bytes.is_empty() || bytes.len() > 7 || !(b'1'..=b'9').contains(&bytes[0]) {
        return None;
    }
    if !bytes.iter().all(|b| b.is_ascii_digit()) {
        return None;
    }
    cursor.parse::<i64>().ok()
}

fn is_commit_sha(value: &str) -> bool {
    // /^[0-9a-f]{7,64}$/i
    (7..=64).contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_hexdigit())
}

async fn files_page_async(
    owner: &str,
    name: &str,
    number: i64,
    commit: Option<&str>,
    page: i64,
) -> Result<Value, PrError> {
    let path = match commit {
        Some(commit) => {
            format!("repos/{owner}/{name}/commits/{commit}?per_page={DIFF_FILES_PAGE_SIZE}&page={page}")
        }
        None => format!(
            "repos/{owner}/{name}/pulls/{number}/files?per_page={DIFF_FILES_PAGE_SIZE}&page={page}"
        ),
    };
    let response = gh_api(&path, None, DIFF_MAX_OUTPUT_BYTES).await?;
    if response.truncated {
        return Err(PrError::Operation(format!(
            "Page {page} of the changed files was too large to read."
        )));
    }
    let text = String::from_utf8_lossy(&response.bytes);
    let parsed: Value = serde_json::from_str(&text)
        .map_err(|_| PrError::Operation("GitHub returned an unreadable diff page.".to_string()))?;
    let entries: Vec<Value> = match commit {
        Some(_) => parsed
            .get("files")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default(),
        None => match parsed {
            Value::Array(items) => items,
            _ => {
                return Err(PrError::Operation(
                    "GitHub returned an unreadable diff page.".to_string(),
                ))
            }
        },
    };
    let files = to_files_patch(&entries);
    let more_pages = files.raw_count >= DIFF_FILES_PAGE_SIZE;
    let mut slice = json!({
        "patch": files.patch,
        "truncated": files.truncated,
        "nextCursor": if more_pages { json!(page + 1) } else { Value::Null },
    });
    if !files.omitted.is_empty() {
        slice["omittedFileStats"] = json!(files.omitted);
    }
    Ok(slice)
}

async fn get_pull_request_diff(request: &DiffRequest) -> Result<Value, PrError> {
    let repository = request.repository.trim();
    if repository.is_empty() || request.number <= 0 {
        return Err(PrError::Operation(
            "repository and number are required".to_string(),
        ));
    }
    if let Some(commit) = &request.commit {
        if !is_commit_sha(commit) {
            return Err(PrError::Operation(
                "The named commit was not a commit sha.".to_string(),
            ));
        }
    }
    let (owner, name) = parse_repository_selector(repository);
    if let Some(path) = &request.path {
        let api_path = match &request.commit {
            Some(commit) => format!("repos/{owner}/{name}/commits/{commit}"),
            None => format!("repos/{owner}/{name}/pulls/{}", request.number),
        };
        let full = gh_api(
            &api_path,
            Some("application/vnd.github.diff"),
            WITHHELD_FILE_DIFF_MAX_OUTPUT_BYTES,
        )
        .await?;
        if full.truncated {
            return Err(PrError::Operation(format!(
                "The diff for {path} is too large to load."
            )));
        }
        let body = String::from_utf8_lossy(&full.bytes).into_owned();
        let Some(section) = diff_file_section(&body, path) else {
            return Err(PrError::Operation(format!(
                "GitHub's diff does not include {path}."
            )));
        };
        return Ok(json!({
            "patch": truncate_long_diff_lines(&section, WITHHELD_FILE_MAX_LINE_LENGTH),
            "truncated": false,
            "nextCursor": Value::Null,
        }));
    }
    if let Some(cursor) = &request.cursor {
        let Some(page) = diff_cursor_page(cursor) else {
            return Err(PrError::Operation(
                "The diff cursor was not one this pull request handed out.".to_string(),
            ));
        };
        return files_page_async(&owner, &name, request.number, request.commit.as_deref(), page)
            .await;
    }
    if request.commit.is_some() {
        let mut slice = files_page_async(
            &owner,
            &name,
            request.number,
            request.commit.as_deref(),
            1,
        )
        .await?;
        slice["withheldFilesReadable"] = json!(true);
        return Ok(slice);
    }
    let api_path = format!("repos/{owner}/{name}/pulls/{}", request.number);
    match gh_api(&api_path, Some("application/vnd.github.diff"), DIFF_MAX_OUTPUT_BYTES).await {
        Ok(full) if !full.truncated => Ok(json!({
            "patch": String::from_utf8_lossy(&full.bytes).into_owned(),
            "truncated": false,
            "nextCursor": Value::Null,
        })),
        Ok(_) => {
            let mut slice = files_page_async(&owner, &name, request.number, None, 1).await?;
            slice["withheldFilesReadable"] = json!(true);
            Ok(slice)
        }
        Err(PrError::CliMissing) => Err(PrError::CliMissing),
        Err(PrError::Operation(detail)) => {
            match files_page_async(&owner, &name, request.number, None, 1).await {
                Ok(slice) => Ok(slice),
                Err(_) => Err(PrError::Operation(detail)),
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Patch assembly (source gitHubPullRequestJson toFilesPatch)
// ---------------------------------------------------------------------------

struct RawFile {
    filename: String,
    status: Option<String>,
    previous_filename: Option<String>,
    patch: Option<String>,
    additions: Option<i64>,
    deletions: Option<i64>,
}

fn decode_file_entry(value: &Value) -> Option<RawFile> {
    let obj = value.as_object()?;
    let filename = obj.get("filename")?.as_str()?.to_string();
    let opt_str = |key: &str| -> Option<Option<String>> {
        match obj.get(key) {
            None | Some(Value::Null) => Some(None),
            Some(Value::String(s)) => Some(Some(s.clone())),
            Some(_) => None,
        }
    };
    let opt_int = |key: &str| -> Option<Option<i64>> {
        match obj.get(key) {
            None | Some(Value::Null) => Some(None),
            Some(v) => cursor_safe_int(Some(v)).map(Some),
        }
    };
    Some(RawFile {
        filename,
        status: opt_str("status")?,
        previous_filename: opt_str("previous_filename")?,
        patch: opt_str("patch")?,
        additions: opt_int("additions")?,
        deletions: opt_int("deletions")?,
    })
}

struct FilesPatch {
    patch: String,
    truncated: bool,
    raw_count: usize,
    omitted: Vec<Value>,
}

fn to_files_patch(entries: &[Value]) -> FilesPatch {
    let mut sections: Vec<String> = Vec::new();
    let mut omitted: Vec<Value> = Vec::new();
    let mut truncated = false;
    for entry in entries {
        let Some(file) = decode_file_entry(entry) else {
            continue;
        };
        let hunks = file.patch.clone().unwrap_or_default();
        let status = file
            .status
            .as_deref()
            .map(|s| s.trim().to_lowercase());
        if hunks.is_empty() {
            let additions = file.additions.unwrap_or(0);
            let deletions = file.deletions.unwrap_or(0);
            if additions + deletions > 0 || status.as_deref() == Some("modified") {
                truncated = true;
                omitted.push(json!({
                    "path": file.filename,
                    "additions": additions,
                    "deletions": deletions,
                }));
            }
        }
        let old_path = if status.as_deref() == Some("renamed") {
            file.previous_filename
                .clone()
                .unwrap_or_else(|| file.filename.clone())
        } else {
            file.filename.clone()
        };
        let mut header_lines: Vec<String> = vec![format!(
            "diff --git {} {}",
            quote_git_patch_path(&format!("a/{old_path}")),
            quote_git_patch_path(&format!("b/{}", file.filename))
        )];
        if status.as_deref() == Some("added") {
            header_lines.push("new file mode 100644".to_string());
        }
        if status.as_deref() == Some("removed") {
            header_lines.push("deleted file mode 100644".to_string());
        }
        if status.as_deref() == Some("renamed") {
            let similarity =
                if !hunks.is_empty() || (file.additions.unwrap_or(0) + file.deletions.unwrap_or(0)) > 0 {
                    0
                } else {
                    100
                };
            header_lines.push(format!("similarity index {similarity}%"));
            header_lines.push(format!(
                "rename from {}",
                quote_git_patch_path(&old_path)
            ));
            header_lines.push(format!(
                "rename to {}",
                quote_git_patch_path(&file.filename)
            ));
        }
        header_lines.push(format!(
            "--- {}",
            if status.as_deref() == Some("added") {
                "/dev/null".to_string()
            } else {
                quote_git_patch_path(&format!("a/{old_path}"))
            }
        ));
        header_lines.push(format!(
            "+++ {}",
            if status.as_deref() == Some("removed") {
                "/dev/null".to_string()
            } else {
                quote_git_patch_path(&format!("b/{}", file.filename))
            }
        ));
        let header = header_lines.join("\n");
        if hunks.is_empty() {
            sections.push(format!("{header}\n"));
        } else {
            let trimmed = hunks.trim_end_matches('\n');
            sections.push(format!("{header}\n{trimmed}\n"));
        }
    }
    FilesPatch {
        patch: sections.join(""),
        truncated,
        raw_count: entries.len(),
        omitted,
    }
}

/// quoteGitPatchPath (shared/gitPatchPath): quote only when the body
/// needed escapes; octal escapes for control characters.
fn quote_git_patch_path(path: &str) -> String {
    let mut body = String::new();
    let mut quoting = false;
    for ch in path.chars() {
        let escaped: Option<String> = match ch {
            '"' => Some("\\\"".to_string()),
            '\\' => Some("\\\\".to_string()),
            '\u{7}' => Some("\\a".to_string()),
            '\u{8}' => Some("\\b".to_string()),
            '\t' => Some("\\t".to_string()),
            '\n' => Some("\\n".to_string()),
            '\u{b}' => Some("\\v".to_string()),
            '\u{c}' => Some("\\f".to_string()),
            '\r' => Some("\\r".to_string()),
            _ => None,
        };
        if let Some(escape) = escaped {
            body.push_str(&escape);
            quoting = true;
            continue;
        }
        let code = ch as u32;
        if code < 0x20 || code == 0x7f {
            body.push_str(&format!("\\{:03o}", code));
            quoting = true;
            continue;
        }
        body.push(ch);
    }
    if quoting {
        format!("\"{body}\"")
    } else {
        path.to_string()
    }
}

fn unescape_body(body: &str) -> String {
    if !body.contains('\\') {
        return body.to_string();
    }
    let chars: Vec<char> = body.chars().collect();
    let mut bytes: Vec<u8> = Vec::new();
    let mut literal = String::new();
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if c != '\\' {
            literal.push(c);
            i += 1;
            continue;
        }
        let Some(escaped) = chars.get(i + 1).copied() else {
            bytes.extend_from_slice(literal.as_bytes());
            literal.clear();
            bytes.push(0x5c);
            break;
        };
        let named: Option<u8> = match escaped {
            '"' => Some(0x22),
            '\\' => Some(0x5c),
            'a' => Some(0x07),
            'b' => Some(0x08),
            'f' => Some(0x0c),
            'n' => Some(0x0a),
            'r' => Some(0x0d),
            't' => Some(0x09),
            'v' => Some(0x0b),
            _ => None,
        };
        if let Some(byte) = named {
            bytes.extend_from_slice(literal.as_bytes());
            literal.clear();
            bytes.push(byte);
            i += 2;
            continue;
        }
        if i + 3 < chars.len() + 1 && i + 4 <= chars.len() {
            let octal: String = chars[i + 1..i + 4].iter().collect();
            if octal.chars().all(|c| ('0'..='7').contains(&c)) {
                bytes.extend_from_slice(literal.as_bytes());
                literal.clear();
                bytes.push(u8::from_str_radix(&octal, 8).unwrap_or(0));
                i += 4;
                continue;
            }
        }
        literal.push(escaped);
        i += 2;
    }
    bytes.extend_from_slice(literal.as_bytes());
    String::from_utf8_lossy(&bytes).into_owned()
}

fn unquote_git_patch_path(token: &str) -> String {
    if token.len() >= 2 && token.starts_with('"') && token.ends_with('"') {
        unescape_body(&token[1..token.len() - 1])
    } else {
        unescape_body(token)
    }
}

fn quoted_end(rest: &str) -> Option<usize> {
    let chars: Vec<(usize, char)> = rest.char_indices().collect();
    let mut idx = 1usize;
    while idx < chars.len() {
        let (pos, ch) = chars[idx];
        if ch == '\\' {
            idx += 2;
            continue;
        }
        if ch == '"' {
            return Some(pos);
        }
        idx += 1;
    }
    None
}

fn side_path(rest: &str, prefix: &str) -> Option<String> {
    let token = match rest.find('\t') {
        Some(index) => &rest[..index],
        None => rest,
    };
    if token == "/dev/null" {
        return None;
    }
    let path = unquote_git_patch_path(token);
    Some(
        path.strip_prefix(prefix)
            .map(str::to_string)
            .unwrap_or(path),
    )
}

fn header_side(token: &str, prefix: &str) -> Option<String> {
    let path = unquote_git_patch_path(token);
    path.strip_prefix(prefix).map(str::to_string)
}

fn header_paths(rest: &str) -> (Option<String>, Option<String>) {
    if let Some(first) = rest.strip_prefix('"') {
        let _ = first;
        let Some(end) = quoted_end(rest) else {
            return (None, None);
        };
        let after = &rest[end + 1..];
        if !after.starts_with(' ') {
            return (None, None);
        }
        return (
            header_side(&rest[..=end], "a/"),
            header_side(&rest[end + 2..], "b/"),
        );
    }
    if rest.ends_with('"') {
        let Some(opens) = rest.find('"') else {
            return (None, None);
        };
        if opens < 1 || !rest[..opens].ends_with(' ') {
            return (None, None);
        }
        return (
            header_side(&rest[..opens - 1], "a/"),
            header_side(&rest[opens..], "b/"),
        );
    }
    if !rest.starts_with("a/") {
        return (None, None);
    }
    let mut splits: Vec<usize> = Vec::new();
    let mut from = 0usize;
    while let Some(at) = rest[from..].find(" b/") {
        splits.push(from + at);
        from = from + at + 1;
    }
    let chosen = splits
        .iter()
        .copied()
        .find(|at| &rest[2..*at] == &rest[*at + 3..])
        .or_else(|| if splits.len() == 1 { Some(splits[0]) } else { None });
    match chosen {
        Some(at) => (
            Some(rest[2..at].to_string()),
            Some(rest[at + 3..].to_string()),
        ),
        None => (None, None),
    }
}

struct HeadEntry {
    old_path: Option<String>,
    new_path: Option<String>,
}

fn parse_first_entry_head(section: &str) -> HeadEntry {
    let mut entry = HeadEntry {
        old_path: None,
        new_path: None,
    };
    let mut in_body = false;
    let mut started = false;
    for line in section.lines() {
        if line.starts_with(ENTRY) {
            if started {
                break;
            }
            started = true;
            let (old_path, new_path) = header_paths(&line[ENTRY.len()..]);
            entry.old_path = old_path;
            entry.new_path = new_path;
            continue;
        }
        if !started || in_body {
            if line.starts_with("@@") {
                in_body = true;
            }
            continue;
        }
        if line.starts_with("@@") {
            in_body = true;
        } else if let Some(rest) = line.strip_prefix("copy from ") {
            entry.old_path = Some(unquote_git_patch_path(rest));
        } else if let Some(rest) = line.strip_prefix("copy to ") {
            entry.new_path = Some(unquote_git_patch_path(rest));
        } else if let Some(rest) = line.strip_prefix("rename from ") {
            entry.old_path = Some(unquote_git_patch_path(rest));
        } else if let Some(rest) = line.strip_prefix("rename to ") {
            entry.new_path = Some(unquote_git_patch_path(rest));
        } else if let Some(rest) = line.strip_prefix("--- ") {
            entry.old_path = side_path(rest, "a/");
        } else if let Some(rest) = line.strip_prefix("+++ ") {
            entry.new_path = side_path(rest, "b/");
        }
    }
    entry
}

fn next_entry(patch: &str, from: usize) -> Option<usize> {
    let needle = format!("\n{ENTRY}");
    patch[from..].find(&needle).map(|at| from + at + 1)
}

/// The one file's section of a multi-file patch (source diffFileSection).
fn diff_file_section(patch: &str, path: &str) -> Option<String> {
    let mut start = if patch.starts_with(ENTRY) {
        Some(0)
    } else {
        next_entry(patch, 0)
    };
    while let Some(current) = start {
        let end = next_entry(patch, current);
        let section = match end {
            Some(e) => &patch[current..e],
            None => &patch[current..],
        };
        let hunk = section.find("\n@@");
        let head = match hunk {
            Some(index) => &section[..index],
            None => section,
        };
        let entry = parse_first_entry_head(head);
        if entry.new_path.as_deref().or(entry.old_path.as_deref()) == Some(path) {
            return Some(section.to_string());
        }
        start = end;
    }
    None
}

fn group_thousands(value: usize) -> String {
    let digits = value.to_string();
    let bytes = digits.as_bytes();
    let mut out = String::new();
    for (i, digit) in bytes.iter().enumerate() {
        if i > 0 && (bytes.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(*digit as char);
    }
    out
}

/// Cuts hunk lines past max_length (source truncateLongDiffLines);
/// byte-based on char boundaries instead of UTF-16 units.
fn truncate_long_diff_lines(patch: &str, max_length: usize) -> String {
    let mut in_body = false;
    patch
        .split('\n')
        .map(|line| {
            if line.starts_with(ENTRY) {
                in_body = false;
            } else if line.starts_with("@@") {
                in_body = true;
            }
            let content_end = if line.ends_with('\r') {
                line.len() - 1
            } else {
                line.len()
            };
            if !in_body || content_end <= max_length + 1 {
                return line.to_string();
            }
            let mut end = max_length + 1;
            while end > 0 && !line.is_char_boundary(end) {
                end -= 1;
            }
            format!(
                "{}{}…[{} more characters]{}",
                &line[..end],
                "",
                group_thousands(content_end - end),
                &line[content_end..]
            )
            .replace("…[", " …[")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// Read surface (source: PullRequestService list/detail + IssueService
// reads): the NSH client's existing gh GraphQL/pr-view shapes executed
// server-side. Response shapes stay the client's current internal
// shapes; the typed service boundary is what aligns.
// ---------------------------------------------------------------------------

const GH_PR_SELECTION: &str = "number title state isDraft author{login} labels(first:20){nodes{name color description}} additions deletions createdAt updatedAt url headRefName baseRefName reviewDecision mergeable reviewRequests(first:10){nodes{requestedReviewer{... on User{login}}}} statusCheckRollup{contexts(first:100){nodes{__typename ... on CheckRun{name status conclusion} ... on StatusContext{context state}}}}";
const GH_ISSUE_SELECTION: &str = "number title state stateReason author{login} labels(first:20){nodes{name color description}} assignees(first:10){nodes{login}} comments{totalCount} createdAt updatedAt url";
const GH_MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;

pub(crate) fn rpc_error_value(operation: &str, error: &PrError) -> Value {
    match error {
        PrError::CliMissing => {
            json!({"_tag": "PullRequestUnavailableError", "reason": "cli-missing"})
        }
        PrError::Operation(detail) => json!({
            "_tag": "PullRequestOperationError",
            "operation": operation,
            "detail": detail,
        }),
    }
}

struct GhCtx {
    host: String,
    repository: String,
    project_id: String,
    project_title: String,
    env_id: String,
}

fn gh_ctx(payload: &Value) -> GhCtx {
    GhCtx {
        host: payload
            .get("host")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .unwrap_or("github.com")
            .to_string(),
        repository: payload
            .get("repository")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        project_id: payload
            .get("projectId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        project_title: payload
            .get("projectTitle")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        env_id: payload
            .get("envId")
            .and_then(Value::as_str)
            .unwrap_or("local")
            .to_string(),
    }
}

fn owner_name(repository: &str) -> Result<(String, String), PrError> {
    let (owner, name) = parse_repository_selector(repository);
    if owner.is_empty() || name.is_empty() {
        return Err(PrError::Operation(
            "repository must be owner/name".to_string(),
        ));
    }
    Ok((owner, name))
}

async fn gh_graphql(query: &str, vars: &[(String, String)], host: Option<&str>) -> Result<Value, PrError> {
    let mut args: Vec<String> = vec!["api".to_string(), "graphql".to_string()];
    if let Some(host) = host.filter(|h| !h.is_empty() && *h != "github.com") {
        args.push("--hostname".to_string());
        args.push(host.to_string());
    }
    args.push("-f".to_string());
    args.push(format!("query={query}"));
    for (key, value) in vars {
        args.push("-F".to_string());
        args.push(format!("{key}={value}"));
    }
    let out = gh_run(args, None, GH_MAX_OUTPUT_BYTES, Duration::from_secs(45)).await?;
    if out.truncated {
        return Err(PrError::Operation(
            "GitHub response was too large to read.".to_string(),
        ));
    }
    let parsed: Value = serde_json::from_slice(&out.bytes)
        .map_err(|_| PrError::Operation("GitHub returned an unreadable response.".to_string()))?;
    if let Some(errors) = parsed.get("errors").and_then(Value::as_array) {
        if let Some(first) = errors.first() {
            let message = first
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("GitHub GraphQL error");
            return Err(PrError::Operation(message.to_string()));
        }
    }
    Ok(parsed)
}

fn gql_nodes(v: Option<&Value>) -> Vec<Value> {
    v.and_then(|x| x.get("nodes"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter(|n| n.is_object())
                .cloned()
                .collect()
        })
        .unwrap_or_default()
}

fn gql_page_info(v: Option<&Value>) -> (Option<String>, bool) {
    (
        v.and_then(|x| x.get("endCursor"))
            .and_then(Value::as_str)
            .map(str::to_string),
        v.and_then(|x| x.get("hasNextPage"))
            .and_then(Value::as_bool)
            .unwrap_or(false),
    )
}

fn labels_from_array(v: Option<&Value>) -> Vec<Value> {
    let Some(Value::Array(items)) = v else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|raw| {
            let obj = raw.as_object()?;
            let name = obj.get("name")?.as_str()?;
            Some(json!({
                "name": name,
                "color": obj.get("color").and_then(Value::as_str),
                "description": obj.get("description").and_then(Value::as_str),
            }))
        })
        .collect()
}

fn labels_from_conn(v: Option<&Value>) -> Vec<Value> {
    labels_from_array(Some(&Value::Array(gql_nodes(v))))
}

fn gh_author(v: Option<&Value>) -> (String, Option<String>) {
    let login = v
        .and_then(|x| x.get("login"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("ghost")
        .to_string();
    let name = v
        .and_then(|x| x.get("name"))
        .and_then(Value::as_str)
        .filter(|s| *s != login)
        .map(str::to_string);
    (login, name)
}

fn gh_checks_state(rollup: &[Value]) -> Option<String> {
    if rollup.is_empty() {
        return None;
    }
    let mut passing = false;
    for raw in rollup {
        let Some(r) = raw.as_object() else {
            continue;
        };
        if r.get("__typename").and_then(Value::as_str) == Some("StatusContext") {
            match r.get("state").and_then(Value::as_str).unwrap_or("") {
                "FAILURE" | "ERROR" => return Some("failing".to_string()),
                "PENDING" | "EXPECTED" => return Some("pending".to_string()),
                "SUCCESS" => passing = true,
                _ => {}
            }
            continue;
        }
        let status = r.get("status").and_then(Value::as_str).unwrap_or("");
        let conclusion = r.get("conclusion").and_then(Value::as_str).unwrap_or("");
        if status != "COMPLETED" {
            return Some("pending".to_string());
        }
        match conclusion {
            "FAILURE" | "CANCELLED" | "TIMED_OUT" => return Some("failing".to_string()),
            "ACTION_REQUIRED" => return Some("pending".to_string()),
            "SUCCESS" | "NEUTRAL" | "SKIPPED" => passing = true,
            _ => {}
        }
    }
    if passing {
        Some("passing".to_string())
    } else {
        None
    }
}

fn review_decision(raw: Option<&Value>) -> Value {
    match raw.and_then(Value::as_str) {
        Some("APPROVED") => json!("approved"),
        Some("CHANGES_REQUESTED") => json!("changes-requested"),
        Some("REVIEW_REQUIRED") => json!("review-required"),
        _ => Value::Null,
    }
}

fn parse_pr_page(payload: &Value, ctx: &GhCtx) -> Value {
    let conn = payload
        .get("data")
        .and_then(|d| d.get("repository"))
        .and_then(|r| r.get("pullRequests"));
    let Some(conn) = conn else {
        return json!({"items": [], "endCursor": Value::Null, "hasNextPage": false});
    };
    let mut items = Vec::new();
    for r in gql_nodes(Some(conn)) {
        let Some(number) = r.get("number").and_then(Value::as_i64) else {
            continue;
        };
        let Some(title) = r.get("title").and_then(Value::as_str) else {
            continue;
        };
        let state_raw = r
            .get("state")
            .and_then(Value::as_str)
            .unwrap_or("open")
            .to_lowercase();
        let (login, author_name) = gh_author(r.get("author"));
        let mut review_request_logins: Vec<Value> = Vec::new();
        for node in gql_nodes(r.get("reviewRequests")) {
            let reviewer_login = node
                .get("requestedReviewer")
                .and_then(|x| x.get("login"))
                .and_then(Value::as_str)
                .or_else(|| node.get("login").and_then(Value::as_str));
            if let Some(login) = reviewer_login {
                review_request_logins.push(json!(login));
            }
        }
        let rollup_contexts = r
            .get("statusCheckRollup")
            .map(|rollup| gql_nodes(rollup.get("contexts")))
            .unwrap_or_default();
        items.push(json!({
            "number": number,
            "title": title,
            "state": if state_raw == "merged" { "merged" } else if state_raw == "closed" { "closed" } else { "open" },
            "isDraft": r.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
            "authorLogin": login,
            "authorName": author_name,
            "labels": labels_from_conn(r.get("labels")),
            "additions": r.get("additions").and_then(Value::as_i64).unwrap_or(0),
            "deletions": r.get("deletions").and_then(Value::as_i64).unwrap_or(0),
            "createdAt": r.get("createdAt").and_then(Value::as_str).unwrap_or(""),
            "updatedAt": r.get("updatedAt").and_then(Value::as_str).unwrap_or(""),
            "url": r.get("url").and_then(Value::as_str).unwrap_or(""),
            "headRefName": r.get("headRefName").and_then(Value::as_str).unwrap_or(""),
            "baseRefName": r.get("baseRefName").and_then(Value::as_str).unwrap_or(""),
            "reviewDecision": review_decision(r.get("reviewDecision")),
            "reviewRequestLogins": review_request_logins,
            "mergeable": match r.get("mergeable").and_then(Value::as_str) {
                Some("CONFLICTING") => "conflicting",
                Some("MERGEABLE") => "mergeable",
                _ => "unknown",
            },
            "checksState": gh_checks_state(&rollup_contexts),
            "repository": ctx.repository,
            "host": ctx.host,
            "projectId": ctx.project_id,
            "projectTitle": ctx.project_title,
            "envId": ctx.env_id,
        }));
    }
    let (end_cursor, has_next) = gql_page_info(conn.get("pageInfo"));
    json!({"items": items, "endCursor": end_cursor, "hasNextPage": has_next})
}

fn parse_issue_page(payload: &Value, ctx: &GhCtx, from_search: bool) -> Value {
    let conn = if from_search {
        payload.get("data").and_then(|d| d.get("search"))
    } else {
        payload
            .get("data")
            .and_then(|d| d.get("repository"))
            .and_then(|r| r.get("issues"))
    };
    let Some(conn) = conn else {
        return json!({"items": [], "endCursor": Value::Null, "hasNextPage": false});
    };
    let mut items = Vec::new();
    for raw in gql_nodes(Some(conn)) {
        let r = if from_search {
            raw.get("issue").cloned().unwrap_or(raw.clone())
        } else {
            raw.clone()
        };
        let Some(obj) = r.as_object() else {
            continue;
        };
        let Some(number) = obj.get("number").and_then(Value::as_i64) else {
            continue;
        };
        let Some(title) = obj.get("title").and_then(Value::as_str) else {
            continue;
        };
        let (login, author_name) = gh_author(obj.get("author"));
        let assignees: Vec<Value> = gql_nodes(obj.get("assignees"))
            .iter()
            .filter_map(|n| n.get("login").and_then(Value::as_str).map(|s| json!(s)))
            .collect();
        items.push(json!({
            "number": number,
            "title": title,
            "state": if obj.get("state").and_then(Value::as_str).map(|s| s.to_uppercase()).as_deref() == Some("CLOSED") { "closed" } else { "open" },
            "closeReason": obj.get("stateReason").and_then(Value::as_str),
            "authorLogin": login,
            "authorName": author_name,
            "labels": labels_from_conn(obj.get("labels")),
            "assignees": assignees,
            "commentCount": obj.get("comments").and_then(|c| c.get("totalCount")).and_then(Value::as_i64).unwrap_or(0),
            "createdAt": obj.get("createdAt").and_then(Value::as_str).unwrap_or(""),
            "updatedAt": obj.get("updatedAt").and_then(Value::as_str).unwrap_or(""),
            "url": obj.get("url").and_then(Value::as_str).unwrap_or(""),
            "repository": ctx.repository,
            "host": ctx.host,
            "projectId": ctx.project_id,
            "projectTitle": ctx.project_title,
            "envId": ctx.env_id,
        }));
    }
    let (end_cursor, has_next) = gql_page_info(conn.get("pageInfo"));
    json!({"items": items, "endCursor": end_cursor, "hasNextPage": has_next})
}

fn str_field(obj: &serde_json::Map<String, Value>, key: &str) -> String {
    obj.get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

fn parse_pr_detail(payload: &Value) -> Option<Value> {
    let r = payload.as_object()?;
    let mut checks: Vec<Value> = Vec::new();
    if let Some(Value::Array(rollup)) = r.get("statusCheckRollup") {
        for raw in rollup {
            let Some(c) = raw.as_object() else {
                continue;
            };
            if c.get("__typename").and_then(Value::as_str) == Some("StatusContext") {
                let st = c.get("state").and_then(Value::as_str).unwrap_or("");
                let status = match st {
                    "SUCCESS" => "success",
                    "FAILURE" | "ERROR" => "failure",
                    _ => "pending",
                };
                let mut check = json!({"name": str_field(c, "context"), "status": status});
                if let Some(url) = c.get("targetUrl").and_then(Value::as_str) {
                    check["detailsUrl"] = json!(url);
                }
                checks.push(check);
            } else {
                let status = c.get("status").and_then(Value::as_str).unwrap_or("");
                let conclusion = c.get("conclusion").and_then(Value::as_str).unwrap_or("");
                let mapped = if status != "COMPLETED" {
                    if conclusion == "ACTION_REQUIRED" {
                        "action-required"
                    } else {
                        "pending"
                    }
                } else {
                    match conclusion {
                        "SUCCESS" => "success",
                        "FAILURE" | "TIMED_OUT" => "failure",
                        "CANCELLED" => "cancelled",
                        "ACTION_REQUIRED" => "action-required",
                        _ => "skipped",
                    }
                };
                let mut check = json!({"name": str_field(c, "name"), "status": mapped});
                if let Some(url) = c.get("detailsUrl").and_then(Value::as_str) {
                    check["detailsUrl"] = json!(url);
                }
                checks.push(check);
            }
        }
    }
    let comments: Vec<Value> = match r.get("comments") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|raw| {
                let c = raw.as_object()?;
                let (login, _) = gh_author(c.get("author"));
                Some(json!({
                    "authorLogin": login,
                    "body": str_field(c, "body"),
                    "createdAt": str_field(c, "createdAt"),
                }))
            })
            .collect(),
        _ => Vec::new(),
    };
    let reviews: Vec<Value> = match r.get("reviews") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|raw| {
                let c = raw.as_object()?;
                let (login, _) = gh_author(c.get("author"));
                Some(json!({
                    "authorLogin": login,
                    "state": str_field(c, "state"),
                    "body": str_field(c, "body"),
                    "submittedAt": str_field(c, "submittedAt"),
                }))
            })
            .collect(),
        _ => Vec::new(),
    };
    let (login, _) = gh_author(r.get("author"));
    Some(json!({
        "title": str_field(r, "title"),
        "body": str_field(r, "body"),
        "state": match r.get("state").and_then(Value::as_str) {
            Some("MERGED") => "merged",
            Some("CLOSED") => "closed",
            _ => "open",
        },
        "isDraft": r.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
        "authorLogin": login,
        "labels": labels_from_array(r.get("labels")),
        "additions": r.get("additions").and_then(Value::as_i64).unwrap_or(0),
        "deletions": r.get("deletions").and_then(Value::as_i64).unwrap_or(0),
        "createdAt": str_field(r, "createdAt"),
        "updatedAt": str_field(r, "updatedAt"),
        "url": str_field(r, "url"),
        "headRefName": str_field(r, "headRefName"),
        "baseRefName": str_field(r, "baseRefName"),
        "reviewDecision": review_decision(r.get("reviewDecision")),
        "autoMerge": parse_auto_merge_method(r.get("autoMergeRequest")),
        "checks": checks,
        "comments": comments,
        "reviews": reviews,
    }))
}

fn parse_auto_merge_method(raw: Option<&Value>) -> Value {
    let method = raw
        .and_then(|v| v.get("mergeMethod"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_lowercase();
    match method.as_str() {
        "merge" | "squash" | "rebase" => json!(method),
        _ => Value::Null,
    }
}

fn parse_issue_detail(payload: &Value) -> Option<Value> {
    let r = payload.as_object()?;
    let assignees: Vec<Value> = match r.get("assignees") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|raw| {
                raw.as_object()
                    .and_then(|a| a.get("login"))
                    .and_then(Value::as_str)
                    .map(|s| json!(s))
            })
            .collect(),
        _ => Vec::new(),
    };
    let comments: Vec<Value> = match r.get("comments") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|raw| {
                let c = raw.as_object()?;
                let (login, _) = gh_author(c.get("author"));
                Some(json!({
                    "authorLogin": login,
                    "body": str_field(c, "body"),
                    "createdAt": str_field(c, "createdAt"),
                }))
            })
            .collect(),
        _ => Vec::new(),
    };
    let (login, _) = gh_author(r.get("author"));
    Some(json!({
        "title": str_field(r, "title"),
        "body": str_field(r, "body"),
        "state": if r.get("state").and_then(Value::as_str) == Some("CLOSED") { "closed" } else { "open" },
        "authorLogin": login,
        "labels": labels_from_array(r.get("labels")),
        "assignees": assignees,
        "createdAt": str_field(r, "createdAt"),
        "updatedAt": str_field(r, "updatedAt"),
        "url": str_field(r, "url"),
        "comments": comments,
    }))
}

fn repo_arg(ctx: &GhCtx) -> String {
    if ctx.host.is_empty() || ctx.host == "github.com" {
        ctx.repository.clone()
    } else {
        format!("{}/{}", ctx.host, ctx.repository)
    }
}

pub(crate) async fn list_pull_requests(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let (owner, name) = owner_name(&ctx.repository)?;
    let state = payload
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("open");
    let states = match state {
        "all" => "[OPEN,CLOSED,MERGED]",
        "merged" => "[MERGED]",
        "closed" => "[CLOSED]",
        _ => "[OPEN]",
    };
    let page_size = payload
        .get("pageSize")
        .and_then(Value::as_i64)
        .unwrap_or(50)
        .clamp(1, 100);
    let mut query = String::from(
        "query($owner:String!,$name:String!,$n:Int!,$after:String){repository(owner:$owner,name:$name){pullRequests(first:$n,after:$after,states:",
    );
    query.push_str(states);
    query.push_str(",orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{");
    query.push_str(GH_PR_SELECTION);
    query.push_str("}}}}");
    let mut vars: Vec<(String, String)> = vec![
        ("owner".to_string(), owner),
        ("name".to_string(), name),
        ("n".to_string(), page_size.to_string()),
    ];
    if let Some(cursor) = payload.get("cursor").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        vars.push(("after".to_string(), cursor.to_string()));
    }
    let response = gh_graphql(&query, &vars, Some(&ctx.host)).await?;
    Ok(parse_pr_page(&response, &ctx))
}

pub(crate) async fn list_issues(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let (owner, name) = owner_name(&ctx.repository)?;
    let page_size = payload
        .get("pageSize")
        .and_then(Value::as_i64)
        .unwrap_or(50)
        .clamp(1, 100);
    let cursor = payload
        .get("cursor")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let search = payload
        .get("search")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if !search.is_empty() {
        let mut query = String::from(
            "query($q:String!,$n:Int!,$after:String){search(query:$q,type:ISSUE,first:$n,after:$after){pageInfo{hasNextPage endCursor} nodes{",
        );
        query.push_str(GH_ISSUE_SELECTION);
        query.push_str("}}}");
        let mut vars: Vec<(String, String)> = vec![
            ("q".to_string(), format!("repo:{} {search}", ctx.repository)),
            ("n".to_string(), page_size.to_string()),
        ];
        if let Some(cursor) = cursor {
            vars.push(("after".to_string(), cursor));
        }
        let response = gh_graphql(&query, &vars, Some(&ctx.host)).await?;
        return Ok(parse_issue_page(&response, &ctx, true));
    }
    let state = payload
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("open");
    let states = match state {
        "all" => "[OPEN,CLOSED]",
        "closed" => "[CLOSED]",
        _ => "[OPEN]",
    };
    let mut query = String::from(
        "query($owner:String!,$name:String!,$n:Int!,$after:String){repository(owner:$owner,name:$name){issues(first:$n,after:$after,states:",
    );
    query.push_str(states);
    query.push_str(",orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{");
    query.push_str(GH_ISSUE_SELECTION);
    query.push_str("}}}}");
    let mut vars: Vec<(String, String)> = vec![
        ("owner".to_string(), owner),
        ("name".to_string(), name),
        ("n".to_string(), page_size.to_string()),
    ];
    if let Some(cursor) = cursor {
        vars.push(("after".to_string(), cursor));
    }
    let response = gh_graphql(&query, &vars, Some(&ctx.host)).await?;
    Ok(parse_issue_page(&response, &ctx, false))
}

pub(crate) async fn pull_request_detail(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = payload
        .get("number")
        .and_then(Value::as_i64)
        .ok_or_else(|| PrError::Operation("number is required".to_string()))?;
    let args = vec![
        "pr".to_string(),
        "view".to_string(),
        number.to_string(),
        "--repo".to_string(),
        repo_arg(&ctx),
        "--json".to_string(),
        "title,body,state,isDraft,author,labels,additions,deletions,createdAt,updatedAt,url,headRefName,baseRefName,reviewDecision,autoMergeRequest,statusCheckRollup,comments,reviews".to_string(),
    ];
    let out = gh_run(args, None, GH_MAX_OUTPUT_BYTES, Duration::from_secs(45)).await?;
    let parsed: Value = serde_json::from_slice(&out.bytes)
        .map_err(|_| PrError::Operation("GitHub returned an unreadable response.".to_string()))?;
    parse_pr_detail(&parsed)
        .ok_or_else(|| PrError::Operation("pull request not found".to_string()))
}

pub(crate) async fn issue_detail(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = payload
        .get("number")
        .and_then(Value::as_i64)
        .ok_or_else(|| PrError::Operation("number is required".to_string()))?;
    let args = vec![
        "issue".to_string(),
        "view".to_string(),
        number.to_string(),
        "--repo".to_string(),
        repo_arg(&ctx),
        "--json".to_string(),
        "title,body,state,author,labels,assignees,comments,createdAt,updatedAt,url".to_string(),
    ];
    let out = gh_run(args, None, GH_MAX_OUTPUT_BYTES, Duration::from_secs(45)).await?;
    let parsed: Value = serde_json::from_slice(&out.bytes)
        .map_err(|_| PrError::Operation("GitHub returned an unreadable response.".to_string()))?;
    parse_issue_detail(&parsed)
        .ok_or_else(|| PrError::Operation("issue not found".to_string()))
}

// ---------------------------------------------------------------------------
// Write surface (source: PullRequestService mutations + IssueService):
// NSH-used actions only, executed as gh argv (no shell).
// ---------------------------------------------------------------------------

fn need_number(payload: &Value) -> Result<i64, PrError> {
    payload
        .get("number")
        .and_then(Value::as_i64)
        .filter(|n| *n > 0)
        .ok_or_else(|| PrError::Operation("number is required".to_string()))
}

fn comment_body(payload: &Value) -> Result<String, PrError> {
    let body = payload
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if body.is_empty() {
        return Err(PrError::Operation("comment body is required".to_string()));
    }
    if body.encode_utf16().count() > 65_536 {
        return Err(PrError::Operation(
            "comment body exceeds 65536 characters".to_string(),
        ));
    }
    Ok(body)
}

fn payload_cwd(payload: &Value) -> Option<String> {
    payload
        .get("cwd")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

async fn gh_write(args: Vec<String>, cwd: Option<String>) -> Result<Value, PrError> {
    gh_run(args, cwd, GH_MAX_OUTPUT_BYTES, Duration::from_secs(60)).await?;
    Ok(Value::Null)
}

async fn check_expected_head(
    ctx: &GhCtx,
    number: i64,
    expected: Option<&str>,
) -> Result<(), PrError> {
    let Some(expected) = expected.filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let args = vec![
        "pr".to_string(),
        "view".to_string(),
        number.to_string(),
        "--repo".to_string(),
        repo_arg(ctx),
        "--json".to_string(),
        "headRefOid".to_string(),
    ];
    let out = gh_run(args, None, GH_MAX_OUTPUT_BYTES, Duration::from_secs(45)).await?;
    let parsed: Value = serde_json::from_slice(&out.bytes)
        .map_err(|_| PrError::Operation("GitHub returned an unreadable response.".to_string()))?;
    let head = parsed
        .get("headRefOid")
        .and_then(Value::as_str)
        .unwrap_or("");
    if head.eq_ignore_ascii_case(expected) {
        Ok(())
    } else {
        Err(PrError::Operation(
            "The head commit changed; refresh and try again.".to_string(),
        ))
    }
}

pub(crate) async fn post_pull_request_comment(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = need_number(payload)?;
    let body = comment_body(payload)?;
    gh_write(
        vec![
            "pr".to_string(),
            "comment".to_string(),
            number.to_string(),
            "--repo".to_string(),
            ctx.repository.clone(),
            "--body".to_string(),
            body,
        ],
        payload_cwd(payload),
    )
    .await
}

pub(crate) async fn post_issue_comment(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = need_number(payload)?;
    let body = comment_body(payload)?;
    gh_write(
        vec![
            "issue".to_string(),
            "comment".to_string(),
            number.to_string(),
            "--repo".to_string(),
            ctx.repository.clone(),
            "--body".to_string(),
            body,
        ],
        payload_cwd(payload),
    )
    .await
}

fn review_flag(verdict: &str) -> Result<&'static str, PrError> {
    match verdict {
        "approve" => Ok("--approve"),
        "request-changes" => Ok("--request-changes"),
        "comment" => Ok("--comment"),
        _ => Err(PrError::Operation(format!(
            "unknown review verdict {verdict}"
        ))),
    }
}

pub(crate) async fn submit_pull_request_review(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = need_number(payload)?;
    let verdict = payload
        .get("verdict")
        .and_then(Value::as_str)
        .unwrap_or("comment");
    let flag = review_flag(verdict)?;
    if payload
        .get("comments")
        .and_then(Value::as_array)
        .is_some_and(|comments| !comments.is_empty())
    {
        return Err(PrError::Operation(
            "line review comments are not supported by this host".to_string(),
        ));
    }
    check_expected_head(
        &ctx,
        number,
        payload.get("expectedHeadSha").and_then(Value::as_str),
    )
    .await?;
    let mut args = vec![
        "pr".to_string(),
        "review".to_string(),
        number.to_string(),
        "--repo".to_string(),
        ctx.repository.clone(),
        flag.to_string(),
    ];
    let body = payload
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !body.is_empty() {
        args.push("--body".to_string());
        args.push(body.to_string());
    }
    gh_write(args, payload_cwd(payload)).await
}

fn merge_flag(method: &str) -> Result<Option<&'static str>, PrError> {
    match method {
        "merge" => Ok(Some("--merge")),
        "squash" => Ok(Some("--squash")),
        "rebase" => Ok(Some("--rebase")),
        "fast-forward" => Err(PrError::Operation(
            "fast-forward merge is not supported by the gh CLI path".to_string(),
        )),
        _ => Err(PrError::Operation(format!(
            "unknown merge method {method}"
        ))),
    }
}

pub(crate) async fn run_pull_request_action(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = need_number(payload)?;
    let action = payload
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or("");
    let method = payload
        .get("mergeMethod")
        .and_then(Value::as_str)
        .unwrap_or("merge");
    let repo = ctx.repository.clone();
    let num = number.to_string();
    let check_head = matches!(action, "merge" | "enable-auto-merge");
    if check_head {
        check_expected_head(
            &ctx,
            number,
            payload.get("expectedHeadSha").and_then(Value::as_str),
        )
        .await?;
    }
    let args: Vec<String> = match action {
        "merge" => {
            let mut a = vec![
                "pr".to_string(),
                "merge".to_string(),
                num,
                "--repo".to_string(),
                repo,
            ];
            if let Some(flag) = merge_flag(method)? {
                a.push(flag.to_string());
            }
            a
        }
        "enable-auto-merge" => {
            let mut a = vec![
                "pr".to_string(),
                "merge".to_string(),
                num,
                "--repo".to_string(),
                repo,
                "--auto".to_string(),
            ];
            if payload.get("mergeMethod").is_some() {
                if let Some(flag) = merge_flag(method)? {
                    a.push(flag.to_string());
                }
            }
            a
        }
        "disable-auto-merge" => vec![
            "pr".to_string(),
            "merge".to_string(),
            num,
            "--repo".to_string(),
            repo,
            "--disable-auto".to_string(),
        ],
        "ready" => vec![
            "pr".to_string(),
            "ready".to_string(),
            num,
            "--repo".to_string(),
            repo,
        ],
        "draft" => vec![
            "pr".to_string(),
            "ready".to_string(),
            num,
            "--repo".to_string(),
            repo,
            "--undo".to_string(),
        ],
        "close" => vec![
            "pr".to_string(),
            "close".to_string(),
            num,
            "--repo".to_string(),
            repo,
        ],
        "reopen" => vec![
            "pr".to_string(),
            "reopen".to_string(),
            num,
            "--repo".to_string(),
            repo,
        ],
        _ => {
            return Err(PrError::Operation(format!(
                "action {action} is not supported by this host"
            )))
        }
    };
    gh_write(args, payload_cwd(payload)).await
}

pub(crate) async fn set_issue_state(payload: &Value) -> Result<Value, PrError> {
    let ctx = gh_ctx(payload);
    let number = need_number(payload)?;
    let state = payload
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("");
    let verb = match state {
        "open" => "reopen",
        "closed" => "close",
        _ => {
            return Err(PrError::Operation(format!(
                "unknown issue state {state}"
            )))
        }
    };
    gh_write(
        vec![
            "issue".to_string(),
            verb.to_string(),
            number.to_string(),
            "--repo".to_string(),
            ctx.repository.clone(),
        ],
        payload_cwd(payload),
    )
    .await
}

fn parse_pr_url(stdout: &str) -> Option<String> {
    stdout
        .split_whitespace()
        .find(|token| token.starts_with("http://") || token.starts_with("https://"))
        .map(|token| token.trim_end_matches(['.', ',']).to_string())
}

/// Static counter for unique PR body temp files.
static PR_BODY_COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

pub(crate) async fn create_pull_request(payload: &Value) -> Result<Value, PrError> {
    let cwd = payload_cwd(payload)
        .ok_or_else(|| PrError::Operation("cwd is required".to_string()))?;
    let title = payload
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if title.is_empty() {
        return Err(PrError::Operation("title is required".to_string()));
    }
    let body = payload
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let unique = PR_BODY_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let body_path = std::env::temp_dir().join(format!(
        "t1code-nsh-pr-body-{}-{unique}.md",
        std::process::id()
    ));
    std::fs::write(&body_path, &body)
        .map_err(|e| PrError::Operation(format!("cannot write PR body file: {e}")))?;
    let args = vec![
        "pr".to_string(),
        "create".to_string(),
        "--title".to_string(),
        title,
        "--body-file".to_string(),
        body_path.to_string_lossy().into_owned(),
    ];
    let result = gh_run(args, Some(cwd), GH_MAX_OUTPUT_BYTES, Duration::from_secs(120)).await;
    let _ = std::fs::remove_file(&body_path);
    let out = result?;
    let stdout = String::from_utf8_lossy(&out.bytes);
    let url = parse_pr_url(&stdout)
        .ok_or_else(|| PrError::Operation(stdout.trim().chars().take(300).collect()))?;
    Ok(json!({"url": url}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_patch_assembles_headers_and_omissions() {
        let entries = vec![
            json!({"filename": "src/a.ts", "status": "modified", "patch": "@@ -1 +1 @@\n-old\n+new\n", "additions": 1, "deletions": 1}),
            json!({"filename": "src/new.ts", "status": "added", "patch": "@@ -0,0 +1 @@\n+hi\n", "additions": 1, "deletions": 0}),
            json!({"filename": "src/bin.dat", "status": "modified", "additions": 12, "deletions": 3}),
            json!({"filename": "old name.ts", "status": "renamed", "previous_filename": "prev name.ts", "patch": "@@ -1 +1 @@\n-x\n+y\n", "additions": 1, "deletions": 1}),
        ];
        let files = to_files_patch(&entries);
        assert!(files.patch.contains("diff --git a/src/a.ts b/src/a.ts"), "{}", files.patch);
        assert!(files.patch.contains("new file mode 100644"), "{}", files.patch);
        assert!(files.patch.contains("--- /dev/null"), "{}", files.patch);
        assert!(files.patch.contains("rename from prev name.ts"), "{}", files.patch);
        assert!(files.patch.contains("rename to old name.ts"), "{}", files.patch);
        assert!(files.truncated);
        assert_eq!(files.omitted.len(), 1);
        assert_eq!(files.omitted[0]["path"], "src/bin.dat");
        assert_eq!(files.raw_count, 4);
    }

    #[test]
    fn diff_section_and_line_truncation() {
        let patch = "diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/y.ts b/y.ts\n--- a/y.ts\n+++ b/y.ts\n@@ -1 +1 @@\n-c\n+d\n";
        let section = diff_file_section(patch, "y.ts").expect("section");
        assert!(section.starts_with("diff --git a/y.ts"), "{section}");
        assert!(section.contains("+d"));
        assert_eq!(diff_file_section(patch, "zz.ts"), None);
        let long_line = format!("+{}", "x".repeat(1500));
        let long_patch = format!("diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n{long_line}\n");
        let cut = truncate_long_diff_lines(&long_patch, 1000);
        assert!(cut.contains("more characters]"), "{cut}");
        assert!(cut.lines().any(|l| l.len() <= 1010), "{cut}");
    }

    #[test]
    fn cursor_and_sha_validation() {
        assert_eq!(diff_cursor_page("1"), Some(1));
        assert_eq!(diff_cursor_page("42"), Some(42));
        assert_eq!(diff_cursor_page("0"), None);
        assert_eq!(diff_cursor_page("01"), None);
        assert_eq!(diff_cursor_page("12345678"), None);
        assert_eq!(diff_cursor_page("x"), None);
        assert!(is_commit_sha("abc1234"));
        assert!(!is_commit_sha("xyz"));
        assert!(!is_commit_sha("abc123"));
    }

    #[test]
    fn quote_patch_path_escapes() {
        assert_eq!(quote_git_patch_path("a/b.ts"), "a/b.ts");
        assert_eq!(quote_git_patch_path("a/with space.ts"), "a/with space.ts");
        assert_eq!(
            quote_git_patch_path("a/with\ttab.ts"),
            "\"a/with\\ttab.ts\""
        );
        assert_eq!(unquote_git_patch_path("\"a/with\\ttab.ts\""), "a/with\ttab.ts");
    }
    #[test]
    fn pr_page_parse_matches_client_shape() {
        let ctx = GhCtx {
            host: "github.com".to_string(),
            repository: "o/r".to_string(),
            project_id: "p1".to_string(),
            project_title: "T".to_string(),
            env_id: "local".to_string(),
        };
        let payload = json!({
            "data": {"repository": {"pullRequests": {
                "pageInfo": {"endCursor": "abc", "hasNextPage": true},
                "nodes": [{
                    "number": 7, "title": "Fix", "state": "OPEN", "isDraft": true,
                    "author": {"login": "alice", "name": "Alice A"},
                    "labels": {"nodes": [{"name": "bug", "color": "d73a4a", "description": null}]},
                    "additions": 10, "deletions": 2,
                    "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-02T00:00:00Z",
                    "url": "https://example/7", "headRefName": "feat", "baseRefName": "main",
                    "reviewDecision": "APPROVED", "mergeable": "MERGEABLE",
                    "reviewRequests": {"nodes": [{"requestedReviewer": {"login": "bob"}}]},
                    "statusCheckRollup": {"contexts": {"nodes": [
                        {"__typename": "CheckRun", "name": "ci", "status": "COMPLETED", "conclusion": "SUCCESS"}
                    ]}},
                }],
            }}}
        });
        let page = parse_pr_page(&payload, &ctx);
        assert_eq!(page["endCursor"], "abc");
        assert_eq!(page["hasNextPage"], true);
        let item = &page["items"][0];
        assert_eq!(item["number"], 7);
        assert_eq!(item["authorLogin"], "alice");
        assert_eq!(item["authorName"], "Alice A");
        assert_eq!(item["labels"][0]["name"], "bug");
        assert_eq!(item["labels"][0]["color"], "d73a4a");
        assert_eq!(item["reviewDecision"], "approved");
        assert_eq!(item["reviewRequestLogins"][0], "bob");
        assert_eq!(item["checksState"], "passing");
        assert_eq!(item["projectId"], "p1");
    }

    #[test]
    fn pr_detail_parse_checks_and_reviews() {
        let payload = json!({
            "title": "T", "body": "B", "state": "OPEN", "isDraft": false,
            "author": {"login": "alice"},
            "labels": [{"name": "x", "color": null, "description": null}],
            "additions": 3, "deletions": 1,
            "createdAt": "c", "updatedAt": "u", "url": "l",
            "headRefName": "h", "baseRefName": "main",
            "reviewDecision": "CHANGES_REQUESTED",
            "autoMergeRequest": {"mergeMethod": "SQUASH"},
            "statusCheckRollup": [
                {"__typename": "StatusContext", "context": "legacy", "state": "SUCCESS", "targetUrl": "https://ci/1"},
                {"__typename": "CheckRun", "name": "ci", "status": "COMPLETED", "conclusion": "FAILURE", "detailsUrl": "https://ci/2"},
            ],
            "comments": [{"author": {"login": "bob"}, "body": "hi", "createdAt": "t"}],
            "reviews": [{"author": {"login": "carol"}, "state": "COMMENTED", "body": "looks ok", "submittedAt": "t2"}],
        });
        let detail = parse_pr_detail(&payload).expect("detail");
        assert_eq!(detail["autoMerge"], "squash");
        assert_eq!(detail["reviewDecision"], "changes-requested");
        assert_eq!(detail["checks"][0]["status"], "success");
        assert_eq!(detail["checks"][0]["detailsUrl"], "https://ci/1");
        assert_eq!(detail["checks"][1]["status"], "failure");
        assert_eq!(detail["comments"][0]["authorLogin"], "bob");
        assert_eq!(detail["reviews"][0]["authorLogin"], "carol");
    }
    #[test]
    fn write_flag_mapping() {
        assert_eq!(review_flag("approve").unwrap(), "--approve");
        assert_eq!(review_flag("request-changes").unwrap(), "--request-changes");
        assert!(review_flag("bogus").is_err());
        assert_eq!(merge_flag("squash").unwrap(), Some("--squash"));
        assert!(merge_flag("fast-forward").is_err());
        assert_eq!(
            parse_pr_url("Creating pull request for x into main\nhttps://github.com/o/r/pull/42\n"),
            Some("https://github.com/o/r/pull/42".to_string())
        );
        assert_eq!(parse_pr_url("no url here"), None);
    }}
