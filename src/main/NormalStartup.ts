import { setupProjectMutationHandlers } from './Mutations/ProjectMutations'
import { setupNoteMutationHandlers } from './Mutations/NoteMutations'
import { app, BrowserWindow, dialog, ipcMain, screen, type IpcMainInvokeEvent, type Point, type Rectangle } from 'electron'
import { logStartupFailure } from './logging'
import { basename, join } from 'path'
import { randomUUID } from 'node:crypto'
import { compactGuid } from '@shared/utilities/compactGuid'
import { optimizer, is } from '@electron-toolkit/utils'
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
import { getMainWindow, registerWindowSession, windowIdFor, windowSessions } from './IpcFramework/WindowSessions'
import { MAIN_WINDOW_ID, type WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import {
  canOpenWindow, guardWindowClose, isShuttingDown, readWindowState, saveWindowsForUpdate, setupWindowLifecycle, transferTab
} from './WindowLifecycle'
import type { TabPreview } from '@shared/ipc/TabDrag'
import { registerTabDrag } from './TabDrag'
import { data } from './Data/Data'
import { loadMissingWindowStates, windowStateData } from './Data/UiStateData'
import {
  RUNTIME_ARG_PREFIX,
  type RuntimeConfig,
  type RuntimeEnvironment
} from '@shared/runtime/runtimeConfig'
import { SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import { planInitializeSystemSettingsDomainMutation } from '@shared/domain/settings/SystemSettingsDomainMutations'
import { runMainDomainMutation } from './Mutations/DomainMutation'
import { getBuildMode, isDevEnvironment, isPlaywrightEnvironment } from './appEnvironment'
import { setupDevWindowOrder } from './devWindowOrder'
import { systemSettingsData } from './Data/SystemSettingsData'
import { attachRendererLogging } from './logging'
import { configureRendererSecurity, getRendererDevelopmentUrl } from './rendererSecurity'
import { setupAppUpdater } from './updates/AppUpdater'
import { setupProviders } from './updates/Providers'
import type { ProviderRequest } from './updates/ProviderReleases'
import type { UpdateSource } from './updates/UpdateSource'

const WINDOW_DEFAULT_WIDTH = 1440
const WINDOW_DEFAULT_HEIGHT = 900
const WINDOW_MIN_WIDTH = 950
const WINDOW_MIN_HEIGHT = 600
/** Windows launches the installed executable with this argument for the Jump List task. */
const NEW_WINDOW_ARGUMENT = '--new-window'

/** Only the initial library restore belongs to a watched main-process restart. */
let restoreDevWindow: ReturnType<typeof setupDevWindowOrder>

/** Keep the installed Jump List separate from portable copies and the development executable. */
function setupWindowsTaskbar(): void {
  /** Windows associates saved tasks with this build's application identity. */
  const mode = getBuildMode()
  if (mode === 'development') return app.setAppUserModelId(process.execPath)
  if (mode === 'portable') return app.setAppUserModelId('com.cthulhuprompt.portable')

  app.setAppUserModelId('com.cthulhuprompt')
  app.setUserTasks([{
    title: 'Open New Window',
    description: 'Open a new Cthulhu Prompt window',
    program: process.execPath,
    arguments: NEW_WINDOW_ARGUMENT,
    iconPath: process.execPath,
    iconIndex: 0
  }])
}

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

/** Both New Window commands start a fresh tab at the main window's live bounds. */
function openLibraryWindow(mainWindow: BrowserWindow): boolean {
  if (!canOpenWindow() || !data.library.committedStore.getAllEntries().length) return false
  createWindow(compactGuid(randomUUID()), readWindowState(mainWindow))
  return true
}

/** Route native commands to the requesting window and reserve layout changes for main. */
function setupWindowControlHandlers(): void {
  setupWindowLifecycle()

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

  ipcMain.handle('window-new', ({ sender }) => {
    if (windowIdFor(sender) === MAIN_WINDOW_ID) openLibraryWindow(getMainWindow()!)
  })

  ipcMain.handle('window-restore', async ({ sender }) => {
    if (windowIdFor(sender) !== MAIN_WINDOW_ID || !canOpenWindow()) return
    /** Reloads join existing windows without duplicating them. */
    const library = data.library.committedStore.getAllEntries()[0]?.committed
    if (!library) return
    /** Window membership is stored per library and geometry is keyed by its window ID. */
    const missing = await loadMissingWindowStates(library.id, windowSessions().map(({ id }) => id))
    for (const id of missing) createWindow(id)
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

/** Keep normal bounds for Restore while placing the window on its last visible display. */
const resolveWindowStartupState = (windowId: string, copy?: ReturnType<typeof readWindowState>) => {
  /** A new window uses the live source window's geometry. */
  const saved: WindowPersistence | undefined = copy ?? windowStateData.committedStore.getEntry(windowId)?.committed
  /** Fullscreen takes priority when both display modes were recorded. */
  const mode = { isFullScreen: !!saved?.isFullScreen, isMaximized: !saved?.isFullScreen && !!saved?.isMaximized }
  if (!saved || saved.x === null || saved.y === null || saved.width === null || saved.height === null ||
    saved.width < WINDOW_MIN_WIDTH || saved.height < WINDOW_MIN_HEIGHT) {
    return { width: WINDOW_DEFAULT_WIDTH, height: WINDOW_DEFAULT_HEIGHT, ...mode }
  }

  /** Normal bounds can span displays or extend above the work area. */
  const { x, y, width, height } = saved
  /** Older layouts and disconnected monitors use the display with the greatest overlap. */
  const matching = screen.getDisplayMatching({ x, y, width, height })
  /** A saved display takes priority when Windows moved a maximized window. */
  const displays = screen.getAllDisplays()
  /** Use the work area so the taskbar cannot obscure the restored title bar. */
  const target = displays.find(({ id }) => id === saved.displayId) ?? matching
  /** Keep enough of a spanning title bar available to drag the window. */
  const hasTitleBarWidth = (area: Rectangle): boolean =>
    Math.min(x + width, area.x + area.width) - Math.max(x, area.x) >= 120
  if (target.id === matching.id && (copy || displays.some(({ workArea }) =>
    hasTitleBarWidth(workArea) && y >= workArea.y && y + 44 <= workArea.y + workArea.height))) {
    return { x, y, width, height, ...mode }
  }

  /** Preserve the horizontal position when only the title bar is above the screen. */
  const area = target.workArea
  if (target.id === matching.id && hasTitleBarWidth(area) && y < area.y && y + height > area.y) {
    return { x, y: area.y, width, height, ...mode }
  }
  // Center misplaced windows on the chosen monitor before maximizing or entering fullscreen.
  return {
    x: area.x + Math.max(0, Math.round((area.width - width) / 2)),
    y: area.y + Math.max(0, Math.round((area.height - height) / 2)),
    width, height, ...mode
  }
}

/** Apply normal bounds at the target monitor's scale before maximizing or entering fullscreen. */
function placeWindow(
  window: BrowserWindow, bounds: Electron.Size & Partial<Point>, isMaximized: boolean, isFullScreen: boolean
): void {
  if ('x' in bounds) {
    window.setBounds(bounds)
    /** At fractional scaling both edges can round outwards and enlarge the window on every restore. */
    const actual = window.getNormalBounds()
    if (actual.width !== bounds.width || actual.height !== bounds.height) {
      window.setBounds({
        ...bounds,
        width: bounds.width - (actual.width - bounds.width),
        height: bounds.height - (actual.height - bounds.height)
      })
    }
  }
  if (isFullScreen) window.setFullScreen(true)
  else if (isMaximized) window.maximize()
}

/** Place the grabbed part of the tab under the cursor, keeping the window inside the monitor's work area. */
function tearTab(source: BrowserWindow, { tab, windowOffset }: TabPreview, point: Point): void {
  /** Capture the display and the source mode at release, before the session flush. */
  const display = screen.getDisplayNearestPoint(point)
  /** Exclude the taskbar from the restored rectangle. */
  const area = display.workArea
  /** Restore uses the normal size even when the source currently fills its display. */
  const state = readWindowState(source)
  /** Only shrink the copied rectangle when the destination has less room. */
  const width = Math.max(WINDOW_MIN_WIDTH, Math.min(state.width, area.width))
  /** Respect the same minimum height as a new library window. */
  const height = Math.max(WINDOW_MIN_HEIGHT, Math.min(state.height, area.height))
  /** Clamp screen coordinates in DIPs, including monitors with negative origins. */
  const bounds = {
    x: Math.max(area.x, Math.min(point.x - windowOffset.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(point.y - windowOffset.y, area.y + area.height - height)),
    width, height
  }
  void transferTab(source, tab.id, {
    /** Start directly in the committed one-tab session. */
    open: (id) => createWindow(id, { ...state, ...bounds, id, displayId: display.id }),
    /** A single-tab secondary window can move without remounting the tab. */
    move: () => {
      if (state.isFullScreen) source.setFullScreen(false)
      if (state.isMaximized) source.unmaximize()
      placeWindow(source, bounds, state.isMaximized, state.isFullScreen)
      source.focus()
    }
  })
}

/** Starts the application renderer with its own persistent session identity. */
function createWindow(windowId: string, copy?: ReturnType<typeof readWindowState>): BrowserWindow {
  /** The preload and main process use the same session ID. */
  const runtimeConfig = buildRuntimeConfig(windowId)
  /** Resolve native position before applying maximized or fullscreen mode. */
  const { isFullScreen, isMaximized, ...bounds } = resolveWindowStartupState(windowId, copy)
  /** Bundled resources are the renderer's only direct filesystem source. */
  const rendererDirectory = join(__dirname, '../renderer')
  /** Development permits only the configured loopback Vite server. */
  const developmentUrl = getRendererDevelopmentUrl()
  /** Explicit New Window and tab tears still open in front. */
  const restoreOrder = !copy && restoreDevWindow

  // Start hidden so the saved layout can be applied before the first paint.
  const window = new BrowserWindow({
    ...bounds,
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    show: false,
    // Maximizing can show a window before ready-to-show. Reveal it only after restoring its place.
    ...(restoreOrder ? { focusable: false, opacity: 0 } : {}),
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

  registerWindowSession(window, windowId)
  registerTabDrag(window, tearTab)
  guardWindowClose(window)
  configureRendererSecurity(window, rendererDirectory, developmentUrl)
  attachRendererLogging(window)

  placeWindow(window, bounds, isMaximized, isFullScreen)

  window.once('ready-to-show', () => {
    if (restoreOrder) {
      restoreOrder(window, windowId)
    } else if (!copy && windowId !== MAIN_WINDOW_ID) {
      window.showInactive()
      getMainWindow()?.focus()
    } else if (!copy && isDevEnvironment()) {
      window.showInactive()
    } else {
      window.show()
    }
  })

  /** Keep this window's maximize icon synchronized with native changes. */
  const emitMaximizeState = () => {
    window.webContents.send('window-maximize-changed', window.isMaximized())
  }

  window.on('maximize', emitMaximizeState)
  window.on('unmaximize', emitMaximizeState)

  // Development reloads use the same exact server allowed by the request policy.
  if (developmentUrl) {
    window.loadURL(developmentUrl.href)
  } else {
    window.loadFile(join(rendererDirectory, 'index.html'))
  }
  return window
}

/** Only a second launch can request an extra window, leaving cold starts to restore the saved session. */
function setupSecondInstanceHandler(mainWindow: BrowserWindow): void {
  /** The main title bar disables New Window throughout restoration and library switches. */
  let newWindowEnabled = false
  mainWindow.webContents.on('did-navigate', () => { newWindowEnabled = false })
  mainWindow.webContents.ipc.on('window-new-enabled', (_, enabled: unknown) => {
    newWindowEnabled = enabled === true
  })
  app.on('second-instance', (_, argv) => {
    if (getBuildMode() === 'installed' && argv.includes(NEW_WINDOW_ARGUMENT)) {
      if (isShuttingDown()) return
      if (newWindowEnabled && openLibraryWindow(mainWindow)) return
    }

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

export function startupNormally(updateSource?: UpdateSource, providerRequest?: ProviderRequest): void {
  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.whenReady().then(async () => {
    setupWindowsTaskbar()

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

    await windowStateData.loadDataFromPersistence(MAIN_WINDOW_ID, {})
    await setupProviders(providerRequest)
    setupAppUpdater(saveWindowsForUpdate, updateSource)
    if (isDevEnvironment()) restoreDevWindow = setupDevWindowOrder()
    /** Only the main renderer controls when the task can join a library. */
    const mainWindow = createWindow(MAIN_WINDOW_ID)
    if (restoreDevWindow) {
      // The main renderer signals readiness after requesting every saved window.
      mainWindow.webContents.ipc.once('window-ready', () => { restoreDevWindow = undefined })
    }
    setupSecondInstanceHandler(mainWindow)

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
