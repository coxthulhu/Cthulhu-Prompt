import type { Category } from '@shared/domain/category/Category'
import {
  createPromptStatusFolderLayouts,
  type PromptCollection
} from '@shared/domain/prompt-collection/PromptCollection'
import { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import {
  buildPromptCollectionScreenRows,
  type PromptCollectionScreenRow
} from '@renderer/features/prompt-collections/promptCollectionScreenRows'
import { describe, expect, it } from 'vitest'

/** Creates one collection with exact Uncategorized and category groups. */
const createCollection = (
  groups: Array<{ categoryId: string | null; promptIds: string[] }>
): PromptCollection => ({
  id: 'collection-root',
  kind: 'prompt',
  folderName: 'Root',
  displayName: 'Root',
  statusFolders: createPromptStatusFolderLayouts({
    categoryOrders: {
      [PromptStatusFolderId.Active]: {
        categories: groups.map((group) => ({
          categoryId: group.categoryId,
          entries: group.promptIds.map((id) => ({ kind: 'prompt', id }))
        }))
      }
    }
  }),
  settings: { collectionDescription: null }
})

/** Creates loaded category metadata for row projection. */
const category = (id: string): Category => ({
  id,
  displayName: id,
  shortDescription: null,
  initialPromptText: ''
})

/** Projects a collection with selected collapsed category IDs. */
const buildRows = (
  collection: PromptCollection,
  categories: Category[],
  promptIds: string[],
  collapsedCategoryIds: string[] = []
): PromptCollectionScreenRow[] => {
  const collapsed = new Set(collapsedCategoryIds)
  return buildPromptCollectionScreenRows({
    collection,
    categories,
    promptIds,
    isCategoryExpanded: (categoryId) => !collapsed.has(categoryId)
  })
}

describe('buildPromptCollectionScreenRows', () => {
  it('shows Uncategorized first without a header and categories in collection order', () => {
    const rows = buildRows(
      createCollection([
        { categoryId: null, promptIds: ['root-prompt'] },
        { categoryId: 'category-a', promptIds: ['a-prompt'] },
        { categoryId: 'category-b', promptIds: ['b-prompt'] }
      ]),
      [category('category-a'), category('category-b')],
      ['root-prompt', 'a-prompt', 'b-prompt']
    )

    expect(
      rows.flatMap((row) =>
        row.kind === 'category-editor'
          ? [`category:${row.categoryId}`]
          : row.kind === 'category-separator'
            ? [`separator:${row.categoryId}`]
          : row.kind === 'prompt-editor'
            ? [`prompt:${row.promptId}:${row.categoryId ?? 'uncategorized'}`]
            : []
      )
    ).toEqual([
      'prompt:root-prompt:uncategorized',
      'category:category-a',
      'prompt:a-prompt:category-a',
      'separator:category-a',
      'category:category-b',
      'prompt:b-prompt:category-b',
      'separator:category-b'
    ])
  })

  it('emits an Uncategorized divider and placeholder for an empty root', () => {
    const rows = buildRows(createCollection([{ categoryId: null, promptIds: [] }]), [], [])

    expect(rows.map((row) => row.kind)).toEqual(['collection-header', 'prompt-divider', 'placeholder'])
    expect(rows[1]).toMatchObject({ categoryId: null, contentOwnerId: 'collection-root' })
  })

  it('renders an empty category without adding a nested placeholder', () => {
    const rows = buildRows(
      createCollection([
        { categoryId: null, promptIds: [] },
        { categoryId: 'category-a', promptIds: [] }
      ]),
      [category('category-a')],
      []
    )

    expect(rows.filter((row) => row.kind === 'placeholder')).toEqual([])
    expect(rows).toContainEqual(
      expect.objectContaining({ kind: 'prompt-divider', categoryId: 'category-a' })
    )
    expect(rows.at(-1)).toEqual({
      kind: 'category-separator',
      categoryId: 'category-a',
      nextCategoryId: null
    })
  })

  it('replaces a collapsed category contents with its prompt summary', () => {
    const rows = buildRows(
      createCollection([
        { categoryId: null, promptIds: [] },
        { categoryId: 'category-a', promptIds: ['a-1', 'a-2'] }
      ]),
      [category('category-a')],
      ['a-1', 'a-2'],
      ['category-a']
    )

    expect(rows).toContainEqual(
      expect.objectContaining({
        kind: 'collapsed-summary',
        categoryId: 'category-a',
        promptCount: 2
      })
    )
    expect(rows).not.toContainEqual(
      expect.objectContaining({ kind: 'prompt-editor', categoryId: 'category-a' })
    )
    expect(rows.at(-1)).toEqual({
      kind: 'category-separator',
      categoryId: 'category-a',
      nextCategoryId: null
    })
  })

  it('assigns category targets to the divider before each header and at the bottom', () => {
    /** Projected rows containing one populated Uncategorized group and two categories. */
    const rows = buildRows(
      createCollection([
        { categoryId: null, promptIds: ['root-prompt'] },
        { categoryId: 'category-a', promptIds: [] },
        { categoryId: 'category-b', promptIds: [] }
      ]),
      [category('category-a'), category('category-b')],
      ['root-prompt']
    )
    /** Final Uncategorized divider immediately before the first category header. */
    const firstCategoryDivider = rows.find(
      (row) => row.kind === 'prompt-divider' && row.previousEntryId === 'root-prompt'
    )
    /** Category separator immediately before the second category header. */
    const secondCategoryDivider = rows.find(
      (row) => row.kind === 'category-separator' && row.categoryId === 'category-a'
    )
    /** Final category separator representing the bottom boundary. */
    const bottomCategoryDivider = rows.find(
      (row) => row.kind === 'category-separator' && row.categoryId === 'category-b'
    )

    expect(firstCategoryDivider).toMatchObject({
      categoryDropNextCategoryId: 'category-a'
    })
    expect(secondCategoryDivider).toMatchObject({ nextCategoryId: 'category-b' })
    expect(bottomCategoryDivider).toMatchObject({ nextCategoryId: null })
  })

  it('ignores category groups whose metadata is not loaded', () => {
    const rows = buildRows(
      createCollection([
        { categoryId: null, promptIds: [] },
        { categoryId: 'missing', promptIds: ['missing-prompt'] }
      ]),
      [],
      ['missing-prompt']
    )

    expect(rows.map((row) => row.kind)).toEqual(['collection-header', 'prompt-divider', 'placeholder'])
  })
})
