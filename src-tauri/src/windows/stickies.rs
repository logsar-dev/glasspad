use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tauri::{
    AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::events;
use crate::platform;
use crate::store::stickies::{clamp_sticky_opacity, normalize_sticky_tint, StickyRecord};
use crate::store::Store;
use crate::windows::{capture_window_rect, WindowRect};

pub const STICKY_LABEL_PREFIX: &str = "sticky-";
pub const WORKSPACE_KEY_STICKIES_ONLY: &str = "stickiesOnly";

pub const DEFAULT_STICKY_WIDTH: u32 = 280;
pub const DEFAULT_STICKY_HEIGHT: u32 = 280;
pub const STICKY_MIN_WIDTH: u32 = 200;
pub const STICKY_MIN_HEIGHT: u32 = 160;
pub const STICKY_ROLLED_HEIGHT: u32 = 32;
pub const STICKY_CASCADE_STEP: i32 = 24;
const STICKY_BOUNDS_DEBOUNCE: Duration = Duration::from_millis(500);
const DEFAULT_FALLBACK_X: i32 = 120;
const DEFAULT_FALLBACK_Y: i32 = 120;
const CASCADE_COLLISION_DISTANCE: i32 = 12;

static STICKY_BOUNDS_GENS: LazyLock<Mutex<HashMap<String, u64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, PartialEq)]
pub struct MonitorBounds {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickyPatch {
    pub tint: Option<String>,
    pub opacity: Option<f64>,
    pub rolled_up: Option<bool>,
    pub on_top: Option<bool>,
    pub click_through: Option<bool>,
}

pub fn sticky_label_for_note(note_id: &str) -> String {
    format!("{STICKY_LABEL_PREFIX}{note_id}")
}

pub fn note_id_from_sticky_label(label: &str) -> Option<&str> {
    label.strip_prefix(STICKY_LABEL_PREFIX)
}

pub fn format_monitor_id(name: Option<&str>, width: u32, height: u32) -> String {
    let clean_name = name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("display");
    format!("{clean_name}:{width}x{height}")
}

pub(crate) fn monitor_to_bounds(monitor: &Monitor) -> MonitorBounds {
    let scale = monitor.scale_factor();
    let safe_scale = if scale > 0.0 { scale } else { 1.0 };
    // Keep full monitor size for `id` so saved monitor IDs remain backwards
    // compatible, while clamping window geometry to `work_area()` so stickies
    // never land behind the Windows taskbar or macOS menu bar / Dock.
    let full_size = monitor.size().to_logical::<f64>(safe_scale);
    let id_w = full_size.width.round().max(1.0) as u32;
    let id_h = full_size.height.round().max(1.0) as u32;

    let wa = monitor.work_area();
    let pos = wa.position.to_logical::<f64>(safe_scale);
    let size = wa.size.to_logical::<f64>(safe_scale);
    let w = size.width.round().max(1.0) as u32;
    let h = size.height.round().max(1.0) as u32;
    MonitorBounds {
        id: format_monitor_id(monitor.name().map(String::as_str), id_w, id_h),
        x: pos.x.round() as i32,
        y: pos.y.round() as i32,
        w,
        h,
        scale_factor: safe_scale,
    }
}

/// Converts a logical window origin stored relative to `target_scale` into the
/// exact physical desktop coordinate for `PhysicalPosition`. On mixed-DPI
/// Windows multi-monitor setups, using `PhysicalPosition` with the target
/// monitor's scale prevents a newly-created window from being placed using the
/// primary monitor's DPI scale factor.
pub fn logical_origin_to_physical(x: i32, y: i32, target_scale: f64) -> (i32, i32) {
    let safe_scale = if target_scale > 0.0 {
        target_scale
    } else {
        1.0
    };
    (
        (f64::from(x) * safe_scale).round() as i32,
        (f64::from(y) * safe_scale).round() as i32,
    )
}

pub(crate) fn collect_monitors(app: &AppHandle) -> (Vec<MonitorBounds>, Option<MonitorBounds>) {
    let primary = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| monitor_to_bounds(&m));
    let all = app
        .available_monitors()
        .ok()
        .map(|list| list.iter().map(monitor_to_bounds).collect::<Vec<_>>())
        .unwrap_or_default();
    let effective_primary = primary.or_else(|| all.first().cloned());
    (all, effective_primary)
}

fn clamp_rect_into_monitor(
    rect: WindowRect,
    effective_h: u32,
    bounds: &MonitorBounds,
) -> WindowRect {
    let w = rect
        .w
        .max(STICKY_MIN_WIDTH)
        .min(bounds.w.max(STICKY_MIN_WIDTH));
    let h = rect
        .h
        .max(STICKY_MIN_HEIGHT)
        .min(bounds.h.max(STICKY_MIN_HEIGHT));
    let visible_h = effective_h.min(bounds.h.max(STICKY_ROLLED_HEIGHT));

    let min_x = bounds.x;
    let max_x = bounds
        .x
        .saturating_add(i32::try_from(bounds.w).unwrap_or(0))
        .saturating_sub(i32::try_from(w).unwrap_or(0))
        .max(min_x);

    let min_y = bounds.y;
    let max_y = bounds
        .y
        .saturating_add(i32::try_from(bounds.h).unwrap_or(0))
        .saturating_sub(i32::try_from(visible_h).unwrap_or(0))
        .max(min_y);

    WindowRect {
        x: rect.x.clamp(min_x, max_x),
        y: rect.y.clamp(min_y, max_y),
        w,
        h,
    }
}

