import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

/** Exercise the provider cards in System Settings without an open library. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('LLM Providers', () => {
  test('shows all three setup rows and allows only Advanced Options on each provider', async ({ testSetup }) => {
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
      /** The header status and all three subtitles remain visible when switched off. */
      const card = section.getByTestId(`llm-provider-${id}`)
      await expect(card).toHaveAccessibleName(name)
      await expect(card.locator('.cthulhuUiTitle')).toHaveText([name, cliName, 'Account', 'Available Models'])
      await expect(card.getByText('Coming soon', { exact: true }).filter({ visible: true })).toHaveCount(4)
      /** The provider cannot be enabled before its integration is available. */
      const toggle = card.getByTestId(`llm-provider-${id}-toggle`)
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(toggle).toBeDisabled()
      // Distinguish the quick action from the separate installation and account actions.
      for (const action of ['Install & Log In', `Refresh ${name}`, 'Install', 'Log In']) {
        await expect(card.getByRole('button', { name: action, exact: true })).toBeDisabled()
      }
      /** A real click catches an inert or blocked card body. */
      const advanced = card.getByRole('button', { name: 'Advanced Options' })
      await advanced.click()
      /** Each card opens its own provider's options. */
      const dialog = mainWindow.getByRole('dialog', { name: `${name} Advanced Options` })
      await expect(dialog.getByTestId('dialog-subtitle')).toHaveText(`Used each time Cthulhu Prompt starts ${cliName}.`)
      await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
      await mainWindow.keyboard.press('Escape')
      await expect(advanced).toBeFocused()
    }
  })

  test('allows temporary launch arguments and environment edits but discards them on close', async ({ testSetup }) => {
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
    await expect(dialog.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await advanced.click()
    await expect(args).toHaveValue('')
    await expect(dialog.getByRole('textbox')).toHaveCount(1)
  })
})
