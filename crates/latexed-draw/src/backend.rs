//! Le trait [`DrawingBackend`] : transformer un [`Drawing`] en code source.

use thiserror::Error;

use crate::model::{Drawing, DrawingLibrary};

/// Code généré pour un dessin.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeneratedDrawing {
    /// Code LaTeX (contenu du fichier `.tikz`).
    pub source: String,
    /// Paquets et bibliothèques à charger dans le préambule du document.
    pub required_packages: Vec<String>,
}

/// Échecs de génération.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum DrawError {
    /// Le dessin vise une autre bibliothèque que celle du moteur.
    #[error("ce moteur génère {expected:?}, mais le dessin vise {found:?}")]
    WrongLibrary {
        /// Bibliothèque du moteur.
        expected: DrawingLibrary,
        /// Bibliothèque du dessin.
        found: DrawingLibrary,
    },
    /// Une flèche pointe vers un nœud qui n'existe pas.
    #[error("la flèche référence le nœud inconnu « {0} »")]
    UnknownNode(String),
    /// Deux nœuds portent le même identifiant.
    #[error("identifiant de nœud en double : « {0} »")]
    DuplicateNode(String),
    /// Le dessin contient une valeur impossible (rayon négatif, par exemple).
    #[error("géométrie invalide : {0}")]
    InvalidGeometry(String),
}

/// Un générateur de code pour une bibliothèque de dessin.
///
/// **Déterminisme obligatoire** : le même dessin produit toujours exactement les
/// mêmes octets. Sans cela, chaque enregistrement ferait apparaître des
/// différences dans Git et relancerait des compilations inutiles.
pub trait DrawingBackend: Send + Sync {
    /// Identifiant stable (ex. `"tikz"`).
    fn id(&self) -> &str;

    /// Bibliothèque générée par ce moteur.
    fn library(&self) -> DrawingLibrary;

    /// Génère le code du dessin.
    fn generate(&self, drawing: &Drawing) -> Result<GeneratedDrawing, DrawError>;
}
