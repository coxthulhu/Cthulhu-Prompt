import { SvelteMap } from 'svelte/reactivity'

import type { VirtualWindowRowTypeRegistry } from './virtualWindowTypes'
import { findNearestEligibleRow, rowTouchesViewport } from './virtualWindowRowUtils'
import type { VirtualRowState } from './virtualWindowRows'

type VirtualWindowHydrationStateOptions<TRow extends { kind: string }> = {
  getRowStates: () => VirtualRowState<TRow>[]
  getVisibleRows: () => VirtualRowState<TRow>[]
  getViewportRows: () => VirtualRowState<TRow>[]
  getRowRegistry: () => VirtualWindowRowTypeRegistry<TRow>
  getViewportHeight: () => number
  /** Fraction of the viewport height, from its top, where the midline row is sampled. */
  getMidlineRatio: () => number
  getResolvedScrollTopPx: () => number
  getResolvedScrollBottomPx: () => number
  getWidthResizeActive: () => boolean
  getScrollAnchorMode: () => 'top' | 'center'
  setScrollAnchorMode: (mode: 'top' | 'center') => void
  /** Target being mounted for an exact reveal without changing the viewport. */
  getPendingMeasurementRowId: () => string | null
}

export const createVirtualWindowHydrationState = <TRow extends { kind: string }>(
  options: VirtualWindowHydrationStateOptions<TRow>
) => {
  const {
    getRowStates,
    getVisibleRows,
    getViewportRows,
    getRowRegistry,
    getViewportHeight,
    getResolvedScrollTopPx,
    getResolvedScrollBottomPx,
    getWidthResizeActive,
    getScrollAnchorMode,
    setScrollAnchorMode
  } = options

  const hydrationStateByRowId = new SvelteMap<string, boolean>()
  const overlayRowElements = new SvelteMap<string, HTMLDivElement>()
  const isHydrationPriorityEligible = (rowData: TRow): boolean =>
    getRowRegistry()[rowData.kind].hydrationPriorityEligible ?? false
  const isMidlineRowEligible = (rowData: TRow): boolean =>
    getRowRegistry()[rowData.kind].midlineRowEligible ?? false

  // Derive hydration priorities so rows closest to the viewport center hydrate first.
  const hydrationPriorityByRowId = $derived.by(() => {
    const visibleRows = getVisibleRows()
    if (visibleRows.length === 0) return new SvelteMap<string, number>()

    const viewportCenterPx = getResolvedScrollTopPx() + getViewportHeight() / 2
    const candidates = visibleRows
      .filter((row) => isHydrationPriorityEligible(row.rowData))
      .map((row) => ({
        id: row.id,
        index: row.index,
        distance: Math.abs(row.offset + row.height / 2 - viewportCenterPx)
      }))

    candidates.sort((a, b) => {
      if (a.distance !== b.distance) return a.distance - b.distance
      return a.index - b.index
    })

    const priorities = new SvelteMap<string, number>()
    candidates.forEach((candidate, priority) => {
      priorities.set(candidate.id, priority)
    })
    /** Exact reveal target hydrates before ordinary visible and overscan rows. */
    const pendingRowId = options.getPendingMeasurementRowId()
    if (pendingRowId) priorities.set(pendingRowId, -1)

    return priorities
  })

  const midlineRow = $derived.by(() => {
    const rowStates = getRowStates()
    const viewportHeight = getViewportHeight()
    if (rowStates.length === 0 || viewportHeight <= 0) return null
    /** Absolute content offset of the viewport midline. */
    const midlinePx = getResolvedScrollTopPx() + viewportHeight * options.getMidlineRatio()
    return findNearestEligibleRow(rowStates, midlinePx, isMidlineRowEligible)
  })
  const midlineRowId = $derived(midlineRow?.id ?? null)
  const midlineRowData = $derived(midlineRow?.rowData ?? null)

  const rowNeedsOverlay = (row: VirtualRowState<TRow>): boolean =>
    getRowRegistry()[row.rowData.kind].overlayRow != null

  const registerOverlayRow = (node: HTMLDivElement, rowId: string) => {
    overlayRowElements.set(rowId, node)
    return {
      destroy: () => {
        overlayRowElements.delete(rowId)
      }
    }
  }

  const isRowHydrated = (row: VirtualRowState<TRow> | null): boolean => {
    if (!row) return true
    if (!isHydrationPriorityEligible(row.rowData)) return true
    return hydrationStateByRowId.get(row.id) ?? false
  }

  const shouldDehydrateRow = (row: VirtualRowState<TRow>): boolean =>
    row.id !== options.getPendingMeasurementRowId() &&
    getWidthResizeActive() &&
    (getRowRegistry()[row.rowData.kind].dehydrateOnWidthResize ?? false) &&
    !rowTouchesViewport(row, getResolvedScrollTopPx(), getResolvedScrollBottomPx())

  // Side effect: revert to top anchoring once rendered eligible rows hydrate during center anchoring.
  $effect(() => {
    if (getScrollAnchorMode() !== 'center') return
    const visibleRows = getViewportRows()
    const hasUnhydratedVisibleRows = visibleRows.some(
      (row) => isHydrationPriorityEligible(row.rowData) && !isRowHydrated(row)
    )
    if (!hasUnhydratedVisibleRows) {
      setScrollAnchorMode('top')
    }
  })

  return {
    getHydrationPriorityByRowId: () => hydrationPriorityByRowId,
    hydrationStateByRowId,
    overlayRowElements,
    registerOverlayRow,
    rowNeedsOverlay,
    shouldDehydrateRow,
    isRowHydrated,
    getMidlineRowId: () => midlineRowId,
    getMidlineRowData: () => midlineRowData
  }
}
