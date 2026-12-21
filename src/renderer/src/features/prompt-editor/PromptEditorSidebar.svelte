<script lang="ts">
  import { getPromptLocation } from '@renderer/data/Mutations/PromptLocationMutations'
  import type { Action } from 'svelte/action'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import { GripVertical, type LucideIcon } from '@lucide/svelte'
  import {
    draggable,
    type DragFinishResult,
    type DraggableOptions
  } from '@renderer/common/drag-drop/dragDrop.svelte.ts'
  import { startPromptDrag } from '@renderer/features/prompt-drag-drop/promptEntryDragState.svelte.ts'
  import {
    PROMPT_HANDLE_DRAG_TYPE,
    type PromptHandleDragPayload,
    type PromptHandleDropPayload
  } from '@renderer/features/prompt-drag-drop/promptHandleDrag'
  import { createPromptDragGhost } from '@renderer/features/prompt-drag-drop/promptDragGhost'

  let {
    promptId,
    promptCollectionId,
    contentKind = 'prompt',
    contentLabel = 'task',
    title,
    ghostIcon,
    isDragEnabled = true,
    onPromptTreeDrop
  }: {
    promptId: string
    promptCollectionId: string
    contentKind?: import('@shared/domain/prompt-collection/PromptCollection').PromptCollectionKind
    contentLabel?: string
    title: string
    /** Overrides the drag ghost's content-kind icon, as standalone notes do. */
    ghostIcon?: LucideIcon
    isDragEnabled?: boolean
    onPromptTreeDrop: (dropPayload: PromptHandleDropPayload | null) => void | Promise<void>
  } = $props()

  const handleDragStart = (sourcePayload: PromptHandleDragPayload): void => {
    startPromptDrag(sourcePayload)
  }

  const handleDragFinish = ({
    dropPayload
  }: DragFinishResult<PromptHandleDragPayload, PromptHandleDropPayload>): void => {
    void onPromptTreeDrop(dropPayload)
  }

  const preventSidebarButtonMouseFocus = (event: MouseEvent) => {
    if (event.button !== 0) return

    event.preventDefault()
  }

  const getDragHandleOptions = (): DraggableOptions<
    PromptHandleDragPayload,
    PromptHandleDropPayload
  > => ({
    dragType: PROMPT_HANDLE_DRAG_TYPE,
    payload: {
      fromId: promptId,
      location: getPromptLocation(promptCollectionId, promptId),
      contentKind
    },
    createGhost: () => createPromptDragGhost(title, contentKind, ghostIcon),
    onDragStart: handleDragStart,
    onDragFinish: handleDragFinish
  })

  const dragHandleAction: Action<HTMLButtonElement, unknown> = (node, initialOptions) => {
    const action = draggable<PromptHandleDragPayload, PromptHandleDropPayload>(
      node,
      initialOptions as DraggableOptions<PromptHandleDragPayload, PromptHandleDropPayload>
    )

    return {
      update(nextOptions) {
        action.update(
          nextOptions as DraggableOptions<PromptHandleDragPayload, PromptHandleDropPayload>
        )
      },
      destroy() {
        action.destroy()
      }
    }
  }
</script>

<div class="editor-card-rail prompt-editor-sidebar">
  <IconButton
    icon={GripVertical}
    label={`Drag ${contentLabel}`}
    size="sidebar-rail"
    baseVariant="dim"
    class="prompt-editor-sidebar-drag-button"
    testId="prompt-drag-handle"
    disabled={!isDragEnabled}
    buttonAction={isDragEnabled ? dragHandleAction : undefined}
    buttonActionParameter={isDragEnabled ? getDragHandleOptions() : undefined}
    grabCursor={isDragEnabled}
    tabindex={-1}
    onmousedown={preventSidebarButtonMouseFocus}
  />
</div>

<style>
  .prompt-editor-sidebar :global(.cthulhuUiIconButton[data-size='sidebar-rail']) {
    /* Transparent borders preserve both separator space and rail sizing. */
    border-bottom-color: transparent;
    transition:
      background-color var(--ui-animation-duration-standard) ease,
      border-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-standard) ease;
  }

  .prompt-editor-sidebar :global(.prompt-editor-sidebar-drag-button) {
    flex: 1 1 52px;
  }

  .prompt-editor-sidebar:hover :global(.cthulhuUiIconButton[data-size='sidebar-rail']),
  .prompt-editor-sidebar:focus-within :global(.cthulhuUiIconButton[data-size='sidebar-rail']) {
    border-bottom-color: var(--ui-neutral-normal-border);
  }
</style>
