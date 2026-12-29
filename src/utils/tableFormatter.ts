/**
 * Pure, Monaco-free helpers for parsing, formatting and editing GFM Markdown
 * tables. The Markdown source text is always the single source of truth; these
 * helpers read a table block out of the source and produce new text / cursor
 * targets that the editor layer applies via `executeEdits`.
 *
 * Kept side-effect free (no Monaco imports) so it can be unit-tested in
 * isolation, mirroring `markdownToolbarActions.ts`.
 */

export type Align = 'none' | 'left' | 'center' | 'right';

export interface ParsedTable {
  /** Header cell texts (source form: pipes kept escaped as `\|`). */
  header: string[];
  /** Per-column alignment, normalized to the header column count. */
  alignments: Align[];
  /** Body rows, each normalized to the header column count. */
  rows: string[][];
}

// ---------------------------------------------------------------------------
// Display width (CJK and combining-mark aware fallback)
// ---------------------------------------------------------------------------

/**
 * Measures the rendered width of a text string in arbitrary consistent units
 * (monospace columns for the pure fallback, or CSS pixels when backed by a
 * live Canvas measurer using the editor's actual font).
 */
export type TextWidthMeasurer = (text: string) => number;

/**
 * Zero-width Unicode general categories: nonspacing combining marks (including
 * Devanagari vowel signs, virama, anusvara, nukta, and NFD dakuten), enclosing
 * marks, format chars (ZWJ/ZWNJ/BOM/bidi), and control chars.
 */
const ZERO_WIDTH_CATEGORY_RE = /^[\p{Mn}\p{Me}\p{Cf}\p{Cc}]$/u;

function isZeroWidthChar(ch: string, cp: number): boolean {
  if (
    (cp >= 0x1160 && cp <= 0x11ff) || // Hangul Jamo medial vowels & trailing consonants
    (cp >= 0xd7b0 && cp <= 0xd7ff) || // Hangul Jamo Extended-B
    (cp >= 0xfe00 && cp <= 0xfe0f) || // Variation Selectors
    (cp >= 0xe0100 && cp <= 0xe01ef) // Variation Selectors Supplement
  ) {
    return true;
  }
  return ZERO_WIDTH_CATEGORY_RE.test(ch);
}

/** Extended pictographic or regional indicator (emoji graphemes render wide). */
const EMOJI_GRAPHEME_RE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]{2}/u;

interface GraphemeSegmenter {
  segment(input: string): Iterable<{ segment: string }>;
}

type IntlWithSegmenter = typeof Intl & {
  Segmenter?: new (
    locales?: string | string[],
    options?: { granularity: 'grapheme' | 'word' | 'sentence' },
  ) => GraphemeSegmenter;
};

const SegmenterCtor =
  typeof Intl !== 'undefined' ? (Intl as IntlWithSegmenter).Segmenter : undefined;

const graphemeSegmenter: GraphemeSegmenter | null =
  typeof SegmenterCtor === 'function'
    ? new SegmenterCtor(undefined, { granularity: 'grapheme' })
    : null;

/**
 * Whether a code point is rendered as a full / wide glyph in a monospace font.
 * Used as the pure fallback when live font metrics are unavailable.
 */
function isWideChar(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo (leading consonants)
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) || // CJK radicals .. CJK symbols & punct
    (cp >= 0x3041 && cp <= 0x33ff) || // Hiragana, Katakana, Bopomofo, Hangul Compat Jamo, CJK
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Ext A
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0xa000 && cp <= 0xa4cf) || // Yi
    (cp >= 0xa960 && cp <= 0xa97f) || // Hangul Jamo Extended-A
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul Syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0xfe10 && cp <= 0xfe19) || // Vertical Forms
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK Compatibility Forms
    (cp >= 0xfe50 && cp <= 0xfe6b) || // Small Form Variants
    (cp >= 0xff00 && cp <= 0xff60) || // Fullwidth Forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) || // Emoji (treated as wide)
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK Ext B+
  );
}

function codePointsWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (isZeroWidthChar(ch, cp)) continue;
    w += isWideChar(cp) ? 2 : 1;
  }
  return w;
}

