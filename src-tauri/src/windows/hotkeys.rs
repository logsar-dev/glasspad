use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::store::Store;
use crate::windows::{stickies, tray};

pub const DEFAULT_HOTKEY_NEW_QUICK_NOTE: &str = "Control+Alt+KeyN";
pub const DEFAULT_HOTKEY_TOGGLE_STICKIES: &str = "Control+Alt+KeyS";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    #[serde(default = "default_new_quick_note")]
    pub new_quick_note: String,
    #[serde(default = "default_toggle_stickies")]
    pub toggle_stickies: String,
}

fn default_new_quick_note() -> String {
    DEFAULT_HOTKEY_NEW_QUICK_NOTE.to_string()
}

fn default_toggle_stickies() -> String {
    DEFAULT_HOTKEY_TOGGLE_STICKIES.to_string()
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            new_quick_note: default_new_quick_note(),
            toggle_stickies: default_toggle_stickies(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub config: HotkeyConfig,
    pub errors: Vec<String>,
}

pub fn hotkeys_from_settings(settings: Option<&Value>) -> HotkeyConfig {
    let Some(hotkeys) = settings.and_then(|v| v.get("hotkeys")) else {
        return HotkeyConfig::default();
    };
    let raw_new = hotkeys
        .get("newQuickNote")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_HOTKEY_NEW_QUICK_NOTE);
    let raw_toggle = hotkeys
        .get("toggleStickies")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_HOTKEY_TOGGLE_STICKIES);

    HotkeyConfig {
        new_quick_note: normalize_hotkey_string(raw_new)
            .unwrap_or_else(|_| DEFAULT_HOTKEY_NEW_QUICK_NOTE.to_string()),
        toggle_stickies: normalize_hotkey_string(raw_toggle)
            .unwrap_or_else(|_| DEFAULT_HOTKEY_TOGGLE_STICKIES.to_string()),
    }
}

/// Normalizes human-friendly or Tauri-format shortcut strings (e.g.
/// `Ctrl+Option+N`, `Ctrl+Alt+S`, `Control+Alt+KeyN`) into canonical
/// `global-hotkey` strings parseable by `Shortcut::parse`.
pub fn normalize_hotkey_string(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Hotkey cannot be empty.".to_string());
    }

    let mut has_ctrl = false;
    let mut has_alt = false;
    let mut has_shift = false;
    let mut has_super = false;
    let mut key_code: Option<String> = None;

    for token in trimmed.split('+').map(str::trim).filter(|t| !t.is_empty()) {
        let lower = token.to_ascii_lowercase();
        match lower.as_str() {
            "ctrl" | "control" => has_ctrl = true,
            "alt" | "option" | "opt" => has_alt = true,
            "shift" => has_shift = true,
            "cmd" | "command" | "super" | "meta" | "win" | "cmdorctrl" | "commandorcontrol" => {
                has_super = true;
            }
            _ => {
                if key_code.is_some() {
                    return Err(format!(
                        "Invalid hotkey '{trimmed}': specify only one main key."
                    ));
                }
                key_code = Some(normalize_key_token(token)?);
            }
        }
    }

    let Some(code) = key_code else {
        return Err(format!(
            "Invalid hotkey '{trimmed}': missing a main key (such as N or S)."
        ));
    };

    if !(has_ctrl || has_alt || has_shift || has_super) {
        return Err(format!(
            "Invalid hotkey '{trimmed}': include at least one modifier (Ctrl, Alt/Option, Shift, or Cmd)."
        ));
    }

    let mut parts = Vec::new();
    if has_ctrl {
        parts.push("Control".to_string());
    }
    if has_alt {
        parts.push("Alt".to_string());
    }
    if has_shift {
        parts.push("Shift".to_string());
    }
    if has_super {
        parts.push("Super".to_string());
    }
    parts.push(code);

    let normalized = parts.join("+");
    normalized
        .parse::<Shortcut>()
        .map_err(|err| format!("Invalid hotkey '{trimmed}': {err}"))?;
    Ok(normalized)
}

fn normalize_key_token(token: &str) -> Result<String, String> {
    let trimmed = token.trim();
    if trimmed.len() == 1 {
        let ch = trimmed.chars().next().unwrap_or_default();
        if ch.is_ascii_alphabetic() {
            return Ok(format!("Key{}", ch.to_ascii_uppercase()));
        }
        if ch.is_ascii_digit() {
            return Ok(format!("Digit{ch}"));
        }
    }

    let upper = trimmed.to_ascii_uppercase();
    if let Some(rest) = upper.strip_prefix("KEY") {
        if rest.len() == 1 && rest.chars().all(|c| c.is_ascii_alphabetic()) {
            return Ok(format!("Key{rest}"));
        }
    }
    if let Some(rest) = upper.strip_prefix("DIGIT") {
        if rest.len() == 1 && rest.chars().all(|c| c.is_ascii_digit()) {
            return Ok(format!("Digit{rest}"));
        }
    }
    if let Some(rest) = upper.strip_prefix('F') {
        if let Ok(n) = rest.parse::<u8>() {
            if (1..=24).contains(&n) {
                return Ok(format!("F{n}"));
            }
        }
    }

    match upper.as_str() {
        "SPACE" => Ok("Space".to_string()),
        "ENTER" | "RETURN" => Ok("Enter".to_string()),
        "TAB" => Ok("Tab".to_string()),
        "BACKSPACE" => Ok("Backspace".to_string()),
        "ESCAPE" | "ESC" => Ok("Escape".to_string()),
        "UP" | "ARROWUP" => Ok("ArrowUp".to_string()),
        "DOWN" | "ARROWDOWN" => Ok("ArrowDown".to_string()),
        "LEFT" | "ARROWLEFT" => Ok("ArrowLeft".to_string()),
        "RIGHT" | "ARROWRIGHT" => Ok("ArrowRight".to_string()),
        _ => Err(format!("Unsupported hotkey key '{trimmed}'.")),
    }
}

