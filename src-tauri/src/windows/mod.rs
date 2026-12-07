// Main window, float mode, quit coordination, and sticky windows.

pub mod hotkeys;
pub mod menubar;
pub mod stickies;
pub mod tray;

use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::crash_log;
use crate::platform;
use crate::store::Store;

pub const WORKSPACE_KEY_MAIN_WINDOW: &str = "mainWindow";
pub const DEFAULT_NORMAL_WIDTH: u32 = 900;
pub const DEFAULT_NORMAL_HEIGHT: u32 = 640;
pub const DEFAULT_FLOAT_WIDTH: u32 = 360;
pub const DEFAULT_FLOAT_HEIGHT: u32 = 480;
const FLOAT_MIN_WIDTH: f64 = 300.0;
const FLOAT_MIN_HEIGHT: f64 = 300.0;
const NORMAL_MIN_WIDTH: f64 = 420.0;
const NORMAL_MIN_HEIGHT: f64 = 320.0;
const BOUNDS_SAVE_DEBOUNCE: Duration = Duration::from_millis(300);

static MAIN_BOUNDS_SAVE_GEN: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowRect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainWindowState {
    #[serde(default)]
    pub floating: bool,
    #[serde(default)]
    pub normal_rect: Option<WindowRect>,
    #[serde(default)]
    pub float_rect: Option<WindowRect>,
}

impl MainWindowState {
    pub fn effective_float_rect(&self, fallback_origin: Option<(i32, i32)>) -> WindowRect {
        if let Some(rect) = self.float_rect {
            return WindowRect {
                x: rect.x,
                y: rect.y,
                w: rect.w.max(300),
                h: rect.h.max(300),
            };
        }
        let (x, y) = fallback_origin.unwrap_or((80, 80));
        WindowRect {
            x,
            y,
            w: DEFAULT_FLOAT_WIDTH,
            h: DEFAULT_FLOAT_HEIGHT,
        }
    }

    pub fn transition(
        &self,
        floating: bool,
        current_rect: Option<WindowRect>,
    ) -> (Self, Option<WindowRect>) {
        if self.floating == floating {
            return (self.clone(), None);
        }

        if floating {
            let normal_rect = current_rect.or(self.normal_rect);
            let fallback_origin = normal_rect.map(|r| {
                // Anchor the compact float panel near the top-right of the normal window.
                let right_edge = r.x.saturating_add(i32::try_from(r.w).unwrap_or(0));
                let x = right_edge
                    .saturating_sub(i32::try_from(DEFAULT_FLOAT_WIDTH).unwrap_or(360))
                    .max(20);
                (x, r.y.max(20))
            });
            let target_float = self.effective_float_rect(fallback_origin);
            let next = Self {
                floating: true,
                normal_rect,
                float_rect: Some(target_float),
            };
            (next, Some(target_float))
        } else {
            let float_rect = current_rect.or(self.float_rect);
            let target_normal = self.normal_rect.unwrap_or(WindowRect {
                x: 80,
                y: 80,
                w: DEFAULT_NORMAL_WIDTH,
                h: DEFAULT_NORMAL_HEIGHT,
            });
            let next = Self {
                floating: false,
                normal_rect: Some(target_normal),
                float_rect,
            };
            (next, Some(target_normal))
        }
    }
}

pub fn load_main_window_state(store: &Store) -> MainWindowState {
    match store.get_workspace(WORKSPACE_KEY_MAIN_WINDOW) {
        Ok(Some(value)) => serde_json::from_value::<MainWindowState>(value).unwrap_or_default(),
        _ => MainWindowState::default(),
    }
}

pub fn save_main_window_state(store: &Store, state: &MainWindowState) -> Result<(), String> {
    let value = serde_json::to_value(state)
        .map_err(|err| format!("Failed to serialize main window state: {err}"))?;
    store.set_workspace(WORKSPACE_KEY_MAIN_WINDOW, &value)
}