fn is_rect_fully_within(rect: WindowRect, effective_h: u32, bounds: &MonitorBounds) -> bool {
    let right = rect.x.saturating_add(i32::try_from(rect.w).unwrap_or(0));
    let bottom = rect
        .y
        .saturating_add(i32::try_from(effective_h).unwrap_or(0));
    let mon_right = bounds
        .x
        .saturating_add(i32::try_from(bounds.w).unwrap_or(0));
    let mon_bottom = bounds
        .y
        .saturating_add(i32::try_from(bounds.h).unwrap_or(0));

    rect.x >= bounds.x && rect.y >= bounds.y && right <= mon_right && bottom <= mon_bottom
}

/// Resolves a persisted sticky's geometry onto the currently connected monitors.
/// If its saved monitor is disconnected or the sticky is off-screen, moves and
/// clamps it fully onto the primary monitor.
pub fn resolve_sticky_rect(
    saved: &StickyRecord,
    monitors: &[MonitorBounds],
    primary: Option<&MonitorBounds>,
) -> (WindowRect, String) {
    let w = saved
        .w
        .unwrap_or(DEFAULT_STICKY_WIDTH)
        .max(STICKY_MIN_WIDTH);
    let h = saved
        .h
        .unwrap_or(DEFAULT_STICKY_HEIGHT)
        .max(STICKY_MIN_HEIGHT);
    let effective_h = if saved.rolled_up {
        STICKY_ROLLED_HEIGHT
    } else {
        h
    };
    let raw = WindowRect {
        x: saved.x.unwrap_or(DEFAULT_FALLBACK_X),
        y: saved.y.unwrap_or(DEFAULT_FALLBACK_Y),
        w,
        h,
    };

    // If the saved monitor is still present, clamp onto it so the sticky stays
    // fully visible on the monitor the user placed it on.
    if !saved.monitor.is_empty() {
        if let Some(matched) = monitors.iter().find(|m| m.id == saved.monitor) {
            let clamped = clamp_rect_into_monitor(raw, effective_h, matched);
            return (clamped, matched.id.clone());
        }
    }

    // If the saved monitor id changed (or was blank) but the rect is already
    // fully visible on an existing monitor, keep it there.
    if saved.x.is_some() && saved.y.is_some() {
        if let Some(containing) = monitors
            .iter()
            .find(|m| is_rect_fully_within(raw, effective_h, m))
        {
            return (raw, containing.id.clone());
        }
    }

    // Saved monitor is missing or rect is off-screen: move fully onto primary.
    if let Some(primary_mon) = primary.or_else(|| monitors.first()) {
        let clamped = clamp_rect_into_monitor(raw, effective_h, primary_mon);
        return (clamped, primary_mon.id.clone());
    }

    (raw, saved.monitor.clone())
}

/// Places a new sticky near the cursor (or default origin), cascading by 24 px
/// when another open sticky occupies the same origin, and clamping fully inside
/// the target monitor.
pub fn compute_cascade_position(
    cursor: Option<(i32, i32)>,
    existing_origins: &[(i32, i32)],
    w: u32,
    h: u32,
    bounds: Option<&MonitorBounds>,
) -> (i32, i32) {
    let (mut x, mut y) = match cursor {
        Some((cx, cy)) => (cx.saturating_add(16), cy.saturating_add(16)),
        None => (DEFAULT_FALLBACK_X, DEFAULT_FALLBACK_Y),
    };

    for _ in 0..24 {
        let collides = existing_origins.iter().any(|&(ox, oy)| {
            (ox - x).abs() <= CASCADE_COLLISION_DISTANCE
                && (oy - y).abs() <= CASCADE_COLLISION_DISTANCE
        });
        if !collides {
            break;
        }
        x = x.saturating_add(STICKY_CASCADE_STEP);
        y = y.saturating_add(STICKY_CASCADE_STEP);
    }

    if let Some(mon) = bounds {
        let clamped = clamp_rect_into_monitor(WindowRect { x, y, w, h }, h, mon);
        (clamped.x, clamped.y)
    } else {
        (x, y)
    }
}

