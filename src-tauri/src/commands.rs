use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, State, WebviewWindow};

use crate::events;
use crate::platform::{self, GlassStrength};
use crate::store::{Note, NoteFilter, NoteListItem, Store};
use crate::windows::{self, MainWindowState, QuitCoordinator, WORKSPACE_KEY_MAIN_WINDOW};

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
    events::emit_note_deleted(&app, &id);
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