/// Unregisters previous global shortcuts and registers the provided config.
/// Returns human-readable error strings if either hotkey is already taken by
/// another application.
pub fn apply_hotkeys(app: &AppHandle, config: &HotkeyConfig) -> Result<HotkeyStatus, String> {
    let normalized_new = normalize_hotkey_string(&config.new_quick_note)?;
    let normalized_toggle = normalize_hotkey_string(&config.toggle_stickies)?;

    if normalized_new == normalized_toggle {
        return Err(
            "New quick note and Show/Hide stickies must use different hotkeys.".to_string(),
        );
    }

    let new_shortcut: Shortcut = normalized_new
        .parse()
        .map_err(|err| format!("Invalid new quick note hotkey: {err}"))?;
    let toggle_shortcut: Shortcut = normalized_toggle
        .parse()
        .map_err(|err| format!("Invalid toggle stickies hotkey: {err}"))?;

    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let mut errors = Vec::new();

    if let Err(err) = manager.on_shortcut(new_shortcut, |app_handle, _shortcut, event| {
        if event.state() != ShortcutState::Pressed {
            return;
        }
        let handle = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            if let Some(store) = handle.try_state::<Arc<Store>>() {
                if let Err(create_err) = stickies::create_quick_sticky_note(&handle, store.inner())
                {
                    eprintln!("Glass Notes: quick note hotkey failed: {create_err}");
                } else {
                    tray::refresh_tray_menu(&handle);
                }
            }
        });
    }) {
        errors.push(format!(
            "Could not register New Quick Note hotkey '{normalized_new}' — it may already be in use by another app ({err})."
        ));
    }

    if let Err(err) = manager.on_shortcut(toggle_shortcut, |app_handle, _shortcut, event| {
        if event.state() != ShortcutState::Pressed {
            return;
        }
        let handle = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            if let Some(store) = handle.try_state::<Arc<Store>>() {
                if let Err(toggle_err) =
                    stickies::toggle_all_stickies_visibility(&handle, store.inner())
                {
                    eprintln!("Glass Notes: toggle stickies hotkey failed: {toggle_err}");
                }
            }
        });
    }) {
        errors.push(format!(
            "Could not register Show/Hide Stickies hotkey '{normalized_toggle}' — it may already be in use by another app ({err})."
        ));
    }

    Ok(HotkeyStatus {
        config: HotkeyConfig {
            new_quick_note: normalized_new,
            toggle_stickies: normalized_toggle,
        },
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_user_and_canonical_hotkey_strings() {
        assert_eq!(
            normalize_hotkey_string("Ctrl+Option+N").unwrap(),
            "Control+Alt+KeyN"
        );
        assert_eq!(
            normalize_hotkey_string("Ctrl+Alt+S").unwrap(),
            "Control+Alt+KeyS"
        );
        assert_eq!(
            normalize_hotkey_string("Control+Alt+KeyN").unwrap(),
            "Control+Alt+KeyN"
        );
        assert_eq!(
            normalize_hotkey_string("Cmd+Shift+5").unwrap(),
            "Shift+Super+Digit5"
        );
        assert_eq!(normalize_hotkey_string("Alt+F12").unwrap(), "Alt+F12");
    }

    #[test]
    fn rejects_invalid_or_modifierless_hotkeys() {
        assert!(normalize_hotkey_string("").is_err());
        assert!(normalize_hotkey_string("N").is_err());
        assert!(normalize_hotkey_string("Ctrl+Alt").is_err());
        assert!(normalize_hotkey_string("Ctrl+A+B").is_err());
    }

    #[test]
    fn extracts_hotkeys_from_settings_with_defaults() {
        assert_eq!(hotkeys_from_settings(None), HotkeyConfig::default());
        assert_eq!(
            hotkeys_from_settings(Some(&json!({
                "hotkeys": {
                    "newQuickNote": "Ctrl+Option+K",
                    "toggleStickies": "invalid"
                }
            }))),
            HotkeyConfig {
                new_quick_note: "Control+Alt+KeyK".to_string(),
                toggle_stickies: DEFAULT_HOTKEY_TOGGLE_STICKIES.to_string(),
            }
        );
    }
}
