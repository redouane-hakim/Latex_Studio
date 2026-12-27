import { test, expect } from '@playwright/test';
test('ouvre un projet, édite et conserve une ressource avant compilation', async ({ page }) => {
  const pdf = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('./fixture.pdf', import.meta.url), 'base64'),
  );
  await page.addInitScript((sample) => {
    const files: Record<string, string> = { 'main.tex': '\\section{Introduction}' };
    let master = 'main.tex';
    const ipc = async (cmd: string, args: Record<string, unknown> = {}) => {
      const name = String(args.name);
      switch (cmd) {
        case 'plugin:event|listen':
          return 1;
        case 'app_info':
          return { name: 'LaTeXed', version: 'test', languages: [] };
        case 'engine_status':
          return { available: true, version: 'test' };
        case 'recent_projects':
          return [];
        case 'new_project':
          files['rapport.tex'] = 'Autre document';
          return { name: master };
        case 'set_master':
          master = name;
          return { name };
        case 'restore':
          return null;
        case 'choose_source_file':
          return { name: 'main.tex' };
        case 'files':
          return Object.keys(files);
        case 'session_tabs':
          return args.value ?? { active: '', tabs: [] };
        case 'load':
          return files[name];
        case 'save':
          files[name] = String(args.content);
          return;
        case 'workshop_write': {
          const entries = args.files as Array<{
            name: string;
            original: string | null;
            content: string;
          }>;
          if (entries.some((entry) => (files[entry.name] ?? null) !== entry.original)) {
            throw Error('Conflit fichier');
          }
          for (const entry of entries) files[entry.name] = entry.content;
          return null;
        }
        case 'workshop_preview':
          return {
            success: true,
            pdf: Array.from(Uint8Array.from(atob(sample), (c) => c.charCodeAt(0))),
            log: '',
          };
        case 'read_pdf':
          return Uint8Array.from(atob(sample), (c) => c.charCodeAt(0)).buffer;
        case 'compile_project':
          return {
            job: args.job,
            success: true,
            hasPdf: true,
            durationMs: 1,
            diagnostics: [],
            log: files['main.tex'],
          };
        default:
          throw Error(cmd);
      }
    };
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: ipc,
      },
    });
  }, pdf);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Vos projets' })).toBeVisible();
  await page.getByRole('button', { name: 'Nouveau projet' }).click();
  await page.getByLabel('Nom du projet').fill('Essai');
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(page.locator('.cm-content')).toContainText('Introduction');
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByLabel('Fichier maître').selectOption('rapport.tex');
  await expect(page.locator('.cm-content')).toContainText('Autre document');
  await page.getByRole('button', { name: /^Fichier/ }).click();
  await page.getByRole('button', { name: 'Vos projets' }).click();
  await page.getByRole('button', { name: 'Ouvrir un .tex' }).click();
  await expect(page.locator('.cm-content')).toContainText('Introduction');
  await page.getByRole('button', { name: /Outils de rédaction/ }).click();
  await page.getByRole('button', { name: 'Atelier Tableau', exact: true }).click();
  const workshop = page.getByRole('region', { name: 'Atelier Tableau', exact: true });
  await workshop.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await workshop.getByRole('button', { name: 'Insérer dans main.tex', exact: true }).click();
  await expect(workshop).toBeHidden();
  await expect(page.locator('.cm-content')).toContainText('Tableau/tableau.tex');
  await page.getByRole('button', { name: /Compiler/ }).click();
  await expect(page.getByText(/Compilation réussie/)).toBeVisible();
  await expect(page.locator('canvas.sheet')).toBeVisible();
  await expect
    .poll(() => page.locator('canvas.sheet').evaluate((c) => (c as HTMLCanvasElement).width))
    .toBeGreaterThan(300);
  await page
    .getByRole('navigation', { name: 'Ouvrir une source' })
    .getByRole('button', { name: 'Tableau/tableau.tex', exact: true })
    .click();
  await expect(page.locator('.cm-content')).toContainText('begin{tabular}');
});
