import { getCollectionContentKind, type PromptCollection, type PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
import { getPromptStatusFolderContentIds } from '@shared/domain/markdown-content/MarkdownContent'
import { PROMPT_STATUS_FOLDERS } from '@shared/domain/prompt/Prompt'
import { resolveAvailablePromptFallbackTitle, type PromptFallbackTitleCandidate } from '@shared/domain/prompt/promptFallbackTitle'
import Database from 'better-sqlite3'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { DomainEntityMap } from '@shared/domain/DomainChanges'
import { prepareWorkspaceName, type Workspace, type WorkspaceListEntry, type WorkspacePickerEntry } from '@shared/domain/workspace/Workspace'
import type { Project } from '@shared/domain/workspace/Project'
import { collectionEntryRef } from '@shared/domain/OrderContainer'
import { SqliteDataAccess } from './SqliteDataAccess'
import { WorkspaceStateDataAccess } from './WorkspaceStateDataAccess'
import { UserPersistenceDataAccess } from './UserPersistenceDataAccess'
import type { SqlitePersistenceLayer } from '../PersistenceTypes'

/** Domain entities with independently editable records in a workspace file. */
export type ContentKind = 'promptCollection' | 'category' | 'prompt' | 'promptTemplate' | 'note'

/** Parsed workspace content ready for a single database transaction. */
export interface WorkspaceContents {
  id: string
  name: string
  projects: Project[]
  promptCollection: DomainEntityMap['promptCollection'][]
  category: DomainEntityMap['category'][]
  prompt: DomainEntityMap['prompt'][]
  promptTemplate: DomainEntityMap['promptTemplate'][]
  note: DomainEntityMap['note'][]
}

/** Kinds stored independently from the project membership and identity tables. */
export const contentKinds: readonly ContentKind[] = ['promptCollection', 'category', 'prompt', 'promptTemplate', 'note']

const workspaceDatabaseVersion = 5

/** Initial records for a new workspace. */
export const emptyContents = (id: string, name: string): WorkspaceContents => ({
  id, name, projects: [], promptCollection: [], category: [], prompt: [], promptTemplate: [], note: []
})

/** Workspace files share only the current build profile's managed directory. */
export const workspacesDirectory = (): string => join(app.getPath('userData'), 'Workspaces')

/** The native database lives on the real filesystem, including in isolated Playwright profiles. */
const isManagedWorkspacePath = (path: string): boolean =>
  dirname(resolve(path)).toLowerCase() === resolve(workspacesDirectory()).toLowerCase() && path.toLowerCase().endsWith('.cthulhuprompt')

/** Lists managed files without opening their databases during first-launch detection. */
export const listWorkspacePaths = (): string[] => {
  /** Only the active profile contributes entries to the catalog. */
  const directory = workspacesDirectory()
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.cthulhuprompt'))
    .map((entry) => join(directory, entry.name))
}

/** Reads each managed workspace through a short-lived, read-only connection. */
const readWorkspaceCatalog = <T>(read: (db: Database.Database, entry: WorkspaceListEntry) => T): T[] =>
  listWorkspacePaths().map((path) => {
    /** A read-only catalog lookup leaves the active attachment alone. */
    const db = new Database(path, { readonly: true, fileMustExist: true })
    try {
      /** Identity is read from the file so discovery needs no separate registry. */
      const identity = db.prepare('SELECT id, name FROM workspace').get() as { id: string; name: string }
      return read(db, { ...identity, path })
    } finally {
      db.close()
    }
  })

/** Create and Rename only need workspace identities to check for collisions. */
export const listWorkspaces = (): WorkspaceListEntry[] =>
  readWorkspaceCatalog((_db, entry) => entry).sort((left, right) => left.name.localeCompare(right.name))

/** Pins the current workspace, then orders the rest by most recent open and name. */
export const listWorkspacePickerEntries = (): WorkspacePickerEntry[] =>
  readWorkspaceCatalog((db, entry) => {
    /** Indexed record counts include tasks, routines and templates in every status. */
    const counts = db.prepare(`SELECT
      (SELECT COUNT(*) FROM records WHERE kind IN ('prompt', 'promptTemplate')) AS promptCount,
      (SELECT COUNT(*) FROM records WHERE kind = 'promptCollection') AS collectionCount,
      (SELECT COUNT(*) FROM projects) AS projectCount`).get() as Pick<WorkspacePickerEntry, 'promptCount' | 'collectionCount' | 'projectCount'>
    return {
      ...entry, ...counts,
      fileSizeBytes: statSync(entry.path).size,
      lastOpenedAt: WorkspaceStateDataAccess.read(entry.id, 'workspace-last-opened', null)?.lastOpenedAt ?? null,
      isCurrent: entry.path.toLowerCase() === activeDatabasePath?.toLowerCase()
    }
  }).sort((left, right) => Number(right.isCurrent) - Number(left.isCurrent) ||
    (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0) || left.name.localeCompare(right.name))

/** Persists public metadata and membership. Display ordering is owned by the main database. */
const writeProjects = (db: Database.Database, schema: 'main' | 'content', projects: Project[]): void => {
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

/** Publishes a fully committed file. Validation and failed writes leave the catalog intact. */
export const publishWorkspace = (source: WorkspaceContents): string => {
  /** Check identities even when filenames differ. */
  const catalog = listWorkspaces()
  const name = prepareWorkspaceName(source.name, catalog)
  if (name.error) throw new Error(name.error)
  /** The existing workspace naming rules determine the final filename. */
  const path = join(workspacesDirectory(), name.folderName + '.cthulhuprompt')
  if (existsSync(path)) {
    throw new Error('A workspace with this name already exists')
  }
  if (catalog.some((entry) => entry.id === source.id)) throw new Error('A workspace with this ID already exists')
  mkdirSync(workspacesDirectory(), { recursive: true })
  /** Keep the unfinished file beside the destination for atomic publication. */
  const temporary = join(workspacesDirectory(), randomUUID() + '.tmp')
  try {
    /** All initial rows are committed before the filename becomes visible. */
    const db = new Database(temporary)
    try {
      db.transaction(() => {
        db.exec(`PRAGMA user_version = ${workspaceDatabaseVersion};
          CREATE TABLE workspace (id TEXT PRIMARY KEY, name TEXT NOT NULL);
          CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE project_collections (collection_id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id));
          CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, id));`)
        db.prepare('INSERT INTO workspace VALUES (?, ?)').run(source.id, name.displayName)
        writeProjects(db, 'main', source.projects)
        /** One prepared statement writes all independent records. */
        const insert = db.prepare('INSERT INTO records VALUES (?, ?, ?)')
        for (const kind of contentKinds) {
          for (const entity of source[kind]) insert.run(kind, entity.id, JSON.stringify(entity))
        }
      })()
    } finally {
      db.close()
    }
    renameSync(temporary, path)
    return path
  } finally {
    rmSync(temporary, { force: true })
  }
}

/** The attached workspace participates in the same transaction as its machine-local state. */
let activeDatabasePath: string | null = null

/** Releases the active file after pending edits have flushed. */
export const detachWorkspace = (): void => {
  if (!activeDatabasePath) return
  SqliteDataAccess.getDatabase().exec('DETACH DATABASE content')
  activeDatabasePath = null
}

/** Opens an existing managed file and exposes its identity to the loader. */
export const attachWorkspace = (path: string): { id: string; name: string } => {
  detachWorkspace()
  if (!isManagedWorkspacePath(path) || !existsSync(path)) throw new Error('Invalid workspace path')
  /** Attach to the same connection that owns the private state tables. */
  const db = SqliteDataAccess.getDatabase()
  db.prepare('ATTACH DATABASE ? AS content').run(path)
  activeDatabasePath = path
  /** The workspace schema version belongs to the portable file. */
  const version = db.pragma('content.user_version', { simple: true })
  if (version !== 2 && version !== 3 && version !== 4 && version !== workspaceDatabaseVersion) throw new Error('Unsupported workspace database version')
  /** Stable identity for the workspace's private collection ordering. */
  const identity = db.prepare('SELECT id, name FROM content.workspace').get() as { id: string; name: string }
  if (version < workspaceDatabaseVersion) SqliteDataAccess.runTransaction(() => {
    if (version < 4) upgradeFinalizedEntries(db)
    if (version === 2) upgradeTaskNames(db)
    db.exec("UPDATE content.projects SET data = json_remove(data, '$.abbreviation') WHERE json_type(data, '$.abbreviation') IS NOT NULL")
    db.pragma(`content.user_version = ${workspaceDatabaseVersion}`)
  })
  return identity
}

/** Moves the open database and commits its new label and remembered path together. */
export const renameWorkspace = (workspaceId: string, workspaceName: string): string => {
  /** Look up the source by identity so the caller cannot supply a filesystem path. */
  const catalog = listWorkspaces()
  /** The active workspace is the only file Home can rename. */
  const current = catalog.find((entry) => entry.id === workspaceId)
  if (!current || current.path !== activeDatabasePath) throw new Error('Workspace is not open')
  /** Apply the creation rules while allowing a change in spacing or capitalization. */
  const name = prepareWorkspaceName(workspaceName, catalog.filter((entry) => entry.id !== workspaceId))
  if (name.error) throw new Error(name.error)
  /** Destination follows the same filename convention as workspace creation. */
  const destination = join(workspacesDirectory(), name.folderName + '.cthulhuprompt')
  if (destination.toLowerCase() !== current.path.toLowerCase() && existsSync(destination)) {
    throw new Error('A workspace with this name already exists')
  }

  // Release SQLite's Windows file handle before moving the database.
  detachWorkspace()
  /** Tracks which filename to restore if the move or SQLite transaction fails. */
  let moved = false
  try {
    if (current.path !== destination) {
      renameSync(current.path, destination)
      moved = true
    }
    attachWorkspace(destination)
    SqliteDataAccess.runTransaction(() => {
      SqliteDataAccess.getDatabase().prepare('UPDATE content.workspace SET name = ? WHERE id = ?').run(name.displayName, workspaceId)
      UserPersistenceDataAccess.updateUserPersistence({ ...UserPersistenceDataAccess.readUserPersistence(), lastWorkspaceInfoPath: destination })
    })
    return destination
  } catch (error) {
    detachWorkspace()
    if (moved) renameSync(destination, current.path)
    attachWorkspace(current.path)
    throw error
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
export const readWorkspaceProjects = (workspaceId: string): Project[] => {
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
    const saved = WorkspaceStateDataAccess.read(workspaceId, 'collection-order', project.id)
    /** Only collections belonging to this project receive an ordering entry. */
    const collectionEntries = userOrder(owned, saved?.entries.map((entry) => entry.id)).map((item) => collectionEntryRef(item.id))
    return { ...project, collectionEntries }
  }), WorkspaceStateDataAccess.read(workspaceId, 'project-order', null)?.ids)
}

/** Separately saves each project's private order and removes preferences of deleted projects. */
export const saveWorkspaceOrder = (workspace: Pick<Workspace, 'id' | 'projects'>, previous: Project[] = []): void => {
  WorkspaceStateDataAccess.write(workspace.id, 'project-order', null, { ids: workspace.projects.map((project) => project.id) })
  for (const project of workspace.projects) WorkspaceStateDataAccess.write(workspace.id, 'collection-order', project.id, { entries: project.collectionEntries })
  for (const old of previous) {
    if (!workspace.projects.some((project) => project.id === old.id)) WorkspaceStateDataAccess.delete(workspace.id, 'collection-order', old.id)
  }
}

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

/** Seeds the tie order with existing tasks, routines, or templates followed by existing notes. */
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
      /** Legacy folder read from this workspace's portable database. */
      const folder: LegacyFinalFolder = JSON.parse(value)
      return JSON.stringify({ ordering: 'finalizedAt', entries: [
        ...folder.promptIds.map((id) => ({ kind, id })),
        ...folder.noteIds.map((id) => ({ kind: 'note', id }))
      ] })
    }
    save.run(convert(collection.completed), convert(collection.archived), collection.id)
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

