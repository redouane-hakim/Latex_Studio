import { escapeTex } from './tex-escape';

export type Align = 'l' | 'c' | 'r';
export type BorderStyle = 'none' | 'grid' | 'rows' | 'columns';
export type BorderScope = 'table' | 'row' | 'column' | 'cell';
export type BorderOverride = { style: BorderStyle; revision: number };
export type BorderEdges = { horizontal: boolean[][]; vertical: boolean[][] };
export type Cell = {
  content: string;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  rowspan?: number;
  colspan?: number;
  border?: BorderOverride;
};
export type Format = {
  align: Align[];
  borders: BorderStyle | 'booktabs';
  header: boolean;
  width?: 'natural' | 'linewidth';
  wrap?: boolean;
  caption?: string;
  label?: string;
};
export type Position = { r: number; c: number };
export type Range = { top: number; left: number; bottom: number; right: number };
export type TableState = { rows: Cell[][]; format: Format };
export type TableModel = TableState & {
  version: 1 | 2;
  name: string;
  environment: 'tabular' | 'tabularx' | 'tabular*';
  packages?: string[];
};

const MAX_ROWS = 500;
const MAX_COLUMNS = 100;
const MAX_CELLS = 5000;
const MAX_DATA = 1_000_000;
const newCell = (): Cell => ({ content: '' });
const isAlign = (value: unknown): value is Align => value === 'l' || value === 'c' || value === 'r';
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const span = (value: number | undefined) => value ?? 1;
export function defaults(): Format {
  return { align: [], borders: 'none', header: false };
}
export function copyTable(rows: Cell[][], format: Format): TableState {
  return JSON.parse(JSON.stringify({ rows, format })) as TableState;
}
function checkBounds(rows: number, cols: number) {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(cols) ||
    rows < 1 ||
    cols < 1 ||
    rows > MAX_ROWS ||
    cols > MAX_COLUMNS ||
    rows * cols > MAX_CELLS
  ) {
    throw Error('Tableau trop grand ou vide (500 lignes, 100 colonnes, 5 000 cellules maximum).');
  }
}
function present<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Indice hors du tableau.');
  return value;
}
function at(rows: Cell[][], r: number, c: number): Cell {
  const cell = rows[r]?.[c];
  if (!cell) throw Error('Cellule inexistante.');
  return cell;
}
export function range(a: Position, b: Position = a): Range {
  return {
    top: Math.min(a.r, b.r),
    bottom: Math.max(a.r, b.r),
    left: Math.min(a.c, b.c),
    right: Math.max(a.c, b.c),
  };
}
export function inRange(rect: Range, r: number, c: number) {
  return r >= rect.top && r <= rect.bottom && c >= rect.left && c <= rect.right;
}
export function ownerMap(rows: Cell[][]): Position[][] {
  const width = rows[0]?.length ?? 0;
  checkBounds(rows.length, width);
  if (rows.some((row) => row.length !== width))
    throw Error('Vérifiez le nombre de colonnes de chaque ligne.');
  const occupied: (Position | undefined)[][] = Array.from({ length: rows.length }, () =>
    Array(width).fill(undefined),
  );
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < width; c++) {
      const cell = at(rows, r, c);
      if (typeof cell.content !== 'string') throw Error('Contenu de cellule invalide.');
      const h = span(cell.rowspan),
        w = span(cell.colspan);
      if (
        !Number.isInteger(h) ||
        !Number.isInteger(w) ||
        h < 1 ||
        w < 1 ||
        r + h > rows.length ||
        c + w > width
      )
        throw Error('Fusion hors du tableau.');
      if (occupied[r]?.[c]) {
        if (h !== 1 || w !== 1 || cell.content !== '' || cell.bold || cell.italic || cell.align)
          throw Error('Une fusion recouvre une cellule non vide ou déjà fusionnée.');
        continue;
      }
      for (let i = r; i < r + h; i++) {
        for (let j = c; j < c + w; j++) {
          const line = present(occupied[i]);
          if (line[j]) throw Error('Des cellules fusionnées se chevauchent.');
          line[j] = { r, c };
        }
      }
    }
  }
  return occupied as Position[][];
}
export function expandedRange(rows: Cell[][], rect: Range): Range {
  const owners = ownerMap(rows);
  const result = { ...rect };
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = result.top; r <= result.bottom; r++) {
      for (let c = result.left; c <= result.right; c++) {
        const p = owners[r]?.[c];
        if (!p) throw Error('Sélection hors du tableau.');
        const cell = at(rows, p.r, p.c);
        const next = {
          top: Math.min(result.top, p.r),
          left: Math.min(result.left, p.c),
          bottom: Math.max(result.bottom, p.r + span(cell.rowspan) - 1),
          right: Math.max(result.right, p.c + span(cell.colspan) - 1),
        };
        if (
          next.top !== result.top ||
          next.left !== result.left ||
          next.bottom !== result.bottom ||
          next.right !== result.right
        ) {
          Object.assign(result, next);
          changed = true;
        }
      }
    }
  }
  return result;
}
const isBorderStyle = (value: unknown): value is BorderStyle =>
  value === 'none' || value === 'rows' || value === 'columns' || value === 'grid';
const sameOwner = (a: Position | undefined, b: Position | undefined) =>
  !!a && !!b && a.r === b.r && a.c === b.c;
