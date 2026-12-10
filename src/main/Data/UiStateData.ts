import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import {
  attachedNoteUiStateSqlitePersistence,
  userPersistenceSqlitePersistence,
  windowStatePersistence,
  libraryUiStateSqlitePersistence
} from '../Persistence/sqlite/UiStateSqlitePersistence'
import { createRevisionData } from './RevisionDataFactory'

/** Authoritative singleton user persistence backed by SQLite. */
export const userPersistenceData = createRevisionData({
  persistence: userPersistenceSqlitePersistence
})

/** Native geometry participates in main domain transactions across library switches. */
export const windowStateData = createRevisionData({ persistence: windowStatePersistence })

/** Authoritative library-level UI state backed by SQLite. */
export const libraryUiStateData = createRevisionData({
  persistence: libraryUiStateSqlitePersistence,
  targetPolicy: 'deleteIfPresent'
})

/** Returns the current session revision without reloading it from disk. */
export const getLibraryUiStateSnapshot = (libraryId: string): RevisionEnvelope<LibraryUiState> => {
  const entry = libraryUiStateData.committedStore.getEntry(libraryId)
  if (!entry) throw new Error('Library tab session not loaded')
  return { id: libraryId, revision: entry.revision, data: entry.committed }
}

/** Optional user preference deleted atomically with its attachment. */
export const attachedNoteUiStateData = createRevisionData({
  persistence: attachedNoteUiStateSqlitePersistence,
  targetPolicy: 'deleteIfPresent'
})
