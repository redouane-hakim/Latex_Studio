//! [`TectonicCompiler`] : compile avec le binaire `tectonic`, lancé comme
//! **processus séparé** (jamais dans le processus de l'application).
//!
//! Garanties :
//! - mode `--untrusted` toujours actif : aucune exécution de commande externe ;
//! - délai maximal et annulation : le processus est tué (voir `process`) ;
//! - environnement **vide** + liste blanche de variables ;
//! - arguments supplémentaires limités à une liste blanche ;
//! - sortie bornée (4 Mio par défaut).

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use latexed_core::{Diagnostic, EventStream, Severity};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use crate::compiler::{CompileError, CompileOutput, CompileRequest, Compiler, JobId, WatchEvent};
use crate::output::parse_tectonic_output;
use crate::process::{self, ProcessEnd, ProcessSpec};
use crate::profile::Engine;

/// Taille maximale conservée par flux de sortie (stdout, stderr).
pub const DEFAULT_MAX_OUTPUT_BYTES: usize = 4 * 1024 * 1024;

/// Délai accordé à `tectonic --version`.
const PROBE_TIMEOUT: Duration = Duration::from_secs(10);

/// Variable d'environnement qui désigne le binaire Tectonic.
pub const EXECUTABLE_ENV: &str = "LATEXED_TECTONIC";

/// Arguments supplémentaires acceptés dans `BuildSettings::args`.
/// Tout le reste est refusé : `-Z shell-escape`, `--outdir`, `--bundle`… ne doivent
/// jamais pouvoir être injectés par un profil ou un fichier de projet.
const ALLOWED_ARGS: [&str; 3] = ["--synctex", "--keep-intermediates", "--only-cached"];

/// Variables d'environnement transmises à Tectonic (comparées sans tenir compte de
/// la casse, car Windows écrit `Path`). Tout le reste est retiré.
const ALLOWED_ENV: [&str; 22] = [
    "PATH",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "XDG_CACHE_HOME",
    "XDG_DATA_HOME",
    "XDG_CONFIG_HOME",
    "TMPDIR",
    "TEMP",
    "TMP",
    "SYSTEMROOT",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "FONTCONFIG_PATH",
    "FONTCONFIG_FILE",
];

/// Réglages de [`TectonicCompiler`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TectonicConfig {
    /// Binaire à lancer (nom cherché dans le `PATH`, ou chemin complet).
    pub executable: PathBuf,
    /// Dossier de cache des paquets (variable `TECTONIC_CACHE_DIR`). Un cache
    /// local rend les compilations suivantes possibles hors-ligne.
    pub cache_dir: Option<PathBuf>,
    /// Configuration Fontconfig privée de l’installeur Windows.
    pub font_config: Option<PathBuf>,
    /// Taille maximale conservée par flux de sortie.
    pub max_output_bytes: usize,
}

impl TectonicConfig {
    /// Réglages pour un binaire donné.
    #[must_use]
    pub fn new(executable: impl Into<PathBuf>) -> Self {
        Self {
            executable: executable.into(),
            cache_dir: None,
            font_config: None,
            max_output_bytes: DEFAULT_MAX_OUTPUT_BYTES,
        }
    }

    /// Cherche le binaire : variable `LATEXED_TECTONIC`, sinon `tectonic` dans le `PATH`.
    #[must_use]
    pub fn discover() -> Self {
        let executable = std::env::var_os(EXECUTABLE_ENV)
            .map_or_else(|| PathBuf::from("tectonic"), PathBuf::from);
        Self::new(executable)
    }

    /// Fixe le dossier de cache.
    #[must_use]
    pub fn with_cache_dir(mut self, cache_dir: impl Into<PathBuf>) -> Self {
        self.cache_dir = Some(cache_dir.into());
        self
    }
}

/// Compilateur Tectonic.
#[derive(Debug)]
pub struct TectonicCompiler {
    config: TectonicConfig,
    jobs: Mutex<HashMap<JobId, CancellationToken>>,
}

impl TectonicCompiler {
    /// Crée un compilateur.
    #[must_use]
    pub fn new(config: TectonicConfig) -> Self {
        Self {
            config,
            jobs: Mutex::new(HashMap::new()),
        }
    }

