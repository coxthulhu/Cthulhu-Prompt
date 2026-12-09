import type { Page } from '@playwright/test'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  measureEditorCardGeometry,
  measureVirtualRowOverflows
} from '../helpers/CardGeometryHelpers'
import { waitForMonacoEditor } from '../helpers/MonacoHelpers'
import {
  PROMPT_COLLECTION_HOST_SELECTOR,
  promptEditorSelector
} from '../helpers/PromptCollectionSelectors'
import { createLibraryWithCollections } from '../fixtures/LibraryFixtures'
import { heightTestPrompts } from '../fixtures/TestData'

const { test, describe, expect } = createPlaywrightTestSuite()

const GEOMETRY_LIBRARY_PATH = '/libraries/card-geometry'
const GEOMETRY_COLLECTION_NAME = 'Card Geometry'
const FILL_TOLERANCE_PX = 1

const buildGeometryLibrary = () =>
  createLibraryWithCollections(GEOMETRY_LIBRARY_PATH, [
    {
      folderName: GEOMETRY_COLLECTION_NAME,
      displayName: GEOMETRY_COLLECTION_NAME,
      prompts: [
        { ...heightTestPrompts.singleLine, id: 'geometry-single' },
        { ...heightTestPrompts.tenLine, id: 'geometry-ten' },
        { ...heightTestPrompts.twoHundredLine, id: 'geometry-tall' }
      ]
    }
  ])

const expectPromptCardExactFill = async (mainWindow: Page, promptId: string): Promise<void> => {
  const selector = promptEditorSelector(promptId)

  await expect
    .poll(async () => {
      const geometry = await measureEditorCardGeometry(mainWindow, selector)
      if (!geometry) return Number.POSITIVE_INFINITY
      return Math.max(
        geometry.hiddenOverflowPx,
        geometry.internalScrollTopPx,
        Math.abs(geometry.promptBodyFillGapPx ?? Number.POSITIVE_INFINITY),
        Math.abs(geometry.promptSidebarFillGapPx ?? Number.POSITIVE_INFINITY)
      )
    })
    .toBeLessThanOrEqual(FILL_TOLERANCE_PX)

  const geometry = (await measureEditorCardGeometry(mainWindow, selector))!
  expect(geometry.hiddenOverflowPx, `${promptId} card clips content inside overflow:hidden`).toBe(0)
  expect(geometry.internalScrollTopPx, `${promptId} card scrolled internally`).toBe(0)

  const titleGeometry = await mainWindow.locator(`${selector} .prompt-editor-title-area`).evaluate(
    (titleArea) => {
      const areaRect = titleArea.getBoundingClientRect()
      const titleMain = titleArea.querySelector<HTMLElement>('.prompt-editor-title-main')!
      const titleCopy = titleArea.querySelector<HTMLElement>('.prompt-editor-title-copy')!
      const mainRect = titleMain.getBoundingClientRect()
      const copyRect = titleCopy.getBoundingClientRect()
      return {
        mainTopInsetPx: mainRect.top - areaRect.top,
        mainBottomInsetPx: areaRect.bottom - mainRect.bottom,
        copyTopInsetPx: copyRect.top - areaRect.top,
        copyBottomInsetPx: areaRect.bottom - copyRect.bottom
      }
    }
  )
  expect(titleGeometry.mainTopInsetPx, `${promptId} title overruns its area at the top`).toBe(0)
  expect(titleGeometry.mainBottomInsetPx, `${promptId} title overruns its area at the bottom`).toBe(
    0
  )
  expect(
    Math.abs(titleGeometry.copyTopInsetPx - titleGeometry.copyBottomInsetPx),
    `${promptId} title content is not vertically centered`
  ).toBeLessThanOrEqual(FILL_TOLERANCE_PX)
}

const PROMPT_TREE_WINDOW_TEST_ID = 'prompt-tree-active-virtual-window'
const PROMPT_COLLECTION_WINDOW_TEST_ID = 'prompt-collection-virtual-window'

