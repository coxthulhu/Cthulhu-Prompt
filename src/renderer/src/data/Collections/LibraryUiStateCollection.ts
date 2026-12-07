import { createCollection } from '@tanstack/svelte-db'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import { revisionCollectionOptions } from './RevisionCollection'

/** Authoritative library-level UI state, ready for renderer hydration in the next phase. */
export const libraryUiStateCollection = createCollection(
  revisionCollectionOptions<LibraryUiState>({
    id: 'library-ui-state',
    getKey: (uiState) => uiState.libraryId,
    targetPolicy: 'deleteIfPresent'
  })
)
