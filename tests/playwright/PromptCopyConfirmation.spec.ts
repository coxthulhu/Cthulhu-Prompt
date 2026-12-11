import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithWorkflowCollections } from '../fixtures/LibraryFixtures'
import { promptEditorSelector } from '../helpers/PromptCollectionSelectors'
import { readClipboardText, stubClipboard } from '../helpers/ClipboardHelpers'

/** Real Electron flows verify confirmation before clipboard and persistence changes. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Isolated library shared by each independently launched case. */
const LIBRARY_PATH = '/libraries/copy-confirmation'
/** Task root used to verify physical status-folder moves. */

/** Builds direct-copy and undecided prompts in the requested status with a usable workflow. */
const createCopyLibrary = (status: PromptStatus) => {
  /** Task data preserves an explicit no-workflow choice for the direct-copy prompt. */
  const tasks = createLibraryWithCollections(LIBRARY_PATH, [{
    folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'copy-tasks',
    prompts: [
      { id: 'direct', title: 'Direct', promptText: 'Direct body', workflows: null, status },
      { id: 'quick-workflow', title: 'Quick Workflow', promptText: 'Workflow body', status },
      { id: 'quick-none', title: 'Quick None', promptText: 'Plain body', status }
    // Final statuses record when the prompt was finalized.
    ].map((prompt) => ({ ...prompt, finalizedAt: '2026-10-01T10:00:00.000Z' }))
  }])
  /** Workflow fixture makes the selected choice observable in copied output. */
  const workflows = createLibraryWithWorkflowCollections(LIBRARY_PATH, [{
    folderName: 'Library', displayName: 'Library', collectionId: 'copy-library',
    workflows: [{ id: 'wrapper', title: 'Wrapper', workflowText: 'Wrapped [[PROMPT_TEXT]]' }]
  }])
  return { ...tasks, ...workflows }
}

