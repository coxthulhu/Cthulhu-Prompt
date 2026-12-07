import { ipcMain } from 'electron'
import {
  createDefaultLibraryUiState,
  LOAD_LIBRARY_UI_STATE_CHANNEL,
  type LoadLibraryUiStateResult
} from '@shared/domain/ui-state/UiState'
import { data } from '../Data/Data'
import { parseLoadLibraryUiStateRequest } from '../IpcFramework/IpcValidation'
import { runQueryIpcRequest } from '../IpcFramework/IpcRequest'

/** Registers the library-scoped split UI-state startup query. */
export const setupUiStateQueryHandlers = (): void => {
  ipcMain.handle(
    LOAD_LIBRARY_UI_STATE_CHANNEL,
    async (_, request: unknown): Promise<LoadLibraryUiStateResult> =>
      await runQueryIpcRequest(
        request,
        parseLoadLibraryUiStateRequest,
        async (validatedRequest) => {
          try {
            /** Library whose split UI-state tables are being hydrated. */
            const libraryId = validatedRequest.payload.libraryId
            await data.libraryUiState.loadDataFromPersistence(libraryId, {})
            if (!data.libraryUiState.committedStore.getEntry(libraryId)) {
              data.libraryUiState.committedStore.setFromDisk(
                libraryId,
                createDefaultLibraryUiState(libraryId),
                {}
              )
            }

            /** Required library-level committed entry after default hydration. */
            const libraryEntry = data.libraryUiState.committedStore.getEntry(libraryId)!

            return {
              success: true,
              libraryUiState: {
                id: libraryId,
                revision: libraryEntry.revision,
                data: libraryEntry.committed
              },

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
