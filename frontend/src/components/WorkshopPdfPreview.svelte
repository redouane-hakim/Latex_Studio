<script lang="ts">
  import Icon from './Icon.svelte';
  import { loadPdf, type PdfHandle } from '../lib/pdf';
  import { contentBounds, fitContent, type CropRect } from '../lib/preview-crop';

  let { data }: { data: ArrayBuffer | null } = $props();

  let handle = $state.raw<PdfHandle | null>(null);
  let page = $state(1);
  let pageCount = $state(0);
  let zoom = $state(1);
  let fullPage = $state(false);
  let error = $state(false);
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  let source = $state.raw<HTMLCanvasElement | null>(null);
  let ink = $state.raw<CropRect | null>(null);
  let canvas = $state<HTMLCanvasElement>();
  let stage: HTMLDivElement;

  const bounds = $derived.by(() => {
    const raw = source;
    if (!raw) return null;
    return !fullPage && ink ? ink : { x: 0, y: 0, width: raw.width, height: raw.height };
  });
  const display = $derived(
    bounds ? fitContent(bounds, stageWidth - 24, stageHeight - 24, zoom) : { width: 1, height: 1 },
  );

  $effect(() => {
    // A new compiled PDF invalidates the currently rendered canvas and worker.
    const bytes = data;
    let disposed = false;
    let owned: PdfHandle | null = null;
    handle = null;
    source = null;
    ink = null;
    error = false;
    page = 1;
    pageCount = 0;
    if (!bytes) return;
    void loadPdf(bytes)
      .then((doc) => {
        if (disposed) {
          void doc.destroy();
          return;
        }
        owned = doc;
        pageCount = doc.pageCount;
        handle = doc;
      })
      .catch(() => {
        if (!disposed) error = true;
      });
    return () => {
      disposed = true;
      void owned?.destroy();
    };
  });

  $effect(() => {
    const doc = handle;
    const n = page;
    if (!doc) return;
    source = null;
    ink = null;
    error = false;
    let stale = false;
    // A fixed upper raster resolution is sufficient for isolated article
    // pages. Resizing the preview and toggling full-page mode do not trigger
    // another PDF.js render. DPR is accounted for in PdfHandle.render().
    const width = Math.max(1, Math.floor(1600 / Math.max(1, window.devicePixelRatio || 1)));
    const tmp = document.createElement('canvas');
    const timer = setTimeout(() => {
      void doc
        .render(n, tmp, width)
        .then(() => {
          if (stale || !tmp.width || !tmp.height) return;
          let detected: CropRect | null = null;
          try {
            const pixels = tmp.getContext('2d')?.getImageData(0, 0, tmp.width, tmp.height);
            if (pixels) detected = contentBounds(pixels.data, tmp.width, tmp.height);
          } catch {
            // If the browser disallows raster inspection, don't hide content.
          }
          ink = detected;
          source = tmp;
        })
        .catch(() => {
          if (!stale) error = true;
        });
    }, 60);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    const raw = source;
    const box = bounds;
    const target = canvas;
    if (!target || !raw || !box) return;
    target.width = box.width;
    target.height = box.height;
    target
      .getContext('2d')
      ?.drawImage(raw, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  });

  function goTo(n: number) {
    page = Math.max(1, Math.min(pageCount, n));
    stage?.scrollTo({ top: 0, left: 0 });
  }

  function setMode(full: boolean) {
    fullPage = full;
    zoom = 1;
    stage?.scrollTo({ top: 0, left: 0 });
  }
</script>

<section class="workshop-pdf" aria-label="PDF compilé de l’atelier">
  {#if pageCount}
    <div class="controls">
      <div class="group modes" aria-label="Mode de l’aperçu">
        <button aria-pressed={!fullPage} onclick={() => setMode(false)}>Contenu</button>
        <button aria-pressed={fullPage} onclick={() => setMode(true)}>Page entière</button>
      </div>
      <div class="group" aria-label="Zoom de l’aperçu">
        <button aria-label="Zoom −" disabled={zoom <= 0.5} onclick={() => (zoom -= 0.25)}>
          <Icon name="minus" />
        </button>
        <button title="Ajuster à l’espace disponible" onclick={() => (zoom = 1)}>
          {Math.round(zoom * 100)} %
        </button>
        <button aria-label="Zoom +" disabled={zoom >= 3} onclick={() => (zoom += 0.25)}>
          <Icon name="plus" />
        </button>
      </div>
      {#if pageCount > 1}
        <div class="group pager">
          <button disabled={page <= 1} onclick={() => goTo(page - 1)}>Précédente</button>
          <small aria-live="polite">{page} / {pageCount}</small>
          <button disabled={page >= pageCount} onclick={() => goTo(page + 1)}>Suivante</button>
        </div>
      {/if}
    </div>
  {/if}

  <div
    class="workshop-pdf-stage"
    bind:this={stage}
    bind:clientWidth={stageWidth}
    bind:clientHeight={stageHeight}
  >
    {#if error}
      <p role="alert">Impossible d’afficher l’aperçu PDF.</p>
    {:else if !data}
      <p>Aucun PDF compilé.</p>
    {:else if !source || !bounds}
      <p role="status">Rendu de l’aperçu…</p>
    {:else}
      <canvas
        class="sheet"
        bind:this={canvas}
        style:width={display.width + 'px'}
        style:height={display.height + 'px'}
        aria-label={'Page ' + page + ' sur ' + pageCount + ' de l’aperçu compilé'}
      ></canvas>
      {#if !fullPage && !ink}
        <small class="blank">Page sans contenu visible.</small>
      {/if}
    {/if}
  </div>
</section>

<style>
  .workshop-pdf {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .controls,
  .group {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }
  .controls {
    justify-content: space-between;
    padding: 8px;
    border-bottom: 1px solid var(--line);
    flex: 0 0 auto;
  }
  button {
    font-size: 12px;
    padding: 4px 7px;
  }
  button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--paper);
  }
  .workshop-pdf-stage {
    min-height: 0;
    min-width: 0;
    flex: 1;
    padding: 12px;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    text-align: center;
  }
  .sheet {
    display: block;
    max-width: none;
    background: white;
    margin-inline: auto;
    box-shadow: 0 2px 8px #17333a20;
  }
  p,
  .blank {
    color: var(--muted);
    margin: 12px;
  }
  @media (max-width: 850px) {
    .workshop-pdf-stage {
      flex: 0 0 290px;
      min-height: 200px;
    }
  }
</style>
