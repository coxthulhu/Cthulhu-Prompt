import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import {
  createLibraryWithCollections,
  createLibraryWithWorkflowCollections
} from '../fixtures/LibraryFixtures'
import { focusMonacoEditor, getMonacoEditorText, getMonacoCursorPosition, waitForMonacoEditor } from '../helpers/MonacoHelpers'

/** Shared Electron fixtures and assertions for library lifecycle regressions. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Builds libraries with matching entity IDs to expose stale records and revisions. */
const createSwitchingLibrary = (path: string, label: string): Record<string, string | null> => ({
  ...createLibraryWithCollections(path, [{
    folderName: 'Prompts',
    displayName: `${label} Prompts`,
    promptCollectionId: 'shared-prompt-collection',
    prompts: [{ id: 'shared-prompt', title: `${label} Prompt`, promptText: `${label} prompt body` }]
  }]),
  ...createLibraryWithWorkflowCollections(path, [{
    folderName: 'Workflows',
    displayName: `${label} Workflows`,
    collectionId: 'shared-workflow-collection',
    workflows: [{ id: 'shared-workflow', title: `${label} Workflow`, workflowText: `${label} workflow body` }]
  }])
})

describe('Library switching', () => {
  // Exercise both content types because their authoritative and client-state collections differ.
  for (const kind of ['prompt', 'workflow'] as const) {
    test(`flushes ${kind} edits across repeated close and reopen`, async ({ testSetup, electronApp }) => {
      /** Library reopened without restarting Electron. */
      const path = `/libraries/reopen-${kind}`
      testSetup.setLibraryFixtures(createSwitchingLibrary(path, 'A'))
      testSetup.selectLibraryFixture(path)
      /** Running application and its UI helpers. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
      /** Shared content editor whose persisted text must survive every teardown. */
      const editor = `[data-testid="prompt-editor-shared-${kind}"]`
      /** collection containing this content type. */
      const collection = kind === 'prompt' ? 'A Prompts' : 'A Workflows'
      await testHelpers.setupLibraryViaUI()

      for (const cycle of [1, 2]) {
        const expectedText = `A ${kind} body saved-1${cycle === 2 ? ' saved-2' : ''}`
        await testHelpers.navigateToPromptCollections(collection)
        await focusMonacoEditor(mainWindow, editor)
        await mainWindow.keyboard.press('Control+End')
        /** Block persistence so closing must wait for this edit before clearing memory. */
        const updateChannel = kind === 'prompt' ? 'update-prompt' : 'update-prompt-workflow'
        await testSetup.pauseIpcChannel(updateChannel)
        /** Cursor captured before unmounting to verify saved editor UI state also survives. */
        let savedCursor: Awaited<ReturnType<typeof getMonacoCursorPosition>> = null
        try {
          await mainWindow.keyboard.insertText(` saved-${cycle}`)
          savedCursor = await getMonacoCursorPosition(mainWindow, editor)
          await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe(expectedText)
          await testHelpers.navigateToHomeScreen()
          await mainWindow.locator('[data-testid="close-library-button"]').click()
          await expect(mainWindow.locator('[data-testid="open-library-button"]')).toBeDisabled()
          await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toContainText(path.split('/').at(-1)! + '.cthulhuprompt')
        } finally {
          await testSetup.resumeIpcChannel(updateChannel)
        }
        await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toHaveCount(0)
        testSetup.selectLibraryFixture(path)
        await testHelpers.setupLibraryViaUI()
        const savedText = kind === 'prompt'
          ? (await readRecord(electronApp, 'prompt', 'shared-prompt'))?.promptText
          : (await readRecord(electronApp, 'promptWorkflow', 'shared-workflow'))?.workflowText
        expect(savedText).toBe(expectedText)
        await testHelpers.navigateToPromptCollections(collection)
        await waitForMonacoEditor(mainWindow, editor)
        await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe(expectedText)
        await expect.poll(() => getMonacoCursorPosition(mainWindow, editor)).toEqual(savedCursor)
        await expect(mainWindow.locator('[role="dialog"]')).toHaveCount(0)
      }
    })
  }

  test('switches A to B to A and reselects A without retaining content from another library', async ({ testSetup }) => {
    /** First library uses the same entity IDs as the second library. */
    const pathA = '/libraries/switch-a'
    /** Second library has different content under those shared IDs. */
    const pathB = '/libraries/switch-b'
    testSetup.setLibraryFixtures({
      ...createSwitchingLibrary(pathA, 'A'),
      ...createSwitchingLibrary(pathB, 'B')
    })
    /** Application stays running through every direct library selection. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })

    // The first A visit queues edits; returning to A must read those edits from persistence.
    for (const [visit, label] of ['A', 'B', 'A', 'A'].entries()) {
      await testHelpers.navigateToHomeScreen()
      testSetup.selectLibraryFixture(label === 'A' ? pathA : pathB)
      await testHelpers.setupLibraryViaUI()
      await expect(mainWindow.getByTestId('new-tab-button')).toBeEnabled()
      await testHelpers.navigateToHomeScreen()
      await expect(mainWindow.locator('[data-testid="open-library-button"]')).toBeEnabled()
      await expect(mainWindow.locator('[data-testid="library-ready-path"]')).toContainText('switch-' + label.toLowerCase() + '.cthulhuprompt')
      for (const kind of ['prompt', 'workflow'] as const) {
        /** Displayed root name selected through the default project. */
        const folderName = `${label} ${kind === 'prompt' ? 'Prompts' : 'Workflows'}`
        await testHelpers.navigateToPromptCollections(folderName)
        /** Editor reused across libraries to expose stale full-content snapshots. */
        const editor = `[data-testid="prompt-editor-shared-${kind}"]`
        await waitForMonacoEditor(mainWindow, editor)
        await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe(
          `${label} ${kind} body${label === 'A' && visit > 0 ? ' saved' : ''}`
        )
        if (visit === 0) {
          await focusMonacoEditor(mainWindow, editor)
          await mainWindow.keyboard.press('Control+End')
          await mainWindow.keyboard.insertText(' saved')
        }
      }
      await expect(mainWindow.locator('[role="dialog"]')).toHaveCount(0)
    }
  })
})
