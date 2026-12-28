// Exerce le studio sur des projets temporaires, avec un vrai navigateur et un vrai compilateur.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import {
  mkdtemp,
  readFile,
  rm,
  readdir,
  mkdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { strict as assert } from "node:assert";
const data = await mkdtemp(path.join(tmpdir(), "latexed-recette-"));
const server = spawn(process.execPath, ["studio/server.mjs"], {
  env: { ...process.env, LATEXED_DATA_DIR: data, LATEXED_NO_BROWSER: "1" },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
const onlyWorkshops = process.env.LATEXED_WORKSHOPS_ONLY === "1";
workshopTest: try {
  const [line] = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Démarrage impossible");
    }),
  ]);
  const url = String(line).match(/http:\/\/\S+/)[0];
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  const page = await browser.newPage({
    locale: "fr-FR",
    viewport: { width: 1440, height: 880 },
  });
  page.on("pageerror", (err) => console.error("Page : " + err.message));
  await page.goto(url);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.LATEXED_HOME_SCREENSHOT)
    await page.screenshot({ path: process.env.LATEXED_HOME_SCREENSHOT });
  await page.getByRole("button", { name: /Mon premier article/ }).click();
  const editor = page.locator(".cm-content");
  await editor.waitFor();
  assert.match(await editor.innerText(), /Note de recherche/);
  if (onlyWorkshops) {
    // This focused mode deliberately excludes package-download/other online regressions.
    await page.getByRole("button", { name: "Réglages" }).click();
    await page.getByLabel("Paquets Tectonic").selectOption("offline");
    await page.getByRole("button", { name: "Réglages" }).click();
  }
  async function compile() {
    const req = page.waitForResponse(
      (r) => r.url().endsWith("/api/compile_project"),
      { timeout: 180000 },
    );
    await page.getByRole("button", { name: /Compiler/ }).click();
    return (await req).json();
  }
  const first = await compile();
  assert.equal(first.hasPdf, true, first.log);
  await page.waitForFunction(
    () => document.querySelector("canvas.sheet")?.width > 300,
  );
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /Télécharger le PDF/ }).click();
  const pdf = await readFile(await (await dl).path());
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  if (process.env.LATEXED_SCREENSHOT)
    await page.screenshot({ path: process.env.LATEXED_SCREENSHOT });
  console.log("OK · PDF initial, rendu et téléchargement");
  const help = page.getByRole("dialog", { name: "Documentation" });
  await page.getByRole("button", { name: "Aide", exact: true }).click();
  await help
    .getByRole("heading", { name: "Écrire et compiler un document" })
    .waitFor();
  await help.locator("figure img").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector("dialog.help-center[open] figure img")
        ?.naturalWidth === 1440,
  );
  await help.getByRole("button", { name: "Agrandir la capture" }).click();
  assert.equal(
    await help
      .locator(".shot-scroll")
      .evaluate((el) => el.scrollWidth > el.clientWidth),
    true,
  );
  await help.getByRole("button", { name: "Réduire la capture" }).click();

  await help.getByRole("tab", { name: /Éditeur LaTeX/ }).press("ArrowDown");
  await help
    .getByRole("heading", { name: "Construire un tableau scientifique" })
    .waitFor();
  await help.getByRole("tab", { name: /TikZ/ }).click();
  if (process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR) {
    await help.locator("figure img").waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector("dialog.help-center[open] figure img")
          ?.naturalWidth === 1440,
    );
    await page.screenshot({
      path: path.join(
        process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR,
        "documentation.png",
      ),
    });
  }
  await page.setViewportSize({ width: 390, height: 780 });
  assert.equal(
    await help.evaluate((el) => el.getBoundingClientRect().width <= innerWidth),
    true,
  );
  await page.setViewportSize({ width: 1440, height: 880 });

  await help
    .getByRole("heading", { name: "Dessiner et relier des formes" })
    .waitFor();
  await help.getByRole("button", { name: "Fermer la documentation" }).click();
  await help.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Code" }).click();
  await page.getByRole("button", { name: "Créer un tableau…" }).click();
  const atelier = page.getByRole("dialog");
  const tableWorkshop = page.getByRole("region", {
    name: "Atelier Tableau",
    exact: true,
  });
  async function checkWorkshopPanels(
    workshop,
    inspectorSelector,
    centerSelector,
  ) {
    const inspector = workshop.locator(inspectorSelector);
    const center = workshop.locator(centerSelector);
    const drawer = workshop.locator(".workshop-drawer");
    const handle = workshop.getByRole("button", {
      name: "Ajuster la hauteur du code",
    });
    await inspector.waitFor();
    await inspector.evaluate((el) => (el.scrollTop = 0));
    const originalViewport = page.viewportSize();
    // The simplified inspector can fit without scrolling at normal height.
    // Exercise the same independent scroll behavior on a shorter display.
    if (await inspector.evaluate((el) => el.scrollHeight <= el.clientHeight)) {
      await page.setViewportSize({
        width: originalViewport.width,
        height: 640,
      });
      await inspector.evaluate((el) => (el.scrollTop = 0));
    }
    const before = await center.boundingBox();
    const scrollBefore = await inspector.evaluate((el) => ({
      top: el.scrollTop,
      max: el.scrollHeight - el.clientHeight,
    }));
    assert.ok(
      scrollBefore.max > 0,
      `Inspector must have independent scroll when constrained: ${inspectorSelector}`,
    );
    const region = await inspector.boundingBox();
    assert.ok(region && before);
    await page.mouse.move(
      region.x + region.width / 2,
      region.y + region.height / 2,
    );
    await page.mouse.wheel(0, 700);
    await page.waitForFunction(
      (sel) => (document.querySelector(sel)?.scrollTop ?? 0) > 0,
      inspectorSelector,
    );
    const after = await center.boundingBox();
    assert.ok(
      Math.abs(after.y - before.y) < 2 &&
        Math.abs(after.height - before.height) < 2,
      "Inspector scroll must not move the middle",
    );
    await page.setViewportSize(originalViewport);
    await inspector.evaluate((el) => (el.scrollTop = 0));
    const d1 = await drawer.boundingBox(),
      h = await handle.boundingBox();
    assert.ok(d1 && h);
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 - 50, {
      steps: 4,
    });
    await page.mouse.up();
    assert.ok(
      (await drawer.boundingBox()).height > d1.height + 30,
      "Code handle should resize",
    );
    await handle.press("ArrowDown");
    const tall = await center.boundingBox();
    await workshop
      .getByRole("button", { name: "Réduire le code", exact: true })
      .click();
    assert.equal(await drawer.locator("pre").count(), 0);
    assert.ok(
      (await center.boundingBox()).height >= tall.height,
      "Collapsed code should free vertical space",
    );
    await workshop
      .getByRole("button", { name: "Afficher le code", exact: true })
      .click();
    await drawer.locator("pre").waitFor();
    await handle.dblclick();
    await inspector.evaluate((el) => (el.scrollTop = 0));
  }
  await checkWorkshopPanels(
    tableWorkshop,
    ".table-workshop .properties",
    ".table-workshop .sheet",
  );
  await tableWorkshop
    .getByRole("button", { name: "Aide", exact: true })
    .click();
  await help
    .getByRole("heading", { name: "Construire un tableau scientifique" })
    .waitFor();
  await page.keyboard.press("Escape");
  await help.waitFor({ state: "hidden" });
  await tableWorkshop
    .getByRole("button", { name: "Colonne", exact: true })
    .click();
  const cell = tableWorkshop.getByLabel("2,2", { exact: true });
  await cell.focus();
  await cell.evaluate((input) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "5\tkg\n7\tkg");
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(
    await tableWorkshop.getByLabel("3,3", { exact: true }).inputValue(),
    "kg",
  );
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.equal(
    await tableWorkshop.getByLabel("3,3", { exact: true }).count(),
    0,
  );
  await tableWorkshop.getByTitle("Ctrl+Y", { exact: true }).click();
  assert.equal(
    await tableWorkshop.getByLabel("3,3", { exact: true }).inputValue(),
    "kg",
  );
  const propertyPanel = tableWorkshop.getByRole("complementary", {
    name: "Propriétés du tableau",
    exact: true,
  });
  assert.equal(await propertyPanel.getByRole("combobox").count(), 1);
  assert.equal(
    await propertyPanel.getByRole("combobox", { name: /alignement/i }).count(),
    0,
  );
  assert.equal(
    await tableWorkshop.getByText(/Maj\+clic : sélectionner/).count(),
    0,
  );
  assert.equal(
    await tableWorkshop.getByText(/Alt\+Entrée : nouvelle ligne/).count(),
    0,
  );
  assert.equal(
    await tableWorkshop.getByText(/Ctrl\+V depuis Excel/).count(),
    0,
  );
  const alignment = (name) =>
    tableWorkshop.getByRole("button", { name: "Aligner " + name, exact: true });
  const tableCode = () =>
    tableWorkshop.locator(".workshop-drawer pre").innerText();
  // An individual cell must not modify the default alignment of the column.
  await tableWorkshop.getByLabel("2,2", { exact: true }).click();
  await alignment("Centre").click();
  assert.match(await tableCode(), /\\multicolumn\{1\}\{c\}\{5\}/);
  // An entire column selection must update its default and remove stale cell
  // overrides, keeping the preamble compact (including undo and redo).
  await tableWorkshop
    .getByRole("button", { name: "Sélectionner colonne 2", exact: true })
    .click();
  for (const a of ["Gauche", "Centre", "Droite"])
    assert.equal(await alignment(a).getAttribute("aria-pressed"), "false");
  await alignment("Droite").click();
  assert.equal(await alignment("Droite").getAttribute("aria-pressed"), "true");
  const rightColumn = await tableCode();
  assert.match(rightColumn, /\\begin\{tabular\}\{lrl\}/);
  assert.doesNotMatch(rightColumn, /\\multicolumn/);
  for (const r of [1, 2, 3])
    assert.equal(
      await tableWorkshop
        .getByLabel(r + ",2", { exact: true })
        .evaluate((el) => getComputedStyle(el).textAlign),
      "right",
    );
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.match(await tableCode(), /\\multicolumn\{1\}\{c\}\{5\}/);
  await tableWorkshop.getByTitle("Ctrl+Y", { exact: true }).click();
  assert.equal(await tableCode(), rightColumn);
  // Multi-column alignment is compact; row alignment stays local.
  await tableWorkshop
    .getByRole("button", { name: "Sélectionner colonne 2", exact: true })
    .click();
  await tableWorkshop
    .getByRole("button", { name: "Sélectionner colonne 3", exact: true })
    .click({ modifiers: ["Shift"] });
  await alignment("Centre").click();
  assert.match(await tableCode(), /\\begin\{tabular\}\{lcc\}/);
  assert.doesNotMatch(await tableCode(), /\\multicolumn/);
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.equal(await tableCode(), rightColumn);
  await tableWorkshop
    .getByRole("button", { name: "Sélectionner ligne 1", exact: true })
    .click();
  await alignment("Centre").click();
  assert.match(await tableCode(), /\\begin\{tabular\}\{lrl\}/);
  assert.match(await tableCode(), /\\multicolumn\{1\}\{c\}/);
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.equal(await tableCode(), rightColumn);
  console.log(
    "OK · inspecteur Tableau global, alignement de sélection compact et annulable",
  );
  async function chooseBorder(name) {
    await tableWorkshop
      .getByRole("button", { name: "Choisir le style de bordure", exact: true })
      .click();
    await tableWorkshop.getByRole("button", { name, exact: true }).click();
  }
  const headerRow = (n) =>
    tableWorkshop.getByRole("button", {
      name: "Sélectionner ligne " + n,
      exact: true,
    });
  const headerColumn = (n) =>
    tableWorkshop.getByRole("button", {
      name: "Sélectionner colonne " + n,
      exact: true,
    });
  const selectedCells = () => tableWorkshop.locator("td.marked").count();
  const selectEntireTable = () =>
    tableWorkshop
      .getByRole("button", {
        name: "Sélectionner tout le tableau",
        exact: true,
      })
      .click();
  // Regression from the real screen recording: full text width, no wrap,
  // no borders. Reapplying None to one column must not introduce p columns
  // / dimexpr / mbox or even a new undo entry.
  const code = () => tableWorkshop.locator(".workshop-drawer pre").innerText();
  const widthSelector = tableWorkshop.getByLabel("Largeur", { exact: true });
  await widthSelector.selectOption("linewidth");
  await selectEntireTable();
  await chooseBorder("Aucune");
  const beforeNoop = await code();
  assert.match(beforeNoop, /\\begin\{tabular\*\}\{\\linewidth\}/);
  assert.doesNotMatch(beforeNoop, /\\dimexpr|\\mbox/);
  await headerColumn(2).click();
  await chooseBorder("Aucune");
  assert.equal(await code(), beforeNoop);
  await headerRow(2).click();
  await tableWorkshop
    .getByRole("button", { name: "Bordures : Aucune", exact: true })
    .click();
  assert.equal(await code(), beforeNoop);
  await tableWorkshop.getByLabel("2,2", { exact: true }).click();
  await tableWorkshop
    .getByRole("button", { name: "Bordures : Aucune", exact: true })
    .click();
  assert.equal(await code(), beforeNoop);
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.doesNotMatch(await code(), /\\begin\{tabular\*\}/);
  await tableWorkshop.getByTitle("Ctrl+Y", { exact: true }).click();
  assert.equal(await code(), beforeNoop);
  await headerColumn(2).click();
  await chooseBorder("Grille");
  assert.notEqual(await code(), beforeNoop);
  await chooseBorder("Aucune");
  assert.equal(await code(), beforeNoop);
  // The last real action is undoable, unlike the redundant ones.
  await tableWorkshop.getByTitle("Ctrl+Z", { exact: true }).click();
  assert.notEqual(await code(), beforeNoop);
  await tableWorkshop.getByTitle("Ctrl+Y", { exact: true }).click();
  assert.equal(await code(), beforeNoop);
  // Local vertical and complete grid styles must touch only the selected cell,
  // including full text width and a non-default column alignment.
  await tableWorkshop.getByLabel("2,2", { exact: true }).click();
  await chooseBorder("Verticales");
  const localVertical = await code();
  assert.match(localVertical, /\\begin\{tabular\*\}\{\\linewidth\}/);
  assert.match(localVertical, /\\multicolumn\{1\}\{\|r\|\}/);
  assert.equal((localVertical.match(/\\multicolumn/g) ?? []).length, 1);
  assert.doesNotMatch(localVertical, /\\dimexpr|\\mbox|\\cline/);
  await chooseBorder("Grille");
  const localGrid = await code();
  assert.equal((localGrid.match(/\\multicolumn/g) ?? []).length, 1);
  assert.equal((localGrid.match(/\\cline\{2-2\}/g) ?? []).length, 2);
  const singleCellResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workshop_preview"),
    { timeout: 180000 },
  );
  await tableWorkshop
    .getByRole("button", { name: "Compiler l’aperçu", exact: true })
    .click();
  const singleCellPdf = await (await singleCellResponse).json();
  assert.equal(singleCellPdf.success, true, singleCellPdf.log);
  assert.equal(
    Buffer.from(singleCellPdf.pdf).subarray(0, 5).toString(),
    "%PDF-",
  );
  await chooseBorder("Aucune");
  assert.equal(await code(), beforeNoop);
  console.log(
    "OK · largeur du texte : une cellule, une seule multicolumn et PDF compilé",
  );
  await selectEntireTable();
  await chooseBorder("Aucune");
  await widthSelector.selectOption("natural");
  console.log(
    "OK · bordures déjà absentes : code inchangé sur largeur du texte",
  );
  // Shift+click extends same-type selections; switching header/cell types starts a fresh range.
  await headerRow(1).click();
  await headerRow(2).click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 6);
  await headerColumn(2).click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 3);
  await headerColumn(3).click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 6);
  await tableWorkshop
    .getByLabel("1,1", { exact: true })
    .click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 1);
  await tableWorkshop
    .getByLabel("1,3", { exact: true })
    .click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 3);
  await headerRow(2).click();
  await chooseBorder("Horizontales");
  await headerRow(3).click();
  await tableWorkshop
    .getByRole("button", { name: "Bordures : Horizontales", exact: true })
    .click();
  // A full rectangle selected through actual cells must produce the compact global grid.
  await tableWorkshop.getByLabel("1,1", { exact: true }).click();
  await tableWorkshop
    .getByLabel("3,3", { exact: true })
    .click({ modifiers: ["Shift"] });
  assert.equal(await selectedCells(), 9);
  await chooseBorder("Grille");
  const compact = await tableWorkshop
    .locator(".workshop-drawer pre")
    .innerText();
  assert.match(compact, /\\begin\{tabular\}\{\|l\|r\|l\|\}/);
  assert.doesNotMatch(compact, /\\multicolumn/);
  if (process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR) {
    const preview = page.waitForResponse(
      (r) => r.url().endsWith("/api/workshop_preview"),
      { timeout: 180000 },
    );
    await tableWorkshop
      .getByRole("button", { name: "Compiler l’aperçu", exact: true })
      .click();
    assert.equal((await (await preview).json()).success, true);
    await tableWorkshop.locator(".workshop-preview canvas.sheet").waitFor();
    const picker = tableWorkshop.getByRole("button", {
      name: "Choisir le style de bordure",
      exact: true,
    });
    await picker.click();
    await tableWorkshop
      .getByRole("button", { name: "Grille", exact: true })
      .waitFor();
    await page.screenshot({
      path: path.join(
        process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR,
        "compact-table-grid.png",
      ),
    });
    await picker.click();
  }

  // The same preset stays chosen when selecting another range and can be applied directly.
  await headerRow(2).click();
  await chooseBorder("Aucune");
  await headerRow(3).click();
  await tableWorkshop
    .getByRole("button", { name: "Bordures : Aucune", exact: true })
    .click();
  assert.equal(
    await tableWorkshop
      .getByRole("button", { name: "Appliquer les bordures", exact: true })
      .count(),
    0,
  );
  await selectEntireTable();
  await chooseBorder("Booktabs · publication");
  await tableWorkshop.getByLabel("En-tête").check();
  await tableWorkshop.getByLabel("1,3", { exact: true }).fill("Unité");
  // Selection and merge must preserve text from the covered cells, with explicit confirmation.
  await tableWorkshop.getByLabel("1,2", { exact: true }).click();
  await tableWorkshop
    .getByLabel("1,3", { exact: true })
    .click({ modifiers: ["Shift"] });
  await tableWorkshop
    .getByRole("button", { name: "Fusionner", exact: true })
    .click();
  await tableWorkshop
    .getByRole("button", { name: "Fusionner et conserver les textes" })
    .click();
  assert.equal(
    await tableWorkshop.getByLabel("1,3", { exact: true }).count(),
    0,
  );
  assert.match(
    await tableWorkshop.getByLabel("1,2", { exact: true }).inputValue(),
    /Valeur[\s\S]*Unité/,
  );
  await tableWorkshop
    .getByLabel("Largeur", { exact: true })
    .selectOption("linewidth");
  await tableWorkshop.getByLabel("Retour à la ligne automatique").check();
  await tableWorkshop
    .getByLabel("Légende (caption)")
    .fill("Mesures pour la recette");
  await tableWorkshop.getByLabel("Étiquette (label)").fill("tab:recette");
  const previewTable = page.waitForResponse(
    (r) => r.url().endsWith("/api/workshop_preview"),
    { timeout: 180000 },
  );
  await tableWorkshop
    .getByRole("button", { name: "Compiler l’aperçu", exact: true })
    .click();
  const tablePreview = await (await previewTable).json();
  assert.equal(tablePreview.success, true, tablePreview.log);
  assert.equal(
    Buffer.from(tablePreview.pdf).subarray(0, 5).toString(),
    "%PDF-",
  );
  async function checkCroppedPreview(workshop) {
    const preview = workshop.locator(".workshop-preview canvas.sheet");
    await preview.waitFor();
    await page.waitForFunction(() => {
      const c = document.querySelector(".workshop-preview canvas.sheet");
      return c && c.width > 30 && c.height > 10 && c.width !== 300;
    });
    const cropped = await preview.evaluate((c) => ({
      width: c.width,
      height: c.height,
    }));
    await workshop
      .getByRole("button", { name: "Page entière", exact: true })
      .click();
    await page.waitForFunction(
      (h) =>
        document.querySelector(".workshop-preview canvas.sheet").height > h,
      cropped.height,
    );
    const full = await preview.evaluate((c) => ({
      width: c.width,
      height: c.height,
    }));
    assert.ok(
      cropped.width * cropped.height < full.width * full.height * 0.8,
      "Content fit should eliminate blank article margins",
    );
    await workshop
      .getByRole("button", { name: "Contenu", exact: true })
      .click();
    await page.waitForFunction(
      (h) =>
        document.querySelector(".workshop-preview canvas.sheet").height === h,
      cropped.height,
    );
  }
  await checkCroppedPreview(tableWorkshop);
  if (process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR) {
    await tableWorkshop.locator("canvas.sheet").first().waitFor();
    await page.screenshot({
      path: path.join(
        process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR,
        "table-workshop.png",
      ),
    });
  }
  await tableWorkshop
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  await tableWorkshop
    .getByRole("button", { name: "Insérer dans main.tex", exact: true })
    .click();
  await tableWorkshop.waitFor({ state: "hidden" });

  await page.getByRole("button", { name: "Code" }).click();
  await page.getByRole("button", { name: "Dessiner en TikZ…" }).click();
  const tikzWorkshop = page.getByRole("region", {
    name: "Atelier TikZ",
    exact: true,
  });
  assert.equal(
    await tikzWorkshop
      .getByText("Sélectionnez un objet ou un connecteur.", { exact: true })
      .count(),
    0,
  );
  assert.equal(
    await tikzWorkshop
      .getByText("Choisissez une forme pour commencer", { exact: true })
      .count(),
    0,
  );
  assert.equal(
    await tikzWorkshop
      .getByText("Maj + clic : multi-sélection", { exact: true })
      .count(),
    0,
  );
  const canvas = tikzWorkshop.getByTestId("tikz-canvas");
  const area = await canvas.boundingBox();
  assert.ok(area && area.width > 300 && area.height > 150);
  await tikzWorkshop
    .getByRole("button", { name: "Rectangle", exact: true })
    .click();
  await canvas.click({
    position: { x: area.width * 0.22, y: area.height * 0.36 },
  });
  await tikzWorkshop
    .getByRole("button", { name: "Losange", exact: true })
    .click();
  await canvas.click({
    position: { x: area.width * 0.7, y: area.height * 0.4 },
  });
  const shape = tikzWorkshop.getByLabel("Forme 1 A", { exact: true });
  const second = tikzWorkshop.getByLabel("Forme 2 B", { exact: true });
  const tikzProps = tikzWorkshop.getByRole("complementary", {
    name: "Propriétés du dessin",
    exact: true,
  });
  assert.equal(
    await tikzProps.getByLabel("Forme", { exact: true }).inputValue(),
    "diamond",
  );
  assert.equal(
    await tikzProps.getByLabel("Texte", { exact: true }).inputValue(),
    "B",
  );
  await tikzWorkshop
    .getByRole("button", { name: "Connecteur", exact: true })
    .click();
  await shape.click();
  await second.click();
  const edge = tikzWorkshop.getByRole("button", {
    name: "Connecteur 1 vers 2",
    exact: true,
  });
  await edge.waitFor();
  await edge.click();
  await tikzWorkshop
    .getByRole("button", { name: "Flèche double", exact: true })
    .click();
  await tikzWorkshop
    .getByRole("button", { name: "Pointe Stealth", exact: true })
    .click();
  await tikzWorkshop
    .getByLabel("Style du trait", { exact: true })
    .selectOption("dashed");
  await tikzWorkshop.getByLabel("Libellé", { exact: true }).fill("Flux");
  await tikzWorkshop.getByLabel("Libellé", { exact: true }).press("Tab");
  await checkWorkshopPanels(
    tikzWorkshop,
    ".tikz-workshop .inspector",
    ".tikz-workshop .canvas",
  );
  console.log(
    "OK · inspecteurs indépendants, code redimensionnable et repliable",
  );
  const routeType = (name) =>
    tikzWorkshop.getByRole("button", { name, exact: true });
  const generatedCode = tikzWorkshop.locator(".workshop-drawer pre");
  const beforeHelp = await generatedCode.innerText();
  await tikzWorkshop.getByRole("button", { name: "Aide", exact: true }).click();
  await help
    .getByRole("heading", { name: "Dessiner et relier des formes" })
    .waitFor();
  await help.getByRole("button", { name: "Fermer la documentation" }).click();
  assert.equal(await generatedCode.innerText(), beforeHelp);
  console.log("OK · documentation contextuelle et retour sans perte");
  await routeType("Tracé à segments libres").click();
  assert.equal(
    await tikzWorkshop.locator("details.route-details").getAttribute("open"),
    null,
  );
  await tikzWorkshop.locator("details.route-details summary").click();
  assert.notEqual(
    await tikzWorkshop.locator("details.route-details").getAttribute("open"),
    null,
  );
  await tikzWorkshop.locator("details.route-details summary").click();
  const waypoint = tikzWorkshop.getByRole("button", {
    name: "Point du tracé 1",
    exact: true,
  });
  await waypoint.waitFor();
  const pathBefore = await generatedCode.innerText();
  const wp = await waypoint.boundingBox();
  assert.ok(wp);
  await page.mouse.move(wp.x + wp.width / 2, wp.y + wp.height / 2);
  await page.mouse.down();
  await page.mouse.move(wp.x + wp.width / 2, wp.y + wp.height / 2 + 36, {
    steps: 4,
  });
  await page.mouse.up();
  assert.notEqual(
    await generatedCode.innerText(),
    pathBefore,
    "Waypoint drag must modify generated TikZ",
  );
  await routeType("Tracé coudé à 90°").click();
  await tikzWorkshop
    .getByRole("button", { name: "Déplacer le coude", exact: true })
    .waitFor();
  await routeType("Tracé courbe de Bézier").click();
  const curveHandle = tikzWorkshop.getByRole("button", {
    name: "Poignée de courbe 1",
    exact: true,
  });
  await curveHandle.waitFor();
  const curveBefore = await generatedCode.innerText();
  assert.match(curveBefore, /controls/);
  const ch = await curveHandle.boundingBox();
  assert.ok(ch);
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2);
  await page.mouse.down();
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2 - 24, {
    steps: 4,
  });
  await page.mouse.up();
  assert.notEqual(
    await generatedCode.innerText(),
    curveBefore,
    "Bézier handle drag must modify generated TikZ",
  );
  await tikzWorkshop
    .getByRole("button", { name: "Sélectionner", exact: true })
    .click();
  await shape.click();
  const box = await shape.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 40,
    box.y + box.height / 2 + 20,
    { steps: 4 },
  );
  await page.mouse.up();
  assert.ok((await shape.boundingBox()).x > box.x + 20);
  await tikzWorkshop
    .getByRole("button", { name: "Annuler", exact: true })
    .click();
  assert.ok(Math.abs((await shape.boundingBox()).x - box.x) < 3);
  await tikzWorkshop
    .getByRole("button", { name: "Rétablir", exact: true })
    .click();
  assert.ok((await shape.boundingBox()).x > box.x + 20);
  await edge.waitFor(); // the anchored edge survives node movement and undo/redo
  const previewTikz = page.waitForResponse(
    (r) => r.url().endsWith("/api/workshop_preview"),
    { timeout: 180000 },
  );
  await tikzWorkshop
    .getByRole("button", { name: "Compiler l’aperçu", exact: true })
    .click();
  const tikzPreview = await (await previewTikz).json();
  assert.equal(tikzPreview.success, true, tikzPreview.log);
  assert.equal(Buffer.from(tikzPreview.pdf).subarray(0, 5).toString(), "%PDF-");
  await checkCroppedPreview(tikzWorkshop);
  if (process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR) {
    await tikzWorkshop.locator("canvas.sheet").first().waitFor();
    await edge.press("Enter");
    await routeType("Tracé courbe de Bézier").waitFor();
    await page.screenshot({
      path: path.join(
        process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR,
        "tikz-workshop.png",
      ),
    });
  }
  await tikzWorkshop
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  await tikzWorkshop
    .getByRole("button", { name: "Insérer dans main.tex", exact: true })
    .click();
  await tikzWorkshop.waitFor({ state: "hidden" });
  const generated = await compile();
  assert.equal(generated.success, true, generated.log);
  console.log("OK · compilation du tableau et du schéma TikZ");
  const tree = page.getByRole("navigation", { name: "Ouvrir une source" });
  const project = path.join(data, "Projets", "Mon premier article");
  const master = await readFile(path.join(project, "main.tex"), "utf8");
  assert.equal(
    (master.match(/\\input\{Tableau\/tableau\.tex\}/g) ?? []).length,
    1,
  );
  assert.equal((master.match(/\\input\{TikZ\/schema\.tex\}/g) ?? []).length, 1);
  assert.equal((master.match(/\\usepackage\{tikz\}/g) ?? []).length, 1);
  assert.match(master, /\\usepackage\{tabularx\}/);
  assert.match(master, /\\usetikzlibrary\{shapes\.geometric\}/);
  // Reopen the structured model, verify merged cells and caption, edit/save and reopen again.
  await tree
    .getByRole("button", { name: "Tableau/tableau.tab.json", exact: true })
    .click();
  await tableWorkshop.waitFor();
  assert.equal(
    await tableWorkshop.getByLabel("Légende (caption)").inputValue(),
    "Mesures pour la recette",
  );
  assert.equal(
    await tableWorkshop.getByLabel("1,3", { exact: true }).count(),
    0,
  );
  await tableWorkshop.getByLabel("2,1", { exact: true }).fill("Vérification");
  const rowHeader = (n) =>
    tableWorkshop.getByRole("button", {
      name: "Sélectionner ligne " + n,
      exact: true,
    });
  const colHeader = (n) =>
    tableWorkshop.getByRole("button", {
      name: "Sélectionner colonne " + n,
      exact: true,
    });
  const leftMarks = (r, c) =>
    tableWorkshop
      .getByLabel(r + "," + c, { exact: true })
      .locator("xpath=..")
      .locator(".border-mark.left");
  await rowHeader(2).click();
  await chooseBorder("Grille");
  await tableWorkshop
    .getByRole("button", { name: "Bordures : Grille", exact: true })
    .click();
  assert.equal(await leftMarks(2, 1).count(), 1);
  await rowHeader(3).click();
  await chooseBorder("Horizontales");
  assert.equal(await leftMarks(3, 1).count(), 0);
  await colHeader(1).click();
  await chooseBorder("Aucune");
  assert.equal(await leftMarks(2, 1).count(), 0);
  assert.equal(await leftMarks(2, 2).count(), 0); // shared edge removed by the newest column command
  await rowHeader(2).click();
  await chooseBorder("Grille");
  assert.equal(await leftMarks(2, 1).count(), 1);
  assert.equal(await leftMarks(2, 2).count(), 1); // the newest row command wins back the shared edge
  await colHeader(1).click();
  await chooseBorder("Aucune");
  assert.equal(await leftMarks(2, 1).count(), 0);
  // The native compiler must render the actual mixed scoped rules, not just UI guides.
  const scopedResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workshop_preview"),
    { timeout: 180000 },
  );
  await tableWorkshop
    .getByRole("button", { name: "Compiler l’aperçu", exact: true })
    .click();
  const scopedPdf = await (await scopedResponse).json();
  assert.equal(scopedPdf.success, true, scopedPdf.log);
  assert.equal(Buffer.from(scopedPdf.pdf).subarray(0, 5).toString(), "%PDF-");
  assert.match(
    await tableWorkshop.locator(".workshop-drawer pre").innerText(),
    /\\cline\{/,
  );
  if (process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR) {
    await tableWorkshop.locator(".workshop-preview canvas.sheet").waitFor();
    const picker = tableWorkshop.getByRole("button", {
      name: "Choisir le style de bordure",
      exact: true,
    });
    await picker.click();
    await tableWorkshop
      .getByRole("button", { name: "Grille", exact: true })
      .waitFor();
    await page.screenshot({
      path: path.join(
        process.env.LATEXED_WORKSHOP_SCREENSHOT_DIR,
        "scoped-table-borders.png",
      ),
    });
    await picker.click();
  }
  await tableWorkshop
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  await tableWorkshop.getByText(/Enregistré : Tableau\/tableau.tex/).waitFor();
  await tableWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  await tableWorkshop.waitFor({ state: "hidden" });
  await tree
    .getByRole("button", { name: "Tableau/tableau.tab.json", exact: true })
    .click();
  assert.equal(
    await tableWorkshop.getByLabel("2,1", { exact: true }).inputValue(),
    "Vérification",
  );
  assert.equal(await leftMarks(2, 1).count(), 0);
  assert.equal(await leftMarks(2, 2).count(), 0);
  const scopedModel = JSON.parse(
    await readFile(path.join(project, "Tableau", "tableau.tab.json"), "utf8"),
  );
  assert.equal(scopedModel.rows[1][0].border.style, "none");
  assert.ok(
    scopedModel.rows[1][0].border.revision >
      scopedModel.rows[1][1].border.revision,
  );
  console.log(
    "OK · bordures par ligne/colonne, priorité chronologique et réouverture",
  );
  await tableWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  // An externally modified sidecar must not be overwritten by edit/save; Save As preserves it.
  const sidecar = path.join(project, "Tableau", "tableau.tex");
  const amended =
    (await readFile(sidecar, "utf8")) +
    "\n% modification manuelle de recette\n";
  await writeFile(sidecar, amended);
  await tree
    .getByRole("button", { name: "Tableau/tableau.tab.json", exact: true })
    .click();
  await tableWorkshop.getByText(/modifié manuellement/).waitFor();
  await tableWorkshop
    .getByRole("button", { name: "Enregistrer sous", exact: true })
    .click();
  await tableWorkshop
    .getByText(/Enregistré : Tableau\/tableau-copie.tex/)
    .waitFor();
  assert.equal(await readFile(sidecar, "utf8"), amended);
  assert.ok(
    (
      await readFile(
        path.join(project, "Tableau", "tableau-copie.tab.json"),
        "utf8",
      )
    ).includes("Vérification"),
  );
  await tableWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  // A generated #21 pair containing redundant local border overrides must
  // reopen without a false manual-edit conflict, then migrate only on save.
  const oldWide = {
    model: {
      version: 2,
      name: "tableau-copie",
      environment: "tabular",
      rows: [
        [
          {
            content: "A",
          },
          {
            content: "B",
            border: {
              style: "none",
              revision: 1,
            },
          },
        ],
        [
          {
            content: "C",
          },
          {
            content: "D",
            border: {
              style: "none",
              revision: 1,
            },
          },
        ],
      ],
      format: {
        align: [],
        borders: "none",
        header: false,
        width: "linewidth",
      },
      packages: ["array"],
    },
    tex: "\\noindent\\begin{tabular}{>{\\raggedright\\arraybackslash}p{\\dimexpr(\\linewidth-3\\arrayrulewidth)/2*1-2\\tabcolsep\\relax}>{\\raggedright\\arraybackslash}p{\\dimexpr(\\linewidth-3\\arrayrulewidth)/2*1-2\\tabcolsep\\relax}}\n\\mbox{A} & \\mbox{B} \\\\\n\\mbox{C} & \\mbox{D} \\\\\n\\end{tabular}",
  };
  const wideModelPath = path.join(project, "Tableau", "tableau-copie.tab.json");
  const wideTexPath = path.join(project, "Tableau", "tableau-copie.tex");
  await writeFile(wideModelPath, JSON.stringify(oldWide.model, null, 2));
  await writeFile(wideTexPath, oldWide.tex);
  await tree
    .getByRole("button", {
      name: "Tableau/tableau-copie.tab.json",
      exact: true,
    })
    .click();
  await tableWorkshop.waitFor();
  const migrated = await code();
  assert.match(migrated, /\\begin\{tabular\*\}/);
  assert.doesNotMatch(migrated, /\\dimexpr|\\mbox/);
  assert.equal(await readFile(wideTexPath, "utf8"), oldWide.tex);
  await tableWorkshop
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  await tableWorkshop
    .getByText(/Enregistré : Tableau\/tableau-copie.tex/)
    .waitFor();
  assert.equal(await readFile(wideTexPath, "utf8"), migrated);
  assert.equal(
    JSON.parse(await readFile(wideModelPath, "utf8")).environment,
    "tabular*",
  );
  const migratedResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workshop_preview"),
    { timeout: 180000 },
  );
  await tableWorkshop
    .getByRole("button", { name: "Compiler l’aperçu", exact: true })
    .click();
  const migratedPdf = await (await migratedResponse).json();
  assert.equal(migratedPdf.success, true, migratedPdf.log);
  assert.equal(Buffer.from(migratedPdf.pdf).subarray(0, 5).toString(), "%PDF-");
  await tableWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  await tableWorkshop.waitFor({ state: "hidden" });
  console.log("OK · ancien tableau #21 compacté sans conflit ni ressaisie");
  // A *real* local grid from build #22 also migrates, without treating the old
  // verbose automatically generated source as a manually edited file.
  const priorGridModel = structuredClone(oldWide.model);
  delete priorGridModel.rows[0][1].border;
  priorGridModel.rows[1][1].border = { style: "grid", revision: 1 };
  const priorColumn =
    ">{\\raggedright\\arraybackslash}p{\\dimexpr(\\linewidth-3\\arrayrulewidth)/2*1-2\\tabcolsep\\relax}";
  const priorGridTex = [
    "\\noindent\\begin{tabular}{" + priorColumn.repeat(2) + "}",
    "\\mbox{A} & \\mbox{B} \\\\",
    "\\cline{2-2}",
    "\\multicolumn{1}{" +
      priorColumn +
      "}{\\mbox{C}} & \\multicolumn{1}{|" +
      priorColumn +
      "|}{\\mbox{D}} \\\\",
    "\\cline{2-2}",
    "\\end{tabular}",
  ].join("\n");
  await writeFile(wideModelPath, JSON.stringify(priorGridModel, null, 2));
  await writeFile(wideTexPath, priorGridTex);
  await tree
    .getByRole("button", {
      name: "Tableau/tableau-copie.tab.json",
      exact: true,
    })
    .click();
  await tableWorkshop.waitFor();
  const migratedGrid = await code();
  assert.match(migratedGrid, /\\begin\{tabular\*\}/);
  assert.match(migratedGrid, /\\multicolumn\{1\}\{\|l\|\}\{D\}/);
  assert.doesNotMatch(migratedGrid, /\\dimexpr|\\mbox/);
  await tableWorkshop
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  await tableWorkshop
    .getByText(/Enregistré : Tableau\/tableau-copie.tex/)
    .waitFor();
  assert.equal(await readFile(wideTexPath, "utf8"), migratedGrid);
  await tableWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  await tableWorkshop.waitFor({ state: "hidden" });
  console.log("OK · tableau #22 avec bordure locale migré sans conflit");

  await tree
    .getByRole("button", { name: "TikZ/schema.tikz.json", exact: true })
    .click();
  await tikzWorkshop
    .getByRole("button", { name: "Connecteur 1 vers 2", exact: true })
    .waitFor();
  const persistedEdge = tikzWorkshop.getByRole("button", {
    name: "Connecteur 1 vers 2",
    exact: true,
  });
  await persistedEdge.press("Enter");
  assert.equal(
    await routeType("Tracé courbe de Bézier").getAttribute("aria-pressed"),
    "true",
  );
  await tikzWorkshop
    .getByRole("button", { name: "Fermer l’atelier", exact: true })
    .click();
  console.log(
    "OK · ateliers v2 réouverts, dépendances uniques et TeX manuel préservé",
  );
  const imagePicker = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Importer des sources LaTeX ou des images" })
    .click();
  const picker = await imagePicker;
  assert.ok(picker.isMultiple());
  assert.ok(!(await picker.element().getAttribute("accept")).includes("pdf"));
  await picker.setFiles([
    {
      name: "figure.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X5Z8AAAAASUVORK5CYII=",
        "base64",
      ),
    },
    {
      name: "annexe.tex",
      mimeType: "text/plain",
      buffer: Buffer.from("Annexe"),
    },
  ]);
  await atelier
    .getByRole("button", { name: "Importer les 2 fichiers" })
    .click();
  await atelier.waitFor({ state: "hidden" });
  await tree.getByRole("button", { name: "figure.png", exact: true }).click();
  await atelier.locator("img").waitFor();
  await atelier.getByRole("button", { name: "Fermer l’atelier" }).click();
  await tree
    .getByRole("button", { name: "Supprimer annexe.tex", exact: true })
    .click();
  await atelier.getByRole("button", { name: "Supprimer", exact: true }).click();
  await atelier.waitFor({ state: "hidden" });
  assert.equal(
    await tree.getByRole("button", { name: "annexe.tex", exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await page.locator(".cm-panels-bottom .cm-search").waitFor();
  await page.locator(".cm-search input").first().press("Escape");
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByLabel("Apparence").selectOption("light");
  await page.getByRole("button", { name: "Réglages" }).click();
  console.log(
    "OK · ateliers dédiés, déplacement TikZ, import d’image et recherche sous le code",
  );
  if (onlyWorkshops) {
    assert.deepEqual(errors, []);
    console.log("OK · recette des ateliers limitée au cache hors ligne");
    break workshopTest;
  }

  await page.getByRole("button", { name: /^Fichier/ }).click();
  await page
    .getByRole("button", { name: "Nouveau projet", exact: true })
    .click();
  await page.getByLabel("Nom du projet").fill("Article de vérification");
  await page.getByLabel("Modèle").selectOption("article");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await page
    .getByRole("heading", { name: "Article de vérification" })
    .waitFor();
  await editor.waitFor();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByLabel("Paquets Tectonic").selectOption("offline");
  await page.getByRole("button", { name: "Réglages" }).click();
  await editor.click();
  await editor.press("Control+Home");
  await editor.press("End");
  await editor.press("Enter");
  await editor.pressSequentially("\\usepackage{siunitx}");
  const cacheMiss = await compile();
  assert.equal(
    cacheMiss.hasPdf,
    false,
    "Le test doit démarrer avec le cache de base.",
  );
  const install = page.getByRole("button", {
    name: "Télécharger les paquets et compiler",
  });
  if (!(await install.isVisible()))
    await page
      .getByRole("button", { name: "Paquets LaTeX", exact: true })
      .first()
      .click();
  const warm = page.waitForResponse(
    (r) => r.url().endsWith("/api/compile_project"),
    { timeout: 900000 },
  );
  await install.click();
  const downloaded = await (await warm).json();
  assert.equal(downloaded.success, true, downloaded.log);
  const cached = await compile();
  assert.equal(cached.success, true, cached.log);
  console.log(
    "OK · paquet siunitx absent, téléchargement puis compilation hors ligne",
  );
  await page
    .getByRole("navigation", { name: "Ouvrir une source" })
    .getByRole("button", { name: "chapitres/resultats.tex", exact: true })
    .click();
  await editor.click();
  await editor.press("Control+End");
  await editor.press("Enter");
  await editor.pressSequentially("Test de sauvegarde.");
  await page.waitForFunction(() =>
    document.querySelector(".doc-status")?.textContent?.includes("Enregistré"),
  );
  const saved = await readFile(
    path.join(
      data,
      "Projets",
      "Article de vérification",
      "chapitres",
      "resultats.tex",
    ),
    "utf8",
  );
  assert.match(saved, /Test de sauvegarde/);
  console.log("OK · édition et sauvegarde du chapitre");
  await page.getByRole("button", { name: /^Fichier/ }).click();
  const zipped = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter le projet ZIP" }).click();
  const archive = await (await zipped).path();
  await page.locator('input[accept=".zip"]').setInputFiles({
    name: "copie.zip",
    mimeType: "application/zip",
    buffer: await readFile(archive),
  });
  // The documentation contains a hidden h1. Scope the check to the actual project heading.
  await page
    .locator(".studio-top > h1")
    .filter({ hasText: /^copie-/ })
    .waitFor();
  assert.equal((await compile()).success, true);
  console.log("OK · aller-retour ZIP et compilation du projet importé");
  await page.getByRole("button", { name: /Outils de rédaction/ }).click();
  await page.getByRole("button", { name: "Coédition locale" }).click();
  const link = page.getByRole("link", { name: /Ouvrir la session/ });
  await link.waitFor();
  const shared = await link.getAttribute("href"),
    a = await browser.newPage(),
    b = await browser.newPage();
  await Promise.all([a.goto(shared), b.goto(shared)]);
  await b.locator(".cm-content").waitFor();
  await a.locator(".cm-content").click();
  await a.locator(".cm-content").press("Control+End");
  await a.locator(".cm-content").pressSequentially("% synchrone");
  await b.waitForFunction(() =>
    document.querySelector(".cm-content")?.textContent?.includes("% synchrone"),
  );
  await page.getByRole("button", { name: "Terminer", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector(".cm-content")?.textContent?.includes("% synchrone"),
  );
  console.log(
    "OK · coédition ouverte et fermée depuis le studio, texte synchronisé dans deux fenêtres",
  );
  await page.getByRole("button", { name: "Assistant local" }).click();
  await page.waitForFunction(() =>
    document.querySelector(".ai-panel")?.textContent?.includes("Ollama"),
  );
  await page.getByRole("button", { name: "Assistant local" }).click();
  await editor.click();
  await editor.press("Control+Home");
  await editor.pressSequentially("\\CommandeInconnue ");
  const bad = await compile();
  assert.equal(bad.success, false);
  await page.getByText("Dernier PDF réussi").waitFor();
  const jump = page.locator(".issue-list .issue button").first();
  await jump.click();
  assert.equal(await page.locator(".cm-issue-line").count(), 1);
  await page.setViewportSize({ width: 390, height: 800 });
  for (const n of ["Fichiers", "Source", "PDF"]) {
    await page
      .getByRole("navigation", { name: "Panneau actif" })
      .getByRole("button", { name: n, exact: true })
      .click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 1366, height: 820 });
  const demo = String.raw`\documentclass{article}
\usepackage{fontspec}
\setmainfont{Latin Modern Roman}
\begin{document}
This is is a test document ... with a repeated word.
\textbf{Bold} and \textit{Italic} and \texttt{monospace}.
\newpage
Page deux
\newpage
Page trois
\end{document}`;
  const downloads = path.join(data, "Downloads");
  await mkdir(downloads);
  const sample = path.join(downloads, "Note de cours.tex");
  await writeFile(sample, demo);
  await writeFile(path.join(downloads, "Autre.tex"), "Fichier voisin");
  for (const title of ["New Project", "New Project (1)"]) {
    await page.getByRole("button", { name: /^Fichier/ }).click();
    await page.getByRole("button", { name: "Vos projets" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Importer un .tex" }).click();
    await (await chooser).setFiles(sample);
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    await editor.waitFor();
    assert.deepEqual(await readdir(path.join(data, "Projets", title)), [
      "Note de cours.tex",
    ]);
  }
  assert.equal(await readFile(sample, "utf8"), demo);
  const rendered = await compile();
  assert.ok(rendered.success, rendered.log.slice(-600));
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas.sheet");
    if (!canvas || canvas.width < 300) return false;
    const px = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] && px[i] < 128) ink++;
    return ink > 75;
  });
  await page.getByText("Masquer les miniatures").click();
  assert.equal(await page.locator(".thumbs").count(), 0);
  await page.getByText("Afficher les miniatures").click();
  await page.locator(".thumbs button").nth(1).click();
  await page.getByText("Défilement", { exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".stage .pdf-link").length === 3 &&
      document.querySelector(".stage").scrollTop > 0,
  );
  await page
    .locator(".stage")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.waitForFunction(() =>
    document.querySelector(".bar small")?.textContent.match(/3.*3/),
  );
  await page.getByText("Pages", { exact: true }).click();
  assert.equal(await page.locator(".stage .pdf-link").count(), 1);
  assert.match(await page.locator(".pager span").innerText(), /3.*3/);
  console.log("OK · imports isolés et rendu Latin Modern Roman");
  await page.getByRole("button", { name: "Masquer les fichiers" }).click();
  assert.equal(await page.locator(".explorer").isVisible(), false);
  await page.getByRole("button", { name: "Afficher les fichiers" }).click();
  const before = await page.locator(".editor-pane").boundingBox();
  await page.locator(".pane-handle").press("ArrowRight");
  assert.ok(
    (await page.locator(".editor-pane").boundingBox()).width > before.width,
  );
  const status = page.waitForResponse((r) =>
    r.url().endsWith("/api/tool_status"),
  );
  await page.locator(".tool-trigger").click();
  assert.equal((await (await status).json()).chktex.available, true);
  await page.getByRole("button", { name: /ChkTeX · LaTeX/ }).click();
  await page.locator(".finding").first().click();
  await page.locator(".cm-issue-line").waitFor();
  await page.getByLabel("Analyseur").selectOption("harper");
  await page.locator(".finding").first().waitFor();
  await page.getByLabel("Analyseur").selectOption("compiler");
  await page.getByText("Journal complet").click();
  await page.getByRole("tab", { name: "PDF" }).click();
  await page.locator("canvas.sheet").waitFor();
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("button", { name: "Lint logs", exact: true }).click();
  await page.getByLabel("Analyseur").selectOption("chktex");
  await page.locator(".finding").first().click();
  await page.locator(".cm-issue-line").waitFor();
  console.log(
    "OK · volets redimensionnables, détection, ChkTeX, Harper et navigation mobile",
  );
  assert.deepEqual(errors, []);
  console.log("OK · erreur cliquable, PDF conservé et trois vues mobiles");
} finally {
  await browser?.close();
  server.kill();
  await rm(data, { recursive: true, force: true });
}
// Validate lexical autocomplete in a fresh, isolated Studio as part of the existing Windows workflow.
await import("./test-workshop-safety.mjs");
if (!onlyWorkshops) await import("./test-completion.mjs");
