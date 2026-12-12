import * as fs from "node:fs/promises";
import path from "node:path";
import { unzipSync, zipSync } from "./vendor/fflate.mjs";
import { cleanName } from "./projects.mjs";
const MAX = 64 * 1024 * 1024;
export async function importZip(bytes, dir) {
  if (bytes.length > MAX)
    throw Error("Archive trop volumineuse (64 Mio maximum).");
  let size = 0,
    count = 0;
  const files = unzipSync(bytes, {
    filter: (e) => {
      if (++count > 3000 || (size += e.originalSize) > MAX)
        throw Error("Projet trop volumineux.");
      if (
        e.name.endsWith("/") ||
        e.name.split("/").some((x) => x.startsWith(".") && x !== "..") ||
        e.name.startsWith("__MACOSX/")
      )
        return false;
      cleanName(e.name);
      return true;
    },
  });
  const names = Object.keys(files);
  let prefix = "";
  while (
    names.length &&
    names.every(
      (n) =>
        n.slice(prefix.length).includes("/") &&
        n.split("/")[prefix.split("/").length - 1] ===
          names[0].split("/")[prefix.split("/").length - 1],
    )
  ) {
    const first = names[0].slice(prefix.length).split("/")[0];
    prefix += first + "/";
  }
  const tex = names.filter((n) => n.toLowerCase().endsWith(".tex"));
  const root =
    tex.find((n) => n.slice(prefix.length) === "main.tex") ??
    tex.find((n) =>
      /\\documentclass\b/.test(Buffer.from(files[n]).toString("utf8")),
    ) ??
    tex[0];
  if (!root) throw Error("Cette archive ne contient aucune source .tex.");
  for (const n of names) {
    const dest = path.join(dir, n.slice(prefix.length));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, files[n], { flag: "wx" });
  }
  return root.slice(prefix.length);
}
export async function exportZip(root) {
  const entries = Object.create(null);
  let size = 0,
    count = 0;
  async function visit(dir, prefix) {
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      if (
        item.name.startsWith(".") ||
        ["node_modules", "target"].includes(item.name) ||
        item.isSymbolicLink()
      )
        continue;
      const name = prefix + item.name,
        file = path.join(dir, item.name);
      if (item.isDirectory()) await visit(file, name + "/");
      else if (item.isFile()) {
        if (++count > 3000 || (size += (await fs.stat(file)).size) > MAX)
          throw Error("Projet trop volumineux pour cet export.");
        entries[name] = await fs.readFile(file);
      }
    }
  }
  await visit(root, "");
  return Buffer.from(zipSync(entries, { level: 3 }));
}
