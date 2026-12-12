<script lang="ts">
  import ManageProjectsDialog from '@renderer/features/projects/ManageProjectsDialog.svelte'
  import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
  import { produce } from 'immer'
  import { tick, untrack } from 'svelte'
  import { clearLibraryMonacoModels } from '@renderer/common/Monaco'
  import { useLiveQuery } from '@tanstack/svelte-db'
  import { SvelteMap, SvelteSet } from 'svelte/reactivity'
  import ResizableSidebar from '@renderer/features/sidebar/ResizableSidebar.svelte'
  import AppSidebar from '@renderer/features/sidebar/AppSidebar.svelte'
  import WindowsTitleBar from '@renderer/features/window/WindowsTitleBar.svelte'
  import AppOverlays from './AppOverlays.svelte'
  import { getRuntimeConfig, isDevOrPlaywrightEnvironment } from './runtimeConfig'
  import TestScreen from '../features/dev-tools/TestScreen.svelte'
  import HomeScreen from '@renderer/features/home/HomeScreen.svelte'
  import WelcomeDialog from '@renderer/features/home/WelcomeDialog.svelte'
  import MockupsScreen from '@renderer/features/mockups/MockupsScreen.svelte'
  import { hasMockup } from '@renderer/features/mockups/mockupCatalog'
  import { screens, type ScreenId } from './screens'
  import PromptCollectionScreen from '../features/prompt-collections/PromptCollectionScreen.svelte'
  import SinglePromptScreen from '../features/prompt-collections/SinglePromptScreen.svelte'
  import SettingsScreen from '../features/settings/SettingsScreen.svelte'
  import NewTabScreen from '@renderer/features/new-tab/NewTabScreen.svelte'
  import {
    CollectionSidebarModeData,
    setTabStateContext,
    createSidebarModes,
    SidebarModeId,
    type SidebarMode
  } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import type { LibrarySelectionResult } from '@renderer/features/library/types'
  import { systemSettingsCollection } from '@renderer/data/Collections/SystemSettingsCollection'
  import { userPersistenceCollection } from '@renderer/data/Collections/UserPersistenceCollection'
  import { libraryUiStateCollection, closedCollectionState, getWindowUiState } from '@renderer/data/Collections/LibraryUiStateCollection'
  import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
  import { setSystemSettingsContext, type SystemSettingsContext } from './systemSettingsContext'
  import { createLiveCollections, setLiveCollectionsContext } from './liveCollectionsContext'
  import {
    getSelectedLibraryId,
    setSelectedLibraryId
  } from '@renderer/app/librarySelection.svelte.ts'
  import { syncLastLibraryPath } from '@renderer/data/Mutations/UserPersistenceMutations'
  import { saveWindowTabs, readTab } from '@renderer/data/Mutations/LibraryUiStateMutations'
  import {
    setAppSidebarExpandedWithAutosave,
    setApplicationNavigationWithAutosave,
    setAppSidebarWidthWithAutosave
  } from '@renderer/data/UiState/autosave/UserPersistenceAutosave.svelte.ts'
  import { loadLibraryByPath } from '@renderer/data/Queries/LibraryQuery'
  import {
    closeLibrary as closeLibraryMutation,
    createLibrary,
    recordLibraryOpen,
    renameLibrary
  } from '@renderer/data/Mutations/LibraryMutations'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import {
    setLibrarySelectionContext,
    type LibrarySelectionContext
  } from './LibrarySelectionContext'
  import {
    createPromptNavigationContextValue,
    promptNavigationRowToPersistedEntryId,
    setPromptNavigationContext
  } from './PromptNavigationContext.svelte.ts'
  import { flushAllAutosaves } from '@renderer/data/UiState/autosave/AutosaveFlushes.svelte.ts'
  import { captureRegisteredMonacoViewStates } from '@renderer/features/prompt-editor/MonacoViewStateRegistry'
  import { flushMonacoDisposals } from '@renderer/features/prompt-editor/monacoDisposalQueue'
  import { createCollectionViewState, createLibraryTab, pruneCollectionTabViews, type ClosedCollection, type LibraryTab } from '@shared/domain/ui-state/TabSession'
  import { getPromptCollectionCategoryIds } from '@shared/domain/prompt-collection/PromptCollection'
  import {
    USER_PERSISTENCE_ID,
    type WorkTab
  } from '@shared/domain/user-persistence/UserPersistence'
  import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
  import { getPromptDisplayTitle } from '@shared/domain/prompt/promptFallbackTitle'
  import { getStandaloneNoteIds, type StandaloneNote } from '@shared/domain/note/Note'
  import type { SystemSettings } from '@shared/domain/settings/SystemSettings'
  import { compactGuid } from '@shared/utilities/compactGuid'
  import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
  import AppUpdatesPopup from '@renderer/features/updates/AppUpdatesPopup.svelte'
  import { createAppUpdates } from '@renderer/features/updates/appUpdates.svelte'

  type PromptCollectionScreenHandle = {
    openDeletePromptCollectionDialog: (promptCollectionId: string) => void
  }

  const runtimeConfig = getRuntimeConfig()
  /** Only the main window owns application screens and library lifecycle actions. */
  const isMainWindow = runtimeConfig.windowId === MAIN_WINDOW_ID
  const isDevMode = isDevOrPlaywrightEnvironment()
  const baseWindowTitle = 'Cthulhu Prompt'
  const executionFolderName = runtimeConfig.executionFolderName
  const systemSettingsQuery = useLiveQuery((q) =>
    q.from({ settings: systemSettingsCollection }).findOne()
  ) as { data: SystemSettings }
  const systemSettings: SystemSettingsContext = {
    get promptFontSize() {
      return systemSettingsQuery.data.promptFontSize
    },
    get promptEditorMinLines() {
      return systemSettingsQuery.data.promptEditorMinLines
    },
    get promptEditorMaxLines() {
      return systemSettingsQuery.data.promptEditorMaxLines
    },
    /** Shares the persisted note line reservation with every editor. */
    get attachedNoteReservedLines() {
      return systemSettingsQuery.data.attachedNoteReservedLines
    },
    get showLineNumbers() {
      return systemSettingsQuery.data.showLineNumbers
    },
    /** Exposes the current creation focus preference to prompt and workflow editors. */
    get newPromptFocus() {
      return systemSettingsQuery.data.newPromptFocus
    },
    /** Keeps the shared settings context consistent with the persisted settings shape. */
    get automaticUpdates() {
      return systemSettingsQuery.data.automaticUpdates
    },
    /** Keeps the shared settings context consistent with the persisted settings shape. */
    get updateChannel() {
      return systemSettingsQuery.data.updateChannel
    }
  }
  const librarySelection: LibrarySelectionContext = {
    get selectedLibraryId() {
      return getSelectedLibraryId()
    }
  }
  const promptNavigation = createPromptNavigationContextValue()
  const windowControls = window.windowControls
  /** Returns the startup-loaded user persistence singleton. */
  const getUserPersistence = () => userPersistenceCollection.get(USER_PERSISTENCE_ID)!
  const appSidebarDefaultWidthPx = getWindowUiState().appSidebarWidthPx
  /** Startup decision retained while library restoration updates preferences. */
  const needsWelcome = isMainWindow && !getUserPersistence().hasShownWelcome
  /** Welcome visibility shared with Home after startup restoration completes. */
  let showWelcomeDialog = $state(false)
  /** Home's open-failure dialog visibility, raised here when a double-clicked library fails. */
  let showLibraryOpenErrorDialog = $state(false)
  /** Failure details shown by Home's open-failure dialog. */
  let libraryOpenErrorText = $state('')
  /** Restores the user's expansion preference for screens that provide a sidebar. */
  let sidebarExpanded = $state(getWindowUiState().appSidebarExpanded)

  /** App-lifetime live queries shared by every screen, so switching screens mounts no queries of its own. */
  const liveCollections = createLiveCollections()
  const libraryQuery = liveCollections.libraries
  const promptCollectionQuery = liveCollections.promptCollections
  /** Prompts and workflows whose titles name work tabs with a prompt open. */
  const promptQuery = liveCollections.prompts
  /** Loaded note identities preserve valid attached-editor locations during deletion cleanup. */
  const noteQuery = liveCollections.notes
  const promptWorkflowQuery = liveCollections.promptWorkflows

  setLiveCollectionsContext(liveCollections)
  setSystemSettingsContext(systemSettings)
  setLibrarySelectionContext(librarySelection)
  setPromptNavigationContext(() => selectedWorkTab?.mode.navigation ?? promptNavigation)
  setTabStateContext(() => selectedWorkTab?.mode)

  let activeScreen = $state<ScreenId>('home')
  /** One open work tab and the collection state it shows; it shows its New Tab screen while no collection is selected. */
  type OpenWorkTab = { id: string; mode: CollectionSidebarModeData }
  /** Builds a work tab showing its New Tab screen. */
  const createWorkTab = (record: LibraryTab): OpenWorkTab => {
    /** The callback closes this specific tab even when it is in the background. */
    const tab: OpenWorkTab = { id: record.id, mode: new CollectionSidebarModeData(record, () => rememberClosedCollection(tab)) }
    return tab
  }
  /** Describes a work tab on its New Tab screen to the title bar and to persistence. */
  const toNewTab = (id: string): WorkTab => ({ id, title: 'New Tab', screen: 'new-tab' })
  /** Open work tabs in display order, restored from the library session. */
  let workTabs = $state<OpenWorkTab[]>([])
  /** Open indicators include single-prompt tabs as well as collection views. */
  const openCollectionIds = $derived(workTabs.flatMap((tab) => tab.mode.collectionId ?? []))
  /** Other windows share collection identities independently of private tab autosaves. */
  let otherOpenCollectionIds = $state.raw<string[]>([])
  /** Locations captured during a tab transition are submitted alongside the next membership snapshot. */
  const pendingClosed = new SvelteMap<string, ClosedCollection>()
  /** Deleted collections have no remaining reopening location. */
  const removedClosed = new SvelteSet<string>()
  /** Library replacement must not autosave the intermediate empty tab list. */
  let restoringSession = $state(false)
  /** Work tab whose screen is shown while the work tab screen is active. */
  let selectedWorkTabId = $state<string | null>(null)
  /** Selected work tab, or undefined while another screen is active. */
  const selectedWorkTab = $derived(
    activeScreen === 'work-tab' ? workTabs.find((tab) => tab.id === selectedWorkTabId) : undefined
  )
  /** Work tabs as the title bar shows them: a collection tab is named after its open prompt, else its collection. */
  const titleBarWorkTabs = $derived(workTabs.map((tab): WorkTab => {
    /** Collection the tab shows, absent on its New Tab screen. */
    const collection = selectedLibraryPromptCollections.find((candidate) => candidate.id === tab.mode.collectionId)
    if (!collection) return toNewTab(tab.id)
    /** Prompt, workflow, or standalone note open in the tab's single-prompt editor, if any. */
    const openPrompt = tab.mode.openPromptId
      ? [...promptQuery.data, ...promptWorkflowQuery.data, ...noteQuery.data.filter((note): note is StandaloneNote => note.kind === 'standalone')]
          .find((content) => content.id === tab.mode.openPromptId)
      : undefined
    return {
      id: tab.id,
      title: openPrompt ? getPromptDisplayTitle(openPrompt) : collection.displayName,
      screen: `${collection.kind}-collection`
    }
  }))
  /** Selected title bar tab: the shown work tab or fixed screen. */
  const selectedTabId = $derived(
    activeScreen === 'work-tab' ? selectedWorkTabId : activeScreen
  )
  /** Shared sidebar modes, created once so each mode's data survives screen switches. */
  const sidebarModes = createSidebarModes()
  /** Sidebar mode displayed beside the active screen; a work tab shows its collection mode only while a collection is open. */
  const activeSidebarMode = $derived.by((): SidebarMode | null => {
    const modeId = screens[activeScreen].sidebarMode
    if (modeId === SidebarModeId.Collection) {
      /** Collection shown by the selected work tab, absent on its New Tab screen. */
      const collection = selectedLibraryPromptCollections.find(
        (candidate) => candidate.id === selectedWorkTab?.mode.collectionId
      )
      return collection ? { id: modeId, title: collection.displayName, data: selectedWorkTab!.mode } : null
    }
    return modeId === null ? null : sidebarModes[modeId]
  })
  /** Screens without a sidebar always use the collapsed layout, including programmatic navigation. */
  const isAppSidebarExpanded = $derived(activeSidebarMode !== null && sidebarExpanded)
  let selectedMockupId = $state<string | null>(getWindowUiState().selectedMockupId)
  const selectedLibrary = $derived.by(() => {
    const selectedLibraryId = getSelectedLibraryId()

    for (const library of libraryQuery.data) {
      if (library?.id === selectedLibraryId) {
        return library
      }
    }

    return null
  })
  const libraryPath = $derived(selectedLibrary?.libraryPath ?? null)
  const selectedLibraryPromptCollections = $derived.by(() => {
    if (!selectedLibrary) {
      return []
    }

    const promptCollectionById = new SvelteMap<string, PromptCollection>()
    for (const promptCollection of promptCollectionQuery.data) {
      if (promptCollection) {
        promptCollectionById.set(promptCollection.id, promptCollection)
      }
    }

    return getLibraryCollectionEntries(selectedLibrary)
      .map((entry) => entry.id)
      .map((promptCollectionId) => promptCollectionById.get(promptCollectionId))
      .filter((promptCollection): promptCollection is PromptCollection => promptCollection !== undefined)
  })
  const libraryPromptCount = $derived.by(() => {
    const promptIds = new SvelteSet<string>()
    for (const promptCollection of selectedLibraryPromptCollections) {
      for (const promptId of getMarkdownContentIds(promptCollection)) {
        promptIds.add(promptId)
      }
    }

    return promptIds.size
  })
  const libraryPromptCollectionCount = $derived(selectedLibraryPromptCollections.length)
  /** Welcome targets the first task collection named My Tasks in library order. */
  const myTasks = $derived(selectedLibraryPromptCollections.find(
    (collection) => collection.kind === 'prompt' && collection.displayName === 'My Tasks'
  ))
  /** Mounted prompt-collection screen used for sidebar actions owned by that screen. */
  let promptCollectionScreen = $state<PromptCollectionScreenHandle | null>(null)
  /** Shell-owned project management opened from the New Tab screen. */
  let manageProjectsDialog = $state<ManageProjectsDialog | null>(null)
  const isLibraryReady = $derived(Boolean(selectedLibrary))
  let libraryActionCount = $state(0)
  const isLibraryLoading = $derived(libraryActionCount > 0)
  type StartupRestorePhase = 'pending' | 'restoring' | 'ready'
  let startupRestorePhase = $state<StartupRestorePhase>('pending')
  /** Startup library restoration, covered by the full-screen loading overlay until it finishes. */
  const isStartupRestoring = $derived(startupRestorePhase !== 'ready')
  /** Native pickers and Welcome follow-up actions defer unsolicited update notifications. */
  let homeWorkflowBusy = $state(false)
  /** Only the main window subscribes to update notifications. */
  const updater = isMainWindow ? createAppUpdates(
    () => !isStartupRestoring && !showWelcomeDialog && !homeWorkflowBusy && !isLibraryLoading
  ) : null
  /** Title bar toggle that anchors the updater popup and is never treated as an outside press. */
  let updatesButton = $state<HTMLButtonElement>()
  const windowTitle = $derived(
    isDevMode && executionFolderName
      ? `${baseWindowTitle} — ${executionFolderName}`
      : baseWindowTitle
  )
  const isWindows = window.electron?.process?.platform === 'win32'

  const extractErrorMessage = (error: unknown): string | undefined =>
    error instanceof Error ? error.message : typeof error === 'string' ? error : undefined

  const beginLibraryAction = () => {
    libraryActionCount += 1
  }

  const endLibraryAction = () => {
    libraryActionCount -= 1
  }

  /** Captures the visible row and Monaco positions before a tab leaves its mounted screen. */
  const captureTabState = (tab = selectedWorkTab): void => {
    captureRegisteredMonacoViewStates()
    if (!tab || tab.mode.openPromptId) return
    /** Selection coordinator belongs to the departing tab. */
    const navigation = tab.mode.navigation
    if (navigation.contentOwnerId && navigation.selectedRow) {
      tab.mode.view.contentOwnerId = navigation.contentOwnerId
      tab.mode.view.selectedEntryId = promptNavigationRowToPersistedEntryId(navigation.selectedRow)
    }
  }

  /** Saves only the last closing collection view; single-prompt tabs are not open collection views. */
  const rememberClosedCollection = (tab: OpenWorkTab): void => {
    captureTabState(tab)
    /** Only the final nonsingle view updates this collection's remembered position. */
    const collectionId = tab.mode.collectionId
    if (!collectionId || tab.mode.openPromptId || workTabs.some((other) => other.id !== tab.id && other.mode.collectionId === collectionId && !other.mode.openPromptId)) return
    pendingClosed.set(collectionId, {
      id: collectionId, libraryId: tab.mode.record.libraryId, view: $state.snapshot(tab.mode.view),
      singlePromptEditorViewStates: $state.snapshot(tab.mode.record.singlePromptEditorViewStates)
    })
  }

  /** Queues the complete library session through the existing authoritative autosave flow. */
  const saveTabSession = (): void => {
    /** Session writes always belong to the currently loaded library. */
    const libraryId = getSelectedLibraryId()
    if (!libraryId || restoringSession) return
    /** Observe the serializable tab fields without subscribing to optimistic persistence. */
    const tabs = workTabs.map((tab) => $state.snapshot(tab.mode.record))
    /** Only membership and selection belong to the window. */
    const session = { libraryId, windowId: runtimeConfig.windowId, tabIds: tabs.map((tab) => tab.id), selectedTabId: selectedTabId ?? 'home' }
    untrack(() => saveWindowTabs(session, tabs, [...pendingClosed.values()], [...removedClosed]))
    pendingClosed.clear()
    removedClosed.clear()
  }

  /** Saves the current library before releasing its data and navigation caches. */
  const closeSelectedLibrary = async (): Promise<void> => {
    captureTabState()
    saveTabSession()
    restoringSession = true
    try {
      await closeLibraryMutation()
    } finally {
      restoringSession = false
    }
    workTabs = []
    pendingClosed.clear()
    removedClosed.clear()
    selectedWorkTabId = null
    activeScreen = 'home'
    promptNavigation.clear()
    // Side effect: let library editors unmount before releasing their Monaco models.
    await tick()
    flushMonacoDisposals()
    await clearLibraryMonacoModels()
  }

  /** Extra windows join the live library without changing the remembered path or open time. */
  const loadLibrarySelection = async (path: string): Promise<void> => {
    if (path === libraryPath) return
    if (getSelectedLibraryId()) await closeSelectedLibrary()
    /** The loader returns the private session belonging to this renderer. */
    const libraryId = await loadLibraryByPath(path)
    setSelectedLibraryId(libraryId)
    await restoreLibraryScreenFromPersistence()
    if (!isMainWindow) return
    await syncLastLibraryPath(path)
    // Startup restores and manual selections both reach this point after the library opens.
    await runIpcBestEffort(() => recordLibraryOpen(libraryId))
    await windowControls.restoreWindows()
  }

  /** Restores this library's tabs and selected screen for every library-opening route. */
  const restoreLibraryScreenFromPersistence = async (): Promise<void> => {
    /** Each mounted tab receives its own mutable copy of the loaded location. */
    const session = libraryUiStateCollection.get(runtimeConfig.windowId)!
    restoringSession = true
    workTabs = session.tabIds.map((id) => createWorkTab(globalThis.structuredClone(readTab(id))))
    /** A saved fixed-screen selection has no matching work tab. */
    const tab = workTabs.find((candidate) => candidate.id === session.selectedTabId)
    selectedWorkTabId = tab?.id ?? null
    activeScreen = tab ? 'work-tab' : session.selectedTabId in screens ? session.selectedTabId as ScreenId : 'home'
    if (screens[activeScreen].devOnly && !isDevMode) activeScreen = 'home'
    if (selectedMockupId && !hasMockup(selectedMockupId)) selectedMockupId = null
    // Let restored components mount before autosaving their locations.
    await tick()
    restoringSession = false
  }

  const isLibraryMissingError = (message?: string): boolean => {
    return message === 'Invalid library path'
  }

  const restoreLibraryFromPersistence = async (): Promise<void> => {
    const lastLibraryPath = getUserPersistence().lastLibraryPath

    if (!lastLibraryPath) {
      return
    }

    if (!isMainWindow) return loadLibrarySelection(lastLibraryPath)

    const selectionResult = await selectLibrary(lastLibraryPath)
    if (selectionResult.success) return

    if (isLibraryMissingError(selectionResult.message)) {
      await syncLastLibraryPath(null)
      console.error('Failed to restore last library. Cleared persisted path.', {
        libraryPath: lastLibraryPath,
        error: selectionResult.message
      })
      return
    }

    activeScreen = 'home'
    libraryOpenErrorText = selectionResult.message
    showLibraryOpenErrorDialog = true
    console.error('Failed to restore last library.', {
      libraryPath: lastLibraryPath,
      error: selectionResult.message
    })
  }

  const selectLibrary = async (path: string): Promise<LibrarySelectionResult> => {
    beginLibraryAction()

    try {
      await loadLibrarySelection(path)
      return { success: true }
    } catch (error) {
      const message = extractErrorMessage(error)
      const libraryMissing = isLibraryMissingError(message)
      // A failed outgoing save leaves that library and its windows intact.
      if (getSelectedLibraryId() && libraryPath === path) await runIpcBestEffort(closeSelectedLibrary)
      return {
        success: false,
        message: libraryMissing
          ? 'Invalid library path'
          : (message ?? 'Failed to open library')
      }
    } finally {
      endLibraryAction()
    }
  }

  /** Create opens the new file. Rename updates the live library in every window. */
  const saveLibrary = async (
    save: () => Promise<{ path: string } | void>
  ): Promise<LibrarySelectionResult> => {
    beginLibraryAction()

    try {
      /** Only a new library requires a session switch. */
      const created = await save()
      return created ? await selectLibrary(created.path) : { success: true }
    } catch (error) {
      return { success: false, message: extractErrorMessage(error) ?? 'Failed to save library' }
    } finally {
      endLibraryAction()
    }
  }

  const closeLibrary = async (): Promise<void> => {
    beginLibraryAction()

    try {
      await runIpcBestEffort(async () => {
        await closeSelectedLibrary()
        await syncLastLibraryPath(null)
      })
    } finally {
      endLibraryAction()
    }
  }

  // Side effect: restore the previous library once from the bootstrap-loaded user persistence.
  $effect(() => {
    if (startupRestorePhase !== 'pending') {
      return
    }

    startupRestorePhase = 'restoring'
    void (async () => {
      try {
        await restoreLibraryFromPersistence()
        if (isMainWindow && !getSelectedLibraryId()) {
          /** Fixed screens can also restore without an open library. */
          const savedScreen = getWindowUiState().selectedTabId
          activeScreen = savedScreen && savedScreen in screens && savedScreen !== 'work-tab' ? savedScreen as ScreenId : 'home'
        }
      } catch (error) {
        console.error('Failed to restore library from user persistence.', error)
      } finally {
        startupRestorePhase = 'ready'
        showWelcomeDialog = needsWelcome
      }
    })()
  })

  // Side effect: listen before reporting our tabs so the initial reply includes every peer.
  $effect(() => windowControls.onOtherOpenCollections((ids) => { otherOpenCollectionIds = ids }))

  // Side effect: publish navigation immediately, independent of the tab save debounce.
  $effect(() => {
    if (!isStartupRestoring && !restoringSession) windowControls.setOpenCollections(openCollectionIds)
  })

  // Side effect: persist each tab's location, search, and access order once restoration completes.
  $effect(() => {
    if (startupRestorePhase !== 'ready' || restoringSession) return
    saveTabSession()
  })

  // Side effect: deletions release tab views and last-closed snapshots; domain deletions leave the saved session to this repair.
  $effect(() => {
    if (!getSelectedLibraryId() || restoringSession) return
    /** Current collection identities exclude deleted or externally removed collections. */
    const ids = new SvelteSet(selectedLibraryPromptCollections.map((collection) => collection.id))
    for (const tab of workTabs) {
      if (tab.mode.collectionId && !ids.has(tab.mode.collectionId)) untrack(() => {
        pendingClosed.delete(tab.mode.collectionId!)
        tab.mode.record.collectionId = null
        tab.mode.clear()
      })
    }
    /** After content removal, repair only affected shared locations. */
    for (const { id } of closedCollectionState.toArray) if (!ids.has(id)) removedClosed.add(id)
    for (const collection of selectedLibraryPromptCollections) {
      /** Ownership is available in collection summaries even when no editor has been loaded. */
      const categoryIds = getPromptCollectionCategoryIds(collection)
      /** Current content and standalone note IDs repair single-prompt tabs and retained row selections after deletion. */
      const contentIds = [...getMarkdownContentIds(collection), ...getStandaloneNoteIds(collection)]
      /** Notes are loaded with the library before its tab session is restored. */
      const noteIds = noteQuery.data.map((note) => note.id)
      untrack(() => {
        pruneCollectionTabViews({ tabs: workTabs.map((tab) => tab.mode.record) }, collection.id, categoryIds, contentIds, noteIds)
        /** Preserve closed locations unless this content change invalidates a saved reference. */
        const saved = pendingClosed.get(collection.id) ?? closedCollectionState.get(collection.id)
        if (!saved) return
        /** Keep virtual collection properties out of the nested IPC command. */
        const closed = { id: saved.id, libraryId: saved.libraryId, view: saved.view, singlePromptEditorViewStates: saved.singlePromptEditorViewStates }
        /** Unchanged snapshots retain their original identity. */
        const repaired = produce(closed, (draft) => pruneCollectionTabViews({ tabs: [], closed: draft }, collection.id, categoryIds, contentIds, noteIds))
        if (repaired !== closed) pendingClosed.set(collection.id, repaired)
      })
    }
    untrack(() => {
      if (pendingClosed.size || removedClosed.size) saveTabSession()
    })
  })

  // Side effect: keep the browser window title in sync with dev mode state.
  $effect(() => {
    document.title = windowTitle
  })

  // Side effect: fixed-screen selection and mockup selection also work without a library.
  $effect(() => {
    if (!isMainWindow || startupRestorePhase !== 'ready') return
    /** Without a library, the application falls back to Home instead of a work tab. */
    const screen = activeScreen === 'work-tab' ? 'home' : activeScreen
    /** Fixed screen choices stay with the window across library switches. */
    const mockupId = selectedMockupId
    untrack(() => setApplicationNavigationWithAutosave(screen, mockupId))
  })

  // Side effect: flush pending autosaves before allowing the main process to close the window.
  $effect(() => {
    if (isStartupRestoring) return
    const unsubscribe = windowControls.onCloseRequested(() => {
      void (async () => {
        captureTabState()
        saveTabSession()
        await flushAllAutosaves()
        await windowControls.confirmClose().catch((error) => console.error('Failed to save window state before closing.', error))
      })()
    })

    return () => {
      unsubscribe()
    }
  })

  /** Selects a fixed screen after capturing the departing tab. */
  const navigateToScreen = (screen: ScreenId): void => {
    if (screens[screen].devOnly && !isDevMode) return
    if (screens[screen].requiresLibrary && !isLibraryReady) return
    captureTabState()
    selectedWorkTabId = null
    activeScreen = screen
  }

  /** Applies and saves the sidebar expansion preference shared by Settings and collection tabs. */
  const setSidebarExpanded = (expanded: boolean): void => {
    sidebarExpanded = expanded
    setAppSidebarExpandedWithAutosave(expanded)
  }

  /** Switches screens and opens the sidebar; re-clicking the selected screen does nothing. */
  const activateFixedScreen = (screen: ScreenId): void => {
    if (screen === selectedTabId) return

    navigateToScreen(screen)
    setSidebarExpanded(true)
  }

  /** Selects a work tab, which shows its New Tab, collection, or single-prompt screen. */
  const selectWorkTab = (tabId: string): void => {
    /** Switching to a collection exposes its sidebar; repeated selection preserves the preference. */
    const changedTab = selectedTabId !== tabId
    navigateToScreen('work-tab')
    selectedWorkTabId = tabId
    /** Selected tab receives the next access-order value. */
    const tab = workTabs.find((candidate) => candidate.id === tabId)!
    if (changedTab && tab.mode.collectionId) {
      setSidebarExpanded(true)
    }
    tab.mode.record.lastAccessed = Math.max(0, ...workTabs.map((candidate) => candidate.mode.record.lastAccessed)) + 1
  }

  /** Appends a New Tab after every open tab and selects it. */
  const addWorkTab = (): void => {
    /** Fresh tabs intentionally inherit no search or viewport state. */
    const tab = createWorkTab(createLibraryTab(compactGuid(globalThis.crypto.randomUUID()), getSelectedLibraryId()!))
    workTabs = [...workTabs, tab]
    selectWorkTab(tab.id)
  }

  /** Opens an independent collection view, seeded from the latest eligible tab or last closed location. */
  const openCollectionInWorkTab = (collectionId: string): void => {
    /** The selected New Tab becomes this independent collection view. */
    const tab = selectedWorkTab!
    /** Most recently accessed collection view supplies the starting location; single prompts are excluded. */
    const source = workTabs.filter((other) => other.id !== tab.id && other.mode.collectionId === collectionId && !other.mode.openPromptId)
      .sort((left, right) => right.mode.record.lastAccessed - left.mode.record.lastAccessed)[0]
    /** Other windows contribute their last close without exposing their active tabs. */
    const location = source?.mode.record ?? pendingClosed.get(collectionId) ?? closedCollectionState.get(collectionId)
    tab.mode.record.view = globalThis.structuredClone($state.snapshot(location?.view ?? createCollectionViewState()))
    tab.mode.record.singlePromptEditorViewStates = globalThis.structuredClone($state.snapshot(location?.singlePromptEditorViewStates ?? {}))
    tab.mode.record.collectionId = collectionId
    tab.mode.record.openPromptId = null
    tab.mode.record.lastAccessed = Math.max(0, ...workTabs.map((other) => other.mode.record.lastAccessed)) + 1
    setSidebarExpanded(true)
  }

  /** Reuses a My Tasks collection tab, opens the collection, or leaves a new tab ready to pick one. */
  const openWelcomeTab = (): void => {
    /** A full-screen prompt tab keeps its independent editor location. */
    const existing = myTasks && workTabs.find((tab) => tab.mode.collectionId === myTasks.id && !tab.mode.openPromptId)
    if (existing) {
      selectWorkTab(existing.id)
      return
    }
    addWorkTab()
    if (myTasks) openCollectionInWorkTab(myTasks.id)
  }

  /** Closes a work tab; closing the selected tab selects its right neighbour, else its left, else Home. */
  const closeWorkTab = (tabId: string): void => {
    // The window close transaction saves the final location and removes the entire session.
    if (!isMainWindow && workTabs.length === 1) {
      void windowControls.close()
      return
    }
    /** Selection is read before removal, which would otherwise fall back to Home. */
    const closingTab = workTabs.find((tab) => tab.id === tabId)!
    rememberClosedCollection(closingTab)
    const wasSelected = selectedTabId === tabId
    /** Position the right neighbour moves into once the tab is removed. */
    const index = workTabs.findIndex((tab) => tab.id === tabId)
    workTabs = workTabs.filter((tab) => tab.id !== tabId)
    /** Right neighbour, or the left one when the closed tab was rightmost; Home is selected without either. */
    const nextTab = workTabs[index] ?? workTabs[index - 1]
    if (!wasSelected) return
    if (nextTab) selectWorkTab(nextTab.id)
    else navigateToScreen('home')
  }

  /** Moves a dragged work tab into the given display slot; the tab state effect saves the new order. */
  const moveWorkTab = (tabId: string, index: number): void => {
    /** Tabs other than the dragged one, in display order. */
    const otherTabs = workTabs.filter((tab) => tab.id !== tabId)
    workTabs = [...otherTabs.slice(0, index), workTabs.find((tab) => tab.id === tabId)!, ...otherTabs.slice(index)]
  }

  /** Returns the selected tab from a single prompt to its collection. */
  const navigateToScreenCollection = (): void => { selectedWorkTab?.mode.closeOpenPrompt() }

  /** Navigates to the selected collection and opens its screen-owned deletion flow after it mounts. */
  const requestSelectedPromptCollectionDelete = (promptCollectionId: string): void => {
    if (!selectedLibraryPromptCollections.some((collection) => collection.id === promptCollectionId)) return
    navigateToScreenCollection()
    // Side effect: wait for navigation to mount the selected collection screen before opening its dialog.
    void (async () => {
      await tick()
      promptCollectionScreen?.openDeletePromptCollectionDialog(promptCollectionId)
    })()
  }
