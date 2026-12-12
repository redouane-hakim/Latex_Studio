import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

/*
 * PDF.js, build « legacy » : les WebView des systèmes (WebKitGTK, vieux macOS)
 * ont des versions très variées ; ce build fonctionne sur toutes, au prix d'un
 * paquet un peu plus lourd.
 */
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfHandle {
  readonly pageCount: number;
  /** Dessine la page `page` (à partir de 1) sur `canvas`, avec la largeur CSS `width`. */
  render(page: number, canvas: HTMLCanvasElement, width: number): Promise<void>;
  width(page: number): Promise<number>;
  destroy(): Promise<void>;
}

/** Charge un PDF. Les octets sont copiés : PDF.js transfère (et vide) le tampon qu'on lui donne. */
export async function loadPdf(data: ArrayBuffer): Promise<PdfHandle> {
  const loading = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  const document = await loading.promise;
  const tasks = new Map<HTMLCanvasElement, pdfjs.RenderTask>();
  const generations = new WeakMap<HTMLCanvasElement, number>();

  return {
    pageCount: document.numPages,
    async width(n) {
      return (await document.getPage(n)).getViewport({ scale: 1 }).width;
    },

    async render(pageNumber, canvas, width) {
      // Un canevas ne peut servir qu'à un dessin à la fois.
      tasks.get(canvas)?.cancel();
      const id = (generations.get(canvas) ?? 0) + 1;
      generations.set(canvas, id);

      const page = await document.getPage(pageNumber);
      if (generations.get(canvas) !== id) return;
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.max(width, 1) / natural.width });
      const ratio = window.devicePixelRatio || 1;

      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const task = page.render({
        canvas,
        viewport,
        ...(ratio === 1 ? {} : { transform: [ratio, 0, 0, ratio, 0, 0] }),
      });
      tasks.set(canvas, task);
      try {
        await task.promise;
      } catch (error) {
        // Un dessin annulé parce qu'un autre commence n'est pas une erreur.
        if (!(error instanceof pdfjs.RenderingCancelledException)) {
          throw error;
        }
      } finally {
        if (tasks.get(canvas) === task) {
          tasks.delete(canvas);
        }
      }
    },

    async destroy() {
      for (const task of tasks.values()) task.cancel();
      tasks.clear();
      // Dans PDF.js 6, la libération (document et worker) passe par la tâche de chargement.
      await loading.destroy();
    },
  };
}
