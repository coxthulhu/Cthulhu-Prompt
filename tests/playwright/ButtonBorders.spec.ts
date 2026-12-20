import { resolvePaletteColor, resolvePaletteColors } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

const { test, describe, expect } = createPlaywrightTestSuite()

describe('Button styling', () => {
  test('keeps option card selection on the frame and header through hover and keyboard focus', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.clickNavButton('Test Screen')
    const [idle, divider, hover, hoverFill, selected, selectedFill, accent, accentFill, clear] =
      await resolvePaletteColors(mainWindow.getByTestId('test-screen'), [
        '--ui-neutral-normal-border', '--ui-neutral-muted-border', '--ui-neutral-emphasis-border',
        '--ui-neutral-subtle-action-hover-fill', '--ui-neutral-focus-border', '--ui-neutral-action-hover-fill',
        '--ui-accent-normal-border', '--ui-accent-action-fill', '--ui-ghost-surface'
      ])

    const choice = mainWindow.getByTestId('test-screen-option-card-tasks')
    const choiceHeader = choice.locator('.cthulhuUiOptionCardFrameHeader')
    await choice.hover()
    await expect(choice).toHaveCSS('border-color', accent)
    await expect(choiceHeader).toHaveCSS('border-bottom-color', accent)
    await expect(choiceHeader).toHaveCSS('background-color', accentFill)

    const current = mainWindow.getByTestId('test-screen-card-frame-tasks')
    const next = mainWindow.getByTestId('test-screen-card-frame-workflows')
    const header = next.locator('.cthulhuUiOptionCardFrameHeader')
    await expect(next).toHaveCSS('border-color', idle)
    await expect(header).toHaveCSS('border-bottom-color', divider)
    await next.hover()
    await expect(next).toHaveCSS('border-color', hover)
    await expect(header).toHaveCSS('border-bottom-color', hover)
    await expect(header).toHaveCSS('background-color', hoverFill)

    await mainWindow.mouse.move(0, 0)
    await current.press('Tab')
    await expect(next).toBeFocused()
    await expect(header).toHaveCSS('background-color', hoverFill)
    await next.press('Enter')
    await expect(current).not.toHaveAttribute('aria-current')
    await expect(next).toHaveAttribute('aria-current', 'location')
    await expect(next).toHaveCSS('border-color', selected)
    await expect(header).toHaveCSS('border-bottom-color', selected)
    await next.hover()
    await expect(header).toHaveCSS('background-color', selectedFill)
    await expect(next).toHaveCSS('background-color', clear)
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
  })

  test('matches borders to button fills while preserving structural exceptions', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'categories-ui' }
    })
    await testHelpers.navigateToPromptCollections('Hierarchy')
    await testHelpers.clickNavButton('Test Screen')

    const neutralBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-neutral-normal-border'
    )
    const neutralHoverBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-neutral-hover-border'
    )
    const neutralFill = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-neutral-action-fill'
    )
    const accentBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-accent-muted-border'
    )
    const accentHoverBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-accent-muted-hover-border'
    )
    const transparent = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-ghost-surface'
    )
    const successHoverBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-success-muted-hover-border'
    )
    const dangerHoverBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-danger-muted-hover-border'
    )
    const dangerBorder = await resolvePaletteColor(
      mainWindow.locator('[data-testid="test-screen"]'),
      '--ui-danger-muted-border'
    )

    const neutralIconButton = mainWindow.getByRole('button', {
      name: 'normal neutral default',
      exact: true
    })
    await expect(neutralIconButton).toHaveCSS('border-top-color', neutralBorder)
    await neutralIconButton.hover()
    await expect(neutralIconButton).toHaveCSS('background-color', neutralFill)
    await expect(neutralIconButton).toHaveCSS('border-top-color', neutralHoverBorder)

    const accentIconButton = mainWindow.getByRole('button', {
      name: 'normal accent default',
      exact: true
    })
    await accentIconButton.hover()
    await expect(accentIconButton).toHaveCSS('border-top-color', accentHoverBorder)

    const successIconButton = mainWindow.getByRole('button', {
      name: 'normal success default',
      exact: true
    })
    await successIconButton.hover()
    await expect(successIconButton).toHaveCSS('border-top-color', successHoverBorder)

    const dangerIconButton = mainWindow.getByRole('button', {
      name: 'normal danger default',
      exact: true
    })
    await dangerIconButton.hover()
    await expect(dangerIconButton).toHaveCSS('border-top-color', dangerHoverBorder)

    const glyphIconButton = mainWindow.getByRole('button', {
      name: 'normal glyph default',
      exact: true
    })
    await expect(glyphIconButton).toHaveCSS('border-top-style', 'none')
    await glyphIconButton.hover()
    await expect(glyphIconButton).toHaveCSS('border-top-style', 'none')

    const neutralToolbarButton = mainWindow.locator(
      '[data-testid="test-screen-neutral-icon-text-button"]'
    )
    await expect(neutralToolbarButton).toHaveCSS('border-top-color', neutralBorder)
    await neutralToolbarButton.hover()
    await expect(neutralToolbarButton).toHaveCSS('background-color', neutralFill)
    await expect(neutralToolbarButton).toHaveCSS('border-top-color', neutralHoverBorder)

    const stepperDecreaseButton = mainWindow.getByRole('button', { name: 'Decrease value' }).first()
    const stepperIncreaseButton = mainWindow.getByRole('button', { name: 'Increase value' }).first()
    await stepperDecreaseButton.hover()
    await expect(stepperDecreaseButton).toHaveCSS('background-color', neutralFill)
    await stepperIncreaseButton.hover()
    await expect(stepperIncreaseButton).toHaveCSS('background-color', neutralFill)

    const accentToolbarButton = mainWindow.locator(
      '[data-testid="test-screen-accent-icon-text-button"]'
    )
    await accentToolbarButton.hover()
    await expect(accentToolbarButton).toHaveCSS('border-top-color', accentHoverBorder)

    const toggleToolbarButton = mainWindow.locator(
      '[data-testid="test-screen-toggle-icon-text-button"]'
    )
    await expect(toggleToolbarButton).toHaveAttribute('aria-pressed', 'true')
    await expect(toggleToolbarButton).toHaveCSS('border-top-color', accentBorder)
    await toggleToolbarButton.hover()
    await expect(toggleToolbarButton).toHaveCSS('border-top-color', accentHoverBorder)
    await toggleToolbarButton.click()
    await mainWindow.mouse.move(0, 0)
    await expect(toggleToolbarButton).toHaveAttribute('aria-pressed', 'false')
    await expect(toggleToolbarButton).toHaveCSS('border-top-color', neutralBorder)

    const accentButton = mainWindow.locator('[data-testid="test-screen-accent-button"]')
    await expect(accentButton).toHaveCSS('border-top-color', accentBorder)
    await accentButton.hover()
    await expect(accentButton).toHaveCSS('border-top-color', accentHoverBorder)

    const neutralButton = mainWindow.locator('[data-testid="test-screen-neutral-button"]')
    await expect(neutralButton).toHaveCSS('border-top-color', neutralBorder)
    await neutralButton.hover()
    await expect(neutralButton).toHaveCSS('border-top-color', neutralHoverBorder)

    const dangerButton = mainWindow.locator('[data-testid="test-screen-danger-button"]')
    await expect(dangerButton).toHaveCSS('border-top-color', dangerBorder)
    await dangerButton.hover()
    await expect(dangerButton).toHaveCSS('border-top-color', dangerHoverBorder)

    const toggleTextButton = mainWindow.locator('[data-testid="test-screen-toggle-text-button"]')
    await expect(toggleTextButton).toHaveCSS('border-top-color', accentBorder)
    await toggleTextButton.hover()
    await expect(toggleTextButton).toHaveCSS('border-top-color', accentHoverBorder)
    await toggleTextButton.click()
    await mainWindow.mouse.move(0, 0)
    await expect(toggleTextButton).toHaveCSS('border-top-color', neutralBorder)

    const disabledToggleButton = mainWindow.locator(
      '[data-testid="test-screen-disabled-toggle-text-button"]'
    )
    await expect(disabledToggleButton).toHaveCSS('border-top-color', neutralBorder)

    const compoundButton = mainWindow.locator('.cthulhuUiSplitIconButton').filter({
      has: mainWindow.getByRole('button', { name: 'Copy Task', exact: true })
    })
    const compoundMainButton = compoundButton.getByRole('button', {
      name: 'Copy Task',
      exact: true
    })
    const compoundChevronButton = compoundButton.getByRole('button', {
      name: 'Copy Task More Options',
      exact: true
    })
    // Both actions retain outer borders around a single shared divider.
    const compoundSeparator = compoundButton.locator('.cthulhuUiSegmentedControlDivider')
    await expect(compoundMainButton).toHaveCSS('border-top-color', neutralBorder)
    await expect(compoundMainButton).toHaveAttribute('data-hover-variant', 'accent')
    await expect(compoundChevronButton).toHaveAttribute('data-hover-variant', 'neutral')
    await expect(compoundMainButton).toHaveCSS('border-top-width', '1px')
    await expect(compoundMainButton).toHaveCSS('border-right-width', '0px')
    await expect(compoundChevronButton).toHaveCSS('border-left-width', '0px')
    await expect(compoundSeparator).toHaveAttribute('data-orientation', 'vertical')
    await expect(compoundSeparator).toHaveCSS('border-left-color', neutralBorder)
    await expect(compoundSeparator).toHaveCSS('border-left-style', 'solid')
    await expect(compoundSeparator).toHaveCSS('width', '0px')
    await compoundMainButton.hover()
    await expect(compoundMainButton).toHaveCSS('border-top-color', accentHoverBorder)
    await expect(compoundMainButton).toHaveCSS('border-left-color', accentHoverBorder)
    await expect(compoundSeparator).toHaveCSS('border-left-color', accentHoverBorder)
    await expect(compoundChevronButton).toHaveCSS('border-top-color', neutralBorder)
    await compoundChevronButton.hover()
    await expect(compoundChevronButton).toHaveCSS('background-color', neutralFill)
    await expect(compoundChevronButton).toHaveCSS('border-top-color', neutralHoverBorder)
    await expect(compoundChevronButton).toHaveCSS('border-right-color', neutralHoverBorder)
    await expect(compoundSeparator).toHaveCSS('border-left-color', neutralHoverBorder)
    await expect(compoundMainButton).toHaveCSS('border-top-color', neutralBorder)

    await compoundChevronButton.click()
    await expect(compoundChevronButton).toHaveCSS('border-top-color', neutralHoverBorder)
    const moreOptionsItem = mainWindow
      .locator('[data-testid="icon-button-more-options-menu"]')
      .getByRole('menuitem')
      .first()
    await moreOptionsItem.hover()
    await expect(moreOptionsItem).toHaveCSS('background-color', neutralFill)
    // The open menu keeps the chevron and its shared edge highlighted after the pointer leaves.
    await expect(compoundChevronButton).toHaveCSS('background-color', neutralFill)
    await expect(compoundChevronButton).toHaveCSS('border-top-color', neutralHoverBorder)
    await expect(compoundSeparator).toHaveCSS('border-left-color', neutralHoverBorder)
    await expect(compoundSeparator).toHaveCSS('background-color', neutralFill)
    await moreOptionsItem.click()
    await expect(compoundChevronButton).toHaveCSS('border-top-color', neutralBorder)
    await expect(compoundSeparator).toHaveCSS('border-left-color', neutralBorder)
    await expect(compoundSeparator).toHaveCSS('background-color', transparent)

    // The standalone selector paints all four edges on the wrapper around its native button.
    const selector = mainWindow.getByTestId('test-screen-neutral-simple-selector')
    /** Standalone surface whose border must stay highlighted after the pointer leaves. */
    const selectorSurface = selector.locator('..')
    await selector.click()
    /** Hovering a menu item lets the trigger's hover transition finish before checking its border. */
    const selectorItem = mainWindow.getByRole('menu', { name: 'Select collection More Options' }).getByRole('menuitem').first()
    await selectorItem.hover()
    await expect(selectorItem).toHaveCSS('background-color', neutralFill)
    await expect(selectorSurface).toHaveCSS('border-color', neutralHoverBorder)
    await selectorItem.click()
    await expect(selectorSurface).toHaveCSS('border-color', neutralBorder)

    const simpleDropdownTrigger = mainWindow.getByRole('button', {
      name: 'Task actions',
      exact: true
    })
    await simpleDropdownTrigger.click()
    const simpleDropdownItem = mainWindow
      .getByRole('menu', { name: 'Task actions' })
      .getByRole('menuitem', { name: 'Copy Task', exact: true })
    await simpleDropdownItem.hover()
    await expect(simpleDropdownItem).toHaveCSS('background-color', neutralFill)
    await mainWindow.keyboard.press('Escape')

    // Sidebar controls render only in the project mode.
    await testHelpers.navigateToPromptCollections('Hierarchy')
    const promptTreeActionButton = mainWindow.locator('.sidebarPromptTreeActionButton').first()
    await promptTreeActionButton.waitFor({ state: 'attached' })
    await expect(promptTreeActionButton).toHaveCSS('border-top-style', 'none')

    const sidebarIconButtons = mainWindow.locator('.appSidebar .cthulhuUiIconButton')
    expect(await sidebarIconButtons.count()).toBeGreaterThan(0)
    expect(
      await sidebarIconButtons.evaluateAll(
        (buttons) =>
          buttons.filter((button) => getComputedStyle(button).borderTopStyle !== 'none').length
      )
    ).toBe(0)

    const sidebarActionsButton = mainWindow.locator(
      '[data-testid="selected-prompt-collection-actions-button"]'
    )
    await expect(sidebarActionsButton).toBeEnabled()
    await sidebarActionsButton.hover()
    await expect(sidebarActionsButton).toHaveCSS('border-top-style', 'none')

    /** All Projects brightens on hover while keeping the toolbar surface visible. */
    const allProjects = mainWindow.getByTestId('toolbar-all-projects')
    await mainWindow.mouse.move(0, 0)
    await expect(allProjects).toHaveCSS('color', await resolvePaletteColor(allProjects, '--ui-muted-text'))
    await allProjects.hover()
    await expect(allProjects).toHaveCSS('color', await resolvePaletteColor(allProjects, '--ui-hoverable-text'))
    await expect(allProjects).toHaveCSS('background-color', transparent)
    await expect(allProjects).toHaveCSS('border-top-width', '0px')
    // Keyboard navigation skips the static project and brightens the collection.
    await allProjects.press('Tab')
    /** First actionable segment after All Projects. */
    const collectionLink = mainWindow.getByTestId('prompt-collection-header-collection')
    await expect(collectionLink).toBeFocused()
    await expect(collectionLink).toHaveCSS('color', await resolvePaletteColor(collectionLink, '--ui-normal-text'))
    await testHelpers.clickNavButton('Test Screen')
    const sidebarRailButton = mainWindow.getByRole('button', {
      name: 'normal neutral sidebar-rail',
      exact: true
    })
    await expect(sidebarRailButton).toHaveCSS('border-left-style', 'none')
    await expect(sidebarRailButton).toHaveCSS('border-right-style', 'none')
  })

  test('uses interactive foregrounds for ghost controls and full white for filled controls', async ({
    testSetup
  }) => {
    // The component gallery exposes shared primitives without feature-specific color overrides.
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    await testHelpers.clickNavButton('Test Screen')

    // Every shared icon-cell variant retains its declared cell and glyph geometry.
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-standard"]')).toHaveCSS(
      'width',
      '34px'
    )
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-standard"]')).toHaveCSS(
      'height',
      '34px'
    )
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-standard"] svg')
    ).toHaveCSS('width', '24px')
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-standard"] svg')
    ).toHaveCSS('height', '24px')
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-title"]')).toHaveCSS(
      'width',
      '40px'
    )
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-title"]')).toHaveCSS(
      'height',
      '40px'
    )
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-title"] svg')
    ).toHaveCSS('width', '24px')
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-title"] svg')
    ).toHaveCSS('height', '24px')
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-compact"]')).toHaveCSS(
      'width',
      '34px'
    )
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-compact"]')).toHaveCSS(
      'height',
      '34px'
    )
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-compact"] svg')
    ).toHaveCSS('width', '20px')
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-compact"] svg')
    ).toHaveCSS('height', '20px')
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-small"]')).toHaveCSS(
      'width',
      '18px'
    )
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-small"]')).toHaveCSS(
      'height',
      '18px'
    )
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-small"] svg')
    ).toHaveCSS('width', '16px')
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-small"] svg')
    ).toHaveCSS('height', '16px')
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-menu"]')).toHaveCSS(
      'width',
      '28px'
    )
    await expect(mainWindow.locator('[data-testid="test-screen-icon-cell-menu"]')).toHaveCSS(
      'height',
      '28px'
    )
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-menu"] svg')
    ).toHaveCSS('width', '20px')
    await expect(
      mainWindow.locator('[data-testid="test-screen-icon-cell-menu"] svg')
    ).toHaveCSS('height', '20px')

    // Gallery root resolves palette tokens into the browser's computed color format.
    const gallery = mainWindow.locator('[data-testid="test-screen"]')
    // Shared text colors define the idle and interacted control hierarchy.
    const mutedText = await resolvePaletteColor(gallery, '--ui-muted-text')
    const hoverableText = await resolvePaletteColor(gallery, '--ui-hoverable-text')
    const normalText = await resolvePaletteColor(gallery, '--ui-normal-text')
    const hoverableIcon = await resolvePaletteColor(gallery, '--ui-hoverable-icon-glyph')
    // Semantic foregrounds must survive hover feedback.
    const warningForeground = await resolvePaletteColor(gallery, '--ui-warning-icon-glyph')
    const successForeground = await resolvePaletteColor(gallery, '--ui-success-normal-text')

    // Outline actions brighten their text while filled actions remain full white.
    const outlineButton = mainWindow.locator('[data-testid="test-screen-outline-button"]')
    const filledButton = mainWindow.locator('[data-testid="test-screen-neutral-button"]')
    await mainWindow.mouse.move(0, 0)
    await expect(outlineButton).toHaveCSS('color', hoverableText)
    await outlineButton.hover()
    await expect(outlineButton).toHaveCSS('color', normalText)
    await expect(filledButton).toHaveCSS('color', normalText)
    await filledButton.hover()
    await expect(filledButton).toHaveCSS('color', normalText)

    // Icon-only and icon-text controls brighten both text and glyphs together.
    const iconButton = mainWindow.getByRole('button', {
      name: 'normal neutral default',
      exact: true
    })
    const iconTextButton = mainWindow.locator(
      '[data-testid="test-screen-neutral-icon-text-button"]'
    )
    await mainWindow.mouse.move(0, 0)
    await expect(iconButton).toHaveCSS('color', hoverableIcon)
    await iconButton.hover()
    await expect(iconButton).toHaveCSS('color', normalText)
    await mainWindow.mouse.move(0, 0)
    await expect(iconTextButton).toHaveCSS('color', hoverableText)
    await expect(iconTextButton.locator('svg')).toHaveCSS('color', hoverableIcon)
    await iconTextButton.hover()
    await expect(iconTextButton).toHaveCSS('color', normalText)
    await expect(iconTextButton.locator('svg')).toHaveCSS('color', normalText)

    // Inline controls retain their lower-emphasis idle tone.
    const inlineButton = mainWindow.locator('[data-testid="test-screen-muted-inline-button"]')
    await mainWindow.mouse.move(0, 0)
    await expect(inlineButton).toHaveCSS('color', mutedText)
    await inlineButton.hover()
    await expect(inlineButton).toHaveCSS('color', normalText)

    // Detailed selectors brighten idle content and retain full white while selected.
    const idleSelector = mainWindow.locator(
      '[data-testid="test-screen-idle-selector-button"]'
    )
    const selectedSelector = mainWindow.locator(
      '[data-testid="test-screen-selected-selector-button"]'
    )
    await mainWindow.mouse.move(0, 0)
    await expect(idleSelector).toHaveCSS('color', hoverableText)
    await expect(idleSelector.locator('.cthulhuUiSelectorButtonIconCell')).toHaveCSS(
      'color',
      hoverableIcon
    )
    await idleSelector.hover()
    await expect(idleSelector).toHaveCSS('color', normalText)
    await expect(idleSelector.locator('.cthulhuUiSelectorButtonIconCell')).toHaveCSS(
      'color',
      normalText
    )
    await expect(selectedSelector).toHaveCSS('color', normalText)
    await expect(selectedSelector.locator('.cthulhuUiSelectorButtonIconCell')).toHaveCSS(
      'color',
      normalText
    )

    // Neutral simple selectors brighten, while semantic selector text keeps its status color.
    const neutralSimpleSelector = mainWindow.locator(
      '[data-testid="test-screen-neutral-simple-selector"]'
    )
    const warningSimpleSelector = mainWindow.locator(
      '[data-testid="test-screen-warning-simple-selector"]'
    )
    const successSimpleSelector = mainWindow.locator(
      '[data-testid="test-screen-success-simple-selector"]'
    )
    await mainWindow.mouse.move(0, 0)
    await expect(neutralSimpleSelector).toHaveCSS('color', hoverableText)
    await neutralSimpleSelector.hover()
    await expect(neutralSimpleSelector).toHaveCSS('color', normalText)
    await expect(warningSimpleSelector).toHaveCSS('color', warningForeground)
    await warningSimpleSelector.hover()
    await expect(warningSimpleSelector).toHaveCSS('color', warningForeground)
    await expect(successSimpleSelector).toHaveCSS('color', successForeground)
    await successSimpleSelector.hover()
    await expect(successSimpleSelector).toHaveCSS('color', successForeground)

    // Both menu row variants follow the same idle-to-hover foreground transition.
    const simpleDropdownTrigger = mainWindow.getByRole('button', {
      name: 'Task actions',
      exact: true
    })
    await simpleDropdownTrigger.click()
    const simpleDropdownItem = mainWindow
      .getByRole('menu', { name: 'Task actions' })
      .getByRole('menuitem', { name: 'Copy Task', exact: true })
    await expect(simpleDropdownItem).toHaveCSS('color', hoverableText)
    await expect(simpleDropdownItem.locator('svg')).toHaveCSS('color', hoverableIcon)
    await simpleDropdownItem.hover()
    await expect(simpleDropdownItem).toHaveCSS('color', normalText)
    await expect(simpleDropdownItem.locator('svg')).toHaveCSS('color', normalText)
    await mainWindow.keyboard.press('Escape')

    // Detailed menu subtitles join their title and icon at full white on hover.
    const compoundChevronButton = mainWindow
      .locator('.cthulhuUiSplitIconButton')
      .getByRole('button', { name: 'Copy Task More Options', exact: true })
    await compoundChevronButton.click()
    const detailedDropdownItem = mainWindow
      .locator('[data-testid="icon-button-more-options-menu"]')
      .getByRole('menuitem')
      .first()
    await expect(detailedDropdownItem).toHaveCSS('color', hoverableText)
    await expect(detailedDropdownItem.locator('svg').first()).toHaveCSS('width', '20px')
    await expect(
      detailedDropdownItem.locator('.cthulhuUiDropdownPopupMoreOptionsIcon')
    ).toHaveCSS('width', '28px')
    await expect(
      detailedDropdownItem.locator('.cthulhuUiDropdownPopupMoreOptionsIcon')
    ).toHaveCSS('height', '28px')
    await expect(
      detailedDropdownItem.locator('.cthulhuUiDropdownPopupMoreOptionsIcon')
    ).toHaveCSS('color', hoverableIcon)
    await detailedDropdownItem.hover()
    await expect(detailedDropdownItem).toHaveCSS('color', normalText)
    await expect(detailedDropdownItem.locator('.cthulhuUiDropdownPopupMoreOptionsIcon')).toHaveCSS(
      'color',
      normalText
    )
    await expect(
      detailedDropdownItem.locator('.cthulhuUiDropdownPopupMoreOptionsSubtitle')
    ).toHaveCSS('color', normalText)
  })
})
