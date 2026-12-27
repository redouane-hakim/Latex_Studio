import { describe, expect, it } from 'vitest';
import {
  changeAxis,
  copyTable,
  defaults,
  detectDelimiter,
  expandedRange,
  loadTable,
  mergeCells,
  mergeWouldLose,
  ownerMap,
  parseDelimited,
  pasteCells,
  range,
  splitCells,
  table,
  type Cell,
  type TableState,
} from './table-assets';

const data = (values: string[][]): Cell[][] =>
  values.map((row) => row.map((content) => ({ content })));
const state = (values: string[][]): TableState => ({ rows: data(values), format: defaults() });

describe('tableau v1 et v2', () => {
  it('conserve exactement le rendu simple v1 et relit les alignements creux enregistrés', () => {
    const rows = data([
      ['Essai', 'Mesure'],
      ['A&B', '50%'],
    ]);
    const result = table('mesures', rows);
    expect(result.model.version).toBe(1);
    expect(result.packages).toEqual([]);
    expect(result.tex).toBe(
      ['\\begin{tabular}{ll}', 'Essai & Mesure \\\\', 'A\\&B & 50\\% \\\\', '\\end{tabular}'].join(
        '\n',
      ),
    );
    const legacy = loadTable({
      ...result.model,
      format: { align: [null, 'r'], borders: 'none', header: false },
    });
    expect(legacy.format.align).toEqual(['l', 'r']);
    expect(table('mesures', legacy.rows, legacy.format).tex).toContain('\\begin{tabular}{lr}');
  });
  it('génère une largeur de texte, des cellules ajustables, les paquets et une légende numérotée', () => {
    const format = {
      ...defaults(),
      borders: 'booktabs' as const,
      header: true,
      width: 'linewidth' as const,
      wrap: true,
      caption: 'Mesures & précision',
      label: 'tab:mesures',
    };
    const result = table(
      'mesures',
      data([
        ['Méthode', 'Précision'],
        ['Une longue description', '0,95'],
      ]),
      format,
    );
    expect(result.model.version).toBe(2);
    expect(result.model.environment).toBe('tabularx');
    expect(result.packages).toEqual(['array', 'booktabs', 'tabularx']);
    expect(result.tex).toContain('\\caption{Mesures \\& précision}\n\\label{tab:mesures}');
    expect(result.tex).toContain('\\begin{tabularx}{\\linewidth}');
    expect(result.tex).toContain('\\toprule\n\\textbf{Méthode}');
    expect(result.tex).toContain('\\midrule');
    expect(result.tex).toContain('\\bottomrule\n\\end{tabularx}');
    expect(result.tex).not.toContain('\\hline');
    const loaded = loadTable(JSON.parse(JSON.stringify(result.model)));
    expect(table('mesures', loaded.rows, loaded.format).tex).toBe(result.tex);
  });
  it('supprime le retrait de paragraphe pour les tableaux non flottants en largeur de texte', () => {
    const wrapped = table('wide', data([['a', 'b']]), { ...defaults(), wrap: true });
    expect(wrapped.tex).toContain('\\noindent\\begin{tabularx}{\\linewidth}');
    const stretched = table('wide', data([['a', 'b']]), { ...defaults(), width: 'linewidth' });
    expect(stretched.tex).toContain('\\noindent\\begin{tabular*}{\\linewidth}');
    expect(stretched.packages).toEqual([]);
  });
  it('échappe les symboles et produit les retours à la ligne sans commandes injectées', () => {
    const rows = data([['a&b\n50%'], ['\\input{secret}']]);
    const natural = table('notes', rows);
    expect(natural.tex).toContain('\\makecell[l]{a\\&b\\\\50\\%}');
    expect(natural.packages).toEqual(['makecell']);
    const wrapped = table('notes', rows, { ...defaults(), wrap: true });
    expect(wrapped.tex).toContain('a\\&b\\newline{}50\\%');
    expect(wrapped.tex).not.toContain('\\input{secret}');
  });
  it('refuse étiquette sans légende et syntaxe de référence dangereuse', () => {
    const rows = data([['x']]);
    expect(() => table('a', rows, { ...defaults(), label: 'tab:a' })).toThrow(/légende/);
    expect(() => table('a', rows, { ...defaults(), caption: 'A', label: 'x}\\input{a}' })).toThrow(
      /Étiquette/,
    );
  });
  it('refuse un modèle incompatible sans tronquer les données', () => {
    expect(() =>
      loadTable({ version: 3, name: 'x', rows: data([['a']]), environment: 'tabular' }),
    ).toThrow();
    expect(() =>
      loadTable({ version: 1, name: 'x', rows: data([['a']]), environment: 'longtable' }),
    ).toThrow();
    expect(() =>
      loadTable({
        version: 2,
        name: 'x',
        environment: 'tabular',
        rows: [[{ content: '', colspan: 3 }]],
      }),
    ).toThrow(/Fusion/);
    expect(() =>
      loadTable({
        version: 2,
        name: 'x',
        environment: 'tabular',
        rows: [[{ content: 'a', colspan: 2 }, { content: 'b' }]],
      }),
    ).toThrow(/recouvre/);
  });
});

