import { describe, it, expect } from 'vitest';
import {
  getExportThemeColors,
  getHighlightStyleDataUri,
  generateExportCSS,
  generateTableLayoutCSS,
  deriveCodeBackground,
  generateGithubAlertCSS,
  generateCodeFilenameCSS,
  buildExportHTML,
} from '../exportStyles';

describe('getExportThemeColors', () => {
  it('returns default theme palette when no theme specified', () => {
    const colors = getExportThemeColors();
    expect(colors.backgroundColor).toBe('#ffffff');
    expect(colors.textColor).toBe('#000000');
    expect(colors.linkColor).toBe('#1976d2');
  });

  it('returns dark theme palette for theme="dark"', () => {
    const colors = getExportThemeColors('dark');
    expect(colors.backgroundColor).toBe('#121212');
    expect(colors.textColor).toBe('#ffffff');
    expect(colors.linkColor).toBe('#90caf9');
  });

  it('resolves each non-default theme to its own palette (no exact hex pins — free to tune design)', () => {
    const defaults = getExportThemeColors();
    for (const theme of ['darcula', 'dawn', 'ink'] as const) {
      const colors = getExportThemeColors(theme);
      expect(colors.backgroundColor, theme).not.toBe(defaults.backgroundColor);
      expect(colors.linkColor, theme).not.toBe(defaults.linkColor);
    }
  });
});

describe('getHighlightStyleDataUri', () => {
  it('returns a data URI for light mode', () => {
    const uri = getHighlightStyleDataUri(false);
    expect(uri).toMatch(/^data:text\/css;base64,/);
    const css = atob(uri.replace('data:text/css;base64,', ''));
    expect(css).toContain('#24292f');
  });

  it('returns a data URI for dark mode', () => {
    const uri = getHighlightStyleDataUri(true);
    const css = atob(uri.replace('data:text/css;base64,', ''));
    expect(css).toContain('#e6edf3');
  });
});

describe('generateExportCSS', () => {
  it('includes theme colors in CSS output', () => {
    const colors = getExportThemeColors();
    const css = generateExportCSS(colors);
    expect(css).toContain(colors.backgroundColor);
    expect(css).toContain(colors.textColor);
    expect(css).toContain(colors.borderColor);
    expect(css).toContain(colors.linkColor);
    expect(css).toContain('font-family');
  });

  it('constrains images to fit within parent element', () => {
    const colors = getExportThemeColors();
    const css = generateExportCSS(colors);
    expect(css).toContain('img');
    expect(css).toContain('max-width: 100%');
    expect(css).toContain('height: auto');
  });

  it('scales Mermaid and PlantUML diagrams down to the page width (#683)', () => {
    const css = generateExportCSS(getExportThemeColors());
    expect(css).toMatch(/\.mermaid-diagram svg,\s*\.plantuml-diagram svg\s*\{[^}]*max-width: 100%;[^}]*height: auto;/);
  });

  it('uses auto-wrap as the default table layout', () => {
    const colors = getExportThemeColors();
    const css = generateExportCSS(colors);
    expect(css).toContain('table-layout: auto');
    expect(css).not.toContain('table-layout: fixed');
  });

  // #471: the user-chosen preview font carries into exports; code blocks keep
  // their own monospace font-family rule regardless.
  it('applies a custom body font with the default stack as fallback', () => {
    const colors = getExportThemeColors();
    const css = generateExportCSS(colors, 'auto-wrap', 'Cairo');
    expect(css).toContain('font-family: "Cairo", -apple-system');
    expect(css).toContain("font-family: 'SFMono-Regular', Consolas");
  });

  it('keeps the default sans stack when no font is chosen', () => {
    const colors = getExportThemeColors();
    const css = generateExportCSS(colors);
    expect(css).not.toContain('"Cairo"');
    expect(css).toContain('font-family: -apple-system, BlinkMacSystemFont');
  });

  // #488: GitHub Alerts styling ships with the export so alerts keep their
  // accent colors in standalone HTML/PDF output.
  it('includes GitHub alert rules matching the theme mode', () => {
    const lightCss = generateExportCSS(getExportThemeColors());
    expect(lightCss).toContain('.markdown-alert');
    expect(lightCss).toContain('#0969da'); // note accent (light)

    const darkCss = generateExportCSS(getExportThemeColors('dark'));
    expect(darkCss).toContain('#4493f8'); // note accent (dark)
  });
});

