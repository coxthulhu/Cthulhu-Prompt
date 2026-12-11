import type { ElectronApplication } from 'playwright'
import type { EventEmitter } from 'node:events'
import type { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { createCollectionViewState, type CollectionViewState } from '@shared/domain/ui-state/TabSession'
import { createTestRequestId } from './TestRequestId'
import { createDeterministicId } from '../fixtures/FixtureIds'

export const toSqlText = (value: string): string => {
  return `'${value.replace(/'/g, "''")}'`
}

const toSqlNullableText = (value: string | null | undefined): string => {
  return value === null || value === undefined ? 'NULL' : toSqlText(value)
}

export const runSqlQuery = async (
  electronApp: ElectronApplication,
  sql: string
): Promise<{ success: boolean; rows?: Array<Record<string, unknown>>; error?: string }> => {
  const requestId = createTestRequestId('sql')
  return await electronApp.evaluate(
    async ({ app }, payload) => {
      const { query, requestId } = payload
      return await new Promise<{
        success: boolean
        rows?: Array<Record<string, unknown>>
        error?: string
      }>((resolve) => {
        ;(app as EventEmitter).once(`test-run-sql-query-ready:${requestId}`, (nextPayload) => {
          resolve(nextPayload)
        })
        app.emit('test-run-sql-query', { requestId, sql: query })
      })
    },
    { query: sql, requestId }
  )
}

export const runSqlStatement = async (electronApp: ElectronApplication, sql: string): Promise<void> => {
  const result = await runSqlQuery(electronApp, sql)

  if (!result.success) {
    throw new Error(result.error ?? 'SQL query failed')
  }
}

/** Seeds a JSON state record directly, independently of the production adapters. */
export const seedLibraryState = async (
  electronApp: ElectronApplication,
  libraryId: string | null,
  stateType: string,
  entityId: string | null,
  data: object,
  storageScope: 'user-specific' | 'machine-specific' = 'user-specific'
): Promise<void> => {
  await runSqlStatement(electronApp, `INSERT INTO library_state
    (library_id, state_type, entity_id, storage_scope, data_json)
    VALUES (${toSqlNullableText(libraryId)}, ${toSqlText(stateType)}, ${toSqlNullableText(entityId)},
      ${toSqlText(storageScope)}, ${toSqlText(JSON.stringify(data))})
    ON CONFLICT DO UPDATE SET data_json = excluded.data_json, storage_scope = excluded.storage_scope`)
}

/** Reads actual persisted JSON without invoking production reconstruction code. */
export const readLibraryState = async <T = Record<string, unknown>>(
  electronApp: ElectronApplication, libraryId: string | null, stateType: string, entityId: string | null
): Promise<T | null> => {
  /** Full logical key includes nullable application and library scopes. */
  const result = await runSqlQuery(electronApp, `SELECT data_json FROM library_state
    WHERE library_id IS ${toSqlNullableText(libraryId)} AND state_type = ${toSqlText(stateType)}
      AND entity_id IS ${toSqlNullableText(entityId)}`)
  if (!result.success) throw new Error(result.error)
  return result.rows?.[0] ? JSON.parse(String(result.rows[0].data_json)) : null
}

/** Reads the actual SQLite combined collection order using the library's persisted identity. */
export const readLibraryCollectionOrder = async (
  electronApp: ElectronApplication,
  libraryPath: string
): Promise<{ entries: Array<{ kind: 'collection'; id: string }> } | null> => {
  /** These fixtures assign stable IDs to their library and default project. */
  return await readLibraryState(electronApp, createDeterministicId(libraryPath), 'collection-order',
    createDeterministicId(`${libraryPath}:DefaultProject`))
}

/** Reads settings from their application-wide user record. */
export const readSystemSettings = async (electronApp: ElectronApplication) =>
  (await readLibraryState<import('@shared/domain/settings/SystemSettings').SystemSettings>(electronApp, null, 'system-settings', null))!

/** Seeds the renderer's machine-local preferences without changing Welcome. */
export const seedUserPersistence = async (
  electronApp: ElectronApplication,
  data: {
    lastLibraryPath: string | null
    appSidebarWidthPx?: number
    settingsCollapsedSectionIds?: string[]
    settingsScrollTopPx?: number
    /** Selected work tab or title bar screen. */
    selectedTabId?: string | null
  }
): Promise<void> => {
  await seedLibraryState(electronApp, null, 'application-machine', null, {
    lastLibraryPath: data.lastLibraryPath,
    appSidebarWidthPx: data.appSidebarWidthPx ?? 275,
    settingsCollapsedSectionIds: data.settingsCollapsedSectionIds ?? [],
    settingsScrollTopPx: data.settingsScrollTopPx ?? 0,
    selectedTabId: data.selectedTabId ?? null
  }, 'machine-specific')
}

/** Marks Welcome as shown while keeping other user preferences, including in a fresh profile without the row. */
export const markWelcomeShown = async (electronApp: ElectronApplication): Promise<void> => {
  await runSqlStatement(electronApp, `INSERT INTO library_state (library_id, state_type, entity_id, storage_scope, data_json)
    VALUES (NULL, 'application-user', NULL, 'user-specific', '{"hasShownWelcome":true}')
    ON CONFLICT DO UPDATE SET data_json = json_set(data_json, '$.hasShownWelcome', json('true'))`)
}

/** Seeds machine-local window geometry and display modes. */
export const seedWindowPersistence = async (
  electronApp: ElectronApplication,
  data: { x: number | null; y: number | null; width: number | null; height: number | null; isMaximized: boolean | null; isFullScreen: boolean | null }
): Promise<void> => {
  await seedLibraryState(electronApp, null, 'window', null, data, 'machine-specific')
}

/** Collection location accepted by the tab-session seeder, with its status mode written as the stored string. */
type SeededCollectionView = Omit<CollectionViewState, 'selectedMode'> & { selectedMode: `${PromptStatusFolderId}` }

/** Splits a seeded collection location into the portable and machine-local halves stored by a tab session. */
const splitSeededView = (view: SeededCollectionView) => {
  /** Pixel geometry and editor state belong to the machine-local half. */
  const { scrollTopByMode, treeScrollTopByMode, editorViewStates, accordionSections, ...choices } = view
  return {
    user: { ...choices, accordionSections: accordionSections.map(({ id, isExpanded }) => ({ id, isExpanded })) },
    machine: { scrollTopByMode, treeScrollTopByMode, editorViewStates,
      heights: Object.fromEntries(accordionSections.map((section) => [section.id, section.configuredExpandedHeightPx])) }
  }
}

/** Seeds both storage scopes of a saved tab session before the library opens. */
export const seedTabSession = async (
  electronApp: ElectronApplication,
  libraryId: string,
  session: {
    /** Last-closed location of each collection; omitted fields use new-location defaults owned by the collection. */
    collections: Record<string, Partial<SeededCollectionView>>
    /** Listed collection shown by the only open tab, which starts selected. */
    tabCollectionId?: string
    /** Fixed screen selected when no tab is open. */
    selectedTabId?: string
  }
): Promise<void> => {
  /** Complete location of each listed collection. */
  const views = Object.fromEntries(Object.entries(session.collections).map(([id, view]) =>
    [id, splitSeededView({ ...createCollectionViewState(), contentOwnerId: id, ...view })]))
  /** Stable identity of the optional collection tab. */
  const tabId = `tab-${session.tabCollectionId}`
  /** The open tab starts from a copy of its collection's last-closed location. */
  const tab = session.tabCollectionId ? views[session.tabCollectionId] : undefined
  await seedLibraryState(electronApp, libraryId, 'tab-session-user', null, {
    selectedTabId: tab ? tabId : session.selectedTabId ?? 'home',
    tabs: tab ? [{ id: tabId, collectionId: session.tabCollectionId, openPromptId: null, lastAccessed: 0, search: '', view: tab.user }] : [],
    lastClosedCollections: Object.fromEntries(Object.entries(views).map(([id, view]) => [id, view.user]))
  })
  await seedLibraryState(electronApp, libraryId, 'tab-session-machine', null, {
    tabs: tab ? { [tabId]: { scrollTop: 0, view: tab.machine, singlePromptEditorViewStates: {} } } : {},
    lastClosedCollections: Object.fromEntries(Object.entries(views).map(([id, view]) => [id, view.machine]))
  }, 'machine-specific')
}

/** Reassembles the two renderer records for existing UI assertions. */
export const readUserPersistence = async (electronApp: ElectronApplication): Promise<{
  lastLibraryPath: string | null; appSidebarWidthPx: number; hasShownWelcome: number
  settingsCollapsedSectionIds: string[]; settingsScrollTopPx: number
}> => {
  /** Local path, sizing, and settings navigation state. */
  const machine = await readLibraryState<{
    lastLibraryPath: string | null; appSidebarWidthPx: number
    settingsCollapsedSectionIds?: string[]; settingsScrollTopPx?: number
  }>(electronApp, null, 'application-machine', null)
  /** Portable Welcome state, exposed numerically for existing assertions. */
  const user = await readLibraryState<{ hasShownWelcome: boolean }>(electronApp, null, 'application-user', null)
  return {
    lastLibraryPath: machine?.lastLibraryPath ?? null,
    appSidebarWidthPx: machine?.appSidebarWidthPx ?? 275,
    hasShownWelcome: user?.hasShownWelcome ? 1 : 0,
    settingsCollapsedSectionIds: machine?.settingsCollapsedSectionIds ?? [],
    settingsScrollTopPx: machine?.settingsScrollTopPx ?? 0
  }
}

/** Reads the session's actual SQLite payloads without calling the production adapter. */
export const readTabSession = async (electronApp: ElectronApplication, libraryId: string) => {
  /** Both storage scopes are fetched together so an autosave cannot split the observation. */
  const result = await runSqlQuery(electronApp, `SELECT state_type, data_json FROM library_state WHERE library_id = ${toSqlText(libraryId)} AND state_type IN ('tab-session-user', 'tab-session-machine')`)
  if (!result.success) throw new Error(result.error)
  /** Portable navigation and tab identities. */
  const user = JSON.parse(String(result.rows?.find((row) => row.state_type === 'tab-session-user')?.data_json ?? 'null')) as import('../../src/main/Persistence/sqlite/TabSessionPersistence').TabSessionUserState | null
  /** Local geometry keyed by the same identities. */
  const machine = JSON.parse(String(result.rows?.find((row) => row.state_type === 'tab-session-machine')?.data_json ?? 'null')) as import('../../src/main/Persistence/sqlite/TabSessionPersistence').TabSessionMachineState | null
  return { user, machine }
}

/** Reads one collection view from an explicitly chosen tab, or its last-closed snapshot. */
export const readCollectionView = async (electronApp: ElectronApplication, libraryId: string, collectionId?: string, tabIndex?: number) => {
  /** Actual persisted session in both storage scopes. */
  const { user, machine } = await readTabSession(electronApp, libraryId)
  /** Selected tab by identity, explicit index, or collection identity for single-view tests. */
  const tab = tabIndex !== undefined ? user?.tabs[tabIndex] : collectionId
    ? user?.tabs.find((candidate) => candidate.collectionId === collectionId && !candidate.openPromptId)
    : user?.tabs.find((candidate) => candidate.id === user.selectedTabId) ?? user?.tabs[0]
  /** Portable view choices from an open tab or remembered final close. */
  const view = tab?.view ?? (tabIndex === undefined && collectionId ? user?.lastClosedCollections[collectionId] : undefined)
  /** Machine-local geometry with the same owner. */
  const local = tab ? machine?.tabs[tab.id]?.view : machine?.lastClosedCollections[collectionId!]
  return view ? { ...view, ...local, accordionSections: view.accordionSections.map((section) => ({
    ...section, configuredExpandedHeightPx: local?.heights[section.id] ?? 1
  })) } : undefined
}
