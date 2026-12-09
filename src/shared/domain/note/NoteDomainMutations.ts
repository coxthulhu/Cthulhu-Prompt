import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import type { DomainChange, DomainPlanner, DomainState, DomainTarget } from '@shared/domain/DomainChanges'
import { createAttachedNoteUiStateKey, deleteAttachedNoteUiState } from '@shared/domain/ui-state/AttachedNoteUiState'
import {
  getMarkdownContentIds,
  placeMarkdownContentInCategoryOrder,
  planCollectionEntryMove
} from '@shared/domain/markdown-content/MarkdownContent'
import {
  getContentStatusFolderEntryStatus, getPromptStatusFolderDefinition, isFinalPromptStatus, isPromptStatus, isPromptStatusFolderId,
  type PromptLocation, type PromptStatusFolderId
} from '@shared/domain/prompt/Prompt'
import { isPromptInstructionSetStatus, PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { removeCategoryOrderEntry } from '@shared/domain/prompt-collection/PromptCollection'
import { removeEntry } from '@shared/domain/OrderContainer'
import { resolveAvailablePromptFallbackTitle, resolvePromptTitleUpdate } from '@shared/domain/prompt/promptFallbackTitle'
import { parseIsoSecondTimestamp } from '@shared/utilities/isoTimestamp'
import { DEFAULT_NOTE_FALLBACK_TITLE, findNoteOwner, getStandaloneNoteIds, type StandaloneNote } from './Note'
import { parsePromptLocation } from '@shared/domain/prompt/PromptDomainMutations'

/** Renderer-generated identity and timestamp for a new empty attachment. */
export type CreateAttachedNoteCommand = {
  /** Owner entity collection. */
  ownerKind: 'prompt' | 'instructionSet'
  /** Prompt or instruction set receiving its single attachment. */
  ownerId: string
  /** New stable GUID. */
  noteId: string
  /** Time of creation and owner relationship change. */
  modifiedAt: string
}

/** Identity and timestamp shared by delete and detach commands. */
export type NoteCommand = {
  /** Note selected by the operation. */
  noteId: string
  /** Timestamp for changed metadata. */
  modifiedAt: string
}

/** Renderer-generated identity, timestamp, and manual placement for a new empty standalone note. */
export type CreateStandaloneNoteCommand = NoteCommand & {
  /** Collection receiving the note. */
  promptCollectionId: string
  /** Manually ordered workflow folder whose entry status the note takes. */
  statusFolderId: PromptStatusFolderId
  /** Destination category, or null for Uncategorized. */
  categoryId: string | null
  /** Entry the note follows, or null for the start of its category. */
  previousEntryId: string | null
}

/** Replacement text, with an optional standalone title change. */
export type UpdateNoteCommand = NoteCommand & {
  /** Complete Markdown body. */
  noteText: string
  /** Omitted for text-only edits and required to remain absent on attachments. */
  title?: string
}

/** Complete standalone destination, including category and manual predecessor. */
export type SetNoteLocationCommand = NoteCommand & {
  /** Claimed source used to reject stale ownership. */
  sourcePromptCollectionId: string
  /** Destination constrained to the source collection's workflow. */
  location: PromptLocation
}

/** Checks the exact primitive fields common to note commands. */
const commandRecord = (value: unknown, fields: string[]): Record<string, unknown> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  /** Raw fields checked before crossing the IPC boundary. */
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== fields.length || fields.some((field) => !(field in record)) ||
    typeof record.noteId !== 'string' || parseIsoSecondTimestamp(record.modifiedAt) === null) return null
  return record
}

/** Parses the exact new-attachment request. */
export const parseCreateAttachedNoteCommand = (value: unknown): CreateAttachedNoteCommand | null => {
  /** Validated command field set. */
  const record = commandRecord(value, ['ownerKind', 'ownerId', 'noteId', 'modifiedAt'])
  return record && (record.ownerKind === 'prompt' || record.ownerKind === 'instructionSet') && typeof record.ownerId === 'string'
    ? record as CreateAttachedNoteCommand : null
}

