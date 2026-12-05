import { describe, it, expect, vi } from 'vitest';
import { getPlatform } from '../platform';
import { parseCssGradient, rasterizeCssGradients } from '../gradientRasterizer';

vi.mock('../platform', () => ({ getPlatform: vi.fn(() => 'linux') }));

describe('parseCssGradient', () => {
  it('parses "to right" as a horizontal line across the box', () => {
    const result = parseCssGradient('linear-gradient(to right, red, blue)', 100, 50);
    expect(result).toEqual({
      kind: 'linear',
      x0: 0,
      y0: 25,
      x1: 100,
      y1: 25,
      stops: [
        { color: 'red', position: 0 },
        { color: 'blue', position: 1 },
      ],
    });
  });

  it('parses an explicit angle in degrees', () => {
    // 90deg === "to right" per the CSS angle convention (0deg = up, clockwise).
    const a = parseCssGradient('linear-gradient(90deg, red, blue)', 100, 50);
    const b = parseCssGradient('linear-gradient(to right, red, blue)', 100, 50);
    expect(a?.kind).toBe('linear');
    expect(b?.kind).toBe('linear');
    if (a?.kind !== 'linear' || b?.kind !== 'linear') return;
    expect(a.x0).toBeCloseTo(b.x0);
    expect(a.y0).toBeCloseTo(b.y0);
    expect(a.x1).toBeCloseTo(b.x1);
    expect(a.y1).toBeCloseTo(b.y1);
    expect(a.stops).toEqual(b.stops);
  });

  it('defaults to "to bottom" (180deg) when no direction is given', () => {
    const result = parseCssGradient('linear-gradient(red, blue)', 100, 50);
    expect(result).toEqual({
      kind: 'linear',
      x0: 50,
      y0: 0,
      x1: 50,
      y1: 50,
      stops: [
        { color: 'red', position: 0 },
        { color: 'blue', position: 1 },
      ],
    });
  });

  it('points to the named corner perpendicular to the other diagonal on a rectangle', () => {
    const result = parseCssGradient('linear-gradient(to bottom right, red, blue)', 200, 100);
    expect(result).toMatchObject({
      kind: 'linear',
      x0: expect.closeTo(60),
      y0: expect.closeTo(-30),
      x1: expect.closeTo(140),
      y1: expect.closeTo(130),
    });
  });

  it('rejects out-of-range linear and radial stops instead of clipping them', () => {
    expect(parseCssGradient('linear-gradient(red -5%, blue)', 100, 100)).toBeNull();
    expect(parseCssGradient('radial-gradient(circle 20px, red, blue 21px)', 100, 100)).toBeNull();
  });

  it('fixes up a decreasing stop position across an unpositioned stop', () => {
    const result = parseCssGradient('linear-gradient(red 60%, green, blue 40%, white)', 100, 100);
    expect(result?.stops.map((s) => s.position)).toEqual([0.6, 0.6, 0.6, 1]);
  });

  it('distributes stops without an explicit position evenly', () => {
    const result = parseCssGradient('linear-gradient(to right, red, green, blue)', 100, 10);
    expect(result?.stops.map((s) => s.position)).toEqual([0, 0.5, 1]);
  });

  it('honors an explicit percentage stop position', () => {
    const result = parseCssGradient('linear-gradient(to right, red, blue 30%, green)', 100, 10);
    expect(result?.stops.map((s) => Math.round(s.position * 100) / 100)).toEqual([0, 0.3, 1]);
  });

  it('expands a double-position stop into two stops of the same color', () => {
    const result = parseCssGradient('linear-gradient(to right, red, yellow 20% 40%, blue)', 100, 10);
    expect(result?.stops).toHaveLength(4);
    expect(result?.stops[1]).toEqual({ color: 'yellow', position: 0.2 });
    expect(result?.stops[2]).toEqual({ color: 'yellow', position: 0.4 });
  });

  it('parses a centered circle radial gradient (farthest-corner default)', () => {
    const result = parseCssGradient('radial-gradient(circle, red, blue)', 100, 100);
    expect(result?.kind).toBe('radial');
    if (result?.kind !== 'radial') return;
    expect(result.cx).toBe(50);
    expect(result.cy).toBe(50);
    // farthest-corner distance from center in a 100x100 box: hypot(50, 50).
    expect(result.rx).toBeCloseTo(Math.hypot(50, 50));
    expect(result.ry).toBeCloseTo(Math.hypot(50, 50));
  });

  it('parses an ellipse radial gradient positioned "at"', () => {
    const result = parseCssGradient('radial-gradient(ellipse at 20% 30%, red, blue)', 200, 100);
    expect(result?.kind).toBe('radial');
    if (result?.kind !== 'radial') return;
    expect(result.cx).toBe(40);
    expect(result.cy).toBe(30);
  });

  it('returns null for repeating-linear-gradient (unsupported)', () => {
    expect(parseCssGradient('repeating-linear-gradient(red, blue)', 100, 50)).toBeNull();
  });

  it('returns null for conic-gradient (unsupported)', () => {
    expect(parseCssGradient('conic-gradient(red, blue)', 100, 50)).toBeNull();
  });

  it('returns null for an empty/zero-size box', () => {
    expect(parseCssGradient('linear-gradient(red, blue)', 0, 50)).toBeNull();
  });

  it('returns null for an unparseable stop position unit', () => {
    expect(parseCssGradient('linear-gradient(to right, red, blue 10em)', 100, 50)).toBeNull();
  });

  it('returns null for calc() in a stop position', () => {
    expect(parseCssGradient('linear-gradient(to right, red, blue calc(10% + 5px))', 100, 50)).toBeNull();
  });

  it('returns null for a plain color (not a gradient function)', () => {
    expect(parseCssGradient('rgb(255, 0, 0)', 100, 50)).toBeNull();
  });
});

