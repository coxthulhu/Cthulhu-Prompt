import { getWindowUiState, windowUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { submitPacedUpdateTransactionAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import { saveLayout } from '@renderer/data/Mutations/UserPersistenceMutations'

/** Saves the window's sidebar expansion preference. */
export const setAppSidebarExpandedWithAutosave = (appSidebarExpanded: boolean): void => {
  if (getWindowUiState().appSidebarExpanded !== appSidebarExpanded) saveLayout({ appSidebarExpanded })
}

/** Keeps the sidebar width in whole pixels. */
export const setAppSidebarWidthWithAutosave = (width: number): void => {
  if (getWindowUiState().appSidebarWidthPx !== Math.round(width)) saveLayout({ appSidebarWidthPx: Math.round(width) })
}

/** Copy the reactive list before sending it over IPC. */
export const setSettingsCollapsedSectionIdsWithAutosave = (ids: string[]): void =>
  saveLayout({ settingsCollapsedSectionIds: [...ids] })

/** Remembers this window's Settings viewport. */
export const setSettingsScrollTopWithAutosave = (offset: number): void => {
  if (getWindowUiState().settingsScrollTopPx !== Math.round(offset)) saveLayout({ settingsScrollTopPx: Math.round(offset) })
}

/** The single-prompt note split is shared by this window's tabs. */
export const setSinglePromptNoteFractionWithAutosave = (singlePromptNoteFraction: number): void =>
  saveLayout({ singlePromptNoteFraction })

/** Retains navigation for fixed screens even without an open library. */
export const setApplicationNavigationWithAutosave = (selectedTabId: string, selectedMockupId: string | null): void => {
  /** Skip an unchanged restored selection. */
  const current = getWindowUiState()
  if (current.selectedTabId !== selectedTabId || current.selectedMockupId !== selectedMockupId) saveLayout({ selectedTabId, selectedMockupId })
}

/** Wait for the current layout before releasing the window. */
export const flushUserPersistenceAutosaves = async (): Promise<void> => {
  await submitPacedUpdateTransactionAndWait(windowUiStateCollection.id, getWindowUiState().id)
}
