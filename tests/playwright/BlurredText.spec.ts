import type { Locator } from '@playwright/test'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

/** Exercise the live gallery sample with native Electron focus and text metrics. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Every concealment path must replace the text and clear sensitive attributes. */
async function expectConcealed(email: Locator): Promise<void> {
  await expect(email).toHaveAttribute('aria-pressed', 'false')
  await expect(email).toHaveAccessibleName('Show email address')
  expect(await email.evaluate((button) => button.outerHTML)).not.toContain('@')
  await expect(email.locator('span')).toHaveText(/\S/)
  await expect(email.locator('span')).toHaveCSS('filter', /^blur\([1-9]/)
}

describe('BlurredText', () => {
  // A CSS blur on real text would still expose the value to selection and accessibility tools.
  test('blurs a substitute and toggles the real value without moving the line', async ({ testSetup }) => {
    /** The gallery needs no library data. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    /** The email is embedded in a smaller, semibold line. */
    const email = mainWindow.getByTestId('test-screen-blurred-email')
    await email.hover()
    await expectConcealed(email)
    await expect(email).toHaveCSS('font-size', '14px')
    await expect(email).toHaveCSS('font-weight', '600')
    await expect(email).toHaveCSS('line-height', '20px')
    /** Measure the substitute before the native button displays the address. */
    const hidden = await email.boundingBox()
    await email.click()
    await expect(email).toHaveAttribute('aria-pressed', 'true')
    await expect(email).toHaveText('alex@example.com')
    await expect(email).toHaveAccessibleDescription('alex@example.com')
    await expect(email).toHaveCSS('filter', 'none')
    await expect(email.locator('span')).toHaveCSS('filter', 'none')
    /** The visible address supplies its natural width. */
    const shown = await email.boundingBox()
    for (const dimension of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(hidden![dimension] - shown![dimension]), dimension).toBeLessThanOrEqual(1)
    }
    await email.click()
    await expectConcealed(email)
  })

  // A replacement value must stay private even when the previous value was revealed.
  test('supports keyboard toggling and conceals on focus loss, value change and remount', async ({ testSetup }) => {
    /** Open the same gallery used for pointer interaction. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    /** Focus stays on this button during the programmatic address change. */
    const email = mainWindow.getByTestId('test-screen-blurred-email')
    await email.press('Enter')
    await expect(email).toHaveText('alex@example.com')
    await email.press('Space')
    await expectConcealed(email)
    await email.press('Space')
    await expect(email).toHaveText('alex@example.com')
    await mainWindow.keyboard.press('Tab')
    await expect(email).not.toBeFocused()
    await expectConcealed(email)

    await email.click()
    await expect(email).toHaveText('alex@example.com')
    // Dispatch without moving focus so the blur handler cannot mask a value-change bug.
    await mainWindow.getByTestId('test-screen-change-email').dispatchEvent('click')
    await expect(email).toBeFocused()
    await expectConcealed(email)
    await email.press('Enter')
    await expect(email).toHaveText('jo@example.org')
    // Remove the gallery without focusing the Home button first.
    await mainWindow.getByTestId('nav-button-home').dispatchEvent('click')
    await expect(email).toHaveCount(0)
    await testHelpers.clickNavButton('Test Screen')
    await expectConcealed(email)
  })
})
