import { createCollectionViewState, createLibraryTab, type CollectionViewState, type LibraryTab } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState, type LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { Project } from '@shared/domain/library/Project'
import { parseLibraryScreenSelection } from '@shared/domain/user-persistence/UserPersistence'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'
import { readLegacyWorkTabs } from './UserPersistenceDataAccess'
import { ownsAttachedLibrary } from './LibraryDatabase'

/** Machine-local parts of a collection location. */
type ViewMachineState = Pick<CollectionViewState, 'scrollTopByMode' | 'treeScrollTopByMode' | 'editorViewStates'> & {
  heights: Record<string, number>
}
/** Portable choices in a collection location. */
type ViewUserState = Omit<CollectionViewState, keyof ViewMachineState | 'accordionSections'> & {
  accordionSections: Array<{ id: string; isExpanded: boolean }>
}
/** Portable session navigation and tab contents. */
export type TabSessionUserState = {
  selectedTabId: string
  tabs: Array<Pick<LibraryTab, 'id' | 'collectionId' | 'openPromptId' | 'lastAccessed'> & { search: string; view: ViewUserState }>
  lastClosedCollections: Record<string, ViewUserState>
}
/** Geometry and editor locations, keyed by their tab or collection owner. */
export type TabSessionMachineState = {
  tabs: Record<string, { scrollTop: number; view: ViewMachineState; singlePromptEditorViewStates: Record<string, string> }>
  lastClosedCollections: Record<string, ViewMachineState>
}

/** Separates portable choices from viewport and editor geometry. */
const splitView = (view: CollectionViewState): { user: ViewUserState; machine: ViewMachineState } => {
  /** Pixel geometry is kept out of the portable navigation choices. */
  const { scrollTopByMode, treeScrollTopByMode, editorViewStates, accordionSections, ...choices } = view
  return {
    user: { ...choices, accordionSections: accordionSections.map(({ id, isExpanded }) => ({ id, isExpanded })) },
    machine: { scrollTopByMode, treeScrollTopByMode, editorViewStates,
      heights: Object.fromEntries(accordionSections.map((section) => [section.id, section.configuredExpandedHeightPx])) }
  }
}

/** Reassembles a view, supplying local defaults on a different machine. */
const joinView = (user: ViewUserState, machine?: ViewMachineState): CollectionViewState => ({
  ...createCollectionViewState(), ...user,
  scrollTopByMode: machine?.scrollTopByMode ?? {}, treeScrollTopByMode: machine?.treeScrollTopByMode ?? {},
  editorViewStates: machine?.editorViewStates ?? {},
  accordionSections: user.accordionSections.map((section) => ({ ...section, configuredExpandedHeightPx: machine?.heights[section.id] ?? 1 }))
})

/** Atomically saves both storage scopes of a library session. */
export const writeTabSession = (state: LibraryUiState): void => {
  /** Portable tab identities and navigation choices. */
  const user: TabSessionUserState = { selectedTabId: state.selectedTabId, tabs: [], lastClosedCollections: {} }
  /** Local geometry for those same identities. */
  const machine: TabSessionMachineState = { tabs: {}, lastClosedCollections: {} }
  for (const tab of state.tabs) {
    /** Both halves belong to this tab, even when another tab shows the same collection. */
    const view = splitView(tab.view)
    user.tabs.push({ id: tab.id, collectionId: tab.collectionId, openPromptId: tab.openPromptId, lastAccessed: tab.lastAccessed, search: tab.newTab.search, view: view.user })
    machine.tabs[tab.id] = { scrollTop: tab.newTab.scrollTop, view: view.machine, singlePromptEditorViewStates: tab.singlePromptEditorViewStates }
  }
  for (const [id, snapshot] of Object.entries(state.lastClosedCollections)) {
    /** Last-closed views have collection ownership rather than tab ownership. */
    const view = splitView(snapshot)
    user.lastClosedCollections[id] = view.user
    machine.lastClosedCollections[id] = view.machine
  }
  SqliteDataAccess.runTransaction(() => {
    LibraryStateDataAccess.write(state.libraryId, 'tab-session-user', null, user)
    LibraryStateDataAccess.write(state.libraryId, 'tab-session-machine', null, machine)
  })
}

