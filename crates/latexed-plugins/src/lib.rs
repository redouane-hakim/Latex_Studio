//! # latexed-plugins
//!
//! Contrat des extensions tierces. Un plugin déclare dans son **manifeste** ce
//! dont il a besoin ([`Capability`]) ; l'hôte lui accorde tout ou partie de ces
//! capacités au moment de l'`init`. Un plugin ne peut rien faire en dehors.
//!
//! Les échanges passent par du texte JSON (`payload`), car la frontière réelle
//! (WASM ou sous-processus) ne transporte que des octets. Le SDK (phase 11)
//! fournira les types forts de chaque côté.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use thiserror::Error;

#[cfg(any(test, feature = "mock"))]
pub mod mock;

/// Ce qu'un plugin peut demander à l'hôte.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Capability {
    /// Lire les fichiers du projet ouvert.
    ReadProject,
    /// Écrire dans les fichiers du projet ouvert.
    WriteProject,
    /// Accéder au réseau (ex. API d'IA externe).
    Network,
    /// Lancer des processus externes.
    RunProcess,
}

/// Carte d'identité d'un plugin.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginManifest {
    /// Identifiant unique (ex. `"org.exemple.assistant-ia"`).
    pub id: String,
    /// Nom affiché.
    pub name: String,
    /// Version du plugin.
    pub version: String,
    /// Capacités demandées.
    pub capabilities: Vec<Capability>,
}

/// Ce que l'hôte accorde à un plugin au démarrage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginContext {
    /// Capacités accordées.
    pub granted: Vec<Capability>,
    /// Dossier où le plugin peut conserver ses données.
    pub data_dir: PathBuf,
}

/// Un appel adressé à un plugin.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginCall {
    /// Nom de la commande.
    pub command: String,
    /// Arguments, en texte JSON.
    pub payload: String,
}

/// La réponse d'un plugin.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginResponse {
    /// Résultat, en texte JSON.
    pub payload: String,
}

/// Échecs d'un plugin.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum PluginError {
    /// `invoke` appelé avant `init`.
    #[error("le plugin {0} n'est pas initialisé")]
    NotInitialized(String),
    /// Le plugin ne connaît pas cette commande.
    #[error("le plugin {plugin} ne connaît pas la commande « {command} »")]
    UnknownCommand {
        /// Plugin interrogé.
        plugin: String,
        /// Commande demandée.
        command: String,
    },
    /// Le plugin demande une capacité que l'hôte n'a pas accordée.
    #[error("le plugin {plugin} demande la capacité {capability:?}, non accordée")]
    CapabilityDenied {
        /// Plugin concerné.
        plugin: String,
        /// Capacité refusée.
        capability: Capability,
    },
    /// Le plugin a échoué en s'exécutant.
    #[error("échec du plugin : {0}")]
    Failed(String),
}

/// Une extension.
#[async_trait]
pub trait Plugin: Send + Sync {
    /// Identifiant, égal à `manifest().id`.
    fn id(&self) -> &str;

    /// Manifeste du plugin.
    fn manifest(&self) -> &PluginManifest;

    /// Initialise le plugin. **Doit échouer** avec
    /// [`PluginError::CapabilityDenied`] si une capacité du manifeste n'est pas
    /// dans `context.granted`.
    async fn init(&mut self, context: PluginContext) -> Result<(), PluginError>;

    /// Exécute une commande. Échoue avec [`PluginError::NotInitialized`] avant `init`.
    async fn invoke(&self, call: PluginCall) -> Result<PluginResponse, PluginError>;
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::mock::EchoPlugin;
    use super::*;

    fn context(granted: &[Capability]) -> PluginContext {
        PluginContext {
            granted: granted.to_vec(),
            data_dir: PathBuf::from("plugins/echo"),
        }
    }

    fn call(command: &str, payload: &str) -> PluginCall {
        PluginCall {
            command: command.to_owned(),
            payload: payload.to_owned(),
        }
    }

    #[tokio::test]
    async fn invoke_before_init_is_refused() {
        let plugin: Box<dyn Plugin> = Box::new(EchoPlugin::new(&[]));
        assert_eq!(
            plugin.invoke(call("echo", "{}")).await,
            Err(PluginError::NotInitialized("org.latexed.echo".to_owned()))
        );
    }

    #[tokio::test]
    async fn init_then_echo_works_through_a_trait_object() {
        let mut plugin: Box<dyn Plugin> = Box::new(EchoPlugin::new(&[Capability::ReadProject]));
        plugin
            .init(context(&[Capability::ReadProject]))
            .await
            .unwrap();
        let response = plugin.invoke(call("echo", r#"{"a":1}"#)).await.unwrap();
        assert_eq!(response.payload, r#"{"a":1}"#);
        assert_eq!(plugin.id(), plugin.manifest().id);
    }

    #[tokio::test]
    async fn init_fails_when_a_requested_capability_is_not_granted() {
        let mut plugin = EchoPlugin::new(&[Capability::ReadProject, Capability::Network]);
        let error = plugin
            .init(context(&[Capability::ReadProject]))
            .await
            .unwrap_err();
        assert_eq!(
            error,
            PluginError::CapabilityDenied {
                plugin: "org.latexed.echo".to_owned(),
                capability: Capability::Network
            }
        );
        // Un échec d'init ne laisse pas le plugin à moitié actif.
        assert!(matches!(
            plugin.invoke(call("echo", "{}")).await,
            Err(PluginError::NotInitialized(_))
        ));
    }

    #[tokio::test]
    async fn unknown_commands_are_reported() {
        let mut plugin = EchoPlugin::new(&[]);
        plugin.init(context(&[])).await.unwrap();
        assert!(matches!(
            plugin.invoke(call("format-disk", "{}")).await,
            Err(PluginError::UnknownCommand { .. })
        ));
    }

    #[test]
    fn capabilities_serialize_in_kebab_case() {
        let json = serde_json::to_string(&Capability::ReadProject).unwrap();
        assert_eq!(json, "\"read-project\"");
    }
}
