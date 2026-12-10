import { PromptRulesetStatus } from '@shared/domain/prompt-ruleset/PromptRuleset'
import type {
  PromptRulesetFull,
  PromptRulesetPersisted
} from '@shared/domain/prompt-ruleset/PromptRuleset'
import type { Draft } from 'immer'
import { resolvePromptTitleUpdateForPromptIds } from '@shared/domain/prompt/promptFallbackTitle'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptStatusFolderDefinition } from '@shared/domain/prompt/Prompt'
import type { TextMeasurement } from '@renderer/data/UiState/cache/measuredHeightCache'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { mutatePacedPromptRulesetAutosaveUpdate } from '@renderer/data/Mutations/PromptRulesetMutations'
import { recordPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
import { promptRulesetClientState } from './PromptRulesetClientState'

/** Adds missing client-state records for loaded rulesets. */
export const upsertPromptRulesetClientStates = promptRulesetClientState.upsertClientStates
/** Deletes ruleset client state and associated UI caches. */
export const deletePromptRulesetClientStates = promptRulesetClientState.deleteClientStates
/** Deletes one ruleset's client state and associated UI cache. */
export const removePromptRulesetClientState = promptRulesetClientState.removeClientState
/** Flushes autosaves associated with ruleset client state. */
export const flushPromptRulesetClientStateAutosaves = promptRulesetClientState.flushAutosaves
/** Clears all ruleset client state for the current library. */
export const clearPromptRulesetClientStateCollection = promptRulesetClientState.clearClientStateCollection

/** Resolves filename siblings within the ruleset's current physical status directory. */
const getSiblingRulesetIds = (rulesetId: string): string[] => {
  /** Current ruleset status selects Active or Archived collision scope. */
  const statusFolderId = getPromptStatusFolderDefinition(
    promptRulesetsCollection.get(rulesetId)?.status ?? PromptRulesetStatus.Active
  ).id
  for (const collection of promptCollectionsCollection.values()) {
    if (collection.kind !== 'ruleset') continue
    const rulesetIds = getPromptStatusFolderContentIds(collection, statusFolderId)
    if (rulesetIds.includes(rulesetId)) return rulesetIds
  }
  return [rulesetId]
}

/** Schedules one authoritative ruleset edit and latches its client-state marker. */
const mutatePromptRuleset = (
  rulesetId: string,
  mutateRuleset: (ruleset: Draft<PromptRulesetPersisted>) => void
): void => {
  mutatePacedPromptRulesetAutosaveUpdate({
    rulesetId,
    debounceMs: AUTOSAVE_MS,
    mutateContent: mutateRuleset
  })
}

/** Updates a ruleset title and schedules its autosave. */
export const setPromptRulesetTitle = (rulesetId: string, title: string): void => {
  /** Canonical ruleset receiving the title edit. */
  const ruleset = promptRulesetsCollection.get(rulesetId)!
  const nextTitleFields = resolvePromptTitleUpdateForPromptIds({
    promptIds: getSiblingRulesetIds(rulesetId),
    lookupPrompt: (contentId) => promptRulesetsCollection.get(contentId),
    promptId: rulesetId,
    currentTitle: ruleset.title,
    currentFallbackTitle: ruleset.fallbackTitle,
    nextTitle: title
  })
  if (
    ruleset.title === nextTitleFields.title &&
    ruleset.fallbackTitle === nextTitleFields.fallbackTitle
  ) {
    return
  }

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptRuleset(rulesetId, (draft) => {
    Object.assign(draft, nextTitleFields)
    draft.modifiedAt = modifiedAt
  })
}

/** Updates ruleset text, records its height, and schedules its autosave. */
export const setPromptRulesetText = (
  rulesetId: string,
  rulesetText: string,
  measurement: TextMeasurement
): void => {
  /** Canonical full ruleset receiving the text edit. */
  const ruleset = promptRulesetsCollection.get(rulesetId) as PromptRulesetFull
  const textChanged = ruleset.rulesetText !== rulesetText
  recordPromptEditorMeasuredHeight(rulesetId, measurement, textChanged)
  if (!textChanged) return

  const modifiedAt = getCurrentIsoSecondTimestamp()
  mutatePromptRuleset(rulesetId, (draft) => {
    draft.rulesetText = rulesetText
    draft.modifiedAt = modifiedAt
  })
}