fn cursor_logical_position(
    app: &AppHandle,
    monitors: &[MonitorBounds],
) -> (Option<(i32, i32)>, Option<MonitorBounds>) {
    let Ok(phys) = app.cursor_position() else {
        return (None, None);
    };

    // Match the monitor containing the cursor using physical coordinates first.
    if let Ok(raw_monitors) = app.available_monitors() {
        for mon in &raw_monitors {
            let pos = mon.position();
            let size = mon.size();
            let in_x =
                phys.x >= f64::from(pos.x) && phys.x < f64::from(pos.x) + f64::from(size.width);
            let in_y =
                phys.y >= f64::from(pos.y) && phys.y < f64::from(pos.y) + f64::from(size.height);
            if in_x && in_y {
                let scale = mon.scale_factor();
                let safe_scale = if scale > 0.0 { scale } else { 1.0 };
                let logical = phys.to_logical::<f64>(safe_scale);
                let bounds = monitor_to_bounds(mon);
                return (
                    Some((logical.x.round() as i32, logical.y.round() as i32)),
                    Some(bounds),
                );
            }
        }
    }

    // Fallback to primary monitor scale if cursor wasn't matched.
    let primary_scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let logical = phys.to_logical::<f64>(primary_scale);
    let fallback_mon = monitors.first().cloned();
    (
        Some((logical.x.round() as i32, logical.y.round() as i32)),
        fallback_mon,
    )
}

fn existing_sticky_origins(app: &AppHandle) -> Vec<(i32, i32)> {
    app.webview_windows()
        .iter()
        .filter(|(label, _)| note_id_from_sticky_label(label).is_some())
        .filter_map(|(_, win)| capture_window_rect(win).map(|r| (r.x, r.y)))
        .collect()
}

fn apply_sticky_rollup_size(window: &WebviewWindow, record: &StickyRecord) {
    let w = f64::from(
        record
            .w
            .unwrap_or(DEFAULT_STICKY_WIDTH)
            .max(STICKY_MIN_WIDTH),
    );
    let expanded_h = f64::from(
        record
            .h
            .unwrap_or(DEFAULT_STICKY_HEIGHT)
            .max(STICKY_MIN_HEIGHT),
    );
    if record.rolled_up {
        let _ = window.set_min_size(Some(LogicalSize::new(
            f64::from(STICKY_MIN_WIDTH),
            f64::from(STICKY_ROLLED_HEIGHT),
        )));
        let _ = window.set_size(LogicalSize::new(w, f64::from(STICKY_ROLLED_HEIGHT)));
    } else {
        let _ = window.set_min_size(Some(LogicalSize::new(
            f64::from(STICKY_MIN_WIDTH),
            f64::from(STICKY_MIN_HEIGHT),
        )));
        let _ = window.set_size(LogicalSize::new(w, expanded_h));
    }
}

fn spawn_sticky_window(
    app: &AppHandle,
    store: &Store,
    note_title: &str,
    record: &StickyRecord,
    rect: WindowRect,
    target_scale: f64,
) -> Result<WebviewWindow, String> {
    let label = sticky_label_for_note(&record.note_id);
    let effective_h = if record.rolled_up {
        STICKY_ROLLED_HEIGHT
    } else {
        rect.h
    };
    let min_h = if record.rolled_up {
        STICKY_ROLLED_HEIGHT
    } else {
        STICKY_MIN_HEIGHT
    };

    let title = if note_title.trim().is_empty() {
        "Glass Notes Sticky"
    } else {
        note_title
    };

    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(f64::from(rect.w), f64::from(effective_h))
        .min_inner_size(f64::from(STICKY_MIN_WIDTH), f64::from(min_h))
        .position(f64::from(rect.x), f64::from(rect.y))
        .transparent(true)
        .decorations(false)
        .shadow(true)
        .accept_first_mouse(true)
        // Owner decision: stickies are reached via the tray (and Ctrl+Alt+S),
        // not one taskbar button each. No-op on macOS, where stickies are panels.
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|err| format!("Failed to create sticky window '{label}': {err}"))?;

    if let Err(err) = platform::prepare_panel(&win) {
        eprintln!("Glass Notes: failed to prepare sticky panel '{label}': {err}");
    }

    let (glass_strength, hide_screen_sharing) = match store.get_workspace("settings") {
        Ok(settings) => (
            platform::glass_strength_from_settings(settings.as_ref()),
            platform::hide_from_screen_sharing_from_settings(settings.as_ref()),
        ),
        Err(_) => (platform::GlassStrength::Off, false),
    };
    if let Err(err) = platform::apply_glass(&win, glass_strength) {
        eprintln!("Glass Notes: failed to apply glass to sticky '{label}': {err}");
    }
    if hide_screen_sharing {
        if let Err(err) = platform::set_content_protected(&win, true) {
            eprintln!("Glass Notes: failed to hide sticky '{label}' from screen sharing: {err}");
        }
    }

    if record.on_top {
        if let Err(err) = platform::set_floating(&win, true) {
            eprintln!("Glass Notes: failed to set floating on sticky '{label}': {err}");
        }
    }
    if record.click_through {
        if let Err(err) = platform::set_click_through(&win, true) {
            eprintln!("Glass Notes: failed to apply click-through to sticky '{label}': {err}");
        }
    }

    let (phys_x, phys_y) = logical_origin_to_physical(rect.x, rect.y, target_scale);
    let _ = win.set_position(PhysicalPosition::new(phys_x, phys_y));
    let _ = win.set_size(LogicalSize::new(f64::from(rect.w), f64::from(effective_h)));
    let _ = win.show();

    Ok(win)
}

