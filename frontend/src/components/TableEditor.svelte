<script lang="ts">
  import { tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import Icon from './Icon.svelte';
  import {
    applyBorderScope,
    resolvedBorders,
    transposeBorderStyles,
    changeAxis,
    copyTable,
    expandedRange,
    inRange,
    mergeCells,
    mergeWouldLose,
    ownerMap,
    parseDelimited,
    pasteCells,
    range,
    splitCells,
    table,
    type BorderScope,
    type Align,
    type Cell,
    type Format,
    type Position,
    type Range,
    type TableState,
  } from '../lib/table-assets';

  let { rows = $bindable(), format = $bindable() }: { rows: Cell[][]; format: Format } = $props();
  let active = $state<Position>({ r: 0, c: 0 });
  let borderScope = $state<BorderScope>('table');
  let borderChoice = $state<Format['borders']>('grid');
  const borderScopes: { value: BorderScope; label: string; highlight: string }[] = [
    { value: 'cell', label: 'Cellules', highlight: 'M10 10h8v8h-8z' },
    { value: 'row', label: 'Lignes', highlight: 'M2 10h24v8H2z' },
    { value: 'column', label: 'Colonnes', highlight: 'M10 2h8v24h-8z' },
    { value: 'table', label: 'Tableau', highlight: 'M2 2h24v24H2z' },
  ];
  const borderPresets: { value: Format['borders']; label: string }[] = [
    { value: 'none', label: 'Aucune' },
    { value: 'rows', label: 'Horizontales' },
    { value: 'columns', label: 'Verticales' },
    { value: 'grid', label: 'Grille' },
    { value: 'booktabs', label: 'Booktabs · publication' },
  ];
  let borderOpen = $state(false);
  let pickerPosition = $state({ left: 8, top: 8, width: 292, maxHeight: 320, above: false });
  let borderPicker: HTMLDivElement;
  let borderTrigger: HTMLButtonElement;
  function positionBorders() {
    if (!borderTrigger) return;
    const trigger = borderTrigger.getBoundingClientRect();
    const width = Math.min(292, Math.max(80, window.innerWidth - 16));
    const below = window.innerHeight - trigger.bottom - 12;
    const top = trigger.top - 12;
    const above = below < 320 && top > below;
    pickerPosition = {
      left: Math.max(8, Math.min(trigger.left, window.innerWidth - width - 8)),
      top: above ? window.innerHeight - trigger.top + 4 : trigger.bottom + 4,
      width,
      maxHeight: Math.max(80, above ? top : below),
      above,
    };
  }
  const scopeLabel = $derived(borderScopes.find((item) => item.value === borderScope)?.label ?? '');
  async function toggleBorders() {
    borderOpen = !borderOpen;
    if (borderOpen) {
      positionBorders();
      await tick();
      borderPicker
        ?.querySelector<HTMLButtonElement>('.border-scope-tiles [aria-pressed="true"]')
        ?.focus();
    }
  }
  function closeBorders(restoreFocus = false) {
    borderOpen = false;
    if (restoreFocus) borderTrigger?.focus();
  }
  function dismissOutside(event: PointerEvent) {
    if (borderOpen && event.target instanceof Node && !borderPicker?.contains(event.target))
      closeBorders();
  }
  function borderEscape(event: KeyboardEvent) {
    if (borderOpen && event.key === 'Escape') {
      event.preventDefault();
      closeBorders(true);
    }
  }
  function chooseBorder(style: Format['borders']) {
    applyBorder(style);
    closeBorders(true);
  }
  let visualBorders = $derived(resolvedBorders(rows, format));
  const chosenBorder = $derived(
    borderScope === 'table' ? format.borders : borderChoice === 'booktabs' ? 'rows' : borderChoice,
  );
  function applyBorder(style: Format['borders']) {
    borderChoice = style;
    const target =
      borderScope === 'row' || borderScope === 'column'
        ? range(
            { r: Math.min(rows.length - 1, anchor.r), c: Math.min(width - 1, anchor.c) },
            { r: Math.min(rows.length - 1, active.r), c: Math.min(width - 1, active.c) },
          )
        : selected;
    update((draft) => applyBorderScope(draft, target, borderScope, style));
  }
  function markSegments(r: number, c: number, cell: Cell) {
    const h = cell.rowspan ?? 1,
      w = cell.colspan ?? 1;
    const marks: { side: 'top' | 'bottom' | 'left' | 'right'; start: number; size: number }[] = [];
    for (let j = 0; j < w; j++) {
      if (visualBorders.horizontal[r]?.[c + j])
        marks.push({ side: 'top', start: (100 * j) / w, size: 100 / w });
      if (r + h === rows.length && visualBorders.horizontal[r + h]?.[c + j])
        marks.push({ side: 'bottom', start: (100 * j) / w, size: 100 / w });
    }
    for (let i = 0; i < h; i++) {
      if (visualBorders.vertical[r + i]?.[c])
        marks.push({ side: 'left', start: (100 * i) / h, size: 100 / h });
      if (c + w === width && visualBorders.vertical[r + i]?.[c + w])
        marks.push({ side: 'right', start: (100 * i) / h, size: 100 / h });
    }
    return marks;
  }
  let anchor = $state<Position>({ r: 0, c: 0 });
  let history = $state<TableState[]>([]);
  let future = $state<TableState[]>([]);
  let lastEdit = '';
  let dragging = false;
  let editing = $state(false);
  let message = $state('');
  let mergePending = $state<Range | null>(null);
  let wrapper: HTMLDivElement;
  let importInput: HTMLInputElement;
  let width = $derived(rows[0]?.length ?? 0);
  let owners = $derived(ownerMap(rows));
  let selected = $derived(
    expandedRange(
      rows,
      range(
        { r: Math.min(rows.length - 1, anchor.r), c: Math.min(width - 1, anchor.c) },
        { r: Math.min(rows.length - 1, active.r), c: Math.min(width - 1, active.c) },
      ),
    ),
  );
  let cell = $derived(rows[active.r]?.[active.c]);
  let includesMerged = $derived.by(() =>
    rows.some((row, r) =>
      row.some(
        (item, c) =>
          inRange(selected, r, c) && ((item.rowspan ?? 1) > 1 || (item.colspan ?? 1) > 1),
      ),
    ),
  );
  let multiple = $derived(selected.top !== selected.bottom || selected.left !== selected.right);
  let selectedCount = $derived(
    (selected.bottom - selected.top + 1) * (selected.right - selected.left + 1),
  );
  let required = $derived.by(() => {
    try {
      return { packages: table('apercu', rows, format).packages, error: '' };
    } catch (error) {
      return { packages: [], error: String(error) };
    }
  });
  function remember() {
    history = [...history.slice(-39), copyTable(rows, format)];
    future = [];
  }
  function resetTransient() {
    lastEdit = '';
    editing = false;
    mergePending = null;
    message = '';
  }
  function clampSelection() {
    const r = Math.max(0, Math.min(rows.length - 1, active.r));
    const c = Math.max(0, Math.min((rows[0]?.length ?? 1) - 1, active.c));
    const target = ownerMap(rows)[r]?.[c] ?? { r, c };
    active = { ...target };
    anchor = { ...target };
  }
  function restore(snapshot: TableState) {
    const next = copyTable(snapshot.rows, snapshot.format);
    rows = next.rows;
    format = next.format;
    clampSelection();
    resetTransient();
  }
  function undo() {
    const snapshot = history.at(-1);
    if (!snapshot) return;
    history = history.slice(0, -1);
    future = [...future, copyTable(rows, format)];
    restore(snapshot);
  }
  function redo() {
    const snapshot = future.at(-1);
    if (!snapshot) return;
    future = future.slice(0, -1);
    history = [...history, copyTable(rows, format)];
    restore(snapshot);
  }
  function update(mutator: (draft: TableState) => void) {
    try {
      const draft = copyTable(rows, format);
      mutator(draft);
      ownerMap(draft.rows);
      if (JSON.stringify(draft) === JSON.stringify({ rows, format })) return true;
      remember();
      rows = draft.rows;
      format = draft.format;
      resetTransient();
      return true;
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
      mergePending = null;
      return false;
    }
  }
  function updateText(r: number, c: number, value: string) {
    const item = rows[r]?.[c];
    if (!item || item.content === value) return;
    const key = r + ',' + c;
    if (lastEdit !== key) remember();
    lastEdit = key;
    item.content = value;
    editing = true;
    message = '';
    mergePending = null;
  }
  function updateMetadata(key: 'caption' | 'label', value: string) {
    if ((format[key] ?? '') === value) return;
    if (lastEdit !== key) remember();
    lastEdit = key;
    format[key] = value;
  }
  function select(r: number, c: number, extend = false) {
    const target = owners[r]?.[c];
    if (!target) return;
    active = { ...target };
    if (!extend) anchor = { ...target };
    resetTransient();
  }
  function focusCell() {
    wrapper
      ?.querySelector<HTMLTextAreaElement>('[data-cell="' + active.r + ',' + active.c + '"]')
      ?.focus({ preventScroll: true });
  }
  function pointerStart(event: PointerEvent, r: number, c: number) {
    if (event.button !== 0) return;
    // Native Shift-click extends the textarea's text selection and can steal
    // focus back to the previous field. Grid selection owns this gesture.
    if (event.shiftKey) {
      event.preventDefault();
      select(r, c, true);
      focusCell();
    } else {
      select(r, c);
    }
    // Only an actual pointer drag needs a focus transfer on pointerup.
    dragging = false;
  }
  function pointerEnter(event: PointerEvent, r: number, c: number) {
    if (event.buttons === 1 && !editing) {
      dragging = true;
      select(r, c, true);
    }
  }
  function pointerEnd() {
    if (!dragging) return;
    dragging = false;
    focusCell();
  }
  function focused(r: number, c: number) {
    if (!dragging && (active.r !== r || active.c !== c)) select(r, c);
  }
  function selectRow(r: number) {
    borderScope = 'row';
    anchor = { r, c: 0 };
    active = { r, c: width - 1 };
    resetTransient();
  }
  function selectColumn(c: number) {
    borderScope = 'column';
    anchor = { r: 0, c };
    active = { r: rows.length - 1, c };
    resetTransient();
  }
  function selectAll() {
    borderScope = 'table';
    anchor = { r: 0, c: 0 };
    active = { r: rows.length - 1, c: width - 1 };
    resetTransient();
  }
  function navigate(key: string, extend: boolean) {
    let { r, c } = active;
    const current = rows[r]?.[c];
    if (key === 'ArrowLeft') c--;
    else if (key === 'ArrowRight') c += current?.colspan ?? 1;
    else if (key === 'ArrowUp') r--;
    else if (key === 'ArrowDown' || key === 'Enter') r += current?.rowspan ?? 1;
    else if (key === 'Home') c = 0;
    else if (key === 'End') c = width - 1;
    else if (key === 'Tab') {
      c += current?.colspan ?? 1;
      if (c >= width) {
        c = 0;
        r++;
      }
    } else if (key === 'BackTab') {
      c--;
      if (c < 0) {
        c = width - 1;
        r--;
      }
    }
    select(Math.max(0, Math.min(rows.length - 1, r)), Math.max(0, Math.min(width - 1, c)), extend);
    focusCell();
  }
  function eachSelected(draft: TableState, fn: (item: Cell, r: number, c: number) => void) {
    const map = ownerMap(draft.rows);
    const done = new SvelteSet<string>();
    for (let r = selected.top; r <= selected.bottom; r++)
      for (let c = selected.left; c <= selected.right; c++) {
        const p = map[r]?.[c];
        if (!p) throw Error('Sélection hors du tableau.');
        const key = p.r + ',' + p.c;
        if (!done.has(key)) {
          done.add(key);
          const item = draft.rows[p.r]?.[p.c];
          if (!item) throw Error('Cellule inexistante.');
          fn(item, p.r, p.c);
        }
      }
  }
  function applyStyle(key: 'bold' | 'italic') {
    const enabled = !cell?.[key];
    update((draft) =>
      eachSelected(draft, (item) => {
        item[key] = enabled;
      }),
    );
  }
  function alignSelection(value: Align) {
    update((draft) =>
      eachSelected(draft, (item) => {
        item.align = value;
      }),
    );
  }
  function alignColumn(value: Align) {
    update((draft) => {
      draft.format.align = Array.from({ length: width }, (_, i) => draft.format.align[i] ?? 'l');
      draft.format.align[active.c] = value;
      // A column command should not leave conflicting cell overrides in that column.
      for (const row of draft.rows) {
        const item = row[active.c];
        if (item) delete item.align;
      }
    });
  }
  function clearSelection() {
    update((draft) =>
      eachSelected(draft, (item) => {
        item.content = '';
      }),
    );
  }
  function copySelection(event: ClipboardEvent) {
    if (editing && !multiple) return;
    event.preventDefault();
    const block = [];
    for (let r = selected.top; r <= selected.bottom; r++) {
      const row: string[] = [];
      for (let c = selected.left; c <= selected.right; c++) {
        const value = rows[r]?.[c]?.content ?? '';
        row.push(/[\t\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value);
      }
      block.push(row.join('\t'));
    }
    event.clipboardData?.setData('text/plain', block.join('\n'));
  }
  function keydown(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'a' && !editing) {
      e.preventDefault();
      selectAll();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      editing = true;
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      select(active.r, active.c);
      return;
    }
    if (!editing && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      clearSelection();
      return;
    }
    if (
      e.key === 'Tab' ||
      (e.key === 'Enter' && !e.altKey) ||
      (!e.altKey &&
        !mod &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) &&
        (!editing || e.shiftKey))
    ) {
      e.preventDefault();
      navigate(e.key === 'Tab' && e.shiftKey ? 'BackTab' : e.key, e.key !== 'Tab' && e.shiftKey);
    } else if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      const target = e.currentTarget as HTMLTextAreaElement;
      target.setRangeText('\n', target.selectionStart, target.selectionEnd, 'end');
      updateText(active.r, active.c, target.value);
    }
  }
  function paste(e: ClipboardEvent) {
    const raw = e.clipboardData?.getData('text/plain') ?? '';
    if (!/[\t\r\n]/.test(raw) && !multiple) return;
    e.preventDefault();
    let block: string[][];
    try {
      block = parseDelimited(raw);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
      return;
    }
    const start = { r: selected.top, c: selected.left };
    if (update((draft) => pasteCells(draft.rows, start, block))) {
      active = start;
      anchor = { r: start.r + block.length - 1, c: start.c + (block[0]?.length ?? 0) - 1 };
    }
  }
  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw Error('Fichier trop grand (1 Mo maximum).');
      const block = parseDelimited(await file.text(), /\.tsv$/i.test(file.name) ? '\t' : undefined);
      const start = { r: selected.top, c: selected.left };
      if (update((draft) => pasteCells(draft.rows, start, block))) {
        active = start;
        anchor = { r: start.r + block.length - 1, c: start.c + (block[0]?.length ?? 0) - 1 };
        message = block.length + ' lignes importées.';
      }
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
  }
  async function clipboardPaste() {
    try {
      const block = parseDelimited(await navigator.clipboard.readText());
      const start = { r: selected.top, c: selected.left };
      if (update((draft) => pasteCells(draft.rows, start, block))) {
        active = start;
        anchor = { r: start.r + block.length - 1, c: start.c + (block[0]?.length ?? 0) - 1 };
      }
    } catch (error) {
      message =
        (error instanceof Error ? error.message : String(error)) + ' Utilisez aussi Ctrl+V.';
    }
  }
  function axis(
    kind: 'row' | 'column',
    action: 'insert' | 'remove' | 'duplicate' | 'back' | 'forward',
    end = false,
  ) {
    const index = end
      ? kind === 'row'
        ? rows.length
        : width
      : kind === 'row'
        ? active.r
        : active.c;
    if (update((draft) => changeAxis(draft, kind, index, action))) {
      if (!end && action === 'duplicate') {
        if (kind === 'row') active.r++;
        else active.c++;
      } else if (action === 'back' && index > 0) {
        if (kind === 'row') active.r--;
        else active.c--;
      } else if (action === 'forward' && index + 1 < (kind === 'row' ? rows.length : width)) {
        if (kind === 'row') active.r++;
        else active.c++;
      }
      clampSelection();
    }
  }
  function transpose() {
    if (
      update((draft) => {
        if (
          draft.rows.some((row) =>
            row.some((item) => (item.rowspan ?? 1) > 1 || (item.colspan ?? 1) > 1),
          )
        )
          throw Error('Scindez les fusions avant de transposer.');
        draft.rows = Array.from({ length: width }, (_, j) =>
          draft.rows.map((row) => {
            const item = row[j];
            if (!item) throw Error('Cellule inexistante.');
            return item;
          }),
        );
        draft.format.align = [];
        draft.format.header = false;
        transposeBorderStyles(draft);
      })
    ) {
      active = { r: active.c, c: active.r };
      clampSelection();
    }
  }
  function merge() {
    const rect = { ...selected };
    try {
      if (mergeWouldLose(rows, rect)) {
        mergePending = rect;
        message = '';
        return;
      }
      performMerge(rect, false);
    } catch (error) {
      message = String(error);
    }
  }
  function performMerge(rect: Range, combine: boolean) {
    if (update((draft) => mergeCells(draft.rows, rect, combine))) {
      active = { r: rect.top, c: rect.left };
      anchor = { ...active };
    }
  }
  function columnName(n: number) {
    let value = '';
    for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26))
      value = String.fromCharCode(65 + ((i - 1) % 26)) + value;
    return value;
  }
