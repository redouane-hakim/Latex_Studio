//! Implémentations factices, pour tester sans moteur LaTeX.
//!
//! Disponibles dans les tests de cette crate et, via la feature `mock`, dans
//! ceux des autres crates.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use async_trait::async_trait;
use latexed_core::{event_channel, Diagnostic, EventStream, SourceLocation};
use tokio::sync::Mutex;

use crate::compiler::{CompileError, CompileOutput, CompileRequest, Compiler, JobId, WatchEvent};
use crate::hook::{BuildHook, HookContext, HookError, HookOutcome, HookStage};
use crate::pdf::{ImageFormat, PdfError, PdfRenderer, RenderOptions, RenderedImage};
use crate::profile::{BuildProfile, BuildSettings, Engine};

/// Comportement programmé d'un [`MockCompiler`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MockBehavior {
    /// La compilation réussit et produit un PDF.
    Succeed,
    /// LaTeX signale une erreur à la ligne 42 du fichier maître.
    LatexError,
    /// Le délai maximal est dépassé.
    TimeOut,
}

/// Compilateur factice : ne lance aucun processus.
#[derive(Debug)]
pub struct MockCompiler {
    behavior: MockBehavior,
    cancelled: Mutex<HashSet<JobId>>,
}

impl MockCompiler {
    /// Crée un compilateur au comportement donné.
    #[must_use]
    pub fn new(behavior: MockBehavior) -> Self {
        Self {
            behavior,
            cancelled: Mutex::new(HashSet::new()),
        }
    }
}

#[async_trait]
impl Compiler for MockCompiler {
    fn id(&self) -> &'static str {
        "mock"
    }

    async fn version(&self) -> Result<String, CompileError> {
        Ok("mock 0.0.0".to_owned())
    }

    async fn compile(&self, request: CompileRequest) -> Result<CompileOutput, CompileError> {
        if self.cancelled.lock().await.contains(&request.job) {
            return Err(CompileError::Cancelled(request.job));
        }
        let stem = request
            .main_file
            .file_stem()
            .ok_or_else(|| CompileError::InvalidRequest("fichier maître sans nom".to_owned()))?;
        let pdf = request
            .output_dir
            .join(format!("{}.pdf", stem.to_string_lossy()));

        match self.behavior {
            MockBehavior::Succeed => Ok(CompileOutput {
                job: request.job,
                pdf: Some(pdf),
                log: "This is MockTeX.\nOutput written.".to_owned(),
                diagnostics: Vec::new(),
                duration: Duration::from_millis(10),
            }),
            MockBehavior::LatexError => Ok(CompileOutput {
                job: request.job,
                pdf: None,
                log: "! Undefined control sequence.".to_owned(),
                diagnostics: vec![Diagnostic::error("Undefined control sequence.")
                    .at(SourceLocation::new(request.main_file.clone(), 42))],
                duration: Duration::from_millis(10),
            }),
            MockBehavior::TimeOut => Err(CompileError::Timeout {
                after: request.settings.timeout,
            }),
        }
    }

    async fn watch(
        &self,
        request: CompileRequest,
    ) -> Result<EventStream<WatchEvent>, CompileError> {
        let (sender, stream) = event_channel(4);
        let event = match self.compile(request).await {
            Ok(output) => WatchEvent::Compiled(output),
            Err(error) => WatchEvent::Failed {
                message: error.to_string(),
            },
        };
        // Le flux vient d'être créé et sa capacité est de 4 : l'envoi ne peut pas échouer.
        let _ = sender.send(event).await;
        Ok(stream)
    }

    async fn cancel(&self, job: JobId) -> Result<(), CompileError> {
        self.cancelled.lock().await.insert(job);
        Ok(())
    }
}

/// Profil factice à réglages fixes.
#[derive(Debug, Clone)]
pub struct MockProfile {
    id: String,
    name: String,
    engine: Engine,
}

impl MockProfile {
    /// Crée un profil.
    #[must_use]
    pub fn new(id: &str, name: &str, engine: Engine) -> Self {
        Self {
            id: id.to_owned(),
            name: name.to_owned(),
            engine,
        }
    }
}

impl BuildProfile for MockProfile {
    fn id(&self) -> &str {
        &self.id
    }

    fn display_name(&self) -> &str {
        &self.name
    }

    fn settings(&self) -> BuildSettings {
        BuildSettings::new(self.engine)
    }
}

/// Crochet factice : renvoie une décision programmée et compte ses exécutions.
#[derive(Debug)]
pub struct MockHook {
    id: String,
    stage: HookStage,
    outcome: HookOutcome,
    runs: Mutex<u32>,
}

impl MockHook {
    /// Crée un crochet qui renverra toujours `outcome`.
    #[must_use]
    pub fn new(id: &str, stage: HookStage, outcome: HookOutcome) -> Self {
        Self {
            id: id.to_owned(),
            stage,
            outcome,
            runs: Mutex::new(0),
        }
    }

    /// Nombre de fois où le crochet a été exécuté.
    pub async fn run_count(&self) -> u32 {
        *self.runs.lock().await
    }
}

#[async_trait]
impl BuildHook for MockHook {
    fn id(&self) -> &str {
        &self.id
    }

    fn stage(&self) -> HookStage {
        self.stage
    }

    async fn run(&self, context: &HookContext) -> Result<HookOutcome, HookError> {
        if context.stage != self.stage {
            return Err(HookError::NotPermitted(format!(
                "le crochet {} ne s'exécute pas à l'étape {:?}",
                self.id, context.stage
            )));
        }
        *self.runs.lock().await += 1;
        Ok(self.outcome.clone())
    }
}

/// Moteur de rendu factice : un document de `pages` pages, images de 8 × 8 pixels au plus.
#[derive(Debug, Clone, Copy)]
pub struct MockPdfRenderer {
    pages: u32,
}

impl MockPdfRenderer {
    /// Crée un rendu pour un document de `pages` pages.
    #[must_use]
    pub fn new(pages: u32) -> Self {
        Self { pages }
    }

    fn check_page(self, page: u32) -> Result<(), PdfError> {
        if page < self.pages {
            Ok(())
        } else {
            Err(PdfError::PageOutOfRange {
                page,
                count: self.pages,
            })
        }
    }
}

#[async_trait]
impl PdfRenderer for MockPdfRenderer {
    fn id(&self) -> &'static str {
        "mock"
    }

    async fn page_count(&self, _pdf: &Path) -> Result<u32, PdfError> {
        Ok(self.pages)
    }

    async fn render_page(
        &self,
        _pdf: &Path,
        page: u32,
        options: RenderOptions,
    ) -> Result<RenderedImage, PdfError> {
        self.check_page(page)?;
        Ok(RenderedImage {
            width: 8,
            height: 8,
            format: options.format,
            data: vec![0; 8],
        })
    }

    async fn render_thumbnail(
        &self,
        _pdf: &Path,
        page: u32,
        max_edge: u32,
    ) -> Result<RenderedImage, PdfError> {
        self.check_page(page)?;
        let edge = max_edge.min(8);
        Ok(RenderedImage {
            width: edge,
            height: edge,
            format: ImageFormat::Webp,
            data: vec![0; 4],
        })
    }
}

/// Requête de compilation d'exemple, pour les tests.
#[must_use]
pub fn sample_request(job: u64) -> CompileRequest {
    CompileRequest {
        job: JobId(job),
        main_file: PathBuf::from("main.tex"),
        output_dir: PathBuf::from("build"),
        settings: BuildSettings::new(Engine::Tectonic),
    }
}
