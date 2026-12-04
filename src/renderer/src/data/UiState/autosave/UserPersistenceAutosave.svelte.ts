import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { USER_PERSISTENCE_ID } from '@shared/domain/user-persistence/UserPersistence'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { submitPacedUpdateTransactionAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import { mutatePacedUserPersistenceAutosaveUpdate } from '@renderer/data/Mutations/UserPersistenceMutations'

/** Saves the application-wide sidebar expansion preference. */
export const setAppSidebarExpandedWithAutosave = (appSidebarExpanded: boolean): void => {
  /** Latest optimistic preferences preserve other pending autosave edits. */
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  if (userPersistence.appSidebarExpanded === appSidebarExpanded) return
  mutatePacedUserPersistenceAutosaveUpdate({
    userPersistence: { ...userPersistence, appSidebarExpanded },
    debounceMs: AUTOSAVE_MS
  })
}

const mutateAppSidebarWidthWithAutosave = (appSidebarWidthPx: number): void => {
  const roundedWidthPx = Math.round(appSidebarWidthPx)
  /** Current user persistence used to skip an unchanged sidebar-width write. */
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)

  if (!userPersistence || userPersistence.appSidebarWidthPx === roundedWidthPx) {
    return
  }

  mutatePacedUserPersistenceAutosaveUpdate({
    userPersistence: { ...userPersistence, appSidebarWidthPx: roundedWidthPx },
    debounceMs: AUTOSAVE_MS,
  })
}

export const setAppSidebarWidthWithAutosave = (appSidebarWidthPx: number): void => {
  mutateAppSidebarWidthWithAutosave(appSidebarWidthPx)
}

/** Saves which settings sidebar sections are collapsed on this machine. */
export const setSettingsCollapsedSectionIdsWithAutosave = (sectionIds: string[]): void => {
  /** Latest optimistic preferences, including other pending autosave edits. */
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  mutatePacedUserPersistenceAutosaveUpdate({
    // Callers pass reactive state, and IPC cannot clone a $state proxy, so the command keeps a plain copy.
    userPersistence: { ...userPersistence, settingsCollapsedSectionIds: [...sectionIds] },
    debounceMs: AUTOSAVE_MS
  })
}

/** Saves the settings screen scroll offset on this machine. */
export const setSettingsScrollTopWithAutosave = (scrollTopPx: number): void => {
  /** Rounded offset compared against the latest optimistic value to skip unchanged writes. */
  const roundedScrollTopPx = Math.round(scrollTopPx)
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  if (userPersistence.settingsScrollTopPx === roundedScrollTopPx) return
  mutatePacedUserPersistenceAutosaveUpdate({
    userPersistence: { ...userPersistence, settingsScrollTopPx: roundedScrollTopPx },
    debounceMs: AUTOSAVE_MS
  })
}

/** Saves the single-prompt editor's attached-note share on this machine. */
export const setSinglePromptNoteFractionWithAutosave = (fraction: number): void => {
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  mutatePacedUserPersistenceAutosaveUpdate({
    userPersistence: { ...userPersistence, singlePromptNoteFraction: fraction },
    debounceMs: AUTOSAVE_MS
  })
}

/** Saves fixed-screen selection and application-wide mockup selection. */
export const setApplicationNavigationWithAutosave = (selectedTabId: string, selectedMockupId: string | null): void => {
  /** Current preferences preserve independently owned sizing and settings. */
  const userPersistence = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  if (userPersistence.selectedTabId === selectedTabId && userPersistence.selectedMockupId === selectedMockupId) return
  mutatePacedUserPersistenceAutosaveUpdate({
    userPersistence: { ...userPersistence, selectedTabId, selectedMockupId }, debounceMs: AUTOSAVE_MS
  })
}

export const flushUserPersistenceAutosaves = async (): Promise<void> => {
  await submitPacedUpdateTransactionAndWait(userPersistenceCollection.id, USER_PERSISTENCE_ID)
}
