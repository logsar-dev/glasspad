use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

use crate::events::APP_UPDATE_AVAILABLE;

pub const APP_NAME: &str = "Glass Notes";
pub const RELEASES_URL: &str = "https://github.com/logsar-dev/glasspad/releases";
pub const UPDATE_CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const INITIAL_UPDATE_CHECK_DELAY: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub releases_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub body: Option<String>,
    pub date: Option<String>,
}

pub fn app_info() -> AppInfo {
    AppInfo {
        name: APP_NAME.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        releases_url: RELEASES_URL.to_string(),
    }
}

pub async fn check_for_update(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = app
        .updater()
        .map_err(|err| format!("Updater is not configured: {err}"))?;

    let update = updater
        .check()
        .await
        .map_err(|err| format!("Failed to check for updates: {err}"))?;

    Ok(update.map(|u| UpdateInfo {
        version: u.version,
        current_version: u.current_version,
        body: u.body,
        date: u.date.map(|d| d.to_string()),
    }))
}

pub async fn install_available_update(app: &AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|err| format!("Updater is not configured: {err}"))?;

    let update = updater
        .check()
        .await
        .map_err(|err| format!("Failed to check for updates: {err}"))?
        .ok_or_else(|| "No update is currently available.".to_string())?;

    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|err| format!("Failed to download and install update: {err}"))?;

    app.restart();
}

/// Checks for updates once shortly after launch and every 6 hours thereafter.
/// Emits `app:update-available` so the UI asks the user before installing.
pub fn start_background_update_checker(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut first_run = true;
        loop {
            let delay = if first_run {
                first_run = false;
                INITIAL_UPDATE_CHECK_DELAY
            } else {
                UPDATE_CHECK_INTERVAL
            };
            let _ = tauri::async_runtime::spawn_blocking(move || {
                std::thread::sleep(delay);
            })
            .await;

            match check_for_update(&app).await {
                Ok(Some(info)) => {
                    if let Err(err) = app.emit(APP_UPDATE_AVAILABLE, info) {
                        eprintln!("Glass Notes: failed to emit {APP_UPDATE_AVAILABLE}: {err}");
                    }
                }
                Ok(None) => {}
                Err(err) => {
                    eprintln!("Glass Notes: background update check skipped: {err}");
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_app_info_and_six_hour_update_interval() {
        let info = app_info();
        assert_eq!(info.name, "Glass Notes");
        assert!(!info.version.is_empty());
        assert_eq!(
            info.releases_url,
            "https://github.com/logsar-dev/glasspad/releases"
        );
        assert_eq!(UPDATE_CHECK_INTERVAL, Duration::from_secs(21_600));
    }
}
