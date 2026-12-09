import { findProject, readRecord, rows, projectPrompt } from '../helpers/LibraryDatabaseHelpers'
import { showCollectionBrowser } from '../helpers/PromptCollectionHelpers'
import type { Page } from 'playwright'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'
import { createDeterministicId } from '../fixtures/FixtureIds'
import { readLibraryState, runSqlStatement, seedLibraryState, toSqlText } from '../helpers/UserPersistenceHelpers'
import { focusMonacoEditor } from '../helpers/MonacoHelpers'
import { dragGhostSelector, finishActiveDrag, moveActiveDragToTarget } from '../helpers/PromptDragDropHelpers'
import { resolvePaletteColor } from '../helpers/PaletteHelpers'

/** Real Electron coverage drives Manage Projects and project reordering; controls remain for invalid commands and read-only library snapshots. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Selector rows in the Manage Projects dialog, one per retained draft. */
const projectSelectorItems = '[data-testid^="manage-project-selector-"]'

/** Manage Projects dialog shared by the sidebar gear and the activity bar's + button. */
const projectDialog = (page: Page) => page.getByRole('dialog', { name: 'Manage Projects' })

/** Name input for the selected project draft. */
const projectNameInput = (page: Page) => projectDialog(page).getByTestId('manage-project-name-input')

/** Stages deletion of one saved project through the required typed confirmation. */
const deleteProject = async (page: Page, projectId: string): Promise<void> => {
  await projectDialog(page).getByTestId(`manage-project-selector-${projectId}`).click()
  await projectDialog(page).getByTestId('manage-projects-delete-button').click()
  /** Destructive confirmation shown above Manage Projects. */
  const confirmation = page.getByRole('dialog', { name: 'Delete Project' })
  await confirmation.getByRole('textbox').fill('confirm')
  await confirmation.getByTestId('manage-projects-confirm-delete-button').click()
  await expect(confirmation).toHaveCount(0)
}

/** Opens project settings from the New Tab project heading. */
const openProjectSettings = async (page: Page, projectId?: string): Promise<void> => {
  if (!await page.getByTestId('new-tab-screen').isVisible()) await page.getByTestId('new-tab-button').click()
  await (projectId ? page.getByTestId(`new-tab-edit-project-${projectId}`) : page.locator('[data-testid^="new-tab-edit-project-"]').first()).click()
}
/** Creates a new project using the library browser. */
const openNewProject = async (page: Page): Promise<void> => {
  await showCollectionBrowser(page)
  await page.getByTestId('new-tab-new-project-button').click()
}
/** Project names in the browser's persisted order. */
const projectNames = (page: Page) => page.locator('[data-testid^="new-tab-project-title-"]')

/** Locates one activity bar project button, since every project button shares one test ID. */
const projectButtonSelector = (name: string): string => `[data-testid^="new-tab-project-title-"][aria-label="Reorder ${name}"]`

/** Flags any later press that starts a native text selection, which a reorder drag must never do. */
const watchTextSelectionStarts = async (page: Page): Promise<void> => {
  await page.evaluate(() => document.addEventListener('selectstart', () => {
    document.body.dataset.textSelectionStarted = 'true'
  }, true))
}

/** Reads whether a watched press started a native text selection. */
const didStartTextSelection = async (page: Page): Promise<boolean> =>
  (await page.locator('body').getAttribute('data-text-selection-started')) === 'true'

/** Starts a real pointer drag on a Show All collection row, Manage Projects row, or project button. */
const beginPointerDrag = async (page: Page, selector: string): Promise<void> => {
  /** Source row scrolled into view before measuring its geometry. */
  const row = page.locator(selector)
  await row.scrollIntoViewIfNeeded()
  /** Pointer motion from the row center crosses the production drag threshold. */
  const box = (await row.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 8, { steps: 4 })
  await expect(page.locator('body')).toHaveCSS('cursor', 'grabbing')
}

/** Both content kinds and a stable task identity expose ownership and migration mistakes. */
const libraryFiles = (path: string) => ({
  ...createLibraryWithCollections(path, [{ folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
    prompts: [{ id: 'task', title: 'Keep Me', promptText: 'Preserved task body.' }] }]),
  ...createLibraryWithInstructionSetCollections(path, [{ folderName: 'Instruction Sets', displayName: 'Instruction Sets', collectionId: 'instructionSets',
    instructionSets: [{ id: 'wrapper', title: 'Shared Wrapper', instructionSetText: 'Before [[PROMPT_TEXT]] After' }] }])
})

