import * as notes from '@renderer/data/Mutations/NoteMutations'
import { attachedNoteUiStateCollection, getAttachedNoteVisible } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { createAttachedNoteUiStateKey } from '@shared/domain/ui-state/AttachedNoteUiState'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptRulesetsCollection } from '@renderer/data/Collections/PromptRulesetsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
import { setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import { deletePrompt, renamePrompt } from '@renderer/data/Mutations/PromptMutations'
import { deletePromptRuleset, renamePromptRuleset } from '@renderer/data/Mutations/PromptRulesetMutations'
import { deletePromptCollection } from '@renderer/data/Mutations/LibraryMutations'
import { renamePromptCollection } from '@renderer/data/Mutations/PromptCollectionMutations'
import { deleteCategory } from '@renderer/data/Mutations/CategoryMutations'
import { submitAllPacedUpdateTransactionsAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import { getFinalizedEntries } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'

/**
 * Exercises production renderer commands before notes have visible controls.
 * These test controls should be REMOVED once the operations are available in the UI,
 * and the Playwright tests should exercise those UI controls instead.
 */
export const playwrightNoteControls = {
  ...notes,
  getAttachedNoteVisible,
  /** Reads raw renderer state so cleanup assertions cannot be masked by the default. */
  getAttachedNoteUiState: (libraryId: string, noteId: string) =>
    attachedNoteUiStateCollection.get(createAttachedNoteUiStateKey(libraryId, noteId)),
  loadCollection: loadPromptCollectionInitial,
  setOwnerLocation: setPromptLocation,
  deleteCollection: deletePromptCollection,
  renameCollection: renamePromptCollection,
  deleteCategory,
  flush: submitAllPacedUpdateTransactionsAndWait,
  /** Reads a note after optimistic or authoritative reconciliation. */
  getNote: (id: string) => notesCollection.get(id),
  /** Reads collection ordering without introducing a note UI. */
  getCollection: (id: string) => promptCollectionsCollection.get(id),
  /** Reads mixed final ordering through the shared selector before note rows are available. */
  getFinalizedEntries: (collectionId: string, folder: PromptStatusFolderId) =>
    getFinalizedEntries(promptCollectionsCollection.get(collectionId)!, folder, ({ kind, id }) => {
      if (kind === 'prompt') return promptsCollection.get(id)
      if (kind === 'ruleset') return promptRulesetsCollection.get(id)
      /** Only standalone notes have status metadata. */
      const note = notesCollection.get(id)
      return note?.kind === 'standalone' ? note : undefined
    }),
  /** Reads owner metadata to assert timestamp and relationship isolation. */
  getOwner: (kind: 'prompt' | 'ruleset', id: string) =>
    (kind === 'prompt' ? promptsCollection : promptRulesetsCollection).get(id),
  /** Deletes through existing renderer wrappers, including attached-note cleanup. */
  deleteOwner: (kind: 'prompt' | 'ruleset', collectionId: string, id: string) =>
    (kind === 'prompt' ? deletePrompt : deletePromptRuleset)(collectionId, id),
  renameOwner: (kind: 'prompt' | 'ruleset', id: string, title: string) =>
    (kind === 'prompt' ? renamePrompt : renamePromptRuleset)(id, title)
}
