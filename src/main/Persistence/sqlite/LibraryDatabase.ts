import { getCollectionContentKind, type PromptCollection, type PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { PROMPT_STATUS_FOLDERS } from '@shared/domain/prompt/Prompt'
import { resolveAvailablePromptFallbackTitle, type PromptFallbackTitleCandidate } from '@shared/domain/prompt/promptFallbackTitle'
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
export const contentKinds: readonly ContentKind[] = ['promptCollection', 'category', 'prompt', 'promptRuleset', 'note']

/** Version 9 renames instruction sets, which were templates before version 8, and their stored fields to rulesets. */
const libraryDatabaseVersion = 9

/** Initial records for a new library. */
export const emptyContents = (id: string, name: string): LibraryContents => ({
  id, name, projects: [], promptCollection: [], category: [], prompt: [], promptRuleset: [], note: []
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
      /** The picker can read older identities before their first writable open. */
      const identityTable = Number(db.pragma('user_version', { simple: true })) < 6 ? 'workspace' : 'library'
      const identity = db.prepare(`SELECT id, name FROM ${identityTable}`).get() as { id: string; name: string }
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
    /** Indexed record counts include tasks, routines and rulesets in every status; unopened older files use their legacy ruleset kinds. */
    const counts = db.prepare(`SELECT
      (SELECT COUNT(*) FROM records WHERE kind IN ('prompt', 'promptRuleset', 'promptInstructionSet', 'promptTemplate')) AS promptCount,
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

/** Matches the database being opened before consuming its former application-wide tab preferences. */
export const ownsAttachedLibrary = (id: string, path: string): boolean => isAttachedLibrary(path) &&
  !!SqliteDataAccess.getDatabase().prepare('SELECT 1 FROM content.library WHERE id = ?').get(id)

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
  const version = Number(db.pragma('content.user_version', { simple: true }))
  if (version < 2 || version > libraryDatabaseVersion) throw new Error('Unsupported library database version')
  if (version < libraryDatabaseVersion) SqliteDataAccess.runTransaction(() => {
    // Older upgrades derive entry kinds from the collection kind, so the ruleset names must exist first.
    if (version < 9) upgradeRulesetTerminology(db, version < 8 ? legacyTemplateNames : legacyInstructionSetNames)
    if (version < 4) upgradeFinalizedEntries(db)
    if (version === 2) upgradeTaskNames(db)
    if (version < 5) db.exec("UPDATE content.projects SET data = json_remove(data, '$.abbreviation') WHERE json_type(data, '$.abbreviation') IS NOT NULL")
    if (version < 6) db.exec('ALTER TABLE content.workspace RENAME TO library')
    if (version < 7) db.exec(`UPDATE content.records SET data = json_set(json_remove(data, '$.description'), '$.initialPromptText', '')
      WHERE kind = 'category'`)
    db.pragma(`content.user_version = ${libraryDatabaseVersion}`)
  })
  return db.prepare('SELECT id, name FROM content.library').get() as { id: string; name: string }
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

/** Finds an available starter name across all collection kinds in the same project. */
const availableStarterSuffix = (db: Database.Database, projectId: string, folderName: string, excludeId = ''): string => {
  /** Folder names are compared without spaces or case, excluding the collection being renamed. */
  const used = new Set(db.prepare(`SELECT lower(json_extract(data, '$.folderName')) FROM content.records
    JOIN content.project_collections ON collection_id = id
    WHERE kind = 'promptCollection' AND project_id = ? AND id != ?`).pluck().all(projectId, excludeId))
  /** The unsuffixed starter occupies position one. */
  let suffix = 1
  while (used.has(suffix === 1 ? folderName : folderName + suffix)) suffix++
  return suffix === 1 ? '' : ` ${suffix}`
}

/** Version 2 and 3 files kept notes and prompt-like entries in separate final-folder lists. */
type LegacyFinalFolder = { promptIds: string[]; noteIds: string[] }

/** Seeds the tie order with existing tasks, routines, or rulesets followed by existing notes. */
const upgradeFinalizedEntries = (db: Database.Database): void => {
  /** Only the two final folders of each collection need a replacement. */
  const collections = db.prepare(`SELECT id, json_extract(data, '$.kind') AS kind,
    json_extract(data, '$.statusFolders.completed') AS completed, json_extract(data, '$.statusFolders.archived') AS archived
    FROM content.records WHERE kind = 'promptCollection'`).all() as {
    id: string; kind: PromptCollectionKind; completed: string; archived: string
  }[]
  /** Keep category layouts and all unrelated collection metadata intact. */
  const save = db.prepare(`UPDATE content.records SET data = json_set(data,
    '$.statusFolders.completed', json(?), '$.statusFolders.archived', json(?)) WHERE kind = 'promptCollection' AND id = ?`)
  for (const collection of collections) {
    /** Routines use the same record kind as tasks. */
    const kind = getCollectionContentKind(collection.kind)
    /** Encode each old list in its original order, retaining every member. */
    const convert = (value: string): string => {
      /** Legacy folder read from this library's portable database. */
      const folder: LegacyFinalFolder = JSON.parse(value)
      return JSON.stringify({ ordering: 'finalizedAt', entries: [
        ...folder.promptIds.map((id) => ({ kind, id })),
        ...folder.noteIds.map((id) => ({ kind: 'note', id }))
      ] })
    }
    save.run(convert(collection.completed), convert(collection.archived), collection.id)
  }
}

/** Stored ruleset names before version 8, when rulesets were templates. */
const legacyTemplateNames = {
  kind: 'promptTemplate', text: 'templateText', references: 'templates', collectionKind: 'template',
  untitled: 'New Template', starter: 'My Templates'
}

/** Stored ruleset names in version 8, when rulesets were instruction sets. */
const legacyInstructionSetNames: typeof legacyTemplateNames = {
  kind: 'promptInstructionSet', text: 'instructionSetText', references: 'instructionSets', collectionKind: 'instructionSet',
  untitled: 'New Instruction Set', starter: 'My Instruction Sets'
}

/** Renames one earlier version's stored kinds and fields, untitled defaults, and starter collection to rulesets. */
const upgradeRulesetTerminology = (db: Database.Database, legacy: typeof legacyTemplateNames): void => {
  // SQLite writes minified JSON, so the collection kind and every entry reference match the replaced text exactly.
  db.exec(`UPDATE content.records SET kind = 'promptRuleset',
      data = json_set(json_remove(data, '$.${legacy.text}'), '$.rulesetText', json_extract(data, '$.${legacy.text}'))
    WHERE kind = '${legacy.kind}';
    UPDATE content.records SET data = json_set(data, '$.fallbackTitle',
      'New Ruleset' || substr(json_extract(data, '$.fallbackTitle'), ${legacy.untitled.length + 1}))
    WHERE kind = 'promptRuleset' AND (json_extract(data, '$.fallbackTitle') = '${legacy.untitled}'
      OR json_extract(data, '$.fallbackTitle') GLOB '${legacy.untitled} [1-9]*');
    UPDATE content.records SET data = json_set(json_remove(data, '$.${legacy.references}'), '$.rulesets', data -> '$.${legacy.references}')
    WHERE kind = 'prompt' AND json_type(data, '$.${legacy.references}') IS NOT NULL;
    UPDATE content.records SET data = replace(data, '"kind":"${legacy.collectionKind}"', '"kind":"ruleset"') WHERE kind = 'promptCollection';`)
  /** Ruleset collections still using the earlier starter name, with their owning project. */
  const starters = db.prepare(`SELECT id, project_id AS projectId FROM content.records JOIN content.project_collections ON collection_id = id
    WHERE kind = 'promptCollection' AND json_extract(data, '$.kind') = 'ruleset' AND json_extract(data, '$.displayName') = ?`)
    .all(legacy.starter) as { id: string; projectId: string }[]
  /** Only the naming fields change, so the collection keeps its identity, membership and tabs. */
  const rename = db.prepare(`UPDATE content.records SET data = json_set(data, '$.displayName', ?, '$.folderName', ?)
    WHERE kind = 'promptCollection' AND id = ?`)
  for (const starter of starters) {
    /** Reserve the same next suffix used for other starter collections. */
    const suffix = availableStarterSuffix(db, starter.projectId, 'myrulesets', starter.id)
    rename.run('My Rulesets' + suffix, 'MyRulesets' + suffix.trim(), starter.id)
  }
}

/** Renames the old task defaults once, after folder conversion in the same transaction. */
const upgradeTaskNames = (db: Database.Database): void => {
  SqliteDataAccess.runTransaction(() => {
    /** Only task collections own tasks, even though routines use the same record kind. */
    const collections = db.prepare(`SELECT project_id AS projectId, data FROM content.records
      JOIN content.project_collections ON collection_id = id
      WHERE kind = 'promptCollection' AND json_extract(data, '$.kind') = 'prompt'`).all() as { projectId: string; data: string }[]
    /** Read just the naming fields of untitled items, without loading their editor text. */
    const untitled = db.prepare(`SELECT id, json_extract(data, '$.title') AS title, json_extract(data, '$.fallbackTitle') AS fallbackTitle
      FROM content.records WHERE kind = 'prompt' AND json_extract(data, '$.title') = ''`).all() as PromptFallbackTitleCandidate[]
    /** Status-folder membership supplies the title collision scope. */
    const byId = new Map(untitled.map((item) => [item.id, item]))
    /** The collection keeps its identity, membership and saved tab positions. */
    const renameCollection = db.prepare(`UPDATE content.records SET data = json_set(data, '$.displayName', ?, '$.folderName', ?)
      WHERE kind = 'promptCollection' AND id = ?`)
    /** Touch only the generated title so user text and timestamps survive the migration. */
    const renameTask = db.prepare("UPDATE content.records SET data = json_set(data, '$.fallbackTitle', ?) WHERE kind = 'prompt' AND id = ?")
    for (const row of collections) {
      /** The original collection supplies all ordered and finalized task IDs. */
      const collection: PromptCollection = JSON.parse(row.data)
      if (collection.displayName === 'My Prompts') {
        /** Reserve the same next suffix used for other starter collections. */
        const suffix = availableStarterSuffix(db, row.projectId, 'mytasks', collection.id)
        renameCollection.run('My Tasks' + suffix, 'MyTasks' + suffix.trim(), collection.id)
      }
      for (const folder of PROMPT_STATUS_FOLDERS) {
        /** Untitled siblings share the normal fallback-title numbering rules. */
        const siblings = getPromptStatusFolderContentIds(collection, folder.id).flatMap((id) => byId.get(id) ?? [])
        /** Existing names have priority over incoming defaults. */
        const used = new Set(siblings.map((item) => item.fallbackTitle))
        /** Translate only the base default and its generated positive integer suffixes. */
        const renamed = siblings.filter((item) => /^New Prompt(?: [1-9]\d*)?$/.test(item.fallbackTitle))
        // Reserve each direct translation before allocating a new number to any collision.
        for (const item of renamed) item.fallbackTitle = item.fallbackTitle.replace('New Prompt', 'New Task')
        for (const item of renamed) {
          if (used.has(item.fallbackTitle)) item.fallbackTitle = resolveAvailablePromptFallbackTitle(siblings, item.id, item.fallbackTitle)
          used.add(item.fallbackTitle)
          renameTask.run(item.fallbackTitle, item.id)
        }
      }
    }
  })
}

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
