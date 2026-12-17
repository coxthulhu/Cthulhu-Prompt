import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import type { Page } from '@playwright/test'
import type { AuthoritativeSnapshot } from '@shared/ipc/AuthoritativeSnapshot'
import { createPlaywrightTestSuite, type TestSetup } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithWorkflowCollections } from '../fixtures/LibraryFixtures'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { focusMonacoEditor, getEditorScrollTop, isMonacoEditorFocused, setMonacoSelections, waitForMonacoEditor } from '../helpers/MonacoHelpers'
import { PROMPT_COLLECTION_HOST_SELECTOR } from '../helpers/PromptCollectionSelectors'
import { readLibraryState } from '../helpers/UserPersistenceHelpers'
import { measureEditorCardGeometry } from '../helpers/CardGeometryHelpers'

/** Production controls, Monaco, SQLite, and library files are exercised together. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Isolated library identity shared by the two collection kinds. */
const LIBRARY = '/libraries/attached-note-ui'
/** Library-scoped visibility key used for persistence assertions. */
const LIBRARY_ID = createDeterministicId(LIBRARY)
/** Owner card and separate editor regions avoid ambiguous Monaco lookups. */
const OWNER = '[data-testid="prompt-editor-owner"]'
/** Main text editor excludes the attached note. */
const BODY = `${OWNER} .prompt-editor-body-editor-section`
/** Note text editor has its own focus, model, and viewport. */
const NOTE = `${OWNER} [data-testid="attached-note-editor"]`

/** Registered Monaco editor tagged with the number of public layout calls a test observed. */
type CountedEditor = NonNullable<Window['__cthulhuMonacoEditors']>[number]['editor'] & { layoutCount: number }

/** Starts two owners in either collection kind, optionally with an overflowing main document. */
const startNotes = async (testSetup: TestSetup, kind: 'prompt' | 'workflow', text = 'Owner text') => {
  /** Equivalent fixtures expose the same shared editor behavior. */
  const files = kind === 'prompt'
    ? createLibraryWithCollections(LIBRARY, [{ folderName: 'Content', displayName: 'Content', prompts: [
        { id: 'owner', title: 'Owner', promptText: text }, { id: 'neighbor', title: 'Neighbor', promptText: 'Neighbor text' }
      ] }])
    : createLibraryWithWorkflowCollections(LIBRARY, [{ folderName: 'Content', displayName: 'Content', workflows: [
        { id: 'owner', title: 'Owner', workflowText: text }, { id: 'neighbor', title: 'Neighbor', workflowText: 'Neighbor text' }
      ] }])
  testSetup.setLibraryFixtures(files)
  testSetup.selectLibraryFixture(LIBRARY)
  /** Real application and navigation helpers for this fixture. */
  const started = await testSetup.setupAndStart({ library: { scenario: 'none' } })
  await started.testHelpers.setupLibraryViaUI()
  /** Reused navigation remounts the screen without resetting session markers. */
  const openCollection = () => kind === 'prompt'
    ? started.testHelpers.navigateToPromptCollections('Content')
    : started.testHelpers.navigateToPromptCollections('Content')
  await openCollection()
  await waitForMonacoEditor(started.mainWindow, BODY)
  return { ...started, openCollection, active: `${LIBRARY}/DefaultProject/${kind === 'prompt' ? 'Prompts' : 'Workflows'}/Content/Active` }
}

/** Reads committed settings independently of the editable settings form. */
const readSettings = (page: Page) => page.evaluate(async () => {
  /** Main-process snapshots reveal whether invalid input was accidentally saved. */
  const result = await window.electron.ipcRenderer.invoke('load-system-settings')
  return result.snapshots.find((snapshot: AuthoritativeSnapshot) => snapshot.entityType === 'systemSettings')!.data
})

