import { createCollectionViewState, createLibraryTab, type CollectionViewState, type LibraryTab } from '@shared/domain/ui-state/TabSession'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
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
