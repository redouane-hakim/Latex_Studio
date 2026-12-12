import path from "node:path";
import { command } from "./build.mjs";

export function checkBinary(base) {
  return process.platform === "win32"
    ? path.join(base, "runtime", "chktex", "chktex.exe")
    : process.env.LATEXED_CHKTEX || "chktex";
}
export async function latexLint(project, name, base, workdir) {
  if (!/\.tex$/i.test(name))
    throw Error("Ouvrez une source .tex pour lancer ChkTeX.");
  const src = await project.read(name);
  // Read only this source. Run outside the project to avoid project-provided configuration.

  const result = await command(
    checkBinary(base),
    [
      "-q",
      "-g0",
      "-I0",
      "-l",
      path.join(base, "runtime", "chktex", "chktexrc"),
      "-v0",
      "-s",
      "|",
    ],
    { cwd: workdir, input: src, timeout: 30000 },
  );
  const issues = [];
  for (const row of result.log.split(/\r?\n/)) {
    const m = /^[^|]*\|(\d+)\|(\d+)\|(\d+)\|(.*)$/.exec(row);
    if (m)
      issues.push({
        file: name,
        line: +m[1],
        column: +m[2],
        message: "[" + m[3] + "] " + m[4],
      });
    if (issues.length === 400) break;
  }
  if (result.code !== 0 && !issues.length)
    throw Error(result.log.trim() || "ChkTeX a échoué.");
  return issues;
}
