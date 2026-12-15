import type { Page } from '@playwright/test'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  MONACO_PLACEHOLDER_SELECTOR,
  PROMPT_EDITOR_PREFIX_SELECTOR,
  PROMPT_COLLECTION_HOST_SELECTOR,
  promptEditorSelector
} from '../helpers/PromptCollectionSelectors'
import { waitForMonacoEditor } from '../helpers/MonacoHelpers'
import { getRowViewportOffsets, scrollPromptEditorAcrossViewportTop } from '../helpers/PromptDragDropHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const HOST_SELECTOR = PROMPT_COLLECTION_HOST_SELECTOR
const PLACEHOLDER_PROMPT_ID = 'placeholder-1'
const PLACEHOLDER_COLLECTION_NAME = 'Placeholder Height'
const PLACEHOLDER_PROMPT_SELECTOR = promptEditorSelector(PLACEHOLDER_PROMPT_ID)
const PLACEHOLDER_SELECTOR = `${PLACEHOLDER_PROMPT_SELECTOR} ${MONACO_PLACEHOLDER_SELECTOR}`
const LONG_SINGLE_LINE_COLLECTION_NAME = 'Long Wrapped Singles'
const MEASUREMENT_PROMPT_ID = 'measurement-1'
const MEASUREMENT_PROMPT_SELECTOR = promptEditorSelector(MEASUREMENT_PROMPT_ID)
const MEASUREMENT_PLACEHOLDER_SELECTOR = `${MEASUREMENT_PROMPT_SELECTOR} ${MONACO_PLACEHOLDER_SELECTOR}`
const PROMPT_ROW_SELECTOR = PROMPT_EDITOR_PREFIX_SELECTOR
const BASELINE_EXPAND_DRAG_DISTANCE = -200
const MIN_EXPECTED_WIDTH_DELTA_PX = 8
type PromptAnchorData = {
  rowId: string
  offset: number
  scrollTop: number
}

type MonacoViewStateSnapshot = {
  lineNumber: number
  column: number
  selectionStartLineNumber: number
  selectionStartColumn: number
  selectionEndLineNumber: number
  selectionEndColumn: number
  scrollTop: number
}

const readMonacoViewStateSnapshot = async (
  mainWindow: Page,
  editorSelector: string
): Promise<MonacoViewStateSnapshot | null> => {
  return await mainWindow.evaluate((selector) => {
    const row = document.querySelector(selector)
    if (!row) return null

    const monacoNode = Array.from(row.querySelectorAll<HTMLElement>('.monaco-editor')).find(
      (candidate) => candidate.querySelector('.view-lines')
    )
    if (!monacoNode) return null

    const registry = (
      window as unknown as {
        __cthulhuMonacoEditors?: Array<{
          container: HTMLElement | null
          editor: {
            getPosition: () => { lineNumber: number; column: number } | null
            getSelection: () => {
              startLineNumber: number
              startColumn: number
              endLineNumber: number
              endColumn: number
            } | null
            getScrollTop: () => number
          }
        }>
      }
    ).__cthulhuMonacoEditors
    if (!registry?.length) return null

    const entry = registry.find((item) => {
      if (!item?.container) return false
      return item.container === monacoNode || item.container.contains(monacoNode)
    })
    if (!entry) return null

    const position = entry.editor.getPosition()
    const selection = entry.editor.getSelection()
    if (!position || !selection) return null

    return {
      lineNumber: position.lineNumber,
      column: position.column,
      selectionStartLineNumber: selection.startLineNumber,
      selectionStartColumn: selection.startColumn,
      selectionEndLineNumber: selection.endLineNumber,
      selectionEndColumn: selection.endColumn,
      scrollTop: Math.round(entry.editor.getScrollTop())
    }
  }, editorSelector)
}

