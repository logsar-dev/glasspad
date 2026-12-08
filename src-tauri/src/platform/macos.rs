#![allow(deprecated)]

use std::collections::HashMap;
use std::ffi::{c_char, c_int, CStr};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{mpsc, LazyLock, Mutex};

use tauri::{ActivationPolicy, AppHandle, Builder, Runtime, WebviewWindow};
use tauri_nspanel::cocoa::appkit::{NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
use tauri_nspanel::cocoa::base::{id, nil, BOOL, YES};
use tauri_nspanel::cocoa::foundation::NSInteger;
use tauri_nspanel::objc::declare::ClassDecl;
use tauri_nspanel::objc::runtime::{Class, Object, Sel};
use tauri_nspanel::raw_nspanel::{object_setClass, RawNSPanel};
use window_vibrancy::{
    apply_vibrancy, clear_vibrancy, Error, NSVisualEffectMaterial, NSVisualEffectState,
};

use super::GlassStrength;

const APP_IDENTIFIER: &str = "app.glassnotes.desktop";
const PANEL_CLASS_NAME: &str = "GlassNotesPanel";
const KVO_CLASS_PREFIX: &str = "NSKVONotifying_";
const NS_FLOATING_WINDOW_LEVEL: i32 = 3;
const NS_NORMAL_WINDOW_LEVEL: NSInteger = 0;
const NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL: i32 = 1 << 7;

extern "C" {
    fn object_getClass(obj: id) -> id;
    fn class_getSuperclass(cls: id) -> id;
    fn class_getName(cls: id) -> *const c_char;
    fn pthread_main_np() -> c_int;
}

#[derive(Clone, Copy)]
struct SavedWindowMeta {
    ns_window_ptr: usize,
    original_style_mask: NSWindowStyleMask,
    original_level: NSInteger,
    original_collection_behavior: NSWindowCollectionBehavior,
}

static SAVED_WINDOWS: LazyLock<Mutex<HashMap<String, SavedWindowMeta>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Tracks window labels currently in floating panel mode along with their raw
/// `NSWindow` pointer so label reuse (e.g. reopening `sticky-<id>`) never reads
/// stale state from a previously destroyed window.
static CONVERTED_PANELS: LazyLock<Mutex<HashMap<String, usize>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn is_main_thread() -> bool {
    unsafe { pthread_main_np() != 0 }
}

fn run_on_main_thread_sync<T, F>(window: &WebviewWindow, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&WebviewWindow) -> Result<T, String> + Send + 'static,
{
    if is_main_thread() {
        return f(window);
    }

    let win = window.clone();
    let (tx, rx) = mpsc::channel();
    window
        .run_on_main_thread(move || {
            let result = f(&win);
            let _ = tx.send(result);
        })
        .map_err(|err| format!("Failed to dispatch macOS window operation: {err}"))?;

    rx.recv()
        .map_err(|err| format!("Failed to receive macOS window operation result: {err}"))?
}

extern "C" fn can_become_key_window(_: &Object, _: Sel) -> BOOL {
    YES
}

/// Returns our custom `NSPanel` subclass. Unlike `tauri-nspanel`'s `RawNSPanel`,
/// it does NOT override `dealloc` to skip `[NSPanel dealloc]`/`[NSWindow dealloc]`,
/// so AppKit and `tao` tear down closed windows cleanly.
fn glass_panel_class() -> Result<&'static Class, String> {
    if let Some(existing) = Class::get(PANEL_CLASS_NAME) {
        return Ok(existing);
    }

    let superclass =
        Class::get("NSPanel").ok_or_else(|| "AppKit NSPanel class is unavailable".to_string())?;
    let mut decl = ClassDecl::new(PANEL_CLASS_NAME, superclass)
        .ok_or_else(|| format!("Failed to declare ObjC class '{PANEL_CLASS_NAME}'"))?;

    unsafe {
        decl.add_method(
            Sel::register("canBecomeKeyWindow"),
            can_become_key_window as extern "C" fn(&Object, Sel) -> BOOL,
        );
    }

    Ok(decl.register())
}

