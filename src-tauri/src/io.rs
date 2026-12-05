// Note import, export, and reference backdrop image storage (Phase 7).

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::store::id::now_unix_ms;
use crate::store::{Note, StickyRecord, Store};

pub const EXPORT_FORMAT: &str = "glassnotes";
pub const EXPORT_VERSION: u32 = 1;
pub const MAX_IO_FILE_BYTES: u64 = 10 * 1024 * 1024; // 10 MB
pub const BACKDROPS_DIR_NAME: &str = "backdrops";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    pub format: String,
    pub version: u32,
    pub exported_at: String,
    pub notes: Vec<Note>,
    pub stickies: Vec<StickyRecord>,
    pub workspace: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkspaceImportMode {
    Merge,
    Replace,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInspection {
    pub path: String,
    pub note_count: usize,
    pub sticky_count: usize,
    pub exported_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportNotesSummary {
    pub imported_notes: usize,
    pub note_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportWorkspaceSummary {
    pub mode: WorkspaceImportMode,
    pub imported_notes: usize,
    pub skipped_notes: usize,
    pub imported_stickies: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropImageInfo {
    pub filename: String,
    pub data_url: String,
}

pub fn sanitize_filename(title: &str) -> String {
    let cleaned: String = title
        .trim()
        .chars()
        .map(|ch| {
            if ch.is_ascii_control()
                || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
            {
                '-'
            } else {
                ch
            }
        })
        .collect();
    let collapsed = cleaned.trim().trim_matches('.').trim();
    if collapsed.is_empty() {
        "Untitled".to_string()
    } else {
        collapsed.chars().take(80).collect()
    }
}

pub fn validate_file_size(path: &Path) -> Result<u64, String> {
    let meta = fs::metadata(path)
        .map_err(|err| format!("Could not read file '{}': {err}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("'{}' is not a file.", path.display()));
    }
    let size = meta.len();
    if size > MAX_IO_FILE_BYTES {
        let mb = size as f64 / (1024.0 * 1024.0);
        return Err(format!(
            "File '{}' is {:.1} MB, which exceeds the 10 MB limit.",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("file"),
            mb
        ));
    }
    Ok(size)
}

fn extension_lowercase(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|s| s.trim().to_ascii_lowercase())
}

fn image_mime_for_extension(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

pub fn export_note_to_path(
    store: &Store,
    note_id: &str,
    dest_path: &Path,
) -> Result<PathBuf, String> {
    let note = store
        .get_note(note_id)?
        .filter(|n| n.deleted_at.is_none())
        .ok_or_else(|| format!("Note '{note_id}' not found"))?;

    if let Some(parent) = dest_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|err| format!("Failed to create destination folder: {err}"))?;
        }
    }

    fs::write(dest_path, note.body.as_bytes())
        .map_err(|err| format!("Failed to write '{}': {err}", dest_path.display()))?;

    Ok(dest_path.to_path_buf())
}

pub fn export_all_notes_to_folder(store: &Store, dest_dir: &Path) -> Result<usize, String> {
    fs::create_dir_all(dest_dir).map_err(|err| {
        format!(
            "Failed to create export folder '{}': {err}",
            dest_dir.display()
        )
    })?;

    let notes = store.list_all_active_notes()?;
    let mut used_names: HashSet<String> = HashSet::new();

    for note in &notes {
        let base = sanitize_filename(&note.title);
        let candidate_lower = base.to_ascii_lowercase();
        let filename = if used_names.insert(candidate_lower) {
            format!("{base}.md")
        } else {
            let short_id: String = note.id.chars().take(8).collect();
            let mut disambiguated = format!("{base}-{short_id}");
            let mut counter = 2usize;
            while !used_names.insert(disambiguated.to_ascii_lowercase()) {
                disambiguated = format!("{base}-{short_id}-{counter}");
                counter += 1;
            }
            format!("{disambiguated}.md")
        };

        let target = dest_dir.join(filename);
        fs::write(&target, note.body.as_bytes())
            .map_err(|err| format!("Failed to write '{}': {err}", target.display()))?;
    }

    Ok(notes.len())
}

pub fn build_workspace_snapshot(store: &Store) -> Result<WorkspaceSnapshot, String> {
    let notes = store.list_all_active_notes()?;
    let stickies = store.list_stickies()?;
    let workspace = store.list_all_workspace_entries()?;

    Ok(WorkspaceSnapshot {
        format: EXPORT_FORMAT.to_string(),
        version: EXPORT_VERSION,
        exported_at: format_iso8601_utc(now_unix_ms()),
        notes,
        stickies,
        workspace,
    })
}

pub fn export_workspace_to_json(
    store: &Store,
    dest_path: &Path,
) -> Result<WorkspaceSnapshot, String> {
    let snapshot = build_workspace_snapshot(store)?;
    if let Some(parent) = dest_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|err| format!("Failed to create destination folder: {err}"))?;
        }
    }

    let serialized = serde_json::to_string_pretty(&snapshot)
        .map_err(|err| format!("Failed to serialize workspace JSON: {err}"))?;
    fs::write(dest_path, serialized.as_bytes())
        .map_err(|err| format!("Failed to write '{}': {err}", dest_path.display()))?;

    Ok(snapshot)
}

