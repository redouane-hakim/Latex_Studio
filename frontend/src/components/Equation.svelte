<script lang="ts">
  import { onMount } from 'svelte';
  import 'mathlive/fonts.css';
  let { insert }: { insert: (value: string) => void } = $props();
  let host: HTMLDivElement, field: import('mathlive').MathfieldElement | undefined;
  let ready = $state(false),
    error = $state('');
  onMount(() => {
    let disposed = false;
    void import('mathlive')
      .then(({ MathfieldElement }) => {
        if (disposed) return;
        MathfieldElement.fontsDirectory = null;
        MathfieldElement.soundsDirectory = null;
        field = new MathfieldElement();
        field.value = '\\frac{a}{b}';
        // MathLive possède le contenu de ce conteneur réservé.
        // eslint-disable-next-line svelte/no-dom-manipulating
        host.append(field);
        ready = true;
      })
      .catch((e) => (error = String(e)));
    return () => {
      disposed = true;
      field?.remove();
    };
  });
</script>

<div bind:this={host}></div>
<button disabled={!ready} onclick={() => field && insert('\\[' + field.value + '\\]')}>
  + LaTeX
</button>
{#if error}<p role="alert">{error}</p>{/if}
