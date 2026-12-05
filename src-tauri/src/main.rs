// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod events;
mod io;
mod platform;
mod store;
mod windows;

use std::path::Path;
use std::sync::Arc;

use platform::GlassStrength;
use store::{backups::BACKUPS_DIR_NAME, Store, DB_FILENAME};
use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

fn handle_database_open_error(app: &tauri::App, app_data_dir: &Path, err: &str) {
    if let Some(main_window) = app.get_webview_window("main") {
        let _ = main_window.hide();
    }

    let db_path = app_data_dir.join(DB_FILENAME);
    let backups_dir = app_data_dir.join(BACKUPS_DIR_NAME);
    let folder_to_open = if backups_dir.exists() {
        backups_dir
    } else {
        app_data_dir.to_path_buf()
    };

    let message = format!(
        "Glass Notes could not open its database.\n\nFile: {}\nError: {}\n\nYou can open the backups folder to inspect or recover a previous copy.",
        db_path.display(),
        err
    );

    let handle = app.handle().clone();
    app.dialog()
        .message(message)
        .title("Glass Notes — Database Error")
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Open backups folder".to_string(),
            "Quit".to_string(),
        ))
        .show(move |open_backups| {
            if open_backups {
                if let Err(open_err) = platform::open_folder(&folder_to_open) {
                    eprintln!("Glass Notes: failed to open backups folder: {open_err}");
                }
            }
            handle.exit(1);
        });
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.unminimize();
                let _ = main_window.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;

            let store = match Store::open(&app_data_dir) {
                Ok(store) => store,
                Err(err) => {
                    eprintln!("Glass Notes: failed to open database: {err}");
                    handle_database_open_error(app, &app_data_dir, &err);
                    return Ok(());
                }
            };

            if let Err(err) = store.purge_deleted() {
                eprintln!("Glass Notes: failed to purge soft-deleted notes on launch: {err}");
            }

            if let Err(err) = store.run_daily_backup() {
                eprintln!("Glass Notes: failed to run daily backup on launch: {err}");
            }

            if let Err(err) = store.seed_welcome_note_if_needed() {
                eprintln!("Glass Notes: failed to seed welcome note on launch: {err}");
            }

            app.manage(Arc::new(store));

            let main_window = app
                .get_webview_window("main")
                .ok_or_else(|| "Main window not found during startup".to_string())?;

            // Native glass is cosmetic; keep opening the window with the CSS
            // tint fallback if the OS or driver rejects the effect.
            if let Err(err) = platform::apply_glass(&main_window, GlassStrength::Medium) {
                eprintln!("Glass Notes: failed to apply startup glass effect: {err}");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::set_glass_strength,
            commands::list_notes,
            commands::get_note,
            commands::create_note,
            commands::update_note,
            commands::pin_note,
            commands::duplicate_note,
            commands::delete_note,
            commands::restore_note,
            commands::search_notes,
            commands::get_workspace,
            commands::set_workspace,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        eprintln!("Glass Notes failed to run: {err}");
        std::process::exit(1);
    }
}
