use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::Backup;
use rusqlite::Connection;

pub const BACKUPS_DIR_NAME: &str = "backups";
pub const MAX_BACKUPS_TO_KEEP: usize = 7;
pub const MAX_PRE_IMPORT_BACKUPS_TO_KEEP: usize = 3;

const BACKUP_PREFIX: &str = "glassnotes-";
const BACKUP_SUFFIX: &str = ".db";

/// Copies the SQLite database once per local calendar day into
/// `<app_data_dir>/backups/glassnotes-YYYY-MM-DD.db` and keeps the newest 7 backups.
pub fn run_daily_backup(conn: &Connection, app_data_dir: &Path) -> Result<Option<PathBuf>, String> {
    let date: String = conn
        .query_row(
            "SELECT strftime('%Y-%m-%d', 'now', 'localtime')",
            [],
            |row| row.get(0),
        )
        .map_err(|err| format!("Failed to determine backup date: {err}"))?;

    let backups_dir = app_data_dir.join(BACKUPS_DIR_NAME);
    run_backup_for_date(conn, &backups_dir, &date, MAX_BACKUPS_TO_KEEP)
}

/// Creates a dedicated point-in-time SQLite backup before destructive actions
/// such as "Replace everything" workspace import.
pub fn create_timestamped_backup(
    src_conn: &Connection,
    app_data_dir: &Path,
    tag: &str,
    unix_ms: i64,
) -> Result<PathBuf, String> {
    let backups_dir = app_data_dir.join(BACKUPS_DIR_NAME);
    fs::create_dir_all(&backups_dir)
        .map_err(|err| format!("Failed to create backups directory: {err}"))?;

    let target_path = backups_dir.join(format!("{BACKUP_PREFIX}{tag}-{unix_ms}{BACKUP_SUFFIX}"));
    let tmp_path = backups_dir.join(format!("{BACKUP_PREFIX}{tag}-{unix_ms}{BACKUP_SUFFIX}.tmp"));
    if tmp_path.exists() {
        let _ = fs::remove_file(&tmp_path);
    }

    {
        let mut dst_conn = Connection::open(&tmp_path)
            .map_err(|err| format!("Failed to open pre-import backup file: {err}"))?;
        let backup = Backup::new(src_conn, &mut dst_conn)
            .map_err(|err| format!("Failed to initialize pre-import backup: {err}"))?;
        backup
            .run_to_completion(100, Duration::from_millis(10), None)
            .map_err(|err| format!("Pre-import SQLite backup failed: {err}"))?;
    }

    fs::rename(&tmp_path, &target_path)
        .map_err(|err| format!("Failed to finalize pre-import backup file: {err}"))?;

    prune_timestamped_backups(&backups_dir, tag, MAX_PRE_IMPORT_BACKUPS_TO_KEEP)?;

    Ok(target_path)
}

pub fn prune_timestamped_backups(
    backups_dir: &Path,
    tag: &str,
    max_backups: usize,
) -> Result<(), String> {
    let prefix = format!("{BACKUP_PREFIX}{tag}-");
    let mut matched: Vec<(i64, PathBuf)> = Vec::new();

    for entry in fs::read_dir(backups_dir)
        .map_err(|err| format!("Failed to read backups directory: {err}"))?
    {
        let entry = entry.map_err(|err| format!("Failed to read backup entry: {err}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(ts_str) = name
            .strip_prefix(&prefix)
            .and_then(|rest| rest.strip_suffix(BACKUP_SUFFIX))
        else {
            continue;
        };
        if let Ok(ts) = ts_str.parse::<i64>() {
            matched.push((ts, path));
        }
    }

    matched.sort_by_key(|(ts, _)| *ts);

    if matched.len() > max_backups {
        let to_remove = matched.len() - max_backups;
        for (_, path) in matched.into_iter().take(to_remove) {
            fs::remove_file(&path).map_err(|err| {
                format!(
                    "Failed to delete old {tag} backup '{}': {err}",
                    path.display()
                )
            })?;
        }
    }

    Ok(())
}

pub fn run_backup_for_date(
    src_conn: &Connection,
    backups_dir: &Path,
    date: &str,
    max_backups: usize,
) -> Result<Option<PathBuf>, String> {
    fs::create_dir_all(backups_dir)
        .map_err(|err| format!("Failed to create backups directory: {err}"))?;

    let target_path = backups_dir.join(format!("{BACKUP_PREFIX}{date}{BACKUP_SUFFIX}"));
    let created = if target_path.exists() {
        None
    } else {
        let tmp_path = backups_dir.join(format!("{BACKUP_PREFIX}{date}{BACKUP_SUFFIX}.tmp"));
        if tmp_path.exists() {
            let _ = fs::remove_file(&tmp_path);
        }

        {
            let mut dst_conn = Connection::open(&tmp_path)
                .map_err(|err| format!("Failed to open backup file: {err}"))?;
            let backup = Backup::new(src_conn, &mut dst_conn)
                .map_err(|err| format!("Failed to initialize SQLite backup: {err}"))?;
            backup
                .run_to_completion(100, Duration::from_millis(10), None)
                .map_err(|err| format!("SQLite backup failed: {err}"))?;
        }

        fs::rename(&tmp_path, &target_path)
            .map_err(|err| format!("Failed to finalize backup file: {err}"))?;

        Some(target_path)
    };

    prune_old_backups(backups_dir, max_backups)?;
    Ok(created)
}

pub fn prune_old_backups(backups_dir: &Path, max_backups: usize) -> Result<(), String> {
    let mut backup_files: Vec<(String, PathBuf)> = Vec::new();

    for entry in fs::read_dir(backups_dir)
        .map_err(|err| format!("Failed to read backups directory: {err}"))?
    {
        let entry = entry.map_err(|err| format!("Failed to read backup entry: {err}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if is_daily_backup_filename(name) {
            backup_files.push((name.to_string(), path));
        }
    }

    // ISO-8601 YYYY-MM-DD filenames sort chronologically.
    backup_files.sort_by(|a, b| a.0.cmp(&b.0));

    if backup_files.len() > max_backups {
        let to_remove = backup_files.len() - max_backups;
        for (_, path) in backup_files.into_iter().take(to_remove) {
            fs::remove_file(&path).map_err(|err| {
                format!("Failed to delete old backup '{}': {err}", path.display())
            })?;
        }
    }

    Ok(())
}

fn is_daily_backup_filename(name: &str) -> bool {
    let Some(middle) = name
        .strip_prefix(BACKUP_PREFIX)
        .and_then(|rest| rest.strip_suffix(BACKUP_SUFFIX))
    else {
        return false;
    };

    let bytes = middle.as_bytes();
    bytes.len() == 10
        && bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit)
}
