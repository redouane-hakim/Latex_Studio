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
        ["tex", "bib", "sty", "cls", "json", "tikz"]
            .iter()
            .any(|x| e.eq_ignore_ascii_case(x))
    })
}

pub(crate) fn resolve(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !allowed(Path::new(name)) {
        return Err("Extension non prise en charge".into());
    }
    project_path(root, name)
}

fn project_path(root: &Path, name: &str) -> Result<PathBuf, String> {
    let relative = Path::new(name);
    if name.split('/').any(str::is_empty)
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
            names.push(format!(
                "{}/",
                path.strip_prefix(root)
                    .map_err(message)?
                    .to_string_lossy()
                    .replace('\\', "/")
            ));
            walk(root, &path, names, depth + 1)?;
        } else if kind.is_file() && (allowed(&path) || is_image(&path)) {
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

fn is_image(path: &Path) -> bool {
    path.extension().and_then(|s| s.to_str()).is_some_and(|s| {
        ["png", "jpg", "jpeg"]
            .iter()
            .any(|ext| s.eq_ignore_ascii_case(ext))
    })
}
#[tauri::command]
pub(crate) async fn create_folder(
    name: String,
    service: State<'_, Arc<CompileService>>,
) -> Result<(), String> {
    let root = service
        .project_root()
        .await?
        .canonicalize()
        .map_err(message)?;
    let dir = project_path(&root, &name)?;
    if dir.exists() {
        return Err("Ce dossier existe déjà.".into());
    }
    fs::create_dir_all(dir).map_err(message)
}
#[tauri::command]
pub(crate) async fn move_entry(
    name: String,
    destination: String,
    folder: bool,
    service: State<'_, Arc<CompileService>>,
) -> Result<(), String> {
    let main = service
        .selected_file()
        .await?
        .canonicalize()
        .map_err(message)?;
    let root = main.parent().ok_or("Dossier invalide")?;
    let source = project_path(root, &name)?;
    let target = project_path(root, &destination)?;
    let canonical = source.canonicalize().map_err(message)?;
    if main.starts_with(&canonical) || source.is_dir() != folder {
        return Err("Source protégée ou introuvable.".into());
    }
    if !folder
        && (!(allowed(&source) || is_image(&source)) || source.extension() != target.extension())
    {
        return Err("Conservez l’extension du fichier.".into());
    }
    let parent = target
        .parent()
        .ok_or("Destination invalide")?
        .canonicalize()
        .map_err(message)?;
    if parent.starts_with(&canonical) {
        return Err("Destination invalide.".into());
    }
    if target.try_exists().map_err(message)? {
        return Err("Ce nom existe déjà dans ce dossier.".into());
    }
    fs::rename(source, target).map_err(message)
}

#[tauri::command]
pub(crate) async fn remove_entry(
    name: String,
    folder: bool,
    service: State<'_, Arc<CompileService>>,
) -> Result<(), String> {
    let main = service
        .selected_file()
        .await?
        .canonicalize()
        .map_err(message)?;
    let path = project_path(main.parent().ok_or("Dossier invalide")?, &name)?;
    if folder {
        return fs::remove_dir(path).map_err(message);
    }
    if !(allowed(&path) || is_image(&path)) || path.canonicalize().map_err(message)? == main {
        return Err("Fichier protégé".into());
    }
    fs::remove_file(path).map_err(message)
}
#[tauri::command]
pub(crate) async fn media(
    name: String,
    service: State<'_, Arc<CompileService>>,
) -> Result<tauri::ipc::Response, String> {
    let root = service
        .project_root()
        .await?
        .canonicalize()
        .map_err(message)?;
    let path = project_path(&root, &name)?;
    if !is_image(&path) || fs::metadata(&path).map_err(message)?.len() > 64 * 1024 * 1024 {
        return Err("Image non prise en charge".into());
    }
    Ok(tauri::ipc::Response::new(fs::read(path).map_err(message)?))
}
#[tauri::command]
pub(crate) async fn import_image(
    destination: String,
    bytes: Vec<u8>,
    service: State<'_, Arc<CompileService>>,
) -> Result<String, String> {
    let root = service
        .project_root()
        .await?
        .canonicalize()
        .map_err(message)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = project_path(&root, &destination)?;
        if !is_image(&path) || bytes.len() > 64 * 1024 * 1024 {
            return Err("Image non prise en charge".to_string());
        }
        let dir = path.parent().ok_or("Dossier invalide")?;
        fs::create_dir_all(dir).map_err(message)?;
        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(message)?;
        tmp.write_all(&bytes).map_err(message)?;
        tmp.persist_noclobber(path).map_err(message)?;
        Ok(destination)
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
