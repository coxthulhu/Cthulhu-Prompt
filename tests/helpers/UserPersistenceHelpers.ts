import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import type { TabUser, TabMachine } from '../../src/main/Persistence/sqlite/TabSessionPersistence'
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
    lastLibraryPath: data.lastLibraryPath
  }, 'machine-specific')
  await seedLibraryState(electronApp, null, 'window-machine', MAIN_WINDOW_ID, {
    appSidebarWidthPx: data.appSidebarWidthPx ?? 275,
    settingsScrollTopPx: data.settingsScrollTopPx ?? 0
  }, 'machine-specific')
  await seedLibraryState(electronApp, null, 'window-user', MAIN_WINDOW_ID, {
    settingsCollapsedSectionIds: data.settingsCollapsedSectionIds ?? [],
    selectedTabId: data.selectedTabId ?? null
  })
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
  await seedLibraryState(electronApp, null, 'window', MAIN_WINDOW_ID, data, 'machine-specific')
}

/** Collection location accepted by the tab-session seeder, with its status mode written as the stored string. */
type SeededCollectionView = Omit<CollectionViewState, 'selectedMode'> & { selectedMode: `${PromptStatusFolderId}` }

/** Splits a seeded collection location into the portable and machine-local halves stored by a tab session. */
export const splitSeededView = (view: SeededCollectionView) => {
  /** Pixel geometry and editor state belong to the machine-local half. */
  const { scrollTopByMode, treeScrollTopByMode, editorViewStates, singlePromptEditorViewStates, accordionSections, ...choices } = view
  return {
    user: { ...choices, accordionSections: accordionSections.map(({ id, isExpanded }) => ({ id, isExpanded })) },
    machine: { scrollTopByMode, treeScrollTopByMode, editorViewStates, singlePromptEditorViewStates,
      heights: Object.fromEntries(accordionSections.map((section) => [section.id, section.configuredExpandedHeightPx])) }
  }
}

/** Seeds both storage scopes of a saved tab session before the library opens. */
export const seedTabSession = async (
  electronApp: ElectronApplication,
  libraryId: string,
  session: {
    /** Locations visited by this tab, including collections currently out of view. */
    collections: Record<string, Partial<SeededCollectionView>>
    /** Listed collection shown by the only open tab, which starts selected. */
    tabCollectionId?: string
    /** Fixed screen selected when no tab is open. */
    selectedTabId?: string
  },
  /** Optional extra window owning this saved session. */
  windowId = MAIN_WINDOW_ID
): Promise<void> => {
  /** Complete location of each listed collection. */
  const views = Object.entries(session.collections).map(([id, view]) =>
    [id, splitSeededView({ ...createCollectionViewState(id), ...view })] as const)
  /** Stable identity of the optional collection tab. */
  const tabId = createDeterministicId(`${libraryId}:${windowId}:tab-${session.tabCollectionId}`)
  await seedLibraryState(electronApp, libraryId, 'window-tabs', windowId, {
    selectedTabId: session.tabCollectionId ? tabId : session.selectedTabId ?? 'home', tabIds: session.tabCollectionId ? [tabId] : []
  })
  if (session.tabCollectionId) {
    /** A seeded collection starts with its saved status and viewport as its only visit. */
    const view = session.collections[session.tabCollectionId]
    /** Partial fixtures default to the Active group. */
    const mode = view.selectedMode ?? 'active'
    await seedLibraryState(electronApp, libraryId, 'tab-user', tabId, {
      collectionId: session.tabCollectionId, openPromptId: null, search: '',
      history: { index: 0, entries: [{ kind: 'collection', collectionId: session.tabCollectionId, mode }] },
      views: Object.fromEntries(views.map(([id, view]) => [id, view.user]))
    })
    await seedLibraryState(electronApp, libraryId, 'tab-machine', tabId, {
      history: [{ scrollTop: view.scrollTopByMode?.[mode] ?? 0 }],
      scrollTop: 0, views: Object.fromEntries(views.map(([id, view]) => [id, view.machine]))
    }, 'machine-specific')
  }
}

