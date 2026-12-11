mod gcal;
mod mindwtr;

use serde_json::Value;
use std::collections::BTreeMap;
use tauri::Manager;

struct Http(reqwest::Client);

#[tauri::command]
async fn mindwtr_request(
    http: tauri::State<'_, Http>,
    method: String,
    path: String,
    body: Option<Value>,
    headers: Option<BTreeMap<String, String>>,
) -> Result<mindwtr::RawResponse, String> {
    mindwtr::request(&http.0, &method, &path, body, headers.unwrap_or_default()).await
}

#[tauri::command]
fn mindwtr_connection() -> mindwtr::ConnectionInfo {
    mindwtr::connection_info()
}

#[tauri::command]
async fn mindwtr_focus_limit() -> Option<u32> {
    tauri::async_runtime::spawn_blocking(mindwtr::focus_limit).await.ok().flatten()
}

#[tauri::command]
async fn mindwtr_snapshot() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(mindwtr::snapshot).await.map_err(|e| e.to_string())?
}

// ---- Google Calendar (blocking HTTP, run off the main thread) ----

fn gcal_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

fn gclient() -> reqwest::blocking::Client {
    reqwest::blocking::Client::new()
}

#[tauri::command]
fn gcal_status(app: tauri::AppHandle) -> Result<gcal::Status, String> {
    Ok(gcal::status(&gcal_dir(&app)?))
}

#[tauri::command]
async fn gcal_sign_in(app: tauri::AppHandle) -> Result<(), String> {
    let dir = gcal_dir(&app)?;
    blocking(move || gcal::sign_in(&dir, &gclient())).await
}

#[tauri::command]
fn gcal_sign_out(app: tauri::AppHandle) -> Result<(), String> {
    gcal::sign_out(&gcal_dir(&app)?)
}

#[tauri::command]
async fn gcal_calendars(app: tauri::AppHandle) -> Result<Value, String> {
    let dir = gcal_dir(&app)?;
    blocking(move || gcal::list_calendars(&dir, &gclient())).await
}

#[tauri::command]
async fn gcal_events(app: tauri::AppHandle, calendar_ids: Vec<String>, from: String, to: String) -> Result<Value, String> {
    let dir = gcal_dir(&app)?;
    blocking(move || gcal::list_events(&dir, &gclient(), &calendar_ids, &from, &to)).await
}

#[tauri::command]
async fn gcal_update(
    app: tauri::AppHandle,
    calendar_id: String,
    event_id: String,
    title: Option<String>,
    start: Option<String>,
    end: Option<String>,
) -> Result<Value, String> {
    let dir = gcal_dir(&app)?;
    blocking(move || gcal::patch_event(&dir, &gclient(), &calendar_id, &event_id, title, start, end)).await
}

#[tauri::command]
async fn gcal_split(app: tauri::AppHandle, calendar_id: String, event_id: String, at: String) -> Result<Value, String> {
    let dir = gcal_dir(&app)?;
    blocking(move || gcal::split_event(&dir, &gclient(), &calendar_id, &event_id, &at)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client = reqwest::Client::builder()
        .no_proxy()
        .build()
        .expect("http client");
    tauri::Builder::default()
        .manage(Http(client))
        .invoke_handler(tauri::generate_handler![mindwtr_request,
            mindwtr_connection,
            mindwtr_focus_limit,
            mindwtr_snapshot,
            gcal_status,
            gcal_sign_in,
            gcal_sign_out,
            gcal_calendars,
            gcal_events,
            gcal_update,
            gcal_split
        ])
        .setup(|app| {
            // Closing the triage window while the strip is hidden would leave an
            // invisible app running; closing either window quits.
            for label in ["main", "strip"] {
                if let Some(window) = app.get_webview_window(label) {
                    let handle = app.handle().clone();
                    window.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { .. } = event {
                            handle.exit(0);
                        }
                    });
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Intendwtr");
}
