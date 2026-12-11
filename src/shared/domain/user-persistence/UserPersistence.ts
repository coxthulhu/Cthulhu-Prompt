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

/** Application preferences shared by every window. */
export type UserPersistence = {
  lastLibraryPath: string | null
  hasShownWelcome: boolean
}

/** Window layout and fixed screens survive library switches. */
export type WindowUiState = {
  id: string
  appSidebarWidthPx: number
  appSidebarExpanded: boolean
  settingsCollapsedSectionIds: string[]
  settingsScrollTopPx: number
  singlePromptNoteFraction: number
  selectedTabId: string | null
  selectedMockupId: string | null
}

/** Initial layout for a window with no saved preferences. */
export const createWindowUiState = (id: string): WindowUiState => ({
  id,
  appSidebarWidthPx: 275,
  appSidebarExpanded: true,
  settingsCollapsedSectionIds: [],
  settingsScrollTopPx: 0,
  singlePromptNoteFraction: 0.3,
  selectedTabId: 'home',
  selectedMockupId: null
})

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
