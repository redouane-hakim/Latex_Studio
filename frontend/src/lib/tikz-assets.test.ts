import { describe, expect, it } from 'vitest';
import {
  alignShapes,
  anchorPoint,
  defaultStroke,
  deleteShapes,
  drawing,
  loadDrawing,
  resolveLink,
  shapeSize,
  validLink,
  type Link,
  type Shape,
  type Stroke,
} from './tikz-assets';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Fixture manquante.');
  return value;
}

const nodes: Shape[] = [
  {
    type: 'rect',
    x: 40,
    y: 60,
    width: 40,
    height: 20,
    rounded: true,
    fill: '#DDE6FF',
    border: '#334455',
    text: 'A & B',
  },
  {
    type: 'diamond',
    x: 140,
    y: 80,
    width: 60,
    height: 40,
    lineStyle: 'dashed',
    weight: 0.8,
    text: 'Choix ?',
  },
  { type: 'circle', x: 230, y: 60, width: 50, height: 50, text: 'B' },
  { type: 'text', x: 320, y: 60, width: 70, height: 30, text: '100% \\abc' },
];
const links: Link[] = [
  {
    from: 0,
    to: 1,
    fromAnchor: 'east',
    toAnchor: 'west',
    direction: '->',
    weight: 1.2,
    lineStyle: 'dotted',
    color: '#445566',
    tip: 'stealth',
    label: 'x_0',
    labelSide: 'below',
  },
  {
    from: 1,
    to: 2,
    fromAnchor: 'east',
    toAnchor: 'west',
    direction: '<->',
    weight: 0.6,
    tip: 'latex',
  },
];
const stroke: Stroke = { ...defaultStroke(), links };

describe('TikZ workshop model and generator', () => {
  it('emits the original supported v1 source and can reopen it without changing its styles', () => {
    const old: Shape[] = [
      { type: 'rect', x: 40, y: 80, size: 60, text: 'A_1' },
      { type: 'circle', x: 120, y: 80, text: 'B' },
    ];
    const global: Stroke = {
      direction: '<->',
      weight: 1.2,
      dashed: true,
      links: [{ from: 1, to: 0 }],
    };
    const first = drawing('legacy', old, true, global);
    expect(first.model.version).toBe(1);
    expect(first.tex).toContain('minimum width=1.5cm');
    expect(first.tex).toContain('\\draw[<->,line width=1.2pt,dashed] (n1) -- (n0);');
    const loaded = loadDrawing(first.model);
    expect(drawing('legacy', loaded.items, loaded.arrows, loaded.stroke).tex).toBe(first.tex);
  });
  it('emits safe, individual node and edge options with required libraries and exact v2 roundtrip', () => {
    const d = drawing('schema', nodes, true, stroke);
    expect(d.model.version).toBe(2);
    expect(d.packages).toEqual(['tikz']);
    expect(d.libraries).toEqual(['shapes.geometric', 'arrows.meta']);
    expect(d.tex).toContain('\\definecolor{lxtDDE6FF}{HTML}{DDE6FF}');
    expect(d.tex).toContain('rounded corners=2pt');
    expect(d.tex).toContain('draw=lxt334455');
    expect(d.tex).toContain('A \\& B');
    expect(d.tex).toContain(
      '\\node[rectangle,minimum width=1.75cm,minimum height=0.75cm,align=center]',
    );
    expect(d.tex).toContain('100\\% \\textbackslash{}abc');
    expect(d.tex).toContain(
      '\\draw[-{Stealth},line width=1.2pt,dotted,draw=lxt445566] (n0.east) -- node[midway,below,align=center] {x\\_0} (n1.west);',
    );
    expect(d.tex).toContain('\\draw[{Latex}-{Latex},line width=0.6pt] (n1.east) -- (n2.west);');
    const loaded = loadDrawing(d.model);
    expect(loaded.items).toEqual(nodes);
    expect(loaded.stroke.links).toEqual(links);
    expect(drawing('schema', loaded.items, loaded.arrows, loaded.stroke)).toEqual(d);
  });
  it('does not create unwanted auto-chains for explicit empty links and honors arrow-off', () => {
    const noLinks = drawing('none', nodes, true, { ...defaultStroke(), links: [] });
    expect(noLinks.tex).not.toContain('\\draw[');
    expect(loadDrawing(noLinks.model).stroke.links).toEqual([]);
    const disabled = drawing('none', nodes, false, stroke);
    expect(disabled.tex).not.toContain('\\draw[');
    expect(loadDrawing(disabled.model).stroke.links).toEqual(links);
  });
  it('rejects malformed coordinates, dimensions, unknown shapes, untrusted color/tip/anchor syntax and bad links', () => {
    for (const invalid of [
      { ...required(nodes[0]), x: Number.NaN },
      { ...required(nodes[0]), y: Infinity },
      { ...required(nodes[0]), width: 0 },
      { ...required(nodes[0]), height: -1 },
      { ...required(nodes[0]), weight: 0 },
      { ...required(nodes[0]), type: 'unknown' },
      { ...required(nodes[0]), fill: '#123456] \\input{bad}' },
      { ...required(nodes[0]), text: '\0' },
    ])
      expect(() => drawing('bad', [invalid as Shape], false)).toThrow();
    for (const invalid of [
      { from: 1, to: 1 },
      { from: -1, to: 0 },
      { from: 0, to: 99 },
      { from: 0.5, to: 1 },
      { ...required(links[0]), tip: 'raw' },
      { ...required(links[0]), fromAnchor: 'n0) \\input{bad}' },
      { ...required(links[0]), color: 'red]\\input{bad}' },
      { ...required(links[0]), weight: Infinity },
    ]) {
      expect(validLink(invalid, nodes.length)).toBe(false);
      expect(() =>
        drawing('bad', nodes, true, { ...defaultStroke(), links: [invalid as Link] }),
      ).toThrow();
    }
    expect(() => loadDrawing({ version: 3, elements: [], library: 'tikz' })).toThrow();
    expect(() => loadDrawing({ version: 2, elements: [null], library: 'tikz' })).toThrow();
  });
});

