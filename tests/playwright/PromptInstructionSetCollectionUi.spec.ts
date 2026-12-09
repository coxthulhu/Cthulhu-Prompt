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
  createLibraryWithInstructionSetCollections
} from '../fixtures/LibraryFixtures'
import { dragSidebarHandleBy } from '../helpers/PromptCollectionHelpers'
import { runSqlQuery } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/instruction-set-collection-ui'
const INSTRUCTION_SET_COLLECTION_ID = 'instruction-set-ui-collection'
const EMPTY_INSTRUCTION_SET_COLLECTION_ID = 'instruction-set-empty-collection'
const INSTRUCTION_SET_ID = 'instruction-set-ui-existing'
const INSTRUCTION_SET_EDITOR = promptEditorSelector(INSTRUCTION_SET_ID)
const FIND_MATCH = 'instruction-set-collection-find-marker'
/** Reading midline, as a fraction of the viewport height, used for sidebar instruction set creation. */
const INSTRUCTION_SET_CREATION_MIDLINE_RATIO = 0.35
/** Smallest viewport fraction that midline centering leaves above the created instruction set. */
const INSTRUCTION_SET_CREATION_MIDLINE_MINIMUM_TOP_RATIO = 0.1

const createInstructionSetUiLibrary = () =>
  createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
    {
      folderName: 'Instruction Sets',
      displayName: 'Instruction Sets',
      collectionId: INSTRUCTION_SET_COLLECTION_ID,
      instructionSets: [
        {
          id: INSTRUCTION_SET_ID,
          title: 'Existing Instruction Set',
          instructionSetText: Array.from(
            { length: 80 },
            (_, index) => (index === 24 ? FIND_MATCH : `Instruction set line ${index + 1}`)
          ).join('\n')
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Instruction Sets',
          categoryId: 'instruction-set-ui-category',
          instructionSets: [
            {
              id: 'instruction-set-ui-category-instruction-set',
              title: 'Category Instruction Set',
              instructionSetText: `Category ${FIND_MATCH}.`
            }
          ]
        }
      ]
    },
    {
      folderName: 'Empty',
      displayName: 'Empty Instruction Sets',
      collectionId: EMPTY_INSTRUCTION_SET_COLLECTION_ID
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

describe('Instruction set collection UI', () => {
  // Verifies instruction set wording and category ownership through collapse after creation.
  test('creates and focuses an instruction set from an expanded empty category', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createLibraryWithInstructionSetCollections(LIBRARY_PATH, [{
      folderName: 'Instruction Sets',
      displayName: 'Instruction Sets',
      collectionId: INSTRUCTION_SET_COLLECTION_ID,
      categories: [{ categoryName: 'Empty', displayName: 'Empty', instructionSets: [] }]
    }]))
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for a collection with one empty instruction set category. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    /** Instruction-set-specific action rendered under the expanded category. */
    const action = mainWindow.getByTestId('prompt-tree-instruction-set-category-empty-action-Empty')
    /** Category toggle verifies both empty and populated child visibility. */
    const toggle = mainWindow.getByTestId('prompt-tree-instruction-set-category-toggle-button-Empty')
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
    /** Generated instruction set editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Instruction Set"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated instruction set ID used to check editor focus and tree membership. */
    const instructionSetId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(instructionSetId))).toBe(true)
    await expect(action).toHaveCount(0)
    await expect(mainWindow.getByTestId(`prompt-tree-instruction-set-prompt-${instructionSetId}`)).toBeVisible()
    // Instruction set creation holds sidebar selection after Monaco receives focus.
    await expect(mainWindow.getByTestId(`prompt-tree-instruction-set-prompt-${instructionSetId}`)).toHaveAttribute('aria-current', 'true')
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-instruction-set-prompt-${instructionSetId}`)).toHaveCount(0)
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-instruction-set-prompt-${instructionSetId}`)).toBeVisible()
  })

  // Verifies the collection action creates and focuses the first uncategorized instruction set.
  test('creates an instruction set from the empty-collection action', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for the collection with no instruction sets or categories. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Empty Instruction Sets')

    /** Shared action replacing the former two-line empty indicator. */
    const action = mainWindow.getByTestId('prompt-tree-instruction-set-empty-state')
    await expect(action).toHaveText('No instruction sets. Click to add.')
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

    /** Generated collection instruction set editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Instruction Set"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated instruction set identity used to verify focus and tree membership. */
    const instructionSetId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(instructionSetId)))
      .toBe(true)
    await expect(mainWindow.getByTestId(`prompt-tree-instruction-set-prompt-${instructionSetId}`)).toBeVisible()
  })

  test('adds an instruction set to the top of a category from the prompt tree', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')

    await electronApp.evaluate(({ BrowserWindow }) => {
      /** Active window enlarged enough to center a short instruction set row on the midline without clamping. */
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) throw new Error('Missing main window')
      window.setSize(window.getBounds().width, 1000)
    })
    await expect
      .poll(async () => await mainWindow.evaluate(() => window.innerHeight))
      .toBeGreaterThan(900)

    /** Instruction-set-category action that creates content at its first boundary. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-instruction-set-category-add-to-top-button-CategoryInstructionSets"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
      .hover()
    await categoryAddToTopButton.click()

    /** Newly created instruction set editor identified by its fallback-title placeholder. */
    const createdEditor = mainWindow
      .locator('[data-testid^="prompt-editor-"]')
      .filter({ has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Instruction Set"]`) })
    await expect(createdEditor).toHaveCount(1)
    /** Stable generated instruction set ID used for navigation and order assertions. */
    const createdInstructionSetId = (await createdEditor.getAttribute('data-testid'))!.replace(
      'prompt-editor-',
      ''
    )
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(createdInstructionSetId)))
      .toBe(true)
    await expect
      .poll(async () => {
        return await mainWindow.evaluate(
          ({ hostSelector, targetSelector, midlineRatio, minimumTopRatio }) => {
            /** Main virtual viewport containing the midline-centered instruction set editor. */
            const host = document.querySelector<HTMLElement>(hostSelector)
            /** Newly created instruction set editor targeted by navigation. */
            const target = document.querySelector<HTMLElement>(targetSelector)
            if (!host || !target) return Number.POSITIVE_INFINITY

            /** Viewport and target geometry proving midline centering can fit. */
            const hostRect = host.getBoundingClientRect()
            const targetRect = target.getBoundingClientRect()
            /** Top offset that centers the instruction set on the midline, held at the minimum top ratio. */
            const midlineTopPx = Math.max(
              hostRect.height * midlineRatio - targetRect.height / 2,
              hostRect.height * minimumTopRatio
            )
            /** Symmetric space remaining around the complete instruction set row. */
            const symmetricTopPx = (hostRect.height - targetRect.height) / 2
            if (symmetricTopPx < midlineTopPx) {
              return Number.POSITIVE_INFINITY
            }
            return Math.abs(targetRect.top - hostRect.top - midlineTopPx)
          },
          {
            hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
            targetSelector: promptEditorSelector(createdInstructionSetId),
            midlineRatio: INSTRUCTION_SET_CREATION_MIDLINE_RATIO,
            minimumTopRatio: INSTRUCTION_SET_CREATION_MIDLINE_MINIMUM_TOP_RATIO
          }
        )
      })
      .toBeLessThanOrEqual(2)

    /** Category instruction set IDs in current tree order after adding at its top boundary. */
    const categoryInstructionSetOrder = await mainWindow
      .locator(
        `[data-testid="prompt-tree-instruction-set-prompt-${createdInstructionSetId}"], [data-testid="prompt-tree-instruction-set-prompt-instruction-set-ui-category-instruction-set"]`
      )
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')))
    expect(categoryInstructionSetOrder).toEqual([
      `prompt-tree-instruction-set-prompt-${createdInstructionSetId}`,
      'prompt-tree-instruction-set-prompt-instruction-set-ui-category-instruction-set'
    ])
  })

  test('shows instruction set parameters and inserts Prompt Text at the default position', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await waitForMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)

    /** Category hover action whose label must reflect instruction-set-collection content. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-instruction-set-category-add-to-top-button-CategoryInstructionSets"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
      .hover()
    await expect(categoryAddToTopButton).toHaveAttribute(
      'aria-label',
      'Add Instruction Set to top of category Category Instruction Sets'
    )
    await expect(categoryAddToTopButton.locator('svg')).toHaveClass(/lucide-plus/)

    const toolbar = mainWindow.locator(
      `${INSTRUCTION_SET_EDITOR} [data-testid="prompt-instruction-set-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-instruction-set-parameter-prompt-text"]'
    )
    await expect(toolbar).toContainText('Instruction Set Parameters')
    await expect(toolbar).toContainText('0 of 1 configured')
    await expect(toolbar.locator('.lucide-layers')).toHaveCount(1)
    await expect(promptTextButton).toHaveText('Prompt Text')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'false')
    await expect(promptTextButton.locator('.lucide-plus')).toHaveCount(1)

    const titleBox = await mainWindow
      .locator(`${INSTRUCTION_SET_EDITOR} [data-testid="prompt-title"]`)
      .boundingBox()
    const parametersHeadingBox = await toolbar
      .locator('.editor-subtitle-bar-heading-copy')
      .boundingBox()
    expect(titleBox).not.toBeNull()
    expect(parametersHeadingBox).not.toBeNull()
    expect(Math.abs(titleBox!.x - parametersHeadingBox!.x)).toBeLessThanOrEqual(1)

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR))
      .toMatch(/^\[\[PROMPT_TEXT\]\]Instruction set line 1/)
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'true')
    await expect(promptTextButton).toHaveAttribute('data-has-pressed-hover-icon', 'false')
    await expect(promptTextButton.locator('.lucide-check')).toHaveCount(1)
    await promptTextButton.hover()
    await expect(promptTextButton.locator('.lucide-check')).toBeVisible()
    await expect(promptTextButton.locator('.lucide-trash-2')).toHaveCount(0)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, INSTRUCTION_SET_EDITOR)).toBe(true)
  })

  test('inserts at a Monaco cursor and detects only the exact Prompt Text token', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/instruction-set-parameter-case'
    const instructionSetId = 'instruction-set-parameter-case'
    const editorSelector = promptEditorSelector(instructionSetId)
    testSetup.setLibraryFixtures(
      createLibraryWithInstructionSetCollections(libraryPath, [
        {
          folderName: 'Case',
          displayName: 'Case Instruction Sets',
          collectionId: 'instruction-set-parameter-case-collection',
          instructionSets: [
            {
              id: instructionSetId,
              title: 'Case-sensitive Instruction Set',
              instructionSetText: 'Case [[prompt_text]] value'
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
    await testHelpers.navigateToPromptCollections('Case Instruction Sets')
    await waitForMonacoEditor(mainWindow, editorSelector)

    const toolbar = mainWindow.locator(
      `${editorSelector} [data-testid="prompt-instruction-set-parameters-toolbar"]`
    )
    await expect(toolbar).toContainText('0 of 1 configured')
    await setEditorSelections(mainWindow, editorSelector, [
      { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }
    ])

    await toolbar.locator('[data-testid="prompt-instruction-set-parameter-prompt-text"]').click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, editorSelector))
      .toBe('Case [[PROMPT_TEXT]][[prompt_text]] value')
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, editorSelector)).toBe(true)
  })

  test('replaces the Monaco selection and does not add another configured token', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await waitForMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)

    const toolbar = mainWindow.locator(
      `${INSTRUCTION_SET_EDITOR} [data-testid="prompt-instruction-set-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-instruction-set-parameter-prompt-text"]'
    )
    await setEditorSelections(mainWindow, INSTRUCTION_SET_EDITOR, [
      {
        startLineNumber: 2,
        startColumn: 17,
        endLineNumber: 2,
        endColumn: 21
      }
    ])

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR))
      .toContain('Instruction set [[PROMPT_TEXT]] 2')
    await focusMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)
    await mainWindow.keyboard.type(' [[PROMPT_TEXT]]')
    await expect(toolbar).toContainText('1 of 1 configured')

    await expect
      .poll(async () => {
        const text = await getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR)
        return text.match(/\[\[PROMPT_TEXT\]\]/g)?.length ?? 0
      })
      .toBe(2)
    const textWithTwoTokens = await getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR)
    await promptTextButton.click()
    await expect
      .poll(() => getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR))
      .toBe(textWithTwoTokens)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, INSTRUCTION_SET_EDITOR)).toBe(true)
  })

  test('does not insert Prompt Text when Monaco has multiple cursors', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await waitForMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)

    await setEditorSelections(mainWindow, INSTRUCTION_SET_EDITOR, [
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
      { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 1 }
    ])
    const initialText = await getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR)
    await mainWindow
      .locator(
        `${INSTRUCTION_SET_EDITOR} [data-testid="prompt-instruction-set-parameter-prompt-text"]`
      )
      .click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, INSTRUCTION_SET_EDITOR))
      .toBe(initialText)
    await expect
      .poll(() =>
        mainWindow
          .locator(`${INSTRUCTION_SET_EDITOR} [data-testid="prompt-instruction-set-parameters-toolbar"]`)
          .textContent()
      )
      .toContain('0 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, INSTRUCTION_SET_EDITOR)).toBe(true)
  })

  test('creates, edits, copies, and deletes an instruction set', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await stubClipboard(mainWindow)

    // Each category's initial divider reuses this button test ID, and the 1440x900 window also renders Category Instruction Sets' one.
    await mainWindow
      .locator(
        `[data-testid="prompt-collection-divider-${INSTRUCTION_SET_COLLECTION_ID}-initial"] [data-testid="prompt-divider-add-initial"]`
      )
      .click()
    const editors = mainWindow.locator('[data-testid^="prompt-editor-"]')
    await expect(editors).toHaveCount(2)
    const newEditor = editors.filter({ has: mainWindow.locator('[placeholder="New Instruction Set..."]') })
    await expect(newEditor).toHaveCount(1)
    const newEditorTestId = await newEditor.getAttribute('data-testid')
    const newInstructionSetId = newEditorTestId?.replace('prompt-editor-', '')
    expect(newInstructionSetId).toBeTruthy()
    const createdEditor = mainWindow.locator(promptEditorSelector(newInstructionSetId!))

    const titleInput = createdEditor.locator('[data-testid="prompt-title"]')
    await titleInput.fill('UI Instruction Set')
    await focusMonacoEditor(mainWindow, promptEditorSelector(newInstructionSetId!))
    await mainWindow.keyboard.type('Use {{selection}}.', { delay: 20 })
    await expect
      .poll(() => getMonacoEditorText(mainWindow, promptEditorSelector(newInstructionSetId!)))
      .toContain('Use {{selection}}.')
    await expect(
      createdEditor.locator('[data-testid="prompt-title-status-indicator"]')
    ).toHaveAttribute('data-edited', 'true')

    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', newInstructionSetId!).then(Boolean)).toBe(true)
    await expect.poll(async () => (await readRecord(electronApp, 'promptInstructionSet', newInstructionSetId!))?.instructionSetText).toContain('Use {{selection}}.')

    await createdEditor.getByRole('button', { name: 'Copy Instruction Set', exact: true }).click()
    await expect
      .poll(() => mainWindow.evaluate(() => window.navigator.clipboard.readText()))
      .toBe('Use {{selection}}.')

    await createdEditor.locator('[data-testid="prompt-delete-more-options-button"]').click()
    await mainWindow.getByTestId('prompt-delete-menu-item').click()
    await expect(mainWindow.getByText('Delete Instruction Set', { exact: true })).toBeVisible()
    await mainWindow.locator('[data-testid="prompt-confirm-delete-button"]').click()
    await expect(mainWindow.locator(promptEditorSelector(newInstructionSetId!))).toHaveCount(0)
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', newInstructionSetId!).then(Boolean)).toBe(false)
  })

  test('wraps instruction set actions only below 480 pixels', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')

    const titleRow = mainWindow.locator(`${INSTRUCTION_SET_EDITOR} .prompt-editor-title-row`)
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

  test('finds instruction set text and restores its persisted Monaco scroll state', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await waitForMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)

    await focusMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)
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

    await setEditorScrollTop(mainWindow, INSTRUCTION_SET_EDITOR, 240)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, INSTRUCTION_SET_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
    await testHelpers.navigateToPromptCollections('Empty Instruction Sets')
    await expect(mainWindow.locator(INSTRUCTION_SET_EDITOR)).toHaveCount(0)
    await expect(mainWindow.locator('[data-testid="sidebar-prompt-status-accordion"]')).toHaveCount(
      1
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-instruction-set-empty-state"]')).toHaveText(
      'No instruction sets. Click to add.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-instruction-set-empty-state"]')).toHaveCSS(
      'font-size',
      '14px'
    )
    await expect(mainWindow.locator('[data-testid="prompt-collection-virtual-window"]')).toContainText(
      'No instruction sets in this collection.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-divider-add-initial"]')).toHaveText(
      'Add Instruction Set'
    )
    await expect
      .poll(async () => {
        /** Closed collection snapshot retains its editor location in the machine scope. */
        const result = await runSqlQuery(electronApp, "SELECT data_json FROM library_state WHERE state_type = 'tab-session-machine'")
        return result.rows?.some((row) => Object.values(JSON.parse(String(row.data_json)).lastClosedCollections).some((view: any) => view.editorViewStates[INSTRUCTION_SET_ID])) ? INSTRUCTION_SET_ID : null
      })
      .toBe(INSTRUCTION_SET_ID)

    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await waitForMonacoEditor(mainWindow, INSTRUCTION_SET_EDITOR)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, INSTRUCTION_SET_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
  })

  test('lists both collection kinds with their kind icons in the project selector and quick picks', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/instruction-set-cross-kind-drag'
    const promptCollectionId = 'cross-kind-prompts'
    const instructionSetCollectionId = 'cross-kind-instruction-sets'
    const filesystem = {
      ...createLibraryWithCollections(libraryPath, [
        {
          folderName: 'Prompts',
          displayName: 'Prompts',
          promptCollectionId,
          prompts: [{ id: 'cross-kind-prompt', title: 'Prompt', promptText: 'Prompt text.' }]
        }
      ]),
      ...createLibraryWithInstructionSetCollections(libraryPath, [
        {
          folderName: 'Instruction Sets',
          displayName: 'Instruction Sets',
          collectionId: instructionSetCollectionId,
          instructionSets: [
            { id: 'cross-kind-instruction-set', title: 'Instruction Set', instructionSetText: 'Instruction set text.' }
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
    await expect(mainWindow.getByTestId(`new-tab-collection-${instructionSetCollectionId}`).locator('svg').first()).toHaveClass(/lucide-layers/)
    await mainWindow.getByTestId(`new-tab-collection-${instructionSetCollectionId}`).click()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Instruction Sets')
  })
})
