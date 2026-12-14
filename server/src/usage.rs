//! Usage history scan (the source's server-side usage readers): the provider
//! transcripts and OpenCode databases on this machine, bucketed by local hour
//! or day. The client only prices and charts the result.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{Local, TimeZone, Timelike};
use serde_json::{json, Map, Value};
use walkdir::WalkDir;

#[derive(Debug, Clone, Default)]
pub struct UsageDirs {
    pub codex_home: Option<String>,
    pub claude_dir: Option<String>,
    pub opencode_data: Option<String>,
    pub pi_dir: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScanRequest {
    pub days: i64,
    pub home: String,
    pub dirs: UsageDirs,
}

#[derive(Default, Clone, Copy)]
struct BucketTotals {
    input: i64,
    cached: i64,
    cache_write: i64,
    output: i64,
    records: i64,
}

#[derive(Default)]
struct ProviderAgg {
    sessions: HashSet<String>,
    buckets: BTreeMap<(i64, String), BucketTotals>,
}

struct Scan {
    start_ms: i64,
    now_ms: i64,
    hourly: bool,
    providers: BTreeMap<String, ProviderAgg>,
}

impl Scan {
    fn new(start_ms: i64, now_ms: i64, hourly: bool) -> Self {
        Self {
            start_ms,
            now_ms,
            hourly,
            providers: BTreeMap::new(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        ts: i64,
        provider: &str,
        model: &str,
        session: &str,
        input: i64,
        cached: i64,
        cache_write: i64,
        output: i64,
    ) {
        if ts < self.start_ms || ts > self.now_ms {
            return;
        }
        let agg = self.providers.entry(provider.to_string()).or_default();
        if !session.is_empty() {
            agg.sessions.insert(session.to_string());
        }
        if input == 0 && cached == 0 && cache_write == 0 && output == 0 {
            return;
        }
        let key = (
            bucket_start(ts, self.hourly),
            if model.is_empty() {
                "unknown".to_string()
            } else {
                model.to_string()
            },
        );
        let totals = agg.buckets.entry(key).or_default();
        totals.input += input.max(0);
        totals.cached += cached.max(0);
        totals.cache_write += cache_write.max(0);
        totals.output += output.max(0);
        totals.records += 1;
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

/// Pure: the local hour (or day) a timestamp falls in.
pub fn bucket_start(ts_ms: i64, hourly: bool) -> i64 {
    let Some(instant) = Local.timestamp_millis_opt(ts_ms).single() else {
        return ts_ms;
    };
    let naive = if hourly {
        instant.date_naive().and_hms_opt(instant.hour(), 0, 0)
    } else {
        instant.date_naive().and_hms_opt(0, 0, 0)
    };
    naive
        .and_then(|value| value.and_local_timezone(Local).single())
        .map(|value| value.timestamp_millis())
        .unwrap_or(ts_ms)
}

fn as_num(value: Option<&Value>) -> i64 {
    match value {
        Some(Value::Number(number)) => number
            .as_i64()
            .or_else(|| number.as_f64().map(|f| f as i64))
            .unwrap_or(0),
        Some(Value::Bool(_)) | None => 0,
        Some(Value::String(text)) => text.parse::<i64>().ok().unwrap_or(0),
        _ => 0,
    }
}

fn parse_ts(value: Option<&Value>) -> i64 {
    match value {
        Some(Value::Number(number)) => number.as_i64().unwrap_or(0),
        Some(Value::String(text)) => chrono::DateTime::parse_from_rfc3339(text.trim())
            .map(|stamp| stamp.timestamp_millis())
            .unwrap_or(0),
        _ => 0,
    }
}

fn model_name(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(text)) => text.rsplit('/').next().unwrap_or(text).to_string(),
        Some(Value::Object(map)) => map
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        _ => String::new(),
    }
}

fn file_recent(path: &Path, start_ms: i64) -> bool {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .map(|modified| {
            modified
                .duration_since(UNIX_EPOCH)
                .map(|since| since.as_millis() as i64 >= start_ms)
                .unwrap_or(false)
        })
        .unwrap_or(false)
}

fn walk_files(root: &Path, extension: &str, start_ms: i64) -> Vec<PathBuf> {
    if !root.is_dir() {
        return Vec::new();
    }
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| entry.path().extension().and_then(|ext| ext.to_str()) == Some(extension))
        .filter(|entry| file_recent(entry.path(), start_ms))
        .map(|entry| entry.into_path())
        .collect()
}

fn read_lines(path: &Path) -> Vec<String> {
    fs::read_to_string(path)
        .map(|text| text.lines().map(str::to_string).collect())
        .unwrap_or_default()
}

fn scan_codex(scan: &mut Scan, home: &Path, dirs: &UsageDirs) {
    let root = dirs
        .codex_home
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"));
    for path in walk_files(&root.join("sessions"), "jsonl", scan.start_ms) {
        let mut model = "unknown".to_string();
        let mut session = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut previous: Option<(i64, i64, i64)> = None;
        for line in read_lines(&path) {
            if !(line.contains("token_count")
                || line.contains("turn_context")
                || line.contains("session_meta"))
            {
                continue;
            }
            let Ok(object) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let payload = object.get("payload").cloned().unwrap_or(Value::Null);
            match object.get("type").and_then(Value::as_str).unwrap_or("") {
                "session_meta" => {
                    if let Some(id) = payload.get("id").and_then(Value::as_str) {
                        session = id.to_string();
                    }
                    if let Some(name) = payload.get("model").and_then(Value::as_str) {
                        model = name.to_string();
                    }
                }
                "turn_context" => {
                    if let Some(name) = payload.get("model").and_then(Value::as_str) {
                        model = name.to_string();
                    }
                }
                _ => {
                    if payload.get("type").and_then(Value::as_str) != Some("token_count") {
                        continue;
                    }
                    let usage = payload
                        .get("info")
                        .and_then(|info| info.get("total_token_usage"));
                    let input = as_num(usage.and_then(|value| value.get("input_tokens")));
                    let cached = as_num(usage.and_then(|value| value.get("cached_input_tokens")));
                    let output = as_num(usage.and_then(|value| value.get("output_tokens")));
                    let current = (input, cached, output);
                    let delta = match previous {
                        None => current,
                        Some((old_input, old_cached, old_output)) => (
                            if input >= old_input {
                                input - old_input
                            } else {
                                input
                            },
                            if cached >= old_cached {
                                cached - old_cached
                            } else {
                                cached
                            },
                            if output >= old_output {
                                output - old_output
                            } else {
                                output
                            },
                        ),
                    };
                    previous = Some(current);
                    scan.add(
                        parse_ts(object.get("timestamp")),
                        "codex",
                        &model,
                        &session,
                        delta.0 - delta.1,
                        delta.1,
                        0,
                        delta.2,
                    );
                }
            }
        }
    }
}

fn scan_claude(scan: &mut Scan, home: &Path, dirs: &UsageDirs) {
    let root = dirs
        .claude_dir
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".claude"));
    for path in walk_files(&root.join("projects"), "jsonl", scan.start_ms) {
        for line in read_lines(&path) {
            if !line.contains("\"usage\"") {
                continue;
            }
            let Ok(object) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let message = object.get("message").cloned().unwrap_or(Value::Null);
            let usage = message.get("usage").cloned().unwrap_or(Value::Null);
            if usage.is_null() {
                continue;
            }
            scan.add(
                parse_ts(object.get("timestamp")),
                "claude",
                message
                    .get("model")
                    .and_then(Value::as_str)
                    .unwrap_or("unknown"),
                object
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .unwrap_or(""),
                as_num(usage.get("input_tokens")),
                as_num(usage.get("cache_read_input_tokens")),
                as_num(usage.get("cache_creation_input_tokens")),
                as_num(usage.get("output_tokens")),
            );
        }
    }
}

