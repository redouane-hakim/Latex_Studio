//! Index en mémoire à l'analyse **volontairement naïve** (recherche de texte, une
//! commande par ligne au plus d'un même type). Il sert uniquement à tester les
//! consommateurs du trait ; la vraie analyse arrive avec tree-sitter en phase 4.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use latexed_core::SourceLocation;
use tokio::sync::Mutex;

use crate::index::ProjectIndex;
use crate::model::{
    IncludeEntry, IncludeKind, IndexError, IndexReport, LabelEntry, OutlineEntry, OutlineLevel,
    ReferenceEntry, ReferenceKind,
};

#[derive(Debug, Default, Clone)]
struct Document {
    outline: Vec<OutlineEntry>,
    labels: Vec<LabelEntry>,
    references: Vec<ReferenceEntry>,
    includes: Vec<IncludeEntry>,
}

/// Index factice : garde les résultats en mémoire.
#[derive(Debug, Default)]
pub struct InMemoryIndex {
    documents: Mutex<BTreeMap<PathBuf, Document>>,
}

impl InMemoryIndex {
    /// Crée un index vide.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }
}

/// Arguments des occurrences de `\commande{…}` dans une ligne.
fn arguments<'a>(line: &'a str, command: &str) -> Vec<&'a str> {
    let needle = format!("\\{command}{{");
    let mut found = Vec::new();
    let mut rest = line;
    while let Some(start) = rest.find(&needle) {
        let after = &rest[start + needle.len()..];
        let Some(end) = after.find('}') else { break };
        found.push(&after[..end]);
        rest = &after[end + 1..];
    }
    found
}

const LEVELS: [(&str, OutlineLevel); 6] = [
    ("part", OutlineLevel::Part),
    ("chapter", OutlineLevel::Chapter),
    ("section", OutlineLevel::Section),
    ("subsection", OutlineLevel::Subsection),
    ("subsubsection", OutlineLevel::Subsubsection),
    ("paragraph", OutlineLevel::Paragraph),
];

const REFERENCES: [(&str, ReferenceKind); 4] = [
    ("ref", ReferenceKind::Ref),
    ("eqref", ReferenceKind::Ref),
    ("cref", ReferenceKind::Ref),
    ("cite", ReferenceKind::Cite),
];

fn analyse(file: &Path, source: &str) -> Document {
    let mut document = Document::default();
    for (index, line) in source.lines().enumerate() {
        let number = u32::try_from(index + 1).unwrap_or(u32::MAX);
        let here = || SourceLocation::new(file, number);

        for (command, level) in LEVELS {
            for title in arguments(line, command) {
                document.outline.push(OutlineEntry {
                    level,
                    title: title.to_owned(),
                    location: here(),
                });
            }
        }
        for label in arguments(line, "label") {
            document.labels.push(LabelEntry {
                label: label.to_owned(),
                location: here(),
            });
        }
        for (command, kind) in REFERENCES {
            for argument in arguments(line, command) {
                for key in argument.split(',').map(str::trim).filter(|k| !k.is_empty()) {
                    document.references.push(ReferenceEntry {
                        key: key.to_owned(),
                        kind,
                        location: here(),
                    });
                }
            }
        }
        for (command, kind) in [
            ("input", IncludeKind::Input),
            ("include", IncludeKind::Include),
        ] {
            for target in arguments(line, command) {
                document.includes.push(IncludeEntry {
                    target: target.to_owned(),
                    kind,
                    location: here(),
                });
            }
        }
    }
    document
}

#[async_trait]
impl ProjectIndex for InMemoryIndex {
    async fn index(&self, file: &Path, source: &str) -> Result<IndexReport, IndexError> {
        let document = analyse(file, source);
        let report = IndexReport {
            file: file.to_path_buf(),
            outline: document.outline.len(),
            labels: document.labels.len(),
            references: document.references.len(),
            includes: document.includes.len(),
        };
        self.documents
            .lock()
            .await
            .insert(file.to_path_buf(), document);
        Ok(report)
    }

    async fn forget(&self, file: &Path) -> Result<(), IndexError> {
        self.documents.lock().await.remove(file);
        Ok(())
    }

    async fn query_outline(&self, file: &Path) -> Result<Vec<OutlineEntry>, IndexError> {
        self.documents
            .lock()
            .await
            .get(file)
            .map(|document| document.outline.clone())
            .ok_or_else(|| IndexError::NotIndexed(file.to_path_buf()))
    }

    async fn query_labels(&self, prefix: &str) -> Result<Vec<LabelEntry>, IndexError> {
        let documents = self.documents.lock().await;
        let mut labels: Vec<LabelEntry> = documents
            .values()
            .flat_map(|document| document.labels.iter())
            .filter(|entry| entry.label.starts_with(prefix))
            .cloned()
            .collect();
        labels.sort_by(|a, b| a.label.cmp(&b.label));
        Ok(labels)
    }

    async fn query_refs(&self, key: &str) -> Result<Vec<ReferenceEntry>, IndexError> {
        let documents = self.documents.lock().await;
        Ok(documents
            .values()
            .flat_map(|document| document.references.iter())
            .filter(|entry| entry.key == key)
            .cloned()
            .collect())
    }

    async fn query_includes(&self, file: &Path) -> Result<Vec<IncludeEntry>, IndexError> {
        self.documents
            .lock()
            .await
            .get(file)
            .map(|document| document.includes.clone())
            .ok_or_else(|| IndexError::NotIndexed(file.to_path_buf()))
    }
}
