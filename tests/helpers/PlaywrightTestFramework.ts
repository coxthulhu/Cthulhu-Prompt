import type { EventEmitter } from 'node:events'
import { rm } from 'node:fs/promises'
import { test as baseTest } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { createPageHelpers, type PageHelpers } from './PageHelpers'
import { createRendererErrorTracker } from './RendererErrors'
import { createTestRequestId } from './TestRequestId'
import { buildWorkspaceFixture } from '../fixtures/WorkspaceDatabaseFixture'
import type { WorkspaceListEntry } from '@shared/domain/workspace/Workspace'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import { readWorkspaceState, seedWorkspaceState, runSqlStatement } from './UserPersistenceHelpers'
import {
  setupWorkspaceScenario,
  type WorkspaceScenario,
  getWorkspacePath
} from '../fixtures/WorkspaceFixtures'

/** Per-suite overrides for the shared Electron launch configuration. */
export interface PlaywrightTestOptions {
  launchOptions?: NonNullable<Parameters<typeof electron.launch>[0]>
  /** Replaces the shared Electron arguments, such as the headless display flags, for suites needing a real display. */
  electronArgs?: string[]
}

/** Startup and optional workspace preparation requested by one test. */
export interface TestSetupOptions {
  /** Preserves the SQLite Welcome default when testing the first-launch experience. */
  firstLaunch?: boolean
  workspace?: {
    scenario: WorkspaceScenario | 'none'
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
  workspaceSetupResult: Awaited<ReturnType<PageHelpers['setupWorkspaceViaUI']>> | undefined
}

/** Typed controls available before and after Electron startup. */
export interface TestSetup {
  getRendererErrors: ReturnType<typeof createRendererErrorTracker>['getRendererErrors']
  removeRendererErrorsContaining: (messagePart: string) => void
  setupFilesystem: (filesystem: Record<string, string | null>) => Promise<void>
  setWorkspaceFixtures: (records: Record<string, string | null>, modifiedAtById?: Record<string, string>) => void
  /** Selects the workspace fixture for the Open dialog. */
  selectWorkspaceFixture: (path: string) => void
  /** Creates the fixture database once and returns its catalog entry. */
  prepareWorkspaceFixture: (key?: string) => Promise<WorkspaceListEntry>
  setupFileDialog: (results: string[]) => Promise<void>
  pauseIpcChannel: (channel: string) => Promise<void>
  resumeIpcChannel: (channel: string) => Promise<void>
  completeStartup: () => Promise<void>
  setupAndStart: (options?: TestSetupOptions) => Promise<StartedTest>
}

// Shared Electron arguments keep every Playwright suite on the same supported virtual display.
// The test runner builds into out-test so a running `npm run dev`, which rebuilds into out/, cannot replace it.
const DEFAULT_ELECTRON_LAUNCH_ARGS = [
  './out-test/main/index.js',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--disable-gpu',
  '--headless',
  '--screen-info={1920x1080}'
]

const defaultOptions: Required<PlaywrightTestOptions> = {
  launchOptions: {},
  electronArgs: DEFAULT_ELECTRON_LAUNCH_ARGS
}

/** Creates isolated Electron fixtures with the shared startup and teardown sequence. */
export function createPlaywrightTestSuite(options: PlaywrightTestOptions = {}) {
  const config = { ...defaultOptions, ...options }

  const playwrightTest = baseTest.extend<PlaywrightTestFixtures>({
    electronApp: async ({}, use) => {
      let app: ElectronApplication | null = null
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

      let workspaceFixturePath = ''
      let fixtureFiles: Record<string, string | null> = {}
      let fixtureTimes: Record<string, string> = {}
      const prepared = new Map<string, WorkspaceListEntry>()
      const setupUtils: TestSetup = {
        setWorkspaceFixtures: (records, modifiedAtById = {}) => {
          fixtureFiles = records
          fixtureTimes = modifiedAtById
        },
        selectWorkspaceFixture: (path) => { workspaceFixturePath = path },
        prepareWorkspaceFixture: async (key = workspaceFixturePath) => {
          const existing = prepared.get(key)
          if (existing) return existing
          const source = buildWorkspaceFixture(fixtureFiles, key, fixtureTimes)
          const path = await electronApp.evaluate(({ app }, source) => new Promise<string>((ready) =>
            app.emit('test-prepare-workspace', source, ready)), source)
          for (const project of source.projects) {
            const order = await readWorkspaceState<{ entries: CollectionEntryRef[] }>(electronApp, source.id, 'collection-order', project.id)
            const entries = order?.entries ?? []
            const positioned = new Set(entries.map(({ id }) => id))
            await seedWorkspaceState(electronApp, source.id, 'collection-order', project.id, {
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
          if (!options.firstLaunch) {
            await runSqlStatement(
              electronApp,
              `UPDATE workspace_state SET data_json = json_set(data_json, '$.hasShownWelcome', json('true'))
                WHERE workspace_id IS NULL AND entity_id IS NULL AND state_type = 'application-user'`
            )
          }
          // Handle workspace setup if provided
          if (options.workspace && options.workspace.scenario !== 'none') {
            const workspacePath =
              options.workspace.path ||
              getWorkspacePath(options.workspace.scenario)

            setupUtils.setWorkspaceFixtures(setupWorkspaceScenario(workspacePath, options.workspace.scenario), options.workspace.modifiedAtById)
            setupUtils.selectWorkspaceFixture(workspacePath)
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

          // Automatically set up workspace if requested
          let workspaceSetupResult: StartedTest['workspaceSetupResult'] = undefined
          if (
            options.workspace &&
            options.workspace.scenario !== 'none' &&
            options.workspace.autoSetup !== false
          ) {
            workspaceSetupResult =
              options.workspace.scenario === 'empty'
                ? await testHelpers.createWorkspaceViaUI()
                : await testHelpers.setupWorkspaceViaUI()
          }

          // Return window, helpers, and workspace setup result
          return { mainWindow, testHelpers, workspaceSetupResult }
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