const sameEdges = (a: BorderEdges, b: BorderEdges) => JSON.stringify(a) === JSON.stringify(b);
export function selectionBorderScope(rows: Cell[][], rect: Range): BorderScope {
  const allRows = rect.top === 0 && rect.bottom === rows.length - 1;
  const allColumns = rect.left === 0 && rect.right === present(rows[0]).length - 1;
  return allRows && allColumns ? 'table' : allColumns ? 'row' : allRows ? 'column' : 'cell';
}
export function applySelectionBorders(state: TableState, rect: Range, style: Format['borders']) {
  const target = expandedRange(state.rows, rect);
  applyBorderScope(state, target, selectionBorderScope(state.rows, target), style);
}
export function applyBorderScope(
  state: TableState,
  rect: Range,
  scope: BorderScope,
  style: Format['borders'],
) {
  const { rows, format } = state;
  ownerMap(rows);
  if (scope === 'table') {
    format.borders = style;
    for (const row of rows) for (const cell of row) delete cell.border;
    return;
  }
  if (!isBorderStyle(style)) throw Error('Booktabs est un style de publication global.');
  const target =
    scope === 'row'
      ? { ...rect, left: 0, right: present(rows[0]).length - 1 }
      : scope === 'column'
        ? { ...rect, top: 0, bottom: rows.length - 1 }
        : expandedRange(rows, rect);
  if (
    target.top < 0 ||
    target.left < 0 ||
    target.bottom >= rows.length ||
    target.right >= present(rows[0]).length ||
    target.top > target.bottom ||
    target.left > target.right
  )
    throw Error('Sélection hors du tableau.');
  // A local style that leaves every rendered edge unchanged is not an edit.
  // Keep both the previous overrides and their chronological revisions intact.
  const before = resolvedBorders(rows, format);
  const previous = rows.map((row) => row.map((cell) => cell.border));
  // The revision travels with a cell during row/column operations. Compacting revisions
  // keeps ordering exact even after a manually imported file with a huge revision.
  const revisions = [
    ...new Set(
      rows.flatMap((row) => row.flatMap((cell) => (cell.border ? [cell.border.revision] : []))),
    ),
  ].sort((a, b) => a - b);
  const rank = new Map(revisions.map((v, i) => [v, i + 1]));
  for (const row of rows)
    for (const cell of row)
      if (cell.border)
        cell.border = { ...cell.border, revision: rank.get(cell.border.revision) ?? 0 };
  const revision = revisions.length + 1;
  for (let r = target.top; r <= target.bottom; r++)
    for (let c = target.left; c <= target.right; c++) at(rows, r, c).border = { style, revision };
  if (sameEdges(before, resolvedBorders(rows, format))) {
    for (let r = 0; r < rows.length; r++)
      for (let c = 0; c < present(rows[r]).length; c++) {
        const old = previous[r]?.[c];
        if (old) at(rows, r, c).border = old;
        else delete at(rows, r, c).border;
      }
  }
}
export function resolvedBorders(rows: Cell[][], format: Format): BorderEdges {
  const owners = ownerMap(rows),
    h = rows.length,
    w = present(rows[0]).length;
  const decide = (
    a: Cell | undefined,
    b: Cell | undefined,
    axis: 'horizontal' | 'vertical',
    fallback: boolean,
  ) => {
    const x = a?.border,
      y = b?.border;
    const latest = x && y ? (x.revision > y.revision ? x : y) : (x ?? y);
    if (!latest) return fallback;
    return latest.style === 'grid' || latest.style === (axis === 'horizontal' ? 'rows' : 'columns');
  };
  const horizontal = Array.from({ length: h + 1 }, (_, r) =>
    Array.from({ length: w }, (_, c) => {
      if (sameOwner(owners[r - 1]?.[c], owners[r]?.[c])) return false;
      const base =
        format.borders === 'grid' ||
        format.borders === 'rows' ||
        (format.borders === 'booktabs' && (r === 0 || r === h)) ||
        (format.header && r === 1);
      return decide(rows[r - 1]?.[c], rows[r]?.[c], 'horizontal', base);
    }),
  );
  const vertical = Array.from({ length: h }, (_, r) =>
    Array.from({ length: w + 1 }, (_, c) => {
      if (sameOwner(owners[r]?.[c - 1], owners[r]?.[c])) return false;
      return decide(
        rows[r]?.[c - 1],
        rows[r]?.[c],
        'vertical',
        format.borders === 'grid' || format.borders === 'columns',
      );
    }),
  );
  return { horizontal, vertical };
}
export function transposeBorderStyles(state: TableState) {
  const swap = (v: Format['borders']) => (v === 'rows' ? 'columns' : v === 'columns' ? 'rows' : v);
  state.format.borders = swap(state.format.borders);
  for (const row of state.rows)
    for (const cell of row)
      if (cell.border)
        cell.border = { ...cell.border, style: swap(cell.border.style) as BorderStyle };
}
export function mergeWouldLose(rows: Cell[][], rect: Range): boolean {
  for (let r = rect.top; r <= rect.bottom; r++)
    for (let c = rect.left; c <= rect.right; c++) {
      const cell = at(rows, r, c);
      if (span(cell.rowspan) > 1 || span(cell.colspan) > 1)
        throw Error('Scindez les cellules fusionnées avant de fusionner à nouveau.');
      if (
        (r !== rect.top || c !== rect.left) &&
        (cell.content !== '' || cell.bold || cell.italic || cell.align)
      )
        return true;
    }
  return false;
}
export function mergeCells(rows: Cell[][], rect: Range, combine = false) {
  if (rect.top === rect.bottom && rect.left === rect.right)
    throw Error('Sélectionnez plusieurs cellules.');
  ownerMap(rows);
  if (mergeWouldLose(rows, rect) && !combine)
    throw Error('La fusion de cellules non vides nécessite une confirmation.');
  const anchor = at(rows, rect.top, rect.left);
  const values: string[] = [];
  for (let r = rect.top; r <= rect.bottom; r++)
    for (let c = rect.left; c <= rect.right; c++) {
      const cell = at(rows, r, c);
      if (span(cell.rowspan) > 1 || span(cell.colspan) > 1)
        throw Error('Scindez les cellules fusionnées avant de fusionner à nouveau.');
      if (cell.content !== '') values.push(cell.content);
    }
  const merged: Cell = { ...anchor, content: values.join('\n') };
  const h = rect.bottom - rect.top + 1,
    w = rect.right - rect.left + 1;
  if (h > 1) merged.rowspan = h;
  if (w > 1) merged.colspan = w;
  for (let r = rect.top; r <= rect.bottom; r++)
    for (let c = rect.left; c <= rect.right; c++) {
      const border = at(rows, r, c).border;
      present(rows[r])[c] = border ? { content: '', border: { ...border } } : newCell();
    }
  present(rows[rect.top])[rect.left] = merged;
}
export function splitCells(rows: Cell[][], rect: Range) {
  const expanded = expandedRange(rows, rect);
  for (let r = expanded.top; r <= expanded.bottom; r++)
    for (let c = expanded.left; c <= expanded.right; c++) {
      const cell = at(rows, r, c);
      delete cell.rowspan;
      delete cell.colspan;
    }
}
type Delimiter = '\t' | ';' | ',';
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { '\t': 0, ';': 0, ',': 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === '\t' || ch === ';' || ch === ',') counts[ch]++;
    }
  }
  // TSV takes precedence for spreadsheets, semicolon for European CSV.
  if (counts['\t']) return '\t';
  return counts[';'] >= counts[','] ? ';' : ',';
}
export function parseDelimited(raw: string, delimiter?: Delimiter): string[][] {
  if (raw.length > MAX_DATA) throw Error('Fichier ou collage trop grand (1 Mo maximum).');
  const input = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!input.length) throw Error('Aucune donnée à importer.');
  const sep = delimiter ?? detectDelimiter(input);
  const matrix: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  const add = () => {
    row.push(value);
    value = '';
    closed = false;
  };
  const endRow = () => {
    add();
    matrix.push(row);
    row = [];
    if (matrix.length > MAX_ROWS || present(matrix[matrix.length - 1]).length > MAX_COLUMNS)
      throw Error('Tableau trop grand.');
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += ch;
    } else if (ch === sep) add();
    else if (ch === '\n') endRow();
    else if (closed) throw Error('Caractère inattendu après une cellule entre guillemets.');
    else if (ch === '"' && value === '') quoted = true;
    else value += ch;
    if (row.length >= MAX_COLUMNS) throw Error('Trop de colonnes.');
  }
  if (quoted) throw Error('Guillemets non fermés.');
  if (!input.endsWith('\n') || row.length || value || closed) endRow();
  const width = matrix[0]?.length ?? 0;
  checkBounds(matrix.length, width);
  if (matrix.some((line) => line.length !== width))
    throw Error('Les lignes importées ont des nombres de colonnes différents.');
  return matrix;
}
export function pasteCells(rows: Cell[][], start: Position, block: string[][]) {
  ownerMap(rows);
  const w = block[0]?.length ?? 0;
  checkBounds(block.length, w);
  if (
    start.r < 0 ||
    start.c < 0 ||
    !Number.isInteger(start.r) ||
    !Number.isInteger(start.c) ||
    block.some((row) => row.length !== w)
  )
    throw Error('Zone de collage invalide.');
  const targetRows = Math.max(rows.length, start.r + block.length);
  const targetCols = Math.max(rows[0]?.length ?? 0, start.c + w);
  checkBounds(targetRows, targetCols);
  const owners = ownerMap(rows);
  for (let i = 0; i < block.length; i++)
    for (let j = 0; j < w; j++) {
      const r = start.r + i,
        c = start.c + j;
      const owner = owners[r]?.[c];
      if (owner) {
        const existing = at(rows, owner.r, owner.c);
        if (span(existing.rowspan) > 1 || span(existing.colspan) > 1)
          throw Error('Scindez les cellules fusionnées dans la zone de collage.');
      }
    }
  for (const row of rows) while (row.length < targetCols) row.push(newCell());
  while (rows.length < targetRows) rows.push(Array.from({ length: targetCols }, newCell));
  block.forEach((row, i) =>
    row.forEach((content, j) => {
      at(rows, start.r + i, start.c + j).content = content;
    }),
  );
}
export function changeAxis(
  state: TableState,
  axis: 'row' | 'column',
  index: number,
  action: 'insert' | 'remove' | 'duplicate' | 'back' | 'forward',
) {
  const { rows, format } = state;
  ownerMap(rows);
  const count = axis === 'row' ? rows.length : present(rows[0]).length;
  const before = action === 'insert',
    duplicate = action === 'duplicate';
  const adjacent = action === 'back' ? index - 1 : index + 1;
  if (index < 0 || index > count || (index === count && !before)) throw Error('Indice invalide.');
  if ((action === 'back' || action === 'forward') && (adjacent < 0 || adjacent >= count)) return;
  if (action === 'remove' && count === 1) throw Error('Gardez au moins une ligne et une colonne.');
  if (before || duplicate)
    checkBounds(
      rows.length + (axis === 'row' ? 1 : 0),
      present(rows[0]).length + (axis === 'column' ? 1 : 0),
    );
  // Never cut a span on structural editing; users can split or undo first.
  for (let r = 0; r < rows.length; r++)
    for (let c = 0; c < present(rows[0]).length; c++) {
      const cell = at(rows, r, c);
      const first = axis === 'row' ? r : c;
      const n = span(axis === 'row' ? cell.rowspan : cell.colspan);
      if (span(cell.rowspan) === 1 && span(cell.colspan) === 1) continue;
      const last = first + n - 1;
      if (
        before
          ? first < index && index <= last
          : duplicate
            ? first <= index && index <= last
            : (index >= first && index <= last) ||
              ((action === 'back' || action === 'forward') && adjacent >= first && adjacent <= last)
      )
        throw Error(
          'Cette opération touche une fusion. Scindez-la avant de déplacer, dupliquer ou supprimer.',
        );
    }
  if (axis === 'column') {
    format.align = Array.from({ length: count }, (_, i) => format.align[i] ?? 'l');
  }
  const edit = <T>(list: T[], make: () => T, clone: (value: T) => T) => {
    if (before) list.splice(index, 0, make());
    else if (duplicate) list.splice(index + 1, 0, clone(present(list[index])));
    else if (action === 'remove') list.splice(index, 1);
    else [list[index], list[adjacent]] = [present(list[adjacent]), present(list[index])];
  };
  if (axis === 'row')
    edit(
      rows,
      () => Array.from({ length: present(rows[0]).length }, newCell),
      (row) => row.map((c) => ({ ...c })),
    );
  else {
    for (const row of rows) edit(row, newCell, (cell) => ({ ...cell }));
    edit(
      format.align,
      () => 'l',
      (value) => value,
    );
  }
}
function validateFormat(value: unknown, width: number): Format {
  if (value === undefined) return defaults();
  if (
    !isRecord(value) ||
    !Array.isArray(value.align) ||
    value.align.length > width ||
    value.align.some((x) => x !== null && x !== undefined && !isAlign(x)) ||
    !['none', 'rows', 'columns', 'grid', 'booktabs'].includes(String(value.borders)) ||
    typeof value.header !== 'boolean' ||
    (value.width !== undefined && value.width !== 'natural' && value.width !== 'linewidth') ||
    (value.wrap !== undefined && typeof value.wrap !== 'boolean') ||
    (value.caption !== undefined && typeof value.caption !== 'string') ||
    (value.label !== undefined && typeof value.label !== 'string')
  )
    throw Error('Format de tableau invalide.');
  return { ...value, align: Array.from(value.align, (x) => (isAlign(x) ? x : 'l')) } as Format;
}
function validateRows(value: unknown): Cell[][] {
  if (!Array.isArray(value) || !value.length || !Array.isArray(value[0]))
    throw Error('Tableau vide ou invalide.');
  checkBounds(value.length, value[0].length);
  const result: Cell[][] = value.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== (value[0] as unknown[]).length)
      throw Error('Nombre de colonnes incohérent.');
    return row.map((item: unknown) => {
      if (
        !isRecord(item) ||
        typeof item.content !== 'string' ||
        (item.bold !== undefined && typeof item.bold !== 'boolean') ||
        (item.italic !== undefined && typeof item.italic !== 'boolean') ||
        (item.align !== undefined && !isAlign(item.align)) ||
        (item.border !== undefined &&
          (!isRecord(item.border) ||
            !isBorderStyle(item.border.style) ||
            !Number.isSafeInteger(item.border.revision) ||
            Number(item.border.revision) < 1)) ||
        (item.rowspan !== undefined &&
          (!Number.isInteger(item.rowspan) || Number(item.rowspan) < 1)) ||
        (item.colspan !== undefined &&
          (!Number.isInteger(item.colspan) || Number(item.colspan) < 1))
      )
        throw Error('Cellule invalide.');
      return { ...item } as Cell;
    });
  });
  ownerMap(result);
  return result;
}
export function loadTable(model: unknown): TableState {
  if (
    !isRecord(model) ||
    (model.version !== 1 && model.version !== 2) ||
    typeof model.name !== 'string' ||
    !['tabular', 'tabularx', 'tabular*'].includes(String(model.environment))
  )
    throw Error('Version ou environnement de tableau non pris en charge.');
  const rows = validateRows(model.rows);
  const format = validateFormat(model.format, present(rows[0]).length);
  // Older documented, but not emitted, fields are never silently discarded.
  if (model.version === 1) {
    if (Array.isArray(model.header) && model.header.length)
      throw Error('Ce tableau utilise un en-tête v1 séparé : importez-le depuis sa source.');
    if (typeof model.caption === 'string') format.caption = model.caption;
    if (typeof model.label === 'string') format.label = model.label;
    if (model.environment !== 'tabular' || model.width != null || model.rules != null)
      throw Error(
        'Ce tableau utilise une disposition v1 non prise en charge : importez-le depuis sa source.',
      );
  }
  return { rows, format };
}
const alignCommand: Record<Align, string> = {
  l: '\\raggedright',
  c: '\\centering',
  r: '\\raggedleft',
};
const isAdvanced = (rows: Cell[][], format: Format) =>
  format.borders === 'booktabs' ||
  format.borders === 'columns' ||
  format.width === 'linewidth' ||
  !!format.wrap ||
  !!format.caption ||
  !!format.label ||
  rows.some((row) =>
    row.some(
      (cell) =>
        span(cell.rowspan) > 1 ||
        span(cell.colspan) > 1 ||
        cell.align !== undefined ||
        cell.border !== undefined ||
        /[\r\n]/.test(cell.content),
    ),
  );
