use std::path::Path;
use std::process::Command;

use tauri::WebviewWindow;
use tauri_plugin_os::Version;
use window_vibrancy::{apply_acrylic, apply_blur, clear_acrylic, clear_blur};

use super::GlassStrength;

const WINDOWS_11_MIN_BUILD: u64 = 22000;

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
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
    // Dark neutral tint whose alpha increases with strength.
    match strength {
        GlassStrength::Off => None,
        GlassStrength::Light => Some((18, 20, 26, 70)),
        GlassStrength::Medium => Some((18, 20, 26, 130)),
        GlassStrength::Heavy => Some((18, 20, 26, 195)),
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("explorer")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open folder '{}': {err}", path.display()))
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
    fn tint_alpha_increases_with_strength() {
        assert!(tint_for_strength(GlassStrength::Off).is_none());
        let light = tint_for_strength(GlassStrength::Light).unwrap().3;
        let medium = tint_for_strength(GlassStrength::Medium).unwrap().3;
        let heavy = tint_for_strength(GlassStrength::Heavy).unwrap().3;
        assert!(light < medium);
        assert!(medium < heavy);
    }
}