pub fn open_sticky(app: &AppHandle, store: &Store, note_id: &str) -> Result<StickyRecord, String> {
    open_sticky_near_anchor(app, store, note_id, None)
}

/// Opens (or focuses) a sticky window for `note_id`. When `anchor_panel` is
/// provided and the note does not yet have a saved sticky position, places the
/// new sticky neatly beside the menu bar panel / under the menu bar.
pub fn open_sticky_near_anchor(
    app: &AppHandle,
    store: &Store,
    note_id: &str,
    anchor_panel: Option<WindowRect>,
) -> Result<StickyRecord, String> {
    let note = store
        .get_note(note_id)?
        .filter(|n| n.deleted_at.is_none())
        .ok_or_else(|| format!("Note '{note_id}' not found"))?;

    let label = sticky_label_for_note(note_id);
    if let Some(existing_win) = app.get_webview_window(&label) {
        let _ = existing_win.show();
        let _ = existing_win.unminimize();
        if let Some(record) = store.get_sticky(note_id)? {
            if record.on_top {
                let _ = platform::focus_floating_window(&existing_win);
            } else {
                let _ = existing_win.set_focus();
            }
            return Ok(record);
        }
        let _ = platform::focus_floating_window(&existing_win);
    }

    let (monitors, primary) = collect_monitors(app);
    let (record, rect, target_scale) = if let Some(saved) = store.get_sticky(note_id)? {
        let (resolved_rect, monitor_id) = resolve_sticky_rect(&saved, &monitors, primary.as_ref());
        let target_scale = monitors
            .iter()
            .find(|m| m.id == monitor_id)
            .or(primary.as_ref())
            .map(|m| m.scale_factor)
            .unwrap_or(1.0);
        let updated = StickyRecord {
            monitor: monitor_id,
            x: Some(resolved_rect.x),
            y: Some(resolved_rect.y),
            w: Some(resolved_rect.w),
            h: Some(resolved_rect.h),
            ..saved.clone()
        };
        (store.upsert_sticky(&updated)?, resolved_rect, target_scale)
    } else {
        let origins = existing_sticky_origins(app);
        let (x, y, monitor_id, target_scale) = if let Some(panel_rect) = anchor_panel {
            let target_mon = monitors
                .iter()
                .find(|m| {
                    panel_rect.x >= m.x
                        && panel_rect.x < m.x.saturating_add(i32::try_from(m.w).unwrap_or(0))
                        && panel_rect.y >= m.y
                        && panel_rect.y < m.y.saturating_add(i32::try_from(m.h).unwrap_or(0))
                })
                .cloned()
                .or(primary);
            let screen = target_mon.clone().unwrap_or(MonitorBounds {
                id: String::new(),
                x: 0,
                y: 0,
                w: 1440,
                h: 900,
                scale_factor: 1.0,
            });
            let (sx, sy) = crate::windows::menubar::compute_sticky_near_panel_position(
                panel_rect,
                &origins,
                DEFAULT_STICKY_WIDTH,
                DEFAULT_STICKY_HEIGHT,
                &screen,
            );
            (
                sx,
                sy,
                target_mon
                    .as_ref()
                    .map(|m| m.id.clone())
                    .unwrap_or_default(),
                screen.scale_factor,
            )
        } else {
            let (cursor, cursor_mon) = cursor_logical_position(app, &monitors);
            let target_mon = cursor_mon.or(primary);
            let (sx, sy) = compute_cascade_position(
                cursor,
                &origins,
                DEFAULT_STICKY_WIDTH,
                DEFAULT_STICKY_HEIGHT,
                target_mon.as_ref(),
            );
            (
                sx,
                sy,
                target_mon
                    .as_ref()
                    .map(|m| m.id.clone())
                    .unwrap_or_default(),
                target_mon.as_ref().map(|m| m.scale_factor).unwrap_or(1.0),
            )
        };
        let created = StickyRecord::new_default(
            note_id.to_string(),
            monitor_id,
            x,
            y,
            DEFAULT_STICKY_WIDTH,
            DEFAULT_STICKY_HEIGHT,
        );
        let rect = WindowRect {
            x,
            y,
            w: DEFAULT_STICKY_WIDTH,
            h: DEFAULT_STICKY_HEIGHT,
        };
        (store.upsert_sticky(&created)?, rect, target_scale)
    };

    if app.get_webview_window(&label).is_none() {
        // Clear any stale platform panel tracking before reusing `sticky-<id>`.
        platform::clear_window_state(&label);
        let win = spawn_sticky_window(app, store, &note.title, &record, rect, target_scale)?;
        if record.on_top {
            let _ = platform::focus_floating_window(&win);
        } else {
            let _ = win.set_focus();
        }
    }

    events::emit_sticky_changed(app, note_id);
    Ok(record)
}

