import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock highlight.js
vi.mock('highlight.js', () => ({
  default: {
    getLanguage: vi.fn((lang: string) => lang === 'javascript' || lang === 'python' ? {} : null),
    highlight: vi.fn((text: string, { language }: { language: string }) => ({
      value: `<highlighted lang="${language}">${text}</highlighted>`,
    })),
    highlightAuto: vi.fn((text: string) => ({
      value: `<auto-highlighted>${text}</auto-highlighted>`,
    })),
  },
}));

// Mock katex
vi.mock('katex', () => ({
  default: {
    renderToString: vi.fn((tex: string, opts?: { displayMode?: boolean }) => {
      return `<span class="katex${opts?.displayMode ? ' katex-display' : ''}">${tex}</span>`;
    }),
  },
}));
vi.mock('katex/dist/katex.min.css', () => ({}));

// Mock mermaid
vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(),
  },
}));

import {
  createCodeRenderer,
  renderCode,
  parseCodeFenceInfo,
  createTableRenderer,
  contentHasKatex,
  contentHasMermaid,
  processKatex,
  processMermaidBlocks,
  reinitializeMermaid,
} from '../markdownRenderers';

import { marked } from 'marked';
import { displayWidth } from '../tableCompactColumns';
import mermaid from 'mermaid';

const mockRender = vi.mocked(mermaid.render);

describe('parseCodeFenceInfo (language:filename, #534)', () => {
  it('returns nothing for an empty or missing info string', () => {
    expect(parseCodeFenceInfo(undefined)).toEqual({});
    expect(parseCodeFenceInfo('')).toEqual({});
    expect(parseCodeFenceInfo('   ')).toEqual({});
  });

  it('treats a plain word as the language', () => {
    expect(parseCodeFenceInfo('ts')).toEqual({ lang: 'ts' });
  });

  it('splits language and filename at the first colon (paths keep later colons)', () => {
    expect(parseCodeFenceInfo('rb:app.rb')).toEqual({ lang: 'rb', filename: 'app.rb' });
    expect(parseCodeFenceInfo('ts:src/routes/index.ts')).toEqual({ lang: 'ts', filename: 'src/routes/index.ts' });
    expect(parseCodeFenceInfo('yaml:a:b.yml')).toEqual({ lang: 'yaml', filename: 'a:b.yml' });
  });

  it('supports a filename-only block (leading colon) and drops an empty filename', () => {
    expect(parseCodeFenceInfo(':README')).toEqual({ filename: 'README' });
    expect(parseCodeFenceInfo('rb:')).toEqual({ lang: 'rb' });
    expect(parseCodeFenceInfo(':')).toEqual({});
  });

  it('only reads the first whitespace-delimited word (like marked / CommonMark)', () => {
    expect(parseCodeFenceInfo('ts filename="x.ts"')).toEqual({ lang: 'ts' });
    expect(parseCodeFenceInfo('ts:index.ts title')).toEqual({ lang: 'ts', filename: 'index.ts' });
  });
});

