import { resolvePaletteColors } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

const { test, describe, expect } = createPlaywrightTestSuite()

describe('StatusIndicator', () => {
  test('aligns the label with adjacent text regardless of the leading mark', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    const samples = mainWindow.getByTestId('test-screen-status-indicators')
    const indicators = samples.locator('.cthulhuUiStatusIndicator')
    await expect(indicators.first()).toBeVisible()

    // A plain copy with the same typography should occupy the same line box in a baseline-aligned row.
    const offsets = await indicators.evaluateAll((elements) => elements.map((element) => {
      const row = document.createElement('div')
      row.style.cssText = 'display: flex; align-items: baseline'
      const plain = element.cloneNode(false) as HTMLElement
      plain.style.display = 'block'
      plain.textContent = element.textContent
      const indicator = element.cloneNode(true) as HTMLElement
      row.append(plain, indicator)
      element.after(row)
      const offset = indicator.getBoundingClientRect().top - plain.getBoundingClientRect().top
      row.remove()
      return { label: element.textContent, offset }
    }))
    for (const { label, offset } of offsets) {
      expect(Math.abs(offset), label ?? '').toBeLessThanOrEqual(1)
    }
  })

  test('colors the dot on open tiles and both the icon and text on status labels', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    const samples = mainWindow.getByTestId('test-screen-status-indicators')
    const [secondary, success, warning, danger] = await resolvePaletteColors(samples, [
      '--ui-secondary-text',
      '--ui-success-normal-text',
      '--ui-warning-icon-glyph',
      '--ui-danger-normal-text'
    ])

    // Each tile size keeps the Open label aligned with its first line.
    for (const tile of [
      { id: 'test-screen-open-tile-selector', title: 'Open in another tab', dot: '6px', line: '20px' },
      { id: 'test-screen-large-open-tile-selector', title: 'Currently open', dot: '8px', line: '24px' }
    ]) {
      const status = mainWindow.getByTestId(tile.id).getByTitle(tile.title)
      await expect(status).toHaveText('Open')
      await expect(status).toHaveCSS('color', secondary)
      await expect(status).toHaveCSS('line-height', tile.line)
      const dot = status.locator('.cthulhuUiStatusIndicatorDot')
      await expect(dot).toHaveCSS('width', tile.dot)
      await expect(dot).toHaveCSS('background-color', success)
    }

    for (const [label, color] of [
      ['Pending', secondary],
      ['Detected', success],
      ['Needs attention', warning],
      ['Unavailable', danger]
    ] as const) {
      const status = samples.getByText(label, { exact: true })
      await expect(status).toHaveCSS('color', color)
      await expect(status.locator('svg')).toHaveCSS('color', color)
      await expect(status.locator('svg')).toHaveAttribute('aria-hidden', 'true')
    }
  })
})