/** Parses the exact new-standalone-note request. */
export const parseCreateStandaloneNoteCommand = (value: unknown): CreateStandaloneNoteCommand | null => {
  /** Validated command field set. */
  const record = commandRecord(value, ['noteId', 'modifiedAt', 'promptCollectionId', 'statusFolderId', 'categoryId', 'previousEntryId'])
  return record && typeof record.promptCollectionId === 'string' && isPromptStatusFolderId(record.statusFolderId) &&
    (record.categoryId === null || typeof record.categoryId === 'string') &&
    (record.previousEntryId === null || typeof record.previousEntryId === 'string')
    ? record as CreateStandaloneNoteCommand : null
}

/** Parses the exact detach/delete request. */
export const parseNoteCommand = (value: unknown): NoteCommand | null =>
  commandRecord(value, ['noteId', 'modifiedAt']) as NoteCommand | null

/** Parses note edits without accepting placement or owner metadata. */
export const parseUpdateNoteCommand = (value: unknown): UpdateNoteCommand | null => {
  /** Title is an explicitly optional edit, not a required redundant attachment field. */
  const hasTitle = !!value && typeof value === 'object' && 'title' in value
  /** Validated set-style edit fields. */
  const record = commandRecord(value, ['noteId', 'modifiedAt', 'noteText', ...(hasTitle ? ['title'] : [])])
  return record && typeof record.noteText === 'string' && (!hasTitle || typeof record.title === 'string')
    ? record as UpdateNoteCommand : null
}

/** Parses standalone movement with exact nested placement fields. */
export const parseSetNoteLocationCommand = (value: unknown): SetNoteLocationCommand | null => {
  /** Top-level fields validated before inspecting placement. */
  const record = commandRecord(value, ['noteId', 'modifiedAt', 'sourcePromptCollectionId', 'location'])
  // Nested location uses the same placement contract as prompts and instruction sets.
  if (!record || typeof record.sourcePromptCollectionId !== 'string' || !parsePromptLocation(record.location)) return null
  return record as SetNoteLocationCommand
}

/** Finds the collection owning a standalone note or an attachment's owner. */
const findCollection = (state: DomainState, noteId: string) => {
  /** Attached owner, when the note has not been detached. */
  const attachment = findNoteOwner(state, noteId)
  return state.getAll('promptCollection').find((collection) => attachment
    ? getMarkdownContentIds(collection).includes(attachment.owner.id)
    : getStandaloneNoteIds(collection).includes(noteId))
}

/** Resolves the library key for attachment-state cleanup during detach or deletion. */
const clearAttachedNoteUiState = (state: DomainState, collectionId: string, noteId: string): DomainChange => {
  /** Every loaded collection belongs to one loaded library. */
  const library = state.getAll('library').find((candidate) =>
    getLibraryCollectionEntries(candidate).some((entry) => entry.id === collectionId))!
  return deleteAttachedNoteUiState(library.id, noteId)
}

/** Finds sibling standalone titles in one physical status folder. */
const siblingNotes = (state: DomainState, collectionId: string, status: StandaloneNote['status']): StandaloneNote[] => {
  /** Collection whose notes share the fallback-title namespace. */
  const collection = state.get('promptCollection', collectionId)!
  return getStandaloneNoteIds(collection).flatMap((id) => {
    /** Only standalone notes in the same physical folder compete for fallback titles. */
    const note = state.get('note', id)
    return note?.kind === 'standalone' && getPromptStatusFolderDefinition(note.status).id === getPromptStatusFolderDefinition(status).id ? [note] : []
  })
}

