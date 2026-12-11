import {
  parseCreatePromptWorkflowDomainCommand,
  parseUpdatePromptWorkflowDomainCommand,
  planCreatePromptWorkflowDomainMutation,
  planPromptWorkflowUpdate,
  type CreatePromptWorkflowDomainCommand,
  type UpdatePromptWorkflowDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { setupMarkdownContentMutationHandlers } from './MarkdownContentMutations'

export const setupPromptWorkflowMutationHandlers = (): void => {
  setupMarkdownContentMutationHandlers<
    CreatePromptWorkflowDomainCommand,
    UpdatePromptWorkflowDomainCommand
  >({
    kind: 'workflow',
    channels: {
      create: 'create-prompt-workflow',
      update: 'update-prompt-workflow',
      delete: 'delete-prompt-workflow'
    },
    createDomain: {
      parseCommand: parseCreatePromptWorkflowDomainCommand,
      plan: planCreatePromptWorkflowDomainMutation
    },
    updateDomain: {
      parseCommand: parseUpdatePromptWorkflowDomainCommand,
      plan: planPromptWorkflowUpdate
    },
  })
}
