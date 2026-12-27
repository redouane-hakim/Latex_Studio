//! Logique de la compilation côté application, **sans dépendance à Tauri** : elle
//! se teste avec un compilateur factice.
//!
//! Règles de sécurité :
//! - l'interface n'envoie **jamais de chemin** : elle ne peut compiler que le
//!   fichier que l'utilisateur a choisi dans le sélecteur natif ;
//! - le PDF lu doit se trouver dans le dossier de build de l'application ;
//! - une seule compilation à la fois ;
//! - le dossier de build est vidé avant chaque compilation.

use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Arc;

use latexed_build::{BuildSettings, CompileError, CompileRequest, Compiler, Engine, JobId};
use latexed_core::Diagnostic;
use serde::Serialize;
use tokio::sync::Mutex;

/// Taille maximale d'un PDF transmis à l'interface (256 Mio).
pub const MAX_PDF_BYTES: u64 = 256 * 1024 * 1024;

/// Erreur renvoyée à l'interface : un **code stable** (traduit côté interface)
/// et un message de secours en français.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct CommandError {
    /// Code stable : `no_source`, `busy`, `timeout`, `cancelled`, `engine_unavailable`…
    pub code: &'static str,
    /// Message lisible, utilisé si l'interface ne connaît pas le code.
    pub message: String,
}

impl CommandError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    /// Erreur interne inattendue.
    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("internal", message)
    }
}

impl From<CompileError> for CommandError {
    fn from(error: CompileError) -> Self {
        let code = match &error {
            CompileError::Cancelled(_) => "cancelled",
            CompileError::Timeout { .. } => "timeout",
            CompileError::EngineUnavailable(_) => "engine_unavailable",
            CompileError::InvalidRequest(_) => "invalid_request",
            CompileError::Unsupported(_) => "unsupported",
            CompileError::Io(_) => "io",
        };
        Self::new(code, error.to_string())
    }
}

/// Fichier source choisi par l'utilisateur (seul le nom est exposé).
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SourceFile {
    /// Nom du fichier, sans dossier.
    pub name: String,
}

/// Résultat d'une compilation, tel que l'interface le reçoit.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    /// Identifiant de la tâche.
    pub job: u64,
    /// Vrai si un PDF a été produit sans erreur.
    pub success: bool,
    /// Vrai si un PDF est disponible via `read_pdf`.
    pub has_pdf: bool,
    /// Durée en millisecondes.
    pub duration_ms: u64,
    /// Erreurs et avertissements.
    pub diagnostics: Vec<Diagnostic>,
    /// Journal brut du moteur.
    pub log: String,
}

/// État du moteur de compilation.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct EngineStatus {
    /// Vrai si le moteur répond.
    pub available: bool,
    /// Version du moteur, si disponible.
    pub version: Option<String>,
    /// Raison de l'indisponibilité, sinon.
    pub message: Option<String>,
}

#[derive(Debug, Default)]
struct State {
    root: Option<PathBuf>,
    source: Option<PathBuf>,
    running: Option<JobId>,
    last_pdf: Option<(JobId, PathBuf)>,
}

/// Preview is deliberately separate from the main document's source, job and PDF.
#[derive(Debug, Serialize)]
pub(crate) struct WorkshopPreview {
    pub pdf: Option<Vec<u8>>,
    pub log: String,
    pub success: bool,
}

static WORKSHOP_JOB: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1 << 62);

/// Service de compilation.
pub struct CompileService {
    compiler: Arc<dyn Compiler>,
    build_dir: PathBuf,
    state: Mutex<State>,
}

impl CompileService {
    /// Crée le service. `build_dir` doit être un dossier **réservé à l'application** :
    /// il est vidé avant chaque compilation.
    #[must_use]
    pub fn new(compiler: Arc<dyn Compiler>, build_dir: PathBuf) -> Self {
        Self {
            compiler,
            build_dir,
            state: Mutex::new(State::default()),
        }
    }

