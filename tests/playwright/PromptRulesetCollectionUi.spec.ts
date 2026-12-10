import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import type { Page } from 'playwright'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { stubClipboard } from '../helpers/ClipboardHelpers'
import {
  focusMonacoEditor,
  getMonacoEditorText,
  isMonacoEditorFocused,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'
import {
  PROMPT_COLLECTION_HOST_SELECTOR,
  PROMPT_TITLE_SELECTOR,
  promptEditorSelector,
  showAllCollectionsSelector
} from '../helpers/PromptCollectionSelectors'
import {
  createLibraryWithCollections,
  createLibraryWithRulesetCollections
} from '../fixtures/LibraryFixtures'
import { dragSidebarHandleBy } from '../helpers/PromptCollectionHelpers'
import { runSqlQuery } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/ruleset-collection-ui'
const RULESET_COLLECTION_ID = 'ruleset-ui-collection'
const EMPTY_RULESET_COLLECTION_ID = 'ruleset-empty-collection'
const RULESET_ID = 'ruleset-ui-existing'
const RULESET_EDITOR = promptEditorSelector(RULESET_ID)
const FIND_MATCH = 'ruleset-collection-find-marker'
/** Reading midline, as a fraction of the viewport height, used for sidebar ruleset creation. */
const RULESET_CREATION_MIDLINE_RATIO = 0.35
/** Smallest viewport fraction that midline centering leaves above the created ruleset. */
const RULESET_CREATION_MIDLINE_MINIMUM_TOP_RATIO = 0.1

const createRulesetUiLibrary = () =>
  createLibraryWithRulesetCollections(LIBRARY_PATH, [
    {
      folderName: 'Rulesets',
      displayName: 'Rulesets',
      collectionId: RULESET_COLLECTION_ID,
      rulesets: [
        {
          id: RULESET_ID,
          title: 'Existing Ruleset',
          rulesetText: Array.from(
            { length: 80 },
            (_, index) => (index === 24 ? FIND_MATCH : `Ruleset line ${index + 1}`)
          ).join('\n')
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Rulesets',
          categoryId: 'ruleset-ui-category',
          rulesets: [
            {
              id: 'ruleset-ui-category-ruleset',
              title: 'Category Ruleset',
              rulesetText: `Category ${FIND_MATCH}.`
            }
          ]
        }
      ]
    },
    {
      folderName: 'Empty',
      displayName: 'Empty Rulesets',
      collectionId: EMPTY_RULESET_COLLECTION_ID
    }
  ])

const getEditorScrollTop = async (page: Page, editorSelector: string): Promise<number | null> =>
  await page.evaluate((selector) => {
    const monacoNode = document.querySelector(`${selector} .monaco-editor`)
    const registry = window.__cthulhuMonacoEditors
    const entry = registry?.find(
      (item) => item.container === monacoNode || item.container?.contains(monacoNode)
    )
    return entry ? Math.round(entry.editor.getScrollTop()) : null
  }, editorSelector)

const setEditorScrollTop = async (
  page: Page,
  editorSelector: string,
  scrollTop: number
): Promise<void> => {
  await page.evaluate(
    ({ selector, nextScrollTop }) => {
      const monacoNode = document.querySelector(`${selector} .monaco-editor`)
      const registry = window.__cthulhuMonacoEditors
      const entry = registry?.find(
        (item) => item.container === monacoNode || item.container?.contains(monacoNode)
      )
      entry?.editor.setScrollTop(nextScrollTop)
    },
    { selector: editorSelector, nextScrollTop: scrollTop }
  )
}

type MonacoSelection = {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
}

const setEditorSelections = async (
  page: Page,
  editorSelector: string,
  selections: MonacoSelection[]
): Promise<void> => {
  await page.evaluate(
    ({ selector, nextSelections }) => {
      const monacoNode = document.querySelector(`${selector} .monaco-editor`)
      const entry = window.__cthulhuMonacoEditors?.find(
        (item) => item.container === monacoNode || item.container?.contains(monacoNode)
      )
      entry?.editor.setSelections(
        nextSelections.map((selection) => ({
          selectionStartLineNumber: selection.startLineNumber,
          selectionStartColumn: selection.startColumn,
          positionLineNumber: selection.endLineNumber,
          positionColumn: selection.endColumn
        }))
      )
    },
    { selector: editorSelector, nextSelections: selections }
  )
}

describe('Ruleset collection UI', () => {
  // Verifies ruleset wording and category ownership through collapse after creation.
  test('creates and focuses a ruleset from an expanded empty category', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createLibraryWithRulesetCollections(LIBRARY_PATH, [{
      folderName: 'Rulesets',
      displayName: 'Rulesets',
      collectionId: RULESET_COLLECTION_ID,
      categories: [{ categoryName: 'Empty', displayName: 'Empty', rulesets: [] }]
    }]))
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for a collection with one empty ruleset category. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    /** Ruleset-specific action rendered under the expanded category. */
    const action = mainWindow.getByTestId('prompt-tree-ruleset-category-empty-action-Empty')
    /** Category toggle verifies both empty and populated child visibility. */
    const toggle = mainWindow.getByTestId('prompt-tree-ruleset-category-toggle-button-Empty')
    await expect(action).toHaveText('Category is empty. Click to add.')
    await expect(action).toHaveCSS('font-size', '14px')
    await dragSidebarHandleBy(mainWindow, -100)
    /** The shorter label fits the narrow sidebar while retaining ellipsis styling. */
    const label = action.locator('.cthulhuUiInlineTextButtonLabel')
    await expect(label).toHaveCSS('text-overflow', 'ellipsis')
    await expect(label).toHaveCSS('white-space', 'nowrap')
    await expect(label).toHaveCSS('overflow-x', 'hidden')
    await expect.poll(() => label.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    /** Narrow-sidebar geometry checks the centered 24px row. */
    const layout = await action.evaluate((button) => {
      /** Button and row bounds distinguish line-box alignment from font ink placement. */
      const buttonRect = button.getBoundingClientRect()
      /** Label line box must remain centered inside the full-height button. */
      const labelRect = button.querySelector('.cthulhuUiInlineTextButtonLabel')!.getBoundingClientRect()
      /** Shared compact row that must retain its indentation and narrow-sidebar height. */
      const row = button.closest('.sidebarPromptTreeInlineActionRow')!
      /** Shared row bounds used for alignment and overflow assertions. */
      const rowRect = row.getBoundingClientRect()
      return {
        rowHeight: rowRect.height,
        buttonHeight: buttonRect.height,
        centerOffset: Math.abs(buttonRect.top + buttonRect.height / 2 - rowRect.top - rowRect.height / 2),
        labelCenterOffset: Math.abs(labelRect.top + labelRect.height / 2 - rowRect.top - rowRect.height / 2),
        indentGuideCount: row.querySelectorAll('[data-indent-guide-line]').length,
        rightOverflow: buttonRect.right - rowRect.right
      }
    })
    expect(Math.abs(layout.rowHeight - 24)).toBeLessThanOrEqual(1)
    expect(Math.abs(layout.buttonHeight - 22)).toBeLessThanOrEqual(1)
    expect(layout.centerOffset).toBeLessThanOrEqual(1)
    expect(layout.labelCenterOffset).toBeLessThanOrEqual(1)
    expect(layout.indentGuideCount).toBe(1)
    expect(layout.rightOverflow).toBeLessThanOrEqual(1)

    await toggle.click()
    await expect(action).toHaveCount(0)
    await toggle.click()
    await action.click()
    /** Generated ruleset editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Ruleset"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated ruleset ID used to check editor focus and tree membership. */
    const rulesetId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(rulesetId))).toBe(true)
    await expect(action).toHaveCount(0)
    await expect(mainWindow.getByTestId(`prompt-tree-ruleset-prompt-${rulesetId}`)).toBeVisible()
    // Ruleset creation holds sidebar selection after Monaco receives focus.
    await expect(mainWindow.getByTestId(`prompt-tree-ruleset-prompt-${rulesetId}`)).toHaveAttribute('aria-current', 'true')
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-ruleset-prompt-${rulesetId}`)).toHaveCount(0)
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-ruleset-prompt-${rulesetId}`)).toBeVisible()
  })

  // Verifies the collection action creates and focuses the first uncategorized ruleset.
  test('creates a ruleset from the empty-collection action', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for the collection with no rulesets or categories. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Empty Rulesets')

    /** Shared action replacing the former two-line empty indicator. */
    const action = mainWindow.getByTestId('prompt-tree-ruleset-empty-state')
    await expect(action).toHaveText('No rulesets. Click to add.')
    await expect(action).toHaveCSS('font-size', '14px')
    /** Collection action geometry proving compact height, left alignment, and zero indentation. */
    const layout = await action.evaluate((button) => {
      /** Shared row containing the left-aligned inline button. */
      const row = button.closest('.sidebarPromptTreeInlineActionRow')!
      /** Button bounds used to compare its left edge with the row. */
      const buttonRect = button.getBoundingClientRect()
      /** Full compact-row bounds. */
      const rowRect = row.getBoundingClientRect()
      return {
        rowHeight: rowRect.height,
        leftInset: buttonRect.left - rowRect.left,
        indentGuideCount: row.querySelectorAll('[data-indent-guide-line]').length
      }
    })
    expect(Math.abs(layout.rowHeight - 24)).toBeLessThanOrEqual(1)
    expect(Math.abs(layout.leftInset - 12)).toBeLessThanOrEqual(1)
    expect(layout.indentGuideCount).toBe(0)
    await action.click()

    /** Generated collection ruleset editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Ruleset"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated ruleset identity used to verify focus and tree membership. */
    const rulesetId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(rulesetId)))
      .toBe(true)
    await expect(mainWindow.getByTestId(`prompt-tree-ruleset-prompt-${rulesetId}`)).toBeVisible()
  })

  test('adds a ruleset to the top of a category from the prompt tree', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')

    await electronApp.evaluate(({ BrowserWindow }) => {
      /** Active window enlarged enough to center a short ruleset row on the midline without clamping. */
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) throw new Error('Missing main window')
      window.setSize(window.getBounds().width, 1000)
    })
    await expect
      .poll(async () => await mainWindow.evaluate(() => window.innerHeight))
      .toBeGreaterThan(900)

    /** Ruleset-category action that creates content at its first boundary. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-ruleset-category-add-to-top-button-CategoryRulesets"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
      .hover()
    await categoryAddToTopButton.click()

    /** Newly created ruleset editor identified by its fallback-title placeholder. */
    const createdEditor = mainWindow
      .locator('[data-testid^="prompt-editor-"]')
      .filter({ has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Ruleset"]`) })
    await expect(createdEditor).toHaveCount(1)
    /** Stable generated ruleset ID used for navigation and order assertions. */
    const createdRulesetId = (await createdEditor.getAttribute('data-testid'))!.replace(
      'prompt-editor-',
      ''
    )
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(createdRulesetId)))
      .toBe(true)
    await expect
      .poll(async () => {
        return await mainWindow.evaluate(
          ({ hostSelector, targetSelector, midlineRatio, minimumTopRatio }) => {
            /** Main virtual viewport containing the midline-centered ruleset editor. */
            const host = document.querySelector<HTMLElement>(hostSelector)
            /** Newly created ruleset editor targeted by navigation. */
            const target = document.querySelector<HTMLElement>(targetSelector)
            if (!host || !target) return Number.POSITIVE_INFINITY

            /** Viewport and target geometry proving midline centering can fit. */
            const hostRect = host.getBoundingClientRect()
            const targetRect = target.getBoundingClientRect()
            /** Top offset that centers the ruleset on the midline, held at the minimum top ratio. */
            const midlineTopPx = Math.max(
              hostRect.height * midlineRatio - targetRect.height / 2,
              hostRect.height * minimumTopRatio
            )
            /** Symmetric space remaining around the complete ruleset row. */
            const symmetricTopPx = (hostRect.height - targetRect.height) / 2
            if (symmetricTopPx < midlineTopPx) {
              return Number.POSITIVE_INFINITY
            }
            return Math.abs(targetRect.top - hostRect.top - midlineTopPx)
          },
          {
            hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
            targetSelector: promptEditorSelector(createdRulesetId),
            midlineRatio: RULESET_CREATION_MIDLINE_RATIO,
            minimumTopRatio: RULESET_CREATION_MIDLINE_MINIMUM_TOP_RATIO
          }
        )
      })
      .toBeLessThanOrEqual(2)

    /** Category ruleset IDs in current tree order after adding at its top boundary. */
    const categoryRulesetOrder = await mainWindow
      .locator(
        `[data-testid="prompt-tree-ruleset-prompt-${createdRulesetId}"], [data-testid="prompt-tree-ruleset-prompt-ruleset-ui-category-ruleset"]`
      )
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')))
    expect(categoryRulesetOrder).toEqual([
      `prompt-tree-ruleset-prompt-${createdRulesetId}`,
      'prompt-tree-ruleset-prompt-ruleset-ui-category-ruleset'
    ])
  })

  test('shows ruleset parameters and inserts Prompt Text at the default position', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    await waitForMonacoEditor(mainWindow, RULESET_EDITOR)

    /** Category hover action whose label must reflect ruleset-collection content. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-ruleset-category-add-to-top-button-CategoryRulesets"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
      .hover()
    await expect(categoryAddToTopButton).toHaveAttribute(
      'aria-label',
      'Add Ruleset to top of category Category Rulesets'
    )
    await expect(categoryAddToTopButton.locator('svg')).toHaveClass(/lucide-plus/)

    const toolbar = mainWindow.locator(
      `${RULESET_EDITOR} [data-testid="prompt-ruleset-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-ruleset-parameter-prompt-text"]'
    )
    await expect(toolbar).toContainText('Ruleset Parameters')
    await expect(toolbar).toContainText('0 of 1 configured')
    await expect(toolbar.locator('.lucide-layers')).toHaveCount(1)
    await expect(promptTextButton).toHaveText('Prompt Text')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'false')
    await expect(promptTextButton.locator('.lucide-plus')).toHaveCount(1)

    const titleBox = await mainWindow
      .locator(`${RULESET_EDITOR} [data-testid="prompt-title"]`)
      .boundingBox()
    const parametersHeadingBox = await toolbar
      .locator('.editor-subtitle-bar-heading-copy')
      .boundingBox()
    expect(titleBox).not.toBeNull()
    expect(parametersHeadingBox).not.toBeNull()
    expect(Math.abs(titleBox!.x - parametersHeadingBox!.x)).toBeLessThanOrEqual(1)

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, RULESET_EDITOR))
      .toMatch(/^\[\[PROMPT_TEXT\]\]Ruleset line 1/)
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'true')
    await expect(promptTextButton).toHaveAttribute('data-has-pressed-hover-icon', 'false')
    await expect(promptTextButton.locator('.lucide-check')).toHaveCount(1)
    await promptTextButton.hover()
    await expect(promptTextButton.locator('.lucide-check')).toBeVisible()
    await expect(promptTextButton.locator('.lucide-trash-2')).toHaveCount(0)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, RULESET_EDITOR)).toBe(true)
  })

  test('inserts at a Monaco cursor and detects only the exact Prompt Text token', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/ruleset-parameter-case'
    const rulesetId = 'ruleset-parameter-case'
    const editorSelector = promptEditorSelector(rulesetId)
    testSetup.setLibraryFixtures(
      createLibraryWithRulesetCollections(libraryPath, [
        {
          folderName: 'Case',
          displayName: 'Case Rulesets',
          collectionId: 'ruleset-parameter-case-collection',
          rulesets: [
            {
              id: rulesetId,
              title: 'Case-sensitive Ruleset',
              rulesetText: 'Case [[prompt_text]] value'
            }
          ]
        }
      ])
    )
    testSetup.selectLibraryFixture(libraryPath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Case Rulesets')
    await waitForMonacoEditor(mainWindow, editorSelector)

    const toolbar = mainWindow.locator(
      `${editorSelector} [data-testid="prompt-ruleset-parameters-toolbar"]`
    )
    await expect(toolbar).toContainText('0 of 1 configured')
    await setEditorSelections(mainWindow, editorSelector, [
      { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }
    ])

    await toolbar.locator('[data-testid="prompt-ruleset-parameter-prompt-text"]').click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, editorSelector))
      .toBe('Case [[PROMPT_TEXT]][[prompt_text]] value')
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, editorSelector)).toBe(true)
  })

  test('replaces the Monaco selection and does not add another configured token', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    await waitForMonacoEditor(mainWindow, RULESET_EDITOR)

    const toolbar = mainWindow.locator(
      `${RULESET_EDITOR} [data-testid="prompt-ruleset-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-ruleset-parameter-prompt-text"]'
    )
    await setEditorSelections(mainWindow, RULESET_EDITOR, [
      {
        startLineNumber: 2,
        startColumn: 9,
        endLineNumber: 2,
        endColumn: 13
      }
    ])

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, RULESET_EDITOR))
      .toContain('Ruleset [[PROMPT_TEXT]] 2')
    await focusMonacoEditor(mainWindow, RULESET_EDITOR)
    await mainWindow.keyboard.type(' [[PROMPT_TEXT]]')
    await expect(toolbar).toContainText('1 of 1 configured')

    await expect
      .poll(async () => {
        const text = await getMonacoEditorText(mainWindow, RULESET_EDITOR)
        return text.match(/\[\[PROMPT_TEXT\]\]/g)?.length ?? 0
      })
      .toBe(2)
    const textWithTwoTokens = await getMonacoEditorText(mainWindow, RULESET_EDITOR)
    await promptTextButton.click()
    await expect
      .poll(() => getMonacoEditorText(mainWindow, RULESET_EDITOR))
      .toBe(textWithTwoTokens)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, RULESET_EDITOR)).toBe(true)
  })

  test('does not insert Prompt Text when Monaco has multiple cursors', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    await waitForMonacoEditor(mainWindow, RULESET_EDITOR)

    await setEditorSelections(mainWindow, RULESET_EDITOR, [
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
      { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 1 }
    ])
    const initialText = await getMonacoEditorText(mainWindow, RULESET_EDITOR)
    await mainWindow
      .locator(
        `${RULESET_EDITOR} [data-testid="prompt-ruleset-parameter-prompt-text"]`
      )
      .click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, RULESET_EDITOR))
      .toBe(initialText)
    await expect
      .poll(() =>
        mainWindow
          .locator(`${RULESET_EDITOR} [data-testid="prompt-ruleset-parameters-toolbar"]`)
          .textContent()
      )
      .toContain('0 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, RULESET_EDITOR)).toBe(true)
  })

  test('creates, edits, copies, and deletes a ruleset', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    await stubClipboard(mainWindow)

    // Each category's initial divider reuses this button test ID, and the 1440x900 window also renders Category Rulesets' one.
    await mainWindow
      .locator(
        `[data-testid="prompt-collection-divider-${RULESET_COLLECTION_ID}-initial"] [data-testid="prompt-divider-add-initial"]`
      )
      .click()
    const editors = mainWindow.locator('[data-testid^="prompt-editor-"]')
    await expect(editors).toHaveCount(2)
    const newEditor = editors.filter({ has: mainWindow.locator('[placeholder="New Ruleset..."]') })
    await expect(newEditor).toHaveCount(1)
    const newEditorTestId = await newEditor.getAttribute('data-testid')
    const newRulesetId = newEditorTestId?.replace('prompt-editor-', '')
    expect(newRulesetId).toBeTruthy()
    const createdEditor = mainWindow.locator(promptEditorSelector(newRulesetId!))

    const titleInput = createdEditor.locator('[data-testid="prompt-title"]')
    await titleInput.fill('UI Ruleset')
    await focusMonacoEditor(mainWindow, promptEditorSelector(newRulesetId!))
    await mainWindow.keyboard.type('Use {{selection}}.', { delay: 20 })
    await expect
      .poll(() => getMonacoEditorText(mainWindow, promptEditorSelector(newRulesetId!)))
      .toContain('Use {{selection}}.')
    await expect(
      createdEditor.locator('[data-testid="prompt-title-status-indicator"]')
    ).toHaveAttribute('data-edited', 'true')

    await expect.poll(() => readRecord(electronApp, 'promptRuleset', newRulesetId!).then(Boolean)).toBe(true)
    await expect.poll(async () => (await readRecord(electronApp, 'promptRuleset', newRulesetId!))?.rulesetText).toContain('Use {{selection}}.')

    await createdEditor.getByRole('button', { name: 'Copy Ruleset', exact: true }).click()
    await expect
      .poll(() => mainWindow.evaluate(() => window.navigator.clipboard.readText()))
      .toBe('Use {{selection}}.')

    await createdEditor.locator('[data-testid="prompt-delete-more-options-button"]').click()
    await mainWindow.getByTestId('prompt-delete-menu-item').click()
    await expect(mainWindow.getByText('Delete Ruleset', { exact: true })).toBeVisible()
    await mainWindow.locator('[data-testid="prompt-confirm-delete-button"]').click()
    await expect(mainWindow.locator(promptEditorSelector(newRulesetId!))).toHaveCount(0)
    await expect.poll(() => readRecord(electronApp, 'promptRuleset', newRulesetId!).then(Boolean)).toBe(false)
  })

  test('wraps ruleset actions only below 480 pixels', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')

    const titleRow = mainWindow.locator(`${RULESET_EDITOR} .prompt-editor-title-row`)
    // Use the supported minimum window width before narrowing the title row through the sidebar.
    await electronApp.evaluate(({ BrowserWindow }) => {
      // The active application window supplies the existing height to preserve.
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) throw new Error('Missing main window')
      window.setSize(950, window.getBounds().height)
    })
    // Wait for the renderer layout to observe the BrowserWindow resize.
    await expect.poll(async () => await mainWindow.evaluate(() => window.innerWidth)).toBe(950)

    const setTitleRowWidth = async (targetWidthPx: number) => {
      const currentWidthPx = await titleRow.evaluate((row) => row.getBoundingClientRect().width)
      await dragSidebarHandleBy(mainWindow, Math.round(currentWidthPx - targetWidthPx))
      await expect
        .poll(async () =>
          Math.abs(
            targetWidthPx -
              Math.round(await titleRow.evaluate((row) => row.getBoundingClientRect().width))
          )
        )
        .toBeLessThanOrEqual(2)
    }

    await setTitleRowWidth(482)
    await expect(titleRow).toHaveAttribute('data-layout', 'default')
    const defaultActionLayout = await titleRow.evaluate((row) => {
      const rowRect = row.getBoundingClientRect()
      const buttonBarRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-button-bar')!
        .getBoundingClientRect()
      /** Copy-group separator inside the button bar, followed by the delete-section separator. */
      const separators = Array.from(
        row.querySelectorAll<HTMLElement>('.prompt-editor-title-actions-separator')
      )
      const [copySeparatorRect, sectionSeparatorRect] = separators.map((separator) =>
        separator.getBoundingClientRect()
      )
      const copyRect = row.querySelector<HTMLElement>('[data-testid="prompt-copy-button"]')!.getBoundingClientRect()
      const noteRect = row.querySelector<HTMLElement>('[data-testid="attached-note-button"]')!.getBoundingClientRect()
      const deleteRect = row
        .querySelector<HTMLElement>('.prompt-editor-title-delete-section')!
        .getBoundingClientRect()
      return {
        deleteRightInsetPx: Math.round(rowRect.right - deleteRect.right),
        separatorCount: separators.length,
        separatorsVisible: separators.every((separator) => getComputedStyle(separator).display !== 'none'),
        copySeparatorBetweenCopyAndNote:
          copySeparatorRect.left >= copyRect.right && copySeparatorRect.right <= noteRect.left,
        copySeparatorHeightDeltaPx: Math.abs(copySeparatorRect.height - sectionSeparatorRect.height),
        separatorBetweenSections:
          sectionSeparatorRect.left >= buttonBarRect.right && sectionSeparatorRect.right <= deleteRect.left
      }
    })
    expect(defaultActionLayout.deleteRightInsetPx).toBe(12)
    expect(defaultActionLayout.separatorCount).toBe(2)
    expect(defaultActionLayout.separatorsVisible).toBe(true)
    expect(defaultActionLayout.copySeparatorBetweenCopyAndNote).toBe(true)
    expect(defaultActionLayout.copySeparatorHeightDeltaPx).toBeLessThanOrEqual(1)
    expect(defaultActionLayout.separatorBetweenSections).toBe(true)
    await setTitleRowWidth(477)
    await expect(titleRow).toHaveAttribute('data-layout', 'compact')
    await expect(titleRow.locator('.prompt-editor-title-actions-separator').first()).toBeHidden()
    await expect(titleRow.locator('.prompt-editor-title-actions-separator').last()).toBeHidden()
  })

  test('finds ruleset text and restores its persisted Monaco scroll state', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Rulesets')
    await waitForMonacoEditor(mainWindow, RULESET_EDITOR)

    await focusMonacoEditor(mainWindow, RULESET_EDITOR)
    await mainWindow.keyboard.press('Control+F')
    await mainWindow.locator('[data-testid="prompt-find-input"]').fill(FIND_MATCH)
    await mainWindow.locator('[data-testid="prompt-find-input"]').press('Enter')
    await expect(
      mainWindow.locator('[data-testid="prompt-find-widget"] .prompt-find-widget__matches')
    ).toHaveText('1 of 2')
    await mainWindow.locator('[data-testid="prompt-find-input"]').press('Enter')
    await expect(
      mainWindow.locator('[data-testid="prompt-find-widget"] .prompt-find-widget__matches')
    ).toHaveText('2 of 2')
    await mainWindow.locator('[data-testid="prompt-find-close"]').click()

    await setEditorScrollTop(mainWindow, RULESET_EDITOR, 240)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, RULESET_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
    await testHelpers.navigateToPromptCollections('Empty Rulesets')
    await expect(mainWindow.locator(RULESET_EDITOR)).toHaveCount(0)
    await expect(mainWindow.locator('[data-testid="sidebar-prompt-status-accordion"]')).toHaveCount(
      1
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-ruleset-empty-state"]')).toHaveText(
      'No rulesets. Click to add.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-ruleset-empty-state"]')).toHaveCSS(
      'font-size',
      '14px'
    )
    await expect(mainWindow.locator('[data-testid="prompt-collection-virtual-window"]')).toContainText(
      'No rulesets in this collection.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-divider-add-initial"]')).toHaveText(
      'Add Ruleset'
    )
    await expect
      .poll(async () => {
        /** Closed collection snapshot retains its editor location in the machine scope. */
        const result = await runSqlQuery(electronApp, "SELECT data_json FROM library_state WHERE state_type = 'tab-session-machine'")
        return result.rows?.some((row) => Object.values(JSON.parse(String(row.data_json)).lastClosedCollections).some((view: any) => view.editorViewStates[RULESET_ID])) ? RULESET_ID : null
      })
      .toBe(RULESET_ID)

    await testHelpers.navigateToPromptCollections('Rulesets')
    await waitForMonacoEditor(mainWindow, RULESET_EDITOR)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, RULESET_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
  })

  test('lists both collection kinds with their kind icons in the project selector and quick picks', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/ruleset-cross-kind-drag'
    const promptCollectionId = 'cross-kind-prompts'
    const rulesetCollectionId = 'cross-kind-rulesets'
    const filesystem = {
      ...createLibraryWithCollections(libraryPath, [
        {
          folderName: 'Prompts',
          displayName: 'Prompts',
          promptCollectionId,
          prompts: [{ id: 'cross-kind-prompt', title: 'Prompt', promptText: 'Prompt text.' }]
        }
      ]),
      ...createLibraryWithRulesetCollections(libraryPath, [
        {
          folderName: 'Rulesets',
          displayName: 'Rulesets',
          collectionId: rulesetCollectionId,
          rulesets: [
            { id: 'cross-kind-ruleset', title: 'Ruleset', rulesetText: 'Ruleset text.' }
          ]
        }
      ])
    }
    testSetup.setLibraryFixtures(filesystem)
    testSetup.selectLibraryFixture(libraryPath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Prompts')
    await mainWindow.locator(showAllCollectionsSelector).click()
    await expect(mainWindow.getByTestId(`new-tab-collection-${promptCollectionId}`).locator('svg').first()).toHaveClass(/lucide-file-text/)
    await expect(mainWindow.getByTestId(`new-tab-collection-${rulesetCollectionId}`).locator('svg').first()).toHaveClass(/lucide-layers/)
    await mainWindow.getByTestId(`new-tab-collection-${rulesetCollectionId}`).click()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Rulesets')
  })
})
