import { readRecord, readOrder } from '../helpers/LibraryDatabaseHelpers'
import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'
import { promptEditorSelector } from '../helpers/PromptCollectionSelectors'
import {
  beginPromptTreeRowDrag,
  finishActiveDrag,
  moveActiveDragToTarget
} from '../helpers/PromptDragDropHelpers'
import { getPromptEditorIds, openManageCategoriesFromSidebar } from '../helpers/PromptCollectionHelpers'
import { stubClipboard } from '../helpers/ClipboardHelpers'

/** Electron integration suite exercises persisted archive transfers and selection behavior. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Library shared by the independently launched regression scenarios. */
const LIBRARY_PATH = '/libraries/instruction-set-archive'
/** Original instruction set identity must survive migration, archive, and restoration. */
const INSTRUCTION_SET_ID = 'archive-instruction-set'

/** Builds categorized instruction sets plus a task that already references the first instruction set. */
const createArchiveLibrary = (): Record<string, string | null> => {
  /** Task fixture retains a selected instruction set across its archive transition. */
  const tasks = createLibraryWithCollections(LIBRARY_PATH, [{
    folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'archive-tasks',
    prompts: [
      { id: 'archive-task', title: 'Task', promptText: 'Body', instructionSets: [{ id: INSTRUCTION_SET_ID }] },
      { id: 'archive-quick-task', title: 'Quick Task', promptText: 'Quick body' }
    ]
  }])
  /** Instruction set fixture includes a predecessor to verify restoration at the category top. */
  const instructionSets = createLibraryWithInstructionSetCollections(LIBRARY_PATH, [{
    folderName: 'Library', displayName: 'Library', collectionId: 'archive-library',
    description: 'Keep root description',
    categories: [{ categoryName: 'Code', displayName: 'Code', categoryId: 'archive-category', instructionSets: [
      { id: 'archive-predecessor', title: 'Other', instructionSetText: 'Other [[PROMPT_TEXT]]' },
      { id: INSTRUCTION_SET_ID, title: 'Wrapper', instructionSetText: 'Wrapped [[PROMPT_TEXT]]' }
    ] }]
  }])
  return { ...tasks, ...instructionSets }
}

