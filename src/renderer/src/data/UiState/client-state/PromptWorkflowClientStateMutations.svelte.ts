import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
import type {
  PromptWorkflowFull,
  PromptWorkflowPersisted
} from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { Draft } from 'immer'
import { resolvePromptTitleUpdateForPromptIds } from '@shared/domain/prompt/promptFallbackTitle'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptStatusFolderDefinition } from '@shared/domain/prompt/Prompt'
import type { TextMeasurement } from '@renderer/data/UiState/cache/measuredHeightCache'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { mutatePacedPromptWorkflowAutosaveUpdate } from '@renderer/data/Mutations/PromptWorkflowMutations'
import { recordPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
import { promptWorkflowClientState } from './PromptWorkflowClientState'

/** Adds missing client-state records for loaded workflows. */
export const upsertPromptWorkflowClientStates = promptWorkflowClientState.upsertClientStates
/** Deletes workflow client state and associated UI caches. */
export const deletePromptWorkflowClientStates = promptWorkflowClientState.deleteClientStates
/** Deletes one workflow's client state and associated UI cache. */
export const removePromptWorkflowClientState = promptWorkflowClientState.removeClientState
/** Flushes autosaves associated with workflow client state. */
export const flushPromptWorkflowClientStateAutosaves = promptWorkflowClientState.flushAutosaves
/** Clears all workflow client state for the current library. */
export const clearPromptWorkflowClientStateCollection = promptWorkflowClientState.clearClientStateCollection

/** Resolves filename siblings within the workflow's current physical status directory. */
const getSiblingWorkflowIds = (workflowId: string): string[] => {
  /** Current workflow status selects Active or Archived collision scope. */
  const statusFolderId = getPromptStatusFolderDefinition(
    promptWorkflowsCollection.get(workflowId)?.status ?? PromptWorkflowStatus.Active
  ).id
  for (const collection of promptCollectionsCollection.values()) {
    if (collection.kind !== 'workflow') continue
    const workflowIds = getPromptStatusFolderContentIds(collection, statusFolderId)
    if (workflowIds.includes(workflowId)) return workflowIds
  }
  return [workflowId]
}

/** Schedules one authoritative workflow edit and latches its client-state marker. */
const mutatePromptWorkflow = (
  workflowId: string,
  mutateWorkflow: (workflow: Draft<PromptWorkflowPersisted>) => void
): void => {
  mutatePacedPromptWorkflowAutosaveUpdate({
    workflowId,
    debounceMs: AUTOSAVE_MS,
    mutateContent: mutateWorkflow
  })
}

/** Updates a workflow title and schedules its autosave. */
export const setPromptWorkflowTitle = (workflowId: string, title: string): void => {
  /** Canonical workflow receiving the title edit. */
  const workflow = promptWorkflowsCollection.get(workflowId)!
  const nextTitleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getSiblingWorkflowIds(workflowId),
    lookupPrompt: (contentId) => promptWorkflowsCollection.get(contentId),
    promptId: workflowId,
    currentTitle: workflow.title,
    currentFallbackTitle: workflow.fallbackTitle,
    nextTitle: title
  })
  if (
    workflow.title === nextTitleFields.title &&
    workflow.fallbackTitle === nextTitleFields.fallbackTitle
  ) {
    return
  }

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptWorkflow(workflowId, (draft) => {
    Object.assign(draft, nextTitleFields)
    draft.modifiedAt = modifiedAt
  })
}

/** Updates workflow text, records its height, and schedules its autosave. */
export const setPromptWorkflowText = (
  workflowId: string,
  workflowText: string,
  measurement: TextMeasurement
): void => {
  /** Canonical full workflow receiving the text edit. */
  const workflow = promptWorkflowsCollection.get(workflowId) as PromptWorkflowFull
  const textChanged = workflow.workflowText !== workflowText
  recordPromptEditorMeasuredHeight(workflowId, measurement, textChanged)
  if (!textChanged) return

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptWorkflow(workflowId, (draft) => {
    draft.workflowText = workflowText
    draft.modifiedAt = modifiedAt
  })
}
