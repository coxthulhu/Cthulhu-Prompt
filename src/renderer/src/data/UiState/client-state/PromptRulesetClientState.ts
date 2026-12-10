import {
  type PromptRulesetClientStateRecord,
  promptRulesetClientStateCollection
} from '@renderer/data/Collections/PromptRulesetClientStateCollection'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import { createMarkdownContentClientState } from './MarkdownContentClientState'
import { clearPromptEditorMeasuredHeights } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Lifecycle helpers for ruleset client state and editor measurements. */
export const promptRulesetClientState = createMarkdownContentClientState<PromptRulesetClientStateRecord>({
  authoritativeCollectionId: promptRulesetsCollection.id,
  getClientState: (rulesetId) => promptRulesetClientStateCollection.get(rulesetId),
  getClientStates: () => promptRulesetClientStateCollection.toArray,
  getClientStateIds: () =>
    Array.from(promptRulesetClientStateCollection.keys(), (id) => String(id)),
  insertClientStates: (clientStates) => {
    promptRulesetClientStateCollection.insert(clientStates)
  },
  deleteClientStates: (rulesetIds) => {
    promptRulesetClientStateCollection.delete(rulesetIds)
  },
  createClientState: (rulesetId) => ({ id: rulesetId, isEdited: false }),
  beforeDelete: clearPromptEditorMeasuredHeights
})
