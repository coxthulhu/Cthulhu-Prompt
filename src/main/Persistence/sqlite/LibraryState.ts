import type { SystemSettings } from '@shared/domain/settings/SystemSettings'
import type { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import type { WindowPersistence } from '@shared/domain/user-persistence/WindowPersistence'
import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import type { LibraryScreenSelection } from '@shared/domain/user-persistence/UserPersistence'
import type { TabSessionUserState, TabSessionMachineState } from './TabSessionPersistence'

/** Legacy collection records retained only as a migration source. */
type LegacyCollectionUiState = {
  libraryId: string
  contentOwnerId: string
  selectedEntryId: string
  treeIsExpanded: boolean
  contentSectionIsExpanded: boolean
  /** Last reachable viewport offset for each visited status mode of a collection. */
  scrollTopByMode: Partial<Record<PromptStatusFolderId, number>>
  /** Last selected status mode for this collection. */
  selectedMode: PromptStatusFolderId
  /** Toggleable sidebar sections shown for this collection. */
  shownFinalStatusGroups: Partial<Record<PromptStatusFolderId, boolean>>
}

/** Blank tabs originally belonged to the last open library and used the application's selection. */
export type LegacyWorkTabs = { libraryPath: string; tabs: Array<{ id: string }>; selectedTabId: string | null }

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
    /** Original representation in profiles awaiting tab import. */
    workTabs?: Array<{ id: string }>
    /** Preserves ownership and selection across preference edits before the owning library opens. */
    legacyWorkTabs?: LegacyWorkTabs
    lastLibraryPath: string | null
    appSidebarWidthPx: number
    settingsCollapsedSectionIds: string[]
    settingsScrollTopPx: number
    singlePromptNoteFraction: number
    selectedTabId: string | null
  }
  window: WindowPersistence
  'system-settings': SystemSettings
  /** Legacy import source, removed after tab-session conversion commits. */
  'library-navigation': LibraryScreenSelection & { lastCollectionIdByProject: Record<string, string | null> }
  'tab-session-user': TabSessionUserState
  'tab-session-machine': TabSessionMachineState
  /** Most recent successful open of this library on the current machine. */
  'library-last-opened': { lastOpenedAt: number }
  /** User-owned project order, keyed by library. */
  'project-order': { ids: string[] }
  /** Combined task and ruleset order, keyed by project. */
  'collection-order': { entries: CollectionEntryRef[] }
  /** Legacy favorites records removed when their library is loaded. */
  'collection-favorites': { ids: string[] }
  'collection-user': Omit<LegacyCollectionUiState, 'libraryId' | 'contentOwnerId' | 'scrollTopByMode'>
  'collection-machine': Pick<LegacyCollectionUiState, 'scrollTopByMode'>
  'accordion-user': { sections: Array<{ id: string; isExpanded: boolean }> }
  'accordion-machine': { heights: Record<string, number> }
  /** Portable visibility belonging only to an attached note. */
  'attached-note': { visible: boolean }
  'markdown-editor': { editorViewStateJson: string }
}

/** Known persisted state types; each has exactly one storage classification. */
export type LibraryStateType = keyof LibraryStateData

/** Classification belongs to the state type, never to an individual caller. */
export const LIBRARY_STATE_SCOPES = {
  'application-user': StorageScope.UserSpecific,
  'application-machine': StorageScope.MachineSpecific,
  window: StorageScope.MachineSpecific,
  'system-settings': StorageScope.UserSpecific,
  'library-navigation': StorageScope.UserSpecific,
  'tab-session-user': StorageScope.UserSpecific,
  'tab-session-machine': StorageScope.MachineSpecific,
  'library-last-opened': StorageScope.MachineSpecific,
  'project-order': StorageScope.UserSpecific,
  'collection-order': StorageScope.UserSpecific,
  'collection-favorites': StorageScope.UserSpecific,
  'collection-user': StorageScope.UserSpecific,
  'collection-machine': StorageScope.MachineSpecific,
  'accordion-user': StorageScope.UserSpecific,
  'accordion-machine': StorageScope.MachineSpecific,
  'attached-note': StorageScope.UserSpecific,
  'markdown-editor': StorageScope.MachineSpecific
} satisfies Record<LibraryStateType, StorageScope>
