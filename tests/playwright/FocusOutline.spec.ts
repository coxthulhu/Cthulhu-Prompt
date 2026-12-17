import type { Locator, Page } from '@playwright/test'
import { resolvePaletteColors } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

/** Real controls exercise the shared app.css focus outline and each component's placement of it. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Gives a control keyboard focus, which programmatic focus only matches as :focus-visible after a key press. */
const focusWithKeyboard = async (mainWindow: Page, control: Locator): Promise<void> => {
  await mainWindow.getByTestId('nav-button-home').focus()
  await mainWindow.keyboard.press('Tab')
  await control.focus()
  await expect(control).toBeFocused()
  await expect.poll(() => control.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
}

describe('Focus outline', () => {
  test('draws the shared outline around focused text inputs and numeric steppers', async ({ testSetup }) => {
    /** The gallery exposes valid, invalid, and stepper inputs without feature-specific styling. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    /** Palette colors for the outline and the borders that focus must leave unchanged. */
    const [focusBorder, normalBorder, dangerBorder] = await resolvePaletteColors(
      mainWindow.getByTestId('test-screen'),
      ['--ui-neutral-focus-border', '--ui-neutral-normal-border', '--ui-danger-strong-border']
    )

    // Valid and invalid fields both take the neutral outline outside their idle border, with no focus ring shadow.
    for (const [name, border] of [
      ['Library name sample', normalBorder],
      ['Invalid library name sample', dangerBorder]
    ] as const) {
      /** Mouse focus still shows the outline because text fields always match :focus-visible. */
      const input = mainWindow.getByRole('textbox', { name, exact: true })
      await input.click()
      await expect(input).toBeFocused()
      await expect(input).toHaveCSS('outline-style', 'solid')
      await expect(input).toHaveCSS('outline-width', '2px')
      await expect(input).toHaveCSS('outline-color', focusBorder)
      await expect(input).toHaveCSS('outline-offset', '2px')
      await expect(input).toHaveCSS('box-shadow', 'none')
      await expect(input).toHaveCSS('border-top-color', border)
    }

    /** Native field inside the stepper, which hides its own outline. */
    const stepperInput = mainWindow.getByRole('textbox', { name: 'Font size stepper input', exact: true })
    /** Whole stepper control that draws the outline for its field. */
    const stepper = mainWindow.locator('.cthulhuUiNumericStepperInput', { has: stepperInput })
    await stepperInput.click()
    await expect(stepperInput).toBeFocused()
    await expect(stepperInput).toHaveCSS('outline-style', 'none')
    await expect(stepper).toHaveCSS('outline-style', 'solid')
    await expect(stepper).toHaveCSS('outline-width', '2px')
    await expect(stepper).toHaveCSS('outline-color', focusBorder)
    await expect(stepper).toHaveCSS('outline-offset', '2px')
    await expect(stepper).toHaveCSS('box-shadow', 'none')
  })

  test('positions the shared outline on prompt tree rows, title bar tabs and toolbar arrows', async ({ testSetup }) => {
    /** Opening a collection shows its prompt tree and a work tab. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    await testHelpers.navigateToPromptCollections('Development')
    /** Outline color shared by every focused control. */
    const [focusBorder] = await resolvePaletteColors(mainWindow.locator('body'), ['--ui-neutral-focus-border'])

    // Tree rows sit 2px apart inside a clipped virtual window, so the outline is drawn inside the row.
    /** The sample Development collection's first Active prompt row. */
    const promptRow = mainWindow.getByTestId('prompt-tree-active-prompt-dev-1')
    await focusWithKeyboard(mainWindow, promptRow)
    await expect(promptRow).toHaveCSS('outline-style', 'solid')
    await expect(promptRow).toHaveCSS('outline-width', '2px')
    await expect(promptRow).toHaveCSS('outline-color', focusBorder)
    await expect(promptRow).toHaveCSS('outline-offset', '-2px')

    // The tab's visible pill draws the outline inside itself instead of the full-height select button.
    /** Pill wrapper whose ::before draws the visible tab shape. */
    const tab = mainWindow.getByTestId('work-tab').first()
    /** Full-tab select button that takes keyboard focus. */
    const tabSelect = tab.getByRole('tab')
    /** Forward keeps its ordinary outside outline around the compact surface. */
    const forward = mainWindow.getByTestId('app-toolbar').getByRole('button', { name: 'Forward', exact: true })
    for (const [target, surface, offset] of [[tabSelect, tab, '-2px'], [forward, forward, '2px']] as const) {
      await focusWithKeyboard(mainWindow, target)
      await expect(target).toHaveCSS('outline-style', 'none')
      await expect.poll(() => surface.evaluate((element) => {
        /** Computed pill styles, which Playwright's toHaveCSS cannot read from a pseudo-element. */
        const pill = getComputedStyle(element, '::before')
        return [pill.outlineStyle, pill.outlineWidth, pill.outlineColor, pill.outlineOffset]
      })).toEqual(['solid', '2px', focusBorder, offset])
    }
  })
})