    /// Lance `--version` et renvoie sa première ligne.
    async fn probe(&self) -> Result<String, CompileError> {
        let spec = ProcessSpec {
            program: self.config.executable.clone(),
            args: vec![OsString::from("--version")],
            current_dir: std::env::temp_dir(),
            env: self.environment(),
            timeout: PROBE_TIMEOUT,
            max_output_bytes: 4096,
        };
        let output = process::run(spec, &CancellationToken::new())
            .await
            .map_err(|error| self.spawn_error(&error))?;
        match output.end {
            ProcessEnd::Exited { success: true } => output
                .stdout
                .lines()
                .chain(output.stderr.lines())
                .map(str::trim)
                .find(|line| !line.is_empty())
                .map(str::to_owned)
                .ok_or_else(|| {
                    CompileError::EngineUnavailable("réponse vide à --version".to_owned())
                }),
            ProcessEnd::TimedOut => Err(CompileError::EngineUnavailable(
                "aucune réponse à --version".to_owned(),
            )),
            ProcessEnd::Exited { success: false } | ProcessEnd::Cancelled => Err(
                CompileError::EngineUnavailable("--version a échoué".to_owned()),
            ),
        }
    }

    fn environment(&self) -> Vec<(OsString, OsString)> {
        let mut env = filter_environment(std::env::vars_os());
        if let Some(file) = &self.config.font_config {
            env.push((
                OsString::from("FONTCONFIG_FILE"),
                file.as_os_str().to_owned(),
            ));
            if let Some(dir) = file.parent() {
                env.push((
                    OsString::from("FONTCONFIG_PATH"),
                    dir.as_os_str().to_owned(),
                ));
            }
        }
        if let Some(cache) = &self.config.cache_dir {
            env.push((
                OsString::from("TECTONIC_CACHE_DIR"),
                cache.clone().into_os_string(),
            ));
        }
        env
    }

    fn spawn_error(&self, error: &std::io::Error) -> CompileError {
        if error.kind() == std::io::ErrorKind::NotFound {
            CompileError::EngineUnavailable(format!(
                "binaire introuvable : {} (installez Tectonic ou définissez {EXECUTABLE_ENV})",
                self.config.executable.display()
            ))
        } else {
            CompileError::EngineUnavailable(format!(
                "impossible de lancer {} : {error}",
                self.config.executable.display()
            ))
        }
    }

    async fn execute(
        &self,
        request: &CompileRequest,
        token: &CancellationToken,
    ) -> Result<CompileOutput, CompileError> {
        let main_dir = request.main_file.parent().ok_or_else(|| {
            CompileError::InvalidRequest("fichier maître sans dossier".to_owned())
        })?;
        tokio::fs::create_dir_all(&request.output_dir).await?;

        let spec = ProcessSpec {
            program: self.config.executable.clone(),
            args: build_args(request),
            current_dir: main_dir.to_path_buf(),
            env: self.environment(),
            timeout: request.settings.timeout,
            max_output_bytes: self.config.max_output_bytes,
        };

        let started = Instant::now();
        let output = process::run(spec, token)
            .await
            .map_err(|error| self.spawn_error(&error))?;

        let success = match output.end {
            ProcessEnd::TimedOut => {
                return Err(CompileError::Timeout {
                    after: request.settings.timeout,
                });
            }
            ProcessEnd::Cancelled => return Err(CompileError::Cancelled(request.job)),
            ProcessEnd::Exited { success } => success,
        };

        let stem = request
            .main_file
            .file_stem()
            .ok_or_else(|| CompileError::InvalidRequest("fichier maître sans nom".to_owned()))?;
        let pdf_path = request
            .output_dir
            .join(format!("{}.pdf", stem.to_string_lossy()));
        let pdf_exists = tokio::fs::metadata(&pdf_path)
            .await
            .is_ok_and(|metadata| metadata.is_file());

        let mut diagnostics = parse_tectonic_output(&output.stderr, main_dir);
        diagnostics.extend(parse_tectonic_output(&output.stdout, main_dir));
        let has_error = diagnostics
            .iter()
            .any(|diagnostic| diagnostic.severity == Severity::Error);
        if !has_error {
            if !success {
                diagnostics.push(Diagnostic::error(
                    "Tectonic s'est arrêté avec une erreur (voir le journal).",
                ));
            } else if !pdf_exists {
                diagnostics.push(Diagnostic::error("La compilation n'a produit aucun PDF."));
            }
        }

        let mut log = format!("{}{}", output.stdout, output.stderr);
        if output.truncated {
            log.push_str("\n[journal tronqué]\n");
        }

        Ok(CompileOutput {
            job: request.job,
            pdf: (success && pdf_exists).then_some(pdf_path),
            log,
            diagnostics,
            duration: started.elapsed(),
        })
    }
}

