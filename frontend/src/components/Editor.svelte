<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount, onDestroy, tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { i18n } from '../lib/i18n.svelte';
  import { invoke as call, localStudio, fileBase64, projectId } from '../lib/transport';
  import { basicSetup, EditorView } from 'codemirror';
  import { StateField, StateEffect } from '@codemirror/state';
  import { Decoration, keymap, type DecorationSet } from '@codemirror/view';
  import {
    acceptCompletion,
    autocompletion,
    insertCompletionText,
    pickedCompletion,
    type CompletionContext,
  } from '@codemirror/autocomplete';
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
    type Format,
    type Stroke,
    defaults,
    defaultStroke,
    validLink,
  } from '../lib/assets';
  import InsertMenu from './InsertMenu.svelte';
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
    folders = $state<string[]>([]),
    uploads = $state<{ file: File; destination: string; error: string }[]>([]),
    deletion = $state({ name: '', folder: false }),
    kindToCreate = $state('file'),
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
  const completionSources = new Map<string, Promise<string>>();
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
        basicSetup,
        autocompletion({
          override: [completion],
          activateOnTyping: true,
          activateOnTypingDelay: 120,
          interactionDelay: 0,
          maxRenderedOptions: 12,
        }),
        keymap.of([{ key: 'Tab', run: acceptCompletion }]),
        EditorView.baseTheme({
          '.cm-tooltip-autocomplete': {
            backgroundColor: 'var(--soft)',
            color: 'var(--ink)',
            border: '1px solid var(--line)',
            borderRadius: '6px',
          },
          '.cm-tooltip-autocomplete ul li[aria-selected=true]': {
            backgroundColor: 'var(--selected)',
            color: 'var(--accent)',
          },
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
  type AssetModel = {
    version: number;
    name: string;
    environment?: string;
    rows?: Cell[][];
    format?: Format;
    stroke?: Stroke;
    arrows?: boolean;
    library?: string;
    elements?: (Shape | { type: 'arrow'; from: number; to: number })[];
    [key: string]: unknown;
  };
  let edited = $state<{ base: string; json: string; tex: string | null; model: AssetModel } | null>(
    null,
  );
  let source = $derived.by(() => {
    try {
      return mode === 'table'
        ? table(asset, rows, format).tex
        : mode === 'draw'
          ? drawing(asset, items, arrows, stroke).tex
          : '';
    } catch {
      return '';
    }
  });
  let copied = $state('');
  async function copyCode() {
    await navigator.clipboard.writeText(source);
    copied = 'Copié';
    setTimeout(() => (copied = ''), 1500);
  }
  function begin(kind: string) {
    edited = null;
    codeOpen = false;

    format = defaults();
    stroke = defaultStroke();
    arrows = true;
    asset = kind === 'table' ? 'tableau' : 'schema';
    rows = table(asset, 'Nom;Valeur\nA;1').model.rows;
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
        !model.rows[0]?.length ||
        model.rows.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== model.rows?.[0]?.length ||
            row.some((c) => typeof c.content !== 'string' || /[\n]/.test(c.content)),
        )
      )
        throw Error('Ce modèle doit être édité dans la source JSON.');
      rows = model.rows;
      format = model.format ?? defaults();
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
      const style = model.stroke ?? defaultStroke();
      const manual =
        edges.length > 0 &&
        (edges.length !== shapes.length - 1 ||
          edges.some((e, i) => e.from !== i || e.to !== i + 1));
      if (manual || (style.links && model.arrows !== false))
        style.links = edges.map(({ from, to }) => ({ from, to }));
      if (
        style.links &&
        (!Array.isArray(style.links) || style.links.some((link) => !validLink(link, shapes.length)))
      )
        throw Error('Liaison invalide.');
      items = shapes;
      arrows = model.arrows ?? edges.length > 0;
      stroke = style;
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
    const result = isTable ? table(asset, rows, format) : drawing(asset, items, arrows, stroke);
    if (!isTable) await requirePackage('tikz');
    const prior = edited?.base === base ? edited : null;
    const merged = { ...prior?.model, ...result.model };
    const json = base + (isTable ? '.tab.json' : '.tikz.json'),
      saved = JSON.stringify(merged, null, 2);
    await invoke('save', { name: json, original: prior?.json ?? null, content: saved });
    edited = { base, json: saved, tex: prior?.tex ?? null, model: merged };
    await invoke('save', {
      name: base + '.tex',
      original: prior?.tex ?? null,
      content: result.tex,
    });
    if (!prior && view) {
      const input = '\\input{' + base + '.tex}';
      const doc = view.state.doc.toString();
      const start = /^[ \t]*\\begin\s*\{document\}/m.exec(doc);
      const end = /^[ \t]*\\end\s*\{document\}/m.exec(doc);
      const { from, to } = view.state.selection.main;
      if (
        start &&
        end &&
        start.index < end.index &&
        (from < start.index + start[0].length || to > end.index)
      ) {
        const insert = '\n' + input + '\n';
        view.dispatch({
          changes: { from: end.index, insert },
          selection: { anchor: end.index + insert.length },
          scrollIntoView: true,
        });
      } else view.dispatch(view.state.replaceSelection(input));
    }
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
    completionSources.clear();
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
        {:else if mode === 'table' || mode === 'draw'}
          <label>{i18n.t('editor.label8')} <input bind:value={asset} /></label>
          {#if mode === 'table'}<TableEditor bind:rows bind:format />{:else}<TikzEditor
              bind:items
              bind:arrows
              bind:stroke
            />{/if}
          {#if source}<details>
              <summary>Code LaTeX</summary>
              <pre>{source}</pre>
              <button onclick={() => act(copyCode)}>{copied || 'Copier le code'}</button>
            </details>{/if}
          <div class="actions">
            <button class="solid" onclick={() => act(insert)}>
              {edited ? i18n.t('editor.update') : i18n.t('editor.label16')}
            </button><button onclick={() => (mode = '')}>
              {i18n.t('editor.label17')}
            </button>
          </div>{/if}
      {/if}
      {#if notice}<div role="alert" class="editor-alert">{notice}</div>{/if}
    </div>
  </dialog>{/if}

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
</style>
