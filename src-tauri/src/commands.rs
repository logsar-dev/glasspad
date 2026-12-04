use tauri::WebviewWindow;

use crate::platform::{self, GlassStrength};

#[tauri::command]
pub fn set_glass_strength(window: WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    platform::apply_glass(&window, strength)
}
