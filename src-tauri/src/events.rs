use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const NOTE_CHANGED: &str = "note:changed";
pub const NOTE_DELETED: &str = "note:deleted";
pub const NOTES_RELOADED: &str = "notes:reloaded";
pub const WORKSPACE_CHANGED: &str = "workspace:changed";
pub const STICKY_CHANGED: &str = "sticky:changed";
pub const APP_WILL_QUIT: &str = "app:will-quit";
pub const APP_OPEN_NOTE: &str = "app:open-note";
pub const APP_OPEN_SETTINGS: &str = "app:open-settings";
pub const APP_OPEN_ABOUT: &str = "app:open-about";
pub const APP_UPDATE_AVAILABLE: &str = "app:update-available";
pub const MENUBAR_PANEL_OPENED: &str = "menubar:opened";

#[derive(Debug, Clone, Serialize)]
pub struct NoteEventPayload {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceEventPayload {
    pub key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickyEventPayload {
    pub note_id: String,
}

pub fn emit_note_changed(app: &AppHandle, id: &str) {
    if let Err(err) = app.emit(NOTE_CHANGED, NoteEventPayload { id: id.to_string() }) {
        eprintln!("Glass Notes: failed to emit {NOTE_CHANGED} for '{id}': {err}");
    }
}

pub fn emit_note_deleted(app: &AppHandle, id: &str) {
    if let Err(err) = app.emit(NOTE_DELETED, NoteEventPayload { id: id.to_string() }) {
        eprintln!("Glass Notes: failed to emit {NOTE_DELETED} for '{id}': {err}");
    }
}

pub fn emit_workspace_changed(app: &AppHandle, key: &str) {
    if let Err(err) = app.emit(
        WORKSPACE_CHANGED,
        WorkspaceEventPayload {
            key: key.to_string(),
        },
    ) {
        eprintln!("Glass Notes: failed to emit {WORKSPACE_CHANGED} for '{key}': {err}");
    }
}

pub fn emit_app_will_quit(app: &AppHandle) {
    if let Err(err) = app.emit(APP_WILL_QUIT, ()) {
        eprintln!("Glass Notes: failed to emit {APP_WILL_QUIT}: {err}");
    }
}

pub fn emit_sticky_changed(app: &AppHandle, note_id: &str) {
    if let Err(err) = app.emit(
        STICKY_CHANGED,
        StickyEventPayload {
            note_id: note_id.to_string(),
        },
    ) {
        eprintln!("Glass Notes: failed to emit {STICKY_CHANGED} for '{note_id}': {err}");
    }
}

pub fn emit_open_note(app: &AppHandle, id: &str) {
    if let Err(err) = app.emit(APP_OPEN_NOTE, NoteEventPayload { id: id.to_string() }) {
        eprintln!("Glass Notes: failed to emit {APP_OPEN_NOTE} for '{id}': {err}");
    }
}

pub fn emit_open_settings(app: &AppHandle) {
    if let Err(err) = app.emit(APP_OPEN_SETTINGS, ()) {
        eprintln!("Glass Notes: failed to emit {APP_OPEN_SETTINGS}: {err}");
    }
}

pub fn emit_notes_reloaded(app: &AppHandle) {
    if let Err(err) = app.emit(NOTES_RELOADED, ()) {
        eprintln!("Glass Notes: failed to emit {NOTES_RELOADED}: {err}");
    }
}

pub fn emit_open_about(app: &AppHandle) {
    if let Err(err) = app.emit(APP_OPEN_ABOUT, ()) {
        eprintln!("Glass Notes: failed to emit {APP_OPEN_ABOUT}: {err}");
    }
}

pub fn emit_menubar_panel_opened(app: &AppHandle) {
    if let Err(err) = app.emit(MENUBAR_PANEL_OPENED, ()) {
        eprintln!("Glass Notes: failed to emit {MENUBAR_PANEL_OPENED}: {err}");
    }
}
