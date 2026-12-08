use std::fmt;
use std::path::{Path, PathBuf};
use std::str::FromStr;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Builder, Runtime, WebviewWindow};

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "windows")]
mod windows;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GlassStrength {
    #[default]
    Off,
    Light,
    Medium,
    Heavy,
}

impl fmt::Display for GlassStrength {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let label = match self {
            Self::Off => "off",
            Self::Light => "light",
            Self::Medium => "medium",
            Self::Heavy => "heavy",
        };
        f.write_str(label)
    }
}

impl FromStr for GlassStrength {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "off" | "clear" => Ok(Self::Off),
            "light" => Ok(Self::Light),
            "medium" => Ok(Self::Medium),
            "heavy" => Ok(Self::Heavy),
            other => Err(format!(
                "Invalid glass strength '{other}'; expected one of: off, light, medium, heavy"
            )),
        }
    }
}

/// Returns true when running on macOS (kept behind `platform/` so OS checks
/// never leak into shared modules).
pub fn is_macos() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos::is_macos()
    }

    #[cfg(target_os = "windows")]
    {
        windows::is_macos()
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

/// Returns true when left-clicking the tray icon should toggle the notes panel
/// on mouse-up rather than mouse-down (Windows taskbar releases focus on up).
pub fn tray_toggle_on_mouse_up() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos::tray_toggle_on_mouse_up()
    }

    #[cfg(target_os = "windows")]
    {
        windows::tray_toggle_on_mouse_up()
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        true
    }
}

/// Registers OS-specific plugins (such as `tauri-nspanel` on macOS) without
/// leaking platform `#[cfg]` checks outside `platform/`.
pub fn init_plugins<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    #[cfg(target_os = "macos")]
    {
        macos::init_plugins(builder)
    }

    #[cfg(target_os = "windows")]
    {
        windows::init_plugins(builder)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        builder
    }
}

/// Extracts `glassStrength` from the persisted `workspace.settings` JSON object,
/// falling back to `GlassStrength::Off` (labeled "Clear" in the UI).
pub fn glass_strength_from_settings(settings: Option<&Value>) -> GlassStrength {
    settings
        .and_then(|value| value.get("glassStrength"))
        .and_then(Value::as_str)
        .and_then(|raw| raw.parse::<GlassStrength>().ok())
        .unwrap_or_default()
}

pub fn hide_dock_icon_from_settings(settings: Option<&Value>) -> bool {
    settings
        .and_then(|value| value.get("hideDockIcon"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

pub fn hide_from_screen_sharing_from_settings(settings: Option<&Value>) -> bool {
    settings
        .and_then(|value| value.get("hideFromScreenSharing"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::apply_glass(window, strength)
    }

    #[cfg(target_os = "windows")]
    {
        windows::apply_glass(window, strength)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (window, strength);
        Err("Native glass is only supported on macOS and Windows".to_string())
    }
}

/// Toggles native floating / always-on-top panel behaviour for a window.
pub fn set_floating(window: &WebviewWindow, floating: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::set_floating(window, floating)
    }

    #[cfg(target_os = "windows")]
    {
        windows::set_floating(window, floating)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (window, floating);
        Err("Floating mode is only supported on macOS and Windows".to_string())
    }
}

/// Notifies the platform layer that a window moved (used by Windows Acrylic
/// drag workaround; no-op on macOS).
pub fn handle_window_moved(window: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        macos::handle_window_moved(window);
    }

    #[cfg(target_os = "windows")]
    {
        windows::handle_window_moved(window);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window;
    }
}

/// Returns the default OS app data directory for early startup initialization
/// (such as installing the panic hook before Tauri resolves `app_data_dir()`).
pub fn default_app_data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        macos::default_app_data_dir()
    }

    #[cfg(target_os = "windows")]
    {
        windows::default_app_data_dir()
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

/// Prepares a newly-created window for floating panel transitions before its
/// first display cycle (macOS: one-time `NSPanel` class setup before AppKit KVO
/// attaches; Windows: no-op).
pub fn prepare_panel(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::prepare_panel(window)
    }

    #[cfg(target_os = "windows")]
    {
        windows::prepare_panel(window)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window;
        Ok(())
    }
}

/// Safely restores a window's native class and attributes before it is closed
/// or destroyed (macOS `NSPanel` teardown; no-op on Windows).
pub fn release_panel(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::release_panel(window)
    }

    #[cfg(target_os = "windows")]
    {
        windows::release_panel(window)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window;
        Ok(())
    }
}

/// Returns true when the OS asks the app to reopen its main window because the
/// user clicked the app icon while no windows were visible (macOS Dock reopen).
pub fn is_reopen_without_visible_windows(event: &tauri::RunEvent) -> bool {
    #[cfg(target_os = "macos")]
    {
        macos::is_reopen_without_visible_windows(event)
    }

    #[cfg(target_os = "windows")]
    {
        windows::is_reopen_without_visible_windows(event)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = event;
        false
    }
}

