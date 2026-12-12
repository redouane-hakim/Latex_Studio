//! Plugin factice : renvoie ce qu'on lui envoie.

use async_trait::async_trait;

use crate::{
    Capability, Plugin, PluginCall, PluginContext, PluginError, PluginManifest, PluginResponse,
};

/// Plugin « écho » : la commande `echo` renvoie son argument.
#[derive(Debug)]
pub struct EchoPlugin {
    manifest: PluginManifest,
    initialized: bool,
}

impl EchoPlugin {
    /// Crée un plugin qui demande les capacités données.
    #[must_use]
    pub fn new(capabilities: &[Capability]) -> Self {
        Self {
            manifest: PluginManifest {
                id: "org.latexed.echo".to_owned(),
                name: "Écho".to_owned(),
                version: "0.1.0".to_owned(),
                capabilities: capabilities.to_vec(),
            },
            initialized: false,
        }
    }
}

#[async_trait]
impl Plugin for EchoPlugin {
    fn id(&self) -> &str {
        &self.manifest.id
    }

    fn manifest(&self) -> &PluginManifest {
        &self.manifest
    }

    async fn init(&mut self, context: PluginContext) -> Result<(), PluginError> {
        if let Some(missing) = self
            .manifest
            .capabilities
            .iter()
            .find(|capability| !context.granted.contains(capability))
        {
            return Err(PluginError::CapabilityDenied {
                plugin: self.manifest.id.clone(),
                capability: *missing,
            });
        }
        self.initialized = true;
        Ok(())
    }

    async fn invoke(&self, call: PluginCall) -> Result<PluginResponse, PluginError> {
        if !self.initialized {
            return Err(PluginError::NotInitialized(self.manifest.id.clone()));
        }
        match call.command.as_str() {
            "echo" => Ok(PluginResponse {
                payload: call.payload,
            }),
            _ => Err(PluginError::UnknownCommand {
                plugin: self.manifest.id.clone(),
                command: call.command,
            }),
        }
    }
}
