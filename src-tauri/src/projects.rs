//! Desktop projects. Only a native picker or the private library can authorize a root.
use crate::service::{CompileService, SourceFile};
use crate::session::{database, db_path};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Manager, State};

fn msg(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Serialize)]
pub(crate) struct Entry {
    id: String,
    directory: String,
    project: String,
    name: String,
    opened: i64,
}

fn connect(path: &Path) -> Result<Connection, String> {
    let db = database(path)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS recent(
            directory TEXT PRIMARY KEY, name TEXT NOT NULL, opened INTEGER NOT NULL
        );",
    )
    .map_err(msg)?;
    Ok(db)
}

fn record(db: &Connection, root: &Path, name: &str) -> Result<(), String> {
    db.execute(
        "INSERT OR REPLACE INTO recent VALUES (?1, ?2, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER))",
        params![root.to_string_lossy().as_ref(), name],
    )
    .map_err(msg)?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn recent_projects(app: tauri::AppHandle) -> Result<Vec<Entry>, String> {
    let path = db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let db = connect(&path)?;
        let mut query = db
            .prepare(
                "SELECT directory,name,CAST(opened AS INTEGER) FROM recent ORDER BY opened DESC",
            )
            .map_err(msg)?;
        let rows = query
            .query_map([], |row| {
                let directory: String = row.get(0)?;
                let project = Path::new(&directory)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                Ok(Entry {
                    id: directory.clone(),
                    directory,
                    project,
                    name: row.get(1)?,
                    opened: row.get(2)?,
                })
            })
            .map_err(msg)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(msg)
    })
    .await
    .map_err(msg)?
}

fn create(base: &Path, title: &str) -> Result<PathBuf, String> {
    let title = title.trim();
    let title = if title.is_empty() {
        "New Project"
    } else {
        title
    };
    if title.starts_with('.')
        || title.ends_with('.')
        || title.chars().count() > 70
        || title.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || title.chars().any(char::is_control)
    {
        return Err("Nom de projet invalide".into());
    }
    std::fs::create_dir_all(base).map_err(msg)?;
    for i in 0..10000 {
        let dir = if i == 0 {
            base.join(title)
        } else {
            base.join(format!("{title} ({i})"))
        };
        match std::fs::create_dir(&dir) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(msg(e)),
            Ok(()) => (),
        }
        let mut file = tempfile::NamedTempFile::new_in(&dir).map_err(msg)?;
        use std::io::Write;
        file.write_all(include_bytes!("../../studio/note.tex"))
            .map_err(msg)?;
        file.persist_noclobber(dir.join("main.tex")).map_err(msg)?;
        return Ok(dir);
    }
    Err("Choisissez un autre nom de projet".into())
}

pub(crate) async fn activate(
    app: &tauri::AppHandle,
    service: &CompileService,
    root: PathBuf,
    name: String,
) -> Result<SourceFile, String> {
    if !root.is_absolute() || root.parent().is_none() || !name.to_lowercase().ends_with(".tex") {
        return Err("Choisissez un fichier .tex dans un dossier de projet".into());
    }
    let canonical = tokio::fs::canonicalize(&root).await.map_err(msg)?;
    if canonical.parent().is_none() {
        return Err("La racine d’un disque ne peut pas être un projet".into());
    }
    crate::editor::resolve(&canonical, &name)?;
    let path = root.join(&name);
    service
        .select_in_root(path, root.clone())
        .await
        .map_err(|e| e.message)?;
    if let Err(error) = db_path(app)
        .and_then(|path| connect(&path))
        .and_then(|db| record(&db, &root, &name))
    {
        tracing::warn!(%error, "Impossible de mémoriser le projet");
    }
    Ok(SourceFile { name })
}

#[tauri::command]
pub(crate) async fn new_project(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
    title: String,
) -> Result<SourceFile, String> {
    let base = app
        .path()
        .document_dir()
        .map_err(msg)?
        .join("LaTeXed Studio");
    let root = tauri::async_runtime::spawn_blocking(move || create(&base, &title))
        .await
        .map_err(msg)??;
    activate(&app, &service, root, "main.tex".into()).await
}

#[tauri::command]
pub(crate) async fn open_recent(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
    id: String,
) -> Result<SourceFile, String> {
    let (root, name): (String, String) = connect(&db_path(&app)?)?
        .query_row(
            "SELECT directory,name FROM recent WHERE directory=?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(msg)?;
    activate(&app, &service, root.into(), name).await
}

#[tauri::command]
pub(crate) async fn set_master(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
    name: String,
) -> Result<SourceFile, String> {
    let root = service.project_root().await?;
    activate(&app, &service, root, name).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_are_unique_and_keep_the_last_master() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        assert!(create(base, "../bad").is_err());
        let dir = create(base, "Mémoire").unwrap();
        assert!(dir.join("main.tex").is_file());
        assert_eq!(create(base, "Mémoire").unwrap(), base.join("Mémoire (1)"));
        let path = base.join("db");
        let db = connect(&path).unwrap();
        record(&db, &dir, "main.tex").unwrap();
        record(&db, &dir, "docs/rapport.tex").unwrap();
        drop(db);
        let name: String = connect(&path)
            .unwrap()
            .query_row("SELECT name FROM recent", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "docs/rapport.tex");
    }
}
