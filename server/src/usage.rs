//! Usage history scan (the source's server-side usage readers): provider
//! transcripts and OpenCode databases on this machine, bucketed by local
//! hour or day. Transcript files are parsed incrementally with a
//! per-file cache (source usageScanCache semantics adapted: resume from
//! a guard-checked offset, unterminated tails stay tentative, entries
//! for deleted transcripts are retained). Pricing runs here with the
//! server's own LiteLLM rate table (source UsageService); the client
//! only charts the result and supplies user price overrides.
//!
//! Format ports: claudeUsage, codexUsage (full request ledger),
//! pi/muse provider usage formats, grokTranscriptUsage, and the
//! OpenCode storage/DB reader, the Antigravity protobuf reader,
//! and the Cursor account reader.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{Local, TimeZone, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use walkdir::WalkDir;

#[derive(Debug, Clone, Default)]
pub struct UsageDirs {
    pub codex_home: Option<String>,
    pub claude_dir: Option<String>,
    pub opencode_data: Option<String>,
    pub pi_dir: Option<String>,
    pub muse_home: Option<String>,
    pub grok_home: Option<String>,
    pub antigravity_data: Option<String>,
}

/// Per-million-token rates for one model (the client's LiteLLM table shape).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRates {
    pub input: f64,
    pub cache_read: f64,
    pub cache_write: f64,
    pub output: f64,
}

#[derive(Debug, Clone, Default)]
pub struct ScanRequest {
    pub days: i64,
    pub home: String,
    pub dirs: UsageDirs,
    /// Directory holding the scan-cache and rates-cache files.
    pub cache_dir: Option<PathBuf>,
    /// Legacy client-supplied rates; used only when the server has no
    /// table of its own (the current client sends none).
    pub rates: BTreeMap<String, ModelRates>,
    pub overrides: BTreeMap<String, ModelRates>,
    pub cursor_api_key: String,
    pub from_memory: bool,
    pub max_stale_ms: Option<i64>,
    // Contract window (packages/contracts usage.ts UsageSummaryInput).
    pub since_day: Option<String>,
    pub until_day: Option<String>,
    pub time_zone: Option<String>,
    pub resolution: Option<String>,
    pub since_time: Option<String>,
    pub until_time: Option<String>,
    pub provisional: bool,
    pub await_refresh: bool,
    pub if_revision: Option<String>,
    pub model_filter: Option<Value>,
    pub start_ms_override: Option<i64>,
    pub until_ms_override: Option<i64>,
    /// SSH environment target for a remote scan (scan_remote).
    pub ssh: Option<RemoteScanTarget>,
    /// Provider instance access states (source usageInstances): when
    /// present, unasked instances are listed in accessRequests and
    /// their providers are not scanned.
    pub instances: Option<Vec<UsageInstanceRef>>,
}

#[derive(Debug, Clone, Default)]
pub struct RemoteScanTarget {
    pub target: String,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct UsageInstanceRef {
    pub instance_id: String,
    pub driver: String,
    pub provider: String,
    pub enabled: bool,
    pub usage_access: Option<String>,
    pub cursor_api_key: Option<String>,
}

// ---------------------------------------------------------------------------
// Entries and the per-file scan cache
// ---------------------------------------------------------------------------

/// One parsed usage record (source UsageRecord, reduced to what the
/// bucket aggregation and pricing consume).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Entry {
    ts: i64,
    provider: String,
    model: String,
    #[serde(default)]
    rate_model: String,
    #[serde(default)]
    session: String,
    /// OpenCode message id dedupe (skip duplicates across databases).
    #[serde(default)]
    id: String,
    /// Cross-copy dedupe key (claude/pi/muse/grok): copies merge by
    /// per-channel maximum before aggregation.
    #[serde(default)]
    dedupe: String,
    input: i64,
    cached: i64,
    cache_write: i64,
    output: i64,
    #[serde(default)]
    reasoning: i64,
    #[serde(default)]
    cache_creation_1h: i64,
    #[serde(default)]
    reported_cost: Option<f64>,
    #[serde(default)]
    speed: String,
    /// Codex records whose tier the source resolves from its
    /// orchestration store; NSH resolves them from the server tier
    /// table captured at turn/start (codex_tier).
    #[serde(default)]
    unresolved_tier_turn: String,
    /// Antigravity candidate metadata for cross-database model
    /// resolution (persisted in the scan cache).
    #[serde(default)]
    ag_model_id: i64,
    #[serde(default)]
    ag_model_quality: i64,
    #[serde(default)]
    ag_timestamp_quality: i64,
    #[serde(default)]
    ag_keys: Vec<String>,
    #[serde(default)]
    model_calls: i64,
}


/// Incremental parse position (source TranscriptParsePosition).
#[derive(Debug, Clone, Serialize, Deserialize)]
struct ParsePosition {
    file_id: String,
    resume_offset: u64,
    guard_len: usize,
    guard_hash: u32,
    #[serde(default)]
    state: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedFile {
    size: u64,
    mtime_ms: i64,
    file_id: String,
    entries: Vec<Entry>,
    #[serde(default)]
    tail_entries: Vec<Entry>,
    #[serde(default)]
    malformed: Vec<i64>,
    position: ParsePosition,
}

#[derive(Debug, Serialize, Deserialize)]
struct ScanCache {
    version: u32,
    files: BTreeMap<String, CachedFile>,
}

impl Default for ScanCache {
    fn default() -> Self {
        Self {
            version: SCAN_CACHE_VERSION,
            files: BTreeMap::new(),
        }
    }
}

const SCAN_CACHE_VERSION: u32 = 2;
const SCAN_CACHE_FILE: &str = "usage-scan-cache-v2.json";
const GUARD_LENGTH: usize = 64;

#[derive(Default)]
struct BucketTotals {
    input: i64,
    cached: i64,
    cache_write: i64,
    output: i64,
    reasoning: i64,
    records: i64,
    cost_input: f64,
    cost_cache_read: f64,
    cost_cache_write: f64,
    cost_output: f64,
    cost_usd: f64,
    cache_savings: f64,
    priced: bool,
    sessions: HashSet<String>,
    unpriced_records: i64,
    unpriced_tokens: i64,
    provider_reported_records: i64,
    fast_cost: f64,
    ultrafast_cost: f64,
    has_category: bool,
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

