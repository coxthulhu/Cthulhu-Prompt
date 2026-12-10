import { createCollection } from '@tanstack/svelte-db'
import { isPromptRulesetFull, type PromptRuleset } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { revisionCollectionOptions } from './RevisionCollection'

export const promptRulesetsCollection = createCollection(
  revisionCollectionOptions<PromptRuleset>({
    id: 'prompt-rulesets',
    getKey: (ruleset) => ruleset.id,
    shouldAcceptEqualRevision: ({ currentRecord, nextRecord }) => {
      // Allow a collection load to replace a ruleset summary with its full record.
      return !isPromptRulesetFull(currentRecord) && isPromptRulesetFull(nextRecord)
    }
  })
)
