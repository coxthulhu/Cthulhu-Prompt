import { COMMITTED_SNAPSHOTS_CHANNEL } from '@shared/ipc/AuthoritativeSnapshot'
import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import type { ElectronApplication, Page } from 'playwright'
import type { BrowserWindow } from 'electron'
import { moveTabOver } from '../helpers/OsCursorHelpers'
import { resolvePaletteColor } from '../helpers/PaletteHelpers'
import { nativeWindowState, openWindow, pressTab, watchPreviewVisibility } from '../helpers/WindowHelpers'
import { createPlaywrightTestSuite, type PlaywrightTestFixtures } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections } from '../fixtures/LibraryFixtures'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { readTabSession, runSqlQuery, runSqlStatement, seedLibraryState, seedUserPersistence, splitSeededView } from '../helpers/UserPersistenceHelpers'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createCollectionViewState } from '@shared/domain/ui-state/TabSession'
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
  await expect(page.locator(HOST)).toBeVisible()
  await expect.poll(async () => Math.abs(await getElementScrollTop(page, HOST) - expected)).toBeLessThanOrEqual(2)
}
/** Reloads after the session autosave is observable in SQLite. */
const reload = async (page: Page): Promise<void> => {
  await page.reload()
  await expect(page.getByTestId('new-tab-button')).toBeVisible()
  await expect(page.getByTestId('startup-loading-overlay')).toHaveCount(0)
}

/** Keep both title bars accessible on the same headless display. */
const openDropWindow = async (app: ElectronApplication, main: Page): Promise<Page> => {
  /** New windows initially overlap their main window exactly. */
  const peer = await openWindow(app, main)
  await (await app.browserWindow(peer)).evaluate((win: BrowserWindow) =>
    win.setBounds({ x: 100, y: 240, width: 1440, height: 760 }))
  return peer
}

/** Check the blue line at a measured boundary without relying on the drop implementation's index. */
const expectMarker = async (page: Page, left: number): Promise<void> => {
  /** One line covers the 36px tab pill, centered on the requested edge. */
  const marker = page.getByTestId('tab-drop-indicator')
  await expect(marker).toBeVisible()
  await expect.poll(async () => {
    /** The marker can already be visible from the previous slot. */
    const box = (await marker.boundingBox())!
    return Math.abs(box.x + box.width / 2 - left)
  }).toBeLessThanOrEqual(1)
  await expect(marker).toHaveCSS('width', '2px')
  await expect(marker).toHaveCSS('height', '36px')
  await expect(marker).toHaveCSS('background-color', await resolvePaletteColor(marker, '--ui-info-strong-border'))
}

