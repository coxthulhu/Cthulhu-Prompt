<script lang="ts">
  import { collectionItemLabel } from '@shared/domain/prompt-collection/PromptCollection'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { getPromptNavigationContext } from '@renderer/app/PromptNavigationContext.svelte.ts'
  import { createAttachedNoteUiStateKey } from '@shared/domain/ui-state/AttachedNoteUiState'
  import { noteEditorMeasuredHeight } from '@renderer/data/UiState/cache/NoteEditorUiCache.svelte.ts'
  import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
  import { getAttachedNoteSectionHeight, getNoteSizingWithPrompt, getPromptSizingWithNote, type AttachedNoteLayout } from '../prompt-editor/attachedNoteSizing'
  import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
  import { emptyCollectionMessage, createFirstItemMessage } from '@renderer/common/emptyStateText'
  import {
    type PromptCollection,
    type PromptCollectionKind
  } from '@shared/domain/prompt-collection/PromptCollection'
  import type { Category } from '@shared/domain/category/Category'
  import { lookupPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
  import type { MarkdownContentDraftRecord } from '../prompt-editor/markdownContentDraftRecord'
  import {
    getPromptStatusFolderDefinition,
    PROMPT_STATUS_FOLDER_REGISTRY,
    type PromptStatusFolderId,
    PromptStatus,
    type PromptContentStatus
  } from '@shared/domain/prompt/Prompt'
  import PromptEditor from '../prompt-editor/PromptEditor.svelte'
  import PromptWorkflowEditor from '../prompt-editor/PromptWorkflowEditor.svelte'
  import NoteEditor from '../prompt-editor/NoteEditor.svelte'
  import PromptCopyController from '../prompt-editor/PromptCopyController.svelte'
  import {
    clampMonacoHeightPx,
    EDITOR_SUBTITLE_BAR_HEIGHT_PX,
    estimatePromptEditorHeight,
    estimateMonacoHeightPx,
    getMonacoHeightFromRowPx,
    getPromptEditorTitleAreaWidthPx,
    getRowHeightPx,
    PROMPT_WORKFLOW_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX,
    type PromptEditorSizingConfig
  } from '../prompt-editor/promptEditorSizing'
  import PromptDivider from '../prompt-editor/PromptDivider.svelte'
  import { PROMPT_DIVIDER_ROW_HEIGHT_PX } from '../prompt-editor/promptDividerSizing'
  import BottomSpacer, { getBottomSpacerHeightPx } from '../prompt-editor/BottomSpacer.svelte'
  import SvelteVirtualWindow from '@renderer/common/virtual-window/SvelteVirtualWindow.svelte'
  import {
    defineVirtualWindowRowRegistry,
    type ScrollToWithinWindowBand,
    type VirtualWindowItem,
    type VirtualWindowRowComponentProps,
    type VirtualWindowScrollApi,
    type VirtualWindowViewportMetrics
  } from '@renderer/common/virtual-window/virtualWindowTypes'
  import CategoryEditorRow from './CategoryEditorRow.svelte'
  import PromptCollectionHeaderRow, {
    PROMPT_COLLECTION_HEADER_ROW_HEIGHT_PX
  } from './PromptCollectionHeaderRow.svelte'
  import {
    PROMPT_COLLECTION_HEADER_ROW_ID,
    promptDividerRowId,
    promptEditorRowId,
    promptCollectionDividerRowId,
    categoryEditorRowId
  } from './promptCollectionRowIds'
  import PromptCollectionSectionRow from './PromptCollectionSectionRow.svelte'
  import {
    getPromptCollectionSectionContentOffsetPx,
    getPromptCollectionSectionContentWidthPx
  } from './promptCollectionSectionGutterMetrics'
  import { getCategoryEditorCollapsedRowHeightPx } from './categoryEditorSizing'
  import { READING_MIDLINE_RATIO } from '@renderer/common/scrollPlacement'
  import {
    createDroppableStateRegistry,
    type DragFinishResult,
    type DraggableOptions,
    type DroppableOptions
  } from '@renderer/common/drag-drop/dragDrop.svelte.ts'
  import {
    CATEGORY_DRAG_TYPE,
    PROMPT_HANDLE_DRAG_TYPE,
    resolveCategoryDropPreviousCategoryId,
    type CategoryDragPayload,
    type CategoryDropPayload,
    type PromptHandleDragPayload,
    type PromptHandleDropPayload
  } from '@renderer/features/prompt-drag-drop/promptHandleDrag'
  import { createPromptDragGhost } from '@renderer/features/prompt-drag-drop/promptDragGhost'
  import {
    clearPromptEntryDrag,
    startCategoryDrag
  } from '@renderer/features/prompt-drag-drop/promptEntryDragState.svelte.ts'
  import type { ActivePromptScreenRow } from './promptCollectionScreenController.svelte.ts'
  import InlineTextButton from '@renderer/common/cthulhu-ui/buttons/InlineTextButton.svelte'
  import DropTarget from '@renderer/common/drag-drop/DropTarget.svelte'
  import {
    getFinalPromptCollectionScreenModeDefinition,
    PromptCollectionScreenMode
  } from './promptCollectionScreenMode'
  import { resolvePromptTreePromptMove } from '@renderer/features/prompt-tree/promptTreeDrag'
  import {
    getCategoryContentIds,
    getMarkdownContentCategoryOrder
  } from '@shared/domain/markdown-content/MarkdownContent'
  import type {
    PromptCollectionDividerTarget,
    PromptCollectionPromptTarget,
    PromptCollectionScreenCategoryBottomCapRow,
    PromptCollectionScreenCategorySeparatorRow,
    PromptCollectionScreenCollapsedSummaryRow,
    PromptCollectionScreenDividerRow,
    PromptCollectionScreenCategoryEditorRow,
    PromptCollectionScreenPlaceholderRow,
    PromptCollectionScreenPromptEditorRow,
    PromptCollectionScreenHeaderRow,
    PromptCollectionScreenRow
  } from './promptCollectionScreenRows'

  type PromptCollectionRow =
    | PromptCollectionScreenHeaderRow
    | (PromptCollectionScreenCategoryEditorRow & {
        isContentSectionExpanded: boolean
      })
    | PromptCollectionScreenPlaceholderRow
    | PromptCollectionScreenCollapsedSummaryRow
    | PromptCollectionScreenCategoryBottomCapRow
    | PromptCollectionScreenCategorySeparatorRow
    | PromptCollectionScreenDividerRow
    | PromptCollectionScreenPromptEditorRow
    | { kind: 'bottom-spacer' }

  type PromptEditorRowProps = VirtualWindowRowComponentProps<
    Extract<PromptCollectionRow, { kind: 'prompt-editor' }>
  >

  type PromptMetadata = {
    status: PromptContentStatus
    finalizedAt: string | null
  }

  type PromptCollectionVirtualContentProps = {
    libraryId: string | null
    screenCollectionId: string
    contentKind: PromptCollectionKind
    promptEditorSizingConfig: PromptEditorSizingConfig
    promptDraftById: Record<string, MarkdownContentDraftRecord>
    promptWorkflowTextById: Record<string, string>
    promptMetadataByPromptId: Record<string, PromptMetadata>
    promptCollections: PromptCollection[]
    categories: Category[]
    orderedScreenRows: PromptCollectionScreenRow[]
    visiblePromptIds: string[]
    orderedPromptCount: number
    /** Loaded prompt totals for each registered status group. */
    statusGroupCounts: Record<PromptStatusFolderId, number>
    finalizedPromptContentOwnerByPromptId: Record<string, string>
    screenMode: PromptCollectionScreenMode
    isCreatingPrompt: boolean
    contentSectionExpandedByOwnerId: Record<string, boolean>
    initialScrollTopPx: number
    scrollToWithinWindowBandForRows: ScrollToWithinWindowBand
    /** Creates the collection's content kind, or a standalone note, at a divider. */
    onAddPrompt: (target: PromptCollectionDividerTarget, entryKind: 'content' | 'note') => void
    /** Reveals and focuses a note separated from the attachment of an editor owned by contentOwnerId. */
    onSeparateNote: (contentOwnerId: string, noteId: string) => void
    /** Holds sidebar selection after an editor edit or control activation. */
    onPromptInteraction: (target: PromptCollectionPromptTarget) => void
    onManageCategories: () => void
    onDeletePrompt: (target: PromptCollectionPromptTarget) => void
    onDeletePromptCollection: (promptCollectionId: string) => void
    onSetPromptStatus: (promptId: string, status: PromptContentStatus) => void
    /** Opens one prompt or workflow in the single-prompt editor. */
    onOpenPrompt: (promptId: string) => void
    canMovePrompt: (target: PromptCollectionPromptTarget, direction: 'up' | 'down') => boolean
    onMovePromptUp: (target: PromptCollectionPromptTarget) => Promise<boolean>
    onMovePromptDown: (target: PromptCollectionPromptTarget) => Promise<boolean>
    onPromptTreeDrop: (
      target: PromptCollectionPromptTarget,
      dropPayload: PromptHandleDropPayload | null
    ) => void | Promise<void>
    onMoveCategory: (categoryId: string, previousCategoryId: string | null) => void
    onRenamePromptCollection: (promptCollectionId: string) => void
    onManageCategory: (categoryId: string) => void
    onScreenModeChange: (screenMode: PromptCollectionScreenMode) => void
    onScrollApiChange: (next: VirtualWindowScrollApi | null) => void
    onViewportMetricsChange: (next: VirtualWindowViewportMetrics | null) => void
    onScrollTopChange: (nextScrollTop: number) => void
    onMidlineRowChange: (row: ActivePromptScreenRow | null) => void
    /** Pixel offset below the viewport top used to resolve the breadcrumb category. */
    breadcrumbSampleOffsetPx: number
    /** Reports the category owning the row at the breadcrumb sample point. */
    onBreadcrumbCategoryChange: (categoryId: string | null) => void
    onUserScroll: () => void
    onContentSectionToggle: (contentOwnerId: string) => void
  }

  let {
    libraryId,
    contentKind,
    screenCollectionId,
    promptEditorSizingConfig,
    promptDraftById,
    promptWorkflowTextById,
    promptMetadataByPromptId,
    promptCollections,
    categories,
    orderedScreenRows,
    visiblePromptIds,
    orderedPromptCount,
    statusGroupCounts,
    finalizedPromptContentOwnerByPromptId,
    screenMode,
    isCreatingPrompt,
    contentSectionExpandedByOwnerId,
    initialScrollTopPx,
    scrollToWithinWindowBandForRows,
    onAddPrompt,
    onSeparateNote,
    onPromptInteraction,
    onManageCategories,
    onDeletePrompt,
    onDeletePromptCollection,
    onSetPromptStatus,
    onOpenPrompt,
    onMovePromptUp,
    onMovePromptDown,
    canMovePrompt,
    onPromptTreeDrop,
    onMoveCategory,
    onRenamePromptCollection,
    onManageCategory,
    onScreenModeChange,
    onScrollApiChange,
    onViewportMetricsChange,
    onScrollTopChange,
    onMidlineRowChange,
    breadcrumbSampleOffsetPx,
    onBreadcrumbCategoryChange,
    onUserScroll,
    onContentSectionToggle
  }: PromptCollectionVirtualContentProps = $props()

  let scrollApi = $state<VirtualWindowScrollApi | null>(null)
  /** Tree and history navigation identify the card to outline in this tab. */
  const promptNavigation = getPromptNavigationContext()
  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  /** Stable subscriptions keep note edits and preferences reactive across every virtual row. */
  const noteQuery = liveCollections.notes
  /** Visibility is independently persisted per library and note. */
  const noteVisibilityQuery = liveCollections.attachedNoteUiStates
  /** Session markers survive scrolling and screen navigation. */
  const noteClientStateQuery = liveCollections.noteClientStates
  /** Settings supply the shared font, line budget, and note line reservation. */
  const systemSettings = getSystemSettingsContext()
  /** Notes indexed once for all owner rows. */
  const noteById = $derived(Object.fromEntries(noteQuery.data.map((note) => [note.id, note])))
  /** Visibility lookup preserves absent-state hidden defaults. */
  const noteVisibleByKey = $derived(Object.fromEntries(noteVisibilityQuery.data.map((state) =>
    [createAttachedNoteUiStateKey(state.libraryId, state.noteId), state.visible])))
  /** Independent session flags indexed by note identity. */
  const noteEditedById = $derived(Object.fromEntries(noteClientStateQuery.data.map((state) => [state.id, state.isEdited])))

  /** Prompt viewport height from its measured row, or from its text before Monaco measures it. */
  const getPromptMonacoHeightPx = (promptId: string, cardWidthPx: number, devicePixelRatio: number, sizing: PromptEditorSizingConfig): number => {
    /** Row height recorded by the prompt's last hydrated editor at this width. */
    const measuredRowHeightPx = lookupPromptEditorMeasuredHeight(promptId, cardWidthPx, devicePixelRatio)
    return measuredRowHeightPx == null
      ? estimateMonacoHeightPx(promptDraftById[promptId]!.text, sizing)
      : clampMonacoHeightPx(
          getMonacoHeightFromRowPx(
            measuredRowHeightPx,
            getPromptEditorTitleAreaWidthPx(cardWidthPx, true),
            getCompactLayoutMaxWidthPx(promptId),
            getSubtitleBarHeightPx(promptId)
          ),
          sizing
        )
  }

  /** Resolves the same note height for row heights and the mounted editor after the prompt claims its share of the shared lines. */
  const getAttachedNoteLayout = (promptId: string, widthPx: number, devicePixelRatio: number): AttachedNoteLayout | undefined => {
    /** Owner reference determines whether this card has a note section. */
    const noteId = promptDraftById[promptId]!.attachedNoteId
    /** Standalone notes are not rendered inside owner cards. */
    const note = noteId ? noteById[noteId] : undefined
    if (note?.kind !== 'attached') return undefined
    /** Notes start at one visual line, share the main editor's typography, and never exceed the shared maximum. */
    const sizing = { ...promptEditorSizingConfig, minLines: 1 }
    /** Wrapped note height before the prompt limits it. */
    const contentHeightPx = clampMonacoHeightPx(
      noteEditorMeasuredHeight.lookup(`${note.id}:${sizing.fontSize}`, widthPx, devicePixelRatio) ?? estimateMonacoHeightPx(note.noteText, sizing),
      sizing
    )
    /** Content height stands in for the displayed height, which matches it within the reserved lines the prompt sizing uses. */
    const layout = {
      note,
      visible: noteVisibleByKey[createAttachedNoteUiStateKey(libraryId!, note.id)] ?? false,
      isEdited: noteEditedById[note.id] ?? false,
      editorHeightPx: contentHeightPx
    }
    /** Prompt height comes from the same measured-or-estimated source as the virtual row. */
    const promptHeightPx = getPromptMonacoHeightPx(
      promptId, widthPx, devicePixelRatio,
      getPromptSizingWithNote(promptEditorSizingConfig, systemSettings.attachedNoteReservedLines, layout)
    )
    return {
      ...layout,
      editorHeightPx: clampMonacoHeightPx(
        contentHeightPx,
        getNoteSizingWithPrompt(promptEditorSizingConfig, systemSettings.attachedNoteReservedLines, promptHeightPx)
      )
    }
  }
  let viewportMetrics = $state<VirtualWindowViewportMetrics | null>(null)
  /** Workflow selection and copy confirmation shared with the single-prompt editor. */
  let copyController = $state<PromptCopyController | null>(null)
  const promptDividerDroppableState = createDroppableStateRegistry<string>()
  /** Category-only divider target state keyed by virtual row ID. */
  const categoryDividerDroppableState = createDroppableStateRegistry<string>()
  /** Final-status metadata for the selected screen mode, or null for Active. */
  const finalModeDefinition = $derived(getFinalPromptCollectionScreenModeDefinition(screenMode))
  /** Whether this virtual list renders a final-status view. */
  const isFinalMode = $derived(finalModeDefinition !== null)
  const todoPromptMetadata: PromptMetadata = {
    status: PromptStatus.Todo,
    finalizedAt: null
  }
  const isWorkflowCollection = $derived(contentKind === 'workflow')
  /** Compact title-layout breakpoint for one entry; notes use the workflow breakpoint. */
  const getCompactLayoutMaxWidthPx = (promptId: string): number | undefined =>
    isWorkflowCollection || promptDraftById[promptId]!.isNote ? PROMPT_WORKFLOW_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX : undefined
  /** Workflow parameter bar height for one entry; prompts and notes have none. */
  const getSubtitleBarHeightPx = (promptId: string): number =>
    isWorkflowCollection && !promptDraftById[promptId]!.isNote ? EDITOR_SUBTITLE_BAR_HEIGHT_PX : 0
  const ContentEditorRow = $derived(
    isWorkflowCollection ? PromptWorkflowEditor : PromptEditor
  )
  const promptCollectionById = $derived.by(
    () =>
      Object.fromEntries(promptCollections.map((collection) => [collection.id, collection])) as Record<
        string,
        PromptCollection
      >
  )
  /** Loaded category metadata indexed for category cards. */
  const categoryById = $derived(
    Object.fromEntries(categories.map((category) => [category.id, category])) as Record<
      string,
      Category
    >
  )
  /** Authoritative category order used to resolve every category boundary. */
  const orderedCategoryIds = $derived(
    (promptCollectionById[screenCollectionId] && !isFinalMode
      ? getMarkdownContentCategoryOrder(promptCollectionById[screenCollectionId], screenMode).categories
      : []).flatMap((group) =>
      group.categoryId && categoryById[group.categoryId] ? [group.categoryId] : []
    ) ?? []
  )
  // Side effect: expose the virtual window scroll API to the controller.
  $effect(() => {
    onScrollApiChange(scrollApi)
  })

  // Side effect: expose viewport readiness to deferred content requests.
  $effect(() => {
    onViewportMetricsChange(viewportMetrics)
  })

  const rowRegistry = defineVirtualWindowRowRegistry<PromptCollectionRow>({
    'collection-header': {
      estimateHeight: () => PROMPT_COLLECTION_HEADER_ROW_HEIGHT_PX,
      midlineRowEligible: true,
      snippet: collectionHeaderRow
    },
    'category-editor': {
      estimateHeight: () => getCategoryEditorCollapsedRowHeightPx(),
      midlineRowEligible: true,
      snippet: categoryEditorRow
    },
    placeholder: {
      estimateHeight: () => 120,
      snippet: placeholderRow
    },
    'collapsed-summary': {
      estimateHeight: () => PROMPT_DIVIDER_ROW_HEIGHT_PX,
      snippet: collapsedSummaryRow
    },
    'category-bottom-cap': {
      estimateHeight: () => 8,
      snippet: categoryBottomCapRow
    },
    'category-separator': {
      estimateHeight: () => PROMPT_DIVIDER_ROW_HEIGHT_PX,
      snippet: categorySeparatorRow
    },
    'prompt-divider': {
      // Match the rendered add prompt divider height used by the virtual row.
      estimateHeight: () => PROMPT_DIVIDER_ROW_HEIGHT_PX,
      snippet: dividerRow
    },
    'prompt-editor': {
      estimateHeight: (row, widthPx, heightPx) => {
        const cardWidthPx = getPromptCollectionSectionContentWidthPx(widthPx, row.indentLevel)
        /** Include the note before allocating the prompt's remaining lines. */
        const attachment = getAttachedNoteLayout(row.promptId, cardWidthPx, window.devicePixelRatio)
        return estimatePromptEditorHeight(
          promptDraftById[row.promptId]!.text,
          getPromptEditorTitleAreaWidthPx(cardWidthPx, true),
          heightPx,
          getPromptSizingWithNote(promptEditorSizingConfig, systemSettings.attachedNoteReservedLines, attachment),
          getCompactLayoutMaxWidthPx(row.promptId),
          getSubtitleBarHeightPx(row.promptId)
        ) + getAttachedNoteSectionHeight(attachment)
      },
      lookupMeasuredHeight: (row, widthPx, devicePixelRatio) => {
        const cardWidthPx = getPromptCollectionSectionContentWidthPx(widthPx, row.indentLevel)
        if (lookupPromptEditorMeasuredHeight(row.promptId, cardWidthPx, devicePixelRatio) == null) return null
        /** Current visibility and note measurements determine this row's shared budget. */
        const attachment = getAttachedNoteLayout(row.promptId, cardWidthPx, devicePixelRatio)
        return getRowHeightPx(
          getPromptMonacoHeightPx(
            row.promptId,
            cardWidthPx,
            devicePixelRatio,
            getPromptSizingWithNote(promptEditorSizingConfig, systemSettings.attachedNoteReservedLines, attachment)
          ),
          getPromptEditorTitleAreaWidthPx(cardWidthPx, true),
          getCompactLayoutMaxWidthPx(row.promptId),
          getSubtitleBarHeightPx(row.promptId)
        ) + getAttachedNoteSectionHeight(attachment)
      },
      hydrationPriorityEligible: true,
      midlineRowEligible: true,
      overlayRow: { snippet: promptEditorRowOverlay },
      dehydrateOnWidthResize: true,
      snippet: promptEditorRow
    },
    'bottom-spacer': {
      estimateHeight: (_row, _widthPx, heightPx) => getBottomSpacerHeightPx(heightPx),
      snippet: bottomSpacerRow
    }
  })

  const virtualItems = $derived.by((): VirtualWindowItem<PromptCollectionRow>[] => {
    if (!isFinalMode) {
      const orderedRows = orderedScreenRows.map((row): VirtualWindowItem<PromptCollectionRow> => {
        if (row.kind === 'collection-header') {
          return { id: PROMPT_COLLECTION_HEADER_ROW_ID, row }
        }

        if (row.kind === 'category-editor') {
          return {
            id: categoryEditorRowId(row.categoryId),
            row: {
              ...row,
              isContentSectionExpanded:
                contentSectionExpandedByOwnerId[row.contentOwnerId] ?? true
            }
          }
        }

        if (row.kind === 'prompt-editor') {
          return {
            id: promptEditorRowId(row.promptId),
            row
          }
        }

        if (row.kind === 'prompt-divider') {
          return {
            id: promptCollectionDividerRowId(
              screenCollectionId,
              row.contentOwnerId,
              row.previousEntryId
            ),
            row
          }
        }

        if (row.kind === 'category-separator') {
          return { id: `category-separator:${row.categoryId}`, row }
        }

        if (row.kind === 'category-bottom-cap') {
          return { id: `category-bottom-cap:${row.categoryId}`, row }
        }

        if (row.kind === 'collapsed-summary') {
          return { id: `category-collapsed-summary:${row.categoryId}`, row }
        }

        return { id: 'placeholder-empty', row }
      })

      orderedRows.push({ id: 'bottom-spacer', row: { kind: 'bottom-spacer' } })
      return orderedRows
    }

    /** Flat virtual rows for the currently selected final status. */
    const finalizedRows: VirtualWindowItem<PromptCollectionRow>[] = [
      {
        id: PROMPT_COLLECTION_HEADER_ROW_ID,
        row: { kind: 'collection-header' }
      }
    ]

    if (visiblePromptIds.length === 0) {
      finalizedRows.push({
        id: 'placeholder-empty',
        row: {
          kind: 'placeholder',
          contentOwnerId: screenCollectionId,
          categoryId: null,
          indentLevel: 0
        }
      })
    } else {
      finalizedRows.push({
        id: 'divider-initial',
        row: {
          kind: 'prompt-divider',
          contentOwnerId: screenCollectionId,
          categoryId: null,
          previousEntryId: null,
          indentLevel: 0
        }
      })

      visiblePromptIds.forEach((promptId, promptIndex) => {
        const contentOwnerId =
          finalizedPromptContentOwnerByPromptId[promptId] ?? screenCollectionId
        finalizedRows.push({
          id: promptEditorRowId(promptId),
          row: {
            kind: 'prompt-editor',
            contentOwnerId,
            categoryId: null,
            promptId,
            indentLevel: 0,
            isFirstPrompt: promptIndex === 0,
            isLastPrompt: promptIndex === visiblePromptIds.length - 1
          }
        })
        finalizedRows.push({
          id: promptDividerRowId(promptId),
          row: {
            kind: 'prompt-divider',
            contentOwnerId: screenCollectionId,
            categoryId: null,
            previousEntryId: promptId,
            indentLevel: 0
          }
        })
      })
    }

    finalizedRows.push({ id: 'bottom-spacer', row: { kind: 'bottom-spacer' } })
    return finalizedRows
  })

  const handleMidlineRowChange = (row: PromptCollectionRow | null) => {
    if (row?.kind === 'collection-header') {
      onMidlineRowChange({ kind: 'collection-header', contentOwnerId: screenCollectionId })
      return
    }
    if (row?.kind === 'prompt-editor') {
      onMidlineRowChange({
        kind: 'prompt',
        contentOwnerId: row.contentOwnerId,
        promptId: row.promptId
      })
      return
    }
    if (!isFinalMode && row?.kind === 'category-editor') {
      onMidlineRowChange({
        kind: 'category-details',
        contentOwnerId: row.contentOwnerId
      })
      return
    }
    onMidlineRowChange(null)
  }

  /** Reports the category at the breadcrumb sample point while retaining the final category in trailing space. */
  const handleBreadcrumbSampleRowChange = (row: PromptCollectionRow | null): void => {
    if (isFinalMode) {
      onBreadcrumbCategoryChange(null)
      return
    }
    if (!row || row.kind === 'bottom-spacer') return
    onBreadcrumbCategoryChange('categoryId' in row ? row.categoryId : null)
  }

  const getPromptDividerDropPayload = (
    categoryId: string | null,
    previousEntryId: string | null
  ): PromptHandleDropPayload => {
    return {
      collectionId: screenCollectionId,
      categoryId,
      targetEntryId: previousEntryId,
      position: 'after',
      statusSection: screenMode
    }
  }

  const canDropOnPromptDivider = (
    categoryId: string | null,
    previousEntryId: string | null,
    payload: PromptHandleDragPayload
  ): boolean => {
    const destinationCollection = promptCollectionById[screenCollectionId]
    if (!destinationCollection) return false
    const dropPayload = getPromptDividerDropPayload(categoryId, previousEntryId)

    const sourceCollection = promptCollectionById[payload.location.promptCollectionId]
    if (!sourceCollection) return false
    if (
      payload.contentKind !== destinationCollection.kind ||
      sourceCollection.kind !== destinationCollection.kind
    ) {
      return false
    }
    return (
      resolvePromptTreePromptMove(promptCollections, payload, dropPayload) !== null
    )
  }

  const getPromptDividerDropOptions = (
    rowId: string,
    categoryId: string | null,
    previousPromptId: string | null
  ): DroppableOptions<PromptHandleDragPayload, PromptHandleDropPayload> => ({
    dragType: PROMPT_HANDLE_DRAG_TYPE,
    allowedEdges: 'none',
    payload: () => getPromptDividerDropPayload(categoryId, previousPromptId),
    canDrop: (payload) => canDropOnPromptDivider(categoryId, previousPromptId, payload),
    indicator: promptDividerDroppableState.getState(rowId)
  })

  /** Returns group-ordered content IDs from one exact CategoryOrder group. */
  const getCategoryEntryIds = (categoryId: string | null): string[] =>
    promptCollectionById[screenCollectionId] && !isFinalMode
      ? getCategoryContentIds(promptCollectionById[screenCollectionId], screenMode, categoryId)
      : []

  /** Builds a category-only target for a full-width divider boundary. */
  const getCategoryDividerDropOptions = (
    rowId: string,
    nextCategoryId: string | null
  ): DroppableOptions<CategoryDragPayload, CategoryDropPayload> => ({
    dragType: `${CATEGORY_DRAG_TYPE}:${screenMode}`,
    allowedEdges: 'none',
    payload: { nextCategoryId },
    canDrop: (payload) =>
      resolveCategoryDropPreviousCategoryId(
        orderedCategoryIds,
        payload.categoryId,
        nextCategoryId
      ) !== undefined,
    indicator: categoryDividerDroppableState.getState(rowId)
  })

  /** Builds the draggable category handle while preserving the existing ghost icon. */
  const getCategoryDragOptions = (
    category: Category
  ): DraggableOptions<CategoryDragPayload, CategoryDropPayload> => ({
    dragType: `${CATEGORY_DRAG_TYPE}:${screenMode}`,
    payload: { categoryId: category.id },
    createGhost: () => createPromptDragGhost(category.displayName, 'category'),
    onDragStart: () => {
      startCategoryDrag(category.id)
    },
    onDragFinish: ({
      sourcePayload,
      dropPayload
    }: DragFinishResult<CategoryDragPayload, CategoryDropPayload>) => {
      clearPromptEntryDrag()
      if (!dropPayload) return
      /** Category predecessor represented by the selected divider boundary. */
      const previousCategoryId = resolveCategoryDropPreviousCategoryId(
        orderedCategoryIds,
        sourcePayload.categoryId,
        dropPayload.nextCategoryId
      )
      if (previousCategoryId === undefined) return
      onMoveCategory(sourcePayload.categoryId, previousCategoryId)
    }
  })

  /** Returns the selected group's content count displayed by a category card. */
  const getCategoryContentCount = (row: PromptCollectionScreenCategoryEditorRow): number => {
    return getCategoryEntryIds(row.categoryId).filter(
      (entryId) => {
        /** Loaded status used to count only this group's prompts. */
        const status = promptMetadataByPromptId[entryId]?.status
        return isWorkflowCollection || (status !== undefined && getPromptStatusFolderDefinition(status).id === screenMode)
      }
    ).length
  }

</script>

<SvelteVirtualWindow
  items={virtualItems}
  {rowRegistry}
  {initialScrollTopPx}
  rightScrollPaddingPx={12}
  scrollbarWidthPx={14}
  testId="prompt-collection-virtual-window"
  spacerTestId="prompt-collection-virtual-window-spacer"
  bind:scrollApi
  bind:viewportMetrics
  {onScrollTopChange}
  midlineRatio={READING_MIDLINE_RATIO}
  onMidlineRowChange={(row) => {
    handleMidlineRowChange(row)
  }}
  sampleRowOffsetPx={breadcrumbSampleOffsetPx}
  onSampleRowChange={(row) => {
    handleBreadcrumbSampleRowChange(row)
  }}
  onUserScroll={() => {
    onUserScroll()
  }}
/>

{#snippet collectionHeaderRow()}
  <PromptCollectionHeaderRow
    collectionDisplayName={promptCollectionById[screenCollectionId]!.displayName}
    {orderedPromptCount}
    {statusGroupCounts}
    {screenMode}
    {contentKind}
    onRenamePromptCollection={() => onRenamePromptCollection(screenCollectionId)}
    onDeletePromptCollection={() => onDeletePromptCollection(screenCollectionId)}
    {onManageCategories}
    {onScreenModeChange}
  />
{/snippet}

{#snippet categoryEditorRow(props)}
  {@const category = categoryById[props.row.categoryId]}
  {#if category}
    <PromptCollectionSectionRow rowHeightPx={props.rowHeightPx} indentLevel={props.row.indentLevel}>
      <CategoryEditorRow
        categoryId={category.id}
        displayName={category.displayName}
        contentCount={getCategoryContentCount(props.row)}
        rowHeightPx={props.rowHeightPx}
        {contentKind}
        isContentSectionExpanded={props.row.isContentSectionExpanded}
        isReadOnly={isFinalMode}
        canRename={!isFinalMode}
        showSidebar
        dragOptions={!isFinalMode ? getCategoryDragOptions(category) : undefined}
        onContentSectionToggle={() => onContentSectionToggle(category.id)}
        onManageCategory={() => onManageCategory(category.id)}
      />
    </PromptCollectionSectionRow>
  {/if}
{/snippet}

{#snippet placeholderRow({ rowHeightPx })}
  <PromptCollectionSectionRow
    {rowHeightPx}
    contentClass="text-center py-12 text-[var(--ui-secondary-text)]"
  >
    <p>
      {emptyCollectionMessage(
        contentKind,
        isFinalMode
          ? finalModeDefinition!.label
          : isWorkflowCollection
            ? undefined
            : PROMPT_STATUS_FOLDER_REGISTRY[screenMode].label
      )}
    </p>
    {#if !isFinalMode}
      <p class="text-sm mt-2">
        {createFirstItemMessage(contentKind)}
      </p>
    {/if}
  </PromptCollectionSectionRow>
{/snippet}

{#snippet collapsedSummaryRow({ row, rowId, rowHeightPx })}
  {@const summaryText = `${row.promptCount} ${collectionItemLabel[contentKind].toLowerCase()}${row.promptCount === 1 ? '' : 's'} hidden. Click to expand...`}
  <DropTarget
    getOptions={() => getPromptDividerDropOptions(rowId, row.categoryId, null)}
    class="h-full"
  >
    {#snippet children(targetState)}
      <PromptCollectionSectionRow
        {rowHeightPx}
        indentLevel={row.indentLevel}
        contentClass="flex items-center justify-center text-center"
        testId={`category-collapsed-summary-${row.categoryId}`}
      >
        {#if targetState.isOver}
          <PromptDivider
            mode="add"
            {contentKind}
            indicatorState={targetState}
            testId={`category-collapsed-drop-indicator-${row.categoryId}`}
          />
        {:else}
          <InlineTextButton
            text={summaryText}
            size="default"
            baseVariant="secondary"
            onclick={() => onContentSectionToggle(row.contentOwnerId)}
          />
        {/if}
      </PromptCollectionSectionRow>
    {/snippet}
  </DropTarget>
{/snippet}

{#snippet categoryBottomCapRow({ row, rowHeightPx })}
  <PromptCollectionSectionRow {rowHeightPx} indentLevel={row.indentLevel}>
    <div
      class="category-bottom-cap"
      data-testid={`category-bottom-cap-${row.categoryId}`}
    ></div>
  </PromptCollectionSectionRow>
{/snippet}

<!-- Renders the category boundary without add controls or a drag/drop target. -->
{#snippet categorySeparatorRow({ row, rowId, rowHeightPx })}
  <PromptCollectionSectionRow
    {rowHeightPx}
    indentLevel={0}
    testId={`prompt-collection-category-separator-${row.categoryId}`}
  >
    <!-- Recreate the category action when reordering changes this divider's next category. -->
    {#key row.nextCategoryId}
      <PromptDivider
        mode="separator"
        {contentKind}
        getCategoryDropOptions={() =>
          getCategoryDividerDropOptions(rowId, row.nextCategoryId)}
        testId={`category-divider-drop-${row.categoryId}`}
      />
    {/key}
  </PromptCollectionSectionRow>
{/snippet}

{#snippet dividerRow({ row, rowId, rowHeightPx })}
  {@const target = {
    contentOwnerId: row.contentOwnerId,
    categoryId: row.categoryId,
    previousEntryId: row.previousEntryId
  }}
  {@const showsActions = !isFinalMode}
  <PromptCollectionSectionRow
    {rowHeightPx}
    indentLevel={row.indentLevel}
    testId={`prompt-collection-divider-${row.contentOwnerId}-${row.previousEntryId ?? 'initial'}`}
  >
    <!-- Update the drop boundary in place so adding the first prompt retains the button. -->
    <PromptDivider
      disabled={isCreatingPrompt}
      revealed={orderedPromptCount === 0}
      mode={showsActions ? 'add' : 'separator'}
      {contentKind}
      onAddPrompt={showsActions ? () => onAddPrompt(target, 'content') : undefined}
      onAddNote={showsActions ? () => onAddPrompt(target, 'note') : undefined}
      getDropOptions={!showsActions
        ? undefined
        : () => getPromptDividerDropOptions(rowId, row.categoryId, row.previousEntryId)}
      getCategoryDropOptions={!showsActions || row.categoryDropNextCategoryId === undefined
        ? undefined
        : () =>
            getCategoryDividerDropOptions(rowId, row.categoryDropNextCategoryId ?? null)}
      testId={showsActions
        ? row.previousEntryId
          ? `prompt-divider-add-after-${row.previousEntryId}`
          : 'prompt-divider-add-initial'
        : undefined}
    />
  </PromptCollectionSectionRow>
{/snippet}

<!-- Replay only the outline so repeated navigation leaves the editor and its controls mounted. -->
{#snippet promptEditorRowOverlay({ row, rowHeightPx }: PromptEditorRowProps)}
  {#if promptNavigation.navigationHighlight?.promptId === row.promptId}
    {#key promptNavigation.navigationHighlight.generation}
      <!-- The zero-height wrapper preserves the origin of Monaco widgets in this overlay. -->
      <div class="h-0" aria-hidden="true">
        <div
          class="prompt-navigation-highlight"
          data-testid="prompt-navigation-highlight"
          style:height={`${rowHeightPx}px`}
          style:margin-inline={`${getPromptCollectionSectionContentOffsetPx(row.indentLevel)}px`}
        ></div>
      </div>
    {/key}
  {/if}
{/snippet}

{#snippet promptEditorRow({
  row,
  rowId,
  virtualWindowWidthPx,
  devicePixelRatio,
  rowHeightPx,
  hydrationPriority,
  shouldDehydrate,
  overlayRowElement,
  onHydrationChange
}: PromptEditorRowProps)}
  {@const promptMetadata = promptMetadataByPromptId[row.promptId] ?? todoPromptMetadata}
  {@const contentWidthPx = getPromptCollectionSectionContentWidthPx(
    virtualWindowWidthPx,
    row.indentLevel
  )}
  {@const contentOffsetPx = getPromptCollectionSectionContentOffsetPx(row.indentLevel)}
  {@const promptTarget = {
    contentOwnerId: row.contentOwnerId,
    categoryId: row.categoryId,
    promptId: row.promptId
  }}
  <!-- Standalone notes share the row and omit copying and workflow selection. -->
  {@const isNoteRow = promptDraftById[row.promptId]!.isNote === true}
  {@const RowEditor = isNoteRow ? NoteEditor : ContentEditorRow}
  <PromptCollectionSectionRow {rowHeightPx} indentLevel={row.indentLevel}>
    <RowEditor
      {contentKind}
      {libraryId}
      {screenCollectionId}
      promptCollectionId={screenCollectionId}
      promptId={row.promptId}
      attachment={getAttachedNoteLayout(row.promptId, contentWidthPx, devicePixelRatio)}
      promptDraftRecord={{
        title: promptDraftById[row.promptId]!.title,
        fallbackTitle: promptDraftById[row.promptId]!.fallbackTitle,
        modifiedAt: promptDraftById[row.promptId]!.modifiedAt,
        text: promptDraftById[row.promptId]!.text,
        ...(promptDraftById[row.promptId]!.workflowName
          ? { workflowName: promptDraftById[row.promptId]!.workflowName }
          : {}),
        ...(promptDraftById[row.promptId]!.workflowState
          ? { workflowState: promptDraftById[row.promptId]!.workflowState }
          : {}),
        isEdited: promptDraftById[row.promptId]!.isEdited
      }}
      initialText={isNoteRow ? undefined : categoryById[row.contentOwnerId]?.initialPromptText}
      {rowId}
      virtualWindowWidthPx={contentWidthPx}
      rowContentLeftOffsetPx={contentOffsetPx}
      {devicePixelRatio}
      {rowHeightPx}
      {hydrationPriority}
      {shouldDehydrate}
      {overlayRowElement}
      {onHydrationChange}
      copyWorkflowTexts={copyController?.getCopyWorkflowTexts(promptDraftById[row.promptId]!.workflows) ?? []}
      {screenMode}
      status={promptMetadata.status}
      finalizedAt={promptMetadata.finalizedAt}
      scrollToWithinWindowBand={scrollToWithinWindowBandForRows}
      isFirstPrompt={!canMovePrompt(promptTarget, 'up')}
      isLastPrompt={!canMovePrompt(promptTarget, 'down')}
      onDelete={() => onDeletePrompt(promptTarget)}
      onInteraction={() => onPromptInteraction(promptTarget)}
      onOpen={() => onOpenPrompt(row.promptId)}
      onArchive={() => onSetPromptStatus(row.promptId, isWorkflowCollection ? PromptWorkflowStatus.Archived : PromptStatus.Archived)}
      onRestore={contentKind !== 'prompt' && promptMetadata.status === PromptWorkflowStatus.Archived
        ? () => onSetPromptStatus(row.promptId, PromptWorkflowStatus.Active)
        : undefined}
      onWorkflowSelect={isWorkflowCollection || isNoteRow
        ? undefined
        : () => copyController?.openWorkflowSelection(row.promptId, 'set-workflow')}
      onCopyWithWorkflow={isWorkflowCollection || isNoteRow
        ? undefined
        : () => copyController!.openWorkflowSelection(row.promptId, 'copy-with-workflow')}
      onCopySuccess={isWorkflowCollection || isNoteRow ? undefined : () => copyController?.handlePromptCopySuccess(row.promptId)}
      onBeforeCopy={isWorkflowCollection || isNoteRow ? undefined : () => copyController!.confirmPromptCopy(row.promptId)}
      onStatusChange={contentKind !== 'prompt' ? undefined : (status) => {
        onSetPromptStatus(row.promptId, status)
      }}
      onMoveUp={() => (isFinalMode ? Promise.resolve(false) : onMovePromptUp(promptTarget))}
      onMoveDown={() =>
        isFinalMode ? Promise.resolve(false) : onMovePromptDown(promptTarget)}
      onPromptTreeDrop={(dropPayload) => {
        return onPromptTreeDrop(promptTarget, dropPayload)
      }}
      onSeparateNote={(noteId) => onSeparateNote(row.contentOwnerId, noteId)}
    />
  </PromptCollectionSectionRow>
{/snippet}

{#snippet bottomSpacerRow({ virtualWindowHeightPx })}
  <BottomSpacer scrollContainerHeightPx={virtualWindowHeightPx} />
{/snippet}

<PromptCopyController
  bind:this={copyController}
  {libraryId}
  {contentKind}
  {promptDraftById}
  {promptWorkflowTextById}
  getStatus={(promptId) => (promptMetadataByPromptId[promptId] ?? todoPromptMetadata).status}
  {onSetPromptStatus}
/>

<style>
  .prompt-navigation-highlight {
    border-radius: var(--cthulhu-ui-radius-card);
    outline: var(--cthulhu-ui-focus-outline);
    outline-color: var(--ui-accent-strong-border);
    outline-offset: 2px;
    opacity: 0;
    animation: prompt-navigation-highlight 1000ms linear;
  }

  /* Fade in for 50ms, hold for 500ms, then fade out for 450ms. */
  @keyframes prompt-navigation-highlight {
    0%,
    100% {
      opacity: 0;
    }
    5%,
    55% {
      opacity: 1;
    }
  }

  .category-bottom-cap {
    border: 1px solid var(--ui-neutral-normal-border);
    border-radius: 0 0 8px 8px;
    border-top: 0;
    height: 8px;
    width: 100%;
  }
</style>
