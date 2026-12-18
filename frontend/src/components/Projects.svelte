<script lang="ts">
  import Icon from './Icon.svelte';
  type Entry = { id?: string; project?: string; name: string; directory?: string; opened?: number };
  let {
    portable,
    projects,
    open,
    create,
    upload,
    pick,
    folder,
  }: {
    portable: boolean;
    projects: Entry[];
    open: (p: Entry) => void;
    create: () => void;
    upload: () => void;
    pick: () => void;
    folder: () => void;
  } = $props();
  let query = $state(''),
    grid = $state(false),
    alpha = $state(false),
    imports = $state(false);
  const visible = $derived(
    projects
      .filter((p) => (p.project ?? p.name).toLocaleLowerCase().includes(query.toLocaleLowerCase()))
      .sort((a, b) =>
        alpha
          ? (a.project ?? a.name).localeCompare(b.project ?? b.name)
          : (b.opened ?? 0) - (a.opened ?? 0),
      ),
  );
</script>

<div class="projects-home">
  <aside class="home-side">
    <div class="brand"><b>λ</b> LaTeXed <small>Studio</small></div>
    <div class="nav-selected"><Icon name="folder" /> Vos projets</div>
    <small class="home-local">● &nbsp; Espace local</small>
  </aside>
  <section class="project-library">
    <div class="library-title">
      <div>
        <h1>Vos projets</h1>
      </div>
      <div class="library-actions">
        <button
          class="single-upload"
          onclick={pick}
          title={portable
            ? 'Copier uniquement ce fichier dans un nouveau projet'
            : 'Ouvrir un document existant'}
        >
          <Icon name="file" />
          {portable ? 'Importer un .tex' : 'Ouvrir un .tex'}
        </button>
        {#if portable}<button aria-expanded={imports} onclick={() => (imports = !imports)}>
            <Icon name="folder" /> Dossier / ZIP <Icon name="down" />
          </button>{/if}<button class="solid" onclick={create}>
          <Icon name="folderPlus" /> Nouveau projet
        </button>
      </div>
    </div>
    {#if imports}<div class="import-choices">
        <button onclick={folder}> <Icon name="folder" /> Ouvrir un dossier </button><button
          onclick={upload}
        >
          <Icon name="upload" /> Importer un ZIP
        </button>
      </div>{/if}
    <div class="library-filter">
      <input
        type="search"
        placeholder="Rechercher un projet"
        aria-label="Rechercher un projet"
        bind:value={query}
      /><button
        aria-pressed={!grid}
        title="Liste"
        aria-label="Liste"
        onclick={() => (grid = false)}
      >
        <Icon name="list" />
      </button><button
        title="Grille"
        aria-label="Grille"
        aria-pressed={grid}
        onclick={() => (grid = true)}
      >
        <Icon name="grid" />
      </button>
    </div>
    <div class="list-heading">
      <button onclick={() => (alpha = !alpha)}>
        {alpha ? 'Nom (A–Z)' : 'Ouverts récemment'}
        <Icon name="down" />
      </button><span>{visible.length} projet{visible.length > 1 ? 's' : ''}</span>
    </div>
    <div class="project-entries" class:cards={grid}>
      {#each visible as p (p.id)}<button class="entry" onclick={() => open(p)}>
          <span class="doc-symbol" aria-hidden="true">T<span>EX</span></span><span
            class="entry-text"
          >
            <strong>{p.project ?? p.name}</strong><small>{p.name}</small>
          </span><span class="entry-date">
            {p.opened ? new Date(p.opened).toLocaleDateString('fr-FR') : ''}
          </span><span aria-hidden="true"><Icon name="open" /></span>
        </button>{:else}<p class="no-project">Aucun projet correspondant.</p>{/each}
    </div>
  </section>
</div>
