//! # latexed-assets
//!
//! Le patron **Asset Repository** : [`Asset`] (ce qu'est un asset),
//! [`AssetRepository`] (comment on le stocke), et [`AssetName`] (un nom validé,
//! sûr comme nom de fichier). Les modules Tableaux (phase 5) et Dessins (phase 6)
//! s'appuient dessus ; le trait `DrawingBackend` vit dans `latexed-draw`.
//!
//! Cette phase ne contient que les contrats et un dépôt en mémoire pour les tests.

mod error;
mod name;
mod repository;

#[cfg(any(test, feature = "mock"))]
pub mod mock;

pub use error::AssetError;
pub use name::{AssetName, MAX_NAME_LEN};
pub use repository::{
    Asset, AssetEvent, AssetOrigin, AssetRepository, AssetSummary, LoadedAsset, SaveOutcome,
};

#[cfg(test)]
mod tests {
    use super::mock::{InMemoryRepository, NoteAsset};
    use super::*;

    fn name(value: &str) -> AssetName {
        AssetName::new(value).unwrap()
    }

    fn note(title: &str) -> NoteAsset {
        NoteAsset {
            title: title.to_owned(),
        }
    }

    #[test]
    fn asset_layout_is_derived_from_the_constants() {
        let n = name("resultats");
        assert_eq!(NoteAsset::model_file_name(&n), "resultats.note.json");
        assert_eq!(NoteAsset::generated_file_name(&n), "resultats.tex");
        assert_eq!(NoteAsset::include_target(&n), "Notes/resultats");
    }

    #[tokio::test]
    async fn save_then_load_round_trips_through_a_trait_object() {
        let repo: Box<dyn AssetRepository<NoteAsset>> = Box::new(InMemoryRepository::new());
        let outcome = repo.save(&name("a"), &note("Bonjour")).await.unwrap();
        assert!(outcome.generated_changed);
        assert_eq!(outcome.include_target, "Notes/a");
        assert_eq!(
            repo.load(&name("a")).await.unwrap(),
            LoadedAsset::Structured {
                name: name("a"),
                model: note("Bonjour")
            }
        );
    }

    #[tokio::test]
    async fn saving_identical_content_does_not_ask_for_a_recompilation() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        repo.save(&name("a"), &note("x")).await.unwrap();
        let again = repo.save(&name("a"), &note("x")).await.unwrap();
        assert!(!again.generated_changed);
        let changed = repo.save(&name("a"), &note("y")).await.unwrap();
        assert!(changed.generated_changed);
    }

    #[tokio::test]
    async fn list_is_sorted_and_reports_the_origin() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        repo.save(&name("b"), &note("x")).await.unwrap();
        repo.drop_external(&name("a"), "% déposé à la main").await;
        let listed = repo.list().await.unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].name, name("a"));
        assert_eq!(listed[0].origin, AssetOrigin::External);
        assert_eq!(listed[1].origin, AssetOrigin::Native);
    }

    #[tokio::test]
    async fn external_assets_load_as_opaque_and_are_never_overwritten() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        repo.drop_external(&name("ext"), "% à moi").await;
        assert_eq!(
            repo.load(&name("ext")).await.unwrap(),
            LoadedAsset::Opaque {
                name: name("ext"),
                source: "% à moi".to_owned()
            }
        );
        let error = repo.save(&name("ext"), &note("écrase")).await.unwrap_err();
        assert!(matches!(error, AssetError::ProtectedExternal(_)));
    }

    #[tokio::test]
    async fn generation_failure_leaves_the_repository_untouched() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        let error = repo.save(&name("a"), &note("")).await.unwrap_err();
        assert!(matches!(error, AssetError::Generation(_)));
        assert_eq!(repo.list().await.unwrap(), Vec::new());
    }

    #[tokio::test]
    async fn delete_removes_and_reports_missing_assets() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        repo.save(&name("a"), &note("x")).await.unwrap();
        repo.delete(&name("a")).await.unwrap();
        assert!(matches!(
            repo.load(&name("a")).await,
            Err(AssetError::NotFound(_))
        ));
        assert!(matches!(
            repo.delete(&name("a")).await,
            Err(AssetError::NotFound(_))
        ));
    }

    #[tokio::test]
    async fn watchers_see_internal_and_external_changes() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        let mut events = repo.watch_changes().await.unwrap();

        repo.save(&name("a"), &note("x")).await.unwrap();
        repo.save(&name("a"), &note("y")).await.unwrap();
        repo.drop_external(&name("b"), "% ext").await;
        repo.delete(&name("a")).await.unwrap();

        assert_eq!(events.recv().await, Some(AssetEvent::Added(name("a"))));
        assert_eq!(events.recv().await, Some(AssetEvent::Modified(name("a"))));
        assert_eq!(events.recv().await, Some(AssetEvent::Added(name("b"))));
        assert_eq!(events.recv().await, Some(AssetEvent::Removed(name("a"))));
    }

    #[tokio::test]
    async fn dropping_a_watcher_does_not_break_the_repository() {
        let repo = InMemoryRepository::<NoteAsset>::new();
        drop(repo.watch_changes().await.unwrap());
        assert!(repo.save(&name("a"), &note("x")).await.is_ok());
    }
}
