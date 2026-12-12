//! Le patron **Asset Repository** : un dossier du workspace qui contient, pour
//! chaque asset, un modèle JSON éditable et un fichier LaTeX généré.
//!
//! ```text
//! Tableau/
//! ├── resultats.tab.json   ← modèle (source de vérité)
//! └── resultats.tex        ← généré, régénérable
//! ```
//!
//! Les modules Tableaux (phase 5) et Dessins (phase 6) implémentent ce même
//! patron ; les futurs (`Bib/`, `Figures/`, `Glossaire/`) aussi.

use async_trait::async_trait;
use latexed_core::EventStream;

use crate::error::AssetError;
use crate::name::AssetName;

/// Un type d'asset : décrit où il vit et comment il se transforme en LaTeX.
pub trait Asset: Clone + Send + Sync + 'static {
    /// Dossier du workspace (ex. `"Tableau"`).
    const FOLDER: &'static str;
    /// Extension du fichier modèle (ex. `"tab.json"`).
    const MODEL_EXTENSION: &'static str;
    /// Extension du fichier généré (ex. `"tex"`).
    const GENERATED_EXTENSION: &'static str;
    /// Version du format de fichier produite par cette application.
    const FORMAT_VERSION: u32;

    /// Génère le code LaTeX. Doit être **déterministe** : même modèle, mêmes octets.
    ///
    /// # Errors
    ///
    /// [`AssetError::Generation`] si le modèle ne peut pas être converti.
    fn generate(&self) -> Result<String, AssetError>;

    /// Nom du fichier modèle pour `name` (ex. `resultats.tab.json`).
    #[must_use]
    fn model_file_name(name: &AssetName) -> String {
        format!("{name}.{}", Self::MODEL_EXTENSION)
    }

    /// Nom du fichier généré pour `name` (ex. `resultats.tex`).
    #[must_use]
    fn generated_file_name(name: &AssetName) -> String {
        format!("{name}.{}", Self::GENERATED_EXTENSION)
    }

    /// Cible à écrire dans `\input{…}` (ex. `Tableau/resultats`).
    #[must_use]
    fn include_target(name: &AssetName) -> String {
        format!("{}/{name}", Self::FOLDER)
    }
}

/// D'où vient un asset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AssetOrigin {
    /// Créé par l'application : modèle JSON et fichier généré.
    Native,
    /// Déposé de l'extérieur, sans modèle : traité comme du texte opaque.
    External,
}

/// Une ligne de la galerie.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetSummary {
    /// Nom de l'asset.
    pub name: AssetName,
    /// Origine.
    pub origin: AssetOrigin,
}

/// Un asset chargé.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoadedAsset<T> {
    /// Asset avec modèle : éditable visuellement.
    Structured {
        /// Nom.
        name: AssetName,
        /// Modèle.
        model: T,
    },
    /// Asset externe sans modèle : seul le texte est connu.
    Opaque {
        /// Nom.
        name: AssetName,
        /// Contenu du fichier.
        source: String,
    },
}

/// Résultat d'un enregistrement.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SaveOutcome {
    /// Vrai si le fichier généré a changé (donc s'il faut recompiler).
    pub generated_changed: bool,
    /// Cible à insérer dans `\input{…}`.
    pub include_target: String,
}

/// Changement détecté dans le dossier de l'asset.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AssetEvent {
    /// Un asset est apparu (créé ou déposé de l'extérieur).
    Added(AssetName),
    /// Un asset existant a changé.
    Modified(AssetName),
    /// Un asset a disparu.
    Removed(AssetName),
}

/// Dépôt d'assets d'un type `T`.
///
/// Règles que toute implémentation respecte :
/// 1. les noms sont des [`AssetName`] validés : aucun chemin ne peut sortir du dossier ;
/// 2. les champs inconnus d'un modèle JSON sont conservés à l'enregistrement ;
/// 3. un asset [`AssetOrigin::External`] n'est **jamais** réécrit
///    ([`AssetError::ProtectedExternal`]) ;
/// 4. les fichiers sont écrits de façon atomique (fichier temporaire puis renommage).
#[async_trait]
pub trait AssetRepository<T: Asset>: Send + Sync {
    /// Liste les assets, triés par nom.
    async fn list(&self) -> Result<Vec<AssetSummary>, AssetError>;

    /// Charge un asset.
    async fn load(&self, name: &AssetName) -> Result<LoadedAsset<T>, AssetError>;

    /// Enregistre le modèle et régénère le fichier LaTeX.
    async fn save(&self, name: &AssetName, model: &T) -> Result<SaveOutcome, AssetError>;

    /// Supprime l'asset (modèle et fichier généré).
    async fn delete(&self, name: &AssetName) -> Result<(), AssetError>;

    /// Observe les changements, y compris ceux faits depuis l'extérieur
    /// (un éditeur de texte, un `git pull`). Le flux se ferme en l'abandonnant.
    async fn watch_changes(&self) -> Result<EventStream<AssetEvent>, AssetError>;
}
