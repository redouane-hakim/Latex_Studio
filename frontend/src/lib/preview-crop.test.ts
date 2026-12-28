import { describe, expect, it } from 'vitest';
import { contentBounds, fitContent } from './preview-crop';

function page(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  return {
    pixels,
    set(x: number, y: number, rgba: [number, number, number, number]) {
      pixels.set(rgba, (y * width + x) * 4);
    },
  };
}

describe('workshop preview crop', () => {
  it('removes only the white space around all visible ink', () => {
    const { pixels, set } = page(100, 140);
    set(20, 10, [0, 0, 0, 255]);
    set(75, 26, [255, 0, 0, 255]);
    expect(contentBounds(pixels, 100, 140, 4)).toEqual({ x: 16, y: 6, width: 64, height: 25 });
  });

  it('preserves faint colored and antialiased pixels down to page edges', () => {
    const { pixels, set } = page(10, 12);
    set(0, 0, [254, 255, 255, 255]);
    set(9, 11, [0, 0, 0, 1]);
    expect(contentBounds(pixels, 10, 12, 2)).toEqual({ x: 0, y: 0, width: 10, height: 12 });
  });

  it('ignores transparent ink and retains a full-page fallback for blank pages', () => {
    const { pixels, set } = page(5, 5);
    set(0, 4, [0, 0, 0, 0]);
    expect(contentBounds(pixels, 5, 5)).toBeNull();
    expect(contentBounds(new Uint8ClampedArray(100), 5, 5)).toBeNull();
  });

  it('clamps padding without clipping edge pixels', () => {
    const { pixels, set } = page(10, 12);
    set(9, 3, [0, 0, 0, 255]);
    expect(contentBounds(pixels, 10, 12, 5)).toEqual({ x: 4, y: 0, width: 6, height: 9 });
  });

  it('contains the full content at fit and supports scrolling zoom', () => {
    expect(fitContent({ width: 100, height: 20 }, 300, 200, 1)).toEqual({ width: 300, height: 60 });
    expect(fitContent({ width: 100, height: 400 }, 300, 200, 1)).toEqual({
      width: 50,
      height: 200,
    });
    expect(fitContent({ width: 100, height: 400 }, 300, 200, 2)).toEqual({
      width: 100,
      height: 400,
    });
  });

  it('rejects malformed image buffers', () => {
    expect(() => contentBounds(new Uint8ClampedArray(1), 2, 2)).toThrow();
  });
});
