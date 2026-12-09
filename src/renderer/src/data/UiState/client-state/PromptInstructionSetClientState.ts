import {
  type PromptInstructionSetClientStateRecord,
  promptInstructionSetClientStateCollection
} from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { createMarkdownContentClientState } from './MarkdownContentClientState'
import { clearPromptEditorMeasuredHeights } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Lifecycle helpers for instruction set client state and editor measurements. */
export const promptInstructionSetClientState = createMarkdownContentClientState<PromptInstructionSetClientStateRecord>({
  authoritativeCollectionId: promptInstructionSetsCollection.id,
  getClientState: (instructionSetId) => promptInstructionSetClientStateCollection.get(instructionSetId),
  getClientStates: () => promptInstructionSetClientStateCollection.toArray,
  getClientStateIds: () =>
    Array.from(promptInstructionSetClientStateCollection.keys(), (id) => String(id)),
  insertClientStates: (clientStates) => {
    promptInstructionSetClientStateCollection.insert(clientStates)
  },
  deleteClientStates: (instructionSetIds) => {
    promptInstructionSetClientStateCollection.delete(instructionSetIds)
  },
  createClientState: (instructionSetId) => ({ id: instructionSetId, isEdited: false }),
  beforeDelete: clearPromptEditorMeasuredHeights
})