/// Garde uniquement les variables autorisées.
fn filter_environment(
    vars: impl Iterator<Item = (OsString, OsString)>,
) -> Vec<(OsString, OsString)> {
    vars.filter(|(name, _)| {
        name.to_str().is_some_and(|n| {
            ALLOWED_ENV
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(n))
        })
    })
    .collect()
}

/// Refuse tout ce qui n'est pas explicitement permis.
fn validate(request: &CompileRequest) -> Result<(), CompileError> {
    let invalid = |reason: &str| Err(CompileError::InvalidRequest(reason.to_owned()));

    if request.settings.engine != Engine::Tectonic {
        return invalid("ce compilateur ne gère que le moteur Tectonic");
    }
    if request.settings.timeout.is_zero() {
        return invalid("le délai maximal doit être positif");
    }
    if let Some(forbidden) = request
        .settings
        .args
        .iter()
        .find(|arg| !ALLOWED_ARGS.contains(&arg.as_str()))
    {
        return Err(CompileError::InvalidRequest(format!(
            "argument non autorisé : {forbidden}"
        )));
    }
    if !request.main_file.is_absolute() || !request.output_dir.is_absolute() {
        return invalid(
            "les chemins du fichier maître et du dossier de sortie doivent être absolus",
        );
    }
    let is_tex = request
        .main_file
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("tex"));
    if !is_tex {
        return invalid("le fichier maître doit avoir l'extension .tex");
    }
    Ok(())
}

fn build_args(request: &CompileRequest) -> Vec<OsString> {
    let mut args: Vec<OsString> = ["-X", "compile", "--untrusted", "--keep-logs", "--outdir"]
        .into_iter()
        .map(OsString::from)
        .collect();
    args.push(request.output_dir.clone().into_os_string());
    args.extend(request.settings.args.iter().map(OsString::from));
    // The process already runs in the source folder. Prefix names beginning with '-'.
    let mut input = OsString::from("./");
    input.push(request.main_file.file_name().unwrap_or_default());
    args.push(input);
    args
}

#[async_trait]
impl Compiler for TectonicCompiler {
    fn id(&self) -> &'static str {
        "tectonic"
    }

    async fn version(&self) -> Result<String, CompileError> {
        self.probe().await
    }

    async fn compile(&self, request: CompileRequest) -> Result<CompileOutput, CompileError> {
        validate(&request)?;
        if !tokio::fs::metadata(&request.main_file)
            .await
            .is_ok_and(|metadata| metadata.is_file())
        {
            return Err(CompileError::InvalidRequest(format!(
                "fichier maître introuvable : {}",
                request.main_file.display()
            )));
        }

        let token = self
            .jobs
            .lock()
            .await
            .entry(request.job)
            .or_default()
            .clone();
        let result = self.execute(&request, &token).await;
        self.jobs.lock().await.remove(&request.job);
        result
    }

    async fn watch(
        &self,
        _request: CompileRequest,
    ) -> Result<EventStream<WatchEvent>, CompileError> {
        Err(CompileError::Unsupported(
            "la recompilation automatique n'est pas encore disponible".to_owned(),
        ))
    }

    async fn cancel(&self, job: JobId) -> Result<(), CompileError> {
        // `or_default` : annuler avant que `compile` ait enregistré la tâche reste valable.
        self.jobs.lock().await.entry(job).or_default().cancel();
        Ok(())
    }
}

