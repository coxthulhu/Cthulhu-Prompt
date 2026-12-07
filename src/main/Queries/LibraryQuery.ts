import { ipcMain } from 'electron'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import { parseLoadLibraryByPathRequest } from '../IpcFramework/IpcValidation'
import { runQueryIpcRequest } from '../IpcFramework/IpcRequest'
import { loadLibraryByPath } from '../Library/LibraryLoader'

export const setupLibraryQueryHandlers = (): void => {
  ipcMain.handle(
    'load-library-by-path',
    async (_, request: unknown): Promise<LoadLibraryByPathResult> => {
      return await runQueryIpcRequest(
        request,
        parseLoadLibraryByPathRequest,
        async (validatedRequest) => {
          return await loadLibraryByPath(validatedRequest.payload.libraryPath)
        }
      )
    }
  )
}
