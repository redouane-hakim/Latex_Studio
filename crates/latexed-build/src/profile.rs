//! Profils de compilation : quel moteur, avec quelles options.

use std::time::Duration;

use serde::{Deserialize, Serialize};

/// Délai maximal d'une compilation, appliqué si le profil n'en choisit pas un autre.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_mins(1);

/// Moteur de composition.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    /// Tectonic : autonome, télécharge ses paquets à la demande.
    Tectonic,
    /// `pdflatex` (distribution TeX externe).
    PdfLatex,
    /// `xelatex`, utile pour les polices Unicode et l'arabe.
    XeLatex,
    /// `lualatex`.
    LuaLatex,
}

/// Réglages concrets d'une compilation.
///
/// **Sécurité** : il n'existe volontairement aucun réglage « exécution de
/// commandes externes » (`shell-escape`). Un document LaTeX est du code : le
/// moteur doit toujours être lancé en mode non fiable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuildSettings {
    /// Moteur utilisé.
    pub engine: Engine,
    /// Arguments supplémentaires transmis au moteur.
    pub args: Vec<String>,
    /// Délai maximal avant arrêt forcé.
    pub timeout: Duration,
}

impl BuildSettings {
    /// Réglages par défaut d'un moteur : aucun argument, délai de 60 s.
    #[must_use]
    pub fn new(engine: Engine) -> Self {
        Self {
            engine,
            args: Vec::new(),
            timeout: DEFAULT_TIMEOUT,
        }
    }
}

/// Un profil nommé que l'utilisateur peut choisir (ex. « XeLaTeX arabe »).
pub trait BuildProfile: Send + Sync {
    /// Identifiant stable (ex. `"xelatex-arabic"`).
    fn id(&self) -> &str;

    /// Nom affiché dans l'interface.
    fn display_name(&self) -> &str;

    /// Réglages produits par ce profil.
    fn settings(&self) -> BuildSettings;
}
