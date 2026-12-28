import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication } from 'playwright'
import { DEFAULT_SYSTEM_SETTINGS } from '@shared/domain/settings/SystemSettings'
import type { ProviderId } from '@shared/runtime/Providers'
import type { TestProviderConfig, TestProviderLaunch } from '../../src/main/IntegrationTests/TestProviderRequest'
import { controlUpdater } from '../helpers/AppUpdateHelpers'
import { setAutomaticUpdates } from '../helpers/SettingsHelpers'
import { readSystemSettings, seedLibraryState } from '../helpers/UserPersistenceHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

/** Exercise the provider cards in System Settings without an open library. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Configure the vendor responses or inspect all requests since launch. */
const releases = (app: ElectronApplication, changes: Partial<TestProviderConfig> = {}) =>
  app.evaluate(({ app }, changes) => new Promise<string[]>((resolve) => {
    app.emit('test-providers', changes, resolve)
  }), changes)

/** Inspect the exact commands sent to the CLI executor. */
const launches = (app: ElectronApplication) =>
  app.evaluate(({ app }) => new Promise<TestProviderLaunch[]>((resolve) => app.emit('test-provider-launches', resolve)))

/** Run the installed CLI through the launcher's default options and inspect the simulated process. */
const launchInstalled = (app: ElectronApplication, id: ProviderId) =>
  app.evaluate(({ app }, id) => new Promise<TestProviderLaunch>((resolve, reject) => {
    app.emit('test-launch-provider', id, resolve, reject)
  }), id)

/** The test process can independently inspect the isolated Windows installation tree. */
const providerRoot = async (app: ElectronApplication) =>
  join(await app.evaluate(({ app }) => app.getPath('userData')), 'Providers')

