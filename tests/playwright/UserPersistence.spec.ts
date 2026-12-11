import { createCollectionViewState } from '@shared/domain/ui-state/TabSession'
import { rows } from '../helpers/LibraryDatabaseHelpers'
import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { selectedCollectionTitleSelector } from '../helpers/PromptCollectionSelectors'
import { createDeterministicId } from '../fixtures/FixtureIds'
import {
  setupLibraryScenario
} from '../fixtures/LibraryFixtures'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createTestRequestId } from '../helpers/TestRequestId'
import {
  readUserPersistence,
  readSystemSettings,
  runSqlStatement,
  seedLibraryState,
  readLibraryState,
  readTabSession,
  readCollectionView,
  seedUserPersistence,
  seedWindowPersistence,
  seedTabSession
} from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()
const PROMPT_TREE_HOST_SELECTOR = '[data-testid="prompt-tree-active-virtual-window"]'
/** Main prompt-collection virtual viewport used to verify restored reveal positions. */
const PROMPT_COLLECTION_HOST_SELECTOR = '[data-testid="prompt-collection-virtual-window"]'
/** Reading midline, as a fraction of the viewport height, used when restoring a prompt selection. */
const PROMPT_COLLECTION_MIDLINE_RATIO = 0.35
/** Smallest viewport fraction that midline centering leaves above a restored row. */
const PROMPT_COLLECTION_MIDLINE_MINIMUM_TOP_RATIO = 0.1
/** Retained viewport-top offset used when restoring a category selection. */
const PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX = 80
/** Minimum viewport-top offset used when a restored prompt row is too tall. */
const PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX = 20

/** Verifies a restored row uses measured midline centering, or the given fixed bias, with boundary clamping. */
const expectRestoredRowPlacement = async (
  mainWindow: any,
  testHelpers: any,
  rowSelector: string,
  verticalBiasPx?: number
): Promise<void> => {
  await expect
    .poll(async () => {
      const [geometry, scrollTopPx, scrollHeightPx] = await Promise.all([
        mainWindow.evaluate(
          ({ hostSelector, targetSelector }) => {
            const host = document.querySelector<HTMLElement>(hostSelector)
            const target = document.querySelector<HTMLElement>(targetSelector)
            if (!host || !target) return null
            const hostRect = host.getBoundingClientRect()
            const targetRect = target.getBoundingClientRect()
            return {
              topOffsetPx: targetRect.top - hostRect.top,
              rowHeightPx: targetRect.height,
              viewportHeightPx: hostRect.height
            }
          },
          { hostSelector: PROMPT_COLLECTION_HOST_SELECTOR, targetSelector: rowSelector }
        ),
        testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR),
        testHelpers.getVirtualWindowScrollHeight(PROMPT_COLLECTION_HOST_SELECTOR)
      ])
      if (!geometry) return Number.POSITIVE_INFINITY

      /** Top offset that centers the complete restored row in the viewport. */
      const symmetricTopPx = (geometry.viewportHeightPx - geometry.rowHeightPx) / 2
      /** Requested top offset: the fixed bias, or midline centering held at its minimum top ratio. */
      const preferredTopPx =
        verticalBiasPx ??
        Math.max(
          geometry.viewportHeightPx * PROMPT_COLLECTION_MIDLINE_RATIO - geometry.rowHeightPx / 2,
          geometry.viewportHeightPx * PROMPT_COLLECTION_MIDLINE_MINIMUM_TOP_RATIO
        )
      /** Top offset expected after the symmetric fit and the minimum top offset. */
      const effectiveTopPx = Math.max(
        PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX,
        Math.min(preferredTopPx, symmetricTopPx)
      )
      /** Stable row offset reconstructed from the current virtual scroll position. */
      const rowOffsetPx = scrollTopPx + geometry.topOffsetPx
      /** Maximum scroll position used to reproduce document-boundary clamping. */
      const maxScrollTopPx = Math.max(0, scrollHeightPx - geometry.viewportHeightPx)
      /** Expected scroll position for this row and top offset. */
      const expectedScrollTopPx = Math.min(
        Math.max(0, rowOffsetPx - effectiveTopPx),
        maxScrollTopPx
      )
      /** Expected row inset after the scroll position is clamped. */
      const expectedTopOffsetPx = rowOffsetPx - expectedScrollTopPx
      return Math.abs(geometry.topOffsetPx - expectedTopOffsetPx)
    })
    .toBeLessThanOrEqual(2)
}


