// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod events;
mod io;
mod platform;
mod store;
mod windows;

use platform::GlassStrength;
use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;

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
        .invoke_handler(tauri::generate_handler![commands::set_glass_strength]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        eprintln!("Glass Notes failed to run: {err}");
        std::process::exit(1);
    }
}
