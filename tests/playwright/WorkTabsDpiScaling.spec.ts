import type { BrowserWindow } from 'electron'
import { moveOsCursor, moveTabOver } from '../helpers/OsCursorHelpers'
import { createPlaywrightTestSuite, headlessElectronArgs } from '../helpers/PlaywrightTestFramework'

/** Drag from a 125% primary display to a 100% display and back. */
const { test, describe, expect } = createPlaywrightTestSuite({
  electronArgs: headlessElectronArgs('{2560x1440 devicePixelRatio=1.25}{2560,0 1920x1080 devicePixelRatio=1}')
})

describe('Work tab DPI scaling', () => {
  test('keeps the floating pill the same size across displays and tears over the source content', async ({
    electronApp, testSetup
  }) => {
    /** A single tab starts at its full width on the primary display. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    /** The tab's hit area includes 2px on each side and 4px above and below the fill. */
    const tab = (await mainWindow.getByTestId('work-tab').boundingBox())!
    /** Convert the second display's screen coordinates to the captured pointer's local coordinates. */
    const origin = await (await electronApp.browserWindow(mainWindow)).evaluate((win: BrowserWindow) => win.getContentBounds())
    /** Place the entire preview inside the other display with a single pointer move. */
    const other = await electronApp.evaluate(({ screen }) => screen.getAllDisplays().find((d) => d.scaleFactor === 1)!.bounds)
    /** Source content below the reorder band. */
    const start = { x: Math.round(tab.x + 40), y: 120 }
    await mainWindow.mouse.move(start.x, tab.height / 2)
    await mainWindow.mouse.down()
    /** The same preview window crosses both display boundaries. */
    const opened = electronApp.waitForEvent('window')
    await moveOsCursor(electronApp, mainWindow, start)
    /** Only the tab's fill should be visible, even when the native window is taller. */
    const preview = await opened
    /** Resize the native window independently of the measured tab. */
    const overlay = await electronApp.browserWindow(preview)
    /** Compare the painted surface with the source tab at the new renderer scale. */
    const expectPill = async (scale: number): Promise<void> => {
      await expect.poll(() => preview.evaluate(() => devicePixelRatio)).toBe(scale)
      /** The selected fill is drawn by the button's inset pseudo-element. */
      const pill = await preview.getByTestId('work-tab').evaluate((element) => {
        /** Count only the part of the fill that fits in the window on the first move. */
        const style = getComputedStyle(element, '::before')
        return { width: Math.min(innerWidth, parseFloat(style.width)), height: Math.min(innerHeight, parseFloat(style.height)) }
      })
      expect(Math.abs(pill.width - (tab.width - 4))).toBeLessThanOrEqual(1)
      expect(Math.abs(pill.height - (tab.height - 8))).toBeLessThanOrEqual(1)
    }
    await expectPill(1.25)
    await moveOsCursor(electronApp, mainWindow, { x: other.x + 200 - origin.x, y: other.y + 200 - origin.y })
    await expectPill(1)
    // Reproduce the extra width from fractional rounding and the 47px minimum observed on Windows.
    await overlay.evaluate((win: BrowserWindow) => win.setSize(220, 47))
    await expect.poll(() => preview.evaluate(() => [innerWidth, innerHeight])).toEqual([220, 47])
    await expectPill(1)
    await moveTabOver(electronApp, mainWindow, mainWindow, start)
    await expectPill(1.25)
    /** The cursor is back over the source content, outside its reorder band. */
    const torn = electronApp.waitForEvent('window')
    await mainWindow.mouse.up()
    await expect((await torn).getByTestId('work-tab')).toHaveCount(1)
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
  })
})
