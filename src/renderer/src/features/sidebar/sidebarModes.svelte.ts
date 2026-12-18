import { getContext, setContext } from 'svelte'
import { createConsumableRequestCoordinator } from '@renderer/common/consumableRequestCoordinator.svelte.ts'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { getWindowUiState } from '@renderer/data/Collections/LibraryUiStateCollection'
import { setSettingsCollapsedSectionIdsWithAutosave } from '@renderer/data/UiState/autosave/UserPersistenceAutosave.svelte.ts'
import { PromptCollectionScreenMode } from '@renderer/features/prompt-collections/promptCollectionScreenMode'
import { PROMPT_STATUS_FOLDER_REGISTRY, type PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createCollectionViewState, createLibraryTab, type LibraryTab } from '@shared/domain/ui-state/TabSession'
import { createPromptNavigationContextValue, promptIdToPromptNavigationRow, promptNavigationRowToPersistedEntryId } from '@renderer/app/PromptNavigationContext.svelte.ts'
import { WorkTabHistory } from '@renderer/app/WorkTabHistory.svelte.ts'
import { tabScreen, type indexHistoryLocations } from '@shared/domain/ui-state/TabHistory'
import { getAttachedNoteVisible } from '@renderer/data/Collections/AttachedNoteUiStateCollection'
import { setAttachedNoteVisible } from '@renderer/data/Mutations/NoteMutations'
import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
import { captureRegisteredMonacoViewStates } from '@renderer/features/prompt-editor/MonacoViewStateRegistry'
import type { ManageCategoriesDialogOpenOptions } from '@renderer/features/prompt-collections/ManageCategoriesDialog.svelte'
import { settingsTreeSections } from '@renderer/features/settings/settingsTreeSections'

/** Sidebar modes available beside fixed screens and library tabs. */
export enum SidebarModeId {
  Collection = 'collection',
  Settings = 'settings'
}

/** Collection dialog openers registered by the tab's collection sidebar. */
type CollectionDialogOpeners = {
  openRenamePromptCollection: (promptCollectionId: string) => void
  openManageCategories: (options?: ManageCategoriesDialogOpenOptions) => void
}

/** Mounted components capture their owning tab rather than looking up the active tab during teardown. */
const TAB_CONTEXT = Symbol('tab-state')
/** Supplies the active tab to separately rendered sidebar and content subtrees. */
export const setTabStateContext = (getTab: () => CollectionSidebarModeData | undefined): void => { setContext(TAB_CONTEXT, getTab) }
/** Captures the tab owning a component at mount time; component galleries have no tab. */
export const getTabStateContext = (): CollectionSidebarModeData | undefined => getContext<(() => CollectionSidebarModeData | undefined) | undefined>(TAB_CONTEXT)?.()

/** One tab's navigation and independently persisted view state. */
export class CollectionSidebarModeData {
  /** Serializable location observed by the library session autosave. */
  record = $state<LibraryTab>(createLibraryTab('', ''))
  /** Navigation through this tab's saved visits. */
  readonly history: WorkTabHistory
  /** Only explicit row navigation records a visit. Editor focus is independent of tree selection. */
  readonly navigation = createPromptNavigationContextValue(({ screenCollectionId, contentOwnerId, row }) => {
    if (row === 'collection-header') {
      this.history.visit({ kind: 'overview', collectionId: screenCollectionId, mode: this.screenMode })
    } else if (row === 'category-details') {
      this.history.visit({ kind: 'category', collectionId: screenCollectionId, mode: this.screenMode, categoryId: contentOwnerId })
    } else {
      this.history.visit({ kind: 'prompt', promptId: promptNavigationRowToPersistedEntryId(row) })
    }
  })
  /** Rename and category dialogs hosted once by the sidebar, which stays mounted beside both collection screens. */
  private collectionDialogs: CollectionDialogOpeners | null = null

  /** Seeds the tab from its saved record. */
  constructor(record = createLibraryTab('', '')) {
    this.record = record
    this.history = new WorkTabHistory(this.record)
  }

  /** Selected collection, absent on the New Tab screen. */
  get collectionId(): string | null { return this.record.collectionId }
  /** Prompt currently occupying the full editor. */
  get openPromptId(): string | null { return this.record.openPromptId }
  /** Status group retained by the collection view. */
  get screenMode(): PromptCollectionScreenMode { return this.view.selectedMode as PromptCollectionScreenMode }
  /** Optional finalized status groups visible in this tab. */
  get shownFinalStatusGroups() { return this.view.shownFinalStatusGroups }
  /** The tab's collection snapshot, also retained while a single prompt is open. */
  get view() { return this.record.views[this.collectionId!] }
  /** Editor locations for the currently mounted screen. */
  get editorViewStates() { return this.openPromptId ? this.view.singlePromptEditorViewStates : this.view.editorViewStates }