/** Measures actual Monaco viewports in units of their rendered line height. */
const readLineBudget = (page: Page) => page.locator(OWNER).evaluate((row) => {
  /** The main and note editors have separate registration entries. */
  const editors = window.__cthulhuMonacoEditors!.filter((entry) => row.contains(entry.container))
  /** Measures DOM height rather than comparing application sizing constants. */
  const measure = (selector: string) => {
    /** Hydrated root whose bounding box is the displayed viewport. */
    const root = row.querySelector<HTMLElement>(`${selector} .monaco-editor:has(.view-lines)` )!
    /** Rendered visual line height includes the current font setting. */
    const lineHeight = root.querySelector('.view-line')!.getBoundingClientRect().height
    /** Registry entry supplies unclamped wrapped content height. */
    const editor = editors.find((entry) => entry.container.contains(root))!.editor
    return { height: root.getBoundingClientRect().height, lineHeight, contentHeight: editor.getContentHeight() }
  }
  return { body: measure('.prompt-editor-body-editor-section'), note: measure('[data-testid="attached-note-editor"]') }
})

/** Checks row clipping and bottom alignment with a one-pixel tolerance. */
const expectCardFits = async (page: Page) => {
  await expect.poll(async () => {
    /** Natural child geometry catches clipping hidden by the card's pinned height. */
    const geometry = (await measureEditorCardGeometry(page, OWNER))!
    return Math.max(geometry.hiddenOverflowPx, Math.abs(geometry.bodyChildrenFillGapPx!), Math.abs(geometry.promptSidebarFillGapPx!))
  }).toBeLessThanOrEqual(1)
}

