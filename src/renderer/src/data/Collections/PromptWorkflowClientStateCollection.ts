import { createCollection, localOnlyCollectionOptions } from '@tanstack/svelte-db'

/** Renderer-session client state for one workflow. */
export type PromptWorkflowClientStateRecord = {
  id: string
  isEdited: boolean
}

/** Latches a workflow's edited marker for the remainder of the renderer session. */
export const markPromptWorkflowClientStateEdited = (
  clientState: PromptWorkflowClientStateRecord
): PromptWorkflowClientStateRecord => {
  clientState.isEdited = true
  return clientState
}

/** Local-only renderer-session state for workflows. */
export const promptWorkflowClientStateCollection = createCollection(
  localOnlyCollectionOptions<PromptWorkflowClientStateRecord>({
    id: 'prompt-workflow-client-state',
    getKey: (clientState) => clientState.id
  })
)
