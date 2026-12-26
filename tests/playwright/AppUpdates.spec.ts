import type { Locator } from '@playwright/test'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { controlUpdater } from '../helpers/AppUpdateHelpers'
import { createLibraryWithCollections } from '../fixtures/LibraryFixtures'
import { markWelcomeShown, readLibraryState, readTabSession, runSqlStatement, seedLibraryState, seedUserPersistence, readSystemSettings } from '../helpers/UserPersistenceHelpers'
import { nativeWindowState, openWindow } from '../helpers/WindowHelpers'
import { focusMonacoEditor, getMonacoEditorText, waitForMonacoEditor } from '../helpers/MonacoHelpers'
import { readRecord } from '../helpers/LibraryDatabaseHelpers'
import { DEFAULT_SYSTEM_SETTINGS } from '@shared/domain/settings/SystemSettings'
import { setAutomaticUpdates, setUpdateChannel } from '../helpers/SettingsHelpers'

/** Production updater UI and service run with controlled release/download/install boundaries. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** The refresh icon spins only while the button's own check, download, or restart is running. */
const expectRefreshIconSpinning = async (action: Locator, spinning: boolean): Promise<void> => {
  await expect(action.locator('.cthulhuUiButtonIcon')).toHaveCSS('animation-name', spinning ? 'spin' : 'none')
}

// Release window guards after assertions so a failed test cannot strand a controlled download.
test.afterEach(async ({ electronApp }) => {
  await electronApp.evaluate(({ app, BrowserWindow }) => {
    // Remove an unused test-only exit blocker if the close test failed before reaching will-quit.
    if ((app as any).updateTestQuitBlocker) app.removeListener('will-quit', (app as any).updateTestQuitBlocker)
    app.removeAllListeners('before-quit')
    for (const window of BrowserWindow.getAllWindows()) window.removeAllListeners('close')
  })
})

