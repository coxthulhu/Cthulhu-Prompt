import type { DomainPlanner } from '../DomainChanges'
import { USER_PERSISTENCE_ID } from '../user-persistence/UserPersistence'

/** Validated display name and managed path resolved by the Windows rename operation. */
type RenameLibraryCommand = { libraryId: string; libraryName: string; libraryPath: string }

/** Changes the open library and the startup preference in the same SQLite commit. */
export const planRenameLibrary: DomainPlanner<RenameLibraryCommand> = (state, { libraryId, libraryName, libraryPath }) => {
  if (!state.get('library', libraryId) || !state.get('userPersistence', USER_PERSISTENCE_ID)) {
    return { status: 'conflict', reason: 'Library or preferences not loaded', targets: [
      { entityType: 'library', id: libraryId }, { entityType: 'userPersistence', id: USER_PERSISTENCE_ID }
    ] }
  }
  return [
    { type: 'update', entityType: 'library', id: libraryId, recipe: (library) => {
      library.libraryName = libraryName
      library.libraryPath = libraryPath
    } },
    { type: 'update', entityType: 'userPersistence', id: USER_PERSISTENCE_ID, recipe: (preferences) => {
      preferences.lastLibraryPath = libraryPath
    } }
  ]
}

/** Records one successful open of the loaded library at a renderer-supplied time. */
export type RecordLibraryOpenCommand = { libraryId: string; openedAt: number }

/** Accepts only the library identity and a non-negative integer epoch time. */
export const parseRecordLibraryOpenCommand = (value: unknown): RecordLibraryOpenCommand | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  /** Untrusted command fields checked against the exact wire shape. */
  const record = value as Record<string, unknown>
  return Object.keys(record).length === 2 && typeof record.libraryId === 'string' &&
    Number.isSafeInteger(record.openedAt) && (record.openedAt as number) >= 0
    ? record as RecordLibraryOpenCommand : null
}

/** Only a loaded library can acquire a last-opened timestamp. */
export const planRecordLibraryOpen: DomainPlanner<RecordLibraryOpenCommand> = (state, { libraryId, openedAt }) =>
  state.get('library', libraryId)
    ? [{ type: 'update', entityType: 'library', id: libraryId, recipe: (draft) => { draft.lastOpenedAt = openedAt } }]
    : { status: 'conflict', reason: 'Library not loaded', targets: [{ entityType: 'library', id: libraryId }] }
