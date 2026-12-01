import type { VirtualRowState } from './virtualWindowRows'

// Row traversal helpers for SvelteVirtualWindow.
export const findIndexAtOffset = <TRow extends { kind: string }>(
  rows: readonly VirtualRowState<TRow>[],
  offset: number
): number => {
  if (rows.length === 0) return -1

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const end = row.offset + row.height
    if (offset < end) return i
  }

  return rows.length - 1
}

export const computeAnchoredScrollTop = <TRow extends { kind: string }>(
  previousRows: readonly VirtualRowState<TRow>[],
  nextRows: readonly VirtualRowState<TRow>[],
  scrollTop: number,
  anchorOffsetPx: number
): number => {
  // The same rows leave every anchor in place, so plain scrolling skips the full row comparison.
  if (previousRows === nextRows) return scrollTop
  if (didRowsOnlyReorder(previousRows, nextRows)) return scrollTop
  // A top-anchored viewport stays pinned to the collection start when rows are inserted above it.
  if (scrollTop === 0 && anchorOffsetPx === 0) return 0

  const anchorPositionPx = scrollTop + anchorOffsetPx
  const anchorRow = previousRows[findIndexAtOffset(previousRows, anchorPositionPx)]
  if (!anchorRow) return scrollTop
  const nextRow = nextRows.find((row) => row.id === anchorRow.id)
  if (!nextRow) return scrollTop
  const movementPx = nextRow.offset - anchorRow.offset
  // An unchanged anchor must preserve the exact scroll value, including fractional positions.
  return movementPx === 0 ? scrollTop : scrollTop + movementPx
}

const didRowsOnlyReorder = <TRow extends { kind: string }>(
  previousRows: readonly VirtualRowState<TRow>[],
  nextRows: readonly VirtualRowState<TRow>[]
): boolean => {
  if (previousRows.length !== nextRows.length) return false

  const previousIds = previousRows.map((row) => row.id)
  const nextIds = nextRows.map((row) => row.id)

  if (previousIds.every((id, index) => id === nextIds[index])) {
    return false
  }

  const nextIdSet = new Set(nextIds)
  return previousIds.every((id) => nextIdSet.has(id))
}

export const findNearestEligibleRow = <TRow extends { kind: string }>(
  rows: readonly VirtualRowState<TRow>[],
  midlinePx: number,
  isEligible?: (row: TRow) => boolean
): VirtualRowState<TRow> | null => {
  if (rows.length === 0) return null

  const distanceToRowBounds = (row: VirtualRowState<TRow>): number => {
    const rowTop = row.offset
    const rowBottom = row.offset + row.height
    if (midlinePx < rowTop) return rowTop - midlinePx
    if (midlinePx > rowBottom) return midlinePx - rowBottom
    return 0
  }

  let candidate: VirtualRowState<TRow> | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  for (const row of rows) {
    // Rows are ordered by offset. A later row cannot beat this bound or win a tie.
    if (row.offset - midlinePx >= bestDistance) break
    if (isEligible && !isEligible(row.rowData)) continue
    // Prefer the row that actually spans the midline; otherwise use nearest edge distance.
    const distance = distanceToRowBounds(row)
    if (distance < bestDistance) {
      bestDistance = distance
      candidate = row
      if (distance === 0) break
    }
  }

  return candidate
}

export const rowTouchesViewport = <TRow extends { kind: string }>(
  row: VirtualRowState<TRow>,
  viewportTopPx: number,
  viewportBottomPx: number
): boolean => row.offset + row.height >= viewportTopPx && row.offset <= viewportBottomPx

export const snapToDevicePixels = (value: number, dpr: number): number => {
  if (!Number.isFinite(value) || !Number.isFinite(dpr) || dpr <= 0) return value
  return Math.round(value * dpr) / dpr
}
