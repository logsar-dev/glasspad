use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use tauri::{
    AppHandle, LogicalPosition, Manager, PhysicalPosition, Rect, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::crash_log;
use crate::events;
use crate::platform;
use crate::store::Store;
use crate::windows::stickies::{
    self, collect_monitors, monitor_to_bounds, MonitorBounds, STICKY_CASCADE_STEP,
};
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

/// Computes the top-left logical position for the menu bar panel anchored to a
/// tray icon rect, keeping the panel fully inside `screen`.
///
/// Places the panel directly below the icon when the icon is in the upper half
/// of the screen (macOS menu bar / top taskbar), and directly above the icon
/// when the icon is in the lower half (Windows bottom taskbar).
pub fn compute_menubar_panel_position(
    icon_x: i32,
    icon_y: i32,
    icon_w: u32,
    icon_h: u32,
    panel_w: u32,
    panel_h: u32,
    screen: &MonitorBounds,
) -> (i32, i32) {
    let icon_center_x = icon_x.saturating_add(i32::try_from(icon_w / 2).unwrap_or(0));
    let raw_x = icon_center_x.saturating_sub(i32::try_from(panel_w / 2).unwrap_or(0));

    let screen_mid_y = screen
        .y
        .saturating_add(i32::try_from(screen.h / 2).unwrap_or(0));
    let raw_y = if icon_y <= screen_mid_y {
        icon_y
            .saturating_add(i32::try_from(icon_h).unwrap_or(0))
            .saturating_add(MENUBAR_PANEL_GAP)
    } else {
        icon_y
            .saturating_sub(i32::try_from(panel_h).unwrap_or(0))
            .saturating_sub(MENUBAR_PANEL_GAP)
    };

    let min_x = screen.x.saturating_add(SCREEN_EDGE_MARGIN);
    let max_x = screen
        .x
        .saturating_add(i32::try_from(screen.w).unwrap_or(0))
        .saturating_sub(i32::try_from(panel_w).unwrap_or(0))
        .saturating_sub(SCREEN_EDGE_MARGIN)
        .max(min_x);

    let min_y = screen.y;
    let max_y = screen
        .y
        .saturating_add(i32::try_from(screen.h).unwrap_or(0))
        .saturating_sub(i32::try_from(panel_h).unwrap_or(0))
        .max(min_y);

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

/// Computes a tidy position for a sticky opened from the menu bar panel:
/// placed beside the panel (to its left if space permits, else to its right,
/// else directly under the menu bar at the panel's origin), cascading by 24 px
/// on collision and clamped fully inside `screen`.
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

    // Convert to a non-activating floating NSPanel on macOS so it appears over
    // full-screen apps and across Spaces without pulling the main window forward.
    if let Err(err) = platform::set_floating(&win, true) {
        eprintln!("Glass Notes: failed to configure menubar panel floating state: {err}");
    }
    let _ = platform::hide_floating_window(&win);

    Ok(())
}

fn monitor_for_physical_point(
    app: &AppHandle,
    point: PhysicalPosition<f64>,
) -> (Option<MonitorBounds>, f64) {
    if let Ok(monitors) = app.available_monitors() {
        for mon in &monitors {
            let pos = mon.position();
            let size = mon.size();
            let in_x =
                point.x >= f64::from(pos.x) && point.x < f64::from(pos.x) + f64::from(size.width);
            let in_y =
                point.y >= f64::from(pos.y) && point.y < f64::from(pos.y) + f64::from(size.height);
            if in_x && in_y {
                let scale = mon.scale_factor();
                let safe_scale = if scale > 0.0 { scale } else { 1.0 };
                return (Some(monitor_to_bounds(mon)), safe_scale);
            }
        }
    }

    let primary = app.primary_monitor().ok().flatten();
    let scale = primary
        .as_ref()
        .map(|m| m.scale_factor())
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let bounds = primary.map(|m| monitor_to_bounds(&m));
    (bounds, scale)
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

fn show_panel_at(app: &AppHandle, win: &WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    clear_blur_guard();
    let _ = win.set_position(LogicalPosition::new(f64::from(x), f64::from(y)));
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

/// Toggles the menu bar panel anchored directly under (or above on bottom
/// taskbars) the clicked tray icon rect.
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

    let (maybe_screen, scale) = monitor_for_physical_point(app, click_pos);
    let screen = match maybe_screen {
        Some(s) => s,
        None => {
            let (_, primary) = collect_monitors(app);
            primary.unwrap_or(MonitorBounds {
                id: "primary".to_string(),
                x: 0,
                y: 0,
                w: 1440,
                h: 900,
            })
        }
    };

    let logical_pos = icon_rect.position.to_logical::<f64>(scale);
    let logical_size = icon_rect.size.to_logical::<f64>(scale);
    let icon_x = logical_pos.x.round() as i32;
    let icon_y = logical_pos.y.round() as i32;
    let icon_w = logical_size.width.round().max(1.0) as u32;
    let icon_h = logical_size.height.round().max(1.0) as u32;

    let (x, y) = compute_menubar_panel_position(
        icon_x,
        icon_y,
        icon_w,
        icon_h,
        MENUBAR_PANEL_WIDTH,
        MENUBAR_PANEL_HEIGHT,
        &screen,
    );

    show_panel_at(app, &win, x, y)?;
    Ok(true)
}

/// Toggles the menu bar panel without an explicit tray click rect (e.g. from a
/// command), anchoring near the cursor or top-right of the primary screen.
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

    let (_, primary) = collect_monitors(app);
    let screen = primary.unwrap_or(MonitorBounds {
        id: "primary".to_string(),
        x: 0,
        y: 0,
        w: 1440,
        h: 900,
    });

    let (x, y) = if let Ok(phys) = app.cursor_position() {
        let (maybe_mon, scale) = monitor_for_physical_point(app, phys);
        let target = maybe_mon.unwrap_or(screen);
        let logical = phys.to_logical::<f64>(scale);
        compute_menubar_panel_position(
            logical.x.round() as i32,
            logical.y.round() as i32,
            24,
            24,
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            &target,
        )
    } else {
        let top_right_x = screen
            .x
            .saturating_add(i32::try_from(screen.w).unwrap_or(1440))
            .saturating_sub(i32::try_from(MENUBAR_PANEL_WIDTH).unwrap_or(320))
            .saturating_sub(SCREEN_EDGE_MARGIN);
        (top_right_x, screen.y.saturating_add(34))
    };

    show_panel_at(app, &win, x, y)?;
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

    fn mac_screen() -> MonitorBounds {
        MonitorBounds {
            id: "Built-in:1512x982".to_string(),
            x: 0,
            y: 0,
            w: 1512,
            h: 982,
        }
    }

    #[test]
    fn centers_panel_under_top_menubar_icon_and_clamps_right_edge() {
        let screen = mac_screen();

        // Centered icon near middle of top menu bar.
        let (x, y) = compute_menubar_panel_position(
            700,
            0,
            24,
            24,
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            &screen,
        );
        assert_eq!(x, 552); // 700 + 12 - 160
        assert_eq!(y, 30); // 0 + 24 + 6

        // Icon near right edge clamps cleanly inside screen with 8 px margin.
        let (rx, ry) = compute_menubar_panel_position(
            1480,
            0,
            24,
            24,
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            &screen,
        );
        assert_eq!(rx, 1512 - 320 - 8);
        assert_eq!(ry, 30);
    }

    #[test]
    fn clamps_panel_to_left_and_bottom_bounds_on_secondary_or_small_screen() {
        let small_left_screen = MonitorBounds {
            id: "Left:800x480".to_string(),
            x: -800,
            y: 100,
            w: 800,
            h: 480,
        };

        // Near left edge of negative-x secondary monitor.
        let (x, y) = compute_menubar_panel_position(
            -795,
            100,
            20,
            24,
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            &small_left_screen,
        );
        assert_eq!(x, -800 + 8);
        // Bottom clamp: 100 + 480 - 460 = 120, whereas raw_y = 130 -> clamps to 120.
        assert_eq!(y, 120);
    }

    #[test]
    fn opens_above_icon_when_tray_is_on_bottom_taskbar() {
        let win_screen = MonitorBounds {
            id: "Primary:1920x1080".to_string(),
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
        };

        let (x, y) = compute_menubar_panel_position(
            1780,
            1040,
            24,
            40,
            MENUBAR_PANEL_WIDTH,
            MENUBAR_PANEL_HEIGHT,
            &win_screen,
        );
        assert_eq!(x, 1920 - 320 - 8);
        assert_eq!(y, 1040 - 460 - 6);
    }

    #[test]
    fn places_sticky_beside_panel_and_cascades_on_collision() {
        let screen = mac_screen();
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
