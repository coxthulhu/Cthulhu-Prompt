import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { deleteNoteClientStates } from '@renderer/data/UiState/client-state/NoteClientState'
import type { AuthoritativeSnapshot } from '@shared/ipc/AuthoritativeSnapshot'
import type { DomainEntityType } from '@shared/domain/DomainChanges'
import { createPromptFull, isPromptFull } from '@shared/domain/prompt/Prompt'
import { createPromptInstructionSetFull, isPromptInstructionSetFull } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { promptClientState } from '@renderer/data/UiState/client-state/PromptClientState'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptInstructionSetClientState } from '@renderer/data/UiState/client-state/PromptInstructionSetClientState'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { libraryUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { clearPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Returns the renderer collection owning one registered entity's authoritative revision. */
export const getRendererRevisionCollection = (entityType: DomainEntityType) => {
  switch (entityType) {
    case 'attachedNoteUiState':
      return attachedNoteUiStateCollection
    case 'note':
      return notesCollection
    case 'systemSettings':
      return systemSettingsCollection
    case 'library':
      return libraryCollection
    case 'promptCollection':
      return promptCollectionsCollection
    case 'category':
      return categoryCollection
    case 'prompt':
      return promptsCollection
    case 'promptInstructionSet':
      return promptInstructionSetsCollection
    case 'userPersistence':
      return userPersistenceCollection
    case 'libraryUiState':
      return libraryUiStateCollection
  }
}

/** Reconciles one authoritative snapshot into its registered renderer revision state. */
const reconcileRendererAuthoritativeSnapshot = (
  snapshot: AuthoritativeSnapshot
): void => {
  if ('deleted' in snapshot) {
    getRendererRevisionCollection(snapshot.entityType).utils.deleteAuthoritative(snapshot.id)
    if (snapshot.entityType === 'note') deleteNoteClientStates([snapshot.id])
    // Side effect: shared client-state deletes also clear the content's measured editor heights.
    if (snapshot.entityType === 'prompt') promptClientState.deleteClientStates([snapshot.id])
    if (snapshot.entityType === 'promptInstructionSet') {
      promptInstructionSetClientState.deleteClientStates([snapshot.id])
    }
    return
  }

  switch (snapshot.entityType) {
    case 'attachedNoteUiState':
      attachedNoteUiStateCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'note':
      notesCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'systemSettings':
      systemSettingsCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'library':
      libraryCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'promptCollection':
      promptCollectionsCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'category':
      categoryCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'prompt': {
      /** Current renderer prompt inspected before authoritative text reconciliation. */
      const currentPrompt = promptsCollection.get(snapshot.id)
      if (
        !currentPrompt ||
        !isPromptFull(currentPrompt) ||
        currentPrompt.promptText !== snapshot.data.promptText
      ) {
        clearPromptEditorMeasuredHeight(snapshot.id)
      }
      /** Full prompt snapshot normalized for the renderer collection and client state. */
      const promptSnapshot = { ...snapshot, data: createPromptFull(snapshot.data) }
      promptsCollection.utils.upsertAuthoritative(promptSnapshot)
      promptClientState.upsertClientStates([snapshot])
      return
    }
    case 'promptInstructionSet': {
      /** Current renderer instruction set inspected before authoritative text reconciliation. */
      const currentInstructionSet = promptInstructionSetsCollection.get(snapshot.id)
      if (
        !currentInstructionSet ||
        !isPromptInstructionSetFull(currentInstructionSet) ||
        currentInstructionSet.instructionSetText !== snapshot.data.instructionSetText
      ) {
        clearPromptEditorMeasuredHeight(snapshot.id)
      }
      /** Full instruction set snapshot normalized for the renderer collection and client state. */
      const promptInstructionSetSnapshot = {
        ...snapshot,
        data: createPromptInstructionSetFull(snapshot.data)
      }
      promptInstructionSetsCollection.utils.upsertAuthoritative(promptInstructionSetSnapshot)
      promptInstructionSetClientState.upsertClientStates([snapshot])
      return
    }
    case 'userPersistence':
      userPersistenceCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'libraryUiState':
      libraryUiStateCollection.utils.upsertAuthoritative(snapshot)
      return
  }
}

/** Reconciles an ordered authoritative snapshot response into renderer revision state. */
export const reconcileRendererAuthoritativeSnapshots = (
  snapshots: readonly AuthoritativeSnapshot[]
): void => {
  /** Next authoritative snapshot reconciled in response order. */
  for (const snapshot of snapshots) reconcileRendererAuthoritativeSnapshot(snapshot)
}