    /// Retient le fichier choisi par l'utilisateur.
    pub async fn select_source(&self, path: PathBuf) -> Result<SourceFile, CommandError> {
        let root = path.parent().map(PathBuf::from).unwrap_or_default();
        self.select_in_root(path, root).await
    }

    pub(crate) async fn select_in_root(
        &self,
        path: PathBuf,
        root: PathBuf,
    ) -> Result<SourceFile, CommandError> {
        let is_tex = path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("tex"));
        let is_file = tokio::fs::metadata(&path)
            .await
            .is_ok_and(|metadata| metadata.is_file());
        if !path.is_absolute() || !is_tex || !is_file {
            return Err(CommandError::new(
                "invalid_request",
                "le fichier choisi doit être un fichier .tex existant",
            ));
        }
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let mut state = self.state.lock().await;
        if state.running.is_some() {
            return Err(CommandError::new("busy", "Compilation en cours"));
        }
        state.source = Some(path);
        state.root = Some(root);
        state.last_pdf = None;
        Ok(SourceFile { name })
    }

    /// Répertoire autorisé par la sélection native du document principal.
    pub async fn selected_file(&self) -> Result<PathBuf, String> {
        self.state
            .lock()
            .await
            .source
            .clone()
            .ok_or_else(|| "Choisissez le document principal".into())
    }

    pub async fn project_root(&self) -> Result<PathBuf, String> {
        self.state
            .lock()
            .await
            .root
            .clone()
            .ok_or_else(|| "Choisissez le document principal".into())
    }

    /// Compile le fichier choisi.
    #[cfg(test)]
    pub async fn compile(&self, job: u64) -> Result<CompileResult, CommandError> {
        self.compile_mode(job, false).await
    }

    /// Autorise le téléchargement uniquement sur demande explicite.
    pub async fn compile_mode(
        &self,
        job: u64,
        download: bool,
    ) -> Result<CompileResult, CommandError> {
        let source = {
            let mut state = self.state.lock().await;
            let source = state.source.clone().ok_or_else(|| {
                CommandError::new("no_source", "aucun fichier .tex n'a été choisi")
            })?;
            if state.running.is_some() {
                return Err(CommandError::new(
                    "busy",
                    "une compilation est déjà en cours",
                ));
            }
            state.running = Some(JobId(job));
            source
        };

        let outcome = self.run(source, JobId(job), download).await;

        let mut state = self.state.lock().await;
        state.running = None;
        match outcome {
            Ok((result, pdf)) => {
                state.last_pdf = pdf.map(|path| (JobId(job), path));
                Ok(result)
            }
            Err(error) => Err(error),
        }
    }

    async fn run(
        &self,
        source: PathBuf,
        job: JobId,
        download: bool,
    ) -> Result<(CompileResult, Option<PathBuf>), CommandError> {
        self.reset_build_dir().await?;
        let mut settings = BuildSettings::new(Engine::Tectonic);
        settings.args.push("--synctex".to_owned());
        if download {
            settings.timeout = std::time::Duration::from_secs(900);
        } else {
            settings.args.push("--only-cached".into());
        }
        let request = CompileRequest {
            job,
            main_file: source,
            output_dir: self.build_dir.clone(),
            settings,
        };
        let output = self.compiler.compile(request).await?;
        let success = output.succeeded();
        let result = CompileResult {
            job: job.0,
            success,
            has_pdf: output.pdf.is_some(),
            duration_ms: u64::try_from(output.duration.as_millis()).unwrap_or(u64::MAX),
            diagnostics: output.diagnostics,
            log: output.log,
        };
        Ok((result, output.pdf))
    }

    /// Vide le dossier de build.
    async fn reset_build_dir(&self) -> Result<(), CommandError> {
        // Garde-fou : ne jamais « vider » la racine d'un disque.
        if self.build_dir.parent().is_none() || !self.build_dir.is_absolute() {
            return Err(CommandError::internal("dossier de build invalide"));
        }
        match tokio::fs::remove_dir_all(&self.build_dir).await {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(CommandError::new("io", error.to_string())),
        }
        tokio::fs::create_dir_all(&self.build_dir)
            .await
            .map_err(|error| CommandError::new("io", error.to_string()))
    }

    pub(crate) async fn workshop_preview(
        &self,
        tex: String,
        download: bool,
    ) -> Result<WorkshopPreview, CommandError> {
        self.project_root().await.map_err(CommandError::internal)?;
        if tex.is_empty() || tex.len() > 512 * 1024 {
            return Err(CommandError::internal(
                "Source d’aperçu invalide ou trop volumineuse",
            ));
        }
        let dir = tempfile::tempdir().map_err(|e| CommandError::internal(e.to_string()))?;
        let source = dir.path().join("preview.tex");
        tokio::fs::write(&source, tex)
            .await
            .map_err(|e| CommandError::internal(e.to_string()))?;
        let mut settings = BuildSettings::new(Engine::Tectonic);
        if download {
            settings.timeout = std::time::Duration::from_secs(900);
        } else {
            settings.args.push("--only-cached".into());
        }
        let job = JobId(WORKSHOP_JOB.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        let output = self
            .compiler
            .compile(CompileRequest {
                job,
                main_file: source,
                output_dir: dir.path().to_owned(),
                settings,
            })
            .await?;
        let succeeded = output.succeeded();
        let pdf = if succeeded {
            if let Some(path) = output.pdf {
                let meta = tokio::fs::metadata(&path)
                    .await
                    .map_err(|e| CommandError::internal(e.to_string()))?;
                if !path.starts_with(dir.path()) || meta.len() == 0 || meta.len() > 16 * 1024 * 1024
                {
                    return Err(CommandError::internal("PDF d’aperçu invalide"));
                }
                Some(
                    tokio::fs::read(path)
                        .await
                        .map_err(|e| CommandError::internal(e.to_string()))?,
                )
            } else {
                None
            }
        } else {
            None
        };
        Ok(WorkshopPreview {
            success: pdf.is_some(),
            pdf,
            log: output.log,
        })
    }

    /// Annule une compilation.
    pub async fn cancel(&self, job: u64) -> Result<(), CommandError> {
        Ok(self.compiler.cancel(JobId(job)).await?)
    }

    /// Octets du dernier PDF produit par la tâche `job`.
    pub async fn read_pdf(&self, job: u64) -> Result<Vec<u8>, CommandError> {
        let path = {
            let state = self.state.lock().await;
            match &state.last_pdf {
                Some((id, path)) if id.0 == job => path.clone(),
                _ => return Err(CommandError::new("no_pdf", "aucun PDF pour cette tâche")),
            }
        };
        if !path.starts_with(&self.build_dir) {
            return Err(CommandError::internal(
                "le PDF est hors du dossier de build",
            ));
        }
        let metadata = tokio::fs::metadata(&path)
            .await
            .map_err(|error| CommandError::new("io", error.to_string()))?;
        if metadata.len() > MAX_PDF_BYTES {
            return Err(CommandError::new(
                "pdf_too_large",
                "le PDF est trop volumineux",
            ));
        }
        tokio::fs::read(&path)
            .await
            .map_err(|error| CommandError::new("io", error.to_string()))
    }

    /// Carte SyncTeX du dernier PDF.
    pub async fn synctex(&self, job: u64) -> Result<Vec<u8>, CommandError> {
        let state = self.state.lock().await;
        let (_, pdf) = state
            .last_pdf
            .as_ref()
            .filter(|(id, p)| id.0 == job && p.starts_with(&self.build_dir))
            .ok_or_else(|| CommandError::internal("PDF indisponible"))?;
        let path = pdf.with_extension("synctex.gz");
        if tokio::fs::metadata(&path)
            .await
            .map_err(|e| CommandError::internal(e.to_string()))?
            .len()
            > 16 * 1024 * 1024
        {
            return Err(CommandError::internal("Carte trop volumineuse"));
        }
        tokio::fs::read(path)
            .await
            .map_err(|e| CommandError::internal(e.to_string()))
    }

    /// État du moteur de compilation.
    pub async fn engine_status(&self) -> EngineStatus {
        match self.compiler.version().await {
            Ok(version) => EngineStatus {
                available: true,
                version: Some(version),
                message: None,
            },
            Err(error) => EngineStatus {
                available: false,
                version: None,
                message: Some(error.to_string()),
            },
        }
    }

    /// Dossier de build (utilisé par les tests).
    #[cfg(test)]
    #[must_use]
    pub fn build_dir(&self) -> &std::path::Path {
        &self.build_dir
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Arc;
    use std::time::Duration;

    use async_trait::async_trait;
    use latexed_build::mock::{MockBehavior, MockCompiler};
    use latexed_build::{CompileOutput, WatchEvent};
    use latexed_core::{EventStream, Severity};
    use tempfile::TempDir;
    use tokio::sync::Notify;

    use super::*;

    /// Durée raisonnable d'attente dans les tests.
    const TEST_WAIT: Duration = Duration::from_secs(5);

    struct Fixture {
        _dir: TempDir,
        source: PathBuf,
        service: Arc<CompileService>,
    }

    fn fixture_with(compiler: Arc<dyn Compiler>) -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("main.tex");
        std::fs::write(&source, "x").unwrap();
        let service = Arc::new(CompileService::new(compiler, dir.path().join("build")));
        Fixture {
            _dir: dir,
            source,
            service,
        }
    }

    fn fixture(behavior: MockBehavior) -> Fixture {
        fixture_with(Arc::new(MockCompiler::new(behavior)))
    }

    /// Compilateur qui attend qu'on le libère, et renvoie un PDF placé où l'on veut.
    struct Gated {
        started: Notify,
        release: Notify,
        pdf: PathBuf,
    }

    #[async_trait]
    impl Compiler for Gated {
        fn id(&self) -> &'static str {
            "gated"
        }
        async fn version(&self) -> Result<String, CompileError> {
            Ok("gated".to_owned())
        }
        async fn compile(&self, request: CompileRequest) -> Result<CompileOutput, CompileError> {
            self.started.notify_one();
            self.release.notified().await;
            Ok(CompileOutput {
                job: request.job,
                pdf: Some(self.pdf.clone()),
                log: String::new(),
                diagnostics: Vec::new(),
                duration: Duration::from_millis(1),
            })
        }
        async fn watch(&self, _r: CompileRequest) -> Result<EventStream<WatchEvent>, CompileError> {
            Err(CompileError::Unsupported("test".to_owned()))
        }
        async fn cancel(&self, _job: JobId) -> Result<(), CompileError> {
            Ok(())
        }
    }

    struct WritingCompiler(MockCompiler);
    #[async_trait]
    impl Compiler for WritingCompiler {
        fn id(&self) -> &'static str {
            "writing-mock"
        }
        async fn version(&self) -> Result<String, CompileError> {
            self.0.version().await
        }
        async fn compile(&self, request: CompileRequest) -> Result<CompileOutput, CompileError> {
            let output = self.0.compile(request).await?;
            // The basic mock deliberately returns a path but does not create a PDF.
            if let Some(path) = &output.pdf {
                std::fs::write(path, b"%PDF-1.4 workshop").unwrap();
            }
            Ok(output)
        }
        async fn watch(
            &self,
            request: CompileRequest,
        ) -> Result<EventStream<WatchEvent>, CompileError> {
            self.0.watch(request).await
        }
        async fn cancel(&self, job: JobId) -> Result<(), CompileError> {
            self.0.cancel(job).await
        }
    }

    #[tokio::test]
    async fn workshop_preview_preserves_main_file_and_pdf() {
        let f = fixture_with(Arc::new(WritingCompiler(MockCompiler::new(
            MockBehavior::Succeed,
        ))));
        f.service.select_source(f.source.clone()).await.unwrap();
        assert!(f.service.compile(1).await.unwrap().success);
        let before = f.service.read_pdf(1).await.unwrap();
        let preview = f
            .service
            .workshop_preview("isolated preview".to_owned(), false)
            .await
            .unwrap();
        assert!(preview.success);
        assert!(preview.pdf.is_some());
        assert_eq!(f.service.selected_file().await.unwrap(), f.source);
        assert_eq!(f.service.read_pdf(1).await.unwrap(), before);
        assert_eq!(std::fs::read_to_string(&f.source).unwrap(), "x");
        assert!(f
            .service
            .workshop_preview(String::new(), false)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn compiling_without_a_chosen_file_is_refused() {
        let f = fixture(MockBehavior::Succeed);
        assert_eq!(f.service.compile(1).await.unwrap_err().code, "no_source");
    }

    #[tokio::test]
    async fn only_existing_absolute_tex_files_can_be_chosen() {
        let f = fixture(MockBehavior::Succeed);
        let dir = f.source.parent().unwrap();
        std::fs::write(dir.join("notes.txt"), "x").unwrap();

        for bad in [
            dir.join("absent.tex"),
            dir.join("notes.txt"),
            PathBuf::from("relatif.tex"),
            dir.to_path_buf(),
        ] {
            assert_eq!(
                f.service.select_source(bad.clone()).await.unwrap_err().code,
                "invalid_request",
                "{} devrait être refusé",
                bad.display()
            );
        }
        let chosen = f.service.select_source(f.source.clone()).await.unwrap();
        assert_eq!(
            chosen,
            SourceFile {
                name: "main.tex".to_owned()
            }
        );
    }

    #[tokio::test]
    async fn nested_master_keeps_original_root() {
        let f = fixture(MockBehavior::Succeed);
        let root = f.source.parent().unwrap().to_owned();
        std::fs::create_dir(root.join("docs")).unwrap();
        let nested = root.join("docs/rapport.tex");
        std::fs::write(&nested, "test").unwrap();
        f.service
            .select_in_root(nested.clone(), root.clone())
            .await
            .unwrap();
        assert_eq!(f.service.project_root().await.unwrap(), root);
        assert_eq!(f.service.selected_file().await.unwrap(), nested);
    }

    #[tokio::test]
    async fn successful_compilation_exposes_the_pdf_bytes() {
        let f = fixture(MockBehavior::Succeed);
        f.service.select_source(f.source.clone()).await.unwrap();
        let result = f.service.compile(7).await.unwrap();
        assert!(result.success && result.has_pdf);
        assert_eq!(result.job, 7);

        // Le mock ne crée pas de fichier : on le dépose à l'endroit annoncé.
        std::fs::write(f.service.build_dir().join("main.pdf"), b"%PDF-1.4 test").unwrap();
        assert_eq!(f.service.read_pdf(7).await.unwrap(), b"%PDF-1.4 test");
    }

    #[tokio::test]
    async fn latex_errors_are_a_result_with_located_diagnostics() {
        let f = fixture(MockBehavior::LatexError);
        f.service.select_source(f.source.clone()).await.unwrap();
        let result = f.service.compile(1).await.unwrap();
        assert!(!result.success && !result.has_pdf);
        assert_eq!(result.diagnostics[0].severity, Severity::Error);
        assert_eq!(result.diagnostics[0].location.as_ref().unwrap().line, 42);
        assert_eq!(f.service.read_pdf(1).await.unwrap_err().code, "no_pdf");
    }

    #[tokio::test]
    async fn engine_failures_get_stable_error_codes() {
        let f = fixture(MockBehavior::TimeOut);
        f.service.select_source(f.source.clone()).await.unwrap();
        assert_eq!(f.service.compile(1).await.unwrap_err().code, "timeout");

        // Une annulation demandée avant la compilation est honorée.
        let f = fixture(MockBehavior::Succeed);
        f.service.select_source(f.source.clone()).await.unwrap();
        f.service.cancel(2).await.unwrap();
        assert_eq!(f.service.compile(2).await.unwrap_err().code, "cancelled");
    }

    #[tokio::test]
    async fn a_pdf_can_only_be_read_for_its_own_job() {
        let f = fixture(MockBehavior::Succeed);
        f.service.select_source(f.source.clone()).await.unwrap();
        f.service.compile(3).await.unwrap();
        std::fs::write(f.service.build_dir().join("main.pdf"), b"x").unwrap();
        assert_eq!(f.service.read_pdf(4).await.unwrap_err().code, "no_pdf");
        assert!(f.service.read_pdf(3).await.is_ok());
    }

    #[tokio::test]
    async fn the_build_directory_is_emptied_before_each_compilation() {
        let f = fixture(MockBehavior::Succeed);
        f.service.select_source(f.source.clone()).await.unwrap();
        std::fs::create_dir_all(f.service.build_dir()).unwrap();
        let stale = f.service.build_dir().join("ancien.pdf");
        std::fs::write(&stale, b"x").unwrap();
        f.service.compile(1).await.unwrap();
        assert!(!stale.exists());
    }

    #[tokio::test]
    async fn only_one_compilation_runs_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let build = dir.path().join("build");
        let gated = Arc::new(Gated {
            started: Notify::new(),
            release: Notify::new(),
            pdf: build.join("main.pdf"),
        });
        let source = dir.path().join("main.tex");
        std::fs::write(&source, "x").unwrap();
        let service = Arc::new(CompileService::new(gated.clone(), build));
        service.select_source(source).await.unwrap();

        let first = {
            let service = Arc::clone(&service);
            tokio::spawn(async move { service.compile(1).await })
        };
        tokio::time::timeout(TEST_WAIT, gated.started.notified())
            .await
            .unwrap();

        assert_eq!(service.compile(2).await.unwrap_err().code, "busy");

        gated.release.notify_one();
        assert!(first.await.unwrap().is_ok());
        // Une fois la première terminée, une nouvelle compilation est possible.
        gated.release.notify_one();
        assert!(service.compile(3).await.is_ok());
    }

    #[tokio::test]
    async fn a_pdf_outside_the_build_directory_is_never_read() {
        let dir = tempfile::tempdir().unwrap();
        let secret = dir.path().join("secret.pdf");
        std::fs::write(&secret, b"secret").unwrap();
        let gated = Arc::new(Gated {
            started: Notify::new(),
            release: Notify::new(),
            pdf: secret,
        });
        let source = dir.path().join("main.tex");
        std::fs::write(&source, "x").unwrap();
        let service = CompileService::new(gated.clone(), dir.path().join("build"));
        service.select_source(source).await.unwrap();

        gated.release.notify_one();
        service.compile(1).await.unwrap();
        assert_eq!(service.read_pdf(1).await.unwrap_err().code, "internal");
    }

    #[tokio::test]
    async fn the_root_directory_is_never_used_as_a_build_directory() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("main.tex");
        std::fs::write(&source, "x").unwrap();
        let service = CompileService::new(
            Arc::new(MockCompiler::new(MockBehavior::Succeed)),
            PathBuf::from("/"),
        );
        service.select_source(source).await.unwrap();
        assert_eq!(service.compile(1).await.unwrap_err().code, "internal");
    }

    #[tokio::test]
    async fn engine_status_reports_the_version() {
        let f = fixture(MockBehavior::Succeed);
        let status = f.service.engine_status().await;
        assert!(status.available);
        assert_eq!(status.version.as_deref(), Some("mock 0.0.0"));
    }
}
