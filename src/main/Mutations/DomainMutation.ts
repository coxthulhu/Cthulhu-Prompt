import { publishCommittedSnapshots, windowIdFor } from '../IpcFramework/WindowSessions'
import { ipcMain, type WebContents } from 'electron'
import {
  assertValidDomainChanges,
  requiresRevisionExpectation,
  buildDomainTargetKey,
  isDomainMutationConflict,
  type DomainCommandParser,
  type DomainChange,
  type DomainEntityType,
  type DomainMutationRequest,
  type DomainMutationResponsePayload,
  type DomainPlanner,
  type DomainPlannerEntityMap,
  type DomainRevisionExpectation,
  type DomainState,
  type DomainTarget
} from '@shared/domain/DomainChanges'
import type { IpcRequestWithPayload } from '@shared/ipc/IpcRequest'
import type { IpcMutationPayloadResult } from '@shared/ipc/IpcResult'
import { runAtomicDomainTransitionTransaction } from '../Data/AtomicDataTransaction'
import { data } from '../Data/Data'
import type { DomainDataset } from '../Data/DomainDataset'
import { projectDomainTransitions } from '../Data/DomainTransitions'
import { enqueueGlobalMutation } from '../Data/GlobalMutationQueue'
import { buildMainAuthoritativeSnapshots } from '../IpcFramework/AuthoritativeSnapshots'
import {
  createRequestParser,
  parseArray,
  parseNumber,
  parseObject,
  parseString,
  parseWireRequestWithPayload,
  type ParsedRequest,
  type Parser
} from '../IpcFramework/IpcValidation'
import { runMutationIpcRequest } from '../IpcFramework/IpcRequest'

/** IPC channel registered for one main domain mutation. */
type MainDomainMutationIpc = {
  channel: string
}

/** Colocated command behavior used by one main domain mutation channel. */
type MainDomainMutationDefinition<TCommand> = {
  parseCommand: DomainCommandParser<TCommand>
  plan: DomainPlanner<TCommand>
}

/** Inputs used to register one generic main-process domain mutation handler. */
export type MainDomainMutationOptions<TCommand> = {
  ipc: MainDomainMutationIpc
  mutation: MainDomainMutationDefinition<TCommand>
}

/** Complete parsed IPC request contract for one domain mutation command. */
type MainDomainMutationRequestParser<TCommand> = (
  request: unknown
) => ParsedRequest<IpcRequestWithPayload<DomainMutationRequest<TCommand>>>

/** Parses one present or absent revision expectation from a domain mutation request. */
const parseDomainRevisionExpectation: Parser<DomainRevisionExpectation> = (value) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw expectation fields inspected according to their discriminant. */
  const record = value as Record<string, unknown>
  /** Runtime-validated domain entity type. */
  const entityType =
    record.entityType === 'systemSettings' ||
    record.entityType === 'library' ||
    record.entityType === 'promptCollection' ||
    record.entityType === 'category' ||
    record.entityType === 'note' ||
    record.entityType === 'prompt' ||
    record.entityType === 'promptWorkflow' ||
    record.entityType === 'userPersistence' ||
    record.entityType === 'attachedNoteUiState' ||
    record.entityType === 'windowUiState' ||
    record.entityType === 'libraryTab' ||
    record.entityType === 'libraryUiState'
      ? record.entityType
      : null
  /** Runtime-validated target ID. */
  const id = parseString(record.id)
  if (!entityType || id === null) return null
  if (record.expected === 'absent' && Object.keys(record).length === 3) {
    return { entityType, id, expected: 'absent' }
  }
  /** Runtime-validated expected revision for a present target. */
  const revision = parseNumber(record.revision)
  return record.expected === 'revision' && revision !== null && Object.keys(record).length === 4
    ? { entityType, id, expected: 'revision', revision }
    : null
}

/** Constructs the complete IPC request parser around one mutation-specific command parser. */
const createDomainMutationRequestParser = <TCommand>(
  commandParser: DomainCommandParser<TCommand>
): MainDomainMutationRequestParser<TCommand> =>
  createRequestParser(
    parseWireRequestWithPayload(
      parseObject<DomainMutationRequest<TCommand>>({
        command: commandParser,
        expectations: parseArray(parseDomainRevisionExpectation)
      })
    )
  )

