/** Reading position shared by prompt navigation and the settings page. */
export const READING_MIDLINE_RATIO = 0.35

/** Preferred minimum space above a target when centering it on the reading line. */
const MIDLINE_MINIMUM_TOP_RATIO = 0.1
/** Keep the heading visible even when the target exceeds the viewport. */
const MINIMUM_TOP_OFFSET_PX = 20

/** Places a target on the reading line or at a fixed inset, reducing the inset for tall targets. */
export const getScrollTargetTopOffset = (
  viewportHeightPx: number,
  targetHeightPx: number,
  midlineRatio = READING_MIDLINE_RATIO,
  verticalBiasPx?: number
): number => {
  /** Equal margins let a tall target fit until it reaches the minimum inset. */
  const symmetricTopPx = (viewportHeightPx - targetHeightPx) / 2
  /** Space above the target before accounting for its bottom edge. */
  const preferredTopPx = verticalBiasPx ?? Math.max(
    viewportHeightPx * midlineRatio - targetHeightPx / 2,
    viewportHeightPx * MIDLINE_MINIMUM_TOP_RATIO
  )
  return Math.max(MINIMUM_TOP_OFFSET_PX, Math.min(preferredTopPx, symmetricTopPx))
}