describe('Library tab sessions', () => {
  test('moves a tab between windows at the nearest edge and restores its identity, viewport and history', async ({
    electronApp, testSetup
  }) => {
    /** A selected collection between two distinct New Tabs exercises right-neighbor selection. */
    const { mainWindow } = await start(testSetup)
    await mainWindow.getByTestId('new-tab-search-input').fill('left')
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.getByTestId('new-tab-search-input').fill('Tasks')
    await openTasks(mainWindow)
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.getByTestId('new-tab-search-input').fill('right')
    /** The destination already has the same collection and a collapsed sidebar. */
    const peer = await openDropWindow(electronApp, mainWindow)
    await peer.getByTestId('new-tab-button').click()
    await openTasks(peer)
    await peer.getByTestId('app-sidebar-toggle-button').click()
    /** Headless windows can both report focus. Observe the actual focus request on the receiving window. */
    const activation = await (await electronApp.browserWindow(peer)).evaluateHandle((win: BrowserWindow) => {
      /** Preserve native focus behavior while counting requests from main. */
      const focus = win.focus.bind(win)
      /** Hovering must leave the destination alone until release. */
      const requests = { count: 0 }
      win.focus = () => {
        requests.count++
        focus()
      }
      return requests
    })
    await tabs(mainWindow).nth(1).click()
    await scrollVirtualWindowTo(mainWindow, HOST, 370)
    /** The tab GUID must survive even if the latest viewport had not autosaved at release. */
    const original = (await readTabSession(electronApp, ID)).user!.tabs
    /** Destination tabs must stay put while the insertion marker moves. */
    const positions = () => tabs(peer).evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().x))
    /** The strip has room for two full-size tabs. */
    const before = await positions()
    /** The floating tab should display the collection icon and title. */
    const opened = electronApp.waitForEvent('window')
    await pressTab(mainWindow, 1)
    await moveTabOver(electronApp, mainWindow, peer, { x: 10, y: 10 })
    await expectMarker(peer, before[0])
    /** Verify the actual preview page without relying on Electron window enumeration order. */
    const preview = await opened
    await expect(tabs(preview)).toHaveText('Tasks')
    await expect(tabs(preview).locator('svg')).toContainClass('lucide-file-text')
    await moveTabOver(electronApp, mainWindow, peer, { x: 1430, y: 30 })
    await expectMarker(peer, before[1] + (before[1] - before[0]))
    await moveTabOver(electronApp, mainWindow, peer, { x: before[1] - 45, y: 22 })
    await expectMarker(peer, before[1])
    expect(await positions()).toEqual(before)
    await expect(tabs(mainWindow).nth(1)).toHaveAttribute('aria-selected', 'true')
    expect(await activation.jsonValue()).toEqual({ count: 0 })
    await mainWindow.mouse.up()
    await expect(peer.getByTestId('tab-drop-indicator')).toHaveCount(0)
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('right')
    await expect(tabs(peer)).toHaveText(['New Tab', 'Tasks', 'Tasks'])
    await expect(tabs(peer).nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(peer.getByTestId('app-sidebar')).toBeVisible()
    await expectOffset(peer, 370)
    expect(await activation.jsonValue()).toEqual({ count: 1 })
    /** The private memberships and selection must already agree on disk. */
    const received = (await readTabSession(electronApp, ID, await peer.evaluate(() => window.runtimeConfig.windowId))).user!
    expect(received.tabs[1].id).toBe(original[1].id)
    expect(received.selectedTabId).toBe(original[1].id)
    expect((await readTabSession(electronApp, ID)).user!.tabs.map((tab) => tab.id)).toEqual([original[0].id, original[2].id])
    await reload(peer)
    await expectOffset(peer, 370)
    await peer.keyboard.press('Alt+ArrowLeft')
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
    await tabs(peer).last().click()
    await expectOffset(peer, 0)
  })

  test('moves the last tab to a scrolled strip and closes an extra window when moving it back to empty Home', async ({
    electronApp, testSetup
  }) => {
    /** Give the two source tabs distinct saved searches. */
    const { mainWindow } = await start(testSetup)
    /** Search focus and selection belong to the tab that will make the round trip. */
    const search = mainWindow.getByTestId('new-tab-search-input')
    await search.fill('moved')
    await mainWindow.getByTestId('new-tab-button').click()
    await search.fill('append')
    /** The peer scrolls to its last tab before accepting the drop. */
    const peer = await openDropWindow(electronApp, mainWindow)
    /** This extra window must be forgotten when its final tab leaves. */
    const peerId = await peer.evaluate(() => window.runtimeConfig.windowId)
    for (let i = 0; i < 10; i++) await peer.getByTestId('new-tab-button').click()
    /** Scrolled coordinates differ from indices in the complete list. */
    const strip = peer.getByRole('tablist')
    await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    await strip.evaluate((element) => { element.scrollLeft = 0 })
    /** Dropping beyond the viewport appends even when the last tab is offscreen. */
    const viewport = (await strip.boundingBox())!
    await pressTab(mainWindow, 1)
    await moveTabOver(electronApp, mainWindow, peer, { x: 1430, y: 22 })
    await expectMarker(peer, viewport.x + viewport.width)
    await mainWindow.mouse.up()
    await expect(search).toHaveValue('moved')
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('append')
    await expect(tabs(peer).last()).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    /** The first visible boundary after the clipped leftmost tab. */
    const edge = await strip.evaluate((element) => {
      /** Physical viewport edge, independent of the scroll offset. */
      const left = element.getBoundingClientRect().left
      return [...element.children].map((tab) => tab.getBoundingClientRect().left).find((x) => x > left)!
    })
    await search.press('End')
    await search.press('Shift+ArrowLeft')
    /** Save the same GUID even when the tab returns to its earlier renderer. */
    const id = (await readTabSession(electronApp, ID)).user!.tabs[0].id
    await pressTab(mainWindow, 0)
    await moveTabOver(electronApp, mainWindow, peer, { x: edge + 12, y: 22 })
    await expectMarker(peer, edge)
    await moveTabOver(electronApp, mainWindow, peer, { x: 12, y: 22 })
    await expectMarker(peer, (await strip.boundingBox())!.x)
    await mainWindow.mouse.up()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(tabs(mainWindow)).toHaveCount(0)
    await expect(peer.getByTestId('new-tab-search-input')).toHaveValue('moved')
    await expect(peer.getByTestId('new-tab-search-input')).toBeFocused()
    expect(await peer.getByTestId('new-tab-search-input').evaluate((input: HTMLInputElement) =>
      [input.selectionStart, input.selectionEnd, input.selectionDirection])).toEqual([4, 5, 'backward'])
    expect((await readTabSession(electronApp, ID, peerId)).user!.tabs[0].id).toBe(id)
    // Keyboard closes avoid holding the strip width under the mouse.
    for (let i = 0; i < 12; i++) await peer.getByTestId('work-tab-close').last().press('Enter')
    await expect(tabs(peer)).toHaveCount(1)
    /** The empty main window has one insertion point beside New Tab. */
    const emptyLeft = await mainWindow.getByRole('tablist').evaluate((element) => element.getBoundingClientRect().left)
    await pressTab(peer, 0)
    await moveTabOver(electronApp, peer, mainWindow, { x: 800, y: 22 })
    await expectMarker(mainWindow, emptyLeft)
    /** Window close happens only after the tab is owned by main. */
    const closed = peer.waitForEvent('close')
    await peer.mouse.up()
    await closed
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('moved')
    expect((await readTabSession(electronApp, ID, peerId)).user).toBeNull()
    expect((await readTabSession(electronApp, ID)).user!.selectedTabId).toBe(id)
  })

  test('tears just below another title bar with the original tab, grab point and saved view', async ({
    electronApp, testSetup
  }) => {
    /** A smaller source leaves room for the new window to follow the pointer without clamping. */
    const { mainWindow } = await start(testSetup)
    await (await electronApp.browserWindow(mainWindow)).evaluate((win: BrowserWindow) =>
      win.setBounds({ x: 20, y: 10, width: 1050, height: 650 }))
    await mainWindow.getByTestId('new-tab-search-input').fill('Tasks')
    await openTasks(mainWindow)
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.getByTestId('new-tab-search-input').fill('right')
    /** The destination under the pointer must retain its own tab. */
    const peer = await openDropWindow(electronApp, mainWindow)
    /** The tab IDs distinguish a move from opening a copy of the same collection. */
    const original = (await readTabSession(electronApp, ID)).user!.tabs
    await tabs(mainWindow).first().click()
    await scrollVirtualWindowTo(mainWindow, HOST, 370)
    /** Wait for the preview before listening for the new library window. */
    const visible = await watchPreviewVisibility(electronApp)
    await pressTab(mainWindow, 0)
    await moveTabOver(electronApp, mainWindow, peer, { x: 300, y: 43 })
    await expect(peer.getByTestId('tab-drop-indicator')).toBeVisible()
    await expect.poll(visible).toBe(true)
    await moveTabOver(electronApp, mainWindow, peer, { x: 300, y: 44 })
    await expect(peer.getByTestId('tab-drop-indicator')).toHaveCount(0)
    /** Only release should create a library window. */
    const opened = electronApp.waitForEvent('window')
    await mainWindow.mouse.up()
    /** This window should mount the original collection directly. */
    const torn = await opened
    await expect.poll(visible).toBe(false)
    await expect(tabs(torn)).toHaveText(['Tasks'])
    await expect(tabs(torn)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(async () => (await electronApp.browserWindow(torn)).evaluate((win: BrowserWindow) => win.isFocused())).toBe(true)
    await expectOffset(torn, 370)
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('right')
    await expect(tabs(peer)).toHaveText(['New Tab'])
    /** The peer's content starts at (100, 240). The press was 40px into the tab at y=22. */
    const bounds = await nativeWindowState(electronApp, torn)
    expect(bounds).toMatchObject({ width: 1050, height: 650, isMaximized: false })
    /** The secondary title bar has fewer buttons than main. */
    const tab = (await tabs(torn).boundingBox())!
    expect(Math.abs(bounds.x + tab.x + 40 - 400)).toBeLessThanOrEqual(1)
    expect(Math.abs(bounds.y + tab.y + 22 - 284)).toBeLessThanOrEqual(1)
    /** The session must survive a reload without generating a replacement tab. */
    const id = await torn.evaluate(() => window.runtimeConfig.windowId)
    expect((await readTabSession(electronApp, ID, id)).user!.selectedTabId).toBe(original[0].id)
    expect((await readTabSession(electronApp, ID)).user!.tabs.map((tab) => tab.id)).toEqual([original[1].id])
    await reload(torn)
    await expectOffset(torn, 370)
    await torn.keyboard.press('Alt+ArrowLeft')
    await expect(torn.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
  })

  test('cancels over a modal title bar but tears when another application covers the title bar', async ({
    electronApp, testSetup
  }) => {
    /** Only the topmost native window can accept the tab. */
    const { mainWindow } = await start(testSetup)
    /** Use the same title area for the blocked and covered drops. */
    const peer = await openDropWindow(electronApp, mainWindow)
    /** A point in the title bar independent of tab widths. */
    const point = { x: 300, y: 22 }
    /** A blocked title bar must never show an insertion marker. */
    const marker = peer.getByTestId('tab-drop-indicator')
    /** Synchronize cancellation with the shared preview hiding. */
    const visible = await watchPreviewVisibility(electronApp)
    await peer.getByTestId('new-tab-new-project-button').click()
    await expect(peer.getByRole('dialog')).toBeVisible()
    await pressTab(mainWindow, 0)
    await moveTabOver(electronApp, mainWindow, peer, point)
    await expect.poll(visible).toBe(true)
    await expect(marker).toHaveCount(0)
    await mainWindow.mouse.up()
    await expect.poll(visible).toBe(false)
    await peer.getByTestId('manage-projects-close-button').click()
    await expect(tabs(mainWindow)).toHaveCount(1)
    await pressTab(mainWindow, 0)
    await moveTabOver(electronApp, mainWindow, peer, point)
    await expect(marker).toBeVisible()
    await moveTabOver(electronApp, mainWindow, peer, { ...point, x: 301 }, true)
    await expect(marker).toHaveCount(0)
    /** Releasing over the other application tears the last tab out of main. */
    const opened = electronApp.waitForEvent('window')
    await mainWindow.mouse.up()
    await expect((await opened).getByTestId('new-tab-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(tabs(mainWindow)).toHaveCount(0)
    await expect(tabs(peer)).toHaveCount(1)
  })

  test('tracks open collections across windows without inheriting a closed window’s position', async ({ testSetup, electronApp }) => {
    /** The first window already shows Tasks when the second joins. */
    const { mainWindow } = await start(testSetup)
    await openTasks(mainWindow)
    await scrollVirtualWindowTo(mainWindow, HOST, 180)
    /** Each window can open the same collection from an independent location. */
    const peer = await openWindow(electronApp, mainWindow)
    /** New Tab marks collections shown by any other tab. */
    const indicator = (page: Page) => page.getByTestId('new-tab-collection-tasks').getByTitle('Open in another tab')
    await expect(indicator(peer)).toBeVisible()
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await expect(indicator(peer)).toHaveCount(0)
    await openTasks(peer)
    await expect(indicator(mainWindow)).toBeVisible()
    await scrollVirtualWindowTo(peer, HOST, 320)
    await peer.getByTestId('new-tab-button').click()
    await openTasks(peer)
    await scrollVirtualWindowTo(peer, HOST, 740)
    await tabs(peer).first().click()
    await expectOffset(peer, 320)
    /** Closing the native window releases both tabs and their private views. */
    const closed = peer.waitForEvent('close')
    await peer.getByRole('button', { name: 'Close window', exact: true }).click()
    await closed
    await expect(indicator(mainWindow)).toHaveCount(0)
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 180)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 0)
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

  test('isolates tab membership and collection positions across windows and All Projects', async ({ testSetup, electronApp }) => {
    /** Main retains one open collection and an independent sidebar. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 370)
    /** The joining window must not clone the active tab. */
    const peer = await openWindow(electronApp, mainWindow)
    await openTasks(peer)
    await expectOffset(peer, 0)
    await scrollVirtualWindowTo(peer, HOST, 510)
    await peer.getByTestId('toolbar-all-projects').click()
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await waitForRendererPersistence(mainWindow)
    await peer.getByTestId('new-tab-button').click()
    await openTasks(peer)
    await expectOffset(peer, 0)
    await expect(tabs(mainWindow)).toHaveText(['New Tab'])
    await expect(tabs(peer)).toHaveText(['New Tab', 'Tasks'])
    await peer.getByTestId('app-sidebar-toggle-button').click()
    await expect(peer.getByTestId('app-sidebar')).toBeHidden()
    await waitForRendererPersistence(peer)
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 370)
    await expect(mainWindow.getByTestId('app-sidebar')).toBeVisible()
    /** Independent window membership must survive a reload and use different tab GUIDs. */
    const main = await readTabSession(electronApp, ID)
    /** Ordered peer rows are read from SQLite independently of its live renderer. */
    const saved = await readTabSession(electronApp, ID, await peer.evaluate(() => window.runtimeConfig.windowId))
    expect(saved.user!.tabs.map((tab) => tab.id)).not.toContain(main.user!.tabs[0].id)
    await reload(peer)
    await expect(peer.getByTestId('app-sidebar')).toBeHidden()
    await expect(tabs(peer)).toHaveText(['New Tab', 'Tasks'])
    await expectOffset(peer, 0)
    await tabs(peer).first().click()
    await openTasks(peer)
    await expectOffset(peer, 510)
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
    await peer.getByTestId('toolbar-all-projects').click()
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
      /** No collection locations exist until the first visit. */
      const { user, machine } = await readTabSession(electronApp, ID)
      expect(user?.selectedTabId).toBe(tabId)
      expect(user?.tabs[0].collectionId).toBeNull()
      expect(user?.tabs[0].views).toEqual({})
      expect(user?.tabs[0].history).toEqual({ index: 0, entries: [{ kind: 'new-tab' }] })
      expect(machine?.tabs[tabId]).toEqual({ scrollTop: 0, views: {}, history: [{}] })
    } finally {
      await testSetup.resumeIpcChannel('set-library-tab')
      await testSetup.resumeIpcChannel('set-library-ui-state')
    }
  })

  test('starts from SQLite with the current title focused and both history directions available', async ({ testSetup, electronApp }) => {
    testSetup.setLibraryFixtures(files)
    await seedUserPersistence(electronApp, { lastLibraryPath: (await testSetup.prepareLibraryFixture(PATH)).path })
    /** A saved tab with no live main-process session to fall back on. */
    const id = createDeterministicId('saved-history-tab')
    /** The current viewport is independent of the earlier collection visit. */
    const tasks = splitSeededView({ ...createCollectionViewState('tasks'), selectedEntryId: 'p0', scrollTopByMode: { active: 0 } })
    await seedLibraryState(electronApp, ID, 'window-tabs', MAIN_WINDOW_ID, { tabIds: [id], selectedTabId: id })
    await seedLibraryState(electronApp, ID, 'tab-user', id, {
      collectionId: 'tasks', openPromptId: null, search: '', views: { tasks: tasks.user },
      history: { index: 1, entries: [{ kind: 'collection', collectionId: 'tasks', mode: 'active' },
        { kind: 'prompt', promptId: 'p0' }, { kind: 'single', promptId: 'p0' }] }
    })
    await seedLibraryState(electronApp, ID, 'tab-machine', id, {
      scrollTop: 0, views: { tasks: tasks.machine },
      history: [{ scrollTop: 325 }, { focus: { field: 'title', range: [1, 4, 'backward'] } }, {}]
    }, 'machine-specific')
    /** Startup must focus the current field without truncating the forward visit. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    /** The direction matters when extending the selection with the keyboard. */
    const title = mainWindow.getByTestId('prompt-editor-p0').getByTestId('prompt-title')
    await expect(title).toBeFocused()
    expect(await title.evaluate((input: HTMLInputElement) =>
      [input.selectionStart, input.selectionEnd, input.selectionDirection])).toEqual([1, 4, 'backward'])
    await expect(mainWindow.getByRole('button', { name: 'Forward', exact: true })).toBeEnabled()
    await mainWindow.keyboard.press('Alt+ArrowLeft')
    await expectOffset(mainWindow, 325)
  })

  test('repairs stale tab locations once and skips session writes on a clean reopen', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await start(testSetup)
    await testHelpers.clearLibraryViaUI()
    /** Seed a removed active collection and a retained view with stale references. */
    const { id } = (await readTabSession(electronApp, ID)).user!.tabs[0]
    /** The retained view should keep the editor that still exists. */
    const tasks = splitSeededView({ ...createCollectionViewState('tasks'),
      contentOwnerId: 'old-category', selectedEntryId: 'category-details',
      editorViewStates: { p1: 'keep editor', missing: 'stale editor' }
    })
    /** This entire view must be pruned from both storage scopes. */
    const removed = splitSeededView(createCollectionViewState('removed'))
    /** The surviving visits straddle a deleted current prompt and other stale entries. */
    const prior = { kind: 'collection', collectionId: 'tasks', mode: 'active' }
    /** This forward visit keeps its own selection when earlier entries disappear. */
    const next = { kind: 'prompt', promptId: 'p1' }
    /** Local caret stored at the forward visit's original index. */
    const caret = { focus: { field: 'title', range: [2, 2, 'none'] } }
    await seedLibraryState(electronApp, ID, 'tab-user', id, {
      history: { index: 2, entries: [prior, { kind: 'overview', collectionId: 'removed', mode: 'active' },
        { kind: 'single', promptId: 'missing' }, { kind: 'category', collectionId: 'tasks', mode: 'active', categoryId: 'old-category' }, next] },
      collectionId: 'removed', openPromptId: 'missing', search: 'keep search', views: { tasks: tasks.user, removed: removed.user }
    })
    await seedLibraryState(electronApp, ID, 'tab-machine', id, {
      history: [{ scrollTop: 137 }, {}, {}, {}, caret],
      scrollTop: 0, views: { tasks: tasks.machine, removed: removed.machine }
    }, 'machine-specific')
    // Count upserts across both scopes, including ones that write identical JSON.
    await runSqlStatement(electronApp, 'CREATE TEMP TABLE session_writes (state_type TEXT)')
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER track_session_writes BEFORE INSERT ON library_state
      WHEN NEW.library_id = '${ID}' AND NEW.state_type IN ('window-tabs','tab-user','tab-machine')
      BEGIN INSERT INTO session_writes VALUES (NEW.state_type); END`)
    const writes = () => runSqlQuery(electronApp, 'SELECT state_type FROM session_writes ORDER BY state_type')

    // Fail on the second row and verify that opening can retry from the original session.
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER reject_session_repair BEFORE INSERT ON library_state
      WHEN NEW.library_id = '${ID}' AND NEW.state_type = 'tab-machine'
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
    expect(repaired.user!.tabs[0].history).toEqual({ index: 1, entries: [prior, { kind: 'new-tab' }, next] })
    expect(repaired.machine!.tabs[id].history).toEqual([{ scrollTop: 137 }, {}, caret])
    expect(repaired.user!.tabs[0].views).toEqual({ tasks: { ...tasks.user, contentOwnerId: 'tasks', selectedEntryId: 'collection-header' } })
    expect(repaired.machine!.tabs[id].views).toEqual({ tasks: { ...tasks.machine, editorViewStates: { p1: 'keep editor' } } })
    /** Exactly one repaired tab was rewritten in the two scopes. */
    const repairWrites = ['tab-machine', 'tab-user'].map((state_type) => ({ state_type }))
    expect((await writes()).rows).toEqual(repairWrites)

    // Read the repaired history from SQLite again, with the write counter still active.
    await testHelpers.clearLibraryViaUI()
    testSetup.selectLibraryFixture(PATH)
    await testHelpers.setupLibraryViaUI()
    await expect(tabs(mainWindow)).toHaveText(['New Tab'])
    await waitForRendererPersistence(mainWindow)
    expect((await writes()).rows).toEqual(repairWrites)
  })

  test('starts duplicate collection tabs at the top and restores independent positions after reload', async ({ electronApp, testSetup }) => {
    /** Independent collection tabs share one library and its content. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 210)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 0)
    await testHelpers.scrollVirtualWindowTo(HOST, 740)
    await tabs(mainWindow).nth(0).click()
    await expectOffset(mainWindow, 210)
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 0)
    await testHelpers.scrollVirtualWindowTo(HOST, 1100)
    // Leaving a tab captures its scroll offset, like editor view states, so the round trip saves 1100.
    await tabs(mainWindow).nth(0).click()
    await tabs(mainWindow).nth(2).click()
    await expectOffset(mainWindow, 1100)
    await expect.poll(async () => Object.values((await readTabSession(electronApp, ID)).machine?.tabs ?? {}).map((tab) => tab.views.tasks?.scrollTopByMode.active)).toEqual([210, 740, 1100])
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
    await expectOffset(mainWindow, 0)
  })

  test('restores each tab’s own location from All Projects after reopening the library', async ({ testSetup }) => {
    /** Two tabs leave the same collection at different positions. */
    const { mainWindow, testHelpers } = await start(testSetup)
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 250)
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 0)
    // The earlier visit must keep its own offset after this tab scrolls the same collection again.
    await testHelpers.scrollVirtualWindowTo(HOST, 380)
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await openTasks(mainWindow)
    await testHelpers.scrollVirtualWindowTo(HOST, 750)
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    testSetup.selectLibraryFixture(PATH)
    await testHelpers.setupLibraryViaUI()
    await expect(tabs(mainWindow)).toHaveText(['New Tab', 'New Tab'])
    await tabs(mainWindow).first().click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 250)
    await tabs(mainWindow).last().click()
    await mainWindow.keyboard.press('Alt+ArrowLeft')
    await expectOffset(mainWindow, 750)
    await mainWindow.keyboard.press('Alt+ArrowLeft')
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await mainWindow.keyboard.press('Alt+ArrowLeft')
    await expectOffset(mainWindow, 380)
  })

  test('starts fresh after closing the last tab that visited a collection', async ({ testSetup }) => {
    /** A nondefault status and sidebar make inherited navigation visible. */
    const { mainWindow } = await start(testSetup)
    await openTasks(mainWindow)
    await mainWindow.getByTestId('toggle-completed-prompts-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Completed')
    await mainWindow.getByTestId('work-tab-close').press('Enter')
    await mainWindow.getByTestId('new-tab-button').click()
    await openTasks(mainWindow)
    await expectOffset(mainWindow, 0)
    await expect(mainWindow.getByTestId('prompt-collection-header-section')).toHaveText('Active')
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-section-completed')).toHaveCount(0)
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
      return [saved.user?.tabs.length, saved.user?.tabs[0].openPromptId, saved.user?.selectedTabId === saved.user?.tabs[1]?.id, saved.machine?.tabs[saved.user?.tabs[1]?.id ?? '']?.views.tasks?.scrollTopByMode.active]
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

  test('retains each New Tab search through All Projects and reload while new tabs start empty', async ({ electronApp, testSetup }) => {
    /** Browser tabs retain separate searches while sharing their library. */
    const { mainWindow } = await start(testSetup)
    await mainWindow.getByTestId('new-tab-search-input').fill('Tasks')
    await openTasks(mainWindow)
    await mainWindow.getByTestId('toolbar-all-projects').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
    await mainWindow.getByTestId('new-tab-button').click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('')
    await mainWindow.getByTestId('new-tab-search-input').fill('missing')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.tabs.map((tab) => tab.search)).toEqual(['Tasks', 'missing'])
    /** A caret-only change must save even after the query itself has committed. */
    const search = mainWindow.getByTestId('new-tab-search-input')
    await search.press('Home')
    await search.press('ArrowRight')
    await waitForRendererPersistence(mainWindow)
    await reload(mainWindow)
    await expect(search).toHaveValue('missing')
    await expect(search).toBeFocused()
    expect(await search.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(1)
    await tabs(mainWindow).nth(0).click()
    await expect(mainWindow.getByTestId('new-tab-search-input')).toHaveValue('Tasks')
  })

  test('restores independent New Tab scroll positions through All Projects, switching, and reload', async ({ electronApp, testSetup }) => {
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
    await mainWindow.getByTestId('toolbar-all-projects').click()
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
    await expect(mainWindow.getByTestId('sidebar-prompt-status-accordion-header-backlog')).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(() => getElementScrollTop(mainWindow, '[data-testid="prompt-tree-active-virtual-window"]')).toBe(0)
    await waitForMonacoEditor(mainWindow, '[data-testid="prompt-editor-p0"]')
    await expect.poll(() => getMonacoCursorPosition(mainWindow, '[data-testid="prompt-editor-p0"]')).toEqual({ lineNumber: 1, column: 1 })
    await setMonacoSelections(mainWindow, '[data-testid="prompt-editor-p0"]', [{ selectionStartLineNumber: 3, selectionStartColumn: 2, positionLineNumber: 3, positionColumn: 2 }])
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
          offset: saved.machine?.tabs[tab.id].views.tasks?.treeScrollTopByMode.active,
          cursor: JSON.parse(saved.machine?.tabs[tab.id].views.tasks?.editorViewStates.p0 ?? '{}').cursorState?.[0]?.position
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
    expect(Object.values((await readTabSession(electronApp, ID)).machine!.tabs).map((tab) => tab.views.tasks.heights))
      .toEqual(Object.values(beforeResize.tabs).map((tab) => tab.views.tasks.heights))
  })

  test('preserves an intentionally empty session and classifies session storage scopes', async ({ electronApp, testSetup }) => {
    /** Closing the final work tab is distinct from opening a previously unseen library. */
    const { mainWindow } = await start(testSetup)
    await openTasks(mainWindow)
    await waitForRendererPersistence(mainWindow)
    /** Verify both scopes directly and detect any shared locations created on open or close. */
    const scopes = async () => (await runSqlQuery(electronApp, `SELECT state_type, storage_scope FROM library_state
      WHERE library_id = '${ID}' AND state_type IN ('window-tabs','tab-user','tab-machine','closed-user','closed-machine') ORDER BY state_type`)).rows
    expect(await scopes()).toEqual([
      { state_type: 'tab-machine', storage_scope: 'machine-specific' },
      { state_type: 'tab-user', storage_scope: 'user-specific' },
      { state_type: 'window-tabs', storage_scope: 'user-specific' }
    ])
    await mainWindow.getByTestId('work-tab-close').press('Enter')
    await expect.poll(async () => (await readTabSession(electronApp, ID)).user?.tabs).toEqual([])
    await reload(mainWindow)
    await expect(tabs(mainWindow)).toHaveCount(0)
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    expect(await scopes()).toEqual([{ state_type: 'window-tabs', storage_scope: 'user-specific' }])
  })
})
