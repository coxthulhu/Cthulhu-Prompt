import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithInstructionSetCollections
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

const LIBRARY_PATH = '/libraries/instruction-set-selection'
const PROMPT_COLLECTION_ID = 'selection-prompts'
const SECOND_INSTRUCTION_SET_COLLECTION_ID = 'selection-instruction-sets-second'
const FIRST_INSTRUCTION_SET_COLLECTION_ID = 'selection-instruction-sets-first'
const INSTRUCTION_SET_CATEGORY_ID = 'selection-instruction-sets-category'
const EMPTY_INSTRUCTION_SET_COLLECTION_ID = 'selection-instruction-sets-empty'
const UNUSABLE_CATEGORY_ID = 'selection-instruction-sets-unusable-category'

type InstructionSetIndicatorColorToken =
  | '--ui-muted-text'
  | '--ui-secondary-text'
  | '--ui-normal-text'

const readPromptOrderIds = async (electronApp: any): Promise<string[]> => {
  const order = await readOrder(electronApp, PROMPT_COLLECTION_ID) as {
    categories: Array<{ entries: Array<{ kind: 'prompt' | 'instructionSet'; id: string }> }>
  }
  return order.categories.flatMap(({ entries }) =>
    entries.flatMap((entry) => (entry.kind === 'prompt' ? [entry.id] : []))
  )
}

