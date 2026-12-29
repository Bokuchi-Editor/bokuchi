import { describe, it, expect } from 'vitest';
import {
  displayWidth,
  splitCells,
  escapeCell,
  isTableSeparatorLine,
  isPipeRow,
  findTableBlock,
  parseTableBlock,
  serializeTable,
  getCellCount,
  getCellIndexAtColumn,
  getCellContentRange,
  isRowEmpty,
  makeEmptyRow,
  getColumnCount,
  insertRow,
  deleteRow,
  moveRow,
  insertColumn,
  deleteColumn,
  moveColumn,
  formatTableAtLine,
  unescapeCell,
  findAllTableBlocks,
  getTableDimensions,
  getCellText,
  applyCellEdit,
  nextCell,
  getParsedTable,
  applyTableReplace,
} from '../tableFormatter';

describe('tableFormatter', () => {
  describe('displayWidth', () => {
    // T-TF-01: ascii counts as 1 per char
    it('T-TF-01: counts ascii as width 1', () => {
      expect(displayWidth('abc')).toBe(3);
    });

    // T-TF-02: CJK counts as 2 per char
    it('T-TF-02: counts CJK as width 2', () => {
      expect(displayWidth('あ')).toBe(2);
      expect(displayWidth('日本語')).toBe(6);
      expect(displayWidth('a日')).toBe(3);
    });

    // T-TF-02b: Korean (Hangul) and Chinese (Simplified/Traditional + punctuation)
    it('T-TF-02b: counts Korean and Chinese characters as width 2', () => {
      expect(displayWidth('한국어')).toBe(6);
      expect(displayWidth('中文測試')).toBe(8);
      expect(displayWidth('、。')).toBe(4);
    });

    // T-TF-02c: Combining marks and zero-width chars do not add width
    it('T-TF-02c: treats combining marks (Devanagari, NFD dakuten, accents) as width 0', () => {
      // NFD Japanese "が" (か + combining voiced mark U+3099) -> width 2, not 3
      expect(displayWidth('か\u3099')).toBe(2);
      // Latin combining acute: e + U+0301 -> width 1
      expect(displayWidth('e\u0301')).toBe(1);
      // Hindi "नमस्ते" = न(1) + म(1) + स(1) + ्(0) + त(1) + े(0) = 4
      expect(displayWidth('नमस्ते')).toBe(4);
      // Hindi "हिन्दी" = ह(1) + ि(1) + न(1) + ्(0) + द(1) + ी(1) = 5
      expect(displayWidth('हिन्दी')).toBe(5);
    });

    // T-TF-02d: Emoji grapheme clusters count as width 2
    it('T-TF-02d: counts multi-codepoint emoji graphemes as width 2', () => {
      expect(displayWidth('😀')).toBe(2);
      expect(displayWidth('🇯🇵')).toBe(2);
      expect(displayWidth('👨‍👩‍👧‍👦')).toBe(2);
      expect(displayWidth('👍🏽')).toBe(2);
    });
  });

  describe('splitCells', () => {
    // T-TF-03: splits and trims outer pipes
    it('T-TF-03: splits a row into trimmed cells', () => {
      expect(splitCells('| a | b | c |')).toEqual(['a', 'b', 'c']);
    });

    // T-TF-04: keeps escaped pipes inside cells
    it('T-TF-04: does not split on escaped pipes', () => {
      expect(splitCells('| a\\|b | c |')).toEqual(['a\\|b', 'c']);
    });
  });

  describe('escapeCell', () => {
    // T-TF-05: escapes pipes and flattens newlines
    it('T-TF-05: escapes pipes and removes newlines', () => {
      expect(escapeCell('a|b')).toBe('a\\|b');
      expect(escapeCell('a\nb')).toBe('a b');
    });
  });

  describe('isTableSeparatorLine / isPipeRow', () => {
    // T-TF-06: recognizes separator rows with alignment markers
    it('T-TF-06: detects separator lines', () => {
      expect(isTableSeparatorLine('| --- | :--: | ---: |')).toBe(true);
      expect(isTableSeparatorLine('| :-- | -- |')).toBe(true);
      expect(isTableSeparatorLine('| a | b |')).toBe(false);
    });

    // T-TF-07: pipe-row heuristic
    it('T-TF-07: detects pipe rows', () => {
      expect(isPipeRow('| a | b |')).toBe(true);
      expect(isPipeRow('plain text')).toBe(false);
      expect(isPipeRow('   ')).toBe(false);
    });
  });

  describe('findTableBlock', () => {
    const lines = [
      'intro',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '| 3 | 4 |',
      '',
      'after',
    ];

    // T-TF-08: finds the block from any row inside it (1-based, inclusive)
    it('T-TF-08: finds block from a body row', () => {
      expect(findTableBlock(lines, 4)).toEqual({ start: 2, end: 5 });
    });

    // T-TF-09: finds block from the header row
    it('T-TF-09: finds block from the header row', () => {
      expect(findTableBlock(lines, 2)).toEqual({ start: 2, end: 5 });
    });

    // T-TF-10: returns null outside a table
    it('T-TF-10: returns null when not in a table', () => {
      expect(findTableBlock(lines, 1)).toBeNull();
      expect(findTableBlock(lines, 7)).toBeNull();
    });

    // T-TF-11: null when there is no separator row
    it('T-TF-11: returns null for pipe rows without a separator', () => {
      const noSep = ['| a | b |', '| c | d |'];
      expect(findTableBlock(noSep, 1)).toBeNull();
    });
  });

  describe('parse + serialize', () => {
    // T-TF-12: round-trips and pads columns
    it('T-TF-12: parses and serializes with padded columns', () => {
      const block = ['| Name | Age |', '| --- | --- |', '| Alice | 30 |'];
      const table = parseTableBlock(block);
      expect(table.header).toEqual(['Name', 'Age']);
      expect(table.rows).toEqual([['Alice', '30']]);

      const out = serializeTable(table);
      expect(out).toBe(
        ['| Name  | Age |', '| ----- | --- |', '| Alice | 30  |'].join('\n'),
      );
    });

    // T-TF-13: preserves alignment markers
    it('T-TF-13: preserves alignment in the separator', () => {
      const block = ['| a | b | c |', '| :--- | :--: | ---: |', '| 1 | 2 | 3 |'];
      const out = serializeTable(parseTableBlock(block));
      const sep = out.split('\n')[1];
      // Columns are 1 char wide but padded to the 3-char minimum.
      expect(sep).toBe('| :-- | :-: | --: |');
    });

    // T-TF-14: pads ragged rows to the header column count
    it('T-TF-14: normalizes ragged rows', () => {
      const block = ['| a | b | c |', '| --- | --- | --- |', '| 1 |'];
      const table = parseTableBlock(block);
      expect(table.rows[0]).toEqual(['1', '', '']);
    });

    // T-TF-14b: the column count is the max over ALL rows, so a body row
    // wider than the header pads the header (and alignments) instead of
    // dropping the extra cells.
    it('T-TF-14b: pads the header when a body row has more columns', () => {
      const block = ['| a |', '| --- |', '| 1 | 2 |'];
      const table = parseTableBlock(block);
      expect(table.header).toEqual(['a', '']);
      expect(table.alignments).toEqual(['none', 'none']);
      expect(table.rows[0]).toEqual(['1', '2']);
    });

    // T-TF-15: serialize is idempotent
    it('T-TF-15: serialize(parse(serialize(x))) === serialize(x)', () => {
      const block = ['| Name | 値 |', '| --- | ---: |', '| Alice | 30 |', '| 太郎 | 7 |'];
      const once = serializeTable(parseTableBlock(block));
      const twice = serializeTable(parseTableBlock(once.split('\n')));
      expect(twice).toBe(once);
    });

    // T-TF-16: aligns CJK content by display width
    it('T-TF-16: aligns columns containing CJK characters', () => {
      const block = ['| 名前 | x |', '| --- | --- |', '| 太郎 | 1 |', '| A | 2 |'];
      const out = serializeTable(parseTableBlock(block));
      const [h, , r1, r2] = out.split('\n');
      // First column width is 4 (名前 / 太郎 = width 4); "A" padded to 4 cols.
      // Second column padded to the 3-char minimum.
      expect(h).toBe('| 名前 | x   |');
      expect(r1).toBe('| 太郎 | 1   |');
      expect(r2).toBe('| A    | 2   |');
    });

    // T-TF-16b: cumulative line-start measurement keeps every vertical pipe
    // aligned within one space width (±0.5 space) across non-2:1 fallback fonts.
    it('T-TF-16b: aligns Japanese, Korean, and Chinese pipe positions from line start', () => {
      const spacePx = 8.43;
      const cjkPx = 14.0;
      const measurePx = (text: string) => {
        let w = 0;
        for (const ch of text) {
          w += displayWidth(ch) === 2 ? cjkPx : spacePx;
        }
        return w;
      };

      const block = [
        '| 言語 | サンプル | メモ |',
        '| --- | :---: | ---: |',
        '| 日本語 | 日本語のテストです | 100 |',
        '| 한국어 | 한국어 테스트입니다 | 200 |',
        '| 中文 | 中文排版测试文本 | 300 |',
        '| English | Hello World | 400 |',
      ];
      const formatted = serializeTable(parseTableBlock(block), measurePx);
      const lines = formatted.split('\n');

      // Measuring from line start prevents rounding residuals from accumulating
      // across columns, so every pipe column stays within one space width.
      const pipeXPositions = lines.map((line) => {
        const xs: number[] = [];
        for (let i = 0; i < line.length; i++) {
          if (line[i] === '|') xs.push(measurePx(line.slice(0, i)));
        }
        return xs;
      });

      const pipeCount = pipeXPositions[0].length;
      for (let p = 0; p < pipeCount; p++) {
        const xs = pipeXPositions.map((row) => row[p]);
        const spread = Math.max(...xs) - Math.min(...xs);
        expect(spread).toBeLessThanOrEqual(spacePx);
      }

      // Idempotent under the same measurer.
      expect(serializeTable(parseTableBlock(lines), measurePx)).toBe(formatted);
    });

    // T-TF-16c: Hindi (Devanagari) with proportional shaped glyph widths
    it('T-TF-16c: aligns Hindi (Devanagari) pipe positions using shaped pixel widths', () => {
      const spacePx = 8.43;
      const shapedWidths: Record<string, number> = {
        'भाषा': 29.5,
        'विवरण': 38.2,
        'टिप्पणी': 45.1,
        'हिन्दी': 31.0,
        'यह एक परीक्षण है': 94.6,
        'सही': 23.4,
        'नमस्ते': 37.8,
        'धन्यवाद': 52.3,
      };
      // Measure full line prefixes by substituting known shaped Hindi phrases
      // and counting remaining ASCII characters at `spacePx`.
      const phrases = Object.keys(shapedWidths).sort((a, b) => b.length - a.length);
      const measureHindi = (text: string) => {
        let rest = text;
        let w = 0;
        for (const phrase of phrases) {
          while (rest.includes(phrase)) {
            w += shapedWidths[phrase];
            rest = rest.replace(phrase, '');
          }
        }
        return w + rest.length * spacePx;
      };

      const block = [
        '| भाषा | विवरण | टिप्पणी |',
        '| :--- | :---: | ---: |',
        '| हिन्दी | यह एक परीक्षण है | सही |',
        '| नमस्ते | Test | धन्यवाद |',
        '| English | Test | OK |',
      ];
      const formatted = serializeTable(parseTableBlock(block), measureHindi);
      const lines = formatted.split('\n');

      const pipeXPositions = lines.map((line) => {
        const xs: number[] = [];
        for (let i = 0; i < line.length; i++) {
          if (line[i] === '|') xs.push(measureHindi(line.slice(0, i)));
        }
        return xs;
      });

      const pipeCount = pipeXPositions[0].length;
      for (let p = 0; p < pipeCount; p++) {
        const xs = pipeXPositions.map((row) => row[p]);
        const spread = Math.max(...xs) - Math.min(...xs);
        expect(spread).toBeLessThanOrEqual(spacePx);
      }

      expect(serializeTable(parseTableBlock(lines), measureHindi)).toBe(formatted);
    });

    // T-TF-16e: worst-case multi-column table where independent column padding
    // would accumulate >1 space of drift at the trailing pipe.
    it('T-TF-16e: prevents cumulative pipe drift across many columns', () => {
      const spacePx = 8.43;
      const cjkPx = 14.0;
      const measurePx = (text: string) => {
        let w = 0;
        for (const ch of text) {
          w += displayWidth(ch) === 2 ? cjkPx : spacePx;
        }
        return w;
      };

      // Each 2-char CJK cell is 28px vs 4-char ASCII 33.72px (+2.71px residual
      // if padded independently, which would drift +13.55px over 5 columns).
      const block = [
        '| 名前 | 住所 | 備考 | 担当 | 状態 |',
        '| --- | --- | --- | --- | --- |',
        '| Name | Addr | Note | User | Stat |',
        '| 太郎 | 東京 | 特記 | 佐藤 | 完了 |',
      ];
      const formatted = serializeTable(parseTableBlock(block), measurePx);
      const lines = formatted.split('\n');

      const pipeXPositions = lines.map((line) => {
        const xs: number[] = [];
        for (let i = 0; i < line.length; i++) {
          if (line[i] === '|') xs.push(measurePx(line.slice(0, i)));
        }
        return xs;
      });

      for (let p = 0; p < pipeXPositions[0].length; p++) {
        const xs = pipeXPositions.map((row) => row[p]);
        const spread = Math.max(...xs) - Math.min(...xs);
        expect(spread).toBeLessThanOrEqual(spacePx);
      }
    });

    // T-TF-16d: falls back safely to displayWidth if measurer returns invalid values
    it('T-TF-16d: falls back to displayWidth when measurer returns non-positive/NaN', () => {
      const block = ['| Name | Age |', '| --- | --- |', '| Alice | 30 |'];
      const expected = serializeTable(parseTableBlock(block));
      expect(serializeTable(parseTableBlock(block), () => 0)).toBe(expected);
      expect(serializeTable(parseTableBlock(block), () => Number.NaN)).toBe(expected);
    });
  });

  describe('cell geometry', () => {
    const line = '| abc | de |';

    // T-TF-17: counts cells
    it('T-TF-17: counts cells in a row', () => {
      expect(getCellCount(line)).toBe(2);
      expect(getCellCount('no pipes')).toBe(0);
    });

    // T-TF-18: maps a column to a cell index
    it('T-TF-18: resolves the cell index at a column', () => {
      // "| abc | de |": 'a' is at column 3, 'd' at column 9
      expect(getCellIndexAtColumn(line, 3)).toBe(0);
      expect(getCellIndexAtColumn(line, 9)).toBe(1);
    });

    // T-TF-18b: columns outside the cell span clamp to the edge cells
    it('T-TF-18b: clamps out-of-range columns to the first/last cell', () => {
      // Column 1 sits on the leading pipe, before any cell -> first cell.
      expect(getCellIndexAtColumn(line, 1)).toBe(0);
      // Past the trailing pipe (line is 12 chars wide) -> last cell.
      expect(getCellIndexAtColumn(line, 13)).toBe(1);
      expect(getCellIndexAtColumn(line, 99)).toBe(1);
      // No cells at all -> -1.
      expect(getCellIndexAtColumn('no pipes', 1)).toBe(-1);
    });

    // T-TF-19: returns the trimmed content span of a cell
    it('T-TF-19: returns the content range of a cell', () => {
      // 'abc' occupies columns 3..6 (start inclusive, end exclusive => 3 and 6)
      expect(getCellContentRange(line, 0)).toEqual({ startColumn: 3, endColumn: 6 });
    });

    // T-TF-20: empty cell yields a caret (start === end) placed inside the
    // cell — column 3 is just after "| " so typing lands in the right cell.
    // Pinning the concrete column catches off-by-one drift, which the earlier
    // start===end self-comparison alone could not.
    it('T-TF-20: returns a caret position for an empty cell', () => {
      expect(getCellContentRange('|  | x |', 0)).toEqual({
        startColumn: 3,
        endColumn: 3,
      });
    });
  });

  describe('row helpers', () => {
    // T-TF-21: detects empty rows
    it('T-TF-21: detects empty rows', () => {
      expect(isRowEmpty('|  |  |')).toBe(true);
      expect(isRowEmpty('| a |  |')).toBe(false);
    });

    // T-TF-22: builds an empty row with the given column count
    it('T-TF-22: makes an empty row', () => {
      expect(makeEmptyRow(3)).toBe('| | | |');
      expect(getCellCount(makeEmptyRow(3))).toBe(3);
    });

    // T-TF-23: column count from block lines
    it('T-TF-23: reads column count from a block', () => {
      expect(getColumnCount(['| a | b | c |', '| --- | --- | --- |'])).toBe(3);
    });
  });

  describe('structural operations', () => {
    const table = parseTableBlock([
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '| 3 | 4 |',
    ]);

    // T-TF-24: insertRow
    it('T-TF-24: inserts a blank body row', () => {
      const t = insertRow(table, 1);
      expect(t.rows).toEqual([['1', '2'], ['', ''], ['3', '4']]);
    });

    // T-TF-25: deleteRow
    it('T-TF-25: deletes a body row', () => {
      expect(deleteRow(table, 0).rows).toEqual([['3', '4']]);
    });

    // T-TF-26: moveRow
    it('T-TF-26: moves a body row', () => {
      expect(moveRow(table, 0, 1).rows).toEqual([['3', '4'], ['1', '2']]);
    });

    // T-TF-27: insertColumn
    it('T-TF-27: inserts a blank column', () => {
      const t = insertColumn(table, 1);
      expect(t.header).toEqual(['a', '', 'b']);
      expect(t.alignments).toEqual(['none', 'none', 'none']);
      expect(t.rows[0]).toEqual(['1', '', '2']);
    });

    // T-TF-28: deleteColumn
    it('T-TF-28: deletes a column', () => {
      const t = deleteColumn(table, 0);
      expect(t.header).toEqual(['b']);
      expect(t.rows).toEqual([['2'], ['4']]);
    });

    // T-TF-29: deleteColumn keeps at least one column
    it('T-TF-29: refuses to delete the last column', () => {
      const single = parseTableBlock(['| a |', '| --- |', '| 1 |']);
      expect(deleteColumn(single, 0).header).toEqual(['a']);
    });

    // T-TF-30: moveColumn
    it('T-TF-30: moves a column', () => {
      const t = moveColumn(table, 0, 1);
      expect(t.header).toEqual(['b', 'a']);
      expect(t.rows[0]).toEqual(['2', '1']);
    });
  });

  describe('formatTableAtLine', () => {
    const lines = ['# title', '', '| a | bb |', '| --- | --- |', '| 1 | 2 |', ''];

    // T-TF-31: formats the block at the cursor line
    it('T-TF-31: returns the block range and formatted text', () => {
      const result = formatTableAtLine(lines, 5);
      expect(result).not.toBeNull();
      expect(result!.start).toBe(3);
      expect(result!.end).toBe(5);
      expect(result!.text).toBe(
        ['| a   | bb  |', '| --- | --- |', '| 1   | 2   |'].join('\n'),
      );
    });

    // T-TF-32: null when the cursor is not in a table
    it('T-TF-32: returns null outside a table', () => {
      expect(formatTableAtLine(lines, 1)).toBeNull();
    });
  });

  describe('source mapping (preview editing)', () => {
    const content = [
      '# Doc',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      'between',
      '',
      '| x | y | z |',
      '| --- | --- | --- |',
      '| 7 | 8 | 9 |',
    ].join('\n');

    // T-TF-33: enumerates all table blocks in order
    it('T-TF-33: finds all table blocks', () => {
      expect(findAllTableBlocks(content.split('\n'))).toEqual([
        { start: 3, end: 5 },
        { start: 9, end: 11 },
      ]);
    });

    // T-TF-34: reports dimensions per table
    it('T-TF-34: returns table dimensions', () => {
      expect(getTableDimensions(content, 0)).toEqual({ rows: 1, cols: 2 });
      expect(getTableDimensions(content, 1)).toEqual({ rows: 1, cols: 3 });
      expect(getTableDimensions(content, 2)).toBeNull();
    });

    // T-TF-35: reads header and body cell text
    it('T-TF-35: reads cell text (header row is -1)', () => {
      expect(getCellText(content, 0, -1, 0)).toBe('a');
      expect(getCellText(content, 0, 0, 1)).toBe('2');
      expect(getCellText(content, 1, 0, 2)).toBe('9');
      expect(getCellText(content, 0, 5, 0)).toBeNull();
    });

    // T-TF-36: edits only the targeted cell of the targeted table
    it('T-TF-36: applies a cell edit and leaves the rest intact', () => {
      const out = applyCellEdit(content, 1, 0, 1, 'EIGHT');
      expect(out).not.toBeNull();
      const outLines = out!.split('\n');
      // The first table and surrounding prose are unchanged.
      expect(outLines.slice(0, 8)).toEqual(content.split('\n').slice(0, 8));
      // The second table now carries the new value.
      expect(out).toContain('EIGHT');
      expect(getCellText(out!, 1, 0, 1)).toBe('EIGHT');
      expect(getCellText(out!, 1, 0, 0)).toBe('7');
    });

    // T-TF-37: escapes pipes written from the preview
    it('T-TF-37: escapes pipes on write and unescapes on read', () => {
      const out = applyCellEdit(content, 0, -1, 0, 'a|b')!;
      expect(out).toContain('a\\|b');
      expect(getCellText(out, 0, -1, 0)).toBe('a|b');
    });

    // T-TF-38: unescapeCell
    it('T-TF-38: unescapes pipes', () => {
      expect(unescapeCell('a\\|b')).toBe('a|b');
    });

    // T-TF-39: out-of-range edit returns null
    it('T-TF-39: returns null for an out-of-range edit', () => {
      expect(applyCellEdit(content, 0, 9, 0, 'x')).toBeNull();
      expect(applyCellEdit(content, 5, 0, 0, 'x')).toBeNull();
    });

    // T-TF-39b: edits in place without reformatting the rest of the table
    it('T-TF-39b: replaces only the target cell, preserving other formatting', () => {
      const src = ['| h1 | h2 |', '| --- | --- |', '| a    | 1 |'].join('\n');
      const out = applyCellEdit(src, 0, 0, 1, '2')!;
      const outLines = out.split('\n');
      // Header and separator are byte-identical (no reformat).
      expect(outLines[0]).toBe('| h1 | h2 |');
      expect(outLines[1]).toBe('| --- | --- |');
      // The untouched cell keeps its original padding; only cell (0,1) changed.
      expect(outLines[2]).toBe('| a    | 2 |');
    });

    // T-TF-39c: getParsedTable returns the Nth table's model
    it('T-TF-39c: parses the Nth table', () => {
      const t = getParsedTable(content, 1);
      expect(t).not.toBeNull();
      expect(t!.header).toEqual(['x', 'y', 'z']);
      expect(t!.rows).toEqual([['7', '8', '9']]);
      expect(getParsedTable(content, 9)).toBeNull();
    });

    // T-TF-39d: applyTableReplace serializes the block back, leaving the rest
    it('T-TF-39d: replaces a whole table block with a serialized table', () => {
      const t = getParsedTable(content, 0)!;
      t.rows[0][0] = 'ONE';
      const out = applyTableReplace(content, 0, t)!;
      expect(getCellText(out, 0, 0, 0)).toBe('ONE');
      // The prose and the second table are untouched.
      expect(out).toContain('between');
      expect(getCellText(out, 1, 0, 2)).toBe('9');
      expect(applyTableReplace(content, 9, t)).toBeNull();
    });

    // T-TF-39e: editing one cell of a CRLF document must not rewrite every
    // line ending to LF (the whole file used to show as modified in diffs
    // after a single preview cell edit).
    it('T-TF-39e: applyCellEdit preserves CRLF line endings', () => {
      const src = ['# title', '| h1 | h2 |', '| --- | --- |', '| a | 1 |', 'tail'].join('\r\n');
      const out = applyCellEdit(src, 0, 0, 1, '2')!;
      expect(out).toBe(
        ['# title', '| h1 | h2 |', '| --- | --- |', '| a | 2 |', 'tail'].join('\r\n'),
      );
      expect(out).not.toMatch(/[^\r]\n/); // no lone-LF line breaks remain
    });

    // T-TF-39f: same guarantee for the whole-table replacement path.
    it('T-TF-39f: applyTableReplace preserves CRLF line endings', () => {
      const src = ['before', '| h1 | h2 |', '| --- | --- |', '| a | 1 |', 'after'].join('\r\n');
      const t = getParsedTable(src, 0)!;
      t.rows[0][1] = '2';
      const out = applyTableReplace(src, 0, t)!;
      expect(getCellText(out, 0, 0, 1)).toBe('2');
      expect(out.startsWith('before\r\n')).toBe(true);
      expect(out.endsWith('\r\nafter')).toBe(true);
      expect(out).not.toMatch(/[^\r]\n/);
    });
  });

  describe('nextCell navigation', () => {
    // 2 cols, 2 body rows; row -1 = header
    // T-TF-40: right moves and wraps to next row
    it('T-TF-40: navigates right with row wrap', () => {
      expect(nextCell(-1, 0, 2, 2, 'right')).toEqual({ row: -1, col: 1 });
      expect(nextCell(-1, 1, 2, 2, 'right')).toEqual({ row: 0, col: 0 });
      expect(nextCell(1, 1, 2, 2, 'right')).toBeNull();
    });

    // T-TF-41: left moves and wraps to previous row
    it('T-TF-41: navigates left with row wrap', () => {
      expect(nextCell(0, 0, 2, 2, 'left')).toEqual({ row: -1, col: 1 });
      expect(nextCell(-1, 0, 2, 2, 'left')).toBeNull();
    });

    // T-TF-42: down/up stay in the column and stop at edges
    it('T-TF-42: navigates down and up', () => {
      expect(nextCell(-1, 1, 2, 2, 'down')).toEqual({ row: 0, col: 1 });
      expect(nextCell(1, 1, 2, 2, 'down')).toBeNull();
      expect(nextCell(0, 1, 2, 2, 'up')).toEqual({ row: -1, col: 1 });
      expect(nextCell(-1, 0, 2, 2, 'up')).toBeNull();
    });
  });
});