pub fn capture_window_rect(window: &WebviewWindow) -> Option<WindowRect> {
    let scale = window
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let pos = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    Some(WindowRect {
        x: pos.x.round() as i32,
        y: pos.y.round() as i32,
        w: size.width.round().max(1.0) as u32,
        h: size.height.round().max(1.0) as u32,
    })
}

fn apply_window_rect(window: &WebviewWindow, rect: WindowRect, floating: bool) {
    let (min_w, min_h) = if floating {
        (FLOAT_MIN_WIDTH, FLOAT_MIN_HEIGHT)
    } else {
        (NORMAL_MIN_WIDTH, NORMAL_MIN_HEIGHT)
    };
    let _ = window.set_min_size(Some(LogicalSize::new(min_w, min_h)));
    let _ = window.set_size(LogicalSize::new(f64::from(rect.w), f64::from(rect.h)));
    let _ = window.set_position(LogicalPosition::new(f64::from(rect.x), f64::from(rect.y)));
}

pub fn set_main_float_mode(
    window: &WebviewWindow,
    store: &Store,
    floating: bool,
) -> Result<MainWindowState, String> {
    let current_state = load_main_window_state(store);
    let current_rect = capture_window_rect(window);
    let (next_state, target_rect) = current_state.transition(floating, current_rect);

    if floating {
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
        if let Some(rect) = target_rect {
            apply_window_rect(window, rect, true);
        }
        platform::set_floating(window, true)?;
    } else {
        platform::set_floating(window, false)?;
        if let Some(rect) = target_rect {
            apply_window_rect(window, rect, false);
        }
    }

    save_main_window_state(store, &next_state)?;
    Ok(next_state)
}

/// Safely tears down any native floating panel state and destroys `window`.
/// Never fails silently: if `release_panel` or `destroy` returns an error, it
/// logs the failure to stderr and `<app data>/logs/` and falls back to hiding
/// the window so it never stays stuck on screen.
pub fn close_window_safely(window: &WebviewWindow) -> Result<(), String> {
    let label = window.label().to_string();
    if let Err(err) = platform::release_panel(window) {
        crash_log::log_runtime_error("release_panel", &format!("window '{label}': {err}"));
    }

    if let Err(err) = window.destroy() {
        crash_log::log_runtime_error("window.destroy", &format!("window '{label}': {err}"));
        if let Err(hide_err) = window.hide() {
            crash_log::log_runtime_error(
                "window.hide (fallback)",
                &format!("window '{label}': {hide_err}"),
            );
            return Err(format!(
                "Failed to close or hide window '{label}': {err} (hide fallback: {hide_err})"
            ));
        }
    }

    Ok(())
}

/// Closes the main window safely, releasing any floating `NSPanel` class first
/// and falling back to hiding if `destroy()` fails.
pub fn close_main_window(app: &AppHandle) -> Result<(), String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    close_window_safely(&win)
}

/// Returns the main window, recreating it if the user previously closed it
/// while stickies or the menu bar icon remained active.
pub fn ensure_main_window(app: &AppHandle, store: &Store) -> Result<WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window("main") {
        return Ok(existing);
    }

    platform::clear_window_state("main");

    let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Glass Notes")
        .inner_size(
            f64::from(DEFAULT_NORMAL_WIDTH),
            f64::from(DEFAULT_NORMAL_HEIGHT),
        )
        .min_inner_size(NORMAL_MIN_WIDTH, NORMAL_MIN_HEIGHT)
        .transparent(true)
        .decorations(false)
        .shadow(true)
        .accept_first_mouse(true)
        .visible(false)
        .build()
        .map_err(|err| format!("Failed to recreate main window: {err}"))?;

    if let Err(err) = platform::prepare_panel(&win) {
        eprintln!("Glass Notes: failed to prepare reopened main window panel: {err}");
    }

    let (glass_strength, hide_screen_sharing) = match store.get_workspace("settings") {
        Ok(settings) => (
            platform::glass_strength_from_settings(settings.as_ref()),
            platform::hide_from_screen_sharing_from_settings(settings.as_ref()),
        ),
        Err(_) => (platform::GlassStrength::Off, false),
    };

    if let Err(err) = platform::apply_glass(&win, glass_strength) {
        eprintln!("Glass Notes: failed to apply glass to reopened main window: {err}");
    }
    if hide_screen_sharing {
        if let Err(err) = platform::set_content_protected(&win, true) {
            eprintln!(
                "Glass Notes: failed to apply screen-sharing protection to reopened main window: {err}"
            );
        }
    }
    if let Err(err) = restore_main_window_on_launch(&win, store) {
        eprintln!("Glass Notes: failed to restore reopened main window state: {err}");
    }
    let _ = win.show();

    Ok(win)
}