pub fn read_and_validate_workspace_json(path: &Path) -> Result<WorkspaceSnapshot, String> {
    let ext = extension_lowercase(path);
    if ext.as_deref() != Some("json") {
        return Err(format!(
            "Unsupported workspace file '{}'. Expected a .json file.",
            path.display()
        ));
    }
    validate_file_size(path)?;

    let raw = fs::read_to_string(path)
        .map_err(|err| format!("Failed to read '{}': {err}", path.display()))?;
    let snapshot: WorkspaceSnapshot = serde_json::from_str(&raw)
        .map_err(|err| format!("Invalid Glass Notes JSON file: {err}"))?;

    if snapshot.format != EXPORT_FORMAT {
        return Err(format!(
            "Unsupported JSON format '{}'; expected '{EXPORT_FORMAT}'.",
            snapshot.format
        ));
    }
    if snapshot.version != EXPORT_VERSION {
        return Err(format!(
            "Unsupported Glass Notes export version {}; expected version {EXPORT_VERSION}.",
            snapshot.version
        ));
    }

    Ok(snapshot)
}

pub fn inspect_workspace_json(path: &Path) -> Result<WorkspaceInspection, String> {
    let snapshot = read_and_validate_workspace_json(path)?;
    Ok(WorkspaceInspection {
        path: path.to_string_lossy().to_string(),
        note_count: snapshot.notes.len(),
        sticky_count: snapshot.stickies.len(),
        exported_at: snapshot.exported_at,
    })
}

pub fn import_note_files(store: &Store, paths: &[PathBuf]) -> Result<ImportNotesSummary, String> {
    if paths.is_empty() {
        return Ok(ImportNotesSummary {
            imported_notes: 0,
            note_ids: Vec::new(),
        });
    }

    // Validate all files up front so a bad or oversized file never partially imports.
    let mut contents: Vec<String> = Vec::with_capacity(paths.len());
    for path in paths {
        let ext = extension_lowercase(path);
        if !matches!(ext.as_deref(), Some("md") | Some("txt")) {
            return Err(format!(
                "Unsupported file format for '{}'. Only .md, .txt, .json, or PNG/JPG/WebP images are supported.",
                path.file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("file")
            ));
        }
        validate_file_size(path)?;
        let body = fs::read_to_string(path)
            .map_err(|err| format!("Failed to read '{}': {err}", path.display()))?;
        contents.push(body);
    }

    let mut note_ids = Vec::with_capacity(contents.len());
    for body in contents {
        let note = store.create_note(Some(body))?;
        note_ids.push(note.id);
    }

    Ok(ImportNotesSummary {
        imported_notes: note_ids.len(),
        note_ids,
    })
}