/** Shared domain state backed by one dataset's committed stores. */
const createDomainState = (dataset: DomainDataset): DomainState<DomainEntityType> => ({
  get: <TEntityType extends DomainEntityType>(entityType: TEntityType, id: string) =>
    dataset[entityType].committedStore.getEntry(id)?.committed as
      | DomainPlannerEntityMap[TEntityType]
      | undefined,
  getAll: <TEntityType extends DomainEntityType>(entityType: TEntityType) =>
    dataset[entityType].committedStore
      .getAllEntries()
      .map((entry) => entry.committed) as Array<DomainPlannerEntityMap[TEntityType]>
})

/** Reports whether renderer expectations exactly match main-computed target keys. */
const hasMatchingDomainTargetSet = (
  expectations: readonly DomainRevisionExpectation[],
  targets: readonly Pick<DomainChange<DomainEntityType>, 'entityType' | 'id'>[]
): boolean => {
  /** Unique renderer expectation keys used to reject duplicates and omissions. */
  const expectationKeys = new Set(expectations.map(buildDomainTargetKey))
  /** Unique main-computed target keys used to reject planner duplicates. */
  const targetKeys = new Set(targets.map(buildDomainTargetKey))
  return (
    expectationKeys.size === expectations.length &&
    targetKeys.size === targets.length &&
    expectationKeys.size === targetKeys.size &&
    [...targetKeys].every((targetKey) => expectationKeys.has(targetKey))
  )
}

/** Reports whether all renderer revisions match current committed target state. */
const hasMatchingDomainRevisions = (
  dataset: DomainDataset,
  expectations: readonly DomainRevisionExpectation[]
): boolean =>
  expectations.every((expectation) => {
    /** Current committed entry for one renderer expectation. */
    const entry = dataset[expectation.entityType].committedStore.getEntry(expectation.id)
    return expectation.expected === 'absent'
      ? entry === null
      : entry !== null && entry.revision === expectation.revision
  })

/** Creates the generic conflict response used by target, revision, and invariant failures. */
const createDomainConflictResponse = (
  dataset: DomainDataset,
  targets: readonly DomainTarget[]
): IpcMutationPayloadResult<DomainMutationResponsePayload> => ({
  success: false,
  conflict: true,
  payload: { snapshots: buildMainAuthoritativeSnapshots(targets, dataset) }
})

/** Renderer commands carry observed revisions. Records that must stay out of the live stores commit to a scratch dataset. */
type MainDomainCommitOptions = {
  expectations?: readonly DomainRevisionExpectation[]
  dataset?: DomainDataset
}

/** Commits a domain command to one dataset while the caller holds the main mutation queue. */
const commitMainDomainMutation = async <TCommand>(
  planner: DomainPlanner<TCommand, DomainEntityType>,
  command: TCommand,
  { expectations: rendererExpectations, dataset = data }: MainDomainCommitOptions = {},
  origin?: WebContents
): Promise<IpcMutationPayloadResult<DomainMutationResponsePayload>> => {
  /** Main-computed shared mutation plan based on latest committed state. */
  const plan = planner(createDomainState(dataset), command)
  if (isDomainMutationConflict(plan)) {
    return createDomainConflictResponse(dataset, plan.targets)
  }
  assertValidDomainChanges(plan)
  /** Correct target set derived exclusively from main-computed domain changes. */
  const targets: DomainTarget[] = plan.filter((change) => change.entityType !== 'windowState')
    .map(({ entityType, id }) => ({ entityType, id }))
  /** Planned targets whose collection policy requires renderer concurrency expectations. */
  const expectedTargets = plan.filter(
    (change) => requiresRevisionExpectation(change, dataset[change.entityType].targetPolicy)
  )
  if (rendererExpectations && origin) {
    for (const { entityType, id } of targets) {
      if ((entityType === 'windowUiState' || entityType === 'libraryUiState') && id !== windowIdFor(origin)) {
        throw new Error('Invalid window session')
      }
      if (entityType === 'libraryTab' && dataset.libraryTab.committedStore.getEntry(id) &&
        !dataset.libraryUiState.committedStore.getEntry(windowIdFor(origin))?.committed.tabIds.includes(id)) {
        throw new Error('Invalid tab owner')
      }
    }
  }
  if (rendererExpectations && (
    !hasMatchingDomainTargetSet(rendererExpectations, expectedTargets) ||
    !hasMatchingDomainRevisions(dataset, rendererExpectations)
  )) {
    return createDomainConflictResponse(dataset, targets)
  }
  if (plan.length === 0) return { success: true, payload: { snapshots: [] } }

  /** Immutable graphs and transitions produced by applying main domain recipes once. */
  const projection = projectDomainTransitions(dataset, plan, rendererExpectations)
  /** Immediate atomic result because the main global queue is already held. */
  const outcome = await runAtomicDomainTransitionTransaction(dataset, projection, { mode: 'immediate' })
  if (outcome.status === 'conflict') return createDomainConflictResponse(dataset, targets)
  return { success: true, payload: { snapshots: buildMainAuthoritativeSnapshots(targets, dataset) } }
}

