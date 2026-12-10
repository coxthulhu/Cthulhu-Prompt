import { produce } from 'immer'
import type { DomainPlanner } from '@shared/domain/DomainChanges'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getStandaloneNoteIds } from '@shared/domain/note/Note'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createCollectionViewState, createLibraryTab, pruneCollectionTabViews, removeCollectionFromTabSession } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState, type LibraryUiState } from '@shared/domain/ui-state/UiState'
import { parseSetLibraryUiStateDomainCommand, planSetLibraryUiStateDomainMutation } from '@shared/domain/ui-state/UiStateDomainMutations'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import { getLibraryUiStateSnapshot, libraryUiStateData } from '../Data/UiStateData'
import { runMainDomainMutation } from '../Mutations/DomainMutation'
import { loadOrMigrateTabSession } from '../Persistence/sqlite/TabSessionPersistence'

/** Collections and notes verified by the open library's content load. */
type LibrarySessionRepair = { libraryId: string; collections: PromptCollection[]; noteIds: string[] }

const planLibrarySessionRepair: DomainPlanner<LibrarySessionRepair> = (state, { libraryId, collections, noteIds }) => {
  const session = state.get('libraryUiState', libraryId)
  if (!session) throw new Error('Library tab session not loaded')
  const collectionsById = new Map(collections.map((collection) => [collection.id, collection]))
  const referencedIds = new Set(Object.keys(session.lastClosedCollections))
  for (const tab of session.tabs) {
    if (tab.collectionId !== null) referencedIds.add(tab.collectionId)
  }
  const repaired = produce(session, (draft) => {
    for (const id of referencedIds) {
      const collection = collectionsById.get(id)
      if (!collection) {
        removeCollectionFromTabSession(draft, id)
        continue
      }
      const contentIds = [...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)]
      pruneCollectionTabViews(draft, id, getPromptCollectionCategoryIds(collection), contentIds, noteIds)
    }
  })
  if (repaired === session) return []
  const command = parseSetLibraryUiStateDomainCommand(repaired)
  if (!command) throw new Error('Invalid saved library tab session')
  return planSetLibraryUiStateDomainMutation(state, command)
}

/** Loads or initializes the tab session and returns its current revision to the opening renderer. */
export const loadLibraryTabSession = async (
  libraryPath: string,
  contents: LibrarySessionRepair
): Promise<RevisionEnvelope<LibraryUiState>> => {
  const { libraryId, collections } = contents
  /** Existing or imported tabs are already persisted and only need to be checked for stale locations. */
  const saved = loadOrMigrateTabSession(libraryId, collections, libraryPath)
  if (!saved) {
    /** First visits select one empty tab and remember the header of each collection. */
    const tab = createLibraryTab(`initial-${libraryId}`)
    /** Each collection starts at its own header when opened from the new tab. */
    const session: LibraryUiState = {
      libraryId,
      tabs: [tab],
      selectedTabId: tab.id,
      lastClosedCollections: Object.fromEntries(collections.map(({ id }) => [
        id, { ...createCollectionViewState(), contentOwnerId: id }
      ]))
    }
    try {
      /** Publishing the mutation revision lets the renderer edit the freshly saved session immediately. */
      const result = await runMainDomainMutation(planSetLibraryUiStateDomainMutation, session)
      if (!result.success) throw new Error('Library tab session changed during initialization')
      return getLibraryUiStateSnapshot(libraryId)
    } catch (error) {
      // Preserve the Home fallback when first-open persistence fails.
      console.error('Failed to initialize library tab session.', error)
    }
  }
  libraryUiStateData.committedStore.setFromDisk(libraryId, saved ?? createDefaultLibraryUiState(libraryId), {})
  const result = await runMainDomainMutation(planLibrarySessionRepair, contents)
  if (!result.success) throw new Error('Library tab session changed during repair')
  return getLibraryUiStateSnapshot(libraryId)
}
