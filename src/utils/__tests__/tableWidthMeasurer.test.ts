import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createCanvasWidthMeasurer,
  extractFontSpecFromElement,
  createEditorWidthMeasurer,
} from '../tableWidthMeasurer';

describe('tableWidthMeasurer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('T-TW-01: returns null when Canvas 2D context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(
      createCanvasWidthMeasurer({ fontFamily: 'Menlo, monospace', fontSize: 14 }),
    ).toBeNull();
  });

  it('T-TW-02: measures text with the specified CSS font and letterSpacing', () => {
    const mockCtx = {
      font: '',
      letterSpacing: '0px',
      measureText: vi.fn((text: string) => ({
        width: text === '日本語' ? 42 : text.length * 8.43,
      })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    );

    const measure = createCanvasWidthMeasurer({
      fontFamily: 'Menlo, monospace',
      fontSize: 14,
      fontWeight: '400',
      letterSpacing: '0.5px',
    });

    expect(measure).not.toBeNull();
    expect(measure!('')).toBe(0);
    expect(measure!('日本語')).toBe(42);
    expect(measure!('abc')).toBeCloseTo(25.29, 2);
    expect(mockCtx.font).toBe('400 14px Menlo, monospace');
    expect(mockCtx.letterSpacing).toBe('0.5px');
  });

  it('T-TW-03: returns null when space probe width is zero or non-finite', () => {
    const mockCtx = {
      font: '',
      measureText: vi.fn(() => ({ width: 0 })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    );

    expect(
      createCanvasWidthMeasurer({ fontFamily: 'Menlo', fontSize: '14px' }),
    ).toBeNull();
  });

  it('T-TW-04: extracts computed font spec from a Monaco .view-lines element', () => {
    const editorRoot = document.createElement('div');
    editorRoot.className = 'monaco-editor';
    const viewLines = document.createElement('div');
    viewLines.className = 'view-lines';
    viewLines.style.fontFamily = 'Menlo, monospace';
    viewLines.style.fontSize = '15px';
    viewLines.style.fontWeight = '400';
    editorRoot.appendChild(viewLines);
    document.body.appendChild(editorRoot);

    const spec = extractFontSpecFromElement(viewLines);
    expect(spec).not.toBeNull();
    expect(spec!.fontFamily).toContain('Menlo');
    expect(spec!.fontSize).toBe('15px');

    const mockCtx = {
      font: '',
      letterSpacing: '0px',
      measureText: vi.fn((text: string) => ({ width: text.length * 9 })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    );

    const measurer = createEditorWidthMeasurer(editorRoot);
    expect(measurer).toBeTypeOf('function');
    expect(measurer!('hi')).toBe(18);
  });
});
