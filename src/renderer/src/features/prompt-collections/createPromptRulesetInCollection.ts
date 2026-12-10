import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { createPromptRuleset } from '@renderer/data/Mutations/PromptRulesetMutations'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { DEFAULT_PROMPT_RULESET_FALLBACK_TITLE } from '@shared/domain/prompt/promptFallbackTitle'
import type { PromptRulesetFull } from '@shared/domain/prompt-ruleset/PromptRuleset'

/** Creates a ruleset with the initial text of its destination category. */
export const createPromptRulesetInCollection = (
  promptCollectionId: string,
  previousEntryId: string | null,
  categoryId: string | null = null
): { rulesetId: string; persistence: Promise<void> } => {
  /** Stable identity shared by the optimistic ruleset and its saved record. */
  const rulesetId = compactGuid(window.crypto.randomUUID())
  /** Creation and modification timestamps start together. */
  const now = getCurrentIsoSecondTimestamp()
  /** Initial ruleset body and metadata used by the create command. */
  const ruleset: PromptRulesetFull = {
    id: rulesetId,
    title: '',
    fallbackTitle: DEFAULT_PROMPT_RULESET_FALLBACK_TITLE,
    createdAt: now,
    modifiedAt: now,
    rulesetText: categoryId === null ? '' : categoryCollection.get(categoryId)!.initialPromptText,
    loadingState: 'full'
  }

  return {
    rulesetId,
    persistence: createPromptRuleset(
      promptCollectionId,
      ruleset,
      previousEntryId,
      categoryId
    )
  }
}
