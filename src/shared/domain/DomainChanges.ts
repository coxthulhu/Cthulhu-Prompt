import type { AttachedNoteUiState } from '@shared/domain/ui-state/AttachedNoteUiState'
import type { Note } from '@shared/domain/note/Note'
import type { Category } from '@shared/domain/category/Category'
import type { Draft } from 'immer'
import type { PromptPersisted, PromptSummaryData } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptWorkflowPersisted, PromptWorkflowSummaryData } from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { SystemSettings } from '@shared/domain/settings/SystemSettings'
import type { Library } from '@shared/domain/library/Library'
import type { LibraryTab, ClosedCollection } from './ui-state/TabSession'
import type { UserPersistence, WindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import type { WindowPersistence } from './user-persistence/WindowPersistence'
import type {
  LibraryUiState
} from '@shared/domain/ui-state/UiState'
import type { AuthoritativeSnapshotPayload } from '@shared/ipc/AuthoritativeSnapshot'

/** Missing-target behavior applied when an authoritative domain entity is deleted. */
export type DomainTargetPolicy = 'requirePresent' | 'deleteIfPresent'

/** Authoritative entity records supported by the shared domain-planning framework. */
export type DomainEntityMap = {
  systemSettings: SystemSettings
  library: Library
  promptCollection: PromptCollection
  category: Category
  prompt: PromptPersisted
  /** Attached and standalone note records. */
  note: Note
  promptWorkflow: PromptWorkflowPersisted
  userPersistence: UserPersistence
  /** Geometry is owned exclusively by the native window. */
  windowState: WindowPersistence
  /** User-specific visibility independent of note content. */
  attachedNoteUiState: AttachedNoteUiState
  windowUiState: WindowUiState
  libraryUiState: LibraryUiState
  libraryTab: LibraryTab
  closedCollection: ClosedCollection
}
export type DomainEntityType = keyof DomainEntityMap

/** Entities that can be planned optimistically and reconciled over IPC. */
export type RendererDomainEntityType = Exclude<DomainEntityType, 'windowState'>

/** Entity projections that shared planners may read in either process. */
export type DomainPlannerEntityMap = Omit<
  DomainEntityMap,
  'prompt' | 'promptWorkflow'
> & {
  prompt: PromptPersisted | PromptSummaryData
  promptWorkflow: PromptWorkflowPersisted | PromptWorkflowSummaryData
}

/** Immer recipe applied to either a renderer projection or a full main-process entity. */
export type DomainUpdateRecipe<TEntityType extends DomainEntityType> = (
  draft: Draft<DomainPlannerEntityMap[TEntityType]>
) => void

/** One insert, recipe-based update, or delete for a specific domain entity type. */
export type DomainChangeFor<TEntityType extends DomainEntityType> =
  | {
      type: 'insert'
      entityType: TEntityType
      id: string
      data: DomainEntityMap[TEntityType]
    }
  | {
      type: 'update'
      entityType: TEntityType
      id: string
      recipe: DomainUpdateRecipe<TEntityType>
    }
  | {
      type: 'delete'
      entityType: TEntityType
      id: string
    }

export type DomainChange<K extends DomainEntityType = RendererDomainEntityType> = {
  [TEntityType in DomainEntityType]: DomainChangeFor<TEntityType>
}[K]

/** Read-only entity graph supplied by either renderer collections or main committed stores. */
export type DomainState<K extends DomainEntityType = RendererDomainEntityType> = {
  get: <TEntityType extends K>(
    entityType: TEntityType,
    id: string
  ) => DomainPlannerEntityMap[TEntityType] | undefined
  getAll: <TEntityType extends K>(
    entityType: TEntityType
  ) => ReadonlyArray<DomainPlannerEntityMap[TEntityType]>
}

/** Business-invariant conflict found while planning against one authoritative graph. */
export type DomainMutationConflict = {
  status: 'conflict'
  reason: string
  targets: DomainTarget[]
}

/** Shared planner result containing executable changes or authoritative conflict targets. */
export type DomainMutationPlan<K extends DomainEntityType = RendererDomainEntityType> = DomainChange<K>[] | DomainMutationConflict

/** Mutation-specific shared function run against renderer and main domain state. */
export type DomainPlanner<TCommand, K extends DomainEntityType = RendererDomainEntityType> = (
  state: DomainState<K>,
  command: TCommand
) => DomainMutationPlan<K>

/** Runtime parser for one mutation-specific command carried by a domain request. */
export type DomainCommandParser<TCommand> = (value: unknown) => TCommand | null

/** Expected authoritative state for one renderer-computed mutation target. */
export type DomainRevisionExpectation =
  | {
      entityType: RendererDomainEntityType
      id: string
      expected: 'absent'
    }
  | {
      entityType: RendererDomainEntityType
      id: string
      expected: 'revision'
      revision: number
    }

/** Generic IPC payload sent for one shared domain mutation command. */
export type DomainMutationRequest<TCommand> = {
  command: TCommand
  expectations: DomainRevisionExpectation[]
}

/** Generic success or conflict payload returned by every domain mutation channel. */
export type DomainMutationResponsePayload = AuthoritativeSnapshotPayload

/** Revision-bearing entity targeted by a domain mutation plan. */
export type DomainTarget = Pick<DomainChange, 'entityType' | 'id'>

/** Builds the stable key used to compare domain target sets. */
export const buildDomainTargetKey = (target: Pick<DomainChange<DomainEntityType>, 'entityType' | 'id'>): string =>
  `${target.entityType}:${target.id}`

/** The latest close wins across windows. Optional cleanup also tolerates a prior deletion. */
export const requiresRevisionExpectation = (
  change: DomainChange<DomainEntityType>, policy: DomainTargetPolicy
): boolean => change.entityType !== 'closedCollection' && (change.type !== 'delete' || policy !== 'deleteIfPresent')

/** Reports whether a planner result represents a business-invariant conflict. */
export const isDomainMutationConflict = (
  plan: DomainMutationPlan<DomainEntityType>
): plan is DomainMutationConflict => !Array.isArray(plan)

/** Rejects ambiguous plans before either process interprets their side effects. */
export const assertValidDomainChanges = (changes: readonly DomainChange<DomainEntityType>[]): void => {
  const targetKeys = new Set<string>()

  for (const change of changes) {
    const targetKey = buildDomainTargetKey(change)
    if (targetKeys.has(targetKey)) {
      throw new Error(`Multiple domain changes target ${targetKey}`)
    }
    targetKeys.add(targetKey)

    if (change.type !== 'insert') continue
    if ('id' in change.data && change.data.id !== change.id) {
      throw new Error(`Domain change ID does not match its data for ${targetKey}`)
    }
  }
}
