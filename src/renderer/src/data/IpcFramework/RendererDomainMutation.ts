import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import type { Transaction } from '@tanstack/svelte-db'
import {
  assertValidDomainChanges,
  buildDomainTargetKey,
  isDomainMutationConflict,
  type DomainChange,
  type RendererDomainEntityType,
  type DomainMutationRequest,
  type DomainMutationResponsePayload,
  type DomainPlanner,
  type DomainPlannerEntityMap,
  type DomainRevisionExpectation,
  type DomainState,
  type DomainTarget
} from '@shared/domain/DomainChanges'
import {
  createPromptFull,
  type Prompt,
  type PromptSummaryData
} from '@shared/domain/prompt/Prompt'
import {
  createPromptWorkflowFull,
  type PromptWorkflow,
  type PromptWorkflowSummaryData
} from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { IpcMutationPayloadResult } from '@shared/ipc/IpcResult'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import {
  getRendererRevisionCollection,
  reconcileRendererAuthoritativeSnapshots
} from './AuthoritativeSnapshots'
import {
  mutatePacedRevisionUpdateTransaction,
  runRevisionMutation
} from './RevisionCollections'

/** Revision mutation options used to expose the existing optimistic helper map. */
type DomainRevisionMutationOptions = Parameters<
  typeof runRevisionMutation<DomainMutationResponsePayload>
>[0]

/** Renderer-only optimistic changes applied alongside shared domain changes. */
type RendererOnlyMutation = DomainRevisionMutationOptions['mutateOptimistically']

/** Collection helpers available to a feature's optimistic renderer callback. */
export type RendererMutationCollections = Parameters<RendererOnlyMutation>[0]['collections']

/** Grouped shared command and planner inputs for an immediate renderer mutation. */
type RendererDomainMutationDefinition<TCommand> = {
  command: TCommand
  plan: DomainPlanner<TCommand>
}

/** Grouped IPC routing inputs for an immediate renderer mutation. */
type RendererDomainMutationIpc = {
  channel: string
}

/** Renderer-only optimistic changes applied alongside shared domain changes. */
type RendererDomainMutationState = {
  mutate?: RendererOnlyMutation
}

/** Inputs accepted by the immediate renderer domain mutation framework. */
export type ImmediateRendererDomainMutationOptions<TCommand> = {
  mutation: RendererDomainMutationDefinition<TCommand>
  ipc: RendererDomainMutationIpc
  renderer: RendererDomainMutationState
}

/** Dispatch configuration for one single-target paced domain mutation. */
type RendererDomainMutationPacing = {
  /** Authoritative entity that exclusively owns the pending paced transaction. */
  target: DomainTarget
  /** Inactivity window restarted after every same-target mutation call. */
  debounceMs: number
  /** Optional input validation performed immediately before queueing persistence. */
  validateBeforeEnqueue?: (transaction: Transaction<any>) => boolean
}

/** Inputs accepted by the paced renderer domain mutation framework. */
export type PacedRendererDomainMutationOptions<TCommand> = {
  mutation: RendererDomainMutationDefinition<TCommand>
  ipc: RendererDomainMutationIpc
  renderer: RendererDomainMutationState
  pacing: RendererDomainMutationPacing
}

/** Latest replacement command and plan owned by one pending paced transaction. */
type LatestPacedRendererDomainMutation = {
  command: unknown
  plan: DomainChange[]
  ipcChannel: string
}

/** Weak transaction metadata used to replace the command persisted by merged edits. */
const latestPacedRendererDomainMutationByTransaction = new WeakMap<
  Transaction<any>,
  LatestPacedRendererDomainMutation
>()

/** Removes enumerable TanStack virtual fields before strict command IPC validation. */
const stripRendererDomainCommandVirtualProps = <TCommand>(command: TCommand): TCommand => {
  if (typeof command !== 'object' || command === null || Array.isArray(command)) return command
  /** Exact command entries excluding renderer-only collection metadata. */
  const entries = Object.entries(command).filter(([key]) => !key.startsWith('$'))
  return Object.fromEntries(entries) as TCommand
}

/** Removes the renderer-only loading discriminator from a prompt projection. */
const toPromptDomainProjection = (prompt: Prompt): DomainPlannerEntityMap['prompt'] => {
  /** Loading discriminator excluded from shared domain planning. */
  const { loadingState: _loadingState, ...projection } = prompt
  return projection as PromptSummaryData | DomainPlannerEntityMap['prompt']
}

/** Removes the renderer-only loading discriminator from a workflow projection. */
const toPromptWorkflowDomainProjection = (
  promptWorkflow: PromptWorkflow
): DomainPlannerEntityMap['promptWorkflow'] => {
  /** Loading discriminator excluded from shared domain planning. */
  const { loadingState: _loadingState, ...projection } = promptWorkflow
  return projection as PromptWorkflowSummaryData | DomainPlannerEntityMap['promptWorkflow']
}

