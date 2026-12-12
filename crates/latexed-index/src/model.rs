//! Ce que l'index sait d'un projet LaTeX.

use std::path::PathBuf;

use latexed_core::SourceLocation;
use thiserror::Error;

/// Niveau d'un titre, du plus haut au plus bas.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum OutlineLevel {
    /// `\part`
    Part,
    /// `\chapter`
    Chapter,
    /// `\section`
    Section,
    /// `\subsection`
    Subsection,
    /// `\subsubsection`
    Subsubsection,
    /// `\paragraph`
    Paragraph,
}

/// Une ligne du panneau « outline ».
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutlineEntry {
    /// Niveau du titre.
    pub level: OutlineLevel,
    /// Texte du titre.
    pub title: String,
    /// Où il se trouve.
    pub location: SourceLocation,
}

/// Une étiquette `\label{…}`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LabelEntry {
    /// Nom de l'étiquette.
    pub label: String,
    /// Où elle est définie.
    pub location: SourceLocation,
}

/// Nature d'une référence.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ReferenceKind {
    /// `\ref`, `\eqref`, `\cref`… : renvoi à un label.
    Ref,
    /// `\cite` : renvoi à une entrée bibliographique.
    Cite,
}

/// Une référence à un label ou à une citation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReferenceEntry {
    /// Clé référencée.
    pub key: String,
    /// Nature de la référence.
    pub kind: ReferenceKind,
    /// Où elle est utilisée.
    pub location: SourceLocation,
}

/// Type d'inclusion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IncludeKind {
    /// `\input`
    Input,
    /// `\include`
    Include,
}

/// Un fichier inclus : sert à reconstruire l'arbre d'un projet multi-fichiers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IncludeEntry {
    /// Cible telle qu'écrite dans le source (ex. `chapitres/intro`).
    pub target: String,
    /// `\input` ou `\include`.
    pub kind: IncludeKind,
    /// Où l'inclusion est écrite.
    pub location: SourceLocation,
}

/// Bilan d'une indexation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexReport {
    /// Fichier indexé.
    pub file: PathBuf,
    /// Nombre de titres trouvés.
    pub outline: usize,
    /// Nombre de labels trouvés.
    pub labels: usize,
    /// Nombre de références trouvées.
    pub references: usize,
    /// Nombre d'inclusions trouvées.
    pub includes: usize,
}

/// Échecs de l'index.
#[derive(Debug, Error)]
pub enum IndexError {
    /// Le fichier n'a pas encore été indexé.
    #[error("fichier non indexé : {0}")]
    NotIndexed(PathBuf),
    /// Le stockage (`SQLite`) a échoué.
    #[error("erreur de stockage de l'index : {0}")]
    Storage(String),
}