pub fn update_sticky(
    app: &AppHandle,
    store: &Store,
    note_id: &str,
    patch: StickyPatch,
) -> Result<StickyRecord, String> {
    let mut current = store
        .get_sticky(note_id)?
        .ok_or_else(|| format!("Sticky for note '{note_id}' not found"))?;

    let prev_on_top = current.on_top;
    let prev_rolled_up = current.rolled_up;
    let prev_click_through = current.click_through;

    if let Some(tint) = patch.tint {
        current.tint = normalize_sticky_tint(&tint);
    }
    if let Some(opacity) = patch.opacity {
        current.opacity = clamp_sticky_opacity(opacity);
    }
    if let Some(rolled_up) = patch.rolled_up {
        current.rolled_up = rolled_up;
    }
    if let Some(on_top) = patch.on_top {
        current.on_top = on_top;
    }
    if let Some(click_through) = patch.click_through {
        current.click_through = click_through;
    }

    let label = sticky_label_for_note(note_id);
    // Capture current expanded width/height before rolling up so expanding
    // restores the exact height the user dragged to.
    if !prev_rolled_up && current.rolled_up {
        if let Some(win) = app.get_webview_window(&label) {
            if let Some(rect) = capture_window_rect(&win) {
                current.x = Some(rect.x);
                current.y = Some(rect.y);
                current.w = Some(rect.w.max(STICKY_MIN_WIDTH));
                current.h = Some(rect.h.max(STICKY_MIN_HEIGHT));
            }
        }
    }

    let saved = store.upsert_sticky(&current)?;

    if let Some(win) = app.get_webview_window(&label) {
        if saved.on_top != prev_on_top {
            platform::set_floating(&win, saved.on_top)?;
        }
        if saved.rolled_up != prev_rolled_up {
            apply_sticky_rollup_size(&win, &saved);
        }
        if saved.click_through != prev_click_through {
            platform::set_click_through(&win, saved.click_through)?;
        }
    }

    events::emit_sticky_changed(app, note_id);
    Ok(saved)
}

/// In Stickies Only mode the main window is hidden, so closing the last sticky
/// would leave no Glass Notes window on screen; leave the mode instead.
fn should_leave_stickies_only(stickies_only: bool, other_open_stickies: usize) -> bool {
    stickies_only && other_open_stickies == 0
}

pub fn close_sticky(app: &AppHandle, store: &Store, note_id: &str) -> Result<(), String> {
    store.delete_sticky(note_id)?;
    let label = sticky_label_for_note(note_id);
    if let Some(win) = app.get_webview_window(&label) {
        crate::windows::close_window_safely(&win)?;
    } else {
        platform::clear_window_state(&label);
    }
    events::emit_sticky_changed(app, note_id);

    let other_open_stickies = app
        .webview_windows()
        .into_keys()
        .filter(|other| *other != label && note_id_from_sticky_label(other).is_some())
        .count();
    if should_leave_stickies_only(load_stickies_only(store), other_open_stickies) {
        set_stickies_only(app, store, false)?;
    }
    Ok(())
}

/// Closes a sticky window if open without blocking on async store callers
/// (e.g. when a note is deleted).
pub fn close_sticky_window_if_open(app: &AppHandle, note_id: &str) {
    let label = sticky_label_for_note(note_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = crate::windows::close_window_safely(&win);
    } else {
        platform::clear_window_state(&label);
    }
    events::emit_sticky_changed(app, note_id);
}

pub fn schedule_save_sticky_bounds(window: &WebviewWindow, store: &Arc<Store>) {
    let label = window.label().to_string();
    let Some(note_id) = note_id_from_sticky_label(&label).map(str::to_string) else {
        return;
    };
    if window.is_minimized().unwrap_or(false) {
        return;
    }

    let gen = {
        let mut gens = match STICKY_BOUNDS_GENS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        let entry = gens.entry(label.clone()).or_insert(0);
        *entry = entry.wrapping_add(1);
        *entry
    };

    let win = window.clone();
    let store = Arc::clone(store);

    std::thread::spawn(move || {
        std::thread::sleep(STICKY_BOUNDS_DEBOUNCE);
        let latest = {
            let gens = match STICKY_BOUNDS_GENS.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            gens.get(&label).copied()
        };
        if latest != Some(gen) {
            return;
        }
        let Some(rect) = capture_window_rect(&win) else {
            return;
        };
        let monitor_id = win
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| monitor_to_bounds(&m).id)
            .unwrap_or_default();

        let Ok(Some(mut record)) = store.get_sticky(&note_id) else {
            return;
        };

        record.x = Some(rect.x);
        record.y = Some(rect.y);
        record.w = Some(rect.w.max(STICKY_MIN_WIDTH));
        if !record.rolled_up {
            record.h = Some(rect.h.max(STICKY_MIN_HEIGHT));
        }
        if !monitor_id.is_empty() {
            record.monitor = monitor_id;
        }

        if let Err(err) = store.upsert_sticky(&record) {
            eprintln!("Glass Notes: failed to save sticky bounds for '{note_id}': {err}");
        }
    });
}

