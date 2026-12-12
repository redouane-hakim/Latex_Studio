//! # latexed-index
//!
//! Index d'un projet LaTeX : le **contrat** [`ProjectIndex`] et les types qu'il
//! manipule (titres, labels, références, inclusions). Il alimente le panneau
//! outline, la navigation, le renommage de labels et la détection du fichier maître.
//!
//! L'implémentation réelle (tree-sitter + `SQLite`) arrive en phase 4.

mod index;
mod model;

#[cfg(any(test, feature = "mock"))]
pub mod mock;

pub use index::ProjectIndex;
pub use model::{
    IncludeEntry, IncludeKind, IndexError, IndexReport, LabelEntry, OutlineEntry, OutlineLevel,
    ReferenceEntry, ReferenceKind,
};

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::mock::InMemoryIndex;
    use super::*;

    const MAIN: &str = "\\documentclass{article}\n\
\\begin{document}\n\
\\section{Introduction}\\label{sec:intro}\n\
\\input{chapitres/methode}\n\
Voir \\ref{sec:methode} et \\cite{knuth84, lamport94}.\n\
\\subsection{Contexte}\n\
\\end{document}\n";

    const METHODE: &str = "\\section{Méthode}\\label{sec:methode}\nCf. \\ref{sec:intro}.\n";

    async fn project() -> Box<dyn ProjectIndex> {
        let index: Box<dyn ProjectIndex> = Box::new(InMemoryIndex::new());
        index.index(Path::new("main.tex"), MAIN).await.unwrap();
        index
            .index(Path::new("chapitres/methode.tex"), METHODE)
            .await
            .unwrap();
        index
    }

    #[tokio::test]
    async fn indexing_reports_what_was_found() {
        let index = InMemoryIndex::new();
        let report = index.index(Path::new("main.tex"), MAIN).await.unwrap();
        assert_eq!(report.outline, 2);
        assert_eq!(report.labels, 1);
        assert_eq!(report.references, 3);
        assert_eq!(report.includes, 1);
    }

    #[tokio::test]
    async fn outline_is_in_text_order_with_lines() {
        let index = project().await;
        let outline = index.query_outline(Path::new("main.tex")).await.unwrap();
        assert_eq!(outline[0].title, "Introduction");
        assert_eq!(outline[0].level, OutlineLevel::Section);
        assert_eq!(outline[0].location.line, 3);
        assert_eq!(outline[1].level, OutlineLevel::Subsection);
        assert!(OutlineLevel::Section < OutlineLevel::Subsection);
    }

    #[tokio::test]
    async fn labels_are_project_wide_filtered_by_prefix_and_sorted() {
        let index = project().await;
        let all = index.query_labels("").await.unwrap();
        let names: Vec<&str> = all.iter().map(|l| l.label.as_str()).collect();
        assert_eq!(names, ["sec:intro", "sec:methode"]);
        assert_eq!(index.query_labels("sec:m").await.unwrap().len(), 1);
        assert_eq!(index.query_labels("fig:").await.unwrap(), Vec::new());
    }

    #[tokio::test]
    async fn references_are_found_across_files_and_split_citations() {
        let index = project().await;
        let refs = index.query_refs("sec:intro").await.unwrap();
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].kind, ReferenceKind::Ref);
        assert_eq!(refs[0].location.file, Path::new("chapitres/methode.tex"));

        let cites = index.query_refs("lamport94").await.unwrap();
        assert_eq!(cites.len(), 1);
        assert_eq!(cites[0].kind, ReferenceKind::Cite);
    }

    #[tokio::test]
    async fn includes_expose_the_project_tree() {
        let index = project().await;
        let includes = index.query_includes(Path::new("main.tex")).await.unwrap();
        assert_eq!(includes.len(), 1);
        assert_eq!(includes[0].target, "chapitres/methode");
        assert_eq!(includes[0].kind, IncludeKind::Input);
    }

    #[tokio::test]
    async fn reindexing_replaces_and_forgetting_removes() {
        let index = project().await;
        index
            .index(Path::new("chapitres/methode.tex"), "Plus rien.\n")
            .await
            .unwrap();
        assert_eq!(index.query_refs("sec:intro").await.unwrap(), Vec::new());

        index.forget(Path::new("main.tex")).await.unwrap();
        assert!(matches!(
            index.query_outline(Path::new("main.tex")).await,
            Err(IndexError::NotIndexed(_))
        ));
    }

    #[tokio::test]
    async fn querying_an_unknown_file_is_an_error() {
        let index = InMemoryIndex::new();
        assert!(matches!(
            index.query_includes(Path::new("absent.tex")).await,
            Err(IndexError::NotIndexed(_))
        ));
    }
}
