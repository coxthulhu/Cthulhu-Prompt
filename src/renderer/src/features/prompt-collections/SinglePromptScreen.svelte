<script lang="ts">
  import { collectionItemLabel } from '@shared/domain/prompt-collection/PromptCollection'
  import { onMount, untrack } from 'svelte'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { X } from '@lucide/svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import { getWorkspaceSelectionContext } from '@renderer/app/WorkspaceSelectionContext'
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
    PROMPT_STATUS_FOLDER_REGISTRY,
    PromptStatus
  } from '@shared/domain/prompt/Prompt'
  import { isPromptTemplateFull, PromptTemplateStatus } from '@shared/domain/prompt-template/PromptTemplate'
  import { getPromptDisplayTitle } from '@shared/domain/prompt/promptFallbackTitle'
  import { createPromptTreePromptDragController } from '@renderer/features/prompt-tree/promptTreeDrag'
  import type { CollectionSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import PromptEditor from '../prompt-editor/PromptEditor.svelte'
  import PromptTemplateEditor from '../prompt-editor/PromptTemplateEditor.svelte'
  import NoteEditor from '../prompt-editor/NoteEditor.svelte'
  import PromptCopyWorkflow from '../prompt-editor/PromptCopyWorkflow.svelte'
  import {
    buildNoteDraftRecord,
    buildPromptDraftRecord,
    buildTemplateDraftRecord
  } from '../prompt-editor/markdownContentDraftRecord'
  import type { AttachedNoteLayout } from '../prompt-editor/attachedNoteSizing'
  import PromptCollectionFindIntegration from './find/PromptCollectionFindIntegration.svelte'
  import {
    PROMPT_COLLECTION_FIND_BODY_SECTION_KEY,
    PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY
  } from './find/promptCollectionFindSectionKeys'
  import PromptCollectionHeaderBar from './PromptCollectionHeaderBar.svelte'
  import { buildPromptCollectionBreadcrumb } from './promptCollectionBreadcrumb'
  import { findCollectionProject } from '@shared/domain/workspace/Project'
  import { promptEditorRowId } from './promptCollectionRowIds'
  import { deleteMarkdownContent, setMarkdownContentStatus } from './markdownContentActions'
  import { PROMPT_COLLECTION_CATEGORY_TOP_OFFSET_PX } from './promptCollectionScrollOffsets'

  /** Full-screen editor for one prompt or template, shown beside the unchanged collection sidebar. */
  let { sidebarModeData }: {
    /** Project mode state that owns the open prompt, its collection, and its status group. */
    sidebarModeData: CollectionSidebarModeData
  } = $props()

  /** Collection and prompt fixed for this keyed screen instance, which remounts when either changes. */
  const collectionId = untrack(() => sidebarModeData.collectionId!)
  const promptId = untrack(() => sidebarModeData.openPromptId!)
  /** Virtual-row identity reused by find and Monaco cursor measurements. */
  const rowId = promptEditorRowId(promptId)
  const workspaceId = getWorkspaceSelectionContext().selectedWorkspaceId!
  const promptNavigation = getPromptNavigationContext()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  const collectionQuery = liveCollections.promptCollections
  const promptQuery = liveCollections.prompts
  const templateQuery = liveCollections.promptTemplates
  const promptClientStateQuery = liveCollections.promptClientStates
  const templateClientStateQuery = liveCollections.promptTemplateClientStates
  const categoryQuery = liveCollections.categories
  const noteQuery = liveCollections.notes
  const noteVisibilityQuery = liveCollections.attachedNoteUiStates
  const noteClientStateQuery = liveCollections.noteClientStates
  const workspaceQuery = liveCollections.workspaces
  /** Project that owns this collection, shown first in the breadcrumb like the collection screen. */
  const collectionProject = $derived.by(() => {
    /** Current workspace owns all loaded project records. */
    const workspace = workspaceQuery.data.find((candidate) => candidate.id === workspaceId)
    return workspace && findCollectionProject(workspace, collectionId)
  })

  /** Whether this collection's full content is loaded, including after a restart into this screen. */
  let isLoaded = $state(promptCollectionClientStateCollection.get(collectionId)?.hasLoadedInitialData ?? false)
  /** Measured editor area that the screen-layout editor fills. */
  let editorAreaWidthPx = $state(0)
  let editorAreaHeightPx = $state(0)
  /** Template selection and copy confirmation shared with the collection screen. */
  let copyWorkflow = $state<PromptCopyWorkflow | null>(null)

  const collection = $derived(collectionQuery.data.find((candidate) => candidate.id === collectionId) ?? null)
  /** Drives editor labels, copy behavior, and the workflow shown for this tab. */
  const contentKind = $derived(collection?.kind ?? 'prompt')
  /** Template collections read the template entity and editor model. */
  const isTemplateCollection = $derived(contentKind === 'template')
  /** Standalone note open in this screen, absent for prompts and templates. */
  const note = $derived(
    noteQuery.data.find((candidate): candidate is StandaloneNote => candidate.id === promptId && candidate.kind === 'standalone')
  )
  /** Full prompt, template, or standalone note, or null while unloaded or after deletion. */
  const content = $derived.by(() => {
    if (note) return note
    if (isTemplateCollection) {
      const template = templateQuery.data.find((candidate) => candidate.id === promptId)
      return template && isPromptTemplateFull(template) ? template : null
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
  const status = $derived(content?.status ?? (isTemplateCollection ? PromptTemplateStatus.Active : PromptStatus.Todo))
  /** Status group currently owning the content. */
  const statusFolder = $derived(getPromptStatusFolderDefinition(status))
  /** Category owning the content in its status group, or null when uncategorized. */
  const categoryId = $derived(
    // The collection and content are read so category moves recompute this location.
    isOpenable && collection && content ? getPromptLocation(collection.id, content.id).categoryId : null
  )
  const categoryLabel = $derived(
    categoryId ? (categoryQuery.data.find((category) => category.id === categoryId)?.displayName ?? null) : null
  )
  /** Canonical template titles used to label a prompt's template selection. */
  const templateTitleById = $derived(
    Object.fromEntries(templateQuery.data.map((template) => [template.id, getPromptDisplayTitle(template)]))
  )
  /** Full template text applied when copying a prompt. */
  const promptTemplateTextById = $derived(
    Object.fromEntries(
      templateQuery.data.flatMap((template) => (isPromptTemplateFull(template) ? [[template.id, template.templateText]] : []))
    )
  )
  /** Editor view model for the open content. */
  const draft = $derived.by(() => {
    if (!content) return null
    if ('noteText' in content) {
      return buildNoteDraftRecord(content, noteClientStateQuery.data.find((state) => state.id === promptId)?.isEdited ?? false)
    }
    if ('templateText' in content) {
      return buildTemplateDraftRecord(
        content,
        templateClientStateQuery.data.find((state) => state.id === promptId)?.isEdited ?? false
      )
    }
    return buildPromptDraftRecord(
      content,
      templateTitleById,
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
        (state) => state.workspaceId === workspaceId && state.noteId === note.id
      )?.visible ?? false,
      isEdited: noteClientStateQuery.data.find((state) => state.id === note.id)?.isEdited ?? false,
      // The screen layout sizes the note itself, so no content-based height is reserved.
      editorHeightPx: 0
    }
  })
  const ContentEditor = $derived(note ? NoteEditor : isTemplateCollection ? PromptTemplateEditor : PromptEditor)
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
      if (typeof offset === 'number' || offset() !== null) return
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
        await loadPromptCollectionInitial(workspaceId, collectionId)
        isLoaded = true
      },
      () => sidebarModeData.closeOpenPrompt()
    )
  })

  // Side effect: return to the collection view once the content is deleted, finalized, or moved away.
  $effect(() => {
    if (isLoaded && (!isOpenable || statusFolder.ordering === 'finalizedAt')) sidebarModeData.closeOpenPrompt()
  })

  // Side effect: keep the sidebar's status group and highlighted row on the content as it moves.
  $effect(() => {
    if (!isOpenable || statusFolder.ordering !== 'category') return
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
            ? { label: collectionProject.name, onclick: sidebarModeData.clear }
            : null,
          collection: {
            label: collection?.displayName ?? '',
            onclick: () => navigateToCollectionRow(collectionId, 'collection-header')
          },
          statusGroup: {
            label: PROMPT_STATUS_FOLDER_REGISTRY[statusFolder.id].label,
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
            {workspaceId}
            screenCollectionId={collectionId}
            promptCollectionId={collectionId}
            {promptId}
            {attachment}
            promptDraftRecord={draft}
            {rowId}
            virtualWindowWidthPx={editorAreaWidthPx}
            devicePixelRatio={window.devicePixelRatio}
            rowHeightPx={editorAreaHeightPx}
            hydrationPriority={0}
            shouldDehydrate={false}
            copyTemplateTexts={copyWorkflow?.getCopyTemplateTexts(draft.templates) ?? []}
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
                isTemplateCollection ? PromptTemplateStatus.Archived : PromptStatus.Archived
              )}
            onTemplateSelect={isTemplateCollection || note
              ? undefined
              : () => copyWorkflow?.openTemplateSelection(promptId, 'set-template')}
            onCopyWithTemplate={isTemplateCollection || note
              ? undefined
              : () => copyWorkflow!.openTemplateSelection(promptId, 'copy-with-template')}
            onCopySuccess={isTemplateCollection || note ? undefined : () => copyWorkflow?.handlePromptCopySuccess(promptId)}
            onBeforeCopy={isTemplateCollection || note ? undefined : () => copyWorkflow!.confirmPromptCopy(promptId)}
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

<PromptCopyWorkflow
  bind:this={copyWorkflow}
  {workspaceId}
  {contentKind}
  promptDraftById={draft ? { [promptId]: draft } : {}}
  {promptTemplateTextById}
  getStatus={() => status}
  onSetPromptStatus={(_promptId, nextStatus) => setMarkdownContentStatus(collectionId, promptId, nextStatus)}
/>
