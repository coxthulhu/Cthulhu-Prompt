import { randomUUID } from 'node:crypto'
import { produce } from 'immer'
import { compactGuid } from '@shared/utilities/compactGuid'
import type { DomainChange } from '@shared/domain/DomainChanges'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createLibraryTab, pruneTab } from '@shared/domain/ui-state/TabSession'
import { indexHistoryLocations } from '@shared/domain/ui-state/TabHistory'
import { libraryUiStateData, libraryTabData } from '../Data/UiStateData'
import { readLibraryTab, readWindowTabs } from '../Persistence/sqlite/TabSessionPersistence'

/** Hydrates only this window's tabs and repairs missing locations in the library-open commit. */
export const prepareLibraryTabSession = (
  libraryId: string, windowId: string, collections: PromptCollection[], noteIds: Set<string>
): DomainChange[] => {
  /** A renderer reload reuses live revisions. */
  if (libraryUiStateData.committedStore.getEntry(windowId)) return []
  /** Ordered membership is independent of the tabs' own records. */
  const saved = readWindowTabs(libraryId, windowId)
  if (!saved) {
    /** A new window starts with one fresh New Tab. */
    const tab = createLibraryTab(compactGuid(randomUUID()), libraryId)
    return [
      { type: 'insert', entityType: 'libraryTab', id: tab.id, data: tab },
      { type: 'insert', entityType: 'libraryUiState', id: windowId,
        data: { libraryId, windowId, tabIds: [tab.id], selectedTabId: tab.id } }
    ]
  }

  libraryUiStateData.committedStore.setFromDisk(windowId, saved, {})
  /** Only stale tabs need a write. */
  const changes: DomainChange[] = []
  /** Live membership used to repair each visited collection. */
  const byId = new Map(collections.map((collection) => [collection.id, collection]))
  /** Resolve moved or deleted visits once for all saved tabs. */
  const locations = indexHistoryLocations(collections)
  for (const id of saved.tabIds) {
    /** Tab membership restricts the records hydrated for this window. */
    const tab = readLibraryTab(libraryId, id)
    libraryTabData.committedStore.setFromDisk(id, tab, {})
    /** Immer preserves identity for a clean tab. */
    const repaired = produce(tab, (draft) => pruneTab(draft, byId, noteIds, locations))
    if (repaired !== tab) changes.push({ type: 'update', entityType: 'libraryTab', id, recipe: () => repaired })
  }
  return changes
}