fn scan_pi(scan: &mut Scan, home: &Path, dirs: &UsageDirs) {
    let root = dirs
        .pi_dir
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".pi").join("agent").join("sessions"));
    for path in walk_files(&root, "jsonl", scan.start_ms) {
        let mut session = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        for line in read_lines(&path) {
            if !line.contains("usage") {
                continue;
            }
            let Ok(object) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let kind = object.get("type").and_then(Value::as_str).unwrap_or("");
            if kind == "session" {
                if let Some(id) = object.get("id").and_then(Value::as_str) {
                    session = id.to_string();
                }
                continue;
            }
            let (usage, model) = if kind == "message" {
                let message = object.get("message").cloned().unwrap_or(Value::Null);
                if message.get("role").and_then(Value::as_str) != Some("assistant") {
                    continue;
                }
                (
                    message.get("usage").cloned().unwrap_or(Value::Null),
                    message
                        .get("responseModel")
                        .or_else(|| message.get("model"))
                        .and_then(Value::as_str)
                        .unwrap_or("unknown")
                        .to_string(),
                )
            } else if matches!(kind, "usage" | "compaction" | "branch_summary") {
                (
                    object.get("usage").cloned().unwrap_or(Value::Null),
                    object
                        .get("model")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown")
                        .to_string(),
                )
            } else {
                continue;
            };
            if usage.is_null() {
                continue;
            }
            scan.add(
                parse_ts(object.get("timestamp")),
                "pi",
                &model,
                &session,
                as_num(usage.get("input")),
                as_num(usage.get("cacheRead")),
                as_num(usage.get("cacheWrite")),
                as_num(usage.get("output")),
            );
        }
    }
}