describe('generateGithubAlertCSS', () => {
  it('emits all five variants with the mode-specific accent set', () => {
    const light = generateGithubAlertCSS('', false);
    for (const accent of ['#0969da', '#1a7f37', '#8250df', '#9a6700', '#cf222e']) {
      expect(light).toContain(accent);
    }
    const dark = generateGithubAlertCSS('', true);
    for (const accent of ['#4493f8', '#3fb950', '#ab7df8', '#d29922', '#f85149']) {
      expect(dark).toContain(accent);
    }
  });

  it('scopes selectors with the given prefix', () => {
    const css = generateGithubAlertCSS('.markdown-preview ', false);
    expect(css).toContain('.markdown-preview .markdown-alert');
    expect(css).not.toMatch(/^\s*\.markdown-alert/m);
  });
});

describe('generateTableLayoutCSS', () => {
  // Why these are exhaustive: each mode has a different combination of CSS rules
  // (table-layout, max-width on cells, display:block for scrolling) and getting any of
  // them wrong produces visually broken tables. The asserts pin the mode-defining rules
  // so a future refactor can't silently swap behavior between modes.
  it('emits fixed-width layout with cell max-width: 0 for "equal"', () => {
    const css = generateTableLayoutCSS('equal', '', '#ccc', '#fff');
    expect(css).toContain('table-layout: fixed');
    expect(css).toContain('width: 100%');
    expect(css).toContain('max-width: 0');
  });

  it('emits auto layout with cell wrapping (no max-width: 0) for "auto-wrap"', () => {
    const css = generateTableLayoutCSS('auto-wrap', '', '#ccc', '#fff');
    expect(css).toContain('table-layout: auto');
    expect(css).toContain('width: 100%');
    expect(css).not.toContain('max-width: 0');
  });

  it('keeps whole words as the column minimum and never wraps headers for "auto-wrap" (#575)', () => {
    // `word-break: break-word` would let a column holding only `#322` / `P2`
    // shrink to one character per line next to a long-text column. Cells (and
    // everything inside them, to beat the preview wildcard) must use
    // `word-break: normal` + `overflow-wrap: break-word`, and headers must not
    // wrap so a short CJK header still reserves width for short CJK cells.
    const css = generateTableLayoutCSS('auto-wrap', '.markdown-preview ', '#ccc', '#fff');
    expect(css).not.toContain('word-break: break-word');
    expect(css).toContain('.markdown-preview th, .markdown-preview td, .markdown-preview table *');
    expect(css).toContain('word-break: normal');
    expect(css).toContain('overflow-wrap: break-word');
    expect(css).toMatch(/\.markdown-preview th \{\s*white-space: nowrap;/);
    expect(css).not.toContain('td {\n            white-space: nowrap');
    // Hyphenation points count toward the minimum width, so `Module` would
    // still collapse to `Mod-` / `ule` under the document's `hyphens: auto`.
    expect(css).toContain('hyphens: manual');
  });

  it('pins compact columns to their one-line width only for "auto-wrap" (#575)', () => {
    const css = generateTableLayoutCSS('auto-wrap', '.markdown-preview ', '#ccc', '#fff');
    expect(css).toMatch(
      /\.markdown-preview th\.table-col-compact, \.markdown-preview td\.table-col-compact \{\s*white-space: nowrap;\s*width: 1%;/,
    );
    for (const mode of ['equal', 'auto-scroll'] as const) {
      expect(generateTableLayoutCSS(mode, '', '#ccc', '#fff')).not.toContain('table-col-compact');
    }
  });

  it('emits display:block + overflow-x:auto + white-space:nowrap for "auto-scroll"', () => {
    // white-space: nowrap is what actually triggers the horizontal overflow. Without
    // it cells just wrap at spaces and the table never gets wide enough to scroll.
    const css = generateTableLayoutCSS('auto-scroll', '', '#ccc', '#fff');
    expect(css).toContain('display: block');
    expect(css).toContain('overflow-x: auto');
    expect(css).toContain('table-layout: auto');
    expect(css).toContain('white-space: nowrap');
    expect(css).not.toContain('word-break: break-word');
  });

  it('adds the .markdown-preview wildcard override only when scoped to the preview', () => {
    // The wildcard `.markdown-preview * { max-width: 100%; word-break: break-word }`
    // would (a) clamp the table to the pane and (b) break long words so cells wrap
    // instead of growing. Auto-scroll mode must override BOTH for the preview,
    // otherwise the scrollbar appears but barely scrolls. The export document has
    // no such wildcard so the override would be dead weight.
    const previewCss = generateTableLayoutCSS('auto-scroll', '.markdown-preview ', '#ccc', '#fff');
    expect(previewCss).toContain('.markdown-preview table, .markdown-preview table *');
    expect(previewCss).toContain('max-width: none');
    expect(previewCss).toContain('word-break: normal');
    expect(previewCss).toContain('overflow-wrap: normal');

    const exportCss = generateTableLayoutCSS('auto-scroll', '', '#ccc', '#fff');
    expect(exportCss).not.toContain('max-width: none');
    expect(exportCss).not.toContain('word-break: normal');
  });

  it('scopes selectors with the given prefix', () => {
    const css = generateTableLayoutCSS('equal', '.markdown-preview ', '#ccc', '#fff');
    expect(css).toContain('.markdown-preview table');
    expect(css).toContain('.markdown-preview th');
    expect(css).toContain('.markdown-preview td');
  });

  it('sets no direction in any layout mode so tables follow the document direction (#499)', () => {
    // The reporter reversed the original keep-LTR request: in an RTL document
    // the first Markdown column must sit on the right, so tables simply
    // inherit `dir` from the document root.
    for (const mode of ['equal', 'auto-wrap', 'auto-scroll'] as const) {
      const css = generateTableLayoutCSS(mode, '', '#ccc', '#fff');
      expect(css, mode).not.toContain('direction:');
    }
  });
});

describe('buildExportHTML', () => {
  it('returns a full HTML document with correct structure', () => {
    const html = buildExportHTML('<p>Hello</p>', false);
    // Document structure
    expect(html).toContain('<!DOCTYPE html>');
    // Direction defaults to auto (#499): pure-LTR documents render as before,
    // fully-RTL documents are detected by the HTML engine.
    expect(html).toContain('<html lang="en" dir="auto">');
    expect(html).toContain('<head>');
    expect(html).toContain('</head>');
    expect(html).toContain('<body>');
    expect(html).toContain('</body>');
    // Meta tags
    expect(html).toContain('<meta charset="UTF-8">');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('<title>Markdown Export</title>');
    // Body content embedded
    expect(html).toContain('<p>Hello</p>');
    // Embedded CSS (not CDN)
    expect(html).toContain('<style>');
    // Highlight.js CSS as data URI in link tag
    expect(html).toContain('<link rel="stylesheet" href="data:text/css;base64,');
    // Embedded highlight.js script (self-contained, no CDN)
    expect(html).toContain('<script>');
    expect(html).toContain('highlightAll');
  });

  it('uses dark theme palette colors', () => {
    const html = buildExportHTML('<p>Dark</p>', true, 'dark');
    expect(html).toContain('#121212');
    expect(html).toContain('#ffffff');
  });

  it('honors an explicit tableLayout argument', () => {
    const equal = buildExportHTML('<p>x</p>', false, undefined, 'equal');
    expect(equal).toContain('table-layout: fixed');

    const scroll = buildExportHTML('<p>x</p>', false, undefined, 'auto-scroll');
    expect(scroll).toContain('display: block');
    expect(scroll).toContain('overflow-x: auto');
  });

  // forPrint drives the PDF export path (print -> "Save as PDF"), which was
  // previously untested end to end at this level.
  describe('forPrint option (PDF export path)', () => {
    const forPrint = (body: string) =>
      buildExportHTML(body, false, undefined, undefined, undefined, { forPrint: true });

    it('injects the print-media CSS (@page box and fragmentation hints)', () => {
      const html = forPrint('<p>x</p>');
      expect(html).toContain('@media print');
      expect(html).toContain('@page { margin: 20mm; }');
      expect(html).toContain('break-inside: avoid');
      expect(html).toContain('.page-break { break-before: page; height: 0; }');
      // Plain HTML export must stay free of print CSS.
      expect(buildExportHTML('<p>x</p>', false)).not.toContain('@page');
    });

    it('turns <!-- pagebreak --> markers into .page-break divs (case/whitespace tolerant)', () => {
      const html = forPrint(
        '<p>a</p><!-- pagebreak --><p>b</p><!--PAGEBREAK--><p>c</p><!--  PageBreak  --><p>d</p>',
      );
      expect(html.match(/<div class="page-break"><\/div>/g)?.length).toBe(3);
      expect(html).not.toContain('pagebreak');
      expect(html).not.toContain('PAGEBREAK');
      // Without forPrint the marker passes through untouched (clean HTML export).
      const plain = buildExportHTML('<p>a</p><!-- pagebreak --><p>b</p>', false);
      expect(plain).toContain('<!-- pagebreak -->');
      expect(plain).not.toContain('page-break');
    });

    it('forces the Default theme and light mode regardless of the on-screen theme', () => {
      // Documented in the buildExportHTML docstring: PDF is always exported
      // with the Default (white bg, black text) theme so printed pages stay
      // readable and margins stay white.
      const html = buildExportHTML('<p>x</p>', true, 'dark', undefined, undefined, {
        forPrint: true,
      });
      const defaults = getExportThemeColors();
      const dark = getExportThemeColors('dark');
      expect(html).toContain(defaults.backgroundColor);
      expect(html).not.toContain(dark.backgroundColor);
      // Highlight.js CSS is the light variant even though darkMode=true was passed.
      expect(html).toContain(getHighlightStyleDataUri(false));
      expect(html).not.toContain(getHighlightStyleDataUri(true));
    });
  });

  // #471: the preview font setting reaches both export flavors.
  describe('fontFamily option', () => {
    it('threads the chosen font into the HTML export body CSS', () => {
      const html = buildExportHTML('<p>x</p>', false, undefined, undefined, undefined, {
        fontFamily: 'Amiri',
      });
      expect(html).toContain('"Amiri"');
    });

    it('keeps the chosen font in the PDF (forPrint) export too', () => {
      const html = buildExportHTML('<p>x</p>', false, undefined, undefined, undefined, {
        forPrint: true,
        fontFamily: 'Amiri',
      });
      expect(html).toContain('"Amiri"');
    });

    it('falls back to the default stack when omitted', () => {
      const html = buildExportHTML('<p>x</p>', false);
      expect(html).toContain('font-family: -apple-system, BlinkMacSystemFont');
    });
  });

  // #499: the resolved preview direction reaches both export flavors.
  describe('direction option', () => {
    it('emits dir="rtl" on the root element', () => {
      const html = buildExportHTML('<p>x</p>', false, undefined, undefined, undefined, {
        direction: 'rtl',
      });
      expect(html).toContain('<html lang="en" dir="rtl">');
    });

    it('keeps the direction in the PDF (forPrint) export too', () => {
      const html = buildExportHTML('<p>x</p>', false, undefined, undefined, undefined, {
        forPrint: true,
        direction: 'rtl',
      });
      expect(html).toContain('<html lang="en" dir="rtl">');
    });

    it('keeps code blocks LTR regardless of document direction', () => {
      const html = buildExportHTML('<p>x</p>', false, undefined, undefined, undefined, {
        direction: 'rtl',
      });
      // pre/code rules in generateExportCSS; tables intentionally carry no
      // direction of their own (they follow the document, see above).
      expect(html).toContain('direction: ltr');
      expect(html).toContain('unicode-bidi: isolate');
    });
  });
});

describe('deriveCodeBackground', () => {
  it('tints the text color at 6% for light and 10% for dark palettes', () => {
    expect(deriveCodeBackground({ mode: 'light', text: { primary: '#2d3748' } })).toBe('rgba(45, 55, 72, 0.06)');
    expect(deriveCodeBackground({ mode: 'dark', text: { primary: '#ffffff' } })).toBe('rgba(255, 255, 255, 0.1)');
  });
});

describe('accent table header (previewTableHeader: appBar)', () => {
  it('generateTableLayoutCSS paints th with the header style when given', () => {
    const css = generateTableLayoutCSS('equal', '', '#ccc', '#fff', { background: 'linear-gradient(45deg, #a 30%, #b 90%)', color: '#ffffff' });
    const th = css.match(/\bth \{[^}]*\}/)?.[0] ?? '';
    expect(th).toContain('background: linear-gradient(45deg, #a 30%, #b 90%)');
    expect(th).toContain('color: #ffffff');
    expect(th).not.toContain('#fff;');
  });

  it('getExportThemeColors carries the header for opted-in themes only', () => {
    expect(getExportThemeColors('vivid').tableHeader?.color).toBe('#ffffff');
    expect(getExportThemeColors('default').tableHeader?.background).toBe('#1976d2');
    expect(getExportThemeColors('dark').tableHeader).toBeUndefined();
  });

  it('HTML export uses the accent header, PDF (forPrint) keeps the neutral tint', () => {
    const html = buildExportHTML('<p>x</p>', false, 'vivid', 'equal');
    expect(html).toContain('linear-gradient(45deg, #ff6b35 30%, #f7931e 90%)');
    const pdf = buildExportHTML('<p>x</p>', false, 'vivid', 'equal', undefined, { forPrint: true });
    expect(pdf).not.toContain('linear-gradient(45deg');
    expect(pdf).not.toContain('#1976d2;\n            color');
  });
});

describe('generateCodeFilenameCSS (#534)', () => {
  it('scopes the label rule with the given prefix', () => {
    expect(generateCodeFilenameCSS('')).toMatch(/^\s*pre \.code-filename \{/);
    expect(generateCodeFilenameCSS('.markdown-preview ')).toContain('.markdown-preview pre .code-filename {');
  });

  it('cancels the 16px pre padding so the tab sits in the block corner', () => {
    expect(generateCodeFilenameCSS('')).toContain('margin: -16px 0 12px -16px');
  });

  it('is included in the export stylesheet', () => {
    expect(generateExportCSS(getExportThemeColors())).toContain('pre .code-filename {');
  });
});
