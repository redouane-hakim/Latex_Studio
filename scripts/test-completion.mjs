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
  const waitForSuffix = (suffix) =>
    page.waitForFunction(
      (expected) =>
        document
          .querySelector(".cm-content")
          ?.innerText.trimEnd()
          .endsWith(expected),
      suffix,
    );
  const assertContrast = async (theme) => {
    const ratios = await popup.evaluate((el) => {
      const luminance = (color) => {
        const channels = color
          .match(/\d+(?:\.\d+)?/g)
          ?.slice(0, 3)
          .map((value) => {
            const c = Number(value) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
        if (!channels || channels.length !== 3)
          throw new Error("Unexpected color: " + color);
        return (
          0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
        );
      };
      const ratio = (fg, bg) => {
        const a = luminance(fg),
          b = luminance(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const popupBg = getComputedStyle(el).backgroundColor;
      const row = el.querySelector("li:not([aria-selected])");
      const selected = el.querySelector("li[aria-selected]");
      if (!row || !selected)
        throw new Error(
          "Completion popup requires selected and ordinary entries",
        );
      const selectedBg = getComputedStyle(selected).backgroundColor;
      return {
        ordinary: ratio(
          getComputedStyle(row.querySelector(".cm-completionLabel")).color,
          popupBg,
        ),
        detail: ratio(
          getComputedStyle(row.querySelector(".cm-completionDetail")).color,
          popupBg,
        ),
        selected: ratio(
          getComputedStyle(selected.querySelector(".cm-completionLabel")).color,
          selectedBg,
        ),
      };
    });
    for (const [kind, ratio] of Object.entries(ratios))
      assert.ok(
        ratio >= 4.5,
        theme + " " + kind + " contrast: " + ratio.toFixed(2),
      );
    console.log("OK · " + theme + " autocomplete contrast", ratios);
  };
  // Hold the first imported-macro request so Escape cancellation is deterministic,
  // even on a slow Windows CI runner.
  let releaseImport;
  const importGate = new Promise((resolve) => {
    releaseImport = resolve;
  });
  const delayedImport = (request) =>
    request.url().endsWith("/api/load") &&
    request.postDataJSON()?.name === "macros.tex";
  const delayImport = async (route) => {
    if (delayedImport(route.request())) await importGate;
    await route.continue();
  };
  await page.route("**/api/load", delayImport);
  const pendingImport = page.waitForRequest(delayedImport);
  try {
    await type("\\stud");
    await pendingImport;
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
  } finally {
    releaseImport();
    await page.unrouteAll({ behavior: "wait" });
  }
  await page.waitForTimeout(1300); // also covers the queued Tab timeout.
  assert.match(await editor.innerText(), /\n\\stud\s*$/);
  await popup.waitFor({ state: "hidden" });

  await type("\\");
  await popup.waitFor();
  await assertContrast("dark");
  if (process.env.LATEXED_AUTOCOMPLETE_SCREENSHOT)
    await page.screenshot({
      path: process.env.LATEXED_AUTOCOMPLETE_SCREENSHOT,
    });
  const first = await popup
    .locator("li[aria-selected] .cm-completionLabel")
    .innerText();
  await page.keyboard.press("Tab");
  await waitForSuffix(first);
  assert.equal(
    await editor.evaluate((e) => e === document.activeElement),
    true,
  );
  // A cold or pending import query must not lose focus when Tab precedes its popup.
  await type("\\stud");
  await page.keyboard.press("Tab");
  await waitForSuffix("\\studioMacro");
  assert.equal(
    await editor.evaluate((e) => e === document.activeElement),
    true,
  );
  await page.keyboard.type("{"); // auto-pairing must not increment an accepted command twice
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByLabel("Apparence").selectOption("light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await type("\\");
  await popup.waitFor();
  await assertContrast("light");
  await page.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByLabel("Apparence").selectOption("dark");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  await type("plain");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() =>
    /\n[ \t]+plain$/.test(
      document.querySelector(".cm-content")?.innerText.trimEnd() ?? "",
    ),
  );
  assert.equal(
    await editor.evaluate((e) => e === document.activeElement),
    true,
  );
  await page.keyboard.press("Shift+Tab");
  await page.waitForFunction(() =>
    /\nplain$/.test(
      document.querySelector(".cm-content")?.innerText.trimEnd() ?? "",
    ),
  );
  await type("\\bet");
  await popup.getByText("\\beta", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  await waitForSuffix("\\beta");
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
  await page.keyboard.press("Tab");
  await page.waitForFunction(() =>
    /\\input\{Tableau\/results\.tex\}?\s*$/.test(
      document.querySelector(".cm-content")?.innerText ?? "",
    ),
  );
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
    "OK · Studio autocomplete, contrast, Tab active/pending, Escape, indentation, imported macro, figure/TikZ/table paths, manual usage, browser restart persistence",
  );
} finally {
  await browser?.close();
  await stop();
  await rm(data, { recursive: true, force: true });
}