pub fn restore_main_window_on_launch(
    window: &WebviewWindow,
    store: &Store,
) -> Result<MainWindowState, String> {
    let state = load_main_window_state(store);
    if state.floating {
        let rect = state.effective_float_rect(None);
        apply_window_rect(window, rect, true);
        if let Err(err) = platform::set_floating(window, true) {
            eprintln!("Glass Notes: failed to restore floating mode on launch: {err}");
        }
    } else if let Some(rect) = state.normal_rect {
        apply_window_rect(window, rect, false);
    }
    Ok(state)
}

/// Debounces persisting main window geometry on move/resize so float and normal
/// positions survive relaunch without thrashing SQLite while dragging.
pub fn schedule_save_main_window_bounds(window: &WebviewWindow, store: &Arc<Store>) {
    if window.is_minimized().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return;
    }
    let gen = MAIN_BOUNDS_SAVE_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let win = window.clone();
    let store = Arc::clone(store);

    std::thread::spawn(move || {
        std::thread::sleep(BOUNDS_SAVE_DEBOUNCE);
        if MAIN_BOUNDS_SAVE_GEN.load(Ordering::Relaxed) != gen {
            return;
        }
        let Some(rect) = capture_window_rect(&win) else {
            return;
        };
        let mut state = load_main_window_state(&store);
        if state.floating {
            state.float_rect = Some(rect);
        } else {
            state.normal_rect = Some(rect);
        }
        if let Err(err) = save_main_window_state(&store, &state) {
            eprintln!("Glass Notes: failed to save main window bounds: {err}");
        }
    });
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuitAction {
    /// Proceed with exiting the process immediately.
    AllowExit,
    /// Prevent exit for now; emit `app:will-quit` and wait for windows (up to 1 s).
    WaitForWindows,
    /// A quit flush is already running; keep preventing exit until it completes.
    AlreadyInProgress,
}

#[derive(Default)]
struct QuitState {
    quitting: bool,
    allow_exit: bool,
    pending_windows: HashSet<String>,
}

/// Coordinates graceful app quit so every open window can flush pending edits
/// before the process exits.
#[derive(Default)]
pub struct QuitCoordinator {
    state: Mutex<QuitState>,
}