const readMainWindowState = async (
  electronApp: any
): Promise<{
  x: number
  y: number
  width: number
  height: number
  isMaximized: boolean
  isFullScreen: boolean
}> => {
  const requestId = createTestRequestId('window-state')
  const result = await electronApp.evaluate(
    async ({ app }, payload) => {
      const { requestId } = payload
      return await new Promise<{ success: boolean; state?: unknown; error?: string }>((resolve) => {
        app.once(`test-read-main-window-state-ready:${requestId}`, (nextPayload) => {
          resolve(nextPayload)
        })
        app.emit('test-read-main-window-state', { requestId })
      })
    },
    { requestId }
  )

  if (!result.success || !result.state) {
    throw new Error(result.error ?? 'Main window is not available')
  }

  return result.state as {
    x: number
    y: number
    width: number
    height: number
    isMaximized: boolean
    isFullScreen: boolean
  }
}

const getActivePromptTreeTitle = async (mainWindow: any): Promise<string | null> => {
  return await mainWindow.evaluate((hostSelector) => {
    const host = document.querySelector<HTMLElement>(hostSelector)
    if (!host) return null
    const activeButton = host.querySelector<HTMLButtonElement>(
      'button[data-row-state="active"][data-testid^="prompt-tree-active-prompt-"]'
    )
    return activeButton?.textContent?.trim() ?? null
  }, PROMPT_TREE_HOST_SELECTOR)
}

const getSidebarWidthByHandle = async (mainWindow: any, handleTestId: string): Promise<number> => {
  const width = await mainWindow.evaluate((selector) => {
    const handle = document.querySelector<HTMLElement>(selector)
    if (!handle) return null
    const widthHost = handle.parentElement?.parentElement?.parentElement as HTMLElement | null
    if (!widthHost) return null
    return Math.round(widthHost.getBoundingClientRect().width)
  }, `[data-testid="${handleTestId}"]`)

  if (width == null) {
    throw new Error(`Failed to measure sidebar width for ${handleTestId}`)
  }

  return width
}

const dragSidebarHandleBy = async (
  mainWindow: any,
  handleTestId: string,
  distance: number
): Promise<void> => {
  const handle = mainWindow.locator(`[data-testid="${handleTestId}"]`)
  await handle.waitFor({ state: 'visible' })

  const handleBox = (await handle.boundingBox())!
  const handleCenterX = handleBox.x + handleBox.width / 2
  const handleCenterY = handleBox.y + handleBox.height / 2

  await mainWindow.mouse.move(handleCenterX, handleCenterY)
  await mainWindow.mouse.down()
  await mainWindow.mouse.move(handleCenterX + distance, handleCenterY, { steps: 10 })
  await mainWindow.mouse.up()
}

test('replaces invalid and unsaved settings from main without saving the discarded draft', async ({ testSetup, electronApp }) => {
  /** Settings remain open during both main commits. */
  const { mainWindow, testHelpers } = await testSetup.setupAndStart()
  await testHelpers.navigateToSettingsScreen()
  /** The same form field holds incomplete input and valid paced edits. */
  const font = mainWindow.getByTestId('font-size-input')
  for (const [draft, committed] of [['', 19], ['20', 21]] as const) {
    await font.fill(draft)
    await expect(font).toHaveValue(draft)
    await electronApp.evaluate(({ app }, size) => { app.emit('test-set-font-size', size) }, committed)
    await expect(font).toHaveValue(String(committed))
  }
  await waitForRendererPersistence(mainWindow)
  expect((await readSystemSettings(electronApp)).promptFontSize).toBe(21)
})

