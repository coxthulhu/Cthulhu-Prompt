import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { compactGuid } from '@shared/utilities/compactGuid'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { createWindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import { writeLibraryState } from './LibraryStateDataAccess'
import type { TabUser, TabMachine, ViewUserState, ClosedMachine } from './TabSessionPersistence'

/** Version 1 stored all portable tab choices in one row per library. */
type LegacySession = {
  tabs: (TabUser & { id: string })[]
  selectedTabId: string
  lastClosedCollections: Record<string, ViewUserState>
}

/** Version 1 keyed local positions by the original tab or collection identity. */
type LegacyGeometry = {
  tabs: Record<string, TabMachine>
  lastClosedCollections: Record<string, Omit<ClosedMachine, 'singlePromptEditorViewStates'>>
}

/** Runs within the schema transaction, including for libraries that are currently closed. */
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
      writeLibraryState(db, libraryId, 'tab-user', tabId, tab)
      if (local?.tabs[id]) writeLibraryState(db, libraryId, 'tab-machine', tabId, local.tabs[id])
      return tabId
    })
    writeLibraryState(db, libraryId, 'window-tabs', MAIN_WINDOW_ID, { tabIds, selectedTabId: selected })
    for (const [id, view] of Object.entries(session.lastClosedCollections)) {
      writeLibraryState(db, libraryId, 'closed-user', id, view)
      if (local?.lastClosedCollections[id]) writeLibraryState(db, libraryId, 'closed-machine', id,
        { ...local.lastClosedCollections[id], singlePromptEditorViewStates: {} })
    }
  }
  db.exec("DELETE FROM library_state WHERE state_type IN ('tab-session-user', 'tab-session-machine')")
}
