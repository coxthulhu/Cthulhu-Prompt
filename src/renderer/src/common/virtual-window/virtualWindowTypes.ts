import type { Snippet } from 'svelte'

export type VirtualWindowItem<TRow extends { kind: string }> = {
  id: string
  row: TRow
}

export type VirtualWindowRowComponentProps<TRow> = {
  index: number
  row: TRow
  rowId: string
  virtualWindowWidthPx: number
  virtualWindowHeightPx: number
  devicePixelRatio: number
  rowHeightPx: number
  measuredHeightPx: number | null
  hydrationPriority: number
  shouldDehydrate: boolean
  overlayRowElement?: HTMLDivElement | null
  scrollToWithinWindowBand?: ScrollToWithinWindowBand
  scrollToAndTrackRow?: ScrollToAndTrackRow
  onHydrationChange?: (isHydrated: boolean) => void
}

export type VirtualWindowRowSnippet<TRow> = Snippet<[VirtualWindowRowComponentProps<TRow>]>

// Defines how a requested row position is placed within the virtual viewport.
export type ScrollToWithinWindowBandType = 'center' | 'minimal'

/** Exact row-relative offset, measured after the target row hydrates when supplied as a callback. */
export type VirtualWindowScrollOffset = number | (() => number | null)

/** Reveals an offset within the padded band and returns cancellation for this request only. */
export type ScrollToWithinWindowBand = (
  rowId: string,
  offset: VirtualWindowScrollOffset,
  scrollType: ScrollToWithinWindowBandType,
  scrollPaddingPx?: number
) => () => void

/** Placement retained while a tracked virtual row finishes measuring. */
export type TrackedRowScrollPlacement =
  | { type: 'midline' }
  | { type: 'vertical-bias'; verticalBiasPx: number }

/** Scrolls to one row and retains its requested placement while measurements change. */
export type ScrollToAndTrackRow = (
  rowId: string,
  placement: TrackedRowScrollPlacement
) => void

export type VirtualWindowScrollApi = {
  scrollTo: (scrollTopPx: number) => void
  getScrollTop: () => number
  scrollToWithinWindowBand: ScrollToWithinWindowBand
  scrollToAndTrackRow: ScrollToAndTrackRow
  compensateForRowMove: (
    sourceRowId: string,
    sourceTrailingRowId: string,
    destinationDividerRowId: string
  ) => void
}

export type VirtualWindowViewportMetrics = {
  widthPx: number
  heightPx: number
  devicePixelRatio: number
}

export type VirtualWindowOverlayRowConfig<TRow> = {
  snippet?: VirtualWindowRowSnippet<TRow>
}

export type VirtualWindowRowTypeRegistryEntry<TRow> = {
  estimateHeight: (row: TRow, widthPx: number, heightPx: number) => number
  lookupMeasuredHeight?: (row: TRow, widthPx: number, devicePixelRatio: number) => number | null
  snippet: VirtualWindowRowSnippet<TRow>
  overlayRow?: VirtualWindowOverlayRowConfig<TRow>
  hydrationPriorityEligible?: boolean
  midlineRowEligible?: boolean
  dehydrateOnWidthResize?: boolean
}

export type VirtualWindowRowTypeRegistry<TRow extends { kind: string }> = {
  readonly [K in TRow['kind']]: VirtualWindowRowTypeRegistryEntry<Extract<TRow, { kind: K }>>
}

type DiscriminatedRowTypeRegistry<TRow extends { kind: string }> = string extends TRow['kind']
  ? never
  : VirtualWindowRowTypeRegistry<TRow>

// Enforces that row kinds are a string-literal union, so every kind must define an estimate/snippet.
export const defineVirtualWindowRowRegistry = <TRow extends { kind: string }>(
  registry: DiscriminatedRowTypeRegistry<TRow>
): VirtualWindowRowTypeRegistry<TRow> => {
  return registry
}