</script>

<svelte:window
  onpointerdown={dismissOutside}
  onresize={() => borderOpen && positionBorders()}
  onscroll={() => borderOpen && positionBorders()}
  onkeydown={borderEscape}
  onpointerup={pointerEnd}
  onpointercancel={() => {
    dragging = false;
  }}
/>
{#snippet borderSample(style: Format['borders'], size: number)}
  <svg aria-hidden="true" viewBox="0 0 28 28" width={size} height={size} fill="none">
    <path
      d="M2 2H26V26H2Z M2 10H26 M2 18H26 M10 2V26 M18 2V26"
      stroke="currentColor"
      opacity=".38"
      stroke-dasharray="1.5 2"
    />
    {#if style === 'rows' || style === 'grid'}
      <path d="M2 2H26 M2 10H26 M2 18H26 M2 26H26" stroke="currentColor" stroke-width="1.7" />
    {/if}
    {#if style === 'columns' || style === 'grid'}
      <path d="M2 2V26 M10 2V26 M18 2V26 M26 2V26" stroke="currentColor" stroke-width="1.7" />
    {/if}
    {#if style === 'booktabs'}
      <path d="M2 2H26 M2 26H26" stroke="currentColor" stroke-width="2.2" />
      <path d="M2 10H26" stroke="currentColor" stroke-width="1.3" />
    {/if}
  </svg>
{/snippet}

<div class="table-workshop">
  <div class="table-toolbar">
    <div class="button-group">
      <button onclick={undo} disabled={!history.length} title="Ctrl+Z">↶ Annuler</button>
      <button onclick={redo} disabled={!future.length} title="Ctrl+Y">↷ Rétablir</button>
    </div>
    <div class="button-group">
      <button onclick={clipboardPaste} title="Coller depuis le presse-papier">Coller</button>
      <button onclick={() => importInput.click()} title="Importer un fichier CSV ou TSV">
        Importer CSV/TSV
      </button>
      <input
        type="file"
        accept=".csv,.tsv,text/csv,text/tab-separated-values"
        bind:this={importInput}
        onchange={importFile}
        hidden
        aria-label="Fichier CSV/TSV"
      />
    </div>
    <div class="button-group">
      <button onclick={() => axis('row', 'insert', true)} title="Ajouter une ligne">
        <Icon name="plus" /> Ligne
      </button>
      <button onclick={() => axis('column', 'insert', true)} title="Ajouter une colonne">
        <Icon name="plus" /> Colonne
      </button>
      <details class="tools-menu">
        <summary>Organiser</summary>
        <div class="menu-items">
          <button onclick={() => axis('row', 'insert')}>Insérer ligne avant</button>
          <button onclick={() => axis('column', 'insert')}>Insérer colonne avant</button>
          <button onclick={() => axis('row', 'remove')} disabled={rows.length === 1}>
            Supprimer ligne
          </button>
          <button onclick={() => axis('column', 'remove')} disabled={width === 1}>
            Supprimer colonne
          </button>
          <button onclick={() => axis('row', 'duplicate')}>Dupliquer ligne</button>
          <button onclick={() => axis('column', 'duplicate')}>Dupliquer colonne</button>
          <button onclick={() => axis('row', 'back')} disabled={active.r === 0}>
            Monter ligne
          </button>
          <button onclick={() => axis('row', 'forward')} disabled={active.r >= rows.length - 1}>
            Descendre ligne
          </button>
          <button onclick={() => axis('column', 'back')} disabled={active.c === 0}>
            Déplacer colonne à gauche
          </button>
          <button onclick={() => axis('column', 'forward')} disabled={active.c >= width - 1}>
            Déplacer colonne à droite
          </button>
          <button onclick={transpose}><Icon name="transpose" /> Transposer</button>
        </div>
      </details>
    </div>
    <div class="button-group">
      <button onclick={merge} disabled={!multiple || includesMerged}>
        <Icon name="table" /> Fusionner
      </button>
      <button
        onclick={() => update((draft) => splitCells(draft.rows, selected))}
        disabled={!includesMerged}
      >
        Scinder
      </button>
    </div>
    <div class="button-group">
      <button
        title="Gras"
        aria-label="Gras"
        aria-pressed={!!cell?.bold}
        onclick={() => applyStyle('bold')}
      >
        <Icon name="bold" />
      </button>
      <button
        title="Italique"
        aria-label="Italique"
        aria-pressed={!!cell?.italic}
        onclick={() => applyStyle('italic')}
      >
        <Icon name="italic" />
      </button>
      {#each [['l', 'Gauche'], ['c', 'Centre'], ['r', 'Droite']] as option (option[0])}
        <button
          title={'Aligner ' + option[1]}
          aria-label={'Aligner ' + option[1]}
          aria-pressed={(cell?.align ?? format.align[active.c] ?? 'l') === option[0]}
          onclick={() => alignSelection(option[0] as Align)}
        >
          <svg
            aria-hidden="true"
            width="17"
            height="15"
            viewBox="0 0 18 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <path d="M1 2h16M1 8h16M1 14h16" />
            <path
              d={option[0] === 'l'
                ? 'M1 5h8M1 11h10'
                : option[0] === 'c'
                  ? 'M5 5h8M4 11h10'
                  : 'M9 5h8M7 11h10'}
            />
          </svg>
        </button>
      {/each}
    </div>
    <div class="button-group border-picker" bind:this={borderPicker}>
      <button
        bind:this={borderTrigger}
        title={'Bordures · ' + scopeLabel}
        aria-expanded={borderOpen}
        aria-label="Bordures"
        onclick={toggleBorders}
      >
        {@render borderSample(chosenBorder, 18)}
        Bordures <span aria-hidden="true">▾</span>
      </button>
      {#if borderOpen}
        <div
          class="border-popover"
          role="group"
          aria-label="Sélection des bordures"
          style:left={pickerPosition.left + 'px'}
          style:top={pickerPosition.above ? 'auto' : pickerPosition.top + 'px'}
          style:bottom={pickerPosition.above ? pickerPosition.top + 'px' : 'auto'}
          style:width={pickerPosition.width + 'px'}
          style:max-height={pickerPosition.maxHeight + 'px'}
        >
          <span class="picker-label">Portée</span>
          <div class="border-scope-tiles" role="group" aria-label="Portée">
            {#each borderScopes as scope (scope.value)}
              <button
                class="border-tile"
                aria-label={'Portée : ' + scope.label}
                aria-pressed={borderScope === scope.value}
                title={scope.label}
                onclick={() => (borderScope = scope.value)}
              >
                <svg aria-hidden="true" viewBox="0 0 28 28" width="28" height="28">
                  <path d={scope.highlight} fill="var(--accent)" opacity=".35" />
                  <path
                    d="M2 2H26V26H2Z M2 10H26 M2 18H26 M10 2V26 M18 2V26"
                    stroke="currentColor"
                    stroke-width="1.2"
                    fill="none"
                  />
                </svg>
                <span>{scope.label}</span>
              </button>
            {/each}
          </div>
          <span class="picker-label">Bordures</span>
          <div class="border-style-tiles" role="group" aria-label="Préréglages des bordures">
            {#each borderPresets.filter((item) => item.value !== 'booktabs' || borderScope === 'table') as preset (preset.value)}
              <button
                class="border-tile"
                title={preset.label}
                aria-label={preset.label}
                aria-pressed={chosenBorder === preset.value}
                onclick={() => chooseBorder(preset.value)}
              >
                {@render borderSample(preset.value, 30)}
                <span>{preset.value === 'booktabs' ? 'Booktabs' : preset.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      <button
        aria-label="Appliquer les bordures"
        title={'Appliquer les bordures · ' + scopeLabel}
        onclick={() => {
          applyBorder(chosenBorder);
          closeBorders();
        }}
      >
        Appliquer
      </button>
    </div>
  </div>

  {#if mergePending}
    <div class="merge-confirm" role="alert">
      La fusion regroupe le texte des cellules non vides dans la première cellule, séparé par des
      retours à la ligne. Seul son style est conservé. Vous pouvez annuler cette opération.
      <button onclick={() => mergePending && performMerge(mergePending, true)}>
        Fusionner et conserver les textes
      </button>
      <button
        onclick={() => {
          mergePending = null;
        }}
      >
        Annuler la fusion
      </button>
    </div>
  {/if}

  <div class="table-panels">
    <div class="sheet">
      <div class="sheet-name">
        <span>
          {columnName(selected.left)}{selected.top + 1}{#if multiple}:{columnName(
              selected.right,
            )}{selected.bottom + 1}{/if}
        </span>
        <small>
          {selectedCount} cellule{selectedCount > 1 ? 's' : ''} · Maj+flèches : sélectionner · Alt+Entrée
          : nouvelle ligne
        </small>
      </div>
      <div class="grid" bind:this={wrapper}>
        <table aria-label="Grille du tableau" style:min-width={width * 116 + 36 + 'px'}>
          <colgroup>
            <col
              style="width: 36px"
            />{#each Array.from({ length: width }, (_, i) => i) as j (j)}<col />{/each}
          </colgroup>
          <thead>
            <tr>
              <th>
                <button aria-label="Sélectionner tout le tableau" onclick={selectAll}>◩</button>
              </th>
              {#each Array.from({ length: width }, (_, index) => index) as j (j)}
                <th class:active={j >= selected.left && j <= selected.right}>
                  <button
                    aria-label={'Sélectionner colonne ' + (j + 1)}
                    onclick={() => selectColumn(j)}
                  >
                    {columnName(j)}
                  </button>
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each rows as row, i (i)}
              <tr>
                <th scope="row" class:active={i >= selected.top && i <= selected.bottom}>
                  <button aria-label={'Sélectionner ligne ' + (i + 1)} onclick={() => selectRow(i)}>
                    {i + 1}
                  </button>
                </th>
                {#each row as item, j (j)}
                  {#if owners[i]?.[j]?.r === i && owners[i]?.[j]?.c === j}
                    {@const alignment = item.align ?? format.align[j] ?? 'l'}
                    <td
                      class:marked={inRange(selected, i, j)}
                      class:primary={i === active.r && j === active.c}
                      class:header-cell={i === 0 && format.header}
                      rowspan={item.rowspan ?? 1}
                      colspan={item.colspan ?? 1}
                    >
                      {#each markSegments(i, j, item) as mark (mark.side + ':' + mark.start)}
                        <span
                          aria-hidden="true"
                          class={'border-mark ' + mark.side}
                          style={`--start:${mark.start}%;--size:${mark.size}%`}
                        ></span>
                      {/each}
                      <textarea
                        aria-label={i + 1 + ',' + (j + 1)}
                        data-cell={i + ',' + j}
                        rows={Math.max(
                          1,
                          Math.min(6, item.content.split('\n').length),
                          item.rowspan ?? 1,
                        )}
                        value={item.content}
                        onfocus={() => focused(i, j)}
                        onblur={() => {
                          lastEdit = '';
                          editing = false;
                        }}
                        onpointerdown={(event) => pointerStart(event, i, j)}
                        onpointerenter={(event) => pointerEnter(event, i, j)}
                        ondblclick={() => {
                          editing = true;
                        }}
                        onkeydown={keydown}
                        onpaste={paste}
                        oncopy={copySelection}
                        oninput={(event) => updateText(i, j, event.currentTarget.value)}
                        style:font-weight={item.bold || (i === 0 && format.header) ? 700 : 400}
                        style:font-style={item.italic ? 'italic' : 'normal'}
                        style:text-align={alignment === 'c'
                          ? 'center'
                          : alignment === 'r'
                            ? 'right'
                            : 'left'}></textarea>
                    </td>
                  {/if}
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="sheet-footer">
        <span>
          {width} colonne{width > 1 ? 's' : ''} · {rows.length} ligne{rows.length > 1 ? 's' : ''}
        </span>
        <span>Ctrl+V depuis Excel ou Sheets</span>
      </div>
    </div>

    <aside class="properties" aria-label="Propriétés du tableau">
      <h3>Propriétés du tableau</h3>
      <label for="table-width">Largeur</label>
      <select
        id="table-width"
        value={format.width ?? (format.wrap ? 'linewidth' : 'natural')}
        onchange={(e) =>
          update((draft) => {
            const value = e.currentTarget.value as 'natural' | 'linewidth';
            draft.format.width = value;
            if (value === 'natural') draft.format.wrap = false;
          })}
      >
        <option value="natural">Naturelle (contenu)</option>
        <option value="linewidth">Largeur du texte</option>
      </select>
      <label class="check">
        <input
          type="checkbox"
          checked={!!format.wrap}
          onchange={(e) =>
            update((draft) => {
              draft.format.wrap = e.currentTarget.checked;
              if (e.currentTarget.checked) draft.format.width = 'linewidth';
            })}
        />
        Retour à la ligne automatique
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={format.header}
          onchange={(e) =>
            update((draft) => {
              draft.format.header = e.currentTarget.checked;
            })}
        /> En-tête
      </label>
      <label for="column-alignment">Colonne {active.c + 1} · alignement</label>
      <select
        id="column-alignment"
        value={format.align[active.c] ?? 'l'}
        onchange={(e) => alignColumn(e.currentTarget.value as Align)}
      >
        <option value="l">Gauche</option><option value="c">Centre</option><option value="r">
          Droite
        </option>
      </select>
      <hr />
      <label for="table-caption">Légende (caption)</label>
      <input
        id="table-caption"
        placeholder="Résultats expérimentaux"
        value={format.caption ?? ''}
        oninput={(e) => updateMetadata('caption', e.currentTarget.value)}
        onblur={() => {
          lastEdit = '';
        }}
      />
      <label for="table-label">Étiquette (label)</label>
      <input
        id="table-label"
        placeholder="tab:resultats"
        value={format.label ?? ''}
        oninput={(e) => updateMetadata('label', e.currentTarget.value)}
        onblur={() => {
          lastEdit = '';
        }}
      />
      {#if required.packages.length}<small>
          Paquets requis : {required.packages.join(', ')}
        </small>{/if}
      {#if required.error}<p role="alert">{required.error}</p>{/if}
      {#if !format.wrap}<small>
          Si le tableau déborde de la page, activez la largeur du texte et le retour à la ligne.
        </small>{/if}
    </aside>
  </div>
  {#if message}<p class="table-message" role="status">{message}</p>{/if}
</div>

<style>
  .table-workshop {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .table-toolbar {
    position: relative;
    z-index: 3;
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    padding-block: 4px 9px;
    border-bottom: 1px solid var(--line);
  }
  .button-group {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding-inline-end: 7px;
    border-inline-end: 1px solid var(--line);
  }
  .button-group:last-child {
    border: 0;
    padding-inline-end: 0;
  }
  .button-group button {
    min-height: 33px;
    padding: 4px 8px;
    gap: 4px;
    font-size: 12px;
  }
  .tools-menu {
    position: relative;
    z-index: 5;
  }
  .tools-menu summary {
    border: 1px solid var(--line);
    border-radius: 6px;
    cursor: pointer;
    padding: 6px;
    font-size: 12px;
  }
  .menu-items {
    position: absolute;
    left: 0;
    top: calc(100% + 4px);
    display: grid;
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: 7px;
    padding: 4px;
    min-width: 180px;
    box-shadow: 0 4px 14px #0004;
  }
  .menu-items button {
    justify-content: flex-start;
    border: 0;
    text-align: start;
  }
  .border-popover {
    position: fixed;
    z-index: 100;
    overflow: auto;
    overscroll-behavior: contain;
    box-sizing: border-box;
    padding: 8px;
    display: grid;
    gap: 6px;
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 8px 18px #0006;
  }
  .picker-label {
    font-size: 11px;
    color: var(--muted);
    font-weight: 600;
  }
  .border-scope-tiles,
  .border-style-tiles {
    display: grid;
    gap: 5px;
  }
  .border-scope-tiles {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .border-style-tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .border-popover .border-tile {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    min-width: 0;
    min-height: 52px;
    aspect-ratio: 1;
    padding: 5px 3px;
    gap: 3px;
    font-size: 10px;
    line-height: 1.2;
    text-align: center;
    overflow: hidden;
  }
  .border-tile svg {
    flex: none;
  }
  .border-tile span {
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .border-tile:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .merge-confirm {
    padding: 8px;
    background: var(--soft);
    border: 1px solid var(--accent);
    border-radius: 6px;
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .table-panels {
    display: grid;
    grid-template-columns: minmax(0, 2.5fr) minmax(220px, 1fr);
    gap: 12px;
    align-items: start;
  }
  .sheet {
    border: 1px solid var(--line);
    border-radius: 7px;
    overflow: hidden;
    min-width: 0;
  }
  .sheet-name,
  .sheet-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 10px;
    background: var(--soft);
    color: var(--muted);
    font-size: 11px;
  }
  .sheet-name span {
    color: var(--ink);
    font-weight: 700;
    font-size: 12px;
  }
  .grid {
    overflow: auto;
    max-height: 43vh;
    min-height: 135px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    margin: 0;
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 2;
  }
  th {
    background: var(--soft);
    color: var(--muted);
    font-size: 12px;
    border: 1px solid var(--line);
    padding: 0;
    min-width: 31px;
  }
  th button {
    width: 100%;
    padding: 5px;
    min-height: 29px;
    border: 0;
    background: transparent;
    border-radius: 0;
    font-size: 12px;
    font-weight: 650;
    justify-content: center;
  }
  tbody th {
    position: sticky;
    left: 0;
    z-index: 1;
  }
  td {
    position: relative;
    padding: 0;
    vertical-align: middle;
    border: 1px solid var(--line);
    background: var(--paper);
    min-width: 102px;
  }
  .border-mark {
    position: absolute;
    pointer-events: none;
    z-index: 1;
    background: var(--ink);
    opacity: 0.78;
  }
  .border-mark.top,
  .border-mark.bottom {
    height: 2px;
    width: var(--size);
    left: var(--start);
  }
  .border-mark.top {
    top: 0;
  }
  .border-mark.bottom {
    bottom: 0;
  }
  .border-mark.left,
  .border-mark.right {
    width: 2px;
    height: var(--size);
    top: var(--start);
  }
  .border-mark.left {
    left: 0;
  }
  .border-mark.right {
    right: 0;
  }
  td textarea {
    color: var(--ink);
    background: transparent;
    display: block;
    border: 0;
    border-radius: 0;
    width: 100%;
    min-width: 102px;
    max-width: none;
    resize: none;
    line-height: 1.4;
    min-height: 35px;
    padding: 8px;
    box-shadow: none;
    overflow: auto;
    field-sizing: content;
  }
  td.header-cell {
    background: var(--soft);
  }
  td.marked {
    background: var(--selected);
  }
  td.primary {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  td textarea:focus {
    outline: none;
  }
  th.active {
    background: var(--selected);
  }
  button[aria-pressed='true'] {
    color: var(--accent);
    border-color: var(--accent);
    background: var(--selected);
  }
  .properties {
    border: 1px solid var(--line);
    border-radius: 7px;
    padding: 11px;
    display: grid;
    grid-template-columns: 1fr;
    gap: 7px;
    min-width: 0;
  }
  .properties h3 {
    font-size: 14px;
    margin: 0 0 4px;
  }
  .properties label {
    font-size: 12px;
  }
  .properties select,
  .properties input:not([type='checkbox']) {
    width: 100%;
    min-width: 0;
  }
  .properties .check {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    margin-top: 4px;
  }
  .properties hr {
    border: 0;
    border-top: 1px solid var(--line);
    margin: 4px 0;
  }
  .properties small {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.4;
  }
  .properties p[role='alert'],
  .table-message {
    color: var(--ink);
    border-left: 2px solid var(--accent);
    padding: 5px 9px;
    margin: 0;
    font-size: 12px;
  }
  @media (max-width: 850px) {
    .table-panels {
      grid-template-columns: 1fr;
    }
    .properties {
      grid-template-columns: minmax(120px, 1fr) minmax(100px, 1.2fr);
      align-items: center;
    }
    .properties h3,
    .properties hr,
    .properties small,
    .properties p,
    .properties .check {
      grid-column: 1 / -1;
    }
  }
</style>
