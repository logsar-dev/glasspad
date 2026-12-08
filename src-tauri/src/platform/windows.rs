use std::collections::HashMap;
use std::ffi::c_void;
use std::mem::size_of;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Builder, Runtime, WebviewWindow};
use tauri_plugin_os::Version;
use window_vibrancy::{apply_acrylic, apply_blur, clear_acrylic, clear_blur};

use super::GlassStrength;

const APP_IDENTIFIER: &str = "app.glassnotes.desktop";
const WINDOWS_11_MIN_BUILD: u64 = 22000;
const DRAG_RESTORE_DELAY: Duration = Duration::from_millis(150);

// Win32 DWM attribute constants for Windows 11 native rounded corners.
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWCP_ROUND: u32 = 2;

#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut c_void,
        dw_attribute: u32,
        pv_attribute: *const c_void,
        cb_attribute: u32,
    ) -> i32;
}

#[derive(Debug, Clone, Copy, Default)]
struct WindowGlassState {
    strength: GlassStrength,
    suspended_for_drag: bool,
    move_generation: u64,
}

static WINDOW_STATES: LazyLock<Mutex<HashMap<String, WindowGlassState>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn is_macos() -> bool {
    false
}

pub fn tray_toggle_on_mouse_up() -> bool {
    // On Windows, toggling on MouseButtonState::Up prevents WM_LBUTTONUP over
    // the taskbar from stealing focus immediately after the panel opens.
    true
}

pub fn default_app_data_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|appdata| PathBuf::from(appdata).join(APP_IDENTIFIER))
}

pub fn init_plugins<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder
}

/// Applies Windows 11 native DWM rounded corners to undecorated glass windows
/// (`main`, stickies, and the tray notes panel). No-op on Windows 10.
pub fn prepare_panel(window: &WebviewWindow) -> Result<(), String> {
    if !is_windows_11(&tauri_plugin_os::version()) {
        return Ok(());
    }

    let hwnd = window
        .hwnd()
        .map_err(|err| format!("Failed to access HWND for '{}': {err}", window.label()))?;
    let preference = DWMWCP_ROUND;
    let hr = unsafe {
        DwmSetWindowAttribute(
            hwnd.0,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&preference as *const u32).cast::<c_void>(),
            size_of::<u32>() as u32,
        )
    };
    if hr < 0 {
        return Err(format!(
            "DwmSetWindowAttribute(DWMWA_WINDOW_CORNER_PREFERENCE) failed for '{}' (HRESULT 0x{:08x})",
            window.label(),
            hr as u32
        ));
    }
    Ok(())
}

pub fn release_panel(_window: &WebviewWindow) -> Result<(), String> {
    Ok(())
}

pub fn set_floating(window: &WebviewWindow, floating: bool) -> Result<(), String> {
    window
        .set_always_on_top(floating)
        .map_err(|err| format!("Failed to update Windows always-on-top state: {err}"))?;
    // Keep the floating main window visible in the Windows taskbar without
    // overriding skip_taskbar(true) on the tray notes panel.
    if window.label() == "main" {
        window
            .set_skip_taskbar(false)
            .map_err(|err| format!("Failed to keep Windows taskbar presence: {err}"))?;
    }
    Ok(())
}

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    {
        let mut states = match WINDOW_STATES.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let entry = states.entry(window.label().to_string()).or_default();
        entry.strength = strength;
        entry.suspended_for_drag = false;
        entry.move_generation = entry.move_generation.wrapping_add(1);
    }

    apply_effect_only(window, strength)
}

/// Suspends Windows Acrylic/blur to tint-only while the window is being moved,
/// then restores the configured strength 150 ms after the last move event.
pub fn handle_window_moved(window: &WebviewWindow) {
    let label = window.label().to_string();
    let (should_clear, generation) = {
        let mut states = match WINDOW_STATES.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let Some(entry) = states.get_mut(&label) else {
            return;
        };
        if entry.strength == GlassStrength::Off {
            return;
        }
        entry.move_generation = entry.move_generation.wrapping_add(1);
        let generation = entry.move_generation;
        let should_clear = !entry.suspended_for_drag;
        entry.suspended_for_drag = true;
        (should_clear, generation)
    };

    if should_clear {
        let _ = apply_effect_only(window, GlassStrength::Off);
    }

    let win = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(DRAG_RESTORE_DELAY);
        let strength_to_restore = {
            let mut states = match WINDOW_STATES.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            let Some(entry) = states.get_mut(&label) else {
                return;
            };
            if entry.move_generation != generation || !entry.suspended_for_drag {
                return;
            }
            entry.suspended_for_drag = false;
            entry.strength
        };

        if strength_to_restore != GlassStrength::Off {
            let win_for_ui = win.clone();
            let _ = win.run_on_main_thread(move || {
                let _ = apply_effect_only(&win_for_ui, strength_to_restore);
            });
        }
    });
}

