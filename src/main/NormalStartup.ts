import { setupProjectMutationHandlers } from './Mutations/ProjectMutations'
import { setupNoteMutationHandlers } from './Mutations/NoteMutations'
import { app, BrowserWindow, dialog, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import { logStartupFailure } from './logging'
import { basename, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { setupLibraryDialogHandlers } from './libraryDialog'
import { createDefaultLibraryOnFirstLaunch } from './Library/createLibrary'
import { setupLibraryMutationHandlers } from './Mutations/LibraryMutations'
import { setupPromptCollectionMutationHandlers } from './Mutations/PromptCollectionMutations'
import { setupPromptMutationHandlers } from './Mutations/PromptMutations'
import { setupPromptWorkflowMutationHandlers } from './Mutations/PromptWorkflowMutations'
import { setupCategoryMutationHandlers } from './Mutations/CategoryMutations'
import { setupSystemSettingsMutationHandlers } from './Mutations/SystemSettingsMutations'
import { setupUserPersistenceMutationHandlers } from './Mutations/UserPersistenceMutations'
import { setupUiStateMutationHandlers } from './Mutations/UiStateMutations'
import { setupLibraryQueryHandlers } from './Queries/LibraryQuery'
import { setupPromptCollectionQueryHandlers } from './Queries/PromptCollectionQuery'
import { setupSystemSettingsQueryHandlers } from './Queries/SystemSettingsQuery'
import { setupUserPersistenceQueryHandlers } from './Queries/UserPersistenceQuery'
import { setupUiStateQueryHandlers } from './Queries/UiStateQuery'
import { initializeDatabase } from './Persistence/sqlite/SqliteDataAccess'
import { registerWindowSession, windowIdFor } from './IpcFramework/WindowSessions'
import { planSaveWindowState, MAIN_WINDOW_ID, type WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import { windowStateData } from './Data/UiStateData'
import {
  RUNTIME_ARG_PREFIX,
  type RuntimeConfig,
  type RuntimeEnvironment
} from '@shared/runtime/runtimeConfig'
import { SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import { planInitializeSystemSettingsDomainMutation } from '@shared/domain/settings/SystemSettingsDomainMutations'
import { runMainDomainMutation } from './Mutations/DomainMutation'
import { isDevEnvironment, isPlaywrightEnvironment } from './appEnvironment'
import { systemSettingsData } from './Data/SystemSettingsData'
import { attachRendererLogging } from './logging'
import { configureRendererSecurity, getRendererDevelopmentUrl } from './rendererSecurity'
import { isUpdateRestarting, isUpdateInstalling, setupAppUpdater } from './updates/AppUpdater'
import type { UpdateSource } from './updates/UpdateSource'

const WINDOW_DEFAULT_WIDTH = 1440
const WINDOW_DEFAULT_HEIGHT = 900
const WINDOW_MIN_WIDTH = 950
const WINDOW_MIN_HEIGHT = 600

function getWorkingDirectoryName(): string | null {
  try {
    return basename(process.cwd())
  } catch (error) {
    console.error('Error resolving working directory name:', error)
    return null
  }
}

function encodeRuntimeConfigArg(config: RuntimeConfig): string {
  const payload = JSON.stringify(config)
  return `${RUNTIME_ARG_PREFIX}${Buffer.from(payload, 'utf8').toString('base64')}`
}

let windowControlsInitialized = false
const windowCloseGuards = new WeakMap<BrowserWindow, { allowClose: boolean }>()

function setupWindowControlHandlers(): void {
  if (windowControlsInitialized) {
    return
  }

  windowControlsInitialized = true

  const withWindow = (event: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender)

  ipcMain.handle('window-minimize', (event) => {
    withWindow(event)?.minimize()
  })

  ipcMain.handle('window-toggle-maximize', (event) => {
    const window = withWindow(event)
    if (!window) return
    if (window.isMaximized()) {
      window.unmaximize()
      return
    }
    window.maximize()
  })

  ipcMain.handle('window-close', (event) => {
    withWindow(event)?.close()
  })

  ipcMain.handle('window-confirm-close', async (event) => {
    if (isUpdateRestarting()) return
    const window = withWindow(event)
    if (!window) return
    await persistWindowState(window)
    if (window.isDestroyed() || isUpdateRestarting()) return
    const guard = windowCloseGuards.get(window)
    if (guard) {
      guard.allowClose = true
    }
    window.close()
  })

  ipcMain.handle('window-is-maximized', (event) => {
    return Boolean(withWindow(event)?.isMaximized())
  })

  // The renderer gets no pointer events over the title bar's drag region or outside the window, so it reads the OS
  // cursor here. The cursor and content bounds are both in DIPs, which match the renderer's unzoomed CSS pixels.
  ipcMain.handle('window-cursor-point', (event) => {
    /** Window content rectangle in screen DIPs. */
    const bounds = withWindow(event)!.getContentBounds()
    /** OS cursor position in screen DIPs. */
    const cursor = screen.getCursorScreenPoint()
    const x = cursor.x - bounds.x
    const y = cursor.y - bounds.y
    return x >= 0 && y >= 0 && x < bounds.width && y < bounds.height ? { x, y } : null
  })
}

/** Builds the preload configuration for one registered renderer. */
function buildRuntimeConfig(windowId: string): RuntimeConfig {
  const devEnvironment = isDevEnvironment()
  const playwrightEnvironment = isPlaywrightEnvironment()
  const environment: RuntimeEnvironment = devEnvironment
    ? 'DEV'
    : playwrightEnvironment
      ? 'PLAYWRIGHT'
      : ''
  const executionFolderName = getWorkingDirectoryName()
  const appVersion = app.getVersion()

  return {
    windowId,
    executionFolderName,
    environment,
    appVersion
  }
}

const hasPersistedWindowBounds = (
  windowPersistence: WindowPersistence
): windowPersistence is WindowPersistence & {
  x: number
  y: number
  width: number
  height: number
} => {
  return (
    windowPersistence.x !== null &&
    windowPersistence.y !== null &&
    windowPersistence.width !== null &&
    windowPersistence.height !== null
  )
}

const arePersistedWindowBoundsValid = (windowPersistence: {
  x: number
  y: number
  width: number
  height: number
}): boolean => {
  if (windowPersistence.width < WINDOW_MIN_WIDTH || windowPersistence.height < WINDOW_MIN_HEIGHT) {
    return false
  }

  const windowRight = windowPersistence.x + windowPersistence.width
  const windowBottom = windowPersistence.y + windowPersistence.height

  return screen.getAllDisplays().some((display) => {
    const displayRight = display.bounds.x + display.bounds.width
    const displayBottom = display.bounds.y + display.bounds.height

    return (
      windowPersistence.x >= display.bounds.x &&
      windowPersistence.y >= display.bounds.y &&
      windowRight <= displayRight &&
      windowBottom <= displayBottom
    )
  })
}

const resolveWindowStartupState = (windowId: string): {
  x: number | undefined
  y: number | undefined
  width: number
  height: number
  isMaximized: boolean
  isFullScreen: boolean
} => {
  const persistedWindow = windowStateData.committedStore.getEntry(windowId)?.committed
  const usePersistedBounds =
    persistedWindow && hasPersistedWindowBounds(persistedWindow) && arePersistedWindowBoundsValid(persistedWindow)

  const isFullScreen = persistedWindow?.isFullScreen === true
  const isMaximized = !isFullScreen && persistedWindow?.isMaximized === true

  if (!usePersistedBounds) {
    return {
      x: undefined,
      y: undefined,
      width: WINDOW_DEFAULT_WIDTH,
      height: WINDOW_DEFAULT_HEIGHT,
      isMaximized,
      isFullScreen
    }
  }

  return {
    x: persistedWindow.x,
    y: persistedWindow.y,
    width: persistedWindow.width,
    height: persistedWindow.height,
    isMaximized,
    isFullScreen
  }
}

/** Commits the final normal bounds and native display mode before close or installer handoff. */
const persistWindowState = async (window: BrowserWindow): Promise<void> => {
  /** Normal bounds survive maximizing and entering fullscreen. */
  const normalBounds = window.getNormalBounds()

  /** Wait for the queued SQLite commit before releasing the native window. */
  const result = await runMainDomainMutation(planSaveWindowState, {
    id: windowIdFor(window.webContents),
    x: Math.round(normalBounds.x),
    y: Math.round(normalBounds.y),
    width: Math.round(normalBounds.width),
    height: Math.round(normalBounds.height),
    isMaximized: window.isMaximized(),
    isFullScreen: window.isFullScreen()
  })
  if (!result.success) throw new Error(result.conflict ? 'Window state changed during close' : result.error)
}

/** Starts the application renderer with its own persistent session identity. */
export function createWindow(windowId: string): void {
  /** The preload and main process use the same session ID. */
  const runtimeConfig = buildRuntimeConfig(windowId)
  const windowStartupState = resolveWindowStartupState(windowId)
  /** Bundled resources are the renderer's only direct filesystem source. */
  const rendererDirectory = join(__dirname, '../renderer')
  /** Development permits only the configured loopback Vite server. */
  const developmentUrl = getRendererDevelopmentUrl()

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: windowStartupState.width,
    height: windowStartupState.height,
    ...(windowStartupState.x !== undefined && windowStartupState.y !== undefined
      ? { x: windowStartupState.x, y: windowStartupState.y }
      : {}),
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    show: false,
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    title: 'Cthulhu Prompt',
    frame: process.platform !== 'win32',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      focusOnNavigation: false,
      additionalArguments: [encodeRuntimeConfigArg(runtimeConfig)]
    }
  })

  registerWindowSession(mainWindow.webContents, runtimeConfig.windowId)
  configureRendererSecurity(mainWindow, rendererDirectory, developmentUrl)
  attachRendererLogging(mainWindow)

  if (windowStartupState.isFullScreen) {
    mainWindow.setFullScreen(true)
  } else if (windowStartupState.isMaximized) {
    mainWindow.maximize()
  }

  const closeGuard = { allowClose: false }
  windowCloseGuards.set(mainWindow, closeGuard)

  mainWindow.on('close', (event) => {
    if (isUpdateInstalling()) return
    if (isUpdateRestarting()) {
      event.preventDefault()
      return
    }
    if (closeGuard.allowClose) {
      closeGuard.allowClose = false
      return
    }

    event.preventDefault()
    mainWindow.webContents.send('window-close-requested')
  })

  mainWindow.once('ready-to-show', () => {
    if (isDevEnvironment()) {
      mainWindow.showInactive()
      return
    }

    mainWindow.show()
  })

  const emitMaximizeState = () => {
    mainWindow.webContents.send('window-maximize-changed', mainWindow.isMaximized())
  }

  mainWindow.on('maximize', emitMaximizeState)
  mainWindow.on('unmaximize', emitMaximizeState)

  // Development reloads use the same exact server allowed by the request policy.
  if (developmentUrl) {
    mainWindow.loadURL(developmentUrl.href)
  } else {
    mainWindow.loadFile(join(rendererDirectory, 'index.html'))
  }
}

/** Focuses the existing window on a second launch. */
function setupSecondInstanceHandler(): void {
  app.on('second-instance', () => {
    const mainWindow = BrowserWindow.getAllWindows()[0]
    if (!mainWindow) return

    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }

    mainWindow.show()
    mainWindow.focus()
  })
}