/** Loads independently owned portable and local session records. */
export const readTabSession = (libraryId: string): LibraryUiState | null => {
  /** Portable session is required; local geometry can be absent on another machine. */
  const user = LibraryStateDataAccess.read(libraryId, 'tab-session-user', null)
  if (!user) return null
  /** Local geometry is matched by stable tab identity. */
  const machine = LibraryStateDataAccess.read(libraryId, 'tab-session-machine', null)
  return {
    libraryId, selectedTabId: user.selectedTabId,
    tabs: user.tabs.map((tab) => {
      /** Geometry for this tab only. */
      const local = machine?.tabs[tab.id]
      return { ...createLibraryTab(tab.id), collectionId: tab.collectionId, openPromptId: tab.openPromptId,
        lastAccessed: tab.lastAccessed, newTab: { search: tab.search, scrollTop: local?.scrollTop ?? 0 },
        view: joinView(tab.view, local?.view), singlePromptEditorViewStates: local?.singlePromptEditorViewStates ?? {} }
    }),
    lastClosedCollections: Object.fromEntries(Object.entries(user.lastClosedCollections).map(([id, view]) => [id, joinView(view, machine?.lastClosedCollections[id])]))
  }
}

/** Per-library source rows consumed by the legacy tab-session import. */
const legacySessionStateTypes = ['library-navigation', 'collection-user', 'collection-machine', 'accordion-user', 'accordion-machine', 'markdown-editor'] as const

// Both queries address the same six per-library source types, including rows with null entity IDs.
const legacySessionRows = `library_id = ? AND state_type IN (${legacySessionStateTypes.map(() => '?').join(', ')})`

/** Checks whether the open library still owns a legacy session representation. */
export const hasLegacyTabSession = (libraryId: string, libraryPath: string): boolean =>
  !!SqliteDataAccess.getDatabase().prepare(`SELECT 1 FROM library_state WHERE ${legacySessionRows} LIMIT 1`)
    .get(libraryId, ...legacySessionStateTypes) ||
  readLegacyWorkTabs(LibraryStateDataAccess.read(null, 'application-machine', null))?.libraryPath.toLowerCase() === libraryPath.toLowerCase()

/** Retires the old representation inside the transaction that first saves the complete session. */
export const deleteLegacyTabSession = (libraryId: string): void => {
  /** All legacy rows disappear in the same transaction as both new session rows. */
  const db = SqliteDataAccess.getDatabase()
  db.prepare(`DELETE FROM library_state WHERE ${legacySessionRows}`).run(libraryId, ...legacySessionStateTypes)
  /** A new library can be initialized while the source library is still attached. Check both identities. */
  const workTabs = readLegacyWorkTabs(LibraryStateDataAccess.read(null, 'application-machine', null))
  if (workTabs && ownsAttachedLibrary(libraryId, workTabs.libraryPath)) {
    db.prepare(`UPDATE library_state SET data_json = json_remove(data_json, '$.workTabs', '$.legacyWorkTabs')
      WHERE library_id IS NULL AND state_type = 'application-machine' AND entity_id IS NULL`).run()
  }
}

