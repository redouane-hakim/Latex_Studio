<script lang="ts">
  import type { PdfHandle } from '../lib/pdf';
  let { pdf, page, select }: { pdf: PdfHandle; page: number; select: () => void } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let visible = $state(false);
  $effect(() => {
    if (!canvas) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) visible = true;
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  });
  $effect(() => {
    if (visible && canvas) void pdf.render(page, canvas, 76).catch(() => {});
  });
</script>

<button onclick={select} aria-label={String(page)}>
  <canvas bind:this={canvas}></canvas>{page}
</button>

<style>
  button {
    display: grid;
    justify-items: center;
  }
  canvas {
    width: 76px;
  }
</style>