    fn add_entry(&mut self, entry: &Entry, priced: Option<PricedComponents>) {
        if entry.ts < self.start_ms || entry.ts > self.now_ms {
            return;
        }
        let agg = self.providers.entry(entry.provider.clone()).or_default();
        if !entry.session.is_empty() {
            agg.sessions.insert(entry.session.clone());
        }
        let input = entry.input.max(0);
        let cached = entry.cached.max(0);
        let cache_write = entry.cache_write.max(0);
        let output = entry.output.max(0);
        if input + cached + cache_write + output == 0 && entry.reported_cost.is_none() {
            return;
        }
        let model = if entry.model.is_empty() {
            "unknown".to_string()
        } else {
            entry.model.clone()
        };
        let totals = agg
            .buckets
            .entry((bucket_start(entry.ts, self.hourly), model))
            .or_insert(BucketTotals {
                priced: true,
                ..Default::default()
            });
        totals.input += input;
        totals.cached += cached;
        totals.cache_write += cache_write;
        totals.output += output;
        totals.reasoning += entry.reasoning.max(0);
        totals.records += 1;
        if !entry.session.is_empty() {
            totals.sessions.insert(entry.session.clone());
        }
        match priced {
            Some(cost) => {
                totals.cost_input += cost.input;
                totals.cost_cache_read += cost.cache_read;
                totals.cost_cache_write += cost.cache_write;
                totals.cost_output += cost.output;
                totals.cost_usd += cost.cost_usd;
                totals.cache_savings += cost.savings;
                totals.has_category = true;
                if cost.source == "providerReported" {
                    totals.provider_reported_records += 1;
                }
                if entry.speed == "fast" {
                    totals.fast_cost += cost.cost_usd;
                } else if entry.speed == "ultrafast" {
                    totals.ultrafast_cost += cost.cost_usd;
                }
            }
            None => {
                totals.priced = false;
                totals.unpriced_records += 1;
                totals.unpriced_tokens += input + cached + cache_write + output;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Small helpers (source tokenCount / parseTimestampMs semantics)
// ---------------------------------------------------------------------------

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

/// tokenCount: positive finite numbers truncated, everything else 0.
fn token_count(value: Option<&Value>) -> i64 {
    match value {
        Some(Value::Number(number)) => number
            .as_f64()
            .filter(|n| n.is_finite() && *n > 0.0)
            .map(|n| n as i64)
            .unwrap_or(0),
        _ => 0,
    }
}

/// Lenient numeric read for the OpenCode storage/DB shapes.

/// parseTimestampMs: ISO strings only (Date.parse's common cases).
fn parse_ts_ms(value: Option<&Value>) -> Option<i64> {
    let Value::String(text) = value? else {
        return None;
    };
    chrono::DateTime::parse_from_rfc3339(text.trim())
        .ok()
        .map(|stamp| stamp.timestamp_millis())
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

fn walk_files(
    root: &Path,
    extension: &str,
    start_ms: i64,
    file_name: Option<&str>,
) -> Vec<PathBuf> {
    if !root.is_dir() {
        return Vec::new();
    }
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy();
            if let Some(want) = file_name {
                return name == want;
            }
            name.ends_with(&format!(".{extension}")) || name.ends_with(&format!(".{extension}.zst"))
        })
        .filter(|entry| file_recent(entry.path(), start_ms))
        .map(|entry| entry.into_path())
        .collect()
}

fn fingerprint(path: &Path) -> Option<(u64, i64)> {
    let meta = fs::metadata(path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

fn file_id_of(path: &Path) -> Option<String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let meta = fs::metadata(path).ok()?;
        Some(format!("{}:{}", meta.dev(), meta.ino()))
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

fn load_cache(dir: &Path) -> ScanCache {
    let text = fs::read_to_string(dir.join(SCAN_CACHE_FILE)).unwrap_or_default();
    match serde_json::from_str::<ScanCache>(&text) {
        Ok(cache) if cache.version == SCAN_CACHE_VERSION => cache,
        _ => ScanCache::default(),
    }
}

fn save_cache(dir: &Path, cache: &ScanCache) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(text) = serde_json::to_string(cache) else {
        return;
    };
    let tmp = dir.join(format!("{SCAN_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(SCAN_CACHE_FILE));
    }
}

fn fnv1a(bytes: &[u8]) -> u32 {
    let mut hash = 0x811c_9dc5u32;
    for byte in bytes {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

fn read_range(path: &Path, offset: u64, len: usize) -> Option<Vec<u8>> {
    let mut file = fs::File::open(path).ok()?;
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut buf = vec![0u8; len];
    file.read_exact(&mut buf).ok()?;
    Some(buf)
}

struct TranscriptOutcome {
    entries: Vec<Entry>,
    tail_entries: Vec<Entry>,
    malformed: Vec<i64>,
    position: ParsePosition,
}

/// Incremental line reader (source readTranscriptRecords): resume from a
/// guard-checked offset when valid, parse complete lines committed,
/// parse the unterminated tail against a cloned state.
fn read_transcript_lines(
    path: &Path,
    compressed: bool,
    markers: &[&str],
    resume: Option<&ParsePosition>,
    initial_state: Value,
    parse: &mut dyn FnMut(&str, &mut Value, &mut Vec<Entry>, &mut Vec<i64>),
) -> Option<TranscriptOutcome> {
    let meta = fs::metadata(path).ok()?;
    let file_id = file_id_of(path).unwrap_or_default();
    let mut start = 0u64;
    let mut state = initial_state;
    if !compressed {
        if let Some(pos) = resume {
            if pos.file_id == file_id
                && pos.resume_offset > 0
                && pos.resume_offset <= meta.len()
                && pos.guard_len > 0
                && pos.guard_len <= GUARD_LENGTH
            {
                let window_start = pos.resume_offset - pos.guard_len as u64;
                if let Some(window) = read_range(path, window_start, pos.guard_len) {
                    if fnv1a(&window) == pos.guard_hash {
                        start = pos.resume_offset;
                        if let Some(saved) = &pos.state {
                            state = saved.clone();
                        }
                    }
                }
            }
        }
    }
    let bytes: Vec<u8> = if compressed {
        let raw = fs::read(path).ok()?;
        let mut decoder = zstd::stream::Decoder::new(std::io::Cursor::new(raw)).ok()?;
        let mut decoded = Vec::new();
        decoder.read_to_end(&mut decoded).ok()?;
        decoded
    } else {
        let mut buf = Vec::new();
        let mut file = fs::File::open(path).ok()?;
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_to_end(&mut buf).ok()?;
        buf
    };
    let parse_segment = |segment: &[u8],
                         parse: &mut dyn FnMut(&str, &mut Value, &mut Vec<Entry>, &mut Vec<i64>),
                         state: &mut Value,
                         out: &mut Vec<Entry>,
                         malformed: &mut Vec<i64>| {
        if !markers.iter().any(|marker| {
            let needle = marker.as_bytes();
            segment.windows(needle.len()).any(|window| window == needle)
        }) {
            return;
        }
        let line = match segment.last() {
            Some(b'\r') => &segment[..segment.len() - 1],
            _ => segment,
        };
        let text = String::from_utf8_lossy(line);
        parse(&text, state, out, malformed);
    };
    let mut entries: Vec<Entry> = Vec::new();
    let mut malformed: Vec<i64> = Vec::new();
    let mut pos = 0usize;
    let mut resume_offset = start;
    while pos < bytes.len() {
        match bytes[pos..].iter().position(|b| *b == b'\n') {
            Some(rel) => {
                let line_end = pos + rel;
                parse_segment(&bytes[pos..line_end], parse, &mut state, &mut entries, &mut malformed);
                pos = line_end + 1;
                resume_offset = start + pos as u64;
            }
            None => break,
        }
    }
    let mut tail_entries: Vec<Entry> = Vec::new();
    if pos < bytes.len() {
        let mut tail_state = state.clone();
        let mut tail_malformed: Vec<i64> = Vec::new();
        parse_segment(&bytes[pos..], parse, &mut tail_state, &mut tail_entries, &mut tail_malformed);
        malformed.extend(tail_malformed);
    }
    let guard_len = if compressed {
        0
    } else {
        std::cmp::min(GUARD_LENGTH as u64, resume_offset) as usize
    };
    let guard_hash = if guard_len > 0 {
        read_range(path, resume_offset - guard_len as u64, guard_len)
            .map(|window| fnv1a(&window))
            .unwrap_or(0)
    } else {
        0
    };
    Some(TranscriptOutcome {
        entries,
        tail_entries,
        malformed,
        position: ParsePosition {
            file_id,
            resume_offset: if compressed { 0 } else { resume_offset },
            guard_len,
            guard_hash,
            state: Some(state),
        },
    })
}

/// Entries for one transcript file via the incremental cache: resume
/// when the cached position still matches, else parse from the resume
/// point its guard allows (or the start).
fn transcript_entries(
    cache: &mut ScanCache,
    path: &Path,
    compressed: bool,
    markers: &[&str],
    initial_state: Value,
    parse: &mut dyn FnMut(&str, &mut Value, &mut Vec<Entry>, &mut Vec<i64>),
) -> (Vec<Entry>, Vec<Entry>, Vec<i64>) {
    let key = path.to_string_lossy().into_owned();
    let fp = fingerprint(path);
    let file_id = file_id_of(path);
    let cached = cache.files.get(&key).cloned();
    if let Some(cached) = &cached {
        let unchanged = fp == Some((cached.size, cached.mtime_ms))
            && file_id.as_deref() == Some(cached.file_id.as_str());
        if unchanged {
            return (
                cached.entries.clone(),
                cached.tail_entries.clone(),
                cached.malformed.clone(),
            );
        }
    }
    let outcome = read_transcript_lines(
        path,
        compressed,
        markers,
        cached.as_ref().map(|c| &c.position),
        initial_state,
        parse,
    );
    let Some(outcome) = outcome else {
        return match &cached {
            Some(c) => (c.entries.clone(), c.tail_entries.clone(), c.malformed.clone()),
            None => (Vec::new(), Vec::new(), Vec::new()),
        };
    };
    let mut committed: Vec<Entry> = Vec::new();
    let mut malformed: Vec<i64> = Vec::new();
    let resumed = cached
        .as_ref()
        .map(|_| outcome.position.resume_offset > 0 && !compressed)
        .unwrap_or(false);
    if resumed {
        if let Some(c) = &cached {
            committed.extend(c.entries.iter().cloned());
            malformed.extend(c.malformed.iter().copied());
        }
    }
    committed.extend(outcome.entries.iter().cloned());
    // Codex carries its malformed timestamps in the parse state; that
    // list is authoritative across resumes (tail lines reparse each
    // scan without duplicating their malformed stamps).
    let authoritative = outcome
        .position
        .state
        .as_ref()
        .and_then(|state| state.get("malformedRecordTimestamps"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_i64)
                .collect::<Vec<i64>>()
        });
    let malformed = authoritative.unwrap_or_else(|| {
        malformed.extend(outcome.malformed.iter().copied());
        malformed
    });
    if let (Some((size, mtime)), Some(fid)) = (fp, file_id) {
        cache.files.insert(
            key,
            CachedFile {
                size,
                mtime_ms: mtime,
                file_id: fid,
                entries: committed.clone(),
                tail_entries: outcome.tail_entries.clone(),
                malformed: malformed.clone(),
                position: outcome.position.clone(),
            },
        );
    }
    (committed, outcome.tail_entries, malformed)
}

/// Entries for a snapshot-style file (OpenCode storage): whole-file
/// parse when the fingerprint changed, cache otherwise.
fn snapshot_entries(
    cache: &mut ScanCache,
    path: &Path,
    fp: Option<(u64, i64)>,
    parse: impl FnOnce(&Path) -> Vec<Entry>,
) -> Vec<Entry> {
    let key = path.to_string_lossy().into_owned();
    if let Some((size, mtime)) = fp {
        if let Some(hit) = cache.files.get(&key) {
            if hit.size == size && hit.mtime_ms == mtime {
                return hit.entries.clone();
            }
        }
        let entries = parse(path);
        cache.files.insert(
            key,
            CachedFile {
                size,
                mtime_ms: mtime,
                file_id: file_id_of(path).unwrap_or_default(),
                entries: entries.clone(),
                tail_entries: Vec::new(),
                malformed: Vec::new(),
                position: ParsePosition {
                    file_id: file_id_of(path).unwrap_or_default(),
                    resume_offset: size,
                    guard_len: 0,
                    guard_hash: 0,
                    state: None,
                },
            },
        );
        entries
    } else {
        parse(path)
    }
}

// ---------------------------------------------------------------------------
// Format parsers (source provider usage formats)
// ---------------------------------------------------------------------------

const CLAUDE_SYNTHETIC_MODEL: &str = "<synthetic>";

fn parse_claude_value(parsed: &Value) -> Vec<Entry> {
    let Some(record) = parsed.as_object() else {
        return Vec::new();
    };
    if record.get("type").and_then(Value::as_str) != Some("assistant") {
        return Vec::new();
    }
    let Some(message) = record.get("message").and_then(Value::as_object) else {
        return Vec::new();
    };
    let Some(usage) = message.get("usage").and_then(Value::as_object) else {
        return Vec::new();
    };
    let Some(timestamp) = parse_ts_ms(record.get("timestamp")) else {
        return Vec::new();
    };
    let model = message.get("model").and_then(Value::as_str).unwrap_or("");
    if model.is_empty() || model == CLAUDE_SYNTHETIC_MODEL {
        return Vec::new();
    }
    let message_id = message.get("id").and_then(Value::as_str);
    let request_id = record.get("requestId").and_then(Value::as_str);
    let dedupe = match (message_id, request_id) {
        (None, None) => String::new(),
        (m, r) => format!("{}:{}", m.unwrap_or(""), r.unwrap_or("")),
    };
    let cache_1h = usage
        .get("cache_creation")
        .and_then(Value::as_object)
        .map(|split| token_count(split.get("ephemeral_1h_input_tokens")))
        .unwrap_or(0);
    let reported = record
        .get("costUSD")
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite());
    let mut records = vec![Entry {
        ts: timestamp,
        provider: "claude".to_string(),
        model: model.to_string(),
        session: record
            .get("sessionId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        dedupe: dedupe.clone(),
        input: token_count(usage.get("input_tokens")),
        cached: token_count(usage.get("cache_read_input_tokens")),
        cache_write: token_count(usage.get("cache_creation_input_tokens")),
        output: token_count(usage.get("output_tokens")),
        cache_creation_1h: cache_1h,
        reported_cost: reported,
        speed: if usage.get("speed").and_then(Value::as_str) == Some("fast") {
            "fast".to_string()
        } else {
            "standard".to_string()
        },
        ..Default::default()
    }];
    if let Some(iterations) = usage.get("iterations").and_then(Value::as_array) {
        for (index, iteration) in iterations.iter().enumerate() {
            let Some(advisor) = iteration.as_object() else {
                continue;
            };
            if advisor.get("type").and_then(Value::as_str) != Some("advisor_message") {
                continue;
            }
            let advisor_model = advisor.get("model").and_then(Value::as_str).unwrap_or("");
            if advisor_model.is_empty() || advisor_model == CLAUDE_SYNTHETIC_MODEL {
                continue;
            }
            records.push(Entry {
                ts: timestamp,
                provider: "claude".to_string(),
                model: advisor_model.to_string(),
                session: record
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                dedupe: if dedupe.is_empty() {
                    // No message/request id: the source emits a null key
                    // only when both are absent, and suffixed per advisor.
                    String::new()
                } else {
                    format!("{dedupe}:advisor:{index}")
                },
                input: token_count(advisor.get("input_tokens")),
                cached: token_count(advisor.get("cache_read_input_tokens")),
                cache_write: token_count(advisor.get("cache_creation_input_tokens")),
                output: token_count(advisor.get("output_tokens")),
                cache_creation_1h: advisor
                    .get("cache_creation")
                    .and_then(Value::as_object)
                    .map(|split| token_count(split.get("ephemeral_1h_input_tokens")))
                    .unwrap_or(0),
                reported_cost: None,
                speed: records[0].speed.clone(),
                ..Default::default()
            });
        }
    }
    records
}

fn parse_pi_value(parsed: &Value, state: &mut Value) -> Vec<Entry> {
    let Some(record) = parsed.as_object() else {
        return Vec::new();
    };
    let kind = record.get("type").and_then(Value::as_str).unwrap_or("");
    if kind == "session" {
        if let Some(id) = record.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()) {
            state["sessionId"] = json!(id);
        }
        return Vec::new();
    }
    let id = record.get("id").and_then(Value::as_str).unwrap_or("");
    let timestamp_text = record.get("timestamp").and_then(Value::as_str).unwrap_or("");
    if id.is_empty() || timestamp_text.is_empty() {
        return Vec::new();
    }
    let Some(timestamp) = parse_ts_ms(record.get("timestamp")) else {
        return Vec::new();
    };
    // (usage object, model field, rate model)
    let (usage, model, rate_model): (&Value, String, String) = if kind == "message" {
        let Some(message) = record.get("message").and_then(Value::as_object) else {
            return Vec::new();
        };
        let role = message.get("role").and_then(Value::as_str).unwrap_or("");
        let Some(usage) = message.get("usage") else {
            return Vec::new();
        };
        if role == "assistant" {
            let provider = message.get("provider").and_then(Value::as_str).unwrap_or("");
            let model_name = message.get("model").and_then(Value::as_str).unwrap_or("");
            if provider.is_empty() || model_name.is_empty() {
                return Vec::new();
            }
            let rate = message
                .get("responseModel")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or(model_name);
            (usage, format!("{provider}/{rate}"), rate.to_string())
        } else if role == "toolResult" {
            (usage, "Tools/summaries".to_string(), String::new())
        } else {
            return Vec::new();
        }
    } else if kind == "usage" {
        let provider = record.get("provider").and_then(Value::as_str).unwrap_or("");
        let model_name = record.get("model").and_then(Value::as_str).unwrap_or("");
        if provider.is_empty() || model_name.is_empty() {
            return Vec::new();
        }
        let Some(usage) = record.get("usage") else {
            return Vec::new();
        };
        (usage, format!("{provider}/{model_name}"), model_name.to_string())
    } else if kind == "compaction" || kind == "branch_summary" {
        let Some(usage) = record.get("usage") else {
            return Vec::new();
        };
        (usage, "Tools/summaries".to_string(), String::new())
    } else {
        return Vec::new();
    };
    let output = token_count(usage.get("output"));
    let totals = [
        token_count(usage.get("input")),
        token_count(usage.get("cacheRead")),
        token_count(usage.get("cacheWrite")),
        output,
    ];
    let reported = usage
        .get("cost")
        .and_then(|cost| cost.get("total"))
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite() && *n > 0.0);
    if totals.iter().sum::<i64>() == 0 && reported.is_none() {
        return Vec::new();
    }
    let session = state
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    vec![Entry {
        ts: timestamp,
        provider: "pi".to_string(),
        model: model.clone(),
        rate_model,
        session,
        dedupe: json!(["pi", id, timestamp_text, model.clone()]).to_string(),
        input: totals[0],
        cached: totals[1],
        cache_write: totals[2],
        output,
        reported_cost: reported,
        speed: "standard".to_string(),
        ..Default::default()
    }]
}

fn parse_muse_value(parsed: &Value) -> Vec<Entry> {
    let Some(record) = parsed.as_object() else {
        return Vec::new();
    };
    if record.get("schema_version").and_then(Value::as_i64) != Some(1)
        || record.get("record_type").and_then(Value::as_str) != Some("event")
        || record.get("payload_type").and_then(Value::as_str) != Some("runtime.session")
        || !matches!(record.get("payload_schema_version").and_then(Value::as_i64), Some(1) | Some(3))
    {
        return Vec::new();
    }
    let id = record.get("id").and_then(Value::as_str).unwrap_or("");
    let recorded_at = record.get("recorded_at").and_then(Value::as_i64).unwrap_or(-1);
    if id.is_empty() || recorded_at < 0 {
        return Vec::new();
    }
    let stream = record.get("stream").and_then(Value::as_object);
    let stream_id = stream
        .and_then(|s| s.get("id"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    if stream.and_then(|s| s.get("kind")).and_then(Value::as_str) != Some("session") {
        return Vec::new();
    }
    let Some(stream_id) = stream_id else {
        return Vec::new();
    };
    let payload = record.get("payload").and_then(Value::as_object);
    let event = payload
        .and_then(|p| p.get("event"))
        .and_then(Value::as_object);
    let Some(event) = event else {
        return Vec::new();
    };
    let kind = event.get("kind").and_then(Value::as_str).unwrap_or("");
    if kind != "model_completed" && kind != "automated_review_completed" {
        return Vec::new();
    }
    let model = match event.get("model") {
        Some(Value::String(text)) if !text.is_empty() => text.clone(),
        Some(Value::Object(obj)) => obj
            .get("model_id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        _ => String::new(),
    };
    if model.is_empty() {
        return Vec::new();
    }
    let Some(usage) = event.get("usage").and_then(Value::as_object) else {
        return Vec::new();
    };
    let input = token_count(usage.get("input_tokens"));
    let cached_raw = usage
        .get("cache_read_tokens")
        .or_else(|| usage.get("cached_input_tokens"))
        .or_else(|| usage.get("cached_tokens"));
    let cached = token_count(cached_raw).min(input);
    let cache_write = token_count(usage.get("cache_write_tokens")).min(input - cached);
    let output = token_count(usage.get("output_tokens"));
    let dedupe_source = payload
        .and_then(|p| p.get("source_run_record_id"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or(id);
    let totals_zero = (input - cached - cache_write) + cached + cache_write + output == 0;
    if totals_zero {
        return Vec::new();
    }
    vec![Entry {
        ts: recorded_at / 1000,
        provider: "muse".to_string(),
        model,
        session: stream_id.to_string(),
        dedupe: json!(["muse", dedupe_source]).to_string(),
        input: input - cached - cache_write,
        cached,
        cache_write,
        output,
        speed: "standard".to_string(),
        ..Default::default()
    }]
}

#[allow(dead_code)]
struct GrokTotals {
    input: i64,
    output: i64,
    cached_read: i64,
    cache_creation: i64,
    reasoning: i64,
    model_calls: i64,
    cost_ticks: Option<f64>,
}

fn read_grok_totals(value: Option<&Value>) -> Option<GrokTotals> {
    let record = value?.as_object()?;
    Some(GrokTotals {
        input: token_count(record.get("inputTokens")),
        output: token_count(record.get("outputTokens")),
        cached_read: token_count(record.get("cachedReadTokens")),
        cache_creation: token_count(record.get("cacheCreationTokens")),
        reasoning: token_count(record.get("reasoningTokens")),
        model_calls: token_count(record.get("modelCalls")),
        cost_ticks: record
            .get("costUsdTicks")
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite() && *n >= 0.0),
    })
}

fn grok_ticks_to_usd(ticks: Option<f64>) -> Option<f64> {
    ticks.map(|t| t / 10_000_000_000.0)
}

fn parse_grok_value(parsed: &Value) -> Vec<Entry> {
    let Some(record) = parsed.as_object() else {
        return Vec::new();
    };
    let Some(params) = record.get("params").and_then(Value::as_object) else {
        return Vec::new();
    };
    let Some(update) = params.get("update").and_then(Value::as_object) else {
        return Vec::new();
    };
    if update.get("sessionUpdate").and_then(Value::as_str) != Some("turn_completed") {
        return Vec::new();
    }
    let Some(usage) = update.get("usage").and_then(Value::as_object) else {
        return Vec::new();
    };
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let prompt_id = update.get("prompt_id").and_then(Value::as_str);
    let mut timestamp: Option<i64> = params
        .get("_meta")
        .and_then(Value::as_object)
        .and_then(|meta| meta.get("agentTimestampMs"))
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .map(|n| n as i64);
    if timestamp.is_none() {
        if let Some(raw) = record.get("timestamp").and_then(Value::as_f64).filter(|n| n.is_finite()) {
            timestamp = Some(if raw > 1e12 { raw as i64 } else { (raw * 1000.0) as i64 });
        }
    }
    let Some(timestamp) = timestamp else {
        return Vec::new();
    };
    let Some(top) = read_grok_totals(usage.get("")) .or_else(|| read_grok_totals(Some(&Value::Object(usage.clone())))) else {
        return Vec::new();
    };
    // grokTotalsToUsage: input is inclusive of cached portions.
    let to_totals = |t: &GrokTotals| -> (i64, i64, i64, i64) {
        let uncached = (t.input - t.cached_read - t.cache_creation).max(0);
        (uncached, t.cached_read, t.cache_creation, t.output)
    };
    let total_of = |t: &GrokTotals| -> i64 {
        let (a, b, _c, d) = to_totals(t);
        a + b + _c + d
    };
    let mut model_entries: Vec<(String, GrokTotals)> = Vec::new();
    if let Some(map) = usage.get("modelUsage").and_then(Value::as_object) {
        for (model, raw) in map {
            if model.is_empty() {
                continue;
            }
            if let Some(totals) = read_grok_totals(Some(raw)) {
                model_entries.push((model.clone(), totals));
            }
        }
    }
    if model_entries.is_empty() {
        if total_of(&top) == 0 {
            return Vec::new();
        }
        let (input, cached, cache_write, output) = to_totals(&top);
        return vec![Entry {
            ts: timestamp,
            provider: "grok".to_string(),
            model: "grok".to_string(),
            session: session_id.clone(),
            dedupe: prompt_id
                .map(|p| format!("{session_id}:{p}:{timestamp}:grok"))
                .unwrap_or_default(),
            input,
            cached,
            cache_write,
            output,
            reported_cost: grok_ticks_to_usd(top.cost_ticks),
            speed: "standard".to_string(),
            model_calls: top.model_calls,
            ..Default::default()
        }];
    }
    let top_cost = grok_ticks_to_usd(top.cost_ticks);
    let mut used_ticked = 0.0f64;
    let mut unticked_denominator: i64 = 0;
    for (_, totals) in &model_entries {
        let tokens = total_of(totals);
        if tokens == 0 {
            continue;
        }
        match grok_ticks_to_usd(totals.cost_ticks) {
            Some(cost) => used_ticked += cost,
            None => unticked_denominator += tokens,
        }
    }
    let remaining = top_cost.map(|c| (c - used_ticked).max(0.0));
    let mut out = Vec::new();
    for (model, totals) in &model_entries {
        let (input, cached, cache_write, output) = to_totals(totals);
        let tokens = total_of(totals);
        if tokens == 0 {
            continue;
        }
        let mut reported = grok_ticks_to_usd(totals.cost_ticks);
        if reported.is_none() {
            if let (Some(rem), denom) = (remaining, unticked_denominator) {
                if denom > 0 {
                    reported = Some(rem * (tokens as f64 / denom as f64));
                }
            }
        }
        let calls = if totals.model_calls > 0 {
            totals.model_calls
        } else if model_entries.len() == 1 {
            top.model_calls
        } else {
            1
        };
        out.push(Entry {
            ts: timestamp,
            provider: "grok".to_string(),
            model: model.clone(),
            session: session_id.clone(),
            dedupe: prompt_id
                .map(|p| format!("{session_id}:{p}:{timestamp}:{model}"))
                .unwrap_or_default(),
            input,
            cached,
            cache_write,
            output,
            reported_cost: reported,
            speed: "standard".to_string(),
            model_calls: calls,
            ..Default::default()
        });
    }
    out
}

// ---------------------------------------------------------------------------
// Codex usage format (source Drivers/codexUsage): cumulative snapshots
// reconciled against a per-request ledger of token_usage_records, fork
// copy suppression, and malformed-record accounting. Service-tier
// resolution against the source's orchestration store is not portable
// (NSH has no such store): unresolved tiers bill as standard and the
// entry keeps unresolved_tier_turn for shape parity.
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Default)]
struct CodexUsage {
    input: i64,
    cached: i64,
    cache_write: i64,
    output: i64,
    reasoning: i64,
    total: i64,
}

fn cu_field(u: &CodexUsage, index: usize) -> i64 {
    match index {
        0 => u.input,
        1 => u.cached,
        2 => u.cache_write,
        3 => u.output,
        4 => u.reasoning,
        _ => u.total,
    }
}

fn cu_valid(u: &CodexUsage) -> bool {
    u.input >= 0
        && u.cached >= 0
        && u.cache_write >= 0
        && u.output >= 0
        && u.reasoning >= 0
        && u.total >= 0
        && u.cached + u.cache_write <= u.input
        && u.reasoning <= u.output
        && u.total >= u.input + u.output
}

/// readCodexTokenUsage: integer fields, defaults for the optional ones,
/// then the schema filter.
fn read_codex_token_usage(value: Option<&Value>) -> Option<CodexUsage> {
    let record = value?.as_object()?;
    let int_of = |key: &str| -> Option<i64> { record.get(key).and_then(Value::as_i64) };
    let input = int_of("input_tokens")?;
    let output = int_of("output_tokens")?;
    let usage = CodexUsage {
        input,
        cached: match record.get("cached_input_tokens") {
            None => 0,
            Some(v) => v.as_i64()?,
        },
        cache_write: match record.get("cache_write_input_tokens") {
            None => 0,
            Some(v) => v.as_i64()?,
        },
        output,
        reasoning: match record.get("reasoning_output_tokens") {
            None => 0,
            Some(v) => v.as_i64()?,
        },
        total: match record.get("total_tokens") {
            None => input + output,
            Some(v) => v.as_i64()?,
        },
    };
    if cu_valid(&usage) {
        Some(usage)
    } else {
        None
    }
}

fn cu_to_value(u: &CodexUsage) -> Value {
    json!({
        "input_tokens": u.input,
        "cached_input_tokens": u.cached,
        "cache_write_input_tokens": u.cache_write,
        "output_tokens": u.output,
        "reasoning_output_tokens": u.reasoning,
        "total_tokens": u.total,
    })
}

fn cu_signature(u: &CodexUsage) -> String {
    json!([u.input, u.cached, u.cache_write, u.output, u.reasoning, u.total]).to_string()
}

fn advance_codex_usage(previous: Option<&CodexUsage>, last: &CodexUsage) -> Option<CodexUsage> {
    let mut sum = CodexUsage::default();
    let fields = [
        &mut sum.input,
        &mut sum.cached,
        &mut sum.cache_write,
        &mut sum.output,
        &mut sum.reasoning,
        &mut sum.total,
    ];
    for (index, slot) in fields.into_iter().enumerate() {
        *slot = cu_field(previous.unwrap_or(&CodexUsage::default()), index)
            .checked_add(cu_field(last, index))?;
    }
    if cu_valid(&sum) {
        Some(sum)
    } else {
        None
    }
}

fn initial_codex_state() -> Value {
    json!({
        "model": "",
        "speed": "standard",
        "sessionId": "",
        "lastUsageSignature": Value::Null,
        "lastCumulativeUsage": Value::Null,
        "malformedRecords": 0,
        "sawSessionMeta": false,
        "modelProvider": "",
        "turnId": "",
        "sawThreadSettings": false,
        "suppressingForkCopies": false,
        "forkCopyAnchorMs": 0,
    })
}

fn st_str(state: &Value, key: &str) -> String {
    state
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

fn st_bool(state: &Value, key: &str) -> bool {
    state.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn st_set(state: &mut Value, key: &str, value: Value) {
    if !state.is_object() {
        *state = json!({});
    }
    state
        .as_object_mut()
        .unwrap()
        .insert(key.to_string(), value);
}

fn st_remove(state: &mut Value, key: &str) {
    if let Some(obj) = state.as_object_mut() {
        obj.remove(key);
    }
}

fn st_cu(state: &Value, key: &str) -> Option<CodexUsage> {
    state.get(key).and_then(|v| {
        if v.is_null() {
            None
        } else {
            read_codex_token_usage(Some(v))
        }
    })
}

fn date_codex_baseline(state: &mut Value, timestamp_ms: i64) {
    let current = state
        .get("latestCumulativeAtMs")
        .and_then(Value::as_i64)
        .unwrap_or(timestamp_ms);
    st_set(state, "latestCumulativeAtMs", json!(current.max(timestamp_ms)));
}

fn rebase_codex_usage(state: &mut Value, cumulative: &CodexUsage, timestamp_ms: i64) {
    st_set(state, "lastCumulativeUsage", cu_to_value(cumulative));
    date_codex_baseline(state, timestamp_ms);
    st_remove(state, "unreportedRequests");
    if cumulative.input + cumulative.output == 0 {
        st_remove(state, "sequenceStartSignature");
    }
}

#[derive(Clone)]
struct CodexAttribution {
    ts: i64,
    model: String,
    turn_id: String,
    speed: String,
    saw_thread_settings: bool,
}

#[derive(Clone)]
struct UnreportedRequest {
    attr: CodexAttribution,
    usage: CodexUsage,
}

fn unreported_to_value(requests: &[UnreportedRequest]) -> Value {
    json!(requests
        .iter()
        .map(|r| json!({
            "timestampMs": r.attr.ts,
            "model": r.attr.model,
            "turnId": r.attr.turn_id,
            "speed": r.attr.speed,
            "sawThreadSettings": r.attr.saw_thread_settings,
            "usage": cu_to_value(&r.usage),
        }))
        .collect::<Vec<_>>())
}

fn unreported_from_value(state: &Value) -> Option<Vec<UnreportedRequest>> {
    let arr = state.get("unreportedRequests")?.as_array()?;
    let mut out = Vec::new();
    for item in arr {
        let usage = read_codex_token_usage(item.get("usage"))?;
        out.push(UnreportedRequest {
            attr: CodexAttribution {
                ts: item.get("timestampMs").and_then(Value::as_i64).unwrap_or(0),
                model: item
                    .get("model")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                turn_id: item
                    .get("turnId")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                speed: item
                    .get("speed")
                    .and_then(Value::as_str)
                    .unwrap_or("standard")
                    .to_string(),
                saw_thread_settings: item
                    .get("sawThreadSettings")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            },
            usage,
        });
    }
    Some(out)
}

fn codex_attribution(state: &Value, timestamp_ms: i64) -> CodexAttribution {
    CodexAttribution {
        ts: timestamp_ms,
        model: st_str(state, "model"),
        turn_id: st_str(state, "turnId"),
        speed: {
            let s = st_str(state, "speed");
            if s.is_empty() {
                "standard".to_string()
            } else {
                s
            }
        },
        saw_thread_settings: st_bool(state, "sawThreadSettings"),
    }
}

fn codex_request_record(
    state: &Value,
    usage: &CodexUsage,
    attr: &CodexAttribution,
    dedupe: String,
) -> Entry {
    let session_id = st_str(state, "sessionId");
    let unresolved = if !attr.saw_thread_settings
        && st_str(state, "modelProvider") == "openai"
        && !session_id.is_empty()
        && !attr.turn_id.is_empty()
    {
        attr.turn_id.clone()
    } else {
        String::new()
    };
    Entry {
        ts: attr.ts,
        provider: "codex".to_string(),
        model: attr.model.clone(),
        session: session_id,
        dedupe,
        input: usage.input - usage.cached - usage.cache_write,
        cached: usage.cached,
        cache_write: usage.cache_write,
        output: usage.output,
        reasoning: usage.reasoning,
        speed: attr.speed.clone(),
        unresolved_tier_turn: unresolved,
        ..Default::default()
    }
}

fn note_malformed(state: &mut Value, timestamp_ms: i64, count: i64, out: &mut Vec<i64>) {
    let current = state.get("malformedRecords").and_then(Value::as_i64).unwrap_or(0);
    st_set(state, "malformedRecords", json!(current + count));
    let mut timestamps: Vec<i64> = state
        .get("malformedRecordTimestamps")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    for _ in 0..count {
        timestamps.push(timestamp_ms);
        out.push(timestamp_ms);
    }
    st_set(
        state,
        "malformedRecordTimestamps",
        json!(timestamps),
    );
}

fn codex_speed(service_tier: Option<&Value>) -> String {
    match service_tier.and_then(Value::as_str) {
        Some("priority") | Some("fast") => "fast".to_string(),
        Some("ultrafast") => "ultrafast".to_string(),
        _ => "standard".to_string(),
    }
}

const FORK_COPY_MAX_GAP_MS: i64 = 1000;

fn is_fork_copy(state: &mut Value, timestamp_ms: i64) -> bool {
    if !st_bool(state, "suppressingForkCopies") {
        return false;
    }
    let anchor = state
        .get("forkCopyAnchorMs")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if timestamp_ms - anchor < FORK_COPY_MAX_GAP_MS {
        st_set(state, "forkCopyAnchorMs", json!(timestamp_ms));
        return true;
    }
    st_set(state, "suppressingForkCopies", json!(false));
    st_set(state, "lastUsageSignature", Value::Null);
    false
}

fn is_forked_session_meta(payload: &Map<String, Value>) -> bool {
    if payload.get("forked_from_id").and_then(Value::as_str).is_some() {
        return true;
    }
    let Some(subagent) = payload
        .get("source")
        .and_then(Value::as_object)
        .and_then(|source| source.get("subagent"))
        .and_then(Value::as_object)
    else {
        return false;
    };
    subagent
        .get("thread_spawn")
        .and_then(Value::as_object)
        .and_then(|spawn| spawn.get("parent_thread_id"))
        .and_then(Value::as_str)
        .is_some()
}

fn unreported_requests(
    previous: &CodexUsage,
    cumulative: &CodexUsage,
    last: &CodexUsage,
    pending: &[UnreportedRequest],
) -> Option<Vec<UnreportedRequest>> {
    for index in 0..6 {
        let sum: i64 = pending.iter().map(|r| cu_field(&r.usage, index)).sum();
        if cu_field(cumulative, index) - cu_field(previous, index) != sum {
            return None;
        }
    }
    let final_request = pending.last()?;
    let remainder = CodexUsage {
        input: final_request.usage.input - last.input,
        cached: final_request.usage.cached - last.cached,
        cache_write: final_request.usage.cache_write - last.cache_write,
        output: final_request.usage.output - last.output,
        reasoning: final_request.usage.reasoning - last.reasoning,
        total: final_request.usage.total - last.total,
    };
    if !cu_valid(&remainder) {
        return None;
    }
    let mut out: Vec<UnreportedRequest> = pending[..pending.len() - 1].to_vec();
    out.push(UnreportedRequest {
        attr: final_request.attr.clone(),
        usage: remainder,
    });
    out.retain(|r| r.usage.input + r.usage.output > 0);
    Some(out)
}

fn discarded_requests(pending: Option<&[UnreportedRequest]>, last: &CodexUsage) -> i64 {
    let Some(pending) = pending else {
        return 0;
    };
    let Some(final_request) = pending.last() else {
        return 0;
    };
    let reported = (0..6).all(|i| cu_field(&final_request.usage, i) == cu_field(last, i));
    (pending.len() - if reported { 1 } else { 0 }) as i64
}

fn parse_codex_line(
    text: &str,
    state: &mut Value,
    out: &mut Vec<Entry>,
    malformed: &mut Vec<i64>,
) {
    let Ok(parsed) = serde_json::from_str::<Value>(text) else {
        return;
    };
    let Some(record) = parsed.as_object() else {
        return;
    };
    let Some(payload) = record.get("payload").and_then(Value::as_object) else {
        return;
    };
    let payload_value = Value::Object(payload.clone());
    let record_type = record.get("type").and_then(Value::as_str).unwrap_or("");
    let payload_type = payload.get("type").and_then(Value::as_str).unwrap_or("");

    if record_type == "session_meta" {
        if st_bool(state, "sawSessionMeta") {
            return;
        }
        st_set(state, "sawSessionMeta", json!(true));
        if let Some(id) = payload
            .get("id")
            .or_else(|| payload.get("session_id"))
            .and_then(Value::as_str)
        {
            st_set(state, "sessionId", json!(id));
        }
        if let Some(provider) = payload.get("model_provider").and_then(Value::as_str) {
            st_set(state, "modelProvider", json!(provider));
        }
        if let Some(meta_ts) = parse_ts_ms(record.get("timestamp")) {
            if is_forked_session_meta(payload) {
                st_set(state, "suppressingForkCopies", json!(true));
                st_set(state, "forkCopyAnchorMs", json!(meta_ts));
            }
        }
        return;
    }

    if record_type == "turn_context" {
        st_set(state, "requestLedgerActive", json!(false));
        if let Some(model) = payload.get("model").and_then(Value::as_str) {
            st_set(state, "model", json!(model));
        }
        let turn_id = if payload.get("turn_id").and_then(Value::as_str).is_some()
            && payload
                .get("model")
                .and_then(Value::as_str)
                .is_some_and(|m| !m.is_empty())
        {
            payload.get("turn_id").and_then(Value::as_str).unwrap_or("").to_string()
        } else {
            String::new()
        };
        st_set(state, "turnId", json!(turn_id));
        return;
    }

    if record_type == "token_usage_record" {
        let Some(timestamp_ms) = parse_ts_ms(record.get("timestamp")) else {
            return;
        };
        let Some(usage) = read_codex_token_usage(payload.get("usage")) else {
            return;
        };
        if st_str(state, "model").is_empty() {
            return;
        }
        if is_fork_copy(state, timestamp_ms) {
            return;
        }
        let response_id = payload
            .get("response_id")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(response_id) = response_id {
            let pending = unreported_from_value(state).unwrap_or_default();
            st_set(state, "requestLedgerActive", json!(true));
            let mut cumulative = st_cu(state, "lastCumulativeUsage");
            for request in &pending {
                cumulative = advance_codex_usage(cumulative.as_ref(), &request.usage);
            }
            cumulative = advance_codex_usage(cumulative.as_ref(), &usage);
            match cumulative {
                Some(value) => st_set(state, "lastCumulativeUsage", cu_to_value(&value)),
                None => st_set(state, "lastCumulativeUsage", Value::Null),
            }
            date_codex_baseline(state, timestamp_ms);
            st_remove(state, "unreportedRequests");
            for request in &pending {
                out.push(codex_request_record(state, &request.usage, &request.attr, String::new()));
            }
            let attr = codex_attribution(state, timestamp_ms);
            let session_id = st_str(state, "sessionId");
            let dedupe = json!(["codex", session_id, response_id]).to_string();
            out.push(codex_request_record(state, &usage, &attr, dedupe));
            return;
        }
        st_set(state, "requestLedgerActive", json!(false));
        let attr = codex_attribution(state, timestamp_ms);
        let mut pending = unreported_from_value(state).unwrap_or_default();
        pending.push(UnreportedRequest { attr, usage });
        st_set(state, "unreportedRequests", unreported_to_value(&pending));
        return;
    }

    if payload_type == "thread_settings_applied" {
        st_set(state, "sawThreadSettings", json!(true));
        if let Some(settings) = payload.get("thread_settings").and_then(Value::as_object) {
            let speed = codex_speed(settings.get("service_tier"));
            st_set(state, "speed", json!(speed));
        }
        return;
    }

    if payload_type != "token_count" {
        return;
    }
    let Some(info) = payload.get("info").and_then(Value::as_object) else {
        return;
    };
    let Some(timestamp_ms) = parse_ts_ms(record.get("timestamp")) else {
        return;
    };
    if st_str(state, "model").is_empty() {
        return;
    }
    let last = read_codex_token_usage(info.get("last_token_usage"));
    let has_cumulative = info
        .get("total_token_usage")
        .is_some_and(|v| !v.is_null());
    let cumulative = if has_cumulative {
        read_codex_token_usage(Some(&info["total_token_usage"]))
    } else {
        None
    };

    if is_fork_copy(state, timestamp_ms) {
        let signature = last.as_ref().map(cu_signature);
        if let Some(cum) = &cumulative {
            rebase_codex_usage(state, cum, timestamp_ms);
        } else if !has_cumulative {
            if let Some(last_usage) = &last {
                let current_sig = st_str(state, "lastUsageSignature");
                let sig_value = signature.clone().unwrap_or_default();
                if sig_value != current_sig {
                    let advanced = advance_codex_usage(st_cu(state, "lastCumulativeUsage").as_ref(), last_usage);
                    match advanced {
                        Some(value) => st_set(state, "lastCumulativeUsage", cu_to_value(&value)),
                        None => st_set(state, "lastCumulativeUsage", Value::Null),
                    }
                    date_codex_baseline(state, timestamp_ms);
                }
            }
        }
        st_set(
            state,
            "lastUsageSignature",
            signature.map(Value::String).unwrap_or(Value::Null),
        );
        return;
    }

    if st_bool(state, "requestLedgerActive") {
        if let Some(cum) = &cumulative {
            rebase_codex_usage(state, cum, timestamp_ms);
        }
        return;
    }

    let previous = st_cu(state, "lastCumulativeUsage");
    let latest_at = state.get("latestCumulativeAtMs").and_then(Value::as_i64);
    let pending = unreported_from_value(state);
    if let Some(cum) = &cumulative {
        rebase_codex_usage(state, cum, timestamp_ms);
    }
    if last.is_none() || (has_cumulative && cumulative.is_none()) {
        note_malformed(state, timestamp_ms, 1, malformed);
        return;
    }
    let last = last.unwrap();
    if last.input + last.output == 0 {
        st_set(state, "lastUsageSignature", Value::Null);
        return;
    }
    if let (Some(cum), Some(prev)) = (&cumulative, &previous) {
        if (0..6).all(|i| cu_field(cum, i) == cu_field(prev, i)) {
            return;
        }
    }
    if last.total != last.input + last.output {
        note_malformed(state, timestamp_ms, 1, malformed);
        return;
    }
    let signature = cu_signature(&last);
    let mut unreported: Vec<UnreportedRequest> = Vec::new();
    if let Some(cum) = &cumulative {
        let restarted = (0..6).all(|i| cu_field(cum, i) == cu_field(&last, i));
        let sequence_start = format!("{timestamp_ms}:{signature}");
        if restarted
            && state.get("sequenceStartSignature").and_then(Value::as_str)
                == Some(sequence_start.as_str())
        {
            match &previous {
                Some(prev) => st_set(state, "lastCumulativeUsage", cu_to_value(prev)),
                None => st_set(state, "lastCumulativeUsage", Value::Null),
            }
            if latest_at.is_none() {
                st_remove(state, "latestCumulativeAtMs");
            }
            return;
        }
        let lowered = previous
            .as_ref()
            .is_some_and(|prev| (0..6).any(|i| cu_field(cum, i) < cu_field(prev, i)));
        let rewound = lowered
            && latest_at.is_some_and(|latest| timestamp_ms > latest);
        let reconciled = match &previous {
            None => {
                let diff = CodexUsage {
                    input: cum.input - last.input,
                    cached: cum.cached - last.cached,
                    cache_write: cum.cache_write - last.cache_write,
                    output: cum.output - last.output,
                    reasoning: cum.reasoning - last.reasoning,
                    total: cum.total - last.total,
                };
                cu_valid(&diff)
            }
            Some(prev) => {
                if rewound {
                    let diff = CodexUsage {
                        input: cum.input - last.input,
                        cached: cum.cached - last.cached,
                        cache_write: cum.cache_write - last.cache_write,
                        output: cum.output - last.output,
                        reasoning: cum.reasoning - last.reasoning,
                        total: cum.total - last.total,
                    };
                    cu_valid(&diff)
                } else {
                    (0..6).all(|i| cu_field(cum, i) - cu_field(prev, i) == cu_field(&last, i))
                }
            }
        };
        if !restarted && !reconciled {
            let bridged = match &previous {
                Some(prev) => unreported_requests(prev, cum, &last, pending.as_deref().unwrap_or(&[])),
                None => None,
            };
            match bridged {
                Some(list) => unreported = list,
                None => {
                    let replayed = latest_at.is_some_and(|latest| {
                        timestamp_ms < latest
                            || (timestamp_ms == latest
                                && lowered
                                && cum.input + cum.output > 0)
                    });
                    if replayed {
                        match &previous {
                            Some(prev) => st_set(state, "lastCumulativeUsage", cu_to_value(prev)),
                            None => st_set(state, "lastCumulativeUsage", Value::Null),
                        }
                        if let Some(p) = &pending {
                            st_set(state, "unreportedRequests", unreported_to_value(p));
                        }
                    }
                    note_malformed(state, timestamp_ms, 1, malformed);
                    return;
                }
            }
        } else if !restarted && rewound {
            let discarded = discarded_requests(pending.as_deref(), &last);
            note_malformed(state, timestamp_ms, discarded, malformed);
        }
        if restarted {
            st_set(state, "sequenceStartSignature", json!(sequence_start));
        }
    } else {
        if signature == st_str(state, "lastUsageSignature") {
            return;
        }
        match advance_codex_usage(previous.as_ref(), &last) {
            Some(advanced) => {
                st_set(state, "lastCumulativeUsage", cu_to_value(&advanced));
                date_codex_baseline(state, timestamp_ms);
            }
            None => {
                note_malformed(state, timestamp_ms, 1, malformed);
                return;
            }
        }
    }
    st_set(state, "lastUsageSignature", json!(signature));
    for request in &unreported {
        out.push(codex_request_record(state, &request.usage, &request.attr, String::new()));
    }
    let attr = codex_attribution(state, timestamp_ms);
    out.push(codex_request_record(state, &last, &attr, String::new()));
    let _ = payload_value;
}
fn oc_text(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("")
        .to_string()
}

/// parseOpenCodeMessage (provider-opencode usage): one assistant message
/// (storage file or DB row) to an Entry.
fn parse_opencode_message(
    value: &Value,
    fallback_id: &str,
    fallback_session: &str,
    fallback_ts: Option<i64>,
) -> Option<Entry> {
    let message = value.as_object()?;
    if let Some(role) = message.get("role") {
        if role.as_str() != Some("assistant") {
            return None;
        }
    }
    let empty = Map::new();
    let usage = message
        .get("tokens")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let cache = usage
        .get("cache")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let model_ref = message
        .get("model")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let model = {
        let from_ref = oc_text(model_ref.get("id"));
        if !from_ref.is_empty() {
            from_ref
        } else {
            let from_ref_model = oc_text(model_ref.get("modelID"));
            if !from_ref_model.is_empty() {
                from_ref_model
            } else {
                oc_text(message.get("modelID"))
            }
        }
    };
    let provider_id = {
        let from_ref = oc_text(model_ref.get("providerID"));
        if !from_ref.is_empty() {
            from_ref
        } else {
            oc_text(message.get("providerID"))
        }
    };
    let timestamp = message
        .get("time")
        .and_then(Value::as_object)
        .and_then(|time| time.get("created"))
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .map(|n| n as i64)
        .or(fallback_ts)?;
    if model.is_empty() {
        return None;
    }
    let reasoning = token_count(usage.get("reasoning"));
    let input = token_count(usage.get("input"));
    let cached = token_count(cache.get("read"));
    let cache_write = token_count(cache.get("write"));
    let output = token_count(usage.get("output")) + reasoning;
    if input + cached + cache_write + output == 0 {
        return None;
    }
    let id = if !fallback_id.is_empty() {
        fallback_id.to_string()
    } else {
        oc_text(message.get("id"))
    };
    let cost = message.get("cost").and_then(Value::as_f64).filter(|n| n.is_finite());
    let free = (provider_id == "opencode" || provider_id == "opencode-go")
        && model.ends_with("-free");
    let reported = cost.filter(|c| *c > 0.0 || (free && *c == 0.0));
    let rate_model = if provider_id == "opencode-go" && !model.contains('/') {
        format!("opencode_go/{model}")
    } else {
        String::new()
    };
    Some(Entry {
        ts: timestamp,
        provider: "opencode".to_string(),
        model,
        rate_model,
        session: if !fallback_session.is_empty() {
            fallback_session.to_string()
        } else {
            oc_text(message.get("sessionID"))
        },
        dedupe: if id.is_empty() {
            String::new()
        } else {
            format!("opencode:{id}")
        },
        input,
        cached,
        cache_write,
        output,
        reasoning,
        reported_cost: reported,
        speed: "standard".to_string(),
        ..Default::default()
    })
}

fn parse_opencode_storage_file(path: &Path) -> Vec<Entry> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    let id = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();
    parse_opencode_message(&value, &id, "", None)
        .into_iter()
        .collect()
}

fn oc_db_name_ok(name: &str) -> bool {
    // /^opencode(?:-[a-zA-Z0-9_-]+)?\.db$/
    if name == "opencode.db" {
        return true;
    }
    if let Some(rest) = name.strip_prefix("opencode-").and_then(|r| r.strip_suffix(".db")) {
        return !rest.is_empty()
            && rest
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    }
    false
}

fn opencode_database_paths(home: &Path, dirs: &UsageDirs) -> Vec<PathBuf> {
    let root = dirs
        .opencode_data
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local").join("share").join("opencode"));
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut databases: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .map(|name| oc_db_name_ok(&name.to_string_lossy()))
                .unwrap_or(false)
        })
        .collect();
    databases.sort_by(|a, b| {
        let an = a.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let bn = b.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        match (an == "opencode.db", bn == "opencode.db") {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => an.cmp(&bn),
        }
    });
    databases
}

fn table_columns(connection: &rusqlite::Connection, table: &str) -> HashSet<String> {
    let query = format!("PRAGMA table_info({table})");
    match connection.prepare(&query) {
        Ok(mut stmt) => stmt
            .query_map([], |row| row.get::<_, String>(1))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default(),
        Err(_) => HashSet::new(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct OcRowEntry {
    updated: Option<i64>,
    size: i64,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    created: Option<i64>,
    #[serde(default)]
    record: Option<Entry>,
}

/// Per-row OpenCode DB cache (source usage-opencode-cache-v1.json):
/// parsed rows keyed by `${databasePath}\0${table}` then rowid; a row is
/// reused only when its updated/size/id markers still match, so an
/// unchanged database is never reparsed and a single edited row costs
/// one projected fetch. Rows the SQL assistant filter drops are cached
/// as empty so they are not read again either.
type OcDbCache = HashMap<String, BTreeMap<i64, OcRowEntry>>;

struct OcRowCacheState {
    dir: Option<PathBuf>,
    databases: HashMap<String, OcDbCache>,
}

static OC_ROW_CACHE: std::sync::Mutex<Option<OcRowCacheState>> =
    std::sync::Mutex::new(None);

const OC_ROW_CACHE_FILE: &str = "usage-opencode-cache-v1.json";

fn ensure_oc_row_cache(dir: Option<&Path>) {
    let mut guard = OC_ROW_CACHE
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let needs_load = match guard.as_ref() {
        None => true,
        Some(state) => state.dir.as_deref() != dir,
    };
    if !needs_load {
        return;
    }
    let mut databases: HashMap<String, OcDbCache> = HashMap::new();
    if let Some(dir) = dir {
        if let Ok(text) = fs::read_to_string(dir.join(OC_ROW_CACHE_FILE)) {
            if let Ok(value) = serde_json::from_str::<Value>(&text) {
                if value.get("version").and_then(Value::as_i64) == Some(1) {
                    if let Ok(parsed) =
                        serde_json::from_value::<HashMap<String, OcDbCache>>(
                            value.get("databases").cloned().unwrap_or(Value::Null),
                        )
                    {
                        databases = parsed;
                    }
                }
            }
        }
    }
    *guard = Some(OcRowCacheState {
        dir: dir.map(Path::to_path_buf),
        databases,
    });
}

fn flush_oc_row_cache(dir: Option<&Path>) {
    let Some(dir) = dir else {
        return;
    };
    let snapshot = {
        let guard = OC_ROW_CACHE
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        guard
            .as_ref()
            .map(|state| state.databases.clone())
    };
    let Some(databases) = snapshot else {
        return;
    };
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let text = json!({ "version": 1, "databases": databases }).to_string();
    let tmp = dir.join(format!("{OC_ROW_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(OC_ROW_CACHE_FILE));
    }
}

fn parse_opencode_database_file(path: &Path, since_ms: i64) -> Vec<Entry> {
    let mut entries = Vec::new();
    let Ok(connection) = rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    ) else {
        return entries;
    };
    let _ = connection.busy_timeout(Duration::from_millis(100));
    let Ok(mut stmt) = connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table'") else {
        return entries;
    };
    let tables: HashSet<String> = match stmt.query_map([], |row| row.get::<_, String>(0)) {
        Ok(rows) => rows.filter_map(Result::ok).collect(),
        Err(_) => HashSet::new(),
    };
    if !tables.contains("message") && !tables.contains("session_message") {
        return entries;
    }
    // Fork lineage: a fork copies parent messages through its boundary
    // under new ids, keeping seq, creation time and data. Resolve each
    // fork to its last copied seq so a copy names its original.
    let mut forks: HashMap<String, (String, i64, i64)> = HashMap::new();
    if tables.contains("session_v2")
        && tables.contains("session_message")
        && table_columns(&connection, "session_message").contains("seq")
        && table_columns(&connection, "session_v2").contains("fork_boundary")
    {
        let query = "SELECT fork.id, fork.fork_session_id AS parent, fork.time_created AS created, \
            (SELECT MAX(copied.seq) FROM session_message AS copied \
             WHERE copied.session_id = fork.fork_session_id \
             AND CASE json_extract(fork.fork_boundary, '$.type') \
               WHEN 'through' THEN copied.seq <= boundary.seq \
               WHEN 'before' THEN copied.seq < boundary.seq \
             END) AS last_copied_seq \
           FROM session_v2 AS fork \
           JOIN session_message AS boundary \
             ON boundary.session_id = fork.fork_session_id \
             AND boundary.id = json_extract(fork.fork_boundary, '$.messageID') \
           WHERE fork.fork_session_id IS NOT NULL AND json_valid(fork.fork_boundary)";
        if let Ok(mut stmt) = connection.prepare(query) {
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                ))
            });
            if let Ok(rows) = rows {
                for row in rows.filter_map(Result::ok) {
                    let (id, parent, created, last_copied) = row;
                    if let Some(last_copied) = last_copied {
                        forks.insert(id, (parent, last_copied, created));
                    }
                }
            }
        }
    }
    let original = |forks: &HashMap<String, (String, i64, i64)>, session_id: &str, seq: i64, created: i64| -> String {
        let mut visited: HashSet<String> = HashSet::new();
        let mut session = session_id.to_string();
        while let Some((parent, last_copied, fork_created)) = forks.get(&session) {
            if !(seq <= *last_copied && created < *fork_created) || visited.contains(&session) {
                break;
            }
            visited.insert(session.clone());
            session = parent.clone();
        }
        format!("{session}:{seq}")
    };
    let mut originals: HashSet<String> = HashSet::new();
    let db_key = path.to_string_lossy().into_owned();
    let mut cache_guard = OC_ROW_CACHE
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let state = cache_guard.get_or_insert_with(|| OcRowCacheState {
        dir: None,
        databases: HashMap::new(),
    });
    let db_cache = state.databases.entry(db_key.clone()).or_default();
    for table in ["message", "session_message"] {
        if !tables.contains(table) {
            continue;
        }
        let columns = table_columns(&connection, table);
        let has_session = columns.contains("session_id");
        let has_created = columns.contains("time_created");
        let has_updated = columns.contains("time_updated");
        let has_seq = table == "session_message" && columns.contains("seq");
        let created_expr = if has_created { "time_created" } else { "NULL" };
        let updated_expr = if has_updated { "time_updated" } else { "NULL" };
        let seq_expr = if has_seq { "seq" } else { "NULL" };
        // Cheap listing: rowids and change markers only (no bodies).
        let list_query = format!(
            "SELECT rowid AS row_id, id, {updated_expr} AS updated, octet_length(data) AS size, {created_expr} AS created, {seq_expr} AS seq FROM {table} ORDER BY rowid"
        );
        let Ok(mut list_stmt) = connection.prepare(&list_query) else {
            continue;
        };
        let listed_rows = list_stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<i64>>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, Option<i64>>(5)?,
            ))
        });
        let Ok(listed_rows) = listed_rows else {
            continue;
        };
        let listed: Vec<(i64, Option<String>, Option<i64>, i64, Option<i64>, Option<i64>)> =
            listed_rows.filter_map(Result::ok).collect();
        let table_cache = db_cache.entry(table.to_string()).or_default();
        let live_ids: HashSet<i64> = listed.iter().map(|row| row.0).collect();
        table_cache.retain(|row_id, _| live_ids.contains(row_id));
        let misses: Vec<&(i64, Option<String>, Option<i64>, i64, Option<i64>, Option<i64>)> =
            listed
                .iter()
                .filter(|row| {
                    table_cache.get(&row.0).map(|hit| {
                        !(hit.updated == row.2 && hit.size == row.3 && hit.id == row.1)
                    }) == Some(true)
                        || !table_cache.contains_key(&row.0)
                })
                .collect();
        // Filter and project in SQLite: user diffs and assistant bodies
        // can be hundreds of MB; only the token fields are read.
        let valid_assistant = "CASE WHEN typeof(data) = 'text' AND json_valid(data) \
            THEN json_type(data, '$.role') IS NULL OR data ->> '$.role' = 'assistant' END";
        let session_expr = if has_session { "session_id" } else { "NULL" };
        for page in misses.chunks(500) {
            let placeholders = page.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
            let query = format!(
                "SELECT rowid AS row_id, id, {session_expr} AS session_id, {created_expr} AS created, \
                 json_object('tokens', data -> '$.tokens', 'cost', data -> '$.cost', \
                   'model', data -> '$.model', 'modelID', data -> '$.modelID', \
                   'providerID', data -> '$.providerID', 'time', data -> '$.time', \
                   'id', data -> '$.id', 'sessionID', data -> '$.sessionID') AS data \
                 FROM {table} WHERE rowid IN ({placeholders}) AND {valid_assistant} ORDER BY rowid"
            );
            let mut fetch_stmt = match connection.prepare(&query) {
                Ok(stmt) => stmt,
                Err(_) => continue,
            };
            let fetched = fetch_stmt.query_map(
                rusqlite::params_from_iter(page.iter().map(|row| row.0)),
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, Option<i64>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                    ))
                },
            );
            let mut parsed: HashMap<i64, Option<Entry>> = HashMap::new();
            if let Ok(fetched) = fetched {
                for fetched_row in fetched.filter_map(Result::ok) {
                    let (row_id, row_id_text, session_id, created, data) = fetched_row;
                    let record = data.and_then(|text| {
                        serde_json::from_str::<Value>(&text).ok()
                    }).and_then(|value| {
                        parse_opencode_message(
                            &value,
                            row_id_text.as_deref().unwrap_or(""),
                            session_id.as_deref().unwrap_or(""),
                            created,
                        )
                    });
                    parsed.insert(row_id, record);
                }
            }
            // Rows the SQL filter dropped cache as empty.
            for miss in page {
                table_cache.insert(
                    miss.0,
                    OcRowEntry {
                        updated: miss.2,
                        size: miss.3,
                        id: miss.1.clone(),
                        created: miss.4,
                        record: parsed.remove(&miss.0).unwrap_or(None),
                    },
                );
            }
        }
        for row in &listed {
            let Some(hit) = table_cache.get(&row.0) else {
                continue;
            };
            let Some(record) = hit.record.clone() else {
                continue;
            };
            if let Some(seq) = row.5 {
                let copy_of = original(&forks, &record.session, seq, record.ts);
                if originals.contains(&copy_of) {
                    continue;
                }
                originals.insert(copy_of);
            }
            if record.ts >= since_ms {
                entries.push(record);
            }
        }
    }
    entries
}

