import { createCollection, localOnlyCollectionOptions } from '@tanstack/svelte-db'

/** Renderer-session client state for one instruction set. */
export type PromptInstructionSetClientStateRecord = {
  id: string
  isEdited: boolean
}

/** Latches an instruction set's edited marker for the remainder of the renderer session. */
export const markPromptInstructionSetClientStateEdited = (
  clientState: PromptInstructionSetClientStateRecord
): PromptInstructionSetClientStateRecord => {
  clientState.isEdited = true
  return clientState
}

/** Local-only renderer-session state for instruction sets. */
export const promptInstructionSetClientStateCollection = createCollection(
  localOnlyCollectionOptions<PromptInstructionSetClientStateRecord>({
    id: 'prompt-instruction-set-client-state',
    getKey: (clientState) => clientState.id
  })
)
