//! Point d'entrée de l'application desktop `latexed`.
//!
//! Ce binaire est la SEULE crate du projet qui dépend de Tauri. Toute la
//! logique métier vit dans les crates `latexed-*` et se teste sans interface.

// En version finale sous Windows, ne pas ouvrir de console noire.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod editor;
mod lsp;
mod projects;
#[cfg(any(windows, test))]
mod resources;
mod service;
mod session;

use std::sync::Arc;

use latexed_build::{TectonicCompiler, TectonicConfig};
use tauri::Manager;

use tracing_subscriber::EnvFilter;

fn main() {
    // Niveau de log réglable avec la variable RUST_LOG (ex. RUST_LOG=debug).
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    // Le code généré par Tauri (configuration embarquée) utilise `eprintln!` en
    // interne : l'exception est limitée à cette seule ligne.
    #[allow(clippy::disallowed_macros)]
    let context = tauri::generate_context!();

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Dossier de cache propre à l'application : paquets Tectonic et compilation en cours.
            let cache = app.path().app_cache_dir()?;
            let config = TectonicConfig::discover();
            #[cfg(target_os = "windows")]
            let config = {
                let engines = app.path().resource_dir()?.join("engines");
                let bundled = engines.join("tectonic.exe");
                if std::env::var_os(latexed_build::EXECUTABLE_ENV).is_none() && bundled.is_file() {
                    let mut bundled_config = TectonicConfig::new(bundled);
                    bundled_config.font_config = Some(resources::prepare(&engines, &cache)?);
                    bundled_config
                } else {
                    config
                }
            };
            let config = config.with_cache_dir(cache.join("tectonic"));
            let compiler = Arc::new(TectonicCompiler::new(config));
            app.manage(Arc::new(service::CompileService::new(
                compiler,
                cache.join("build"),
            )));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            editor::files,
            lsp::completions,
            editor::load,
            editor::save,
            editor::workshop_write,
            commands::workshop_preview,
            editor::backup,
            editor::import_image,
            editor::media,
            editor::create_folder,
            editor::move_entry,
            editor::remove_entry,
            session::restore,
            session::session_tabs,
            commands::app_info,
            commands::suggest_word,
            commands::engine_status,
            commands::choose_source_file,
            projects::new_project,
            projects::recent_projects,
            projects::open_recent,
            projects::set_master,
            commands::compile_project,
            commands::cancel_compilation,
            commands::read_pdf,
            commands::read_synctex,
        ])
        .run(context);

    if let Err(error) = result {
        tracing::error!(%error, "échec du démarrage de l'application");
        std::process::exit(1);
    }
}
