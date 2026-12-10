import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  createLibraryWithCollections,
  createLibraryWithRulesetCollections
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

const LIBRARY_PATH = '/libraries/ruleset-selection'
const PROMPT_COLLECTION_ID = 'selection-prompts'
const SECOND_RULESET_COLLECTION_ID = 'selection-rulesets-second'
const FIRST_RULESET_COLLECTION_ID = 'selection-rulesets-first'
const RULESET_CATEGORY_ID = 'selection-rulesets-category'
const EMPTY_RULESET_COLLECTION_ID = 'selection-rulesets-empty'
const UNUSABLE_CATEGORY_ID = 'selection-rulesets-unusable-category'

type RulesetIndicatorColorToken =
  | '--ui-muted-text'
  | '--ui-secondary-text'
  | '--ui-normal-text'

const readPromptOrderIds = async (electronApp: any): Promise<string[]> => {
  const order = await readOrder(electronApp, PROMPT_COLLECTION_ID) as {
    categories: Array<{ entries: Array<{ kind: 'prompt' | 'ruleset'; id: string }> }>
  }
  return order.categories.flatMap(({ entries }) =>
    entries.flatMap((entry) => (entry.kind === 'prompt' ? [entry.id] : []))
  )
}

const expectRulesetIndicator = async (
  promptEditor: any,
  state: 'not-selected' | 'no-ruleset' | 'selected',
  colorToken: RulesetIndicatorColorToken
) => {
  const indicator = promptEditor.locator('.prompt-editor-metadata-ruleset')
  await expect(indicator).toHaveAttribute('data-ruleset-state', state)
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

const createRulesetSelectionLibrary = (): Record<string, string | null> => {
  const promptLibrary = createLibraryWithCollections(LIBRARY_PATH, [
    {
      folderName: 'Prompts',
      displayName: 'Prompts',
      promptCollectionId: PROMPT_COLLECTION_ID,
      prompts: [
        {
          id: 'select-ruleset-prompt',
          title: 'Select Ruleset',
          promptText: 'Choose a ruleset.'
        },
        {
          id: 'stale-ruleset-prompt',
          title: 'Stale Ruleset',
          promptText: 'Keep the missing selection.',
          rulesets: [{ id: 'deleted-ruleset' }]
        },
        {
          id: 'no-ruleset-prompt',
          title: 'Explicit No Ruleset',
          promptText: 'Copy without a ruleset.',
          rulesets: null
        },
        {
          id: 'multi-ruleset-prompt',
          title: 'Multiple Rulesets',
          promptText: 'Copy with several rulesets.',
          rulesets: [
            { id: 'deleted-ruleset' },
            { id: 'ruleset-second' },
            { id: 'deleted-ruleset-after' },
            { id: 'ruleset-second' },
            { id: 'ruleset-category' }
          ]
        }
      ]
    }
  ])
  const rulesetLibrary = createLibraryWithRulesetCollections(LIBRARY_PATH, [
    {
      folderName: 'Second',
      displayName: 'Second Rulesets',
      collectionId: SECOND_RULESET_COLLECTION_ID,
      rulesets: [
        {
          id: 'ruleset-second',
          title: 'Second Root Ruleset',
          rulesetText: 'Second root [[PROMPT_TEXT]].'
        },
        {
          id: 'ruleset-invalid',
          title: 'Invalid Ruleset',
          rulesetText: 'No prompt insertion point.'
        }
      ]
    },
    {
      folderName: 'First',
      displayName: 'First Rulesets',
      collectionId: FIRST_RULESET_COLLECTION_ID,
      rulesets: [
        {
          id: 'ruleset-first',
          title: 'First Root Ruleset',
          rulesetText: 'First root [[PROMPT_TEXT]].'
        }
      ],
      categories: [
        {
          categoryName: 'Category',
          displayName: 'Category Rulesets',
          categoryId: RULESET_CATEGORY_ID,
          rulesets: [
            {
              id: 'ruleset-category',
              title: 'Category Ruleset',
              rulesetText: 'Category [[PROMPT_TEXT]].'
            }
          ]
        },
        {
          categoryName: 'UnusableCategory',
          displayName: 'Unusable Category Rulesets',
          categoryId: UNUSABLE_CATEGORY_ID,
          rulesets: [
            {
              id: 'ruleset-unusable-category',
              title: 'Unusable Category Ruleset',
              rulesetText: 'No prompt insertion point.'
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
  return { ...promptLibrary, ...rulesetLibrary }
}

describe('Ruleset selection', () => {
  test('stages one ruleset selection while preserving multi-ruleset data', async ({
    electronApp,
    testSetup
  }) => {
    await seedLibraryState(electronApp, createDeterministicId(LIBRARY_PATH), 'collection-order', createDeterministicId(`${LIBRARY_PATH}:DefaultProject`), {
      entries: [SECOND_RULESET_COLLECTION_ID, FIRST_RULESET_COLLECTION_ID, EMPTY_RULESET_COLLECTION_ID, PROMPT_COLLECTION_ID].map((id) => ({ kind: 'collection', id }))
    })
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-select-ruleset-prompt"]')
    ).not.toHaveCSS('cursor', 'pointer')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    const stalePromptEditor = mainWindow.locator(promptEditorSelector('stale-ruleset-prompt'))
    const noRulesetPromptEditor = mainWindow.locator(
      promptEditorSelector('no-ruleset-prompt')
    )
    const multiRulesetPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-ruleset-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Not selected'
    )
    await expect(stalePromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'No ruleset'
    )
    await expect(noRulesetPromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'No ruleset'
    )
    await expect(multiRulesetPromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Second Root Ruleset + 2 More'
    )
    await expectRulesetIndicator(promptEditor, 'not-selected', '--ui-secondary-text')
    await expectRulesetIndicator(stalePromptEditor, 'no-ruleset', '--ui-muted-text')
    await expectRulesetIndicator(noRulesetPromptEditor, 'no-ruleset', '--ui-muted-text')
    expect(
      await promptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy without Ruleset', 'Copy with Ruleset', 'Set Ruleset', 'Add attached note', 'Open in editor'])
    expect(
      await stalePromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Ruleset', 'Set Ruleset', 'Add attached note', 'Open in editor'])
    expect(
      await noRulesetPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Ruleset', 'Set Ruleset', 'Add attached note', 'Open in editor'])
    expect(
      await multiRulesetPromptEditor
        .locator('.prompt-editor-title-button-bar button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
    ).toEqual(['Copy Task', 'Copy with Ruleset', 'Set Ruleset', 'Add attached note', 'Open in editor'])

    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Ruleset' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(dialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Choose one ruleset, or use the task exactly as written. Double-click an option to set it and copy the task.'
    )
    expect(Math.abs((await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.width - 580)).toBeLessThanOrEqual(2)
    const firstBaseCollectionHeader = dialog.locator('.prompt-ruleset-base-collection-header').first()
    const firstBaseCollectionHeaderSpacer = dialog
      .locator('.prompt-ruleset-base-collection-header-spacer')
      .first()
    const firstBaseCollectionContentRow = dialog
      .locator('.prompt-ruleset-base-collection-content-row')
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
    await expect(dialog.locator('.prompt-ruleset-base-collection-name')).toHaveText([
      'Second Rulesets',
      'First Rulesets'
    ])
    await expect(dialog.locator('.sidebarPromptTreeSettingsLabel')).toHaveText([
      'Second Root Ruleset',
      'First Root Ruleset',
      'Category Ruleset'
    ])
    await expect(dialog.locator('.sidebarPromptTreeCategoryLabel')).toHaveText([
      'Category Rulesets'
    ])
    await expect(
      dialog.locator(`[data-testid="prompt-ruleset-base-collection-header-${EMPTY_RULESET_COLLECTION_ID}"]`)
    ).toHaveCount(0)
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-ruleset-category-toggle-button-UnusableCategoryRulesets"]'
      )
    ).toHaveCount(0)
    // Select-mode options keep the arrow because choosing the selected option again does nothing.
    await expect(dialog.locator('[data-testid="prompt-ruleset-option-none"]')).toHaveCSS(
      'cursor',
      'default'
    )
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
    ).toHaveCSS('cursor', 'default')
    await expect(
      dialog
        .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
        .locator('.sidebarPromptTreeCategoryIcon')
    ).toBeVisible()
    await expect(
      dialog.locator('.prompt-ruleset-base-collection-header .prompt-ruleset-base-collection-icon')
    ).toHaveCount(2)
    await expect(
      dialog.locator('.prompt-ruleset-base-collection-header .sidebarPromptTreeChevronWrap')
    ).toHaveCount(0)
    await expect(
      dialog.locator('[data-testid="prompt-ruleset-option-none"] .sidebarPromptTreeCategoryIcon')
    ).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-invalid"]')).toHaveCount(
      0
    )
    await expect(dialog.locator('[data-testid="prompt-ruleset-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(
      dialog.locator(
        '[data-testid="prompt-ruleset-option-none"] .prompt-ruleset-no-ruleset-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(
      dialog.locator(
        '[data-testid="prompt-tree-ruleset-prompt-ruleset-first"] .prompt-tree-selection-control[data-control="radio"]'
      )
    ).toBeVisible()
    await expect(dialog.locator('.prompt-ruleset-tree-label')).toHaveText('Ruleset Collections')

    const rulesetTree = dialog.locator('[data-testid="prompt-ruleset-selection-tree"]')
    const rulesetTreeSpacer = dialog.locator(
      '[data-testid="prompt-ruleset-selection-tree-spacer"]'
    )
    await expect
      .poll(async () => {
        const treeBox = await rulesetTree.boundingBox()
        const spacerBox = await rulesetTreeSpacer.boundingBox()
        return Math.abs((treeBox?.height ?? 0) - (spacerBox?.height ?? 0))
      })
      .toBeLessThanOrEqual(2)
    const expandedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const expandedTreeHeight = (await rulesetTree.boundingBox())!.height

    await dialog
      .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveCount(0)
    await expect
      .poll(async () => (await rulesetTree.boundingBox())?.height ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(expandedTreeHeight)
    const collapsedDialogHeight = (await dialog.locator('.cthulhuUiPopupSurface').boundingBox())!.height
    const collapsedTreeHeight = (await rulesetTree.boundingBox())!.height
    expect(
      Math.abs(
        expandedDialogHeight - collapsedDialogHeight - (expandedTreeHeight - collapsedTreeHeight)
      )
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(collapsedTreeHeight - (await rulesetTreeSpacer.boundingBox())!.height)
    ).toBeLessThanOrEqual(2)

    await dialog
      .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await noRulesetPromptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-ruleset-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'no-ruleset-prompt'))?.rulesets
    ).toBeNull()
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()

    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]').click()
    await expect(dialog).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    expect(await readRecord(electronApp, 'prompt', 'select-ruleset-prompt')).not.toHaveProperty('rulesets')
    await dialog.locator('[data-testid="prompt-ruleset-confirm-button"]').click()
    await expect(dialog).toBeHidden()
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Category Ruleset'
    )
    await expectRulesetIndicator(promptEditor, 'selected', '--ui-normal-text')
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-ruleset-prompt'))
      .toMatchObject({ rulesets: [{ id: 'ruleset-category' }] })

    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('[data-testid="prompt-ruleset-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(
      (await readRecord(electronApp, 'prompt', 'select-ruleset-prompt'))?.rulesets
    ).toEqual([{ id: 'ruleset-category' }])
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await dialog
      .locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
      .click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toBeVisible()
    await dialog.locator('[data-testid="prompt-ruleset-option-none"]').click()
    await expect(dialog).toBeVisible()
    await dialog.locator('[data-testid="prompt-ruleset-confirm-button"]').click()
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText('No ruleset')
    await expectRulesetIndicator(promptEditor, 'no-ruleset', '--ui-muted-text')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-ruleset-prompt'))
      .toMatchObject({ rulesets: null })

    await stalePromptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-ruleset-option-none"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    await mainWindow.locator('.cthulhuUiDialogLayer').click({ position: { x: 2, y: 2 } })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    expect(await readRecord(electronApp, 'prompt', 'stale-ruleset-prompt')).toMatchObject({ rulesets: [{ id: 'deleted-ruleset' }] })
    expect(await readRecord(electronApp, 'prompt', 'stale-ruleset-prompt')).not.toHaveProperty('rulesetId')
    expect(await readRecord(electronApp, 'prompt', 'no-ruleset-prompt')).not.toHaveProperty('rulesetId')
    await stalePromptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await dialog.locator('[data-testid="prompt-ruleset-confirm-button"]').click()
    await expect
      .poll(
        async () => (await readRecord(electronApp, 'prompt', 'stale-ruleset-prompt'))?.rulesets
      )
      .toBeNull()

    await multiRulesetPromptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    await mainWindow.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-ruleset-prompt'))?.rulesets
    ).toEqual([
      { id: 'deleted-ruleset' },
      { id: 'ruleset-second' },
      { id: 'deleted-ruleset-after' },
      { id: 'ruleset-second' },
      { id: 'ruleset-category' }
    ])

    await multiRulesetPromptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-category"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]')
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]').click()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-second"]')
    ).toHaveAttribute('aria-pressed', 'true')
    await dialog.locator('[data-testid="prompt-ruleset-confirm-button"]').click()
    await expect(multiRulesetPromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Second Root Ruleset'
    )
    await expect
      .poll(
        async () =>
          (await readRecord(electronApp, 'prompt', 'multi-ruleset-prompt'))?.rulesets
      )
      .toEqual([{ id: 'ruleset-second' }])

    await testHelpers.navigateToPromptCollections('First Rulesets')
    const rulesetEditor = mainWindow.locator(promptEditorSelector('ruleset-first'))
    await expect(rulesetEditor.locator('[data-testid="prompt-ruleset-button"]')).toHaveCount(0)
    await expect(
      rulesetEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]')
    ).toHaveCount(0)
    await expect(rulesetEditor.locator('.prompt-editor-metadata-ruleset')).toHaveCount(0)
  })

  test('copies prompts after a ruleset decision and quick-selects before copying', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)

    const initialPromptOrder = [
      'select-ruleset-prompt',
      'stale-ruleset-prompt',
      'no-ruleset-prompt',
      'multi-ruleset-prompt'
    ]
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    const noRulesetPromptEditor = mainWindow.locator(
      promptEditorSelector('no-ruleset-prompt')
    )
    const multiRulesetPromptEditor = mainWindow.locator(
      promptEditorSelector('multi-ruleset-prompt')
    )
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Not selected'
    )
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy without Ruleset')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]')
    ).toBeVisible()
    expect(await readRecord(electronApp, 'prompt', 'select-ruleset-prompt')).not.toHaveProperty('rulesets')

    await multiRulesetPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Category Second root Second root Copy with several rulesets....')
    await expect(multiRulesetPromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'Second Root Ruleset + 2 More'
    )
    expect(
      (await readRecord(electronApp, 'prompt', 'multi-ruleset-prompt'))?.rulesets
    ).toEqual([
      { id: 'deleted-ruleset' },
      { id: 'ruleset-second' },
      { id: 'deleted-ruleset-after' },
      { id: 'ruleset-second' },
      { id: 'ruleset-category' }
    ])
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await noRulesetPromptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Copy without a ruleset.')
    await expect(noRulesetPromptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'No ruleset'
    )
    await expect(
      noRulesetPromptEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]')
    ).toBeVisible()
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'no-ruleset-prompt'))
      .toMatchObject({ rulesets: null })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'no-ruleset-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)

    await promptEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]').click()
    const quickDialog = mainWindow.getByRole('dialog', { name: 'Copy with Ruleset' })
    await expect(quickDialog).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-header-icon"]')).toBeVisible()
    await expect(quickDialog.locator('[data-testid="dialog-subtitle"]')).toHaveText(
      'Click a ruleset to set it and copy this task.'
    )
    await expect(
      quickDialog.locator('[data-testid="prompt-ruleset-confirm-and-copy-button"]')
    ).toHaveCount(0)
    await expect(
      quickDialog.locator('[data-testid="prompt-ruleset-option-none"]')
    ).not.toHaveAttribute('aria-pressed', 'true')
    await expect(
      quickDialog.locator('[data-testid="prompt-ruleset-option-none"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator('[data-testid="prompt-tree-ruleset-category-toggle-button-CategoryRulesets"]')
    ).toHaveCSS('cursor', 'pointer')
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-ruleset-option-none"] .prompt-ruleset-no-ruleset-control[data-control="copy"]'
      )
    ).toBeVisible()
    await expect(
      quickDialog.locator(
        '[data-testid="prompt-tree-ruleset-prompt-ruleset-first"] .prompt-tree-selection-control[data-control="copy"]'
      )
    ).toBeVisible()
    await quickDialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    // Copy with Ruleset shows Copy's copied state once its dialog copies, then restores its own glyph.
    const copyWithRulesetButton = promptEditor.getByTestId('prompt-copy-with-ruleset-button')
    await expect(copyWithRulesetButton).toHaveAttribute('aria-label', 'Copied')
    await expect(copyWithRulesetButton.locator('svg')).toContainClass('lucide-clipboard-check')
    await expect(quickDialog).toBeHidden()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('First root Choose a ruleset..')
    await expect(copyWithRulesetButton).toHaveAttribute('aria-label', 'Copy with Ruleset')
    await expect(copyWithRulesetButton.locator('svg')).toContainClass('lucide-copy-layers')
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'First Root Ruleset'
    )
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-ruleset-prompt'))
      .toMatchObject({ rulesets: [{ id: 'ruleset-first' }] })
    await expect.poll(() => readRecord(electronApp, 'prompt', 'select-ruleset-prompt')).toMatchObject({ status: 'InProgress' })
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(initialPromptOrder)
    await expect.poll(() => readPromptOrderIds(electronApp)).toEqual(initialPromptOrder)
    await expect(promptEditor.locator('[data-testid="prompt-copy-button"]')).toHaveAttribute('aria-label', 'Copy Task')
    await expect(
      promptEditor.locator('[data-testid="prompt-copy-with-ruleset-button"]')
    ).toBeVisible()
  })

  // Copying an undecided prompt records No ruleset, so its Copy without Ruleset button becomes the standard Copy.
  test('copies without a ruleset and turns into the standard Copy button', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Undecided prompt whose first copy makes the ruleset decision. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    const copyButton = promptEditor.getByTestId('prompt-copy-button')
    const copyWithRulesetButton = promptEditor.getByTestId('prompt-copy-with-ruleset-button')

    await expect(copyButton).toHaveAttribute('aria-label', 'Copy without Ruleset')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy-minus')
    await expect(copyWithRulesetButton.locator('svg')).toContainClass('lucide-copy-layers')
    await copyButton.click()
    await expect.poll(() => readClipboardText(mainWindow)).toBe('Choose a ruleset.')
    await expect
      .poll(() => readRecord(electronApp, 'prompt', 'select-ruleset-prompt'))
      .toMatchObject({ rulesets: null, status: 'InProgress' })
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText('No ruleset')
    // The copied feedback resets to the standard Copy glyph, and Copy with Ruleset stays available.
    await expect(copyButton).toHaveAttribute('aria-label', 'Copy Task')
    await expect(copyButton.locator('svg')).toContainClass('lucide-copy')
    await expect(copyWithRulesetButton).toBeVisible()
  })

  // The footer copy action applies the staged choice exactly like double-clicking it.
  test('selects the staged ruleset and copies from the footer action', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Ruleset', exact: true })

    // Categorized and explicit no-ruleset choices must each copy their own output.
    for (const choice of [
      { option: 'prompt-tree-ruleset-prompt-ruleset-category', output: 'Category Choose a ruleset..', rulesets: [{ id: 'ruleset-category' }] },
      { option: 'prompt-ruleset-option-none', output: 'Choose a ruleset.', rulesets: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-ruleset-button').click()
      await expect(dialog.locator('.cthulhuUiDialogFooter button')).toHaveText([
        'Cancel',
        'Set Ruleset and Copy',
        'Set Ruleset'
      ])
      await dialog.getByTestId(choice.option).click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      await dialog.getByTestId('prompt-ruleset-confirm-and-copy-button').click()
      await expect(dialog).toBeHidden()
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-ruleset-prompt')))
        .toMatchObject({ rulesets: choice.rulesets, status: 'InProgress' })
    }
  })

  // Real double-clicks verify copying and text selection before the selector unmounts.
  test('double-clicks ruleset and no-ruleset rows to select and copy without highlighting text', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Editor and selector share the persisted prompt used for every choice. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    /** Existing selection is deliberately different from the double-clicked choice. */
    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    /** Normal selector retains single-click staging before the double-click shortcut. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Ruleset', exact: true })

    // Root, categorized, and explicit no-ruleset rows must all copy their own choice.
    for (const choice of [
      { option: 'prompt-tree-ruleset-prompt-ruleset-first', label: '.prompt-tree-prompt-label', output: 'First root Choose a ruleset..', rulesets: [{ id: 'ruleset-first' }] },
      { option: 'prompt-tree-ruleset-prompt-ruleset-category', label: '.prompt-tree-prompt-label', output: 'Category Choose a ruleset..', rulesets: [{ id: 'ruleset-category' }] },
      { option: 'prompt-ruleset-option-none', label: 'strong', output: 'Choose a ruleset.', rulesets: null }
    ]) {
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      await promptEditor.getByTestId('prompt-ruleset-button').click()
      await dialog.getByTestId('prompt-tree-ruleset-prompt-ruleset-second').click()
      await expect(dialog).toBeVisible()
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      /** Row label receives the native double-click, where text highlighting would occur. */
      const label = dialog.getByTestId(choice.option).locator(choice.label)
      await label.evaluate((element) => {
        window.getSelection()!.removeAllRanges()
        ;(window as any).__rulesetDoubleClickSelection = undefined
        // Capture before the row handler closes the dialog and removes its selected text.
        element.addEventListener('dblclick', () => {
          ;(window as any).__rulesetDoubleClickSelection = window.getSelection()!.toString()
        }, { capture: true, once: true })
      })
      // Click inside the first word, including the full-width No ruleset label.
      await label.dblclick({ position: { x: 6, y: 8 } })
      await expect(dialog).toBeHidden()
      expect(await mainWindow.evaluate(() => (window as any).__rulesetDoubleClickSelection)).toBe('')
      await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'select-ruleset-prompt')))
        .toMatchObject({ rulesets: choice.rulesets, status: 'InProgress' })
    }
  })

  test('virtualizes the complete ruleset collection cards', async ({
    electronApp,
    testSetup
  }) => {
    const virtualLibraryPath = '/libraries/ruleset-selection-virtual'
    const promptLibrary = createLibraryWithCollections(virtualLibraryPath, [
      {
        folderName: 'Prompts',
        displayName: 'Prompts',
        promptCollectionId: 'virtual-selection-prompts',
        prompts: [
          {
            id: 'virtual-selection-prompt',
            title: 'Virtual Selection',
            promptText: 'Choose from a long ruleset collection.'
          }
        ]
      }
    ])
    const rulesetLibrary = createLibraryWithRulesetCollections(virtualLibraryPath, [
      {
        folderName: 'Rulesets',
        displayName: 'Virtual Rulesets',
        collectionId: 'virtual-selection-rulesets',
        rulesets: Array.from({ length: 60 }, (_value, index) => ({
          id: `virtual-ruleset-${index + 1}`,
          title: `Virtual Ruleset ${index + 1}`,
          rulesetText: `Virtual ${index + 1} [[PROMPT_TEXT]]`
        }))
      }
    ])
    testSetup.setLibraryFixtures({
      ...promptLibrary,
      ...rulesetLibrary
    })
    testSetup.selectLibraryFixture(virtualLibraryPath)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('virtual-selection-prompt'))
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Ruleset' })
    const virtualWindowSelector = '[data-testid="prompt-ruleset-selection-tree"]'
    const spacerSelector = '[data-testid="prompt-ruleset-selection-tree-spacer"]'
    const headerSelector =
      '[data-testid="prompt-ruleset-base-collection-header-virtual-selection-rulesets"]'
    const footerSelector =
      '[data-testid="prompt-ruleset-base-collection-footer-virtual-selection-rulesets"]'
    await expect(dialog.locator(headerSelector)).toBeVisible()
    await expect(dialog.locator(footerSelector)).toHaveCount(0)
    await expect(dialog.locator('[data-testid="prompt-tree-ruleset-prompt-virtual-ruleset-1"]')).toBeVisible()
    await expect(
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-virtual-ruleset-60"]')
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

    let overscannedRulesetButtonTestId: string | null = null
    await expect
      .poll(async () => {
        overscannedRulesetButtonTestId = await mainWindow.evaluate((virtualWindowSelector) => {
          const virtualWindow = document.querySelector<HTMLElement>(virtualWindowSelector)
          if (!virtualWindow) return null
          const viewportBottom = virtualWindow.getBoundingClientRect().bottom
          const overscannedButton = Array.from(
            virtualWindow.querySelectorAll<HTMLButtonElement>(
              '[data-testid^="prompt-tree-ruleset-prompt-virtual-ruleset-"]'
            )
          ).find((button) => button.getBoundingClientRect().top > viewportBottom)
          return overscannedButton?.dataset.testid ?? null
        }, virtualWindowSelector)
        return overscannedRulesetButtonTestId
      })
      .not.toBeNull()

    if (typeof overscannedRulesetButtonTestId !== 'string') {
      throw new Error('Failed to resolve the lower ruleset-tree overscan row')
    }

    const dialogGeometryBeforeOverscanFocus = await mainWindow.evaluate(() => {
      const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
      const dialog = document.querySelector<HTMLElement>('.promptRulesetSelectionDialog')!
      const mainSurface = document.querySelector<HTMLElement>('.mainScreenSurface')!
      return {
        dialogLayerTop: dialogLayer.getBoundingClientRect().top,
        dialogTop: dialog.getBoundingClientRect().top,
        mainSurfaceTop: mainSurface.getBoundingClientRect().top,
        documentScrollTop: document.scrollingElement?.scrollTop ?? null
      }
    })

    await dialog
      .locator(`[data-testid="${overscannedRulesetButtonTestId}"]`)
      .focus()

    await expect
      .poll(async () => {
        return await mainWindow.evaluate(() => {
          const dialogLayer = document.querySelector<HTMLElement>('.cthulhuUiDialogLayer')!
          const dialog = document.querySelector<HTMLElement>('.promptRulesetSelectionDialog')!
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
      dialog.locator('[data-testid="prompt-tree-ruleset-prompt-virtual-ruleset-60"]')
    ).toBeVisible()
    await expect(dialog.locator(headerSelector)).toHaveCount(0)
    await expect(dialog.locator(footerSelector)).toBeVisible()
  })

  test('copies with the current ruleset draft and ignores it after its token is removed', async ({
    electronApp,
    testSetup
  }) => {
    testSetup.setLibraryFixtures(createRulesetSelectionLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'none' }
    })
    expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Prompts')

    const promptEditor = mainWindow.locator(promptEditorSelector('select-ruleset-prompt'))
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Ruleset' })
    await dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]').click()
    await dialog.locator('[data-testid="prompt-ruleset-confirm-button"]').click()

    await testHelpers.navigateToPromptCollections('First Rulesets')
    const rulesetEditorSelector = promptEditorSelector('ruleset-first')
    await waitForMonacoEditor(mainWindow, rulesetEditorSelector)
    await focusMonacoEditor(mainWindow, rulesetEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft [[PROMPT_TEXT]] wrapper')
    await expect.poll(() => getMonacoEditorText(mainWindow, rulesetEditorSelector)).toBe(
      'Draft [[PROMPT_TEXT]] wrapper'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await waitForMonacoEditor(mainWindow, promptEditorSelector('select-ruleset-prompt'))
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Draft Choose a ruleset. wrapper')

    await testHelpers.navigateToPromptCollections('First Rulesets')
    await focusMonacoEditor(mainWindow, rulesetEditorSelector)
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.insertText('Draft without a token')
    await expect.poll(() => getMonacoEditorText(mainWindow, rulesetEditorSelector)).toBe(
      'Draft without a token'
    )

    await testHelpers.navigateToPromptCollections('Prompts')
    await stubClipboard(mainWindow)
    await promptEditor.locator('[data-testid="prompt-copy-button"]').click()
    await expect
      .poll(() => readClipboardText(mainWindow))
      .toBe('Choose a ruleset.')
    await expect(promptEditor.locator('.prompt-editor-metadata-ruleset')).toHaveText(
      'First Root Ruleset'
    )
    await promptEditor.locator('[data-testid="prompt-ruleset-button"]').click()
    await expect(dialog.locator('[data-testid="prompt-tree-ruleset-prompt-ruleset-first"]')).toHaveCount(
      0
    )
    expect(await readRecord(electronApp, 'prompt', 'select-ruleset-prompt')).toMatchObject({ rulesets: [{ id: 'ruleset-first' }] })
  })
})
