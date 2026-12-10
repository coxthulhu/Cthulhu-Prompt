import { createCollection, localOnlyCollectionOptions } from '@tanstack/svelte-db'

/** Renderer-session client state for one ruleset. */
export type PromptRulesetClientStateRecord = {
  id: string
  isEdited: boolean
}

/** Latches a ruleset's edited marker for the remainder of the renderer session. */
export const markPromptRulesetClientStateEdited = (
  clientState: PromptRulesetClientStateRecord
): PromptRulesetClientStateRecord => {
  clientState.isEdited = true
  return clientState
}

/** Local-only renderer-session state for rulesets. */
export const promptRulesetClientStateCollection = createCollection(
  localOnlyCollectionOptions<PromptRulesetClientStateRecord>({
    id: 'prompt-ruleset-client-state',
    getKey: (clientState) => clientState.id
  })
)