pub fn import_workspace_json(
    store: &Store,
    path: &Path,
    mode: WorkspaceImportMode,
) -> Result<ImportWorkspaceSummary, String> {
    let snapshot = read_and_validate_workspace_json(path)?;
    match mode {
        WorkspaceImportMode::Merge => {
            let (imported_notes, skipped_notes, imported_stickies) = store
                .merge_workspace_snapshot(
                    &snapshot.notes,
                    &snapshot.stickies,
                    &snapshot.workspace,
                )?;
            Ok(ImportWorkspaceSummary {
                mode,
                imported_notes,
                skipped_notes,
                imported_stickies,
            })
        }
        WorkspaceImportMode::Replace => {
            let (imported_notes, imported_stickies) = store.replace_workspace_snapshot(
                &snapshot.notes,
                &snapshot.stickies,
                &snapshot.workspace,
            )?;
            Ok(ImportWorkspaceSummary {
                mode,
                imported_notes,
                skipped_notes: 0,
                imported_stickies,
            })
        }
    }
}

pub fn import_backdrop_image(
    src_path: &Path,
    app_data_dir: &Path,
) -> Result<BackdropImageInfo, String> {
    let ext = extension_lowercase(src_path).ok_or_else(|| {
        "Unsupported backdrop image format. Choose a PNG, JPG, or WebP image.".to_string()
    })?;
    let mime = image_mime_for_extension(&ext).ok_or_else(|| {
        format!("Unsupported backdrop image format '.{ext}'. Choose a PNG, JPG, or WebP image.")
    })?;

    validate_file_size(src_path)?;
    let bytes = fs::read(src_path)
        .map_err(|err| format!("Failed to read image '{}': {err}", src_path.display()))?;

    let backdrops_dir = app_data_dir.join(BACKDROPS_DIR_NAME);
    fs::create_dir_all(&backdrops_dir)
        .map_err(|err| format!("Failed to create backdrops directory: {err}"))?;

    let stem = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_filename)
        .unwrap_or_else(|| "backdrop".to_string());
    let filename = format!("{stem}-{}.{ext}", now_unix_ms());
    let dest_path = backdrops_dir.join(&filename);

    fs::write(&dest_path, &bytes).map_err(|err| format!("Failed to copy backdrop image: {err}"))?;

    let data_url = format!("data:{mime};base64,{}", encode_base64(&bytes));
    Ok(BackdropImageInfo { filename, data_url })
}

