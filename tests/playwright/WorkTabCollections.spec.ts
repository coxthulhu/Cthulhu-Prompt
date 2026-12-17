import type { Locator, Page } from 'playwright'
import {
  createLibraryWithCollections,
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'
import { waitForMonacoEditor, setMonacoSelections } from '../helpers/MonacoHelpers'
import { resolvePaletteColor } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite, type TestSetup } from '../helpers/PlaywrightTestFramework'
import {
  promptEditorSelector,
  promptTreePromptSelector
} from '../helpers/PromptCollectionSelectors'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { readTabSession } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

/** Library whose collections open in work tabs. */
const libraryPath = '/libraries/work-tab-collections'
/** Full-screen editor shown while a prompt is open. */
const SINGLE_PROMPT_SCREEN = '[data-testid="single-prompt-screen"]'

/** Thirty multi-line prompts that scroll, a short task collection, and a workflow collection. */
const libraryFiles = {
  ...createLibraryWithCollections(libraryPath, [
    {
      folderName: 'LongTasks', displayName: 'Long Tasks', promptCollectionId: 'long-tasks',
      prompts: Array.from({ length: 30 }, (_, index) => ({
        id: `p${index}`, title: `Prompt ${index}`, promptText: `Body ${index}\nSecond line\nThird line`
      }))
    },
    {
      folderName: 'ShortTasks', displayName: 'Short Tasks', promptCollectionId: 'short-tasks',
      prompts: [{ id: 'short-1', title: 'Short Prompt', promptText: 'Short body.' }]
    }
  ]),
  ...createLibraryWithWorkflowCollections(libraryPath, [{
    folderName: 'Reviews', displayName: 'Reviews', collectionId: 'reviews',
    workflows: [{ id: 'review-1', title: 'Review', workflowText: 'Review [[PROMPT_TEXT]]' }]
  }])
}

/** Work tab body buttons in display order. */
const getTabs = (page: Page) => page.getByTestId('work-tab').getByRole('tab')

/** Opens the library on Home. */
const startLibrary = async (testSetup: TestSetup) => {
  testSetup.setLibraryFixtures(libraryFiles)
  testSetup.selectLibraryFixture(libraryPath)
  const started = await testSetup.setupAndStart({ library: { scenario: 'none' } })
  await started.testHelpers.setupLibraryViaUI()
  return started
}

/** Adds a New Tab and opens one collection from its tile. */
const openInNewTab = async (page: Page, collectionId: string): Promise<void> => {
  if (!await page.getByTestId('new-tab-screen').isVisible()) await page.getByTestId('new-tab-button').click()
  await page.getByTestId(`new-tab-collection-${collectionId}`).click()
}

