import { UPDATE_USER_PERSISTENCE_CHANNEL, USER_PERSISTENCE_ID } from '@shared/domain/user-persistence/UserPersistence'
import { planSetUserPersistenceDomainMutation, planSetWindowUiState } from '@shared/domain/user-persistence/UserPersistenceDomainMutations'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { mutatePacedRendererDomainMutation, runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'
import { getWindowUiState } from '@renderer/data/Collections/LibraryUiStateCollection'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import type { WindowUiState } from '@shared/domain/user-persistence/UserPersistence'

/** Merge edits with the window's current optimistic state before scheduling one layout save. */
export const saveLayout = (fields: Partial<WindowUiState>): void => {
  /** Complete desired layout for this window. */
  const command = { ...getWindowUiState(), ...fields }
  mutatePacedRendererDomainMutation({
    mutation: { command, plan: planSetWindowUiState },
    ipc: { channel: 'set-window-ui-state' }, renderer: {},
    pacing: { target: { entityType: 'windowUiState', id: command.id }, debounceMs: AUTOSAVE_MS }
  })
}

/** Remembers the shared library path after opening or closing a library. */
export const syncLastLibraryPath = async (
  lastLibraryPath: string | null
): Promise<void> => {
  /** Current singleton used as the base for the immediate complete replacement. */
  const current = userPersistenceCollection.get(USER_PERSISTENCE_ID)
  if (!current) throw new Error('User persistence not loaded')
  if (current.lastLibraryPath === lastLibraryPath) return
  /** Complete desired user persistence with the synchronized library path. */
  const command = { ...current, lastLibraryPath }
  await runImmediateRendererDomainMutation({
    mutation: { command, plan: planSetUserPersistenceDomainMutation },
    ipc: { channel: UPDATE_USER_PERSISTENCE_CHANNEL },
    renderer: {}
  })
}

/** Records Welcome immediately on display while retaining the other preferences. */
export const markWelcomeShown = async (): Promise<void> => {
  /** Startup-loaded preferences, including any pending optimistic changes. */
  const current = userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  if (current.hasShownWelcome) return
  await runImmediateRendererDomainMutation({
    mutation: {
      command: { ...current, hasShownWelcome: true },
      plan: planSetUserPersistenceDomainMutation
    },
    ipc: { channel: UPDATE_USER_PERSISTENCE_CHANNEL },
    renderer: {}
  })
}
