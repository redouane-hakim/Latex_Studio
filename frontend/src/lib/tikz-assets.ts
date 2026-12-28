import { escapeTex } from './tex-escape';

export type ShapeType = 'rect' | 'circle' | 'diamond' | 'text';
export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'dash dot';
export type Direction = '->' | '<-' | '<->' | '-';
export type ArrowTip = 'default' | 'latex' | 'stealth';
export type Anchor = 'auto' | 'north' | 'east' | 'south' | 'west';
export type Shape = {
  type: ShapeType;
  x: number;
  y: number;
  text: string;
  size?: number;
  width?: number;
  height?: number;
  rounded?: boolean;
  fill?: string;
  border?: string;
  weight?: number;
  lineStyle?: LineStyle;
};
export type Link = {
  from: number;
  to: number;
  fromAnchor?: Anchor;
  toAnchor?: Anchor;
  direction?: Direction;
  weight?: number;
  lineStyle?: LineStyle;
  color?: string;
  tip?: ArrowTip;
  label?: string;
  labelSide?: 'above' | 'below';
};
export type Stroke = {
  links?: Link[];
  direction: Direction;
  weight: number;
  dashed: boolean;
};
export type DrawingModel = {
  version: 1 | 2;
  name: string;
  library: 'tikz';
  packages: string[];
  libraries?: string[];
  elements: (Shape | (Link & { type: 'arrow' }))[];
  arrows: boolean;
  stroke?: Stroke;
};

