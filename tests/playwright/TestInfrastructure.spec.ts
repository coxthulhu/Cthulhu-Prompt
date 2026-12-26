import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import type { LoadSystemSettingsResult } from '@shared/domain/settings/SystemSettings'
import { DEFAULT_SYSTEM_SETTINGS, SYSTEM_SETTINGS_ID } from '@shared/domain/settings/SystemSettings'
import type { LoadUserPersistenceResult } from '@shared/domain/user-persistence/UserPersistence'
import { USER_PERSISTENCE_ID } from '@shared/domain/user-persistence/UserPersistence'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { readLibraryState, runSqlQuery, readSystemSettings, seedLibraryState } from '../helpers/UserPersistenceHelpers'
import { checkFileExists } from '../helpers/PromptPersistenceTestHelpers'
import { measureInForeground } from '../performance/PerformanceWindow'
import type { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

const { test, describe, expect } = createPlaywrightTestSuite()

describe('Test Infrastructure', () => {
  test('rejects a brief loss of window focus even when the window ends focused', async ({ electronApp, testSetup }) => {
    const { mainWindow } = await testSetup.setupAndStart()
    const nativeWindow = await electronApp.browserWindow(mainWindow)
    const listenerCount = () => nativeWindow.evaluate((win: BrowserWindow) => win.listenerCount('blur'))
    const initialCount = await listenerCount()

    // Simulate a transient native blur without changing focus on the user's desktop.
    await expect(measureInForeground(electronApp, mainWindow, async () => {
      await nativeWindow.evaluate((win: BrowserWindow) => { win.emit('blur') })
    })).rejects.toThrow('lost desktop focus')
    expect(await nativeWindow.evaluate((win: BrowserWindow) => win.isFocused())).toBe(true)
    expect(await listenerCount()).toBe(initialCount)

    const result = await measureInForeground(electronApp, mainWindow, async () => ['sample'])
    expect(result.transitions).toEqual(['sample'])
    expect(['System managed', 'HighQoS', 'EcoQoS']).toContain(result.rendererPowerPolicy)
    expect(await listenerCount()).toBe(initialCount)
  })

  describe('Temporary Chromium profiles', () => {
    /** Profiles observed by this worker must disappear during test fixture teardown. */
    const profilePaths: string[] = []

    test.afterAll(() => {
      // Test-scoped Electron fixtures finish teardown before this hook runs.
      for (const profilePath of profilePaths) {
        expect(existsSync(profilePath), `Profile remains after Electron shutdown: ${profilePath}`).toBe(false)
      }
    })

    // Exercise cleanup both with Chromium storage in use and before a window is created.
    for (const completeStartup of [false, true]) {
      test(`isolates and removes the profile ${completeStartup ? 'after startup' : 'before startup'}`, async ({
        electronApp,
        testSetup
      }) => {
        if (completeStartup) await testSetup.setupAndStart()
        /** Inspect Electron's configured paths and the actual Chromium session storage location. */
        const profile = await electronApp.evaluate(({ app, session }) => ({
          userData: app.getPath('userData'),
          sessionData: app.getPath('sessionData'),
          storagePath: session.defaultSession.storagePath,
          runId: app.commandLine.getSwitchValue('playwright-run-id'),
          pid: process.pid
        }))
        profilePaths.push(profile.userData)
        expect(profile.runId).toMatch(/^[a-f0-9]{32}$/)
        expect(profile.runId).toBe(process.env.PLAYWRIGHT_RUN_ID)
        expect(profile.userData).toBe(join(tmpdir(), 'CthulhuPromptPlaywright', profile.runId, String(profile.pid)))
        expect(profile.sessionData).toBe(profile.userData)
        expect(profile.storagePath).toBe(profile.userData)
        expect(existsSync(profile.userData)).toBe(true)
      })
    }
  })

  describe('Controlled Startup Framework', () => {
    // Starting without a library or explicit filesystem setup must never select the host disk.
    test('uses an empty in-memory filesystem and initializes the SQLite schema and default settings', async ({
      testSetup,
      electronApp
    }) => {
      /** Running executable exists on disk and must be invisible to the empty test volume. */
      const executablePath = await electronApp.evaluate(({ app }) => app.getPath('exe'))
      expect(await checkFileExists(electronApp, executablePath)).toBe(false)
      expect(await readLibraryState(electronApp, null, 'system-settings', null)).toBeNull()

      const { mainWindow } = await testSetup.setupAndStart()

      expect(await readSystemSettings(electronApp)).toEqual(DEFAULT_SYSTEM_SETTINGS)
      const settings: LoadSystemSettingsResult = await mainWindow.evaluate(() =>
        window.electron.ipcRenderer.invoke('load-system-settings')
      )
      if (!settings.success) throw new Error(settings.error)
      expect(settings.snapshots).toEqual([{
        entityType: 'systemSettings', id: SYSTEM_SETTINGS_ID, revision: 1, data: DEFAULT_SYSTEM_SETTINGS
      }])
      expect(await checkFileExists(electronApp, executablePath)).toBe(false)

      await test.step('Check the schema version and library state columns', async () => {
        /** Only schema metadata and the unified state table remain. */
        const tables = await runSqlQuery(electronApp, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        expect(tables.success).toBe(true)
        expect(tables.rows).toEqual([{ name: 'library_state' }, { name: 'schema_version' }])

        const versionResult = await runSqlQuery(
          electronApp,
          'SELECT version FROM schema_version LIMIT 1'
        )

        expect(versionResult.success).toBe(true)
        expect(versionResult.rows?.[0]).toMatchObject({ version: 4 })

        /** Nullable key columns support application-wide and library-wide state. */
        const columns = await runSqlQuery(electronApp, 'PRAGMA table_info(library_state)')
        expect(columns.rows).toEqual(expect.arrayContaining([
          expect.objectContaining({ name: 'library_id', type: 'TEXT', notnull: 0 }),
          expect.objectContaining({ name: 'entity_id', type: 'TEXT', notnull: 0 }),
          expect.objectContaining({ name: 'state_type', type: 'TEXT', notnull: 1 }),
          expect.objectContaining({ name: 'storage_scope', type: 'TEXT', notnull: 1 }),
          expect.objectContaining({ name: 'data_json', type: 'TEXT', notnull: 1 })
        ]))
      })
    })

    /** Verifies both migrated startup queries expose the shared authoritative snapshot contract. */
    test('returns startup settings and persistence as authoritative snapshots', async ({
      testSetup, electronApp
    }) => {
      // An older profile may have only some fields. Startup fills the defaults in memory.
      const savedSettings = { promptFontSize: 24, automaticUpdates: false }
      await seedLibraryState(electronApp, null, 'system-settings', null, savedSettings)
      /** Running renderer used to invoke the registered startup queries directly. */
      const { mainWindow } = await testSetup.setupAndStart()
      /** Successful raw query responses inspected independently of renderer reconciliation. */
      const [systemSettingsResult, userPersistenceResult] = (await mainWindow.evaluate(
        async () =>
          await Promise.all([
            window.electron.ipcRenderer.invoke('load-system-settings'),
            window.electron.ipcRenderer.invoke('load-user-persistence')
          ])
      )) as [LoadSystemSettingsResult, LoadUserPersistenceResult]

      if (!systemSettingsResult.success) throw new Error(systemSettingsResult.error)
      if (!userPersistenceResult.success) throw new Error(userPersistenceResult.error)

      expect(systemSettingsResult.snapshots).toEqual([
        expect.objectContaining({
          entityType: 'systemSettings',
          id: SYSTEM_SETTINGS_ID,
          revision: 0,
          data: { ...DEFAULT_SYSTEM_SETTINGS, ...savedSettings }
        })
      ])
      expect(await readLibraryState(electronApp, null, 'system-settings', null)).toEqual(savedSettings)
      expect(userPersistenceResult.snapshots).toEqual([
        expect.objectContaining({
          entityType: 'userPersistence',
          id: USER_PERSISTENCE_ID,
          revision: expect.any(Number),
          data: expect.objectContaining({ hasShownWelcome: expect.any(Boolean) })
        }),
        expect.objectContaining({
          entityType: 'windowUiState', id: MAIN_WINDOW_ID, data: expect.objectContaining({ appSidebarWidthPx: 275 })
        })
      ])
    })

    test('waits for fixture setup before opening a window and uses the configured files and folder', async ({
      electronApp,
      testSetup
    }) => {
      expect(electronApp.windows()).toHaveLength(0)
      expect(await electronApp.evaluate(({ app }) => app.isReady())).toBe(true)
      expect(await electronApp.evaluate(() => process.env.DEV_ENVIRONMENT)).toBe('PLAYWRIGHT')

      await testSetup.setupFilesystem({
        '/test/existing-file.txt': 'This file exists',
        '/test/dir/nested.md': '# Test heading'
      })
      await testSetup.setupFileDialog(['/test/dir'])
      expect(await checkFileExists(electronApp, '/test/existing-file.txt')).toBe(true)
      expect(await checkFileExists(electronApp, '/test/nonexistent-file.txt')).toBe(false)
      expect(electronApp.windows()).toHaveLength(0)

      const { mainWindow } = await testSetup.setupAndStart()
      expect(mainWindow.isClosed()).toBe(false)
      expect(await checkFileExists(electronApp, '/test/dir/nested.md')).toBe(true)
      const selection = await mainWindow.evaluate(() =>
        window.electron.ipcRenderer.invoke('select-library-folder')
      )
      expect(selection).toEqual({ dialogCancelled: false, filePaths: ['/test/dir'] })
    })
  })
})
