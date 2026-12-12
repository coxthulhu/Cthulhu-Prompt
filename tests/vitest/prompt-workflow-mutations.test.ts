import { setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptWorkflowFull } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptWorkflowClientStateCollection } from '@renderer/data/Collections/PromptWorkflowClientStateCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'

const mutatePacedRevisionUpdateTransaction = vi.hoisted(() => vi.fn())
const runRevisionMutation = vi.hoisted(() => vi.fn())
/** Stable transaction identity returned by the paced mutation mock. */
const pacedTransaction = {}

vi.mock('@renderer/data/IpcFramework/RevisionCollections', () => ({
  mutatePacedRevisionUpdateTransaction,
  runRevisionMutation,
  submitPacedUpdateTransactionAndWait: vi.fn()
}))

import {
  createPromptWorkflow,
  deletePromptWorkflow,
  mutatePacedPromptWorkflowAutosaveUpdate
} from '@renderer/data/Mutations/PromptWorkflowMutations'

const workflowCollection = (id: string, workflowIds: string[] = []) => ({
  id,
  kind: 'workflow' as const,
  folderName: id,
  displayName: id,
  statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
    categories: [
      {
        categoryId: null,
        entries: workflowIds.map((id) => ({ kind: 'workflow' as const, id }))
      }
    ]
  } } }),
  settings: { collectionDescription: null }
})

