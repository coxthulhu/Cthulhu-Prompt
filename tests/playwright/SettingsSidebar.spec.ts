import type { Page } from '@playwright/test'
import { resolvePaletteColor } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { readUserPersistence } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

/** Settings screen scroll container. */
const SETTINGS_SCREEN_SELECTOR = '[data-testid="settings-screen"]'

/** Returns a target's vertical position within the settings viewport. */
const getSettingsTargetPosition = async (mainWindow: Page, targetTestId: string) =>
  await mainWindow.evaluate(
    ({ screenSelector, testId }) => {
      const screen = document.querySelector<HTMLElement>(screenSelector)!
      const screenRect = screen.getBoundingClientRect()
      const targetRect = screen.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect()
      return {
        /** Target top relative to the viewport top. */
        topOffsetPx: targetRect.top - screenRect.top,
        /** Target midpoint relative to the viewport midpoint. */
        centerOffsetPx: targetRect.top + targetRect.height / 2 - (screenRect.top + screen.clientHeight / 2)
      }
    },
    { screenSelector: SETTINGS_SCREEN_SELECTOR, testId: targetTestId }
  )

/** Reads the settings screen's DOM scroll offset. */
const getSettingsScrollTop = async (mainWindow: Page): Promise<number> =>
  await mainWindow
    .locator(SETTINGS_SCREEN_SELECTOR)
    .evaluate((element) => Math.round(element.scrollTop))

/** Waits two frames so pending scroll events and mount-time restoration have been handled. */
const waitForScrollHandling = async (mainWindow: Page): Promise<void> => {
  await mainWindow.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
}

