import {
  isPromptWorkflowFull,
  type PromptWorkflowFull,
  type PromptWorkflowPersisted
} from '@shared/domain/prompt-workflow/PromptWorkflow'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import {
  planCreatePromptWorkflowDomainMutation,
  planPromptWorkflowUpdate,
  type CreatePromptWorkflowDomainCommand,
  type UpdatePromptWorkflowDomainCommand
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import {
  markPromptWorkflowClientStateEdited
} from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { createMarkdownContentRendererMutations } from './MarkdownContentMutations'

const toPersisted = (workflow: PromptWorkflowFull): PromptWorkflowPersisted => ({
  id: workflow.id,
  title: workflow.title,
  fallbackTitle: workflow.fallbackTitle,
  createdAt: workflow.createdAt,
  modifiedAt: workflow.modifiedAt,
  ...(workflow.category !== undefined ? { category: workflow.category } : {}),
  status: workflow.status,
  finalizedAt: workflow.finalizedAt,
  workflowText: workflow.workflowText
})

const mutations = createMarkdownContentRendererMutations<
  PromptWorkflowPersisted,
  PromptWorkflowFull,
  CreatePromptWorkflowDomainCommand,
  UpdatePromptWorkflowDomainCommand
>({
  kind: 'workflow',
  label: 'Workflow',
  channels: {
    create: 'create-prompt-workflow',
    update: 'update-prompt-workflow',
    delete: 'delete-prompt-workflow'
  },
  getFullPersisted: (workflowId) => {
    const workflow = promptWorkflowsCollection.get(workflowId)
    return workflow && isPromptWorkflowFull(workflow) ? toPersisted(workflow) : null
  },
  createDomain: {
    plan: planCreatePromptWorkflowDomainMutation,
    /** Builds the deterministic workflow-creation command sent through generic IPC. */
    createCommand: (promptCollectionId, workflow, previousEntryId, categoryId) => ({
      promptCollectionId,
      contentId: workflow.id,
      title: workflow.title,
      fallbackTitle: workflow.fallbackTitle,
      workflowText: workflow.workflowText,
      createdAt: getCurrentIsoSecondTimestamp(),
      categoryId,
      previousEntryId
    })
  },
  updateDomain: {
    plan: planPromptWorkflowUpdate,
    /** Builds the complete editable workflow replacement command. */
    createCommand: (workflow) => ({
      contentId: workflow.id,
      title: workflow.title,
      fallbackTitle: workflow.fallbackTitle,
      modifiedAt: workflow.modifiedAt,
      workflowText: workflow.workflowText
    })
  },
  insertClientStateOptimistically: (collections, workflowId) => {
    collections.promptWorkflowClientState.insert(
      markPromptWorkflowClientStateEdited({ id: workflowId, isEdited: false })
    )
  },
  markClientStateEdited: (collections, workflowId) => {
    collections.promptWorkflowClientState.update(workflowId, (clientState) => {
      markPromptWorkflowClientStateEdited(clientState)
    })
  }
})

export const createPromptWorkflow = mutations.create
export const renamePromptWorkflow = mutations.rename
export const mutatePacedPromptWorkflowAutosaveUpdate = (
  options: Omit<Parameters<typeof mutations.mutatePacedAutosaveUpdate>[0], 'contentId'> & {
    workflowId: string
  }
): void => {
  const { workflowId, ...mutationOptions } = options
  mutations.mutatePacedAutosaveUpdate({ contentId: workflowId, ...mutationOptions })
}
export const deletePromptWorkflow = mutations.delete
