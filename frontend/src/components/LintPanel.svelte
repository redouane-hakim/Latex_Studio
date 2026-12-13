<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount, tick } from 'svelte';
  import type Editor from './Editor.svelte';
  import type { CompileResult } from '../lib/api';
  import { localStudio } from '../lib/transport';
  let {
    editor,
    provider = $bindable(),
    result,
    go,
  }: {
    editor: Editor | undefined;
    provider: string;
    result: CompileResult | null;
    go: (d: { file: string; line: number }) => void;
  } = $props();
  type Finding = { file: string; line: number; column?: number; message: string };
  let reports = $state<Finding[]>([]),
    running = $state(false),
    error = $state(''),
    checked = $state(''),
    query = $state(''),
    index = $state(-1);
  const shown = $derived(
    reports.filter((r) => (r.file + ' ' + r.message).toLowerCase().includes(query.toLowerCase())),
  );
  let sequence = 0;
  async function run(next: string) {
    provider = next;
    const ticket = ++sequence;
    index = -1;
    error = '';
    reports = [];
    checked = '';
    query = '';
    running = true;
    try {
      if (provider === 'compiler') {
        checked = 'Dernière compilation';
        reports = (result?.diagnostics ?? []).map((d) => ({
          file: d.location?.file ?? '',
          line: d.location?.line ?? 0,
          message: d.message,
        }));
        return;
      }
      if (!editor) throw Error('Ouvrez un fichier à vérifier.');
      const response = await editor.lint(next);
      if (sequence !== ticket) return;
      checked = response.file;
      reports = response.items;
    } catch (e) {
      if (ticket === sequence) error = e instanceof Error ? e.message : String(e);
    } finally {
      if (ticket === sequence) running = false;
    }
  }
  onMount(() => {
    void run(provider);
  });
  function visit(i: number) {
    const report = shown[i];
    if (report?.line && editor?.canOpen(report.file)) {
      index = i;
      go(report);
      void tick().then(() =>
        document.querySelector('.finding.current')?.scrollIntoView({ block: 'nearest' }),
      );
    }
  }
</script>

<div class="lint-panel">
  <div class="lint-controls">
    <label>
      Analyseur<select
        aria-label="Analyseur"
        value={provider}
        onchange={(e) => void run(e.currentTarget.value)}
      >
        {#if localStudio}<option value="chktex">ChkTeX · LaTeX</option>{/if}
        <option value="harper">Harper · Anglais</option>
        <option value="compiler">Compilation LaTeX</option>
      </select>
    </label>
    <button class="solid" disabled={running} onclick={() => void run(provider)}>
      {running ? 'Analyse…' : provider === 'compiler' ? 'Actualiser' : 'Analyser'}
    </button>
  </div>
  {#if error}<p role="alert" class="lint-problem">{error}</p>
  {:else if running}<p role="status">Analyse du fichier en cours…</p>
  {:else if provider === 'compiler' && !result}<p>
      Compilez le document pour afficher le journal du moteur.
    </p>
  {:else}
    <div class="lint-summary">
      <strong>{checked}</strong><span>
        {reports.length} résultat{reports.length > 1 ? 's' : ''}
      </span>
    </div>
    {#if reports.length}
      <div class="lint-filter">
        <input
          type="search"
          placeholder="Filtrer les messages"
          aria-label="Filtrer les messages"
          bind:value={query}
          oninput={() => (index = -1)}
        />
        <button
          aria-label="Message précédent"
          disabled={!shown.length}
          onclick={() => visit(index <= 0 ? shown.length - 1 : index - 1)}
        >
          <Icon name="up" />
        </button>
        <button
          aria-label="Message suivant"
          disabled={!shown.length}
          onclick={() => visit((index + 1) % shown.length)}
        >
          <Icon name="down" />
        </button>
      </div>
      {#each shown as item, i (i)}
        <button
          class="finding"
          class:current={index === i}
          disabled={!item.line || !editor?.canOpen(item.file)}
          onclick={() => visit(i)}
        >
          {#if item.line}<small>
              {item.file} · ligne {item.line}{item.column ? ' · col. ' + item.column : ''}
            </small>{/if}
          <span>{item.message}</span>
        </button>
      {:else}<p>Aucun message correspondant.</p>{/each}
    {:else}<p class="lint-success">Aucun problème signalé.</p>{/if}
    {#if provider === 'compiler' && result}<details>
        <summary>Journal complet</summary>
        <pre>{result.log}</pre>
      </details>{/if}
  {/if}
</div>
