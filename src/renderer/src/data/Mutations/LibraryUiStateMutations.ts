import { deepEquals } from '@tanstack/svelte-db'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import { planSetLibraryUiStateDomainMutation } from '@shared/domain/ui-state/UiStateDomainMutations'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { mutatePacedRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Reads the current session's persisted fields, excluding TanStack's virtual row properties. */
const getLibraryTabSession = (libraryId: string): LibraryUiState | undefined => {
  const row = libraryUiStateCollection.get(libraryId)
  if (!row) return
  const { tabs, selectedTabId, lastClosedCollections } = row
  return { libraryId, tabs, selectedTabId, lastClosedCollections }
}

/** Queues one complete library-level UI-state replacement. */
export const setLibraryUiStateWithAutosave = (
  uiState: LibraryUiState,
  debounceMs: number
): void => {
  // Restoration also triggers autosave. Compare persisted fields against the latest optimistic session.
  if (deepEquals(getLibraryTabSession(uiState.libraryId), uiState)) return
  mutatePacedRendererDomainMutation({
    mutation: { command: uiState, plan: planSetLibraryUiStateDomainMutation },
    ipc: { channel: 'set-library-ui-state' },
    renderer: {},
    pacing: {
      target: { entityType: 'libraryUiState', id: uiState.libraryId },
      debounceMs
    }
  })
}