const setMonacoViewStateForTest = async (
  mainWindow: Page,
  editorSelector: string
): Promise<void> => {
  await mainWindow.evaluate((selector) => {
    const row = document.querySelector(selector)
    if (!row) return

    const monacoNode = Array.from(row.querySelectorAll<HTMLElement>('.monaco-editor')).find(
      (candidate) => candidate.querySelector('.view-lines')
    )
    if (!monacoNode) return

    const registry = (
      window as unknown as {
        __cthulhuMonacoEditors?: Array<{
          container: HTMLElement | null
          editor: {
            getModel: () => {
              getLineCount: () => number
              getLineMaxColumn: (lineNumber: number) => number
            } | null
            setSelection: (selection: {
              startLineNumber: number
              startColumn: number
              endLineNumber: number
              endColumn: number
            }) => void
            setPosition: (position: { lineNumber: number; column: number }) => void
            setScrollTop: (scrollTop: number) => void
            revealLineInCenter: (lineNumber: number) => void
          }
        }>
      }
    ).__cthulhuMonacoEditors
    if (!registry?.length) return

    const entry = registry.find((item) => {
      if (!item?.container) return false
      return item.container === monacoNode || item.container.contains(monacoNode)
    })
    if (!entry) return

    const model = entry.editor.getModel()
    if (!model) return

    const targetLineNumber = Math.min(15, model.getLineCount())
    const lineMaxColumn = model.getLineMaxColumn(targetLineNumber)
    const selectionStartColumn = Math.min(5, Math.max(1, lineMaxColumn - 1))
    const selectionEndColumn = Math.min(lineMaxColumn, selectionStartColumn + 8)
    entry.editor.setSelection({
      startLineNumber: targetLineNumber,
      startColumn: selectionStartColumn,
      endLineNumber: targetLineNumber,
      endColumn: selectionEndColumn
    })
    entry.editor.setPosition({ lineNumber: targetLineNumber, column: selectionEndColumn })
    entry.editor.revealLineInCenter(targetLineNumber)
    entry.editor.setScrollTop(240)
  }, editorSelector)
}

const readPlaceholderAnchorAtViewportTop = async (
  mainWindow: Page
): Promise<PromptAnchorData | null> => {
  return await mainWindow.evaluate(
    ({ hostSelector, rowSelector, placeholderSelector }) => {
      const host = document.querySelector<HTMLElement>(hostSelector)
      if (!host) return null
      const hostTop = Math.round(host.getBoundingClientRect().top)
      const rows = Array.from(host.querySelectorAll<HTMLElement>(rowSelector))
      for (const row of rows) {
        if (!row.querySelector(placeholderSelector)) continue
        const rect = row.getBoundingClientRect()
        if (rect.top <= hostTop && rect.bottom >= hostTop) {
          const rowId = row.getAttribute('data-testid')
          if (!rowId) return null
          const testId = host.getAttribute('data-testid')
          const scrollTop =
            testId && window.svelteVirtualWindowTestControls?.getScrollTop
              ? window.svelteVirtualWindowTestControls.getScrollTop(testId)
              : host.scrollTop
          return {
            rowId,
            offset: Math.round(hostTop - rect.top),
            scrollTop: Math.round(scrollTop ?? 0)
          }
        }
      }
      return null
    },
    {
      hostSelector: HOST_SELECTOR,
      rowSelector: PROMPT_ROW_SELECTOR,
      placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
    }
  )
}

const scrollToPlaceholderAnchorAtViewportTop = async (
  mainWindow: Page,
  testHelpers: { scrollVirtualWindowBy: (selector: string, deltaPx: number) => Promise<void> },
  initialDeltaPx: number
): Promise<PromptAnchorData> => {
  await testHelpers.scrollVirtualWindowBy(HOST_SELECTOR, initialDeltaPx)

  for (let attempt = 0; attempt < 80; attempt += 1) {
    const anchor = await readPlaceholderAnchorAtViewportTop(mainWindow)
    if (anchor) return anchor

    await testHelpers.scrollVirtualWindowBy(HOST_SELECTOR, 8)
  }

  throw new Error('Failed to scroll a placeholder row across the viewport top')
}

const prepareUncappedSidebarBaseline = async (
  testHelpers: {
    dragSidebarHandleBy: (distance: number) => Promise<void>
  },
  readWidth: () => Promise<number>
): Promise<number> => {
  const widthBeforeExpand = await readWidth()
  await testHelpers.dragSidebarHandleBy(BASELINE_EXPAND_DRAG_DISTANCE)
  await expect.poll(async () => await readWidth()).toBeGreaterThan(widthBeforeExpand)
  return await readWidth()
}

