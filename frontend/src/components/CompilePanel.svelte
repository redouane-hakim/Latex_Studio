<script lang="ts">
  import Icon from './Icon.svelte';
  import HelpCenter from './HelpCenter.svelte';
  import { onMount } from 'svelte';
  import {
    cancelCompilation,
    chooseSourceFile,
    compileProject,
    engineStatus,
    isDesktop,
    readPdf,
    type CompileResult,
    type EngineStatus,
  } from '../lib/api';
  import { baseName, describeError } from '../lib/format';
  import { i18n } from '../lib/i18n.svelte';
  import PdfPreview from './PdfPreview.svelte';

  import { getCurrentWindow } from '@tauri-apps/api/window';
  import {
    invoke,
    localStudio,
    setProject,
    download as downloadFile,
    fileBase64,
  } from '../lib/transport';
  import { parseSyncTex, type Mark } from '../lib/synctex';
  import Projects from './Projects.svelte';
  import ToolMenu from './ToolMenu.svelte';
  import LintPanel from './LintPanel.svelte';
  let texInput: HTMLInputElement;
  let collapsed = $state(false),
    split = $state(51),
    activeFile = $state('');
  let grid = $state<HTMLDivElement>();
  function resize(e: PointerEvent) {
    if (
      !grid ||
      !(e.currentTarget instanceof HTMLElement) ||
      !e.currentTarget.hasPointerCapture(e.pointerId)
    )
      return;
    const bounds = grid.getBoundingClientRect();
    const side = grid.querySelector('.explorer')?.getBoundingClientRect().width ?? 0;
    const offset = i18n.direction === 'rtl' ? bounds.right - e.clientX : e.clientX - bounds.left;
    split = Math.max(33, Math.min(67, Math.round((100 * (offset - side)) / (bounds.width - side))));
  }
  function resizeKey(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const increment = e.key === 'ArrowLeft' ? -2 : 2;
      split = Math.max(
        33,
        Math.min(67, split + (i18n.direction === 'rtl' ? -increment : increment)),
      );
    }
  }

  let toolsVisible = $state(false),
    previewTab = $state('pdf'),
    provider = $state(localStudio ? 'chktex' : 'harper'),
    lintVersion = $state(0);
  function closeMenus() {
    toolsVisible = false;
    fileMenu = false;
  }
  function openLogs(next = provider) {
    closeMenus();
    panel = '';
    previewTab = 'lint';
    provider = next;
    mobilePane = 'pdf';
    if (layout === 'source') layout = 'split';
    lintVersion++;
  }
  function toolAction(name: string) {
    closeMenus();
    if (name === 'packages') {
      menus('packages');
      return;
    }
    if (['chktex', 'harper', 'compiler'].includes(name)) {
      openLogs(name);
      return;
    }
    toSource();
    editor?.tool(name);
  }
  function dismiss(e: PointerEvent) {
    if (e.target instanceof Element && !e.target.closest('.menu-wrap,.tool-menu,.tool-trigger'))
      closeMenus();
  }

  import { LANGUAGES, isLanguage } from '../lib/i18n-core';
  let { theme = $bindable('dark') }: { theme?: string } = $props();
  let home = $state(isDesktop()),
    fileMenu = $state(false),
    layout = $state('split'),
    engineChoice = $state('tectonic'),
    policy = $state('auto'),
    mobilePane = $state('source');
  let configReady = $state(false);
  type Config = {
    theme: string;
    layout: string;
    engine: string;
    packages: string;
    automatic: boolean;
  };
  let settingsPending: Promise<unknown> = Promise.resolve();
  function persist() {
    if (!localStudio || !configReady || !project?.id) return;
    const id = project.id,
      value = { theme, layout, engine: engineChoice, packages: policy, automatic };
    settingsPending = settingsPending
      .catch(() => {})
      .then(() => invoke('save_project_settings', { value }, id))
      .catch((e) => {
        failure = String(e);
      });
  }
  async function showProjects() {
    if (workshopOpen && !(await editor?.closeWorkshop())) return;
    try {
      await editor?.flush();
      home = true;
      panel = '';
      fileMenu = false;
      recent = await invoke<ProjectInfo[]>('recent_projects');
    } catch (e) {
      failure = String(e);
    }
  }
  function menus(key: string) {
    closeMenus();
    toggle(key);
  }
  function toSource() {
    mobilePane = 'source';
    if (layout === 'pdf') layout = 'split';
  }
  function go(d: { file: string; line: number }) {
    toSource();
    void editor?.jump(d.file, d.line, true).catch((e) => (failure = String(e)));
  }
  let marks = $state.raw<Mark[]>([]),
    preview = $state<PdfPreview>();
  function locate(file: string, line: number) {
    const rows = marks.filter((m) => m.file === file || m.file.endsWith('/' + file));
    const nearest = rows.reduce<Mark | undefined>(
      (a, b) => (!a || Math.abs(b.line - line) < Math.abs(a.line - line) ? b : a),
      undefined,
    );
    if (nearest) {
      previewTab = 'pdf';
      mobilePane = 'pdf';
      if (layout === 'source') layout = 'split';
      preview?.show(nearest.page);
    } else failure = 'Aucune correspondance SyncTeX.';
  }
  import Editor from './Editor.svelte';
  let editor = $state<Editor>();
  let workshopOpen = $state(false);
  let revision = $state(0);
  const desktop = isDesktop();

  let engine = $state<EngineStatus | null>(null);
  let sourceName = $state<string | null>(null);
  let result = $state<CompileResult | null>(null);
  let failure = $state<string | null>(null);
  let pdf = $state.raw<ArrayBuffer | null>(null);
  let activeJob = $state<number | null>(null);
  let restoring = $state(true);
  let automatic = $state(false),
    queued = false;
  function saved() {
    if (automatic && !opening && !workshopOpen) {
      if (activeJob !== null) queued = true;
      else void compile();
    }
  }
  let shortcut = $state(localStorage.getItem('latexed.compileKey') ?? 'Enter');
  $effect(() => {
    localStorage.setItem('latexed.compileKey', shortcut);
  });
  function keypress(event: KeyboardEvent) {
    if (document.querySelector('dialog.help-center[open]')) return;
    if (event.key === 'Escape') {
      panel = '';
      closeMenus();
    }
    if (home || workshopOpen) return;
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      openLogs();
      return;
    }
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key === shortcut &&
      sourceName &&
      activeJob === null
    ) {
      event.preventDefault();
      void compile();
    }
  }
  type ProjectInfo = {
    name: string;
    id?: string;
    project?: string;
    directory?: string;
    opened?: number;
    direct?: boolean;
  };
  let project = $state<ProjectInfo | null>(null),
    recent = $state<ProjectInfo[]>([]);
  let panel = $state(''),
    title = $state(''),
    template = $state('note'),
    opening = $state(false),
    preparing = $state(false),
    progress = $state('');
  let lastJob = 0;
  let zipInput: HTMLInputElement;
  let errorKind = $state(''),
    hasOlder = $state(false);
  let masters = $state<string[]>([]);
  function toggle(key: string) {
    panel = panel === key ? '' : key;
    if (panel === 'settings' && sourceName && desktop) {
      void invoke<string[]>('files')
        .then((all) => (masters = all.filter((s) => s.toLowerCase().endsWith('.tex'))))
        .catch((e) => (failure = String(e)));
    }
  }
  async function apply(next: ProjectInfo, landing = false) {
    await settingsPending;
    configReady = false;
    fileMenu = false;
    home = landing;
    previewTab = 'pdf';
    toolsVisible = false;
    setProject(next.id ?? '');
    project = next;
    sourceName = next.name;
    revision++;
    result = null;
    pdf = null;
    marks = [];
    failure = null;
    hasOlder = false;
    errorKind = '';
    panel = '';
    if (localStudio) {
      const conf = await invoke<Config>('project_settings', {}, next.id);
      theme = conf.theme;
      layout = conf.layout;
      engineChoice = conf.engine;
      policy = conf.packages;
      automatic = conf.automatic;
      mobilePane = layout === 'pdf' ? 'pdf' : 'source';
      configReady = true;
    }
    if (desktop)
      void invoke<ProjectInfo[]>('recent_projects')
        .then((r) => (recent = r))
        .catch(() => {});
  }
  async function change(action: () => Promise<ProjectInfo | null>) {
    if (opening || compiling || (workshopOpen && !(await editor?.closeWorkshop()))) return;
    opening = true;
    failure = null;
    try {
      await editor?.flush();
      const p = await action();
      if (p) await apply(p);
    } catch (e) {
      failure = describeError(e, (k) => i18n.t(k));
    } finally {
      opening = false;
    }
  }
  async function create() {
    await change(() => invoke('new_project', { title, template }));
    if (!home) title = '';
  }
  async function archive() {
    try {
      await editor?.flush();
      const bytes = await invoke<ArrayBuffer>('export_zip');
      downloadFile(bytes, (project?.project ?? 'projet') + '.zip', 'application/zip');
      panel = '';
    } catch (e) {
      failure = String(e);
    }
  }
  async function importArchive(file: File) {
    await change(async () =>
      invoke('import_zip', {
        title: file.name.replace(/\.zip$/i, '') + '-' + Date.now().toString(36),
        bytes: await fileBase64(file),
      }),
    );
  }
  function classify(log: string, online: boolean) {
    if (
      /network|dns|connect|timed out|proxy|TLS|download failed|http (?:403|404|5\d+)/i.test(log) &&
      online
    )
      return 'netError';
    if (
      /only.cached|not cached|not found|not available|not.*cache|not.*bundle|support files|cannot open|couldn.t open|could not find|could not open/i.test(
        log,
      )
    )
      return online ? 'sourceError' : 'pkgError';
    return 'sourceError';
  }

  const compiling = $derived(activeJob !== null);

  onMount(() => {
    if (desktop) {
      const close = localStudio
        ? Promise.resolve(() => {})
        : getCurrentWindow()
            .onCloseRequested(async (event) => {
              // Prevent native close synchronously; destroy only after user choice and successful flush.
              event.preventDefault();
              try {
                if (workshopOpen && !(await editor?.closeWorkshop())) return;
                await editor?.flush();
                await getCurrentWindow().destroy();
              } catch (e) {
                failure = String(e);
              }
            })
            .catch(() => () => {});
      const startup = localStudio
        ? invoke<ProjectInfo | null>('restore')
        : invoke<ProjectInfo[]>('recent_projects').then((items) => {
            recent = items;
            return null;
          });
      void startup
        .then((file) => {
          if (file) return apply(file, localStudio && !file.direct);
        })
        .catch((e) => (failure = String(e)))
        .finally(() => (restoring = false));
      void engineStatus()
        .then((status) => (engine = status))
        .catch(() => (engine = { available: false, version: null, message: null }));
      return () => {
        void close.then((unlisten) => unlisten());
      };
    }
  });

  async function choose() {
    if (localStudio) {
      panel = '';
      closeMenus();
      texInput.click();
      return;
    }
    await change(() => chooseSourceFile());
  }
  async function compile(
    online = localStudio && engineChoice === 'tectonic' && policy === 'auto',
  ): Promise<void> {
    if (compiling || opening || !sourceName || workshopOpen) return;
    closeMenus();
    preparing = online;
    progress =
      !localStudio && online
        ? 'Tectonic vérifie les paquets et télécharge les ressources manquantes…'
        : '';
    if (panel !== 'packages') panel = '';
    errorKind = '';
    hasOlder = false;
    const job = ++lastJob;
    activeJob = job;
    failure = null;
    result = null;
    const started = Date.now();
    const poll = localStudio
      ? setInterval(() => {
          void invoke<string>('build_progress')
            .then((t) => {
              if (activeJob === job) progress = t;
            })
            .catch(() => {});
        }, 650)
      : setInterval(() => {
          if (activeJob !== job) return;
          const seconds = Math.floor((Date.now() - started) / 1000);
          const label = online ? 'Vérification des paquets et compilation' : 'Compilation locale';
          progress = label + ' · ' + sourceName + ' · ' + seconds + ' s';
        }, 1000);
    try {
      await editor?.flush();
      await settingsPending;
      const outcome = await compileProject(job, online);
      result = outcome;
      if (!automatic || previewTab !== 'lint') previewTab = 'pdf';
      else if (provider === 'compiler') lintVersion++;
      if (!outcome.success) {
        errorKind = classify(outcome.log, online);
        hasOlder = !!pdf;
        panel = '';
        mobilePane = 'pdf';
        if (layout === 'source') layout = 'split';
      }
      if (outcome.hasPdf) {
        if (layout === 'source' && !automatic) layout = 'split';
        mobilePane = 'pdf';
        pdf = await readPdf(job);
        if (online) panel = '';
        marks = [];
        try {
          const bytes = await invoke<ArrayBuffer>('read_synctex', { job });
          const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
          marks = parseSyncTex(await new Response(stream).text());
        } catch {
          marks = [];
        }
      }
    } catch (error) {
      failure = describeError(error, (key) => i18n.t(key));
      hasOlder = !!pdf;
    } finally {
      clearInterval(poll);
      preparing = false;
      activeJob = null;
      if (queued) {
        queued = false;
        if (automatic) void compile();
      }
    }
  }

  async function cancel(): Promise<void> {
    if (activeJob !== null) {
      await cancelCompilation(activeJob).catch(() => undefined);
    }
  }

  const heading = $derived(project?.project ?? sourceName ?? 'LaTeXed');
  const lastStatus = $derived(
    compiling
      ? i18n.t(preparing ? 'studio.installing' : 'compile.compiling')
      : (failure ??
          (result
            ? i18n.t(result.success ? 'compile.success' : 'compile.failure', {
                ms: result.durationMs,
              })
            : i18n.t('studio.idle'))),
  );
