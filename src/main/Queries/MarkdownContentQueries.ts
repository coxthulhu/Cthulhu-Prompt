import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptWorkflowPersisted } from '@shared/domain/prompt-workflow/PromptWorkflow'
import {
  buildPromptSnapshot,
  buildPromptWorkflowSnapshot,
  getLoadedPromptEntries,
  getLoadedPromptWorkflowEntries
} from '../Data/DataSnapshotHelpers'

export const loadPromptCollectionMarkdownContents = (
  promptCollections: Array<RevisionEnvelope<PromptCollection>>
): {
  promptIds: string[]
  promptWorkflowIds: string[]
  prompts: Array<RevisionEnvelope<PromptPersisted>>
  promptWorkflows: Array<RevisionEnvelope<PromptWorkflowPersisted>>
} => {
  const promptIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'prompt')
  )
  const promptWorkflowIds = promptCollections.flatMap((collection) =>
    getMarkdownContentIds(collection.data, 'workflow')
  )
  const prompts = getLoadedPromptEntries(promptIds).map(buildPromptSnapshot)
  return {
    promptIds: prompts.map((prompt) => prompt.id),
    promptWorkflowIds,
    prompts,
    promptWorkflows: getLoadedPromptWorkflowEntries(promptWorkflowIds).map(
      buildPromptWorkflowSnapshot
    )
  }
}
