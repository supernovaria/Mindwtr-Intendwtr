//! Access to Mindwtr's Local API (port and bearer token from Mindwtr's own
//! config), plus read-only lookups in its data folder.
//!
//! Mindwtr (apps/desktop/src-tauri/src/local_api.rs, read_local_api_config)
//! keeps, as TOML strings:
//!   config.toml   local_api_enabled = "true" | "false", local_api_port = "3456"
//!   secrets.toml  local_api_token = "<hex>" (older configs: in config.toml)
//! Config dir: Store build %LOCALAPPDATA%\Packages\DongdaLi.Mindwtr_*\LocalCache\Roaming\mindwtr\config,
//!             other builds %APPDATA%\mindwtr\config.
//! Files are re-read on every request, so turning the API on or rotating the
//! token in Mindwtr works without restarting this app.
//!
//! This module never writes Mindwtr's files. Writes go through the Local API.

use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const DEFAULT_PORT: u16 = 3456;
const TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Clone)]
pub struct Resolved {
    pub port: u16,
    pub token: Option<String>,
    pub enabled_in_config: Option<bool>,
    pub config_dir: Option<PathBuf>,
    /// Set when INTENDWTR_API_PORT/TOKEN point at another server (the mock).
    pub overridden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub port: u16,
    pub token_found: bool,
    pub enabled_in_config: Option<bool>,
    pub config_dir: Option<String>,
}

#[derive(Serialize)]
pub struct RawResponse {
    pub status: u16,
    pub etag: Option<String>,
    pub body: Value,
}

pub fn candidate_config_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let packages = Path::new(&local).join("Packages");
        if let Ok(entries) = std::fs::read_dir(&packages) {
            let mut names: Vec<_> = entries
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| n.to_ascii_lowercase().starts_with("dongdali.mindwtr_"))
                .collect();
            names.sort();
            for name in names {
                dirs.push(packages.join(name).join("LocalCache").join("Roaming").join("mindwtr").join("config"));
            }
        }
    }
    if let Ok(roaming) = std::env::var("APPDATA") {
        dirs.push(Path::new(&roaming).join("mindwtr").join("config"));
    }
    dirs
}

/// Minimal reader for top-level `key = value` pairs (stops at the first table).
pub fn parse_flat_toml(text: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') {
            break;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let key = key.trim().trim_matches('"').to_string();
        out.insert(key, parse_scalar(value.trim()));
    }
    out
}

fn parse_scalar(value: &str) -> String {
    if let Some(rest) = value.strip_prefix('"') {
        let mut result = String::new();
        let mut chars = rest.chars();
        while let Some(ch) = chars.next() {
            match ch {
                '"' => return result,
                '\\' => match chars.next() {
                    Some('n') => result.push('\n'),
                    Some('t') => result.push('\t'),
                    Some('r') => result.push('\r'),
                    Some(other) => result.push(other),
                    None => {}
                },
                _ => result.push(ch),
            }
        }
        return result;
    }
    if let Some(rest) = value.strip_prefix('\'') {
        return rest.split('\'').next().unwrap_or("").to_string();
    }
    value.split(" #").next().unwrap_or("").trim().to_string()
}

fn read_toml(path: &Path) -> HashMap<String, String> {
    std::fs::read_to_string(path).map(|t| parse_flat_toml(&t)).unwrap_or_default()
}

pub fn resolve() -> Resolved {
    let env_port = std::env::var("INTENDWTR_API_PORT").ok().and_then(|p| p.parse::<u16>().ok());
    let env_token = std::env::var("INTENDWTR_API_TOKEN").ok().filter(|t| !t.trim().is_empty());
    if let (Some(port), Some(token)) = (env_port, env_token.clone()) {
        return Resolved { port, token: Some(token), enabled_in_config: Some(true), config_dir: None, overridden: true };
    }
    let mut config_dir = None;
    let mut config = HashMap::new();
    let mut secrets = HashMap::new();
    for dir in candidate_config_dirs() {
        if !dir.join("config.toml").exists() && !dir.join("secrets.toml").exists() {
            continue;
        }
        config = read_toml(&dir.join("config.toml"));
        secrets = read_toml(&dir.join("secrets.toml"));
        config_dir = Some(dir);
        break;
    }
    let port = config
        .get("local_api_port")
        .and_then(|p| p.trim().parse::<u16>().ok())
        .filter(|p| *p >= 1024)
        .unwrap_or(DEFAULT_PORT);
    let token = secrets
        .get("local_api_token")
        .or_else(|| config.get("local_api_token"))
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());
    let enabled_in_config = config.get("local_api_enabled").map(|v| v.trim().eq_ignore_ascii_case("true"));
    Resolved { port, token, enabled_in_config, config_dir, overridden: false }
}

