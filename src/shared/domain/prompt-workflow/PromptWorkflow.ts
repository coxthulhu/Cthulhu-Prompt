/** Workflows have availability states, independent of task statuses. */
export enum PromptWorkflowStatus {
  Active = 'Active',
  Archived = 'Archived'
}

export const isPromptWorkflowStatus = (value: unknown): value is PromptWorkflowStatus =>
  value === PromptWorkflowStatus.Active || value === PromptWorkflowStatus.Archived

export type PromptWorkflowSummary = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  category?: string
  /** Availability within its workflow collection. */
  status?: PromptWorkflowStatus
  /** Time this workflow entered Archived. */
  finalizedAt?: string
  loadingState: 'summary'
}

export type PromptWorkflowFull = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  createdAt: string
  modifiedAt: string
  category?: string
  workflowText: string
  /** Availability within its workflow collection. */
  status?: PromptWorkflowStatus
  /** Time this workflow entered Archived. */
  finalizedAt?: string
  loadingState: 'full'
}

export type PromptWorkflow = PromptWorkflowSummary | PromptWorkflowFull

// Workflow data as stored on disk.
export type PromptWorkflowPersisted = Omit<PromptWorkflowFull, 'loadingState'>

// Workflow data loaded during library bootstrap for tree/title hydration.
export type PromptWorkflowSummaryData = Pick<
  PromptWorkflowPersisted,
  'id' | 'attachedNoteId' | 'title' | 'fallbackTitle' | 'modifiedAt' | 'category' | 'status' | 'finalizedAt'
>

export const createPromptWorkflowSummary = (
  workflow: PromptWorkflowSummaryData
): PromptWorkflowSummary => ({
  ...workflow,
  status: workflow.status ?? PromptWorkflowStatus.Active,
  loadingState: 'summary'
})

export const createPromptWorkflowFull = (
  workflow: PromptWorkflowPersisted
): PromptWorkflowFull => ({
  ...workflow,
  status: workflow.status ?? PromptWorkflowStatus.Active,
  loadingState: 'full'
})

export const isPromptWorkflowFull = (
  workflow: PromptWorkflow
): workflow is PromptWorkflowFull => workflow.loadingState === 'full'