/** Three projects expose directory swaps and deletion followed by reuse of the same path. */
const batchLibraryFiles = (path: string) => ({
  ...libraryFiles(path),
  ...Object.fromEntries(Object.entries(createLibraryWithCollections(path, [{
    folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'second-tasks',
    prompts: [{ id: 'second-task', title: 'Keep Me', promptText: 'Second project content.' }]
  }])).filter(([file]) => file.startsWith(`${path}/DefaultProject/`))
    .map(([file, bytes]) => [file.replace('/DefaultProject/', '/Second/'), bytes])),
  [`${path}/Second/ProjectInfo.json`]: JSON.stringify({ id: 'second', name: 'Second' }),
  ...Object.fromEntries(Object.entries(createLibraryWithCollections(path, [{
    folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'removed-tasks',
    prompts: [{ id: 'removed-task', title: 'Removed Content', promptText: 'Restore this deleted content.' }]
  }])).filter(([file]) => file.startsWith(`${path}/DefaultProject/`))
    .map(([file, bytes]) => [file.replace('/DefaultProject/', '/Removed/'), bytes])),
  [`${path}/Removed/ProjectInfo.json`]: JSON.stringify({ id: 'removed', name: 'Removed' }),
  [`${path}/Removed/Instruction Sets`]: null
})

