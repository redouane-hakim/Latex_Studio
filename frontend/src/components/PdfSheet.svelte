<script lang="ts">
  import type { PdfHandle } from '../lib/pdf';
  import { i18n } from '../lib/i18n.svelte';
  let {
    pdf,
    n,
    width,
    reverse,
  }: {
    pdf: PdfHandle;
    n: number;
    width: number;
    reverse: (e: MouseEvent, n: number, w: number) => void;
  } = $props();
  let sheet: HTMLButtonElement;
  let canvas = $state<HTMLCanvasElement>();
  let near = $state(false),
    ratio = $state(1 / Math.SQRT2),
    failed = $state(false),
    ready = $state(false);
  let points = 0;
  $effect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        near = entries.at(-1)?.isIntersecting ?? false;
      },
      { rootMargin: '600px' },
    );
    observer.observe(sheet);
    return () => observer.disconnect();
  });
  $effect(() => {
    const target = canvas,
      doc = pdf,
      page = n,
      size = width;
    if (!target) return;
    let stale = false;
    ready = false;
    failed = false;
    Promise.all([doc.width(page), doc.render(page, target, size)])
      .then(([w]) => {
        if (stale) return;
        points = w;
        ratio = target.width / target.height;
        ready = true;
      })
      .catch(() => {
        if (!stale) failed = true;
      });
    return () => {
      stale = true;
    };
  });
</script>

<button
  class="pdf-link"
  bind:this={sheet}
  style:width={width + 'px'}
  style:aspect-ratio={ratio}
  aria-label={i18n.t('preview.page', { page: n, count: pdf.pageCount }) + ' · PDF → Source'}
  onclick={(e) => {
    if (ready) reverse(e, n, points);
  }}
>
  {#if near}<canvas class="sheet" bind:this={canvas} aria-hidden="true"></canvas>
    {#if failed}<span role="alert">{i18n.t('preview.renderError')}</span>{:else if !ready}<span>
        {i18n.t('preview.rendering')}
      </span>{/if}{/if}
</button>

<style>
  button.pdf-link,
  button.pdf-link:hover {
    border: 0;
    padding: 0;
    border-radius: 0;
    display: block;
    position: relative;
    background: white;
    color: #344661;
    overflow: hidden;
    box-shadow: 0 2px 8px #17333a20;
    margin-inline: auto;
  }
  .sheet {
    display: block;
    position: absolute;
    inset: 0;
  }
  span {
    position: absolute;
    inset: 40% 0 auto;
  }
</style>
