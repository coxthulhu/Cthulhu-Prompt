import { readSystemSettings } from '../helpers/UserPersistenceHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { setNewPromptFocus } from '../helpers/SettingsHelpers'
import { getPromptEditorIds } from '../helpers/PromptCollectionHelpers'
import {
  focusMonacoEditor,
  getMonacoEditorText,
  isMonacoEditorFocused,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'
import {
  MONACO_PLACEHOLDER_SELECTOR,
  PROMPT_TITLE_SELECTOR,
  promptEditorSelector
} from '../helpers/PromptCollectionSelectors'
import {
  createLibraryWithCollections,
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'

/** Shared Electron fixtures for creation focus and its persistent setting. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('New prompt focus', () => {
  // Checks the default, actual saved JSON, renderer hydration, and Reset through the settings UI.
  test('defaults to Editor, persists Title, and resets to Editor', async ({ testSetup, electronApp }) => {
    /** Settings navigation uses an ordinary library so reload restores the screen. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()
    /** Existing dropdown and its row-local Reset action. */
    const selector = mainWindow.getByTestId('new-prompt-focus-selector')
    /** Reset must follow the same enabled state as the other settings. */
    const reset = mainWindow.getByTestId('editor-layout-new-prompt-focus-row').getByRole('button', { name: 'Reset', exact: true })
    await expect(selector).toHaveText('Editor')
    await expect(reset).toBeDisabled()
    await setNewPromptFocus(mainWindow, testHelpers, 'title')
    await expect.poll(async () => (await readSystemSettings(electronApp)).newPromptFocus).toBe('title')

    await mainWindow.reload()
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
    await testHelpers.navigateToSettingsScreen()
    await expect(selector).toHaveText('Title')
    await expect(reset).toBeEnabled()
    await reset.click()
    await expect(selector).toHaveText('Editor')
    await expect(reset).toBeDisabled()
    await expect.poll(async () => (await readSystemSettings(electronApp)).newPromptFocus).toBe('editor')
  })

  // Both content kinds share focus handling but have separate sidebar creation paths.
  for (const kind of ['prompt', 'workflow'] as const) {
    test(`focuses the configured field for new ${kind}s from the sidebar and divider`, async ({ testSetup }) => {
      // Each setting starts in its own empty collection so the sidebar action is available twice.
      const libraryPath = '/libraries/new-prompt-focus'
      const targets = ['title', 'editor'] as const
      const collections = targets.map((target) => ({ folderName: target, displayName: target }))
      testSetup.setLibraryFixtures(
        kind === 'prompt'
          ? createLibraryWithCollections(libraryPath, collections)
          : createLibraryWithWorkflowCollections(libraryPath, collections)
      )
      testSetup.selectLibraryFixture(libraryPath)
      /** Window and navigation helpers for the selected content kind. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
      expect((await testHelpers.setupLibraryViaUI()).libraryReady).toBe(true)
      /** Sidebar group owning the newly created rows. */
      const group = kind === 'prompt' ? 'active' : 'workflow'
      /** Task prompts have a status action; workflows have a root empty-state action. */
      const sidebarAction = kind === 'prompt' ? 'prompt-tree-active-empty-status' : 'prompt-tree-workflow-empty-state'

      for (const target of targets) {
        await test.step(`Focus the ${target} after both creation actions`, async () => {
          await setNewPromptFocus(mainWindow, testHelpers, target)
          await testHelpers.navigateToPromptCollections(target)
          for (const action of [sidebarAction, 'prompt-divider-add-initial']) {
            /** Existing IDs distinguish the inserted row without relying on fallback-title text. */
            const previousIds = await getPromptEditorIds(mainWindow)
            await mainWindow.getByTestId(action).click()
            await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(previousIds.length + 1)
            /** Generated ID connects the editor, title, and selected sidebar row. */
            const createdId = (await getPromptEditorIds(mainWindow)).find((id) => !previousIds.includes(id))!
            /** Editor selector used to wait through Monaco hydration before checking the final focus. */
            const editorSelector = promptEditorSelector(createdId)
            await waitForMonacoEditor(mainWindow, editorSelector)
            if (target === 'title') {
              await expect(mainWindow.locator(editorSelector).locator(PROMPT_TITLE_SELECTOR)).toBeFocused()
              await expect.poll(() => isMonacoEditorFocused(mainWindow, editorSelector)).toBe(false)
              await mainWindow.keyboard.type('New title')
              await expect(mainWindow.locator(editorSelector).locator(PROMPT_TITLE_SELECTOR)).toHaveValue('New title')
            } else {
              await expect.poll(() => isMonacoEditorFocused(mainWindow, editorSelector)).toBe(true)
            }
            await expect(mainWindow.getByTestId(`prompt-tree-${group}-prompt-${createdId}`)).toHaveAttribute('aria-current', 'true')
          }
        })
      }
    })
  }

  // Focus the user moves while the new editor hydrates must win over the queued creation focus.
  for (const target of ['new prompt title', 'existing prompt editor'] as const) {
    test(`keeps focus moved to the ${target} before the new prompt hydrates`, async ({ testSetup }) => {
      /** Sample collection supplies an existing editor beside the inserted prompt. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
      await testHelpers.navigateToPromptCollections('Development')
      /** Existing editor hydrated before the queue pauses so it can take focus. */
      const existingEditorSelector = promptEditorSelector('dev-1')
      await waitForMonacoEditor(mainWindow, existingEditorSelector)
      /** Existing IDs distinguish the inserted row without relying on fallback-title text. */
      const previousIds = await getPromptEditorIds(mainWindow)

      // Paused hydration keeps the creation focus queued while the user focuses another field.
      await mainWindow.evaluate(() => window.svelteVirtualWindowTestControls!.pauseMonacoHydration())
      await mainWindow.getByTestId('prompt-divider-add-after-dev-1').click()
      await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(previousIds.length + 1)
      /** Generated ID of the inserted prompt whose editor is still a placeholder. */
      const createdId = (await getPromptEditorIds(mainWindow)).find((id) => !previousIds.includes(id))!
      /** Inserted editor that would take focus once it hydrates. */
      const createdEditorSelector = promptEditorSelector(createdId)
      /** Inserted title, available before its editor hydrates. */
      const createdTitle = mainWindow.locator(createdEditorSelector).locator(PROMPT_TITLE_SELECTOR)
      if (target === 'new prompt title') await createdTitle.click()
      else await focusMonacoEditor(mainWindow, existingEditorSelector)
      // The user's focus must move before the new editor hydrates for this to exercise the race.
      await expect(mainWindow.locator(createdEditorSelector).locator(MONACO_PLACEHOLDER_SELECTOR)).toBeAttached()

      await mainWindow.evaluate(() => window.svelteVirtualWindowTestControls!.resumeMonacoHydration())
      await waitForMonacoEditor(mainWindow, createdEditorSelector)
      // Typing lands wherever focus ended up, so the default Editor focus setting would steal this text.
      await mainWindow.keyboard.type('Typed')
      if (target === 'new prompt title') await expect(createdTitle).toHaveValue('Typed')
      else await expect.poll(() => getMonacoEditorText(mainWindow, existingEditorSelector)).toContain('Typed')
    })
  }
})