/** Reads one entity from the renderer's authoritative revision collections. */
const getRendererDomainEntity = <TEntityType extends RendererDomainEntityType>(
  entityType: TEntityType,
  id: string
): DomainPlannerEntityMap[TEntityType] | undefined => {
  switch (entityType) {
    case 'attachedNoteUiState':
      return attachedNoteUiStateCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'note':
      return notesCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'systemSettings':
      return systemSettingsCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'library':
      return libraryCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'promptCollection':
      return promptCollectionsCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'category':
      return categoryCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'prompt': {
      /** Renderer prompt projected into its shared domain representation. */
      const prompt = promptsCollection.get(id)
      return (prompt ? toPromptDomainProjection(prompt) : undefined) as
        | DomainPlannerEntityMap[TEntityType]
        | undefined
    }
    case 'promptWorkflow': {
      /** Renderer workflow projected into its shared domain representation. */
      const promptWorkflow = promptWorkflowsCollection.get(id)
      return (promptWorkflow ? toPromptWorkflowDomainProjection(promptWorkflow) : undefined) as
        | DomainPlannerEntityMap[TEntityType]
        | undefined
    }
    case 'userPersistence':
      return userPersistenceCollection.get(id) as DomainPlannerEntityMap[TEntityType] | undefined
    case 'libraryUiState':
      return libraryUiStateCollection.get(id) as
        | DomainPlannerEntityMap[TEntityType]
        | undefined
  }
}

/** Reads every loaded entity of one type from renderer revision collections. */
const getAllRendererDomainEntities = <TEntityType extends RendererDomainEntityType>(
  entityType: TEntityType
): ReadonlyArray<DomainPlannerEntityMap[TEntityType]> => {
  switch (entityType) {
    case 'attachedNoteUiState':
      return attachedNoteUiStateCollection.toArray as unknown as Array<DomainPlannerEntityMap[TEntityType]>
    case 'note':
      return notesCollection.toArray as unknown as Array<DomainPlannerEntityMap[TEntityType]>
    case 'systemSettings':
      return systemSettingsCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'library':
      return libraryCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'promptCollection':
      return promptCollectionsCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'category':
      return categoryCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'prompt':
      return promptsCollection.toArray.map(toPromptDomainProjection) as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'promptWorkflow':
      return promptWorkflowsCollection.toArray.map(toPromptWorkflowDomainProjection) as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'userPersistence':
      return userPersistenceCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
    case 'libraryUiState':
      return libraryUiStateCollection.toArray as unknown as Array<
        DomainPlannerEntityMap[TEntityType]
      >
  }
}

/** Shared domain state backed by current renderer revision collections. */
const rendererDomainState: DomainState = {
  get: getRendererDomainEntity,
  getAll: getAllRendererDomainEntities
}

/** Applies one shared domain change through optimistic collection helpers. */
const applyRendererDomainChange = (
  collections: Parameters<RendererOnlyMutation>[0]['collections'],
  change: DomainChange
): void => {
  if (change.type === 'delete') {
    /** Revision collection whose optimistic record may be absent for an optional delete. */
    const collection = getRendererRevisionCollection(change.entityType)
    if (!collection.has(change.id)) return
    collections[change.entityType].delete(change.id)
    return
  }

  if (change.type === 'update') {
    collections[change.entityType].update(change.id, change.recipe)
    return
  }

  switch (change.entityType) {
    case 'prompt':
      collections.prompt.insert(createPromptFull(change.data))
      return
    case 'promptWorkflow':
      collections.promptWorkflow.insert(createPromptWorkflowFull(change.data))
      return
    default:
      collections[change.entityType].insert(change.data)
  }
}

/** Captures authoritative revision expectations for renderer-computed domain targets. */
const buildRendererDomainExpectations = (
  changes: readonly DomainChange[]
): DomainRevisionExpectation[] =>
  changes.flatMap((change) => {
    /** Renderer revision collection for the planned target. */
    const collection = getRendererRevisionCollection(change.entityType)
    if (
      change.type === 'delete' &&
      collection.utils.targetPolicy === 'deleteIfPresent'
    ) {
      return []
    }
    if (change.type === 'insert') {
      return [{
        entityType: change.entityType,
        id: change.id,
        expected: 'absent' as const
      }]
    }
    return [collection.utils.hasAuthoritative(change.id)
      ? {
          entityType: change.entityType,
          id: change.id,
          expected: 'revision' as const,
          revision: collection.utils.getAuthoritativeRevision(change.id)
        }
      : {
          entityType: change.entityType,
          id: change.id,
          expected: 'absent' as const
        }]
  })

