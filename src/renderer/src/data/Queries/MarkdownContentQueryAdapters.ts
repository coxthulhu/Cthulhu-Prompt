import { createPromptFull, createPromptSummary, isPromptFull, type PromptFull } from '@shared/domain/prompt/Prompt'
import {
  createPromptWorkflowFull,
  isPromptWorkflowFull,
  type PromptWorkflowFull
} from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { LoadPromptCollectionInitialResult } from '@shared/domain/prompt-collection/PromptCollection'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import type { PromptCollectionContentKind } from '@shared/domain/prompt-collection/PromptCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import {
  deletePromptClientStates,
  upsertPromptClientStates
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  deletePromptWorkflowClientStates,
  upsertPromptWorkflowClientStates
} from '@renderer/data/UiState/client-state/PromptWorkflowClientStateMutations.svelte.ts'
import { clearPromptEditorMeasuredHeights } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Clears prompt measurements whose canonical full text is changing. */
const clearChangedPromptMeasurements = (prompts: PromptFull[]): void => {
  /** Prompt IDs whose cached editor height no longer matches canonical text. */
  const changedPromptIds = prompts.flatMap((prompt) => {
    /** Canonical prompt record present before this authoritative load. */
    const current = promptsCollection.get(prompt.id)
    return !current || !isPromptFull(current) || current.promptText !== prompt.promptText
      ? [prompt.id]
      : []
  })
  clearPromptEditorMeasuredHeights(changedPromptIds)
}

/** Clears workflow measurements whose canonical full text is changing. */
const clearChangedWorkflowMeasurements = (workflows: PromptWorkflowFull[]): void => {
  /** Workflow IDs whose cached editor height no longer matches canonical text. */
  const changedWorkflowIds = workflows.flatMap((workflow) => {
    /** Canonical workflow record present before this authoritative load. */
    const current = promptWorkflowsCollection.get(workflow.id)
    return !current ||
      !isPromptWorkflowFull(current) ||
      current.workflowText !== workflow.workflowText
      ? [workflow.id]
      : []
  })
  clearPromptEditorMeasuredHeights(changedWorkflowIds)
}

type MarkdownContentQueryAdapter = {
  kind: PromptCollectionContentKind
  getLibraryIds: (result: LoadLibraryByPathResult & { success: true }) => Set<string>
  applyLibraryResult: (result: LoadLibraryByPathResult & { success: true }) => void
  applyCollectionResult: (result: LoadPromptCollectionInitialResult & { success: true }) => void
  delete: (contentIds: string[]) => void
}

export const markdownContentQueryAdapters: readonly MarkdownContentQueryAdapter[] = [
  {
    kind: 'prompt',
    getLibraryIds: (result) => new Set(result.prompts.map((prompt) => prompt.id)),
    applyLibraryResult: (result) => {
      promptsCollection.utils.upsertManyAuthoritative(
        result.prompts.map((prompt) => ({ ...prompt, data: createPromptSummary(prompt.data) }))
      )
      upsertPromptClientStates(result.prompts.map((prompt) => prompt.data))
    },
    applyCollectionResult: (result) => {
      const snapshots = result.prompts.map((prompt) => ({
        ...prompt,
        data: createPromptFull(prompt.data)
      }))
      clearChangedPromptMeasurements(snapshots.map((prompt) => prompt.data))
      promptsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptClientStates(snapshots.map((prompt) => prompt.data))
    },
    delete: (promptIds) => {
      promptsCollection.utils.deleteManyAuthoritative(promptIds)
      deletePromptClientStates(promptIds)
    }
  },
  {
    kind: 'workflow',
    getLibraryIds: (result) => new Set(result.promptWorkflows.map((workflow) => workflow.id)),
    applyLibraryResult: (result) => {
      const snapshots = result.promptWorkflows.map((workflow) => ({
        ...workflow,
        data: createPromptWorkflowFull(workflow.data)
      }))
      clearChangedWorkflowMeasurements(snapshots.map((workflow) => workflow.data))
      promptWorkflowsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptWorkflowClientStates(snapshots.map((workflow) => workflow.data))
    },
    applyCollectionResult: (result) => {
      const snapshots = result.promptWorkflows.map((workflow) => ({
        ...workflow,
        data: createPromptWorkflowFull(workflow.data)
      }))
      clearChangedWorkflowMeasurements(snapshots.map((workflow) => workflow.data))
      promptWorkflowsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptWorkflowClientStates(snapshots.map((workflow) => workflow.data))
    },
    delete: (workflowIds) => {
      promptWorkflowsCollection.utils.deleteManyAuthoritative(workflowIds)
      deletePromptWorkflowClientStates(workflowIds)
    }
  }
]
