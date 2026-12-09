import { waitForRendererPersistence } from '../helpers/RendererCompletionHelpers'
import { selectedCollectionTitleSelector } from '../helpers/PromptCollectionSelectors'
import { createLegacyStateDatabase } from '../fixtures/LegacyStateDatabase'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLibraryWithCollections, createLibraryWithInstructionSetCollections } from '../fixtures/LibraryFixtures'
import { migrateSqliteDatabase, readLibraryUiState, runSqlQuery, runSqlStatement, readLibraryState, toSqlText } from '../helpers/UserPersistenceHelpers'

/** Production Electron suite verifies both persisted formats through library startup. */
const { test, describe, expect } = createPlaywrightTestSuite()
/** Stable library identity shared by file and SQLite migration scenarios. */
const LIBRARY_PATH = '/libraries/collection-migration'
/** Explicit identity lets legacy SQLite records reference the file-backed library. */
const LIBRARY_ID = 'collection-migration-library'

/** Creates ordered task and instruction set collections with content and collection descriptions. */
const createMigrationLibrary = (): Record<string, string | null> => {
  /** Task collections whose legacy order file is ignored in favor of the combined alphabetical order. */
  const tasks = createLibraryWithCollections(LIBRARY_PATH, [
    { folderName: 'Tasks', displayName: 'Tasks', promptCollectionId: 'tasks', collectionSettings: { collectionDescription: 'Task description' }, prompts: [
      { id: 'task', title: 'Task', promptText: 'Preserve task bytes.' }
    ] },
    { folderName: 'Another', displayName: 'Another', promptCollectionId: 'another' }
  ])
  /** Instruction sets use the same collection metadata schema and share the combined order. */
  const instructionSets = createLibraryWithInstructionSetCollections(LIBRARY_PATH, [
    { folderName: 'Library', displayName: 'Library', collectionId: 'library', description: 'Instruction set description', categories: [
      { categoryName: 'Code', displayName: 'Code', categoryId: 'code', instructionSets: [
        { id: 'instructionSet', title: 'Wrapper', instructionSetText: 'Preserve [[PROMPT_TEXT]] bytes.' }
      ] }
    ] }
  ])
  return {
    ...tasks,
    ...instructionSets,
    [`${LIBRARY_PATH}/DefaultProject/Prompts/Tasks/Archived/_CollectionInfo`]: null,
    [`${LIBRARY_PATH}/library.json`]: JSON.stringify({ id: LIBRARY_ID, name: 'Migration' })
  }
}