/** Commits lifecycle changes while the caller owns the main mutation queue. */
export type MainDomainCommit = <TCommand>(
  planner: DomainPlanner<TCommand, DomainEntityType>, command: TCommand, options?: MainDomainCommitOptions
) => Promise<IpcMutationPayloadResult<DomainMutationResponsePayload>>

/** Keeps an operation and its domain commits together in the global queue. */
export const withMainDomainMutation = <T>(
  operation: (commit: MainDomainCommit) => Promise<T>,
  origin?: WebContents
): Promise<T> => enqueueGlobalMutation(() => {
  /** A second commit to one dataset would be a separate transaction, leaving the first durable if it failed. */
  const committedDatasets = new Set<DomainDataset>()
  /** Commits the operation's single change set for each dataset. */
  const commit: MainDomainCommit = async (planner, command, options = {}) => {
    /** Target dataset, which is the live one unless the caller supplies a scratch dataset. */
    const dataset = options.dataset ?? data
    if (committedDatasets.has(dataset)) throw new Error('A main domain mutation commits each dataset once')
    committedDatasets.add(dataset)
    /** Only committed records from the live dataset may leave main. */
    const result = await commitMainDomainMutation(planner, command, options, origin)
    if (result.success && dataset === data && result.payload.snapshots.length) {
      publishCommittedSnapshots(result.payload.snapshots, data.library.committedStore.getAllEntries()[0]?.committed.id ?? null, origin)
    }
    return result
  }
  return operation(commit)
})

/** Serializes domain commands, including renderer commands with observed revisions. */
export const runMainDomainMutation = <TCommand>(
  planner: DomainPlanner<TCommand, DomainEntityType>,
  command: TCommand,
  rendererExpectations?: readonly DomainRevisionExpectation[],
  origin?: WebContents
): Promise<IpcMutationPayloadResult<DomainMutationResponsePayload>> =>
  withMainDomainMutation((commit) => commit(planner, command, { expectations: rendererExpectations }), origin)

/** Validate a renderer mutation and report errors consistently across IPC handlers. */
export const handleDomainMutationRequest = <TCommand>(
  channel: string,
  parseCommand: DomainCommandParser<TCommand>,
  run: (payload: DomainMutationRequest<TCommand>, sender: WebContents) => ReturnType<MainDomainCommit>
): void => {
  /** Complete request parser constructed from the channel's colocated command parser. */
  const parseRequest = createDomainMutationRequestParser(parseCommand)
  ipcMain.handle(channel, async (event, request: unknown) => {
    return await runMutationIpcRequest(request, parseRequest, async (validated) => {
      try {
        return await run(validated.payload, event.sender)
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    })
  })
}

/** Registers one mutation-specific shared planner behind a generic main IPC handler. */
export const handleMainDomainMutation = <TCommand>(
  { ipc, mutation }: MainDomainMutationOptions<TCommand>
): void => handleDomainMutationRequest(ipc.channel, mutation.parseCommand, ({ command, expectations }, sender) =>
  runMainDomainMutation(mutation.plan, command, expectations, sender)
)
