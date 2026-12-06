import { readOrder, readRecord } from '../helpers/WorkspaceDatabaseHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createWorkspaceWithCollections,
  createWorkspaceWithTemplateCollections
} from '../fixtures/WorkspaceFixtures'
import { promptEditorSelector } from '../helpers/PromptCollectionSelectors'
import { stubClipboard, readClipboardText } from '../helpers/ClipboardHelpers'
import {
  focusMonacoEditor,
  getMonacoEditorText,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'
import { getPromptEditorIds } from '../helpers/PromptCollectionHelpers'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { seedWorkspaceState } from '../helpers/UserPersistenceHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const WORKSPACE_PATH = '/ws/template-selection'
const PROMPT_COLLECTION_ID = 'selection-prompts'
const SECOND_TEMPLATE_COLLECTION_ID = 'selection-templates-second'
const FIRST_TEMPLATE_COLLECTION_ID = 'selection-templates-first'
const TEMPLATE_CATEGORY_ID = 'selection-templates-category'
const EMPTY_TEMPLATE_COLLECTION_ID = 'selection-templates-empty'
const UNUSABLE_CATEGORY_ID = 'selection-templates-unusable-category'

type TemplateIndicatorColorToken =
  | '--ui-muted-text'
  | '--ui-secondary-text'
  | '--ui-normal-text'

const readPromptOrderIds = async (electronApp: any): Promise<string[]> => {
  const order = await readOrder(electronApp, PROMPT_COLLECTION_ID) as {
    categories: Array<{ entries: Array<{ kind: 'prompt' | 'template'; id: string }> }>
  }
  return order.categories.flatMap(({ entries }) =>
    entries.flatMap((entry) => (entry.kind === 'prompt' ? [entry.id] : []))
  )
}

const expectTemplateIndicator = async (
  promptEditor: any,
  state: 'not-selected' | 'no-template' | 'selected',
  colorToken: TemplateIndicatorColorToken
) => {
  const indicator = promptEditor.locator('.prompt-editor-metadata-template')
  await expect(indicator).toHaveAttribute('data-template-state', state)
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

const createTemplateSelectionWorkspace = (): Record<string, string | null> => {
  const promptWorkspace = createWorkspaceWithCollections(WORKSPACE_PATH, [
    {
      folderName: 'Prompts',
      displayName: 'Prompts',
      promptCollectionId: PROMPT_COLLECTION_ID,
      prompts: [
        {
          id: 'select-template-prompt',
          title: 'Select Template',
          promptText: 'Choose a template.'
        },
        {
          id: 'stale-template-prompt',
          title: 'Stale Template',
          promptText: 'Keep the missing selection.',
          templates: [{ id: 'deleted-template' }]
        },
        {
          id: 'no-template-prompt',
          title: 'Explicit No Template',
          promptText: 'Copy without a template.',
          templates: null
        },
        {
          id: 'multi-template-prompt',
          title: 'Multiple Templates',
          promptText: 'Copy with several templates.',
          templates: [
            { id: 'deleted-template' },
            { id: 'template-second' },
            { id: 'deleted-template-after' },
            { id: 'template-second' },
            { id: 'template-category' }
          ]
        }
      ]
    }
  ])
  const templateWorkspace = createWorkspaceWithTemplateCollections(WORKSPACE_PATH, [
    {
      folderName: 'Second',
      displayName: 'Second Templates',
      collectionId: SECOND_TEMPLATE_COLLECTION_ID,
      templates: [
        {
          id: 'template-second',
          title: 'Second Root Template',
          templateText: 'Second root [[PROMPT_TEXT]].'
        },
        {
          id: 'template-invalid',
          title: 'Invalid Template',
          templateText: 'No prompt insertion point.'
        }
      ]
    },
    {
      folderName: 'First',
      displayName: 'First Templates',
      collectionId: FIRST_TEMPLATE_COLLECTION_ID,
      templates: [
        {
          id: 'template-first',
          title: 'First Root Template',
          templateText: 'First root [[PROMPT_TEXT]].'
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Templates',
          categoryId: TEMPLATE_CATEGORY_ID,
          templates: [
            {
              id: 'template-category',
              title: 'Category Template',
              templateText: 'Category [[PROMPT_TEXT]].'
            }
          ]
        },
        {
          categoryName: 'UnusableCategory',
          displayName: 'Unusable Category Templates',
          categoryId: UNUSABLE_CATEGORY_ID,
          templates: [
            {
              id: 'template-unusable-category',
              title: 'Unusable Category Template',
              templateText: 'No prompt insertion point.'
            }
          ]
        }
      ]
    },
    {
      folderName: 'Empty',
      displayName: 'Empty Templates',
      collectionId: EMPTY_TEMPLATE_COLLECTION_ID
    }
  ])
  return { ...promptWorkspace, ...templateWorkspace }
}

describe('Prompt template selection', () => {
  test('stages one template selection while preserving multi-template data', async ({
    electronApp,
    testSetup
  }) => {
    await seedWorkspaceState(electronApp, createDeterministicId(WORKSPACE_PATH), 'collection-order', createDeterministicId(`${WORKSPACE_PATH}:DefaultProject`), {
      entries: [SECOND_TEMPLATE_COLLECTION_ID, FIRST_TEMPLATE_COLLECTION_ID, EMPTY_TEMPLATE_COLLECTION_ID, PROMPT_COLLECTION_ID].map((id) => ({ kind: 'collection', id }))
    })
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-select-template-prompt"]')
    ).not.toHaveCSS('cursor', 'pointer')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    const stalePromptEditor = mainWindow.locator(promptEditorSelector('stale-template-prompt'))
    const noTemplatePromptEditor = mainWindow.locator(
      promptEditorSelector('no-template-prompt')
    )
    const multiTemplatePromptEditor = mainWindow.locator(
      promptEditorSelector('multi-template-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Not selected'
    )
    await expect(stalePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'No template'
    )
    await expect(noTemplatePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'No template'
    )
    await expect(multiTemplatePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Second Root Template + 2 More'
    )
    await expectTemplateIndicator(promptEditor, 'not-selected', '--ui-secondary-text')
    await expectTemplateIndicator(stalePromptEditor, 'no-template', '--ui-muted-text')
    await expectTemplateIndicator(noTemplatePromptEditor, 'no-template', '--ui-muted-text')
    expect(
      await promptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy without Template', 'Copy with Template', 'Set Template', 'Add attached note', 'Open in editor'])
    expect(
      await stalePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Template', 'Set Template', 'Add attached note', 'Open in editor'])
    expect(
      await noTemplatePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Template', 'Set Template', 'Add attached note', 'Open in editor'])
    expect(
      await multiTemplatePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Template', 'Set Template', 'Add attached note', 'Open in editor'])

    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Template' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Choose one template, or use the task exactly as written. Double-click an option to set it and copy the task.'
    )
    expect(Math.abs((await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.width - 580)).toBeLessThanOrEqual(2)
    const firstBaseCollectionHeader = dialog.locator('.prompt-template-base-collection-header').first()
    const firstBaseCollectionHeaderSpacer = dialog
      .locator('.prompt-template-base-collection-header-spacer')
      .first()
    const firstBaseCollectionContentRow = dialog
      .locator('.prompt-template-base-collection-content-row')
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
    await expect(dialog.locator('.prompt-template-base-collection-name')).toHaveText([
      'Second Templates',
      'First Templates'
    ])
    await expect(dialog.locator('.sidebarPromptTreeSettingsLabel')).toHaveText([
      'Second Root Template',
      'First Root Template',
      'Category Template'
    ])
    await expect(dialog.locator('.sidebarPromptTreeCategoryLabel')).toHaveText([
      'Category Templates'
    ])
    await expect(
      dialog.locator(`[data-testid="prompt-template-base-collection-header-${EMPTY_TEMPLATE_COLLECTION_ID}"]`)
    ).toHaveCount(0)
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-template-category-toggle-button-UnusableCategoryTemplates"]'
      )
    ).toHaveCount(0)
    // Select-mode options keep the arrow because choosing the selected option again does nothing.
    await expect(dialog.locator('[data-testid="prompt-template-option-none"]')).toHaveCSS(
      'cursor',
      'default'
    )
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog
        .locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
        .locator('.sidebarPromptTreeCategoryIcon')
    ).toBeVisible()
    await expect(
      dialog.locator('.prompt-template-base-collection-header .prompt-template-base-collection-icon')
    ).toHaveCount(2)
    await expect(
      dialog.locator('.prompt-template-base-collection-header .sidebarPromptTreeChevronWrap')
    ).toHaveCount(0)
    await expect(
      dialog.locator('[data-testid="prompt-template-option-none"] .sidebarPromptTreeCategoryIcon')
    ).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-template-prompt-template-invalid"]')).toHaveCount(
      0
    )
    await expect(dialog.locator('[data-testid="prompt-template-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(
      dialog.locator(
        '[data-testid="prompt-template-option-none"] .prompt-template-no-template-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-template-prompt-template-first"] .prompt-tree-selection-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(dialog.locator('.prompt-template-tree-label')).toHaveText('Template Library')

    const templateTree = dialog.locator('[data-testid="prompt-template-selection-tree"]')
    const templateTreeSpacer = dialog.locator(
      '[data-testid="prompt-template-selection-tree-spacer"]'
    )
    await expect
      .poll(async () => {
        const treeBox = await templateTree.boundingBox()
        const spacerBox = await templateTreeSpacer.boundingBox()
        return Math.abs((treeBox?.height ?? 0) - (spacerBox?.height ?? 0))
      })
      .toBeLessThanOrEqual(2)
    const expandedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const expandedTreeHeight = (await templateTree.boundingBox())!.height

    await dialog
      .locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveCount(0)
    await expect
      .poll(async () => (await templateTree.boundingBox())?.height ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(expandedTreeHeight)
    const collapsedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const collapsedTreeHeight = (await templateTree.boundingBox())!.height
    expect(
      Math.abs(
        expandedDialogHeight - collapsedDialogHeight - (expandedTreeHeight - collapsedTreeHeight)
      )
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(collapsedTreeHeight - (await templateTreeSpacer.boundingBox())!.height)
    ).toBeLessThanOrEqual(2)

    await dialog
      .locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await noTemplatePromptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-template-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'no-template-prompt'))?.templates
    ).toBeNull()
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()

    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]').click()
    await expect(dialog).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    expect(await readRecord(electronApp, 'prompt', 'select-template-prompt')).not.toHaveProperty('templates')
    await dialog.locator('[data-testid="prompt-template-confirm-button"]').click()
    await expect(dialog).toBeHidden()
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Category Template'
    )
    await expectTemplateIndicator(promptEditor, 'selected', '--ui-normal-text')
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-template-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-template-prompt'))
      .toMatchObject({ templates: [{ id: 'template-category' }] })

    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('[data-testid="prompt-template-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'select-template-prompt'))?.templates
    ).toEqual([{ id: 'template-category' }])
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    await dialog
      .locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toBeVisible()
    await dialog.locator('[data-testid="prompt-template-option-none"]').click()
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="prompt-template-confirm-button"]').click()
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText('No template')
    await expectTemplateIndicator(promptEditor, 'no-template', '--ui-muted-text')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-template-prompt'))
      .toMatchObject({ templates: null })

    await stalePromptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-template-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    await mainWindow.locator('.cthulhuUiDialogLayer').click({ position: { x: 2, y: 2 } })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    expect(await readRecord(electronApp, 'prompt', 'stale-template-prompt')).toMatchObject({ templates: [{ id: 'deleted-template' }] })
    expect(await readRecord(electronApp, 'prompt', 'stale-template-prompt')).not.toHaveProperty('templateId')
    expect(await readRecord(electronApp, 'prompt', 'no-template-prompt')).not.toHaveProperty('templateId')
    await stalePromptEditor.locator('[data-testid="prompt-template-button"]').click()
    await dialog.locator('[data-testid="prompt-template-confirm-button"]').click()
    await expect
      .poll(
        async () => (await readRecord(electronApp, 'prompt', 'stale-template-prompt'))?.templates
      )
      .toBeNull()

    await multiTemplatePromptEditor.locator('[data-testid="prompt-template-button"]').click()
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    await mainWindow.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-template-prompt'))?.templates
    ).toEqual([
      { id: 'deleted-template' },
      { id: 'template-second' },
      { id: 'deleted-template-after' },
      { id: 'template-second' },
      { id: 'template-category' }
    ])

    await multiTemplatePromptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-category"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-template-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-template-confirm-button"]').click()
    await expect(multiTemplatePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Second Root Template'
    )
    await expect
      .poll(
        async () =>
          (await readRecord(electronApp, 'prompt', 'multi-template-prompt'))?.templates
      )
      .toEqual([{ id: 'template-second' }])

    await testHelpers.navigateToPromptCollections('First Templates')
    const templateEditor = mainWindow.locator(promptEditorSelector('template-first'))
    await expect(templateEditor.locator('[data-testid="prompt-template-button"]')).toHaveCount(0)
    await expect(
      templateEditor.locator('[data-testid="prompt-copy-with-template-button"]')
    ).toHaveCount(0)
    await expect(templateEditor.locator('.prompt-editor-metadata-template')).toHaveCount(0)
  })

  test('copies prompts after a template decision and quick-selects before copying', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)

    const initialPromptOrder = [
      'select-template-prompt',
      'stale-template-prompt',
      'no-template-prompt',
      'multi-template-prompt'
    ]
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    const noTemplatePromptEditor = mainWindow.locator(
      promptEditorSelector('no-template-prompt')
    )
    const multiTemplatePromptEditor = mainWindow.locator(
      promptEditorSelector('multi-template-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Not selected'
    )
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy without Template')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-template-button"]')
    ).toBeVisible()
    expect(await readRecord(electronApp, 'prompt', 'select-template-prompt')).not.toHaveProperty('templates')

    await multiTemplatePromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Category Second root Second root Copy with several templates....')
    await expect(multiTemplatePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'Second Root Template + 2 More'
    )
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-template-prompt'))?.templates
    ).toEqual([
      { id: 'deleted-template' },
      { id: 'template-second' },
      { id: 'deleted-template-after' },
      { id: 'template-second' },
      { id: 'template-category' }
    ])
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await noTemplatePromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Copy without a template.')
    await expect(noTemplatePromptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'No template'
    )
    await expect(
      noTemplatePromptEditor.locator('[data-testid="prompt-copy-with-template-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'no-template-prompt'))
      .toMatchObject({ templates: null })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'no-template-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await promptEditor.locator('[data-testid="prompt-copy-with-template-button"]').click()
    const quickDialog = mainWindow.getByRole('dialog', { name: 'Copy with Template' })
    await expect(quickDialog).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Click a template to set it and copy this task.'
    )
    await expect(
      quickDialog.locator('[data-testid="prompt-template-confirm-and-copy-button"]')
    ).toHaveCount(0)
    await expect(
      quickDialog.locator('[data-testid="prompt-template-option-none"]')
    ).not.toHaveAttribute('aria-pressed', 'true')
    await expect(
      quickDialog.locator('[data-testid="prompt-template-option-none"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-template-category-toggle-button-CategoryTemplates"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-template-option-none"] .prompt-template-no-template-control[data-control="copy"]'
      )
    ).toBeVisible()
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-tree-template-prompt-template-first"] .prompt-tree-selection-control[data-control="copy"]'
      )
    ).toBeVisible()
    await quickDialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    // Copy with Template shows Copy's copied state once its dialog copies, then restores its own glyph.
    const copyWithTemplateButton = promptEditor.getByTestId('prompt-copy-with-template-button')
    await expect(copyWithTemplateButton).toHaveAttribute('aria-label', 'Copied')
    await expect(copyWithTemplateButton.locator('svg')).toContainClass('lucide-clipboard-check')
    await expect(quickDialog).toBeHidden()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('First root Choose a template..')
    await expect(copyWithTemplateButton).toHaveAttribute('aria-label', 'Copy with Template')
    await expect(copyWithTemplateButton.locator('svg')).toContainClass('lucide-copy-layers')
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'First Root Template'
    )
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-template-prompt'))
      .toMatchObject({ templates: [{ id: 'template-first' }] })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'select-template-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-template-button"]')
    ).toBeVisible()
  })

  // Copying an undecided prompt records No template, so its Copy without Template button becomes the standard Copy.
  test('copies without a template and turns into the standard Copy button', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Undecided prompt whose first copy makes the template decision. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    const copyButton = promptEditor.getByTestId('prompt-copy-button')
    const copyWithTemplateButton = promptEditor.getByTestId('prompt-copy-with-template-button')

    await expect(copyButton).toHaveAttribute('aria-label', 'Copy without Template')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy-minus')
    await expect(copyWithTemplateButton.locator('svg')).toContainClass('lucide-copy-layers')
    await copyButton.click()
    await expect.poll(() => readClipboardText(mainWindow)).toBe('Choose a template.')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-template-prompt'))
      .toMatchObject({ templates: null, status: 'InProgress' })
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText('No template')
    // The copied feedback resets to the standard Copy glyph, and Copy with Template stays available.
    await expect(copyButton).toHaveAttribute('aria-label', 'Copy Task')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy')
    await expect(copyWithTemplateButton).toBeVisible()
  })

  // The footer copy action applies the staged choice exactly like double-clicking it.
  test('selects the staged template and copies from the footer action', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Template', exact: true })

    // Categorized and explicit no-template choices must each copy their own output.
    for (const choice of [
      { option: 'prompt-tree-template-prompt-template-category', output: 'Category Choose a template..', templates: [{ id: 'template-category' }] },
      { option: 'prompt-template-option-none', output: 'Choose a template.', templates: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-template-button').click()
      await expect(dialog.locator('.cthulhuUiDialogFooter button')).toHaveText([
        'Cancel',
        'Set Template and Copy',
        'Set Template'
      ])
      await dialog.getByTestId(choice.option).click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      await dialog.getByTestId('prompt-template-confirm-and-copy-button').click()
      await expect(dialog).toBeHidden()
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-template-prompt')))
        .toMatchObject({ templates: choice.templates, status: 'InProgress' })
    }
  })

  // Real double-clicks verify copying and text selection before the selector unmounts.
  test('double-clicks template and no-template rows to select and copy without highlighting text', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Existing selection is deliberately different from the double-clicked choice. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    /** Normal selector retains single-click staging before the double-click shortcut. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Template', exact: true })

    // Root, categorized, and explicit no-template rows must all copy their own choice.
    for (const choice of [
      { option: 'prompt-tree-template-prompt-template-first', label: '.prompt-tree-prompt-label', output: 'First root Choose a template..', templates: [{ id: 'template-first' }] },
      { option: 'prompt-tree-template-prompt-template-category', label: '.prompt-tree-prompt-label', output: 'Category Choose a template..', templates: [{ id: 'template-category' }] },
      { option: 'prompt-template-option-none', label: 'strong', output: 'Choose a template.', templates: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-template-button').click()
      await dialog.getByTestId('prompt-tree-template-prompt-template-second').click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      /** Row label receives the native double-click, where text highlighting would occur. */
      const label = dialog.getByTestId(choice.option).locator(choice.label)
      await label.evaluate((element) => {
        window.getSelection()!.removeAllRanges()
        ;(window as any).__templateDoubleClickSelection = undefined
        // Capture before the row handler closes the dialog and removes its selected text.
        element.addEventListener('dblclick', () => {
          ;(window as any).__templateDoubleClickSelection = window.getSelection()!.toString()
        }, { capture: true, once: true })
      })
      // Click inside the first word, including the full-width No template label.
      await label.dblclick({ position: { x: 6, y: 8 } })
      await expect(dialog).toBeHidden()
      expect(await mainWindow.evaluate(() => (window as any).__templateDoubleClickSelection)).toBe('')
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-template-prompt')))
        .toMatchObject({ templates: choice.templates, status: 'InProgress' })
    }
  })

  test('virtualizes the complete template library collection cards', async ({
    electronApp,
    testSetup
  }) => {
    const virtualWorkspacePath = '/ws/template-selection-virtual'
    const promptWorkspace = createWorkspaceWithCollections(virtualWorkspacePath, [
      {
        folderName: 'Prompts',
        displayName: 'Prompts',
        promptCollectionId: 'virtual-selection-prompts',
        prompts: [
          {
            id: 'virtual-selection-prompt',
            title: 'Virtual Selection',
            promptText: 'Choose from a long template library.'
          }
        ]
      }
    ])
    const templateWorkspace = createWorkspaceWithTemplateCollections(virtualWorkspacePath, [
      {
        folderName: 'Templates',
        displayName: 'Virtual Templates',
        collectionId: 'virtual-selection-templates',
        templates: Array.from({ length: 60 }, (_value, index) => ({
          id: `virtual-template-${index + 1}`,
          title: `Virtual Template ${index + 1}`,
          templateText: `Virtual ${index + 1} [[PROMPT_TEXT]]`
        }))
      }
    ])
    testSetup.setWorkspaceFixtures({
      ...promptWorkspace,
      ...templateWorkspace
    })
    testSetup.selectWorkspaceFixture(virtualWorkspacePath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('virtual-selection-prompt'))
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Template' })
    const virtualWindowSelector = '[data-testid="prompt-template-selection-tree"]'
    const spacerSelector = '[data-testid="prompt-template-selection-tree-spacer"]'
    const headerSelector =
      '[data-testid="prompt-template-base-collection-header-virtual-selection-templates"]'
    const footerSelector =
      '[data-testid="prompt-template-base-collection-footer-virtual-selection-templates"]'
    await expect(dialog.locator(headerSelector)).toBeVisible()
    await expect(dialog.locator(footerSelector)).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-template-prompt-virtual-template-1"]')).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-template-prompt-virtual-template-60"]')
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

    let overscannedTemplateButtonTestId: string | null = null
    await expect
      .poll(async () => {
        overscannedTemplateButtonTestId = await mainWindow.evaluate((virtualWindowSelector) => {
          const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
          if (!virtualWindow) return null
          const viewportBottom = virtualWindow.getBoundingClientRect().bottom
          const overscannedButton = Array.from(
            virtualWindow.querySelectorAll<HTMLButtonElement>(
              '[data-testid^="prompt-tree-template-prompt-virtual-template-"]'
            )
          ).find((button) => button.getBoundingClientRect().top > viewportBottom)
          return overscannedButton?.dataset.testid ?? null
        }, virtualWindowSelector)
        return overscannedTemplateButtonTestId
      })
      .not.toBeNull()

    if (typeof overscannedTemplateButtonTestId !== 'string') {
      throw new Error('Failed to resolve the lower template-tree overscan row')
    }

    const dialogGeometryBeforeOverscanFocus = await mainWindow.evaluate(() => {
      const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
      const dialog = document.querySelector<HTMLElement>('.promptTemplateSelectionDialog')!
      const mainSurface = document.querySelector<HTMLElement>('.mainScreenSurface')!
      return {
        dialogLayerTop: dialogLayer.getBoundingClientRect().top,
        dialogTop: dialog.getBoundingClientRect().top,
        mainSurfaceTop: mainSurface.getBoundingClientRect().top,
        documentScrollTop: document.scrollingElement?.scrollTop ?? null
      }
    })

    await dialog
      .locator(`[data-testid="${overscannedTemplateButtonTestId}"]`)
      .focus()

    await expect
      .poll(async () => {
        return await mainWindow.evaluate(() => {
          const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
          const dialog = document.querySelector<HTMLElement>('.promptTemplateSelectionDialog')!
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
      dialog.locator('[data-testid="prompt-tree-template-prompt-virtual-template-60"]')
    ).toBeVisible()
    await expect(dialog.locator(headerSelector)).toHaveCount(0)
    await expect(dialog.locator(footerSelector)).toBeVisible()
  })

  test('copies with the current template draft and ignores it after its token is removed', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(createTemplateSelectionWorkspace())
    testSetup.selectWorkspaceFixture(WORKSPACE_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    expect((await testHelpers.setupWorkspaceViaUI()).workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-template-prompt'))
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Template' })
    await dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]').click()
    await dialog.locator('[data-testid="prompt-template-confirm-button"]').click()

    await testHelpers.navigateToPromptCollections('First Templates')
    const templateEditorSelector = promptEditorSelector('template-first')
    await waitForMonacoEditor(mainWindow, templateEditorSelector)
    await focusMonacoEditor(mainWindow, templateEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft [[PROMPT_TEXT]] wrapper')
    await expect.poll(() => getMonacoEditorText(mainWindow, templateEditorSelector)).toBe(
      'Draft [[PROMPT_TEXT]] wrapper'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('select-template-prompt'))
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Draft Choose a template. wrapper')

    await testHelpers.navigateToPromptCollections('First Templates')
    await focusMonacoEditor(mainWindow, templateEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft without a token')
    await expect.poll(() => getMonacoEditorText(mainWindow, templateEditorSelector)).toBe(
      'Draft without a token'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Choose a template.')
    await expect(promptEditor.locator('.prompt-editor-metadata-template')).toHaveText(
      'First Root Template'
    )
    await promptEditor.locator('[data-testid="prompt-template-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-tree-template-prompt-template-first"]')).toHaveCount(
      0
    )
    expect(await readRecord(electronApp, 'prompt', 'select-template-prompt')).toMatchObject({ templates: [{ id: 'template-first' }] })
  })
})
