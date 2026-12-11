import type { DomainPlanner, DomainTarget } from '@shared/domain/DomainChanges'
import {
  USER_PERSISTENCE_ID,
  type WindowUiState,
  type UserPersistence
} from '@shared/domain/user-persistence/UserPersistence'

/** Strict runtime parser for complete user-persistence replacement commands. */
export const parseSetUserPersistenceDomainCommand = (
  value: unknown
): UserPersistence | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  /** Raw command fields validated without allowing additional properties. */
  const record = value as Record<string, unknown>
  return Object.keys(record).length === 2 &&
    (record.lastLibraryPath === null || typeof record.lastLibraryPath === 'string') &&
    typeof record.hasShownWelcome === 'boolean' ? record as UserPersistence : null
}

/** Accepts only one complete window layout from the renderer. */
export const parseWindowUiState = (value: unknown): WindowUiState | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  /** Layout fields supplied over IPC. */
  const record = value as Record<string, unknown>
  return Object.keys(record).length === 8 && typeof record.id === 'string' &&
    typeof record.appSidebarWidthPx === 'number' && typeof record.appSidebarExpanded === 'boolean' &&
    Array.isArray(record.settingsCollapsedSectionIds) && record.settingsCollapsedSectionIds.every((id) => typeof id === 'string') &&
    typeof record.settingsScrollTopPx === 'number' && typeof record.singlePromptNoteFraction === 'number' &&
    (record.selectedMockupId === null || typeof record.selectedMockupId === 'string') &&
    (record.selectedTabId === null || typeof record.selectedTabId === 'string')
    ? record as WindowUiState : null
}

/** Replaces only the requesting window's startup-loaded layout. */
export const planSetWindowUiState: DomainPlanner<WindowUiState> = (_state, command) => [
  { type: 'update', entityType: 'windowUiState', id: command.id, recipe: (draft) => { Object.assign(draft, command) } }
]

/** Plans one complete update of the required user-persistence singleton. */
export const planSetUserPersistenceDomainMutation: DomainPlanner<UserPersistence> = (
  state,
  command
) => {
  /** Required singleton selected from the shared authoritative graph. */
  const userPersistence = state.get('userPersistence', USER_PERSISTENCE_ID)
  /** Stable singleton target returned when startup hydration is missing. */
  const targets: DomainTarget[] = [
    { entityType: 'userPersistence', id: USER_PERSISTENCE_ID }
  ]
  if (!userPersistence) {
    return { status: 'conflict', reason: 'User persistence not loaded', targets }
  }
  return [
    {
      type: 'update',
      entityType: 'userPersistence',
      id: USER_PERSISTENCE_ID,
      recipe: (draft) => {
        Object.assign(draft, command)
      }
    }
  ]
}