/** Reassembles shared and main-window records for existing UI assertions. */
export const readUserPersistence = async (electronApp: ElectronApplication): Promise<{
  lastLibraryPath: string | null; appSidebarWidthPx: number; hasShownWelcome: number
  settingsCollapsedSectionIds: string[]; settingsScrollTopPx: number
}> => {
  /** Local path shared across the profile. */
  const profile = await readLibraryState<{ lastLibraryPath: string | null }>(electronApp, null, 'application-machine', null)
  /** Main-window geometry and scroll position. */
  const machine = await readLibraryState<{ appSidebarWidthPx: number; settingsScrollTopPx?: number }>(
    electronApp, null, 'window-machine', MAIN_WINDOW_ID)
  /** Main-window settings section choices. */
  const layout = await readLibraryState<{ settingsCollapsedSectionIds?: string[] }>(electronApp, null, 'window-user', MAIN_WINDOW_ID)
  /** Portable Welcome state, exposed numerically for existing assertions. */
  const user = await readLibraryState<{ hasShownWelcome: boolean }>(electronApp, null, 'application-user', null)
  return {
    lastLibraryPath: profile?.lastLibraryPath ?? null,
    appSidebarWidthPx: machine?.appSidebarWidthPx ?? 275,
    hasShownWelcome: user?.hasShownWelcome ? 1 : 0,
    settingsCollapsedSectionIds: layout?.settingsCollapsedSectionIds ?? [],
    settingsScrollTopPx: machine?.settingsScrollTopPx ?? 0
  }
}

/** Reads the session's actual SQLite payloads without calling the production adapter. */
export const readTabSession = async (electronApp: ElectronApplication, libraryId: string, windowId = MAIN_WINDOW_ID) => {
  /** Fetch all records together so an autosave cannot split the observation. */
  const result = await runSqlQuery(electronApp, `SELECT state_type, entity_id, data_json FROM library_state
    WHERE library_id = ${toSqlText(libraryId)} AND state_type IN ('window-tabs','tab-user','tab-machine')`)
  if (!result.success) throw new Error(result.error)
  /** Actual persisted rows of one type indexed by their raw SQLite key. */
  const records = <T>(type: string): Record<string, T> => Object.fromEntries(result.rows!
    .filter((row) => row.state_type === type).map((row) => [String(row.entity_id), JSON.parse(String(row.data_json))]))
  /** Restrict the result to this window's ordered membership. */
  const session = records<{ tabIds: string[]; selectedTabId: string }>('window-tabs')[windowId]
  if (!session) return { user: null, machine: null }
  /** Portable and local tab rows share their tab identity. */
  const portable = records<TabUser>('tab-user')
  /** Pixel geometry keyed by tab identity. */
  const local = records<TabMachine>('tab-machine')
  return {
    user: { selectedTabId: session.selectedTabId, tabs: session.tabIds.map((id) => ({ id, ...portable[id] })) },
    machine: { tabs: Object.fromEntries(session.tabIds.map((id) => [id, local[id]])) }
  }
}

/** Reads a current or previously visited collection from the chosen tab. */
export const readCollectionView = async (electronApp: ElectronApplication, libraryId: string, collectionId?: string, tabIndex?: number) => {
  /** Actual persisted session in both storage scopes. */
  const { user, machine } = await readTabSession(electronApp, libraryId)
  /** Single-tab tests may read the saved tab while a fixed screen is selected. */
  const tab = tabIndex !== undefined ? user?.tabs[tabIndex]
    : user?.tabs.find((candidate) => candidate.id === user.selectedTabId) ?? user?.tabs[0]
  /** An explicit collection ID can address a retained view on New Tab. */
  const id = collectionId ?? tab?.collectionId
  if (!tab || !id) return
  /** Portable view choices belonging to the requested tab. */
  const view = tab.views[id]
  /** Machine-local geometry with the same owner. */
  const local = machine?.tabs[tab.id]?.views[id]
  return view ? { ...view, ...local, accordionSections: view.accordionSections.map((section) => ({
    ...section, configuredExpandedHeightPx: local?.heights[section.id] ?? 1
  })) } : undefined
}
