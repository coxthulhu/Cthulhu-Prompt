import type { CollectionViewState, LibraryTab } from '@shared/domain/ui-state/TabSession'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { PersistenceTransition } from '../PersistenceTypes'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'

/** Machine-local parts of a collection location. */
type ViewMachineState = Pick<CollectionViewState, 'scrollTopByMode' | 'treeScrollTopByMode' | 'editorViewStates' | 'singlePromptEditorViewStates'> & {
  heights: Record<string, number>
}
/** Portable choices in a collection location. */
type ViewUserState = Omit<CollectionViewState, keyof ViewMachineState | 'accordionSections'> & {
  accordionSections: Array<{ id: string; isExpanded: boolean }>
}
/** Portable tab navigation and the choices for every collection visited in that tab. */
export type TabUser = Pick<LibraryTab, 'collectionId' | 'openPromptId'> & {
  search: string
  views: Record<string, ViewUserState>
}
/** New Tab scroll and each visited collection's local geometry share the same tab identity. */
export type TabMachine = { scrollTop: number; views: Record<string, ViewMachineState> }

/** Reassembles a view, supplying local defaults on a different machine. */
const joinView = (user: ViewUserState, machine?: ViewMachineState): CollectionViewState => ({
  ...user,
  scrollTopByMode: machine?.scrollTopByMode ?? {}, treeScrollTopByMode: machine?.treeScrollTopByMode ?? {},
  editorViewStates: machine?.editorViewStates ?? {}, singlePromptEditorViewStates: machine?.singlePromptEditorViewStates ?? {},
  accordionSections: user.accordionSections.map((section) => ({ ...section, configuredExpandedHeightPx: machine?.heights[section.id] ?? 1 }))
})

/** Session adapters use the library identity on the record, including on deletion. */
type SessionTransition<T> = PersistenceTransition<T, Record<string, never>>

/** Saves the ordering and selected tab without duplicating any tab content. */
export const writeWindowTabs = (windowId: string, { before, after }: SessionTransition<LibraryUiState>): void => {
  if (!after) return LibraryStateDataAccess.delete(before!.data.libraryId, 'window-tabs', windowId)
  /** Only the main window can keep an empty tab list. */
  const { libraryId, tabIds, selectedTabId } = after.data
  LibraryStateDataAccess.write(libraryId, 'window-tabs', windowId, { tabIds, selectedTabId })
}

/** Each window's membership row identifies a window to restore for this library. */
export const listLibraryWindowIds = (libraryId: string): string[] =>
  LibraryStateDataAccess.listEntityIds(libraryId, 'window-tabs')

/** Saves or removes one independent tab under its GUID. */
export const writeLibraryTab = (id: string, { before, after }: SessionTransition<LibraryTab>): void => {
  if (!after) {
    LibraryStateDataAccess.delete(before!.data.libraryId, 'tab-user', id)
    LibraryStateDataAccess.delete(before!.data.libraryId, 'tab-machine', id)
    return
  }
  /** The same tab can later move to a different window without changing this identity. */
  const { libraryId, collectionId, openPromptId, newTab, views } = after.data
  /** Store navigation separately from pixel geometry and editor state. */
  const user: TabUser = { collectionId, openPromptId, search: newTab.search, views: {} }
  /** Local positions use the same collection IDs as their portable choices. */
  const machine: TabMachine = { scrollTop: newTab.scrollTop, views: {} }
  for (const [key, view] of Object.entries(views)) {
    /** Accordion expansion follows the user while its configured height stays local. */
    const { scrollTopByMode, treeScrollTopByMode, editorViewStates, singlePromptEditorViewStates, accordionSections, ...choices } = view
    user.views[key] = { ...choices, accordionSections: accordionSections.map(({ id, isExpanded }) => ({ id, isExpanded })) }
    machine.views[key] = { scrollTopByMode, treeScrollTopByMode, editorViewStates, singlePromptEditorViewStates,
      heights: Object.fromEntries(accordionSections.map((section) => [section.id, section.configuredExpandedHeightPx])) }
  }
  LibraryStateDataAccess.write(libraryId, 'tab-user', id, user)
  LibraryStateDataAccess.write(libraryId, 'tab-machine', id, machine)
}

/** Loads the window's ordered tab references for this library. */
export const readWindowTabs = (libraryId: string, windowId: string): LibraryUiState | null => {
  /** An empty saved tab list is different from a first visit. */
  const membership = LibraryStateDataAccess.read(libraryId, 'window-tabs', windowId)
  return membership && { libraryId, windowId, ...membership }
}

/** Reassembles a tab by GUID regardless of which window owns it. */
export const readLibraryTab = (libraryId: string, id: string): LibraryTab => {
  /** Portable navigation determines the tab's location. */
  const { search, views, ...location } = LibraryStateDataAccess.read(libraryId, 'tab-user', id)!
  /** Geometry can be absent on another machine. */
  const local = LibraryStateDataAccess.read(libraryId, 'tab-machine', id)
  return { id, libraryId, ...location, newTab: { search, scrollTop: local?.scrollTop ?? 0 },
    views: Object.fromEntries(Object.entries(views).map(([key, view]) => [key, joinView(view, local?.views[key])])) }
}
