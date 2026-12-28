import { describe, expect, it } from 'vitest';
import {
  applyBorderScope,
  applySelectionBorders,
  selectionBorderScope,
  resolvedBorders,
  transposeBorderStyles,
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

describe('bordures ciblées et priorité chronologique', () => {
  const sample = () =>
    state([
      ['A', 'B', 'C'],
      ['D', 'E', 'F'],
      ['G', 'H', 'I'],
    ]);
  const cell = (r: number, c: number) => range({ r, c });
  it('autorise une première ligne quadrillée et une seconde uniquement horizontale', () => {
    const s = sample();
    applyBorderScope(s, cell(0, 0), 'row', 'grid');
    applyBorderScope(s, cell(1, 0), 'row', 'rows');
    const e = resolvedBorders(s.rows, s.format);
    expect(e.vertical).toEqual([
      [true, true, true, true],
      [false, false, false, false],
      [false, false, false, false],
    ]);
    expect(e.horizontal).toEqual([
      [true, true, true],
      [true, true, true],
      [true, true, true],
      [false, false, false],
    ]);
    const out = table('mixed', s.rows, s.format);
    expect(out.model.version).toBe(2);
    expect(out.tex).toContain('\\multicolumn{1}{|l|}{A} & B & \\multicolumn{1}{|l|}{C}');
    expect(out.tex).toContain('D & E & F');
    expect(out.tex).not.toContain('\\multicolumn{1}{l}{D}');
    expect(table('mixed', s.rows, s.format, true).tex).toContain(
      '\\multicolumn{1}{l}{D} & \\multicolumn{1}{l}{E}',
    );
  });
  it('déduit la portée et applique la grille globale à une sélection complète', () => {
    const s = sample();
    const row = range({ r: 1, c: 0 }, { r: 1, c: 2 });
    const column = range({ r: 0, c: 1 }, { r: 2, c: 1 });
    const all = range({ r: 0, c: 0 }, { r: 2, c: 2 });
    expect(selectionBorderScope(s.rows, row)).toBe('row');
    expect(selectionBorderScope(s.rows, column)).toBe('column');
    expect(selectionBorderScope(s.rows, cell(1, 1))).toBe('cell');
    expect(selectionBorderScope(s.rows, all)).toBe('table');
    applySelectionBorders(s, row, 'grid');
    applySelectionBorders(s, column, 'none');
    expect(resolvedBorders(s.rows, s.format).vertical[1]).toEqual([true, false, false, true]);
    applySelectionBorders(s, all, 'grid');
    expect(s.format.borders).toBe('grid');
    expect(s.rows.flat().every((item) => !item.border)).toBe(true);
    const out = table('grid', s.rows, s.format);
    expect(out.tex).toBe(
      [
        '\\begin{tabular}{|l|l|l|}',
        '\\hline',
        'A & B & C \\\\',
        '\\hline',
        'D & E & F \\\\',
        '\\hline',
        'G & H & I \\\\',
        '\\hline',
        '\\end{tabular}',
      ].join('\n'),
    );
    expect(out.model.version).toBe(1);
  });
  it('optimise les anciens modèles quadrillés cellule par cellule sans modifier leur historique', () => {
    const s = sample();
    applyBorderScope(s, range({ r: 0, c: 0 }, { r: 2, c: 2 }), 'cell', 'grid');
    const before = copyTable(s.rows, s.format);
    const output = table('grid', s.rows, s.format);
    expect(output.tex).toContain('\\begin{tabular}{|l|l|l|}');
    expect(output.tex).not.toContain('\\multicolumn');
    expect(output.model.version).toBe(2);
    expect(loadTable(output.model)).toEqual(before);
    expect(s).toEqual(before);
    expect(table('grid', s.rows, s.format, true).tex).toContain('\\multicolumn{1}{|l}{A}');
    const wrapped = table('grid', s.rows, { ...s.format, wrap: true });
    expect(wrapped.model.environment).toBe('tabularx');
    expect(wrapped.packages).toContain('tabularx');
    expect(wrapped.tex).not.toContain('\\multicolumn');
  });
  it('ne change ni le modèle ni le LaTeX pour une bordure déjà absente (toutes largeurs)', () => {
    for (const layout of [
      { width: 'natural' as const },
      { width: 'linewidth' as const },
      { width: 'linewidth' as const, wrap: true },
    ]) {
      const s = sample();
      Object.assign(s.format, layout);
      const before = copyTable(s.rows, s.format);
      const tex = table('plain', s.rows, s.format).tex;
      applySelectionBorders(s, range({ r: 0, c: 1 }, { r: 2, c: 1 }), 'none');
      applySelectionBorders(s, range({ r: 1, c: 0 }, { r: 1, c: 2 }), 'none');
      applySelectionBorders(s, cell(0, 0), 'none');
      expect(s).toEqual(before);
      expect(table('plain', s.rows, s.format).tex).toBe(tex);
    }
  });
  it('rétablit tabular* pour les anciennes exceptions sans effet créées en #21', () => {
    const s = sample();
    s.format.width = 'linewidth';
    const original = table('wide', s.rows, s.format).tex;
    // Fixture from the former model format: local none on an already plain column.
    for (const row of s.rows) {
      const target = row[1];
      if (!target) throw Error('Cellule de test absente.');
      target.border = { style: 'none', revision: 1 };
    }
    const previous = table('wide', s.rows, s.format, 'compact-v21');
    expect(previous.tex).toContain('\\begin{tabular}');
    expect(previous.tex).toContain('\\dimexpr');
    expect(previous.tex).toContain('\\mbox{A}');
    const generated = table('wide', s.rows, s.format);
    expect(generated.tex).toBe(original);
    expect(generated.tex).toContain('\\begin{tabular*}{\\linewidth}');
    expect(generated.tex).not.toContain('\\dimexpr');
    expect(generated.tex).not.toContain('\\mbox');
    expect(generated.packages).toEqual([]);
    expect(loadTable(generated.model).rows).toEqual(s.rows);
  });
  it('ne modifie pas les révisions en répétant le même style, mais garde les vraies exceptions', () => {
    const s = sample();
    s.format.width = 'linewidth';
    const column = range({ r: 0, c: 1 }, { r: 2, c: 1 });
    const plain = table('wide', s.rows, s.format).tex;
    applySelectionBorders(s, column, 'grid');
    const mixed = copyTable(s.rows, s.format);
    const marked = table('wide', s.rows, s.format).tex;
    expect(marked).not.toBe(plain);
    applySelectionBorders(s, column, 'grid');
    expect(s).toEqual(mixed);
    expect(table('wide', s.rows, s.format).tex).toBe(marked);
    applySelectionBorders(s, column, 'none');
    expect(table('wide', s.rows, s.format).tex).toBe(plain);
    const restored = copyTable(s.rows, s.format);
    applySelectionBorders(s, column, 'none');
    expect(s).toEqual(restored);
  });
  it('conserve Booktabs après une opération locale sans effet graphique', () => {
    const s = sample();
    s.format.borders = 'booktabs';
    const before = table('publication', s.rows, s.format);
    applySelectionBorders(s, cell(1, 1), 'none');
    expect(table('publication', s.rows, s.format).tex).toBe(before.tex);
    expect(s.rows.flat().every((item) => !item.border)).toBe(true);
  });
  it('normalise un quadrillage uniforme en tabular* tout en reconnaissant un ancien fichier #22', () => {
    const s = sample();
    s.format.width = 'linewidth';
    applyBorderScope(s, range({ r: 0, c: 0 }, { r: 2, c: 2 }), 'cell', 'grid');
    const old = table('wide', s.rows, s.format, 'compact-v22');
    expect(old.tex).toContain('\\mbox{A} & \\mbox{B} & \\mbox{C}');
    const out = table('wide', s.rows, s.format);
    expect(out.model.environment).toBe('tabular*');
    expect(out.tex).not.toMatch(/\\dimexpr|\\mbox|\\multicolumn/);
    expect(out.tex).toContain('A & B & C');
  });
  it('enlève les bordures du préambule global par les exceptions de ligne', () => {
    const s = sample();
    s.format.borders = 'grid';
    applySelectionBorders(s, range({ r: 1, c: 0 }, { r: 1, c: 2 }), 'none');
    const out = table('exception', s.rows, s.format);
    expect(out.tex).toContain('\\begin{tabular}{|l|l|l|}');
    expect(out.tex).toContain('A & B & C');
    expect(out.tex).toContain(
      '\\multicolumn{1}{l}{D} & \\multicolumn{1}{l}{E} & \\multicolumn{1}{l}{F}',
    );
    expect(out.tex).toContain('G & H & I');
  });
  it('utilise le préambule pour des règles verticales de colonnes entières et des cline partielles', () => {
    const s = sample();
    applySelectionBorders(s, range({ r: 0, c: 1 }, { r: 2, c: 1 }), 'grid');
    const out = table('column', s.rows, s.format);
    expect(out.tex).toContain('\\begin{tabular}{l|l|l}');
    expect(out.tex).not.toContain('\\multicolumn');
    expect(out.tex.match(/\\cline\{2-2\}/g)).toHaveLength(4);
    expect(out.tex).toContain('A & B & C');
    expect(table('column', s.rows, s.format, true).tex).toContain('\\multicolumn{1}{|l}{B}');
  });
  it('conserve les fusions et les règles partielles lors de la normalisation d’une grille uniforme', () => {
    const s = sample();
    applyBorderScope(s, range({ r: 0, c: 0 }, { r: 2, c: 2 }), 'cell', 'grid');
    mergeCells(s.rows, range({ r: 0, c: 0 }, { r: 1, c: 1 }), true);
    const out = table('merged', s.rows, s.format);
    expect(out.tex).toContain('\\begin{tabular}{|l|l|l|}');
    expect(out.tex).toContain('\\multicolumn{2}{|l|}{\\multirow{2}{*}');
    expect(out.tex).toContain('\\cline{3-3}');
    expect(out.tex).toContain('G & H & I');
  });
  it('applique le dernier réglage au croisement et aux bords adjacents, même après réouverture', () => {
    const s = sample();
    applyBorderScope(s, cell(0, 0), 'row', 'grid');
    applyBorderScope(s, cell(1, 1), 'column', 'none');
    let e = resolvedBorders(s.rows, s.format);
    expect(e.vertical[0]).toEqual([true, false, false, true]);
    expect(e.horizontal[0]).toEqual([true, false, true]);
    const saved = loadTable(JSON.parse(JSON.stringify(table('mixed', s.rows, s.format).model)));
    expect(resolvedBorders(saved.rows, saved.format)).toEqual(e);
    applyBorderScope(saved, cell(0, 0), 'row', 'grid');
    e = resolvedBorders(saved.rows, saved.format);
    expect(e.vertical[0]).toEqual([true, true, true, true]);
    expect(e.horizontal[0]).toEqual([true, true, true]);
    expect(e.horizontal[1]).toEqual([true, true, true]);
  });
  it('repart du style global lorsque Tout le tableau est appliqué', () => {
    const s = sample();
    applyBorderScope(s, cell(1, 1), 'cell', 'none');
    applyBorderScope(s, cell(0, 0), 'table', 'grid');
    expect(s.rows.every((row) => row.every((c) => !c.border))).toBe(true);
    expect(resolvedBorders(s.rows, s.format).vertical[1]).toEqual([true, true, true, true]);
  });
  it('préserve les réglages en déplaçant et dupliquant une ligne et une colonne', () => {
    const s = sample();
    applyBorderScope(s, cell(0, 0), 'row', 'grid');
    applyBorderScope(s, cell(1, 1), 'cell', 'columns');
    changeAxis(s, 'row', 0, 'forward');
    expect(s.rows[1]?.[0]?.border?.style).toBe('grid');
    changeAxis(s, 'column', 1, 'duplicate');
    expect(s.rows[0]?.[2]?.border?.style).toBe('columns');
    changeAxis(s, 'column', 1, 'remove');
    expect(s.rows[0]?.[1]?.border?.style).toBe('columns');
  });
  it('masque les arêtes internes aux fusions sans perdre les personnalisations après scission', () => {
    const s = sample();
    applyBorderScope(s, cell(0, 0), 'row', 'grid');
    mergeCells(s.rows, { top: 0, left: 0, bottom: 0, right: 1 }, true);
    expect(resolvedBorders(s.rows, s.format).vertical[0]?.[1]).toBe(false);
    expect(s.rows[0]?.[1]?.border?.style).toBe('grid');
    splitCells(s.rows, cell(0, 0));
    expect(resolvedBorders(s.rows, s.format).vertical[0]?.[1]).toBe(true);
  });
  it('ne propage pas un réglage de ligne à une autre ligne fusionnée', () => {
    const s = sample();
    mergeCells(s.rows, { top: 0, left: 0, bottom: 1, right: 0 }, true);
    applyBorderScope(s, cell(0, 1), 'row', 'grid');
    expect(s.rows[1]?.[1]?.border).toBeUndefined();
    expect(resolvedBorders(s.rows, s.format).horizontal[1]?.[0]).toBe(false);
  });
  it('génère des cline partielles sans calcul de largeur répété avec wrap', () => {
    const s = sample();
    s.format.wrap = true;
    applyBorderScope(s, cell(0, 1), 'column', 'rows');
    const out = table('wrapped', s.rows, s.format);
    expect(out.tex).toContain('\\cline{2-2}');
    expect(out.tex).not.toContain('\\dimexpr');
    expect(out.model.environment).toBe('tabularx');
    expect(out.packages).toContain('array');
    expect(out.packages).toContain('tabularx');
    expect(loadTable(out.model).rows).toEqual(s.rows);
  });
  it('inverse horizontales/verticales à la transposition et refuse une révision invalide', () => {
    const s = sample();
    applyBorderScope(s, cell(0, 0), 'row', 'rows');
    transposeBorderStyles(s);
    expect(s.rows[0]?.[1]?.border?.style).toBe('columns');
    const model = table('test', s.rows, s.format).model;
    if (model.rows[0]?.[0]?.border) model.rows[0][0].border.revision = -1;
    expect(() => loadTable(model)).toThrow();
  });
});
