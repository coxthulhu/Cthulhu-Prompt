import { createDeterministicId } from '../fixtures/FixtureIds'
import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { createWorkspaceWithCollections } from '../fixtures/WorkspaceFixtures'
import {
  selectedCollectionTitleSelector,
  MONACO_PLACEHOLDER_SELECTOR,
  PROMPT_EDITOR_PREFIX_SELECTOR,
  PROMPT_COLLECTION_HOST_SELECTOR,
  PROMPT_TITLE_SELECTOR,
  promptEditorSelector
} from '../helpers/PromptCollectionSelectors'
import { readCollectionView, readTabSession } from '../helpers/UserPersistenceHelpers'
import {
  focusMonacoEditor,
  isMonacoEditorFocused,
  moveMonacoCursorToEnd,
  waitForMonacoEditor
} from '../helpers/MonacoHelpers'
import { PromptStatus } from '@shared/domain/prompt/Prompt'
import { readPromptNavigationHighlightAnimation } from '../helpers/PromptNavigationHighlightHelpers'

const { test, describe, expect } = createPlaywrightTestSuite()

const PROMPT_TREE_HOST_SELECTOR = '[data-testid="prompt-tree-active-virtual-window"]'
/** Completed tree viewport rendered alongside the default Active tree viewport. */
const COMPLETED_PROMPT_TREE_HOST_SELECTOR =
  '[data-testid="prompt-tree-completed-virtual-window"]'
const SIDEBAR_COLLECTION_OVERVIEW_BUTTON_SELECTOR = '[data-testid="sidebar-collection-overview-button"]'
const LONG_SINGLE_LINE_COLLECTION_NAME = 'Long Wrapped Singles'
const TARGET_INDEX = 30
const TARGET_PROMPT_ID = `measurement-${TARGET_INDEX}`
const TARGET_PROMPT_TITLE = `Measurement Prompt ${TARGET_INDEX}`
const TARGET_PROMPT_TREE_ROW_SELECTOR = `[data-testid="prompt-tree-active-prompt-${TARGET_PROMPT_ID}"]`
const SHORT_COLLECTION_NAME = 'Short'
/** Category selector used to prove the Short collection is not duplicated in the tree. */
const SHORT_ROOT_DUPLICATE_CATEGORY_TOGGLE =
  '[data-testid="prompt-tree-active-category-toggle-button-Short"]'
const SHORT_SCROLL_TARGET_PX = 2000
const SELECTED_PROMPT_COLLECTION_ACTIONS_BUTTON =
  '[data-testid="selected-prompt-collection-actions-button"]'
const DELETE_SELECTED_PROMPT_COLLECTION_MENU_ITEM =
  '[data-testid="delete-selected-prompt-collection-menu-item"]'
const SAMPLE_COLLECTION_NAME = 'Development'
const SAMPLE_PROMPT_ID = 'dev-1'
const samplePromptTreeRowSelector = `[data-testid="prompt-tree-active-prompt-${SAMPLE_PROMPT_ID}"]`
const samplePromptTitleSelector = `${promptEditorSelector(SAMPLE_PROMPT_ID)} ${PROMPT_TITLE_SELECTOR}`
const UNOPENED_UNTITLED_WORKSPACE_PATH = '/ws/tree-untitled-summaries'
const LOADED_COLLECTION_NAME = 'Loaded'
const UNOPENED_COLLECTION_PROMPT_1_SELECTOR = '[data-testid="prompt-tree-active-prompt-unopened-1"]'
const UNOPENED_COLLECTION_PROMPT_2_SELECTOR = '[data-testid="prompt-tree-active-prompt-unopened-2"]'
const COMPLETED_TREE_WORKSPACE_PATH = '/ws/completed-tree-navigation'
const COMPLETED_TREE_COLLECTION_NAME = 'Completed Tree Navigation'
const COMPLETED_TREE_PROMPT_COUNT = 20
const COMPLETED_TREE_TARGET_PROMPT_ID = 'completed-tree-prompt-0'
const CATEGORIES_WORKSPACE_PATH = '/ws/categories'
const CATEGORIES_MAIN_COLLECTION_ID = createDeterministicId(`${CATEGORIES_WORKSPACE_PATH}:Main`)
const CATEGORY_ID = createDeterministicId(
  `${CATEGORIES_WORKSPACE_PATH}:Main/Category`
)
/** Category selector used to prove the Main collection is not duplicated in the tree. */
const MAIN_ROOT_DUPLICATE_CATEGORY_TOGGLE =
  '[data-testid="prompt-tree-active-category-toggle-button-Main"]'
const CATEGORY_TOGGLE = '[data-testid="prompt-tree-active-category-toggle-button-Category"]'
/** Active-tree action that creates content at the start of Category. */
const CATEGORY_ADD_TO_TOP_BUTTON =
  '[data-testid="prompt-tree-active-category-add-to-top-button-Category"]'
/** Context-menu action that opens Category in the prompt-collection screen. */
const CATEGORY_OPEN_MENU_ITEM =
  '[data-testid="prompt-tree-active-category-open-menu-item-Category"]'
/** Context-menu action that opens Category in category management. */
const CATEGORY_SETTINGS_MENU_ITEM =
  '[data-testid="prompt-tree-active-category-settings-menu-item-Category"]'
const TOGGLE_ALL_CATEGORIES_BUTTON = '[data-testid="toggle-all-categories-button"]'
const CATEGORY_EDITOR = `[data-testid="category-editor-${CATEGORY_ID}"]`
const CATEGORY_CONTENT_TOGGLE = `${CATEGORY_EDITOR} [data-testid="category-editor-content-toggle"]`
// Matches the category-navigation bias requested from the virtual window.
const PROMPT_COLLECTION_CATEGORY_VERTICAL_BIAS_PX = 80
/** Reading midline, as a fraction of the viewport height, shared by prompt navigation and scroll tracking. */
const PROMPT_COLLECTION_MIDLINE_RATIO = 0.35
/** Smallest viewport fraction that midline centering leaves above a row before easing into symmetric centering. */
const PROMPT_COLLECTION_MIDLINE_MINIMUM_TOP_RATIO = 0.1
/** Minimum viewport-top offset retained when a complete editor is too tall for symmetric space. */
const PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX = 20

const buildCompletedTreeWorkspace = (): Record<string, string | null> => {
  const workspace = createWorkspaceWithCollections(COMPLETED_TREE_WORKSPACE_PATH, [
    {
      folderName: COMPLETED_TREE_COLLECTION_NAME,
      displayName: COMPLETED_TREE_COLLECTION_NAME,
      prompts: Array.from({ length: COMPLETED_TREE_PROMPT_COUNT }, (_, index) => ({
        id: `completed-tree-prompt-${index}`,
        title: `Completed Tree Prompt ${index}`,
        promptText: `Completed prompt body ${index}.`,
        status: PromptStatus.Completed,
        finalizedAt: `2026-07-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`
      }))
    }
  ])
  return workspace
}

