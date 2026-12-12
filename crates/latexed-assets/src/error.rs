//! Erreurs communes aux dépôts d'assets.

use thiserror::Error;

/// Échecs d'un dépôt d'assets.
#[derive(Debug, Error)]
pub enum AssetError {
    /// Le nom proposé n'est pas utilisable comme nom de fichier sûr.
    #[error("nom d'asset invalide « {name} » : {reason}")]
    InvalidName {
        /// Nom refusé.
        name: String,
        /// Raison du refus.
        reason: &'static str,
    },
    /// Aucun asset ne porte ce nom.
    #[error("asset introuvable : {0}")]
    NotFound(String),
    /// Le fichier est dans un format plus récent que celui que l'application connaît.
    #[error("version de format non prise en charge : {found} (maximum connu : {supported})")]
    UnsupportedVersion {
        /// Version trouvée dans le fichier.
        found: u32,
        /// Version la plus récente connue.
        supported: u32,
    },
    /// Le contenu du modèle est invalide.
    #[error("modèle invalide : {0}")]
    InvalidModel(String),
    /// Le code LaTeX n'a pas pu être généré.
    #[error("génération impossible : {0}")]
    Generation(String),
    /// Un asset déposé de l'extérieur, sans modèle, ne doit jamais être réécrit.
    #[error("l'asset externe « {0} » est opaque et ne peut pas être réécrit")]
    ProtectedExternal(String),
    /// Erreur d'entrée/sortie.
    #[error(transparent)]
    Io(#[from] std::io::Error),
}