/** Creates a visible empty note and the owner's relationship atomically, including finalized owners. */
export const planCreateAttachedNote: DomainPlanner<CreateAttachedNoteCommand> = (state, command) => {
  /** Entity type selected by the validated owner kind. */
  const entityType = command.ownerKind === 'prompt' ? 'prompt' : 'promptInstructionSet'
  /** Owner must exist and have no current attachment. */
  const owner = state.get(entityType, command.ownerId)
  /** Required targets reconcile stale creation attempts. */
  const targets: DomainTarget[] = [{ entityType, id: command.ownerId }, { entityType: 'note', id: command.noteId }]
  if (!owner || owner.attachedNoteId || state.get('note', command.noteId)) return { status: 'conflict', reason: 'Note attachment conflict', targets }
  /** Resolve the preference's library from the owner's authoritative membership. */
  const collection = state.getAll('promptCollection').find((candidate) =>
    getMarkdownContentIds(candidate, command.ownerKind).includes(owner.id))
  const library = collection && state.getAll('library').find((candidate) =>
    getLibraryCollectionEntries(candidate).some((entry) => entry.id === collection.id))
  if (!library) return { status: 'conflict', reason: 'Note attachment library missing', targets }
  const id = createAttachedNoteUiStateKey(library.id, command.noteId)
  targets.push({ entityType: 'attachedNoteUiState', id })
  if (state.get('attachedNoteUiState', id)) return { status: 'conflict', reason: 'Note attachment visibility already exists', targets }
  return [
    { type: 'update', entityType, id: owner.id, recipe: (draft) => {
      draft.attachedNoteId = command.noteId
      draft.modifiedAt = command.modifiedAt
    } } as DomainChange,
    { type: 'insert', entityType: 'note', id: command.noteId, data: {
      id: command.noteId, kind: 'attached', noteText: '', modifiedAt: command.modifiedAt
    } },
    { type: 'insert', entityType: 'attachedNoteUiState', id,
      data: { libraryId: library.id, noteId: command.noteId, visible: true } }
  ]
}

/** Inserts an empty standalone note at a manual placement, taking the folder's entry status. */
export const planCreateStandaloneNote: DomainPlanner<CreateStandaloneNoteCommand> = (state, command) => {
  /** Collection whose ordered folder receives the note. */
  const collection = state.get('promptCollection', command.promptCollectionId)
  /** Final folders order by timestamp and reject manual placement. */
  const layout = collection?.statusFolders[command.statusFolderId]
  /** Required targets reconcile stale creation attempts. */
  const targets: DomainTarget[] = [{ entityType: 'promptCollection', id: command.promptCollectionId }, { entityType: 'note', id: command.noteId }]
  if (!collection || layout?.ordering !== 'category' || state.get('note', command.noteId)) return { status: 'conflict', reason: 'Note creation conflict', targets }
  try {
    /** Throws for folders the collection's workflow does not use, such as an instruction set Backlog. */
    const status = getContentStatusFolderEntryStatus(collection.kind, command.statusFolderId)
    /** Empty note whose fallback title avoids its folder siblings. */
    const note: StandaloneNote = {
      id: command.noteId, kind: 'standalone', noteText: '', modifiedAt: command.modifiedAt, title: '',
      fallbackTitle: resolveAvailablePromptFallbackTitle(siblingNotes(state, collection.id, status), command.noteId, DEFAULT_NOTE_FALLBACK_TITLE),
      createdAt: command.modifiedAt, status
    }
    /** Category order and category metadata for the requested placement. */
    const placement = placeMarkdownContentInCategoryOrder(layout.categoryOrder, note, { kind: 'note', id: note.id }, command.categoryId, command.previousEntryId)
    return [
      { type: 'update', entityType: 'promptCollection', id: collection.id, recipe: (draft) => {
        /** Ordered draft layout guaranteed by the folder check above. */
        const draftLayout = draft.statusFolders[command.statusFolderId]
        if (draftLayout.ordering === 'category') draftLayout.categoryOrder = placement.categoryOrder
      } },
      { type: 'insert', entityType: 'note', id: note.id, data: placement.content }
    ]
  } catch {
    return { status: 'conflict', reason: 'Note creation conflict', targets }
  }
}

