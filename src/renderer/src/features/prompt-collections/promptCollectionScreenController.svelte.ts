import { getTabStateContext } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import { getPromptLocation, setPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
import {
  buildNoteDraftRecord,
  buildPromptDraftRecord,
  buildInstructionSetDraftRecord,
  type MarkdownContentDraftRecord
} from '@renderer/features/prompt-editor/markdownContentDraftRecord'
import type { StandaloneNote } from '@shared/domain/note/Note'
import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
import { untrack } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import {
  registerMonacoViewStateSaver,
  unregisterMonacoViewStateSaver
} from '@renderer/features/prompt-editor/MonacoViewStateRegistry'
import {
  getPromptStatusFolderDefinition,
  PROMPT_STATUS_FOLDER_REGISTRY,
  PromptStatusFolderId,
  isPromptFull,
  type Prompt,
  type PromptContentStatus
} from '@shared/domain/prompt/Prompt'
import {
  isPromptInstructionSetFull
} from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
import {
  getCategoryOrderCategoryIds,
  type PromptCollection,
  type PromptCollectionKind
} from '@shared/domain/prompt-collection/PromptCollection'
import { getLibrarySelectionContext } from '@renderer/app/LibrarySelectionContext'
import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
import {
  getPromptNavigationContext,
  persistedPromptTreeEntryIdToPromptNavigationRow,
  promptIdToPromptNavigationRow,
  promptNavigationRowToPersistedEntryId,
  type PromptContentRevealPlacement,
  type PromptNavigationRow,
  type PromptNavigationSource,
  type PromptNavigationTarget
} from '@renderer/app/PromptNavigationContext.svelte.ts'
import { promptClientStateCollection } from '@renderer/data/Collections/PromptClientStateCollection'
import {
  type PromptCollectionClientStateRecord,
  promptCollectionClientStateCollection
} from '@renderer/data/Collections/PromptCollectionClientStateCollection'
import { promptsCollection } from '@renderer/data/Collections/PromptsCollection'
import { promptInstructionSetsCollection } from '@renderer/data/Collections/PromptInstructionSetsCollection'
import { promptInstructionSetClientStateCollection } from '@renderer/data/Collections/PromptInstructionSetClientStateCollection'
import { promptCollectionsCollection } from '@renderer/data/Collections/PromptCollectionsCollection'
import { findCollectionProject } from '@shared/domain/library/Project'
import type { Category } from '@shared/domain/category/Category'
import {
  getCategoryContentIds,
  getMarkdownContentCategoryOrder,
  getMarkdownContentIds
} from '@shared/domain/markdown-content/MarkdownContent'
import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
import { deleteMarkdownContent, setMarkdownContentStatus } from './markdownContentActions'
import {
  lookupPromptCollectionScrollTop,
  setPromptCollectionScrollTopWithAutosave,
  lookupLibraryPersistedPromptCollectionContentSectionExpandedState,
  lookupLibraryPersistedPromptCollectionSelection,
  setPromptCollectionContentSectionExpandedStateWithAutosave,
  setPromptCollectionSelectedEntryIdWithAutosave
} from '@renderer/data/UiState/TabViewState'
import type {
  ScrollToWithinWindowBand,
  VirtualWindowScrollApi,
  VirtualWindowViewportMetrics
} from '@renderer/common/virtual-window/virtualWindowTypes'
import {
  PROMPT_COLLECTION_FIND_BODY_SECTION_KEY,
  PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY
} from './find/promptCollectionFindSectionKeys'
import type { PromptCollectionFindItem, PromptCollectionFindMatch } from './find/promptCollectionFindTypes'
import {
  PROMPT_COLLECTION_HEADER_ROW_ID,
  promptEditorRowId,
  promptCollectionDividerRowId,
  categoryEditorRowId
} from './promptCollectionRowIds'
import {
  resolvePromptDropPreviousEntryId,
  type PromptHandleDropPayload
} from '@renderer/features/prompt-drag-drop/promptHandleDrag'
import type { PromptEditorSizingConfig } from '../prompt-editor/promptEditorSizing'
import {
  getFinalPromptCollectionScreenModeDefinition,
  PromptCollectionScreenMode
} from './promptCollectionScreenMode'
import { getPromptStatusGroupCounts } from './promptStatusGroups'
import { createPromptInCollection } from './createPromptInCollection'
import { createPromptInstructionSetInCollection } from './createPromptInstructionSetInCollection'
import { createStandaloneNote } from '@renderer/data/Mutations/NoteMutations'
import { compactGuid } from '@shared/utilities/compactGuid'
import {
  buildPromptCollectionScreenRows,
  type PromptCollectionDividerTarget,
  type PromptCollectionPromptTarget,
  type PromptCollectionScreenPromptEditorRow,
  type PromptCollectionScreenRow
} from './promptCollectionScreenRows'
import { collectFinalizedPrompts } from './promptCollectionCompletedPrompts'
import { getPromptDisplayTitle as getPromptTitleText } from '@shared/domain/prompt/promptFallbackTitle'
import { createPromptTreePromptDragController } from '@renderer/features/prompt-tree/promptTreeDrag'
import { PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX } from './promptCollectionScrollOffsets'

/** Virtual prompt-collection row currently aligned with sidebar navigation. */
export type ActivePromptScreenRow =
  | { kind: 'collection-header'; contentOwnerId: string }
  | { kind: 'category-details'; contentOwnerId: string }
  | { kind: 'prompt'; contentOwnerId: string; promptId: string }

/** Samples breadcrumb ownership just below category-bias placement so navigation updates immediately. */
const BREADCRUMB_SAMPLE_OFFSET_PX = PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX + 4

type PromptMetadata = {
  status: PromptContentStatus
  finalizedAt: string | null
}

type PromptCollectionScreenControllerOptions = {
  getScreenCollectionId: () => string
  getScreenMode: () => PromptCollectionScreenMode
}

/** Distinguishes each mounted controller's registered scroll-offset flush. */
let nextScrollTopSaverId = 0

export const createPromptCollectionScreenController = ({
  getScreenCollectionId,
  getScreenMode
}: PromptCollectionScreenControllerOptions) => {
  const librarySelection = getLibrarySelectionContext()
  const systemSettings = getSystemSettingsContext()
  const promptNavigation = getPromptNavigationContext()
  /** Capture this tab's view so unmount callbacks cannot write into its next screen. */
  const tabView = getTabStateContext()!.view
  const promptEditorSizingConfig: PromptEditorSizingConfig = $derived({
    fontSize: systemSettings.promptFontSize,
    minLines: systemSettings.promptEditorMinLines,
    maxLines: systemSettings.promptEditorMaxLines
  })
  const screenCollectionId = $derived(getScreenCollectionId())
  const screenMode = $derived(getScreenMode())
  /** Final-status metadata for the selected screen mode, or null for category-ordered modes. */
  const finalModeDefinition = $derived(getFinalPromptCollectionScreenModeDefinition(screenMode))
  /** Whether the screen renders a final-status prompt list. */
  const isFinalMode = $derived(finalModeDefinition !== null)
  const libraryId = $derived(librarySelection.selectedLibraryId)
  /** App-lifetime live queries, so mounting this screen subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  /** Live project membership scopes collection names and screen actions to the current project. */
  const libraryQuery = liveCollections.libraries
  /** The collection identity determines ownership even after a project rename. */
  const collectionProject = $derived.by(() => {
    /** Current library owns all loaded project records. */
    const library = libraryQuery.data.find((candidate) => candidate.id === libraryId)
    return library && findCollectionProject(library, screenCollectionId)
  })
  /** Limits collection actions to siblings in the owning project. */
  const projectCollectionIds = $derived(collectionProject?.collectionEntries.map((entry) => entry.id) ?? [])

  const promptCollectionQuery = liveCollections.promptCollections
  const promptClientStateQuery = liveCollections.promptClientStates
  const promptQuery = liveCollections.prompts
  const promptInstructionSetQuery = liveCollections.promptInstructionSets
  const promptInstructionSetClientStateQuery = liveCollections.promptInstructionSetClientStates
  const promptCollectionClientStateQuery = liveCollections.promptCollectionClientStates
  const categoryQuery = liveCollections.categories
  const noteQuery = liveCollections.notes
  const noteClientStateQuery = liveCollections.noteClientStates

  const screenCollection = $derived.by(() => {
    for (const candidate of promptCollectionQuery.data) {
      if (candidate?.id === screenCollectionId) {
        return candidate
      }
    }

    return null
  })
  const contentKind = $derived<PromptCollectionKind>(
    screenCollection?.kind ?? 'prompt'
  )
  const isInstructionSetCollection = $derived(contentKind === 'instructionSet')
  /** Session-latched prompt edit markers indexed by authoritative prompt ID. */
  const promptEditedById = $derived.by<Record<string, boolean>>(() =>
    Object.fromEntries(
      promptClientStateQuery.data.map((clientState) => [clientState.id, clientState.isEdited])
    )
  )
  /** Session-latched instruction set edit markers indexed by authoritative instruction set ID. */
  const promptInstructionSetEditedById = $derived.by<Record<string, boolean>>(() =>
    Object.fromEntries(
      promptInstructionSetClientStateQuery.data.map((clientState) => [clientState.id, clientState.isEdited])
    )
  )
  /** Standalone notes indexed by ID; they render as entries beside prompts and instruction sets. */
  const standaloneNoteById = $derived.by<Record<string, StandaloneNote>>(() =>
    Object.fromEntries(noteQuery.data.flatMap((note) => note.kind === 'standalone' ? [[note.id, note]] : []))
  )
  /** Session-latched note edit markers indexed by note ID. */
  const noteEditedById = $derived.by<Record<string, boolean>>(() =>
    Object.fromEntries(noteClientStateQuery.data.map((clientState) => [clientState.id, clientState.isEdited]))
  )
  /** Canonical instruction set titles used to label instruction set selections. */
  const instructionSetTitleById = $derived.by(() =>
    Object.fromEntries(
      promptInstructionSetQuery.data.map((instructionSet) => [
        instructionSet.id,
        getPromptTitleText(instructionSet)
      ])
    )
  )
  /** Canonical full instruction set text used when applying selected instruction sets. */
  const promptInstructionSetTextById = $derived.by<Record<string, string>>(() =>
    Object.fromEntries(
      promptInstructionSetQuery.data.flatMap((instructionSet) =>
        isPromptInstructionSetFull(instructionSet) ? [[instructionSet.id, instructionSet.instructionSetText]] : []
      )
    )
  )
  /** Full canonical content and standalone notes projected with their renderer-session edit markers for editor rows. */
  const contentDraftById = $derived.by<Record<string, MarkdownContentDraftRecord>>(() => {
    /** Notes are always loaded in full, independently of owner hydration. */
    const noteDrafts = Object.values(standaloneNoteById).map((note) =>
      [note.id, buildNoteDraftRecord(note, noteEditedById[note.id] ?? false)] as const
    )
    if (!isInstructionSetCollection) {
      return Object.fromEntries([
        ...promptQuery.data.flatMap((prompt) =>
          isPromptFull(prompt)
            ? [[prompt.id, buildPromptDraftRecord(prompt, instructionSetTitleById, promptEditedById[prompt.id] ?? false)] as const]
            : []
        ),
        ...noteDrafts
      ])
    }

    return Object.fromEntries([
      ...promptInstructionSetQuery.data.flatMap((instructionSet) =>
        isPromptInstructionSetFull(instructionSet)
          ? [[instructionSet.id, buildInstructionSetDraftRecord(instructionSet, promptInstructionSetEditedById[instructionSet.id] ?? false)] as const]
          : []
      ),
      ...noteDrafts
    ])
  })
  const promptById = $derived.by(() => {
    const promptsById: Record<string, Prompt> = {}
    for (const prompt of promptQuery.data) {
      if (!prompt) {
        continue
      }

      promptsById[prompt.id] = prompt
    }
    return promptsById
  })
  const instructionSetById = $derived.by(() =>
    Object.fromEntries(promptInstructionSetQuery.data.map((instructionSet) => [instructionSet.id, instructionSet]))
  )
  const promptCollectionClientStateById = $derived.by(() => {
    const clientStateById: Record<string, PromptCollectionClientStateRecord> = {}
    for (const clientState of promptCollectionClientStateQuery.data) {
      if (!clientState) {
        continue
      }

      clientStateById[clientState.id] = clientState
    }
    return clientStateById
  })
  const screenCollectionClientState = $derived(
    promptCollectionClientStateById[screenCollectionId] ?? null
  )
  /** Loaded categories indexed by stable ID. */
  const categoryById = $derived.by<Record<string, Category>>(() =>
    Object.fromEntries(categoryQuery.data.map((category) => [category.id, category]))
  )
  /** Collection-owned categories in category order. */
  const categories = $derived.by(() =>
    screenCollection && !isFinalMode
      ? getCategoryOrderCategoryIds(
          getMarkdownContentCategoryOrder(screenCollection, screenMode)
        ).flatMap((categoryId) => {
          const category = categoryById[categoryId]
          return category ? [category] : []
        })
      : []
  )
  /** Counts for every registered workflow shown in the collection filter, including standalone notes. */
  const statusGroupCounts = $derived(getPromptStatusGroupCounts(screenCollection, [
    ...(isInstructionSetCollection ? promptInstructionSetQuery.data.map((instructionSet) => ({ ...instructionSet, status: instructionSet.status ?? PromptInstructionSetStatus.Active })) : promptQuery.data),
    ...Object.values(standaloneNoteById)
  ]))
  /** Finalized prompts and notes in the selected group, ordered by finalization time. */
  const selectedFinalizedPrompts = $derived.by(() => {
    if (!screenCollection || !isFinalMode) return []
    return collectFinalizedPrompts(screenCollection, screenMode, { ...(isInstructionSetCollection ? instructionSetById : promptById), ...standaloneNoteById })
  })
  /** Newest-first prompt IDs for the currently selected final status. */
  const orderedFinalizedPromptIds = $derived(
    selectedFinalizedPrompts.map(({ promptId }) => promptId)
  )
  /** Navigation owner indexed for prompts in the currently selected final status. */
  const finalizedPromptContentOwnerByPromptId = $derived.by<Record<string, string>>(() =>
    Object.fromEntries(
      selectedFinalizedPrompts.map(({ contentOwnerId, promptId }) => [promptId, contentOwnerId])
    )
  )
  const collectionDisplayName = $derived(screenCollection?.displayName ?? 'Collection')

  let previousPromptCollectionLoadKey = $state<string | null>(null)
  let promptCollectionLoadRequestId = $state(0)
  let isLoading = $state(true)
  let initialContentRevealRequestId = $state<number | null>(null)
  let shouldShowLoadingOverlay = $state(false)
  /** Covers an uncached collection until it loads and its initial reveal finishes positioning the rows. */
  const isLoadingOverlayVisible = $derived(
    shouldShowLoadingOverlay &&
      (isLoading ||
        promptNavigation.contentRevealRequests.pending?.id === initialContentRevealRequestId)
  )
  let isCreatingPrompt = $state(false)
  let errorMessage = $state<string | null>(null)

  let scrollApi = $state<VirtualWindowScrollApi | null>(null)
  let viewportMetrics = $state<VirtualWindowViewportMetrics | null>(null)
  /** Seeds the virtual window from this collection's persisted status-mode offset. */
  const getRestoredPromptCollectionScrollTop = (): number =>
    libraryId ? (lookupPromptCollectionScrollTop(tabView, screenCollectionId, screenMode) ?? 0) : 0

  let initialPromptCollectionScrollTopPx = $state(getRestoredPromptCollectionScrollTop())
  let latestMidlinePromptScreenRow = $state<ActivePromptScreenRow | null>(null)
  let scrollTopPx = $state(getRestoredPromptCollectionScrollTop())
  /** Category currently owning the breadcrumb's padded viewport sample point. */
  let breadcrumbCategoryId = $state<string | null>(null)
  const TOP_SCROLL_EPSILON_PX = 1

  let contentSectionExpandedStates = $state<Record<string, boolean>>({})

  const getContentSectionStateKey = (contentOwnerId: string): string =>
    `${libraryId ?? 'no-library'}:${contentOwnerId}:${screenMode}`

  const lookupPersistedContentSectionExpandedState = (contentOwnerId: string): boolean => {
    if (isFinalMode) {
      return true
    }

    if (!libraryId) {
      return true
    }

    return (
      lookupLibraryPersistedPromptCollectionContentSectionExpandedState(tabView, contentOwnerId) ??
      true
    )
  }

  const getIsContentSectionExpanded = (contentOwnerId: string): boolean =>
    contentSectionExpandedStates[getContentSectionStateKey(contentOwnerId)] ??
    lookupPersistedContentSectionExpandedState(contentOwnerId)

  const contentSectionExpandedByOwnerId = $derived.by<Record<string, boolean>>(() => {
    const expandedByOwnerId: Record<string, boolean> = {}
    for (const collection of promptCollectionQuery.data) {
      if (!collection) continue
      expandedByOwnerId[collection.id] = getIsContentSectionExpanded(collection.id)
    }
    for (const category of categories) {
      expandedByOwnerId[category.id] = getIsContentSectionExpanded(category.id)
    }
    return expandedByOwnerId
  })
  const isContentSectionExpanded = $derived(
    contentSectionExpandedByOwnerId[screenCollectionId] ??
      lookupPersistedContentSectionExpandedState(screenCollectionId)
  )

  /** Loaded entries, including standalone notes, eligible for the selected category-ordered workflow. */
  const orderedScreenEntryIds = $derived([
    ...(isInstructionSetCollection
      ? promptInstructionSetQuery.data.map((instructionSet) => instructionSet.id)
      : promptQuery.data.flatMap((prompt) =>
          getPromptStatusFolderDefinition(prompt.status).id === screenMode ? [prompt.id] : []
        )),
    ...Object.values(standaloneNoteById).flatMap((note) =>
      getPromptStatusFolderDefinition(note.status).id === screenMode ? [note.id] : []
    )
  ])
  const orderedPromptCollectionScreenRows = $derived.by((): PromptCollectionScreenRow[] => {
    if (!screenCollection || isFinalMode) return []

    return buildPromptCollectionScreenRows({
      collection: screenCollection,
      statusFolderId: screenMode,
      categories,
      promptIds: orderedScreenEntryIds,
      isCategoryExpanded: (categoryId) => contentSectionExpandedByOwnerId[categoryId] ?? true
    })
  })
  const orderedScreenPromptIds = $derived.by(() =>
    orderedPromptCollectionScreenRows.flatMap((row) =>
      row.kind === 'prompt-editor' ? [row.promptId] : []
    )
  )
  const allOrderedScreenPromptIds = $derived.by(() => {
    if (!screenCollection || isFinalMode) return []

    return buildPromptCollectionScreenRows({
      collection: screenCollection,
      statusFolderId: screenMode,
      categories,
      promptIds: orderedScreenEntryIds,
      isCategoryExpanded: () => true
    }).flatMap((row) => (row.kind === 'prompt-editor' ? [row.promptId] : []))
  })
  const orderedPromptCount = $derived(allOrderedScreenPromptIds.length)
  const screenPromptIds = $derived(
    isFinalMode ? orderedFinalizedPromptIds : orderedScreenPromptIds
  )
  const renderedPromptIds = $derived(
    isFinalMode ? orderedFinalizedPromptIds : orderedScreenPromptIds
  )
  const promptMetadataByPromptId = $derived.by(() => {
    const metadataById: Record<string, PromptMetadata> = {}
    for (const prompt of promptQuery.data) {
      if (!prompt) continue
      metadataById[prompt.id] = {
        status: prompt.status,
        finalizedAt: prompt.finalizedAt ?? null
      }
    }
    if (isInstructionSetCollection) {
      for (const instructionSet of promptInstructionSetQuery.data) {
        metadataById[instructionSet.id] = {
          status: instructionSet.status ?? PromptInstructionSetStatus.Active,
          finalizedAt: instructionSet.finalizedAt ?? null
        }
      }
    }
    for (const note of Object.values(standaloneNoteById)) {
      metadataById[note.id] = { status: note.status, finalizedAt: note.finalizedAt ?? null }
    }

    return metadataById
  })

  /** Screen entries with loaded drafts; drafts exist only for fully loaded content and standalone notes. */
  const visiblePromptIds = $derived(
    errorMessage ? [] : screenPromptIds.filter((promptId) => contentDraftById[promptId])
  )

  const navigablePromptIds = $derived(
    allOrderedScreenPromptIds.filter((promptId) => contentDraftById[promptId])
  )

  const isVirtualContentReady = $derived.by(() => {
    if (errorMessage) return true
    if (isLoading) return false
    if (!screenCollection) return false
    if (!screenCollectionClientState?.hasLoadedInitialData) return false
    return renderedPromptIds.every((promptId) => contentDraftById[promptId])
  })

  const findItems = $derived.by((): PromptCollectionFindItem[] => {
    const nextItems: PromptCollectionFindItem[] = []

    /** Appends one loaded prompt's title and body in screen order. */
    const appendPromptFindItem = (currentPromptId: string): void => {
      const promptDraft = contentDraftById[currentPromptId]
      if (!promptDraft) return
      nextItems.push({
        entityId: currentPromptId,
        rowId: promptEditorRowId(currentPromptId),
        sections: [
          {
            key: PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY,
            text: promptDraft.title
          },
          {
            key: PROMPT_COLLECTION_FIND_BODY_SECTION_KEY,
            text: promptDraft.text
          }
        ]
      })
    }

    if (errorMessage || isFinalMode) {
      for (const currentPromptId of visiblePromptIds) {
        appendPromptFindItem(currentPromptId)
      }
      return nextItems
    }

    /** Loaded visible prompt IDs exclude unresolved screen rows from find. */
    const visiblePromptIdSet = new SvelteSet(visiblePromptIds)
    for (const row of orderedPromptCollectionScreenRows) {
      if (row.kind === 'prompt-editor') {
        if (visiblePromptIdSet.has(row.promptId)) appendPromptFindItem(row.promptId)
        continue
      }
    }

    return nextItems
  })

  const hasManualSelectionSource = (): boolean => {
    if (promptNavigation.screenCollectionId !== screenCollectionId) {
      return false
    }

    return (
      promptNavigation.selectionSource === 'tree-click' ||
      promptNavigation.selectionSource === 'find' ||
      promptNavigation.selectionSource === 'editor-interaction' ||
      promptNavigation.selectionSource === 'category-open' ||
      promptNavigation.selectionSource === 'prompt-create' ||
      promptNavigation.selectionSource === 'prompt-divider-create' ||
      promptNavigation.selectionSource === 'prompt-tree-create' ||
      promptNavigation.selectionSource === 'prompt-move' ||
      promptNavigation.selectionSource === 'category-move' ||
      promptNavigation.selectionSource === 'header' ||
      promptNavigation.selectionSource === 'restore-hold'
    )
  }

  const resolveScrollFollowRow = (
    nextMidlineRow: ActivePromptScreenRow | null
  ): ActivePromptScreenRow | null => {
    // Treat near-zero virtual scroll values as the collection page header.
    if (scrollTopPx < TOP_SCROLL_EPSILON_PX) {
      return { kind: 'collection-header', contentOwnerId: screenCollectionId }
    }

    return nextMidlineRow
  }

  const clearManualSelectionSource = () => {
    const pendingFocus = promptNavigation.promptFocusRequests.pending
    if (
      pendingFocus?.payload.screenCollectionId === screenCollectionId &&
      promptNavigation.selectedRow === promptIdToPromptNavigationRow(pendingFocus.payload.promptId)
    ) {
      return
    }

    if (!hasManualSelectionSource()) {
      return
    }

    const fallbackRow = resolveScrollFollowRow(
      latestMidlinePromptScreenRow ?? activePromptScreenRow
    )
    if (!fallbackRow) {
      return
    }

    setCurrentCollectionSelection(fallbackRow, 'scroll-follow')
  }

  const toPromptNavigationRow = (row: ActivePromptScreenRow): PromptNavigationRow => {
    return row.kind === 'prompt'
      ? `prompt:${row.promptId}`
      : row.kind === 'collection-header'
        ? 'collection-header'
        : 'category-details'
  }

  const toActivePromptScreenRow = (
    contentOwnerId: string,
    row: PromptNavigationRow
  ): ActivePromptScreenRow => {
    return row === 'collection-header'
      ? { kind: 'collection-header', contentOwnerId }
      : row === 'category-details'
        ? { kind: 'category-details', contentOwnerId }
        : { kind: 'prompt', contentOwnerId, promptId: row.slice('prompt:'.length) }
  }

  const toActivePromptScreenTarget = (target: PromptNavigationTarget): ActivePromptScreenRow =>
    toActivePromptScreenRow(target.contentOwnerId, target.row)

  const toPromptCollectionRowId = (row: ActivePromptScreenRow): string => {
    return row.kind === 'collection-header'
      ? PROMPT_COLLECTION_HEADER_ROW_ID
      : row.kind === 'category-details'
        ? categoryEditorRowId(row.contentOwnerId)
        : promptEditorRowId(row.promptId)
  }

  const setContentSectionExpanded = (contentOwnerId: string, isExpanded: boolean) => {
    if (getIsContentSectionExpanded(contentOwnerId) === isExpanded) {
      return
    }

    const stateKey = getContentSectionStateKey(contentOwnerId)
    contentSectionExpandedStates = {
      ...contentSectionExpandedStates,
      [stateKey]: isExpanded
    }

    if (!libraryId || isFinalMode) {
      return
    }

    setPromptCollectionContentSectionExpandedStateWithAutosave(tabView, contentOwnerId, isExpanded)
  }

  const toggleContentSectionExpanded = (contentOwnerId: string) => {
    setContentSectionExpanded(contentOwnerId, !getIsContentSectionExpanded(contentOwnerId))
  }

  const findContentOwnerPath = (contentOwnerId: string): string[] | null => {
    if (contentOwnerId === screenCollectionId) return [screenCollectionId]
    return categoryById[contentOwnerId] ? [screenCollectionId, contentOwnerId] : null
  }

  /** Expands the main-screen sections required to reveal one navigation row. */
  const expandSectionForRow = (
    row: ActivePromptScreenRow,
    expandContent = false
  ): boolean => {
    let changed = false
    if (isFinalMode || row.kind === 'collection-header') return false

    const ownerPath = findContentOwnerPath(row.contentOwnerId) ?? []
    for (const ancestorOwnerId of ownerPath.slice(0, -1)) {
      if (!getIsContentSectionExpanded(ancestorOwnerId)) {
        setContentSectionExpanded(ancestorOwnerId, true)
        changed = true
      }
    }

    if (
      row.kind === 'category-details' &&
      expandContent &&
      !getIsContentSectionExpanded(row.contentOwnerId)
    ) {
      setContentSectionExpanded(row.contentOwnerId, true)
      changed = true
    }

    if (row.kind === 'prompt' && !getIsContentSectionExpanded(row.contentOwnerId)) {
      setContentSectionExpanded(row.contentOwnerId, true)
      changed = true
    }

    return changed
  }

  const selectedNavigationTarget = $derived.by((): ActivePromptScreenRow | null => {
    if (
      promptNavigation.screenCollectionId !== screenCollectionId ||
      !promptNavigation.contentOwnerId ||
      !promptNavigation.selectedRow
    ) {
      return null
    }

    return toActivePromptScreenRow(promptNavigation.contentOwnerId, promptNavigation.selectedRow)
  })

  const activePromptScreenRow = $derived(selectedNavigationTarget)

  const setCurrentCollectionSelection = (
    nextRow: ActivePromptScreenRow | null,
    source: PromptNavigationSource,
    options: {
      forceRequest?: boolean
      contentReveal?: PromptContentRevealPlacement & {
        expandContent?: boolean
      }
      focusPromptId?: string
      treeExpansion?: 'owner' | 'ancestors'
    } = {}
  ) => {
    if (!nextRow) {
      return
    }

    promptNavigation.select({
      screenCollectionId,
      contentOwnerId: nextRow.contentOwnerId,
      row: toPromptNavigationRow(nextRow),
      source,
      forceRequest: options.forceRequest ?? false,
      contentReveal: options.contentReveal,
      focusPromptId: options.focusPromptId,
      treeExpansion: options.treeExpansion
    })
  }

  /** Saves the selected row into the owning tab without changing its viewport. */
  const persistActivePromptScreenRow = () => {
    if (isFinalMode) {
      return
    }

    const selectedTarget = selectedNavigationTarget
    if (!selectedTarget) {
      return
    }

    const libraryId = librarySelection.selectedLibraryId
    if (!libraryId) {
      return
    }

    setPromptCollectionSelectedEntryIdWithAutosave(
      tabView,
      screenCollectionId,
      selectedTarget.contentOwnerId,
      promptNavigationRowToPersistedEntryId(toPromptNavigationRow(selectedTarget))
    )
  }

  // Side effect: include current selection in ongoing session autosaves, including renderer reloads.
  $effect(() => { persistActivePromptScreenRow() })

  const selectCreatedPrompt = (contentOwnerId: string, promptId: string): void => {
    const row = promptIdToPromptNavigationRow(promptId)

    promptNavigation.select({
      screenCollectionId,
      contentOwnerId,
      row,
      source: 'prompt-divider-create',
      forceRequest: true,
      contentReveal: { scrollType: 'minimal' },
      focusPromptId: promptId
    })

    const libraryId = librarySelection.selectedLibraryId
    if (libraryId) {
      setPromptCollectionSelectedEntryIdWithAutosave(
        tabView,
        screenCollectionId,
        contentOwnerId,
        promptNavigationRowToPersistedEntryId(row)
      )
    }
  }

  const promptDragController = createPromptTreePromptDragController({
    getPromptCollections: () => promptCollectionQuery.data
  })

  const scrollToWithinWindowBandWithManualClear: ScrollToWithinWindowBand = (
    rowId,
    offset,
    scrollType,
    scrollPaddingPx
  ) => {
    // Caret visibility adjustments must retain the editor selected by the user's input.
    if (typeof offset === 'number' && promptNavigation.selectionSource !== 'editor-interaction') {
      clearManualSelectionSource()
    }
    return scrollApi?.scrollToWithinWindowBand(rowId, offset, scrollType, scrollPaddingPx)
      ?? (() => {})
  }

  /** Selects an edited prompt without moving content or expanding sidebar categories. */
  const handlePromptInteraction = (target: PromptCollectionPromptTarget): void => {
    setCurrentCollectionSelection({
      kind: 'prompt',
      contentOwnerId: target.contentOwnerId,
      promptId: target.promptId
    }, 'editor-interaction')
  }

  const isSameNavigationTarget = (
    left: PromptNavigationTarget,
    right: PromptNavigationTarget
  ): boolean =>
    left.screenCollectionId === right.screenCollectionId &&
    left.contentOwnerId === right.contentOwnerId &&
    left.row === right.row

  const cancelNavigationTargetRequests = (target: PromptNavigationTarget): void => {
    const expansionRequest = promptNavigation.contentExpansionRequests.pending
    if (expansionRequest && isSameNavigationTarget(expansionRequest.payload, target)) {
      promptNavigation.contentExpansionRequests.cancel(expansionRequest)
    }

    const revealRequest = promptNavigation.contentRevealRequests.pending
    if (revealRequest && isSameNavigationTarget(revealRequest.payload, target)) {
      promptNavigation.contentRevealRequests.cancel(revealRequest)
    }

    const focusRequest = promptNavigation.promptFocusRequests.pending
    if (
      focusRequest?.payload.screenCollectionId === target.screenCollectionId &&
      target.row === promptIdToPromptNavigationRow(focusRequest.payload.promptId)
    ) {
      promptNavigation.promptFocusRequests.cancel(focusRequest)
    }
  }

  const hasCachedPromptCollectionData = (nextPromptCollectionId: string): boolean => {
    const promptCollectionClientState = promptCollectionClientStateCollection.get(nextPromptCollectionId)
    if (!promptCollectionClientState?.hasLoadedInitialData) {
      return false
    }

    const cachedPromptCollection = promptCollectionsCollection.get(nextPromptCollectionId)
    if (!cachedPromptCollection) {
      return false
    }

    for (const promptId of getMarkdownContentIds(cachedPromptCollection)) {
      if (cachedPromptCollection.kind === 'instructionSet') {
        const instructionSet = promptInstructionSetsCollection.get(promptId)
        if (
          !promptInstructionSetClientStateCollection.get(promptId) ||
          !instructionSet ||
          !isPromptInstructionSetFull(instructionSet)
        ) {
          return false
        }
      } else {
        const prompt = promptsCollection.get(promptId)
        if (!promptClientStateCollection.get(promptId) || !prompt || !isPromptFull(prompt)) {
          return false
        }
      }
    }

    return true
  }

  // Side effect: load prompt-collection records and reset local screen state when collection selection changes.
  $effect(() => {
    const libraryId = librarySelection.selectedLibraryId
    if (!libraryId) return

    const nextPromptCollectionLoadKey = `${libraryId}:${screenCollectionId}`
    if (previousPromptCollectionLoadKey === nextPromptCollectionLoadKey) return

    previousPromptCollectionLoadKey = nextPromptCollectionLoadKey
    promptCollectionLoadRequestId += 1
    const requestId = promptCollectionLoadRequestId
    const canUseCachedData = hasCachedPromptCollectionData(screenCollectionId)
    const currentNavigationTarget = selectedNavigationTarget
    /** Only an outstanding reveal is explicit navigation; a retained selection is history. */
    const hasExplicitSelection =
      currentNavigationTarget !== null &&
      promptNavigation.contentRevealRequests.pending?.payload.screenCollectionId === screenCollectionId
    const explicitSelectionTarget = hasExplicitSelection ? currentNavigationTarget : null
    untrack(flushPendingScrollTopWrite)
    /** Saved zero is a real position and must also override saved-item restoration. */
    const savedScrollTop = lookupPromptCollectionScrollTop(tabView, screenCollectionId, screenMode)
    const persistedSelection =
      !explicitSelectionTarget
        ? lookupLibraryPersistedPromptCollectionSelection(tabView, screenCollectionId)
        : null
    const persistedSelectionTarget = persistedSelection
      ? toActivePromptScreenRow(
          persistedSelection.contentOwnerId,
          persistedPromptTreeEntryIdToPromptNavigationRow(persistedSelection.selectedEntryId)
        )
      : null
    const initialSelectionTarget = explicitSelectionTarget ??
      currentNavigationTarget ??
      persistedSelectionTarget ?? {
        kind: 'collection-header',
        contentOwnerId: screenCollectionId
      }
    // Reveals an explicit or persisted selection after its virtual rows are first created.
    const shouldApplyInitialReveal = Boolean(
      explicitSelectionTarget || (!isFinalMode && savedScrollTop === null && persistedSelectionTarget)
    )
    const restoredScrollTop = explicitSelectionTarget ? 0 : (savedScrollTop ?? 0)
    const restoreSelectionSource: PromptNavigationSource =
      (savedScrollTop === null && persistedSelectionTarget) ||
      (!explicitSelectionTarget && restoredScrollTop <= 0)
        ? 'restore-hold'
        : 'restore'

    isLoading = !canUseCachedData
    shouldShowLoadingOverlay = !canUseCachedData
    initialContentRevealRequestId = null
    isCreatingPrompt = false
    errorMessage = null
    initialPromptCollectionScrollTopPx = restoredScrollTop
    scrollTopPx = restoredScrollTop
    latestMidlinePromptScreenRow = isFinalMode ? null : initialSelectionTarget

    if (shouldApplyInitialReveal) {
      const source = explicitSelectionTarget
        ? promptNavigation.selectionSource!
        : restoreSelectionSource
      // Preserves sidebar category alignment when navigation also opens the prompt-collection screen.
      /** Startup placement preserving category alignment while biasing prompt restoration. */
      const initialRevealPlacement: PromptContentRevealPlacement =
        initialSelectionTarget.kind === 'category-details'
          ? {
              scrollType: 'vertical-bias',
              verticalBiasPx: PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX
            }
          : { scrollType: 'midline' }
      const result = promptNavigation.select({
        screenCollectionId,
        contentOwnerId: initialSelectionTarget.contentOwnerId,
        row: toPromptNavigationRow(initialSelectionTarget),
        source,
        forceRequest: true,
        contentReveal: {
          ...initialRevealPlacement,
          expandContent: source === 'category-open'
        },
        focusPromptId:
          (source === 'prompt-create' || source === 'prompt-tree-create') &&
          initialSelectionTarget.kind === 'prompt'
            ? initialSelectionTarget.promptId
            : undefined,
        treeExpansion:
          source === 'prompt-move'
            ? 'owner'
            : source === 'category-open' || source === 'prompt-tree-create'
              ? 'owner'
              : source === 'category-move'
                ? 'ancestors'
                : undefined
      })
      initialContentRevealRequestId = result.contentRevealRequest?.id ?? null
    } else if (!currentNavigationTarget || savedScrollTop !== null) {
      setCurrentCollectionSelection(initialSelectionTarget, restoreSelectionSource, {
        forceRequest: true
      })
    }

    void (async () => {
      try {
        await loadPromptCollectionInitial(libraryId, screenCollectionId)
        if (requestId !== promptCollectionLoadRequestId) return
        isLoading = !hasCachedPromptCollectionData(screenCollectionId)
      } catch (error) {
        if (requestId !== promptCollectionLoadRequestId) return
        errorMessage = error instanceof Error ? error.message : String(error)
        isLoading = false
        const pendingReveal = promptNavigation.contentRevealRequests.pending
        if (pendingReveal?.id === initialContentRevealRequestId) {
          cancelNavigationTargetRequests(pendingReveal.payload)
        }
      }
    })()
  })

  const hasPromptScreenRow = (target: ActivePromptScreenRow): boolean => {
    if (target.kind === 'collection-header') return true
    if (target.kind === 'category-details') {
      return orderedPromptCollectionScreenRows.some(
        (row) =>
          row.kind === 'category-editor' && row.contentOwnerId === target.contentOwnerId
      )
    }
    return visiblePromptIds.includes(target.promptId)
  }

  // Side effect: expand the requested content path once category rows are ready.
  $effect(() => {
    const request = promptNavigation.contentExpansionRequests.pending
    if (!request || request.payload.screenCollectionId !== screenCollectionId) return
    if (!isVirtualContentReady) return

    promptNavigation.contentExpansionRequests.consume(request, (payload) => {
      expandSectionForRow(
        toActivePromptScreenTarget(payload),
        payload.expandContent
      )
    })
  })

  // Side effect: reveal and acknowledge a requested content row once the virtual window is ready.
  $effect(() => {
    const request = promptNavigation.contentRevealRequests.pending
    if (!request || request.payload.screenCollectionId !== screenCollectionId) return
    if (!isVirtualContentReady) return
    if (!viewportMetrics || viewportMetrics.heightPx <= 0) return

    const pendingExpansion = promptNavigation.contentExpansionRequests.pending
    if (pendingExpansion && isSameNavigationTarget(pendingExpansion.payload, request.payload)) {
      return
    }

    const target = toActivePromptScreenTarget(request.payload)
    if (!hasPromptScreenRow(target)) {
      promptNavigation.contentRevealRequests.cancel(request)
      return
    }

    if (!scrollApi) return

    promptNavigation.contentRevealRequests.consume(request, (payload) => {
      const rowId = toPromptCollectionRowId(toActivePromptScreenTarget(payload))
      if (payload.scrollType === 'midline') {
        scrollApi!.scrollToAndTrackRow(rowId, { type: 'midline' })
      } else if (payload.scrollType === 'vertical-bias') {
        scrollApi!.scrollToAndTrackRow(rowId, {
          type: 'vertical-bias',
          verticalBiasPx: payload.verticalBiasPx
        })
      } else {
        scrollApi!.scrollToWithinWindowBand(rowId, 0, payload.scrollType)
      }
    })
  })

  // Side effect: repair deleted category owners and stale prompt selections once rows are loaded.
  $effect(() => {
    if (!isVirtualContentReady) return
    if (isFinalMode) return
    if (activePromptScreenRow && activePromptScreenRow.contentOwnerId !== screenCollectionId && !categoryById[activePromptScreenRow.contentOwnerId]) {
      setCurrentCollectionSelection(
        activePromptScreenRow.kind === 'prompt'
          ? { ...activePromptScreenRow, contentOwnerId: screenCollectionId }
          : { kind: 'collection-header', contentOwnerId: screenCollectionId },
        'restore',
        { forceRequest: true }
      )
      return
    }
    if (!activePromptScreenRow || activePromptScreenRow.kind !== 'prompt') return
    if (navigablePromptIds.includes(activePromptScreenRow.promptId)) return

    setCurrentCollectionSelection(
      activePromptScreenRow.contentOwnerId === screenCollectionId
        ? { kind: 'collection-header', contentOwnerId: screenCollectionId }
        : {
            kind: 'category-details',
            contentOwnerId: activePromptScreenRow.contentOwnerId
      },
      'restore',
      { forceRequest: true }
    )
  })

  /** Creates the collection's content kind, or an empty standalone note, at a divider and selects it. */
  const handleAddPrompt = async (target: PromptCollectionDividerTarget, entryKind: 'content' | 'note') => {
    const rowOwnerCollection = promptCollectionsCollection.get(screenCollectionId)
    if (!rowOwnerCollection || isCreatingPrompt) {
      return
    }

    isCreatingPrompt = true

    if (entryKind === 'note') {
      /** Identity generated before the synchronous optimistic insert so selection can target it. */
      const noteId = compactGuid(window.crypto.randomUUID())
      const persistence = createStandaloneNote(rowOwnerCollection.id, screenMode, target.categoryId, target.previousEntryId, noteId)
      selectCreatedPrompt(target.categoryId ?? rowOwnerCollection.id, noteId)
      await runIpcBestEffort(() => persistence)
    } else if (isInstructionSetCollection) {
      const creation = createPromptInstructionSetInCollection(
        rowOwnerCollection.id,
        target.previousEntryId,
        target.categoryId
      )
      selectCreatedPrompt(target.categoryId ?? rowOwnerCollection.id, creation.instructionSetId)
      await runIpcBestEffort(() => creation.persistence)
    } else {
      const creation = createPromptInCollection(
        rowOwnerCollection.id,
        target.previousEntryId,
        target.categoryId,
        screenMode
      )
      selectCreatedPrompt(target.categoryId ?? rowOwnerCollection.id, creation.promptId)
      await runIpcBestEffort(() => creation.persistence)
    }

    isCreatingPrompt = false
  }

  const handleDeletePrompt = (target: PromptCollectionPromptTarget) => {
    deleteMarkdownContent(screenCollectionId, target.promptId)
  }

  /** Changes one prompt's status within the displayed collection. */
  const handleSetPromptStatus = (promptId: string, status: PromptContentStatus) => {
    setMarkdownContentStatus(screenCollectionId, promptId, status)
  }

  const logicalPromptDropTargets = $derived.by<PromptHandleDropPayload[]>(() => {
    if (!screenCollection || isFinalMode) return []
    /** Linear placement targets spanning Uncategorized and every category. */
    const targets: PromptHandleDropPayload[] = []
    for (const group of getMarkdownContentCategoryOrder(screenCollection, screenMode).categories) {
      targets.push({
        collectionId: screenCollection.id,
        categoryId: group.categoryId,
        targetEntryId: null,
        position: 'after',
        statusSection: screenMode
      })
      for (const entry of group.entries) {
        targets.push({
          collectionId: screenCollection.id,
          categoryId: group.categoryId,
          targetEntryId: entry.id,
          position: 'after',
          statusSection: screenMode
        })
      }
    }
    return targets
  })

  /** Returns active content IDs for one exact category group. */
  const getCategoryEntryIds = (categoryId: string | null): string[] =>
    screenCollection && !isFinalMode
      ? getCategoryContentIds(screenCollection, screenMode, categoryId)
      : []

  const resolveAdjacentPromptMove = (
    target: PromptCollectionPromptTarget,
    direction: 'up' | 'down'
  ) => {
    const currentTargetIndex = logicalPromptDropTargets.findIndex(
      (candidate) =>
        (candidate.categoryId ?? null) === target.categoryId &&
        candidate.targetEntryId === target.promptId &&
        candidate.position === 'after'
    )
    if (currentTargetIndex === -1) return null

    const step = direction === 'up' ? -1 : 1
    for (
      let targetIndex = currentTargetIndex + step;
      targetIndex >= 0 && targetIndex < logicalPromptDropTargets.length;
      targetIndex += step
    ) {
      const dropTarget = logicalPromptDropTargets[targetIndex]
      /** Destination category entry IDs used by no-op detection. */
      const destinationEntryIds = getCategoryEntryIds(dropTarget.categoryId ?? null)
      /** Exact predecessor selected by the adjacent move button. */
      const previousEntryId = resolvePromptDropPreviousEntryId(
        target.categoryId ?? 'uncategorized',
        getCategoryEntryIds(target.categoryId),
        target.promptId,
        { ...dropTarget, collectionId: dropTarget.categoryId ?? 'uncategorized' },
        destinationEntryIds
      )
      if (previousEntryId !== undefined) {
        return {
          ...getPromptLocation(screenCollectionId, target.promptId),
          categoryId: dropTarget.categoryId ?? null,
          previousEntryId
        }
      }
    }
    return null
  }

  const canMovePrompt = (target: PromptCollectionPromptTarget, direction: 'up' | 'down'): boolean =>
    resolveAdjacentPromptMove(target, direction) !== null

  const movePromptToAdjacentTarget = async (
    target: PromptCollectionPromptTarget,
    direction: 'up' | 'down'
  ): Promise<boolean> => {
    /** Complete destination selected by the move button. */
    const location = resolveAdjacentPromptMove(target, direction)
    if (!location) return false
    scrollApi?.compensateForRowMove(
      promptEditorRowId(target.promptId),
      promptCollectionDividerRowId(
        screenCollectionId,
        target.contentOwnerId,
        target.promptId
      ),
      promptCollectionDividerRowId(
        screenCollectionId,
        location.categoryId ?? screenCollectionId,
        location.previousEntryId
      )
    )
    /** Navigation changes only after the shared location mutation succeeds. */
    const didMove = await runIpcBestEffort(async () => {
      await setPromptLocation(screenCollectionId, target.promptId, location)
      return true
    }, () => false)
    if (didMove) {
      handlePromptInteraction({
        ...target,
        categoryId: location.categoryId,
        contentOwnerId: location.categoryId ?? screenCollectionId
      })
    }
    return didMove
  }

  const handleMovePromptUp = (target: PromptCollectionPromptTarget): Promise<boolean> =>
    movePromptToAdjacentTarget(target, 'up')

  const handleMovePromptDown = (target: PromptCollectionPromptTarget): Promise<boolean> =>
    movePromptToAdjacentTarget(target, 'down')

  const handlePromptTreeDrop = (
    source: PromptCollectionPromptTarget,
    dropPayload: PromptHandleDropPayload | null
  ): void =>
    promptDragController.handleDragFinish({
      sourcePayload: {
        fromId: source.promptId,
        location: getPromptLocation(screenCollectionId, source.promptId),
        contentKind
      },
      dropPayload
    })

  const activeHeaderRowId = 'prompt-header' as const
  /** Sampled category constrained to categories owned by the current collection. */
  const activeBreadcrumbCategory = $derived(
    isFinalMode
      ? null
      : (categories.find((category) => category.id === breadcrumbCategoryId) ?? null)
  )
  /** Fixed status-group or instruction set label shown before the current category. */
  const headerGroupLabel = $derived(
    PROMPT_STATUS_FOLDER_REGISTRY[screenMode].label
  )

  const findRenderedPromptRow = (promptId: string): PromptCollectionScreenPromptEditorRow | undefined =>
    orderedPromptCollectionScreenRows.find(
      (row): row is PromptCollectionScreenPromptEditorRow =>
        row.kind === 'prompt-editor' && row.promptId === promptId
    )

  /** Aligns the current category without expanding it or selecting an editor. */
  const handleHeaderCategoryClick = () => {
    if (!scrollApi) return
    setCurrentCollectionSelection(
      { kind: 'category-details', contentOwnerId: activeBreadcrumbCategory!.id },
      'header',
      { forceRequest: true }
    )
    scrollApi.scrollToAndTrackRow(categoryEditorRowId(activeBreadcrumbCategory!.id), {
      type: 'vertical-bias',
      verticalBiasPx: PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX
    })
  }

  /** Returns collection and group breadcrumb clicks to the top without changing category expansion. */
  const handleHeaderCollectionClick = () => {
    if (!scrollApi) return
    setCurrentCollectionSelection(
      { kind: 'collection-header', contentOwnerId: screenCollectionId },
      'header',
      { forceRequest: true }
    )
    scrollApi.scrollToAndTrackRow(PROMPT_COLLECTION_HEADER_ROW_ID, {
      type: 'vertical-bias',
      verticalBiasPx: PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX
    })
  }

  /** Updates the category owning the breadcrumb's padded viewport sample point. */
  const handleBreadcrumbCategoryChange = (categoryId: string | null): void => {
    breadcrumbCategoryId = categoryId
  }

  /** Selects a find target and expands its content immediately without scrolling the main viewport. */
  const handleFindMatchReveal = (match: PromptCollectionFindMatch) => {
    /** Navigation target for the prompt owning this collection-level find match. */
    const targetRow: ActivePromptScreenRow = {
      kind: 'prompt',
      contentOwnerId:
        findRenderedPromptRow(match.entityId)?.contentOwnerId ?? screenCollectionId,
      promptId: match.entityId
    }
    setCurrentCollectionSelection(targetRow, 'find', {
      forceRequest: true,
      treeExpansion: 'owner'
    })
    expandSectionForRow(targetRow)
  }

  const setScrollApi = (nextScrollApi: VirtualWindowScrollApi | null) => {
    scrollApi = nextScrollApi
  }

  const setViewportMetrics = (nextViewportMetrics: VirtualWindowViewportMetrics | null) => {
    viewportMetrics = nextViewportMetrics
  }

  /** Latest scroll offset not yet written to this tab's view. Writing every scroll step re-saved the whole tab
      session per step, so, like Monaco view states, the offset is captured only when tab state is captured. */
  let pendingScrollTopWrite: { mode: PromptCollectionScreenMode; offset: number } | null = null

  /** Writes the pending offset to the tab view, which queues the tab session save. */
  const flushPendingScrollTopWrite = (): void => {
    const pending = pendingScrollTopWrite
    if (!pending) return
    pendingScrollTopWrite = null
    setPromptCollectionScrollTopWithAutosave(tabView, screenCollectionId, pending.mode, pending.offset)
  }

  /** Registry key under which AppShell's tab-state capture flushes this controller's pending offset. */
  const scrollTopSaverKey = `prompt-collection-scroll-top:${nextScrollTopSaverId++}`
  registerMonacoViewStateSaver(scrollTopSaverKey, flushPendingScrollTopWrite)

  // Side effect: write any pending offset and leave the capture registry when the screen unmounts.
  $effect(() => () => {
    unregisterMonacoViewStateSaver(scrollTopSaverKey)
    flushPendingScrollTopWrite()
  })

  /** Records actual virtual offsets, including clamping and explicit navigation results, for the next capture. */
  const handleVirtualScrollTopChange = (nextScrollTop: number) => {
    scrollTopPx = nextScrollTop
    if (!libraryId) return
    // An offset recorded for another status mode belongs to that mode and is written before this one replaces it.
    if (pendingScrollTopWrite && pendingScrollTopWrite.mode !== screenMode) flushPendingScrollTopWrite()
    pendingScrollTopWrite = { mode: screenMode, offset: nextScrollTop }
  }

  /** Copies the visible offset to the destination before the header tab remounts the screen. */
  const preserveScrollForScreenMode = (nextMode: PromptCollectionScreenMode): void => {
    if (!libraryId || nextMode === screenMode) return
    flushPendingScrollTopWrite()
    setPromptCollectionScrollTopWithAutosave(
      tabView, screenCollectionId, nextMode, scrollApi?.getScrollTop() ?? scrollTopPx
    )
  }

  const handleVirtualMidlineRowChange = (nextMidlineRow: ActivePromptScreenRow | null) => {
    latestMidlinePromptScreenRow = nextMidlineRow
    if (hasManualSelectionSource()) return
    setCurrentCollectionSelection(resolveScrollFollowRow(latestMidlinePromptScreenRow), 'scroll-follow')
  }

  const handleVirtualUserScroll = () => {
    clearManualSelectionSource()
    setCurrentCollectionSelection(resolveScrollFollowRow(latestMidlinePromptScreenRow), 'scroll-follow')
  }

  return {
    get libraryId(): string | null {
      return libraryId
    },
    get screenCollectionId(): string {
      return screenCollectionId
    },
    get promptEditorSizingConfig(): PromptEditorSizingConfig {
      return promptEditorSizingConfig
    },
    get contentKind(): PromptCollectionKind {
      return contentKind
    },
    get collectionDisplayName(): string {
      return collectionDisplayName
    },
    get projectName(): string | undefined {
      return collectionProject?.name
    },
    get screenCollection(): PromptCollection | null {
      return screenCollection
    },
    get promptCollections(): PromptCollection[] {
      return promptCollectionQuery.data.filter(
        (currentPromptCollection): currentPromptCollection is PromptCollection =>
          currentPromptCollection !== undefined && projectCollectionIds.includes(currentPromptCollection.id)
      )
    },
    get categories(): Category[] {
      return categories
    },
    get orderedPromptCollectionScreenRows(): PromptCollectionScreenRow[] {
      return orderedPromptCollectionScreenRows
    },
    get visiblePromptIds(): string[] {
      return visiblePromptIds
    },
    get orderedPromptCount(): number {
      return orderedPromptCount
    },
    /** Counts used by every registry-backed filter. */
    get statusGroupCounts(): Record<PromptStatusFolderId, number> {
      return statusGroupCounts
    },
    get finalizedPromptContentOwnerByPromptId(): Record<string, string> {
      return finalizedPromptContentOwnerByPromptId
    },
    get isVirtualContentReady(): boolean {
      return isVirtualContentReady
    },
    get promptDraftById(): Record<string, MarkdownContentDraftRecord> {
      return contentDraftById
    },
    get promptInstructionSetTextById(): Record<string, string> {
      return promptInstructionSetTextById
    },
    get promptMetadataByPromptId(): Record<string, PromptMetadata> {
      return promptMetadataByPromptId
    },
    get errorMessage(): string | null {
      return errorMessage
    },
    get isCreatingPrompt(): boolean {
      return isCreatingPrompt
    },
    get isContentSectionExpanded(): boolean {
      return isContentSectionExpanded
    },
    get contentSectionExpandedByOwnerId(): Record<string, boolean> {
      return contentSectionExpandedByOwnerId
    },
    get initialPromptCollectionScrollTopPx(): number {
      return initialPromptCollectionScrollTopPx
    },
    get findItems(): PromptCollectionFindItem[] {
      return findItems
    },
    get activeHeaderRowId(): 'prompt-header' {
      return activeHeaderRowId
    },
    /** Fixed breadcrumb label for the selected status group or instruction sets. */
    get headerGroupLabel(): string {
      return headerGroupLabel
    },
    /** Optional category segment for the current viewport position. */
    get headerCategoryLabel(): string | null {
      return activeBreadcrumbCategory?.displayName ?? null
    },
    get breadcrumbSampleOffsetPx(): number {
      return BREADCRUMB_SAMPLE_OFFSET_PX
    },
    get isLoadingOverlayVisible(): boolean {
      return isLoadingOverlayVisible
    },
    persistActivePromptScreenRow,
    scrollToWithinWindowBandWithManualClear,
    toggleContentSectionExpanded,
    handleHeaderCategoryClick,
    handleHeaderCollectionClick,
    handleBreadcrumbCategoryChange,
    handleFindMatchReveal,
    handleAddPrompt,
    /** Selects, reveals, and focuses a note separated from an attachment, like a new prompt. */
    handleSeparateNote: selectCreatedPrompt,
    handlePromptInteraction,
    handleDeletePrompt,
    handleSetPromptStatus,
    handleMovePromptUp,
    handleMovePromptDown,
    canMovePrompt,
    handlePromptTreeDrop,
    setScrollApi,
    setViewportMetrics,
    handleVirtualScrollTopChange,
    preserveScrollForScreenMode,
    handleVirtualMidlineRowChange,
    handleVirtualUserScroll
  }
}

export type PromptCollectionScreenController = ReturnType<typeof createPromptCollectionScreenController>
