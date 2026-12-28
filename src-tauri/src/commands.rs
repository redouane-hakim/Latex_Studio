//! Commandes IPC exposées au frontend.
//!
//! Règle : chaque commande prend et renvoie des **structures typées** (Serde),
//! jamais de `serde_json::Value` brut. Les types TypeScript correspondants sont
//! dans `frontend/src/lib/api.ts` (génération automatique par `ts-rs` prévue plus tard).
//!
//! L'interface n'envoie jamais de chemin de fichier : le fichier à compiler est
//! choisi dans un sélecteur natif ouvert **par Rust**.

use std::sync::Arc;

use latexed_core::{Language, TextDirection, APP_NAME, APP_VERSION};
use serde::Serialize;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::service::{CommandError, CompileResult, CompileService, EngineStatus, SourceFile};

/// Une langue de l'interface et son sens d'écriture.
#[derive(Debug, Serialize)]
pub struct LanguageInfo {
    /// Code court (`fr`, `en`, `ar`).
    pub code: Language,
    /// Sens d'écriture (`ltr` ou `rtl`).
    pub dir: TextDirection,
}

/// Informations générales sur l'application.
#[derive(Debug, Serialize)]
pub struct AppInfo {
    /// Nom affiché.
    pub name: &'static str,
    /// Version du moteur Rust.
    pub version: &'static str,
    /// Langues disponibles.
    pub languages: Vec<LanguageInfo>,
}

/// Renvoie le nom, la version et les langues : sert à vérifier que le
/// frontend et le moteur Rust communiquent.
#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: APP_NAME,
        version: APP_VERSION,
        languages: Language::ALL
            .into_iter()
            .map(|code| LanguageInfo {
                code,
                dir: code.direction(),
            })
            .collect(),
    }
}

/// État du moteur de compilation (présent ? quelle version ?).
#[tauri::command]
pub async fn engine_status(
    service: State<'_, Arc<CompileService>>,
) -> Result<EngineStatus, CommandError> {
    Ok(service.engine_status().await)
}

/// Ouvre le sélecteur de fichier natif et retient le `.tex` choisi.
/// Renvoie `None` si l'utilisateur annule.
#[tauri::command]
pub async fn choose_source_file(
    app: tauri::AppHandle,
    service: State<'_, Arc<CompileService>>,
) -> Result<Option<SourceFile>, CommandError> {
    let dialog_app = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("LaTeX", &["tex"])
            .blocking_pick_file()
    })
    .await
    .map_err(|error| CommandError::internal(error.to_string()))?;

    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file
        .into_path()
        .map_err(|error| CommandError::internal(error.to_string()))?;
    let root = path
        .parent()
        .ok_or_else(|| CommandError::internal("Dossier absent"))?;
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    crate::projects::activate(&app, &service, root.to_owned(), name)
        .await
        .map(Some)
        .map_err(CommandError::internal)
}

/// Compile le fichier choisi. `job` est un identifiant choisi par l'interface,
/// ce qui lui permet d'annuler avant même d'avoir reçu la réponse.
#[tauri::command]
pub async fn compile_project(
    job: u64,
    download: Option<bool>,
    service: State<'_, Arc<CompileService>>,
) -> Result<CompileResult, CommandError> {
    service.compile_mode(job, download.unwrap_or(false)).await
}

#[tauri::command]
pub(crate) async fn workshop_preview(
    tex: String,
    download: Option<bool>,
    service: State<'_, Arc<CompileService>>,
) -> Result<crate::service::WorkshopPreview, CommandError> {
    service
        .workshop_preview(tex, download.unwrap_or(false))
        .await
}

/// Annule la compilation `job`.
#[tauri::command]
pub async fn cancel_compilation(
    job: u64,
    service: State<'_, Arc<CompileService>>,
) -> Result<(), CommandError> {
    service.cancel(job).await
}

/// Renvoie les octets du PDF produit par `job`, **sans passer par du JSON**
/// (un PDF de plusieurs Mio en tableau de nombres serait très lent).
#[tauri::command]
pub async fn read_pdf(
    job: u64,
    service: State<'_, Arc<CompileService>>,
) -> Result<tauri::ipc::Response, CommandError> {
    service.read_pdf(job).await.map(tauri::ipc::Response::new)
}

/// Carte de correspondance PDF / sources pour la compilation courante.
#[tauri::command]
pub async fn read_synctex(
    job: u64,
    service: State<'_, Arc<CompileService>>,
) -> Result<tauri::ipc::Response, CommandError> {
    service.synctex(job).await.map(tauri::ipc::Response::new)
}

/// Exécute le module WASI de suggestion sur le texte explicitement sélectionné.
#[tauri::command]
pub async fn suggest_word(text: String) -> Result<String, String> {
    use std::{io::Write, process::Stdio, time::Duration};
    use tokio::io::AsyncWriteExt;
    if text.len() > 256 * 1024 {
        return Err("Sélection trop longue".into());
    }
    let mut module = tempfile::Builder::new()
        .suffix(".wasm")
        .tempfile()
        .map_err(|e| e.to_string())?;
    module
        .write_all(include_bytes!("../../plugins/word-suggestion/suggest.wasm"))
        .map_err(|e| e.to_string())?;
    let path = module.into_temp_path();
    let mut child = tokio::process::Command::new("wasmtime")
        .args(["run", "-W", "fuel=100000000"])
        .arg(&path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Wasmtime : {e}"))?;
    let mut stdin = child.stdin.take().ok_or("stdin indisponible")?;
    let output = tokio::time::timeout(Duration::from_secs(12), async move {
        stdin.write_all(text.as_bytes()).await?;
        drop(stdin);
        child.wait_with_output().await
    })
    .await
    .map_err(|_| "Délai Wasmtime dépassé")?
    .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }
    String::from_utf8(output.stdout).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_lists_every_language() {
        let info = app_info();
        assert_eq!(info.name, "LaTeXed");
        assert_eq!(info.languages.len(), Language::ALL.len());
        assert!(info
            .languages
            .iter()
            .any(|l| l.code == Language::Ar && l.dir == TextDirection::Rtl));
    }
}
