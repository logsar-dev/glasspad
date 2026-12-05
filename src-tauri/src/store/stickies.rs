use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

pub const VALID_STICKY_TINTS: &[&str] = &["clear", "amber", "sage", "sky", "rose"];
pub const DEFAULT_STICKY_TINT: &str = "clear";
pub const DEFAULT_STICKY_OPACITY: f64 = 0.7;
pub const MIN_STICKY_OPACITY: f64 = 0.3;
pub const MAX_STICKY_OPACITY: f64 = 0.98;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickyRecord {
    pub note_id: String,
    pub monitor: String,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub w: Option<u32>,
    pub h: Option<u32>,
    pub tint: String,
    pub opacity: f64,
    pub rolled_up: bool,
    pub on_top: bool,
    pub click_through: bool,
}

impl StickyRecord {
    pub fn new_default(note_id: String, monitor: String, x: i32, y: i32, w: u32, h: u32) -> Self {
        Self {
            note_id,
            monitor,
            x: Some(x),
            y: Some(y),
            w: Some(w),
            h: Some(h),
            tint: DEFAULT_STICKY_TINT.to_string(),
            opacity: DEFAULT_STICKY_OPACITY,
            rolled_up: false,
            on_top: true,
            click_through: false,
        }
    }
}

pub fn normalize_sticky_tint(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if VALID_STICKY_TINTS.contains(&lower.as_str()) {
        lower
    } else {
        DEFAULT_STICKY_TINT.to_string()
    }
}

pub fn clamp_sticky_opacity(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_STICKY_OPACITY;
    }
    let clamped = value.clamp(MIN_STICKY_OPACITY, MAX_STICKY_OPACITY);
    (clamped * 100.0).round() / 100.0
}

pub fn list_stickies(conn: &Connection) -> Result<Vec<StickyRecord>, String> {
    // Only return stickies whose note is active (not soft-deleted).
    let mut stmt = conn
        .prepare(
            "SELECT s.note_id, s.monitor, s.x, s.y, s.w, s.h, s.tint, s.opacity, s.rolled_up, s.on_top, s.click_through
             FROM stickies s
             JOIN notes n ON n.id = s.note_id
             WHERE n.deleted_at IS NULL
             ORDER BY s.note_id ASC",
        )
        .map_err(|err| format!("Failed to prepare list_stickies query: {err}"))?;

    let rows = stmt
        .query_map([], sticky_from_row)
        .map_err(|err| format!("Failed to execute list_stickies query: {err}"))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| format!("Failed to decode sticky row: {err}"))?);
    }
    Ok(items)
}

pub fn get_sticky(conn: &Connection, note_id: &str) -> Result<Option<StickyRecord>, String> {
    conn.query_row(
        "SELECT s.note_id, s.monitor, s.x, s.y, s.w, s.h, s.tint, s.opacity, s.rolled_up, s.on_top, s.click_through
         FROM stickies s
         JOIN notes n ON n.id = s.note_id
         WHERE s.note_id = ?1 AND n.deleted_at IS NULL",
        [note_id],
        sticky_from_row,
    )
    .optional()
    .map_err(|err| format!("Failed to fetch sticky for note '{note_id}': {err}"))
}

pub fn upsert_sticky(conn: &Connection, record: &StickyRecord) -> Result<StickyRecord, String> {
    let normalized = StickyRecord {
        note_id: record.note_id.clone(),
        monitor: record.monitor.clone(),
        x: record.x,
        y: record.y,
        w: record.w,
        h: record.h,
        tint: normalize_sticky_tint(&record.tint),
        opacity: clamp_sticky_opacity(record.opacity),
        rolled_up: record.rolled_up,
        on_top: record.on_top,
        click_through: record.click_through,
    };

    conn.execute(
        "INSERT INTO stickies (note_id, monitor, x, y, w, h, tint, opacity, rolled_up, on_top, click_through)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(note_id) DO UPDATE SET
           monitor = excluded.monitor,
           x = excluded.x,
           y = excluded.y,
           w = excluded.w,
           h = excluded.h,
           tint = excluded.tint,
           opacity = excluded.opacity,
           rolled_up = excluded.rolled_up,
           on_top = excluded.on_top,
           click_through = excluded.click_through",
        params![
            normalized.note_id,
            normalized.monitor,
            normalized.x,
            normalized.y,
            normalized.w.map(i64::from),
            normalized.h.map(i64::from),
            normalized.tint,
            normalized.opacity,
            i64::from(normalized.rolled_up),
            i64::from(normalized.on_top),
            i64::from(normalized.click_through),
        ],
    )
    .map_err(|err| format!("Failed to save sticky for note '{}': {err}", normalized.note_id))?;

    Ok(normalized)
}

pub fn delete_sticky(conn: &Connection, note_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM stickies WHERE note_id = ?1", [note_id])
        .map_err(|err| format!("Failed to delete sticky for note '{note_id}': {err}"))?;
    Ok(())
}

fn sticky_from_row(row: &Row<'_>) -> rusqlite::Result<StickyRecord> {
    let w: Option<i64> = row.get(4)?;
    let h: Option<i64> = row.get(5)?;
    let tint: String = row.get(6)?;
    let opacity: f64 = row.get(7)?;
    let rolled_up: i64 = row.get(8)?;
    let on_top: i64 = row.get(9)?;
    let click_through: i64 = row.get(10)?;

    Ok(StickyRecord {
        note_id: row.get(0)?,
        monitor: row.get(1)?,
        x: row.get(2)?,
        y: row.get(3)?,
        w: w.and_then(|v| u32::try_from(v).ok()),
        h: h.and_then(|v| u32::try_from(v).ok()),
        tint: normalize_sticky_tint(&tint),
        opacity: clamp_sticky_opacity(opacity),
        rolled_up: rolled_up != 0,
        on_top: on_top != 0,
        click_through: click_through != 0,
    })
}