/**
 * Visual width of a string in monospace columns (wide chars and emoji
 * graphemes count as 2, combining/zero-width marks count as 0, narrow chars
 * count as 1).
 */
export function displayWidth(s: string): number {
  if (!s) return 0;
  if (!graphemeSegmenter) return codePointsWidth(s);

  let w = 0;
  for (const { segment } of graphemeSegmenter.segment(s)) {
    // Emoji sequences (ZWJ families, flags, skin-tone modifiers, VS16 hearts)
    // render as a single wide glyph rather than the sum of their code points.
    if (EMOJI_GRAPHEME_RE.test(segment)) {
      w += 2;
      continue;
    }
    w += codePointsWidth(segment);
  }
  return w;
}

// ---------------------------------------------------------------------------
// Row / cell tokenizing
// ---------------------------------------------------------------------------

/**
 * Split a table row into trimmed cell texts. Escaped pipes (`\|`) stay inside
 * the cell; a single leading and trailing pipe are stripped.
 */
export function splitCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

/** Escape raw pipes for safe insertion into a single table cell. */
export function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/** Inverse of {@link escapeCell} for display in an editor field. */
export function unescapeCell(text: string): string {
  return text.replace(/\\\|/g, '|');
}

function parseAlign(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(':');
  const right = c.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return 'none';
}

/** A line whose cells are all `:?-+:?` (the header/body delimiter row). */
export function isTableSeparatorLine(line: string): boolean {
  if (!line.includes('-')) return false;
  const cells = splitCells(line);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-+:?$/.test(c.trim()));
}

/** A non-empty line that contains at least one pipe (candidate table line). */
export function isPipeRow(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && t.includes('|');
}

// ---------------------------------------------------------------------------
// Block detection & parsing
// ---------------------------------------------------------------------------

/**
 * Given a 1-based cursor line, expand over contiguous pipe rows to find the
 * enclosing table block. Returns 1-based inclusive `{ start, end }` line
 * numbers, or null if the cursor is not inside a valid table (must have a
 * separator on its second line).
 */
export function findTableBlock(
  lines: string[],
  cursorLine: number,
): { start: number; end: number } | null {
  const idx = cursorLine - 1;
  if (idx < 0 || idx >= lines.length) return null;
  if (!isPipeRow(lines[idx])) return null;

  let start = idx;
  while (start - 1 >= 0 && isPipeRow(lines[start - 1])) start--;
  let end = idx;
  while (end + 1 < lines.length && isPipeRow(lines[end + 1])) end++;

  if (end - start < 1) return null; // need header + separator
  if (!isTableSeparatorLine(lines[start + 1])) return null;

  return { start: start + 1, end: end + 1 };
}

function padRowArray(arr: string[], n: number): string[] {
  const out = arr.slice(0, n);
  while (out.length < n) out.push('');
  return out;
}

function padAlign(arr: Align[], n: number): Align[] {
  const out = arr.slice(0, n);
  while (out.length < n) out.push('none');
  return out;
}

function columnCount(t: { header: string[]; alignments: Align[]; rows: string[][] }): number {
  return Math.max(
    t.header.length,
    t.alignments.length,
    ...t.rows.map((r) => r.length),
    1,
  );
}

/** Parse the lines of a table block (header, separator, body...) into a model. */
export function parseTableBlock(blockLines: string[]): ParsedTable {
  const header = splitCells(blockLines[0] ?? '');
  const alignments = splitCells(blockLines[1] ?? '').map(parseAlign);
  const rows = blockLines.slice(2).map(splitCells);
  const n = columnCount({ header, alignments, rows });
  return {
    header: padRowArray(header, n),
    alignments: padAlign(alignments, n),
    rows: rows.map((r) => padRowArray(r, n)),
  };
}

// ---------------------------------------------------------------------------
// Serialization (pretty-printing)
// ---------------------------------------------------------------------------

interface UnitMetrics {
  measure: TextWidthMeasurer;
  space: number;
  hyphen: number;
  colon: number;
}

