import { createPromptFull, createPromptSummary, isPromptFull, type PromptFull } from '@shared/domain/prompt/Prompt'
import {
  createPromptInstructionSetFull,
  isPromptInstructionSetFull,
  type PromptInstructionSetFull
} from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import type { LoadPromptCollectionInitialResult } from '@shared/domain/prompt-collection/PromptCollection'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import type { PromptCollectionContentKind } from '@shared/domain/prompt-collection/PromptCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import {
  deletePromptClientStates,
  upsertPromptClientStates
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  deletePromptInstructionSetClientStates,
  upsertPromptInstructionSetClientStates
} from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'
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

/** Clears instruction set measurements whose canonical full text is changing. */
const clearChangedInstructionSetMeasurements = (instructionSets: PromptInstructionSetFull[]): void => {
  /** Instruction Set IDs whose cached editor height no longer matches canonical text. */
  const changedInstructionSetIds = instructionSets.flatMap((instructionSet) => {
    /** Canonical instruction set record present before this authoritative load. */
    const current = promptInstructionSetsCollection.get(instructionSet.id)
    return !current ||
      !isPromptInstructionSetFull(current) ||
      current.instructionSetText !== instructionSet.instructionSetText
      ? [instructionSet.id]
      : []
  })
  clearPromptEditorMeasuredHeights(changedInstructionSetIds)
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
    kind: 'instructionSet',
    getLibraryIds: (result) => new Set(result.promptInstructionSets.map((instructionSet) => instructionSet.id)),
    applyLibraryResult: (result) => {
      const snapshots = result.promptInstructionSets.map((instructionSet) => ({
        ...instructionSet,
        data: createPromptInstructionSetFull(instructionSet.data)
      }))
      clearChangedInstructionSetMeasurements(snapshots.map((instructionSet) => instructionSet.data))
      promptInstructionSetsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptInstructionSetClientStates(snapshots.map((instructionSet) => instructionSet.data))
    },
    applyCollectionResult: (result) => {
      const snapshots = result.promptInstructionSets.map((instructionSet) => ({
        ...instructionSet,
        data: createPromptInstructionSetFull(instructionSet.data)
      }))
      clearChangedInstructionSetMeasurements(snapshots.map((instructionSet) => instructionSet.data))
      promptInstructionSetsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptInstructionSetClientStates(snapshots.map((instructionSet) => instructionSet.data))
    },
    delete: (instructionSetIds) => {
      promptInstructionSetsCollection.utils.deleteManyAuthoritative(instructionSetIds)
      deletePromptInstructionSetClientStates(instructionSetIds)
    }
  }
]