fn objc_class_name(cls: id) -> Option<&'static str> {
    if cls.is_null() {
        return None;
    }
    let raw = unsafe { class_getName(cls) };
    if raw.is_null() {
        return None;
    }
    unsafe { CStr::from_ptr(raw) }.to_str().ok()
}

fn is_kvo_notifying_class(cls: id) -> bool {
    objc_class_name(cls).is_some_and(|name| name.starts_with(KVO_CLASS_PREFIX))
}

/// Returns true if `ns_window`'s ObjC class is `GlassNotesPanel` (or a KVO
/// dynamic subclass like `NSKVONotifying_GlassNotesPanel` wrapping it).
fn is_panel_instance(ns_window: id, panel_class: id) -> bool {
    let mut cls = unsafe { object_getClass(ns_window) };
    while !cls.is_null() {
        if cls == panel_class {
            return true;
        }
        cls = unsafe { class_getSuperclass(cls) };
    }
    false
}

/// Safely swizzles a newly-created window's ObjC class to `GlassNotesPanel`
/// **at most once**, before AppKit's first display cycle attaches KVO observers
/// (`NSKVONotifying_*`). Once swizzled, the class is NEVER swapped again —
/// floating mode and `release_panel` mutate only KVO-safe `NSPanel`/`NSWindow`
/// properties, preventing `_NSTouchBarFinderObservation` `NSRangeException`.
pub fn prepare_panel(window: &WebviewWindow) -> Result<(), String> {
    run_on_main_thread_sync(window, prepare_panel_on_main)
}

fn prepare_panel_on_main(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label().to_string();
    let ns_window = window
        .ns_window()
        .map_err(|err| format!("Failed to access NSWindow for '{label}': {err}"))?
        as id;
    if ns_window.is_null() {
        return Err(format!("NSWindow pointer for '{label}' is null"));
    }

    let panel_class = glass_panel_class()? as *const Class as id;
    if is_panel_instance(ns_window, panel_class) {
        return Ok(());
    }

    let current_class = unsafe { object_getClass(ns_window) };
    if is_kvo_notifying_class(current_class) {
        // Never overwrite an active Foundation KVO subclass (`NSKVONotifying_*`);
        // doing so breaks AppKit's `_NSTouchBarFinderObservation` observer removal.
        return Ok(());
    }

    let ns_window_ptr = ns_window as usize;
    let style_mask = unsafe { NSWindow::styleMask(ns_window) };
    let level = unsafe { NSWindow::level(ns_window) };
    let collection_behavior = unsafe { NSWindow::collectionBehavior(ns_window) };

    {
        let mut saved = match SAVED_WINDOWS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        saved.insert(
            label,
            SavedWindowMeta {
                ns_window_ptr,
                original_style_mask: style_mask,
                original_level: level,
                original_collection_behavior: collection_behavior,
            },
        );
    }

    unsafe {
        object_setClass(ns_window, panel_class);
    }

    // Safety: `ns_window` is now a `GlassNotesPanel` (subclass of `NSPanel`)
    // on the main thread. Borrowing `&RawNSPanel` invokes standard `NSPanel`
    // Objective-C selectors without altering the retain count owned by `tao`.
    let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
    panel.auto_resize();
    panel.set_released_when_closed(false);
    panel.set_floating_panel(false);
    panel.set_becomes_key_only_if_needed(false);
    panel.set_hides_on_deactivate(false);

    Ok(())
}

pub fn is_macos() -> bool {
    true
}

pub fn tray_toggle_on_mouse_up() -> bool {
    false
}

pub fn default_app_data_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|home| {
        PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join(APP_IDENTIFIER)
    })
}

pub fn init_plugins<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.plugin(tauri_nspanel::init())
}

