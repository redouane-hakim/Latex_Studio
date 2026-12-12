import { describe, expect, it, vi } from 'vitest';
import { loadPdf } from './pdf';

// Sous Node, `?url` (spécifique à Vite) n'a pas de sens : on fournit l'URL du vrai
// fichier worker sur le disque, que PDF.js charge alors normalement.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', async () => {
  const { pathToFileURL } = await import('node:url');
  const { createRequire } = await import('node:module');
  const file = createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  return { default: pathToFileURL(file).href };
});

/** PDF minimal de 2 pages (200×100 et 300×150), fabriqué à la main. */
const TWO_PAGE_PDF =
  'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUiA0IDAgUl0gL0NvdW50IDIgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAyMDAgMTAwXSAvQ29udGVudHMgNSAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNiAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAzMDAgMTUwXSA+PgplbmRvYmoKNSAwIG9iago8PCAvTGVuZ3RoIDM3ID4+CnN0cmVhbQpCVCAvRjEgMTggVGYgMjAgNTAgVGQgKEJvbmpvdXIpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKNiAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCA3CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMjEgMDAwMDAgbiAKMDAwMDAwMDI0NyAwMDAwMCBuIAowMDAwMDAwMzE4IDAwMDAwIG4gCjAwMDAwMDA0MDUgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA3IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0NzUKJSVFT0YK';

function toBuffer(base64: string): ArrayBuffer {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return bytes.buffer.slice(0);
}

describe('loadPdf (PDF.js)', () => {
  it('lit le nombre de pages et se libère sans erreur', async () => {
    const handle = await loadPdf(toBuffer(TWO_PAGE_PDF));
    expect(handle.pageCount).toBe(2);
    await handle.destroy();
  });

  it("copie les octets : le tampon de l'appelant reste utilisable", async () => {
    const buffer = toBuffer(TWO_PAGE_PDF);
    const handle = await loadPdf(buffer);
    expect(buffer.byteLength).toBeGreaterThan(0);
    await handle.destroy();
  });

  it("refuse un fichier qui n'est pas un PDF", async () => {
    const garbage = new TextEncoder().encode("ceci n'est pas un pdf").buffer;
    await expect(loadPdf(garbage.slice(0))).rejects.toBeDefined();
  });
});