describe('Collection terminology migrations', () => {
  /** Kinds named by the retired version-24 screens, which predate the instruction set terminology. */
  for (const kind of ['task', 'template'] as const) {
    test(`migrates SQLite ${kind} collection view state and resets the retired selection to Home`, async ({ electronApp, testSetup }) => {
      testSetup.setLibraryFixtures(createMigrationLibrary())
      await createLegacyStateDatabase(electronApp, 24, (await testSetup.prepareLibraryFixture(LIBRARY_PATH)).path)
      /** Selected collection and prompt must survive the schema rename unchanged. */
      const collectionId = kind === 'task' ? 'tasks' : 'library'
      /** Serialized version-24 screen payload contains the retired field name. */
      const selectedData = JSON.stringify({ promptFolderId: collectionId, contentOwnerId: collectionId })
      await runSqlStatement(electronApp, `INSERT INTO workspace_ui_state VALUES (${toSqlText(LIBRARY_ID)}, 'prompt-${kind}-folders', ${toSqlText(selectedData)}, 'tasks', 'library')`)
      await runSqlStatement(electronApp, `INSERT INTO prompt_folder_view_state (workspace_id, content_owner_id, selected_entry_id, tree_is_expanded, content_section_is_expanded, scroll_top_by_mode_json, selected_mode, shown_final_status_groups_json) VALUES (${toSqlText(LIBRARY_ID)}, '${collectionId}', 'root-header', 0, 0, '{"active":123}', 'active', '{"archived":true}')`)
      await runSqlStatement(electronApp, `INSERT INTO workspace_ui_state VALUES ('malformed', 'prompt-task-folders', '{malformed', NULL, NULL)`)
      await migrateSqliteDatabase(electronApp)
      /** Direct read verifies the project migration reset the retired per-kind screen. */
      const migrated = await readLibraryUiState(electronApp, LIBRARY_ID)
      expect(migrated).toMatchObject({ selectedScreen: 'home', selectedScreenData: null, lastCollectionId: null })
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'collection-user', collectionId)).toEqual({
        selectedEntryId: 'collection-header', treeIsExpanded: false, contentSectionIsExpanded: false,
        selectedMode: 'active', shownFinalStatusGroups: { archived: true }
      })
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'collection-machine', collectionId)).toEqual({ scrollTopByMode: { active: 123 } })
      expect((await runSqlQuery(electronApp, 'SELECT version FROM schema_version')).rows).toEqual([{ version: 29 }])
      await migrateSqliteDatabase(electronApp)
      expect(await readLibraryUiState(electronApp, LIBRARY_ID)).toEqual(migrated)
      /** Startup opens Home, and the migrated collection remains selectable in the project. */
      const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
      await expect(mainWindow.getByTestId('home-screen')).toBeVisible()
      await testHelpers.navigateToPromptCollections(kind === 'task' ? 'Tasks' : 'Library')
      await expect(mainWindow.locator(selectedCollectionTitleSelector)).toContainText(kind === 'task' ? 'Tasks' : 'Library')
    })
  }

  test('migrates saved collection headers without changing prompt or category selections', async ({ electronApp, testSetup }) => {
    testSetup.setLibraryFixtures(createMigrationLibrary())
    await createLegacyStateDatabase(electronApp, 25, (await testSetup.prepareLibraryFixture(LIBRARY_PATH)).path)
    await runSqlStatement(electronApp, `INSERT INTO workspace_ui_state VALUES (
      '${LIBRARY_ID}', 'prompt-task-collections', '{"promptCollectionId":"tasks","contentOwnerId":"tasks"}', 'tasks', 'library')`)
    await runSqlStatement(electronApp, `INSERT INTO prompt_collection_view_state VALUES
      ('${LIBRARY_ID}', 'tasks', 'root-header', 0, 1, '{"active":0,"backlog":123}', 'active', '{"archived":true}'),
      ('${LIBRARY_ID}', 'library', 'instructionSet', 1, 0, '{}', 'active', '{}'),
      ('${LIBRARY_ID}', 'code', 'category-details', 1, 1, '{}', 'active', '{}')`)
    /** Compare all stored view fields before rendering can update viewport settings. */
    const before = await runSqlQuery(electronApp, 'SELECT * FROM prompt_collection_view_state ORDER BY content_owner_id')
    await migrateSqliteDatabase(electronApp)
    expect((await runSqlQuery(electronApp, 'SELECT version FROM schema_version')).rows).toEqual([{ version: 29 }])
    for (const row of before.rows!) {
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'collection-user', String(row.content_owner_id))).toEqual({
        selectedEntryId: row.selected_entry_id === 'root-header' ? 'collection-header' : row.selected_entry_id,
        treeIsExpanded: Boolean(row.tree_is_expanded), contentSectionIsExpanded: Boolean(row.content_section_is_expanded),
        selectedMode: row.selected_mode, shownFinalStatusGroups: JSON.parse(String(row.shown_final_status_groups_json))
      })
      expect(await readLibraryState(electronApp, LIBRARY_ID, 'collection-machine', String(row.content_owner_id))).toEqual({
        scrollTopByMode: JSON.parse(String(row.scroll_top_by_mode_json))
      })
    }
    /** A second migration run must leave all imported rows byte-for-byte unchanged. */
    const migratedRows = await runSqlQuery(electronApp, 'SELECT * FROM library_state ORDER BY state_type, entity_id')
    await migrateSqliteDatabase(electronApp)
    expect((await runSqlQuery(electronApp, 'SELECT * FROM library_state ORDER BY state_type, entity_id')).rows).toEqual(migratedRows.rows)
    /** Opening the project and reloading must restore the migrated collection overview through the real UI. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({ library: { scenario: 'none' } })
    await testHelpers.navigateToPromptCollections('Tasks')
    await mainWindow.getByTestId('sidebar-collection-overview-button').click()
    await expect(mainWindow.getByTestId('prompt-collection-header')).toBeVisible()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Tasks')
    await mainWindow.getByTestId('sidebar-collection-overview-button').click()
    await waitForRendererPersistence(mainWindow)
    await mainWindow.reload()
    await expect(mainWindow.getByTestId('prompt-collection-header')).toBeVisible()
    await expect(mainWindow.getByTestId('prompt-collection-title')).toHaveText('Tasks')
  })
})