pub fn apply_glass(window: &WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    match apply_glass_direct(window, strength) {
        Ok(()) => Ok(()),
        Err(Error::NotMainThread(_)) => {
            // AppKit visual effect views must be mutated on the main thread.
            run_on_main_thread_sync(window, move |win| {
                apply_glass_direct(win, strength)
                    .map_err(|err| format!("Failed to update macOS glass effect: {err}"))
            })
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

/// Toggles non-activating floating `NSPanel` behavior so the window stays above
/// full-screen apps and joins all Spaces, without calling `object_setClass` on
/// a live KVO-observed window.
pub fn set_floating(window: &WebviewWindow, floating: bool) -> Result<(), String> {
    run_on_main_thread_sync(window, move |win| set_floating_on_main(win, floating))
}

fn set_floating_on_main(window: &WebviewWindow, floating: bool) -> Result<(), String> {
    if !floating {
        return release_panel_on_main(window, false);
    }

    // Prepare the panel class if this window wasn't prepared at creation time
    // (safe no-op if already `GlassNotesPanel` or if KVO already attached).
    prepare_panel_on_main(window)?;

    let label = window.label().to_string();
    let ns_window = window
        .ns_window()
        .map_err(|err| format!("Failed to access NSWindow for '{label}': {err}"))?
        as id;
    if ns_window.is_null() {
        return Err(format!("NSWindow pointer for '{label}' is null"));
    }

    let ns_window_ptr = ns_window as usize;
    let panel_class = glass_panel_class()? as *const Class as id;

    let base_style_mask = {
        let mut saved = match SAVED_WINDOWS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        let existing_matches = saved
            .get(&label)
            .is_some_and(|meta| meta.ns_window_ptr == ns_window_ptr);

        if !existing_matches {
            let style_mask = unsafe { NSWindow::styleMask(ns_window) };
            let level = unsafe { NSWindow::level(ns_window) };
            let collection_behavior = unsafe { NSWindow::collectionBehavior(ns_window) };
            saved.insert(
                label.clone(),
                SavedWindowMeta {
                    ns_window_ptr,
                    original_style_mask: style_mask,
                    original_level: level,
                    original_collection_behavior: collection_behavior,
                },
            );
        }

        saved
            .get(&label)
            .filter(|meta| meta.ns_window_ptr == ns_window_ptr)
            .map(|meta| meta.original_style_mask)
            .unwrap_or_else(|| unsafe { NSWindow::styleMask(ns_window) })
    };

    if is_panel_instance(ns_window, panel_class) {
        let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
        panel.set_released_when_closed(false);
        panel.set_floating_panel(true);
        panel.set_level(NS_FLOATING_WINDOW_LEVEL);
        panel.set_hides_on_deactivate(false);
        panel.set_becomes_key_only_if_needed(true);
        panel.set_collection_behaviour(
            NSWindowCollectionBehavior::NSWindowCollectionBehaviorCanJoinAllSpaces
                | NSWindowCollectionBehavior::NSWindowCollectionBehaviorFullScreenAuxiliary,
        );
        let next_mask = (base_style_mask.bits() as i32) | NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL;
        panel.set_style_mask(next_mask);
        panel.order_front_regardless();
    } else {
        // Fallback when KVO was already attached before `prepare_panel` ran:
        // apply standard NSWindow floating level and Space behavior without
        // mutating the ObjC class.
        unsafe {
            NSWindow::setLevel_(ns_window, NSInteger::from(NS_FLOATING_WINDOW_LEVEL));
            NSWindow::setCollectionBehavior_(
                ns_window,
                NSWindowCollectionBehavior::NSWindowCollectionBehaviorCanJoinAllSpaces
                    | NSWindowCollectionBehavior::NSWindowCollectionBehaviorFullScreenAuxiliary,
            );
            NSWindow::orderFrontRegardless(ns_window);
        }
    }

    let mut panels = match CONVERTED_PANELS.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    panels.insert(label, ns_window_ptr);

    Ok(())
}

/// Tears down floating panel state cleanly before closing or destroying a
/// window, restoring its level, style mask, and collection behavior and
/// clearing our tracking maps while keeping any AppKit KVO subclass intact.
/// Idempotent: safe to call multiple times or on non-floating windows.
pub fn release_panel(window: &WebviewWindow) -> Result<(), String> {
    run_on_main_thread_sync(window, |win| release_panel_on_main(win, true))
}

fn release_panel_on_main(window: &WebviewWindow, clear_saved_meta: bool) -> Result<(), String> {
    let label = window.label().to_string();
    let saved_meta = {
        let mut saved = match SAVED_WINDOWS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if clear_saved_meta {
            saved.remove(&label)
        } else {
            saved.get(&label).copied()
        }
    };
    let was_floating = {
        let mut panels = match CONVERTED_PANELS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        panels.remove(&label).is_some()
    };

    let Ok(raw_ptr) = window.ns_window() else {
        // Window is already closed/destroyed; state maps are now clean.
        return Ok(());
    };
    let ns_window = raw_ptr as id;
    if ns_window.is_null() {
        return Ok(());
    }

    let ns_window_ptr = ns_window as usize;
    let panel_class = glass_panel_class()? as *const Class as id;
    let is_panel = is_panel_instance(ns_window, panel_class);

    if !was_floating && !clear_saved_meta && !is_panel {
        return Ok(());
    }

    if clear_saved_meta {
        // Resign first responder and hide the window before destruction so
        // WKWebView cancels any in-flight text-input / candidate callbacks
        // (e.g. `WebViewImpl::requestCandidatesForSelectionIfNeeded`) cleanly.
        unsafe {
            let _ = NSWindow::makeFirstResponder_(ns_window, nil);
            NSWindow::orderOut_(ns_window, nil);
        }
    }

    if is_panel {
        let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
        panel.set_floating_panel(false);
        panel.set_becomes_key_only_if_needed(false);
        panel.set_hides_on_deactivate(false);
        panel.set_released_when_closed(false);
    }

    if let Some(meta) = saved_meta.filter(|m| m.ns_window_ptr == ns_window_ptr) {
        unsafe {
            NSWindow::setLevel_(ns_window, meta.original_level);
            NSWindow::setCollectionBehavior_(ns_window, meta.original_collection_behavior);
            NSWindow::setStyleMask_(ns_window, meta.original_style_mask);
        }
    } else if was_floating {
        if is_panel {
            let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
            let current_mask = unsafe { NSWindow::styleMask(ns_window) };
            panel.set_style_mask(
                (current_mask.bits() as i32) & !NS_WINDOW_STYLE_MASK_NONACTIVATING_PANEL,
            );
        }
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

pub fn is_reopen_without_visible_windows(event: &tauri::RunEvent) -> bool {
    matches!(
        event,
        tauri::RunEvent::Reopen {
            has_visible_windows: false,
            ..
        }
    )
}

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
    run_on_main_thread_sync(window, |win| {
        let label = win.label();
        if let (Ok(raw_ptr), Ok(panel_cls)) = (win.ns_window(), glass_panel_class()) {
            let ns_window = raw_ptr as id;
            let panel_class = panel_cls as *const Class as id;
            if !ns_window.is_null() && is_panel_instance(ns_window, panel_class) {
                let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
                panel.make_key_and_order_front(None);
                return Ok(());
            }
        }
        win.set_focus()
            .map_err(|err| format!("Failed to focus window '{label}': {err}"))
    })
}

/// Hides a floating `NSPanel` cleanly without affecting other windows.
pub fn hide_floating_window(window: &WebviewWindow) -> Result<(), String> {
    run_on_main_thread_sync(window, |win| {
        let label = win.label();
        if let (Ok(raw_ptr), Ok(panel_cls)) = (win.ns_window(), glass_panel_class()) {
            let ns_window = raw_ptr as id;
            let panel_class = panel_cls as *const Class as id;
            if !ns_window.is_null() && is_panel_instance(ns_window, panel_class) {
                let panel: &RawNSPanel = unsafe { &*(ns_window as *const RawNSPanel) };
                panel.order_out(None);
            }
        }
        win.hide()
            .map_err(|err| format!("Failed to hide window '{label}': {err}"))
    })
}