describe('Settings Sidebar', () => {
  test('lists every settings section and row with all sections expanded', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()

    await expect(mainWindow.getByTestId('sidebar-title')).toHaveText('System Settings')
    await expect(mainWindow.getByTestId('sidebar-prompt-collection-selector-trigger')).toHaveCount(0)

    // The header matches the collection sidebar's: the title bar's gear leads the title in normal text, with no Show All
    // button, above a full-width separator.
    const sidebarBox = (await mainWindow.getByTestId('app-sidebar').boundingBox())!
    const titleIconBox = (await mainWindow.getByTestId('sidebar-title-icon').boundingBox())!
    const titleBox = (await mainWindow.getByTestId('sidebar-title').boundingBox())!
    const separatorBox = (await mainWindow.getByTestId('sidebar-header-separator').boundingBox())!
    await expect(mainWindow.getByTestId('sidebar-title-icon')).toContainClass('lucide-settings')
    expect(Math.abs(titleBox.x - (titleIconBox.x + titleIconBox.width) - 8)).toBeLessThanOrEqual(1)
    await expect(mainWindow.getByTestId('sidebar-title'))
      .toHaveCSS('color', await resolvePaletteColor(mainWindow.locator('body'), '--ui-normal-text'))
    await expect(mainWindow.getByTestId('sidebar-show-all-button')).toHaveCount(0)
    expect(separatorBox.x).toBe(sidebarBox.x)
    expect(separatorBox.width).toBe(sidebarBox.width)
    expect(Math.abs(separatorBox.y - sidebarBox.y - 36)).toBeLessThanOrEqual(1)

    const tree = mainWindow.getByTestId('settings-tree')
    await expect(tree.locator('[aria-expanded]')).toHaveText(['Editor & Layout', 'About'])
    await expect(tree.locator('[aria-expanded="true"]')).toHaveCount(2)
    await expect(tree.locator('[data-testid^="settings-tree-row-"]')).toHaveText([
      'Font Size',
      'New Prompt Focus',
      'Minimum Line Count',
      'Maximum Line Count',
      'Attached Note Reserved Lines',
      'Show Line Numbers',
      'Report an Issue',
      'Automatic Updates',
      'Update Channel',
      'Current Version'
    ])
    await expect(tree.locator('[aria-current="true"]')).toHaveCount(0)
    await expect(tree.locator('[data-row-state="active"]')).toHaveCount(0)
  })

  test('collapses and expands every section and returns to the top from the button bar', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()

    // The bar holds Go to Top and then the section expansion toggle, the collection sidebar's first two buttons.
    const goToTopButton = mainWindow.getByTestId('settings-sidebar-go-to-top-button')
    const toggleAllButton = mainWindow.getByTestId('settings-sidebar-toggle-all-sections-button')
    expect(
      await mainWindow
        .getByTestId('sidebar-button-bar')
        .locator('.cthulhuUiIconButton')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-testid')))
    ).toEqual(['settings-sidebar-go-to-top-button', 'settings-sidebar-toggle-all-sections-button'])
    await expect(goToTopButton.locator('svg')).toContainClass('lucide-arrow-up-to-line')
    // A full-width separator closes the bar, as the first accordion header's top border does in the collection sidebar.
    const sidebarBox = (await mainWindow.getByTestId('app-sidebar').boundingBox())!
    const buttonBarBox = (await mainWindow.getByTestId('sidebar-button-bar').boundingBox())!
    const barSeparatorBox = (await mainWindow.getByTestId('settings-sidebar-button-bar-separator').boundingBox())!
    expect(barSeparatorBox.x).toBe(sidebarBox.x)
    expect(barSeparatorBox.width).toBe(sidebarBox.width)
    expect(barSeparatorBox.height).toBe(1)
    expect(Math.abs(barSeparatorBox.y - (buttonBarBox.y + buttonBarBox.height))).toBeLessThanOrEqual(1)

    // With any section expanded the toggle collapses them all, then expands them all.
    const tree = mainWindow.getByTestId('settings-tree')
    const aboutToggle = mainWindow.getByTestId('prompt-tree-settings-category-toggle-button-About')
    await aboutToggle.click()
    await expect(toggleAllButton).toHaveAttribute('aria-label', 'Collapse All Sections')
    await expect(toggleAllButton.locator('svg')).toContainClass('lucide-chevrons-down-up')
    await toggleAllButton.click()
    await expect(tree.locator('[aria-expanded="true"]')).toHaveCount(0)
    await expect(tree.locator('[data-testid^="settings-tree-row-"]')).toHaveCount(0)
    await expect(toggleAllButton).toHaveAttribute('aria-label', 'Expand All Sections')
    await expect(toggleAllButton.locator('svg')).toContainClass('lucide-chevrons-up-down')
    await expect
      .poll(async () => (await readUserPersistence(electronApp)).settingsCollapsedSectionIds)
      .toEqual(['editor-layout', 'about'])
    await toggleAllButton.click()
    await expect(tree.locator('[aria-expanded="true"]')).toHaveCount(2)
    await expect(tree.locator('[data-testid^="settings-tree-row-"]')).toHaveCount(10)
    await expect(toggleAllButton).toHaveAttribute('aria-label', 'Collapse All Sections')
    await expect
      .poll(async () => (await readUserPersistence(electronApp)).settingsCollapsedSectionIds)
      .toEqual([])

    // Go to Top scrolls the settings screen back to the top and clears the tree highlight.
    const row = mainWindow.getByTestId('settings-tree-row-current-version')
    await row.click()
    await expect(row).toHaveAttribute('aria-current', 'true')
    await expect.poll(async () => getSettingsScrollTop(mainWindow)).toBeGreaterThan(0)
    await goToTopButton.click()
    await expect.poll(async () => getSettingsScrollTop(mainWindow)).toBe(0)
    await expect(tree.locator('[aria-current="true"]')).toHaveCount(0)
  })

  test('centers a clicked setting and keeps it highlighted until the user scrolls', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()

    const row = mainWindow.getByTestId('settings-tree-row-automatic-updates')
    await row.click()
    await expect(row).toHaveAttribute('aria-current', 'true')
    await expect
      .poll(async () =>
        Math.abs((await getSettingsTargetPosition(mainWindow, 'about-automatic-updates-row')).centerOffsetPx)
      )
      .toBeLessThanOrEqual(2)

    // Programmatic scrolling must not clear the highlight; a user scroll must.
    await waitForScrollHandling(mainWindow)
    await expect(row).toHaveAttribute('aria-current', 'true')
    await mainWindow.locator(SETTINGS_SCREEN_SELECTOR).hover()
    await mainWindow.mouse.wheel(0, 100)
    await expect(row).not.toHaveAttribute('aria-current', 'true')
  })

  test('opens a section from its context menu at the section top offset', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()

    const sectionToggle = mainWindow.getByTestId('prompt-tree-settings-category-toggle-button-About')
    await sectionToggle.click({ button: 'right' })
    await expect(mainWindow.getByTestId('prompt-tree-settings-category-settings-menu-item-About')).toHaveCount(0)
    const openItem = mainWindow.getByTestId('prompt-tree-settings-category-open-menu-item-About')
    await expect(openItem).toHaveText('Open Section')
    await openItem.click()

    await expect
      .poll(async () =>
        Math.abs((await getSettingsTargetPosition(mainWindow, 'settings-section-about')).topOffsetPx - 80)
      )
      .toBeLessThanOrEqual(2)
    await waitForScrollHandling(mainWindow)
    await expect(sectionToggle.locator('xpath=..')).toHaveAttribute('data-row-state', 'active')
    await expect(sectionToggle).toHaveAttribute('aria-expanded', 'true')
  })

  test('persists collapsed sections and scroll position across screen switches and restarts', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    expect(librarySetupResult!.libraryReady).toBe(true)
    await testHelpers.navigateToSettingsScreen()

    const aboutToggle = mainWindow.getByTestId('prompt-tree-settings-category-toggle-button-About')
    const aboutRow = mainWindow.getByTestId('settings-tree-row-current-version')
    await aboutToggle.click()
    await expect(aboutRow).toHaveCount(0)
    // The collapse saves while the settings screen stays open.
    await expect
      .poll(async () => (await readUserPersistence(electronApp)).settingsCollapsedSectionIds)
      .toEqual(['about'])
    await waitForScrollHandling(mainWindow)
    await mainWindow.locator(SETTINGS_SCREEN_SELECTOR).evaluate((element) => {
      element.scrollTop = 200
    })
    await expect.poll(async () => getSettingsScrollTop(mainWindow)).toBe(200)

    await testHelpers.navigateToHomeScreen()
    expect(await testHelpers.isLibraryReady()).toBe(true)
    await testHelpers.navigateToSettingsScreen()
    await expect(aboutToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(aboutRow).toHaveCount(0)
    await expect.poll(async () => getSettingsScrollTop(mainWindow)).toBe(200)

    await expect
      .poll(async () => {
        const persisted = await readUserPersistence(electronApp)
        return [persisted.settingsCollapsedSectionIds, persisted.settingsScrollTopPx]
      })
      .toEqual([['about'], 200])
    await mainWindow.reload()
    await expect(mainWindow.locator(SETTINGS_SCREEN_SELECTOR)).toBeVisible()
    await expect(mainWindow.locator('[data-testid="startup-loading-overlay"]')).toHaveCount(0)
    await expect(aboutToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(aboutRow).toHaveCount(0)
    await expect(mainWindow.getByTestId('prompt-tree-settings-category-toggle-button-Editor&Layout'))
      .toHaveAttribute('aria-expanded', 'true')
    await expect.poll(async () => getSettingsScrollTop(mainWindow)).toBe(200)
  })
})
