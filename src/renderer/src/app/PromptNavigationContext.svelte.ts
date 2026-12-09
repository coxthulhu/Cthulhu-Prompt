import { getContext, setContext } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import {
  createConsumableRequestCoordinator,
  type ConsumableRequest,
  type ConsumableRequestCoordinator
} from '@renderer/common/consumableRequestCoordinator.svelte.ts'

const PROMPT_NAVIGATION_CONTEXT = Symbol('prompt-navigation')
/** Full tree-navigation highlight duration: 50ms transition, 500ms hold, and 450ms fade. */
const PROMPT_NAVIGATION_HIGHLIGHT_DURATION_MS = 1000

/** Selectable row identities within one prompt-collection screen. */
export type PromptNavigationRow = 'collection-header' | 'category-details' | `prompt:${string}`
export const promptIdToPromptNavigationRow = (promptId: string): PromptNavigationRow =>
  `prompt:${promptId}`

export type PromptNavigationSource =
  | 'tree-click'
  /** Holds a prompt or instruction set selected by editing or activating its controls. */
  | 'editor-interaction'
  | 'category-open'
  | 'restore'
  | 'restore-hold'
  | 'scroll-follow'
  | 'find'
  | 'header'
  | 'prompt-create'
  | 'prompt-divider-create'
  | 'prompt-tree-create'
  | 'prompt-move'
  | 'category-move'

type PromptNavigationState = {
  screenCollectionId: string | null
  contentOwnerId: string | null
  selectedRow: PromptNavigationRow | null
  selectionSource: PromptNavigationSource | null
  /** Latest prompt-tree click that should highlight the matching editor sidebar rail. */
  navigationHighlight: PromptNavigationHighlight | null
}

/** Replay identity for one prompt selected directly from the prompt tree. */
export type PromptNavigationHighlight = {
  /** Prompt or instruction set selected by the tree click. */
  promptId: string
  /** Generation changed on every click so an active prompt can replay its highlight. */
  generation: number
}

export type PromptNavigationTarget = {
  screenCollectionId: string
  contentOwnerId: string
  row: PromptNavigationRow
}

export type PromptContentExpansionRequest = PromptNavigationTarget & {
  /** Whether category navigation must expose the category's prompt/instruction set content. */
  expandContent: boolean
}

// Defines non-biased placement modes for content navigation in the prompt-collection viewport.
export type PromptContentRevealScrollType = 'midline' | 'minimal'

/** Configurable placement requested for one prompt-collection content reveal. */
export type PromptContentRevealPlacement =
  | { scrollType: PromptContentRevealScrollType }
  | { scrollType: 'vertical-bias'; verticalBiasPx: number }

export type PromptContentRevealRequest = PromptNavigationTarget & PromptContentRevealPlacement

export type PromptFocusRequest = {
  screenCollectionId: string
  promptId: string
  /** Element focused when creation queued this request; focus elsewhere means the user moved on. */
  focusedElement: Element | null
}

export type PromptTreeExpansionRequest = PromptNavigationTarget & {
  expandPath: 'owner' | 'ancestors'
}

type SelectPromptNavigationOptions = {
  screenCollectionId: string
  contentOwnerId: string
  row: PromptNavigationRow
  source: PromptNavigationSource
  /** Prompt clicked in the tree when this exact selection should start a highlight. */
  navigationHighlightPromptId?: string
  forceRequest?: boolean
  contentReveal?: PromptContentRevealPlacement & {
    /** Whether category navigation must expose the category's prompt/instruction set content. */
    expandContent?: boolean
  }
  focusPromptId?: string
  treeExpansion?: PromptTreeExpansionRequest['expandPath']
}

type SelectPromptNavigationResult = {
  contentRevealRequest: ConsumableRequest<PromptContentRevealRequest> | null
}

export type PromptNavigationContext = {
  screenCollectionId: string | null
  contentOwnerId: string | null
  selectedRow: PromptNavigationRow | null
  selectionSource: PromptNavigationSource | null
  /** Latest direct tree-click highlight, or null after another navigation source takes over. */
  navigationHighlight: PromptNavigationHighlight | null
  contentExpansionRequests: ConsumableRequestCoordinator<PromptContentExpansionRequest>
  contentRevealRequests: ConsumableRequestCoordinator<PromptContentRevealRequest>
  promptFocusRequests: ConsumableRequestCoordinator<PromptFocusRequest>
  treeExpansionRequests: ConsumableRequestCoordinator<PromptTreeExpansionRequest>
  treeRevealRequests: ConsumableRequestCoordinator<PromptNavigationTarget>
  /** Releases library selection, highlights, and pending navigation requests. */
  clear: () => void
  select: (options: SelectPromptNavigationOptions) => SelectPromptNavigationResult
  /** Registers synchronous cancellation when explicit navigation supersedes a pending reveal. */
  onNavigate: (cancel: () => void) => () => void
}

export const promptNavigationRowToPersistedEntryId = (row: PromptNavigationRow): string => {
  if (row === 'collection-header' || row === 'category-details') {
    return row
  }

  return row.slice('prompt:'.length)
}

export const persistedPromptTreeEntryIdToPromptNavigationRow = (
  entryId: string
): PromptNavigationRow => {
  return entryId === 'collection-header' || entryId === 'category-details'
    ? entryId
    : `prompt:${entryId}`
}

