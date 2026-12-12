//! Dépôt d'assets en mémoire, pour tester sans toucher au disque.

use std::collections::BTreeMap;

use async_trait::async_trait;
use latexed_core::{event_channel, EventSender, EventStream};
use tokio::sync::Mutex;

use crate::error::AssetError;
use crate::name::AssetName;
use crate::repository::{
    Asset, AssetEvent, AssetOrigin, AssetRepository, AssetSummary, LoadedAsset, SaveOutcome,
};

/// Asset d'exemple : une note d'une ligne.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteAsset {
    /// Titre de la note.
    pub title: String,
}

impl Asset for NoteAsset {
    const FOLDER: &'static str = "Notes";
    const MODEL_EXTENSION: &'static str = "note.json";
    const GENERATED_EXTENSION: &'static str = "tex";
    const FORMAT_VERSION: u32 = 1;

    fn generate(&self) -> Result<String, AssetError> {
        if self.title.is_empty() {
            return Err(AssetError::Generation("titre vide".to_owned()));
        }
        Ok(format!("% {}\n", self.title))
    }
}

#[derive(Debug, Clone)]
enum Stored<T> {
    Native { model: T, generated: String },
    External { source: String },
}

#[derive(Debug)]
struct State<T> {
    items: BTreeMap<AssetName, Stored<T>>,
    watchers: Vec<EventSender<AssetEvent>>,
}

impl<T> State<T> {
    fn notify(&mut self, event: &AssetEvent) {
        self.watchers.retain(|sender| !sender.is_closed());
        for sender in &self.watchers {
            // File pleine : l'observateur a pris du retard, il relira la liste.
            let _ = sender.try_send(event.clone());
        }
    }
}

/// Dépôt en mémoire.
#[derive(Debug)]
pub struct InMemoryRepository<T: Asset> {
    state: Mutex<State<T>>,
}

impl<T: Asset> Default for InMemoryRepository<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T: Asset> InMemoryRepository<T> {
    /// Crée un dépôt vide.
    #[must_use]
    pub fn new() -> Self {
        Self {
            state: Mutex::new(State {
                items: BTreeMap::new(),
                watchers: Vec::new(),
            }),
        }
    }

    /// Simule le dépôt d'un fichier par un outil extérieur.
    pub async fn drop_external(&self, name: &AssetName, source: &str) {
        let mut state = self.state.lock().await;
        let existed = state.items.contains_key(name);
        state.items.insert(
            name.clone(),
            Stored::External {
                source: source.to_owned(),
            },
        );
        let event = if existed {
            AssetEvent::Modified(name.clone())
        } else {
            AssetEvent::Added(name.clone())
        };
        state.notify(&event);
    }
}

#[async_trait]
impl<T: Asset> AssetRepository<T> for InMemoryRepository<T> {
    async fn list(&self) -> Result<Vec<AssetSummary>, AssetError> {
        let state = self.state.lock().await;
        Ok(state
            .items
            .iter()
            .map(|(name, stored)| AssetSummary {
                name: name.clone(),
                origin: match stored {
                    Stored::Native { .. } => AssetOrigin::Native,
                    Stored::External { .. } => AssetOrigin::External,
                },
            })
            .collect())
    }

    async fn load(&self, name: &AssetName) -> Result<LoadedAsset<T>, AssetError> {
        let state = self.state.lock().await;
        match state.items.get(name) {
            Some(Stored::Native { model, .. }) => Ok(LoadedAsset::Structured {
                name: name.clone(),
                model: model.clone(),
            }),
            Some(Stored::External { source }) => Ok(LoadedAsset::Opaque {
                name: name.clone(),
                source: source.clone(),
            }),
            None => Err(AssetError::NotFound(name.to_string())),
        }
    }

    async fn save(&self, name: &AssetName, model: &T) -> Result<SaveOutcome, AssetError> {
        let generated = model.generate()?;
        let mut state = self.state.lock().await;

        let (generated_changed, event) = match state.items.get(name) {
            Some(Stored::External { .. }) => {
                return Err(AssetError::ProtectedExternal(name.to_string()));
            }
            Some(Stored::Native {
                generated: previous,
                ..
            }) => (*previous != generated, AssetEvent::Modified(name.clone())),
            None => (true, AssetEvent::Added(name.clone())),
        };

        state.items.insert(
            name.clone(),
            Stored::Native {
                model: model.clone(),
                generated,
            },
        );
        state.notify(&event);
        Ok(SaveOutcome {
            generated_changed,
            include_target: T::include_target(name),
        })
    }

    async fn delete(&self, name: &AssetName) -> Result<(), AssetError> {
        let mut state = self.state.lock().await;
        if state.items.remove(name).is_none() {
            return Err(AssetError::NotFound(name.to_string()));
        }
        state.notify(&AssetEvent::Removed(name.clone()));
        Ok(())
    }

    async fn watch_changes(&self) -> Result<EventStream<AssetEvent>, AssetError> {
        let (sender, stream) = event_channel(16);
        self.state.lock().await.watchers.push(sender);
        Ok(stream)
    }
}
