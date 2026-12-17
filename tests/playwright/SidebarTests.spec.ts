import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'
import { readLibraryState, seedLibraryState } from '../helpers/UserPersistenceHelpers'

const { test, expect } = createPlaywrightTestSuite()

// Sidebar navigation and state coverage.
test.describe('Sidebar Tests', () => {
  // Screens without a sidebar stay collapsed even when their activity is activated again.
  test('keeps screens without a sidebar collapsed across activity switches and repeated clicks', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })
    const sidebar = mainWindow.getByTestId('app-sidebar')
    /** In development, Test Screen is the last screen button before the sidebar toggle. */
    const toggle = mainWindow.locator('[data-testid="nav-button-test-screen"] + [data-testid="app-sidebar-toggle-button"]')
    await expect(sidebar).toHaveCount(0)
    await expect(mainWindow.locator('.resizableSidebarPane')).toBeHidden()

    for (const screen of ['home', 'mockups', 'test-screen']) {
      await testHelpers.navigateToPromptCollections('Development')
      await expect(sidebar).toBeVisible()
      const activity = screen === 'work-tab' ? mainWindow.getByTestId('work-tab').getByRole('tab').first() : mainWindow.getByTestId(`nav-button-${screen}`)
      await activity.click()
      await expect(mainWindow.getByTestId('app-toolbar')).toHaveCount(0)
      await expect(toggle).toBeVisible()
      await expect(toggle).toBeDisabled()
      await expect(sidebar).toHaveCount(0)
      await expect(mainWindow.locator('.resizableSidebarPane')).toBeHidden()
      await expect(mainWindow.getByTestId('app-sidebar-resize-handle')).toBeHidden()
      await expect(activity).not.toHaveAttribute('aria-expanded')
      await expect(activity).not.toHaveAttribute('title', /sidebar/)
      await activity.click()
      await activity.press('Enter')
      await expect(sidebar).toHaveCount(0)
      await expect(mainWindow.locator('.resizableSidebarPane')).toBeHidden()
    }
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(toggle).toBeVisible()
    await expect(toggle).toBeDisabled()
  })

  // Each collection mode restores its own collection and status view after other modes are displayed.
  test('restores the project collection selection across activity switches', async ({ testSetup }) => {
    /** Library with distinct task and workflow collection names. */
    const path = '/libraries/sidebar-modes'
    testSetup.setLibraryFixtures({
      ...createLibraryWithCollections(path, ['Alpha', 'Beta'].map((name) => (
        { folderName: name, displayName: name, promptCollectionId: `prompt-${name}` }
      ))),
      ...createLibraryWithWorkflowCollections(path, ['Gamma', 'Delta'].map((name) => (
        { folderName: name, displayName: name, collectionId: `workflow-${name}` }
      )))
    })
    testSetup.selectLibraryFixture(path)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    /** The toolbar tracks the collection belonging to the active work tab. */
    const toolbarTitle = mainWindow.getByTestId('prompt-collection-header-collection')
    /** Collection screen title identifying the displayed collection. */
    const collectionTitle = mainWindow.getByTestId('prompt-collection-title')

    await testHelpers.navigateToPromptCollections('Beta')
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toHaveAttribute('aria-pressed', 'true')
    await test.step('Open the workflow tile from the task collection', async () => {
      await mainWindow.getByTestId('toolbar-all-projects').click()
      const task = mainWindow.getByTestId('new-tab-collection-prompt-Beta')
      const workflow = mainWindow.getByTestId('new-tab-collection-workflow-Delta')
      await expect(task.locator('svg').first()).toContainClass('lucide-file-text')
      await expect(workflow.locator('svg').first()).toContainClass('lucide-layers')
      await workflow.click()
    })
    await expect(toolbarTitle).toHaveText('Delta')
    await expect(collectionTitle).toHaveText('Delta')
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toHaveAttribute('aria-pressed', 'true')

    // The project reopens its last collection of either kind, and each collection keeps its status mode.
    await testHelpers.navigateToHomeScreen()
    await expect(toolbarTitle).toHaveCount(0)
    await mainWindow.getByTestId('work-tab').getByRole('tab').first().click()
    await expect(toolbarTitle).toHaveText('Delta')
    await expect(collectionTitle).toHaveText('Delta')
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toHaveAttribute('aria-pressed', 'true')
    await testHelpers.navigateToPromptCollections('Beta')
    await expect(collectionTitle).toHaveText('Beta')
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toHaveAttribute('aria-pressed', 'true')
  })

  test('shows the title bar and supports Home and Settings without a library', async ({ electronApp, testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })

    await test.step('Check the app icon, navigation buttons and rotating Test Screen tooltip', async () => {
      /** App icon at the start of the title bar. */
      const appIcon = mainWindow.locator('.titlebar__app-icon')
      /** Test Screen button whose tooltip changes on every hover. */
      const testScreenButton = mainWindow.getByTestId('nav-button-test-screen')

      await expect(appIcon).toHaveAttribute('alt', 'Cthulhu Prompt icon')
      await expect(appIcon).not.toHaveAttribute('title')
      await expect(appIcon).toHaveCSS('width', '20px')
      await expect(appIcon).toHaveCSS('height', '20px')
      await expect(mainWindow.getByTestId('activity-bar-mascot')).toHaveCount(0)
      await expect(mainWindow.locator('.titlebar')).toHaveCSS('height', '44px')
      // Screen and update buttons moved out of the activity bar into the title bar.
      for (const testId of ['nav-button-home', 'nav-button-settings', 'nav-button-mockups', 'nav-button-test-screen', 'app-updates-button']) {
        await expect(mainWindow.locator(`.titlebar [data-testid="${testId}"]`)).toBeVisible()
        await expect(mainWindow.getByTestId('app-activity-bar').getByTestId(testId)).toHaveCount(0)
      }

      /** Tooltip shown before the hover replaces it. */
      const tooltip = await testScreenButton.getAttribute('title')
      await testScreenButton.hover()
      await expect(testScreenButton).not.toHaveAttribute('title', tooltip!)
      await expect(testScreenButton).toHaveAttribute('aria-label', 'Test Screen')
    })

    await test.step('Keep Home active on repeated clicks and open Settings', async () => {
      const expectedVersion = await electronApp.evaluate(({ app }) => app.getVersion())

      await testHelpers.assertHomeActive()
      expect(await testHelpers.isLibraryReady()).toBe(false)

      const settingsButton = mainWindow.locator('[data-testid="nav-button-settings"]')
      await expect(settingsButton).toBeVisible()
      await expect(settingsButton).toBeEnabled()

      await testHelpers.navigateToHomeScreen()
      await testHelpers.assertHomeActive()
      await testHelpers.navigateToSettingsScreen()
      expect(await testHelpers.getActiveScreen()).toBe('settings')

      expect(await testHelpers.isNavButtonActive('System Settings')).toBe(true)
      await expect(mainWindow.locator('[data-testid="about-version-display-value"]')).toHaveText(
        `v${expectedVersion}`
      )
    })
  })

  // Repeated activity clicks never hide the sidebar, while switching activities still forces it open.
  test('keeps the sidebar open on repeated activity clicks and opens it when switching activities', async ({
    electronApp,
    testSetup
  }) => {
    // A saved collapsed preference proves that switching activities overrides it.
    await seedLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID, {
      appSidebarExpanded: false
    })
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })
    /** Sidebar shared by both sidebar activities. */
    const sidebar = mainWindow.getByTestId('app-sidebar')
    /** Sash shown only while the sidebar is expanded. */
    const resizeHandle = mainWindow.getByTestId('app-sidebar-resize-handle')
    /** Reads whether the title bar's Enter/Space handler maximized the window. */
    const isMaximized = () => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMaximized())
    /** Window state that keyboard presses on title bar buttons must not change. */
    const initiallyMaximized = await isMaximized()
    await expect(sidebar).toHaveCount(0)
    expect((await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))?.appSidebarExpanded).toBe(false)

    for (const screen of ['settings', 'work-tab']) {
      if (screen === 'work-tab') await testHelpers.navigateToPromptCollections('Development')
      /** Activity whose screen shows a sidebar. */
      const activity = screen === 'work-tab' ? mainWindow.getByTestId('work-tab').getByRole('tab').first() : mainWindow.getByTestId(`nav-button-${screen}`)
      // Keyboard activation reaches the title bar's Settings button instead of maximizing the window.
      await activity.press('Enter')
      await expect(activity).toHaveAttribute(screen === 'work-tab' ? 'aria-selected' : 'aria-current', screen === 'work-tab' ? 'true' : 'page')
      await expect(sidebar).toBeVisible()
      await expect(resizeHandle).toBeVisible()
      await expect(mainWindow.locator('[aria-current="page"][data-testid^="nav-button-"]')).toHaveCount(screen === 'work-tab' ? 0 : 1)
      await expect(activity).not.toHaveAttribute('aria-expanded')
      await expect(activity).not.toHaveAttribute('title', /sidebar/)

      // Pointer and keyboard repeats leave the screen and its sidebar unchanged.
      await activity.click()
      await activity.press('Enter')
      await activity.press('Space')
      await expect(activity).toHaveAttribute(screen === 'work-tab' ? 'aria-selected' : 'aria-current', screen === 'work-tab' ? 'true' : 'page')
      await expect(sidebar).toBeVisible()
      await expect(resizeHandle).toBeVisible()
      expect(await isMaximized()).toBe(initiallyMaximized)
    }
    await expect.poll(async () =>
      (await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))?.appSidebarExpanded
    ).toBe(true)

    // Re-clicking the active project keeps its selected collection and prompt.
    await testHelpers.navigateToPromptCollections('Development')
    /** Prompt selected before the repeated click. */
    const selectedPrompt = mainWindow.getByTestId('prompt-tree-active-prompt-dev-1')
    await selectedPrompt.click()
    await expect(selectedPrompt).toHaveAttribute('aria-current', 'true')
    /** Collection title that must survive the repeated click. */
    const collectionTitle = mainWindow.getByTestId('prompt-collection-title')
    const selectedCollectionTitle = await collectionTitle.textContent()
    await mainWindow.getByTestId('work-tab').getByRole('tab').first().click()
    await expect(selectedPrompt).toHaveAttribute('aria-current', 'true')
    await expect(collectionTitle).toHaveText(selectedCollectionTitle!)
    await expect(sidebar).toBeVisible()
  })
})
