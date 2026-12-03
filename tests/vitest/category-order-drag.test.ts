import { describe, expect, it } from 'vitest'
import {
  createPromptStatusFolderLayouts,
  insertCategoryOrderEntry,
  moveCategoryOrderGroup
} from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import {
  resolveCategoryDropPreviousCategoryId,
  resolvePromptDropPreviousEntryId
} from '@renderer/features/prompt-drag-drop/promptHandleDrag'
import { resolvePromptTreePromptMove } from '@renderer/features/prompt-tree/promptTreeDrag'

describe('category ordering and drag placement', () => {
  it('moves content between exact groups and places it at the requested position', () => {
    const order = {
      categories: [
        { categoryId: null, entries: [{ kind: 'prompt' as const, id: 'root-prompt' }] },
        {
          categoryId: 'category-a',
          entries: [
            { kind: 'prompt' as const, id: 'a-1' },
            { kind: 'prompt' as const, id: 'a-2' }
          ]
        }
      ]
    }

    expect(
      insertCategoryOrderEntry(order, { kind: 'prompt', id: 'root-prompt' }, 'category-a', 'a-1')
    ).toEqual({
      categories: [
        { categoryId: null, entries: [] },
        {
          categoryId: 'category-a',
          entries: [
            { kind: 'prompt', id: 'a-1' },
            { kind: 'prompt', id: 'root-prompt' },
            { kind: 'prompt', id: 'a-2' }
          ]
        }
      ]
    })
  })

  it('keeps Uncategorized fixed while moving a category with all of its entries', () => {
    const order = {
      categories: [
        { categoryId: null, entries: [] },
        { categoryId: 'category-a', entries: [{ kind: 'prompt' as const, id: 'a' }] },
        { categoryId: 'category-b', entries: [{ kind: 'prompt' as const, id: 'b' }] }
      ]
    }

    expect(moveCategoryOrderGroup(order, 'category-b', null).categories).toEqual([
      { categoryId: null, entries: [] },
      { categoryId: 'category-b', entries: [{ kind: 'prompt', id: 'b' }] },
      { categoryId: 'category-a', entries: [{ kind: 'prompt', id: 'a' }] }
    ])
  })

  it('resolves category boundaries before headers and at the bottom', () => {
    /** Stable category order shared by the boundary assertions. */
    const categoryIds = ['category-a', 'category-b', 'category-c']

    expect(
      resolveCategoryDropPreviousCategoryId(categoryIds, 'category-c', 'category-a')
    ).toBeNull()
    expect(
      resolveCategoryDropPreviousCategoryId(categoryIds, 'category-a', 'category-c')
    ).toBe('category-b')
    expect(resolveCategoryDropPreviousCategoryId(categoryIds, 'category-a', null)).toBe(
      'category-c'
    )
  })

  it('rejects category boundaries that preserve the current order', () => {
    /** Stable category order used by the no-op boundary assertions. */
    const categoryIds = ['category-a', 'category-b', 'category-c']

    expect(
      resolveCategoryDropPreviousCategoryId(categoryIds, 'category-b', 'category-c')
    ).toBeUndefined()
    expect(
      resolveCategoryDropPreviousCategoryId(categoryIds, 'category-c', null)
    ).toBeUndefined()
  })

  it('resolves a category change but rejects a same-position drop', () => {
    expect(
      resolvePromptDropPreviousEntryId(
        'category-a',
        ['prompt-a'],
        'prompt-a',
        {
          collectionId: 'category-b',
          categoryId: 'category-b',
          targetEntryId: null,
          position: 'after',
          statusSection: 'active'
        },
        []
      )
    ).toBeNull()
    expect(
      resolvePromptDropPreviousEntryId(
        'category-a',
        ['prompt-a'],
        'prompt-a',
        {
          collectionId: 'category-a',
          categoryId: 'category-a',
          targetEntryId: null,
          position: 'after',
          statusSection: 'active'
        },
        ['prompt-a']
      )
    ).toBeUndefined()
  })

  it('resolves cross-status drops without treating completed ordering as active ordering', () => {
    /** Prompt collection shared by both status sections in the sidebar. */
    const promptCollection: PromptCollection = {
      id: 'collection',
      kind: 'prompt',
      folderName: 'Root',
      displayName: 'Root',
      settings: { collectionDescription: null },
      statusFolders: createPromptStatusFolderLayouts({
        categoryOrders: {
          [PromptStatusFolderId.Active]: {
            categories: [
              {
                categoryId: null,
                entries: [
                  { kind: 'prompt', id: 'active-first' },
                  { kind: 'prompt', id: 'active-second' }
                ]
              }
            ]
          }
        },
        finalizedEntries: { [PromptStatusFolderId.Completed]: [{ kind: 'prompt', id: 'completed-prompt' }] }
      })
    }

    expect(
      resolvePromptTreePromptMove(
        [promptCollection],
        {
          fromId: 'active-first',
          location: { promptCollectionId: promptCollection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Todo },
          contentKind: 'prompt'
        },
        {
          collectionId: promptCollection.id,
          categoryId: null,
          targetEntryId: 'completed-prompt',
          position: 'after',
          statusSection: 'completed'
        }
      )
    ).toMatchObject({
      promptId: 'active-first',
      location: { promptCollectionId: promptCollection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Completed }
    })

    expect(
      resolvePromptTreePromptMove(
        [promptCollection],
        {
          fromId: 'completed-prompt',
          location: { promptCollectionId: promptCollection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Completed },
          contentKind: 'prompt'
        },
        {
          collectionId: promptCollection.id,
          categoryId: null,
          targetEntryId: 'active-second',
          position: 'before',
          statusSection: 'active'
        }
      )
    ).toMatchObject({
      promptId: 'completed-prompt',
      location: { promptCollectionId: promptCollection.id, categoryId: null, previousEntryId: 'active-first', status: PromptStatus.Todo }
    })
  })

  it('rejects same-tree completed drops', () => {
    /** Minimal prompt collection used to prove Completed ordering never changes. */
    const promptCollection: PromptCollection = {
      id: 'collection',
      kind: 'prompt',
      folderName: 'Root',
      displayName: 'Root',
      settings: { collectionDescription: null },
      statusFolders: createPromptStatusFolderLayouts({
        categoryOrders: {
          [PromptStatusFolderId.Active]: { categories: [{ categoryId: null, entries: [] }] }
        },
        finalizedEntries: {
          [PromptStatusFolderId.Completed]: [{ kind: 'prompt', id: 'completed-first' }, { kind: 'prompt', id: 'completed-second' }]
        }
      })
    }

    expect(
      resolvePromptTreePromptMove(
        [promptCollection],
        {
          fromId: 'completed-first',
          location: { promptCollectionId: promptCollection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Completed },
          contentKind: 'prompt'
        },
        {
          collectionId: promptCollection.id,
          targetEntryId: 'completed-second',
          position: 'after',
          statusSection: 'completed'
        }
      )
    ).toBeNull()
  })
})
