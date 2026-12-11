<script lang="ts">
  import { onMount } from 'svelte'
  import type { monaco } from '@renderer/common/Monaco'
  import AutoSizingMonacoEditor from './AutoSizingMonacoEditor.svelte'
  import MonacoEditorPlaceholder from './MonacoEditorPlaceholder.svelte'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import type { PromptCollectionFindRequest, PromptCollectionFindSelection } from '../prompt-collections/find/promptCollectionFindTypes'
  import type { PromptEditorSizingConfig } from './promptEditorSizing'
  import {
    cancelMonacoHydration,
    enqueueMonacoHydration,
    isMonacoHydrationQueuePaused,
    pauseMonacoHydrationForFrame,
    updateMonacoHydrationPriority,
    type MonacoHydrationEntry
  } from './monacoHydrationQueue'

  type Props = {
    initialValue: string
    initialViewStateJson?: string | null
    viewStateCaptureKey?: string
    modelUri: monaco.Uri
    containerWidthPx: number
    placeholderHeightPx: number
    overflowWidgetsDomNode: HTMLElement
    hydrationPriority: number
    shouldDehydrate: boolean
    rowId: string
    sizingConfig: PromptEditorSizingConfig
    /** Optional exact editor height that disables content-based vertical resizing. */
    fixedHeightPx?: number
    /** Lets the last line scroll to the top of a fixed-height editor, as in VS Code. */
    scrollBeyondLastLine?: boolean
    /** Checks whether this editor or a related editing field owns wheel scrolling. */
    hasEditingFocus?: () => boolean
    scrollToWithinWindowBand?: ScrollToWithinWindowBand
    onImmediateHydrationRequest?: (request: (() => Promise<void>) | null) => void
    onHydrationChange?: (isHydrated: boolean) => void
    onChange?: (
      value: string,
      meta: {
        didResize: boolean
        heightPx: number
        /** Unclamped wrapped content height retained across virtualization. */
        contentHeightPx: number
        selection: PromptCollectionFindSelection | null
      }
    ) => void
    onBlur?: () => void
    onEditorLifecycle?: (editor: monaco.editor.IStandaloneCodeEditor, isActive: boolean) => void
    findSectionKey: string
    findRequest?: PromptCollectionFindRequest | null
    onFindMatchReveal?: (
      handler: ((query: string, matchIndex: number) => number | null) | null
    ) => void
    onSelectionChange?: (selection: PromptCollectionFindSelection) => void
    onViewStateCapture?: (viewStateJson: string | null) => void
    /** Moves focus to the field above when ArrowUp is pressed at the first cursor position. */
    onArrowUpAtStart?: () => void
    /** Moves focus to the field below when ArrowDown is pressed at the last cursor position. */
    onArrowDownAtEnd?: () => void
    class?: string
  }

  let {
    initialValue,
    initialViewStateJson,
    viewStateCaptureKey,
    modelUri,
    containerWidthPx,
    placeholderHeightPx,
    overflowWidgetsDomNode,
    hydrationPriority,
    shouldDehydrate,
    rowId,
    sizingConfig,
    fixedHeightPx,
    scrollBeyondLastLine,
    hasEditingFocus,
    scrollToWithinWindowBand,
    onImmediateHydrationRequest,
    onHydrationChange,
    onChange,
    onBlur,
    onEditorLifecycle,
    findSectionKey,
    findRequest,
    onFindMatchReveal,
    onSelectionChange,
    onViewStateCapture,
    onArrowUpAtStart,
    onArrowDownAtEnd,
    class: className
  }: Props = $props()

  let isHydrated = $state(false)
  let editorInstance = $state<monaco.editor.IStandaloneCodeEditor | null>(null)
  let queuedEntry: MonacoHydrationEntry | null = null
  let lastReportedHydration = $state<boolean | null>(null)
  let hydrationReadyPromise: Promise<void> | null = null
  let resolveHydrationReady: (() => void) | null = null

  const resolveEditorReady = () => {
    resolveHydrationReady?.()
    hydrationReadyPromise = null
    resolveHydrationReady = null
  }

  const waitForEditorReady = (): Promise<void> => {
    if (editorInstance) return Promise.resolve()
    hydrationReadyPromise ??= new Promise<void>((resolve) => {
      resolveHydrationReady = resolve
    })
    return hydrationReadyPromise
  }

  const handleEditorLifecycle = (
    editor: monaco.editor.IStandaloneCodeEditor,
    isActive: boolean
  ) => {
    if (isActive) {
      editorInstance = editor
      resolveEditorReady()
    } else if (editorInstance === editor) {
      editorInstance = null
    }
    onEditorLifecycle?.(editor, isActive)
    reportHydration(isActive)
  }

  const reportHydration = (nextIsHydrated: boolean) => {
    if (lastReportedHydration === nextIsHydrated) return
    lastReportedHydration = nextIsHydrated
    onHydrationChange?.(nextIsHydrated)
  }

  const requestImmediateHydration = async (): Promise<void> => {
    if (shouldDehydrate) return
    if (isMonacoHydrationQueuePaused()) return
    if (!isHydrated) {
      if (queuedEntry) {
        cancelMonacoHydration(queuedEntry)
        queuedEntry = null
      }
      const resumeHydration = pauseMonacoHydrationForFrame()
      isHydrated = true
      resumeHydration()
    }
    await waitForEditorReady()
  }

  // Side effect: expose immediate hydration and clean up queued entries on unmount.
  onMount(() => {
    onImmediateHydrationRequest?.(requestImmediateHydration)
    return () => {
      if (queuedEntry) {
        cancelMonacoHydration(queuedEntry)
      }
      resolveEditorReady()
      reportHydration(false)
      onImmediateHydrationRequest?.(null)
    }
  })

  // Side effect: manage hydration and report state for virtual window anchoring.
  $effect(() => {
    if (shouldDehydrate) {
      if (queuedEntry) {
        cancelMonacoHydration(queuedEntry)
        queuedEntry = null
      }
      if (isHydrated) {
        isHydrated = false
      }
      reportHydration(false)
      return
    }
    if (!queuedEntry && !isHydrated) {
      queuedEntry = enqueueMonacoHydration(hydrationPriority, () => {
        queuedEntry = null
        isHydrated = true
      })
    }
  })

  // Side effect: keep queued hydration priority aligned with scroll updates.
  $effect(() => {
    if (!queuedEntry) return
    if (shouldDehydrate) return
    updateMonacoHydrationPriority(queuedEntry, hydrationPriority)
  })
</script>

{#if isHydrated}
  <AutoSizingMonacoEditor
    class={className}
    {initialValue}
    {initialViewStateJson}
    {viewStateCaptureKey}
    {modelUri}
    {containerWidthPx}
    {overflowWidgetsDomNode}
    {rowId}
    {sizingConfig}
    {fixedHeightPx}
    {scrollBeyondLastLine}
    {hasEditingFocus}
    {scrollToWithinWindowBand}
    {onChange}
    {onBlur}
    onEditorLifecycle={handleEditorLifecycle}
    {findSectionKey}
    {findRequest}
    {onFindMatchReveal}
    {onSelectionChange}
    {onViewStateCapture}
    {onArrowUpAtStart}
    {onArrowDownAtEnd}
  />
{:else}
  <MonacoEditorPlaceholder class={className} heightPx={placeholderHeightPx} {sizingConfig} />
{/if}
