import { createWindowUiState, type UserPersistence, type WindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import { LibraryStateDataAccess } from './LibraryStateDataAccess'

/** Separates application preferences from each window's layout inside domain transactions. */
export class UserPersistenceDataAccess {
  /** Shared preferences are hydrated once at startup. */
  static readUserPersistence(): UserPersistence {
    return {
      lastLibraryPath: LibraryStateDataAccess.read(null, 'application-machine', null)?.lastLibraryPath ?? null,
      hasShownWelcome: LibraryStateDataAccess.read(null, 'application-user', null)?.hasShownWelcome ?? false
    }
  }

  /** Writes the two application scopes in the surrounding SQLite transaction. */
  static updateUserPersistence({ hasShownWelcome, lastLibraryPath }: UserPersistence): void {
    LibraryStateDataAccess.write(null, 'application-user', null, { hasShownWelcome })
    LibraryStateDataAccess.write(null, 'application-machine', null, { lastLibraryPath })
  }

  /** Supplies the default layout for a newly created window. */
  static readWindowUiState(id: string): WindowUiState {
    /** Keep retired preferences out of the complete layout sent back over IPC. */
    const defaults = createWindowUiState(id)
    /** Current navigation choices, including an explicitly cleared selection. */
    const { appSidebarExpanded, selectedTabId, selectedMockupId } = {
      ...defaults,
      ...LibraryStateDataAccess.read(null, 'window-user', id)
    }
    return {
      ...defaults, appSidebarExpanded, selectedTabId, selectedMockupId,
      ...LibraryStateDataAccess.read(null, 'window-machine', id)
    }
  }

  /** Keeps navigation and expansion separate from pixel geometry. */
  static writeWindowUiState(state: WindowUiState): void {
    /** Each row uses the same stable window ID. */
    const { id, appSidebarWidthPx, settingsScrollTopPx, singlePromptNoteFraction, ...choices } = state
    LibraryStateDataAccess.write(null, 'window-user', id, choices)
    LibraryStateDataAccess.write(null, 'window-machine', id, { appSidebarWidthPx, settingsScrollTopPx, singlePromptNoteFraction })
  }
}
