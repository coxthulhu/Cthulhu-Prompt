import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { submitPacedUpdateTransactionAndWait } from '@renderer/data/IpcFramework/RevisionCollections'

/** Legacy accordion identity used while importing its sections into collection snapshots. */
export const PROMPT_STATUS_ACCORDION_PERSISTENCE_ID = 'sidebar-prompt-statuses'

/** Flushes each library's complete tab session before unloading its data. */
export const flushLibraryUiStateAutosaves = async (): Promise<void> => {
  await Promise.allSettled(libraryUiStateCollection.toArray.map((record) =>
    submitPacedUpdateTransactionAndWait(libraryUiStateCollection.id, record.libraryId)
  ))
}
