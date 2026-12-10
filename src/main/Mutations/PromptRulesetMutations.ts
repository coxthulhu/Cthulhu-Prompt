import {
  parseCreatePromptRulesetDomainCommand,
  parseUpdatePromptRulesetDomainCommand,
  planCreatePromptRulesetDomainMutation,
  planPromptRulesetUpdate,
  type CreatePromptRulesetDomainCommand,
  type UpdatePromptRulesetDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { setupMarkdownContentMutationHandlers } from './MarkdownContentMutations'

export const setupPromptRulesetMutationHandlers = (): void => {
  setupMarkdownContentMutationHandlers<
    CreatePromptRulesetDomainCommand,
    UpdatePromptRulesetDomainCommand
  >({
    kind: 'ruleset',
    channels: {
      create: 'create-prompt-ruleset',
      update: 'update-prompt-ruleset',
      delete: 'delete-prompt-ruleset'
    },
    createDomain: {
      parseCommand: parseCreatePromptRulesetDomainCommand,
      plan: planCreatePromptRulesetDomainMutation
    },
    updateDomain: {
      parseCommand: parseUpdatePromptRulesetDomainCommand,
      plan: planPromptRulesetUpdate
    },
  })
}
