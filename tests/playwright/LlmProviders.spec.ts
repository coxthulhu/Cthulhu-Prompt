import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication } from 'playwright'
import { DEFAULT_SYSTEM_SETTINGS } from '@shared/domain/settings/SystemSettings'
import type { ProviderId } from '@shared/runtime/Providers'
import type { TestProviderConfig, TestProviderLaunch } from '../../src/main/IntegrationTests/TestProviderRequest'
import { controlUpdater } from '../helpers/AppUpdateHelpers'
import { readClipboardText, stubClipboard } from '../helpers/ClipboardHelpers'
import { pauseEditorClock, waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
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

/** Antigravity expects the global format switch before the models command. */
const modelCommand = ['--output-format', 'json', 'models']
const modelResponse = (models: { id: string; label: string }[]) =>
  JSON.stringify({ status: 'SUCCESS', command: { name: 'models', data: { models } } })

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
      /** A missing or disabled provider cannot advertise models. */
      const models = card.getByTestId(`llm-provider-${id}-models`)
      await expect(models).toContainText('Install the CLI to check available models.')
      await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveCount(0)
      await expect(card.getByText('Missing Installation')).toBeVisible()
      /** Toggling availability must never start installation. */
      const toggle = card.getByTestId(`llm-provider-${id}-toggle`)
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(card.getByRole('button', { name: 'Install', exact: true })).toBeEnabled()
      await expect(card.getByTestId(`llm-provider-${id}-quick-action`)).toHaveText('Install and Login')
      await expect(card.getByRole('button', { name: 'Log In' })).toBeDisabled()
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(models).toContainText('Disabled')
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

  test('keeps the saved font size when a provider toggle discards an invalid draft', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    const font = mainWindow.getByTestId('font-size-input')
    const summary = mainWindow.getByTestId('settings-sidebar-editor-layout')
    // Keep the valid prefix and the out-of-range value in one pending autosave.
    await pauseEditorClock(mainWindow)
    await font.fill('20')
    await font.fill('200')
    await expect(font).toHaveAttribute('aria-invalid', 'true')
    await expect(summary).toContainText('20 px')
    await mainWindow.clock.resume()

    await mainWindow.getByTestId('llm-provider-codex-toggle').click()
    await waitForRendererPersistence(mainWindow)
    await expect(font).toHaveValue('16')
    await expect(summary).toContainText('16 px')
    expect(await readSystemSettings(electronApp)).toMatchObject({ promptFontSize: 16, providerEnabled: { codex: false } })

    // A later form save must preserve the committed toggle.
    await mainWindow.getByTestId('show-line-numbers-toggle').click()
    await waitForRendererPersistence(mainWindow)
    expect(await readSystemSettings(electronApp)).toMatchObject({
      promptFontSize: 16, showLineNumbers: false, providerEnabled: { codex: false }
    })
  })

  test('waits for the enable save before allowing either install action on a missing CLI', async ({ testSetup, electronApp }) => {
    await seedLibraryState(electronApp, null, 'system-settings', null, {
      ...DEFAULT_SYSTEM_SETTINGS, providerEnabled: { ...DEFAULT_SYSTEM_SETTINGS.providerEnabled, antigravity: false }
    })
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    const toggle = card.getByTestId('llm-provider-antigravity-toggle')
    const install = card.getByRole('button', { name: 'Install', exact: true })
    const quick = card.getByTestId('llm-provider-antigravity-quick-action')
    await testHelpers.pauseIpcChannel('update-system-settings')
    try {
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(install).toBeDisabled()
      await expect(quick).toBeDisabled()
      await expect(card.getByText('Refreshing…')).toHaveCount(0)
      await expect(mainWindow.getByTestId('llm-provider-codex-quick-action')).toBeEnabled()
      expect((await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(false)
    } finally {
      await testHelpers.resumeIpcChannel('update-system-settings')
    }
    await expect(install).toBeEnabled()
    await expect(quick).toBeEnabled()
    expect((await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(true)
    expect(await releases(electronApp)).toEqual([])
    await quick.click()
    await expect(card.getByTitle('gemini-4-neon-xhigh')).toBeVisible()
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
    // Each provider returns aliases, legacy entries or duplicates in its native format.
    for (const [id, name, executable, names] of [
      ['codex', 'Codex', 'bin/codex.exe', ['GPT-6.3 Astra', 'Future']],
      ['claude', 'Claude', 'claude.exe', ['Opus 5.6', 'Gateway Test']],
      ['antigravity', 'Antigravity', 'agy.exe', ['Gemini Neon', 'Orchestrator (Carbon)']]
    ] as const) {
      /** Exercise both the quick action and CLI row during first installation. */
      const card = mainWindow.getByTestId(`llm-provider-${id}`)
      /** The installation row owns the path, version and Uninstall button. */
      const row = card.getByTestId(`llm-provider-${id}-cli`)
      /** Provider-specific header action disappears after installation. */
      const quick = card.getByTestId(`llm-provider-${id}-quick-action`)
      await (id === 'claude' ? row.getByRole('button', { name: 'Install' }) : quick).click()
      await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
      /** Count only distinct visible models, in the order reported by the CLI. */
      const models = card.getByTestId(`llm-provider-${id}-models`)
      await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveText('(2)')
      await expect(models.locator('.cthulhuUiValuePill')).toHaveText([...names])
      await expect(quick).toHaveCount(0)
      await expect(row).toContainText('v1.0.0')
      /** Check the exact executable path shown to the user. */
      const path = join(root, name, '1.0.0', executable)
      await expect(row.getByTitle(path)).toBeVisible()
      expect(existsSync(path)).toBe(true)
      expect(JSON.parse(await readFile(join(root, name, 'active.json'), 'utf8'))).toEqual({ version: '1.0.0' })
      /** Check the staged file and mandatory update controls for each CLI. */
      const [launch, check, discovery] = (await launches(electronApp)).slice(-3)
      expect(launch).toMatchObject({
        path: join(root, name, '.install', 'payload', executable), windowsHide: true, timeout: 30000,
        args: id === 'codex' ? ['-c', 'check_for_update_on_startup=false', '--version'] : ['--version']
      })
      expect(launch?.variables).toEqual({})
      /** Existing sign-ins skip the dialog, including the shared Google account. */
      expect(check.path).toBe(path)
      expect(check.variables).toEqual({ CTHULHU_TEST_LAUNCH_PROFILE: id })
      expect(check.args).toContain(`${id} work`)
      expect(discovery).toMatchObject({ path, variables: check.variables, windowsHide: true, timeout: 30000 })
      expect(discovery.args).toContain(`${id} work`)
      if (id === 'codex') expect(discovery.requests).toEqual(['initialize', 'initialized', 'model/list', 'model/list'])
      if (id === 'claude') expect(discovery.args).toEqual([
        '--profile', 'claude work', '--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
        '--no-session-persistence', '--strict-mcp-config', '--settings', '{"disableAllHooks":true}'
      ])
      if (id !== 'antigravity') expect(discovery.stopped).toBe(true)
      await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
      /** The identity must stay out of the DOM until explicitly revealed. */
      const identity = card.getByRole('button', { name: 'Show account name' })
      await expect(identity).toHaveAttribute('aria-pressed', 'false')
      expect(await card.innerHTML()).not.toContain('@example.com')
      await identity.click()
      await expect(identity).toHaveText(id === 'antigravity' ? 'agy@example.com' : `${id}@example.com`)
      await expect(card.getByTestId(`llm-provider-${id}-account`)).toContainText(
        id === 'codex' ? 'Plus' : id === 'claude' ? 'Max' : 'Logged In')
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
    expect(await launches(electronApp)).toHaveLength(12)
    expect(existsSync(join(root, 'Codex', '1.0.0', 'codex-path', 'rg.exe'))).toBe(true)
    /** Keep the installed path while disabled and verify a real settings save. */
    const codex = mainWindow.getByTestId('llm-provider-codex')
    await codex.getByTestId('llm-provider-codex-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.codex).toBe(false)
    await mainWindow.reload()
    await testHelpers.navigateToSettingsScreen()
    await expect(codex.getByTestId('llm-provider-codex-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(codex).toContainText('v1.0.0')
    await expect(codex.locator('.cthulhuUiValuePill')).toHaveCount(0)
    await expect(codex.getByRole('button', { name: 'Refresh Codex' })).toBeDisabled()
    await mkdir(join(root, 'Codex', '0.9.0'))
    await codex.getByRole('button', { name: 'Uninstall' }).click()
    await expect(codex.getByRole('button', { name: 'Uninstall' })).toHaveCount(0)
    expect((await readdir(root)).sort()).toEqual(['Antigravity', 'Claude'])
    expect((await readSystemSettings(electronApp)).providerLaunchOptions).toEqual(providerLaunchOptions)
  })

  test('discovers models at startup and refreshes only the selected card as each check completes', async ({ testSetup, electronApp }) => {
    /** Start with a managed CLI but with release checks turned off. */
    const root = join(await providerRoot(electronApp), 'Antigravity')
    await mkdir(join(root, '1.0.0'), { recursive: true })
    await writeFile(join(root, '1.0.0', 'agy.exe'), 'installed')
    await writeFile(join(root, 'active.json'), JSON.stringify({ version: '1.0.0' }))
    await seedLibraryState(electronApp, null, 'system-settings', null, { ...DEFAULT_SYSTEM_SETTINGS, automaticUpdates: false })
    /** The Settings screen should receive the startup snapshot without another check. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The card header remains busy until the last row finishes. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    /** Each row has an independent loading indicator. */
    const cli = card.getByTestId('llm-provider-antigravity-cli')
    /** This row finishes before model discovery starts. */
    const account = card.getByTestId('llm-provider-antigravity-account')
    /** The old list stays hidden while replacement models are pending. */
    const models = card.getByTestId('llm-provider-antigravity-models')
    /** Reuse the same command to exercise both completion orders. */
    const refresh = card.getByRole('button', { name: 'Refresh Antigravity' })
    await expect(models.getByTitle('gemini-4-neon-xhigh')).toHaveText('Gemini Neon')
    expect(await releases(electronApp, { version: '1.1.0', holdRelease: true, holdAccount: true, holdModels: true,
      antigravityModels: modelResponse([{ id: 'new-model', label: 'New Model' }]) })).toEqual([])
    await refresh.click()
    await expect(mainWindow.getByText('Refreshing…', { exact: true })).toHaveCount(3)
    for (const row of [cli, account, models]) await expect(row.getByText('Refreshing…')).toBeVisible()
    await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveCount(0)
    await expect(models.getByTitle('gemini-4-neon-xhigh')).toBeHidden()
    // The release request must already be in flight before the account responds.
    await expect.poll(() => releases(electronApp)).toHaveLength(1)
    expect((await launches(electronApp)).map((call) => call.args)).toEqual([
      ['login', '--status'], modelCommand, ['login', '--status']
    ])
    await releases(electronApp, { holdAccount: false })
    await expect(account.getByText('Logged In')).toBeVisible()
    await expect(models.getByText('Refreshing…')).toBeVisible()
    expect((await launches(electronApp)).at(-1)?.args).toEqual(modelCommand)
    await releases(electronApp, { holdModels: false })
    await expect(models.getByTitle('new-model')).toBeVisible()
    await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveText('(1)')
    await expect(cli.getByText('Refreshing…')).toBeVisible()
    await expect(refresh).toBeDisabled()
    await releases(electronApp, { holdRelease: false })
    await expect(cli).toContainText('Update available to v1.1.0')
    await expect(refresh).toBeEnabled()

    // A release check can also finish first, even if the following model query fails.
    await releases(electronApp, { holdModels: true, version: '1.2.0', antigravityModels: null })
    await refresh.click()
    await expect(cli.getByText('Update available to v1.2.0')).toBeVisible()
    await expect(account.getByText('Logged In')).toBeVisible()
    await expect(models.getByText('Refreshing…')).toBeVisible()
    await releases(electronApp, { holdModels: false })
    await expect(models.getByRole('alert')).toContainText('Could not load Antigravity models. Refresh to try again.')
    await expect(models.locator('.cthulhuUiValuePill, .cthulhuUiRowLabelNote')).toHaveCount(0)
    await expect(card).not.toContainText('Private CLI')
    await expect(account.getByText('Logged In')).toBeVisible()
    await releases(electronApp, { antigravityModels: modelResponse([]), failure: 'release' })
    await refresh.click()
    await expect(cli).toContainText('Could not check for the latest Antigravity release')
    await expect(models.getByText('No models available.')).toBeVisible()
    await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveText('(0)')

    // A successful process with plain text or a missing catalog must not report zero models.
    for (const output of ['new-model   New Model', JSON.stringify({ status: 'SUCCESS', response: 'Private CLI diagnostic' })]) {
      await releases(electronApp, { antigravityModels: output, failure: null, holdModels: true })
      await refresh.click()
      await expect(models.getByText('Refreshing…')).toBeVisible()
      await releases(electronApp, { holdModels: false })
      await expect(models.getByRole('alert')).toContainText('Could not load Antigravity models.')
      await expect(models.locator('.cthulhuUiRowLabelNote')).toHaveCount(0)
      await expect(card).not.toContainText('Private CLI')
    }
  })

  test('shows refresh immediately on re-enable and starts it only from a successful settings commit', async ({ testSetup, electronApp }) => {
    /** Install once so an old account and model list are available to flash during the save. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The single-file installation uses one request per release check. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    /** Both the card and sidebar must skip the old Logged In state. */
    const summary = mainWindow.getByTestId('settings-sidebar-llm-providers')
    /** The same control becomes busy as soon as it is switched on. */
    const toggle = card.getByTestId('llm-provider-antigravity-toggle')
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    await expect(card.getByTitle('gemini-4-neon-xhigh')).toBeVisible()
    await toggle.click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(false)
    await releases(electronApp, { antigravityModels: modelResponse([{ id: 'new-model', label: 'New Model' }]) })

    // Block separate renderer refresh requests so only the settings mutation can start the check.
    await testHelpers.pauseIpcChannel('providers-run')
    try {
      await testHelpers.pauseIpcChannel('update-system-settings')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(toggle).toBeDisabled()
      await expect(summary).toContainText('Checking…')
      await expect(card.getByText('Checking…', { exact: true })).toBeVisible()
      await expect(card.getByText('Refreshing…', { exact: true })).toHaveCount(3)
      await expect(card.getByText('Logged In', { exact: true })).toBeHidden()
      await expect(card.getByTitle('gemini-4-neon-xhigh')).toBeHidden()
      expect((await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(false)

      // A newer settings revision rejects the pending toggle and rolls back both visible states.
      await electronApp.evaluate(({ app }) => { app.emit('test-set-font-size', 19) })
      await expect.poll(async () => (await readSystemSettings(electronApp)).promptFontSize).toBe(19)
      await testHelpers.resumeIpcChannel('update-system-settings')
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(toggle).toBeEnabled()
      await expect(summary).toContainText('Disabled')
      await expect(card.getByText('Refreshing…')).toHaveCount(0)
      expect(await launches(electronApp)).toHaveLength(3)

      // A successful retry must load fresh data even with the standalone Refresh command blocked.
      await toggle.click()
      await expect(card.getByTitle('new-model')).toBeVisible()
      await expect(summary).toContainText('Logged In')
    } finally {
      await testHelpers.resumeIpcChannel('update-system-settings')
      await testHelpers.resumeIpcChannel('providers-run')
    }
    // Let any queued renderer request reach main before checking for a duplicate refresh.
    expect(await mainWindow.evaluate(async () => (await window.providers.getState()).antigravity.stage)).toBeUndefined()
    expect(await releases(electronApp)).toHaveLength(3) // Installation manifest, download and one refresh.
    expect((await launches(electronApp)).slice(3).map((call) => call.args)).toEqual([['login', '--status'], modelCommand])
  })

  test('offers a manual Codex browser link, cancels and waits for the matching callback', async ({ testSetup, electronApp }) => {
    await releases(electronApp, { accounts: { codex: 'signedOut' } })
    await electronApp.evaluate(({ app, shell }) => {
      /** Observe the real Electron handoff without leaving the isolated test environment. */
      const links: string[] = []
      Object.assign(app, { links })
      shell.openExternal = async (url) => { links.push(url) }
    })
    /** A list catches duplicate or automatic browser launches. */
    const opened = () => electronApp.evaluate(({ app }) => (app as any).links)
    /** All interaction goes through the settings card and the actual sign-in dialog. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await stubClipboard(mainWindow)
    await testHelpers.navigateToSettingsScreen()
    /** The same button becomes Login after the installation survives cancellation. */
    const quick = mainWindow.getByTestId('llm-provider-codex-quick-action')
    await quick.click()
    /** A conflicting notification from another login must not close this dialog. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Log In to Codex' })
    await expect(dialog.getByText(/Waiting for sign-in/)).toBeVisible()
    await expect(dialog.getByRole('textbox')).toHaveCount(0)
    await expect(dialog).not.toContainText(/device code|API key/i)
    await dialog.getByRole('button', { name: 'Copy Sign-In Link' }).click()
    /** Copy and open must use the exact same CLI-provided URL. */
    const url = 'https://auth.openai.com/oauth/authorize?state=abc'
    await expect.poll(() => readClipboardText(mainWindow)).toBe(url)
    expect(await opened()).toEqual([])
    await dialog.getByRole('link', { name: 'Open Sign-In Page' }).click()
    await expect.poll(opened).toEqual([url])
    await mainWindow.keyboard.press('Escape')
    await expect(quick).toHaveText('Login')
    await expect(quick).toBeEnabled()
    expect((await launches(electronApp)).find((call) => call.requests?.includes('account/login/start'))).toMatchObject({
      requests: ['initialize', 'initialized', 'account/login/start', 'account/login/cancel'], stopped: true
    })
    await quick.click()
    await expect(dialog.getByText(/Waiting for sign-in/)).toBeVisible()
    await releases(electronApp, { completeCodex: true })
    await expect(dialog).toHaveCount(0)
    await expect(mainWindow.getByTestId('llm-provider-codex-account')).toContainText('Plus')
    await expect(mainWindow.getByTestId('llm-provider-codex-models').getByTitle('future')).toBeVisible()
    await mainWindow.getByRole('button', { name: 'Log Out', exact: true }).click()
    await mainWindow.getByRole('dialog').getByRole('button', { name: 'Log Out' }).click()
    await expect(quick).toHaveText('Login')
    await expect(mainWindow.getByTestId('llm-provider-codex-models')).toContainText('Log in to check available models.')
    expect((await launches(electronApp)).at(-2)?.requests).toContain('account/logout')
    // A key inherited from the launcher cannot be removed by account/logout.
    await electronApp.evaluate(() => { process.env.CODEX_API_KEY = 'fixture' })
    await releases(electronApp, { accounts: { codex: 'external' } })
    await mainWindow.getByRole('button', { name: 'Refresh Codex' }).click()
    await expect(mainWindow.getByRole('button', { name: 'Log Out', exact: true })).toBeDisabled()
    await expect(mainWindow.getByTestId('llm-provider-codex-account')).toContainText('managed externally')
  })

  test('keeps Claude installation separate, prioritizes login and supports all three methods', async ({ testSetup, electronApp }) => {
    await releases(electronApp, { accounts: { claude: 'signedOut' } })
    /** Install from the CLI row and then introduce a simultaneous update offer. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The header and CLI actions intentionally diverge while signed out. */
    const card = mainWindow.getByTestId('llm-provider-claude')
    await card.getByTestId('llm-provider-claude-cli').getByRole('button', { name: 'Install' }).click()
    await expect(card.getByText('Login Required')).toBeVisible()
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
    await releases(electronApp, { version: '1.1.0' })
    await card.getByRole('button', { name: 'Refresh Claude' }).click()
    await expect(card.getByRole('button', { name: 'Update', exact: true })).toHaveCount(1)
    await expect(mainWindow.getByTestId('settings-sidebar-llm-providers')).toContainText('Login Required')
    /** Re-open the same modal to ensure cancellation discards the previous choice and code. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Log In to Claude' })
    for (const [label, flag] of [['', '--claudeai'], ['Anthropic Console', '--console'], ['Single Sign-On', '--sso']]) {
      await card.getByRole('button', { name: 'Login', exact: true }).click()
      /** The Claude subscription is always the initial choice. */
      const selector = dialog.getByRole('button', { name: 'Login method: Claude Subscription' })
      await expect(selector).toBeVisible()
      if (label) {
        await selector.click()
        await mainWindow.getByRole('menuitem', { name: label }).click()
      }
      await dialog.getByRole('button', { name: 'Continue' }).click()
      await expect(dialog.getByRole('link')).toHaveAttribute('href', 'https://claude.ai/oauth/authorize?state=abc')
      expect((await launches(electronApp)).at(-1)).toMatchObject({ args: ['auth', 'login', flag], browserSuppressed: true })
      if (!label) {
        await dialog.getByRole('button', { name: 'Cancel' }).click()
        await expect(card.getByText('Login Required')).toBeVisible()
        expect((await launches(electronApp)).at(-2)?.stopped).toBe(true)
      } else {
        await dialog.getByRole('textbox').fill(flag === '--console' ? 'bad-code' : 'good-code')
        await dialog.getByRole('button', { name: 'Submit Code' }).click()
        if (flag === '--console') {
          await expect(card.getByRole('alert')).toContainText('Could not finish signing in')
          await expect(card).not.toContainText(/bad-code|Private CLI/)
        }
      }
    }
    await expect(card.getByText('Update Available', { exact: true })).toBeVisible()
    await expect(card.getByTestId('llm-provider-claude-quick-action')).toHaveText('Update')
    await expect(card.getByTestId('llm-provider-claude-account')).toContainText('Max')
  })

  test('checks Antigravity paste-back state and confirms shared logout', async ({ testSetup, electronApp }) => {
    // The simulated OAuth account must be independent of Google Cloud credentials on the test machine.
    await electronApp.evaluate(() => { delete process.env.AGY_ADC_AUTH })
    await releases(electronApp, { accounts: { antigravity: 'signedOut' } })
    /** Start a combined installation and login for a fresh Google account. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** The account row also supports starting a fresh login after logout. */
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    /** Reject a response copied from another browser attempt. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Log In to Antigravity' })
    await dialog.getByRole('textbox').fill('https://antigravity.google/oauth-callback?state=wrong&code=good-code')
    expect((await launches(electronApp)).at(-1)?.args).toEqual(['login', '--no-browser'])
    await dialog.getByRole('button', { name: 'Submit Code' }).click()
    await expect(dialog).toContainText('Paste the code from this sign-in page')
    await dialog.getByRole('textbox').fill('https://antigravity.google/oauth-callback?state=active&code=good-code')
    await dialog.getByRole('textbox').press('Enter')
    await expect(card.getByTestId('llm-provider-antigravity-account')).toContainText('Logged In')
    await card.getByRole('button', { name: 'Log Out' }).click()
    /** Dismissing the warning must leave the CLI login intact. */
    const confirmation = mainWindow.getByRole('dialog', { name: 'Log Out of Antigravity?' })
    await expect(confirmation).toContainText('other Antigravity CLI installations')
    await confirmation.getByRole('button', { name: 'Cancel' }).click()
    expect((await launches(electronApp)).some((call) => call.args.includes('logout'))).toBe(false)
    await card.getByRole('button', { name: 'Log Out' }).click()
    await confirmation.getByRole('button', { name: 'Log Out' }).click()
    await expect(card.getByText('Login Required')).toBeVisible()
    expect((await launches(electronApp)).at(-2)?.args).toEqual(['logout'])
    await card.getByRole('button', { name: 'Log In', exact: true }).click()
    await dialog.getByRole('textbox').fill('good-code')
    await dialog.getByRole('button', { name: 'Submit Code' }).click()
    await expect(card.getByRole('button', { name: 'Log Out' })).toBeEnabled()
    await releases(electronApp, { accounts: { antigravity: 'external' } })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('managed externally')
    await expect(card.getByRole('button', { name: 'Log Out' })).toBeDisabled()
  })

  test('checks accounts without automatic updates, respects external login and recovers from status errors', async ({ testSetup, electronApp }) => {
    /** Simulate a startup with a real active pointer and no release checks. */
    const root = join(await providerRoot(electronApp), 'Claude')
    await mkdir(join(root, '1.0.0'), { recursive: true })
    await writeFile(join(root, '1.0.0', 'claude.exe'), 'installed')
    await writeFile(join(root, 'active.json'), JSON.stringify({ version: '1.0.0' }))
    await seedLibraryState(electronApp, null, 'system-settings', null, { ...DEFAULT_SYSTEM_SETTINGS, automaticUpdates: false })
    await releases(electronApp, { accounts: { claude: 'error' } })
    /** A failed check must not be treated as permission to replace a login. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** A saved override changes the CLI's effective account. */
    const card = mainWindow.getByTestId('llm-provider-claude')
    await expect(card.getByText('Authentication Error')).toBeVisible()
    await expect(card.getByTestId('llm-provider-claude-models')).toContainText('Unable to check available models.')
    await expect(card.getByRole('alert')).toContainText('Could not check the Claude account')
    expect(await launches(electronApp)).toMatchObject([{ args: ['auth', 'status', '--json'] }])
    await expect(card.getByTestId('llm-provider-claude-quick-action')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Log In' })).toBeDisabled()
    await expect(card).not.toContainText('Private CLI')
    expect(await releases(electronApp, { accounts: { claude: 'external' } })).toEqual([])
    await card.getByRole('button', { name: 'Advanced Options' }).click()
    /** The next status query needs the committed Windows environment. */
    const options = mainWindow.getByRole('dialog')
    await options.getByRole('button', { name: 'Add Variable' }).click()
    await options.getByLabel('Variable 1 name').fill('CTHULHU_TEST_LAUNCH_ACCOUNT')
    await options.getByLabel('Variable 1 value').fill('external')
    await options.getByRole('button', { name: 'Save Changes' }).click()
    await expect(card.getByRole('button', { name: 'Log Out' })).toBeDisabled()
    await expect(card).toContainText('managed externally')
    await expect(card.getByTitle('gateway-test')).toBeVisible()
    expect((await launches(electronApp)).at(-2)).toMatchObject({
      args: ['auth', 'status', '--json'], variables: { CTHULHU_TEST_LAUNCH_ACCOUNT: 'external' }
    })
    await card.getByTestId('llm-provider-claude-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.claude).toBe(false)
    await releases(electronApp, { accounts: { claude: 'signedOut' }, failure: 'release' })
    await card.getByTestId('llm-provider-claude-toggle').click()
    await expect(card.getByText('Login Required')).toBeVisible()
    await expect(card).toContainText('Could not check for the latest Claude release')
    // A CLI login completed outside the app between the refresh and the click.
    await releases(electronApp, { accounts: { claude: 'signedIn' } })
    await card.getByTestId('llm-provider-claude-quick-action').click()
    await expect(card.getByRole('button', { name: 'Log Out' })).toBeEnabled()
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0)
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
    // Only the previously activated CLI may run during startup, cancellation and a failed download.
    expect(await launches(electronApp)).toMatchObject([
      { path: join(root, '0.9.0', 'claude.exe'), args: ['auth', 'status', '--json'] },
      { path: join(root, '0.9.0', 'claude.exe'), args: expect.arrayContaining(['--print', '--no-session-persistence']) }
    ])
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
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
    expect((await launches(electronApp)).at(-1)).toMatchObject({
      path: join(root, '1.1.0', 'claude.exe'), args: expect.arrayContaining(['--print'])
    })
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
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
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
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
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
    expect(await launches(electronApp)).toHaveLength(3)
    await releases(electronApp, { failure: null, version: '1.2.2' })
    await card.getByTestId('llm-provider-antigravity-toggle').click()
    await expect.poll(async () => (await readSystemSettings(electronApp)).providerEnabled.antigravity).toBe(true)
    await expect(card).toContainText('Update available to v1.2.2')
    await expect(card.getByRole('button', { name: 'Refresh Antigravity' })).toBeEnabled()
    await controlUpdater(electronApp, { type: 'interval' })
    expect(await stage()).toBeUndefined()
    expect(await releases(electronApp, { version: '1.3.0', failure: null })).toHaveLength(6)
    await mainWindow.getByTestId('app-updates-button').click()
    await mainWindow.getByTestId('update-action').click()
    await expect(card).toContainText('Update available to v1.3.0')
    await mainWindow.keyboard.press('Escape')
    await releases(electronApp, { version: '0.9.0' })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
    await expect(card.getByRole('button', { name: 'Update', exact: true })).toHaveCount(0)
    expect(await releases(electronApp)).toHaveLength(8)
    await releases(electronApp, { failure: 'release' })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('Could not check for the latest Antigravity release. Check your internet connection and try again.')
    // Wait for a fresh result so a pending refresh cannot hide a stale error.
    await releases(electronApp, { version: '1.4.0', failure: null })
    await card.getByRole('button', { name: 'Refresh Antigravity' }).click()
    await expect(card).toContainText('Update available to v1.4.0')
    await expect(card.locator('.cthulhuUiMessageRow')).toHaveCount(0)
    // Installation, re-enabling and three explicit card refreshes check authentication.
    await expect(card.getByRole('button', { name: 'Refresh Antigravity' })).toBeEnabled()
    expect((await launches(electronApp)).filter((call) => call.args.includes('--status'))).toHaveLength(5)
    expect((await launches(electronApp)).filter((call) => call.args.includes('models'))).toHaveLength(5)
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

  test('forces JSON only for Antigravity model discovery when launch arguments specify another format', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    const card = mainWindow.getByTestId('llm-provider-antigravity')
    await card.getByTestId('llm-provider-antigravity-quick-action').click()
    await expect(card.getByTitle('gemini-4-neon-xhigh')).toBeVisible()
    const dialog = mainWindow.getByRole('dialog', { name: 'Antigravity Advanced Options' })
    for (const [id, format] of [
      ['model-a', ['--output-format', 'text']], ['model-b', ['--output-format=stream-json']]
    ] as const) {
      const args = [...format, '--profile', 'work']
      await card.getByRole('button', { name: 'Advanced Options' }).click()
      await dialog.getByTestId('launch-arguments').fill(args.join(' '))
      await releases(electronApp, { antigravityModels: modelResponse([{ id, label: 'New Model' }]) })
      await dialog.getByRole('button', { name: 'Save Changes' }).click()
      await expect(card.getByTitle(id)).toHaveText('New Model')
      expect((await launches(electronApp)).slice(-2).map((call) => call.args)).toEqual([
        [...args, 'login', '--status'], ['--profile', 'work', ...modelCommand]
      ])
      expect((await readSystemSettings(electronApp)).providerLaunchOptions.antigravity.launchArguments).toBe(args.join(' '))
    }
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
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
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
    // A scheduled release check can start while the user is editing Advanced Options.
    await releases(electronApp, { holdRelease: true })
    await controlUpdater(electronApp, { type: 'interval' })
    await expect.poll(() => mainWindow.evaluate(async () => (await window.providers.getState()).antigravity.stage)).toBe('Checking')
    /** A successful save must commit both fields before closing. */
    const save = dialog.getByRole('button', { name: 'Save Changes' })
    await save.click()
    await expect(dialog).toHaveCount(0)
    await releases(electronApp, { holdRelease: false })
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
    expect((await launches(electronApp)).slice(-2)).toMatchObject([
      { args: expect.arrayContaining(['login', '--status']), variables: { cthulhu_test_launch_parent: '  local  ' } },
      { args: expect.arrayContaining(modelCommand), variables: { cthulhu_test_launch_parent: '  local  ' } }
    ])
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
    await expect(card.locator('.cthulhuUiStatusIndicator')).toHaveText(['Logged In'])
    /** Verification still inherits the system environment and forces managed updates. */
    const [verification, check, discovery] = (await launches(electronApp)).slice(-3)
    expect(verification.args).toEqual(['--version'])
    expect(verification.variables).toEqual({ CTHULHU_TEST_LAUNCH_PARENT: 'inherited' })
    expect(verification.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true')
    expect(check).toMatchObject({
      args: [...launch.args.slice(0, -1), 'login', '--status'], variables: launch.variables
    })
    expect(discovery).toMatchObject({ args: [...launch.args.slice(0, -1), ...modelCommand], variables: launch.variables })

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
