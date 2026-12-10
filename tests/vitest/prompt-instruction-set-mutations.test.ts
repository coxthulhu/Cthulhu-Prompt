import { setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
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
  createPromptInstructionSet,
  deletePromptInstructionSet,
  mutatePacedPromptInstructionSetAutosaveUpdate
} from '@renderer/data/Mutations/PromptInstructionSetMutations'

const instructionSetCollection = (id: string, instructionSetIds: string[] = []) => ({
  id,
  kind: 'instructionSet' as const,
  folderName: id,
  displayName: id,
  statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
    categories: [
      {
        categoryId: null,
        entries: instructionSetIds.map((id) => ({ kind: 'instructionSet' as const, id }))
      }
    ]
  } } }),
  settings: { collectionDescription: null }
})

describe('instruction set mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mutatePacedRevisionUpdateTransaction.mockReturnValue(pacedTransaction)
    for (const id of ['paced-instruction-set', 'new-instruction-set']) {
      promptInstructionSetsCollection.utils.deleteAuthoritative(id)
      if (promptInstructionSetClientStateCollection.has(id)) {
        promptInstructionSetClientStateCollection.delete(id)
      }
    }
    for (const id of ['source-collection', 'destination-collection']) {
      promptCollectionsCollection.utils.deleteAuthoritative(id)
    }
    libraryCollection.utils.deleteAuthoritative('instruction-set-library')
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'source-collection',
      revision: 1,
      data: instructionSetCollection('source-collection', ['paced-instruction-set'])
    })
    libraryCollection.utils.upsertAuthoritative({
      id: 'instruction-set-library',
      revision: 1,
      data: {
        id: 'instruction-set-library',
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
      data: instructionSetCollection('destination-collection')
    })
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: 'paced-instruction-set',
      revision: 3,
      data: createPromptInstructionSetFull({
        id: 'paced-instruction-set',
        title: 'Paced Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-07-24T10:00:00.000Z',
        modifiedAt: '2026-07-24T11:00:00.000Z',
        instructionSetText: 'Use {{value}}.'
      })
    })
  })

  it('registers a paced update that sends a single-target instruction set domain command', async () => {
    mutatePacedPromptInstructionSetAutosaveUpdate({
      instructionSetId: 'paced-instruction-set',
      debounceMs: 2000,
      mutateContent: (instructionSet) => {
        instructionSet.title = 'Latest Paced Instruction Set'
        instructionSet.modifiedAt = '2026-07-24T11:30:00Z'
        instructionSet.instructionSetText = 'Use the latest {{value}}.'
      }
    })

    const options = mutatePacedRevisionUpdateTransaction.mock.calls[0]?.[0]
    expect(options).toMatchObject({
      collectionId: 'prompt-instruction-sets',
      elementId: 'paced-instruction-set',
      debounceMs: 2000
    })

    /** Generic invoke spy captures the latest replacement command. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({
      invoke,
      transaction: pacedTransaction
    })

    expect(invoke).toHaveBeenCalledWith('update-prompt-instruction-set', {
      payload: {
        command: {
          contentId: 'paced-instruction-set',
          title: 'Latest Paced Instruction Set',
          fallbackTitle: '',
          modifiedAt: '2026-07-24T11:30:00Z',
          instructionSetText: 'Use the latest {{value}}.'
        },
        expectations: [
          {
            entityType: 'promptInstructionSet',
            id: 'paced-instruction-set',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })

  it('creates a New Instruction Set through the domain mutation contract', async () => {
    const instructionSet = createPromptInstructionSetFull({
      id: 'new-instruction-set',
      title: '',
      fallbackTitle: '',
      createdAt: '',
      modifiedAt: '',
      instructionSetText: ''
    })

    await createPromptInstructionSet('source-collection', instructionSet, null)

    const options = runRevisionMutation.mock.calls[0]?.[0]
    const insertedInstructionSets: object[] = []
    const insertedClientStates: object[] = []
    const sourceCollection = instructionSetCollection('source-collection', ['paced-instruction-set'])
    options.mutateOptimistically({
      collections: {
        promptInstructionSet: { insert: (value: object) => insertedInstructionSets.push(value) },
        promptInstructionSetClientState: {
          insert: (value: object) => insertedClientStates.push(value)
        },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof instructionSetCollection>) => void
          ) => mutate(sourceCollection)
        }
      }
    })
    expect(insertedInstructionSets[0]).toMatchObject({
      id: 'new-instruction-set',
      title: '',
      fallbackTitle: 'New Instruction Set'
    })
    expect(insertedClientStates[0]).toEqual({
      id: 'new-instruction-set',
      isEdited: true
    })
    expect(sourceCollection.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'instructionSet', id: 'new-instruction-set' },
      { kind: 'instructionSet', id: 'paced-instruction-set' }
    ])

    /** Generic invoke spy captures the instruction set command and absent insertion expectation. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('create-prompt-instruction-set', {
      payload: {
        command: {
          promptCollectionId: 'source-collection',
          contentId: 'new-instruction-set',
          title: '',
          fallbackTitle: '',
          instructionSetText: '',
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
            entityType: 'promptInstructionSet',
            id: 'new-instruction-set',
            expected: 'absent'
          }
        ]
      }
    })
  })

  it('reconciles the latest instruction set snapshot from a delete conflict', async () => {
    await deletePromptInstructionSet('source-collection', 'paced-instruction-set')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]

    deleteOptions.handleSuccessOrConflictResponse({
      snapshots: [
        {
          entityType: 'promptInstructionSet',
          id: 'paced-instruction-set',
          revision: 4,
          data: {
            id: 'paced-instruction-set',
            title: 'Authoritative Instruction Set',
            fallbackTitle: '',
            createdAt: '2026-07-24T10:00:00.000Z',
            modifiedAt: '2026-07-24T12:00:00.000Z',
            instructionSetText: 'Latest server text.'
          }
        }
      ]
    })

    expect(promptInstructionSetsCollection.utils.getAuthoritativeRevision('paced-instruction-set')).toBe(4)
    expect(promptInstructionSetsCollection.get('paced-instruction-set')).toMatchObject({
      title: 'Authoritative Instruction Set',
      instructionSetText: 'Latest server text.',
      loadingState: 'full'
    })
    expect(promptInstructionSetClientStateCollection.get('paced-instruction-set')).toMatchObject({
      id: 'paced-instruction-set',
      isEdited: false
    })
    expect(promptInstructionSetClientStateCollection.get('paced-instruction-set')).not.toHaveProperty(
      'instructionSetText'
    )
  })

  it('sends instruction set deletion and location changes through their IPC channels', async () => {
    await deletePromptInstructionSet('source-collection', 'paced-instruction-set')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]
    const sourceAfterDelete = instructionSetCollection('source-collection', ['paced-instruction-set'])
    const deleteInstructionSet = vi.fn()
    const deleteClientState = vi.fn()
    deleteOptions.mutateOptimistically({
      collections: {
        promptInstructionSet: { delete: deleteInstructionSet },
        promptInstructionSetClientState: { delete: deleteClientState },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof instructionSetCollection>) => void
          ) => mutate(sourceAfterDelete)
        }
      }
    })
    expect(deleteInstructionSet).toHaveBeenCalledWith('paced-instruction-set')
    expect(deleteClientState).toHaveBeenCalledWith('paced-instruction-set')
    expect(sourceAfterDelete.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    /** Generic delete invoke spy captures the library-scoped deletion command. */
    const deleteInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await deleteOptions.persistMutations({ invoke: deleteInvoke, transaction: {} })
    expect(deleteInvoke).toHaveBeenCalledWith('delete-prompt-instruction-set', {
      payload: {
        command: {
          libraryId: 'instruction-set-library',
          promptCollectionId: 'source-collection',
          contentId: 'paced-instruction-set'
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: 'source-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptInstructionSet',
            id: 'paced-instruction-set',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })

    await setPromptLocation('source-collection', 'paced-instruction-set', {
      promptCollectionId: 'destination-collection',
      categoryId: null,
      previousEntryId: null,
      status: PromptInstructionSetStatus.Active
    })
    const moveOptions = runRevisionMutation.mock.calls[1]?.[0]
    const sourceAfterMove = instructionSetCollection('source-collection', ['paced-instruction-set'])
    const destinationAfterMove = instructionSetCollection('destination-collection')
    const updateInstructionSet = vi.fn()
    const movedClientState = {
      id: 'paced-instruction-set',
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
            mutate: (draft: ReturnType<typeof instructionSetCollection>) => void
          ) => mutate(id === 'source-collection' ? sourceAfterMove : destinationAfterMove)
        },
        promptInstructionSet: { update: updateInstructionSet },
        promptInstructionSetClientState: { update: updateClientState }
      }
    })
    expect(sourceAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    expect(destinationAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'instructionSet', id: 'paced-instruction-set' }
    ])
    expect(updateInstructionSet).toHaveBeenCalledWith('paced-instruction-set', expect.any(Function))
    expect(updateClientState).toHaveBeenCalledWith('paced-instruction-set', expect.any(Function))
    expect(movedClientState.isEdited).toBe(true)
    /** Generic move invoke spy captures the instruction set command and complete target set. */
    const moveInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await moveOptions.persistMutations({ invoke: moveInvoke, transaction: {} })
    expect(moveInvoke).toHaveBeenCalledWith('set-prompt-location', {
      payload: {
        command: {
          kind: 'instructionSet',
          sourcePromptCollectionId: 'source-collection',
          promptId: 'paced-instruction-set',
          location: { promptCollectionId: 'destination-collection', categoryId: null, previousEntryId: null, status: PromptInstructionSetStatus.Active },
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
            entityType: 'promptInstructionSet',
            id: 'paced-instruction-set',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })
})