  /** Registers the sidebar's dialog openers and returns the cleanup for its unmount. */
  registerCollectionDialogs = (openers: CollectionDialogOpeners): (() => void) => {
    this.collectionDialogs = openers
    return () => {
      if (this.collectionDialogs === openers) this.collectionDialogs = null
    }
  }

  /** Opens collection rename in the sidebar-hosted dialog. */
  openRenamePromptCollectionDialog = (promptCollectionId: string): void => {
    this.collectionDialogs?.openRenamePromptCollection(promptCollectionId)
  }

  /** Opens category management in the sidebar-hosted dialog, optionally targeting one category. */
  openManageCategoriesDialog = (options?: ManageCategoriesDialogOpenOptions): void => {
    this.collectionDialogs?.openManageCategories(options)
  }

  /** Captures the visible viewport, editor locations and selection before leaving this screen. */
  captureView(): void {
    captureRegisteredMonacoViewStates()
    this.history.captureViewport()
    if (!this.collectionId || this.openPromptId) return
    /** The mounted collection owns the current row selection. */
    const { contentOwnerId, selectedRow } = this.navigation
    if (contentOwnerId && selectedRow) {
      this.view.contentOwnerId = contentOwnerId
      this.view.selectedEntryId = promptNavigationRowToPersistedEntryId(selectedRow)
    }
  }

  /** Opens a single prompt while retaining the collection's return position. */
  openPrompt = (promptId: string): void => {
    this.captureView()
    this.history.visit({ kind: 'prompt', promptId })
    this.record.openPromptId = promptId
    this.history.visit({ kind: 'single', promptId })
  }

  /** Returns to this tab's retained collection location. */
  closeOpenPrompt = (): void => {
    if (!this.openPromptId) return
    captureRegisteredMonacoViewStates()
    this.record.openPromptId = null
    if (!this.navigation.contentRevealRequests.pending) {
      this.navigation.clear()
      this.history.visit(tabScreen(this.record))
    }
  }

  /** Returns to New Tab with this tab's collection views, search and scroll positions intact. */
  showAll = (): void => {
    this.captureView()
    this.record.collectionId = null
    this.record.openPromptId = null
    this.navigation.clear()
    this.history.visit({ kind: 'new-tab' })
  }

  /** A first visit in this tab starts fresh. Later visits reuse the same view. */
  openCollection(collectionId: string): void {
    this.selectCollection(collectionId)
    this.history.visit(tabScreen(this.record))
  }

  /** History may follow an entry to a collection this tab has never opened. */
  private selectCollection(collectionId: string): void {
    this.record.views[collectionId] ??= createCollectionViewState(collectionId)
    this.record.collectionId = collectionId
  }

  /** A tree click chooses its status and row as one visit. */
  setScreenMode = (nextMode: PromptCollectionScreenMode, selectingRow = false): void => {
    if (this.openPromptId) {
      captureRegisteredMonacoViewStates()
      this.record.openPromptId = null
      this.navigation.clear()
    }
    this.selectGroup(nextMode)
    if (!selectingRow) this.history.visit(tabScreen(this.record))
  }

  /** Displays a status destination and expands its sidebar section without disturbing its saved height. */
  private selectGroup(nextMode: PromptCollectionScreenMode): void {
    if (promptCollectionsCollection.get(this.collectionId ?? '')?.kind !== 'prompt' && nextMode !== 'active' && nextMode !== 'archived') return
    if (PROMPT_STATUS_FOLDER_REGISTRY[nextMode].ordering === 'finalizedAt') this.shownFinalStatusGroups[nextMode] = true
    this.view.selectedMode = nextMode
    this.rememberScreenMode()
    /** Existing section retains its configured height when reopened. */
    const section = this.view.accordionSections.find((entry) => entry.id === nextMode)
    if (section) section.isExpanded = true
  }

  /** Revisit a screen, resolving prompt ownership from the latest library ordering. */
  navigateHistory(direction: -1 | 1, locations: ReturnType<typeof indexHistoryLocations>): void {
    /** Every navigation command shares this cursor, including the mouse side buttons. */
    const destination = this.history.step(direction)
    if (!destination) return
    // A keyboard traversal can leave the old editor mounted under the new selection.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    this.captureView()
    this.navigation.clear()
    this.record.openPromptId = null
    if (destination.kind === 'new-tab') {
      this.record.collectionId = null
      if (destination.range) this.history.restore.request(destination)
      return
    }

    /** Non-editor visits keep their original group when entries move. */
    const location = 'promptId' in destination ? locations.prompts.get(destination.promptId)! : destination
    this.selectCollection(location.collectionId)
    this.selectGroup(location.mode)
    if (destination.kind === 'collection') {
      this.view.scrollTopByMode[location.mode] = destination.scrollTop
      this.history.restore.request(destination)
      return
    }
    if ('promptId' in destination) {
      if (destination.kind === 'single') this.record.openPromptId = destination.promptId
      if (destination.focus) {
        /** Reveal an existing attachment before its editor is asked for focus. */
        const noteId = destination.focus.field === 'note' && destination.focus.noteId
        if (noteId && !getAttachedNoteVisible(this.record.libraryId, noteId)) {
          void runIpcBestEffort(() => setAttachedNoteVisible(this.record.libraryId, noteId, true))
        }
        this.history.restore.request(destination)
      }
      if (destination.kind === 'single') return
    }
    this.navigation.revealTreeRow({
      screenCollectionId: location.collectionId,
      contentOwnerId: 'ownerId' in location ? location.ownerId
        : destination.kind === 'category' ? destination.categoryId : location.collectionId,
      row: 'promptId' in destination ? promptIdToPromptNavigationRow(destination.promptId)
        : destination.kind === 'category' ? 'category-details' : 'collection-header'
    }, true)
  }