/** Workspace metadata and private preferences commit together on the attached connection. */
export const workspaceDatabasePersistence: SqlitePersistenceLayer<Workspace, Record<string, never>> = {
  kind: 'sqlite',
  query: (id) => {
    /** The workspace row is independent of its path and project preferences. */
    const identity = SqliteDataAccess.getDatabase().prepare('SELECT name FROM content.workspace WHERE id = ?').get(id) as { name: string } | undefined
    return identity ? { id, workspaceName: identity.name, workspacePath: activeDatabasePath!, projects: readWorkspaceProjects(id) } : null
  },
  command: (_, { before, after }) => {
    if (!after) throw new Error('Workspace deletion is unsupported')
    writeProjects(SqliteDataAccess.getDatabase(), 'content', after.data.projects)
    saveWorkspaceOrder(after.data, before?.data.projects)
  }
}

/** Reads and writes one stable domain entity through the current workspace connection. */
export const contentPersistence = <K extends ContentKind>(kind: K): SqlitePersistenceLayer<DomainEntityMap[K], Record<string, never>> => ({
  kind: 'sqlite',
  query: (id) => {
    /** Read the committed JSON representation by kind and ID. */
    const row = SqliteDataAccess.getDatabase().prepare('SELECT data FROM content.records WHERE kind = ? AND id = ?').get(kind, id) as { data: string } | undefined
    return row ? JSON.parse(row.data) : null
  },
  command: (id, { after }) => {
    /** Mutation commands run inside the caller’s transaction. */
    const db = SqliteDataAccess.getDatabase()
    if (after) db.prepare('INSERT INTO content.records VALUES (?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data').run(kind, id, JSON.stringify(after.data))
    else db.prepare('DELETE FROM content.records WHERE kind = ? AND id = ?').run(kind, id)
  }
})
