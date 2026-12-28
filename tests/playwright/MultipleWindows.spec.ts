import type { BrowserWindow, Rectangle } from 'electron'
import type { Page } from 'playwright'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createPlaywrightTestSuite, headlessElectronArgs } from '../helpers/PlaywrightTestFramework'
import { nativeWindowState, openWindow, pressTab, watchPreviewVisibility } from '../helpers/WindowHelpers'
import { moveOsCursor } from '../helpers/OsCursorHelpers'
import { createLibraryWithCollections, setupLibraryScenario } from '../fixtures/LibraryFixtures'
import { readLibraryState, readTabSession, seedLibraryState, seedTabSession, seedUserPersistence } from '../helpers/UserPersistenceHelpers'
import { rows } from '../helpers/LibraryDatabaseHelpers'

/** Two adjacent 1440p monitors with matching Windows scaling. */
const { test, describe, expect } = createPlaywrightTestSuite({
  electronArgs: headlessElectronArgs('{2560x1440 devicePixelRatio=1.25}{2560,0 2560x1440 devicePixelRatio=1.25}')
})

/** Allow one DIP per edge when Windows converts between physical pixels and scaled coordinates. */
const expectBounds = (actual: Rectangle, expected: Rectangle): void => {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    /** Size is the difference between two rounded edges. */
    const tolerance = key === 'width' || key === 'height' ? 2 : 1
    expect(Math.abs(actual[key] - expected[key]), `${key}: ${JSON.stringify({ actual, expected })}`).toBeLessThanOrEqual(tolerance)
  }
}

