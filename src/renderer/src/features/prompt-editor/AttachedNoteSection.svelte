<script lang="ts">
  import { getTabStateContext } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import { notesCollection } from '@renderer/data/Collections/NotesCollection'
  import { onMount, untrack } from 'svelte'
  import RotatingChevron from '@renderer/common/cthulhu-ui/layout/RotatingChevron.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import { Scissors } from '@lucide/svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import { createNoteEditorModelUri, type monaco } from '@renderer/common/Monaco'
  import { noteEditorMeasuredHeight } from '@renderer/data/UiState/cache/NoteEditorUiCache.svelte.ts'
  import { mutatePacedNoteUpdate, flushNoteAutosaves } from '@renderer/data/Mutations/NoteMutations'
  import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import MonacoEditorSection from './MonacoEditorSection.svelte'
  import PromptStatusIndicator from './PromptStatusIndicator.svelte'
  import { formatPromptModifiedRelative, formatPromptModifiedFull } from './promptModifiedTime'
  import { syncMonacoOverflowHost } from './monacoOverflowHost'
  import { ATTACHED_NOTE_HEADER_HEIGHT_PX, type AttachedNoteLayout } from './attachedNoteSizing'
  import type { PromptEditorSizingConfig } from './promptEditorSizing'

  /** Note presentation and virtual-row services supplied by the owning editor. */
  let { attachment, sizingConfig, widthPx, devicePixelRatio, rowId, hydrationPriority, shouldDehydrate,
    overlayRowElement, overflowPadding, fixedHeightPx, scrollToWithinWindowBand, ontoggle, onseparate, onInteraction, onEditorLifecycle, hasEditingFocus, onArrowUpAtStart }: {
    /** Authoritative note and its current visibility and measurements. */
    attachment: AttachedNoteLayout
    /** Shared typography and the note's line limits after the prompt claims its share. */
    sizingConfig: PromptEditorSizingConfig
    /** Card width used to key wrapped-height measurements. */
    widthPx: number
    /** Current display scaling used by the measurement cache. */
    devicePixelRatio: number
    /** Owning virtual row for cursor scrolling. */
    rowId: string
    /** Priority shared with the owning prompt editor. */
    hydrationPriority: number
    /** Releases Monaco while its virtual row is resizing. */
    shouldDehydrate: boolean
    /** Unclipped virtual-row overlay for Monaco popups. */
    overlayRowElement?: HTMLDivElement | null
    /** Positions popups at the note editor's origin. */
    overflowPadding: string
    /** Exact editor height chosen by a resizable layout instead of the note's content; that layout also scrolls beyond the last line. */
    fixedHeightPx?: number
    /** Keeps the note caret within the collection viewport. */
    scrollToWithinWindowBand?: ScrollToWithinWindowBand
    /** Toggles persisted note visibility. */
    ontoggle: () => void
    /** Separates the expanded note into a standalone entry; absent while its owner is finalized. */
    onseparate?: () => void
    /** Selects the owning prompt after a note edit. */
    onInteraction?: () => void
    /** Supplies note focus to the owning card's move shortcuts. */
    onEditorLifecycle: (editor: monaco.editor.IStandaloneCodeEditor, active: boolean) => void
    /** Checks focus in the owning title, body, or note before routing wheel input. */
    hasEditingFocus: () => boolean
    /** Returns to the owner's body when ArrowUp is pressed at the note's first cursor position. */
    onArrowUpAtStart: () => void
  } = $props()
  /** Note shown by this keyed instance; stays readable after Separate Note clears the attachment before unmount. */
  const noteId = untrack(() => attachment.note.id)
  /** Separate models prevent note edits from affecting prompt text. */
  const modelUri = createNoteEditorModelUri(noteId)
  /** Relative dates refresh while the section remains mounted. */
  let nowMs = $state(Date.now())
  /** Unclipped Monaco popup container. */
  let overflowHost = $state<HTMLDivElement | null>(null)
  /** Independently positioned wrapper for the note's popup origin. */
  let overflowPaddingHost = $state<HTMLDivElement | null>(null)
  /** Retains the caret and internal scroll when hiding and revealing the note. */
  const editorViewStates = getTabStateContext()?.editorViewStates
  /** Note cursor and viewport in this tab and screen. */
  let viewStateJson = $state<string | null>(untrack(() => editorViewStates?.[noteId] ?? null))

  // Side effect: refresh the relative timestamp and release the note popup host on unmount.
  onMount(() => {
    /** Matches the prompt metadata's refresh cadence. */
    const interval = window.setInterval(() => { nowMs = Date.now() }, 60_000)
    return () => {
      window.clearInterval(interval)
      overflowPaddingHost?.remove()
    }
  })

  // Side effect: align the note's popup host without shifting the prompt's separate host.
  $effect(() => {
    /** Hidden notes release their popup DOM along with Monaco. */
    const next = syncMonacoOverflowHost({
      overlayRowElement: attachment.visible ? overlayRowElement : null,
      overflowHost, overflowPaddingHost, padding: overflowPadding
    })
    overflowHost = next.overflowHost
    overflowPaddingHost = next.overflowPaddingHost
    if (overflowPaddingHost) {
      overflowPaddingHost.style.position = 'absolute'
      overflowPaddingHost.style.inset = '0'
    }
  })