/** Edits only the note, preserving owner timestamps and standalone ordering metadata. */
export const planUpdateNote: DomainPlanner<UpdateNoteCommand> = (state, command) => {
  /** Existing authoritative note. */
  const note = state.get('note', command.noteId)
  /** Stable target reconciled after an invalid edit. */
  const targets: DomainTarget[] = [{ entityType: 'note', id: command.noteId }]
  if (!note || (note.kind === 'attached' && command.title !== undefined)) return { status: 'conflict', reason: 'Note edit conflict', targets }
  /** Standalone title changes reuse the prompt fallback-title rules. */
  const title = note.kind === 'standalone' && command.title !== undefined
    ? resolvePromptTitleUpdate({ prompts: siblingNotes(state, findCollection(state, note.id)!.id, note.status), promptId: note.id,
        currentTitle: note.title, currentFallbackTitle: note.fallbackTitle, nextTitle: command.title, defaultFallbackTitle: DEFAULT_NOTE_FALLBACK_TITLE })
    : undefined
  return [{ type: 'update', entityType: 'note', id: note.id, recipe: (draft) => {
    draft.noteText = command.noteText
    draft.modifiedAt = command.modifiedAt
    if (title) Object.assign(draft, title)
  } }]
}

/** Removes the owner relationship and records its modified time. */
const clearAttachment = (attachment: NonNullable<ReturnType<typeof findNoteOwner>>, modifiedAt: string): DomainChange => ({
  type: 'update', entityType: attachment.entityType, id: attachment.owner.id,
  recipe: (draft) => { delete draft.attachedNoteId; draft.modifiedAt = modifiedAt }
} as DomainChange)

/** Detaches once, retaining identity/text and inserting immediately after the active owner. */
export const planDetachNote: DomainPlanner<NoteCommand> = (state, command) => {
  /** Current note and its referencing owner. */
  const note = state.get('note', command.noteId)
  /** Relationship is authoritative even when filenames have changed. */
  const attachment = findNoteOwner(state, command.noteId)
  /** Containing collection supplies workflow and ordering rules. */
  const collection = findCollection(state, command.noteId)
  /** Conflict targets restore the relevant owner and collection together. */
  const targets: DomainTarget[] = [{ entityType: 'note', id: command.noteId },
    ...(attachment ? [{ entityType: attachment.entityType, id: attachment.owner.id }] : []),
    ...(collection ? [{ entityType: 'promptCollection' as const, id: collection.id }] : [])]
  if (note?.kind !== 'attached' || !attachment || !collection) return { status: 'conflict', reason: 'Note detachment conflict', targets }
  /** Instruction sets written without an explicit status belong to Active. */
  const status = attachment.owner.status ?? PromptInstructionSetStatus.Active
  if (isFinalPromptStatus(status)) return { status: 'conflict', reason: 'Cannot detach a finalized owner note', targets }
  /** Ordered folder in which the owner currently appears. */
  const folder = getPromptStatusFolderDefinition(status)
  /** Standalone metadata begins at detachment rather than attachment creation. */
  const standalone: StandaloneNote = {
    id: note.id, kind: 'standalone', noteText: note.noteText, modifiedAt: command.modifiedAt,
    title: '', fallbackTitle: resolveAvailablePromptFallbackTitle(siblingNotes(state, collection.id, status), note.id, DEFAULT_NOTE_FALLBACK_TITLE),
    createdAt: command.modifiedAt, status,
    ...(attachment.owner.category ? { category: attachment.owner.category } : {})
  }
  return [clearAttachment(attachment, command.modifiedAt),
    clearAttachedNoteUiState(state, collection.id, note.id),
    { type: 'update', entityType: 'note', id: note.id, recipe: (draft) => { Object.assign(draft, standalone) } },
    { type: 'update', entityType: 'promptCollection', id: collection.id, recipe: (draft) => {
      /** Ordered layout guaranteed by the final-status guard. */
      const layout = draft.statusFolders[folder.id]
      if (layout.ordering === 'category') layout.categoryOrder = placeMarkdownContentInCategoryOrder(
        layout.categoryOrder, standalone, { kind: 'note', id: note.id }, standalone.category ?? null, attachment.owner.id).categoryOrder
    } }
  ]
}

