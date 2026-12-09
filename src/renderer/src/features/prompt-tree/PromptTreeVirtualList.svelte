<script module lang="ts">
  import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
  import type { Category } from '@shared/domain/category/Category'
  import type { VirtualWindowRowComponentProps } from '@renderer/common/virtual-window/virtualWindowTypes'

  export type PromptTreeRow =
    | {
        kind: 'collection'
        collection: PromptCollection
      }
    | {
        kind: 'category'
        category: Category
        collection: PromptCollection
        indentCount: number
        endsVisibleBranch: boolean
        /** Whether this row owns the unique prompt drop target at tree start. */
        isFirstTreeRow: boolean
      }
    | {
        kind: 'prompt'
        collection: PromptCollection
        categoryId: string | null
        promptId: string
        indentCount: number
        isLastRow: boolean
        /** Whether this row owns the unique prompt drop target at tree start. */
        isFirstTreeRow: boolean
      }
    /** Creation action beneath an expanded category with no visible content. */
    | {
        kind: 'empty-category'
        /** Category that receives the new prompt or instruction set. */
        category: Category
        /** Number of prompt-tree guide levels before the action. */
        indentCount: number
        /** Whether the category branch ends with this action. */
        isLastRow: boolean
      }
    | {
        kind: 'empty-state'
      }
    | {
        kind: 'bottom-spacer'
      }

  export type PromptTreeCollectionRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'collection' }>
  >
  /** Virtual-row props for one category header. */
  export type PromptTreeCategoryRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'category' }>
  >
  export type PromptTreePromptRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'prompt' }>
  >
  /** Virtual-row props for the empty-category creation action. */
  export type PromptTreeEmptyCategoryRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'empty-category' }>
  >
  export type PromptTreeEmptyStateRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'empty-state' }>
  >
  export type PromptTreeBottomSpacerRowProps = VirtualWindowRowComponentProps<
    Extract<PromptTreeRow, { kind: 'bottom-spacer' }>
  >
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import SvelteVirtualWindow from '@renderer/common/virtual-window/SvelteVirtualWindow.svelte'
  import {
    defineVirtualWindowRowRegistry,
    type VirtualWindowScrollApi,
    type VirtualWindowItem,
    type VirtualWindowViewportMetrics
  } from '@renderer/common/virtual-window/virtualWindowTypes'

  type Props = {
    /** Retained tree viewport supplied by the owning tab. */
    initialScrollTopPx?: number
    /** Reports reachable tree offsets to tab persistence. */
    onScrollTopChange?: (offset: number) => void
    items: VirtualWindowItem<PromptTreeRow>[]
    testId: string
    spacerTestId: string
    scrollApi?: VirtualWindowScrollApi | null
    viewportMetrics?: VirtualWindowViewportMetrics | null
    collectionRow: Snippet<[PromptTreeCollectionRowProps]>
    promptTreeCollectionRowOverlay?: Snippet<[PromptTreeCollectionRowProps]>
    categoryRow: Snippet<[PromptTreeCategoryRowProps]>
    promptTreeCategoryRowOverlay?: Snippet<[PromptTreeCategoryRowProps]>
    promptRow: Snippet<[PromptTreePromptRowProps]>
    promptTreeRowOverlay?: Snippet<[PromptTreePromptRowProps]>
    /** Renders the inline creation action for an empty category. */
    emptyCategoryRow: Snippet<[PromptTreeEmptyCategoryRowProps]>
    emptyStateRow: Snippet<[PromptTreeEmptyStateRowProps]>
    bottomSpacerRow: Snippet<[PromptTreeBottomSpacerRowProps]>
    promptTreeBottomSpacerRowOverlay?: Snippet<[PromptTreeBottomSpacerRowProps]>
  }

  let {
    initialScrollTopPx,
    onScrollTopChange,
    items,
    testId,
    spacerTestId,
    scrollApi = $bindable<VirtualWindowScrollApi | null>(null),
    viewportMetrics = $bindable<VirtualWindowViewportMetrics | null>(null),
    collectionRow,
    promptTreeCollectionRowOverlay,
    categoryRow,
    promptTreeCategoryRowOverlay,
    promptRow,
    promptTreeRowOverlay,
    emptyCategoryRow,
    emptyStateRow,
    bottomSpacerRow,
    promptTreeBottomSpacerRowOverlay
  }: Props = $props()

  const PROMPT_TREE_ROW_HEIGHT_PX = 32
  /** Shared compact height for inline prompt-tree text actions. */
  const PROMPT_TREE_INLINE_ACTION_ROW_HEIGHT_PX = 24
  const PROMPT_TREE_BOTTOM_SPACER_HEIGHT_PX = 16
  const rowRegistry = $derived.by(() =>
    defineVirtualWindowRowRegistry<PromptTreeRow>({
      'collection': {
        estimateHeight: () => PROMPT_TREE_ROW_HEIGHT_PX,
        midlineRowEligible: true,
        overlayRow: { snippet: promptTreeCollectionRowOverlay },
        snippet: collectionRow
      },
      category: {
        estimateHeight: () => PROMPT_TREE_ROW_HEIGHT_PX,
        midlineRowEligible: true,
        overlayRow: { snippet: promptTreeCategoryRowOverlay },
        snippet: categoryRow
      },
      prompt: {
        estimateHeight: () => PROMPT_TREE_ROW_HEIGHT_PX,
        overlayRow: { snippet: promptTreeRowOverlay },
        snippet: promptRow
      },
      // Preserve the compact action's 22px content height and 1px padding on each side.
      'empty-category': {
        estimateHeight: () => PROMPT_TREE_INLINE_ACTION_ROW_HEIGHT_PX,
        snippet: emptyCategoryRow
      },
      'empty-state': {
        estimateHeight: () => PROMPT_TREE_INLINE_ACTION_ROW_HEIGHT_PX,
        snippet: emptyStateRow
      },
      'bottom-spacer': {
        estimateHeight: () => PROMPT_TREE_BOTTOM_SPACER_HEIGHT_PX,
        overlayRow: { snippet: promptTreeBottomSpacerRowOverlay },
        snippet: bottomSpacerRow
      }
    })
  )
</script>

<SvelteVirtualWindow
  {items}
  {initialScrollTopPx}
  {onScrollTopChange}
  {rowRegistry}
  overlayScrollbar
  leftScrollPaddingPx={0}
  rightScrollPaddingPx={0}
  {testId}
  {spacerTestId}
  bind:scrollApi
  bind:viewportMetrics
/>
