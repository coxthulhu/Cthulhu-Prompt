import { COMMITTED_SNAPSHOTS_CHANNEL } from '@shared/ipc/AuthoritativeSnapshot'
import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import type { Page } from 'playwright'
import { openWindow } from '../helpers/WindowHelpers'
import { createPlaywrightTestSuite, type PlaywrightTestFixtures } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections } from '../fixtures/LibraryFixtures'
import { readTabSession, runSqlQuery, runSqlStatement, seedLibraryState } from '../helpers/UserPersistenceHelpers'
import { focusMonacoEditor, getMonacoEditorText, waitForMonacoEditor, setMonacoSelections, getMonacoCursorPosition } from '../helpers/MonacoHelpers'
import { getElementScrollTop, scrollVirtualWindowTo } from '../helpers/VirtualWindowHelpers'
import { pauseEditorClock, waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'

/** Integration coverage for the library-owned tab lifecycle. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Stable identities expose scope isolation directly in SQLite. */
const PATH = '/libraries/tab-session'
/** Library identity shared by the fixture and persisted session. */
const ID = 'tab-session-library'
/** Main collection viewport whose saved position must be exact. */
const HOST = '[data-testid="prompt-collection-virtual-window"]'
/** Populated collection provides reachable positions in duplicate tabs. */
const files = createLibraryWithCollections(PATH, [{
  folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
  prompts: Array.from({ length: 45 }, (_, index) => ({ id: `p${index}`, title: `Prompt ${index}`, promptText: 'First line\nSecond line\nThird line' }))
}], { settings: { libraryId: ID } })

/** Starts on the automatically created New Tab screen. */
const start = async (testSetup: PlaywrightTestFixtures['testSetup']) => {
  testSetup.setLibraryFixtures(files)
  testSetup.selectLibraryFixture(PATH)
  /** Electron session whose library is opened through the real picker. */
  const started = await testSetup.setupAndStart({ library: { scenario: 'none' } })
  await started.testHelpers.setupLibraryViaUI()
  return started
}

/** Title bar tab buttons in display order. */
const tabs = (page: Page) => page.getByTestId('work-tab').getByRole('tab')
/** Opens the collection in the current New Tab. */
const openTasks = async (page: Page): Promise<void> => {
  await page.getByTestId('new-tab-collection-tasks').click()
  await expect(page.getByTestId('prompt-collection-screen')).toBeVisible()
}
/** Verifies the visible scroll location within the repository's two-pixel tolerance. */
const expectOffset = async (page: Page, expected: number): Promise<void> => {
  await expect.poll(async () => Math.abs(await getElementScrollTop(page, HOST) - expected)).toBeLessThanOrEqual(2)
}
/** Reloads after the session autosave is observable in SQLite. */
const reload = async (page: Page): Promise<void> => {
  await page.reload()
  await expect(page.getByTestId('new-tab-button')).toBeVisible()
  await expect(page.getByTestId('startup-loading-overlay')).toHaveCount(0)
}

describe('Library tab sessions', () => {
  test('tracks open collections across windows and remembers the latest view when a window closes', async ({ testSetup, electronApp }) => {
    /** The first window already shows Tasks when the second joins. */
    const { mainWindow } = await start(testSetup)
    await openTasks(mainWindow)
    /** Each window can open the same collection from an independent location. */
    const peer = await openWindow(electronApp, mainWindow)
    /** New Tab marks collections shown by any other tab. */
    const indicator = (page: Page) => page.getByTestId('new-tab-collection-tasks').getByTitle('Open in another tab')
    await expect(indicator(peer)).toBeVisible()
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect(indicator(peer)).toHaveCount(0)
    await openTasks(peer)
    await expect(indicator(mainWindow)).toBeVisible()
    await scrollVirtualWindowTo(peer, HOST, 320)
    await peer.getByTestId('new-tab-button').click()
    await openTasks(peer)
    await scrollVirtualWindowTo(peer, HOST, 740)
    await tabs(peer).first().click()
    await expectOffset(peer, 320)
    /** Closing the native window should pick the first tab, which was accessed last. */
    const closed = peer.waitForEvent('close')
    await peer.getByRole('button', { name: 'Close window', exact: true }).click()
    await closed
    await expect(indicator(mainWindow)).toHaveCount(0)
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 320)
  })

  test('keeps a peer edit as one undo step between local edits and ignores a replay', async ({ testSetup, electronApp }) => {
    /** Both renderers share the prompt but have independent editor views. */
    const { mainWindow } = await start(testSetup)
    /** Peer sends an immediate update while the local draft is pending. */
    const peer = await openWindow(electronApp, mainWindow)
    await openTasks(mainWindow)
    /** The pending draft should only be saved if the user undoes the replacement. */
    const editor = '[data-testid="prompt-editor-p0"]'
    await focusMonacoEditor(mainWindow, editor)
    await setMonacoSelections(mainWindow, editor, [{ selectionStartLineNumber: 2, selectionStartColumn: 1, positionLineNumber: 2, positionColumn: 1 }])
    await pauseEditorClock(mainWindow)
    await mainWindow.keyboard.type('new')
    await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe('First line newSecond line Third line')
    /** Observe real preload deliveries separately from the sender's IPC response. */
    const result = await peer.evaluate(async () => {
      window.windowControls.onCommittedSnapshots(({ snapshots }) => {
        if (snapshots.some((item) => item.entityType === 'prompt')) document.body.dataset.echo = 'true'
      })
      return await window.electron.ipcRenderer.invoke('update-prompt', {
        requestId: 'peer-edit', clientId: window.ipcClientId,
        payload: {
          command: { contentId: 'p0', title: 'Prompt 0', fallbackTitle: '', promptText: 'Remote text\nSecond line', modifiedAt: '2026-09-01T12:00:00Z' },
          expectations: [{ entityType: 'prompt', id: 'p0', expected: 'revision', revision: 0 }]
        }
      })
    })
    expect(result.success).toBe(true)
    await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe('Remote text Second line')
    expect(await getMonacoCursorPosition(mainWindow, editor)).toEqual({ lineNumber: 2, column: 4 })
    expect(await peer.locator('body').getAttribute('data-echo')).toBeNull()
    await mainWindow.keyboard.type('keep')
    // Confirm the replay reaches the local renderer while the next edit is still pending.
    await mainWindow.evaluate(() => {
      window.windowControls.onCommittedSnapshots(({ snapshots }) => {
        if (snapshots.some((item) => item.entityType === 'prompt' && item.id === 'p0')) {
          document.body.dataset.replayed = 'true'
        }
      })
    })
    await electronApp.evaluate(({ BrowserWindow }, { channel, payload }) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
    }, { channel: COMMITTED_SNAPSHOTS_CHANNEL, payload: { libraryId: ID, snapshots: result.payload.snapshots } })
    await expect(mainWindow.locator('body')).toHaveAttribute('data-replayed', 'true')
    await mainWindow.clock.resume()
    await waitForRendererPersistence(mainWindow)
    expect((await readRecord(electronApp, 'prompt', 'p0'))?.promptText).toContain('keep')

    // Undo the later typing, then the peer replacement, leaving the earlier local edit intact.
    await mainWindow.keyboard.press('Control+z')
    await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe('Remote text Second line')
    await mainWindow.keyboard.press('Control+z')
    await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toBe('First line newSecond line Third line')
    await waitForRendererPersistence(mainWindow)
    expect((await readRecord(electronApp, 'prompt', 'p0'))?.promptText).toBe('First line\nnewSecond line\nThird line')
  })

  test('isolates tab membership and shares only the final closed collection location', async ({ testSetup, electronApp }) => {
    /** Main retains one open collection and an independent sidebar. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 370)
    /** The joining window must not clone the active tab. */
    const peer = await openWindow(electronApp, mainWindow)
    await openTasks(peer)
    await expectOffset(peer, 0)
    await peer.getByTestId('sidebar-show-all-button').click()
    await waitForRendererPersistence(peer)
    // Wait for delivery to the renderer that will reopen the collection.
    await peer.evaluate(() => {
      window.windowControls.onCommittedSnapshots(({ snapshots }) => {
        for (const item of snapshots) {
          if (item.entityType === 'closedCollection' && item.id === 'tasks' && 'data' in item) {
            document.body.dataset.closedOffset = String(item.data.view.scrollTopByMode.active)
          }
        }
      })
    })
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect(peer.locator('body')).toHaveAttribute('data-closed-offset', '370')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode.active).toBe(370)
    await peer.getByTestId('new-tab-button').click()
    await openTasks(peer)
    await expectOffset(peer, 370)
    await expect(tabs(mainWindow)).toHaveText(['New Tab'])
    await expect(tabs(peer)).toHaveText(['New Tab', 'Tasks'])
    await peer.getByTestId('app-sidebar-toggle-button').click()
    await expect(peer.getByTestId('app-sidebar')).toBeHidden()
    await waitForRendererPersistence(peer)
    await openTasks(mainWindow)
    await expect(mainWindow.getByTestId('app-sidebar')).toBeVisible()
    /** Independent window membership must survive a reload and use different tab GUIDs. */
    const main = await readTabSession(electronApp, ID)
    /** Ordered peer rows are read from SQLite independently of its live renderer. */
    const saved = await readTabSession(electronApp, ID, await peer.evaluate(() => window.runtimeConfig.windowId))
    expect(saved.user!.tabs.map((tab) => tab.id)).not.toContain(main.user!.tabs[0].id)
    await reload(peer)
    await expect(peer.getByTestId('app-sidebar')).toBeHidden()
    await expect(tabs(peer)).toHaveText(['New Tab', 'Tasks'])
    await expectOffset(peer, 370)
  })

  test('keeps project drafts for collection changes and discards them for a peer rename', async ({ testSetup, electronApp }) => {
    /** Local project draft stays open while its collection count changes. */
    const { mainWindow } = await start(testSetup)
    /** Second renderer edits the same library. */
    const peer = await openWindow(electronApp, mainWindow)
    /** The fixture has one project whose ID stays the same after renaming. */
    const editProject = mainWindow.getByTestId(/^new-tab-edit-project-/)
    await editProject.click()
    await mainWindow.getByTestId('manage-project-name-input').fill('Local')
    await peer.getByTestId(/^new-tab-new-collection-/).click()
    await peer.getByTestId('create-prompt-collection-name-input').fill('Added collection')
    await peer.getByTestId('create-prompt-collection-button').click()
    await expect(mainWindow.getByTestId(/^new-tab-collection-/).filter({ hasText: 'Added collection' })).toHaveCount(1)
    await expect(mainWindow.getByTestId('manage-project-name-input')).toHaveValue('Local')

    // A remote rename must dismiss the pending confirmation along with the management dialog.
    await mainWindow.getByTestId('manage-projects-close-button').click()
    await expect(mainWindow.getByRole('dialog', { name: 'Discard Changes' })).toBeVisible()
    await peer.getByTestId('sidebar-show-all-button').click()
    await peer.getByTestId(/^new-tab-edit-project-/).click()
    await peer.getByTestId('manage-project-name-input').fill('Peer')
    await peer.getByTestId('manage-projects-save-button').click()
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
    await editProject.click()
    await expect(mainWindow.getByTestId('manage-project-name-input')).toHaveValue('Peer')
    await expect(mainWindow.getByTestId('manage-projects-save-button')).toBeDisabled()
  })

  test('discards a new category draft when a peer saves categories for the same collection', async ({ testSetup, electronApp }) => {
    /** Local draft has no saved category ID in common with the peer's draft. */
    const { mainWindow } = await start(testSetup)
    /** Both windows start with the same empty category list. */
    const peer = await openWindow(electronApp, mainWindow)
    for (const page of [mainWindow, peer]) {
      await openTasks(page)
      await page.getByTestId('prompt-collection-manage-categories-button').click()
      await page.getByTestId('manage-categories-new-button').click()
      await page.getByTestId('manage-category-name-input').fill(page === peer ? 'Peer' : 'Local')
    }
    await peer.getByTestId('manage-categories-save-button').click()
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
    await mainWindow.getByTestId('prompt-collection-manage-categories-button').click()
    await expect(mainWindow.getByTestId(/^manage-category-selector-/)).toHaveCount(1)
    await expect(mainWindow.getByTestId('manage-category-name-input')).toHaveValue('Peer')
    await expect(mainWindow.getByTestId('manage-categories-save-button')).toBeDisabled()
  })

  test('commits a fresh tab session during the first open before renderer autosave', async ({ testSetup, electronApp }) => {
    // Hold autosave so the first committed revision and both SQLite rows must come from opening the library.
    await testSetup.pauseIpcChannel('set-library-ui-state')
    await testSetup.pauseIpcChannel('set-library-tab')
    try {
      /** Fresh fixture opened through the library picker. */
      const { mainWindow } = await start(testSetup)
      await expect(tabs(mainWindow)).toHaveText(['New Tab'])
      await expect(tabs(mainWindow)).toHaveAttribute('aria-selected', 'true')
      /** The main query returns the revision committed during open. */
      const session = await mainWindow.evaluate((libraryId) => window.electron.ipcRenderer.invoke('load-library-ui-state', {
        requestId: 'fresh-session', clientId: window.ipcClientId, payload: { libraryId }
      }), ID)
      /** The opening commit allocates the same compact GUID in all records. */
      const tabId = session.tabs[0].data.id
      expect(tabId).toMatch(/^[a-f0-9]{32}$/)
      expect(session.tabs[0].revision).toBe(1)
      expect(session.libraryUiState).toMatchObject({ revision: 1, data: { selectedTabId: tabId, tabIds: [tabId] } })
      /** Navigation and geometry are initialized for the same tab and collection. */
      const { user, machine } = await readTabSession(electronApp, ID)
      expect(user).toMatchObject({
        selectedTabId: tabId, tabs: [{ id: tabId, collectionId: null }],
        lastClosedCollections: { tasks: { contentOwnerId: 'tasks', selectedEntryId: 'collection-header' } }
      })
      expect(machine?.tabs[tabId].scrollTop).toBe(0)
      expect(machine?.lastClosedCollections.tasks.scrollTopByMode).toEqual({})
    } finally {
      await testSetup.resumeIpcChannel('set-library-tab')
      await testSetup.resumeIpcChannel('set-library-ui-state')
    }
  })

  test('repairs stale tab locations once and skips session writes on a clean reopen', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await start(testSetup)
    await testHelpers.clearLibraryViaUI()
    const { user, machine } = await readTabSession(electronApp, ID)
    /** Seed a stale tab independently of its ordered window membership. */
    const { id, ...tab } = user!.tabs[0]
    await seedLibraryState(electronApp, ID, 'tab-user', id, {
      ...tab, collectionId: 'removed', openPromptId: 'missing', search: 'keep search'
    })
    await seedLibraryState(electronApp, ID, 'closed-user', 'tasks', {
      ...tab.view, contentOwnerId: 'old-category', selectedEntryId: 'category-details'
    })
    await seedLibraryState(electronApp, ID, 'closed-machine', 'tasks', {
      ...machine!.lastClosedCollections.tasks, editorViewStates: { p1: 'keep editor', missing: 'stale editor' }
    }, 'machine-specific')
    // Count upserts across both scopes, including ones that write identical JSON.
    await runSqlStatement(electronApp, 'CREATE TEMP TABLE session_writes (state_type TEXT)')
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER track_session_writes BEFORE INSERT ON library_state
      WHEN NEW.library_id = '${ID}' AND NEW.state_type IN ('window-tabs','tab-user','tab-machine','closed-user','closed-machine')
      BEGIN INSERT INTO session_writes VALUES (NEW.state_type); END`)
    const writes = () => runSqlQuery(electronApp, 'SELECT state_type FROM session_writes ORDER BY state_type')

    // Fail on the second row and verify that opening can retry from the original session.
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER reject_session_repair BEFORE INSERT ON library_state
      WHEN NEW.library_id = '${ID}' AND NEW.state_type = 'closed-machine'
      BEGIN SELECT RAISE(ABORT, 'Session repair failed'); END`)
    await mainWindow.getByTestId('open-library-button').click()
    const { path } = await testSetup.prepareLibraryFixture(PATH)
    await mainWindow.getByRole('dialog', { name: 'Open Library' }).getByTitle(path, { exact: true }).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Failed to Open Library' })).toContainText('Session repair failed')
    await expect(tabs(mainWindow)).toHaveCount(0)
    expect((await writes()).rows).toEqual([])
    expect((await readTabSession(electronApp, ID)).user!.tabs[0].collectionId).toBe('removed')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    await mainWindow.keyboard.press('Escape')
    await runSqlStatement(electronApp, 'DROP TRIGGER reject_session_repair')

    // Opening completes with a repaired main revision even while renderer session writes are blocked.
    await testSetup.pauseIpcChannel('set-library-ui-state')
    await testSetup.pauseIpcChannel('set-library-tab')
    try {
      await testHelpers.setupLibraryViaUI()
      await expect(tabs(mainWindow)).toHaveText(['New Tab'])
      const session = await mainWindow.evaluate((libraryId) => window.electron.ipcRenderer.invoke('load-library-ui-state', {
        requestId: 'repaired-session', clientId: window.ipcClientId, payload: { libraryId }
      }), ID)
      expect(session.tabs).toMatchObject([{ revision: 1, data: { collectionId: null } }])
    } finally {
      await testSetup.resumeIpcChannel('set-library-tab')
      await testSetup.resumeIpcChannel('set-library-ui-state')
    }
    await waitForRendererPersistence(mainWindow)
    const repaired = await readTabSession(electronApp, ID)
    expect(repaired.user!.tabs[0]).toMatchObject({ id, collectionId: null, openPromptId: null, search: 'keep search' })
    expect(repaired.user!.lastClosedCollections.tasks).toMatchObject({ contentOwnerId: 'tasks', selectedEntryId: 'collection-header' })
    expect(repaired.machine!.lastClosedCollections.tasks.editorViewStates).toEqual({ p1: 'keep editor' })
    const repairWrites = ['closed-machine', 'closed-user', 'tab-machine', 'tab-user'].map((state_type) => ({ state_type }))
    expect((await writes()).rows).toEqual(repairWrites)

    await reload(mainWindow)
    await expect(tabs(mainWindow)).toHaveText(['New Tab'])
    await waitForRendererPersistence(mainWindow)
    expect((await writes()).rows).toEqual(repairWrites)
  })

  test('copies the most recently accessed collection tab and restores independent positions after reload', async ({ electronApp, testSetup }) => {
    /** Independent collection tabs share one library and its content. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 210)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 210)
    await testHelpers.scrollVirtualWindowTo(HOST, 740)
    await tabs(mainWindow).nth(0).click()
    await expectOffset(mainWindow, 210)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 210)
    await testHelpers.scrollVirtualWindowTo(HOST, 1100)
    // Leaving a tab captures its scroll offset, like editor view states, so the round trip saves 1100.
    await tabs(mainWindow).nth(0).click()
    await tabs(mainWindow).nth(2).click()
    await expectOffset(mainWindow, 1100)
    await expect.poll(async () => Object.values((await readTabSession(electronApp, ID)).machine?.tabs ?? {}).map((tab) => tab.view.scrollTopByMode.active)).toEqual([210, 740, 1100])
    await reload(mainWindow)
    await expect(tabs(mainWindow)).toHaveText(['Tasks', 'Tasks', 'Tasks'])
    await expect(tabs(mainWindow).nth(2)).toHaveAttribute('aria-selected', 'true')
    await expectOffset(mainWindow, 1100)
    await tabs(mainWindow).nth(1).click()
    await expectOffset(mainWindow, 740)
    await tabs(mainWindow).nth(0).click()
    await expectOffset(mainWindow, 210)
    await tabs(mainWindow).nth(1).click()
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 740)
  })

  test('writes the last-closed snapshot only for the final collection view and excludes single-prompt tabs', async ({ electronApp, testSetup }) => {
    /** Collection and single-prompt tabs exercise both close rules. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 250)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 750)
    await tabs(mainWindow).nth(0).click()
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.tabs[0].collectionId).toBeNull()
    // The first open seeds the initial default snapshot; closing a nonfinal view must leave it untouched.
    expect((await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode).toEqual({})
    await tabs(mainWindow).nth(1).click()
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect.poll(async () => (await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode.active).toBe(750)
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 750)
    await testHelpers.scrollVirtualWindowTo(HOST, 0)
    await waitForMonacoEditor(mainWindow, '[data-testid="prompt-editor-p0"]')
    await mainWindow.getByTestId('prompt-editor-p0').getByTestId('prompt-open-button').click()
    await expect(mainWindow.getByTestId('single-prompt-screen')).toBeVisible()
    await expect.poll(async () => (await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode.active).toBe(0)
    await tabs(mainWindow).nth(0).click()
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 500)
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect.poll(async () => (await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode.active).toBe(500)
    await tabs(mainWindow).nth(1).click()
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 500)
    await testHelpers.scrollVirtualWindowTo(HOST, 900)
    await mainWindow.getByTestId('work-tab-close').nth(2).press('Enter')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).machine?.lastClosedCollections.tasks.scrollTopByMode.active).toBe(900)
    await tabs(mainWindow).nth(1).click()
    await mainWindow.getByTestId('single-prompt-return-button').click()
    await expectOffset(mainWindow, 0)
    expect(testSetup.getRendererErrors().filter((error) => error.message.includes("reading 'mode'"))).toEqual([])
  })

  test('restores a single prompt and all tabs after library close and reopen', async ({ electronApp, testSetup }) => {
    /** Real library lifecycle restores the same independently positioned tabs. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await waitForMonacoEditor(mainWindow, '[data-testid="prompt-editor-p0"]')
    await mainWindow.getByTestId('prompt-editor-p0').getByTestId('prompt-open-button').click()
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 600)
    // Leaving a tab captures its scroll offset, like editor view states, so the round trip saves 600.
    await tabs(mainWindow).nth(0).click()
    await tabs(mainWindow).nth(1).click()
    await expectOffset(mainWindow, 600)
    await expect.poll(async () => {
      /** Wait for both tabs and the latest viewport, not an earlier partial autosave. */
      const saved = await readTabSession(electronApp, ID)
      return [saved.user?.tabs.length, saved.user?.tabs[0].openPromptId, saved.user?.selectedTabId === saved.user?.tabs[1]?.id, saved.machine?.tabs[saved.user?.tabs[1]?.id ?? '']?.view.scrollTopByMode.active]
    }).toEqual([2, 'p0', true, 600])
    await reload(mainWindow)
    await expectOffset(mainWindow, 600)
    await tabs(mainWindow).nth(0).click()
    await expect(mainWindow.getByTestId('single-prompt-screen')).toBeVisible()
    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    await expect(tabs(mainWindow)).toHaveCount(0)
    expect((await readTabSession(electronApp, ID)).user?.tabs).toHaveLength(2)
    testSetup.selectLibraryFixture(PATH)
    await testHelpers.setupLibraryViaUI()
    await expect(tabs(mainWindow)).toHaveText(['Prompt 0', 'Tasks'])
    await tabs(mainWindow).nth(0).click()
    await expect(mainWindow.getByTestId('single-prompt-screen')).toBeVisible()
    await tabs(mainWindow).nth(1).click()
    await expectOffset(mainWindow, 600)
  })

  test('retains each New Tab search through Show All and reload while new tabs start empty', async ({ electronApp, testSetup }) => {
    /** Browser tabs retain separate searches while sharing their library. */
    const { mainWindow } = await start(testSetup)
    await mainWindow.getByTestId('new-tab-search-input').fill('Tasks')
    await openTasks(mainWindow)
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('')
    await mainWindow.getByTestId('new-tab-search-input').fill('missing')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.tabs.map((tab) => tab.search)).toEqual(['Tasks', 'missing'])
    await reload(mainWindow)
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('missing')
    await tabs(mainWindow).nth(0).click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
  })

  test('restores independent New Tab scroll positions through Show All, switching, and reload', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createLibraryWithCollections(PATH, Array.from({ length: 80 }, (_, index) => ({
      folderName: `Collection${String(index).padStart(2, '0')}`, displayName: `Collection ${index}`, promptCollectionId: `collection-${index}`
    })), { settings: { libraryId: ID } }))
    testSetup.selectLibraryFixture(PATH)
    /** Large native browser viewport, independent of the collection virtual scroller. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    /** Browser host is reused by the locator as its owning tab changes. */
    const browser = mainWindow.getByTestId('new-tab-screen')
    await mainWindow.getByTestId('new-tab-search-input').fill('Collection')
    await browser.evaluate((host) => { host.scrollTop = 300 })
    await expect.poll(() => browser.evaluate((host) => host.scrollTop)).toBe(300)
    /** Choose a fully visible tile so Playwright does not scroll before opening it. */
    const tileId = await browser.evaluate((host) => {
      /** Visible browser bounds used to exclude clipped tiles. */
      const bounds = host.getBoundingClientRect()
      return Array.from(host.querySelectorAll<HTMLElement>('[data-testid^="new-tab-collection-"]')).find((tile) => {
        /** Candidate tile must fit completely inside the native viewport. */
        const rect = tile.getBoundingClientRect()
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom
      })!.dataset.testid!
    })
    await mainWindow.getByTestId(tileId).click()
    await mainWindow.getByTestId('sidebar-show-all-button').click()
    await expect.poll(() => browser.evaluate((host) => host.scrollTop)).toBe(300)
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('')
    expect(await browser.evaluate((host) => host.scrollTop)).toBe(0)
    await browser.evaluate((host) => { host.scrollTop = 650 })
    await expect.poll(async () => Object.values((await readTabSession(electronApp, ID)).machine?.tabs ?? {}).map((tab) => tab.scrollTop)).toEqual([300, 650])
    await reload(mainWindow)
    await expect.poll(() => browser.evaluate((host) => host.scrollTop)).toBe(650)
    await tabs(mainWindow).first().click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Collection')
    await expect.poll(() => browser.evaluate((host) => host.scrollTop)).toBe(300)
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('')
    expect(await browser.evaluate((host) => host.scrollTop)).toBe(0)
  })

  test('keeps tree, accordion, and editor locations independent in duplicate tabs', async ({ electronApp, testSetup }) => {
    /** Two collection tabs share content but own different cursor and sidebar locations. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await waitForMonacoEditor(mainWindow, '[data-testid="prompt-editor-p0"]')
    await setMonacoSelections(mainWindow, '[data-testid="prompt-editor-p0"]', [{ selectionStartLineNumber: 2, selectionStartColumn: 4, positionLineNumber: 2, positionColumn: 4 }])
    /** Nondefault configured height detects accidental resets during viewport resizing. */
    const sash = (await mainWindow.getByTestId('sidebar-prompt-status-accordion-sash-backlog').boundingBox())!
    await mainWindow.mouse.move(sash.x + sash.width / 2, sash.y + sash.height / 2)
    await mainWindow.mouse.down()
    await mainWindow.mouse.move(sash.x + sash.width / 2, sash.y + sash.height / 2 + 40)
    await mainWindow.mouse.up()
    await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').click()
    await testHelpers.scrollVirtualWindowTo('[data-testid="prompt-tree-active-virtual-window"]', 350)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(350)
    await waitForMonacoEditor(mainWindow, '[data-testid="prompt-editor-p0"]')
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 2, column: 4 })
    await setMonacoSelections(mainWindow, '[data-testid="prompt-editor-p0"]', [{ selectionStartLineNumber: 3, selectionStartColumn: 2, positionLineNumber: 3, positionColumn: 2 }])
    await mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog').click()
    await testHelpers.scrollVirtualWindowTo('[data-testid="prompt-tree-active-virtual-window"]', 650)
    await tabs(mainWindow).first().click()
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(350)
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 2, column: 4 })
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'false')
    await tabs(mainWindow).nth(1).click()
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(650)
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 3, column: 2 })
    await expect.poll(async () => {
      /** Wait for the complete final selection and editor snapshots, not an earlier offset-only save. */
      const saved = await readTabSession(electronApp, ID)
      return {
        selectedSecond: saved.user?.selectedTabId === saved.user?.tabs[1]?.id,
        views: saved.user?.tabs.map((tab) => ({
          offset: saved.machine?.tabs[tab.id].view.treeScrollTopByMode.active,
          cursor: JSON.parse(saved.machine?.tabs[tab.id].view.editorViewStates.p0 ?? '{}').cursorState?.[0]?.position
        }))
      }
    }).toEqual({ selectedSecond: true, views: [
      { offset: 350, cursor: { lineNumber: 2, column: 4 } },
      { offset: 650, cursor: { lineNumber: 3, column: 2 } }
    ] })
    await reload(mainWindow)
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(650)
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 3, column: 2 })
    /** Saved configured heights must not change when only the window geometry changes. */
    const beforeResize = (await readTabSession(electronApp, ID)).machine!
    await electronApp.evaluate(({ BrowserWindow }) => {
      /** Main Electron window supplies the sidebar's available height. */
      const window = BrowserWindow.getAllWindows()[0]!
      window.setContentSize(window.getContentSize()[0], 1000)
    })
    await expect.poll(() => mainWindow.evaluate(() => window.innerHeight)).toBe(1000)
    await tabs(mainWindow).first().click()
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.selectedTabId).toBe((await readTabSession(electronApp, ID)).user!.tabs[0].id)
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(350)
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 2, column: 4 })
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'false')
    expect(Object.values((await readTabSession(electronApp, ID)).machine!.tabs).map((tab) => tab.view.heights))
      .toEqual(Object.values(beforeResize.tabs).map((tab) => tab.view.heights))
  })

  test('preserves an intentionally empty session and classifies session storage scopes', async ({ electronApp, testSetup }) => {
    /** Closing the final work tab is distinct from opening a previously unseen library. */
    const { mainWindow } = await start(testSetup)
    await mainWindow.getByTestId('work-tab-close').press('Enter')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.tabs).toEqual([])
    await reload(mainWindow)
    await expect(tabs(mainWindow)).toHaveCount(0)
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    /** Storage classification is asserted against raw SQL, independently of the production adapter. */
    const rows = await runSqlQuery(electronApp, `SELECT DISTINCT state_type, storage_scope FROM library_state WHERE library_id = '${ID}' AND state_type IN ('window-tabs','tab-user','tab-machine','closed-user','closed-machine') ORDER BY state_type`)
    expect(rows.rows).toEqual([
      { state_type: 'closed-machine', storage_scope: 'machine-specific' },
      { state_type: 'closed-user', storage_scope: 'user-specific' },
      { state_type: 'window-tabs', storage_scope: 'user-specific' }
    ])
  })

})
