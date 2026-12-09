import type { PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'

export enum PromptStatus {
  Todo = 'Todo',
  InProgress = 'InProgress',
  /** Prompts reserved for future work. */
  Backlog = 'Backlog',
  Completed = 'Completed',
  Archived = 'Archived'
}

/** Status accepted by shared task/instruction set layout and movement infrastructure. */
export type PromptContentStatus = PromptStatus | PromptInstructionSetStatus

/** Stable identifier for one code-defined prompt status folder. */
export enum PromptStatusFolderId {
  Active = 'active',
  Completed = 'completed',
  Archived = 'archived',
  /** Independently ordered future work within a prompt collection. */
  Backlog = 'backlog'
}

/** Ordering behavior owned by one prompt status folder. */
export type PromptStatusFolderOrdering = 'category' | 'finalizedAt'

/** Code-defined metadata that maps prompt statuses to one physical status folder. */
export type PromptStatusFolderDefinition = {
  id: PromptStatusFolderId
  directoryName: string
  /** User-facing group name used by trees and filters. */
  label: string
  /** Status assigned when creating a prompt or entering this group. */
  entryStatus: PromptStatus
  statuses: readonly PromptStatus[]
  ordering: PromptStatusFolderOrdering
  isFinal: boolean
}

/** Extensible registry of prompt status folders and their ordering behavior. */
export const PROMPT_STATUS_FOLDER_REGISTRY = {
  [PromptStatusFolderId.Active]: {
    id: PromptStatusFolderId.Active,
    directoryName: 'Active',
    label: 'Active',
    entryStatus: PromptStatus.Todo,
    statuses: [PromptStatus.Todo, PromptStatus.InProgress],
    ordering: 'category',
    isFinal: false
  },
  [PromptStatusFolderId.Completed]: {
    id: PromptStatusFolderId.Completed,
    directoryName: 'Completed',
    label: 'Completed',
    entryStatus: PromptStatus.Completed,
    statuses: [PromptStatus.Completed],
    ordering: 'finalizedAt',
    isFinal: true
  },
  [PromptStatusFolderId.Archived]: {
    id: PromptStatusFolderId.Archived,
    directoryName: 'Archived',
    label: 'Archived',
    entryStatus: PromptStatus.Archived,
    statuses: [PromptStatus.Archived],
    ordering: 'finalizedAt',
    isFinal: true
  },
  [PromptStatusFolderId.Backlog]: {
    id: PromptStatusFolderId.Backlog,
    directoryName: 'Backlog',
    label: 'Backlog',
    entryStatus: PromptStatus.Backlog,
    statuses: [PromptStatus.Backlog],
    ordering: 'category',
    isFinal: false
  }
} as const satisfies Record<PromptStatusFolderId, PromptStatusFolderDefinition>

/** Status-folder definitions retained in their code-defined display order. */
export const PROMPT_STATUS_FOLDERS = Object.values(PROMPT_STATUS_FOLDER_REGISTRY)

/** Shared behavior triggered by editor interactions for one status. */
export type PromptStatusBehavior = {
  /** Status assigned after successfully copying this prompt. */
  copyStatus?: PromptStatus
}

/** Successful copying starts or resumes work regardless of the prompt's current workflow. */
export const PROMPT_STATUS_BEHAVIORS: Record<PromptStatus, PromptStatusBehavior> = {
  [PromptStatus.Todo]: {
    copyStatus: PromptStatus.InProgress
  },
  [PromptStatus.InProgress]: {},
  [PromptStatus.Backlog]: { copyStatus: PromptStatus.InProgress },
  [PromptStatus.Completed]: { copyStatus: PromptStatus.InProgress },
  [PromptStatus.Archived]: { copyStatus: PromptStatus.InProgress }
}

/** Default group selected when opening a prompt library. */
export const DEFAULT_PROMPT_STATUS_FOLDER_ID = PromptStatusFolderId.Active

/** Reports whether an unknown value is one stable prompt status-folder identity. */
export const isPromptStatusFolderId = (value: unknown): value is PromptStatusFolderId =>
  PROMPT_STATUS_FOLDERS.some((statusFolder) => statusFolder.id === value)

/** Reports whether an unknown value is one of the code-defined prompt statuses. */
export const isPromptStatus = (value: unknown): value is PromptStatus =>
  PROMPT_STATUS_FOLDERS.some((statusFolder) =>
    (statusFolder.statuses as readonly unknown[]).includes(value)
  )

/** Returns the status-folder definition that owns one prompt status. */
export const getPromptStatusFolderDefinition = (
  status: PromptContentStatus
): PromptStatusFolderDefinition => {
  if (status === PromptInstructionSetStatus.Active) return PROMPT_STATUS_FOLDER_REGISTRY.active
  /** Registry entry whose status set contains the requested status. */
  const definition = PROMPT_STATUS_FOLDERS.find((candidate) =>
    candidate.statuses.some((candidateStatus) => candidateStatus === status)
  )
  if (!definition) throw new Error(`Prompt status folder not found: ${status}`)
  return definition
}

/** Reports whether one prompt status is final. */
export const isFinalPromptStatus = (status: PromptContentStatus): boolean =>
  getPromptStatusFolderDefinition(status).isFinal

// Ordered reference to an instruction set selected for a prompt.
export type PromptInstructionSetReference = {
  id: string
}

export type PromptSummary = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  fallbackTitle: string
  modifiedAt: string
  category?: string
  instructionSets?: PromptInstructionSetReference[] | null
  status: PromptContentStatus
  finalizedAt?: string
  loadingState: 'summary'
}

