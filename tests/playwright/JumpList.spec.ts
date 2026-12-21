import type { BrowserWindow, Task } from 'electron'
import type { ElectronApplication } from 'playwright'
import { createLibraryWithCollections, setupLibraryScenario } from '../fixtures/LibraryFixtures'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { seedTabSession, seedUserPersistence } from '../helpers/UserPersistenceHelpers'
import { nativeWindowState } from '../helpers/WindowHelpers'

/** Start through the task so the original process also has the switch on ordinary relaunches. */
const { test, describe, expect } = createPlaywrightTestSuite({ launchOptions: { args: ['--new-window'] } })

/** Capture the real registration arguments without changing the Windows desktop. */
const captureTaskbar = (electronApp: ElectronApplication, mode: 'installed' | 'portable' | 'development' = 'installed') =>
  electronApp.evaluateHandle(({ app }, mode) => {
    /** Each isolated Electron process represents one distribution. */
    const taskbar = { id: '', executable: process.execPath, tasks: null as Task[] | null }
    app.setAppUserModelId = (id) => { taskbar.id = id }
    app.setUserTasks = (tasks) => {
      taskbar.tasks = tasks
      return true
    }
    Object.defineProperty(app, 'isPackaged', { value: mode !== 'development' })
    delete process.env.PORTABLE_EXECUTABLE_FILE
    delete process.env.PORTABLE_EXECUTABLE_DIR
    if (mode === 'portable') process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\Portable'
    return taskbar
  }, mode)

/** Simulate a second launch with main minimized and observe synchronous native calls on headless Windows. */
const launchAgain = (electronApp: ElectronApplication, ...args: string[]) =>
  electronApp.evaluate(({ app, BrowserWindow }, args) => {
    /** Each launch starts with just the main window. */
    const [main] = BrowserWindow.getAllWindows()
    /** Restore native behavior before the renderer resumes or the test closes the app. */
    const { isMinimized, restore, show, focus } = main
    /** Headless windows can report focus even when the app never requested it. */
    const calls: string[] = []
    main.isMinimized = () => true
    main.restore = () => { calls.push('restore') }
    main.show = () => { calls.push('show') }
    main.focus = () => { calls.push('focus') }
    try {
      app.emit('second-instance', {}, [process.execPath, ...args], process.cwd(), {})
      return { calls, windows: BrowserWindow.getAllWindows().length }
    } finally {
      Object.assign(main, { isMinimized, restore, show, focus })
    }
  }, args)

/** An unavailable task or an ordinary launch brings back the existing window. */
const activatedMain = { calls: ['restore', 'show', 'focus'], windows: 1 }

