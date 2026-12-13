<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { monaco } from '@renderer/common/Monaco'
  import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
  import { SCROLL_IDLE_TIMEOUT_MS } from '@renderer/common/scrollTimings'
  import { isMonacoSuggestWidgetVisible } from '@renderer/common/monacoKeyboardContext'
  import { FindController } from 'monaco-editor/esm/vs/editor/contrib/find/browser/findController'
  import { FindModelBoundToEditorModel } from '@codingame/monaco-vscode-api/vscode/vs/editor/contrib/find/browser/findModel'
  import type { ScrollToWithinWindowBand } from '@renderer/common/virtual-window/virtualWindowTypes'
  import { registerMonacoEditor, unregisterMonacoEditor } from './MonacoEditorRegistry'
  import { disposeMonacoWhenIdle } from './monacoDisposalQueue'
  import {
    registerMonacoViewStateSaver,
    unregisterMonacoViewStateSaver
  } from './MonacoViewStateRegistry'
  import {
    clampMonacoHeightPx,
    getMinMonacoHeightPx,
    type PromptEditorSizingConfig
  } from './promptEditorSizing'
  import type { PromptCollectionFindRequest, PromptCollectionFindSelection } from '../prompt-collections/find/promptCollectionFindTypes'

  type Props = {
    initialValue: string
    initialViewStateJson?: string | null
    viewStateCaptureKey?: string
    modelUri: monaco.Uri
    containerWidthPx: number
    overflowWidgetsDomNode: HTMLElement
    rowId: string
    sizingConfig: PromptEditorSizingConfig
    /** Optional exact editor height that disables content-based vertical resizing. */
    fixedHeightPx?: number
    /** Adds VS Code's dead space below the text, one line less than the editor height, so the last line can scroll to the top. */
    scrollBeyondLastLine?: boolean
    /** Checks focus across related fields when this editor belongs to a prompt or workflow. */
    hasEditingFocus?: () => boolean
    /** Accessible name announced for the Monaco text field. */
    ariaLabel?: string
    scrollToWithinWindowBand?: ScrollToWithinWindowBand
    onChange?: (
      value: string,
      meta: {
        didResize: boolean
        heightPx: number
        /** Unclamped wrapped content height for shared editor budgeting. */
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
    overflowWidgetsDomNode,
    rowId,
    sizingConfig,
    fixedHeightPx,
    scrollBeyondLastLine = false,
    hasEditingFocus,
    ariaLabel,
    scrollToWithinWindowBand,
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

  const systemSettings = getSystemSettingsContext()
  const showLineNumbers = $derived(systemSettings.showLineNumbers)
  /** Initial editor height from either the fixed override or configured minimum lines. */
  const initialMonacoHeightPx = $derived(
    fixedHeightPx ?? getMinMonacoHeightPx(sizingConfig)
  )

  let container: HTMLDivElement | null = null
  let editor: monaco.editor.IStandaloneCodeEditor | null = null
  let isEditorReady = $state(false)
  let monacoHeightPx = $state(0)
  let lastContainerWidthPx = 0
  let isLayingOut = false
  let pendingCursorPosition: monaco.IPosition | null = null
  let findController: FindController | null = null
  let findModel: FindModelBoundToEditorModel | null = null
  let lastFindQuery = ''
  let lastActiveMatchIndex: number | null = null
  let lastFontSizeEffectEditor: monaco.editor.IStandaloneCodeEditor | null = null
  let lastAppliedPromptFontSize: number | null = null
  let lastAppliedPromptEditorMinLines: number | null = null
  let lastAppliedPromptEditorMaxLines: number | null = null
  /** Last fixed-height override applied to the active Monaco layout. */
  let lastAppliedFixedHeightPx: number | null | undefined = null
  let lastAppliedShowLineNumbers: boolean | null = null
  let suppressCursorAutoScrollDuringRestore = $state(false)

  const getFindController = () => {
    if (!editor) return null
    findController ??= FindController.get(editor)
    return findController
  }

  const resetFindModel = (controller: FindController) => {
    findModel?.dispose()
    findModel = new FindModelBoundToEditorModel(editor!, controller.getState())
  }

  const clearFindState = () => {
    findModel?.dispose()
    findModel = null
    lastFindQuery = ''
    lastActiveMatchIndex = null
  }

  const measureContentHeightPx = (): number => {
    if (!editor) return monacoHeightPx
    if (fixedHeightPx !== undefined) return fixedHeightPx
    return clampMonacoHeightPx(Math.ceil(editor.getContentHeight()), sizingConfig)
  }

  const layoutEditor = (nextHeightPx?: number): number => {
    if (isLayingOut || !editor || !container) return monacoHeightPx

    const measuredWidthPx = container.getBoundingClientRect().width
    if (measuredWidthPx <= 0) return monacoHeightPx

    isLayingOut = true
    try {
      editor.layout({ width: measuredWidthPx, height: monacoHeightPx })

      const clampedHeightPx = nextHeightPx ?? measureContentHeightPx()

      if (monacoHeightPx !== clampedHeightPx) {
        monacoHeightPx = clampedHeightPx
        editor.layout({ width: measuredWidthPx, height: clampedHeightPx })
      }

      return clampedHeightPx
    } finally {
      isLayingOut = false
    }
  }

  const emitChange = (
    value: string,
    didResize: boolean,
    heightPx: number,
    selection: PromptCollectionFindSelection | null = null
  ) => {
    // The bottom of the last line excludes the dead space Monaco's content height includes when scrolling beyond it.
    const contentHeightPx = editor ? editor.getBottomForLineNumber(editor.getModel()!.getLineCount()) : heightPx
    onChange?.(value, { didResize, heightPx, contentHeightPx, selection })
  }

  /** Keep an incoming replacement separate from typing on either side of it. */
  const replaceExternalText = (targetEditor: monaco.editor.IStandaloneCodeEditor, text: string): void => {
    targetEditor.pushUndoStop()
    targetEditor.executeEdits('external-value', [{ range: targetEditor.getModel()!.getFullModelRange(), text }])
    targetEditor.pushUndoStop()
  }

  const serializeEditorViewState = (
    targetEditor: monaco.editor.IStandaloneCodeEditor
  ): string | null => {
    const viewState = targetEditor.saveViewState()
    if (!viewState) return null

    return JSON.stringify(viewState)
  }

  const tryRestoreEditorViewState = (
    targetEditor: monaco.editor.IStandaloneCodeEditor,
    viewStateJson: string | null | undefined
  ): void => {
    if (!viewStateJson) return

    try {
      targetEditor.restoreViewState(JSON.parse(viewStateJson) as monaco.editor.ICodeEditorViewState)
    } catch {
      // Monaco tolerates stale or incompatible view state; ignore restoration failures.
    }
  }

  const restoreEditorViewStateWithScrollSuppression = (
    targetEditor: monaco.editor.IStandaloneCodeEditor,
    viewStateJson: string | null | undefined
  ) => {
    suppressCursorAutoScrollDuringRestore = true
    try {
      tryRestoreEditorViewState(targetEditor, viewStateJson)
    } finally {
      // Side effect: ignore restore-driven cursor changes only during synchronous restoration.
      suppressCursorAutoScrollDuringRestore = false
    }
  }

  const focusEditor = (
    targetEditor: monaco.editor.IStandaloneCodeEditor,
    options: FocusOptions = { preventScroll: true }
  ) => {
    const domNode = targetEditor.getDomNode()
    if (!domNode) return

    const focusTarget =
      domNode.querySelector<HTMLElement>('.inputarea.monaco-mouse-cursor-text') ??
      domNode.querySelector<HTMLElement>('.native-edit-context') ??
      domNode.querySelector<HTMLElement>('.ime-text-area')
    focusTarget?.focus(options)
  }

  /** Timestamp of the previous wheel event over this editor, used to detect new gestures. */
  let lastWheelTimeStampMs = Number.NEGATIVE_INFINITY
  /** Whether the current wheel gesture started while the hovered editor could scroll. */
  let isWheelGestureLatchedToEditor = false

  /** Routes the wheel before Monaco receives it and holds a gesture at the hovered editor's edge. */
  const handleWheelCapture = (event: WheelEvent): void => {
    if (!editor) return
    /** Standalone editors use their own focus when they have no related editing fields. */
    const focused = hasEditingFocus?.() ?? editor.hasWidgetFocus()
    /** Fixed-height editors also accept the wheel when focus is outside their editing fields. */
    const handleMouseWheel = fixedHeightPx !== undefined || focused
    if (editor.getOption(monaco.editor.EditorOption.scrollbar).handleMouseWheel !== handleMouseWheel) {
      editor.updateOptions({ scrollbar: { handleMouseWheel } })
    }
    if (!focused || event.deltaY === 0) return
    const scrollTop = editor.getScrollTop()
    const canEditorScroll =
      event.deltaY > 0
        ? scrollTop + editor.getLayoutInfo().height < editor.getScrollHeight()
        : scrollTop > 0
    if (event.timeStamp - lastWheelTimeStampMs > SCROLL_IDLE_TIMEOUT_MS) {
      isWheelGestureLatchedToEditor = canEditorScroll
    }
    lastWheelTimeStampMs = event.timeStamp
    if (!isWheelGestureLatchedToEditor || canEditorScroll) return
    event.preventDefault()
    event.stopPropagation()
  }

  const getCursorMetrics = (position: monaco.IPosition) => {
    if (!editor) return null
    const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight)
    const visiblePosition = editor.getScrolledVisiblePosition(position)
    if (!visiblePosition) return null
    const scrollTop = editor.getScrollTop()
    const viewportHeight = editor.getLayoutInfo().height
    const viewportBottom = scrollTop + viewportHeight
    const lineTop = scrollTop + visiblePosition.top
    const lineBottom = lineTop + lineHeight
    const isVisible = visiblePosition.top + lineHeight > 0 && visiblePosition.top < viewportHeight
    const topInViewport = Math.min(
      Math.max(visiblePosition.top, 0),
      Math.max(0, viewportHeight - lineHeight)
    )

    return {
      lineHeight,
      lineTop,
      lineBottom,
      scrollTop,
      viewportHeight,
      viewportBottom,
      topInViewport,
      isVisible
    }
  }

  const scrollCursorIntoBand = (position: monaco.IPosition | null) => {
    if (!scrollToWithinWindowBand || !position) return
    const centerOffsetPx = getRowCenterOffset(position)
    if (centerOffsetPx == null) return
    scrollToWithinWindowBand(rowId, centerOffsetPx, 'minimal')
  }

  const getRowCenterOffset = (position: monaco.IPosition): number | null => {
    const domNode = editor?.getDomNode()
    if (!domNode) return null
    const rowElement = domNode.closest('[data-virtual-window-row]') as HTMLElement | null
    if (!rowElement) return null
    const metrics = getCursorMetrics(position)
    if (!metrics || !metrics.isVisible) return null
    const rowRect = rowElement.getBoundingClientRect()
    const editorRect = domNode.getBoundingClientRect()
    return editorRect.top - rowRect.top + metrics.topInViewport + metrics.lineHeight / 2
  }

  const syncFindState = (
    query: string,
    options: { shouldClearSelection?: boolean } = {}
  ): boolean => {
    const controller = getFindController()
    if (!editor || !controller) return false

    const queryChanged = query !== lastFindQuery
    if (queryChanged) {
      lastFindQuery = query
      lastActiveMatchIndex = null
    }

    controller.getState().change(
      {
        searchString: query,
        isRegex: false,
        matchCase: false,
        wholeWord: false,
        preserveCase: false
      },
      false,
      false
    )

    if (!findModel || queryChanged || options.shouldClearSelection) {
      resetFindModel(controller)
    }

    findModel?.research(false)
    return true
  }

  const revealFindMatch = (query: string, matchIndex: number): number | null => {
    if (query.length === 0) return null

    if (!syncFindState(query)) return null

    if (matchIndex >= 0) {
      findModel?.moveToMatch(matchIndex)
      lastActiveMatchIndex = matchIndex
    }

    const selection = editor?.getSelection()
    if (!selection) return null
    const centerOffsetPx = getRowCenterOffset({
      lineNumber: selection.startLineNumber,
      column: selection.startColumn
    })
    return centerOffsetPx
  }

  const handleContentChange = () => {
    if (!editor || suppressCursorAutoScrollDuringRestore) return
    const nextValue = editor.getValue()
    const nextHeightPx = measureContentHeightPx()
    const didResize = nextHeightPx !== monacoHeightPx

    if (didResize) {
      layoutEditor(nextHeightPx)
      scrollCursorIntoBand(editor.getPosition())
    }

    const selection = editor.hasTextFocus()
      ? reportSelectionAnchor(editor, editor.getSelection())
      : null
    emitChange(nextValue, didResize, monacoHeightPx, selection)
  }

  // Folding hides or shows lines without editing text, so the editor follows its folded content height here, including
  // when restoring view state re-applies saved folds.
  const handleHiddenAreasChange = () => {
    if (!editor) return
    const nextHeightPx = measureContentHeightPx()
    if (nextHeightPx === monacoHeightPx) return
    layoutEditor(nextHeightPx)
    // Editor setup reports its height itself once restoring view state finishes.
    if (isEditorReady) emitChange(editor.getValue(), true, monacoHeightPx)
  }

  // Keep the virtual window centered on the primary cursor after Monaco reveals it.
  const handleCursorChange = (event: monaco.editor.ICursorPositionChangedEvent) => {
    if (!editor || !scrollToWithinWindowBand) return
    if (suppressCursorAutoScrollDuringRestore) {
      pendingCursorPosition = null
      return
    }
    if (event.reason === monaco.editor.CursorChangeReason.RecoverFromMarkers) return
    if (event.reason === monaco.editor.CursorChangeReason.ContentFlush) return
    if (event.source === 'api') return
    if (event.source === 'mouse' && event.reason === monaco.editor.CursorChangeReason.Explicit)
      return

    const metrics = getCursorMetrics(event.position)
    const isVisible = metrics?.isVisible ?? false
    if (!isVisible) {
      pendingCursorPosition = event.position
      return
    }

    pendingCursorPosition = null
    scrollCursorIntoBand(event.position)
  }

  const handleEditorScroll = () => {
    if (suppressCursorAutoScrollDuringRestore) {
      pendingCursorPosition = null
      return
    }
    if (!pendingCursorPosition) return
    const metrics = getCursorMetrics(pendingCursorPosition)
    const isVisible = metrics?.isVisible ?? false
    if (!isVisible) return
    scrollCursorIntoBand(pendingCursorPosition)
    pendingCursorPosition = null
  }

  /** Reports the selected range that Find navigates from. */
  const reportSelectionAnchor = (
    targetEditor: monaco.editor.IStandaloneCodeEditor,
    selection: monaco.Selection | null
  ): PromptCollectionFindSelection | null => {
    if (!onSelectionChange || !selection) return null
    const model = targetEditor.getModel()
    if (!model) return null
    /** Original model offsets for the ordered range. */
    const offsets = {
      startOffset: model.getOffsetAt(selection.getStartPosition()),
      endOffset: model.getOffsetAt(selection.getEndPosition())
    }
    onSelectionChange(offsets)
    return offsets
  }

  // Mirror Monaco find anchor updates from explicit/undo/redo selection changes.
  const reportSelectionAnchorFromSelectionChange = (
    targetEditor: monaco.editor.IStandaloneCodeEditor,
    event: monaco.editor.ICursorSelectionChangedEvent
  ) => {
    if (!onSelectionChange) return
    if (
      event.reason !== monaco.editor.CursorChangeReason.Explicit &&
      event.reason !== monaco.editor.CursorChangeReason.Undo &&
      event.reason !== monaco.editor.CursorChangeReason.Redo
    ) {
      return
    }

    reportSelectionAnchor(targetEditor, event.selection)
  }

  /** Leaves Monaco when a plain arrow is pressed with one collapsed cursor at the matching document edge. */
  const handleBoundaryKeyDown = (event: monaco.IKeyboardEvent) => {
    if (!editor || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
    /** ArrowUp leaves from the document start; ArrowDown leaves from its end. */
    const boundary =
      event.keyCode === monaco.KeyCode.UpArrow
        ? { atEnd: false, leave: onArrowUpAtStart }
        : event.keyCode === monaco.KeyCode.DownArrow
          ? { atEnd: true, leave: onArrowDownAtEnd }
          : null
    if (!boundary?.leave || isMonacoSuggestWidgetVisible(editor)) return

    /** Selected text and multiple cursors retain Monaco's native key behavior. */
    const selections = editor.getSelections()
    if (selections?.length !== 1 || !selections[0].isEmpty()) return
    /** Document edge the sole cursor must occupy for this key. */
    const edge = boundary.atEnd
      ? editor.getModel()!.getFullModelRange().getEndPosition()
      : new monaco.Position(1, 1)
    if (!selections[0].getPosition().equals(edge)) return

    event.preventDefault()
    event.stopPropagation()
    boundary.leave()
  }

  // Side effect: keep the initial Monaco height aligned with the current font size.
  $effect(() => {
    if (editor) return
    monacoHeightPx = initialMonacoHeightPx
  })

  // Side effect: create Monaco once the container is ready; dispose on unmount.
  onMount(() => {
    if (!container) return
    const targetContainer = container

    const measuredWidthPx = targetContainer.getBoundingClientRect().width
    if (measuredWidthPx <= 0) return
    /** Virtual width this measurement belongs to, so a width change while the model resolves still relayouts. */
    const measuredContainerWidthPx = containerWidthPx

    let disposed = false
    let cleanupEditor = (): void => {}

    void (async () => {
      const modelReference = await monaco.editor.createModelReference(modelUri, initialValue)
      if (disposed) {
        modelReference.dispose()
        return
      }

      const model = modelReference.object.textEditorModel!
      const nextEditor = monaco.editor.create(targetContainer, {
        model,
        ariaLabel,
        automaticLayout: false,
        // Use ordinary paste to avoid snippet markers from enhanced paste edits.
        pasteAs: { enabled: false },
        minimap: { enabled: false },
        scrollBeyondLastLine,
        // The full-screen body and attached note can use the blank space below the last line for this margin.
        ...(scrollBeyondLastLine && { cursorSurroundingLines: 5 }),
        wordWrap: 'on',
        wordWrapColumn: 80,
        fontSize: sizingConfig.fontSize,
        glyphMargin: false,
        lineNumbers: showLineNumbers ? 'on' : 'off',
        lineNumbersMinChars: 3,
        overviewRulerBorder: false,
        // Fixed-height editors own their viewport, so they always scroll with the wheel.
        scrollbar: { handleMouseWheel: fixedHeightPx !== undefined, alwaysConsumeMouseWheel: false },
        revealHorizontalRightPadding: 0,
        cursorSmoothCaretAnimation: 'off',
        smoothScrolling: false,
        renderLineHighlightOnlyWhenFocus: true,
        // Keep whitespace markers hidden even when text is selected.
        renderWhitespace: 'none',
        overflowWidgetsDomNode,
        dimension: { width: measuredWidthPx, height: initialMonacoHeightPx }
      })

      // Reconcile a retained model before subscribing to edits, preserving its undo history.
      if (model.getValue() !== initialValue) replaceExternalText(nextEditor, initialValue)
      editor = nextEditor
      registerMonacoEditor({ container: targetContainer, editor: nextEditor })
      findController = FindController.get(nextEditor)
      const captureViewState = () => {
        onViewStateCapture?.(serializeEditorViewState(nextEditor))
      }

      if (viewStateCaptureKey) {
        registerMonacoViewStateSaver(viewStateCaptureKey, captureViewState)
      }

      const changeDisposable = nextEditor.onDidChangeModelContent(handleContentChange)
      const blurDisposable = nextEditor.onDidBlurEditorWidget(() => onBlur?.())
      const focusDisposable = nextEditor.onDidFocusEditorWidget(() => {
        focusEditor(nextEditor)
        reportSelectionAnchor(nextEditor, nextEditor.getSelection())
      })
      const cursorDisposable = nextEditor.onDidChangeCursorPosition(handleCursorChange)
      const selectionDisposable = nextEditor.onDidChangeCursorSelection((event) => {
        reportSelectionAnchorFromSelectionChange(nextEditor, event)
      })
      const scrollDisposable = nextEditor.onDidScrollChange(handleEditorScroll)
      /** Monaco key subscription implements focus navigation from the document edges. */
      const keyDownDisposable = nextEditor.onKeyDown(handleBoundaryKeyDown)
      const hiddenAreasDisposable = nextEditor.onDidChangeHiddenAreas(handleHiddenAreasChange)

      // Apply the measured dimensions immediately and let Monaco paint with the next animation frame.
      // Restored folds can still resize the editor synchronously through handleHiddenAreasChange.
      monacoHeightPx = measureContentHeightPx()
      nextEditor.layout({ width: measuredWidthPx, height: monacoHeightPx }, true)
      restoreEditorViewStateWithScrollSuppression(nextEditor, initialViewStateJson)
      lastContainerWidthPx = measuredContainerWidthPx
      // The settings effect compares against the configuration this editor was just created and laid out with, so its
      // first run skips a redundant option update, width read, and synchronous relayout.
      lastFontSizeEffectEditor = nextEditor
      lastAppliedPromptFontSize = sizingConfig.fontSize
      lastAppliedPromptEditorMinLines = sizingConfig.minLines
      lastAppliedPromptEditorMaxLines = sizingConfig.maxLines
      lastAppliedFixedHeightPx = fixedHeightPx
      lastAppliedShowLineNumbers = showLineNumbers
      emitChange(nextEditor.getValue(), false, monacoHeightPx)
      onFindMatchReveal?.(revealFindMatch)
      isEditorReady = true
      // Notify hydration only after exact height and the match-reveal handler are available.
      onEditorLifecycle?.(nextEditor, true)

      cleanupEditor = () => {
        isEditorReady = false
        captureViewState()
        changeDisposable.dispose()
        blurDisposable.dispose()
        focusDisposable.dispose()
        cursorDisposable.dispose()
        selectionDisposable.dispose()
        scrollDisposable.dispose()
        keyDownDisposable.dispose()
        hiddenAreasDisposable.dispose()
        suppressCursorAutoScrollDuringRestore = false
        if (viewStateCaptureKey) {
          unregisterMonacoViewStateSaver(viewStateCaptureKey)
        }
        unregisterMonacoEditor(nextEditor)
        onEditorLifecycle?.(nextEditor, false)
        onFindMatchReveal?.(null)
        // Disposal tears down Monaco's view and services; its DOM has already left the page with this component.
        disposeMonacoWhenIdle(() => {
          nextEditor.dispose()
          modelReference.dispose()
        })
        editor = null
        findController = null
        clearFindState()
      }
    })()

    return () => {
      disposed = true
      cleanupEditor()
    }
  })

  // Replace externally changed text in place without moving focus or scrolling the collection.
  $effect(() => {
    if (!isEditorReady || !editor) return
    /** Track only the incoming draft, independent of Monaco's measurements and cursor. */
    const value = initialValue
    untrack(() => {
      if (!editor || editor.getValue() === value) return
      /** Keep this window's selection, folding and viewport where the replacement allows. */
      const view = serializeEditorViewState(editor)
      /** Report the final height once the editor has restored its view. */
      const previousHeight = monacoHeightPx
      suppressCursorAutoScrollDuringRestore = true
      try {
        replaceExternalText(editor, value)
      } finally {
        restoreEditorViewStateWithScrollSuppression(editor, view)
      }
      layoutEditor()
      emitChange(value, previousHeight !== monacoHeightPx, monacoHeightPx)
    })
  })

  // Side effect: apply font, line-number, and line-count settings to hydrated Monaco editors.
  $effect(() => {
    if (!isEditorReady || !editor) return
    const editorChanged = editor !== lastFontSizeEffectEditor
    const fontSizeChanged = sizingConfig.fontSize !== lastAppliedPromptFontSize
    const minLinesChanged = sizingConfig.minLines !== lastAppliedPromptEditorMinLines
    const maxLinesChanged = sizingConfig.maxLines !== lastAppliedPromptEditorMaxLines
    /** Whether the caller changed the exact-height layout override. */
    const fixedHeightChanged = fixedHeightPx !== lastAppliedFixedHeightPx
    const lineNumbersChanged = showLineNumbers !== lastAppliedShowLineNumbers
    if (
      !editorChanged &&
      !fontSizeChanged &&
      !minLinesChanged &&
      !maxLinesChanged &&
      !fixedHeightChanged &&
      !lineNumbersChanged
    ) {
      return
    }

    lastFontSizeEffectEditor = editor
    lastAppliedPromptFontSize = sizingConfig.fontSize
    lastAppliedPromptEditorMinLines = sizingConfig.minLines
    lastAppliedPromptEditorMaxLines = sizingConfig.maxLines
    lastAppliedFixedHeightPx = fixedHeightPx
    lastAppliedShowLineNumbers = showLineNumbers

    if (editorChanged || fontSizeChanged || lineNumbersChanged) {
      editor.updateOptions({
        fontSize: sizingConfig.fontSize,
        lineNumbers: showLineNumbers ? 'on' : 'off'
      })
    }

    const previousHeightPx = monacoHeightPx
    const nextHeightPx = measureContentHeightPx()
    // Shared-budget line limits move with the other editor's height, so skip Monaco's relayout when the clamped height holds.
    if (!editorChanged && !fontSizeChanged && !lineNumbersChanged && nextHeightPx === previousHeightPx) return
    const updatedHeightPx = layoutEditor(nextHeightPx)
    emitChange(editor.getValue(), updatedHeightPx !== previousHeightPx, updatedHeightPx)
  })

  // Side effect: when the virtualized container width changes, relayout Monaco and sync cached height.
  $effect(() => {
    if (!isEditorReady || !editor) return
    if (containerWidthPx <= 0) return
    if (containerWidthPx === lastContainerWidthPx) return

    lastContainerWidthPx = containerWidthPx
    const previousHeightPx = monacoHeightPx
    const nextHeightPx = layoutEditor()
    emitChange(editor.getValue(), nextHeightPx !== previousHeightPx, nextHeightPx)
  })

  // Side effect: sync Monaco find highlights and active-match reveal with the collection results.
  $effect(() => {
    if (!isEditorReady || !editor) return
    const query = findRequest?.query ?? ''
    if (!findRequest?.isOpen || query.length === 0) {
      clearFindState()
      return
    }

    const activeSectionMatchIndex =
      findRequest.activeSectionKey === findSectionKey ? findRequest.activeSectionMatchIndex : null
    const shouldClearSelection = activeSectionMatchIndex == null && lastActiveMatchIndex != null

    if (!syncFindState(query, { shouldClearSelection })) return

    if (activeSectionMatchIndex != null && activeSectionMatchIndex >= 0) {
      // Research rebuilds decorations, so restore the active highlight even in a focused editor.
      if (findRequest.shouldSelectActiveMatch) {
        findModel?.moveToMatch(activeSectionMatchIndex)
      }
      lastActiveMatchIndex = activeSectionMatchIndex
    } else {
      lastActiveMatchIndex = null
    }
  })
</script>

<div
  bind:this={container}
  onwheelcapture={handleWheelCapture}
  class={className}
  style={`min-height:${initialMonacoHeightPx}px;${fixedHeightPx === undefined ? '' : `height:${fixedHeightPx}px;`} position: relative;`}
></div>
