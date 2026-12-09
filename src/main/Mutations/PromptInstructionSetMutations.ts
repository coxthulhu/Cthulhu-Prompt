import {
  parseCreatePromptInstructionSetDomainCommand,
  parseUpdatePromptInstructionSetDomainCommand,
  planCreatePromptInstructionSetDomainMutation,
  planPromptInstructionSetUpdate,
  type CreatePromptInstructionSetDomainCommand,
  type UpdatePromptInstructionSetDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { setupMarkdownContentMutationHandlers } from './MarkdownContentMutations'

export const setupPromptInstructionSetMutationHandlers = (): void => {
  setupMarkdownContentMutationHandlers<
    CreatePromptInstructionSetDomainCommand,
    UpdatePromptInstructionSetDomainCommand
  >({
    kind: 'instructionSet',
    channels: {
      create: 'create-prompt-instruction-set',
      update: 'update-prompt-instruction-set',
      delete: 'delete-prompt-instruction-set'
    },
    createDomain: {
      parseCommand: parseCreatePromptInstructionSetDomainCommand,
      plan: planCreatePromptInstructionSetDomainMutation
    },
    updateDomain: {
      parseCommand: parseUpdatePromptInstructionSetDomainCommand,
      plan: planPromptInstructionSetUpdate
    },
  })
}
