use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const NOTE_CHANGED: &str = "note:changed";
pub const NOTE_DELETED: &str = "note:deleted";
pub const WORKSPACE_CHANGED: &str = "workspace:changed";
pub const APP_WILL_QUIT: &str = "app:will-quit";

#[derive(Debug, Clone, Serialize)]
pub struct NoteEventPayload {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceEventPayload {
    pub key: String,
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
