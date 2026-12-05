use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_autostart::ManagerExt as AutostartExt;

use crate::events;
use crate::platform::{self, GlassStrength};
use crate::store::{Note, NoteFilter, NoteListItem, StickyRecord, Store};
use crate::windows::{
    self,
    hotkeys::{self, HotkeyConfig, HotkeyStatus},
    stickies::{self, StickyPatch},
    tray, MainWindowState, QuitCoordinator, WORKSPACE_KEY_MAIN_WINDOW,
};

async fn run_store<T, F>(store: State<'_, Arc<Store>>, task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&Store) -> Result<T, String> + Send + 'static,
{
    let store = Arc::clone(store.inner());
    tauri::async_runtime::spawn_blocking(move || task(&store))
        .await
        .map_err(|err| format!("Background store task failed: {err}"))?
}

#[tauri::command]
pub fn set_glass_strength(window: WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    platform::apply_glass(&window, strength)
}

#[tauri::command]
pub async fn list_notes(
    store: State<'_, Arc<Store>>,
    filter: Option<NoteFilter>,
) -> Result<Vec<NoteListItem>, String> {
    let filter = filter.unwrap_or_default();
    run_store(store, move |s| s.list_notes(filter)).await
}

#[tauri::command]
pub async fn get_note(store: State<'_, Arc<Store>>, id: String) -> Result<Option<Note>, String> {
    run_store(store, move |s| s.get_note(&id)).await
}

#[tauri::command]
pub async fn create_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    body: Option<String>,
) -> Result<Note, String> {
    let note = run_store(store, move |s| s.create_note(body)).await?;
    events::emit_note_changed(&app, &note.id);
    tray::refresh_tray_menu(&app);
    Ok(note)
}

#[tauri::command]
pub async fn update_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    id: String,
    body: String,
) -> Result<Note, String> {
    let note = run_store(store, move |s| s.update_note(&id, body)).await?;
    events::emit_note_changed(&app, &note.id);
    tray::refresh_tray_menu(&app);
    Ok(note)
}

#[tauri::command]
pub async fn pin_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    id: String,
    pinned: bool,
) -> Result<Note, String> {
    let note = run_store(store, move |s| s.pin_note(&id, pinned)).await?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub async fn duplicate_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    id: String,
) -> Result<Note, String> {
    let note = run_store(store, move |s| s.duplicate_note(&id)).await?;
    events::emit_note_changed(&app, &note.id);
    tray::refresh_tray_menu(&app);
    Ok(note)
}

#[tauri::command]
pub async fn delete_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    id: String,
) -> Result<(), String> {
    let deleted_id = id.clone();
    run_store(store, move |s| s.delete_note(&deleted_id)).await?;
    let app_for_close = app.clone();
    let id_for_close = id.clone();
    let _ = app.run_on_main_thread(move || {
        stickies::close_sticky_window_if_open(&app_for_close, &id_for_close);
    });
    events::emit_note_deleted(&app, &id);
    tray::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub async fn restore_note(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    id: String,
) -> Result<Note, String> {
    let note = run_store(store, move |s| s.restore_note(&id)).await?;
    events::emit_note_changed(&app, &note.id);
    tray::refresh_tray_menu(&app);
    Ok(note)
}

#[tauri::command]
pub async fn search_notes(
    store: State<'_, Arc<Store>>,
    query: String,
) -> Result<Vec<NoteListItem>, String> {
    run_store(store, move |s| s.search_notes(&query)).await
}

#[tauri::command]
pub async fn get_workspace(
    store: State<'_, Arc<Store>>,
    key: String,
) -> Result<Option<Value>, String> {
    run_store(store, move |s| s.get_workspace(&key)).await
}

#[tauri::command]
pub async fn set_workspace(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    key: String,
    value: Value,
) -> Result<(), String> {
    let key_clone = key.clone();
    run_store(store, move |s| s.set_workspace(&key_clone, &value)).await?;
    events::emit_workspace_changed(&app, &key);
    Ok(())
}

#[tauri::command]
pub fn ready_to_quit(
    app: AppHandle,
    window: WebviewWindow,
    coordinator: State<'_, Arc<QuitCoordinator>>,
) {
    if coordinator.mark_window_ready(window.label()) {
        app.exit(0);
    }
}

#[tauri::command]
pub async fn get_main_window_state(
    store: State<'_, Arc<Store>>,
) -> Result<MainWindowState, String> {
    run_store(store, |s| Ok(windows::load_main_window_state(s))).await
}

#[tauri::command]
pub fn set_float_mode(
    app: AppHandle,
    window: WebviewWindow,
    store: State<'_, Arc<Store>>,
    floating: bool,
) -> Result<MainWindowState, String> {
    let next = windows::set_main_float_mode(&window, store.inner(), floating)?;
    events::emit_workspace_changed(&app, WORKSPACE_KEY_MAIN_WINDOW);
    Ok(next)
}

#[tauri::command]
pub async fn list_stickies(store: State<'_, Arc<Store>>) -> Result<Vec<StickyRecord>, String> {
    run_store(store, |s| s.list_stickies()).await
}

#[tauri::command]
pub async fn get_sticky(
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<Option<StickyRecord>, String> {
    run_store(store, move |s| s.get_sticky(&note_id)).await
}

#[tauri::command]
pub fn open_sticky(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<StickyRecord, String> {
    stickies::open_sticky(&app, store.inner(), &note_id)
}

#[tauri::command]
pub fn update_sticky(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
    patch: StickyPatch,
) -> Result<StickyRecord, String> {
    stickies::update_sticky(&app, store.inner(), &note_id, patch)
}

#[tauri::command]
pub fn close_sticky(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<(), String> {
    stickies::close_sticky(&app, store.inner(), &note_id)
}

#[tauri::command]
pub async fn get_stickies_only(store: State<'_, Arc<Store>>) -> Result<bool, String> {
    run_store(store, |s| Ok(stickies::load_stickies_only(s))).await
}

#[tauri::command]
pub fn set_stickies_only(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    enabled: bool,
) -> Result<bool, String> {
    let result = stickies::set_stickies_only(&app, store.inner(), enabled)?;
    tray::refresh_tray_menu(&app);
    Ok(result)
}

#[tauri::command]
pub fn show_main_window(app: AppHandle, store: State<'_, Arc<Store>>) -> Result<(), String> {
    stickies::show_main_window(&app, store.inner())?;
    tray::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub fn set_dock_icon_hidden(app: AppHandle, hidden: bool) -> Result<(), String> {
    platform::set_dock_visible(&app, !hidden)
}

#[tauri::command]
pub fn set_content_protection(app: AppHandle, enabled: bool) -> Result<(), String> {
    stickies::apply_content_protection_all(&app, enabled)
}

#[tauri::command]
pub fn update_global_hotkeys(app: AppHandle, config: HotkeyConfig) -> Result<HotkeyStatus, String> {
    hotkeys::apply_hotkeys(&app, &config)
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|err| format!("Failed to read launch-at-login state: {err}"))
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager
            .enable()
            .map_err(|err| format!("Failed to enable launch at login: {err}"))?;
    } else {
        manager
            .disable()
            .map_err(|err| format!("Failed to disable launch at login: {err}"))?;
    }
    manager
        .is_enabled()
        .map_err(|err| format!("Failed to confirm launch-at-login state: {err}"))
}
