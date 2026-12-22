import { describe, it, expect } from 'vitest';
import { needsSaveConfirmation } from '../tabClose';
import type { Tab } from '../../types/tab';

const tab = (overrides: Partial<Tab>): Tab => ({
  id: 't',
  title: 'Untitled',
  content: '',
  isModified: true,
  isNew: true,
  ...overrides,
});

describe('needsSaveConfirmation', () => {
  // #649. Typing into a new tab and then deleting it all leaves isModified
  // true, but there is no file and nothing to save.
  it('T-TC-01: an empty unsaved tab does not ask', () => {
    expect(needsSaveConfirmation(tab({ content: '' }))).toBe(false);
  });

  it('T-TC-02: an unsaved tab that still has text asks', () => {
    expect(needsSaveConfirmation(tab({ content: 'notes' }))).toBe(true);
  });

  it('T-TC-03: whitespace is still text, so it asks', () => {
    expect(needsSaveConfirmation(tab({ content: ' ' }))).toBe(true);
  });

  it('T-TC-04: emptying a file that exists on disk still asks', () => {
    expect(needsSaveConfirmation(tab({
      title: 'notes.md',
      content: '',
      isNew: false,
      filePath: '/docs/notes.md',
    }))).toBe(true);
  });

  it('T-TC-05: an unmodified tab does not ask', () => {
    expect(needsSaveConfirmation(tab({ isModified: false, isNew: false, filePath: '/docs/notes.md' }))).toBe(false);
  });
});
