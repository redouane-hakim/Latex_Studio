import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  applyBorderScope,
  applySelectionBorders,
  copyTable,
  defaults,
  expandedRange,
  loadTable,
  mergeCells,
  ownerMap,
  range,
  resolvedBorders,
  splitCells,
  table,
  type BorderEdges,
  type BorderScope,
  type BorderStyle,
  type Range,
  type TableState,
} from './table-assets';

const styles: BorderStyle[] = ['none', 'rows', 'columns', 'grid'];
const scopes: BorderScope[] = ['cell', 'row', 'column', 'table'];
const layouts = ['natural', 'linewidth', 'wrap'] as const;
type Layout = (typeof layouts)[number];
function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Missing test fixture value');
  return value;
}
function fixture(
  layout: Layout,
  h = 3,
  w = 3,
  borders: TableState['format']['borders'] = 'none',
): TableState {
  return {
    rows: Array.from({ length: h }, (_, i) =>
      Array.from({ length: w }, (_, j) => ({ content: 'R' + (i + 1) + 'C' + (j + 1) })),
    ),
    format: {
      ...defaults(),
      borders,
      width: layout === 'natural' ? 'natural' : 'linewidth',
      wrap: layout === 'wrap',
    },
  };
}

// Independent visual rule oracle: paint all touching edges of the selection;
// interior boundaries of a merged cell are never drawn.
function painted(
  state: TableState,
  before: BorderEdges,
  input: Range,
  scope: BorderScope,
  style: BorderStyle,
): BorderEdges {
  const h = state.rows.length,
    w = required(state.rows[0]).length;
  const rect =
    scope === 'table'
      ? { top: 0, left: 0, bottom: h - 1, right: w - 1 }
      : scope === 'row'
        ? { ...input, left: 0, right: w - 1 }
        : scope === 'column'
          ? { ...input, top: 0, bottom: h - 1 }
          : expandedRange(state.rows, input);
  const owners = ownerMap(state.rows);
  const same = (a: { r: number; c: number } | undefined, b: { r: number; c: number } | undefined) =>
    a && b && a.r === b.r && a.c === b.c;
  const edgeH = style === 'rows' || style === 'grid';
  const edgeV = style === 'columns' || style === 'grid';
  return {
    horizontal: before.horizontal.map((line, r) =>
      line.map((value, c) => {
        if (same(owners[r - 1]?.[c], owners[r]?.[c])) return false;
        if (r < rect.top || r > rect.bottom + 1 || c < rect.left || c > rect.right) return value;
        return edgeH || (scope === 'table' && state.format.header && r === 1);
      }),
    ),
    vertical: before.vertical.map((line, r) =>
      line.map((value, c) => {
        if (same(owners[r]?.[c - 1], owners[r]?.[c])) return false;
        if (r < rect.top || r > rect.bottom || c < rect.left || c > rect.right + 1) return value;
        return edgeV;
      }),
    ),
  };
}
function applyChecked(s: TableState, target: Range, scope: BorderScope, style: BorderStyle) {
  const before = resolvedBorders(s.rows, s.format);
  const expected = painted(s, before, target, scope, style);
  applyBorderScope(s, target, scope, style);
  expect(resolvedBorders(s.rows, s.format)).toEqual(expected);
  const result = table('test', s.rows, s.format);
  expect(loadTable(result.model)).toEqual(s);
  expect(result.tex).not.toContain('\\mbox');
  return result;
}

