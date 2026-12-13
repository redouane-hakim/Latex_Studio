<script lang="ts">
  import Icon from './Icon.svelte';
  import { SvelteMap } from 'svelte/reactivity';
  let {
    main,
    remove,
    files,
    active,
    open,
    prefix = '',
    expanded = true,
  }: {
    main: string;
    remove: (name: string, folder: boolean) => void;
    files: string[];
    active: string;
    open: (n: string) => void;
    prefix?: string;
    expanded?: boolean;
  } = $props();
  const entries = $derived.by(() => {
    const map = new SvelteMap<string, boolean>();
    for (const n of files) {
      if (!n.startsWith(prefix)) continue;
      const parts = n.slice(prefix.length).split('/');
      const first = parts[0];
      if (first) map.set(first, parts.length > 1);
    }
    return [...map.entries()].sort(
      ([a, ad], [b, bd]) => Number(bd) - Number(ad) || a.localeCompare(b),
    );
  });
  const mediaName = /\.(png|jpe?g|pdf)$/i;
</script>

{#snippet branch(base: string, folder: string)}
  {@const paths = files.filter(
    (x) => x.startsWith(base + folder + '/') && x !== base + folder + '/',
  )}
  <details class="subfolder" open={expanded}>
    <summary><span class="branch-name">{folder}</span>{@render trash(base + folder, true)}</summary>
    <div class="subtree">
      {#each [...new Set(paths.map((x) => x.slice((base + folder + '/').length).split('/')[0]))]
        .filter(Boolean)
        .sort() as child (child)}
        {@const full = base + folder + '/' + child}
        {#if paths.includes(full)}{@render leaf(full, child ?? '')}{:else}{@render branch(
            base + folder + '/',
            child ?? '',
          )}{/if}
      {/each}
    </div>
  </details>
{/snippet}
{#snippet trash(name: string, isFolder: boolean)}
  {#if name !== main}
    <button
      class="remove-entry"
      title={'Supprimer ' + name}
      aria-label={'Supprimer ' + name}
      onclick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        remove(name, isFolder);
      }}
    >
      <Icon name="trash" />
    </button>
  {/if}
{/snippet}
{#snippet leaf(full: string, name: string)}
  <div class="entry-row">
    <button
      title={full}
      aria-label={full}
      aria-pressed={full === active}
      onclick={() => open(full)}
    >
      <span class="filetype" aria-hidden="true">
        <Icon name={mediaName.test(name) ? 'image' : 'file'} />
      </span><bdi>{name}</bdi>
    </button>{@render trash(full, false)}
  </div>
{/snippet}
{#each entries as [name, folder] (name)}{#if folder}{@render branch(
      prefix,
      name,
    )}{:else}{@render leaf(prefix + name, name)}{/if}{/each}

<style>
  .entry-row {
    display: flex;
    align-items: center;
    min-width: 0;
  }
  .entry-row > button:first-child {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
  }
  summary {
    position: relative;
    padding-right: 32px;
    overflow-wrap: anywhere;
    min-height: 32px;
  }
  summary .remove-entry {
    position: absolute;
    right: 0;
    top: 0;
  }
  button.remove-entry {
    width: 30px;
    height: 30px;
    flex: none;
    justify-content: center;
    color: var(--muted);
    padding: 5px;
  }
  button.remove-entry:hover {
    color: var(--error);
    background: color-mix(in srgb, var(--error) 12%, transparent);
  }
  @media (hover: hover) {
    .remove-entry {
      opacity: 0;
    }
    summary:hover .remove-entry,
    .entry-row:hover .remove-entry,
    .remove-entry:focus-visible {
      opacity: 1;
    }
  }
</style>
