//! Le trait [`Compiler`] : transformer un projet LaTeX en PDF.

use std::path::PathBuf;
use std::time::Duration;

use async_trait::async_trait;
use latexed_core::{Diagnostic, EventStream, Severity};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::profile::BuildSettings;

/// Identifiant d'une compilation, choisi par l'appelant.
///
/// Comme c'est l'appelant qui le génère, il peut annuler une compilation avant
/// même que `compile` ait répondu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct JobId(pub u64);

/// Demande de compilation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompileRequest {
    /// Identifiant de la tâche.
    pub job: JobId,
    /// Fichier maître (celui qui contient `\documentclass`).
    pub main_file: PathBuf,
    /// Dossier de sortie : le PDF et les fichiers intermédiaires y sont écrits.
    pub output_dir: PathBuf,
    /// Réglages issus d'un [`BuildProfile`](crate::BuildProfile).
    pub settings: BuildSettings,
}

/// Résultat d'une compilation qui s'est exécutée jusqu'au bout.
///
/// Une erreur **LaTeX** (commande inconnue, accolade manquante) n'est pas une
/// erreur du trait : elle apparaît ici dans `diagnostics`, avec `pdf` à `None`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompileOutput {
    /// Tâche concernée.
    pub job: JobId,
    /// Chemin du PDF produit, s'il existe.
    pub pdf: Option<PathBuf>,
    /// Journal brut du moteur.
    pub log: String,
    /// Erreurs et avertissements extraits du journal.
    pub diagnostics: Vec<Diagnostic>,
    /// Durée de la compilation.
    pub duration: Duration,
}

impl CompileOutput {
    /// Vrai si un PDF a été produit et qu'aucun diagnostic n'est une erreur.
    #[must_use]
    pub fn succeeded(&self) -> bool {
        self.pdf.is_some()
            && !self
                .diagnostics
                .iter()
                .any(|diagnostic| diagnostic.severity == Severity::Error)
    }
}

/// Événement émis en mode « watch ».
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WatchEvent {
    /// Une compilation s'est terminée (avec ou sans erreurs LaTeX).
    Compiled(CompileOutput),
    /// Le moteur n'a pas pu s'exécuter.
    Failed {
        /// Description de l'échec.
        message: String,
    },
}

/// Échecs du **moteur** (pas des erreurs de LaTeX).
#[derive(Debug, Error)]
pub enum CompileError {
    /// La compilation a été annulée par l'utilisateur.
    #[error("compilation annulée (tâche {0:?})")]
    Cancelled(JobId),
    /// Le délai maximal a été dépassé : le moteur a été arrêté.
    #[error("délai dépassé après {after:?}")]
    Timeout {
        /// Délai qui était autorisé.
        after: Duration,
    },
    /// Le moteur est absent ou ne démarre pas.
    #[error("moteur de compilation indisponible : {0}")]
    EngineUnavailable(String),
    /// La requête est incohérente (fichier maître sans nom, par exemple).
    #[error("requête invalide : {0}")]
    InvalidRequest(String),
    /// Cette fonction n'est pas (encore) disponible pour ce moteur.
    #[error("non pris en charge : {0}")]
    Unsupported(String),
    /// Erreur d'entrée/sortie.
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Un moteur de compilation. Implémentations prévues : Tectonic (phase 2),
/// TeX Live, moteur distant.
///
/// Les implémentations doivent lancer le moteur dans un **processus séparé**,
/// l'arrêter de force au bout de `settings.timeout`, et ne jamais autoriser
/// l'exécution de commandes externes.
#[async_trait]
pub trait Compiler: Send + Sync {
    /// Identifiant stable du moteur (ex. `"tectonic"`).
    fn id(&self) -> &str;

    /// Vérifie que le moteur est utilisable et renvoie sa version lisible
    /// (ex. `"tectonic 0.15.0"`).
    ///
    /// # Errors
    ///
    /// [`CompileError::EngineUnavailable`] si le moteur est absent ou ne répond pas.
    async fn version(&self) -> Result<String, CompileError>;

    /// Compile le projet une fois.
    async fn compile(&self, request: CompileRequest) -> Result<CompileOutput, CompileError>;

    /// Recompile à chaque modification du projet, jusqu'à ce que le flux soit abandonné.
    async fn watch(&self, request: CompileRequest)
        -> Result<EventStream<WatchEvent>, CompileError>;

    /// Annule une tâche en cours. Sans effet si elle est déjà terminée.
    async fn cancel(&self, job: JobId) -> Result<(), CompileError>;
}
