//! Session locale `SQLite`, un enregistrement par document principal.
use crate::service::{CompileService, SourceFile};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{Manager, State};

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Tabs {
    active: String,
    tabs: Vec<String>,
}
fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub(crate) fn db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(message)?
        .join("session.sqlite3"))
}
pub(crate) fn database(path: &Path) -> Result<Connection, String> {
    std::fs::create_dir_all(path.parent().ok_or("Dossier absent")?).map_err(message)?;
    let conn = Connection::open(path).map_err(message)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS backups(path TEXT PRIMARY KEY, content TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(project TEXT PRIMARY KEY, tabs TEXT NOT NULL);",
    )
    .map_err(message)?;
    Ok(conn)
}
pub(crate) async fn remember(app: &tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    let db = db_path(app)?;
    tauri::async_runtime::spawn_blocking(move || {
        database(&db)?
            .execute(
                "INSERT OR REPLACE INTO settings VALUES('main',?1)",
                [path.to_string_lossy().as_ref()],
            )
            .map_err(message)?;
        Ok(())
    })
    .await
    .map_err(message)?
}
#[tauri::command]
pub(crate) async fn restore(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
) -> Result<Option<SourceFile>, String> {
    let db = db_path(&app)?;
    let saved = tauri::async_runtime::spawn_blocking(move || {
        database(&db)?
            .query_row("SELECT value FROM settings WHERE key='main'", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()
            .map_err(message)
    })
    .await
    .map_err(message)??;
    if let Some(path) = saved {
        let path = PathBuf::from(path);
        if tokio::fs::try_exists(&path).await.map_err(message)? {
            return service
                .select_source(path)
                .await
                .map(Some)
                .map_err(|e| e.message);
        }
    }
    Ok(None)
}
#[tauri::command]
pub(crate) async fn session_tabs(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
    main: String,
    value: Option<Tabs>,
) -> Result<Tabs, String> {
    let db = db_path(&app)?;
    let key = service
        .project_root()
        .await?
        .join(main)
        .to_string_lossy()
        .into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = database(&db)?;
        if let Some(tabs) = value {
            conn.execute(
                "INSERT OR REPLACE INTO sessions VALUES(?1,?2)",
                params![key, serde_json::to_string(&tabs).map_err(message)?],
            )
            .map_err(message)?;
            Ok(tabs)
        } else {
            let json: Option<String> = conn
                .query_row("SELECT tabs FROM sessions WHERE project=?1", [key], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(message)?;
            json.map(|t| serde_json::from_str(&t).map_err(message))
                .transpose()
                .map(Option::unwrap_or_default)
        }
    })
    .await
    .map_err(message)?
}
