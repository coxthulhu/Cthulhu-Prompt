<script lang="ts">
  import { collectionItemLabel } from '@shared/domain/prompt-collection/PromptCollection'
  import { onMount, untrack } from 'svelte'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { X } from '@lucide/svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import { getLibrarySelectionContext } from '@renderer/app/LibrarySelectionContext'
  import {
    getPromptNavigationContext,
    promptIdToPromptNavigationRow,
    type PromptNavigationRow
  } from '@renderer/app/PromptNavigationContext.svelte.ts'
  import { promptCollectionClientStateCollection } from '@renderer/data/Collections/PromptCollectionClientStateCollection'
  import { loadPromptCollectionInitial } from '@renderer/data/Queries/PromptCollectionQuery'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import { getPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
  import { getMarkdownContentIds } from '@shared/domain/markdown-content/MarkdownContent'
  import { getStandaloneNoteIds, type StandaloneNote } from '@shared/domain/note/Note'
  import {
    getPromptStatusFolderDefinition,
    isPromptFull,
    PromptStatus
  } from '@shared/domain/prompt/Prompt'
  import { isPromptWorkflowFull, PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
  import { getPromptDisplayTitle } from '@shared/domain/prompt/promptFallbackTitle'
  import { createPromptTreePromptDragController } from '@renderer/features/prompt-tree/promptTreeDrag'
  import type { CollectionSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import PromptEditor from '../prompt-editor/PromptEditor.svelte'
  import PromptWorkflowEditor from '../prompt-editor/PromptWorkflowEditor.svelte'
  import NoteEditor from '../prompt-editor/NoteEditor.svelte'
  import PromptCopyController from '../prompt-editor/PromptCopyController.svelte'
  import {
    buildNoteDraftRecord,
    buildPromptDraftRecord,
    buildWorkflowDraftRecord
  } from '../prompt-editor/markdownContentDraftRecord'
  import type { AttachedNoteLayout } from '../prompt-editor/attachedNoteSizing'
  import PromptCollectionFindIntegration from './find/PromptCollectionFindIntegration.svelte'
  import {
    PROMPT_COLLECTION_FIND_BODY_SECTION_KEY,
    PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY
  } from './find/promptCollectionFindSectionKeys'
  import PromptCollectionHeaderBar from './PromptCollectionHeaderBar.svelte'
  import { buildPromptCollectionBreadcrumb } from './promptCollectionBreadcrumb'
  import { findCollectionProject } from '@shared/domain/library/Project'
  import { promptEditorRowId } from './promptCollectionRowIds'
  import { deleteMarkdownContent, setMarkdownContentStatus } from './markdownContentActions'
  import { PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX } from './promptCollectionScrollOffsets'

  /** Full-screen editor for one prompt or workflow, shown beside the unchanged collection sidebar. */
  let { sidebarModeData }: {
    /** Project mode state that owns the open prompt, its collection, and its status group. */
    sidebarModeData: CollectionSidebarModeData
  } = $props()

  /** Collection and prompt fixed for this keyed screen instance, which remounts when either changes. */
  const collectionId = untrack(() => sidebarModeData.collectionId!)
  const promptId = untrack(() => sidebarModeData.openPromptId!)
  /** Virtual-row identity reused by find and Monaco cursor measurements. */
  const rowId = promptEditorRowId(promptId)
  const libraryId = getLibrarySelectionContext().selectedLibraryId!
  const promptNavigation = getPromptNavigationContext()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  const collectionQuery = liveCollections.promptCollections
  const promptQuery = liveCollections.prompts
  const workflowQuery = liveCollections.promptWorkflows
  const promptClientStateQuery = liveCollections.promptClientStates
  const workflowClientStateQuery = liveCollections.promptWorkflowClientStates
  const categoryQuery = liveCollections.categories
  const noteQuery = liveCollections.notes
  const noteVisibilityQuery = liveCollections.attachedNoteUiStates
  const noteClientStateQuery = liveCollections.noteClientStates
  const libraryQuery = liveCollections.libraries
  /** Project that owns this collection, shown first in the breadcrumb like the collection screen. */
  const collectionProject = $derived.by(() => {
    /** Current library owns all loaded project records. */
    const library = libraryQuery.data.find((candidate) => candidate.id === libraryId)
    return library && findCollectionProject(library, collectionId)
  })

  /** Whether this collection's full content is loaded, including after a restart into this screen. */
  let isLoaded = $state(promptCollectionClientStateCollection.get(collectionId)?.hasLoadedInitialData ?? false)
  /** Measured editor area that the screen-layout editor fills. */
  let editorAreaWidthPx = $state(0)
  let editorAreaHeightPx = $state(0)
  /** Workflow selection and copy confirmation shared with the collection screen. */
  let copyController = $state<PromptCopyController | null>(null)

  const collection = $derived(collectionQuery.data.find((candidate) => candidate.id === collectionId) ?? null)
  /** Drives editor labels, copy behavior, and the status folders shown for this tab. */
  const contentKind = $derived(collection?.kind ?? 'prompt')
  /** Workflow collections read the workflow entity and editor model. */
  const isWorkflowCollection = $derived(contentKind === 'workflow')
  /** Standalone note open in this screen, absent for prompts and workflows. */
  const note = $derived(
    noteQuery.data.find((candidate): candidate is StandaloneNote => candidate.id === promptId && candidate.kind === 'standalone')
  )
  /** Full prompt, workflow, or standalone note, or null while unloaded or after deletion. */
  const content = $derived.by(() => {
    if (note) return note
    if (isWorkflowCollection) {
      const workflow = workflowQuery.data.find((candidate) => candidate.id === promptId)
      return workflow && isPromptWorkflowFull(workflow) ? workflow : null
    }
    const prompt = promptQuery.data.find((candidate) => candidate.id === promptId)
    return prompt && isPromptFull(prompt) ? prompt : null
  })
  /** Whether the content still belongs to this collection. */
  const isInCollection = $derived(
    collection !== null && (note ? getStandaloneNoteIds(collection) : getMarkdownContentIds(collection)).includes(promptId)
  )
  /** Content can be shown only while it is loaded and still in this collection. */
  const isOpenable = $derived(isLoaded && content !== null && isInCollection)
  const status = $derived(content?.status ?? (isWorkflowCollection ? PromptWorkflowStatus.Active : PromptStatus.Todo))
  /** Status group currently owning the content. */
  const statusFolder = $derived(getPromptStatusFolderDefinition(status))
  /** Finalized entries appear directly under the collection, even when saved with a category. */
  const categoryId = $derived(
    // The collection and content are read so category moves recompute this location.
    isOpenable && !statusFolder.isFinal && collection && content
      ? getPromptLocation(collection.id, content.id).categoryId
      : null
  )
  const categoryLabel = $derived(
    categoryId ? (categoryQuery.data.find((category) => category.id === categoryId)?.displayName ?? null) : null
  )
  /** Canonical workflow titles used to label a prompt's workflow selection. */
  const workflowTitleById = $derived(
    Object.fromEntries(workflowQuery.data.map((workflow) => [workflow.id, getPromptDisplayTitle(workflow)]))
  )
  /** Full workflow text applied when copying a prompt. */
  const promptWorkflowTextById = $derived(
    Object.fromEntries(
      workflowQuery.data.flatMap((workflow) => (isPromptWorkflowFull(workflow) ? [[workflow.id, workflow.workflowText]] : []))
    )
  )
  /** Editor view model for the open content. */
  const draft = $derived.by(() => {
    if (!content) return null
    if ('noteText' in content) {
      return buildNoteDraftRecord(content, noteClientStateQuery.data.find((state) => state.id === promptId)?.isEdited ?? false)
    }
    if ('workflowText' in content) {
      return buildWorkflowDraftRecord(
        content,
        workflowClientStateQuery.data.find((state) => state.id === promptId)?.isEdited ?? false
      )
    }
    return buildPromptDraftRecord(
      content,
      workflowTitleById,
      promptClientStateQuery.data.find((state) => state.id === promptId)?.isEdited ?? false
    )
  })
  /** Attached note with its persisted visibility shared with the collection screen. */
  const attachment = $derived.by((): AttachedNoteLayout | undefined => {
    const note = noteQuery.data.find((candidate) => candidate.id === draft?.attachedNoteId)
    if (note?.kind !== 'attached') return undefined
    return {
      note,
      visible: noteVisibilityQuery.data.find(
        (state) => state.libraryId === libraryId && state.noteId === note.id
      )?.visible ?? false,
      isEdited: noteClientStateQuery.data.find((state) => state.id === note.id)?.isEdited ?? false,
      // The screen layout sizes the note itself, so no content-based height is reserved.
      editorHeightPx: 0
    }
  })
  const ContentEditor = $derived(note ? NoteEditor : isWorkflowCollection ? PromptWorkflowEditor : PromptEditor)
  const promptDragController = createPromptTreePromptDragController({
    getPromptCollections: () => collectionQuery.data
  })

  /** Selects one collection-screen row with a reveal, which also closes this screen. */
  const navigateToCollectionRow = (contentOwnerId: string, row: PromptNavigationRow): void => {
    promptNavigation.select({
      screenCollectionId: collectionId,
      contentOwnerId,
      row,
      source: 'header',
      forceRequest: true,
      contentReveal: row.startsWith('prompt:')
        ? { scrollType: 'midline' }
        : { scrollType: 'vertical-bias', verticalBiasPx: PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX }
    })
  }

  /** Opens a note separated from this screen's attachment and asks its editor to take focus like a new prompt. */
  const openSeparatedNote = (noteId: string): void => {
    promptNavigation.select({
      screenCollectionId: collectionId,
      contentOwnerId: categoryId ?? collectionId,
      row: promptIdToPromptNavigationRow(noteId),
      source: 'editor-interaction',
      forceRequest: true,
      focusPromptId: noteId
    })
    sidebarModeData.openPrompt(noteId)
  }

  /** Runs a find measurement once the editor is ready; Monaco reveals the match within its own viewport. */
  const revealFindMatch: ScrollToWithinWindowBand = (_rowId, offset) => {
    /** Pending retry frame while the target section hydrates. */
    let frameId = 0
    const attempt = (): void => {
      if (typeof offset !== 'function' || offset() !== null) return
      frameId = window.requestAnimationFrame(attempt)
    }
    attempt()
    return () => window.cancelAnimationFrame(frameId)
  }

  // Side effect: load the collection when this screen is restored before the collection view loaded it.
  onMount(() => {
    if (isLoaded) return
    void runIpcBestEffort(
      async () => {
        await loadPromptCollectionInitial(libraryId, collectionId)
        isLoaded = true
      },
      () => sidebarModeData.closeOpenPrompt()
    )
  })

  // Follow the open entry in the sidebar until it disappears or moves into a different final group.
  $effect(() => {
    if (!isLoaded) return
    if (!isOpenable || (statusFolder.isFinal && statusFolder.id !== sidebarModeData.screenMode)) {
      sidebarModeData.closeOpenPrompt()
      return
    }
    const groupId = statusFolder.id
    const contentOwnerId = categoryId ?? collectionId
    untrack(() => {
      if (groupId !== sidebarModeData.screenMode) sidebarModeData.followOpenPromptGroup(groupId)
      promptNavigation.select({
        screenCollectionId: collectionId,
        contentOwnerId,
        row: promptIdToPromptNavigationRow(promptId),
        source: 'editor-interaction',
        forceRequest: true,
        treeExpansion: 'owner',
        // A note separated in the previous screen keeps the focus request made before this screen mounted.
        focusPromptId: promptNavigation.promptFocusRequests.pending?.payload.promptId === promptId ? promptId : undefined
      })
    })
  })

  // Side effect: leave this screen when sidebar or path navigation asks the collection view to reveal a row.
  $effect(() => {
    if (promptNavigation.contentRevealRequests.pending?.payload.screenCollectionId === collectionId) {
      sidebarModeData.closeOpenPrompt()
    }
  })
</script>

<PromptCollectionFindIntegration
  items={draft
    ? [{
        entityId: promptId,
        rowId,
        sections: [
          { key: PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY, text: draft.title },
          { key: PROMPT_COLLECTION_FIND_BODY_SECTION_KEY, text: draft.text }
        ]
      }]
    : []}
  scrollToWithinWindowBand={revealFindMatch}
>
  {#snippet children(findControls)}
    <main class="relative flex min-h-0 flex-1 flex-col" data-testid="single-prompt-screen">
      <PromptCollectionHeaderBar
        isReady={isOpenable && draft !== null}
        segments={buildPromptCollectionBreadcrumb({
          project: collectionProject
            ? { label: collectionProject.name, onclick: sidebarModeData.showAll }
            : null,
          collection: {
            label: collection?.displayName ?? '',
            onclick: () => navigateToCollectionRow(collectionId, 'collection-header')
          },
          statusGroup: {
            label: statusFolder.label,
            onclick: () => navigateToCollectionRow(collectionId, 'collection-header')
          },
          category: categoryId && categoryLabel
            ? { label: categoryLabel, onclick: () => navigateToCollectionRow(categoryId, 'category-details') }
            : null,
          prompt: {
            label: draft ? getPromptDisplayTitle(draft) : '',
            onclick: () => navigateToCollectionRow(categoryId ?? collectionId, promptIdToPromptNavigationRow(promptId))
          }
        })}
        findLabel={`Find in ${note ? 'Note' : collectionItemLabel[contentKind]} (Control + F)`}
        onFind={findControls.toggleFindDialog}
      >
        {#snippet pathActions()}
          <IconButton
            icon={X}
            iconSize={18}
            label="Return to collection view"
            title="Return to collection view"
            size="compact"
            baseVariant="muted"
            hoverVariant="glyph"
            textBaseline
            testId="single-prompt-return-button"
            onclick={sidebarModeData.closeOpenPrompt}
          />
        {/snippet}
      </PromptCollectionHeaderBar>

      <div
        class="min-h-0 flex-1"
        bind:clientWidth={editorAreaWidthPx}
        bind:clientHeight={editorAreaHeightPx}
      >
        {#if isOpenable && draft && editorAreaHeightPx > 0}
          <ContentEditor
            {contentKind}
            layout="screen"
            onClose={sidebarModeData.closeOpenPrompt}
            {libraryId}
            screenCollectionId={collectionId}
            promptCollectionId={collectionId}
            {promptId}
            {attachment}
            promptDraftRecord={draft}
            initialText={note ? undefined : categoryQuery.data.find((category) => category.id === categoryId)?.initialPromptText}
            {rowId}
            virtualWindowWidthPx={editorAreaWidthPx}
            devicePixelRatio={window.devicePixelRatio}
            rowHeightPx={editorAreaHeightPx}
            hydrationPriority={0}
            shouldDehydrate={false}
            copyWorkflowTexts={copyController?.getCopyWorkflowTexts(draft.workflows) ?? []}
            screenMode={statusFolder.id}
            {status}
            finalizedAt={content?.finalizedAt ?? null}
            isFirstPrompt
            isLastPrompt
            onDelete={() => deleteMarkdownContent(collectionId, promptId)}
            onArchive={() =>
              setMarkdownContentStatus(
                collectionId,
                promptId,
                isWorkflowCollection ? PromptWorkflowStatus.Archived : PromptStatus.Archived
              )}
            onRestore={contentKind !== 'prompt' && status === PromptWorkflowStatus.Archived
              ? () => setMarkdownContentStatus(collectionId, promptId, PromptWorkflowStatus.Active)
              : undefined}
            onWorkflowSelect={isWorkflowCollection || note
              ? undefined
              : () => copyController?.openWorkflowSelection(promptId, 'set-workflow')}
            onCopyWithWorkflow={isWorkflowCollection || note
              ? undefined
              : () => copyController!.openWorkflowSelection(promptId, 'copy-with-workflow')}
            onCopySuccess={isWorkflowCollection || note ? undefined : () => copyController?.handlePromptCopySuccess(promptId)}
            onBeforeCopy={isWorkflowCollection || note ? undefined : () => copyController!.confirmPromptCopy(promptId)}
            onStatusChange={contentKind !== 'prompt'
              ? undefined
              : (nextStatus) => setMarkdownContentStatus(collectionId, promptId, nextStatus)}
            onMoveUp={() => Promise.resolve(false)}
            onMoveDown={() => Promise.resolve(false)}
            onPromptTreeDrop={(dropPayload) =>
              promptDragController.handleDragFinish({
                sourcePayload: {
                  fromId: promptId,
                  location: getPromptLocation(collectionId, promptId),
                  contentKind: collection!.kind
                },
                dropPayload
              })}
            onSeparateNote={openSeparatedNote}
          />
        {/if}
      </div>
    </main>
  {/snippet}
</PromptCollectionFindIntegration>

<PromptCopyController
  bind:this={copyController}
  {libraryId}
  {contentKind}
  promptDraftById={draft ? { [promptId]: draft } : {}}
  {promptWorkflowTextById}
  getStatus={() => status}
  onSetPromptStatus={(_promptId, nextStatus) => setMarkdownContentStatus(collectionId, promptId, nextStatus)}
/>