/** Enforces the documented single-target replacement contract for paced domain plans. */
const assertPacedDomainPlanTargetsOnly = (
  changes: readonly DomainChange[],
  target: DomainTarget
): void => {
  if (
    changes.length !== 1 ||
    buildDomainTargetKey(changes[0]!) !== buildDomainTargetKey(target)
  ) {
    throw new Error(
      `Paced domain mutation must modify exactly its declared target ${buildDomainTargetKey(target)}`
    )
  }
}

/** Runs one optimistic shared domain plan through the existing immediate mutation queue. */
export const runImmediateRendererDomainMutation = async <TCommand>(
  options: ImmediateRendererDomainMutationOptions<TCommand>
): Promise<void> => {
  /** Shared mutation plan computed before applying renderer optimism. */
  const plan = options.mutation.plan(rendererDomainState, options.mutation.command)
  if (isDomainMutationConflict(plan)) throw new Error(plan.reason)
  assertValidDomainChanges(plan)

  await runRevisionMutation<DomainMutationResponsePayload>({
    mutateOptimistically: (helpers) => {
      for (const change of plan) applyRendererDomainChange(helpers.collections, change)
      options.renderer.mutate?.(helpers)
    },
    persistMutations: async ({ invoke }) => {
      /** Latest authoritative expectations captured after earlier queued mutations settle. */
      const expectations = buildRendererDomainExpectations(plan)
      /** Generic domain IPC response for success or authoritative conflict. */
      const result = await invoke<{
        payload: DomainMutationRequest<TCommand>
      }>(options.ipc.channel, {
        payload: {
          command: stripRendererDomainCommandVirtualProps(options.mutation.command),
          expectations
        }
      }) as IpcMutationPayloadResult<DomainMutationResponsePayload>
      return result
    },
    handleSuccessOrConflictResponse: (payload) => {
      reconcileRendererAuthoritativeSnapshots(payload.snapshots)
    },
    conflictMessage: `Domain mutation conflict on ${options.ipc.channel}`
  })
}

/**
 * Applies one optimistic single-entity replacement plan and debounces its latest command.
 * Paced callers must use set-style commands, declare the plan's only authoritative target,
 * and keep the planner, IPC channel, renderer configuration, and validation stable while that
 * target has a pending transaction.
 */
export const mutatePacedRendererDomainMutation = <TCommand>(
  options: PacedRendererDomainMutationOptions<TCommand>
): void => {
  /** Shared single-target plan computed against the latest optimistic renderer state. */
  const plan = options.mutation.plan(rendererDomainState, options.mutation.command)
  if (isDomainMutationConflict(plan)) throw new Error(plan.reason)
  assertValidDomainChanges(plan)
  assertPacedDomainPlanTargetsOnly(plan, options.pacing.target)

  /** Existing paced revision transaction used to merge optimism and serialize persistence. */
  const transaction = mutatePacedRevisionUpdateTransaction<DomainMutationResponsePayload>({
    collectionId: getRendererRevisionCollection(options.pacing.target.entityType).id,
    elementId: options.pacing.target.id,
    debounceMs: options.pacing.debounceMs,
    validateBeforeEnqueue: options.pacing.validateBeforeEnqueue,
    mutateOptimistically: (helpers) => {
      applyRendererDomainChange(helpers.collections, plan[0]!)
      options.renderer.mutate?.(helpers)
    },
    persistMutations: async ({ invoke, transaction }) => {
      /** Latest same-target invocation replacing earlier commands in this transaction. */
      const latestMutation = latestPacedRendererDomainMutationByTransaction.get(transaction)!
      /** Authoritative expectations captured after earlier globally queued mutations settle. */
      const expectations = buildRendererDomainExpectations(latestMutation.plan)
      /** Generic response produced by persisting only the latest replacement command. */
      const result = (await invoke<{ payload: DomainMutationRequest<TCommand> }>(
        latestMutation.ipcChannel,
        {
          payload: {
            command: stripRendererDomainCommandVirtualProps(
              latestMutation.command as TCommand
            ),
            expectations
          }
        }
      )) as IpcMutationPayloadResult<DomainMutationResponsePayload>
      return result
    },
    handleSuccessOrConflictResponse: (payload) => {
      reconcileRendererAuthoritativeSnapshots(payload.snapshots)
    },
    conflictMessage: `Domain mutation conflict on ${options.ipc.channel}`
  })

  latestPacedRendererDomainMutationByTransaction.set(transaction, {
    command: options.mutation.command,
    plan,
    ipcChannel: options.ipc.channel
  })
}
