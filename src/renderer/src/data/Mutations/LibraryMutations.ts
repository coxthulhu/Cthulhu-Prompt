import type {
  CloseLibraryPayload,
  CreateLibraryPayload,
  RenameLibraryPayload,
  RenamedLibrary
} from '@shared/domain/library/Library'
import type { IpcMutationActionResponse } from '@shared/ipc/IpcResult'
import {
  planDeletePromptCollectionDomainMutation,
  planMovePromptCollectionDomainMutation
} from '@shared/domain/prompt-collection/PromptCollectionDomainMutations'
import { planRecordLibraryOpen } from '@shared/domain/library/LibraryDomainMutations'
import { runLoad } from '@renderer/data/IpcFramework/Load'
import { ipcInvokeWithPayload } from '@renderer/data/IpcFramework/IpcRequestInvoke'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { collectPromptCollectionGraphIds } from '@renderer/data/Collections/PromptCollectionGraph'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { setSelectedLibraryId } from '@renderer/app/librarySelection.svelte.ts'
import { runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import { promptWorkflowClientStateCollection } from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { clearLibraryData } from '@renderer/data/UiState/library/clearLibraryData'
import { submitAllPacedUpdateTransactionsAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import { waitForRevisionMutations } from '@renderer/data/IpcFramework/RevisionMutation'
import { reconcileRendererAuthoritativeSnapshots } from '@renderer/data/IpcFramework/AuthoritativeSnapshots'

/** Creates a library through the command-style IPC endpoint. */
export const createLibrary = async (
  libraryName: string,
  includeExamplePrompts: boolean
): Promise<IpcMutationActionResponse & { path: string }> =>
  await ipcInvokeWithPayload<IpcMutationActionResponse & { path: string }, CreateLibraryPayload>(
    'create-library',
    { libraryName, includeExamplePrompts }
  )

/** Finishes pending library edits before moving the open database on Windows. */
export const renameLibrary = async (libraryId: string, libraryName: string): Promise<{ path: string }> => {
  await submitAllPacedUpdateTransactionsAndWait()
  await waitForRevisionMutations()
  /** Accept both revisions before reopening the library and saving subsequent preferences. */
  const renamed = await ipcInvokeWithPayload<RenamedLibrary, RenameLibraryPayload>('rename-library', { libraryId, libraryName })
  reconcileRendererAuthoritativeSnapshots(renamed.snapshots)
  return { path: renamed.path }
}

/** Flushes pending writes before releasing all library memory in both processes. */
export const closeLibrary = async (): Promise<void> => {
  await submitAllPacedUpdateTransactionsAndWait()
  await waitForRevisionMutations()
  await runLoad(() =>
    ipcInvokeWithPayload<IpcMutationActionResponse, CloseLibraryPayload>('close-library', {})
  )
  setSelectedLibraryId(null)
  clearLibraryData()
}

/** Stamps the loaded library's last open on this machine for the Open Library dialog. */
export const recordLibraryOpen = async (libraryId: string): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { libraryId, openedAt: Date.now() }, plan: planRecordLibraryOpen },
    ipc: { channel: 'record-library-open' },
    renderer: {}
  })
}

/** Deletes one prompt collection and every entity it owns. */
export const deletePromptCollection = async (
  libraryId: string,
  promptCollectionId: string
): Promise<void> => {
  /** Library that directly owns the collection. */
  const library = libraryCollection.get(libraryId)
  /** collection selected for deletion. */
  const promptCollection = promptCollectionsCollection.get(promptCollectionId)
  if (!library || !promptCollection) throw new Error('Prompt collection not loaded')
  /** Renderer graph removed with the collection. */
  const graph = collectPromptCollectionGraphIds([promptCollectionId])

  /** Loaded client-state IDs removed alongside authoritative collection ownership. */
  const promptClientStateIds = [...graph.contentIds.prompt].filter((id) =>
    promptClientStateCollection.has(id)
  )
  /** Loaded workflow client-state IDs removed alongside authoritative collection ownership. */
  const workflowClientStateIds = [...graph.contentIds.workflow].filter((id) =>
    promptWorkflowClientStateCollection.has(id)
  )
  /** Loaded collection client-state ID removed after the collection mutation succeeds. */
  const hasPromptCollectionClientState = promptCollectionClientStateCollection.has(promptCollectionId)
  /** Shared collection deletion command projected by renderer and main process. */
  const command = { libraryId, promptCollectionId }
  await runImmediateRendererDomainMutation({
    mutation: {
      command,
      plan: planDeletePromptCollectionDomainMutation
    },
    ipc: { channel: 'delete-prompt-collection' },
    renderer: {
      mutate: ({ collections }) => {
        if (promptClientStateIds.length > 0) {
          collections.promptClientState.delete(promptClientStateIds)
        }
        if (workflowClientStateIds.length > 0) {
          collections.promptWorkflowClientState.delete(workflowClientStateIds)
        }
        if (hasPromptCollectionClientState) {
          collections.promptCollectionClientState.delete(promptCollectionId)
        }
      }
    }
  })
}

/** Reorders one prompt collection within its library. */
export const movePromptCollection = async (
  libraryId: string,
  promptCollectionId: string,
  previousEntryId: string | null
): Promise<void> => {
  /** Library whose collection order changes. */
  const library = libraryCollection.get(libraryId)
  if (!library) throw new Error('Library not loaded')
  /** Shared collection reorder command projected in both processes. */
  const command = { libraryId, promptCollectionId, previousEntryId }
  await runImmediateRendererDomainMutation({
    mutation: { command, plan: planMovePromptCollectionDomainMutation },
    ipc: { channel: 'move-prompt-collection' },
    renderer: {}
  })
}
