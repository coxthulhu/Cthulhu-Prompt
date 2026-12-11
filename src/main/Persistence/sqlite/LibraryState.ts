import type { SystemSettings } from '@shared/domain/settings/SystemSettings'
import type { WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { WindowUiState } from '@shared/domain/user-persistence/UserPersistence'
import type { TabUser, TabMachine, ViewUserState, ClosedMachine } from './TabSessionPersistence'

/** Whether a state type can follow the user to another machine. */
export enum StorageScope {
  MachineSpecific = 'machine-specific',
  UserSpecific = 'user-specific'
}

/** JSON payloads stored independently of their library and entity identity. */
export type LibraryStateData = {
  'application-user': { hasShownWelcome: boolean }
  'application-machine': { lastLibraryPath: string | null }
  'window-user': Pick<WindowUiState, 'appSidebarExpanded' | 'selectedMockupId' | 'settingsCollapsedSectionIds' | 'selectedTabId'>
  'window-machine': Pick<WindowUiState, 'appSidebarWidthPx' | 'settingsScrollTopPx' | 'singlePromptNoteFraction'>
  window: Omit<WindowPersistence, 'id'>
  'system-settings': SystemSettings
  'window-tabs': Pick<LibraryUiState, 'selectedTabId' | 'tabIds'>
  'tab-user': TabUser
  'tab-machine': TabMachine
  'closed-user': ViewUserState
  'closed-machine': ClosedMachine
  /** Most recent successful open of this library on the current machine. */
  'library-last-opened': { lastOpenedAt: number }
  /** User-owned project order, keyed by library. */
  'project-order': { ids: string[] }
  /** Combined task and workflow order, keyed by project. */
  'collection-order': { entries: CollectionEntryRef[] }
  /** Portable visibility belonging only to an attached note. */
  'attached-note': { visible: boolean }
}

/** Known persisted state types; each has exactly one storage classification. */
export type LibraryStateType = keyof LibraryStateData

/** Classification belongs to the state type, never to an individual caller. */
export const LIBRARY_STATE_SCOPES = {
  'application-user': StorageScope.UserSpecific,
  'application-machine': StorageScope.MachineSpecific,
  window: StorageScope.MachineSpecific,
  'system-settings': StorageScope.UserSpecific,
  'window-user': StorageScope.UserSpecific,
  'window-machine': StorageScope.MachineSpecific,
  'window-tabs': StorageScope.UserSpecific,
  'tab-user': StorageScope.UserSpecific,
  'tab-machine': StorageScope.MachineSpecific,
  'closed-user': StorageScope.UserSpecific,
  'closed-machine': StorageScope.MachineSpecific,
  'library-last-opened': StorageScope.MachineSpecific,
  'project-order': StorageScope.UserSpecific,
  'collection-order': StorageScope.UserSpecific,
  'attached-note': StorageScope.UserSpecific
} satisfies Record<LibraryStateType, StorageScope>
