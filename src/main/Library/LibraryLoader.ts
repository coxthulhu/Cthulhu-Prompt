import { prepareLibraryTabSession } from './LibraryTabSession'
import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { loadAttachedNoteUiStates } from '../Queries/AttachedNoteUiStateQuery'
import { listSavedAttachedNoteIds } from '../Persistence/sqlite/UiStateSqlitePersistence'
import { withMainDomainMutation, type MainDomainCommit } from '../Mutations/DomainMutation'
import { planRepairOpenedLibrary } from '@shared/domain/library/LibraryDomainMutations'
import { getLibraryUiStateSnapshot } from '../Data/UiStateData'
import { getCollectionNoteIds } from '@shared/domain/note/Note'
import { isFinalPromptStatus } from '@shared/domain/prompt/Prompt'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptCollectionCategoryIds } from '@shared/domain/prompt-collection/PromptCollection'
import type { Library, LoadLibraryByPathResult } from '@shared/domain/library/Library'
import { attachLibrary, contentKinds, detachLibrary, needsLibraryOrderRepair, readLibraryContent } from '../Persistence/sqlite/LibraryDatabase'
import { data } from '../Data/Data'
import {
  buildNoteSnapshot,
  buildCategorySnapshot,
  buildPromptCollectionSnapshot,
  buildPromptRulesetSnapshot,
  buildLibrarySnapshot,
  getLoadedCategoryEntries,
  getLoadedPromptEntries,
  getLoadedPromptRulesetEntries
} from '../Data/DataSnapshotHelpers'

type LibraryLoadPayload = Omit<
  Extract<LoadLibraryByPathResult, { success: true }>,
  'success'
>

const buildLibraryLoadPayloadFromData = async (
  library: Library, requestedPath: string, repairOrder: boolean, commit: MainDomainCommit
): Promise<LibraryLoadPayload> => {
  const libraryId = library.id
  const promptCollections: LibraryLoadPayload['promptCollections'] = []
  const categories: LibraryLoadPayload['categories'] = []
  const prompts: LibraryLoadPayload['prompts'] = []
  /** Full note records are available before any editor mounts. */
  const notes: LibraryLoadPayload['notes'] = []
  const promptRulesets: LibraryLoadPayload['promptRulesets'] = []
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

    if (promptCollectionSnapshot.data.kind === 'ruleset') {
      /** Ruleset IDs in their category-view order. */
      const rulesetIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'ruleset')
      for (const rulesetEntry of getLoadedPromptRulesetEntries(rulesetIds)) {
        promptRulesets.push(buildPromptRulesetSnapshot(rulesetEntry))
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
          ...(promptEntry.committed.rulesets !== undefined
            ? { rulesets: promptEntry.committed.rulesets }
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

  /** New, imported or repaired tab session, or null when the saved one is current. */
  const session = prepareLibraryTabSession(requestedPath, {
    libraryId, projects: library.projects,
    collections: promptCollections.map((entry) => entry.data),
    noteIds: notes.map((note) => note.id)
  })

  /** Live attachment identities prune preferences left by external deletes or detachments. */
  const attachedNoteIds = new Set(notes.filter((note) => note.data.kind === 'attached').map((note) => note.id))
  const staleNoteIds = listSavedAttachedNoteIds(libraryId)
    .filter((noteId) => !attachedNoteIds.has(noteId))
  // Every open-time repair commits in one SQLite transaction. A clean open plans no changes and writes nothing.
  const result = await commit(planRepairOpenedLibrary, { libraryId, library: repairOrder ? library : null, session, staleNoteIds })
  if (!result.success) throw new Error('Library changed during open')

  return {
    library: buildLibrarySnapshot(data.library.committedStore.getEntry(libraryId)!),
    libraryUiState: getLibraryUiStateSnapshot(libraryId),
    promptCollections,
    categories,
    notes,
    attachedNoteUiStates: await loadAttachedNoteUiStates(libraryId, [...attachedNoteIds]),
    prompts,
    promptRulesets
  }
}

/** Hydrates authoritative records from a managed library database. */
export const loadLibraryByPath = (libraryPath: string): Promise<LoadLibraryByPathResult> => withMainDomainMutation(async (commit) => {
  try {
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
    // A direct reload starts a fresh revision history from the file just attached.
    if (repairOrder) data.library.committedStore.remove(id)
    else data.library.committedStore.setFromDisk(id, library, {})
    const payload = await buildLibraryLoadPayloadFromData(library, libraryPath, repairOrder, commit)
    return { success: true, ...payload }
  } catch (error) {
    detachLibrary()
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
})