/// Merges cross-copy duplicates by dedupe key: per-channel maximum,
/// reported cost maximum (source mergeUsageCopies semantics).
fn dedupe_merge(entries: Vec<Entry>) -> Vec<Entry> {
    let mut out: Vec<Entry> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for entry in entries {
        if entry.dedupe.is_empty() {
            out.push(entry);
            continue;
        }
        if let Some(&i) = index.get(&entry.dedupe) {
            let held = &mut out[i];
            held.input = held.input.max(entry.input);
            held.cached = held.cached.max(entry.cached);
            held.cache_write = held.cache_write.max(entry.cache_write);
            held.output = held.output.max(entry.output);
            held.cache_creation_1h = held.cache_creation_1h.max(entry.cache_creation_1h);
            if let Some(cost) = entry.reported_cost {
                held.reported_cost = Some(
                    held.reported_cost
                        .map(|held_cost| held_cost.max(cost))
                        .unwrap_or(cost),
                );
            }
        } else {
            index.insert(entry.dedupe.clone(), out.len());
            out.push(entry);
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Pricing (source usagePricing): LiteLLM table, tiers, speeds, overrides
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default)]
struct TokenRates {
    input: f64,
    output: f64,
    cache_read: f64,
    cache_creation: f64,
    cache_creation_1h: f64,
}

#[derive(Debug, Clone, Default)]
struct SpeedRates {
    standard: TokenRates,
    fast: Option<TokenRates>,
    ultrafast: Option<TokenRates>,
}

#[derive(Debug, Clone, Default)]
struct ModelRate {
    base: SpeedRates,
    /// (threshold tokens, rates), sorted descending by threshold.
    tiers: Vec<(u64, SpeedRates)>,
}

type RateTable = BTreeMap<String, ModelRate>;

#[derive(Debug, Clone, Default)]
struct PricedComponents {
    input: f64,
    cache_read: f64,
    cache_write: f64,
    output: f64,
    cost_usd: f64,
    savings: f64,
    /// "providerReported" when the entry's reported cost was used,
    /// otherwise "modelPriced" (source usagePricing costSource).
    source: &'static str,
}

fn finite_number(value: Option<&Value>) -> Option<f64> {
    value
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
}

fn read_token_rates(
    entry: &Map<String, Value>,
    suffix: &str,
    standard: Option<&TokenRates>,
    output_fallback: Option<f64>,
) -> Option<TokenRates> {
    let input = finite_number(entry.get(&format!("input_cost_per_token{suffix}")))?;
    let output = finite_number(entry.get(&format!("output_cost_per_token{suffix}")))
        .or(output_fallback)?;
    let cache_rate = |name: &str,
                      field: fn(&TokenRates) -> f64,
                      fallback: f64|
     -> f64 {
        finite_number(entry.get(&format!("{name}{suffix}"))).unwrap_or_else(|| {
            if let Some(std) = standard.filter(|s| s.input > 0.0) {
                (field(std) / std.input) * input
            } else {
                fallback
            }
        })
    };
    let cache_creation = cache_rate(
        "cache_creation_input_token_cost",
        |r| r.cache_creation,
        input,
    );
    Some(TokenRates {
        input,
        output,
        cache_read: cache_rate("cache_read_input_token_cost", |r| r.cache_read, input),
        cache_creation,
        cache_creation_1h: cache_rate(
            "cache_creation_input_token_cost_above_1hr",
            |r| r.cache_creation_1h,
            cache_creation,
        ),
    })
}

fn scale_token_rates(rates: &TokenRates, multiple: f64) -> TokenRates {
    TokenRates {
        input: rates.input * multiple,
        output: rates.output * multiple,
        cache_read: rates.cache_read * multiple,
        cache_creation: rates.cache_creation * multiple,
        cache_creation_1h: rates.cache_creation_1h * multiple,
    }
}

fn fast_multiplier(entry: &Map<String, Value>) -> Option<f64> {
    let specific = entry.get("provider_specific_entry")?.as_object()?;
    finite_number(specific.get("fast")).filter(|n| *n > 0.0)
}

fn read_speed_rates(entry: &Map<String, Value>, standard: &TokenRates, suffix: &str) -> SpeedRates {
    let fast = match fast_multiplier(entry) {
        Some(multiple) => Some(scale_token_rates(standard, multiple)),
        None => read_token_rates(entry, &format!("{suffix}_priority"), Some(standard), None),
    };
    SpeedRates {
        standard: standard.clone(),
        fast,
        ultrafast: read_token_rates(entry, &format!("{suffix}_ultrafast"), Some(standard), None),
    }
}

fn read_context_tiers(entry: &Map<String, Value>, base: &TokenRates) -> Vec<(u64, SpeedRates)> {
    let mut thresholds = std::collections::BTreeSet::new();
    for key in entry.keys() {
        if let Some(rest) = key.strip_prefix("input_cost_per_token_above_") {
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if !digits.is_empty() && digits.len() <= 7 {
                let tail = &rest[digits.len()..];
                if tail == "k_tokens" || tail == "k_tokens_priority" || tail == "k_tokens_ultrafast" {
                    thresholds.insert(digits.parse::<u64>().unwrap_or(0));
                }
            }
        }
    }
    let mut tiers: Vec<(u64, SpeedRates)> = thresholds
        .into_iter()
        .map(|threshold| {
            let suffix = format!("_above_{threshold}k_tokens");
            let standard =
                read_token_rates(entry, &suffix, Some(base), Some(base.output)).unwrap_or_else(|| base.clone());
            (
                threshold * 1000,
                read_speed_rates(entry, &standard, &suffix),
            )
        })
        .collect();
    tiers.sort_by(|a, b| b.0.cmp(&a.0));
    tiers
}

fn normalize_rate_key(model: &str) -> String {
    model.trim().to_lowercase()
}

fn bare_model_name(key: &str) -> &str {
    match key.rfind('/') {
        Some(index) => &key[index + 1..],
        None => key,
    }
}

fn bedrock_base_model_name(key: &str) -> &str {
    key.strip_prefix("anthropic.").unwrap_or(key)
}

const FIRST_PARTY_PROVIDERS: &[&str] = &[
    "anthropic", "deepseek", "gemini", "meta", "mistral", "openai", "xai",
];

fn same_token_rates(a: &TokenRates, b: &TokenRates) -> bool {
    a.input == b.input
        && a.output == b.output
        && a.cache_read == b.cache_read
        && a.cache_creation == b.cache_creation
        && a.cache_creation_1h == b.cache_creation_1h
}

fn same_optional_rates(a: &Option<TokenRates>, b: &Option<TokenRates>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(x), Some(y)) => same_token_rates(x, y),
        _ => false,
    }
}

fn merge_speed_rates(a: &SpeedRates, b: &SpeedRates) -> Option<SpeedRates> {
    let fast = a.fast.clone().or_else(|| b.fast.clone());
    let ultrafast = a.ultrafast.clone().or_else(|| b.ultrafast.clone());
    if !same_token_rates(&a.standard, &b.standard)
        || !same_optional_rates(&fast, &b.fast.clone().or_else(|| fast.clone()))
        || !same_optional_rates(&ultrafast, &b.ultrafast.clone().or_else(|| ultrafast.clone()))
    {
        return None;
    }
    Some(SpeedRates {
        standard: a.standard.clone(),
        fast,
        ultrafast,
    })
}

fn merge_context_tiers(a: &[(u64, SpeedRates)], b: &[(u64, SpeedRates)]) -> Option<Vec<(u64, SpeedRates)>> {
    if a.is_empty() {
        return Some(b.to_vec());
    }
    if b.is_empty() {
        return Some(a.to_vec());
    }
    if a.len() != b.len() {
        return None;
    }
    let mut merged = Vec::new();
    for ((threshold, rates), (other_threshold, other_rates)) in a.iter().zip(b.iter()) {
        let merged_rates = merge_speed_rates(rates, other_rates)?;
        if threshold != other_threshold {
            return None;
        }
        merged.push((*threshold, merged_rates));
    }
    Some(merged)
}

fn merge_alias_rate(a: &ModelRate, b: &ModelRate) -> Option<ModelRate> {
    let base = merge_speed_rates(&a.base, &b.base)?;
    let tiers = merge_context_tiers(&a.tiers, &b.tiers)?;
    Some(ModelRate { base, tiers })
}

/// Drops models missing input or output rates (source parseRateTable).
fn parse_rate_table(document: &Value) -> RateTable {
    let mut table: RateTable = BTreeMap::new();
    let Some(document) = document.as_object() else {
        return table;
    };
    for (name, raw) in document {
        let Some(entry) = raw.as_object() else {
            continue;
        };
        let Some(standard) = read_token_rates(entry, "", None, None) else {
            continue;
        };
        let key = normalize_rate_key(name);
        if key.is_empty() {
            continue;
        }
        let base = read_speed_rates(entry, &standard, "");
        table.insert(
            key,
            ModelRate {
                base,
                tiers: read_context_tiers(entry, &standard),
            },
        );
    }
    let mut alias_candidates: BTreeMap<String, (Option<ModelRate>, bool)> = BTreeMap::new();
    for (key, rate) in table.clone() {
        let slash = key.find('/');
        let alias = match slash {
            Some(_) => bare_model_name(&key).to_string(),
            None => bedrock_base_model_name(&key).to_string(),
        };
        if alias.is_empty() || alias == key || table.contains_key(&alias) {
            continue;
        }
        let first_party = match slash {
            Some(index) => FIRST_PARTY_PROVIDERS.iter().any(|p| *p == &key[..index]),
            None => false,
        };
        match alias_candidates.get(&alias) {
            None => {
                alias_candidates.insert(alias, (Some(rate), first_party));
            }
            Some((held, held_first_party)) => {
                if first_party && !*held_first_party {
                    alias_candidates.insert(alias, (Some(rate), first_party));
                } else if held.is_some() && first_party == *held_first_party {
                    let merged = merge_alias_rate(held.as_ref().unwrap(), &rate);
                    alias_candidates.insert(alias, (merged, first_party));
                }
            }
        }
    }
    for (alias, (rate, _)) in alias_candidates {
        if let Some(rate) = rate {
            table.insert(alias, rate);
        }
    }
    table
}

const UNPRICEABLE_MODELS: &[&str] = &["<synthetic>", "synthetic", "opus", "sonnet", "haiku", "fable"];

fn strip_variant_suffix(key: &str) -> &str {
    match key.find('[') {
        Some(index) => &key[..index],
        None => key,
    }
}

fn lookup_rate<'a>(table: &'a RateTable, model: &str) -> Option<&'a ModelRate> {
    let normalized = normalize_rate_key(model);
    let key = strip_variant_suffix(&normalized);
    let bare = bare_model_name(key);
    if bare.is_empty() || UNPRICEABLE_MODELS.contains(&bare) {
        return None;
    }
    table.get(key)
}

fn record_rate<'a>(table: &'a RateTable, entry: &Entry) -> Option<&'a ModelRate> {
    if !entry.rate_model.is_empty() {
        if let Some(rate) = lookup_rate(table, &entry.rate_model) {
            return Some(rate);
        }
    }
    lookup_rate(table, &entry.model)
}

fn rates_at(rate: &ModelRate, speed: &str, prompt_tokens: f64) -> TokenRates {
    let tier = rate
        .tiers
        .iter()
        .find(|(threshold, _)| prompt_tokens > *threshold as f64)
        .map(|(_, speeds)| speeds);
    if speed == "standard" {
        return tier
            .map(|speeds| speeds.standard.clone())
            .unwrap_or_else(|| rate.base.standard.clone());
    }
    let from_tier = tier.and_then(|speeds| match speed {
        "fast" => speeds.fast.clone(),
        "ultrafast" => speeds.ultrafast.clone(),
        _ => None,
    });
    let from_base = match speed {
        "fast" => rate.base.fast.clone(),
        "ultrafast" => rate.base.ultrafast.clone(),
        _ => None,
    };
    from_tier
        .or(from_base)
        .or_else(|| tier.map(|speeds| speeds.standard.clone()))
        .unwrap_or_else(|| rate.base.standard.clone())
}

/// Prices one entry (source priceUsageWithCacheSavings). None marks the
/// record unpriced (source costSource "unpriced").
fn price_entry(
    entry: &Entry,
    table: &RateTable,
    overrides: &RateTable,
) -> Option<PricedComponents> {
    let override_rate = overrides.get(entry.model.trim());
    let reported = if override_rate.is_none() {
        entry.reported_cost.filter(|n| n.is_finite())
    } else {
        None
    };
    let rate = override_rate.or_else(|| record_rate(table, entry));
    let Some(rate) = rate else {
        return reported.map(|cost| PricedComponents {
            cost_usd: cost,
            source: "providerReported",
            ..Default::default()
        });
    };
    let calls = entry.model_calls.max(1) as f64;
    let prompt = (entry.input.max(0) + entry.cached.max(0) + entry.cache_write.max(0)) as f64 / calls;
    let effective = rates_at(rate, &entry.speed, prompt);
    let one_hour = entry.cache_creation_1h.min(entry.cache_write.max(0)).max(0);
    let list = PricedComponents {
        input: entry.input.max(0) as f64 * effective.input,
        cache_read: entry.cached.max(0) as f64 * effective.cache_read,
        cache_write: (entry.cache_write.max(0) - one_hour) as f64 * effective.cache_creation
            + one_hour as f64 * effective.cache_creation_1h,
        output: entry.output.max(0) as f64 * effective.output,
        cost_usd: 0.0,
        savings: 0.0,
        source: "modelPriced",
    };
    let list_total = list.input + list.cache_read + list.cache_write + list.output;
    let savings = entry.cached.max(0) as f64 * (effective.input - effective.cache_read);
    if let Some(reported_cost) = reported {
        if list_total <= 0.0 {
            return Some(PricedComponents {
                cost_usd: reported_cost,
                savings,
                source: "providerReported",
                ..Default::default()
            });
        }
        let scale = reported_cost / list_total;
        return Some(PricedComponents {
            input: list.input * scale,
            cache_read: list.cache_read * scale,
            cache_write: list.cache_write * scale,
            output: list.output * scale,
            cost_usd: reported_cost,
            savings,
            source: "providerReported",
        });
    }
    Some(PricedComponents {
        cost_usd: list_total,
        savings,
        ..list
    })
}

fn convert_client_rates(rates: &BTreeMap<String, ModelRates>, normalize_keys: bool) -> RateTable {
    let mut table: RateTable = BTreeMap::new();
    for (name, value) in rates {
        let cache_creation = if value.cache_write > 0.0 {
            value.cache_write
        } else {
            value.input
        } / 1_000_000.0;
        let key = if normalize_keys {
            normalize_rate_key(name)
        } else {
            name.trim().to_string()
        };
        table.insert(
            key,
            ModelRate {
                base: SpeedRates {
                    standard: TokenRates {
                        input: value.input / 1_000_000.0,
                        output: value.output / 1_000_000.0,
                        cache_read: value.cache_read / 1_000_000.0,
                        cache_creation,
                        cache_creation_1h: cache_creation,
                    },
                    fast: None,
                    ultrafast: None,
                },
                tiers: Vec::new(),
            },
        );
    }
    table
}

// ---------------------------------------------------------------------------
// Server-side LiteLLM rates (source UsageService rates lifecycle)
// ---------------------------------------------------------------------------

const LITELLM_RATES_URL: &str =
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const LITELLM_RATES_API_URL: &str =
    "https://api.github.com/repos/BerriAI/litellm/contents/model_prices_and_context_window.json?ref=main";
const RATES_TTL_MS: i64 = 24 * 60 * 60 * 1000;
const RATES_REFRESH_FLOOR_MS: i64 = 60 * 1000;
const RATES_CACHE_FILE: &str = "usage-model-rates.json";

struct RatesState {
    table: RateTable,
    fetched_at_ms: Option<i64>,
    last_failed_ms: Option<i64>,
    status: String,
    refreshing: bool,
}

static RATES_STATE: std::sync::Mutex<Option<RatesState>> = std::sync::Mutex::new(None);

#[derive(Clone)]
struct PricingInfo {
    status: String,
    fetched_at_ms: Option<i64>,
    known_models: usize,
}

fn pricing_json(info: &PricingInfo) -> Value {
    json!({
        "status": info.status,
        "source": LITELLM_RATES_URL,
        "fetchedAt": info.fetched_at_ms.map(|ms| {
            chrono::DateTime::from_timestamp_millis(ms)
                .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        }),
        "knownModels": info.known_models,
    })
}

fn load_saved_rates(dir: &Path) -> Option<(RateTable, i64, Value)> {
    let text = fs::read_to_string(dir.join(RATES_CACHE_FILE)).ok()?;
    let parsed = serde_json::from_str::<Value>(&text).ok()?;
    let fetched = parsed.get("fetchedAtMs")?.as_i64()?;
    let document = parsed.get("document")?.clone();
    let table = parse_rate_table(&document);
    if table.is_empty() {
        return None;
    }
    Some((table, fetched, document))
}

fn save_rates(dir: &Path, document: &Value, fetched_at_ms: i64) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let text = json!({"fetchedAtMs": fetched_at_ms, "document": document}).to_string();
    let tmp = dir.join(format!("{RATES_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(RATES_CACHE_FILE));
    }
}

fn http_get_json(url: &str, accept: Option<&str>) -> Option<Value> {
    if std::env::var_os("T1CODE_NSH_NO_RATES_FETCH").is_some() {
        return None;
    }
    let mut request = http_agent().get(url);
    if let Some(accept) = accept {
        request = request.header("Accept", accept);
    }
    match request.call() {
        Ok(mut response) => response
            .body_mut()
            .read_to_string()
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok()),
        Err(_) => None,
    }
}

fn fetch_rates_document() -> Option<Value> {
    http_get_json(LITELLM_RATES_URL, None)
        .filter(|doc| !parse_rate_table(doc).is_empty())
        .or_else(|| http_get_json(LITELLM_RATES_API_URL, Some("application/vnd.github.raw+json")))
}

fn fetch_and_save_rates(cache_dir: Option<&Path>, state: &mut RatesState) {
    let now = now_ms();
    match fetch_rates_document() {
        Some(document) => {
            let table = parse_rate_table(&document);
            if table.is_empty() {
                state.last_failed_ms = Some(now);
                if state.table.is_empty() {
                    state.status = "unavailable".to_string();
                }
            } else {
                state.table = table;
                state.fetched_at_ms = Some(now);
                state.last_failed_ms = None;
                state.status = "fresh".to_string();
                if let Some(dir) = cache_dir {
                    save_rates(dir, &document, now);
                }
            }
        }
        None => {
            state.last_failed_ms = Some(now);
            if state.table.is_empty() {
                state.status = "unavailable".to_string();
            } else {
                state.status = "cached".to_string();
            }
        }
    }
    state.refreshing = false;
}

fn ensure_rates(cache_dir: Option<&Path>) -> (RateTable, PricingInfo) {
    let mut guard = RATES_STATE.lock().unwrap_or_else(|poison| poison.into_inner());
    if guard.is_none() {
        *guard = Some(RatesState {
            table: BTreeMap::new(),
            fetched_at_ms: None,
            last_failed_ms: None,
            status: "unavailable".to_string(),
            refreshing: false,
        });
    }
    let state = guard.as_mut().unwrap();
    if state.table.is_empty() {
        if let Some(dir) = cache_dir {
            if let Some((table, fetched, _document)) = load_saved_rates(dir) {
                state.table = table;
                state.fetched_at_ms = Some(fetched);
                state.status = "cached".to_string();
            }
        }
    }
    let now = now_ms();
    let info = |state: &RatesState| PricingInfo {
        status: state.status.clone(),
        fetched_at_ms: state.fetched_at_ms,
        known_models: state.table.len(),
    };
    if state
        .fetched_at_ms
        .is_some_and(|fetched| now - fetched < RATES_TTL_MS)
    {
        return (state.table.clone(), info(state));
    }
    if state.last_failed_ms.is_some_and(|failed| now - failed < RATES_REFRESH_FLOOR_MS) {
        return (state.table.clone(), info(state));
    }
    if !state.table.is_empty() {
        // Refresh stale tables in the background (source ensureRates).
        if !state.refreshing {
            state.refreshing = true;
            state.status = "cached".to_string();
            let dir = cache_dir.map(Path::to_path_buf);
            std::thread::spawn(move || {
                let mut guard = RATES_STATE.lock().unwrap_or_else(|poison| poison.into_inner());
                if let Some(state) = guard.as_mut() {
                    fetch_and_save_rates(dir.as_deref(), state);
                }
            });
        }
        return (state.table.clone(), info(state));
    }
    if cache_dir.is_none() {
        return (state.table.clone(), info(state));
    }
    fetch_and_save_rates(cache_dir, state);
    (state.table.clone(), info(state))
}

// ---------------------------------------------------------------------------
// Antigravity scan reader (source Drivers/antigravityUsageReader):
// protobuf metadata blobs in conversation SQLite stores. Candidates are
// cached per database by fingerprint; model resolution runs across
// databases on every scan, as in the source.
// ---------------------------------------------------------------------------

#[derive(Clone)]
enum PbValue {
    Num(u64),
    Bytes(Vec<u8>),
}

fn pb_read_varint(bytes: &[u8], offset: &mut usize) -> Result<u64, String> {
    let mut value: u64 = 0;
    let mut shift = 0u32;
    loop {
        let byte = *bytes
            .get(*offset)
            .ok_or_else(|| "Invalid Antigravity protobuf varint".to_string())?;
        *offset += 1;
        if shift == 63 && byte > 1 {
            return Err("Invalid Antigravity protobuf varint".to_string());
        }
        value |= ((byte & 0x7f) as u64) << shift;
        if byte < 0x80 {
            return Ok(value);
        }
        shift += 7;
        if shift >= 70 {
            return Err("Invalid Antigravity protobuf varint".to_string());
        }
    }
}

/// fields(): protobuf decode keeping only wanted field numbers.
fn pb_fields(
    bytes: &[u8],
    wanted: &[u32],
) -> Result<BTreeMap<u32, Vec<PbValue>>, String> {
    let mut result: BTreeMap<u32, Vec<PbValue>> = BTreeMap::new();
    let mut offset = 0usize;
    while offset < bytes.len() {
        let tag = pb_read_varint(bytes, &mut offset)?;
        let number = (tag / 8) as u32;
        let wire = tag % 8;
        if number == 0 {
            return Err("Invalid protobuf field".to_string());
        }
        let value: PbValue = match wire {
            0 => PbValue::Num(pb_read_varint(bytes, &mut offset)?),
            1 | 5 => {
                let len = if wire == 1 { 8 } else { 4 };
                if offset + len > bytes.len() {
                    return Err("Truncated protobuf field".to_string());
                }
                offset += len;
                continue;
            }
            2 => {
                let len = pb_read_varint(bytes, &mut offset)? as usize;
                if offset + len > bytes.len() {
                    return Err("Truncated protobuf field".to_string());
                }
                let slice = bytes[offset..offset + len].to_vec();
                offset += len;
                if !wanted.contains(&number) {
                    continue;
                }
                PbValue::Bytes(slice)
            }
            _ => return Err("Unsupported protobuf wire type".to_string()),
        };
        if !wanted.contains(&number) {
            continue;
        }
        result.entry(number).or_default().push(value);
    }
    Ok(result)
}

type PbMap = BTreeMap<u32, Vec<PbValue>>;

fn pb_number_at(map: &PbMap, key: u32) -> i64 {
    match map.get(&key).and_then(|values| values.first()) {
        Some(PbValue::Num(n)) if *n <= i64::MAX as u64 => *n as i64,
        _ => 0,
    }
}

fn pb_bytes_at<'a>(map: &'a PbMap, key: u32) -> Option<&'a [u8]> {
    match map.get(&key).and_then(|values| values.first()) {
        Some(PbValue::Bytes(bytes)) => Some(bytes),
        _ => None,
    }
}

fn pb_nested(map: &PbMap, key: u32, wanted: &[u32]) -> Result<PbMap, String> {
    match pb_bytes_at(map, key) {
        None => Ok(BTreeMap::new()),
        Some(bytes) => pb_fields(bytes, wanted),
    }
}

fn pb_text_at(map: &PbMap, key: u32) -> Result<String, String> {
    match pb_bytes_at(map, key) {
        None => Ok(String::new()),
        Some(bytes) => String::from_utf8(bytes.to_vec())
            .map(|s| s.trim().to_string())
            .map_err(|e| e.to_string()),
    }
}

fn pb_timestamp(map: &PbMap) -> Option<i64> {
    let seconds = pb_number_at(map, 1);
    if seconds > 0 {
        Some(seconds * 1000 + pb_number_at(map, 2) / 1_000_000)
    } else {
        None
    }
}

const AG_ROOT_FIELDS: &[u32] = &[1];
const AG_GEN_FIELDS: &[u32] = &[3, 4, 9, 17, 19, 21];
const AG_STEP_FIELDS: &[u32] = &[1, 8, 9, 24, 28];
const AG_STEP_MODEL_FIELDS: &[u32] = &[1, 8, 12];
const AG_USAGE_FIELDS: &[u32] = &[1, 2, 3, 4, 5, 7, 9, 10, 11, 12];
const AG_RETRY_FIELDS: &[u32] = &[2];
const AG_TIME_WRAPPER_FIELDS: &[u32] = &[4];
const AG_TIMESTAMP_FIELDS: &[u32] = &[1, 2];
const AG_TRAJECTORY_FIELDS: &[u32] = &[2];