export const createPromptNavigationContextValue = (): PromptNavigationContext => {
  const state = $state<PromptNavigationState>({
    screenCollectionId: null,
    contentOwnerId: null,
    selectedRow: null,
    selectionSource: null,
    navigationHighlight: null
  })
  const contentExpansionRequests =
    createConsumableRequestCoordinator<PromptContentExpansionRequest>()
  const contentRevealRequests = createConsumableRequestCoordinator<PromptContentRevealRequest>()
  const promptFocusRequests = createConsumableRequestCoordinator<PromptFocusRequest>()
  const treeExpansionRequests = createConsumableRequestCoordinator<PromptTreeExpansionRequest>()
  const treeRevealRequests = createConsumableRequestCoordinator<PromptNavigationTarget>()
  /** Mounted consumers that must release pending work before explicit selection changes. */
  const navigationListeners = new SvelteSet<() => void>()
  /** Timeout that clears the completed highlight so remounted virtual rows do not replay it. */
  let navigationHighlightTimeoutId: number | null = null

  const select = ({
    screenCollectionId,
    contentOwnerId,
    row,
    source,
    navigationHighlightPromptId,
    forceRequest = false,
    contentReveal,
    focusPromptId,
    treeExpansion
  }: SelectPromptNavigationOptions): SelectPromptNavigationResult => {
    const hasChanged =
      state.screenCollectionId !== screenCollectionId ||
      state.contentOwnerId !== contentOwnerId ||
      state.selectedRow !== row ||
      state.selectionSource !== source

    if (!hasChanged && !forceRequest) {
      return { contentRevealRequest: null }
    }

    if (source !== 'scroll-follow') navigationListeners.forEach((cancel) => cancel())

    state.screenCollectionId = screenCollectionId
    state.contentOwnerId = contentOwnerId
    state.selectedRow = row
    state.selectionSource = source
    if (navigationHighlightPromptId) {
      if (navigationHighlightTimeoutId !== null) {
        window.clearTimeout(navigationHighlightTimeoutId)
      }
      /** Next click generation restarts the matching sidebar animation. */
      const navigationHighlightGeneration = (state.navigationHighlight?.generation ?? 0) + 1
      state.navigationHighlight = {
        promptId: navigationHighlightPromptId,
        generation: navigationHighlightGeneration
      }
      navigationHighlightTimeoutId = window.setTimeout(() => {
        if (state.navigationHighlight?.generation === navigationHighlightGeneration) {
          state.navigationHighlight = null
        }
        navigationHighlightTimeoutId = null
      }, PROMPT_NAVIGATION_HIGHLIGHT_DURATION_MS)
    } else if (source !== 'tree-click' || !row.startsWith('prompt:')) {
      state.navigationHighlight = null
      if (navigationHighlightTimeoutId !== null) {
        window.clearTimeout(navigationHighlightTimeoutId)
        navigationHighlightTimeoutId = null
      }
    }

    const target: PromptNavigationTarget = {
      screenCollectionId,
      contentOwnerId,
      row
    }

    if (treeExpansion) {
      treeExpansionRequests.request({ ...target, expandPath: treeExpansion })
    } else {
      treeExpansionRequests.clear()
    }
    treeRevealRequests.request(target)

    if (contentReveal) {
      contentExpansionRequests.request({
        ...target,
        expandContent: contentReveal.expandContent ?? false
      })
    } else {
      contentExpansionRequests.clear()
      contentRevealRequests.clear()
    }
    const contentRevealRequest = contentReveal
      ? contentRevealRequests.request(
          contentReveal.scrollType === 'vertical-bias'
            ? {
                ...target,
                scrollType: contentReveal.scrollType,
                verticalBiasPx: contentReveal.verticalBiasPx
              }
            : { ...target, scrollType: contentReveal.scrollType }
        )
      : null

    if (focusPromptId) {
      promptFocusRequests.request({
        screenCollectionId,
        promptId: focusPromptId,
        focusedElement: document.activeElement
      })
    } else {
      promptFocusRequests.clear()
    }

    return { contentRevealRequest }
  }

  return {
    get screenCollectionId() {
      return state.screenCollectionId
    },
    get contentOwnerId() {
      return state.contentOwnerId
    },
    get selectedRow() {
      return state.selectedRow
    },
    get selectionSource() {
      return state.selectionSource
    },
    get navigationHighlight() {
      return state.navigationHighlight
    },
    contentExpansionRequests,
    contentRevealRequests,
    promptFocusRequests,
    treeExpansionRequests,
    treeRevealRequests,
    select,
    onNavigate: (cancel) => {
      navigationListeners.add(cancel)
      return () => navigationListeners.delete(cancel)
    },
    clear: () => {
      navigationListeners.forEach((cancel) => cancel())
      state.screenCollectionId = null
      state.contentOwnerId = null
      state.selectedRow = null
      state.selectionSource = null
      state.navigationHighlight = null
      if (navigationHighlightTimeoutId !== null) {
        window.clearTimeout(navigationHighlightTimeoutId)
        navigationHighlightTimeoutId = null
      }
      contentExpansionRequests.clear()
      contentRevealRequests.clear()
      promptFocusRequests.clear()
      treeExpansionRequests.clear()
      treeRevealRequests.clear()
    }
  }
}

/** Supplies fixed navigation or the owning tab's coordinator to mounted descendants. */
export const setPromptNavigationContext = (value: PromptNavigationContext | (() => PromptNavigationContext)): void => {
  setContext(PROMPT_NAVIGATION_CONTEXT, value)
}

export const getPromptNavigationContext = (): PromptNavigationContext => {
  /** The shell supplies the owning tab when a screen or sidebar mounts. */
  const context = getContext<PromptNavigationContext | (() => PromptNavigationContext)>(PROMPT_NAVIGATION_CONTEXT)
  return typeof context === 'function' ? context() : context
}
