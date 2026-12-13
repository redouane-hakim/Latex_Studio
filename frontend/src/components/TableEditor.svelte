<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Cell, Format } from '../lib/assets';
  let { rows = $bindable(), format = $bindable() }: { rows: Cell[][]; format: Format } = $props();
  let r = $state(0),
    c = $state(0),
    message = $state('');
  let width = $derived(rows[0]?.length ?? 0),
    cell = $derived(rows[r]?.[c]);
  let scope = $state('cell');
  function applyStyle(key: 'bold' | 'italic') {
    const enabled = !cell?.[key];
    rows.forEach((row, i) =>
      row.forEach((item, j) => {
        if (
          (i === r && j === c) ||
          scope === 'all' ||
          (scope === 'row' && i === r) ||
          (scope === 'column' && j === c)
        )
          item[key] = enabled;
      }),
    );
  }
  function transpose() {
    const previous = rows;
    rows = Array.from({ length: width }, (_, j) =>
      previous.map((row) => row[j] ?? { content: '' }),
    );
    [r, c] = [c, r];
    format.align = [];
    format.header = false;
  }
  function copyRow() {
    const row = rows[r];
    if (row) {
      rows.splice(
        r + 1,
        0,
        row.map((item) => ({ ...item })),
      );
      r++;
    }
  }
  function addColumn() {
    for (const row of rows) row.push({ content: '' });
  }
  function addRow() {
    rows.push(Array.from({ length: width }, () => ({ content: '' })));
  }
  function paste(e: ClipboardEvent) {
    const raw = e.clipboardData?.getData('text/plain') ?? '';
    if (!/[\t\n]/.test(raw)) return;
    e.preventDefault();
    const block = raw
      .replace(/\r/g, '')
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => line.split('\t'));
    const w = Math.max(width, ...block.slice(0, 500).map((row) => c + row.length));
    if (block.length + r > 500 || w > 100 || w * Math.max(rows.length, r + block.length) > 5000) {
      message = 'Collage trop grand (500 lignes, 100 colonnes et 5 000 cellules maximum).';
      return;
    }
    message = '';
    for (let col = width; col < w; col++) addColumn();
    while (rows.length < r + block.length) addRow();
    block.forEach((row, i) =>
      row.forEach((value, j) => {
        const dest = rows[r + i]?.[c + j];
        if (dest) dest.content = value;
      }),
    );
  }
</script>

<div class="tools">
  <button onclick={addRow}><Icon name="plus" /> Ligne</button><button onclick={addColumn}>
    <Icon name="plus" /> Colonne
  </button>
  <button
    title="Supprimer la ligne"
    aria-label={'Supprimer la ligne ' + (r + 1)}
    disabled={rows.length === 1}
    onclick={() => {
      rows.splice(r, 1);
      r = Math.min(r, rows.length - 1);
    }}
  >
    <Icon name="trash" /> Ligne {r + 1}
  </button>
  <button
    title="Supprimer la colonne"
    aria-label={'Supprimer la colonne ' + (c + 1)}
    disabled={width === 1}
    onclick={() => {
      for (const row of rows) row.splice(c, 1);
      format.align.splice(c, 1);
      c = Math.min(c, width - 1);
    }}
  >
    <Icon name="trash" /> Colonne {c + 1}
  </button>
  <button onclick={copyRow} title="Dupliquer la ligne"><Icon name="copy" /> Ligne active</button>
  <button
    onclick={transpose}
    title="Échanger lignes et colonnes et réinitialiser les alignements et l’en-tête"
  >
    <Icon name="transpose" /> Transposer
  </button>
</div>
<div class="tools">
  <label>
    Style<select bind:value={scope}>
      <option value="cell">Cellule</option><option value="row">Ligne</option><option value="column">
        Colonne
      </option><option value="all">Tout</option>
    </select>
  </label>
  {#if cell}<button
      title="Gras"
      aria-label="Gras"
      aria-pressed={!!cell.bold}
      onclick={() => {
        applyStyle('bold');
      }}
    >
      <Icon name="bold" />
    </button>
    <button
      title="Italique"
      aria-label="Italique"
      aria-pressed={!!cell.italic}
      onclick={() => {
        applyStyle('italic');
      }}
    >
      <Icon name="italic" />
    </button>{/if}
  <label>
    Colonne {c + 1}<select
      value={format.align[c] ?? 'l'}
      onchange={(e) => (format.align[c] = e.currentTarget.value as 'l' | 'r' | 'c')}
    >
      <option value="l">Gauche</option><option value="c">Centre</option><option value="r">
        Droite
      </option>
    </select>
  </label>
  <label>
    Bordures<select bind:value={format.borders}>
      <option value="none">Aucune</option><option value="rows">Horizontales</option><option
        value="grid"
      >
        Grille
      </option>
    </select>
  </label>
  <label><input type="checkbox" bind:checked={format.header} /> En-tête</label>
</div>
<div class="grid">
  <table>
    <thead>
      <tr>
        <th></th>{#each Array.from({ length: width }, (_, index) => index) as j (j)}<th
            class:active={j === c}
          >
            {j + 1}
          </th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each rows as row, i (i)}<tr>
          <th class:active={i === r}>{i + 1}</th>
          {#each row as item, j (j)}<td
              class:marked={scope === 'all' ||
                (scope === 'row' && i === r) ||
                (scope === 'column' && j === c) ||
                (i === r && j === c)}
            >
              <input
                aria-label={i + 1 + ',' + (j + 1)}
                bind:value={item.content}
                onfocus={() => {
                  r = i;
                  c = j;
                }}
                onpaste={paste}
                style:font-weight={item.bold || (i === 0 && format.header) ? 700 : 400}
                style:font-style={item.italic ? 'italic' : 'normal'}
                style:text-align={format.align[j] === 'c'
                  ? 'center'
                  : format.align[j] === 'r'
                    ? 'right'
                    : 'left'}
              />
            </td>{/each}
        </tr>{/each}
    </tbody>
  </table>
</div>
<small>
  {message ||
    'Collez une plage depuis Excel ou Sheets dans une cellule. Utilisez Tab pour avancer.'}
</small>

<style>
  .grid td.marked input:not([type='checkbox']) {
    background: var(--selected);
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  .tools,
  .tools label {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .grid {
    overflow: auto;
    max-height: 35vh;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  table {
    width: 100%;
  }
  th {
    padding: 6px;
    color: var(--muted);
    font-size: 12px;
    background: var(--soft);
  }
  td {
    padding: 0;
    border: 1px solid var(--line);
  }
  .grid td input:not([type='checkbox']) {
    border: none;
    border-radius: 0;
    min-inline-size: 104px;
    padding: 10px;
  }
  td input:focus {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .active,
  button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--paper);
  }
</style>
