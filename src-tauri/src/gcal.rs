//! Google Calendar: OAuth for an installed app (loopback redirect + PKCE),
//! listing today's events and editing work blocks.
//!
//! Files (in the app's config dir, never in the repo):
//!   credentials.json  the "Desktop app" OAuth client Emily downloads
//!   google-token.json refresh + access token after signing in
//!
//! Recurring events are listed with singleEvents=true, so every occurrence has
//! its own id; editing that id changes only that occurrence.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SCOPES: &str = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const API: &str = "https://www.googleapis.com/calendar/v3";

#[derive(Deserialize)]
struct ClientFile {
    installed: Option<Client>,
    web: Option<Client>,
}

#[derive(Deserialize, Clone)]
struct Client {
    client_id: String,
    client_secret: Option<String>,
    auth_uri: Option<String>,
    token_uri: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct Token {
    access_token: String,
    refresh_token: Option<String>,
    /// Unix seconds.
    expires_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub has_credentials: bool,
    pub signed_in: bool,
    pub credentials_path: String,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn credentials_path(dir: &Path) -> PathBuf {
    dir.join("credentials.json")
}
fn token_path(dir: &Path) -> PathBuf {
    dir.join("google-token.json")
}

fn client(dir: &Path) -> Result<Client, String> {
    let text = std::fs::read_to_string(credentials_path(dir))
        .map_err(|_| format!("Put credentials.json in {}", dir.display()))?;
    let file: ClientFile = serde_json::from_str(&text).map_err(|e| format!("credentials.json: {e}"))?;
    file.installed.or(file.web).ok_or_else(|| "credentials.json has no \"installed\" client".into())
}

pub fn status(dir: &Path) -> Status {
    Status {
        has_credentials: credentials_path(dir).exists(),
        signed_in: token_path(dir).exists(),
        credentials_path: credentials_path(dir).to_string_lossy().to_string(),
    }
}

fn random_string(len: usize) -> String {
    // Not security-critical beyond PKCE/state; mix time and address entropy.
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    let mut out = String::with_capacity(len);
    while out.len() < len {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos());
        let mut v = h.finish();
        for _ in 0..8 {
            out.push(CHARS[(v % CHARS.len() as u64) as usize] as char);
            v /= CHARS.len() as u64;
        }
    }
    out.truncate(len);
    out
}

fn sha256_b64url(input: &str) -> String {
    use base64::Engine;
    use sha2::Digest;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(sha2::Sha256::digest(input.as_bytes()))
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn query_param(query: &str, name: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == name).then(|| {
            let mut bytes = Vec::new();
            let raw = v.replace('+', " ");
            let b = raw.as_bytes();
            let mut i = 0;
            while i < b.len() {
                if b[i] == b'%' && i + 2 < b.len() {
                    if let Ok(x) = u8::from_str_radix(&raw[i + 1..i + 3], 16) {
                        bytes.push(x);
                        i += 3;
                        continue;
                    }
                }
                bytes.push(b[i]);
                i += 1;
            }
            String::from_utf8_lossy(&bytes).to_string()
        })
    })
}

fn open_browser(url: &str) {
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    }
}

