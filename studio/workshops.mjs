// Isolated asset previews and optimistic multi-file writes, using project path guards.
import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { atomic } from "./projects.mjs";
import { command } from "./build.mjs";

const max = 8 * 1024 * 1024;
async function current(project, name) {
  try {
    return await project.read(name);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
export async function workshopWrite(project, files) {
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > 2 ||
    new Set(
      files.map((f) =>
        typeof f?.name === "string" ? f.name.toLowerCase() : f?.name,
      ),
    ).size !== files.length ||
    files.some(
      (f) =>
        !f ||
        typeof f.name !== "string" ||
        !/\.(?:tex|tab\.json|tikz\.json)$/i.test(f.name) ||
        typeof f.content !== "string" ||
        Buffer.byteLength(f.content) > max ||
        !(f.original === null || typeof f.original === "string"),
    )
  )
    throw Error("Écriture d’atelier invalide.");
  return project.serial(async () => {
    const entries = [];
    const applied = [];
    try {
      // Preflight BOTH originals and prepare every file before replacing anything.
      for (const f of files) {
        const dest = await project.file(f.name);
        if ((await current(project, f.name)) !== f.original)
          throw Error(
            "Le fichier " +
              f.name +
              " a changé ou existe déjà. Enregistrez sous un autre nom.",
          );
        await fs.mkdir(path.dirname(dest), { recursive: true });
        const staged = dest + "." + randomUUID() + ".workshop";
        await fs.writeFile(staged, f.content, { flag: "wx", mode: 0o600 });
        entries.push({ ...f, dest, staged });
        if (f.original !== null) {
          const backup = project.backupFile(f.name);
          await fs.mkdir(path.dirname(backup), { recursive: true });
          await atomic(backup, f.original);
        }
      }
      for (const f of entries) {
        if ((await current(project, f.name)) !== f.original)
          throw Error(
            "Le fichier " + f.name + " a changé pendant l’enregistrement.",
          );
        if (f.original === null) await fs.link(f.staged, f.dest);
        else await fs.rename(f.staged, f.dest);
        applied.push(f);
      }
    } catch (error) {
      const rollback = [];
      for (const f of applied.reverse()) {
        try {
          // Never overwrite a change made by a third party while rolling back.
          if ((await current(project, f.name)) !== f.content)
            throw Error(f.name);
          if (f.original === null) await fs.unlink(f.dest);
          else await atomic(f.dest, f.original);
        } catch {
          rollback.push(f.name);
        }
      }
      if (rollback.length)
        throw Error(
          error.message +
            " Restauration incomplète : " +
            rollback.join(", ") +
            ".",
        );
      throw error;
    } finally {
      await Promise.all(entries.map((f) => fs.rm(f.staged, { force: true })));
    }
  });
}

export async function workshopPreview(builds, tex, download = false) {
  if (
    typeof tex !== "string" ||
    !tex.length ||
    Buffer.byteLength(tex) > 512 * 1024
  )
    throw Error("Source d’aperçu invalide ou trop volumineuse.");
  const dir = await fs.mkdtemp(path.join(builds.temp, "workshop-"));
  try {
    await fs.writeFile(path.join(dir, "preview.tex"), tex, { flag: "wx" });
    const args = [
      "-X",
      "compile",
      "--untrusted",
      "--keep-logs",
      "--outdir",
      dir,
    ];
    if (!download) args.push("--only-cached");
    args.push("./preview.tex");
    const result = await command(builds.engine, args, {
      cwd: dir,
      env: {
        ...process.env,
        ...builds.fonts,
        TECTONIC_CACHE_DIR: builds.cache,
        openin_any: "p",
        openout_any: "p",
      },
      timeout: download ? 15 * 60000 : 120000,
    });
    const file = path.join(dir, "preview.pdf");
    const size = await fs
      .stat(file)
      .then((s) => s.size)
      .catch(() => 0);
    const pdf =
      result.code === 0 && size > 0 && size <= 16 * 1024 * 1024
        ? Array.from(await fs.readFile(file))
        : null;
    return { pdf, log: result.log, success: pdf !== null };
  } catch (error) {
    return { pdf: null, log: String(error.message ?? error), success: false };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
