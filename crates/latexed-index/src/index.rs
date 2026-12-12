//! Le trait [`ProjectIndex`].

use std::path::Path;

use async_trait::async_trait;

use crate::model::{
    IncludeEntry, IndexError, IndexReport, LabelEntry, OutlineEntry, ReferenceEntry,
};

/// Index d'un projet LaTeX : sections, labels, références et inclusions.
///
/// L'index **ne lit pas le disque** : l'appelant lui donne le texte, ce qui le
/// rend utilisable aussi bien sur un fichier enregistré que sur le contenu non
/// enregistré de l'éditeur. L'implémentation réelle (phase 4) s'appuie sur
/// `tree-sitter-latex` et `SQLite`.
#[async_trait]
pub trait ProjectIndex: Send + Sync {
    /// (Ré)indexe un fichier. Remplace tout ce qui était connu de ce fichier.
    async fn index(&self, file: &Path, source: &str) -> Result<IndexReport, IndexError>;

    /// Oublie un fichier supprimé ou renommé.
    async fn forget(&self, file: &Path) -> Result<(), IndexError>;

    /// Titres d'un fichier, dans l'ordre du texte.
    async fn query_outline(&self, file: &Path) -> Result<Vec<OutlineEntry>, IndexError>;

    /// Labels de tout le projet dont le nom commence par `prefix`
    /// (`""` pour tous), triés par nom.
    async fn query_labels(&self, prefix: &str) -> Result<Vec<LabelEntry>, IndexError>;

    /// Toutes les références à une clé (label ou citation), dans tout le projet.
    async fn query_refs(&self, key: &str) -> Result<Vec<ReferenceEntry>, IndexError>;

    /// Inclusions (`\input`, `\include`) d'un fichier, dans l'ordre du texte.
    async fn query_includes(&self, file: &Path) -> Result<Vec<IncludeEntry>, IndexError>;
}