function resolveMetrics(measureWidth?: TextWidthMeasurer): UnitMetrics {
  const fn = measureWidth ?? displayWidth;
  const space = fn(' ');
  const hyphen = fn('-');
  const colon = fn(':');
  if (
    !Number.isFinite(space) ||
    space <= 0 ||
    !Number.isFinite(hyphen) ||
    hyphen <= 0 ||
    !Number.isFinite(colon) ||
    colon <= 0
  ) {
    return { measure: displayWidth, space: 1, hyphen: 1, colon: 1 };
  }
  return { measure: fn, space, hyphen, colon };
}

function minSeparatorText(align: Align): string {
  switch (align) {
    case 'left':
      return ':--';
    case 'right':
      return '--:';
    case 'center':
      return ':-:';
    default:
      return '---';
  }
}

function applyCellPadding(cell: string, pad: number, align: Align): string {
  if (pad <= 0) return cell;
  if (align === 'right') return ' '.repeat(pad) + cell;
  if (align === 'center') {
    const left = Math.floor(pad / 2);
    return ' '.repeat(left) + cell + ' '.repeat(pad - left);
  }
  return cell + ' '.repeat(pad);
}

function buildSeparatorCell(targetSpan: number, align: Align, m: UnitMetrics): string {
  switch (align) {
    case 'left': {
      const dashes = Math.max(2, Math.round((targetSpan - m.colon) / m.hyphen));
      return ':' + '-'.repeat(dashes);
    }
    case 'right': {
      const dashes = Math.max(2, Math.round((targetSpan - m.colon) / m.hyphen));
      return '-'.repeat(dashes) + ':';
    }
    case 'center': {
      const dashes = Math.max(1, Math.round((targetSpan - 2 * m.colon) / m.hyphen));
      return ':' + '-'.repeat(dashes) + ':';
    }
    default: {
      const dashes = Math.max(3, Math.round(targetSpan / m.hyphen));
      return '-'.repeat(dashes);
    }
  }
}

/**
 * Render a parsed table back to Markdown, padding columns and encoding
 * alignment in the separator row (min 3 chars per delimiter).
 *
 * Accepts an optional `measureWidth` (e.g. Canvas font metrics). Each column's
 * target pipe position is computed from the cumulative width from line start so
 * per-column ±0.5-space rounding residuals are compensated in subsequent columns
 * instead of drifting across trailing pipes.
 * Idempotent: serialize(parse(serialize(x, m)), m) === serialize(x, m).
 */
export function serializeTable(
  table: ParsedTable,
  measureWidth?: TextWidthMeasurer,
): string {
  const m = resolveMetrics(measureWidth);
  const n = columnCount(table);
  const header = padRowArray(table.header, n);
  const alignments = padAlign(table.alignments, n);
  const rows = table.rows.map((r) => padRowArray(r, n));

  const dataRows = [header, ...rows];
  const dataLines = dataRows.map(() => '| ');
  let sepLine = '| ';

  for (let c = 0; c < n; c++) {
    const align = alignments[c];
    const suffix = c < n - 1 ? ' | ' : ' |';

    // Measure cumulative widths from line start for every row at column c so
    // any rounding error from earlier columns is absorbed in this column.
    const rawEnds = dataRows.map((row, r) => m.measure(dataLines[r] + row[c]));
    const sepStart = m.measure(sepLine);
    const sepMinEnd = m.measure(sepLine + minSeparatorText(align));

    let targetEnd = sepMinEnd;
    for (const end of rawEnds) {
      if (end > targetEnd) targetEnd = end;
    }

    for (let r = 0; r < dataRows.length; r++) {
      const pad = Math.max(0, Math.round((targetEnd - rawEnds[r]) / m.space));
      dataLines[r] += applyCellPadding(dataRows[r][c], pad, align) + suffix;
    }

    const sepCell = buildSeparatorCell(targetEnd - sepStart, align, m);
    sepLine += sepCell + suffix;
  }

  return [dataLines[0], sepLine, ...dataLines.slice(1)].join('\n');
}

// ---------------------------------------------------------------------------
// Cursor / cell geometry (1-based Monaco columns)
// ---------------------------------------------------------------------------

/** Character indices (0-based) of unescaped pipes in a line. */
function pipeIndices(line: string): number[] {
  const idx: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] === '|') idx.push(i);
  }
  return idx;
}

