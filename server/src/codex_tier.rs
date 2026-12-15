//! Codex service-tier history (source: CodexUsageHistory — the original
//! resolves tiers from its orchestration SQLite store: the first
//! `run.updated` model selection for a provider turn). NSH has no
//! orchestration store, so the server records the selection itself at
//! `turn/start` into a SQLite table and resolves usage tiers from it.
//! Duplicate turn ids with differing rows stay ambiguous and never
//! resolve, mirroring the source's by-turn ambiguity rule. A legacy
//! `codex-tier-ledger.jsonl` (if present) is imported once.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const TIER_DB_FILE: &str = "codex-tiers.sqlite";
pub const LEGACY_LEDGER_FILE: &str = "codex-tier-ledger.jsonl";

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn db_path(dir: &Path) -> PathBuf {
    dir.join(TIER_DB_FILE)
}

fn open_db(dir: &Path) -> Result<rusqlite::Connection, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let conn = rusqlite::Connection::open(db_path(dir)).map_err(|e| e.to_string())?;
    conn.busy_timeout(std::time::Duration::from_millis(5000))
        .map_err(|e| e.to_string())?;
    let _ = conn.execute("PRAGMA journal_mode=WAL", []);
    conn.execute(
        "CREATE TABLE IF NOT EXISTS codex_turn_tiers (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             session_id TEXT NOT NULL,
             turn_id TEXT NOT NULL,
             model TEXT NOT NULL,
             tier TEXT NOT NULL,
             selection_json TEXT,
             created_ms INTEGER NOT NULL
         )",
        [],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS codex_turn_tiers_turn ON codex_turn_tiers(turn_id)",
        [],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

/// Records the selection captured at turn/start for a native turn id.
pub fn record_turn(
    dir: &Path,
    session_id: &str,
    turn_id: &str,
    model: &str,
    tier: &str,
    selection_json: Option<&str>,
) {
    if turn_id.is_empty() {
        return;
    }
    let Ok(conn) = open_db(dir) else {
        return;
    };
    let _ = conn.execute(
        "INSERT INTO codex_turn_tiers (session_id, turn_id, model, tier, selection_json, created_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![session_id, turn_id, model, tier, selection_json, now_ms()],
    );
}

#[derive(serde::Deserialize)]
struct LegacyRow {
    #[serde(rename = "sessionId", default)]
    session_id: String,
    #[serde(rename = "turnId", default)]
    turn_id: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    tier: String,
}

/// Imports a legacy JSONL ledger once (renamed aside afterwards).
fn import_legacy(conn: &rusqlite::Connection, dir: &Path) {
    let path = dir.join(LEGACY_LEDGER_FILE);
    let Ok(text) = std::fs::read_to_string(&path) else {
        return;
    };
    for line in text.lines() {
        let Ok(row) = serde_json::from_str::<LegacyRow>(line) else {
            continue;
        };
        if row.turn_id.is_empty() {
            continue;
        }
        let _ = conn.execute(
            "INSERT INTO codex_turn_tiers (session_id, turn_id, model, tier, selection_json, created_ms)
             VALUES (?1, ?2, ?3, ?4, NULL, ?5)",
            rusqlite::params![row.session_id, row.turn_id, row.model, row.tier, now_ms()],
        );
    }
    let imported = dir.join(format!("{LEGACY_LEDGER_FILE}.imported"));
    let _ = std::fs::rename(&path, &imported);
}

/// turnId -> (sessionId, model, tier); None marks an ambiguous turn id
/// (rows disagree) which never resolves.
pub fn load_resolved(
    dir: Option<&Path>,
) -> HashMap<String, Option<(String, String, String)>> {
    let mut out: HashMap<String, Option<(String, String, String)>> = HashMap::new();
    let Some(dir) = dir else {
        return out;
    };
    let Ok(conn) = open_db(dir) else {
        return out;
    };
    import_legacy(&conn, dir);
    let Ok(mut stmt) = conn.prepare(
        "SELECT turn_id, session_id, model, tier FROM codex_turn_tiers ORDER BY id",
    ) else {
        return out;
    };
    let Ok(rows) = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
        ))
    }) else {
        return out;
    };
    for row in rows.filter_map(Result::ok) {
        let (turn_id, session_id, model, tier) = row;
        let value = (session_id, model, tier);
        match out.get(&turn_id) {
            None => {
                out.insert(turn_id, Some(value));
            }
            Some(Some(existing)) if *existing != value => {
                out.insert(turn_id, None);
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_resolve_and_duplicates_stay_ambiguous() {
        let dir = std::env::temp_dir().join(format!("nsh-codex-tier-{}", now_ms()));
        record_turn(&dir, "s1", "t1", "gpt-5", "fast", Some("{\"serviceTier\":\"priority\"}"));
        record_turn(&dir, "s1", "t2", "gpt-5", "fast", None);
        record_turn(&dir, "s1", "t2", "gpt-5", "standard", None);
        let resolved = load_resolved(Some(&dir));
        assert_eq!(
            resolved.get("t1"),
            Some(&Some(("s1".into(), "gpt-5".into(), "fast".into())))
        );
        assert_eq!(resolved.get("t2"), Some(&None));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn imports_legacy_ledger_once() {
        let dir = std::env::temp_dir().join(format!("nsh-codex-tier-legacy-{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(LEGACY_LEDGER_FILE),
            "{\"sessionId\":\"s1\",\"turnId\":\"t9\",\"model\":\"gpt-5\",\"tier\":\"ultrafast\"}\n",
        )
        .unwrap();
        let resolved = load_resolved(Some(&dir));
        assert_eq!(
            resolved.get("t9"),
            Some(&Some(("s1".into(), "gpt-5".into(), "ultrafast".into())))
        );
        assert!(!dir.join(LEGACY_LEDGER_FILE).exists());
        // Second load does not duplicate (file renamed aside).
        let again = load_resolved(Some(&dir));
        assert_eq!(again.get("t9"), resolved.get("t9"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}