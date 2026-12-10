import type Database from 'better-sqlite3'
import { LIBRARY_STATE_SCOPES, type LibraryStateType } from './LibraryState'
import { migrateLibraryDirectory } from './LibraryDirectory'

/** Consolidates version-26 state, committing the copies and removal of old tables together. */
export const migrateLibraryState = (db: Database.Database): void => {
  db.transaction(() => {
    db.exec(`CREATE TABLE workspace_state (
      workspace_id TEXT,
      state_type TEXT NOT NULL,
      entity_id TEXT,
      storage_scope TEXT NOT NULL CHECK (storage_scope IN ('machine-specific', 'user-specific')),
      data_json TEXT NOT NULL CHECK (json_valid(data_json) AND json_type(data_json) = 'object')
    );
    CREATE UNIQUE INDEX workspace_state_identity ON workspace_state (
      workspace_id IS NULL, COALESCE(workspace_id, ''), state_type,
      entity_id IS NULL, COALESCE(entity_id, '')
    );
    CREATE INDEX workspace_state_workspace_type ON workspace_state (workspace_id, state_type);`)

    /** Inserts legacy projections with the classification owned by their state type. */
    const copy = (stateType: LibraryStateType, select: string, storedType: string = stateType): void => {
      db.prepare(`INSERT INTO workspace_state (workspace_id, entity_id, data_json, state_type, storage_scope)
        SELECT workspace_id, entity_id, data_json, ?, ? FROM (${select})`)
        .run(storedType, LIBRARY_STATE_SCOPES[stateType])
    }
    copy('application-user', `SELECT NULL AS workspace_id, NULL AS entity_id,
      json_object('hasShownWelcome', json(CASE WHEN has_shown_welcome THEN 'true' ELSE 'false' END)) AS data_json
      FROM app_persistence WHERE id = 1`)
    copy('application-machine', `SELECT NULL AS workspace_id, NULL AS entity_id,
      json_object('lastWorkspaceInfoPath', last_workspace_info_path, 'appSidebarWidthPx', app_sidebar_width_px) AS data_json
      FROM app_persistence WHERE id = 1`)
    copy('window', `SELECT NULL AS workspace_id, NULL AS entity_id,
      json_object('x', window_x_px, 'y', window_y_px, 'width', window_width_px, 'height', window_height_px,
        'isMaximized', json(CASE WHEN window_is_maximized IS NULL THEN 'null' WHEN window_is_maximized THEN 'true' ELSE 'false' END),
        'isFullScreen', json(CASE WHEN window_is_fullscreen IS NULL THEN 'null' WHEN window_is_fullscreen THEN 'true' ELSE 'false' END)) AS data_json
      FROM app_persistence WHERE id = 1`)
    copy('library-navigation', `SELECT workspace_id, NULL AS entity_id,
      json_object('selectedScreen', selected_screen,
        'selectedScreenData', json(CASE WHEN json_valid(selected_screen_data_json) THEN selected_screen_data_json ELSE 'null' END),
        'lastPromptTaskCollectionId', last_prompt_task_collection_id,
        'lastPromptTemplateCollectionId', last_prompt_template_collection_id) AS data_json FROM workspace_ui_state`, 'workspace-navigation')
    copy('collection-user', `SELECT workspace_id, content_owner_id AS entity_id,
      json_object('selectedEntryId', selected_entry_id,
        'treeIsExpanded', json(CASE WHEN tree_is_expanded THEN 'true' ELSE 'false' END),
        'contentSectionIsExpanded', json(CASE WHEN content_section_is_expanded THEN 'true' ELSE 'false' END),
        'selectedMode', selected_mode, 'shownFinalStatusGroups', json(shown_final_status_groups_json)) AS data_json
      FROM prompt_collection_view_state`)
    copy('collection-machine', `SELECT workspace_id, content_owner_id AS entity_id,
      json_object('scrollTopByMode', json(scroll_top_by_mode_json)) AS data_json FROM prompt_collection_view_state`)
    copy('accordion-user', `SELECT workspace_id, persistence_id AS entity_id,
      json_object('sections', json((SELECT json_group_array(json_object(
        'id', json_extract(value, '$.id'),
        'isExpanded', json(CASE WHEN json_extract(value, '$.isExpanded') THEN 'true' ELSE 'false' END)
      )) FROM json_each(sections_json)))) AS data_json FROM accordion_view_state`)
    copy('accordion-machine', `SELECT workspace_id, persistence_id AS entity_id,
      json_object('heights', json((SELECT json_group_object(
        json_extract(value, '$.id'), json_extract(value, '$.configuredExpandedHeightPx')
      ) FROM json_each(sections_json)))) AS data_json FROM accordion_view_state`)
    copy('markdown-editor', `SELECT workspace_id, content_id AS entity_id,
      json_object('editorViewStateJson', editor_view_state_json) AS data_json FROM markdown_content_ui_state`)

    db.exec(`DROP TABLE app_persistence;
      DROP TABLE workspace_ui_state;
      DROP TABLE prompt_collection_view_state;
      DROP TABLE accordion_view_state;
      DROP TABLE markdown_content_ui_state;
      UPDATE schema_version SET version = 27;`)
  })()
}

