use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::Value;
use tauri::{AppHandle, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::events;
use crate::platform::{self, GlassStrength};
use crate::store::{Note, NoteFilter, Store};

// TEMP: Phase 1 multi-window sync test counter
static SECOND_WINDOW_COUNTER: AtomicUsize = AtomicUsize::new(1);

#[tauri::command]
pub fn set_glass_strength(window: WebviewWindow, strength: GlassStrength) -> Result<(), String> {
    platform::apply_glass(&window, strength)
}

#[tauri::command]
pub fn list_notes(
    store: State<'_, Store>,
    filter: Option<NoteFilter>,
) -> Result<Vec<Note>, String> {
    store.list_notes(filter.unwrap_or_default())
}

#[tauri::command]
pub fn get_note(store: State<'_, Store>, id: String) -> Result<Option<Note>, String> {
    store.get_note(&id)
}

#[tauri::command]
pub fn create_note(
    app: AppHandle,
    store: State<'_, Store>,
    body: Option<String>,
) -> Result<Note, String> {
    let note = store.create_note(body)?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub fn update_note(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    body: String,
) -> Result<Note, String> {
    let note = store.update_note(&id, body)?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub fn pin_note(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    pinned: bool,
) -> Result<Note, String> {
    let note = store.pin_note(&id, pinned)?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub fn duplicate_note(app: AppHandle, store: State<'_, Store>, id: String) -> Result<Note, String> {
    let note = store.duplicate_note(&id)?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub fn delete_note(app: AppHandle, store: State<'_, Store>, id: String) -> Result<(), String> {
    store.delete_note(&id)?;
    events::emit_note_deleted(&app, &id);
    Ok(())
}

#[tauri::command]
pub fn restore_note(app: AppHandle, store: State<'_, Store>, id: String) -> Result<Note, String> {
    let note = store.restore_note(&id)?;
    events::emit_note_changed(&app, &note.id);
    Ok(note)
}

#[tauri::command]
pub fn search_notes(store: State<'_, Store>, query: String) -> Result<Vec<Note>, String> {
    store.search_notes(&query)
}

#[tauri::command]
pub fn get_workspace(store: State<'_, Store>, key: String) -> Result<Option<Value>, String> {
    store.get_workspace(&key)
}

#[tauri::command]
pub fn set_workspace(
    app: AppHandle,
    store: State<'_, Store>,
    key: String,
    value: Value,
) -> Result<(), String> {
    store.set_workspace(&key, &value)?;
    events::emit_workspace_changed(&app, &key);
    Ok(())
}

// TEMP: Phase 1 multi-window sync test command
#[tauri::command]
pub fn open_second_window(app: AppHandle) -> Result<String, String> {
    let idx = SECOND_WINDOW_COUNTER.fetch_add(1, Ordering::Relaxed);
    let label = format!("phase1-window-{idx}");

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(format!("Glass Notes — Window {}", idx + 1))
        .inner_size(760.0, 560.0)
        .min_inner_size(420.0, 320.0)
        .transparent(true)
        .decorations(false)
        .shadow(true)
        .build()
        .map_err(|err| format!("Failed to open second window: {err}"))?;

    if let Err(err) = platform::apply_glass(&window, GlassStrength::Medium) {
        eprintln!("Glass Notes: failed to apply glass effect to '{label}': {err}");
    }

    Ok(label)
}
