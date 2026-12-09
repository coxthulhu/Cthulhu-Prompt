/** Instruction sets have availability states, independent of task workflow. */
export enum PromptInstructionSetStatus {
  Active = 'Active',
  Archived = 'Archived'
}

export const isPromptInstructionSetStatus = (value: unknown): value is PromptInstructionSetStatus =>
  value === PromptInstructionSetStatus.Active || value === PromptInstructionSetStatus.Archived

export type PromptInstructionSetSummary = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  category?: string
  /** Availability within its instruction set collection. */
  status?: PromptInstructionSetStatus
  /** Time this instruction set entered Archived. */
  finalizedAt?: string
  loadingState: 'summary'
}

export type PromptInstructionSetFull = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  createdAt: string
  modifiedAt: string
  category?: string
  instructionSetText: string
  /** Availability within its instruction set collection. */
  status?: PromptInstructionSetStatus
  /** Time this instruction set entered Archived. */
  finalizedAt?: string
  loadingState: 'full'
}

export type PromptInstructionSet = PromptInstructionSetSummary | PromptInstructionSetFull

// Instruction set data as stored on disk.
export type PromptInstructionSetPersisted = Omit<PromptInstructionSetFull, 'loadingState'>

// Instruction set data loaded during library bootstrap for tree/title hydration.
export type PromptInstructionSetSummaryData = Pick<
  PromptInstructionSetPersisted,
  'id' | 'attachedNoteId' | 'title' | 'fallbackTitle' | 'modifiedAt' | 'category' | 'status' | 'finalizedAt'
>

export const createPromptInstructionSetSummary = (
  instructionSet: PromptInstructionSetSummaryData
): PromptInstructionSetSummary => ({
  ...instructionSet,
  status: instructionSet.status ?? PromptInstructionSetStatus.Active,
  loadingState: 'summary'
})

export const createPromptInstructionSetFull = (
  instructionSet: PromptInstructionSetPersisted
): PromptInstructionSetFull => ({
  ...instructionSet,
  status: instructionSet.status ?? PromptInstructionSetStatus.Active,
  loadingState: 'full'
})

export const isPromptInstructionSetFull = (
  instructionSet: PromptInstructionSet
): instructionSet is PromptInstructionSetFull => instructionSet.loadingState === 'full'