impl QuitCoordinator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn begin_quit<I, S>(&self, window_labels: I) -> QuitAction
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if state.allow_exit {
            return QuitAction::AllowExit;
        }
        if state.quitting {
            return QuitAction::AlreadyInProgress;
        }

        let labels: HashSet<String> = window_labels.into_iter().map(Into::into).collect();
        if labels.is_empty() {
            state.allow_exit = true;
            return QuitAction::AllowExit;
        }

        state.quitting = true;
        state.pending_windows = labels;
        QuitAction::WaitForWindows
    }

    /// Marks `label` as flushed. Returns `true` when every pending window is
    /// ready and the caller should trigger `app.exit(0)`.
    pub fn mark_window_ready(&self, label: &str) -> bool {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if !state.quitting || state.allow_exit {
            return false;
        }

        state.pending_windows.remove(label);
        if state.pending_windows.is_empty() {
            state.allow_exit = true;
            return true;
        }
        false
    }

    /// Forces exit after the quit timeout expires. Returns `true` if the app
    /// has not already been allowed to exit.
    pub fn force_allow_exit(&self) -> bool {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        if state.quitting && !state.allow_exit {
            state.allow_exit = true;
            state.pending_windows.clear();
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_all_windows_before_allowing_exit() {
        let coordinator = QuitCoordinator::new();

        assert_eq!(
            coordinator.begin_quit(["main", "sticky-1"]),
            QuitAction::WaitForWindows
        );
        assert_eq!(
            coordinator.begin_quit(["main", "sticky-1"]),
            QuitAction::AlreadyInProgress
        );

        assert!(!coordinator.mark_window_ready("main"));
        assert!(coordinator.mark_window_ready("sticky-1"));

        // Subsequent ExitRequested fired by app.exit(0) must be allowed through.
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::AllowExit);
        // Timeout firing after clean completion is a no-op.
        assert!(!coordinator.force_allow_exit());
    }

    #[test]
    fn allows_immediate_exit_when_no_windows_are_open() {
        let coordinator = QuitCoordinator::new();
        assert_eq!(
            coordinator.begin_quit(Vec::<String>::new()),
            QuitAction::AllowExit
        );
    }

    #[test]
    fn timeout_forces_exit_if_window_never_answers() {
        let coordinator = QuitCoordinator::new();
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::WaitForWindows);
        assert!(coordinator.force_allow_exit());
        assert!(!coordinator.force_allow_exit());
        assert_eq!(coordinator.begin_quit(["main"]), QuitAction::AllowExit);
    }

    #[test]
    fn main_window_state_transitions_preserve_normal_and_float_rects() {
        let initial = MainWindowState::default();
        let normal = WindowRect {
            x: 100,
            y: 120,
            w: 900,
            h: 640,
        };

        let (floating, target_float) = initial.transition(true, Some(normal));
        assert!(floating.floating);
        assert_eq!(floating.normal_rect, Some(normal));
        let float_rect = target_float.unwrap();
        assert_eq!(float_rect.w, DEFAULT_FLOAT_WIDTH);
        assert_eq!(float_rect.h, DEFAULT_FLOAT_HEIGHT);
        assert_eq!(float_rect.x, 640); // 100 + 900 - 360
        assert_eq!(float_rect.y, 120);

        // Move the floating panel and toggle back to normal.
        let moved_float = WindowRect {
            x: 1100,
            y: 60,
            w: 380,
            h: 500,
        };
        let (restored, target_normal) = floating.transition(false, Some(moved_float));
        assert!(!restored.floating);
        assert_eq!(restored.float_rect, Some(moved_float));
        assert_eq!(target_normal, Some(normal));

        // Toggling back into float mode reuses the saved moved float rect.
        let (floating_again, target_float_again) = restored.transition(true, Some(normal));
        assert!(floating_again.floating);
        assert_eq!(target_float_again, Some(moved_float));
    }

    #[test]
    fn main_window_state_serializes_with_float_rect_key() {
        let state = MainWindowState {
            floating: true,
            normal_rect: Some(WindowRect {
                x: 50,
                y: 60,
                w: 900,
                h: 640,
            }),
            float_rect: Some(WindowRect {
                x: 800,
                y: 80,
                w: 360,
                h: 480,
            }),
        };
        let json = serde_json::to_value(&state).unwrap();
        assert_eq!(json["floating"], true);
        assert_eq!(json["floatRect"]["w"], 360);
        assert_eq!(json["floatRect"]["h"], 480);
        assert_eq!(json["normalRect"]["w"], 900);

        let decoded: MainWindowState = serde_json::from_value(json).unwrap();
        assert_eq!(decoded, state);
    }
}
