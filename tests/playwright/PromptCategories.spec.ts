import { findCollection, findRecord, readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { expectPointerCapture, interruptPointerDrag, recordPointerId } from '../helpers/PointerCaptureHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { openManageCategoriesFromSidebar } from '../helpers/PromptCollectionHelpers'
import {
  createLibraryWithCollections,
  createLibraryWithInstructionSetCollections
} from '../fixtures/LibraryFixtures'
import { PROMPT_COLLECTION_HOST_SELECTOR, promptEditorSelector } from '../helpers/PromptCollectionSelectors'
import { focusMonacoEditor, isMonacoEditorFocused } from '../helpers/MonacoHelpers'
import { setNewPromptFocus } from '../helpers/SettingsHelpers'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import {
  readCollectionView,
  seedLibraryUiState
} from '../helpers/UserPersistenceHelpers'
import {
  beginCategoryHandleDrag,
  beginPromptHandleDrag,
  beginPromptTreeCategoryRowDrag,
  finishActiveDrag,
  moveActiveDragToTarget
} from '../helpers/PromptDragDropHelpers'

// The repository Playwright wrapper supplies the configured test primitives.
const { test, describe, expect } = createPlaywrightTestSuite()

// Stable library path shared by the category feature scenarios.
const LIBRARY_PATH = '/libraries/prompt-categories'
// Stable category IDs make frontmatter and category file ownership explicit.
const PROMPT_CATEGORY_ID = '11111111111111111111111111111111'
const INSTRUCTION_SET_CATEGORY_ID = '22222222222222222222222222222222'
// Stable second category ID verifies whole-group reordering.
const SECOND_PROMPT_CATEGORY_ID = '44444444444444444444444444444444'
// Stable pre-existing category ID used to verify index-1 insertion.
const EXISTING_CATEGORY_ID = '33333333333333333333333333333333'
// Stable root IDs are used as prompt-collection selector drag targets.
const PROMPT_ROOT_ID = 'prompt-category-root'
const INSTRUCTION_SET_ROOT_ID = 'instruction-set-category-root'
// Selector toggles the prompt root between active and completed modes.
const TOGGLE_COMPLETED_BUTTON = '[data-testid="toggle-completed-prompts-button"]'

/** Reads the full persisted category order so tests retain ownership information. */
const readCategoryOrder = async (
  electronApp: any,
  orderPath: string
) => (await findCollection(electronApp, orderPath.split('/').at(-3)!, orderPath.includes('/Instruction Sets/') ? 'instructionSet' : 'prompt'))!.statusFolders.active.categoryOrder

/** Creates a library containing categorized prompts and instruction sets. */
const createCategorizedLibrary = (): Record<string, string | null> => ({
  ...createLibraryWithCollections(LIBRARY_PATH, [
    {
      folderName: 'Prompts',
      displayName: 'Prompts',
      promptCollectionId: PROMPT_ROOT_ID,
      prompts: [
        {
          id: 'categorized-prompt',
          title: 'Categorized Prompt',
          promptText: 'Categorized prompt text.',
          category: PROMPT_CATEGORY_ID
        },
        {
          id: 'uncategorized-prompt',
          title: 'Uncategorized Prompt',
          promptText: 'Uncategorized prompt text.'
        },
        {
          id: 'unknown-category-prompt',
          title: 'Unknown Category Prompt',
          promptText: 'Unknown category prompt text.'
        }
      ]
    }
  ]),
  ...createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
    {
      folderName: 'Instruction Sets',
      displayName: 'Instruction Sets',
      collectionId: INSTRUCTION_SET_ROOT_ID,
      instructionSets: [
        {
          id: 'categorized-instruction-set',
          title: 'Categorized Instruction Set',
          instructionSetText: 'Categorized instruction set text.',
          category: INSTRUCTION_SET_CATEGORY_ID
        }
      ]
    }
  ]),
  [`${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Categories/Code Review.category.json`]: JSON.stringify(
    {
      id: PROMPT_CATEGORY_ID,
      displayName: 'Code Review',
      shortDescription: null,
      initialPromptText: ''
    },
    null,
    2
  ),
  [`${LIBRARY_PATH}/DefaultProject/Instruction Sets/Instruction Sets/Categories/Writing.category.json`]: JSON.stringify(
    {
      id: INSTRUCTION_SET_CATEGORY_ID,
      displayName: 'Writing',
      shortDescription: null,
      initialPromptText: ''
    },
    null,
    2
  ),
  [`${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Active/_CategoryOrder.json`]: JSON.stringify(
    {
      categories: [
        {
          categoryId: null,
          entries: [
            { kind: 'prompt', id: 'uncategorized-prompt' },
            { kind: 'prompt', id: 'unknown-category-prompt' }
          ]
        },
        {
          categoryId: PROMPT_CATEGORY_ID,
          entries: [{ kind: 'prompt', id: 'categorized-prompt' }]
        }
      ]
    },
    null,
    2
  ),
  [`${LIBRARY_PATH}/DefaultProject/Instruction Sets/Instruction Sets/Active/_CategoryOrder.json`]: JSON.stringify(
    {
      categories: [
        { categoryId: null, entries: [] },
        {
          categoryId: INSTRUCTION_SET_CATEGORY_ID,
          entries: [{ kind: 'instructionSet', id: 'categorized-instruction-set' }]
        }
      ]
    },
    null,
    2
  )
})

/** Adds an empty second prompt category and returns the root order path. */
const addSecondPromptCategory = (filesystem: Record<string, string | null>): string => {
  /** Metadata path for the added category. */
  const categoryPath = `${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Categories/Second.category.json`
  /** CategoryOrder path updated with the added category group. */
  const orderPath = `${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Active/_CategoryOrder.json`
  /** Existing categorized order extended for multi-category drag tests. */
  const categoryOrder = JSON.parse(filesystem[orderPath]!) as {
    categories: Array<{
      categoryId: string | null
      entries: Array<{ kind: 'prompt'; id: string }>
    }>
  }

  filesystem[categoryPath] = JSON.stringify(
    {
      id: SECOND_PROMPT_CATEGORY_ID,
      displayName: 'Second',
      shortDescription: null,
      initialPromptText: ''
    },
    null,
    2
  )
  categoryOrder.categories.push({ categoryId: SECOND_PROMPT_CATEGORY_ID, entries: [] })
  filesystem[orderPath] = JSON.stringify(categoryOrder, null, 2)
  return orderPath
}

/** Starts the app with a caller-provided category library. */
const startCategoryLibrary = async (
  testSetup: any,
  filesystem: Record<string, string | null>
): Promise<{ mainWindow: any; testHelpers: any }> => {
  testSetup.setLibraryFixtures(filesystem)
  testSetup.selectLibraryFixture(LIBRARY_PATH)
  const { mainWindow, testHelpers } = await testSetup.setupAndStart({
    library: { scenario: 'none' }
  })
  expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
  return { mainWindow, testHelpers }
}

