use std::path::Path;
use std::process::Command;
use std::sync::mpsc;

use tauri::WebviewWindow;
use window_vibrancy::{
    apply_vibrancy, clear_vibrancy, Error, NSVisualEffectMaterial, NSVisualEffectState,
};

use super::GlassStrength;

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    match apply_glass_direct(window, strength) {
        Ok(()) => Ok(()),
        Err(Error::NotMainThread(_)) => {
            // AppKit visual effect views must be mutated on the main thread.
            let win = window.clone();
            let (tx, rx) = mpsc::channel();
            window
                .run_on_main_thread(move || {
                    let result = apply_glass_direct(&win, strength)
                        .map_err(|err| format!("Failed to update macOS glass effect: {err}"));
                    let _ = tx.send(result);
                })
                .map_err(|err| format!("Failed to dispatch macOS glass update: {err}"))?;

            rx.recv()
                .map_err(|err| format!("Failed to receive macOS glass result: {err}"))?
        }
        Err(err) => Err(format!("Failed to update macOS glass effect: {err}")),
    }
}

fn apply_glass_direct(window: &WebviewWindow, strength: GlassStrength) -> Result<(), Error> {
    match strength {
        GlassStrength::Off => clear_vibrancy(window).map(|_| ()),
        GlassStrength::Light => apply_material(window, NSVisualEffectMaterial::Popover),
        GlassStrength::Medium => apply_material(window, NSVisualEffectMaterial::HudWindow),
        GlassStrength::Heavy => {
            apply_material(window, NSVisualEffectMaterial::UnderWindowBackground)
        }
    }
}

fn apply_material(window: &WebviewWindow, material: NSVisualEffectMaterial) -> Result<(), Error> {
    // Clear any existing NSVisualEffectView before adding the new one so live
    // strength switches do not stack vibrancy views. Keep the vibrancy active
    // even when unfocused because floating notes stay behind other active apps.
    let _ = clear_vibrancy(window);
    apply_vibrancy(window, material, Some(NSVisualEffectState::Active), None)
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open folder '{}': {err}", path.display()))
}

pub fn handle_window_moved(_window: &WebviewWindow) {}

pub fn clear_window_state(_label: &str) {}
