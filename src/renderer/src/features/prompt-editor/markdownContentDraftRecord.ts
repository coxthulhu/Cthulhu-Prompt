import { NO_RULESET_LABEL, RULESET_NOT_SELECTED_LABEL } from '@renderer/common/emptyStateText'
import type { PromptFull, PromptRulesetReference } from '@shared/domain/prompt/Prompt'
import type { PromptRulesetFull } from '@shared/domain/prompt-ruleset/PromptRuleset'
import type { StandaloneNote } from '@shared/domain/note/Note'

/** Editor view model for one full prompt, ruleset, or standalone note, shared by the collection and single-prompt screens. */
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
  rulesets?: PromptRulesetReference[] | null
  rulesetName?: string
  rulesetState?: 'not-selected' | 'no-ruleset' | 'selected'
  isEdited: boolean
}

/** Projects a full prompt with its resolved ruleset label and session edit marker. */
export const buildPromptDraftRecord = (
  prompt: PromptFull,
  rulesetTitleById: Record<string, string>,
  isEdited: boolean
): MarkdownContentDraftRecord => {
  // Resolved names drive both the compact label and its additional-ruleset count.
  const rulesetNames = (prompt.rulesets ?? []).flatMap((ruleset) => {
    const title = rulesetTitleById[ruleset.id]
    return title === undefined ? [] : [title]
  })
  // Missing references are skipped so the first available ruleset names the selection.
  const rulesetName = rulesetNames[0]
  return {
    id: prompt.id,
    attachedNoteId: prompt.attachedNoteId,
    title: prompt.title,
    fallbackTitle: prompt.fallbackTitle,
    modifiedAt: prompt.modifiedAt,
    text: prompt.promptText,
    ...(prompt.rulesets !== undefined ? { rulesets: prompt.rulesets } : {}),
    rulesetName:
      prompt.rulesets === undefined
        ? RULESET_NOT_SELECTED_LABEL
        : rulesetName === undefined
          ? NO_RULESET_LABEL
          : rulesetNames.length > 1
            ? `${rulesetName} + ${rulesetNames.length - 1} More`
            : rulesetName,
    // Missing ruleset ids use the same indicator treatment as No Ruleset.
    rulesetState:
      prompt.rulesets === undefined
        ? 'not-selected'
        : rulesetName === undefined
          ? 'no-ruleset'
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

/** Projects a full ruleset with its session edit marker. */
export const buildRulesetDraftRecord = (
  ruleset: PromptRulesetFull,
  isEdited: boolean
): MarkdownContentDraftRecord => ({
  id: ruleset.id,
  attachedNoteId: ruleset.attachedNoteId,
  title: ruleset.title,
  fallbackTitle: ruleset.fallbackTitle,
  modifiedAt: ruleset.modifiedAt,
  text: ruleset.rulesetText,
  isEdited
})
