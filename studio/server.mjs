import http from "node:http";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { Project, atomic, cleanName, starter } from "./projects.mjs";
import { folderSettings, writeSettings } from "./folder-settings.mjs";
import { fontEnvironment } from "./fonts.mjs";
import { checkBinary, latexLint } from "./lint.mjs";
import { models, assist } from "./assistant.mjs";
import { completionHistory } from "./completion-history.mjs";
import { workshopWrite, workshopPreview } from "./workshops.mjs";
import { Builds, command } from "./build.mjs";
import { importZip, exportZip } from "./archive.mjs";

const base = fileURLToPath(new URL("../", import.meta.url)),
  dist = path.join(base, "frontend", "dist");
const windows = process.platform === "win32",
  env = process.env;
const data = path.resolve(
  env.LATEXED_DATA_DIR ||
    path.join(
      windows ? env.LOCALAPPDATA || os.homedir() : os.homedir(),
      "LaTeXed-Studio",
    ),
);
const library = path.join(data, "Projets"),
  cache = path.join(data, "Cache-TeX");
await fs.mkdir(library, { recursive: true });
await fs.mkdir(cache, { recursive: true });
const seed = path.join(base, "runtime", "cache-tex");
if (
  await fs
    .stat(seed)
    .then((s) => s.isDirectory())
    .catch(() => false)
) {
  // Les fichiers de paquets du kit sont immuables. Les téléchargements de l’utilisateur ont priorité.
  await fs.cp(seed, cache, {
    recursive: true,
    force: false,
    errorOnExist: false,
  });
  for (const file of await fs.readdir(path.join(seed, "manifests"))) {
    const target = path.join(cache, "manifests", file);
    const current = await fs.readFile(target, "utf8");
    const rows = (await fs.readFile(path.join(seed, "manifests", file), "utf8"))
      .trim()
      .split(/\r?\n/);
    const present = new Set(current.trim().split(/\r?\n/));
    const extra = rows.filter((r) => !present.has(r));
    if (extra.length)
      await fs.appendFile(
        target,
        (current.endsWith("\n") ? "" : "\n") + extra.join("\n") + "\n",
      );
  }
}
const temp = await fs.mkdtemp(path.join(os.tmpdir(), "latexed-studio-"));
const exe = (name) => name + (windows ? ".exe" : "");
async function tool(name, fallback) {
  for (const dir of [path.join(base, "runtime"), path.join(base, ".tools")]) {
    const f = path.join(dir, exe(name));
    if (
      await fs
        .stat(f)
        .then((s) => s.isFile())
        .catch(() => false)
    )
      return f;
  }
  return fallback || name;
}
const engine = env.LATEXED_TECTONIC || (await tool("tectonic"));
const builds = new Builds(
    engine,
    cache,
    temp,
    await fontEnvironment(base, data),
  ),
  projects = new Map();
const recentFile = path.join(data, "recent.json");
const commandHistory = completionHistory(
  path.join(data, "completion-history.json"),
);
let recent = await fs
  .readFile(recentFile, "utf8")
  .then(JSON.parse)
  .catch(() => []);
