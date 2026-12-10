import { createLibraryTab } from '../../src/shared/domain/ui-state/TabSession'
import { planPruneAttachedNoteUiStates } from '@shared/domain/ui-state/AttachedNoteUiState'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { produce } from 'immer'
import { describe, expect, it } from 'vitest'
import type {
  DomainChange,
  DomainChangeFor,
  DomainUpdateRecipe,
  DomainEntityType,
  DomainPlannerEntityMap,
  DomainState
} from '@shared/domain/DomainChanges'
import {
  planCreateCategoryDomainMutation,
  planDeleteCategoryDomainMutation,
  planMoveCategoryDomainMutation,
  planSaveCategoriesDomainMutation,
  planUpdateCategoryDetailsDomainMutation
} from '@shared/domain/category/CategoryDomainMutations'
import {
  planCreatePromptDomainMutation,
  planCreatePromptInstructionSetDomainMutation,
  planPromptInstructionSetUpdate,
  planPromptUpdate,
} from '@shared/domain/markdown-content/MarkdownContentDomainMutations'
import {
  getCategoryContentIds,
  getMarkdownContentCategoryOrder
} from '@shared/domain/markdown-content/MarkdownContent'
import { PromptStatus, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import {
  createPromptStatusFolderLayouts,
  getCollectionContentKind,
  type PromptCollection
} from '@shared/domain/prompt-collection/PromptCollection'
import {
  planCreatePromptCollectionDomainMutation,
  planMovePromptCollectionDomainMutation,
  planRenamePromptCollectionDomainMutation
} from '@shared/domain/prompt-collection/PromptCollectionDomainMutations'
import { planSetPromptLocationDomainMutation } from '@shared/domain/prompt/PromptDomainMutations'
import { parseRecordLibraryOpenCommand, planRecordLibraryOpen } from '@shared/domain/library/LibraryDomainMutations'
import { DEFAULT_SYSTEM_SETTINGS, SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import {
  planInitializeSystemSettingsDomainMutation,
  planSetSystemSettingsDomainMutation
} from '@shared/domain/settings/SystemSettingsDomainMutations'
import {
  parseCreateAttachedNoteCommand,
  planCreateAttachedNote,
  planSetNoteLocation
} from '@shared/domain/note/NoteDomainMutations'

/** Narrows a planner update whose entity and operation are established by its test case. */
const getUpdateRecipe = <TEntityType extends DomainEntityType>(change: DomainChange): DomainUpdateRecipe<TEntityType> =>
  (change as DomainChange & { recipe: DomainUpdateRecipe<TEntityType> }).recipe

/** Complete in-memory entity graph used by shared planner tests. */
type TestDomainEntities = {
  [TEntityType in DomainEntityType]: Array<DomainPlannerEntityMap[TEntityType]>
}

/** Reports whether one test entity owns the requested framework target ID. */
const hasTestDomainEntityId = (
  entityType: DomainEntityType,
  entity: DomainPlannerEntityMap[DomainEntityType],
  id: string
): boolean => {
  /** Uniform record view used to derive singleton and composite UI-state keys. */
  const record = entity as unknown as Record<string, unknown>
  if (entityType === 'systemSettings') return id === SYSTEM_SETTINGS_ID
  if (entityType === 'libraryUiState') return record.libraryId === id
  if (entityType === 'attachedNoteUiState') return `${record.libraryId}:${record.noteId}` === id
  return record.id === id
}

/** Creates shared domain state from test-specific entity arrays. */
const createDomainState = (
  overrides: Partial<TestDomainEntities>
): DomainState => {
  /** Complete entity map with empty defaults for unrelated types. */
  const entities = {
    systemSettings: [],
    library: [],
    promptCollection: [],
    category: [],
    prompt: [],
    note: [],
    promptInstructionSet: [],
    userPersistence: [],
    /** Complete graph includes independently persisted attachment preferences. */
    attachedNoteUiState: [],
    libraryUiState: [],
    ...overrides
  } as TestDomainEntities
  return {
    get: (entityType, id) =>
      entities[entityType].find((entity) =>
        hasTestDomainEntityId(entityType, entity, id)
      ) as
        | DomainPlannerEntityMap[typeof entityType]
        | undefined,
    getAll: (entityType) => entities[entityType]
  }
}

/** Creates one collection with an optional category and ordered content entry. */
const createCollection = (
  id: string,
  kind: PromptCollection['kind'],
  categoryId: string | null,
  entryId?: string
): PromptCollection => {
  /** Category order shared by the selected prompt status folder or instruction set root. */
  const categoryOrder = {
    categories: [
      { categoryId: null, entries: [] },
      ...(categoryId === null
        ? []
        : [
            {
              categoryId,
              entries: entryId ? [{ kind: getCollectionContentKind(kind), id: entryId }] : []
            }
          ])
    ]
  }
  /** Common root fields shared across the prompt/instruction set union. */
  const baseCollection = {
    id,
    folderName: id,
    displayName: id,
    settings: { collectionDescription: null }
  }
  return kind === 'prompt'
    ? {
        ...baseCollection,
        kind,
        statusFolders: createPromptStatusFolderLayouts({
          categoryOrders: { [PromptStatusFolderId.Active]: categoryOrder }
        })
      }
    : { ...baseCollection, kind, statusFolders: createPromptStatusFolderLayouts({ categoryOrders: { active: categoryOrder } }) }
}

describe('shared domain mutation planners', () => {
  for (const ownerKind of ['prompt', 'instructionSet'] as const) {
    it(`creates a visible ${ownerKind} note and its library preference in one plan`, () => {
      const owner = { id: 'owner', title: 'Owner', fallbackTitle: '', modifiedAt: 'old', status: PromptStatus.Todo }
      const collection = createCollection('root', ownerKind, 'category', owner.id)
      const library = {
        id: 'library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null,
        projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection' as const, id: 'root' }] }]
      }
      const state = createDomainState({
        library: [library], promptCollection: [collection],
        ...(ownerKind === 'prompt' ? { prompt: [owner] } : {
          promptInstructionSet: [{ ...owner, status: PromptInstructionSetStatus.Active }]
        })
      })
      const command = { ownerKind, ownerId: owner.id, noteId: 'note', modifiedAt: '2026-10-27T12:00:00Z' }
      expect(parseCreateAttachedNoteCommand(command)).toEqual(command)
      expect(parseCreateAttachedNoteCommand({ ...command, visible: false })).toBeNull()
      expect(parseCreateAttachedNoteCommand({ ...command, extra: true })).toBeNull()
      const { noteId: _noteId, ...missingIdentity } = command
      expect(parseCreateAttachedNoteCommand(missingIdentity)).toBeNull()

      const plan = planCreateAttachedNote(state, command)
      expect(Array.isArray(plan)).toBe(true)
      if (!Array.isArray(plan)) throw new Error('Expected creation changes')
      expect(plan).toHaveLength(3)
      expect(plan).toContainEqual({ type: 'insert', entityType: 'attachedNoteUiState', id: 'library:note',
        data: { libraryId: 'library', noteId: 'note', visible: true } })
      expect(produce(owner, getUpdateRecipe<'prompt'>(plan[0]!))).toMatchObject({ attachedNoteId: 'note' })
      expect(planCreateAttachedNote(createDomainState({
        prompt: [owner], promptInstructionSet: [{ ...owner, status: PromptInstructionSetStatus.Active }], promptCollection: [collection]
      }), command)).toMatchObject({ status: 'conflict' })
      expect(planCreateAttachedNote(createDomainState({
        prompt: [{ ...owner, attachedNoteId: 'existing' }],
        promptInstructionSet: [{ ...owner, status: PromptInstructionSetStatus.Active, attachedNoteId: 'existing' }]
      }), command)).toMatchObject({ status: 'conflict' })
    })
  }

  it('keeps a current attachment when rechecking stale preference candidates', () => {
    const collection = createCollection('root', 'prompt', 'category', 'owner')
    const state = createDomainState({
      library: [{
        id: 'library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null,
        projects: [{ id: 'project', name: 'Project', folderName: 'Project', collectionEntries: [{ kind: 'collection', id: collection.id }] }]
      }],
      promptCollection: [collection],
      prompt: [{ id: 'owner', title: '', fallbackTitle: '', status: PromptStatus.Todo, modifiedAt: 'now', attachedNoteId: 'live' }],
      note: [
        { id: 'live', kind: 'attached', modifiedAt: 'now', noteText: '' },
        { id: 'orphan', kind: 'attached', modifiedAt: 'now', noteText: '' }
      ]
    })
    expect(planPruneAttachedNoteUiStates(state, { libraryId: 'library', noteIds: ['live', 'missing', 'orphan'] })).toEqual([
      { type: 'delete', entityType: 'attachedNoteUiState', id: 'library:missing' },
      { type: 'delete', entityType: 'attachedNoteUiState', id: 'library:orphan' }
    ])
  })

  it('plans a normalized collection rename as one collection update', () => {
    /** collection selected for the rename. */
    const collection = createCollection('root', 'prompt', null)
    /** Library establishing the collection's sibling scope. */
    const library = {
      id: 'library',
      libraryPath: 'C:\\Library',
      libraryName: 'Library', lastOpenedAt: null,
      /** Existing fixtures start without user favorites. */
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection' as const, id: collection.id }] }]
    }
    /** Shared rename plan applied in renderer and main process. */
    const plan = planRenamePromptCollectionDomainMutation(
      createDomainState({ library: [library], promptCollection: [collection] }),
      { promptCollectionId: collection.id, displayName: '  Renamed Root  ' }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan).toHaveLength(1)
    /** Collection projection after applying the shared rename recipe. */
    const renamedCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    expect(renamedCollection).toMatchObject({
      id: collection.id,
      displayName: 'Renamed Root',
      folderName: 'RenamedRoot'
    })
  })

  it('rejects create and rename commands that reuse another collection type’s name in the project', () => {
    /** Existing task and instruction set in the same project. */
    const collections = [createCollection('Tasks', 'prompt', null), createCollection('Guides', 'instructionSet', null)]
    /** Both shared planners validate against this project even when called without a dialog. */
    const state = createDomainState({
      promptCollection: collections,
      library: [{
        id: 'library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null,
        projects: [{
          id: 'project', name: 'Default Project', folderName: 'DefaultProject',
          collectionEntries: collections.map(({ id }) => ({ kind: 'collection', id }))
        }]
      }]
    })
    expect(planCreatePromptCollectionDomainMutation(state, {
      libraryId: 'library', projectId: 'project', promptCollectionId: 'new', displayName: 'guides',
      kind: 'prompt', previousEntryId: null
    })).toMatchObject({ status: 'conflict' })
    expect(planRenamePromptCollectionDomainMutation(state, {
      promptCollectionId: 'Guides', displayName: 'Tasks'
    })).toMatchObject({ status: 'conflict' })
  })

  it('plans collection creation and exact library reordering', () => {
    /** Existing sibling root used as the creation predecessor. */
    const sibling = createCollection('sibling', 'prompt', null)
    /** Library receiving the new root after its sibling. */
    const library = {
      id: 'library',
      libraryPath: 'C:\\Library',
      libraryName: 'Library', lastOpenedAt: null,
      /** Existing fixtures start without user favorites. */
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection' as const, id: sibling.id }] }]
    }
    /** Root creation plan shared by renderer and main. */
    const createPlan = planCreatePromptCollectionDomainMutation(
      createDomainState({ library: [library], promptCollection: [sibling] }),
      {
        libraryId: library.id,
      projectId: 'project',
        promptCollectionId: 'created',
        displayName: ' Created Root ',
        previousEntryId: sibling.id,
        kind: 'prompt'
      }
    )
    expect(Array.isArray(createPlan)).toBe(true)
    if (!Array.isArray(createPlan)) return
    /** Library projection after the creation placement recipe. */
    const libraryAfterCreate = produce(library, getUpdateRecipe<'library'>(createPlan[0]!))
    expect(libraryAfterCreate.projects[0]!.collectionEntries.map((entry) => entry.id)).toEqual([
      sibling.id,
      'created'
    ])
    expect(createPlan[1]).toMatchObject({
      type: 'insert',
      entityType: 'promptCollection',
      id: 'created',
      data: { displayName: 'Created Root', folderName: 'CreatedRoot' }
    })

    /** Library containing both roots for the reorder plan. */
    const populatedLibrary = {
      ...library,
      /** Existing fixtures start without user favorites. */
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [
        { kind: 'collection' as const, id: sibling.id },
        { kind: 'collection' as const, id: 'created' }
      ] }]
    }
    /** Created root projected from the insertion plan. */
    const createdRoot = (createPlan[1]! as Extract<DomainChangeFor<'promptCollection'>, { type: 'insert' }>).data
    /** Root reorder plan moving the created root to the beginning. */
    const movePlan = planMovePromptCollectionDomainMutation(
      createDomainState({
        library: [populatedLibrary],
        promptCollection: [sibling, createdRoot]
      }),
      { libraryId: library.id, promptCollectionId: 'created', previousEntryId: null }
    )
    expect(Array.isArray(movePlan)).toBe(true)
    if (!Array.isArray(movePlan)) return
    expect(
      produce(populatedLibrary, getUpdateRecipe<'library'>(movePlan[0]!)).projects[0]!.collectionEntries.map(
        (entry) => entry.id
      )
    ).toEqual(['created', sibling.id])
  })

  it('plans category creation as one root update and one insertion', () => {
    /** Root that will own the new category group. */
    const collection = createCollection('root', 'prompt', null)
    /** Shared creation plan produced against an absent stable category ID. */
    const plan = planCreateCategoryDomainMutation(
      createDomainState({ promptCollection: [collection] }),
      {
        categoryId: 'created',
        promptCollectionId: collection.id,
        displayName: '  Created  ',
        shortDescription: '  New category summary.  ',
        initialPromptText: '  # Created\n\nCategory guidance.  '
      }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Collection projection after applying the ownership recipe. */
    const projectedCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    expect(getMarkdownContentCategoryOrder(projectedCollection).categories[1]?.categoryId).toBe(
      'created'
    )
    expect(plan[1]).toEqual({
      type: 'insert',
      entityType: 'category',
      id: 'created',
      data: {
        id: 'created',
        displayName: 'Created',
        shortDescription: 'New category summary.',
        initialPromptText: '  # Created\n\nCategory guidance.  '
      }
    })

    /** Separate creation plan verifies whitespace-only initial text is preserved. */
    const whitespacePlan = planCreateCategoryDomainMutation(
      createDomainState({ promptCollection: [collection] }),
      {
        categoryId: 'whitespace',
        promptCollectionId: collection.id,
        displayName: 'Whitespace',
        shortDescription: null,
        initialPromptText: '  \n  '
      }
    )
    expect(Array.isArray(whitespacePlan)).toBe(true)
    if (!Array.isArray(whitespacePlan)) return
    expect((whitespacePlan[1] as Extract<DomainChangeFor<'category'>, { type: 'insert' }> | undefined)?.data).toMatchObject({ initialPromptText: '  \n  ' })
  })

  it('plans category deletion from summary projections with one renderer timestamp', () => {
    /** Root owning the category and its prompt reference. */
    const collection = createCollection('root', 'prompt', 'category', 'prompt')
    /** Library establishing ownership of the deleted category's root. */
    const library = {
      id: 'library',
      libraryPath: 'C:\\Library',
      libraryName: 'Library', lastOpenedAt: null,
      /** Existing fixtures start without user favorites. */
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection' as const, id: collection.id }] }]
    }
    /** Planner state containing summary-compatible prompt and instruction set projections. */
    const state = createDomainState({
      library: [library],
      promptCollection: [collection],
      category: [
        { id: 'category', displayName: 'Shared', shortDescription: null, initialPromptText: '' }
      ],
      prompt: [
        {
          id: 'prompt',
          title: 'Prompt',
          fallbackTitle: '',
          modifiedAt: 'old',
          category: 'category',
          status: PromptStatus.Todo
        }
      ],
      promptInstructionSet: [
        {
          id: 'instructionSet',
          title: 'Instruction Set',
          fallbackTitle: '',
          modifiedAt: 'old',
          category: 'category'
        }
      ]
    })
    /** Shared category deletion plan. */
    const plan = planDeleteCategoryDomainMutation(state, {
      categoryId: 'category',
      promptCollectionId: 'root',
      libraryId: library.id,
      modifiedAt: 'renderer-time'
    })
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan.map(({ entityType, id }) => `${entityType}:${id}`)).toEqual([
      'promptCollection:root',
      'category:category',
      'prompt:prompt',
      'promptInstructionSet:instructionSet'
    ])

    /** Prompt projection after applying the shared cleanup recipe. */
    const prompt = produce(state.get('prompt', 'prompt')!, getUpdateRecipe<'prompt'>(plan[2]!))
    /** Instruction set projection after applying the shared cleanup recipe. */
    const instructionSet = produce(state.get('promptInstructionSet', 'instructionSet')!, getUpdateRecipe<'promptInstructionSet'>(plan[3]!))
    expect(prompt).not.toHaveProperty('category')
    expect(instructionSet).not.toHaveProperty('category')
    expect(prompt.modifiedAt).toBe('renderer-time')
    expect(instructionSet.modifiedAt).toBe('renderer-time')
  })

  it('plans one deterministic multi-category save and rejects duplicate retained IDs', () => {
    /** Root containing the retained and deleted category groups. */
    const collection = createCollection('root', 'prompt', 'category-a', 'prompt-a')
    getMarkdownContentCategoryOrder(collection).categories.push({
      categoryId: 'category-b',
      entries: [{ kind: 'prompt', id: 'prompt-b' }]
    })
    /** Library proving direct ownership of the managed root. */
    const library = {
      id: 'library',
      libraryPath: 'C:\\Library',
      libraryName: 'Library', lastOpenedAt: null,
      /** Existing fixtures start without user favorites. */
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
        collectionEntries: [{ kind: 'collection' as const, id: collection.id }] }]
    }
    /** Existing category records split between retention and staged deletion. */
    const categories = [
      {
        id: 'category-a',
        displayName: 'Category A',
        shortDescription: null,
        initialPromptText: ''
      },
      {
        id: 'category-b',
        displayName: 'Category B',
        shortDescription: null,
        initialPromptText: ''
      }
    ]
    /** Summary prompts exercising retained ordering and deleted-reference cleanup. */
    const prompts = [
      {
        id: 'prompt-a',
        title: 'Prompt A',
        fallbackTitle: '',
        modifiedAt: 'old',
        category: 'category-a',
        status: PromptStatus.Todo
      },
      {
        id: 'prompt-b',
        title: 'Prompt B',
        fallbackTitle: '',
        modifiedAt: 'old',
        category: 'category-b',
        status: PromptStatus.Todo
      }
    ]
    /** Domain graph used for both the valid and duplicate-ID plans. */
    const state = createDomainState({
      library: [library],
      promptCollection: [collection],
      category: categories,
      prompt: prompts
    })
    /** Atomic command updating one category, inserting two, and deleting one. */
    const command = {
      libraryId: library.id,
      promptCollectionId: collection.id,
      categories: [
        {
          id: 'category-a',
          displayName: ' Renamed A ',
          shortDescription: ' Summary. ',
          initialPromptText: ''
        },
        {
          id: 'new-one',
          displayName: ' New One ',
          shortDescription: null,
          initialPromptText: ''
        },
        {
          id: 'new-two',
          displayName: 'New Two',
          shortDescription: null,
          initialPromptText: ''
        }
      ],
      modifiedAt: 'renderer-time'
    }
    /** Complete atomic change list produced for the retained set. */
    const plan = planSaveCategoriesDomainMutation(state, command)
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan.map(({ entityType, id }) => `${entityType}:${id}`)).toEqual([
      'promptCollection:root',
      'category:category-a',
      'category:new-one',
      'category:new-two',
      'category:category-b',
      'prompt:prompt-b'
    ])
    /** Root projection after deleted content moves and new groups prepend as a block. */
    const projectedCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    expect(
      getMarkdownContentCategoryOrder(projectedCollection).categories.map((group) => ({
        categoryId: group.categoryId,
        entries: group.entries.map((entry) => entry.id)
      }))
    ).toEqual([
      { categoryId: null, entries: ['prompt-b'] },
      { categoryId: 'new-one', entries: [] },
      { categoryId: 'new-two', entries: [] },
      { categoryId: 'category-a', entries: ['prompt-a'] }
    ])
    /** Updated retained category projection after shared normalization. */
    const projectedCategory = produce(categories[0]!, getUpdateRecipe<'category'>(plan[1]!))
    expect(projectedCategory).toMatchObject({
      displayName: 'Renamed A',
      shortDescription: 'Summary.'
    })
    /** Deleted prompt projection after category cleanup and timestamp replacement. */
    const projectedPrompt = produce(prompts[1]!, getUpdateRecipe<'prompt'>(plan[5]!))
    expect(projectedPrompt).not.toHaveProperty('category')
    expect(projectedPrompt.modifiedAt).toBe('renderer-time')

    /** Duplicate-ID plan rejected before any category changes are projected. */
    const duplicatePlan = planSaveCategoriesDomainMutation(state, {
      ...command,
      categories: [command.categories[0]!, command.categories[0]!]
    })
    expect(duplicatePlan).toMatchObject({ status: 'conflict' })
  })

  it('cleans deleted category selections in every tab while retaining unrelated selections', () => {
    /** Collection and category shared by independent tab locations. */
    const collection = createCollection('root', 'prompt', 'category')
    /** Owning library graph used by the domain planner. */
    const library = { id: 'library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null, projects: [{
      id: 'project', name: 'Default Project', folderName: 'DefaultProject',
      collectionEntries: [{ kind: 'collection' as const, id: collection.id }]
    }] }
    /** Active category details must become the collection header. */
    const first = createLibraryTab('first')
    first.collectionId = collection.id
    first.view.contentOwnerId = 'category'
    first.view.selectedEntryId = 'category-details'
    first.view.owners.category = { treeIsExpanded: false, contentSectionIsExpanded: false }
    /** A selected prompt must survive its category's removal. */
    const second = createLibraryTab('second')
    second.collectionId = collection.id
    second.view.contentOwnerId = 'category'
    second.view.selectedEntryId = 'retained-prompt'
    /** Complete session whose views are updated atomically. */
    const session = { libraryId: library.id, tabs: [first, second], selectedTabId: first.id, lastClosedCollections: {} }
    /** Category deletion plan includes the session cleanup. */
    const plan = planDeleteCategoryDomainMutation(createDomainState({
      library: [library], promptCollection: [collection],
      category: [{ id: 'category', displayName: 'Category', shortDescription: null, initialPromptText: '' }],
      libraryUiState: [session]
    }), { categoryId: 'category', promptCollectionId: collection.id, libraryId: library.id, modifiedAt: 'renderer-time' })
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Session mutation preserves independently owned row selections. */
    const update = plan.find((change) => change.type === 'update' && change.entityType === 'libraryUiState')!
    const next = produce(session, getUpdateRecipe<'libraryUiState'>(update))
    expect(next.tabs.map((tab) => [tab.view.contentOwnerId, tab.view.selectedEntryId])).toEqual([
      ['root', 'collection-header'], ['root', 'retained-prompt']
    ])
    expect(next.tabs[0].view.owners).toEqual({})
  })

  it('plans category details and group reordering', () => {
    /** Root containing two categorized groups. */
    const collection = createCollection('root', 'prompt', 'category-a')
    getMarkdownContentCategoryOrder(collection).categories.push({
      categoryId: 'category-b',
      entries: []
    })
    /** Categories participating in details collision validation. */
    const categories = [
      { id: 'category-a', displayName: 'A', shortDescription: null, initialPromptText: '' },
      {
        id: 'category-b',
        displayName: 'B',
        shortDescription: null,
        initialPromptText: 'Existing initial text.'
      }
    ]
    /** Shared category-details plan. */
    const detailsPlan = planUpdateCategoryDetailsDomainMutation(
      createDomainState({ promptCollection: [collection], category: categories }),
      {
        categoryId: 'category-b',
        displayName: ' Renamed ',
        shortDescription: '  Updated summary.  '
      }
    )
    expect(Array.isArray(detailsPlan)).toBe(true)
    if (!Array.isArray(detailsPlan)) return
    expect(produce(categories[1]!, getUpdateRecipe<'category'>(detailsPlan[0]!))).toEqual({
      id: 'category-b',
      displayName: 'Renamed',
      shortDescription: 'Updated summary.',
      initialPromptText: 'Existing initial text.'
    })

    /** Shared category reorder plan moving B before A. */
    const movePlan = planMoveCategoryDomainMutation(
      createDomainState({ promptCollection: [collection], category: categories }),
      {
        promptCollectionId: collection.id,
        statusFolderId: PromptStatusFolderId.Active,
        categoryId: 'category-b',
        previousCategoryId: null
      }
    )
    expect(Array.isArray(movePlan)).toBe(true)
    if (!Array.isArray(movePlan)) return
    expect(
      getMarkdownContentCategoryOrder(produce(collection, getUpdateRecipe<'promptCollection'>(movePlan[0]!))).categories.map(
        (group) => group.categoryId
      )
    ).toEqual([null, 'category-b', 'category-a'])

    /** Instruction set root proving status-free roots use the same category reorder planner. */
    const instructionSetCollection = createCollection('instructionSets', 'instructionSet', 'category-a')
    getMarkdownContentCategoryOrder(instructionSetCollection).categories.push({
      categoryId: 'category-b',
      entries: []
    })
    /** Shared instruction set category reorder plan using its null status-folder identity. */
    const instructionSetMovePlan = planMoveCategoryDomainMutation(
      createDomainState({ promptCollection: [instructionSetCollection], category: categories }),
      {
        promptCollectionId: instructionSetCollection.id,
        statusFolderId: null,
        categoryId: 'category-b',
        previousCategoryId: null
      }
    )
    expect(Array.isArray(instructionSetMovePlan)).toBe(true)
    if (!Array.isArray(instructionSetMovePlan)) return
    expect(
      getMarkdownContentCategoryOrder(
        produce(instructionSetCollection, getUpdateRecipe<'promptCollection'>(instructionSetMovePlan[0]!))
      ).categories.map((group) => group.categoryId)
    ).toEqual([null, 'category-b', 'category-a'])
  })

  it('inserts startup defaults only when the settings singleton is missing', () => {
    expect(planInitializeSystemSettingsDomainMutation(createDomainState({}))).toEqual([{
      type: 'insert',
      entityType: 'systemSettings',
      id: SYSTEM_SETTINGS_ID,
      data: DEFAULT_SYSTEM_SETTINGS
    }])
    const initialized = createDomainState({ systemSettings: [DEFAULT_SYSTEM_SETTINGS] })
    expect(planInitializeSystemSettingsDomainMutation(initialized)).toEqual([])
  })

  it('records an open of the loaded library while keeping its projects reference', () => {
    const library = {
      id: 'library', libraryPath: 'C:\\Library', libraryName: 'Library', lastOpenedAt: null,
      projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject', collectionEntries: [] }]
    }
    const plan = planRecordLibraryOpen(createDomainState({ library: [library] }), { libraryId: 'library', openedAt: 1234 })
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan).toHaveLength(1)
    expect(plan[0]).toMatchObject({ type: 'update', entityType: 'library', id: 'library' })
    /** Library projection after applying the shared recipe. */
    const opened = produce(library, getUpdateRecipe<'library'>(plan[0]!))
    expect(opened).toEqual({ ...library, lastOpenedAt: 1234 })
    // Persistence skips the portable project tables when this reference is unchanged.
    expect(opened.projects).toBe(library.projects)
    expect(planRecordLibraryOpen(createDomainState({}), { libraryId: 'library', openedAt: 1234 })).toEqual({
      status: 'conflict', reason: 'Library not loaded', targets: [{ entityType: 'library', id: 'library' }]
    })
  })

  it('accepts only an exact library-open command with a non-negative integer time', () => {
    expect(parseRecordLibraryOpenCommand({ libraryId: 'library', openedAt: 1234 }))
      .toEqual({ libraryId: 'library', openedAt: 1234 })
    for (const value of [
      null, [], { libraryId: 'library' }, { libraryId: 1, openedAt: 1234 }, { libraryId: 'library', openedAt: '1234' },
      { libraryId: 'library', openedAt: -1 }, { libraryId: 'library', openedAt: 1.5 },
      { libraryId: 'library', openedAt: 1234, extra: true }
    ]) {
      expect(parseRecordLibraryOpenCommand(value)).toBeNull()
    }
  })

  it('plans normalized system settings as a single target', () => {
    /** Loaded singleton settings receiving a paced replacement. */
    const settings = {
      promptFontSize: 16,
      promptEditorMinLines: 2,
      promptEditorMaxLines: 35,
      attachedNoteReservedLines: 10,
      showLineNumbers: true,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable' as const
    }
    /** Single-settings plan normalized through the shared bounds. */
    const settingsPlan = planSetSystemSettingsDomainMutation(
      createDomainState({ systemSettings: [settings] }),
      {
        promptFontSize: 100,
        promptEditorMinLines: 3,
        promptEditorMaxLines: 30,
        attachedNoteReservedLines: 10,
        showLineNumbers: false,
        /** Default creation focus included in the complete settings record. */
        newPromptFocus: 'editor' as const,
        /** Automatic updates default to enabled in complete settings records. */
        automaticUpdates: true,
        updateChannel: 'stable'
      }
    )
    expect(Array.isArray(settingsPlan)).toBe(true)
    if (!Array.isArray(settingsPlan)) return
    expect(settingsPlan).toHaveLength(1)
    expect(produce(settings, getUpdateRecipe<'systemSettings'>(settingsPlan[0]!))).toEqual({
      promptFontSize: 32,
      promptEditorMinLines: 3,
      promptEditorMaxLines: 30,
      attachedNoteReservedLines: 10,
      showLineNumbers: false,
      /** Default creation focus included in the complete settings record. */
      newPromptFocus: 'editor' as const,
      /** Automatic updates default to enabled in complete settings records. */
      automaticUpdates: true,
      updateChannel: 'stable'
    })
  })

  it('plans prompt and instruction set creation with synchronized root placement', () => {
    /** Prompt root receiving one newly created prompt. */
    const promptRoot = createCollection('prompts', 'prompt', null)
    /** Instruction set root receiving one newly created instruction set. */
    const instructionSetRoot = createCollection('instructionSets', 'instructionSet', null)
    /** Shared prompt creation plan. */
    const promptPlan = planCreatePromptDomainMutation(
      createDomainState({ promptCollection: [promptRoot] }),
      {
        promptCollectionId: promptRoot.id,
        statusFolderId: PromptStatusFolderId.Active,
        contentId: 'prompt',
        title: '',
        fallbackTitle: 'New Task',
        promptText: 'Text',
        createdAt: '2026-08-30T12:00:00Z',
        categoryId: null,
        previousEntryId: null
      }
    )
    expect(Array.isArray(promptPlan)).toBe(true)
    if (!Array.isArray(promptPlan)) return
    expect(promptPlan[1]).toMatchObject({
      type: 'insert',
      entityType: 'prompt',
      id: 'prompt',
      data: { status: PromptStatus.Todo, promptText: 'Text' }
    })
    expect(
      getMarkdownContentCategoryOrder(
        produce(promptRoot, getUpdateRecipe<'promptCollection'>(promptPlan[0]!))
      ).categories[0]?.entries
    ).toEqual([{ kind: 'prompt', id: 'prompt' }])

    /** Shared instruction set creation plan. */
    const instructionSetPlan = planCreatePromptInstructionSetDomainMutation(
      createDomainState({ promptCollection: [instructionSetRoot] }),
      {
        promptCollectionId: instructionSetRoot.id,
        contentId: 'instructionSet',
        title: '',
        fallbackTitle: '',
        instructionSetText: 'Instruction Set',
        createdAt: '2026-08-30T12:00:00Z',
        categoryId: null,
        previousEntryId: null
      }
    )
    expect(Array.isArray(instructionSetPlan)).toBe(true)
    if (!Array.isArray(instructionSetPlan)) return
    expect(instructionSetPlan[1]).toMatchObject({
      type: 'insert',
      entityType: 'promptInstructionSet',
      id: 'instructionSet',
      data: { fallbackTitle: 'New Instruction Set', instructionSetText: 'Instruction Set' }
    })
  })

  it('plans prompt and instruction set autosaves as single content targets', () => {
    /** Prompt root owning the full prompt update target. */
    const promptRoot = createCollection('prompts', 'prompt', null)
    getMarkdownContentCategoryOrder(promptRoot).categories[0]!.entries.push({
      kind: 'prompt',
      id: 'prompt'
    })
    /** Instruction set root owning the full instruction set update target. */
    const instructionSetRoot = createCollection('instructionSets', 'instructionSet', null)
    getMarkdownContentCategoryOrder(instructionSetRoot).categories[0]!.entries.push({
      kind: 'instructionSet',
      id: 'instructionSet'
    })
    /** Full prompt whose immutable ownership and workflow fields must survive autosave. */
    const prompt = {
      id: 'prompt',
      title: 'Old Prompt',
      fallbackTitle: '',
      createdAt: 'created',
      modifiedAt: 'old',
      promptText: 'Old prompt.',
      status: PromptStatus.Todo
    }
    /** Full instruction set whose immutable creation data must survive autosave. */
    const instructionSet = {
      id: 'instructionSet',
      title: 'Old Instruction Set',
      fallbackTitle: '',
      createdAt: 'created',
      modifiedAt: 'old',
      instructionSetText: 'Old instruction set.'
    }
    /** Shared prompt autosave plan. */
    const promptPlan = planPromptUpdate(
      createDomainState({ promptCollection: [promptRoot], prompt: [prompt] }),
      {
        contentId: prompt.id,
        title: 'Updated Prompt',
        fallbackTitle: '',
        modifiedAt: '2026-08-30T12:00:00Z',
        promptText: 'Updated prompt.',
        instructionSets: [{ id: 'instructionSet' }]
      }
    )
    expect(Array.isArray(promptPlan)).toBe(true)
    if (!Array.isArray(promptPlan)) return
    expect(promptPlan).toHaveLength(1)
    expect(produce(prompt, getUpdateRecipe<'prompt'>(promptPlan[0]!))).toEqual({
      ...prompt,
      title: 'Updated Prompt',
      modifiedAt: '2026-08-30T12:00:00Z',
      promptText: 'Updated prompt.',
      instructionSets: [{ id: 'instructionSet' }]
    })

    /** Shared instruction set autosave plan. */
    const instructionSetPlan = planPromptInstructionSetUpdate(
      createDomainState({ promptCollection: [instructionSetRoot], promptInstructionSet: [instructionSet] }),
      {
        contentId: instructionSet.id,
        title: 'Updated Instruction Set',
        fallbackTitle: '',
        modifiedAt: '2026-08-30T12:00:00Z',
        instructionSetText: 'Updated instruction set.'
      }
    )
    expect(Array.isArray(instructionSetPlan)).toBe(true)
    if (!Array.isArray(instructionSetPlan)) return
    expect(instructionSetPlan).toHaveLength(1)
    expect(produce(instructionSet, getUpdateRecipe<'promptInstructionSet'>(instructionSetPlan[0]!))).toEqual({
      ...instructionSet,
      title: 'Updated Instruction Set',
      modifiedAt: '2026-08-30T12:00:00Z',
      instructionSetText: 'Updated instruction set.'
    })
  })

  it('plans prompt completion from a summary projection', () => {
    /** Active prompt root containing the status target. */
    const collection = createCollection('root', 'prompt', null)
    getMarkdownContentCategoryOrder(collection).categories[0]!.entries.push({
      kind: 'prompt',
      id: 'prompt'
    })
    /** Summary-compatible prompt selected for completion. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      status: PromptStatus.Todo
    }
    /** Shared status plan moving the prompt into Completed. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [collection], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: collection.id,
        promptId: prompt.id,
        location: { promptCollectionId: collection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Completed },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Root projection after completion ownership changes. */
    const completedCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    /** Prompt projection after completion fields are applied. */
    const completedPrompt = produce(prompt, getUpdateRecipe<'prompt'>(plan[1]!))
    expect(
      completedCollection.statusFolders[PromptStatusFolderId.Completed].entries
    ).toEqual([{ kind: 'prompt', id: prompt.id }])
    expect(
      completedCollection.statusFolders[PromptStatusFolderId.Active].categoryOrder
        .categories[0]?.entries
    ).toEqual([])
    expect(completedPrompt).toMatchObject({
      status: PromptStatus.Completed,
      finalizedAt: '2026-08-30T12:00:00Z',
      modifiedAt: '2026-08-30T12:00:00Z'
    })
  })

  it('resets finalization time when moving between final statuses', () => {
    /** Prompt root whose Completed layout currently owns the prompt. */
    const collection = createCollection('root', 'prompt', null)
    collection.statusFolders[PromptStatusFolderId.Completed].entries = [{ kind: 'prompt', id: 'prompt' }]
    /** Completed prompt carrying the timestamp that Archived must replace. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      status: PromptStatus.Completed,
      finalizedAt: '2026-08-29T12:00:00Z'
    }
    /** Shared status plan moving the prompt into Archived with a new timestamp. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [collection], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: collection.id,
        promptId: prompt.id,
        location: { promptCollectionId: collection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Archived },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )

    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Root projection after ownership moves from Completed to Archived. */
    const archivedCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    /** Prompt projection after Archived replaces its finalization timestamp. */
    const archivedPrompt = produce(prompt, getUpdateRecipe<'prompt'>(plan[1]!))
    expect(archivedCollection.statusFolders[PromptStatusFolderId.Completed].entries).toEqual([])
    expect(archivedCollection.statusFolders[PromptStatusFolderId.Archived].entries).toEqual([
      { kind: 'prompt', id: prompt.id }
    ])
    expect(archivedPrompt).toMatchObject({
      status: PromptStatus.Archived,
      finalizedAt: '2026-08-30T12:00:00Z',
      modifiedAt: '2026-08-30T12:00:00Z'
    })
  })

  it('preserves ordering when a status changes within one status folder', () => {
    /** Active prompt root whose ordering must not be targeted by the status update. */
    const collection = createCollection('root', 'prompt', null)
    getMarkdownContentCategoryOrder(collection).categories[0]!.entries.push({
      kind: 'prompt',
      id: 'prompt'
    })
    /** Todo prompt moving to In Progress inside the same Active status folder. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      status: PromptStatus.Todo
    }
    /** Shared status plan expected to update only the prompt entity. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [collection], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: collection.id,
        promptId: prompt.id,
        location: { promptCollectionId: collection.id, categoryId: null, previousEntryId: null, status: PromptStatus.InProgress },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )

    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan.map(({ entityType, id }) => `${entityType}:${id}`)).toEqual([
      'prompt:prompt'
    ])
    expect(produce(prompt, getUpdateRecipe<'prompt'>(plan[0]!))).toMatchObject({
      status: PromptStatus.InProgress,
      modifiedAt: '2026-08-30T12:00:00Z'
    })
  })

  it('transfers ordering when the root changes within one status folder', () => {
    /** Source root owning the prompt in its Active status folder. */
    const source = createCollection('source', 'prompt', null)
    getMarkdownContentCategoryOrder(source).categories[0]!.entries.push({
      kind: 'prompt',
      id: 'prompt'
    })
    /** Destination root receiving the prompt in its own Active status folder. */
    const destination = createCollection('destination', 'prompt', null)
    /** Todo prompt changing roots while remaining inside the Active status-folder identity. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      status: PromptStatus.Todo
    }
    /** Shared status plan expected to transfer both root orderings and update the prompt. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [source, destination], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: source.id,
        promptId: prompt.id,
        location: { promptCollectionId: destination.id, categoryId: null, previousEntryId: null, status: PromptStatus.InProgress },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )

    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan.map(({ entityType, id }) => `${entityType}:${id}`)).toEqual([
      'promptCollection:source',
      'promptCollection:destination',
      'prompt:prompt'
    ])
    /** Source root after its Active ordering loses the prompt. */
    const projectedSource = produce(source, getUpdateRecipe<'promptCollection'>(plan[0]!))
    /** Destination root after its Active ordering receives the prompt. */
    const projectedDestination = produce(destination, getUpdateRecipe<'promptCollection'>(plan[1]!))
    expect(getMarkdownContentCategoryOrder(projectedSource).categories[0]?.entries).toEqual([])
    expect(getMarkdownContentCategoryOrder(projectedDestination).categories[0]?.entries).toEqual([
      { kind: 'prompt', id: prompt.id }
    ])
  })

  it('transfers prompt status ownership across collections', () => {
    /** Source root currently owning the active prompt. */
    const source = createCollection('source', 'prompt', null)
    getMarkdownContentCategoryOrder(source).categories[0]!.entries.push({
      kind: 'prompt',
      id: 'prompt'
    })
    /** Destination root receiving the completed prompt. */
    const destination = createCollection('destination', 'prompt', null)
    /** Summary-compatible prompt selected for cross-root completion. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      status: PromptStatus.Todo
    }
    /** Shared status plan transferring ownership into the destination Completed hierarchy. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [source, destination], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: source.id,
        promptId: prompt.id,
        location: { promptCollectionId: destination.id, categoryId: null, previousEntryId: null, status: PromptStatus.Completed },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    expect(plan.map(({ entityType, id }) => `${entityType}:${id}`)).toEqual([
      'promptCollection:source',
      'promptCollection:destination',
      'prompt:prompt'
    ])
    /** Source projection after active ownership is removed. */
    const projectedSource = produce(source, getUpdateRecipe<'promptCollection'>(plan[0]!))
    /** Destination projection after completed ownership is inserted. */
    const projectedDestination = produce(destination, getUpdateRecipe<'promptCollection'>(plan[1]!))
    expect(getMarkdownContentCategoryOrder(projectedSource).categories[0]?.entries).toEqual([])
    expect(
      projectedDestination.statusFolders[PromptStatusFolderId.Completed].entries
    ).toEqual([{ kind: 'prompt', id: prompt.id }])
  })

  it('clears stale category metadata when restoring a prompt to Uncategorized', () => {
    /** Root whose completed prompt retains its former category metadata. */
    const collection = createCollection('root', 'prompt', 'category')
    collection.statusFolders[PromptStatusFolderId.Completed].entries = [{ kind: 'prompt', id: 'prompt' }]
    /** Completed prompt being restored to the Uncategorized group. */
    const prompt = {
      id: 'prompt',
      title: 'Prompt',
      fallbackTitle: '',
      modifiedAt: 'old',
      category: 'category',
      status: PromptStatus.Completed,
      finalizedAt: 'old'
    }
    /** Shared restoration plan targeting the Uncategorized group. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({ promptCollection: [collection], prompt: [prompt] }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: collection.id,
        promptId: prompt.id,
        location: { promptCollectionId: collection.id, categoryId: null, previousEntryId: null, status: PromptStatus.Todo },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Restored prompt projection after applying the shared recipe. */
    const restoredPrompt = produce(prompt, getUpdateRecipe<'prompt'>(plan[1]!))
    /** Root projection after restoring Active-tree ownership. */
    const restoredCollection = produce(collection, getUpdateRecipe<'promptCollection'>(plan[0]!))
    expect(restoredPrompt).not.toHaveProperty('category')
    expect(restoredPrompt).not.toHaveProperty('finalizedAt')
    expect(
      restoredCollection.statusFolders[PromptStatusFolderId.Active].categoryOrder
        .categories[0]?.entries
    ).toEqual([
      { kind: 'prompt', id: prompt.id }
    ])
  })

  it('returns the actual source in movement conflict targets', () => {
    /** Actual source containing the prompt despite the stale renderer command. */
    const actualSource = createCollection('actual-source', 'prompt', 'source-category', 'prompt')
    /** Stale claimed source containing no prompt reference. */
    const claimedSource = createCollection('claimed-source', 'prompt', null)
    /** Valid destination for the attempted movement. */
    const destination = createCollection('destination', 'prompt', 'destination-category')
    /** Planner conflict produced from authoritative ownership. */
    const conflict = planSetPromptLocationDomainMutation(
      createDomainState({
        promptCollection: [actualSource, claimedSource, destination],
        prompt: [
          {
            id: 'prompt',
            title: 'Prompt',
            fallbackTitle: '',
            modifiedAt: 'now',
            status: PromptStatus.Todo
          }
        ]
      }),
      {
        kind: 'prompt',
        sourcePromptCollectionId: 'claimed-source',
        promptId: 'prompt',
        location: { promptCollectionId: 'destination', categoryId: 'destination-category', previousEntryId: null, status: PromptStatus.Todo },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )
    expect(conflict).toEqual({
      status: 'conflict',
      reason: 'Prompt location ownership conflict',
      targets: [
        { entityType: 'promptCollection', id: 'actual-source' },
        { entityType: 'promptCollection', id: 'destination' },
        { entityType: 'prompt', id: 'prompt' }
      ]
    })
  })

  it('plans cross-root instruction set movement and destination fallback resolution', () => {
    /** Source instruction set root containing the blank-title instruction set. */
    const source = createCollection('source', 'instructionSet', null)
    getMarkdownContentCategoryOrder(source).categories[0]!.entries.push({
      kind: 'instructionSet',
      id: 'moving'
    })
    /** Destination instruction set root already containing the preferred fallback title. */
    const destination = createCollection('destination', 'instructionSet', null)
    getMarkdownContentCategoryOrder(destination).categories[0]!.entries.push({
      kind: 'instructionSet',
      id: 'existing'
    })
    /** Shared instruction set movement plan. */
    const plan = planSetPromptLocationDomainMutation(
      createDomainState({
        promptCollection: [source, destination],
        promptInstructionSet: [
          {
            id: 'moving',
            title: '',
            fallbackTitle: 'New Instruction Set',
            modifiedAt: 'now'
          },
          {
            id: 'existing',
            title: '',
            fallbackTitle: 'New Instruction Set',
            modifiedAt: 'now'
          }
        ]
      }),
      {
        kind: 'instructionSet',
        sourcePromptCollectionId: 'source',
        promptId: 'moving',
        location: { promptCollectionId: 'destination', categoryId: null, previousEntryId: 'existing', status: PromptInstructionSetStatus.Active },
        modifiedAt: '2026-08-30T12:00:00Z'
      }
    )
    expect(Array.isArray(plan)).toBe(true)
    if (!Array.isArray(plan)) return
    /** Instruction set projection after applying the shared movement recipe. */
    const movedInstructionSet = produce(
      {
        id: 'moving',
        title: '',
        fallbackTitle: 'New Instruction Set',
        modifiedAt: 'now'
      },
      getUpdateRecipe<'promptInstructionSet'>(plan[2]!)
    )
    expect(movedInstructionSet.fallbackTitle).toBe('New Instruction Set 1')
    // Pure movement retains the domain timestamp; persisted snapshots use filesystem mtime.
    expect(movedInstructionSet.modifiedAt).toBe('now')
  })
})