describe('Work Tab Collections', () => {
  test('shares one toolbar across the sidebar and collection, returns to All Projects and restores each tab', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow } = await startLibrary(testSetup)
    const sidebar = mainWindow.getByTestId('app-sidebar')
    /** The toolbar extends over both panes independently of the sidebar width. */
    const toolbar = mainWindow.getByTestId('app-toolbar')
    /** This location becomes plain text on the New Tab screen. */
    const allProjects = toolbar.getByTestId('toolbar-all-projects')
    /** Only the collection segment carries a kind icon. */
    const collection = toolbar.getByTestId('prompt-collection-header-collection')

    // A tile opens its collection in the tab, which takes the collection's name and kind icon.
    await openInNewTab(mainWindow, 'long-tasks')
    await expect(mainWindow.getByTestId('prompt-collection-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('new-tab-screen')).toHaveCount(0)
    await expect(getTabs(mainWindow)).toHaveText(['Long Tasks'])
    await expect(getTabs(mainWindow).locator('svg')).toContainClass(['lucide-file-text'])

    // The sidebar begins with its action buttons. The toolbar holds the collection icon and name.
    await expect(sidebar).toHaveAttribute('data-sidebar-mode', 'collection')
    await expect(collection).toHaveText('Long Tasks')
    await expect(collection.locator('svg')).toContainClass('lucide-file-text')
    await expect(toolbar.getByRole('navigation').locator('svg')).toHaveCount(1)
    await expect(allProjects).toHaveText('All Projects')
    /** Both arrows keep their compact hover surfaces inside larger pointer targets. */
    const back = toolbar.getByRole('button', { name: 'Back', exact: true })
    /** Forward is enabled for preview and leaves the current collection open. */
    const forward = toolbar.getByRole('button', { name: 'Forward', exact: true })
    await expect(back).toBeDisabled()
    await expect(forward).toBeEnabled()
    /** The toolbar's full width leaves no break above the resize handle. */
    const toolbarBox = (await toolbar.boundingBox())!
    /** Measure the full-height target and its centered compact hover surface independently. */
    const measureArrow = async (arrow: Locator) => {
      await expect(arrow).toHaveCSS('width', '36px')
      await expect(arrow.locator('svg')).toHaveCSS('width', '20px')
      await expect(arrow.locator('svg')).toHaveCSS('height', '20px')
      /** The button fills the toolbar down to its bottom border, including at fractional display scales. */
      const box = (await arrow.boundingBox())!
      expect(Math.abs(box.y - toolbarBox.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(box.y + box.height - (toolbarBox.y + toolbarBox.height - 1))).toBeLessThanOrEqual(1)
      /** Insets position the visible surface inside the native target. */
      const surface = await arrow.evaluate((button) => {
        /** Computed dimensions of the visible hover fill. */
        const pill = getComputedStyle(button, '::before')
        return {
          width: pill.width, height: pill.height,
          left: parseFloat(pill.left), right: parseFloat(pill.right), top: parseFloat(pill.top)
        }
      })
      expect(surface.width).toBe('28px')
      expect(surface.height).toBe('28px')
      expect(Math.abs(surface.left - 4)).toBeLessThanOrEqual(1)
      expect(Math.abs(surface.top - (box.height - 28) / 2)).toBeLessThanOrEqual(1)
      return { box, left: box.x + surface.left, right: box.x + box.width - surface.right }
    }
    await expect(toolbar.locator('[data-orientation="vertical"]')).toHaveCount(0)
    /** The targets touch, leaving 8px between their inset surfaces. */
    const backArea = await measureArrow(back)
    /** The rightmost 4px of Forward count towards the 40px visual gap before the path. */
    const forwardArea = await measureArrow(forward)
    /** The first segment marks the start of the path. */
    const pathBox = (await allProjects.boundingBox())!
    expect(Math.abs(forwardArea.box.x - backArea.box.x - backArea.box.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(forwardArea.left - backArea.right - 8)).toBeLessThanOrEqual(1)
    expect(Math.abs(pathBox.x - forwardArea.right - 40)).toBeLessThanOrEqual(1)
    // A click in the top-left corner, outside the visible surface, still reaches Forward.
    await mainWindow.mouse.click(forwardArea.box.x + 1, forwardArea.box.y + 1)
    await expect(forward).toBeFocused()
    await expect(collection).toHaveText('Long Tasks')
    await expect(forward).toHaveCSS('background-color', await resolvePaletteColor(toolbar, '--ui-ghost-surface'))
    await expect.poll(() => forward.evaluate((button) => getComputedStyle(button, '::before').backgroundColor))
      .toBe(await resolvePaletteColor(toolbar, '--ui-neutral-action-fill'))
    await expect(toolbar).toHaveCSS('background-color', await resolvePaletteColor(toolbar, '--app-chrome-surface'))
    await expect(toolbar).toHaveCSS('height', '36px')
    for (const testId of ['sidebar-manage-projects-button', 'sidebar-prompt-collection-selector-trigger', 'sidebar-quick-collections-sash']) {
      await expect(mainWindow.getByTestId(testId)).toHaveCount(0)
    }
    await expect(mainWindow.locator('[data-testid^="sidebar-quick-collection-"]')).toHaveCount(0)
    for (const testId of ['sidebar-collection-overview-button', 'toggle-all-categories-button', 'selected-prompt-collection-actions-button']) {
      await expect(mainWindow.getByTestId(testId)).toBeVisible()
    }
    await expect(mainWindow.locator(promptTreePromptSelector('p0'))).toBeVisible()

    // Both panes and the resize handle meet the same bottom edge.
    const sidebarBox = (await sidebar.boundingBox())!
    /** The existing one-pixel frame separates the title bar and the toolbar. */
    const titleBarBox = (await mainWindow.locator('.titlebar').boundingBox())!
    expect(Math.abs(toolbarBox.y - titleBarBox.y - titleBarBox.height - 1)).toBeLessThanOrEqual(1)
    expect(Math.abs(toolbarBox.x - titleBarBox.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(toolbarBox.width - titleBarBox.width)).toBeLessThanOrEqual(1)
    for (const testId of ['sidebar-button-bar', 'app-sidebar-resize-handle', 'prompt-collection-screen']) {
      /** Each pane starts below the toolbar, with no second title row. */
      const pane = (await mainWindow.getByTestId(testId).boundingBox())!
      expect(Math.abs(pane.y - toolbarBox.y - toolbarBox.height)).toBeLessThanOrEqual(1)
    }
    const activeHeaderBox = (await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-active').boundingBox())!
    const indicatorBox = (await sidebar.getByTestId('prompt-tree-status-indicator').first().boundingBox())!
    expect(indicatorBox.width).toBe(2)
    expect(indicatorBox.x - sidebarBox.x).toBe(2)
    expect(activeHeaderBox.x).toBe(sidebarBox.x)
    expect(activeHeaderBox.width).toBe(sidebarBox.width)

    // All Projects works with the sidebar hidden and becomes the only location on New Tab.
    await mainWindow.getByTestId('app-sidebar-toggle-button').click()
    await expect(sidebar).toBeHidden()
    await allProjects.click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(sidebar).toHaveCount(0)
    await expect(toolbar.getByRole('navigation')).toHaveText('All Projects')
    await expect(toolbar.getByRole('navigation').getByRole('button')).toHaveCount(0)
    await expect(toolbar.getByRole('navigation').locator('svg')).toHaveCount(0)
    await expect(allProjects).toHaveCSS('color', await resolvePaletteColor(toolbar, '--ui-hoverable-text'))
    await expect(toolbar.getByTestId('prompt-collection-find-button')).toHaveCount(0)
    await expect(getTabs(mainWindow)).toHaveText(['New Tab'])
    await expect(getTabs(mainWindow).locator('svg')).toContainClass(['lucide-layout-grid'])
    await mainWindow.getByTestId('new-tab-collection-long-tasks').click()
    await expect(getTabs(mainWindow)).toHaveText(['Long Tasks'])

    // A workflow collection opens in another tab with the workflow icon, leaving the first tab as it was.
    await openInNewTab(mainWindow, 'reviews')
    await expect(getTabs(mainWindow)).toHaveText(['Long Tasks', 'Reviews'])
    await expect(getTabs(mainWindow).locator('svg')).toContainClass(['lucide-file-text', 'lucide-layers'])
    await expect(collection).toHaveText('Reviews')
    await expect(collection.locator('svg')).toContainClass('lucide-layers')

    // Switching between the two collection tabs swaps the sidebar and screen to each tab's collection.
    await getTabs(mainWindow).nth(0).click()
    await expect(collection).toHaveText('Long Tasks')
    await expect(collection.locator('svg')).toContainClass('lucide-file-text')
    await expect(mainWindow.locator(promptTreePromptSelector('p0'))).toBeVisible()
    await getTabs(mainWindow).nth(1).click()
    await expect(collection).toHaveText('Reviews')
    await expect(collection.locator('svg')).toContainClass('lucide-layers')

    // Saved identities reopen the actual collections and keep the selected tab.
    await expect.poll(async () => {
      /** The final selected collection must be committed before reloading. */
      const saved = (await readTabSession(electronApp, createDeterministicId(libraryPath))).user
      return [saved?.tabs.map((tab) => tab.collectionId), saved?.selectedTabId === saved?.tabs[1]?.id]
    }).toEqual([['long-tasks', 'reviews'], true])
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('nav-button-home')).toBeVisible()
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
    await expect(getTabs(mainWindow)).toHaveText(['Long Tasks', 'Reviews'])
    await expect(getTabs(mainWindow).nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('Reviews')
  })

  test('names its tab after the prompt open in its single-prompt editor and keeps it open across tab switches', async ({ testSetup }) => {
    const { mainWindow } = await startLibrary(testSetup)
    await openInNewTab(mainWindow, 'long-tasks')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('p0'))

    /** Short paths leave extra space before Find in both collection and single-prompt views. */
    const expectFindAtRight = async (): Promise<void> => {
      /** Right inset retained from the collection header. */
      const toolbarBox = (await mainWindow.getByTestId('app-toolbar').boundingBox())!
      /** Find remains 24px inside the toolbar's right edge. */
      const findBox = (await mainWindow.getByTestId('prompt-collection-find-button').boundingBox())!
      expect(Math.abs(toolbarBox.x + toolbarBox.width - findBox.x - findBox.width - 24)).toBeLessThanOrEqual(1)
    }
    await expectFindAtRight()

    // Opening a prompt names the tab after it, keeping the collection's icon and sidebar.
    await mainWindow.locator(promptEditorSelector('p0')).getByTestId('prompt-open-button').click()
    await expect(mainWindow.locator(SINGLE_PROMPT_SCREEN)).toBeVisible()
    await expect(getTabs(mainWindow)).toHaveText(['Prompt 0'])
    await expect(getTabs(mainWindow).locator('svg')).toContainClass(['lucide-file-text'])
    await expect(mainWindow.getByTestId('app-sidebar')).toHaveAttribute('data-sidebar-mode', 'collection')
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('Long Tasks')
    await expectFindAtRight()

    // Renaming the prompt renames the tab.
    await mainWindow.locator(SINGLE_PROMPT_SCREEN).getByTestId('prompt-title').fill('Renamed Prompt')
    await expect(getTabs(mainWindow)).toHaveText(['Renamed Prompt'])

    // The prompt stays open in its tab while another tab is shown.
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await getTabs(mainWindow).nth(0).click()
    await expect(mainWindow.locator(SINGLE_PROMPT_SCREEN)).toBeVisible()
    await expect(getTabs(mainWindow)).toHaveText(['Renamed Prompt', 'New Tab'])

    // Returning to the collection view names the tab after the collection again.
    await mainWindow.getByTestId('single-prompt-return-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-screen')).toBeVisible()
    await expect(getTabs(mainWindow)).toHaveText(['Long Tasks', 'New Tab'])
  })

  test('returns work tabs to their New Tab screen when their collection is deleted', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startLibrary(testSetup)
    /** Destructive confirmation for collections with content. */
    const confirmation = mainWindow.getByRole('dialog', { name: 'Delete Collection' })
    /** Deletes the sidebar's collection through its actions menu and confirmation. */
    const deleteSidebarCollection = async (): Promise<void> => {
      await mainWindow.getByTestId('selected-prompt-collection-actions-button').click()
      await mainWindow.getByTestId('delete-selected-prompt-collection-menu-item').click()
      await confirmation.getByRole('textbox').fill('confirm')
      await confirmation.getByTestId('prompt-collection-confirm-delete-button').click()
      await expect(confirmation).toHaveCount(0)
    }

    // Deleting a collection clears every tab showing it, including background tabs.
    await openInNewTab(mainWindow, 'short-tasks')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('short-1'))
    await setMonacoSelections(mainWindow, promptEditorSelector('short-1'), [{ selectionStartLineNumber: 1, selectionStartColumn: 3, positionLineNumber: 1, positionColumn: 3 }])
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.getByTestId('new-tab-collection-short-tasks').click()
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('Short Tasks')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('short-1'))
    await mainWindow.getByTestId('new-tab-button').click()
    // This tab has also visited Short Tasks, but now displays Reviews.
    await mainWindow.getByTestId('new-tab-collection-short-tasks').click()
    await waitForMonacoEditor(mainWindow, promptEditorSelector('short-1'))
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await mainWindow.getByTestId('new-tab-collection-reviews').click()
    await waitForMonacoEditor(mainWindow, promptEditorSelector('review-1'))
    await setMonacoSelections(mainWindow, promptEditorSelector('review-1'), [{ selectionStartLineNumber: 1, selectionStartColumn: 4, positionLineNumber: 1, positionColumn: 4 }])
    await getTabs(mainWindow).nth(1).click()
    /** Unrelated collection state must survive both duplicate-tab cleanup and later deletion. */
    const libraryId = createDeterministicId(libraryPath)
    await expect.poll(async () => (await readTabSession(electronApp, libraryId)).user?.tabs.map((tab) => tab.collectionId)).toEqual(['short-tasks', 'short-tasks', 'reviews'])
    await expect.poll(async () => {
      /** Nonempty editor maps make the deletion and sibling assertions substantive. */
      const saved = await readTabSession(electronApp, libraryId)
      return saved.user?.tabs.map((tab) => Object.values(saved.machine!.tabs[tab.id].views).flatMap((view) => Object.keys(view.editorViewStates)))
    }).toEqual([['short-1'], ['short-1'], ['short-1', 'review-1']])
    /** Sibling view snapshot used to detect destructive session-wide cleanup. */
    const beforeDeletion = await readTabSession(electronApp, libraryId)
    /** Portable and local state of the unrelated tab. */
    const sibling = { user: beforeDeletion.user!.tabs[2].views.reviews, machine: beforeDeletion.machine!.tabs[beforeDeletion.user!.tabs[2].id].views.reviews }
    await deleteSidebarCollection()
    await expect(getTabs(mainWindow)).toHaveText(['New Tab', 'New Tab', 'Reviews'])
    await expect.poll(async () => {
      /** Observe actual saved owners in both storage scopes after deletion. */
      const saved = await readTabSession(electronApp, libraryId)
      return saved.user?.tabs.map((tab) => [tab.collectionId, Object.keys(tab.views), Object.keys(saved.machine!.tabs[tab.id].views)])
    }).toEqual([[null, [], []], [null, [], []], ['reviews', ['reviews'], ['reviews']]])
    /** Cleared tabs release editor maps while the unrelated collection keeps its choices. */
    const saved = await readTabSession(electronApp, libraryId)
    expect(saved.user!.tabs[2].views.reviews).toEqual(sibling.user)
    expect(saved.machine!.tabs[saved.user!.tabs[2].id].views.reviews).toEqual(sibling.machine)
    await getTabs(mainWindow).nth(0).click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('new-tab-collection-short-tasks')).toHaveCount(0)

    // Deleting a tab's own collection from its sidebar, even with a prompt open, returns the tab to its New Tab screen.
    await mainWindow.getByTestId('new-tab-collection-long-tasks').click()
    await waitForMonacoEditor(mainWindow, promptEditorSelector('p0'))
    await mainWindow.locator(promptEditorSelector('p0')).getByTestId('prompt-open-button').click()
    await expect(mainWindow.locator(SINGLE_PROMPT_SCREEN)).toBeVisible()
    await deleteSidebarCollection()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('app-sidebar')).toHaveCount(0)
    await expect(getTabs(mainWindow)).toHaveText(['New Tab', 'New Tab', 'Reviews'])
    await expect(mainWindow.getByTestId('new-tab-collection-long-tasks')).toHaveCount(0)
  })
})