</script>

<svelte:window onpointerdown={dismiss} onkeydown={keypress} />
{#if !home}
  <header class="studio-top">
    <span class="brand"><b>λ</b><strong>LaTeXed</strong></span>
    <div class="menu-wrap">
      <button
        aria-expanded={fileMenu}
        onclick={() => {
          toolsVisible = false;
          panel = '';
          fileMenu = !fileMenu;
        }}
      >
        Fichier <Icon name="down" />
      </button>
      {#if fileMenu}<div class="menu-sheet">
          {#if desktop}<button disabled={compiling || opening} onclick={() => void showProjects()}>
              <Icon name="grid" /> Vos projets
            </button>{/if}
          <button
            onclick={() => {
              fileMenu = false;
              menus('new');
            }}
          >
            <Icon name="folderPlus" /> Nouveau projet
          </button>{#if localStudio}<button
              onclick={() => {
                fileMenu = false;
                void change(() => invoke('choose_folder'));
              }}
            >
              <Icon name="folder" /> Ouvrir un dossier
            </button>{/if}
          <button
            onclick={() => {
              if (localStudio) void choose();
              else {
                fileMenu = false;
                void choose();
              }
            }}
          >
            <Icon name="file" />{localStudio ? 'Importer un fichier .tex' : i18n.t('studio.open')}
          </button>{#if localStudio}<button
              onclick={() => {
                fileMenu = false;
                zipInput.click();
              }}
            >
              <Icon name="upload" /> Importer un ZIP
            </button><button
              onclick={() => {
                fileMenu = false;
                void archive();
              }}
            >
              <Icon name="download" /> Exporter le projet ZIP
            </button>{/if}
        </div>{/if}
    </div>
    <button
      disabled={workshopOpen}
      onclick={() => {
        toSource();
        editor?.menu('code');
      }}
    >
      Code <Icon name="down" />
    </button>
    <button
      class="tool-trigger"
      aria-label={i18n.t('studio.tools')}
      aria-expanded={toolsVisible}
      onclick={() => {
        panel = '';
        fileMenu = false;
        toolsVisible = !toolsVisible;
      }}
    >
      Outils <Icon name="down" />
    </button>
    {#if toolsVisible}<ToolMenu action={toolAction} close={closeMenus} />{/if}
    <button title="Réglages" aria-label="Réglages" onclick={() => menus('settings')}>
      <Icon name="settings" />
    </button>
    <button
      class="tree-switch"
      aria-pressed={!collapsed}
      aria-label={collapsed ? 'Afficher les fichiers' : 'Masquer les fichiers'}
      title={collapsed ? 'Afficher les fichiers' : 'Masquer les fichiers'}
      onclick={() => (collapsed = !collapsed)}
    >
      <span></span>
    </button>
    {#if !workshopOpen}<HelpCenter />{/if}
    <h1 title={heading}>{heading}</h1>
    <button class="package-btn" onclick={() => menus('packages')}>
      {i18n.t('studio.packages')}
    </button>
    {#if compiling}<button class="run" onclick={cancel}>
        <Icon name="stop" />
        {i18n.t('compile.cancel')}
      </button>{:else}<button
        class="run"
        disabled={!sourceName || opening || restoring || workshopOpen}
        onclick={() => compile()}
      >
        <Icon name="play" />
        {i18n.t('compile.compile')}
      </button>{/if}
  </header>
{:else}<Projects
    portable={localStudio}
    projects={recent}
    open={(p) => change(() => invoke('open_recent', { id: p.id }))}
    create={() => menus('new')}
    upload={() => zipInput.click()}
    pick={choose}
    folder={() => change(() => invoke('choose_folder'))}
  />{/if}
<input
  hidden
  type="file"
  accept=".tex"
  bind:this={texInput}
  onchange={(e) => {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (f)
      void change(async () =>
        invoke('import_single', { name: f.name, bytes: await fileBase64(f) }),
      );
  }}
/>
<input
  hidden
  type="file"
  accept=".zip"
  bind:this={zipInput}
  onchange={(e) => {
    const f = e.currentTarget.files?.[0];
    if (f) void importArchive(f);
    e.currentTarget.value = '';
  }}
/>
{#if panel && panel !== 'log'}
  <section
    class="drawer"
    class:preferences={panel === 'settings'}
    class:home-drawer={home}
    aria-label={i18n.t(
      panel === 'settings'
        ? 'studio.settings'
        : panel === 'packages'
          ? 'studio.packages'
          : 'studio.project',
    )}
  >
    <button
      class="close"
      title={i18n.t('studio.close')}
      aria-label={i18n.t('studio.close')}
      onclick={() => (panel = '')}
    >
      <Icon name="close" />
    </button>
    {#if panel === 'new'}
      <h2>{i18n.t('studio.new')}</h2>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label>
          {i18n.t('studio.title')}<input
            required={localStudio}
            placeholder="New Project"
            maxlength="70"
            bind:value={title}
          />
        </label>
        {#if localStudio}<label>
            {i18n.t('studio.template')}<select bind:value={template}>
              {#each ['note', 'article', 'arabic'] as key (key)}<option value={key}>
                  {i18n.t('studio.' + key)}
                </option>{/each}
            </select>
          </label>{:else}<p>
            Un dossier avec main.tex sera créé dans Documents / LaTeXed Studio.
          </p>{/if}
        <button class="solid" disabled={opening || (localStudio && !title.trim())}>
          {i18n.t('studio.create')}
        </button>
      </form>
    {:else if panel === 'open'}
      <h2>{i18n.t('studio.project')}</h2>
      <div class="actions">
        <button disabled={opening} onclick={choose}>{i18n.t('compile.chooseFile')}</button><button
          onclick={() => zipInput.click()}
          disabled={opening}
        >
          {i18n.t('studio.import')}
        </button>
        <button onclick={archive} disabled={!sourceName || opening}>
          {i18n.t('studio.archive')}
        </button>
      </div>
      {#if recent.length}<h3>{i18n.t('studio.recent')}</h3>
        <div class="actions">
          {#each recent as p (p.id)}<button
              title={p.directory}
              disabled={opening}
              onclick={() => change(() => invoke('open_recent', { id: p.id }))}
            >
              {p.project}
            </button>{/each}
        </div>{/if}
    {:else if panel === 'packages'}
      <h2>{i18n.t('studio.packages')}</h2>
      <p>
        {engineChoice === 'tectonic'
          ? 'Les dépendances publiques du document maître sont téléchargées à la demande et conservées sur ce poste.'
          : 'Ce moteur utilise les paquets de votre distribution TeX locale.'}
      </p>
      <div class="actions">
        <button
          class="solid"
          disabled={!sourceName || compiling || opening || engineChoice !== 'tectonic'}
          onclick={() => compile(true)}
        >
          {i18n.t('studio.install')}
        </button><span class="muted">{engine?.version ?? i18n.t('compile.engineMissing')}</span>
      </div>
      {#if preparing}<p role="status">{i18n.t('studio.installing')}</p>
        <pre>{progress.split('\n').filter(Boolean).slice(-3).join('\n')}</pre>{/if}
    {:else if panel === 'settings'}
      <h2>{i18n.t('studio.settings')}</h2>
      <div class="settings-group">
        <h3>Interface</h3>
        <label>
          Apparence<select bind:value={theme} onchange={() => queueMicrotask(persist)}>
            <option value="dark">Sombre</option><option value="light">Claire</option><option
              value="system"
            >
              Système
            </option>
          </select>
        </label><label>
          Langue<select
            value={i18n.language}
            onchange={(e) => {
              if (isLanguage(e.currentTarget.value)) i18n.set(e.currentTarget.value);
            }}
          >
            {#each LANGUAGES as lang (lang)}<option value={lang}>
                {i18n.t('language.' + lang)}
              </option>{/each}
          </select>
        </label>{#if localStudio}<label>
            Disposition<select
              bind:value={layout}
              onchange={() =>
                queueMicrotask(() => {
                  mobilePane = layout === 'pdf' ? 'pdf' : 'source';
                  persist();
                })}
            >
              <option value="split">Source et PDF</option><option value="source">
                Source seule
              </option><option value="pdf">PDF seul</option>
            </select>
          </label>{/if}
      </div>
      <div class="settings-group">
        <h3>Compilation</h3>
        <label>
          <input
            type="checkbox"
            bind:checked={automatic}
            onchange={() => queueMicrotask(persist)}
          />{i18n.t('editor.auto')}
        </label><label>
          {i18n.t('studio.ctrl')}
          <select bind:value={shortcut}>
            <option value="Enter">Ctrl + Enter</option><option value="F9">Ctrl + F9</option>
          </select>
        </label>{#if localStudio}<label>
            Moteur LaTeX<select bind:value={engineChoice} onchange={() => queueMicrotask(persist)}>
              <option value="tectonic">Tectonic (inclus)</option><option value="pdflatex">
                pdfLaTeX (installé sur le poste)
              </option><option value="xelatex">XeLaTeX (installé sur le poste)</option><option
                value="lualatex"
              >
                LuaLaTeX (installé sur le poste)
              </option>
            </select>
          </label><label>
            Paquets Tectonic<select bind:value={policy} onchange={() => queueMicrotask(persist)}>
              <option value="auto">Télécharger si nécessaire</option><option value="offline">
                Cache hors ligne
              </option>
            </select>
          </label>{/if}{#if masters.length}<label>
            {i18n.t('studio.master')}
            <select
              value={sourceName}
              disabled={compiling || opening}
              onchange={(e) => {
                const name = e.currentTarget.value;
                void change(() => invoke('set_master', { name }));
              }}
            >
              {#each masters as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>{/if}
      </div>
      {#if project?.directory}<p>{i18n.t('studio.folder')} · <bdi>{project.directory}</bdi></p>{/if}
    {/if}
  </section>{/if}
{#if failure}<div class="problembar" role="alert">
    {failure ?? i18n.t('studio.' + errorKind)}
    {#if result}<button onclick={() => openLogs('compiler')}>
        {i18n.t('studio.journal')}
      </button>{/if}
  </div>{/if}
{#if !home && sourceName}
  <nav class="mobile-switch" aria-label="Panneau actif">
    {#each [['files', 'Fichiers'], ['source', 'Source'], ['pdf', 'PDF']] as item (item[0])}<button
        disabled={workshopOpen && item[0] === 'pdf'}
        aria-pressed={mobilePane === item[0] && (item[0] !== 'pdf' || previewTab === 'pdf')}
        onclick={() => {
          mobilePane = item[0] ?? 'source';
          if (item[0] === 'pdf') previewTab = 'pdf';
        }}
      >
        {item[1]}
      </button>{/each}
    <button
      disabled={workshopOpen}
      aria-pressed={mobilePane === 'pdf' && previewTab === 'lint'}
      onclick={() => {
        if (previewTab === 'lint') mobilePane = 'pdf';
        else openLogs();
      }}
    >
      Lint logs
    </button>
  </nav>
  <div
    class="work-grid"
    bind:this={grid}
    class:collapsed
    style:--source-size={split + 'fr'}
    style:--preview-size={100 - split + 'fr'}
    data-layout={layout}
    data-workshop={workshopOpen}
    data-mobile={mobilePane}
  >
    {#key revision}<Editor
        main={sourceName}
        log={result?.log ?? ''}
        onactive={(file) => {
          activeFile = file;
        }}
        onopenfile={toSource}
        onworkshop={(value) => {
          workshopOpen = value;
          if (value) toSource();
        }}
        onsaved={saved}
        onlocate={locate}
        bind:this={editor}
      />{/key}
    <button
      class="pane-handle"
      aria-label="Ajuster la largeur de la source"
      title="Glisser ou utiliser les flèches pour redimensionner. Double-clic pour réinitialiser."
      onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onpointermove={resize}
      onkeydown={resizeKey}
      ondblclick={() => (split = 51)}
    ></button>
    <section class="pdf-pane">
      <div class="pane-label">
        <div class="preview-tabs" role="tablist" aria-label="Aperçu et diagnostics">
          <button
            role="tab"
            aria-selected={previewTab === 'pdf'}
            onclick={() => {
              previewTab = 'pdf';
              mobilePane = 'pdf';
            }}
          >
            PDF
          </button>
          <button
            role="tab"
            aria-selected={previewTab === 'lint'}
            onclick={() => {
              if (previewTab !== 'lint') openLogs();
            }}
          >
            Lint logs
          </button>
        </div>
        <button
          disabled={!pdf}
          onclick={() => {
            if (pdf)
              downloadFile(
                pdf,
                (sourceName ?? 'main').replace(/\.tex$/i, '.pdf'),
                'application/pdf',
              );
          }}
        >
          {i18n.t('studio.pdf')}
          <Icon name="download" />
        </button>
      </div>
      {#if previewTab === 'lint'}{#key lintVersion + ':' + activeFile}<LintPanel
            {editor}
            bind:provider
            {result}
            {go}
          />{/key}{/if}
      <div class="pdf-content" hidden={previewTab !== 'pdf'}>
        {#if compiling}<div class="build-progress" role="status">
            <strong>{i18n.t('compile.compiling')}</strong><span>
              {progress.trim().split('\n').filter(Boolean).at(-1) ?? 'Préparation du document…'}
            </span>
          </div>{/if}
        {#if result && !result.success}<section
            class="issue-list"
            aria-label="Erreurs de compilation"
          >
            <h2>Compilation interrompue</h2>
            {#each result.diagnostics
              .filter((d) => d.severity === 'error')
              .slice(0, 12) as d, i (i)}<div class="issue">
                <strong>
                  {d.message}
                </strong>{#if d.location && editor?.canOpen(d.location.file)}<button
                    onclick={() => {
                      if (d.location) go(d.location);
                    }}
                  >
                    <Icon name="open" />
                    {baseName(d.location.file)} · ligne {d.location.line}
                  </button>{/if}
              </div>{:else}<p>{i18n.t('studio.' + errorKind)}</p>{/each}
            <div class="actions">
              {#if engineChoice === 'tectonic'}<button onclick={() => menus('packages')}>
                  Paquets LaTeX
                </button>{/if}<button onclick={() => openLogs('compiler')}>Journal détaillé</button>
            </div>
          </section>{/if}
        {#if hasOlder}<div class="last-pdf">{i18n.t('studio.oldPdf')}</div>{/if}
        <PdfPreview
          data={pdf}
          bind:this={preview}
          {marks}
          onsource={(m) => {
            void editor?.jump(m.file, m.line).catch((e) => (failure = String(e)));
          }}
        />
      </div>
    </section>
  </div>
{:else if !home}<div class="welcome">
    <span class="paper-icon">λ</span>
    <h2>{i18n.t('studio.ready')}</h2>
    <p>{i18n.t(desktop ? 'studio.empty' : 'studio.launch')}</p>
  </div>{/if}
{#if !home}<footer class="build-status">
    <span class:error={!!failure || !!errorKind}><i></i>{lastStatus}</span><button
      onclick={() => openLogs('compiler')}
    >
      {i18n.t('studio.journal')}
      <Icon name="open" />
    </button>
  </footer>{/if}
