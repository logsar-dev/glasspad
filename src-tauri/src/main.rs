// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod crash_log;
mod events;
mod io;
mod platform;
mod store;
mod updater;
mod windows;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use store::{backups::BACKUPS_DIR_NAME, Store, DB_FILENAME};
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use windows::{QuitAction, QuitCoordinator};

const QUIT_FLUSH_TIMEOUT: Duration = Duration::from_secs(1);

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

fn release_all_panels(app_handle: &tauri::AppHandle) {
    for (label, win) in app_handle.webview_windows() {
        if let Err(err) = platform::release_panel(&win) {
            crash_log::log_runtime_error("release_all_panels", &format!("window '{label}': {err}"));
        }
    }
}

fn main() {
    // Install the crash-log panic hook before building Tauri so panics in
    // startup or library code are never lost when launched outside Terminal.
    let initial_logs_dir =
        platform::default_app_data_dir().map(|dir| crash_log::logs_dir_for_app_data(&dir));
    crash_log::install_panic_hook(initial_logs_dir);

    let quit_coordinator = Arc::new(QuitCoordinator::new());

    let app = platform::init_plugins(tauri::Builder::default())
        .manage(Arc::clone(&quit_coordinator))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(store) = app.try_state::<Arc<Store>>() {
                // Leave Stickies Only too, so the mode, the tray tick and the next
                // launch agree with the main window the user just asked for.
                if let Err(err) = windows::stickies::show_main_window(app, store.inner()) {
                    eprintln!("Glass Notes: failed to show main window for second launch: {err}");
                }
                windows::tray::refresh_tray_menu(app);
            } else if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.show();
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

            crash_log::set_logs_dir(crash_log::logs_dir_for_app_data(&app_data_dir));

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

            let startup_settings = match store.get_workspace("settings") {
                Ok(settings) => settings,
                Err(err) => {
                    eprintln!("Glass Notes: failed to read startup settings: {err}");
                    None
                }
            };
            let initial_glass_strength =
                platform::glass_strength_from_settings(startup_settings.as_ref());
            let initial_hide_dock =
                platform::hide_dock_icon_from_settings(startup_settings.as_ref());
            let initial_hide_screen_sharing =
                platform::hide_from_screen_sharing_from_settings(startup_settings.as_ref());
            let initial_hotkeys =
                windows::hotkeys::hotkeys_from_settings(startup_settings.as_ref());

            app.manage(Arc::new(store));

            let main_window = app
                .get_webview_window("main")
                .ok_or_else(|| "Main window not found during startup".to_string())?;

            // Prepare the main window's panel class once before the first
            // RunLoop display cycle attaches AppKit KVO observers.
            if let Err(err) = platform::prepare_panel(&main_window) {
                eprintln!("Glass Notes: failed to prepare main window panel: {err}");
            }

            // Native glass is cosmetic; keep opening the window with the CSS
            // tint fallback if the OS or driver rejects the effect.
            if let Err(err) = platform::apply_glass(&main_window, initial_glass_strength) {
                eprintln!("Glass Notes: failed to apply startup glass effect: {err}");
            }

            if initial_hide_dock {
                if let Err(err) = platform::set_dock_visible(app.handle(), false) {
                    eprintln!("Glass Notes: failed to hide Dock icon on launch: {err}");
                }
            }

            if initial_hide_screen_sharing {
                if let Err(err) = platform::set_content_protected(&main_window, true) {
                    eprintln!(
                        "Glass Notes: failed to enable screen-sharing protection on launch: {err}"
                    );
                }
            }

            if let Some(store) = app.try_state::<Arc<Store>>() {
                if let Err(err) =
                    windows::restore_main_window_on_launch(&main_window, store.inner())
                {
                    eprintln!("Glass Notes: failed to restore main window geometry: {err}");
                }
                if let Err(err) =
                    windows::stickies::restore_stickies_on_launch(app.handle(), store.inner())
                {
                    eprintln!("Glass Notes: failed to restore sticky windows: {err}");
                }
                if let Err(err) = windows::menubar::init_menubar_panel(app.handle(), store.inner())
                {
                    eprintln!("Glass Notes: failed to initialize menubar panel: {err}");
                }
                if let Err(err) = windows::tray::init_tray(app.handle(), store.inner()) {
                    eprintln!("Glass Notes: failed to initialize tray icon: {err}");
                }
            }

            match windows::hotkeys::apply_hotkeys(app.handle(), &initial_hotkeys) {
                Ok(status) => {
                    for err in status.errors {
                        eprintln!("Glass Notes: {err}");
                    }
                }
                Err(err) => {
                    eprintln!("Glass Notes: failed to register global hotkeys on launch: {err}");
                }
            }

            updater::start_background_update_checker(app.handle().clone());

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
            commands::ready_to_quit,
            commands::get_main_window_state,
            commands::set_float_mode,
            commands::list_stickies,
            commands::get_sticky,
            commands::open_sticky,
            commands::update_sticky,
            commands::close_sticky,
            commands::get_stickies_only,
            commands::set_stickies_only,
            commands::show_main_window,
            commands::set_dock_icon_hidden,
            commands::set_content_protection,
            commands::update_global_hotkeys,
            commands::get_autostart,
            commands::set_autostart,
            commands::export_note_dialog,
            commands::export_all_notes_dialog,
            commands::export_workspace_dialog,
            commands::pick_import_files_dialog,
            commands::import_note_files,
            commands::inspect_workspace_import,
            commands::import_workspace_json,
            commands::pick_backdrop_image_dialog,
            commands::import_backdrop_image,
            commands::read_backdrop_image,
            commands::get_app_info,
            commands::open_external_url,
            commands::check_for_updates,
            commands::install_update,
            commands::close_main_window,
            commands::open_logs_folder,
            commands::toggle_menubar_panel,
            commands::hide_menubar_panel,
            commands::open_sticky_from_menubar,
            commands::create_note_from_menubar,
            commands::open_note_in_main_from_menubar,
        ])
        .build(tauri::generate_context!());

    let app = match app {
        Ok(app) => app,
        Err(err) => {
            eprintln!("Glass Notes failed to initialize: {err}");
            std::process::exit(1);
        }
    };

    app.run(move |app_handle, event| match event {
        RunEvent::ExitRequested { code, api, .. } => {
            // Non-zero exits (e.g. fatal database error dialog) exit immediately.
            if matches!(code, Some(c) if c != 0) {
                release_all_panels(app_handle);
                return;
            }

            // The menu bar panel holds no unsaved editor text, so exclude it
            // from quit-flush waiting to avoid slowing down Cmd+Q.
            let labels: Vec<String> = app_handle
                .webview_windows()
                .into_keys()
                .filter(|label| label != windows::menubar::MENUBAR_PANEL_LABEL)
                .collect();
            match quit_coordinator.begin_quit(labels) {
                QuitAction::AllowExit => {
                    release_all_panels(app_handle);
                }
                QuitAction::AlreadyInProgress => {
                    api.prevent_exit();
                }
                QuitAction::WaitForWindows => {
                    api.prevent_exit();
                    events::emit_app_will_quit(app_handle);

                    // Bound quit latency at 1 s in case a webview fails to answer.
                    let coordinator = Arc::clone(&quit_coordinator);
                    let handle = app_handle.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(QUIT_FLUSH_TIMEOUT);
                        if coordinator.force_allow_exit() {
                            handle.exit(0);
                        }
                    });
                }
            }
        }
        RunEvent::Exit => {
            release_all_panels(app_handle);
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } => {
            if label == windows::menubar::MENUBAR_PANEL_LABEL {
                // Keep the persistent menu bar popover alive; hide it instead.
                api.prevent_close();
                let _ = windows::menubar::hide_menubar_panel(app_handle);
            } else if let Some(window) = app_handle.get_webview_window(&label) {
                if let Err(err) = platform::release_panel(&window) {
                    crash_log::log_runtime_error(
                        "CloseRequested release_panel",
                        &format!("window '{label}': {err}"),
                    );
                }
            }
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Focused(false),
            ..
        } => {
            if label == windows::menubar::MENUBAR_PANEL_LABEL {
                windows::menubar::handle_menubar_panel_blur(app_handle);
            }
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Moved(_),
            ..
        } => {
            if let Some(window) = app_handle.get_webview_window(&label) {
                platform::handle_window_moved(&window);
                if let Some(store) = app_handle.try_state::<Arc<Store>>() {
                    if label == "main" {
                        windows::schedule_save_main_window_bounds(&window, store.inner());
                    } else if windows::stickies::note_id_from_sticky_label(&label).is_some() {
                        windows::stickies::schedule_save_sticky_bounds(&window, store.inner());
                    }
                }
            }
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Resized(_),
            ..
        } => {
            if let (Some(window), Some(store)) = (
                app_handle.get_webview_window(&label),
                app_handle.try_state::<Arc<Store>>(),
            ) {
                if label == "main" {
                    windows::schedule_save_main_window_bounds(&window, store.inner());
                } else if windows::stickies::note_id_from_sticky_label(&label).is_some() {
                    windows::stickies::schedule_save_sticky_bounds(&window, store.inner());
                }
            }
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Destroyed,
            ..
        } => {
            platform::clear_window_state(&label);
            windows::stickies::clear_sticky_debounce(&label);
            if quit_coordinator.mark_window_ready(&label) {
                app_handle.exit(0);
            }
        }
        other => {
            if platform::is_reopen_without_visible_windows(&other) {
                if let Some(store) = app_handle.try_state::<Arc<Store>>() {
                    let _ = windows::stickies::show_main_window(app_handle, store.inner());
                }
            }
        }
    });
}