/// Opens Google's consent page in the browser and waits (up to 5 min) for the
/// redirect to a one-off loopback port. Blocking: run off the main thread.
pub fn sign_in(dir: &Path, http: &reqwest::blocking::Client) -> Result<(), String> {
    let c = client(dir)?;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let verifier = random_string(64);
    let state = random_string(24);
    let auth = c.auth_uri.clone().unwrap_or_else(|| "https://accounts.google.com/o/oauth2/v2/auth".into());
    let url = format!(
        "{auth}?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&state={}&access_type=offline&prompt=consent",
        url_encode(&c.client_id),
        url_encode(&redirect),
        url_encode(SCOPES),
        sha256_b64url(&verifier),
        state
    );
    open_browser(&url);

    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = SystemTime::now() + Duration::from_secs(300);
    let code = loop {
        if SystemTime::now() > deadline {
            return Err("Sign-in timed out".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                stream.set_nonblocking(false).ok();
                stream.set_read_timeout(Some(Duration::from_secs(5))).ok();
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let path = req.split_whitespace().nth(1).unwrap_or("/");
                let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
                let ok = query_param(query, "state").as_deref() == Some(state.as_str());
                let code = query_param(query, "code").filter(|_| ok);
                let body = if code.is_some() {
                    "Intendwtr is connected to Google Calendar. You can close this tab."
                } else {
                    "Sign-in didn't work. Go back to Intendwtr and try again."
                };
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                if let Some(code) = code {
                    break code;
                }
                if query_param(query, "error").is_some() {
                    return Err("Google sign-in was cancelled".into());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(150)),
            Err(e) => return Err(e.to_string()),
        }
    };

    let token_uri = c.token_uri.clone().unwrap_or_else(|| "https://oauth2.googleapis.com/token".into());
    let mut form = vec![
        ("code", code),
        ("client_id", c.client_id.clone()),
        ("redirect_uri", redirect),
        ("grant_type", "authorization_code".into()),
        ("code_verifier", verifier),
    ];
    if let Some(secret) = c.client_secret.clone() {
        form.push(("client_secret", secret));
    }
    let res: Value = http.post(token_uri).form(&form).send().map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())?;
    let token = token_from(&res, None)?;
    save_token(dir, &token)
}

fn token_from(res: &Value, old_refresh: Option<String>) -> Result<Token, String> {
    let access = res["access_token"].as_str().ok_or_else(|| format!("Google: {}", res["error_description"].as_str().or(res["error"].as_str()).unwrap_or("no token")))?;
    Ok(Token {
        access_token: access.into(),
        refresh_token: res["refresh_token"].as_str().map(String::from).or(old_refresh),
        expires_at: now() + res["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60),
    })
}

fn save_token(dir: &Path, token: &Token) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::fs::write(token_path(dir), serde_json::to_vec_pretty(token).unwrap()).map_err(|e| e.to_string())
}

pub fn sign_out(dir: &Path) -> Result<(), String> {
    let _ = std::fs::remove_file(token_path(dir));
    Ok(())
}

fn access_token(dir: &Path, http: &reqwest::blocking::Client) -> Result<String, String> {
    let text = std::fs::read_to_string(token_path(dir)).map_err(|_| "Not signed in to Google".to_string())?;
    let token: Token = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if token.expires_at > now() {
        return Ok(token.access_token);
    }
    let refresh = token.refresh_token.clone().ok_or("Google sign-in expired; sign in again")?;
    let c = client(dir)?;
    let mut form = vec![("refresh_token", refresh.clone()), ("client_id", c.client_id.clone()), ("grant_type", "refresh_token".into())];
    if let Some(secret) = c.client_secret.clone() {
        form.push(("client_secret", secret));
    }
    let token_uri = c.token_uri.unwrap_or_else(|| "https://oauth2.googleapis.com/token".into());
    let res: Value = http.post(token_uri).form(&form).send().map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())?;
    let fresh = token_from(&res, Some(refresh))?;
    save_token(dir, &fresh)?;
    Ok(fresh.access_token)
}

fn call(dir: &Path, http: &reqwest::blocking::Client, method: reqwest::Method, url: &str, body: Option<Value>) -> Result<Value, String> {
    let token = access_token(dir, http)?;
    let mut req = http.request(method, url).bearer_auth(token).timeout(Duration::from_secs(15));
    if let Some(b) = body {
        req = req.json(&b);
    }
    let res = req.send().map_err(|e| e.to_string())?;
    let status = res.status();
    let value: Value = res.json().unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(format!("Google Calendar: {}", value["error"]["message"].as_str().unwrap_or(status.as_str())));
    }
    Ok(value)
}