describe('shared category-ordered entry moves', () => {
  /** Prompt collection whose category orders a prompt followed by a standalone note. */
  const createNoteCollection = (): PromptCollection => {
    const collection = createCollection('root', 'prompt', 'category', 'prompt')
    getMarkdownContentCategoryOrder(collection).categories[1]!.entries.push({ kind: 'note', id: 'note' })
    return collection
  }

  /** Standalone note currently placed after the prompt. */
  const note = {
    kind: 'standalone' as const,
    id: 'note',
    title: 'Note',
    fallbackTitle: '',
    createdAt: '2026-08-29T12:00:00Z',
    modifiedAt: '2026-08-29T12:00:00Z',
    noteText: 'Note text',
    category: 'category',
    status: PromptStatus.Todo
  }

  it('includes standalone notes in category entry IDs', () => {
    expect(getCategoryContentIds(createNoteCollection(), PromptStatusFolderId.Active, 'category')).toEqual([
      'prompt',
      'note'
    ])
  })

  it('skips collection writes when a note stays in place', () => {
    const plan = planSetNoteLocation(
      createDomainState({ promptCollection: [createNoteCollection()], note: [note] }),
      {
        noteId: 'note',
        sourcePromptCollectionId: 'root',
        modifiedAt: '2026-08-30T12:00:00Z',
        location: {
          promptCollectionId: 'root',
          categoryId: 'category',
          previousEntryId: 'prompt',
          status: PromptStatus.Todo
        }
      }
    )
    if (!Array.isArray(plan)) throw new Error('Expected note location plan')
    expect(plan.map((change) => change.entityType)).toEqual(['note'])
  })

  it('updates the collection when a note moves', () => {
    const plan = planSetNoteLocation(
      createDomainState({ promptCollection: [createNoteCollection()], note: [note] }),
      {
        noteId: 'note',
        sourcePromptCollectionId: 'root',
        modifiedAt: '2026-08-30T12:00:00Z',
        location: {
          promptCollectionId: 'root',
          categoryId: 'category',
          previousEntryId: null,
          status: PromptStatus.Todo
        }
      }
    )
    if (!Array.isArray(plan)) throw new Error('Expected note location plan')
    expect(plan.map((change) => change.entityType)).toEqual(['promptCollection', 'note'])
    /** Collection after applying the planned reorder. */
    const movedCollection = produce(createNoteCollection(), getUpdateRecipe<'promptCollection'>(plan[0]!))
    expect(getMarkdownContentCategoryOrder(movedCollection).categories[1]!.entries).toEqual([
      { kind: 'note', id: 'note' },
      { kind: 'prompt', id: 'prompt' }
    ])
  })
})