describe('LLM Providers', () => {
  test('enables all three providers without installing and keeps login unavailable', async ({ testSetup, electronApp }) => {
    /** Settings must work before the user chooses a library. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The cards share the section heading but have separate controls and dialogs. */
    const section = mainWindow.getByTestId('settings-section-llm-providers')
    await expect(section.getByRole('group')).toHaveCount(3)
    await expect(section.getByRole('button', { name: /Browse|Reset/ })).toHaveCount(0)

    // Match each provider with the agent named in its row and dialog.
    for (const [id, name, cliName] of [
      ['codex', 'Codex', 'Codex CLI'],
      ['claude', 'Claude', 'Claude Code'],
      ['antigravity', 'Antigravity', 'Antigravity CLI']
    ]) {
      /** No CLI is installed in a new profile. */
      const card = section.getByTestId(`llm-provider-${id}`)
      await expect(card).toHaveAccessibleName(name)
      await expect(card.locator('.cthulhuUiTitle')).toHaveText([name, cliName, 'Account', 'Available Models'])
      await expect(card.getByText('Coming soon', { exact: true })).toHaveCount(2)
      await expect(card.getByText('Missing Installation')).toBeVisible()
      /** Toggling availability must never start installation. */
      const toggle = card.getByTestId(`llm-provider-${id}-toggle`)
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(card.getByRole('button', { name: 'Install', exact: true })).toHaveCount(2)
      await expect(card.getByRole('button', { name: 'Log In' })).toBeDisabled()
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(card.getByTestId(`llm-provider-${id}-quick-action`)).toBeDisabled()
      await expect(card.getByRole('button', { name: `Refresh ${name}` })).toBeDisabled()
      /** A real click catches an inert or blocked card body. */
      const advanced = card.getByRole('button', { name: 'Advanced Options' })
      await advanced.click()
      /** Each card opens its own provider's options. */
      const dialog = mainWindow.getByRole('dialog', { name: `${name} Advanced Options` })
      await expect(dialog.getByTestId('dialog-subtitle')).toHaveText(
        `Used when starting ${cliName}, except during installation and update verification.`
      )
      await expect(dialog).toContainText('stored unencrypted')
      await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
      await mainWindow.keyboard.press('Escape')
      await expect(advanced).toBeFocused()
      await toggle.click()
      await expect(card.getByText('Missing Installation')).toBeVisible()
    }
    expect(await releases(electronApp)).toEqual([])
  })

  test('installs each Windows package, persists disabling and uninstalls only that provider', async ({ testSetup, electronApp }) => {
    /** Different saved profiles catch leakage between providers and into verification. */
    const providerLaunchOptions = Object.fromEntries(['codex', 'claude', 'antigravity'].map((id) => [id, {
      launchArguments: `--profile "${id} work"`,
      environment: [{ name: 'CTHULHU_TEST_LAUNCH_PROFILE', value: id }]
    }]))
    await seedLibraryState(electronApp, null, 'system-settings', null, { ...DEFAULT_SYSTEM_SETTINGS, providerLaunchOptions })
    /** Real production installer receives synthetic release responses. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** Check files directly, including the helper shipped beside Codex. */
    const root = await providerRoot(electronApp)
    for (const [id, name, executable] of [
      ['codex', 'Codex', 'bin/codex.exe'], ['claude', 'Claude', 'claude.exe'], ['antigravity', 'Antigravity', 'agy.exe']
    ] as const) {
      /** Exercise both the quick action and CLI row during first installation. */
      const card = mainWindow.getByTestId(`llm-provider-${id}`)
      /** The installation row owns the path, version and Uninstall button. */
      const row = card.getByTestId(`llm-provider-${id}-cli`)
      /** Provider-specific header action disappears after installation. */
      const quick = card.getByTestId(`llm-provider-${id}-quick-action`)
      await (id === 'claude' ? row.getByRole('button', { name: 'Install' }) : quick).click()
      await expect(card.getByText('Installed', { exact: true })).toBeVisible()
      await expect(quick).toHaveCount(0)
      await expect(row).toContainText('v1.0.0')
      /** Check the exact executable path shown to the user. */
      const path = join(root, name, '1.0.0', executable)
      await expect(row.getByTitle(path)).toBeVisible()
      expect(existsSync(path)).toBe(true)
      expect(JSON.parse(await readFile(join(root, name, 'active.json'), 'utf8'))).toEqual({ version: '1.0.0' })
      /** Check the staged file and mandatory update controls for each CLI. */
      const launch = (await launches(electronApp)).at(-1)
      expect(launch).toMatchObject({
        path: join(root, name, '.install', 'payload', executable), windowsHide: true, timeout: 30000,
        args: id === 'codex' ? ['-c', 'check_for_update_on_startup=false', '--version'] : ['--version']
      })
      expect(launch?.variables).toEqual({})
      /** Only ordinary launches receive custom arguments followed by the caller's command. */
      const installed = await launchInstalled(electronApp, id)
      expect(installed.path).toBe(path)
      expect(installed.variables).toEqual({ CTHULHU_TEST_LAUNCH_PROFILE: id })
      expect(installed.args).toEqual([
        ...(id === 'codex' ? ['-c', 'check_for_update_on_startup=false'] : []), '--profile', `${id} work`, '--help'
      ])
      for (const call of [launch, installed]) {
        if (id === 'claude') expect(call?.DISABLE_AUTOUPDATER).toBe('1')
        if (id === 'antigravity') expect(call?.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true')
      }
    }
    expect(await launches(electronApp)).toHaveLength(6)
    expect(existsSync(join(root, 'Codex', '1.0.0', 'codex-path', 'rg.exe'))).toBe(true)
    /** Keep the installed path while disabled and verify a real settings save. */
    const codex = mainWindow.getByTestId('llm-provider-codex')
    await codex.getByTestId('llm-provider-codex-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.codex).toBe(false)
    await mainWindow.reload()
    await testHelpers.navigateToSettingsScreen()
    await expect(codex.getByTestId('llm-provider-codex-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(codex).toContainText('v1.0.0')
    await expect(codex.getByRole('button', { name: 'Refresh Codex' })).toBeDisabled()
    await mkdir(join(root, 'Codex', '0.9.0'))
    await codex.getByRole('button', { name: 'Uninstall' }).click()
    await expect(codex.getByRole('button', { name: 'Uninstall' })).toHaveCount(0)
    expect((await readdir(root)).sort()).toEqual(['Antigravity', 'Claude'])
    expect((await readSystemSettings(electronApp)).providerLaunchOptions).toEqual(providerLaunchOptions)
  })

  test('preserves the old CLI through cancellation, checksum failure and a wrong version', async ({ testSetup, electronApp }) => {
    /** Simulate restarting with a previously activated release. */
    const root = join(await providerRoot(electronApp), 'Claude')
    await mkdir(join(root, '0.9.0'), { recursive: true })
    await writeFile(join(root, '0.9.0', 'claude.exe'), 'old')
    await writeFile(join(root, 'active.json'), JSON.stringify({ version: '0.9.0' }))
    /** Inspect the actual pointer before, during and after a replacement. */
    const active = async () => JSON.parse(await readFile(join(root, 'active.json'), 'utf8')).version
    /** The previous executable must remain available to a future session until activation. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The shared summary tracks every stage even after navigating away. */
    const summary = mainWindow.getByTestId('settings-sidebar-llm-providers')
    /** Only Claude has an installation at startup. */
    const card = mainWindow.getByTestId('llm-provider-claude')
    /** Keep the destructive action separate from the primary action. */
    const row = card.getByTestId('llm-provider-claude-cli')
    await expect(summary).toContainText('Update Available')
    await expect(row).toContainText('v0.9.0')
    await expect(row).toContainText('Update available to v1.0.0')
    await expect(row.locator('.cthulhuUiSeparatorDot')).toBeVisible()
    await expect(row.getByRole('button', { name: 'Uninstall' })).toBeEnabled()
    await expect(card.getByRole('button', { name: 'Update', exact: true })).toHaveCount(2)
    await expect(mainWindow.getByTestId('app-updates-popup')).toHaveCount(0)
    expect((await releases(electronApp, { hold: true })).some((url) => url.endsWith('.exe'))).toBe(false)
    await card.getByTestId('llm-provider-claude-quick-action').click()
    await expect(row.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    await expect(summary).toContainText('Downloading…')
    await testHelpers.navigateToHomeScreen()
    await testHelpers.navigateToSettingsScreen()
    await expect(row).toContainText('1.0 MB / 2.0 MB')
    await expect(row).not.toContainText('claude.exe')
    expect(await active()).toBe('0.9.0')
    await row.getByRole('button', { name: 'Cancel' }).click()
    await expect(summary).toContainText('Update Available')
    expect((await readdir(root)).sort()).toEqual(['0.9.0', 'active.json'])
    expect(await active()).toBe('0.9.0')
    await releases(electronApp, { hold: false, failure: 'corrupt' })
    await row.getByRole('button', { name: 'Update' }).click()
    await expect(row).toContainText('The Claude download failed its integrity check. Try again. Your previous installation is unchanged.')
    expect(await active()).toBe('0.9.0')
    // Startup, cancellation and an untrusted download must never execute a CLI.
    expect(await launches(electronApp)).toEqual([])
    await releases(electronApp, { failure: null, holdVerification: true, output: '11.0.0 (Claude Code)' })
    await row.getByRole('button', { name: 'Update' }).click()
    await expect(summary).toContainText('Verifying…')
    expect(await active()).toBe('0.9.0')
    expect(existsSync(join(root, '1.0.0'))).toBe(false)
    await releases(electronApp, { holdVerification: false })
    await expect(row).toContainText('Expected Claude v1.0.0, but the downloaded executable reported v11.0.0. Your previous installation is unchanged.')
    expect((await readdir(root)).sort()).toEqual(['0.9.0', 'active.json'])
    expect(await active()).toBe('0.9.0')
    expect(await readFile(join(root, '0.9.0', 'claude.exe'), 'utf8')).toBe('old')
    // A newer release published before retry must win over the original offer.
    await releases(electronApp, { version: '1.1.0', output: null })
    await row.getByRole('button', { name: 'Update' }).click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    await expect(row).toContainText('v1.1.0')
    expect(await active()).toBe('1.1.0')
    expect((await readdir(root)).sort()).toEqual(['1.1.0', 'active.json'])
  })

  test('requires 2 GB free before downloading an install or update', async ({ testSetup, electronApp }) => {
    /** Antigravity only requests a manifest before the space check. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** Check the provider folder directly to catch any premature staging. */
    const root = join(await providerRoot(electronApp), 'Antigravity')
    /** A single action covers first installs and later updates. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    /** The header action follows the current installation state. */
    const action = card.getByTestId('llm-provider-antigravity-quick-action')
    /** Exercise both sides of the exact minimum. */
    const minimum = 2 * 1024 ** 3
    await releases(electronApp, { availableBytes: null })
    await action.click()
    await expect(card).toContainText('Could not check free space on the Windows system drive.')
    await releases(electronApp, { availableBytes: minimum - 1 })
    await action.click()
    await expect(card).toContainText('Installing Antigravity requires at least 2 GB of free space on the Windows system drive.')
    expect(existsSync(root)).toBe(false)
    expect((await releases(electronApp)).some((url) => url.endsWith('.exe'))).toBe(false)

    await releases(electronApp, { availableBytes: minimum })
    await action.click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    await releases(electronApp, { version: '1.1.0', availableBytes: minimum - 1 })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('Update available to v1.1.0')
    await action.click()
    await expect(card).toContainText('Free up space and try again. Your previous installation is unchanged.')
    expect((await releases(electronApp)).filter((url) => url.endsWith('.exe'))).toHaveLength(1)
    expect(JSON.parse(await readFile(join(root, 'active.json'), 'utf8'))).toEqual({ version: '1.0.0' })
  })

  test('keeps a failed first installation unpublished and allows a retry', async ({ testSetup, electronApp }) => {
    /** Use a single-file release to isolate transfer and launch failures from archive extraction. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** A failed attempt must leave neither an active pointer nor staged files. */
    const root = join(await providerRoot(electronApp), 'Antigravity')
    /** Retry each failure from the same card. */
    const row = mainWindow.getByTestId('llm-provider-antigravity-cli')
    for (const [failure, message] of [
      ['download', 'The Antigravity download server returned HTTP 503. Try again later.'],
      ['exit', 'The downloaded Antigravity executable could not start.'],
      ['timeout', 'Antigravity took too long to start. Try again.'],
      [null, 'Could not determine the downloaded Antigravity version.']
    ] as const) {
      await releases(electronApp, { failure, output: 'Private CLI output 1.0.0' })
      await row.getByRole('button', { name: 'Install' }).click()
      await expect(row.locator('.cthulhuUiMessageRow')).toHaveText(message)
      expect(await readdir(root)).toEqual([])
    }
    await releases(electronApp, { output: 'v1.0.0' })
    await row.getByRole('button', { name: 'Install' }).click()
    await expect(row.getByRole('button', { name: 'Uninstall' })).toBeVisible()
    await expect(row.locator('.cthulhuUiMessageRow')).toHaveCount(0)
  })

  test('shares automatic checks and permits manual checks while automatic updates are off', async ({ testSetup, electronApp }) => {
    /** Install just one provider to detect unwanted checks of missing CLIs. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The Google manifest is a single request per check. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    // The provider schedule continues even during a slow app update check.
    await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: true } })
    expect(await releases(electronApp, { version: '1.2.0' })).toHaveLength(2)
    await controlUpdater(electronApp, { type: 'interval' })
    await expect(card).toContainText('Update available to v1.2.0')
    await releases(electronApp, { version: '1.2.1' })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect(card).toContainText('Update available to v1.2.1')
    await controlUpdater(electronApp, { type: 'configure', config: { holdCheck: false } })
    await controlUpdater(electronApp, { type: 'complete-check' })
    /** A skipped check must leave the provider idle before we change the upstream version. */
    const stage = () => mainWindow.evaluate(async () => (await window.providers.getState()).antigravity.stage)
    // A failed scheduled check must preserve the last offer without showing an error.
    await releases(electronApp, { failure: 'release' })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(() => releases(electronApp)).toHaveLength(5)
    await expect.poll(stage).toBeUndefined()
    await expect(card).toContainText('Update available to v1.2.1')
    await expect(card.locator('.cthulhuUiMessageRow')).toHaveCount(0)
    await card.getByTestId('llm-provider-antigravity-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(false)
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await stage()).toBeUndefined()
    await setAutomaticUpdates(mainWindow, testHelpers, false)
    await card.getByTestId('llm-provider-antigravity-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(true)
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await stage()).toBeUndefined()
    expect(await releases(electronApp, { version: '1.3.0', failure: null })).toHaveLength(5)
    await mainWindow.getByTestId('app-updates-button').click()
    await mainWindow.getByTestId('update-action').click()
    await expect(card).toContainText('Update available to v1.3.0')
    await mainWindow.keyboard.press('Escape')
    await releases(electronApp, { version: '0.9.0' })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    await expect(card.getByRole('button', { name: 'Update', exact: true })).toHaveCount(0)
    expect(await releases(electronApp)).toHaveLength(7)
    await releases(electronApp, { failure: 'release' })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('Could not check for the latest Antigravity release. Check your internet connection and try again.')
    // Wait for a fresh result so a pending refresh cannot hide a stale error.
    await releases(electronApp, { version: '1.4.0', failure: null })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('Update available to v1.4.0')
    await expect(card.locator('.cthulhuUiMessageRow')).toHaveCount(0)
    // The initial install is the only action here that should start the CLI.
    expect(await launches(electronApp)).toHaveLength(1)
  })

  test('discards unsaved arguments and environment edits on Cancel', async ({ testSetup }) => {
    /** The same provider is reopened to detect a retained draft. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** Open the first card without relying on page-wide button order. */
    const advanced = mainWindow.getByTestId('llm-provider-codex').getByRole('button', { name: 'Advanced Options' })
    await advanced.click()
    /** Scope fields to the active modal. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Codex Advanced Options' })
    /** Only the arguments field is present before a variable is added. */
    const args = dialog.getByTestId('launch-arguments')
    await expect(args).toBeFocused()
    await expect(args).toHaveValue('')
    await args.fill('--profile work')
    await args.press('Enter')
    /** Removing the first variable must preserve the second one's name and value. */
    const add = dialog.getByRole('button', { name: 'Add Variable' })
    await add.click()
    await add.click()
    await dialog.getByLabel('Variable 2 name').fill('EXAMPLE')
    await dialog.getByLabel('Variable 2 value').fill('local')
    await dialog.getByRole('button', { name: 'Remove variable 1' }).click()
    await expect(dialog.getByLabel('Variable 1 name')).toHaveValue('EXAMPLE')
    await expect(dialog.getByLabel('Variable 1 value')).toHaveValue('local')
    await expect(args).toHaveValue('--profile work')
    await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeEnabled()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await advanced.click()
    await expect(args).toHaveValue('')
    await expect(dialog.getByRole('textbox')).toHaveCount(1)
  })

  test('saves advanced options for the next launch and excludes them from update verification', async ({ testSetup, electronApp }) => {
    /** A known inherited variable exposes duplicate Windows names and accidental changes to main. */
    await electronApp.evaluate(() => { process.env.CTHULHU_TEST_LAUNCH_PARENT = 'inherited' })
    /** Saving and clearing Antigravity must leave existing Codex settings intact. */
    const codex = { launchArguments: '--profile work', environment: [{ name: 'EXAMPLE', value: 'local' }] }
    /** Compare both writes with the original settings from disk. */
    const original = { ...DEFAULT_SYSTEM_SETTINGS.providerLaunchOptions, codex }
    await seedLibraryState(electronApp, null, 'system-settings', null, { ...DEFAULT_SYSTEM_SETTINGS, providerLaunchOptions: original })
    /** Install before editing so the next ordinary launch must read the newly saved preferences. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** Use the single-file package for a quick install and replacement. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    /** Reuse these controls to check restoration and clearing after a reload. */
    const advanced = card.getByRole('button', { name: 'Advanced Options' })
    await advanced.click()
    /** Scope every edit to this provider. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Antigravity Advanced Options' })
    /** A doubled trailing backslash ends the path and a single one escapes a literal quote. */
    const launchArguments = String.raw`--path="C:\My Projects\work\\"  --label "" "a \"quoted\" value"`
    await dialog.getByTestId('launch-arguments').fill(launchArguments)
    await dialog.getByRole('button', { name: 'Add Variable' }).click()
    await dialog.getByLabel('Variable 1 name').fill('  cthulhu_test_launch_parent  ')
    await dialog.getByLabel('Variable 1 value').fill('  local  ')
    await dialog.getByRole('button', { name: 'Add Variable' }).click()
    await dialog.getByLabel('Variable 2 name').fill('CTHULHU_TEST_LAUNCH_EMPTY')
    /** A successful save must commit both fields before closing. */
    const save = dialog.getByRole('button', { name: 'Save Changes' })
    await save.click()
    await expect(dialog).toHaveCount(0)
    expect((await readSystemSettings(electronApp)).providerLaunchOptions).toEqual({
      ...original,
      antigravity: {
        launchArguments,
        environment: [{ name: 'cthulhu_test_launch_parent', value: '  local  ' }, { name: 'CTHULHU_TEST_LAUNCH_EMPTY', value: '' }]
      }
    })
    /** The child should see one value for the inherited name, with no changes to main. */
    const launch = await launchInstalled(electronApp, 'antigravity')
    expect(launch.args).toEqual(['--path=C:\\My Projects\\work\\', '--label', '', 'a "quoted" value', '--help'])
    expect(launch.variables).toEqual({ cthulhu_test_launch_parent: '  local  ', CTHULHU_TEST_LAUNCH_EMPTY: '' })
    expect(await electronApp.evaluate(() => process.env.CTHULHU_TEST_LAUNCH_PARENT)).toBe('inherited')

    await releases(electronApp, { version: '1.1.0' })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    await expect(card.getByText('Installed', { exact: true })).toBeVisible()
    /** Verification still inherits the system environment and forces managed updates. */
    const verification = (await launches(electronApp)).at(-1)!
    expect(verification.args).toEqual(['--version'])
    expect(verification.variables).toEqual({ CTHULHU_TEST_LAUNCH_PARENT: 'inherited' })
    expect(verification.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true')

    await mainWindow.reload()
    await testHelpers.navigateToSettingsScreen()
    await advanced.click()
    await expect(dialog.getByTestId('launch-arguments')).toHaveValue(launchArguments)
    await expect(dialog.getByLabel('Variable 1 value')).toHaveValue('  local  ')
    await expect(save).toBeDisabled()
    await dialog.getByTestId('launch-arguments').fill('')
    await dialog.getByRole('button', { name: 'Remove cthulhu_test_launch_parent' }).click()
    await dialog.getByRole('button', { name: 'Remove CTHULHU_TEST_LAUNCH_EMPTY' }).click()
    await save.click()
    await expect(dialog).toHaveCount(0)
    expect((await readSystemSettings(electronApp)).providerLaunchOptions).toEqual(original)
    /** Clearing saved options restores the unmodified caller arguments and inherited value. */
    const cleared = await launchInstalled(electronApp, 'antigravity')
    expect(cleared.args).toEqual(['--help'])
    expect(cleared.variables).toEqual({ CTHULHU_TEST_LAUNCH_PARENT: 'inherited' })
  })

  test('rejects invalid arguments, conflicting update controls and duplicate Windows variables', async ({ testSetup }) => {
    /** Validation must work even before a CLI is installed. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** All three dialogs share the same controls and validation presentation. */
    const dialog = mainWindow.getByRole('dialog')
    /** Check the explanation as well as the disabled action for each invalid draft. */
    const expectError = async (message: string) => {
      await expect(dialog.getByRole('alert')).toContainText(message)
      await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
    }
    await mainWindow.getByTestId('llm-provider-codex').getByRole('button', { name: 'Advanced Options' }).click()
    /** Both separate and attached Codex configuration values can override the update setting. */
    const args = dialog.getByTestId('launch-arguments')
    await args.fill('--profile "work')
    await expectError('double quote')
    for (const override of ['-c "check_for_update_on_startup = true"', '--config=check_for_update_on_startup=true']) {
      await args.fill(override)
      await expectError('check_for_update_on_startup')
    }
    await args.fill('-c model=test')
    await dialog.getByRole('button', { name: 'Add Variable' }).click()
    await expectError('Enter a name')
    await dialog.getByLabel('Variable 1 name').fill('BAD=NAME')
    await expectError('cannot contain =')
    await dialog.getByLabel('Variable 1 name').fill('EXAMPLE')
    await dialog.getByRole('button', { name: 'Add Variable' }).click()
    await dialog.getByLabel('Variable 2 name').fill(' example ')
    await expectError('must be unique')
    await dialog.getByLabel('Variable 2 name').fill('OTHER')
    await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeEnabled()
    await mainWindow.keyboard.press('Escape')
    for (const [id, name] of [['claude', 'DISABLE_AUTOUPDATER'], ['antigravity', 'AGY_CLI_DISABLE_AUTO_UPDATE']]) {
      await mainWindow.getByTestId(`llm-provider-${id}`).getByRole('button', { name: 'Advanced Options' }).click()
      await dialog.getByRole('button', { name: 'Add Variable' }).click()
      await dialog.getByLabel('Variable 1 name').fill(name.toLowerCase())
      await dialog.getByLabel('Variable 1 value').fill('0')
      await expectError(name)
      await mainWindow.keyboard.press('Escape')
    }
  })
})