/** Deletes either note form, clearing only the relevant relationship or ordered reference. */
export const planDeleteNote: DomainPlanner<NoteCommand> = (state, command) => {
  /** Note whose ownership determines the accompanying update. */
  const note = state.get('note', command.noteId)
  /** Containing collection, including attachment-derived ownership. */
  const collection = findCollection(state, command.noteId)
  if (!note || !collection) return { status: 'conflict', reason: 'Note deletion conflict', targets: [{ entityType: 'note', id: command.noteId }] }
  /** Atomic relationship/order cleanup followed by file removal. */
  const changes: DomainChange[] = note.kind === 'attached'
    ? [clearAttachment(findNoteOwner(state, note.id)!, command.modifiedAt), clearAttachedNoteUiState(state, collection.id, note.id)]
    : [{ type: 'update', entityType: 'promptCollection', id: collection.id, recipe: (draft) => {
        for (const layout of Object.values(draft.statusFolders)) {
          if (layout.ordering === 'category') layout.categoryOrder = removeCategoryOrderEntry(layout.categoryOrder, { kind: 'note', id: note.id })
          else layout.entries = removeEntry(layout.entries, 'note', note.id)
        }
      } }]
  changes.push({ type: 'delete', entityType: 'note', id: note.id })
  return changes
}

/** Moves/reorders standalone notes while enforcing collection-kind and workflow boundaries. */
export const planSetNoteLocation: DomainPlanner<SetNoteLocationCommand> = (state, command) => {
  /** Standalone note selected by the command. */
  const note = state.get('note', command.noteId)
  /** Actual ownership takes precedence over the renderer's claimed source. */
  const source = findCollection(state, command.noteId)
  /** Destination collection and complete requested placement. */
  const destination = state.get('promptCollection', command.location.promptCollectionId)
  /** Shared destination fields. */
  const location = command.location
  /** Distinct collection targets used for placement conflicts. */
  const targets: DomainTarget[] = [{ entityType: 'note', id: command.noteId },
    ...[...new Set([source?.id ?? command.sourcePromptCollectionId, location.promptCollectionId])].map((id) => ({ entityType: 'promptCollection' as const, id }))]
  if (note?.kind !== 'standalone' || !source || !destination || source.id !== command.sourcePromptCollectionId || source.kind !== destination.kind ||
    !(source.kind === 'prompt' ? isPromptStatus(location.status) : isPromptInstructionSetStatus(location.status))) {
    return { status: 'conflict', reason: 'Note location ownership conflict', targets }
  }
  /** Physical source and destination folders control manual versus automatic ordering. */
  const sourceFolder = getPromptStatusFolderDefinition(note.status)
  /** Destination workflow definition. */
  const targetFolder = getPromptStatusFolderDefinition(location.status)
  try {
    /** Shared prompt and note ordering skips collection writes when the note does not move. */
    const changes: DomainChange[] = planCollectionEntryMove({
      source,
      sourceStatusFolderId: sourceFolder.id,
      destination,
      destinationStatusFolderId: targetFolder.id,
      entry: { kind: 'note', id: note.id },
      content: note,
      categoryId: location.categoryId,
      previousEntryId: location.previousEntryId
    })
    changes.push({ type: 'update', entityType: 'note', id: note.id, recipe: (draft) => {
      if (draft.kind !== 'standalone') return
      if (note.status !== location.status) draft.modifiedAt = command.modifiedAt
      draft.status = location.status
      if (location.categoryId === null) delete draft.category
      else draft.category = location.categoryId
      if (targetFolder.isFinal) draft.finalizedAt = note.status === location.status && note.finalizedAt ? note.finalizedAt : command.modifiedAt
      else delete draft.finalizedAt
      if (source.id !== destination.id && !note.title.trim()) draft.fallbackTitle = resolveAvailablePromptFallbackTitle(
        siblingNotes(state, destination.id, location.status), note.id, note.fallbackTitle)
    } })
    return changes
  } catch {
    return { status: 'conflict', reason: 'Note placement conflict', targets }
  }
}
