import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PromptStatus,
  PromptStatusFolderId,
  createPromptSummary
} from '@shared/domain/prompt/Prompt'
import { createPromptStatusFolderLayouts } from '@shared/domain/prompt-collection/PromptCollection'
import { createPromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'

/** Shared revision mutation mock exposes the deletion transaction contract. */
const runRevisionMutation = vi.hoisted(() => vi.fn())

vi.mock('@renderer/data/IpcFramework/RevisionCollections', () => ({ runRevisionMutation }))

import {
  createCategory,
  deleteCategory,
  moveCategory,
  saveCategories,
  updateCategoryDetails
} from '@renderer/data/Mutations/CategoryMutations'

/** Stable category ID referenced across prompt and instruction set content. */
const CATEGORY_ID = 'category-delete-test'
/** Second stable category used to verify relative group movement. */
const SIBLING_CATEGORY_ID = 'category-a'
/** Stable new category ID used by atomic retained-set renderer coverage. */
const NEW_CATEGORY_ID = 'category-new'
/** Stable category owner ID used by the deletion payload. */
const ROOT_COLLECTION_ID = 'category-delete-root'
/** Stable prompt ID affected by deletion. */
const PROMPT_ID = 'category-delete-prompt'
/** Stable instruction set ID affected by deletion. */
const INSTRUCTION_SET_ID = 'category-delete-instruction-set'
/** Stable library ID owning the category root. */
const LIBRARY_ID = 'category-delete-library'

describe('category mutations', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    categoryCollection.utils.deleteAuthoritative(CATEGORY_ID)
    categoryCollection.utils.deleteAuthoritative(SIBLING_CATEGORY_ID)
    categoryCollection.utils.deleteAuthoritative(NEW_CATEGORY_ID)
    promptCollectionsCollection.utils.deleteAuthoritative(ROOT_COLLECTION_ID)
    promptsCollection.utils.deleteAuthoritative(PROMPT_ID)
    promptInstructionSetsCollection.utils.deleteAuthoritative(INSTRUCTION_SET_ID)
    libraryCollection.utils.deleteAuthoritative(LIBRARY_ID)
    if (promptClientStateCollection.has(PROMPT_ID)) promptClientStateCollection.delete(PROMPT_ID)
    if (promptInstructionSetClientStateCollection.has(INSTRUCTION_SET_ID)) {
      promptInstructionSetClientStateCollection.delete(INSTRUCTION_SET_ID)
    }

    categoryCollection.utils.upsertAuthoritative({
      id: CATEGORY_ID,
      revision: 2,
      data: {
        id: CATEGORY_ID,
        displayName: 'Shared',
        shortDescription: null,
        initialPromptText: ''
      }
    })
    categoryCollection.utils.upsertAuthoritative({
      id: SIBLING_CATEGORY_ID,
      revision: 1,
      data: {
        id: SIBLING_CATEGORY_ID,
        displayName: 'Sibling',
        shortDescription: null,
        initialPromptText: ''
      }
    })
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: ROOT_COLLECTION_ID,
      revision: 3,
      data: {
        id: ROOT_COLLECTION_ID,
        kind: 'prompt',
        folderName: 'Root',
        displayName: 'Root',
        statusFolders: createPromptStatusFolderLayouts({
          categoryOrders: {
            [PromptStatusFolderId.Active]: {
              categories: [
                { categoryId: null, entries: [] },
                { categoryId: CATEGORY_ID, entries: [{ kind: 'prompt', id: PROMPT_ID }] }
              ]
            }
          }
        }),
        settings: { collectionDescription: null }
      }
    })
    libraryCollection.utils.upsertAuthoritative({
      id: LIBRARY_ID,
      revision: 1,
      data: {
        id: LIBRARY_ID,
        libraryPath: 'C:\\Library',
        libraryName: 'Library', lastOpenedAt: null,
        /** Existing fixtures start without user favorites. */
        projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection', id: ROOT_COLLECTION_ID }] }]
      }
    })
    promptsCollection.utils.upsertAuthoritative({
      id: PROMPT_ID,
      revision: 4,
      data: createPromptSummary({
        id: PROMPT_ID,
        title: 'Prompt',
        fallbackTitle: '',
        modifiedAt: '2026-01-01T00:00:00.000Z',
        category: CATEGORY_ID,
        status: PromptStatus.Todo
      })
    })
    promptInstructionSetsCollection.utils.upsertAuthoritative({
      id: INSTRUCTION_SET_ID,
      revision: 5,
      data: createPromptInstructionSetFull({
        id: INSTRUCTION_SET_ID,
        title: 'Instruction Set',
        fallbackTitle: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        modifiedAt: '2026-01-01T00:00:00.000Z',
        category: CATEGORY_ID,
        instructionSetText: 'Instruction set text.'
      })
    })
    runRevisionMutation.mockResolvedValue(undefined)
  })

  it('sends one atomic request for all retained category values', async () => {
    await saveCategories(LIBRARY_ID, ROOT_COLLECTION_ID, [
      {
        id: CATEGORY_ID,
        displayName: ' Updated ',
        shortDescription: ' Summary. ',
        initialPromptText: 'Guidance.'
      },
      {
        id: NEW_CATEGORY_ID,
        displayName: 'New',
        shortDescription: null,
        initialPromptText: ''
      }
    ])

    /** Revision mutation options registered by the retained-set save. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** IPC invocation spy used to inspect the single atomic request. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('save-categories', {
      payload: {
        command: {
          libraryId: LIBRARY_ID,
          promptCollectionId: ROOT_COLLECTION_ID,
          categories: [
            {
              id: CATEGORY_ID,
              displayName: ' Updated ',
              shortDescription: ' Summary. ',
              initialPromptText: 'Guidance.'
            },
            {
              id: NEW_CATEGORY_ID,
              displayName: 'New',
              shortDescription: null,
              initialPromptText: ''
            }
          ],
          modifiedAt: expect.any(String)
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: ROOT_COLLECTION_ID,
            expected: 'revision',
            revision: 3
          },
          {
            entityType: 'category',
            id: CATEGORY_ID,
            expected: 'revision',
            revision: 2
          },
          {
            entityType: 'category',
            id: NEW_CATEGORY_ID,
            expected: 'absent'
          }
        ]
      }
    })
  })

  it('sends an absent expectation for the optimistic category insertion', async () => {
    /** Stable category ID returned by the renderer mutation. */
    const categoryId = await createCategory(
      ROOT_COLLECTION_ID,
      'Created',
      '  Created category summary.  ',
      '# Created\n\nCategory guidance.'
    )
    /** Domain mutation options registered by category creation. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** Mutable root order used to verify the shared optimistic collection recipe. */
    const collectionState = structuredClone(promptCollectionsCollection.get(ROOT_COLLECTION_ID)!)
    /** Optimistic category insertion spy. */
    const insertCategoryOptimistically = vi.fn()
    options.mutateOptimistically({
      collections: {
        promptCollection: {
          update: (id: string, update: (draft: typeof collectionState) => void) => {
            expect(id).toBe(ROOT_COLLECTION_ID)
            update(collectionState)
          }
        },
        category: { insert: insertCategoryOptimistically }
      }
    })
    expect(
      collectionState.statusFolders[PromptStatusFolderId.Active].categoryOrder.categories[1]
        ?.categoryId
    ).toBe(categoryId)
    expect(insertCategoryOptimistically).toHaveBeenCalledWith({
      id: categoryId,
      displayName: 'Created',
      shortDescription: 'Created category summary.',
      initialPromptText: '# Created\n\nCategory guidance.'
    })

    /** IPC invocation spy used to inspect the generic domain request. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('create-category', {
      payload: {
        command: {
          categoryId,
          promptCollectionId: ROOT_COLLECTION_ID,
          displayName: 'Created',
          shortDescription: '  Created category summary.  ',
          initialPromptText: '# Created\n\nCategory guidance.'
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: ROOT_COLLECTION_ID,
            expected: 'revision',
            revision: 3
          },
          {
            entityType: 'category',
            id: categoryId,
            expected: 'absent'
          }
        ]
      }
    })

    /** Authoritative reconciliation spies kept side-effect free for test isolation. */
    const upsertCollection = vi
      .spyOn(promptCollectionsCollection.utils, 'upsertAuthoritative')
      .mockImplementation(() => undefined)
    const upsertCategory = vi
      .spyOn(categoryCollection.utils, 'upsertAuthoritative')
      .mockImplementation(() => undefined)
    options.handleSuccessOrConflictResponse({
      snapshots: [
        {
          entityType: 'promptCollection',
          id: ROOT_COLLECTION_ID,
          revision: 4,
          data: {
            ...promptCollectionsCollection.get(ROOT_COLLECTION_ID),
            statusFolders: collectionState.statusFolders
          }
        },
        {
          entityType: 'category',
          id: categoryId,
          revision: 1,
          data: {
            id: categoryId,
            displayName: 'Created',
            shortDescription: 'Created category summary.',
            initialPromptText: '# Created\n\nCategory guidance.'
          }
        }
      ]
    })
    expect(upsertCollection).toHaveBeenCalledOnce()
    expect(upsertCategory).toHaveBeenCalledOnce()
  })

  it('updates category title metadata together and preserves the initial prompt text', async () => {
    categoryCollection.utils.upsertAuthoritative({
      id: CATEGORY_ID,
      revision: 3,
      data: {
        id: CATEGORY_ID,
        displayName: 'Shared',
        shortDescription: 'Previous summary.',
        initialPromptText: 'Existing initial text.'
      }
    })

    await updateCategoryDetails(CATEGORY_ID, ' Updated ', '   ')

    /** Domain mutation options registered by the category-details update. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** Mutable category state used to verify the shared optimistic recipe. */
    const categoryState = structuredClone(categoryCollection.get(CATEGORY_ID)!)
    options.mutateOptimistically({
      collections: {
        category: {
          update: (id: string, update: (draft: typeof categoryState) => void) => {
            expect(id).toBe(CATEGORY_ID)
            update(categoryState)
          }
        }
      }
    })
    expect(categoryState).toMatchObject({
      id: CATEGORY_ID,
      displayName: 'Updated',
      shortDescription: null,
      initialPromptText: 'Existing initial text.'
    })

    /** IPC invocation spy used to inspect the atomic details request. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'inspect only' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('update-category-details', {
      payload: {
        command: {
          categoryId: CATEGORY_ID,
          displayName: ' Updated ',
          shortDescription: '   '
        },
        expectations: [
          {
            entityType: 'category',
            id: CATEGORY_ID,
            expected: 'revision',
            revision: 3
          }
        ]
      }
    })
  })

  it('clears every matching renderer reference and sends all touched revisions', async () => {
    await deleteCategory(CATEGORY_ID)

    /** Revision mutation options registered by deleteCategory. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** Mutable collection state used to observe the optimistic recipe. */
    const collectionState = structuredClone(promptCollectionsCollection.get(ROOT_COLLECTION_ID)!)
    /** Mutable prompt state used to observe category and timestamp cleanup. */
    const promptState = {
      id: PROMPT_ID,
      category: CATEGORY_ID,
      modifiedAt: '2026-01-01T00:00:00.000Z'
    }
    /** Mutable instruction set state used to observe category and timestamp cleanup. */
    const instructionSetState = {
      id: INSTRUCTION_SET_ID,
      category: CATEGORY_ID,
      modifiedAt: '2026-01-01T00:00:00.000Z'
    }
    /** Category deletion spy verifies optimistic removal. */
    const deleteCategoryOptimistically = vi.fn()

    options.mutateOptimistically({
      collections: {
        promptCollection: {
          update: (id: string, update: (draft: typeof collectionState) => void) => {
            expect(id).toBe(ROOT_COLLECTION_ID)
            update(collectionState)
          }
        },
        category: { delete: deleteCategoryOptimistically },
        prompt: {
          update: (id: string, update: (draft: typeof promptState) => void) => {
            expect(id).toBe(PROMPT_ID)
            update(promptState)
          }
        },
        promptInstructionSet: {
          update: (id: string, update: (draft: typeof instructionSetState) => void) => {
            expect(id).toBe(INSTRUCTION_SET_ID)
            update(instructionSetState)
          }
        }
      }
    })

    expect(
      collectionState.statusFolders[PromptStatusFolderId.Active].categoryOrder.categories
    ).toEqual([
      { categoryId: null, entries: [{ kind: 'prompt', id: PROMPT_ID }] }
    ])
    expect(deleteCategoryOptimistically).toHaveBeenCalledWith(CATEGORY_ID)
    expect(promptState).not.toHaveProperty('category')
    expect(instructionSetState).not.toHaveProperty('category')
    expect(promptState.modifiedAt).not.toBe('2026-01-01T00:00:00.000Z')
    expect(instructionSetState.modifiedAt).toBe(promptState.modifiedAt)

    /** IPC invocation spy returns a persistence failure before reconciliation. */
    const invoke = vi.fn().mockResolvedValue({ success: false, error: 'stop before commit' })
    await options.persistMutations({ invoke, transaction: {} })
    expect(invoke).toHaveBeenCalledWith('delete-category', {
      payload: {
        command: {
          categoryId: CATEGORY_ID,
          promptCollectionId: ROOT_COLLECTION_ID,
          libraryId: LIBRARY_ID,
          modifiedAt: promptState.modifiedAt
        },
        expectations: [
          {
            entityType: 'promptCollection',
            id: ROOT_COLLECTION_ID,
            expected: 'revision',
            revision: 3
          },
          {
            entityType: 'category',
            id: CATEGORY_ID,
            expected: 'revision',
            revision: 2
          },
          {
            entityType: 'prompt',
            id: PROMPT_ID,
            expected: 'revision',
            revision: 4
          },
          {
            entityType: 'promptInstructionSet',
            id: INSTRUCTION_SET_ID,
            expected: 'revision',
            revision: 5
          }
        ]
      }
    })
  })

  it('reconciles authoritative records and preserves edit markers after deletion', async () => {
    promptClientStateCollection.insert({ id: PROMPT_ID, isEdited: true })
    promptInstructionSetClientStateCollection.insert({ id: INSTRUCTION_SET_ID, isEdited: true })
    await deleteCategory(CATEGORY_ID)

    /** Revision mutation options registered by deleteCategory. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** Successful authoritative payload returned by category deletion. */
    const payload = {
      snapshots: [
        {
          entityType: 'promptCollection',
          id: ROOT_COLLECTION_ID,
          revision: 4,
          data: {
            ...promptCollectionsCollection.get(ROOT_COLLECTION_ID)!,
            statusFolders: createPromptStatusFolderLayouts({
              categoryOrders: {
                [PromptStatusFolderId.Active]: {
                  categories: [
                    { categoryId: null, entries: [{ kind: 'prompt', id: PROMPT_ID }] }
                  ]
                }
              }
            })
          }
        },
        { entityType: 'category', id: CATEGORY_ID, deleted: true },
        {
          entityType: 'prompt',
          id: PROMPT_ID,
          revision: 5,
          data: {
            id: PROMPT_ID,
            title: 'Prompt',
            fallbackTitle: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            modifiedAt: '2026-08-16T12:00:00.000Z',
            promptText: 'Prompt text.',
            status: PromptStatus.Todo
          }
        },
        {
          entityType: 'promptInstructionSet',
          id: INSTRUCTION_SET_ID,
          revision: 6,
          data: {
            id: INSTRUCTION_SET_ID,
            title: 'Instruction Set',
            fallbackTitle: '',
            createdAt: '2026-01-01T00:00:00.000Z',
            modifiedAt: '2026-08-16T12:00:00.000Z',
            instructionSetText: 'Instruction set text.'
          }
        }
      ]
    }
    /** Successful IPC invocation spy returns the authoritative deletion graph. */
    const invoke = vi.fn().mockResolvedValue({ success: true, payload })
    await options.persistMutations({ invoke, transaction: {} })

    options.handleSuccessOrConflictResponse(payload)
    expect(categoryCollection.get(CATEGORY_ID)).toBeUndefined()
    expect(
      promptCollectionsCollection.get(ROOT_COLLECTION_ID)?.kind === 'prompt'
        ? promptCollectionsCollection.get(ROOT_COLLECTION_ID)?.statusFolders[
            PromptStatusFolderId.Active
          ].categoryOrder.categories
        : undefined
    ).toEqual([
      { categoryId: null, entries: [{ kind: 'prompt', id: PROMPT_ID }] }
    ])
    expect(promptClientStateCollection.get(PROMPT_ID)).toMatchObject({
      id: PROMPT_ID,
      isEdited: true
    })
    expect(promptInstructionSetClientStateCollection.get(INSTRUCTION_SET_ID)).toMatchObject({
      id: INSTRUCTION_SET_ID,
      isEdited: true
    })
    expect(promptsCollection.get(PROMPT_ID)).toMatchObject({
      loadingState: 'full',
      modifiedAt: '2026-08-16T12:00:00.000Z'
    })
    expect(promptInstructionSetsCollection.get(INSTRUCTION_SET_ID)).toMatchObject({
      loadingState: 'full',
      modifiedAt: '2026-08-16T12:00:00.000Z'
    })
  })

  it('reorders a complete category group through one collection revision', async () => {
    promptCollectionsCollection.utils.upsertAuthoritative({
      id: ROOT_COLLECTION_ID,
      revision: 4,
      data: {
        ...promptCollectionsCollection.get(ROOT_COLLECTION_ID)!,
        statusFolders: createPromptStatusFolderLayouts({
          categoryOrders: {
            [PromptStatusFolderId.Active]: {
              categories: [
                { categoryId: null, entries: [] },
                { categoryId: SIBLING_CATEGORY_ID, entries: [] },
                { categoryId: CATEGORY_ID, entries: [{ kind: 'prompt', id: PROMPT_ID }] }
              ]
            }
          }
        })
      }
    })

    await moveCategory(ROOT_COLLECTION_ID, CATEGORY_ID, null)
    /** Revision mutation contract registered by category reorder. */
    const options = runRevisionMutation.mock.calls[0]?.[0]
    /** Mutable order used to observe the category-group recipe. */
    const collectionState = structuredClone(promptCollectionsCollection.get(ROOT_COLLECTION_ID)!)
    options.mutateOptimistically({
      collections: {
        promptCollection: {
          update: (_id: string, update: (draft: typeof collectionState) => void) =>
            update(collectionState)
        }
      }
    })

    expect(
      collectionState.statusFolders[PromptStatusFolderId.Active].categoryOrder.categories.map(
        (group) => group.categoryId
      )
    ).toEqual([
      null,
      CATEGORY_ID,
      SIBLING_CATEGORY_ID
    ])
    expect(
      collectionState.statusFolders[PromptStatusFolderId.Active].categoryOrder.categories[1]
        ?.entries
    ).toEqual([
      { kind: 'prompt', id: PROMPT_ID }
    ])
  })
})
