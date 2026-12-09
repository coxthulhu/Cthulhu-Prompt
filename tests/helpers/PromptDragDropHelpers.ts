import { promptTreePromptSelector, promptTreeCategorySelector } from './PromptCollectionSelectors'
import { expect, type Page } from '@playwright/test'
import type { Locator } from 'playwright'
import { PROMPT_COLLECTION_HOST_SELECTOR, promptEditorSelector } from './PromptCollectionSelectors'

type ElementBox = {
  x: number
  y: number
  width: number
  height: number
}

type PromptCollectionScrollHelpers = {
  getElementScrollTop: (selector: string) => Promise<number>
  scrollVirtualWindowBy: (selector: string, deltaPx: number) => Promise<void>
  scrollVirtualWindowTo: (selector: string, topPx: number) => Promise<void>
}

export type TargetVerticalAlign = 'top' | 'center' | 'bottom'
/** Horizontal drag point within a target, for targets such as grid tiles whose halves drop on different sides. */
export type TargetHorizontalAlign = 'left' | 'center' | 'right'

export const promptHandleSelector = (promptId: string): string =>
  `${promptEditorSelector(promptId)} [data-testid="prompt-drag-handle"]`

/** Selects a prompt boundary within one exact workflow tree. */
export const promptTreePromptDropIndicatorSelector = (promptId: string, group: 'active' | 'completed' | 'archived' | 'backlog' | 'instruction-set' = 'active'): string =>
  `[data-testid="prompt-tree-${group}-drop-indicator-prompt-${promptId}"]`

export const dragGhostSelector = '[data-testid="drag-ghost"]'

const getRequiredBox = async (locator: Locator, errorMessage: string): Promise<ElementBox> => {
  const box = await locator.boundingBox()
  if (!box) {
    throw new Error(errorMessage)
  }

  return box
}

/** Verifies that the drag ghost keeps its leading icon to the left of its label. */
export const expectDragGhostIconBeforeLabel = async (dragGhost: Locator): Promise<void> => {
  // These boxes compare the rendered icon and label edges with the standard 2px tolerance.
  const iconBox = await getRequiredBox(
    dragGhost.locator('[data-testid="drag-ghost-icon"]'),
    'Missing drag ghost icon geometry'
  )
  const labelBox = await getRequiredBox(
    dragGhost.locator('.sidebarPromptTreeSettingsLabel'),
    'Missing drag ghost label geometry'
  )

  expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(labelBox.x + 2)
}

const getTargetPoint = (
  targetBox: ElementBox,
  verticalAlign: TargetVerticalAlign,
  horizontalAlign: TargetHorizontalAlign
): { x: number; y: number } => {
  const x =
    horizontalAlign === 'left'
      ? targetBox.x + targetBox.width * 0.25
      : horizontalAlign === 'right'
        ? targetBox.x + targetBox.width * 0.75
        : targetBox.x + targetBox.width / 2
  const y =
    verticalAlign === 'top'
      ? targetBox.y + targetBox.height * 0.25
      : verticalAlign === 'bottom'
        ? targetBox.y + targetBox.height * 0.75
        : targetBox.y + targetBox.height / 2

  return { x, y }
}

const moveMouseToBoxCenter = async (page: Page, box: ElementBox): Promise<void> => {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
}

/** Presses the center of a source and moves past the production drag threshold. */
export const beginDragFromLocator = async (
  page: Page,
  locator: Locator,
  errorMessage: string
): Promise<void> => {
  await locator.scrollIntoViewIfNeeded()
  await expect(locator).toBeVisible()

  const box = await getRequiredBox(locator, errorMessage)
  await moveMouseToBoxCenter(page, box)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height / 2 + 8, { steps: 4 })
  await expect(page.locator('body')).toHaveCSS('cursor', 'grabbing')
}

export const moveActiveDragToTarget = async (
  page: Page,
  targetSelector: string,
  verticalAlign: TargetVerticalAlign = 'center',
  horizontalAlign: TargetHorizontalAlign = 'center'
): Promise<void> => {
  const target = page.locator(targetSelector)
  await target.scrollIntoViewIfNeeded()
  await expect(target).toBeVisible()

  const targetBox = await getRequiredBox(target, `Missing drag geometry for ${targetSelector}`)
  const targetPoint = getTargetPoint(targetBox, verticalAlign, horizontalAlign)
  await page.mouse.move(targetPoint.x, targetPoint.y, { steps: 12 })
}

export const finishActiveDrag = async (page: Page): Promise<void> => {
  await page.mouse.up()
}

export const dragPromptHandleToTarget = async (
  page: Page,
  promptId: string,
  targetSelector: string,
  verticalAlign: TargetVerticalAlign = 'center'
): Promise<void> => {
  await beginPromptHandleDrag(page, promptId)
  await moveActiveDragToTarget(page, targetSelector, verticalAlign)
  await finishActiveDrag(page)
}

export const dragPromptTreeRowToTarget = async (
  page: Page,
  promptId: string,
  targetSelector: string,
  verticalAlign: TargetVerticalAlign = 'center'
): Promise<void> => {
  await beginPromptTreeRowDrag(page, promptId)
  await moveActiveDragToTarget(page, targetSelector, verticalAlign)
  await finishActiveDrag(page)
}

