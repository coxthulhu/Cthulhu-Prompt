import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { DomainEntityMap } from '@shared/domain/DomainChanges'
import type { LibrarySeedRecords } from '@shared/domain/library/LibraryDomainMutations'
import { prepareLibraryName, type Library, type LibraryListEntry, type LibraryPickerEntry } from '@shared/domain/library/Library'
import type { Project } from '@shared/domain/library/Project'
import { collectionEntryRef } from '@shared/domain/OrderContainer'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'
import { librariesDirectory } from './LibraryDirectory'
import type { SqlitePersistenceCommand, SqlitePersistenceLayer } from '../PersistenceTypes'

/** Domain entities with independently editable records in a library file. */
export type ContentKind = keyof LibrarySeedRecords

/** Parsed library content ready for a single database transaction. */
export interface LibraryContents extends LibrarySeedRecords {
  id: string
  name: string
  projects: Project[]
}

/** Kinds stored independently from the project membership and identity tables. */
export const contentKinds: readonly ContentKind[] = ['promptCollection', 'category', 'prompt', 'promptWorkflow', 'note']

/** Version 2 renames rulesets and their stored fields to workflows. */
const libraryDatabaseVersion = 2

/** Initial records for a new library. */
export const emptyContents = (id: string, name: string): LibraryContents => ({
  id, name, projects: [], promptCollection: [], category: [], prompt: [], promptWorkflow: [], note: []
})

/** The native database lives on the real filesystem, including in isolated Playwright profiles. */
const isManagedLibraryPath = (path: string): boolean =>
  dirname(resolve(path)).toLowerCase() === resolve(librariesDirectory()).toLowerCase() && path.toLowerCase().endsWith('.cthulhuprompt')

/** Lists managed files without opening their databases during first-launch detection. */
export const listLibraryPaths = (): string[] => {
  /** Only the active profile contributes entries to the catalog. */
  const directory = librariesDirectory()
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.cthulhuprompt'))
    .map((entry) => join(directory, entry.name))
}

/** Reads each managed library through a short-lived, read-only connection. */
const readLibraryCatalog = <T>(read: (db: Database.Database, entry: LibraryListEntry) => T): T[] =>
  listLibraryPaths().map((path) => {
    /** A read-only catalog lookup leaves the active attachment alone. */
    const db = new Database(path, { readonly: true, fileMustExist: true })
    try {
      const identity = db.prepare('SELECT id, name FROM library').get() as { id: string; name: string }
      return read(db, { ...identity, path })
    } finally {
      db.close()
    }
  })

/** Create and Rename only need library identities to check for collisions. */
export const listLibraries = (): LibraryListEntry[] =>
  readLibraryCatalog((_db, entry) => entry).sort((left, right) => left.name.localeCompare(right.name))

/** Pins the current library, then orders the rest by most recent open and name. */
export const listLibraryPickerEntries = (): LibraryPickerEntry[] =>
  readLibraryCatalog((db, entry) => {
    /** Indexed record counts include tasks, routines and workflows in every status; unopened version 1 files use 'promptRuleset'. */
    const counts = db.prepare(`SELECT
      (SELECT COUNT(*) FROM records WHERE kind IN ('prompt', 'promptWorkflow', 'promptRuleset')) AS promptCount,
      (SELECT COUNT(*) FROM records WHERE kind = 'promptCollection') AS collectionCount,
      (SELECT COUNT(*) FROM projects) AS projectCount`).get() as Pick<LibraryPickerEntry, 'promptCount' | 'collectionCount' | 'projectCount'>
    return {
      ...entry, ...counts,
      fileSizeBytes: statSync(entry.path).size,
      lastOpenedAt: LibraryStateDataAccess.read(entry.id, 'library-last-opened', null)?.lastOpenedAt ?? null,
      isCurrent: isAttachedLibrary(entry.path)
    }
  }).sort((left, right) => Number(right.isCurrent) - Number(left.isCurrent) ||
    (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0) || left.name.localeCompare(right.name))

