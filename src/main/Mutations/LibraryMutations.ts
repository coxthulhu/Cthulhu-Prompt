import { detachLibrary } from '../Persistence/sqlite/LibraryDatabase'
import { renameLibrary } from '../Library/renameLibrary'
import { ipcMain } from 'electron'
import { data } from '../Data/Data'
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
    (_, request: unknown) => runMutationIpcRequest(request, parseRenameLibraryRequest, async ({ payload }) => {
      try { return { success: true as const, ...await renameLibrary(payload) } }
      catch (error) { return { success: false as const, error: error instanceof Error ? error.message : String(error) } }
    })
  )

  ipcMain.handle(
    'close-library',
    async (_, request: unknown): Promise<IpcMutationActionResponse> =>
      await runMutationIpcRequest(request, parseCloseLibraryRequest, () => withMainDomainMutation(async () => {
        // Release registered library stores after flushing, preserving application-wide state.
        for (const [name, store] of Object.entries(data)) {
          if (name === 'systemSettings' || name === 'userPersistence' || name === 'windowState') continue
          store.committedStore.clear()
        }
        detachLibrary()
        return { success: true }
      }))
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