export type PromptFull = {
  id: string
  /** GUID of the separately persisted attached note. */
  attachedNoteId?: string
  title: string
  createdAt: string
  modifiedAt: string
  category?: string
  promptText: string
  fallbackTitle: string
  instructionSets?: PromptInstructionSetReference[] | null
  status: PromptContentStatus
  finalizedAt?: string
  loadingState: 'full'
}

export type Prompt = PromptSummary | PromptFull

// Prompt data as stored on disk and sent through prompt mutations.
export type PromptPersisted = Omit<PromptFull, 'loadingState'>

// Prompt data loaded during library bootstrap for tree/title hydration.
export type PromptSummaryData = Pick<
  PromptPersisted,
  | 'id'
  | 'attachedNoteId'
  | 'title'
  | 'fallbackTitle'
  | 'modifiedAt'
  | 'category'
  | 'instructionSets'
  | 'status'
  | 'finalizedAt'
>

export const createPromptSummary = (prompt: PromptSummaryData): PromptSummary => ({
  id: prompt.id,
  ...(prompt.attachedNoteId ? { attachedNoteId: prompt.attachedNoteId } : {}),
  title: prompt.title,
  fallbackTitle: prompt.fallbackTitle,
  modifiedAt: prompt.modifiedAt,
  ...(prompt.category !== undefined ? { category: prompt.category } : {}),
  ...(prompt.instructionSets !== undefined ? { instructionSets: prompt.instructionSets } : {}),
  status: prompt.status,
  ...(isFinalPromptStatus(prompt.status) && prompt.finalizedAt
    ? { finalizedAt: prompt.finalizedAt }
    : {}),
  loadingState: 'summary'
})

export const createPromptFull = (prompt: PromptPersisted): PromptFull => ({
  id: prompt.id,
  ...(prompt.attachedNoteId ? { attachedNoteId: prompt.attachedNoteId } : {}),
  title: prompt.title,
  createdAt: prompt.createdAt,
  modifiedAt: prompt.modifiedAt,
  ...(prompt.category !== undefined ? { category: prompt.category } : {}),
  promptText: prompt.promptText,
  fallbackTitle: prompt.fallbackTitle,
  ...(prompt.instructionSets !== undefined ? { instructionSets: prompt.instructionSets } : {}),
  status: prompt.status,
  ...(isFinalPromptStatus(prompt.status) && prompt.finalizedAt
    ? { finalizedAt: prompt.finalizedAt }
    : {}),
  loadingState: 'full'
})

export const isPromptFull = (prompt: Prompt): prompt is PromptFull => {
  return prompt.loadingState === 'full'
}

/** Complete location of a prompt or instruction set; final statuses have no manual predecessor. */
export type PromptLocation = {
  promptCollectionId: string
  categoryId: string | null
  previousEntryId: string | null
  status: PromptContentStatus
}

/** Selects the entity-specific status when entering a shared physical folder. */
export const getContentStatusFolderEntryStatus = (
  kind: PromptCollectionKind,
  folderId: PromptStatusFolderId
): PromptContentStatus => {
  if (kind !== 'prompt') {
    if (folderId === PromptStatusFolderId.Active) return PromptInstructionSetStatus.Active
    if (folderId === PromptStatusFolderId.Archived) return PromptInstructionSetStatus.Archived
    throw new Error(`Unsupported ${kind} status folder: ${folderId}`)
  }
  return PROMPT_STATUS_FOLDER_REGISTRY[folderId].entryStatus
}

/** Returns workflow groups exposed by a task or instruction set collection. */
export const getContentStatusFolders = (kind: PromptCollectionKind): PromptStatusFolderDefinition[] =>
  PROMPT_STATUS_FOLDERS.filter((group) => kind === 'prompt' ||
    group.id === PromptStatusFolderId.Active || group.id === PromptStatusFolderId.Archived)
