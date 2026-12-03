import type { Locator } from 'playwright'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'

const { test, describe, expect } = createPlaywrightTestSuite()

/** Reports a text field's selection alongside its value length, which match when all of its text is selected. */
const readSelection = (input: Locator) =>
  input.evaluate((element: HTMLInputElement) => ({
    start: element.selectionStart,
    end: element.selectionEnd,
    length: element.value.length
  }))

describe('Dialog focus', () => {
  test('focuses and selects a lone text field and confirms with Enter', async ({ testSetup }) => {
    /** Sample workspace supplies a collection to rename. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ workspace: { scenario: 'sample' } })
    await testHelpers.navigateToPromptCollections('Development')
    await mainWindow.getByTestId('prompt-collection-title-edit').click()
    /** Rename dialog whose only field is the collection name. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Rename Collection' })
    /** Name field prefilled with the current collection name. */
    const nameInput = dialog.getByTestId('rename-prompt-collection-name-input')
    await expect(nameInput).toBeFocused()
    /** Length of the collection's display name, all of which starts selected. */
    const nameLength = 'Development Tools'.length
    expect(await readSelection(nameInput)).toEqual({ start: 0, end: nameLength, length: nameLength })

    // Typing replaces the selected name, and Enter confirms and closes the dialog.
    await mainWindow.keyboard.type('Dev Work')
    await mainWindow.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Dev Work')
  })

  test('focuses the first text field without confirming on Enter when other fields follow it', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ workspace: { scenario: 'sample' } })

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

    // Create Workspace's Add Examples toggle counts as a field beside its name.
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('create-workspace-button').click()
    /** Creation dialog with a name field followed by the examples toggle. */
    const workspaceDialog = mainWindow.getByRole('dialog', { name: 'Create Workspace' })
    /** Workspace name that Enter must not submit. */
    const workspaceName = workspaceDialog.getByTestId('create-workspace-name-input')
    await expect(workspaceName).toBeFocused()
    await mainWindow.keyboard.type('Second Desk')
    await mainWindow.keyboard.press('Enter')
    await expect(workspaceDialog.getByTestId('create-workspace-submit-button')).toHaveText('Create Workspace')
    await expect(workspaceName).toBeEnabled()
    await expect(workspaceName).toBeFocused()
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
    const errorDialog = mainWindow.getByRole('dialog', { name: 'Workspace error' })
    await expect(errorDialog.getByRole('button', { name: 'Close', exact: true }).last()).toBeFocused()
  })

  test('focuses the typed confirmation field and confirms only from the Delete button', async ({ testSetup }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ workspace: { scenario: 'sample' } })
    await testHelpers.navigateToPromptCollections('Development')
    await mainWindow.getByTestId('selected-prompt-collection-actions-button').click()
    await mainWindow.getByTestId('delete-selected-prompt-collection-menu-item').click()
    /** Destructive confirmation gated by typing the confirmation word. */
    const confirmation = mainWindow.getByRole('dialog', { name: 'Delete Collection' })
    /** Typed confirmation field that is the dialog's only field. */
    const typedField = confirmation.getByRole('textbox', { name: 'Type confirm to delete this collection.' })
    /** Delete action enabled once the word matches. */
    const confirmDelete = confirmation.getByTestId('prompt-collection-confirm-delete-button')
    await expect(typedField).toBeFocused()

    // Typing the word enables Delete, but Enter in the field still leaves the dialog open.
    await mainWindow.keyboard.type('confirm')
    await expect(confirmDelete).toBeEnabled()
    await mainWindow.keyboard.press('Enter')
    await expect(confirmation).toBeVisible()
    await expect(typedField).toBeFocused()

    // Tabbing past Cancel reaches Delete, where Enter confirms the deletion.
    await mainWindow.keyboard.press('Tab')
    await mainWindow.keyboard.press('Tab')
    await expect(confirmDelete).toBeFocused()
    await mainWindow.keyboard.press('Enter')
    await expect(confirmation).toHaveCount(0)
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
  })

  test('focuses and selects the selected project name when Manage Projects opens to an existing project', async ({ testSetup }) => {
    const { mainWindow } = await testSetup.setupAndStart({ workspace: { scenario: 'sample' } })
    await mainWindow.getByTestId('new-tab-button').click()
    await mainWindow.locator('[data-testid^="new-tab-edit-project-"]').first().click()
    /** Management dialog whose selector list precedes the selected project's fields. */
    const dialog = mainWindow.getByRole('dialog', { name: 'Manage Projects' })
    /** Name field of the project opened by Edit Project. */
    const nameInput = dialog.getByTestId('manage-project-name-input')
    await expect(nameInput).toBeFocused()
    /** Length of the opened project's name, all of which starts selected. */
    const nameLength = 'Default Project'.length
    expect(await readSelection(nameInput)).toEqual({ start: 0, end: nameLength, length: nameLength })
  })
})