pub fn is_reopen_without_visible_windows(_event: &tauri::RunEvent) -> bool {
    false
}

pub fn clear_window_state(label: &str) {
    let mut states = match WINDOW_STATES.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    states.remove(label);
}

fn apply_effect_only(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    let win11 = is_windows_11(&tauri_plugin_os::version());

    match tint_for_strength(strength) {
        None => {
            if win11 {
                clear_acrylic(window)
                    .map_err(|err| format!("Failed to clear Windows Acrylic effect: {err}"))
            } else {
                clear_blur(window)
                    .map_err(|err| format!("Failed to clear Windows blur effect: {err}"))
            }
        }
        Some(tint) => {
            if win11 {
                apply_acrylic(window, Some(tint))
                    .map_err(|err| format!("Failed to apply Windows Acrylic effect: {err}"))
            } else {
                apply_blur(window, Some(tint))
                    .map_err(|err| format!("Failed to apply Windows blur effect: {err}"))
            }
        }
    }
}

fn is_windows_11(version: &Version) -> bool {
    match version {
        Version::Semantic(major, _minor, build) => {
            *major > 10 || (*major == 10 && *build >= WINDOWS_11_MIN_BUILD)
        }
        _ => false,
    }
}

fn tint_for_strength(strength: GlassStrength) -> Option<(u8, u8, u8, u8)> {
    // Near-transparent neutral tint whose alpha rises gently with strength so
    // the CSS --surface-tint layer controls theme color and Surface Opacity
    // without double-tinting or clashing with Light Glass.
    match strength {
        GlassStrength::Off => None,
        GlassStrength::Light => Some((128, 128, 128, 1)),
        GlassStrength::Medium => Some((128, 128, 128, 14)),
        GlassStrength::Heavy => Some((128, 128, 128, 28)),
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("explorer")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open folder '{}': {err}", path.display()))
}

pub fn open_url(url: &str) -> Result<(), String> {
    Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open URL '{url}': {err}"))
}

pub fn set_dock_visible(_app: &AppHandle, _visible: bool) -> Result<(), String> {
    Ok(())
}

pub fn tray_icon_bytes() -> &'static [u8] {
    include_bytes!("../../icons/32x32.png")
}

pub fn tray_icon_as_template() -> bool {
    false
}

pub fn focus_floating_window(window: &WebviewWindow) -> Result<(), String> {
    window
        .set_focus()
        .map_err(|err| format!("Failed to focus window '{}': {err}", window.label()))
}

pub fn hide_floating_window(window: &WebviewWindow) -> Result<(), String> {
    window
        .hide()
        .map_err(|err| format!("Failed to hide window '{}': {err}", window.label()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_windows_11_by_build_number() {
        assert!(!is_windows_11(&Version::Semantic(10, 0, 19045)));
        assert!(is_windows_11(&Version::Semantic(10, 0, 22000)));
        assert!(is_windows_11(&Version::Semantic(10, 0, 22631)));
        assert!(is_windows_11(&Version::Semantic(11, 0, 0)));
    }

    #[test]
    fn tint_alpha_stays_near_transparent_and_increases_with_strength() {
        assert!(tint_for_strength(GlassStrength::Off).is_none());
        let light = tint_for_strength(GlassStrength::Light).unwrap().3;
        let medium = tint_for_strength(GlassStrength::Medium).unwrap().3;
        let heavy = tint_for_strength(GlassStrength::Heavy).unwrap().3;
        assert!(light >= 1);
        assert!(light < medium);
        assert!(medium < heavy);
        assert!(heavy <= 32);
    }

    #[test]
    fn uses_mouse_up_for_windows_tray_toggle_and_non_macos_identity() {
        assert!(!is_macos());
        assert!(tray_toggle_on_mouse_up());
    }
}
