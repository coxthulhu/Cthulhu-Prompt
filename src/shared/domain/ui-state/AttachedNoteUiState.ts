import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import type { DomainChange, DomainPlanner, DomainState, DomainTarget } from '@shared/domain/DomainChanges'
import { findNoteOwner } from '@shared/domain/note/Note'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'

/** User-specific visibility for one attachment; absence means hidden. */
export type AttachedNoteUiState = {
  /** Library owning the attachment. */
  libraryId: string
  /** Attached note whose visibility is remembered. */
  noteId: string
  /** Whether the attached-note editor should be shown. */
  visible: boolean
}

/** Builds the library-scoped identity used by SQLite and revision collections. */
export const createAttachedNoteUiStateKey = (libraryId: string, noteId: string): string =>
  `${libraryId}:${noteId}`

/** Parses the complete visibility command without accepting content changes. */
export const parseSetAttachedNoteVisibleCommand = (value: unknown): AttachedNoteUiState | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  /** Primitive fields checked at the IPC boundary. */
  const record = value as Record<string, unknown>
  return Object.keys(record).length === 3 && typeof record.libraryId === 'string' &&
    typeof record.noteId === 'string' && typeof record.visible === 'boolean'
    ? record as AttachedNoteUiState : null
}

/** Resolves the attachment's prompt or instruction set within the requested library. */
const isAttachedNoteInLibrary = (state: DomainState, libraryId: string, noteId: string): boolean => {
  if (state.get('note', noteId)?.kind !== 'attached') return false
  const attachment = findNoteOwner(state, noteId)
  const library = state.get('library', libraryId)
  if (!attachment || !library) return false
  return getLibraryCollectionEntries(library).some((entry) => {
    const collection = state.get('promptCollection', entry.id)
    return collection && getMarkdownContentIds(collection).includes(attachment.owner.id)
  })
}

/** Changes only user state after validating attachment and library ownership. */
export const planSetAttachedNoteVisible: DomainPlanner<AttachedNoteUiState> = (state, command) => {
  /** Preference identity remains independent of filenames and collection moves. */
  const id = createAttachedNoteUiStateKey(command.libraryId, command.noteId)
  /** Conflict snapshots reconcile both note kind and saved visibility. */
  const targets: DomainTarget[] = [
    { entityType: 'note', id: command.noteId },
    { entityType: 'attachedNoteUiState', id }
  ]
  if (!isAttachedNoteInLibrary(state, command.libraryId, command.noteId)) {
    return { status: 'conflict', reason: 'Attached note visibility conflict', targets }
  }
  return state.get('attachedNoteUiState', id)
    ? [{ type: 'update', entityType: 'attachedNoteUiState', id, recipe: (draft) => { draft.visible = command.visible } }]
    : [{ type: 'insert', entityType: 'attachedNoteUiState', id, data: command }]
}

/** Deletes a library-scoped visibility preference even if it was never loaded. */
export const deleteAttachedNoteUiState = (libraryId: string, noteId: string): DomainChange => ({
  type: 'delete', entityType: 'attachedNoteUiState', id: createAttachedNoteUiStateKey(libraryId, noteId)
})

/** Rechecks open-time cleanup candidates against the attachments present when the mutation runs. */
export const planPruneAttachedNoteUiStates: DomainPlanner<{ libraryId: string; noteIds: string[] }> =
  (state, { libraryId, noteIds }) => noteIds
    .filter((noteId) => !isAttachedNoteInLibrary(state, libraryId, noteId))
    .map((noteId) => deleteAttachedNoteUiState(libraryId, noteId))
