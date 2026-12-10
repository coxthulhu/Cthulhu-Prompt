import { setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import { PromptRulesetStatus } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptRulesetFull } from '@shared/domain/prompt-ruleset/PromptRuleset'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptRulesetClientStateCollection } from '@renderer/data/Collections/PromptRulesetClientStateCollection'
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
  createPromptRuleset,
  deletePromptRuleset,
  mutatePacedPromptRulesetAutosaveUpdate
} from '@renderer/data/Mutations/PromptRulesetMutations'

const rulesetCollection = (id: string, rulesetIds: string[] = []) => ({
  id,
  kind: 'ruleset' as const,
  folderName: id,
  displayName: id,
  statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: {
    categories: [
      {
        categoryId: null,
        entries: rulesetIds.map((id) => ({ kind: 'ruleset' as const, id }))
      }
    ]
  } } }),
  settings: { collectionDescription: null }
})

describe('ruleset mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mutatePacedRevisionUpdateTransaction.mockReturnValue(pacedTransaction)
    for (const id of ['paced-ruleset', 'new-ruleset']) {
      promptRulesetsCollection.utils.deleteAuthoritative(id)
      if (promptRulesetClientStateCollection.has(id)) {
        promptRulesetClientStateCollection.delete(id)
      }
    }
    for (const id of ['source-collection', 'destination-collection']) {
      promptCollectionsCollection.utils.deleteAuthoritative(id)
    }
    libraryCollection.utils.deleteAuthoritative('ruleset-library')
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: 'source-collection',
      revision: 1,
      data: rulesetCollection('source-collection', ['paced-ruleset'])
    })
    libraryCollection.utils.upsertAuthoritative({
      id: 'ruleset-library',
      revision: 1,
      data: {
        id: 'ruleset-library',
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
      data: rulesetCollection('destination-collection')
    })
    promptRulesetsCollection.utils.upsertAuthoritative({
      id: 'paced-ruleset',
      revision: 3,
      data: createPromptRulesetFull({
        id: 'paced-ruleset',
        title: 'Paced Ruleset',
        fallbackTitle: '',
        createdAt: '2026-07-24T10:00:00.000Z',
        modifiedAt: '2026-07-24T11:00:00.000Z',
        rulesetText: 'Use {{value}}.'
      })
    })
  })

  it('registers a paced update that sends a single-target ruleset domain command', async () => {
    mutatePacedPromptRulesetAutosaveUpdate({
      rulesetId: 'paced-ruleset',
      debounceMs: 2000,
      mutateContent: (ruleset) => {
        ruleset.title = 'Latest Paced Ruleset'
        ruleset.modifiedAt = '2026-07-24T11:30:00Z'
        ruleset.rulesetText = 'Use the latest {{value}}.'
      }
    })

    const options = mutatePacedRevisionUpdateTransaction.mock.calls[0]?.[0]
    expect(options).toMatchObject({
      collectionId: 'prompt-rulesets',
      elementId: 'paced-ruleset',
      debounceMs: 2000
    })

    /** Generic invoke spy captures the latest replacement command. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({
      invoke,
      transaction: pacedTransaction
    })

    expect(invoke).toHaveBeenCalledWith('update-prompt-ruleset', {
      payload: {
        command: {
          contentId: 'paced-ruleset',
          title: 'Latest Paced Ruleset',
          fallbackTitle: '',
          modifiedAt: '2026-07-24T11:30:00Z',
          rulesetText: 'Use the latest {{value}}.'
        },
        expectations: [
          {
            entityType: 'promptRuleset',
            id: 'paced-ruleset',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })

  it('creates a New Ruleset through the domain mutation contract', async () => {
    const ruleset = createPromptRulesetFull({
      id: 'new-ruleset',
      title: '',
      fallbackTitle: '',
      createdAt: '',
      modifiedAt: '',
      rulesetText: ''
    })

    await createPromptRuleset('source-collection', ruleset, null)

    const options = runRevisionMutation.mock.calls[0]?.[0]
    const insertedRulesets: object[] = []
    const insertedClientStates: object[] = []
    const sourceCollection = rulesetCollection('source-collection', ['paced-ruleset'])
    options.mutateOptimistically({
      collections: {
        promptRuleset: { insert: (value: object) => insertedRulesets.push(value) },
        promptRulesetClientState: {
          insert: (value: object) => insertedClientStates.push(value)
        },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof rulesetCollection>) => void
          ) => mutate(sourceCollection)
        }
      }
    })
    expect(insertedRulesets[0]).toMatchObject({
      id: 'new-ruleset',
      title: '',
      fallbackTitle: 'New Ruleset'
    })
    expect(insertedClientStates[0]).toEqual({
      id: 'new-ruleset',
      isEdited: true
    })
    expect(sourceCollection.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'ruleset', id: 'new-ruleset' },
      { kind: 'ruleset', id: 'paced-ruleset' }
    ])

    /** Generic invoke spy captures the ruleset command and absent insertion expectation. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('create-prompt-ruleset', {
      payload: {
        command: {
          promptCollectionId: 'source-collection',
          contentId: 'new-ruleset',
          title: '',
          fallbackTitle: '',
          rulesetText: '',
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
            entityType: 'promptRuleset',
            id: 'new-ruleset',
            expected: 'absent'
          }
        ]
      }
    })
  })

  it('reconciles the latest ruleset snapshot from a delete conflict', async () => {
    await deletePromptRuleset('source-collection', 'paced-ruleset')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]

    deleteOptions.handleSuccessOrConflictResponse({
      snapshots: [
        {
          entityType: 'promptRuleset',
          id: 'paced-ruleset',
          revision: 4,
          data: {
            id: 'paced-ruleset',
            title: 'Authoritative Ruleset',
            fallbackTitle: '',
            createdAt: '2026-07-24T10:00:00.000Z',
            modifiedAt: '2026-07-24T12:00:00.000Z',
            rulesetText: 'Latest server text.'
          }
        }
      ]
    })

    expect(promptRulesetsCollection.utils.getAuthoritativeRevision('paced-ruleset')).toBe(4)
    expect(promptRulesetsCollection.get('paced-ruleset')).toMatchObject({
      title: 'Authoritative Ruleset',
      rulesetText: 'Latest server text.',
      loadingState: 'full'
    })
    expect(promptRulesetClientStateCollection.get('paced-ruleset')).toMatchObject({
      id: 'paced-ruleset',
      isEdited: false
    })
    expect(promptRulesetClientStateCollection.get('paced-ruleset')).not.toHaveProperty(
      'rulesetText'
    )
  })

  it('sends ruleset deletion and location changes through their IPC channels', async () => {
    await deletePromptRuleset('source-collection', 'paced-ruleset')
    const deleteOptions = runRevisionMutation.mock.calls[0]?.[0]
    const sourceAfterDelete = rulesetCollection('source-collection', ['paced-ruleset'])
    const deleteRuleset = vi.fn()
    const deleteClientState = vi.fn()
    deleteOptions.mutateOptimistically({
      collections: {
        promptRuleset: { delete: deleteRuleset },
        promptRulesetClientState: { delete: deleteClientState },
        promptCollection: {
          update: (
            _id: string,
            mutate: (draft: ReturnType<typeof rulesetCollection>) => void
          ) => mutate(sourceAfterDelete)
        }
      }
    })
    expect(deleteRuleset).toHaveBeenCalledWith('paced-ruleset')
    expect(deleteClientState).toHaveBeenCalledWith('paced-ruleset')
    expect(sourceAfterDelete.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    /** Generic delete invoke spy captures the library-scoped deletion command. */
    const deleteInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await deleteOptions.persistMutations({ invoke: deleteInvoke, transaction: {} })
    expect(deleteInvoke).toHaveBeenCalledWith('delete-prompt-ruleset', {
      payload: {
        command: {
          libraryId: 'ruleset-library',
          promptCollectionId: 'source-collection',
          contentId: 'paced-ruleset'
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: 'source-collection',
            expected: 'revision',
            revision: 1
          },
          {
            entityType: 'promptRuleset',
            id: 'paced-ruleset',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })

    await setPromptLocation('source-collection', 'paced-ruleset', {
      promptCollectionId: 'destination-collection',
      categoryId: null,
      previousEntryId: null,
      status: PromptRulesetStatus.Active
    })
    const moveOptions = runRevisionMutation.mock.calls[1]?.[0]
    const sourceAfterMove = rulesetCollection('source-collection', ['paced-ruleset'])
    const destinationAfterMove = rulesetCollection('destination-collection')
    const updateRuleset = vi.fn()
    const movedClientState = {
      id: 'paced-ruleset',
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
            mutate: (draft: ReturnType<typeof rulesetCollection>) => void
          ) => mutate(id === 'source-collection' ? sourceAfterMove : destinationAfterMove)
        },
        promptRuleset: { update: updateRuleset },
        promptRulesetClientState: { update: updateClientState }
      }
    })
    expect(sourceAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([])
    expect(destinationAfterMove.statusFolders.active.categoryOrder.categories[0]?.entries).toEqual([
      { kind: 'ruleset', id: 'paced-ruleset' }
    ])
    expect(updateRuleset).toHaveBeenCalledWith('paced-ruleset', expect.any(Function))
    expect(updateClientState).toHaveBeenCalledWith('paced-ruleset', expect.any(Function))
    expect(movedClientState.isEdited).toBe(true)
    /** Generic move invoke spy captures the ruleset command and complete target set. */
    const moveInvoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await moveOptions.persistMutations({ invoke: moveInvoke, transaction: {} })
    expect(moveInvoke).toHaveBeenCalledWith('set-prompt-location', {
      payload: {
        command: {
          kind: 'ruleset',
          sourcePromptCollectionId: 'source-collection',
          promptId: 'paced-ruleset',
          location: { promptCollectionId: 'destination-collection', categoryId: null, previousEntryId: null, status: PromptRulesetStatus.Active },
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
            entityType: 'promptRuleset',
            id: 'paced-ruleset',
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })
})
