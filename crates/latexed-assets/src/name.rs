//! [`AssetName`] : un nom d'asset **validé**, donc sûr à utiliser comme nom de fichier.
//!
//! C'est une barrière de sécurité : un `AssetName` ne peut contenir ni séparateur
//! de dossier, ni `..`, ni point, ni caractère de contrôle ou de direction
//! Unicode. Impossible, avec lui, de sortir du dossier `Tableau/` ou `TikZ/`.

use std::fmt;

use crate::error::AssetError;

/// Longueur maximale d'un nom, en caractères.
pub const MAX_NAME_LEN: usize = 64;

/// Noms réservés par Windows (insensibles à la casse).
const WINDOWS_RESERVED: [&str; 4] = ["con", "prn", "aux", "nul"];

/// Nom d'asset validé.
///
/// Autorisés : lettres et chiffres de **toutes les écritures** (l'arabe est donc
/// accepté), `-` et `_`. Les accents « combinants » séparés sont refusés : saisir
/// les caractères accentués sous leur forme composée.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct AssetName(String);

impl AssetName {
    /// Valide et crée un nom.
    ///
    /// # Errors
    ///
    /// [`AssetError::InvalidName`] si le nom est vide, trop long, réservé, ou
    /// contient un caractère non autorisé.
    pub fn new(value: &str) -> Result<Self, AssetError> {
        let reject = |reason: &'static str| AssetError::InvalidName {
            name: value.to_owned(),
            reason,
        };

        if value.is_empty() {
            return Err(reject("le nom est vide"));
        }
        if value.chars().count() > MAX_NAME_LEN {
            return Err(reject("le nom dépasse 64 caractères"));
        }
        if value
            .chars()
            .any(|c| !(c.is_alphanumeric() || c == '-' || c == '_'))
        {
            return Err(reject(
                "seuls les lettres, chiffres, « - » et « _ » sont autorisés",
            ));
        }
        if is_windows_reserved(value) {
            return Err(reject("nom réservé par Windows"));
        }
        Ok(Self(value.to_owned()))
    }

    /// Le nom, sans extension.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for AssetName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

fn is_windows_reserved(value: &str) -> bool {
    let lower = value.to_lowercase();
    if WINDOWS_RESERVED.contains(&lower.as_str()) {
        return true;
    }
    // COM1..COM9 et LPT1..LPT9
    let bytes = lower.as_bytes();
    bytes.len() == 4
        && (lower.starts_with("com") || lower.starts_with("lpt"))
        && matches!(bytes.get(3), Some(b'1'..=b'9'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_latin_arabic_digits_dash_and_underscore() {
        for name in [
            "resultats-experience",
            "tab_1",
            "جدول_النتائج",
            "Fig2",
            "été",
        ] {
            assert!(AssetName::new(name).is_ok(), "{name} devrait être accepté");
        }
    }

    #[test]
    fn rejects_path_traversal_and_separators() {
        for name in [
            "../secret",
            "..",
            ".",
            "a/b",
            "a\\b",
            "C:evil",
            "/etc/passwd",
            "a.b",
            ".hidden",
        ] {
            assert!(AssetName::new(name).is_err(), "{name} devrait être refusé");
        }
    }

    #[test]
    fn rejects_empty_spaces_controls_and_bidi_marks() {
        for name in [
            "",
            " ",
            "a b",
            "a\nb",
            "a\0b",
            "nom\u{202E}gpj",
            "\u{200F}x",
        ] {
            assert!(
                AssetName::new(name).is_err(),
                "{name:?} devrait être refusé"
            );
        }
    }

    #[test]
    fn rejects_too_long_names() {
        assert!(AssetName::new(&"a".repeat(MAX_NAME_LEN)).is_ok());
        assert!(AssetName::new(&"a".repeat(MAX_NAME_LEN + 1)).is_err());
    }

    #[test]
    fn rejects_windows_reserved_names() {
        for name in ["CON", "nul", "Aux", "com1", "LPT9"] {
            assert!(AssetName::new(name).is_err(), "{name} devrait être refusé");
        }
        assert!(AssetName::new("com0").is_ok());
        assert!(AssetName::new("console").is_ok());
    }

    #[test]
    fn displays_the_bare_name() {
        let name = AssetName::new("tab1").unwrap();
        assert_eq!(name.to_string(), "tab1");
        assert_eq!(name.as_str(), "tab1");
    }
}