/** Number of cells between the outer pipes of a row (0 if not a pipe row). */
export function getCellCount(line: string): number {
  const pipes = pipeIndices(line);
  return pipes.length >= 2 ? pipes.length - 1 : 0;
}

/**
 * Which cell (0-based) a 1-based Monaco column falls in, clamped to the row's
 * cell range. Returns -1 if the line has no cells.
 */
export function getCellIndexAtColumn(line: string, column: number): number {
  const pipes = pipeIndices(line);
  const cellCount = pipes.length >= 2 ? pipes.length - 1 : 0;
  if (cellCount === 0) return -1;
  const offset = column - 1;
  let before = 0;
  for (const p of pipes) {
    if (p < offset) before++;
    else break;
  }
  const index = before - 1;
  if (index < 0) return 0;
  if (index >= cellCount) return cellCount - 1;
  return index;
}

/**
 * The selectable content span (1-based start/end columns) of a cell. For an
 * empty cell, start === end (a caret position just inside the cell).
 */
export function getCellContentRange(
  line: string,
  cellIndex: number,
): { startColumn: number; endColumn: number } | null {
  const pipes = pipeIndices(line);
  const cellCount = pipes.length >= 2 ? pipes.length - 1 : 0;
  if (cellIndex < 0 || cellIndex >= cellCount) return null;

  const segStart = pipes[cellIndex] + 1;
  const segEnd = pipes[cellIndex + 1]; // exclusive (the next pipe)

  let s = segStart;
  while (s < segEnd && line[s] === ' ') s++;
  let e = segEnd;
  while (e > s && line[e - 1] === ' ') e--;

  if (s >= e) {
    // Empty cell: caret right after the leading pad space.
    const caret = Math.min(segStart + 1, segEnd);
    return { startColumn: caret + 1, endColumn: caret + 1 };
  }
  return { startColumn: s + 1, endColumn: e + 1 };
}

// ---------------------------------------------------------------------------
// Row helpers (for Enter / Tab editing)
// ---------------------------------------------------------------------------

/** True if every cell in the row is blank. */
export function isRowEmpty(line: string): boolean {
  return splitCells(line).every((c) => c.trim() === '');
}

/** A blank table row with `colCount` single-space cells, e.g. `| | | |`. */
export function makeEmptyRow(colCount: number): string {
  const n = Math.max(colCount, 1);
  return '|' + ' |'.repeat(n);
}

/** Column count of a table block from its raw lines (uses header + separator). */
export function getColumnCount(blockLines: string[]): number {
  const header = splitCells(blockLines[0] ?? '');
  const sep = blockLines[1] ? splitCells(blockLines[1]) : [];
  return Math.max(header.length, sep.length, 1);
}

// ---------------------------------------------------------------------------
// Structural operations (used by row/column ops and the spreadsheet editor)
// ---------------------------------------------------------------------------

function clone(table: ParsedTable): ParsedTable {
  return {
    header: [...table.header],
    alignments: [...table.alignments],
    rows: table.rows.map((r) => [...r]),
  };
}

/** Insert a blank body row at `index` (clamped). */
export function insertRow(table: ParsedTable, index: number): ParsedTable {
  const t = clone(table);
  const n = columnCount(t);
  const at = Math.max(0, Math.min(index, t.rows.length));
  t.rows.splice(at, 0, new Array(n).fill(''));
  return t;
}

/** Delete the body row at `index` (no-op if out of range). */
export function deleteRow(table: ParsedTable, index: number): ParsedTable {
  const t = clone(table);
  if (index >= 0 && index < t.rows.length) t.rows.splice(index, 1);
  return t;
}

/** Move the body row at `from` to `to` (both clamped). */
export function moveRow(table: ParsedTable, from: number, to: number): ParsedTable {
  const t = clone(table);
  if (from < 0 || from >= t.rows.length) return t;
  const clampedTo = Math.max(0, Math.min(to, t.rows.length - 1));
  const [row] = t.rows.splice(from, 1);
  t.rows.splice(clampedTo, 0, row);
  return t;
}