describe('Persisted projects', () => {
  test('creates a project, isolates collection names, and restores tabs across library switches', async ({ testSetup, electronApp }) => {
    /** Two libraries exercise both double-click transitions. */
    const path = '/libraries/project-isolation'
    /** Other library must retain its own fresh New Tab. */
    const otherPath = `${path}-other`
    testSetup.setLibraryFixtures({ ...libraryFiles(path), ...libraryFiles(otherPath) })
    testSetup.selectLibraryFixture(path)
    /** Real New Tab controls manage the new project and collection. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await testHelpers.navigateToPromptCollections('Instruction Sets')
    await mainWindow.getByTestId('new-tab-button').click()
    await openNewProject(mainWindow)
    await projectNameInput(mainWindow).fill('Second Project')
    await projectDialog(mainWindow).getByTestId('manage-project-short-description-input').fill(' Short ')
    await focusMonacoEditor(mainWindow, '[data-testid="manage-project-full-description-input"]')
    await mainWindow.keyboard.insertText('Full')
    await projectDialog(mainWindow).getByTestId('manage-projects-save-button').click()
    await expect(projectDialog(mainWindow)).toHaveCount(0)
    /** Created metadata identifies the correct project-specific create control. */
    const info = (await findProject(electronApp, 'SecondProject'))!
    expect(info).toEqual({ id: expect.stringMatching(/^[a-f0-9]{32}$/i), name: 'Second Project', folderName: 'SecondProject', shortDescription: 'Short', description: 'Full' })
    await mainWindow.getByTestId(`new-tab-new-collection-${info.id}`).click()
    await mainWindow.getByTestId('create-prompt-collection-name-input').fill('Tasks')
    await mainWindow.getByTestId('create-prompt-collection-button').click()
    // Creating the collection opens it in the New Tab's place.
    await expect(mainWindow.getByTestId('sidebar-title')).toHaveText('Tasks')
    await expect(mainWindow.getByTestId('prompt-title')).toHaveCount(0)
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['Instruction Sets', 'Tasks'])
    testSetup.selectLibraryFixture(otherPath)
    await testHelpers.setupLibraryViaUI()
    await expect(mainWindow.getByTestId('new-tab-library-title')).toHaveText('project-isolation-other')
    testSetup.selectLibraryFixture(path)
    await testHelpers.setupLibraryViaUI()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['Instruction Sets', 'Tasks'])
    await mainWindow.getByTestId('work-tab').getByRole('tab', { name: 'Tasks' }).click()
    await expect(mainWindow.getByTestId('sidebar-title')).toHaveText('Tasks')
    await mainWindow.getByTestId('work-tab').getByRole('tab').first().click()
    await expect(mainWindow.getByTestId('sidebar-title')).toHaveText('Instruction Sets')
  })

  test('renames a project from the sidebar gear and deletes the final project after confirmation', async ({ testSetup, electronApp }) => {
    /** Content bytes and filenames must survive the parent-directory rename. */
    const path = '/libraries/project-lifecycle'
    /** Fixture identities own the private preference rows. */
    const libraryId = createDeterministicId(path)
    /** Stable identity preserved by renaming and removed by deletion. */
    const projectId = createDeterministicId(`${path}:DefaultProject`)
    testSetup.setLibraryFixtures(libraryFiles(path))
    testSetup.selectLibraryFixture(path)
    /** Real selected editors are mounted while the parent project changes. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    /** Original bytes include identity and timestamps in front matter. */
    const original = await projectPrompt(electronApp, 'DefaultProject', 'Keep Me')
    // The gear immediately follows the title and opens settings to the shown project.
        await openProjectSettings(mainWindow, projectId)
    /** Manage Projects dialog opened by the sidebar gear. */
    const dialog = projectDialog(mainWindow)
    await expect(dialog.getByTestId(`manage-project-selector-${projectId}`)).toHaveAttribute('aria-pressed', 'true')
    await projectNameInput(mainWindow).fill('Renamed Project')
    await focusMonacoEditor(mainWindow, '[data-testid="manage-project-full-description-input"]')
    await mainWindow.keyboard.insertText('New description')
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow)).toHaveText('Renamed Project')
    await expect(projectNames(mainWindow)).toHaveText('Renamed Project')
    expect((await findProject(electronApp, 'RenamedProject'))!).toMatchObject({ id: projectId, name: 'Renamed Project', description: 'New description' })
    expect(await projectPrompt(electronApp, 'RenamedProject', 'Keep Me')).toEqual(original)
    expect(await findProject(electronApp, 'DefaultProject').then(Boolean)).toBe(false)
    // A subsequent editor command must use the relocated persistence path.
    await mainWindow.evaluate(() => window.playwrightTestControls!.notes.renameOwner('prompt', 'task', 'After Rename'))
    expect(await projectPrompt(electronApp, 'RenamedProject', 'After Rename').then(Boolean)).toBe(true)
    // Deleting a saved project requires the typed confirmation and waits for Save.
    await openProjectSettings(mainWindow, projectId)
    await dialog.getByTestId('manage-projects-delete-button').click()
    /** Destructive confirmation shown above Manage Projects. */
    const confirmation = mainWindow.getByRole('dialog', { name: 'Delete Project' })
    await expect(confirmation.getByTestId('dialog-subtitle')).toHaveText('Renamed Project')
    await expect(confirmation.getByTestId('manage-projects-confirm-delete-button')).toBeDisabled()
    await confirmation.getByRole('textbox', { name: 'Type confirm to delete this project.' }).fill('confirm')
    await confirmation.getByTestId('manage-projects-confirm-delete-button').click()
    await expect(confirmation).toHaveCount(0)
    await expect(dialog.locator(projectSelectorItems)).toHaveCount(0)
    expect(await findProject(electronApp, 'RenamedProject').then(Boolean)).toBe(true)
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(projectNames(mainWindow)).toHaveCount(0)
    expect(await findProject(electronApp, 'RenamedProject').then(Boolean)).toBe(false)
    expect(await rows(electronApp, 'SELECT id FROM content.library')).toHaveLength(1)
    expect(await readLibraryState(electronApp, libraryId, 'collection-order', projectId)).toBeNull()
    expect(await readLibraryState(electronApp, libraryId, 'collection-favorites', projectId)).toBeNull()
    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    testSetup.selectLibraryFixture(path)
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await expect(projectNames(mainWindow)).toHaveCount(0)
    expect(await findProject(electronApp, 'DefaultProject').then(Boolean)).toBe(false)
  })

  test('validates the project name in the dialog and retries a draft after a failed SQLite write', async ({ testSetup, electronApp }) => {
    /** The original project remains selectable after each rejected operation. */
    const path = '/libraries/project-validation'
    /** Minimal fixture starts with a persisted but empty default project. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal', path } })
    await openNewProject(mainWindow)
    /** Manage Projects dialog holding one new draft. */
    const dialog = projectDialog(mainWindow)
    /** Required name field validated against collection naming rules and sibling projects. */
    const name = projectNameInput(mainWindow)
    /** Batched save disabled while any draft is invalid. */
    const save = dialog.getByTestId('manage-projects-save-button')
    await expect(save).toBeDisabled()
    for (const [value, error] of [
      ['default project', 'A project with this name already exists'],
      ['Bad/Name', 'Project name contains illegal characters: < > : " / \\ | ? *'],
      ['   ', 'Project name cannot be empty']
    ] as const) {
      await name.fill(value)
      await expect(dialog.getByTestId('manage-project-name-error')).toHaveText(error)
      await expect(save).toBeDisabled()
    }
    await name.fill('Retry Project')
    await expect(dialog.getByTestId('manage-project-name-error')).toHaveCount(0)
    await expect(save).toBeEnabled()
    await runSqlStatement(electronApp, `CREATE TRIGGER reject_project_create BEFORE INSERT ON library_state WHEN NEW.state_type = 'project-order' BEGIN SELECT RAISE(ABORT, 'Project create failure'); END`)
    // Main failure exercises the production optimistic rollback and staged filesystem cleanup.
    await save.click()
    await expect(dialog.getByTestId('management-dialog-error')).toHaveText('Failed to save project changes. Please try again.')
    await expect.poll(() => testSetup.getRendererErrors().some((error) => error.message.includes('Project create failure'))).toBe(true)
    await expect(projectNames(mainWindow)).toHaveCount(1)
    expect(await findProject(electronApp, 'RetryProject').then(Boolean)).toBe(false)
    await runSqlStatement(electronApp, 'DROP TRIGGER reject_project_create')
    testSetup.removeRendererErrorsContaining('Project create failure')
    // The dialog keeps the stable draft, so saving again creates its starter collections.
    await save.click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow)).toHaveText(['Default Project', 'Retry Project'])
    await expect(projectNames(mainWindow).last()).toHaveText('Retry Project')
  })

  test('keeps instruction sets library-wide and repairs, reorders, and deletes projects independently', async ({ testSetup, electronApp }) => {
    /** An instruction-set-only project makes cross-project availability observable through the real picker. */
    const path = '/libraries/project-order'
    /** Existing order is preserved before alphabetically appended discoveries. */
    const defaultId = createDeterministicId(`${path}:DefaultProject`)
    /** Disk project identities remain stable across reopening. */
    const alphaId = createDeterministicId(`${path}:Alpha`)
    /** Zeta owns the instruction set collection used by the default project's task. */
    const zetaId = createDeterministicId(`${path}:Zeta`)
    /** Relocate only the instruction set collection; its IDs and content remain unchanged. */
    const filesystem = Object.fromEntries(Object.entries(libraryFiles(path)).map(([file, bytes]) => [
      file.replace(`${path}/DefaultProject/Instruction Sets/Instruction Sets`, `${path}/Zeta/Instruction Sets/Instruction Sets`), bytes
    ]))
    filesystem[`${path}/Zeta/Prompts`] = null
    filesystem[`${path}/Zeta/ProjectInfo.json`] = JSON.stringify({ id: zetaId, name: 'Zeta' })
    filesystem[`${path}/Alpha/Prompts`] = null
    filesystem[`${path}/Alpha/Instruction Sets`] = null
    filesystem[`${path}/Alpha/ProjectInfo.json`] = JSON.stringify({ id: alphaId, name: 'Alpha' })
    await seedLibraryState(electronApp, createDeterministicId(path), 'project-order', null, { ids: ['missing', defaultId, defaultId] })
    testSetup.setLibraryFixtures(filesystem)
    testSetup.selectLibraryFixture(path)
    /** Existing rail and instruction set picker provide user-visible evidence of the persisted graph. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await expect(projectNames(mainWindow)).toHaveText(['Default Project', 'Alpha', 'Zeta'])
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    await mainWindow.getByTestId('prompt-instruction-set-button').click()
    await expect(mainWindow.getByTestId('prompt-tree-instruction-set-prompt-wrapper')).toBeVisible()
    await mainWindow.getByTestId('prompt-tree-instruction-set-prompt-wrapper').click()
    await mainWindow.getByTestId('prompt-instruction-set-confirm-button').click()
    await expect.poll(async () => (await readRecord(electronApp, 'prompt', 'task'))?.instructionSets).toEqual([{ id: 'wrapper' }])
    // New projects append without disturbing existing or discovered positions.
    await openNewProject(mainWindow)
    await projectNameInput(mainWindow).fill('Fresh Project')
    await projectDialog(mainWindow).getByTestId('manage-projects-save-button').click()
    await expect(projectDialog(mainWindow)).toHaveCount(0)
    await expect(projectNames(mainWindow)).toHaveText(['Default Project', 'Alpha', 'Zeta', 'Fresh Project'])
    /** Generated identity of the project created through the dialog. */
    const createdId = (await findProject(electronApp, 'FreshProject'))!.id
    // Dragging Zeta above the first project button saves the new order on drop.
    await beginPointerDrag(mainWindow, projectButtonSelector('Zeta'))
    await moveActiveDragToTarget(mainWindow, projectButtonSelector('Default Project'))
    await finishActiveDrag(mainWindow)
    await expect.poll(() => readLibraryState(electronApp, createDeterministicId(path), 'project-order', null))
      .toEqual({ ids: [zetaId, defaultId, alphaId, createdId] })
    await expect(projectNames(mainWindow)).toHaveText(['Zeta', 'Default Project', 'Alpha', 'Fresh Project'])
    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    testSetup.selectLibraryFixture(path)
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await expect(projectNames(mainWindow)).toHaveText(['Zeta', 'Default Project', 'Alpha', 'Fresh Project'])
    expect(await readLibraryState(electronApp, createDeterministicId(path), 'project-order', null)).toEqual({ ids: [zetaId, defaultId, alphaId, createdId] })
    // Removing the selected project returns Home and removes only its own content.
    await openProjectSettings(mainWindow, zetaId)
    await deleteProject(mainWindow, zetaId)
    await projectDialog(mainWindow).getByTestId('manage-projects-save-button').click()
    await expect(mainWindow.getByTestId('new-tab-screen')).toBeVisible()
    await expect(projectNames(mainWindow)).toHaveText(['Default Project', 'Alpha', 'Fresh Project'])
    expect(await findProject(electronApp, 'Zeta').then(Boolean)).toBe(false)
    expect(await projectPrompt(electronApp, 'DefaultProject', 'Keep Me').then(Boolean)).toBe(true)
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    await expect(mainWindow.getByRole('tab', { selected: true })).toHaveText('Tasks')
  })

  test('saves mixed project changes, swaps names, and reuses deleted directories without changing selection', async ({ testSetup, electronApp }) => {
    /** Identical relative content paths in different projects expose accidental cross-project deletion. */
    const path = '/libraries/project-batch'
    /** Fixture identities own the private preference rows. */
    const libraryId = createDeterministicId(path)
    /** Selected project whose content moves into the Second directory. */
    const defaultId = createDeterministicId(`${path}:DefaultProject`)
    testSetup.setLibraryFixtures(batchLibraryFiles(path))
    testSetup.selectLibraryFixture(path)
    /** Real selected content stays mounted while its project directory changes. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    /** Byte-for-byte comparisons verify that project renames do not rewrite content. */
    const original = await projectPrompt(electronApp, 'DefaultProject', 'Keep Me')
    /** Second project owns a different prompt at the same relative filename. */
    const second = await projectPrompt(electronApp, 'Second', 'Keep Me')
    // One save mixes two swaps, one confirmed deletion, two creations, and a discarded draft.
    await openProjectSettings(mainWindow, defaultId)
    /** Manage Projects dialog opened to the selected project. */
    const dialog = projectDialog(mainWindow)
    await expect(dialog.getByTestId(`manage-project-selector-${defaultId}`)).toHaveAttribute('aria-pressed', 'true')
    await projectNameInput(mainWindow).fill('Second')
    await expect(dialog.getByTestId('manage-project-name-error')).toHaveText('A project with this name already exists')
    await expect(dialog.getByTestId('manage-projects-save-button')).toBeDisabled()
    await dialog.getByTestId('manage-project-selector-second').click()
    await projectNameInput(mainWindow).fill('Default Project')
    await deleteProject(mainWindow, 'removed')
    for (const name of ['Removed', 'Extra']) {
      await dialog.getByTestId('manage-projects-new-button').click()
      await projectNameInput(mainWindow).fill(name)
    }
    // New drafts are discarded without a confirmation.
    await dialog.getByTestId('manage-projects-new-button').click()
    await dialog.getByTestId('manage-projects-delete-button').click()
    await expect(mainWindow.getByRole('dialog', { name: 'Delete Project' })).toHaveCount(0)
    await expect(dialog.locator(projectSelectorItems)).toHaveText([/Second\s*3 collections/, /Default Project\s*2 collections/, /Removed\s*3 collections/, /Extra\s*3 collections/])
    /** Stable identity allocated for the draft that reuses the deleted directory. */
    const replacementId = (await dialog.locator(projectSelectorItems).nth(2).getAttribute('data-testid'))!.replace('manage-project-selector-', '')
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow).filter({ hasText: /Second/ })).toBeVisible()
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab').first()).toHaveText('Tasks')
    await expect(projectNames(mainWindow)).toHaveText(['Second', 'Default Project', 'Removed', 'Extra'])
    expect(await projectPrompt(electronApp, 'Second', 'Keep Me')).toEqual(original)
    expect(await projectPrompt(electronApp, 'DefaultProject', 'Keep Me')).toEqual(second)
    expect((await findProject(electronApp, 'Removed'))!.id).toBe(replacementId)
    expect(await readRecord(electronApp, 'promptCollection', 'removed-tasks').then(Boolean)).toBe(false)
    expect(await rows(electronApp, `SELECT json_extract(data, '$.displayName') AS name FROM content.records
      JOIN content.project_collections ON collection_id = id WHERE kind = 'promptCollection' AND project_id = ${toSqlText(replacementId)} ORDER BY name`))
      .toEqual([{ name: 'My Instruction Sets' }, { name: 'My Routines' }, { name: 'My Tasks' }])
    expect(await readLibraryState(electronApp, libraryId, 'collection-order', 'removed')).toBeNull()
    expect(await readLibraryState(electronApp, libraryId, 'collection-favorites', defaultId)).toBeNull()
    await testHelpers.navigateToHomeScreen()
    await testHelpers.clearLibraryViaUI()
    testSetup.selectLibraryFixture(path)
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await expect(projectNames(mainWindow)).toHaveText(['Second', 'Default Project', 'Removed', 'Extra'])
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-second-tasks').click()
    // Delete the other populated project and rename the selected project into its old directory.
    await openProjectSettings(mainWindow, 'second')
    await deleteProject(mainWindow, defaultId)
    await dialog.getByTestId('manage-project-selector-second').click()
    await projectNameInput(mainWindow).fill('Second')
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow).filter({ hasText: /Second/ })).toBeVisible()
    expect(await projectPrompt(electronApp, 'Second', 'Keep Me')).toEqual(second)
    await mainWindow.evaluate(() => window.playwrightTestControls!.notes.renameOwner('prompt', 'second-task', 'After Batch'))
    expect(await projectPrompt(electronApp, 'Second', 'After Batch').then(Boolean)).toBe(true)
  })

  test('reorders projects with Manage Projects drag handles without changing the selected draft', async ({ testSetup, electronApp }) => {
    /** Three saved projects give the dragged row more than one destination. */
    const path = '/libraries/project-dialog-reorder'
    /** Fixture identity owning the private project order. */
    const libraryId = createDeterministicId(path)
    /** Selected project whose editor must stay open while another row moves. */
    const defaultId = createDeterministicId(`${path}:DefaultProject`)
    testSetup.setLibraryFixtures(batchLibraryFiles(path))
    testSetup.selectLibraryFixture(path)
    /** Real dialog rows are dragged with the mouse. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    await openProjectSettings(mainWindow, defaultId)
    /** Manage Projects dialog opened to the selected project. */
    const dialog = projectDialog(mainWindow)
    /** Row dragged above the selected project. */
    const secondRow = dialog.getByTestId('manage-project-selector-second')
    await expect(dialog.locator(projectSelectorItems)).toHaveText([/Default Project/, /Removed/, /Second/])
    await expect(dialog.getByTestId('manage-projects-save-button')).toBeDisabled()
    await dialog.getByTestId('manage-projects-drag-handle-second').hover()
    await expect(dialog.getByTestId('manage-projects-drag-handle-second')).toHaveCSS('cursor', 'grab')
    // Dragging previews the new order live with the Show All dragged-row styling and no ghost.
    await watchTextSelectionStarts(mainWindow)
    await beginPointerDrag(mainWindow, '[data-testid="manage-project-selector-second"]')
    await expect(secondRow).toHaveAttribute('data-row-state', 'dragging')
    await expect(secondRow).toHaveCSS('background-color', await resolvePaletteColor(mainWindow.locator('body'), '--ui-info-normal-surface'))
    await expect(secondRow).toHaveCSS('border-top-color', await resolvePaletteColor(mainWindow.locator('body'), '--ui-info-muted-border'))
    await expect(mainWindow.locator(dragGhostSelector)).toHaveCount(0)
    await moveActiveDragToTarget(mainWindow, `[data-testid="manage-project-selector-${defaultId}"]`)
    await expect(dialog.locator(projectSelectorItems)).toHaveText([/Second/, /Default Project/, /Removed/])
    await expect(dialog.getByTestId(`manage-project-selector-${defaultId}`)).toHaveAttribute('data-row-state', 'drag-active')
    await expect(dialog.getByTestId('manage-project-selector-removed')).toHaveAttribute('data-row-state', 'drag-idle')
    await finishActiveDrag(mainWindow)
    // The drop keeps the selected draft, highlights no text, and waits for Save Changes.
    expect(await didStartTextSelection(mainWindow)).toBe(false)
    await expect(secondRow).toHaveAttribute('aria-pressed', 'false')
    await expect(dialog.getByTestId(`manage-project-selector-${defaultId}`)).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByTestId('manage-project-name-input')).toHaveValue('Default Project')
    await expect(dialog.getByTestId('manage-projects-save-button')).toBeEnabled()
    await expect(projectNames(mainWindow)).toHaveText(['Default Project', 'Removed', 'Second'])
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow)).toHaveText(['Second', 'Default Project', 'Removed'])
    await expect(projectNames(mainWindow).filter({ hasText: /Default Project/ })).toBeVisible()
    await expect.poll(() => readLibraryState(electronApp, libraryId, 'project-order', null))
      .toEqual({ ids: ['second', defaultId, 'removed'] })
    // Dragging from the handle works too, and closing discards the unsaved reorder.
    await openProjectSettings(mainWindow, defaultId)
    await beginPointerDrag(mainWindow, '[data-testid="manage-projects-drag-handle-removed"]')
    await moveActiveDragToTarget(mainWindow, '[data-testid="manage-project-selector-second"]')
    await finishActiveDrag(mainWindow)
    await expect(dialog.locator(projectSelectorItems)).toHaveText([/Removed/, /Second/, /Default Project/])
    await dialog.getByTestId('manage-projects-close-button').click()
    await mainWindow.getByTestId('management-dialog-discard-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow)).toHaveText(['Second', 'Default Project', 'Removed'])
    await openProjectSettings(mainWindow, defaultId)
    await expect(dialog.locator(projectSelectorItems)).toHaveText([/Second/, /Default Project/, /Removed/])
    expect(await readLibraryState(electronApp, libraryId, 'project-order', null)).toEqual({ ids: ['second', defaultId, 'removed'] })
  })



  test('rejects malformed batch IPC payloads, invalid metadata, and duplicate retained identities without changing projects', async ({ testSetup }) => {
    /** Direct IPC verifies main validation independently of the renderer wrapper. */
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    /** Original library supplies real owned identities for otherwise malformed commands. */
    const before = await mainWindow.evaluate(() => window.playwrightTestControls!.projects.getLibrary()!)
    /** Exact public fields accepted for an existing project. */
    const project = { id: before.projects[0].id, name: 'Default Project' }
    for (const command of [
      { libraryId: before.id, projects: [], extra: true },
      { libraryId: before.id, projects: [{ project }] },
      { libraryId: before.id, projects: [{ project: { ...project, folderName: 'Injected' }, starterCollections: null }] },
      { libraryId: before.id, projects: [{ project, starterCollections: { promptCollectionId: 'p' } }] },
      { libraryId: before.id, projects: [{ project, starterCollections: { promptCollectionId: 'p', instructionSetCollectionId: 't', extra: true } }] }
    ]) {
      /** The real handler must reject the entire command before planning or persisting. */
      const result = await mainWindow.evaluate((command) => window.electron.ipcRenderer.invoke('save-projects', {
        requestId: crypto.randomUUID(), clientId: window.ipcClientId, payload: { command, expectations: [] }
      }), command)
      expect(result).toMatchObject({ success: false, error: 'Invalid request payload' })
    }
    // Invalid metadata and duplicate retained IDs must fail in the planner before any optimistic project change.
    for (const [projects, expected] of [
      [[project, { id: 'invalid-project', name: 'default project' }], 'A project with this name already exists'],
      [[project, { id: 'invalid-project', name: 'Bad/Name' }], 'Project name contains illegal characters'],
      [[project, project], 'Duplicate project identity']
    ] as const) {
      /** Wrapper validation uses the same deterministic planner as main. */
      const error = await mainWindow.evaluate(async (projects) => {
        /** Production command API reached only by Playwright for data the dialog cannot submit. */
        const api = window.playwrightTestControls!.projects
        try { await api.saveProjects(api.getLibrary()!.id, [...projects]); return null }
        catch (error) { return String(error) }
      }, projects)
      expect(error).toContain(expected)
    }
    expect(await mainWindow.evaluate(() => window.playwrightTestControls!.projects.getLibrary()!)).toEqual(before)
  })

  test('restores every project after a mixed dialog save fails during a database write and can retry', async ({ testSetup, electronApp }) => {
    /** Late failure occurs after existing projects have been renamed and another deleted. */
    const path = '/libraries/project-batch-rollback'
    testSetup.setLibraryFixtures(batchLibraryFiles(path))
    testSetup.selectLibraryFixture(path)
    /** A selected project verifies optimistic rollback as well as disk restoration. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    await showCollectionBrowser(mainWindow)
    await mainWindow.getByTestId('new-tab-collection-tasks').click()
    /** Complete opening renderer graph must be restored on rejection. */
    const before = await mainWindow.evaluate(() => window.playwrightTestControls!.projects.getLibrary()!)
    /** Original content remains owned by its original identity after rollback. */
    const original = await projectPrompt(electronApp, 'DefaultProject', 'Keep Me')
    /** The other swapped directory must also be restored, with different bytes at the same relative path. */
    const second = await projectPrompt(electronApp, 'Second', 'Keep Me')
    /** Deleted child content must be restored alongside its project directory. */
    const removed = await projectPrompt(electronApp, 'Removed', 'Removed Content')
    /** Public metadata is written before renames and must also roll back byte-for-byte. */
    const metadata = await Promise.all(['DefaultProject', 'Second', 'Removed'].map((folder) =>
      findProject(electronApp, folder)))
    /** Deleted project preferences must survive the failed transaction. */
    const removedOrder = await readLibraryState(electronApp, before.id, 'collection-order', 'removed')
    // Two swaps, one confirmed deletion, and a replacement for the deleted directory are staged together.
    await openProjectSettings(mainWindow, createDeterministicId(`${path}:DefaultProject`))
    /** Manage Projects dialog that keeps its drafts across the failed save. */
    const dialog = projectDialog(mainWindow)
    await projectNameInput(mainWindow).fill('Second')
    await dialog.getByTestId('manage-project-selector-second').click()
    await projectNameInput(mainWindow).fill('Default Project')
    await deleteProject(mainWindow, 'removed')
    await dialog.getByTestId('manage-projects-new-button').click()
    await projectNameInput(mainWindow).fill('Removed')
    /** Stable identity allocated for the replacement draft. */
    const replacementId = (await dialog.locator(projectSelectorItems).last().getAttribute('data-testid'))!.replace('manage-project-selector-', '')
    await runSqlStatement(electronApp, "CREATE TRIGGER content.reject_project BEFORE INSERT ON projects BEGIN SELECT RAISE(ABORT, 'Injected project write failure'); END")
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog.getByTestId('management-dialog-error')).toHaveText('Failed to save project changes. Please try again.')
    await expect.poll(() => testSetup.getRendererErrors().some((error) => error.message.includes('Injected project write failure'))).toBe(true)
    testSetup.removeRendererErrorsContaining('Injected project write failure')
    expect(await mainWindow.evaluate(() => window.playwrightTestControls!.projects.getLibrary()!)).toEqual(before)
    await expect(projectNames(mainWindow).filter({ hasText: /Default Project/ })).toBeVisible()
    expect(await projectPrompt(electronApp, 'DefaultProject', 'Keep Me')).toEqual(original)
    expect(await projectPrompt(electronApp, 'Second', 'Keep Me')).toEqual(second)
    expect((await findProject(electronApp, 'Removed'))!.id).toBe('removed')
    expect(await projectPrompt(electronApp, 'Removed', 'Removed Content')).toEqual(removed)
    expect(await Promise.all(['DefaultProject', 'Second', 'Removed'].map((folder) =>
      findProject(electronApp, folder)))).toEqual(metadata)
    expect(await readLibraryState(electronApp, before.id, 'collection-order', 'removed')).toEqual(removedOrder)
    expect(await readLibraryState(electronApp, before.id, 'project-order', null)).toEqual({ ids: before.projects.map((project) => project.id) })
    expect(await readLibraryState(electronApp, before.id, 'collection-order', replacementId)).toBeNull()
    await runSqlStatement(electronApp, 'DROP TRIGGER content.reject_project')
    // The dialog keeps every draft, so saving again retries the same batch.
    await dialog.getByTestId('manage-projects-save-button').click()
    await expect(dialog).toHaveCount(0)
    await expect(projectNames(mainWindow).filter({ hasText: /Second/ })).toBeVisible()
    expect(await projectPrompt(electronApp, 'Second', 'Keep Me')).toEqual(original)
    expect((await findProject(electronApp, 'Removed'))!.id).toBe(replacementId)
  })
})
