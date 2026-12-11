<script module lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIcon } from '@lucide/svelte'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import type { PromptCollectionFindRequest, PromptCollectionFindSelection } from '../prompt-collections/find/promptCollectionFindTypes'

  export type PromptEditorTitleRowProps = {
    /** Optional attached-note and open-editor toolbar controls. */
    trailingActions?: Snippet
    /** Collection search state used to decorate title occurrences without taking focus. */
    findRequest?: PromptCollectionFindRequest | null
    title: string
    draftText: string
    /** Category starter text; an untitled body that still equals it counts as blank. */
    initialText?: string
    copyText?: string
    modifiedAt?: string | null
    onTitleChange?: (value: string) => void
    /** Selects the editor when a title-toolbar button is activated by mouse or keyboard. */
    onToolbarInteraction?: () => void
    fallbackTitle?: string
    rowId?: string
    scrollToWithinWindowBand?: ScrollToWithinWindowBand
    onDelete?: () => void
    /** Archives a prompt through the shared final-status mutation. */
    onArchive?: () => void
    /** Restores an archived workflow to the top of Active. */
    onRestore?: () => void
    onWorkflowSelect?: () => void
    onCopyWithWorkflow?: () => Promise<boolean>
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt status changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
    onStatusChange?: (status: import('@shared/domain/prompt/Prompt').PromptStatus) => void
    onSelectionChange?: (selection: PromptCollectionFindSelection) => void
    /** Moves focus to the body, placing its caret at the start for ArrowDown. */
    onTitleEditorFocus?: (atStart: boolean) => void | Promise<void>
    inputRef?: HTMLInputElement | null
    metadataWorkflowLabel?: string | null
    metadataWorkflowState?: 'not-selected' | 'no-workflow' | 'selected'
    tokenCount: number
    icon?: LucideIcon
    copyLabel?: string
    copyTitle?: string
    deleteLabel?: string
    deleteDialogTitle?: string
    deleteDialogDescription?: string
    finalizedAt?: string | null
    status?: import('@shared/domain/prompt/Prompt').PromptContentStatus
    isEdited?: boolean
    compactLayout?: boolean
    /** Standalone notes use italic titles, note metadata, and no Copy button. */
    isNote?: boolean
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import SplitIconButton from '@renderer/common/cthulhu-ui/buttons/SplitIconButton.svelte'
  import type { DropdownPopupMoreOptionsItem } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupMoreOptions.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import PromptEditorButtonBar from './PromptEditorButtonBar.svelte'
  import PromptEditorStatusControl from './PromptEditorStatusControl.svelte'
  import PromptStatusIndicator from './PromptStatusIndicator.svelte'
  import EditorMetadataRow from './EditorMetadataRow.svelte'
  import { Archive, FileText, Layers, Trash2, Undo2 } from '@lucide/svelte'
  import { isPromptStatus, PROMPT_STATUS_BEHAVIORS, PromptStatus } from '@shared/domain/prompt/Prompt'
  import { formatPromptModifiedFull, formatPromptModifiedRelative } from './promptModifiedTime'
  import { getPromptCollectionFindContext } from '../prompt-collections/find/promptCollectionFindContext'
  import { PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY } from '../prompt-collections/find/promptCollectionFindSectionKeys'

  let {
    trailingActions: renderTrailingActions,
    findRequest,
    title,
    draftText,
    initialText = '',
    copyText,
    modifiedAt = null,
    onTitleChange,
    onToolbarInteraction,
    fallbackTitle = '',
    rowId,
    scrollToWithinWindowBand,
    onDelete,
    onArchive,
    onRestore,
    onWorkflowSelect,
    onCopyWithWorkflow,
    onCopySuccess,
    onBeforeCopy,
    onStatusChange,
    onSelectionChange,
    onTitleEditorFocus,
    inputRef = $bindable(null),
    metadataWorkflowLabel = 'Workflow',
    metadataWorkflowState = 'not-selected',
    tokenCount,
    icon = FileText,
    copyLabel,
    copyTitle,
    deleteLabel = 'Delete task',
    deleteDialogTitle = 'Delete Task',
    deleteDialogDescription = 'Are you sure you want to permanently delete this task?',
    finalizedAt = null,
    status = PromptStatus.Todo,
    isEdited = false,
    compactLayout = false,
    isNote = false
  }: PromptEditorTitleRowProps = $props()

  /** Shared Monaco search implementation keeps title decoration ranges consistent with counts. */
  const findContext = getPromptCollectionFindContext()
  /** Invisible text mirror whose backgrounds show through the native input. */
  let titleMirror = $state<HTMLDivElement | null>(null)
  /** Horizontal input offset applied to the highlight mirror. */
  let titleScrollLeft = $state(0)
  /** Literal, case-insensitive occurrences while the find dialog is open. */
  const titleMatches = $derived(
    findRequest?.isOpen && findRequest.query
      ? (findContext?.findMatchesInText(title, findRequest.query) ?? [])
      : []
  )
  /** Only explicit find navigation decorates a current match, matching Monaco's passive opening. */
  const currentTitleMatchIndex = $derived(
    findRequest?.shouldSelectActiveMatch &&
      findRequest.activeSectionKey === PROMPT_COLLECTION_FIND_TITLE_SECTION_KEY
      ? findRequest.activeSectionMatchIndex
      : null
  )

  /** Keep match backgrounds aligned when the native input scrolls during editing. */
  const syncTitleScroll = () => {
    titleScrollLeft = inputRef?.scrollLeft ?? 0
  }

  // Side effect: reveal a navigated title occurrence horizontally without changing focus or selection.
  $effect(() => {
    if (currentTitleMatchIndex == null || !titleMatches.length || !inputRef || !titleMirror) return
    /** Current occurrence's geometry in the unscrolled mirror. */
    const match = titleMirror.querySelector<HTMLElement>('[data-current="true"]')
    if (!match) return
    const input = inputRef
    const revealMatch = () => {
      const width = input.clientWidth
      if (!width) return
      const start = match.offsetLeft
      const end = start + match.offsetWidth
      if (start < input.scrollLeft) {
        input.scrollLeft = start
      } else if (end > input.scrollLeft + width) {
        input.scrollLeft = Math.min(start, end - width)
      }
      titleScrollLeft = input.scrollLeft
    }
    revealMatch()
    // Track size only while this input has a match to keep in view.
    const observer = new ResizeObserver(revealMatch)
    observer.observe(input)
    return () => observer.disconnect()
  })

  // Delete dialog state keeps confirmation behavior with the isolated delete section.
  let isDeleteDialogOpen = $state(false)
  // Derived placeholder text shows the fallback title when the title is empty.
  const titlePlaceholder = $derived.by(() =>
    title.trim().length === 0 ? `${fallbackTitle}...` : 'Title...'
  )
  const tokenCountLabel = $derived(`${tokenCount} ${tokenCount === 1 ? 'token' : 'tokens'}`)
  let nowMs = $state(Date.now())
  const modifiedRelativeLabel = $derived(
    modifiedAt ? formatPromptModifiedRelative(modifiedAt, nowMs) : ''
  )
  const modifiedUpdatedLabel = $derived(
    modifiedRelativeLabel ? `Updated ${modifiedRelativeLabel}` : ''
  )
  const modifiedFullLabel = $derived(modifiedAt ? formatPromptModifiedFull(modifiedAt) : '')
  /** Relative timestamp shared by Completed and Archived metadata. */
  const finalizedRelativeLabel = $derived(
    finalizedAt ? formatPromptModifiedRelative(finalizedAt, nowMs) : ''
  )
  /** Status-aware label for the prompt's current finalization time. */
  const finalizedLabel = $derived(
    finalizedRelativeLabel ? `${status} ${finalizedRelativeLabel}` : ''
  )
  /** Full finalization timestamp exposed as metadata hover text. */
  const finalizedFullLabel = $derived(finalizedAt ? formatPromptModifiedFull(finalizedAt) : '')
  // Side effect: keep the relative modified label fresh while the prompt collection stays open.
  onMount(() => {
    const intervalId = window.setInterval(() => {
      nowMs = Date.now()
    }, 60_000)

    return () => {
      window.clearInterval(intervalId)
    }
  })

  const handleTitleInput = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    if (!onTitleChange) return
    onTitleChange(input.value)

    if (!scrollToWithinWindowBand || !rowId) return
    const rowElement = input.closest('[data-virtual-window-row]') as HTMLElement | null
    if (!rowElement) return

    const inputRect = input.getBoundingClientRect()
    const rowRect = rowElement.getBoundingClientRect()
    const centerOffsetPx = inputRect.top - rowRect.top + inputRect.height / 2
    scrollToWithinWindowBand(rowId, centerOffsetPx, 'minimal')
  }

  /** Captures button activation before dropdowns or destructive actions handle the click. */
  const trackToolbarInteraction = (node: HTMLDivElement) => {
    /** Native clicks include Enter/Space activation and clicks on nested button icons. */
    const handleClick = (event: MouseEvent) => {
      /** Only enabled controls count; clicking toolbar spacing does not select the editor. */
      const button = (event.target as Element).closest('button')
      if (button && !button.disabled) onToolbarInteraction?.()
    }
    node.addEventListener('click', handleClick, true)
    return {
      /** Releases the capture listener when this toolbar unmounts. */
      destroy() {
        node.removeEventListener('click', handleClick, true)
      }
    }
  }

  const handleTitleFocus = (event: FocusEvent) => {
    const input = event.currentTarget as HTMLInputElement
    input.focus({ preventScroll: true })
    handleSelectionChange(event)
  }

  const handleSelectionChange = (event: Event) => {
    // Releasing a find shortcut or modifier does not move the title cursor or cancel its pending reveal.
    if (event instanceof KeyboardEvent && ['F3', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
    const input = event.currentTarget as HTMLInputElement
    const startOffset = input.selectionStart ?? input.value.length
    const endOffset = input.selectionEnd ?? startOffset
    onSelectionChange?.({ startOffset, endOffset })
  }

  const handleTitleKeydown = (event: KeyboardEvent) => {
    /** Modified Enter and arrow keys keep their native input behavior. */
    const isUnmodified = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
    const isPlainEnter = event.key === 'Enter' && isUnmodified
    /** ArrowDown moves to the body's start rather than its retained selection. */
    const isPlainArrowDown = event.key === 'ArrowDown' && isUnmodified
    if (!isPlainEnter && !isPlainArrowDown) return
    if (!onTitleEditorFocus) return
    event.preventDefault()
    void onTitleEditorFocus(isPlainArrowDown)
  }

  const handleCopySuccess = async () => {
    await onCopySuccess?.()
    /** Optional status transition configured for successful copying. */
    const nextStatus = isPromptStatus(status) ? PROMPT_STATUS_BEHAVIORS[status].copyStatus : undefined
    if (nextStatus) await onStatusChange?.(nextStatus)
  }

  /** Whether the prompt has no title and its body is empty or still exactly its category's starter text. */
  const isBlank = $derived(
    title.trim().length === 0 && (draftText.trim().length === 0 || draftText === initialText)
  )

  // The delete action immediately removes blank prompts and confirms deletion for nonblank prompts.
  const handleDeleteClick = () => {
    if (!onDelete) return
    if (!isBlank) {
      isDeleteDialogOpen = true
      return
    }

    onDelete()
  }

  /** Whether the split button's primary action archives this nonblank prompt. */
  const isArchiveDefaultAction = $derived(
    onArchive !== undefined && status !== PromptStatus.Archived && !isBlank
  )
  /** Main split-button icon matching its current default action. */
  const DeletePrimaryIcon = $derived(isArchiveDefaultAction ? Archive : Trash2)
  /** Accessible main split-button label matching its current default action. */
  const deletePrimaryLabel = $derived(isArchiveDefaultAction ? deleteLabel.replace('Delete', 'Archive') : deleteLabel)
  /** Alternate action offered by the prompt delete split button. */
  const deleteMoreOptions = $derived.by<DropdownPopupMoreOptionsItem[]>(() => [
    isArchiveDefaultAction
      ? {
          id: 'delete',
          label: deleteDialogTitle,
          detail: `Permanently ${deleteLabel.toLowerCase()}`,
          icon: Trash2,
          testId: 'prompt-delete-menu-item'
        }
      : {
          id: 'archive',
          label: deleteDialogTitle.replace('Delete', 'Archive'),
          detail: 'Move to Archived',
          icon: Archive,
          testId: 'prompt-archive-menu-item'
        }
  ])

  /** Runs the split button's context-sensitive primary action. */
  const handleDeletePrimaryClick = () => {
    if (isArchiveDefaultAction) {
      onArchive?.()
      return
    }
    handleDeleteClick()
  }

  /** Runs the split button action selected from its one-item dropdown. */
  const handleDeleteMoreOptionsSelect = (item: DropdownPopupMoreOptionsItem) => {
    if (item.id === 'archive') {
      onArchive?.()
      return
    }
    handleDeleteClick()
  }

  // Confirming closes the dialog before deleting the prompt.
  const handleConfirmDelete = () => {
    if (!onDelete) return
    isDeleteDialogOpen = false
    onDelete()
  }

  // Cancelling closes the delete dialog without changing the prompt.
  const handleCancelDelete = () => {
    isDeleteDialogOpen = false
  }
</script>

<div class="prompt-editor-title-row" data-layout={compactLayout ? 'compact' : 'default'}>
  <!-- Reserve the indicator column so Todo titles stay aligned with other statuses. -->
  <PromptStatusIndicator
    {status}
    {isEdited}
    testId="prompt-title-status-indicator"
    class="prompt-editor-title-status-indicator"
  />

  <div class="prompt-editor-title-main">
    <IconCell {icon} variant="title" />

    <div class="prompt-editor-title-copy grid min-w-0 gap-1">
      {#if onTitleChange}
        <div class="prompt-editor-title-field">
          <div class="prompt-editor-title-highlights text-sm leading-5" class:italic={isNote} aria-hidden="true">
            <div
              class="prompt-editor-title-mirror"
              bind:this={titleMirror}
              style:transform={`translateX(${-titleScrollLeft}px)`}
            >
              {#each titleMatches as match, index (match.startOffset)}
                {title.slice(index === 0 ? 0 : titleMatches[index - 1].endOffset, match.startOffset)}<span
                  class="prompt-editor-title-match"
                  data-testid="prompt-title-find-match"
                  data-current={index === currentTitleMatchIndex}
                >{title.slice(match.startOffset, match.endOffset)}</span>
              {/each}{title.slice(titleMatches.at(-1)?.endOffset ?? 0)}
            </div>
          </div>
          <input
            data-testid="prompt-title"
            placeholder={titlePlaceholder}
            value={title}
            bind:this={inputRef}
            oninput={(event) => {
              handleTitleInput(event)
              handleSelectionChange(event)
            }}
            onfocus={handleTitleFocus}
            onkeydown={handleTitleKeydown}
            onkeyup={handleSelectionChange}
            onmouseup={handleSelectionChange}
            onselect={handleSelectionChange}
            onscroll={syncTitleScroll}
            class="prompt-editor-title-input text-sm leading-5"
            class:italic={isNote}
          />
        </div>
      {:else}
        <p class="prompt-editor-title-text text-sm">{title}</p>
      {/if}

      <EditorMetadataRow class="prompt-editor-metadata-row">
        {#if isNote}
          <span class="prompt-editor-metadata-note italic" data-testid="prompt-note-label">Note</span>
          <SeparatorDot />
          {#if finalizedAt}
            <span data-testid="prompt-finalized-time" title={finalizedFullLabel}>{finalizedLabel}</span>
          {:else if modifiedAt}
            <span data-testid="prompt-modified-time" title={modifiedFullLabel}>{modifiedUpdatedLabel}</span>
          {/if}
        {:else}
        {#if metadataWorkflowLabel}
          <span
            class="prompt-editor-metadata-workflow"
            data-workflow-state={metadataWorkflowState}
            title={metadataWorkflowLabel}
          >
            <Layers class="prompt-editor-metadata-workflow-icon h-3 w-3 shrink-0" />
            {metadataWorkflowLabel}
          </span>
        {/if}
        {#if metadataWorkflowLabel && modifiedAt}
          <SeparatorDot />
        {/if}
        {#if modifiedAt}
          <span data-testid="prompt-modified-time" title={modifiedFullLabel}>
            {modifiedUpdatedLabel}
          </span>
        {/if}
        {#if metadataWorkflowLabel || modifiedAt}
          <SeparatorDot />
        {/if}
        <span data-testid="prompt-token-count">{tokenCountLabel}</span>
        {#if finalizedAt}
          <SeparatorDot />
          <span data-testid="prompt-finalized-time" title={finalizedFullLabel}>
            {finalizedLabel}
          </span>
        {/if}
        {/if}
      </EditorMetadataRow>
    </div>
  </div>

  <div class="prompt-editor-title-actions" use:trackToolbarInteraction>
    <!-- Standalone notes have no copy actions, so only their trailing actions remain. -->
    <div class="prompt-editor-title-button-bar">
      {#if !isNote}
        <PromptEditorButtonBar
          {draftText}
          {copyText}
          {onWorkflowSelect}
          {onCopyWithWorkflow}
          workflowSelectionState={metadataWorkflowState}
          {copyLabel}
          {copyTitle}
          onCopySuccess={handleCopySuccess}
          {onBeforeCopy}
        />
        <Separator orientation="vertical" class="prompt-editor-title-actions-separator" />
      {/if}
      <IconButtonBar>
        {@render renderTrailingActions?.()}
      </IconButtonBar>
    </div>

    {#if onStatusChange && isPromptStatus(status)}
      <Separator orientation="vertical" class="prompt-editor-title-actions-separator" />
      <PromptEditorStatusControl {status} {onStatusChange} />
    {/if}

    {#if onDelete}
      <Separator orientation="vertical" class="prompt-editor-title-actions-separator" />
      <IconButtonBar class="prompt-editor-title-delete-section">
        {#if onRestore}
          <IconButton
            icon={Undo2}
            label="Restore to Active"
            title="Restore to Active"
            testId="workflow-restore-button"
            onclick={onRestore}
          />
        {/if}
        {#if onArchive && status !== PromptStatus.Archived}
          <SplitIconButton
            icon={DeletePrimaryIcon}
            label={deletePrimaryLabel}
            title={deletePrimaryLabel}
            moreOptions={deleteMoreOptions}
            mainHoverVariant={isArchiveDefaultAction ? 'neutral' : 'danger'}
            moreOptionsHoverVariant="neutral"
            testId={isArchiveDefaultAction ? 'prompt-archive-button' : 'prompt-delete-button'}
            moreOptionsTestId="prompt-delete-more-options-button"
            menuTestId="prompt-delete-more-options-menu"
            onclick={handleDeletePrimaryClick}
            onselect={handleDeleteMoreOptionsSelect}
          />
        {:else}
          <IconButton
            icon={Trash2}
            label={deleteLabel}
            title={deleteLabel}
            hoverVariant="danger"
            testId="prompt-delete-button"
            onclick={handleDeleteClick}
          />
        {/if}
      </IconButtonBar>
    {/if}
  </div>
</div>

{#if onDelete}
  <ConfirmationDialog
    bind:open={isDeleteDialogOpen}
    title={deleteDialogTitle}
    description={deleteDialogDescription}
    confirmText="Delete"
    confirmTestId="prompt-confirm-delete-button"
    oncancel={handleCancelDelete}
    onconfirm={handleConfirmDelete}
  />
{/if}

<style>
  .prompt-editor-title-row {
    align-items: center;
    display: grid;
    grid-template-columns: 2px minmax(0, 1fr) auto;
    height: 100%;
    min-width: 0;
  }

  .prompt-editor-title-row[data-layout='compact'] {
    grid-template-columns: 2px minmax(0, 1fr);
    grid-template-rows: 56px 53px;
  }

  .prompt-editor-title-row :global(.prompt-editor-title-status-indicator) {
    align-self: stretch;
  }

  .prompt-editor-title-row[data-layout='compact'] :global(.prompt-editor-title-status-indicator) {
    grid-row: 1 / -1;
  }

  .prompt-editor-title-main {
    align-items: center;
    display: grid;
    gap: 8px;
    grid-template-columns: 40px minmax(0, 1fr);
    min-width: 0;
    padding: 8px;
  }

  .prompt-editor-title-row[data-layout='compact'] .prompt-editor-title-main {
    grid-column: 2;
    grid-row: 1;
  }

  .prompt-editor-title-actions {
    align-items: center;
    align-self: stretch;
    display: flex;
    gap: 12px;
    min-width: 0;
    padding-right: 12px;
  }

  .prompt-editor-title-row[data-layout='compact'] .prompt-editor-title-actions {
    border-top: 1px solid var(--ui-neutral-normal-border);
    grid-column: 2;
    grid-row: 2;
    justify-content: space-between;
    padding-left: 16px;
  }

  /* Stretches to the row height so its separator spans the same height as the section separators. */
  .prompt-editor-title-button-bar {
    align-items: center;
    align-self: stretch;
    display: flex;
    gap: 12px;
    min-width: 0;
  }

  :global(.prompt-editor-title-actions-separator.cthulhuUiSeparator) {
    --cthulhu-ui-separator-color: var(--ui-neutral-normal-border);
    align-self: stretch;
    flex: 0 0 1px;
    height: auto;
  }

  .prompt-editor-title-row[data-layout='compact']
    :global(.prompt-editor-title-actions-separator.cthulhuUiSeparator) {
    display: none;
  }

  .prompt-editor-title-input,
  .prompt-editor-title-text {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
    height: 20px;
    min-width: 0;
    outline: none;
    width: 100%;
  }

  .prompt-editor-title-field {
    position: relative;
    min-width: 0;
    height: 20px;
  }

  .prompt-editor-title-input {
    position: relative;
    display: block;
  }

  .prompt-editor-title-highlights {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    color: transparent;
    font-weight: var(--font-weight-semibold);
  }

  .prompt-editor-title-mirror {
    position: relative;
    width: max-content;
    white-space: pre;
  }

  .prompt-editor-title-match {
    background-color: var(--ui-search-match-fill);
  }

  .prompt-editor-title-match[data-current='true'] {
    background-color: var(--ui-search-current-fill);
  }

  .prompt-editor-title-input::placeholder {
    color: var(--ui-secondary-text);
  }

  /* Find-selected title text exposes the yellow mirror instead of the native selection tint. */
  .prompt-editor-title-field:has(.prompt-editor-title-match[data-current='true']) .prompt-editor-title-input::selection {
    background-color: var(--ui-ghost-surface);
  }

  .prompt-editor-metadata-note {
    color: var(--ui-normal-text);
  }

  .prompt-editor-metadata-workflow {
    align-items: center;
    display: inline-flex;
    gap: 4px;
  }

  .prompt-editor-metadata-workflow[data-workflow-state='not-selected'] {
    color: var(--ui-secondary-text);
  }

  .prompt-editor-metadata-workflow[data-workflow-state='no-workflow'] {
    color: var(--ui-muted-text);
  }

  .prompt-editor-metadata-workflow[data-workflow-state='selected'] {
    color: var(--ui-normal-text);
  }

</style>