/** Insert a blank column at `index` (clamped) across header, separator, rows. */
export function insertColumn(table: ParsedTable, index: number): ParsedTable {
  const t = clone(table);
  const n = columnCount(t);
  const at = Math.max(0, Math.min(index, n));
  t.header.splice(at, 0, '');
  t.alignments.splice(at, 0, 'none');
  t.rows.forEach((r) => r.splice(at, 0, ''));
  return t;
}

/** Delete the column at `index` (no-op if it would leave zero columns). */
export function deleteColumn(table: ParsedTable, index: number): ParsedTable {
  const t = clone(table);
  const n = columnCount(t);
  if (index < 0 || index >= n || n <= 1) return t;
  t.header.splice(index, 1);
  t.alignments.splice(index, 1);
  t.rows.forEach((r) => r.splice(index, 1));
  return t;
}

/** Move the column at `from` to `to` (both clamped). */
export function moveColumn(table: ParsedTable, from: number, to: number): ParsedTable {
  const t = clone(table);
  const n = columnCount(t);
  if (from < 0 || from >= n) return t;
  const clampedTo = Math.max(0, Math.min(to, n - 1));
  const move = <T>(arr: T[]) => {
    const [v] = arr.splice(from, 1);
    arr.splice(clampedTo, 0, v);
  };
  move(t.header);
  move(t.alignments);
  t.rows.forEach((r) => move(r));
  return t;
}

/**
 * Format the table block containing the given 1-based cursor line.
 * Returns the 1-based block range and the formatted Markdown text, or null if
 * the cursor is not inside a table.
 */
export function formatTableAtLine(
  lines: string[],
  cursorLine: number,
  measureWidth?: TextWidthMeasurer,
): { start: number; end: number; text: string } | null {
  const block = findTableBlock(lines, cursorLine);
  if (!block) return null;
  const blockLines = lines.slice(block.start - 1, block.end);
  const text = serializeTable(parseTableBlock(blockLines), measureWidth);
  return { start: block.start, end: block.end, text };
}

// ---------------------------------------------------------------------------
// Source mapping for preview-side editing (#1/#2/#3/#9)
// ---------------------------------------------------------------------------

/**
 * Enumerate every table block in document order. Returns 1-based inclusive
 * `{ start, end }` ranges. The Nth entry corresponds to the Nth `<table>` the
 * Markdown renderer emits, which is how preview cells map back to source.
 */
export function findAllTableBlocks(lines: string[]): { start: number; end: number }[] {
  const blocks: { start: number; end: number }[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!isPipeRow(lines[i])) {
      i++;
      continue;
    }
    let end = i;
    while (end + 1 < lines.length && isPipeRow(lines[end + 1])) end++;
    if (end - i >= 1 && isTableSeparatorLine(lines[i + 1])) {
      blocks.push({ start: i + 1, end: end + 1 });
    }
    i = end + 1;
  }
  return blocks;
}

/** Parse the Nth table block out of full document content (0-based index). */
function getBlockTable(content: string, blockIndex: number) {
  const lines = content.split(/\r?\n/);
  const blocks = findAllTableBlocks(lines);
  const block = blocks[blockIndex];
  if (!block) return null;
  return { lines, block, table: parseTableBlock(lines.slice(block.start - 1, block.end)) };
}

/** Parsed model of the Nth table (cells in source form), or null. */
export function getParsedTable(content: string, blockIndex: number): ParsedTable | null {
  return getBlockTable(content, blockIndex)?.table ?? null;
}

/**
 * Replace the Nth table block wholesale with a serialized (formatted) version
 * of `table`, returning the full updated content. Used by the spreadsheet
 * editor's explicit "Apply" — reformatting on an explicit action is fine.
 */
export function applyTableReplace(
  content: string,
  blockIndex: number,
  table: ParsedTable,
  measureWidth?: TextWidthMeasurer,
): string | null {
  const lines = content.split(/\r?\n/);
  const blocks = findAllTableBlocks(lines);
  const block = blocks[blockIndex];
  if (!block) return null;
  const serialized = serializeTable(table, measureWidth).split('\n');
  const before = lines.slice(0, block.start - 1);
  const after = lines.slice(block.end);
  return [...before, ...serialized, ...after].join(detectEol(content));
}

