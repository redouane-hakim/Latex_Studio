//! Requête de complétion au serveur texlab local via JSON-RPC sur stdio.
use crate::service::CompileService;
use serde_json::{json, Value};
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tauri::State;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, ChildStdout, Command},
};

async fn send(stdin: &mut ChildStdin, msg: Value) -> Result<(), String> {
    let body = msg.to_string();
    stdin
        .write_all(format!("Content-Length: {}\r\n\r\n{body}", body.len()).as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    stdin.flush().await.map_err(|e| e.to_string())
}
async fn response(
    reader: &mut BufReader<ChildStdout>,
    stdin: &mut ChildStdin,
    id: u8,
) -> Result<Value, String> {
    loop {
        let mut length = None;
        let mut total = 0;
        loop {
            let mut line = String::new();
            let count = reader
                .read_line(&mut line)
                .await
                .map_err(|e| e.to_string())?;
            if count == 0 {
                return Err("Serveur LSP arrêté".into());
            }
            total += count;
            if total > 8192 {
                return Err("En-tête LSP invalide".into());
            }
            if line.trim().is_empty() {
                break;
            }
            if let Some((key, val)) = line.split_once(':') {
                if key.eq_ignore_ascii_case("Content-Length") {
                    length = val.trim().parse::<usize>().ok();
                }
            }
        }
        let len = length
            .filter(|n| *n <= 8 * 1024 * 1024)
            .ok_or("Réponse LSP trop volumineuse")?;
        let mut data = vec![0; len];
        reader
            .read_exact(&mut data)
            .await
            .map_err(|e| e.to_string())?;
        let msg: Value = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
        if msg.get("method").is_some() {
            if let Some(server_id) = msg.get("id") {
                send(stdin, json!({"jsonrpc":"2.0","id":server_id,"result":null})).await?;
            }
        } else if msg["id"] == id {
            if let Some(err) = msg.get("error") {
                return Err(err.to_string());
            }
            return Ok(msg["result"].clone());
        }
    }
}
async fn complete(
    root: PathBuf,
    name: String,
    text: String,
    line: u32,
    character: u32,
) -> Result<Vec<String>, String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let path = crate::editor::resolve(&root, &name)?;
    let uri = tauri::Url::from_file_path(path).map_err(|()| "Chemin invalide")?;
    let root_uri = tauri::Url::from_directory_path(&root).map_err(|()| "Dossier invalide")?;
    let mut child = Command::new("texlab")
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("texlab : {e}"))?;
    let mut stdin = child.stdin.take().ok_or("stdin LSP absent")?;
    let mut reader = BufReader::new(child.stdout.take().ok_or("stdout LSP absent")?);
    send(&mut stdin,json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"processId":std::process::id(),"rootUri":root_uri.as_str(),"capabilities":{}}})).await?;
    response(&mut reader, &mut stdin, 1).await?;
    send(
        &mut stdin,
        json!({"jsonrpc":"2.0","method":"initialized","params":{}}),
    )
    .await?;
    send(&mut stdin,json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":uri.as_str(),"languageId":"latex","version":1,"text":text}}})).await?;
    send(&mut stdin,json!({"jsonrpc":"2.0","id":2,"method":"textDocument/completion","params":{"textDocument":{"uri":uri.as_str()},"position":{"line":line,"character":character}}})).await?;
    let result = response(&mut reader, &mut stdin, 2).await?;
    let items = result.as_array().or_else(|| result["items"].as_array());
    Ok(items
        .into_iter()
        .flatten()
        .filter_map(|item| item["label"].as_str().map(str::to_owned))
        .take(40)
        .collect())
}
#[tauri::command]
pub(crate) async fn completions(
    service: State<'_, Arc<CompileService>>,
    name: String,
    text: String,
    line: u32,
    character: u32,
) -> Result<Vec<String>, String> {
    tokio::time::timeout(
        Duration::from_secs(10),
        complete(service.project_root().await?, name, text, line, character),
    )
    .await
    .map_err(|_| "Délai LSP dépassé")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn local_texlab_completes_project_label() {
        if std::env::var_os("LATEXED_TEST_TEXLAB").is_none() {
            return;
        }
        let project = tempfile::tempdir().unwrap();
        let text = "\\documentclass{article}\n\\begin{document}\n\\section{Test}\\label{sec:test}\n\\ref{sec:}\n\\end{document}".to_owned();
        std::fs::write(project.path().join("main.tex"), &text).unwrap();
        let labels = tokio::time::timeout(
            Duration::from_secs(15),
            complete(project.path().to_path_buf(), "main.tex".into(), text, 3, 9),
        )
        .await
        .unwrap()
        .unwrap();
        assert!(
            labels.iter().any(|label| label.contains("sec:test")),
            "{labels:?}"
        );
    }
}
