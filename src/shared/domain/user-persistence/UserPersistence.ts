import type { AuthoritativeSnapshotQueryResult } from '@shared/ipc/AuthoritativeSnapshot'

/** Screens a work tab can show; each one selects the tab's icon. */
export const WORK_TAB_SCREENS = ['new-tab', 'prompt-collection', 'workflow-collection', 'routine-collection'] as const

/** Screen currently shown by a work tab. */
export type WorkTabScreen = (typeof WORK_TAB_SCREENS)[number]

/** One open tab in the title bar's tab strip. */
export type WorkTab = {
  id: string
  title: string
  screen: WorkTabScreen
}

export type UserPersistence = {
  lastLibraryPath: string | null
  appSidebarWidthPx: number
  /** Application-wide sidebar expansion preference for this user. */
  appSidebarExpanded: boolean
  /** Whether Welcome has been displayed for this user. */
  hasShownWelcome: boolean
  /** Settings sidebar sections collapsed on this machine; all others are expanded. */
  settingsCollapsedSectionIds: string[]
  /** Last scroll offset of the settings screen on this machine. */
  settingsScrollTopPx: number
  /** Share of the single-prompt editor area given to a visible attached note on this machine. */
  singlePromptNoteFraction: number
  /** Last selected fixed screen when no library is open. */
  selectedTabId: string | null
  /** Last selected mockup, shared across libraries. */
  selectedMockupId: string | null
}

export const DEFAULT_USER_PERSISTENCE: UserPersistence = {
  lastLibraryPath: null,
  appSidebarWidthPx: 275,
  appSidebarExpanded: true,
  hasShownWelcome: false,
  settingsCollapsedSectionIds: [],
  settingsScrollTopPx: 0,
  singlePromptNoteFraction: 0.3,
  selectedTabId: 'home',
  selectedMockupId: null
}

export const USER_PERSISTENCE_ID = 'user-persistence'

/** Persisted collapse and configured sizing state for one accordion section. */
export type LibraryAccordionSectionViewEntry = {
  id: string
  isExpanded: boolean
  configuredExpandedHeightPx: number
}

export const LOAD_USER_PERSISTENCE_CHANNEL = 'load-user-persistence'
export const UPDATE_USER_PERSISTENCE_CHANNEL = 'update-user-persistence'

/** Startup query result containing authoritative snapshots for user persistence. */
export type LoadUserPersistenceResult = AuthoritativeSnapshotQueryResult


const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const parseUserPersistence = (value: unknown): UserPersistence | null => {
  if (!isRecord(value)) {
    return null
  }

  const lastLibraryPath = value.lastLibraryPath
  if (lastLibraryPath !== null && typeof lastLibraryPath !== 'string') {
    return null
  }

  const appSidebarWidthPx =
    typeof value.appSidebarWidthPx === 'number'
      ? Math.round(value.appSidebarWidthPx)
      : DEFAULT_USER_PERSISTENCE.appSidebarWidthPx

  return {
    lastLibraryPath,
    appSidebarWidthPx,
    appSidebarExpanded:
      typeof value.appSidebarExpanded === 'boolean'
        ? value.appSidebarExpanded
        : DEFAULT_USER_PERSISTENCE.appSidebarExpanded,
    hasShownWelcome: value.hasShownWelcome === true,
    settingsCollapsedSectionIds: Array.isArray(value.settingsCollapsedSectionIds)
      ? value.settingsCollapsedSectionIds.filter((id): id is string => typeof id === 'string')
      : DEFAULT_USER_PERSISTENCE.settingsCollapsedSectionIds,
    settingsScrollTopPx:
      typeof value.settingsScrollTopPx === 'number'
        ? Math.round(value.settingsScrollTopPx)
        : DEFAULT_USER_PERSISTENCE.settingsScrollTopPx,
    singlePromptNoteFraction:
      typeof value.singlePromptNoteFraction === 'number'
        ? value.singlePromptNoteFraction
        : DEFAULT_USER_PERSISTENCE.singlePromptNoteFraction,
    selectedMockupId: typeof value.selectedMockupId === 'string' ? value.selectedMockupId : null,
    selectedTabId:
      typeof value.selectedTabId === 'string'
        ? value.selectedTabId
        : DEFAULT_USER_PERSISTENCE.selectedTabId
  }
}

/** Parses one persisted accordion section entry. */
const parseLibraryAccordionSectionViewEntry = (
  value: unknown
): LibraryAccordionSectionViewEntry | null => {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.isExpanded !== 'boolean' ||
    typeof value.configuredExpandedHeightPx !== 'number'
  ) {
    return null
  }

  return {
    id: value.id,
    isExpanded: value.isExpanded,
    configuredExpandedHeightPx: value.configuredExpandedHeightPx
  }
}

/** Parses one persisted accordion section array. */
export const parseLibraryAccordionSections = (
  value: unknown
): LibraryAccordionSectionViewEntry[] | null => {
  if (!Array.isArray(value)) {
    return null
  }

  /** Validated section entries retained in their configured order. */
  const sections: LibraryAccordionSectionViewEntry[] = []
  for (const section of value) {
    /** Validated collapse and sizing state for the current section. */
    const parsedSection = parseLibraryAccordionSectionViewEntry(section)
    if (!parsedSection) return null
    sections.push(parsedSection)
  }

  return sections
}
