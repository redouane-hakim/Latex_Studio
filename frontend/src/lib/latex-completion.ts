// A small, local lexical completion engine; no model, network or document history.
const MAX_HISTORY = 256;
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SOURCE = 256 * 1024;
const MAX_FILES = 64;
const MAX_TOTAL = 1024 * 1024;
export type Usage = { command: string; count: number; last: number };
export type History = Usage[];

export function normalizeHistory(raw: unknown): History {
  if (!Array.isArray(raw)) return [];
  const unique = new Map<string, Usage>();
  for (const item of raw.slice(0, 1024)) {
    if (
      !item ||
      !/^[A-Za-z@]{1,80}$/.test(item.command) ||
      !Number.isFinite(item.count) ||
      !Number.isFinite(item.last) ||
      item.count <= 0 ||
      item.last < 0
    )
      continue;
    unique.set(item.command, {
      command: item.command,
      count: Math.min(10000, Math.floor(item.count)),
      last: Math.min(Date.now(), item.last),
    });
  }
  return [...unique.values()].sort((a, b) => b.last - a.last).slice(0, MAX_HISTORY);
}
export function remember(history: History, command: string, now = Date.now()): History {
  if (!/^[A-Za-z@]{1,80}$/.test(command)) return history;
  const previous = history.find((x) => x.command === command);
  return [
    { command, count: Math.min(10000, (previous?.count ?? 0) + 1), last: now },
    ...history.filter((x) => x.command !== command),
  ].slice(0, MAX_HISTORY);
}

// Labels are lexical hints, not snippets or package installation instructions.
const groups: Record<string, string> = {
  structure:
    'documentclass usepackage RequirePackage begin end title author date maketitle part chapter section subsection subsubsection paragraph subparagraph appendix tableofcontents listoffigures listoftables newpage clearpage pagestyle thispagestyle',
  text: 'textbf textit texttt textsc textsf textrm emph underline footnote marginpar small large Large LARGE huge Huge tiny scriptsize normalsize centering flushleft flushright raggedright noindent indent hspace vspace hfill vfill linebreak newline par verb quote item',
  math: 'frac dfrac tfrac sqrt sum prod int iint iiint oint lim sin cos tan log ln exp min max argmin argmax det gcd mod pmod left right middle overline bar hat widehat tilde widetilde vec dot ddot partial nabla mathbf mathrm mathit mathcal mathbb mathsf text operatorname cases binom substack displaystyle alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega in notin subset subseteq supset supseteq cup cap emptyset forall exists neg land lor implies iff times cdot div pm mp leq geq neq approx equiv sim propto infty to mapsto rightarrow leftarrow Leftrightarrow Rightarrow Leftarrow quad qquad',
  figure:
    'includegraphics graphicspath caption captionof label ref pageref autoref subcaption subfloat rotatebox resizebox',
  table:
    'hline cline multicolumn multirow toprule midrule bottomrule cmidrule tabularnewline arraystretch newcolumntype rowcolor cellcolor',
  tikz: 'tikz tikzset usetikzlibrary draw path fill filldraw node coordinate foreach pgfplotsset addplot',
  citation:
    'cite citep citet parencite textcite nocite bibliography bibliographystyle addbibresource printbibliography',
  package:
    'input include includeonly import subimport inputfrom includefrom newcommand renewcommand providecommand DeclareRobustCommand NewDocumentCommand RenewDocumentCommand ProvideDocumentCommand DeclareDocumentCommand def gdef edef xdef let newenvironment renewenvironment newlength setlength addtolength newcounter setcounter addtocounter newtheorem definecolor color textcolor href url hyperref hypersetup',
};
const catalog = new Map<string, string>();
for (const [group, commands] of Object.entries(groups))
  for (const command of commands.split(' ')) catalog.set(command, group);

export function uncomment(text: string) {
  return text.replace(/(^|[^\\])((?:\\\\)*)%[^\n]*/gm, '$1$2');
}