test('upgrades all version-one sessions atomically and preserves the main window', async ({ electronApp }) => {
  /** Prior profiles mixed window-specific and shared preferences. */
  const path = 'C:/Libraries/First.cthulhuprompt'
  await seedLibraryState(electronApp, null, 'application-user', null, { hasShownWelcome: true, appSidebarExpanded: false })
  await seedLibraryState(electronApp, null, 'application-machine', null, {
    lastLibraryPath: path, appSidebarWidthPx: 352, settingsScrollTopPx: 123, settingsCollapsedSectionIds: ['editor'],
    selectedTabId: 'settings', singlePromptNoteFraction: 0.43
  }, 'machine-specific')
  /** Prior native geometry used a null entity ID. */
  const bounds = { x: 100, y: 30, width: 1100, height: 700, isMaximized: false, isFullScreen: false }
  await seedLibraryState(electronApp, null, 'window', null, bounds, 'machine-specific')
  /** Legacy first tabs were deterministic strings and must be remapped together with their selection. */
  const oldId = 'initial-first'
  /** Portable legacy view without geometry. */
  const { scrollTopByMode, treeScrollTopByMode, editorViewStates, ...view } = createCollectionViewState()
  /** Legacy geometry used independent keys for the two editor layouts. */
  const local = { scrollTopByMode: { ...scrollTopByMode, active: 138 }, treeScrollTopByMode,
    editorViewStates: { ...editorViewStates, prompt: 'cursor' }, heights: {} }
  await seedLibraryState(electronApp, 'first', 'tab-session-user', null, {
    selectedTabId: oldId, tabs: [{ id: oldId, collectionId: 'tasks', openPromptId: null, lastAccessed: 3, search: 'find', view }],
    lastClosedCollections: { tasks: view }
  })
  await seedLibraryState(electronApp, 'first', 'tab-session-machine', null, {
    tabs: { [oldId]: { scrollTop: 25, view: local, singlePromptEditorViewStates: { prompt: 'single' } } },
    lastClosedCollections: { tasks: local }
  }, 'machine-specific')
  await seedLibraryState(electronApp, 'second', 'tab-session-user', null, {
    selectedTabId: 'home', tabs: [], lastClosedCollections: {}
  })
  await runSqlStatement(electronApp, 'UPDATE schema_version SET version = 1')
  /** Re-enter the same schema initializer used by normal startup. */
  const upgrade = () => electronApp.evaluate(({ app }) => { app.emit('test-upgrade-profile') })
  await runSqlStatement(electronApp, `CREATE TEMP TRIGGER fail_upgrade BEFORE INSERT ON library_state
    WHEN NEW.state_type = 'tab-machine' BEGIN SELECT RAISE(ABORT, 'Upgrade interrupted'); END`)
  await expect(upgrade()).rejects.toThrow('Upgrade interrupted')
  expect(await rows(electronApp, 'SELECT version FROM schema_version')).toEqual([{ version: 1 }])
  expect(await readLibraryState(electronApp, null, 'window', null)).toEqual(bounds)
  expect(await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID)).toBeNull()
  await runSqlStatement(electronApp, 'DROP TRIGGER fail_upgrade')
  await upgrade()
  expect(await rows(electronApp, 'SELECT version FROM schema_version')).toEqual([{ version: 2 }])
  expect(await readUserPersistence(electronApp)).toEqual({ hasShownWelcome: 1, lastLibraryPath: path,
    appSidebarWidthPx: 352, settingsScrollTopPx: 123, settingsCollapsedSectionIds: ['editor'] })
  expect(await readLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID)).toEqual(bounds)
  expect(await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID)).toMatchObject({
    appSidebarExpanded: false, selectedTabId: 'settings'
  })
  expect(await readLibraryState(electronApp, null, 'window-machine', MAIN_WINDOW_ID)).toMatchObject({ singlePromptNoteFraction: 0.43 })
  /** The selected tab, machine geometry and portable choices must all refer to the same new GUID. */
  const { user, machine } = await readTabSession(electronApp, 'first')
  /** The old initial identity was replaced only once. */
  const id = user!.selectedTabId
  expect(id).toMatch(/^[a-f0-9]{32}$/)
  expect(user!.tabs).toMatchObject([{ id, search: 'find', collectionId: 'tasks' }])
  expect(machine!.tabs[id]).toEqual({ scrollTop: 25, view: local, singlePromptEditorViewStates: { prompt: 'single' } })
  expect(machine!.lastClosedCollections.tasks).toMatchObject(local)
  expect((await readTabSession(electronApp, 'second')).user).toMatchObject({ tabs: [], selectedTabId: 'home' })
  expect(await rows(electronApp, "SELECT * FROM library_state WHERE state_type LIKE 'tab-session-%'")).toEqual([])
})

