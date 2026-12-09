import type { PromptContentStatus, PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { PromptInstructionSetPersisted } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { removeEntry, type PromptEntryRef, type PromptInstructionSetEntryRef, type NoteEntryRef } from '@shared/domain/OrderContainer'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { IpcResult } from '@shared/ipc/IpcResult'
import {
  PROMPT_STATUS_FOLDERS,
  PROMPT_STATUS_FOLDER_REGISTRY,
  PromptStatusFolderId,
  getPromptStatusFolderDefinition
} from '@shared/domain/prompt/Prompt'

/** The collection owns the workflow, independently of the stored editor record. */
export type PromptCollectionKind = 'prompt' | 'instructionSet' | 'routine'

/** Starter collections in their initial project and tab order. */
export const STARTER_COLLECTION_KINDS = ['prompt', 'routine', 'instructionSet'] as const

/** Routines share task prompt records and instruction set references. */
export type PromptCollectionContentKind = 'prompt' | 'instructionSet'

/** Resolves the record kind in category order and content storage. */
export const getCollectionContentKind = (kind: PromptCollectionKind): PromptCollectionContentKind =>
  kind === 'instructionSet' ? 'instructionSet' : 'prompt'

/** Singular noun used for content actions and collection summaries. */
export const collectionItemLabel = { prompt: 'Task', instructionSet: 'Instruction Set', routine: 'Routine' } as const

/** A collection member, identified by its record kind and ID in every status. */
export type CollectionContentEntry = PromptEntryRef | PromptInstructionSetEntryRef | NoteEntryRef

/** One category and its ordered active content references. */
export type CategoryOrderGroup = {
  categoryId: string | null
  entries: CollectionContentEntry[]
}

/** Ordered categories and their entries within a collection status. */
export type CategoryOrder = {
  categories: CategoryOrderGroup[]
}

/** Manually ordered prompt status-folder layout with independent category ordering. */
export type OrderedPromptStatusFolderLayout = {
  ordering: 'category'
  categoryOrder: CategoryOrder
}

/** The saved order breaks ties between entries with equal finalization times. */
export type FinalizedStatusFolderLayout = {
  ordering: 'finalizedAt'
  entries: CollectionContentEntry[]
}

/** prompt-collection layouts keyed by stable status-folder identity. */
export type PromptStatusFolderLayouts = {
  [Id in PromptStatusFolderId]: (typeof PROMPT_STATUS_FOLDER_REGISTRY)[Id]['ordering'] extends 'category'
    ? OrderedPromptStatusFolderLayout
    : FinalizedStatusFolderLayout
}

/** Optional initial data supplied when constructing registry-backed status-folder layouts. */
export type PromptStatusFolderLayoutInitialData = {
  categoryOrders?: Partial<Record<PromptStatusFolderId, CategoryOrder>>
  /** Final folder membership in tie-breaking order. */
  finalizedEntries?: Partial<Record<PromptStatusFolderId, CollectionContentEntry[]>>
}

/** Creates category ordering for a collection with Uncategorized first. */
export const createCollectionCategoryOrder = (): CategoryOrder => ({
  categories: [{ categoryId: null, entries: [] }]
})

/** Creates prompt status-folder layouts from the code-defined registry. */
export const createPromptStatusFolderLayouts = ({
  categoryOrders = {},
  finalizedEntries = {}
}: PromptStatusFolderLayoutInitialData = {}): PromptStatusFolderLayouts =>
  Object.fromEntries(
    PROMPT_STATUS_FOLDERS.map((statusFolder) => [
      statusFolder.id,
      statusFolder.ordering === 'category'
        ? {
            ordering: 'category',
            categoryOrder: categoryOrders[statusFolder.id] ?? {
              // New category workflows inherit Active's categories with independent entry arrays.
              categories: (categoryOrders[PromptStatusFolderId.Active] ?? createCollectionCategoryOrder())
                .categories.map(({ categoryId }) => ({ categoryId, entries: [] }))
            }
          }
        : {
            ordering: 'finalizedAt',
            entries: finalizedEntries[statusFolder.id] ?? []
          }
    ])
  ) as PromptStatusFolderLayouts

/** Reads all members of a folder in their stored order across entry kinds. */
export const getStatusFolderEntries = (layout: OrderedPromptStatusFolderLayout | FinalizedStatusFolderLayout): readonly CollectionContentEntry[] =>
  layout.ordering === 'category' ? layout.categoryOrder.categories.flatMap((group) => group.entries) : layout.entries

/** Reads matching final entries newest first. Stable sorting preserves the saved order on ties. */
export const getFinalizedEntries = (
  collection: PromptCollection,
  folderId: PromptStatusFolderId,
  lookup: (entry: CollectionContentEntry) => { status?: PromptContentStatus; finalizedAt?: string | null } | undefined
): CollectionContentEntry[] => {
  /** Only final folders participate in timestamp ordering. */
  const layout = collection.statusFolders[folderId]
  if (layout.ordering !== 'finalizedAt') return []
  return layout.entries.flatMap((entry) => {
    /** The entry kind selects its own authoritative metadata. */
    const record = lookup(entry)
    if (!record?.status || getPromptStatusFolderDefinition(record.status).id !== folderId) return []
    return [{ entry, time: record.finalizedAt ? Date.parse(record.finalizedAt) : -Infinity }]
  }).sort((left, right) => right.time - left.time).map(({ entry }) => entry)
}

/** Returns the ordered category IDs owned by one collection. */
export const getCategoryOrderCategoryIds = (categoryOrder: CategoryOrder): string[] =>
  categoryOrder.categories.flatMap(({ categoryId }) =>
    categoryId === null ? [] : [categoryId]
  )

/** Removes one content reference from every category group. */
export const removeCategoryOrderEntry = (
  categoryOrder: CategoryOrder,
  entry: CollectionContentEntry
): CategoryOrder => ({
  categories: categoryOrder.categories.map((category) => ({
    ...category,
    entries: removeEntry(category.entries, entry.kind, entry.id)
  }))
})

/** Finds the category group currently containing one content reference. */
export const findCategoryOrderEntryCategoryId = (
  categoryOrder: CategoryOrder,
  entry: CollectionContentEntry
): string | null | undefined =>
  categoryOrder.categories.find((category) =>
    category.entries.some(
      (candidate) => candidate.kind === entry.kind && candidate.id === entry.id
    )
  )?.categoryId

/** Appends one content reference to its requested category or Uncategorized. */
export const appendCategoryOrderEntry = (
  categoryOrder: CategoryOrder,
  entry: CollectionContentEntry,
  categoryId: string | undefined
): CategoryOrder => {
  /** Category ID accepted only when its group currently exists. */
  const targetCategoryId = categoryOrder.categories.some(
    (category) => category.categoryId === categoryId
  )
    ? (categoryId ?? null)
    : null
  /** Ordering with any previous occurrence of the content removed. */
  const withoutEntry = removeCategoryOrderEntry(categoryOrder, entry)

  return {
    categories: withoutEntry.categories.map((category) =>
      category.categoryId === targetCategoryId
        ? { ...category, entries: [...category.entries, entry] }
        : category
    )
  }
}

/** Inserts one content reference at a specific position in a category group. */
export const insertCategoryOrderEntry = (
  categoryOrder: CategoryOrder,
  entry: CollectionContentEntry,
  categoryId: string | null,
  previousEntryId: string | null
): CategoryOrder => {
  /** Ordering with the moved content removed from its previous category. */
  const withoutEntry = removeCategoryOrderEntry(categoryOrder, entry)
  /** Requested group that receives the content reference. */
  const targetGroup = withoutEntry.categories.find(
    (category) => category.categoryId === categoryId
  )
  if (!targetGroup) throw new Error('Category not found')

  /** Position immediately following the requested predecessor. */
  const insertIndex =
    previousEntryId === null
      ? 0
      : targetGroup.entries.findIndex((candidate) => candidate.id === previousEntryId) + 1
  if (previousEntryId !== null && insertIndex === 0) {
    throw new Error('Previous category entry not found')
  }

  return {
    categories: withoutEntry.categories.map((category) => {
      if (category.categoryId !== categoryId) return category
      /** Ordered entries with the moved reference inserted once. */
      const entries = [...category.entries]
      entries.splice(insertIndex, 0, entry)
      return { ...category, entries }
    })
  }
}

/** Reorders one category while keeping Uncategorized fixed at the beginning. */
export const moveCategoryOrderGroup = (
  categoryOrder: CategoryOrder,
  categoryId: string,
  previousCategoryId: string | null
): CategoryOrder => {
  /** Category group removed before its new insertion position is resolved. */
  const movedGroup = categoryOrder.categories.find(
    (category) => category.categoryId === categoryId
  )
  if (!movedGroup) throw new Error('Category not found')

  /** Categorized groups excluding the dragged group. */
  const categories = categoryOrder.categories.filter(
    (category) => category.categoryId !== null && category.categoryId !== categoryId
  )
  /** Position after the requested categorized predecessor. */
  const insertIndex =
    previousCategoryId === null
      ? 0
      : categories.findIndex((category) => category.categoryId === previousCategoryId) + 1
  if (previousCategoryId !== null && insertIndex === 0) {
    throw new Error('Previous category not found')
  }
  categories.splice(insertIndex, 0, movedGroup)
  return { categories: [categoryOrder.categories[0]!, ...categories] }
}

/** Inserts a new empty category immediately after Uncategorized. */
export const insertCategoryOrderGroup = (
  categoryOrder: CategoryOrder,
  categoryId: string
): CategoryOrder => ({
  categories: [
    categoryOrder.categories[0]!,
    { categoryId, entries: [] },
    ...categoryOrder.categories.slice(1)
  ]
})

/** Deletes a category group and appends its content to Uncategorized. */
export const deleteCategoryOrderGroup = (
  categoryOrder: CategoryOrder,
  categoryId: string
): CategoryOrder => {
  /** Entries whose deleted category ownership becomes Uncategorized. */
  const movedEntries = categoryOrder.categories.find(
    (category) => category.categoryId === categoryId
  )?.entries ?? []
  return {
    categories: categoryOrder.categories
      .filter((category) => category.categoryId !== categoryId)
      .map((category) =>
        category.categoryId === null
          ? { ...category, entries: [...category.entries, ...movedEntries] }
          : category
      )
  }
}

interface PromptCollectionBase {
  id: string
  folderName: string
  displayName: string
}

export interface PromptContentCollection extends PromptCollectionBase {
  kind: 'prompt' | 'routine'
  settings: PromptCollectionSettings
  statusFolders: PromptStatusFolderLayouts
}

export interface PromptInstructionSetCollection extends PromptCollectionBase {
  kind: 'instructionSet'
  settings: PromptInstructionSetCollectionSettings
  /** Shared layouts; instruction sets expose only Active and Archived. */
  statusFolders: PromptStatusFolderLayouts
}

export type PromptCollection = PromptContentCollection | PromptInstructionSetCollection

/** Returns every independently ordered category layout owned by one collection. */
export const getPromptCollectionCategoryOrders = (promptCollection: PromptCollection): CategoryOrder[] =>
  promptCollection.kind !== 'prompt'
    ? [promptCollection.statusFolders.active.categoryOrder]
    : Object.values(promptCollection.statusFolders).flatMap((layout) =>
        layout.ordering === 'category' ? [layout.categoryOrder] : []
      )

/** Returns unique collection-owned category IDs across every ordered status folder. */
export const getPromptCollectionCategoryIds = (promptCollection: PromptCollection): string[] => [
  ...new Set(
    getPromptCollectionCategoryOrders(promptCollection).flatMap(getCategoryOrderCategoryIds)
  )
]

export const PROMPT_COLLECTION_SETTINGS_FIELDS = ['collectionDescription'] as const

export type PromptCollectionSettingsField = (typeof PROMPT_COLLECTION_SETTINGS_FIELDS)[number]

export type PromptCollectionSettings = Record<PromptCollectionSettingsField, string | null>

export type PromptInstructionSetCollectionSettings = PromptCollectionSettings

export type PromptCollectionSettingsFieldMetadata = {
  field: PromptCollectionSettingsField
  monacoModelUriSegment: string
  findSectionKey: string
}

export const PROMPT_COLLECTION_SETTINGS_FIELD_METADATA = [
  {
    field: 'collectionDescription',
    monacoModelUriSegment: 'collection-descriptions',
    findSectionKey: 'collection-description'
  }
] as const satisfies readonly PromptCollectionSettingsFieldMetadata[]

export const PROMPT_COLLECTION_SETTINGS_MONACO_MODEL_URI_SEGMENTS = Object.fromEntries(
  PROMPT_COLLECTION_SETTINGS_FIELD_METADATA.map(({ field, monacoModelUriSegment }) => [
    field,
    monacoModelUriSegment
  ])
) as Record<PromptCollectionSettingsField, string>

export const PROMPT_COLLECTION_SETTINGS_FIND_SECTION_KEYS = Object.fromEntries(
  PROMPT_COLLECTION_SETTINGS_FIELD_METADATA.map(({ field, findSectionKey }) => [field, findSectionKey])
) as Record<PromptCollectionSettingsField, string>

export const createEmptyPromptCollectionSettings = (): PromptCollectionSettings => ({
  collectionDescription: null
})

/** Creates a project's starter collection with a stable ID. */
export const createStarterCollection = (id: string, kind: PromptCollectionKind): PromptCollection => {
  /** Display and directory names follow the standard per-project naming rules. */
  const displayName = `My ${collectionItemLabel[kind]}s`
  return { id, kind, displayName, folderName: displayName.replaceAll(' ', ''),
    statusFolders: createPromptStatusFolderLayouts(), settings: createEmptyPromptCollectionSettings() }
}

export const copyPromptCollectionSettings = (
  settings: PromptCollectionSettings
): PromptCollectionSettings => ({ collectionDescription: settings.collectionDescription })

export const haveSamePromptCollectionSettings = (
  left: PromptCollectionSettings,
  right: PromptCollectionSettings
): boolean => left.collectionDescription === right.collectionDescription

export type LoadPromptCollectionInitialPayload = {
  libraryId: string
  promptCollectionId: string
}

export type LoadPromptCollectionInitialResult = IpcResult<{
  promptCollections: Array<RevisionEnvelope<PromptCollection>>
  categories: Array<RevisionEnvelope<import('@shared/domain/category/Category').Category>>
  prompts: Array<RevisionEnvelope<PromptPersisted>>
  /** Full notes available independently of owner editor hydration. */
  notes: Array<RevisionEnvelope<import('@shared/domain/note/Note').Note>>
  promptInstructionSets: Array<RevisionEnvelope<PromptInstructionSetPersisted>>
  /** Visibility preferences independent of owner editor hydration. */
  attachedNoteUiStates: Array<RevisionEnvelope<import('@shared/domain/ui-state/AttachedNoteUiState').AttachedNoteUiState>>
}>