const expectInstructionSetIndicator = async (
  promptEditor: any,
  state: 'not-selected' | 'no-instruction-set' | 'selected',
  colorToken: InstructionSetIndicatorColorToken
) => {
  const indicator = promptEditor.locator('.prompt-editor-metadata-instruction-set')
  await expect(indicator).toHaveAttribute('data-instruction-set-state', state)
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

const createInstructionSetSelectionLibrary = (): Record<string, string | null> => {
  const promptLibrary = createLibraryWithCollections(LIBRARY_PATH, [
    {
      folderName: 'Prompts',
      displayName: 'Prompts',
      promptCollectionId: PROMPT_COLLECTION_ID,
      prompts: [
        {
          id: 'select-instruction-set-prompt',
          title: 'Select Instruction Set',
          promptText: 'Choose an instruction set.'
        },
        {
          id: 'stale-instruction-set-prompt',
          title: 'Stale Instruction Set',
          promptText: 'Keep the missing selection.',
          instructionSets: [{ id: 'deleted-instruction-set' }]
        },
        {
          id: 'no-instruction-set-prompt',
          title: 'Explicit No Instruction Set',
          promptText: 'Copy without an instruction set.',
          instructionSets: null
        },
        {
          id: 'multi-instruction-set-prompt',
          title: 'Multiple Instruction Sets',
          promptText: 'Copy with several instruction sets.',
          instructionSets: [
            { id: 'deleted-instruction-set' },
            { id: 'instruction-set-second' },
            { id: 'deleted-instruction-set-after' },
            { id: 'instruction-set-second' },
            { id: 'instruction-set-category' }
          ]
        }
      ]
    }
  ])
  const instructionSetLibrary = createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
    {
      folderName: 'Second',
      displayName: 'Second Instruction Sets',
      collectionId: SECOND_INSTRUCTION_SET_COLLECTION_ID,
      instructionSets: [
        {
          id: 'instruction-set-second',
          title: 'Second Root Instruction Set',
          instructionSetText: 'Second root [[PROMPT_TEXT]].'
        },
        {
          id: 'instruction-set-invalid',
          title: 'Invalid Instruction Set',
          instructionSetText: 'No prompt insertion point.'
        }
      ]
    },
    {
      folderName: 'First',
      displayName: 'First Instruction Sets',
      collectionId: FIRST_INSTRUCTION_SET_COLLECTION_ID,
      instructionSets: [
        {
          id: 'instruction-set-first',
          title: 'First Root Instruction Set',
          instructionSetText: 'First root [[PROMPT_TEXT]].'
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Instruction Sets',
          categoryId: INSTRUCTION_SET_CATEGORY_ID,
          instructionSets: [
            {
              id: 'instruction-set-category',
              title: 'Category Instruction Set',
              instructionSetText: 'Category [[PROMPT_TEXT]].'
            }
          ]
        },
        {
          categoryName: 'UnusableCategory',
          displayName: 'Unusable Category Instruction Sets',
          categoryId: UNUSABLE_CATEGORY_ID,
          instructionSets: [
            {
              id: 'instruction-set-unusable-category',
              title: 'Unusable Category Instruction Set',
              instructionSetText: 'No prompt insertion point.'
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
  return { ...promptLibrary, ...instructionSetLibrary }
}

describe('Instruction set selection', () => {
  test('stages one instruction set selection while preserving multi-instruction-set data', async ({
    electronApp,
    testSetup
  }) => {
    await seedLibraryState(electronApp, createDeterministicId(LIBRARY_PATH), 'collection-order', createDeterministicId(`${LIBRARY_PATH}:DefaultProject`), {
      entries: [SECOND_INSTRUCTION_SET_COLLECTION_ID, FIRST_INSTRUCTION_SET_COLLECTION_ID, EMPTY_INSTRUCTION_SET_COLLECTION_ID, PROMPT_COLLECTION_ID].map((id) => ({ kind: 'collection', id }))
    })
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-select-instruction-set-prompt"]')
    ).not.toHaveCSS('cursor', 'pointer')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    const stalePromptEditor = mainWindow.locator(promptEditorSelector('stale-instruction-set-prompt'))
    const noInstructionSetPromptEditor = mainWindow.locator(
      promptEditorSelector('no-instruction-set-prompt')
    )
    const multiInstructionSetPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-instruction-set-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Not selected'
    )
    await expect(stalePromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'No instruction set'
    )
    await expect(noInstructionSetPromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'No instruction set'
    )
    await expect(multiInstructionSetPromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Second Root Instruction Set + 2 More'
    )
    await expectInstructionSetIndicator(promptEditor, 'not-selected', '--ui-secondary-text')
    await expectInstructionSetIndicator(stalePromptEditor, 'no-instruction-set', '--ui-muted-text')
    await expectInstructionSetIndicator(noInstructionSetPromptEditor, 'no-instruction-set', '--ui-muted-text')
    expect(
      await promptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy without Instruction Set', 'Copy with Instruction Set', 'Set Instructions', 'Add attached note', 'Open in editor'])
    expect(
      await stalePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Instruction Set', 'Set Instructions', 'Add attached note', 'Open in editor'])
    expect(
      await noInstructionSetPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Instruction Set', 'Set Instructions', 'Add attached note', 'Open in editor'])
    expect(
      await multiInstructionSetPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Instruction Set', 'Set Instructions', 'Add attached note', 'Open in editor'])

    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Choose one instruction set, or use the task exactly as written. Double-click an option to set it and copy the task.'
    )
    expect(Math.abs((await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.width - 580)).toBeLessThanOrEqual(2)
    const firstBaseCollectionHeader = dialog.locator('.prompt-instruction-set-base-collection-header').first()
    const firstBaseCollectionHeaderSpacer = dialog
      .locator('.prompt-instruction-set-base-collection-header-spacer')
      .first()
    const firstBaseCollectionContentRow = dialog
      .locator('.prompt-instruction-set-base-collection-content-row')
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
    await expect(dialog.locator('.prompt-instruction-set-base-collection-name')).toHaveText([
      'Second Instruction Sets',
      'First Instruction Sets'
    ])
    await expect(dialog.locator('.sidebarPromptTreeSettingsLabel')).toHaveText([
      'Second Root Instruction Set',
      'First Root Instruction Set',
      'Category Instruction Set'
    ])
    await expect(dialog.locator('.sidebarPromptTreeCategoryLabel')).toHaveText([
      'Category Instruction Sets'
    ])
    await expect(
      dialog.locator(`[data-testid="prompt-instruction-set-base-collection-header-${EMPTY_INSTRUCTION_SET_COLLECTION_ID}"]`)
    ).toHaveCount(0)
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-instruction-set-category-toggle-button-UnusableCategoryInstructionSets"]'
      )
    ).toHaveCount(0)
    // Select-mode options keep the arrow because choosing the selected option again does nothing.
    await expect(dialog.locator('[data-testid="prompt-instruction-set-option-none"]')).toHaveCSS(
      'cursor',
      'default'
    )
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog
        .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
        .locator('.sidebarPromptTreeCategoryIcon')
    ).toBeVisible()
    await expect(
      dialog.locator('.prompt-instruction-set-base-collection-header .prompt-instruction-set-base-collection-icon')
    ).toHaveCount(2)
    await expect(
      dialog.locator('.prompt-instruction-set-base-collection-header .sidebarPromptTreeChevronWrap')
    ).toHaveCount(0)
    await expect(
      dialog.locator('[data-testid="prompt-instruction-set-option-none"] .sidebarPromptTreeCategoryIcon')
    ).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-invalid"]')).toHaveCount(
      0
    )
    await expect(dialog.locator('[data-testid="prompt-instruction-set-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(
      dialog.locator(
        '[data-testid="prompt-instruction-set-option-none"] .prompt-instruction-set-no-instruction-set-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"] .prompt-tree-selection-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(dialog.locator('.prompt-instruction-set-tree-label')).toHaveText('Instruction Set Collections')

    const instructionSetTree = dialog.locator('[data-testid="prompt-instruction-set-selection-tree"]')
    const instructionSetTreeSpacer = dialog.locator(
      '[data-testid="prompt-instruction-set-selection-tree-spacer"]'
    )
    await expect
      .poll(async () => {
        const treeBox = await instructionSetTree.boundingBox()
        const spacerBox = await instructionSetTreeSpacer.boundingBox()
        return Math.abs((treeBox?.height ?? 0) - (spacerBox?.height ?? 0))
      })
      .toBeLessThanOrEqual(2)
    const expandedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const expandedTreeHeight = (await instructionSetTree.boundingBox())!.height

    await dialog
      .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveCount(0)
    await expect
      .poll(async () => (await instructionSetTree.boundingBox())?.height ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(expandedTreeHeight)
    const collapsedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const collapsedTreeHeight = (await instructionSetTree.boundingBox())!.height
    expect(
      Math.abs(
        expandedDialogHeight - collapsedDialogHeight - (expandedTreeHeight - collapsedTreeHeight)
      )
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(collapsedTreeHeight - (await instructionSetTreeSpacer.boundingBox())!.height)
    ).toBeLessThanOrEqual(2)

    await dialog
      .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await noInstructionSetPromptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-instruction-set-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'no-instruction-set-prompt'))?.instructionSets
    ).toBeNull()
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()

    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]').click()
    await expect(dialog).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    expect(await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')).not.toHaveProperty('instructionSets')
    await dialog.locator('[data-testid="prompt-instruction-set-confirm-button"]').click()
    await expect(dialog).toBeHidden()
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Category Instruction Set'
    )
    await expectInstructionSetIndicator(promptEditor, 'selected', '--ui-normal-text')
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-instruction-set-prompt'))
      .toMatchObject({ instructionSets: [{ id: 'instruction-set-category' }] })

    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('[data-testid="prompt-instruction-set-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt'))?.instructionSets
    ).toEqual([{ id: 'instruction-set-category' }])
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await dialog
      .locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toBeVisible()
    await dialog.locator('[data-testid="prompt-instruction-set-option-none"]').click()
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="prompt-instruction-set-confirm-button"]').click()
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText('No instruction set')
    await expectInstructionSetIndicator(promptEditor, 'no-instruction-set', '--ui-muted-text')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-instruction-set-prompt'))
      .toMatchObject({ instructionSets: null })

    await stalePromptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-instruction-set-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    await mainWindow.locator('.cthulhuUiDialogLayer').click({ position: { x: 2, y: 2 } })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    expect(await readRecord(electronApp, 'prompt', 'stale-instruction-set-prompt')).toMatchObject({ instructionSets: [{ id: 'deleted-instruction-set' }] })
    expect(await readRecord(electronApp, 'prompt', 'stale-instruction-set-prompt')).not.toHaveProperty('instructionSetId')
    expect(await readRecord(electronApp, 'prompt', 'no-instruction-set-prompt')).not.toHaveProperty('instructionSetId')
    await stalePromptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await dialog.locator('[data-testid="prompt-instruction-set-confirm-button"]').click()
    await expect
      .poll(
        async () => (await readRecord(electronApp, 'prompt', 'stale-instruction-set-prompt'))?.instructionSets
      )
      .toBeNull()

    await multiInstructionSetPromptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    await mainWindow.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-instruction-set-prompt'))?.instructionSets
    ).toEqual([
      { id: 'deleted-instruction-set' },
      { id: 'instruction-set-second' },
      { id: 'deleted-instruction-set-after' },
      { id: 'instruction-set-second' },
      { id: 'instruction-set-category' }
    ])

    await multiInstructionSetPromptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-category"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-instruction-set-confirm-button"]').click()
    await expect(multiInstructionSetPromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Second Root Instruction Set'
    )
    await expect
      .poll(
        async () =>
          (await readRecord(electronApp, 'prompt', 'multi-instruction-set-prompt'))?.instructionSets
      )
      .toEqual([{ id: 'instruction-set-second' }])

    await testHelpers.navigateToPromptCollections('First Instruction Sets')
    const instructionSetEditor = mainWindow.locator(promptEditorSelector('instruction-set-first'))
    await expect(instructionSetEditor.locator('[data-testid="prompt-instruction-set-button"]')).toHaveCount(0)
    await expect(
      instructionSetEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]')
    ).toHaveCount(0)
    await expect(instructionSetEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveCount(0)
  })

  test('copies prompts after an instruction set decision and quick-selects before copying', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)

    const initialPromptOrder = [
      'select-instruction-set-prompt',
      'stale-instruction-set-prompt',
      'no-instruction-set-prompt',
      'multi-instruction-set-prompt'
    ]
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    const noInstructionSetPromptEditor = mainWindow.locator(
      promptEditorSelector('no-instruction-set-prompt')
    )
    const multiInstructionSetPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-instruction-set-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Not selected'
    )
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy without Instruction Set')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]')
    ).toBeVisible()
    expect(await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')).not.toHaveProperty('instructionSets')

    await multiInstructionSetPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Category Second root Second root Copy with several instruction sets....')
    await expect(multiInstructionSetPromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'Second Root Instruction Set + 2 More'
    )
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-instruction-set-prompt'))?.instructionSets
    ).toEqual([
      { id: 'deleted-instruction-set' },
      { id: 'instruction-set-second' },
      { id: 'deleted-instruction-set-after' },
      { id: 'instruction-set-second' },
      { id: 'instruction-set-category' }
    ])
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await noInstructionSetPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Copy without an instruction set.')
    await expect(noInstructionSetPromptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'No instruction set'
    )
    await expect(
      noInstructionSetPromptEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'no-instruction-set-prompt'))
      .toMatchObject({ instructionSets: null })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'no-instruction-set-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await promptEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]').click()
    const quickDialog = mainWindow.getByRole('dialog', { name: 'Copy with Instruction Set' })
    await expect(quickDialog).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Click an instruction set to set it and copy this task.'
    )
    await expect(
      quickDialog.locator('[data-testid="prompt-instruction-set-confirm-and-copy-button"]')
    ).toHaveCount(0)
    await expect(
      quickDialog.locator('[data-testid="prompt-instruction-set-option-none"]')
    ).not.toHaveAttribute('aria-pressed', 'true')
    await expect(
      quickDialog.locator('[data-testid="prompt-instruction-set-option-none"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-instruction-set-category-toggle-button-CategoryInstructionSets"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-instruction-set-option-none"] .prompt-instruction-set-no-instruction-set-control[data-control="copy"]'
      )
    ).toBeVisible()
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"] .prompt-tree-selection-control[data-control="copy"]'
      )
    ).toBeVisible()
    await quickDialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    // Copy with Instruction Set shows Copy's copied state once its dialog copies, then restores its own glyph.
    const copyWithInstructionSetButton = promptEditor.getByTestId('prompt-copy-with-instruction-set-button')
    await expect(copyWithInstructionSetButton).toHaveAttribute('aria-label', 'Copied')
    await expect(copyWithInstructionSetButton.locator('svg')).toContainClass('lucide-clipboard-check')
    await expect(quickDialog).toBeHidden()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('First root Choose an instruction set..')
    await expect(copyWithInstructionSetButton).toHaveAttribute('aria-label', 'Copy with Instruction Set')
    await expect(copyWithInstructionSetButton.locator('svg')).toContainClass('lucide-copy-layers')
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'First Root Instruction Set'
    )
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-instruction-set-prompt'))
      .toMatchObject({ instructionSets: [{ id: 'instruction-set-first' }] })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-instruction-set-button"]')
    ).toBeVisible()
  })

  // Copying an undecided prompt records No instruction set, so its Copy without Instruction Set button becomes the standard Copy.
  test('copies without an instruction set and turns into the standard Copy button', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Undecided prompt whose first copy makes the instruction set decision. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    const copyButton = promptEditor.getByTestId('prompt-copy-button')
    const copyWithInstructionSetButton = promptEditor.getByTestId('prompt-copy-with-instruction-set-button')

    await expect(copyButton).toHaveAttribute('aria-label', 'Copy without Instruction Set')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy-minus')
    await expect(copyWithInstructionSetButton.locator('svg')).toContainClass('lucide-copy-layers')
    await copyButton.click()
    await expect.poll(() => readClipboardText(mainWindow)).toBe('Choose an instruction set.')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-instruction-set-prompt'))
      .toMatchObject({ instructionSets: null, status: 'InProgress' })
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText('No instruction set')
    // The copied feedback resets to the standard Copy glyph, and Copy with Instruction Set stays available.
    await expect(copyButton).toHaveAttribute('aria-label', 'Copy Task')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy')
    await expect(copyWithInstructionSetButton).toBeVisible()
  })

  // The footer copy action applies the staged choice exactly like double-clicking it.
  test('selects the staged instruction set and copies from the footer action', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions', exact: true })

    // Categorized and explicit no-instruction-set choices must each copy their own output.
    for (const choice of [
      { option: 'prompt-tree-instruction-set-prompt-instruction-set-category', output: 'Category Choose an instruction set..', instructionSets: [{ id: 'instruction-set-category' }] },
      { option: 'prompt-instruction-set-option-none', output: 'Choose an instruction set.', instructionSets: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-instruction-set-button').click()
      await expect(dialog.locator('.cthulhuUiDialogFooter button')).toHaveText([
        'Cancel',
        'Set Instructions and Copy',
        'Set Instructions'
      ])
      await dialog.getByTestId(choice.option).click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      await dialog.getByTestId('prompt-instruction-set-confirm-and-copy-button').click()
      await expect(dialog).toBeHidden()
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')))
        .toMatchObject({ instructionSets: choice.instructionSets, status: 'InProgress' })
    }
  })

  // Real double-clicks verify copying and text selection before the selector unmounts.
  test('double-clicks instruction set and no-instruction-set rows to select and copy without highlighting text', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Existing selection is deliberately different from the double-clicked choice. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    /** Normal selector retains single-click staging before the double-click shortcut. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions', exact: true })

    // Root, categorized, and explicit no-instruction-set rows must all copy their own choice.
    for (const choice of [
      { option: 'prompt-tree-instruction-set-prompt-instruction-set-first', label: '.prompt-tree-prompt-label', output: 'First root Choose an instruction set..', instructionSets: [{ id: 'instruction-set-first' }] },
      { option: 'prompt-tree-instruction-set-prompt-instruction-set-category', label: '.prompt-tree-prompt-label', output: 'Category Choose an instruction set..', instructionSets: [{ id: 'instruction-set-category' }] },
      { option: 'prompt-instruction-set-option-none', label: 'strong', output: 'Choose an instruction set.', instructionSets: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-instruction-set-button').click()
      await dialog.getByTestId('prompt-tree-instruction-set-prompt-instruction-set-second').click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      /** Row label receives the native double-click, where text highlighting would occur. */
      const label = dialog.getByTestId(choice.option).locator(choice.label)
      await label.evaluate((element) => {
        window.getSelection()!.removeAllRanges()
        ;(window as any).__instructionSetDoubleClickSelection = undefined
        // Capture before the row handler closes the dialog and removes its selected text.
        element.addEventListener('dblclick', () => {
          ;(window as any).__instructionSetDoubleClickSelection = window.getSelection()!.toString()
        }, { capture: true, once: true })
      })
      // Click inside the first word, including the full-width No instruction set label.
      await label.dblclick({ position: { x: 6, y: 8 } })
      await expect(dialog).toBeHidden()
      expect(await mainWindow.evaluate(() => (window as any).__instructionSetDoubleClickSelection)).toBe('')
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')))
        .toMatchObject({ instructionSets: choice.instructionSets, status: 'InProgress' })
    }
  })

  test('virtualizes the complete instruction set collection cards', async ({
    electronApp,
    testSetup
  }) => {
    const virtualLibraryPath = '/libraries/instruction-set-selection-virtual'
    const promptLibrary = createLibraryWithCollections(virtualLibraryPath, [
      {
        folderName: 'Prompts',
        displayName: 'Prompts',
        promptCollectionId: 'virtual-selection-prompts',
        prompts: [
          {
            id: 'virtual-selection-prompt',
            title: 'Virtual Selection',
            promptText: 'Choose from a long instruction set collection.'
          }
        ]
      }
    ])
    const instructionSetLibrary = createLibraryWithInstructionSetCollections(virtualLibraryPath, [
      {
        folderName: 'Instruction Sets',
        displayName: 'Virtual Instruction Sets',
        collectionId: 'virtual-selection-instruction-sets',
        instructionSets: Array.from({ length: 60 }, (_value, index) => ({
          id: `virtual-instruction-set-${index + 1}`,
          title: `Virtual Instruction Set ${index + 1}`,
          instructionSetText: `Virtual ${index + 1} [[PROMPT_TEXT]]`
        }))
      }
    ])
    testSetup.setLibraryFixtures({
      ...promptLibrary,
      ...instructionSetLibrary
    })
    testSetup.selectLibraryFixture(virtualLibraryPath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('virtual-selection-prompt'))
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions' })
    const virtualWindowSelector = '[data-testid="prompt-instruction-set-selection-tree"]'
    const spacerSelector = '[data-testid="prompt-instruction-set-selection-tree-spacer"]'
    const headerSelector =
      '[data-testid="prompt-instruction-set-base-collection-header-virtual-selection-instruction-sets"]'
    const footerSelector =
      '[data-testid="prompt-instruction-set-base-collection-footer-virtual-selection-instruction-sets"]'
    await expect(dialog.locator(headerSelector)).toBeVisible()
    await expect(dialog.locator(footerSelector)).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-virtual-instruction-set-1"]')).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-virtual-instruction-set-60"]')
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

    let overscannedInstructionSetButtonTestId: string | null = null
    await expect
      .poll(async () => {
        overscannedInstructionSetButtonTestId = await mainWindow.evaluate((virtualWindowSelector) => {
          const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
          if (!virtualWindow) return null
          const viewportBottom = virtualWindow.getBoundingClientRect().bottom
          const overscannedButton = Array.from(
            virtualWindow.querySelectorAll<HTMLButtonElement>(
              '[data-testid^="prompt-tree-instruction-set-prompt-virtual-instruction-set-"]'
            )
          ).find((button) => button.getBoundingClientRect().top > viewportBottom)
          return overscannedButton?.dataset.testid ?? null
        }, virtualWindowSelector)
        return overscannedInstructionSetButtonTestId
      })
      .not.toBeNull()

    if (typeof overscannedInstructionSetButtonTestId !== 'string') {
      throw new Error('Failed to resolve the lower instruction-set-tree overscan row')
    }

    const dialogGeometryBeforeOverscanFocus = await mainWindow.evaluate(() => {
      const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
      const dialog = document.querySelector<HTMLElement>('.promptInstructionSetSelectionDialog')!
      const mainSurface = document.querySelector<HTMLElement>('.mainScreenSurface')!
      return {
        dialogLayerTop: dialogLayer.getBoundingClientRect().top,
        dialogTop: dialog.getBoundingClientRect().top,
        mainSurfaceTop: mainSurface.getBoundingClientRect().top,
        documentScrollTop: document.scrollingElement?.scrollTop ?? null
      }
    })

    await dialog
      .locator(`[data-testid="${overscannedInstructionSetButtonTestId}"]`)
      .focus()

    await expect
      .poll(async () => {
        return await mainWindow.evaluate(() => {
          const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
          const dialog = document.querySelector<HTMLElement>('.promptInstructionSetSelectionDialog')!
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
      dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-virtual-instruction-set-60"]')
    ).toBeVisible()
    await expect(dialog.locator(headerSelector)).toHaveCount(0)
    await expect(dialog.locator(footerSelector)).toBeVisible()
  })

  test('copies with the current instruction set draft and ignores it after its token is removed', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createInstructionSetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-instruction-set-prompt'))
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions' })
    await dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]').click()
    await dialog.locator('[data-testid="prompt-instruction-set-confirm-button"]').click()

    await testHelpers.navigateToPromptCollections('First Instruction Sets')
    const instructionSetEditorSelector = promptEditorSelector('instruction-set-first')
    await waitForMonacoEditor(mainWindow, instructionSetEditorSelector)
    await focusMonacoEditor(mainWindow, instructionSetEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft [[PROMPT_TEXT]] wrapper')
    await expect.poll(() => getMonacoEditorText(mainWindow, instructionSetEditorSelector)).toBe(
      'Draft [[PROMPT_TEXT]] wrapper'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('select-instruction-set-prompt'))
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Draft Choose an instruction set. wrapper')

    await testHelpers.navigateToPromptCollections('First Instruction Sets')
    await focusMonacoEditor(mainWindow, instructionSetEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft without a token')
    await expect.poll(() => getMonacoEditorText(mainWindow, instructionSetEditorSelector)).toBe(
      'Draft without a token'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Choose an instruction set.')
    await expect(promptEditor.locator('.prompt-editor-metadata-instruction-set')).toHaveText(
      'First Root Instruction Set'
    )
    await promptEditor.locator('[data-testid="prompt-instruction-set-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-tree-instruction-set-prompt-instruction-set-first"]')).toHaveCount(
      0
    )
    expect(await readRecord(electronApp, 'prompt', 'select-instruction-set-prompt')).toMatchObject({ instructionSets: [{ id: 'instruction-set-first' }] })
  })
})