pub fn list_calendars(dir: &Path, http: &reqwest::blocking::Client) -> Result<Value, String> {
    let v = call(dir, http, reqwest::Method::GET, &format!("{API}/users/me/calendarList?minAccessRole=reader"), None)?;
    let items = v["items"].as_array().cloned().unwrap_or_default();
    Ok(Value::Array(
        items
            .into_iter()
            .map(|c| json!({
                "id": c["id"], "name": c["summaryOverride"].as_str().or(c["summary"].as_str()),
                "color": c["backgroundColor"], "primary": c["primary"].as_bool().unwrap_or(false),
                "writable": matches!(c["accessRole"].as_str(), Some("owner" | "writer")),
            }))
            .collect(),
    ))
}

/// Events between two RFC 3339 instants (the frontend passes local today).
pub fn list_events(dir: &Path, http: &reqwest::blocking::Client, calendar_ids: &[String], from: &str, to: &str) -> Result<Value, String> {
    let mut out = Vec::new();
    for id in calendar_ids {
        let url = format!(
            "{API}/calendars/{}/events?singleEvents=true&orderBy=startTime&timeMin={}&timeMax={}&maxResults=100",
            url_encode(id),
            url_encode(from),
            url_encode(to)
        );
        let v = call(dir, http, reqwest::Method::GET, &url, None)?;
        for e in v["items"].as_array().cloned().unwrap_or_default() {
            if e["status"] == "cancelled" {
                continue;
            }
            out.push(json!({
                "id": e["id"], "calendarId": id, "title": e["summary"].as_str().unwrap_or("(no title)"),
                "start": e["start"]["dateTime"].as_str().or(e["start"]["date"].as_str()),
                "end": e["end"]["dateTime"].as_str().or(e["end"]["date"].as_str()),
                "allDay": e["start"]["date"].is_string(),
                "recurring": e["recurringEventId"].is_string(),
            }));
        }
    }
    Ok(Value::Array(out))
}

pub fn patch_event(dir: &Path, http: &reqwest::blocking::Client, calendar_id: &str, event_id: &str, title: Option<String>, start: Option<String>, end: Option<String>) -> Result<Value, String> {
    let mut body = serde_json::Map::new();
    if let Some(t) = title {
        body.insert("summary".into(), json!(t));
    }
    if let Some(s) = start {
        body.insert("start".into(), json!({ "dateTime": s }));
    }
    if let Some(e) = end {
        body.insert("end".into(), json!({ "dateTime": e }));
    }
    let url = format!("{API}/calendars/{}/events/{}", url_encode(calendar_id), url_encode(event_id));
    call(dir, http, reqwest::Method::PATCH, &url, Some(Value::Object(body)))
}

/// Split: the original ends at `at`; a copy (title, description, colour,
/// location) runs from `at` to the original end. For a recurring event only
/// this occurrence is shortened, and the copy is a one-off event.
pub fn split_event(dir: &Path, http: &reqwest::blocking::Client, calendar_id: &str, event_id: &str, at: &str) -> Result<Value, String> {
    let url = format!("{API}/calendars/{}/events/{}", url_encode(calendar_id), url_encode(event_id));
    let original = call(dir, http, reqwest::Method::GET, &url, None)?;
    let end = original["end"].clone();
    let mut copy = serde_json::Map::new();
    for key in ["summary", "description", "colorId", "location", "transparency", "visibility"] {
        if !original[key].is_null() {
            copy.insert(key.into(), original[key].clone());
        }
    }
    let at_time = |tz: &Value| {
        let mut m = serde_json::Map::new();
        m.insert("dateTime".into(), json!(at));
        if tz.is_string() {
            m.insert("timeZone".into(), tz.clone());
        }
        Value::Object(m)
    };
    copy.insert("start".into(), at_time(&original["start"]["timeZone"]));
    copy.insert("end".into(), end);
    call(dir, http, reqwest::Method::PATCH, &url, Some(json!({ "end": at_time(&original["end"]["timeZone"]) })))?;
    call(dir, http, reqwest::Method::POST, &format!("{API}/calendars/{}/events", url_encode(calendar_id)), Some(Value::Object(copy)))
}
