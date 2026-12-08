use std::sync::Arc;

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::events;
use crate::platform;
use crate::store::Store;
use crate::windows::{menubar, stickies};

pub const TRAY_ID: &str = "glass-notes-tray";
const RECENT_NOTES_LIMIT: usize = 5;
const MENU_RECENT_PREFIX: &str = "tray-note-";
const MENU_NO_NOTES: &str = "tray-no-notes";
const MENU_NEW_NOTE: &str = "tray-new-note";
const MENU_TOGGLE_STICKIES: &str = "tray-toggle-stickies";
const MENU_STICKIES_ONLY: &str = "tray-stickies-only";
const MENU_SETTINGS: &str = "tray-settings";
const MENU_ABOUT: &str = "tray-about";
const MENU_QUIT: &str = "tray-quit";

pub fn format_tray_note_title(title: &str) -> String {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return "Untitled".to_string();
    }
    let mut chars = trimmed.chars();
    let collected: String = chars.by_ref().take(42).collect();
    if chars.next().is_some() {
        format!("{collected}…")
    } else {
        collected
    }
}

pub fn build_tray_menu(app: &AppHandle, store: &Store) -> Result<Menu<Wry>, String> {
    let menu = Menu::new(app).map_err(|err| format!("Failed to create tray menu: {err}"))?;

    let recent = store.list_recent_notes(RECENT_NOTES_LIMIT)?;
    if recent.is_empty() {
        let empty_item = MenuItem::with_id(app, MENU_NO_NOTES, "No notes yet", false, None::<&str>)
            .map_err(|err| format!("Failed to build empty tray item: {err}"))?;
        menu.append(&empty_item)
            .map_err(|err| format!("Failed to append empty tray item: {err}"))?;
    } else {
        for note in recent {
            let id = format!("{MENU_RECENT_PREFIX}{}", note.id);
            let label = format_tray_note_title(&note.title);
            let item = MenuItem::with_id(app, id, label, true, None::<&str>)
                .map_err(|err| format!("Failed to build recent note tray item: {err}"))?;
            menu.append(&item)
                .map_err(|err| format!("Failed to append recent note tray item: {err}"))?;
        }
    }

    let sep1 = PredefinedMenuItem::separator(app)
        .map_err(|err| format!("Failed to build tray separator: {err}"))?;
    menu.append(&sep1)
        .map_err(|err| format!("Failed to append tray separator: {err}"))?;

    let new_note = MenuItem::with_id(app, MENU_NEW_NOTE, "New Note", true, None::<&str>)
        .map_err(|err| format!("Failed to build New Note tray item: {err}"))?;
    menu.append(&new_note)
        .map_err(|err| format!("Failed to append New Note tray item: {err}"))?;

    let toggle_stickies = MenuItem::with_id(
        app,
        MENU_TOGGLE_STICKIES,
        "Show/Hide All Stickies",
        true,
        None::<&str>,
    )
    .map_err(|err| format!("Failed to build Show/Hide Stickies tray item: {err}"))?;
    menu.append(&toggle_stickies)
        .map_err(|err| format!("Failed to append Show/Hide Stickies tray item: {err}"))?;

    let stickies_only_enabled = stickies::load_stickies_only(store);
    let stickies_only = CheckMenuItem::with_id(
        app,
        MENU_STICKIES_ONLY,
        "Stickies Only",
        true,
        stickies_only_enabled,
        None::<&str>,
    )
    .map_err(|err| format!("Failed to build Stickies Only tray item: {err}"))?;
    menu.append(&stickies_only)
        .map_err(|err| format!("Failed to append Stickies Only tray item: {err}"))?;

    let settings = MenuItem::with_id(app, MENU_SETTINGS, "Settings", true, None::<&str>)
        .map_err(|err| format!("Failed to build Settings tray item: {err}"))?;
    menu.append(&settings)
        .map_err(|err| format!("Failed to append Settings tray item: {err}"))?;

    let about = MenuItem::with_id(app, MENU_ABOUT, "About Glass Notes", true, None::<&str>)
        .map_err(|err| format!("Failed to build About tray item: {err}"))?;
    menu.append(&about)
        .map_err(|err| format!("Failed to append About tray item: {err}"))?;

    let sep2 = PredefinedMenuItem::separator(app)
        .map_err(|err| format!("Failed to build tray separator: {err}"))?;
    menu.append(&sep2)
        .map_err(|err| format!("Failed to append tray separator: {err}"))?;

    let quit = MenuItem::with_id(app, MENU_QUIT, "Quit Glass Notes", true, None::<&str>)
        .map_err(|err| format!("Failed to build Quit tray item: {err}"))?;
    menu.append(&quit)
        .map_err(|err| format!("Failed to append Quit tray item: {err}"))?;

    Ok(menu)
}

