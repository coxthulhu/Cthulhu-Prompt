import { createCollectionViewState, createLibraryTab, type CollectionViewState, type LibraryTab } from '@shared/domain/ui-state/TabSession'
import { createDefaultLibraryUiState, type LibraryUiState } from '@shared/domain/ui-state/UiState'
import { parseLibraryScreenSelection } from '@shared/domain/user-persistence/UserPersistence'
import { getPromptCollectionCategoryIds, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'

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

/** Returns null for a fresh session. Failed legacy imports keep their source rows and open on Home. */
export const loadOrMigrateTabSession = (libraryId: string, collections: PromptCollection[], libraryPath: string): LibraryUiState | null => {
  const existing = readTabSession(libraryId)
  if (existing) return existing
  try {
    return SqliteDataAccess.runTransaction(() => {
      /** Legacy blank tabs belonged to the last open library. */
      const application = LibraryStateDataAccess.read(null, 'application-machine', null) as (ReturnType<typeof LibraryStateDataAccess.read<'application-machine'>> & { workTabs?: Array<{ id: string }> })
      /** A collection or editor preference can be the only legacy row in a library. */
      const legacyRow = SqliteDataAccess.getDatabase().prepare(`SELECT 1 FROM library_state
        WHERE library_id = ? AND state_type IN (${legacySessionStateTypes.map(() => '?').join(', ')}) LIMIT 1`)
        .get(libraryId, ...legacySessionStateTypes)
      if (!legacyRow && !(application?.lastLibraryPath === libraryPath && application.workTabs)) return null

      /** Destination stays unpublished until both storage scopes commit. */
      const state = createDefaultLibraryUiState(libraryId)
      /** Former library-wide screen selection. */
      const navigation = LibraryStateDataAccess.read(libraryId, 'library-navigation', null)
      /** Parsed legacy selection supplies the initial collection tab. */
      const selection = navigation && parseLibraryScreenSelection(navigation.selectedScreen, navigation.selectedScreenData)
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
      if (application?.lastLibraryPath === libraryPath) {
        state.tabs = (application.workTabs ?? []).map((tab) => createLibraryTab(tab.id))
        state.selectedTabId = application.selectedTabId ?? selection?.selectedScreen ?? 'home'
      } else state.selectedTabId = selection?.selectedScreen ?? 'home'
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
      writeTabSession(state)
      for (const type of legacySessionStateTypes) {
        LibraryStateDataAccess.delete(libraryId, type, null)
        for (const id of LibraryStateDataAccess.listEntityIds(libraryId, type)) LibraryStateDataAccess.delete(libraryId, type, id)
      }
      return state
    })
  } catch (error) {
    console.error('Failed to migrate library tab session; retained source state for retry.', error)
    return createDefaultLibraryUiState(libraryId)
  }
}
