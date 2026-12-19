import { expect, type ElectronApplication, type Page } from '@playwright/test'
import type { BrowserWindow } from 'electron'

/** Press the tab body and cross the drag threshold before leaving the source window. */
export const pressTab = async (page: Page, index: number): Promise<void> => {
  /** Start over the title, clear of the close button. */
  const box = (await page.getByTestId('work-tab').getByRole('tab').nth(index).boundingBox())!
  await page.mouse.move(box.x + 40, 22)
  await page.mouse.down()
  await page.mouse.move(box.x + 44, 22)
}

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

/** Headless Windows leaves the native visibility flag unset. Track Electron's show and hide notifications. */
export const watchPreviewVisibility = async (electronApp: ElectronApplication) => {
  /** Subscribe before the first floating move creates the preview. */
  const state = await electronApp.evaluateHandle(({ app }) => {
    /** The same window hides and reappears when the pointer crosses the source band again. */
    const preview = { visible: false }
    app.once('browser-window-created', (_, window) => {
      window.on('show', () => { preview.visible = true })
      window.on('hide', () => { preview.visible = false })
    })
    return preview
  })
  return () => state.evaluate((preview) => preview.visible)
}

/** Read a specific window's visible monitor and independent normal bounds. */
export const nativeWindowState = async (app: ElectronApplication, page: Page) =>
  app.evaluate(({ screen }, window: BrowserWindow) => ({
    displayId: screen.getDisplayMatching(window.getBounds()).id,
    ...window.getNormalBounds(), isMaximized: window.isMaximized(), isFullScreen: window.isFullScreen()
  }), await app.browserWindow(page))
