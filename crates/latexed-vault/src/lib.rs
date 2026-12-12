//! # latexed-vault
//!
//! Coffre local de `latexed` : un seul point d'accès au contenu sensible
//! (code source, images, instantanés stockés dans la base de données).
//!
//! ## Modèle de sécurité (voir `docs/adr/0002-securite.md`)
//!
//! 1. Le mot de passe de l'utilisateur ne quitte jamais cette crate.
//! 2. **Argon2id** en dérive une clé de déverrouillage.
//! 3. Cette clé protège une clé de données aléatoire, qui chiffre chaque
//!    contenu avec **XChaCha20-Poly1305** (chiffrement authentifié).
//! 4. Les secrets sont effacés de la mémoire dès qu'ils ne servent plus.
//! 5. Une clé de récupération, affichée une seule fois, permet de rouvrir le
//!    coffre en cas d'oubli : sans elle, les données sont perdues, par conception.
//!
//! **État en phase 0** : seule la politique de mot de passe est implémentée.
//! Le chiffrement et la gestion de session arrivent en phase 3.

use thiserror::Error;

/// Longueur minimale d'un mot de passe, en caractères.
pub const MIN_PASSWORD_LEN: usize = 12;

/// État du coffre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultState {
    /// Aucun mot de passe n'a encore été créé (premier lancement).
    Uninitialized,
    /// Le coffre existe mais l'utilisateur ne s'est pas authentifié.
    Locked,
    /// L'utilisateur est authentifié : les données peuvent être lues.
    Unlocked,
}

/// Raison pour laquelle un mot de passe est refusé.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum PasswordPolicyError {
    /// Le mot de passe est trop court.
    #[error("le mot de passe doit contenir au moins {min} caractères")]
    TooShort {
        /// Longueur minimale exigée.
        min: usize,
    },
    /// Le mot de passe répète un seul caractère.
    #[error("le mot de passe ne doit pas répéter un seul caractère")]
    SingleRepeatedCharacter,
}

/// Vérifie qu'un mot de passe respecte la politique minimale.
///
/// La longueur est comptée en caractères Unicode, pas en octets : un mot de
/// passe arabe est traité comme un mot de passe latin.
///
/// # Errors
///
/// Renvoie [`PasswordPolicyError`] si le mot de passe est refusé.
pub fn check_password_policy(password: &str) -> Result<(), PasswordPolicyError> {
    if password.chars().count() < MIN_PASSWORD_LEN {
        return Err(PasswordPolicyError::TooShort {
            min: MIN_PASSWORD_LEN,
        });
    }
    let mut chars = password.chars();
    let first = chars.next();
    if chars.all(|c| Some(c) == first) {
        return Err(PasswordPolicyError::SingleRepeatedCharacter);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_short_password() {
        assert_eq!(
            check_password_policy("court"),
            Err(PasswordPolicyError::TooShort {
                min: MIN_PASSWORD_LEN
            })
        );
    }

    #[test]
    fn rejects_single_repeated_character() {
        assert_eq!(
            check_password_policy("aaaaaaaaaaaaaaaa"),
            Err(PasswordPolicyError::SingleRepeatedCharacter)
        );
    }

    #[test]
    fn accepts_long_mixed_password() {
        assert_eq!(check_password_policy("correct horse battery"), Ok(()));
    }

    #[test]
    fn counts_characters_not_bytes() {
        // 6 caractères arabes = 12 octets : doit être refusé (trop court).
        assert!(check_password_policy("كلمةسر").is_err());
        // 12 caractères arabes : accepté.
        assert_eq!(check_password_policy("كلمةسرطويلة١٢"), Ok(()));
    }
}
