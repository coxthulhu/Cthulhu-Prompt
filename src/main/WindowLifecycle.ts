import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { MAIN_WINDOW_ID, planForgetWindow, planSaveWindowStates, planTransferTab } from '@shared/domain/user-persistence/WindowPersistence'
import type { TabTransfer } from '@shared/ipc/TabDrag'
import { getLibraryTabSnapshot } from './Data/UiStateData'
import { getMainWindow, windowIdFor, windowSessions } from './IpcFramework/WindowSessions'
import { runMainDomainMutation } from './Mutations/DomainMutation'
import { isUpdateInstalling, isUpdateRestarting } from './updates/AppUpdater'

/** A maximized window can occupy a different display from its normal rectangle. */
export const readWindowState = (window: BrowserWindow) => ({
  id: windowIdFor(window.webContents),
  displayId: screen.getDisplayMatching(window.getBounds()).id,
  ...window.getNormalBounds(),
  isMaximized: window.isMaximized(),
  isFullScreen: window.isFullScreen()
})

/** A group operation preserves the extra windows' private sessions. */
let savingLayout = false

/** Prevent new windows during the final save or installer handoff. */
export const canOpenWindow = (): boolean => !savingLayout && !isUpdateRestarting()

/** The renderer may still be mounting when a close or library switch arrives. */
const ready = new WeakSet<BrowserWindow>()

/** Each renderer acknowledges its own flush. */
const pending = new Map<BrowserWindow, () => void>()

/** Start a flush once the renderer has restored its session and installed its save listener. */
const requestSave = (window: BrowserWindow): Promise<void> =>
  new Promise((resolve) => {
    // Block changes between the final flush and close, transfer or installer handoff.
    window.setEnabled(false)
    pending.set(window, resolve)
    if (ready.has(window)) window.webContents.send('window-save-requested')
  })

/** Save before destroying any windows, without holding the mutation queue while renderers flush. */
const saveLayout = async (reason: 'quit' | 'library' | 'update'): Promise<void> => {
  savingLayout = true
  /** The library workflow already flushed the main renderer before asking to detach. */
  const windows = windowSessions().filter(({ id }) => reason !== 'library' || id !== MAIN_WINDOW_ID)
    .map(({ window }) => window)
  try {
    await Promise.all(windows.map(requestSave))
    /** Commit every normal rectangle and display mode together. */
    const result = await runMainDomainMutation(planSaveWindowStates, windows.map(readWindowState))
    if (!result.success) throw new Error(result.conflict ? 'Window layout changed during save' : result.error)
    // Close main last so every extra window can finish before the final quit event.
    if (reason !== 'update') {
      for (const window of windows.reverse()) await finishClose(window)
    }
  } finally {
    savingLayout = false
  }
}

/** Serialize native transitions independently of the database queue needed by autosaves. */
let transition = Promise.resolve()

/** An individual close and a simultaneous switch must never claim the same window. */
const schedule = (action: () => Promise<void>): Promise<void> => {
  /** A failed save leaves the windows open for another attempt. */
  const operation = transition.then(action)
  transition = operation.catch((error) => {
    for (const { window } of windowSessions()) window.setEnabled(true)
    console.error(`Failed to save window state. ${error}`)
  })
  return operation
}

/** Close all extra windows while their library is still attached. */
export const closeLibraryWindows = (): Promise<void> => schedule(() => saveLayout('library'))

/** The installer owns the final quit once every window has saved. */
export const saveWindowsForUpdate = (): Promise<void> => schedule(() => saveLayout('update'))

/** Serialize transfers with native closes and library switches, allowing both renderers to flush first. */
export const transferTab = (source: BrowserWindow, destination: BrowserWindow, tabId: string, index: number): Promise<void> =>
  schedule(async () => {
    if (source.isDestroyed() || destination.isDestroyed() || !canOpenWindow()) return
    /** The sending renderer cannot choose either session ID. */
    const sourceId = windowIdFor(source.webContents)
    /** The native window under the cursor owns the insertion slot. */
    const destinationId = windowIdFor(destination.webContents)
    await Promise.all([requestSave(source), requestSave(destination)])
    /** The saved tab stays in place until both membership changes commit. */
    const result = await runMainDomainMutation(planTransferTab, { sourceId, destinationId, tabId, index })
    if (!result.success) throw new Error(result.conflict ? 'Tab session changed during drag' : result.error)
    for (const session of result.payload.snapshots) {
      if (session.entityType !== 'libraryUiState') continue
      if ('deleted' in session) {
        // An extra window lost its last tab. Its layout has already been forgotten.
        await finishClose(source)
        continue
      }
      /** Only the receiving renderer needs to hydrate the saved tab. */
      const window = session.id === sourceId ? source : destination
      window.webContents.send('tab-transfer', {
        session, tabId, incoming: window === destination ? getLibraryTabSnapshot(tabId) : undefined
      } satisfies TabTransfer)
      window.setEnabled(true)
    }
    destination.focus()
  })

/** An explicit close of an extra window also forgets its private SQLite records. */
const closeWindow = async (window: BrowserWindow): Promise<void> => {
  if (window.isDestroyed()) return
  /** Native identity determines whether this is an application exit. */
  const id = windowIdFor(window.webContents)
  if (id === MAIN_WINDOW_ID) return saveLayout('quit')
  await requestSave(window)
  /** Remove the private session before other windows see the close. */
  const result = await runMainDomainMutation(planForgetWindow, id)
  if (!result.success) throw new Error(result.conflict ? 'Window changed during close' : result.error)
  await finishClose(window)
}

/** Only windows whose saves have completed may pass through the native close guard. */
const saved = new WeakSet<BrowserWindow>()

/** Use Electron's normal close sequence once all pending writes are settled. */
const finishClose = (window: BrowserWindow): Promise<void> =>
  new Promise((resolve) => {
    saved.add(window)
    window.once('closed', resolve)
    window.close()
  })

/** Route title bar and native closes through the same renderer preparation. */
export const guardWindowClose = (window: BrowserWindow): void => {
  window.webContents.on('did-navigate', () => ready.delete(window))
  window.webContents.ipc.on('window-ready', () => {
    ready.add(window)
    if (pending.has(window)) window.webContents.send('window-save-requested')
  })
  window.on('close', (event) => {
    if (saved.has(window) || isUpdateInstalling()) return
    event.preventDefault()
    if (!canOpenWindow() || pending.has(window)) return
    void schedule(() => closeWindow(window))
  })
}

/** A process quit must follow the main window even when a different window has focus. */
export const setupWindowLifecycle = (): void => {
  ipcMain.handle('window-confirm-save', ({ sender }) => {
    /** Each sender can release only its own pending save. */
    const window = BrowserWindow.fromWebContents(sender)!
    pending.get(window)?.()
    pending.delete(window)
  })
  app.on('before-quit', (event) => {
    if (isUpdateInstalling()) return
    if (isUpdateRestarting()) return event.preventDefault()
    // A normal single-window quit already invokes the main close guard.
    if (windowSessions().length > 1) {
      event.preventDefault()
      getMainWindow()!.close()
    }
  })
}