describe('bordures : combinatoire et cas limites', () => {
  it('conserve tabular* et ne modifie que la cellule centrale, pour les quatre styles', () => {
    for (const style of styles) {
      const s = fixture('linewidth', 5, 3);
      const previous = table('test', s.rows, s.format).tex;
      applySelectionBorders(s, range({ r: 2, c: 1 }), style);
      const out = table('test', s.rows, s.format);
      expect(out.tex).toContain('\\begin{tabular*}{\\linewidth}{@{\\extracolsep{\\fill}}lll}');
      expect(out.tex).not.toMatch(/\\dimexpr|\\mbox|LatexStudioCellWidth/);
      expect(out.tex.match(/\\multicolumn/g)?.length ?? 0).toBe(
        style === 'columns' || style === 'grid' ? 1 : 0,
      );
      expect(out.tex.match(/\\cline/g)?.length ?? 0).toBe(
        style === 'rows' || style === 'grid' ? 2 : 0,
      );
      if (style === 'none') expect(out.tex).toBe(previous);
      else if (style === 'columns' || style === 'grid')
        expect(out.tex).toContain('R3C1 & \\multicolumn{1}{|l|}{R3C2} & R3C3');
      applySelectionBorders(s, range({ r: 2, c: 1 }), 'none');
      expect(table('test', s.rows, s.format).tex).toBe(previous);
    }
  });
  it('vérifie 768 combinaisons de styles, portées et largeurs avec un oracle indépendant', () => {
    const renderFixtures = [];
    for (const layout of layouts)
      for (const initial of styles)
        for (const scope of scopes)
          for (const style of styles)
            for (const next of styles) {
              const s = fixture(layout, 3, 3, initial);
              applyChecked(s, range({ r: 1, c: 1 }), scope, style);
              if (next !== style) applyChecked(s, range({ r: 0, c: 1 }), 'cell', next);
              const t = table('test', s.rows, s.format);
              renderFixtures.push({
                width: layout,
                initial,
                scope,
                style,
                next,
                tex: t.tex,
                edges: resolvedBorders(s.rows, s.format),
                packages: t.packages,
              });
            }
    expect(renderFixtures).toHaveLength(768);
    // Optional export of synthetic, non-user data for real-engine visual regression.
    if (process.env.LATEXED_BORDER_FIXTURES)
      writeFileSync(process.env.LATEXED_BORDER_FIXTURES, JSON.stringify(renderFixtures));
  });
  it('essaie les 256 combinaisons des quatre cellules d’un 2×2 dans les trois modes de largeur', () => {
    const fixtures = [];
    for (const layout of layouts)
      for (let combination = 0; combination < 256; combination++) {
        const s = fixture(layout, 2, 2);
        for (let cell = 0; cell < 4; cell++) {
          const style = required(styles[(combination >>> (2 * cell)) & 3]);
          applyChecked(s, range({ r: Math.floor(cell / 2), c: cell % 2 }), 'cell', style);
        }
        const t = table('test', s.rows, s.format);
        fixtures.push({ width: layout, tex: t.tex, edges: resolvedBorders(s.rows, s.format) });
      }
    expect(fixtures).toHaveLength(768);
    if (process.env.LATEXED_BORDER_FIXTURES)
      writeFileSync(process.env.LATEXED_BORDER_FIXTURES + '.2x2', JSON.stringify(fixtures));
  });
  it('prépare des modèles fusionnés avec toutes les portées et tous les styles', () => {
    const fixtures = [];
    for (const layout of layouts)
      for (const initial of styles)
        for (const scope of scopes)
          for (const next of styles) {
            const s = fixture(layout, 4, 4, initial);
            // Keep straight reference cells in column 1 and the first row.
            for (const [r, c] of [
              [1, 2],
              [2, 1],
              [2, 2],
            ] as const)
              required(required(s.rows[r])[c]).content = '';
            mergeCells(s.rows, range({ r: 1, c: 1 }, { r: 2, c: 2 }));
            applyChecked(s, range({ r: 1, c: 1 }), scope, next);
            const t = table('test', s.rows, s.format);
            fixtures.push({
              width: layout,
              initial,
              scope,
              next,
              tex: t.tex,
              edges: resolvedBorders(s.rows, s.format),
            });
          }
    expect(fixtures).toHaveLength(192);
    if (process.env.LATEXED_BORDER_FIXTURES)
      writeFileSync(process.env.LATEXED_BORDER_FIXTURES + '.merged', JSON.stringify(fixtures));
  });
  it('vérifie les bords extérieurs, en-têtes et alignements dans les cas 1×1, 1×7, 7×1 et 3×3', () => {
    const fixtures = [];
    for (const layout of layouts)
      for (const [h, w] of [
        [1, 1],
        [1, 7],
        [7, 1],
        [3, 3],
      ] as const)
        for (const initial of styles)
          for (const scope of scopes)
            for (const next of styles) {
              const s = fixture(layout, h, w, initial);
              s.format.header = true;
              s.format.align = Array.from({ length: w }, (_, c) =>
                required((['l', 'c', 'r'] as const)[c % 3]),
              );
              // Custom alignment on one cell must not create a double shared rule.
              required(required(s.rows[h - 1])[w - 1]).align = 'c';
              applyChecked(s, range({ r: h - 1, c: w - 1 }), scope, next);
              const t = table('test', s.rows, s.format);
              fixtures.push({
                width: layout,
                initial,
                scope,
                next,
                tex: t.tex,
                edges: resolvedBorders(s.rows, s.format),
              });
            }
    expect(fixtures).toHaveLength(768);
    if (process.env.LATEXED_BORDER_FIXTURES)
      writeFileSync(process.env.LATEXED_BORDER_FIXTURES + '.limits', JSON.stringify(fixtures));
  });
  it('vérifie des séquences répétées avec entêtes, fusions, cas 1×N / N×1 et tableaux extrêmes', () => {
    let seed = 0x3fae20;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % n;
    };
    for (const layout of layouts)
      for (const [h, w] of [
        [1, 1],
        [1, 7],
        [7, 1],
        [2, 2],
        [5, 6],
      ] as const) {
        const s = fixture(layout, h, w);
        s.format.header = true;
        if (h > 2 && w > 2) mergeCells(s.rows, range({ r: 1, c: 1 }, { r: 2, c: 2 }), true);
        for (let i = 0; i < 60; i++) {
          const target = range({ r: random(h), c: random(w) }, { r: random(h), c: random(w) });
          const scope = required(scopes[random(scopes.length)]);
          const style = required(styles[random(styles.length)]);
          applyChecked(s, target, scope, style);
          const same = copyTable(s.rows, s.format);
          applyChecked(s, target, scope, style);
          expect(s).toEqual(same);
        }
        if (h > 2 && w > 2) {
          splitCells(s.rows, range({ r: 1, c: 1 }));
          expect(loadTable(table('test', s.rows, s.format).model)).toEqual(s);
        }
      }
    for (const [h, w] of [
      [500, 10],
      [50, 100],
    ] as const) {
      const s = fixture('linewidth', h, w);
      applyChecked(s, range({ r: 0, c: 0 }, { r: h - 1, c: w - 1 }), 'table', 'grid');
      applyChecked(s, range({ r: Math.floor(h / 2), c: Math.floor(w / 2) }), 'cell', 'none');
      const out = applyChecked(s, range({ r: 0, c: 0 }), 'column', 'rows');
      expect(out.tex.match(/\\def\\LatexStudioCellWidth/g)).toHaveLength(1);
      expect(out.tex.length).toBeLessThan(100000);
    }
  });
});
