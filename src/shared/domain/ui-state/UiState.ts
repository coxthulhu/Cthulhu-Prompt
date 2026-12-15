import type { IpcResult } from '@shared/ipc/IpcResult'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { LibraryTab } from './TabSession'

/** Ordered membership for one window in the open library. */
export type LibraryUiState = {
  windowId: string
  libraryId: string
  tabIds: string[]
  selectedTabId: string
}

/** Session records hydrated together for the requesting window. */
export type LibrarySessionSnapshots = {
  libraryUiState: RevisionEnvelope<LibraryUiState>
  tabs: RevisionEnvelope<LibraryTab>[]
}

/** Reads the committed session without reopening the library. */
export const LOAD_LIBRARY_UI_STATE_CHANNEL = 'load-library-ui-state'

/** Library identity supplied to the session query. */
export type LoadLibraryUiStateRequest = { libraryId: string }

/** Window membership and its private tabs. */
export type LoadLibraryUiStateResult = IpcResult<LibrarySessionSnapshots>
