/**
 * Browser Canvas-backed text width measurer for Markdown table alignment.
 *
 * Monospace editor fonts (e.g. Menlo, Consolas) typically lack glyphs for CJK,
 * Hangul, and Devanagari, so the OS falls back to system fonts whose glyph
 * widths are not an exact 2:1 multiple of an ASCII column (and Devanagari is
 * shaped with combining marks and conjuncts). Estimating each cell's rendered
 * width with the editor's CSS font via Canvas 2D lets table formatting pad to
 * the nearest space width instead of assuming a fixed 2:1 ratio.
 */
import type { TextWidthMeasurer } from './tableFormatter';

export interface FontMetricsSpec {
  fontFamily: string;
  fontSize: number | string;
  fontWeight?: string;
  letterSpacing?: string;
}

type Canvas2DWithLetterSpacing = CanvasRenderingContext2D & {
  letterSpacing?: string;
};

let sharedCanvas: HTMLCanvasElement | null = null;
let lastAppliedCtx: Canvas2DWithLetterSpacing | null = null;
let lastAppliedFont = '';
let lastAppliedLetterSpacing = '';

function getMeasureContext(): Canvas2DWithLetterSpacing | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
  }
  try {
    return sharedCanvas.getContext('2d') as Canvas2DWithLetterSpacing | null;
  } catch {
    return null;
  }
}

function buildCssFont(spec: FontMetricsSpec): string {
  const weight = spec.fontWeight?.trim() || 'normal';
  const size = typeof spec.fontSize === 'number' ? `${spec.fontSize}px` : spec.fontSize.trim();
  return `${weight} ${size} ${spec.fontFamily.trim()}`;
}

function normalizeLetterSpacing(value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'normal' || trimmed === '0px' || trimmed === '0') {
    return '0px';
  }
  return trimmed;
}

/**
 * Create a `TextWidthMeasurer` using Canvas 2D `measureText` with the given
 * CSS font spec. Returns null when Canvas 2D measurement is unavailable (e.g.
 * headless/jsdom tests), allowing callers to fall back to `displayWidth`.
 */
export function createCanvasWidthMeasurer(spec: FontMetricsSpec): TextWidthMeasurer | null {
  if (!spec.fontFamily?.trim()) return null;
  const sizeStr = typeof spec.fontSize === 'number' ? `${spec.fontSize}px` : spec.fontSize?.trim();
  if (!sizeStr) return null;

  const ctx = getMeasureContext();
  if (!ctx) return null;

  const cssFont = buildCssFont(spec);
  const letterSpacing = normalizeLetterSpacing(spec.letterSpacing);

  const applyFont = () => {
    if (
      lastAppliedCtx === ctx &&
      lastAppliedFont === cssFont &&
      lastAppliedLetterSpacing === letterSpacing
    ) {
      return;
    }
    ctx.font = cssFont;
    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = letterSpacing;
    }
    lastAppliedCtx = ctx;
    lastAppliedFont = cssFont;
    lastAppliedLetterSpacing = letterSpacing;
  };

  applyFont();
  const probe = ctx.measureText(' ').width;
  if (!Number.isFinite(probe) || probe <= 0) return null;

  return (text: string): number => {
    if (!text) return 0;
    applyFont();
    return ctx.measureText(text).width;
  };
}

/** Extract computed font metrics from a DOM element (typically Monaco `.view-lines`). */
export function extractFontSpecFromElement(el: Element | null): FontMetricsSpec | null {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return null;
  }
  const style = window.getComputedStyle(el);
  if (!style.fontFamily || !style.fontSize) return null;
  return {
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight || 'normal',
    letterSpacing: style.letterSpacing || 'normal',
  };
}

/**
 * Build a live Canvas width measurer matching the Monaco editor's rendered
 * `.view-lines` font. Returns `undefined` when no editor DOM or Canvas 2D
 * context is available so `tableFormatter` falls back cleanly to `displayWidth`.
 */
export function createEditorWidthMeasurer(
  editorDomNode?: HTMLElement | null,
): TextWidthMeasurer | undefined {
  const target: Element | null =
    editorDomNode?.querySelector('.view-lines') ??
    editorDomNode ??
    (typeof document !== 'undefined' ? document.querySelector('.monaco-editor .view-lines') : null);
  const spec = extractFontSpecFromElement(target);
  if (!spec) return undefined;
  return createCanvasWidthMeasurer(spec) ?? undefined;
}