describe('TikZ geometry and per-selection edits', () => {
  it('keeps connectors attached to actual anchors as nodes move and resize', () => {
    const a = required(nodes[0]);
    expect(anchorPoint(a, required(nodes[1]), 'east')).toEqual({ x: 60, y: 60 });
    expect(anchorPoint({ ...a, x: 80, width: 90 }, required(nodes[1]), 'east')).toEqual({
      x: 125,
      y: 60,
    });
    expect(anchorPoint(required(nodes[1]), a, 'west')).toEqual({ x: 110, y: 80 });
    expect(
      anchorPoint(
        { type: 'diamond', x: 0, y: 0, width: 80, height: 80, text: '' },
        { x: 50, y: 50 },
      ),
    ).toEqual({ x: 20, y: 20 });
    expect(shapeSize({ type: 'circle', x: 0, y: 0, size: 40, text: '' })).toEqual({
      width: 40,
      height: 40,
    });
  });
  it('keeps per-link properties while deleting/remapping nodes', () => {
    const original = { ...required(links[0]), from: 0, to: 3 };
    const result = deleteShapes(nodes, [...links, original], [1]);
    expect(result.items).toEqual([nodes[0], nodes[2], nodes[3]]);
    expect(result.links).toEqual([{ ...original, from: 0, to: 2 }]);
    expect(required(result.links[0]).fromAnchor).toBe('east');
  });
  it('aligns only selected nodes and evenly distributes their physical gaps', () => {
    const aligned = alignShapes(nodes, [0, 1], 'middle');
    expect(required(aligned[0]).y).toBe(required(aligned[1]).y);
    expect(aligned[2]).toEqual(nodes[2]);
    expect(aligned[3]).toEqual(nodes[3]);
    const distributed = alignShapes(nodes, [0, 1, 2], 'distribute-x');
    const gap = (a: Shape, b: Shape) => b.x - shapeSize(b).width / 2 - a.x - shapeSize(a).width / 2;
    expect(gap(required(distributed[0]), required(distributed[1]))).toBeCloseTo(
      gap(required(distributed[1]), required(distributed[2])),
    );
    expect(distributed[3]).toEqual(nodes[3]);
  });
  it('resolves edge properties independently against global legacy defaults', () => {
    const original = resolveLink({ from: 0, to: 1 }, stroke);
    const changed = resolveLink(required(links[0]), stroke);
    expect(original).toMatchObject({ weight: 0.6, lineStyle: 'solid', tip: 'default' });
    expect(changed).toMatchObject({ weight: 1.2, lineStyle: 'dotted', tip: 'stealth' });
  });
});