describe('Library windows', () => {
  test.beforeEach(async ({ electronApp }) => {
    // Headless Windows ignores maximize. Use the real display containing the window at maximize time.
    await electronApp.evaluate(({ app, screen }) => {
      app.on('browser-window-created', (_, window) => {
        /** Restore the real rectangle before moving a maximized window between displays. */
        const normalBounds = window.getBounds.bind(window)
        window.unmaximize = () => {
          window.isMaximized = () => false
          window.getBounds = normalBounds
          window.emit('unmaximize')
        }
        window.maximize = () => {
          /** Capture the monitor before replacing the displayed rectangle with its work area. */
          const display = screen.getDisplayMatching(window.getBounds())
          window.isMaximized = () => true
          window.getBounds = () => display.workArea
          window.emit('maximize')
        }
      })
    })
  })

  test('maximizes a torn tab on the release display and moves its single-tab window back intact', async ({
    electronApp, testSetup
  }) => {
    /** Keep main restored so it cannot supply the secondary window's maximized state. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    /** Both virtual monitors are real Electron displays at 125% scaling. */
    const [left, right] = await electronApp.evaluate(({ screen }) => screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x))
    /** The secondary source has its own normal bounds and two tabs. */
    const source = await openWindow(electronApp, mainWindow)
    await (await electronApp.browserWindow(source)).evaluate((window: BrowserWindow) =>
      window.setBounds({ x: 80, y: 100, width: 1120, height: 770 }))
    /** Windows rounds the requested size at fractional display scales. */
    const { width, height } = await nativeWindowState(electronApp, source)
    await source.getByTestId('new-tab-button').click()
    await source.getByTestId('new-tab-search-input').fill('travel')
    await source.getByRole('button', { name: 'Maximize window', exact: true }).click()
    await expect(source.getByRole('button', { name: 'Restore window' })).toBeVisible()
    /** Both drags reuse the preview. Wait for it before observing the library window. */
    const visible = await watchPreviewVisibility(electronApp)
    /** Release near the lower right corner to force both normal coordinates inside the work area. */
    const dragToCorner = async (page: Page, index: number, area: Rectangle): Promise<void> => {
      /** Pointer capture keeps events relative to the source's content origin. */
      const origin = await (await electronApp.browserWindow(page)).evaluate((window: BrowserWindow) => window.getContentBounds())
      await pressTab(page, index)
      await moveOsCursor(electronApp, page, { x: area.x + area.width - 4 - origin.x, y: area.y + area.height - 4 - origin.y })
      await expect.poll(visible).toBe(true)
    }
    await dragToCorner(source, 1, right.workArea)
    /** The new window should be maximized after placing its normal rectangle on the right monitor. */
    const opened = electronApp.waitForEvent('window')
    await source.mouse.up()
    /** The original source should retain its first tab and stay on the left. */
    const torn = await opened
    await expect(torn.getByTestId('new-tab-search-input')).toHaveValue('travel')
    await expect(source.getByTestId('new-tab-search-input')).toHaveValue('')
    expect(await nativeWindowState(electronApp, source)).toMatchObject({ displayId: left.id, isMaximized: true })
    /** Check both the visible display and where Restore would put the window. */
    const placed = await nativeWindowState(electronApp, torn)
    expect(placed).toMatchObject({ displayId: right.id, isMaximized: true })
    expectBounds(placed, { x: right.workArea.x + right.workArea.width - width,
      y: right.workArea.y + right.workArea.height - height, width, height })
    /** A renderer-local marker detects a reload even if the tab state was restored. */
    await torn.evaluate(() => { document.body.dataset.beforeMove = 'true' })
    await dragToCorner(torn, 0, left.workArea)
    await torn.mouse.up()
    await expect.poll(() => nativeWindowState(electronApp, torn)).toMatchObject({ displayId: left.id, isMaximized: true })
    await expect(torn.locator('body')).toHaveAttribute('data-before-move', 'true')
    await expect(torn.getByTestId('new-tab-search-input')).toHaveValue('travel')
    // Main, the two secondary windows and the hidden preview.
    expect(electronApp.windows()).toHaveLength(4)
  })

  test('opens a single fresh tab at the main window and forgets the window on last-tab close', async ({ electronApp, testSetup }) => {
    /** The library is selected manually to observe both disabled and enabled states. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample', autoSetup: false } })
    /** New Window sits immediately after the sidebar toggle in the same button group. */
    const button = mainWindow.locator('[data-testid="app-sidebar-toggle-button"] + [data-testid="new-window-button"]')
    await expect(button).toBeDisabled()
    await testHelpers.setupLibraryViaUI()
    await expect(button).toBeEnabled()
    await mainWindow.getByTestId('new-tab-search-input').fill('Examples')
    await (await electronApp.browserWindow(mainWindow)).evaluate((window: BrowserWindow) =>
      window.setBounds({ x: 80, y: 100, width: 1120, height: 770 }))
    await mainWindow.getByRole('button', { name: 'Maximize window', exact: true }).click()
    await expect(mainWindow.getByRole('button', { name: 'Restore window' })).toBeVisible()
    /** The new window copies normal bounds and maximized mode, leaving the main search behind. */
    const peer = await openWindow(electronApp, mainWindow)
    /** The maximized rectangle alone would conceal an incorrect restore position. */
    const cloned = await nativeWindowState(electronApp, peer)
    expect(cloned.isMaximized).toBe(true)
    expectBounds(cloned, await nativeWindowState(electronApp, mainWindow))
    await expect(peer.getByTestId('work-tab')).toHaveCount(1)
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('')
    await expect(peer.getByTestId('app-sidebar-toggle-button')).toBeVisible()
    await expect(peer.getByTestId(/^nav-button-|^app-updates-button$|^new-window-button$/)).toHaveCount(0)
    /** The window and tab must be removed from both storage scopes. */
    const id = await peer.evaluate(() => window.runtimeConfig.windowId)
    /** The fixture's private session uses the same library ID in both windows. */
    const library = await testSetup.prepareLibraryFixture()
    /** Fresh tabs are committed during library join. */
    const tab = (await readTabSession(electronApp, library.id, id)).user!.tabs[0]
    await peer.getByTestId(/^new-tab-collection-/).first().click()
    await peer.getByTestId('app-sidebar-toggle-button').click()
    /** Closing the last tab must go straight to closing this window. */
    const closed = peer.waitForEvent('close')
    await peer.getByTestId('work-tab-close').click()
    await closed
    expect(await rows(electronApp, `SELECT state_type FROM library_state WHERE entity_id IN ('${id}', '${tab.id}')`)).toEqual([])
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Examples')
    await testHelpers.clearLibraryViaUI()
    await testHelpers.setupLibraryViaUI()
    await expect(button).toBeEnabled()
    expect(electronApp.windows()).toHaveLength(1)
  })

  test('switches library layouts without moving main, and keeps the same windows on reselect and rename', async ({ electronApp, testSetup }) => {
    /** The two libraries have independent layouts despite sharing a main window. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    /** The first extra window will be positioned independently of main. */
    const peer = await openWindow(electronApp, mainWindow)
    /** The restored renderer must rejoin the same private session. */
    const id = await peer.evaluate(() => window.runtimeConfig.windowId)
    /** Use an on-screen rectangle different from the main window. */
    const bounds = { x: 36, y: 45, width: 1010, height: 710 }
    await (await electronApp.browserWindow(peer)).evaluate((window: BrowserWindow, rect) => window.setBounds(rect), bounds)
    await peer.getByTestId('new-tab-search-input').fill('Examples')
    await peer.getByTestId('new-tab-button').click()
    await peer.getByTestId('new-tab-search-input').fill('Development')
    await peer.getByTestId('work-tab').first().getByRole('tab').click()
    await testHelpers.setupLibraryViaUI()
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('Examples')
    /** Switching away must flush even a debounced edit in the background window. */
    const other = '/libraries/other-layout'
    testSetup.setLibraryFixtures(setupLibraryScenario(other, 'minimal'))
    testSetup.selectLibraryFixture(other)
    await peer.getByTestId('new-tab-search-input').fill('final search')
    await testHelpers.setupLibraryViaUI()
    await expect.poll(() => peer.isClosed()).toBe(true)
    await expect(mainWindow.getByTestId('new-window-button')).toBeEnabled()
    expect(electronApp.windows()).toHaveLength(1)
    expectBounds((await readLibraryState<Rectangle>(electronApp, null, 'window', id))!, bounds)
    /** Changing main's position in B must carry over when returning to A. */
    const main = await electronApp.browserWindow(mainWindow)
    await main.evaluate((window: BrowserWindow) => window.setBounds({ x: 122, y: 95, width: 1100, height: 760 }))
    /** Native position immediately before A restores. */
    const before = await nativeWindowState(electronApp, mainWindow)
    testSetup.selectLibraryFixture('/libraries/sample')
    /** Listen before selecting the library, which creates the saved window automatically. */
    const opened = electronApp.waitForEvent('window')
    await testHelpers.setupLibraryViaUI()
    /** This is a new renderer for the original window ID. */
    const restored = await opened
    await expect(restored.getByTestId('new-tab-search-input')).toHaveValue('final search')
    expect(await restored.evaluate(() => window.runtimeConfig.windowId)).toBe(id)
    expectBounds(await nativeWindowState(electronApp, restored), bounds)
    expectBounds(await nativeWindowState(electronApp, mainWindow), before)
    await expect.poll(() => main.evaluate((window: BrowserWindow) => window.isFocused())).toBe(true)
    await restored.getByTestId('work-tab').last().getByRole('tab').click()
    await expect(restored.getByTestId('new-tab-search-input')).toHaveValue('Development')
    await mainWindow.getByTestId('library-title-edit').click()
    await mainWindow.getByTestId('rename-library-name-input').fill('Renamed Library')
    await mainWindow.getByTestId('rename-library-submit-button').click()
    await expect(restored.getByTestId('new-tab-library-title')).toContainText('Renamed Library')
    await expect(restored.getByTestId('new-tab-search-input')).toHaveValue('Development')
    /** Individually closing a restored window removes even its previously saved geometry. */
    const closed = restored.waitForEvent('close')
    await restored.getByRole('button', { name: 'Close window', exact: true }).click()
    await closed
    expect(await readLibraryState(electronApp, null, 'window', id)).toBeNull()
  })

  test('avoids activating either window while restoring development window order', async ({ electronApp, testSetup }) => {
    const path = '/libraries/dev-restart'
    testSetup.setLibraryFixtures(createLibraryWithCollections(path, [
      { folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks' }
    ]))
    const library = await testSetup.prepareLibraryFixture(path)
    await seedUserPersistence(electronApp, { lastLibraryPath: library.path })
    const peerId = '11111111111111111111111111111111'
    await seedTabSession(electronApp, library.id, { collections: { tasks: {} }, tabCollectionId: 'tasks' }, peerId)

    /** Headless Windows has no desktop stacking order. Observe Electron's activation requests directly. */
    const requests = await electronApp.evaluateHandle(({ app }, order) => {
      process.env.LOCALAPPDATA = app.getPath('userData')
      process.env.DEV_ENVIRONMENT = 'DEV'
      process.env.CTHULHU_WINDOW_ORDER = JSON.stringify(order)
      const calls: { method: string; focusable: boolean }[] = []
      app.on('browser-window-created', (_, window) => {
        for (const method of ['focus', 'show', 'showInactive'] as const) {
          const original = window[method].bind(window)
          window[method] = () => {
            calls.push({ method, focusable: window.isFocusable() })
            original()
          }
        }
      })
      return calls
    }, [peerId, MAIN_WINDOW_ID])
    const { mainWindow } = await testSetup.setupAndStart()
    const inactive = { method: 'showInactive', focusable: false }
    await expect.poll(() => requests.jsonValue()).toEqual([inactive, inactive])
    expect(await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((window) => window.isFocusable() && window.getOpacity() === 1)
    )).toBe(true)
    /** The user's New Window command should still bring its window forward. */
    await openWindow(electronApp, mainWindow)
    await expect.poll(() => requests.jsonValue()).toEqual([inactive, inactive, { method: 'show', focusable: true }])
  })

  test('restores two maximized windows on separate displays when the second normal Y is -26', async ({ electronApp, testSetup }) => {
    /** Both monitors must exist in Electron itself so a primary-only launch fails this regression. */
    const displays = await electronApp.evaluate(async ({ app, screen }) => {
      await app.whenReady()
      return screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x)
    })
    expect(displays).toHaveLength(2)
    /** Display identity remains distinct even though the two monitors share a size. */
    const [left, right] = displays
    expect(right.id).not.toBe(left.id)
    expectBounds(left.bounds, { x: 0, y: 0, width: 2048, height: 1152 })
    expectBounds(right.bounds, { ...left.bounds, x: left.bounds.x + left.bounds.width })
    expect([left.scaleFactor, right.scaleFactor]).toEqual([1.25, 1.25])
    /** Seed the reported layout, saved before monitor IDs were recorded. */
    const path = '/libraries/maximized'
    testSetup.setLibraryFixtures(createLibraryWithCollections(path, [
      { folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks' }
    ]))
    /** Both windows belong to the same automatically reopened library. */
    const library = await testSetup.prepareLibraryFixture(path)
    await seedUserPersistence(electronApp, { lastLibraryPath: library.path })
    /** The extra window retains its session identity across launches. */
    const id = '11111111111111111111111111111111'
    await seedTabSession(electronApp, library.id, { collections: { tasks: {} }, tabCollectionId: 'tasks' }, id)
    /** Normal bounds reported by Windows for the two maximized windows. */
    const mainBounds = { x: 303, y: 105, width: 1458, height: 931, isMaximized: true, isFullScreen: false }
    /** The second window's normal title bar is above the desktop. */
    const peerBounds = { ...mainBounds, x: 2322, y: -26, width: 1462, height: 939 }
    await seedLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID, mainBounds, 'machine-specific')
    await seedLibraryState(electronApp, null, 'window', id, peerBounds, 'machine-specific')
    /** Startup must preserve both positions before invoking maximize. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect.poll(() => electronApp.windows().length).toBe(2)
    /** Identify the restored peer independently of which window has focus. */
    const peer = electronApp.windows().find((page) => page !== mainWindow)!
    await expect(peer.getByTestId('prompt-collection-screen')).toBeVisible()
    /** Check normal placement separately from the monitor occupied while maximized. */
    const main = await nativeWindowState(electronApp, mainWindow)
    /** The right monitor must be selected before the window fills it. */
    const extra = await nativeWindowState(electronApp, peer)
    expect(main).toMatchObject({ displayId: left.id, isMaximized: true })
    expect(extra).toMatchObject({ displayId: right.id, isMaximized: true })
    expectBounds(main, mainBounds)
    expectBounds(extra, { ...peerBounds, y: 0 })
  })

  test('saves and restores the visible monitor when normal bounds belong to another display', async ({ electronApp, testSetup }) => {
    /** A newly created peer starts with the main window's normal bounds. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    /** Anchor its normal position on the primary display. */
    const bounds = { x: 150, y: 120, width: 1010, height: 710 }
    await (await electronApp.browserWindow(mainWindow)).evaluate((window: BrowserWindow, rect) => window.setBounds(rect), bounds)
    /** Windows can move a maximized window independently of its normal position. */
    const peer = await openWindow(electronApp, mainWindow)
    /** Stable owner of the geometry written by the real library close. */
    const id = await peer.evaluate(() => window.runtimeConfig.windowId)
    /** Compare the saved normal rectangle with the peer's actual bounds before Windows moves it. */
    const normal = await nativeWindowState(electronApp, peer)
    /** The second monitor supplies the displayed bounds while the normal bounds stay on primary. */
    const right = await electronApp.evaluate(({ screen }) => screen.getAllDisplays().find((display) => display.bounds.x > 0)!)
    expect(normal.displayId).not.toBe(right.id)
    await peer.getByRole('button', { name: 'Maximize window', exact: true }).click()
    await expect(peer.getByRole('button', { name: 'Restore window' })).toBeVisible()
    await (await electronApp.browserWindow(peer)).evaluate((window: BrowserWindow, rect) => {
      window.getBounds = () => rect
    }, right.workArea)
    await testHelpers.clearLibraryViaUI()
    await expect.poll(() => peer.isClosed()).toBe(true)
    /** Check what was actually committed before reopening the library. */
    const saved = await readLibraryState<Rectangle>(electronApp, null, 'window', id)
    expect(saved).toMatchObject({ displayId: right.id, isMaximized: true })
    expectBounds(saved!, normal)
    /** Listen before restoring the saved layout. */
    const opened = electronApp.waitForEvent('window')
    await testHelpers.setupLibraryViaUI()
    /** The new native window must maximize on the second monitor. */
    const restored = await opened
    await expect(restored.getByTestId('new-tab-screen')).toBeVisible()
    expect(await nativeWindowState(electronApp, restored)).toMatchObject({ displayId: right.id, isMaximized: true })
  })

  test('keeps a window reachable after its saved display disconnects', async ({ electronApp, testSetup }) => {
    /** The saved display and normal bounds are both outside the current desktop. */
    const saved = { displayId: -99, x: 6500, y: 100, width: 1120, height: 770, isMaximized: false, isFullScreen: false }
    await seedLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID, saved, 'machine-specific')
    /** The restored window must fit on a remaining monitor. */
    const { mainWindow } = await testSetup.setupAndStart()
    /** Check the restored rectangle against the actual monitor, including its desktop offset. */
    const restored = await nativeWindowState(electronApp, mainWindow)
    /** Available area excludes any reserved taskbar space. */
    const area = await electronApp.evaluate(({ screen }, rect) => screen.getDisplayMatching(rect).workArea, restored)
    expectBounds(restored, { ...saved, x: area.x + Math.round((area.width - saved.width) / 2),
      y: area.y + Math.round((area.height - saved.height) / 2) })
  })

  test('restores multiple windows across two displays without duplicating them on reload', async ({ electronApp, testSetup }) => {
    /** Seed a saved window independently of the outgoing layout code. */
    const path = '/libraries/restore-windows'
    testSetup.setLibraryFixtures(createLibraryWithCollections(path, [
      { folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks' }
    ]))
    /** Startup uses the remembered managed file. */
    const library = await testSetup.prepareLibraryFixture(path)
    await seedUserPersistence(electronApp, { lastLibraryPath: library.path })
    /** A compact window ID different from the reserved main ID. */
    const id = '11111111111111111111111111111111'
    /** Both saved windows show the same collection with independent tab identities. */
    const ids = [id, '22222222222222222222222222222222']
    for (const windowId of ids) {
      await seedTabSession(electronApp, library.id, { collections: { tasks: {} }, tabCollectionId: 'tasks' }, windowId)
    }
    /** Place the window across the real boundary between the two virtual monitors. */
    const bounds = { x: await electronApp.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds.width) - 400,
      y: 60, width: 1030, height: 720 }
    await seedLibraryState(electronApp, null, 'window', id, { ...bounds, isMaximized: false, isFullScreen: false }, 'machine-specific')
    /** The main window must stay first even when another window opens automatically. */
    const { mainWindow } = await testSetup.setupAndStart()
    expect(await mainWindow.evaluate(() => window.runtimeConfig.windowId)).toBe(MAIN_WINDOW_ID)
    await expect.poll(() => electronApp.windows().length).toBe(3)
    /** Renderer startup order is independent of the saved window IDs. */
    const restored = new Set<string>()
    for (const peer of electronApp.windows().filter((page) => page !== mainWindow)) {
      await expect(peer.getByTestId('prompt-collection-screen')).toBeVisible()
      /** Only the first saved window uses the spanning rectangle. */
      const windowId = await peer.evaluate(() => window.runtimeConfig.windowId)
      restored.add(windowId)
      if (windowId === id) expectBounds(await nativeWindowState(electronApp, peer), bounds)
    }
    expect(restored).toEqual(new Set(ids))
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('new-window-button')).toBeEnabled()
    expect(electronApp.windows()).toHaveLength(3)
    await expect(mainWindow.getByTestId('new-tab-collection-tasks').getByTitle('Open in another tab')).toBeVisible()
  })
})
