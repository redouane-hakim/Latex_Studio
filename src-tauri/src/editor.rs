//! Accès aux sources UTF-8 du projet choisi dans le dialogue natif.
use crate::service::CompileService;
use std::{
    fs,
    io::Write,
    path::{Component, Path, PathBuf},
    sync::Arc,
};
use tauri::State;

fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn allowed(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        ["tex", "bib", "sty", "cls", "json"]
            .iter()
            .any(|x| e.eq_ignore_ascii_case(x))
    })
}

pub(crate) fn resolve(root: &Path, name: &str) -> Result<PathBuf, String> {
    let relative = Path::new(name);
    if !allowed(relative)
        || relative
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
        || name.contains([':', '\\'])
        || name
            .split('/')
            .any(|s| s.starts_with('.') || s.ends_with([' ', '.']))
    {
        return Err("Nom de source non autorisé".into());
    }
    let mut path = root.to_owned();
    for part in relative.components() {
        path.push(part);
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_symlink() => return Err("Lien symbolique refusé".into()),
            Ok(_) if !path.canonicalize().map_err(message)?.starts_with(root) => {
                return Err("Chemin hors projet".into())
            }
            Ok(_) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(message(e)),
        }
    }
    Ok(path)
}

fn walk(root: &Path, dir: &Path, names: &mut Vec<String>, depth: usize) -> Result<(), String> {
    if depth > 24 {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(message)? {
        let entry = entry.map_err(message)?;
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        let kind = entry.file_type().map_err(message)?;
        if kind.is_symlink() || !path.canonicalize().map_err(message)?.starts_with(root) {
            continue;
        }
        if kind.is_dir() {
            walk(root, &path, names, depth + 1)?;
        } else if kind.is_file() && allowed(&path) {
            names.push(
                path.strip_prefix(root)
                    .map_err(message)?
                    .to_string_lossy()
                    .replace('\\', "/"),
            );
            if names.len() > 10000 {
                return Err("Projet trop volumineux".into());
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn files(service: State<'_, Arc<CompileService>>) -> Result<Vec<String>, String> {
    let root = service.project_root().await?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = root.canonicalize().map_err(message)?;
        let mut result = Vec::new();
        walk(&root, &root, &mut result, 0)?;
        result.sort();
        Ok(result)
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub(crate) async fn load(
    name: String,
    service: State<'_, Arc<CompileService>>,
) -> Result<String, String> {
    let root = service.project_root().await?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve(&root.canonicalize().map_err(message)?, &name)?;
        if fs::metadata(&path).map_err(message)?.len() > 8 * 1024 * 1024 {
            return Err("Source trop volumineuse".into());
        }
        fs::read_to_string(path).map_err(message)
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub(crate) async fn save(
    app: tauri::AppHandle,
    name: String,
    original: Option<String>,
    content: String,
    service: State<'_, Arc<CompileService>>,
) -> Result<(), String> {
    let root = service.project_root().await?;
    let db = crate::session::db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path=resolve(&root.canonicalize().map_err(message)?,&name)?;
        if content.len()>8*1024*1024 { return Err("Source trop volumineuse".into()); }
        let parent=path.parent().ok_or("Dossier invalide")?;
        fs::create_dir_all(parent).map_err(message)?;
        let mut tmp=tempfile::NamedTempFile::new_in(parent).map_err(message)?;
        tmp.write_all(content.as_bytes()).map_err(message)?;
        tmp.as_file().sync_all().map_err(message)?;
        if let Some(previous)=original {
            if fs::read_to_string(&path).map_err(message)? != previous {return Err("Le fichier a changé sur disque. Copiez vos modifications puis rouvrez le projet.".into());}
            crate::session::database(&db)?.execute("INSERT OR REPLACE INTO backups(path,content) VALUES(?1,?2)",
                rusqlite::params![path.to_string_lossy().as_ref(),previous]).map_err(message)?;
            tmp.persist(path).map_err(message)?;
        } else { tmp.persist_noclobber(path).map_err(message)?; }
        Ok(())
    }).await.map_err(message)?
}

#[tauri::command]
pub(crate) async fn backup(
    app: tauri::AppHandle,
    name: String,
    service: State<'_, Arc<CompileService>>,
) -> Result<String, String> {
    let root = service.project_root().await?;
    let db = crate::session::db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve(&root.canonicalize().map_err(message)?, &name)?;
        crate::session::database(&db)?
            .query_row(
                "SELECT content FROM backups WHERE path=?1",
                [path.to_string_lossy().as_ref()],
                |row| row.get(0),
            )
            .map_err(message)
    })
    .await
    .map_err(message)?
}

/// Copie une image choisie dans le sélecteur natif et renvoie son chemin relatif LaTeX.
#[tauri::command]
pub(crate) async fn import_image(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let root = service.project_root().await?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .add_filter("Images", &["png", "jpg", "jpeg", "pdf"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let source = selected.into_path().map_err(message)?;
        let ext = source
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !["png", "jpg", "jpeg", "pdf"].contains(&ext.as_str()) {
            return Err("Format non pris en charge".into());
        }
        let dir = root.join("Images");
        fs::create_dir_all(&dir).map_err(message)?;
        if !dir
            .canonicalize()
            .map_err(message)?
            .starts_with(root.canonicalize().map_err(message)?)
        {
            return Err("Dossier hors projet".into());
        }
        let mut src = fs::File::open(source).map_err(message)?;
        if src.metadata().map_err(message)?.len() > 64 * 1024 * 1024 {
            return Err("Image trop volumineuse".into());
        }
        let (mut dst, path) = tempfile::Builder::new()
            .prefix("image-")
            .suffix(&format!(".{ext}"))
            .tempfile_in(&dir)
            .map_err(message)?
            .into_parts();
        std::io::copy(&mut src, &mut dst).map_err(message)?;
        dst.sync_all().map_err(message)?;
        drop(dst);
        let path = path.keep().map_err(message)?;
        Ok(Some(format!(
            "Images/{}",
            path.file_name().ok_or("Nom invalide")?.to_string_lossy()
        )))
    })
    .await
    .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_edits_to_project_sources() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        for bad in [
            "../external.tex",
            "/external.tex",
            "sub/.private.tex",
            "main.tex:stream",
            "sub/image.exe",
        ] {
            assert!(resolve(&root, bad).is_err());
        }
        assert_eq!(
            resolve(&root, "chapters/intro.tex").unwrap(),
            root.join("chapters/intro.tex")
        );
    }
}
