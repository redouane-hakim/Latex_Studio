import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

export async function complete(bin, project, input) {
  const uri = pathToFileURL(await project.file(input.name)).href;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [], {
      cwd: project.root,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let buffer = Buffer.alloc(0),
      done = false;
    const timer = setTimeout(
      () => finish(Error("Texlab ne répond pas.")),
      10000,
    );
    function finish(error, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(value);
    }
    function send(msg) {
      const b = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
      child.stdin.write("Content-Length: " + b.length + "\r\n\r\n");
      child.stdin.write(b);
    }
    child.on("error", (e) => finish(Error("Texlab : " + e.message)));
    child.stdin.on("error", (e) => finish(e));
    child.on("close", () => finish(Error("Session Texlab interrompue.")));
    child.stdout.on("data", (chunk) => {
      try {
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length > 8 * 1024 * 1024)
          throw Error("Réponse Texlab trop volumineuse.");
        while (buffer.length) {
          const sep = buffer.indexOf("\r\n\r\n");
          if (sep < 0) return;
          const m = /Content-Length:\s*(\d+)/i.exec(
            buffer.subarray(0, sep).toString(),
          );
          if (!m) throw Error("Réponse LSP invalide.");
          const end = sep + 4 + Number(m[1]);
          if (buffer.length < end) return;
          const r = JSON.parse(buffer.subarray(sep + 4, end));
          buffer = buffer.subarray(end);
          if (r.method) {
            if (r.id != null) send({ id: r.id, result: null });
            continue;
          }
          if (r.error) throw Error(r.error.message);
          if (r.id === 1) {
            send({ method: "initialized", params: {} });
            send({
              method: "textDocument/didOpen",
              params: {
                textDocument: {
                  uri,
                  languageId: "latex",
                  version: 1,
                  text: input.text,
                },
              },
            });
            send({
              id: 2,
              method: "textDocument/completion",
              params: {
                textDocument: { uri },
                position: { line: input.line, character: input.character },
              },
            });
          } else if (r.id === 2) {
            finish(
              null,
              (r.result?.items ?? r.result ?? [])
                .slice(0, 40)
                .map((i) => i.label),
            );
            return;
          }
        }
      } catch (e) {
        finish(e);
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: {
        processId: process.pid,
        rootUri: pathToFileURL(project.root).href,
        capabilities: {},
      },
    });
  });
}
