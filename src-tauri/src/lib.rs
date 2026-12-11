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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client = reqwest::Client::builder()
        .no_proxy()
        .build()
        .expect("http client");
    tauri::Builder::default()
        .manage(Http(client))
        .invoke_handler(tauri::generate_handler![mindwtr_request, mindwtr_connection, mindwtr_focus_limit, mindwtr_snapshot])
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
