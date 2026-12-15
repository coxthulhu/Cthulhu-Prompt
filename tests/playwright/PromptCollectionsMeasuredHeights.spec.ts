import type { Page } from '@playwright/test'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { PROMPT_COLLECTION_HOST_SELECTOR } from '../helpers/PromptCollectionSelectors'
import {
  focusMonacoEditor,
  moveMonacoCursorToEnd,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const HOST_SELECTOR = PROMPT_COLLECTION_HOST_SELECTOR
const PROMPT_TREE_SELECTOR = '[data-testid="prompt-tree-active-virtual-window"]'
const FIRST_PROMPT_SELECTOR = '[data-testid="prompt-editor-measurement-1"]'
const LAST_SHORT_PROMPT_SELECTOR = '[data-testid="prompt-editor-short-60"]'
const MEASUREMENT_COLLECTION_NAME = 'Long Wrapped Singles'
const SHORT_COLLECTION_NAME = 'Short'
const LONG_COLLECTION_NAME = 'Long'
const TINY_SCROLL_TARGET_PX = 10

const getActivePromptTreeEntryTestId = async (mainWindow: Page): Promise<string | null> => {
  return await mainWindow.evaluate((hostSelector) => {
    const host = document.querySelector<HTMLElement>(hostSelector)
    if (!host) return null
    const activeButton = host.querySelector<HTMLButtonElement>(
      'button[data-row-state="active"][data-testid^="prompt-tree-active-prompt-"]'
    )
    return activeButton?.getAttribute('data-testid') ?? null
  }, PROMPT_TREE_SELECTOR)
}

describe('Prompt collections measured heights', () => {
  test('persists measured padding after navigation', async ({ testSetup }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })

    expect(librarySetupResult?.libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections(MEASUREMENT_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(FIRST_PROMPT_SELECTOR, { state: 'attached', timeout: 6000 })

    const initialScrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)

    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, scrollHeight)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, 0)

    let scrollHeightAfterScroll = initialScrollHeight
    await expect
      .poll(async () => {
        scrollHeightAfterScroll = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
        return scrollHeightAfterScroll
      })
      .toBeGreaterThanOrEqual(initialScrollHeight)

    await testHelpers.navigateToHomeScreen()
    await testHelpers.navigateToPromptCollections(MEASUREMENT_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(FIRST_PROMPT_SELECTOR, { state: 'attached', timeout: 6000 })

    const scrollHeightAfterNavigation =
      await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    expect(scrollHeightAfterNavigation).toBe(scrollHeightAfterScroll)
  })

  test('keeps measured height cached after editing and navigation', async ({ testSetup }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'virtual' }
    })

    expect(librarySetupResult?.libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })

    // Jump to the last prompt editor in the large list of small prompts.
    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, scrollHeight)
    await mainWindow.waitForSelector(LAST_SHORT_PROMPT_SELECTOR, { state: 'attached' })
    await waitForMonacoEditor(mainWindow, LAST_SHORT_PROMPT_SELECTOR)

    const scrollHeightBeforeEdit = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)

    // Add 20 blank lines to update the measured height.
    await focusMonacoEditor(mainWindow, LAST_SHORT_PROMPT_SELECTOR)
    await moveMonacoCursorToEnd(mainWindow, LAST_SHORT_PROMPT_SELECTOR)
    for (let i = 0; i < 20; i += 1) {
      await mainWindow.keyboard.press('Enter')
    }

    const scrollHeightAfterEdit = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    expect(scrollHeightAfterEdit).toBeGreaterThan(scrollHeightBeforeEdit)

    await testHelpers.navigateToHomeScreen()
    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })

    const scrollHeightAfterNavigation =
      await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    expect(scrollHeightAfterNavigation).toBe(scrollHeightAfterEdit)
  })

  test('restores scroll offsets and tree selection after Home and collection switches', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'virtual' }
    })

    expect(librarySetupResult?.libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })

    for (const offset of [TINY_SCROLL_TARGET_PX, 900]) {
      await test.step(`Restore selection and scroll position from ${offset}px`, async () => {
        await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, offset)
        await expect.poll(() => testHelpers.getElementScrollTop(HOST_SELECTOR)).toBe(offset)
        await mainWindow.waitForSelector(PROMPT_TREE_SELECTOR, { state: 'attached' })
        await expect.poll(() => getActivePromptTreeEntryTestId(mainWindow)).not.toBeNull()
        const selectedEntry = await getActivePromptTreeEntryTestId(mainWindow)
        if (!selectedEntry) throw new Error('Expected an active prompt tree selection before navigation')

        const returnToShortCollection = async () => {
          await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
          await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
          expect(await testHelpers.getElementScrollTop(HOST_SELECTOR)).toBe(offset)
          await expect.poll(() => getActivePromptTreeEntryTestId(mainWindow)).toBe(selectedEntry)
        }

        await testHelpers.navigateToHomeScreen()
        await returnToShortCollection()
        if (offset !== TINY_SCROLL_TARGET_PX) {
          await testHelpers.navigateToPromptCollections(LONG_COLLECTION_NAME)
          await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
          await returnToShortCollection()
        }
      })
    }
  })
})
