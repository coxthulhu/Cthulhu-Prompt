<!--
  Focus-containment invariant: overscan rows remain mounted outside the visible viewport. Chromium
  can scroll an `overflow: hidden` ancestor to reveal a focused overscan row, shifting the entire
  surrounding layout. This component and any non-scrolling ancestor used to clip it must use
  `overflow: clip`; intentional scroll containers must be separate.
-->
<script lang="ts" generics="TRow extends { kind: string }">
  import {
    type VirtualWindowItem,
    type VirtualWindowRowComponentProps,
    type VirtualWindowRowSnippet,
    type VirtualWindowRowTypeRegistry,
    type VirtualWindowScrollApi,
    type VirtualWindowViewportMetrics
  } from './virtualWindowTypes'
  import type { VirtualRowState } from './virtualWindowRows'
  import { overlayRowWrapperStyle, rowWrapperStyle, rowWrapperTransform } from './virtualWindowRowStyles'
  import Scrollbar from '@renderer/common/scrollbar/Scrollbar.svelte'
  import { WHEEL_SCROLL_MULTIPLIER } from '@renderer/common/scrollTimings'
  import { useVirtualWindowCallbacks } from './virtualWindowCallbacks.svelte.ts'
  import { createVirtualWindowHydrationState } from './virtualWindowHydrationState.svelte.ts'
  import { createVirtualWindowMeasurements } from './virtualWindowMeasurements.svelte.ts'
  import { createVirtualWindowRowsState } from './virtualWindowRowsState.svelte.ts'
  import { createVirtualWindowScrollState } from './virtualWindowScrollState.svelte.ts'
  import { useVirtualWindowTestScroller } from './virtualWindowTestScroller.svelte.ts'
  import { findIndexAtOffset } from './virtualWindowRowUtils'

  type VirtualWindowProps = {
    items: VirtualWindowItem<TRow>[]
    rowRegistry: VirtualWindowRowTypeRegistry<TRow>
    overlayScrollbar?: boolean
    initialScrollTopPx?: number | null
    /** Fraction of the viewport height, from its top, used to pick the midline row and to place midline reveals. */
    midlineRatio?: number
    onMidlineRowChange?: (row: TRow | null, rowId: string | null) => void
    /** Offset below the viewport top used to sample the current virtual row. */
    sampleRowOffsetPx?: number
    /** Notifies the consumer when the configured sample point enters another row. */
    onSampleRowChange?: (row: TRow | null, rowId: string | null) => void
    onUserScroll?: (scrollTopPx: number) => void
    onScrollTopChange?: (scrollTopPx: number) => void
    scrollApi?: VirtualWindowScrollApi | null
    viewportMetrics?: VirtualWindowViewportMetrics | null
    contentHeightPx?: number
    leftScrollPaddingPx?: number
    rightScrollPaddingPx?: number
    scrollbarWidthPx?: number
    testId?: string
    spacerTestId?: string
  }

  // Generic over row shape; callers provide the concrete discriminated union.
  const DEFAULT_LEFT_SCROLL_PADDING_PX = 24
  const DEFAULT_RIGHT_SCROLL_PADDING_PX = 8
  const DEFAULT_SCROLLBAR_WIDTH_PX = 10
  const WINDOW_BAND_PADDING_PX = 100

  let {
    items,
    rowRegistry,
    overlayScrollbar = false,
    initialScrollTopPx = null,
    midlineRatio = 0.5,
    onMidlineRowChange,
    sampleRowOffsetPx = 0,
    onSampleRowChange,
    onUserScroll,
    onScrollTopChange,
    scrollApi = $bindable<VirtualWindowScrollApi | null>(null),
    viewportMetrics = $bindable<VirtualWindowViewportMetrics | null>(null),
    contentHeightPx = $bindable(0),
    leftScrollPaddingPx = DEFAULT_LEFT_SCROLL_PADDING_PX,
    rightScrollPaddingPx = DEFAULT_RIGHT_SCROLL_PADDING_PX,
    scrollbarWidthPx = DEFAULT_SCROLLBAR_WIDTH_PX,
    testId = 'virtual-window',
    spacerTestId = 'virtual-window-spacer'
  }: VirtualWindowProps = $props()

  let viewportFrame = $state<HTMLDivElement | null>(null)

  let isPointerOverWindow = $state(false)
  const reservedScrollbarWidthPx = $derived(overlayScrollbar ? 0 : scrollbarWidthPx)

  const { getMeasurementWidth, getViewportHeight, getDevicePixelRatio, getWidthResizeActive } =
    createVirtualWindowMeasurements({
      getViewportFrame: () => viewportFrame,
      getLeftScrollPaddingPx: () => leftScrollPaddingPx,
      getRightScrollPaddingPx: () => rightScrollPaddingPx,
      getScrollbarWidthPx: () => reservedScrollbarWidthPx,
      onBeforeWidthChange: () => captureResizeAnchor()
    })

  const measurementWidth = $derived(getMeasurementWidth())
  const viewportHeight = $derived(getViewportHeight())
  const devicePixelRatio = $derived(getDevicePixelRatio())

  const { getRowStates, getTotalHeightPx } = createVirtualWindowRowsState<TRow>({
    getItems: () => items,
    getRowRegistry: () => rowRegistry,
    getMeasurementWidth,
    getViewportHeight,
    getDevicePixelRatio,
    getResizeAnchor: () => getResizeAnchor()
  })

  const {
    getScrollTopPx,
    getScrollAnchorMode,
    setScrollAnchorMode,
    applyUserScrollTop,
    applyProgrammaticScrollTop,
    getResolvedScrollTopPx,
    getResolvedScrollBottomPx,
    getVisibleRows,
    getViewportRows,
    getScrollShadowActive,
    getScrollbarRevealVersion,
    scrollToWithinWindowBand,
    completePendingMeasurement,
    cancelPendingScroll,
    captureResizeAnchor,
    getResizeAnchor,
    getPendingMeasurementRowId,
    scrollToAndTrackRow
  } = createVirtualWindowScrollState<TRow>({
    getRowStates,
    getTotalHeightPx,
    getViewportHeight,
    getMidlineRatio: () => midlineRatio,
    getOnUserScroll: () => onUserScroll,
    getOnScrollTopChange: () => onScrollTopChange,
    windowBandPaddingPx: WINDOW_BAND_PADDING_PX,
    getInitialScrollTopPx: () => initialScrollTopPx,
    isRowHydrated: (row) => isRowHydrated(row)
  })

  const {
    getHydrationPriorityByRowId,
    hydrationStateByRowId,
    overlayRowElements,
    registerOverlayRow,
    rowNeedsOverlay,
    shouldDehydrateRow,
    isRowHydrated,
    getMidlineRowId,
    getMidlineRowData
  } = createVirtualWindowHydrationState({
    getRowStates,
    getVisibleRows,
    getViewportRows,
    getRowRegistry: () => rowRegistry,
    getViewportHeight,
    getMidlineRatio: () => midlineRatio,
    getResolvedScrollTopPx,
    getResolvedScrollBottomPx,
    getWidthResizeActive,
    getScrollAnchorMode,
    setScrollAnchorMode,
    getPendingMeasurementRowId
  })

  const totalHeightPx = $derived(getTotalHeightPx())
  const scrollTopPx = $derived(getResolvedScrollTopPx())
  const visibleRows = $derived(getVisibleRows())
  /** Virtual row containing the configured viewport-relative sample point. */
  const sampleRow = $derived.by(() => {
    /** Current measured virtual rows searched by absolute content offset. */
    const rowStates = getRowStates()
    /** Index containing the viewport top plus the configured sample padding. */
    const sampleIndex = findIndexAtOffset(
      rowStates,
      getResolvedScrollTopPx() + sampleRowOffsetPx
    )
    return rowStates[sampleIndex] ?? null
  })
  /** Stable identity of the row containing the configured sample point. */
  const sampleRowId = $derived(sampleRow?.id ?? null)
  /** Row data containing the configured sample point. */
  const sampleRowData = $derived(sampleRow?.rowData ?? null)
  const scrollShadowActive = $derived(getScrollShadowActive())
  const scrollbarRevealVersion = $derived(getScrollbarRevealVersion())
  const hydrationPriorityByRowId = $derived(getHydrationPriorityByRowId())

  // Side effect: expose the calculated row extent so content-sized hosts can clamp their viewport.
  $effect(() => {
    contentHeightPx = totalHeightPx
  })

  const scrollApiInternal: VirtualWindowScrollApi = {
    scrollTo: (scrollTopPx: number) => {
      cancelPendingScroll()
      // A restored viewport supersedes row centering even while that row is hydrating.
      setScrollAnchorMode('top')
      applyProgrammaticScrollTop(scrollTopPx)
    },
    getScrollTop: () => getScrollTopPx(),
    scrollToWithinWindowBand,
    scrollToAndTrackRow
  }

  scrollApi = scrollApiInternal

  useVirtualWindowCallbacks({
    getOnMidlineRowChange: () => onMidlineRowChange,
    getMidlineRowId,
    getMidlineRowData,
    getOnSampleRowChange: () => onSampleRowChange,
    getSampleRowId: () => sampleRowId,
    getSampleRowData: () => sampleRowData,
    setViewportMetrics: (metrics) => {
      viewportMetrics = metrics
    },
    getMeasurementWidth,
    getViewportHeight,
    getDevicePixelRatio
  })

  useVirtualWindowTestScroller({
    getTestId: () => testId,
    getScrollTopPx,
    getTotalHeightPx,
    applyUserScrollTop
  })

  const getRowSnippetProps = (
    row: VirtualRowState<TRow>,
    overlayRowElement: HTMLDivElement | null = overlayRowElements.get(row.id) ?? null
  ): VirtualWindowRowComponentProps<TRow> => ({
    index: row.index,
    row: row.rowData,
    rowId: row.id,
    virtualWindowWidthPx: measurementWidth,
    virtualWindowHeightPx: viewportHeight,
    devicePixelRatio,
    rowHeightPx: row.height,
    measuredHeightPx: row.measuredHeightPx,
    // Only queued editors need to subscribe to changing scroll priorities.
    get hydrationPriority() {
      return hydrationPriorityByRowId.get(row.id) ?? Number.POSITIVE_INFINITY
    },
    shouldDehydrate: shouldDehydrateRow(row),
    overlayRowElement,
    scrollToWithinWindowBand,
    scrollToAndTrackRow,
    onHydrationChange: (isHydrated) => {
      hydrationStateByRowId.set(row.id, isHydrated)
      if (isHydrated) completePendingMeasurement()
    }
  })

  const getOverlaySnippet = (row: TRow): VirtualWindowRowSnippet<TRow> | null =>
    rowRegistry[row.kind].overlayRow?.snippet ?? null

  const handleWheel = (event: WheelEvent) => {
    cancelPendingScroll()
    if (viewportHeight <= 0) return
    applyUserScrollTop(scrollTopPx + event.deltaY * WHEEL_SCROLL_MULTIPLIER)
  }