/** Builds a session from live collections and legacy preferences without writing any source rows. */
export const readLegacyTabSession = (
  libraryId: string, collections: PromptCollection[], projects: Project[], libraryPath: string
): LibraryUiState => {
  /** Legacy blank tabs belonged to the last open library. */
  const application = LibraryStateDataAccess.read(null, 'application-machine', null)
  /** A preference save may have relocated these pending tabs before their owning library opened. */
  const workTabs = readLegacyWorkTabs(application)

  /** Destination stays unpublished until both storage scopes commit. */
  const state = createDefaultLibraryUiState(libraryId)
  /** Former library-wide screen selection. */
  const navigation = LibraryStateDataAccess.read(libraryId, 'library-navigation', null)
  /** Early project selections stored only a collection ID. Resolve its owner without rewriting the source. */
  const location = navigation?.selectedScreen === 'project' ? navigation.selectedScreenData : null
  if (location && typeof location === 'object' && !location.projectId) {
    location.projectId = projects.find((project) => project.collectionEntries.some((entry) => entry.id === location.promptCollectionId))?.id ?? projects[0]?.id ?? ''
  }
  /** Only a live project and its own collection may restore a project screen. */
  const parsed = navigation && parseLibraryScreenSelection(navigation.selectedScreen, navigation.selectedScreenData)
  const selection = parsed?.selectedScreen === 'project' && !projects.some((project) =>
    project.id === parsed.selectedScreenData.projectId && (!parsed.selectedScreenData.promptCollectionId ||
      project.collectionEntries.some((entry) => entry.id === parsed.selectedScreenData.promptCollectionId))) ? null : parsed
  /** Former shared accordion expansion becomes each collection's starting configuration. */
  const accordion = LibraryStateDataAccess.read(libraryId, 'accordion-user', 'sidebar-prompt-statuses')
  /** Legacy accordion heights remain machine-local. */
  const heights = LibraryStateDataAccess.read(libraryId, 'accordion-machine', 'sidebar-prompt-statuses')?.heights ?? {}
  for (const collection of collections) {
    /** Imported collection location becomes its last-closed snapshot. */
    const view = createCollectionViewState()
    /** Portable mode and expansion preferences for this collection. */
    const saved = LibraryStateDataAccess.read(libraryId, 'collection-user', collection.id)
    view.selectedMode = saved?.selectedMode ?? view.selectedMode
    view.shownFinalStatusGroups = saved?.shownFinalStatusGroups ?? {}
    view.scrollTopByMode = LibraryStateDataAccess.read(libraryId, 'collection-machine', collection.id)?.scrollTopByMode ?? {}
    view.accordionSections = (accordion?.sections ?? []).map((section) => ({ ...section, configuredExpandedHeightPx: heights[section.id] ?? 1 }))
    for (const ownerId of [collection.id, ...getPromptCollectionCategoryIds(collection)]) {
      /** Collection and category expansion were previously independent records. */
      const owner = LibraryStateDataAccess.read(libraryId, 'collection-user', ownerId)
      if (owner) view.owners[ownerId] = { treeIsExpanded: owner.treeIsExpanded, contentSectionIsExpanded: owner.contentSectionIsExpanded }
    }
    view.contentOwnerId = selection?.selectedScreen === 'project' && selection.selectedScreenData.promptCollectionId === collection.id
      ? selection.selectedScreenData.contentOwnerId : collection.id
    view.selectedEntryId = LibraryStateDataAccess.read(libraryId, 'collection-user', view.contentOwnerId ?? collection.id)?.selectedEntryId ?? 'collection-header'
    for (const contentId of getMarkdownContentIds(collection)) {
      /** Cursor and internal editor viewport retained from the old persistence system. */
      const editor = LibraryStateDataAccess.read(libraryId, 'markdown-editor', contentId)
      if (editor) view.editorViewStates[contentId] = editor.editorViewStateJson
    }
    state.lastClosedCollections[collection.id] = view
  }
  if (workTabs?.libraryPath.toLowerCase() === libraryPath.toLowerCase()) {
    state.tabs = workTabs.tabs.map((tab) => createLibraryTab(tab.id))
    state.selectedTabId = workTabs.selectedTabId ?? selection?.selectedScreen ?? 'home'
  } else state.selectedTabId = (application?.lastLibraryPath === libraryPath ? application.selectedTabId : null) ?? selection?.selectedScreen ?? 'home'
  if (selection?.selectedScreen === 'project' && selection.selectedScreenData.promptCollectionId) {
    /** Collection formerly displayed outside the tab strip. */
    const collectionId = selection.selectedScreenData.promptCollectionId
    if (state.lastClosedCollections[collectionId]) {
      /** New tab restores the former collection or single-prompt screen. */
      const tab = createLibraryTab(`migrated-${collectionId}`)
      tab.collectionId = collectionId
      tab.openPromptId = selection.selectedScreenData.openPromptId
      tab.view = structuredClone(state.lastClosedCollections[collectionId])
      tab.singlePromptEditorViewStates = { ...tab.view.editorViewStates }
      state.tabs.push(tab)
      if (!state.tabs.some((candidate) => candidate.id === state.selectedTabId)) state.selectedTabId = tab.id
    }
  }
  if (!navigation && state.tabs.length === 0) {
    /** A library without previous navigation starts with one empty tab. */
    const tab = createLibraryTab(`initial-${libraryId}`)
    state.tabs.push(tab)
    state.selectedTabId = tab.id
  }
  if (!['home', 'settings', 'mockups', 'test-screen', ...state.tabs.map((tab) => tab.id)].includes(state.selectedTabId)) state.selectedTabId = 'home'
  return state
}
