import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { libraryUiStateCollection, libraryTabCollection, closedCollectionState, windowUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'

/** Common registry for planning, optimistic writes and reconciliation. */
export const revisionCollections = {
  windowUiState: windowUiStateCollection,
  libraryTab: libraryTabCollection,
  closedCollection: closedCollectionState,
  userPersistence: userPersistenceCollection,
  systemSettings: systemSettingsCollection,
  library: libraryCollection,
  promptCollection: promptCollectionsCollection,
  category: categoryCollection,
  note: notesCollection,
  prompt: promptsCollection,
  promptWorkflow: promptWorkflowsCollection,
  attachedNoteUiState: attachedNoteUiStateCollection,
  libraryUiState: libraryUiStateCollection,
}