pub fn clear_sticky_debounce(label: &str) {
    let mut gens = match STICKY_BOUNDS_GENS.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    gens.remove(label);
}

pub fn load_stickies_only(store: &Store) -> bool {
    matches!(
        store.get_workspace(WORKSPACE_KEY_STICKIES_ONLY),
        Ok(Some(serde_json::Value::Bool(true)))
    )
}

pub fn set_stickies_only(app: &AppHandle, store: &Store, enabled: bool) -> Result<bool, String> {
    store.set_workspace(WORKSPACE_KEY_STICKIES_ONLY, &json!(enabled))?;
    if enabled {
        if let Some(main_window) = app.get_webview_window("main") {
            let _ = main_window.hide();
        }
    } else {
        let main_window = crate::windows::ensure_main_window(app, store)?;
        let _ = main_window.show();
        let _ = main_window.unminimize();
        let _ = main_window.set_focus();
    }
    events::emit_workspace_changed(app, WORKSPACE_KEY_STICKIES_ONLY);
    Ok(enabled)
}

pub fn show_main_window(app: &AppHandle, store: &Store) -> Result<(), String> {
    let _ = set_stickies_only(app, store, false)?;
    Ok(())
}

/// Applies screen-sharing content protection (`set_content_protected`) to every
/// currently open Glass Notes window (main + all stickies).
pub fn apply_content_protection_all(app: &AppHandle, protected: bool) -> Result<(), String> {
    let mut last_err: Option<String> = None;
    for win in app.webview_windows().values() {
        if let Err(err) = platform::set_content_protected(win, protected) {
            last_err = Some(err);
        }
    }
    if let Some(err) = last_err {
        return Err(err);
    }
    Ok(())
}

/// Creates a brand new quick note and pops it out as a sticky near the cursor.
pub fn create_quick_sticky_note(app: &AppHandle, store: &Store) -> Result<StickyRecord, String> {
    let note = store.create_note(None)?;
    events::emit_note_changed(app, &note.id);
    open_sticky(app, store, &note.id)
}

/// Toggles visibility of all open stickies AND unconditionally disables
/// click-through on every open sticky so a user is never stuck.
/// Stickies have no taskbar button, so a minimized sticky (e.g. after Win+D)
/// counts as hidden: the tray / Ctrl+Alt+S toggle must bring it back first.
fn sticky_needs_reveal(visible: bool, minimized: bool) -> bool {
    !visible || minimized
}

pub fn toggle_all_stickies_visibility(app: &AppHandle, store: &Store) -> Result<(), String> {
    let sticky_windows: Vec<(String, WebviewWindow)> = app
        .webview_windows()
        .into_iter()
        .filter_map(|(label, win)| {
            note_id_from_sticky_label(&label).map(|note_id| (note_id.to_string(), win))
        })
        .collect();

    if sticky_windows.is_empty() {
        return Ok(());
    }

    let mut any_hidden = false;
    let mut any_click_through = false;

    for (note_id, win) in &sticky_windows {
        if sticky_needs_reveal(
            win.is_visible().unwrap_or(true),
            win.is_minimized().unwrap_or(false),
        ) {
            any_hidden = true;
        }
        if let Ok(Some(mut record)) = store.get_sticky(note_id) {
            if record.click_through {
                any_click_through = true;
                record.click_through = false;
                let _ = store.upsert_sticky(&record);
                let _ = platform::set_click_through(win, false);
                events::emit_sticky_changed(app, note_id);
            }
        } else {
            let _ = platform::set_click_through(win, false);
        }
    }

    // If any sticky was hidden, show all. Otherwise, if any visible sticky was
    // click-through, unlocking it keeps stickies visible for immediate editing;
    // otherwise hide all stickies.
    if any_hidden {
        for (_, win) in &sticky_windows {
            let _ = win.show();
            let _ = win.unminimize();
        }
    } else if !any_click_through {
        for (_, win) in &sticky_windows {
            let _ = win.hide();
        }
    }

    Ok(())
}