describe('Windows Jump List', () => {
  test('registers Open New Window and restores only the saved windows on a cold launch', async ({ electronApp, testSetup }) => {
    /** Record the installed executable, icon and shell command. */
    const taskbar = await captureTaskbar(electronApp)
    /** Restore a real collection in a second saved window. */
    const path = '/libraries/jump-list'
    testSetup.setLibraryFixtures(createLibraryWithCollections(path, [
      { folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks' }
    ]))
    /** Both windows belong to the remembered library. */
    const library = await testSetup.prepareLibraryFixture(path)
    await seedUserPersistence(electronApp, { lastLibraryPath: library.path })
    /** A newly created window would have a different identity. */
    const id = '11111111111111111111111111111111'
    await seedTabSession(electronApp, library.id, { collections: { tasks: {} }, tabCollectionId: 'tasks' }, id)
    await testSetup.pauseIpcChannel('window-restore')
    /** Intercept another launch after library attachment while restoration is still pending. */
    const startup = testSetup.setupAndStart()
    /** Only main exists before the saved layout can open. */
    const mainWindow = await electronApp.firstWindow()
    try {
      await expect(mainWindow.getByTestId('new-tab-button')).toBeEnabled()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toBeVisible()
      expect(await launchAgain(electronApp, '--new-window')).toEqual(activatedMain)
    } finally {
      await testSetup.resumeIpcChannel('window-restore')
    }
    await startup
    /** The shell should relaunch the same executable after the app exits. */
    const registration = await taskbar.jsonValue()
    expect(registration.id).toBe('com.cthulhuprompt')
    expect(registration.tasks).toEqual([expect.objectContaining({
      title: 'Open New Window', arguments: '--new-window', program: registration.executable,
      iconPath: registration.executable, iconIndex: 0
    })])
    await expect.poll(() => electronApp.windows().length).toBe(2)
    /** The restored peer must retain its selected collection. */
    const peer = electronApp.windows().find((page) => page !== mainWindow)!
    await expect(peer.getByTestId('prompt-collection-screen')).toBeVisible()
    expect(await peer.evaluate(() => window.runtimeConfig.windowId)).toBe(id)
    expect(electronApp.windows()).toHaveLength(2)
  })

  test('only the task opens a fresh window in the active library', async ({ electronApp, testSetup }) => {
    await captureTaskbar(electronApp)
    /** Leave a search in the original tab to distinguish it from the fresh tab. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await expect(mainWindow.getByTestId('new-window-button')).toBeEnabled()
    await mainWindow.getByTestId('new-tab-search-input').fill('original')
    /** A default-sized window would hide a missing copy of the main bounds. */
    const bounds = { x: 80, y: 100, width: 1120, height: 770 }
    await (await electronApp.browserWindow(mainWindow)).evaluate((win: BrowserWindow, rect) => win.setBounds(rect), bounds)
    expect(await launchAgain(electronApp)).toEqual(activatedMain)
    /** Subscribe before Electron constructs the new window. */
    const opened = electronApp.waitForEvent('window')
    expect(await launchAgain(electronApp, '--new-window')).toEqual({ calls: [], windows: 2 })
    /** A Jump List window follows the same placement and session rules as the title bar. */
    const peer = await opened
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('')
    await expect(peer.getByTestId('work-tab')).toHaveCount(1)
    expect(await peer.evaluate(() => window.playwrightTestControls!.projects.getLibrary()?.libraryPath))
      .toBe((await testSetup.prepareLibraryFixture()).path)
    /** Compare each dimension on the unscaled virtual display. */
    const actual = await nativeWindowState(electronApp, peer)
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(actual[key] - bounds[key]), key).toBeLessThanOrEqual(1)
    }
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('original')
  })

  test('activates main without a library and during a library switch without queuing a window', async ({ electronApp, testSetup }) => {
    await captureTaskbar(electronApp)
    /** Leave the first library closed until after the initial activation. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal', autoSetup: false } })
    expect(await launchAgain(electronApp, '--new-window')).toEqual(activatedMain)
    await testHelpers.setupLibraryViaUI()
    /** The task must observe both the enabled state and the subsequent transition back to disabled. */
    const button = mainWindow.getByTestId('new-window-button')
    await expect(button).toBeEnabled()
    /** Pause after the second library is attached but before its layout is restored. */
    const other = '/libraries/other'
    testSetup.setLibraryFixtures(setupLibraryScenario(other, 'sample'))
    testSetup.selectLibraryFixture(other)
    await testSetup.pauseIpcChannel('window-restore')
    try {
      await testHelpers.setupLibraryViaUI()
      await expect(button).toBeDisabled()
      expect(await launchAgain(electronApp, '--new-window')).toEqual(activatedMain)
    } finally {
      await testSetup.resumeIpcChannel('window-restore')
    }
    await expect(button).toBeEnabled()
    expect(electronApp.windows()).toHaveLength(1)
  })

  test('ignores the task during the final window save', async ({ electronApp, testSetup }) => {
    await captureTaskbar(electronApp)
    /** The task would normally open a window with this library attached. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await expect(mainWindow.getByTestId('new-window-button')).toBeEnabled()
    await testSetup.pauseIpcChannel('window-confirm-save')
    /** The native close completes only after the save acknowledgement reaches main. */
    const closed = mainWindow.waitForEvent('close')
    try {
      await mainWindow.evaluate(() => window.windowControls.close())
      expect(await launchAgain(electronApp, '--new-window')).toEqual({ calls: [], windows: 1 })
    } finally {
      await testSetup.resumeIpcChannel('window-confirm-save')
    }
    await closed
  })

  // Neither unsupported build should publish a task or act on the installed app's switch.
  for (const mode of ['portable', 'development'] as const) {
    test(`${mode} keeps its own taskbar identity and ignores the task`, async ({ electronApp, testSetup }) => {
      /** Intercept taskbar calls before the main window opens. */
      const taskbar = await captureTaskbar(electronApp, mode)
      /** An enabled New Window button rules out a missing library as the reason for activation. */
      const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
      await expect(mainWindow.getByTestId('new-window-button')).toBeEnabled()
      /** An empty task list would overwrite saved tasks, so verify there was no call. */
      const registration = await taskbar.jsonValue()
      expect(registration.id).toBe(mode === 'portable' ? 'com.cthulhuprompt.portable' : registration.executable)
      expect(registration.tasks).toBeNull()
      expect(await launchAgain(electronApp, '--new-window')).toEqual(activatedMain)
    })
  }
})
