import { createPromptFull, createPromptSummary, isPromptFull, type PromptFull } from '@shared/domain/prompt/Prompt'
import {
  createPromptRulesetFull,
  isPromptRulesetFull,
  type PromptRulesetFull
} from '@shared/domain/prompt-ruleset/PromptRuleset'
import type { LoadPromptCollectionInitialResult } from '@shared/domain/prompt-collection/PromptCollection'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import type { PromptCollectionContentKind } from '@shared/domain/prompt-collection/PromptCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import {
  deletePromptClientStates,
  upsertPromptClientStates
} from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import {
  deletePromptRulesetClientStates,
  upsertPromptRulesetClientStates
} from '@renderer/data/UiState/client-state/PromptRulesetClientStateMutations.svelte.ts'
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

/** Clears ruleset measurements whose canonical full text is changing. */
const clearChangedRulesetMeasurements = (rulesets: PromptRulesetFull[]): void => {
  /** Ruleset IDs whose cached editor height no longer matches canonical text. */
  const changedRulesetIds = rulesets.flatMap((ruleset) => {
    /** Canonical ruleset record present before this authoritative load. */
    const current = promptRulesetsCollection.get(ruleset.id)
    return !current ||
      !isPromptRulesetFull(current) ||
      current.rulesetText !== ruleset.rulesetText
      ? [ruleset.id]
      : []
  })
  clearPromptEditorMeasuredHeights(changedRulesetIds)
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
    kind: 'ruleset',
    getLibraryIds: (result) => new Set(result.promptRulesets.map((ruleset) => ruleset.id)),
    applyLibraryResult: (result) => {
      const snapshots = result.promptRulesets.map((ruleset) => ({
        ...ruleset,
        data: createPromptRulesetFull(ruleset.data)
      }))
      clearChangedRulesetMeasurements(snapshots.map((ruleset) => ruleset.data))
      promptRulesetsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptRulesetClientStates(snapshots.map((ruleset) => ruleset.data))
    },
    applyCollectionResult: (result) => {
      const snapshots = result.promptRulesets.map((ruleset) => ({
        ...ruleset,
        data: createPromptRulesetFull(ruleset.data)
      }))
      clearChangedRulesetMeasurements(snapshots.map((ruleset) => ruleset.data))
      promptRulesetsCollection.utils.upsertManyAuthoritative(snapshots)
      upsertPromptRulesetClientStates(snapshots.map((ruleset) => ruleset.data))
    },
    delete: (rulesetIds) => {
      promptRulesetsCollection.utils.deleteManyAuthoritative(rulesetIds)
      deletePromptRulesetClientStates(rulesetIds)
    }
  }
]
