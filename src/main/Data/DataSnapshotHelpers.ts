import type { Note } from '@shared/domain/note/Note'
import type { PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { CategoryOrder, CollectionContentEntry, PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptTemplatePersisted } from '@shared/domain/prompt-template/PromptTemplate'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { Workspace } from '@shared/domain/workspace/Workspace'
import type { Category } from '@shared/domain/category/Category'
import type { CommittedEntry } from './CommittedStore'
import { data } from './Data'

export type WorkspaceCommittedEntry = CommittedEntry<Workspace, Record<string, never>>
export type PromptCollectionCommittedEntry = CommittedEntry<PromptCollection, Record<string, never>>
export type PromptCommittedEntry = CommittedEntry<PromptPersisted, Record<string, never>>
export type PromptTemplateCommittedEntry = CommittedEntry<
  PromptTemplatePersisted,
  Record<string, never>
>
/** Category and revision loaded from the workspace database. */
export type CategoryCommittedEntry = CommittedEntry<Category, Record<string, never>>

const getLoadedEntries = <TData, TPersistenceFields>(
  entityIds: string[],
  getEntry: (entityId: string) => CommittedEntry<TData, TPersistenceFields> | null
): CommittedEntry<TData, TPersistenceFields>[] => {
  return entityIds
    .map((entityId) => getEntry(entityId))
    .filter((entry): entry is CommittedEntry<TData, TPersistenceFields> => {
      return entry !== null
    })
}

/** Keeps references backed by a committed record of the corresponding kind. */
const isLoadedEntry = (entry: CollectionContentEntry): boolean =>
  data[entry.kind === 'template' ? 'promptTemplate' : entry.kind].committedStore.getEntry(entry.id) !== null

/** Filters category groups and entries to entities loaded in authoritative stores. */
const filterLoadedCategoryOrder = (categoryOrder: CategoryOrder): CategoryOrder => ({
  categories: categoryOrder.categories.flatMap((category) => {
    if (
      category.categoryId !== null &&
      data.category.committedStore.getEntry(category.categoryId) === null
    ) {
      return []
    }
    return [
      {
        ...category,
        entries: category.entries.filter(isLoadedEntry)
      }
    ]
  })
})

export const getLoadedPromptEntries = (promptIds: string[]): PromptCommittedEntry[] => {
  return getLoadedEntries(promptIds, (promptId) => data.prompt.committedStore.getEntry(promptId))
}

export const getLoadedPromptTemplateEntries = (
  promptTemplateIds: string[]
): PromptTemplateCommittedEntry[] => {
  return getLoadedEntries(promptTemplateIds, (promptTemplateId) =>
    data.promptTemplate.committedStore.getEntry(promptTemplateId)
  )
}

/** Returns loaded category entries for the requested IDs. */
export const getLoadedCategoryEntries = (categoryIds: string[]): CategoryCommittedEntry[] => {
  return getLoadedEntries(categoryIds, (categoryId) =>
    data.category.committedStore.getEntry(categoryId)
  )
}

export const filterLoadedPromptCollectionEntries = (entries: CollectionEntryRef[]): CollectionEntryRef[] => {
  return entries.filter((entry) => data.promptCollection.committedStore.getEntry(entry.id) !== null)
}

export const buildWorkspaceSnapshot = (
  workspaceEntry: WorkspaceCommittedEntry
): RevisionEnvelope<Workspace> => {
  return {
    id: workspaceEntry.committed.id,
    revision: workspaceEntry.revision,
    data: {
      ...workspaceEntry.committed,
      projects: workspaceEntry.committed.projects.map((project) => ({
        ...project, collectionEntries: filterLoadedPromptCollectionEntries(project.collectionEntries)
      }))
    }
  }
}

export const buildPromptCollectionSnapshot = (
  promptCollectionEntry: PromptCollectionCommittedEntry
): RevisionEnvelope<PromptCollection> => {
  /** Authoritative collection data filtered to entities currently loaded in committed stores. */
  const promptCollection = promptCollectionEntry.committed
  return {
    id: promptCollection.id,
    revision: promptCollectionEntry.revision,
    data: {
      ...promptCollection,
      statusFolders: Object.fromEntries(
        Object.entries(promptCollection.statusFolders).map(([statusFolderId, layout]) => [
          statusFolderId,
          layout.ordering === 'category'
            ? {
                ...layout,
                categoryOrder: filterLoadedCategoryOrder(layout.categoryOrder)
              }
            : {
                ...layout,
                entries: layout.entries.filter(isLoadedEntry)
              }
        ])
      ) as typeof promptCollection.statusFolders
    }
  }
}

export const buildPromptSnapshot = (
  promptEntry: PromptCommittedEntry
): RevisionEnvelope<PromptPersisted> => {
  return {
    id: promptEntry.committed.id,
    revision: promptEntry.revision,
    data: promptEntry.committed
  }
}

export const buildPromptTemplateSnapshot = (
  promptTemplateEntry: PromptTemplateCommittedEntry
): RevisionEnvelope<PromptTemplatePersisted> => ({
  id: promptTemplateEntry.committed.id,
  revision: promptTemplateEntry.revision,
  data: promptTemplateEntry.committed
})

/** Builds a renderer revision envelope for one category. */
export const buildCategorySnapshot = (
  categoryEntry: CategoryCommittedEntry
): RevisionEnvelope<Category> => ({
  id: categoryEntry.committed.id,
  revision: categoryEntry.revision,
  data: categoryEntry.committed
})

/** Builds a note snapshot using its own file timestamp. */
export const buildNoteSnapshot = (
  entry: CommittedEntry<Note, Record<string, never>>
): RevisionEnvelope<Note> => ({
  id: entry.committed.id, revision: entry.revision,
  data: entry.committed
})
