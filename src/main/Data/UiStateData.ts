import type { LibrarySessionSnapshots } from '@shared/domain/ui-state/UiState'
import type { DomainDataset } from './DomainDataset'
import { createCommittedStore } from './CommittedStore'
import { listLibraryWindowIds, writeWindowTabs, writeLibraryTab, writeClosedCollection } from '../Persistence/sqlite/TabSessionPersistence'
import {
  attachedNoteUiStateSqlitePersistence,
  userPersistenceSqlitePersistence,
  windowStatePersistence,
  windowUiStatePersistence
} from '../Persistence/sqlite/UiStateSqlitePersistence'
import { createRevisionData } from './RevisionDataFactory'

/** Authoritative singleton user persistence backed by SQLite. */
export const userPersistenceData = createRevisionData({
  persistence: userPersistenceSqlitePersistence
})

/** Native geometry participates in main domain transactions across library switches. */
export const windowStateData = createRevisionData({ persistence: windowStatePersistence })

/** Hydrate native geometry only for saved windows that still need to be created. */
export const loadMissingWindowStates = async (libraryId: string, openIds: string[]): Promise<string[]> => {
  /** A main renderer reload must leave already-open windows untouched. */
  const ids = listLibraryWindowIds(libraryId).filter((id) => !openIds.includes(id))
  for (const id of ids) await windowStateData.loadDataFromPersistence(id, {})
  return ids
}

/** Renderer preferences are loaded once for each native window. */
export const windowUiStateData = createRevisionData({ persistence: windowUiStatePersistence })

/** Session stores are hydrated together by the library loader. */
export const libraryUiStateData: DomainDataset['libraryUiState'] = {
  committedStore: createCommittedStore(), persistence: { command: writeWindowTabs }, targetPolicy: 'requirePresent'
}

/** Tab records retain their own revision even when reordered. */
export const libraryTabData: DomainDataset['libraryTab'] = {
  committedStore: createCommittedStore(), persistence: { command: writeLibraryTab }, targetPolicy: 'requirePresent'
}

/** Shared reopening locations are revised independently per collection. */
export const closedCollectionData: DomainDataset['closedCollection'] = {
  committedStore: createCommittedStore(), persistence: { command: writeClosedCollection }, targetPolicy: 'deleteIfPresent'
}

/** Returns only this window's membership and tabs, plus the open library's shared locations. */
export const getLibrarySessionSnapshots = (libraryId: string, windowId: string): LibrarySessionSnapshots => {
  /** The single attached library determines which sessions are live. */
  const entry = libraryUiStateData.committedStore.getEntry(windowId)
  if (entry?.committed.libraryId !== libraryId) throw new Error('Library tab session not loaded')
  return {
    libraryUiState: { id: windowId, revision: entry.revision, data: entry.committed },
    tabs: entry.committed.tabIds.map((id) => {
      /** Membership and tab creation are committed in one transaction. */
      const tab = libraryTabData.committedStore.getEntry(id)!
      return { id, revision: tab.revision, data: tab.committed }
    }),
    closedCollections: closedCollectionData.committedStore.getAllEntries()
      .map(({ revision, committed }) => ({ id: committed.id, revision, data: committed }))
  }
}

/** Optional user preference deleted atomically with its attachment. */
export const attachedNoteUiStateData = createRevisionData({
  persistence: attachedNoteUiStateSqlitePersistence,
  targetPolicy: 'deleteIfPresent'
})
