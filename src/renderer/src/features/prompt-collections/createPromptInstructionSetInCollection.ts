import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { createPromptInstructionSet } from '@renderer/data/Mutations/PromptInstructionSetMutations'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE } from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'

/** Creates an instruction set with the initial text of its destination category. */
export const createPromptInstructionSetInCollection = (
  promptCollectionId: string,
  previousEntryId: string | null,
  categoryId: string | null = null
): { instructionSetId: string; persistence: Promise<void> } => {
  /** Stable identity shared by the optimistic instruction set and its saved record. */
  const instructionSetId = compactGuid(window.crypto.randomUUID())
  /** Creation and modification timestamps start together. */
  const now = getCurrentIsoSecondTimestamp()
  /** Initial instruction set body and metadata used by the create command. */
  const instructionSet: PromptInstructionSetFull = {
    id: instructionSetId,
    title: '',
    fallbackTitle: DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE,
    createdAt: now,
    modifiedAt: now,
    instructionSetText: categoryId === null ? '' : categoryCollection.get(categoryId)!.initialPromptText,
    loadingState: 'full'
  }

  return {
    instructionSetId,
    persistence: createPromptInstructionSet(
      promptCollectionId,
      instructionSet,
      previousEntryId,
      categoryId
    )
  }
}