describe('workflow mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mutatePacedRevisionUpdateTransaction.mockReturnValue(pacedTransaction)
    for (const id of ['paced-workflow', 'new-workflow']) {
      promptWorkflowsCollection.utils.deleteAuthoritative(id)
      if (promptWorkflowClientStateCollection.has(id)) {
        promptWorkflowClientStateCollection.delete(id)
      }
    }
    for (const id of ['source-collection', 'destination-collection']) {
      promptCollectionsCollection.utils.deleteAuthoritative(id)
    }
    libraryCollection.utils.deleteAuthoritative('workflow-library')
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'source-collection',
      revision: 1,
      data: workflowCollection('source-collection', ['paced-workflow'])
    })
    libraryCollection.utils.upsertAuthoritative({
      id: 'workflow-library',
      revision: 1,
      data: {
        id: 'workflow-library',
        libraryPath: 'C:\\Library',
        libraryName: 'Library', lastOpenedAt: null,
        /** Existing fixtures start without user favorites. */
        projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [
          { kind: 'collection', id: 'source-collection' },
          { kind: 'collection', id: 'destination-collection' }
        ] }]
      }
    })
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'destination-collection',
      revision: 1,
      data: workflowCollection('destination-collection')
    })
    promptWorkflowsCollection.utils.upsertAuthoritative({
      id: 'paced-workflow',
      revision: 3,
      data: createPromptWorkflowFull({
        id: 'paced-workflow',
        title: 'Paced Workflow',
        fallbackTitle: '',
        createdAt: '2026-07-24T10:00:00.000Z',
        modifiedAt: '2026-07-24T11:00:00.000Z',
        workflowText: 'Use {{value}}.'
      })
    })
  })

  it('registers a paced update that sends a single-target workflow domain command', async () => {
    mutatePacedPromptWorkflowAutosaveUpdate({
      workflowId: 'paced-workflow',
      debounceMs: AUTOSAVE_MS,
      mutateContent: (workflow) => {
        workflow.title = 'Latest Paced Workflow'
        workflow.modifiedAt = '2026-07-24T11:30:00Z'
        workflow.workflowText = 'Use the latest {{value}}.'
      }
    })

    const options = mutatePacedRevisionUpdateTransaction.mock.calls[0]?.[0]
    expect(options).toMatchObject({
      collectionId: 'prompt-workflows',
      elementId: 'paced-workflow',
      debounceMs: AUTOSAVE_MS
    })

    /** Generic invoke spy captures the latest replacement command. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({
      invoke,
      transaction: pacedTransaction
    })

    expect(invoke).toHaveBeenCalledWith('update-prompt-workflow', {
      payload: {
        command: {
          contentId: 'paced-workflow',
          title: 'Latest Paced Workflow',
          fallbackTitle: '',
          modifiedAt: '2026-07-24T11:30:00Z',
          workflowText: 'Use the latest {{value}}.'
        },
        expectations: [
          {
            entityType: 'promptWorkflow',
            id: 'paced-workflow',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })

  it('creates a New Workflow through the domain mutation contract', async () => {
    const workflow = createPromptWorkflowFull({
      id: 'new-workflow',
      title: '',
      fallbackTitle: '',
      createdAt: '',
      modifiedAt: '',
      workflowText: ''
    })

    await createPromptWorkflow('source-collection', workflow, null)

    const options = runRevisionMutation.mock.calls[0]?.[0]
    const insertedWorkflows: object[] = []
    const insertedClientStates: object[] = []
    const sourceCollection = workflowCollection('source-collection', ['paced-workflow'])
    options.mutateOptimistically({
      collections: {
        promptWorkflow: { insert: (value: object) => insertedWorkflows.push(value) },
        promptWorkflowClientState: {
          insert: (value: object) => insertedClientStates.push(value)
        },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof workflowCollection>) => void
          ) => mutate(sourceCollection)
        }
      }
    })
    expect(insertedWorkflows[0]).toMatchObject({
      id: 'new-workflow',
      title: '',
      fallbackTitle: 'New Workflow'
    })
    expect(insertedClientStates[0]).toEqual({
      id: 'new-workflow',
      isEdited: true
    })
    expect(sourceCollection.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'workflow', id: 'new-workflow' },
      { kind: 'workflow', id: 'paced-workflow' }
    ])

    /** Generic invoke spy captures the workflow command and absent insertion expectation. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('create-prompt-workflow', {
      payload: {
        command: {
          promptCollectionId: 'source-collection',
          contentId: 'new-workflow',
          title: '',
          fallbackTitle: '',
          workflowText: '',
          createdAt: expect.any(String),
          categoryId: null,
          previousEntryId: null
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: 'source-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptWorkflow',
            id: 'new-workflow',
            expected: 'absent'
          }
        ]
      }
    })
  })

  it('reconciles the latest workflow snapshot from a delete conflict', async () => {
    await deletePromptWorkflow('source-collection', 'paced-workflow')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]

    deleteOptions.handleSuccessOrConflictResponse({
      snapshots: [
        {
          entityType: 'promptWorkflow',
          id: 'paced-workflow',
          revision: 4,
          data: {
            id: 'paced-workflow',
            title: 'Authoritative Workflow',
            fallbackTitle: '',
            createdAt: '2026-07-24T10:00:00.000Z',
            modifiedAt: '2026-07-24T12:00:00.000Z',
            workflowText: 'Latest server text.'
          }
        }
      ]
    })

    expect(promptWorkflowsCollection.utils.getAuthoritativeRevision('paced-workflow')).toBe(4)
    expect(promptWorkflowsCollection.get('paced-workflow')).toMatchObject({
      title: 'Authoritative Workflow',
      workflowText: 'Latest server text.',
      loadingState: 'full'
    })
    expect(promptWorkflowClientStateCollection.get('paced-workflow')).toMatchObject({
      id: 'paced-workflow',
      isEdited: false
    })
    expect(promptWorkflowClientStateCollection.get('paced-workflow')).not.toHaveProperty(
      'workflowText'
    )
  })

  it('sends workflow deletion and location changes through their IPC channels', async () => {
    await deletePromptWorkflow('source-collection', 'paced-workflow')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]
    const sourceAfterDelete = workflowCollection('source-collection', ['paced-workflow'])
    const deleteWorkflow = vi.fn()
    const deleteClientState = vi.fn()
    deleteOptions.mutateOptimistically({
      collections: {
        promptWorkflow: { delete: deleteWorkflow },
        promptWorkflowClientState: { delete: deleteClientState },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof workflowCollection>) => void
          ) => mutate(sourceAfterDelete)
        }
      }
    })
    expect(deleteWorkflow).toHaveBeenCalledWith('paced-workflow')
    expect(deleteClientState).toHaveBeenCalledWith('paced-workflow')
    expect(sourceAfterDelete.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    /** Generic delete invoke spy captures the library-scoped deletion command. */
    const deleteInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await deleteOptions.persistMutations({ invoke: deleteInvoke, transaction: {} })
    expect(deleteInvoke).toHaveBeenCalledWith('delete-prompt-workflow', {
      payload: {
        command: {
          libraryId: 'workflow-library',
          promptCollectionId: 'source-collection',
          contentId: 'paced-workflow'
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: 'source-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptWorkflow',
            id: 'paced-workflow',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })

    await setPromptLocation('source-collection', 'paced-workflow', {
      promptCollectionId: 'destination-collection',
      categoryId: null,
      previousEntryId: null,
      status: PromptWorkflowStatus.Active
    })
    const moveOptions = runRevisionMutation.mock.calls[1]?.[0]
    const sourceAfterMove = workflowCollection('source-collection', ['paced-workflow'])
    const destinationAfterMove = workflowCollection('destination-collection')
    const updateWorkflow = vi.fn()
    const movedClientState = {
      id: 'paced-workflow',
      isEdited: false
    }
    const updateClientState = vi.fn(
      (_id: string, update: (clientState: typeof movedClientState) => void) =>
        update(movedClientState)
    )
    moveOptions.mutateOptimistically({
      collections: {
        promptCollection: {
          update: (
            id: string,
            mutate: (draft: ReturnType<typeof workflowCollection>) => void
          ) => mutate(id === 'source-collection' ? sourceAfterMove : destinationAfterMove)
        },
        promptWorkflow: { update: updateWorkflow },
        promptWorkflowClientState: { update: updateClientState }
      }
    })
    expect(sourceAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    expect(destinationAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'workflow', id: 'paced-workflow' }
    ])
    expect(updateWorkflow).toHaveBeenCalledWith('paced-workflow', expect.any(Function))
    expect(updateClientState).toHaveBeenCalledWith('paced-workflow', expect.any(Function))
    expect(movedClientState.isEdited).toBe(true)
    /** Generic move invoke spy captures the workflow command and complete target set. */
    const moveInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await moveOptions.persistMutations({ invoke: moveInvoke, transaction: {} })
    expect(moveInvoke).toHaveBeenCalledWith('set-prompt-location', {
      payload: {
        command: {
          kind: 'workflow',
          sourcePromptCollectionId: 'source-collection',
          promptId: 'paced-workflow',
          location: { promptCollectionId: 'destination-collection', categoryId: null, previousEntryId: null, status: PromptWorkflowStatus.Active },
          modifiedAt: expect.any(String)
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: 'source-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptCollection',
            id: 'destination-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptWorkflow',
            id: 'paced-workflow',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })
})
