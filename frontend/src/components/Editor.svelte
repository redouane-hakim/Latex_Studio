<script lang="ts">
  import Icon from './Icon.svelte';
  import HelpCenter from './HelpCenter.svelte';
  import { onMount, onDestroy, tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { i18n } from '../lib/i18n.svelte';
  import { invoke as call, localStudio, fileBase64, projectId } from '../lib/transport';
  import { basicSetup, EditorView } from 'codemirror';
  import { StateField, StateEffect } from '@codemirror/state';
  import { Decoration, type DecorationSet } from '@codemirror/view';
  import {
    autocompletion,
    insertCompletionText,
    pickedCompletion,
    type CompletionContext,
  } from '@codemirror/autocomplete';
  import { latexCompletionUI } from '../lib/latex-completion-ui';
  import {
    normalizeHistory,
    remember,
    declarations,
    projectDeclarations,
    suggestions as latexSuggestions,
    uncomment,
    type History,
  } from '../lib/latex-completion';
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
  import TableEditor from './TableEditor.svelte';
  import TikzEditor from './TikzEditor.svelte';
  import {
    drawing,
    table,
    type Shape,
    type Cell,
    defaults,
    defaultStroke,
    loadTable,
    loadDrawing,
  } from '../lib/assets';
  import InsertMenu from './InsertMenu.svelte';
  import WorkshopPdfPreview from './WorkshopPdfPreview.svelte';
  import { table as legacyTable, drawing as legacyDrawing } from '../lib/legacy-workshop';
  import {
    addDependencies,
    previewDocument,
    insertReference,
    type DependencySet,
  } from '../lib/workshop';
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
    onworkshop,
    log = '',
  }: {
    log?: string;
    main: string;
    onopenfile: () => void;
    onactive: (file: string) => void;
    onsaved: () => void;
    onlocate: (file: string, line: number) => void;
    onworkshop: (open: boolean) => void;
  } = $props();
  let mediaFiles = $state<string[]>([]),
    mediaUrl = $state(''),
    mediaName = $state(''),
    folders = $state<string[]>([]),
    uploads = $state<{ file: File; destination: string; error: string }[]>([]),
    deletion = $state({ name: '', folder: false }),
    kindToCreate = $state('file'),
    insertAfterUpload = $state(false);
  let codeOpen = $state(false),
    findAll = $state(false);
  export function menu(key: string) {
    if (key === 'code' && !workshopKind) {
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
    if (workshopKind && !(await leaveWorkshop())) return;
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
    imageInput.accept = insert
      ? '.png,.jpg,.jpeg'
      : '.tex,.bib,.sty,.cls,.tikz,.json,.png,.jpg,.jpeg';
    imageInput.multiple = !insert;
    imageInput.click();
  }
  function closeModal() {
    if (busy && uploads.length && mode === 'upload') return;
    if (mode === 'move' || mode === 'delete' || mode === 'upload') notice = '';
    mode = '';
    uploads = [];
    if (mediaUrl) {
      URL.revokeObjectURL(mediaUrl);
      mediaUrl = '';
    }
  }
  function modal(node: HTMLDialogElement) {
    node.showModal();
    if (node.classList.contains('safety-dialog'))
      node.querySelector<HTMLButtonElement>('header button')?.focus();
    return {
      destroy() {
        node.close();
      },
    };
  }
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
    rows = $state<Cell[][]>([]),
    format = $state(defaults()),
    stroke = $state(defaultStroke()),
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
  export async function tool(name: string) {
    if (workshopKind && !(await leaveWorkshop())) return;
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
  function insertTemplate(value: string) {
    if (!view || room) return;
    const { from, to } = view.state.selection.main;
    const slot = value.indexOf('§');
    const selection = view.state.sliceDoc(from, to);
    const insert = value.replace('§', () => selection);
    const anchor = slot < 0 ? from + insert.length : from + slot;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor, head: slot < 0 ? anchor : anchor + selection.length },
      scrollIntoView: true,
    });
    codeOpen = false;
    view.focus();
  }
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
  // A bounded import cache belongs to this editor instance, never another project.
  const completionSources = new SvelteMap<string, Promise<string>>();
  let commandUsage: History = [];
  let historyReady = false;
  async function loadCompletionHistory() {
    if (historyReady) return;
    try {
      commandUsage = normalizeHistory(
        localStudio
          ? await invoke<unknown>('completion_history')
          : JSON.parse(localStorage.getItem('latexed.command-history') ?? '[]'),
      );
    } catch {
      /* autocomplete must work without persistence */
    }
    historyReady = true;
  }
  function recordCommand(command: string) {
    commandUsage = remember(commandUsage, command);
    if (localStudio) {
      // The server serializes increments, so parallel windows cannot overwrite one another.
      void invoke('completion_record', { command }).catch(() => {});
    } else {
      try {
        localStorage.setItem('latexed.command-history', JSON.stringify(commandUsage));
      } catch {
        /* best effort */
      }
    }
  }
  function readCompletionSource(name: string) {
    const previous = completionSources.get(name);
    if (previous) return previous;
    if (completionSources.size >= 64) completionSources.clear();
    const value = invoke<string>('load', { name }).then((s) => s.slice(0, 256 * 1024));
    completionSources.set(name, value);
    return value;
  }
  async function completion(context: CompletionContext) {
    if (!/\.(tex|sty|cls|tikz)$/i.test(active) || room || !context.state.selection.main.empty)
      return null;
    const text = context.state.doc.toString(),
      file = active;
    const before = text.slice(Math.max(0, context.pos - 32768), context.pos);
    const after = text.slice(context.pos, context.pos + 260);
    const all = [...names, ...mediaFiles];
    const options = {
      before,
      after,
      explicit: context.explicit,
      file,
      names: all,
      custom: declarations(text, file),
      history: commandUsage,
    };
    let result = latexSuggestions(options);
    if (!result) return null;
    if (result.kind === 'command') {
      await loadCompletionHistory();
      const custom = await projectDeclarations(main, file, text, all, readCompletionSource);
      if (context.aborted || file !== active) return null;
      result = latexSuggestions({ ...options, custom, history: commandUsage });
    }
    if (!result?.options.length) return null;
    const offset = context.pos - before.length;
    const isCommand = result.kind === 'command';
    return {
      from: offset + result.from,
      to: offset + result.to,
      filter: false as const,
      options: result.options.map((option) => ({
        label: option.label,
        displayLabel: isCommand ? '\\' + option.label : option.label,
        detail: option.detail ?? '',
        apply: (
          editor: EditorView,
          picked: import('@codemirror/autocomplete').Completion,
          from: number,
          to: number,
        ) => {
          if (isCommand) recordCommand(option.label);
          const spec = insertCompletionText(editor.state, option.label, from, to);
          editor.dispatch({ ...spec, annotations: pickedCompletion.of(picked) });
        },
      })),
    };
  }
  async function refresh() {
    completionSources.clear();
    const all = await invoke<string[]>(localStudio ? 'tree' : 'files');
    mediaFiles = all.filter((n) => /\.(png|jpe?g|pdf)$/i.test(n));
    folders = all.filter((n) => n.endsWith('/'));
    names = all.filter((n) => !n.endsWith('/') && !mediaFiles.includes(n));
  }
  async function open(name: string) {
    if (workshopKind && !(await leaveWorkshop())) return;
    await flush();
    const text = await invoke<string>('load', { name });
    room =
      localStudio && name.endsWith('.tex')
        ? await invoke<string | null>('room_status', { name })
        : null;
    active = name;
    completionSources.delete(name);
    onactive(name);
    original = text;
    content = text;
    view?.destroy();
    let acceptedAt = -1,
      acceptedCommand = '';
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
        latexCompletionUI(),
        basicSetup,
        autocompletion({
          override: [completion],
          activateOnTyping: true,
          activateOnTypingDelay: 60,
          selectOnOpen: true,
          interactionDelay: 0,
          maxRenderedOptions: 12,
        }),
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ dir: 'auto', 'aria-label': name }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            // Record a manually completed command when its delimiter is typed, not each keystroke.
            for (const tr of u.transactions) {
              const picked = tr.annotation(pickedCompletion);
              if (picked?.displayLabel?.startsWith('\\')) {
                acceptedAt = tr.newSelection.main.head;
                acceptedCommand = picked.label;
                continue;
              }
              if (!/\.(tex|sty|cls|tikz)$/i.test(active) || !tr.isUserEvent('input.type')) {
                acceptedAt = -1;
                continue;
              }
              tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
                const value = inserted.toString();
                if (fromA !== toA || !/^(?:[^A-Za-z@\\]|\{\}|\[\]|\(\))$/.test(value)) {
                  acceptedAt = -1;
                  return;
                }
                const line = tr.startState.doc.lineAt(fromA);
                const prefix = tr.startState.sliceDoc(line.from, fromA);
                const command = /\\([A-Za-z@]{1,80})$/.exec(prefix)?.[1];
                if (
                  command &&
                  uncomment(prefix) === prefix &&
                  !/\\\\[A-Za-z@]+$/.test(prefix) &&
                  !(acceptedAt === fromA && acceptedCommand === command)
                )
                  recordCommand(command);
                acceptedAt = -1;
              });
            }
            content = u.state.doc.toString();
            clearTimeout(timer);
            timer = setTimeout(() => void flush().catch((e) => (sourceError = String(e))), 500);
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
    if (workshopKind && !(await leaveWorkshop())) return;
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
      if (!mode) sourceError = String(e);
    } finally {
      busy = false;
    }
  }
  let imageInput: HTMLInputElement;
  let adding = $state(false);
  let filtering = $state(false);
  let filterInput = $state<HTMLInputElement>();
  let filterButton: HTMLButtonElement;
  let nameInput = $state<HTMLInputElement>();
  function closeFilter() {
    filtering = false;
    filter = '';
  }
  async function toggleFilter() {
    if (filtering) {
      closeFilter();
      return;
    }
    adding = false;
    filtering = true;
    await tick();
    filterInput?.focus();
  }
  async function toggleCreation() {
    closeFilter();
    adding = !adding;
    await tick();
    if (adding) nameInput?.focus();
  }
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
  async function importFiles() {
    const failed: typeof uploads = [];
    let inserted = '';
    for (const entry of uploads) {
      const { file, destination } = entry;
      try {
        const ext = file.name.match(/\.[^.]+$/)?.[0]?.toLowerCase();
        if (!ext || !destination.toLowerCase().endsWith(ext))
          throw Error('Conservez l’extension originale.');
        if ([...names, ...mediaFiles].includes(destination)) throw Error('Ce nom existe déjà.');
        if (['.png', '.jpg', '.jpeg'].includes(ext)) {
          if (file.size > 64 * 1024 * 1024) throw Error('Image supérieure à 64 Mio.');
          const bytes = localStudio
            ? await fileBase64(file)
            : Array.from(new Uint8Array(await file.arrayBuffer()));
          await invoke('import_image', { name: file.name, destination, bytes });
          if (insertAfterUpload) inserted = destination;
        } else {
          if (
            insertAfterUpload ||
            !['.tex', '.bib', '.sty', '.cls', '.tikz', '.json'].includes(ext)
          )
            throw Error('Format non pris en charge.');
          if (file.size > 8 * 1024 * 1024) throw Error('Source supérieure à 8 Mio.');
          const content = new TextDecoder('utf-8', { fatal: true }).decode(
            await file.arrayBuffer(),
          );
          await invoke('save', { name: destination, original: null, content });
        }
      } catch (error) {
        failed.push({ ...entry, error: String(error) });
      }
    }
    uploads = failed;
    await refresh();
    if (!failed.length) {
      closeModal();
      if (inserted) await useImage(inserted);
    }
  }
  let moving = $state({ name: '', folder: false, parent: '', leaf: '' });
  function startMove(name: string, folder: boolean) {
    const split = name.lastIndexOf('/') + 1;
    moving = { name, folder, parent: name.slice(0, split), leaf: name.slice(split) };
    notice = '';
    mode = 'move';
  }
  async function moveEntry() {
    if (workshopKind) throw Error('Fermez l’atelier avant de déplacer une source.');
    const { name, folder, parent, leaf } = moving;
    const destination = parent + leaf;
    if (!leaf.trim() || /[\\/]/.test(leaf)) throw Error('Choisissez un nom sans séparateur.');
    if (!folder && name.slice(name.lastIndexOf('.')) !== leaf.slice(leaf.lastIndexOf('.')))
      throw Error('Conservez l’extension du fichier.');
    const remap = (value: string) =>
      value === name || (folder && value.startsWith(name + '/'))
        ? destination + value.slice(name.length)
        : value;
    await flush();
    await invoke('move_entry', { name, destination, folder });
    tabs = tabs.map(remap);
    if (active !== remap(active)) {
      active = remap(active);
      onactive(active);
      view?.contentDOM.setAttribute('aria-label', active);
    }
    filter = '';
    closeModal();
    await refresh();
    await invoke('session_tabs', { main, value: { active, tabs: $state.snapshot(tabs) } });
  }
  async function removeEntry() {
    if (workshopKind) throw Error('Fermez l’atelier avant de supprimer une source.');
    const { name, folder } = deletion;
    await flush();
    if (name === active) await open(main);
    await invoke('remove_entry', { name, folder });
    tabs = tabs.filter((n) => n !== name);
    closeModal();
    await refresh();
    await invoke('session_tabs', { main, value: { active, tabs: $state.snapshot(tabs) } });
  }
  async function recover() {
    await flush();
    const previous = await invoke<string>('backup', { name: active });
    if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: previous } });
  }
  async function create() {
    if (workshopKind && !(await leaveWorkshop())) return;
    if (kindToCreate === 'file' && !/\.(tex|bib|sty|cls|tikz|json)$/i.test(fresh))
      throw Error('Précisez une extension valide, par exemple chapitre.tex.');
    if (kindToCreate === 'folder') {
      await invoke('create_folder', { name: fresh });
      await refresh();
      fresh = '';
      return;
    }
    await invoke('save', { name: fresh, original: null, content: '' });
    await refresh();
    await open(fresh);
    fresh = '';
  }
  type AssetModel = Record<string, unknown>;
  type Change = { name: string; original: string | null; content: string };
  type Generated = { model: AssetModel; tex: string; packages: string[]; libraries?: string[] };
  let workshopKind = $state<'table' | 'draw' | ''>('');
  let edited = $state<{
    base: string;
    json: string;
    tex: string | null;
    model: AssetModel;
    conflict: boolean;
  } | null>(null);
  let savedSignature = $state('');
  let workshopNotice = $state('');
  let workshopBusy = $state(false);
  let previewBusy = $state(false);
  let previewOpen = $state(false);
  let previewBytes = $state.raw<ArrayBuffer | null>(null);
  let previewLog = $state('');
  let previewSignature = $state('');
  let drawer = $state<'code' | 'diagnostics'>('code');
  let drawerCollapsed = $state(false);
  let drawerHeight = $state(185);
  let workshopCanvas = $state<HTMLDivElement>();
  function drawerLimit() {
    return Math.max(100, (workshopCanvas?.clientHeight ?? 480) - 120);
  }
  function resizeDrawer(value: number) {
    drawerHeight = Math.max(100, Math.min(drawerLimit(), Math.round(value)));
  }
  function dragDrawer(event: PointerEvent) {
    if (
      !workshopCanvas ||
      !(event.currentTarget instanceof HTMLElement) ||
      !event.currentTarget.hasPointerCapture(event.pointerId)
    )
      return;
    drawerCollapsed = false;
    resizeDrawer(workshopCanvas.getBoundingClientRect().bottom - event.clientY);
  }
  function resizeDrawerKey(event: KeyboardEvent) {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') {
      drawerCollapsed = true;
      return;
    }
    drawerCollapsed = false;
    resizeDrawer(
      event.key === 'End' ? drawerLimit() : drawerHeight + (event.key === 'ArrowUp' ? 24 : -24),
    );
  }

  let discardPending = $state(false);
  let leaveResolve: ((allow: boolean) => void) | null = null;
  let workshopError = $state('');
  let workshopErrorCanCopy = $state(false);
  let sourceError = $state('');
  function cancelLeave() {
    if (workshopBusy) return;
    discardPending = false;
    workshopError = '';
    const resolve = leaveResolve;
    leaveResolve = null;
    resolve?.(false);
  }
  let target = $state<{ file: string; from: number; to: number; original: string } | null>(null);
  function generate(): Generated {
    if (workshopKind === 'table') return table(asset, rows, format) as Generated;
    if (workshopKind === 'draw') return drawing(asset, items, arrows, stroke) as Generated;
    throw Error('Aucun atelier ouvert.');
  }
  function signature(result: Generated) {
    return JSON.stringify([asset, result.model, result.tex]);
  }
  const generated = $derived.by(() => {
    if (!workshopKind) return null;
    try {
      return generate();
    } catch {
      return null;
    }
  });
  const source = $derived(generated?.tex ?? '');
  const dirtyWorkshop = $derived(
    !!workshopKind && (!generated || signature(generated) !== savedSignature),
  );
  const previewStale = $derived(
    !!previewBytes && (!generated || signature(generated) !== previewSignature),
  );
  let copied = $state('');
  async function copyCode() {
    await navigator.clipboard.writeText(source);
    copied = 'Copié';
    setTimeout(() => (copied = ''), 1500);
  }
  function setWorkshop(kind: 'table' | 'draw') {
    workshopKind = kind;
    codeOpen = false;
    mode = '';
    workshopNotice = '';
    workshopError = '';
    previewBytes = null;
    previewOpen = false;
    previewLog = '';
    previewSignature = '';
    drawer = 'code';
    discardPending = false;
    if (view) {
      const { from, to } = view.state.selection.main;
      target = { file: active, from, to, original: view.state.doc.toString() };
    }
    onworkshop(true);
  }
  function finishWorkshop() {
    workshopKind = '';
    edited = null;
    target = null;
    previewBytes = null;
    previewLog = '';
    workshopNotice = '';
    workshopError = '';
    discardPending = false;
    onworkshop(false);
  }
  async function leaveWorkshop(): Promise<boolean> {
    if (!workshopKind) return true;
    if (workshopBusy || discardPending) return false;
    if (previewBusy) return false;
    if (!dirtyWorkshop) {
      finishWorkshop();
      return true;
    }
    discardPending = true;
    workshopError = '';
    return new Promise<boolean>((resolve) => (leaveResolve = resolve));
  }
  async function chooseLeave(choice: 'save' | 'copy' | 'discard') {
    if (workshopBusy || !leaveResolve) return;
    if (choice !== 'discard') {
      const saved = await workshopAction(() => saveWorkshop(choice === 'copy'), true);
      if (!saved || dirtyWorkshop) return;
    }
    const resolve = leaveResolve;
    leaveResolve = null;
    finishWorkshop();
    resolve(true);
  }
  export function closeWorkshop() {
    return leaveWorkshop();
  }
  export function hasUnsavedWorkshop() {
    return dirtyWorkshop;
  }
  async function begin(kind: string) {
    if (workshopKind && !(await leaveWorkshop())) return;
    edited = null;
    savedSignature = '';
    format = defaults();
    stroke = defaultStroke();
    arrows = true;
    asset = kind === 'table' ? 'tableau' : 'schema';
    rows = table(asset, 'Nom;Valeur\nA;1').model.rows;
    items = [];
    setWorkshop(kind === 'table' ? 'table' : 'draw');
  }
  async function editAsset(path: string) {
    const json = await invoke<string>('load', { name: path });
    const model = JSON.parse(json) as AssetModel;
    const base = path.replace(/\.(tab|tikz)\.json$/, '');
    const tex = names.includes(base + '.tex')
      ? await invoke<string>('load', { name: base + '.tex' })
      : null;
    if (model.version !== 1 && model.version !== 2) throw Error('Version du modèle inconnue.');
    asset = base.split('/').pop() ?? '';
    const isTable = path.endsWith('.tab.json');
    if (isTable) {
      const loaded = loadTable(model);
      rows = loaded.rows;
      format = loaded.format;
    } else {
      const loaded = loadDrawing(model);
      items = loaded.items;
      arrows = loaded.arrows;
      stroke = loaded.stroke;
    }
    setWorkshop(isTable ? 'table' : 'draw');
    let baseline: string | null = null;
    let compactBaseline: string | null = null;
    let previousBaseline: string | null = null;
    try {
      if (model.version === 1) {
        if (isTable)
          baseline = legacyTable(
            asset,
            model.rows as Parameters<typeof legacyTable>[1],
            model.format as Parameters<typeof legacyTable>[2],
          ).tex;
        else {
          const elements = model.elements as { type: string; from?: number; to?: number }[];
          const shapes = elements.filter((e) => e.type !== 'arrow') as unknown as Parameters<
            typeof legacyDrawing
          >[1];
          const edges = elements
            .filter(
              (e): e is { type: string; from: number; to: number } =>
                e.type === 'arrow' && typeof e.from === 'number' && typeof e.to === 'number',
            )
            .map((e) => ({ from: e.from, to: e.to }));
          const oldStyle = model.stroke as Parameters<typeof legacyDrawing>[3];
          const manual =
            edges.length > 0 &&
            (edges.length !== shapes.length - 1 ||
              edges.some((e, i) => e.from !== i || e.to !== i + 1));
          const style = oldStyle
            ? { ...oldStyle, ...(manual ? { links: edges } : {}) }
            : manual
              ? { direction: '->' as const, weight: 0.6, dashed: false, links: edges }
              : undefined;
          baseline = legacyDrawing(
            asset,
            shapes,
            (model.arrows as boolean | undefined) ?? edges.length > 0,
            style,
          ).tex;
        }
      } else if (isTable) {
        baseline = table(asset, rows, format, true).tex;
        compactBaseline = table(asset, rows, format, 'compact-v21').tex;
        previousBaseline = table(asset, rows, format, 'compact-v22').tex;
      } else baseline = generate().tex;
    } catch {
      /* Unknown legacy extras require Save As, never overwrite. */
    }
    const same = (a: string | null, b: string | null) =>
      a !== null && b !== null && a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
    const result = generate();
    const conflict =
      tex !== null &&
      !same(tex, baseline) &&
      !same(tex, compactBaseline) &&
      !same(tex, previousBaseline) &&
      !same(tex, result.tex);
    edited = { base, json, tex, model, conflict };
    savedSignature = signature(result);
    if (conflict)
      workshopNotice =
        'Le fichier .tex a été modifié manuellement. Enregistrez sous un autre nom pour le préserver.';
    if (tex === null) {
      savedSignature = '';
      workshopNotice = 'Le fichier .tex est absent. Enregistrez pour le recréer.';
    }
  }
  function baseName() {
    if (!/^[\p{L}\p{N}_-]{1,80}$/u.test(asset))
      throw Error('Utilisez des lettres latines, chiffres, tirets ou underscores.');
    if (edited && edited.base.split('/').pop() === asset) return edited.base;
    return (workshopKind === 'table' ? 'Tableau/' : 'TikZ/') + asset;
  }
  async function workshopAction(fn: () => Promise<void>, canCopy = false) {
    if (workshopBusy || previewBusy) return false;
    workshopBusy = true;
    workshopNotice = '';
    workshopErrorCanCopy = false;
    try {
      await fn();
      workshopError = '';
      return true;
    } catch (e) {
      workshopError = e instanceof Error ? e.message : String(e);
      workshopErrorCanCopy =
        canCopy && /existe déjà|a changé|modifié manuellement/i.test(workshopError);
      return false;
    } finally {
      workshopBusy = false;
    }
  }
  async function saveWorkshop(asCopy = false) {
    if (room) throw Error('Terminez la coédition avant de modifier cet élément.');
    baseName(); // Validate before selecting a copy name.
    await flush();
    if (asCopy) await refresh();
    const folder = workshopKind === 'table' ? 'Tableau/' : 'TikZ/';
    const taken = (candidate: string) =>
      names.some((n) => n.toLowerCase().startsWith((folder + candidate + '.').toLowerCase()));
    if (asCopy && (edited?.base.split('/').pop() === asset || taken(asset))) {
      const stem = asset.slice(0, 65);
      let candidate = stem + '-copie',
        i = 2;
      while (taken(candidate)) candidate = stem + '-copie-' + i++;
      asset = candidate;
    }
    const base = baseName();
    const result = generate();
    const prior = edited?.base === base ? edited : null;
    if (prior?.conflict)
      throw Error('Le .tex a été modifié manuellement. Choisissez Enregistrer sous.');
    const merged = { ...edited?.model, ...result.model };
    const json = JSON.stringify(merged, null, 2);
    const files: Change[] = [
      {
        name: base + (workshopKind === 'table' ? '.tab.json' : '.tikz.json'),
        original: prior?.json ?? null,
        content: json,
      },
      { name: base + '.tex', original: prior?.tex ?? null, content: result.tex },
    ];
    await invoke('workshop_write', { files });
    edited = { base, json, tex: result.tex, model: merged, conflict: false };
    savedSignature = signature(result);
    workshopNotice = 'Enregistré : ' + base + '.tex';
    await refresh();
  }
  async function insertWorkshop() {
    if (!edited || dirtyWorkshop || edited.conflict || !target || !edited.tex)
      throw Error('Enregistrez l’atelier avant de l’insérer.');
    if (room) throw Error('Terminez la coédition avant d’insérer cet élément.');
    if (!/\.tex$/i.test(target.file) || target.file === edited.base + '.tex')
      throw Error('Sélectionnez un autre fichier .tex pour insérer cet élément.');
    await flush();
    const deps: DependencySet = generate();
    const file = target.file;
    const activeText = await invoke<string>('load', { name: file });
    if (activeText !== target.original)
      throw Error(
        'La source a changé depuis l’ouverture de l’atelier. Fermez puis rouvrez pour actualiser le curseur.',
      );
    const masterText = file === main ? activeText : await invoke<string>('load', { name: main });
    let inserted = insertReference(activeText, edited.base + '.tex', target.from, target.to);
    const files: Change[] = [];
    if (file === main) inserted = addDependencies(inserted, deps);
    else {
      const updatedMaster = addDependencies(masterText, deps);
      if (updatedMaster !== masterText)
        files.push({ name: main, original: masterText, content: updatedMaster });
    }
    if (inserted !== activeText)
      files.push({ name: file, original: activeText, content: inserted });
    if (files.length) await invoke('workshop_write', { files });
    if (file === active && view && inserted !== activeText) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: inserted },
        selection: { anchor: Math.min(inserted.length, target.from) },
      });
      clearTimeout(timer);
      original = inserted;
      content = inserted;
      onsaved();
    }
    workshopBusy = false;
    finishWorkshop();
    await refresh();
    onopenfile();
    await tick();
    view?.focus();
  }
  async function compileWorkshop(download = false) {
    if (previewBusy || workshopBusy) return;
    previewBusy = true;
    previewOpen = true;
    previewLog = '';
    workshopNotice = '';
    try {
      const result = generate();
      const sig = signature(result);
      const output = await invoke<{ success: boolean; pdf: number[] | null; log: string }>(
        'workshop_preview',
        { tex: previewDocument(result.tex, result), download },
      );
      previewLog = output.log;
      if (output.success && output.pdf) {
        previewBytes = Uint8Array.from(output.pdf).buffer;
        previewSignature = sig;
        workshopNotice = 'Aperçu PDF compilé.';
      } else {
        previewBytes = null;
        drawer = 'diagnostics';
        drawerCollapsed = false;
        workshopNotice = 'La compilation de l’aperçu a échoué.';
      }
    } catch (e) {
      previewLog = String(e);
      drawer = 'diagnostics';
      drawerCollapsed = false;
      workshopNotice = 'La compilation de l’aperçu a échoué.';
      previewBytes = null;
    } finally {
      previewBusy = false;
    }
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
    leaveResolve?.(false);
    clearTimeout(timer);
    completionSources.clear();
    linter?.dispose();
    view?.destroy();
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  });
</script>

