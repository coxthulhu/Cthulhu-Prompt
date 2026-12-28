import { planSetSystemSettingsDomainMutation } from '@shared/domain/settings/SystemSettingsDomainMutations'
import { getRequiredSystemSettingsEntry } from '../Data/SystemSettingsData'
import { runMainDomainMutation } from '../Mutations/DomainMutation'
import { publishFixtureLibrary, type LibraryContents } from '../Persistence/sqlite/LibraryDatabase'
import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron'
import { desktop } from '../TabDrag'
import { Volume } from 'memfs'
import { startupNormally } from '../NormalStartup'
import { getMainWindow } from '../IpcFramework/WindowSessions'
import { getFs, setFs } from '../fs-provider'
import { setDialogProvider, createTestDialogProvider } from '../dialog-provider'
import { isPlaywrightEnvironment } from '../appEnvironment'
import { initializeDatabase, initializeSchema, SqliteDataAccess } from '../Persistence/sqlite/SqliteDataAccess'
import { initializePersistentLogging } from '../logging'
import { createTestAppUpdater } from './TestAppUpdater'
import { createTestProviderRequest } from './TestProviderRequest'

interface TestFixtures {
  fileDialogResults?: string[]
}

const testFixtures: TestFixtures = {}

type IpcGate = {
  wait: Promise<void>
  release: () => void
}

let ipcGatingInitialized = false

function shouldEnablePlaywrightSetup(): boolean {
  return isPlaywrightEnvironment()
}

function initializeIpcGatingForE2E(): void {
  if (ipcGatingInitialized || !shouldEnablePlaywrightSetup()) {
    return
  }

  ipcGatingInitialized = true

  const gates = new Map<string, IpcGate>()

  const ensureGate = (channel: string) => {
    if (!channel || gates.has(channel)) {
      return
    }

    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })

    gates.set(channel, { wait, release })
  }

  const releaseGate = (channel: string) => {
    const gate = gates.get(channel)
    if (!gate) {
      return
    }

    gate.release()
    gates.delete(channel)
  }

  ;(app as any).on('test-ipc-gate', (channel: unknown) => {
    if (typeof channel === 'string') {
      ensureGate(channel)
    }
  })
  ;(app as any).on('test-ipc-release', (channel: unknown) => {
    if (typeof channel === 'string') {
      releaseGate(channel)
    }
  })

  const realHandle = ipcMain.handle.bind(ipcMain)

  const wrappedHandle: typeof ipcMain.handle = (channel, listener) => {
    return realHandle(channel, async (event, ...args) => {
      const gate = gates.get(channel)
      if (gate) {
        await gate.wait
      }

      return listener(event, ...args)
    })
  }

  ipcMain.handle = wrappedHandle
}

type FilesystemSetupPayload = {
  filesystem: Record<string, string | null>
  requestId: string
}

type FilesystemSetupResult = {
  success: boolean
  error?: string
}

type SqlQueryPayload = {
  requestId: string
  sql: string
}

type StartupCompletionPayload = {
  requestId: string
}

type WindowStatePayload = {
  requestId: string
}

type StartupCompletionResult = {
  success: boolean
  error?: string
}

type SqlQueryResult = {
  success: boolean
  rows?: Array<Record<string, unknown>>
  error?: string
}

type WindowStateResult = {
  success: boolean
  state?: {
    x: number
    y: number
    width: number
    height: number
    isMaximized: boolean
    isFullScreen: boolean
  }
  error?: string
}

function emitFilesystemSetupResult(requestId: string, result: FilesystemSetupResult): void {
  ;(app as any).emit(`test-setup-filesystem-ready:${requestId}`, result)
}

function emitSqlQueryResult(requestId: string, result: SqlQueryResult): void {
  ;(app as any).emit(`test-run-sql-query-ready:${requestId}`, result)
}

function emitStartupCompletionResult(requestId: string, result: StartupCompletionResult): void {
  ;(app as any).emit(`test-complete-startup-ready:${requestId}`, result)
}

