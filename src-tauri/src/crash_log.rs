use std::backtrace::Backtrace;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::panic::PanicHookInfo;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub const LOGS_DIR_NAME: &str = "logs";
pub const MAX_CRASH_LOGS: usize = 5;
const CRASH_LOG_PREFIX: &str = "crash-";
const CRASH_LOG_EXT: &str = ".log";
const RUNTIME_ERROR_LOG_FILE: &str = "runtime-errors.log";
const MAX_RUNTIME_LOG_BYTES: u64 = 256 * 1024;

static LOGS_DIR: LazyLock<Mutex<Option<PathBuf>>> = LazyLock::new(|| Mutex::new(None));

/// Updates the active logs directory once Tauri resolves `app_data_dir()`.
pub fn set_logs_dir(dir: PathBuf) {
    let mut guard = match LOGS_DIR.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    *guard = Some(dir);
}

pub fn current_logs_dir() -> Option<PathBuf> {
    let guard = match LOGS_DIR.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    guard.clone()
}

pub fn logs_dir_for_app_data(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(LOGS_DIR_NAME)
}

fn unix_timestamp_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn extract_panic_message(info: &PanicHookInfo<'_>) -> String {
    if let Some(s) = info.payload().downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = info.payload().downcast_ref::<String>() {
        s.clone()
    } else {
        "Non-string panic payload".to_string()
    }
}

/// Formats a structured crash report with version, thread, location, message,
/// and full backtrace.
pub fn format_crash_report(
    app_version: &str,
    unix_ms: u128,
    thread_name: &str,
    location: Option<(&str, u32, u32)>,
    message: &str,
    backtrace: &str,
) -> String {
    let location_str = match location {
        Some((file, line, col)) => format!("{file}:{line}:{col}"),
        None => "unknown".to_string(),
    };

    format!(
        "Glass Notes Crash Report\n\
         Version: {app_version}\n\
         Timestamp (unix_ms): {unix_ms}\n\
         Thread: {thread_name}\n\
         Location: {location_str}\n\
         Message: {message}\n\
         \n\
         Backtrace:\n\
         {backtrace}\n"
    )
}

fn parse_crash_log_timestamp(path: &Path) -> Option<u128> {
    let name = path.file_name()?.to_str()?;
    let rest = name.strip_prefix(CRASH_LOG_PREFIX)?;
    let stem = rest.strip_suffix(CRASH_LOG_EXT)?;
    // Support optional collision suffix like `crash-1700000000000-1.log`.
    let ts_part = stem.split('-').next()?;
    ts_part.parse::<u128>().ok()
}

/// Keeps only the newest `keep_newest` `crash-*.log` files in `logs_dir`.
pub fn prune_crash_logs(logs_dir: &Path, keep_newest: usize) -> Result<(), String> {
    let entries = fs::read_dir(logs_dir).map_err(|err| {
        format!(
            "Failed to read logs directory '{}': {err}",
            logs_dir.display()
        )
    })?;

    let mut crash_files: Vec<(u128, String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(ts) = parse_crash_log_timestamp(&path) {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            crash_files.push((ts, name, path));
        }
    }

    // Sort newest first (timestamp descending, then filename descending).
    crash_files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    for (_, _, old_path) in crash_files.into_iter().skip(keep_newest) {
        let _ = fs::remove_file(old_path);
    }

    Ok(())
}

/// Writes `report` to `<logs_dir>/crash-<unix_ms>.log` and prunes older crash
/// logs so at most `MAX_CRASH_LOGS` remain.
pub fn write_crash_log(logs_dir: &Path, report: &str, unix_ms: u128) -> Result<PathBuf, String> {
    fs::create_dir_all(logs_dir).map_err(|err| {
        format!(
            "Failed to create logs directory '{}': {err}",
            logs_dir.display()
        )
    })?;

    let mut candidate = logs_dir.join(format!("{CRASH_LOG_PREFIX}{unix_ms}{CRASH_LOG_EXT}"));
    let mut suffix = 1u32;
    while candidate.exists() {
        candidate = logs_dir.join(format!(
            "{CRASH_LOG_PREFIX}{unix_ms}-{suffix}{CRASH_LOG_EXT}"
        ));
        suffix = suffix.saturating_add(1);
    }

    fs::write(&candidate, report)
        .map_err(|err| format!("Failed to write crash log '{}': {err}", candidate.display()))?;

    let _ = prune_crash_logs(logs_dir, MAX_CRASH_LOGS);
    Ok(candidate)
}

