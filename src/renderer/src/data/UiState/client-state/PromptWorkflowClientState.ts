import {
  type PromptWorkflowClientStateRecord,
  promptWorkflowClientStateCollection
} from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { createMarkdownContentClientState } from './MarkdownContentClientState'
import { clearPromptEditorMeasuredHeights } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Lifecycle helpers for workflow client state and editor measurements. */
export const promptWorkflowClientState = createMarkdownContentClientState<PromptWorkflowClientStateRecord>({
  authoritativeCollectionId: promptWorkflowsCollection.id,
  getClientState: (workflowId) => promptWorkflowClientStateCollection.get(workflowId),
  getClientStates: () => promptWorkflowClientStateCollection.toArray,
  getClientStateIds: () =>
    Array.from(promptWorkflowClientStateCollection.keys(), (id) => String(id)),
  insertClientStates: (clientStates) => {
    promptWorkflowClientStateCollection.insert(clientStates)
  },
  deleteClientStates: (workflowIds) => {
    promptWorkflowClientStateCollection.delete(workflowIds)
  },
  createClientState: (workflowId) => ({ id: workflowId, isEdited: false }),
  beforeDelete: clearPromptEditorMeasuredHeights
})
