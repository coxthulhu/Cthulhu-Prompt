import type { DomainPlanner } from '../DomainChanges'

/** Machine-local bounds and display mode restored by the native window. */
export type WindowPersistence = {
  id: string
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  isMaximized: boolean | null
  isFullScreen: boolean | null
}

/** Reserved compact GUID keeps the main window stable between launches. */
export const MAIN_WINDOW_ID = '00000000000000000000000000000000'

/** Saves the native window independently of renderer-owned preferences. */
export const planSaveWindowState: DomainPlanner<WindowPersistence, 'windowState'> = (state, bounds) =>
  state.get('windowState', bounds.id)
    ? [{ type: 'update', entityType: 'windowState', id: bounds.id, recipe: (draft) => { Object.assign(draft, bounds) } }]
    : [{ type: 'insert', entityType: 'windowState', id: bounds.id, data: bounds }]
