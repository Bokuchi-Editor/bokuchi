import type { Tab } from '../types/tab';

/**
 * Whether closing this tab should ask to save first.
 *
 * A new tab that was typed in and then cleared stays `isModified`, but it has
 * no file and nothing left to keep, so the dialog is an extra click (#649).
 * Emptying a file that already exists on disk is a real edit and still asks.
 * Whitespace counts as content: only a strictly empty string is nothing.
 */
export function needsSaveConfirmation(tab: Tab): boolean {
  const unsavedAndEmpty = tab.isNew && !tab.filePath && tab.content === '';
  if (unsavedAndEmpty) return false;
  return tab.isModified;
}
