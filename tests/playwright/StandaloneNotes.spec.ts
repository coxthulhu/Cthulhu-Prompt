import type { ElectronApplication, Page } from '@playwright/test'
import { createPlaywrightTestSuite, type TestSetup } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'
import { getMonacoEditorText, isMonacoEditorFocused, setMonacoSelections, waitForMonacoEditor } from '../helpers/MonacoHelpers'
import { getPromptEditorIds } from '../helpers/PromptCollectionHelpers'
import { PROMPT_COLLECTION_HOST_SELECTOR, PROMPT_EDITOR_PREFIX_SELECTOR, promptEditorSelector, promptTreePromptSelector } from '../helpers/PromptCollectionSelectors'
import { readOrder, readRecord } from '../helpers/LibraryDatabaseHelpers'

/** Real Electron coverage for separating attached notes and editing the resulting standalone notes. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Isolated library shared by every standalone-note scenario. */
const LIBRARY = '/libraries/standalone-notes'
/** Stable collection IDs let persisted order assertions read the collection directly. */
const COLLECTION_ID = { prompt: 'notes-prompts', instructionSet: 'notes-instruction-sets' } as const
/** Owner card whose attachment is separated. */
const OWNER = promptEditorSelector('owner')
/** Full-screen editor used by the single-prompt scenario. */
const SCREEN = '[data-testid="single-prompt-screen"]'

/** Starts a collection with optional filler entries above the owner and one neighbor below it. */
const startNotes = async (testSetup: TestSetup, kind: 'prompt' | 'instructionSet', fillerCount = 0) => {
  /** Leading entries give the owner room to sit at the bottom of the viewport. */
  const fillers = Array.from({ length: fillerCount }, (_, index) => ({ id: `filler-${index}`, title: `Filler ${index}`, text: `Filler ${index}\nSecond line\nThird line` }))
  /** Ordered entries shared by both collection kinds. */
  const entries = [...fillers, { id: 'owner', title: 'Owner', text: 'Owner text' }, { id: 'neighbor', title: 'Neighbor', text: 'Neighbor text' }]
  testSetup.setLibraryFixtures(kind === 'prompt'
    ? createLibraryWithCollections(LIBRARY, [{ folderName: 'Content', displayName: 'Content', promptCollectionId: COLLECTION_ID.prompt,
        prompts: entries.map(({ id, title, text }) => ({ id, title, promptText: text })) }])
    : createLibraryWithInstructionSetCollections(LIBRARY, [{ folderName: 'Content', displayName: 'Content', collectionId: COLLECTION_ID.instructionSet,
        instructionSets: entries.map(({ id, title, text }) => ({ id, title, instructionSetText: text })) }]))
  testSetup.selectLibraryFixture(LIBRARY)
  /** Application, window, and navigation helpers for this fixture. */
  const started = await testSetup.setupAndStart({ library: { scenario: 'none' } })
  await started.testHelpers.setupLibraryViaUI()
  await started.testHelpers.navigateToPromptCollections('Content')
  // Fillers push the owner past the virtual window's mounted range, so reveal it through the tree.
  if (fillerCount) await started.mainWindow.locator(promptTreePromptSelector('owner', kind === 'prompt' ? 'active' : 'instruction-set')).click()
  await waitForMonacoEditor(started.mainWindow, OWNER)
  return started
}

/** Adds an attached note to the scoped owner and types its text through Monaco. */
const addAttachedNote = async (page: Page, ownerSelector: string, text: string) => {
  await page.locator(ownerSelector).getByTestId('attached-note-button').click()
  await expect.poll(() => isMonacoEditorFocused(page, `${ownerSelector} [data-testid="attached-note-editor"]`)).toBe(true)
  await page.keyboard.insertText(text)
}

/** Separates the owner's attachment in the collection screen and returns the new card's ID. */
const separateNote = async (page: Page, text = 'Separated text'): Promise<string> => {
  await addAttachedNote(page, OWNER, text)
  /** Existing cards distinguish the separated note without reading generated IDs. */
  const previousIds = await getPromptEditorIds(page)
  await page.locator(OWNER).getByTestId('attached-note-separate-button').click()
  await expect.poll(async () => (await getPromptEditorIds(page)).length).toBe(previousIds.length + 1)
  /** Generated ID kept from the attachment. */
  const noteId = (await getPromptEditorIds(page)).find((id) => !previousIds.includes(id))!
  // Focus lands only after the new row's Monaco hydrates, so callers can type immediately.
  await expect.poll(() => isMonacoEditorFocused(page, promptEditorSelector(noteId))).toBe(true)
  return noteId
}

