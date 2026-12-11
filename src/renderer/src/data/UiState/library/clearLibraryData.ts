import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { noteClientStateCollection } from '@renderer/data/Collections/NoteClientStateCollection'
import { noteEditorMeasuredHeight } from '@renderer/data/UiState/cache/NoteEditorUiCache.svelte.ts'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { libraryUiStateCollection, libraryTabCollection, closedCollectionState } from '@renderer/data/Collections/LibraryUiStateCollection'
import { clearPromptCollectionClientStateCollection } from '@renderer/data/UiState/client-state/PromptCollectionClientState'
import { clearPromptClientStateCollection } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import { clearPromptWorkflowClientStateCollection } from '@renderer/data/UiState/client-state/PromptWorkflowClientStateMutations.svelte.ts'
import { promptEditorUiCache } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
import { promptCollectionUiCache } from '@renderer/data/UiState/cache/PromptCollectionUiCache.svelte.ts'

/** Clears library memory after saves settle, preserving application-wide collections. */
export const clearLibraryData = (): void => {
  clearPromptCollectionClientStateCollection()
  clearPromptClientStateCollection()
  clearPromptWorkflowClientStateCollection()
  promptEditorUiCache.editorMeasuredHeight.clearAll()
  noteEditorMeasuredHeight.clearAll()
  for (const state of noteClientStateCollection.toArray) noteClientStateCollection.delete(state.id)
  promptCollectionUiCache.settingsRowMeasuredHeight.clearAll()

  // Clear records and revision metadata together so reopened disk snapshots are accepted.
  for (const collection of [
    libraryCollection,
    promptCollectionsCollection,
    categoryCollection,
    promptsCollection,
    notesCollection,
    promptWorkflowsCollection,
    attachedNoteUiStateCollection,
    libraryUiStateCollection,
    libraryTabCollection,
    closedCollectionState,
  ]) {
    collection.utils.clearAuthoritative()
  }
}
