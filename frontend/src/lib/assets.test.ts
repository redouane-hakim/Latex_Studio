import { expect, it } from 'vitest';
import { drawing, table } from './assets';
it('keeps table columns aligned and escapes literal TeX', () => {
  expect(table('notes', 'A;B\nx&y;50%').tex).toContain('x\\&y & 50\\%');
  expect(() => table('notes', 'A;B\nx')).toThrow();
});
it('connects successive nodes with stable identifiers', () => {
  const d = drawing(
    'circuit',
    [
      { type: 'circle', text: 'x_0', x: 40, y: 80 },
      { type: 'rect', text: 'B', x: 120, y: 80 },
    ],
    true,
  );
  expect(d.tex).toContain('(1,-2) {x\\_0}');
  expect(d.tex).toContain('\\draw[->] (n0) -- (n1);');
});
