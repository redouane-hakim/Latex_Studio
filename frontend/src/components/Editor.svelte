<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { i18n } from '../lib/i18n.svelte';
  import { invoke as call, localStudio, fileBase64, projectId } from '../lib/transport';
  import { basicSetup, EditorView } from 'codemirror';
  import { StateField, StateEffect } from '@codemirror/state';
  import { Decoration, type DecorationSet } from '@codemirror/view';
  const point = StateEffect.define<number>();
  const marker = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, tr) {
      if (tr.docChanged) value = Decoration.none;
      for (const effect of tr.effects)
        if (effect.is(point))
          value = Decoration.set([Decoration.line({ class: 'cm-issue-line' }).range(effect.value)]);
      return value;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
  import { StreamLanguage } from '@codemirror/language';
  import { stex } from '@codemirror/legacy-modes/mode/stex';
  import { drawing, table, type Shape } from '../lib/assets';
  import FileTree from './FileTree.svelte';
  import { openSearchPanel, search as searchExtension } from '@codemirror/search';
  import { syntaxHighlighting, HighlightStyle } from '@codemirror/language';
  import { tags } from '@lezer/highlight';
  import Equation from './Equation.svelte';
  import { projectName } from '../lib/synctex';
  let {
    main,
    onopenfile,
    onactive,
    onsaved,
    onlocate,
    log = '',
  }: {
    log?: string;
    main: string;
    onopenfile: () => void;
    onactive: (file: string) => void;
    onsaved: () => void;
    onlocate: (file: string, line: number) => void;
  } = $props();
  let mediaFiles = $state<string[]>([]),
    mediaUrl = $state(''),
    mediaName = $state(''),
    uploadFile = $state<File | null>(null),
    targetName = $state(''),
    insertAfterUpload = $state(false);
  let codeOpen = $state(false),
    findAll = $state(false);
  export function menu(key: string) {
    if (key === 'code') {
      codeOpen = !codeOpen;
    }
  }
  function addText(value: string) {
    if (view && !room) {
      view.dispatch(view.state.replaceSelection(value));
      view.focus();
    }
    codeOpen = false;
  }
  async function inspect(name: string) {
    if (/\.(png|jpe?g|pdf)$/i.test(name)) {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
      const bytes = await invoke<ArrayBuffer>('media', { name });
      const type = /\.pdf$/i.test(name)
        ? 'application/pdf'
        : /\.png$/i.test(name)
          ? 'image/png'
          : 'image/jpeg';
      mediaUrl = URL.createObjectURL(new Blob([bytes], { type }));
      mediaName = name;
      mode = 'media';
    } else if (/\.(tab|tikz)\.json$/.test(name)) {
      await editAsset(name);
    } else {
      await open(name);
      onopenfile();
    }
  }
  function pickUpload(insert: boolean) {
    insertAfterUpload = insert;
    codeOpen = false;
    if (localStudio) imageInput.click();
    else void act(image);
  }
  function closeModal() {
    mode = '';
    if (mediaUrl) {
      URL.revokeObjectURL(mediaUrl);
      mediaUrl = '';
    }
  }
  function modal(node: HTMLDialogElement) {
    node.showModal();
    return {
      destroy() {
        node.close();
      },
    };
  }
  function moveShape(index: number, x: number, y: number) {
    items = items.map((it, i) => (i === index ? { ...it, x, y } : it));
  }
  let selected = $state(-1),
    editingShapes = $state(false);
  const scope = projectId;
  const invoke = <T,>(name: string, args: Record<string, unknown> = {}) =>
    call<T>(name, args, scope);
  let room = $state<string | null>(null);
  async function share() {
    await flush();
    room = await invoke<string>('room_start', { name: active });
  }
  async function stopRoom() {
    await invoke('room_stop', { name: active });
    room = null;
    await open(active);
  }
  let host: HTMLDivElement;
  let view: EditorView | undefined;
  let active = $state(''),
    names = $state<string[]>([]),
    tabs = $state<string[]>([]),
    content = $state(''),
    original = $state(''),
    timer: ReturnType<typeof setTimeout>;
  let notice = $state(''),
    busy = $state(false),
    fresh = $state(''),
    filter = $state('');
  let mode = $state(''),
    asset = $state('exemple'),
    data = $state('Nom;Valeur\nA;1'),
    label = $state('A'),
    shape = $state<Shape['type']>('rect'),
    items = $state<Shape[]>([]),
    arrows = $state(true);
  let query = $state(''),
    hits = $state<{ name: string; line: number; excerpt: string }[]>([]);
  async function search() {
    await flush();
    hits = [];
    if (!query.trim()) return;
    const needle = query.toLocaleLowerCase();
    for (const name of names) {
      const lines = (await invoke<string>('load', { name })).split('\n');
      for (let i = 0; i < lines.length; i++) {
        const excerpt = lines[i] ?? '';
        if (excerpt.toLocaleLowerCase().includes(needle))
          hits.push({ name, line: i + 1, excerpt: excerpt.slice(0, 120) });
        if (hits.length >= 150) return;
      }
    }
  }
  let suggestions = $state<string[]>([]);
  let linter: import('harper.js').WorkerLinter | undefined;
  let word = $state('');
  async function suggestWord() {
    if (!view) return;
    const sel = view.state.selection.main;
    word = await invoke<string>('suggest_word', {
      text: view.state.sliceDoc(sel.empty ? 0 : sel.from, sel.to),
    });
    if (!word) notice = 'WASI · 0';
  }
  let aiOpen = $state(false),
    aiModels = $state<string[]>([]),
    aiModel = $state(''),
    aiPrompt = $state(''),
    answer = $state(''),
    aiError = $state(''),
    asking = $state(false);
  let candidate: { name: string; doc: string; from: number; to: number } | undefined;
  async function connectAssistant() {
    aiError = '';
    try {
      aiModels = await invoke<string[]>('assistant_models');
      aiModel = aiModels[0] ?? '';
    } catch (e) {
      aiError = e instanceof Error ? e.message : String(e);
    }
  }
  async function ask() {
    if (!view || asking) return;
    const selection = view.state.selection.main;
    candidate = { name: active, doc: content, from: selection.from, to: selection.to };
    asking = true;
    aiError = '';
    answer = '';
    try {
      answer = await invoke<string>('assistant_reply', {
        model: aiModel,
        prompt: aiPrompt,
        source: content,
        filename: active,
        selection: view.state.sliceDoc(selection.from, selection.to),
        language: i18n.language,
        log,
      });
    } catch (e) {
      aiError = e instanceof Error ? e.message : String(e);
    } finally {
      asking = false;
    }
  }
  function applyAnswer() {
    if (!view || !candidate || candidate.name !== active || candidate.doc !== content) {
      aiError = i18n.t('studio.changed');
      return;
    }
    const replacement = answer.replace(/^```(?:latex|tex)?\s*\n([\s\S]*?)\n```\s*$/i, '$1');
    view.dispatch({ changes: { from: candidate.from, to: candidate.to, insert: replacement } });
    answer = '';
    candidate = undefined;
  }
  export function tool(name: string) {
    codeOpen = false;
    if (name === 'table' || name === 'draw') {
      begin(name);
      return;
    }
    if (name === 'math' || name === 'image') {
      mode = name;
      return;
    }
    if (name === 'share') void act(share);
    if (name === 'recover') void act(recover);
    if (name === 'word') void act(suggestWord);
    if (name === 'texlab') void act(complete);
  }
  export async function lint(provider: string) {
    const file = active,
      text = content;
    if (!file) throw Error('Sélectionnez une source à vérifier.');
    if (provider === 'chktex') {
      await flush();
      const items = await invoke<{ file: string; line: number; column: number; message: string }[]>(
        'latex_lint',
        { name: file },
      );
      return { file, items };
    }
    if (!linter) {
      const [{ WorkerLinter }, { binary }] = await Promise.all([
        import('harper.js'),
        import('harper.js/binary'),
      ]);
      linter = new WorkerLinter({ binary });
    }
    const results = await linter.lint(text, { language: 'plaintext', isolateEnglish: true });
    try {
      const starts = [0];
      let position = 0;
      for (const char of text) {
        position++;
        if (char === '\n') starts.push(position);
      }
      const items = results.slice(0, 400).map((issue) => {
        const span = issue.span();
        const line = starts.findLastIndex((start) => start <= span.start) + 1;
        span.free();
        return { file, line, message: issue.get_problem_text() + ' — ' + issue.message() };
      });
      return { file, items };
    } finally {
      for (const issue of results) issue.free();
    }
  }
  async function complete() {
    if (!view) return;
    const pos = view.state.selection.main.head,
      line = view.state.doc.lineAt(pos);
    suggestions = await invoke<string[]>('completions', {
      name: active,
      text: content,
      line: line.number - 1,
      character: pos - line.from,
    });
    if (!suggestions.length) notice = 'Texlab · 0';
  }
  let pending: Promise<void> = Promise.resolve();
  const snippets = [
    '\\section{}',
    '\\begin{equation}\n  E=mc^2\n\\end{equation}',
    '\\begin{itemize}\n  \\item \n\\end{itemize}',
  ];
  const outline = $derived(
    content.split('\n').flatMap((s, i) => {
      const m = s.match(/\\(?:chapter|(?:sub)*section)\*?\{([^}]+)/);
      return m ? [{ line: i + 1, title: m[1] }] : [];
    }),
  );
  export async function flush() {
    clearTimeout(timer);
    const write = async () => {
      if (active && content !== original) {
        const snapshot = content;
        await invoke('save', { name: active, original, content: snapshot });
        original = snapshot;
        onsaved();
      }
    };
    pending = pending.catch(() => {}).then(write);
    await pending;
  }
  async function refresh() {
    const all = await invoke<string[]>(localStudio ? 'tree' : 'files');
    mediaFiles = all.filter((n) => /\.(png|jpe?g|pdf)$/i.test(n));
    names = all.filter((n) => !mediaFiles.includes(n));
  }
  async function open(name: string) {
    await flush();
    const text = await invoke<string>('load', { name });
    room =
      localStudio && name.endsWith('.tex')
        ? await invoke<string | null>('room_status', { name })
        : null;
    active = name;
    onactive(name);
    original = text;
    content = text;
    view?.destroy();
    view = new EditorView({
      parent: host,
      doc: text,
      extensions: [
        searchExtension({ top: false }),
        syntaxHighlighting(
          HighlightStyle.define([
            {
              tag: [tags.keyword, tags.tagName, tags.function(tags.variableName)],
              color: 'var(--syntax-command)',
            },
            { tag: [tags.atom, tags.string, tags.brace], color: 'var(--syntax-arg)' },
            { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
          ]),
        ),
        marker,
        basicSetup,
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ dir: 'auto', 'aria-label': name }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            content = u.state.doc.toString();
            clearTimeout(timer);
            timer = setTimeout(() => void flush().catch((e) => (notice = String(e))), 500);
          }
        }),
      ],
    });
    if (!tabs.includes(name)) tabs = [...tabs, name];
    await invoke('session_tabs', { main, value: { active, tabs: $state.snapshot(tabs) } });
  }
  export function canOpen(name: string) {
    return !!projectName(name, names);
  }
  export async function jump(name: string, line: number, diagnose = false) {
    const resolved = projectName(name, names);
    if (!resolved) throw Error('Source absente du projet : ' + name);
    if (resolved !== active) await open(resolved);
    if (view) {
      const pos = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line))).from;
      view.dispatch({
        selection: { anchor: pos },
        scrollIntoView: true,
        effects: diagnose ? [point.of(pos)] : [],
      });
      view.focus();
    }
  }
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    notice = '';
    try {
      await fn();
    } catch (e) {
      notice = String(e);
    } finally {
      busy = false;
    }
  }
  let imageInput: HTMLInputElement;
  let showFiles = $state(false),
    adding = $state(false);
  let refs = $state<{ key: string; kind: 'cite' | 'ref' }[]>([]);
  async function scanReferences() {
    await flush();
    const result = new SvelteMap<string, { key: string; kind: 'cite' | 'ref' }>();
    for (const file of names.filter((n) => /\.(bib|tex)$/i.test(n))) {
      const bib = file.toLowerCase().endsWith('.bib'),
        src = await invoke<string>('load', { name: file });
      const pattern = bib ? /@[a-z]+\s*[{(]\s*([^,\s}]+)\s*,/gi : /\\label\{([^}]+)\}/g;
      for (const match of src.matchAll(pattern)) {
        const key = match[1];
        if (key) result.set((bib ? 'bib' : 'tex') + key, { key, kind: bib ? 'cite' : 'ref' });
      }
    }
    refs = [...result.values()];
  }
  async function requirePackage(pkg: 'tikz' | 'graphicx') {
    if (!view) return;
    const masterText =
      active === main ? view.state.doc.toString() : await invoke<string>('load', { name: main });
    const uncommented = masterText.replace(/(?<!\\)%[^\n]*/g, '');
    if (
      [
        ...uncommented.matchAll(/\\(?:usepackage|RequirePackage)(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/g),
      ].some((m) => m[1]?.split(',').some((x) => x.trim() === pkg))
    )
      return;
    const boundary = /^[ \t]*\\begin\s*\{document\}/m.exec(masterText);
    if (!boundary)
      throw Error(
        'Ajoutez ' +
          String.fromCharCode(92) +
          'usepackage{' +
          pkg +
          '} au préambule du fichier maître.',
      );
    const text = '\\usepackage{' + pkg + '}\n';
    if (active === main) view.dispatch({ changes: { from: boundary.index, insert: text } });
    else
      await invoke('save', {
        name: main,
        original: masterText,
        content: masterText.slice(0, boundary.index) + text + masterText.slice(boundary.index),
      });
  }
  async function useImage(name: string) {
    if (!view || room) return;
    await requirePackage('graphicx');
    addText('\\includegraphics[width=0.8\\linewidth]{' + name + '}');
    await flush();
  }
  async function image(file?: File) {
    if (localStudio && !file) {
      imageInput.click();
      return;
    }
    const path = await invoke<string | null>(
      'import_image',
      file ? { name: file.name, destination: targetName, bytes: await fileBase64(file) } : {},
    );
    if (path) await refresh();
    if (path && view && (insertAfterUpload || !localStudio)) {
      await useImage(path);
    }
  }
  async function recover() {
    await flush();
    const previous = await invoke<string>('backup', { name: active });
    if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: previous } });
  }
  async function create() {
    await invoke('save', { name: fresh, original: null, content: '' });
    await refresh();
    await open(fresh);
    fresh = '';
  }
  type Cell = { content: string; [key: string]: unknown };
  type AssetModel = {
    version: number;
    name: string;
    environment?: string;
    rows?: Cell[][];
    library?: string;
    elements?: (Shape | { type: 'arrow'; from: number; to: number })[];
    [key: string]: unknown;
  };
  let edited = $state<{ base: string; json: string; tex: string | null; model: AssetModel } | null>(
    null,
  );
  let grid = $derived(data.split('\n').map((row) => row.split(';')));
  function setCell(r: number, c: number, value: string) {
    const copy = grid.map((row) => [...row]);
    if (copy[r]) copy[r][c] = value;
    data = copy.map((row) => row.join(';')).join('\n');
  }
  function begin(kind: string) {
    edited = null;
    codeOpen = false;

    selected = -1;
    editingShapes = false;
    asset = kind === 'table' ? 'tableau' : 'schema';
    data = 'Nom;Valeur\nA;1';
    items = [];
    mode = kind;
  }
  async function editAsset(path: string) {
    const json = await invoke<string>('load', { name: path }),
      model = JSON.parse(json) as AssetModel;
    const base = path.replace(/\.(tab|tikz)\.json$/, '');
    if (model.version !== 1) throw Error('Version du modèle inconnue.');
    const tex = names.includes(base + '.tex')
      ? await invoke<string>('load', { name: base + '.tex' })
      : null;
    if (path.endsWith('.tab.json')) {
      if (
        model.environment !== 'tabular' ||
        !Array.isArray(model.rows) ||
        model.rows.some(
          (row) =>
            !Array.isArray(row) ||
            row.some((c) => typeof c.content !== 'string' || /[;\n]/.test(c.content)),
        )
      )
        throw Error('Ce modèle doit être édité dans la source JSON.');
      data = model.rows.map((row) => row.map((c) => c.content).join(';')).join('\n');
      mode = 'table';
    } else {
      if (
        model.library !== 'tikz' ||
        !Array.isArray(model.elements) ||
        model.elements.some(
          (e) =>
            e.type !== 'arrow' &&
            (!['circle', 'rect'].includes(e.type) ||
              !Number.isFinite(e.x) ||
              !Number.isFinite(e.y) ||
              typeof e.text !== 'string'),
        )
      )
        throw Error('Modèle de dessin non pris en charge.');
      const shapes = model.elements.filter((e): e is Shape => e.type !== 'arrow');
      const edges = model.elements.filter((e) => e.type === 'arrow');
      if (
        edges.length &&
        (edges.length !== shapes.length - 1 || edges.some((e, i) => e.from !== i || e.to !== i + 1))
      )
        throw Error('Connexions personnalisées : éditez le JSON.');
      items = shapes;
      arrows = edges.length > 0;
      mode = 'draw';
    }
    asset = base.split('/').pop() ?? '';
    edited = { base, json, tex, model };
  }
  async function insert() {
    if (!/^[a-zA-Z0-9_-]+$/.test(asset))
      throw Error('Utilisez des lettres latines, chiffres, tirets ou underscores.');
    const isTable = mode === 'table',
      base = (isTable ? 'Tableau/' : 'TikZ/') + asset;
    const result = isTable ? table(asset, data) : drawing(asset, items, arrows);
    if (!isTable) await requirePackage('tikz');
    const prior = edited?.base === base ? edited : null;
    const merged = { ...prior?.model, ...result.model };
    if ('rows' in merged && Array.isArray(merged.rows))
      merged.rows = merged.rows.map((row, r) =>
        row.map((c: Cell, i: number) => ({ ...prior?.model.rows?.[r]?.[i], ...c })),
      );
    const json = base + (isTable ? '.tab.json' : '.tikz.json'),
      saved = JSON.stringify(merged, null, 2);
    await invoke('save', { name: json, original: prior?.json ?? null, content: saved });
    edited = { base, json: saved, tex: prior?.tex ?? null, model: merged };
    await invoke('save', {
      name: base + '.tex',
      original: prior?.tex ?? null,
      content: result.tex,
    });
    if (!prior && view) view.dispatch(view.state.replaceSelection('\\input{' + base + '.tex}'));
    await flush();
    await refresh();
    mode = '';
    edited = null;
  }
  onMount(() => {
    void act(async () => {
      await refresh();
      const restored = await invoke<{ active: string; tabs: string[] }>('session_tabs', {
        main,
        value: null,
      });
      tabs = restored.tabs.filter((n) => names.includes(n));
      await open(names.includes(restored.active) ? restored.active : main);
    });
  });
  onDestroy(() => {
    clearTimeout(timer);
    linter?.dispose();
    view?.destroy();
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  });
</script>