const shapeTypes: ShapeType[] = ['rect', 'circle', 'diamond', 'text'];
const directions: Direction[] = ['->', '<-', '<->', '-'];
const anchors: Anchor[] = ['auto', 'north', 'east', 'south', 'west'];
const lineStyles: LineStyle[] = ['solid', 'dashed', 'dotted', 'dash dot'];
const tips: ArrowTip[] = ['default', 'latex', 'stealth'];
const validWeight = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 20;
const validDimension = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 40000;
const validCoord = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 40000;
const validColor = (s: unknown) => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
function validText(s: unknown) {
  if (typeof s !== 'string' || s.length > 4000) return false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if ((code < 32 && ![9, 10, 13].includes(code)) || code === 127) return false;
  }
  return true;
}
function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Élément de dessin introuvable.');
  return value;
}
const allowed = <T>(value: unknown, values: T[]): value is T => values.includes(value as T);
const optional = (value: unknown, predicate: (value: unknown) => boolean) =>
  value === undefined || predicate(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function validShape(shape: unknown): shape is Shape {
  if (
    !record(shape) ||
    Object.keys(shape).some(
      (key) =>
        ![
          'type',
          'x',
          'y',
          'text',
          'size',
          'width',
          'height',
          'rounded',
          'fill',
          'border',
          'weight',
          'lineStyle',
        ].includes(key),
    )
  )
    return false;
  return (
    allowed(shape.type, shapeTypes) &&
    validCoord(shape.x) &&
    validCoord(shape.y) &&
    validText(shape.text) &&
    optional(shape.size, validDimension) &&
    optional(shape.width, validDimension) &&
    optional(shape.height, validDimension) &&
    optional(shape.rounded, (v) => typeof v === 'boolean') &&
    optional(shape.fill, (v) => v === 'none' || validColor(v)) &&
    optional(shape.border, validColor) &&
    optional(shape.weight, validWeight) &&
    optional(shape.lineStyle, (v) => allowed(v, lineStyles))
  );
}
export function connections(count: number, links?: Link[]): Link[] {
  return (
    links ?? Array.from({ length: Math.max(0, count - 1) }, (_, from) => ({ from, to: from + 1 }))
  );
}
export function validLink(link: unknown, count: number): link is Link {
  if (
    !record(link) ||
    Object.keys(link).some(
      (key) =>
        ![
          'type',
          'from',
          'to',
          'fromAnchor',
          'toAnchor',
          'direction',
          'weight',
          'lineStyle',
          'color',
          'tip',
          'label',
          'labelSide',
        ].includes(key),
    ) ||
    (link.type !== undefined && link.type !== 'arrow')
  )
    return false;
  const { from, to } = link;
  return (
    typeof from === 'number' &&
    typeof to === 'number' &&
    from !== to &&
    [from, to].every((n) => Number.isInteger(n) && n >= 0 && n < count) &&
    optional(link.fromAnchor, (v) => allowed(v, anchors)) &&
    optional(link.toAnchor, (v) => allowed(v, anchors)) &&
    optional(link.direction, (v) => allowed(v, directions)) &&
    optional(link.weight, validWeight) &&
    optional(link.lineStyle, (v) => allowed(v, lineStyles)) &&
    optional(link.color, validColor) &&
    optional(link.tip, (v) => allowed(v, tips)) &&
    optional(link.label, validText) &&
    optional(link.labelSide, (v) => v === 'above' || v === 'below')
  );
}
export function defaultStroke(): Stroke {
  return { direction: '->', weight: 0.6, dashed: false };
}
function validStroke(value: unknown, count: number): value is Stroke {
  return (
    record(value) &&
    allowed(value.direction, directions) &&
    validWeight(value.weight) &&
    typeof value.dashed === 'boolean' &&
    optional(
      value.links,
      (links) =>
        Array.isArray(links) && links.length <= 2000 && links.every((l) => validLink(l, count)),
    )
  );
}

export function shapeSize(shape: Shape): { width: number; height: number } {
  const width = shape.width ?? shape.size ?? 40;
  const height =
    shape.type === 'circle'
      ? width
      : (shape.height ?? (shape.type === 'diamond' ? width * 0.8 : width * 0.6));
  return { width, height };
}
export function anchorPoint(
  shape: Shape,
  other: { x: number; y: number },
  anchor: Anchor = 'auto',
) {
  const { width, height } = shapeSize(shape);
  const x = shape.x,
    y = shape.y,
    w = width / 2,
    h = height / 2;
  if (anchor === 'north') return { x, y: y - h };
  if (anchor === 'south') return { x, y: y + h };
  if (anchor === 'east') return { x: x + w, y };
  if (anchor === 'west') return { x: x - w, y };
  const dx = other.x - x,
    dy = other.y - y;
  if (!dx && !dy) return { x, y };
  const scale =
    shape.type === 'circle'
      ? 1 / Math.hypot(dx / w, dy / h)
      : shape.type === 'diamond'
        ? 1 / (Math.abs(dx) / w + Math.abs(dy) / h)
        : 1 / Math.max(Math.abs(dx) / w, Math.abs(dy) / h);
  return { x: x + dx * scale, y: y + dy * scale };
}
export function resolveLink(link: Link, stroke: Stroke) {
  return {
    direction: link.direction ?? stroke.direction,
    weight: link.weight ?? stroke.weight,
    lineStyle: link.lineStyle ?? (stroke.dashed ? 'dashed' : 'solid'),
    color: link.color ?? '#344661',
    tip: link.tip ?? 'default',
  } as const;
}
export function deleteShapes(shapes: Shape[], links: Link[], indices: number[]) {
  const remove = new Set(indices);
  const map = new Map<number, number>();
  const items = shapes.filter((_, i) => {
    if (remove.has(i)) return false;
    map.set(i, map.size);
    return true;
  });
  return {
    items,
    links: links
      .filter(({ from, to }) => map.has(from) && map.has(to))
      .map((link) => ({
        ...link,
        from: required(map.get(link.from)),
        to: required(map.get(link.to)),
      })),
  };
}
export function alignShapes(
  shapes: Shape[],
  selected: number[],
  mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distribute-x' | 'distribute-y',
): Shape[] {
  const indices = [...new Set(selected)].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < shapes.length,
  );
  if (indices.length < 2) return shapes;
  const result = shapes.map((s) => ({ ...s }));
  const bounds = indices.map((i) => ({
    i,
    x: required(shapes[i]).x,
    y: required(shapes[i]).y,
    ...shapeSize(required(shapes[i])),
  }));
  if (mode === 'distribute-x' || mode === 'distribute-y') {
    if (indices.length < 3) return shapes;
    const axis = mode === 'distribute-x' ? 'x' : 'y';
    const size = axis === 'x' ? 'width' : 'height';
    bounds.sort((a, b) => a[axis] - b[axis]);
    const first = required(bounds[0]),
      last = required(bounds[bounds.length - 1]);
    const left = first[axis] - first[size] / 2;
    const right = last[axis] + last[size] / 2;
    const gap =
      (right - left - bounds.reduce((sum, item) => sum + item[size], 0)) / (bounds.length - 1);
    let next = left;
    for (const item of bounds) {
      required(result[item.i])[axis] = next + item[size] / 2;
      next += item[size] + gap;
    }
    return result;
  }
  const left = Math.min(...bounds.map((b) => b.x - b.width / 2));
  const right = Math.max(...bounds.map((b) => b.x + b.width / 2));
  const top = Math.min(...bounds.map((b) => b.y - b.height / 2));
  const bottom = Math.max(...bounds.map((b) => b.y + b.height / 2));
  // Align to the first selected center, or bounding edges, leaving unselected nodes untouched.
  for (const b of bounds) {
    const n = required(result[b.i]);
    if (mode === 'left') n.x = left + b.width / 2;
    if (mode === 'center') n.x = required(bounds[0]).x;
    if (mode === 'right') n.x = right - b.width / 2;
    if (mode === 'top') n.y = top + b.height / 2;
    if (mode === 'middle') n.y = required(bounds[0]).y;
    if (mode === 'bottom') n.y = bottom - b.height / 2;
  }
  return result;
}