</script>

<!-- Single-prompt or collection screen for a work tab's collection state, which must have a
     collection selected; deleting that collection calls onPromptCollectionDeleted. -->
{#snippet collectionScreen(modeData: CollectionSidebarModeData, onPromptCollectionDeleted: () => void)}
  {#if modeData.openPromptId}
    {#key `${modeData.record.id}:${modeData.collectionId}:${modeData.openPromptId}`}
      <SinglePromptScreen sidebarModeData={modeData} />
    {/key}
  {:else}
    {#key `${modeData.record.id}:${modeData.collectionId}:${modeData.screenMode}`}
      <PromptCollectionScreen bind:this={promptCollectionScreen} sidebarModeData={modeData} {onPromptCollectionDeleted} />
    {/key}
  {/if}
{/snippet}

<div class="flex h-screen w-full flex-col">
  {#if isWindows}
    <WindowsTitleBar {isMainWindow} {selectedTabId} workTabs={titleBarWorkTabs} canAddWorkTab={isLibraryReady}
      canOpenWindow={isLibraryReady && !isLibraryLoading && !isStartupRestoring} {isDevMode} {executionFolderName} onNavigate={activateFixedScreen}
      hasSidebar={activeSidebarMode !== null} {isAppSidebarExpanded} onToggleSidebar={() => setSidebarExpanded(!sidebarExpanded)}
      onSelectWorkTab={selectWorkTab} onAddWorkTab={addWorkTab} onCloseWorkTab={closeWorkTab} onMoveWorkTab={moveWorkTab}
      bind:updatesButton updatesOpen={updater?.updates.open ?? false} updateAvailable={updater?.updates.snapshot?.hasUpdate ?? false}
      onToggleUpdates={() => {
        if (!updater || updater.updates.snapshot?.status === 'restarting') return
        if (updater.updates.open) updater.dismiss()
        updater.updates.open = !updater.updates.open
      }} />
  {/if}

  <div class="sidebarSurface flex min-h-0 flex-1">
    <ResizableSidebar
      isSidebarVisible={isAppSidebarExpanded}
      defaultWidth={appSidebarDefaultWidthPx}
      minWidth={240}
      maxWidth={400}
      handleTestId="app-sidebar-resize-handle"
      containerClass="min-w-0 flex-1 min-h-0"
      sidebarBorderClass="sidebarFrameBorder border-r"
      onDesiredWidthChange={(nextDesiredWidth) => {
        setAppSidebarWidthWithAutosave(nextDesiredWidth)
      }}
    >
      {#snippet sidebar()}
        {#if activeSidebarMode}
          {#key selectedTabId}
          <AppSidebar
            mode={activeSidebarMode}
            {isLibraryReady}
            {isLibraryLoading}
            onScreenCollectionSelect={navigateToScreenCollection}
            onDeleteSelectedPromptCollection={requestSelectedPromptCollectionDelete}
            onShowAll={() => selectedWorkTab!.mode.clear()}
          />
          {/key}
        {/if}
      {/snippet}

      {#snippet content()}
        <div
          class="mainScreenSurface sidebarFrameBorder bg-background relative flex w-full min-h-0 flex-1 flex-col border-t"
        >
          {#if isMainWindow && activeScreen === 'home'}
            <HomeScreen
              onShowWelcome={() => { showWelcomeDialog = true }}
              bind:showLibraryOpenErrorDialog
              bind:libraryOpenErrorText
              {libraryPath}
              libraryName={selectedLibrary?.libraryName}
              {isLibraryReady}
              {isLibraryLoading}
              promptCount={libraryPromptCount}
              promptCollectionCount={libraryPromptCollectionCount}
              hasWorkTabs={workTabs.length > 0}
              onAddWorkTab={addWorkTab}
              onLibrarySelect={selectLibrary}
              onLibraryCreate={(name, examples) => saveLibrary(() => createLibrary(name, examples))}
              onLibraryRename={(name) => saveLibrary(() => renameLibrary(selectedLibrary!.id, name))}
              onLibraryClear={() => void closeLibrary()}
              onWorkflowBusy={(busy) => { homeWorkflowBusy = busy }}
            />
          {:else if activeScreen === 'settings'}
            <SettingsScreen sidebarModeData={sidebarModes[SidebarModeId.Settings].data} />
          {:else if activeScreen === 'mockups'}
            <MockupsScreen bind:activeMockupId={selectedMockupId} />
          {:else if activeScreen === 'work-tab' && selectedLibrary && selectedWorkTab}
            <!-- The keyed item retains its owning tab through teardown after selection or removal. -->
            {#each [selectedWorkTab] as tab (tab.id)}
            {#if tab.mode.collectionId}
              {@render collectionScreen(tab.mode, tab.mode.clear)}
            {:else}
              <NewTabScreen
                viewState={tab.mode.record.newTab}
                library={selectedLibrary}
                openCollectionIds={[...openCollectionIds, ...otherOpenCollectionIds]}
                onOpenCollection={openCollectionInWorkTab}
                onCreateProject={() => manageProjectsDialog?.openDialog({ createProject: true })}
                onEditProject={(projectId) => manageProjectsDialog?.openDialog({ projectId })}
              />
            {/if}
            {/each}
          {:else if activeScreen === 'test-screen'}
            <TestScreen />
          {/if}
        </div>
      {/snippet}
    </ResizableSidebar>
  </div>
</div>

<ManageProjectsDialog bind:this={manageProjectsDialog} library={selectedLibrary} />

{#if showWelcomeDialog}
  <WelcomeDialog bind:open={showWelcomeDialog}
    action={isLibraryReady ? myTasks ? 'Open My Tasks' : 'Open New Tab' : null}
    onopen={openWelcomeTab} />
{/if}

<AppOverlays {isStartupRestoring} />

{#if updater?.updates.snapshot}
  <AppUpdatesPopup bind:open={updater.updates.open} state={updater.updates.snapshot} trigger={updatesButton}
    onclose={updater.dismiss} ondownload={updater.download} oninstall={updater.install} />
{/if}
