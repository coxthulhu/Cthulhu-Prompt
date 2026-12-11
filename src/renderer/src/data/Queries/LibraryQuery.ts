import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { deleteNoteClientStates } from '@renderer/data/UiState/client-state/NoteClientState'
import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { createAttachedNoteUiStateKey } from '@shared/domain/ui-state/AttachedNoteUiState'
import {
  type LoadLibraryByPathRequest,
  type LoadLibraryByPathResult
} from '@shared/domain/library/Library'
import { ipcInvokeWithPayload } from '@renderer/data/IpcFramework/IpcRequestInvoke'
import { runLoad } from '@renderer/data/IpcFramework/Load'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { collectPromptCollectionGraphIds } from '@renderer/data/Collections/PromptCollectionGraph'
import {
  deletePromptCollectionClientStates,
  upsertPromptCollectionClientStates
} from '@renderer/data/UiState/client-state/PromptCollectionClientState'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { libraryUiStateCollection, libraryTabCollection, closedCollectionState } from '@renderer/data/Collections/LibraryUiStateCollection'
import { markdownContentQueryAdapters } from './MarkdownContentQueryAdapters'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'

/** Loads a managed database and returns its library ID after reconciliation. */
export const loadLibraryByPath = async (libraryPath: string): Promise<string> => {
  const result = await runLoad(() =>
    ipcInvokeWithPayload<LoadLibraryByPathResult, LoadLibraryByPathRequest>(
      'load-library-by-path',
      {
        libraryPath
      }
    )
  )

  const previousLibrary = libraryCollection.get(result.library.id)
  const previousGraph = previousLibrary
    ? collectPromptCollectionGraphIds(
        getLibraryCollectionEntries(previousLibrary).map((entry) => entry.id)
      )
    : null

  libraryCollection.utils.upsertAuthoritative(result.library)
  libraryUiStateCollection.utils.upsertAuthoritative(result.libraryUiState)
  libraryTabCollection.utils.upsertManyAuthoritative(result.tabs)
  closedCollectionState.utils.upsertManyAuthoritative(result.closedCollections)
  categoryCollection.utils.upsertManyAuthoritative(result.categories)

  for (const promptCollection of result.promptCollections) {
    promptCollectionsCollection.utils.upsertAuthoritative(promptCollection)
  }
  upsertPromptCollectionClientStates(result.promptCollections.map((promptCollection) => promptCollection.id))
  notesCollection.utils.upsertManyAuthoritative(result.notes)
  attachedNoteUiStateCollection.utils.upsertManyAuthoritative(result.attachedNoteUiStates)
  // Remove only preferences proven absent from this library's complete load.
  attachedNoteUiStateCollection.utils.deleteManyAuthoritative(attachedNoteUiStateCollection.toArray
    .filter((state) => state.libraryId === result.library.id &&
      !result.attachedNoteUiStates.some((snapshot) => snapshot.data.noteId === state.noteId))
    .map((state) => createAttachedNoteUiStateKey(state.libraryId, state.noteId)))
  for (const adapter of markdownContentQueryAdapters) adapter.applyLibraryResult(result)

  if (!previousGraph) {
    return result.library.id
  }

  const nextPromptCollectionIds = new Set(result.promptCollections.map((collection) => collection.id))
  const removedPromptCollectionIds: string[] = []

  for (const promptCollectionId of previousGraph.promptCollectionIds) {
    if (!nextPromptCollectionIds.has(promptCollectionId)) {
      promptCollectionsCollection.utils.deleteAuthoritative(promptCollectionId)
      removedPromptCollectionIds.push(promptCollectionId)
    }
  }
  deletePromptCollectionClientStates(removedPromptCollectionIds)

  /** Prune note session state together with removed authoritative notes. */
  const removedNoteIds = [...previousGraph.noteIds].filter((id) => !result.notes.some((note) => note.id === id))
  notesCollection.utils.deleteManyAuthoritative(removedNoteIds)
  deleteNoteClientStates(removedNoteIds)
  const nextCategoryIds = new Set(result.categories.map((category) => category.id))
  const removedCategoryIds = [...previousGraph.categoryIds].filter(
    (categoryId) => !nextCategoryIds.has(categoryId)
  )
  categoryCollection.utils.deleteManyAuthoritative(removedCategoryIds)

  for (const adapter of markdownContentQueryAdapters) {
    const nextContentIds = adapter.getLibraryIds(result)
    const removedContentIds = [...previousGraph.contentIds[adapter.kind]].filter(
      (contentId) => !nextContentIds.has(contentId)
    )
    adapter.delete(removedContentIds)
  }

  return result.library.id
}