/// Offline fallback model names by numeric id (source MODEL_IDS table).
const AG_MODEL_IDS: &[(i64, &str)] = &[
    (246, "gemini-2.5-pro"),
    (312, "gemini-2.5-flash"),
    (313, "gemini-2.5-flash-thinking"),
    (329, "gemini-2.5-flash-thinking"),
    (330, "gemini-2.5-flash-lite"),
    (281, "claude-sonnet-4"),
    (282, "claude-sonnet-4"),
    (290, "claude-opus-4"),
    (291, "claude-opus-4"),
    (333, "claude-sonnet-4-5"),
    (334, "claude-sonnet-4-5"),
    (340, "claude-haiku-4-5"),
    (341, "claude-haiku-4-5"),
    (342, "gpt-oss-120b-medium"),
    (1026, "claude-opus-4-6"),
    (1035, "claude-sonnet-4-6"),
    (1016, "gemini-3.1-pro"),
    (1036, "gemini-3.1-pro"),
    (1037, "gemini-3.1-pro"),
    (1018, "gemini-3-flash-preview"),
    (1084, "gemini-3-flash-preview"),
    (1047, "gemini-3-flash-preview"),
    (1020, "gemini-3.5-flash-medium"),
    (1021, "gemini-3.1-flash-image"),
    (1050, "gemini-3.1-flash-lite"),
    (1071, "gemini-3.6-flash-high"),
    (1072, "gemini-3.6-flash-medium"),
    (1073, "gemini-3.6-flash-low"),
    (1132, "gemini-3.5-flash-high"),
    (1133, "gemini-3.5-flash-high"),
    (1187, "gemini-3.5-flash-extra-low"),
    (1196, "gemini-3.6-flash"),
    (1266, "gemini-3.6-flash"),
    (1298, "gemini-3.7-flash-high"),
    (1299, "gemini-3.7-flash-medium"),
    (1300, "gemini-3.7-flash-low"),
    (1301, "gemini-3.7-flash-tiered"),
    (1318, "gemini-3.8-flash-high"),
    (1319, "gemini-3.8-flash-medium"),
    (1320, "gemini-3.8-flash-low"),
    (1322, "gemini-3.8-flash-tiered"),
    (1402, "claude-opus-5-5"),
    (1417, "gemini-4-argon"),
    (1418, "gemini-4-argon"),
    (1419, "gemini-4-argon"),
    (1427, "gemini-4-carbon"),
    (1437, "gemini-4-carbon"),
    (1525, "gemini-4-hydrogen"),
    (1526, "gemini-4-hydrogen"),
    (1527, "gemini-4-hydrogen"),
    (1532, "gemini-4-neon"),
    (1533, "gemini-4-neon"),
    (1537, "gemini-pro-orchestrator-neon"),
    (1667, "gemini-pro-orchestrator"),
    (1669, "gemini-4-hydrogen-orchestrator"),
    (1681, "gemini-pro-orchestrator-argon"),
];

/// Effort and routing variants share the base model's price.
fn antigravity_rate_model(model: &str) -> String {
    const SUFFIXES: &[&str] = &[
        "extra-low", "low", "medium", "high", "tiered", "control", "thinking", "agent",
        "orchestrator", "trial", "n", "r",
    ];
    let base = SUFFIXES
        .iter()
        .find_map(|suffix| {
            let tail = format!("-{suffix}");
            model.strip_suffix(&tail)
        })
        .unwrap_or(model);
    if ag_is_gemini3_flash_agent(model) {
        return "gemini-3.5-flash".to_string();
    }
    match model {
        "gemini-3.7-flash-safety-le" => "gemini-3.7-flash".to_string(),
        "gemini-pro-orchestrator-neon" => "gemini-4-neon".to_string(),
        "gemini-pro-orchestrator-argon" | "gemini-pro-orchestrator-g1-pro" => {
            "gemini-4-argon".to_string()
        }
        "gemini-pro-orchestrator" => "gemini-4-carbon".to_string(),
        _ => {
            if base == "gemini-3-flash" {
                "gemini-3-flash-preview".to_string()
            } else {
                base.to_string()
            }
        }
    }
}

fn ag_is_gemini3_flash_agent(model: &str) -> bool {
    // /^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/
    match model.strip_prefix("gemini-3-flash-") {
        Some(rest) => matches!(rest, "a" | "b" | "agent" | "agent-a" | "agent-b"),
        None => false,
    }
}

fn ag_model_name(name: &str) -> String {
    if name.is_empty() {
        return String::new();
    }
    let lower = name.to_lowercase();
    let mut normalized = lower.clone();
    let trimmed_end = lower.trim_end();
    if trimmed_end.ends_with(')') {
        if let Some(open) = trimmed_end.rfind('(') {
            let inner = &trimmed_end[open + 1..trimmed_end.len() - 1];
            if !inner.contains(')') {
                normalized = format!("{}-{inner}", trimmed_end[..open].trim_end());
            }
        }
    }
    let normalized: String = normalized
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("-");
    if let Some(rest) = normalized.strip_prefix("claude-") {
        // ^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)
        let num_end = rest
            .char_indices()
            .find(|(_, c)| !c.is_ascii_digit() && *c != '.')
            .map(|(i, _)| i)
            .unwrap_or(rest.len());
        let num = &rest[..num_end];
        let valid_num = !num.is_empty()
            && num.chars().next().is_some_and(|c| c.is_ascii_digit())
            && num.matches('.').count() <= 1
            && !num.ends_with('.');
        if valid_num {
            if let Some(family) = ["sonnet", "opus", "haiku"]
                .iter()
                .find(|fam| rest[num_end..].starts_with(&format!("-{fam}")))
            {
                let after = &rest[num_end + 1 + family.len()..];
                return format!("claude-{family}-{num}{after}").replace('.', "-");
            }
        }
        return normalized.replace('.', "-");
    }
    normalized
}

fn ag_is_concrete(model: &str) -> bool {
    let concrete = (model.starts_with("gemini-")
        && model[7..].chars().next().is_some_and(|c| c.is_ascii_digit()))
        || (["claude-sonnet-", "claude-opus-", "claude-haiku-"]
            .iter()
            .any(|prefix| {
                model
                    .strip_prefix(prefix)
                    .and_then(|rest| rest.chars().next())
                    .is_some_and(|c| c.is_ascii_digit())
            }))
        || model.starts_with("gpt-");
    concrete && !ag_is_gemini3_flash_agent(model)
}

fn ag_remember(models: &mut BTreeMap<i64, Option<String>>, id: i64, model: Option<&str>) {
    match models.get(&id) {
        None => {
            models.insert(id, model.map(str::to_string));
        }
        Some(previous) => {
            let prev = previous.as_deref();
            if prev != model {
                let conflicts = match (prev, model) {
                    (Some(p), Some(m)) => antigravity_rate_model(p) != antigravity_rate_model(m),
                    _ => true,
                };
                if conflicts {
                    models.insert(id, None);
                }
            }
        }
    }
}

struct AgMetadata {
    model: String,
    model_id: i64,
    timestamp_ms: Option<i64>,
    usages: Vec<PbMap>,
}

fn ag_metadata(bytes: &[u8], step: bool) -> Result<AgMetadata, String> {
    let root = pb_fields(bytes, if step { AG_STEP_FIELDS } else { AG_ROOT_FIELDS })?;
    if !step && !root.contains_key(&1) {
        return Err("Missing Antigravity generation metadata".to_string());
    }
    let data = if step {
        root.clone()
    } else {
        pb_nested(&root, 1, AG_GEN_FIELDS)?
    };
    let model_fields = if step {
        pb_nested(&data, 24, AG_STEP_MODEL_FIELDS)?
    } else {
        data.clone()
    };
    let mut usages: Vec<PbMap> = Vec::new();
    if let Some(usage_bytes) = pb_bytes_at(&data, if step { 9 } else { 4 }) {
        usages.push(pb_fields(usage_bytes, AG_USAGE_FIELDS)?);
    }
    if let Some(retries) = data.get(&(if step { 28 } else { 17 })).cloned() {
        for retry in retries {
            let PbValue::Bytes(retry_bytes) = retry else {
                return Err("Invalid retry metadata".to_string());
            };
            let retry_fields = pb_fields(&retry_bytes, AG_RETRY_FIELDS)?;
            if let Some(retry_usage) = pb_bytes_at(&retry_fields, 2) {
                usages.push(pb_fields(retry_usage, AG_USAGE_FIELDS)?);
            }
        }
    }
    let names = [
        ag_model_name(&pb_text_at(&model_fields, if step { 12 } else { 19 })?),
        ag_model_name(&pb_text_at(&model_fields, if step { 8 } else { 21 })?),
    ];
    let model = names
        .iter()
        .find(|name| ag_is_concrete(name))
        .cloned()
        .or_else(|| {
            names
                .iter()
                .find(|name| {
                    !name.is_empty() && !name.starts_with("model_") && !name.starts_with("model-")
                })
                .cloned()
        })
        .unwrap_or_default();
    let mut model_id = pb_number_at(&model_fields, if step { 1 } else { 3 });
    if model_id == 0 {
        if let Some(primary) = usages.first() {
            model_id = pb_number_at(primary, 1);
        }
    }
    let timestamp_ms = if step {
        pb_timestamp(&pb_nested(&data, 8, AG_TIMESTAMP_FIELDS)?).or_else(|| {
            pb_timestamp(&pb_nested(&data, 1, AG_TIMESTAMP_FIELDS).ok()?)
        })
    } else {
        let wrapper = pb_nested(&data, 9, AG_TIME_WRAPPER_FIELDS)?;
        pb_timestamp(&pb_nested(&wrapper, 4, AG_TIMESTAMP_FIELDS)?)
    };
    Ok(AgMetadata {
        model,
        model_id,
        timestamp_ms,
        usages,
    })
}

fn ag_usage_candidates(
    session_id: &str,
    generations: &[(i64, AgMetadata)],
    steps: &[(i64, AgMetadata)],
    trajectory_ts: Option<i64>,
    fallback_ts: i64,
) -> Vec<Entry> {
    let mut out = Vec::new();
    let generation_by_idx: HashMap<i64, &AgMetadata> =
        generations.iter().map(|(idx, m)| (*idx, m)).collect();
    for (source, entries) in [("step", steps), ("generation", generations)] {
        for (index, (idx, entry)) in entries.iter().enumerate() {
            for (usage_index, usage) in entry.usages.iter().enumerate() {
                let mut model_id = pb_number_at(usage, 1);
                if model_id == 0 {
                    model_id = entry.model_id;
                }
                let generation = if source == "step" {
                    generation_by_idx.get(idx)
                } else {
                    None
                };
                let matches = |m: &AgMetadata| model_id == 0 || m.model_id == model_id;
                let model = if matches(entry) && !entry.model.is_empty() {
                    entry.model.clone()
                } else if let Some(gen) = generation.filter(|g| matches(g)) {
                    gen.model.clone()
                } else {
                    String::new()
                };
                let output_tokens =
                    pb_number_at(usage, 3).max(pb_number_at(usage, 9) + pb_number_at(usage, 10));
                let uncached = pb_number_at(usage, 2);
                let cached = pb_number_at(usage, 5);
                let creation = pb_number_at(usage, 4);
                if uncached + cached + creation + output_tokens == 0 {
                    continue;
                }
                let keys: Vec<String> = [11u32, 12, 7]
                    .iter()
                    .filter_map(|key| {
                        let id = pb_text_at(usage, *key).ok()?;
                        if id.is_empty() {
                            None
                        } else {
                            Some(format!("antigravity:{key}:{id}"))
                        }
                    })
                    .collect();
                let dedupe = keys.first().cloned().unwrap_or_else(|| {
                    format!("antigravity:{session_id}:{source}:{index}:{usage_index}")
                });
                let timestamp_quality = if entry.timestamp_ms.is_some() {
                    2
                } else if trajectory_ts.is_some() {
                    1
                } else {
                    0
                };
                let model_quality = if ag_is_concrete(&model) {
                    4
                } else if !model.is_empty() {
                    1
                } else {
                    0
                };
                out.push(Entry {
                    ts: entry.timestamp_ms.or(trajectory_ts).unwrap_or(fallback_ts),
                    provider: "antigravity".to_string(),
                    model,
                    session: session_id.to_string(),
                    dedupe,
                    input: uncached,
                    cached,
                    cache_write: creation,
                    output: output_tokens,
                    speed: "standard".to_string(),
                    ag_model_id: model_id,
                    ag_model_quality: model_quality,
                    ag_timestamp_quality: timestamp_quality,
                    ag_keys: keys,
                    ..Default::default()
                });
            }
        }
    }
    out
}

fn read_antigravity_database(
    path: &Path,
    session_id: &str,
    fallback_ts: i64,
) -> Option<(Vec<Entry>, BTreeMap<i64, Option<String>>)> {
    let connection = rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .ok()?;
    if connection
        .busy_timeout(Duration::from_millis(100))
        .is_err()
    {
        return None;
    }
    if connection.execute_batch("BEGIN;").is_err() {
        return None;
    }
    let tables: HashSet<String> = match connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table'") {
        Ok(mut stmt) => stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default(),
        Err(_) => HashSet::new(),
    };
    if !tables.contains("gen_metadata") && !tables.contains("steps") {
        return None;
    }
    let read_rows = |query: &str, step: bool| -> Option<Vec<(i64, AgMetadata)>> {
        let mut stmt = connection.prepare(query).ok()?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, Option<i64>>(0)?,
                    row.get::<_, Option<i64>>(1)?,
                    row.get::<_, Option<Vec<u8>>>(2)?,
                ))
            })
            .ok()?;
        let mut entries: Vec<(i64, AgMetadata)> = Vec::new();
        for row in rows {
            let (_rowid, idx, data) = row.ok()?;
            let idx = idx?;
            if step && data.is_none() {
                continue;
            }
            let data = data?;
            let metadata = ag_metadata(&data, step).ok()?;
            entries.push((idx, metadata));
        }
        entries.sort_by_key(|(idx, _)| *idx);
        Some(entries)
    };
    let generations = if tables.contains("gen_metadata") {
        read_rows(
            "SELECT rowid, idx, data FROM gen_metadata ORDER BY rowid",
            false,
        )?
    } else {
        Vec::new()
    };
    let mut trajectory_ts: Option<i64> = None;
    if tables.contains("trajectory_metadata_blob") {
        let mut stmt = connection
            .prepare("SELECT data FROM trajectory_metadata_blob")
            .ok()?;
        let rows = stmt
            .query_map([], |row| row.get::<_, Option<Vec<u8>>>(0))
            .ok()?;
        for row in rows {
            let data = row.ok()??;
            let fields = pb_fields(&data, AG_TRAJECTORY_FIELDS).ok()?;
            let nested = pb_nested(&fields, 2, AG_TIMESTAMP_FIELDS).ok()?;
            if let Some(ts) = pb_timestamp(&nested) {
                trajectory_ts = Some(ts);
                break;
            }
        }
    }
    let steps = if tables.contains("steps") {
        read_rows(
            "SELECT rowid, idx, metadata FROM steps ORDER BY rowid",
            true,
        )?
    } else {
        Vec::new()
    };
    let mut models: BTreeMap<i64, Option<String>> = BTreeMap::new();
    for entry in generations.iter().chain(steps.iter()).map(|(_, m)| m) {
        if entry.model_id > 0 && ag_is_concrete(&entry.model) {
            ag_remember(&mut models, entry.model_id, Some(&entry.model));
        }
    }
    let candidates = ag_usage_candidates(session_id, &generations, &steps, trajectory_ts, fallback_ts);
    let _ = connection.execute_batch("ROLLBACK;");
    Some((candidates, models))
}

struct AgGroup {
    entry: Entry,
    parent: usize,
    size: usize,
    owner: usize,
    file_index: usize,
}

fn ag_find(groups: &mut Vec<AgGroup>, mut index: usize) -> usize {
    let mut root = index;
    while groups[root].parent != root {
        root = groups[root].parent;
    }
    while index != root {
        let parent = groups[index].parent;
        groups[index].parent = root;
        index = parent;
    }
    root
}

fn ag_merge(groups: &mut Vec<AgGroup>, left: usize, right: usize) -> usize {
    let mut a = ag_find(groups, left);
    let mut b = ag_find(groups, right);
    if a == b {
        return a;
    }
    if groups[a].size < groups[b].size {
        std::mem::swap(&mut a, &mut b);
    }
    let first_is_target = groups[a].owner < groups[b].owner;
    let best_model_is_source = if groups[b].entry.ag_model_quality != groups[a].entry.ag_model_quality {
        groups[b].entry.ag_model_quality > groups[a].entry.ag_model_quality
    } else {
        !first_is_target
    };
    let best_time_is_source = groups[b].entry.ag_timestamp_quality > groups[a].entry.ag_timestamp_quality
        || (groups[b].entry.ag_timestamp_quality == groups[a].entry.ag_timestamp_quality
            && groups[b].entry.ts < groups[a].entry.ts);
    let merged_model = if best_model_is_source {
        groups[b].entry.model.clone()
    } else {
        groups[a].entry.model.clone()
    };
    let merged_ts = if best_time_is_source {
        groups[b].entry.ts
    } else {
        groups[a].entry.ts
    };
    let merged_ts_quality = if best_time_is_source {
        groups[b].entry.ag_timestamp_quality
    } else {
        groups[a].entry.ag_timestamp_quality
    };
    let merged_model_quality = if best_model_is_source {
        groups[b].entry.ag_model_quality
    } else {
        groups[a].entry.ag_model_quality
    };
    let first_owner = groups[a].owner.min(groups[b].owner);
    let first_file = if first_is_target {
        groups[a].file_index
    } else {
        groups[b].file_index
    };
    let mut merged_entry = if first_is_target {
        groups[a].entry.clone()
    } else {
        groups[b].entry.clone()
    };
    let (x, y) = (groups[a].entry.clone(), groups[b].entry.clone());
    merged_entry.model = merged_model;
    merged_entry.ts = merged_ts;
    merged_entry.input = x.input.max(y.input);
    merged_entry.cached = x.cached.max(y.cached);
    merged_entry.cache_write = x.cache_write.max(y.cache_write);
    merged_entry.output = x.output.max(y.output);
    merged_entry.cache_creation_1h = x.cache_creation_1h.max(y.cache_creation_1h);
    merged_entry.ag_timestamp_quality = merged_ts_quality;
    merged_entry.ag_model_quality = merged_model_quality;
    merged_entry.ag_keys = x.ag_keys.clone();
    groups[a].entry = merged_entry;
    groups[a].owner = first_owner;
    groups[a].file_index = first_file;
    groups[a].size += groups[b].size;
    groups[b].parent = a;
    a
}

/// Cross-database candidate resolution (source resolveCandidates):
/// learned model names win over the id table, duplicate identities
/// merge by per-channel maximum.
fn resolve_antigravity_candidates(
    databases: &[(Vec<Entry>, BTreeMap<i64, Option<String>>)],
) -> Vec<Entry> {
    let mut models: BTreeMap<i64, Option<String>> = BTreeMap::new();
    for (_, db_models) in databases {
        for (id, model) in db_models {
            ag_remember(&mut models, *id, model.as_deref());
        }
    }
    let mut groups: Vec<AgGroup> = Vec::new();
    let mut identities: HashMap<String, usize> = HashMap::new();
    for (file_index, (candidates, _)) in databases.iter().enumerate() {
        for candidate in candidates {
            let mut entry = candidate.clone();
            let learned: Option<Option<String>> = models.get(&entry.ag_model_id).cloned();
            let learned_name: Option<String> = learned.clone().flatten();
            let fallback = if matches!(learned, Some(None)) {
                None
            } else {
                AG_MODEL_IDS
                    .iter()
                    .find(|(id, _)| *id == entry.ag_model_id)
                    .map(|(_, name)| name.to_string())
            };
            let model = if entry.ag_model_quality == 4 {
                entry.model.clone()
            } else if let Some(name) = &learned_name {
                name.clone()
            } else if let Some(name) = &fallback {
                name.clone()
            } else if !entry.model.is_empty() {
                entry.model.clone()
            } else if entry.ag_model_id > 0 {
                format!("antigravity-model-{}", entry.ag_model_id)
            } else {
                "antigravity-unknown".to_string()
            };
            entry.model = model;
            entry.ag_model_quality = if entry.ag_model_quality == 4 {
                4
            } else if learned_name.is_some() {
                3
            } else if fallback.is_some() {
                2
            } else {
                entry.ag_model_quality
            };
            let index = groups.len();
            groups.push(AgGroup {
                entry: entry.clone(),
                parent: index,
                size: 1,
                owner: index,
                file_index,
            });
            for key in entry.ag_keys.clone() {
                if let Some(&existing) = identities.get(&key) {
                    ag_merge(&mut groups, index, existing);
                }
                identities.insert(key, index);
            }
        }
    }
    let mut out = Vec::new();
    for (index, group) in groups.iter().enumerate() {
        if group.parent == index {
            let mut entry = group.entry.clone();
            let rate = antigravity_rate_model(&entry.model);
            entry.rate_model = if rate != entry.model { rate } else { String::new() };
            entry.ag_model_id = 0;
            entry.ag_model_quality = 0;
            entry.ag_timestamp_quality = 0;
            entry.ag_keys = Vec::new();
            out.push(entry);
        }
    }
    out
}

#[derive(Clone, Serialize, Deserialize)]
struct AgCachedDb {
    fingerprint: String,
    candidates: Vec<Entry>,
    models: BTreeMap<i64, Option<String>>,
}

#[derive(Serialize, Deserialize)]
struct AgCacheFile {
    version: u32,
    databases: BTreeMap<String, AgCachedDb>,
}

const AG_CACHE_VERSION: u32 = 1;
const AG_CACHE_FILE: &str = "usage-antigravity-cache-v1.json";

fn ag_load_cache(dir: &Path) -> AgCacheFile {
    let text = fs::read_to_string(dir.join(AG_CACHE_FILE)).unwrap_or_default();
    match serde_json::from_str::<AgCacheFile>(&text) {
        Ok(cache) if cache.version == AG_CACHE_VERSION => cache,
        _ => AgCacheFile {
            version: AG_CACHE_VERSION,
            databases: BTreeMap::new(),
        },
    }
}

fn ag_save_cache(dir: &Path, cache: &AgCacheFile) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(text) = serde_json::to_string(cache) else {
        return;
    };
    let tmp = dir.join(format!("{AG_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(AG_CACHE_FILE));
    }
}

/// statDatabases fingerprint: size:mtime:ctime for the DB and its WAL.
fn ag_fingerprint(path: &Path) -> Option<(String, i64)> {
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    let meta = fs::metadata(path).ok()?;
    #[cfg(unix)]
    let (mtime_ms, ctime) = (
        meta.modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0),
        meta.ctime(),
    );
    #[cfg(not(unix))]
    let (mtime_ms, ctime) = (0i64, 0i64);
    let main = format!("{}:{}:{}", meta.len(), mtime_ms, ctime);
    let wal = match fs::metadata(format!("{}-wal", path.display())) {
        Ok(wal_meta) => {
            #[cfg(unix)]
            {
                let wal_mtime = wal_meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);
                format!(
                    "{}:{}:{}",
                    wal_meta.len(),
                    wal_mtime,
                    wal_meta.ctime()
                )
            }
            #[cfg(not(unix))]
            {
                format!("{}:0:0", wal_meta.len())
            }
        }
        Err(_) => "-".to_string(),
    };
    Some((format!("{main}/{wal}"), mtime_ms))
}

fn antigravity_roots(request: &ScanRequest) -> Vec<PathBuf> {
    let home = PathBuf::from(&request.home);
    let configured: Vec<String> = request
        .dirs
        .antigravity_data
        .as_ref()
        .map(|raw| {
            raw.split(',')
                .map(|part| part.trim().to_string())
                .filter(|part| !part.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let defaults: Vec<PathBuf> = if configured.is_empty() {
        [
            home.join(".gemini").join("antigravity"),
            home.join(".gemini").join("antigravity-cli"),
            home.join(".gemini").join("antigravity-ide"),
            home.join(".gemini").join("antigravity-backup"),
            home.join(".config").join("antigravity"),
        ]
        .to_vec()
    } else {
        configured
            .iter()
            .map(|root| {
                if let Some(stripped) = root.strip_prefix('~') {
                    let tail = stripped.strip_prefix('/').unwrap_or(stripped);
                    home.join(tail)
                } else {
                    PathBuf::from(root)
                }
            })
            .collect()
    };
    let mut roots: Vec<PathBuf> = Vec::new();
    for root in defaults {
        let resolved = fs::canonicalize(&root).unwrap_or(root);
        if !roots.contains(&resolved) {
            roots.push(resolved);
        }
    }
    roots
}

fn scan_antigravity(request: &ScanRequest, start_ms: i64) -> (Vec<Entry>, i64) {
    let mut cache = match &request.cache_dir {
        Some(dir) => ag_load_cache(dir),
        None => AgCacheFile {
            version: AG_CACHE_VERSION,
            databases: BTreeMap::new(),
        },
    };
    let mut visited: HashSet<String> = HashSet::new();
    let mut scanned_count: i64 = 0;
    let mut per_database: Vec<(Vec<Entry>, BTreeMap<i64, Option<String>>)> = Vec::new();
    for root in antigravity_roots(request) {
        let nested = root.join("conversations");
        let conversation_dir = if nested.is_dir() { nested } else { root };
        let mut files = walk_files(&conversation_dir, "db", start_ms, None);
        files.sort();
        for path in files {
            let key = path.to_string_lossy().into_owned();
            if !visited.insert(key.clone()) {
                continue;
            }
            let Some((fingerprint, mtime_ms)) = ag_fingerprint(&path) else {
                cache.databases.remove(&key);
                continue;
            };
            scanned_count += 1;
            if let Some(hit) = cache.databases.get(&key) {
                if hit.fingerprint == fingerprint {
                    per_database.push((hit.candidates.clone(), hit.models.clone()));
                    continue;
                }
            }
            let session_id = path
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
                .unwrap_or_default();
            match read_antigravity_database(&path, &session_id, mtime_ms) {
                Some((candidates, models)) => {
                    cache.databases.insert(
                        key,
                        AgCachedDb {
                            fingerprint,
                            candidates: candidates.clone(),
                            models: models.clone(),
                        },
                    );
                    per_database.push((candidates, models));
                }
                None => {
                    cache.databases.remove(&key);
                }
            }
        }
    }
    cache.databases.retain(|key, _| visited.contains(key));
    if let Some(dir) = &request.cache_dir {
        ag_save_cache(dir, &cache);
    }
    (resolve_antigravity_candidates(&per_database), scanned_count)
}
// ---------------------------------------------------------------------------
// Cursor account usage scan (source provider-cursor accountUsage):
// billed events from the Cursor dashboard API. Adaptations: the API
// key arrives with the scan request (the source reads its credential
// store; NSH keeps instance env client-side) and HTTP runs through
// curl. Cache semantics simplified to one cached window per account
// (60s freshness TTL, 1h refetch overlap merged by dedupe key).
// ---------------------------------------------------------------------------

const CURSOR_API_ENDPOINT: &str = "https://api2.cursor.sh";
const CURSOR_ACCOUNT_TTL_MS: i64 = 60 * 1000;
const CURSOR_REFETCH_OVERLAP_MS: i64 = 60 * 60 * 1000;
const CURSOR_CACHE_FILE: &str = "usage-cursor-account-cache-v2.json";
const CURSOR_CACHE_VERSION: u32 = 2;

#[derive(Clone, Serialize, Deserialize)]
struct CursorCacheFile {
    version: u32,
    account_key: String,
    api_key_hash: String,
    fetched_at_ms: i64,
    since_ms: i64,
    #[serde(default)]
    until_ms: i64,
    records: Vec<Entry>,
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    let digest = sha2::Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// cursorRateModel: strip cursor- prefix and one effort/fast suffix;
/// grok models price under the xai prefix.
fn cursor_rate_model(model: &str) -> String {
    let mut base = model.strip_prefix("cursor-").unwrap_or(model);
    if let Some(stripped) = base.strip_suffix("-fast") {
        base = stripped;
    }
    for effort in ["minimal", "medium", "xhigh", "high", "none", "low", "max"] {
        if let Some(stripped) = base.strip_suffix(&format!("-{effort}")) {
            base = stripped;
            break;
        }
    }
    if let Some(stripped) = base.strip_suffix("-thinking") {
        base = stripped;
    }
    if base.starts_with("grok-") {
        format!("xai/{base}")
    } else {
        base.to_string()
    }
}

fn canonical_cursor_json(value: &Value) -> String {
    match value {
        Value::Array(items) => {
            let inner: Vec<String> = items.iter().map(canonical_cursor_json).collect();
            format!("[{}]", inner.join(","))
        }
        Value::Object(map) => {
            let inner: Vec<String> = map
                .iter()
                .map(|(k, v)| {
                    format!(
                        "{}:{}",
                        serde_json::to_string(k).unwrap_or_default(),
                        canonical_cursor_json(v)
                    )
                })
                .collect();
            format!("{{{}}}", inner.join(","))
        }
        other => other.to_string(),
    }
}

fn cursor_boundary_overlap(previous: &[String], current: &[String]) -> usize {
    let empty = String::new();
    let mut sequence: Vec<&str> = current.iter().map(String::as_str).collect();
    sequence.push(empty.as_str());
    sequence.extend(previous.iter().map(String::as_str));
    let mut lengths = vec![0usize; sequence.len()];
    for index in 1..sequence.len() {
        let mut length = lengths[index - 1];
        while length > 0 && sequence[index] != sequence[length] {
            length = lengths[length - 1];
        }
        if sequence[index] == sequence[length] {
            length += 1;
        }
        lengths[index] = length;
    }
    lengths.last().copied().unwrap_or(0)
}

fn base64url_decode(text: &str) -> Option<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    let mut acc: u32 = 0;
    let mut nbits = 0u32;
    for byte in text.bytes() {
        let value: u32 = match byte {
            b'A'..=b'Z' => (byte - b'A') as u32,
            b'a'..=b'z' => (byte - b'a' + 26) as u32,
            b'0'..=b'9' => (byte - b'0' + 52) as u32,
            b'-' => 62,
            b'_' => 63,
            b'=' => break,
            _ => return None,
        };
        acc = (acc << 6) | value;
        nbits += 6;
        if nbits >= 8 {
            nbits -= 8;
            out.push((acc >> nbits) as u8);
        }
    }
    Some(out)
}

/// POST JSON via curl; returns (http status, parsed body when 2xx).
fn http_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .new_agent()
}

/// POST JSON via ureq; returns (http status, parsed body when 2xx).
fn cursor_post(url: &str, bearer: &str, body: &Value) -> Option<(i64, Option<Value>)> {
    let result = http_agent()
        .post(url)
        .header("Authorization", format!("Bearer {bearer}"))
        .header("Content-Type", "application/json")
        .header("connect-protocol-version", "1")
        .send(body.to_string());
    match result {
        Ok(mut response) => {
            let status = response.status().as_u16() as i64;
            Some((
                status,
                response
                    .body_mut()
                    .read_to_string()
                    .ok()
                    .and_then(|text| serde_json::from_str(&text).ok()),
            ))
        }
        Err(ureq::Error::StatusCode(code)) => Some((code as i64, None)),
        Err(_) => None,
    }
}

pub(crate) fn cursor_safe_int(value: Option<&Value>) -> Option<i64> {
    let value = value?;
    if let Some(n) = value.as_i64() {
        return Some(n);
    }
    let f = value.as_f64()?;
    if f.is_finite() && f.fract() == 0.0 && f.abs() < 9.0e15 {
        Some(f as i64)
    } else {
        None
    }
}

fn cursor_object<'a>(value: Option<&'a Value>) -> &'a Map<String, Value> {
    static EMPTY: std::sync::OnceLock<Map<String, Value>> = std::sync::OnceLock::new();
    match value {
        Some(Value::Object(map)) => map,
        _ => EMPTY.get_or_init(Map::new),
    }
}

