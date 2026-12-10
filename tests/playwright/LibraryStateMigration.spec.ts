import { join } from 'node:path'
import { DEFAULT_SYSTEM_SETTINGS } from '@shared/domain/settings/SystemSettings'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createLegacyStateDatabase, createLegacyUnifiedStateDatabase } from '../fixtures/LegacyStateDatabase'
import { checkFileExists } from '../helpers/PromptPersistenceTestHelpers'
import { setNewPromptFocus } from '../helpers/SettingsHelpers'
import {
  migrateSqliteDatabase, readSystemSettings, readLibraryState, runSqlQuery,
  runSqlStatement, seedLibraryState, toSqlText
} from '../helpers/UserPersistenceHelpers'

/** Real Electron SQLite and startup paths verify migration and storage boundaries. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('Unified library state', () => {
  test('migrates every legacy table, splits mixed records, and retains library isolation', async ({ electronApp }) => {
    await createLegacyStateDatabase(electronApp)
    for (const sql of [
      `UPDATE app_persistence SET last_workspace_info_path = 'C:/Work/Example.cthulhuprompt',
        app_sidebar_width_px = 312, has_shown_welcome = 1, workspace_dialog_directory = 'C:/Work',
        window_x_px = 45, window_y_px = 67, window_width_px = 1100, window_height_px = 800,
        window_is_maximized = 0, window_is_fullscreen = 1 WHERE id = 1`,
      `INSERT INTO workspace_ui_state VALUES ('one', 'settings', NULL, 'tasks', 'templates')`,
      `INSERT INTO prompt_collection_view_state VALUES
        ('one', 'owner', 'prompt', 0, 1, '{"active":123,"backlog":456}', 'backlog', '{"archived":true}'),
        ('two', 'owner', 'other-prompt', 1, 0, '{"active":789}', 'active', '{}')`,
      `INSERT INTO accordion_view_state VALUES ('one', 'sidebar',
        '[{"id":"closed","isExpanded":false,"configuredExpandedHeightPx":222},{"id":"open","isExpanded":true,"configuredExpandedHeightPx":333}]')`,
      `INSERT INTO markdown_content_ui_state VALUES ('one', 'prompt', '{"cursorState":[],"viewState":{"scrollTop":101}}')`
    ]) await runSqlStatement(electronApp, sql)
    await migrateSqliteDatabase(electronApp)
    expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual({ hasShownWelcome: true })
    expect(await readLibraryState(electronApp, null, 'application-machine', null)).toEqual({
      lastLibraryPath: 'C:/Work/Example.cthulhuprompt', appSidebarWidthPx: 312
    })
    expect(await readLibraryState(electronApp, null, 'window', null)).toEqual({
      x: 45, y: 67, width: 1100, height: 800, isMaximized: false, isFullScreen: true
    })
    expect(await readLibraryState(electronApp, 'one', 'library-navigation', null)).toEqual({
      selectedScreen: 'settings', selectedScreenData: null, lastCollectionId: null
    })
    expect(await readLibraryState(electronApp, 'one', 'collection-user', 'owner')).toEqual({
      selectedEntryId: 'prompt', treeIsExpanded: false, contentSectionIsExpanded: true,
      selectedMode: 'backlog', shownFinalStatusGroups: { archived: true }
    })
    expect(await readLibraryState(electronApp, 'one', 'collection-machine', 'owner')).toEqual({ scrollTopByMode: { active: 123, backlog: 456 } })
    expect(await readLibraryState(electronApp, 'two', 'collection-user', 'owner')).toEqual({
      selectedEntryId: 'other-prompt', treeIsExpanded: true, contentSectionIsExpanded: false,
      selectedMode: 'active', shownFinalStatusGroups: {}
    })
    expect(await readLibraryState(electronApp, 'two', 'collection-machine', 'owner')).toEqual({ scrollTopByMode: { active: 789 } })
    expect(await readLibraryState(electronApp, 'one', 'accordion-user', 'sidebar')).toEqual({
      sections: [{ id: 'closed', isExpanded: false }, { id: 'open', isExpanded: true }]
    })
    expect(await readLibraryState(electronApp, 'one', 'accordion-machine', 'sidebar')).toEqual({ heights: { closed: 222, open: 333 } })
    expect(await readLibraryState(electronApp, 'one', 'markdown-editor', 'prompt')).toEqual({ editorViewStateJson: '{"cursorState":[],"viewState":{"scrollTop":101}}' })
    /** Classification assertions are independent of the production registry. */
    const classifications = await runSqlQuery(electronApp, 'SELECT DISTINCT state_type, storage_scope FROM library_state ORDER BY state_type')
    expect(classifications.rows).toEqual([
      { state_type: 'accordion-machine', storage_scope: 'machine-specific' },
      { state_type: 'accordion-user', storage_scope: 'user-specific' },
      { state_type: 'application-machine', storage_scope: 'machine-specific' },
      { state_type: 'application-user', storage_scope: 'user-specific' },
      { state_type: 'collection-machine', storage_scope: 'machine-specific' },
      { state_type: 'collection-user', storage_scope: 'user-specific' },
      { state_type: 'library-navigation', storage_scope: 'user-specific' },
      { state_type: 'markdown-editor', storage_scope: 'machine-specific' },
      { state_type: 'window', storage_scope: 'machine-specific' }
    ])
    expect((await runSqlQuery(electronApp, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).rows).toEqual([
      { name: 'library_state' }, { name: 'schema_version' }
    ])
    /** Re-running startup migrations cannot duplicate nullable application keys. */
    const before = await runSqlQuery(electronApp, 'SELECT * FROM library_state ORDER BY library_id, state_type, entity_id')
    await migrateSqliteDatabase(electronApp)
    expect((await runSqlQuery(electronApp, 'SELECT * FROM library_state ORDER BY library_id, state_type, entity_id')).rows).toEqual(before.rows)
  })

  test('clears per-kind collection orders and favorites and resets retired collection screens', async ({ electronApp }) => {
    // Version-27 rows are written directly so the project migration runs against real legacy data.
    await createLegacyUnifiedStateDatabase(electronApp, 27)
    /** These inputs use the table and state keys known to the version-27 writer. */
    const seed = (id: string, type: string, data: object) => runSqlStatement(electronApp,
      `INSERT INTO workspace_state VALUES (${toSqlText(id)}, ${toSqlText(type)}, NULL, 'user-specific', ${toSqlText(JSON.stringify(data))})`)
    for (const stateType of ['prompt-collection-order', 'template-collection-order']) {
      await seed('one', stateType, { entries: [{ kind: 'collection', id: 'kept' }] })
    }
    for (const stateType of ['prompt-collection-favorites', 'template-collection-favorites']) {
      await seed('one', stateType, { ids: ['kept'] })
    }
    await seed('one', 'workspace-navigation', {
      selectedScreen: 'prompt-template-collections', selectedScreenData: { promptCollectionId: 'kept', contentOwnerId: 'kept' },
      lastPromptTaskCollectionId: 'kept', lastPromptTemplateCollectionId: 'kept'
    })
    await seed('two', 'workspace-navigation', {
      selectedScreen: 'mockups', selectedScreenData: { mockupId: 'mockup' },
      lastPromptTaskCollectionId: 'kept', lastPromptTemplateCollectionId: null
    })
    await migrateSqliteDatabase(electronApp)

    expect((await runSqlQuery(electronApp, "SELECT COUNT(*) AS count FROM library_state WHERE state_type LIKE '%collection-order' OR state_type LIKE '%collection-favorites'")).rows)
      .toEqual([{ count: 0 }])
    expect(await readLibraryState(electronApp, 'one', 'library-navigation', null)).toEqual({
      selectedScreen: 'home', selectedScreenData: null, lastCollectionId: null
    })
    expect(await readLibraryState(electronApp, 'two', 'library-navigation', null)).toEqual({
      selectedScreen: 'mockups', selectedScreenData: { mockupId: 'mockup' }, lastCollectionId: null
    })
    expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual({
      hasShownWelcome: false, appSidebarExpanded: true, selectedMockupId: 'mockup'
    })
    expect((await runSqlQuery(electronApp, 'SELECT version FROM schema_version')).rows).toEqual([{ version: 30 }])
  })

  test('retries the legacy mockup preference import and preserves unrelated preferences', async ({ electronApp }) => {
    await runSqlStatement(electronApp, 'UPDATE schema_version SET version = 29')
    /** Existing preferences lack only the new application-wide selection. */
    const preferences = { hasShownWelcome: true, appSidebarExpanded: false }
    await seedLibraryState(electronApp, null, 'application-user', null, preferences)
    for (const id of ['older', 'latest']) {
      await seedLibraryState(electronApp, id, 'library-navigation', null, {
        selectedScreen: 'mockups', selectedScreenData: { mockupId: id }
      })
    }
    // Abort after the copy to prove the destination and schema version roll back together.
    await runSqlStatement(electronApp, `CREATE TRIGGER interrupt_preference_import BEFORE UPDATE ON schema_version
      WHEN NEW.version = 30 BEGIN SELECT RAISE(ABORT, 'Preference import interrupted'); END`)
    await expect(migrateSqliteDatabase(electronApp)).rejects.toThrow('Preference import interrupted')
    expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual(preferences)
    expect((await runSqlQuery(electronApp, 'SELECT version FROM schema_version')).rows).toEqual([{ version: 29 }])
    await runSqlStatement(electronApp, 'DROP TRIGGER interrupt_preference_import')
    await migrateSqliteDatabase(electronApp)
    expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual({ ...preferences, selectedMockupId: 'latest' })
  })

  for (const selectedMockupId of [null, 'chosen']) {
    test(`preserves an explicit ${selectedMockupId} mockup preference during upgrade`, async ({ electronApp }) => {
      await runSqlStatement(electronApp, 'UPDATE schema_version SET version = 29')
      await seedLibraryState(electronApp, null, 'application-user', null, { selectedMockupId })
      await seedLibraryState(electronApp, 'library', 'library-navigation', null, {
        selectedScreen: 'mockups', selectedScreenData: { mockupId: 'legacy' }
      })
      await migrateSqliteDatabase(electronApp)
      expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual({ selectedMockupId })
    })
  }

  test('reads current preferences without importing or writing legacy navigation', async ({ electronApp, testSetup }) => {
    const { mainWindow } = await testSetup.setupAndStart()
    /** A current profile can still have navigation rows from libraries it has never opened. */
    const preferences = { hasShownWelcome: true, appSidebarExpanded: false }
    await seedLibraryState(electronApp, null, 'application-user', null, preferences)
    await seedLibraryState(electronApp, 'unopened', 'library-navigation', null, {
      selectedScreen: 'mockups', selectedScreenData: { mockupId: 'legacy' }
    })
    /** Invoke the production preference reader without opening the library or its screen. */
    const result = await mainWindow.evaluate(() => window.electron.ipcRenderer.invoke('load-user-persistence'))
    expect(result).toMatchObject({ success: true, snapshots: [{ data: { selectedMockupId: null } }] })
    expect(await readLibraryState(electronApp, null, 'application-user', null)).toEqual(preferences)
  })

  test('rolls back the schema and copied records when a legacy payload cannot be migrated', async ({ electronApp }) => {
    await createLegacyStateDatabase(electronApp)
    await runSqlStatement(electronApp, `INSERT INTO prompt_collection_view_state
      (workspace_id, content_owner_id, selected_entry_id, scroll_top_by_mode_json) VALUES ('one', 'owner', 'prompt', '{broken')`)
    await expect(migrateSqliteDatabase(electronApp)).rejects.toThrow('malformed JSON')
    expect((await runSqlQuery(electronApp, 'SELECT version FROM schema_version')).rows).toEqual([{ version: 26 }])
    expect((await runSqlQuery(electronApp, "SELECT name FROM sqlite_master WHERE name IN ('workspace_state', 'library_state')")).rows).toEqual([])
    expect((await runSqlQuery(electronApp, 'SELECT scroll_top_by_mode_json FROM prompt_collection_view_state')).rows).toEqual([{ scroll_top_by_mode_json: '{broken' }])
    await runSqlStatement(electronApp, "UPDATE prompt_collection_view_state SET scroll_top_by_mode_json = '{}'")
    await migrateSqliteDatabase(electronApp)
    expect(await readLibraryState(electronApp, 'one', 'collection-machine', 'owner')).toEqual({ scrollTopByMode: {} })
  })

  test('enforces nullable identities and distinguishes null from empty IDs', async ({ electronApp }) => {
    for (const libraryId of [null, '', 'library']) {
      for (const entityId of [null, '', 'entity']) {
        await seedLibraryState(electronApp, libraryId, 'identity-test', entityId, { value: 1 })
        await seedLibraryState(electronApp, libraryId, 'identity-test', entityId, { value: 2 })
        expect(await readLibraryState(electronApp, libraryId, 'identity-test', entityId)).toEqual({ value: 2 })
      }
    }
    expect((await runSqlQuery(electronApp, "SELECT COUNT(*) AS count FROM library_state WHERE state_type = 'identity-test'")).rows).toEqual([{ count: 9 }])
    /** Raw duplicate inserts must fail even when both key components are null. */
    const duplicate = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'identity-test', NULL, 'user-specific', '{}')`)
    expect(duplicate.success).toBe(false)
    expect(duplicate.error).toContain('UNIQUE constraint failed')
  })

  test('ignores the old settings file and persists settings edits in SQLite', async ({ electronApp, testSetup }) => {
    const settingsPath = join(await electronApp.evaluate(({ app }) => app.getPath('userData')), 'SystemSettings.json')
    await testSetup.setupFilesystem({ [settingsPath]: JSON.stringify({ newPromptFocus: 'title' }) })
    const { mainWindow, testHelpers } = await testSetup.setupAndStart()
    expect(await readSystemSettings(electronApp)).toEqual(DEFAULT_SYSTEM_SETTINGS)
    expect(await checkFileExists(electronApp, settingsPath)).toBe(true)
    await setNewPromptFocus(mainWindow, testHelpers, 'title')
    expect((await readSystemSettings(electronApp)).newPromptFocus).toBe('title')
    expect((await runSqlQuery(electronApp, "SELECT storage_scope FROM library_state WHERE state_type = 'system-settings'")).rows).toEqual([{ storage_scope: 'user-specific' }])
  })

  test('rejects non-object payloads and unknown storage scopes', async ({ electronApp }) => {
    for (const payload of ['[]', '1', 'null', '{broken']) {
      /** Invalid payloads must never enter the unified JSON object storage. */
      const result = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'constraint-test', NULL, 'user-specific', ${toSqlText(payload)})`)
      expect(result.success).toBe(false)
    }
    /** Classification is restricted to the two supported storage scopes. */
    const scopeResult = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'constraint-test', NULL, 'unknown', '{}')`)
    expect(scopeResult.success).toBe(false)
    expect((await runSqlQuery(electronApp, "SELECT * FROM library_state WHERE state_type = 'constraint-test'")).rows).toEqual([])
  })
})