describe('Prompt copy confirmation', () => {
  // Exercise every non-active status because each owns a different physical status folder.
  for (const status of [PromptStatus.Backlog, PromptStatus.Completed, PromptStatus.Archived]) {
    test(`${status}: confirms direct copy and keeps Set Workflow independent`, async ({ testSetup, electronApp }) => {
      testSetup.setLibraryFixtures(createCopyLibrary(status))
      testSetup.selectLibraryFixture(LIBRARY_PATH)
      /** Real window and navigation helpers exercise the visible status view. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
      await testHelpers.setupLibraryViaUI()
      await testHelpers.navigateToPromptCollections('Tasks')
      await stubClipboard(mainWindow)
      await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
      if (status !== PromptStatus.Backlog) {
        await mainWindow.getByTestId(`toggle-${status.toLowerCase()}-prompts-button`).click()
      }
      /** Selected filter must remain selected even after its copied prompt leaves the view. */
      const filter = mainWindow.getByTestId(`prompt-collection-${status.toLowerCase()}-filter`)
      await filter.click()
      /** Direct-copy editor begins with an explicit no-workflow choice. */
      const editor = mainWindow.locator(promptEditorSelector('direct'))
      await expect(editor.getByTestId('prompt-copy-button')).toBeVisible()
      await editor.getByTestId('prompt-workflow-button').click()
      /** Set Workflow saves only the workflow decision, without invoking copy confirmation. */
      const workflowDialog = mainWindow.getByRole('dialog', { name: 'Set Workflow', exact: true })
      await workflowDialog.getByTestId('prompt-tree-workflow-prompt-wrapper').click()
      await workflowDialog.getByTestId('prompt-workflow-confirm-button').click()
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'direct')))
        .toMatchObject({ status, workflows: [{ id: 'wrapper' }] })
      await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      /** Byte comparison catches unintended timestamp or selection edits during cancellation. */
      const original = await readRecord(electronApp, 'prompt', 'direct')
      await editor.getByTestId('prompt-copy-button').click()
      /** Informational dialog explains the source status and uses the approved action text. */
      const confirmation = mainWindow.getByRole('dialog', { name: 'Copy Task', exact: true })
      await expect(confirmation).toContainText(`Copying this task will move it from ${status} to In Progress.`)
      await expect(confirmation.getByTestId('prompt-confirm-copy-button')).toHaveText('Copy and Move')
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      expect(await readRecord(electronApp, 'prompt', 'direct')).toEqual(original)
      await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(confirmation).toBeHidden()
      await expect(editor.getByTestId('prompt-status-pill')).toHaveText(status)
      expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
      expect(await readRecord(electronApp, 'prompt', 'direct')).toEqual(original)
      await editor.getByTestId('prompt-copy-button').click()
      await confirmation.getByTestId('prompt-confirm-copy-button').click()
      await expect.poll(() => readClipboardText(mainWindow)).toBe('Wrapped Direct body')
      await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'direct')))
        .toMatchObject({ status: PromptStatus.InProgress, workflows: [{ id: 'wrapper' }] })
      await expect(filter).toHaveAttribute('aria-pressed', 'true')
      await expect(editor).toHaveCount(0)
      await expect(confirmation).toBeHidden()
    })

    // Both selector entry points must defer clipboard and saved selection until confirmation.
    for (const selectionMode of ['quick', 'double-click'] as const) {
      test(`${status}: stages ${selectionMode} choices until confirmation`, async ({ testSetup, electronApp }) => {
        testSetup.setLibraryFixtures(createCopyLibrary(status))
        testSetup.selectLibraryFixture(LIBRARY_PATH)
        /** Real window and navigation helpers exercise both selector copy decisions. */
        const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
        await testHelpers.setupLibraryViaUI()
        await testHelpers.navigateToPromptCollections('Tasks')
        await stubClipboard(mainWindow)
        if (status !== PromptStatus.Backlog) {
          await mainWindow.getByTestId(`toggle-${status.toLowerCase()}-prompts-button`).click()
        }
        /** Source filter remains selected after both confirmed moves. */
        const filter = mainWindow.getByTestId(`prompt-collection-${status.toLowerCase()}-filter`)
        await filter.click()
        // Both a real workflow and No workflow must wait for the same confirmation boundary.
        for (const choice of [
          { id: 'quick-workflow', title: 'Quick Workflow', option: 'prompt-tree-workflow-prompt-wrapper', output: 'Wrapped Workflow body', workflows: [{ id: 'wrapper' }] },
          { id: 'quick-none', title: 'Quick None', option: 'prompt-workflow-option-none', output: 'Plain body', workflows: null }
        ]) {
          await mainWindow.evaluate(() => navigator.clipboard.writeText('Keep clipboard'))
          /** Original bytes include the unset workflow decision and original status. */
          const original = await readRecord(electronApp, 'prompt', choice.id)
          /** Undecided editor exposes Copy without Workflow, Copy with Workflow, and Set Workflow just like an Active prompt. */
          const editor = mainWindow.locator(promptEditorSelector(choice.id))
          await expect(editor.getByTestId('prompt-workflow-button')).toBeVisible()
          await expect(editor.getByTestId('prompt-copy-button')).toHaveAttribute('aria-label', 'Copy without Workflow')
          await editor.getByTestId(selectionMode === 'quick'
            ? 'prompt-copy-with-workflow-button'
            : 'prompt-workflow-button').click()
          /** Picker appears before any copy confirmation. */
          const picker = mainWindow.getByRole('dialog', {
            name: selectionMode === 'quick' ? 'Copy with Workflow' : 'Set Workflow', exact: true
          })
          /** Confirmation must appear only after the chosen row is activated. */
          const confirmation = mainWindow.getByRole('dialog', { name: 'Copy Task', exact: true })
          await expect(picker).toBeVisible()
          await expect(confirmation).toBeHidden()
          if (selectionMode === 'quick') await picker.getByTestId(choice.option).click()
          else await picker.getByTestId(choice.option).dblclick()
          await expect(picker).toBeHidden()
          await expect(confirmation).toBeVisible()
          expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
          expect(await readRecord(electronApp, 'prompt', choice.id)).toEqual(original)
          if (choice.workflows) await mainWindow.keyboard.press('Escape')
          else await confirmation.getByRole('button', { name: 'Close', exact: true }).click()
          await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
          // An immediate read catches a cancelled copy that wrongly shows the 1.5 s copied state.
          if (selectionMode === 'quick') {
            expect(await editor.getByTestId('prompt-copy-with-workflow-button').getAttribute('aria-label')).toBe('Copy with Workflow')
          }
          await expect(editor.locator('.prompt-editor-metadata-workflow')).toHaveText('Not selected')
          await expect(editor.getByTestId('prompt-status-pill')).toHaveText(status)
          expect(await readClipboardText(mainWindow)).toBe('Keep clipboard')
          expect(await readRecord(electronApp, 'prompt', choice.id)).toEqual(original)
          await editor.getByTestId(selectionMode === 'quick'
            ? 'prompt-copy-with-workflow-button'
            : 'prompt-workflow-button').click()
          if (selectionMode === 'quick') await picker.getByTestId(choice.option).click()
          else await picker.getByTestId(choice.option).dblclick()
          await confirmation.getByTestId('prompt-confirm-copy-button').click()
          await expect.poll(() => readClipboardText(mainWindow)).toBe(choice.output)
          await expect.poll(async () => (await readRecord(electronApp, 'prompt', choice.id)))
            .toMatchObject({ status: PromptStatus.InProgress, workflows: choice.workflows })
          await expect(filter).toHaveAttribute('aria-pressed', 'true')
          await expect(editor).toHaveCount(0)
          await expect(confirmation).toBeHidden()
        }
      })
    }
  }
})