pub fn read_backdrop_image_data_url(app_data_dir: &Path, filename: &str) -> Result<String, String> {
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err("Invalid backdrop filename.".to_string());
    }

    let path = app_data_dir.join(BACKDROPS_DIR_NAME).join(trimmed);
    let ext = extension_lowercase(&path)
        .ok_or_else(|| "Unsupported backdrop image extension.".to_string())?;
    let mime = image_mime_for_extension(&ext)
        .ok_or_else(|| format!("Unsupported backdrop image extension '.{ext}'."))?;

    validate_file_size(&path)?;
    let bytes = fs::read(&path)
        .map_err(|err| format!("Failed to read backdrop image '{trimmed}': {err}"))?;
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 {
            u32::from(chunk[1])
        } else {
            0
        };
        let b2 = if chunk.len() > 2 {
            u32::from(chunk[2])
        } else {
            0
        };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Formats a Unix millisecond timestamp as UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SSZ`)
/// without needing an external date/time crate.
fn format_iso8601_utc(unix_ms: i64) -> String {
    let total_secs = unix_ms.div_euclid(1000);
    let secs_of_day = total_secs.rem_euclid(86_400);
    let days = total_secs.div_euclid(86_400);

    // Howard Hinnant's civil-from-days algorithm (days since 1970-01-01).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    let hour = secs_of_day / 3600;
    let min = (secs_of_day % 3600) / 60;
    let sec = secs_of_day % 60;

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}Z")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::NoteFilter;
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "glassnotes-io-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn json_export_wipe_and_replace_import_produces_identical_data() {
        let dir = temp_dir("json-roundtrip");
        let store = Store::open(&dir).unwrap();

        let n1 = store
            .create_note(Some("# Roadmap\n- [ ] Ship Phase 7".into()))
            .unwrap();
        store.pin_note(&n1.id, true).unwrap();
        let n2 = store
            .create_note(Some("# Architecture\nSQLite WAL + FTS5".into()))
            .unwrap();

        let sticky = StickyRecord {
            note_id: n1.id.clone(),
            monitor: "Built-in:1512x982".to_string(),
            x: Some(180),
            y: Some(220),
            w: Some(300),
            h: Some(280),
            tint: "amber".to_string(),
            opacity: 0.72,
            rolled_up: false,
            on_top: true,
            click_through: false,
        };
        store.upsert_sticky(&sticky).unwrap();
        store
            .set_workspace("settings", &json!({ "theme": "light", "textSize": 17 }))
            .unwrap();
        store
            .set_workspace(
                "tabs",
                &json!({ "openTabIds": [&n1.id, &n2.id], "activeTabId": &n1.id }),
            )
            .unwrap();

        let expected_notes = store.list_all_active_notes().unwrap();
        let expected_stickies = store.list_stickies().unwrap();
        let expected_workspace = store.list_all_workspace_entries().unwrap();

        let json_path = dir.join("workspace-export.json");
        let exported = export_workspace_to_json(&store, &json_path).unwrap();
        assert_eq!(exported.format, "glassnotes");
        assert_eq!(exported.version, 1);
        assert_eq!(exported.notes.len(), 2);
        assert_eq!(exported.stickies.len(), 1);

        // Wipe everything in a separate store (and in the same store) and restore via Replace.
        let restored_dir = temp_dir("json-restored");
        let restored_store = Store::open(&restored_dir).unwrap();
        let dummy = restored_store
            .create_note(Some("Temporary note to be replaced".into()))
            .unwrap();
        assert_eq!(restored_store.list_notes(NoteFilter::All).unwrap().len(), 1);
        let _ = dummy;

        let summary =
            import_workspace_json(&restored_store, &json_path, WorkspaceImportMode::Replace)
                .unwrap();
        assert_eq!(summary.imported_notes, 2);
        assert_eq!(summary.imported_stickies, 1);

        // Pre-import backup should have been created before replacing.
        let backups_dir = restored_dir.join("backups");
        let backup_files: Vec<String> = fs::read_dir(&backups_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        assert!(
            backup_files
                .iter()
                .any(|name| name.starts_with("glassnotes-pre-import-")),
            "expected pre-import backup in {backup_files:?}"
        );

        assert_eq!(
            restored_store.list_all_active_notes().unwrap(),
            expected_notes
        );
        assert_eq!(restored_store.list_stickies().unwrap(), expected_stickies);
        assert_eq!(
            restored_store.list_all_workspace_entries().unwrap(),
            expected_workspace
        );

        // FTS5 index must work immediately after replace import.
        let search_hits = restored_store.search_notes("SQLite").unwrap();
        assert_eq!(search_hits.len(), 1);
        assert_eq!(search_hits[0].id, n2.id);

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&restored_dir);
    }

    #[test]
    fn json_merge_skips_duplicate_ids_and_preserves_existing_data() {
        let dir = temp_dir("json-merge");
        let src_store = Store::open_in_memory().unwrap();
        let n1 = src_store
            .create_note(Some("# Shared note\nOriginal version".into()))
            .unwrap();
        let n2 = src_store
            .create_note(Some("# Brand new note\nFrom backup".into()))
            .unwrap();
        let json_path = dir.join("merge.json");
        export_workspace_to_json(&src_store, &json_path).unwrap();

        let target_store = Store::open_in_memory().unwrap();
        // Seed target with n1 (modified locally) via replace first, then edit n1.
        target_store
            .replace_workspace_snapshot(std::slice::from_ref(&n1), &[], &BTreeMap::new())
            .unwrap();
        target_store
            .update_note(&n1.id, "# Shared note\nLocal edit".into())
            .unwrap();

        let summary =
            import_workspace_json(&target_store, &json_path, WorkspaceImportMode::Merge).unwrap();
        assert_eq!(summary.imported_notes, 1);
        assert_eq!(summary.skipped_notes, 1);
        assert_eq!(target_store.list_notes(NoteFilter::All).unwrap().len(), 2);
        // Existing n1 kept its local edit; n2 was added.
        assert_eq!(
            target_store.get_note(&n1.id).unwrap().unwrap().body,
            "# Shared note\nLocal edit"
        );
        assert_eq!(
            target_store.get_note(&n2.id).unwrap().unwrap().body,
            "# Brand new note\nFrom backup"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_bad_json_wrong_version_oversized_and_unknown_files_without_changes() {
        let dir = temp_dir("rejections");
        let store = Store::open_in_memory().unwrap();
        let existing = store.create_note(Some("Keep untouched".into())).unwrap();

        // Malformed JSON
        let bad_json = dir.join("broken.json");
        fs::write(&bad_json, "{not valid json").unwrap();
        assert!(import_workspace_json(&store, &bad_json, WorkspaceImportMode::Replace).is_err());

        // Wrong format
        let wrong_format = dir.join("other.json");
        fs::write(
            &wrong_format,
            r#"{"format":"otherapp","version":1,"exportedAt":"2026-01-01T00:00:00Z","notes":[],"stickies":[],"workspace":{}}"#,
        )
        .unwrap();
        assert!(
            import_workspace_json(&store, &wrong_format, WorkspaceImportMode::Replace).is_err()
        );

        // Wrong version
        let wrong_version = dir.join("v2.json");
        fs::write(
            &wrong_version,
            r#"{"format":"glassnotes","version":2,"exportedAt":"2026-01-01T00:00:00Z","notes":[],"stickies":[],"workspace":{}}"#,
        )
        .unwrap();
        assert!(
            import_workspace_json(&store, &wrong_version, WorkspaceImportMode::Replace).is_err()
        );

        // Unknown extension for note import
        let unknown_ext = dir.join("archive.zip");
        fs::write(&unknown_ext, b"PK\x03\x04").unwrap();
        assert!(import_note_files(&store, std::slice::from_ref(&unknown_ext)).is_err());

        // Oversized (> 10 MB) markdown file
        let huge_md = dir.join("huge.md");
        fs::write(&huge_md, vec![b'a'; (MAX_IO_FILE_BYTES + 1) as usize]).unwrap();
        let err = import_note_files(&store, std::slice::from_ref(&huge_md)).unwrap_err();
        assert!(err.contains("10 MB"));

        // Store must remain completely unmodified.
        let notes = store.list_all_active_notes().unwrap();
        assert_eq!(notes, vec![existing]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn exports_and_imports_markdown_txt_folder_and_backdrop_image() {
        let dir = temp_dir("files");
        let store = Store::open(&dir).unwrap();
        let n1 = store
            .create_note(Some("# Notes / Daily\n- [ ] Buy milk".into()))
            .unwrap();
        let _n2 = store
            .create_note(Some("# Notes / Daily\nSecond note with same title".into()))
            .unwrap();

        let md_path = dir.join("single.md");
        export_note_to_path(&store, &n1.id, &md_path).unwrap();
        assert_eq!(fs::read_to_string(&md_path).unwrap(), n1.body);

        let txt_path = dir.join("single.txt");
        export_note_to_path(&store, &n1.id, &txt_path).unwrap();
        assert_eq!(fs::read_to_string(&txt_path).unwrap(), n1.body);

        let folder = dir.join("all-md");
        let count = export_all_notes_to_folder(&store, &folder).unwrap();
        assert_eq!(count, 2);
        let exported_files: Vec<PathBuf> = fs::read_dir(&folder)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .collect();
        assert_eq!(exported_files.len(), 2);

        // Import both .md and .txt back into a fresh store.
        let import_store = Store::open_in_memory().unwrap();
        let summary = import_note_files(&import_store, &[md_path, txt_path]).unwrap();
        assert_eq!(summary.imported_notes, 2);

        // Backdrop image copy & data URL read.
        let src_png = dir.join("sample.png");
        fs::write(&src_png, [137u8, 80, 78, 71, 13, 10, 26, 10]).unwrap();
        let info = import_backdrop_image(&src_png, &dir).unwrap();
        assert!(info.filename.ends_with(".png"));
        assert!(info.data_url.starts_with("data:image/png;base64,"));
        let reread = read_backdrop_image_data_url(&dir, &info.filename).unwrap();
        assert_eq!(reread, info.data_url);

        // Path traversal rejected.
        assert!(read_backdrop_image_data_url(&dir, "../glassnotes.db").is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
