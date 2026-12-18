import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { getStandaloneNoteIds } from '@shared/domain/note/Note'
import { isPromptStatusFolderId, PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { parseLibraryAccordionSections, type LibraryAccordionSectionViewEntry } from '@shared/domain/user-persistence/UserPersistence'
import { HISTORY_LIMIT, pruneTabHistory, tabScreen, type indexHistoryLocations, type TabHistory } from './TabHistory'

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
  /** Back and Forward share the current position in this tab. */
  history: TabHistory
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
export const createLibraryTab = (id: string, libraryId: string, collectionId: string | null = null): LibraryTab => {
  /** A starter collection opens directly, without a preceding New Tab visit. */
  const screen = { collectionId, openPromptId: null, views: collectionId ? { [collectionId]: createCollectionViewState(collectionId) } : {} }
  return { id, libraryId, ...screen, newTab: { search: '', scrollTop: 0 }, history: { entries: [tabScreen(screen)], index: 0 } }
}

/** Plain record validation shared by the nested IPC payload checks. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Finite nonnegative viewport offset. */
const isOffset = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** Native inputs use zero-based offsets and retain the selection direction. */
const isInputSelection = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 3 && Number.isInteger(value[0]) && value[0] >= 0 &&
  Number.isInteger(value[1]) && value[1] >= value[0] && ['forward', 'backward', 'none'].includes(value[2])

/** Each Monaco cursor has two one-based endpoints. */
const isEditorSelections = (value: unknown): boolean =>
  Array.isArray(value) && value.length > 0 && value.every((selection) =>
    isRecord(selection) && Object.keys(selection).length === 4 &&
    [selection.selectionStartLineNumber, selection.selectionStartColumn, selection.positionLineNumber, selection.positionColumn]
      .every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0))

/** A deleted note can leave a body focus request without a selection. */
const isEditorFocus = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  /** The field determines the exact payload allowed for this visit. */
  const size = Object.keys(value).length
  if (value.field === 'title') return size === 2 && isInputSelection(value.range)
  if (value.field === 'body') return size === 1 || (size === 2 && isEditorSelections(value.selections))
  return value.field === 'note' && size === 3 && typeof value.noteId === 'string' && isEditorSelections(value.selections)
}

/** Only serializable navigation targets cross the tab IPC boundary. */
const isDestination = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  /** Each kind has its own required fields and optional selection. */
  const size = Object.keys(value).length
  if (value.kind === 'new-tab') return size === 1 || (size === 2 && isInputSelection(value.range))
  if (value.kind === 'prompt' || value.kind === 'single') {
    return typeof value.promptId === 'string' && (size === 2 || (size === 3 && isEditorFocus(value.focus)))
  }
  if (typeof value.collectionId !== 'string' || !isPromptStatusFolderId(value.mode)) return false
  if (value.kind === 'overview') return size === 3
  if (value.kind === 'category') return size === 4 && typeof value.categoryId === 'string'
  return value.kind === 'collection' && size === 4 && isOffset(value.scrollTop)
}

/** The cursor must identify a visit in the bounded list. */
const isTabHistory = (value: unknown): value is TabHistory =>
  isRecord(value) && Object.keys(value).length === 2 && Array.isArray(value.entries) &&
  value.entries.length <= HISTORY_LIMIT && typeof value.index === 'number' && Number.isInteger(value.index) &&
  value.index >= 0 && value.index < value.entries.length && value.entries.every(isDestination)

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
  isRecord(value) && Object.keys(value).length === 7 && typeof value.libraryId === 'string' && isTabHistory(value.history) &&
  typeof value.id === 'string' && /^[a-f0-9]{32}$/.test(value.id) &&
  isRecord(value.views) && Object.values(value.views).every(isCollectionViewState) &&
  (value.collectionId === null ? value.openPromptId === null :
    typeof value.collectionId === 'string' && Object.hasOwn(value.views, value.collectionId) &&
    (value.openPromptId === null || typeof value.openPromptId === 'string')) &&
  isRecord(value.newTab) && Object.keys(value.newTab).length === 2 &&
  typeof value.newTab.search === 'string' && isOffset(value.newTab.scrollTop)

/** Repairs views and their history after deletion, both live and during library open. */
export const pruneTab = (
  tab: LibraryTab, collections: ReadonlyMap<string, PromptCollection>, noteIds: ReadonlySet<string>,
  locations: ReturnType<typeof indexHistoryLocations>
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
  pruneTabHistory(tab, locations, noteIds)
}
