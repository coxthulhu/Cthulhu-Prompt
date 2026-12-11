import { isLibraryTab } from '@shared/domain/ui-state/TabSession'
import { parseSaveSession, planSaveSession, planSetTab } from '@shared/domain/ui-state/UiStateDomainMutations'
import { parseWindowUiState, planSetWindowUiState } from '@shared/domain/user-persistence/UserPersistenceDomainMutations'
import { handleMainDomainMutation } from './DomainMutation'

/** Registers independent window, membership and tab mutations. */
export const setupUiStateMutationHandlers = (): void => {
  handleMainDomainMutation({
    ipc: { channel: 'set-window-ui-state' },
    mutation: { parseCommand: parseWindowUiState, plan: planSetWindowUiState }
  })
  handleMainDomainMutation({
    ipc: { channel: 'set-library-ui-state' },
    mutation: { parseCommand: parseSaveSession, plan: planSaveSession }
  })
  handleMainDomainMutation({
    ipc: { channel: 'set-library-tab' },
    mutation: { parseCommand: (value) => isLibraryTab(value) ? value : null, plan: planSetTab }
  })
}
