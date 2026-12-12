import * as fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

export function command(
  bin,
  args,
  { cwd, env = process.env, timeout = 60000, signal, input, onData } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      windowsHide: true,
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let log = "",
      reason = "";
    const stop = (why) => {
      reason = why;
      child.kill("SIGKILL");
    };
    const abort = () => stop("Compilation annulée.");
    const timer = setTimeout(
      () =>
        stop(
          "Délai dépassé. Vérifiez la connexion au dépôt de paquets ou préparez le cache.",
        ),
      timeout,
    );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (s) => {
        log = (log + s).slice(-2 * 1024 * 1024);
        onData?.(s);
      });
    }
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
    child.once("error", (e) => {
      cleanup();
      reject(
        Error(
          e.code === "ENOENT" ? "Exécutable introuvable : " + bin : e.message,
        ),
      );
    });
    child.once("close", (code) => {
      cleanup();
      if (reason) reject(Error(reason));
      else resolve({ code, log });
    });
  });
}
export class Builds {
  constructor(engine, cache, temp, fonts = {}) {
    Object.assign(this, { engine, cache, temp, fonts });
    this.active = new Map();
    this.last = new Map();
  }
  async run(project, job, allowDownload, engineName = "tectonic") {
    if (this.active.has(project.id))
      throw Error("Une compilation est déjà en cours.");
    const controller = new AbortController(),
      task = { controller, job, log: "" };
    this.active.set(project.id, task);
    let dir;
    try {
      await fs.mkdir(this.cache, { recursive: true });
      dir = await fs.mkdtemp(path.join(this.temp, "pdf-"));
      const start = Date.now();
      const source = await project.read(project.main);
      const emptyClass = source
        .split(/\r?\n/)
        .findIndex((line) =>
          /^\s*\\documentclass(?:\s*\[[^\]]*\])?\s*\{\s*\}/.test(line),
        );
      if (emptyClass >= 0) {
        const message =
          "La classe du document est vide. Choisissez une classe, par exemple \\documentclass{article}.";
        return {
          job,
          success: false,
          hasPdf: false,
          durationMs: Date.now() - start,
          log: message,
          diagnostics: [
            {
              severity: "error",
              message,
              location: {
                file: project.main,
                line: emptyClass + 1,
                column: null,
              },
            },
          ],
        };
      }
      const bundled = engineName === "tectonic";
      const args = bundled
        ? [
            "-X",
            "compile",
            "--untrusted",
            "--synctex",
            "--keep-logs",
            "--outdir",
            dir,
          ]
        : [
            "-no-shell-escape",
            "-interaction=nonstopmode",
            "-halt-on-error",
            "-file-line-error",
            "-synctex=1",
            "-output-directory=" + dir,
          ];
      if (bundled) args.push("--only-cached");
      args.push("./" + project.main);
      const options = {
        cwd: project.root,
        env: {
          ...process.env,
          ...(bundled ? this.fonts : {}),
          TECTONIC_CACHE_DIR: this.cache,
          openin_any: "p",
          openout_any: "p",
        },
        timeout: allowDownload ? 15 * 60000 : 120000,
        signal: controller.signal,
        onData: (s) => (task.log = (task.log + s).slice(-10000)),
      };
      let result = await command(
        bundled ? this.engine : engineName,
        args,
        options,
      );
      if (
        bundled &&
        allowDownload &&
        result.code !== 0 &&
        !controller.signal.aborted &&
        !/Unable to load picture or PDF file|Undefined control sequence|Missing \$ inserted/i.test(
          result.log,
        )
      ) {
        task.log += "\nVérification des paquets du document…\n";
        result = await command(
          this.engine,
          args.filter((a) => a !== "--only-cached"),
          options,
        );
      }
      if (
        !bundled &&
        result.code === 0 &&
        /rerun|undefined references/i.test(result.log)
      )
        result = await command(engineName, args, options);
      const stem = path.basename(project.main, path.extname(project.main)),
        pdf = path.join(dir, stem + ".pdf");
      const hasPdf =
        result.code === 0 &&
        (await fs
          .stat(pdf)
          .then((s) => s.size > 0 && s.size <= 256 * 1024 * 1024)
          .catch(() => false));
      const diagnostics = [];
      // Group repeated font scans so the first source error is easy to spot.
      let scanned = 0;
      const readableLog = result.log
        .split(/\r?\n/)
        .filter((row) => {
          if (
            /^warning: accessing absolute path .*\.(otf|ttf|ttc|pfb).*build may not be reproducible/i.test(
              row,
            )
          ) {
            scanned++;
            return false;
          }
          return true;
        })
        .join("\n");
      for (const row of readableLog.split(/\r?\n/)) {
        const m = /^(warning|error):\s*(.*)/i.exec(row);
        if (!m) {
          const native = /^(.*?\.tex):(\d+):\s*(.+)/i.exec(row);
          if (native)
            diagnostics.push({
              severity: "error",
              message: native[3],
              location: { file: native[1], line: +native[2], column: null },
            });
          continue;
        }
        const loc = /^(.*?\.tex):(\d+):\s*(.*)/i.exec(m[2]);
        diagnostics.push({
          severity: m[1].toLowerCase(),
          message: (loc ? loc[3] : m[2]).replace(
            /Unable to load picture or PDF file ['“](.+?)['”]/i,
            "Image ou PDF introuvable : $1. Importez ce fichier au chemin indiqué dans le projet.",
          ),
          location: loc ? { file: loc[1], line: +loc[2], column: null } : null,
        });
      }
      if (!hasPdf && !diagnostics.some((d) => d.severity === "error")) {
        const tail = result.log
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-3)
          .join(" ");
        const message = /find the format file|mktexfmt/i.test(tail)
          ? "Le format " +
            engineName +
            " manque dans la distribution locale. Initialisez ses formats ou choisissez Tectonic dans Réglages."
          : tail || "Le moteur n’a produit aucun PDF.";
        diagnostics.unshift({ severity: "error", message, location: null });
      }
      if (hasPdf) {
        const old = this.last.get(project.id);
        this.last.set(project.id, {
          job,
          dir,
          pdf,
          sync: path.join(dir, stem + ".synctex.gz"),
        });
        dir = null;
        if (old) await fs.rm(old.dir, { recursive: true, force: true });
      }
      return {
        job,
        success: hasPdf,
        hasPdf,
        durationMs: Date.now() - start,
        log: scanned
          ? readableLog +
            "\nPolices consultées par chemin absolu : " +
            scanned +
            " avertissement(s) regroupé(s)."
          : readableLog,
        diagnostics,
      };
    } catch (e) {
      const message =
        String(e.message).includes("Exécutable introuvable") &&
        engineName !== "tectonic"
          ? "Le moteur " +
            engineName +
            " est introuvable. Installez une distribution TeX sur ce poste ou choisissez Tectonic dans Réglages."
          : e.message;
      return {
        job,
        success: false,
        hasPdf: false,
        durationMs: 0,
        diagnostics: [{ severity: "error", message, location: null }],
        log: message,
      };
    } finally {
      this.active.delete(project.id);
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
