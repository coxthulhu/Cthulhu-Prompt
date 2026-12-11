import { attachedNoteUiStateCollection } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { clearNoteMeasurements, deleteNoteClientStates } from '@renderer/data/UiState/client-state/NoteClientState'
import { revisionCollections } from '@renderer/data/Collections/DomainCollections'
import { discardPacedUpdates } from './RevisionMutationTransactionRegistry'
import { getSelectedLibraryId } from '@renderer/app/librarySelection.svelte.ts'
import { upsertSystemSettingsClientState } from '@renderer/data/UiState/client-state/SystemSettingsClientStateMutations.svelte.ts'
import { deletePromptCollectionClientStates, upsertPromptCollectionClientStates } from '@renderer/data/UiState/client-state/PromptCollectionClientState'
import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import type { AuthoritativeSnapshot, CommittedSnapshots } from '@shared/ipc/AuthoritativeSnapshot'
import type { RendererDomainEntityType } from '@shared/domain/DomainChanges'
import { createPromptFull, isPromptFull } from '@shared/domain/prompt/Prompt'
import { createPromptWorkflowFull, isPromptWorkflowFull } from '@shared/domain/prompt-workflow/PromptWorkflow'
import { categoryCollection } from '@renderer/data/Collections/CategoryCollection'
import { promptClientState } from '@renderer/data/UiState/client-state/PromptClientState'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { promptWorkflowClientState } from '@renderer/data/UiState/client-state/PromptWorkflowClientState'
import { promptWorkflowsCollection } from '@renderer/data/Collections/PromptWorkflowsCollection'
import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { libraryUiStateCollection, libraryTabCollection, closedCollectionState, windowUiStateCollection } from '@renderer/data/Collections/LibraryUiStateCollection'
import { clearPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'

/** Returns the renderer collection owning one registered entity's authoritative revision. */
export const getRendererRevisionCollection = (entityType: RendererDomainEntityType) => revisionCollections[entityType]

/** Reconciles one authoritative snapshot into its registered renderer revision state. */
const reconcileRendererAuthoritativeSnapshot = (
  snapshot: AuthoritativeSnapshot, external: boolean
): void => {
  /** Reject duplicates before touching local drafts, edit markers or cached measurements. */
  const collection = getRendererRevisionCollection(snapshot.entityType)
  /** Equal revisions may only upgrade a summary to full text. */
  const known = collection.utils.getAuthoritativeRevision(snapshot.id)
  if (snapshot.revision < known) return
  if (snapshot.revision === known && ('deleted' in snapshot || !(
    (snapshot.entityType === 'prompt' && promptsCollection.get(snapshot.id)?.loadingState === 'summary') ||
    (snapshot.entityType === 'promptWorkflow' && promptWorkflowsCollection.get(snapshot.id)?.loadingState === 'summary')
  ))) return
  if (external) discardPacedUpdates(collection.id, snapshot.id)
  if ('deleted' in snapshot) {
    collection.utils.deleteAuthoritative(snapshot.id, snapshot.revision)
    if (snapshot.entityType === 'promptCollection' && promptCollectionClientStateCollection.has(snapshot.id)) {
      deletePromptCollectionClientStates([snapshot.id])
    }
    if (snapshot.entityType === 'note') deleteNoteClientStates([snapshot.id])
    // Side effect: shared client-state deletes also clear the content's measured editor heights.
    if (snapshot.entityType === 'prompt') promptClientState.deleteClientStates([snapshot.id])
    if (snapshot.entityType === 'promptWorkflow') {
      promptWorkflowClientState.deleteClientStates([snapshot.id])
    }
    return
  }

  switch (snapshot.entityType) {
    case 'attachedNoteUiState':
      attachedNoteUiStateCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'note':
      if (notesCollection.get(snapshot.id)?.noteText !== snapshot.data.noteText) {
        clearNoteMeasurements(snapshot.id)
        clearPromptEditorMeasuredHeight(snapshot.id)
      }
      notesCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'systemSettings':
      systemSettingsCollection.utils.upsertAuthoritative(snapshot)
      if (external) upsertSystemSettingsClientState(snapshot.data)
      return
    case 'library':
      libraryCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'promptCollection':
      promptCollectionsCollection.utils.upsertAuthoritative(snapshot)
      if (external) upsertPromptCollectionClientStates([snapshot.id])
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
    case 'promptWorkflow': {
      /** Current renderer workflow inspected before authoritative text reconciliation. */
      const currentWorkflow = promptWorkflowsCollection.get(snapshot.id)
      if (
        !currentWorkflow ||
        !isPromptWorkflowFull(currentWorkflow) ||
        currentWorkflow.workflowText !== snapshot.data.workflowText
      ) {
        clearPromptEditorMeasuredHeight(snapshot.id)
      }
      /** Full workflow snapshot normalized for the renderer collection and client state. */
      const promptWorkflowSnapshot = {
        ...snapshot,
        data: createPromptWorkflowFull(snapshot.data)
      }
      promptWorkflowsCollection.utils.upsertAuthoritative(promptWorkflowSnapshot)
      promptWorkflowClientState.upsertClientStates([snapshot])
      return
    }
    case 'userPersistence':
      userPersistenceCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'windowUiState':
      windowUiStateCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'libraryTab':
      libraryTabCollection.utils.upsertAuthoritative(snapshot)
      return
    case 'closedCollection':
      closedCollectionState.utils.upsertAuthoritative(snapshot)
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
  for (const snapshot of snapshots) reconcileRendererAuthoritativeSnapshot(snapshot, false)
}

/** Only the open library's content and application-wide records can be pushed into this renderer. */
export const receiveCommittedSnapshots = ({ snapshots, libraryId }: CommittedSnapshots): void => {
  for (const snapshot of snapshots) {
    if (snapshot.entityType === 'windowUiState' || snapshot.entityType === 'libraryUiState' || snapshot.entityType === 'libraryTab') continue
    if (snapshot.entityType !== 'systemSettings' && snapshot.entityType !== 'userPersistence' &&
      (!libraryId || libraryId !== getSelectedLibraryId())) continue
    reconcileRendererAuthoritativeSnapshot(snapshot, true)
  }
}