fn scan_opencode_storage(scan: &mut Scan, home: &Path, dirs: &UsageDirs) {
    let root = dirs
        .opencode_data
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local").join("share").join("opencode"));
    for path in walk_files(&root.join("storage").join("message"), "json", scan.start_ms) {
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(object) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        let role = object.get("role").and_then(Value::as_str).unwrap_or("");
        if role != "assistant" && !role.is_empty() {
            continue;
        }
        let tokens = object.get("tokens").cloned().unwrap_or(Value::Null);
        let cache = tokens.get("cache").cloned().unwrap_or(Value::Null);
        scan.add(
            parse_ts(object.get("time").and_then(|time| time.get("created"))),
            "opencode",
            &model_name(object.get("modelID").or_else(|| object.get("model"))),
            object
                .get("sessionID")
                .and_then(Value::as_str)
                .unwrap_or(""),
            as_num(tokens.get("input")),
            as_num(cache.get("read")),
            as_num(cache.get("write")),
            as_num(tokens.get("output")),
        );
    }
}

fn scan_opencode_databases(
    scan: &mut Scan,
    home: &Path,
    dirs: &UsageDirs,
    seen: &mut HashSet<String>,
) {
    let root = dirs
        .opencode_data
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local").join("share").join("opencode"));
    let Ok(entries) = fs::read_dir(&root) else {
        return;
    };
    let mut databases: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension().and_then(|ext| ext.to_str()) == Some("db")
                && path
                    .file_name()
                    .map(|name| name.to_string_lossy().starts_with("opencode"))
                    .unwrap_or(false)
        })
        .collect();
    databases.sort();
    for path in databases {
        let Ok(connection) = rusqlite::Connection::open_with_flags(
            &path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        ) else {
            continue;
        };
        for table in ["message", "session_message"] {
            let names: Vec<String> =
                match connection.prepare("SELECT name FROM sqlite_master WHERE type='table'") {
                    Ok(mut tables) => tables
                        .query_map([], |row| row.get::<_, String>(0))
                        .map(|rows| rows.filter_map(Result::ok).collect())
                        .unwrap_or_default(),
                    Err(_) => continue,
                };
            if !names.iter().any(|name| name == table) {
                continue;
            }
            let column_names: Vec<String> =
                match connection.prepare(&format!("PRAGMA table_info({table})")) {
                    Ok(mut columns) => columns
                        .query_map([], |row| row.get::<_, String>(1))
                        .map(|rows| rows.filter_map(Result::ok).collect())
                        .unwrap_or_default(),
                    Err(_) => Vec::new(),
                };
            let has_session = column_names.iter().any(|name| name == "session_id");
            let has_time = column_names.iter().any(|name| name == "time_created");
            let session_column = if has_session { ", session_id" } else { "" };
            let time_column = if has_time { ", time_created" } else { "" };
            let query = format!("SELECT data, id{session_column}{time_column} FROM {table}");
            let Ok(mut statement) = connection.prepare(&query) else {
                continue;
            };
            let rows = statement.query_map([], |row| {
                let data: String = row.get(0)?;
                let id: String = row.get(1)?;
                let session: Option<String> = if has_session { row.get(2)? } else { None };
                let created: Option<i64> = if has_time {
                    row.get(if has_session { 3 } else { 2 })?
                } else {
                    None
                };
                Ok((data, id, session, created))
            });
            let Ok(rows) = rows else {
                continue;
            };
            for row in rows.filter_map(Result::ok) {
                let (data, id, session_id, created) = row;
                if !seen.insert(id) {
                    continue;
                }
                let Ok(object) = serde_json::from_str::<Value>(&data) else {
                    continue;
                };
                let role = object.get("role").and_then(Value::as_str).unwrap_or("");
                if role != "assistant" && !role.is_empty() {
                    continue;
                }
                let tokens = object.get("tokens").cloned().unwrap_or(Value::Null);
                let cache = tokens.get("cache").cloned().unwrap_or(Value::Null);
                let created = created.or_else(|| {
                    Some(parse_ts(
                        object.get("time").and_then(|time| time.get("created")),
                    ))
                });
                scan.add(
                    created.unwrap_or(0),
                    "opencode",
                    &model_name(object.get("modelID").or_else(|| object.get("model"))),
                    session_id
                        .or_else(|| {
                            object
                                .get("sessionID")
                                .and_then(Value::as_str)
                                .map(str::to_string)
                        })
                        .unwrap_or_default()
                        .as_str(),
                    as_num(tokens.get("input")),
                    as_num(cache.get("read")),
                    as_num(tokens.get("cache").and_then(|cache| cache.get("write"))),
                    as_num(tokens.get("output")),
                );
            }
        }
    }
}

