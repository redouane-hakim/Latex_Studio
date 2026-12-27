// Shared workshop glue: generate a standalone preview and add exact dependencies once.
export type DependencySet = { packages: string[]; libraries?: string[] };
const valid = (values: string[]) => [...new Set(values)].filter((v) => /^[A-Za-z0-9_.-]+$/.test(v));
function parsed(text: string, regexp: RegExp) {
  return new Set(
    [...text.matchAll(regexp)].flatMap((m) => (m[1] ?? '').split(',').map((x) => x.trim())),
  );
}
const clean = (text: string) => text.replace(/(^|[^\\])((?:\\\\)*)%[^\n]*/gm, '$1$2');
export function dependencyLines(text: string, deps: DependencySet) {
  const source = clean(text);
  const existing = parsed(
    source,
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^}]+)\}/g,
  );
  const libs = parsed(source, /\\usetikzlibrary\s*\{([^}]+)\}/g);
  return [
    ...valid(deps.packages)
      .filter((x) => !existing.has(x))
      .map((x) => '\\usepackage{' + x + '}'),
    ...valid(deps.libraries ?? [])
      .filter((x) => !libs.has(x))
      .map((x) => '\\usetikzlibrary{' + x + '}'),
  ];
}
export function addDependencies(text: string, deps: DependencySet) {
  const additions = dependencyLines(text, deps);
  if (!additions.length) return text;
  const boundary = /^[ \t]*\\begin\s*\{document\}/m.exec(text);
  if (!boundary)
    throw Error(
      'Le document maître ne contient pas de \\begin{document}. Ajoutez les paquets dans son préambule.',
    );
  return text.slice(0, boundary.index) + additions.join('\n') + '\n' + text.slice(boundary.index);
}
export function previewDocument(tex: string, deps: DependencySet) {
  return [
    '\\documentclass{article}',
    ...dependencyLines('', deps),
    '\\pagestyle{empty}',
    '\\begin{document}',
    '\\centering',
    tex,
    '\\end{document}',
    '',
  ].join('\n');
}
export function insertReference(text: string, file: string, from: number, to: number) {
  const reference = '\\input{' + file + '}';
  const escaped = file.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\\.tex$/i, '(?:\\.tex)?');
  if (
    new RegExp('\\\\(?:input|include)\\s*\\{\\s*(?:\\./)?' + escaped + '\\s*\\}').test(clean(text))
  )
    return text;
  const start = /^[ \t]*\\begin\s*\{document\}/m.exec(text);
  const end = /^[ \t]*\\end\s*\{document\}/m.exec(text);
  if (start && end && (from < start.index + start[0].length || to > end.index))
    return text.slice(0, end.index) + '\n' + reference + '\n' + text.slice(end.index);
  return text.slice(0, from) + reference + text.slice(to);
}