pub fn restore_stickies_on_launch(app: &AppHandle, store: &Store) -> Result<(), String> {
    let stickies = store.list_stickies()?;
    let (monitors, primary) = collect_monitors(app);
    let mut opened_count = 0usize;

    for saved in stickies {
        let Ok(Some(note)) = store.get_note(&saved.note_id) else {
            continue;
        };
        if note.deleted_at.is_some() {
            continue;
        }
        let (resolved_rect, monitor_id) = resolve_sticky_rect(&saved, &monitors, primary.as_ref());
        let target_scale = monitors
            .iter()
            .find(|m| m.id == monitor_id)
            .or(primary.as_ref())
            .map(|m| m.scale_factor)
            .unwrap_or(1.0);
        let adjusted = StickyRecord {
            monitor: monitor_id,
            x: Some(resolved_rect.x),
            y: Some(resolved_rect.y),
            w: Some(resolved_rect.w),
            h: Some(resolved_rect.h),
            ..saved.clone()
        };
        if adjusted != saved {
            let _ = store.upsert_sticky(&adjusted);
        }
        match spawn_sticky_window(
            app,
            store,
            &note.title,
            &adjusted,
            resolved_rect,
            target_scale,
        ) {
            Ok(_) => opened_count += 1,
            Err(err) => {
                eprintln!(
                    "Glass Notes: failed to restore sticky '{}': {err}",
                    adjusted.note_id
                );
            }
        }
    }

    if load_stickies_only(store) && opened_count > 0 {
        if let Some(main_window) = app.get_webview_window("main") {
            let _ = main_window.hide();
        }
    }

    Ok(())
}

