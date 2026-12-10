import type { DomainPlanner } from '../DomainChanges'

/** Machine-local bounds and display mode restored by the native window. */
export type WindowPersistence = {
  x: number | null
  y: number | null
  width: number | null
  height: number | null
  isMaximized: boolean | null
  isFullScreen: boolean | null
}

/** One native window is restored per profile. */
export const WINDOW_STATE_ID = 'window'

/** Saves the native window independently of renderer-owned preferences. */
export const planSaveWindowState: DomainPlanner<WindowPersistence, 'windowState'> = (state, bounds) =>
  state.get('windowState', WINDOW_STATE_ID)
    ? [{ type: 'update', entityType: 'windowState', id: WINDOW_STATE_ID, recipe: (draft) => { Object.assign(draft, bounds) } }]
    : [{ type: 'insert', entityType: 'windowState', id: WINDOW_STATE_ID, data: bounds }]
