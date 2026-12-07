import { migrateTabSession, readTabSession, writeTabSession } from '../Persistence/sqlite/TabSessionPersistence'
import { removeCollectionFromTabSession, pruneCollectionTabViews } from '@shared/domain/ui-state/TabSession'
import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { loadAttachedNoteUiStates } from '../Queries/AttachedNoteUiStateQuery'
import { LibraryStateDataAccess } from '../Persistence/sqlite/LibraryStateDataAccess'
import { createAttachedNoteUiStateKey } from '@shared/domain/ui-state/AttachedNoteUiState'
import { getCollectionNoteIds, getStandaloneNoteIds } from '@shared/domain/note/Note'
import { isFinalPromptStatus } from '@shared/domain/prompt/Prompt'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptCollectionCategoryIds } from '@shared/domain/prompt-collection/PromptCollection'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import { attachLibrary, contentKinds, detachLibrary, saveLibraryOrder } from '../Persistence/sqlite/LibraryDatabase'
import { SqliteDataAccess } from '../Persistence/sqlite/SqliteDataAccess'
import { LibraryUiStateDataAccess } from '../Persistence/sqlite/LibraryUiStateDataAccess'
import { MarkdownContentUiStateDataAccess } from '../Persistence/sqlite/MarkdownContentUiStateDataAccess'
import { data } from '../Data/Data'
import {
  buildNoteSnapshot,
  buildCategorySnapshot,
  buildPromptCollectionSnapshot,
  buildPromptTemplateSnapshot,
  buildLibrarySnapshot,
  getLoadedCategoryEntries,
  getLoadedPromptEntries,
  getLoadedPromptTemplateEntries
} from '../Data/DataSnapshotHelpers'

type LibraryLoadPayload = Omit<
  Extract<LoadLibraryByPathResult, { success: true }>,
  'success'
>

