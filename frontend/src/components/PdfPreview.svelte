<script lang="ts">
  import Icon from './Icon.svelte';
  import PdfSheet from './PdfSheet.svelte';
  import { tick } from 'svelte';
  import Thumbnail from './Thumbnail.svelte';
  import { i18n } from '../lib/i18n.svelte';
  import { loadPdf, type PdfHandle } from '../lib/pdf';

  import type { Mark } from '../lib/synctex';
  let {
    data,
    marks,
    onsource,
  }: { data: ArrayBuffer | null; marks: Mark[]; onsource: (m: Mark) => void } = $props();
  let continuous = $state(false),
    thumbs = $state(true);
  let stage: HTMLDivElement;
  async function position(n: number) {
    await tick();
    stage?.scrollTo({
      top: continuous ? ((stage.children[n - 1] as HTMLElement)?.offsetTop ?? 0) : 0,
    });
  }
  export function show(target: number) {
    page = Math.max(1, Math.min(pageCount, target));
    void position(page);
  }
  function changeMode(scroll: boolean) {
    if (scroll === continuous) return;
    continuous = scroll;
    void position(page);
  }
  function track() {
    if (!continuous || !handle) return;
    let lo = 0,
      hi = pageCount;
    const top = stage.scrollTop + stage.clientHeight * 0.4;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((stage.children[mid] as HTMLElement).offsetTop <= top) lo = mid;
      else hi = mid;
    }
    page = lo + 1;
  }
  function reverse(e: MouseEvent, n: number, pointWidth: number) {
    const bounds = (e.currentTarget as HTMLElement).getBoundingClientRect(),
      scale = pointWidth / bounds.width;
    const x = (e.clientX - bounds.left) * scale,
      y = (e.clientY - bounds.top) * scale;
    const dist = (m: Mark) => Math.hypot(m.x - x, m.y - y);
    const nearest = marks
      .filter((m) => m.page === n)
      .reduce<Mark | undefined>((a, b) => (!a || dist(b) < dist(a) ? b : a), undefined);
    if (nearest) onsource(nearest);
  }

  type Status = 'idle' | 'rendering' | 'ready' | 'error';

  let zoom = $state(1);
  let available = $state(0);
  let page = $state(1);
  let pageCount = $state(0);
  let status = $state<Status>('idle');
  let handle = $state.raw<PdfHandle | null>(null);

  // Largeur du conteneur, arrondie pour ne pas redessiner à chaque pixel de redimensionnement.
  const renderWidth = $derived(Math.max(240, Math.floor((available * zoom) / 16) * 16));

  // 1. Charger le PDF quand les données changent.
  $effect(() => {
    const bytes = data;
    let cancelled = false;
    let loaded: PdfHandle | null = null;

    page = 1;
    pageCount = 0;
    handle = null;
    if (!bytes) {
      status = 'idle';
      return;
    }
    status = 'rendering';
    loadPdf(bytes)
      .then((result) => {
        if (cancelled) {
          void result.destroy();
          return;
        }
        loaded = result;
        pageCount = result.pageCount;
        handle = result;
        status = 'ready';
        void position(1);
      })
      .catch(() => {
        if (!cancelled) {
          status = 'error';
        }
      });

    return () => {
      cancelled = true;
      void loaded?.destroy();
    };
  });

  const pageLabel = $derived(i18n.t('preview.page', { page, count: pageCount }));
</script>

<section class="preview" aria-labelledby="preview-heading">
  <div class="bar">
    <h2 id="preview-heading">{i18n.t('preview.heading')}</h2>
    {#if data && pageCount}<div class="zoom">
        <button aria-pressed={!continuous} onclick={() => changeMode(false)}>Pages</button>
        <button aria-pressed={continuous} onclick={() => changeMode(true)}>Défilement</button>
        {#if !continuous && pageCount > 1}<button
            aria-pressed={thumbs}
            onclick={() => (thumbs = !thumbs)}
          >
            {thumbs ? 'Masquer' : 'Afficher'} les miniatures
          </button>{/if}
      </div>
      <div class="zoom">
        <button aria-label="Zoom −" disabled={zoom <= 0.5} onclick={() => (zoom -= 0.25)}>
          <Icon name="minus" />
        </button><button title={i18n.t('studio.fit')} onclick={() => (zoom = 1)}>
          {Math.round(zoom * 100)} %
        </button><button aria-label="Zoom +" disabled={zoom >= 2} onclick={() => (zoom += 0.25)}>
          <Icon name="plus" />
        </button>
      </div>{/if}
    {#if data && pageCount > 1}
      {#if continuous}<small>{pageLabel}</small>{:else}<div class="pager">
          <button type="button" disabled={page <= 1} onclick={() => show(page - 1)}>
            {i18n.t('preview.prev')}
          </button>
          <span aria-live="polite">{pageLabel}</span>
          <button type="button" disabled={page >= pageCount} onclick={() => show(page + 1)}>
            {i18n.t('preview.next')}
          </button>
        </div>{/if}
    {/if}
  </div>

  {#if handle && pageCount > 1 && thumbs && !continuous}
    <nav class="thumbs" aria-label={i18n.t('preview.heading')}>
      {#each Array.from({ length: Math.min(20, pageCount) }, (_, i) => Math.min(Math.max(1, page - 9), Math.max(1, pageCount - 19)) + i) as n (n)}
        <Thumbnail pdf={handle} page={n} select={() => show(n)} />{/each}
    </nav>
  {/if}
  <div class="stage" bind:this={stage} onscroll={track} bind:clientWidth={available}>
    {#if !data}
      <p class="empty">{i18n.t('preview.empty')}</p>
    {:else}
      {#if status === 'error'}
        <p class="problem" role="alert">{i18n.t('preview.renderError')}</p>
      {/if}
      {#if handle}
        {#each continuous ? Array.from({ length: pageCount }, (_, i) => i + 1) : [page] as n (n)}
          <PdfSheet pdf={handle} {n} width={renderWidth} {reverse} />
        {/each}
      {/if}
      {#if status === 'rendering'}
        <p class="hint" role="status">{i18n.t('preview.rendering')}</p>
      {/if}
    {/if}
  </div>
</section>

<style>
  .zoom {
    display: flex;
    gap: 3px;
  }
  .zoom button {
    font-size: 12px;
    padding: 4px 7px;
  }
  .zoom {
    flex-wrap: wrap;
  }
  .zoom button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--paper);
  }
  .preview {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .stage {
    position: relative;
    flex: 1;
    scrollbar-gutter: stable;
  }
  .stage :global(.pdf-link + .pdf-link) {
    margin-top: 14px;
  }
  .thumbs {
    display: flex;
    overflow-x: auto;
    gap: 0.3rem;
    max-height: 160px;
  }
  .preview {
    min-inline-size: 0;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    margin-block-end: 0.75rem;
  }

  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.25rem;
  }

  .pager {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--muted);
    font-size: 0.9375rem;
  }
  .pager button {
    min-block-size: 2.75rem;
    padding-inline: 0.75rem;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-decoration: underline 1px var(--rule);
    text-underline-offset: 0.35em;
    cursor: pointer;
  }
  .pager button:disabled {
    color: var(--muted);
    text-decoration: none;
    cursor: default;
  }

  .stage {
    min-block-size: 12rem;
    overflow: auto;
    border: 1px solid var(--rule);
  }

  .empty,
  .hint,
  .problem {
    margin: 0;
    padding: 1rem;
    color: var(--muted);
  }
  .problem {
    color: var(--accent);
  }
</style>
