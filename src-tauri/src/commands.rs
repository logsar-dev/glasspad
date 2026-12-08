use std::path::PathBuf;
use std::sync::{mpsc, Arc};

use serde_json::Value;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::crash_log;
use crate::events;
use crate::io::{
    self, BackdropImageInfo, ImportNotesSummary, ImportWorkspaceSummary, WorkspaceImportMode,
    WorkspaceInspection,
};
use crate::platform::{self, GlassStrength};
use crate::store::{Note, NoteFilter, NoteListItem, StickyRecord, Store};
use crate::updater::{self, AppInfo, UpdateInfo};
use crate::windows::{
    self,
    hotkeys::{self, HotkeyConfig, HotkeyStatus},
    menubar,
    stickies::{self, StickyPatch, WORKSPACE_KEY_STICKIES_ONLY},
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

/// Runs work that may create a webview window (stickies, a recreated main
/// window) off the main thread. A sync command runs inside WebView2's IPC
/// handler on Windows, and building a window there deadlocks every webview
/// (wry#583), so window-creating commands must be async and use this helper.
async fn run_window_task<T, F>(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    task: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&AppHandle, &Store) -> Result<T, String> + Send + 'static,
{
    let store = Arc::clone(store.inner());
    tauri::async_runtime::spawn_blocking(move || task(&app, &store))
        .await
        .map_err(|err| format!("Background window task failed: {err}"))?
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
pub async fn open_sticky(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<StickyRecord, String> {
    run_window_task(app, store, move |app, store| {
        stickies::open_sticky(app, store, &note_id)
    })
    .await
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
pub async fn close_sticky(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<(), String> {
    run_window_task(app, store, move |app, store| {
        stickies::close_sticky(app, store, &note_id)?;
        tray::refresh_tray_menu(app);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn get_stickies_only(store: State<'_, Arc<Store>>) -> Result<bool, String> {
    run_store(store, |s| Ok(stickies::load_stickies_only(s))).await
}

#[tauri::command]
pub async fn set_stickies_only(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    enabled: bool,
) -> Result<bool, String> {
    run_window_task(app, store, move |app, store| {
        let result = stickies::set_stickies_only(app, store, enabled)?;
        tray::refresh_tray_menu(app);
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn show_main_window(app: AppHandle, store: State<'_, Arc<Store>>) -> Result<(), String> {
    run_window_task(app, store, |app, store| {
        stickies::show_main_window(app, store)?;
        tray::refresh_tray_menu(app);
        Ok(())
    })
    .await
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

fn file_path_to_pathbuf(fp: FilePath) -> Result<PathBuf, String> {
    fp.into_path()
        .map_err(|err| format!("Selected path is not a local filesystem path: {err}"))
}

#[tauri::command]
pub async fn export_note_dialog(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
    format: String,
) -> Result<Option<String>, String> {
    let ext = match format.trim().to_ascii_lowercase().as_str() {
        "md" => "md",
        "txt" => "txt",
        other => {
            return Err(format!(
                "Unsupported export format '{other}'; expected 'md' or 'txt'."
            ));
        }
    };

    let note_id_for_lookup = note_id.clone();
    let note = run_store(store.clone(), move |s| s.get_note(&note_id_for_lookup))
        .await?
        .filter(|n| n.deleted_at.is_none())
        .ok_or_else(|| format!("Note '{note_id}' not found"))?;

    let default_name = format!("{}.{ext}", io::sanitize_filename(&note.title));
    let filter_name = if ext == "md" {
        "Markdown"
    } else {
        "Plain Text"
    };

    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("Export Note")
        .set_file_name(&default_name)
        .add_filter(filter_name, &[ext])
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Save dialog task failed: {err}"))?
        .map_err(|err| format!("Save dialog channel closed: {err}"))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let dest = file_path_to_pathbuf(file_path)?;
    let dest_for_store = dest.clone();
    run_store(store, move |s| {
        io::export_note_to_path(s, &note_id, &dest_for_store)
    })
    .await?;

    Ok(Some(dest.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn export_all_notes_dialog(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
) -> Result<Option<usize>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("Choose Folder to Export All Notes")
        .pick_folder(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Folder dialog task failed: {err}"))?
        .map_err(|err| format!("Folder dialog channel closed: {err}"))?;

    let Some(folder_path) = picked else {
        return Ok(None);
    };
    let dest_dir = file_path_to_pathbuf(folder_path)?;
    let count = run_store(store, move |s| io::export_all_notes_to_folder(s, &dest_dir)).await?;
    Ok(Some(count))
}

#[tauri::command]
pub async fn export_workspace_dialog(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
) -> Result<Option<String>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("Export Full Workspace")
        .set_file_name("glassnotes-workspace.json")
        .add_filter("Glass Notes Workspace", &["json"])
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Save dialog task failed: {err}"))?
        .map_err(|err| format!("Save dialog channel closed: {err}"))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let dest = file_path_to_pathbuf(file_path)?;
    let dest_for_store = dest.clone();
    run_store(store, move |s| {
        io::export_workspace_to_json(s, &dest_for_store).map(|_| ())
    })
    .await?;

    Ok(Some(dest.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn pick_import_files_dialog(app: AppHandle) -> Result<Vec<String>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("Import Notes or Workspace")
        .add_filter("Glass Notes Files", &["md", "txt", "json"])
        .pick_files(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Open dialog task failed: {err}"))?
        .map_err(|err| format!("Open dialog channel closed: {err}"))?;

    let Some(files) = picked else {
        return Ok(Vec::new());
    };

    let mut paths = Vec::with_capacity(files.len());
    for fp in files {
        paths.push(file_path_to_pathbuf(fp)?.to_string_lossy().to_string());
    }
    Ok(paths)
}

#[tauri::command]
pub async fn import_note_files(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    paths: Vec<String>,
) -> Result<ImportNotesSummary, String> {
    let path_bufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let summary = run_store(store, move |s| io::import_note_files(s, &path_bufs)).await?;
    for id in &summary.note_ids {
        events::emit_note_changed(&app, id);
    }
    tray::refresh_tray_menu(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn inspect_workspace_import(path: String) -> Result<WorkspaceInspection, String> {
    let path_buf = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || io::inspect_workspace_json(&path_buf))
        .await
        .map_err(|err| format!("Workspace inspection task failed: {err}"))?
}

#[tauri::command]
pub async fn import_workspace_json(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    path: String,
    mode: WorkspaceImportMode,
) -> Result<ImportWorkspaceSummary, String> {
    let path_buf = PathBuf::from(path);
    let summary = run_store(store.clone(), move |s| {
        io::import_workspace_json(s, &path_buf, mode)
    })
    .await?;

    let close_removed = mode == WorkspaceImportMode::Replace;
    let app_for_ui = app.clone();
    let store_for_ui = Arc::clone(store.inner());
    let _ = app.run_on_main_thread(move || {
        let _ =
            stickies::reconcile_stickies_after_import(&app_for_ui, &store_for_ui, close_removed);
        if let Ok(settings) = store_for_ui.get_workspace("settings") {
            let strength = platform::glass_strength_from_settings(settings.as_ref());
            let hide_dock = platform::hide_dock_icon_from_settings(settings.as_ref());
            let hide_screen = platform::hide_from_screen_sharing_from_settings(settings.as_ref());
            let hk = hotkeys::hotkeys_from_settings(settings.as_ref());
            for win in app_for_ui.webview_windows().values() {
                let _ = platform::apply_glass(win, strength);
                let _ = platform::set_content_protected(win, hide_screen);
            }
            let _ = platform::set_dock_visible(&app_for_ui, !hide_dock);
            let _ = hotkeys::apply_hotkeys(&app_for_ui, &hk);
        }
        tray::refresh_tray_menu(&app_for_ui);
    });

    for key in [
        "settings",
        "tabs",
        "sidebar",
        WORKSPACE_KEY_MAIN_WINDOW,
        WORKSPACE_KEY_STICKIES_ONLY,
    ] {
        events::emit_workspace_changed(&app, key);
    }

    // Broadcast note updates so open stickies and other windows refresh immediately.
    if let Ok(active_notes) = run_store(store, |s| s.list_all_active_notes()).await {
        for note in active_notes {
            events::emit_note_changed(&app, &note.id);
        }
    }
    events::emit_notes_reloaded(&app);

    Ok(summary)
}

#[tauri::command]
pub async fn pick_backdrop_image_dialog(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
) -> Result<Option<BackdropImageInfo>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("Choose Reference Backdrop Image")
        .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Image picker task failed: {err}"))?
        .map_err(|err| format!("Image picker channel closed: {err}"))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let src = file_path_to_pathbuf(file_path)?;
    let info = run_store(store, move |s| {
        let dir = s
            .app_data_dir()
            .ok_or_else(|| "App data directory is unavailable".to_string())?;
        io::import_backdrop_image(&src, dir)
    })
    .await?;

    Ok(Some(info))
}

#[tauri::command]
pub async fn import_backdrop_image(
    store: State<'_, Arc<Store>>,
    path: String,
) -> Result<BackdropImageInfo, String> {
    let src = PathBuf::from(path);
    run_store(store, move |s| {
        let dir = s
            .app_data_dir()
            .ok_or_else(|| "App data directory is unavailable".to_string())?;
        io::import_backdrop_image(&src, dir)
    })
    .await
}

#[tauri::command]
pub async fn read_backdrop_image(
    store: State<'_, Arc<Store>>,
    filename: String,
) -> Result<String, String> {
    run_store(store, move |s| {
        let dir = s
            .app_data_dir()
            .ok_or_else(|| "App data directory is unavailable".to_string())?;
        io::read_backdrop_image_data_url(dir, &filename)
    })
    .await
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    updater::app_info()
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    platform::open_url(&url)
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    updater::check_for_update(&app).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    updater::install_available_update(&app).await
}

#[tauri::command]
pub fn close_main_window(app: AppHandle) -> Result<(), String> {
    windows::close_main_window(&app)
}

#[tauri::command]
pub fn open_logs_folder(app: AppHandle) -> Result<(), String> {
    let logs_dir = match app.path().app_data_dir() {
        Ok(dir) => crash_log::logs_dir_for_app_data(&dir),
        Err(_) => crash_log::current_logs_dir()
            .ok_or_else(|| "Logs folder path is unavailable".to_string())?,
    };
    std::fs::create_dir_all(&logs_dir).map_err(|err| {
        format!(
            "Failed to create logs folder '{}': {err}",
            logs_dir.display()
        )
    })?;
    platform::open_folder(&logs_dir)
}

#[tauri::command]
pub fn toggle_menubar_panel(app: AppHandle) -> Result<bool, String> {
    menubar::toggle_menubar_panel(&app)
}

#[tauri::command]
pub fn hide_menubar_panel(app: AppHandle) -> Result<(), String> {
    menubar::hide_menubar_panel(&app)
}

#[tauri::command]
pub async fn open_sticky_from_menubar(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<StickyRecord, String> {
    run_window_task(app, store, move |app, store| {
        menubar::open_sticky_from_menubar(app, store, &note_id)
    })
    .await
}

#[tauri::command]
pub async fn create_note_from_menubar(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
) -> Result<StickyRecord, String> {
    run_window_task(app, store, |app, store| {
        let record = menubar::create_note_from_menubar(app, store)?;
        tray::refresh_tray_menu(app);
        Ok(record)
    })
    .await
}

#[tauri::command]
pub async fn open_note_in_main_from_menubar(
    app: AppHandle,
    store: State<'_, Arc<Store>>,
    note_id: String,
) -> Result<(), String> {
    run_window_task(app, store, move |app, store| {
        menubar::open_note_in_main_from_menubar(app, store, &note_id)?;
        tray::refresh_tray_menu(app);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    /// Helpers that can build a webview window. Calling them from a sync
    /// command deadlocks every webview on Windows (wry#583), so any command
    /// that reaches them must be `async` and go through `run_window_task`.
    const WINDOW_CREATING_CALLS: &[&str] = &[
        "stickies::open_sticky",
        // Can leave Stickies Only mode, which may recreate the main window.
        "stickies::close_sticky",
        "stickies::set_stickies_only",
        "stickies::show_main_window",
        "stickies::create_quick_sticky_note",
        "menubar::open_sticky_from_menubar",
        "menubar::create_note_from_menubar",
        "menubar::open_note_in_main_from_menubar",
        "menubar::init_menubar_panel",
        "ensure_main_window",
    ];

    #[test]
    fn window_creating_commands_are_async() {
        let source = include_str!("commands.rs");
        let source = source.split("#[cfg(test)]").next().unwrap_or(source);
        let mut checked = 0;
        for chunk in source.split("#[tauri::command]").skip(1) {
            let header = chunk.lines().find(|l| l.contains("fn ")).unwrap_or("");
            if WINDOW_CREATING_CALLS
                .iter()
                .any(|call| chunk.contains(call))
            {
                checked += 1;
                assert!(
                    header.contains("async fn"),
                    "command must be async because it can create a window: {header}"
                );
            }
        }
        assert!(
            checked >= 6,
            "expected to check the window-creating commands"
        );
    }
}
