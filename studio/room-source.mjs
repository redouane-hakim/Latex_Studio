// Serveur de rédaction simultanée pour un document choisi en ligne de commande.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import {
  readFile,
  stat,
  writeFile,
  rename,
  rm,
  realpath,
} from "node:fs/promises";
import { resolve, extname, sep } from "node:path";

import { WebSocketServer, WebSocket } from "ws";
import * as Y from "yjs";

export async function createRoom(sourcePath, dist, port = 0) {
  const file = await realpath(sourcePath);
  if (
    extname(file).toLowerCase() !== ".tex" ||
    (await stat(file)).size > 8 * 1024 * 1024
  )
    throw Error("Choisissez une source .tex de moins de 8 Mio.");

  await stat(resolve(dist, "index.html"));
  let saved = await readFile(file, "utf8"),
    failed = false;
  const doc = new Y.Doc(),
    source = doc.getText("source");
  source.insert(0, saved);
  const token = randomBytes(24).toString("hex");
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".woff2": "font/woff2",
    ".wasm": "application/wasm",
  };
  const http = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      const asset = resolve(dist, "." + (path === "/" ? "/index.html" : path));
      if (!asset.startsWith(resolve(dist) + sep)) throw Error();
      const bytes = await readFile(asset);
      res.writeHead(200, {
        "Content-Type": mime[extname(asset)] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  const clients = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
  });
  let origin;
  http.on("upgrade", (req, socket, head) => {
    if (
      failed ||
      req.headers.host !== new URL(origin).host ||
      req.headers.origin !== origin ||
      req.url !== "/session/" + token
    ) {
      socket.destroy();
      return;
    }
    clients.handleUpgrade(req, socket, head, (ws) =>
      clients.emit("connection", ws),
    );
  });
  let pending = Promise.resolve();
  clients.on("connection", (ws) => {
    ws.send(Y.encodeStateAsUpdate(doc));
    ws.on("message", (data, binary) => {
      if (!binary || failed) {
        ws.close(1003);
        return;
      }
      try {
        Y.applyUpdate(doc, new Uint8Array(data), ws);
      } catch {
        ws.close(1007);
      }
    });
    ws.on("error", () => ws.terminate());
  });
  doc.on("update", (update, author) => {
    for (const peer of clients.clients)
      if (peer !== author && peer.readyState === WebSocket.OPEN)
        peer.send(update);
    pending = pending.then(async () => {
      if (failed) return;
      const next = source.toString();
      if (next === saved) return;
      const tmp = file + "." + randomBytes(8).toString("hex") + ".tmp";
      try {
        if (Buffer.byteLength(next) > 8 * 1024 * 1024)
          throw Error("Document trop volumineux");
        if ((await readFile(file, "utf8")) !== saved)
          throw Error("Modification externe détectée");
        await writeFile(tmp, next, { flag: "wx" });
        await rename(tmp, file);
        saved = next;
      } catch (e) {
        failed = true;
        console.error(e.message);
        for (const peer of clients.clients)
          peer.close(1011, "Enregistrement interrompu");
      } finally {
        await rm(tmp, { force: true });
      }
    });
  });
  await new Promise((yes, no) => {
    http.once("error", no);
    http.listen(port, "127.0.0.1", yes);
  });
  origin = "http://127.0.0.1:" + http.address().port;
  return {
    url: origin + "/#session=" + token,
    async close() {
      for (const ws of clients.clients) ws.terminate();
      await new Promise((resolve) => http.close(resolve));
      await pending;
      doc.destroy();
    },
  };
}
