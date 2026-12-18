import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { compactGuid } from '@shared/utilities/compactGuid'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createWindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import { tabScreen } from '@shared/domain/ui-state/TabHistory'
import { writeLibraryState } from './LibraryStateDataAccess'
import { joinTabViews, splitHistory, type TabUser, type TabMachine } from './TabSessionPersistence'

/** Versions 1 and 2 recorded only the collection currently displayed in a tab. */
type LegacyTab = Omit<TabUser, 'views' | 'history'> & { view: TabUser['views'][string] }

/** Full-screen editor state previously sat beside the current collection's geometry. */
type LegacyTabMachine = {
  scrollTop: number
  view: Omit<TabMachine['views'][string], 'singlePromptEditorViewStates'>
  singlePromptEditorViewStates: Record<string, string>
}

/** Version 1 stored all portable tab choices in one row per library. */
type LegacySession = {
  tabs: (LegacyTab & { id: string })[]
  selectedTabId: string
}

/** Version 1 keyed local positions by the original tab identity. */
type LegacyGeometry = {
  tabs: Record<string, LegacyTabMachine>
}

/** Version 3 retained collection views but only the current screen is a known visit. */
const migrateTabHistory = (
  db: Database.Database, libraryId: string, id: string, tab: Omit<TabUser, 'history'>, local?: Omit<TabMachine, 'history'>
): void => {
  /** Seed the same starting destination as a tab opened directly on this screen. */
  const screen = tabScreen({ ...tab, views: joinTabViews(tab.views, local?.views) })
  /** Keep an absent machine record absent. */
  const history = splitHistory({ entries: [screen], index: 0 })
  writeLibraryState(db, libraryId, 'tab-user', id, { ...tab, history: history.user })
  if (local) writeLibraryState(db, libraryId, 'tab-machine', id, { ...local, history: history.machine })
}

/** Retain the tab's own view, excluding shared locations and the old access counter. */
const migrateTab = (
  db: Database.Database, libraryId: string, id: string, tab: LegacyTab, local?: LegacyTabMachine
): void => {
  /** A New Tab screen has no prior collection that can be attributed to it. */
  const { collectionId, openPromptId, search, view } = tab
  migrateTabHistory(db, libraryId, id, {
    collectionId, openPromptId, search, views: collectionId ? { [collectionId]: view } : {}
  }, local && {
    scrollTop: local.scrollTop,
    views: collectionId ? { [collectionId]: { ...local.view, singlePromptEditorViewStates: local.singlePromptEditorViewStates } } : {}
  })
}

/** Upgrades independent tab records across all windows and libraries. */
export const migrateTabs = (db: Database.Database, version: 2 | 3): void => {
  /** Version 2 also needs its single collection view converted. */
  const migrate = version === 2 ? migrateTab : migrateTabHistory
  /** Read both scopes before rewriting any tab. */
  const tabs = db.prepare(`SELECT u.library_id, u.entity_id, u.data_json AS tab, m.data_json AS local
    FROM library_state u LEFT JOIN library_state m ON m.library_id = u.library_id
      AND m.entity_id = u.entity_id AND m.state_type = 'tab-machine'
    WHERE u.state_type = 'tab-user'`).all() as
    Array<{ library_id: string; entity_id: string; tab: string; local: string | null }>
  for (const { library_id, entity_id, tab, local } of tabs) {
    migrate(db, library_id, entity_id, JSON.parse(tab), local ? JSON.parse(local) : undefined)
  }
  if (version === 2) db.exec("DELETE FROM library_state WHERE state_type IN ('closed-user', 'closed-machine')")
}

/** Upgrades version 1 library sessions directly to the current window and tab records. */
export const migrateWindowSessions = (db: Database.Database): void => {
  /** Each old record used a null entity key. */
  const read = db.prepare('SELECT data_json FROM library_state WHERE library_id IS ? AND state_type = ? AND entity_id IS NULL').pluck()
  /** Application fields may be absent for profiles that have never changed a preference. */
  const preferences = {
    ...createWindowUiState(MAIN_WINDOW_ID),
    ...JSON.parse(String(read.get(null, 'application-user') ?? '{}')),
    ...JSON.parse(String(read.get(null, 'application-machine') ?? '{}'))
  }
  /** Preserve both portable and machine-specific choices under the main window. */
  const { appSidebarExpanded, settingsCollapsedSectionIds, selectedTabId, selectedMockupId,
    appSidebarWidthPx, settingsScrollTopPx, singlePromptNoteFraction } = preferences
  writeLibraryState(db, null, 'window-user', MAIN_WINDOW_ID, {
    appSidebarExpanded, settingsCollapsedSectionIds, selectedTabId, selectedMockupId
  })
  writeLibraryState(db, null, 'window-machine', MAIN_WINDOW_ID, {
    appSidebarWidthPx, settingsScrollTopPx, singlePromptNoteFraction
  })
  writeLibraryState(db, null, 'application-user', null, { hasShownWelcome: preferences.hasShownWelcome ?? false })
  writeLibraryState(db, null, 'application-machine', null, { lastLibraryPath: preferences.lastLibraryPath ?? null })
  db.prepare("UPDATE library_state SET entity_id = ? WHERE state_type = 'window' AND entity_id IS NULL").run(MAIN_WINDOW_ID)

  /** Snapshot every library's old rows before changing the table. */
  const rows = db.prepare("SELECT library_id, data_json FROM library_state WHERE state_type = 'tab-session-user'").all() as
    Array<{ library_id: string; data_json: string }>
  for (const { library_id: libraryId, data_json: json } of rows) {
    /** Existing order includes intentionally empty sessions. */
    const session: LegacySession = JSON.parse(json)
    /** A portable session may have no matching machine geometry. */
    const local: LegacyGeometry | null = JSON.parse(String(read.get(libraryId, 'tab-session-machine') ?? 'null'))
    /** Fixed screens retain their names, while legacy initial tabs receive GUIDs. */
    let selected = session.selectedTabId
    /** Re-key both halves of each tab together. */
    const tabIds = session.tabs.map(({ id, ...tab }) => {
      /** Existing compact GUIDs stay stable through the upgrade. */
      const tabId = /^[a-f0-9]{32}$/.test(id) ? id : compactGuid(randomUUID())
      if (id === selected) selected = tabId
      migrateTab(db, libraryId, tabId, tab, local?.tabs[id])
      return tabId
    })
    writeLibraryState(db, libraryId, 'window-tabs', MAIN_WINDOW_ID, { tabIds, selectedTabId: selected })
  }
  db.exec("DELETE FROM library_state WHERE state_type IN ('tab-session-user', 'tab-session-machine')")
}
