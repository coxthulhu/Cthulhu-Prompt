import type { DomainChange, DomainPlanner } from '@shared/domain/DomainChanges'
import type { LibraryUiState } from './UiState'
import { isLibraryTab, isClosedCollection, type LibraryTab, type ClosedCollection } from './TabSession'

/** Membership changes and the affected tabs and reopening locations commit together. */
export type SaveSession = LibraryUiState & {
  tabs: LibraryTab[]
  closed: ClosedCollection[]
  removed: string[]
}

/** Accepts only records belonging to this library and the supplied window membership. */
export const parseSaveSession = (value: unknown): SaveSession | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  /** Untrusted fields checked before planning. */
  const row = value as SaveSession
  return Object.keys(row).length === 7 && typeof row.libraryId === 'string' && typeof row.windowId === 'string' &&
    typeof row.selectedTabId === 'string' && Array.isArray(row.tabIds) && row.tabIds.every((id) => typeof id === 'string') &&
    new Set(row.tabIds).size === row.tabIds.length &&
    Array.isArray(row.tabs) && row.tabs.every((tab) => isLibraryTab(tab) && tab.libraryId === row.libraryId && row.tabIds.includes(tab.id)) &&
    Array.isArray(row.closed) && row.closed.every((entry) => isClosedCollection(entry) && entry.libraryId === row.libraryId) &&
    Array.isArray(row.removed) && row.removed.every((id) => typeof id === 'string') ? row : null
}

/** A scroll or editor change touches only its own tab. */
export const planSetTab: DomainPlanner<LibraryTab> = (state, tab) => {
  if (state.get('libraryTab', tab.id)?.libraryId !== tab.libraryId) throw new Error('Unknown tab')
  return [{ type: 'update', entityType: 'libraryTab', id: tab.id, recipe: (draft) => { Object.assign(draft, tab) } }]
}

/** Saves only changed records and deletes only tabs this window has released. */
export const planSaveSession: DomainPlanner<SaveSession> = (state, command) => {
  /** The window owns an ordered list of IDs in the current library. */
  const { tabs, closed, removed, ...session } = command
  /** The prior membership prevents another window's tabs from being claimed. */
  const previous = state.get('libraryUiState', session.windowId)
  if (previous?.libraryId !== session.libraryId) throw new Error('Unknown window session')
  /** All changes use the same SQLite transaction. */
  const changes: DomainChange[] = [
    { type: 'update', entityType: 'libraryUiState', id: session.windowId, recipe: (draft) => { Object.assign(draft, session) } }
  ]
  for (const id of previous.tabIds) {
    if (!session.tabIds.includes(id)) changes.push({ type: 'delete', entityType: 'libraryTab', id })
  }
  for (const id of session.tabIds) {
    /** Unchanged retained tabs need no payload. */
    const tab = tabs.find((candidate) => candidate.id === id)
    if (!previous.tabIds.includes(id)) {
      if (!tab || state.get('libraryTab', id)) throw new Error('Invalid new tab')
      changes.push({ type: 'insert', entityType: 'libraryTab', id, data: tab })
    } else if (tab) {
      changes.push({ type: 'update', entityType: 'libraryTab', id, recipe: (draft) => { Object.assign(draft, tab) } })
    }
  }
  for (const entry of closed) {
    if (!state.get('promptCollection', entry.id)) throw new Error('Unknown collection')
    changes.push(state.get('closedCollection', entry.id)
      ? { type: 'update', entityType: 'closedCollection', id: entry.id, recipe: (draft) => { Object.assign(draft, entry) } }
      : { type: 'insert', entityType: 'closedCollection', id: entry.id, data: entry })
  }
  for (const id of removed) changes.push({ type: 'delete', entityType: 'closedCollection', id })
  return changes
}
