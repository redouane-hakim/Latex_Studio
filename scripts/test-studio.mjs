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
try {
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
  await page.getByRole("button", { name: "Code" }).click();
  await page.getByRole("button", { name: "Créer un tableau…" }).click();
  const atelier = page.getByRole("dialog");
  await atelier.getByRole("button", { name: "Colonne", exact: true }).click();
  const cell = atelier.getByLabel("2,2", { exact: true });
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
    await atelier.getByLabel("3,3", { exact: true }).inputValue(),
    "kg",
  );
  const alignment = atelier.getByRole("combobox", { name: /Colonne 2/ });
  assert.equal(await alignment.inputValue(), "l");
  await alignment.selectOption("r");
  await atelier.getByLabel("Bordures").selectOption("grid");
  await atelier.getByLabel("En-tête").check();
  await atelier.getByLabel("1,3", { exact: true }).fill("Unité");
  await atelier.getByRole("button", { name: "Créer et insérer" }).click();
  await atelier.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Code" }).click();
  await page.getByRole("button", { name: "Dessiner en TikZ…" }).click();
  const canvas = atelier.getByRole("button", { name: /Placer une forme/ });
  await canvas.click({ position: { x: 80, y: 60 } });
  await canvas.click({ position: { x: 200, y: 100 } });
  await atelier.getByRole("button", { name: "Déplacer une forme" }).click();
  await atelier.getByLabel("Forme 1 A").click();
  await canvas.click({ position: { x: 300, y: 80 } });
  const shape = atelier.getByLabel("Forme 1 A");
  const box = await shape.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 60,
    box.y + box.height / 2 + 40,
  );
  await page.mouse.up();
  assert.ok((await shape.boundingBox()).x > box.x + 40);
  await atelier.getByLabel("Sens").selectOption("<->");
  await atelier.getByLabel("Pointillés").check();
  await atelier.getByText("Code LaTeX").click();
  assert.match(
    await atelier.locator("pre").innerText(),
    /<->,line width=0.6pt,dashed/,
  );
  await atelier.getByRole("button", { name: "Créer et insérer" }).click();
  await atelier.waitFor({ state: "hidden" });
  const generated = await compile();
  assert.equal(generated.success, true, generated.log);
  console.log("OK · compilation du tableau et du schéma TikZ");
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
  const tree = page.getByRole("navigation", { name: "Ouvrir une source" });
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
  await page.waitForFunction(() =>
    document.querySelector("h1")?.textContent?.startsWith("copie-"),
  );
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
await import("./test-completion.mjs");
