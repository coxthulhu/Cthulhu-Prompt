import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { resolvePaletteColor } from '../helpers/PaletteHelpers'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { pauseEditorClock, waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { readLibraryState, readUserPersistence, seedLibraryState } from '../helpers/UserPersistenceHelpers'

/** Exercise settings in the real application shell. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('Settings Sidebar', () => {
  test('summarizes all three sections beneath the shared toolbar with LLM Providers selected first', async ({
    electronApp,
    testSetup
  }) => {
    /** Exercise the narrowest supported sidebar. */
    await seedLibraryState(electronApp, null, 'window-machine', MAIN_WINDOW_ID, { appSidebarWidthPx: 240 }, 'machine-specific')
    /** Open Settings with the normal library toolbar available. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      library: { scenario: 'minimal' }
    })
    await testHelpers.navigateToSettingsScreen()

    /** Settings retains its page heading beneath the unclickable toolbar location. */
    const toolbar = mainWindow.getByTestId('app-toolbar')
    await expect(toolbar.getByRole('navigation')).toHaveText('System Settings')
    await expect(toolbar.getByRole('navigation').getByRole('button')).toHaveCount(0)
    await expect(toolbar.getByTestId('toolbar-settings').locator('svg')).toContainClass('lucide-settings')
    await expect(toolbar.getByTestId('toolbar-settings'))
      .toHaveCSS('color', await resolvePaletteColor(toolbar, '--ui-hoverable-text'))
    await expect(toolbar.getByTestId('prompt-collection-find-button')).toHaveCount(0)
    await expect(mainWindow.getByTestId('settings-screen-title')).toHaveText('System Settings')
    await expect(mainWindow.getByTestId('sidebar-prompt-collection-selector-trigger')).toHaveCount(0)

    /** One navigation button per settings section. */
    const sidebar = mainWindow.getByTestId('app-sidebar')
    await expect(sidebar.getByTestId('sidebar-button-bar')).toHaveCount(0)
    await expect(sidebar.getByRole('button')).toHaveCount(3)
    await expect(sidebar.locator('.cthulhuUiOptionCardFrameHeader')).toHaveText([
      'LLM Providers', 'Editor & Layout', 'About'
    ])
    /** The same bottom edge spans the sidebar and the settings page. */
    const toolbarBox = (await toolbar.boundingBox())!
    expect(Math.abs((await sidebar.boundingBox())!.y - toolbarBox.y - toolbarBox.height)).toBeLessThanOrEqual(1)
    /** Enabled providers without a managed CLI all report the missing installation. */
    const providers = sidebar.getByRole('button', { name: 'LLM Providers' })
    await expect(providers).toHaveAttribute('aria-current', 'location')
    await expect(providers.locator('.lucide-folder-open')).toBeVisible()
    await expect(providers.locator('.summaryRow > span')).toHaveText([
      'Codex', 'Missing Installation', 'Claude', 'Missing Installation', 'Antigravity', 'Missing Installation'
    ])
    /** The second card retains the default editor values. */
    const editor = sidebar.getByRole('button', { name: 'Editor & Layout' })
    await expect(editor.locator('.lucide-folder')).toBeVisible()
    await expect(editor.locator('.summaryRow > span')).toHaveText([
      'Font Size', '16 px', 'New Prompt Focus', 'Editor', 'Minimum Line Count', '2',
      'Maximum Line Count', '35', 'Attached Note Reserved Lines', '10', 'Show Line Numbers', 'On'
    ])
    /** About includes the runtime version and the destination of the issue link. */
    const about = sidebar.getByRole('button', { name: 'About' })
    /** Compare with Electron independently of the settings page. */
    const version = await electronApp.evaluate(({ app }) => app.getVersion())
    await expect(about.locator('.lucide-folder')).toBeVisible()
    await expect(about.locator('.summaryRow > span')).toHaveText([
      'Report an Issue', 'GitHub', 'Automatic Updates', 'On', 'Update Channel', 'Stable',
      'Current Version', `v${version}`
    ])
    expect(await sidebar.getByRole('navigation').evaluate((nav) => nav.scrollWidth - nav.clientWidth))
      .toBeLessThanOrEqual(1)
  })

  test('shows normalized edits before autosave and retains valid values during invalid input', async ({
    testSetup
  }) => {
    /** The settings context is available without an open library. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToSettingsScreen()
    /** Summary for the active editor preferences. */
    const editor = mainWindow.getByTestId('settings-sidebar-editor-layout')
    /** An unnormalized draft distinguishes immediate validation from blur and autosave. */
    const font = mainWindow.getByTestId('font-size-input')
    await pauseEditorClock(mainWindow)
    await font.fill('019')
    await expect(editor.getByText('19 px', { exact: true })).toBeVisible()
    await expect(font).toHaveValue('019')
    await mainWindow.clock.resume()
    await font.blur()
    await expect(font).toHaveValue('19')

    // Both incomplete and out-of-range drafts should leave the valid value alone.
    for (const draft of ['', '99']) {
      await font.fill(draft)
      await expect(font).toHaveAttribute('aria-invalid', 'true')
      await expect(editor.getByText('19 px', { exact: true })).toBeVisible()
    }
    await font.fill('20')
    await expect(editor.getByText('20 px', { exact: true })).toBeVisible()
    /** A maximum of 14 leaves too little space for the default ten reserved note lines. */
    const maximum = mainWindow.getByTestId('max-lines-input')
    await maximum.fill('14')
    await expect(maximum).toHaveAttribute('aria-invalid', 'true')
    await expect(editor.getByText('35', { exact: true })).toBeVisible()
    await maximum.fill('25')
    await expect(editor.getByText('25', { exact: true })).toBeVisible()
    await mainWindow.getByTestId('show-line-numbers-toggle').click()
    await expect(editor.getByText('Off', { exact: true })).toBeVisible()
    await mainWindow.getByTestId('update-channel-selector').click()
    await mainWindow.getByTestId('update-channel-option-prerelease').click()
    await expect(mainWindow.getByTestId('settings-sidebar-about')).toContainText('Prerelease')
  })

  test('places a whole section on the reading line and keeps a tall section heading visible', async ({
    electronApp,
    testSetup
  }) => {
    /** A wide viewport keeps About short enough for unrestricted midline placement. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 1000))
    await expect.poll(() => mainWindow.evaluate(() => window.innerHeight)).toBe(1000)
    await testHelpers.navigateToSettingsScreen()
    /** Clicking a summary value activates its entire card. */
    const about = mainWindow.getByTestId('settings-sidebar-about')
    await about.getByText('GitHub').click()
    await expect(about).toHaveAttribute('aria-current', 'location')
    /** All sections remain mounted in the same viewport. */
    const screen = mainWindow.getByTestId('settings-screen')
    await expect.poll(() => screen.evaluate((host) => {
      /** Midpoint of the entire About section, including its header. */
      const section = host.querySelector('[data-testid="settings-section-about"]')!.getBoundingClientRect()
      return Math.abs(section.top + section.height / 2 - host.getBoundingClientRect().top - host.clientHeight * 0.35)
    })).toBeLessThanOrEqual(2)

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(950, 600))
    await expect.poll(() => mainWindow.evaluate(() => window.innerHeight)).toBe(600)
    /** Keyboard activation targets the taller section after resizing. */
    const editor = mainWindow.getByTestId('settings-sidebar-editor-layout')
    await editor.press('Enter')
    await expect(editor).toHaveAttribute('aria-current', 'location')
    await expect.poll(() => screen.evaluate((host) => {
      /** The last controls extend below the viewport while the heading stays inset. */
      const section = host.querySelector('[data-testid="settings-section-editor-layout"]')!.getBoundingClientRect()
      return section.height > host.clientHeight
        ? Math.abs(section.top - host.getBoundingClientRect().top - 20)
        : Number.POSITIVE_INFINITY
    })).toBeLessThanOrEqual(2)

    /** Returning to the first section should reveal its first card. */
    const providers = mainWindow.getByTestId('settings-sidebar-llm-providers')
    await providers.click()
    await expect(providers).toHaveAttribute('aria-current', 'location')
    await expect(screen.getByTestId('llm-provider-codex')).toBeInViewport()
  })

  test('tracks the nearest section during manual scrolling and restores the position on return and reload', async ({
    electronApp,
    testSetup
  }) => {
    // Previously saved collapse choices must not hide cards or prevent future layout saves.
    await seedLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID, { settingsCollapsedSectionIds: ['about'] })
    /** An existing library retains the selected fixed screen across reloads. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await testHelpers.navigateToSettingsScreen()
    /** Scroll independently of the sidebar buttons. */
    const screen = mainWindow.getByTestId('settings-screen')
    /** The only current card should switch at the midpoint of the gap. */
    const current = mainWindow.getByTestId('app-sidebar').locator('[aria-current="location"]')
    /** Scroll offset that puts the gap midpoint on the reading line. */
    const boundary = await screen.evaluate((host) => {
      /** Lower edge of Editor & Layout. */
      const editor = host.querySelector('[data-testid="settings-section-editor-layout"]')!.getBoundingClientRect()
      /** Upper edge of About. */
      const about = host.querySelector('[data-testid="settings-section-about"]')!.getBoundingClientRect()
      return Math.round(host.scrollTop + (editor.bottom + about.top) / 2 - host.getBoundingClientRect().top - host.clientHeight * 0.35)
    })
    await screen.evaluate((host, top) => { host.scrollTop = top }, boundary + 2)
    await expect(current).toHaveAccessibleName('About')
    await screen.evaluate((host, top) => { host.scrollTop = top }, boundary - 2)
    await expect(current).toHaveAccessibleName('Editor & Layout')
    await screen.evaluate((host, top) => { host.scrollTop = top }, boundary + 2)
    await expect(current).toHaveAccessibleName('About')
    await expect.poll(async () => (await readUserPersistence(electronApp)).settingsScrollTopPx).toBe(boundary + 2)
    expect(await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))
      .not.toHaveProperty('settingsCollapsedSectionIds')

    /** Restoration must recover both the exact manual offset and its selected card. */
    const expectRestored = async (): Promise<void> => {
      await expect.poll(() => screen.evaluate((host) => Math.round(host.scrollTop))).toBe(boundary + 2)
      await expect(current).toHaveAccessibleName('About')
    }
    await testHelpers.navigateToHomeScreen()
    await testHelpers.navigateToSettingsScreen()
    await expectRestored()
    await waitForRendererPersistence(mainWindow)
    await mainWindow.reload()
    await expect(screen).toBeVisible()
    await expect(mainWindow.getByTestId('startup-loading-overlay')).toHaveCount(0)
    await expectRestored()
  })
})