const newShape = (shape: Shape) =>
  shape.type === 'diamond' ||
  shape.type === 'text' ||
  ['width', 'height', 'rounded', 'fill', 'border', 'weight', 'lineStyle'].some((k) => k in shape);
const newLink = (link: Link) =>
  [
    'fromAnchor',
    'toAnchor',
    'direction',
    'weight',
    'lineStyle',
    'color',
    'tip',
    'label',
    'labelSide',
  ].some((k) => k in link);
function onlyShape(shape: Shape): Shape {
  const { type, x, y, text, size, width, height, rounded, fill, border, weight, lineStyle } = shape;
  return {
    type,
    x,
    y,
    text,
    ...(size !== undefined && { size }),
    ...(width !== undefined && { width }),
    ...(height !== undefined && { height }),
    ...(rounded !== undefined && { rounded }),
    ...(fill !== undefined && { fill }),
    ...(border !== undefined && { border }),
    ...(weight !== undefined && { weight }),
    ...(lineStyle !== undefined && { lineStyle }),
  };
}
function onlyLink(link: Link): Link {
  const {
    from,
    to,
    fromAnchor,
    toAnchor,
    direction,
    weight,
    lineStyle,
    color,
    tip,
    label,
    labelSide,
  } = link;
  return {
    from,
    to,
    ...(fromAnchor !== undefined && { fromAnchor }),
    ...(toAnchor !== undefined && { toAnchor }),
    ...(direction !== undefined && { direction }),
    ...(weight !== undefined && { weight }),
    ...(lineStyle !== undefined && { lineStyle }),
    ...(color !== undefined && { color }),
    ...(tip !== undefined && { tip }),
    ...(label !== undefined && { label }),
    ...(labelSide !== undefined && { labelSide }),
  };
}
const escapeLabel = (text: string) =>
  escapeTex(text.replace(/\r\n?/g, '\n')).replace(/\n/g, '\\\\');

export function drawing(name: string, elements: Shape[], arrows: boolean, stroke?: Stroke) {
  if (!elements.length) throw Error('Placez une forme sur le dessin.');
  if (elements.length > 500 || !elements.every(validShape))
    throw Error('Forme ou dimensions invalides.');
  if (stroke && !validStroke(stroke, elements.length)) throw Error('Trait ou liaison invalide.');
  const links = arrows ? connections(elements.length, stroke?.links) : [];
  if (links.length > 2000 || !links.every((link) => validLink(link, elements.length)))
    throw Error('Liaison invalide.');
  const advances = elements.some(newShape) || links.some(newLink) || stroke?.links?.some(newLink);
  const libraries = new Set<string>();
  const colors = new Map<string, string>();
  const colorName = (hex: string) => {
    const key = hex.slice(1).toUpperCase();
    const name = 'lxt' + key;
    colors.set(key, name);
    return name;
  };
  const nodes = elements.map((e, i) => {
    const options: string[] = [];
    if (!newShape(e)) {
      options.push('draw', e.type === 'rect' ? 'rectangle' : 'circle');
      if (e.size)
        options.push(
          'minimum width=' + e.size / 40 + 'cm',
          'minimum height=' + (e.type === 'circle' ? e.size : e.size * 0.6) / 40 + 'cm',
        );
    } else {
      if (e.type !== 'text') options.push('draw');
      if (e.type === 'diamond') libraries.add('shapes.geometric');
      options.push(e.type === 'rect' || e.type === 'text' ? 'rectangle' : e.type);
      const { width, height } = shapeSize(e);
      options.push(`minimum width=${width / 40}cm`, `minimum height=${height / 40}cm`);
      if (e.rounded && e.type === 'rect') options.push('rounded corners=2pt');
      if (e.type !== 'text' && e.border) options.push('draw=' + colorName(e.border));
      if (e.type !== 'text' && e.fill && e.fill !== 'none')
        options.push('fill=' + colorName(e.fill));
      if (e.weight && e.type !== 'text') options.push('line width=' + e.weight + 'pt');
      if (e.lineStyle && e.lineStyle !== 'solid' && e.type !== 'text') options.push(e.lineStyle);
      options.push('align=center');
    }
    if (!newShape(e) && /[\r\n]/.test(e.text)) options.push('align=center');
    return `\\node[${options.join(',')}] (n${i}) at (${e.x / 40},${-e.y / 40}) {${escapeLabel(e.text)}};`;
  });
  const oldStyle = stroke
    ? stroke.direction + ',line width=' + stroke.weight + 'pt' + (stroke.dashed ? ',dashed' : '')
    : '->';
  const nodeAnchor = (i: number, anchor?: Anchor) =>
    `(n${i}${anchor && anchor !== 'auto' ? '.' + anchor : ''})`;
  const edges = links.map((edge) => {
    if (!newLink(edge)) return `\\draw[${oldStyle}] (n${edge.from}) -- (n${edge.to});`;
    const style = resolveLink(edge, stroke ?? defaultStroke());
    let direction: string = style.direction;
    if (style.tip !== 'default' && direction !== '-') {
      const tip = style.tip === 'latex' ? 'Latex' : 'Stealth';
      libraries.add('arrows.meta');
      direction = `${direction.includes('<') ? `{${tip}}` : ''}-${direction.includes('>') ? `{${tip}}` : ''}`;
    }
    const options = [direction, 'line width=' + style.weight + 'pt'];
    if (style.lineStyle !== 'solid') options.push(style.lineStyle);
    if (edge.color) options.push('draw=' + colorName(edge.color));
    const label = edge.label
      ? ` node[midway,${edge.labelSide ?? 'above'},align=center] {${escapeLabel(edge.label)}}`
      : '';
    return `\\draw[${options.join(',')}] ${nodeAnchor(edge.from, edge.fromAnchor)} --${label} ${nodeAnchor(edge.to, edge.toAnchor)};`;
  });
  const packages = ['tikz'];
  const libs = [...libraries];
  const cleanStroke = stroke
    ? {
        direction: stroke.direction,
        weight: stroke.weight,
        dashed: stroke.dashed,
        ...(stroke.links !== undefined && { links: stroke.links.map(onlyLink) }),
      }
    : undefined;
  const model: DrawingModel = {
    version: advances ? 2 : 1,
    name,
    library: 'tikz',
    packages,
    ...(libs.length && { libraries: libs }),
    elements: [
      ...elements.map(onlyShape),
      ...links.map((edge) => ({ ...onlyLink(edge), type: 'arrow' as const })),
    ],
    arrows,
    ...(cleanStroke && { stroke: cleanStroke }),
  };
  return {
    model,
    packages,
    libraries: libs,
    tex: [
      '\\begin{tikzpicture}',
      ...Array.from(colors, ([key, value]) => `\\definecolor{${value}}{HTML}{${key}}`),
      ...nodes,
      ...edges,
      '\\end{tikzpicture}',
    ].join('\n'),
  };
}