function emitWindowStateResult(requestId: string, result: WindowStateResult): void {
  ;(app as any).emit(`test-read-main-window-state-ready:${requestId}`, result)
}

function parseFilesystemSetupPayload(payload: unknown): FilesystemSetupPayload | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }

  const record = payload as Record<string, unknown>

  if (typeof record.requestId !== 'string') {
    return null
  }

  if (!record.filesystem || typeof record.filesystem !== 'object') {
    return null
  }

  return {
    requestId: record.requestId,
    filesystem: record.filesystem as Record<string, string | null>
  }
}

function parseSqlQueryPayload(payload: unknown): SqlQueryPayload | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }

  const record = payload as Record<string, unknown>

  if (typeof record.requestId !== 'string') {
    return null
  }

  if (typeof record.sql !== 'string') {
    return null
  }

  return {
    requestId: record.requestId,
    sql: record.sql
  }
}

function parseStartupCompletionPayload(payload: unknown): StartupCompletionPayload | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }

  const record = payload as Record<string, unknown>
  if (typeof record.requestId !== 'string') {
    return null
  }

  return { requestId: record.requestId }
}

function parseWindowStatePayload(payload: unknown): WindowStatePayload | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }

  const record = payload as Record<string, unknown>
  if (typeof record.requestId !== 'string') {
    return null
  }

  return { requestId: record.requestId }
}

