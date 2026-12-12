<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  let {
    files,
    active,
    open,
    prefix = '',
    expanded = true,
  }: {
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
  {@const paths = files.filter((x) => x.startsWith(base + folder + '/'))}
  <details class="subfolder" open={expanded}>
    <summary>{folder}</summary>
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
{#snippet leaf(full: string, name: string)}
  <button title={full} aria-label={full} aria-pressed={full === active} onclick={() => open(full)}>
    <span class="filetype" aria-hidden="true">
      {mediaName.test(name) ? '▧' : '▤'}
    </span><bdi>{name}</bdi>
  </button>
{/snippet}
{#each entries as [name, folder] (name)}{#if folder}{@render branch(
      prefix,
      name,
    )}{:else}{@render leaf(prefix + name, name)}{/if}{/each}
