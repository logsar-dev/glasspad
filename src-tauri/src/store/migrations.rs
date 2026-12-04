use rusqlite::{Connection, OptionalExtension};

pub const SCHEMA_VERSION_KEY: &str = "schema_version";

const MIGRATIONS: &[(i64, &str)] = &[(1, include_str!("migrations/0001_init.sql"))];

pub fn apply_migrations(conn: &mut Connection) -> Result<i64, String> {
    let mut current_version = read_schema_version(conn)?;

    for &(version, sql) in MIGRATIONS {
        if version <= current_version {
            continue;
        }

        let tx = conn
            .transaction()
            .map_err(|err| format!("Failed to start migration {version} transaction: {err}"))?;

        tx.execute_batch(sql)
            .map_err(|err| format!("Failed to apply migration {version}: {err}"))?;

        tx.execute(
            "INSERT INTO workspace (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (SCHEMA_VERSION_KEY, version.to_string()),
        )
        .map_err(|err| format!("Failed to update schema_version to {version}: {err}"))?;

        tx.commit()
            .map_err(|err| format!("Failed to commit migration {version}: {err}"))?;

        current_version = version;
    }

    Ok(current_version)
}

pub fn read_schema_version(conn: &Connection) -> Result<i64, String> {
    let has_workspace: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workspace'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| format!("Failed to inspect schema tables: {err}"))?;

    if has_workspace.is_none() {
        return Ok(0);
    }

    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace WHERE key = ?1",
            [SCHEMA_VERSION_KEY],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| format!("Failed to read workspace.schema_version: {err}"))?;

    match raw {
        None => Ok(0),
        Some(value) => serde_json::from_str::<i64>(&value)
            .map_err(|err| format!("Invalid workspace.schema_version '{value}': {err}")),
    }
}