pub fn connection_info() -> ConnectionInfo {
    let r = resolve();
    ConnectionInfo {
        port: r.port,
        token_found: r.token.is_some(),
        enabled_in_config: r.enabled_in_config,
        config_dir: r.config_dir.map(|d| d.to_string_lossy().to_string()),
    }
}

const ALLOWED_HEADERS: [&str; 3] = ["if-match", "if-none-match", "idempotency-key"];

pub async fn request(
    client: &reqwest::Client,
    method: &str,
    path: &str,
    body: Option<Value>,
    headers: BTreeMap<String, String>,
) -> Result<RawResponse, String> {
    if !path.starts_with('/') || path.contains("://") || path.contains('\\') {
        return Err("Invalid API path".into());
    }
    let method = match method {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PATCH" => reqwest::Method::PATCH,
        "DELETE" => reqwest::Method::DELETE,
        _ => return Err("Unsupported method".into()),
    };
    let conn = resolve();
    let Some(token) = conn.token.clone() else {
        return Err(if conn.enabled_in_config == Some(false) || conn.config_dir.is_none() {
            "Mindwtr's Local API is off. Turn it on in Mindwtr → Settings → Advanced.".into()
        } else {
            "No Local API token found in Mindwtr's config.".into()
        });
    };
    let url = format!("http://127.0.0.1:{}{}", conn.port, path);
    let mut req = client.request(method, url).bearer_auth(token).timeout(TIMEOUT);
    for (name, value) in headers {
        if ALLOWED_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
            req = req.header(name, value);
        }
    }
    if let Some(body) = body.filter(|b| !b.is_null()) {
        req = req.json(&body);
    }
    let response = req
        .send()
        .await
        .map_err(|e| format!("Can't reach Mindwtr on 127.0.0.1:{} ({e})", conn.port))?;
    let status = response.status().as_u16();
    let etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim_start_matches("W/").trim_matches('"').to_string());
    let body = if status == 304 {
        Value::Null
    } else {
        let bytes = response.bytes().await.map_err(|e| e.to_string())?;
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    Ok(RawResponse { status, etag, body })
}

fn clamp_limit(raw: Option<&Value>) -> Option<u32> {
    let raw = raw?;
    let n = raw.as_f64().or_else(|| raw.as_str().and_then(|s| s.trim().parse().ok()))?;
    n.is_finite().then(|| n.floor().clamp(1.0, 10.0) as u32)
}

/// Mindwtr's `settings.gtd.focusTaskLimit` (default 3). Read-only: SQLite
/// opened read-only, then the `data.json` mirror. Never written.
pub fn focus_limit() -> Option<u32> {
    if let Some(n) = std::env::var("INTENDWTR_FOCUS_LIMIT").ok().and_then(|v| v.parse().ok()) {
        return Some(n);
    }
    let data_dir = data_dir()?;
    let from_db = || -> Option<u32> {
        let db = open_db_readonly(&data_dir.join("mindwtr.db"))?;
        let text: String = db.query_row("SELECT data FROM settings WHERE id = 1", [], |r| r.get(0)).ok()?;
        let v: Value = serde_json::from_str(&text).ok()?;
        clamp_limit(v.pointer("/gtd/focusTaskLimit")).or(Some(3))
    };
    let from_json = || -> Option<u32> {
        let text = std::fs::read_to_string(data_dir.join("data.json")).ok()?;
        let v: Value = serde_json::from_str(&text).ok()?;
        clamp_limit(v.pointer("/settings/gtd/focusTaskLimit")).or(Some(3))
    };
    from_db().or_else(from_json)
}

