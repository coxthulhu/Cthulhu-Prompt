import { findCollection } from '../helpers/LibraryDatabaseHelpers'
import { runSqlQuery } from '../helpers/UserPersistenceHelpers'
import { runSqlStatement, readTabSession, readLibraryCollectionOrder } from '../helpers/UserPersistenceHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithInstructionSetCollections
} from '../fixtures/LibraryFixtures'
import { PromptStatus } from '@shared/domain/prompt/Prompt'

const { test, describe, expect } = createPlaywrightTestSuite()


describe('Home Screen', () => {
  test('shows the get started state on launch without a library', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    // Confirm the app rendered the home screen before checking state.
    await expect(mainWindow.locator('[data-testid="home-screen"]')).toBeVisible()
    await expect(mainWindow.locator('[data-testid="create-library-button"]')).toBeVisible()
    await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toHaveCount(0)
    await expect(mainWindow.getByTestId('home-primary-card')).toContainText(
      'Open a library or create one to get started.'
    )
    // New tabs need a library, so Home does not prompt for one yet and Open stays the accent action.
    await expect(mainWindow.getByTestId('home-new-tab-card')).toHaveCount(0)
    await expect(mainWindow.getByTestId('open-library-button')).toHaveAttribute('data-variant', 'accent')
    await expect(mainWindow.locator('.sidebarPromptTreeStatus')).toHaveCount(0)

    expect(await testHelpers.isLibraryGetStarted()).toBe(true)
    expect(await testHelpers.isLibraryReady()).toBe(false)
  })

  test('renders the base home layout structure', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })

    // Validate key structural elements without relying on text matching.
    const pageStructure = await testHelpers.validatePageStructure()
    expect(pageStructure.hasMainElement).toBe(true)
    expect(pageStructure.hasSidebar).toBe(false)
    expect(pageStructure.hasWelcomeText).toBe(true)

    await expect(mainWindow.getByTestId('home-title')).toHaveText('Cthulhu Prompt')
    await expect(mainWindow.getByTestId('home-primary-card')).toContainText('No library open')
    await expect(mainWindow.getByTestId('close-library-button')).toBeDisabled()
    await expect(mainWindow.getByTestId('home-open-library-folder-button')).toBeDisabled()
    // Without a library there is no name to rename, so the title has no pencil.
    await expect(mainWindow.getByTestId('library-title-edit')).toHaveCount(0)
    await expect(mainWindow.getByTestId('show-welcome-button')).toBeVisible()
    await expect(mainWindow.getByTestId('get-started-github-issues-link')).toHaveAttribute(
      'href',
      'https://github.com/coxthulhu/Cthulhu-Prompt/issues'
    )
  })

  test('places the library rename pencil after the library title', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })

    await testHelpers.navigateToHomeScreen()
    const card = mainWindow.getByTestId('home-primary-card')
    /** Library name title in the card's summary row. */
    const title = card.locator('.cthulhuUiRow .cthulhuUiTitle')
    const pencil = mainWindow.getByTestId('library-title-edit')
    await expect(title).toHaveText('minimal')
    await expect(pencil).toBeEnabled()
    await expect(pencil).toHaveAttribute('aria-label', 'Rename library')
    // The action row no longer carries a separate Rename button.
    await expect(card.getByRole('button', { name: 'Rename', exact: true })).toHaveCount(0)

    const [titleBox, pencilBox, lineBox] = await Promise.all([
      title.boundingBox(),
      pencil.boundingBox(),
      card.locator('.cthulhuUiRowLabelLine').boundingBox()
    ])
    // The pencil follows the title at the same gap as the collection title's pencil, inside the title line.
    expect(Math.abs(pencilBox!.x - (titleBox!.x + titleBox!.width) - 11)).toBeLessThanOrEqual(1)
    expect(pencilBox!.y).toBeGreaterThanOrEqual(lineBox!.y - 1)
    expect(pencilBox!.y + pencilBox!.height).toBeLessThanOrEqual(lineBox!.y + lineBox!.height + 1)
    expect(Math.abs(lineBox!.height - titleBox!.height)).toBeLessThanOrEqual(1)

    await pencil.click()
    await expect(mainWindow.getByTestId('rename-library-name-input')).toHaveValue('minimal')
  })

  test('keeps the library card and actions within the screen at narrow and wide sizes', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })

    await mainWindow.getByTestId('nav-button-home').click()
    for (const width of [800, 1400]) {
      await electronApp.evaluate(({ BrowserWindow }, windowWidth) => {
        const window = BrowserWindow.getAllWindows()[0]
        if (!window) throw new Error('Missing main window')
        window.setSize(windowWidth, 600)
      }, width)

      const homeScreen = mainWindow.getByTestId('home-screen')
      await expect(mainWindow.getByTestId('home-title')).toBeInViewport()
      await expect(mainWindow.getByTestId('close-library-button')).toBeInViewport()
      await expect
        .poll(() => homeScreen.evaluate((element) => element.scrollWidth - element.clientWidth))
        .toBeLessThanOrEqual(1)

      const [screenBox, cardBox, titleBox, openBox, closeBox] = await Promise.all([
        homeScreen.boundingBox(),
        mainWindow.getByTestId('home-primary-card').boundingBox(),
        mainWindow.getByTestId('home-title').boundingBox(),
        mainWindow.getByTestId('open-library-button').boundingBox(),
        mainWindow.getByTestId('close-library-button').boundingBox()
      ])
      expect(cardBox!.width).toBeLessThanOrEqual(781)
      expect(cardBox!.x).toBeGreaterThanOrEqual(screenBox!.x)
      expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(screenBox!.x + screenBox!.width + 1)
      expect(cardBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height)
      expect(Math.abs(openBox!.y - closeBox!.y)).toBeLessThanOrEqual(1)
      expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(cardBox!.y + cardBox!.height)
    }
  })

  test('prompts for a New Tab only while the open library has no tabs', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    /** Home callout that points an open library without tabs to the tab bar. */
    const newTabCard = mainWindow.getByTestId('home-new-tab-card')
    /** Work tabs in the title bar. */
    const workTabs = mainWindow.getByTestId('work-tab')

    // The library restores with its initial tab, so Home has no callout.
    await expect(workTabs).toHaveCount(1)
    await testHelpers.navigateToHomeScreen()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(newTabCard).toHaveCount(0)

    // Closing the last tab shows the callout, whose New Tab button is the only accent action.
    // Keyboard closing avoids the mouse close's held strip width, which polls the real OS cursor.
    await mainWindow.getByTestId('work-tab-close').press('Enter')
    await expect(workTabs).toHaveCount(0)
    await expect(newTabCard).toBeVisible()
    await expect(
      mainWindow.getByTestId('home-screen').locator('button[data-variant="accent"]')
    ).toHaveText('New Tab')

    // The callout's button opens and selects a New Tab, like the title bar's New Tab button.
    await mainWindow.getByTestId('home-new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(workTabs).toHaveCount(1)
    await expect(workTabs).toHaveAttribute('data-selected', 'true')
    await testHelpers.navigateToHomeScreen()
    await expect(newTabCard).toHaveCount(0)
  })

  describe('Library Management', () => {
    test('counts every prompt and collection type in the library statistics', async ({
      testSetup
    }) => {
      const libraryPath = '/libraries/home-library-statistics'
      const filesystem = {
        ...createLibraryWithCollections(libraryPath, [
          {
            folderName: 'Tasks',
            displayName: 'Tasks',
            promptCollectionId: 'home-task-collection',
            prompts: [
              { id: 'home-active', title: 'Active', promptText: 'Active prompt' },
              {
                id: 'home-completed',
                title: 'Completed',
                promptText: 'Completed prompt',
                status: PromptStatus.Completed,
                finalizedAt: '2026-09-09T12:00:00.000Z'
              },
              {
                id: 'home-archived',
                title: 'Archived',
                promptText: 'Archived prompt',
                status: PromptStatus.Archived,
                finalizedAt: '2026-09-08T12:00:00.000Z'
              }
            ]
          }
        ]),
        ...createLibraryWithInstructionSetCollections(libraryPath, [
          {
            folderName: 'Instruction Sets',
            displayName: 'Instruction Sets',
            collectionId: 'home-instruction-set-collection',
            instructionSets: [
              { id: 'home-instruction-set-one', title: 'Instruction Set One', instructionSetText: 'First instruction set' },
              { id: 'home-instruction-set-two', title: 'Instruction Set Two', instructionSetText: 'Second instruction set' }
            ]
          }
        ])
      }

      testSetup.setLibraryFixtures(filesystem)
      testSetup.selectLibraryFixture(libraryPath)
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'none' }
      })

      await testHelpers.setupLibraryViaUI()

      await testHelpers.navigateToHomeScreen()
      const promptStat = mainWindow.locator('[data-testid="home-prompt-count-stat"]')
      await expect(promptStat.locator('strong')).toHaveText('5')
      await expect(promptStat).toContainText('Prompts')
      const promptCollectionStat = mainWindow.locator(
        '[data-testid="home-prompt-collection-count-stat"]'
      )
      await expect(promptCollectionStat.locator('strong')).toHaveText('3')
      await expect(promptCollectionStat.locator('span')).toHaveText('Collections')
    })

    test('closes a library after category management has mounted', async ({ testSetup }) => {
      const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
        library: { scenario: 'categories' }
      })

      expect(librarySetupResult!.setupDialogAppeared).toBe(false)
      expect(librarySetupResult!.libraryReady).toBe(true)

      await testHelpers.navigateToHomeScreen()
      await testHelpers.assertLibraryReadyPath('/libraries/categories')
      await testHelpers.navigateToPromptCollections('Main')
      await mainWindow.locator('[data-testid="prompt-collection-manage-categories-button"]').click()
      await expect(mainWindow.getByRole('dialog', { name: 'Manage Categories' })).toBeVisible()
      await mainWindow.locator('[data-testid="manage-categories-close-button"]').click()
      await testHelpers.navigateToHomeScreen()

      await testHelpers.clearLibraryViaUI()
      expect(await testHelpers.isLibraryGetStarted()).toBe(true)
      expect(await testHelpers.isLibraryReady()).toBe(false)
    })

    test('keeps library ready across navigation', async ({ testSetup }) => {
      const { testHelpers, librarySetupResult } = await testSetup.setupAndStart({
        library: { scenario: 'minimal' }
      })

      expect(librarySetupResult!.libraryReady).toBe(true)

      await testHelpers.navigateToSettingsScreen()
      await testHelpers.navigateToHomeScreen()

      expect(await testHelpers.isLibraryReady()).toBe(true)
    })

    test('initializes a missing SQLite collection order during load', async ({
      electronApp,
      testSetup
    }) => {
      const libraryPath = '/libraries/missing-collection-order'
      const filesystem = createLibraryWithCollections(libraryPath, [
        {
          folderName: 'Examples',
          displayName: 'Examples',
          promptCollectionId: 'collection-examples'
        }
      ])


      testSetup.setLibraryFixtures(filesystem)
      testSetup.selectLibraryFixture(libraryPath)
      await testSetup.prepareLibraryFixture(libraryPath)
      await runSqlStatement(electronApp, "DELETE FROM library_state WHERE state_type = 'collection-order'")
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'none' }
      })

      await testHelpers.setupLibraryViaUI()

      await mainWindow.getByTestId('nav-button-home').click()
      await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toBeVisible()
      await expect(
        mainWindow.locator('[role="dialog"][aria-label="Failed to Open Library"]')
      ).toHaveCount(0)
      expect(await testHelpers.isLibraryReady()).toBe(true)
      expect(await readLibraryCollectionOrder(electronApp, libraryPath)).toEqual({ entries: [{ kind: 'collection', id: 'collection-examples' },
        { kind: 'collection', id: (await findCollection(electronApp, 'MyRoutines', 'routine'))!.id }] })
    })

    test('shows create dialog for empty directory creation and completes setup', async ({
      electronApp,
      testSetup
    }) => {
      /** Running application and helpers used to create and inspect a new library. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'empty', path: '/empty-directory', autoSetup: false }
      })

      /** Successful UI creation result for the new library. */
      const setupResult = await testHelpers.createLibraryViaUI()
      expect(setupResult.setupDialogAppeared).toBe(true)
      expect(setupResult.libraryReady).toBe(true)
      /** All three collection tabs open as part of library creation. */
      const tabs = mainWindow.getByTestId('work-tab').getByRole('tab')
      await expect(tabs).toHaveText(['My Tasks', 'My Routines', 'My Instruction Sets'])
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
      await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks')
      await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')

      // The newly created session survives a reload with the same selected collection.
      await mainWindow.reload()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
      await expect(tabs).toHaveText(['My Tasks', 'My Routines', 'My Instruction Sets'])
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
      await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks')
      await testHelpers.navigateToHomeScreen()
      /** Created library root shown by the ready-state home screen. */
      const libraryPath = await testHelpers.getDisplayedLibraryPath()
      expect(libraryPath).not.toBeNull()
      /** Persisted identity lets the test wait for later user changes before reopening. */
      const libraryId = (await runSqlQuery(electronApp, 'SELECT id FROM content.library')).rows![0].id as string

      // Later selection and tab closure must replace the initial defaults permanently.
      await tabs.nth(1).click()
      await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Routines')
      await mainWindow.getByTestId('work-tab-close').nth(0).press('Enter')
      await expect(tabs).toHaveText(['My Routines', 'My Instruction Sets'])
      await expect.poll(async () => {
        /** Observe the saved two remaining tabs before reloading the renderer. */
        const saved = (await readTabSession(electronApp, libraryId)).user
        return [saved?.tabs.length, saved?.selectedTabId === saved?.tabs[0]?.id]
      }).toEqual([2, true])
      await mainWindow.reload()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
      await expect(tabs).toHaveText(['My Routines', 'My Instruction Sets'])
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
      await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Routines')
    })

    test('keeps create library dialog open after outside click', async ({ testSetup }) => {
      const { mainWindow } = await testSetup.setupAndStart({
        library: { scenario: 'none' }
      })

      await mainWindow.click('[data-testid="create-library-button"]')

      const createDialog = mainWindow.locator('[role="dialog"][aria-label="Create Library"]')
      await expect(createDialog).toBeVisible()
      await expect(createDialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
      await expect(createDialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
        'Choose a name for your new library.'
      )
      await expect(createDialog.locator('.cthulhuUiPopupSurface')).toHaveCSS('padding-top', '18px')
      await expect(createDialog.locator('.cthulhuUiDialogHeader')).toHaveCSS(
        'padding-bottom',
        '16px'
      )
      await expect(createDialog.locator('.cthulhuUiDialogHeader .cthulhuUiTitle')).toHaveCSS(
        'line-height',
        '28px'
      )
      await mainWindow.fill('[data-testid="create-library-name-input"]', 'Example Library')

      await mainWindow.mouse.click(10, 10)

      await expect(createDialog).toBeVisible()
      await expect(mainWindow.locator('[data-testid="create-library-name-input"]')).toHaveValue(
        'Example Library'
      )
    })

    test('adds examples to all three starter collections when setting up a new library', async ({
      testSetup
    }) => {
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'empty', path: '/empty-with-examples', autoSetup: false }
      })

      await mainWindow.click('[data-testid="create-library-button"]')

      const createDialog = mainWindow.locator('[role="dialog"][aria-label="Create Library"]')
      await expect(createDialog).toBeVisible()
      await mainWindow.fill('[data-testid="create-library-name-input"]', 'Example Library')

      const includeExamplesToggle = mainWindow.locator(
        '[data-testid="create-library-examples-toggle"]'
      )
      await expect(includeExamplesToggle).toBeVisible()
      await expect(includeExamplesToggle).toHaveAttribute('aria-pressed', 'true')

      await expect(
        mainWindow.locator('[data-testid="create-library-submit-button"]')
      ).toBeEnabled()
      await mainWindow.click('[data-testid="create-library-submit-button"]')
      await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Instruction Sets'])
      await expect(mainWindow.getByTestId('work-tab').getByRole('tab').nth(0)).toHaveAttribute('aria-selected', 'true')
      await mainWindow.waitForSelector('[data-testid="prompt-collection-screen"]', {
        state: 'visible',
        timeout: 5000
      })

      expect(await testHelpers.isLibraryReady()).toBe(true)

      await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Tasks')
      await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')
      await mainWindow.waitForSelector('[data-testid="prompt-collection-screen"]', { state: 'visible' })
      await mainWindow.waitForSelector('[data-testid^="prompt-editor-"]', {
        state: 'attached'
      })

      const firstPrompt = await testHelpers.verifyPromptVisible(
        'Example: Define Example Tasks in Files'
      )
      const secondPrompt = await testHelpers.verifyPromptVisible(
        'Example: Add Birthday Date to Settings Page'
      )
      const thirdPrompt = await testHelpers.verifyPromptVisible(
        'Example: Investigate Category Persistence Bug'
      )
      expect(firstPrompt.found).toBe(true)
      expect(secondPrompt.found).toBe(true)
      expect(thirdPrompt.found).toBe(true)

      const getInstructionSetLabel = (promptTitle: string): Promise<string | null> =>
        mainWindow.locator('[data-testid="prompt-title"]').evaluateAll((titleInputs, title) => {
          const titleInput = titleInputs.find(
            (element) => (element as HTMLInputElement).value === title
          )
          return (
            titleInput
              ?.closest('[data-testid^="prompt-editor-"]')
              ?.querySelector('.prompt-editor-metadata-instruction-set')
              ?.textContent?.trim() ?? null
          )
        }, promptTitle)
      await expect
        .poll(() => getInstructionSetLabel('Example: Define Example Tasks in Files'))
        .toBe('Example: Q&A with Implementation & Testing')
      await expect
        .poll(() => getInstructionSetLabel('Example: Investigate Category Persistence Bug'))
        .toBe('Example: Bug Fix Instructions')

      const screenInfo = await testHelpers.getPromptCollectionScreenInfo()
      expect(screenInfo.promptCount).toBe(3)

      const categoryToggles = mainWindow.locator(
        '[data-testid^="prompt-tree-active-category-toggle-button-"]'
      )
      await expect(categoryToggles).toHaveCount(2)
      await expect(categoryToggles.nth(0)).toContainText('Features & Improvements')
      await expect(categoryToggles.nth(1)).toContainText('Bug Fixes')

      const birthdayPromptTreeRow = mainWindow.locator('[data-testid^="prompt-tree-active-prompt-"]', {
        hasText: 'Example: Add Birthday Date to Settings Page'
      })
      const bundledFilesPromptTreeRow = mainWindow.locator(
        '[data-testid^="prompt-tree-active-prompt-"]',
        { hasText: 'Example: Define Example Tasks in Files' }
      )
      const categoryPersistencePromptTreeRow = mainWindow.locator(
        '[data-testid^="prompt-tree-active-prompt-"]',
        { hasText: 'Example: Investigate Category Persistence Bug' }
      )
      await expect(birthdayPromptTreeRow).toBeVisible()
      await expect(bundledFilesPromptTreeRow).toBeVisible()
      await expect(categoryPersistencePromptTreeRow).toBeVisible()
      await expect(mainWindow.locator('[data-testid^="prompt-tree-active-prompt-"]')).toContainText([
        'Example: Define Example Tasks in Files',
        'Example: Add Birthday Date to Settings Page',
        'Example: Investigate Category Persistence Bug'
      ])
      await categoryToggles.nth(0).click()
      await expect(birthdayPromptTreeRow).toHaveCount(0)
      await expect(bundledFilesPromptTreeRow).toHaveCount(0)
      await expect(categoryPersistencePromptTreeRow).toBeVisible()
      await categoryToggles.nth(1).click()
      await expect(mainWindow.locator('[data-testid^="prompt-tree-active-prompt-"]')).toHaveCount(0)

      // The default project lists its starter collections in tab order.
      await mainWindow.locator('[data-testid="sidebar-show-all-button"]').click()
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]')
      ).toHaveCount(3)
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(0)
      ).toContainText('My Tasks')
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(1)
      ).toHaveText(/My Routines\s*1 Routine/)
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(2)
      ).toHaveText(/My Instruction Sets\s*3 Instruction Sets/)
      await mainWindow
        .locator('[data-testid^="new-tab-collection-"]')
        .nth(2)
        .click()
      // The tree lists every instruction set, unlike the virtualized editors below the viewport.
      await expect(
        mainWindow.locator('[data-testid^="prompt-tree-instruction-set-prompt-"]')
      ).toHaveText([
        'Example: Simple Instructions',
        'Example: Q&A with Implementation & Testing',
        'Example: Bug Fix Instructions'
      ])
      await mainWindow.getByRole('tab', { name: 'My Routines', exact: true }).click()
      await expect(mainWindow.getByTestId('prompt-title')).toHaveValue('Update the Changelog')
    })

    test('creates a blank My Tasks collection when examples are disabled', async ({ testSetup }) => {
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({
        library: { scenario: 'empty', path: '/empty-without-examples', autoSetup: false }
      })

      await mainWindow.click('[data-testid="create-library-button"]')

      await expect(
        mainWindow.locator('[role="dialog"][aria-label="Create Library"]')
      ).toBeVisible()
      await mainWindow.fill('[data-testid="create-library-name-input"]', 'Blank Library')

      const includeExamplesToggle = mainWindow.locator(
        '[data-testid="create-library-examples-toggle"]'
      )
      await expect(includeExamplesToggle).toHaveAttribute('aria-pressed', 'true')
      await includeExamplesToggle.click()
      await expect(includeExamplesToggle).toHaveAttribute('aria-pressed', 'false')

      await mainWindow.click('[data-testid="create-library-submit-button"]')
      await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Instruction Sets'])
      await expect(mainWindow.getByTestId('work-tab').getByRole('tab').nth(0)).toHaveAttribute('aria-selected', 'true')
      await mainWindow.waitForSelector('[data-testid="prompt-collection-screen"]', {
        state: 'visible',
        timeout: 5000
      })

      expect(await testHelpers.isLibraryReady()).toBe(true)

      await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')
      await expect(mainWindow.locator('[data-testid="prompt-collection-header-collection"]')).toHaveText(
        'My Tasks'
      )

      const screenInfo = await testHelpers.getPromptCollectionScreenInfo()
      expect(screenInfo.hasPromptEditors).toBe(false)
      expect(screenInfo.promptCount).toBe(0)

      // The default project lists its starter collections in tab order.
      await mainWindow.locator('[data-testid="sidebar-show-all-button"]').click()
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]')
      ).toHaveCount(3)
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(0)
      ).toContainText('My Tasks')
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(1)
      ).toHaveText(/My Routines\s*0 Routines/)
      await expect(
        mainWindow.locator('[data-testid^="new-tab-collection-"]').nth(2)
      ).toHaveText(/My Instruction Sets\s*0 Instruction Sets/)

      await mainWindow
        .locator('[data-testid^="new-tab-collection-"]')
        .nth(2)
        .click()
      await expect(mainWindow.locator('[data-testid="prompt-collection-header-collection"]')).toHaveText(
        'My Instruction Sets'
      )
      expect((await testHelpers.getPromptCollectionScreenInfo()).promptCount).toBe(0)
    })

    test('disables Create Library for invalid library names', async ({ testSetup }) => {
      const { mainWindow } = await testSetup.setupAndStart({
        library: { scenario: 'none' }
      })

      await mainWindow.click('[data-testid="create-library-button"]')
      await mainWindow.fill('[data-testid="create-library-name-input"]', 'Bad/Name')

      await expect(mainWindow.locator('[data-testid="create-library-name-error"]')).toContainText(
        'Library name contains illegal characters'
      )
      await expect(
        mainWindow.locator('[data-testid="create-library-submit-button"]')
      ).toBeDisabled()
    })

  })
})