/** Reads the selection and internal scroll offset of the only Monaco editor inside one section. */
const readViewState = (page: Page, selector: string) => page.locator(selector).evaluate((section) => {
  /** Registry entry owning the editor inside this section. */
  const editor = window.__cthulhuMonacoEditors!.find((entry) => section.contains(entry.container))!.editor
  /** Primary selection with its direction preserved. */
  const selection = editor.getSelection()!
  return {
    selection: [selection.selectionStartLineNumber, selection.selectionStartColumn, selection.positionLineNumber, selection.positionColumn],
    scrollTop: editor.getScrollTop()
  }
})

/** Reads the persisted active order as kind-qualified entries. */
const readEntries = async (app: ElectronApplication, kind: 'prompt' | 'instructionSet') =>
  (await readOrder(app, COLLECTION_ID[kind])).categories.flatMap((group) => group.entries.map((entry) => `${entry.kind}:${entry.id}`))

describe('Standalone notes', () => {
  for (const kind of ['prompt', 'instructionSet'] as const) {
    // Covers the Separate Note visibility rule, the note card variant, focus, the tree row, counts, and persistence.
    test(`${kind} separates an attached note into a focused note card after its owner`, async ({ testSetup, electronApp }) => {
      const { mainWindow } = await startNotes(testSetup, kind)
      /** Owner controls used to collapse and separate the attachment. */
      const owner = mainWindow.locator(OWNER)
      await addAttachedNote(mainWindow, OWNER, 'Separated text')
      /** Separation is offered only while the attachment is expanded. */
      const separateButton = owner.getByTestId('attached-note-separate-button')
      await expect(separateButton).toBeVisible()
      await owner.getByTestId('attached-note-header').click()
      await expect(owner.getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'false')
      await expect(separateButton).toHaveCount(0)
      await owner.getByTestId('attached-note-header').click()
      await expect(owner.getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'true')

      await separateButton.click()
      await expect(owner.getByTestId('attached-note-header')).toHaveCount(0)
      await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(3)
      /** The separated note keeps the attachment's generated ID. */
      const noteId = (await getPromptEditorIds(mainWindow))[1]!
      expect(await getPromptEditorIds(mainWindow)).toEqual(['owner', noteId, 'neighbor'])
      /** Standalone note card rendered after its former owner. */
      const noteSelector = promptEditorSelector(noteId)
      /** Note card controls and metadata. */
      const card = mainWindow.locator(noteSelector)
      await waitForMonacoEditor(mainWindow, noteSelector)
      await expect.poll(() => isMonacoEditorFocused(mainWindow, noteSelector)).toBe(true)
      expect(await getMonacoEditorText(mainWindow, noteSelector)).toBe('Separated text')

      await expect(card.getByTestId('prompt-title')).toHaveCSS('font-style', 'italic')
      await expect(card.getByTestId('prompt-note-label')).toHaveText('Note')
      await expect(card.getByTestId('prompt-modified-time')).toContainText('Updated')
      await expect(card.getByTestId('prompt-open-button')).toBeVisible()
      await expect(card.getByTestId(kind === 'prompt' ? 'prompt-status-pill' : 'prompt-archive-button')).toBeVisible()
      for (const absent of ['prompt-token-count', 'prompt-copy-button', 'prompt-instruction-set-button', 'prompt-instruction-set-parameters-toolbar', 'attached-note-button']) {
        await expect(card.getByTestId(absent)).toHaveCount(0)
      }

      /** Tree row selected for the new note in the collection's active tree. */
      const treeRow = mainWindow.locator(promptTreePromptSelector(noteId, kind === 'prompt' ? 'active' : 'instruction-set'))
      await expect(treeRow).toHaveAttribute('aria-current', 'true')
      await expect(treeRow.locator('.prompt-tree-prompt-label')).toHaveCSS('font-style', 'italic')
      await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toContainText('Active 3')
      await expect(mainWindow.locator('[data-testid="sidebar-prompt-status-accordion-header-active"] .cthulhuUiAccordionCount')).toHaveText('3')

      await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({
        kind: 'standalone',
        noteText: 'Separated text',
        status: kind === 'prompt' ? 'Todo' : 'Active'
      })
      await expect.poll(() => readEntries(electronApp, kind)).toEqual([`${kind}:owner`, `note:${noteId}`, `${kind}:neighbor`])
      await expect.poll(async () => (await readRecord(electronApp, kind === 'prompt' ? 'prompt' : 'promptInstructionSet', 'owner'))?.attachedNoteId).toBeUndefined()
    })
  }

  for (const kind of ['prompt', 'instructionSet'] as const) {
    // Right-clicking Add Task offers Add Note, which creates an empty focused note at that divider with the view's status.
    test(`${kind} adds a standalone note from the divider's right-click menu`, async ({ testSetup, electronApp }) => {
      const { mainWindow } = await startNotes(testSetup, kind)
      /** Add button on the divider between the owner and its neighbor. */
      const addButton = mainWindow.getByTestId('prompt-divider-add-after-owner')
      /** Separator lines whose border color shows the divider highlight. */
      const separators = addButton.locator('xpath=ancestor::div[contains(@class, "promptDividerContent")]').locator('.cthulhuUiSeparator')
      /** Accent separator color resolved through the palette. */
      const accentColor = await mainWindow.evaluate(() => {
        /** Temporary element converts the palette variable into the computed color format. */
        const reference = document.createElement('span')
        reference.style.color = 'var(--ui-accent-normal-border)'
        document.body.append(reference)
        /** Computed accent color in the browser's color format. */
        const color = getComputedStyle(reference).color
        reference.remove()
        return color
      })
      await addButton.click({ button: 'right' })
      /** Menu portalled out of the divider. */
      const menu = mainWindow.getByTestId('prompt-divider-add-after-owner-menu')
      await expect(menu.getByRole('menuitem')).toHaveText([kind === 'prompt' ? 'Add Task' : 'Add Instruction Set', 'Add Note'])
      /** Note item; hovering it leaves the divider, which must stay highlighted while its menu is open. */
      const noteItem = mainWindow.getByTestId('prompt-divider-add-after-owner-menu-note')
      await noteItem.hover()
      // Let any hover-exit border transition settle so only the open-menu state can keep the accent.
      await separators.evaluateAll((elements) => Promise.all(elements.flatMap((element) => element.getAnimations()).map((animation) => animation.finished)))
      expect(await separators.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).borderTopColor))).toEqual([accentColor, accentColor])
      await noteItem.click()
      await expect(menu).toHaveCount(0)

      await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(3)
      /** Generated ID of the note created between the owner and its neighbor. */
      const noteId = (await getPromptEditorIds(mainWindow))[1]!
      expect(await getPromptEditorIds(mainWindow)).toEqual(['owner', noteId, 'neighbor'])
      /** Standalone note card that receives focus like a newly added task. */
      const noteSelector = promptEditorSelector(noteId)
      await expect(mainWindow.locator(noteSelector).getByTestId('prompt-note-label')).toHaveText('Note')
      await expect.poll(() => isMonacoEditorFocused(mainWindow, noteSelector)).toBe(true)
      await expect(mainWindow.locator(promptTreePromptSelector(noteId, kind === 'prompt' ? 'active' : 'instruction-set'))).toHaveAttribute('aria-current', 'true')
      await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({
        kind: 'standalone',
        noteText: '',
        title: '',
        fallbackTitle: 'New Note',
        status: kind === 'prompt' ? 'Todo' : 'Active'
      })
      await expect.poll(() => readEntries(electronApp, kind)).toEqual([`${kind}:owner`, `note:${noteId}`, `${kind}:neighbor`])
    })
  }

  // Only the divider's clickable targets open its menu, and the chevron offers the same menu on left-click.
  test('opens the divider menu from a separator and the chevron', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    /** Menu belonging to the divider between the owner and its neighbor. */
    const menu = mainWindow.getByTestId('prompt-divider-add-after-owner-menu')
    // The row's top-left corner lies above the centered separator hit area.
    await mainWindow.getByTestId('prompt-divider-add-after-owner').locator('xpath=ancestor::div[contains(@class, "promptDividerContent")]')
      .click({ button: 'right', position: { x: 2, y: 2 } })
    await expect(menu).toHaveCount(0)
    await mainWindow.getByTestId('prompt-divider-add-after-owner-separator-left').click({ button: 'right' })
    await mainWindow.getByTestId('prompt-divider-add-after-owner-menu-content').click()
    await expect(menu).toHaveCount(0)
    await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(3)
    /** Task created at the separator's divider. */
    const taskId = (await getPromptEditorIds(mainWindow))[1]!
    await expect(mainWindow.locator(promptEditorSelector(taskId)).getByTestId('prompt-note-label')).toHaveCount(0)
    await expect.poll(() => readEntries(electronApp, 'prompt')).toEqual(['prompt:owner', `prompt:${taskId}`, 'prompt:neighbor'])

    /** Menu belonging to the final divider. */
    const lastMenu = mainWindow.getByTestId('prompt-divider-add-after-neighbor-menu')
    await mainWindow.getByTestId('prompt-divider-add-after-neighbor-menu-button').click()
    await expect(lastMenu.getByRole('menuitem')).toHaveText(['Add Task', 'Add Note'])
    // Choosing the add button instead of a menu item closes the chevron's menu.
    await mainWindow.getByTestId('prompt-divider-add-after-neighbor').click()
    await expect(lastMenu).toHaveCount(0)
    await expect.poll(async () => (await getPromptEditorIds(mainWindow)).length).toBe(4)
    /** Task added after the neighbor by the add button. */
    const lastTaskId = (await getPromptEditorIds(mainWindow))[3]!
    await expect.poll(() => readEntries(electronApp, 'prompt')).toEqual(['prompt:owner', `prompt:${taskId}`, 'prompt:neighbor', `prompt:${lastTaskId}`])
  })

  // The new card starts below the viewport, so the separation must reveal it like a newly added prompt.
  test('minimally scrolls a separated note into view', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await startNotes(testSetup, 'prompt', 12)
    await addAttachedNote(mainWindow, OWNER, 'Separated text')
    /** Header bottom aligned with the viewport bottom leaves the separated card's bottom below the viewport. */
    const header = mainWindow.locator(OWNER).getByTestId('attached-note-header')
    /** Collection viewport bounds used for alignment and visibility checks. */
    const hostBox = (await mainWindow.locator(PROMPT_COLLECTION_HOST_SELECTOR).boundingBox())!
    /** Header bounds before the collection is scrolled. */
    const headerBox = (await header.boundingBox())!
    await testHelpers.scrollVirtualWindowTo(
      PROMPT_COLLECTION_HOST_SELECTOR,
      (await testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)) + headerBox.y + headerBox.height - hostBox.y - hostBox.height
    )
    await expect.poll(async () => {
      const box = (await header.boundingBox())!
      return Math.abs(box.y + box.height - hostBox.y - hostBox.height)
    }).toBeLessThanOrEqual(1)
    /** Collection offset before the reveal. */
    const scrollTopBefore = await testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)

    await mainWindow.locator(OWNER).getByTestId('attached-note-separate-button').click()
    /** Finds the generated note ID; fixture IDs are stable while virtualized fillers mount and unmount. */
    const findNoteId = async () => (await getPromptEditorIds(mainWindow)).find((id) => !id.startsWith('filler-') && id !== 'owner' && id !== 'neighbor')
    await expect.poll(findNoteId).toBeDefined()
    /** Separated note card that must become fully visible. */
    const noteSelector = promptEditorSelector((await findNoteId())!)
    await expect.poll(() => isMonacoEditorFocused(mainWindow, noteSelector)).toBe(true)
    await expect.poll(async () => {
      const box = (await mainWindow.locator(noteSelector).boundingBox())!
      return box.y >= hostBox.y - 1 && box.y + box.height <= hostBox.y + hostBox.height + 1
    }).toBe(true)
    expect(await testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)).toBeGreaterThan(scrollTopBefore)
    // A minimal reveal leaves the card in the lower half rather than centering or top-aligning it.
    expect((await mainWindow.locator(noteSelector).boundingBox())!.y).toBeGreaterThan(hostBox.y + hostBox.height / 2)
  })

  // The single-prompt screen must switch to the separated note and keep the queued focus request across the swap.
  test('opens a note separated in the single-prompt screen with focus', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    await mainWindow.locator(OWNER).getByTestId('prompt-open-button').click()
    await waitForMonacoEditor(mainWindow, `${SCREEN} ${OWNER}`)
    await addAttachedNote(mainWindow, `${SCREEN} ${OWNER}`, 'Separated text')
    await mainWindow.locator(`${SCREEN} ${OWNER}`).getByTestId('attached-note-separate-button').click()

    /** Full-screen editor now showing the separated note. */
    const noteEditor = mainWindow.locator(`${SCREEN} [data-testid^="prompt-editor-"]`).filter({ has: mainWindow.getByTestId('prompt-note-label') })
    await expect(noteEditor).toBeVisible()
    await expect(mainWindow.locator(`${SCREEN} ${OWNER}`)).toHaveCount(0)
    /** Generated note ID read from the replaced full-screen editor. */
    const noteId = (await noteEditor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    expect(noteId).not.toBe('owner')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, `${SCREEN} ${promptEditorSelector(noteId)}`)).toBe(true)
    expect(await getMonacoEditorText(mainWindow, `${SCREEN} ${promptEditorSelector(noteId)}`)).toBe('Separated text')
    await expect(mainWindow.locator(promptTreePromptSelector(noteId))).toHaveAttribute('aria-current', 'true')

    await mainWindow.getByTestId('single-prompt-return-button').click()
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(['owner', noteId, 'neighbor'])
    await expect.poll(() => readEntries(electronApp, 'prompt')).toEqual(['prompt:owner', `note:${noteId}`, 'prompt:neighbor'])
  })

  for (const screen of ['collection', 'single-prompt'] as const) {
    // The standalone editor restores the attachment's selection and internal scroll instead of starting at the top.
    test(`keeps the note selection and scroll offset when separating in the ${screen} screen`, async ({ testSetup }) => {
      const { mainWindow } = await startNotes(testSetup, 'prompt')
      /** Prefix scoping editors to the screen under test. */
      const scope = screen === 'collection' ? '' : `${SCREEN} `
      if (screen === 'single-prompt') {
        await mainWindow.locator(OWNER).getByTestId('prompt-open-button').click()
        await waitForMonacoEditor(mainWindow, `${scope}${OWNER}`)
      }
      // One hundred lines overflow both the attached and the standalone editor, so a scroll offset is observable.
      await addAttachedNote(mainWindow, `${scope}${OWNER}`, Array.from({ length: 100 }, (_, index) => `Line ${index + 1}`).join('\n'))
      // A caret on the last line scrolls the collection past the note header, so return it to the top first.
      await mainWindow.keyboard.press('Control+Home')
      /** Attached note editor whose view state should carry over. */
      const attachedEditor = `${scope}${OWNER} [data-testid="attached-note-editor"]`
      // A reversed selection above the scrolled viewport would be lost if anything revealed the caret after restore.
      await setMonacoSelections(mainWindow, attachedEditor, [{ selectionStartLineNumber: 7, selectionStartColumn: 5, positionLineNumber: 5, positionColumn: 2 }])
      await mainWindow.locator(attachedEditor).evaluate((section) => {
        /** Registry entry owning the attached note editor. */
        const editor = window.__cthulhuMonacoEditors!.find((entry) => section.contains(entry.container))!.editor
        editor.setScrollTop(editor.getTopForLineNumber(40))
      })
      /** Attached view state just before separation. */
      const before = await readViewState(mainWindow, attachedEditor)
      expect(before.selection).toEqual([7, 5, 5, 2])
      expect(before.scrollTop).toBeGreaterThan(0)

      await mainWindow.locator(`${scope}${OWNER}`).getByTestId('attached-note-separate-button').click()
      /** Standalone note editor that replaced the attachment in this screen. */
      const noteEditor = mainWindow.locator(`${scope}${PROMPT_EDITOR_PREFIX_SELECTOR}`).filter({ has: mainWindow.getByTestId('prompt-note-label') })
      await expect(noteEditor).toBeVisible()
      /** Selector for the standalone note's editor, built from its generated ID. */
      const noteSelector = `${scope}[data-testid="${await noteEditor.getAttribute('data-testid')}"]`
      await waitForMonacoEditor(mainWindow, noteSelector)
      await expect.poll(() => isMonacoEditorFocused(mainWindow, noteSelector)).toBe(true)
      await expect.poll(async () => (await readViewState(mainWindow, noteSelector)).selection).toEqual(before.selection)
      await expect.poll(async () => Math.abs((await readViewState(mainWindow, noteSelector)).scrollTop - before.scrollTop)).toBeLessThanOrEqual(1)
    })
  }

  // Finalized owners keep read-only attachment behavior, so separation must not be offered.
  test('hides Separate Note on completed owners', async ({ testSetup }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    await addAttachedNote(mainWindow, OWNER, 'Owner note')
    await mainWindow.locator(OWNER).getByTestId('prompt-complete-button').click()
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(['owner'])
    await expect(mainWindow.locator(OWNER).getByTestId('attached-note-header')).toHaveAttribute('aria-expanded', 'true')
    await expect(mainWindow.locator(OWNER).getByTestId('attached-note-separate-button')).toHaveCount(0)
  })

  // Status changes and deletion run through the shared editor actions dispatched to note mutations.
  test('completes and deletes a standalone note', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    const noteId = await separateNote(mainWindow)
    await mainWindow.locator(promptEditorSelector(noteId)).getByTestId('prompt-complete-button').click()
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(['owner', 'neighbor'])
    await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({ status: 'Completed' })
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toContainText('Active 2')

    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-completed-filter')).toContainText('Completed 1')
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual([noteId])
    /** Completed note card shows only its finalized time after the Note label. */
    const card = mainWindow.locator(promptEditorSelector(noteId))
    await expect(card.getByTestId('prompt-finalized-time')).toContainText('Completed')
    await expect(card.getByTestId('prompt-modified-time')).toHaveCount(0)
    await expect(mainWindow.locator(promptTreePromptSelector(noteId, 'completed')).locator('.prompt-tree-prompt-label')).toHaveCSS('font-style', 'italic')

    await card.getByTestId('prompt-delete-more-options-button').click()
    await mainWindow.getByTestId('prompt-delete-menu-item').click()
    /** Nonblank notes confirm deletion with the note label. */
    const dialog = mainWindow.locator('[role="dialog"][aria-label="Delete Note"]')
    await expect(dialog).toBeVisible()
    await dialog.getByTestId('prompt-confirm-delete-button').click()
    await expect(card).toHaveCount(0)
    await expect.poll(async () => (await readRecord(electronApp, 'note', noteId)) ?? null).toBeNull()
  })

  // Instruction set collections archive and restore notes like instruction sets.
  test('archives and restores a standalone note in an instruction set collection', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startNotes(testSetup, 'instructionSet')
    const noteId = await separateNote(mainWindow)
    /** Note card that stays addressable across both status changes. */
    const card = mainWindow.locator(promptEditorSelector(noteId))
    await card.getByTestId('prompt-archive-button').click()
    await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({ status: 'Archived' })
    await mainWindow.getByTestId('toggle-archived-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-active-filter')).toContainText('Active 2')
    await expect(mainWindow.getByTestId('prompt-collection-archived-filter')).toContainText('Archived 1')
    await expect(card.getByTestId('prompt-finalized-time')).toContainText('Archived')
    await card.getByTestId('instruction-set-restore-button').click()
    await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({ status: 'Active' })
    // Restoring returns the note to the top of its category.
    await expect.poll(() => readEntries(electronApp, 'instructionSet')).toEqual([`note:${noteId}`, 'instructionSet:owner', 'instructionSet:neighbor'])
  })

  // Title, body, and keyboard moves use the paced note update and note location mutations.
  test('saves title and body edits and moves the note with keyboard shortcuts', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await startNotes(testSetup, 'prompt')
    const noteId = await separateNote(mainWindow)
    /** Note card fields edited through the shared title row and Monaco editor. */
    const card = mainWindow.locator(promptEditorSelector(noteId))
    await mainWindow.keyboard.press('Control+End')
    await mainWindow.keyboard.insertText(' and more')
    await card.getByTestId('prompt-title').fill('Renamed note')
    await expect.poll(() => readRecord(electronApp, 'note', noteId)).toMatchObject({ title: 'Renamed note', noteText: 'Separated text and more' })
    await expect(mainWindow.locator(promptTreePromptSelector(noteId))).toContainText('Renamed note')
    await expect(card.getByTestId('prompt-title-status-indicator')).toHaveAttribute('data-edited', 'true')

    await card.getByTestId('prompt-title').focus()
    await mainWindow.keyboard.press('Control+Shift+ArrowUp')
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual([noteId, 'owner', 'neighbor'])
    await expect(card.getByTestId('prompt-title')).toBeFocused()
    await expect.poll(() => readEntries(electronApp, 'prompt')).toEqual([`note:${noteId}`, 'prompt:owner', 'prompt:neighbor'])
    await mainWindow.keyboard.press('Control+Shift+ArrowDown')
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(['owner', noteId, 'neighbor'])
    await mainWindow.keyboard.press('Control+Shift+ArrowDown')
    await expect.poll(() => getPromptEditorIds(mainWindow)).toEqual(['owner', 'neighbor', noteId])
    await expect.poll(() => readEntries(electronApp, 'prompt')).toEqual(['prompt:owner', 'prompt:neighbor', `note:${noteId}`])
  })
})
