//! # latexed-build
//!
//! Compilation LaTeX et rendu PDF : les **contrats** (traits), leurs mocks, et
//! l'implémentation [`TectonicCompiler`] (phase 2).
//!
//! | Trait | Rôle |
//! |:--|:--|
//! | [`Compiler`] | compiler, surveiller, annuler |
//! | [`BuildProfile`] | choisir un moteur et ses options |
//! | [`BuildHook`] | actions avant / après compilation |
//! | [`PdfRenderer`] | page de PDF → image |
//!
//! Règle d'architecture : le moteur tourne dans un **processus séparé**, avec un
//! délai maximal ; une erreur *LaTeX* est un résultat (`CompileOutput`), pas une
//! erreur Rust.

mod compiler;
mod hook;
mod output;
mod pdf;
mod process;
mod profile;
mod tectonic;

#[cfg(any(test, feature = "mock"))]
pub mod mock;

pub use compiler::{CompileError, CompileOutput, CompileRequest, Compiler, JobId, WatchEvent};
pub use hook::{BuildHook, HookContext, HookError, HookOutcome, HookStage};
pub use pdf::{ImageFormat, PdfError, PdfRenderer, RenderOptions, RenderedImage};
pub use profile::{BuildProfile, BuildSettings, Engine, DEFAULT_TIMEOUT};
pub use tectonic::{
    expected_pdf_path, TectonicCompiler, TectonicConfig, DEFAULT_MAX_OUTPUT_BYTES, EXECUTABLE_ENV,
};

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::mock::{
        sample_request, MockBehavior, MockCompiler, MockHook, MockPdfRenderer, MockProfile,
    };
    use super::*;

    #[tokio::test]
    async fn compile_succeeds_through_a_trait_object() {
        let compiler: Box<dyn Compiler> = Box::new(MockCompiler::new(MockBehavior::Succeed));
        let output = compiler.compile(sample_request(1)).await.unwrap();
        assert!(output.succeeded());
        assert_eq!(output.pdf, Some(PathBuf::from("build/main.pdf")));
    }

    #[tokio::test]
    async fn latex_error_is_a_result_with_a_clickable_location() {
        let compiler = MockCompiler::new(MockBehavior::LatexError);
        let output = compiler.compile(sample_request(2)).await.unwrap();
        assert!(!output.succeeded());
        assert_eq!(output.pdf, None);
        let location = output.diagnostics[0].location.clone().unwrap();
        assert_eq!(location.file, PathBuf::from("main.tex"));
        assert_eq!(location.line, 42);
    }

    #[tokio::test]
    async fn timeout_reports_the_allowed_delay() {
        let compiler = MockCompiler::new(MockBehavior::TimeOut);
        let error = compiler.compile(sample_request(3)).await.unwrap_err();
        assert!(matches!(error, CompileError::Timeout { after } if after == DEFAULT_TIMEOUT));
    }

    #[tokio::test]
    async fn cancelling_before_compile_cancels_the_job() {
        let compiler = MockCompiler::new(MockBehavior::Succeed);
        compiler.cancel(JobId(4)).await.unwrap();
        let error = compiler.compile(sample_request(4)).await.unwrap_err();
        assert!(matches!(error, CompileError::Cancelled(JobId(4))));
        // Une autre tâche n'est pas affectée.
        assert!(compiler.compile(sample_request(5)).await.is_ok());
    }

    #[tokio::test]
    async fn invalid_request_is_rejected() {
        let compiler = MockCompiler::new(MockBehavior::Succeed);
        let mut request = sample_request(6);
        request.main_file = PathBuf::from("/");
        let error = compiler.compile(request).await.unwrap_err();
        assert!(matches!(error, CompileError::InvalidRequest(_)));
    }

    #[tokio::test]
    async fn watch_emits_a_compiled_event() {
        let compiler = MockCompiler::new(MockBehavior::Succeed);
        let mut stream = compiler.watch(sample_request(7)).await.unwrap();
        match stream.recv().await {
            Some(WatchEvent::Compiled(output)) => assert_eq!(output.job, JobId(7)),
            other => panic!("événement inattendu : {other:?}"),
        }
    }

    #[tokio::test]
    async fn watch_reports_engine_failures_as_events() {
        let compiler = MockCompiler::new(MockBehavior::TimeOut);
        let mut stream = compiler.watch(sample_request(8)).await.unwrap();
        assert!(matches!(
            stream.recv().await,
            Some(WatchEvent::Failed { .. })
        ));
    }

    #[test]
    fn profile_never_enables_shell_escape_and_has_a_timeout() {
        let profile: Box<dyn BuildProfile> = Box::new(MockProfile::new(
            "xelatex-arabic",
            "XeLaTeX arabe",
            Engine::XeLatex,
        ));
        let settings = profile.settings();
        assert_eq!(settings.engine, Engine::XeLatex);
        assert_eq!(settings.timeout, DEFAULT_TIMEOUT);
        assert_eq!(settings.args, Vec::<String>::new());
        assert_eq!(profile.display_name(), "XeLaTeX arabe");
    }

    #[tokio::test]
    async fn hook_runs_at_its_stage_and_can_abort() {
        let hook: Box<dyn BuildHook> = Box::new(MockHook::new(
            "check-bib",
            HookStage::Before,
            HookOutcome::Abort {
                reason: "bibliographie manquante".to_owned(),
            },
        ));
        let context = HookContext {
            stage: HookStage::Before,
            project_root: PathBuf::from("."),
            output: None,
        };
        assert_eq!(
            hook.run(&context).await.unwrap(),
            HookOutcome::Abort {
                reason: "bibliographie manquante".to_owned()
            }
        );
    }

    #[tokio::test]
    async fn hook_refuses_the_wrong_stage_and_counts_runs() {
        let hook = MockHook::new("copy-pdf", HookStage::After, HookOutcome::Continue);
        let wrong = HookContext {
            stage: HookStage::Before,
            project_root: PathBuf::from("."),
            output: None,
        };
        assert!(matches!(
            hook.run(&wrong).await,
            Err(HookError::NotPermitted(_))
        ));
        assert_eq!(hook.run_count().await, 0);

        let right = HookContext {
            stage: HookStage::After,
            ..wrong
        };
        assert_eq!(hook.run(&right).await.unwrap(), HookOutcome::Continue);
        assert_eq!(hook.run_count().await, 1);
    }

    #[tokio::test]
    async fn pdf_renderer_counts_pages_and_rejects_out_of_range() {
        let renderer: Box<dyn PdfRenderer> = Box::new(MockPdfRenderer::new(3));
        let pdf = Path::new("build/main.pdf");
        assert_eq!(renderer.page_count(pdf).await.unwrap(), 3);
        assert!(renderer
            .render_page(pdf, 2, RenderOptions::default())
            .await
            .is_ok());
        let error = renderer
            .render_page(pdf, 3, RenderOptions::default())
            .await
            .unwrap_err();
        assert!(matches!(
            error,
            PdfError::PageOutOfRange { page: 3, count: 3 }
        ));
    }

    #[tokio::test]
    async fn thumbnail_respects_the_maximum_edge() {
        let renderer = MockPdfRenderer::new(1);
        let thumb = renderer
            .render_thumbnail(Path::new("a.pdf"), 0, 4)
            .await
            .unwrap();
        assert!(thumb.width <= 4 && thumb.height <= 4);
        assert_eq!(thumb.format, ImageFormat::Webp);
    }
}
