import { prepareLibraryTabSession } from './LibraryTabSession'
import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { loadAttachedNoteUiStates } from '../Queries/AttachedNoteUiStateQuery'
import { listSavedAttachedNoteIds } from '../Persistence/sqlite/UiStateSqlitePersistence'
import { withMainDomainMutation, type MainDomainCommit } from '../Mutations/DomainMutation'
import { planRepairOpenedLibrary } from '@shared/domain/library/LibraryDomainMutations'
import { getLibrarySessionSnapshots } from '../Data/UiStateData'
import { getCollectionNoteIds } from '@shared/domain/note/Note'
import { isFinalPromptStatus } from '@shared/domain/prompt/Prompt'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptCollectionCategoryIds } from '@shared/domain/prompt-collection/PromptCollection'
import type { Library, LoadLibraryByPathResult } from '@shared/domain/library/Library'
import { isAttachedLibrary, attachLibrary, contentKinds, detachLibrary, needsLibraryOrderRepair, readLibraryContent } from '../Persistence/sqlite/LibraryDatabase'
import { data } from '../Data/Data'
import {
  buildNoteSnapshot,
  buildCategorySnapshot,
  buildPromptCollectionSnapshot,
  buildPromptWorkflowSnapshot,
  buildLibrarySnapshot,
  getLoadedCategoryEntries,
  getLoadedPromptEntries,
  getLoadedPromptWorkflowEntries
} from '../Data/DataSnapshotHelpers'

type LibraryLoadPayload = Omit<
  Extract<LoadLibraryByPathResult, { success: true }>,
  'success'
>

const buildLibraryLoadPayloadFromData = async (
  library: Library, repairOrder: boolean, commit: MainDomainCommit, windowId: string, firstLoad: boolean
): Promise<LibraryLoadPayload> => {
  const libraryId = library.id
  const promptCollections: LibraryLoadPayload['promptCollections'] = []
  const categories: LibraryLoadPayload['categories'] = []
  const prompts: LibraryLoadPayload['prompts'] = []
  /** Full note records are available before any editor mounts. */
  const notes: LibraryLoadPayload['notes'] = []
  const promptWorkflows: LibraryLoadPayload['promptWorkflows'] = []
  /** Every collection ID traversed while building the library payload, in project order. */
  const loadedPromptCollectionIds = getLibraryCollectionEntries(library).map((entry) => entry.id)

  for (const promptCollectionId of loadedPromptCollectionIds) {
    const promptCollectionEntry = data.promptCollection.committedStore.getEntry(promptCollectionId)

    if (!promptCollectionEntry) {
      continue
    }

    const promptCollectionSnapshot = buildPromptCollectionSnapshot(promptCollectionEntry)
    promptCollections.push(promptCollectionSnapshot)
    for (const noteId of getCollectionNoteIds({
      get: (type, id) => data[type].committedStore.getEntry(id)?.committed as never,
      getAll: (type) => data[type].committedStore.getAllEntries().map((entry) => entry.committed) as never
    }, promptCollectionSnapshot.data)) {
      /** Note is independently revisioned even while attached. */
      const note = data.note.committedStore.getEntry(noteId)
      if (note) notes.push(buildNoteSnapshot(note))
    }

    for (const categoryEntry of getLoadedCategoryEntries(
      getPromptCollectionCategoryIds(promptCollectionSnapshot.data)
    )) {
      categories.push(buildCategorySnapshot(categoryEntry))
    }

    if (promptCollectionSnapshot.data.kind === 'workflow') {
      /** Workflow IDs in their category-view order. */
      const workflowIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'workflow')
      for (const workflowEntry of getLoadedPromptWorkflowEntries(workflowIds)) {
        promptWorkflows.push(buildPromptWorkflowSnapshot(workflowEntry))
      }
      continue
    }

    const promptIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'prompt')
    const loadedPromptEntries = getLoadedPromptEntries(promptIds)

    for (const promptEntry of loadedPromptEntries) {
      prompts.push({
        id: promptEntry.committed.id,
        revision: promptEntry.revision,
        data: {
          id: promptEntry.committed.id,
          ...(promptEntry.committed.attachedNoteId ? { attachedNoteId: promptEntry.committed.attachedNoteId } : {}),
          title: promptEntry.committed.title,
          fallbackTitle: promptEntry.committed.fallbackTitle,
          modifiedAt: promptEntry.committed.modifiedAt,
          ...(promptEntry.committed.category !== undefined
            ? { category: promptEntry.committed.category }
            : {}),
          ...(promptEntry.committed.workflows !== undefined
            ? { workflows: promptEntry.committed.workflows }
            : {}),
          status: promptEntry.committed.status,
          ...(isFinalPromptStatus(promptEntry.committed.status) &&
          promptEntry.committed.finalizedAt
            ? {
                finalizedAt: promptEntry.committed.finalizedAt
              }
            : {})
        }
      })
    }
  }

  /** Only the requesting window's private records are included. */
  const session = prepareLibraryTabSession(libraryId, windowId, promptCollections.map((entry) => entry.data),
    notes.map((note) => note.id), firstLoad)

  /** Live attachment identities prune preferences left by external deletes or detachments. */
  const attachedNoteIds = new Set(notes.filter((note) => note.data.kind === 'attached').map((note) => note.id))
  const staleNoteIds = listSavedAttachedNoteIds(libraryId)
    .filter((noteId) => !attachedNoteIds.has(noteId))
  // Every open-time repair commits in one SQLite transaction. A clean open plans no changes and writes nothing.
  const result = await commit(planRepairOpenedLibrary, { libraryId, library: repairOrder ? library : null, session, staleNoteIds })
  if (!result.success) throw new Error('Library changed during open')

  return {
    library: buildLibrarySnapshot(data.library.committedStore.getEntry(libraryId)!),
    ...getLibrarySessionSnapshots(libraryId, windowId),
    promptCollections,
    categories,
    notes,
    attachedNoteUiStates: await loadAttachedNoteUiStates(libraryId, [...attachedNoteIds]),
    prompts,
    promptWorkflows
  }
}