/// Records a non-fatal critical runtime error (such as a failed window close or
/// panel teardown) to both stderr and `<app data>/logs/runtime-errors.log`.
pub fn log_runtime_error(context: &str, message: &str) {
    let ts = unix_timestamp_ms();
    let line = format!("[{ts}] {context}: {message}\n");
    eprintln!("Glass Notes: {context}: {message}");

    let Some(logs_dir) = current_logs_dir() else {
        return;
    };
    if fs::create_dir_all(&logs_dir).is_err() {
        return;
    }
    let path = logs_dir.join(RUNTIME_ERROR_LOG_FILE);
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() >= MAX_RUNTIME_LOG_BYTES {
            let _ = fs::remove_file(&path);
        }
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = file.write_all(line.as_bytes());
    }
}

/// Installs the global panic hook before Tauri initializes so panics on any
/// thread (including library code in Finder-launched macOS bundles where stderr
/// is discarded) are persisted to `<app data>/logs/crash-<unix_ms>.log`.
pub fn install_panic_hook(initial_logs_dir: Option<PathBuf>) {
    if let Some(dir) = initial_logs_dir {
        set_logs_dir(dir);
    }

    let previous_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let unix_ms = unix_timestamp_ms();
        let current_thread = std::thread::current();
        let thread_name = current_thread.name().unwrap_or("<unnamed>");
        let location = info
            .location()
            .map(|loc| (loc.file(), loc.line(), loc.column()));
        let message = extract_panic_message(info);
        let backtrace = Backtrace::force_capture().to_string();
        let report = format_crash_report(
            env!("CARGO_PKG_VERSION"),
            unix_ms,
            thread_name,
            location,
            &message,
            &backtrace,
        );

        if let Some(logs_dir) = current_logs_dir() {
            match write_crash_log(&logs_dir, &report, unix_ms) {
                Ok(path) => {
                    eprintln!("Glass Notes: wrote crash report to {}", path.display());
                }
                Err(err) => {
                    eprintln!("Glass Notes: failed to write crash report: {err}");
                }
            }
        }

        previous_hook(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_logs_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "glassnotes-crashlog-test-{tag}-{}",
            unix_timestamp_ms()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn formats_crash_report_with_all_fields() {
        let report = format_crash_report(
            "1.1.0",
            1_700_000_000_123,
            "main",
            Some(("src/main.rs", 42, 7)),
            "panel pointer was null",
            "   0: glass_notes::main",
        );

        assert!(report.contains("Version: 1.1.0"));
        assert!(report.contains("Timestamp (unix_ms): 1700000000123"));
        assert!(report.contains("Thread: main"));
        assert!(report.contains("Location: src/main.rs:42:7"));
        assert!(report.contains("Message: panel pointer was null"));
        assert!(report.contains("Backtrace:\n   0: glass_notes::main"));
    }

    #[test]
    fn writes_and_prunes_crash_logs_to_newest_five() {
        let dir = temp_logs_dir("prune");

        for i in 1..=7u128 {
            let ts = 1_700_000_000_000 + i * 1_000;
            let report = format!("report {i}");
            write_crash_log(&dir, &report, ts).unwrap();
        }

        let mut remaining: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        remaining.sort();

        assert_eq!(remaining.len(), MAX_CRASH_LOGS);
        assert_eq!(
            remaining,
            vec![
                "crash-1700000003000.log",
                "crash-1700000004000.log",
                "crash-1700000005000.log",
                "crash-1700000006000.log",
                "crash-1700000007000.log",
            ]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn panic_hook_captures_real_panic_to_log_file() {
        let dir = temp_logs_dir("real-panic");
        install_panic_hook(Some(dir.clone()));

        let join = std::thread::Builder::new()
            .name("panic-test-worker".to_string())
            .spawn(|| {
                panic!("synthetic crash verification marker");
            })
            .unwrap()
            .join();

        assert!(join.is_err());

        let crash_files: Vec<PathBuf> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .filter(|p| parse_crash_log_timestamp(p).is_some())
            .collect();

        assert_eq!(crash_files.len(), 1);
        let content = fs::read_to_string(&crash_files[0]).unwrap();
        assert!(content.contains("synthetic crash verification marker"));
        assert!(content.contains("Thread: panic-test-worker"));
        assert!(content.contains(env!("CARGO_PKG_VERSION")));
        assert!(content.contains("Backtrace:"));

        let _ = fs::remove_dir_all(&dir);
    }
}
