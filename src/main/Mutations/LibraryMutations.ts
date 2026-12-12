import { detachLibrary } from '../Persistence/sqlite/LibraryDatabase'
import { renameLibrary } from '../Library/renameLibrary'
import { ipcMain } from 'electron'
import { clearOpenLibraryData } from '../Library/LibraryLoader'
import { closeLibraryWindows } from '../WindowLifecycle'
import { getMainWindow } from '../IpcFramework/WindowSessions'
import type { IpcMutationActionResponse } from '@shared/ipc/IpcResult'
import {
  parseMovePromptCollectionDomainCommand,
  planMovePromptCollectionDomainMutation
} from '@shared/domain/prompt-collection/PromptCollectionDomainMutations'
import { parseRecordLibraryOpenCommand, planRecordLibraryOpen } from '@shared/domain/library/LibraryDomainMutations'
import { createLibrary } from '../Library/createLibrary'
import {
  parseCloseLibraryRequest,
  parseCreateLibraryRequest,
  parseRenameLibraryRequest
} from '../IpcFramework/IpcValidation'
import { runMutationIpcRequest } from '../IpcFramework/IpcRequest'
import { handleMainDomainMutation, withMainDomainMutation } from './DomainMutation'

/** Registers library lifecycle and collection ordering mutations. */
export const setupLibraryMutationHandlers = (): void => {
  ipcMain.handle(
    'create-library',
    async (_, request: unknown): Promise<IpcMutationActionResponse> =>
      await runMutationIpcRequest(request, parseCreateLibraryRequest, async (validated) => {
        /** Validated command-style library creation payload. */
        const payload = validated.payload
        try { return await createLibrary(payload.libraryName, payload.includeExamplePrompts) }
        catch (error) { return { success: false as const, error: error instanceof Error ? error.message : String(error) } }
      })
  )

  ipcMain.handle(
    'rename-library',
    (event, request: unknown) => runMutationIpcRequest(request, parseRenameLibraryRequest, async ({ payload }) => {
      try { return { success: true as const, ...await renameLibrary(payload, event.sender) } }
      catch (error) { return { success: false as const, error: error instanceof Error ? error.message : String(error) } }
    })
  )

  ipcMain.handle(
    'close-library',
    async (event, request: unknown): Promise<IpcMutationActionResponse> =>
      await runMutationIpcRequest(request, parseCloseLibraryRequest, async () => {
        if (event.sender !== getMainWindow()?.webContents) throw new Error('Only the main window can close the library')
        await closeLibraryWindows()
        return withMainDomainMutation(async () => {
          // Release registered library stores after flushing, preserving application-wide state.
          clearOpenLibraryData()
          detachLibrary()
          return { success: true as const }
        })
      })
  )

  handleMainDomainMutation({
    ipc: { channel: 'record-library-open' },
    mutation: { parseCommand: parseRecordLibraryOpenCommand, plan: planRecordLibraryOpen }
  })

  handleMainDomainMutation({
    ipc: { channel: 'move-prompt-collection' },
    mutation: {
      parseCommand: parseMovePromptCollectionDomainCommand,
      plan: planMovePromptCollectionDomainMutation
    }
  })
}