/// Cleans up any per-window platform state when a window is destroyed.
pub fn clear_window_state(label: &str) {
    #[cfg(target_os = "macos")]
    {
        macos::clear_window_state(label);
    }

    #[cfg(target_os = "windows")]
    {
        windows::clear_window_state(label);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = label;
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::open_folder(path)
    }

    #[cfg(target_os = "windows")]
    {
        windows::open_folder(path)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        Err("Opening folders is only supported on macOS and Windows".to_string())
    }
}

pub fn open_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("Only https:// links can be opened.".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        macos::open_url(trimmed)
    }

    #[cfg(target_os = "windows")]
    {
        windows::open_url(trimmed)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = trimmed;
        Err("Opening links is only supported on macOS and Windows".to_string())
    }
}

/// Shows or hides the Dock icon on macOS (`ActivationPolicy::Regular` vs
/// `Accessory`). No-op on Windows.
pub fn set_dock_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::set_dock_visible(app, visible)
    }

    #[cfg(target_os = "windows")]
    {
        windows::set_dock_visible(app, visible)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, visible);
        Ok(())
    }
}

/// Excludes a window from screen capture / screen sharing (`NSWindowSharingNone`
/// on macOS, `WDA_EXCLUDEFROMCAPTURE` on Windows 10 2004+).
pub fn set_content_protected(window: &WebviewWindow, protected: bool) -> Result<(), String> {
    window
        .set_content_protected(protected)
        .map_err(|err| format!("Failed to update screen-sharing protection: {err}"))
}

/// Enables or disables click-through (ignoring pointer events) on a window.
pub fn set_click_through(window: &WebviewWindow, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|err| format!("Failed to update click-through mode: {err}"))
}

pub fn tray_icon_bytes() -> &'static [u8] {
    #[cfg(target_os = "macos")]
    {
        macos::tray_icon_bytes()
    }

    #[cfg(target_os = "windows")]
    {
        windows::tray_icon_bytes()
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        include_bytes!("../../icons/32x32.png")
    }
}

pub fn tray_icon_as_template() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos::tray_icon_as_template()
    }

    #[cfg(target_os = "windows")]
    {
        windows::tray_icon_as_template()
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        false
    }
}

/// Focuses a floating panel or sticky without pulling the main window forward
/// on macOS.
pub fn focus_floating_window(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::focus_floating_window(window)
    }

    #[cfg(target_os = "windows")]
    {
        windows::focus_floating_window(window)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        window
            .set_focus()
            .map_err(|err| format!("Failed to focus window '{}': {err}", window.label()))
    }
}

/// Hides a floating panel cleanly across platforms.
pub fn hide_floating_window(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::hide_floating_window(window)
    }

    #[cfg(target_os = "windows")]
    {
        windows::hide_floating_window(window)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        window
            .hide()
            .map_err(|err| format!("Failed to hide window '{}': {err}", window.label()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_glass_strength_case_insensitively() {
        assert_eq!("off".parse::<GlassStrength>(), Ok(GlassStrength::Off));
        assert_eq!("Clear".parse::<GlassStrength>(), Ok(GlassStrength::Off));
        assert_eq!("Light".parse::<GlassStrength>(), Ok(GlassStrength::Light));
        assert_eq!(
            "  MEDIUM ".parse::<GlassStrength>(),
            Ok(GlassStrength::Medium)
        );
        assert_eq!("HEAVY".parse::<GlassStrength>(), Ok(GlassStrength::Heavy));
    }

    #[test]
    fn rejects_unknown_glass_strength() {
        let err = "ultra".parse::<GlassStrength>().unwrap_err();
        assert!(err.contains("ultra"));
    }

    #[test]
    fn round_trips_display_parse_and_serde_json() {
        assert_eq!(GlassStrength::default(), GlassStrength::Off);

        for strength in [
            GlassStrength::Off,
            GlassStrength::Light,
            GlassStrength::Medium,
            GlassStrength::Heavy,
        ] {
            assert_eq!(strength.to_string().parse::<GlassStrength>(), Ok(strength));
            let encoded = serde_json::to_string(&strength).unwrap();
            let decoded: GlassStrength = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, strength);
        }
    }

    #[test]
    fn reads_glass_strength_from_workspace_settings_with_off_default() {
        assert_eq!(glass_strength_from_settings(None), GlassStrength::Off);
        assert_eq!(
            glass_strength_from_settings(Some(&json!({}))),
            GlassStrength::Off
        );
        assert_eq!(
            glass_strength_from_settings(Some(&json!({ "glassStrength": "off" }))),
            GlassStrength::Off
        );
        assert_eq!(
            glass_strength_from_settings(Some(&json!({ "glassStrength": "heavy" }))),
            GlassStrength::Heavy
        );
        assert_eq!(
            glass_strength_from_settings(Some(&json!({ "glassStrength": "invalid" }))),
            GlassStrength::Off
        );
    }
}
