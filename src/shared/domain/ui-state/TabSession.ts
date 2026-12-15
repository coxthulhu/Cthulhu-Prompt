import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getStandaloneNoteIds } from '@shared/domain/note/Note'
import { isPromptStatusFolderId, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { parseLibraryAccordionSections, type LibraryAccordionSectionViewEntry } from '@shared/domain/user-persistence/UserPersistence'

/** Expansion choices owned by one tab's collection or category. */
export type TabContentOwnerState = {
  treeIsExpanded: boolean
  contentSectionIsExpanded: boolean
}

/** One collection's location in one work tab, including both editor layouts. */
export type CollectionViewState = {
  selectedMode: PromptStatusFolderId
  shownFinalStatusGroups: Partial<Record<PromptStatusFolderId, boolean>>
  modeHistory: PromptStatusFolderId[]
  contentOwnerId: string | null
  selectedEntryId: string
  owners: Record<string, TabContentOwnerState>
  scrollTopByMode: Partial<Record<PromptStatusFolderId, number>>
  treeScrollTopByMode: Partial<Record<PromptStatusFolderId, number>>
  accordionSections: LibraryAccordionSectionViewEntry[]
  editorViewStates: Record<string, string>
  /** Full-screen editors have independent cursors and scroll positions. */
  singlePromptEditorViewStates: Record<string, string>
}

/** One library tab, including its retained New Tab and collection locations. */
export type LibraryTab = {
  libraryId: string
  id: string
  collectionId: string | null
  openPromptId: string | null
  newTab: { search: string; scrollTop: number }
  /** Only collections visited in this tab have a saved location. */
  views: Record<string, CollectionViewState>
}

/** The first visit in a tab starts at the collection header in Active. */
export const createCollectionViewState = (collectionId: string): CollectionViewState => ({
  selectedMode: PromptStatusFolderId.Active,
  shownFinalStatusGroups: {},
  modeHistory: [],
  contentOwnerId: collectionId,
  selectedEntryId: 'collection-header',
  owners: {},
  scrollTopByMode: {},
  treeScrollTopByMode: {},
  accordionSections: [],
  editorViewStates: {},
  singlePromptEditorViewStates: {}
})

/** Creates a fresh tab without inheriting another tab's search or scroll position. */
export const createLibraryTab = (id: string, libraryId: string, collectionId: string | null = null): LibraryTab => ({
  id, libraryId, collectionId, openPromptId: null, newTab: { search: '', scrollTop: 0 },
  views: collectionId ? { [collectionId]: createCollectionViewState(collectionId) } : {}
})

/** Plain record validation shared by the nested IPC payload checks. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Finite nonnegative viewport offset. */
const isOffset = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** String-valued editor state map. */
const isEditorStates = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string')

/** Strictly validates a collection snapshot at the IPC boundary. */
const isCollectionViewState = (value: unknown): value is CollectionViewState => {
  if (!isRecord(value) || Object.keys(value).length !== 11) return false
  return isPromptStatusFolderId(value.selectedMode) &&
    isRecord(value.shownFinalStatusGroups) && Object.entries(value.shownFinalStatusGroups).every(([key, shown]) => isPromptStatusFolderId(key) && typeof shown === 'boolean') &&
    Array.isArray(value.modeHistory) && value.modeHistory.every(isPromptStatusFolderId) &&
    (value.contentOwnerId === null || typeof value.contentOwnerId === 'string') &&
    typeof value.selectedEntryId === 'string' &&
    isRecord(value.owners) && Object.values(value.owners).every((owner) => isRecord(owner) && Object.keys(owner).length === 2 && typeof owner.treeIsExpanded === 'boolean' && typeof owner.contentSectionIsExpanded === 'boolean') &&
    [value.scrollTopByMode, value.treeScrollTopByMode].every((offsets) => isRecord(offsets) && Object.entries(offsets).every(([mode, offset]) => isPromptStatusFolderId(mode) && isOffset(offset))) &&
    parseLibraryAccordionSections(value.accordionSections) !== null &&
    isEditorStates(value.editorViewStates) && isEditorStates(value.singlePromptEditorViewStates)
}

/** Strictly validates one persisted tab supplied through IPC. */
export const isLibraryTab = (value: unknown): value is LibraryTab =>
  isRecord(value) && Object.keys(value).length === 6 && typeof value.libraryId === 'string' &&
  typeof value.id === 'string' && /^[a-f0-9]{32}$/.test(value.id) &&
  isRecord(value.views) && Object.values(value.views).every(isCollectionViewState) &&
  (value.collectionId === null ? value.openPromptId === null :
    typeof value.collectionId === 'string' && Object.hasOwn(value.views, value.collectionId) &&
    (value.openPromptId === null || typeof value.openPromptId === 'string')) &&
  isRecord(value.newTab) && Object.keys(value.newTab).length === 2 &&
  typeof value.newTab.search === 'string' && isOffset(value.newTab.scrollTop)

/** Repairs visible and retained views after deletion, both live and during library open. */
export const pruneTabViews = (
  tab: LibraryTab, collections: ReadonlyMap<string, PromptCollection>, noteIds: ReadonlySet<string>
): void => {
  for (const [collectionId, view] of Object.entries(tab.views)) {
    /** Removing the visible collection returns this tab to its saved New Tab screen. */
    const collection = collections.get(collectionId)
    if (!collection) {
      delete tab.views[collectionId]
      if (tab.collectionId === collectionId) {
        tab.collectionId = null
        tab.openPromptId = null
      }
      continue
    }
    /** Category and content membership come from the library summaries. */
    const categoryIds = getPromptCollectionCategoryIds(collection)
    /** Standalone notes can also be selected and opened full-screen. */
    const contentIds = new Set([...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)])
    for (const editors of [view.editorViewStates, view.singlePromptEditorViewStates]) {
      for (const id of Object.keys(editors)) if (!contentIds.has(id) && !noteIds.has(id)) delete editors[id]
    }
    for (const id of Object.keys(view.owners)) if (id !== collectionId && !categoryIds.includes(id)) delete view.owners[id]
    if (view.contentOwnerId && view.contentOwnerId !== collectionId && !categoryIds.includes(view.contentOwnerId)) {
      view.contentOwnerId = collectionId
      if (view.selectedEntryId === 'category-details') view.selectedEntryId = 'collection-header'
    }
    if (!['collection-header', 'category-details'].includes(view.selectedEntryId) && !contentIds.has(view.selectedEntryId)) view.selectedEntryId = 'collection-header'
    if (tab.collectionId === collectionId && tab.openPromptId && !contentIds.has(tab.openPromptId)) tab.openPromptId = null
  }
}
