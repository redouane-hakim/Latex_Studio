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
export function table(name: string, text: string) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(';').map((content) => ({ content: content.trim() })));
  const width = rows[0]?.length ?? 0;
  if (!text.trim() || rows.some((row) => row.length !== width))
    throw Error('Vérifiez le nombre de colonnes de chaque ligne.');
  return {
    model: { version: 1, name, environment: 'tabular', rows },
    tex: [
      '\\begin{tabular}{' + 'l'.repeat(width) + '}',
      ...rows.map((row) => row.map((cell) => escapeTex(cell.content)).join(' & ') + ' \\\\'),
      '\\end{tabular}',
    ].join('\n'),
  };
}
export type Shape = { type: 'rect' | 'circle'; x: number; y: number; text: string };
export function drawing(name: string, elements: Shape[], arrows: boolean) {
  if (!elements.length) throw Error('Placez une forme sur le dessin.');
  const nodes = elements.map(
    (e, i) =>
      '\\node[draw,' +
      (e.type === 'rect' ? 'rectangle' : 'circle') +
      '] (n' +
      i +
      ') at (' +
      e.x / 40 +
      ',' +
      -e.y / 40 +
      ') {' +
      escapeTex(e.text) +
      '};',
  );
  const edges = arrows
    ? elements.slice(1).map((_, i) => ({ type: 'arrow' as const, from: i, to: i + 1 }))
    : [];
  return {
    model: {
      version: 1,
      name,
      library: 'tikz',
      packages: ['tikz'],
      elements: [...elements, ...edges],
    },
    tex: [
      '\\begin{tikzpicture}',
      ...nodes,
      ...edges.map((e) => '\\draw[->] (n' + e.from + ') -- (n' + e.to + ');'),
      '\\end{tikzpicture}',
    ].join('\n'),
  };
}
