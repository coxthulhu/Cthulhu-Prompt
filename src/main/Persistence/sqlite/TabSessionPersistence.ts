import { createCollectionViewState, type ClosedCollection, type CollectionViewState, type LibraryTab } from '@shared/domain/ui-state/TabSession'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { PersistenceTransition } from '../PersistenceTypes'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'

/** Machine-local parts of a collection location. */
type ViewMachineState = Pick<CollectionViewState, 'scrollTopByMode' | 'treeScrollTopByMode' | 'editorViewStates'> & {
  heights: Record<string, number>
}
/** Portable choices in a collection location. */
export type ViewUserState = Omit<CollectionViewState, keyof ViewMachineState | 'accordionSections'> & {
  accordionSections: Array<{ id: string; isExpanded: boolean }>
}
/** Navigation and search belong to the tab, independently of its window. */
export type TabUser = Pick<LibraryTab, 'collectionId' | 'openPromptId' | 'lastAccessed'> & { search: string; view: ViewUserState }
/** The last collection view retains both layouts' Monaco positions. */
export type ClosedMachine = ViewMachineState & Pick<LibraryTab, 'singlePromptEditorViewStates'>
/** Only open tabs also retain New Tab search results' scroll offsets. */
export type TabMachine = Pick<LibraryTab, 'singlePromptEditorViewStates'> & { scrollTop: number; view: ViewMachineState }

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
  const { libraryId, collectionId, openPromptId, lastAccessed, newTab, view, singlePromptEditorViewStates } = after.data
  /** Store geometry separately from portable choices. */
  const { user, machine } = splitView(view)
  LibraryStateDataAccess.write(libraryId, 'tab-user', id, { collectionId, openPromptId, lastAccessed, search: newTab.search, view: user })
  LibraryStateDataAccess.write(libraryId, 'tab-machine', id, { scrollTop: newTab.scrollTop, view: machine, singlePromptEditorViewStates })
}

/** Updates only one collection's shared reopening location. */
export const writeClosedCollection = (id: string, { before, after }: SessionTransition<ClosedCollection>): void => {
  if (!after) {
    LibraryStateDataAccess.delete(before!.data.libraryId, 'closed-user', id)
    LibraryStateDataAccess.delete(before!.data.libraryId, 'closed-machine', id)
    return
  }
  /** Both editor layouts are restored independently. */
  const { libraryId, view, singlePromptEditorViewStates } = after.data
  /** Portable and local halves belong to the collection. */
  const { user, machine } = splitView(view)
  LibraryStateDataAccess.write(libraryId, 'closed-user', id, user)
  LibraryStateDataAccess.write(libraryId, 'closed-machine', id, { ...machine, singlePromptEditorViewStates })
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
  const { search, view, ...location } = LibraryStateDataAccess.read(libraryId, 'tab-user', id)!
  /** Geometry can be absent on another machine. */
  const local = LibraryStateDataAccess.read(libraryId, 'tab-machine', id)
  return { id, libraryId, ...location, newTab: { search, scrollTop: local?.scrollTop ?? 0 },
    view: joinView(view, local?.view), singlePromptEditorViewStates: local?.singlePromptEditorViewStates ?? {} }
}

/** Only portable records define which locations exist on this device. */
export const listClosedCollectionIds = (libraryId: string): string[] =>
  LibraryStateDataAccess.listEntityIds(libraryId, 'closed-user')

/** Loads a shared reopening location by collection identity. */
export const readClosedCollection = (libraryId: string, id: string): ClosedCollection => {
  /** Portable selection and expansion. */
  const user = LibraryStateDataAccess.read(libraryId, 'closed-user', id)!
  /** Optional device-specific positions. */
  const local = LibraryStateDataAccess.read(libraryId, 'closed-machine', id)
  return { id, libraryId, view: joinView(user, local ?? undefined), singlePromptEditorViewStates: local?.singlePromptEditorViewStates ?? {} }
}