/// Closes open sticky windows whose notes are no longer in the `stickies` table
/// (after Replace import) and opens any newly imported stickies.
pub fn reconcile_stickies_after_import(
    app: &AppHandle,
    store: &Store,
    close_removed: bool,
) -> Result<(), String> {
    let desired = store.list_stickies()?;
    let desired_ids: std::collections::HashSet<&str> =
        desired.iter().map(|s| s.note_id.as_str()).collect();

    if close_removed {
        let open_sticky_labels: Vec<(String, String)> = app
            .webview_windows()
            .keys()
            .filter_map(|label| {
                note_id_from_sticky_label(label).map(|note_id| (label.clone(), note_id.to_string()))
            })
            .collect();

        for (label, note_id) in open_sticky_labels {
            if !desired_ids.contains(note_id.as_str()) {
                if let Some(win) = app.get_webview_window(&label) {
                    let _ = crate::windows::close_window_safely(&win);
                }
            }
        }
    }

    let (monitors, primary) = collect_monitors(app);
    for saved in desired {
        let label = sticky_label_for_note(&saved.note_id);
        if app.get_webview_window(&label).is_some() {
            events::emit_sticky_changed(app, &saved.note_id);
            continue;
        }
        let Ok(Some(note)) = store.get_note(&saved.note_id) else {
            continue;
        };
        if note.deleted_at.is_some() {
            continue;
        }
        let (resolved_rect, monitor_id) = resolve_sticky_rect(&saved, &monitors, primary.as_ref());
        let target_scale = monitors
            .iter()
            .find(|m| m.id == monitor_id)
            .or(primary.as_ref())
            .map(|m| m.scale_factor)
            .unwrap_or(1.0);
        let adjusted = StickyRecord {
            monitor: monitor_id,
            x: Some(resolved_rect.x),
            y: Some(resolved_rect.y),
            w: Some(resolved_rect.w),
            h: Some(resolved_rect.h),
            ..saved.clone()
        };
        if adjusted != saved {
            let _ = store.upsert_sticky(&adjusted);
        }
        let _ = spawn_sticky_window(
            app,
            store,
            &note.title,
            &adjusted,
            resolved_rect,
            target_scale,
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_last_sticky_leaves_stickies_only_mode() {
        assert!(should_leave_stickies_only(true, 0));
        assert!(!should_leave_stickies_only(true, 1));
        assert!(!should_leave_stickies_only(false, 0));
    }

    #[test]
    fn minimized_or_hidden_stickies_are_revealed_by_tray_toggle() {
        assert!(!sticky_needs_reveal(true, false));
        assert!(sticky_needs_reveal(false, false));
        assert!(sticky_needs_reveal(true, true));
        assert!(sticky_needs_reveal(false, true));
    }

    fn primary_monitor() -> MonitorBounds {
        MonitorBounds {
            id: "Built-in:1440x900".to_string(),
            x: 0,
            y: 0,
            w: 1440,
            h: 900,
            scale_factor: 2.0,
        }
    }

    fn external_monitor() -> MonitorBounds {
        MonitorBounds {
            id: "Studio Display:2560x1440".to_string(),
            x: 1440,
            y: 0,
            w: 2560,
            h: 1440,
            scale_factor: 1.0,
        }
    }

    #[test]
    fn moves_sticky_onto_primary_monitor_when_saved_monitor_is_disconnected() {
        let primary = primary_monitor();
        let saved = StickyRecord {
            note_id: "n1".to_string(),
            monitor: "Studio Display:2560x1440".to_string(),
            x: Some(2800),
            y: Some(1100),
            w: Some(320),
            h: Some(300),
            tint: "amber".to_string(),
            opacity: 0.75,
            rolled_up: false,
            on_top: true,
            click_through: false,
        };

        let (rect, monitor_id) =
            resolve_sticky_rect(&saved, std::slice::from_ref(&primary), Some(&primary));
        assert_eq!(monitor_id, primary.id);
        assert!(rect.x >= primary.x);
        assert!(rect.y >= primary.y);
        assert!(rect.x + rect.w as i32 <= primary.x + primary.w as i32);
        assert!(rect.y + rect.h as i32 <= primary.y + primary.h as i32);
        assert_eq!(rect.w, 320);
        assert_eq!(rect.h, 300);
    }

    #[test]
    fn keeps_sticky_on_external_monitor_when_connected_and_clamps_edges() {
        let primary = primary_monitor();
        let external = external_monitor();
        let saved = StickyRecord {
            note_id: "n2".to_string(),
            monitor: external.id.clone(),
            x: Some(3900), // partially off right edge (1440 + 2560 = 4000)
            y: Some(120),
            w: Some(300),
            h: Some(280),
            tint: "sky".to_string(),
            opacity: 0.7,
            rolled_up: false,
            on_top: true,
            click_through: false,
        };

        let (rect, monitor_id) =
            resolve_sticky_rect(&saved, &[primary.clone(), external.clone()], Some(&primary));
        assert_eq!(monitor_id, external.id);
        assert_eq!(rect.x, 3700); // 4000 - 300
        assert_eq!(rect.y, 120);
    }

    #[test]
    fn preserves_expanded_height_when_resolving_rolled_up_sticky() {
        let primary = primary_monitor();
        let saved = StickyRecord {
            note_id: "n3".to_string(),
            monitor: primary.id.clone(),
            x: Some(100),
            y: Some(860), // near bottom; rolled-up height is 32 so 860 + 32 = 892 <= 900
            w: Some(280),
            h: Some(420),
            tint: "sage".to_string(),
            opacity: 0.7,
            rolled_up: true,
            on_top: true,
            click_through: false,
        };

        let (rect, _) = resolve_sticky_rect(&saved, std::slice::from_ref(&primary), Some(&primary));
        assert_eq!(rect.y, 860);
        assert_eq!(rect.h, 420);
    }

    #[test]
    fn cascades_new_stickies_by_24px_and_clamps_to_monitor() {
        let primary = primary_monitor();
        let first = compute_cascade_position(Some((200, 200)), &[], 280, 280, Some(&primary));
        assert_eq!(first, (216, 216));

        let second = compute_cascade_position(Some((200, 200)), &[first], 280, 280, Some(&primary));
        assert_eq!(second, (240, 240));

        let third =
            compute_cascade_position(Some((200, 200)), &[first, second], 280, 280, Some(&primary));
        assert_eq!(third, (264, 264));

        // Near bottom-right corner clamps fully inside primary monitor.
        let corner = compute_cascade_position(Some((1420, 880)), &[], 280, 280, Some(&primary));
        assert_eq!(corner, (1160, 620));
    }

    #[test]
    fn formats_monitor_id_with_name_and_size() {
        assert_eq!(
            format_monitor_id(Some("Built-in Retina Display"), 1512, 982),
            "Built-in Retina Display:1512x982"
        );
        assert_eq!(format_monitor_id(None, 1920, 1080), "display:1920x1080");
    }

    #[test]
    fn restores_sticky_accurately_across_mixed_dpi_windows_monitors() {
        // Primary: 1920x1080 @ 100% (work area 1920x1032 with bottom taskbar).
        let primary = MonitorBounds {
            id: "\\\\.\\DISPLAY1:1920x1080".to_string(),
            x: 0,
            y: 0,
            w: 1920,
            h: 1032,
            scale_factor: 1.0,
        };
        // Secondary to the right: physical (1920, 0), 3840x2160 @ 150%
        // -> logical origin (1280, 0), logical work area 2560x1392.
        let secondary = MonitorBounds {
            id: "\\\\.\\DISPLAY2:2560x1440".to_string(),
            x: 1280,
            y: 0,
            w: 2560,
            h: 1392,
            scale_factor: 1.5,
        };

        // Sticky saved on secondary at physical (2100, 150) -> logical (1400, 100).
        let saved = StickyRecord {
            note_id: "dpi-note".to_string(),
            monitor: secondary.id.clone(),
            x: Some(1400),
            y: Some(100),
            w: Some(280),
            h: Some(280),
            tint: "clear".to_string(),
            opacity: 0.7,
            rolled_up: false,
            on_top: true,
            click_through: false,
        };

        let (rect, monitor_id) = resolve_sticky_rect(
            &saved,
            &[primary.clone(), secondary.clone()],
            Some(&primary),
        );
        assert_eq!(monitor_id, secondary.id);
        assert_eq!(rect.x, 1400);
        assert_eq!(rect.y, 100);

        // Restoring with secondary's scale_factor yields the exact physical coordinate (2100, 150).
        let (phys_x, phys_y) = logical_origin_to_physical(rect.x, rect.y, secondary.scale_factor);
        assert_eq!((phys_x, phys_y), (2100, 150));
    }
}
