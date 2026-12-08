use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use tauri::{
    AppHandle, Manager, Monitor, PhysicalPosition, Rect, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::crash_log;
use crate::events;
use crate::platform;
use crate::store::Store;
use crate::windows::stickies::{self, collect_monitors, MonitorBounds, STICKY_CASCADE_STEP};
use crate::windows::{capture_window_rect, WindowRect};

pub const MENUBAR_PANEL_LABEL: &str = "menubar-panel";
pub const MENUBAR_PANEL_WIDTH: u32 = 320;
pub const MENUBAR_PANEL_HEIGHT: u32 = 460;
const MENUBAR_PANEL_GAP: i32 = 6;
const SCREEN_EDGE_MARGIN: i32 = 8;
const STICKY_SIDE_GAP: i32 = 12;
const BLUR_TOGGLE_GUARD: Duration = Duration::from_millis(250);
const CASCADE_COLLISION_DISTANCE: i32 = 12;

static LAST_BLUR_HIDDEN_AT: LazyLock<Mutex<Option<Instant>>> = LazyLock::new(|| Mutex::new(None));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScreenRect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

impl ScreenRect {
    fn right(self) -> i32 {
        self.x.saturating_add(i32::try_from(self.w).unwrap_or(0))
    }

    fn bottom(self) -> i32 {
        self.y.saturating_add(i32::try_from(self.h).unwrap_or(0))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TaskbarEdge {
    Top,
    Bottom,
    Left,
    Right,
}

/// Detects which screen edge hosts the taskbar / menu bar by comparing the
/// monitor's full rectangle against its usable work area, falling back to
/// the tray icon's position when both rects match (e.g. auto-hide taskbar).
fn detect_taskbar_edge(
    icon: ScreenRect,
    monitor: ScreenRect,
    work_area: ScreenRect,
) -> TaskbarEdge {
    let top_inset = work_area.y.saturating_sub(monitor.y).max(0);
    let bottom_inset = monitor.bottom().saturating_sub(work_area.bottom()).max(0);
    let left_inset = work_area.x.saturating_sub(monitor.x).max(0);
    let right_inset = monitor.right().saturating_sub(work_area.right()).max(0);

    let max_inset = top_inset.max(bottom_inset).max(left_inset).max(right_inset);
    if max_inset > 0 {
        // When both top menu bar and bottom Dock/taskbar exist (e.g. macOS),
        // prefer the edge closest to the clicked tray icon.
        let icon_cx = icon
            .x
            .saturating_add(i32::try_from(icon.w / 2).unwrap_or(0));
        let icon_cy = icon
            .y
            .saturating_add(i32::try_from(icon.h / 2).unwrap_or(0));
        let dist_top = icon_cy.saturating_sub(monitor.y).abs();
        let dist_bottom = monitor.bottom().saturating_sub(icon_cy).abs();
        let dist_left = icon_cx.saturating_sub(monitor.x).abs();
        let dist_right = monitor.right().saturating_sub(icon_cx).abs();

        let candidates = [
            (TaskbarEdge::Top, top_inset > 0, dist_top),
            (TaskbarEdge::Bottom, bottom_inset > 0, dist_bottom),
            (TaskbarEdge::Left, left_inset > 0, dist_left),
            (TaskbarEdge::Right, right_inset > 0, dist_right),
        ];
        if let Some((edge, _, _)) = candidates
            .into_iter()
            .filter(|(_, has_inset, _)| *has_inset)
            .min_by_key(|(_, _, dist)| *dist)
        {
            return edge;
        }
    }

    // Fallback (e.g. Windows auto-hide taskbar where work_area == monitor):
    // pick the closest monitor edge to the icon.
    let icon_cx = icon
        .x
        .saturating_add(i32::try_from(icon.w / 2).unwrap_or(0));
    let icon_cy = icon
        .y
        .saturating_add(i32::try_from(icon.h / 2).unwrap_or(0));
    let dist_top = icon_cy.saturating_sub(monitor.y).abs();
    let dist_bottom = monitor.bottom().saturating_sub(icon_cy).abs();
    let dist_left = icon_cx.saturating_sub(monitor.x).abs();
    let dist_right = monitor.right().saturating_sub(icon_cx).abs();

    let min_v = dist_top.min(dist_bottom);
    let min_h = dist_left.min(dist_right);
    if min_v <= min_h {
        if dist_top <= dist_bottom {
            TaskbarEdge::Top
        } else {
            TaskbarEdge::Bottom
        }
    } else if dist_left <= dist_right {
        TaskbarEdge::Left
    } else {
        TaskbarEdge::Right
    }
}

/// Computes the top-left position for the tray / menu bar notes panel anchored
/// to `icon`, keeping the panel fully inside `work_area` with `margin` / `gap`.
///
/// Works in any consistent coordinate space (physical pixels on live monitors
/// for mixed-DPI accuracy, or logical units in tests):
/// - Bottom taskbar -> opens **above** the taskbar, centered on the icon.
/// - Top taskbar / macOS menu bar -> opens **below** the bar, centered on the icon.
/// - Left taskbar -> opens **to the right** of the taskbar, aligned with the icon.
/// - Right taskbar -> opens **to the left** of the taskbar, aligned with the icon.
pub fn compute_menubar_panel_position_in_work_area(
    icon: ScreenRect,
    panel_w: u32,
    panel_h: u32,
    monitor: ScreenRect,
    work_area: ScreenRect,
    gap: i32,
    margin: i32,
) -> (i32, i32) {
    let pw = i32::try_from(panel_w).unwrap_or(0);
    let ph = i32::try_from(panel_h).unwrap_or(0);
    let icon_center_x = icon
        .x
        .saturating_add(i32::try_from(icon.w / 2).unwrap_or(0));
    let icon_center_y = icon
        .y
        .saturating_add(i32::try_from(icon.h / 2).unwrap_or(0));

    let edge = detect_taskbar_edge(icon, monitor, work_area);

    let (raw_x, raw_y) = match edge {
        TaskbarEdge::Top => {
            let anchor_top = icon.bottom().max(work_area.y);
            (
                icon_center_x.saturating_sub(pw / 2),
                anchor_top.saturating_add(gap),
            )
        }
        TaskbarEdge::Bottom => {
            let anchor_bottom = icon.y.min(work_area.bottom());
            (
                icon_center_x.saturating_sub(pw / 2),
                anchor_bottom.saturating_sub(ph).saturating_sub(gap),
            )
        }
        TaskbarEdge::Left => {
            let anchor_left = icon.right().max(work_area.x);
            (
                anchor_left.saturating_add(gap),
                icon_center_y.saturating_sub(ph / 2),
            )
        }
        TaskbarEdge::Right => {
            let anchor_right = icon.x.min(work_area.right());
            (
                anchor_right.saturating_sub(pw).saturating_sub(gap),
                icon_center_y.saturating_sub(ph / 2),
            )
        }
    };

    let min_x = work_area.x.saturating_add(margin);
    let max_x = work_area
        .right()
        .saturating_sub(pw)
        .saturating_sub(margin)
        .max(min_x);

    let min_y = work_area.y.saturating_add(margin);
    let max_y = work_area
        .bottom()
        .saturating_sub(ph)
        .saturating_sub(margin)
        .max(min_y);

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

/// Computes a tidy position for a sticky opened from the menu bar panel:
/// placed beside the panel (to its left if space permits, else to its right,
/// else aligned to the panel's origin), cascading by 24 px on collision and
/// clamped fully inside `screen`.
pub fn compute_sticky_near_panel_position(
    panel_rect: WindowRect,
    existing_origins: &[(i32, i32)],
    sticky_w: u32,
    sticky_h: u32,
    screen: &MonitorBounds,
) -> (i32, i32) {
    let min_x = screen.x.saturating_add(SCREEN_EDGE_MARGIN);
    let max_x = screen
        .x
        .saturating_add(i32::try_from(screen.w).unwrap_or(0))
        .saturating_sub(i32::try_from(sticky_w).unwrap_or(0))
        .saturating_sub(SCREEN_EDGE_MARGIN)
        .max(min_x);

    let left_candidate = panel_rect
        .x
        .saturating_sub(i32::try_from(sticky_w).unwrap_or(0))
        .saturating_sub(STICKY_SIDE_GAP);
    let right_candidate = panel_rect
        .x
        .saturating_add(i32::try_from(panel_rect.w).unwrap_or(0))
        .saturating_add(STICKY_SIDE_GAP);

    let mut x = if left_candidate >= min_x {
        left_candidate
    } else if right_candidate <= max_x {
        right_candidate
    } else {
        panel_rect.x.clamp(min_x, max_x)
    };
    let mut y = panel_rect.y;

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

    let min_y = screen.y;
    let max_y = screen
        .y
        .saturating_add(i32::try_from(screen.h).unwrap_or(0))
        .saturating_sub(i32::try_from(sticky_h).unwrap_or(0))
        .max(min_y);

    (x.clamp(min_x, max_x), y.clamp(min_y, max_y))
}

/// Creates the `menubar-panel` window once at startup (hidden) so opening it on
/// left-click is instantaneous (< 150 ms).
pub fn init_menubar_panel(app: &AppHandle, store: &Store) -> Result<(), String> {
    if app.get_webview_window(MENUBAR_PANEL_LABEL).is_some() {
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(
        app,
        MENUBAR_PANEL_LABEL,
        WebviewUrl::App("index.html".into()),
    )
    .title("Glass Notes Menu Bar")
    .inner_size(
        f64::from(MENUBAR_PANEL_WIDTH),
        f64::from(MENUBAR_PANEL_HEIGHT),
    )
    .resizable(false)
    .transparent(true)
    .decorations(false)
    .shadow(true)
    .skip_taskbar(true)
    .always_on_top(true)
    .accept_first_mouse(true)
    .visible(false)
    .build()
    .map_err(|err| format!("Failed to create menubar panel window: {err}"))?;

    if let Err(err) = platform::prepare_panel(&win) {
        eprintln!("Glass Notes: failed to prepare menubar panel: {err}");
    }

    let (glass_strength, hide_screen_sharing) = match store.get_workspace("settings") {
        Ok(settings) => (
            platform::glass_strength_from_settings(settings.as_ref()),
            platform::hide_from_screen_sharing_from_settings(settings.as_ref()),
        ),
        Err(_) => (platform::GlassStrength::Off, false),
    };

    if let Err(err) = platform::apply_glass(&win, glass_strength) {
        eprintln!("Glass Notes: failed to apply glass to menubar panel: {err}");
    }
    if hide_screen_sharing {
        if let Err(err) = platform::set_content_protected(&win, true) {
            eprintln!("Glass Notes: failed to hide menubar panel from screen sharing: {err}");
        }
    }

    // Convert to a non-activating floating NSPanel on macOS (and keep always-on-top
    // without taskbar presence on Windows) so it appears cleanly over apps.
    if let Err(err) = platform::set_floating(&win, true) {
        eprintln!("Glass Notes: failed to configure menubar panel floating state: {err}");
    }
    let _ = platform::hide_floating_window(&win);

    Ok(())
}

fn monitor_physical_rects(mon: &Monitor) -> (ScreenRect, ScreenRect, f64) {
    let pos = mon.position();
    let size = mon.size();
    let wa = mon.work_area();
    let scale = mon.scale_factor();
    let safe_scale = if scale > 0.0 { scale } else { 1.0 };

    let full = ScreenRect {
        x: pos.x,
        y: pos.y,
        w: size.width,
        h: size.height,
    };
    let work = ScreenRect {
        x: wa.position.x,
        y: wa.position.y,
        w: wa.size.width,
        h: wa.size.height,
    };
    (full, work, safe_scale)
}

fn monitor_for_physical_point(
    app: &AppHandle,
    point: PhysicalPosition<f64>,
) -> (ScreenRect, ScreenRect, f64) {
    if let Ok(monitors) = app.available_monitors() {
        for mon in &monitors {
            let pos = mon.position();
            let size = mon.size();
            let in_x =
                point.x >= f64::from(pos.x) && point.x < f64::from(pos.x) + f64::from(size.width);
            let in_y =
                point.y >= f64::from(pos.y) && point.y < f64::from(pos.y) + f64::from(size.height);
            if in_x && in_y {
                return monitor_physical_rects(mon);
            }
        }
    }

    if let Ok(Some(primary)) = app.primary_monitor() {
        return monitor_physical_rects(&primary);
    }

    let fallback = ScreenRect {
        x: 0,
        y: 0,
        w: 1440,
        h: 900,
    };
    (fallback, fallback, 1.0)
}

fn is_recently_hidden_by_blur() -> bool {
    let mut guard = match LAST_BLUR_HIDDEN_AT.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    if let Some(ts) = *guard {
        if ts.elapsed() <= BLUR_TOGGLE_GUARD {
            *guard = None;
            return true;
        }
        *guard = None;
    }
    false
}

fn clear_blur_guard() {
    let mut guard = match LAST_BLUR_HIDDEN_AT.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    *guard = None;
}

fn show_panel_at_physical(
    app: &AppHandle,
    win: &WebviewWindow,
    phys_x: i32,
    phys_y: i32,
) -> Result<(), String> {
    clear_blur_guard();
    let _ = win.set_position(PhysicalPosition::new(phys_x, phys_y));
    let _ = win.show();
    platform::focus_floating_window(win)?;
    events::emit_menubar_panel_opened(app);
    Ok(())
}

pub fn hide_menubar_panel(app: &AppHandle) -> Result<(), String> {
    let Some(win) = app.get_webview_window(MENUBAR_PANEL_LABEL) else {
        return Ok(());
    };
    if let Err(err) = platform::hide_floating_window(&win) {
        crash_log::log_runtime_error("hide_menubar_panel", &err);
        let _ = win.hide();
        return Err(err);
    }
    Ok(())
}

pub fn handle_menubar_panel_blur(app: &AppHandle) {
    let Some(win) = app.get_webview_window(MENUBAR_PANEL_LABEL) else {
        return;
    };
    if !win.is_visible().unwrap_or(false) {
        return;
    }
    {
        let mut guard = match LAST_BLUR_HIDDEN_AT.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        *guard = Some(Instant::now());
    }
    if let Err(err) = platform::hide_floating_window(&win) {
        crash_log::log_runtime_error("handle_menubar_panel_blur", &err);
        let _ = win.hide();
    }
}

/// Toggles the menu bar / tray notes panel anchored directly to the clicked
/// tray icon rect and clamped inside the monitor's usable work area.
pub fn toggle_menubar_panel_at_rect(
    app: &AppHandle,
    icon_rect: Rect,
    click_pos: PhysicalPosition<f64>,
) -> Result<bool, String> {
    let Some(win) = app.get_webview_window(MENUBAR_PANEL_LABEL) else {
        return Err("Menu bar panel window is not initialized".to_string());
    };

    if win.is_visible().unwrap_or(false) {
        clear_blur_guard();
        platform::hide_floating_window(&win)?;
        return Ok(false);
    }

    if is_recently_hidden_by_blur() {
        return Ok(false);
    }

    let (monitor_rect, work_area_rect, scale) = monitor_for_physical_point(app, click_pos);

    let icon_phys_pos = icon_rect.position.to_physical::<f64>(scale);
    let icon_phys_size = icon_rect.size.to_physical::<f64>(scale);
    let icon = ScreenRect {
        x: icon_phys_pos.x.round() as i32,
        y: icon_phys_pos.y.round() as i32,
        w: icon_phys_size.width.round().max(1.0) as u32,
        h: icon_phys_size.height.round().max(1.0) as u32,
    };

    let panel_w = (f64::from(MENUBAR_PANEL_WIDTH) * scale).round().max(1.0) as u32;
    let panel_h = (f64::from(MENUBAR_PANEL_HEIGHT) * scale).round().max(1.0) as u32;
    let gap = (f64::from(MENUBAR_PANEL_GAP) * scale).round() as i32;
    let margin = (f64::from(SCREEN_EDGE_MARGIN) * scale).round() as i32;

    let (phys_x, phys_y) = compute_menubar_panel_position_in_work_area(
        icon,
        panel_w,
        panel_h,
        monitor_rect,
        work_area_rect,
        gap,
        margin,
    );

    show_panel_at_physical(app, &win, phys_x, phys_y)?;
    Ok(true)
}

/// Toggles the menu bar panel without an explicit tray click rect (e.g. from a
/// command), anchoring near the cursor or the primary monitor's work area.
pub fn toggle_menubar_panel(app: &AppHandle) -> Result<bool, String> {
    let Some(win) = app.get_webview_window(MENUBAR_PANEL_LABEL) else {
        return Err("Menu bar panel window is not initialized".to_string());
    };

    if win.is_visible().unwrap_or(false) {
        clear_blur_guard();
        platform::hide_floating_window(&win)?;
        return Ok(false);
    }

    if is_recently_hidden_by_blur() {
        return Ok(false);
    }

    let (phys_x, phys_y) = if let Ok(phys) = app.cursor_position() {
        let (monitor_rect, work_area_rect, scale) = monitor_for_physical_point(app, phys);
        let icon_dim = (24.0 * scale).round().max(1.0) as u32;
        let icon = ScreenRect {
            x: phys.x.round() as i32,
            y: phys.y.round() as i32,
            w: icon_dim,
            h: icon_dim,
        };
        let panel_w = (f64::from(MENUBAR_PANEL_WIDTH) * scale).round().max(1.0) as u32;
        let panel_h = (f64::from(MENUBAR_PANEL_HEIGHT) * scale).round().max(1.0) as u32;
        let gap = (f64::from(MENUBAR_PANEL_GAP) * scale).round() as i32;
        let margin = (f64::from(SCREEN_EDGE_MARGIN) * scale).round() as i32;
        compute_menubar_panel_position_in_work_area(
            icon,
            panel_w,
            panel_h,
            monitor_rect,
            work_area_rect,
            gap,
            margin,
        )
    } else {
        let (_, primary) = collect_monitors(app);
        let screen = primary.unwrap_or(MonitorBounds {
            id: "primary".to_string(),
            x: 0,
            y: 0,
            w: 1440,
            h: 900,
            scale_factor: 1.0,
        });
        let scale = screen.scale_factor;
        let top_right_x = screen
            .x
            .saturating_add(i32::try_from(screen.w).unwrap_or(1440))
            .saturating_sub(i32::try_from(MENUBAR_PANEL_WIDTH).unwrap_or(320))
            .saturating_sub(SCREEN_EDGE_MARGIN);
        let top_right_y = screen.y.saturating_add(SCREEN_EDGE_MARGIN);
        (
            (f64::from(top_right_x) * scale).round() as i32,
            (f64::from(top_right_y) * scale).round() as i32,
        )
    };

    show_panel_at_physical(app, &win, phys_x, phys_y)?;
    Ok(true)
}

pub fn current_menubar_panel_rect(app: &AppHandle) -> Option<WindowRect> {
    app.get_webview_window(MENUBAR_PANEL_LABEL)
        .and_then(|win| capture_window_rect(&win))
}

/// Opens (or focuses) a note as a sticky placed next to the menu bar panel /
/// under the menu bar, then hides the menu bar panel without raising `main`.
pub fn open_sticky_from_menubar(
    app: &AppHandle,
    store: &Store,
    note_id: &str,
) -> Result<crate::store::StickyRecord, String> {
    let anchor = current_menubar_panel_rect(app);
    let record = stickies::open_sticky_near_anchor(app, store, note_id, anchor)?;
    let _ = hide_menubar_panel(app);
    Ok(record)
}

/// Creates a new note, opens it as a sticky near the menu bar panel with focus,
/// and hides the menu bar panel without raising `main`.
pub fn create_note_from_menubar(
    app: &AppHandle,
    store: &Store,
) -> Result<crate::store::StickyRecord, String> {
    let anchor = current_menubar_panel_rect(app);
    let note = store.create_note(None)?;
    events::emit_note_changed(app, &note.id);
    let record = stickies::open_sticky_near_anchor(app, store, &note.id, anchor)?;
    let _ = hide_menubar_panel(app);
    Ok(record)
}

/// Opens a note in the main window and hides the menu bar panel (used by row
/// right-click "Open in main window").
pub fn open_note_in_main_from_menubar(
    app: &AppHandle,
    store: &Store,
    note_id: &str,
) -> Result<(), String> {
    let _ = hide_menubar_panel(app);
    stickies::show_main_window(app, store)?;
    events::emit_open_note(app, note_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mac_screen() -> (ScreenRect, ScreenRect) {
        let full = ScreenRect {
            x: 0,
            y: 0,
            w: 1512,
            h: 982,
        };
        let work = ScreenRect {
            x: 0,
            y: 25,
            w: 1512,
            h: 957,
        };
        (full, work)
    }

    #[test]
    fn centers_panel_under_top_menubar_icon_and_clamps_right_edge() {
        let (full, work) = mac_screen();

        // Centered icon near middle of top menu bar.
        let (x, y) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 700,
                y: 0,
                w: 24,
                h: 25,
            },
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            full,
            work,
            MENUBAR_PANEL_GAP,
            SCREEN_EDGE_MARGIN,
        );
        assert_eq!(x, 552); // 700 + 12 - 160
        assert_eq!(y, 33); // max(work.y + margin = 33, 25 + 6 = 31)

        // Icon near right edge clamps cleanly inside work area with margin.
        let (rx, ry) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 1480,
                y: 0,
                w: 24,
                h: 25,
            },
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            full,
            work,
            MENUBAR_PANEL_GAP,
            SCREEN_EDGE_MARGIN,
        );
        assert_eq!(rx, 1512 - 320 - 8);
        assert_eq!(ry, 33);
    }

    #[test]
    fn opens_above_bottom_windows_taskbar_and_clamps_to_work_area() {
        let full = ScreenRect {
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
        };
        let work = ScreenRect {
            x: 0,
            y: 0,
            w: 1920,
            h: 1032, // 48 px Windows 11 taskbar at bottom
        };

        let (x, y) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 1780,
                y: 1036,
                w: 24,
                h: 40,
            },
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            full,
            work,
            MENUBAR_PANEL_GAP,
            SCREEN_EDGE_MARGIN,
        );
        assert_eq!(x, 1920 - 320 - 8);
        // Bottom edge of panel must stay above work_area.bottom() - margin (1032 - 8 = 1024).
        assert_eq!(y, 1032 - 460 - 8);
        assert!(y + MENUBAR_PANEL_HEIGHT as i32 <= work.bottom());
    }

    #[test]
    fn opens_beside_left_and_right_windows_taskbars_inside_work_area() {
        let full = ScreenRect {
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
        };

        // Left-docked taskbar (64 px wide).
        let left_work = ScreenRect {
            x: 64,
            y: 0,
            w: 1856,
            h: 1080,
        };
        let (lx, ly) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 10,
                y: 960,
                w: 40,
                h: 24,
            },
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            full,
            left_work,
            MENUBAR_PANEL_GAP,
            SCREEN_EDGE_MARGIN,
        );
        assert!(lx >= left_work.x + SCREEN_EDGE_MARGIN);
        assert!(ly + MENUBAR_PANEL_HEIGHT as i32 <= left_work.bottom() - SCREEN_EDGE_MARGIN);

        // Right-docked taskbar (64 px wide).
        let right_work = ScreenRect {
            x: 0,
            y: 0,
            w: 1856,
            h: 1080,
        };
        let (rx, ry) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 1868,
                y: 960,
                w: 40,
                h: 24,
            },
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            full,
            right_work,
            MENUBAR_PANEL_GAP,
            SCREEN_EDGE_MARGIN,
        );
        assert!(rx + MENUBAR_PANEL_WIDTH as i32 <= right_work.right() - SCREEN_EDGE_MARGIN);
        assert!(ry + MENUBAR_PANEL_HEIGHT as i32 <= right_work.bottom() - SCREEN_EDGE_MARGIN);
    }

    #[test]
    fn positions_panel_accurately_on_secondary_mixed_dpi_monitor_in_physical_pixels() {
        // Primary monitor: 1920x1080 @ 100%; Secondary to the right: 3840x2160 @ 150%.
        let secondary_full = ScreenRect {
            x: 1920,
            y: 0,
            w: 3840,
            h: 2160,
        };
        let secondary_work = ScreenRect {
            x: 1920,
            y: 0,
            w: 3840,
            h: 2088, // 72 px physical taskbar at 150%
        };
        let scale = 1.5;
        let panel_w = (f64::from(MENUBAR_PANEL_WIDTH) * scale).round() as u32; // 480
        let panel_h = (f64::from(MENUBAR_PANEL_HEIGHT) * scale).round() as u32; // 690
        let gap = (f64::from(MENUBAR_PANEL_GAP) * scale).round() as i32; // 9
        let margin = (f64::from(SCREEN_EDGE_MARGIN) * scale).round() as i32; // 12

        let (x, y) = compute_menubar_panel_position_in_work_area(
            ScreenRect {
                x: 5500,
                y: 2096,
                w: 36,
                h: 60,
            },
            panel_w,
            panel_h,
            secondary_full,
            secondary_work,
            gap,
            margin,
        );

        // Panel stays completely inside secondary monitor's physical work area.
        assert!(x >= secondary_work.x + margin);
        assert!(x + panel_w as i32 <= secondary_work.right() - margin);
        assert!(y >= secondary_work.y + margin);
        assert!(y + panel_h as i32 <= secondary_work.bottom() - margin);
    }

    #[test]
    fn places_sticky_beside_panel_and_cascades_on_collision() {
        let screen = MonitorBounds {
            id: "Built-in:1512x982".to_string(),
            x: 0,
            y: 0,
            w: 1512,
            h: 982,
            scale_factor: 2.0,
        };
        let panel = WindowRect {
            x: 1184,
            y: 30,
            w: 320,
            h: 460,
        };

        // Plenty of room to the left of the panel.
        let first = compute_sticky_near_panel_position(panel, &[], 280, 280, &screen);
        assert_eq!(first, (1184 - 280 - 12, 30));

        // Second sticky cascades by 24 px.
        let second = compute_sticky_near_panel_position(panel, &[first], 280, 280, &screen);
        assert_eq!(second, (first.0 + 24, first.1 + 24));

        // Panel against left edge places sticky to its right instead.
        let left_panel = WindowRect {
            x: 8,
            y: 30,
            w: 320,
            h: 460,
        };
        let to_right = compute_sticky_near_panel_position(left_panel, &[], 280, 280, &screen);
        assert_eq!(to_right, (8 + 320 + 12, 30));
    }
}