</script>

<div
  class="relative h-full w-full"
  role="presentation"
  onmouseenter={() => {
    isPointerOverWindow = true
  }}
  onmouseleave={() => {
    isPointerOverWindow = false
  }}
>
  <div
    bind:this={viewportFrame}
    data-virtual-window-frame
    class="relative flex h-full w-full"
    onwheel={(event) => {
      event.preventDefault()
      handleWheel(event)
    }}
  >
    <!--
      Focus-containment invariant: overscan rows remain mounted outside the visible viewport.
      Chromium can scroll an `overflow: hidden` ancestor to reveal a focused overscan row, shifting
      the entire surrounding layout. This viewport and any non-scrolling ancestor used to clip a
      SvelteVirtualWindow must use `overflow: clip`; intentional scroll containers must be separate.
    -->
    <div
      class="h-full flex-1 min-w-0"
      style="overflow-anchor: none; overflow: clip; position: relative;"
      data-testid={testId}
      data-virtual-window-viewport
    >
      <div
        aria-hidden="true"
        data-testid={spacerTestId}
        style={`height:${totalHeightPx}px; width:1px; pointer-events:none;`}
      ></div>

      <div style="position:absolute; inset:0;">
        {#each visibleRows as row (row.id)}
          <div
            style={rowWrapperStyle(row)}
            style:transform={rowWrapperTransform(row, scrollTopPx, devicePixelRatio)}
          >
            <div
              style={`width:100%; padding-left:${leftScrollPaddingPx}px; padding-right:${rightScrollPaddingPx}px;`}
            >
              {@render row.snippet(getRowSnippetProps(row))}
            </div>
          </div>
        {/each}
      </div>
    </div>

    <div
      class="virtual-window-overlay"
      style={`position:absolute; top:0; right:${reservedScrollbarWidthPx}px; bottom:0; left:0; overflow:visible; pointer-events:none;`}
    >
      {#each visibleRows as row (row.id)}
        {#if rowNeedsOverlay(row)}
          {@const overlayRowElement = overlayRowElements.get(row.id) ?? null}
          {@const overlaySnippet = getOverlaySnippet(row.rowData)}
          <div
            style={overlayRowWrapperStyle(row)}
            style:transform={rowWrapperTransform(row, scrollTopPx, devicePixelRatio)}
          >
            <div
              use:registerOverlayRow={row.id}
              style={`width:100%; height:100%; position:relative; overflow:visible; padding-left:${leftScrollPaddingPx}px; padding-right:${rightScrollPaddingPx}px;`}
            >
              {#if overlaySnippet}
                {@render overlaySnippet(getRowSnippetProps(row, overlayRowElement))}
              {/if}
            </div>
          </div>
        {/if}
      {/each}
    </div>

    <Scrollbar
      scrollOffsetPx={scrollTopPx}
      viewportSizePx={viewportHeight}
      contentSizePx={totalHeightPx}
      thicknessPx={scrollbarWidthPx}
      overlay={overlayScrollbar}
      isHovered={isPointerOverWindow}
      revealVersion={scrollbarRevealVersion}
      onScrollOffsetChange={(nextScrollTop) => applyUserScrollTop(nextScrollTop)}
      onScrollAttempt={cancelPendingScroll}
    />
  </div>

  <div
    aria-hidden="true"
    class="virtual-window-scroll-shadow"
    class:virtual-window-scroll-shadow--active={scrollShadowActive}
  ></div>
</div>

<style>
  /* Lift the entire transformed row stack above scrollbars, headers, and Find. */
  .virtual-window-overlay {
    z-index: var(--z-overlay);
  }

  .virtual-window-scroll-shadow {
    position: absolute;
    top: 0;
    height: 3px;
    width: 100%;
    display: none;
    pointer-events: none;
    z-index: var(--z-raised);
    box-shadow: #000000 0 6px 6px -6px inset;
  }

  .virtual-window-scroll-shadow--active {
    display: block;
  }
</style>
