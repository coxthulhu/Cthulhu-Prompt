import { libraryTabCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { submitPacedUpdateTransactionAndWait } from '@renderer/data/IpcFramework/RevisionCollections'

/** Persistence identity of the collection sidebar's status accordion. */
export const PROMPT_STATUS_ACCORDION_PERSISTENCE_ID = 'sidebar-prompt-statuses'

/** Flushes the current window’s pending tab locations before unloading its data. */
export const flushLibraryUiStateAutosaves = async (): Promise<void> => {
  await Promise.allSettled(libraryTabCollection.toArray.map((record) =>
    submitPacedUpdateTransactionAndWait(libraryTabCollection.id, record.id)
  ))
}
