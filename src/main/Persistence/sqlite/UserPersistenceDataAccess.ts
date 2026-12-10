import {
  DEFAULT_USER_PERSISTENCE,
  parseUserPersistence,
  type UserPersistence
} from '@shared/domain/user-persistence/UserPersistence'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'
import type { LegacyWorkTabs, LibraryStateData } from './LibraryState'

/** Captures old blank tabs with their original owner before application navigation can change. */
export const readLegacyWorkTabs = (
  machine: LibraryStateData['application-machine'] | null
): LegacyWorkTabs | undefined => machine?.legacyWorkTabs ?? (machine?.lastLibraryPath && machine.workTabs
  ? { libraryPath: machine.lastLibraryPath, tabs: machine.workTabs, selectedTabId: machine.selectedTabId }
  : undefined)

/** Adapts independently stored user and machine state to the application's existing records. */
export class UserPersistenceDataAccess {
  /** Reassembles renderer persistence with independent defaults for each storage scope. */
  static readUserPersistence(): UserPersistence {
    return parseUserPersistence({
      ...DEFAULT_USER_PERSISTENCE,
      ...LibraryStateDataAccess.read(null, 'application-machine', null),
      ...LibraryStateDataAccess.read(null, 'application-user', null)
    })!
  }

  /** Atomically splits renderer preferences into their user and machine state types. */
  static updateUserPersistence(userPersistence: UserPersistence): UserPersistence {
    /** Pixel sizes retain the existing integer normalization. */
    const next = {
      ...userPersistence,
      appSidebarWidthPx: Math.round(userPersistence.appSidebarWidthPx),
      settingsScrollTopPx: Math.round(userPersistence.settingsScrollTopPx)
    }
    SqliteDataAccess.runTransaction(() => {
      /** Unconverted tabs survive unrelated preference changes, including a return to Home after a failed import. */
      const legacyWorkTabs = readLegacyWorkTabs(LibraryStateDataAccess.read(null, 'application-machine', null))
      LibraryStateDataAccess.write(null, 'application-user', null, {
        hasShownWelcome: next.hasShownWelcome,
        appSidebarExpanded: next.appSidebarExpanded,
        selectedMockupId: next.selectedMockupId
      })
      LibraryStateDataAccess.write(null, 'application-machine', null, {
        ...(legacyWorkTabs && { legacyWorkTabs }),
        lastLibraryPath: next.lastLibraryPath,
        appSidebarWidthPx: next.appSidebarWidthPx,
        settingsCollapsedSectionIds: next.settingsCollapsedSectionIds,
        settingsScrollTopPx: next.settingsScrollTopPx,
        singlePromptNoteFraction: next.singlePromptNoteFraction,
        selectedTabId: next.selectedTabId
      })
    })
    return next
  }
}