/** Persists public metadata and membership. Display ordering is owned by the main database. */
const writeProjects = (db: Database.Database, schema: 'main' | 'content' | 'starter', projects: Project[]): void => {
  db.exec(`DELETE FROM ${schema}.project_collections; DELETE FROM ${schema}.projects`)
  /** Project metadata excludes the machine-local collection order. */
  const insertProject = db.prepare(`INSERT INTO ${schema}.projects VALUES (?, ?)`)
  /** Membership is keyed by collection so each collection has one project. */
  const insertMember = db.prepare(`INSERT INTO ${schema}.project_collections VALUES (?, ?)`)
  for (const { collectionEntries, ...metadata } of projects) {
    insertProject.run(metadata.id, JSON.stringify(metadata))
    for (const ref of collectionEntries) insertMember.run(ref.id, metadata.id)
  }
}

/** Publishes a fully seeded file. Playwright fixtures supply their own isolated database contents. */
const publishLibrary = async (
  source: LibraryContents,
  seed: (temporary: string, libraryPath: string) => Promise<void>
): Promise<string> => {
  /** Check identities even when filenames differ. */
  const catalog = listLibraries()
  const name = prepareLibraryName(source.name, catalog)
  if (name.error) throw new Error(name.error)
  /** The existing library naming rules determine the final filename. */
  const path = join(librariesDirectory(), name.folderName + '.cthulhuprompt')
  if (existsSync(path)) {
    throw new Error('A library with this name already exists')
  }
  if (catalog.some((entry) => entry.id === source.id)) throw new Error('A library with this ID already exists')
  mkdirSync(librariesDirectory(), { recursive: true })
  /** Keep the unfinished file beside the destination for atomic publication. */
  const temporary = join(librariesDirectory(), randomUUID() + '.tmp')
  try {
    /** Create the current schema before its first domain mutation. */
    const db = new Database(temporary)
    try {
      db.transaction(() => {
        db.exec(`PRAGMA user_version = ${libraryDatabaseVersion};
          CREATE TABLE library (id TEXT PRIMARY KEY, name TEXT NOT NULL);
          CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE project_collections (collection_id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id));
          CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, id));`)
      })()
    } finally {
      db.close()
    }
    await seed(temporary, path)
    renameSync(temporary, path)
    return path
  } finally {
    rmSync(temporary, { force: true })
  }
}

/** Publishes test fixtures without loading their caller-supplied IDs into production committed stores. */
export const publishFixtureLibrary = (source: LibraryContents): Promise<string> =>
  publishLibrary(source, async (temporary) => {
    /** Fixtures may be published before the main connection exists. */
    const db = new Database(temporary)
    try {
      db.transaction(() => {
        db.prepare('INSERT INTO library VALUES (?, ?)').run(source.id, source.name.trim())
        writeProjects(db, 'main', source.projects)
        /** Fixture records may intentionally reproduce obsolete data. */
        const insert = db.prepare('INSERT INTO records VALUES (?, ?, ?)')
        for (const kind of contentKinds) {
          for (const entity of source[kind]) insert.run(kind, entity.id, JSON.stringify(entity))
        }
      })()
    } finally { db.close() }
  })

/** Keeps a published file only after its private initialization commits, preserving the current attachment. */
export const publishInitializedLibrary = async (
  source: LibraryContents, seed: (path: string) => Promise<void>, initialize: (path: string) => Promise<void>
): Promise<string> => {
  /** Rollback can remove only the file created by this call. */
  const path = await publishLibrary(source, async (temporary, libraryPath) => {
    /** The seed commit writes the unpublished file through the `starter` attachment. */
    const db = SqliteDataAccess.getDatabase()
    db.prepare('ATTACH DATABASE ? AS starter').run(temporary)
    try { await seed(libraryPath) }
    finally { db.exec('DETACH DATABASE starter') }
  })
  try {
    await initialize(path)
    return path
  } catch (error) {
    rmSync(path)
    throw error
  }
}

/** The attached library participates in the same transaction as its machine-local state. */
let activeDatabasePath: string | null = null

