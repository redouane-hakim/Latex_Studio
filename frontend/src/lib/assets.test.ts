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
it('formats a structured table without splitting punctuation or losing literal characters', () => {
  const result = table('notes', [[{ content: 'A;B' }, { content: '50%', italic: true }]], {
    align: ['c', 'r'],
    header: true,
    borders: 'grid',
  });
  expect(result.tex).toContain('\\begin{tabular}{|c|r|}');
  expect(result.tex).toContain('\\textbf{A;B} & \\textbf{\\textit{50\\%}}');
  expect(table('notes', result.model.rows, result.model.format).tex).toBe(result.tex);
});
it('exports sized nodes and styled connectors', () => {
  const result = drawing(
    'schema',
    [
      { type: 'circle', size: 60, x: 100, y: 20, text: 'A' },
      { type: 'rect', x: 200, y: 20, text: 'B' },
    ],
    true,
    { direction: '<->', weight: 1.2, dashed: true },
  );
  expect(result.tex).toContain('minimum width=1.5cm');
  expect(result.tex).toContain('\\draw[<->,line width=1.2pt,dashed]');
});
