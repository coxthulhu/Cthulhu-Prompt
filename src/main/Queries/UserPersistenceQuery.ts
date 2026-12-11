import {
  LOAD_USER_PERSISTENCE_CHANNEL,
  USER_PERSISTENCE_ID
} from '@shared/domain/user-persistence/UserPersistence'
import { windowIdFor } from '../IpcFramework/WindowSessions'
import { data } from '../Data/Data'
import { handleMainAuthoritativeQuery } from '../IpcFramework/AuthoritativeQuery'

export const setupUserPersistenceQueryHandlers = (): void => {
  handleMainAuthoritativeQuery({
    channel: LOAD_USER_PERSISTENCE_CHANNEL,
    /** Shared preferences already carry the startup revision. Load the private layout once. */
    query: async (sender) => {
      /** Stable window identity comes from the registered Electron sender. */
      const id = windowIdFor(sender)
      if (!data.windowUiState.committedStore.getEntry(id)) await data.windowUiState.loadDataFromPersistence(id, {})
      return [{ entityType: 'userPersistence', id: USER_PERSISTENCE_ID }, { entityType: 'windowUiState', id }]
    }
  })
}