<svelte:window
  onbeforeunload={(e) => {
    if (content !== original || dirtyWorkshop || workshopBusy) {
      e.preventDefault();
      e.returnValue = '';
    }
  }}
  onfocus={() => {
    if (active && !busy && !workshopKind)
      void act(async () => {
        await refresh();
        if (content === original && (await invoke<string>('load', { name: active })) !== original)
          await open(active);
      });
  }}
/>
<aside class="explorer">
  <div class="tree-content">
    <div class="pane-label">
      <span>{i18n.t('studio.files')}</span><button
        class="upload-action"
        title="Importer des sources LaTeX ou des images"
        aria-label="Importer des sources LaTeX ou des images"
        onclick={() => pickUpload(false)}
      >
        <Icon name="upload" />
      </button><button
        class="filter-toggle"
        bind:this={filterButton}
        aria-expanded={filtering}
        aria-label="Filtrer les fichiers et dossiers"
        title="Filtrer les fichiers et dossiers"
        onclick={toggleFilter}
      >
        <Icon name="filter" />
      </button><button
        disabled={busy}
        title="Créer un fichier ou un dossier"
        aria-label="Créer un fichier ou un dossier"
        aria-expanded={adding}
        onclick={toggleCreation}
      >
        <Icon name="plus" />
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
        <div class="create-kind">
          {#each ['file', 'folder'] as k (k)}<button
              type="button"
              aria-pressed={kindToCreate === k}
              onclick={() => {
                kindToCreate = k;
                nameInput?.focus();
                fresh = '';
              }}
            >
              <Icon name={k === 'file' ? 'file' : 'folderPlus'} />{k === 'file'
                ? 'Fichier'
                : 'Dossier'}
            </button>{/each}
        </div>
        <input
          bind:this={nameInput}
          bind:value={fresh}
          onkeydown={(e) => {
            if (e.key === 'Escape') adding = false;
          }}
          aria-label={kindToCreate === 'folder' ? 'Nom du dossier' : i18n.t('editor.label3')}
          placeholder={kindToCreate === 'file' ? 'Ex. chapitre.tex' : 'Ex. chapitres'}
        /><button disabled={!fresh || busy}>Créer</button>
      </form>{/if}
    {#if filtering}
      <input
        bind:this={filterInput}
        type="search"
        onkeydown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeFilter();
            filterButton.focus();
          }
        }}
        class="filter"
        placeholder={i18n.t('editor.label1')}
        bind:value={filter}
        aria-label={i18n.t('editor.label1')}
      />
    {/if}
    <nav class="file-tree" aria-label={i18n.t('editor.label2')}>
      <FileTree
        {main}
        move={startMove}
        remove={(name, folder) => {
          notice = '';
          deletion = { name, folder };
          mode = 'delete';
        }}
        files={[...names, ...mediaFiles, ...folders].filter((n) =>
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
    type="file"
    onchange={(e) => {
      uploads = Array.from(e.currentTarget.files ?? [], (file) => ({
        file,
        destination: file.name,
        error: '',
      }));
      if (uploads.length) {
        notice = '';
        mode = 'upload';
      }
      e.currentTarget.value = '';
    }}
  />
  {#if room}<div class="room-strip">
      <span>{i18n.t('studio.roomInfo')}</span><a href={room} target="_blank" rel="noreferrer">
        {i18n.t('studio.roomOpen')}
        <Icon name="open" />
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
          <Icon name="close" />
        </button>
      </div>
      <InsertMenu insert={insertTemplate} />
      <strong class="section-label">Ateliers</strong>
      <button
        onclick={() => {
          mode = 'math';
          codeOpen = false;
        }}
      >
        <Icon name="math" /> Palette mathématique…
      </button><button onclick={() => begin('table')}>
        <Icon name="table" /> Créer un tableau…
      </button><button onclick={() => begin('draw')}>
        <Icon name="draw" /> Dessiner en TikZ…
      </button><button
        onclick={() => {
          codeOpen = false;
          mode = 'image';
        }}
      >
        <Icon name="image" /> Ajouter une image…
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

{#if workshopKind}
  <section
    class="workshop-pane"
    aria-label={workshopKind === 'table' ? 'Atelier Tableau' : 'Atelier TikZ'}
  >
    <header class="workshop-heading">
      <div class="workshop-tabs">
        <button onclick={() => leaveWorkshop()}>{active}</button>
        <strong>{workshopKind === 'table' ? 'Tableaux' : 'TikZ'} · {asset}</strong>
        {#if dirtyWorkshop}<span class="workshop-dirty" title="Modifications non enregistrées">
            ●
          </span>{/if}
      </div>
      <label>
        Nom <input
          aria-label="Nom de l’atelier"
          bind:value={asset}
          disabled={workshopBusy || previewBusy}
        />
      </label>
      <button aria-expanded={previewOpen} onclick={() => (previewOpen = !previewOpen)}>
        {previewOpen ? 'Masquer l’aperçu' : 'Afficher l’aperçu'}
      </button>
      <button
        disabled={!generated || previewBusy || workshopBusy}
        onclick={() => void compileWorkshop()}
      >
        {previewBusy ? 'Compilation…' : 'Compiler l’aperçu'}
      </button>
      <HelpCenter initial={workshopKind === 'table' ? 'table' : 'tikz'} />
      <button
        aria-label="Fermer l’atelier"
        onclick={() => leaveWorkshop()}
        disabled={workshopBusy || previewBusy}
      >
        <Icon name="close" />
      </button>
    </header>
    <div class="workshop-body" class:with-preview={previewOpen}>
      <div
        class="workshop-canvas"
        bind:this={workshopCanvas}
        inert={workshopBusy}
        style={`--workshop-code-height:${drawerHeight}px`}
      >
        {#if workshopKind === 'table'}<TableEditor bind:rows bind:format />{:else}<TikzEditor
            bind:items
            bind:arrows
            bind:stroke
          />{/if}
        {#if !drawerCollapsed}<button
            class="workshop-drawer-handle"
            aria-label="Ajuster la hauteur du code"
            title="Glisser, flèches haut/bas ou double-clic pour réinitialiser"
            onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onpointermove={dragDrawer}
            onkeydown={resizeDrawerKey}
            ondblclick={() => resizeDrawer(185)}
          ></button>{/if}
        <div class="workshop-drawer" class:collapsed={drawerCollapsed}>
          <div class="workshop-drawer-tabs" role="tablist" aria-label="Code et diagnostics">
            <button
              role="tab"
              aria-selected={drawer === 'code'}
              onclick={() => {
                drawer = 'code';
                drawerCollapsed = false;
              }}
            >
              Code LaTeX
            </button>
            <button
              role="tab"
              aria-selected={drawer === 'diagnostics'}
              onclick={() => {
                drawer = 'diagnostics';
                drawerCollapsed = false;
              }}
            >
              Diagnostics
            </button>
            {#if drawer === 'code'}<button
                class="workshop-copy"
                disabled={!source}
                onclick={() => void copyCode().catch((e) => (workshopNotice = String(e)))}
              >
                {copied || 'Copier le code'}
              </button>{/if}
            <button
              class="workshop-drawer-toggle"
              aria-expanded={!drawerCollapsed}
              onclick={() => (drawerCollapsed = !drawerCollapsed)}
            >
              {drawerCollapsed ? 'Afficher le code' : 'Réduire le code'}
            </button>
          </div>
          {#if !drawerCollapsed}<pre>{drawer === 'code'
                ? source || 'Complétez le modèle pour générer le code.'
                : previewLog || 'Aucun diagnostic. Compilez l’aperçu.'}</pre>{/if}
        </div>
      </div>
      {#if previewOpen}<aside class="workshop-preview">
          <header>
            <h3>Aperçu compilé isolé</h3>
          </header>
          {#if previewStale}<small> Aperçu à actualiser. </small>{/if}
          {#if previewBytes}<WorkshopPdfPreview data={previewBytes} />{:else}<div
              class="workshop-empty"
            >
              <Icon name="file" />
              <p>{previewBusy ? 'Compilation du modèle seul…' : 'Aucun PDF compilé'}</p>
              <small> Compilation isolée du document maître. </small>
            </div>{/if}
          {#if previewLog && !previewBytes && !previewBusy}<button
              disabled={workshopBusy}
              onclick={() => void compileWorkshop(true)}
            >
              Réessayer avec téléchargement des paquets
            </button>{/if}
        </aside>{/if}
    </div>
    {#if workshopNotice}<p role="status" class="workshop-status">{workshopNotice}</p>{/if}
    <footer class="workshop-footer">
      <span>
        {workshopKind === 'table'
          ? (rows[0]?.length ?? 0) + ' colonnes · ' + rows.length + ' lignes'
          : items.length + ' formes'}
      </span>
      <button
        disabled={workshopBusy || previewBusy}
        onclick={() => void workshopAction(() => saveWorkshop(true), true)}
      >
        Enregistrer sous
      </button>
      <button
        disabled={workshopBusy || previewBusy}
        onclick={() => void workshopAction(() => saveWorkshop(), true)}
      >
        Enregistrer
      </button>
      <button
        class="solid"
        title={dirtyWorkshop
          ? 'Enregistrez le modèle avant insertion.'
          : !target || !/\.tex$/i.test(target.file) || target.file === edited?.base + '.tex'
            ? 'Sélectionnez un autre fichier .tex pour insérer.'
            : ''}
        disabled={!edited ||
          dirtyWorkshop ||
          edited.conflict ||
          !edited.tex ||
          !target ||
          !/\.tex$/i.test(target.file) ||
          target.file === edited.base + '.tex' ||
          workshopBusy ||
          previewBusy}
        onclick={() => void workshopAction(insertWorkshop)}
      >
        Insérer dans {target?.file ?? active}
      </button>
    </footer>
  </section>
{/if}

{#if mode}<dialog
    use:modal
    class="atelier"
    class:compact={mode === 'move'}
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
            upload: 'Importer dans le projet',
            move: 'Déplacer ou renommer',
            delete: 'Confirmer la suppression',
            media: mediaName,
          }[mode]}
        </h2>
      </div>
      <button aria-label="Fermer l’atelier" onclick={closeModal}><Icon name="close" /></button>
    </header>
    <div class="atelier-body">
      {#if mode === 'move'}
        <form
          class="move-form"
          onsubmit={(e) => {
            e.preventDefault();
            void act(moveEntry);
          }}
        >
          <small>Emplacement actuel · {moving.name}</small>
          <label>
            Dossier de destination<select bind:value={moving.parent} disabled={busy}>
              <option value="">Racine du projet</option>
              {#each folders.filter((f) => !moving.folder || !f.startsWith(moving.name + '/')) as folder (folder)}
                <option value={folder}>{folder.slice(0, -1)}</option>
              {/each}
            </select>
          </label>
          <label>Nom<input required bind:value={moving.leaf} disabled={busy} /></label>
          <bdi>/{moving.parent}{moving.leaf}</bdi>
          <small>
            Pensez à actualiser les chemins dans les commandes LaTeX qui utilisent cet élément.
          </small>
          <div class="actions">
            <button type="button" disabled={busy} onclick={closeModal}>Annuler</button>
            <button
              class="solid"
              disabled={busy || !moving.leaf.trim() || moving.name === moving.parent + moving.leaf}
            >
              Appliquer
            </button>
          </div>
        </form>
      {:else if mode === 'delete'}
        <p>Supprimer définitivement <strong>{deletion.name}</strong> du projet ?</p>
        {#if deletion.folder}<small>Seuls les dossiers vides peuvent être supprimés.</small>{/if}
        <div class="actions">
          <button disabled={busy} onclick={closeModal}>Annuler</button><button
            class="danger"
            disabled={busy}
            onclick={() => act(removeEntry)}
          >
            <Icon name="trash" />Supprimer
          </button>
        </div>
      {:else if mode === 'upload'}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void act(importFiles);
          }}
        >
          <small>
            Par défaut, les fichiers sont placés à la racine. Pour les ranger, indiquez un chemin
            comme chapitres/intro.tex.
          </small>
          {#each uploads as entry, i (entry.file)}
            <div class="upload-row">
              <label>
                {entry.file.name}<input
                  disabled={busy}
                  aria-label={uploads.length === 1
                    ? 'Chemin dans le projet'
                    : 'Chemin de ' + entry.file.name}
                  required
                  bind:value={entry.destination}
                />
              </label>
              <button
                type="button"
                aria-label={'Retirer ' + entry.file.name}
                disabled={busy}
                onclick={() => {
                  uploads.splice(i, 1);
                  if (!uploads.length) closeModal();
                }}
              >
                <Icon name="close" />
              </button>
            </div>
            {#if entry.error}<small role="alert">{entry.error}</small>{/if}
          {/each}
          <button class="solid" disabled={busy}>
            <Icon name="upload" />{busy
              ? 'Import en cours…'
              : uploads.length === 1
                ? 'Importer le fichier'
                : 'Importer les ' + uploads.length + ' fichiers'}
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
        {/if}
      {/if}
      {#if notice}<div role="alert" class="editor-alert">{notice}</div>{/if}
    </div>
  </dialog>{/if}

{#if discardPending || workshopError || sourceError}
  <dialog
    use:modal
    class="atelier safety-dialog"
    class:critical={!!(workshopError || sourceError)}
    aria-labelledby="safety-title"
    oncancel={(e) => {
      e.preventDefault();
      if (workshopBusy) return;
      if (discardPending) cancelLeave();
      else {
        workshopError = '';
        sourceError = '';
      }
    }}
  >
    <header>
      <h2 id="safety-title">
        {#if workshopError || sourceError}<span class="critical-symbol" aria-hidden="true">
            !
          </span>{/if}
        {workshopError || sourceError ? 'Action impossible' : 'Modifications non enregistrées'}
      </h2>
      <button
        aria-label="Fermer le message"
        disabled={workshopBusy}
        onclick={() => {
          if (discardPending) cancelLeave();
          else {
            workshopError = '';
            sourceError = '';
          }
        }}
      >
        <Icon name="close" />
      </button>
    </header>
    <div class="atelier-body">
      {#if discardPending}
        <p>Enregistrer « {asset} » avant de quitter l’atelier ?</p>
        <p>
          Quitter sans enregistrer perd uniquement les modifications depuis le dernier
          enregistrement. Les fichiers déjà enregistrés sont conservés.
        </p>
      {/if}
      {#if workshopError || sourceError}
        <p role="alert" class="safety-error">{workshopError || sourceError}</p>
        <p class="safety-preserved"><strong>Vos modifications restent disponibles.</strong></p>
        <p>
          {workshopErrorCanCopy && workshopError
            ? 'Choisissez un autre nom ou enregistrez une copie.'
            : 'Corrigez le problème puis réessayez.'}
        </p>
      {/if}
      <div class="safety-actions">
        {#if discardPending}
          <button
            disabled={workshopBusy}
            onclick={() => void chooseLeave('discard')}
            class="danger-action"
          >
            Quitter sans enregistrer
          </button>
          {#if workshopError && workshopErrorCanCopy}
            <button disabled={workshopBusy || !generated} onclick={() => void chooseLeave('copy')}>
              Enregistrer une copie et quitter
            </button>
          {/if}
          <button disabled={workshopBusy} onclick={cancelLeave}>Continuer l’édition</button>
          <button class="solid" disabled={workshopBusy} onclick={() => void chooseLeave('save')}>
            {workshopBusy ? 'Enregistrement…' : 'Enregistrer et quitter'}
          </button>
        {:else}
          <button
            disabled={workshopBusy}
            onclick={() => {
              workshopError = '';
              sourceError = '';
            }}
          >
            Continuer l’édition
          </button>
          {#if workshopError && workshopErrorCanCopy}
            <button
              class="solid"
              disabled={workshopBusy || !generated}
              onclick={() => void workshopAction(() => saveWorkshop(true), true)}
            >
              Enregistrer une copie
            </button>
          {/if}
        {/if}
      </div>
    </div>
  </dialog>
{/if}

<style>
  dialog.compact {
    width: min(470px, 94vw);
  }
  .move-form {
    overflow-wrap: anywhere;
    grid-template-columns: minmax(0, 1fr);
  }
  .move-form select {
    max-width: 100%;
    padding: 9px;
  }
  .move-form bdi {
    color: var(--accent);
    background: var(--soft);
    padding: 10px;
    border-radius: 8px;
  }
  .move-form .actions {
    justify-content: flex-end;
  }

  .section-label {
    font-size: 12px;
    color: var(--muted);
    padding: 12px 8px 4px;
    border-top: 1px solid var(--line);
  }

  .upload-row,
  .create-kind {
    display: flex;
    align-items: end;
    gap: 6px;
  }
  .upload-row label,
  .create-kind button {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .new-source {
    display: grid;
    gap: 8px;
  }
  .filter-toggle[aria-expanded='true'] {
    background: var(--selected);
    color: var(--accent);
    border-color: var(--accent);
  }
  .explorer .pane-label {
    gap: 4px;
    flex-wrap: wrap;
  }
  .explorer .pane-label button {
    padding: 5px;
    min-width: 30px;
    height: 32px;
  }
  .new-source input {
    min-width: 0;
  }

  .create-kind button[aria-pressed='true'] {
    background: var(--selected);
    color: var(--accent);
  }
  button.danger,
  button.danger:hover {
    background: #b42335;
    color: white;
  }

  :global(.atelier-body) {
    grid-template-columns: minmax(0, 1fr);
  }
  pre {
    overflow: auto;
    max-height: 180px;
    background: var(--soft);
    padding: 12px;
  }

  .safety-dialog {
    width: min(550px, 92vw);
  }
  .safety-dialog .atelier-body {
    gap: 12px;
  }
  .safety-dialog p {
    margin: 0;
    line-height: 1.5;
  }
  /* Critical alerts use a solid, high-contrast red surface in both themes.
     The ordinary unsaved-draft question remains a neutral confirmation. */
  dialog.safety-dialog.critical {
    color: #fff4f5;
    background: #9b1c31;
    border: 1px solid #f48b96;
    box-shadow: 0 18px 64px #310007b3;
  }
  .safety-dialog.critical header {
    color: inherit;
    background: transparent;
    border-bottom: 1px solid #ffffff48;
  }
  .safety-dialog.critical h2 {
    display: flex;
    align-items: center;
    gap: 11px;
    color: #fff;
  }
  .critical-symbol {
    display: inline-grid;
    place-items: center;
    flex: 0 0 28px;
    height: 28px;
    border: 2px solid currentColor;
    border-radius: 50%;
    font-size: 19px;
    font-weight: 800;
  }
  .safety-error {
    color: #fff;
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .safety-preserved {
    color: #fff4f5;
  }
  .safety-dialog.critical .atelier-body {
    background: transparent;
    padding-top: 20px;
  }
  .safety-dialog.critical .safety-actions {
    padding-top: 14px;
    margin-top: 4px;
    border-top: 1px solid #ffffff48;
  }
  .safety-dialog.critical button {
    background: #761326;
    color: #fff;
    border-color: #ffb6bf;
  }
  .safety-dialog.critical button:hover:not(:disabled) {
    background: #5d0d1b;
  }
  .safety-dialog.critical button.solid {
    background: #fff4f5;
    color: #741326;
    border-color: #fff;
    font-weight: 700;
  }
  .safety-dialog.critical button.solid:hover:not(:disabled) {
    background: #fff;
  }
  .safety-dialog.critical button:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 3px;
  }
  .safety-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  .danger-action {
    color: var(--error);
    border-color: var(--error);
    margin-inline-end: auto;
  }
</style>