/** Checks which managed file owns the current SQLite attachment on Windows. */
export const isAttachedLibrary = (path: string): boolean =>
  path.toLowerCase() === activeDatabasePath?.toLowerCase()

/** Releases the active file after pending edits have flushed. */
export const detachLibrary = (): void => {
  if (!activeDatabasePath) return
  SqliteDataAccess.getDatabase().exec('DETACH DATABASE content')
  activeDatabasePath = null
}

/** Opens an existing managed file and exposes its identity to the loader. */
export const attachLibrary = (path: string): { id: string; name: string } => {
  detachLibrary()
  if (!isManagedLibraryPath(path) || !existsSync(path)) throw new Error('Invalid library path')
  /** Attach to the same connection that owns the private state tables. */
  const db = SqliteDataAccess.getDatabase()
  db.prepare('ATTACH DATABASE ? AS content').run(path)
  activeDatabasePath = path
  /** The library schema version belongs to the portable file. */
  const version = db.pragma('content.user_version', { simple: true })
  if (version !== 1 && version !== libraryDatabaseVersion) throw new Error('Unsupported library database version')
  if (version === 1) SqliteDataAccess.runTransaction(() => {
    upgradeWorkflowTerminology(db)
    db.pragma(`content.user_version = ${libraryDatabaseVersion}`)
  })
  return db.prepare('SELECT id, name FROM content.library').get() as { id: string; name: string }
}

/** Finds an available starter name across all collection kinds in the same project. */
const availableStarterSuffix = (db: Database.Database, projectId: string, folderName: string, excludeId: string): string => {
  /** Folder names are compared without spaces or case, excluding the collection being renamed. */
  const used = new Set(db.prepare(`SELECT lower(json_extract(data, '$.folderName')) FROM content.records
    JOIN content.project_collections ON collection_id = id
    WHERE kind = 'promptCollection' AND project_id = ? AND id != ?`).pluck().all(projectId, excludeId))
  /** The unsuffixed starter occupies position one. */
  let suffix = 1
  while (used.has(suffix === 1 ? folderName : folderName + suffix)) suffix++
  return suffix === 1 ? '' : ` ${suffix}`
}

/** Renames version 1 ruleset kinds and fields, untitled ruleset defaults, and the ruleset starter collection to workflows. */
const upgradeWorkflowTerminology = (db: Database.Database): void => {
  // SQLite writes minified JSON, so the collection kind and every entry reference match the replaced text exactly.
  db.exec(`UPDATE content.records SET kind = 'promptWorkflow',
      data = json_set(json_remove(data, '$.rulesetText'), '$.workflowText', json_extract(data, '$.rulesetText'))
    WHERE kind = 'promptRuleset';
    UPDATE content.records SET data = json_set(data, '$.fallbackTitle', 'New Workflow' || substr(json_extract(data, '$.fallbackTitle'), 12))
    WHERE kind = 'promptWorkflow' AND (json_extract(data, '$.fallbackTitle') = 'New Ruleset'
      OR json_extract(data, '$.fallbackTitle') GLOB 'New Ruleset [1-9]*');
    UPDATE content.records SET data = json_set(json_remove(data, '$.rulesets'), '$.workflows', data -> '$.rulesets')
    WHERE kind = 'prompt' AND json_type(data, '$.rulesets') IS NOT NULL;
    UPDATE content.records SET data = replace(data, '"kind":"ruleset"', '"kind":"workflow"') WHERE kind = 'promptCollection';`)
  /** Workflow collections still using the ruleset starter name, with their owning project. */
  const starters = db.prepare(`SELECT id, project_id AS projectId FROM content.records JOIN content.project_collections ON collection_id = id
    WHERE kind = 'promptCollection' AND json_extract(data, '$.kind') = 'workflow' AND json_extract(data, '$.displayName') = 'My Rulesets'`)
    .all() as { id: string; projectId: string }[]
  /** Only the naming fields change, so the collection keeps its identity, membership and tabs. */
  const rename = db.prepare(`UPDATE content.records SET data = json_set(data, '$.displayName', ?, '$.folderName', ?)
    WHERE kind = 'promptCollection' AND id = ?`)
  for (const starter of starters) {
    /** Reserve the same next suffix used for other starter collections. */
    const suffix = availableStarterSuffix(db, starter.projectId, 'myworkflows', starter.id)
    rename.run('My Workflows' + suffix, 'MyWorkflows' + suffix.trim(), starter.id)
  }
}