/** Shows a fatal startup error and exits, since no window exists to trigger the normal quit path. */
function handleStartupFailure(error: unknown): void {
  const message = logStartupFailure(error)
  dialog.showErrorBox('Cthulhu Prompt failed to start', message)
  app.exit(1)
}

export function startupNormally(updateSource?: UpdateSource): void {
  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.whenReady().then(async () => {
    // Set app user model id for windows
    electronApp.setAppUserModelId('com.cthulhuprompt')

    // Default open or close DevTools by F12 in development
    // and ignore CommandOrControl + R in production.
    // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)

      if (!is.dev) {
        window.webContents.on('before-input-event', (event, input) => {
          if (input.type !== 'keyDown' || input.code !== 'F12') return

          // Side effect: make renderer diagnostics available in production without reloading.
          if (window.webContents.isDevToolsOpened()) {
            window.webContents.closeDevTools()
          } else {
            window.webContents.openDevTools({ mode: 'undocked' })
          }
          event.preventDefault()
        })
      }
    })

    // Side effect: create/open SQLite DB before renderer or IPC work begins.
    initializeDatabase()
    await createDefaultLibraryOnFirstLaunch()
    await systemSettingsData.loadDataFromPersistence(SYSTEM_SETTINGS_ID, {})
    const result = await runMainDomainMutation(planInitializeSystemSettingsDomainMutation, undefined)
    if (!result.success) throw new Error(result.conflict ? 'System settings changed during initialization' : result.error)
    setupLibraryDialogHandlers()
    setupSystemSettingsQueryHandlers()
    setupUserPersistenceQueryHandlers()
    setupUiStateQueryHandlers()
    setupSystemSettingsMutationHandlers()
    setupUserPersistenceMutationHandlers()
    setupUiStateMutationHandlers()
    setupLibraryQueryHandlers()
    setupLibraryMutationHandlers()
    setupPromptCollectionQueryHandlers()
    setupPromptCollectionMutationHandlers()
    setupProjectMutationHandlers()
    setupNoteMutationHandlers()
    setupPromptMutationHandlers()
    setupPromptWorkflowMutationHandlers()
    setupCategoryMutationHandlers()
    setupWindowControlHandlers()
    setupSecondInstanceHandler()

    await windowStateData.loadDataFromPersistence(MAIN_WINDOW_ID, {})
    setupAppUpdater(persistWindowState, updateSource)
    createWindow(MAIN_WINDOW_ID)

    app.on('activate', function () {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (BrowserWindow.getAllWindows().length === 0) createWindow(MAIN_WINDOW_ID)
    })
  })
    .catch(handleStartupFailure)

  // Quit when all windows are closed, except on macOS. There, it's common
  // for applications and their menu bar to stay active until the user quits
  // explicitly with Cmd + Q.
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
