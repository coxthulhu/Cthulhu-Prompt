import type Database from 'better-sqlite3'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LIBRARY_STATE_SCOPES, type LibraryStateData, type LibraryStateType } from './LibraryState'

/** Writes one typed JSON object, including during startup before the database is published. */
export const writeLibraryState = <T extends LibraryStateType>(
  db: Database.Database,
  libraryId: string | null,
  stateType: T,
  entityId: string | null,
  data: LibraryStateData[T]
): void => {
  db.prepare(`INSERT INTO library_state (library_id, state_type, entity_id, storage_scope, data_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET storage_scope = excluded.storage_scope, data_json = excluded.data_json`)
    .run(libraryId, stateType, entityId, LIBRARY_STATE_SCOPES[stateType], JSON.stringify(data))
}

/** Shared JSON storage for application, library, and entity state. */
export class LibraryStateDataAccess {
  /** Reads a state object using null-safe identity comparisons. */
  static read<T extends LibraryStateType>(libraryId: string | null, stateType: T, entityId: string | null): LibraryStateData[T] | null {
    /** Serialized object selected by the full logical key. */
    const row = SqliteDataAccess.getDatabase().prepare(
      'SELECT data_json FROM library_state WHERE library_id IS ? AND state_type = ? AND entity_id IS ?'
    ).get(libraryId, stateType, entityId) as { data_json: string } | undefined
    return row ? JSON.parse(row.data_json) : null
  }

  /** Replaces a state object without affecting other types at the same identity. */
  static write<T extends LibraryStateType>(libraryId: string | null, stateType: T, entityId: string | null, data: LibraryStateData[T]): void {
    writeLibraryState(SqliteDataAccess.getDatabase(), libraryId, stateType, entityId, data)
  }

  /** Loads requested entity payloads in one query for content hydration. */
  static readMany<T extends LibraryStateType>(libraryId: string, stateType: T, entityIds: string[]): Array<{ entityId: string; data: LibraryStateData[T] }> {
    if (entityIds.length === 0) return []
    /** Bound entity parameters retain the existing bulk editor-state loading behavior. */
    const placeholders = entityIds.map(() => '?').join(', ')
    /** Serialized state rows for only the requested content. */
    const rows = SqliteDataAccess.getDatabase().prepare(
      `SELECT entity_id, data_json FROM library_state WHERE library_id = ? AND state_type = ? AND entity_id IN (${placeholders})`
    ).all(libraryId, stateType, ...entityIds) as Array<{ entity_id: string; data_json: string }>
    return rows.map((row) => ({ entityId: row.entity_id, data: JSON.parse(row.data_json) }))
  }

  /** Deletes exactly one state type at the supplied identity. */
  static delete(libraryId: string | null, stateType: LibraryStateType, entityId: string | null): void {
    SqliteDataAccess.getDatabase().prepare(
      'DELETE FROM library_state WHERE library_id IS ? AND state_type = ? AND entity_id IS ?'
    ).run(libraryId, stateType, entityId)
  }

  /** Lists entity identities for hydration and stale-entity cleanup. */
  static listEntityIds(libraryId: string, stateType: LibraryStateType): string[] {
    /** Entity rows belonging to this library and state type. */
    const rows = SqliteDataAccess.getDatabase().prepare(
      'SELECT entity_id FROM library_state WHERE library_id = ? AND state_type = ? AND entity_id IS NOT NULL'
    ).all(libraryId, stateType) as Array<{ entity_id: string }>
    return rows.map((row) => row.entity_id)
  }
}
