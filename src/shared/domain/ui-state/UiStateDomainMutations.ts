import type { DomainPlanner } from '@shared/domain/DomainChanges'
import type { LibraryUiState } from './UiState'
import { isLibraryTab, isCollectionViewState } from './TabSession'

/** Strict runtime parser for library-level UI-state replacement commands. */
export const parseSetLibraryUiStateDomainCommand = (
  value: unknown
): LibraryUiState | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 4 || typeof record.libraryId !== 'string') return null
  if (!Array.isArray(record.tabs) || !record.tabs.every(isLibraryTab) ||
    typeof record.selectedTabId !== 'string' ||
    typeof record.lastClosedCollections !== 'object' || record.lastClosedCollections === null ||
    Array.isArray(record.lastClosedCollections) || !Object.values(record.lastClosedCollections).every(isCollectionViewState)) return null
  return record as LibraryUiState
}

/** Replaces one complete library tab session through the shared mutation framework. */
export const planSetLibraryUiStateDomainMutation: DomainPlanner<LibraryUiState> = (state, command) =>
  state.get('libraryUiState', command.libraryId)
    ? [{ type: 'update', entityType: 'libraryUiState', id: command.libraryId, recipe: (draft) => { Object.assign(draft, command) } }]
    : [{ type: 'insert', entityType: 'libraryUiState', id: command.libraryId, data: command }]