async function register(root, main) {
  const p = new Project(await fs.realpath(root), main, data);
  const source = await p.file(main);
  if (!main.toLowerCase().endsWith(".tex") || !(await fs.stat(source)).isFile())
    throw Error("Choisissez une source .tex.");
  projects.set(p.id, p);
  recent = [
    { ...p.info(), opened: Date.now() },
    ...recent.filter((r) => r.directory !== p.root),
  ];
  await atomic(recentFile, JSON.stringify(recent));
  return p;
}
async function newFolder(name) {
  cleanName(name);
  if (name.includes("/") || !name.trim() || name.length > 70)
    throw Error("Choisissez un nom de projet plus court.");
  const dir = path.join(library, name);
  try {
    await fs.mkdir(dir);
  } catch (e) {
    if (e.code === "EEXIST")
      throw Error("Ce projet existe déjà. Choisissez un autre nom.");
    throw e;
  }
  return dir;
}
async function importSingle(name, bytes) {
  cleanName(name);
  if (
    name.includes("/") ||
    !/\.tex$/i.test(name) ||
    bytes.length > 8 * 1024 * 1024
  )
    throw Error("Choisissez un fichier .tex de 8 Mio maximum.");
  let dir;
  for (let i = 0; ; i++) {
    dir = path.join(
      library,
      i === 0 ? "New Project" : "New Project (" + i + ")",
    );
    try {
      await fs.mkdir(dir);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  try {
    await fs.writeFile(path.join(dir, name), bytes, { flag: "wx" });
    return (await register(dir, name)).info();
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true });
    throw e;
  }
}
async function create(name, template) {
  const dir = await newFolder(name);
  try {
    if (template === "article")
      await fs.cp(path.join(base, "samples", "article"), dir, {
        recursive: true,
      });
    else if (template === "arabic") {
      await fs.copyFile(
        path.join(base, "samples", "arabe.tex"),
        path.join(dir, "main.tex"),
      );
      await fs.cp(
        path.join(base, "samples", "fonts"),
        path.join(dir, "fonts"),
        { recursive: true },
      );
    } else await atomic(path.join(dir, "main.tex"), starter, { create: true });
    return await register(dir, "main.tex");
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true });
    throw e;
  }
}
let initial;
if (process.argv[2]) {
  const source = await fs.realpath(process.argv[2]);
  initial = await register(path.dirname(source), path.basename(source));
} else {
  for (const r of [...recent]) {
    try {
      initial = await register(r.directory, r.name);
      break;
    } catch {}
  }
  if (!initial) {
    let i = 1;
    while (
      await fs
        .stat(
          path.join(
            library,
            i === 1 ? "Mon premier article" : "Mon premier article " + i,
          ),
        )
        .then(() => true)
        .catch(() => false)
    )
      i++;
    initial = await create(
      i === 1 ? "Mon premier article" : "Mon premier article " + i,
      "note",
    );
  }
}
async function pick(folder = false) {
  if (!windows)
    throw Error(
      "Ouvrez une archive ZIP ou lancez le studio avec le chemin du fichier maître.",
    );
  const ps = folder
    ? 'Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $f=New-Object Windows.Forms.FolderBrowserDialog; if ($f.ShowDialog() -eq "OK"){[Console]::Write($f.SelectedPath)}'
    : 'Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $f=New-Object Windows.Forms.OpenFileDialog; $f.Filter="LaTeX (*.tex)|*.tex"; if ($f.ShowDialog() -eq "OK"){[Console]::Write($f.FileName)}';
  const { code, log } = await command(
    "powershell.exe",
    ["-NoProfile", "-STA", "-Command", ps],
    { timeout: 10 * 60000 },
  );
  if (code !== 0) throw Error(log);
  if (!log.trim()) return null;
  if (folder) {
    const root = await fs.realpath(log.trim());
    const files = (await new Project(root, "main.tex", data).files()).filter(
      (n) => n.toLowerCase().endsWith(".tex"),
    );
    const prev = recent.find(
      (r) => r.directory === root && files.includes(r.name),
    )?.name;
    let main = prev || files.find((n) => n === "main.tex");
    if (!main)
      for (const file of files) {
        const src = await new Project(root, file, data).read(file);
        if (/^[ \t]*\\documentclass/m.test(src)) {
          main = file;
          break;
        }
      }
    if (!files.length)
      throw Error("Ce dossier ne contient aucune source .tex.");
    return (await register(root, main || files[0])).info();
  }
  return importSingle(path.basename(log.trim()), await fs.readFile(log.trim()));
}
const rooms = new Map();
const token = randomBytes(32).toString("hex");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
async function handle(cmd, a, p) {
  switch (cmd) {
    case "restore":
      return { ...(p ?? initial).info(), direct: Boolean(process.argv[2]) };
    case "prefs_read":
      return fs
        .readFile(path.join(data, "preferences.json"), "utf8")
        .then(JSON.parse)
        .catch((e) => {
          if (e.code === "ENOENT") return {};
          throw e;
        });
    case "prefs_write": {
      const value = {};
      if (["en", "fr", "ar"].includes(a.language)) value.language = a.language;
      if (["light", "dark", "system"].includes(a.theme)) value.theme = a.theme;
      await atomic(path.join(data, "preferences.json"), JSON.stringify(value));
      return;
    }
    case "recent_projects":
      return recent;
    case "open_recent": {
      const r = recent.find((r) => r.id === a.id);
      if (!r) throw Error("Projet introuvable.");
      return (await register(r.directory, r.name)).info();
    }
    case "new_project":
      return (await create(String(a.title).trim(), a.template)).info();
    case "import_single":
      return importSingle(String(a.name), Buffer.from(a.bytes, "base64"));
    case "tool_status": {
      const checks = await Promise.all(
        ["chktex", "tectonic", "texlab", "wasmtime", "pandoc"].map(
          async (name) => {
            const bin =
              name === "chktex"
                ? checkBinary(base)
                : name === "tectonic"
                  ? engine
                  : await tool(name);
            try {
              const r = await command(
                bin,
                [name === "chktex" ? "-W" : "--version"],
                { timeout: 4000, cwd: temp },
              );
              const version =
                r.log
                  .split(/\r?\n/)
                  .find(
                    (line) => /\d+\.\d+/.test(line) && !/WARNING/i.test(line),
                  ) || name;
              return [
                name,
                {
                  available: r.code === 0,
                  version: version.match(/\d+\.\d+(?:\.\d+)?/)?.[0] || "",
                },
              ];
            } catch {
              return [name, { available: false, version: "" }];
            }
          },
        ),
      );
      return Object.fromEntries(checks);
    }
    case "choose_folder":
      return pick(true);
    case "choose_source_file":
      return pick();
    case "import_zip": {
      const dir = await newFolder(String(a.title).trim());
      try {
        return (
          await register(
            dir,
            await importZip(Buffer.from(a.bytes, "base64"), dir),
          )
        ).info();
      } catch (e) {
        await fs.rm(dir, { recursive: true, force: true });
        throw e;
      }
    }
    case "engine_status":
      try {
        const r = await command(engine, ["--version"], { timeout: 8000 });
        return {
          available: r.code === 0,
          version: r.log.trim(),
          message: null,
        };
      } catch (e) {
        return { available: false, version: null, message: e.message };
      }
  }
  if (!p) throw Error("Rouvrez votre projet.");
  switch (cmd) {
    case "latex_lint":
      return latexLint(p, a.name, base, temp);
    case "assistant_models":
      return models();
    case "assistant_reply":
      return assist(a);
    case "project_settings":
      return folderSettings(p);
    case "save_project_settings":
      return writeSettings(p, a.value);
    case "workshop_write": {
      for (const f of Array.isArray(a.files) ? a.files : []) {
        if (rooms.has(await p.file(f.name)))
          throw Error("Fermez la coédition avant de modifier cet élément.");
      }
      return workshopWrite(p, a.files);
    }
    case "workshop_preview":
      return workshopPreview(builds, a.tex, a.download === true);
    case "completion_history":
      return commandHistory.read();
    case "completion_record":
      return commandHistory.record(a.command);
    case "tree":
      return p.files(true);
    case "create_folder":
      return p.serial(async () => {
        const dir = await p.file(a.name, { text: false });
        if ((await fs.mkdir(dir, { recursive: true })) === undefined)
          throw Error("Ce dossier existe déjà.");
      });
    case "move_entry":
      return p.serial(async () => {
        const { name, destination, folder } = a;
        const source = await p.file(name, { text: false });
        const target = await p.file(destination, { text: false });
        const items = await p.files(true);
        const parent = path.posix.dirname(destination);
        if (
          !items.includes(folder ? name + "/" : name) ||
          (parent !== "." && !items.includes(parent + "/"))
        )
          throw Error("Source ou dossier introuvable.");
        if (
          destination
            .split("/")
            .some((part) =>
              ["node_modules", "target"].includes(part.toLowerCase()),
            )
        )
          throw Error("Dossier réservé.");
        if (
          !folder &&
          path.extname(name).toLowerCase() !==
            path.extname(destination).toLowerCase()
        )
          throw Error("Conservez l’extension du fichier.");
        const inside = (value) =>
          value.toLowerCase() === source.toLowerCase() ||
          value.toLowerCase().startsWith(source.toLowerCase() + path.sep);
        if (inside(await p.file(p.main)))
          throw Error("Le fichier maître est protégé.");
        if (inside(target)) throw Error("Destination invalide.");
        if ([...rooms.keys()].some(inside))
          throw Error("Terminez la coédition avant de déplacer cet élément.");
        if (
          items.some(
            (item) =>
              item.replace(/\/$/, "").toLowerCase() ===
              destination.toLowerCase(),
          )
        )
          throw Error("Ce nom existe déjà dans ce dossier.");
        const stat = await fs.lstat(target).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
        if (stat) throw Error("Ce nom existe déjà dans ce dossier.");
        await fs.rename(source, target);
      });
    case "remove_entry":
      return p.serial(async () => {
        const folder = a.folder === true;
        const media = /\.(png|jpe?g|pdf)$/i.test(a.name);
        const file = await p.file(a.name, { text: !folder && !media });
        if (folder) {
          try {
            await fs.rmdir(file);
          } catch (e) {
            if (["ENOTEMPTY", "EEXIST"].includes(e.code))
              throw Error("Videz le dossier avant de le supprimer.");
            throw e;
          }
          return;
        }
        const canonical = (value) => path.resolve(value).toLowerCase();
        if (canonical(file) === canonical(await p.file(p.main)))
          throw Error("Le fichier maître est protégé.");
        if ([...rooms.keys()].some((f) => canonical(f) === canonical(file)))
          throw Error("Terminez la coédition avant de supprimer ce fichier.");
        await fs.unlink(file);
      });
    case "media": {
      if (!/\.(png|jpe?g|pdf)$/i.test(a.name)) throw Error("Format inconnu.");
      const filename = await p.file(a.name, { text: false });
      if ((await fs.stat(filename)).size > 64 * 1024 * 1024)
        throw Error("Fichier trop volumineux.");
      return fs.readFile(filename);
    }
    case "files":
      return p.files();
    case "load":
      return p.read(a.name);
    case "room_status": {
      const room = rooms.get(await p.file(a.name));
      return room?.url ?? null;
    }
    case "room_start": {
      const file = await p.file(a.name);
      if (!rooms.has(file)) {
        const { createRoom } = await import("./vendor/room.mjs");
        await p.serial(async () => {
          if (!rooms.has(file)) rooms.set(file, await createRoom(file, dist));
        });
      }
      return rooms.get(file).url;
    }
    case "room_stop": {
      const file = await p.file(a.name),
        r = rooms.get(file);
      if (r) {
        await r.close();
        rooms.delete(file);
      }
      return;
    }
    case "save":
      if (rooms.has(await p.file(a.name)))
        throw Error(
          "Terminez la coédition avant de modifier cette source dans le studio.",
        );
      return p.save(a);
    case "backup":
      return fs.readFile(p.backupFile(cleanName(a.name)), "utf8");
    case "session_tabs":
      return p.tabs(a.value);
    case "set_master":
      return (await register(p.root, a.name)).info();
    case "export_zip":
      return exportZip(p.root);
    case "import_image": {
      const suffix = path.extname(a.name).toLowerCase();
      if (![".png", ".jpg", ".jpeg"].includes(suffix))
        throw Error("Format d’image non pris en charge.");
      const name = cleanName(a.destination || path.basename(a.name));
      if (path.extname(name).toLowerCase() !== suffix)
        throw Error("Conservez l’extension du fichier.");
      const loc = await p.file(name, { text: false });
      await fs.mkdir(path.dirname(loc), { recursive: true });
      try {
        await atomic(loc, Buffer.from(a.bytes, "base64"), { create: true });
      } catch (e) {
        if (e.code === "EEXIST")
          throw Error("Ce fichier existe déjà. Choisissez un autre nom.");
        throw e;
      }
      return name;
    }
    case "compile_project":
      return builds.run(
        p,
        a.job,
        a.download === true,
        (await folderSettings(p)).engine,
      );
    case "build_progress":
      return builds.active.get(p.id)?.log ?? "";
    case "cancel_compilation": {
      const t = builds.active.get(p.id);
      if (t?.job === a.job) t.controller.abort();
      return;
    }
    case "read_pdf":
    case "read_synctex": {
      const built = builds.last.get(p.id);
      if (built?.job !== a.job)
        throw Error("Compilez le document pour obtenir son aperçu.");
      return fs.readFile(cmd === "read_pdf" ? built.pdf : built.sync);
    }
    case "suggest_word": {
      const r = await command(
        await tool("wasmtime"),
        [
          "run",
          "-W",
          "fuel=100000000",
          path.join(base, "plugins", "word-suggestion", "suggest.wasm"),
        ],
        { input: String(a.text).slice(0, 262144), timeout: 15000 },
      );
      if (r.code !== 0) throw Error(r.log);
      return r.log.trim();
    }
    case "completions": {
      const { complete } = await import("./texlab.mjs");
      return complete(await tool("texlab"), p, a);
    }
    default:
      throw Error("Commande inconnue.");
  }
}
const server = http.createServer(async (req, res) => {
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    if (req.headers.host !== new URL(origin).host) {
      res.writeHead(403);
      return res.end();
    }
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith("/api/")) {
      if (
        req.method !== "POST" ||
        req.headers["x-latexed-session"] !== token ||
        req.headers.origin !== origin
      ) {
        res.writeHead(403);
        return res.end();
      }
      const chunks = [];
      let n = 0;
      for await (const b of req) {
        n += b.length;
        if (n > 88 * 1024 * 1024) throw Error("Fichier trop volumineux.");
        chunks.push(b);
      }
      const a = JSON.parse(Buffer.concat(chunks).toString() || "{}"),
        value = await handle(
          url.pathname.slice(5),
          a,
          projects.get(a.projectId),
        );
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Type",
        Buffer.isBuffer(value)
          ? "application/octet-stream"
          : "application/json",
      );
      return res.end(
        Buffer.isBuffer(value) ? value : JSON.stringify(value ?? null),
      );
    }
    const f = path.resolve(
      dist,
      "." +
        decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (req.method !== "GET" || !f.startsWith(dist + path.sep)) {
      res.writeHead(404);
      return res.end();
    }
    const bytes = await fs.readFile(f);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Type",
      mime[path.extname(f)] ?? "application/octet-stream",
    );
    res.end(bytes);
  } catch (e) {
    if (!res.headersSent) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: e.message }));
    } else res.end();
  }
});
await fs.access(path.join(dist, "index.html"));
server.listen(Number(env.LATEXED_PORT ?? 0), "127.0.0.1", () => {
  const url = "http://127.0.0.1:" + server.address().port + "/#studio=" + token;
  console.log(
    "LaTeXed Studio\n" +
      url +
      "\nProjets : " +
      library +
      "\nGardez cette fenêtre ouverte.",
  );
  if (windows && !env.LATEXED_NO_BROWSER)
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
});
async function stop() {
  server.close();
  await Promise.allSettled([...rooms.values()].map((r) => r.close()));
  for (const t of builds.active.values()) t.controller.abort();
  await fs.rm(temp, { recursive: true, force: true });
  process.exit();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
