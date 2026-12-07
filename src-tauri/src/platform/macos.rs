#![allow(deprecated)]

use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::{mpsc, LazyLock, Mutex};

use tauri::{ActivationPolicy, AppHandle, Builder, Manager, Runtime, WebviewWindow};
use tauri_nspanel::cocoa::appkit::{NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
use tauri_nspanel::cocoa::base::id;
use tauri_nspanel::cocoa::foundation::NSInteger;
use tauri_nspanel::objc_foundation::INSObject;
use tauri_nspanel::raw_nspanel::{object_setClass, RawNSPanel};
use tauri_nspanel::{ManagerExt, WebviewWindowExt};
use window_vibrancy::{
    apply_vibrancy, clear_vibrancy, Error, NSVisualEffectMaterial, NSVisualEffectState,
};

use super::GlassStrength;

const NS_FLOATING_WINDOW_LEVEL: i32 = 3;
const NS_NORMAL_WINDOW_LEVEL: NSInteger = 0;
const NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL: i32 = 1 << 7;

extern "C" {
    fn object_getClass(obj: id) -> id;
}

#[derive(Clone, Copy)]
struct SavedWindowMeta {
    original_class: usize,
    original_style_mask: NSWindowStyleMask,
    original_level: NSInteger,
    original_collection_behavior: NSWindowCollectionBehavior,
}

static SAVED_WINDOWS: LazyLock<Mutex<HashMap<String, SavedWindowMeta>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Tracks which window labels have been converted via `tauri_nspanel::to_panel`
/// along with their raw `NSWindow` pointer so a reopened window reusing a label
/// (such as a sticky reopened for the same note) gets freshly converted.
static CONVERTED_PANELS: LazyLock<Mutex<HashMap<String, usize>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn init_plugins<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.plugin(tauri_nspanel::init())
}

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

/// Converts a Tauri window into a non-activating floating `NSPanel` that stays
/// above full-screen apps and joins all Spaces, and converts it back when disabled.
pub fn set_floating(window: &WebviewWindow, floating: bool) -> Result<(), String> {
    let label = window.label().to_string();
    let ns_window = window
        .ns_window()
        .map_err(|err| format!("Failed to access NSWindow for '{label}': {err}"))?
        as id;

    if floating {
        let style_mask = unsafe { NSWindow::styleMask(ns_window) };
        let level = unsafe { NSWindow::level(ns_window) };
        let collection_behavior = unsafe { NSWindow::collectionBehavior(ns_window) };
        let original_class = unsafe { object_getClass(ns_window) } as usize;

        {
            let mut saved = match SAVED_WINDOWS.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            saved.entry(label.clone()).or_insert(SavedWindowMeta {
                original_class,
                original_style_mask: style_mask,
                original_level: level,
                original_collection_behavior: collection_behavior,
            });
        }

        let ns_window_ptr = ns_window as usize;
        let already_converted = {
            let panels = match CONVERTED_PANELS.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            panels.get(&label).copied() == Some(ns_window_ptr)
        };

        let panel = if already_converted {
            match window.app_handle().get_webview_panel(&label) {
                Ok(existing) => {
                    // Re-apply the RawNSPanel ObjC class after a prior exit from float mode.
                    unsafe {
                        object_setClass(ns_window, RawNSPanel::class() as *const _ as id);
                    }
                    existing
                }
                Err(_) => {
                    let created = window.to_panel().map_err(|err| {
                        format!("Failed to convert window '{label}' to NSPanel: {err}")
                    })?;
                    let mut panels = match CONVERTED_PANELS.lock() {
                        Ok(guard) => guard,
                        Err(poisoned) => poisoned.into_inner(),
                    };
                    panels.insert(label.clone(), ns_window_ptr);
                    created
                }
            }
        } else {
            let created = window
                .to_panel()
                .map_err(|err| format!("Failed to convert window '{label}' to NSPanel: {err}"))?;
            let mut panels = match CONVERTED_PANELS.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            panels.insert(label.clone(), ns_window_ptr);
            created
        };

        panel.set_floating_panel(true);
        panel.set_level(NS_FLOATING_WINDOW_LEVEL);
        panel.set_hides_on_deactivate(false);
        panel.set_becomes_key_only_if_needed(true);
        panel.set_collection_behaviour(
            NSWindowCollectionBehavior::NSWindowCollectionBehaviorCanJoinAllSpaces
                | NSWindowCollectionBehavior::NSWindowCollectionBehaviorFullScreenAuxiliary,
        );

        let next_mask = (style_mask.bits() as i32) | NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL;
        panel.set_style_mask(next_mask);
        panel.order_front_regardless();
        Ok(())
    } else {
        let saved_meta = {
            let mut saved = match SAVED_WINDOWS.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            saved.remove(&label)
        };

        if let Ok(panel) = window.app_handle().get_webview_panel(&label) {
            panel.set_floating_panel(false);
            panel.set_becomes_key_only_if_needed(false);
            if saved_meta.is_none() {
                let current_mask = unsafe { NSWindow::styleMask(ns_window) };
                panel.set_style_mask(
                    (current_mask.bits() as i32) & !NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL,
                );
            }
        }

        if let Some(meta) = saved_meta {
            unsafe {
                NSWindow::setLevel_(ns_window, meta.original_level);
                NSWindow::setCollectionBehavior_(ns_window, meta.original_collection_behavior);
                NSWindow::setStyleMask_(ns_window, meta.original_style_mask);
                object_setClass(ns_window, meta.original_class as id);
            }
        } else {
            unsafe {
                NSWindow::setLevel_(ns_window, NS_NORMAL_WINDOW_LEVEL);
                NSWindow::setCollectionBehavior_(
                    ns_window,
                    NSWindowCollectionBehavior::NSWindowCollectionBehaviorDefault,
                );
            }
        }

        Ok(())
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    Command::new("open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open folder '{}': {err}", path.display()))
}

pub fn open_url(url: &str) -> Result<(), String> {
    Command::new("open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to open URL '{url}': {err}"))
}

pub fn handle_window_moved(_window: &WebviewWindow) {}

pub fn clear_window_state(label: &str) {
    let mut saved = match SAVED_WINDOWS.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    saved.remove(label);
    let mut panels = match CONVERTED_PANELS.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    panels.remove(label);
}

pub fn set_dock_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    let policy = if visible {
        ActivationPolicy::Regular
    } else {
        ActivationPolicy::Accessory
    };
    app.set_activation_policy(policy)
        .map_err(|err| format!("Failed to update macOS Dock icon visibility: {err}"))
}

pub fn tray_icon_bytes() -> &'static [u8] {
    include_bytes!("../../icons/tray-template.png")
}

pub fn tray_icon_as_template() -> bool {
    true
}

/// Gives keyboard focus to a floating `NSPanel` without activating the app
/// (so the main window is never pulled forward and full-screen apps stay in
/// place). Falls back to normal window focus when not converted to a panel.
pub fn focus_floating_window(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if let Ok(panel) = window.app_handle().get_webview_panel(label) {
        panel.make_key_and_order_front(None);
        return Ok(());
    }
    window
        .set_focus()
        .map_err(|err| format!("Failed to focus window '{label}': {err}"))
}

/// Hides a floating `NSPanel` cleanly without affecting other windows.
pub fn hide_floating_window(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if let Ok(panel) = window.app_handle().get_webview_panel(label) {
        panel.order_out(None);
    }
    window
        .hide()
        .map_err(|err| format!("Failed to hide window '{label}': {err}"))
}
