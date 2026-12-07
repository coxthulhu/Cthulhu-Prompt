import { parseSetLibraryUiStateDomainCommand, planSetLibraryUiStateDomainMutation } from '@shared/domain/ui-state/UiStateDomainMutations'
import { handleMainDomainMutation } from './DomainMutation'

/** Registers the unified library tab session mutation. */
export const setupUiStateMutationHandlers = (): void => {
  handleMainDomainMutation({
    ipc: { channel: 'set-library-ui-state' },
    mutation: {
      parseCommand: parseSetLibraryUiStateDomainCommand,
      plan: planSetLibraryUiStateDomainMutation
    }
  })
}