/** Upgrades version 28 state and commits the remembered path after the managed files move. */
export const migrateLibraryTerminology = (db: Database.Database): void => {
  db.transaction(() => {
    /** Keep other machine preferences intact when replacing the last-opened path. */
    const lastPath = db.prepare(`SELECT json_extract(data_json, '$.lastWorkspaceInfoPath') FROM workspace_state
      WHERE workspace_id IS NULL AND state_type = 'application-machine' AND entity_id IS NULL`).pluck().get() as string | null | undefined
    db.exec(`
      ALTER TABLE workspace_state RENAME TO library_state;
      ALTER TABLE library_state RENAME COLUMN workspace_id TO library_id;
      DROP INDEX workspace_state_identity;
      DROP INDEX workspace_state_workspace_type;
      CREATE UNIQUE INDEX library_state_identity ON library_state (
        library_id IS NULL, COALESCE(library_id, ''), state_type, entity_id IS NULL, COALESCE(entity_id, '')
      );
      CREATE INDEX library_state_library_type ON library_state (library_id, state_type);
      UPDATE library_state SET state_type = 'library-navigation' WHERE state_type = 'workspace-navigation';
      UPDATE library_state SET state_type = 'library-last-opened' WHERE state_type = 'workspace-last-opened';
    `)
    db.prepare(`UPDATE library_state SET data_json = json_set(json_remove(data_json, '$.lastWorkspaceInfoPath'), '$.lastLibraryPath', ?)
      WHERE library_id IS NULL AND state_type = 'application-machine' AND entity_id IS NULL`)
      .run(migrateLibraryDirectory(lastPath ?? null))
    db.exec('UPDATE schema_version SET version = 29')
  })()
}

/** Copies the last legacy mockup selection before opening a library can consume its navigation row. */
export const migrateSelectedMockup = (db: Database.Database): void => {
  db.transaction(() => {
    /** The latest navigation row has the same precedence as the former preference reader. */
    const id = db.prepare(`SELECT json_extract(data_json, '$.selectedScreenData.mockupId')
      FROM library_state WHERE state_type = 'library-navigation' AND json_extract(data_json, '$.selectedScreen') = 'mockups'
      ORDER BY rowid DESC LIMIT 1`).pluck().get()
    if (typeof id === 'string' && id.length > 0) {
      // Preserve existing choices, including explicit null, and every unrelated application preference.
      db.prepare(`INSERT INTO library_state (library_id, state_type, entity_id, storage_scope, data_json)
        VALUES (NULL, 'application-user', NULL, 'user-specific',
          json_object('hasShownWelcome', json('false'), 'appSidebarExpanded', json('true'), 'selectedMockupId', @id))
        ON CONFLICT DO UPDATE SET data_json = json_set(data_json, '$.selectedMockupId', @id)
        WHERE json_type(data_json, '$.selectedMockupId') IS NULL`).run({ id })
    }
    db.exec('UPDATE schema_version SET version = 30')
  })()
}
