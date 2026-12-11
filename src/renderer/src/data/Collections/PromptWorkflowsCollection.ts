import { createCollection } from '@tanstack/svelte-db'
import { isPromptWorkflowFull, type PromptWorkflow } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { revisionCollectionOptions } from './RevisionCollection'

export const promptWorkflowsCollection = createCollection(
  revisionCollectionOptions<PromptWorkflow>({
    id: 'prompt-workflows',
    getKey: (workflow) => workflow.id,
    shouldAcceptEqualRevision: ({ currentRecord, nextRecord }) => {
      // Allow a collection load to replace a workflow summary with its full record.
      return !isPromptWorkflowFull(currentRecord) && isPromptWorkflowFull(nextRecord)
    }
  })
)
