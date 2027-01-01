import { useRef, StrictMode } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePreviewDetailsState } from '../usePreviewDetailsState';

function PreviewHarness({ htmlContent, documentKey = 'a', isMarp = false }: {
  htmlContent: string | undefined;
  documentKey?: string;
  isMarp?: boolean;
}) {
  const previewRef = useRef<HTMLDivElement>(null);
  usePreviewDetailsState({ previewRef, htmlContent, documentKey, isMarp });
  return isMarp ? <div>Marp</div> : <div ref={previewRef} />;
}

const block = (summary: string, body = 'Body', attributes = '') =>
  `<details ${attributes}><summary>${summary}</summary>${body}</details>`;

describe('usePreviewDetailsState', () => {
  it('reads the live state before replacement and tracks nested blocks through insertions and deletions', () => {
    const initial = block('First') + block('Parent', block('Child'));
    const { container, rerender } = render(<PreviewHarness htmlContent={initial} />);
    const openStates = () => Array.from(container.querySelectorAll('details'), (el) => el.open);
    const [, parent, child] = container.querySelectorAll('details');
    parent.open = true;
    child.open = true;

    rerender(<PreviewHarness htmlContent={block('Inserted') + initial} />);
    expect(openStates()).toEqual([false, false, true, true]);

    rerender(<PreviewHarness htmlContent={block('Parent', block('Child', 'Edited'))} />);
    expect(openStates()).toEqual([true, true]);
  });

  it('isolates identical HTML across tabs and restores a tab after a Marp visit', () => {
    const html = block('Shared');
    const { container, rerender } = render(<PreviewHarness htmlContent={html} />);
    const details = () => container.querySelector('details')!;
    details().open = true;

    rerender(<PreviewHarness documentKey="b" htmlContent={html} />);
    expect(details().open).toBe(false);
    rerender(<PreviewHarness htmlContent={html} />);
    expect(details().open).toBe(true);
    rerender(<PreviewHarness documentKey="slides" htmlContent={undefined} isMarp />);
    expect(container.querySelector('details')).toBeNull();
    rerender(<PreviewHarness htmlContent={undefined} />);
    expect(container.querySelector('details')).toBeNull();
    rerender(<PreviewHarness htmlContent={html} />);
    expect(details().open).toBe(true);

    details().open = false;
    rerender(<PreviewHarness htmlContent={block('Shared', 'Edited')} />);
    expect(details().open).toBe(false);
  });

  it('preserves a manual close until the source default changes', () => {
    const { container, rerender } = render(
      <StrictMode><PreviewHarness htmlContent={block('Section', 'Body', 'open')} /></StrictMode>,
    );
    const details = () => container.querySelector('details')!;
    expect(details().open).toBe(true);
    details().open = false;

    rerender(<StrictMode><PreviewHarness htmlContent={block('Section', 'Edited', 'open')} /></StrictMode>);
    expect(details().open).toBe(false);
    rerender(<StrictMode><PreviewHarness htmlContent={block('Section', 'Edited')} /></StrictMode>);
    expect(details().open).toBe(false);
    rerender(<StrictMode><PreviewHarness htmlContent={block('Section', 'Edited', 'open')} /></StrictMode>);
    expect(details().open).toBe(true);
    rerender(<StrictMode><PreviewHarness htmlContent={block('Section', 'Edited')} /></StrictMode>);
    expect(details().open).toBe(false);
  });

  it('honors adding open after a manually opened block and forgets deleted blocks', () => {
    const html = block('Section');
    const { container, rerender } = render(<PreviewHarness htmlContent={html} />);
    const details = () => container.querySelector('details')!;
    details().open = true;

    rerender(<PreviewHarness htmlContent={block('Section', 'Body', 'open')} />);
    expect(details().open).toBe(true);
    rerender(<PreviewHarness htmlContent={html} />);
    expect(details().open).toBe(false);

    details().open = true;
    rerender(<PreviewHarness htmlContent="" />);
    rerender(<PreviewHarness htmlContent={html} />);
    expect(details().open).toBe(false);
  });
});