describe('Prompt categories', () => {
  // Each collection kind copies the category body through the sidebar and the divider.
  for (const [collection, item, focus] of [
    ['Prompts', 'task', 'editor'], ['My Routines', 'routine', 'title'], ['Instruction Sets', 'instructionSet', 'editor']
  ] as const) {
    test(`appends at the end of the initial text for each new ${item}`, async ({ testSetup, electronApp }) => {
      /** The fixture supplies all three collection kinds and their real creation controls. */
      const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, createCategorizedLibrary())
      if (focus === 'title') await setNewPromptFocus(mainWindow, testHelpers, focus)
      await testHelpers.navigateToPromptCollections(collection)
      await mainWindow.getByTestId('prompt-collection-manage-categories-button').click()
      await mainWindow.getByTestId('manage-categories-new-button').click()
      await mainWindow.getByTestId('manage-category-name-input').fill('Review')
      /** Multiline starter ends with an empty line where the next keystroke belongs. */
      const initialText = '# Review\r\n  Instructions\r\n\r\n'
      await focusMonacoEditor(mainWindow, '[data-testid="manage-category-initial-prompt-text-input"]')
      await mainWindow.keyboard.insertText(initialText)
      await mainWindow.getByTestId('manage-categories-save-button').click()
      await expect(mainWindow.getByRole('dialog', { name: 'Manage Categories' })).toBeHidden()
      /** Saved identity ties each new record to the category edited above. */
      const category = (await findRecord(electronApp, 'category', 'displayName', 'Review'))!
      /** The stored category order identifies new entries even when other editors scroll out of view. */
      const owner = (await findRecord(electronApp, 'promptCollection', 'displayName', collection))!
      /** Reads the newly created category's entries in insertion order. */
      const categoryEntries = async () => (await readOrder(electronApp, owner.id)).categories
        .find((group) => group.categoryId === category.id)!.entries
      /** The second creation inserts after the edited first entry in the same category. */
      let action = mainWindow.getByTestId(`prompt-tree-${item === 'instructionSet' ? 'instruction-set' : 'active'}-category-empty-action-Review`)
      for (const [index, suffix] of ['First entry', 'Second entry'].entries()) {
        await action.click()
        await expect.poll(categoryEntries).toHaveLength(index + 1)
        /** The new editor and persisted record share this generated identity. */
        const { id } = (await categoryEntries())[index]
        /** Editor selector scopes the focus assertion to this particular creation. */
        const editor = promptEditorSelector(id)
        if (focus === 'title') {
          await expect(mainWindow.locator(editor).getByTestId('prompt-title')).toBeFocused()
          await mainWindow.keyboard.press('Enter')
        }
        await expect.poll(() => isMonacoEditorFocused(mainWindow, editor)).toBe(true)
        await mainWindow.keyboard.type(suffix)
        await expect.poll(() => readRecord(electronApp, item === 'instructionSet' ? 'promptInstructionSet' : 'prompt', id))
          .toMatchObject({ category: category.id, [item === 'instructionSet' ? 'instructionSetText' : 'promptText']: initialText + suffix })
        action = mainWindow.getByTestId(`prompt-divider-add-after-${id}`)
      }
    })
  }

  // Each editable workflow reveals all add buttons only while that workflow is empty.
  for (const workflow of ['active', 'backlog', 'instructionSet'] as const) {
    test(`reveals empty ${workflow} dividers and retains hover and focus colors`, async ({ testSetup }) => {
      /** Fixture retains Active prompts when checking the independently empty Backlog. */
      const filesystem = createCategorizedLibrary()
      /** Content directory whose entries are removed for the empty workflow. */
      const contentPath = workflow === 'instructionSet' ? '/DefaultProject/Instruction Sets/Instruction Sets/Active/' : '/DefaultProject/Prompts/Prompts/Active/'
      if (workflow !== 'backlog') {
        for (const path of Object.keys(filesystem)) {
          if (path.includes(contentPath) && (path.endsWith('.prompt.json') || path.endsWith('.instructionSet.json'))) delete filesystem[path]
        }
        /** Empty the matching groups while retaining the category headers under test. */
        const path = LIBRARY_PATH + contentPath + '_CategoryOrder.json'
        const order = JSON.parse(filesystem[path]!)
        for (const group of order.categories) group.entries = []
        filesystem[path] = JSON.stringify(order)
      }
      /** Window and navigation helpers for this empty workflow. */
      const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
      if (workflow === 'instructionSet') await testHelpers.navigateToPromptCollections('Instruction Sets')
      else await testHelpers.navigateToPromptCollections('Prompts')
      if (workflow === 'backlog') await mainWindow.getByTestId('prompt-collection-backlog-filter').click()
      await mainWindow.mouse.move(0, 0)
      /** Root and category add buttons must both be revealed without interaction. */
      const actions = mainWindow.locator('.promptDividerActions')
      await expect(actions).toHaveCount(2)
      for (const action of await actions.all()) await expect(action).toHaveCSS('opacity', '1')
      /** Initial add button, beside its menu chevron, retains its muted resting color and existing interaction colors. */
      const button = actions.first().getByTestId('prompt-divider-add-initial')
      /** Resolve palette colors through CSS so assertions use the browser's color format. */
      const colors = await button.evaluate((element: HTMLElement) => {
        /** Temporary child inherits the same palette as the button. */
        const reference = document.createElement('span')
        element.append(reference)
        reference.style.color = 'var(--ui-muted-text)'
        /** Expected resting foreground. */
        const resting = getComputedStyle(reference).color
        reference.style.color = 'var(--ui-accent-normal-text)'
        /** Expected hover and focus foreground. */
        const interactive = getComputedStyle(reference).color
        reference.remove()
        return { resting, interactive }
      })
      await expect(button).toHaveCSS('color', colors.resting)
      await button.hover()
      await expect(button).toHaveCSS('color', colors.interactive)
      await mainWindow.mouse.move(0, 0)
      await expect(button).toHaveCSS('color', colors.resting)
      await button.focus()
      await expect(button).toHaveCSS('color', colors.interactive)
      await button.click()
      await expect(mainWindow.locator('[data-testid="prompt-title"]')).toHaveCount(1)
      await mainWindow.mouse.move(0, 0)
      // Creation focuses the new editor; the nonempty workflow resumes hover-only visibility.
      for (const action of await actions.all()) await expect(action).toHaveCSS('opacity', '0')
    })
  }

  // Preserve the actual button node when the first Uncategorized entry takes over the category boundary.
  for (const contentKind of ['prompt', 'instructionSet'] as const) {
    test(`retains the top ${contentKind} divider when adding before a category`, async ({ testSetup }) => {
      /** Categorized content remains populated while Uncategorized starts empty. */
      const filesystem = createCategorizedLibrary()
      if (contentKind === 'prompt') {
        for (const path of Object.keys(filesystem)) {
          if (path.endsWith('/uncategorized-prompt.prompt.json') || path.endsWith('/unknown-category-prompt.prompt.json')) {
            delete filesystem[path]
          }
        }
        /** Only the Uncategorized group loses its source content. */
        const path = LIBRARY_PATH + '/DefaultProject/Prompts/Prompts/Active/_CategoryOrder.json'
        const order = JSON.parse(filesystem[path]!)
        order.categories.find((group: { categoryId: string | null }) => group.categoryId === null).entries = []
        filesystem[path] = JSON.stringify(order)
      }
      /** Window and navigation helpers for the category-boundary transition. */
      const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
      if (contentKind === 'instructionSet') await testHelpers.navigateToPromptCollections('Instruction Sets')
      else await testHelpers.navigateToPromptCollections('Prompts')
      /** Top button initially doubles as the first category drop boundary. */
      const button = mainWindow.getByTestId('prompt-divider-add-initial').first()
      await button.hover()
      await expect(button.locator('..')).toHaveCSS('opacity', '1')
      /** Browser handle detects replacement even if the new node looks identical. */
      const originalButton = await button.elementHandle()
      await button.click()
      await expect(mainWindow.locator('[data-testid="prompt-title"]')).toHaveCount(2)
      expect(await originalButton.evaluate((element: HTMLElement) => element.isConnected)).toBe(true)
      await expect(button.locator('..')).toHaveCSS('opacity', '1')
    })
  }

  test('omits categories from editor metadata and keeps an uncategorized prompt uncategorized after renaming', async ({
    electronApp,
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await startCategoryLibrary(
      testSetup,
      createCategorizedLibrary()
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await expect(mainWindow.locator('.prompt-editor-metadata-category')).toHaveCount(0)
    await mainWindow
      .locator(`${promptEditorSelector('unknown-category-prompt')} [data-testid="prompt-title"]`)
      .fill('Unknown Category Renamed')
    await expect.poll(() => readRecord(electronApp, 'prompt', 'unknown-category-prompt').then((item) => item?.title === 'Unknown Category Renamed')).toBe(true)
    await expect.poll(() => readRecord(electronApp, 'prompt', 'unknown-category-prompt')).not.toHaveProperty('category')

    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await expect(mainWindow.locator('.prompt-editor-metadata-category')).toHaveCount(0)
  })

  test('removes and restores categorized prompt ordering across completion', async ({
    electronApp,
    testSetup
  }) => {
    /** Category library used for the status round trip. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(
      testSetup,
      createCategorizedLibrary()
    )
    /** Persisted collection order whose category group owns the active prompt. */
    const categoryOrderPath =
      `${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Active/_CategoryOrder.json`

    await testHelpers.navigateToPromptCollections('Prompts')
    await mainWindow
      .locator(
        `${promptEditorSelector('categorized-prompt')} [data-testid="prompt-complete-button"]`
      )
      .click()
    await expect.poll(() => readRecord(electronApp, 'prompt', 'categorized-prompt').then((item) => item?.status === 'Completed')).toBe(true)
    await expect
      .poll(async () => (await readRecord(electronApp, 'prompt', 'categorized-prompt')))
      .toMatchObject({ category: PROMPT_CATEGORY_ID })
    await expect.poll(() => readCategoryOrder(electronApp, categoryOrderPath)).toEqual({
      categories: [
        {
          categoryId: null,
          entries: [
            { kind: 'prompt', id: 'uncategorized-prompt' },
            { kind: 'prompt', id: 'unknown-category-prompt' }
          ]
        },
        { categoryId: PROMPT_CATEGORY_ID, entries: [] }
      ]
    })

    await mainWindow.locator(TOGGLE_COMPLETED_BUTTON).click()
    await expect(mainWindow.locator('[data-testid="prompt-collection-header-section"]')).toHaveText(
      'Completed'
    )
    await mainWindow
      .locator(
        `${promptEditorSelector('categorized-prompt')} [data-testid="prompt-uncomplete-button"]`
      )
      .click()
    await expect.poll(() => readRecord(electronApp, 'prompt', 'categorized-prompt').then((item) => item?.status === 'Todo')).toBe(true)
    await expect
      .poll(async () => (await readRecord(electronApp, 'prompt', 'categorized-prompt')))
      .toMatchObject({ category: PROMPT_CATEGORY_ID })
    await expect.poll(() => readCategoryOrder(electronApp, categoryOrderPath)).toEqual({
      categories: [
        {
          categoryId: null,
          entries: [
            { kind: 'prompt', id: 'uncategorized-prompt' },
            { kind: 'prompt', id: 'unknown-category-prompt' }
          ]
        },
        {
          categoryId: PROMPT_CATEGORY_ID,
          entries: [{ kind: 'prompt', id: 'categorized-prompt' }]
        }
      ]
    })
  })

  test('renders category rows and supports prompt and category drag placement', async ({
    electronApp,
    testSetup
  }) => {
    /** Categorized library extended with an empty reorder destination. */
    const filesystem = createCategorizedLibrary()
    /** Root CategoryOrder path observed after every drag operation. */
    const orderPath = addSecondPromptCategory(filesystem)
    /** Initial order used to prove prompt-only and blocked targets preserve persistence. */
    const initialOrder = JSON.parse(filesystem[orderPath]!)

    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Prompts')

    /** Category editor for the populated category. */
    const categoryEditor = mainWindow.locator(
      `[data-testid="category-editor-${PROMPT_CATEGORY_ID}"]`
    )
    await expect(categoryEditor).toContainText('Code Review')
    await expect(categoryEditor).toContainText('1 task')
    await expect(categoryEditor).not.toContainText('collection')
    await expect(mainWindow.locator('[data-testid^="prompt-divider-add-category"]')).toHaveCount(0)
    await categoryEditor.locator('[data-testid="category-editor-manage-button"]').click()
    const categoryDialog = mainWindow.locator(
      '[role="dialog"][aria-label="Manage Categories"]'
    )
    await expect(categoryDialog.locator('[data-testid="manage-category-name-input"]')).toHaveValue(
      'Code Review'
    )
    await categoryDialog.locator('[data-testid="manage-categories-close-button"]').click()

    /** Plain divider after the first category separates the two category cards. */
    const betweenCategorySeparator = mainWindow.locator(
      `[data-testid="prompt-collection-category-separator-${PROMPT_CATEGORY_ID}"]`
    )
    await expect(betweenCategorySeparator).toBeVisible()
    await expect(betweenCategorySeparator.locator('.cthulhuUiSeparator')).toHaveCount(1)
    await expect(betweenCategorySeparator.locator('button')).toHaveCount(0)
    /** Plain divider after the final category closes the category list. */
    const finalCategorySeparator = mainWindow.locator(
      `[data-testid="prompt-collection-category-separator-${SECOND_PROMPT_CATEGORY_ID}"]`
    )
    await expect(finalCategorySeparator).toBeVisible()
    await expect(finalCategorySeparator.locator('.cthulhuUiSeparator')).toHaveCount(1)
    await expect(finalCategorySeparator.locator('button')).toHaveCount(0)

    /** Dropping on the visual category boundary cannot change prompt placement. */
    await beginPromptHandleDrag(mainWindow, 'categorized-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      `[data-testid="prompt-collection-category-separator-${PROMPT_CATEGORY_ID}"]`
    )
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toEqual(initialOrder)

    /** Category title bar is no longer registered as a prompt drop target. */
    const categoryTitleBar =
      `[data-testid="category-editor-${PROMPT_CATEGORY_ID}"] ` +
      '[data-testid="category-editor-title-bar"]'
    /** First category divider receives nearby snapping without highlighting the title bar. */
    const firstCategoryDividerRow = mainWindow
      .locator(`[data-testid="prompt-collection-divider-${PROMPT_CATEGORY_ID}-initial"]`)
      .locator('.promptDividerRow')
    await beginPromptHandleDrag(mainWindow, 'categorized-prompt')
    await moveActiveDragToTarget(mainWindow, categoryTitleBar, 'bottom')
    await expect(mainWindow.locator(categoryTitleBar)).not.toHaveAttribute(
      'data-drop-indicator-active',
      'true'
    )
    await expect(firstCategoryDividerRow).toHaveAttribute('data-drop-over', 'true')
    await expect(firstCategoryDividerRow).toHaveAttribute('data-drop-blocked', 'true')
    await finishActiveDrag(mainWindow)

    await categoryEditor.locator('[data-testid="category-editor-content-toggle"]').click()
    /** Collapsed summary row owns its full prompt-only target and replaces its text. */
    const collapsedCategorySummary = mainWindow.locator(
      `[data-testid="category-collapsed-summary-${PROMPT_CATEGORY_ID}"]`
    )
    await expect(collapsedCategorySummary).toContainText('1 task hidden')
    /** Category drags cannot activate the prompt-only collapsed summary target. */
    await beginPromptTreeCategoryRowDrag(mainWindow, 'Second')
    await moveActiveDragToTarget(
      mainWindow,
      `[data-testid="category-collapsed-summary-${PROMPT_CATEGORY_ID}"]`
    )
    await expect(collapsedCategorySummary).toContainText('1 task hidden')
    await expect(collapsedCategorySummary.locator('.promptDividerRow')).toHaveCount(0)
    await finishActiveDrag(mainWindow)

    await beginPromptHandleDrag(mainWindow, 'uncategorized-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      `[data-testid="category-collapsed-summary-${PROMPT_CATEGORY_ID}"]`
    )
    await expect(
      collapsedCategorySummary.locator(
        `[data-testid="category-collapsed-drop-indicator-${PROMPT_CATEGORY_ID}"]`
      )
    ).toBeVisible()
    await expect(collapsedCategorySummary.locator('.promptDividerRow')).not.toHaveAttribute(
      'data-drop-blocked',
      'true'
    )
    await finishActiveDrag(mainWindow)
    await expect
      .poll(() => readCategoryOrder(electronApp, orderPath))
      .toMatchObject({
        categories: [
          {
            categoryId: null,
            entries: [{ kind: 'prompt', id: 'unknown-category-prompt' }]
          },
          {
            categoryId: PROMPT_CATEGORY_ID,
            entries: [
              { kind: 'prompt', id: 'uncategorized-prompt' },
              { kind: 'prompt', id: 'categorized-prompt' }
            ]
          },
          { categoryId: SECOND_PROMPT_CATEGORY_ID, entries: [] }
        ]
      })
    await expect
      .poll(async () =>
        (await findRecord(electronApp, 'prompt', 'title', 'Uncategorized Prompt'))
      )
      .toMatchObject({ category: PROMPT_CATEGORY_ID })
    await expect(collapsedCategorySummary).toContainText('2 tasks hidden')

    /** Reopen the destination category before continuing with editor-handle coverage. */
    await categoryEditor.locator('[data-testid="category-editor-content-toggle"]').click()
    await expect(mainWindow.locator(promptEditorSelector('uncategorized-prompt'))).toBeVisible()

    /** Top edge of an Uncategorized prompt places content before it at root level. */
    const uncategorizedStartDivider =
      '[data-testid="prompt-tree-active-prompt-unknown-category-prompt"]'
    await expect(mainWindow.locator(uncategorizedStartDivider).locator('xpath=..')).toHaveAttribute(
      'data-first-tree-row',
      'true'
    )
    await beginPromptHandleDrag(mainWindow, 'uncategorized-prompt')
    await moveActiveDragToTarget(mainWindow, uncategorizedStartDivider, 'top')
    await expect(
      mainWindow.locator(
        '[data-testid="prompt-tree-active-drop-indicator-prompt-unknown-category-prompt"]'
      )
    ).toHaveAttribute('data-edge', 'top')
    await finishActiveDrag(mainWindow)
    await expect
      .poll(() => readCategoryOrder(electronApp, orderPath))
      .toMatchObject({
        categories: [
          {
            categoryId: null,
            entries: [
              { kind: 'prompt', id: 'uncategorized-prompt' },
              { kind: 'prompt', id: 'unknown-category-prompt' }
            ]
          },
          {
            categoryId: PROMPT_CATEGORY_ID,
            entries: [{ kind: 'prompt', id: 'categorized-prompt' }]
          },
          { categoryId: SECOND_PROMPT_CATEGORY_ID, entries: [] }
        ]
      })

    /** Shared final Uncategorized divider accepts a category before the first header. */
    const firstCategoryBoundary =
      `[data-testid="prompt-collection-divider-${PROMPT_ROOT_ID}-unknown-category-prompt"]`
    await beginPromptTreeCategoryRowDrag(mainWindow, 'Second')
    await moveActiveDragToTarget(mainWindow, firstCategoryBoundary)
    await expect(mainWindow.locator(firstCategoryBoundary).locator('.promptDividerRow')).toHaveText(
      /Move Here/
    )
    await finishActiveDrag(mainWindow)
    await expect
      .poll(async () =>
        (await readCategoryOrder(electronApp, orderPath)).categories.map(
          (category) => category.categoryId
        )
      )
      .toEqual([null, SECOND_PROMPT_CATEGORY_ID, PROMPT_CATEGORY_ID])

    /** Final collection-screen divider accepts the first category at the list bottom. */
    await testHelpers.scrollVirtualWindowBy(PROMPT_COLLECTION_HOST_SELECTOR, 10_000)
    await beginPromptTreeCategoryRowDrag(mainWindow, 'Second')
    await moveActiveDragToTarget(
      mainWindow,
      `[data-testid="category-divider-drop-${PROMPT_CATEGORY_ID}-category-drop-target"]`
    )
    await expect(
      mainWindow.locator(
        `[data-testid="category-divider-drop-${PROMPT_CATEGORY_ID}-category-drop-target"]`
      )
    ).toHaveAttribute('data-drop-indicator-active', 'true')
    await finishActiveDrag(mainWindow)
    await expect
      .poll(async () =>
        (await readCategoryOrder(electronApp, orderPath)).categories.map(
          (category) => category.categoryId
        )
      )
      .toEqual([null, PROMPT_CATEGORY_ID, SECOND_PROMPT_CATEGORY_ID])

    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        { categoryId: null },
        {
          categoryId: PROMPT_CATEGORY_ID,
          entries: [{ kind: 'prompt', id: 'categorized-prompt' }]
        },
        { categoryId: SECOND_PROMPT_CATEGORY_ID, entries: [] }
      ]
    })
  })

  for (const source of ['editor', 'tree'] as const) {
    test(`retains category capture after virtualizing the ${source} source and cancels cleanly`, async ({
      electronApp,
      testSetup
    }) => {
      /** Existing category fixture extended with enough entries to unload either source. */
      const filesystem = createCategorizedLibrary()
      /** Persisted category order checked after a cancelled reorder. */
      const orderPath = addSecondPromptCategory(filesystem)
      /** Original category order used to attach filler prompts to the first category. */
      const order = JSON.parse(filesystem[orderPath]!)
      for (let index = 0; index < 80; index += 1) {
        /** Stable fixture prompt identity and filename. */
        const id = `capture-filler-${index}`
        filesystem[`${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Active/${id}.prompt.json`] =
          JSON.stringify({
            id,
            title: id,
            fallbackTitle: id,
            category: PROMPT_CATEGORY_ID,
            createdAt: '2026-01-01T00:00:00.000Z',
            modifiedAt: '2026-01-01T00:00:00.000Z',
            status: PromptStatus.Todo,
            promptText: 'Capture test prompt.'
          })
        order.categories[1].entries.push({ kind: 'prompt', id })
      }
      filesystem[orderPath] = JSON.stringify(order)
      /** Running categorized library with virtualized editor and tree surfaces. */
      const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
      await testHelpers.navigateToPromptCollections('Prompts')
      /** Source row that must disappear while its viewport retains capture. */
      const row = source === 'editor'
        ? mainWindow.getByTestId(`category-editor-${PROMPT_CATEGORY_ID}`)
        : mainWindow.getByTestId('prompt-tree-active-category-toggle-button-CodeReview')
      /** Virtual viewport selected independently of the recycled source row. */
      const viewportSelector = source === 'editor'
        ? PROMPT_COLLECTION_HOST_SELECTOR
        : '[data-testid="prompt-tree-active-virtual-window"]'
      /** Stable pointer-capture owner outside the virtual row list. */
      const frame = mainWindow.locator(viewportSelector).locator('..')
      await recordPointerId(frame)
      if (source === 'editor') await beginCategoryHandleDrag(mainWindow, PROMPT_CATEGORY_ID)
      else await beginPromptTreeCategoryRowDrag(mainWindow, 'Code Review')
      /** Browser pointer identity preserved while virtual scrolling unloads the source. */
      const pointerId = await expectPointerCapture(frame)
      await testHelpers.scrollVirtualWindowBy(viewportSelector, 100_000)
      await expect(row).toHaveCount(0)
      await expectPointerCapture(frame)
      await expect(mainWindow.getByTestId('drag-ghost')).toBeVisible()
      await interruptPointerDrag(mainWindow, frame, pointerId, 'lostpointercapture')
      await expect(mainWindow.getByTestId('drag-ghost')).toHaveCount(0)
      await mainWindow.mouse.up()
      expect(await readCategoryOrder(electronApp, orderPath)).toEqual(order)
    })
  }

  test('reorders categories before prompt-tree headers and at the tree bottom', async ({
    electronApp,
    testSetup
  }) => {
    /** Two-category library used by the isolated prompt-tree reorder flow. */
    const filesystem = createCategorizedLibrary()
    /** Root order path observed after each prompt-tree category drop. */
    const orderPath = addSecondPromptCategory(filesystem)
    /** Started category library exposing both prompt-tree category rows. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Prompts')

    await beginPromptTreeCategoryRowDrag(mainWindow, 'Second')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-active-category-toggle-button-CodeReview"]',
      'top'
    )
    await finishActiveDrag(mainWindow)
    await expect
      .poll(async () =>
        (await readCategoryOrder(electronApp, orderPath)).categories.map(
          (category) => category.categoryId
        )
      )
      .toEqual([null, SECOND_PROMPT_CATEGORY_ID, PROMPT_CATEGORY_ID])

    await beginPromptTreeCategoryRowDrag(mainWindow, 'Second')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-active-bottom-spacer-drop-target"]'
    )
    await finishActiveDrag(mainWindow)
    await expect
      .poll(async () =>
        (await readCategoryOrder(electronApp, orderPath)).categories.map(
          (category) => category.categoryId
        )
      )
      .toEqual([null, PROMPT_CATEGORY_ID, SECOND_PROMPT_CATEGORY_ID])
  })

  test('drops a prompt at the start of a collapsed prompt-tree category', async ({
    electronApp,
    testSetup
  }) => {
    /** Categorized library used by the collapsed sidebar target flow. */
    const filesystem = createCategorizedLibrary()
    /** Root order path observed after the prompt changes category. */
    const orderPath = `${LIBRARY_PATH}/DefaultProject/Prompts/Prompts/Active/_CategoryOrder.json`
    /** Started prompt library exposing the editor handle and sidebar category. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Prompts')

    /** Sidebar category header that remains a target while collapsed. */
    const categoryHeader = mainWindow.locator(
      '[data-testid="prompt-tree-active-category-toggle-button-CodeReview"]'
    )
    await categoryHeader.click()
    await expect(categoryHeader).toHaveAttribute('aria-expanded', 'false')

    await beginPromptHandleDrag(mainWindow, 'uncategorized-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-active-category-toggle-button-CodeReview"]',
      'bottom'
    )
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-drop-indicator-category-CodeReview"]')
    ).toHaveAttribute('data-edge', 'bottom')
    await finishActiveDrag(mainWindow)

    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        {
          categoryId: null,
          entries: [{ kind: 'prompt', id: 'unknown-category-prompt' }]
        },
        {
          categoryId: PROMPT_CATEGORY_ID,
          entries: [
            { kind: 'prompt', id: 'uncategorized-prompt' },
            { kind: 'prompt', id: 'categorized-prompt' }
          ]
        }
      ]
    })
  })

  test('uses the same collapsed prompt-tree target behavior for instruction sets', async ({
    electronApp,
    testSetup
  }) => {
    /** Instruction set root ID used by the isolated parity scenario. */
    const instructionSetRootId = 'instruction-set-target-root'
    /** Instruction set library with one Uncategorized and one categorized instruction set. */
    const filesystem = createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
      {
        folderName: 'InstructionSetTargets',
        displayName: 'Instruction Set Targets',
        collectionId: instructionSetRootId,
        instructionSets: [
          {
            id: 'uncategorized-target-instruction-set',
            title: 'Uncategorized Target Instruction Set',
            instructionSetText: 'Move this instruction set into Writing.'
          }
        ],
        categories: [
          {
            categoryId: INSTRUCTION_SET_CATEGORY_ID,
            categoryName: 'Writing',
            displayName: 'Writing',
            instructionSets: [
              {
                id: 'categorized-target-instruction-set',
                title: 'Categorized Target Instruction Set',
                instructionSetText: 'Existing categorized instruction set.'
              }
            ]
          }
        ]
      }
    ])
    /** Instruction set order path observed after the category drop. */
    const orderPath =
      `${LIBRARY_PATH}/DefaultProject/Instruction Sets/InstructionSetTargets/Active/_CategoryOrder.json`
    /** Started instruction set library exposing the shared editor and tree drag behavior. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Instruction Set Targets')

    /** Collapsed instruction set category header that owns the category-start target. */
    const categoryHeader = mainWindow.locator(
      '[data-testid="prompt-tree-instruction-set-category-toggle-button-Writing"]'
    )
    await categoryHeader.click()
    await expect(categoryHeader).toHaveAttribute('aria-expanded', 'false')

    await beginPromptHandleDrag(mainWindow, 'uncategorized-target-instruction-set')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-instruction-set-category-toggle-button-Writing"]',
      'bottom'
    )
    await finishActiveDrag(mainWindow)

    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        { categoryId: null, entries: [] },
        {
          categoryId: INSTRUCTION_SET_CATEGORY_ID,
          entries: [
            { kind: 'instructionSet', id: 'uncategorized-target-instruction-set' },
            { kind: 'instructionSet', id: 'categorized-target-instruction-set' }
          ]
        }
      ]
    })
  })

  test('drops into empty Uncategorized at the tree and collection-screen top targets', async ({
    electronApp,
    testSetup
  }) => {
    /** Root ID for the isolated empty-Uncategorized scenario. */
    const rootId = 'empty-uncategorized-root'
    /** Categorized-only library with no initial Uncategorized entries. */
    const filesystem = createLibraryWithCollections(LIBRARY_PATH, [
      {
        folderName: 'CategoryOnly',
        displayName: 'Category Only',
        promptCollectionId: rootId,
        prompts: [
          {
            id: 'category-only-prompt',
            title: 'Category Only Prompt',
            promptText: 'Move this prompt through both top targets.',
            category: PROMPT_CATEGORY_ID
          }
        ]
      }
    ])
    /** Category metadata path required by the categorized-only root. */
    const categoryPath =
      `${LIBRARY_PATH}/DefaultProject/Prompts/CategoryOnly/Categories/Code Review.category.json`
    /** Root order path observed after each top-target drop. */
    const orderPath =
      `${LIBRARY_PATH}/DefaultProject/Prompts/CategoryOnly/Active/_CategoryOrder.json`
    filesystem[categoryPath] = JSON.stringify(
      {
        id: PROMPT_CATEGORY_ID,
        displayName: 'Code Review',
        shortDescription: null,
        initialPromptText: ''
      },
      null,
      2
    )
    filesystem[orderPath] = JSON.stringify(
      {
        categories: [
          { categoryId: null, entries: [] },
          {
            categoryId: PROMPT_CATEGORY_ID,
            entries: [{ kind: 'prompt', id: 'category-only-prompt' }]
          }
        ]
      },
      null,
      2
    )
    /** Started categorized-only library exposing both top targets. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Category Only')

    await beginPromptHandleDrag(mainWindow, 'category-only-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-active-category-toggle-button-CodeReview"]',
      'top'
    )
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        {
          categoryId: null,
          entries: [{ kind: 'prompt', id: 'category-only-prompt' }]
        },
        { categoryId: PROMPT_CATEGORY_ID, entries: [] }
      ]
    })

    await beginPromptHandleDrag(mainWindow, 'category-only-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      '[data-testid="prompt-tree-active-category-toggle-button-CodeReview"]',
      'bottom'
    )
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        { categoryId: null, entries: [] },
        {
          categoryId: PROMPT_CATEGORY_ID,
          entries: [{ kind: 'prompt', id: 'category-only-prompt' }]
        }
      ]
    })

    await beginPromptHandleDrag(mainWindow, 'category-only-prompt')
    await moveActiveDragToTarget(
      mainWindow,
      `[data-testid="prompt-collection-divider-${rootId}-initial"]`
    )
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readCategoryOrder(electronApp, orderPath)).toMatchObject({
      categories: [
        {
          categoryId: null,
          entries: [{ kind: 'prompt', id: 'category-only-prompt' }]
        },
        { categoryId: PROMPT_CATEGORY_ID, entries: [] }
      ]
    })
  })

  test('creates trimmed unique categories and treats them as root content', async ({
    electronApp,
    testSetup
  }) => {
    const filesystem = createLibraryWithCollections(LIBRARY_PATH, [
      {
        folderName: 'Empty',
        displayName: 'Empty',
        promptCollectionId: PROMPT_ROOT_ID
      }
    ])
    filesystem[`${LIBRARY_PATH}/DefaultProject/Prompts/Empty/Categories/Existing.category.json`] =
      JSON.stringify(
        {
          id: EXISTING_CATEGORY_ID,
          displayName: 'Existing',
          shortDescription: null,
          initialPromptText: ''
        },
        null,
        2
      )
    filesystem[`${LIBRARY_PATH}/DefaultProject/Prompts/Empty/Active/_CategoryOrder.json`] =
      JSON.stringify(
        {
          categories: [
            { categoryId: null, entries: [] },
            { categoryId: EXISTING_CATEGORY_ID, entries: [] }
          ]
        },
        null,
        2
      )
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Empty')

    const activeSidebarSection = mainWindow.locator(
      '[data-testid="sidebar-prompt-status-accordion-content-active"]'
    )
    await expect(
      activeSidebarSection.locator('[data-testid="prompt-tree-active-empty-status"]')
    ).toHaveCount(0)
    await expect(
      activeSidebarSection.locator(
        '[data-testid="prompt-tree-active-category-toggle-button-Existing"]'
      )
    ).toBeVisible()

    await openManageCategoriesFromSidebar(mainWindow)
    /** Management dialog that edits all retained category fields together. */
    const categoryDialog = mainWindow.locator('[role="dialog"][aria-label="Manage Categories"]')
    await categoryDialog.locator('[data-testid="manage-categories-new-button"]').click()
    /** Required category-name field used to verify validation and explicit submission. */
    const categoryInput = categoryDialog.locator('[data-testid="manage-category-name-input"]')
    /** Optional summary field persisted in the category file. */
    const shortDescriptionInput = categoryDialog.locator(
      '[data-testid="manage-category-short-description-input"]'
    )
    /** Fixed-height Monaco host for the optional initial prompt text. */
    const initialPromptTextInput = categoryDialog.locator(
      '[data-testid="manage-category-initial-prompt-text-input"]'
    )
    /** Multiline Markdown exceeds 176px at normal autosizing thresholds. */
    const initialPromptText = [
      '# Code Review',
      '',
      ...Array.from(
        { length: 16 },
        (_, index) => `Review guideline ${index + 1}.`
      )
    ].join('\n')
    /** Monaco persists multiline content with Windows-native line endings. */
    const persistedInitialPromptText = initialPromptText.replaceAll('\n', '\r\n')
    await expect(categoryDialog).toBeVisible()
    await expect(categoryDialog).toHaveText(/Required\. Names must be unique in this collection\./)
    await expect(categoryDialog).toHaveText(
      /A brief summary to help you recognize this category\./
    )
    await expect(categoryDialog).toHaveText(
      /New tasks in this category start with this text\./
    )
    /** Rendered dialog width matches the requested desktop design. */
    const dialogWidthPx = await categoryDialog.locator('.cthulhuUiPopupSurface').evaluate(
      (element) => element.getBoundingClientRect().width
    )
    expect(Math.abs(dialogWidthPx - 1040)).toBeLessThanOrEqual(1)
    await expect(initialPromptTextInput.locator('.monaco-editor')).toBeVisible()
    /** Monaco content area remains fixed instead of growing with its Markdown. */
    const editorHeightPx = await initialPromptTextInput
      .locator('.monaco-editor')
      .evaluate((element) => element.getBoundingClientRect().height)
    expect(Math.abs(editorHeightPx - 176)).toBeLessThanOrEqual(1)
    await categoryInput.fill('   ')
    await expect(categoryDialog.locator('[data-testid="manage-category-name-error"]')).toHaveText(
      'Category name is required'
    )
    await expect(categoryDialog.locator('[data-testid="manage-categories-save-button"]')).toBeDisabled()
    await categoryInput.fill('  Code Review  ')
    await categoryInput.press('Enter')
    await expect(categoryDialog).toBeVisible()
    await shortDescriptionInput.fill('  Prompts for reviewing implementation changes.  ')
    await focusMonacoEditor(mainWindow, '[data-testid="manage-category-initial-prompt-text-input"]')
    await mainWindow.keyboard.insertText(initialPromptText)
    /** Fixed-height override remains active after content exceeds the normal editor height. */
    const populatedEditorHeightPx = await initialPromptTextInput
      .locator('.monaco-editor')
      .evaluate((element) => element.getBoundingClientRect().height)
    expect(Math.abs(populatedEditorHeightPx - 176)).toBeLessThanOrEqual(1)
    await categoryDialog.getByRole('button', { name: 'Save Changes' }).click()

    await expect.poll(() => findRecord(electronApp, 'category', 'displayName', 'Code Review').then(Boolean)).toBe(true)
    const createdCategory = JSON.parse(JSON.stringify(await findRecord(electronApp, 'category', 'displayName', 'Code Review'))) as {
      id: string
      displayName: string
      shortDescription: string | null
      initialPromptText: string
    }
    expect(createdCategory).toMatchObject({
      displayName: 'Code Review',
      shortDescription: 'Prompts for reviewing implementation changes.',
      initialPromptText: persistedInitialPromptText
    })
    expect(createdCategory.id).toMatch(/^[0-9a-f]{32}$/)
    expect(
      (await findCollection(electronApp, 'Empty'))!.statusFolders.active.categoryOrder.categories.map((category: { categoryId: string | null }) => category.categoryId)
    ).toEqual([null, createdCategory.id, EXISTING_CATEGORY_ID])

    await mainWindow.locator('[data-testid="prompt-collection-manage-categories-button"]').click()
    await categoryDialog.locator('[data-testid="manage-categories-new-button"]').click()
    await categoryInput.fill('Name Only')
    await categoryDialog.getByRole('button', { name: 'Save Changes' }).click()
    await expect.poll(() => findRecord(electronApp, 'category', 'displayName', 'Name Only').then(Boolean)).toBe(true)
    /** Name-only persisted record created through the prompt-collection screen handler. */
    const nameOnlyCategory = JSON.parse(
      JSON.stringify(await findRecord(electronApp, 'category', 'displayName', 'Name Only'))
    ) as {
      shortDescription: string | null
      initialPromptText: string
    }
    expect(nameOnlyCategory).toMatchObject({
      shortDescription: null,
      initialPromptText: ''
    })

    await mainWindow.locator('[data-testid="prompt-collection-manage-categories-button"]').click()
    await categoryDialog.locator('[data-testid="manage-categories-new-button"]').click()
    await categoryInput.fill('code review')
    await expect(categoryDialog.locator('[data-testid="manage-category-name-error"]')).toHaveText(
      'A category with this name already exists'
    )
    await expect(categoryDialog.locator('[data-testid="manage-categories-save-button"]')).toBeDisabled()
    await categoryDialog.locator('[data-testid="manage-categories-close-button"]').click()
    await mainWindow.getByTestId('management-dialog-discard-button').click()

    await mainWindow.locator('[data-testid="prompt-collection-delete-button"]').click()
    await expect(
      mainWindow.locator('[role="dialog"][aria-label="Delete Collection"]')
    ).toBeVisible()
  })

  test('retains and atomically saves category management drafts', async ({
    electronApp,
    testSetup
  }) => {
    /** Category library containing membership across Active and Completed statuses. */
    const filesystem = createLibraryWithCollections(LIBRARY_PATH, [
      {
        folderName: 'Managed',
        displayName: 'Managed',
        promptCollectionId: PROMPT_ROOT_ID,
        prompts: [
          {
            id: 'managed-active-review',
            title: 'Active Review',
            promptText: 'Active review prompt.',
            category: PROMPT_CATEGORY_ID
          },
          {
            id: 'managed-completed-review',
            title: 'Completed Review',
            promptText: 'Completed review prompt.',
            status: PromptStatus.Completed,
            finalizedAt: '2026-09-10T12:00:00.000Z',
            category: PROMPT_CATEGORY_ID
          },
          {
            id: 'managed-second',
            title: 'Second Prompt',
            promptText: 'Second category prompt.',
            category: SECOND_PROMPT_CATEGORY_ID
          }
        ]
      }
    ])
    /** First category metadata used by the Active ordering and cross-status count. */
    filesystem[`${LIBRARY_PATH}/DefaultProject/Prompts/Managed/Categories/Code Review.category.json`] =
      JSON.stringify(
        {
          id: PROMPT_CATEGORY_ID,
          displayName: 'Code Review',
          shortDescription: null,
          initialPromptText: ''
        },
        null,
        2
      )
    /** Second category metadata staged for deletion in the management dialog. */
    filesystem[`${LIBRARY_PATH}/DefaultProject/Prompts/Managed/Categories/Second.category.json`] =
      JSON.stringify(
        {
          id: SECOND_PROMPT_CATEGORY_ID,
          displayName: 'Second',
          shortDescription: null,
          initialPromptText: ''
        },
        null,
        2
      )
    /** Started category library exposing the prompt-collection management entry points. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, filesystem)
    await testHelpers.navigateToPromptCollections('Managed')

    /** General management entry that must select the first Active-ordered category. */
    const manageButton = mainWindow.locator(
      '[data-testid="prompt-collection-manage-categories-button"]'
    )
    /** Category-management dialog reused across discard, focus, and save checks. */
    const categoryDialog = mainWindow.locator('[role="dialog"][aria-label="Manage Categories"]')
    /** First Active-ordered category selector. */
    const reviewSelector = categoryDialog.locator(
      `[data-testid="manage-category-selector-${PROMPT_CATEGORY_ID}"]`
    )
    /** Second Active-ordered category selector. */
    const secondSelector = categoryDialog.locator(
      `[data-testid="manage-category-selector-${SECOND_PROMPT_CATEGORY_ID}"]`
    )
    /** Selected category name edited while moving among retained drafts. */
    const categoryName = categoryDialog.locator('[data-testid="manage-category-name-input"]')
    /** Atomic dialog submission disabled until every retained draft is valid and changed. */
    const saveButton = categoryDialog.locator('[data-testid="manage-categories-save-button"]')

    await manageButton.click()
    await expect(reviewSelector).toHaveAttribute('aria-pressed', 'true')
    await expect(reviewSelector).toContainText('2 tasks')
    await expect(secondSelector).toContainText('1 task')
    await expect(saveButton).toBeDisabled()
    await categoryName.fill('Edited Review')
    await secondSelector.click()
    await categoryName.fill('')
    await reviewSelector.click()
    await expect(categoryName).toHaveValue('Edited Review')
    await expect(saveButton).toBeDisabled()
    await categoryDialog.locator('[data-testid="manage-categories-close-button"]').click()
    await mainWindow.getByTestId('management-dialog-discard-button').click()

    await manageButton.click()
    await expect(categoryName).toHaveValue('Code Review')
    await categoryDialog.locator('[data-testid="manage-categories-close-button"]').click()

    /** Rename action that opens the matching category and selects its complete name. */
    const renameButton = mainWindow.locator(
      `[data-testid="category-editor-${PROMPT_CATEGORY_ID}"] [data-testid="category-editor-title-edit"]`
    )
    await renameButton.click()
    await expect(categoryName).toBeFocused()
    /** Browser selection bounds proving rename focus selected the full name. */
    const nameSelection = await categoryName.evaluate((element: HTMLInputElement) => ({
      start: element.selectionStart,
      end: element.selectionEnd,
      length: element.value.length
    }))
    expect(nameSelection).toEqual({ start: 0, end: 11, length: 11 })
    await categoryDialog.locator('[data-testid="manage-categories-close-button"]').click()

    // Deleting the selected prompt's category must repair its tab's retained navigation.
    await mainWindow.getByTestId('prompt-tree-active-prompt-managed-second').click()
    await expect.poll(async () => {
      /** Saved precondition proves this test starts with a selection owned by the deleted category. */
      const view = await readCollectionView(electronApp, createDeterministicId(LIBRARY_PATH))
      return { contentOwnerId: view?.contentOwnerId, selectedEntryId: view?.selectedEntryId }
    }).toEqual({ contentOwnerId: SECOND_PROMPT_CATEGORY_ID, selectedEntryId: 'managed-second' })
    await openManageCategoriesFromSidebar(mainWindow)
    /** New-category action that appends and focuses the first new draft. */
    const newCategoryButton = categoryDialog.locator(
      '[data-testid="manage-categories-new-button"]'
    )
    await newCategoryButton.click()
    await expect(categoryName).toBeFocused()
    await categoryName.fill('First New')
    await newCategoryButton.click()
    await expect(categoryName).toBeFocused()
    await categoryName.fill('Second New')
    /** Selector test IDs expose the two stable client-generated category identities. */
    const selectorTestIds = await categoryDialog
      .locator('[data-testid^="manage-category-selector-"]')
      .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid')!))
    expect(selectorTestIds).toHaveLength(4)
    /** First new category ID appended after every existing selector while editing. */
    const firstNewCategoryId = selectorTestIds[2]!.replace('manage-category-selector-', '')
    /** Second new category ID appended after the first new selector while editing. */
    const secondNewCategoryId = selectorTestIds[3]!.replace('manage-category-selector-', '')

    await secondSelector.click()
    await categoryDialog.locator('[data-testid="manage-categories-delete-button"]').click()
    await expect(categoryName).toHaveValue('First New')
    await reviewSelector.click()
    await categoryName.fill('Review Work')
    await categoryDialog
      .locator(`[data-testid="manage-category-selector-${secondNewCategoryId}"]`)
      .click()
    await expect(categoryName).toHaveValue('Second New')
    await expect(saveButton).toBeEnabled()
    await saveButton.click()
    await expect(categoryDialog).not.toBeVisible()

    // Persisted Active order moves new categories to the start as one block.
    await expect
      .poll(() =>
        readCategoryOrder(
          electronApp,
          `${LIBRARY_PATH}/DefaultProject/Prompts/Managed/Active/_CategoryOrder.json`
        )
      )
      .toMatchObject({
        categories: [
          { categoryId: null },
          { categoryId: firstNewCategoryId },
          { categoryId: secondNewCategoryId },
          { categoryId: PROMPT_CATEGORY_ID }
        ]
      })
    await expect
      .poll(() =>
        findRecord(electronApp, 'category', 'displayName', 'Review Work').then(Boolean)
      )
      .toBe(true)
    await expect
      .poll(() =>
        findRecord(electronApp, 'category', 'displayName', 'Second').then(Boolean)
      )
      .toBe(false)
    await expect
      .poll(async () =>
        (await findRecord(electronApp, 'prompt', 'title', 'Second Prompt'))
      )
      .not.toHaveProperty('category')
    // Leaving captures the live coordinator after the real renderer mutation has reconciled.
    await testHelpers.navigateToHomeScreen()
    await waitForRendererPersistence(mainWindow)
    await expect.poll(async () => {
      /** Deleted category state must stay absent when the tab captures its current location. */
      const view = await readCollectionView(electronApp, createDeterministicId(LIBRARY_PATH))
      return { contentOwnerId: view?.contentOwnerId, selectedEntryId: view?.selectedEntryId, deletedOwner: view?.owners[SECOND_PROMPT_CATEGORY_ID] }
    }).toEqual({ contentOwnerId: PROMPT_ROOT_ID, selectedEntryId: 'managed-second', deletedOwner: undefined })
  })

  test('confirms before closing category management discards unsaved changes', async ({ testSetup }) => {
    /** Started library whose Prompts collection owns the saved Code Review category. */
    const { mainWindow, testHelpers } = await startCategoryLibrary(testSetup, createCategorizedLibrary())
    await testHelpers.navigateToPromptCollections('Prompts')
    /** Opener that should regain focus once both dialogs close. */
    const manageButton = mainWindow.getByTestId('prompt-collection-manage-categories-button')
    /** Management dialog whose drafts the confirmation protects. */
    const categoryDialog = mainWindow.getByRole('dialog', { name: 'Manage Categories' })
    /** Discard confirmation stacked above the management dialog. */
    const discardDialog = mainWindow.getByRole('dialog', { name: 'Discard Changes' })
    /** Selected category name edited to create an unsaved change. */
    const categoryName = categoryDialog.getByTestId('manage-category-name-input')
    /** Footer Close action. */
    const closeButton = categoryDialog.getByTestId('manage-categories-close-button')

    // Closing without changes, or with only a blank new category, skips the confirmation.
    await manageButton.click()
    await closeButton.click()
    await expect(categoryDialog).toHaveCount(0)
    await manageButton.click()
    await categoryDialog.getByTestId('manage-categories-new-button').click()
    await mainWindow.keyboard.press('Escape')
    await expect(categoryDialog).toHaveCount(0)
    await expect(discardDialog).toHaveCount(0)

    // Close, the header X, and Escape all ask first, and backing out keeps the edit.
    await manageButton.click()
    await categoryName.fill('Edited Review')
    await closeButton.click()
    await expect(discardDialog).toBeVisible()
    await discardDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(discardDialog).toHaveCount(0)
    // The header X precedes the footer Close, which shares its accessible name.
    await categoryDialog.getByRole('button', { name: 'Close', exact: true }).first().click()
    await expect(discardDialog).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    await expect(discardDialog).toHaveCount(0)
    await expect(categoryDialog).toBeVisible()
    await expect(categoryName).toHaveValue('Edited Review')
    await mainWindow.keyboard.press('Escape')
    await expect(discardDialog).toBeVisible()

    // Discarding closes both dialogs, restores focus to the opener, and leaves the category unchanged.
    await mainWindow.getByTestId('management-dialog-discard-button').click()
    await expect(discardDialog).toHaveCount(0)
    await expect(categoryDialog).toHaveCount(0)
    await expect(manageButton).toBeFocused()
    await manageButton.click()
    await expect(categoryName).toHaveValue('Code Review')
  })

  test('deletes a category and moves its ordered prompts to Uncategorized', async ({
    electronApp,
    testSetup
  }) => {
    /** Category library with authoritative prompt and instruction set collection-order ownership. */
    const filesystem = createCategorizedLibrary()
    /** Deterministic library ID used to seed split startup UI-state collections. */
    const libraryId = createDeterministicId(LIBRARY_PATH)
    /** An old timestamp makes the category deletion's modifiedAt update observable. */
    const initialModifiedAt = '2020-01-01T00:00:00.000Z'
    testSetup.setLibraryFixtures(filesystem, { 'categorized-prompt': initialModifiedAt })
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    await seedLibraryUiState(electronApp, {
      libraryId,
      selectedScreen: 'project',
      selectedScreenData: {
        promptCollectionId: PROMPT_ROOT_ID,
        contentOwnerId: PROMPT_CATEGORY_ID
      },
      lastCollectionId: PROMPT_ROOT_ID,
      promptCollectionViewEntries: [
        {
          contentOwnerId: PROMPT_ROOT_ID,
          selectedEntryId: 'collection-header',
          treeIsExpanded: false,
          contentSectionIsExpanded: false
        },
        {
          contentOwnerId: PROMPT_CATEGORY_ID,
          selectedEntryId: 'categorized-prompt'
        }
      ]
    })
    /** Running category library hydrated from the split SQLite UI-state records. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    expect(await readRecord(electronApp, 'prompt', 'categorized-prompt')).toMatchObject({ category: PROMPT_CATEGORY_ID })
    expect(await readRecord(electronApp, 'promptInstructionSet', 'categorized-instruction-set')).toMatchObject({ category: INSTRUCTION_SET_CATEGORY_ID })

    await waitForRendererPersistence(mainWindow)
    /** Atomic retained-set response returned by the main-process IPC handler. */
    const { saveResponse, rootOwnerBeforeDelete } = await mainWindow.evaluate(
      async ({ categoryId, collectionId, libraryId }) => {
        /** Read the session's actual revision after startup autosaves finish. */
        const session = await (window as any).electron.ipcRenderer.invoke('load-library-ui-state', {
          requestId: 'category-delete-session', clientId: (window as any).ipcClientId, payload: { libraryId }
        })
        /** Mounted collection selection can expand its root before the deletion command. */
        const rootOwnerBeforeDelete = session.libraryUiState.data.tabs.find((tab: any) => tab.collectionId === collectionId).view.owners[collectionId]
        /** The mutation must retain those live flags independently of the last-closed snapshot. */
        const saveResponse = await (window as any).electron.ipcRenderer.invoke('save-categories', {
          requestId: 'save-categories-delete-test',
          clientId: (window as any).ipcClientId,
          payload: {
            command: {
              promptCollectionId: collectionId,
              libraryId,
              categories: [],
              modifiedAt: '2026-08-29T12:00:00Z'
            },
            expectations: [
              {
                entityType: 'promptCollection',
                id: collectionId,
                expected: 'revision',
                revision: 0
              },
              {
                entityType: 'category',
                id: categoryId,
                expected: 'revision',
                revision: 0
              },
              {
                entityType: 'prompt',
                id: 'categorized-prompt',
                expected: 'revision',
                revision: 0
              },
              {
                entityType: 'libraryUiState',
                id: libraryId,
                expected: 'revision',
                revision: session.libraryUiState.revision
              }
            ]
          }
        })
        return { saveResponse, rootOwnerBeforeDelete }
      },
      { categoryId: PROMPT_CATEGORY_ID, collectionId: PROMPT_ROOT_ID, libraryId }
    )

    expect(saveResponse).toMatchObject({
      success: true,
      payload: {
        snapshots: expect.arrayContaining([
          {
            entityType: 'promptCollection',
            id: PROMPT_ROOT_ID,
            revision: 1,
            data: expect.objectContaining({
              statusFolders: expect.objectContaining({
                active: {
                  ordering: 'category',
                  categoryOrder: {
                    categories: [
                      {
                        categoryId: null,
                        entries: [
                          { kind: 'prompt', id: 'uncategorized-prompt' },
                          { kind: 'prompt', id: 'unknown-category-prompt' },
                          { kind: 'prompt', id: 'categorized-prompt' }
                        ]
                      }
                    ]
                  }
                }
              })
            })
          },
          { entityType: 'category', id: PROMPT_CATEGORY_ID, deleted: true },
          expect.objectContaining({
            entityType: 'prompt',
            id: 'categorized-prompt',
            data: expect.objectContaining({
              id: 'categorized-prompt'
            })
          }),
          expect.objectContaining({
            entityType: 'libraryUiState',
            id: libraryId,
            data: expect.objectContaining({
              tabs: expect.arrayContaining([expect.objectContaining({ collectionId: PROMPT_ROOT_ID, view: expect.objectContaining({
                contentOwnerId: PROMPT_ROOT_ID, selectedEntryId: 'categorized-prompt',
                owners: expect.objectContaining({ [PROMPT_ROOT_ID]: rootOwnerBeforeDelete })
              }) })]),
              lastClosedCollections: expect.objectContaining({ [PROMPT_ROOT_ID]: expect.objectContaining({
                owners: expect.objectContaining({ [PROMPT_ROOT_ID]: { treeIsExpanded: false, contentSectionIsExpanded: false } })
              }) })
            })
          })
        ])
      }
    })
    /** Updated prompt snapshot returned by the generic deletion response. */
    const deletedCategoryPrompt = saveResponse.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'prompt' && snapshot.id === 'categorized-prompt'
    )
    /** Updated root snapshot returned by the generic deletion response. */
    const deletedCategoryRoot = saveResponse.payload.snapshots.find(
      (snapshot: { entityType: string; id: string }) =>
        snapshot.entityType === 'promptCollection' && snapshot.id === PROMPT_ROOT_ID
    )
    expect(deletedCategoryPrompt.data).not.toHaveProperty('category')
    expect(deletedCategoryPrompt.data.modifiedAt).not.toBe(initialModifiedAt)
    await expect
      .poll(async () => {
        /** The active tab must transfer selection and drop the removed category's state. */
        const view = await readCollectionView(electronApp, libraryId)
        return {
          contentOwnerId: view?.contentOwnerId,
          categoryPresent: Boolean(view?.owners[PROMPT_CATEGORY_ID]),
          rootState: { contentOwnerId: view?.contentOwnerId, selectedEntryId: view?.selectedEntryId, ...view?.owners[PROMPT_ROOT_ID] }
        }
      })
      .toEqual({
        contentOwnerId: PROMPT_ROOT_ID,
        categoryPresent: false,
        rootState: {
          contentOwnerId: PROMPT_ROOT_ID,
          selectedEntryId: 'categorized-prompt',
          ...rootOwnerBeforeDelete
        }
      })
    await expect
      .poll(() =>
        findRecord(electronApp, 'category', 'displayName', 'Code Review').then(Boolean)
      )
      .toBe(false)
    await expect.poll(() => readRecord(electronApp, 'prompt', 'categorized-prompt')).not.toHaveProperty('category')
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', 'categorized-instruction-set')).toMatchObject({ category: INSTRUCTION_SET_CATEGORY_ID })
    expect(
      (await findCollection(electronApp, 'Prompts'))!.statusFolders.active.categoryOrder
    ).toEqual(deletedCategoryRoot.data.statusFolders.active.categoryOrder)
  })

})
