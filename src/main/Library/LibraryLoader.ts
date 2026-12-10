import { loadLibraryTabSession } from './LibraryTabSession'
import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
import { loadAttachedNoteUiStates } from '../Queries/AttachedNoteUiStateQuery'
import { listSavedAttachedNoteIds } from '../Persistence/sqlite/UiStateSqlitePersistence'
import { planPruneAttachedNoteUiStates } from '@shared/domain/ui-state/AttachedNoteUiState'
import { withMainDomainMutation, type MainDomainCommit } from '../Mutations/DomainMutation'
import { planInitializePublishedLibrary } from '@shared/domain/library/LibraryDomainMutations'
import { getCollectionNoteIds } from '@shared/domain/note/Note'
import { isFinalPromptStatus } from '@shared/domain/prompt/Prompt'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getPromptCollectionCategoryIds } from '@shared/domain/prompt-collection/PromptCollection'
import type { LoadLibraryByPathResult } from '@shared/domain/library/Library'
import { attachLibrary, contentKinds, detachLibrary, needsLibraryOrderRepair, readLibraryContent } from '../Persistence/sqlite/LibraryDatabase'
import { LibraryUiStateDataAccess } from '../Persistence/sqlite/LibraryUiStateDataAccess'
import { MarkdownContentUiStateDataAccess } from '../Persistence/sqlite/MarkdownContentUiStateDataAccess'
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

const buildLibraryLoadPayloadFromData = async (libraryId: string, requestedPath: string, commit: MainDomainCommit): Promise<LibraryLoadPayload> => {
  const libraryEntry = data.library.committedStore.getEntry(libraryId)

  if (!libraryEntry) {
    throw new Error('Library data must be loaded before building library payload')
  }

  const promptCollections: LibraryLoadPayload['promptCollections'] = []
  const categories: LibraryLoadPayload['categories'] = []
  const prompts: LibraryLoadPayload['prompts'] = []
  /** Full note records are available before any editor mounts. */
  const notes: LibraryLoadPayload['notes'] = []
  const promptRulesets: LibraryLoadPayload['promptRulesets'] = []
  const librarySnapshot = buildLibrarySnapshot(libraryEntry)
  /** Every collection ID traversed while building the library payload, in project order. */
  const loadedPromptCollectionIds = getLibraryCollectionEntries(librarySnapshot.data).map((entry) => entry.id)
  const loadedPromptIds: string[] = []
  const loadedPromptRulesetIds: string[] = []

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
        loadedPromptRulesetIds.push(rulesetEntry.committed.id)
        promptRulesets.push(buildPromptRulesetSnapshot(rulesetEntry))
      }
      continue
    }

    const promptIds = getMarkdownContentIds(promptCollectionSnapshot.data, 'prompt')
    const loadedPromptEntries = getLoadedPromptEntries(promptIds)

    loadedPromptIds.push(...loadedPromptEntries.map((promptEntry) => promptEntry.committed.id))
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

  // Side effect: drop stale per-collection UI state and clear invalid screen selections.
  LibraryUiStateDataAccess.cleanupLibraryPromptCollectionUiState(
    libraryId,
    loadedPromptCollectionIds,
    categories.map((category) => category.data.id),
    librarySnapshot.data.projects
  )
  // Side effect: remove stale editor view-state rows for content no longer in the library.
  MarkdownContentUiStateDataAccess.cleanupLibraryMarkdownContentUiState(libraryId, [
    ...loadedPromptIds,
    ...loadedPromptRulesetIds
  ])

  const libraryUiState = await loadLibraryTabSession(requestedPath, {
    libraryId,
    collections: promptCollections.map((entry) => entry.data),
    noteIds: notes.map((note) => note.id)
  }, commit)

  /** Live attachment identities prune preferences left by external deletes or detachments. */
  const attachedNoteIds = new Set(notes.filter((note) => note.data.kind === 'attached').map((note) => note.id))
  const staleNoteIds = listSavedAttachedNoteIds(libraryId)
    .filter((noteId) => !attachedNoteIds.has(noteId))
  if (staleNoteIds.length > 0) {
    const result = await commit(planPruneAttachedNoteUiStates, { libraryId, noteIds: staleNoteIds })
    if (!result.success) throw new Error('Attached note preferences changed during cleanup')
  }

  return {
    library: librarySnapshot,
    libraryUiState,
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
    if (needsLibraryOrderRepair(library)) {
      // A direct reload starts a fresh revision history from the file just attached.
      data.library.committedStore.remove(id)
      /** Register the resolved library after its private order repairs commit. */
      const result = await commit(planInitializePublishedLibrary, { library })
      if (!result.success) throw new Error(result.conflict ? 'Library order changed during open' : result.error)
    } else data.library.committedStore.setFromDisk(id, library, {})
    const payload = await buildLibraryLoadPayloadFromData(id, libraryPath, commit)
    return { success: true, ...payload }
  } catch (error) {
    detachLibrary()
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
})