/// Opens Mindwtr's SQLite store read-only. If Mindwtr is closed there may be
/// no WAL index to share, so fall back to an immutable snapshot read.
fn open_db_readonly(path: &Path) -> Option<rusqlite::Connection> {
    use rusqlite::OpenFlags;
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX | OpenFlags::SQLITE_OPEN_URI;
    if !path.exists() {
        return None;
    }
    let ok = |c: rusqlite::Connection| c.query_row("SELECT count(*) FROM tasks", [], |_| Ok(())).ok().map(|_| c);
    if let Some(c) = rusqlite::Connection::open_with_flags(path, flags).ok().and_then(ok) {
        return Some(c);
    }
    let uri = format!("file:{}?immutable=1", path.to_string_lossy().replace('\\', "/"));
    rusqlite::Connection::open_with_flags(uri, flags).ok().and_then(ok)
}

fn data_dir() -> Option<PathBuf> {
    let conn = resolve();
    if conn.overridden {
        return None;
    }
    Some(conn.config_dir?.parent()?.join("data"))
}

fn json_col(raw: Option<String>) -> Value {
    raw.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Array(vec![]))
}

/// Open tasks, projects and areas straight from Mindwtr's store, read-only,
/// for when Mindwtr (and so the Local API) isn't running. No writes, ever.
pub fn snapshot() -> Result<Value, String> {
    let dir = data_dir().ok_or("No Mindwtr data folder found")?;
    let db = open_db_readonly(&dir.join("mindwtr.db")).ok_or("Can't open Mindwtr's database read-only")?;
    let mut tasks = Vec::new();
    {
        let mut stmt = db
            .prepare(
                "SELECT id, title, status, startTime, dueDate, tags, contexts, projectId, areaId, focusOrder, \
                 isFocusedToday, createdAt, updatedAt FROM tasks \
                 WHERE deletedAt IS NULL AND purgedAt IS NULL AND status NOT IN ('done', 'archived')",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, String>(0)?,
                    "title": r.get::<_, String>(1)?,
                    "status": r.get::<_, String>(2)?,
                    "startTime": r.get::<_, Option<String>>(3)?,
                    "dueDate": r.get::<_, Option<String>>(4)?,
                    "tags": json_col(r.get::<_, Option<String>>(5)?),
                    "contexts": json_col(r.get::<_, Option<String>>(6)?),
                    "projectId": r.get::<_, Option<String>>(7)?,
                    "areaId": r.get::<_, Option<String>>(8)?,
                    "focusOrder": r.get::<_, Option<i64>>(9)?,
                    "isFocusedToday": r.get::<_, Option<i64>>(10)?.unwrap_or(0) != 0,
                    "createdAt": r.get::<_, String>(11)?,
                    "updatedAt": r.get::<_, String>(12)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            tasks.push(strip_nulls(row));
        }
    }
    let mut projects = Vec::new();
    {
        let mut stmt = db
            .prepare("SELECT id, title, status, color, orderNum, areaId FROM projects WHERE deletedAt IS NULL AND purgedAt IS NULL")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, String>(0)?, "title": r.get::<_, String>(1)?, "status": r.get::<_, String>(2)?,
                    "color": r.get::<_, String>(3)?, "order": r.get::<_, Option<i64>>(4)?, "areaId": r.get::<_, Option<String>>(5)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        projects.extend(rows.flatten().map(strip_nulls));
    }
    let mut areas = Vec::new();
    {
        let mut stmt = db
            .prepare("SELECT id, name, color, orderNum FROM areas WHERE deletedAt IS NULL")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?,
                    "color": r.get::<_, Option<String>>(2)?, "order": r.get::<_, i64>(3)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        areas.extend(rows.flatten().map(strip_nulls));
    }
    Ok(serde_json::json!({ "tasks": tasks, "projects": projects, "areas": areas }))
}

fn strip_nulls(v: Value) -> Value {
    match v {
        Value::Object(map) => Value::Object(map.into_iter().filter(|(_, v)| !v.is_null()).collect()),
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_flat_toml() {
        let t = parse_flat_toml("local_api_enabled = \"true\"\nlocal_api_port = \"3456\" # c\n[table]\nx = \"y\"\n");
        assert_eq!(t.get("local_api_enabled").map(String::as_str), Some("true"));
        assert_eq!(t.get("local_api_port").map(String::as_str), Some("3456"));
        assert!(!t.contains_key("x"));
    }

    #[test]
    fn clamps_limit() {
        assert_eq!(clamp_limit(Some(&serde_json::json!(5))), Some(5));
        assert_eq!(clamp_limit(Some(&serde_json::json!("12"))), Some(10));
        assert_eq!(clamp_limit(None), None);
    }
}
