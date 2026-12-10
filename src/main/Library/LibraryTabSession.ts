import { produce } from 'immer'
import type { Project } from '@shared/domain/library/Project'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getStandaloneNoteIds } from '@shared/domain/note/Note'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { createCollectionViewState, createLibraryTab, pruneCollectionTabViews, removeCollectionFromTabSession } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState, type LibraryUiState } from '@shared/domain/ui-state/UiState'
import { parseSetLibraryUiStateDomainCommand, planSetLibraryUiStateDomainMutation } from '@shared/domain/ui-state/UiStateDomainMutations'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import { getLibraryUiStateSnapshot, libraryUiStateData } from '../Data/UiStateData'
import type { MainDomainCommit } from '../Mutations/DomainMutation'
import { hasLegacyTabSession, readLegacyTabSession } from '../Persistence/sqlite/TabSessionPersistence'

/** Collections and notes verified by the open library's content load. */
type LibrarySessionRepair = { libraryId: string; projects: Project[]; collections: PromptCollection[]; noteIds: string[] }

/** Prunes stale locations before publishing either an existing or an imported session. */
const repairLibrarySession = (session: LibraryUiState, { collections, noteIds }: LibrarySessionRepair): LibraryUiState => {
  /** Match saved views against their live collection. */
  const collectionsById = new Map(collections.map((collection) => [collection.id, collection]))
  /** Include locations remembered after their last tab was closed. */
  const referencedIds = new Set(Object.keys(session.lastClosedCollections))
  for (const tab of session.tabs) {
    if (tab.collectionId !== null) referencedIds.add(tab.collectionId)
  }
  /** Immer preserves the original session identity when every location is current. */
  return produce(session, (draft) => {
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
}

/** Loads or initializes the tab session and returns its current revision to the opening renderer. */
export const loadLibraryTabSession = async (
  libraryPath: string,
  contents: LibrarySessionRepair,
  commit: MainDomainCommit
): Promise<RevisionEnvelope<LibraryUiState>> => {
  const { libraryId, collections } = contents
  /** Rows in the old representation are consumed only when the replacement commits. */
  const legacy = hasLegacyTabSession(libraryId, libraryPath)
  /** Current-format tabs take precedence over any remaining obsolete rows. */
  const saved = libraryUiStateData.persistence.query(libraryId, {})
  /** Load old locations into memory before retiring any old rows. */
  const previous = saved ?? (legacy ? readLegacyTabSession(libraryId, collections, contents.projects, libraryPath) : null)
  /** Stable identity shared by both storage scopes on a first visit. */
  const tab = createLibraryTab(`initial-${libraryId}`)
  /** The first domain insert saves both storage scopes and retires the old representation. */
  const session = previous ? repairLibrarySession(previous, contents) : {
    libraryId, tabs: [tab], selectedTabId: tab.id,
    lastClosedCollections: Object.fromEntries(collections.map(({ id }) => [
      id, { ...createCollectionViewState(), contentOwnerId: id }
    ]))
  }
  if (saved && !legacy) {
    libraryUiStateData.committedStore.setFromDisk(libraryId, saved, {})
    if (session === saved) return getLibraryUiStateSnapshot(libraryId)
  } else libraryUiStateData.committedStore.remove(libraryId)
  // Validate every converted session, including conversions without stale locations.
  if (!parseSetLibraryUiStateDomainCommand(session)) throw new Error('Invalid saved library tab session')
  try {
    /** The renderer receives only the committed session revision. */
    const result = await commit(planSetLibraryUiStateDomainMutation, session)
    if (!result.success) throw new Error('Library tab session changed during open')
  } catch (error) {
    // A failed import must stay unopened so renderer autosave cannot replace its source with an empty session.
    if (previous || legacy) throw error
    console.error('Failed to initialize library tab session.', error)
    libraryUiStateData.committedStore.setFromDisk(libraryId, createDefaultLibraryUiState(libraryId), {})
  }
  return getLibraryUiStateSnapshot(libraryId)
}
