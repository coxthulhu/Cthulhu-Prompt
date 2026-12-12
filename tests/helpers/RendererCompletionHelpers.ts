import { expect, type Page } from '@playwright/test'

/** Pauses renderer timers while keeping Monaco's keyboard latency measurements available. */
export async function pauseEditorClock(page: Page): Promise<void> {
  /** Playwright's fake performance.getEntriesByName() always returns an empty array. */
  const nativePerformance = await page.evaluateHandle(() => performance)
  await page.clock.install()
  await page.evaluate((original) => { globalThis.performance = original }, nativePerformance)
  await nativePerformance.dispose()
  await page.clock.pauseAt(Date.now() + 60_000)
}

/** Waits for natural autosave completion and authoritative mutation reconciliation. */
export async function waitForRendererPersistence(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() =>
    window.playwrightTestControls!.hasPendingAutosaves()
  )).toBe(false)
  await page.evaluate(() => window.playwrightTestControls!.waitForMutations())
}
