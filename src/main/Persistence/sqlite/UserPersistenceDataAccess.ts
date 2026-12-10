import {
  DEFAULT_USER_PERSISTENCE,
  parseUserPersistence,
  type UserPersistence
} from '@shared/domain/user-persistence/UserPersistence'
import { SqliteDataAccess } from './SqliteDataAccess'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'

/** Main-process window geometry and display-mode persistence. */
export type WindowPersistence = {
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  isMaximized: boolean | null
  isFullScreen: boolean | null
}

/** Default window persistence used before SQLite contains saved bounds. */
const DEFAULT_WINDOW_PERSISTENCE: WindowPersistence = {
  x: null,
  y: null,
  width: null,
  height: null,
  isMaximized: null,
  isFullScreen: null
}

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
      LibraryStateDataAccess.write(null, 'application-user', null, {
        hasShownWelcome: next.hasShownWelcome,
        appSidebarExpanded: next.appSidebarExpanded,
        selectedMockupId: next.selectedMockupId
      })
      LibraryStateDataAccess.write(null, 'application-machine', null, {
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

  /** Reads the saved geometry and display modes for this machine. */
  static readWindowPersistence(): WindowPersistence {
    return LibraryStateDataAccess.read(null, 'window', null) ?? DEFAULT_WINDOW_PERSISTENCE
  }

  /** Saves integer geometry together with its associated display modes. */
  static updateWindowPersistence(windowPersistence: WindowPersistence): void {
    LibraryStateDataAccess.write(null, 'window', null, {
      ...windowPersistence,
      x: windowPersistence.x === null ? null : Math.round(windowPersistence.x),
      y: windowPersistence.y === null ? null : Math.round(windowPersistence.y),
      width: windowPersistence.width === null ? null : Math.round(windowPersistence.width),
      height: windowPersistence.height === null ? null : Math.round(windowPersistence.height)
    })
  }
}
