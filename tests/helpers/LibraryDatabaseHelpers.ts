import type { ElectronApplication } from 'playwright'
import type { DomainEntityMap } from '@shared/domain/DomainChanges'
import type { Project } from '@shared/domain/library/Project'
import type { PromptCollection, PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
import { runSqlQuery, runSqlStatement, toSqlText } from './UserPersistenceHelpers'

/** Library entities that can be inspected independently of the renderer cache. */
type Kind = 'prompt' | 'promptRuleset' | 'promptCollection' | 'note' | 'category'

/** Reads committed SQL rows and surfaces database errors immediately. */
export const rows = async (app: ElectronApplication, sql: string) => {
  /** SQL runs in Electron against the same profile as the tested UI. */
  const result = await runSqlQuery(app, sql)
  if (!result.success) throw new Error(result.error)
  return result.rows!
}

/** Ruleset names stored by earlier library versions: templates through version 7, then instruction sets in version 8. */
export const legacyRulesetTerminology = {
  7: { label: 'templates', kind: 'promptTemplate', text: 'templateText', references: 'templates', collectionKind: 'template',
    untitled: 'New Template', starter: 'My Templates' },
  8: { label: 'instruction sets', kind: 'promptInstructionSet', text: 'instructionSetText', references: 'instructionSets',
    collectionKind: 'instructionSet', untitled: 'New Instruction Set', starter: 'My Instruction Sets' }
} as const

/** Rewrites an attached current-format fixture with the ruleset kinds and fields stored by an earlier version. */
export const seedLegacyRulesetTerminology = async (app: ElectronApplication, version: keyof typeof legacyRulesetTerminology): Promise<void> => {
  /** Stored names written in place of the current ruleset names. */
  const legacy = legacyRulesetTerminology[version]
  await runSqlStatement(app, `UPDATE fixture.records SET kind = '${legacy.kind}',
    data = json_set(json_remove(data, '$.rulesetText'), '$.${legacy.text}', json_extract(data, '$.rulesetText'))
    WHERE kind = 'promptRuleset'`)
  await runSqlStatement(app, `UPDATE fixture.records SET data = json_set(json_remove(data, '$.rulesets'), '$.${legacy.references}', data -> '$.rulesets')
    WHERE kind = 'prompt' AND json_type(data, '$.rulesets') IS NOT NULL`)
  await runSqlStatement(app, `UPDATE fixture.records SET data = replace(data, '"kind":"ruleset"', '"kind":"${legacy.collectionKind}"')
    WHERE kind = 'promptCollection'`)
}

/** Writes the actual pre-v4 collection format to an attached fixture before testing migration. */
export const seedLegacyLibraryVersion = async (app: ElectronApplication, version: 2 | 3): Promise<void> => {
  await seedLegacyRulesetTerminology(app, 7)
  for (const row of await rows(app, "SELECT data FROM fixture.records WHERE kind = 'promptCollection'")) {
    /** The fixture builder produces current-format collection records. */
    const collection: PromptCollection = JSON.parse(String(row.data))
    for (const folder of ['completed', 'archived'] as const) {
      /** Legacy files retained order within each of these two lists. */
      const { entries } = collection.statusFolders[folder]
      /** Simulate the old writer independently of the production migration. */
      const legacy = {
        ordering: 'finalizedAt',
        promptIds: entries.filter((entry) => entry.kind !== 'note').map((entry) => entry.id),
        noteIds: entries.filter((entry) => entry.kind === 'note').map((entry) => entry.id)
      }
      await runSqlStatement(app, `UPDATE fixture.records SET data = json_set(data, '$.statusFolders.${folder}', json(${toSqlText(JSON.stringify(legacy))}))
        WHERE kind = 'promptCollection' AND id = ${toSqlText(collection.id)}`)
    }
  }
  await runSqlStatement(app, 'ALTER TABLE fixture.library RENAME TO workspace')
  await runSqlStatement(app, `PRAGMA fixture.user_version = ${version}`)
}

/** Reads one serialized domain record by a known SQL predicate. */
const record = async <T>(app: ElectronApplication, sql: string): Promise<T | null> => {
  /** Missing rows distinguish a deleted entity from an empty document. */
  const [row] = await rows(app, sql)
  return row ? JSON.parse(String(row.data)) : null
}

/** Reads an entity by its stable identity, including after title and collection changes. */
export const readRecord = <K extends Kind>(app: ElectronApplication, kind: K, id: string) =>
  record<DomainEntityMap[K]>(app, `SELECT data FROM content.records WHERE kind=${toSqlText(kind)} AND id=${toSqlText(id)}`)

/** Finds freshly created records when their generated IDs are unknown to the test. */
export const findRecord = <K extends Kind>(app: ElectronApplication, kind: K, field: 'title' | 'displayName' | 'folderName', value: string) =>
  record<DomainEntityMap[K]>(app, `SELECT data FROM content.records WHERE kind=${toSqlText(kind)} AND json_extract(data, '$.${field}')=${toSqlText(value)} COLLATE NOCASE`)

/** Resolves a collection in tests that select it by folder name. */
export const findCollection = (app: ElectronApplication, folder: string, kind: PromptCollectionKind = 'prompt') =>
  record<DomainEntityMap['promptCollection']>(app, `SELECT data FROM content.records WHERE kind='promptCollection'
    AND json_extract(data, '$.folderName')=${toSqlText(folder)} AND json_extract(data, '$.kind')=${toSqlText(kind)}`)

/** Reads a category layout from the collection that owns the order. */
export const readOrder = async (app: ElectronApplication, collectionId: string, status: 'active' | 'backlog' = 'active') =>
  (await readRecord(app, 'promptCollection', collectionId))!.statusFolders[status].categoryOrder

/** Retrieves public project metadata independently of its private display order. */
export const findProject = (app: ElectronApplication, folder: string) =>
  record<Omit<Project, 'collectionEntries'>>(app, `SELECT data FROM content.projects WHERE json_extract(data, '$.folderName')=${toSqlText(folder)}`)

/** Reads the prompt owned by a named project and task collection after a project rename or swap. */
export const projectPrompt = async (app: ElectronApplication, folder: string, title: string) => {
  /** Read collection records joined to their project through its portable membership. */
  const matches = await rows(app, `SELECT r.data FROM content.project_collections pc JOIN content.projects p ON p.id=pc.project_id
    JOIN content.records r ON r.kind='promptCollection' AND r.id=pc.collection_id
    WHERE json_extract(p.data, '$.folderName')=${toSqlText(folder)}`)
  for (const row of matches) {
    /** The active order identifies precisely which prompts belong to this collection. */
    const collection: DomainEntityMap['promptCollection'] = JSON.parse(String(row.data))
    for (const group of collection.statusFolders.active.categoryOrder.categories) {
      for (const entry of group.entries.filter((ref) => ref.kind === 'prompt')) {
        /** Match against the stored title after resolving the stable prompt ID. */
        const prompt = await readRecord(app, 'prompt', entry.id)
        if (prompt?.title === title) return prompt
      }
    }
  }
  return null
}
