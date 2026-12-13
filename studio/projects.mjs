import * as fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const extensions = new Set([".tex", ".bib", ".sty", ".cls", ".json", ".tikz"]);
const limit = 8 * 1024 * 1024;
export const starter = await fs.readFile(
  new URL("./note.tex", import.meta.url),
  "utf8",
);

export async function atomic(file, text, { create = false } = {}) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(tmp, text, { flag: "wx", mode: 0o600 });
    if (create) await fs.link(tmp, file);
    else await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
export function cleanName(s) {
  if (
    typeof s !== "string" ||
    !s ||
    s.length > 350 ||
    /[\\:\x00-\x1f*?"<>|]/.test(s) ||
    s
      .split("/")
      .some(
        (x) =>
          !x ||
          x.startsWith(".") ||
          /[ .]$/.test(x) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(x),
      )
  )
    throw Error("Nom ou chemin de fichier non valide.");
  return s;
}
export class Project {
  constructor(root, main, data) {
    this.root = root;
    this.main = main;
    this.name = path.basename(root);
    this.id = createHash("sha256").update(path.join(root, main)).digest("hex");
    this.stateDir = path.join(data, "sessions", this.id);
    this.queue = Promise.resolve();
  }
  async file(name, { text = true } = {}) {
    cleanName(name);
    if (text && !extensions.has(path.extname(name).toLowerCase()))
      throw Error("Format de source non pris en charge.");
    let at = this.root;
    for (const part of name.split("/")) {
      at = path.join(at, part);
      const st = await fs.lstat(at).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
      if (st?.isSymbolicLink())
        throw Error("Choisissez une source située dans le projet.");
    }
    return at;
  }
  async files(media = false) {
    const result = [];
    async function walk(dir, prefix, depth) {
      if (depth > 20) return;
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        if (
          e.name.startsWith(".") ||
          ["node_modules", "target"].includes(e.name) ||
          e.isSymbolicLink()
        )
          continue;
        const n = prefix + e.name;
        if (e.isDirectory()) {
          if (media) result.push(n + "/");
          await walk(path.join(dir, e.name), n + "/", depth + 1);
        } else if (
          e.isFile() &&
          (extensions.has(path.extname(n).toLowerCase()) ||
            (media && /\.(png|jpe?g|pdf)$/i.test(n)))
        )
          result.push(n);
        if (result.length > 10000) throw Error("Projet trop volumineux.");
      }
    }
    await walk(this.root, "", 0);
    return result.sort();
  }
  async read(name) {
    const f = await this.file(name);
    if ((await fs.stat(f)).size > limit)
      throw Error("La source dépasse 8 Mio.");
    return fs.readFile(f, "utf8");
  }
  serial(operation) {
    const next = this.queue.then(operation);
    this.queue = next.catch(() => {});
    return next;
  }
  backupFile(name) {
    return path.join(
      this.stateDir,
      "backups",
      createHash("sha256").update(name).digest("hex"),
    );
  }
  save({ name, original, content }) {
    return this.serial(async () => {
      const file = await this.file(name);
      if (typeof content !== "string" || Buffer.byteLength(content) > limit)
        throw Error("Contenu trop volumineux.");
      if (original != null) {
        if ((await this.read(name)) !== original)
          throw Error(
            "Le fichier a changé sur disque. Copiez votre texte avant de recharger.",
          );
        const backup = this.backupFile(name);
        await fs.mkdir(path.dirname(backup), { recursive: true });
        await atomic(backup, original);
      }
      await fs.mkdir(path.dirname(file), { recursive: true });
      await atomic(file, content, { create: original == null });
    });
  }
  async tabs(value) {
    const file = path.join(this.stateDir, "tabs.json");
    if (!value)
      return JSON.parse(
        await fs.readFile(file, "utf8").catch((e) => {
          if (e.code === "ENOENT") return '{"tabs":[],"active":""}';
          throw e;
        }),
      );
    await fs.mkdir(this.stateDir, { recursive: true });
    await atomic(file, JSON.stringify(value));
    return value;
  }
  info() {
    return {
      id: this.id,
      name: this.main,
      project: this.name,
      directory: this.root,
    };
  }
}
