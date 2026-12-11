import type { SystemSettings } from '@shared/domain/settings/SystemSettings'
import type { WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import type { TabSessionUserState, TabSessionMachineState } from './TabSessionPersistence'

/** Whether a state type can follow the user to another machine. */
export enum StorageScope {
  MachineSpecific = 'machine-specific',
  UserSpecific = 'user-specific'
}

/** JSON payloads stored independently of their library and entity identity. */
export type LibraryStateData = {
  'application-user': {
    hasShownWelcome: boolean
    /** Shared sidebar expansion preference, independent of machine geometry. */
    appSidebarExpanded: boolean
    /** Portable application-wide mockup selection. */
    selectedMockupId?: string | null
  }
  'application-machine': {
    lastLibraryPath: string | null
    appSidebarWidthPx: number
    settingsCollapsedSectionIds: string[]
    settingsScrollTopPx: number
    singlePromptNoteFraction: number
    selectedTabId: string | null
  }
  window: WindowPersistence
  'system-settings': SystemSettings
  'tab-session-user': TabSessionUserState
  'tab-session-machine': TabSessionMachineState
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
  'tab-session-user': StorageScope.UserSpecific,
  'tab-session-machine': StorageScope.MachineSpecific,
  'library-last-opened': StorageScope.MachineSpecific,
  'project-order': StorageScope.UserSpecific,
  'collection-order': StorageScope.UserSpecific,
  'attached-note': StorageScope.UserSpecific
} satisfies Record<LibraryStateType, StorageScope>
