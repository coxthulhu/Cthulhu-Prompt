import type { DomainChange, DomainEntityType, DomainPlanner } from '../DomainChanges'

/** Machine-local bounds and display mode restored by the native window. */
export type WindowPersistence = {
  id: string
  /** Older layouts identify the display only by the normal window rectangle. */
  displayId?: number
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  isMaximized: boolean | null
  isFullScreen: boolean | null
}

/** Reserved compact GUID keeps the main window stable between launches. */
export const MAIN_WINDOW_ID = '00000000000000000000000000000000'

/** Saves all departing windows' geometry in one transaction. */
export const planSaveWindowStates: DomainPlanner<WindowPersistence[], 'windowState'> = (state, windows) =>
  windows.map((bounds) => state.get('windowState', bounds.id)
    ? { type: 'update', entityType: 'windowState', id: bounds.id, recipe: (draft) => { Object.assign(draft, bounds) } }
    : { type: 'insert', entityType: 'windowState', id: bounds.id, data: bounds })

/** An individually closed window releases its layout and every tab it owns. */
export const planForgetWindow: DomainPlanner<string, DomainEntityType> = (state, id) => {
  /** The renderer has flushed its final tab views before this command runs. */
  const session = state.get('libraryUiState', id)!
  /** Remove the private records together with the membership that owns them. */
  const changes: DomainChange<DomainEntityType>[] = [
    { type: 'delete', entityType: 'libraryUiState', id },
    { type: 'delete', entityType: 'windowUiState', id }
  ]
  if (state.get('windowState', id)) changes.push({ type: 'delete', entityType: 'windowState', id })
  for (const tabId of session.tabIds) {
    changes.push({ type: 'delete', entityType: 'libraryTab', id: tabId })
  }
  return changes
}
