// Real production Studio entry point: test typing, acceptance, imports and persisted usage.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const data = await mkdtemp(path.join(tmpdir(), "latexed-completion-"));
const project = path.join(data, "fixture");
await mkdir(path.join(project, "figures"), { recursive: true });
await mkdir(path.join(project, "TikZ"), { recursive: true });
await mkdir(path.join(project, "Tableau"), { recursive: true });
await writeFile(
  path.join(project, "main.tex"),
  "\\documentclass{article}\n\\input{macros}\n\\begin{document}\n\\end{document}\n",
);
await writeFile(
  path.join(project, "macros.tex"),
  "\\newcommand{\\studioMacro}{example}",
);
await writeFile(
  path.join(project, "figures", "example.png"),
  Buffer.from("89504e470d0a1a0a", "hex"),
);
await writeFile(
  path.join(project, "TikZ", "schema.tex"),
  "\\begin{tikzpicture}\\end{tikzpicture}",
);
await writeFile(
  path.join(project, "Tableau", "results.tex"),
  "\\begin{tabular}{l}x\\end{tabular}",
);
let child, browser;
async function start() {
  child = spawn(
    process.execPath,
    ["studio/server.mjs", path.join(project, "main.tex")],
    {
      env: { ...process.env, LATEXED_DATA_DIR: data, LATEXED_NO_BROWSER: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Studio startup failed");
    }),
  ]);
  return String(line).match(/http:\/\/\S+/)[0];
}
async function stop() {
  if (child && child.exitCode === null) {
    child.kill();
    await once(child, "exit");
  }
}
try {
  const url = await start();
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  const page = await browser.newPage({ locale: "fr-FR" });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(url);
  const editor = page.locator(".cm-content");
  await editor.waitFor();
  const type = async (value) => {
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(value);
  };
  const popup = page.locator(".cm-tooltip-autocomplete");
  await type("\\");
  await popup.waitFor();
  await page.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  await page.keyboard.type("stud");
  await popup.getByText("\\studioMacro", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  assert.match(await editor.innerText(), /\\studioMacro\s*$/);
  await page.keyboard.type("{"); // auto-pairing must not increment an accepted command twice
  await page.keyboard.press("Escape");
  await type("\\includegraphics{fig");
  await popup.getByText("figures/example.png", { exact: true }).waitFor();
  await popup.getByText("figures/example.png", { exact: true }).click();
  assert.match(
    await editor.innerText(),
    /\\includegraphics\{figures\/example\.png\}?\s*$/,
  );
  await page.keyboard.press("Escape");
  await type("\\input{Tik");
  await popup.getByText("TikZ/schema.tex", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  assert.match(await editor.innerText(), /\\input\{TikZ\/schema\.tex\}?\s*$/);
  await type("\\input{Tab");
  await popup.getByText("Tableau/results.tex", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  assert.match(
    await editor.innerText(),
    /\\input\{Tableau\/results\.tex\}?\s*$/,
  );
  await type("\\sec");
  await popup.getByText("\\section", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.type("tion{");
  await page.waitForTimeout(1000);
  const history = JSON.parse(
    await readFile(path.join(data, "completion-history.json"), "utf8"),
  );
  assert.equal(history.find((x) => x.command === "studioMacro")?.count, 1);
  assert.equal(history.find((x) => x.command === "section")?.count, 1);
  assert.equal(errors.length, 0, errors.join("\n"));
  await page.close();
  await stop();
  const second = await start();
  const reopened = await browser.newPage();
  await reopened.goto(second);
  await reopened.locator(".cm-content").waitFor();
  // The app uses a new random HTTP origin on restart; the cache must nevertheless survive.
  const history2 = JSON.parse(
    await readFile(path.join(data, "completion-history.json"), "utf8"),
  );
  assert.deepEqual(history2, history);
  console.log(
    "OK · Studio autocomplete, escaped popup, imported macro, figure/TikZ/table paths, manual usage, browser restart persistence",
  );
} finally {
  await browser?.close();
  await stop();
  await rm(data, { recursive: true, force: true });
}