describe('renderCode', () => {
  it('highlights a language:filename block by its language and labels it with the filename (#534)', () => {
    const result = renderCode({ text: 'const a = 1;', lang: 'javascript:src/index.js' });
    expect(result).toBe(
      '<pre><span class="code-filename">src/index.js</span><code class="hljs language-javascript"><highlighted lang="javascript">const a = 1;</highlighted></code></pre>'
    );
  });

  it('labels a filename-only block without highlighting', () => {
    const result = renderCode({ text: 'a < b', lang: ':notes.txt' });
    expect(result).toBe('<pre><span class="code-filename">notes.txt</span><code class="hljs">a &lt; b</code></pre>');
  });

  it('labels an unknown-language:filename block and keeps its language class', () => {
    const result = renderCode({ text: 'x', lang: 'unknown-lang:file.foo' });
    expect(result).toContain('<span class="code-filename">file.foo</span>');
    expect(result).toContain('language-unknown-lang');
    expect(result).not.toContain('language-unknown-lang:file.foo');
  });

  it('HTML-escapes the filename label', () => {
    const result = renderCode({ text: 'x', lang: 'javascript:<b>&amp;</b>.js' });
    expect(result).toContain('<span class="code-filename">&lt;b&gt;&amp;amp;&lt;/b&gt;.js</span>');
    expect(result).not.toContain('<b>');
  });

  it('emits no label when no filename is given', () => {
    expect(renderCode({ text: 'x', lang: 'javascript' })).not.toContain('code-filename');
    expect(renderCode({ text: 'x', lang: 'javascript:' })).not.toContain('code-filename');
    expect(renderCode({ text: 'x' })).not.toContain('code-filename');
  });

  it('drops the filename for post-processed languages (mermaid renders a diagram)', () => {
    const result = renderCode({ text: 'graph TD', lang: 'mermaid:flow.mmd' });
    expect(result).toBe('<pre><code class="language-mermaid">graph TD</code></pre>');
  });

  it('returns escaped, unhighlighted output for PlantUML languages (post-processed, #539)', () => {
    for (const lang of ['plantuml', 'puml', 'uml']) {
      const result = renderCode({ text: 'A -> B', lang });
      expect(result).toBe(`<pre><code class="language-${lang}">A -&gt; B</code></pre>`);
    }
  });

  it('keeps PlantUML fences as ordinary code blocks while the PlantUML setting is off', () => {
    // No diagram will replace them, so they must keep the hljs class (copy
    // button, theme styling) and the filename label exactly as on a build
    // without the feature.
    const off = createCodeRenderer({ enablePlantUml: false });
    for (const lang of ['plantuml', 'puml', 'uml']) {
      expect(off({ text: 'A -> B', lang: `${lang}:flow.puml` })).toBe(
        `<pre><span class="code-filename">flow.puml</span><code class="hljs language-${lang}">A -&gt; B</code></pre>`,
      );
    }
    // Mermaid stays post-processed regardless (unchanged behaviour).
    expect(off({ text: 'graph TD', lang: 'mermaid' })).toBe('<pre><code class="language-mermaid">graph TD</code></pre>');
    const on = createCodeRenderer({ enablePlantUml: true });
    expect(on({ text: 'A -> B', lang: 'uml:flow.puml' })).toBe('<pre><code class="language-uml">A -&gt; B</code></pre>');
  });

  it('returns escaped output for mermaid language', () => {
    const result = renderCode({ text: 'graph TD\nA-->B', lang: 'mermaid' });
    expect(result).toContain('class="language-mermaid"');
    expect(result).toContain('A--&gt;B');
    expect(result).not.toContain('hljs');
  });

  it('uses highlight.js for known languages', () => {
    const result = renderCode({ text: 'const a = 1;', lang: 'javascript' });
    expect(result).toContain('hljs');
    expect(result).toContain('language-javascript');
    expect(result).toContain('<highlighted');
  });

  it('does not auto-highlight unknown languages (escapes HTML and emits plain)', async () => {
    const hljs = (await import('highlight.js')).default;
    const autoSpy = vi.mocked(hljs.highlightAuto);
    autoSpy.mockClear();

    const result = renderCode({ text: 'a < b & c', lang: 'unknown-lang' });
    expect(result).toContain('hljs');
    expect(result).toContain('language-unknown-lang');
    expect(result).not.toContain('<auto-highlighted>');
    expect(result).toContain('a &lt; b &amp; c');
    expect(autoSpy).not.toHaveBeenCalled();
  });

  it('does not auto-highlight when no language specified (escapes HTML and emits plain)', async () => {
    const hljs = (await import('highlight.js')).default;
    const autoSpy = vi.mocked(hljs.highlightAuto);
    autoSpy.mockClear();

    const result = renderCode({ text: 'a < b & c' });
    expect(result).toContain('hljs');
    expect(result).not.toContain('language-');
    expect(result).not.toContain('<auto-highlighted>');
    expect(result).toContain('a &lt; b &amp; c');
    expect(autoSpy).not.toHaveBeenCalled();
  });
});

describe('contentHasKatex', () => {
  it('detects inline math', () => {
    expect(contentHasKatex('The value $x^2$ is positive')).toBe(true);
  });

  it('detects display math', () => {
    expect(contentHasKatex('$$E = mc^2$$')).toBe(true);
  });

  it('returns false for no math', () => {
    expect(contentHasKatex('Hello world')).toBe(false);
  });

  it('ignores math inside code blocks', () => {
    expect(contentHasKatex('```\n$x^2$\n```')).toBe(false);
  });

  it('ignores math inside inline code', () => {
    expect(contentHasKatex('Use `$x$` for inline math')).toBe(false);
  });
});