fn fetch_cursor_records(
    api_key: &str,
    since_ms: i64,
    now_ms: i64,
) -> Option<(String, Vec<Entry>)> {
    let (status, exchanged) = cursor_post(
        &format!("{}/auth/exchange_user_api_key", cursor_api_endpoint()),
        api_key,
        &json!({}),
    )?;
    if status == 401 || status == 403 {
        return None;
    }
    let access_token = exchanged?.get("accessToken")?.as_str()?.to_string();
    let payload_segment = access_token.split('.').nth(1)?;
    let payload_bytes = base64url_decode(payload_segment)?;
    let payload: Value = serde_json::from_slice(&payload_bytes).ok()?;
    let subject = payload.get("sub")?.as_str()?.to_string();
    if subject.is_empty() {
        return None;
    }
    let account_key = sha256_hex(subject.as_bytes());
    let membership = |method: &str| -> Option<Value> {
        let (status, body) = cursor_post(
            &format!("{}/aiserver.v1.DashboardService/{method}", cursor_api_endpoint()),
            &access_token,
            &json!({}),
        )?;
        if !(200..300).contains(&status) {
            return None;
        }
        let body = body?;
        let obj = body.as_object()?;
        if obj.contains_key("error") || obj.contains_key("message") || obj.contains_key("code") {
            return None;
        }
        Some(body)
    };
    let teams_body = membership("GetTeams")?;
    let mut team_ids: Vec<i64> = Vec::new();
    if let Some(teams) = teams_body.get("teams").and_then(Value::as_array) {
        for team in teams {
            let id = cursor_safe_int(team.get("id"))?;
            if id <= 0 {
                return None;
            }
            if !team_ids.contains(&id) {
                team_ids.push(id);
            }
        }
    }
    let me_body = membership("GetMe")?;
    let user_id = cursor_safe_int(me_body.get("userId"))?;
    if user_id <= 0 {
        return None;
    }
    let mut occurrences: HashMap<String, i64> = HashMap::new();
    let mut all_records: Vec<Entry> = Vec::new();
    let mut scopes: Vec<Option<i64>> = vec![None];
    scopes.extend(team_ids.iter().map(|id| Some(*id)));
    for scope in scopes {
        let records = cursor_read_scope(
            &access_token,
            scope,
            user_id,
            since_ms,
            now_ms,
            &account_key,
            &mut occurrences,
        )?;
        all_records.extend(records);
    }
    Some((account_key, all_records))
}

fn cursor_read_scope(
    access_token: &str,
    team_id: Option<i64>,
    user_id: i64,
    since_ms: i64,
    now_ms: i64,
    account_key: &str,
    occurrences: &mut HashMap<String, i64>,
) -> Option<Vec<Entry>> {
    const PAGE_SIZE: i64 = 1000;
    let mut total: Option<i64> = None;
    let mut previous_events: Vec<Value> = Vec::new();
    let mut normalized: Vec<Option<Entry>> = Vec::new();
    let mut pages: Vec<(usize, usize, usize)> = Vec::new();
    let mut page: i64 = 1;
    loop {
        let limit = match total {
            None => 1000i64,
            Some(t) => ((t + PAGE_SIZE - 1) / PAGE_SIZE) * 2 + 1,
        };
        if page > limit {
            return None;
        }
        let mut body = json!({
            "page": page,
            "pageSize": PAGE_SIZE,
            "startDate": since_ms.to_string(),
            "endDate": now_ms.to_string(),
        });
        if let Some(team) = team_id {
            body["teamId"] = json!(team);
            body["userId"] = json!(user_id);
        }
        let (status, parsed) = cursor_post(
            &format!("{}/aiserver.v1.DashboardService/GetFilteredUsageEvents", cursor_api_endpoint()),
            access_token,
            &body,
        )?;
        if status == 401 || status == 403 || !(200..300).contains(&status) {
            return None;
        }
        let body_value = parsed?;
        let obj = body_value.as_object()?;
        if obj.contains_key("error") || obj.contains_key("message") || obj.contains_key("code") {
            return None;
        }
        let keys_empty = obj.is_empty();
        let count: Option<i64> = if keys_empty {
            Some(0)
        } else if let Some(raw) = obj.get("totalUsageEventsCount") {
            let n = cursor_safe_int(Some(raw))?;
            if n < 0 || total.is_some_and(|t| t != n) {
                return None;
            }
            Some(n)
        } else {
            None
        };
        if obj.keys().len() == 1 && obj.contains_key("totalUsageEventsCount") {
            // count-only page: zero events
            if let Some(n) = count {
                total = Some(n);
            }
            pages.push((normalized.len(), normalized.len(), 0));
            break;
        }
        let events: Vec<Value> = match obj.get("usageEventsDisplay") {
            Some(Value::Array(items)) => {
                if items.len() as i64 > PAGE_SIZE {
                    return None;
                }
                items.clone()
            }
            _ => {
                if keys_empty {
                    Vec::new()
                } else {
                    return None;
                }
            }
        };
        if let Some(n) = count {
            total = Some(n);
        }
        let first_timestamp = events.first().and_then(|e| e.get("timestamp"));
        let may_overlap = match first_timestamp {
            None => false,
            Some(Value::String(_)) | Some(Value::Number(_)) => previous_events
                .iter()
                .any(|e| e.get("timestamp") == first_timestamp),
            Some(_) => true,
        };
        let overlap = if may_overlap {
            let prev_canon: Vec<String> = previous_events.iter().map(canonical_cursor_json).collect();
            let cur_canon: Vec<String> = events.iter().map(canonical_cursor_json).collect();
            cursor_boundary_overlap(&prev_canon, &cur_canon)
        } else {
            0
        };
        previous_events = events.clone();
        let start = normalized.len();
        for raw in &events {
            let usage_opt = raw.get("tokenUsage");
            if usage_opt.is_none() || usage_opt == Some(&Value::Null) {
                normalized.push(None);
                continue;
            }
            let usage = cursor_object(usage_opt);
            for key in ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "totalCents"] {
                if let Some(v) = usage.get(key) {
                    let valid = v
                        .as_f64()
                        .is_some_and(|n| n.is_finite() && n >= 0.0);
                    if !valid {
                        return None;
                    }
                }
            }
            let timestamp_ms: i64 = match raw.get("timestamp") {
                Some(Value::String(text)) if !text.trim().is_empty() => {
                    text.trim().parse::<f64>().ok().filter(|n| n.is_finite())? as i64
                }
                Some(Value::Number(n)) => {
                    let f = n.as_f64()?;
                    if !f.is_finite() {
                        return None;
                    }
                    f as i64
                }
                _ => return None,
            };
            let model = raw.get("model").and_then(Value::as_str).unwrap_or("");
            if model.is_empty() {
                return None;
            }
            if timestamp_ms < since_ms || timestamp_ms > now_ms {
                normalized.push(None);
                continue;
            }
            let totals_obj = json!({
                "uncachedInputTokens": token_count(usage.get("inputTokens")),
                "cachedInputTokens": token_count(usage.get("cacheReadTokens")),
                "cacheCreationTokens": token_count(usage.get("cacheWriteTokens")),
                "outputTokens": token_count(usage.get("outputTokens")),
                "reasoningTokens": 0,
            });
            let reported = usage
                .get("totalCents")
                .and_then(Value::as_f64)
                .map(|cents| cents / 100.0);
            let session_id = raw
                .get("conversationId")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let mut identity = Vec::new();
            if let Some(team) = team_id {
                identity.push(json!(team));
            }
            identity.push(json!(timestamp_ms));
            identity.push(json!(model));
            identity.push(json!(session_id));
            identity.push(totals_obj);
            identity.push(json!(reported));
            let key_hash = sha256_hex(Value::Array(identity).to_string().as_bytes());
            normalized.push(Some(Entry {
                ts: timestamp_ms,
                provider: "cursor".to_string(),
                model: model.to_string(),
                rate_model: cursor_rate_model(model),
                session: session_id,
                dedupe: key_hash,
                input: token_count(usage.get("inputTokens")),
                cached: token_count(usage.get("cacheReadTokens")),
                cache_write: token_count(usage.get("cacheWriteTokens")),
                output: token_count(usage.get("outputTokens")),
                reported_cost: reported,
                speed: "standard".to_string(),
                ..Default::default()
            }));
        }
        pages.push((start, normalized.len(), overlap));
        if (events.len() as i64) < PAGE_SIZE {
            break;
        }
        page += 1;
    }
    let raw_count = normalized.len() as i64;
    if let Some(t) = total {
        if raw_count < t {
            return None;
        }
    }
    let mut removals_remaining: i64 = total.map(|t| raw_count - t).unwrap_or(0);
    let mut records: Vec<Entry> = Vec::new();
    for (start, end, overlap) in pages {
        let removal = removals_remaining.min(overlap as i64).max(0);
        removals_remaining -= removal;
        for index in start..end {
            let record = normalized[index].take();
            if (index as i64) < start as i64 + removal {
                continue;
            }
            let Some(mut record) = record else {
                continue;
            };
            let occurrence = occurrences.entry(record.dedupe.clone()).or_insert(0);
            let occ = *occurrence;
            *occurrence += 1;
            record.dedupe = format!("cursor-account:{account_key}:{}:{occ}", record.dedupe);
            records.push(record);
        }
    }
    if removals_remaining != 0 {
        return None;
    }
    Some(records)
}

/// Endpoint override seam for tests (source: HttpClient layer
/// injection; NSH equivalent): unset in production.
fn cursor_api_endpoint() -> String {
    std::env::var("T1CODE_NSH_CURSOR_API_ENDPOINT")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| CURSOR_API_ENDPOINT.to_string())
}

/// Multi-account cursor cache (source accountCache.ts): one file keyed
/// by credential hash, string-interned tuple records. A malformed
/// account is dropped whole. Legacy single-account NSH files decode
/// into a one-entry map for continuity.
fn encode_cursor_account_caches(
    caches: &BTreeMap<String, CursorCacheFile>,
) -> String {
    let mut strings: Vec<String> = Vec::new();
    let mut indexes: HashMap<String, usize> = HashMap::new();
    let intern = |value: &str, strings: &mut Vec<String>, indexes: &mut HashMap<String, usize>| -> usize {
        if let Some(index) = indexes.get(value) {
            return *index;
        }
        let index = strings.len();
        strings.push(value.to_string());
        indexes.insert(value.to_string(), index);
        index
    };
    let mut accounts = Map::new();
    for (credential_key, cache) in caches {
        let records: Vec<Value> = cache
            .records
            .iter()
            .map(|record| {
                json!([
                    record.ts,
                    intern(&record.model, &mut strings, &mut indexes),
                    intern(&record.session, &mut strings, &mut indexes),
                    record.input,
                    record.cached,
                    record.cache_write,
                    record.output,
                    record.reported_cost,
                    if record.dedupe.is_empty() { Value::Null } else { json!(record.dedupe) },
                ])
            })
            .collect();
        accounts.insert(
            credential_key.clone(),
            json!({
                "accountKey": cache.account_key,
                "sinceMs": cache.since_ms,
                "untilMs": cache.until_ms,
                "fetchedAtMs": cache.fetched_at_ms,
                "records": records,
            }),
        );
    }
    json!({
        "version": CURSOR_CACHE_VERSION,
        "strings": strings,
        "accounts": Value::Object(accounts),
    })
    .to_string()
}

fn decode_cursor_account_caches(text: &str) -> BTreeMap<String, CursorCacheFile> {
    let mut out: BTreeMap<String, CursorCacheFile> = BTreeMap::new();
    let Ok(root) = serde_json::from_str::<Value>(text) else {
        return out;
    };
    // Legacy single-account shape (pre multi-account port).
    if root.get("account_key").is_some() && root.get("api_key_hash").is_some() {
        if let Ok(legacy) = serde_json::from_value::<CursorCacheFile>(root.clone()) {
            if legacy.version == CURSOR_CACHE_VERSION {
                out.insert(legacy.api_key_hash.clone(), legacy);
            }
        }
        return out;
    }
    if root.get("version").and_then(Value::as_i64) != Some(CURSOR_CACHE_VERSION as i64) {
        return out;
    }
    let strings: Vec<String> = match root.get("strings") {
        Some(Value::Array(items))
            if items.iter().all(|item| item.is_string()) =>
        {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        }
        _ => return out,
    };
    let Some(accounts) = root.get("accounts").and_then(Value::as_object) else {
        return out;
    };
    for (credential_key, raw) in accounts {
        let Some(account) = raw.as_object() else {
            continue;
        };
        let (Some(account_key), Some(since_ms), Some(until_ms), Some(fetched_at_ms), Some(records)) = (
            account.get("accountKey").and_then(Value::as_str),
            account.get("sinceMs").and_then(Value::as_i64),
            account.get("untilMs").and_then(Value::as_i64),
            account.get("fetchedAtMs").and_then(Value::as_i64),
            account.get("records").and_then(Value::as_array),
        ) else {
            continue;
        };
        let mut decoded: Vec<Entry> = Vec::new();
        let mut valid = true;
        for row in records {
            let Some(tuple) = row.as_array() else {
                valid = false;
                break;
            };
            if tuple.len() != 9 {
                valid = false;
                break;
            }
            let model = tuple[1].as_u64().and_then(|i| strings.get(i as usize));
            let session = tuple[2].as_u64().and_then(|i| strings.get(i as usize));
            let (Some(ts), Some(model_idx), Some(session_idx)) =
                (tuple[0].as_i64(), tuple[1].as_u64(), tuple[2].as_u64())
            else {
                valid = false;
                break;
            };
            let (Some(model), Some(session)) = (model, session) else {
                valid = false;
                break;
            };
            let _ = (model_idx, session_idx);
            let num = |index: usize| tuple[index].as_i64();
            let (Some(input), Some(cached), Some(cache_write), Some(output)) =
                (num(3), num(4), num(5), num(6))
            else {
                valid = false;
                break;
            };
            let cost = tuple[7].as_f64().filter(|n| n.is_finite());
            if !tuple[7].is_null() && cost.is_none() {
                valid = false;
                break;
            }
            let dedupe = match &tuple[8] {
                Value::Null => String::new(),
                Value::String(s) => s.clone(),
                _ => {
                    valid = false;
                    break;
                }
            };
            decoded.push(Entry {
                ts,
                provider: "cursor".to_string(),
                model: model.clone(),
                rate_model: cursor_rate_model(model),
                session: session.clone(),
                dedupe,
                input,
                cached,
                cache_write,
                output,
                reported_cost: cost,
                speed: "standard".to_string(),
                ..Default::default()
            });
        }
        if !valid {
            continue;
        }
        out.insert(
            credential_key.clone(),
            CursorCacheFile {
                version: CURSOR_CACHE_VERSION,
                account_key: account_key.to_string(),
                api_key_hash: credential_key.clone(),
                fetched_at_ms,
                since_ms,
                until_ms,
                records: decoded,
            },
        );
    }
    out
}

fn load_cursor_caches(dir: Option<&Path>) -> BTreeMap<String, CursorCacheFile> {
    let Some(dir) = dir else {
        return BTreeMap::new();
    };
    match fs::read_to_string(dir.join(CURSOR_CACHE_FILE)) {
        Ok(text) => decode_cursor_account_caches(&text),
        Err(_) => BTreeMap::new(),
    }
}

fn save_cursor_caches(dir: &Path, caches: &BTreeMap<String, CursorCacheFile>) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let text = encode_cursor_account_caches(caches);
    let tmp = dir.join(format!("{CURSOR_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(CURSOR_CACHE_FILE));
    }
}
struct CursorFetchRange {
    since_ms: i64,
    until_ms: i64,
}

const CURSOR_MIN_FETCH_SPAN_MS: i64 = 60 * 1000;

/// cursorFetchRange: the next range to read, at most max_span wide
/// unless it only tops up a complete cache.
fn cursor_fetch_range(
    cache: Option<&CursorCacheFile>,
    retention_start_ms: i64,
    now_ms: i64,
    max_span_ms: i64,
) -> CursorFetchRange {
    let Some(cache) = cache else {
        return CursorFetchRange {
            since_ms: now_ms.saturating_sub(max_span_ms).max(retention_start_ms),
            until_ms: now_ms,
        };
    };
    if cache.until_ms - CURSOR_REFETCH_OVERLAP_MS < retention_start_ms {
        return CursorFetchRange {
            since_ms: now_ms.saturating_sub(max_span_ms).max(retention_start_ms),
            until_ms: now_ms,
        };
    }
    if cache.until_ms < now_ms || cache.since_ms <= retention_start_ms {
        let since_ms = cache.until_ms
            - CURSOR_REFETCH_OVERLAP_MS.min(max_span_ms / 2);
        return CursorFetchRange {
            since_ms,
            until_ms: now_ms.min(since_ms.saturating_add(max_span_ms)),
        };
    }
    CursorFetchRange {
        since_ms: (cache.since_ms - max_span_ms).max(retention_start_ms),
        until_ms: cache.since_ms,
    }
}

/// mergeCursorFetch: fold a fetched range into the cached window.
fn merge_cursor_fetch(
    cache: Option<&CursorCacheFile>,
    account_key: &str,
    api_key_hash: &str,
    range: &CursorFetchRange,
    fetched: Vec<Entry>,
    now_ms: i64,
    retention_start_ms: i64,
) -> CursorCacheFile {
    let base = cache.filter(|c| range.since_ms <= c.until_ms && range.until_ms >= c.since_ms);
    let older = base.is_some_and(|c| range.until_ms <= c.since_ms);
    let previous: Vec<Entry> = base.map(|c| c.records.clone()).unwrap_or_default();
    let in_range = |r: &Entry| r.ts >= range.since_ms && r.ts <= range.until_ms;
    let added: Vec<Entry> = fetched.into_iter().filter(|r| in_range(r)).collect();
    let mut replaced_keys: HashSet<String> = HashSet::new();
    let mut pruned = false;
    for record in &previous {
        if in_range(record) {
            replaced_keys.insert(record.dedupe.clone());
        } else if record.ts < retention_start_ms {
            pruned = true;
        }
    }
    let changed = base.is_none()
        || base.is_some_and(|c| c.since_ms > retention_start_ms)
        || pruned
        || replaced_keys.len() != added.len()
        || added.iter().any(|r| !replaced_keys.contains(&r.dedupe));
    let records = if changed {
        let mut kept: Vec<Entry> = previous
            .into_iter()
            .filter(|r| !in_range(r) && r.ts >= retention_start_ms)
            .collect();
        if older {
            let mut out = added;
            out.extend(kept);
            out
        } else {
            kept.extend(added);
            kept
        }
    } else {
        previous
    };
    CursorCacheFile {
        version: CURSOR_CACHE_VERSION,
        account_key: account_key.to_string(),
        api_key_hash: api_key_hash.to_string(),
        fetched_at_ms: now_ms,
        since_ms: retention_start_ms.max(
            base.map(|c| c.since_ms)
                .unwrap_or(range.since_ms)
                .min(range.since_ms),
        ),
        until_ms: if older {
            base.map(|c| c.until_ms).unwrap_or(range.until_ms)
        } else {
            range.until_ms
        },
        records,
    }
}

static CURSOR_FAILURES: std::sync::Mutex<Option<HashMap<String, i64>>> =
    std::sync::Mutex::new(None);
static CURSOR_SPANS: std::sync::Mutex<Option<HashMap<String, i64>>> =
    std::sync::Mutex::new(None);
static CHECKED_UNLISTED: std::sync::Mutex<Option<HashSet<String>>> =
    std::sync::Mutex::new(None);

fn push_cursor_key(keys: &mut Vec<String>, value: &str) {
    let value = value.trim();
    if !value.is_empty() && !keys.iter().any(|existing| existing == value) {
        keys.push(value.to_string());
    }
}

