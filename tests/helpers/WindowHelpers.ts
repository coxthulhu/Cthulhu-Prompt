import { expect, type ElectronApplication, type Page } from '@playwright/test'
import type { BrowserWindow } from 'electron'

/** Open a real library window and wait for its private session to finish mounting. */
export const openWindow = async (app: ElectronApplication, main: Page): Promise<Page> => {
  /** Listen before clicking so a fast launch cannot be missed. */
  const opened = app.waitForEvent('window')
  await main.getByTestId('new-window-button').click()
  /** Newly created windows always start with an empty New Tab. */
  const page = await opened
  await expect(page.getByTestId('new-tab-screen')).toBeVisible()
  await expect(page.getByTestId('startup-loading-overlay')).toHaveCount(0)
  return page
}

/** Read a specific window's visible monitor and independent normal bounds. */
export const nativeWindowState = async (app: ElectronApplication, page: Page) =>
  app.evaluate(({ screen }, window: BrowserWindow) => ({
    displayId: screen.getDisplayMatching(window.getBounds()).id,
    ...window.getNormalBounds(), isMaximized: window.isMaximized(), isFullScreen: window.isFullScreen()
  }), await app.browserWindow(page))
