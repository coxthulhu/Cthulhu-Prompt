import type { AttachedNoteUiState } from '@shared/domain/ui-state/AttachedNoteUiState'
import type { WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import {
  USER_PERSISTENCE_ID,
  type UserPersistence
} from '@shared/domain/user-persistence/UserPersistence'
import type {
  LibraryUiState
} from '@shared/domain/ui-state/UiState'
import { deleteLegacyTabSession, readTabSession, writeTabSession } from './TabSessionPersistence'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'
import { UserPersistenceDataAccess } from './UserPersistenceDataAccess'
import type { SqlitePersistenceLayer } from '../PersistenceTypes'

/** Empty location metadata used by authoritative records stored directly in SQLite. */
export type SqlitePersistenceFields = Record<string, never>

/** Persists the main process's native window independently of renderer preferences. */
export const windowStatePersistence: SqlitePersistenceLayer<WindowPersistence, SqlitePersistenceFields> = {
  kind: 'sqlite',
  query: () => LibraryStateDataAccess.read(null, 'window', null),
  command: (_, { after }) => {
    if (after) LibraryStateDataAccess.write(null, 'window', null, after.data)
    else LibraryStateDataAccess.delete(null, 'window', null)
  }
}

/** Two library-scoped ID components decoded from a composite authoritative key. */
type LibraryCompositeKey = {
  libraryId: string
  localId: string
}

/** Splits a library-scoped authoritative key at its first separator. */
const parseLibraryCompositeKey = (id: string): LibraryCompositeKey => {
  /** Separator between the library ID and collection-local ID. */
  const separatorIndex = id.indexOf(':')
  if (separatorIndex <= 0 || separatorIndex === id.length - 1) {
    throw new Error(`Invalid library-scoped UI-state ID: ${id}`)
  }
  return {
    libraryId: id.slice(0, separatorIndex),
    localId: id.slice(separatorIndex + 1)
  }
}

/** SQLite query/command adapter for the singleton user persistence record. */
export const userPersistenceSqlitePersistence: SqlitePersistenceLayer<
  UserPersistence,
  SqlitePersistenceFields
> = {
  kind: 'sqlite',
  query: (id) =>
    id === USER_PERSISTENCE_ID ? UserPersistenceDataAccess.readUserPersistence() : null,
  command: (_id, transition) => {
    if (!transition.after) throw new Error('User persistence cannot be deleted')
    UserPersistenceDataAccess.updateUserPersistence(transition.after.data)
  }
}

/** SQLite adapter for library navigation, which follows the user. */
export const libraryUiStateSqlitePersistence: SqlitePersistenceLayer<LibraryUiState, SqlitePersistenceFields> = {
  kind: 'sqlite',
  query: readTabSession,
  command: (libraryId, transition) => {
    if (transition.after) {
      writeTabSession(transition.after.data)
      if (!transition.before) deleteLegacyTabSession(libraryId)
    } else {
      LibraryStateDataAccess.delete(libraryId, 'tab-session-user', null)
      LibraryStateDataAccess.delete(libraryId, 'tab-session-machine', null)
    }
  }
}

/** Lists this library's saved visibility preferences for open-time cleanup. */
export const listSavedAttachedNoteIds = (libraryId: string): string[] =>
  LibraryStateDataAccess.listEntityIds(libraryId, 'attached-note')

/** Stores attachment visibility separately from shared Markdown and machine-local editors. */
export const attachedNoteUiStateSqlitePersistence: SqlitePersistenceLayer<AttachedNoteUiState, SqlitePersistenceFields> = {
  kind: 'sqlite',
  query: (id) => {
    /** Composite identity scopes each preference to its library and note. */
    const { libraryId, localId: noteId } = parseLibraryCompositeKey(id)
    /** Missing rows leave the attachment hidden by default. */
    const state = LibraryStateDataAccess.read(libraryId, 'attached-note', noteId)
    return state ? { libraryId, noteId, ...state } : null
  },
  command: (id, transition) => {
    /** Identity comes from the authoritative target. */
    const { libraryId, localId: noteId } = parseLibraryCompositeKey(id)
    if (transition.after) LibraryStateDataAccess.write(libraryId, 'attached-note', noteId, { visible: transition.after.data.visible })
    else LibraryStateDataAccess.delete(libraryId, 'attached-note', noteId)
  }
}
