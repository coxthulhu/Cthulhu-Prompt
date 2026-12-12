import type { EventEmitter } from 'node:events'
import { rm } from 'node:fs/promises'
import { test as baseTest } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { createPageHelpers, type PageHelpers } from './PageHelpers'
import { createRendererErrorTracker } from './RendererErrors'
import { createTestRequestId } from './TestRequestId'
import { buildLibraryFixture } from '../fixtures/LibraryDatabaseFixture'
import type { LibraryListEntry } from '@shared/domain/library/Library'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import { markWelcomeShown, readLibraryState, seedLibraryState } from './UserPersistenceHelpers'
import {
  setupLibraryScenario,
  type LibraryScenario,
  getLibraryPath
} from '../fixtures/LibraryFixtures'

/** Per-suite overrides for the shared Electron launch configuration. */
export interface PlaywrightTestOptions {
  launchOptions?: NonNullable<Parameters<typeof electron.launch>[0]>
  /** Replaces the shared Electron arguments, such as the headless display flags, for suites needing a real display. */
  electronArgs?: string[]
}

/** Startup and optional library preparation requested by one test. */
export interface TestSetupOptions {
  /** Preserves the SQLite Welcome default when testing the first-launch experience. */
  firstLaunch?: boolean
  library?: {
    scenario: LibraryScenario | 'none'
    path?: string
    autoSetup?: boolean
    modifiedAtById?: Record<string, string>
  }
}

/** Electron application and controlled-startup fixtures exposed to specs. */
export interface PlaywrightTestFixtures {
  electronApp: ElectronApplication
  testSetup: TestSetup
}

/** Main window and helpers returned after the existing startup sequence. */
export interface StartedTest {
  mainWindow: Page
  testHelpers: PageHelpers
  librarySetupResult: Awaited<ReturnType<PageHelpers['setupLibraryViaUI']>> | undefined
}

/** Typed controls available before and after Electron startup. */
export interface TestSetup {
  getRendererErrors: ReturnType<typeof createRendererErrorTracker>['getRendererErrors']
  removeRendererErrorsContaining: (messagePart: string) => void
  setupFilesystem: (filesystem: Record<string, string | null>) => Promise<void>
  setLibraryFixtures: (records: Record<string, string | null>, modifiedAtById?: Record<string, string>) => void
  /** Selects the library fixture for the Open dialog. */
  selectLibraryFixture: (path: string) => void
  /** Creates the fixture database once and returns its catalog entry. */
  prepareLibraryFixture: (key?: string) => Promise<LibraryListEntry>
  setupFileDialog: (results: string[]) => Promise<void>
  pauseIpcChannel: (channel: string) => Promise<void>
  resumeIpcChannel: (channel: string) => Promise<void>
  completeStartup: () => Promise<void>
  setupAndStart: (options?: TestSetupOptions) => Promise<StartedTest>
}

/** The isolated test build uses one virtual display unless a suite needs a different desktop. */
export const headlessElectronArgs = (screens = '{1920x1080}') => [
  './out-test/main/index.js',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--disable-gpu',
  '--headless',
  `--screen-info=${screens}`
]

const defaultOptions: Required<PlaywrightTestOptions> = {
  launchOptions: {},
  electronArgs: headlessElectronArgs()
}