const scrollPromptTreeRowIntoView = async (
  mainWindow: any,
  testHelpers: any,
  rowSelector: string,
  hostSelector = PROMPT_TREE_HOST_SELECTOR
) => {
  const hostHeight = await testHelpers.getPromptRowHeight(hostSelector)
  const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(hostSelector)
  const maxScrollTop = Math.max(0, scrollHeight - hostHeight)
  const stepPx = Math.max(1, Math.round(hostHeight * 0.8))

  for (let scrollTopPx = 0; scrollTopPx <= maxScrollTop; scrollTopPx += stepPx) {
    await testHelpers.scrollVirtualWindowTo(hostSelector, scrollTopPx)
    if ((await mainWindow.locator(rowSelector).count()) > 0) {
      await testHelpers.scrollVirtualElementIntoView(hostSelector, rowSelector)
      return
    }
  }

  throw new Error(`Missing prompt tree row: ${rowSelector}`)
}

/** Verifies tracked navigation applies midline centering, or the given fixed bias, with fit reduction and document clamping. */
const expectRowToReachPromptCollectionPlacement = async (
  mainWindow: any,
  testHelpers: any,
  rowSelector: string,
  verticalBiasPx?: number
) => {
  await expect
    .poll(async () => {
      const [geometry, scrollTop, scrollHeight] = await Promise.all([
        mainWindow.evaluate(
          ({ hostSelector, targetSelector }) => {
            const host = document.querySelector<HTMLElement>(hostSelector)
            const target = document.querySelector<HTMLElement>(targetSelector)
            if (!host || !target) return null

            const hostRect = host.getBoundingClientRect()
            const targetRect = target.getBoundingClientRect()
            return {
              topOffsetPx: targetRect.top - hostRect.top,
              rowHeightPx: targetRect.height,
              viewportHeightPx: hostRect.height
            }
          },
          { hostSelector: PROMPT_COLLECTION_HOST_SELECTOR, targetSelector: rowSelector }
        ),
        testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR),
        testHelpers.getVirtualWindowScrollHeight(PROMPT_COLLECTION_HOST_SELECTOR)
      ])
      if (!geometry) return Number.POSITIVE_INFINITY

      /** Top offset that centers the complete measured editor row in the viewport. */
      const symmetricTopPx = (geometry.viewportHeightPx - geometry.rowHeightPx) / 2
      /** Requested top offset: the fixed bias, or midline centering held at its minimum top ratio. */
      const preferredTopPx =
        verticalBiasPx ??
        Math.max(
          geometry.viewportHeightPx * PROMPT_COLLECTION_MIDLINE_RATIO - geometry.rowHeightPx / 2,
          geometry.viewportHeightPx * PROMPT_COLLECTION_MIDLINE_MINIMUM_TOP_RATIO
        )
      /** Effective top offset after the symmetric fit and the minimum top offset. */
      const effectiveTopPx = Math.max(
        PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX,
        Math.min(preferredTopPx, symmetricTopPx)
      )
      /** Absolute row offset reconstructed from its current viewport geometry. */
      const rowOffsetPx = scrollTop + geometry.topOffsetPx
      /** Maximum virtual scroll position used by document-boundary clamping. */
      const maxScrollTopPx = Math.max(0, scrollHeight - geometry.viewportHeightPx)
      /** Expected clamped scroll position for the effective top offset. */
      const expectedScrollTopPx = Math.min(
        Math.max(0, rowOffsetPx - effectiveTopPx),
        maxScrollTopPx
      )
      /** Expected viewport-relative row top after boundary clamping. */
      const expectedTopOffsetPx = rowOffsetPx - expectedScrollTopPx
      return Math.abs(geometry.topOffsetPx - expectedTopOffsetPx)
    })
    .toBeLessThanOrEqual(2)
}

/** Verifies category navigation uses the shared tracked-bias fit behavior at 80px. */
const expectRowToReachPromptCollectionCategoryBias = async (
  mainWindow: any,
  testHelpers: any,
  rowSelector: string
) => {
  await expectRowToReachPromptCollectionPlacement(
    mainWindow,
    testHelpers,
    rowSelector,
    PROMPT_COLLECTION_CATEGORY_VERTICAL_BIAS_PX
  )
}

const scrollPromptCollectionRowAwayFromMidline = async (
  mainWindow: any,
  testHelpers: any,
  rowSelector: string
) => {
  const hostHeight = await testHelpers.getPromptRowHeight(PROMPT_COLLECTION_HOST_SELECTOR)
  const scrollHeight = await testHelpers.getVirtualWindowScrollHeight(PROMPT_COLLECTION_HOST_SELECTOR)
  const maxScrollTop = Math.max(0, scrollHeight - hostHeight)

  for (const scrollTopPx of [0, maxScrollTop]) {
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, scrollTopPx)
    const crossesMidline = await mainWindow.evaluate(
      ({ hostSelector, targetSelector, midlineRatio }) => {
        const host = document.querySelector<HTMLElement>(hostSelector)
        const target = document.querySelector<HTMLElement>(targetSelector)
        if (!host || !target) return false

        const hostRect = host.getBoundingClientRect()
        const targetRect = target.getBoundingClientRect()
        const midline = hostRect.top + hostRect.height * midlineRatio
        return targetRect.top <= midline + 1 && targetRect.bottom >= midline - 1
      },
      {
        hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
        targetSelector: rowSelector,
        midlineRatio: PROMPT_COLLECTION_MIDLINE_RATIO
      }
    )
    if (!crossesMidline) return
  }

  throw new Error(`Could not scroll prompt-collection row away from the midline: ${rowSelector}`)
}