function safePath(name: string) {
  return (
    name.length <= 260 &&
    !/[\\:{}%#\u0000-\u001f]/.test(name) &&
    !name
      .split('/')
      .some(
        (p) =>
          !p ||
          p.startsWith('.') ||
          /^(?:node_modules|target|build|dist|__pycache__|cache-tex)$/i.test(p),
      )
  );
}
const isMacroSource = (name: string) => safePath(name) && /\.(?:tex|sty|cls|tikz)$/i.test(name);

export type Declaration = { command: string; file: string };
export function declarations(text: string, file: string): Declaration[] {
  const cleaned = uncomment(text.slice(0, MAX_SOURCE)).replace(
    /\\begin\{(verbatim\*?|Verbatim|lstlisting|minted)\}[\s\S]*?(?:\\end\{\1\}|$)/g,
    '',
  );
  const patterns = [
    /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)DocumentCommand)\*?\s*(?:\{\s*)?\\([A-Za-z@]+)\b/g,
    /\\(?:[gex]?def|let)\s*\\([A-Za-z@]+)\b/g,
  ];
  return patterns
    .flatMap((pattern) =>
      [...cleaned.matchAll(pattern)].map((m) => ({
        command: m[1]!,
        file,
      })),
    )
    .filter((d) => d.command.length <= 80);
}
function imports(text: string, name: string, files: Set<string>) {
  const result: string[] = [];
  const cleaned = uncomment(text);
  const add = (raw: string, suffixes: string[]) => {
    raw = raw.trim().replace(/^\.\//, '');
    if (!safePath(raw)) return;
    const relative = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) + raw : raw;
    for (const base of [raw, relative]) {
      for (const suffix of suffixes) {
        const candidate = base + suffix;
        if (files.has(candidate)) {
          result.push(candidate);
          return;
        }
      }
    }
  };
  for (const m of cleaned.matchAll(
    /\\(input|include|usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g,
  )) {
    const suffix = /package/i.test(m[1]!) ? '.sty' : /class/i.test(m[1]!) ? '.cls' : '.tex';
    for (const raw of m[2]!.split(',')) add(raw, ['', suffix]);
  }
  for (const m of cleaned.matchAll(
    /\\(?:import|subimport|inputfrom|includefrom)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
  ))
    add(m[1]!.replace(/\/$/, '') + '/' + m[2]!, ['', '.tex']);
  return result;
}

// Only local project files reachable from the selected master/current document.
// The loader is provided by the existing project-authorized transport.
export async function projectDeclarations(
  main: string,
  active: string,
  text: string,
  names: string[],
  load: (name: string) => Promise<string>,
): Promise<Declaration[]> {
  const files = new Set(names.filter(isMacroSource));
  const visited = new Set<string>();
  const queue = [active, main].filter((name) => files.has(name) || name === active);
  const result: Declaration[] = [];
  let total = 0;
  while (queue.length && visited.size < MAX_FILES && total < MAX_TOTAL) {
    const name = queue.shift()!;
    if (visited.has(name) || !isMacroSource(name)) continue;
    visited.add(name);
    let source: string;
    try {
      source = name === active ? text : await load(name);
    } catch {
      continue;
    }
    source = source.slice(0, Math.min(MAX_SOURCE, MAX_TOTAL - total));
    total += source.length;
    result.push(...declarations(source, name));
    queue.push(...imports(source, name, files));
  }
  return result;
}

export type Suggestion = { label: string; detail?: string; score: number };
export type Match = { from: number; to: number; options: Suggestion[]; kind: 'command' | 'path' };
export function suggestions(opts: {
  before: string;
  after: string;
  explicit: boolean;
  file: string;
  names: string[];
  custom: Declaration[];
  history: History;
  now?: number;
}): Match | null {
  const { before, after, names, file } = opts;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  // Do not suggest in comments, including escaped percent signs.
  if (uncomment(line) !== line) return null;
  const cleaned = uncomment(before);
  const environment = [
    ...cleaned.matchAll(/\\(begin|end)\{(verbatim\*?|Verbatim|lstlisting|minted)\}/g),
  ].at(-1);
  if (
    environment?.[1] === 'begin' ||
    (/\\verb\*?([^\w\s])[^\n]*$/.test(line) && !/\\verb\*?([^\w\s]).*?\1/.test(line))
  )
    return null;
  const path =
    /\\(includegraphics|input|include|bibliography|addbibresource|lstinputlisting|verbatiminput)\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)$/.exec(
      line,
    );
  if (path) {
    const prefix = path[2]!,
      command = path[1]!;
    const dot = prefix.startsWith('./') ? './' : '';
    const relativePrefix = prefix.slice(dot.length);
    if (relativePrefix && !safePath(relativePrefix.replace(/\/$/, ''))) return null;
    const extension =
      command === 'includegraphics'
        ? /\.(?:png|jpe?g|pdf|eps|svg)$/i
        : command === 'bibliography' || command === 'addbibresource'
          ? /\.bib$/i
          : /^(?:input|include)$/.test(command)
            ? /\.(?:tex|tikz)$/i
            : /\.(?:tex|sty|cls|tikz|bib)$/i;
    const graphicDirs =
      command === 'includegraphics'
        ? [...cleaned.matchAll(/\\graphicspath\s*\{((?:\s*\{[^{}]+\}\s*)+)\}/g)]
            .flatMap((m) =>
              [...m[1]!.matchAll(/\{([^{}]+)\}/g)].map(
                (x) => x[1]!.replace(/^\.\//, '').replace(/\/$/, '') + '/',
              ),
            )
            .filter((d) => safePath(d.slice(0, -1)))
        : [];
    const options = [
      ...new Set(
        names
          .filter((n) => n !== file && safePath(n) && extension.test(n))
          .flatMap((n) => [
            n,
            ...graphicDirs.filter((d) => n.startsWith(d)).map((d) => n.slice(d.length)),
          ]),
      ),
    ]
      .map((name) =>
        command === 'include'
          ? name.replace(/\.tex$/i, '')
          : command === 'bibliography'
            ? name.replace(/\.bib$/i, '')
            : name,
      )
      .filter((name) => name.toLowerCase().startsWith(relativePrefix.toLowerCase()))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 40)
      .map((label) => ({ label: dot + label, score: 0 }));
    const tail = after.match(/^[^{}\n]*/)?.[0] ?? '';
    return {
      kind: 'path',
      from: before.length - prefix.length,
      to: before.length + tail.length,
      options,
    };
  }
  const command = /\\([A-Za-z@]*)$/.exec(line);
  if (!command || /\\\\[A-Za-z@]*$/.test(line)) return null;
  const prefix = command[1]!;
  // Compare lexical context by nearby LaTeX control words and environment.
  const context = before.slice(-1400);
  const nearby = new Map<string, number>();
  for (const m of context.matchAll(/\\([A-Za-z@]+)/g)) {
    const group = catalog.get(m[1]!);
    if (group) nearby.set(group, (nearby.get(group) ?? 0) + 1);
  }
  const environmentOpen = (names: string) => {
    const matches = [
      ...context.matchAll(new RegExp('\\\\(begin|end)\\{(?:' + names + ')\\*?\\}', 'g')),
    ];
    return matches.at(-1)?.[1] === 'begin';
  };
  const math =
    environmentOpen('equation|align|gather|math|displaymath|split') ||
    (context.match(/(?<!\\)\$/g)?.length ?? 0) % 2 === 1;
  const tikz = environmentOpen('tikzpicture');
  const table = environmentOpen('tabular|array|longtable');
  const maximum = Math.max(1, ...nearby.values());
  const now = opts.now ?? Date.now();
  const usage = new Map(opts.history.map((u) => [u.command, u]));
  const custom = new Map(opts.custom.map((d) => [d.command, d.file]));
  const options = [...new Set([...catalog.keys(), ...custom.keys()])]
    .filter((label) => label.toLowerCase().startsWith(prefix.toLowerCase()))
    .map((label) => {
      const group = catalog.get(label) ?? '';
      const u = usage.get(label);
      const lexical =
        2 * ((nearby.get(group) ?? 0) / maximum) +
        ((math && group === 'math') || (tikz && group === 'tikz') || (table && group === 'table')
          ? 3
          : 0);
      const learned = u
        ? Math.log1p(u.count) + 2 * Math.exp(-Math.max(0, now - u.last) / HALF_LIFE_MS)
        : 0;
      return {
        label,
        detail: custom.get(label) ?? group,
        score: lexical + learned + (custom.has(label) ? 1 : 0) + (label.startsWith(prefix) ? 1 : 0),
      };
    })
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, 40);
  return {
    kind: 'command',
    from: before.length - prefix.length,
    to: before.length + (after.match(/^[A-Za-z@]*/)?.[0].length ?? 0),
    options,
  };
}