export const beginPromptHandleDrag = async (page: Page, promptId: string): Promise<void> => {
  await beginDragFromLocator(
    page,
    page.locator(promptHandleSelector(promptId)),
    `Missing drag geometry for ${promptId}`
  )
}

/** Starts a drag from the prompt's current group-specific row. */
export const beginPromptTreeRowDrag = async (page: Page, promptId: string, group: 'active' | 'completed' | 'archived' | 'backlog' | 'instruction-set' = 'active'): Promise<void> => {
  await beginDragFromLocator(
    page,
    page.locator(promptTreePromptSelector(promptId, group)),
    `Missing prompt tree drag geometry for ${promptId}`
  )
}

/** Starts a category-card drag from its dedicated handle. */
export const beginCategoryHandleDrag = async (
  page: Page,
  categoryId: string
): Promise<void> => {
  await beginDragFromLocator(
    page,
    page.locator(
      `[data-testid="category-editor-${categoryId}"] [data-testid="category-drag-handle"]`
    ),
    `Missing category drag geometry for ${categoryId}`
  )
}

/** Starts a category drag from its sidebar row. */
export const beginPromptTreeCategoryRowDrag = async (
  page: Page,
  categoryName: string,
  // Category reordering belongs to the selected workflow.
  group: 'active' | 'backlog' | 'instruction-set' = 'active'
): Promise<void> => {
  await beginDragFromLocator(
    page,
    page.locator(promptTreeCategorySelector(categoryName, group)),
    `Missing prompt tree category drag geometry for ${categoryName}`
  )
}

export const beginPromptTreeRowGutterDrag = async (page: Page, promptId: string): Promise<void> => {
  const row = page.locator(promptTreePromptSelector(promptId))
  await row.scrollIntoViewIfNeeded()
  await expect(row).toBeVisible()

  const box = await getRequiredBox(row, `Missing prompt tree gutter drag geometry for ${promptId}`)
  const startX = box.x + 8
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 8, startY + 8, { steps: 4 })
  await expect(page.locator('body')).toHaveCSS('cursor', 'grabbing')
}

export const expectPromptTreeRowActiveState = async (
  page: Page,
  promptId: string,
  isActive: boolean
): Promise<void> => {
  const row = page.locator(promptTreePromptSelector(promptId))

  if (isActive) {
    await expect(row).toHaveAttribute('data-row-state', /^(active|drag-active)$/)
    return
  }

  await expect(row).not.toHaveAttribute('data-row-state', /^(active|drag-active)$/)
}

export const expectPromptTreeRowDraggingState = async (
  page: Page,
  promptId: string,
  isDragging: boolean
): Promise<void> => {
  const row = page.locator(promptTreePromptSelector(promptId))

  if (isDragging) {
    await expect(row).toHaveAttribute('data-row-state', 'dragging')
    return
  }

  await expect(row).not.toHaveAttribute('data-row-state', 'dragging')
}

export const getRowViewportOffsets = async (
  page: Page,
  selector: string
): Promise<{ top: number; bottom: number } | null> => {
  return await page.evaluate(
    ({ hostSelector, rowSelector }) => {
      const host = document.querySelector<HTMLElement>(hostSelector)
      const row = document.querySelector<HTMLElement>(rowSelector)
      if (!host || !row) {
        return null
      }

      const hostRect = host.getBoundingClientRect()
      const rowRect = row.getBoundingClientRect()

      return {
        top: Math.round(rowRect.top - hostRect.top),
        bottom: Math.round(rowRect.bottom - hostRect.top)
      }
    },
    {
      hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
      rowSelector: selector
    }
  )
}

export const scrollUntilPromptEditorVisible = async (
  page: Page,
  testHelpers: PromptCollectionScrollHelpers,
  promptId: string
): Promise<void> => {
  const selector = promptEditorSelector(promptId)

  for (let attempt = 0; attempt < 20; attempt += 1) {
    if ((await page.locator(selector).count()) > 0) {
      return
    }

    await testHelpers.scrollVirtualWindowBy(PROMPT_COLLECTION_HOST_SELECTOR, 600)
  }

  throw new Error(`Prompt editor did not become visible: ${promptId}`)
}

export const scrollPromptEditorAcrossViewportTop = async (
  page: Page,
  testHelpers: PromptCollectionScrollHelpers,
  promptId: string,
  overlapPx = 24
): Promise<void> => {
  const selector = promptEditorSelector(promptId)
  await scrollUntilPromptEditorVisible(page, testHelpers, promptId)

  const offsets = await getRowViewportOffsets(page, selector)
  if (!offsets) {
    throw new Error(`Missing viewport offsets for ${promptId}`)
  }

  const currentScrollTop = await testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR)
  await testHelpers.scrollVirtualWindowTo(
    PROMPT_COLLECTION_HOST_SELECTOR,
    currentScrollTop + offsets.top + overlapPx
  )

  await expect
    .poll(async () => {
      const nextOffsets = await getRowViewportOffsets(page, selector)
      return nextOffsets ? nextOffsets.top <= 0 && nextOffsets.bottom > 0 : false
    })
    .toBe(true)
}
