//! # latexed-core
//!
//! Types communs à toutes les crates du projet : nom de l'application, langues
//! prises en charge, direction du texte et erreurs.
//!
//! **Règle d'architecture** : cette crate ne dépend d'aucune autre crate du
//! projet, ni de Tauri, ni d'aucune bibliothèque d'interface. Elle se teste en
//! Rust pur.

mod diagnostics;
mod events;

pub use diagnostics::{Diagnostic, Severity, SourceLocation};
pub use events::{event_channel, EventSender, EventStream};

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Nom affiché de l'application.
pub const APP_NAME: &str = "LaTeXed";

/// Version de l'application (celle du workspace Cargo).
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Erreurs de la crate `latexed-core`.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum Error {
    /// Le code de langue demandé n'est pas dans la liste des langues prises en charge.
    #[error("langue non prise en charge : {0}")]
    UnsupportedLanguage(String),
}

/// Résultat standard de la crate.
pub type Result<T> = std::result::Result<T, Error>;

/// Sens d'écriture d'une langue.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextDirection {
    /// De gauche à droite (français, anglais).
    Ltr,
    /// De droite à gauche (arabe).
    Rtl,
}

impl TextDirection {
    /// Valeur de l'attribut HTML `dir` correspondant.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Ltr => "ltr",
            Self::Rtl => "rtl",
        }
    }
}

/// Langues de l'interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    /// Français.
    Fr,
    /// Anglais.
    En,
    /// Arabe (écriture de droite à gauche).
    Ar,
}

impl Language {
    /// Toutes les langues prises en charge, dans l'ordre d'affichage.
    pub const ALL: [Self; 3] = [Self::Fr, Self::En, Self::Ar];

    /// Langue utilisée quand aucune préférence n'est connue.
    pub const DEFAULT: Self = Self::Fr;

    /// Code court de la langue (`"fr"`, `"en"`, `"ar"`).
    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::Fr => "fr",
            Self::En => "en",
            Self::Ar => "ar",
        }
    }

    /// Sens d'écriture de la langue.
    #[must_use]
    pub const fn direction(self) -> TextDirection {
        match self {
            Self::Fr | Self::En => TextDirection::Ltr,
            Self::Ar => TextDirection::Rtl,
        }
    }

    /// Reconnaît une langue à partir d'un code, sans tenir compte de la casse ni
    /// de la région : `"fr"`, `"FR"`, `"fr-FR"` et `"fr_CA"` donnent tous `Fr`.
    ///
    /// # Errors
    ///
    /// Renvoie [`Error::UnsupportedLanguage`] si le code est inconnu.
    pub fn from_code(code: &str) -> Result<Self> {
        let primary = code
            .split(['-', '_'])
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        match primary.as_str() {
            "fr" => Ok(Self::Fr),
            "en" => Ok(Self::En),
            "ar" => Ok(Self::Ar),
            _ => Err(Error::UnsupportedLanguage(code.to_owned())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn from_code_accepts_region_and_case() {
        assert_eq!(Language::from_code("fr-FR"), Ok(Language::Fr));
        assert_eq!(Language::from_code("AR"), Ok(Language::Ar));
        assert_eq!(Language::from_code("en_GB"), Ok(Language::En));
    }

    #[test]
    fn from_code_rejects_unknown_language() {
        assert_eq!(
            Language::from_code("de"),
            Err(Error::UnsupportedLanguage("de".to_owned()))
        );
        assert!(Language::from_code("").is_err());
    }

    #[test]
    fn code_round_trips_for_every_language() {
        for language in Language::ALL {
            assert_eq!(Language::from_code(language.code()), Ok(language));
        }
    }

    #[test]
    fn only_arabic_is_right_to_left() {
        assert_eq!(Language::Ar.direction(), TextDirection::Rtl);
        assert_eq!(Language::Fr.direction(), TextDirection::Ltr);
        assert_eq!(Language::En.direction().as_str(), "ltr");
        assert_eq!(Language::Ar.direction().as_str(), "rtl");
    }

    #[test]
    fn serializes_as_lowercase_code() {
        let json = serde_json::to_string(&Language::Ar).unwrap_or_default();
        assert_eq!(json, "\"ar\"");
    }
}