describe('Instruction set archive', () => {
  test('archives, restores at the category top, and drags instruction sets between status sections', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createArchiveLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Shared editor remains addressable as its status changes. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Library')
    /** Populated instruction set defaults to Archive without a confirmation dialog. */
    const editor = mainWindow.locator(promptEditorSelector(INSTRUCTION_SET_ID))
    await expect(editor.getByTestId('prompt-title-status-indicator')).toHaveAttribute('data-status', 'Active')
    await editor.getByTestId('prompt-archive-button').click()
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(true)
    expect(await readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Active')).toBe(false)
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toContainText('Active 1')
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toContainText('Archived 1')
    await expect(mainWindow.getByTestId('prompt-collection-completed-filter')).toHaveCount(0)
    await expect(mainWindow.getByTestId('toggle-completed-prompts-button')).toHaveCount(0)
    await expect(editor.getByTestId('instruction-set-restore-button')).toBeVisible()
    await expect(editor.getByTestId('prompt-title-status-indicator')).toHaveAttribute('data-status', 'Archived')
    await expect(editor.getByTestId('prompt-delete-more-options-button')).toHaveCount(0)
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-backlog')).toHaveCount(0)
    await editor.getByTestId('instruction-set-restore-button').click()
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Active')).toBe(true)
    await expect.poll(async () => (await readOrder(electronApp, 'archive-library')).categories[1].entries.map((entry: { id: string }) => entry.id)).toEqual([INSTRUCTION_SET_ID, 'archive-predecessor'])
    await beginPromptTreeRowDrag(mainWindow, INSTRUCTION_SET_ID, 'instruction-set')
    await moveActiveDragToTarget(mainWindow, '[data-testid="sidebar-prompt-status-accordion-header-archived"]')
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(true)
    await beginPromptTreeRowDrag(mainWindow, INSTRUCTION_SET_ID, 'archived')
    await moveActiveDragToTarget(mainWindow, '[data-testid="sidebar-prompt-status-accordion-header-active"]')
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Active')).toBe(true)
    expect(await readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(false)
    await mainWindow.getByTestId('prompt-collection-active-filter').click()
    await expect(editor.getByTestId('prompt-title-status-indicator')).toHaveAttribute('data-status', 'Active')
    await editor.getByTestId('prompt-archive-button').click()
    await mainWindow.getByTestId('prompt-collection-archived-filter').click()
    await editor.getByTestId('prompt-delete-button').click()
    await expect(mainWindow.getByRole('dialog', { name: 'Delete Instruction Set' })).toBeVisible()
    await mainWindow.getByTestId('prompt-confirm-delete-button').click()
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(false)
  })

  test('hides archived choices while preserving unchanged selection and copied output', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createArchiveLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Task and instruction set views share the same loaded authoritative instruction set identity. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Library')
    await mainWindow.locator(promptEditorSelector(INSTRUCTION_SET_ID)).getByTestId('prompt-archive-button').click()
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(true)
    await waitForRendererPersistence(mainWindow)
    await mainWindow.reload()
    await testHelpers.navigateToPromptCollections('Tasks')
    await stubClipboard(mainWindow)
    /** Existing task reference stays selected despite being unavailable in the picker. */
    const editor = mainWindow.locator(promptEditorSelector('archive-task'))
    await editor.getByTestId('prompt-instruction-set-button').click()
    /** Full selector must neither expose the archived instruction set nor imply No instruction set. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Set Instructions', exact: true })
    await expect(dialog.getByTestId(`prompt-tree-instruction-set-prompt-${INSTRUCTION_SET_ID}`)).toHaveCount(0)
    await expect(dialog.getByTestId('prompt-instruction-set-option-none')).toHaveAttribute('aria-pressed', 'false')
    await expect(dialog.locator('.sidebarPromptTreeSettingsButton[data-row-state="active"]')).toHaveCount(0)
    await dialog.getByTestId('prompt-instruction-set-confirm-button').click()
    await editor.getByTestId('prompt-copy-button').click()
    await expect.poll(() => mainWindow.evaluate(() => navigator.clipboard.readText())).toBe('Wrapped Body')
    expect(await readRecord(electronApp, 'prompt', 'archive-task')).toMatchObject({ instructionSets: [{ id: INSTRUCTION_SET_ID }] })
    // Copying from the selector without a new choice keeps and applies the hidden archived instruction set.
    await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
    await editor.getByTestId('prompt-instruction-set-button').click()
    await dialog.getByTestId('prompt-instruction-set-confirm-and-copy-button').click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => mainWindow.evaluate(() => navigator.clipboard.readText())).toBe('Wrapped Body')
    expect(await readRecord(electronApp, 'prompt', 'archive-task')).toMatchObject({ instructionSets: [{ id: INSTRUCTION_SET_ID }] })
    await editor.getByTestId('prompt-instruction-set-button').click()
    await dialog.getByTestId('prompt-tree-instruction-set-prompt-archive-predecessor').click()
    await dialog.getByTestId('prompt-instruction-set-confirm-button').click()
    await editor.getByTestId('prompt-copy-button').click()
    await expect.poll(() => mainWindow.evaluate(() => navigator.clipboard.readText())).toBe('Other Body')
    await editor.getByTestId('prompt-instruction-set-button').click()
    await dialog.getByTestId('prompt-instruction-set-option-none').click()
    await dialog.getByTestId('prompt-instruction-set-confirm-button').click()
    await editor.getByTestId('prompt-copy-button').click()
    await expect.poll(() => mainWindow.evaluate(() => navigator.clipboard.readText())).toBe('Body')
    await mainWindow.locator(promptEditorSelector('archive-quick-task')).getByTestId('prompt-copy-with-instruction-set-button').click()
    /** Quick selection shares the Active-only instruction set restriction. */
    const quickDialog = mainWindow.getByRole('dialog', { name: 'Copy with Instruction Set' })
    await expect(quickDialog.getByTestId(`prompt-tree-instruction-set-prompt-${INSTRUCTION_SET_ID}`)).toHaveCount(0)
    await quickDialog.getByTestId('prompt-tree-instruction-set-prompt-archive-predecessor').click()
    await expect.poll(() => mainWindow.evaluate(() => navigator.clipboard.readText())).toBe('Other Quick body')
  })

  test('restores to Uncategorized after category deletion and immediately deletes blank instruction sets', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createArchiveLibrary())
    testSetup.selectLibraryFixture(LIBRARY_PATH)
    /** Category deletion is performed through the same UI used for active instruction sets. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Library')
    await mainWindow.locator(promptEditorSelector(INSTRUCTION_SET_ID)).getByTestId('prompt-archive-button').click()
    await expect.poll(() => readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID).then((item) => item?.status === 'Archived')).toBe(true)
    await openManageCategoriesFromSidebar(mainWindow)
    /** Removing the former category forces restoration into Uncategorized. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Manage Categories' })
    await dialog.getByTestId('manage-category-selector-archive-category').click()
    await dialog.getByTestId('manage-categories-delete-button').click()
    await dialog.getByTestId('manage-categories-save-button').click()
    await expect(dialog).not.toBeVisible()
    await mainWindow.getByTestId('prompt-collection-archived-filter').click()
    await mainWindow.locator(promptEditorSelector(INSTRUCTION_SET_ID)).getByTestId('instruction-set-restore-button').click()
    await expect.poll(async () => (await readOrder(electronApp, 'archive-library')).categories[0].entries.map((entry: { id: string }) => entry.id)).toEqual([INSTRUCTION_SET_ID, 'archive-predecessor'])
    expect(await readRecord(electronApp, 'promptInstructionSet', INSTRUCTION_SET_ID)).not.toHaveProperty('category')
    await mainWindow.getByTestId('prompt-collection-active-filter').click()
    await mainWindow.getByTestId('prompt-divider-add-initial').click()
    await expect.poll(() => getPromptEditorIds(mainWindow)).toHaveLength(3)
    /** Newly created blank instruction set uses immediate Delete with Archive in its dropdown. */
    const blankId = (await getPromptEditorIds(mainWindow)).find((id) => id !== INSTRUCTION_SET_ID && id !== 'archive-predecessor')!
    /** Blank editor is removed without opening a confirmation dialog. */
    const blankEditor = mainWindow.locator(promptEditorSelector(blankId))
    await blankEditor.getByTestId('prompt-delete-more-options-button').click()
    await expect(mainWindow.getByTestId('prompt-archive-menu-item')).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    await blankEditor.getByTestId('prompt-delete-button').click()
    await expect(blankEditor).toHaveCount(0)
    await expect(mainWindow.getByRole('dialog', { name: 'Delete Instruction Set' })).toHaveCount(0)
  })
})
