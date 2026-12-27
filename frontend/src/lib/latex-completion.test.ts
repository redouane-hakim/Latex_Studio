import { describe, expect, it } from 'vitest';
import {
  declarations,
  normalizeHistory,
  remember,
  projectDeclarations,
  suggestions,
} from './latex-completion';
const complete = (before: string, options: Partial<Parameters<typeof suggestions>[0]> = {}) =>
  suggestions({
    before,
    after: '',
    explicit: false,
    file: 'main.tex',
    names: [],
    custom: [],
    history: [],
    ...options,
  });
describe('lexical LaTeX completion', () => {
  it('offers commands after lone slash, replaces only control word or suffix', () => {
    expect(complete('\\')?.options.length).toBeGreaterThan(0);
    const r = complete('text \\sec', { after: 'tion{Title}' })!;
    expect(r.options[0]?.label).toBe('section');
    expect(r.from).toBe(6);
    expect(r.to).toBe(13);
  });
  it('does not offer in comments, escaped slash or verbatim', () => {
    expect(complete('% \\sec')).toBeNull();
    expect(complete('\\\\sec')).toBeNull();
    expect(complete('\\begin{verbatim}\n\\sec')).toBeNull();
    expect(complete('\\verb|\\sec')).toBeNull();
    expect(complete('\\% \\sec')).not.toBeNull();
  });
  it('ranks frequent and recent usage and does not suggest unknown historical macros', () => {
    const now = Date.now();
    let history = remember([], 'subsection', now);
    history = remember(history, 'subsection', now);
    history = remember(history, 'secretMacro', now);
    expect(complete('\\s', { history, now })?.options[0]?.label).toBe('subsection');
    expect(complete('\\secret', { history })?.options).toEqual([]);
    expect(
      complete('\\s', { history: normalizeHistory(JSON.parse(JSON.stringify(history))), now })
        ?.options[0]?.label,
    ).toBe('subsection');
    expect(normalizeHistory([{ command: '../bad', count: 10, last: now }])).toEqual([]);
    expect(
      normalizeHistory(
        Array.from({ length: 400 }, (_, i) => ({
          command:
            'a' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)),
          count: 1,
          last: now,
        })),
      ),
    ).toHaveLength(256);
  });
  it('ranks lexical context', () => {
    expect(complete('\\begin{equation}\n\\sum \\frac \\s')?.options[0]?.detail).toBe('math');
    expect(complete('\\begin{tikzpicture}\n\\draw \\')?.options[0]?.detail).toBe('tikz');
  });
  it('uses only compatible safe paths and preserves existing right brace', () => {
    const names = [
      'figures/plot.png',
      'TikZ/diagram.tex',
      'Tableau/results.tex',
      'TikZ/diagram.tikz.json',
      '../secret.png',
      '.git/secret.png',
      'build/hidden.pdf',
      'main.tex',
    ];
    expect(
      complete('\\includegraphics[width=.5\\textwidth]{fig', {
        names,
        after: 'ures/plot.png}',
      })?.options.map((o) => o.label),
    ).toEqual(['figures/plot.png']);
    expect(complete('\\input{', { names })?.options.map((o) => o.label)).toEqual([
      'Tableau/results.tex',
      'TikZ/diagram.tex',
    ]);
    expect(complete('\\include{Tik', { names })?.options[0]?.label).toBe('TikZ/diagram');
    expect(complete('\\includegraphics{../', { names })).toBeNull();
    expect(complete('\\includegraphics{./fig', { names })?.options[0]?.label).toBe(
      './figures/plot.png',
    );
    expect(
      complete('\\graphicspath{{figures/}}\n\\includegraphics{pl', { names })?.options[0]?.label,
    ).toBe('plot.png');
  });
  it('discovers ordinary, xparse, TeX definitions, ignoring commented macros', () => {
    const src =
      '\\newcommand{\\mine}[1]{#1}\n\\renewcommand\\mineagain{} % \\newcommand\\ghost{}\n\\def\\mydef{}\n\\DeclareRobustCommand{\\robust}{}\n\\NewDocumentCommand\\xparse{m}{}';
    expect(
      declarations(src, 'a.tex')
        .map((d) => d.command)
        .sort(),
    ).toEqual(['mine', 'mineagain', 'mydef', 'robust', 'xparse']);
  });
  it('traverses recursive local imports, local packages and active unsaved buffer without leakage', async () => {
    const sources: Record<string, string> = {
      'main.tex': '\\input{parts/defs}\\usepackage{mystyle}',
      'parts/defs.tex': '\\input{deep}\\newcommand\\imported{}',
      'parts/deep.tex': '\\input{main}\\def\\deep{}',
      'mystyle.sty': '\\providecommand\\localstyle{}',
      'unrelated.tex': '\\newcommand\\otherProject{}',
    };
    const loaded: string[] = [];
    const custom = await projectDeclarations(
      'main.tex',
      'editing.tex',
      '\\newcommand\\unsaved{}\\input{../outside}',
      [...Object.keys(sources), 'editing.tex'],
      async (name) => {
        loaded.push(name);
        return sources[name]!;
      },
    );
    expect(custom.map((d) => d.command)).toEqual(
      expect.arrayContaining(['unsaved', 'imported', 'deep', 'localstyle']),
    );
    expect(loaded).not.toContain('unrelated.tex');
    expect(loaded).not.toContain('../outside');
    expect(complete('\\un', { custom })?.options.map((o) => o.label)).toContain('unsaved');
  });
});