// Compatibility modes are for verifying generated sidecars from earlier builds.
// New previews and saves always use the current compact generator.
export function table(
  name: string,
  text: string | Cell[][],
  settings = defaults(),
  compatibility: boolean | 'compact-v21' | 'compact-v22' = false,
) {
  const legacyScoped = compatibility === true;
  const modern = compatibility === false;
  const rows: Cell[][] =
    typeof text === 'string'
      ? parseDelimited(text.trim(), ';').map((row) =>
          row.map((content) => ({ content: content.trim() })),
        )
      : validateRows(text);
  const width = rows[0]?.length ?? 0;
  if (!width) throw Error('Tableau vide.');
  const format = validateFormat(settings, width);
  const owners = ownerMap(rows);
  const hasOverrides = rows.some((row) => row.some((cell) => cell.border !== undefined));
  // Explicit geometry under a uniform vertical style still needs exact edge
  // ownership: a normal cell already draws its right border, so a following
  // multicolumn must not silently duplicate it.
  const hasGeometry = rows.some((row, i) =>
    row.some(
      (cell, j) =>
        span(cell.rowspan) > 1 ||
        span(cell.colspan) > 1 ||
        (cell.align !== undefined && cell.align !== (format.align[j] ?? 'l')) ||
        owners[i]?.[j]?.r !== i ||
        owners[i]?.[j]?.c !== j,
    ),
  );
  const edges =
    hasOverrides ||
    (modern && hasGeometry && (format.borders === 'grid' || format.borders === 'columns'))
      ? resolvedBorders(rows, format)
      : null;
  // Old models may encode a whole-table action as individual cell overrides.
  // Compare actual visible edges (including merged cells and the header rule)
  // to ordinary styles, without changing the saved model or override revisions.
  let renderStyle = format.borders;
  let scoped = hasOverrides;
  if (edges && !legacyScoped) {
    const plain = rows.map((row) =>
      row.map((cell) => {
        const copy = { ...cell };
        delete copy.border;
        return copy;
      }),
    );
    // A previous build could leave redundant local overrides even though the
    // visible edges equal the original global style. Honor that original
    // style and layout first, including tabular* without a single mbox.
    if (compatibility !== 'compact-v21' && sameEdges(resolvedBorders(plain, format), edges)) {
      scoped = false;
    } else if (modern || !(format.width === 'linewidth' && !format.wrap)) {
      // A genuinely different legacy fixed-width layout retains equal-width
      // p columns instead of changing to tabular* elastic spacing.
      for (const style of ['none', 'rows', 'columns', 'grid'] as const) {
        const candidate = resolvedBorders(plain, { ...format, borders: style });
        if (sameEdges(candidate, edges)) {
          renderStyle = style;
          scoped = false;
          break;
        }
      }
    }
  }
  if (modern && hasGeometry && edges?.vertical.some((line) => line.some(Boolean))) scoped = true;
  const grid = renderStyle === 'grid';
  const verticalOnly = renderStyle === 'columns';
  const booktabs = renderStyle === 'booktabs';
  const wrap = !!format.wrap;
  const wide = wrap || format.width === 'linewidth';

  const caption = (format.caption ?? '').trim();
  const label = (format.label ?? '').trim();
  if (label && !/^[a-zA-Z0-9_:./-]+$/.test(label))
    throw Error('Étiquette invalide (lettres, chiffres, :, _, -, ., /).');
  if (label && !caption)
    throw Error('Ajoutez une légende pour que l’étiquette référence un numéro de tableau.');
  const packages = new Set<string>();
  const alignAt = (j: number) => format.align[j] ?? 'l';
  const column = (alignment: Align, size: string) =>
    '>{' + alignCommand[alignment] + '\\arraybackslash}' + size;
  const scopedWidth = (n: number) =>
    '\\dimexpr(\\linewidth-' +
    (width + 1) +
    '\\arrayrulewidth)/' +
    width +
    '*' +
    n +
    '-2\\tabcolsep\\relax';
  const baseVertical = !scoped && (grid || verticalOnly);
  // For mixed styles, choose the most frequent ordinary row pattern for the
  // tabular preamble. Rows that match need no per-cell multicolumn wrappers.
  // Keep explicit per-cell specs on rows with spanning cells or custom
  // alignment so TeX's boundary ownership at multicolumns stays unchanged.
  const explicitGeometry = rows.map((row, i) =>
    row.some((cell, j) => {
      const p = present(owners[i]?.[j]);
      return (
        p.r !== i ||
        p.c !== j ||
        span(cell.rowspan) > 1 ||
        span(cell.colspan) > 1 ||
        (cell.align !== undefined && cell.align !== alignAt(j))
      );
    }),
  );
  const spanGeometry = rows.map((row, i) =>
    row.some((cell, j) => {
      const p = present(owners[i]?.[j]);
      return p.r !== i || p.c !== j || span(cell.rowspan) > 1 || span(cell.colspan) > 1;
    }),
  );
  // A plain horizontal exception, or a single isolated bordered cell, can keep
  // the ordinary stretchable tabular*. More complex vertical patterns require
  // fixed column geometry: stretch glue can separate a shared rule from cline.
  const verticalCount = edges?.vertical.flat().filter(Boolean).length ?? 0;
  const isolated =
    edges?.vertical.some((line) => line.some((v, j) => v && line[j + 1])) && verticalCount === 2;
  const singleBox =
    modern &&
    scoped &&
    !explicitGeometry.some(Boolean) &&
    isolated &&
    (edges?.horizontal.every((line, i) =>
      line.every(
        (v, j) =>
          !v ||
          (!!edges.vertical[i]?.[j] && !!edges.vertical[i]?.[j + 1]) ||
          (!!edges.vertical[i - 1]?.[j] && !!edges.vertical[i - 1]?.[j + 1]),
      ),
    ) ??
      false);
  const simpleWide =
    modern &&
    scoped &&
    wide &&
    !wrap &&
    !spanGeometry.some(Boolean) &&
    (verticalCount === 0 || singleBox);
  const elasticWrap =
    modern && scoped && wrap && rows.every((row) => row.every((cell) => span(cell.colspan) === 1));
  const scopedWide = scoped && wide && !simpleWide && !elasticWrap;
  if (wrap || scopedWide) {
    packages.add('array');
    if (!scoped || elasticWrap) packages.add('tabularx');
  }
  if (booktabs && !scoped) packages.add('booktabs');

  // For a genuinely mixed full-width table, compute the shared width once.
  // array's W columns are nonwrapping (and report overfull content), eliminating a box around every value.
  const fixedCompact = modern && scopedWide;
  const fixedSize = '\\LatexStudioCellWidth';
  const fixedColumn = (a: Align, n: number) => {
    const length =
      n === 1
        ? fixedSize
        : '\\dimexpr' + fixedSize + '*' + n + '+' + 2 * (n - 1) + '\\tabcolsep\\relax';
    return wrap ? column(a, 'p{' + length + '}') : 'W{' + a + '}{' + length + '}';
  };
  let preambleEdges = Array<boolean>(width + 1).fill(baseVertical);
  if (scoped && edges && !legacyScoped && !singleBox) {
    const patterns = new Map<string, { edges: boolean[]; count: number }>();
    for (let i = 0; i < rows.length; i++) {
      if (modern ? spanGeometry[i] : explicitGeometry[i]) continue;
      const line = present(edges.vertical[i]);
      const key = line.map(Number).join('');
      const existing = patterns.get(key);
      if (existing) existing.count++;
      else patterns.set(key, { edges: line, count: 1 });
    }
    let best = 0;
    for (const pattern of patterns.values())
      if (pattern.count > best) {
        preambleEdges = pattern.edges;
        best = pattern.count;
      }
  }
  const explicitRow = (i: number) =>
    scoped &&
    (legacyScoped ||
      explicitGeometry[i] ||
      present(edges?.vertical[i]).some((visible, j) => visible !== preambleEdges[j]));
  // Each ordinary cell owns its right-hand preamble rule. Overrides own
  // whichever of their two edges cannot be provided by an ordinary neighbor.
  // Never emit two rules on the same shared boundary.
  const localSpecs = rows.map((row, i) => {
    if (!modern || !scoped || !edges) return null;
    const visible = present(edges.vertical[i]);
    const cells: { j: number; end: number; a: Align; explicit: boolean }[] = [];
    for (let j = 0; j < width;) {
      const owner = present(owners[i]?.[j]);
      const cell = at(rows, owner.r, owner.c);
      const n = span(cell.colspan);
      const a = cell.align ?? alignAt(j);
      cells.push({ j, end: j + n, a, explicit: n > 1 || a !== alignAt(j) });
      j += n;
    }
    // Only boundaries between logical cells matter, not the interior of spans.
    const boundaries = [0, ...cells.map((c) => c.end)];
    for (let k = 0; k < boundaries.length; k++) {
      const j = present(boundaries[k]);
      if (preambleEdges[j] && !visible[j]) present(cells[Math.max(0, k - 1)]).explicit = true;
    }
    if (singleBox)
      for (const cell of cells) if (visible[cell.j] && visible[cell.end]) cell.explicit = true;
    for (let k = 0; k < boundaries.length; k++) {
      const j = present(boundaries[k]);
      if (!visible[j] || preambleEdges[j]) continue;
      if (cells[k - 1]?.explicit || cells[k]?.explicit) continue;
      const next = boundaries[k + 1];
      if (next !== undefined && visible[next] && !preambleEdges[next])
        present(cells[k]).explicit = true;
      else present(cells[Math.max(0, k - 1)]).explicit = true;
    }
    const specs = row.map((): string | null => null);
    cells.forEach((cell, k) => {
      if (!cell.explicit) return;
      const left =
        !!visible[cell.j] && (k === 0 || (!cells[k - 1]?.explicit && !preambleEdges[cell.j]));
      const right = !!visible[cell.end];
      const spec = fixedCompact
        ? fixedColumn(cell.a, cell.end - cell.j)
        : elasticWrap
          ? column(cell.a, 'X')
          : cell.a;
      specs[cell.j] = (left ? '|' : '') + spec + (right ? '|' : '');
    });
    return specs;
  });
  // TeX reserves the maximum rule width at each aligned column. For a
  // fixed-width layout, account for the actual owning specs (including spans)
  // rather than deducting one rule for every possible table boundary.
  let ruleSlots = width + 1;
  if (fixedCompact) {
    const intervals = Array.from({ length: width }, () => new Map<number, number>());
    for (let i = 0; i < rows.length; i++)
      for (let j = 0; j < width;) {
        const owner = present(owners[i]?.[j]);
        const n = span(at(rows, owner.r, owner.c).colspan);
        const spec = localSpecs[i]?.[j];
        const count = spec
          ? Number(spec.startsWith('|')) + Number(spec.endsWith('|'))
          : Number(j === 0 && preambleEdges[0]) + Number(!!preambleEdges[j + n]);
        const constraints = present(intervals[j]);
        constraints.set(j + n, Math.max(constraints.get(j + n) ?? 0, count));
        j += n;
      }
    const prefix = Array<number>(width + 1).fill(0);
    for (let j = 0; j < width; j++) {
      const start = present(prefix[j]);
      prefix[j + 1] = Math.max(present(prefix[j + 1]), start);
      for (const [end, count] of present(intervals[j]))
        prefix[end] = Math.max(present(prefix[end]), start + count);
    }
    ruleSlots = present(prefix[width]);
  }
  const columns = Array.from(
    { length: width },
    (_, j) =>
      (preambleEdges[j] ? '|' : '') +
      (fixedCompact
        ? fixedColumn(alignAt(j), 1)
        : scopedWide
          ? column(alignAt(j), 'p{' + scopedWidth(1) + '}')
          : wrap
            ? column(alignAt(j), 'X')
            : alignAt(j)),
  );
  // Compress runs of the same fixed-width column specification.
  const cols =
    fixedCompact || elasticWrap
      ? columns
          .reduce((parts: string[], value, j) => {
            if (j > 0 && columns[j - 1] === value) return parts;
            let n = 1;
            while (columns[j + n] === value) n++;
            parts.push(n > 1 ? '*{' + n + '}{' + value + '}' : value);
            return parts;
          }, [])
          .join('')
      : columns.join('');
  let spec = cols + (preambleEdges[width] ? '|' : '');
  if (wide && !wrap && !scopedWide) spec = '@{\\extracolsep{\\fill}}' + spec;
  const environment = scopedWide ? 'tabular' : wrap ? 'tabularx' : wide ? 'tabular*' : 'tabular';
  const beginning =
    '\\begin{' +
    environment +
    '}' +
    (environment === 'tabular' ? '' : '{\\linewidth}') +
    '{' +
    spec +
    '}';

  const mergedSpec = (a: Align, n: number, i?: number, j?: number) => {
    if (scoped && edges && i !== undefined && j !== undefined) {
      const cellSpec = fixedCompact
        ? fixedColumn(a, n)
        : scopedWide
          ? column(a, 'p{' + scopedWidth(n) + '}')
          : elasticWrap
            ? column(a, 'X')
            : a;
      return (
        (edges.vertical[i]?.[j] ? '|' : '') +
        cellSpec +
        (j + n === width && edges.vertical[i]?.[j + n] ? '|' : '')
      );
    }
    let cellSpec: string = a;
    if (wrap) {
      // Equal X columns share the page. A spanning paragraph recovers interior
      // padding/rules while keeping the exact target width.
      const length =
        '\\dimexpr(\\linewidth' +
        (baseVertical ? '-' + (width + 1) + '\\arrayrulewidth' : '') +
        ')/' +
        width +
        '*' +
        n +
        '-2\\tabcolsep' +
        (baseVertical && n > 1 ? '+' + (n - 1) + '\\arrayrulewidth' : '') +
        '\\relax';
      cellSpec = column(a, 'p{' + length + '}');
    }
    return grid || verticalOnly ? '|' + cellSpec + '|' : cellSpec;
  };
  function cellTex(cell: Cell, i: number, j: number) {
    const align = cell.align ?? alignAt(j);
    const lines = cell.content.replace(/\r\n?/g, '\n').split('\n');
    let value = lines
      .map(escapeTex)
      .map((s) => {
        if (cell.italic) s = '\\textit{' + s + '}';
        if (cell.bold || (format.header && i === 0)) s = '\\textbf{' + s + '}';
        return s;
      })
      .join('\\\\');
    if (lines.length > 1) {
      // In wrapped columns explicit newlines use paragraph breaks so the text
      // can still wrap naturally; makecell handles natural-width multiline text.
      if (wrap)
        value = lines
          .map(escapeTex)
          .map((s) => {
            if (cell.italic) s = '\\textit{' + s + '}';
            if (cell.bold || (format.header && i === 0)) s = '\\textbf{' + s + '}';
            return s;
          })
          .join('\\newline{}');
      else {
        packages.add('makecell');
        value = '\\makecell[' + align + ']{' + value + '}';
      }
    }
    if (scopedWide && !wrap && !fixedCompact) value = '\\mbox{' + value + '}';
    if (span(cell.rowspan) > 1) {
      packages.add('multirow');
      value = '\\multirow{' + span(cell.rowspan) + '}{' + (wrap ? '=' : '*') + '}{' + value + '}';
    }
    const local = localSpecs[i];
    if (local) {
      const spec = local[j];
      return spec
        ? '\\multicolumn{' + span(cell.colspan) + '}{' + spec + '}{' + value + '}'
        : value;
    }
    if (
      explicitRow(i) ||
      span(cell.colspan) > 1 ||
      (cell.align !== undefined && cell.align !== alignAt(j))
    ) {
      value =
        '\\multicolumn{' +
        span(cell.colspan) +
        '}{' +
        mergedSpec(align, span(cell.colspan), i, j) +
        '}{' +
        value +
        '}';
    }
    return value;
  }
  function rowRule(after: number, full: string, partial: string) {
    const available = Array.from({ length: width }, (_, c) => {
      const p = owners[after]?.[c];
      return !p || p.r + span(at(rows, p.r, p.c).rowspan) - 1 <= after;
    });
    if (available.every(Boolean)) return full;
    const ranges: string[] = [];
    for (let j = 0; j < width; j++)
      if (available[j]) {
        const start = j;
        while (available[j + 1]) j++;
        ranges.push(partial + '{' + (start + 1) + '-' + (j + 1) + '}');
      }
    return ranges.join(' ');
  }
  const scopedRule = (boundary: number) => {
    const enabled = edges?.horizontal[boundary] ?? [];
    if (enabled.length && enabled.every(Boolean)) return '\\hline';
    const ranges: string[] = [];
    for (let j = 0; j < enabled.length; j++)
      if (enabled[j]) {
        const start = j;
        while (enabled[j + 1]) j++;
        ranges.push('\\cline{' + (start + 1) + '-' + (j + 1) + '}');
      }
    return ranges.join(' ');
  };
  const texRows: string[] = [];
  const fullRule = grid || renderStyle === 'rows';
  if (scoped) {
    const rule = scopedRule(0);
    if (rule) texRows.push(rule);
  } else if (booktabs) texRows.push('\\toprule');
  else if (fullRule) texRows.push('\\hline');
  for (let i = 0; i < rows.length; i++) {
    const values: string[] = [];
    for (let j = 0; j < width;) {
      const p = present(owners[i]?.[j]);
      const anchor = at(rows, p.r, p.c);
      const n = span(anchor.colspan);
      if (i === p.r) values.push(cellTex(anchor, i, j));
      else if (localSpecs[i]) {
        const spec = localSpecs[i]?.[j];
        values.push(spec ? '\\multicolumn{' + n + '}{' + spec + '}{}' : '');
      } else
        values.push(
          explicitRow(i) || n > 1
            ? '\\multicolumn{' + n + '}{' + mergedSpec(anchor.align ?? alignAt(j), n, i, j) + '}{}'
            : '',
        );
      j += n;
    }
    texRows.push(values.join(' & ') + ' \\\\');
    const rule = scoped
      ? scopedRule(i + 1)
      : fullRule
        ? rowRule(i, '\\hline', '\\cline')
        : format.header && i === 0
          ? rowRule(i, booktabs ? '\\midrule' : '\\hline', booktabs ? '\\cmidrule' : '\\cline')
          : '';
    if (rule) texRows.push(rule);
  }
  if (booktabs && !scoped) texRows.push('\\bottomrule');
  // Reserve enough nominal row height for multirow's explicit line breaks.
  // Scope the adjustment to this table, leaving surrounding tables unchanged.
  const stretch = Math.max(
    1,
    ...rows.flatMap((row) =>
      row
        .filter((cell) => span(cell.rowspan) > 1)
        .map((cell) =>
          Math.max(1.25, (1.25 * cell.content.split(/\r\n?|\n/).length) / span(cell.rowspan)),
        ),
    ),
  );
  const rawBody = [beginning, ...texRows, '\\end{' + environment + '}'].join('\n');
  const tableBody = fixedCompact
    ? '{\\def' +
      fixedSize +
      '{' +
      '\\dimexpr(\\linewidth-' +
      ruleSlots +
      '\\arrayrulewidth)/' +
      width +
      '-2\\tabcolsep\\relax' +
      '}%\n' +
      rawBody +
      '%\n}'
    : rawBody;
  const body =
    stretch > 1
      ? '{\\renewcommand{\\arraystretch}{' + stretch.toFixed(3) + '}%\n' + tableBody + '%\n}'
      : tableBody;
  const tex = caption
    ? [
        '\\begin{table}[htbp]',
        '\\centering',
        '\\caption{' + escapeTex(caption) + '}',
        label ? '\\label{' + label + '}' : '',
        body,
        '\\end{table}',
      ]
        .filter(Boolean)
        .join('\n')
    : wide
      ? '\\noindent' + body
      : body;
  const list = [...packages].sort();
  const version = isAdvanced(rows, format) ? 2 : 1;
  const model: TableModel = {
    version,
    name,
    environment,
    rows,
    format,
    ...(version === 2 ? { packages: list } : {}),
  };
  return { model, tex, packages: list };
}