<svelte:window
  onbeforeunload={(e) => {
    if (content !== original) {
      e.preventDefault();
      e.returnValue = '';
    }
  }}
  onfocus={() => {
    if (active && !busy)
      void act(async () => {
        await refresh();
        if (content === original && (await invoke<string>('load', { name: active })) !== original)
          await open(active);
      });
  }}
/>
<aside class="explorer" class:expanded={showFiles}>
  <button class="mobile-tree" onclick={() => (showFiles = !showFiles)}>
    {i18n.t('studio.visible')} ▾
  </button>
  <div class="tree-content">
    <div class="pane-label">
      <span>{i18n.t('studio.files')}</span>{#if localStudio}<button
          title="Téléverser une image ou un PDF"
          aria-label="Téléverser une image ou un PDF"
          onclick={() => pickUpload(false)}
        >
          ↑
        </button>{/if}<button
        disabled={busy}
        title={i18n.t('studio.addFile')}
        aria-label={i18n.t('studio.addFile')}
        onclick={() => (adding = !adding)}
      >
        ＋
      </button>
    </div>
    {#if adding}<form
        class="new-source"
        onsubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await create();
            adding = false;
          });
        }}
      >
        <input
          bind:value={fresh}
          aria-label={i18n.t('editor.label3')}
          placeholder="chapitre.tex"
        /><button disabled={!fresh || busy}>{i18n.t('editor.label4')}</button>
      </form>{/if}
    <input
      class="filter"
      placeholder={i18n.t('editor.label1')}
      bind:value={filter}
      aria-label={i18n.t('editor.label1')}
    />
    <nav class="file-tree" aria-label={i18n.t('editor.label2')}>
      <FileTree
        files={[...names, ...mediaFiles].filter((n) =>
          n.toLowerCase().includes(filter.toLowerCase()),
        )}
        {active}
        open={(n) => act(() => inspect(n))}
      />
    </nav>
    <details class="side-group" open>
      <summary>{i18n.t('studio.outline')}</summary>{#each outline as h (h.line)}<button
          onclick={() => act(() => jump(active, h.line))}
        >
          {h.title}
        </button>{/each}
    </details>

    <details class="side-group">
      <summary>{i18n.t('studio.bibliography')}</summary>
      <button onclick={() => act(scanReferences)}>{i18n.t('studio.scan')}</button>
      {#if !refs.length}<small>{i18n.t('studio.emptyRefs')}</small>{/if}
      {#each refs as ref (ref.kind + ref.key)}<button
          title={i18n.t('studio.insert')}
          onclick={() => {
            if (view)
              view.dispatch(view.state.replaceSelection('\\' + ref.kind + '{' + ref.key + '}'));
          }}
        >
          {ref.key}
        </button>{/each}
    </details>
  </div>
</aside>
<section class="editor-pane">
  <div class="pane-label">
    <span>{i18n.t('studio.editor')}</span>{#if localStudio}<button
        class:chosen={aiOpen}
        onclick={() => {
          aiOpen = !aiOpen;
          if (aiOpen && !aiModels.length) void connectAssistant();
        }}
      >
        {i18n.t('studio.assistant')}
      </button>{/if}
  </div>
  <div class="tabs">
    {#each tabs as n (n)}<button
        disabled={busy}
        aria-pressed={n === active}
        onclick={() => act(() => open(n))}
      >
        {n}
      </button>{/each}
  </div>
  <input
    hidden
    bind:this={imageInput}
    accept=".jpg,.jpeg,.png,.pdf"
    type="file"
    onchange={(e) => {
      const f = e.currentTarget.files?.[0];
      if (f) {
        uploadFile = f;
        targetName = 'Images/' + f.name;
        mode = 'upload';
      }
      e.currentTarget.value = '';
    }}
  />
  {#if room}<div class="room-strip">
      <span>{i18n.t('studio.roomInfo')}</span><a href={room} target="_blank" rel="noreferrer">
        {i18n.t('studio.roomOpen')} ↗
      </a><button onclick={() => act(stopRoom)}>{i18n.t('studio.roomStop')}</button>
    </div>{/if}
  {#if aiOpen}<section class="ai-panel">
      <h2>{i18n.t('studio.assistant')}</h2>
      <p>{i18n.t('studio.aiContext')}</p>
      <div class="actions">
        <select bind:value={aiModel} aria-label="Ollama" disabled={asking || !aiModels.length}>
          {#each aiModels as model (model)}<option>{model}</option>{/each}
        </select><button onclick={connectAssistant}>{i18n.t('studio.models')}</button>
      </div>
      {#if !aiModel && !aiError}<p>{i18n.t('studio.noModel')}</p>{/if}
      <textarea
        rows="2"
        maxlength="4000"
        bind:value={aiPrompt}
        aria-label={i18n.t('studio.ask')}
        placeholder={i18n.t('studio.question')}></textarea>
      <button disabled={!aiModel || !aiPrompt.trim() || asking} onclick={ask}>
        {asking ? '…' : i18n.t('studio.ask')}
      </button>
      {#if aiError}<p role="alert">{aiError}</p>{/if}
      {#if answer}<pre>{answer}</pre>
        <button onclick={applyAnswer}>{i18n.t('studio.useAnswer')}</button>{/if}
    </section>{/if}
  {#if word || suggestions.length}<div class="toolbox">
      <button
        onclick={() => {
          word = '';
          suggestions = [];
        }}
      >
        Fermer
      </button>
      {#if word}<button
          onclick={() => {
            if (view) {
              const pos = view.state.selection.main.to;
              view.dispatch({ changes: { from: pos, insert: ' ' + word } });
            }
            word = '';
          }}
        >
          {word}
        </button>{/if}
      {#each suggestions as suggestion, i (i)}<button
          onclick={() => {
            if (view) {
              const pos = view.state.selection.main.head;
              const prefix =
                view.state
                  .sliceDoc(view.state.doc.lineAt(pos).from, pos)
                  .match(/[A-Za-z@]+$/)?.[0] ?? '';
              view.dispatch({
                changes: { from: pos - prefix.length, to: pos, insert: suggestion },
              });
            }
            suggestions = [];
          }}
        >
          {suggestion}
        </button>{/each}
    </div>{/if}
  {#if codeOpen}<div class="code-palette" inert={!!room}>
      <div class="palette-title">
        <strong>Insérer du code</strong><button
          aria-label="Fermer le menu Code"
          onclick={() => (codeOpen = false)}
        >
          ×
        </button>
      </div>
      {#each snippets as snippet, i (snippet)}<button onclick={() => addText(snippet)}>
          {['Titre de section', 'Équation numérotée', 'Liste à puces'][i]}
        </button>{/each}
      {#each [['Fraction', '\\frac{a}{b}'], ['Racine', '\\sqrt{x}'], ['Somme', '\\sum_{i=1}^{n} i'], ['Intégrale', '\\int_a^b f(x)\\,dx']] as option (option[0])}<button
          onclick={() => addText('\\(' + (option[1] ?? '') + '\\)')}
        >
          {option[0]}
        </button>{/each}
      <button
        onclick={() => {
          mode = 'math';
          codeOpen = false;
        }}
      >
        Palette mathématique…
      </button><button onclick={() => begin('table')}>Créer un tableau…</button><button
        onclick={() => begin('draw')}
      >
        Dessiner en TikZ…
      </button><button
        onclick={() => {
          codeOpen = false;
          mode = 'image';
        }}
      >
        Ajouter une image…
      </button>
    </div>{/if}
  <div bind:this={host} class="source" inert={busy || !!room}></div>
  {#if findAll}
    <section class="find-panel">
      <form
        onsubmit={(e) => {
          e.preventDefault();
          void act(search);
        }}
      >
        <input bind:value={query} aria-label={i18n.t('editor.search')} /><button disabled={busy}>
          {i18n.t('editor.find')}
        </button>
      </form>
      {#each hits as hit (hit.name + ':' + hit.line)}<button
          onclick={() => act(() => jump(hit.name, hit.line))}
        >
          {hit.name}:{hit.line} · {hit.excerpt}
        </button>{/each}
    </section>{/if}
  {#if notice}<p role="alert" class="editor-alert">{notice}</p>{/if}
  <div class="doc-status">
    <button
      onclick={() => {
        if (view) openSearchPanel(view);
      }}
    >
      Rechercher
    </button><button aria-expanded={findAll} onclick={() => (findAll = !findAll)}>
      Dans le projet
    </button><span>{i18n.t(content === original ? 'studio.save' : 'studio.dirty')}</span><button
      disabled={!active}
      onclick={() => {
        if (view) onlocate(active, view.state.doc.lineAt(view.state.selection.main.head).number);
      }}
    >
      Source → PDF
    </button>
  </div>
</section>

{#if mode}<dialog
    use:modal
    class="atelier"
    oncancel={(e) => {
      e.preventDefault();
      closeModal();
    }}
  >
    <header>
      <div>
        <h2>
          {{
            table: 'Atelier Tableau',
            draw: 'Atelier TikZ',
            math: 'Palette mathématique',
            image: 'Ajouter une image',
            upload: 'Importer une ressource',
            media: mediaName,
          }[mode]}
        </h2>
      </div>
      <button aria-label="Fermer l’atelier" onclick={closeModal}>×</button>
    </header>
    <div class="atelier-body">
      {#if mode === 'upload'}<form
          onsubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              if (uploadFile) await image(uploadFile);
              closeModal();
            });
          }}
        >
          <label>Chemin dans le projet<input required bind:value={targetName} /></label><button
            class="solid"
            disabled={busy}
          >
            Importer le fichier
          </button>
        </form>
      {:else if mode === 'image'}<button onclick={() => pickUpload(true)}>
          Téléverser une nouvelle image
        </button>
        <h3>Images du projet</h3>
        {#each mediaFiles as n (n)}<button
            onclick={() =>
              act(async () => {
                await useImage(n);
                closeModal();
              })}
          >
            {n}
          </button>{/each}
      {:else if mode === 'media'}{#if /\.pdf$/i.test(mediaName)}<a
            href={mediaUrl}
            target="_blank"
            rel="noreferrer"
          >
            Ouvrir le PDF
          </a>{:else}<img src={mediaUrl} alt={mediaName} />{/if}
      {:else}
        {#if mode === 'math'}<Equation
            insert={(value) => {
              if (view) view.dispatch(view.state.replaceSelection(value));
              mode = '';
            }}
          />
        {:else if mode === 'table' || mode === 'draw'}
          <label>{i18n.t('editor.label8')} <input bind:value={asset} /></label>
          {#if mode === 'table'}
            <div class="actions">
              <button
                onclick={() =>
                  (data +=
                    '\n' +
                    Array(grid[0]?.length ?? 1)
                      .fill('')
                      .join(';'))}
              >
                ＋ Ligne
              </button><button
                onclick={() => (data = grid.map((r) => [...r, ''].join(';')).join('\n'))}
              >
                ＋ Colonne
              </button>
            </div>
            <table>
              <tbody>
                {#each grid as row, r (r)}<tr>
                    {#each row as cell, c (c)}<td>
                        <input
                          aria-label={String(r + 1) + ',' + String(c + 1)}
                          value={cell}
                          oninput={(e) => setCell(r, c, e.currentTarget.value)}
                        />
                      </td>{/each}
                  </tr>{/each}
              </tbody>
            </table>
          {:else}
            <label>{i18n.t('editor.label10')} <input bind:value={label} /></label><select
              bind:value={shape}
              aria-label={i18n.t('editor.label11')}
            >
              <option value="rect">{i18n.t('editor.label12')}</option><option value="circle">
                {i18n.t('editor.label13')}
              </option>
            </select>
            <label><input type="checkbox" bind:checked={arrows} />{i18n.t('editor.label14')}</label>
            <div class="actions">
              <button aria-pressed={!editingShapes} onclick={() => (editingShapes = false)}>
                Placer
              </button><button
                disabled={!items.length}
                aria-pressed={editingShapes}
                onclick={() => {
                  editingShapes = true;
                  selected = 0;
                }}
              >
                Déplacer une forme
              </button>
            </div>
            {#if editingShapes}<div class="actions">
                {#each items as it, i (i)}<button
                    aria-pressed={selected === i}
                    onclick={() => (selected = i)}
                  >
                    {it.text} ({i + 1})
                  </button>{/each}
              </div>{/if}
            <button
              class="canvas"
              aria-label="Placer une forme (Entrée pour placer au centre)"
              onclick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                if (editingShapes) {
                  if (selected >= 0)
                    moveShape(
                      selected,
                      e.detail ? Math.round(((e.clientX - r.left) * 400) / r.width) : 200,
                      e.detail ? Math.round(((e.clientY - r.top) * 180) / r.height) : 90,
                    );
                  return;
                }
                items = [
                  ...items,
                  {
                    type: shape,
                    text: label,
                    x: e.detail ? Math.round(((e.clientX - r.left) * 400) / r.width) : 200,
                    y: e.detail ? Math.round(((e.clientY - r.top) * 180) / r.height) : 90,
                  },
                ];
              }}
            >
              <svg viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true">
                {#each items as it, i (i)}{#if arrows && i > 0}<line
                      x1={items[i - 1]?.x}
                      y1={items[i - 1]?.y}
                      x2={it.x}
                      y2={it.y}
                      stroke="gray"
                    />{/if}
                  {#if it.type === 'circle'}<circle cx={it.x} cy={it.y} r="18" />{:else}<rect
                      x={it.x - 25}
                      y={it.y - 15}
                      width="50"
                      height="30"
                    />{/if}<text x={it.x} y={it.y + 4} text-anchor="middle" fill="white">
                    {it.text}
                  </text>{/each}
              </svg>
            </button>
            <button onclick={() => (items = items.slice(0, -1))}>
              {i18n.t('editor.label15')}
            </button><small>Le studio ajoute le paquet TikZ au préambule du document maître.</small>
          {/if}<button class="solid" onclick={() => act(insert)}>
            {edited ? i18n.t('editor.update') : i18n.t('editor.label16')}
          </button><button onclick={() => (mode = '')}>
            {i18n.t('editor.label17')}
          </button>{/if}
      {/if}
      {#if notice}<div role="alert" class="editor-alert">{notice}</div>{/if}
    </div>
  </dialog>{/if}

<style>
  .canvas {
    width: 100%;
    height: min(46vh, 480px);
    background: white;
    padding: 0;
  }
  .canvas svg {
    width: 100%;
    height: 100%;
  }
</style>