describe('contentHasMermaid', () => {
  it('detects mermaid blocks', () => {
    expect(contentHasMermaid('```mermaid\ngraph TD\nA-->B\n```')).toBe(true);
  });

  it('returns false for no mermaid', () => {
    expect(contentHasMermaid('```javascript\nconst a = 1;\n```')).toBe(false);
  });

  it('returns false for empty content', () => {
    expect(contentHasMermaid('')).toBe(false);
  });

  it('returns consistent results on repeated calls (no global regex lastIndex issue)', () => {
    const content = '```mermaid\ngraph TD\nA-->B\n```';
    // Call multiple times — must always return true
    expect(contentHasMermaid(content)).toBe(true);
    expect(contentHasMermaid(content)).toBe(true);
    expect(contentHasMermaid(content)).toBe(true);
  });
});

describe('contentHasKatex repeated calls', () => {
  it('returns consistent results on repeated calls', () => {
    const content = 'The value $x^2$ is positive';
    expect(contentHasKatex(content)).toBe(true);
    expect(contentHasKatex(content)).toBe(true);
    expect(contentHasKatex(content)).toBe(true);
  });
});

describe('processKatex', () => {
  // processKatex replaces math with placeholders and returns a restore() that
  // swaps the rendered HTML back in (intended to run on marked's output, #354).
  // For these unit tests we restore against the placeholder markdown directly.
  const render = async (input: string) => {
    const { markdown, restore } = await processKatex(input);
    return { markdown, html: restore(markdown) };
  };

  it('replaces math with an inert placeholder (no raw HTML before marked)', async () => {
    const { markdown } = await render('The value $x^2$ is positive');
    // marked must never see KaTeX output, only an alphanumeric placeholder.
    expect(markdown).not.toContain('<span');
    expect(markdown).not.toContain('$');
    expect(markdown).toMatch(/KaTeXmathPLACEHOLDER\d+END/);
  });

  it('renders display math', async () => {
    const { html } = await render('Before $$E = mc^2$$ After');
    expect(html).toContain('katex-display');
    expect(html).toContain('E = mc^2');
    expect(html).toContain('Before');
    expect(html).toContain('After');
  });

  it('renders inline math', async () => {
    const { html } = await render('The value $x^2$ is positive');
    expect(html).toContain('katex');
    expect(html).toContain('x^2');
    expect(html).not.toContain('katex-display');
  });

  it('does not match inline math across paragraph boundaries', async () => {
    const input = '$hogehoge\n\n#タイトル\n\n日本語englishテキスト\n\n500$';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
    expect(contentHasKatex(input)).toBe(false);
  });

  it('does not treat escaped dollar signs as inline math delimiters', async () => {
    const input = '価格は \\$5 から $10 まで';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
    expect(contentHasKatex(input)).toBe(false);
  });

  it('finds valid inline math after an escaped dollar sign', async () => {
    const { html } = await render('価格は \\$5、式は $x$');
    expect(html).toContain('価格は \\$5、式は <span class="katex">x</span>');
    expect(contentHasKatex('価格は \\$5、式は $x$')).toBe(true);
  });

  it('does not treat currency amounts as inline math', async () => {
    const input = '価格は $5 から $10 まで';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
    expect(contentHasKatex(input)).toBe(false);
  });

  it('does not process math inside code blocks', async () => {
    const input = '```\n$x^2$\n```';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
  });

  it('does not process math inside inline code', async () => {
    const input = 'Use `$x$` for math';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
  });

  it('handles both display and inline in the same content', async () => {
    const { html } = await render('Inline $a$ and display $$b$$');
    expect(html).toContain('<span class="katex">a</span>');
    expect(html).toContain('<span class="katex katex-display">b</span>');
  });

  it('does not treat $ in code blocks as math when prose contains a bare ``` (issue #468)', async () => {
    // A bare ``` in prose broke the old fence-pairing regex: the code content
    // was exposed, `$(date)"…echo "$` was rendered as inline math, and internal
    // %%CODEBLOCK_n%% placeholders leaked into the preview.
    const input =
      'コードブロックを開くには ``` を入力します。\n\n' +
      '```bash\necho "$(date)"\n```\n\n```bash\necho "$HOME"\n```\n';
    const { markdown, html } = await render(input);
    expect(markdown).toBe(input);
    expect(html).toBe(input);
    expect(contentHasKatex(input)).toBe(false);
  });

  it('still renders math outside code when the document also has unbalanced fences', async () => {
    const input = 'Fence char: ```\n\n```bash\necho "$HOME"\n```\n\nMath: $x^2$';
    const { html } = await render(input);
    expect(html).toContain('<span class="katex">x^2</span>');
    expect(html).toContain('echo "$HOME"');
    expect(html).not.toContain('CODEBLOCK');
  });

  it('escapes HTML in the katex-error branch (XSS bypasses DOMPurify otherwise)', async () => {
    // When katex.renderToString throws, the raw tex is echoed back inside
    // <span class="katex-error">. restore() splices this HTML in AFTER the
    // DOMPurify pass (see processKatex docstring), so an unescaped tex string
    // would be a sanitization bypass. Same invariant as the mermaid-error test.
    const katexMod = await import('katex');
    vi.mocked(katexMod.default.renderToString).mockImplementationOnce(() => {
      throw new Error('KaTeX parse error');
    });

    const { html } = await render('$<img src=x onerror=alert(1)>$');
    expect(html).toContain('katex-error');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('strips newlines from KaTeX output to prevent table parsing issues', async () => {
    const katexMod = await import('katex');
    const mockRenderToString = vi.mocked(katexMod.default.renderToString);

    // Simulate KaTeX output with newlines (as real KaTeX SVG path data contains)
    mockRenderToString.mockReturnValueOnce(
      '<span class="katex"><svg>\n<path d="c-2.7,0,-7.17,-2.7\n-13.5,-8"/>\n</svg></span>'
    );

    const { html } = await render('$\\sqrt{1}$');
    expect(html).not.toContain('\n');
    expect(html).toContain('<svg><path d="c-2.7,0,-7.17,-2.7-13.5,-8"/></svg>');

    // Restore default mock behavior
    mockRenderToString.mockImplementation((tex: string, opts?: { displayMode?: boolean }) => {
      return `<span class="katex${opts?.displayMode ? ' katex-display' : ''}">${tex}</span>`;
    });
  });
});

describe('processMermaidBlocks', () => {
  beforeEach(() => {
    mockRender.mockReset();
  });

  it('renders mermaid blocks from HTML', async () => {
    mockRender.mockResolvedValue({ svg: '<svg>diagram</svg>', diagramType: 'flowchart' });
    const html = '<pre><code class="language-mermaid">graph TD\nA--&gt;B</code></pre>';
    const result = await processMermaidBlocks(html);
    expect(result).toContain('<div class="mermaid-diagram"><svg>diagram</svg></div>');
    expect(mockRender).toHaveBeenCalledWith(
      expect.stringContaining('mermaid-'),
      'graph TD\nA-->B',
    );
  });

  it('shows error on invalid mermaid', async () => {
    mockRender.mockRejectedValue(new Error('Parse error'));
    const html = '<pre><code class="language-mermaid">invalid</code></pre>';
    const result = await processMermaidBlocks(html);
    expect(result).toContain('mermaid-error');
    expect(result).toContain('Parse error');
  });

  it('escapes HTML in the mermaid error message (XSS bypasses DOMPurify otherwise)', async () => {
    // Mermaid parse errors echo the offending source line verbatim, so a crafted
    // block can smuggle markup into the message. This HTML is injected AFTER the
    // DOMPurify pass, so it must be escaped here.
    mockRender.mockRejectedValue(new Error('Parse error: <img src=x onerror=alert(1)>'));
    const html = '<pre><code class="language-mermaid">graph TD<img src=x onerror=alert(1)></code></pre>';
    const result = await processMermaidBlocks(html);
    expect(result).not.toContain('<img src=x onerror');
    expect(result).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('processes mermaid blocks inside Marp <pre is="marp-pre"> output', async () => {
    // Marp emits <pre is="marp-pre" data-auto-scaling="..."> around code
    // blocks; the detection regex deliberately allows attributes on <pre> so
    // mermaid diagrams render inside slides too (see mermaidHtmlRe comment).
    mockRender.mockResolvedValue({ svg: '<svg>slide-diagram</svg>', diagramType: 'flowchart' });
    const html =
      '<pre is="marp-pre" data-auto-scaling="downscale-only"><code class="language-mermaid">graph TD\nA--&gt;B</code></pre>';
    const result = await processMermaidBlocks(html);
    expect(result).toContain('<div class="mermaid-diagram"><svg>slide-diagram</svg></div>');
    expect(result).not.toContain('marp-pre');
    expect(mockRender).toHaveBeenCalledWith(expect.any(String), 'graph TD\nA-->B');
  });

  it('splices SVG and error text literally even when they contain `$` patterns', async () => {
    // String.prototype.replace expands `$&` / `$'` / `` $` `` in a string
    // replacement; a label like "cost $& fee" must not duplicate the document.
    mockRender.mockResolvedValue({ svg: '<svg>cost $& fee $\' $` $$</svg>', diagramType: 'flowchart' });
    const html = '<p>before</p><pre><code class="language-mermaid">graph TD</code></pre><p>after</p>';
    const result = await processMermaidBlocks(html);
    expect(result).toBe('<p>before</p><div class="mermaid-diagram"><svg>cost $& fee $\' $` $$</svg></div><p>after</p>');

    mockRender.mockRejectedValue(new Error('bad $& token'));
    const errResult = await processMermaidBlocks(html);
    expect(errResult).toContain('Mermaid Error:</strong> bad $&amp; token');
    expect(errResult).not.toContain('language-mermaid');
  });

  it('returns html unchanged when no mermaid blocks', async () => {
    const html = '<pre><code class="language-javascript">const a = 1;</code></pre>';
    const result = await processMermaidBlocks(html);
    expect(result).toBe(html);
    expect(mockRender).not.toHaveBeenCalled();
  });

  it('decodes HTML entities in mermaid code', async () => {
    mockRender.mockResolvedValue({ svg: '<svg>ok</svg>', diagramType: 'flowchart' });
    const html = '<pre><code class="language-mermaid">A --&gt; B &amp; C</code></pre>';
    await processMermaidBlocks(html);
    expect(mockRender).toHaveBeenCalledWith(
      expect.any(String),
      'A --> B & C',
    );
  });
});

describe('reinitializeMermaid', () => {
  beforeEach(() => {
    vi.mocked(mermaid.initialize).mockClear();
    mockRender.mockReset();
  });

  it('calls initialize with dark theme when dark=true', async () => {
    // Trigger lazy-load so mermaidModule is populated
    mockRender.mockResolvedValue({ svg: '<svg></svg>', diagramType: 'flowchart' });
    await processMermaidBlocks('<pre><code class="language-mermaid">graph TD</code></pre>');

    reinitializeMermaid(true);
    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'dark' }),
    );
  });

  it('calls initialize with default theme when dark=false', async () => {
    mockRender.mockResolvedValue({ svg: '<svg></svg>', diagramType: 'flowchart' });
    await processMermaidBlocks('<pre><code class="language-mermaid">graph TD</code></pre>');

    reinitializeMermaid(false);
    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'default' }),
    );
  });

  it('processMermaidBlocks(html, dark) re-applies the theme when it differs from the current one', async () => {
    // Preview rendered in dark mode, then the PDF export asks for light.
    mockRender.mockResolvedValue({ svg: '<svg></svg>', diagramType: 'flowchart' });
    await processMermaidBlocks('<pre><code class="language-mermaid">graph TD</code></pre>', true);
    vi.mocked(mermaid.initialize).mockClear();

    await processMermaidBlocks('<pre><code class="language-mermaid">graph TD</code></pre>', false);
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'default' }),
    );
  });
});

