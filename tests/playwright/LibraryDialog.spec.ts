import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { basename, join } from 'node:path'
import { readFile, readdir, stat } from 'node:fs/promises'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithWorkflowCollections } from '../fixtures/LibraryFixtures'
import { readRecord, rows } from '../helpers/LibraryDatabaseHelpers'
import { readClipboardText, stubClipboard } from '../helpers/ClipboardHelpers'
import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { readUserPersistence, readLibraryState, runSqlQuery, runSqlStatement, seedUserPersistence, seedLibraryState, toSqlText } from '../helpers/UserPersistenceHelpers'

/** Managed-library lifecycle across the real renderer, main connection and profile filesystem. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Fixture records for an independently named library. */
const fixture = (path: string, name: string, id: string) => createLibraryWithCollections(path, [{
  folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
  prompts: [{ id: 'task', title: 'Plan', promptText: 'Preserve this text' }]
}], { settings: { libraryId: id, libraryName: name } })

describe('Managed library databases', () => {
  test('repairs private order once and removes orphan rows only from the opened library', async ({ testSetup, electronApp }) => {
    /** Published fixture with portable membership and a valid private collection order. */
    const path = '/libraries/order-repair'
    testSetup.setLibraryFixtures(fixture(path, 'Order Repair', 'repair'))
    testSetup.selectLibraryFixture(path)
    /** The library file must survive private repairs byte for byte. */
    const entry = await testSetup.prepareLibraryFixture()
    /** Portable bytes before either open. */
    const originalFile = await readFile(entry.path)
    /** The same removed project ID still has preferences in a different library. */
    const orphanOrder = { entries: [{ kind: 'collection', id: 'remembered' }] }
    await seedLibraryState(electronApp, entry.id, 'project-order', null, { ids: ['removed'] })
    for (const id of [entry.id, 'other']) await seedLibraryState(electronApp, id, 'collection-order', 'removed', orphanOrder)
    await runSqlStatement(electronApp, 'CREATE TEMP TABLE order_writes (operation TEXT, kind TEXT)')
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER track_saved_order BEFORE INSERT ON library_state
      WHEN NEW.state_type IN ('project-order', 'collection-order')
      BEGIN INSERT INTO order_writes VALUES ('save', NEW.state_type); END`)
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER track_deleted_order BEFORE DELETE ON library_state
      WHEN OLD.state_type IN ('project-order', 'collection-order')
      BEGIN INSERT INTO order_writes VALUES ('delete', OLD.state_type); END`)

    /** Open the prepared file twice through the picker, including a full close between opens. */
    const { testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.setupLibraryViaUI()
    /** Only the stale project list and the orphan row require writes on the first open. */
    const expectedWrites = [{ operation: 'delete', kind: 'collection-order' }, { operation: 'save', kind: 'project-order' }]
    expect(await rows(electronApp, 'SELECT * FROM order_writes ORDER BY operation')).toEqual(expectedWrites)
    expect(await readLibraryState(electronApp, entry.id, 'project-order', null)).toEqual({
      ids: (await rows(electronApp, 'SELECT id FROM content.projects')).map((row) => row.id)
    })
    expect(await readLibraryState(electronApp, entry.id, 'collection-order', 'removed')).toBeNull()
    expect(await readLibraryState(electronApp, 'other', 'collection-order', 'removed')).toEqual(orphanOrder)
    await testHelpers.clearLibraryViaUI()
    await testHelpers.setupLibraryViaUI()
    expect(await rows(electronApp, 'SELECT * FROM order_writes ORDER BY operation')).toEqual(expectedWrites)
    expect(await readFile(entry.path)).toEqual(originalFile)
  })

  test('retries portable seeding and private initialization failures with the previous library open', async ({ testSetup, electronApp }) => {
    /** Keep a real library attached while the new file and its private state are created. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await testHelpers.navigateToHomeScreen()
    await waitForRendererPersistence(mainWindow)
    /** The previously open file must survive both failed and successful creation. */
    const originalPath = (await readUserPersistence(electronApp)).lastLibraryPath!
    /** Portable project and collection membership before the new library is published. */
    const originalFile = await readFile(originalPath)
    /** Read the active attachment while the failed creation dialog is still open. */
    const projectsSql = 'SELECT id, data FROM content.projects ORDER BY id'
    /** Every library's order and both halves of each tab session must roll back together. */
    const privateSql = "SELECT * FROM library_state WHERE state_type IN ('project-order','collection-order','window-tabs','tab-user','tab-machine') ORDER BY rowid"
    /** Current attachment's project records. */
    const originalProjects = await rows(electronApp, projectsSql)
    /** Private profile rows before the failure. */
    const originalState = await rows(electronApp, privateSql)
    /** The catalog must lose the failed file so the same name is available on retry. */
    const catalog = join(await electronApp.evaluate(({ app }) => app.getPath('userData')), 'Libraries')
    /** Managed files present before Create is submitted. */
    const originalFiles = (await readdir(catalog)).sort()
    await mainWindow.getByTestId('create-library-button').click()
    await mainWindow.getByTestId('create-library-name-input').fill('Creation Retry')
    // The fixture can create an empty file, but the domain connection cannot seed its attached database.
    await runSqlStatement(electronApp, 'PRAGMA query_only = ON')
    try {
      await mainWindow.getByTestId('create-library-submit-button').click()
      const submitError = mainWindow.getByTestId('create-library-submit-error')
      await expect(submitError).toContainText('readonly')
      /** The error floats just above the button that failed, aligned with its right edge. */
      const errorBox = (await submitError.boundingBox())!
      /** Button that anchors the error. */
      const submitBox = (await mainWindow.getByTestId('create-library-submit-button').boundingBox())!
      expect(Math.abs(submitBox.y - 2 - (errorBox.y + errorBox.height))).toBeLessThanOrEqual(1)
      expect(Math.abs(submitBox.x + submitBox.width - (errorBox.x + errorBox.width))).toBeLessThanOrEqual(1)
      expect((await readdir(catalog)).sort()).toEqual(originalFiles)
      expect(await rows(electronApp, privateSql)).toEqual(originalState)
      expect(await rows(electronApp, projectsSql)).toEqual(originalProjects)
    } finally {
      await runSqlStatement(electronApp, 'PRAGMA query_only = OFF')
    }
    await runSqlStatement(electronApp, `CREATE TEMP TRIGGER reject_starter_tabs BEFORE INSERT ON library_state
      WHEN NEW.state_type = 'tab-machine' AND NEW.library_id != (SELECT id FROM content.library)
      BEGIN SELECT RAISE(ABORT, 'Starter tabs failed'); END`)
    await mainWindow.getByTestId('create-library-submit-button').click()
    await expect(mainWindow.getByTestId('create-library-submit-error')).toContainText('Starter tabs failed')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    expect((await readdir(catalog)).sort()).toEqual(originalFiles)
    expect(await rows(electronApp, privateSql)).toEqual(originalState)
    expect(await rows(electronApp, projectsSql)).toEqual(originalProjects)
    expect((await readUserPersistence(electronApp)).lastLibraryPath).toBe(originalPath)
    await runSqlStatement(electronApp, 'DROP TRIGGER reject_starter_tabs')
    await mainWindow.getByTestId('create-library-submit-button').click()
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Workflows'])
    expect(await rows(electronApp, 'SELECT name FROM content.library')).toEqual([{ name: 'Creation Retry' }])
    expect(await readFile(originalPath)).toEqual(originalFile)
  })

  test('renames the default library file and restores its content and tabs at the new path', async ({ testSetup, electronApp }) => {
    /** The real first-launch database is also the source of the example to edit. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ firstLaunch: true })
    await mainWindow.getByRole('button', { name: 'Open My Tasks' }).click()
    /** Library identity also owns the user's saved tab session. */
    const libraryIdentity = async () => (await runSqlQuery(electronApp, 'SELECT id FROM content.library')).rows![0].id
    /** Renaming must retain the same file contents and private session owner. */
    const originalId = await libraryIdentity()
    await mainWindow.getByTestId('prompt-title').first().fill('Keep this edit')
    await mainWindow.getByTestId('new-tab-button').click()
    await testHelpers.navigateToHomeScreen()
    /** A second managed file exercises the same collision rules as Create. */
    const other = '/libraries/other'
    testSetup.setLibraryFixtures(fixture(other, 'Other Library', 'other'))
    testSetup.selectLibraryFixture(other)
    await testSetup.prepareLibraryFixture()
    await mainWindow.getByTestId('library-title-edit').click()
    /** Name is prefilled and remains editable after a validation error. */
    const name = mainWindow.getByTestId('rename-library-name-input')
    /** Rename submits the current library without recreating its contents. */
    const submit = mainWindow.getByTestId('rename-library-submit-button')
    await expect(name).toHaveValue('Default Library')
    await name.fill('otherlibrary')
    await expect(submit).toBeDisabled()
    await name.press('Enter')
    await expect(mainWindow.getByTestId('rename-library-name-error')).toContainText('already exists')
    await expect(mainWindow.getByTestId('rename-library-submit-error')).toHaveCount(0)
    await name.fill('Writing Desk')
    await name.press('Enter')
    /** The managed filename, SQLite identity, and remembered path must agree after rename. */
    const profile = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    /** Windows startup and Explorer both use this managed path. */
    const renamed = join(profile, 'Libraries', 'WritingDesk.cthulhuprompt')
    await expect(mainWindow.getByTestId('library-ready-path')).toHaveText(renamed)
    await expect(mainWindow.getByTestId('home-primary-card')).toContainText('Writing Desk')
    await expect.poll(async () => (await readUserPersistence(electronApp)).lastLibraryPath).toBe(renamed)
    expect((await readdir(join(profile, 'Libraries'))).filter((file) => file.endsWith('.cthulhuprompt')).sort())
      .toEqual(['OtherLibrary.cthulhuprompt', 'WritingDesk.cthulhuprompt'])
    // The next preference save must use the revision committed by rename before any renderer reload.
    await mainWindow.getByTestId('nav-button-settings').click()
    await mainWindow.getByTestId('app-sidebar-toggle-button').click()
    await expect.poll(async () => (await readLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID))?.appSidebarExpanded).toBe(false)
    expect((await readUserPersistence(electronApp)).lastLibraryPath).toBe(renamed)
    await testHelpers.navigateToHomeScreen()
    // Reload only once this navigation has replaced Settings in the saved tab session.
    await expect.poll(async () => (await readLibraryState(electronApp, String(originalId), 'window-tabs', MAIN_WINDOW_ID))?.selectedTabId)
      .toBe('home')
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('library-ready-path')).toHaveText(renamed)
    expect(await libraryIdentity()).toBe(originalId)
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Workflows', 'New Tab'])
    await mainWindow.getByRole('tab', { name: 'My Tasks', exact: true }).click()
    await expect(mainWindow.getByTestId('prompt-title').first()).toHaveValue('Keep this edit')
  })

  test('returns both committed rename revisions before reopening the library', async ({ testSetup, electronApp }) => {
    const { mainWindow } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    await waitForRendererPersistence(mainWindow)
    /** Use the attached identity exactly as the Home dialog does. */
    const [{ id }] = await rows(electronApp, 'SELECT id FROM content.library')
    /** Inspect the lifecycle response before a reload can hydrate either entity again. */
    const rename = (libraryName: string) => mainWindow.evaluate((payload) => window.electron.ipcRenderer.invoke('rename-library', {
      requestId: payload.libraryName, clientId: window.ipcClientId, payload
    }), { libraryId: id, libraryName })
    /** Starting revisions after an actual rename in this process. */
    const first = await rename('First Rename')
    expect(first.success).toBe(true)
    /** The second command must advance both targets from those exact revisions. */
    const result = await rename('Revised')
    expect(result.success).toBe(true)
    expect(basename(result.path)).toBe('Revised.cthulhuprompt')
    expect(result.snapshots).toHaveLength(2)
    expect(result.snapshots).toEqual(expect.arrayContaining([
      expect.objectContaining({ entityType: 'library', id, revision: expect.any(Number),
        data: expect.objectContaining({ libraryName: 'Revised', libraryPath: result.path }) }),
      expect.objectContaining({ entityType: 'userPersistence', id: 'user-persistence', revision: expect.any(Number),
        data: expect.objectContaining({ lastLibraryPath: result.path }) })
    ]))
    for (const snapshot of result.snapshots) {
      expect(first.snapshots).toContainEqual(expect.objectContaining({
        entityType: snapshot.entityType, id: snapshot.id, revision: snapshot.revision - 1
      }))
    }
  })

  test('shows library totals and file size, opens the selected database, and reveals it in Explorer', async ({ testSetup, electronApp }) => {
    const path = '/libraries/writing'
    testSetup.setLibraryFixtures(fixture(path, 'Story Notes', 'story'))
    /** Compare the picker with the actual managed database on disk. */
    const story = await testSetup.prepareLibraryFixture(path)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.createLibraryViaUI()
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('open-library-button').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Open Library' })
    /** The current tile leads and counts the seeded tasks, routine, and workflows. */
    const options = dialog.getByTestId('open-library-option')
    await expect(options).toHaveCount(2)
    await expect(options.first()).toHaveAttribute('aria-current', 'true')
    await expect(options.first()).toHaveAccessibleName(/Test Library.*7 Prompts.*3 Collections.*1 Project.*Open/)
    await expect(options.first().getByTitle('Currently open')).toBeVisible()
    await expect(options.first().getByTestId('library-last-opened')).toHaveCount(0)
    /** Unopened files show counts and size with no clock or timestamp. */
    const storyTile = options.nth(1)
    await expect(storyTile).toHaveAttribute('title', story.path)
    await expect(storyTile).toHaveAccessibleName(/Story Notes.*1 Prompt\b.*2 Collections.*1 Project\b/)
    await expect(storyTile).toContainText(`${Math.round((await stat(story.path)).size / 1024)} KB`)
    await expect(storyTile.getByTestId('library-last-opened')).toHaveCount(0)
    await storyTile.click()
    await testHelpers.navigateToPromptCollections('Tasks')
    await expect(mainWindow.getByTestId('prompt-title')).toHaveValue('Plan')
    expect(await readRecord(electronApp, 'prompt', 'task')).toMatchObject({ status: 'Todo', promptText: 'Preserve this text' })
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('open-library-button').click()
    await expect(options.first()).toHaveAccessibleName(/^Story Notes/)
    await expect(options.nth(1).getByTestId('library-last-opened')).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    /** The remembered path is the file that Windows Explorer should reveal. */
    const database = (await readUserPersistence(electronApp)).lastLibraryPath!
    expect(basename(database)).toBe('StoryNotes.cthulhuprompt')
    /** Each Electron fixture has its own real profile on disk. */
    const directory = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    expect(database).toBe(join(directory, 'Libraries', 'StoryNotes.cthulhuprompt'))
    expect((await readFile(database)).subarray(0, 16).toString()).toBe('SQLite format 3\0')
    await electronApp.evaluate(({ app, shell }) => { shell.showItemInFolder = (file) => { (app as any).revealedLibrary = file } })
    await mainWindow.getByTestId('home-open-library-folder-button').click()
    await expect.poll(() => electronApp.evaluate(({ app }) => (app as any).revealedLibrary)).toBe(database)
    await mainWindow.getByTestId('create-library-button').click()
    await mainWindow.getByTestId('create-library-name-input').fill('storynotes')
    await expect(mainWindow.getByTestId('create-library-submit-button')).toBeDisabled()
    await expect(mainWindow.getByTestId('create-library-name-error')).toContainText('already exists')
  })

  test('pins the restored library and sorts dated and unopened tiles with local time labels', async ({ testSetup, electronApp }) => {
    /** A fixed local noon makes Today and Yesterday independent of the time the suite runs. */
    const noon = new Date(2026, 10, 20, 12)
    /** Alphabetical names deliberately differ from the expected history order. */
    const visits = [
      ['Abby', null], ['Archive', new Date(2025, 8, 5)], ['A Z', null],
      ['Current', new Date(2024, 0, 1)], ['Recent', new Date(noon.getTime() - 59_000)],
      ['Today', new Date(noon.getTime() - 60_000)], ['Yesterday', new Date(2026, 10, 19, 16)]
    ] as const
    for (const [name, date] of visits) {
      /** The managed filename for A Z drops its space, reversing its order with Abby on disk. */
      const root = '/libraries/' + name
      /** The large archived prompt and second project exercise size and cross-project totals. */
      const files = createLibraryWithCollections(root, [{
        folderName: 'Tasks', displayName: 'Tasks', prompts: [{
          id: 'example', promptText: name === 'A Z' ? 'x'.repeat(1_300_000) : 'Example',
          status: PromptStatus.Archived, finalizedAt: '2025-09-05T12:00:00Z'
        }]
      }], { settings: { libraryId: name, libraryName: name } })
      if (name === 'A Z') files[root + '/Ideas/ProjectInfo.json'] = JSON.stringify({ id: 'ideas', name: 'Ideas' })
      testSetup.setLibraryFixtures(files)
      /** Seed visit history independently of file creation and modification times. */
      const entry = await testSetup.prepareLibraryFixture(root)
      if (date) await seedLibraryState(electronApp, entry.id, 'library-last-opened', null, { lastOpenedAt: date.getTime() }, 'machine-specific')
      if (name === 'Current') await seedUserPersistence(electronApp, { lastLibraryPath: entry.path })
    }
    /** Startup should refresh the remembered library's previous visit. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.navigateToHomeScreen()
    await expect.poll(async () => (await readLibraryState<{ lastOpenedAt: number }>(
      electronApp, 'Current', 'library-last-opened', null
    ))?.lastOpenedAt).toBeGreaterThan(new Date(2024, 0, 1).getTime())
    // Even an older timestamp must not move the open library below another tile.
    await seedLibraryState(electronApp, 'Current', 'library-last-opened', null, { lastOpenedAt: 1 }, 'machine-specific')
    await mainWindow.clock.setFixedTime(noon)
    await mainWindow.getByTestId('open-library-button').click()
    /** The two unvisited files share the last position group and sort by name. */
    const tiles = mainWindow.getByTestId('open-library-option')
    await expect(tiles).toHaveText([/^\s*Current/, /^\s*Recent/, /^\s*Today/, /^\s*Yesterday/, /^\s*Archive/, /^\s*A Z/, /^\s*Abby/])
    /** Chromium's local formats account for the user's date order and 12- or 24-hour clock. */
    const labels = await mainWindow.evaluate(() => {
      /** The two recent dates share the same local time formatting rules. */
      const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
      return [
        'Just now', 'Today, ' + time.format(new Date(2026, 10, 20, 11, 59)),
        'Yesterday, ' + time.format(new Date(2026, 10, 19, 16)),
        new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(2025, 8, 5))
      ]
    })
    await expect(tiles.getByTestId('library-last-opened')).toHaveText(labels)
    await expect(tiles.nth(5)).toHaveAccessibleName(/1 Prompt\b.*3 Collections.*2 Projects/)
    /** Use the real file length to verify MB rounding through the rendered tile. */
    const largeFile = await stat((await testSetup.prepareLibraryFixture('/libraries/A Z')).path)
    await expect(tiles.nth(5)).toContainText(`${Number((largeFile.size / 1024 ** 2).toFixed(1))} MB`)
  })

  test('keeps the original library open if remembering the renamed file fails', async ({ testSetup, electronApp }) => {
    /** Simulate a disk write failure after Windows has moved the managed file. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ firstLaunch: true })
    await mainWindow.getByRole('button', { name: 'Open My Tasks' }).click()
    await testHelpers.navigateToHomeScreen()
    /** Original path must remain usable after the transaction rolls back. */
    const original = (await readUserPersistence(electronApp)).lastLibraryPath
    await runSqlStatement(electronApp, `CREATE TRIGGER fail_rename BEFORE INSERT ON library_state
      WHEN NEW.state_type = 'application-machine' AND json_extract(NEW.data_json, '$.lastLibraryPath') LIKE '%RenameRetry.cthulhuprompt'
      BEGIN SELECT RAISE(ABORT, 'Rename write failed'); END`)
    await mainWindow.getByTestId('library-title-edit').click()
    await mainWindow.getByTestId('rename-library-name-input').fill('Rename Retry')
    await mainWindow.getByTestId('rename-library-submit-button').click()
    await expect(mainWindow.getByTestId('rename-library-submit-error')).toContainText('Rename write failed')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    expect((await readUserPersistence(electronApp)).lastLibraryPath).toBe(original)
    expect((await runSqlQuery(electronApp, 'SELECT name FROM content.library')).rows).toEqual([{ name: 'Default Library' }])
    await runSqlStatement(electronApp, 'DROP TRIGGER fail_rename')
    await mainWindow.getByTestId('rename-library-submit-button').click()
    await expect(mainWindow.getByTestId('library-ready-path')).toContainText('RenameRetry.cthulhuprompt')
  })

  test('rejects an unsupported library database version without changing it', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'minimal' } })
    const path = (await readUserPersistence(electronApp)).lastLibraryPath!
    await runSqlStatement(electronApp, 'PRAGMA content.user_version = 3')
    await testHelpers.clearLibraryViaUI()
    await mainWindow.getByTestId('open-library-button').click()
    await mainWindow.getByTestId('open-library-option').getByText('minimal', { exact: true }).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Failed to Open Library' })).toContainText('Unsupported library database version')
    // The SQLite header stores user_version as a four-byte big-endian integer at offset 60.
    expect((await readFile(path)).readUInt32BE(60)).toBe(3)
    testSetup.removeRendererErrorsContaining('IPC invocation error')
  })

  test('renames stored rulesets to workflows when a version 1 library opens', async ({ testSetup, electronApp }) => {
    /** Library whose version 1 records still use the ruleset kinds and fields. */
    const path = '/libraries/workflow-migration'
    testSetup.setLibraryFixtures({
      ...createLibraryWithWorkflowCollections(path, [{
        folderName: 'MyRulesets', displayName: 'My Rulesets', collectionId: 'starter', workflows: [
          { id: 'wrapper', title: 'Wrapper', workflowText: 'Before [[PROMPT_TEXT]] after' },
          { id: 'untitled', fallbackTitle: 'New Ruleset 2', workflowText: '' }
        ]
      }]),
      ...createLibraryWithCollections(path, [{
        folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
        prompts: [{ id: 'task', title: 'Plan', promptText: 'Body', workflows: [{ id: 'wrapper' }] }]
      }, {
        // Version 1 stored an explicit No ruleset choice, which every routine has, as null.
        folderName: 'Solo', displayName: 'Solo', promptCollectionId: 'solo',
        prompts: [{ id: 'no-workflow', title: 'Alone', promptText: 'As written', workflows: null }]
      }])
    })
    testSetup.selectLibraryFixture(path)
    /** Rewrite the current-format records with the version 1 ruleset names before opening the library through Home. */
    const { path: databasePath } = await testSetup.prepareLibraryFixture()
    await runSqlStatement(electronApp, `ATTACH DATABASE ${toSqlText(databasePath)} AS fixture`)
    await runSqlStatement(electronApp, `UPDATE fixture.records SET kind = 'promptRuleset',
      data = json_set(json_remove(data, '$.workflowText'), '$.rulesetText', json_extract(data, '$.workflowText'))
      WHERE kind = 'promptWorkflow'`)
    await runSqlStatement(electronApp, `UPDATE fixture.records SET data = json_set(json_remove(data, '$.workflows'), '$.rulesets', data -> '$.workflows')
      WHERE kind = 'prompt' AND json_type(data, '$.workflows') IS NOT NULL`)
    await runSqlStatement(electronApp, `UPDATE fixture.records SET data = replace(data, '"kind":"workflow"', '"kind":"ruleset"')
      WHERE kind = 'promptCollection'`)
    /** Confirm the fixture holds the version 1 names, so the assertions below can only pass through the upgrade. */
    expect(await rows(electronApp, `SELECT kind, json_extract(data, '$.kind') AS collectionKind, data -> '$.rulesets' AS refs
      FROM fixture.records WHERE id IN ('wrapper', 'starter', 'task', 'no-workflow') ORDER BY id`)).toEqual([
      { kind: 'prompt', collectionKind: null, refs: 'null' },
      { kind: 'promptCollection', collectionKind: 'ruleset', refs: null },
      { kind: 'prompt', collectionKind: null, refs: '[{"id":"wrapper"}]' },
      { kind: 'promptRuleset', collectionKind: null, refs: null }
    ])
    await runSqlStatement(electronApp, 'PRAGMA fixture.user_version = 1')
    await runSqlStatement(electronApp, 'DETACH DATABASE fixture')

    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.setupLibraryViaUI()
    /** Every record keeps its identity and content under the workflow kinds and fields. */
    expect(await rows(electronApp, `SELECT kind, id FROM content.records WHERE kind IN ('promptRuleset', 'promptWorkflow') ORDER BY id`))
      .toEqual([{ kind: 'promptWorkflow', id: 'untitled' }, { kind: 'promptWorkflow', id: 'wrapper' }])
    /** Upgraded workflow record that carried the ruleset text field. */
    const wrapper = await readRecord(electronApp, 'promptWorkflow', 'wrapper')
    expect(wrapper).toMatchObject({ title: 'Wrapper', workflowText: 'Before [[PROMPT_TEXT]] after' })
    expect(wrapper).not.toHaveProperty('rulesetText')
    expect(await readRecord(electronApp, 'promptWorkflow', 'untitled')).toMatchObject({ title: '', fallbackTitle: 'New Workflow 2' })
    /** Upgraded task that referenced the workflow through the ruleset field. */
    const task = await readRecord(electronApp, 'prompt', 'task')
    expect(task).toMatchObject({ workflows: [{ id: 'wrapper' }] })
    expect(task).not.toHaveProperty('rulesets')
    /** Upgraded task whose explicit No ruleset choice must stay distinct from an undecided task. */
    const noWorkflowTask = await readRecord(electronApp, 'prompt', 'no-workflow')
    expect(noWorkflowTask).toMatchObject({ workflows: null })
    expect(noWorkflowTask).not.toHaveProperty('rulesets')
    expect(await readRecord(electronApp, 'promptCollection', 'starter')).toMatchObject({
      kind: 'workflow', displayName: 'My Workflows', folderName: 'MyWorkflows',
      statusFolders: { active: { categoryOrder: { categories: [{ categoryId: null, entries: [
        { kind: 'workflow', id: 'wrapper' }, { kind: 'workflow', id: 'untitled' }
      ] }] } } }
    })
    expect(await rows(electronApp, 'PRAGMA content.user_version')).toEqual([{ user_version: 2 }])
    /** The task still resolves its workflow and copies the composed text. */
    await testHelpers.navigateToPromptCollections('Tasks')
    await stubClipboard(mainWindow)
    await expect(mainWindow.locator('.prompt-editor-metadata-workflow')).toHaveText('Wrapper')
    await mainWindow.getByTestId('prompt-copy-button').click()
    await expect.poll(() => readClipboardText(mainWindow)).toBe('Before Body after')
  })

  test('rejects a remembered folder library without publishing a database', async ({ testSetup, electronApp }) => {
    const path = '/libraries/old/old.cthulhuprompt'
    await testSetup.setupFilesystem({ [path]: JSON.stringify({ schemaVersion: 8, workspaceId: 'old', workspaceName: 'Old' }) })
    await seedUserPersistence(electronApp, { lastLibraryPath: path })
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(mainWindow.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0)
    await expect.poll(async () => (await readUserPersistence(electronApp)).lastLibraryPath).toBeNull()
    expect(await mainWindow.evaluate(() => window.electron.ipcRenderer.invoke('list-libraries'))).toEqual([])
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    testSetup.removeRendererErrorsContaining('Failed to restore last library')
  })
})
