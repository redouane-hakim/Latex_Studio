//! Diagnostics : erreurs et avertissements localisés dans un fichier source.
//!
//! Ces types sont partagés par la compilation (journal LaTeX), l'index de projet
//! (outline, labels) et, plus tard, le LSP : tout ce qui pointe une ligne d'un fichier.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// Position dans un fichier source. Les lignes et colonnes **commencent à 1**.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct SourceLocation {
    /// Chemin du fichier (relatif au workspace quand c'est possible).
    pub file: PathBuf,
    /// Numéro de ligne, à partir de 1.
    pub line: u32,
    /// Numéro de colonne, à partir de 1, si connu.
    pub column: Option<u32>,
}

impl SourceLocation {
    /// Crée une position sans colonne.
    #[must_use]
    pub fn new(file: impl Into<PathBuf>, line: u32) -> Self {
        Self {
            file: file.into(),
            line,
            column: None,
        }
    }

    /// Ajoute la colonne.
    #[must_use]
    pub fn with_column(mut self, column: u32) -> Self {
        self.column = Some(column);
        self
    }
}

/// Gravité d'un diagnostic, de la moins grave à la plus grave.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    /// Information.
    Info,
    /// Avertissement : le document se compile quand même.
    Warning,
    /// Erreur : le document ne se compile pas correctement.
    Error,
}

/// Un message du moteur, avec sa position quand elle est connue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Diagnostic {
    /// Gravité.
    pub severity: Severity,
    /// Message lisible.
    pub message: String,
    /// Position dans le source, si elle est connue.
    pub location: Option<SourceLocation>,
}

impl Diagnostic {
    /// Crée un diagnostic de gravité `Error`.
    #[must_use]
    pub fn error(message: impl Into<String>) -> Self {
        Self::new(Severity::Error, message)
    }

    /// Crée un diagnostic de gravité `Warning`.
    #[must_use]
    pub fn warning(message: impl Into<String>) -> Self {
        Self::new(Severity::Warning, message)
    }

    /// Crée un diagnostic avec la gravité donnée.
    #[must_use]
    pub fn new(severity: Severity, message: impl Into<String>) -> Self {
        Self {
            severity,
            message: message.into(),
            location: None,
        }
    }

    /// Rattache le diagnostic à une position.
    #[must_use]
    pub fn at(mut self, location: SourceLocation) -> Self {
        self.location = Some(location);
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn severity_is_ordered_from_info_to_error() {
        assert!(Severity::Info < Severity::Warning);
        assert!(Severity::Warning < Severity::Error);
    }

    #[test]
    fn diagnostic_builder_attaches_location() {
        let diagnostic = Diagnostic::error("Undefined control sequence.").at(SourceLocation::new(
            "section2.tex",
            42,
        )
        .with_column(7));
        assert_eq!(diagnostic.severity, Severity::Error);
        let location = diagnostic.location.unwrap();
        assert_eq!(location.line, 42);
        assert_eq!(location.column, Some(7));
    }

    #[test]
    fn warning_has_no_location_by_default() {
        assert_eq!(Diagnostic::warning("Overfull hbox").location, None);
    }
}
