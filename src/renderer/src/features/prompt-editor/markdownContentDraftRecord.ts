import { NO_INSTRUCTION_SET_LABEL, INSTRUCTION_SET_NOT_SELECTED_LABEL } from '@renderer/common/emptyStateText'
import type { PromptFull, PromptInstructionSetReference } from '@shared/domain/prompt/Prompt'
import type { PromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import type { StandaloneNote } from '@shared/domain/note/Note'

/** Editor view model for one full prompt, instruction set, or standalone note, shared by the collection and single-prompt screens. */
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
  instructionSets?: PromptInstructionSetReference[] | null
  instructionSetName?: string
  instructionSetState?: 'not-selected' | 'no-instruction-set' | 'selected'
  isEdited: boolean
}

/** Projects a full prompt with its resolved instruction set label and session edit marker. */
export const buildPromptDraftRecord = (
  prompt: PromptFull,
  instructionSetTitleById: Record<string, string>,
  isEdited: boolean
): MarkdownContentDraftRecord => {
  // Resolved names drive both the compact label and its additional-instruction-set count.
  const instructionSetNames = (prompt.instructionSets ?? []).flatMap((instructionSet) => {
    const title = instructionSetTitleById[instructionSet.id]
    return title === undefined ? [] : [title]
  })
  // Missing references are skipped so the first available instruction set names the selection.
  const instructionSetName = instructionSetNames[0]
  return {
    id: prompt.id,
    attachedNoteId: prompt.attachedNoteId,
    title: prompt.title,
    fallbackTitle: prompt.fallbackTitle,
    modifiedAt: prompt.modifiedAt,
    text: prompt.promptText,
    ...(prompt.instructionSets !== undefined ? { instructionSets: prompt.instructionSets } : {}),
    instructionSetName:
      prompt.instructionSets === undefined
        ? INSTRUCTION_SET_NOT_SELECTED_LABEL
        : instructionSetName === undefined
          ? NO_INSTRUCTION_SET_LABEL
          : instructionSetNames.length > 1
            ? `${instructionSetName} + ${instructionSetNames.length - 1} More`
            : instructionSetName,
    // Missing instruction set ids use the same indicator treatment as No Instruction Set.
    instructionSetState:
      prompt.instructionSets === undefined
        ? 'not-selected'
        : instructionSetName === undefined
          ? 'no-instruction-set'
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

/** Projects a full instruction set with its session edit marker. */
export const buildInstructionSetDraftRecord = (
  instructionSet: PromptInstructionSetFull,
  isEdited: boolean
): MarkdownContentDraftRecord => ({
  id: instructionSet.id,
  attachedNoteId: instructionSet.attachedNoteId,
  title: instructionSet.title,
  fallbackTitle: instructionSet.fallbackTitle,
  modifiedAt: instructionSet.modifiedAt,
  text: instructionSet.instructionSetText,
  isEdited
})
