import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { noteClientStateCollection } from '@renderer/data/Collections/NoteClientStateCollection'
import {
  createPacedRevisionUpdateMutationRunner,
  createRevisionMutationRunner
} from './RevisionMutation'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { systemSettingsClientStateCollection } from '@renderer/data/Collections/SystemSettingsClientStateCollection'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'

export {
  mutatePacedUpdateTransaction,
  sendPacedUpdateTransactionIfPresent,
  submitPacedUpdateTransactionAndWait,
  submitAllPacedUpdateTransactionsAndWait
} from './RevisionMutationTransactionRegistry'

const revisionCollections = {
  userPersistence: userPersistenceCollection,
  systemSettings: systemSettingsCollection,
  library: libraryCollection,
  promptCollection: promptCollectionsCollection,
  category: categoryCollection,
  note: notesCollection,
  prompt: promptsCollection,
  promptInstructionSet: promptInstructionSetsCollection,
  attachedNoteUiState: attachedNoteUiStateCollection,
  libraryUiState: libraryUiStateCollection,
}

const clientStateCollections = {
  noteClientState: noteClientStateCollection,
  promptClientState: promptClientStateCollection,
  promptInstructionSetClientState: promptInstructionSetClientStateCollection,
  promptCollectionClientState: promptCollectionClientStateCollection,
  systemSettingsClientState: systemSettingsClientStateCollection
}

const optimisticCollections = {
  ...revisionCollections,
  ...clientStateCollections
}

export const mutatePacedRevisionUpdateTransaction = createPacedRevisionUpdateMutationRunner(
  revisionCollections,
  optimisticCollections,
  clientStateCollections
)

export const runRevisionMutation = createRevisionMutationRunner(
  revisionCollections,
  optimisticCollections,
  clientStateCollections
)
