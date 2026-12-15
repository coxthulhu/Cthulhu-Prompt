import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

const { test, describe, expect } = createPlaywrightTestSuite()

describe('Dialog focus', () => {
  test('focuses the first text field without confirming on Enter when other fields follow it', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'sample' } })

    // Create Collection's type cards count as fields beside its name.
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.locator('[data-testid^="new-tab-new-collection-"]').first().click()
    /** Creation dialog with a name field followed by type cards. */
    const collectionDialog = mainWindow.getByRole('dialog', { name: 'Create Collection' })
    /** Collection name that Enter must not submit. */
    const collectionName = collectionDialog.getByTestId('create-prompt-collection-name-input')
    await expect(collectionName).toBeFocused()
    await mainWindow.keyboard.type('Fresh Ideas')
    await mainWindow.keyboard.press('Enter')
    // A submission would relabel the button and disable the field until the dialog closed.
    await expect(collectionDialog.getByTestId('create-prompt-collection-button')).toHaveText('Create Collection')
    await expect(collectionName).toBeEnabled()
    await expect(collectionName).toBeFocused()
    await mainWindow.keyboard.press('Escape')
    await expect(collectionDialog).toHaveCount(0)

    // Create Library's Add Examples toggle counts as a field beside its name.
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('create-library-button').click()
    /** Creation dialog with a name field followed by the examples toggle. */
    const libraryDialog = mainWindow.getByRole('dialog', { name: 'Create Library' })
    /** Library name that Enter must not submit. */
    const libraryName = libraryDialog.getByTestId('create-library-name-input')
    await expect(libraryName).toBeFocused()
    await mainWindow.keyboard.type('Second Desk')
    await mainWindow.keyboard.press('Enter')
    await expect(libraryDialog.getByTestId('create-library-submit-button')).toHaveText('Create Library')
    await expect(libraryName).toBeEnabled()
    await expect(libraryName).toBeFocused()
  })

  test('focuses the confirmation action, or Close without one, when a dialog has no fields', async ({ testSetup }) => {
    const { mainWindow } = await testSetup.setupAndStart()
    await mainWindow.getByTestId('nav-button-test-screen').click()

    // The confirmation button takes focus.
    await mainWindow.getByRole('button', { name: 'Open ConfirmationDialog', exact: true }).click()
    /** Confirmation with no fields in its body. */
    const confirmation = mainWindow.getByRole('dialog', { name: 'Delete Task' })
    await expect(confirmation.getByRole('button', { name: 'Delete', exact: true })).toBeFocused()
    await mainWindow.keyboard.press('Escape')
    await expect(confirmation).toHaveCount(0)

    // Without a confirmation button, the footer Close takes focus rather than the header X that precedes it.
    await mainWindow.getByRole('button', { name: 'Open ErrorDialog', exact: true }).click()
    /** Error dialog whose only footer action is Close. */
    const errorDialog = mainWindow.getByRole('dialog', { name: 'Library error' })
    await expect(errorDialog.getByRole('button', { name: 'Close', exact: true }).last()).toBeFocused()
  })
})