/** Orders live identities using the user's saved positions and then their display directory names. */
const userOrder = <T extends { id: string; folderName: string }>(items: T[], saved: string[] = []): T[] => {
  /** Missing saved IDs disappear and newly discovered IDs retain alphabetical order. */
  const remaining = new Map(items.sort((a, b) => a.folderName.localeCompare(b.folderName)).map((item) => [item.id, item]))
  /** Existing IDs with an explicit saved position. */
  const ordered: T[] = []
  for (const id of saved) {
    /** A saved position applies only to a current member. */
    const item = remaining.get(id)
    if (item) {
      ordered.push(item)
      remaining.delete(id)
    }
  }
  return [...ordered, ...remaining.values()]
}

/** Merges project membership with the private order rows using preserved IDs. */
export const readLibraryProjects = (libraryId: string): Project[] => {
  /** Read membership and display order from the active connection. */
  const db = SqliteDataAccess.getDatabase()
  /** Project rows contain portable metadata only. */
  const projects = db.prepare('SELECT data FROM content.projects').all() as { data: string }[]
  /** Lookup for a project’s portable collection membership. */
  const members = db.prepare(`SELECT r.id, json_extract(r.data, '$.folderName') AS folderName
    FROM content.project_collections pc JOIN content.records r ON r.kind = 'promptCollection' AND r.id = pc.collection_id
    WHERE pc.project_id = ?`)
  return userOrder(projects.map((row) => {
    /** Restore this project’s private order after parsing its shared metadata. */
    const project: Project = JSON.parse(row.data)
    /** The names provide a deterministic initial ordering. */
    const owned = members.all(project.id) as { id: string; folderName: string }[]
    /** Each project owns its collection order. */
    const saved = LibraryStateDataAccess.read(libraryId, 'collection-order', project.id)
    /** Only collections belonging to this project receive an ordering entry. */
    const collectionEntries = userOrder(owned, saved?.entries.map((entry) => entry.id)).map((item) => collectionEntryRef(item.id))
    return { ...project, collectionEntries }
  }), LibraryStateDataAccess.read(libraryId, 'project-order', null)?.ids)
}

/** Compares each private order row with live membership, including rows owned by removed projects. */
const getLibraryOrderRepairs = ({ id, projects }: Library) => {
  /** Live project IDs in the user's resolved display order. */
  const ids = projects.map((project) => project.id)
  /** Projects whose private collection order is missing or out of date. */
  const changedProjects = projects.filter((project) => !isDeepStrictEqual(project.collectionEntries,
    LibraryStateDataAccess.read(id, 'collection-order', project.id)?.entries))
  /** Only this library's removed projects lose their private order. */
  const liveIds = new Set(ids)
  return {
    projectIds: isDeepStrictEqual(ids, LibraryStateDataAccess.read(id, 'project-order', null)?.ids) ? null : ids,
    changedProjects,
    orphanIds: LibraryStateDataAccess.listEntityIds(id, 'collection-order').filter((projectId) => !liveIds.has(projectId))
  }
}

/** A clean open can hydrate directly without creating a mutation or advancing a revision. */
export const needsLibraryOrderRepair = (library: Library): boolean => {
  /** Private rows compared with the resolved library returned by the adapter. */
  const { projectIds, changedProjects, orphanIds } = getLibraryOrderRepairs(library)
  return projectIds !== null || changedProjects.length > 0 || orphanIds.length > 0
}

