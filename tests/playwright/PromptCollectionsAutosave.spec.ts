import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import {
  waitForMonacoEditor,
  focusMonacoEditor,
  getMonacoEditorText,
  getMonacoCursorPosition,
  isMonacoEditorFocused
} from '../helpers/MonacoHelpers'
import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import { pauseEditorClock, waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const DEVELOPMENT_EDITOR = '[data-testid="prompt-editor-dev-1"]'

describe('Prompt Collections Autosave (Svelte)', () => {
  test('restarts the autosave delay after each edit', async ({ testSetup, electronApp }) => {
    /** Sample prompt with a known SQLite record. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })
    await testHelpers.navigateToPromptCollections('Development')
    await focusMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)
    await pauseEditorClock(mainWindow)

    /** Wait for submitted writes without flushing the pending debounce timer. */
    const readSavedText = async () => {
      await mainWindow.evaluate(() => window.playwrightTestControls!.waitForMutations())
      return (await readRecord(electronApp, 'prompt', 'dev-1'))!.promptText
    }
    /** The original text must survive past the first edit's deadline. */
    const originalText = await readSavedText()
    await mainWindow.keyboard.insertText('autosave-')
    await mainWindow.clock.runFor(AUTOSAVE_MS - 1)
    await mainWindow.keyboard.insertText('reset')
    await mainWindow.clock.runFor(AUTOSAVE_MS - 1)
    expect(await readSavedText()).toBe(originalText)
    await mainWindow.clock.runFor(1)
    expect(await readSavedText()).toContain('autosave-reset')
    await mainWindow.clock.resume()
  })

  test('keeps the Monaco editor focused after autosave completes', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    const marker = '[autosave-focus-check]'

    await focusMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)
    await mainWindow.keyboard.type(marker, { delay: 50 })

    const contentAfterTyping = await getMonacoEditorText(mainWindow, DEVELOPMENT_EDITOR)
    expect(contentAfterTyping).toContain(marker)

    const cursorBeforeAutosave = await getMonacoCursorPosition(mainWindow, DEVELOPMENT_EDITOR)
    expect(cursorBeforeAutosave).not.toBeNull()
    expect(cursorBeforeAutosave?.column ?? 0).toBeGreaterThan(1)

    await expect.poll(() => readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).toContain(marker)
    await waitForRendererPersistence(mainWindow)

    const cursorAfterAutosave = await getMonacoCursorPosition(mainWindow, DEVELOPMENT_EDITOR)
    expect(cursorAfterAutosave).toEqual(cursorBeforeAutosave)

    const stillFocused = await isMonacoEditorFocused(mainWindow, DEVELOPMENT_EDITOR)
    expect(stillFocused).toBe(true)

    await mainWindow.keyboard.type('!', { delay: 50 })

    const cursorAfterSecondType = await getMonacoCursorPosition(mainWindow, DEVELOPMENT_EDITOR)
    expect(cursorAfterSecondType?.lineNumber).toBe(cursorBeforeAutosave?.lineNumber)
    expect(cursorAfterSecondType?.column ?? 0).toBe((cursorBeforeAutosave?.column ?? 0) + 1)
  })

  test('retains typed content when switching collections immediately after typing', async ({
    testSetup,
    electronApp
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    const marker = '[autosave-switch-immediate]'
    await focusMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)
    await mainWindow.keyboard.type(marker, { delay: 50 })

    const contentAfterTyping = await getMonacoEditorText(mainWindow, DEVELOPMENT_EDITOR)
    expect(contentAfterTyping).toContain(marker)

    await testHelpers.navigateToPromptCollections('Examples')
    await expect
      .poll(async () => (await testHelpers.verifyPromptVisible('Simple Greeting')).found)
      .toBe(true)

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    await expect
      .poll(
        async () => {
          return await readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)
        },
        { timeout: 5000 }
      )
      .toContain(marker)

    await expect
      .poll(async () => getMonacoEditorText(mainWindow, DEVELOPMENT_EDITOR), {
        timeout: 5000
      })
      .toContain(marker)
  })

  test('retains typed content when switching collections after autosave completes', async ({
    testSetup,
    electronApp
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    const marker = '[autosave-switch-after-save]'
    await focusMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)
    await mainWindow.keyboard.type(marker, { delay: 50 })

    await expect.poll(() => readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).toContain(marker)
    await waitForRendererPersistence(mainWindow)

    await testHelpers.navigateToPromptCollections('Examples')
    await expect
      .poll(async () => (await testHelpers.verifyPromptVisible('Simple Greeting')).found)
      .toBe(true)

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    await expect
      .poll(async () => getMonacoEditorText(mainWindow, DEVELOPMENT_EDITOR), {
        timeout: 5000
      })
      .toContain(marker)
  })

  test('flushes pending prompt autosave before closing the library', async ({
    testSetup,
    electronApp
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'sample' }
    })

    await testHelpers.navigateToPromptCollections('Development')
    await waitForMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)

    const marker = '[autosave-close-immediate]'
    await focusMonacoEditor(mainWindow, DEVELOPMENT_EDITOR)
    await mainWindow.keyboard.insertText(marker)
    await expect.poll(() => getMonacoEditorText(mainWindow, DEVELOPMENT_EDITOR)).toContain(marker)

    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    await testHelpers.setupLibraryViaUI()

    const persistedPrompt = await readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)
    expect(persistedPrompt).toContain(marker)
  })
})
