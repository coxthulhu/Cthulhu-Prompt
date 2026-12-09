import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import type {
  PromptInstructionSetFull,
  PromptInstructionSetPersisted
} from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import type { Draft } from 'immer'
import { resolvePromptTitleUpdateForPromptIds } from '@shared/domain/prompt/promptFallbackTitle'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptStatusFolderDefinition } from '@shared/domain/prompt/Prompt'
import type { TextMeasurement } from '@renderer/data/UiState/cache/measuredHeightCache'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { mutatePacedPromptInstructionSetAutosaveUpdate } from '@renderer/data/Mutations/PromptInstructionSetMutations'
import { recordPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
import { promptInstructionSetClientState } from './PromptInstructionSetClientState'

/** Adds missing client-state records for loaded instruction sets. */
export const upsertPromptInstructionSetClientStates = promptInstructionSetClientState.upsertClientStates
/** Deletes instruction set client state and associated UI caches. */
export const deletePromptInstructionSetClientStates = promptInstructionSetClientState.deleteClientStates
/** Deletes one instruction set's client state and associated UI cache. */
export const removePromptInstructionSetClientState = promptInstructionSetClientState.removeClientState
/** Flushes autosaves associated with instruction set client state. */
export const flushPromptInstructionSetClientStateAutosaves = promptInstructionSetClientState.flushAutosaves
/** Clears all instruction set client state for the current library. */
export const clearPromptInstructionSetClientStateCollection = promptInstructionSetClientState.clearClientStateCollection

/** Resolves filename siblings within the instruction set's current physical status directory. */
const getSiblingInstructionSetIds = (instructionSetId: string): string[] => {
  /** Current instruction set status selects Active or Archived collision scope. */
  const statusFolderId = getPromptStatusFolderDefinition(
    promptInstructionSetsCollection.get(instructionSetId)?.status ?? PromptInstructionSetStatus.Active
  ).id
  for (const collection of promptCollectionsCollection.values()) {
    if (collection.kind !== 'instructionSet') continue
    const instructionSetIds = getPromptStatusFolderContentIds(collection, statusFolderId)
    if (instructionSetIds.includes(instructionSetId)) return instructionSetIds
  }
  return [instructionSetId]
}

/** Schedules one authoritative instruction set edit and latches its client-state marker. */
const mutatePromptInstructionSet = (
  instructionSetId: string,
  mutateInstructionSet: (instructionSet: Draft<PromptInstructionSetPersisted>) => void
): void => {
  mutatePacedPromptInstructionSetAutosaveUpdate({
    instructionSetId,
    debounceMs: AUTOSAVE_MS,
    mutateContent: mutateInstructionSet
  })
}

/** Updates an instruction set title and schedules its autosave. */
export const setPromptInstructionSetTitle = (instructionSetId: string, title: string): void => {
  /** Canonical instruction set receiving the title edit. */
  const instructionSet = promptInstructionSetsCollection.get(instructionSetId)!
  const nextTitleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getSiblingInstructionSetIds(instructionSetId),
    lookupPrompt: (contentId) => promptInstructionSetsCollection.get(contentId),
    promptId: instructionSetId,
    currentTitle: instructionSet.title,
    currentFallbackTitle: instructionSet.fallbackTitle,
    nextTitle: title
  })
  if (
    instructionSet.title === nextTitleFields.title &&
    instructionSet.fallbackTitle === nextTitleFields.fallbackTitle
  ) {
    return
  }

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptInstructionSet(instructionSetId, (draft) => {
    Object.assign(draft, nextTitleFields)
    draft.modifiedAt = modifiedAt
  })
}

/** Updates instruction set text, records its height, and schedules its autosave. */
export const setPromptInstructionSetText = (
  instructionSetId: string,
  instructionSetText: string,
  measurement: TextMeasurement
): void => {
  /** Canonical full instruction set receiving the text edit. */
  const instructionSet = promptInstructionSetsCollection.get(instructionSetId) as PromptInstructionSetFull
  const textChanged = instructionSet.instructionSetText !== instructionSetText
  recordPromptEditorMeasuredHeight(instructionSetId, measurement, textChanged)
  if (!textChanged) return

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptInstructionSet(instructionSetId, (draft) => {
    draft.instructionSetText = instructionSetText
    draft.modifiedAt = modifiedAt
  })
}
