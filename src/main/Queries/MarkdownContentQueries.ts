import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptInstructionSetPersisted } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import {
  buildPromptSnapshot,
  buildPromptInstructionSetSnapshot,
  getLoadedPromptEntries,
  getLoadedPromptInstructionSetEntries
} from '../Data/DataSnapshotHelpers'

export const loadPromptCollectionMarkdownContents = (
  promptCollections: Array<RevisionEnvelope<PromptCollection>>
): {
  promptIds: string[]
  promptInstructionSetIds: string[]
  prompts: Array<RevisionEnvelope<PromptPersisted>>
  promptInstructionSets: Array<RevisionEnvelope<PromptInstructionSetPersisted>>
} => {
  const promptIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'prompt')
  )
  const promptInstructionSetIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'instructionSet')
  )
  const prompts = getLoadedPromptEntries(promptIds).map(buildPromptSnapshot)
  return {
    promptIds: prompts.map((prompt) => prompt.id),
    promptInstructionSetIds,
    prompts,
    promptInstructionSets: getLoadedPromptInstructionSetEntries(promptInstructionSetIds).map(
      buildPromptInstructionSetSnapshot
    )
  }
}
