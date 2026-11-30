import { showCollectionBrowser } from '../helpers/PromptCollectionHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { waitForMonacoEditor } from '../helpers/MonacoHelpers'
import { PROMPT_TITLE_SELECTOR, promptEditorSelector } from '../helpers/PromptCollectionSelectors'

const { test, describe, expect } = createPlaywrightTestSuite()

const DAY_MS = 24 * 60 * 60 * 1000
const SIDEBAR_PROMPT_COLLECTION_DROPDOWN_ITEM = '[data-testid^="new-tab-collection-"]'
const CATEGORY_PROMPT_EDITOR = promptEditorSelector('categories-ui-category-prompt')
const CATEGORY_PROMPT_TITLE = `${CATEGORY_PROMPT_EDITOR} ${PROMPT_TITLE_SELECTOR}`

const daysAgo = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString()

describe('Prompt collection selector metadata', () => {
  test('aggregates active descendant prompts and refreshes the newest modified time', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: {
        scenario: 'categories-ui',
        modifiedAtById: {
          'categories-ui-root-before': daysAgo(5),
          'categories-ui-root-after': daysAgo(4),
          'categories-ui-category-prompt': daysAgo(3),
          'categories-ui-second-category-prompt':
            daysAgo(2),
          'categories-ui-root-completed': daysAgo(0)
        }
      }
    })

    await showCollectionBrowser(mainWindow)

    const hierarchyItem = mainWindow
      .locator(SIDEBAR_PROMPT_COLLECTION_DROPDOWN_ITEM)
      .filter({ hasText: 'Hierarchy' })
    const emptyRootItem = mainWindow
      .locator(SIDEBAR_PROMPT_COLLECTION_DROPDOWN_ITEM)
      .filter({ hasText: 'Empty Root' })

    await expect(hierarchyItem).toContainText('4 Tasks')
    await expect(hierarchyItem).toContainText(
      '2 days ago'
    )
    await expect(emptyRootItem).toContainText('0 Tasks')
    await expect(emptyRootItem).not.toContainText('ago')
    await hierarchyItem.click()

    await testHelpers.pauseIpcChannel('update-prompt')
    await testHelpers.navigateToPromptCollections('Hierarchy')
    await waitForMonacoEditor(mainWindow, CATEGORY_PROMPT_EDITOR)
    await mainWindow.locator(CATEGORY_PROMPT_TITLE).fill('Category Prompt Updated')

    await showCollectionBrowser(mainWindow)
    await expect(hierarchyItem).toContainText('Today')
    await testHelpers.resumeIpcChannel('update-prompt')
  })
})
