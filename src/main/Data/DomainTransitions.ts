import { createAttachedNoteUiStateKey } from '@shared/domain/ui-state/AttachedNoteUiState'
import { produce, type Draft } from 'immer'
import type {
  DomainChange,
  DomainEntityMap,
  DomainEntityType,
  DomainRevisionExpectation
} from '@shared/domain/DomainChanges'
import { SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import { USER_PERSISTENCE_ID } from '@shared/domain/user-persistence/UserPersistence'
import { WINDOW_STATE_ID } from '@shared/domain/user-persistence/WindowPersistence'
import type { DomainDataset } from './DomainDataset'
import type { DomainPersistenceFieldsMap } from '../Persistence/PersistenceTypes'

/** One immutable entity node in a projected main-process domain graph. */
export type DomainGraphEntryFor<TEntityType extends DomainEntityType> = {
  revision: number
  data: DomainEntityMap[TEntityType]
  persistenceFields: DomainPersistenceFieldsMap[TEntityType] | null
}

/** Entity maps forming one complete before or after domain graph. */
type DomainGraphEntries = {
  [TEntityType in DomainEntityType]: Map<string, DomainGraphEntryFor<TEntityType>>
}

/** Immutable projected graph read by storage adapters. */
export type DomainGraph = {
  entries: DomainGraphEntries
  get: <TEntityType extends DomainEntityType>(
    entityType: TEntityType,
    id: string
  ) => DomainGraphEntryFor<TEntityType> | undefined
  getAll: <TEntityType extends DomainEntityType>(
    entityType: TEntityType
  ) => ReadonlyArray<DomainGraphEntryFor<TEntityType>>
}

/** One typed domain transition after a shared recipe has been applied exactly once. */
export type DomainTransitionFor<TEntityType extends DomainEntityType> = {
  entityType: TEntityType
  id: string
  before: DomainGraphEntryFor<TEntityType> | null
  after: DomainGraphEntryFor<TEntityType> | null
  expectedRevision: number | undefined
}

/** Strongly typed union of transitions supported by authoritative domain stores. */
export type DomainTransition = {
  [TEntityType in DomainEntityType]: DomainTransitionFor<TEntityType>
}[DomainEntityType]

/** Before/after graphs and their changed entity transitions for one domain mutation. */
export type DomainTransitionProjection = {
  beforeGraph: DomainGraph
  afterGraph: DomainGraph
  transitions: DomainTransition[]
}

/** Creates an empty typed graph-entry registry. */
const createEmptyGraphEntries = (): DomainGraphEntries => ({
  systemSettings: new Map(),
  library: new Map(),
  promptCollection: new Map(),
  category: new Map(),
  note: new Map(),
  prompt: new Map(),
  promptWorkflow: new Map(),
  userPersistence: new Map(),
  windowState: new Map(),
  attachedNoteUiState: new Map(),
  libraryUiState: new Map(),
})

/** Wraps typed entity maps with uniform graph lookup helpers. */
const createDomainGraph = (entries: DomainGraphEntries): DomainGraph => ({
  entries,
  get: (entityType, id) => entries[entityType].get(id) as
    | DomainGraphEntryFor<typeof entityType>
    | undefined,
  getAll: (entityType) => [...entries[entityType].values()] as Array<
    DomainGraphEntryFor<typeof entityType>
  >
})

/** Resolves one committed record's authoritative ID for projected graph capture. */
const getDomainEntityId = <TEntityType extends DomainEntityType>(
  entityType: TEntityType,
  entity: DomainEntityMap[TEntityType]
): string => {
  switch (entityType) {
    case 'systemSettings':
      return SYSTEM_SETTINGS_ID
    case 'userPersistence':
      return USER_PERSISTENCE_ID
    case 'windowState':
      return WINDOW_STATE_ID
    case 'libraryUiState':
      return (entity as DomainEntityMap['libraryUiState']).libraryId
    case 'attachedNoteUiState': {
      /** Library and note identify one portable visibility preference. */
      const uiState = entity as DomainEntityMap['attachedNoteUiState']
      return createAttachedNoteUiStateKey(uiState.libraryId, uiState.noteId)
    }
    default:
      return (entity as { id: string }).id
  }
}

/** Captures every current committed store entry in one dataset as the immutable before graph. */
const captureCommittedDomainGraph = (dataset: DomainDataset): DomainGraph => {
  /** Typed maps populated from every authoritative committed store. */
  const entries = createEmptyGraphEntries()
  /** Domain entity types copied into the projected graph. */
  const entityTypes: DomainEntityType[] = [
    'systemSettings',
    'library',
    'promptCollection',
    'category',
    'note',
    'prompt',
    'promptWorkflow',
    'userPersistence',
    'windowState',
    'attachedNoteUiState',
    'libraryUiState',
  ]

  for (const entityType of entityTypes) {
    for (const entry of dataset[entityType].committedStore.getAllEntries()) {
      /** Domain ID read from the authoritative record. */
      const id = getDomainEntityId(entityType, entry.committed)
      /** Dynamically selected graph map hidden behind this entity-type dispatch boundary. */
      const targetEntries = entries[entityType] as Map<
        string,
        DomainGraphEntryFor<DomainEntityType>
      >
      targetEntries.set(id, {
        revision: entry.revision,
        data: entry.committed,
        persistenceFields: entry.persistenceFields
      } as DomainGraphEntryFor<typeof entityType>)
    }
  }

  return createDomainGraph(entries)
}

/** Copies graph maps while sharing immutable entry objects until a target changes. */
const copyDomainGraph = (graph: DomainGraph): DomainGraph =>
  createDomainGraph({
    systemSettings: new Map(graph.entries.systemSettings),
    library: new Map(graph.entries.library),
    promptCollection: new Map(graph.entries.promptCollection),
    category: new Map(graph.entries.category),
    note: new Map(graph.entries.note),
    prompt: new Map(graph.entries.prompt),
    promptWorkflow: new Map(graph.entries.promptWorkflow),
    userPersistence: new Map(graph.entries.userPersistence),
    windowState: new Map(graph.entries.windowState),
    attachedNoteUiState: new Map(graph.entries.attachedNoteUiState),
    libraryUiState: new Map(graph.entries.libraryUiState),
  })

/** Main commands use the captured revision. Renderer commands use their validated expectations. */
const getExpectedRevision = (
  change: DomainChange<DomainEntityType>,
  expectations: readonly DomainRevisionExpectation[] | undefined,
  committedRevision: number | undefined
): number | undefined => {
  if (change.type === 'insert') return 0
  if (!expectations) return committedRevision
  const expectation = expectations.find(
    (target) => target.entityType === change.entityType && target.id === change.id
  )
  return expectation?.expected === 'revision' ? expectation.revision : undefined
}

/** Projects validated domain changes against one dataset into before/after graphs and executable transitions. */
export const projectDomainTransitions = (
  dataset: DomainDataset,
  changes: readonly DomainChange<DomainEntityType>[],
  expectations?: readonly DomainRevisionExpectation[]
): DomainTransitionProjection => {
  /** Authoritative graph captured before any recipe is evaluated. */
  const beforeGraph = captureCommittedDomainGraph(dataset)
  /** Projected graph receiving each domain change exactly once. */
  const afterGraph = copyDomainGraph(beforeGraph)
  /** Typed transitions produced in the planner's meaningful order. */
  const transitions: DomainTransition[] = []

  for (const change of changes) {
    /** Current graph entry for the planned target. */
    const before = beforeGraph.get(change.entityType, change.id) ?? null
    const expectedRevision = getExpectedRevision(change, expectations, before?.revision)

    if (change.type === 'insert') {
      if (before) throw new Error(`Cannot insert existing ${change.entityType}:${change.id}`)
      /** Newly projected entry without placeholder persistence metadata. */
      const after = {
        revision: 1,
        data: change.data,
        persistenceFields: null
      } as DomainGraphEntryFor<typeof change.entityType>
      afterGraph.entries[change.entityType].set(change.id, after as never)
      transitions.push({
        entityType: change.entityType,
        id: change.id,
        before: null,
        after,
        expectedRevision
      } as DomainTransition)
      continue
    }

    if (!before) {
      if (
        change.type === 'delete' &&
        dataset[change.entityType].targetPolicy === 'deleteIfPresent'
      ) {
        transitions.push({
          entityType: change.entityType,
          id: change.id,
          before: null,
          after: null,
          expectedRevision: undefined
        } as DomainTransition)
        continue
      }
      throw new Error(`Domain transition target not loaded: ${change.entityType}:${change.id}`)
    }
    if (change.type === 'delete') {
      afterGraph.entries[change.entityType].delete(change.id)
      transitions.push({
        entityType: change.entityType,
        id: change.id,
        before,
        after: null,
        expectedRevision
      } as DomainTransition)
      continue
    }

    /** Updated entity produced by applying the shared Immer recipe once. */
    const nextData = produce(
      before.data as DomainEntityMap[DomainEntityType],
      change.recipe as unknown as (draft: Draft<DomainEntityMap[DomainEntityType]>) => void
    ) as DomainEntityMap[typeof change.entityType]
    /** Projected updated entry retaining its current physical location until adapters run. */
    const after = {
      revision: before.revision + 1,
      data: nextData,
      persistenceFields: before.persistenceFields
    } as DomainGraphEntryFor<typeof change.entityType>
    afterGraph.entries[change.entityType].set(change.id, after as never)
    transitions.push({
      entityType: change.entityType,
      id: change.id,
      before,
      after,
      expectedRevision
    } as DomainTransition)
  }

  return { beforeGraph, afterGraph, transitions }
}