describe('rasterizeCssGradients', () => {
  it.each(['linux', 'windows'] as const)('returns the original document on %s', async (platform) => {
    vi.mocked(getPlatform).mockReturnValueOnce(platform);
    const html = '<div style="background:linear-gradient(red, transparent)"></div>';
    const createElement = vi.spyOn(document, 'createElement');
    try {
      await expect(rasterizeCssGradients(html, { widthPx: 800, heightPx: 600 })).resolves.toBe(html);
      expect(createElement).not.toHaveBeenCalled();
    } finally {
      createElement.mockRestore();
    }
  });
});

it('rasterizes only supported translucent backgrounds in a script-disabled measurement iframe', async () => {
  vi.mocked(getPlatform).mockReturnValueOnce('mac');

  const gradient = 'linear-gradient(rgb(0, 80, 255), rgba(0, 80, 255, 0))';
  const markup = `<div id="fade" style="background-image:${gradient}"></div>
    <div id="tile" style="background-image:${gradient}"></div>
    <div id="opaque" style="background-image:linear-gradient(rgb(0, 80, 255), rgb(255, 255, 255))"></div>`;
  const image = 'data:image/png;base64,example';
  const fillRect = vi.fn();
  const createLinearGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
  let measuredWidth = 0;
  let measuredHeight = 0;
  let sandbox: string | null = null;
  let bounds: number[] = [];
  const appendChild = document.body.appendChild.bind(document.body);
  const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((child) => {
    sandbox = (child as HTMLIFrameElement).getAttribute('sandbox');
    const attached = appendChild(child);
    const frame = child as HTMLIFrameElement;
    const frameDoc = frame.contentDocument!;
    frameDoc.body.innerHTML = markup;
    const frameWin = frame.contentWindow!;
    const getComputedStyle = frameWin.getComputedStyle.bind(frameWin);
    vi.spyOn(frameWin, 'getComputedStyle').mockImplementation((element) => {
      if (!element.id) return getComputedStyle(element);
      return {
        backgroundImage: (element as HTMLElement).style.backgroundImage,
        backgroundSize: element.id === 'tile' ? '14px 14px' : 'auto',
        backgroundAttachment: 'scroll',
        backgroundOrigin: 'padding-box',
        boxSizing: 'border-box',
        width: '180px',
        height: '50px',
        paddingLeft: '0px',
        paddingRight: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        borderLeftWidth: '4px',
        borderRightWidth: '4px',
        borderTopWidth: '4px',
        borderBottomWidth: '4px',
      } as CSSStyleDeclaration;
    });
    for (const element of frameDoc.body.children) {
      vi.spyOn(element, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
    }
    frame.dispatchEvent(new Event('load'));
    return attached;
  });
  const contextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    scale: vi.fn(),
    createLinearGradient: (...args: number[]) => {
      bounds = args;
      return createLinearGradient();
    },
    fillRect,
  } as unknown as CanvasRenderingContext2D);
  const dataSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    measuredWidth = this.width;
    measuredHeight = this.height;
    return image;
  });

  try {
    const html = await rasterizeCssGradients(markup, { widthPx: 640, heightPx: 400 });
    const result = new DOMParser().parseFromString(html, 'text/html');
    const fade = result.querySelector<HTMLElement>('#fade')!;
    expect(sandbox).toBe('allow-same-origin');
    expect(fade.style.backgroundImage).toContain(image);
    expect(fade.style.backgroundSize).toBe('100% 100%');
    expect([measuredWidth, measuredHeight]).toEqual([344, 84]);
    expect(bounds).toEqual([86, 0, 86, 42]);
    expect(fillRect).toHaveBeenCalledExactlyOnceWith(0, 0, 172, 42);
    expect(result.querySelector<HTMLElement>('#tile')?.style.backgroundImage).toBe(gradient);
    expect(result.querySelector<HTMLElement>('#opaque')?.style.backgroundImage).toContain('linear-gradient');
    expect(document.querySelector('iframe')).toBeNull();
  } finally {
    dataSpy.mockRestore();
    contextSpy.mockRestore();
    appendSpy.mockRestore();
  }
});