// Editing one cell must not rewrite every line ending in the document: lines
// are split on /\r?\n/, so rejoining with a bare '\n' silently converted CRLF
// files to LF (the whole file shows as modified in diffs). Mixed-EOL content
// collapses to the first EOL found, which is the usual editor convention.
function detectEol(content: string): string {
  return content.includes('\r\n') ? '\r\n' : '\n';
}

/** Body-row count and column count of the Nth table, or null. */
export function getTableDimensions(
  content: string,
  blockIndex: number,
): { rows: number; cols: number } | null {
  const parsed = getBlockTable(content, blockIndex);
  if (!parsed) return null;
  return { rows: parsed.table.rows.length, cols: parsed.table.header.length };
}

/**
 * Raw (unescaped) text of a cell in the Nth table. `row === -1` is the header
 * row; body rows are 0-based. Returns null if the coordinates are out of range.
 */
export function getCellText(
  content: string,
  blockIndex: number,
  row: number,
  col: number,
): string | null {
  const parsed = getBlockTable(content, blockIndex);
  if (!parsed) return null;
  const cells = row === -1 ? parsed.table.header : parsed.table.rows[row];
  if (!cells || col < 0 || col >= cells.length) return null;
  return unescapeCell(cells[col]);
}

/**
 * Replace the content between the cell's surrounding pipes with ` text `,
 * leaving every other cell on the line byte-for-byte unchanged. Returns null if
 * the line has no such cell.
 */
export function replaceCellInLine(
  line: string,
  cellIndex: number,
  escapedText: string,
): string | null {
  const pipes = pipeIndices(line);
  if (pipes.length < 2 || cellIndex < 0 || cellIndex >= pipes.length - 1) return null;
  const start = pipes[cellIndex] + 1;
  const end = pipes[cellIndex + 1];
  return line.slice(0, start) + ' ' + escapedText + ' ' + line.slice(end);
}

/**
 * Write `rawText` into a cell of the Nth table and return the full updated
 * document content. Only the edited cell is rewritten — the rest of the table's
 * source formatting is preserved (no reformatting). Returns null if the
 * coordinates are out of range.
 *
 * Reformatting is intentionally NOT done here: it changes source whitespace
 * without changing the rendered HTML, which would stall the preview's
 * re-render-driven cell navigation. Formatting stays an explicit action (the
 * toolbar button / Ctrl+Shift+L).
 */
export function applyCellEdit(
  content: string,
  blockIndex: number,
  row: number,
  col: number,
  rawText: string,
): string | null {
  const parsed = getBlockTable(content, blockIndex);
  if (!parsed) return null;
  const { lines, block, table } = parsed;

  if (row === -1) {
    if (col < 0 || col >= table.header.length) return null;
  } else if (row < 0 || row >= table.rows.length || col < 0 || col >= table.header.length) {
    return null;
  }

  const lineIdx = row === -1 ? block.start - 1 : block.start + 1 + row;
  const newLine = replaceCellInLine(lines[lineIdx], col, escapeCell(rawText));
  if (newLine === null) return null;
  lines[lineIdx] = newLine;
  return lines.join(detectEol(content));
}

export type NavDir = 'right' | 'left' | 'down' | 'up';

/**
 * Next cell coordinate when navigating a table grid. `row === -1` is the header.
 * Tab wraps to the next/previous row; Enter/arrows stay in the column. Returns
 * null when navigation would leave the table.
 */
export function nextCell(
  row: number,
  col: number,
  rows: number,
  cols: number,
  dir: NavDir,
): { row: number; col: number } | null {
  switch (dir) {
    case 'right': {
      if (col < cols - 1) return { row, col: col + 1 };
      const nr = row + 1;
      return nr <= rows - 1 ? { row: nr, col: 0 } : null;
    }
    case 'left': {
      if (col > 0) return { row, col: col - 1 };
      const pr = row - 1;
      return pr >= -1 ? { row: pr, col: cols - 1 } : null;
    }
    case 'down': {
      const nr = row + 1;
      return nr <= rows - 1 ? { row: nr, col } : null;
    }
    case 'up': {
      const pr = row - 1;
      return pr >= -1 ? { row: pr, col } : null;
    }
  }
}