describe('User Persistence', () => {
  // Both sidebar modes restore a saved collapsed preference, and switching activities saves it expanded again.
  for (const screen of ['work-tab', 'settings']) {
    test(`restores a collapsed ${screen} sidebar and persists its forced expansion across reloads`, async ({
      electronApp,
      testSetup
    }) => {
      /** Real library allows startup to restore the active screen alongside sidebar visibility. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'sample' }
      })
      await testHelpers.navigateToPromptCollections('Development')
      if (screen === 'settings') await testHelpers.navigateToSettingsScreen()

      /** Activity restored as the selected screen after each reload. */
      const activity = screen === 'work-tab' ? mainWindow.getByTestId('work-tab').getByRole('tab').first() : mainWindow.getByTestId('nav-button-settings')
      /** Other sidebar mode shares the same application preference. */
      const nextScreen = screen === 'work-tab' ? 'settings' : 'work-tab'
      /** Activity that forces the collapsed sidebar open by switching screens. */
      const nextActivity = nextScreen === 'work-tab' ? mainWindow.getByTestId('work-tab').getByRole('tab').first() : mainWindow.getByTestId('nav-button-settings')
      /** Library whose saved screen selection is restored on reload. */
      const libraryId = createDeterministicId('/libraries/sample')
      /** Sidebar surface and sash must agree with the saved expansion preference. */
      const sidebar = mainWindow.getByTestId('app-sidebar')
      /** Resize handle must remain unavailable while the sidebar is collapsed. */
      const resizeHandle = mainWindow.getByTestId('app-sidebar-resize-handle')
      await expect(sidebar).toBeVisible()
      await expect.poll(async () => (await readTabSession(electronApp, libraryId)).user?.selectedTabId).toBe(screen === 'work-tab' ? (await readTabSession(electronApp, libraryId)).user?.tabs[0].id : screen)

      /** Title bar toggle shared by Settings and collection tabs. */
      const toggle = mainWindow.getByTestId('app-sidebar-toggle-button')
      await expect(toggle).toHaveAccessibleName('Collapse sidebar')
      await expect(toggle.locator('svg')).toContainClass('lucide-panel-left-close')
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await toggle.click()
      await expect(sidebar).toBeHidden()
      await expect(toggle).toHaveAccessibleName('Expand sidebar')
      await expect(toggle.locator('svg')).toContainClass('lucide-panel-left-open')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect.poll(async () =>
        (await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))?.appSidebarExpanded
      ).toBe(false)
      await mainWindow.reload()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
      await expect(activity).toHaveAttribute(screen === 'work-tab' ? 'aria-selected' : 'aria-current', screen === 'work-tab' ? 'true' : 'page')
      await expect(sidebar).toBeHidden()
      await expect(resizeHandle).toBeHidden()
      // Re-clicking the restored activity never shows or hides the sidebar.
      await activity.click()
      await expect(sidebar).toBeHidden()

      // Keyboard activation can reopen and collapse the restored sidebar in place.
      await toggle.press('Space')
      await expect(sidebar).toBeVisible()
      await expect(resizeHandle).toBeVisible()
      await toggle.press('Enter')
      await expect(sidebar).toBeHidden()

      // Switching activities forces the sidebar open and saves that preference for the next startup.
      await nextActivity.click()
      await expect(sidebar).toBeVisible()
      await expect.poll(async () =>
        (await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))?.appSidebarExpanded
      ).toBe(true)
      await expect.poll(async () => (await readTabSession(electronApp, libraryId)).user?.selectedTabId).toBe(nextScreen === 'work-tab' ? (await readTabSession(electronApp, libraryId)).user?.tabs[0].id : nextScreen)
      await mainWindow.reload()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
      await expect(nextActivity).toHaveAttribute(nextScreen === 'work-tab' ? 'aria-selected' : 'aria-current', nextScreen === 'work-tab' ? 'true' : 'page')
      await expect(sidebar).toBeVisible()
      await expect(resizeHandle).toBeVisible()
    })
  }

  test('reopens the persisted library on startup', async ({ electronApp, testSetup }) => {
    const persistedLibraryPath = '/libraries/persisted-library'

    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'minimal'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })

    // Startup should restore the library directly from user persistence.
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await testHelpers.navigateToHomeScreen()
    await testHelpers.assertLibraryReadyPath(persistedLibraryPath)
    await expect(
      mainWindow.getByTestId('home-primary-card').locator('.cthulhuUiRow .cthulhuUiTitle')
    ).toHaveText('persisted-library')
  })

  test('applies persisted sidebar widths from user persistence', async ({
    electronApp,
    testSetup
  }) => {
    const persistedLibraryPath = '/libraries/persisted-widths'

    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'sample'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path,
      appSidebarWidthPx: 260
    })

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await testHelpers.navigateToHomeScreen()
    await testHelpers.assertLibraryReadyPath(persistedLibraryPath)

    await testHelpers.navigateToPromptCollections('Development')

    await expect
      .poll(async () => getSidebarWidthByHandle(mainWindow, 'app-sidebar-resize-handle'))
      .toBe(260)
  })

  test('restores persisted window bounds on startup', async ({ electronApp, testSetup }) => {
    // Use the active Windows display origin so the minimum-size rectangle is fully on-screen.
    const displayBounds = await electronApp.evaluate(({ screen }) => {
      const bounds = screen.getPrimaryDisplay().bounds
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    })
    expect(displayBounds.width).toBeGreaterThanOrEqual(950)
    expect(displayBounds.height).toBeGreaterThanOrEqual(600)

    await seedWindowPersistence(electronApp, {
      x: displayBounds.x,
      y: displayBounds.y,
      width: 950,
      height: 600,
      isMaximized: false,
      isFullScreen: false
    })

    await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect
      .poll(async () => {
        const state = await readMainWindowState(electronApp)
        return `${state.x}:${state.y}:${state.width}:${state.height}`
      })
      .toBe(`${displayBounds.x}:${displayBounds.y}:950:600`)
  })

  test('uses default window size when persisted bounds are invalid', async ({
    electronApp,
    testSetup
  }) => {
    await seedWindowPersistence(electronApp, {
      x: 50000,
      y: 50000,
      width: 930,
      height: 690,
      isMaximized: false,
      isFullScreen: false
    })

    await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect
      .poll(async () => {
        const state = await readMainWindowState(electronApp)
        return `${state.width}:${state.height}`
      })
      .toBe('1440:900')
  })

  test('prefers fullscreen when fullscreen and maximized are both persisted', async ({
    electronApp,
    testSetup
  }) => {
    await seedWindowPersistence(electronApp, {
      x: 120,
      y: 140,
      width: 930,
      height: 690,
      isMaximized: true,
      isFullScreen: true
    })

    await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect
      .poll(async () => {
        const state = await readMainWindowState(electronApp)
        return state.isFullScreen
      })
      .toBe(true)
  })

  test('autosaves sidebar width changes to user persistence', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')

    await dragSidebarHandleBy(mainWindow, 'app-sidebar-resize-handle', -40)

    await expect
      .poll(async () => {
        const persisted = await readUserPersistence(electronApp)
        return `${persisted.appSidebarWidthPx}`
      })
      .toBe('240')
  })

  test('reopens the persisted prompt-collection screen on startup', async ({
    electronApp,
    testSetup
  }) => {
    const persistedLibraryPath = '/libraries/persisted-screen'
    const libraryId = createDeterministicId(persistedLibraryPath)
    const persistedPromptCollectionId = createDeterministicId(`${persistedLibraryPath}:Development`)
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'sample'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [persistedPromptCollectionId]: {} },
      tabCollectionId: persistedPromptCollectionId
    })

    const { mainWindow } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect(mainWindow.locator('[data-testid="prompt-collection-screen"]')).toBeVisible()
    await expect(mainWindow.locator(selectedCollectionTitleSelector)).toContainText(
      'Development Tools'
    )
  })

  test('autosaves active prompt tree entry id in library persistence', async ({
    electronApp,
    testSetup
  }) => {
    const libraryPath = '/libraries/sample'
    const libraryId = createDeterministicId(libraryPath)
    const developmentPromptCollectionId = createDeterministicId(`${libraryPath}:Development`)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    const bugAnalysisButton = mainWindow.locator('[data-testid="prompt-tree-active-prompt-dev-2"]')
    await bugAnalysisButton.click()
    await expect(bugAnalysisButton).toHaveAttribute('data-row-state', 'active')
    await testHelpers.navigateToHomeScreen()

    await expect
      .poll(
        async () => {
          return (await readCollectionView(electronApp, libraryId, developmentPromptCollectionId))?.selectedEntryId ?? null
        },
        { timeout: 15000 }
      )
      .toBe('dev-2')
  })

  test('flushes the selected category owner before closing', async ({
    electronApp,
    testSetup
  }) => {
    /** Library path used by the categories fixture. */
    const libraryPath = '/libraries/categories'
    /** Stable library identity derived by the categories fixture. */
    const libraryId = createDeterministicId(libraryPath)
    /** prompt-collection identity derived by the categories fixture. */
    const promptCollectionId = createDeterministicId(`${libraryPath}:Main`)
    /** Category identity derived by the categories fixture. */
    const categoryId = createDeterministicId(`${libraryPath}:Main/Category`)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'categories' }
    })

    await testHelpers.navigateToPromptCollections('Main')
    /** Category toggle used to open the row's context menu. */
    const categoryToggle = mainWindow.locator(
      '[data-testid="prompt-tree-active-category-toggle-button-Category"]'
    )
    await categoryToggle.click({ button: 'right' })
    await mainWindow.locator('[data-testid="prompt-tree-active-category-open-menu-item-Category"]').click()

    await testHelpers.pauseIpcChannel('window-confirm-close')
    /** Whether the final close gate has already been released successfully. */
    let didReleaseCloseGate = false
    try {
      await mainWindow.evaluate(() => window.windowControls.close())

      await expect
        .poll(
          async () => {
            /** Library persistence flushed while final window confirmation remains gated. */
            const persisted = await readTabSession(electronApp, libraryId)
            const tab = persisted.user?.tabs[0]
            return `${tab?.collectionId ?? 'none'}:${tab?.view.contentOwnerId ?? 'none'}:${tab?.view.selectedEntryId ?? 'none'}`
          },
          { timeout: 15000 }
        )
        .toBe(`${promptCollectionId}:${categoryId}:category-details`)

      /** Window-close completion observed after releasing the held confirmation IPC. */
      const windowClosed = mainWindow.waitForEvent('close')
      await testHelpers.resumeIpcChannel('window-confirm-close')
      didReleaseCloseGate = true
      await windowClosed
    } finally {
      if (!didReleaseCloseGate) {
        await testHelpers.resumeIpcChannel('window-confirm-close')
      }
    }
  })

  test('autosaves prompt tree entries for multiple collections', async ({ electronApp, testSetup }) => {
    const libraryPath = '/libraries/sample'
    const libraryId = createDeterministicId(libraryPath)
    const examplesPromptCollectionId = createDeterministicId(`${libraryPath}:Examples`)
    const developmentPromptCollectionId = createDeterministicId(`${libraryPath}:Development`)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    const bugAnalysisButton = mainWindow.locator('[data-testid="prompt-tree-active-prompt-dev-2"]')
    await bugAnalysisButton.click()
    await expect(bugAnalysisButton).toHaveAttribute('data-row-state', 'active')

    await testHelpers.navigateToPromptCollections('Examples')
    const simpleGreetingButton = mainWindow.locator('[data-testid="prompt-tree-active-prompt-simple-1"]')
    await simpleGreetingButton.click()
    await expect(simpleGreetingButton).toHaveAttribute('data-row-state', 'active')
    await testHelpers.navigateToHomeScreen()

    await expect
      .poll(
        async () => {
          const examplesEntry = await readCollectionView(electronApp, libraryId, examplesPromptCollectionId)
          const developmentEntry = await readCollectionView(electronApp, libraryId, developmentPromptCollectionId)
          return `${examplesEntry?.selectedEntryId ?? 'none'}:${developmentEntry?.selectedEntryId ?? 'none'}`
        },
        { timeout: 15000 }
      )
      .toBe('simple-1:dev-2')
  })

  test('autosaves prompt collection prompts section expanded state', async ({
    electronApp,
    testSetup
  }) => {
    const libraryPath = '/libraries/categories'
    const libraryId = createDeterministicId(libraryPath)
    const categoryId = createDeterministicId(`${libraryPath}:Main/Category`)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'categories' }
    })

    await testHelpers.navigateToPromptCollections('Main')
    const categoryContentToggle = mainWindow.locator(
      `[data-testid="category-editor-${categoryId}"] [data-testid="category-editor-content-toggle"]`
    )
    await expect(categoryContentToggle).toHaveAttribute('aria-expanded', 'true')

    await categoryContentToggle.click()
    await expect(categoryContentToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(mainWindow.locator('[data-testid="prompt-editor-category-prompt"]')).toHaveCount(0)
    await expect(mainWindow.locator('[data-testid="prompt-editor-base-before"]')).toBeVisible()

    await expect
      .poll(
        async () => {
          return (await readCollectionView(electronApp, libraryId))?.owners[categoryId]?.contentSectionIsExpanded ?? null
        },
        { timeout: 15000 }
      )
      .toBe(false)
  })

  test('restores persisted prompt tree entry on startup', async ({ electronApp, testSetup }) => {
    const persistedLibraryPath = '/libraries/persisted-prompt-tree-entry'
    const libraryId = createDeterministicId(persistedLibraryPath)
    const developmentPromptCollectionId = createDeterministicId(`${persistedLibraryPath}:Development`)
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'sample'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [developmentPromptCollectionId]: { selectedEntryId: 'dev-2' } },
      tabCollectionId: developmentPromptCollectionId
    })

    const { mainWindow } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect(mainWindow.locator('[data-testid="prompt-collection-screen"]')).toBeVisible()
    await expect(mainWindow.locator(selectedCollectionTitleSelector)).toContainText(
      'Development Tools'
    )
    await expect.poll(async () => getActivePromptTreeTitle(mainWindow)).toBe('Bug Analysis')
  })

  test('restores a persisted category selection on startup', async ({ electronApp, testSetup }) => {
    /** Library path isolated from the other persistence startup cases. */
    const persistedLibraryPath = '/libraries/persisted-category-selection'
    /** Stable library identity derived by the categories fixture. */
    const libraryId = createDeterministicId(persistedLibraryPath)
    /** prompt-collection identity derived by the categories fixture. */
    const promptCollectionId = createDeterministicId(`${persistedLibraryPath}:Main`)
    /** Category identity derived by the categories fixture. */
    const categoryId = createDeterministicId(`${persistedLibraryPath}:Main/Category`)
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'categories'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [promptCollectionId]: { contentOwnerId: categoryId, selectedEntryId: 'category-details' } },
      tabCollectionId: promptCollectionId
    })

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    /** Sidebar category row whose active state proves owner-aware restoration. */
    const categoryRow = mainWindow
      .locator('[data-testid="prompt-tree-active-category-toggle-button-Category"]')
      .locator('..')
    await expect(categoryRow).toHaveAttribute('data-row-state', 'active')
    /** Main category row restored at the retained category-navigation offset. */
    const categoryEditorSelector = `[data-testid="category-editor-${categoryId}"]`
    await expectRestoredRowPlacement(
      mainWindow,
      testHelpers,
      categoryEditorSelector,
      PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX
    )
  })

  test('restores a persisted categorized prompt on startup', async ({
    electronApp,
    testSetup
  }) => {
    /** Library path isolated from the category-row startup case. */
    const persistedLibraryPath = '/libraries/persisted-categorized-prompt-selection'
    /** Stable library identity derived by the categories fixture. */
    const libraryId = createDeterministicId(persistedLibraryPath)
    /** prompt-collection identity derived by the categories fixture. */
    const promptCollectionId = createDeterministicId(`${persistedLibraryPath}:Main`)
    /** Category identity derived by the categories fixture. */
    const categoryId = createDeterministicId(`${persistedLibraryPath}:Main/Category`)
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'categories'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [promptCollectionId]: { contentOwnerId: categoryId, selectedEntryId: 'category-prompt' } },
      tabCollectionId: promptCollectionId
    })

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect.poll(async () => getActivePromptTreeTitle(mainWindow)).toBe('Category Prompt')
    await expect(mainWindow.locator('[data-testid="prompt-editor-category-prompt"]')).toBeVisible()
    await expectRestoredRowPlacement(
      mainWindow,
      testHelpers,
      '[data-testid="prompt-editor-category-prompt"]'
    )
  })

  test('restores and auto-scrolls prompt tree to persisted entry on startup', async ({
    electronApp,
    testSetup
  }) => {
    const persistedLibraryPath = '/libraries/persisted-prompt-tree-entry-long'
    const libraryId = createDeterministicId(persistedLibraryPath)
    const longPromptCollectionId = createDeterministicId(`${persistedLibraryPath}:Long`)
    const persistedPromptId = 'virtualization-test-45'
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'virtual'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [longPromptCollectionId]: { selectedEntryId: persistedPromptId } },
      tabCollectionId: longPromptCollectionId
    })

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect(mainWindow.locator('[data-testid="prompt-collection-screen"]')).toBeVisible()
    await expect.poll(async () => getActivePromptTreeTitle(mainWindow)).toBe('Large Prompt 45')
    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_TREE_HOST_SELECTOR))
      .toBeGreaterThan(0)
  })

  test('stays scrolled to top when persisted prompt tree entry is missing', async ({
    electronApp,
    testSetup
  }) => {
    const persistedLibraryPath = '/libraries/persisted-prompt-tree-entry-missing'
    const libraryId = createDeterministicId(persistedLibraryPath)
    const developmentPromptCollectionId = createDeterministicId(`${persistedLibraryPath}:Development`)
    testSetup.setLibraryFixtures(setupLibraryScenario(persistedLibraryPath, 'sample'))
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(persistedLibraryPath)).path
    })
    await seedTabSession(electronApp, libraryId, {
      collections: { [developmentPromptCollectionId]: { selectedEntryId: 'missing-prompt-id' } },
      tabCollectionId: developmentPromptCollectionId
    })

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    await expect(mainWindow.locator('[data-testid="prompt-collection-screen"]')).toBeVisible()
    await expect
      .poll(async () =>
        testHelpers.getElementScrollTop('[data-testid="prompt-collection-virtual-window"]')
      )
      .toBe(0)
    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_TREE_HOST_SELECTOR))
      .toBe(0)
  })
})