/// Chemin d'un PDF produit pour un fichier maître donné (utilisé par les tests et l'appli).
#[must_use]
pub fn expected_pdf_path(output_dir: &Path, main_file: &Path) -> Option<PathBuf> {
    let stem = main_file.file_stem()?;
    Some(output_dir.join(format!("{}.pdf", stem.to_string_lossy())))
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, OnceLock};

    use latexed_core::Severity;
    use tempfile::TempDir;

    use super::*;
    use crate::profile::BuildSettings;

    // ── Outils de test ───────────────────────────────────────────────────────

    fn project(content: &str) -> (TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("main.tex");
        std::fs::write(&main, content).unwrap();
        let out = dir.path().join("out");
        (dir, main, out)
    }

    fn request(main: &Path, out: &Path, job: u64) -> CompileRequest {
        CompileRequest {
            job: JobId(job),
            main_file: main.to_path_buf(),
            output_dir: out.to_path_buf(),
            settings: BuildSettings::new(Engine::Tectonic),
        }
    }

    // ── Tests indépendants du système ────────────────────────────────────────

    #[test]
    fn environment_filter_keeps_only_the_allow_list() {
        let vars = [
            ("PATH", "/usr/bin"),
            ("Path", "C:\\Windows"),
            ("SECRET_TOKEN", "hunter2"),
            ("AWS_SECRET_ACCESS_KEY", "x"),
            ("HTTPS_PROXY", "http://proxy"),
        ]
        .map(|(k, v)| (OsString::from(k), OsString::from(v)));
        let kept: Vec<String> = filter_environment(vars.into_iter())
            .into_iter()
            .map(|(name, _)| name.to_string_lossy().into_owned())
            .collect();
        assert_eq!(kept, ["PATH", "Path", "HTTPS_PROXY"]);
    }

    #[test]
    fn arguments_always_start_with_untrusted_mode() {
        let (_dir, main, out) = project("x");
        let args: Vec<String> = build_args(&request(&main, &out, 1))
            .into_iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(&args[..4], ["-X", "compile", "--untrusted", "--keep-logs"]);
        assert_eq!(args.last().map(String::as_str), Some("./main.tex"));
    }

    #[test]
    fn validate_rejects_injected_arguments() {
        let (_dir, main, out) = project("x");
        for forbidden in [
            "-Z",
            "shell-escape",
            "--outdir=/etc",
            "--bundle",
            "-Zshell-escape",
        ] {
            let mut req = request(&main, &out, 1);
            req.settings.args = vec![forbidden.to_owned()];
            assert!(
                matches!(validate(&req), Err(CompileError::InvalidRequest(_))),
                "{forbidden} devrait être refusé"
            );
        }
        let mut allowed = request(&main, &out, 1);
        allowed.settings.args = vec!["--synctex".to_owned(), "--only-cached".to_owned()];
        assert!(validate(&allowed).is_ok());
    }

    #[test]
    fn validate_rejects_bad_requests() {
        let (_dir, main, out) = project("x");

        let mut relative = request(&main, &out, 1);
        relative.main_file = PathBuf::from("main.tex");
        assert!(validate(&relative).is_err());

        let mut not_tex = request(&main, &out, 1);
        not_tex.main_file = main.with_extension("txt");
        assert!(validate(&not_tex).is_err());

        let mut other_engine = request(&main, &out, 1);
        other_engine.settings.engine = Engine::XeLatex;
        assert!(validate(&other_engine).is_err());

        let mut no_timeout = request(&main, &out, 1);
        no_timeout.settings.timeout = Duration::ZERO;
        assert!(validate(&no_timeout).is_err());
    }

    #[test]
    fn expected_pdf_path_keeps_dots_in_the_name() {
        let pdf = expected_pdf_path(Path::new("/out"), Path::new("/p/a.b.tex")).unwrap();
        assert_eq!(pdf, PathBuf::from("/out/a.b.pdf"));
    }

    #[tokio::test]
    async fn missing_main_file_is_an_invalid_request() {
        let (dir, _main, out) = project("x");
        let compiler = TectonicCompiler::new(TectonicConfig::new("tectonic"));
        let missing = dir.path().join("absent.tex");
        let error = compiler
            .compile(request(&missing, &out, 1))
            .await
            .unwrap_err();
        assert!(matches!(error, CompileError::InvalidRequest(_)));
    }

    #[tokio::test]
    async fn missing_executable_is_reported_as_engine_unavailable() {
        let (_dir, main, out) = project("x");
        let compiler = TectonicCompiler::new(TectonicConfig::new("/nonexistent/tectonic-xyz"));
        let error = compiler.compile(request(&main, &out, 1)).await.unwrap_err();
        assert!(matches!(&error, CompileError::EngineUnavailable(m) if m.contains(EXECUTABLE_ENV)));
        assert!(matches!(
            compiler.version().await,
            Err(CompileError::EngineUnavailable(_))
        ));
    }

    #[tokio::test]
    async fn watch_is_not_available_yet() {
        let (_dir, main, out) = project("x");
        let compiler = TectonicCompiler::new(TectonicConfig::new("tectonic"));
        assert!(matches!(
            compiler.watch(request(&main, &out, 1)).await,
            Err(CompileError::Unsupported(_))
        ));
    }

    #[tokio::test]
    async fn cancelling_before_compile_never_starts_the_engine() {
        let (_dir, main, out) = project("x");
        // Le binaire n'existe pas : si le moteur était lancé, l'erreur serait EngineUnavailable.
        let compiler = TectonicCompiler::new(TectonicConfig::new("/nonexistent/tectonic-xyz"));
        compiler.cancel(JobId(5)).await.unwrap();
        let error = compiler.compile(request(&main, &out, 5)).await.unwrap_err();
        assert!(matches!(error, CompileError::Cancelled(JobId(5))));
    }

    // ── Tests avec un faux moteur (systèmes Unix) ────────────────────────────

    /// Faux Tectonic : se comporte selon un mot-clé présent dans le fichier compilé.
    #[cfg(unix)]
    const FAKE_ENGINE: &str = r#"#!/bin/sh
