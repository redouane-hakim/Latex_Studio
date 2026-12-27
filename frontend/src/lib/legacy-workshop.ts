const replacements: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
};
export function escapeTex(value: string) {
  return value.replace(/[\\&%$#_{}~^]/g, (c) => replacements[c] ?? c);
}
export type Cell = { content: string; bold?: boolean; italic?: boolean };
export type Format = {
  align: ('l' | 'c' | 'r')[];
  borders: 'none' | 'grid' | 'rows';
  header: boolean;
};
export function defaults(): Format {
  return { align: [], borders: 'none', header: false };
}
export function table(name: string, text: string | Cell[][], format = defaults()) {
  const rows =
    typeof text === 'string'
      ? text
          .trim()
          .split(/\r?\n/)
          .map((line) => line.split(';').map((content) => ({ content: content.trim() }) as Cell))
      : text;
  const width = rows[0]?.length ?? 0;
  if (
    !width ||
    (typeof text === 'string' && !text.trim()) ||
    rows.some((row) => row.length !== width)
  )
    throw Error('Vérifiez le nombre de colonnes de chaque ligne.');
  const grid = format.borders === 'grid';
  const cols = (rows[0] ?? [])
    .map((_, i) => (['l', 'r', 'c'].includes(format.align[i] ?? '') ? format.align[i] : 'l'))
    .join(grid ? '|' : '');
  const line = format.borders === 'none' ? '' : '\\hline';
  return {
    model: { version: 1, name, environment: 'tabular', rows, format },
    tex: [
      '\\begin{tabular}{' + (grid ? '|' + cols + '|' : cols) + '}',
      line,
      ...rows.map(
        (row, i) =>
          row
            .map((cell) => {
              let s = escapeTex(cell.content);
              if (cell.italic) s = '\\textit{' + s + '}';
              if (cell.bold || (format.header && i === 0)) s = '\\textbf{' + s + '}';
              return s;
            })
            .join(' & ') +
          ' \\\\' +
          (line || (format.header && i === 0 ? '\\hline' : '')),
      ),
      '\\end{tabular}',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
export type Shape = { type: 'rect' | 'circle'; x: number; y: number; text: string; size?: number };
export type Link = { from: number; to: number };
export function connections(count: number, links?: Link[]): Link[] {
  return (
    links ?? Array.from({ length: Math.max(0, count - 1) }, (_, from) => ({ from, to: from + 1 }))
  );
}
export function validLink(link: Link, count: number) {
  return (
    link.from !== link.to &&
    [link.from, link.to].every((n) => Number.isInteger(n) && n >= 0 && n < count)
  );
}
export type Stroke = {
  links?: Link[];
  direction: '->' | '<-' | '<->' | '-';
  weight: number;
  dashed: boolean;
};
export function defaultStroke(): Stroke {
  return { direction: '->', weight: 0.6, dashed: false };
}
export function drawing(name: string, elements: Shape[], arrows: boolean, stroke?: Stroke) {
  if (!elements.length) throw Error('Placez une forme sur le dessin.');
  if (
    stroke &&
    (!['->', '<-', '<->', '-'].includes(stroke.direction) ||
      !Number.isFinite(stroke.weight) ||
      stroke.weight <= 0)
  )
    throw Error('Trait invalide.');
  const nodes = elements.map((e, i) => {
    if (
      !Number.isFinite(e.x) ||
      !Number.isFinite(e.y) ||
      (e.size !== undefined && (!Number.isFinite(e.size) || e.size <= 0))
    )
      throw Error('Dimensions invalides.');
    const size = e.size
      ? ',minimum width=' +
        e.size / 40 +
        'cm,minimum height=' +
        (e.type === 'circle' ? e.size : e.size * 0.6) / 40 +
        'cm'
      : '';
    return (
      '\\node[draw,' +
      (e.type === 'rect' ? 'rectangle' : 'circle') +
      size +
      '] (n' +
      i +
      ') at (' +
      e.x / 40 +
      ',' +
      -e.y / 40 +
      ') {' +
      escapeTex(e.text) +
      '};'
    );
  });
  const edges = arrows
    ? connections(elements.length, stroke?.links).map((link) => {
        if (!validLink(link, elements.length)) throw Error('Liaison invalide.');
        return { type: 'arrow' as const, from: link.from, to: link.to };
      })
    : [];
  const style = stroke
    ? stroke.direction + ',line width=' + stroke.weight + 'pt' + (stroke.dashed ? ',dashed' : '')
    : '->';
  return {
    model: {
      version: 1,
      name,
      library: 'tikz',
      packages: ['tikz'],
      elements: [...elements, ...edges],
      arrows,
      ...(stroke ? { stroke } : {}),
    },
    tex: [
      '\\begin{tikzpicture}',
      ...nodes,
      ...edges.map((e) => '\\draw[' + style + '] (n' + e.from + ') -- (n' + e.to + ');'),
      '\\end{tikzpicture}',
    ].join('\n'),
  };
}
