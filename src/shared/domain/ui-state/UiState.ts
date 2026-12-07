import type { IpcResult } from '@shared/ipc/IpcResult'
import type { RevisionEnvelope } from '@shared/ipc/Revision'

import type { CollectionViewState, LibraryTab } from './TabSession'

/** Complete tab session and last-closed collection snapshots for one library. */
export type LibraryUiState = {
  libraryId: string
  tabs: LibraryTab[]
  selectedTabId: string
  lastClosedCollections: Record<string, CollectionViewState>
}

/** Creates the default library-level state used before SQLite contains a row. */
export const createDefaultLibraryUiState = (libraryId: string): LibraryUiState => ({
  libraryId,
  tabs: [],
  selectedTabId: 'home',
  lastClosedCollections: {}
})

/** IPC channel that loads every split UI-state collection for one library. */
export const LOAD_LIBRARY_UI_STATE_CHANNEL = 'load-library-ui-state'

/** Library identity supplied to the split UI-state startup query. */
export type LoadLibraryUiStateRequest = {
  libraryId: string
}

/** Authoritative split UI-state snapshots loaded when a library is selected. */
export type LoadLibraryUiStateResult = IpcResult<{
  libraryUiState: RevisionEnvelope<LibraryUiState>
}>