if [ "$1" = "--version" ]; then echo "tectonic 0.0.0-fake"; exit 0; fi
out=""; file=""
while [ $# -gt 0 ]; do
  case "$1" in
    --outdir) out="$2"; shift 2 ;;
    -X|compile|--untrusted|--keep-logs|--synctex|--keep-intermediates|--only-cached) shift ;;
    *) file="$1"; shift ;;
  esac
done
stem=$(basename "$file" .tex)
mkdir -p "$out"
if grep -q SLEEP "$file"; then echo $$ > "$out/pid"; exec sleep 30; fi
if grep -q FAIL "$file"; then
  echo "error: $file:42: Undefined control sequence" >&2
  echo "error: halted on potentially-recoverable error as specified" >&2
  exit 1
fi
if grep -q ENVDUMP "$file"; then env; fi
if grep -q FLOOD "$file"; then yes "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" | head -c 200000; fi
if grep -q NOPDF "$file"; then exit 0; fi
printf '%%PDF-1.4 fake\n' > "$out/$stem.pdf"
"#;

    #[cfg(unix)]
    fn fake_engine() -> &'static Path {
        use std::os::unix::fs::PermissionsExt;
        static PATH: OnceLock<PathBuf> = OnceLock::new();
        PATH.get_or_init(|| {
            let dir = tempfile::Builder::new()
                .prefix("latexed-fake-engine")
                .tempdir()
                .unwrap()
                .keep();
            let path = dir.join("tectonic");
            std::fs::write(&path, FAKE_ENGINE).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path
        })
    }

    #[cfg(unix)]
    fn fake_compiler() -> TectonicCompiler {
        TectonicCompiler::new(TectonicConfig::new(fake_engine()))
    }

    #[cfg(unix)]
    async fn wait_for_file(path: &Path) -> String {
        for _ in 0..250 {
            if let Ok(text) = tokio::fs::read_to_string(path).await {
                if !text.trim().is_empty() {
                    return text.trim().to_owned();
                }
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("fichier jamais apparu : {}", path.display());
    }

    #[cfg(unix)]
    async fn process_is_gone(pid: &str) -> bool {
        for _ in 0..100 {
            let alive = tokio::process::Command::new("kill")
                .args(["-0", pid])
                .stderr(std::process::Stdio::null())
                .status()
                .await
                .is_ok_and(|status| status.success());
            if !alive {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        false
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn probe_returns_the_first_line_of_version() {
        assert_eq!(
            fake_compiler().version().await.unwrap(),
            "tectonic 0.0.0-fake"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn successful_compilation_produces_a_pdf() {
        let (_dir, main, out) = project("Bonjour");
        let output = fake_compiler()
            .compile(request(&main, &out, 1))
            .await
            .unwrap();
        assert!(output.succeeded());
        assert_eq!(output.pdf, Some(out.join("main.pdf")));
        assert!(out.join("main.pdf").is_file());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn latex_error_becomes_a_located_diagnostic_without_pdf() {
        let (_dir, main, out) = project("FAIL");
        let output = fake_compiler()
            .compile(request(&main, &out, 2))
            .await
            .unwrap();
        assert!(!output.succeeded());
        assert_eq!(output.pdf, None);
        assert_eq!(output.diagnostics.len(), 1, "le message de fin est filtré");
        let location = output.diagnostics[0].location.clone().unwrap();
        assert_eq!(location.file, main);
        assert_eq!(location.line, 42);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn success_without_a_pdf_is_reported_as_an_error() {
        let (_dir, main, out) = project("NOPDF");
        let output = fake_compiler()
            .compile(request(&main, &out, 3))
            .await
            .unwrap();
        assert_eq!(output.pdf, None);
        assert_eq!(output.diagnostics[0].severity, Severity::Error);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn timeout_kills_the_engine() {
        let (_dir, main, out) = project("SLEEP");
        let mut req = request(&main, &out, 4);
        req.settings.timeout = Duration::from_millis(400);

        let started = Instant::now();
        let error = fake_compiler().compile(req).await.unwrap_err();
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "doit s'arrêter vite"
        );
        assert!(
            matches!(error, CompileError::Timeout { after } if after == Duration::from_millis(400))
        );

        let pid = wait_for_file(&out.join("pid")).await;
        assert!(
            process_is_gone(&pid).await,
            "le processus {pid} devrait être mort"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn cancelling_a_running_compilation_kills_the_engine() {
        let (_dir, main, out) = project("SLEEP");
        let compiler = Arc::new(fake_compiler());
        let task = {
            let compiler = Arc::clone(&compiler);
            let req = request(&main, &out, 9);
            tokio::spawn(async move { compiler.compile(req).await })
        };

        let pid = wait_for_file(&out.join("pid")).await;
        compiler.cancel(JobId(9)).await.unwrap();

        let result = task.await.unwrap();
        assert!(matches!(result, Err(CompileError::Cancelled(JobId(9)))));
        assert!(
            process_is_gone(&pid).await,
            "le processus {pid} devrait être mort"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_engine_receives_only_allow_listed_environment_variables() {
        let (_dir, main, out) = project("ENVDUMP");
        let output = fake_compiler()
            .compile(request(&main, &out, 6))
            .await
            .unwrap();
        // `sh` ajoute lui-même quelques variables internes.
        let shell_internals = ["PWD", "OLDPWD", "SHLVL", "_"];
        let unexpected: Vec<&str> = output
            .log
            .lines()
            .filter_map(|line| line.split_once('='))
            .map(|(name, _)| name)
            .filter(|name| {
                !shell_internals.contains(name)
                    && !ALLOWED_ENV.iter().any(|a| a.eq_ignore_ascii_case(name))
            })
            .collect();
        assert!(
            unexpected.is_empty(),
            "variables non prévues : {unexpected:?}"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_cache_directory_is_passed_to_the_engine() {
        let (_dir, main, out) = project("ENVDUMP");
        let config = TectonicConfig::new(fake_engine()).with_cache_dir("/tmp/latexed-cache-test");
        let output = TectonicCompiler::new(config)
            .compile(request(&main, &out, 7))
            .await
            .unwrap();
        assert!(output
            .log
            .contains("TECTONIC_CACHE_DIR=/tmp/latexed-cache-test"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn runaway_output_is_truncated() {
        let (_dir, main, out) = project("FLOOD");
        let mut config = TectonicConfig::new(fake_engine());
        config.max_output_bytes = 1000;
        let output = TectonicCompiler::new(config)
            .compile(request(&main, &out, 8))
            .await
            .unwrap();
        assert!(
            output.log.len() < 2000,
            "journal de {} octets",
            output.log.len()
        );
        assert!(output.log.contains("[journal tronqué]"));
    }

    // ── Test avec le VRAI Tectonic (ignoré sans la variable) ─────────────────

    /// Lancer avec `LATEXED_REAL_TECTONIC=/chemin/vers/tectonic cargo test -p latexed-build`.
    /// Sans réseau (bundle injoignable), la compilation doit échouer **proprement**.
    #[tokio::test]
    async fn real_tectonic_starts_and_never_hangs() {
        let Some(executable) = std::env::var_os("LATEXED_REAL_TECTONIC") else {
            return;
        };
        let (dir, main, out) =
            project("\\documentclass{article}\\begin{document}Bonjour\\end{document}\n");
        let config = TectonicConfig::new(executable).with_cache_dir(dir.path().join("cache"));
        let compiler = TectonicCompiler::new(config);

        let version = compiler.version().await.unwrap();
        assert!(
            version.to_lowercase().contains("tectonic"),
            "version : {version}"
        );

        let mut req = request(&main, &out, 1);
        req.settings.timeout = Duration::from_mins(1);
        let output = compiler.compile(req).await.unwrap();
        if output.succeeded() {
            assert!(out.join("main.pdf").is_file());
        } else {
            assert!(
                output
                    .diagnostics
                    .iter()
                    .any(|d| d.severity == Severity::Error),
                "échec sans diagnostic : {}",
                output.log
            );
        }
    }
}
