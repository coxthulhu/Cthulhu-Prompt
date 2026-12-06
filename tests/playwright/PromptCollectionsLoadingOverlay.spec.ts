import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  PROMPT_EDITOR_PREFIX_SELECTOR,
  PROMPT_COLLECTION_HOST_SELECTOR
} from '../helpers/PromptCollectionSelectors'

const { test, describe, expect } = createPlaywrightTestSuite()

const LOADING_CHANNEL = 'load-prompt-collection-initial'
const OVERLAY_SELECTOR = '[data-testid="prompt-collection-loading-overlay"]'
/** Spinner and message wrapper that fades in after the blank backdrop. */
const OVERLAY_CONTENT_SELECTOR = `${OVERLAY_SELECTOR} .cthulhuUiLoadingOverlayContent`

describe('Prompt collection loading overlay', () => {
  test('shows blank during initial load, fades in its spinner, hides once loaded, then stays hidden for cached revisit', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'sample' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.pauseIpcChannel(LOADING_CHANNEL)
    try {
      /** Resolves with the spinner content's opacity and fade-in delay at the moment the overlay is inserted. */
      const overlayInsertion = await mainWindow.evaluateHandle(
        (contentSelector) => ({
          contentStart: new Promise<{ opacity: string; delayMs: number | undefined }>((resolve) => {
            const observer = new MutationObserver(() => {
              const contentElement = document.querySelector(contentSelector)
              if (contentElement === null) return
              observer.disconnect()
              resolve({
                opacity: getComputedStyle(contentElement).opacity,
                delayMs: contentElement.getAnimations()[0]?.effect?.getTiming().delay
              })
            })
            observer.observe(document.body, { subtree: true, childList: true })
          })
        }),
        OVERLAY_CONTENT_SELECTOR
      )

      await testHelpers.navigateToPromptCollections('Development')
      await mainWindow.waitForSelector('[data-testid="prompt-collection-screen"]', {
        state: 'attached'
      })
      await mainWindow.waitForSelector(OVERLAY_SELECTOR, { state: 'visible' })

      const overlay = mainWindow.locator(OVERLAY_SELECTOR)
      expect(await overlayInsertion.evaluate(({ contentStart }) => contentStart)).toEqual({
        opacity: '0',
        delayMs: 500
      })
      await expect(mainWindow.locator(OVERLAY_CONTENT_SELECTOR)).toHaveCSS('opacity', '1')
      await expect(overlay.locator('text=Loading collection...')).toBeVisible()
      await expect(overlay.locator('.animate-spin')).toBeVisible()

      await testHelpers.resumeIpcChannel(LOADING_CHANNEL)

      await expect(overlay).toHaveCount(0)
      await mainWindow.waitForSelector(PROMPT_EDITOR_PREFIX_SELECTOR, { state: 'attached' })
    } finally {
      await testHelpers.resumeIpcChannel(LOADING_CHANNEL)
    }

    await testHelpers.navigateToHomeScreen()

    await testHelpers.pauseIpcChannel(LOADING_CHANNEL)
    try {
      await testHelpers.navigateToPromptCollections('Development')
      await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
      await mainWindow.waitForSelector(PROMPT_EDITOR_PREFIX_SELECTOR, { state: 'attached' })
      await expect(mainWindow.locator(OVERLAY_SELECTOR)).toHaveCount(0)
    } finally {
      await testHelpers.resumeIpcChannel(LOADING_CHANNEL)
    }
  })
})