const buildLibraryLoadPayloadFromData = async (libraryId: string, requestedPath: string): Promise<LibraryLoadPayload> => {
  const libraryEntry = data.library.committedStore.getEntry(libraryId)

  if (!libraryEntry) {
    throw new Error('Library data must be loaded before building library payload')
  }

  const promptCollections: LibraryLoadPayload['promptCollections'] = []
  const categories: LibraryLoadPayload['categories'] = []
  const prompts: LibraryLoadPayload['prompts'] = []
  /** Full note records are available before any editor mounts. */
  const notes: LibraryLoadPayload['notes'] = []
  const promptTemplates: LibraryLoadPayload['promptTemplates'] = []
  const librarySnapshot = buildLibrarySnapshot(libraryEntry)
  /** Every collection ID traversed while building the library payload, in project order. */
  const loadedPromptCollectionIds = getLibraryCollectionEntries(librarySnapshot.data).map((entry) => entry.id)
  const loadedPromptIds: string[] = []
  const loadedPromptTemplateIds: string[] = []

  for (const promptCollectionId of loadedPromptCollectionIds) {
    const promptCollectionEntry = data.promptCollection.committedStore.getEntry(promptCollectionId)

    if (!promptCollectionEntry) {
      continue
    }

    const promptCollectionSnapshot = buildPromptCollectionSnapshot(promptCollectionEntry)
    promptCollections.push(promptCollectionSnapshot)
    for (const noteId of getCollectionNoteIds({
      get: (type, id) => data[type].committedStore.getEntry(id)?.committed as never,
      getAll: (type) => data[type].committedStore.getAllEntries().map((entry) => entry.committed) as never
    }, promptCollectionSnapshot.data)) {
      /** Note is independently revisioned even while attached. */
      const note = data.note.committedStore.getEntry(noteId)
      if (note) notes.push(buildNoteSnapshot(note))
    }

    for (const categoryEntry of getLoadedCategoryEntries(
      getPromptCollectionCategoryIds(promptCollectionSnapshot.data)
    )) {
      categories.push(buildCategorySnapshot(categoryEntry))
    }

    if (promptCollectionSnapshot.data.kind === 'template') {
      /** Template IDs in their category-view order. */
      const templateIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'template')
      for (const templateEntry of getLoadedPromptTemplateEntries(templateIds)) {
        loadedPromptTemplateIds.push(templateEntry.committed.id)
        promptTemplates.push(buildPromptTemplateSnapshot(templateEntry))
      }
      continue
    }

    const promptIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'prompt')
    const loadedPromptEntries = getLoadedPromptEntries(promptIds)

    loadedPromptIds.push(...loadedPromptEntries.map((promptEntry) => promptEntry.committed.id))
    for (const promptEntry of loadedPromptEntries) {
      prompts.push({
        id: promptEntry.committed.id,
        revision: promptEntry.revision,
        data: {
          id: promptEntry.committed.id,
          ...(promptEntry.committed.attachedNoteId ? { attachedNoteId: promptEntry.committed.attachedNoteId } : {}),
          title: promptEntry.committed.title,
          fallbackTitle: promptEntry.committed.fallbackTitle,
          modifiedAt: promptEntry.committed.modifiedAt,
          ...(promptEntry.committed.category !== undefined
            ? { category: promptEntry.committed.category }
            : {}),
          ...(promptEntry.committed.templates !== undefined
            ? { templates: promptEntry.committed.templates }
            : {}),
          status: promptEntry.committed.status,
          ...(isFinalPromptStatus(promptEntry.committed.status) &&
          promptEntry.committed.finalizedAt
            ? {
                finalizedAt: promptEntry.committed.finalizedAt
              }
            : {})
        }
      })
    }
  }

  // Side effect: drop stale per-collection UI state and clear invalid screen selections.
  LibraryUiStateDataAccess.cleanupLibraryPromptCollectionUiState(
    libraryId,
    loadedPromptCollectionIds,
    categories.map((category) => category.data.id),
    librarySnapshot.data.projects
  )
  // Side effect: remove stale editor view-state rows for content no longer in the library.
  MarkdownContentUiStateDataAccess.cleanupLibraryMarkdownContentUiState(libraryId, [
    ...loadedPromptIds,
    ...loadedPromptTemplateIds
  ])

  // Convert legacy navigation only after collection ownership has been loaded and repaired.
  migrateTabSession(libraryId, promptCollections.map((entry) => entry.data), requestedPath)
  /** Existing tabs whose collections disappeared externally return to their New Tab screens. */
  const session = readTabSession(libraryId)
  if (session) {
    for (const id of new Set([...Object.keys(session.lastClosedCollections), ...session.tabs.flatMap((tab) => tab.collectionId ?? [])])) {
      if (!loadedPromptCollectionIds.includes(id)) removeCollectionFromTabSession(session, id)
    }
    for (const { data: collection } of promptCollections) {
      pruneCollectionTabViews(session, collection.id, getPromptCollectionCategoryIds(collection), [...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)], notes.map((note) => note.id))
    }
    writeTabSession(session)
  }

  /** Live attachment identities prune preferences left by external deletes or detachments. */
  const attachedNoteIds = new Set(notes.filter((note) => note.data.kind === 'attached').map((note) => note.id))
  /** Each saved identity is checked against the library's current attachments. */
  for (const noteId of LibraryStateDataAccess.listEntityIds(libraryId, 'attached-note')) {
    if (attachedNoteIds.has(noteId)) continue
    LibraryStateDataAccess.delete(libraryId, 'attached-note', noteId)
    data.attachedNoteUiState.committedStore.remove(createAttachedNoteUiStateKey(libraryId, noteId))
  }

  return {
    library: librarySnapshot,
    promptCollections,
    categories,
    notes,
    attachedNoteUiStates: await loadAttachedNoteUiStates(libraryId, [...attachedNoteIds]),
    prompts,
    promptTemplates
  }
}

/** Hydrates authoritative records from a managed library database. */
export const loadLibraryByPath = async (libraryPath: string): Promise<LoadLibraryByPathResult> => {
  try {
    /** Stable identity used to look up the existing machine-specific state. */
    const { id } = attachLibrary(libraryPath)
    await data.library.loadDataFromPersistence(id, {})
    /** One query per entity kind hydrates all committed stores for this library. */
    const db = SqliteDataAccess.getDatabase()
    for (const kind of contentKinds) {
      const rows = db.prepare('SELECT id, data FROM content.records WHERE kind = ?').all(kind) as { id: string; data: string }[]
      for (const row of rows) data[kind].committedStore.setFromDisk(row.id, JSON.parse(row.data), {})
    }
    SqliteDataAccess.runTransaction(() => saveLibraryOrder(data.library.committedStore.getEntry(id)!.committed))
    const payload = await buildLibraryLoadPayloadFromData(id, libraryPath)
    return { success: true, ...payload }
  } catch (error) {
    detachLibrary()
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}
