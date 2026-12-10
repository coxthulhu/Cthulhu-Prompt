import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Library } from '@shared/domain/library/Library'

/** SQLite and library-state spies used to observe which rows a library command writes. */
const mocks = vi.hoisted(() => {
  /** Statement spies shared by every prepared query. */
  const statement = { run: vi.fn(), get: vi.fn(() => ({ name: 'Library' })), all: vi.fn(() => []) }
  return {
    db: { exec: vi.fn(), prepare: vi.fn(() => statement) },
    state: { read: vi.fn(), write: vi.fn(), delete: vi.fn(), listEntityIds: vi.fn(() => []) }
  }
})

vi.mock('better-sqlite3', () => ({ default: vi.fn() }))
vi.mock('../../src/main/Persistence/sqlite/SqliteDataAccess', () => ({
  SqliteDataAccess: { getDatabase: () => mocks.db }
}))
vi.mock('../../src/main/Persistence/sqlite/LibraryStateDataAccess', () => ({ LibraryStateDataAccess: mocks.state }))
vi.mock('../../src/main/Persistence/sqlite/UserPersistenceDataAccess', () => ({ UserPersistenceDataAccess: {} }))
vi.mock('../../src/main/Persistence/sqlite/LibraryDirectory', () => ({ librariesDirectory: () => 'C:\\Libraries' }))

import { libraryDatabasePersistence } from '../../src/main/Persistence/sqlite/LibraryDatabase'

/** Committed library with one project and no recorded open. */
const library: Library = {
  id: 'library', libraryPath: 'C:\\Libraries\\Library.cthulhuprompt', libraryName: 'Library', lastOpenedAt: null,
  projects: [{ id: 'project', name: 'Default Project', folderName: 'DefaultProject',
    collectionEntries: [{ kind: 'collection', id: 'collection' }] }]
}

/** Wraps library data in the persistence transition record shape. */
const record = (data: Library) => ({ data, persistenceFields: {} })

describe('library database persistence', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads the last-opened time with the library identity', () => {
    mocks.state.read.mockImplementation((_libraryId: string, stateType: string) =>
      stateType === 'library-last-opened' ? { lastOpenedAt: 1234 } : null)
    expect(libraryDatabasePersistence.query('library', {}))
      .toMatchObject({ id: 'library', libraryName: 'Library', projects: [], lastOpenedAt: 1234 })
  })

  it('writes only the last-opened row when the projects reference is unchanged', () => {
    libraryDatabasePersistence.command(library.id, {
      before: record(library),
      after: record({ ...library, lastOpenedAt: 1234 })
    })
    expect(mocks.db.exec).not.toHaveBeenCalled()
    expect(mocks.db.prepare).not.toHaveBeenCalled()
    expect(mocks.state.write).toHaveBeenCalledTimes(1)
    expect(mocks.state.write).toHaveBeenCalledWith('library', 'library-last-opened', null, { lastOpenedAt: 1234 })
  })

  it('rewrites projects and their order without rewriting an unchanged last-opened time', () => {
    /** Project list replaced by a project-management save. */
    const projects = [...library.projects, { id: 'second', name: 'Second', folderName: 'Second', collectionEntries: [] }]
    libraryDatabasePersistence.command(library.id, {
      before: record({ ...library, lastOpenedAt: 1234 }),
      after: record({ ...library, lastOpenedAt: 1234, projects })
    })
    expect(mocks.db.exec).toHaveBeenCalledWith('DELETE FROM content.project_collections; DELETE FROM content.projects')
    expect(mocks.state.write).toHaveBeenCalledWith('library', 'project-order', null, { ids: ['project', 'second'] })
    expect(mocks.state.write).not.toHaveBeenCalledWith('library', 'library-last-opened', null, expect.anything())
  })
})