  /** Follows an open prompt's status folder without resizing the accordion. */
  followOpenPromptGroup = (nextMode: PromptCollectionScreenMode): void => {
    this.view.selectedMode = nextMode
    this.rememberScreenMode()
  }

  /** Shows a finalized group at the top, or returns from a hidden group to the latest visible one. */
  setFinalStatusGroupShown = (groupId: PromptStatusFolderId, isShown: boolean): void => {
    this.shownFinalStatusGroups[groupId] = isShown
    if (isShown) {
      this.view.scrollTopByMode[groupId] = 0
      this.setScreenMode(groupId as PromptCollectionScreenMode)
    } else if (this.screenMode === groupId) {
      /** Most recent visible destination replaces the hidden status group. */
      const returnMode = this.view.modeHistory.find((mode) => mode !== groupId &&
        (PROMPT_STATUS_FOLDER_REGISTRY[mode].ordering === 'category' || this.shownFinalStatusGroups[mode])) ?? PromptCollectionScreenMode.Active
      this.setScreenMode(returnMode as PromptCollectionScreenMode)
    }
  }

  /** Keeps visit order without duplicate status entries. */
  private rememberScreenMode(): void {
    this.view.modeHistory = [this.screenMode, ...this.view.modeHistory.filter((mode) => mode !== this.screenMode)]
  }
}

/** Settings tree highlight, collapse state, and scroll requests shared with the settings screen. */
export class SettingsSidebarModeData {
  /** Highlighted settings tree entry, set by a tree click and cleared by user scrolling. */
  selectedRowId = $state<string | null>(null)
  /** Collapsed sections, seeded from the window layout that this mode autosaves. */
  collapsedSectionIds = $state([...getWindowUiState().settingsCollapsedSectionIds])
  /** Settings screen scroll requests for one tree entry, or for the screen's top when the row is null. */
  readonly scrollRequests = createConsumableRequestCoordinator<{ rowId: string | null }>()
  /** Whether every section is collapsed, which turns the button bar's toggle into Expand All. */
  readonly areAllSectionsCollapsed = $derived(
    settingsTreeSections.every((section) => this.collapsedSectionIds.includes(section.id))
  )

  /** Expands or collapses one section and autosaves the collapsed section list. */
  setSectionExpanded = (sectionId: string, isExpanded: boolean): void => {
    this.collapsedSectionIds = isExpanded
      ? this.collapsedSectionIds.filter((id) => id !== sectionId)
      : [...this.collapsedSectionIds, sectionId]
    setSettingsCollapsedSectionIdsWithAutosave(this.collapsedSectionIds)
  }

  /** Expands or collapses every section and autosaves the collapsed section list. */
  setAllSectionsExpanded = (isExpanded: boolean): void => {
    this.collapsedSectionIds = isExpanded ? [] : settingsTreeSections.map((section) => section.id)
    setSettingsCollapsedSectionIdsWithAutosave(this.collapsedSectionIds)
  }

  /** Clears the tree highlight and scrolls the settings screen to its top. */
  goToTop = (): void => {
    this.selectedRowId = null
    this.scrollRequests.request({ rowId: null })
  }

  /** Highlights a tree entry and scrolls the settings screen to it. */
  selectRow = (rowId: string): void => {
    this.selectedRowId = rowId
    this.scrollRequests.request({ rowId })
  }
}

/** Sidebar identity and its owning navigation state. */
export type SidebarMode =
  | { id: SidebarModeId.Collection; data: CollectionSidebarModeData }
  | { id: SidebarModeId.Settings; data: SettingsSidebarModeData }

/** Creates the fixed settings mode; collection modes belong to individual tabs. */
export const createSidebarModes = () => ({
  [SidebarModeId.Settings]: { id: SidebarModeId.Settings, data: new SettingsSidebarModeData() }
}) satisfies Record<SidebarModeId.Settings, SidebarMode>
