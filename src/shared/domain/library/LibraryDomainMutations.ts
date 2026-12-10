import type { DomainChange, DomainEntityMap, DomainPlanner } from '../DomainChanges'
import type { Library } from './Library'
import type { LibraryUiState } from '../ui-state/UiState'
import { deleteAttachedNoteUiState } from '../ui-state/AttachedNoteUiState'
import { USER_PERSISTENCE_ID } from '../user-persistence/UserPersistence'

/** Portable records produced together when seeding a library file. */
export type LibrarySeedRecords = {
  [K in 'promptCollection' | 'category' | 'prompt' | 'promptRuleset' | 'note']: DomainEntityMap[K][]
}

/** Inserts the complete portable graph before the file is published to the catalog. */
export const planSeedLibrary: DomainPlanner<{ library: Library; records: LibrarySeedRecords }> = (_state, { library, records }) => {
  /** Each new record retains its generated ID and collection references. */
  const changes: DomainChange[] = [{ type: 'insert', entityType: 'library', id: library.id, data: library }]
  for (const data of records.promptCollection) changes.push({ type: 'insert', entityType: 'promptCollection', id: data.id, data })
  for (const data of records.category) changes.push({ type: 'insert', entityType: 'category', id: data.id, data })
  for (const data of records.prompt) changes.push({ type: 'insert', entityType: 'prompt', id: data.id, data })
  for (const data of records.promptRuleset) changes.push({ type: 'insert', entityType: 'promptRuleset', id: data.id, data })
  for (const data of records.note) changes.push({ type: 'insert', entityType: 'note', id: data.id, data })
  return changes
}

/** The portable file already contains its content before its private library state is initialized. */
type InitializePublishedLibrary = {
  library: Library
  starterSession?: LibraryUiState
  rememberPath?: boolean
}

/** Registers the published library and commits its private order, starter tabs and optional startup path together. */
export const planInitializePublishedLibrary: DomainPlanner<InitializePublishedLibrary> = (_state, { library, starterSession, rememberPath }) => {
  /** Inserting a published library initializes its private order by library ID. */
  const changes: DomainChange[] = [{ type: 'insert', entityType: 'library', id: library.id, data: library }]
  if (starterSession) changes.push({ type: 'insert', entityType: 'libraryUiState', id: library.id, data: starterSession })
  if (rememberPath) changes.push({ type: 'update', entityType: 'userPersistence', id: USER_PERSISTENCE_ID,
    recipe: (preferences) => { preferences.lastLibraryPath = library.libraryPath } })
  return changes
}

/** Repairs found while opening a library. Each one is omitted when its stored state is already current. */
type RepairOpenedLibrary = { libraryId: string; library: Library | null; session: LibraryUiState | null; staleNoteIds: string[] }

/** Commits the private library order, a new or repaired tab session, and stale attachment cleanup together. */
export const planRepairOpenedLibrary: DomainPlanner<RepairOpenedLibrary> = (_state, { libraryId, library, session, staleNoteIds }) => {
  /** Preferences for notes that are no longer attached in this library. */
  const changes = staleNoteIds.map((noteId) => deleteAttachedNoteUiState(libraryId, noteId))
  // Inserting the library rewrites its private order from the resolved projects.
  if (library) changes.push({ type: 'insert', entityType: 'library', id: libraryId, data: library })
  // Inserting the session also retires any legacy tab rows.
  if (session) changes.push({ type: 'insert', entityType: 'libraryUiState', id: libraryId, data: session })
  return changes
}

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
