//! Binaire `latexed-cli` : utiliser latexed sans interface graphique
//! (scripts, intégration continue, serveurs).
//!
//! Phase 0 : une seule commande, `info`. La commande `build` arrive avec la
//! phase 2 (compilation).

// La sortie standard est l'interface de ce binaire : `println!` y est autorisé.
#![allow(clippy::print_stdout, clippy::disallowed_macros)]

mod archive;

use clap::{Parser, Subcommand};
use latexed_core::{Language, APP_NAME, APP_VERSION};

/// Éditeur LaTeX local — version en ligne de commande.
#[derive(Debug, Parser)]
#[command(name = "latexed-cli", version, about)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Affiche la version et les langues prises en charge.
    Info,
    /// Archive les fichiers du projet.
    Pack {
        project: std::path::PathBuf,
        output: std::path::PathBuf,
    },
    /// Importe une archive dans un nouveau dossier.
    Unpack {
        source: std::path::PathBuf,
        output: std::path::PathBuf,
    },
    /// Compile un document en PDF via le moteur local.
    Build {
        source: std::path::PathBuf,
        #[arg(long, default_value = "build")]
        output: std::path::PathBuf,
    },
    /// Exporte via Pandoc installé dans le PATH.
    Export {
        source: std::path::PathBuf,
        #[arg(short, long)]
        output: std::path::PathBuf,
    },
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    match cli.command {
        Command::Pack { project, output } => archive::pack(&project, &output)?,
        Command::Unpack { source, output } => archive::unpack(&source, &output)?,

        Command::Build { source, output } => {
            use latexed_build::{
                BuildSettings, CompileRequest, Compiler, Engine, JobId, TectonicCompiler,
                TectonicConfig,
            };
            std::fs::create_dir_all(&output)?;
            let result = TectonicCompiler::new(TectonicConfig::discover())
                .compile(CompileRequest {
                    job: JobId(1),
                    main_file: source.canonicalize()?,
                    output_dir: output.canonicalize()?,
                    settings: BuildSettings::new(Engine::Tectonic),
                })
                .await?;
            println!("{}", result.log);
            anyhow::ensure!(result.succeeded(), "Échec de compilation");
        }
        Command::Export { source, output } => {
            let source = source.canonicalize()?;
            let output = std::path::absolute(output)?;
            let status = std::process::Command::new("pandoc")
                .current_dir(
                    source
                        .parent()
                        .ok_or_else(|| anyhow::anyhow!("Source invalide"))?,
                )
                .arg("--from=latex")
                .arg("--output")
                .arg(output)
                .arg("--")
                .arg(source)
                .status()?;
            anyhow::ensure!(status.success(), "Échec de Pandoc");
        }
        Command::Info => {
            println!("{APP_NAME} {APP_VERSION}");
            for language in Language::ALL {
                println!(
                    "langue : {} ({})",
                    language.code(),
                    language.direction().as_str()
                );
            }
        }
    }
    Ok(())
}