describe('Attached note editors', () => {
  test('history expands a hidden workflow attachment and falls back to its body after deletion', async ({ testSetup }) => {
    /** Two workflows let the test leave a collapsed note behind. */
    const { mainWindow: page } = await startNotes(testSetup, 'workflow')
    /** Note controls stay on the owner throughout the trip. */
    const owner = page.locator(OWNER)
    /** A different workflow creates the next visit. */
    const neighbor = page.getByTestId('prompt-tree-workflow-prompt-neighbor')
    await owner.getByTestId('attached-note-button').click()
    await expect.poll(() => isMonacoEditorFocused(page, NOTE)).toBe(true)
    await page.keyboard.insertText('Remember me')
    await page.keyboard.press('ArrowLeft')
    await owner.getByTestId('attached-note-header').click()
    await expect(page.locator(NOTE)).toHaveCount(0)
    await neighbor.click()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(() => isMonacoEditorFocused(page, NOTE)).toBe(true)
    expect(await page.locator(NOTE).evaluate((section) =>
      window.__cthulhuMonacoEditors!.find((item) => section.contains(item.container))!.editor.getPosition()!.column
    )).toBe(11)
    await owner.getByTestId('attached-note-button').click()
    await page.getByTestId('attached-note-confirm-delete').click()
    await expect(owner.getByTestId('attached-note-header')).toHaveCount(0)
    await neighbor.click()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(() => isMonacoEditorFocused(page, BODY)).toBe(true)
  })

  for (const kind of ['prompt', 'workflow'] as const) {
    test(`${kind} scrolls the hovered editor while its title or paired editor keeps focus`, async ({ testSetup }) => {
      /** Both documents overflow so either can scroll independently. */
      const text = Array(100).fill('Scrollable line').join('\n')
      /** The second card supplies a focus target outside the body and note under test. */
      const { mainWindow, testHelpers } = await startNotes(testSetup, kind, text)
      /** Card controls used to add the note and focus its title. */
      const owner = mainWindow.locator(OWNER)
      await owner.getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      await mainWindow.keyboard.insertText(text)
      await mainWindow.keyboard.press('Control+Home')

      /** Reveals the wheel target and measures the collection after moving the pointer. */
      const hoverEditor = async (selector: string) => {
        await testHelpers.scrollVirtualElementIntoView(PROMPT_COLLECTION_HOST_SELECTOR, selector, 0)
        await mainWindow.locator(`${selector} .monaco-editor`).first().hover({ position: { x: 40, y: 20 } })
        return testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)
      }
      /** Only the hovered editor may move in response to the wheel. */
      const expectEditorScroll = async (hovered: string, other: string) => {
        /** Collection offset before this gesture. */
        const collectionTop = await hoverEditor(hovered)
        /** Independent offsets before this gesture. */
        const [hoveredTop, otherTop] = await Promise.all([getEditorScrollTop(mainWindow, hovered), getEditorScrollTop(mainWindow, other)])
        await mainWindow.mouse.wheel(0, 120)
        await expect.poll(() => getEditorScrollTop(mainWindow, hovered)).toBeGreaterThan(hoveredTop!)
        expect(await getEditorScrollTop(mainWindow, other)).toBe(otherTop)
        expect(await testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)).toBe(collectionTop)
      }

      await expectEditorScroll(BODY, NOTE)
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      await focusMonacoEditor(mainWindow, BODY)
      await expectEditorScroll(NOTE, BODY)
      await expect.poll(() => isMonacoEditorFocused(mainWindow, BODY)).toBe(true)
      await owner.getByTestId('prompt-title').focus()
      await expectEditorScroll(NOTE, BODY)
      await expect(owner.getByTestId('prompt-title')).toBeFocused()

      /** Another card's title sends the same wheel input to the collection. */
      const neighborTitle = mainWindow.getByTestId('prompt-editor-neighbor').getByTestId('prompt-title')
      await neighborTitle.focus()
      /** Offsets distinguish collection scrolling from a second internal note scroll. */
      const collectionTop = await hoverEditor(NOTE)
      await expect(neighborTitle).toBeFocused()
      /** The note still has room to scroll when its owner loses focus. */
      const noteTop = await getEditorScrollTop(mainWindow, NOTE)
      await mainWindow.mouse.wheel(0, 120)
      await expect.poll(() => testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)).toBeGreaterThan(collectionTop)
      expect(await getEditorScrollTop(mainWindow, NOTE)).toBe(noteTop)
    })

    test(`${kind} focuses the correct editor from its padded background without changing selection`, async ({ testSetup }) => {
      const { mainWindow } = await startNotes(testSetup, kind)
      const owner = mainWindow.locator(OWNER)
      await owner.getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      await mainWindow.keyboard.insertText('Note text')

      for (const selector of [BODY, NOTE]) {
        await setMonacoSelections(mainWindow, selector, [{
          selectionStartLineNumber: 1, selectionStartColumn: 6,
          positionLineNumber: 1, positionColumn: 2
        }])
        const readSelection = () => mainWindow.locator(selector).evaluate((section) =>
          window.__cthulhuMonacoEditors!.find((entry) => section.contains(entry.container))!.editor.getSelections())
        const selection = await readSelection()
        const section = mainWindow.locator(selector)
        const size = await section.boundingBox()
        if (!size) throw new Error('Editor section is not visible')
        // Each edge is inside the padding, outside Monaco's own click handling.
        for (const position of [
          { x: size.width / 2, y: 2 },
          { x: size.width / 2, y: size.height - 2 },
          { x: 2, y: size.height / 2 },
          { x: size.width - 2, y: size.height / 2 }
        ]) {
          await owner.getByTestId('prompt-title').focus()
          await expect.poll(() => isMonacoEditorFocused(mainWindow, selector)).toBe(false)
          await section.click({ position })
          await expect.poll(() => isMonacoEditorFocused(mainWindow, selector)).toBe(true)
          expect(await readSelection()).toEqual(selection)
        }
      }
    })

    test(`${kind} moves the caret between the title, body, and note with arrows at document edges`, async ({ testSetup }) => {
      /** Two body lines separate edge crossings from ordinary line movement. */
      const { mainWindow } = await startNotes(testSetup, kind, 'First line\nSecond line')
      const owner = mainWindow.locator(OWNER)
      const title = owner.getByTestId('prompt-title')
      await owner.getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      await mainWindow.keyboard.insertText('Note first\nNote second')
      /** Reports the owner's focused field with its title offsets or Monaco cursor position. */
      const readFocus = () => owner.evaluate((row) => {
        /** Native title selection is reported as start and end offsets. */
        const input = row.querySelector<HTMLInputElement>('[data-testid="prompt-title"]')!
        if (document.activeElement === input) return { field: 'title', position: [input.selectionStart, input.selectionEnd] }
        for (const [field, selector] of [['body', '.prompt-editor-body-editor-section'], ['note', '[data-testid="attached-note-editor"]']]) {
          /** Registered editor inside this section owns its focus and cursor. */
          const editor = window.__cthulhuMonacoEditors!.find((entry) => row.querySelector(selector)!.contains(entry.container))!.editor
          const position = editor.getPosition()!
          if (editor.hasTextFocus()) return { field, position: [position.lineNumber, position.column] }
        }
        return { field: 'none', position: [] }
      })
      /** Presses one key and waits for the expected field and caret. */
      const press = async (key: string, field: string, position: number[]) => {
        await mainWindow.keyboard.press(key)
        await expect.poll(readFocus).toEqual({ field, position })
      }

      // A retained mid-body caret proves the title's ArrowDown lands at the body's start.
      await setMonacoSelections(mainWindow, BODY, [{ selectionStartLineNumber: 2, selectionStartColumn: 4, positionLineNumber: 2, positionColumn: 4 }])
      await title.focus()
      await title.evaluate((input: HTMLInputElement) => input.setSelectionRange(0, 0))
      // ArrowUp keeps focus in the title.
      await press('ArrowUp', 'title', [0, 0])
      await press('ArrowDown', 'body', [1, 1])
      await press('ArrowDown', 'body', [2, 1])
      // Reaching the last line is not enough; the first ArrowDown only moves to its end.
      await press('ArrowDown', 'body', [2, 12])
      for (const key of ['Shift+ArrowDown', 'Control+ArrowDown']) await press(key, 'body', [2, 12])
      // The note's retained end caret proves the crossing lands at its start.
      await press('ArrowDown', 'note', [1, 1])
      await press('ArrowDown', 'note', [2, 1])
      await press('ArrowDown', 'note', [2, 12])
      // The note's end does not continue into the neighboring editor.
      await press('ArrowDown', 'note', [2, 12])
      // Reaching the first line is not enough; the first ArrowUp only moves to its start.
      await press('ArrowUp', 'note', [1, 11])
      await press('ArrowUp', 'note', [1, 1])
      // A retained mid-body caret proves the note's ArrowUp lands at the body's end.
      await setMonacoSelections(mainWindow, BODY, [{ selectionStartLineNumber: 1, selectionStartColumn: 3, positionLineNumber: 1, positionColumn: 3 }])
      await press('ArrowUp', 'body', [2, 12])
      await press('ArrowUp', 'body', [1, 11])
      await press('ArrowUp', 'body', [1, 1])
      for (const key of ['Shift+ArrowUp', 'Control+ArrowUp']) await press(key, 'body', [1, 1])
      // A selection ending at the start collapses before the next ArrowUp leaves the body.
      await setMonacoSelections(mainWindow, BODY, [{ selectionStartLineNumber: 1, selectionStartColumn: 3, positionLineNumber: 1, positionColumn: 1 }])
      await press('ArrowUp', 'body', [1, 1])
      await press('ArrowUp', 'title', [5, 5])
    })

    test(`${kind} adds, edits, hides, restores, and deletes independently of its owner`, async ({ testSetup, electronApp }) => {
      /** Both owners start without notes or saved visibility. */
      const { mainWindow, testHelpers, openCollection } = await startNotes(testSetup, kind)
      /** Owner-scoped locators keep toolbar and header assertions unambiguous. */
      const owner = mainWindow.locator(OWNER)
      await expect(owner.getByTestId('attached-note-button')).toHaveAttribute('aria-label', 'Add attached note')
      await expect(owner.getByTestId('attached-note-header')).toHaveCount(0)
      /** Every creation path reveals the note and persists that choice atomically. */
      const neighborId = await mainWindow.evaluate((kind) => window.playwrightTestControls!.notes.createAttachedNote(kind, 'neighbor'), kind)
      await expect(mainWindow.getByTestId('prompt-editor-neighbor').getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'true')
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'attached-note', neighborId)).toEqual({ visible: true })

      await owner.getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      /** Once a note exists, the toolbar button only deletes it; the header expands and collapses it. */
      await expect(owner.getByTestId('attached-note-button')).toHaveAttribute('aria-label', 'Delete attached note')
      await expect(owner.getByTestId('attached-note-button').locator('svg.lucide-notebook-x path').first()).toBeVisible()
      await expect(owner.getByTestId('attached-note-indicator')).toHaveAttribute('data-edited', 'false')
      /** Creation establishes the owner timestamp; text-only note edits must leave it alone. */
      const ownerBefore = await mainWindow.evaluate((kind) => window.playwrightTestControls!.notes.getOwner(kind, 'owner'), kind)
      /** Real generated identity is stored separately from the owner file. */
      const noteId = ownerBefore!.attachedNoteId!
      await mainWindow.keyboard.insertText('Remember this note\nSecond line')
      await expect(owner.getByTestId('attached-note-indicator')).toHaveAttribute('data-edited', 'true')
      await expect(owner.getByTestId('prompt-title-status-indicator')).toHaveAttribute('data-edited', 'false')
      await expect(mainWindow.getByTestId('prompt-tree-status-indicator').first()).toHaveAttribute('data-edited', 'false')
      await expect(owner.getByTestId('attached-note-metadata')).toHaveText('Updated today')
      await expect(owner.getByTestId('attached-note-metadata')).toHaveAttribute('title', /.+/)
      await owner.getByTestId('attached-note-header').click()
      await expect(owner.getByTestId('attached-note-metadata')).toHaveText('Hidden')
      await expect(owner.getByTestId('attached-note-editor')).toHaveCount(0)
      await expect(owner.getByTestId('attached-note-indicator')).toHaveCount(0)
      await owner.getByTestId('attached-note-header').click()
      await waitForMonacoEditor(mainWindow, NOTE)
      await expect(owner.getByTestId('attached-note-header')).toBeFocused()
      await expect(owner.getByTestId('attached-note-indicator')).toHaveAttribute('data-edited', 'true')
      await mainWindow.evaluate(() => window.playwrightTestControls!.waitForMutations())
      // Waiting for mutations alone does not submit the note's pending autosave debounce.
      // Monaco's Windows text model retains CRLF in the Markdown body.
      await expect.poll(async () => (await readRecord(electronApp, 'note', noteId))?.noteText).toContain('Remember this note\r\nSecond line')
      expect(await mainWindow.evaluate((kind) => window.playwrightTestControls!.notes.getOwner(kind, 'owner'), kind)).toEqual(ownerBefore)
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'attached-note', noteId)).toEqual({ visible: true })
      await testHelpers.navigateToHomeScreen()
      await openCollection()
      await expect(owner.getByTestId('attached-note-indicator')).toHaveAttribute('data-edited', 'true')
      await expectCardFits(mainWindow)

      // Leaving the editor and closing the library must preserve text and SQLite visibility.
      await focusMonacoEditor(mainWindow, NOTE)
      await mainWindow.keyboard.press('Control+End')
      await mainWindow.keyboard.insertText(' saved on close')
      await testHelpers.navigateToHomeScreen()
      await testHelpers.clearLibraryViaUI()
      testSetup.selectLibraryFixture(LIBRARY)
      await testHelpers.setupLibraryViaUI()
      await openCollection()
      await waitForMonacoEditor(mainWindow, NOTE)
      await expect(owner.getByTestId('attached-note-indicator')).toHaveAttribute('data-edited', 'false')
      expect((await readRecord(electronApp, 'note', noteId))?.noteText).toContain('Second line saved on close')
      await owner.getByTestId('attached-note-header').click()
      await testHelpers.navigateToHomeScreen()
      await testHelpers.clearLibraryViaUI()
      testSetup.selectLibraryFixture(LIBRARY)
      await testHelpers.setupLibraryViaUI()
      await openCollection()
      await expect(owner.getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'false')

      // A collapsed note with text still confirms deletion from the toolbar button.
      await owner.getByTestId('attached-note-button').click()
      await expect(mainWindow.getByTestId('attached-note-confirm-delete')).toBeVisible()
      await mainWindow.keyboard.press('Escape')
      await expect(owner.getByTestId('attached-note-header')).toBeVisible()
      await owner.getByTestId('attached-note-button').click()
      await mainWindow.getByTestId('attached-note-confirm-delete').click()
      await expect(owner.getByTestId('attached-note-header')).toHaveCount(0)
      await mainWindow.evaluate(() => window.playwrightTestControls!.waitForMutations())
      expect(await readRecord(electronApp, 'note', noteId)).toBeNull()
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'attached-note', noteId)).toBeNull()
      await expect(owner.getByTestId('attached-note-button')).toHaveAttribute('aria-label', 'Add attached note')
      // The header only collapses a blank note; the toolbar button deletes it without confirmation.
      await owner.getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      await owner.getByTestId('attached-note-header').click()
      await expect(owner.getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'false')
      await owner.getByTestId('attached-note-button').click()
      await expect(owner.getByTestId('attached-note-header')).toHaveCount(0)
      await expect(mainWindow.getByTestId('attached-note-confirm-delete')).toHaveCount(0)
      await expect(owner.getByTestId('attached-note-button')).toHaveAttribute('aria-label', 'Add attached note')
      await mainWindow.evaluate(() => window.playwrightTestControls!.waitForMutations())
      expect(await readRecord(electronApp, 'note', noteId)).toBeNull()
    })

    test(`${kind} shares visual lines and keeps wrapped notes within the budget across resize and navigation`, async ({ testSetup, electronApp }) => {
      /** Forty physical lines force the main editor to use every available line. */
      const { mainWindow, testHelpers, openCollection } = await startNotes(testSetup, kind, Array(40).fill('Prompt line').join('\n'))
      await mainWindow.locator(OWNER).getByTestId('attached-note-button').click()
      await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      for (let lines = 1; lines <= 12; lines += 1) {
        if (lines > 1) await mainWindow.keyboard.press('Enter')
        await expect.poll(async () => {
          /** Real viewport differences detect one-line allocation errors. */
          const { body, note } = await readLineBudget(mainWindow)
          return Math.max(Math.abs(note.height - Math.min(lines, 10) * note.lineHeight), Math.abs(body.height - (35 - Math.min(lines, 10)) * body.lineHeight))
        }).toBeLessThanOrEqual(1)
      }
      await expectCardFits(mainWindow)
      await mainWindow.keyboard.press('Control+A')
      await mainWindow.keyboard.insertText('Wrapped note text '.repeat(30))
      await electronApp.evaluate(({ BrowserWindow }) => {
        /** A narrow Windows viewport forces additional soft wraps. */
        const window = BrowserWindow.getAllWindows()[0]!
        window.setSize(900, window.getBounds().height)
      })
      await waitForMonacoEditor(mainWindow, NOTE)
      await expect.poll(async () => {
        /** A single physical line must consume multiple visual lines. */
        const { note } = await readLineBudget(mainWindow)
        return note.height / note.lineHeight
      }).toBeGreaterThan(1)
      await expect.poll(async () => {
        /** The long prompt claims every unreserved line, so wrapped content stops at the ten reserved lines within the thirty-five-line total. */
        const { body, note } = await readLineBudget(mainWindow)
        return Math.max(Math.abs(body.height + note.height - 35 * body.lineHeight), Math.abs(note.height - Math.min(note.contentHeight, 10 * note.lineHeight)))
      }).toBeLessThanOrEqual(1)
      await testHelpers.navigateToHomeScreen()
      await openCollection()
      await waitForMonacoEditor(mainWindow, NOTE)
      await expectCardFits(mainWindow)
      await mainWindow.locator(OWNER).getByTestId('attached-note-header').click()
      await expect.poll(() => mainWindow.locator(`${BODY} .monaco-editor:has(.view-lines)`).evaluate((editor) => {
        /** Hiding the note returns all thirty-five lines to the main viewport. */
        const lineHeight = editor.querySelector('.view-line')!.getBoundingClientRect().height
        return Math.abs(editor.getBoundingClientRect().height - 35 * lineHeight)
      })).toBeLessThanOrEqual(1)
      await expectCardFits(mainWindow)
      // Rapid line insertions must leave the background tokenizer with a valid state for every line.
      expect(testSetup.getRendererErrors().filter((error) => error.message.includes('Cannot set null/undefined state'))).toEqual([])
    })

    test(`${kind} opens a note fully expanded and shares unused lines as the prompt grows`, async ({ testSetup }) => {
      /** One-line prompt text still displays its two-line minimum. */
      const { mainWindow, testHelpers, openCollection } = await startNotes(testSetup, kind)
      /** Polls both real viewports against expected line counts. */
      const expectLines = (bodyLines: number, noteLines: number) => expect.poll(async () => {
        const { body, note } = await readLineBudget(mainWindow)
        return Math.max(Math.abs(body.height - bodyLines * body.lineHeight), Math.abs(note.height - noteLines * note.lineHeight))
      }).toBeLessThanOrEqual(1)

      await test.step('Open the note without a collapsed frame or a second height change', async () => {
        // Observe painted frames from the Add click through Monaco taking focus.
        const frames = await mainWindow.locator(OWNER).evaluate((owner) => new Promise<Array<{ expanded: string | null; height: number }>>((resolve, reject) => {
          const samples: Array<{ expanded: string | null; height: number }> = []
          let focusedFrames = 0
          const deadline = performance.now() + 10_000
          const sample = () => {
            const header = owner.querySelector('[data-testid="attached-note-header"]')
            if (header) samples.push({ expanded: header.getAttribute('aria-expanded'), height: owner.getBoundingClientRect().height })
            const note = owner.querySelector('[data-testid="attached-note-editor"]')
            const editor = window.__cthulhuMonacoEditors?.find((entry) => note?.contains(entry.container))?.editor
            focusedFrames = editor?.hasTextFocus() ? focusedFrames + 1 : 0
            if (focusedFrames >= 3) resolve(samples)
            else if (performance.now() > deadline) reject(new Error('New note did not receive focus'))
            else requestAnimationFrame(sample)
          }
          requestAnimationFrame(sample)
          owner.querySelector<HTMLButtonElement>('[data-testid="attached-note-button"]')!.click()
        }))
        expect(frames.length).toBeGreaterThan(0)
        expect(frames.every((frame) => frame.expanded === 'true')).toBe(true)
        const heights = frames.map((frame) => frame.height)
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1)
        await expectCardFits(mainWindow)
        await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
      })

      await mainWindow.keyboard.insertText(Array(40).fill('Note line').join('\n'))
      // The note fills all thirty-three lines beyond the prompt's two-line minimum.
      await expectLines(2, 33)
      await expectCardFits(mainWindow)
      // Remounting resolves the same split from cached measurements.
      await testHelpers.navigateToHomeScreen()
      await openCollection()
      await waitForMonacoEditor(mainWindow, BODY)
      await waitForMonacoEditor(mainWindow, NOTE)
      await expectLines(2, 33)
      await expectCardFits(mainWindow)
      await focusMonacoEditor(mainWindow, BODY)
      await mainWindow.keyboard.press('Control+End')
      // Ten prompt lines take eight of the note's extra lines back.
      await mainWindow.keyboard.insertText(`\n${Array(9).fill('Prompt line').join('\n')}`)
      await expectLines(10, 25)
      await expectCardFits(mainWindow)
      // Thirty prompt lines stop at the note's ten reserved lines.
      await mainWindow.keyboard.insertText(`\n${Array(20).fill('Prompt line').join('\n')}`)
      await expectLines(25, 10)
      await expectCardFits(mainWindow)
    })
  }

  test('does not relayout a short note while the prompt height changes', async ({ testSetup }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    await mainWindow.locator(OWNER).getByTestId('attached-note-button').click()
    await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
    await mainWindow.keyboard.insertText('Note line')
    await mainWindow.locator(NOTE).evaluate((section) => {
      /** Hydrated note editor that carries its own relayout counter. */
      const editor = window.__cthulhuMonacoEditors!.find((entry) => section.contains(entry.container))!.editor as CountedEditor
      /** Original Monaco layout retained behind the counter. */
      const layout = editor.layout.bind(editor)
      editor.layoutCount = 0
      editor.layout = (...args) => {
        editor.layoutCount += 1
        layout(...args)
      }
    })
    await focusMonacoEditor(mainWindow, BODY)
    await mainWindow.keyboard.press('Control+End')
    // Each prompt line beyond its two-line minimum lowers the note's maximum without changing its one-line height.
    for (let lines = 2; lines <= 5; lines += 1) {
      await mainWindow.keyboard.press('Enter')
      await expect.poll(async () => {
        const { body, note } = await readLineBudget(mainWindow)
        return Math.max(Math.abs(body.height - lines * body.lineHeight), Math.abs(note.height - note.lineHeight))
      }).toBeLessThanOrEqual(1)
    }
    // A remounted note editor would report no count instead of zero.
    expect(await mainWindow.locator(NOTE).evaluate((section) => (window.__cthulhuMonacoEditors!
      .find((entry) => section.contains(entry.container))!.editor as CountedEditor).layoutCount)).toBe(0)
  })

  test('validates both line limits, persists valid settings, and gives the shared maximum priority over the prompt minimum', async ({ testSetup }) => {
    /** Short main text exposes the minimum-height conflict once the note consumes its five reserved lines. */
    const { mainWindow, testHelpers, openCollection } = await startNotes(testSetup, 'prompt')
    await testHelpers.navigateToSettingsScreen()
    /** Both fields remain editable while conflicting values are rejected. */
    const noteReserved = mainWindow.getByTestId('note-reserved-lines-input')
    /** Existing maximum now supplies the combined line budget. */
    const totalMax = mainWindow.getByTestId('max-lines-input')
    await expect(noteReserved).toHaveValue('10')
    for (const value of ['0', '21']) {
      await noteReserved.fill(value)
      await expect(mainWindow.getByTestId('note-reserved-lines-error')).toContainText('between 1 and 20')
    }
    await noteReserved.fill('20')
    await totalMax.fill('24')
    await expect(noteReserved).toHaveAttribute('aria-invalid', 'true')
    await expect(totalMax).toHaveAttribute('aria-invalid', 'true')
    await totalMax.blur()
    expect(await readSettings(mainWindow)).toMatchObject({ promptEditorMaxLines: 35 })
    await noteReserved.fill('5')
    await totalMax.fill('10')
    await mainWindow.getByTestId('min-lines-input').fill('10')
    await testHelpers.navigateToHomeScreen()
    await expect.poll(() => readSettings(mainWindow)).toMatchObject({ attachedNoteReservedLines: 5, promptEditorMaxLines: 10, promptEditorMinLines: 10 })
    await openCollection()
    await mainWindow.locator(OWNER).getByTestId('attached-note-button').click()
    await expect.poll(() => isMonacoEditorFocused(mainWindow, NOTE)).toBe(true)
    await mainWindow.keyboard.insertText(Array(8).fill('Note line').join('\n'))
    await expect.poll(async () => {
      /** The main minimum of ten must yield to the five remaining shared lines. */
      const { body, note } = await readLineBudget(mainWindow)
      return Math.max(Math.abs(body.height - 5 * body.lineHeight), Math.abs(note.height - 5 * note.lineHeight))
    }).toBeLessThanOrEqual(1)
    await expectCardFits(mainWindow)
    await testHelpers.navigateToSettingsScreen()
    await expect(noteReserved).toHaveValue('5')
    await noteReserved.fill('1')
    await testHelpers.navigateToHomeScreen()
    await expect.poll(() => readSettings(mainWindow)).toMatchObject({ attachedNoteReservedLines: 1 })
    await openCollection()
    await waitForMonacoEditor(mainWindow, NOTE)
    await expect.poll(async () => {
      /** The valid minimum of one note line leaves nine main-editor lines. */
      const { body, note } = await readLineBudget(mainWindow)
      return Math.max(Math.abs(body.height - 9 * body.lineHeight), Math.abs(note.height - note.lineHeight))
    }).toBeLessThanOrEqual(1)
    await expectCardFits(mainWindow)
  })
})