export function setupTestStartupListener(): void {
  // Keep native error boxes off the desktop while allowing tests to inspect startup failures.
  dialog.showErrorBox = (title, message) => console.error(title, message)
  // A fatal Electron test error must fail that process without opening a Windows dialog.
  process.on('uncaughtException', (error) => {
    console.error('Uncaught error in Electron test process', error)
    app.exit(1)
  })
  /** Every test app starts with its own empty filesystem before any setup or persistence runs. */
  const filesystem = new Volume()
  setFs(filesystem)
  /** Every Playwright launch replaces release fetching and installer execution before startup. */
  const updateSource = createTestAppUpdater()
  /** No Playwright run can fetch an actual provider release. */
  const providerRequest = createTestProviderRequest()
  // Side effect: Playwright cannot move the OS cursor, so reading it fails until a test simulates the cursor with its
  // own screen.getCursorScreenPoint. The screen module is only usable once the app is ready.
  void app.whenReady().then(() => {
    screen.getCursorScreenPoint = () => {
      throw new Error('Playwright tests must stub screen.getCursorScreenPoint to simulate the OS cursor.')
    }
  })
  initializeIpcGatingForE2E()
  // Headless displays have no desktop z-order. Replace just the native window lookup.
  ;(app as NodeJS.EventEmitter).on('test-tab-window', (id: number) => {
    desktop.windowAt = () => BrowserWindow.fromId(id) ?? undefined
  })
  // Side effect: allow the persistent logging integration test to opt in without cross-test logs.
  ;(app as any).on('test-initialize-persistent-logging', () => {
    initializePersistentLogging()
  })
  ;(app as any).on('test-setup-filesystem', (payload: unknown) => {
    const typedPayload = parseFilesystemSetupPayload(payload)

    if (!typedPayload) {
      const requestId =
        payload &&
        typeof payload === 'object' &&
        'requestId' in (payload as Record<string, unknown>)
          ? String((payload as Record<string, unknown>).requestId ?? '')
          : ''

      if (requestId) {
        emitFilesystemSetupResult(requestId, {
          success: false,
          error: 'No filesystem payload provided'
        })
      }

      return
    }

    try {
      filesystem.reset()
      filesystem.fromJSON(typedPayload.filesystem)

      emitFilesystemSetupResult(typedPayload.requestId, { success: true })
    } catch (error) {
      console.error('Failed to set up mocked filesystem:', error)
      const message = error instanceof Error ? error.message : String(error)
      emitFilesystemSetupResult(typedPayload.requestId, {
        success: false,
        error: message
      })
    }
  })
  // Exercise the production upgrade transaction against a seeded in-memory version-one profile.
  ;(app as any).on('test-upgrade-profile', () => initializeSchema(SqliteDataAccess.getDatabase()))
  // Commit through the ordinary main-originated path while a renderer has unsaved settings.
  ;(app as any).on('test-set-font-size', (promptFontSize: number) => {
    void runMainDomainMutation(planSetSystemSettingsDomainMutation, {
      ...getRequiredSystemSettingsEntry().committed, promptFontSize
    })
  })
  // Publish test records without disturbing the currently attached library.
  ;(app as any).on('test-prepare-library', (source: LibraryContents, ready: (path: string) => void, failed: (error: unknown) => void) => {
    void publishFixtureLibrary(source).then(ready, failed)
  })
  ;(app as any).on('test-setup-file-dialog', (results: string[] | null) => {
    testFixtures.fileDialogResults = results ?? undefined
    // Apply replacement dialog selections while Electron stays running during library tests.
    // Null restores the real provider so tests can stub only Electron's native dialog boundary.
    setDialogProvider(results === null ? undefined : createTestDialogProvider(results))
  })
  ;(app as any).on('test-check-file-exists', (filePath: string) => {
    const fs = getFs()
    const exists = fs.existsSync(filePath)
    ;(global as any).testFileExistsResult = exists
  })
  ;(app as any).on('test-read-file', (payload: { filePath: string; requestId: string }) => {
    const fs = getFs()
    const content = fs.readFileSync(payload.filePath, 'utf8')
    ;(app as any).emit(`test-read-file-ready:${payload.requestId}`, { content })
  })
  ;(app as any).on('test-read-main-window-state', (payload: unknown) => {
    const typedPayload = parseWindowStatePayload(payload)
    if (!typedPayload) {
      return
    }

    try {
      const mainWindow = getMainWindow()
      if (!mainWindow) {
        emitWindowStateResult(typedPayload.requestId, {
          success: false,
          error: 'Main window is not available'
        })
        return
      }

      const bounds = mainWindow.getBounds()
      emitWindowStateResult(typedPayload.requestId, {
        success: true,
        state: {
          x: Math.round(bounds.x),
          y: Math.round(bounds.y),
          width: Math.round(bounds.width),
          height: Math.round(bounds.height),
          isMaximized: mainWindow.isMaximized(),
          isFullScreen: mainWindow.isFullScreen()
        }
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emitWindowStateResult(typedPayload.requestId, { success: false, error: message })
    }
  })
  ;(app as any).on('test-run-sql-query', async (payload: unknown) => {
    const typedPayload = parseSqlQueryPayload(payload)
    if (!typedPayload) {
      return
    }

    try {
      await app.whenReady()
      // Side effect: allow SQL seeding before normal startup finishes in Playwright tests.
      initializeDatabase()

      if (!SqliteDataAccess.isUsingInMemoryDatabase()) {
        throw new Error('test-run-sql-query is only available for in-memory Playwright database')
      }

      const sqlResult = SqliteDataAccess.runSqlForTests(typedPayload.sql)
      emitSqlQueryResult(typedPayload.requestId, { success: true, ...sqlResult })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emitSqlQueryResult(typedPayload.requestId, { success: false, error: message })
    }
  })
  ;(app as any).on('test-complete-startup', (payload: unknown) => {
    const typedPayload = parseStartupCompletionPayload(payload)
    if (!typedPayload) {
      return
    }

    try {
      if (testFixtures.fileDialogResults) {
        setDialogProvider(createTestDialogProvider(testFixtures.fileDialogResults))
      }

      const appRef = app as any
      appRef._testStartupCompleted = true

      if (!appRef._testStartupStarted) {
        appRef._testStartupStarted = true
        // Side effect: defer startup to avoid tearing down the current evaluate context.
        setImmediate(() => {
          startupNormally(updateSource, providerRequest)
        })
      }

      emitStartupCompletionResult(typedPayload.requestId, { success: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emitStartupCompletionResult(typedPayload.requestId, { success: false, error: message })
    }
  })
}
