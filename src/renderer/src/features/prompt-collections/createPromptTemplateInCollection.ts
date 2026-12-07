import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { createPromptTemplate } from '@renderer/data/Mutations/PromptTemplateMutations'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { DEFAULT_PROMPT_TEMPLATE_FALLBACK_TITLE } from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptTemplateFull } from '@shared/domain/prompt-template/PromptTemplate'

/** Creates a template with the initial text of its destination category. */
export const createPromptTemplateInCollection = (
  promptCollectionId: string,
  previousEntryId: string | null,
  categoryId: string | null = null
): { templateId: string; persistence: Promise<void> } => {
  /** Stable identity shared by the optimistic template and its saved record. */
  const templateId = compactGuid(window.crypto.randomUUID())
  /** Creation and modification timestamps start together. */
  const now = getCurrentIsoSecondTimestamp()
  /** Initial template body and metadata used by the create command. */
  const template: PromptTemplateFull = {
    id: templateId,
    title: '',
    fallbackTitle: DEFAULT_PROMPT_TEMPLATE_FALLBACK_TITLE,
    createdAt: now,
    modifiedAt: now,
    templateText: categoryId === null ? '' : categoryCollection.get(categoryId)!.initialPromptText,
    loadingState: 'full'
  }

  return {
    templateId,
    persistence: createPromptTemplate(
      promptCollectionId,
      template,
      previousEntryId,
      categoryId
    )
  }
}