const expectNoRowClipsItsContent = async (
  mainWindow: Page,
  windowTestId: string
): Promise<void> => {
  await expect
    .poll(
      async () => {
        const rows = await measureVirtualRowOverflows(mainWindow, windowTestId)
        if (!rows || rows.length === 0) return 'no rows mounted'
        return rows
          .filter((row) => row.contentSpillPx > FILL_TOLERANCE_PX)
          .map(
            (row) =>
              `${row.rowTestId} spills ${row.contentSpillPx}px (row ${row.wrapperHeightPx}px)`
          )
      },
      { message: `virtual rows in ${windowTestId} must not clip their content` }
    )
    .toEqual([])
}

describe('Prompt collection card geometry', () => {
  test('moves prompt actions below the title when the card narrows', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    const selector = promptEditorSelector('dev-1')
    const titleRow = mainWindow.locator(`${selector} .prompt-editor-title-row`)

    const setTitleRowWidth = async (targetWidthPx: number) => {
      const currentWidthPx = await titleRow.evaluate((row) => row.getBoundingClientRect().width)
      await electronApp.evaluate(
        ({ BrowserWindow }, widthDeltaPx) => {
          const window = BrowserWindow.getAllWindows()[0]
          if (!window) throw new Error('Missing main window')
          const bounds = window.getBounds()
          window.setSize(bounds.width + widthDeltaPx, bounds.height)
        },
        Math.round(targetWidthPx - currentWidthPx)
      )
      await expect
        .poll(async () => await titleRow.evaluate((row) => row.getBoundingClientRect().width))
        .toBe(targetWidthPx)
    }

    await setTitleRowWidth(720)
    await expect(titleRow).toHaveAttribute('data-layout', 'default')
    const defaultActionLayout = await titleRow.evaluate((row) => {
      const buttonBarRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-button-bar')!
        .getBoundingClientRect()
      const statusRect = row
        .querySelector<HTMLElement>('.prompt-editor-status-control')!
        .getBoundingClientRect()
      const deleteRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-delete-section')!
        .getBoundingClientRect()
      const separatorRects = Array.from(
        row.querySelectorAll<HTMLElement>('.prompt-editor-title-actions-separator')
      ).map((separator) => separator.getBoundingClientRect())
      /** The first separator divides the copy buttons from the attached-note button. */
      const setInstructionSetRect = row
        .querySelector<HTMLElement>('[data-testid="prompt-instruction-set-button"]')!
        .getBoundingClientRect()
      const noteRect = row
        .querySelector<HTMLElement>('[data-testid="attached-note-button"]')!
        .getBoundingClientRect()

      return {
        separatorCount: separatorRects.length,
        separatorsVisible: Array.from(
          row.querySelectorAll<HTMLElement>('.prompt-editor-title-actions-separator')
        ).every((separator) => getComputedStyle(separator).display !== 'none'),
        actionsBeforeStatus: buttonBarRect.right < statusRect.left,
        copySeparatorBetweenInstructionSetAndNote:
          separatorRects[0].left >= setInstructionSetRect.right && separatorRects[0].right <= noteRect.left,
        copySeparatorHeightDeltaPx: Math.abs(separatorRects[0].height - separatorRects[1].height),
        leadingSeparatorBetweenSections:
          separatorRects[1].left >= buttonBarRect.right &&
          separatorRects[1].right <= statusRect.left,
        statusBeforeDelete: statusRect.right < deleteRect.left,
        trailingSeparatorBetweenSections:
          separatorRects[2].left >= statusRect.right && separatorRects[2].right <= deleteRect.left
      }
    })
    expect(defaultActionLayout.separatorCount).toBe(3)
    expect(defaultActionLayout.separatorsVisible).toBe(true)
    expect(defaultActionLayout.actionsBeforeStatus).toBe(true)
    expect(defaultActionLayout.copySeparatorBetweenInstructionSetAndNote).toBe(true)
    expect(defaultActionLayout.copySeparatorHeightDeltaPx).toBeLessThanOrEqual(1)
    expect(defaultActionLayout.leadingSeparatorBetweenSections).toBe(true)
    expect(defaultActionLayout.statusBeforeDelete).toBe(true)
    expect(defaultActionLayout.trailingSeparatorBetweenSections).toBe(true)

    await setTitleRowWidth(719)
    await expect(titleRow).toHaveAttribute('data-layout', 'compact')
    await waitForMonacoEditor(mainWindow, selector)

    const layout = await titleRow.evaluate((row) => {
      const rowRect = row.getBoundingClientRect()
      const mainRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-main')!
        .getBoundingClientRect()
      const actions = row.querySelector<HTMLElement>('.prompt-editor-title-actions')!
      const actionsRect = actions.getBoundingClientRect()
      const buttonBarRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-button-bar')!
        .getBoundingClientRect()
      const statusControl = row.querySelector<HTMLElement>('.prompt-editor-status-control')!
      const deleteRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-delete-section')!
        .getBoundingClientRect()
      const verticalSeparators = Array.from(
        row.querySelectorAll<HTMLElement>('.prompt-editor-title-actions-separator')
      )
      const actionsStyle = getComputedStyle(actions)

      return {
        widthPx: rowRect.width,
        actionRowOffsetPx: actionsRect.top - mainRect.bottom,
        buttonLeftInsetPx: buttonBarRect.left - actionsRect.left,
        statusControlLeftPaddingPx: parseFloat(getComputedStyle(statusControl).paddingLeft),
        deleteRightInsetPx: actionsRect.right - deleteRect.right,
        horizontalSeparatorWidthPx: parseFloat(actionsStyle.borderTopWidth),
        horizontalSeparatorColor: actionsStyle.borderTopColor,
        verticalSeparatorDisplays: verticalSeparators.map(
          (separator) => getComputedStyle(separator).display
        )
      }
    })

    expect(layout.widthPx).toBeLessThan(720)
    expect(Math.abs(layout.actionRowOffsetPx)).toBeLessThanOrEqual(FILL_TOLERANCE_PX)
    expect(Math.abs(layout.buttonLeftInsetPx - 16)).toBeLessThanOrEqual(FILL_TOLERANCE_PX)
    expect(layout.statusControlLeftPaddingPx).toBe(0)
    expect(Math.abs(layout.deleteRightInsetPx - 12)).toBeLessThanOrEqual(FILL_TOLERANCE_PX)
    expect(layout.horizontalSeparatorWidthPx).toBe(1)
    expect(layout.horizontalSeparatorColor).not.toBe('rgba(0, 0, 0, 0)')
    expect(layout.verticalSeparatorDisplays).toEqual(['none', 'none', 'none'])

    await expect
      .poll(async () => {
        const geometry = await measureEditorCardGeometry(mainWindow, selector)
        if (!geometry) return Number.POSITIVE_INFINITY
        return Math.max(
          geometry.hiddenOverflowPx,
          Math.abs(geometry.promptBodyFillGapPx ?? Number.POSITIVE_INFINITY),
          Math.abs(geometry.promptSidebarFillGapPx ?? Number.POSITIVE_INFINITY)
        )
      })
      .toBeLessThanOrEqual(FILL_TOLERANCE_PX)
  })

  test('prompt editor cards exactly fill their pinned row height', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(buildGeometryLibrary())
    testSetup.selectLibraryFixture(GEOMETRY_LIBRARY_PATH)

    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections(GEOMETRY_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })

    // Short prompts hydrate near the top of the list.
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, 0)
    for (const promptId of ['geometry-single', 'geometry-ten']) {
      const selector = promptEditorSelector(promptId)
      await testHelpers.scrollVirtualElementIntoView(PROMPT_COLLECTION_HOST_SELECTOR, selector)
      await waitForMonacoEditor(mainWindow, selector)
      await expectPromptCardExactFill(mainWindow, promptId)
    }

    // The clamped tall prompt sits at the bottom of the list.
    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(PROMPT_COLLECTION_HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, scrollHeight)
    await mainWindow.waitForSelector(promptEditorSelector('geometry-tall'), { state: 'attached' })
    await waitForMonacoEditor(mainWindow, promptEditorSelector('geometry-tall'))
    await expectPromptCardExactFill(mainWindow, 'geometry-tall')
  })

  test('category editor cards fit their fixed navigation rows exactly', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'categories' }
    })

    await testHelpers.navigateToPromptCollections('Main')
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, 0)

    // Only categories render category-editor cards; the screen collection uses a
    // collection-header row instead.
    const categoryRows = mainWindow.locator('[data-category-id]')
    await expect.poll(async () => await categoryRows.count()).toBeGreaterThanOrEqual(1)

    const rowCount = await categoryRows.count()
    for (let index = 0; index < rowCount; index += 1) {
      const row = categoryRows.nth(index)
      const categoryId = (await row.getAttribute('data-category-id'))!
      const rowSelector = `[data-category-id="${categoryId}"]`
      await testHelpers.scrollVirtualElementIntoView(PROMPT_COLLECTION_HOST_SELECTOR, rowSelector)

      await expect
        .poll(async () => {
          const geometry = await measureEditorCardGeometry(mainWindow, rowSelector)
          return Math.abs(geometry?.bodyChildrenFillGapPx ?? Number.POSITIVE_INFINITY)
        })
        .toBeLessThanOrEqual(FILL_TOLERANCE_PX)
      const collapsed = (await measureEditorCardGeometry(mainWindow, rowSelector))!
      expect(
        collapsed.hiddenOverflowPx,
        `collapsed category card ${categoryId} clips content inside overflow:hidden`
      ).toBe(0)
      expect(
        Math.abs(collapsed.bodyChildrenFillGapPx!),
        `collapsed category card ${categoryId} has ${collapsed.bodyChildrenFillGapPx}px of internal slack`
      ).toBeLessThanOrEqual(FILL_TOLERANCE_PX)

      const titleGeometry = await row
        .locator('[data-testid="category-editor-title-bar"]')
        .evaluate((titleBar) => {
          const titleBarRect = titleBar.getBoundingClientRect()
          const titleMain = titleBar.querySelector<HTMLElement>('.category-editor-title-main')!
          const titleMainRect = titleMain.getBoundingClientRect()
          return {
            topInsetPx: titleMainRect.top - titleBarRect.top,
            bottomInsetPx: titleBarRect.bottom - titleMainRect.bottom
          }
        })
      expect(titleGeometry.topInsetPx, `category ${categoryId} title top spacing`).toBe(8)
      expect(titleGeometry.bottomInsetPx, `category ${categoryId} title bottom spacing`).toBe(8)
    }
  })

  test('no virtual row clips its content in either virtual window', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'categories' }
    })

    // The categories screen mounts every collection-screen row kind: collection header,
    // dividers, prompt editors, a category editor, and the bottom spacer.
    await testHelpers.navigateToPromptCollections('Main')
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, 0)
    await waitForMonacoEditor(mainWindow, promptEditorSelector('base-before'))

    await expectNoRowClipsItsContent(mainWindow, PROMPT_COLLECTION_WINDOW_TEST_ID)
    await expectNoRowClipsItsContent(mainWindow, PROMPT_TREE_WINDOW_TEST_ID)

    // Cover the rows mounted at the far end of the list as well.
    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(PROMPT_COLLECTION_HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, scrollHeight)
    await waitForMonacoEditor(mainWindow, promptEditorSelector('base-after'))
    await expectNoRowClipsItsContent(mainWindow, PROMPT_COLLECTION_WINDOW_TEST_ID)
  })
})
