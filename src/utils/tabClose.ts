import { Tab } from '../types/tab';

/** Whether closing this tab should ask before discarding its current content. */
export function needsSaveConfirmation(tab: Tab): boolean {
  if (!tab.isModified) return false;

  const isEmptyUnsavedTab = tab.isNew && !tab.filePath && tab.content === '';
  return !isEmptyUnsavedTab;
}
