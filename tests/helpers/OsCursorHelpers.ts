import type { ElectronApplication, Page } from 'playwright'
import type { BrowserWindow } from 'electron'

/** Point in the window's content, in CSS pixels. */
export type Point = { x: number; y: number }

/** Simulates the OS cursor, which Playwright cannot move. The main process reads the given point in the window's
    content, or a point above the title bar and outside the window for null, and counts each read; the page's mouse
    also moves to a given point. */
export const moveOsCursor = async (electronApp: ElectronApplication, mainWindow: Page, point: Point | null): Promise<void> => {
  await electronApp.evaluate(({ screen }, { window, point }: { window: BrowserWindow; point: Point | null }) => {
    /** Window content rectangle in screen DIPs, which the simulated point is relative to. */
    const bounds = window.getContentBounds()
    /** Simulated cursor in screen DIPs. */
    const cursor = point ? { x: bounds.x + point.x, y: bounds.y + point.y } : { x: bounds.x + 100, y: bounds.y - 10 }
    screen.getCursorScreenPoint = () => {
      /** Main-process global holding the read count across simulated moves. */
      const counter = globalThis as { cursorReads?: number }
      counter.cursorReads = (counter.cursorReads ?? 0) + 1
      return cursor
    }
  }, { window: await electronApp.browserWindow(mainWindow), point })
  if (point) await mainWindow.mouse.move(point.x, point.y)
}

/** Move the captured source pointer to a point in another window, optionally covered by an unrelated application. */
export const moveTabOver = async (
  app: ElectronApplication, source: Page, destination: Page, point: Point, covered = false
): Promise<void> => {
  /** Convert destination coordinates into the source renderer's coordinate space. */
  const local = await app.evaluate(({ app }, { source, destination, point, covered }) => {
    /** An unregistered hit must prevent a drop even when the cursor is inside the title bar. */
    app.emit('test-tab-window', covered ? -1 : destination.id)
    /** Captured events stay relative to the source content origin. */
    const from = source.getContentBounds()
    /** The simulated OS cursor follows the real destination content bounds. */
    const to = destination.getContentBounds()
    return { x: to.x - from.x + point.x, y: to.y - from.y + point.y }
  }, { source: await app.browserWindow(source), destination: await app.browserWindow(destination), point, covered })
  await moveOsCursor(app, source, local)
}