/// Credential precedence (source CursorUsageAccounts.scan): configured
/// instance env keys first (in instance order), then the request
/// field, then the process env; deduped.
fn resolve_cursor_api_keys(request: &ScanRequest) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    if let Some(dir) = &request.cache_dir {
        if let Some(parent) = dir.parent() {
            if let Ok(text) = fs::read_to_string(parent.join("storage.json")) {
                if let Ok(root) = serde_json::from_str::<Value>(&text) {
                    if let Some(raw) = root.get("t1code-nsh.provider-instances.v1") {
                        let instances: Option<Value> = match raw {
                            Value::String(s) => serde_json::from_str(s).ok(),
                            other => Some(other.clone()),
                        };
                        if let Some(Value::Array(instances)) = instances {
                            for inst in &instances {
                                if inst.get("driver").and_then(Value::as_str) != Some("cursor") {
                                    continue;
                                }
                                if let Some(env) = inst.get("env").and_then(Value::as_array) {
                                    for entry in env {
                                        if entry.get("name").and_then(Value::as_str)
                                            == Some("CURSOR_API_KEY")
                                        {
                                            let value = entry
                                                .get("value")
                                                .and_then(Value::as_str)
                                                .unwrap_or("");
                                            push_cursor_key(&mut keys, value);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    push_cursor_key(&mut keys, &request.cursor_api_key);
    if let Ok(env_key) = std::env::var("CURSOR_API_KEY") {
        push_cursor_key(&mut keys, &env_key);
    }
    keys
}

/// Remote key precedence (source: instance env merged over the
/// environment's process env): configured keys first, then the
/// remote shell env key, deduped.
fn pick_remote_cursor_keys(configured: &[String], shell_key: &str) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    for key in configured {
        push_cursor_key(&mut keys, key);
    }
    push_cursor_key(&mut keys, shell_key);
    keys
}

#[allow(clippy::too_many_arguments)]
fn scan_cursor_accounts(
    _request: &ScanRequest,
    api_keys: &[String],
    start_ms: i64,
    now: i64,
    caches: &mut BTreeMap<String, CursorCacheFile>,
) -> (Vec<Entry>, bool) {
    let mut out: Vec<Entry> = Vec::new();
    let mut dirty = false;
    let mut seen: HashSet<String> = HashSet::new();
    for api_key in api_keys {
        if api_key.trim().is_empty() || !seen.insert(api_key.clone()) {
            continue;
        }
        let credential_key = sha256_hex(api_key.as_bytes());
        let mut cache = caches.get(&credential_key).cloned();
        let filtered = |cache: &CursorCacheFile| -> Vec<Entry> {
            cache
                .records
                .iter()
                .filter(|r| r.ts >= start_ms)
                .cloned()
                .collect()
        };
        if let Some(c) = &cache {
            if now - c.fetched_at_ms < CURSOR_ACCOUNT_TTL_MS {
                out.extend(filtered(c));
                continue;
            }
        }
        {
            let failures = CURSOR_FAILURES
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            if let Some(map) = &*failures {
                if let Some(at) = map.get(&credential_key) {
                    if now - *at < CURSOR_ACCOUNT_TTL_MS {
                        if let Some(c) = &cache {
                            out.extend(filtered(c));
                        }
                        continue;
                    }
                }
            }
        }
        let mut span = {
            let spans = CURSOR_SPANS
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            spans
                .as_ref()
                .and_then(|map| map.get(&credential_key).copied())
                .unwrap_or(i64::MAX)
        };
        let mut widening = true;
        let mut widened = false;
        let mut checked_account = false;
        for _ in 0..64 {
            let range = cursor_fetch_range(cache.as_ref(), start_ms, now, span);
            match fetch_cursor_records(api_key, range.since_ms, range.until_ms) {
                Some((account_key, records)) => {
                    if !checked_account {
                        checked_account = true;
                        if let Some(c) = &cache {
                            if c.account_key != account_key {
                                cache = None;
                                caches.remove(&credential_key);
                                dirty = true;
                                continue;
                            }
                        }
                    }
                    let merged = merge_cursor_fetch(
                        cache.as_ref(),
                        &account_key,
                        &credential_key,
                        &range,
                        records,
                        now,
                        start_ms,
                    );
                    caches.insert(credential_key.clone(), merged.clone());
                    dirty = true;
                    {
                        let mut failures = CURSOR_FAILURES
                            .lock()
                            .unwrap_or_else(|poison| poison.into_inner());
                        if let Some(map) = failures.as_mut() {
                            map.remove(&credential_key);
                        }
                    }
                    let done = merged.since_ms <= start_ms && merged.until_ms >= now;
                    cache = Some(merged);
                    if done {
                        break;
                    }
                    widened = widening && span != i64::MAX;
                    if widened {
                        span = span.saturating_mul(2);
                        let mut spans = CURSOR_SPANS
                            .lock()
                            .unwrap_or_else(|poison| poison.into_inner());
                        spans
                            .get_or_insert_with(HashMap::new)
                            .insert(credential_key.clone(), span);
                    }
                }
                None => {
                    let new_span =
                        ((range.until_ms - range.since_ms) / 2).max(CURSOR_MIN_FETCH_SPAN_MS);
                    {
                        let mut spans = CURSOR_SPANS
                            .lock()
                            .unwrap_or_else(|poison| poison.into_inner());
                        spans
                            .get_or_insert_with(HashMap::new)
                            .insert(credential_key.clone(), new_span);
                    }
                    span = new_span;
                    if widened {
                        widened = false;
                        widening = false;
                        continue;
                    }
                    let mut failures = CURSOR_FAILURES
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner());
                    let map = failures.get_or_insert_with(HashMap::new);
                    map.insert(credential_key.clone(), now);
                    break;
                }
            }
        }
        if let Some(c) = &cache {
            out.extend(filtered(c));
        }
    }
    (out, dirty)
}

fn scan_cursor(request: &ScanRequest, start_ms: i64, now: i64) -> Vec<Entry> {
    let keys = resolve_cursor_api_keys(request);
    if keys.is_empty() {
        return Vec::new();
    }
    let mut caches = load_cursor_caches(request.cache_dir.as_deref());
    let (entries, dirty) = scan_cursor_accounts(request, &keys, start_ms, now, &mut caches);
    if dirty {
        if let Some(dir) = &request.cache_dir {
            save_cursor_caches(dir, &caches);
        }
    }
    entries
}
// ---------------------------------------------------------------------------
// Summary disk cache, Codex tier ledger, unlisted-model rate refresh
// ---------------------------------------------------------------------------

/// Python broker executed on SSH environments by the server
/// (scan_remote): aggregates legacy transcript shapes remotely;
/// the server prices and contracts the result. Ported from the
/// former client broker (usageScan.ts) with per-bucket sessions.
const REMOTE_BROKER_PY: &str = r##"import glob, json, os, sqlite3, sys, time
from datetime import datetime, timezone

def num(x):
    if isinstance(x, bool):
        return 0
    if isinstance(x, (int, float)):
        return int(x)
    return 0

def model_of(obj):
    m = obj.get("modelID") or obj.get("model")
    if isinstance(m, dict):
        mid = m.get("id") or ""
        return str(mid)
    if isinstance(m, str):
        return m.split("/")[-1]
    return "unknown"

def parse_ts(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(v)
    if isinstance(v, str):
        s = v.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return int(dt.timestamp() * 1000)
        except Exception:
            return 0
    return 0

def main():
    req = json.loads(sys.stdin.readline() or "{}")
    days = int(req.get("days") or 1)
    home = req.get("home") or os.path.expanduser("~")
    dirs = req.get("dirs") or {}
    now_ms = int(time.time() * 1000)
    start_ms = now_ms - days * 86400000
    hourly = days == 1

    def bucket_ms(ts):
        lt = time.localtime(ts / 1000.0)
        if hourly:
            return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, lt.tm_hour, 0, 0, 0, 0, -1)) * 1000)
        return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1)) * 1000)

    agg = {}
    sessions = {}
    scanned = {}
    cursor_reported = {}
    def count_file(provider):
        scanned[provider] = scanned.get(provider, 0) + 1

    def add(ts, provider, model, session, uncached, cached, cache_write, out):
        if ts < start_ms or ts > now_ms:
            return
        if session:
            sessions.setdefault(provider, set()).add(session)
        if not (uncached or cached or cache_write or out):
            return
        key = (provider, model or "unknown", bucket_ms(ts))
        cur = agg.get(key)
        if cur is None:
            cur = [0, 0, 0, 0, 0, set()]
            agg[key] = cur
        cur[0] += max(0, int(uncached))
        cur[1] += max(0, int(cached))
        cur[2] += max(0, int(cache_write))
        cur[3] += max(0, int(out))
        cur[4] += 1
        if session:
            cur[5].add(session)

    def read_lines(path):
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    yield line
        except OSError:
            return

    def recent_file(path):
        try:
            return os.path.getmtime(path) * 1000 >= start_ms
        except OSError:
            return False

    # Codex: ~/.codex/sessions/**/rollout-*.jsonl (cumulative token_count)
    codex_home = dirs.get("codexHome") or os.path.join(home, ".codex")
    for path in glob.glob(os.path.join(codex_home, "sessions", "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        count_file("codex")
        model = "unknown"
        session = os.path.basename(path)
        prev = None
        for line in read_lines(path):
            if "token_count" not in line and "turn_context" not in line and "session_meta" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            p = obj.get("payload") or {}
            if obj.get("type") == "session_meta":
                if p.get("id"):
                    session = str(p["id"])
                if p.get("model"):
                    model = str(p["model"])
                continue
            if obj.get("type") == "turn_context":
                if p.get("model"):
                    model = str(p["model"])
                continue
            if p.get("type") == "token_count":
                tot = (p.get("info") or {}).get("total_token_usage") or {}
                cur = (num(tot.get("input_tokens")), num(tot.get("cached_input_tokens")), num(tot.get("output_tokens")))
                if prev is None:
                    delta = cur
                else:
                    delta = tuple(cur[i] - prev[i] if cur[i] >= prev[i] else cur[i] for i in range(3))
                prev = cur
                add(parse_ts(obj.get("timestamp")), "codex", model, session, delta[0] - delta[1], delta[1], 0, delta[2])

    # Claude: ~/.claude/projects/**/*.jsonl (per-message usage)
    claude_home = dirs.get("claudeDir") or os.path.join(home, ".claude")
    for path in glob.glob(os.path.join(claude_home, "projects", "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        count_file("claude")
        for line in read_lines(path):
            if '"usage"' not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            msg = obj.get("message") or {}
            usage = msg.get("usage") or {}
            if not usage:
                continue
            add(
                parse_ts(obj.get("timestamp")),
                "claude",
                str(msg.get("model") or "unknown"),
                str(obj.get("sessionId") or ""),
                num(usage.get("input_tokens")),
                num(usage.get("cache_read_input_tokens")),
                num(usage.get("cache_creation_input_tokens")),
                num(usage.get("output_tokens")),
            )

    # Pi: ~/.pi/agent/sessions/**/*.jsonl
    pi_dir = dirs.get("piDir") or os.path.join(home, ".pi", "agent", "sessions")
    for path in glob.glob(os.path.join(pi_dir, "**", "*.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        count_file("pi")
        session = os.path.basename(path)
        for line in read_lines(path):
            if "usage" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            t = obj.get("type")
            if t == "session" and obj.get("id"):
                session = str(obj["id"])
                continue
            usage = None
            model = "unknown"
            if t == "message":
                m = obj.get("message") or {}
                if m.get("role") != "assistant":
                    continue
                usage = m.get("usage") or {}
                model = str(m.get("responseModel") or m.get("model") or "unknown")
            elif t in ("usage", "compaction", "branch_summary"):
                usage = obj.get("usage") or {}
                model = str(obj.get("model") or "unknown")
            if not usage:
                continue
            add(
                parse_ts(obj.get("timestamp")),
                "pi",
                model,
                session,
                num(usage.get("input")),
                num(usage.get("cacheRead")),
                num(usage.get("cacheWrite")),
                num(usage.get("output")),
            )

    # OpenCode legacy storage/message/**/*.json (one message per file)
    oc_data = dirs.get("opencodeData") or os.path.join(home, ".local", "share", "opencode")
    for path in glob.glob(os.path.join(oc_data, "storage", "message", "**", "*.json"), recursive=True):
        if not recent_file(path):
            continue
        count_file("opencode")
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                obj = json.load(fh)
        except Exception:
            continue
        if obj.get("role") not in (None, "assistant"):
            continue
        tokens = obj.get("tokens") or {}
        cache = tokens.get("cache") or {}
        tm = obj.get("time") or {}
        add(
            num(tm.get("created")),
            "opencode",
            model_of(obj),
            str(obj.get("sessionID") or ""),
            num(tokens.get("input")),
            num(cache.get("read")),
            num(cache.get("write")),
            num(tokens.get("output")),
        )

    # OpenCode DBs: <data>/opencode.db (+ modern variants)
    seen_msg = set()
    for dbpath in sorted(glob.glob(os.path.join(oc_data, "opencode*.db"))):
        count_file("opencode")
        try:
            conn = sqlite3.connect("file:" + dbpath + "?mode=ro", uri=True, timeout=2)
        except Exception:
            continue
        try:
            tables = set(r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'"))
            for table in ("message", "session_message"):
                if table not in tables:
                    continue
                cols = set(r[1] for r in conn.execute("PRAGMA table_info(" + table + ")"))
                tscol = "time_created" if "time_created" in cols else None
                where = "WHERE time_created >= " + str(start_ms) if tscol else ""
                selcols = "data, id" + (", session_id" if "session_id" in cols else "") + (", time_created" if tscol else "")
                q = "SELECT " + selcols + " FROM " + table + " " + where
                try:
                    rows = conn.execute(q).fetchall()
                except Exception:
                    continue
                for row in rows:
                    raw = row[0]
                    mid = row[1]
                    if mid in seen_msg:
                        continue
                    seen_msg.add(mid)
                    row_session = row[2] if len(row) > 2 else None
                    try:
                        obj = json.loads(raw) if isinstance(raw, str) else raw
                    except Exception:
                        continue
                    if not isinstance(obj, dict):
                        continue
                    if obj.get("role") not in (None, "assistant"):
                        continue
                    tokens = obj.get("tokens") or {}
                    cache = tokens.get("cache") or {}
                    tm = obj.get("time") or {}
                    ts = row[-1] if tscol and isinstance(row[-1], (int, float)) else num(tm.get("created"))
                    add(
                        int(ts),
                        "opencode",
                        model_of(obj),
                        str(row_session or obj.get("sessionID") or obj.get("sessionId") or ""),
                        num(tokens.get("input")),
                        num(cache.get("read")),
                        num(cache.get("write")),
                        num(tokens.get("output")),
                    )
        except Exception:
            pass
        finally:
            conn.close()

    # Muse: ~/.muse/sessions/**/session.jsonl (model_completed events)
    muse_home = dirs.get("museHome") or os.path.join(home, ".muse")
    for path in glob.glob(os.path.join(muse_home, "sessions", "**", "session.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        count_file("muse")
        for line in read_lines(path):
            if "model_completed" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            if obj.get("schema_version") != 1 or obj.get("record_type") != "event" or obj.get("payload_type") != "runtime.session":
                continue
            if obj.get("payload_schema_version") not in (1, 3):
                continue
            payload = obj.get("payload") or {}
            event = payload.get("event") or {}
            if event.get("kind") not in ("model_completed", "automated_review_completed"):
                continue
            stream = obj.get("stream") or {}
            if stream.get("kind") != "session":
                continue
            session = str(stream.get("id") or obj.get("id") or "")
            model_raw = event.get("model")
            if isinstance(model_raw, str):
                model = model_raw
            elif isinstance(model_raw, dict):
                model = str(model_raw.get("model_id") or "")
            else:
                model = ""
            if not model:
                continue
            usage = event.get("usage") or {}
            inp = num(usage.get("input_tokens"))
            cached = min(num(usage.get("cache_read_tokens") or usage.get("cached_input_tokens") or usage.get("cached_tokens")), inp)
            cache_write = min(num(usage.get("cache_write_tokens")), inp - cached)
            recorded = obj.get("recorded_at")
            ts = int(recorded) // 1000 if isinstance(recorded, (int, float)) else 0
            add(ts, "muse", model, session, inp - cached - cache_write, cached, cache_write, num(usage.get("output_tokens")))

    # Grok: ~/.grok/sessions/**/updates.jsonl (turn_completed usage)
    grok_home = dirs.get("grokHome") or os.path.join(home, ".grok")
    for path in glob.glob(os.path.join(grok_home, "sessions", "**", "updates.jsonl"), recursive=True):
        if not recent_file(path):
            continue
        count_file("grok")
        for line in read_lines(path):
            if "turn_completed" not in line:
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            params = obj.get("params") or {}
            update = params.get("update") or {}
            if update.get("sessionUpdate") != "turn_completed":
                continue
            usage = update.get("usage") or {}
            def gtots(u):
                return (num(u.get("inputTokens")), num(u.get("outputTokens")), num(u.get("cachedReadTokens")), num(u.get("cacheCreationTokens")))
            def gticks(u):
                v = u.get("costUsdTicks") if isinstance(u, dict) else None
                return v / 1e10 if isinstance(v, (int, float)) and v >= 0 else None
            def gtotal(t):
                inp, out_t, cached, cw = t
                return max(0, inp - cached - cw) + cached + cw + out_t
            meta = params.get("_meta") or {}
            ts = meta.get("agentTimestampMs")
            if not isinstance(ts, (int, float)):
                raw_ts = obj.get("timestamp")
                if isinstance(raw_ts, (int, float)):
                    ts = int(raw_ts) if raw_ts > 1e12 else int(raw_ts * 1000)
                else:
                    continue
            session = str(params.get("sessionId") or "")
            top_cost = gticks(usage)
            model_entries = []
            model_usage = usage.get("modelUsage") or {}
            if isinstance(model_usage, dict):
                for mname, mu in model_usage.items():
                    if mname and isinstance(mu, dict):
                        model_entries.append((str(mname), gtots(mu), gticks(mu)))
            used_ticked = sum(c for _n, _t, c in model_entries if c is not None)
            denom = sum(gtotal(t) for _n, t, c in model_entries if c is None)
            remaining = max(0.0, top_cost - used_ticked) if top_cost is not None else None
            def gadd(model_name, totals, ticks):
                inp, out_t, cached, cw = totals
                add(int(ts), "grok", model_name, session, max(0, inp - cached - cw), cached, cw, out_t)
                reported = ticks
                if reported is None and remaining is not None and denom > 0:
                    reported = remaining * (gtotal(totals) / denom)
                if reported:
                    k = ("grok", model_name, bucket_ms(int(ts)))
                    cursor_reported[k] = cursor_reported.get(k, 0.0) + reported
            if model_entries:
                for mname, totals, ticks in model_entries:
                    gadd(mname, totals, ticks)
            else:
                gadd("grok", gtots(usage), top_cost)

    ag_root = dirs.get("antigravityData") or os.path.join(home, ".gemini", "antigravity")
    ag_conv = os.path.join(ag_root, "conversations")
    ag_dir = ag_conv if os.path.isdir(ag_conv) else ag_root
    providers = {}
    for (provider, model, bucket), vals in agg.items():
        entry = providers.setdefault(provider, {"sessions": len(sessions.get(provider, set())), "buckets": []})
        entry["buckets"].append({
            "bucketMs": bucket,
            "model": model,
            "input": vals[0],
            "cachedInput": vals[1],
            "cacheWrite": vals[2],
            "output": vals[3],
            "records": vals[4],
            "sessions": sorted(vals[5]),
            "reportedCost": cursor_reported.get((provider, model, bucket)),
        })
    roots = {"codex": codex_home, "claude": claude_home, "pi": pi_dir, "opencode": oc_data, "muse": muse_home, "grok": grok_home, "antigravity": ag_root, "cursor": os.path.join(home, ".cursor")}
    volumes = {}
    for k, v in roots.items():
        try:
            st = os.stat(v); volumes[k] = str(st.st_dev) + ":" + str(st.st_ino)
        except OSError:
            volumes[k] = ""
    print(json.dumps({"startMs": start_ms, "nowMs": now_ms, "hourly": hourly, "providers": providers, "home": home, "roots": roots, "volumes": volumes, "scannedFiles": scanned}))

main()
"##;

// ---------------------------------------------------------------------------
// Contract window helpers (packages/contracts usage.ts, UsageService.ts)
// ---------------------------------------------------------------------------

pub const USAGE_CONTRACT_VERSION: u64 = 6;

const OVERRIDES_FILE: &str = "usage-overrides.json";

/// User price overrides persisted server-side (per-million rates in the
/// client's ModelRates shape); the scan merges them under any
/// request-supplied overrides.
pub fn load_persisted_overrides(dir: Option<&Path>) -> BTreeMap<String, ModelRates> {
    let mut out = BTreeMap::new();
    let Some(dir) = dir else {
        return out;
    };
    let Ok(text) = fs::read_to_string(dir.join(OVERRIDES_FILE)) else {
        return out;
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return out;
    };
    let root = value.get("overrides").unwrap_or(&value);
    let Some(map) = root.as_object() else {
        return out;
    };
    for (model, raw) in map {
        if let Ok(rates) = serde_json::from_value::<ModelRates>(raw.clone()) {
            out.insert(model.clone(), rates);
        }
    }
    out
}

pub fn save_persisted_overrides(dir: &Path, overrides: &BTreeMap<String, ModelRates>) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let mut map = Map::new();
    for (model, rates) in overrides {
        map.insert(
            model.clone(),
            json!({
                "input": rates.input,
                "output": rates.output,
                "cacheRead": rates.cache_read,
                "cacheWrite": rates.cache_write,
            }),
        );
    }
    let text = json!({ "overrides": Value::Object(map) }).to_string();
    let tmp = dir.join(format!("{OVERRIDES_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(OVERRIDES_FILE));
    }
}

fn fixed_offset_for(tz: &str) -> Option<chrono::FixedOffset> {
    let tz = tz.trim();
    if tz == "UTC" || tz == "Etc/UTC" || tz == "Z" {
        return chrono::FixedOffset::east_opt(0);
    }
    let rest = tz.strip_prefix("UTC")?;
    let (sign, digits) = if let Some(d) = rest.strip_prefix('+') {
        (1i32, d)
    } else if let Some(d) = rest.strip_prefix('-') {
        (-1i32, d)
    } else {
        return None;
    };
    let clean: String = digits.chars().filter(|c| *c != ':').collect();
    if clean.len() != 4 && clean.len() != 6 {
        return None;
    }
    let hours: i32 = clean[0..2].parse().ok()?;
    let minutes: i32 = clean[2..4].parse().ok()?;
    chrono::FixedOffset::east_opt(sign * (hours * 3600 + minutes * 60))
}

fn zoned_day(
    ts_ms: i64,
    offset: Option<chrono::FixedOffset>,
) -> (String, String) {
    let utc = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ts_ms).unwrap_or_default();
    let rendered = match offset {
        Some(off) => utc.with_timezone(&off).format("%Y-%m-%dT%H:%M:%S%.3f%:z").to_string(),
        None => utc
            .with_timezone(&Local)
            .format("%Y-%m-%dT%H:%M:%S%.3f%:z")
            .to_string(),
    };
    let day = rendered[..10].to_string();
    let hour_iso = utc.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
    (day, hour_iso)
}

fn day_of(ts_ms: i64, offset: Option<chrono::FixedOffset>) -> String {
    zoned_day(ts_ms, offset).0
}

fn host_id() -> String {
    if let Ok(name) = std::process::Command::new("hostname").output() {
        let text = String::from_utf8_lossy(&name.stdout).trim().to_string();
        if !text.is_empty() {
            return text;
        }
    }
    std::env::var("HOSTNAME").unwrap_or_else(|_| "local".to_string())
}

fn volume_id_of(path: &Path) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if let Ok(meta) = fs::metadata(path) {
            return format!("{}:{}", meta.dev(), meta.ino());
        }
    }
    let _ = path;
    String::new()
}

fn window_key(
    request: &ScanRequest,
    start_ms: i64,
    now_ms: i64,
    since_day: &str,
    until_day: &str,
    time_zone: &str,
    hourly: bool,
) -> String {
    let filter = request
        .model_filter
        .as_ref()
        .map(|value| value.to_string())
        .unwrap_or_default();
    let _ = (start_ms, now_ms);
    let ssh_key = request
        .ssh
        .as_ref()
        .map(|ssh| ssh.target.clone())
        .unwrap_or_default();
    let instances_key = match &request.instances {
        Some(instances) => instances
            .iter()
            .map(|inst| {
                format!(
                    "{}:{}:{}:{}",
                    inst.instance_id,
                    inst.provider,
                    inst.enabled,
                    inst.usage_access.as_deref().unwrap_or("")
                )
            })
            .collect::<Vec<_>>()
            .join(","),
        None => String::new(),
    };
    format!(
        "{since_day}|{until_day}|{time_zone}|{}|{}|{}|{filter}|{ssh_key}|{instances_key}",
        if hourly { "hour" } else { "day" },
        request.since_time.as_deref().unwrap_or(""),
        request.until_time.as_deref().unwrap_or(""),
    )
}

fn mark_summary_refreshing(result: &mut Value) {
    if let Some(sources) = result.get_mut("sources").and_then(Value::as_array_mut) {
        for source in sources.iter_mut() {
            source["refreshing"] = json!(true);
        }
    }
}

fn model_filter_keeps(entry: &Entry, filter: Option<&Value>) -> bool {
    let Some(filter) = filter else {
        return true;
    };
    let matches = |list: &Value| -> bool {
        let Some(items) = list.as_array() else {
            return false;
        };
        items.iter().any(|item| {
            let model = item.get("model").and_then(Value::as_str).unwrap_or("");
            if model != entry.model {
                return false;
            }
            match item.get("provider").and_then(Value::as_str) {
                None => true,
                Some(provider) => provider == entry.provider,
            }
        })
    };
    if let Some(include) = filter.get("include") {
        if !matches(include) {
            return false;
        }
    }
    if let Some(exclude) = filter.get("exclude") {
        if matches(exclude) {
            return false;
        }
    }
    true
}

fn base64url(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[(n >> 6) as usize & 63] as char);
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[n as usize & 63] as char);
        }
    }
    out
}

/// Content digest of the bucket payload (source
/// computeUsageSummaryRevision: sha256 of the JSON payload, base64url).
fn summary_revision(
    time_zone: &str,
    since_day: &str,
    until_day: &str,
    hourly: bool,
    request: &ScanRequest,
    buckets: &Value,
) -> String {
    use sha2::Digest;
    let payload = json!([
        USAGE_CONTRACT_VERSION,
        time_zone,
        since_day,
        until_day,
        if hourly { "hour" } else { "day" },
        request.since_time,
        request.until_time,
        request.model_filter,
        buckets,
    ]);
    let digest = sha2::Sha256::digest(payload.to_string().as_bytes());
    base64url(&digest)
}
#[derive(Serialize, Deserialize)]
struct SummaryCache {
    start_ms: i64,
    hourly: bool,
    scanned_at_ms: i64,
    #[serde(default)]
    window_key: String,
    result: Value,
}

const SUMMARY_CACHE_FILE: &str = "usage-summary-cache-v1.json";

fn load_summary_cache(dir: &Path) -> Option<SummaryCache> {
    let text = fs::read_to_string(dir.join(SUMMARY_CACHE_FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

fn save_summary_cache(dir: &Path, start_ms: i64, hourly: bool, scanned_at_ms: i64, window_key: &str, result: &Value) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let payload = SummaryCache {
        start_ms,
        hourly,
        scanned_at_ms,
        window_key: window_key.to_string(),
        result: result.clone(),
    };
    let Ok(text) = serde_json::to_string(&payload) else {
        return;
    };
    let tmp = dir.join(format!("{SUMMARY_CACHE_FILE}.tmp-{}", std::process::id()));
    if fs::write(&tmp, text).is_ok() {
        let _ = fs::rename(&tmp, dir.join(SUMMARY_CACHE_FILE));
    }
}

/// Codex tiers recorded server-side at turn/started into the tier
/// SQLite table (sessionId = Codex native thread id). Duplicate turn
/// ids with differing rows are ambiguous and never resolve, mirroring
/// the source's by-turn ambiguity rule.
fn load_codex_tier_ledger(
    cache_dir: Option<&Path>,
) -> HashMap<String, Option<(String, String, String)>> {
    crate::codex_tier::load_resolved(cache_dir)
}

fn resolve_codex_tiers(
    entries: &mut [Entry],
    ledger: &HashMap<String, Option<(String, String, String)>>,
) {
    for entry in entries.iter_mut() {
        if entry.unresolved_tier_turn.is_empty() {
            continue;
        }
        if let Some(Some((session, model, tier))) = ledger.get(&entry.unresolved_tier_turn) {
            if *session == entry.session && *model == entry.model {
                entry.speed = tier.clone();
                entry.unresolved_tier_turn.clear();
            }
        }
    }
}

fn pricing_info_of(state: &RatesState) -> PricingInfo {
    PricingInfo {
        status: state.status.clone(),
        fetched_at_ms: state.fetched_at_ms,
        known_models: state.table.len(),
    }
}

fn ensure_rates_force(cache_dir: Option<&Path>) -> (RateTable, PricingInfo) {
    let mut guard = RATES_STATE.lock().unwrap_or_else(|poison| poison.into_inner());
    if guard.is_none() {
        *guard = Some(RatesState {
            table: BTreeMap::new(),
            fetched_at_ms: None,
            last_failed_ms: None,
            status: "unavailable".to_string(),
            refreshing: false,
        });
    }
    let state = guard.as_mut().unwrap();
    let now = now_ms();
    let failed_recently = state
        .last_failed_ms
        .is_some_and(|failed| now - failed < RATES_REFRESH_FLOOR_MS);
    if !failed_recently {
        fetch_and_save_rates(cache_dir, state);
    }
    (state.table.clone(), pricing_info_of(state))
}

fn is_unlisted_model(table: &RateTable, model: &str) -> bool {
    let normalized = normalize_rate_key(model);
    let bare = bare_model_name(strip_variant_suffix(&normalized));
    !bare.is_empty()
        && !UNPRICEABLE_MODELS.contains(&bare)
        && lookup_rate(table, model).is_none()
}

fn checked_unlisted_contains(model: &str) -> bool {
    let guard = CHECKED_UNLISTED
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    guard.as_ref().is_some_and(|set| set.contains(model))
}

fn mark_checked_unlisted(models: &[String]) {
    let mut guard = CHECKED_UNLISTED
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let set = guard.get_or_insert_with(HashSet::new);
    for model in models {
        set.insert(model.clone());
    }
}

#[cfg(test)]
fn reset_rates_state_for_tests() {
    *RATES_STATE.lock().unwrap_or_else(|poison| poison.into_inner()) = None;
}

// ---------------------------------------------------------------------------
// Scan assembly
// ---------------------------------------------------------------------------

struct ScanWindow {
    now: i64,
    start_ms: i64,
    hourly: bool,
    offset: Option<chrono::FixedOffset>,
    time_zone: String,
    since_day: String,
    until_day: String,
    cache_key: String,
}

fn compute_window(request: &ScanRequest) -> ScanWindow {
    let now = request.until_ms_override.unwrap_or_else(now_ms);
    let days = request.days.max(1);
    let hourly = request.resolution.as_deref() == Some("hour")
        || (request.resolution.is_none() && days == 1);
    let start_ms = request
        .start_ms_override
        .unwrap_or(now - days * 86_400_000);
    let offset = request.time_zone.as_deref().and_then(fixed_offset_for);
    let tz_name = request.time_zone.clone().unwrap_or_else(|| {
        chrono::Local::now()
            .offset()
            .local_minus_utc()
            .to_string()
    });
    let time_zone = if request.time_zone.is_some() || offset.is_some() {
        tz_name
    } else {
        chrono::Local::now().format("%z").to_string()
    };
    let since_day = request
        .since_day
        .clone()
        .unwrap_or_else(|| day_of(start_ms, offset));
    let until_day = request
        .until_day
        .clone()
        .unwrap_or_else(|| day_of(now, offset));
    let cache_key = window_key(request, start_ms, now, &since_day, &until_day, &time_zone, hourly);
    ScanWindow {
        now,
        start_ms,
        hourly,
        offset,
        time_zone,
        since_day,
        until_day,
        cache_key,
    }
}

/// Exact-window summary cache serve (source UsageService): only the
/// identical input key hits; provisional marks sources refreshing.
fn cached_summary_response(
    cache_dir: Option<&Path>,
    cache_key: &str,
    request: &ScanRequest,
    now: i64,
) -> Option<Value> {
    let dir = cache_dir?;
    let cached = load_summary_cache(dir)?;
    if cached.window_key != cache_key {
        return None;
    }
    let cached_revision = cached
        .result
        .get("revision")
        .and_then(Value::as_str)
        .map(str::to_string);
    if let (Some(want), Some(have)) = (&request.if_revision, &cached_revision) {
        if want == have {
            let mut stripped = cached.result.clone();
            stripped["buckets"] = json!([]);
            stripped["notModified"] = json!(true);
            return Some(stripped);
        }
    }
    let fresh = request
        .max_stale_ms
        .is_some_and(|max_stale| now - cached.scanned_at_ms <= max_stale);
    if !request.await_refresh && (request.provisional || request.from_memory || fresh) {
        let mut served = cached.result.clone();
        served["scanDurationMs"] = json!(0);
        if request.provisional || request.from_memory {
            mark_summary_refreshing(&mut served);
        }
        return Some(served);
    }
    None
}

const USAGE_PROVIDER_DRIVERS: [(&str, &str); 8] = [
    ("claude", "claudeAgent"),
    ("codex", "codex"),
    ("grok", "grok"),
    ("cursor", "cursor"),
    ("opencode", "opencode"),
    ("antigravity", "antigravity"),
    ("pi", "pi"),
    ("muse", "muse"),
];

/// Instance access gate (source usageInstances + accessRequests):
/// enabled instances that were never asked (usageAccess null) are not
/// scanned and are listed as pending access requests; denied ones are
/// skipped silently; providers with no enabled instance fall back to
/// the default instance (unasked). None instances = allow everything.
fn usage_access_blocked(
    request: &ScanRequest,
    source_roots: &BTreeMap<String, PathBuf>,
) -> (HashSet<String>, Vec<Value>) {
    let mut blocked: HashSet<String> = HashSet::new();
    let mut requests: Vec<Value> = Vec::new();
    let Some(instances) = &request.instances else {
        return (blocked, requests);
    };
    for (provider, driver) in USAGE_PROVIDER_DRIVERS {
        let enabled: Vec<&UsageInstanceRef> = instances
            .iter()
            .filter(|inst| inst.provider == provider && inst.enabled)
            .collect();
        if enabled
            .iter()
            .any(|inst| inst.usage_access.as_deref() == Some("allowed"))
        {
            continue;
        }
        blocked.insert(provider.to_string());
        let paths: Vec<Value> = if provider == "cursor" {
            Vec::new()
        } else {
            source_roots
                .get(provider)
                .map(|root| vec![json!(root.to_string_lossy())])
                .unwrap_or_default()
        };
        if enabled.is_empty() {
            requests.push(json!({
                "instanceId": driver,
                "driver": driver,
                "provider": provider,
                "paths": paths,
            }));
        } else {
            for inst in enabled
                .iter()
                .filter(|inst| inst.usage_access.is_none())
            {
                requests.push(json!({
                    "instanceId": inst.instance_id,
                    "driver": inst.driver,
                    "provider": provider,
                    "paths": paths,
                }));
            }
        }
    }
    (blocked, requests)
}

struct SourceRow {
    host_id: String,
    provider: String,
    resolved_home_path: String,
    volume_id: String,
    status: String,
    scanned_files: i64,
    skipped_files: i64,
    malformed_records: i64,
    distinct_sessions: i64,
}

/// Builds the contract summary from an aggregated Scan (shared by the
/// local scan and the SSH remote scan).
#[allow(clippy::too_many_arguments)]
fn build_contract_summary(
    scan: &Scan,
    source_rows: Vec<SourceRow>,
    access_requests: Vec<Value>,
    pricing: &PricingInfo,
    start_ms: i64,
    now: i64,
    hourly: bool,
    offset: Option<chrono::FixedOffset>,
    since_day: &str,
    until_day: &str,
    time_zone: &str,
    request: &ScanRequest,
    cache_dir: Option<&Path>,
    cache_key: &str,
    scan_started: std::time::Instant,
) -> Value {
    let mut bucket_rows: Vec<(String, String, String, String, Value)> = Vec::new();
    for (name, agg) in &scan.providers {
        for ((bucket_ms, model), totals) in &agg.buckets {
            let (day, hour_iso) = zoned_day(*bucket_ms, offset);
            let hour_start = if hourly { Some(hour_iso) } else { None };
            let cost_source = if totals.records > 0 && totals.unpriced_records == totals.records {
                "unpriced"
            } else if totals.records > 0 && totals.provider_reported_records == totals.records {
                "providerReported"
            } else {
                "modelPriced"
            };
            let mut bucket = json!({
                "day": day,
                "provider": name,
                "model": model,
                "totals": {
                    "uncachedInputTokens": totals.input,
                    "cachedInputTokens": totals.cached,
                    "cacheCreationTokens": totals.cache_write,
                    "outputTokens": totals.output,
                    "reasoningTokens": totals.reasoning,
                },
                "costUsd": totals.cost_usd,
                "cacheSavingsUsd": totals.cache_savings,
                "costSource": cost_source,
                "records": totals.records,
                "unpricedRecords": totals.unpriced_records,
                "unpricedTokens": totals.unpriced_tokens,
                "sessions": totals.sessions.len(),
            });
            if let Some(hour) = hour_start {
                bucket["hourStart"] = json!(hour);
            }
            if totals.has_category {
                bucket["categoryCostUsd"] = json!({
                    "input": totals.cost_input,
                    "cacheRead": totals.cost_cache_read,
                    "cacheWrite": totals.cost_cache_write,
                    "output": totals.cost_output,
                });
            }
            if totals.fast_cost != 0.0 {
                bucket["fastCostUsd"] = json!(totals.fast_cost);
            }
            if totals.ultrafast_cost != 0.0 {
                bucket["ultrafastCostUsd"] = json!(totals.ultrafast_cost);
            }
            bucket_rows.push((
                bucket["day"].as_str().unwrap_or("").to_string(),
                bucket["hourStart"].as_str().unwrap_or("").to_string(),
                name.clone(),
                model.clone(),
                bucket,
            ));
        }
    }
    bucket_rows.sort_by(|a, b| (&a.0, &a.1, &a.2, &a.3).cmp(&(&b.0, &b.1, &b.2, &b.3)));
    let buckets = Value::Array(bucket_rows.into_iter().map(|row| row.4).collect());

    let mut sources: Vec<Value> = Vec::new();
    let mut settled = access_requests.is_empty();
    for row in &source_rows {
        if row.status == "partial" || row.status == "failed" {
            settled = false;
        }
        sources.push(json!({
            "fingerprint": {
                "hostId": row.host_id,
                "provider": row.provider,
                "resolvedHomePath": row.resolved_home_path,
                "volumeId": row.volume_id,
            },
            "status": row.status,
            "scannedFiles": row.scanned_files,
            "skippedFiles": row.skipped_files,
            "malformedRecords": row.malformed_records,
            "distinctSessions": row.distinct_sessions,
            "message": Value::Null,
        }));
    }

    let revision = summary_revision(time_zone, since_day, until_day, hourly, request, &buckets);
    let read_at = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(now)
        .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .unwrap_or_default();
    let mut result = json!({
        "contractVersion": USAGE_CONTRACT_VERSION,
        "readAt": read_at,
        "timeZone": time_zone,
        "sinceDay": since_day,
        "untilDay": until_day,
        "buckets": buckets,
        "sources": sources,
        "pricing": pricing_json(pricing),
        "scanDurationMs": scan_started.elapsed().as_millis() as i64,
        "accessRequests": access_requests,
        "revision": revision,
    });
    if let Some(filter) = &request.model_filter {
        result["modelFilter"] = filter.clone();
    }
    if settled {
        if let Some(dir) = cache_dir {
            save_summary_cache(dir, start_ms, hourly, now, cache_key, &result);
        }
    }
    if let (Some(want), Some(have)) = (
        &request.if_revision,
        result.get("revision").and_then(Value::as_str),
    ) {
        if want == have {
            result["buckets"] = json!([]);
            result["notModified"] = json!(true);
            return result;
        }
    }
    result
}


fn obj_get<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    value.as_object().and_then(|map| map.get(key))
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    obj_get(value, key).and_then(Value::as_str).map(str::to_string)
}

fn shell_quote_usage(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn run_remote_broker(ssh: &RemoteScanTarget, days: i64) -> Option<Value> {
    let mut argv: Vec<String> = vec![
        "/usr/bin/ssh".to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=no".to_string(),
    ];
    if let Some(port) = ssh.port {
        argv.push("-p".to_string());
        argv.push(port.to_string());
    }
    if let Some(identity) = &ssh.identity_file {
        if !identity.is_empty() {
            argv.push("-i".to_string());
            argv.push(identity.clone());
        }
    }
    argv.push(ssh.target.clone());
    argv.push(format!("python3 -c {}", shell_quote_usage(REMOTE_BROKER_PY)));
    let mut child = std::process::Command::new(&argv[0])
        .args(&argv[1..])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .ok()?;
    {
        use std::io::Write;
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(format!("{{\"days\":{days}}}\n").as_bytes());
        }
    }
    let output = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let last = text
        .lines()
        .rev()
        .find(|line| line.trim().starts_with('{'))?;
    serde_json::from_str::<Value>(last).ok()
}

fn ssh_base_argv(ssh: &RemoteScanTarget) -> Vec<String> {
    let mut argv: Vec<String> = vec![
        "/usr/bin/ssh".to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=no".to_string(),
    ];
    if let Some(port) = ssh.port {
        argv.push("-p".to_string());
        argv.push(port.to_string());
    }
    if let Some(identity) = &ssh.identity_file {
        if !identity.is_empty() {
            argv.push("-i".to_string());
            argv.push(identity.clone());
        }
    }
    argv.push(ssh.target.clone());
    argv
}

fn run_ssh_capture(ssh: &RemoteScanTarget, remote_cmd: &str) -> Option<Vec<u8>> {
    let mut argv = ssh_base_argv(ssh);
    argv.push(remote_cmd.to_string());
    let output = std::process::Command::new(&argv[0])
        .args(&argv[1..])
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    Some(output.stdout)
}

/// The remote machine's Cursor credential (source: the environment's
/// own server reads its process env / instance env CURSOR_API_KEY).
fn resolve_remote_cursor_key(ssh: &RemoteScanTarget) -> String {
    let script = "printf '%s' \"$CURSOR_API_KEY\"";
    let cmd = format!("zsh -lc {}", shell_quote_usage(script));
    let Some(bytes) = run_ssh_capture(ssh, &cmd) else {
        return String::new();
    };
    let text = String::from_utf8_lossy(&bytes);
    text.lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .and_then(|line| line.split_whitespace().next())
        .unwrap_or("")
        .to_string()
}

/// Remote Antigravity scan with full local parity: DB files are
/// fetched over ssh and parsed by the same protobuf reader +
/// cross-database candidate resolution as the local scan.
fn scan_remote_antigravity(
    ssh: &RemoteScanTarget,
    start_ms: i64,
    cache_dir: Option<&Path>,
) -> (Vec<Entry>, i64) {
    let roots_script = "for d in \"$HOME/.gemini/antigravity\" \"$HOME/.gemini/antigravity-cli\" \"$HOME/.gemini/antigravity-ide\" \"$HOME/.gemini/antigravity-backup\" \"$HOME/.config/antigravity\"; do [ -d \"$d\" ] && echo \"$d\"; done";
    let Some(roots_out) = run_ssh_capture(
        ssh,
        &format!("zsh -lc {}", shell_quote_usage(roots_script)),
    ) else {
        return (Vec::new(), 0);
    };
    let roots_text = String::from_utf8_lossy(&roots_out);
    let roots: Vec<String> = roots_text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect();
    if roots.is_empty() {
        return (Vec::new(), 0);
    }
    let list_py = "import os,sys\nfor root in sys.argv[1:]:\n conv=os.path.join(root,'conversations')\n d=conv if os.path.isdir(conv) else root\n for dp,_dn,fs in os.walk(d):\n  for f in fs:\n   if f.endswith('.db'):\n    p=os.path.join(dp,f)\n    try: print(int(os.path.getmtime(p)*1000),p)\n    except OSError: pass\n";
    let list_cmd = format!(
        "python3 -c {} {}",
        shell_quote_usage(list_py),
        roots
            .iter()
            .map(|root| shell_quote_usage(root))
            .collect::<Vec<_>>()
            .join(" ")
    );
    let Some(list_out) = run_ssh_capture(ssh, &list_cmd) else {
        return (Vec::new(), 0);
    };
    let list_text = String::from_utf8_lossy(&list_out);
    let mut files: Vec<(i64, String)> = Vec::new();
    for line in list_text.lines() {
        if let Some((mtime, path)) = line.split_once('\t') {
            if let Ok(mtime_ms) = mtime.trim().parse::<i64>() {
                if mtime_ms >= start_ms {
                    files.push((mtime_ms, path.to_string()));
                }
            }
        }
    }
    files.sort();
    let tmp_base = cache_dir
        .map(|dir| dir.join("remote-antigravity"))
        .unwrap_or_else(|| std::env::temp_dir().join("remote-antigravity"));
    let _ = fs::create_dir_all(&tmp_base);
    let mut scanned: i64 = 0;
    let mut per_database: Vec<(Vec<Entry>, BTreeMap<i64, Option<String>>)> = Vec::new();
    for (mtime_ms, remote_path) in &files {
        let Some(bytes) = run_ssh_capture(
            ssh,
            &format!("cat -- {}", shell_quote_usage(remote_path)),
        ) else {
            continue;
        };
        if bytes.is_empty() {
            continue;
        }
        scanned += 1;
        let tmp = tmp_base.join(format!("{}.db", sha256_hex(remote_path.as_bytes())));
        if fs::write(&tmp, &bytes).is_err() {
            continue;
        }
        let session_id = Path::new(remote_path)
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_default();
        if let Some((candidates, models)) =
            read_antigravity_database(&tmp, &session_id, *mtime_ms)
        {
            per_database.push((candidates, models));
        }
        let _ = fs::remove_file(&tmp);
    }
    (resolve_antigravity_candidates(&per_database), scanned)
}
/// SSH-environment usage scan (source: the environment's own server
/// UsageService): the server runs the broker over ssh, then prices
/// and contracts the aggregated buckets itself.
pub fn scan_remote(request: &ScanRequest) -> Value {
    let Some(ssh) = request.ssh.clone() else {
        return scan(request);
    };
    let scan_started = std::time::Instant::now();
    let win = compute_window(request);
    if let Some(served) = cached_summary_response(
        request.cache_dir.as_deref(),
        &win.cache_key,
        request,
        win.now,
    ) {
        return served;
    }
    let days = ((win.now - win.start_ms) / 86_400_000).max(1);
    // A failed broker (unreachable ssh) still allows the cursor
    // account fetch below when a key is configured client-side.
    let broker = run_remote_broker(&ssh, days).unwrap_or_else(|| {
        json!({"providers": {}, "roots": {}, "volumes": {}, "scannedFiles": {}})
    });
    let mut source_roots: BTreeMap<String, PathBuf> = BTreeMap::new();
    if let Some(roots) = obj_get(&broker, "roots").and_then(Value::as_object) {
        for (provider, root) in roots {
            if let Some(root) = root.as_str() {
                source_roots.insert(provider.clone(), PathBuf::from(root));
            }
        }
    }
    let (blocked, access_requests) = usage_access_blocked(request, &source_roots);
    let (table, pricing) = if !request.rates.is_empty() {
        let table = convert_client_rates(&request.rates, true);
        (
            table.clone(),
            PricingInfo {
                status: "cached".to_string(),
                fetched_at_ms: None,
                known_models: table.len(),
            },
        )
    } else {
        ensure_rates(request.cache_dir.as_deref())
    };
    let mut persisted_overrides = load_persisted_overrides(request.cache_dir.as_deref());
    persisted_overrides.extend(request.overrides.iter().map(|(k, v)| (k.clone(), v.clone())));
    let overrides = convert_client_rates(&persisted_overrides, false);

    let mut scan = Scan::new(win.start_ms, win.now, win.hourly);
    if let Some(providers) = obj_get(&broker, "providers").and_then(Value::as_object) {
        for (provider, data) in providers {
            if blocked.contains(provider) {
                continue;
            }
            let Some(buckets) = obj_get(data, "buckets").and_then(Value::as_array) else {
                continue;
            };
            for bucket in buckets {
                let model = str_field(bucket, "model").unwrap_or_else(|| "unknown".to_string());
                let entry = Entry {
                    ts: obj_get(bucket, "bucketMs")
                        .and_then(Value::as_i64)
                        .unwrap_or(0),
                    provider: provider.clone(),
                    model: model.clone(),
                    input: obj_get(bucket, "input").and_then(Value::as_i64).unwrap_or(0),
                    cached: obj_get(bucket, "cachedInput")
                        .and_then(Value::as_i64)
                        .unwrap_or(0),
                    cache_write: obj_get(bucket, "cacheWrite")
                        .and_then(Value::as_i64)
                        .unwrap_or(0),
                    output: obj_get(bucket, "output").and_then(Value::as_i64).unwrap_or(0),
                    model_calls: obj_get(bucket, "records").and_then(Value::as_i64).unwrap_or(1),
                    rate_model: if provider == "antigravity" {
                        antigravity_rate_model(&model)
                    } else {
                        str_field(bucket, "rateModel").unwrap_or_default()
                    },
                    reported_cost: obj_get(bucket, "reportedCost")
                        .and_then(Value::as_f64)
                        .filter(|value| value.is_finite() && *value > 0.0),
                    speed: "standard".to_string(),
                    ..Default::default()
                };
                if !model_filter_keeps(&entry, request.model_filter.as_ref()) {
                    continue;
                }
                if entry.ts < win.start_ms || entry.ts > win.now {
                    continue;
                }
                let records = entry.model_calls.max(0);
                let session_ids: Vec<String> = match obj_get(bucket, "sessions") {
                    Some(Value::Array(items)) => items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect(),
                    _ => Vec::new(),
                };
                let priced = price_entry(&entry, &table, &overrides);
                let agg = scan.providers.entry(provider.clone()).or_default();
                for session_id in &session_ids {
                    agg.sessions.insert(session_id.clone());
                }
                let totals = agg
                    .buckets
                    .entry((entry.ts, model.clone()))
                    .or_insert(BucketTotals {
                        priced: true,
                        ..Default::default()
                    });
                totals.input += entry.input.max(0);
                totals.cached += entry.cached.max(0);
                totals.cache_write += entry.cache_write.max(0);
                totals.output += entry.output.max(0);
                totals.records += records;
                for session_id in &session_ids {
                    totals.sessions.insert(session_id.clone());
                }
                match priced {
                    Some(cost) => {
                        totals.cost_input += cost.input;
                        totals.cost_cache_read += cost.cache_read;
                        totals.cost_cache_write += cost.cache_write;
                        totals.cost_output += cost.output;
                        totals.cost_usd += cost.cost_usd;
                        totals.cache_savings += cost.savings;
                        totals.has_category = true;
                        if cost.source == "providerReported" {
                            totals.provider_reported_records += records;
                        }
                    }
                    None => {
                        totals.priced = false;
                        totals.unpriced_records += records;
                        totals.unpriced_tokens += entry.input.max(0)
                            + entry.cached.max(0)
                            + entry.cache_write.max(0)
                            + entry.output.max(0);
                    }
                }
            }
        }
    }
    // Cursor runs the full local account reader with the remote
    // machine's credentials (configured instance env first, then the
    // remote shell env), sharing the multi-account disk cache.
    let mut cursor_fetched = false;
    if !blocked.contains("cursor") {
        let configured: Vec<String> = request
            .instances
            .as_ref()
            .map(|list| {
                list.iter()
                    .filter(|inst| {
                        inst.provider == "cursor"
                            && inst.enabled
                            && inst.usage_access.as_deref() == Some("allowed")
                    })
                    .filter_map(|inst| inst.cursor_api_key.clone())
                    .collect()
            })
            .unwrap_or_default();
        let shell_key = resolve_remote_cursor_key(&ssh);
        let cursor_keys = pick_remote_cursor_keys(&configured, &shell_key);
        if !cursor_keys.is_empty() {
            cursor_fetched = true;
            let mut caches = load_cursor_caches(request.cache_dir.as_deref());
            let (cursor_entries, dirty) = scan_cursor_accounts(
                request,
                &cursor_keys,
                win.start_ms,
                win.now,
                &mut caches,
            );
            if dirty {
                if let Some(dir) = &request.cache_dir {
                    save_cursor_caches(dir, &caches);
                }
            }
            for entry in &cursor_entries {
                if !model_filter_keeps(&entry, request.model_filter.as_ref()) {
                    continue;
                }
                let priced = price_entry(entry, &table, &overrides);
                scan.add_entry(entry, priced);
            }
        }
    }
    // Antigravity runs the full local protobuf reader on DBs fetched
    // over ssh (cross-database candidate resolution included).
    let mut remote_ag_scanned: i64 = 0;
    if !blocked.contains("antigravity") {
        let (ag_entries, ag_scanned) =
            scan_remote_antigravity(&ssh, win.start_ms, request.cache_dir.as_deref());
        remote_ag_scanned = ag_scanned;
        for entry in &ag_entries {
            if !model_filter_keeps(entry, request.model_filter.as_ref()) {
                continue;
            }
            let priced = price_entry(entry, &table, &overrides);
            scan.add_entry(entry, priced);
        }
    }
    if cursor_fetched && !source_roots.contains_key("cursor") {
        source_roots.insert("cursor".to_string(), PathBuf::from("~/.cursor"));
    }
    let volumes = obj_get(&broker, "volumes")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let broker_scanned = obj_get(&broker, "scannedFiles")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut source_rows: Vec<SourceRow> = Vec::new();
    for (provider, root) in &source_roots {
        if blocked.contains(provider) {
            continue;
        }
        source_rows.push(SourceRow {
            host_id: ssh.target.clone(),
            provider: provider.clone(),
            resolved_home_path: root.to_string_lossy().into_owned(),
            volume_id: volumes
                .get(provider)
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            status: "ok".to_string(),
            scanned_files: if provider == "antigravity" {
                remote_ag_scanned
            } else {
                broker_scanned
                    .get(provider)
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
            },
            skipped_files: 0,
            malformed_records: 0,
            distinct_sessions: scan
                .providers
                .get(provider)
                .map(|agg| agg.sessions.len() as i64)
                .unwrap_or(0),
        });
    }
    build_contract_summary(
        &scan,
        source_rows,
        access_requests,
        &pricing,
        win.start_ms,
        win.now,
        win.hourly,
        win.offset,
        &win.since_day,
        &win.until_day,
        &win.time_zone,
        request,
        request.cache_dir.as_deref(),
        &win.cache_key,
        scan_started,
    )
}
/// Scans every source and returns the wire shape the client aggregates,
/// priced server-side when a rate table is available.
pub fn scan(request: &ScanRequest) -> Value {
    let scan_started = std::time::Instant::now();
    let win = compute_window(request);
    let now = win.now;
    let start_ms = win.start_ms;
    let hourly = win.hourly;
    let offset = win.offset;
    let time_zone = win.time_zone.clone();
    let since_day = win.since_day.clone();
    let until_day = win.until_day.clone();
    let cache_key = win.cache_key.clone();
    let home = PathBuf::from(&request.home);
    // Exact-window summary cache (source UsageService summaryCacheKey):
    // a cached summary is served only for the identical window/filter,
    // never trimmed from a wider scan.
    if let Some(served) =
        cached_summary_response(request.cache_dir.as_deref(), &cache_key, request, now)
    {
        return served;
    }
    let mut cache = match &request.cache_dir {
        Some(dir) => load_cache(dir),
        None => ScanCache::default(),
    };
    let mut current: HashSet<String> = HashSet::new();
    let mut collected: Vec<Entry> = Vec::new();
    let mut malformed_by_provider: BTreeMap<String, i64> = BTreeMap::new();

    let mut source_roots: BTreeMap<String, PathBuf> = BTreeMap::new();
    let mut scanned_files: BTreeMap<String, i64> = BTreeMap::new();
    let mut collect_transcripts = |cache: &mut ScanCache,
                                   collected: &mut Vec<Entry>,
                                   malformed_by_provider: &mut BTreeMap<String, i64>,
                                   provider: &str,
                                   root: &Path,
                                   files: Vec<PathBuf>,
                                   compressed_of: &dyn Fn(&Path) -> bool,
                                   markers: &[&str],
                                   initial_state: Value,
                                   parse: &mut dyn FnMut(&str, &mut Value, &mut Vec<Entry>, &mut Vec<i64>)| {
        source_roots.insert(provider.to_string(), root.to_path_buf());
        *scanned_files.entry(provider.to_string()).or_default() += files.len() as i64;
        for path in files {
            current.insert(path.to_string_lossy().into_owned());
            let compressed = compressed_of(&path);
            let (committed, tail, malformed) = transcript_entries(
                cache,
                &path,
                compressed,
                markers,
                initial_state.clone(),
                parse,
            );
            *malformed_by_provider.entry(provider.to_string()).or_default() += malformed.len() as i64;
            collected.extend(committed);
            collected.extend(tail);
        }
    };

    let codex_root = request
        .dirs
        .codex_home
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"));
    collect_transcripts(
        &mut cache,
        &mut collected,
        &mut malformed_by_provider,
        "codex",
        &codex_root,
        walk_files(&codex_root.join("sessions"), "jsonl", start_ms, None),
        &|path| path.to_string_lossy().ends_with(".zst"),
        &[
            "\"token_count\"",
            "\"token_usage_record\"",
            "\"turn_context\"",
            "\"thread_settings_applied\"",
            "\"session_meta\"",
        ],
        initial_codex_state(),
        &mut parse_codex_line,
    );

    let claude_root = request
        .dirs
        .claude_dir
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".claude"));
    collect_transcripts(
        &mut cache,
        &mut collected,
        &mut malformed_by_provider,
        "claude",
        &claude_root,
        walk_files(&claude_root.join("projects"), "jsonl", start_ms, None),
        &|path| path.to_string_lossy().ends_with(".zst"),
        &["\"usage\""],
        Value::Null,
        &mut |line: &str, _state: &mut Value, out: &mut Vec<Entry>, _m: &mut Vec<i64>| {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                out.extend(parse_claude_value(&value));
            }
        },
    );

    let pi_root = request
        .dirs
        .pi_dir
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".pi").join("agent").join("sessions"));
    collect_transcripts(
        &mut cache,
        &mut collected,
        &mut malformed_by_provider,
        "pi",
        &pi_root,
        walk_files(&pi_root, "jsonl", start_ms, None),
        &|path| path.to_string_lossy().ends_with(".zst"),
        &["\"usage\"", "\"session\""],
        json!({"sessionId": ""}),
        &mut |line: &str, state: &mut Value, out: &mut Vec<Entry>, _m: &mut Vec<i64>| {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                out.extend(parse_pi_value(&value, state));
            }
        },
    );

    let muse_root = request
        .dirs
        .muse_home
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".muse"));
    collect_transcripts(
        &mut cache,
        &mut collected,
        &mut malformed_by_provider,
        "muse",
        &muse_root,
        walk_files(&muse_root.join("sessions"), "jsonl", start_ms, Some("session.jsonl")),
        &|path| path.to_string_lossy().ends_with(".zst"),
        &["\"model_completed\"", "\"automated_review_completed\""],
        Value::Null,
        &mut |line: &str, _state: &mut Value, out: &mut Vec<Entry>, _m: &mut Vec<i64>| {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                out.extend(parse_muse_value(&value));
            }
        },
    );

    let grok_root = request
        .dirs
        .grok_home
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".grok"));
    collect_transcripts(
        &mut cache,
        &mut collected,
        &mut malformed_by_provider,
        "grok",
        &grok_root,
        walk_files(&grok_root.join("sessions"), "jsonl", start_ms, Some("updates.jsonl")),
        &|path| path.to_string_lossy().ends_with(".zst"),
        &["\"turn_completed\""],
        Value::Null,
        &mut |line: &str, _state: &mut Value, out: &mut Vec<Entry>, _m: &mut Vec<i64>| {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                out.extend(parse_grok_value(&value));
            }
        },
    );

    let (antigravity_entries, antigravity_scanned) = scan_antigravity(request, start_ms);
    *scanned_files.entry("antigravity".to_string()).or_default() += antigravity_scanned;
    collected.extend(antigravity_entries);

    let cursor_entries = scan_cursor(request, start_ms, now);
    let antigravity_present = collected.iter().any(|e| e.provider == "antigravity");
    let cursor_present = !cursor_entries.is_empty();
    collected.extend(cursor_entries);

    let opencode_root = request
        .dirs
        .opencode_data
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local").join("share").join("opencode"));
    source_roots.insert("opencode".to_string(), opencode_root.clone());
    let storage_files = walk_files(&opencode_root.join("storage").join("message"), "json", start_ms, None);
    *scanned_files.entry("opencode".to_string()).or_default() += storage_files.len() as i64;
    for path in storage_files {
        current.insert(path.to_string_lossy().into_owned());
        let fp = fingerprint(&path);
        let entries = snapshot_entries(&mut cache, &path, fp, parse_opencode_storage_file);
        collected.extend(entries);
    }
    ensure_oc_row_cache(request.cache_dir.as_deref());
    let db_paths = opencode_database_paths(&home, &request.dirs);
    *scanned_files.entry("opencode".to_string()).or_default() += db_paths.len() as i64;
    for path in db_paths {
        current.insert(path.to_string_lossy().into_owned());
        // Superseded whole-DB snapshots from older caches must not be
        // retained as deleted-file history alongside row-cache reads.
        cache.files.remove(&path.to_string_lossy().into_owned());
        let entries = parse_opencode_database_file(&path, start_ms);
        collected.extend(entries);
    }
    flush_oc_row_cache(request.cache_dir.as_deref());
    // Entries for files no longer present still count (deleted
    // transcripts keep their history, as in the source).
    let retained: Vec<Entry> = cache
        .files
        .iter()
        .filter(|(key, _)| !current.contains(key.as_str()))
        .flat_map(|(key, file)| {
            let provider = file
                .entries
                .first()
                .or_else(|| file.tail_entries.first())
                .map(|e| e.provider.clone())
                .unwrap_or_default();
            let _ = key;
            file.entries
                .iter()
                .cloned()
                .chain(file.tail_entries.iter().cloned())
                .collect::<Vec<_>>()
                .into_iter()
                .map(move |e| (e, provider.clone()))
        })
        .map(|(e, _)| e)
        .collect();
    // Retained malformed counts ride along per provider below via cache.
    for (key, file) in cache.files.iter() {
        if !current.contains(key.as_str()) {
            if let Some(first) = file.entries.first().or_else(|| file.tail_entries.first()) {
                *malformed_by_provider.entry(first.provider.clone()).or_default() += file.malformed.len() as i64;
            }
        }
    }
    collected.extend(retained);
    if let Some(dir) = &request.cache_dir {
        save_cache(dir, &cache);
    }

    let merged = dedupe_merge(collected);
    let (mut table, mut pricing) = if !request.rates.is_empty() {
        let table = convert_client_rates(&request.rates, true);
        (
            table.clone(),
            PricingInfo {
                status: "cached".to_string(),
                fetched_at_ms: None,
                known_models: table.len(),
            },
        )
    } else {
        ensure_rates(request.cache_dir.as_deref())
    };
    let mut persisted_overrides = load_persisted_overrides(request.cache_dir.as_deref());
    persisted_overrides.extend(request.overrides.iter().map(|(k, v)| (k.clone(), v.clone())));
    let overrides = convert_client_rates(&persisted_overrides, false);
    let antigravity_root = request
        .dirs
        .antigravity_data
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".gemini").join("antigravity"));
    if antigravity_present {
        source_roots.insert("antigravity".to_string(), antigravity_root);
    }
    if cursor_present {
        source_roots.insert(
            "cursor".to_string(),
            home.join(".cursor"),
        );
    }

    let ledger = load_codex_tier_ledger(request.cache_dir.as_deref());
    let mut merged = merged;
    resolve_codex_tiers(&mut merged, &ledger);
    if request.rates.is_empty() {
        let unlisted: Vec<String> = merged
            .iter()
            .map(|e| e.model.clone())
            .collect::<HashSet<_>>()
            .into_iter()
            .filter(|m| is_unlisted_model(&table, m) && !checked_unlisted_contains(m))
            .collect();
        if !unlisted.is_empty() {
            let (fresh_table, fresh_info) = ensure_rates_force(request.cache_dir.as_deref());
            table = fresh_table;
            pricing = fresh_info;
            if pricing
                .fetched_at_ms
                .is_some_and(|fetched| now - fetched < RATES_REFRESH_FLOOR_MS)
            {
                mark_checked_unlisted(&unlisted);
            }
        }
    }

    let (blocked_providers, access_requests) = usage_access_blocked(request, &source_roots);
    let mut scan = Scan::new(start_ms, now, hourly);
    let mut seen_ids: HashSet<String> = HashSet::new();
    for entry in &merged {
        if !model_filter_keeps(entry, request.model_filter.as_ref()) {
            continue;
        }
        if blocked_providers.contains(&entry.provider) {
            continue;
        }
        if !entry.id.is_empty() && !seen_ids.insert(entry.id.clone()) {
            continue;
        }
        let priced = price_entry(entry, &table, &overrides);
        scan.add_entry(entry, priced);
    }

    let mut source_rows: Vec<SourceRow> = Vec::new();
    let host = host_id();
    for (name, root) in &source_roots {
        if blocked_providers.contains(name) {
            continue;
        }
        let malformed = malformed_by_provider.get(name).copied().unwrap_or(0);
        let status = if malformed > 0 {
            "partial"
        } else if !root.exists() {
            "missing"
        } else {
            "ok"
        };
        source_rows.push(SourceRow {
            host_id: host.clone(),
            provider: name.clone(),
            resolved_home_path: root.to_string_lossy().into_owned(),
            volume_id: volume_id_of(root),
            status: status.to_string(),
            scanned_files: scanned_files.get(name).copied().unwrap_or(0),
            skipped_files: 0,
            malformed_records: malformed,
            distinct_sessions: scan
                .providers
                .get(name)
                .map(|agg| agg.sessions.len() as i64)
                .unwrap_or(0),
        });
    }
    build_contract_summary(
        &scan,
        source_rows,
        access_requests,
        &pricing,
        start_ms,
        now,
        hourly,
        offset,
        &since_day,
        &until_day,
        &time_zone,
        request,
        request.cache_dir.as_deref(),
        &cache_key,
        scan_started,
    )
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

    fn claude_line(stamp: &str, input: i64) -> String {
        format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"c-1\",\"timestamp\":\"{stamp}\",\"message\":{{\"id\":\"msg-1\",\"model\":\"claude-sonnet-4\",\"usage\":{{\"input_tokens\":{input},\"cache_read_input_tokens\":2,\"cache_creation_input_tokens\":1,\"output_tokens\":3}}}}}}\n"
        )
    }

    fn buckets_of(result: &Value, provider: &str) -> Vec<Value> {
        result["buckets"]
            .as_array()
            .map(|buckets| {
                buckets
                    .iter()
                    .filter(|b| b["provider"] == provider)
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    }

    fn bucket_of(result: &Value, provider: &str) -> Value {
        buckets_of(result, provider)
            .into_iter()
            .next()
            .expect("provider bucket")
    }

    fn source_of<'a>(result: &'a Value, provider: &str) -> Option<&'a Value> {
        result["sources"]
            .as_array()
            .and_then(|sources| sources.iter().find(|src| src["fingerprint"]["provider"] == provider))
    }

    fn provider_sessions(result: &Value, provider: &str) -> i64 {
        source_of(result, provider)
            .and_then(|src| src["distinctSessions"].as_i64())
            .unwrap_or(0)
    }

    fn summary_refreshing(result: &Value) -> bool {
        result["sources"]
            .as_array()
            .map(|sources| sources.iter().any(|src| src["refreshing"] == true))
            .unwrap_or(false)
    }

    fn claude_input_total(result: &Value) -> i64 {
        buckets_of(result, "claude")
            .iter()
            .map(|bucket| bucket["totals"]["uncachedInputTokens"].as_i64().unwrap_or(0))
            .sum()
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
                "{{\"type\":\"turn_context\",\"payload\":{{\"type\":\"turn_context\",\"model\":\"gpt-5\",\"turn_id\":\"turn-1\"}},\"timestamp\":\"{0}\"}}\n",
                "{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"token_count\",\"info\":{{\"last_token_usage\":{{\"input_tokens\":100,\"cached_input_tokens\":10,\"output_tokens\":50,\"total_tokens\":150}},\"total_token_usage\":{{\"input_tokens\":100,\"cached_input_tokens\":10,\"output_tokens\":50,\"total_tokens\":150}}}}}},\"timestamp\":\"{}\"}}\n",
                "{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"token_count\",\"info\":{{\"last_token_usage\":{{\"input_tokens\":50,\"cached_input_tokens\":10,\"output_tokens\":30,\"total_tokens\":80}},\"total_token_usage\":{{\"input_tokens\":150,\"cached_input_tokens\":20,\"output_tokens\":80,\"total_tokens\":230}}}}}},\"timestamp\":\"{}\"}}\n",
            ),
            first,
            second,
            third
        );
        write(&rollout, &body);
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        assert_eq!(provider_sessions(&result, "codex"), 1);
        let buckets = buckets_of(&result, "codex");
        let input: i64 = buckets
            .iter()
            .map(|bucket| bucket["totals"]["uncachedInputTokens"].as_i64().unwrap())
            .sum();
        let cached: i64 = buckets
            .iter()
            .map(|bucket| bucket["totals"]["cachedInputTokens"].as_i64().unwrap())
            .sum();
        let output: i64 = buckets
            .iter()
            .map(|bucket| bucket["totals"]["outputTokens"].as_i64().unwrap())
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
            &claude_line(&stamp, 10),
        );
        write(
            &home.join(".pi").join("agent").join("sessions").join("p.jsonl"),
            &format!(
                "{{\"type\":\"session\",\"id\":\"pi-1\"}}\n{{\"type\":\"message\",\"id\":\"m1\",\"timestamp\":\"{stamp}\",\"message\":{{\"role\":\"assistant\",\"provider\":\"anthropic\",\"model\":\"pi-model\",\"usage\":{{\"input\":7,\"cacheRead\":1,\"cacheWrite\":0,\"output\":2}}}}}}\n"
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
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let claude = bucket_of(&result, "claude");
        assert_eq!(claude["totals"]["uncachedInputTokens"], 10);
        assert_eq!(claude["totals"]["cacheCreationTokens"], 1);
        let pi = bucket_of(&result, "pi");
        assert_eq!(pi["totals"]["outputTokens"], 2);
        assert_eq!(pi["model"], "anthropic/pi-model");
        let oc = bucket_of(&result, "opencode");
        assert_eq!(oc["totals"]["uncachedInputTokens"], 5);
        assert_eq!(oc["totals"]["cacheCreationTokens"], 1);
    }

    #[test]
    fn claude_dedupe_advisor_and_synthetic() {
        let stamp = chrono::DateTime::from_timestamp_millis(now_ms() - 300)
            .unwrap()
            .to_rfc3339();
        let line_a = format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"c-1\",\"requestId\":\"r1\",\"timestamp\":\"{stamp}\",\"message\":{{\"id\":\"msg-1\",\"model\":\"claude-opus-4\",\"usage\":{{\"input_tokens\":10,\"cache_read_input_tokens\":2,\"cache_creation_input_tokens\":1,\"output_tokens\":3,\"cache_creation\":{{\"ephemeral_1h_input_tokens\":1}},\"iterations\":[{{\"type\":\"advisor_message\",\"model\":\"claude-haiku-4-5\",\"input_tokens\":4,\"output_tokens\":2}}]}}}}}}\n"
        );
        let line_b = format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"c-1\",\"requestId\":\"r1\",\"timestamp\":\"{stamp}\",\"message\":{{\"id\":\"msg-1\",\"model\":\"claude-opus-4\",\"usage\":{{\"input_tokens\":25,\"cache_read_input_tokens\":2,\"cache_creation_input_tokens\":1,\"output_tokens\":9}}}}}}\n"
        );
        let synthetic = format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"c-1\",\"timestamp\":\"{stamp}\",\"message\":{{\"id\":\"msg-9\",\"model\":\"<synthetic>\",\"usage\":{{\"input_tokens\":99,\"output_tokens\":99}}}}}}\n"
        );
        let home = temp_home("claude-dedupe");
        write(
            &home.join(".claude").join("projects").join("p").join("s.jsonl"),
            &format!("{line_a}{line_b}{synthetic}"),
        );
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let claude_buckets = buckets_of(&result, "claude");
        let models: Vec<&str> = claude_buckets
            .iter()
            .map(|b| b["model"].as_str().unwrap())
            .collect();
        assert!(models.contains(&"claude-opus-4"), "{models:?}");
        assert!(models.contains(&"claude-haiku-4-5"), "{models:?}");
        assert!(!models.contains(&"<synthetic>"));
        let opus_input: i64 = claude_buckets
            .iter()
            .filter(|b| b["model"] == "claude-opus-4")
            .map(|b| b["totals"]["uncachedInputTokens"].as_i64().unwrap())
            .sum();
        assert_eq!(opus_input, 25, "dedupe keeps the per-channel maximum");
    }

    #[test]
    fn muse_and_grok_records_parse() {
        let home = temp_home("muse-grok");
        let now = now_ms();
        let recorded_at = (now - 300) * 1000;
        write(
            &home.join(".muse").join("sessions").join("session.jsonl"),
            &format!(
                "{{\"schema_version\":1,\"record_type\":\"event\",\"payload_type\":\"runtime.session\",\"payload_schema_version\":1,\"id\":\"e1\",\"recorded_at\":{recorded_at},\"stream\":{{\"kind\":\"session\",\"id\":\"ms-1\"}},\"payload\":{{\"event\":{{\"kind\":\"model_completed\",\"model\":\"muse-1\",\"usage\":{{\"input_tokens\":10,\"output_tokens\":4,\"cached_tokens\":3,\"cache_write_tokens\":1,\"reasoning_tokens\":2}}}}}}}}\n"
            ),
        );
        let grok_stamp = now - 300;
        write(
            &home.join(".grok").join("sessions").join("updates.jsonl"),
            &format!(
                "{{\"timestamp\":{grok_stamp},\"params\":{{\"sessionId\":\"g-1\",\"_meta\":{{\"agentTimestampMs\":{grok_stamp}}},\"update\":{{\"sessionUpdate\":\"turn_completed\",\"prompt_id\":\"p1\",\"usage\":{{\"inputTokens\":100,\"outputTokens\":10,\"cachedReadTokens\":20,\"cacheCreationTokens\":5,\"costUsdTicks\":10000000000,\"modelUsage\":{{\"grok-4\":{{\"inputTokens\":100,\"outputTokens\":10,\"cachedReadTokens\":20,\"cacheCreationTokens\":5,\"costUsdTicks\":10000000000}}}}}}}}}}}}\n"
            ),
        );
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let muse = bucket_of(&result, "muse");
        assert_eq!(muse["model"], "muse-1");
        assert_eq!(muse["totals"]["uncachedInputTokens"], 6);
        assert_eq!(muse["totals"]["cachedInputTokens"], 3);
        assert_eq!(muse["totals"]["cacheCreationTokens"], 1);
        let grok = bucket_of(&result, "grok");
        assert_eq!(grok["model"], "grok-4");
        assert_eq!(grok["totals"]["uncachedInputTokens"], 75);
        assert!((grok["costUsd"].as_f64().unwrap() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn scan_cache_resumes_and_reparses_on_guard_mismatch() {
        std::env::set_var("T1CODE_NSH_NO_RATES_FETCH", "1");
        let home = temp_home("resume");
        let cache_dir = temp_home("resume-store");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        let path = home.join(".claude").join("projects").join("p").join("s.jsonl");
        write(&path, &claude_line(&stamp, 10));
        let request = ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            cache_dir: Some(cache_dir.clone()),
            ..Default::default()
        };
        assert_eq!(claude_input_total(&scan(&request)), 10);
        // Append a second line (different message id so dedupe keeps both).
        let second = claude_line(&stamp, 5).replace("msg-1", "msg-2");
        {
            use std::io::Write;
            let mut f = fs::OpenOptions::new().append(true).open(&path).unwrap();
            f.write_all(second.as_bytes()).unwrap();
            let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
            file.set_times(
                fs::FileTimes::new().set_modified(
                    SystemTime::now() + std::time::Duration::from_secs(5),
                ),
            )
            .unwrap();
        }
        assert_eq!(claude_input_total(&scan(&request)), 15);
        let cache_text = fs::read_to_string(cache_dir.join(SCAN_CACHE_FILE)).unwrap();
        let cache: Value = serde_json::from_str(&cache_text).unwrap();
        let entry = &cache["files"][path.to_string_lossy().as_ref()];
        assert!(entry["position"]["resume_offset"].as_u64().unwrap_or(0) > 0);
        // Rewrite the head bytes (same size): the guard must fail and the
        // file reparse from the start rather than resume corruptly.
        let mut rewritten = claude_line(&stamp, 10).replace("msg-1", "msg-7");
        rewritten.push_str(&second);
        assert_eq!(rewritten.len(), fs::read_to_string(&path).unwrap().len());
        write(&path, &rewritten);
        {
            let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
            file.set_times(
                fs::FileTimes::new().set_modified(
                    SystemTime::now() + std::time::Duration::from_secs(9),
                ),
            )
            .unwrap();
        }
        assert_eq!(claude_input_total(&scan(&request)), 15);
    }

    #[test]
    fn zstd_transcripts_are_read() {
        let home = temp_home("zstd");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        let raw = claude_line(&stamp, 7);
        let encoded = zstd::encode_all(raw.as_bytes(), 3).unwrap();
        let path = home
            .join(".claude")
            .join("projects")
            .join("p")
            .join("s.jsonl.zst");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, encoded).unwrap();
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        assert_eq!(claude_input_total(&result), 7);
    }

    #[test]
    fn pricing_tiers_speeds_and_reported_costs() {
        let document = json!({
            "gpt-x": {
                "input_cost_per_token": 0.000003,
                "output_cost_per_token": 0.000015,
                "cache_read_input_token_cost": 0.0000003,
                "cache_creation_input_token_cost": 0.00000375,
                "input_cost_per_token_priority": 0.000006,
                "output_cost_per_token_priority": 0.00003,
                "input_cost_per_token_above_200k_tokens": 0.000006,
                "output_cost_per_token_above_200k_tokens": 0.00003
            }
        });
        let table = parse_rate_table(&document);
        let rate = table.get("gpt-x").expect("parsed rate");
        assert_eq!(rate.tiers.len(), 1);
        assert_eq!(rate.tiers[0].0, 200_000);
        let small = Entry {
            provider: "p".to_string(),
            model: "gpt-x".to_string(),
            input: 1000,
            cached: 1000,
            output: 500,
            speed: "standard".to_string(),
            ..Default::default()
        };
        let priced = price_entry(&small, &table, &BTreeMap::new()).unwrap();
        let expected = (1000.0 * 3.0 + 1000.0 * 0.3 + 500.0 * 15.0) / 1e6;
        assert!((priced.cost_usd - expected).abs() < 1e-12, "{} vs {expected}", priced.cost_usd);
        let big = Entry {
            input: 300_000,
            ..small.clone()
        };
        let priced_big = price_entry(&big, &table, &BTreeMap::new()).unwrap();
        let expected_big = (300_000.0 * 6.0 + 1000.0 * 0.6 + 500.0 * 30.0) / 1e6;
        assert!(
            (priced_big.cost_usd - expected_big).abs() < 1e-9,
            "{} vs {expected_big}",
            priced_big.cost_usd
        );
        let fast = Entry {
            speed: "fast".to_string(),
            ..small.clone()
        };
        let priced_fast = price_entry(&fast, &table, &BTreeMap::new()).unwrap();
        assert!(priced_fast.cost_usd > priced.cost_usd * 1.9);
        let reported = Entry {
            reported_cost: Some(0.01),
            ..small.clone()
        };
        let priced_reported = price_entry(&reported, &table, &BTreeMap::new()).unwrap();
        assert!((priced_reported.cost_usd - 0.01).abs() < 1e-15);
        assert!(priced_reported.input > 0.0, "categories scale to the reported total");
    }

    #[test]
    fn seeded_rates_cache_prices_without_network() {
        std::env::set_var("T1CODE_NSH_NO_RATES_FETCH", "1");
        reset_rates_state_for_tests();
        let home = temp_home("seeded-rates");
        let cache_dir = temp_home("seeded-store");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        write(
            &home.join(".claude").join("projects").join("p").join("s.jsonl"),
            &claude_line(&stamp, 10),
        );
        let document = json!({
            "claude-sonnet-4": {
                "input_cost_per_token": 0.000003,
                "output_cost_per_token": 0.000015,
                "cache_read_input_token_cost": 0.0000003,
                "cache_creation_input_token_cost": 0.00000375
            }
        });
        write(
            &cache_dir.join(RATES_CACHE_FILE),
            &json!({"fetchedAtMs": now, "document": document}).to_string(),
        );
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            cache_dir: Some(cache_dir),
            ..Default::default()
        });
        assert_eq!(result["pricing"]["status"], "cached", "{result}");
        assert!(result["pricing"]["knownModels"].as_u64().unwrap_or(0) >= 1);
        let bucket = bucket_of(&result, "claude");
        let expected = (10.0 * 3.0 + 2.0 * 0.3 + 1.0 * 3.75 + 3.0 * 15.0) / 1e6;
        assert!(
            (bucket["costUsd"].as_f64().unwrap() - expected).abs() < 1e-12,
            "cost {} vs {expected}",
            bucket["costUsd"]
        );
    }
    #[test]
    fn codex_ledger_records_fork_suppression_and_malformed() {
        let home = temp_home("codex-ledger");
        let now = now_ms();
        let ts = |offset: i64| {
            chrono::DateTime::from_timestamp_millis(now + offset)
                .unwrap()
                .to_rfc3339()
        };
        let main_lines = vec![
            json!({"type": "session_meta", "payload": {"id": "s1", "model_provider": "openai"}, "timestamp": ts(-10_000)}),
            json!({"type": "turn_context", "payload": {"type": "turn_context", "model": "gpt-5", "turn_id": "turn-1"}, "timestamp": ts(-9_000)}),
            json!({"type": "token_usage_record", "payload": {"type": "token_usage_record", "response_id": "r1", "usage": {"input_tokens": 10, "cached_input_tokens": 2, "output_tokens": 5, "total_tokens": 15}}, "timestamp": ts(-8_000)}),
            json!({"type": "token_usage_record", "payload": {"type": "token_usage_record", "usage": {"input_tokens": 8, "output_tokens": 4, "total_tokens": 12}}, "timestamp": ts(-7_000)}),
            json!({"type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 3, "output_tokens": 1, "total_tokens": 4}, "total_token_usage": {"input_tokens": 18, "cached_input_tokens": 2, "output_tokens": 9, "total_tokens": 27}}}, "timestamp": ts(-6_000)}),
            json!({"type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 999}}}, "timestamp": ts(-5_000)}),
        ];
        let main_text: String = main_lines
            .iter()
            .map(|l| l.to_string() + "\n")
            .collect();
        write(
            &home.join(".codex").join("sessions").join("rollout-main.jsonl"),
            &main_text,
        );
        let fork_lines = vec![
            json!({"type": "session_meta", "payload": {"id": "s-fork", "forked_from_id": "s1"}, "timestamp": ts(-20_000)}),
            json!({"type": "turn_context", "payload": {"type": "turn_context", "model": "gpt-5", "turn_id": "turn-f"}, "timestamp": ts(-19_990)}),
            json!({"type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 10, "output_tokens": 5, "total_tokens": 15}}}, "timestamp": ts(-19_900)}),
            json!({"type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": 20, "output_tokens": 5, "total_tokens": 25}}}, "timestamp": ts(-14_000)}),
        ];
        let fork_text: String = fork_lines
            .iter()
            .map(|l| l.to_string() + "\n")
            .collect();
        write(
            &home.join(".codex").join("sessions").join("rollout-fork.jsonl"),
            &fork_text,
        );
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let total_input: i64 = buckets_of(&result, "codex")
            .iter()
            .map(|b| b["totals"]["uncachedInputTokens"].as_i64().unwrap_or(0))
            .sum();
        // main: identified record uncached 8 + bridged remainder 5 + last 3 = 16
        // fork: first copied snapshot suppressed, later request billed 20.
        assert_eq!(total_input, 36, "{result}");
        assert_eq!(provider_sessions(&result, "codex"), 2, "{result}");
        assert_eq!(source_of(&result, "codex").unwrap()["malformedRecords"], 1, "{result}");
    }

    #[test]
    fn opencode_dedupe_fork_copy_and_compaction() {
        let home = temp_home("oc-fork");
        let now = now_ms();
        let root = home.join(".local").join("share").join("opencode");
        let message = json!({
            "id": "m1", "role": "assistant", "modelID": "prov/model", "providerID": "prov",
            "sessionID": "s1",
            "tokens": {"input": 10, "output": 2, "reasoning": 1, "cache": {"read": 1, "write": 0}},
            "time": {"created": now},
        });
        write(
            &root.join("storage").join("message").join("m1.json"),
            &message.to_string(),
        );
        let connection = rusqlite::Connection::open(root.join("opencode.db")).unwrap();
        let fork_message = json!({
            "id": "m1copy", "role": "assistant", "modelID": "prov/model", "providerID": "prov",
            "sessionID": "s2",
            "tokens": {"input": 10, "output": 2, "cache": {"read": 1, "write": 0}},
            "time": {"created": now},
        });
        let compaction = json!({
            "id": "c1", "role": "assistant", "modelID": "prov/model", "providerID": "prov",
            "sessionID": "s1",
            "tokens": {"input": 7, "output": 1},
            "time": {"created": now},
        });
        connection
            .execute_batch(&format!(
                "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
                 CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, seq INTEGER, type TEXT, data TEXT);
                 CREATE TABLE session_v2 (id TEXT PRIMARY KEY, fork_session_id TEXT, time_created INTEGER, fork_boundary TEXT);
                 INSERT INTO message VALUES ('m1', 's1', {now}, '{}');
                 INSERT INTO session_message VALUES ('m1', 's1', {now}, 1, 'assistant', '{}');
                 INSERT INTO session_message VALUES ('m1copy', 's2', {now}, 1, 'assistant', '{}');
                 INSERT INTO session_message VALUES ('c1', 's1', {now}, 2, 'compaction', '{}');
                 INSERT INTO session_v2 VALUES ('s2', 's1', {}, '{}');",
                message.to_string().replace('\'', "''"),
                message.to_string().replace('\'', "''"),
                fork_message.to_string().replace('\'', "''"),
                compaction.to_string().replace('\'', "''"),
                now + 10_000,
                json!({"type": "through", "messageID": "m1"}).to_string().replace('\'', "''"),
            ))
            .unwrap();
        drop(connection);
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let oc_buckets = buckets_of(&result, "opencode");
        let input: i64 = oc_buckets
            .iter()
            .map(|b| b["totals"]["uncachedInputTokens"].as_i64().unwrap_or(0))
            .sum();
        let output: i64 = oc_buckets
            .iter()
            .map(|b| b["totals"]["outputTokens"].as_i64().unwrap_or(0))
            .sum();
        assert_eq!(input, 17, "storage+db dedupe once, fork copy skipped, compaction counted: {result}");
        assert_eq!(output, 4, "{result}");
    }
    fn pb_varint(out: &mut Vec<u8>, mut v: u64) {
        loop {
            let mut b = (v & 0x7f) as u8;
            v >>= 7;
            if v != 0 {
                b |= 0x80;
            }
            out.push(b);
            if v == 0 {
                break;
            }
        }
    }

    fn pb_var(out: &mut Vec<u8>, num: u32, val: u64) {
        pb_varint(out, (num as u64) << 3);
        pb_varint(out, val);
    }

    fn pb_bytes(out: &mut Vec<u8>, num: u32, bytes: &[u8]) {
        pb_varint(out, ((num as u64) << 3) | 2);
        pb_varint(out, bytes.len() as u64);
        out.extend(bytes);
    }

    #[test]
    fn antigravity_generation_metadata_decodes() {
        let mut usage = Vec::new();
        pb_var(&mut usage, 1, 246);
        pb_var(&mut usage, 2, 100);
        pb_var(&mut usage, 3, 20);
        pb_var(&mut usage, 4, 5);
        pb_var(&mut usage, 5, 10);
        pb_var(&mut usage, 9, 3);
        let now = now_ms();
        let mut ts_msg = Vec::new();
        pb_var(&mut ts_msg, 1, (now / 1000) as u64);
        pb_var(&mut ts_msg, 2, 0);
        let mut wrapper = Vec::new();
        pb_bytes(&mut wrapper, 4, &ts_msg);
        let mut gen = Vec::new();
        pb_var(&mut gen, 3, 246);
        pb_bytes(&mut gen, 4, &usage);
        pb_bytes(&mut gen, 9, &wrapper);
        pb_bytes(&mut gen, 19, b"Gemini 2.5 Pro");
        let mut root = Vec::new();
        pb_bytes(&mut root, 1, &gen);
        let home = temp_home("antigravity");
        let db_path = home
            .join(".gemini")
            .join("antigravity")
            .join("conversations")
            .join("conv1.db");
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let connection = rusqlite::Connection::open(&db_path).unwrap();
        connection
            .execute_batch("CREATE TABLE gen_metadata (idx INTEGER, data BLOB);")
            .unwrap();
        connection
            .execute(
                "INSERT INTO gen_metadata VALUES (?1, ?2)",
                rusqlite::params![1i64, root],
            )
            .unwrap();
        drop(connection);
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            ..Default::default()
        });
        let bucket = bucket_of(&result, "antigravity");
        assert_eq!(bucket["model"], "gemini-2.5-pro", "{result}");
        assert_eq!(bucket["totals"]["uncachedInputTokens"], 100);
        assert_eq!(bucket["totals"]["cachedInputTokens"], 10);
        assert_eq!(bucket["totals"]["cacheCreationTokens"], 5);
        assert_eq!(bucket["totals"]["outputTokens"], 20);
        assert_eq!(provider_sessions(&result, "antigravity"), 1);
    }

    #[test]
    fn antigravity_rate_model_variants() {
        assert_eq!(antigravity_rate_model("gemini-3.5-flash-extra-low"), "gemini-3.5-flash");
        assert_eq!(antigravity_rate_model("gemini-pro-orchestrator"), "gemini-4-carbon");
        assert_eq!(antigravity_rate_model("gemini-3-flash-agent-a"), "gemini-3.5-flash");
        assert_eq!(antigravity_rate_model("gemini-3-flash"), "gemini-3-flash-preview");
        assert_eq!(antigravity_rate_model("claude-sonnet-4-5"), "claude-sonnet-4-5");
        assert_eq!(ag_model_name("Claude Sonnet 4.5"), "claude-sonnet-4-5");
    }
    #[test]
    fn cursor_rate_model_and_boundary_overlap() {
        assert_eq!(cursor_rate_model("cursor-gpt-5-high-fast"), "gpt-5");
        assert_eq!(cursor_rate_model("grok-4-thinking"), "xai/grok-4");
        assert_eq!(cursor_rate_model("claude-sonnet-4.5"), "claude-sonnet-4.5");
        let prev = vec!["a".to_string(), "b".to_string()];
        let cur = vec!["b".to_string(), "c".to_string()];
        assert_eq!(cursor_boundary_overlap(&prev, &cur), 1);
        let same = vec!["x".to_string()];
        assert_eq!(cursor_boundary_overlap(&same, &same), 1);
    }

    #[test]
    fn cursor_seeded_cache_returns_records_without_network() {
        std::env::set_var("T1CODE_NSH_NO_RATES_FETCH", "1");
        reset_rates_state_for_tests();
        let home = temp_home("cursor-seed");
        let cache_dir = temp_home("cursor-store");
        let now = now_ms();
        let cache = json!({
            "version": 2,
            "account_key": "acc",
            "api_key_hash": sha256_hex(b"test-key"),
            "fetched_at_ms": now,
            "since_ms": 0,
            "records": [{
                "ts": now - 1000, "provider": "cursor", "model": "gpt-5",
                "session": "s1", "dedupe": "cursor-account:acc:abc:0",
                "input": 10, "cached": 2, "cache_write": 0, "output": 3,
                "speed": "standard",
            }],
        });
        write(&cache_dir.join(CURSOR_CACHE_FILE), &cache.to_string());
        let result = scan(&ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            cache_dir: Some(cache_dir),
            cursor_api_key: "test-key".to_string(),
            ..Default::default()
        });
        let bucket = bucket_of(&result, "cursor");
        assert_eq!(bucket["totals"]["uncachedInputTokens"], 10, "{result}");
        assert_eq!(bucket["totals"]["cachedInputTokens"], 2);
    }
    #[test]
    fn cursor_fetch_range_and_merge_semantics() {
        let cache = CursorCacheFile {
            version: 2,
            account_key: "a".to_string(),
            api_key_hash: "h".to_string(),
            fetched_at_ms: 0,
            since_ms: 8000,
            until_ms: 10_000,
            records: vec![],
        };
        // until - overlap < retention: full-window branch.
        let range = cursor_fetch_range(Some(&cache), 0, 10_000, 10_000);
        assert_eq!((range.since_ms, range.until_ms), (0, 10_000));
        // Cache behind now: forward top-up branch with half-span overlap.
        let forward = CursorCacheFile {
            since_ms: 3_900_000,
            until_ms: 4_000_000,
            ..cache.clone()
        };
        let range = cursor_fetch_range(Some(&forward), 0, 5_000_000, 10_000);
        assert_eq!((range.since_ms, range.until_ms), (3_995_000, 4_005_000));
        // Cache complete through now: older-history branch.
        let complete = CursorCacheFile {
            since_ms: 8000,
            until_ms: 5_000_000,
            ..cache.clone()
        };
        let range = cursor_fetch_range(Some(&complete), 0, 5_000_000, 10_000);
        assert_eq!((range.since_ms, range.until_ms), (0, 8000));
        let range = cursor_fetch_range(None, 1000, 20_000, 5_000);
        assert_eq!((range.since_ms, range.until_ms), (15_000, 20_000));

        let mk = |ts: i64, dedupe: &str| Entry {
            ts,
            provider: "cursor".to_string(),
            model: "m".to_string(),
            dedupe: dedupe.to_string(),
            input: 1,
            ..Default::default()
        };
        let cache = CursorCacheFile {
            version: 2,
            account_key: "a".to_string(),
            api_key_hash: "h".to_string(),
            fetched_at_ms: 0,
            since_ms: 100,
            until_ms: 300,
            records: vec![mk(100, "a"), mk(200, "b"), mk(300, "c")],
        };
        let merged = merge_cursor_fetch(
            Some(&cache),
            "a",
            "h",
            &CursorFetchRange {
                since_ms: 150,
                until_ms: 350,
            },
            vec![mk(200, "b"), mk(300, "c"), mk(350, "d")],
            400,
            0,
        );
        assert_eq!(merged.since_ms, 100);
        assert_eq!(merged.until_ms, 350);
        let keys: Vec<&str> = merged.records.iter().map(|r| r.dedupe.as_str()).collect();
        assert_eq!(keys, vec!["a", "b", "c", "d"]);
    }

    #[test]
    fn codex_tier_ledger_resolves_unresolved_entries() {
        let dir = temp_home("tier-ledger");
        crate::codex_tier::record_turn(&dir, "s1", "t1", "gpt-5", "fast", None);
        crate::codex_tier::record_turn(&dir, "s1", "t2", "gpt-5", "fast", None);
        crate::codex_tier::record_turn(&dir, "s1", "t2", "gpt-5", "standard", None);
        let ledger = load_codex_tier_ledger(Some(&dir));
        let mut entries = vec![
            Entry {
                provider: "codex".to_string(),
                model: "gpt-5".to_string(),
                session: "s1".to_string(),
                unresolved_tier_turn: "t1".to_string(),
                speed: "standard".to_string(),
                ..Default::default()
            },
            Entry {
                provider: "codex".to_string(),
                model: "gpt-5".to_string(),
                session: "s1".to_string(),
                unresolved_tier_turn: "t2".to_string(),
                speed: "standard".to_string(),
                ..Default::default()
            },
        ];
        resolve_codex_tiers(&mut entries, &ledger);
        assert_eq!(entries[0].speed, "fast");
        assert_eq!(entries[1].speed, "standard", "ambiguous turn ids never resolve");
        assert!(entries[0].unresolved_tier_turn.is_empty());
    }

    #[test]
    fn summary_cache_serves_from_memory_until_refreshed() {
        std::env::set_var("T1CODE_NSH_NO_RATES_FETCH", "1");
        reset_rates_state_for_tests();
        let home = temp_home("summary-cache");
        let cache_dir = temp_home("summary-store");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        let path = home.join(".claude").join("projects").join("p").join("s.jsonl");
        write(&path, &claude_line(&stamp, 10));
        let request = ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            cache_dir: Some(cache_dir.clone()),
            ..Default::default()
        };
        let fresh = scan(&request);
        assert_eq!(claude_input_total(&fresh), 10);
        assert!(!summary_refreshing(&fresh));
        {
            use std::io::Write;
            let mut f = fs::OpenOptions::new().append(true).open(&path).unwrap();
            f.write_all(claude_line(&stamp, 5).replace("msg-1", "msg-2").as_bytes())
                .unwrap();
            let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
            file.set_times(
                fs::FileTimes::new().set_modified(
                    SystemTime::now() + std::time::Duration::from_secs(5),
                ),
            )
            .unwrap();
        }
        let memory_request = ScanRequest {
            from_memory: true,
            ..request.clone()
        };
        let remembered = scan(&memory_request);
        assert!(summary_refreshing(&remembered));
        assert_eq!(claude_input_total(&remembered), 10);
        let refreshed = scan(&request);
        assert_eq!(claude_input_total(&refreshed), 15);
    }
    #[test]
    fn access_requests_block_unasked_instances() {
        std::env::set_var("T1CODE_NSH_NO_RATES_FETCH", "1");
        reset_rates_state_for_tests();
        let home = temp_home("access");
        let now = now_ms();
        let stamp = chrono::DateTime::from_timestamp_millis(now - 300)
            .unwrap()
            .to_rfc3339();
        write(
            &home.join(".claude").join("projects").join("p").join("s.jsonl"),
            &claude_line(&stamp, 10),
        );
        let inst = |provider: &str, driver: &str, access: Option<&str>| UsageInstanceRef {
            instance_id: driver.to_string(),
            driver: driver.to_string(),
            provider: provider.to_string(),
            enabled: true,
            usage_access: access.map(str::to_string),
            cursor_api_key: None,
        };
        let blocked_req = ScanRequest {
            days: 1,
            home: home.to_string_lossy().into_owned(),
            instances: Some(vec![inst("claude", "claudeAgent", None)]),
            ..Default::default()
        };
        let blocked = scan(&blocked_req);
        assert!(
            blocked["buckets"]
                .as_array()
                .unwrap()
                .iter()
                .all(|b| b["provider"] != "claude"),
            "unasked claude must not be scanned: {blocked}"
        );
        let requests = blocked["accessRequests"].as_array().unwrap();
        let claude_req = requests
            .iter()
            .find(|r| r["provider"] == "claude")
            .expect("claude access request");
        assert_eq!(claude_req["instanceId"], "claudeAgent");
        assert!(
            claude_req["paths"].as_array().unwrap().iter().all(|p| p.as_str().unwrap().contains(".claude")),
            "{claude_req}"
        );
        // Providers with no instance entries fall back to the default
        // instance request (cursor paths stay empty: account reader).
        let cursor_req = requests
            .iter()
            .find(|r| r["provider"] == "cursor")
            .expect("cursor default request");
        assert_eq!(cursor_req["paths"].as_array().unwrap().len(), 0);
        let allowed_req = ScanRequest {
            instances: Some(vec![inst("claude", "claudeAgent", Some("allowed"))]),
            ..blocked_req.clone()
        };
        let allowed = scan(&allowed_req);
        assert_eq!(claude_input_total(&allowed), 10, "{allowed}");
        let denied_req = ScanRequest {
            instances: Some(vec![inst("claude", "claudeAgent", Some("denied"))]),
            ..blocked_req.clone()
        };
        let denied = scan(&denied_req);
        assert!(
            denied["accessRequests"]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["provider"] != "claude"),
            "denied instances are not re-asked: {denied}"
        );
    }
    #[test]
    fn cursor_fetch_against_mock_api_persists_multi_account_cache() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::atomic::{AtomicUsize, Ordering};
        fn b64url(bytes: &[u8]) -> String {
            const ALPHABET: &[u8; 64] =
                b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
            let mut out = String::new();
            for chunk in bytes.chunks(3) {
                let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
                let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
                out.push(ALPHABET[(n >> 18) as usize & 63] as char);
                out.push(ALPHABET[(n >> 12) as usize & 63] as char);
                if chunk.len() > 1 {
                    out.push(ALPHABET[(n >> 6) as usize & 63] as char);
                }
                if chunk.len() > 2 {
                    out.push(ALPHABET[n as usize & 63] as char);
                }
            }
            out
        }
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let exchange_hits = std::sync::Arc::new(AtomicUsize::new(0));
        let hits = exchange_hits.clone();
        let now = now_ms();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut socket) = stream else { continue };
                let _ = socket.set_read_timeout(Some(Duration::from_millis(3000)));
                let mut request: Vec<u8> = Vec::new();
                let mut chunk = [0u8; 4096];
                loop {
                    match socket.read(&mut chunk) {
                        Ok(0) => break,
                        Ok(n) => {
                            request.extend_from_slice(&chunk[..n]);
                            let text = String::from_utf8_lossy(&request);
                            if let Some(header_end) = text.find("\r\n\r\n") {
                                let content_length: usize = text[..header_end]
                                    .lines()
                                    .find_map(|line| {
                                        line.to_ascii_lowercase()
                                            .strip_prefix("content-length:")
                                            .and_then(|v| v.trim().parse().ok())
                                    })
                                    .unwrap_or(0);
                                if request.len() >= header_end + 4 + content_length {
                                    break;
                                }
                            }
                        }
                        Err(_) => break,
                    }
                }
                let text = String::from_utf8_lossy(&request).into_owned();
                let path = text.split_whitespace().nth(1).unwrap_or("").to_string();
                let auth = text
                    .lines()
                    .find_map(|line| {
                        line.to_ascii_lowercase()
                            .strip_prefix("authorization:")
                            .map(|v| v.trim().to_string())
                    })
                    .unwrap_or_default();
                let api_key = auth.strip_prefix("Bearer ").unwrap_or("").to_string();
                let jwt_for = |sub: &str| {
                    format!(
                        "{}.{}.sig",
                        b64url(b"{\"alg\":\"none\"}"),
                        b64url(format!("{{\"sub\":\"{sub}\"}}").as_bytes())
                    )
                };
                let body: Value = if path.ends_with("/auth/exchange_user_api_key") {
                    hits.fetch_add(1, Ordering::SeqCst);
                    json!({"accessToken": jwt_for(&format!("user-{api_key}"))})
                } else if path.ends_with("GetTeams") {
                    json!({"teams": []})
                } else if path.ends_with("GetMe") {
                    json!({"userId": 42})
                } else if path.ends_with("GetFilteredUsageEvents") {
                    json!({
                        "totalUsageEventsCount": 2,
                        "usageEventsDisplay": [
                            {"timestamp": format!("{}", now - 1000), "model": "gpt-5", "conversationId": "c1", "tokenUsage": {"inputTokens": 100, "outputTokens": 20, "cacheReadTokens": 10, "cacheWriteTokens": 5, "totalCents": 150}},
                            {"timestamp": format!("{}", now - 2000), "model": "gpt-5", "conversationId": "c2", "tokenUsage": {"inputTokens": 50, "outputTokens": 10, "cacheReadTokens": 0, "cacheWriteTokens": 0, "totalCents": 50}},
                        ],
                    })
                } else {
                    json!({})
                };
                let payload = body.to_string();
                let response = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                    payload.len(),
                    payload
                );
                let _ = socket.write_all(response.as_bytes());
            }
        });
        std::env::set_var(
            "T1CODE_NSH_CURSOR_API_ENDPOINT",
            format!("http://127.0.0.1:{port}"),
        );
        let dir = temp_home("cursor-mock");
        let start_ms = now - 86_400_000;
        let request = ScanRequest {
            days: 1,
            cache_dir: Some(dir.clone()),
            cursor_api_key: "test-key".to_string(),
            ..Default::default()
        };
        let entries = scan_cursor(&request, start_ms, now);
        assert_eq!(entries.len(), 2, "entries: {entries:?}");
        let input_sum: i64 = entries.iter().map(|e| e.input).sum();
        let reported_sum: f64 = entries.iter().filter_map(|e| e.reported_cost).sum();
        assert_eq!(input_sum, 150);
        assert!((reported_sum - 2.0).abs() < 1e-9, "reported {reported_sum}");
        let persisted = load_cursor_caches(Some(&dir));
        assert!(
            persisted.contains_key(&sha256_hex(b"test-key")),
            "multi-account cache persisted: {:?}",
            persisted.keys().collect::<Vec<_>>()
        );
        // TTL-fresh second scan: no new exchange against the mock.
        let again = scan_cursor(&request, start_ms, now);
        assert_eq!(again.len(), 2);
        assert_eq!(exchange_hits.load(Ordering::SeqCst), 1);
        // Second account accumulates alongside the first in one file.
        let mut caches = load_cursor_caches(Some(&dir));
        let (more, dirty) = scan_cursor_accounts(
            &request,
            &["other-key".to_string()],
            start_ms,
            now,
            &mut caches,
        );
        assert_eq!(more.len(), 2);
        assert!(dirty);
        save_cursor_caches(&dir, &caches);
        let reloaded = load_cursor_caches(Some(&dir));
        assert_eq!(reloaded.len(), 2, "two accounts persisted");
        assert!(reloaded.contains_key(&sha256_hex(b"other-key")));
        std::env::remove_var("T1CODE_NSH_CURSOR_API_ENDPOINT");
        // Remote key precedence: configured first, then shell, deduped.
        assert_eq!(
            pick_remote_cursor_keys(&["k1".to_string(), "k2".to_string()], "k2"),
            vec!["k1".to_string(), "k2".to_string()]
        );
        assert_eq!(
            pick_remote_cursor_keys(&[], "shell-key"),
            vec!["shell-key".to_string()]
        );
    }}
