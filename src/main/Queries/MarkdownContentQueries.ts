import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptRulesetPersisted } from '@shared/domain/prompt-ruleset/PromptRuleset'
import {
  buildPromptSnapshot,
  buildPromptRulesetSnapshot,
  getLoadedPromptEntries,
  getLoadedPromptRulesetEntries
} from '../Data/DataSnapshotHelpers'

export const loadPromptCollectionMarkdownContents = (
  promptCollections: Array<RevisionEnvelope<PromptCollection>>
): {
  promptIds: string[]
  promptRulesetIds: string[]
  prompts: Array<RevisionEnvelope<PromptPersisted>>
  promptRulesets: Array<RevisionEnvelope<PromptRulesetPersisted>>
} => {
  const promptIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'prompt')
  )
  const promptRulesetIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'ruleset')
  )
  const prompts = getLoadedPromptEntries(promptIds).map(buildPromptSnapshot)
  return {
    promptIds: prompts.map((prompt) => prompt.id),
    promptRulesetIds,
    prompts,
    promptRulesets: getLoadedPromptRulesetEntries(promptRulesetIds).map(
      buildPromptRulesetSnapshot
    )
  }
}
