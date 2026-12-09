import { getPromptStatusFolderDefinition } from '@shared/domain/prompt/Prompt'
import { collectionItemLabel } from '@shared/domain/prompt-collection/PromptCollection'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import type { PromptFull, PromptPersisted, PromptInstructionSetReference } from '@shared/domain/prompt/Prompt'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import type { Draft } from 'immer'
import { resolvePromptTitleUpdateForPromptIds } from '@shared/domain/prompt/promptFallbackTitle'
import type { TextMeasurement } from '@renderer/data/UiState/cache/measuredHeightCache'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { mutatePacedPromptAutosaveUpdate } from '@renderer/data/Mutations/PromptMutations'
import { promptClientState, upsertPromptClientState } from '@renderer/data/UiState/client-state/PromptClientState'
import { recordPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Optimistic authoritative prompt update paired with its session edit marker. */
type PromptOptimisticMutationOptions = {
  mutatePrompt: (draft: Draft<PromptPersisted>) => void
}

/** Returns the timestamp applied to one prompt edit. */
const getPromptModifiedAt = (): string => getCurrentIsoSecondTimestamp()

/** Finds sibling IDs and the owning workflow's fallback title for an optimistic rename. */
const getPromptTitleContext = (promptId: string) => {
  for (const promptCollection of promptCollectionsCollection.values()) {
    if (promptCollection.kind === 'instructionSet') continue
    /** Siblings in the edited prompt's exact status group. */
    const promptIds = getPromptStatusFolderContentIds(
      promptCollection, getPromptStatusFolderDefinition(promptsCollection.get(promptId)!.status).id
    )
    if (promptIds.includes(promptId)) return { promptIds, defaultFallbackTitle: `New ${collectionItemLabel[promptCollection.kind]}` }
  }
  return { promptIds: [promptId] }
}

/** Schedules one authoritative prompt edit and latches its client-state marker. */
const mutatePromptOptimistically = (
  promptId: string,
  { mutatePrompt }: PromptOptimisticMutationOptions
): void => {
  mutatePacedPromptAutosaveUpdate({
    promptId,
    debounceMs: AUTOSAVE_MS,
    mutateContent: mutatePrompt
  })
}

export { upsertPromptClientState }
/** Adds missing client-state records for loaded prompts. */
export const upsertPromptClientStates = promptClientState.upsertClientStates

/** Updates a prompt title and schedules its autosave. */
export const setPromptTitle = (promptId: string, title: string): void => {
  /** Canonical prompt receiving the title edit. */
  const prompt = promptsCollection.get(promptId)!
  const nextTitleFields = resolvePromptTitleUpdateForPromptIds({
    ...getPromptTitleContext(promptId),
    lookupPrompt: (currentPromptId) => promptsCollection.get(currentPromptId),
    promptId,
    currentTitle: prompt.title,
    currentFallbackTitle: prompt.fallbackTitle,
    nextTitle: title
  })
  if (
    prompt.title === nextTitleFields.title &&
    prompt.fallbackTitle === nextTitleFields.fallbackTitle
  ) {
    return
  }

  const modifiedAt = getPromptModifiedAt()
  mutatePromptOptimistically(promptId, {
    mutatePrompt: (draft) => {
      draft.title = nextTitleFields.title
      draft.fallbackTitle = nextTitleFields.fallbackTitle
      draft.modifiedAt = modifiedAt
    }
  })
}

/** Updates prompt text, records its height, and schedules its autosave. */
export const setPromptText = (
  promptId: string,
  promptText: string,
  measurement: TextMeasurement
): void => {
  /** Canonical full prompt receiving the text edit. */
  const prompt = promptsCollection.get(promptId) as PromptFull
  const textChanged = prompt.promptText !== promptText
  recordPromptEditorMeasuredHeight(promptId, measurement, textChanged)
  if (!textChanged) return

  const modifiedAt = getPromptModifiedAt()
  mutatePromptOptimistically(promptId, {
    mutatePrompt: (draft) => {
      draft.promptText = promptText
      draft.modifiedAt = modifiedAt
    }
  })
}

/** Replaces a prompt's ordered instruction set selection and schedules its autosave. */
export const setPromptInstructionSets = (
  promptId: string,
  instructionSets: PromptInstructionSetReference[] | null
): void => {
  const modifiedAt = getPromptModifiedAt()
  mutatePromptOptimistically(promptId, {
    mutatePrompt: (draft) => {
      draft.instructionSets = instructionSets
      draft.modifiedAt = modifiedAt
    }
  })
}

/** Flushes autosaves associated with prompt client state. */
export const flushPromptClientStateAutosaves = promptClientState.flushAutosaves
/** Deletes prompt client state and associated UI caches. */
export const deletePromptClientStates = promptClientState.deleteClientStates
/** Deletes one prompt's client state and associated UI cache. */
export const removePromptClientState = promptClientState.removeClientState
/** Clears all prompt client state for the current library. */
export const clearPromptClientStateCollection = promptClientState.clearClientStateCollection
