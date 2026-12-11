import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'
import { promptEditorSelector } from '../helpers/PromptCollectionSelectors'
import { stubClipboard, readClipboardText } from '../helpers/ClipboardHelpers'
import {
  focusMonacoEditor,
  getMonacoEditorText,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'
import { getPromptEditorIds } from '../helpers/PromptCollectionHelpers'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { seedLibraryState } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const LIBRARY_PATH = '/libraries/workflow-selection'
const PROMPT_COLLECTION_ID = 'selection-prompts'
const SECOND_WORKFLOW_COLLECTION_ID = 'selection-workflows-second'
const FIRST_WORKFLOW_COLLECTION_ID = 'selection-workflows-first'
const WORKFLOW_CATEGORY_ID = 'selection-workflows-category'
const EMPTY_WORKFLOW_COLLECTION_ID = 'selection-workflows-empty'
const UNUSABLE_CATEGORY_ID = 'selection-workflows-unusable-category'

type WorkflowIndicatorColorToken =
  | '--ui-muted-text'
  | '--ui-secondary-text'
  | '--ui-normal-text'

const readPromptOrderIds = async (electronApp: any): Promise<string[]> => {
  const order = await readOrder(electronApp, PROMPT_COLLECTION_ID) as {
    categories: Array<{ entries: Array<{ kind: 'prompt' | 'workflow'; id: string }> }>
  }
  return order.categories.flatMap(({ entries }) =>
    entries.flatMap((entry) => (entry.kind === 'prompt' ? [entry.id] : []))
  )
}

const expectWorkflowIndicator = async (
  promptEditor: any,
  state: 'not-selected' | 'no-workflow' | 'selected',
  colorToken: WorkflowIndicatorColorToken
) => {
  const indicator = promptEditor.locator('.prompt-editor-metadata-workflow')
  await expect(indicator).toHaveAttribute('data-workflow-state', state)
  const colors = await indicator.evaluate((element: Element, token: string) => {
    const reference = document.createElement('span')
    reference.style.color = `var(${token})`
    document.body.append(reference)
    const expected = getComputedStyle(reference).color
    reference.remove()
    return {
      text: getComputedStyle(element).color,
      icon: getComputedStyle(element.querySelector('svg')!).color,
      expected
    }
  }, colorToken)
  expect(colors.text).toBe(colors.expected)
  expect(colors.icon).toBe(colors.expected)
}

const createWorkflowSelectionLibrary = (): Record<string, string | null> => {
  const promptLibrary = createLibraryWithCollections(LIBRARY_PATH, [
    {
      folderName: 'Prompts',
      displayName: 'Prompts',
      promptCollectionId: PROMPT_COLLECTION_ID,
      prompts: [
        {
          id: 'select-workflow-prompt',
          title: 'Select Workflow',
          promptText: 'Choose a workflow.'
        },
        {
          id: 'stale-workflow-prompt',
          title: 'Stale Workflow',
          promptText: 'Keep the missing selection.',
          workflows: [{ id: 'deleted-workflow' }]
        },
        {
          id: 'no-workflow-prompt',
          title: 'Explicit No Workflow',
          promptText: 'Copy without a workflow.',
          workflows: null
        },
        {
          id: 'multi-workflow-prompt',
          title: 'Multiple Workflows',
          promptText: 'Copy with several workflows.',
          workflows: [
            { id: 'deleted-workflow' },
            { id: 'workflow-second' },
            { id: 'deleted-workflow-after' },
            { id: 'workflow-second' },
            { id: 'workflow-category' }
          ]
        }
      ]
    }
  ])
  const workflowLibrary = createLibraryWithWorkflowCollections(LIBRARY_PATH, [
    {
      folderName: 'Second',
      displayName: 'Second Workflows',
      collectionId: SECOND_WORKFLOW_COLLECTION_ID,
      workflows: [
        {
          id: 'workflow-second',
          title: 'Second Root Workflow',
          workflowText: 'Second root [[PROMPT_TEXT]].'
        },
        {
          id: 'workflow-invalid',
          title: 'Invalid Workflow',
          workflowText: 'No prompt insertion point.'
        }
      ]
    },
    {
      folderName: 'First',
      displayName: 'First Workflows',
      collectionId: FIRST_WORKFLOW_COLLECTION_ID,
      workflows: [
        {
          id: 'workflow-first',
          title: 'First Root Workflow',
          workflowText: 'First root [[PROMPT_TEXT]].'
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Workflows',
          categoryId: WORKFLOW_CATEGORY_ID,
          workflows: [
            {
              id: 'workflow-category',
              title: 'Category Workflow',
              workflowText: 'Category [[PROMPT_TEXT]].'
            }
          ]
        },
        {
          categoryName: 'UnusableCategory',
          displayName: 'Unusable Category Workflows',
          categoryId: UNUSABLE_CATEGORY_ID,
          workflows: [
            {
              id: 'workflow-unusable-category',
              title: 'Unusable Category Workflow',
              workflowText: 'No prompt insertion point.'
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
  return { ...promptLibrary, ...workflowLibrary }
}

describe('Workflow selection', () => {
  test('stages one workflow selection while preserving multi-workflow data', async ({
    electronApp,
    testSetup
  }) => {
    await seedLibraryState(electronApp, createDeterministicId(LIBRARY_PATH), 'collection-order', createDeterministicId(`${LIBRARY_PATH}:DefaultProject`), {
      entries: [SECOND_WORKFLOW_COLLECTION_ID, FIRST_WORKFLOW_COLLECTION_ID, EMPTY_WORKFLOW_COLLECTION_ID, PROMPT_COLLECTION_ID].map((id) => ({ kind: 'collection', id }))
    })
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-select-workflow-prompt"]')
    ).not.toHaveCSS('cursor', 'pointer')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    const stalePromptEditor = mainWindow.locator(promptEditorSelector('stale-workflow-prompt'))
    const noWorkflowPromptEditor = mainWindow.locator(
      promptEditorSelector('no-workflow-prompt')
    )
    const multiWorkflowPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-workflow-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Not selected'
    )
    await expect(stalePromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'No workflow'
    )
    await expect(noWorkflowPromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'No workflow'
    )
    await expect(multiWorkflowPromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Second Root Workflow + 2 More'
    )
    await expectWorkflowIndicator(promptEditor, 'not-selected', '--ui-secondary-text')
    await expectWorkflowIndicator(stalePromptEditor, 'no-workflow', '--ui-muted-text')
    await expectWorkflowIndicator(noWorkflowPromptEditor, 'no-workflow', '--ui-muted-text')
    expect(
      await promptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy without Workflow', 'Copy with Workflow', 'Set Workflow', 'Add attached note', 'Open in editor'])
    expect(
      await stalePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Workflow', 'Set Workflow', 'Add attached note', 'Open in editor'])
    expect(
      await noWorkflowPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Workflow', 'Set Workflow', 'Add attached note', 'Open in editor'])
    expect(
      await multiWorkflowPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Workflow', 'Set Workflow', 'Add attached note', 'Open in editor'])

    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Workflow' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Choose one workflow, or use the task exactly as written. Double-click an option to set it and copy the task.'
    )
    expect(Math.abs((await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.width - 580)).toBeLessThanOrEqual(2)
    const firstBaseCollectionHeader = dialog.locator('.prompt-workflow-base-collection-header').first()
    const firstBaseCollectionHeaderSpacer = dialog
      .locator('.prompt-workflow-base-collection-header-spacer')
      .first()
    const firstBaseCollectionContentRow = dialog
      .locator('.prompt-workflow-base-collection-content-row')
      .first()
    const firstBaseCollectionHeaderBox = (await firstBaseCollectionHeader.boundingBox())!
    const firstBaseCollectionHeaderSpacerBox = (await firstBaseCollectionHeaderSpacer.boundingBox())!
    const firstBaseCollectionContentRowBox = (await firstBaseCollectionContentRow.boundingBox())!
    expect(
      Math.abs(
        firstBaseCollectionHeaderSpacerBox.y -
          (firstBaseCollectionHeaderBox.y + firstBaseCollectionHeaderBox.height)
      )
    ).toBeLessThanOrEqual(2)
    expect(Math.abs(firstBaseCollectionHeaderSpacerBox.height - 6)).toBeLessThanOrEqual(2)
    expect(
      Math.abs(
        firstBaseCollectionContentRowBox.y -
          (firstBaseCollectionHeaderSpacerBox.y + firstBaseCollectionHeaderSpacerBox.height)
      )
    ).toBeLessThanOrEqual(2)
    await expect(dialog.locator('.prompt-workflow-base-collection-name')).toHaveText([
      'Second Workflows',
      'First Workflows'
    ])
    await expect(dialog.locator('.sidebarPromptTreeSettingsLabel')).toHaveText([
      'Second Root Workflow',
      'First Root Workflow',
      'Category Workflow'
    ])
    await expect(dialog.locator('.sidebarPromptTreeCategoryLabel')).toHaveText([
      'Category Workflows'
    ])
    await expect(
      dialog.locator(`[data-testid="prompt-workflow-base-collection-header-${EMPTY_WORKFLOW_COLLECTION_ID}"]`)
    ).toHaveCount(0)
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-workflow-category-toggle-button-UnusableCategoryWorkflows"]'
      )
    ).toHaveCount(0)
    // Select-mode options keep the arrow because choosing the selected option again does nothing.
    await expect(dialog.locator('[data-testid="prompt-workflow-option-none"]')).toHaveCSS(
      'cursor',
      'default'
    )
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog
        .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
        .locator('.sidebarPromptTreeCategoryIcon')
    ).toBeVisible()
    await expect(
      dialog.locator('.prompt-workflow-base-collection-header .prompt-workflow-base-collection-icon')
    ).toHaveCount(2)
    await expect(
      dialog.locator('.prompt-workflow-base-collection-header .sidebarPromptTreeChevronWrap')
    ).toHaveCount(0)
    await expect(
      dialog.locator('[data-testid="prompt-workflow-option-none"] .sidebarPromptTreeCategoryIcon')
    ).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-invalid"]')).toHaveCount(
      0
    )
    await expect(dialog.locator('[data-testid="prompt-workflow-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(
      dialog.locator(
        '[data-testid="prompt-workflow-option-none"] .prompt-workflow-no-workflow-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-workflow-prompt-workflow-first"] .prompt-tree-selection-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(dialog.locator('.prompt-workflow-tree-label')).toHaveText('Workflow Collections')

    const workflowTree = dialog.locator('[data-testid="prompt-workflow-selection-tree"]')
    const workflowTreeSpacer = dialog.locator(
      '[data-testid="prompt-workflow-selection-tree-spacer"]'
    )
    await expect
      .poll(async () => {
        const treeBox = await workflowTree.boundingBox()
        const spacerBox = await workflowTreeSpacer.boundingBox()
        return Math.abs((treeBox?.height ?? 0) - (spacerBox?.height ?? 0))
      })
      .toBeLessThanOrEqual(2)
    const expandedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const expandedTreeHeight = (await workflowTree.boundingBox())!.height

    await dialog
      .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveCount(0)
    await expect
      .poll(async () => (await workflowTree.boundingBox())?.height ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(expandedTreeHeight)
    const collapsedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const collapsedTreeHeight = (await workflowTree.boundingBox())!.height
    expect(
      Math.abs(
        expandedDialogHeight - collapsedDialogHeight - (expandedTreeHeight - collapsedTreeHeight)
      )
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(collapsedTreeHeight - (await workflowTreeSpacer.boundingBox())!.height)
    ).toBeLessThanOrEqual(2)

    await dialog
      .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await noWorkflowPromptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-workflow-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'no-workflow-prompt'))?.workflows
    ).toBeNull()
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()

    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]').click()
    await expect(dialog).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    expect(await readRecord(electronApp, 'prompt', 'select-workflow-prompt')).not.toHaveProperty('workflows')
    await dialog.locator('[data-testid="prompt-workflow-confirm-button"]').click()
    await expect(dialog).toBeHidden()
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Category Workflow'
    )
    await expectWorkflowIndicator(promptEditor, 'selected', '--ui-normal-text')
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-workflow-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-workflow-prompt'))
      .toMatchObject({ workflows: [{ id: 'workflow-category' }] })

    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('[data-testid="prompt-workflow-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'select-workflow-prompt'))?.workflows
    ).toEqual([{ id: 'workflow-category' }])
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await dialog
      .locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toBeVisible()
    await dialog.locator('[data-testid="prompt-workflow-option-none"]').click()
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="prompt-workflow-confirm-button"]').click()
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText('No workflow')
    await expectWorkflowIndicator(promptEditor, 'no-workflow', '--ui-muted-text')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-workflow-prompt'))
      .toMatchObject({ workflows: null })

    await stalePromptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-workflow-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    await mainWindow.locator('.cthulhuUiDialogLayer').click({ position: { x: 2, y: 2 } })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    expect(await readRecord(electronApp, 'prompt', 'stale-workflow-prompt')).toMatchObject({ workflows: [{ id: 'deleted-workflow' }] })
    expect(await readRecord(electronApp, 'prompt', 'stale-workflow-prompt')).not.toHaveProperty('workflowId')
    expect(await readRecord(electronApp, 'prompt', 'no-workflow-prompt')).not.toHaveProperty('workflowId')
    await stalePromptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await dialog.locator('[data-testid="prompt-workflow-confirm-button"]').click()
    await expect
      .poll(
        async () => (await readRecord(electronApp, 'prompt', 'stale-workflow-prompt'))?.workflows
      )
      .toBeNull()

    await multiWorkflowPromptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    await mainWindow.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-workflow-prompt'))?.workflows
    ).toEqual([
      { id: 'deleted-workflow' },
      { id: 'workflow-second' },
      { id: 'deleted-workflow-after' },
      { id: 'workflow-second' },
      { id: 'workflow-category' }
    ])

    await multiWorkflowPromptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-category"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-workflow-confirm-button"]').click()
    await expect(multiWorkflowPromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Second Root Workflow'
    )
    await expect
      .poll(
        async () =>
          (await readRecord(electronApp, 'prompt', 'multi-workflow-prompt'))?.workflows
      )
      .toEqual([{ id: 'workflow-second' }])

    await testHelpers.navigateToPromptCollections('First Workflows')
    const workflowEditor = mainWindow.locator(promptEditorSelector('workflow-first'))
    await expect(workflowEditor.locator('[data-testid="prompt-workflow-button"]')).toHaveCount(0)
    await expect(
      workflowEditor.locator('[data-testid="prompt-copy-with-workflow-button"]')
    ).toHaveCount(0)
    await expect(workflowEditor.locator('.prompt-editor-metadata-workflow')).toHaveCount(0)
  })

  test('copies prompts after a workflow decision and quick-selects before copying', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)

    const initialPromptOrder = [
      'select-workflow-prompt',
      'stale-workflow-prompt',
      'no-workflow-prompt',
      'multi-workflow-prompt'
    ]
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    const noWorkflowPromptEditor = mainWindow.locator(
      promptEditorSelector('no-workflow-prompt')
    )
    const multiWorkflowPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-workflow-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Not selected'
    )
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy without Workflow')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-workflow-button"]')
    ).toBeVisible()
    expect(await readRecord(electronApp, 'prompt', 'select-workflow-prompt')).not.toHaveProperty('workflows')

    await multiWorkflowPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Category Second root Second root Copy with several workflows....')
    await expect(multiWorkflowPromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'Second Root Workflow + 2 More'
    )
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-workflow-prompt'))?.workflows
    ).toEqual([
      { id: 'deleted-workflow' },
      { id: 'workflow-second' },
      { id: 'deleted-workflow-after' },
      { id: 'workflow-second' },
      { id: 'workflow-category' }
    ])
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await noWorkflowPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Copy without a workflow.')
    await expect(noWorkflowPromptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'No workflow'
    )
    await expect(
      noWorkflowPromptEditor.locator('[data-testid="prompt-copy-with-workflow-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'no-workflow-prompt'))
      .toMatchObject({ workflows: null })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'no-workflow-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await promptEditor.locator('[data-testid="prompt-copy-with-workflow-button"]').click()
    const quickDialog = mainWindow.getByRole('dialog', { name: 'Copy with Workflow' })
    await expect(quickDialog).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Click a workflow to set it and copy this task.'
    )
    await expect(
      quickDialog.locator('[data-testid="prompt-workflow-confirm-and-copy-button"]')
    ).toHaveCount(0)
    await expect(
      quickDialog.locator('[data-testid="prompt-workflow-option-none"]')
    ).not.toHaveAttribute('aria-pressed', 'true')
    await expect(
      quickDialog.locator('[data-testid="prompt-workflow-option-none"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-workflow-category-toggle-button-CategoryWorkflows"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-workflow-option-none"] .prompt-workflow-no-workflow-control[data-control="copy"]'
      )
    ).toBeVisible()
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-tree-workflow-prompt-workflow-first"] .prompt-tree-selection-control[data-control="copy"]'
      )
    ).toBeVisible()
    await quickDialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    // Copy with Workflow shows Copy's copied state once its dialog copies, then restores its own glyph.
    const copyWithWorkflowButton = promptEditor.getByTestId('prompt-copy-with-workflow-button')
    await expect(copyWithWorkflowButton).toHaveAttribute('aria-label', 'Copied')
    await expect(copyWithWorkflowButton.locator('svg')).toContainClass('lucide-clipboard-check')
    await expect(quickDialog).toBeHidden()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('First root Choose a workflow..')
    await expect(copyWithWorkflowButton).toHaveAttribute('aria-label', 'Copy with Workflow')
    await expect(copyWithWorkflowButton.locator('svg')).toContainClass('lucide-copy-layers')
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'First Root Workflow'
    )
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-workflow-prompt'))
      .toMatchObject({ workflows: [{ id: 'workflow-first' }] })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'select-workflow-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-workflow-button"]')
    ).toBeVisible()
  })

  // Copying an undecided prompt records No workflow, so its Copy without Workflow button becomes the standard Copy.
  test('copies without a workflow and turns into the standard Copy button', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Undecided prompt whose first copy makes the workflow decision. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    const copyButton = promptEditor.getByTestId('prompt-copy-button')
    const copyWithWorkflowButton = promptEditor.getByTestId('prompt-copy-with-workflow-button')

    await expect(copyButton).toHaveAttribute('aria-label', 'Copy without Workflow')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy-minus')
    await expect(copyWithWorkflowButton.locator('svg')).toContainClass('lucide-copy-layers')
    await copyButton.click()
    await expect.poll(() => readClipboardText(mainWindow)).toBe('Choose a workflow.')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-workflow-prompt'))
      .toMatchObject({ workflows: null, status: 'InProgress' })
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText('No workflow')
    // The copied feedback resets to the standard Copy glyph, and Copy with Workflow stays available.
    await expect(copyButton).toHaveAttribute('aria-label', 'Copy Task')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy')
    await expect(copyWithWorkflowButton).toBeVisible()
  })

  // The footer copy action applies the staged choice exactly like double-clicking it.
  test('selects the staged workflow and copies from the footer action', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Workflow', exact: true })

    // Categorized and explicit no-workflow choices must each copy their own output.
    for (const choice of [
      { option: 'prompt-tree-workflow-prompt-workflow-category', output: 'Category Choose a workflow..', workflows: [{ id: 'workflow-category' }] },
      { option: 'prompt-workflow-option-none', output: 'Choose a workflow.', workflows: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-workflow-button').click()
      await expect(dialog.locator('.cthulhuUiDialogFooter button')).toHaveText([
        'Cancel',
        'Set Workflow and Copy',
        'Set Workflow'
      ])
      await dialog.getByTestId(choice.option).click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      await dialog.getByTestId('prompt-workflow-confirm-and-copy-button').click()
      await expect(dialog).toBeHidden()
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-workflow-prompt')))
        .toMatchObject({ workflows: choice.workflows, status: 'InProgress' })
    }
  })

  // Real double-clicks verify copying and text selection before the selector unmounts.
  test('double-clicks workflow and no-workflow rows to select and copy without highlighting text', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Existing selection is deliberately different from the double-clicked choice. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    /** Normal selector retains single-click staging before the double-click shortcut. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Workflow', exact: true })

    // Root, categorized, and explicit no-workflow rows must all copy their own choice.
    for (const choice of [
      { option: 'prompt-tree-workflow-prompt-workflow-first', label: '.prompt-tree-prompt-label', output: 'First root Choose a workflow..', workflows: [{ id: 'workflow-first' }] },
      { option: 'prompt-tree-workflow-prompt-workflow-category', label: '.prompt-tree-prompt-label', output: 'Category Choose a workflow..', workflows: [{ id: 'workflow-category' }] },
      { option: 'prompt-workflow-option-none', label: 'strong', output: 'Choose a workflow.', workflows: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-workflow-button').click()
      await dialog.getByTestId('prompt-tree-workflow-prompt-workflow-second').click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      /** Row label receives the native double-click, where text highlighting would occur. */
      const label = dialog.getByTestId(choice.option).locator(choice.label)
      await label.evaluate((element) => {
        window.getSelection()!.removeAllRanges()
        ;(window as any).__workflowDoubleClickSelection = undefined
        // Capture before the row handler closes the dialog and removes its selected text.
        element.addEventListener('dblclick', () => {
          ;(window as any).__workflowDoubleClickSelection = window.getSelection()!.toString()
        }, { capture: true, once: true })
      })
      // Click inside the first word, including the full-width No workflow label.
      await label.dblclick({ position: { x: 6, y: 8 } })
      await expect(dialog).toBeHidden()
      expect(await mainWindow.evaluate(() => (window as any).__workflowDoubleClickSelection)).toBe('')
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-workflow-prompt')))
        .toMatchObject({ workflows: choice.workflows, status: 'InProgress' })
    }
  })

  test('virtualizes the complete workflow collection cards', async ({
    electronApp,
    testSetup
  }) => {
    const virtualLibraryPath = '/libraries/workflow-selection-virtual'
    const promptLibrary = createLibraryWithCollections(virtualLibraryPath, [
      {
        folderName: 'Prompts',
        displayName: 'Prompts',
        promptCollectionId: 'virtual-selection-prompts',
        prompts: [
          {
            id: 'virtual-selection-prompt',
            title: 'Virtual Selection',
            promptText: 'Choose from a long workflow collection.'
          }
        ]
      }
    ])
    const workflowLibrary = createLibraryWithWorkflowCollections(virtualLibraryPath, [
      {
        folderName: 'Workflows',
        displayName: 'Virtual Workflows',
        collectionId: 'virtual-selection-workflows',
        workflows: Array.from({ length: 60 }, (_value, index) => ({
          id: `virtual-workflow-${index + 1}`,
          title: `Virtual Workflow ${index + 1}`,
          workflowText: `Virtual ${index + 1} [[PROMPT_TEXT]]`
        }))
      }
    ])
    testSetup.setLibraryFixtures({
      ...promptLibrary,
      ...workflowLibrary
    })
    testSetup.selectLibraryFixture(virtualLibraryPath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('virtual-selection-prompt'))
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Workflow' })
    const virtualWindowSelector = '[data-testid="prompt-workflow-selection-tree"]'
    const spacerSelector = '[data-testid="prompt-workflow-selection-tree-spacer"]'
    const headerSelector =
      '[data-testid="prompt-workflow-base-collection-header-virtual-selection-workflows"]'
    const footerSelector =
      '[data-testid="prompt-workflow-base-collection-footer-virtual-selection-workflows"]'
    await expect(dialog.locator(headerSelector)).toBeVisible()
    await expect(dialog.locator(footerSelector)).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-workflow-prompt-virtual-workflow-1"]')).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-virtual-workflow-60"]')
    ).toHaveCount(0)

    const metrics = await mainWindow.evaluate(
      ({ virtualWindowSelector, spacerSelector }) => {
        const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
        const spacer = document.querySelector<HTMLElement>(spacerSelector)
        if (!virtualWindow || !spacer) return null
        return {
          innerHeight: window.innerHeight,
          viewportHeight: virtualWindow.clientHeight,
          spacerHeight: spacer.offsetHeight
        }
      },
      { virtualWindowSelector, spacerSelector }
    )
    expect(metrics).not.toBeNull()
    expect(
      Math.abs(
        (metrics?.viewportHeight ?? 0) -
          Math.min(metrics?.spacerHeight ?? 0, 470, (metrics?.innerHeight ?? 0) - 295)
      )
    ).toBeLessThanOrEqual(2)
    expect(metrics?.spacerHeight).toBeGreaterThan(metrics?.viewportHeight ?? 0)

    let overscannedWorkflowButtonTestId: string | null = null
    await expect
      .poll(async () => {
        overscannedWorkflowButtonTestId = await mainWindow.evaluate((virtualWindowSelector) => {
          const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
          if (!virtualWindow) return null
          const viewportBottom = virtualWindow.getBoundingClientRect().bottom
          const overscannedButton = Array.from(
            virtualWindow.querySelectorAll<HTMLButtonElement>(
              '[data-testid^="prompt-tree-workflow-prompt-virtual-workflow-"]'
            )
          ).find((button) => button.getBoundingClientRect().top > viewportBottom)
          return overscannedButton?.dataset.testid ?? null
        }, virtualWindowSelector)
        return overscannedWorkflowButtonTestId
      })
      .not.toBeNull()

    if (typeof overscannedWorkflowButtonTestId !== 'string') {
      throw new Error('Failed to resolve the lower workflow-tree overscan row')
    }

    const dialogGeometryBeforeOverscanFocus = await mainWindow.evaluate(() => {
      const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
      const dialog = document.querySelector<HTMLElement>('.promptWorkflowSelectionDialog')!
      const mainSurface = document.querySelector<HTMLElement>('.mainScreenSurface')!
      return {
        dialogLayerTop: dialogLayer.getBoundingClientRect().top,
        dialogTop: dialog.getBoundingClientRect().top,
        mainSurfaceTop: mainSurface.getBoundingClientRect().top,
        documentScrollTop: document.scrollingElement?.scrollTop ?? null
      }
    })

    await dialog
      .locator(`[data-testid="${overscannedWorkflowButtonTestId}"]`)
      .focus()

    await expect
      .poll(async () => {
        return await mainWindow.evaluate(() => {
          const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
          const dialog = document.querySelector<HTMLElement>('.promptWorkflowSelectionDialog')!
          const mainSurface = document.querySelector<HTMLElement>('.mainScreenSurface')!
          return {
            dialogLayerTop: dialogLayer.getBoundingClientRect().top,
            dialogTop: dialog.getBoundingClientRect().top,
            mainSurfaceTop: mainSurface.getBoundingClientRect().top,
            documentScrollTop: document.scrollingElement?.scrollTop ?? null
          }
        })
      })
      .toEqual(dialogGeometryBeforeOverscanFocus)

    await electronApp.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) throw new Error('Missing main window')
      window.setSize(800, 600)
    })
    await expect
      .poll(() =>
        mainWindow.evaluate(({ virtualWindowSelector, spacerSelector }) => {
          const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
          const spacer = document.querySelector<HTMLElement>(spacerSelector)
          if (!virtualWindow || !spacer) return Number.POSITIVE_INFINITY
          return Math.abs(
            virtualWindow.clientHeight -
              Math.min(spacer.offsetHeight, 470, window.innerHeight - 295)
          )
        }, { virtualWindowSelector, spacerSelector })
      )
      .toBeLessThanOrEqual(2)

    const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(virtualWindowSelector)
    await testHelpers.scrollVirtualWindowTo(virtualWindowSelector, scrollHeight)
    await expect(
      dialog.locator('[data-testid="prompt-tree-workflow-prompt-virtual-workflow-60"]')
    ).toBeVisible()
    await expect(dialog.locator(headerSelector)).toHaveCount(0)
    await expect(dialog.locator(footerSelector)).toBeVisible()
  })

  test('copies with the current workflow draft and ignores it after its token is removed', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createWorkflowSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-workflow-prompt'))
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Workflow' })
    await dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]').click()
    await dialog.locator('[data-testid="prompt-workflow-confirm-button"]').click()

    await testHelpers.navigateToPromptCollections('First Workflows')
    const workflowEditorSelector = promptEditorSelector('workflow-first')
    await waitForMonacoEditor(mainWindow, workflowEditorSelector)
    await focusMonacoEditor(mainWindow, workflowEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft [[PROMPT_TEXT]] wrapper')
    await expect.poll(() => getMonacoEditorText(mainWindow, workflowEditorSelector)).toBe(
      'Draft [[PROMPT_TEXT]] wrapper'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('select-workflow-prompt'))
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Draft Choose a workflow. wrapper')

    await testHelpers.navigateToPromptCollections('First Workflows')
    await focusMonacoEditor(mainWindow, workflowEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft without a token')
    await expect.poll(() => getMonacoEditorText(mainWindow, workflowEditorSelector)).toBe(
      'Draft without a token'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Choose a workflow.')
    await expect(promptEditor.locator('.prompt-editor-metadata-workflow')).toHaveText(
      'First Root Workflow'
    )
    await promptEditor.locator('[data-testid="prompt-workflow-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-tree-workflow-prompt-workflow-first"]')).toHaveCount(
      0
    )
    expect(await readRecord(electronApp, 'prompt', 'select-workflow-prompt')).toMatchObject({ workflows: [{ id: 'workflow-first' }] })
  })
})