describe('coller et importer', () => {
  it('détecte TSV, CSV et les points-virgules; respecte champs multilignes, guillemets et BOM', () => {
    expect(detectDelimiter('A\tB')).toBe('\t');
    expect(detectDelimiter('A;B')).toBe(';');
    expect(detectDelimiter('A,B')).toBe(',');
    expect(parseDelimited('\uFEFF"Nom","Description"\r\n"café","A, B\r\nC ""D"""\r\n')).toEqual([
      ['Nom', 'Description'],
      ['café', 'A, B\nC "D"'],
    ]);
    expect(parseDelimited('A\tB\r\n"x\ny"\t"5\tkg"')).toEqual([
      ['A', 'B'],
      ['x\ny', '5\tkg'],
    ]);
    expect(parseDelimited('A;B\n50,5;kg')).toEqual([
      ['A', 'B'],
      ['50,5', 'kg'],
    ]);
    expect(parseDelimited('a;\n;b\n')).toEqual([
      ['a', ''],
      ['', 'b'],
    ]);
  });
  it('rejette les cellules mal fermées et lignes irrégulières', () => {
    expect(() => parseDelimited('A;B\n"x;y')).toThrow(/Guillemets/);
    expect(() => parseDelimited('A;B\nA')).toThrow(/colonnes/);
    expect(() => parseDelimited('"a" x,b')).toThrow(/Caractère inattendu/);
  });
  it('étend seulement les lignes et colonnes nécessaires, conserve les données précédentes', () => {
    const rows = data([
      ['A', 'B'],
      ['1', '2'],
    ]);
    pasteCells(rows, { r: 1, c: 1 }, parseDelimited('5\tkg\n7\tm'));
    expect(rows.map((row) => row.map((item) => item.content))).toEqual([
      ['A', 'B', ''],
      ['1', '5', 'kg'],
      ['', '7', 'm'],
    ]);
    const original = JSON.stringify(rows);
    expect(() => pasteCells(rows, { r: 499, c: 99 }, [['a', 'b']])).toThrow(/grand/);
    expect(JSON.stringify(rows)).toBe(original);
  });
});

describe('sélections, fusions et organisation', () => {
  it('fusionne un rectangle horizontal et vertical avec champs protégés et conserve les textes après confirmation', () => {
    const rows = data([
      ['A', 'B', 'C'],
      ['D', '', 'F'],
      ['G', 'H', 'I'],
    ]);
    const rect = range({ r: 0, c: 0 }, { r: 1, c: 1 });
    const prior = copyTable(rows, defaults());
    expect(mergeWouldLose(rows, rect)).toBe(true);
    expect(() => mergeCells(rows, rect)).toThrow(/confirmation/);
    expect(rows).toEqual(prior.rows);
    mergeCells(rows, rect, true);
    expect(rows[0]?.[0]).toMatchObject({ content: 'A\nB\nD', rowspan: 2, colspan: 2 });
    expect(ownerMap(rows)[1]?.[1]).toEqual({ r: 0, c: 0 });
    expect(expandedRange(rows, range({ r: 1, c: 1 }))).toEqual(rect);
    const result = table('merge', rows, { ...defaults(), borders: 'grid' });
    expect(result.model.version).toBe(2);
    expect(result.packages).toEqual(['makecell', 'multirow']);
    expect(result.tex).toContain('\\multicolumn{2}{|l|}{\\multirow{2}{*}');
    expect(result.tex).toContain('\\cline{3-3}');
    expect(result.tex).toContain('\\multicolumn{2}{|l|}{} & F');
    splitCells(rows, range({ r: 1, c: 1 }));
    expect(rows[0]?.[0]).toEqual({ content: 'A\nB\nD' });
    expect(ownerMap(rows)[1]?.[1]).toEqual({ r: 1, c: 1 });
    expect(prior.rows[0]?.[1]?.content).toBe('B'); // Undo snapshot unaffected.
  });
  it('refuse un collage ou une opération structurelle qui coupe une fusion', () => {
    const s = state([
      ['A', '', 'C'],
      ['', '', 'F'],
      ['G', 'H', 'I'],
    ]);
    mergeCells(s.rows, range({ r: 0, c: 0 }, { r: 1, c: 1 }));
    const prior = copyTable(s.rows, s.format);
    expect(() => pasteCells(s.rows, { r: 1, c: 1 }, [['B']])).toThrow(/fusionnées/);
    expect(() => changeAxis(s, 'row', 1, 'remove')).toThrow(/fusion/);
    expect(() => changeAxis(s, 'column', 1, 'insert')).toThrow(/fusion/);
    expect(s).toEqual(prior);
    changeAxis(s, 'row', 2, 'insert');
    expect(s.rows).toHaveLength(4);
    expect(s.rows[0]?.[0]).toMatchObject({ rowspan: 2, colspan: 2 });
  });
  it('insère, déplace, duplique et supprime des lignes/colonnes en gardant les alignements', () => {
    const s = state([
      ['A', 'B'],
      ['C', 'D'],
    ]);
    s.format.align = ['l', 'r'];
    changeAxis(s, 'column', 1, 'back');
    expect(s.rows[0]).toEqual([{ content: 'B' }, { content: 'A' }]);
    expect(s.format.align).toEqual(['r', 'l']);
    changeAxis(s, 'row', 0, 'forward');
    expect(s.rows[0]).toEqual([{ content: 'D' }, { content: 'C' }]);
    changeAxis(s, 'column', 0, 'duplicate');
    expect(s.format.align).toEqual(['r', 'r', 'l']);
    changeAxis(s, 'column', 1, 'remove');
    changeAxis(s, 'row', 0, 'insert');
    expect(s.rows[0]).toEqual([{ content: '' }, { content: '' }]);
    expect(s.rows).toHaveLength(3);
    expect(s.format.align).toEqual(['r', 'l']);
  });
  it('génère l’alignement d’une cellule sans modifier sa colonne', () => {
    const s = state([
      ['A', 'B'],
      ['C', 'D'],
    ]);
    const cell = s.rows[1]?.[0];
    if (!cell) throw Error('Cellule de test absente.');
    cell.align = 'r';
    const output = table('aligned', s.rows, s.format);
    expect(output.tex).toContain('\\begin{tabular}{ll}');
    expect(output.tex).toContain('\\multicolumn{1}{r}{C} & D');
  });
});