pub fn init_tray(app: &AppHandle, store: &Store) -> Result<(), String> {
    let icon = Image::from_bytes(platform::tray_icon_bytes())
        .map_err(|err| format!("Failed to decode tray icon image: {err}"))?;
    let menu = build_tray_menu(app, store)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Glass Notes")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let expected_state = if platform::tray_toggle_on_mouse_up() {
                MouseButtonState::Up
            } else {
                MouseButtonState::Down
            };
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state,
                rect,
                position,
                ..
            } = event
            {
                if button_state != expected_state {
                    return;
                }
                let app_handle = tray.app_handle().clone();
                let _ = tray.app_handle().run_on_main_thread(move || {
                    if let Err(err) =
                        menubar::toggle_menubar_panel_at_rect(&app_handle, rect, position)
                    {
                        eprintln!("Glass Notes: failed to toggle menubar panel: {err}");
                    }
                });
            }
        })
        .on_menu_event(|app_handle, event| {
            handle_tray_menu_event(app_handle, event.id().as_ref());
        });

    builder = if platform::tray_icon_as_template() {
        builder.icon_templated(icon)
    } else {
        builder.icon(icon)
    };

    builder
        .build(app)
        .map_err(|err| format!("Failed to initialize system tray icon: {err}"))?;

    Ok(())
}

pub fn refresh_tray_menu(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let Some(store) = app.try_state::<Arc<Store>>() else {
        return;
    };
    match build_tray_menu(app, store.inner()) {
        Ok(menu) => {
            if let Err(err) = tray.set_menu(Some(menu)) {
                eprintln!("Glass Notes: failed to update tray menu: {err}");
            }
        }
        Err(err) => {
            eprintln!("Glass Notes: failed to rebuild tray menu: {err}");
        }
    }
}

fn handle_tray_menu_event(app: &AppHandle, id: &str) {
    let Some(store) = app.try_state::<Arc<Store>>() else {
        return;
    };

    if let Some(note_id) = id.strip_prefix(MENU_RECENT_PREFIX) {
        let _ = stickies::show_main_window(app, store.inner());
        events::emit_open_note(app, note_id);
        refresh_tray_menu(app);
        return;
    }

    match id {
        MENU_NEW_NOTE => {
            if let Ok(note) = store.create_note(None) {
                let _ = stickies::show_main_window(app, store.inner());
                events::emit_note_changed(app, &note.id);
                events::emit_open_note(app, &note.id);
                refresh_tray_menu(app);
            }
        }
        MENU_TOGGLE_STICKIES => {
            if let Err(err) = stickies::toggle_all_stickies_visibility(app, store.inner()) {
                eprintln!("Glass Notes: failed to toggle stickies from tray: {err}");
            }
        }
        MENU_STICKIES_ONLY => {
            let next = !stickies::load_stickies_only(store.inner());
            if let Err(err) = stickies::set_stickies_only(app, store.inner(), next) {
                eprintln!("Glass Notes: failed to toggle Stickies Only from tray: {err}");
            }
            refresh_tray_menu(app);
        }
        MENU_SETTINGS => {
            let _ = stickies::show_main_window(app, store.inner());
            events::emit_open_settings(app);
            refresh_tray_menu(app);
        }
        MENU_ABOUT => {
            let _ = stickies::show_main_window(app, store.inner());
            events::emit_open_about(app);
            refresh_tray_menu(app);
        }
        MENU_QUIT => {
            app.exit(0);
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_tray_note_titles_with_fallback_and_truncation() {
        assert_eq!(format_tray_note_title(""), "Untitled");
        assert_eq!(format_tray_note_title("   "), "Untitled");
        assert_eq!(format_tray_note_title("Shopping list"), "Shopping list");
        let long =
            "This is a very long note title that should definitely be truncated for the menu bar";
        let formatted = format_tray_note_title(long);
        assert!(formatted.ends_with('…'));
        assert!(formatted.chars().count() <= 43);
    }
}
