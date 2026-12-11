import { createCollection } from '@tanstack/svelte-db'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { LibraryTab, ClosedCollection } from '@shared/domain/ui-state/TabSession'
import type { WindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import { getRuntimeConfig } from '@renderer/app/runtimeConfig'
import { revisionCollectionOptions } from './RevisionCollection'

/** Only the open library's membership is live in this window. */
export const libraryUiStateCollection = createCollection(
  revisionCollectionOptions<LibraryUiState>({ id: 'library-ui-state', getKey: (row) => row.windowId })
)

/** Each tab has its own location and revision. */
export const libraryTabCollection = createCollection(
  revisionCollectionOptions<LibraryTab>({ id: 'library-tabs', getKey: (tab) => tab.id })
)

/** Windows share only closed locations for the active library. */
export const closedCollectionState = createCollection(
  revisionCollectionOptions<ClosedCollection>({ id: 'closed-collections', getKey: (row) => row.id, targetPolicy: 'deleteIfPresent' })
)

/** Layout and fixed screens persist through library changes. */
export const windowUiStateCollection = createCollection(
  revisionCollectionOptions<WindowUiState>({ id: 'window-ui-state', getKey: (row) => row.id })
)

/** Reads the current window's optimistic layout loaded before mounting. */
export const getWindowUiState = () => windowUiStateCollection.get(getRuntimeConfig().windowId)!
