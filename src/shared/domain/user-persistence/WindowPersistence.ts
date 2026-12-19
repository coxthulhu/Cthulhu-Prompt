import type { DomainChange, DomainEntityType, DomainPlanner, DomainState } from '../DomainChanges'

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

/** Closing an extra window always forgets its layout, even when its last tab survives. */
const forgetWindowLayout = (state: DomainState<DomainEntityType>, id: string): DomainChange<DomainEntityType>[] => {
  /** Remove the private records together with the membership that owns them. */
  const changes: DomainChange<DomainEntityType>[] = [
    { type: 'delete', entityType: 'libraryUiState', id },
    { type: 'delete', entityType: 'windowUiState', id }
  ]
  if (state.get('windowState', id)) changes.push({ type: 'delete', entityType: 'windowState', id })
  return changes
}

/** An individually closed window releases its layout and every tab it owns. */
export const planForgetWindow: DomainPlanner<string, DomainEntityType> = (state, id) => {
  /** The renderer has flushed its final tab views before this command runs. */
  const session = state.get('libraryUiState', id)!
  /** A normal window close also discards the views of its remaining tabs. */
  const changes = forgetWindowLayout(state, id)
  for (const tabId of session.tabIds) {
    changes.push({ type: 'delete', entityType: 'libraryTab', id: tabId })
  }
  return changes
}

/** An insertion index targets an existing window. A torn tab starts a new session. */
type TransferTab = { sourceId: string; destinationId: string; tabId: string; index?: number }

/** Move membership atomically while retaining the original tab record and its revision. */
export const planTransferTab: DomainPlanner<TransferTab, DomainEntityType> = (
  state, { sourceId, destinationId, tabId, index }
) => {
  /** The source has flushed the selected tab's latest view before planning. */
  const source = state.get('libraryUiState', sourceId)
  /** A closing or switching destination cannot claim a tab. */
  const destination = state.get('libraryUiState', destinationId)
  if (!source || source.selectedTabId !== tabId || !source.tabIds.includes(tabId) ||
    (index !== undefined && (!destination || source.libraryId !== destination.libraryId || index > destination.tabIds.length))) {
    return { status: 'conflict', reason: 'Tab session changed during drag', targets: [] }
  }
  /** An empty extra window must disappear from the saved layout in this same commit. */
  const changes: DomainChange<DomainEntityType>[] = sourceId !== MAIN_WINDOW_ID && source.tabIds.length === 1
    ? forgetWindowLayout(state, sourceId)
    : [{
        type: 'update', entityType: 'libraryUiState', id: sourceId, recipe: (draft) => {
          /** The right neighbor moves into the vacated slot, with the left as fallback. */
          const slot = draft.tabIds.indexOf(tabId)
          draft.tabIds.splice(slot, 1)
          draft.selectedTabId = draft.tabIds[slot] ?? draft.tabIds[slot - 1] ?? 'home'
        }
      }]
  changes.push(index === undefined ? {
    type: 'insert', entityType: 'libraryUiState', id: destinationId,
    data: { libraryId: source.libraryId, windowId: destinationId, tabIds: [tabId], selectedTabId: tabId }
  } : {
    type: 'update', entityType: 'libraryUiState', id: destinationId, recipe: (draft) => {
      draft.tabIds.splice(index, 0, tabId)
      draft.selectedTabId = tabId
    }
  })
  return changes
}
