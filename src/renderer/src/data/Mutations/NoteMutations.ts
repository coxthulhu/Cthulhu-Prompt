import { planSetAttachedNoteVisible } from '@shared/domain/ui-state/AttachedNoteUiState'
import { noteClientStateCollection } from '@renderer/data/Collections/NoteClientStateCollection'
import { notesCollection } from '@renderer/data/Collections/NotesCollection'
import { submitPacedUpdateTransactionAndWait } from '@renderer/data/IpcFramework/RevisionCollections'
import { compactGuid } from '@shared/utilities/compactGuid'
import { getCurrentIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import type { PromptLocation, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import {
  planCreateAttachedNote, planCreateStandaloneNote, planUpdateNote, planDeleteNote, planDetachNote, planSetNoteLocation,
  type UpdateNoteCommand
} from '@shared/domain/note/NoteDomainMutations'
import {
  runImmediateRendererDomainMutation, mutatePacedRendererDomainMutation, type ImmediateRendererDomainMutationOptions
} from '@renderer/data/IpcFramework/RendererDomainMutation'

/** Optimistic collection helpers supplied to renderer-only mutation callbacks. */
type RendererMutationCollections =
  Parameters<NonNullable<ImmediateRendererDomainMutationOptions<unknown>['renderer']['mutate']>>[0]['collections']

/** Sets one attachment's user-specific visibility without editing its Markdown. */
export const setAttachedNoteVisible = async (libraryId: string, noteId: string, visible: boolean): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { libraryId, noteId, visible }, plan: planSetAttachedNoteVisible },
    ipc: { channel: 'set-attached-note-visible' }, renderer: {}
  })
}

/** Creates and reveals one empty attachment in a single optimistic transaction. */
export const createAttachedNote = async (
  ownerKind: 'prompt' | 'instructionSet',
  ownerId: string,
  noteId = compactGuid(crypto.randomUUID())
): Promise<string> => {
  /** Identity is generated before optimistic planning and retained through IPC. */
  await runImmediateRendererDomainMutation({
    mutation: { command: { ownerKind, ownerId, noteId, modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planCreateAttachedNote },
    ipc: { channel: 'create-attached-note' }, renderer: {}
  })
  return noteId
}

/** Creates one empty standalone note after previousEntryId in an ordered folder and category of a collection. */
export const createStandaloneNote = async (
  promptCollectionId: string,
  statusFolderId: PromptStatusFolderId,
  categoryId: string | null,
  previousEntryId: string | null,
  noteId: string
): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: {
      command: { noteId, modifiedAt: getCurrentIsoSecondTimestamp(), promptCollectionId, statusFolderId, categoryId, previousEntryId },
      plan: planCreateStandaloneNote
    },
    ipc: { channel: 'create-standalone-note' }, renderer: {}
  })
}

/** Persists a complete note edit; title is supplied only for standalone title changes. */
export const updateNote = async (noteId: string, noteText: string, title?: string): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { noteId, noteText, ...(title !== undefined ? { title } : {}), modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planUpdateNote },
    ipc: { channel: 'update-note' }, renderer: {}
  })
}

/** Latches the note's session edit marker inside an optimistic transaction. */
const markNoteEdited = (collections: RendererMutationCollections, noteId: string): void => {
  if (noteClientStateCollection.has(noteId)) {
    collections.noteClientState.update(noteId, (state) => { state.isEdited = true })
  } else {
    collections.noteClientState.insert({ id: noteId, isEdited: true })
  }
}

/** Debounces replacement note edits through the existing globally ordered autosave queue. */
export const mutatePacedNoteUpdate = (edit: Omit<UpdateNoteCommand, 'modifiedAt'>, debounceMs: number): void => {
  mutatePacedRendererDomainMutation({
    mutation: { command: { ...edit, modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planUpdateNote },
    ipc: { channel: 'update-note' },
    renderer: { mutate: ({ collections }) => markNoteEdited(collections, edit.noteId) },
    pacing: { target: { entityType: 'note', id: edit.noteId }, debounceMs }
  })
}

/** Flushes note text before library changes and application shutdown. */
export const flushNoteAutosaves = async (): Promise<void> => {
  await Promise.allSettled(noteClientStateCollection.toArray.map((state) =>
    submitPacedUpdateTransactionAndWait(notesCollection.id, state.id)))
}

/** Deletes either note form, including its owner reference when attached. */
export const deleteNote = async (noteId: string): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { noteId, modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planDeleteNote },
    ipc: { channel: 'delete-note' }, renderer: {}
  })
}

/** Converts an attachment into a standalone entry immediately after its owner. */
export const detachNote = async (noteId: string): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { noteId, modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planDetachNote },
    ipc: { channel: 'detach-note' }, renderer: {}
  })
}

/** Changes a standalone note's collection, category, status, or predecessor, marking it edited like a moved task. */
export const setNoteLocation = async (sourcePromptCollectionId: string, noteId: string, location: PromptLocation): Promise<void> => {
  await runImmediateRendererDomainMutation({
    mutation: { command: { sourcePromptCollectionId, noteId, location, modifiedAt: getCurrentIsoSecondTimestamp() }, plan: planSetNoteLocation },
    ipc: { channel: 'set-note-location' }, renderer: { mutate: ({ collections }) => markNoteEdited(collections, noteId) }
  })
}
