import { ipcMain } from 'electron'
import {
  createDefaultLibraryUiState,
  LOAD_LIBRARY_UI_STATE_CHANNEL,
  type LoadLibraryUiStateResult
} from '@shared/domain/ui-state/UiState'
import { getLibraryUiStateSnapshot, libraryUiStateData } from '../Data/UiStateData'
import { parseLoadLibraryUiStateRequest } from '../IpcFramework/IpcValidation'
import { runQueryIpcRequest } from '../IpcFramework/IpcRequest'

/** Returns the current revision, hydrating on demand for a library that has not been opened. */
export const setupUiStateQueryHandlers = (): void => {
  ipcMain.handle(
    LOAD_LIBRARY_UI_STATE_CHANNEL,
    async (_, request: unknown): Promise<LoadLibraryUiStateResult> =>
      await runQueryIpcRequest(
        request,
        parseLoadLibraryUiStateRequest,
        async (validatedRequest) => {
          try {
            const { libraryId } = validatedRequest.payload
            if (!libraryUiStateData.committedStore.getEntry(libraryId)) {
              const session = libraryUiStateData.persistence.query(libraryId, {}) ?? createDefaultLibraryUiState(libraryId)
              libraryUiStateData.committedStore.setFromDisk(libraryId, session, {})
            }
            return {
              success: true,
              libraryUiState: getLibraryUiStateSnapshot(libraryId)
            }
          } catch (error) {
            return {
              success: false,
              error: error instanceof Error ? error.message : String(error)
            }
          }
        }
      )
  )
}
