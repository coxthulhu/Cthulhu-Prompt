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
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'
import { dragSidebarHandleBy } from '../helpers/PromptCollectionHelpers'
import { runSqlQuery } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/workflow-collection-ui'
const WORKFLOW_COLLECTION_ID = 'workflow-ui-collection'
const EMPTY_WORKFLOW_COLLECTION_ID = 'workflow-empty-collection'
const WORKFLOW_ID = 'workflow-ui-existing'
const WORKFLOW_EDITOR = promptEditorSelector(WORKFLOW_ID)
const FIND_MATCH = 'workflow-collection-find-marker'
/** Reading midline, as a fraction of the viewport height, used for sidebar workflow creation. */
const WORKFLOW_CREATION_MIDLINE_RATIO = 0.35
/** Smallest viewport fraction that midline centering leaves above the created workflow. */
const WORKFLOW_CREATION_MIDLINE_MINIMUM_TOP_RATIO = 0.1

const createWorkflowUiLibrary = () =>
  createLibraryWithWorkflowCollections(LIBRARY_PATH, [
    {
      folderName: 'Workflows',
      displayName: 'Workflows',
      collectionId: WORKFLOW_COLLECTION_ID,
      workflows: [
        {
          id: WORKFLOW_ID,
          title: 'Existing Workflow',
          workflowText: Array.from(
            { length: 80 },
            (_, index) => (index === 24 ? FIND_MATCH : `Workflow line ${index + 1}`)
          ).join('\n')
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Workflows',
          categoryId: 'workflow-ui-category',
          workflows: [
            {
              id: 'workflow-ui-category-workflow',
              title: 'Category Workflow',
              workflowText: `Category ${FIND_MATCH}.`
            }
          ]
        }
      ]
    },
    {
      folderName: 'Empty',
      displayName: 'Empty Workflows',
      collectionId: EMPTY_WORKFLOW_COLLECTION_ID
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

describe('Workflow collection UI', () => {
  // Verifies workflow wording and category ownership through collapse after creation.
  test('creates and focuses a workflow from an expanded empty category', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createLibraryWithWorkflowCollections(LIBRARY_PATH, [{
      folderName: 'Workflows',
      displayName: 'Workflows',
      collectionId: WORKFLOW_COLLECTION_ID,
      categories: [{ categoryName: 'Empty', displayName: 'Empty', workflows: [] }]
    }]))
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for a collection with one empty workflow category. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    /** Workflow-specific action rendered under the expanded category. */
    const action = mainWindow.getByTestId('prompt-tree-workflow-category-empty-action-Empty')
    /** Category toggle verifies both empty and populated child visibility. */
    const toggle = mainWindow.getByTestId('prompt-tree-workflow-category-toggle-button-Empty')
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
    /** Generated workflow editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Workflow"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated workflow ID used to check editor focus and tree membership. */
    const workflowId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(workflowId))).toBe(true)
    await expect(action).toHaveCount(0)
    await expect(mainWindow.getByTestId(`prompt-tree-workflow-prompt-${workflowId}`)).toBeVisible()
    // Workflow creation holds sidebar selection after Monaco receives focus.
    await expect(mainWindow.getByTestId(`prompt-tree-workflow-prompt-${workflowId}`)).toHaveAttribute('aria-current', 'true')
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-workflow-prompt-${workflowId}`)).toHaveCount(0)
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-workflow-prompt-${workflowId}`)).toBeVisible()
  })

  // Verifies the collection action creates and focuses the first uncategorized workflow.
  test('creates a workflow from the empty-collection action', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Window and navigation helpers for the collection with no workflows or categories. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Empty Workflows')

    /** Shared action replacing the former two-line empty indicator. */
    const action = mainWindow.getByTestId('prompt-tree-workflow-empty-state')
    await expect(action).toHaveText('No workflows. Click to add.')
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

    /** Generated collection workflow editor selected by its fallback title. */
    const editor = mainWindow.locator('[data-testid^="prompt-editor-"]').filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Workflow"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated workflow identity used to verify focus and tree membership. */
    const workflowId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(workflowId)))
      .toBe(true)
    await expect(mainWindow.getByTestId(`prompt-tree-workflow-prompt-${workflowId}`)).toBeVisible()
  })

  test('adds a workflow to the top of a category from the prompt tree', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')

    await electronApp.evaluate(({ BrowserWindow }) => {
      /** Active window enlarged enough to center a short workflow row on the midline without clamping. */
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) throw new Error('Missing main window')
      window.setSize(window.getBounds().width, 1000)
    })
    await expect
      .poll(async () => await mainWindow.evaluate(() => window.innerHeight))
      .toBeGreaterThan(900)

    /** Workflow-category action that creates content at its first boundary. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-workflow-category-add-to-top-button-CategoryWorkflows"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
      .hover()
    await categoryAddToTopButton.click()

    /** Newly created workflow editor identified by its fallback-title placeholder. */
    const createdEditor = mainWindow
      .locator('[data-testid^="prompt-editor-"]')
      .filter({ has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Workflow"]`) })
    await expect(createdEditor).toHaveCount(1)
    /** Stable generated workflow ID used for navigation and order assertions. */
    const createdWorkflowId = (await createdEditor.getAttribute('data-testid'))!.replace(
      'prompt-editor-',
      ''
    )
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(createdWorkflowId)))
      .toBe(true)
    await expect
      .poll(async () => {
        return await mainWindow.evaluate(
          ({ hostSelector, targetSelector, midlineRatio, minimumTopRatio }) => {
            /** Main virtual viewport containing the midline-centered workflow editor. */
            const host = document.querySelector<HTMLElement>(hostSelector)
            /** Newly created workflow editor targeted by navigation. */
            const target = document.querySelector<HTMLElement>(targetSelector)
            if (!host || !target) return Number.POSITIVE_INFINITY

            /** Viewport and target geometry proving midline centering can fit. */
            const hostRect = host.getBoundingClientRect()
            const targetRect = target.getBoundingClientRect()
            /** Top offset that centers the workflow on the midline, held at the minimum top ratio. */
            const midlineTopPx = Math.max(
              hostRect.height * midlineRatio - targetRect.height / 2,
              hostRect.height * minimumTopRatio
            )
            /** Symmetric space remaining around the complete workflow row. */
            const symmetricTopPx = (hostRect.height - targetRect.height) / 2
            if (symmetricTopPx < midlineTopPx) {
              return Number.POSITIVE_INFINITY
            }
            return Math.abs(targetRect.top - hostRect.top - midlineTopPx)
          },
          {
            hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
            targetSelector: promptEditorSelector(createdWorkflowId),
            midlineRatio: WORKFLOW_CREATION_MIDLINE_RATIO,
            minimumTopRatio: WORKFLOW_CREATION_MIDLINE_MINIMUM_TOP_RATIO
          }
        )
      })
      .toBeLessThanOrEqual(2)

    /** Category workflow IDs in current tree order after adding at its top boundary. */
    const categoryWorkflowOrder = await mainWindow
      .locator(
        `[data-testid="prompt-tree-workflow-prompt-${createdWorkflowId}"], [data-testid="prompt-tree-workflow-prompt-workflow-ui-category-workflow"]`
      )
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')))
    expect(categoryWorkflowOrder).toEqual([
      `prompt-tree-workflow-prompt-${createdWorkflowId}`,
      'prompt-tree-workflow-prompt-workflow-ui-category-workflow'
    ])
  })

  test('shows workflow parameters and inserts Prompt Text at the default position', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    await waitForMonacoEditor(mainWindow, WORKFLOW_EDITOR)

    /** Category hover action whose label must reflect workflow-collection content. */
    const categoryAddToTopButton = mainWindow.locator(
      '[data-testid="prompt-tree-workflow-category-add-to-top-button-CategoryWorkflows"]'
    )
    await mainWindow
      .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
      .hover()
    await expect(categoryAddToTopButton).toHaveAttribute(
      'aria-label',
      'Add Workflow to top of category Category Workflows'
    )
    await expect(categoryAddToTopButton.locator('svg')).toHaveClass(/lucide-plus/)

    const toolbar = mainWindow.locator(
      `${WORKFLOW_EDITOR} [data-testid="prompt-workflow-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-workflow-parameter-prompt-text"]'
    )
    await expect(toolbar).toContainText('Workflow Parameters')
    await expect(toolbar).toContainText('0 of 1 configured')
    await expect(toolbar.locator('.lucide-layers')).toHaveCount(1)
    await expect(promptTextButton).toHaveText('Prompt Text')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'false')
    await expect(promptTextButton.locator('.lucide-plus')).toHaveCount(1)

    const titleBox = await mainWindow
      .locator(`${WORKFLOW_EDITOR} [data-testid="prompt-title"]`)
      .boundingBox()
    const parametersHeadingBox = await toolbar
      .locator('.editor-subtitle-bar-heading-copy')
      .boundingBox()
    expect(titleBox).not.toBeNull()
    expect(parametersHeadingBox).not.toBeNull()
    expect(Math.abs(titleBox!.x - parametersHeadingBox!.x)).toBeLessThanOrEqual(1)

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, WORKFLOW_EDITOR))
      .toMatch(/^\[\[PROMPT_TEXT\]\]Workflow line 1/)
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect(promptTextButton).toHaveAttribute('aria-pressed', 'true')
    await expect(promptTextButton).toHaveAttribute('data-has-pressed-hover-icon', 'false')
    await expect(promptTextButton.locator('.lucide-check')).toHaveCount(1)
    await promptTextButton.hover()
    await expect(promptTextButton.locator('.lucide-check')).toBeVisible()
    await expect(promptTextButton.locator('.lucide-trash-2')).toHaveCount(0)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, WORKFLOW_EDITOR)).toBe(true)
  })

  test('inserts at a Monaco cursor and detects only the exact Prompt Text token', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/workflow-parameter-case'
    const workflowId = 'workflow-parameter-case'
    const editorSelector = promptEditorSelector(workflowId)
    testSetup.setLibraryFixtures(
      createLibraryWithWorkflowCollections(libraryPath, [
        {
          folderName: 'Case',
          displayName: 'Case Workflows',
          collectionId: 'workflow-parameter-case-collection',
          workflows: [
            {
              id: workflowId,
              title: 'Case-sensitive Workflow',
              workflowText: 'Case [[prompt_text]] value'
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
    await testHelpers.navigateToPromptCollections('Case Workflows')
    await waitForMonacoEditor(mainWindow, editorSelector)

    const toolbar = mainWindow.locator(
      `${editorSelector} [data-testid="prompt-workflow-parameters-toolbar"]`
    )
    await expect(toolbar).toContainText('0 of 1 configured')
    await setEditorSelections(mainWindow, editorSelector, [
      { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }
    ])

    await toolbar.locator('[data-testid="prompt-workflow-parameter-prompt-text"]').click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, editorSelector))
      .toBe('Case [[PROMPT_TEXT]][[prompt_text]] value')
    await expect(toolbar).toContainText('1 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, editorSelector)).toBe(true)
  })

  test('replaces the Monaco selection and does not add another configured token', async ({
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    await waitForMonacoEditor(mainWindow, WORKFLOW_EDITOR)

    const toolbar = mainWindow.locator(
      `${WORKFLOW_EDITOR} [data-testid="prompt-workflow-parameters-toolbar"]`
    )
    const promptTextButton = toolbar.locator(
      '[data-testid="prompt-workflow-parameter-prompt-text"]'
    )
    await setEditorSelections(mainWindow, WORKFLOW_EDITOR, [
      {
        startLineNumber: 2,
        startColumn: 10,
        endLineNumber: 2,
        endColumn: 14
      }
    ])

    await promptTextButton.click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, WORKFLOW_EDITOR))
      .toContain('Workflow [[PROMPT_TEXT]] 2')
    await focusMonacoEditor(mainWindow, WORKFLOW_EDITOR)
    await mainWindow.keyboard.type(' [[PROMPT_TEXT]]')
    await expect(toolbar).toContainText('1 of 1 configured')

    await expect
      .poll(async () => {
        const text = await getMonacoEditorText(mainWindow, WORKFLOW_EDITOR)
        return text.match(/\[\[PROMPT_TEXT\]\]/g)?.length ?? 0
      })
      .toBe(2)
    const textWithTwoTokens = await getMonacoEditorText(mainWindow, WORKFLOW_EDITOR)
    await promptTextButton.click()
    await expect
      .poll(() => getMonacoEditorText(mainWindow, WORKFLOW_EDITOR))
      .toBe(textWithTwoTokens)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, WORKFLOW_EDITOR)).toBe(true)
  })

  test('does not insert Prompt Text when Monaco has multiple cursors', async ({ testSetup }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    await waitForMonacoEditor(mainWindow, WORKFLOW_EDITOR)

    await setEditorSelections(mainWindow, WORKFLOW_EDITOR, [
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
      { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 1 }
    ])
    const initialText = await getMonacoEditorText(mainWindow, WORKFLOW_EDITOR)
    await mainWindow
      .locator(
        `${WORKFLOW_EDITOR} [data-testid="prompt-workflow-parameter-prompt-text"]`
      )
      .click()

    await expect
      .poll(() => getMonacoEditorText(mainWindow, WORKFLOW_EDITOR))
      .toBe(initialText)
    await expect
      .poll(() =>
        mainWindow
          .locator(`${WORKFLOW_EDITOR} [data-testid="prompt-workflow-parameters-toolbar"]`)
          .textContent()
      )
      .toContain('0 of 1 configured')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, WORKFLOW_EDITOR)).toBe(true)
  })

  test('creates, edits, copies, and deletes a workflow', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    await stubClipboard(mainWindow)

    // Each category's initial divider reuses this button test ID, and the 1440x900 window also renders Category Workflows' one.
    await mainWindow
      .locator(
        `[data-testid="prompt-collection-divider-${WORKFLOW_COLLECTION_ID}-initial"] [data-testid="prompt-divider-add-initial"]`
      )
      .click()
    const editors = mainWindow.locator('[data-testid^="prompt-editor-"]')
    await expect(editors).toHaveCount(2)
    const newEditor = editors.filter({ has: mainWindow.locator('[placeholder="New Workflow..."]') })
    await expect(newEditor).toHaveCount(1)
    const newEditorTestId = await newEditor.getAttribute('data-testid')
    const newWorkflowId = newEditorTestId?.replace('prompt-editor-', '')
    expect(newWorkflowId).toBeTruthy()
    const createdEditor = mainWindow.locator(promptEditorSelector(newWorkflowId!))

    const titleInput = createdEditor.locator('[data-testid="prompt-title"]')
    await titleInput.fill('UI Workflow')
    await focusMonacoEditor(mainWindow, promptEditorSelector(newWorkflowId!))
    await mainWindow.keyboard.type('Use {{selection}}.', { delay: 20 })
    await expect
      .poll(() => getMonacoEditorText(mainWindow, promptEditorSelector(newWorkflowId!)))
      .toContain('Use {{selection}}.')
    await expect(
      createdEditor.locator('[data-testid="prompt-title-status-indicator"]')
    ).toHaveAttribute('data-edited', 'true')

    await expect.poll(() => readRecord(electronApp, 'promptWorkflow', newWorkflowId!).then(Boolean)).toBe(true)
    await expect.poll(async () => (await readRecord(electronApp, 'promptWorkflow', newWorkflowId!))?.workflowText).toContain('Use {{selection}}.')

    await createdEditor.getByRole('button', { name: 'Copy Workflow', exact: true }).click()
    await expect
      .poll(() => mainWindow.evaluate(() => window.navigator.clipboard.readText()))
      .toBe('Use {{selection}}.')

    await createdEditor.locator('[data-testid="prompt-delete-more-options-button"]').click()
    await mainWindow.getByTestId('prompt-delete-menu-item').click()
    await expect(mainWindow.getByText('Delete Workflow', { exact: true })).toBeVisible()
    await mainWindow.locator('[data-testid="prompt-confirm-delete-button"]').click()
    await expect(mainWindow.locator(promptEditorSelector(newWorkflowId!))).toHaveCount(0)
    await expect.poll(() => readRecord(electronApp, 'promptWorkflow', newWorkflowId!).then(Boolean)).toBe(false)
  })

  test('wraps workflow actions only below 480 pixels', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')

    const titleRow = mainWindow.locator(`${WORKFLOW_EDITOR} .prompt-editor-title-row`)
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

  test('finds workflow text and restores its persisted Monaco scroll state', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowUiLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Workflows')
    await waitForMonacoEditor(mainWindow, WORKFLOW_EDITOR)

    await focusMonacoEditor(mainWindow, WORKFLOW_EDITOR)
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

    await setEditorScrollTop(mainWindow, WORKFLOW_EDITOR, 240)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, WORKFLOW_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
    await testHelpers.navigateToPromptCollections('Empty Workflows')
    await expect(mainWindow.locator(WORKFLOW_EDITOR)).toHaveCount(0)
    await expect(mainWindow.locator('[data-testid="sidebar-prompt-status-accordion"]')).toHaveCount(
      1
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-workflow-empty-state"]')).toHaveText(
      'No workflows. Click to add.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-workflow-empty-state"]')).toHaveCSS(
      'font-size',
      '14px'
    )
    await expect(mainWindow.locator('[data-testid="prompt-collection-virtual-window"]')).toContainText(
      'No workflows in this collection.'
    )
    await expect(mainWindow.locator('[data-testid="prompt-divider-add-initial"]')).toHaveText(
      'Add Workflow'
    )
    await expect
      .poll(async () => {
        /** Closed collection snapshot retains its editor location in the machine scope. */
        const result = await runSqlQuery(electronApp, "SELECT data_json FROM library_state WHERE state_type = 'tab-session-machine'")
        return result.rows?.some((row) => Object.values(JSON.parse(String(row.data_json)).lastClosedCollections).some((view: any) => view.editorViewStates[WORKFLOW_ID])) ? WORKFLOW_ID : null
      })
      .toBe(WORKFLOW_ID)

    await testHelpers.navigateToPromptCollections('Workflows')
    await waitForMonacoEditor(mainWindow, WORKFLOW_EDITOR)
    await expect
      .poll(async () => Math.abs((await getEditorScrollTop(mainWindow, WORKFLOW_EDITOR))! - 240))
      .toBeLessThanOrEqual(2)
  })

  test('lists both collection kinds with their kind icons in the project selector and quick picks', async ({
    testSetup
  }) => {
    const libraryPath = '/libraries/workflow-cross-kind-drag'
    const promptCollectionId = 'cross-kind-prompts'
    const workflowCollectionId = 'cross-kind-workflows'
    const filesystem = {
      ...createLibraryWithCollections(libraryPath, [
        {
          folderName: 'Prompts',
          displayName: 'Prompts',
          promptCollectionId,
          prompts: [{ id: 'cross-kind-prompt', title: 'Prompt', promptText: 'Prompt text.' }]
        }
      ]),
      ...createLibraryWithWorkflowCollections(libraryPath, [
        {
          folderName: 'Workflows',
          displayName: 'Workflows',
          collectionId: workflowCollectionId,
          workflows: [
            { id: 'cross-kind-workflow', title: 'Workflow', workflowText: 'Workflow text.' }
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
    await expect(mainWindow.getByTestId(`new-tab-collection-${workflowCollectionId}`).locator('svg').first()).toHaveClass(/lucide-layers/)
    await mainWindow.getByTestId(`new-tab-collection-${workflowCollectionId}`).click()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Workflows')
  })
})