/** Reads all content of one kind from the attached portable file for initial hydration. */
export const readLibraryContent = (kind: ContentKind): { id: string; data: string }[] =>
  SqliteDataAccess.getDatabase().prepare('SELECT id, data FROM content.records WHERE kind = ?').all(kind) as { id: string; data: string }[]

/** Library metadata and private preferences commit together on the attached connection. */
export const libraryDatabasePersistence: SqlitePersistenceLayer<Library, Record<string, never>> = {
  kind: 'sqlite',
  query: (id) => {
    /** The library row is independent of its path and project preferences. */
    const identity = SqliteDataAccess.getDatabase().prepare('SELECT name FROM content.library WHERE id = ?').get(id) as { name: string } | undefined
    return identity ? {
      id, libraryName: identity.name, libraryPath: activeDatabasePath!, projects: readLibraryProjects(id),
      lastOpenedAt: LibraryStateDataAccess.read(id, 'library-last-opened', null)?.lastOpenedAt ?? null
    } : null
  },
  command: (_, { before, after }) => {
    if (!after) throw new Error('Library deletion is unsupported')
    if (before && before.data.libraryName !== after.data.libraryName) {
      SqliteDataAccess.getDatabase().prepare('UPDATE content.library SET name = ? WHERE id = ?')
        .run(after.data.libraryName, after.data.id)
    }
    // Immer keeps the projects reference when a recipe leaves them alone, so recording an open never rewrites the portable file.
    if (before?.data.projects !== after.data.projects) {
      // The publication step already committed portable projects. Creation can run with another file attached.
      if (before) writeProjects(SqliteDataAccess.getDatabase(), 'content', after.data.projects)
      /** Private order rows belong to this library ID independently of the attachment. */
      const { projectIds, changedProjects, orphanIds } = getLibraryOrderRepairs(after.data)
      if (projectIds) LibraryStateDataAccess.write(after.data.id, 'project-order', null, { ids: projectIds })
      for (const project of changedProjects) LibraryStateDataAccess.write(after.data.id, 'collection-order', project.id, { entries: project.collectionEntries })
      for (const id of orphanIds) LibraryStateDataAccess.delete(after.data.id, 'collection-order', id)
    }
    if (before && after.data.lastOpenedAt !== null && after.data.lastOpenedAt !== before.data.lastOpenedAt) {
      LibraryStateDataAccess.write(after.data.id, 'library-last-opened', null, { lastOpenedAt: after.data.lastOpenedAt })
    }
  }
}

/** Inserts a new library's identity and project membership into the unpublished file attached as `starter`. */
export const starterLibraryPersistence: SqlitePersistenceCommand<Library, Record<string, never>> = {
  command: (_, { before, after }) => {
    if (before || !after) throw new Error('An unpublished library can only be inserted')
    /** Private order is initialized separately, after the file is published. */
    const db = SqliteDataAccess.getDatabase()
    db.prepare('INSERT INTO starter.library VALUES (?, ?)').run(after.data.id, after.data.libraryName)
    writeProjects(db, 'starter', after.data.projects)
  }
}

/** Reads and writes one stable domain entity in the open library, or in the unpublished file attached as `starter`. */
export const contentPersistence = <K extends ContentKind>(
  kind: K, schema: 'content' | 'starter' = 'content'
): SqlitePersistenceLayer<DomainEntityMap[K], Record<string, never>> => ({
  kind: 'sqlite',
  query: (id) => {
    /** Read the committed JSON representation by kind and ID. */
    const row = SqliteDataAccess.getDatabase().prepare(`SELECT data FROM ${schema}.records WHERE kind = ? AND id = ?`).get(kind, id) as { data: string } | undefined
    return row ? JSON.parse(row.data) : null
  },
  command: (id, { after }) => {
    /** Mutation commands run inside the caller’s transaction. */
    const db = SqliteDataAccess.getDatabase()
    if (after) db.prepare(`INSERT INTO ${schema}.records VALUES (?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data`).run(kind, id, JSON.stringify(after.data))
    else db.prepare(`DELETE FROM ${schema}.records WHERE kind = ? AND id = ?`).run(kind, id)
  }
})