describe('Prompt Collection Hydration', () => {
  test('restores Monaco view state after rehydration and measured height after navigation', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })
    expect(librarySetupResult?.libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)
    await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(MEASUREMENT_PROMPT_SELECTOR, {
      state: 'attached',
      timeout: 6000
    })
    const initialScrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await waitForMonacoEditor(mainWindow, MEASUREMENT_PROMPT_SELECTOR)

    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, 180)
    await mainWindow.waitForSelector(MEASUREMENT_PROMPT_SELECTOR, {
      state: 'attached',
      timeout: 6000
    })
    await setMonacoViewStateForTest(mainWindow, MEASUREMENT_PROMPT_SELECTOR)

    const beforeSnapshot = await readMonacoViewStateSnapshot(
      mainWindow,
      MEASUREMENT_PROMPT_SELECTOR
    )
    if (!beforeSnapshot) {
      throw new Error('Failed to capture Monaco view state before dehydration')
    }

    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, scrollHeight)
    await mainWindow.waitForSelector(MEASUREMENT_PROMPT_SELECTOR, { state: 'detached' })

    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, 0)
    await mainWindow.waitForSelector(MEASUREMENT_PROMPT_SELECTOR, {
      state: 'attached',
      timeout: 6000
    })
    await waitForMonacoEditor(mainWindow, MEASUREMENT_PROMPT_SELECTOR)

    await expect
      .poll(async () => await readMonacoViewStateSnapshot(mainWindow, MEASUREMENT_PROMPT_SELECTOR))
      .toEqual(beforeSnapshot)

    await test.step('Retain the measured height after navigating through Home', async () => {
      await expect.poll(() => testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR))
        .toBeGreaterThanOrEqual(initialScrollHeight)
      const measuredHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
      await testHelpers.navigateToHomeScreen()
      await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)
      await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
      await mainWindow.waitForSelector(MEASUREMENT_PROMPT_SELECTOR, {
        state: 'attached',
        timeout: 6000
      })
      expect(await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)).toBe(measuredHeight)
    })
  })

  test('placeholder preserves hydrated height after dehydration and rehydration', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'virtual-placeholder' }
    })

    await testHelpers.openPromptCollectionAndWaitForHydrationReady({
      collectionName: PLACEHOLDER_COLLECTION_NAME,
      hostSelector: HOST_SELECTOR,
      promptSelector: PLACEHOLDER_PROMPT_SELECTOR,
      placeholderSelector: PLACEHOLDER_SELECTOR
    })

    const hydratedHeight = await testHelpers.getPromptRowHeight(PLACEHOLDER_PROMPT_SELECTOR)

    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(HOST_SELECTOR)
    await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, scrollHeight)

    await mainWindow.waitForSelector(PLACEHOLDER_PROMPT_SELECTOR, { state: 'detached' })

    await mainWindow.evaluate(() => {
      window.svelteVirtualWindowTestControls?.pauseMonacoHydration()
    })

    try {
      await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, 0)

      await mainWindow.waitForSelector(PLACEHOLDER_PROMPT_SELECTOR, { state: 'attached' })
      await mainWindow.waitForSelector(PLACEHOLDER_SELECTOR, { state: 'attached' })

      const placeholderHeight = await testHelpers.getPromptRowHeight(PLACEHOLDER_PROMPT_SELECTOR)
      expect(placeholderHeight).toBe(hydratedHeight)

      await mainWindow.evaluate(() => {
        window.svelteVirtualWindowTestControls?.resumeMonacoHydration()
      })

      await mainWindow.waitForSelector(PLACEHOLDER_SELECTOR, { state: 'detached' })

      const rehydratedHeight = await testHelpers.getPromptRowHeight(PLACEHOLDER_PROMPT_SELECTOR)
      expect(rehydratedHeight).toBe(hydratedHeight)
    } finally {
      if (!mainWindow.isClosed()) {
        await mainWindow.evaluate(() => {
          window.svelteVirtualWindowTestControls?.resumeMonacoHydration()
        })
      }
    }
  })

  test('keeps first prompt hydrated while sidebar width shrinks content area', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'virtual-placeholder' }
    })

    await testHelpers.openPromptCollectionAndWaitForHydrationReady({
      collectionName: PLACEHOLDER_COLLECTION_NAME,
      hostSelector: HOST_SELECTOR,
      promptSelector: PLACEHOLDER_PROMPT_SELECTOR,
      placeholderSelector: PLACEHOLDER_SELECTOR
    })
    await testHelpers.scrollVirtualElementIntoView(HOST_SELECTOR, PLACEHOLDER_PROMPT_SELECTOR, 120)
    await mainWindow.waitForSelector(PLACEHOLDER_SELECTOR, { state: 'detached' })

    const readPromptWidth = async () =>
      await testHelpers.getPromptRowWidth(PLACEHOLDER_PROMPT_SELECTOR)
    const initialWidth = await prepareUncappedSidebarBaseline(testHelpers, readPromptWidth)

    await mainWindow.evaluate(() => {
      window.svelteVirtualWindowTestControls?.pauseMonacoHydration()
    })

    const dragDistance = 280

    try {
      await testHelpers.dragSidebarHandleBy(dragDistance)

      await expect.poll(async () => await readPromptWidth()).toBeLessThan(initialWidth)

      const resizedWidth = await readPromptWidth()
      expect(resizedWidth).toBeLessThan(initialWidth)
      expect(initialWidth - resizedWidth).toBeGreaterThan(MIN_EXPECTED_WIDTH_DELTA_PX)

      await expect(mainWindow.locator(PLACEHOLDER_SELECTOR)).toHaveCount(0)

      await expect(mainWindow.locator(PLACEHOLDER_PROMPT_SELECTOR)).toBeVisible()
    } finally {
      if (!mainWindow.isClosed()) {
        await mainWindow.evaluate(() => {
          window.svelteVirtualWindowTestControls?.resumeMonacoHydration()
        })
      }
    }
  })

  test('preserves the viewport position inside a wrapped prompt when collapsing the sidebar', async ({ testSetup }) => {
    /** Long single-line prompts wrap far beyond their initial height estimate at either width. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })
    await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)
    /** Selector for the first prompt's hydrated editor. */
    const editorSelector = await waitForMonacoEditor(mainWindow, MEASUREMENT_PROMPT_SELECTOR)
    /** Monaco's width with the sidebar open, before any editor has seen the wider viewport. */
    const initialEditorWidth = await testHelpers.getPromptRowWidth(editorSelector)
    /** Deep enough into the wrapped prompt that its short estimate can leave it outside overscan. */
    const depthPx = 620
    await expect.poll(() => testHelpers.getPromptRowHeight(MEASUREMENT_PROMPT_SELECTOR)).toBeGreaterThan(depthPx)
    await scrollPromptEditorAcrossViewportTop(mainWindow, testHelpers, MEASUREMENT_PROMPT_ID, depthPx)
    /** Restricts geometry checks to whole prompt cards inside the virtual window. */
    const promptCards = mainWindow.locator(HOST_SELECTOR).locator(`[data-virtual-window-row]${PROMPT_ROW_SELECTOR}`)
    /** Reads the prompt crossing the top edge, even if resizing unmounts the original prompt. */
    const readAnchor = () => promptCards.evaluateAll((cards, hostSelector) => {
      /** Vertical position of the collection's top edge. */
      const top = document.querySelector(hostSelector)!.getBoundingClientRect().top
      for (const card of cards) {
        /** Row bounds relative to the same window as the collection. */
        const rect = card.getBoundingClientRect()
        if (rect.top <= top && rect.bottom > top) {
          return { rowId: card.getAttribute('data-testid'), offset: top - rect.top }
        }
      }
      return null
    }, HOST_SELECTOR)
    /** User-visible position just before the toggle. */
    const before = await readAnchor()
    expect(before?.rowId).toBe(`prompt-editor-${MEASUREMENT_PROMPT_ID}`)
    expect(Math.abs(before!.offset - depthPx)).toBeLessThanOrEqual(1)

    await mainWindow.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
    // Wait for the currently displayed editors to finish measuring at the wider width.
    await expect.poll(() => promptCards.evaluateAll((cards, { hostSelector, width }) => {
      /** Visible part of the collection in window coordinates. */
      const viewport = document.querySelector(hostSelector)!.getBoundingClientRect()
      /** Mounted prompt cards intersecting the viewport after the toggle. */
      const visible = cards.filter((row) => {
        /** Card bounds used to exclude offscreen editors from the readiness check. */
        const rect = row.getBoundingClientRect()
        return rect.bottom > viewport.top && rect.top < viewport.bottom
      })
      return visible.length > 0 && visible.every((row) =>
        (row.querySelector('.monaco-editor')?.getBoundingClientRect().width ?? 0) > width
      )
    }, { hostSelector: HOST_SELECTOR, width: initialEditorWidth })).toBe(true)
    await expect(async () => {
      /** Row identity and offset sampled together at the new width. */
      const after = await readAnchor()
      expect(after?.rowId).toBe(before!.rowId)
      expect(Math.abs(after!.offset - before!.offset)).toBeLessThanOrEqual(1)
    }).toPass({ timeout: 5000 })
  })

  test('clamps the viewport to the last pixel of a resized prompt and keeps it anchored on expansion', async ({
    electronApp, testSetup
  }) => {
    /** Identical long prompts reach the editor height limit at both sidebar widths. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })
    // At this width the sidebar makes the prompt toolbar occupy a second line.
    await electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(960, 800)
    })
    await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)
    await waitForMonacoEditor(mainWindow, MEASUREMENT_PROMPT_SELECTOR)
    /** Tracks the first card's rendered height as the toolbar changes layout. */
    const readHeight = () => testHelpers.getPromptRowHeight(MEASUREMENT_PROMPT_SELECTOR)
    await expect.poll(readHeight).toBeGreaterThan(620)
    /** The original position near the bottom disappears when the second toolbar line goes away. */
    const tallHeight = await readHeight()
    await scrollPromptEditorAcrossViewportTop(mainWindow, testHelpers, MEASUREMENT_PROMPT_ID, tallHeight - 10)
    /** Reads this same card's edges relative to the top of the collection viewport. */
    const readEdges = () => getRowViewportOffsets(mainWindow, MEASUREMENT_PROMPT_SELECTOR)
    expect(Math.abs((await readEdges())!.bottom - 10)).toBeLessThanOrEqual(1)

    await mainWindow.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
    await expect(async () => {
      /** Accept the clamp only once the wider prompt has regained its full editor height. */
      const edges = (await readEdges())!
      /** Full height and visible bottom edge come from the same rendered layout. */
      const height = edges.bottom - edges.top
      expect(height).toBeGreaterThan(620)
      expect(height).toBeLessThan(tallHeight - 10)
      expect(edges.bottom).toBe(1)
    }).toPass({ timeout: 5000 })
    /** This clamped depth still fits after expanding the sidebar again. */
    const clampedTop = (await readEdges())!.top
    await mainWindow.getByRole('button', { name: 'Expand sidebar', exact: true }).click()
    await expect.poll(readHeight).toBe(tallHeight)
    await expect.poll(async () => Math.abs((await readEdges())!.top - clampedTop)).toBeLessThanOrEqual(1)
  })

  test('shrinks hydrated prompt rows after expanding and shrinking the virtual window', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })

    await testHelpers.openPromptCollectionAndWaitForHydrationReady({
      collectionName: LONG_SINGLE_LINE_COLLECTION_NAME,
      hostSelector: HOST_SELECTOR,
      promptSelector: MEASUREMENT_PROMPT_SELECTOR,
      placeholderSelector: MEASUREMENT_PLACEHOLDER_SELECTOR
    })

    const getEditorContentWidth = async (): Promise<number> => {
      const width = await mainWindow.evaluate((selector) => {
        const row = document.querySelector<HTMLElement>(selector)
        if (!row) return null
        const editor = row.children.item(1) as HTMLElement | null
        if (!editor) return null
        return Math.round(editor.getBoundingClientRect().width)
      }, MEASUREMENT_PROMPT_SELECTOR)

      if (width == null) {
        throw new Error('Failed to read prompt editor content width')
      }

      return width
    }

    const initialWidth = await prepareUncappedSidebarBaseline(testHelpers, getEditorContentWidth)

    const dragDistance = 180
    await testHelpers.dragSidebarHandleBy(dragDistance)
    await expect.poll(async () => await getEditorContentWidth()).toBeLessThan(initialWidth)

    const narrowedWidth = await getEditorContentWidth()
    expect(narrowedWidth).toBeLessThan(initialWidth)
    expect(initialWidth - narrowedWidth).toBeGreaterThan(MIN_EXPECTED_WIDTH_DELTA_PX)

    await testHelpers.dragSidebarHandleBy(-dragDistance)
    await expect.poll(async () => await getEditorContentWidth()).toBeGreaterThan(narrowedWidth)

    const expandedWidth = await getEditorContentWidth()
    expect(expandedWidth).toBeGreaterThan(narrowedWidth)
    expect(expandedWidth - narrowedWidth).toBeGreaterThan(MIN_EXPECTED_WIDTH_DELTA_PX)

    await testHelpers.dragSidebarHandleBy(dragDistance)
    await expect.poll(async () => await getEditorContentWidth()).toBeLessThan(expandedWidth)

    const resizedWidth = await getEditorContentWidth()
    expect(resizedWidth).toBeLessThan(expandedWidth)
    expect(expandedWidth - resizedWidth).toBeGreaterThan(MIN_EXPECTED_WIDTH_DELTA_PX)
  })

  test('retains scroll anchor offset after hydration in long wrapped singles', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, librarySetupResult } = await testSetup.setupAndStart({
      library: { scenario: 'long-wrapped-lines' }
    })

    expect(librarySetupResult?.libraryReady).toBe(true)

    await mainWindow.waitForFunction(() => Boolean(window.svelteVirtualWindowTestControls))
    await mainWindow.evaluate(() => {
      window.svelteVirtualWindowTestControls?.pauseMonacoHydration()
    })

    try {
      await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)

      await mainWindow.waitForSelector(HOST_SELECTOR, { state: 'attached' })
      await mainWindow.waitForSelector(`${HOST_SELECTOR} ${MONACO_PLACEHOLDER_SELECTOR}`, {
        state: 'attached'
      })

      const viewportHeight = await mainWindow.evaluate(
        (selector: string) => document.querySelector<HTMLElement>(selector)?.clientHeight ?? 0,
        HOST_SELECTOR
      )

      if (!viewportHeight) {
        throw new Error('Failed to measure virtual window viewport height')
      }

      const anchorData = await scrollToPlaceholderAnchorAtViewportTop(
        mainWindow,
        testHelpers,
        viewportHeight * 3
      )

      const rowsAboveViewportHandle = await mainWindow.evaluateHandle(
        ({ hostSelector, rowSelector, placeholderSelector }) => {
          const host = document.querySelector<HTMLElement>(hostSelector)
          if (!host) return null
          const hostTop = Math.round(host.getBoundingClientRect().top)
          const rows = Array.from(host.querySelectorAll<HTMLElement>(rowSelector))

          const rowsAboveViewport = rows
            .filter((row) => {
              if (!row.querySelector(placeholderSelector)) return false
              const rect = row.getBoundingClientRect()
              return rect.bottom <= hostTop
            })
            .map((row) => ({
              rowId: row.getAttribute('data-testid') ?? '',
              placeholderHeight: Math.round(row.getBoundingClientRect().height)
            }))
            .filter((row) => Boolean(row.rowId))

          const testId = host.getAttribute('data-testid')
          const scrollTop =
            testId && window.svelteVirtualWindowTestControls?.getScrollTop
              ? window.svelteVirtualWindowTestControls.getScrollTop(testId)
              : host.scrollTop
          return {
            scrollTopBefore: Math.round(scrollTop ?? 0),
            rows: rowsAboveViewport
          }
        },
        {
          hostSelector: HOST_SELECTOR,
          rowSelector: PROMPT_ROW_SELECTOR,
          placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
        }
      )

      const rowsAboveViewportData = await rowsAboveViewportHandle.jsonValue()
      await rowsAboveViewportHandle.dispose()

      if (
        !rowsAboveViewportData ||
        typeof rowsAboveViewportData.scrollTopBefore !== 'number' ||
        !Array.isArray(rowsAboveViewportData.rows)
      ) {
        throw new Error('Failed to capture placeholder measurements above viewport')
      }

      expect(rowsAboveViewportData.rows.length).toBeGreaterThan(0)

      await mainWindow.evaluate(() => {
        window.svelteVirtualWindowTestControls?.resumeMonacoHydration()
      })
      await mainWindow.waitForFunction(
        ({ hostSelector, rowSelector, placeholderSelector }) => {
          const host = document.querySelector<HTMLElement>(hostSelector)
          if (!host) return false
          const hostTop = Math.round(host.getBoundingClientRect().top)
          const rows = Array.from(host.querySelectorAll<HTMLElement>(rowSelector))
          return rows.some((row) => {
            if (row.querySelector(placeholderSelector)) return false
            const rect = row.getBoundingClientRect()
            return rect.bottom <= hostTop
          })
        },
        {
          hostSelector: HOST_SELECTOR,
          rowSelector: PROMPT_ROW_SELECTOR,
          placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
        }
      )

      const anchoringVerificationHandle = await mainWindow.evaluateHandle(
        ({ hostSelector, rows, placeholderSelector }) => {
          const host = document.querySelector<HTMLElement>(hostSelector)
          if (!host) return null

          const verifiedRows = rows.map((row: { rowId: string; placeholderHeight: number }) => {
            const selector = `[data-testid="${row.rowId}"]`
            const element = host.querySelector<HTMLElement>(selector)
            if (!element) {
              return { ...row, hydratedHeight: null, isPlaceholder: false }
            }
            const hydratedHeight = Math.round(element.getBoundingClientRect().height)
            const isPlaceholder = Boolean(element.querySelector(placeholderSelector))
            return { ...row, hydratedHeight, isPlaceholder }
          })

          const testId = host.getAttribute('data-testid')
          const scrollTop =
            testId && window.svelteVirtualWindowTestControls?.getScrollTop
              ? window.svelteVirtualWindowTestControls.getScrollTop(testId)
              : host.scrollTop
          return {
            scrollTopAfter: Math.round(scrollTop ?? 0),
            rows: verifiedRows
          }
        },
        {
          hostSelector: HOST_SELECTOR,
          rows: rowsAboveViewportData.rows,
          placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
        }
      )

      const anchoringVerification = await anchoringVerificationHandle.jsonValue()
      await anchoringVerificationHandle.dispose()

      if (
        !anchoringVerification ||
        typeof anchoringVerification.scrollTopAfter !== 'number' ||
        !Array.isArray(anchoringVerification.rows)
      ) {
        throw new Error('Failed to capture anchoring verification data')
      }

      const hydratedRows = anchoringVerification.rows.filter(
        (row: { hydratedHeight: number | null; isPlaceholder: boolean }) =>
          typeof row.hydratedHeight === 'number' && row.isPlaceholder === false
      )

      expect(hydratedRows.length).toBeGreaterThan(0)

      const scrollShift =
        anchoringVerification.scrollTopAfter - rowsAboveViewportData.scrollTopBefore
      const totalMeasuredDelta = hydratedRows.reduce(
        (sum: number, row) => {
          return sum + (row.hydratedHeight! - row.placeholderHeight)
        },
        0
      )

      expect(Math.abs(scrollShift - totalMeasuredDelta)).toBeLessThanOrEqual(2)

      await testHelpers.scrollVirtualWindowTo(HOST_SELECTOR, anchoringVerification.scrollTopAfter)

      const hydratedAnchorHandle = await mainWindow.waitForFunction(
        ({ hostSelector, rowSelector, placeholderSelector }) => {
          const host = document.querySelector<HTMLElement>(hostSelector)
          if (!host) return false
          const hostTop = Math.round(host.getBoundingClientRect().top)
          const rows = Array.from(host.querySelectorAll<HTMLElement>(rowSelector))
          for (const row of rows) {
            if (row.querySelector(placeholderSelector)) {
              continue
            }
            const rect = row.getBoundingClientRect()
            if (rect.top <= hostTop && rect.bottom >= hostTop) {
              return {
                rowId: row.getAttribute('data-testid'),
                offset: Math.round(hostTop - rect.top)
              }
            }
          }
          return false
        },
        {
          hostSelector: HOST_SELECTOR,
          rowSelector: PROMPT_ROW_SELECTOR,
          placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
        }
      )

      const hydratedAnchor = await hydratedAnchorHandle.jsonValue() as Exclude<Awaited<ReturnType<typeof hydratedAnchorHandle.jsonValue>>, false>
      await hydratedAnchorHandle.dispose()

      if (!hydratedAnchor?.rowId || typeof hydratedAnchor.offset !== 'number') {
        throw new Error('Failed to capture hydrated row anchor')
      }

      expect(hydratedAnchor.rowId).toBe(anchorData.rowId)
      expect(hydratedAnchor.offset).toBe(anchorData.offset)
    } finally {
      if (!mainWindow.isClosed()) {
        await mainWindow.evaluate(() => {
          window.svelteVirtualWindowTestControls?.resumeMonacoHydration()
        })
      }
    }
  })
})
