import { expect, type Page } from '@playwright/test'
import { resolvePaletteColor } from './PaletteHelpers'
import { promptEditorSelector } from './PromptCollectionSelectors'

/** Checks the live outline and its card in the same frame, even while the row is being measured. */
export const expectPromptNavigationHighlight = async (page: Page, promptId: string): Promise<void> => {
  /** The virtualizer paints the outline outside its clipped content rows. */
  const highlight = page.locator('.virtual-window-overlay').getByTestId('prompt-navigation-highlight')
  /** Capture the geometry and CSS animation before the one-second navigation timeout removes it. */
  const snapshot = await highlight.evaluate((element, selector) => {
    /** The card includes the drag rail and any attached note. */
    const card = document.querySelector(selector)!
    /** Card and overlay rectangles exclude the outward CSS outline. */
    const bounds = card.getBoundingClientRect()
    /** Each overlay edge must track the corresponding card edge. */
    const overlay = element.getBoundingClientRect()
    /** Computed styles include the shared focus outline and inherited pointer behavior. */
    const style = getComputedStyle(element)
    /** The outline must start immediately, before navigation clears the overlay. */
    const animation = element.getAnimations()[0]!
    /** Read the real keyframes without waiting for individual animation phases. */
    const effect = animation.effect as KeyframeEffect
    /** Convert keyframe offsets to milliseconds using the actual duration. */
    const duration = Number(effect.getTiming().duration)
    return {
      edgeError: Math.max(
        Math.abs(bounds.left - overlay.left), Math.abs(bounds.right - overlay.right),
        Math.abs(bounds.top - overlay.top), Math.abs(bounds.bottom - overlay.bottom)
      ),
      matchesRadius: style.borderRadius === getComputedStyle(card).borderRadius,
      outline: [style.outlineStyle, style.outlineWidth, style.outlineOffset, style.outlineColor],
      pointerEvents: style.pointerEvents,
      playState: animation.playState,
      delay: effect.getTiming().delay,
      timing: style.animationTimingFunction,
      keyframes: effect.getKeyframes().map((frame) => [
        Math.round(Number(frame.computedOffset) * duration), Number(frame.opacity)
      ])
    }
  }, promptEditorSelector(promptId))

  /** Resolve the palette through Chromium in the same color space as the outline. */
  const accent = await resolvePaletteColor(page.locator('body'), '--ui-accent-strong-border')
  expect(snapshot.edgeError).toBeLessThanOrEqual(1)
  expect(snapshot.matchesRadius).toBe(true)
  expect(snapshot.outline).toEqual(['solid', '2px', '2px', accent])
  expect(snapshot.pointerEvents).toBe('none')
  expect(snapshot.playState).toBe('running')
  expect(snapshot.delay).toBe(0)
  expect(snapshot.timing).toBe('linear')
  expect(snapshot.keyframes).toEqual([[0, 0], [50, 1], [550, 1], [1000, 0]])
}