describe('Prompt collection prompt tree', () => {
  test('highlights the full editor rail on every prompt click while status accents stay steady', async ({
    testSetup
  }) => {
    /** Sample prompt exposes persistent status colors and all three rail controls. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'sample' }
    })
    await testHelpers.navigateToPromptCollections(SAMPLE_COLLECTION_NAME)
    /** Tree selection triggers the editor rail animation. */
    const promptTreeRow = mainWindow.locator(samplePromptTreeRowSelector)
    /** Editor card containing the rail and persistent title accent. */
    const editor = mainWindow.locator(promptEditorSelector(SAMPLE_PROMPT_ID))
    /** Both status accents must keep their warning color throughout navigation. */
    const indicators = [
      promptTreeRow.locator('..').locator('[data-testid="prompt-tree-status-indicator"]'),
      editor.locator('[data-testid="prompt-title-status-indicator"]')
    ]
    await editor.locator('[data-testid="prompt-status-pill"]').click()
    await mainWindow.locator('[data-testid="prompt-status-option-in-progress"]').click()
    /** Persistent colors captured before the navigation animation starts. */
    const normalColors = await Promise.all(
      indicators.map((indicator) => indicator.evaluate((element) => getComputedStyle(element).backgroundColor))
    )
    /** Single animated background behind the full-height drag handle. */
    const highlight = editor.locator('[data-testid="prompt-sidebar-highlight"]')
    await promptTreeRow.click()
    await expect(highlight).toHaveAttribute('data-navigation-highlight', 'true')
    /** Browser-observed animation verifies muted violet and all three requested timing phases. */
    const animation = await readPromptNavigationHighlightAnimation(highlight)
    expect(animation).toEqual({
      durationMs: 1000,
      keyframeTimesMs: [0, 50, 550, 1000],
      holdColor: animation.accentColor,
      accentColor: animation.accentColor,
      finalKeyframeColor: animation.normalColor,
      normalColor: animation.normalColor
    })
    /** Accents retain their rendered colors and have no attached animation. */
    for (const [index, indicator] of indicators.entries()) {
      expect(await indicator.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(normalColors[index])
      expect(await indicator.evaluate((element) => element.getAnimations().length)).toBe(0)
    }
    /** Background bounds cover the full-height drag handle. */
    const highlightBounds = await highlight.boundingBox()
    expect(highlightBounds).not.toBeNull()
    /** Each control must fit inside the full-height highlight with a 1px border tolerance. */
    for (const testId of ['prompt-drag-handle']) {
      await expect(editor.locator(`[data-testid="${testId}"]`)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      /** Rendered control bounds verify the complete button area receives the wash. */
      const bounds = await editor.locator(`[data-testid="${testId}"]`).boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(highlightBounds!.x - 1)
      expect(bounds!.y).toBeGreaterThanOrEqual(highlightBounds!.y - 1)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(highlightBounds!.x + highlightBounds!.width + 1)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(highlightBounds!.y + highlightBounds!.height + 1)
    }
    // Start a fresh pulse and mark its live layer immediately before a rapid repeat click.
    await promptTreeRow.click()
    await highlight.evaluate((element) => element.setAttribute('data-test-instance', 'original'))
    await promptTreeRow.click()
    await expect(highlight).not.toHaveAttribute('data-test-instance', 'original')
    await expect(highlight).toHaveAttribute('data-navigation-highlight', 'true')
    /** A repeat click must attach a fresh animation even if the earlier pulse already ended. */
    const replayAnimation = await readPromptNavigationHighlightAnimation(highlight)
    expect(replayAnimation.durationMs).toBe(1000)
    expect(replayAnimation.holdColor).toBe(replayAnimation.accentColor)
    await expect(highlight).not.toHaveAttribute('data-navigation-highlight', 'true')
  })

  test('renders categories and persists prompt tree expansion state', async ({
    electronApp,
    testSetup
  }) => {
    const workspaceId = createDeterministicId(CATEGORIES_WORKSPACE_PATH)
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })
    const collectionOverviewButton = mainWindow.locator(SIDEBAR_COLLECTION_OVERVIEW_BUTTON_SELECTOR)
    await expect(mainWindow.locator('[data-testid="prompt-tree-collection"]')).toHaveCount(0)
    await expect(collectionOverviewButton).not.toHaveAttribute('data-active', 'true')
    await expect(collectionOverviewButton).toHaveCSS('border-top-style', 'none')
    const collectionOverviewButtonBox = await collectionOverviewButton.boundingBox()
    const collectionRootIconBox = await collectionOverviewButton.locator('svg').boundingBox()
    expect(collectionOverviewButtonBox?.width).toBe(36)
    expect(collectionOverviewButtonBox?.height).toBe(36)
    expect(collectionRootIconBox?.width).toBe(20)
    expect(collectionRootIconBox?.height).toBe(20)
    expect(
      await mainWindow
        .locator('.cthulhuSidebarPromptSectionActions .cthulhuUiIconButton')
        .evaluateAll((buttons) =>
          buttons.every((button) => {
            const buttonBox = button.getBoundingClientRect()
            const iconBox = button.querySelector('svg')?.getBoundingClientRect()
            return (
              buttonBox.width === 36 &&
              buttonBox.height === 36 &&
              iconBox?.width === 20 &&
              iconBox.height === 20
            )
          })
        )
    ).toBe(true)
    expect(
      await mainWindow
        .locator('.cthulhuSidebarPromptSectionActions .cthulhuUiIconButton')
        .evaluateAll((buttons) =>
          buttons.every((button) => button.getAttribute('data-borderless') === 'true')
        )
    ).toBe(true)
    expect(
      await mainWindow
        .locator('.cthulhuSidebarPromptSectionActions .cthulhuUiIconButton')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-testid')))
    ).toEqual([
      'sidebar-collection-overview-button',
      'toggle-completed-prompts-button',
      'toggle-archived-prompts-button',
      'toggle-all-categories-button',
      'selected-prompt-collection-actions-button'
    ])
    const promptSectionAlignment = await mainWindow
      .locator('.cthulhuSidebarPromptSectionHeader')
      .evaluate((header) => {
        const actions = header.querySelector<HTMLElement>('.cthulhuSidebarPromptSectionActions')
        if (!actions) return null
        const headerBox = header.getBoundingClientRect()
        const actionsBox = actions.getBoundingClientRect()
        return actionsBox.left + actionsBox.width / 2 - (headerBox.left + headerBox.width / 2)
      })
    expect(promptSectionAlignment).not.toBeNull()
    expect(Math.abs(promptSectionAlignment!)).toBeLessThanOrEqual(1)
    await expect(mainWindow.locator('.cthulhuSidebarPromptSectionTitle')).toHaveCount(0)
    await mainWindow.locator('[data-testid="prompt-collection-completed-filter"]').click()
    await expect(collectionOverviewButton).not.toHaveAttribute('data-active', 'true')
    await expect(
      mainWindow.locator('[data-testid="toggle-completed-prompts-button"]')
    ).toHaveAttribute('data-active', 'true')
    await mainWindow.locator('[data-testid="prompt-collection-active-filter"]').click()
    await expect(mainWindow.locator(MAIN_ROOT_DUPLICATE_CATEGORY_TOGGLE)).toHaveCount(0)
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'true')
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')).toBeVisible()
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toBeVisible()
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-after"]')).toBeVisible()

    const treeOrder = await mainWindow
      .locator(
        [
          '[data-testid="prompt-tree-active-prompt-base-before"]',
          '[data-testid="prompt-tree-active-prompt-base-after"]',
          '[data-testid="prompt-tree-active-category-toggle-button-Category"]',
          '[data-testid="prompt-tree-active-prompt-category-prompt"]'
        ].join(', ')
      )
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')))
    expect(treeOrder).toEqual([
      'prompt-tree-active-prompt-base-before',
      'prompt-tree-active-prompt-base-after',
      'prompt-tree-active-category-toggle-button-Category',
      'prompt-tree-active-prompt-category-prompt'
    ])

    /** Full virtual height used to move the collection header away before sidebar navigation. */
    const promptCollectionScrollHeightPx = await testHelpers.getVirtualWindowScrollHeight(
      PROMPT_COLLECTION_HOST_SELECTOR
    )
    await testHelpers.scrollVirtualWindowTo(
      PROMPT_COLLECTION_HOST_SELECTOR,
      promptCollectionScrollHeightPx
    )
    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR))
      .toBeGreaterThan(0)
    await collectionOverviewButton.click()
    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR))
      .toBe(0)

    const indentation = await mainWindow.evaluate(
      ({ categorySelector, categoryPromptSelector }) => {
        const basePromptLabel = document
          .querySelector<HTMLElement>('[data-testid="prompt-tree-active-prompt-base-before"]')
          ?.querySelector<HTMLElement>('.sidebarPromptTreeSettingsLabel')
        const categoryRow = document.querySelector<HTMLElement>(categorySelector)
        const categoryChevron = categoryRow?.querySelector<HTMLElement>(
          '.sidebarPromptTreeChevronWrap'
        )
        const categoryPromptLabel = document
          .querySelector<HTMLElement>(categoryPromptSelector)
          ?.querySelector<HTMLElement>('.sidebarPromptTreeSettingsLabel')

        if (
          !basePromptLabel ||
          !categoryRow ||
          !categoryChevron ||
          !categoryPromptLabel
        ) {
          return null
        }

        return {
          basePromptLabelLeft: Math.round(basePromptLabel.getBoundingClientRect().left),
          categoryHasGutter: Boolean(categoryRow.querySelector('.sidebarPromptTreeGutter')),
          categoryPromptLabelLeft: Math.round(categoryPromptLabel.getBoundingClientRect().left)
        }
      },
      {
        categorySelector: CATEGORY_TOGGLE,
        categoryPromptSelector: '[data-testid="prompt-tree-active-prompt-category-prompt"]'
      }
    )
    expect(indentation).not.toBeNull()
    expect(indentation!.categoryHasGutter).toBe(false)
    expect(indentation!.categoryPromptLabelLeft).toBeGreaterThan(indentation!.basePromptLabelLeft + 2)

    await scrollPromptCollectionRowAwayFromMidline(
      mainWindow,
      testHelpers,
      '[data-testid="prompt-editor-category-prompt"]'
    )
    await mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]').click()
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toHaveAttribute('data-row-state', 'active')
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      '[data-testid="prompt-editor-category-prompt"]'
    )
    await expect(mainWindow.locator(selectedCollectionTitleSelector)).toContainText('Main')
    await expect
      .poll(async () => {
        const persisted = await readTabSession(electronApp, workspaceId)
        return persisted.user?.tabs[0].collectionId
      })
      .toBe(CATEGORIES_MAIN_COLLECTION_ID)

    await testHelpers.navigateToHomeScreen()
    await expect
      .poll(
        async () => {
          const persisted = await readCollectionView(electronApp, workspaceId)
          return persisted?.selectedEntryId
        },
        { timeout: 15000 }
      )
      .toBe('category-prompt')
    await testHelpers.navigateToPromptCollections('Main')
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      '[data-testid="prompt-editor-category-prompt"]'
    )

    await expect(mainWindow.locator(CATEGORY_CONTENT_TOGGLE)).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    await mainWindow.locator(CATEGORY_CONTENT_TOGGLE).click()
    await expect(mainWindow.locator(CATEGORY_CONTENT_TOGGLE)).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    await mainWindow.locator(CATEGORY_TOGGLE).click()
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'false')
    await scrollPromptCollectionRowAwayFromMidline(mainWindow, testHelpers, CATEGORY_EDITOR)
    await mainWindow.locator(CATEGORY_TOGGLE).click({ button: 'right' })
    await expect(mainWindow.locator(CATEGORY_OPEN_MENU_ITEM)).toBeVisible()
    await mainWindow.locator(CATEGORY_OPEN_MENU_ITEM).click()
    await expect(mainWindow.locator(selectedCollectionTitleSelector)).toContainText('Main')
    await expectRowToReachPromptCollectionCategoryBias(mainWindow, testHelpers, CATEGORY_EDITOR)
    await expect(mainWindow.locator(CATEGORY_CONTENT_TOGGLE)).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'true')

    await scrollPromptCollectionRowAwayFromMidline(mainWindow, testHelpers, CATEGORY_EDITOR)
    await mainWindow.locator(CATEGORY_TOGGLE).hover()
    await expect(
      mainWindow.locator('[data-testid^="prompt-tree-active-category-options-button-"]')
    ).toHaveCount(0)
    // Captures an ordinary point inside the row instead of either hover action.
    const categoryToggleBox = await mainWindow.locator(CATEGORY_TOGGLE).boundingBox()
    expect(categoryToggleBox).not.toBeNull()
    // Anchors the expected popup position to the right-click coordinates and cursor gap.
    const rowContextMenuPoint = {
      x: categoryToggleBox!.x + categoryToggleBox!.width / 2,
      y: categoryToggleBox!.y + categoryToggleBox!.height / 2
    }
    const contextMenuCursorGap = 4
    await mainWindow.mouse.click(rowContextMenuPoint.x, rowContextMenuPoint.y, { button: 'right' })
    await expect(mainWindow.locator(CATEGORY_SETTINGS_MENU_ITEM)).toBeVisible()
    // Reads the rendered popup geometry to verify cursor-relative placement.
    const rowContextMenuBox = await mainWindow
      .locator(CATEGORY_SETTINGS_MENU_ITEM)
      .locator('xpath=ancestor::*[@role="menu"]')
      .boundingBox()
    expect(rowContextMenuBox).not.toBeNull()
    expect(
      Math.abs(rowContextMenuBox!.x - rowContextMenuPoint.x - contextMenuCursorGap)
    ).toBeLessThanOrEqual(2)
    await mainWindow.locator(SELECTED_PROMPT_COLLECTION_ACTIONS_BUTTON).focus()
    await mainWindow.keyboard.press('Enter')
    await expect(mainWindow.locator(CATEGORY_SETTINGS_MENU_ITEM)).toHaveCount(0)
    await expect(mainWindow.locator(DELETE_SELECTED_PROMPT_COLLECTION_MENU_ITEM)).toBeVisible()
    await mainWindow.keyboard.press('Escape')
    await mainWindow.locator(CATEGORY_TOGGLE).focus()
    await mainWindow.keyboard.press('Shift+F10')
    await expect(mainWindow.locator(CATEGORY_SETTINGS_MENU_ITEM)).toHaveCount(0)
    await mainWindow.locator(CATEGORY_ADD_TO_TOP_BUTTON).click({ button: 'right' })
    await expect(mainWindow.locator(CATEGORY_SETTINGS_MENU_ITEM)).toBeVisible()
    await mainWindow.locator(CATEGORY_SETTINGS_MENU_ITEM).click()
    await expect(mainWindow.getByRole('dialog', { name: 'Manage Categories' })).toBeVisible()
    await expect(mainWindow.locator('[data-testid="manage-category-name-input"]')).toHaveValue(
      'Category'
    )
    await mainWindow.locator('[data-testid="manage-categories-close-button"]').click()

    await mainWindow.locator(CATEGORY_TOGGLE).hover()
    await expect(mainWindow.locator(CATEGORY_ADD_TO_TOP_BUTTON)).toBeVisible()
    await expect(mainWindow.locator(CATEGORY_ADD_TO_TOP_BUTTON).locator('svg')).toHaveClass(
      /lucide-plus/
    )
    await expect(mainWindow.locator(CATEGORY_ADD_TO_TOP_BUTTON)).toHaveAttribute(
      'aria-label',
      'Add Task to top of category Category'
    )
    await mainWindow.locator(CATEGORY_ADD_TO_TOP_BUTTON).click()
    /** Newly placed editor identified by its generated untitled-prompt placeholder. */
    const createdEditor = mainWindow
      .locator(PROMPT_EDITOR_PREFIX_SELECTOR)
      .filter({ has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Task"]`) })
    await expect(createdEditor).toHaveCount(1)
    /** Stable generated ID used to compare the category's resulting tree order. */
    const createdPromptId = (await createdEditor.getAttribute('data-testid'))!.replace(
      'prompt-editor-',
      ''
    )
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(createdPromptId)))
      .toBe(true)
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      promptEditorSelector(createdPromptId)
    )
    /** Category prompt IDs in current tree order after adding at its top boundary. */
    const categoryPromptOrder = await mainWindow
      .locator(
        `[data-testid="prompt-tree-active-prompt-${createdPromptId}"], [data-testid="prompt-tree-active-prompt-category-prompt"]`
      )
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')))
    expect(categoryPromptOrder).toEqual([
      `prompt-tree-active-prompt-${createdPromptId}`,
      'prompt-tree-active-prompt-category-prompt'
    ])

    await mainWindow.locator(CATEGORY_TOGGLE).click()
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'false')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toHaveCount(0)
    await expect
      .poll(
        async () => {
          const persisted = await readCollectionView(electronApp, workspaceId)
          return persisted?.owners[CATEGORY_ID]?.treeIsExpanded
        },
        { timeout: 15000 }
      )
      .toBe(false)

    await expect(mainWindow.locator(TOGGLE_ALL_CATEGORIES_BUTTON)).toHaveAttribute(
      'aria-label',
      'Expand All Categories'
    )
    await mainWindow.locator(TOGGLE_ALL_CATEGORIES_BUTTON).click()
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'true')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toBeVisible()
    await expect
      .poll(
        async () => {
          const persisted = await readCollectionView(electronApp, workspaceId)
          const categoryEntry = persisted?.owners[CATEGORY_ID]
          return categoryEntry?.treeIsExpanded
        },
        { timeout: 15000 }
      )
      .toBe(true)
  })

  // Covers empty-state visibility, keyboard creation, and status-specific emptiness.
  test('creates a prompt from an expanded empty category and restores its action after completion', async ({
    testSetup
  }) => {
    /** Existing fixture includes both a populated category and an empty category. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories-ui' }
    })
    await testHelpers.navigateToPromptCollections('Hierarchy')
    /** Empty category header and its indented creation action. */
    const toggle = mainWindow.getByTestId('prompt-tree-active-category-toggle-button-Empty')
    /** Button under the empty category, absent under the populated Primary category. */
    const action = mainWindow.getByTestId('prompt-tree-active-category-empty-action-Empty')
    await expect(action).toHaveText('Category is empty. Click to add.')
    await expect(action).toHaveCSS('font-size', '14px')
    await expect(mainWindow.getByTestId('prompt-tree-active-category-empty-action-Primary')).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(action).toHaveCount(0)
    await toggle.click()
    await expect(action).toBeVisible()
    await action.focus()
    await mainWindow.keyboard.press('Enter')

    /** Newly created editor proves the inline action follows normal category creation. */
    const editor = mainWindow.locator(PROMPT_EDITOR_PREFIX_SELECTOR).filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Task"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated ID connects the focused editor with its replacement tree row. */
    const promptId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect.poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(promptId))).toBe(true)
    await expect(action).toHaveCount(0)
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toBeVisible()
    // Creation holds sidebar selection after Monaco hydrates and receives focus.
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toHaveAttribute('aria-current', 'true')
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toHaveCount(0)
    await toggle.click()
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toBeVisible()

    await editor.getByTestId('prompt-status-more-options-button').click()
    await mainWindow.getByTestId('prompt-status-option-completed').click()
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toHaveCount(0)
    await expect(action).toBeVisible()
  })

  // Verifies the collection ghost action creates, selects, and focuses uncategorized content.
  test('creates and focuses a prompt from an empty Active status action', async ({ testSetup }) => {
    testSetup.setWorkspaceFixtures(buildCompletedTreeWorkspace())
    testSetup.selectWorkspaceFixture(COMPLETED_TREE_WORKSPACE_PATH)

    /** Window and navigation helpers for a collection whose prompts are all Completed. */
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    await testHelpers.setupWorkspaceViaUI()
    await testHelpers.navigateToPromptCollections(COMPLETED_TREE_COLLECTION_NAME)
    await mainWindow.locator('[data-testid="prompt-collection-completed-filter"]').click()

    /** Active ghost action that creates the first uncategorized prompt. */
    const action = mainWindow.locator('[data-testid="prompt-tree-active-empty-status"]')
    await expect(action).toHaveText('No active tasks. Click to add.')
    await expect(action).toHaveCSS('font-size', '14px')
    /** Unindented shared row geometry used by a status-level action. */
    const actionRow = action.locator('..').locator('..')
    await expect(actionRow).toHaveClass(/sidebarPromptTreeInlineActionRow/)
    await expect(actionRow).toHaveCSS('height', '24px')
    await expect(actionRow.locator('.sidebarPromptTreeGutter')).toHaveCount(0)
    await action.click()

    await expect(mainWindow.locator('[data-testid="prompt-collection-active-filter"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    /** Newly created editor proves the status action follows normal collection creation. */
    const editor = mainWindow.locator(PROMPT_EDITOR_PREFIX_SELECTOR).filter({
      has: mainWindow.locator(`${PROMPT_TITLE_SELECTOR}[placeholder^="New Task"]`)
    })
    await expect(editor).toHaveCount(1)
    /** Generated identity connects the focused editor with its new Active tree row. */
    const promptId = (await editor.getAttribute('data-testid'))!.replace('prompt-editor-', '')
    await expect
      .poll(() => isMonacoEditorFocused(mainWindow, promptEditorSelector(promptId)))
      .toBe(true)
    await expect(mainWindow.getByTestId(`prompt-tree-active-prompt-${promptId}`)).toBeVisible()
  })

  test('shows category add-to-top only in the Active tree', async ({ testSetup }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories-ui' }
    })
    expect(workspaceSetupResult!.workspaceReady).toBe(true)
    await testHelpers.navigateToPromptCollections('Hierarchy')
    await mainWindow.locator('[data-testid="toggle-completed-prompts-button"]').click()

    /** Active and Completed accordion collections used to scope status-tree actions. */
    const activeTree = mainWindow.locator(
      '[data-testid="sidebar-prompt-status-accordion-content-active"]'
    )
    const completedTree = mainWindow.locator(
      '[data-testid="sidebar-prompt-status-accordion-content-completed"]'
    )
    /** Primary category add action rendered only by the Active status tree. */
    const categoryAddSelector =
      '[data-testid="prompt-tree-active-category-add-to-top-button-Primary"]'

    await expect(activeTree.locator(categoryAddSelector)).toHaveCount(1)
    await expect(
      completedTree.locator('[data-testid="prompt-tree-completed-prompt-categories-ui-root-completed"]')
    ).toBeVisible()
    await expect(
      completedTree.locator('[data-testid^="prompt-tree-completed-category-add-to-top-button-"]')
    ).toHaveCount(0)
  })

  test('reduces prompt navigation top offset to 20px after a tall editor hydrates', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'long-wrapped-lines' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections(LONG_SINGLE_LINE_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    await scrollPromptTreeRowIntoView(mainWindow, testHelpers, TARGET_PROMPT_TREE_ROW_SELECTOR)
    const promptTreeButton = mainWindow.locator(TARGET_PROMPT_TREE_ROW_SELECTOR)
    await expect(promptTreeButton).toHaveText(TARGET_PROMPT_TITLE)
    await promptTreeButton.click()

    await mainWindow.waitForSelector(
      `${PROMPT_COLLECTION_HOST_SELECTOR} ${PROMPT_EDITOR_PREFIX_SELECTOR}`,
      { state: 'attached' }
    )

    // Wait until all visible Monaco placeholders are gone to ensure hydration completed.
    await mainWindow.waitForFunction(
      ({ hostSelector, placeholderSelector }) => {
        const host = document.querySelector<HTMLElement>(hostSelector)
        if (!host) return false
        return host.querySelectorAll(placeholderSelector).length === 0
      },
      {
        hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
        placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
      }
    )

    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      promptEditorSelector(TARGET_PROMPT_ID)
    )
    /** Hydrated target whose maximum editor height exceeds the available viewport. */
    const targetEditor = mainWindow.locator(promptEditorSelector(TARGET_PROMPT_ID))
    await expect
      .poll(async () => {
        /** Settled viewport and row geometry for the minimum-offset overflow case. */
        const targetGeometry = await targetEditor.evaluate((row, hostSelector) => {
          const host = document.querySelector<HTMLElement>(hostSelector)
          if (!host) return null
          const hostRect = host.getBoundingClientRect()
          const rowRect = row.getBoundingClientRect()
          return {
            topOffsetPx: rowRect.top - hostRect.top,
            bottomOverflowPx: rowRect.bottom - hostRect.bottom,
            rowHeightPx: rowRect.height,
            viewportHeightPx: hostRect.height
          }
        }, PROMPT_COLLECTION_HOST_SELECTOR)
        if (
          !targetGeometry ||
          targetGeometry.rowHeightPx <=
            targetGeometry.viewportHeightPx - PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX * 2 ||
          targetGeometry.bottomOverflowPx <= 0
        ) {
          return Number.POSITIVE_INFINITY
        }
        return Math.abs(
          targetGeometry.topOffsetPx - PROMPT_COLLECTION_MINIMUM_TOP_OFFSET_PX
        )
      })
      .toBeLessThanOrEqual(2)

    await expect(promptTreeButton).toHaveAttribute('data-row-state', 'active')
  })

  test('stops tracking a navigated prompt after category hydration', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    const promptEditor = promptEditorSelector('category-prompt')
    const promptTreeRow = mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    await scrollPromptCollectionRowAwayFromMidline(mainWindow, testHelpers, promptEditor)
    await promptTreeRow.click()
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      promptEditor
    )
    await waitForMonacoEditor(mainWindow, promptEditor)

    // Wait for every mounted viewport editor to hydrate before checking that tracking stopped.
    await mainWindow.waitForFunction(
      ({ hostSelector, placeholderSelector }) => {
        const host = document.querySelector<HTMLElement>(hostSelector)
        return host != null && host.querySelectorAll(placeholderSelector).length === 0
      },
      {
        hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
        placeholderSelector: MONACO_PLACEHOLDER_SELECTOR
      }
    )

    await focusMonacoEditor(mainWindow, promptEditor)
    await moveMonacoCursorToEnd(mainWindow, promptEditor)
    const beforeEdit = await mainWindow.locator(promptEditor).boundingBox()
    expect(beforeEdit).not.toBeNull()

    for (let index = 0; index < 8; index += 1) {
      await mainWindow.keyboard.press('Enter')
    }

    await expect
      .poll(async () => (await mainWindow.locator(promptEditor).boundingBox())?.height ?? 0)
      .toBeGreaterThan(beforeEdit!.height)
    const afterEdit = await mainWindow.locator(promptEditor).boundingBox()
    expect(afterEdit).not.toBeNull()
    expect(Math.abs(afterEdit!.y - beforeEdit!.y)).toBeLessThanOrEqual(2)
  })

  test('keeps the tree highlight on the prompt crossing the navigation midline', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'virtual' }
    })
    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    /** Short prompt far enough from both document boundaries to reach the midline. */
    const targetPromptId = 'short-30'
    /** Builds the tree row selector for one Short prompt. */
    const treeRowSelector = (promptId: string): string =>
      `[data-testid="prompt-tree-active-prompt-${promptId}"]`
    /** Scroll distance of one mouse-wheel click. */
    const wheelClickPx = 40
    await scrollPromptTreeRowIntoView(mainWindow, testHelpers, treeRowSelector(targetPromptId))
    await mainWindow.locator(treeRowSelector(targetPromptId)).click()
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      promptEditorSelector(targetPromptId)
    )

    // One wheel click down and back up must leave the clicked prompt highlighted.
    await testHelpers.scrollVirtualWindowBy(PROMPT_COLLECTION_HOST_SELECTOR, wheelClickPx)
    await testHelpers.scrollVirtualWindowBy(PROMPT_COLLECTION_HOST_SELECTOR, -wheelClickPx)
    await expect(mainWindow.locator(treeRowSelector(targetPromptId))).toHaveAttribute(
      'data-row-state',
      'active'
    )

    // Scrolling on must hand the highlight to whichever prompt the same midline enters next.
    /** Prompts that held the highlight while crossing the midline. */
    const highlightedPromptIds = new Set<string>()
    for (let wheelClick = 0; wheelClick < 8; wheelClick += 1) {
      await testHelpers.scrollVirtualWindowBy(PROMPT_COLLECTION_HOST_SELECTOR, wheelClickPx)
      /** Prompt editor crossing the midline once the scroll has painted, or null between editors. */
      const midlinePromptId = await mainWindow.evaluate(
        async ({ hostSelector, editorSelector, midlineRatio }) => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          /** Viewport bounds that locate the midline. */
          const hostRect = document.querySelector<HTMLElement>(hostSelector)!.getBoundingClientRect()
          /** Window-relative position of the navigation midline. */
          const midlineY = hostRect.top + hostRect.height * midlineRatio
          /** Mounted prompt editor whose bounds contain the midline. */
          const editor = Array.from(document.querySelectorAll<HTMLElement>(editorSelector)).find(
            (candidate) => {
              /** Window-relative bounds of one mounted editor. */
              const rect = candidate.getBoundingClientRect()
              return rect.top <= midlineY && rect.bottom >= midlineY
            }
          )
          return editor?.dataset.testid!.replace('prompt-editor-', '') ?? null
        },
        {
          hostSelector: PROMPT_COLLECTION_HOST_SELECTOR,
          editorSelector: PROMPT_EDITOR_PREFIX_SELECTOR,
          midlineRatio: PROMPT_COLLECTION_MIDLINE_RATIO
        }
      )
      if (!midlinePromptId) continue
      highlightedPromptIds.add(midlinePromptId)
      await expect(mainWindow.locator(treeRowSelector(midlinePromptId))).toHaveAttribute(
        'data-row-state',
        'active'
      )
    }
    expect(highlightedPromptIds.size).toBeGreaterThan(1)
  })

  test('centers a completed prompt on the midline when clicking its prompt tree row', async ({ testSetup }) => {
    testSetup.setWorkspaceFixtures(buildCompletedTreeWorkspace())
    testSetup.selectWorkspaceFixture(COMPLETED_TREE_WORKSPACE_PATH)

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    await testHelpers.setupWorkspaceViaUI()
    await testHelpers.navigateToPromptCollections(COMPLETED_TREE_COLLECTION_NAME)
    await mainWindow.locator('[data-testid="prompt-collection-completed-filter"]').click()
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-empty-status"]')).toHaveText(
      'No active tasks. Click to add.'
    )
    await expect(mainWindow.locator(PROMPT_TREE_HOST_SELECTOR)).toHaveCount(0)
    await mainWindow.locator('[data-testid="prompt-collection-active-filter"]').click()
    await expect(mainWindow.locator('[data-testid="prompt-collection-active-filter"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await mainWindow.locator('[data-testid="prompt-collection-completed-filter"]').click()

    const targetTreeRow = `[data-testid="prompt-tree-completed-prompt-${COMPLETED_TREE_TARGET_PROMPT_ID}"]`
    const targetEditor = promptEditorSelector(COMPLETED_TREE_TARGET_PROMPT_ID)
    await scrollPromptTreeRowIntoView(
      mainWindow,
      testHelpers,
      targetTreeRow,
      COMPLETED_PROMPT_TREE_HOST_SELECTOR
    )
    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, 0)
    await expect(mainWindow.locator(targetEditor)).toHaveCount(0)

    await mainWindow.locator(targetTreeRow).click()

    await expect(mainWindow.locator(targetTreeRow)).toHaveAttribute('data-row-state', 'active')
    await expectRowToReachPromptCollectionPlacement(
      mainWindow,
      testHelpers,
      targetEditor
    )
  })

  test('opens selected collection deletion from a scrolled prompt tree', async ({ testSetup }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'virtual' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    await testHelpers.scrollVirtualWindowTo(PROMPT_COLLECTION_HOST_SELECTOR, SHORT_SCROLL_TARGET_PX)
    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR))
      .toBeGreaterThan(0)

    await mainWindow.locator(SELECTED_PROMPT_COLLECTION_ACTIONS_BUTTON).click()
    await expect(mainWindow.locator(DELETE_SELECTED_PROMPT_COLLECTION_MENU_ITEM)).toBeVisible()
    await mainWindow.locator(DELETE_SELECTED_PROMPT_COLLECTION_MENU_ITEM).click()
    const deleteDialog = mainWindow.locator(
      '[role="dialog"][aria-label="Delete Collection"]'
    )
    await expect(deleteDialog).toBeVisible()

    await expect
      .poll(async () => testHelpers.getElementScrollTop(PROMPT_COLLECTION_HOST_SELECTOR))
      .toBeGreaterThan(0)
    await expect(mainWindow.locator(SHORT_ROOT_DUPLICATE_CATEGORY_TOGGLE)).toHaveCount(0)
    await deleteDialog.getByRole('button', { name: 'Cancel' }).click()
  })

  test('expands collapsed prompts section when selecting a prompt in the prompt tree', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    const promptsToggle = mainWindow.locator(CATEGORY_CONTENT_TOGGLE)
    await promptsToggle.click()
    await expect(promptsToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(mainWindow.locator(promptEditorSelector('category-prompt'))).toHaveCount(0)

    await mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]').click()

    await expect(promptsToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(mainWindow.locator(promptEditorSelector('category-prompt'))).toBeVisible()
  })

  test('updates prompt tree title while typing in title input', async ({ testSetup }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'sample' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections(SAMPLE_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    const titleInput = mainWindow.locator(samplePromptTitleSelector)
    const promptTreeRow = mainWindow.locator(samplePromptTreeRowSelector)

    await titleInput.waitFor({ state: 'visible' })
    await expect(promptTreeRow).toBeVisible()

    await titleInput.click()
    await mainWindow.keyboard.press('Control+A')
    await mainWindow.keyboard.press('Backspace')

    await mainWindow.keyboard.type('Live', { delay: 20 })
    await expect(promptTreeRow).toContainText('Live')

    const nextTitle = 'Live prompt title sync'
    await mainWindow.keyboard.type(' prompt title sync', { delay: 20 })
    await expect(promptTreeRow).toContainText(nextTitle)
  })

  test('shows every prompt in the selected collection', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'virtual' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections(SHORT_COLLECTION_NAME)
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-short-5"]')).toBeVisible()
    await scrollPromptTreeRowIntoView(
      mainWindow,
      testHelpers,
      '[data-testid="prompt-tree-active-prompt-short-60"]'
    )
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-short-60"]')).toBeVisible()
  })

  test('omits the root row and reduces direct entry indentation', async ({ testSetup }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    await expect(mainWindow.locator(MAIN_ROOT_DUPLICATE_CATEGORY_TOGGLE)).toHaveCount(0)
    const basePrompt = mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')
    const category = mainWindow.locator(CATEGORY_TOGGLE)
    const categoryPrompt = mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    await expect(basePrompt).toBeVisible()
    await expect(category).toBeVisible()
    await expect(categoryPrompt).toBeVisible()

    await expect(basePrompt.locator('[data-indent-guide-line]')).toHaveCount(0)
    await expect(category.locator('.sidebarPromptTreeGutter')).toHaveCount(0)
    await expect(categoryPrompt.locator('[data-indent-guide-line]')).toHaveCount(1)

    const categoryRowTreatment = await category.evaluate((button) => {
      const chevron = button.querySelector<HTMLElement>('.sidebarPromptTreeChevronWrap')
      const categoryIcon = button.querySelector<SVGElement>('.sidebarPromptTreeCategoryIcon')
      const label = button.querySelector<HTMLElement>('.sidebarPromptTreeCategoryLabel')
      if (!chevron || !categoryIcon || !label) return null

      const buttonRect = button.getBoundingClientRect()
      const chevronRect = chevron.getBoundingClientRect()
      const categoryIconRect = categoryIcon.getBoundingClientRect()
      const labelRect = label.getBoundingClientRect()
      const labelStyle = getComputedStyle(label)
      return {
        chevronInsetPx: chevronRect.left - buttonRect.left,
        categoryIconOffsetPx: categoryIconRect.left - chevronRect.left,
        labelOffsetPx: labelRect.left - categoryIconRect.left,
        categoryIconWidthPx: categoryIconRect.width,
        labelFontSize: labelStyle.fontSize,
        labelFontWeight: labelStyle.fontWeight
      }
    })

    expect(categoryRowTreatment).not.toBeNull()
    expect(Math.abs(categoryRowTreatment!.chevronInsetPx - 6)).toBeLessThanOrEqual(1)
    expect(Math.abs(categoryRowTreatment!.categoryIconOffsetPx - 32)).toBeLessThanOrEqual(1)
    expect(Math.abs(categoryRowTreatment!.labelOffsetPx - 26)).toBeLessThanOrEqual(1)
    expect(Math.abs(categoryRowTreatment!.categoryIconWidthPx - 16)).toBeLessThanOrEqual(1)
    expect(categoryRowTreatment!.labelFontSize).toBe('14px')
    expect(categoryRowTreatment!.labelFontWeight).toBe('400')
  })

  test('uses the category action space only while category actions are visible', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    const categoryToggle = mainWindow.locator(CATEGORY_TOGGLE)
    const categoryLabel = categoryToggle.locator('.sidebarPromptTreeCategoryLabel')
    const categoryActions = mainWindow.locator(
      '[data-testid="prompt-tree-active-category-add-to-top-button-Category"]'
    )
    const readRoundedLabelWidth = async (): Promise<number> =>
      categoryLabel.evaluate((label) => Math.round(label.getBoundingClientRect().width))

    await mainWindow.mouse.move(0, 0)
    await expect(categoryActions).toBeHidden()
    const restingLabelWidth = await readRoundedLabelWidth()

    await categoryToggle.hover()
    await expect(categoryActions).toBeVisible()
    const hoveredLabelWidth = await readRoundedLabelWidth()
    const categoryToggleBox = await categoryToggle.boundingBox()
    const categoryActionsBox = await categoryActions.boundingBox()

    expect(Math.abs(restingLabelWidth - hoveredLabelWidth - 44)).toBeLessThanOrEqual(1)
    expect(categoryToggleBox).not.toBeNull()
    expect(categoryActionsBox).not.toBeNull()
    const categoryActionsRightInset =
      categoryToggleBox!.x +
      categoryToggleBox!.width -
      categoryActionsBox!.x -
      categoryActionsBox!.width
    expect(Math.abs(categoryActionsRightInset - 14)).toBeLessThanOrEqual(1)

    await mainWindow.mouse.move(0, 0)
    await expect(categoryActions).toBeHidden()
    await expect.poll(readRoundedLabelWidth).toBe(restingLabelWidth)
  })

  test('selects prompt rows and toggles category rows from the left gutter', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    const promptRow = mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')
    const categoryToggle = mainWindow.locator(CATEGORY_TOGGLE)
    await expect(promptRow).toBeVisible()
    await expect(categoryToggle).toHaveAttribute('aria-expanded', 'true')

    const promptBox = await promptRow.boundingBox()
    if (!promptBox) {
      throw new Error('Missing prompt tree gutter click geometry')
    }
    await mainWindow.mouse.click(promptBox.x + 8, promptBox.y + promptBox.height / 2)
    await expect(promptRow).toHaveAttribute('data-row-state', 'active')

    const categoryBox = await categoryToggle.boundingBox()
    if (!categoryBox) {
      throw new Error('Missing prompt tree category edge click geometry')
    }
    await mainWindow.mouse.click(categoryBox.x + 2, categoryBox.y + categoryBox.height / 2)
    await expect(categoryToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toHaveCount(0)
    await expect(promptRow).toBeVisible()
  })

  test('does not select prompt tree text when dragging from between rows', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    const firstPrompt = mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')
    const category = mainWindow.locator(CATEGORY_TOGGLE)
    await expect(firstPrompt).toBeVisible()
    await expect(category).toBeVisible()

    const firstPromptBox = await firstPrompt.boundingBox()
    const categoryBox = await category.boundingBox()
    if (!firstPromptBox || !categoryBox) {
      throw new Error('Missing prompt tree row-gap drag geometry')
    }

    const gapY = (firstPromptBox.y + firstPromptBox.height + categoryBox.y) / 2
    await mainWindow.mouse.move(firstPromptBox.x + firstPromptBox.width / 2, gapY)
    await mainWindow.mouse.down()
    await mainWindow.mouse.move(
      categoryBox.x + categoryBox.width - 24,
      categoryBox.y + categoryBox.height / 2,
      { steps: 4 }
    )
    await mainWindow.mouse.up()

    await expect
      .poll(() => mainWindow.evaluate(() => window.getSelection()?.toString() ?? ''))
      .toBe('')
  })

  test('keeps root prompt rows visible when a category is collapsed', async ({
    testSetup
  }) => {
    const { mainWindow, testHelpers, workspaceSetupResult } = await testSetup.setupAndStart({
      workspace: { scenario: 'categories' }
    })

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Main')
    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'true')
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')).toBeVisible()

    await mainWindow.locator(CATEGORY_TOGGLE).click()

    await expect(mainWindow.locator(CATEGORY_TOGGLE)).toHaveAttribute('aria-expanded', 'false')
    await expect(
      mainWindow.locator('[data-testid="prompt-tree-active-prompt-category-prompt"]')
    ).toHaveCount(0)
    await expect(mainWindow.locator('[data-testid="prompt-tree-active-prompt-base-before"]')).toBeVisible()
    await expect(mainWindow.locator('[data-testid="prompt-editor-base-before"]')).toBeAttached()
  })

  test('keeps placeholder fallback numbering for unopened collections with blank titles', async ({
    testSetup
  }) => {
    testSetup.setWorkspaceFixtures(
      createWorkspaceWithCollections(UNOPENED_UNTITLED_WORKSPACE_PATH, [
        {
          folderName: 'Loaded',
          displayName: LOADED_COLLECTION_NAME,
          prompts: [
            {
              id: 'loaded-1',
              title: 'Loaded prompt',
              promptText: 'Loaded collection prompt'
            }
          ]
        },
        {
          folderName: 'UnopenedUntitled',
          displayName: 'Unopened Untitled',
          prompts: [
            {
              id: 'unopened-1',
              title: '',
              promptText: 'First unopened untitled prompt'
            },
            {
              id: 'unopened-2',
              title: '',
              promptText: 'Second unopened untitled prompt'
            }
          ]
        }
      ])
    )
    testSetup.selectWorkspaceFixture(UNOPENED_UNTITLED_WORKSPACE_PATH)

    const { mainWindow, testHelpers } = await testSetup.setupAndStart({
      workspace: { scenario: 'none' }
    })
    const workspaceSetupResult = await testHelpers.setupWorkspaceViaUI()

    expect(workspaceSetupResult!.workspaceReady).toBe(true)

    await testHelpers.navigateToPromptCollections('Unopened Untitled')
    await mainWindow.waitForSelector(PROMPT_COLLECTION_HOST_SELECTOR, { state: 'attached' })
    await mainWindow.waitForSelector(PROMPT_TREE_HOST_SELECTOR, { state: 'attached' })

    await expect(mainWindow.locator(UNOPENED_COLLECTION_PROMPT_1_SELECTOR)).toHaveText('New Task')
    await expect(mainWindow.locator(UNOPENED_COLLECTION_PROMPT_2_SELECTOR)).toHaveText('New Task 1')
  })
})
