import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { createPromptWorkflow } from '@renderer/data/Mutations/PromptWorkflowMutations'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { DEFAULT_PROMPT_WORKFLOW_FALLBACK_TITLE } from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptWorkflowFull } from '@shared/domain/prompt-workflow/PromptWorkflow'

/** Creates a workflow with the initial text of its destination category. */
export const createPromptWorkflowInCollection = (
  promptCollectionId: string,
  previousEntryId: string | null,
  categoryId: string | null = null
): { workflowId: string; persistence: Promise<void> } => {
  /** Stable identity shared by the optimistic workflow and its saved record. */
  const workflowId = compactGuid(window.crypto.randomUUID())
  /** Creation and modification timestamps start together. */
  const now = getCurrentIsoSecondTimestamp()
  /** Initial workflow body and metadata used by the create command. */
  const workflow: PromptWorkflowFull = {
    id: workflowId,
    title: '',
    fallbackTitle: DEFAULT_PROMPT_WORKFLOW_FALLBACK_TITLE,
    createdAt: now,
    modifiedAt: now,
    workflowText: categoryId === null ? '' : categoryCollection.get(categoryId)!.initialPromptText,
    loadingState: 'full'
  }

  return {
    workflowId,
    persistence: createPromptWorkflow(
      promptCollectionId,
      workflow,
      previousEntryId,
      categoryId
    )
  }
}
