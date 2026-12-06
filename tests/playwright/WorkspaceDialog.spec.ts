import { basename, join } from 'node:path'
import { readFile, readdir, stat } from 'node:fs/promises'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createWorkspaceWithCollections } from '../fixtures/WorkspaceFixtures'
import { findProject, readRecord, rows, seedLegacyWorkspaceVersion } from '../helpers/WorkspaceDatabaseHelpers'
import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { readUserPersistence, readWorkspaceState, runSqlQuery, runSqlStatement, seedUserPersistence, seedWorkspaceState, toSqlText } from '../helpers/UserPersistenceHelpers'

/** Managed-workspace lifecycle across the real renderer, main connection and profile filesystem. */
const { test, describe, expect } = createPlaywrightTestSuite()

/** Fixture records for an independently named workspace. */
const fixture = (path: string, name: string, id: string) => createWorkspaceWithCollections(path, [{
  folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks',
  prompts: [{ id: 'task', title: 'Plan', promptText: 'Preserve this text' }]
}], { settings: { workspaceId: id, workspaceName: name } })

describe('Managed workspace databases', () => {
  test('migrates saved task names on open and retries a failed rename atomically', async ({ testSetup, electronApp }) => {
    /** Existing workspace with both generations of fallback titles in the same collection. */
    const path = '/ws/task-names'
    testSetup.setWorkspaceFixtures(createWorkspaceWithCollections(path, [{
      folderName: 'MyPrompts', displayName: 'My Prompts', promptCollectionId: 'tasks',
      prompts: [
        { id: 'base', fallbackTitle: 'New Prompt', promptText: 'Keep New Prompt in the body.' },
        { id: 'one', fallbackTitle: 'New Prompt 1', promptText: '' },
        { id: 'taken', fallbackTitle: 'New Task', promptText: '' },
        { id: 'named', title: 'New Prompt', promptText: '' },
        { id: 'archived', fallbackTitle: 'New Prompt 4', promptText: '', status: PromptStatus.Archived, finalizedAt: '2026-11-01T12:00:00Z' }
      ]
    }]))
    testSetup.selectWorkspaceFixture(path)
    /** Preparing the fixture publishes a managed file without opening it. */
    const { id, name, path: databasePath } = await testSetup.prepareWorkspaceFixture()
    /** Attach only while seeding or inspecting the on-disk test database. */
    const attach = `ATTACH DATABASE ${toSqlText(databasePath)} AS fixture`
    await runSqlStatement(electronApp, attach)
    await seedLegacyWorkspaceVersion(electronApp, 2)
    await runSqlStatement(electronApp, `CREATE TRIGGER fixture.reject_rename BEFORE UPDATE ON records
      WHEN OLD.kind = 'prompt' BEGIN SELECT RAISE(ABORT, 'test rename failure'); END`)
    await runSqlStatement(electronApp, 'DETACH DATABASE fixture')
    /** Open through Home so the failure and retry exercise the production migration. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await mainWindow.getByTestId('open-workspace-button').click()
    await mainWindow.getByTestId('open-workspace-option').getByText(name, { exact: true }).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Failed to Open Workspace' })).toContainText('test rename failure')
    expect(await readWorkspaceState(electronApp, id, 'workspace-last-opened', null)).toBeNull()
    await mainWindow.keyboard.press('Escape')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    await runSqlStatement(electronApp, attach)
    expect(await rows(electronApp, 'PRAGMA fixture.user_version')).toEqual([{ user_version: 2 }])
    expect(await rows(electronApp, "SELECT json_extract(data, '$.displayName') AS name FROM fixture.records WHERE kind = 'promptCollection' AND id = 'tasks'")).toEqual([{ name: 'My Prompts' }])
    await runSqlStatement(electronApp, 'DROP TRIGGER fixture.reject_rename')
    await runSqlStatement(electronApp, 'DETACH DATABASE fixture')
    await testHelpers.setupWorkspaceViaUI()
    await testHelpers.navigateToPromptCollections('My Tasks')
    expect(await readRecord(electronApp, 'promptCollection', 'tasks')).toMatchObject({ displayName: 'My Tasks', folderName: 'MyTasks' })
    expect(await readRecord(electronApp, 'prompt', 'base')).toMatchObject({ title: '', fallbackTitle: 'New Task 2', promptText: 'Keep New Prompt in the body.' })
    expect(await readRecord(electronApp, 'prompt', 'one')).toMatchObject({ fallbackTitle: 'New Task 1' })
    expect(await readRecord(electronApp, 'prompt', 'taken')).toMatchObject({ fallbackTitle: 'New Task' })
    expect(await readRecord(electronApp, 'prompt', 'named')).toMatchObject({ title: 'New Prompt' })
    expect(await readRecord(electronApp, 'prompt', 'archived')).toMatchObject({ fallbackTitle: 'New Task 4' })
    expect(await rows(electronApp, 'PRAGMA content.user_version')).toEqual([{ user_version: 5 }])
    // A later user rename must survive another open after the upgrade has committed.
    await waitForRendererPersistence(mainWindow)
    await runSqlStatement(electronApp, `UPDATE content.records SET data = json_set(data, '$.displayName', 'My Prompts', '$.folderName', 'MyPrompts')
      WHERE kind = 'promptCollection' AND id = 'tasks'`)
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('prompt-collection-header-collection')).toHaveText('My Prompts')
  })

  test('removes stored project abbreviations when a version 4 workspace opens', async ({ testSetup, electronApp }) => {
    const path = '/ws/project-metadata'
    testSetup.setWorkspaceFixtures(fixture(path, 'Project Metadata', 'workspace'))
    testSetup.selectWorkspaceFixture(path)
    const { path: databasePath } = await testSetup.prepareWorkspaceFixture()
    await runSqlStatement(electronApp, `ATTACH DATABASE ${toSqlText(databasePath)} AS fixture`)
    await runSqlStatement(electronApp, `UPDATE fixture.projects SET data = json_set(data,
      '$.abbreviation', 'DE', '$.shortDescription', 'Summary', '$.description', 'Full description')`)
    await runSqlStatement(electronApp, 'PRAGMA fixture.user_version = 4')
    await runSqlStatement(electronApp, 'DETACH DATABASE fixture')

    const { testHelpers } = await testSetup.setupAndStart()
    await testHelpers.setupWorkspaceViaUI()
    await testHelpers.navigateToPromptCollections('Tasks')
    expect(await findProject(electronApp, 'DefaultProject')).toEqual({
      id: expect.any(String), name: 'Default Project', folderName: 'DefaultProject',
      shortDescription: 'Summary', description: 'Full description'
    })
    expect(await rows(electronApp, 'PRAGMA content.user_version')).toEqual([{ user_version: 5 }])
  })

  test('renames the default workspace file and restores its content and tabs at the new path', async ({ testSetup, electronApp }) => {
    /** The real first-launch database is also the source of the example to edit. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ firstLaunch: true })
    await mainWindow.getByRole('button', { name: 'Open My Tasks' }).click()
    /** Workspace identity also owns the user's saved tab session. */
    const workspaceIdentity = async () => (await runSqlQuery(electronApp, 'SELECT id FROM content.workspace')).rows![0].id
    /** Renaming must retain the same file contents and private session owner. */
    const originalId = await workspaceIdentity()
    await mainWindow.getByTestId('prompt-title').first().fill('Keep this edit')
    await mainWindow.getByTestId('new-tab-button').click()
    await testHelpers.navigateToHomeScreen()
    /** A second managed file exercises the same collision rules as Create. */
    const other = '/ws/other'
    testSetup.setWorkspaceFixtures(fixture(other, 'Other Workspace', 'other'))
    testSetup.selectWorkspaceFixture(other)
    await testSetup.prepareWorkspaceFixture()
    await mainWindow.getByTestId('workspace-title-edit').click()
    /** Name is prefilled and remains editable after a validation error. */
    const name = mainWindow.getByTestId('rename-workspace-name-input')
    /** Rename submits the current workspace without recreating its contents. */
    const submit = mainWindow.getByTestId('rename-workspace-submit-button')
    await expect(name).toHaveValue('Default Workspace')
    await name.fill('otherworkspace')
    await expect(submit).toBeDisabled()
    await name.press('Enter')
    await expect(mainWindow.getByTestId('rename-workspace-name-error')).toContainText('already exists')
    await expect(mainWindow.getByTestId('rename-workspace-submit-error')).toHaveCount(0)
    await name.fill('Writing Desk')
    await name.press('Enter')
    /** The managed filename, SQLite identity, and remembered path must agree after rename. */
    const profile = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    /** Windows startup and Explorer both use this managed path. */
    const renamed = join(profile, 'Workspaces', 'WritingDesk.cthulhuprompt')
    await expect(mainWindow.getByTestId('workspace-ready-path')).toHaveText(renamed)
    await expect(mainWindow.getByTestId('home-primary-card')).toContainText('Writing Desk')
    await expect.poll(async () => (await readUserPersistence(electronApp)).lastWorkspaceInfoPath).toBe(renamed)
    expect((await readdir(join(profile, 'Workspaces'))).filter((file) => file.endsWith('.cthulhuprompt')).sort())
      .toEqual(['OtherWorkspace.cthulhuprompt', 'WritingDesk.cthulhuprompt'])
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('workspace-ready-path')).toHaveText(renamed)
    expect(await workspaceIdentity()).toBe(originalId)
    await expect(mainWindow.getByTestId('work-tab').getByRole('tab')).toHaveText(['My Tasks', 'My Routines', 'My Templates', 'New Tab'])
    await mainWindow.getByRole('tab', { name: 'My Tasks', exact: true }).click()
    await expect(mainWindow.getByTestId('prompt-title').first()).toHaveValue('Keep this edit')
  })

  test('shows workspace totals and file size, opens the selected database, and reveals it in Explorer', async ({ testSetup, electronApp }) => {
    const path = '/ws/writing'
    testSetup.setWorkspaceFixtures(fixture(path, 'Story Notes', 'story'))
    /** Compare the picker with the actual managed database on disk. */
    const story = await testSetup.prepareWorkspaceFixture(path)
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.createWorkspaceViaUI()
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('open-workspace-button').click()
    const dialog = mainWindow.getByRole('dialog', { name: 'Open Workspace' })
    /** The current tile leads and counts the seeded tasks, routine, and templates. */
    const options = dialog.getByTestId('open-workspace-option')
    await expect(options).toHaveCount(2)
    await expect(options.first()).toHaveAttribute('aria-current', 'true')
    await expect(options.first()).toHaveAccessibleName(/Test Workspace.*7 Prompts.*3 Collections.*1 Project.*Open/)
    await expect(options.first().getByTitle('Currently open')).toBeVisible()
    await expect(options.first().getByTestId('workspace-last-opened')).toHaveCount(0)
    /** Unopened files show counts and size with no clock or timestamp. */
    const storyTile = options.nth(1)
    await expect(storyTile).toHaveAttribute('title', story.path)
    await expect(storyTile).toHaveAccessibleName(/Story Notes.*1 Prompt\b.*2 Collections.*1 Project\b/)
    await expect(storyTile).toContainText(`${Math.round((await stat(story.path)).size / 1024)} KB`)
    await expect(storyTile.getByTestId('workspace-last-opened')).toHaveCount(0)
    await storyTile.click()
    await testHelpers.navigateToPromptCollections('Tasks')
    await expect(mainWindow.getByTestId('prompt-title')).toHaveValue('Plan')
    expect(await readRecord(electronApp, 'prompt', 'task')).toMatchObject({ status: 'Todo', promptText: 'Preserve this text' })
    await testHelpers.navigateToHomeScreen()
    await mainWindow.getByTestId('open-workspace-button').click()
    await expect(options.first()).toHaveAccessibleName(/^Story Notes/)
    await expect(options.nth(1).getByTestId('workspace-last-opened')).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    /** The remembered path is the file that Windows Explorer should reveal. */
    const database = (await readUserPersistence(electronApp)).lastWorkspaceInfoPath!
    expect(basename(database)).toBe('StoryNotes.cthulhuprompt')
    /** Each Electron fixture has its own real profile on disk. */
    const directory = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    expect(database).toBe(join(directory, 'Workspaces', 'StoryNotes.cthulhuprompt'))
    expect((await readFile(database)).subarray(0, 16).toString()).toBe('SQLite format 3\0')
    await electronApp.evaluate(({ app, shell }) => { shell.showItemInFolder = (file) => { (app as any).revealedWorkspace = file } })
    await mainWindow.getByTestId('home-open-workspace-folder-button').click()
    await expect.poll(() => electronApp.evaluate(({ app }) => (app as any).revealedWorkspace)).toBe(database)
    await mainWindow.getByTestId('create-workspace-button').click()
    await mainWindow.getByTestId('create-workspace-name-input').fill('storynotes')
    await expect(mainWindow.getByTestId('create-workspace-submit-button')).toBeDisabled()
    await expect(mainWindow.getByTestId('create-workspace-name-error')).toContainText('already exists')
  })

  test('pins the restored workspace and sorts dated and unopened tiles with local time labels', async ({ testSetup, electronApp }) => {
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
      const root = '/ws/' + name
      /** The large archived prompt and second project exercise size and cross-project totals. */
      const files = createWorkspaceWithCollections(root, [{
        folderName: 'Tasks', displayName: 'Tasks', prompts: [{
          id: 'example', promptText: name === 'A Z' ? 'x'.repeat(1_300_000) : 'Example',
          status: PromptStatus.Archived, finalizedAt: '2025-09-05T12:00:00Z'
        }]
      }], { settings: { workspaceId: name, workspaceName: name } })
      if (name === 'A Z') files[root + '/Ideas/ProjectInfo.json'] = JSON.stringify({ id: 'ideas', name: 'Ideas' })
      testSetup.setWorkspaceFixtures(files)
      /** Seed visit history independently of file creation and modification times. */
      const entry = await testSetup.prepareWorkspaceFixture(root)
      if (date) await seedWorkspaceState(electronApp, entry.id, 'workspace-last-opened', null, { lastOpenedAt: date.getTime() }, 'machine-specific')
      if (name === 'Current') await seedUserPersistence(electronApp, { lastWorkspaceInfoPath: entry.path })
    }
    /** Startup should refresh the remembered workspace's previous visit. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    await testHelpers.navigateToHomeScreen()
    await expect.poll(async () => (await readWorkspaceState<{ lastOpenedAt: number }>(
      electronApp, 'Current', 'workspace-last-opened', null
    ))?.lastOpenedAt).toBeGreaterThan(new Date(2024, 0, 1).getTime())
    // Even an older timestamp must not move the open workspace below another tile.
    await seedWorkspaceState(electronApp, 'Current', 'workspace-last-opened', null, { lastOpenedAt: 1 }, 'machine-specific')
    await mainWindow.clock.setFixedTime(noon)
    await mainWindow.getByTestId('open-workspace-button').click()
    /** The two unvisited files share the last position group and sort by name. */
    const tiles = mainWindow.getByTestId('open-workspace-option')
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
    await expect(tiles.getByTestId('workspace-last-opened')).toHaveText(labels)
    await expect(tiles.nth(5)).toHaveAccessibleName(/1 Prompt\b.*3 Collections.*2 Projects/)
    /** Use the real file length to verify MB rounding through the rendered tile. */
    const largeFile = await stat((await testSetup.prepareWorkspaceFixture('/ws/A Z')).path)
    await expect(tiles.nth(5)).toContainText(`${Number((largeFile.size / 1024 ** 2).toFixed(1))} MB`)
  })

  test('keeps the original workspace open if remembering the renamed file fails', async ({ testSetup, electronApp }) => {
    /** Simulate a disk write failure after Windows has moved the managed file. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ firstLaunch: true })
    await mainWindow.getByRole('button', { name: 'Open My Tasks' }).click()
    await testHelpers.navigateToHomeScreen()
    /** Original path must remain usable after the transaction rolls back. */
    const original = (await readUserPersistence(electronApp)).lastWorkspaceInfoPath
    await runSqlStatement(electronApp, `CREATE TRIGGER fail_rename BEFORE INSERT ON workspace_state
      WHEN NEW.state_type = 'application-machine' AND json_extract(NEW.data_json, '$.lastWorkspaceInfoPath') LIKE '%RenameRetry.cthulhuprompt'
      BEGIN SELECT RAISE(ABORT, 'Rename write failed'); END`)
    await mainWindow.getByTestId('workspace-title-edit').click()
    await mainWindow.getByTestId('rename-workspace-name-input').fill('Rename Retry')
    await mainWindow.getByTestId('rename-workspace-submit-button').click()
    await expect(mainWindow.getByTestId('rename-workspace-submit-error')).toContainText('Rename write failed')
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    expect((await readUserPersistence(electronApp)).lastWorkspaceInfoPath).toBe(original)
    expect((await runSqlQuery(electronApp, 'SELECT name FROM content.workspace')).rows).toEqual([{ name: 'Default Workspace' }])
    await runSqlStatement(electronApp, 'DROP TRIGGER fail_rename')
    await mainWindow.getByTestId('rename-workspace-submit-button').click()
    await expect(mainWindow.getByTestId('workspace-ready-path')).toContainText('RenameRetry.cthulhuprompt')
  })

  test('rejects a retired workspace database version without upgrading it', async ({ testSetup, electronApp }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ workspace: { scenario: 'minimal' } })
    const path = (await readUserPersistence(electronApp)).lastWorkspaceInfoPath!
    await runSqlStatement(electronApp, 'PRAGMA content.user_version = 1')
    await testHelpers.clearWorkspaceViaUI()
    await mainWindow.getByTestId('open-workspace-button').click()
    await mainWindow.getByTestId('open-workspace-option').getByText('minimal', { exact: true }).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Failed to Open Workspace' })).toContainText('Unsupported workspace database version')
    // The SQLite header stores user_version as a four-byte big-endian integer at offset 60.
    expect((await readFile(path)).readUInt32BE(60)).toBe(1)
    testSetup.removeRendererErrorsContaining('IPC invocation error')
  })

  test('rejects a remembered folder workspace without publishing a database', async ({ testSetup, electronApp }) => {
    const path = '/ws/old/old.cthulhuprompt'
    await testSetup.setupFilesystem({ [path]: JSON.stringify({ schemaVersion: 8, workspaceId: 'old', workspaceName: 'Old' }) })
    await seedUserPersistence(electronApp, { lastWorkspaceInfoPath: path })
    const { mainWindow } = await testSetup.setupAndStart()
    await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
    await expect(mainWindow.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0)
    await expect.poll(async () => (await readUserPersistence(electronApp)).lastWorkspaceInfoPath).toBeNull()
    expect(await mainWindow.evaluate(() => window.electron.ipcRenderer.invoke('list-workspaces'))).toEqual([])
    testSetup.removeRendererErrorsContaining('IPC invocation error')
    testSetup.removeRendererErrorsContaining('Failed to restore last workspace')
  })
})
