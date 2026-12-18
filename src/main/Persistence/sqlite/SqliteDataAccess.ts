import Database from 'better-sqlite3'
import { migrateTabs, migrateWindowSessions } from './MigrateWindowSessions'
import { app } from 'electron'
import * as path from 'path'
import { getFs } from '../../fs-provider'
import { isPlaywrightEnvironment } from '../../appEnvironment'

const SQLITE_FILENAME = 'CthulhuPrompt.sqlite3'
/** Profile database schema version supported by this build. */
const SCHEMA_VERSION = 4

let database: Database.Database | null = null
let inMemoryDatabase = false

const resolveDatabasePath = (): string => {
  return path.join(app.getPath('userData'), SQLITE_FILENAME)
}

/** Creates or upgrades the entire profile atomically before publishing the connection. */
export const initializeSchema = (db: Database.Database): void => {
  db.transaction(() => {
    db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)')
    /** Version stored by the build that created this profile database. */
    const existing = db.prepare('SELECT version FROM schema_version').pluck().get() as number | undefined
    if (existing === 1 || existing === 2 || existing === 3) {
      if (existing === 1) migrateWindowSessions(db)
      else migrateTabs(db, existing)
      db.prepare('UPDATE schema_version SET version = ?').run(SCHEMA_VERSION)
      return
    }
    if (existing !== undefined) {
      if (existing !== SCHEMA_VERSION) throw new Error(`Unsupported schema version ${existing}. Supported version is ${SCHEMA_VERSION}.`)
      return
    }
    db.exec(`CREATE TABLE library_state (
      library_id TEXT,
      state_type TEXT NOT NULL,
      entity_id TEXT,
      storage_scope TEXT NOT NULL CHECK (storage_scope IN ('machine-specific', 'user-specific')),
      data_json TEXT NOT NULL CHECK (json_valid(data_json) AND json_type(data_json) = 'object')
    );
    CREATE UNIQUE INDEX library_state_identity ON library_state (
      library_id IS NULL, COALESCE(library_id, ''), state_type, entity_id IS NULL, COALESCE(entity_id, '')
    );
    CREATE INDEX library_state_library_type ON library_state (library_id, state_type);
    INSERT INTO schema_version (version) VALUES (${SCHEMA_VERSION});`)
  })()
}

/** Opens the profile database and initializes its schema before application data is loaded. */
export function initializeDatabase(): void {
  if (database) {
    return
  }

  if (isPlaywrightEnvironment()) {
    const memoryDb = new Database(':memory:')
    initializeSchema(memoryDb)
    database = memoryDb
    inMemoryDatabase = true
    return
  }

  const fs = getFs()
  const userDataPath = app.getPath('userData')
  fs.mkdirSync(userDataPath, { recursive: true })

  const sqlitePath = resolveDatabasePath()
  const fileDb = new Database(sqlitePath)
  // A rollback journal allows SQLite to commit machine state and attached library content atomically.
  fileDb.pragma('journal_mode = DELETE')
  initializeSchema(fileDb)

  database = fileDb
  inMemoryDatabase = false
}

export class SqliteDataAccess {
  static runSqlForTests(sql: string): { rows?: Array<Record<string, unknown>> } {
    const trimmedSql = sql.trim()
    const db = this.getDatabase()
    const statement = db.prepare(trimmedSql)

    if (statement.reader) {
      return { rows: statement.all() as Array<Record<string, unknown>> }
    }

    statement.run()
    return {}
  }

  /** Runs synchronous SQLite commands inside one database transaction. */
  static runTransaction<TResult>(commands: () => TResult): TResult {
    return this.getDatabase().transaction(commands)()
  }

  static isUsingInMemoryDatabase(): boolean {
    return inMemoryDatabase
  }

  static getDatabase(): Database.Database {
    if (!database) {
      throw new Error('Database has not been initialized')
    }

    return database
  }
}
