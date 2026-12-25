import { useLayoutEffect, useRef, type RefObject } from 'react';

interface UsePreviewDetailsStateParams {
  previewRef: RefObject<HTMLDivElement | null>;
  htmlContent: string | undefined;
  documentKey?: string;
  isMarp: boolean;
}

interface DetailsOverride {
  sourceOpen: boolean;
  open: boolean;
}

function getDetailsElements(container: HTMLDivElement) {
  const keys = new Map<Element, string>();
  const occurrences = new Map<string, number>();

  return Array.from(container.querySelectorAll<HTMLDetailsElement>('details'), (element) => {
    const parent = element.parentElement?.closest('details');
    const summary = element.querySelector(':scope > summary')?.textContent?.trim() ?? '';
    const parentKey = (parent && keys.get(parent)) ?? '';
    const label = JSON.stringify(element.id ? ['id', element.id] : ['summary', summary]);
    const identity = `${parentKey}/${label}`;
    const occurrence = (occurrences.get(identity) ?? 0) + 1;
    occurrences.set(identity, occurrence);
    const key = `${identity}:${occurrence}`;
    keys.set(element, key);
    return { element, key, sourceOpen: element.open };
  });
}

/** Owns the sanitized HTML swap so the layout cleanup can read the live nodes before replacement. */
export function usePreviewDetailsState({ previewRef, htmlContent, documentKey, isMarp }: UsePreviewDetailsStateParams): void {
  const overridesByDocument = useRef(new Map<string | undefined, Map<string, DetailsOverride>>());

  useLayoutEffect(() => {
    const container = previewRef.current;
    if (!container || isMarp) return;

    container.innerHTML = htmlContent ?? '';
    // Keep saved choices while a different tab's HTML is still being processed.
    if (htmlContent === undefined) return;

    const details = getDetailsElements(container);
    const overrides = overridesByDocument.current.get(documentKey);
    for (const { element, key, sourceOpen } of details) {
      const override = overrides?.get(key);
      if (override?.sourceOpen === sourceOpen) {
        element.open = override.open;
      }
    }

    return () => {
      // The open property changes synchronously, even if toggle has yet to fire.
      const nextOverrides = new Map<string, DetailsOverride>();
      for (const { element, key, sourceOpen } of details) {
        if (element.open !== sourceOpen) {
          nextOverrides.set(key, { sourceOpen, open: element.open });
        }
      }
      if (nextOverrides.size > 0) {
        overridesByDocument.current.set(documentKey, nextOverrides);
      } else {
        overridesByDocument.current.delete(documentKey);
      }
    };
  }, [previewRef, htmlContent, documentKey, isMarp]);
}
