<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount } from 'svelte';
  import { invoke, localStudio } from '../lib/transport';
  let { action, close }: { action: (name: string) => void; close: () => void } = $props();
  type Status = Record<string, { available: boolean; version: string }>;
  let tools = $state<Status>({}),
    loading = $state(false),
    error = $state('');
  async function refresh() {
    if (!localStudio) return;
    loading = true;
    error = '';
    try {
      tools = await invoke<Status>('tool_status');
    } catch (e) {
      error = String(e);
    } finally {
      loading = false;
    }
  }
  onMount(() => {
    void refresh();
  });
</script>

<section class="tool-menu" aria-label="Outils de rédaction">
  <div class="menu-heading">
    <h2>Outils de rédaction</h2>
    <button aria-label="Fermer les outils" onclick={close}><Icon name="close" /></button>
  </div>
  <div class="tool-columns">
    <div>
      <h3>Créer et insérer</h3>
      <button onclick={() => action('math')}><Icon name="math" /> Palette mathématique</button>
      <button onclick={() => action('table')}><Icon name="table" /> Atelier Tableau</button>
      <button onclick={() => action('draw')}><Icon name="draw" /> Atelier TikZ</button>
      <button onclick={() => action('image')}><Icon name="image" /> Ajouter une image</button>
      <h3>Document</h3>
      {#if localStudio}<button onclick={() => action('share')}>Coédition locale</button>{/if}
      <button onclick={() => action('packages')}>Paquets LaTeX</button><button
        onclick={() => action('recover')}
      >
        Reprendre la version précédente
      </button>
    </div>
    <div>
      <h3>Vérifier le texte</h3>
      {#if localStudio}<button onclick={() => action('chktex')}>
          ChkTeX · LaTeX <small><Icon name="open" /></small>
        </button>{/if}
      <button onclick={() => action('harper')}>
        Harper · Anglais <small><Icon name="open" /></small>
      </button>
      <button onclick={() => action('compiler')}>
        Journal de compilation <small><Icon name="open" /></small>
      </button>
      <h3>Suggestions</h3>
      <button disabled={localStudio && !tools.texlab?.available} onclick={() => action('texlab')}>
        Complétion Texlab
      </button>
      <button disabled={localStudio && !tools.wasmtime?.available} onclick={() => action('word')}>
        Suggestion WASI
      </button>
    </div>
  </div>
  {#if localStudio}<div class="tool-detection">
      <div class="menu-heading">
        <h3>Outils sur ce poste</h3>
        <button onclick={refresh} disabled={loading}>
          {loading ? 'Détection…' : 'Actualiser'}
        </button>
      </div>
      <div class="tool-list">
        {#each [['chktex', 'ChkTeX'], ['tectonic', 'Tectonic'], ['harper', 'Harper'], ['texlab', 'Texlab'], ['wasmtime', 'Wasmtime'], ['pandoc', 'Pandoc']] as entry (entry[0])}
          {@const id = entry[0] ?? ''}
          {@const status = tools[id]}
          {@const ready = id === 'harper' || status?.available}
          <div class:ready title={status?.version}>
            <i></i>{entry[1]}<small>
              {id === 'harper'
                ? 'Intégré'
                : ready
                  ? 'Détecté ' + (status?.version ?? '')
                  : loading
                    ? '…'
                    : id === 'chktex' || id === 'tectonic'
                      ? 'Introuvable'
                      : 'Facultatif'}
            </small>
          </div>
        {/each}
      </div>
      {#if error}<p role="alert">{error}</p>{/if}
      {#if !loading && (!tools.chktex?.available || !tools.tectonic?.available)}<p>
          Vérifiez l’extraction du dossier runtime avec <code>
            bash scripts/install-windows.sh
          </code>.
        </p>{/if}
      {#if !loading && (!tools.texlab?.available || !tools.wasmtime?.available || !tools.pandoc?.available)}<p>
          Extensions facultatives dans Git Bash <code>
            bash scripts/install-windows.sh --complet
          </code>
        </p>{/if}
    </div>{/if}
</section>
