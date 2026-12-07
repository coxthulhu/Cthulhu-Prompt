import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import { planSetLibraryUiStateDomainMutation } from '@shared/domain/ui-state/UiStateDomainMutations'
import { mutatePacedRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Queues one complete library-level UI-state replacement. */
export const setLibraryUiStateWithAutosave = (
  uiState: LibraryUiState,
  debounceMs: number
): void => {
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
