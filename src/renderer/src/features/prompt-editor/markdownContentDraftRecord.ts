import { NO_WORKFLOW_LABEL, WORKFLOW_NOT_SELECTED_LABEL } from '@renderer/common/emptyStateText'
import type { PromptFull, PromptWorkflowReference } from '@shared/domain/prompt/Prompt'
import type { PromptWorkflowFull } from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { StandaloneNote } from '@shared/domain/note/Note'

/** Editor view model for one full prompt, workflow, or standalone note, shared by the collection and single-prompt screens. */
export type MarkdownContentDraftRecord = {
  id: string
  /** Marks a standalone note, whose text is its note body. */
  isNote?: boolean
  /** Attached note identity projected alongside the owner's editor data. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  text: string
  workflows?: PromptWorkflowReference[] | null
  workflowName?: string
  workflowState?: 'not-selected' | 'no-workflow' | 'selected'
  isEdited: boolean
}

/** Projects a full prompt with its resolved workflow label and session edit marker. */
export const buildPromptDraftRecord = (
  prompt: PromptFull,
  workflowTitleById: Record<string, string>,
  isEdited: boolean
): MarkdownContentDraftRecord => {
  // Resolved names drive both the compact label and its additional-workflow count.
  const workflowNames = (prompt.workflows ?? []).flatMap((workflow) => {
    const title = workflowTitleById[workflow.id]
    return title === undefined ? [] : [title]
  })
  // Missing references are skipped so the first available workflow names the selection.
  const workflowName = workflowNames[0]
  return {
    id: prompt.id,
    attachedNoteId: prompt.attachedNoteId,
    title: prompt.title,
    fallbackTitle: prompt.fallbackTitle,
    modifiedAt: prompt.modifiedAt,
    text: prompt.promptText,
    ...(prompt.workflows !== undefined ? { workflows: prompt.workflows } : {}),
    workflowName:
      prompt.workflows === undefined
        ? WORKFLOW_NOT_SELECTED_LABEL
        : workflowName === undefined
          ? NO_WORKFLOW_LABEL
          : workflowNames.length > 1
            ? `${workflowName} + ${workflowNames.length - 1} More`
            : workflowName,
    // Missing workflow ids use the same indicator treatment as No Workflow.
    workflowState:
      prompt.workflows === undefined
        ? 'not-selected'
        : workflowName === undefined
          ? 'no-workflow'
          : 'selected',
    isEdited
  }
}

/** Projects a standalone note with its session edit marker. */
export const buildNoteDraftRecord = (note: StandaloneNote, isEdited: boolean): MarkdownContentDraftRecord => ({
  id: note.id,
  isNote: true,
  title: note.title,
  fallbackTitle: note.fallbackTitle,
  modifiedAt: note.modifiedAt,
  text: note.noteText,
  isEdited
})

/** Projects a full workflow with its session edit marker. */
export const buildWorkflowDraftRecord = (
  workflow: PromptWorkflowFull,
  isEdited: boolean
): MarkdownContentDraftRecord => ({
  id: workflow.id,
  attachedNoteId: workflow.attachedNoteId,
  title: workflow.title,
  fallbackTitle: workflow.fallbackTitle,
  modifiedAt: workflow.modifiedAt,
  text: workflow.workflowText,
  isEdited
})
