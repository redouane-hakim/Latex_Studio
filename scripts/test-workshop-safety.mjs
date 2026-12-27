import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { strict as assert } from "node:assert";

const data = await mkdtemp(path.join(tmpdir(), "latexed-safety-"));
const server = spawn(process.execPath, ["studio/server.mjs"], {
  env: { ...process.env, LATEXED_DATA_DIR: data, LATEXED_NO_BROWSER: "1" },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const [line] = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Studio startup failed");
    }),
  ]);
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  const page = await browser.newPage({
    locale: "fr-FR",
    viewport: { width: 1100, height: 670 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(String(line).match(/http:\/\/\S+/)[0]);
  await page.getByRole("button", { name: /Mon premier article/ }).click();
  await page.locator(".cm-content").waitFor();
  const project = path.join(data, "Projets", "Mon premier article");
  const table = page.getByRole("region", {
    name: "Atelier Tableau",
    exact: true,
  });
  const name = table.getByLabel("Nom de l’atelier");
  const cell = table.getByLabel("1,1", { exact: true });
  const save = table.getByRole("button", { name: "Enregistrer", exact: true });
  const close = table.getByRole("button", { name: "Fermer l’atelier" });
  const dialog = page.locator(".safety-dialog");
  const dialogButton = (name) =>
    dialog.getByRole("button", { name, exact: true });
  const start = async () => {
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await page.getByRole("button", { name: "Créer un tableau…" }).click();
    await table.waitFor();
  };
  const tex = path.join(project, "Tableau", "safety.tex");
  const json = path.join(project, "Tableau", "safety.tab.json");
  const waitSaved = async (p) =>
    page.waitForFunction(
      (value) =>
        document
          .querySelector(".workshop-status")
          ?.textContent?.includes(value),
      p,
    );
  await start();
  await name.fill("nom invalide");
  await save.click();
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.getByRole("alert").innerText(), /lettres latines/);
  assert.equal(await dialogButton("Enregistrer une copie").count(), 0);
  await dialogButton("Continuer l’édition").click();
  await name.fill("safety");
  await cell.fill("Original");
  await save.click();
  await waitSaved("safety.tex");
  const original = await readFile(tex, "utf8");
  const originalJson = await readFile(json, "utf8");
  await close.click();
  await table.waitFor({ state: "hidden" });

  // Existing name is a hard conflict, not a silent overwrite. Draft survives.
  await start();
  await name.fill("safety");
  await cell.fill("Nouveau contenu");
  await save.click();
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.getByRole("alert").innerText(), /existe déjà/);
  assert.equal(
    await dialog.evaluate((el) => el.classList.contains("critical")),
    true,
  );
  assert.equal(
    await dialog.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(155, 28, 49)",
  );
  assert.equal(
    await dialog
      .getByRole("alert")
      .evaluate((el) => getComputedStyle(el).borderTopWidth),
    "0px",
  );
  assert.equal(
    await dialog.getByRole("alert").evaluate((el) => el.tagName),
    "P",
  );
  assert.equal(await readFile(tex, "utf8"), original);
  assert.equal(await readFile(json, "utf8"), originalJson);
  if (process.env.LATEXED_SAFETY_SCREENSHOT)
    await page.screenshot({ path: process.env.LATEXED_SAFETY_SCREENSHOT });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await cell.inputValue(), "Nouveau contenu");
  await close.click();
  await dialog.waitFor();
  assert.equal(
    await dialog.evaluate((el) => el.classList.contains("critical")),
    false,
  );
  await dialogButton("Enregistrer et quitter").click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(await table.isVisible(), true);
  await dialogButton("Enregistrer une copie et quitter").click();
  await table.waitFor({ state: "hidden" });
  assert.equal(await readFile(tex, "utf8"), original);
  assert.match(
    await readFile(path.join(project, "Tableau", "safety-copie.tex"), "utf8"),
    /Nouveau contenu/,
  );

  // External change while editing: optimistic conflict preserves both originals.
  const tree = page.getByRole("navigation", { name: "Ouvrir une source" });
  await tree
    .getByRole("button", { name: "Tableau/safety.tab.json", exact: true })
    .click();
  await table.waitFor();
  await cell.fill("Modification locale");
  const externallyEdited = original + "% changement externe\n";
  await writeFile(tex, externallyEdited);
  await close.click();
  await dialogButton("Enregistrer et quitter").click();
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.getByRole("alert").innerText(), /a changé/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await cell.inputValue(), "Modification locale");
  assert.equal(await readFile(tex, "utf8"), externallyEdited);
  assert.equal(await readFile(json, "utf8"), originalJson);
  // Select a different source: Continue cancels, Discard resumes intended navigation.
  await tree.getByRole("button", { name: "main.tex", exact: true }).click();
  await dialog.waitFor();
  await dialogButton("Continuer l’édition").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await cell.inputValue(), "Modification locale");
  await tree.getByRole("button", { name: "main.tex", exact: true }).click();
  await dialogButton("Quitter sans enregistrer").click();
  await table.waitFor({ state: "hidden" });
  assert.equal(await readFile(tex, "utf8"), externallyEdited);
  assert.equal(await readFile(json, "utf8"), originalJson);
  // Project navigation must resume on successful save.
  await start();
  await name.fill("before-project");
  await cell.fill("Conserver");
  await page.getByRole("button", { name: "Fichier", exact: true }).click();
  await page.getByRole("button", { name: "Vos projets", exact: true }).click();
  await dialogButton("Enregistrer et quitter").click();
  await page.getByRole("button", { name: /Mon premier article/ }).waitFor();
  assert.match(
    await readFile(path.join(project, "Tableau", "before-project.tex"), "utf8"),
    /Conserver/,
  );
  await page.getByRole("button", { name: /Mon premier article/ }).click();
  await page.locator(".cm-content").waitFor();
  // Actual ZIP round trip without a package download, even while hidden help headings exist.
  await page.getByRole("button", { name: "Fichier", exact: true }).click();
  const zipped = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter le projet ZIP" }).click();
  const archive = await (await zipped).path();
  await page.locator('input[accept=".zip"]').setInputFiles({
    name: "copie.zip",
    mimeType: "application/zip",
    buffer: await readFile(archive),
  });
  await page
    .locator(".studio-top > h1")
    .filter({ hasText: /^copie-/ })
    .waitFor();
  await page
    .getByRole("navigation", { name: "Ouvrir une source" })
    .getByRole("button", { name: "Tableau/before-project.tex", exact: true })
    .waitFor();
  await page.locator(".cm-content").waitFor();
  await start();
  await cell.fill("Avant fermeture");
  assert.equal(await page.locator(".workshop-dirty").count(), 1);
  assert.equal(
    await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      return !window.dispatchEvent(event);
    }),
    true,
    "dirty workshop did not cancel beforeunload",
  );
  // A genuine navigation also opens Chromium's browser-native unsaved-work warning.
  const warning = page.waitForEvent("dialog", { timeout: 10000 });
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  const message = await warning;
  assert.equal(message.type(), "beforeunload");
  await message.dismiss();
  assert.equal(await cell.inputValue(), "Avant fermeture");
  assert.deepEqual(errors, []);
  console.log(
    "OK · collisions, conflit externe, brouillon préservé, Échap, copie, quitter, navigation, protection fermeture navigateur",
  );
} finally {
  await browser?.close();
  server.kill();
  await once(server, "exit").catch(() => {});
  await rm(data, { recursive: true, force: true });
}