/** Creates isolated Electron fixtures with the shared startup and teardown sequence. */
export function createPlaywrightTestSuite(options: PlaywrightTestOptions = {}) {
  const config = { ...defaultOptions, ...options }

  const playwrightTest = baseTest.extend<PlaywrightTestFixtures>({
    electronApp: async ({}, use) => {
      let app: ElectronApplication | null = null
      /** Retain the process handle before Playwright releases its connection on close. */
      let electronProcess: ReturnType<ElectronApplication['process']>
      /** The runner supplies one identifier shared by all launches in this invocation. */
      const runId = process.env.PLAYWRIGHT_RUN_ID
      if (!runId) throw new Error('Run Playwright through npm run test:playwright')
      /** Capture the real profile before the test can close Electron itself. */
      let profilePath: string | undefined

      try {
        const electronLaunchConfig = {
          timeout: 60000,
          env: {
            ...process.env,
            ELECTRON_IS_DEV: '0',
            NODE_ENV: 'test',
            DEV_ENVIRONMENT: 'PLAYWRIGHT'
          },
          ...config.launchOptions,
          args: [
            ...config.electronArgs,
            ...(config.launchOptions.args ?? []),
            `--playwright-run-id=${runId}`
          ]
        }

        app = await electron.launch(electronLaunchConfig)
        electronProcess = app.process()
        profilePath = await app.evaluate(({ app }) => app.getPath('userData'))

        // At this point, the app is launched but hung - no UI appears yet
        // Tests can now call electronApp.evaluate to invoke TestStartup functions

        await use(app)
      } finally {
        if (app) {
          await app.close()
          if (profilePath) {
            // Electron has exited; briefly retry any lingering Windows file locks.
            await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
          }
        }
      }
      // Surface fatal main-process errors even when they occur during window teardown.
      if (electronProcess.exitCode) throw new Error(`Electron exited with code ${electronProcess.exitCode}`)
    },

    testSetup: async ({ electronApp }, use, testInfo) => {
      /** Captures renderer failures for this fixture's lifetime. */
      const errorTracker = createRendererErrorTracker(electronApp, testInfo)

      const emitIpcGateEvent = async (
        eventName: 'test-ipc-gate' | 'test-ipc-release',
        channel: string
      ) => {
        await electronApp.evaluate(
          async ({ app }, { eventName: ipcEvent, channel: ipcChannel }) => {
            app.emit(ipcEvent, ipcChannel)
          },
          { eventName, channel }
        )
      }

      let libraryFixturePath = ''
      let fixtureFiles: Record<string, string | null> = {}
      let fixtureTimes: Record<string, string> = {}
      const prepared = new Map<string, LibraryListEntry>()
      const setupUtils: TestSetup = {
        setLibraryFixtures: (records, modifiedAtById = {}) => {
          fixtureFiles = records
          fixtureTimes = modifiedAtById
        },
        selectLibraryFixture: (path) => { libraryFixturePath = path },
        prepareLibraryFixture: async (key = libraryFixturePath) => {
          const existing = prepared.get(key)
          if (existing) return existing
          const source = buildLibraryFixture(fixtureFiles, key, fixtureTimes)
          const path = await electronApp.evaluate(({ app }, source) => new Promise<string>((ready, failed) =>
            app.emit('test-prepare-library', source, ready, failed)), source)
          for (const project of source.projects) {
            const order = await readLibraryState<{ entries: CollectionEntryRef[] }>(electronApp, source.id, 'collection-order', project.id)
            const entries = order?.entries ?? []
            const positioned = new Set(entries.map(({ id }) => id))
            await seedLibraryState(electronApp, source.id, 'collection-order', project.id, {
              entries: [...entries, ...project.collectionEntries.filter(({ id }) => !positioned.has(id))]
            })
          }
          const entry = { id: source.id, name: source.name, path }
          prepared.set(key, entry)
          return entry
        },
        getRendererErrors: errorTracker.getRendererErrors,
        removeRendererErrorsContaining: errorTracker.removeRendererErrorsContaining,
        setupFilesystem: async (filesystem) => {
          const requestId = createTestRequestId('fs')

          const result = await electronApp.evaluate(
            async ({ app }, { filesystem, requestId }) => {
              return await new Promise<{ success: boolean; error?: string }>((resolve) => {
                const channel = `test-setup-filesystem-ready:${requestId}`
                const timeout = setTimeout(() => {
                  resolve({ success: false, error: 'Filesystem setup timed out' })
                }, 5000)

                ;(app as EventEmitter).once(channel, (payload: { success: boolean; error?: string } | undefined) => {
                  clearTimeout(timeout)
                  resolve(payload ?? { success: true })
                })

                app.emit('test-setup-filesystem', { filesystem, requestId })
              })
            },
            { filesystem, requestId }
          )

          if (!result?.success) {
            throw new Error(`Filesystem setup failed: ${result?.error ?? 'unknown error'}`)
          }
        },

        setupFileDialog: async (results: string[]) => {
          await electronApp.evaluate(async ({ app }, results) => {
            app.emit('test-setup-file-dialog', results)
          }, results)
        },

        pauseIpcChannel: async (channel: string) => {
          await emitIpcGateEvent('test-ipc-gate', channel)
        },

        resumeIpcChannel: async (channel: string) => {
          await emitIpcGateEvent('test-ipc-release', channel)
        },

        completeStartup: async () => {
          const requestId = createTestRequestId('startup')

          const result = await electronApp.evaluate(
            async ({ app }, { requestId }) => {
              return await new Promise<{ success: boolean; error?: string }>((resolve) => {
                const channel = `test-complete-startup-ready:${requestId}`
                const timeout = setTimeout(() => {
                  resolve({ success: false, error: 'Startup completion timed out' })
                }, 10000)

                ;(app as EventEmitter).once(channel, (payload: { success: boolean; error?: string } | undefined) => {
                  clearTimeout(timeout)
                  resolve(payload ?? { success: true })
                })

                app.emit('test-complete-startup', { requestId })
              })
            },
            { requestId }
          )

          if (!result?.success) {
            throw new Error(`Startup completion failed: ${result?.error ?? 'unknown error'}`)
          }
        },

        setupAndStart: async (options: TestSetupOptions = {}): Promise<StartedTest> => {
          // Side effect: ordinary tests start as returning users; Welcome tests retain real defaults.
          if (!options.firstLaunch) await markWelcomeShown(electronApp)
          // Handle library setup if provided
          if (options.library && options.library.scenario !== 'none') {
            const libraryPath =
              options.library.path ||
              getLibraryPath(options.library.scenario)

            setupUtils.setLibraryFixtures(setupLibraryScenario(libraryPath, options.library.scenario), options.library.modifiedAtById)
            setupUtils.selectLibraryFixture(libraryPath)
          }

          await setupUtils.completeStartup()

          // Get the main window
          const mainWindow = await electronApp.firstWindow()
          errorTracker.trackPageForRendererErrors(mainWindow)
          await mainWindow.waitForLoadState('domcontentloaded')
          await mainWindow.waitForSelector('[data-testid="nav-button-home"]', { state: 'visible' })
          await mainWindow.waitForSelector('[data-testid="startup-loading-overlay"]', {
            state: 'detached'
          })
          await mainWindow.waitForSelector('[data-testid="nav-button-home"]', { state: 'visible' })

          // Create bound test helpers
          const testHelpers = createPageHelpers(mainWindow, setupUtils)

          // Automatically set up library if requested
          let librarySetupResult: StartedTest['librarySetupResult'] = undefined
          if (
            options.library &&
            options.library.scenario !== 'none' &&
            options.library.autoSetup !== false
          ) {
            librarySetupResult =
              options.library.scenario === 'empty'
                ? await testHelpers.createLibraryViaUI()
                : await testHelpers.setupLibraryViaUI()
          }

          // Return window, helpers, and library setup result
          return { mainWindow, testHelpers, librarySetupResult }
        }
      }

      try {
        await use(setupUtils)
      } finally {
        errorTracker.dispose()
      }
    }
  })

  return {
    test: playwrightTest,
    describe: playwrightTest.describe,
    expect: baseTest.expect
  }
}