/** Hydrates authoritative records from a managed library database. */
export const loadLibraryByPath = (libraryPath: string, windowId: string, sender: Electron.WebContents): Promise<LoadLibraryByPathResult> => withMainDomainMutation(async (commit) => {
  /** Failed joins leave the live library intact. */
  const joining = data.library.committedStore.getAllEntries().length > 0
  try {
    /** A joining renderer must not reset the existing library's revisions. */
    const current = data.library.committedStore.getAllEntries()[0]?.committed
    if (current) {
      if (!isAttachedLibrary(libraryPath)) throw new Error('Another library is already open')
      return { success: true, ...await buildLibraryLoadPayloadFromData(current, false, commit, windowId, false) }
    }
    /** Stable identity used to look up the existing machine-specific state. */
    const { id } = attachLibrary(libraryPath)
    /** Membership comes from the portable file, ordered using this user's saved IDs. */
    const library = data.library.persistence.query(id, {})!
    /** One query per entity kind hydrates all committed stores for this library. */
    for (const kind of contentKinds) {
      for (const row of readLibraryContent(kind)) data[kind].committedStore.setFromDisk(row.id, JSON.parse(row.data), {})
    }
    /** Stale private order is rewritten by inserting the library in the open commit. */
    const repairOrder = needsLibraryOrderRepair(library)
    // A repaired order enters the store through the library-open commit.
    if (!repairOrder) data.library.committedStore.setFromDisk(id, library, {})
    const payload = await buildLibraryLoadPayloadFromData(library, repairOrder, commit, windowId, true)
    return { success: true, ...payload }
  } catch (error) {
    if (!joining) {
      clearOpenLibraryData()
      detachLibrary()
    }
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}, sender)

/** Releases library-scoped state together at close or after a failed first load. */
export const clearOpenLibraryData = (): void => {
  for (const [name, store] of Object.entries(data)) {
    if (['systemSettings', 'userPersistence', 'windowState', 'windowUiState'].includes(name)) continue
    store.committedStore.clear()
  }
}
