import { randomUUID } from 'node:crypto'
import { produce } from 'immer'
import { compactGuid } from '@shared/utilities/compactGuid'
import type { DomainChange } from '@shared/domain/DomainChanges'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getStandaloneNoteIds } from '@shared/domain/note/Note'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createCollectionViewState, createLibraryTab, pruneCollectionTabViews } from '@shared/domain/ui-state/TabSession'
import { libraryUiStateData, libraryTabData, closedCollectionData } from '../Data/UiStateData'
import { listClosedCollectionIds, readLibraryTab, readWindowTabs, readClosedCollection } from '../Persistence/sqlite/TabSessionPersistence'

/** Hydrates only this window's tabs and repairs missing locations in the library-open commit. */
export const prepareLibraryTabSession = (
  libraryId: string, windowId: string, collections: PromptCollection[], noteIds: string[], firstLoad: boolean
): DomainChange[] => {
  /** A renderer reload reuses live revisions. */
  if (libraryUiStateData.committedStore.getEntry(windowId)) return []
  /** Only new or stale rows need a write. */
  const changes: DomainChange[] = []
  /** Live membership used to repair saved references. */
  const byId = new Map(collections.map((collection) => [collection.id, collection]))
  /** Ordered membership is independent of the tabs' own records. */
  const saved = readWindowTabs(libraryId, windowId)
  if (!saved) {
    /** A new window starts with one fresh New Tab. */
    const tab = createLibraryTab(compactGuid(randomUUID()), libraryId)
    changes.push({ type: 'insert', entityType: 'libraryTab', id: tab.id, data: tab },
      { type: 'insert', entityType: 'libraryUiState', id: windowId,
        data: { libraryId, windowId, tabIds: [tab.id], selectedTabId: tab.id } })
  } else {
    libraryUiStateData.committedStore.setFromDisk(windowId, saved, {})
    for (const id of saved.tabIds) {
      /** Tab membership restricts the records hydrated for this window. */
      const tab = readLibraryTab(libraryId, id)
      libraryTabData.committedStore.setFromDisk(id, tab, {})
      if (!tab.collectionId) continue
      /** A removed collection returns its tab to the saved New Tab search. */
      const collection = byId.get(tab.collectionId)
      /** Immer preserves identity for a clean tab. */
      const repaired = produce(tab, (draft) => {
        if (!collection) {
          draft.collectionId = null
          draft.openPromptId = null
          draft.view = createCollectionViewState()
          draft.singlePromptEditorViewStates = {}
        } else pruneCollectionTabViews({ tabs: [draft] }, collection.id, getPromptCollectionCategoryIds(collection),
          [...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)], noteIds)
      })
      if (repaired !== tab) changes.push({ type: 'update', entityType: 'libraryTab', id, recipe: () => repaired })
    }
  }

  if (!firstLoad) return changes
  /** Shared locations are loaded once even when another renderer joins the library. */
  const closedIds = listClosedCollectionIds(libraryId)
  if (!saved && !closedIds.length) {
    for (const { id } of collections) changes.push({ type: 'insert', entityType: 'closedCollection', id,
      data: { id, libraryId, view: { ...createCollectionViewState(), contentOwnerId: id }, singlePromptEditorViewStates: {} } })
  }
  for (const id of closedIds) {
    /** Last-closed locations can outlive their collection while the library is offline. */
    const closed = readClosedCollection(libraryId, id)
    closedCollectionData.committedStore.setFromDisk(id, closed, {})
    /** Validate the saved location against the newly attached library. */
    const collection = byId.get(id)
    if (!collection) {
      changes.push({ type: 'delete', entityType: 'closedCollection', id })
      continue
    }
    /** Both editor layouts can contain references to removed content. */
    const repaired = produce(closed, (draft) => pruneCollectionTabViews({ tabs: [], closed: draft }, id,
      getPromptCollectionCategoryIds(collection), [...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)], noteIds))
    if (repaired !== closed) changes.push({ type: 'update', entityType: 'closedCollection', id, recipe: () => repaired })
  }
  return changes
}