describe('App updates', () => {
  test('defaults automatic updates to enabled, persists disabling, and resumes on the next tick after Reset', async ({ electronApp, testSetup }) => {
    /** Settings and updater run through the ordinary startup sequence. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.navigateToSettingsScreen()
    /** About controls reuse the normal settings toggle and row-local Reset action. */
    const toggle = mainWindow.getByTestId('automatic-updates-toggle')
    /** Reset reflects whether the preference differs from the enabled default. */
    const reset = mainWindow.getByTestId('about-automatic-updates-row').getByRole('button', { name: 'Reset', exact: true })
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(reset).toBeDisabled()
    expect((await controlUpdater(electronApp, { type: 'stats' })).checks).toBe(1)
    await setAutomaticUpdates(mainWindow, testHelpers, false)
    expect((await readSystemSettings(electronApp)).automaticUpdates).toBe(false)
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
    await testHelpers.navigateToSettingsScreen()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(reset).toBeEnabled()
    await reset.click()
    await expect(reset).toBeDisabled()
    await expect.poll(async () => (await readSystemSettings(electronApp)).automaticUpdates).toBe(true)
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    expect((await controlUpdater(electronApp, { type: 'stats' })).checks).toBe(2)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
  })

  // A saved opt-out must suppress startup discovery without disabling any explicit action.
  test('skips startup and periodic checks when disabled but permits manual check, download, and restart', async ({ electronApp, testSetup }) => {
    /** Persisted opt-out is present before main loads its settings singleton. */
    await seedLibraryState(electronApp, null, 'system-settings', null, { ...DEFAULT_SYSTEM_SETTINGS, automaticUpdates: false })
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    /** Manual actions use the production popup and updater bridge. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.navigateToSettingsScreen()
    await expect(mainWindow.getByTestId('automatic-updates-toggle')).toHaveAttribute('aria-pressed', 'false')
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 0, downloads: 0 })
    await mainWindow.getByTestId('app-updates-button').click()
    /** One primary action progresses through checking, downloading, and explicit installation. */
    const action = mainWindow.getByTestId('update-action')
    await expect(action).toHaveText('Check for Updates')
    await action.click()
    await expect(action).toHaveText('Download Update')
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await action.click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(action).toHaveText('Update & Restart')
    await action.click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(1)
  })

  // A check already in flight must reread the preference before starting an automatic download.
  test('does not download when automatic updates are disabled during a check', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: true, latestVersion: '1.1.0' } })
    /** Hold startup discovery while the user turns automatic updates off. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await setAutomaticUpdates(mainWindow, testHelpers, false)
    await controlUpdater(electronApp, { type: 'complete-check' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('available')
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Download Update')
  })

  // Disabling future discovery must preserve a transfer that has already started.
  test('lets an active automatic download finish and remain installable after disabling', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    /** Startup begins a controlled automatic download before changing the setting. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await setAutomaticUpdates(mainWindow, testHelpers, false)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 1, cancellations: 0, installs: 0 })
    await expect(mainWindow.getByTestId('update-action')).toBeEnabled()
    await mainWindow.getByTestId('update-action').click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installedVersion).toBe('1.1.0')
  })

  test('checks at startup, keeps progress visible, and supports manual checks and the release link', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: true } })
    /** Startup runs independently of the deliberately pending release check. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await mainWindow.getByTestId('app-updates-button').click()
    /** Nonmodal popup hangs below the title bar from its updates button. */
    const popup = mainWindow.getByTestId('app-updates-popup')
    await expect(popup).toHaveAttribute('aria-modal', 'false')
    await expect(mainWindow.getByTestId('app-updates-button')).toHaveAttribute('aria-expanded', 'true')
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(popup).toHaveCount(0)
    await expect(mainWindow.getByTestId('app-updates-button')).toHaveAttribute('aria-expanded', 'false')
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(popup).toBeVisible()
    await expect(popup.getByTestId('update-action')).toBeDisabled()
    await expectRefreshIconSpinning(popup.getByTestId('update-action'), true)
    await expect(popup).toContainText('Checking for updates')
    await expect(popup.getByRole('progressbar')).toBeVisible()
    await expect.poll(() => popup.evaluate((element) => {
      /** Primary action fills the popup body's available width. */
      const action = element.querySelector('[data-testid="update-action"]')!.getBoundingClientRect()
      /** Release link must align with both edges of the full-width primary action. */
      const releases = element.querySelector('[data-testid="update-releases-link"]')!.getBoundingClientRect()
      return Math.abs(releases.left - action.left) <= 1 && Math.abs(releases.right - action.right) <= 1
    })).toBe(true)
    await expect.poll(() => popup.locator('.cthulhuUiPopupSurface').evaluate((element) => {
      /** Popup surface border box. */
      const bounds = element.getBoundingClientRect()
      /** Full-height title bar button the popup hangs 4px below, sharing its right edge. */
      const button = document.querySelector('[data-testid="app-updates-button"]')!.getBoundingClientRect()
      return Math.abs(bounds.top - button.bottom - 4) <= 1 && Math.abs(bounds.right - button.right) <= 1
    })).toBe(true)
    await controlUpdater(electronApp, { type: 'complete-check' })
    await expect(popup).toContainText('No updates available')
    await expect(popup.getByTestId('update-current-version')).toHaveText('1.0.0')
    await expect(popup.getByTestId('update-latest-version')).toHaveText('1.0.0')
    await expect(popup.getByTestId('update-current-date')).toHaveText('Sep 14, 2026')
    await expect(popup.getByTestId('update-latest-card')).toHaveAttribute('data-available', 'false')
    await popup.getByTestId('update-action').click()
    await expect(popup.getByTestId('update-action')).toBeDisabled()
    await expectRefreshIconSpinning(popup.getByTestId('update-action'), true)
    expect((await controlUpdater(electronApp, { type: 'stats' })).checks).toBe(2)
    await controlUpdater(electronApp, { type: 'complete-check' })
    await expect(popup.getByTestId('update-action')).toBeEnabled()
    await expectRefreshIconSpinning(popup.getByTestId('update-action'), false)
    // Presses inside the surface keep it open; a press anywhere else dismisses it.
    await popup.getByTestId('update-current-version').click()
    await expect(popup).toBeVisible()
    await mainWindow.mouse.click(5, 5)
    await expect(popup).toHaveCount(0)
    await expect(mainWindow.getByTestId('app-updates-button')).toHaveAttribute('aria-expanded', 'false')
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(popup).toBeVisible()
    await electronApp.evaluate(({ app, shell }) => {
      /** Capture the OS handoff without launching a real browser. */
      shell.openExternal = async (url) => { (app as any).updateReleaseUrl = url }
    })
    await popup.getByTestId('update-releases-link').click()
    await expect.poll(() => electronApp.evaluate(({ app }) => (app as any).updateReleaseUrl)).toBe('https://github.com/coxthulhu/Cthulhu-Prompt/releases')
    await popup.getByRole('button', { name: 'Close updates' }).click()
    await expect(popup).toHaveCount(0)
  })

  // Manual discovery must wait for the separate download action before starting a transfer.
  test('waits for Download Update after a manual check finds a newer release', async ({ electronApp, testSetup }) => {
    /** Start with the current release so automatic startup discovery finishes without a download. */
    const { mainWindow } = await testSetup.setupAndStart()
    await mainWindow.getByTestId('app-updates-button').click()
    /** Existing popup action changes from checking to explicit downloading. */
    const action = mainWindow.getByTestId('update-action')
    await expect(action).toHaveText('Check for Updates')
    await expect(action).toBeEnabled()
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await action.click()
    await expect(action).toHaveText('Download Update')
    await expect(action).toBeEnabled()
    expect((await controlUpdater(electronApp, { type: 'stats' })).checks).toBe(2)
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(0)
    await action.click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await expect(action).toBeDisabled()
    await expectRefreshIconSpinning(action, true)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(action).toHaveText('Update & Restart')
    await expectRefreshIconSpinning(action, false)
    expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
  })

  test('waits for startup restoration and Welcome dismissal before automatically opening', async ({ electronApp, testSetup }) => {
    /** Restoring a seeded library gives startup a real asynchronous loading gate. */
    const libraryPath = '/libraries/update-startup'
    testSetup.setLibraryFixtures(createLibraryWithCollections(libraryPath, []))
    await seedUserPersistence(electronApp, { lastLibraryPath: (await testSetup.prepareLibraryFixture(libraryPath)).path })
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await testSetup.pauseIpcChannel('load-library-by-path')
    await testSetup.completeStartup()
    /** Access the window before the shared setup helper waits for the overlay to disappear. */
    const mainWindow = await electronApp.firstWindow()
    await mainWindow.waitForSelector('[data-testid="nav-button-home"]', { state: 'visible' })
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toBeVisible()
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('downloading')
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('ready')
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await testSetup.resumeIpcChannel('load-library-by-path')
    /** The first-launch introduction takes over after restoration. */
    const welcome = mainWindow.getByRole('dialog', { name: 'Welcome to Cthulhu Prompt', exact: true })
    await expect(welcome).toBeVisible()
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await welcome.getByRole('button', { name: 'Open New Tab' }).click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('app-updates-popup')).toBeVisible()
    await expect(mainWindow.getByTestId('update-latest-card')).toHaveAttribute('data-available', 'true')
    await expect(mainWindow.getByTestId('update-available-dot')).toBeVisible()
  })

  test('waits until the returning-user startup overlay is removed', async ({ electronApp, testSetup }) => {
    /** A returning user has no Welcome dialog to mask overlay gating. */
    const libraryPath = '/libraries/update-overlay'
    testSetup.setLibraryFixtures(createLibraryWithCollections(libraryPath, []))
    await seedUserPersistence(electronApp, { lastLibraryPath: (await testSetup.prepareLibraryFixture(libraryPath)).path })
    await markWelcomeShown(electronApp)
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await testSetup.pauseIpcChannel('load-library-by-path')
    await testSetup.completeStartup()
    const mainWindow = await electronApp.firstWindow()
    await mainWindow.waitForSelector('[data-testid="nav-button-home"]', { state: 'visible' })
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toBeVisible()
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('downloading')
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('ready')
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    // Observe every DOM change instead of sampling, so even a brief overlap is caught.
    await mainWindow.evaluate(() => {
      /** Any overlap is retained even if it disappears before the final assertion. */
      ;(window as any).updateOverlayOverlap = false
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="startup-loading-overlay"]') &&
          document.querySelector('[data-testid="app-updates-popup"]')) {
          ;(window as any).updateOverlayOverlap = true
        }
      }).observe(document.body, { subtree: true, childList: true })
    })
    await testSetup.resumeIpcChannel('load-library-by-path')
    await expect(mainWindow.getByTestId('app-updates-popup')).toBeVisible()
    expect(await mainWindow.evaluate(() => (window as any).updateOverlayOverlap)).toBe(false)
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
  })

  for (const dismissal of ['close button', 'Escape', 'updates button', 'outside click'] as const) {
    test(`keeps 15-minute checks after notification dismissal with ${dismissal} without reopening`, async ({ electronApp, testSetup }) => {
      await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: true, latestVersion: '1.1.0' } })
      /** The manually opened variant first closes during checking, which must not mute notifications. */
      const { mainWindow } = await testSetup.setupAndStart()
      if (dismissal === 'Escape') {
        await mainWindow.getByTestId('app-updates-button').click()
        await mainWindow.getByRole('button', { name: 'Close updates' }).click()
        expect((await mainWindow.evaluate(() => window.appUpdates.getState())).notificationDismissed).toBe(false)
        await mainWindow.getByTestId('app-updates-button').click()
      }
      await controlUpdater(electronApp, { type: 'complete-check' })
      await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
      await controlUpdater(electronApp, { type: 'complete-download' })
      /** Both entry paths now display a downloaded update. */
      const popup = mainWindow.getByTestId('app-updates-popup')
      await expect(popup).toContainText('Update ready')
      if (dismissal === 'Escape') {
        await popup.getByRole('button', { name: 'Close updates' }).focus()
        await mainWindow.keyboard.press('Escape')
      } else if (dismissal === 'updates button') {
        await mainWindow.getByTestId('app-updates-button').click()
      } else if (dismissal === 'outside click') {
        await mainWindow.mouse.click(5, 5)
      } else {
        await popup.getByRole('button', { name: 'Close updates' }).click()
      }
      await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.notificationDismissed))).toBe(true)
      await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: false, latestVersion: '1.2.0' } })
      expect((await controlUpdater(electronApp, { type: 'interval' })).intervalMs).toBe(900000)
      await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.latestVersion))).toBe('1.2.0')
      await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(2)
      await controlUpdater(electronApp, { type: 'complete-download' })
      await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('ready')
      await expect(popup).toHaveCount(0)
      await mainWindow.reload()
      await expect(mainWindow.getByTestId('nav-button-home')).toBeVisible()
      await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
      await expect(popup).toHaveCount(0)
      await mainWindow.getByTestId('app-updates-button').click()
      await expect(popup.getByTestId('update-latest-version')).toHaveText('1.2.0')
    })
  }

  test('automatically opens for a periodic update after no update was available', async ({ electronApp, testSetup }) => {
    /** Startup finds the running version and leaves the popup closed. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('No updates available')
    await mainWindow.getByRole('button', { name: 'Close updates' }).click()
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('app-updates-popup')).toBeVisible()
  })

  for (const mode of ['portable', 'development'] as const) {
    test(`${mode} shows releases but never downloads or installs`, async ({ electronApp, testSetup }) => {
      await controlUpdater(electronApp, { type: 'configure', config: { mode, latestVersion: '1.1.0', dateError: true, latestDate: null } })
      /** Both restricted distribution modes use the same production state machine. */
      const { mainWindow } = await testSetup.setupAndStart()
      if (mode === 'development') {
        await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
        await mainWindow.getByTestId('app-updates-button').click()
      }
      /** Portable updates notify automatically but require a manual release download. */
      const popup = mainWindow.getByTestId('app-updates-popup')
      await expect(popup).toBeVisible()
      await expect(popup.getByTestId('update-current-version')).toHaveText(mode === 'development' ? 'DEV BUILD' : '1.0.0')
      await expect(popup.getByTestId('update-latest-version')).toHaveText('1.1.0')
      await expect(popup.getByTestId('update-current-date')).toHaveText('—')
      await expect(popup.getByTestId('update-latest-date')).toHaveText('—')
      await expect(popup.getByTestId('update-action')).toHaveText('Download Update')
      await expect(popup.getByTestId('update-action')).toBeDisabled()
      await expectRefreshIconSpinning(popup.getByTestId('update-action'), false)
      if (mode === 'portable') await expect(popup).toContainText('Portable copies cannot auto-update.')
      await mainWindow.evaluate(() => window.appUpdates.download())
      expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(0)
    })
  }

  test('shows a lower public version without offering a downgrade and ignores prereleases', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { currentVersion: '2.0.0', latestVersion: '1.9.0' } })
    /** An unpublished running build may be newer than the latest public release. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(mainWindow.getByTestId('update-current-version')).toHaveText('2.0.0')
    await expect(mainWindow.getByTestId('update-latest-version')).toHaveText('1.9.0')
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Check for Updates')
    await expect(mainWindow.getByTestId('update-latest-card')).toHaveAttribute('data-available', 'false')
    await mainWindow.evaluate(() => window.appUpdates.download())
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(0)
    await controlUpdater(electronApp, { type: 'configure', config: { prereleaseVersion: '3.0.0' } })
    await mainWindow.getByTestId('update-action').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('No updates available')
    await mainWindow.evaluate(() => window.appUpdates.download())
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(0)
  })

  // Prereleases stay hidden until the user opts in; the committed channel applies to the next check.
  test('ignores a newer prerelease on the default Stable channel and downloads it after choosing Prerelease', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { prereleaseVersion: '1.1.0' } })
    /** Startup checks the default channel, where 1.0.0 is the newest stable release. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.navigateToSettingsScreen()
    await expect(mainWindow.getByTestId('update-channel-selector')).toHaveText('Stable')
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await setUpdateChannel(mainWindow, testHelpers, 'prerelease')
    expect((await readSystemSettings(electronApp)).updateChannel).toBe('prerelease')
    expect(await controlUpdater(electronApp, { type: 'stats' })).toMatchObject({ checks: 1, downloads: 0 })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloadedVersions).toEqual(['1.1.0'])
    await controlUpdater(electronApp, { type: 'complete-download' })
    /** A newer stable release listed after the prerelease must still win on the prerelease channel. */
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.2.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloadedVersions).toEqual(['1.1.0', '1.2.0'])
  })

  test('does not notify on a failed startup check and allows retry', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { checkError: true } })
    /** Failed discovery does not interrupt startup. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('Unable to check for updates')
    await expect(mainWindow.getByTestId('update-action')).toBeEnabled()
    await controlUpdater(electronApp, { type: 'configure', config: { checkError: false } })
    await mainWindow.getByTestId('update-action').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('No updates available')
  })

  test('downloads at startup without blocking, reopens on completion, and restarts only on request', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0', installError: true } })
    /** Startup downloads without interrupting the library. */
    const { mainWindow } = await testSetup.setupAndStart()
    /** The same surface shows background progress and the final restart action. */
    const popup = mainWindow.getByTestId('app-updates-popup')
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await expect(popup).toHaveCount(0)
    await expect(mainWindow.getByTestId('update-available-dot')).toBeVisible()
    await mainWindow.getByTestId('app-updates-button').click()
    try {
      await expect(popup).toHaveAttribute('aria-modal', 'false')
      await expect(popup.getByRole('button', { name: 'Close updates' })).toBeEnabled()
      await expect(popup.getByTestId('update-action')).toBeDisabled()
      await controlUpdater(electronApp, { type: 'progress', progress: { percent: 42, transferred: 42 * 1048576, total: 100 * 1048576 } })
      await expect(popup.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
      await expect(popup).toContainText('42.0 MB of 100.0 MB')
      await mainWindow.getByTestId('nav-button-settings').click()
      await expect(mainWindow.getByTestId('settings-screen')).toBeVisible()
      // The press that opens Settings also dismisses the popup; the download keeps running.
      await expect(popup).toHaveCount(0)
      await mainWindow.getByTestId('app-updates-button').click()
      await expect(popup).toContainText('42.0 MB of 100.0 MB')
      await popup.getByRole('button', { name: 'Close updates' }).focus()
      await mainWindow.keyboard.press('Escape')
      await expect(popup).toHaveCount(0)
      expect((await mainWindow.evaluate(() => window.appUpdates.getState())).notificationDismissed).toBe(false)
      await controlUpdater(electronApp, { type: 'interval' })
      await mainWindow.evaluate(() => window.appUpdates.check())
      expect((await controlUpdater(electronApp, { type: 'stats' })).checks).toBe(1)
      await controlUpdater(electronApp, { type: 'complete-download' })
      await expect(popup).toContainText('Update ready')
      await expect(popup.getByTestId('update-action')).toHaveText('Update & Restart')
      await expect(popup.getByTestId('update-action')).toBeEnabled()
      // Exceed the old automatic restart delay to prove completion alone never installs.
      await mainWindow.waitForTimeout(1100)
      expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
      await popup.getByTestId('update-action').click()
      await expect(popup).toContainText('Restarting to install')
      await expect(popup).toHaveAttribute('aria-modal', 'true')
      await expect(popup.getByRole('button', { name: 'Close updates' })).toBeDisabled()
      await expect(popup.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
      await expect(popup).toContainText('Update failed')
      await expect(popup).toHaveAttribute('aria-modal', 'false')
      await expect(popup.getByTestId('update-action')).toBeEnabled()
      expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
      expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(1)
    } finally {
      await controlUpdater(electronApp, { type: 'fail-download' })
    }
  })

  test('does not retry failed downloads on checks or reload, but allows manual retry and a newer release', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    /** A real startup check begins the first automatic attempt. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'fail-download' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('update-error')
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('update-error')
    await mainWindow.reload()
    await mainWindow.getByTestId('app-updates-button').click()
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Download Update')
    await mainWindow.evaluate(() => window.appUpdates.check())
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('Update failed')
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await mainWindow.getByTestId('update-action').click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(2)
    await controlUpdater(electronApp, { type: 'fail-download' })
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('Update failed')
    await mainWindow.getByRole('button', { name: 'Close updates' }).click()
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.2.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(3)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-latest-version')).toHaveText('1.2.0')
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
  })

  test('keeps a downloaded update across checks and replaces it with a newer installer', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    /** Leave the completion notification open while later releases are discovered. */
    const { mainWindow } = await testSetup.setupAndStart()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('ready')
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'configure', config: { checkError: true } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(() => mainWindow.evaluate(() => window.appUpdates.getState().then((state) => state.status))).toBe('ready')
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.2.0', checkError: false } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(2)
    await expect(mainWindow.getByTestId('update-latest-version')).toHaveText('1.2.0')
    await expect(mainWindow.getByTestId('update-action')).toBeDisabled()
    await mainWindow.evaluate(() => window.appUpdates.install())
    expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
    await mainWindow.getByTestId('update-action').click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installedVersion).toBe('1.2.0')
    expect((await controlUpdater(electronApp, { type: 'stats' })).downloadedVersions).toEqual(['1.1.0', '1.2.0'])
  })

  test('flushes peer edits and closes all windows during a download without installing', async ({ electronApp, testSetup }) => {
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    /** Pending editor writes exercise the ordinary close-time save guard during a download. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    /** Only the extra window has a pending edit when main requests shutdown. */
    const peer = await openWindow(electronApp, mainWindow)
    /** The saved membership must still exist under the same window ID after quitting. */
    const peerId = await peer.evaluate(() => window.runtimeConfig.windowId)
    await peer.getByTestId(/^new-tab-collection-/).filter({ hasText: 'Development Tools' }).click()
    /** Existing prompt keeps this test on the production autosave path. */
    const editor = '[data-testid="prompt-editor-dev-1"]'
    await waitForMonacoEditor(peer, editor)
    await testSetup.pauseIpcChannel('update-prompt')
    try {
      await focusMonacoEditor(peer, editor)
      await peer.keyboard.insertText('[download-close-save]')
      await expect.poll(() => getMonacoEditorText(peer, editor)).toContain('[download-close-save]')
      await electronApp.evaluate(({ app }) => {
        /** Keeps the test transport alive after real window closing and production exit cancellation. */
        const preventTestExit = (event: { preventDefault: () => void }): void => event.preventDefault()
        ;(app as any).updateTestQuitBlocker = preventTestExit
        app.once('will-quit', preventTestExit)
      })
      await mainWindow.evaluate(() => window.windowControls.close())
      /** The pending edit holds the window open until this state can be committed. */
      const expectedWindow = await nativeWindowState(electronApp, mainWindow)
      /** The peer must save its geometry before release too. */
      const expectedPeer = await nativeWindowState(electronApp, peer)
      expect(mainWindow.isClosed()).toBe(false)
      expect((await controlUpdater(electronApp, { type: 'stats' })).cancellations).toBe(0)
      /** Observe the real window close after its pending save is released. */
      const closed = Promise.all([mainWindow.waitForEvent('close'), peer.waitForEvent('close')])
      await testSetup.resumeIpcChannel('update-prompt')
      await closed
      expect(await readLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID)).toEqual(expectedWindow)
      expect(await readLibraryState(electronApp, null, 'window', peerId)).toEqual(expectedPeer)
      expect(await readLibraryState(electronApp, (await testSetup.prepareLibraryFixture()).id, 'window-tabs', peerId))
        .toMatchObject({ tabIds: [expect.any(String)] })
      await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).cancellations).toBe(1)
      expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
      expect(await readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).toContain('[download-close-save]')
    } finally {
      await testSetup.resumeIpcChannel('update-prompt')
    }
  })

  test('flushes pending edits, shows 100 percent for a second, and blocks closing until installer handoff', async ({ electronApp, testSetup }) => {
    /** Start without an update so the fixture can open its library and editor normally. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    /** Extra windows save during installation without displaying another updater popup. */
    const peer = await openWindow(electronApp, mainWindow)
    /** Stable geometry owner for this extra window. */
    const peerId = await peer.evaluate(() => window.runtimeConfig.windowId)
    await testHelpers.navigateToPromptCollections('Development')
    /** The existing sample editor has real pending autosaves to flush during restart. */
    const editor = '[data-testid="prompt-editor-dev-1"]'
    await waitForMonacoEditor(mainWindow, editor)
    await testSetup.pauseIpcChannel('update-prompt')
    await focusMonacoEditor(mainWindow, editor)
    await mainWindow.keyboard.insertText('[update-save]')
    await expect.poll(() => getMonacoEditorText(mainWindow, editor)).toContain('[update-save]')
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    /** Update popup appears above the still-mounted editor. */
    const popup = mainWindow.getByTestId('app-updates-popup')
    try {
      await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
      await controlUpdater(electronApp, { type: 'complete-download' })
      await expect(popup).toContainText('Update ready')
      await expect(peer.getByTestId('app-updates-popup')).toHaveCount(0)
      await peer.getByTestId('new-tab-search-input').fill('before restart')
      await popup.getByTestId('update-action').click()
      await expect(popup).toContainText('Restarting to install')
      await expectRefreshIconSpinning(popup.getByTestId('update-action'), true)
      await expect(popup.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
      await electronApp.evaluate(({ BrowserWindow, app }) => {
        for (const window of BrowserWindow.getAllWindows()) window.close()
        app.quit()
      })
      await expect(popup).toBeVisible()
      /** The peer must flush independently while the main renderer is still blocked. */
      const library = await testSetup.prepareLibraryFixture()
      await expect.poll(async () => (await readTabSession(electronApp, library.id, peerId)).user?.tabs[0].search)
        .toBe('before restart')
      // Exceed the restart countdown: installation must still be waiting for the held save.
      await mainWindow.waitForTimeout(1100)
      expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
      expect(await readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).not.toContain('[update-save]')
      /** Main-process clock measures the real restart delay, independently of renderer timing. */
      const releasedAt = await electronApp.evaluate(() => Date.now())
      /** The controlled installer leaves the app running, allowing a direct check of its handoff. */
      const expectedWindow = await nativeWindowState(electronApp, mainWindow)
      /** No peer geometry can be discarded by a restart. */
      const expectedPeer = await nativeWindowState(electronApp, peer)
      await testSetup.resumeIpcChannel('update-prompt')
      await expect.poll(() => readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).toContain('[update-save]')
      await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(1)
      expect(await readLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID)).toEqual(expectedWindow)
      expect(await readLibraryState(electronApp, null, 'window', peerId)).toEqual(expectedPeer)
      expect((await controlUpdater(electronApp, { type: 'stats' })).installedAt! - releasedAt).toBeGreaterThanOrEqual(1000)
    } finally {
      await testSetup.resumeIpcChannel('update-prompt')
      await controlUpdater(electronApp, { type: 'fail-download' })
    }
  })

  test('keeps the window and downloaded installer available when saving native geometry fails', async ({ electronApp, testSetup }) => {
    const { mainWindow } = await testSetup.setupAndStart()
    /** Reject only the native save, leaving updates and renderer autosaves enabled. */
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER reject_window_save BEFORE INSERT ON library_state
      WHEN NEW.state_type = 'window' BEGIN SELECT RAISE(ABORT, 'Window save failed'); END`)
    /** The native close coordinator logs the rejected transaction after the renderer acknowledges its saves. */
    const failed = electronApp.waitForEvent('console', (message) => message.text().includes('Window save failed'))
    await mainWindow.evaluate(() => window.windowControls.close())
    await failed
    expect(mainWindow.isClosed()).toBe(false)
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await mainWindow.getByTestId('update-action').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('Update failed')
    expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
    await runSqlStatement(electronApp, 'DROP TRIGGER reject_window_save')
    testSetup.removeRendererErrorsContaining('Window save failed')
    // Rechecking the already-downloaded version makes it available for another install attempt.
    await mainWindow.evaluate(() => window.appUpdates.check())
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
    await mainWindow.getByTestId('update-action').click()
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(1)
  })

  test('continues restarting after a pending prompt save fails', async ({ electronApp, testSetup }) => {
    /** Real editor and mutation machinery provide a failing pending save. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })
    await testHelpers.navigateToPromptCollections('Development')
    /** Hold the real IPC save boundary, then return a controlled persistence failure. */
    await electronApp.evaluate(({ app, ipcMain }) => {
      ipcMain.removeHandler('update-prompt')
      ipcMain.handle('update-prompt', () => new Promise((resolve) => {
        ;(app as any).failUpdateSave = () => resolve({ success: false, error: 'Controlled update save failure' })
      }))
    })
    /** Existing sample prompt receives an edit that cannot reach disk. */
    const editor = '[data-testid="prompt-editor-dev-1"]'
    await waitForMonacoEditor(mainWindow, editor)
    await focusMonacoEditor(mainWindow, editor)
    await mainWindow.keyboard.insertText('[update-save-failure]')
    await controlUpdater(electronApp, { type: 'configure', config: { latestVersion: '1.1.0' } })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).downloads).toBe(1)
    await controlUpdater(electronApp, { type: 'complete-download' })
    await expect(mainWindow.getByTestId('update-action')).toHaveText('Update & Restart')
    await mainWindow.getByTestId('update-action').click()
    await expect(mainWindow.getByTestId('app-updates-popup')).toContainText('Restarting to install')
    await expect.poll(() => electronApp.evaluate(({ app }) => !!(app as any).failUpdateSave)).toBe(true)
    // Prove save completion is awaited before the one-second installation countdown.
    await mainWindow.waitForTimeout(1100)
    expect((await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(0)
    await electronApp.evaluate(({ app }) => (app as any).failUpdateSave())
    await expect.poll(async () => (await controlUpdater(electronApp, { type: 'stats' })).installs).toBe(1)
    expect(await readRecord(electronApp, 'prompt', 'dev-1').then((prompt) => prompt?.promptText)).not.toContain('[update-save-failure]')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    testSetup.removeRendererErrorsContaining('Controlled update save failure')
  })
})