/// Scans every source and returns the wire shape the client aggregates.
pub fn scan(request: &ScanRequest) -> Value {
    let now_ms = now_ms();
    let days = request.days.max(1);
    let start_ms = now_ms - days * 86_400_000;
    let hourly = days == 1;
    let home = PathBuf::from(&request.home);
    let mut scan = Scan::new(start_ms, now_ms, hourly);
    scan_codex(&mut scan, &home, &request.dirs);
    scan_claude(&mut scan, &home, &request.dirs);
    scan_pi(&mut scan, &home, &request.dirs);
    scan_opencode_storage(&mut scan, &home, &request.dirs);
    let mut seen = HashSet::new();
    scan_opencode_databases(&mut scan, &home, &request.dirs, &mut seen);

    let mut providers = Map::new();
    for (name, agg) in scan.providers {
        let buckets: Vec<Value> = agg
            .buckets
            .into_iter()
            .map(|((bucket, model), totals)| {
                json!({
                    "bucketMs": bucket,
                    "model": model,
                    "input": totals.input,
                    "cachedInput": totals.cached,
                    "cacheWrite": totals.cache_write,
                    "output": totals.output,
                    "records": totals.records,
                })
            })
            .collect();
        providers.insert(
            name,
            json!({ "sessions": agg.sessions.len(), "buckets": buckets }),
        );
    }
    json!({
        "startMs": start_ms,
        "nowMs": now_ms,
        "hourly": hourly,
        "providers": providers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_home(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nsh-usage-{label}-{}", now_ms()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: &Path, text: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, text).unwrap();
    }

    #[test]
    fn bucket_start_floors_to_the_hour_or_day() {
        let stamp = 1_770_000_000_000_i64;
        let hour = bucket_start(stamp, true);
        let day = bucket_start(stamp, false);
        assert!(hour <= stamp);
        assert!(day <= hour);
        assert_eq!(bucket_start(hour, true), hour);
    }

    #[test]
    fn codex_cumulative_tokens_become_deltas() {
        let home = temp_home("codex");
        let rollout = home
            .join(".codex")
            .join("sessions")
            .join("2026")
            .join("rollout-1.jsonl");
        let now = now_ms();
        let first = chrono::DateTime::from_timestamp_millis(now - 500)
            .unwrap()
            .to_rfc3339();
        let second = chrono::DateTime::from_timestamp_millis(now - 400)
            .unwrap()
            .to_rfc3339();
        let third = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        let body = format!(
            concat!(
                "{{\"type\":\"session_meta\",\"payload\":{{\"id\":\"s-1\",\"model\":\"gpt-5\"}},\"timestamp\":\"{}\"}}\n",
                "{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"token_count\",\"info\":{{\"total_token_usage\":{{\"input_tokens\":100,\"cached_input_tokens\":10,\"output_tokens\":50}}}}}},\"timestamp\":\"{}\"}}\n",
                "{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"token_count\",\"info\":{{\"total_token_usage\":{{\"input_tokens\":150,\"cached_input_tokens\":20,\"output_tokens\":80}}}}}},\"timestamp\":\"{}\"}}\n",
            ),
            first,
            second,
            third
        );
        write(&rollout, &body);
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            dirs: UsageDirs::default(),
        });
        let codex = &result["providers"]["codex"];
        assert_eq!(codex["sessions"], 1);
        let buckets = codex["buckets"].as_array().unwrap();
        let input: i64 = buckets
            .iter()
            .map(|bucket| bucket["input"].as_i64().unwrap())
            .sum();
        let cached: i64 = buckets
            .iter()
            .map(|bucket| bucket["cachedInput"].as_i64().unwrap())
            .sum();
        let output: i64 = buckets
            .iter()
            .map(|bucket| bucket["output"].as_i64().unwrap())
            .sum();
        assert_eq!(input, 90 + 40);
        assert_eq!(cached, 20);
        assert_eq!(output, 80);
    }

    #[test]
    fn claude_pi_and_opencode_sources_are_scanned() {
        let home = temp_home("all");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        write(
            &home.join(".claude").join("projects").join("p").join("s.jsonl"),
            &format!(
                "{{\"sessionId\":\"c-1\",\"timestamp\":\"{stamp}\",\"message\":{{\"model\":\"claude-sonnet-4\",\"usage\":{{\"input_tokens\":10,\"cache_read_input_tokens\":2,\"cache_creation_input_tokens\":1,\"output_tokens\":3}}}}}}\n"
            ),
        );
        write(
            &home.join(".pi").join("agent").join("sessions").join("p.jsonl"),
            &format!(
                "{{\"type\":\"session\",\"id\":\"pi-1\"}}\n{{\"type\":\"message\",\"timestamp\":\"{stamp}\",\"message\":{{\"role\":\"assistant\",\"model\":\"pi-model\",\"usage\":{{\"input\":7,\"cacheRead\":1,\"cacheWrite\":0,\"output\":2}}}}}}\n"
            ),
        );
        write(
            &home
                .join(".local")
                .join("share")
                .join("opencode")
                .join("storage")
                .join("message")
                .join("m")
                .join("m1.json"),
            &format!(
                "{{\"role\":\"assistant\",\"modelID\":\"openrouter/qwen\",\"sessionID\":\"o-1\",\"tokens\":{{\"input\":5,\"output\":4,\"cache\":{{\"read\":1,\"write\":1}}}},\"time\":{{\"created\":{now}}}}}"
            ),
        );
        let oc_root = home.join(".local").join("share").join("opencode");
        let connection = rusqlite::Connection::open(oc_root.join("opencode.db")).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
                 INSERT INTO message VALUES ('db-1','o-2', 0, '{\"role\":\"assistant\",\"modelID\":\"m\",\"tokens\":{\"input\":3,\"output\":2,\"cache\":{\"read\":0,\"write\":0}},\"time\":{\"created\":0}}');",
            )
            .unwrap();
        drop(connection);
        // The database row's timestamp comes from time_created (0) and is out of window.
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            dirs: UsageDirs::default(),
        });
        let providers = &result["providers"];
        assert_eq!(providers["claude"]["buckets"][0]["input"], 10);
        assert_eq!(providers["claude"]["buckets"][0]["cacheWrite"], 1);
        assert_eq!(providers["pi"]["buckets"][0]["output"], 2);
        assert_eq!(providers["opencode"]["buckets"][0]["input"], 5);
        assert_eq!(providers["opencode"]["buckets"][0]["cacheWrite"], 1);
    }
}