describe('createTableRenderer', () => {
  const render = (md: string): string => {
    const renderer = new marked.Renderer();
    renderer.table = createTableRenderer();
    return marked(md, { gfm: true, renderer, async: false }) as string;
  };

  it('tags header cells with row -1 and body cells with 0-based rows', () => {
    const html = render('| a | b |\n| --- | --- |\n| 1 | 2 |');
    expect(html).toContain('data-bk-table="0" data-bk-row="-1" data-bk-col="0"');
    expect(html).toContain('data-bk-table="0" data-bk-row="-1" data-bk-col="1"');
    expect(html).toContain('data-bk-table="0" data-bk-row="0" data-bk-col="0"');
    expect(html).toContain('data-bk-table="0" data-bk-row="0" data-bk-col="1"');
    expect(html).toContain('>1</td>');
  });

  it('numbers multiple tables in document order', () => {
    const html = render(
      '| a |\n| --- |\n| 1 |\n\ntext\n\n| b |\n| --- |\n| 2 |',
    );
    expect(html).toContain('data-bk-table="0" data-bk-row="-1" data-bk-col="0"');
    expect(html).toContain('data-bk-table="1" data-bk-row="-1" data-bk-col="0"');
  });

  it('preserves column alignment', () => {
    const html = render('| a | b |\n| :--- | ---: |\n| 1 | 2 |');
    expect(html).toContain('align="left"');
    expect(html).toContain('align="right"');
  });

  describe('compact columns (#575)', () => {
    const LONG = 'This description is long enough to count as a wide column for sure.';
    const cellClasses = (html: string): string[] =>
      [...html.matchAll(/<(?:th|td)([^>]*)data-bk-row="0" data-bk-col="(\d+)"/g)].map(
        ([, attrs, col]) => `${col}:${attrs.includes('table-col-compact') ? 'compact' : 'normal'}`,
      );

    it('tags short columns next to a long column, header cells included', () => {
      const html = render(`| 優先度 | 対象 | 区分 | 詳細 |\n| :---: | :---: | :---: | :--- |\n| P2 | #322 | Tooling / Build | ${LONG} |`);
      expect(cellClasses(html)).toEqual(['0:compact', '1:compact', '2:compact', '3:normal']);
      expect(html).toContain('<th align="center" class="table-col-compact" data-bk-table="0" data-bk-row="-1" data-bk-col="0">優先度</th>');
    });

    it('tags nothing when every column is short (nowrap could only cause overflow)', () => {
      const html = render('| a | b |\n| --- | --- |\n| P2 | #322 |');
      expect(html).not.toContain('table-col-compact');
    });

    it('measures the widest cell of the column, with CJK characters counting double', () => {
      // 8 CJK characters = 16 half-width units (compact), 9 = 18 (not compact).
      const html = render(`| a | b | c |\n| --- | --- | --- |\n| ちょうど八文字だ | ちょうど九文字です | ${LONG} |`);
      expect(cellClasses(html)).toEqual(['0:compact', '1:normal', '2:normal']);
    });

    it('measures <br>-separated content line by line and never compacts an image column', () => {
      const html = render(`| a | b | c |\n| --- | --- | --- |\n| first line<br>second line | ![x](i.png) | ${LONG} |`);
      expect(cellClasses(html)).toEqual(['0:compact', '1:normal', '2:normal']);
    });

    it('stops tagging, narrowest first, once the compact total would exceed the cap', () => {
      // Five 14-unit columns = 70 > 60: only the first four (narrowest, in
      // column order on ties) fit under the cap.
      const cells = Array.from({ length: 5 }, () => 'fourteen chars').join(' | ');
      const html = render(`| 1 | 2 | 3 | 4 | 5 | 6 |\n| --- | --- | --- | --- | --- | --- |\n| ${cells} | ${LONG} |`);
      expect(cellClasses(html)).toEqual(['0:compact', '1:compact', '2:compact', '3:compact', '4:normal', '5:normal']);
    });
  });
});

describe('displayWidth', () => {
  it('counts ASCII as 1, CJK / fullwidth / emoji as 2', () => {
    expect(displayWidth('#322')).toBe(4);
    expect(displayWidth('優先度')).toBe(6);
    expect(displayWidth('ＡＢ')).toBe(4);
    expect(displayWidth('😀')).toBe(2);
    expect(displayWidth('')).toBe(0);
  });
});

