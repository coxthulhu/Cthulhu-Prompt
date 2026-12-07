import type { Page } from '@playwright/test'
import { isButtonVisible } from './ButtonHelpers'

/**
 * ===========================
 * LIBRARY SETUP HELPERS
 * ===========================
 */

/**
 * Opens the tile for a managed database using its full path.
 */
export async function setupLibraryViaUI(page: Page, path: string): Promise<{
  setupDialogAppeared: boolean
  libraryReady: boolean
}> {
  await page.getByTestId('nav-button-home').click()
  await page.click('[data-testid="open-library-button"]')

  await page.getByRole('dialog', { name: 'Open Library' }).getByTitle(path, { exact: true }).click()
  // A previous library can still be active while its pending edits flush.
  await page.waitForFunction((path) => window.playwrightTestControls!.projects.getLibrary()?.libraryPath === path, path)

  const libraryReady = await isLibraryReady(page)

  return {
    setupDialogAppeared: false,
    libraryReady
  }
}

/** Creates a library and waits for its automatically selected My Tasks collection. */
export async function createLibraryViaUI(page: Page): Promise<{
  setupDialogAppeared: boolean
  libraryReady: boolean
}> {
  await page.click('[data-testid="create-library-button"]')

  const createDialog = page.locator('[role="dialog"][aria-label="Create Library"]')
  const promptCollectionScreen = page.getByTestId('prompt-collection-screen')
  const LIBRARY_SETUP_TIMEOUT_MS = 10000

  await createDialog.waitFor({ state: 'visible', timeout: LIBRARY_SETUP_TIMEOUT_MS })
  await page.fill('[data-testid="create-library-name-input"]', 'Test Library')
  await page.waitForFunction(() => {
    const button = document.querySelector<HTMLButtonElement>(
      '[data-testid="create-library-submit-button"]'
    )
    return button && !button.disabled
  })
  await page.click('[data-testid="create-library-submit-button"]')
  await promptCollectionScreen.waitFor({ state: 'visible', timeout: LIBRARY_SETUP_TIMEOUT_MS })

  const libraryReady = await isLibraryReady(page)

  return {
    setupDialogAppeared: true,
    libraryReady
  }
}

/**
 * Clears the current library through UI interactions
 * @param window - The Playwright window instance
 * @returns Promise that resolves when library is cleared
 */
export async function clearLibraryViaUI(page: Page): Promise<void> {
  // Home owns Close Library regardless of the restored tab.
  await page.getByTestId('nav-button-home').click()
  // Click "Close Library" button
  await page.click('[data-testid="close-library-button"]')
  await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('[data-testid="new-tab-button"]')?.disabled === true)
}

/**
 * Checks if library is in "ready" state
 * @param window - The Playwright window instance
 * @returns Promise resolving to true if library is ready
 */
export async function isLibraryReady(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    return !!document.querySelector(
      '[data-testid="new-tab-button"]:not(:disabled)'
    )
  })
}

/**
 * Checks if library is in "get started" state (no library selected)
 * @param window - The Playwright window instance
 * @returns Promise resolving to true if in get started state
 */
export async function isLibraryGetStarted(page: Page): Promise<boolean> {
  return await isButtonVisible(page, 'Open Library')
}

/**
 * Gets the displayed library path from the UI
 * @param window - The Playwright window instance
 * @returns Promise resolving to the library path or null if not found
 */
export async function getDisplayedLibraryPath(page: Page): Promise<string | null> {
  return await page.evaluate(() => {
    return document.querySelector('[data-testid="library-ready-path"]')?.textContent ?? null
  })
}
