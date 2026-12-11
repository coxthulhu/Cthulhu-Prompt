import { revisionCollections } from '@renderer/data/Collections/DomainCollections'
import { noteClientStateCollection } from '@renderer/data/Collections/NoteClientStateCollection'
import {
  createPacedRevisionUpdateMutationRunner,
  createRevisionMutationRunner
} from './RevisionMutation'
import { promptWorkflowClientStateCollection } from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { systemSettingsClientStateCollection } from '@renderer/data/Collections/SystemSettingsClientStateCollection'

export {
  mutatePacedUpdateTransaction,
  sendPacedUpdateTransactionIfPresent,
  submitPacedUpdateTransactionAndWait,
  submitAllPacedUpdateTransactionsAndWait
} from './RevisionMutationTransactionRegistry'

const clientStateCollections = {
  noteClientState: noteClientStateCollection,
  promptClientState: promptClientStateCollection,
  promptWorkflowClientState: promptWorkflowClientStateCollection,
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