</script>

<!-- The collapsed header remains visible even though Monaco releases its resources. -->
<Separator />
<div class="attached-note-header" style={`height:${ATTACHED_NOTE_HEADER_HEIGHT_PX}px;`} data-hidden={!attachment.visible}>
  <button
    type="button"
    class="attached-note-toggle"
    data-testid="attached-note-header"
    aria-expanded={attachment.visible}
    aria-label={attachment.visible ? 'Collapse attached note' : 'Expand attached note'}
    onclick={ontoggle}
  >
    {#if attachment.visible}
      <PromptStatusIndicator isEdited={attachment.isEdited} testId="attached-note-indicator" class="attached-note-indicator" />
    {/if}
    <RotatingChevron expanded={attachment.visible} size={18} iconSize={18} class="attached-note-chevron" />
    <span class="attached-note-copy">
      <span class="attached-note-title text-sm leading-5">Attached Note</span>
      <span class="attached-note-metadata text-xs" data-testid="attached-note-metadata"
        title={attachment.visible ? formatPromptModifiedFull(attachment.note.modifiedAt) : undefined}>
        {attachment.visible ? `Updated ${formatPromptModifiedRelative(attachment.note.modifiedAt, nowMs)}` : 'Hidden'}
      </span>
    </span>
  </button>
  {#if attachment.visible && onseparate}
    <IconButton
      icon={Scissors}
      label="Separate Note"
      title="Separate Note"
      size="compact-large-icon"
      testId="attached-note-separate-button"
      onclick={onseparate}
    />
  {/if}
</div>
{#if attachment.visible}
  <Separator />
  <MonacoEditorSection
    class="attached-note-body"
    testId="attached-note-editor"
    initialValue={attachment.note.noteText}
    initialViewStateJson={viewStateJson}
    viewStateCaptureKey={`note:${noteId}`}
    onViewStateCapture={(value) => {
      viewStateJson = value
      // A separated note inherits this caret and scroll because its editor uses the same view-state key.
      if (editorViewStates && value && notesCollection.has(noteId)) editorViewStates[noteId] = value
    }}
    {modelUri}
    containerWidthPx={widthPx}
    placeholderHeightPx={fixedHeightPx ?? attachment.editorHeightPx}
    {fixedHeightPx}
    scrollBeyondLastLine={fixedHeightPx !== undefined}
    overflowWidgetsDomNode={overflowHost}
    {sizingConfig}
    {hydrationPriority}
    {shouldDehydrate}
    {rowId}
    {scrollToWithinWindowBand}
    {onEditorLifecycle}
    {hasEditingFocus}
    {onArrowUpAtStart}
    findSectionKey="attached-note"
    onBlur={() => { void runIpcBestEffort(flushNoteAutosaves) }}
    onChange={(text, meta) => {
      // Reads by ID, so a Monaco event arriving after Separate Note clears the attachment cannot throw.
      /** Layout notifications must not mark or save unchanged note text. */
      const textChanged = text !== notesCollection.get(noteId)!.noteText
      noteEditorMeasuredHeight.record(`${noteId}:${sizingConfig.fontSize}`, {
        measuredHeightPx: meta.contentHeightPx, widthPx, devicePixelRatio
      }, textChanged)
      if (textChanged) {
        onInteraction?.()
        mutatePacedNoteUpdate({ noteId, noteText: text }, AUTOSAVE_MS)
      }
    }}
  />
{/if}

<style>
  /* Full-width row holding the expand toggle and the trailing Separate Note action. */
  .attached-note-header {
    align-items: center;
    background: var(--ui-card-normal-surface);
    display: flex;
    min-width: 0;
    padding-right: 12px;
    position: relative;
    transition: background-color var(--ui-animation-duration-standard) ease;
    width: 100%;
  }
  .attached-note-header:has(.attached-note-toggle:is(:hover, :focus-visible)) {
    background: var(--ui-neutral-subtle-action-hover-fill);
  }
  .attached-note-toggle {
    align-items: center;
    align-self: stretch;
    background: transparent;
    border: 0;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: flex;
    flex: 1 1 auto;
    gap: 9px;
    min-width: 0;
    padding: 0 12px 0 21px;
    text-align: left;
  }
  /* The header spans the clipped editor card, so it draws the shared focus outline inside. */
  .attached-note-toggle:focus-visible {
    outline-offset: -2px;
  }
  .attached-note-copy {
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
  }
  .attached-note-title {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }
  .attached-note-header[data-hidden='true'] .attached-note-title {
    color: var(--ui-secondary-text);
    font-weight: var(--font-weight-normal);
  }
  .attached-note-toggle:is(:hover, :focus-visible) :global(.attached-note-chevron),
  .attached-note-toggle:is(:hover, :focus-visible) .attached-note-title {
    color: var(--ui-normal-text);
  }
  .attached-note-toggle:is(:hover, :focus-visible) .attached-note-metadata {
    color: var(--ui-secondary-text);
  }
  .attached-note-metadata {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .attached-note-header :global(.attached-note-indicator) {
    inset: 0 auto 0 0;
    position: absolute;
    width: 2px;
  }
</style>
