import { ipcMain } from 'electron'
import {
  LOAD_LIBRARY_UI_STATE_CHANNEL,
  type LoadLibraryUiStateResult
} from '@shared/domain/ui-state/UiState'
import { windowIdFor } from '../IpcFramework/WindowSessions'
import { getLibrarySessionSnapshots } from '../Data/UiStateData'
import { parseLoadLibraryUiStateRequest } from '../IpcFramework/IpcValidation'
import { runQueryIpcRequest } from '../IpcFramework/IpcRequest'

/** Reads the requesting window’s committed session for the attached library. */
export const setupUiStateQueryHandlers = (): void => {
  ipcMain.handle(
    LOAD_LIBRARY_UI_STATE_CHANNEL,
    async (event, request: unknown): Promise<LoadLibraryUiStateResult> =>
      await runQueryIpcRequest(
        request,
        parseLoadLibraryUiStateRequest,
        async (validatedRequest) => {
          try {
            const { libraryId } = validatedRequest.payload
            return { success: true, ...getLibrarySessionSnapshots(libraryId, windowIdFor(event.sender)) }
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