export function loadDrawing(value: unknown): { items: Shape[]; arrows: boolean; stroke: Stroke } {
  if (
    !record(value) ||
    ![1, 2].includes(value.version as number) ||
    value.library !== 'tikz' ||
    !Array.isArray(value.elements) ||
    value.elements.length > 2500
  )
    throw Error('Modèle de dessin non pris en charge.');
  const nodes = value.elements.filter((e) => record(e) && e.type !== 'arrow');
  const edges = value.elements.filter((e) => record(e) && e.type === 'arrow');
  if (
    nodes.length + edges.length !== value.elements.length ||
    nodes.length > 500 ||
    edges.length > 2000 ||
    !nodes.every(validShape) ||
    !edges.every((edge) => validLink(edge, nodes.length))
  )
    throw Error('Forme ou liaison invalide.');
  if (value.arrows !== undefined && typeof value.arrows !== 'boolean')
    throw Error('Liaison invalide.');
  if (value.stroke !== undefined && !validStroke(value.stroke, nodes.length))
    throw Error('Trait invalide.');
  const style = (value.stroke as Stroke | undefined) ?? defaultStroke();
  const arrows = (value.arrows as boolean | undefined) ?? edges.length > 0;
  const explicitEdges = edges.map((edge) => onlyLink(edge as Link));
  if (
    arrows &&
    style.links !== undefined &&
    JSON.stringify(style.links.map(onlyLink)) !== JSON.stringify(explicitEdges)
  )
    throw Error('Le modèle contient des liaisons contradictoires.');
  if (!arrows && explicitEdges.length)
    throw Error('Le modèle contient des liaisons désactivées incohérentes.');
  const auto =
    edges.length === Math.max(0, nodes.length - 1) &&
    explicitEdges.every((link, i) => link.from === i && link.to === i + 1 && !newLink(link));
  const links = arrows
    ? !auto || style.links !== undefined
      ? explicitEdges
      : undefined
    : style.links?.map(onlyLink);
  return {
    items: nodes.map(onlyShape),
    arrows,
    stroke: {
      direction: style.direction,
      weight: style.weight,
      dashed: style.dashed,
      ...(links !== undefined && { links }),
    },
  };
}
