//! Exécution d'un processus externe, avec trois garanties :
//!
//! 1. un **délai maximal** : au-delà, le processus est tué ;
//! 2. une **annulation** immédiate, même demandée avant le démarrage ;
//! 3. une **sortie bornée** : un document qui inonde le journal ne peut pas
//!    saturer la mémoire (l'excédent est lu puis jeté).
//!
//! Le processus démarre avec un environnement **vide** augmenté de la seule liste
//! fournie par l'appelant, sans entrée standard.

use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

/// Temps laissé aux tâches de lecture pour se terminer après la mort du processus.
const DRAIN_GRACE: Duration = Duration::from_secs(2);

/// Description du processus à lancer.
#[derive(Debug, Clone)]
pub(crate) struct ProcessSpec {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub current_dir: PathBuf,
    pub env: Vec<(OsString, OsString)>,
    pub timeout: Duration,
    pub max_output_bytes: usize,
}

/// Comment le processus s'est terminé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ProcessEnd {
    /// Il s'est terminé de lui-même.
    Exited { success: bool },
    /// Le délai maximal a été dépassé : il a été tué.
    TimedOut,
    /// L'annulation a été demandée : il a été tué (ou jamais démarré).
    Cancelled,
}

/// Ce que le processus a produit.
#[derive(Debug)]
pub(crate) struct ProcessOutput {
    pub end: ProcessEnd,
    pub stdout: String,
    pub stderr: String,
    /// Vrai si une des sorties a dépassé `max_output_bytes`.
    pub truncated: bool,
}

/// Lance le processus et attend sa fin, son délai ou son annulation.
pub(crate) async fn run(
    spec: ProcessSpec,
    cancel: &CancellationToken,
) -> io::Result<ProcessOutput> {
    if cancel.is_cancelled() {
        return Ok(ProcessOutput {
            end: ProcessEnd::Cancelled,
            stdout: String::new(),
            stderr: String::new(),
            truncated: false,
        });
    }

    let mut command = Command::new(&spec.program);
    command
        .args(&spec.args)
        .current_dir(&spec.current_dir)
        .env_clear()
        .envs(spec.env.iter().map(|(name, value)| (name, value)))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Filet de sécurité : si cette fonction est abandonnée, le processus est tué.
        .kill_on_drop(true);

    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW, output stays on the pipes.
    let mut child = command.spawn()?;
    let cap = spec.max_output_bytes;
    let stdout_task = child
        .stdout
        .take()
        .map(|reader| tokio::spawn(read_capped(reader, cap)));
    let stderr_task = child
        .stderr
        .take()
        .map(|reader| tokio::spawn(read_capped(reader, cap)));

    let end = tokio::select! {
        status = child.wait() => ProcessEnd::Exited { success: status?.success() },
        () = tokio::time::sleep(spec.timeout) => {
            // Le processus a pu se terminer entre-temps : l'échec de `kill` est sans conséquence.
            let _ = child.kill().await;
            ProcessEnd::TimedOut
        }
        () = cancel.cancelled() => {
            let _ = child.kill().await;
            ProcessEnd::Cancelled
        }
    };

    let (stdout, stdout_truncated) = collect(stdout_task).await;
    let (stderr, stderr_truncated) = collect(stderr_task).await;
    Ok(ProcessOutput {
        end,
        stdout,
        stderr,
        truncated: stdout_truncated || stderr_truncated,
    })
}

/// Lit un flux en gardant au plus `cap` octets ; l'excédent est lu puis jeté pour
/// ne jamais bloquer le processus qui écrit.
async fn read_capped<R: AsyncRead + Unpin>(mut reader: R, cap: usize) -> (Vec<u8>, bool) {
    let mut kept = Vec::new();
    let mut truncated = false;
    let mut chunk = [0_u8; 8192];
    loop {
        match reader.read(&mut chunk).await {
            Ok(0) | Err(_) => break,
            Ok(read) => {
                let room = cap.saturating_sub(kept.len());
                let take = read.min(room);
                kept.extend_from_slice(&chunk[..take]);
                if read > take {
                    truncated = true;
                }
            }
        }
    }
    (kept, truncated)
}

/// Récupère le résultat d'une tâche de lecture, sans attendre indéfiniment si un
/// processus petit-enfant garde le tube ouvert.
async fn collect(task: Option<JoinHandle<(Vec<u8>, bool)>>) -> (String, bool) {
    let Some(mut task) = task else {
        return (String::new(), false);
    };
    match tokio::time::timeout(DRAIN_GRACE, &mut task).await {
        Ok(Ok((bytes, truncated))) => (String::from_utf8_lossy(&bytes).into_owned(), truncated),
        Ok(Err(_)) => (String::new(), false),
        Err(_) => {
            task.abort();
            (String::new(), false)
        }
    }
}
