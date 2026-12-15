import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { rows } from '../helpers/LibraryDatabaseHelpers'
import { createLibraryWithCollections, createLibraryWithWorkflowCollections } from '../fixtures/LibraryFixtures'
import {
  readUserPersistence,
  readTabSession,
  runSqlQuery,
  runSqlStatement,
  seedUserPersistence,
  seedTabSession
} from '../helpers/UserPersistenceHelpers'

/** Shared Electron fixtures and assertions for the Welcome experience. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('Welcome Dialog', () => {
  test('keeps the default library and starter state if remembering the first-launch path fails', async ({ electronApp }) => {
    /** A fresh profile has no managed files or library-specific preference rows. */
    const directory = join(await electronApp.evaluate(({ app }) => app.getPath('userData')), 'Libraries')
    /** Compare every persisted application preference, including absent fields. */
    const preferencesSql = "SELECT * FROM library_state WHERE state_type IN ('application-machine', 'application-user') ORDER BY state_type"
    /** Application preferences before the first-launch transaction. */
    const before = await rows(electronApp, preferencesSql)
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER reject_first_path BEFORE INSERT ON library_state
      WHEN NEW.state_type = 'application-machine' AND json_extract(NEW.data_json, '$.lastLibraryPath') IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'First-launch path failed'); END`)

    /** Capture the fatal startup result and keep the isolated in-memory database available for inspection. */
    const failure = await electronApp.evaluate(({ app, dialog }) => {
      /** Restore Electron's exit and dialog behavior after this startup attempt. */
      const exit = app.exit
      /** Native error reporting resumes before fixture teardown. */
      const showErrorBox = dialog.showErrorBox
      /** Message that production startup would display before exiting. */
      let message = ''
      /** Report a startup that unexpectedly succeeds or stalls. */
      let timeout: ReturnType<typeof setTimeout>
      return new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Expected first-launch initialization to fail')), 10000)
        dialog.showErrorBox = (_title, detail) => { message = detail }
        app.exit = (code) => { resolve({ code, message }) }
        app.emit('test-complete-startup', { requestId: 'first-launch-path-failure' })
      }).finally(() => {
        clearTimeout(timeout)
        app.exit = exit
        dialog.showErrorBox = showErrorBox
      })
    })
    expect(failure).toEqual({ code: 1, message: expect.stringContaining('First-launch path failed') })
    // Creation committed before the path, so the next launch lists this library on Home instead of seeding another.
    expect(await readdir(directory)).toEqual(['DefaultLibrary.cthulhuprompt'])
    expect(await rows(electronApp, 'SELECT state_type FROM library_state WHERE library_id IS NOT NULL ORDER BY state_type')).toEqual([
      { state_type: 'collection-order' },
      { state_type: 'project-order' },
      ...Array(3).fill({ state_type: 'tab-machine' }),
      ...Array(3).fill({ state_type: 'tab-user' }),
      { state_type: 'window-tabs' }
    ])
    expect(await rows(electronApp, preferencesSql)).toEqual(before)
  })

  test('opens the seeded Default Library on first launch and records Welcome before dismissal', async ({
    electronApp,
    testSetup
  }) => {
    expect((await readUserPersistence(electronApp)).hasShownWelcome).toBe(0)
    /** First launch keeps the fresh profile's Welcome default instead of marking a returning user. */
    const { mainWindow } = await testSetup.setupAndStart({ firstLaunch: true })
    /** Visible introduction whose persistence must not depend on closing it. */
    const welcome = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect(welcome).toBeVisible()
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks')
    expect((await runSqlQuery(electronApp, "SELECT COUNT(*) AS count FROM content.records WHERE kind = 'promptWorkflow'")).rows)
      .toEqual([{ count: 3 }])
    await expect(welcome.getByRole('heading', { level: 2 })).toHaveText([
      'Make the library yours',
      'Write a workflow',
      'Add a task',
      'Pick a workflow. Copy and go.'
    ])
    await expect(welcome.getByRole('button', { name: 'Open My Tasks' })).toBeVisible()
    await expect(welcome.getByRole('button', { name: /library/i })).toHaveCount(0)
    await expect(welcome.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Your first prompt, from library to clipboard.'
    )
    /** Walkthrough steps point first-time users to the controls and tabs they will see. */
    const steps = welcome.getByRole('listitem')
    await expect(steps).toHaveCount(4)
    await expect(steps.nth(0)).toContainText('rename the default library on Home, and rename its project and collections')
    await expect(steps.nth(0)).toContainText('tabs at the top to switch between open collections')
    await expect(steps.nth(0)).toContainText('open another collection, click + (New Tab)')
    await expect(steps.nth(1)).toContainText('Optional')
    await expect(steps.nth(1)).toContainText('My Workflows tab')
    await expect(steps.nth(2)).toContainText('My Tasks tab')
    // The copy step names and shows the task editor's copy buttons.
    await expect(steps.nth(3)).toContainText('click Copy with Workflow to choose a workflow')
    await expect(steps.nth(3)).toContainText('or Copy without Workflow to copy the task as written')
    await expect(steps.nth(3).locator('svg').first()).toContainClass('lucide-copy-layers')
    await expect.poll(async () => (await readUserPersistence(electronApp)).hasShownWelcome).toBe(1)
    await expect(welcome).toBeVisible()
    /** Real profile path verifies the default went into the managed library folder. */
    const profile = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    expect((await readUserPersistence(electronApp)).lastLibraryPath).toBe(join(profile, 'Libraries', 'DefaultLibrary.cthulhuprompt'))
    await welcome.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(welcome).toHaveCount(0)
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Workflows'])
    await expect(mainWindow.getByRole('tab', { name: 'My Tasks', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(mainWindow.getByTestId('prompt-title')).toHaveCount(3)
    await mainWindow.getByTestId('prompt-title').first().fill('My first edit')
    // Leaving the library flushes pending edits; opening it again checks persistence.
    await mainWindow.getByTestId('nav-button-home').click()
    await expect(mainWindow.getByTestId('home-primary-card')).toContainText('Default Library')
    await mainWindow.getByTestId('close-library-button').click()
    await expect(mainWindow.getByTestId('close-library-button')).toBeDisabled()
    await expect.poll(async () => (await readUserPersistence(electronApp)).lastLibraryPath).toBeNull()
    await mainWindow.reload()
    await expect(mainWindow.locator('[data-testid="home-screen"]')).toBeVisible()
    await expect(mainWindow.locator('[data-testid="startup-loading-overlay"]')).toHaveCount(0)
    await expect(welcome).toHaveCount(0)
    await mainWindow.getByTestId('open-library-button').click()
    await mainWindow.getByTestId('open-library-option').getByText('Default Library', { exact: true }).click()
    await mainWindow.getByRole('tab', { name: 'My Tasks', exact: true }).click()
    await expect(mainWindow.getByTestId('prompt-title').first()).toHaveValue('My first edit')
  })

  test('shows Welcome over the remembered library screen and preserves it on Cancel', async ({
    electronApp,
    testSetup
  }) => {
    /** Existing library with a previously selected non-Home screen. */
    const libraryPath = '/libraries/welcome-existing'
    /** Disk fixture supplies the same library ID used by SQLite screen persistence. */
    const filesystem = createLibraryWithCollections(libraryPath, [])
    /** Library identity read from its on-disk metadata. */
    const { id: libraryId } = JSON.parse(filesystem[`${libraryPath}/library.json`]!)
    testSetup.setLibraryFixtures(filesystem)
    await seedUserPersistence(electronApp, {
      lastLibraryPath: (await testSetup.prepareLibraryFixture(libraryPath)).path,
      appSidebarWidthPx: 290
    })
    await seedTabSession(electronApp, libraryId, { collections: {}, selectedTabId: 'settings' })
    /** Startup restores the saved screen even when Welcome has never been shown. */
    const { mainWindow } = await testSetup.setupAndStart({ firstLaunch: true })
    /** Welcome over the restored Settings screen. */
    const welcome = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect(welcome).toBeVisible()
    await expect(mainWindow.getByTestId('settings-screen')).toBeVisible()
    /** Only the remembered library should be present after startup. */
    const profile = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    expect((await readdir(join(profile, 'Libraries'))).filter((file) => file.endsWith('.cthulhuprompt'))).toEqual(['welcome-existing.cthulhuprompt'])
    await expect.poll(async () => await readUserPersistence(electronApp)).toEqual({
      lastLibraryPath: join(profile, 'Libraries', 'welcome-existing.cthulhuprompt'),
      appSidebarWidthPx: 290,
      hasShownWelcome: 1,
      settingsCollapsedSectionIds: [],
      settingsScrollTopPx: 0,
    })
    await welcome.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(mainWindow.getByTestId('settings-screen')).toBeVisible()
    await expect.poll(async () => (await readTabSession(electronApp, libraryId)).user?.selectedTabId).toBe('settings')
    await mainWindow.reload()
    await expect(mainWindow.locator('[data-testid="settings-screen"]')).toBeVisible()
    await expect(mainWindow.locator('[data-testid="startup-loading-overlay"]')).toHaveCount(0)
    await expect(welcome).toHaveCount(0)
  })

  test('centers Welcome on Home, blocks outside clicks and focus, and closes with Escape', async ({ testSetup }) => {
    /** Production Welcome dialog verifies the Dialog wrapper, independently of the gallery. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await mainWindow.getByTestId('show-welcome-button').click()
    /** Existing centered dialog must inherit Popup's native interaction blocking. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect(dialog).toBeVisible()
    await expect.poll(() => dialog.locator('.cthulhuUiPopupSurface').evaluate((element) => {
      /** Centered card bounds preserve the original dialog layout within one CSS pixel. */
      const bounds = element.getBoundingClientRect()
      return Math.abs(bounds.left + bounds.width / 2 - window.innerWidth / 2) <= 1 &&
        Math.abs(bounds.top + bounds.height / 2 - window.innerHeight / 2) <= 1
    })).toBe(true)
    await mainWindow.getByTestId('nav-button-settings').focus()
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
    await mainWindow.mouse.click(5, 5)
    await expect(dialog).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(mainWindow.getByTestId('show-welcome-button')).toBeFocused()
    await testHelpers.navigateToSettingsScreen()
    await expect(mainWindow.getByTestId('settings-screen')).toBeVisible()
  })

  test('opens My Tasks from Home and reopens its collection when the tab was closed', async ({ testSetup }) => {
    /** New users start with all three starter collections open. */
    const { mainWindow } = await testSetup.setupAndStart({ firstLaunch: true })
    /** Primary action reused on first launch and when reopened from Home. */
    const open = mainWindow.getByRole('button', { name: 'Open My Tasks', exact: true })
    await open.click()
    /** Work tab order distinguishes selection from opening a duplicate tab. */
    const tabs = mainWindow.getByTestId('work-tab').getByRole('tab')
    await mainWindow.getByTestId('nav-button-home').click()
    await mainWindow.getByTestId('show-welcome-button').click()
    await open.click()
    await expect(tabs).toHaveText(['My Tasks', 'My Routines', 'My Workflows'])
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
    await mainWindow.getByTestId('work-tab-close').first().press('Enter')
    await expect(tabs).toHaveText(['My Routines', 'My Workflows'])
    await mainWindow.getByTestId('nav-button-home').click()
    await mainWindow.getByTestId('show-welcome-button').click()
    await open.click()
    await expect(tabs).toHaveText(['My Routines', 'My Workflows', 'My Tasks'])
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks')
  })

  test('leaves a populated catalog alone and opens a New Tab if My Tasks is absent', async ({ testSetup, electronApp }) => {
    /** An existing managed library with no remembered selection. */
    const libraryPath = '/libraries/welcome-open'
    // A workflow collection already owns the target name in this project.
    testSetup.setLibraryFixtures({
      ...createLibraryWithWorkflowCollections(libraryPath, [{ folderName: 'MyTasks', displayName: 'My Tasks' }]),
      ...createLibraryWithCollections(libraryPath, [{
        folderName: 'MyTasks2', displayName: 'My Tasks 2',
        prompts: [{ id: 'existing-task', title: '', fallbackTitle: 'New Task 2', promptText: 'Existing task text' }]
      }])
    })
    testSetup.selectLibraryFixture(libraryPath)
    /** Publishing the managed database lists it in the catalog without opening it. */
    const { name } = await testSetup.prepareLibraryFixture()
    /** Welcome can still be read with no library open. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ firstLaunch: true })
    /** Dialog shared by startup and Home. */
    const welcome = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect(welcome).toBeVisible()
    await expect(welcome.getByTestId('welcome-open-tab-button')).toHaveCount(0)
    await welcome.getByRole('button', { name: 'Cancel' }).click()
    expect((await readUserPersistence(electronApp)).lastLibraryPath).toBeNull()
    await mainWindow.getByTestId('open-library-button').click()
    /** The fixture must be visible before checking the populated catalog for an unwanted default. */
    const picker = mainWindow.getByRole('dialog', { name: 'Open Library' })
    await expect(picker.getByText(name, { exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Default Library' })).toHaveCount(0)
    await picker.getByText(name, { exact: true }).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })).toHaveCount(0)
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await testHelpers.navigateToHomeScreen()
    await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toContainText(libraryPath.split('/').at(-1)! + '.cthulhuprompt')
    await mainWindow.locator('[data-testid="show-welcome-button"]').click()
    await welcome.getByRole('button', { name: 'Open New Tab' }).click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('work-tab')).toHaveCount(2)
    await expect(mainWindow.getByTestId('work-tab').last()).toHaveAttribute('data-selected', 'true')
    await mainWindow.getByText('My Tasks 2', { exact: true }).click()
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks 2')
    await expect(mainWindow.getByTestId('prompt-title')).toHaveAttribute('placeholder', 'New Task 2...')
    await mainWindow.getByTestId('prompt-divider-add-initial').click()
    await expect(mainWindow.getByTestId('prompt-title').first()).toHaveAttribute('placeholder', 'New Task...')
  })

  test('keeps content and actions reachable at the minimum window size', async ({ electronApp, testSetup }) => {
    /** Small supported window exercises the scrollable Welcome body. */
    const { mainWindow } = await testSetup.setupAndStart({ firstLaunch: true })
    /** Native content dimensions exclude the window frame from the renderer target size. */
    const contentSize = await electronApp.evaluate(({ BrowserWindow }) => {
      /** Main window resized before reading its supported content dimensions. */
      const window = BrowserWindow.getAllWindows()[0]!
      window.setSize(800, 600)
      return window.getContentSize()
    })
    await expect.poll(async () => mainWindow.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual(contentSize)
    /** Dialog must fit inside the viewport without hiding its close or action buttons. */
    const welcome = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect.poll(async () => welcome.locator('.cthulhuUiPopupSurface').evaluate((element) => {
      /** Visible dialog bounds after the Electron resize reaches the renderer. */
      const bounds = element.getBoundingClientRect()
      return bounds.top >= -1 && bounds.bottom <= window.innerHeight + 1
    })).toBe(true)
    await expect(welcome.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(welcome.getByRole('button', { name: 'Open My Tasks' })).toBeInViewport({ ratio: 1 })
    await expect(welcome.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 })
    /** Shared row columns must stay aligned when descriptions and tips wrap. */
    const rows = welcome.getByRole('listitem')
    await expect(rows).toHaveCount(4)
    // Step index checks that all four numbers and their wrapped content remain reachable.
    for (let index = 0; index < 4; index += 1) {
      /** Current step is scrolled into view before checking its full content. */
      const row = rows.nth(index)
      await row.scrollIntoViewIfNeeded()
      await expect(row).toBeInViewport({ ratio: 1 })
      await expect(row.locator(':scope > span')).toHaveText(String(index + 1))
    }
    await expect.poll(async () => rows.evaluateAll((elements) => {
      /** Horizontal bounds reveal column drift and content overflowing the dialog body. */
      const bounds = elements.map((element) => ({
        number: element.firstElementChild!.getBoundingClientRect().left,
        title: element.querySelector('h2')!.getBoundingClientRect().left,
        description: element.querySelector('p')!.getBoundingClientRect().left,
        tip: element.querySelector('p')!.nextElementSibling!.getBoundingClientRect().left,
        overflows: element.scrollWidth > element.clientWidth + 1
      }))
      return bounds.every((row) =>
        Math.abs(row.number - bounds[0]!.number) <= 1 &&
        Math.abs(row.title - bounds[0]!.title) <= 1 &&
        Math.abs(row.description - bounds[0]!.description) <= 1 &&
        Math.abs(row.tip - row.description) <= 1 && !row.overflows
      )
    })).toBe(true)
    await welcome.getByRole('heading', { name: 'Pick a workflow. Copy and go.', exact: true }).scrollIntoViewIfNeeded()
    await expect(welcome.getByRole('heading', { name: 'Pick a workflow. Copy and go.', exact: true })).toBeInViewport()
    await expect(welcome.getByRole('button', { name: 'Open My Tasks' })).toBeInViewport({ ratio: 1 })
    await expect(welcome.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 })
  })
})
