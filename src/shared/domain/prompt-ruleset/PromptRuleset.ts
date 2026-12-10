/** Rulesets have availability states, independent of task workflow. */
export enum PromptRulesetStatus {
  Active = 'Active',
  Archived = 'Archived'
}

export const isPromptRulesetStatus = (value: unknown): value is PromptRulesetStatus =>
  value === PromptRulesetStatus.Active || value === PromptRulesetStatus.Archived

export type PromptRulesetSummary = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  category?: string
  /** Availability within its ruleset collection. */
  status?: PromptRulesetStatus
  /** Time this ruleset entered Archived. */
  finalizedAt?: string
  loadingState: 'summary'
}

export type PromptRulesetFull = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  createdAt: string
  modifiedAt: string
  category?: string
  rulesetText: string
  /** Availability within its ruleset collection. */
  status?: PromptRulesetStatus
  /** Time this ruleset entered Archived. */
  finalizedAt?: string
  loadingState: 'full'
}

export type PromptRuleset = PromptRulesetSummary | PromptRulesetFull

// Ruleset data as stored on disk.
export type PromptRulesetPersisted = Omit<PromptRulesetFull, 'loadingState'>

// Ruleset data loaded during library bootstrap for tree/title hydration.
export type PromptRulesetSummaryData = Pick<
  PromptRulesetPersisted,
  'id' | 'attachedNoteId' | 'title' | 'fallbackTitle' | 'modifiedAt' | 'category' | 'status' | 'finalizedAt'
>

export const createPromptRulesetSummary = (
  ruleset: PromptRulesetSummaryData
): PromptRulesetSummary => ({
  ...ruleset,
  status: ruleset.status ?? PromptRulesetStatus.Active,
  loadingState: 'summary'
})

export const createPromptRulesetFull = (
  ruleset: PromptRulesetPersisted
): PromptRulesetFull => ({
  ...ruleset,
  status: ruleset.status ?? PromptRulesetStatus.Active,
  loadingState: 'full'
})

export const isPromptRulesetFull = (
  ruleset: PromptRuleset
): ruleset is PromptRulesetFull => ruleset.loadingState === 'full'
