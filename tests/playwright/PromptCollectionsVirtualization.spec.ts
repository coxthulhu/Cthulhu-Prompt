import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  PROMPT_COLLECTION_HOST_SELECTOR,
  PROMPT_COLLECTION_SPACER_SELECTOR,
  PROMPT_TITLE_SELECTOR
} from '../helpers/PromptCollectionSelectors'

const { test, describe, expect } = createPlaywrightTestSuite()

const HOST_SELECTOR = PROMPT_COLLECTION_HOST_SELECTOR
const SPACER_SELECTOR = PROMPT_COLLECTION_SPACER_SELECTOR

const FIRST_PROMPT_SELECTOR = '[data-testid="prompt-editor-virtualization-test-1"]'
const LAST_PROMPT_SELECTOR = '[data-testid="prompt-editor-virtualization-test-50"]'
const PROMPT_PREFIX_SELECTOR = '[data-testid^="prompt-editor-virtualization-test-"]'

describe('Prompt Collections Virtualization', () => {
  test('starts at the first prompt and renders the last prompt only after scrolling', async ({ testSetup }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'virtual' }
    })

    expect(librarySetupResult?.libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Long')

    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(FIRST_PROMPT_SELECTOR, { state: 'attached', timeout: 6000 })
    expect(await testHelpers.getElementScrollTop(HOST_SELECTOR)).toBe(0)

    const firstPromptTitleInput = mainWindow.locator(
      `${FIRST_PROMPT_SELECTOR} ${PROMPT_TITLE_SELECTOR}`
    )
    await firstPromptTitleInput.waitFor({ state: 'visible', timeout: 6000 })
    await expect(firstPromptTitleInput).toHaveValue('Large Prompt 1')

    const lastPrompt = mainWindow.locator(LAST_PROMPT_SELECTOR)
    await expect(lastPrompt).toHaveCount(0)
    const initialEditorCount = await mainWindow.locator(PROMPT_PREFIX_SELECTOR).count()
    expect(initialEditorCount).toBeGreaterThan(0)
    expect(initialEditorCount).toBeLessThan(50)

    const metrics = await mainWindow.evaluate(
      ({ hostSelector, spacerSelector }) => {
        const host = document.querySelector<HTMLElement>(hostSelector)
        const spacer = document.querySelector<HTMLElement>(spacerSelector)
        if (!host || !spacer) return null
        return {
          scrollHeight: Math.round(host.scrollHeight),
          clientHeight: Math.round(host.clientHeight),
          spacerHeight: Math.round(spacer.offsetHeight)
        }
      },
      {
        hostSelector: HOST_SELECTOR,
        spacerSelector: SPACER_SELECTOR
      }
    )

    expect(metrics).not.toBeNull()
    expect(metrics?.scrollHeight).toBeGreaterThan(metrics?.clientHeight ?? 0)
    expect(metrics?.spacerHeight).toBeGreaterThan(metrics?.clientHeight ?? 0)

    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, scrollHeight)
    await expect(lastPrompt).toBeAttached()
  })
})
