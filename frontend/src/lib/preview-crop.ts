// Pixel-space bounding box for a rendered PDF. Only the on-screen preview is
// cropped; the PDF and its original page dimensions are never changed.
export type CropRect = { x: number; y: number; width: number; height: number };

/**
 * Include every pixel that could produce ink against the preview's white paper,
 * including very pale colors and partially transparent antialiasing. A fully
 * blank page returns null so the caller can display the original page.
 */
export function contentBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  padding = Math.max(8, Math.ceil(Math.min(width, height) * 0.018)),
): CropRect | null {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    rgba.length !== width * height * 4
  ) {
    throw Error('Dimensions d’aperçu invalides.');
  }
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      // Ignore transparent pixels and pixels that are pure white. No arbitrary
      // gray threshold: even the faintest visible stroke must stay in bounds.
      if (rgba[i + 3] !== 0 && (rgba[i] !== 255 || rgba[i + 1] !== 255 || rgba[i + 2] !== 255)) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < left || bottom < top) return null;
  const pad = Math.max(0, Math.ceil(Number.isFinite(padding) ? padding : 0));
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  return {
    x,
    y,
    width: Math.min(width, right + pad + 1) - x,
    height: Math.min(height, bottom + pad + 1) - y,
  };
}

// Fit the cropped page inside the viewport at 100%. At larger zooms, the
// dedicated viewport may scroll horizontally and vertically without shifting
// the central drawing area.
export function fitContent(
  content: Pick<CropRect, 'width' | 'height'>,
  availableWidth: number,
  availableHeight: number,
  zoom: number,
) {
  const fit = Math.min(
    Math.max(1, availableWidth) / content.width,
    Math.max(1, availableHeight) / content.height,
  );
  const width = Math.max(1, Math.round(content.width * fit * zoom));
  const height = Math.max(1, Math.round(content.height * fit * zoom));
  return { width, height };
}
