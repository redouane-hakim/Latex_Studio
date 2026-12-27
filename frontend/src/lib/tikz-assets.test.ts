import { describe, expect, it } from 'vitest';
import {
  alignShapes,
  anchorPoint,
  defaultStroke,
  deleteShapes,
  drawing,
  loadDrawing,
  defaultRoute,
  linkGeometry,
  moveRouteHandle,
  translateRoute,
  insertWaypoint,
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

describe('Adjustable connector routes', () => {
  const a = required(nodes[0]),
    b = required(nodes[1]);
  const edge: Link = { from: 0, to: 1, fromAnchor: 'east', toAnchor: 'west', label: 'Flux' };
  it('round-trips each route without changing legacy straight source; uses native TikZ paths', () => {
    const routes: Link[] = [
      {
        ...edge,
        route: {
          type: 'polyline',
          points: [
            { x: 90, y: 20 },
            { x: 110, y: 30 },
          ],
        },
      },
      { ...edge, route: { type: 'orthogonal', axis: 'x', position: 85 } },
      { ...edge, route: { type: 'orthogonal', axis: 'y', position: 20 } },
      {
        ...edge,
        route: {
          type: 'curve',
          points: [
            { x: 80, y: 5 },
            { x: 100, y: 5 },
          ],
        },
      },
    ];
    const d = drawing('routes', nodes, true, { ...defaultStroke(), links: routes });
    expect(d.tex).toContain('(n0.east) -- node[midway,above,align=center] {Flux} (2.25,-0.5)');
    expect(d.tex).toContain('(lxroute1 |- n0.east)');
    expect(d.tex).toContain('(n1.west |- lxroute2)');
    expect(d.tex).toContain('.. controls (2,-0.125) and (2.5,-0.125) ..');
    expect(d.packages).toEqual(['tikz']);
    const restored = loadDrawing(JSON.parse(JSON.stringify(d.model)));
    expect(restored.stroke.links).toEqual(routes);
    expect(drawing('routes', restored.items, restored.arrows, restored.stroke).tex).toBe(d.tex);
    expect(drawing('straight', nodes, true, { ...defaultStroke(), links: [edge] }).tex).toContain(
      '(n0.east) -- node[midway,above,align=center] {Flux} (n1.west);',
    );
  });
  it('rejects invalid route coordinates, excessive points, mixed cases and injected text', () => {
    for (const route of [
      { type: 'unknown' },
      { type: 'polyline', points: [] },
      { type: 'polyline', points: Array.from({ length: 33 }, () => ({ x: 1, y: 2 })) },
      {
        type: 'curve',
        points: [
          { x: NaN, y: 2 },
          { x: 1, y: 2 },
        ],
      },
      { type: 'curve', points: [{ x: 1, y: 2 }] },
      {
        type: 'curve',
        points: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        axis: 'x',
      },
      { type: 'orthogonal', axis: 't', position: 4 },
      { type: 'orthogonal', axis: 'x', position: Infinity },
      { type: 'polyline', points: [{ x: '0) \\input{bad}', y: 2 }] },
    ])
      expect(validLink({ ...edge, route }, nodes.length)).toBe(false);
  });
  it('keeps orthogonal segments square and anchored even after endpoint relocation', () => {
    const link: Link = { from: 0, to: 1, route: { type: 'orthogonal', axis: 'x', position: 100 } };
    let g = linkGeometry(a, b, link);
    expect(g.fromAnchor).toBe('east');
    expect(g.toAnchor).toBe('west');
    expect(g.points).toEqual([
      { x: 60, y: 60 },
      { x: 100, y: 60 },
      { x: 100, y: 80 },
      { x: 110, y: 80 },
    ]);
    const moved = { ...b, x: 240, y: 120 };
    g = linkGeometry(a, moved, link);
    expect(g.points).toEqual([
      { x: 60, y: 60 },
      { x: 100, y: 60 },
      { x: 100, y: 120 },
      { x: 210, y: 120 },
    ]);
    expect(moveRouteHandle(required(link.route), 0, { x: 130, y: 50 })).toEqual({
      type: 'orthogonal',
      axis: 'x',
      position: 130,
    });
    expect(translateRoute(required(link.route), 15, 22)).toEqual({
      type: 'orthogonal',
      axis: 'x',
      position: 115,
    });
  });
  it('creates controllable curves, moves one control and keeps labels on the curved midpoint', () => {
    const route = required(defaultRoute('curve', a, b, edge));
    expect(route.type).toBe('curve');
    const moved = moveRouteHandle(route, 0, { x: 90, y: -10 });
    expect(moved.type).toBe('curve');
    const g = linkGeometry(a, b, { ...edge, route: moved });
    expect(g.handles[0]).toEqual({ x: 90, y: -10 });
    expect(g.handles[1]).toEqual(linkGeometry(a, b, { ...edge, route }).handles[1]);
    expect(g.path).toContain(' C 90 -10');
    expect(g.labelAt.y).toBeLessThan((g.start.y + g.end.y) / 2);
  });
  it('inserts points by nearest segment, preserves ordering and translates controls with both nodes', () => {
    const route = insertWaypoint(a, b, edge, { x: 80, y: 35 });
    expect(route).toEqual({ type: 'polyline', points: [{ x: 80, y: 35 }] });
    const result = insertWaypoint(a, b, { ...edge, route }, { x: 98, y: 55 });
    expect(result).toEqual({
      type: 'polyline',
      points: [
        { x: 80, y: 35 },
        { x: 98, y: 55 },
      ],
    });
    expect(translateRoute(result, 10, -15)).toEqual({
      type: 'polyline',
      points: [
        { x: 90, y: 20 },
        { x: 108, y: 40 },
      ],
    });
  });
});
