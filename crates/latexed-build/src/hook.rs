//! Crochets exécutés avant ou après une compilation (ex. générer un fichier,
//! copier le PDF).

use std::path::PathBuf;

use async_trait::async_trait;
use thiserror::Error;

use crate::compiler::CompileOutput;

/// Moment d'exécution d'un crochet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum HookStage {
    /// Avant la compilation.
    Before,
    /// Après la compilation.
    After,
}

/// Ce que le crochet reçoit.
#[derive(Debug, Clone)]
pub struct HookContext {
    /// Moment courant.
    pub stage: HookStage,
    /// Racine du projet.
    pub project_root: PathBuf,
    /// Résultat de la compilation (seulement à l'étape `After`).
    pub output: Option<CompileOutput>,
}

/// Décision du crochet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HookOutcome {
    /// Poursuivre normalement.
    Continue,
    /// Interrompre la chaîne de compilation.
    Abort {
        /// Raison affichée à l'utilisateur.
        reason: String,
    },
}

/// Échecs d'un crochet.
#[derive(Debug, Error)]
pub enum HookError {
    /// Le crochet a rencontré une erreur.
    #[error("le crochet {hook} a échoué : {message}")]
    Failed {
        /// Identifiant du crochet.
        hook: String,
        /// Explication.
        message: String,
    },
    /// Le crochet tente une action qui ne lui est pas permise.
    #[error("action non autorisée pour le crochet : {0}")]
    NotPermitted(String),
}

/// Un crochet de compilation.
#[async_trait]
pub trait BuildHook: Send + Sync {
    /// Identifiant stable.
    fn id(&self) -> &str;

    /// Étape à laquelle le crochet s'exécute.
    fn stage(&self) -> HookStage;

    /// Exécute le crochet.
    async fn run(&self, context: &HookContext) -> Result<HookOutcome, HookError>;
}
