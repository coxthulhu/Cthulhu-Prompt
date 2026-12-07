<script lang="ts">
  import { ChevronDown, NotebookPen, Plus } from '@lucide/svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import DropdownPopupSimple, {
    type DropdownPopupItem
  } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupSimple.svelte'
  import type { DropdownPopupTriggerContext } from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupCore.svelte'
  import {
    collectionItemLabel,
    type PromptCollectionKind
  } from '@shared/domain/prompt-collection/PromptCollection'
  import { collectionIcons } from '@renderer/features/prompt-collections/collectionIcons'
  import DropTarget, {
    type DropTargetState
  } from '@renderer/common/drag-drop/DropTarget.svelte'
  import MoveHereIndicator from '@renderer/common/drag-drop/MoveHereIndicator.svelte'
  import type {
    DroppableOptions,
    DroppableState
  } from '@renderer/common/drag-drop/dragDrop.svelte.ts'
  import type {
    CategoryDragPayload,
    CategoryDropPayload,
    PromptHandleDragPayload,
    PromptHandleDropPayload
  } from '@renderer/features/prompt-drag-drop/promptHandleDrag'
  import { PROMPT_DIVIDER_ROW_HEIGHT_PX } from './promptDividerSizing'

  let {
    onAddPrompt,
    onAddNote,
    mode = 'add',
    contentKind,
    disabled = false,
    revealed = false,
    testId,
    getDropOptions,
    getCategoryDropOptions,
    indicatorState
  }: {
    onAddPrompt?: () => void
    /** Creates a standalone note at this divider from its add menu. */
    onAddNote?: () => void
    mode?: 'add' | 'separator'
    /** Collection kind supplying the add label and its menu icon. */
    contentKind: PromptCollectionKind
    disabled?: boolean
    /** Keeps the add button visible while retaining hover and focus colors. */
    revealed?: boolean
    testId?: string
    getDropOptions?: () => DroppableOptions<PromptHandleDragPayload, PromptHandleDropPayload>
    /** Category-only options sharing this entire visual divider row. */
    getCategoryDropOptions?: () => DroppableOptions<CategoryDragPayload, CategoryDropPayload>
    indicatorState?: DroppableState
  } = $props()

  /** Label shared by the add button, the separator tooltips, and the first menu item. */
  const dividerText = $derived(`Add ${collectionItemLabel[contentKind]}`)
  /** Tooltip pointing mouse users at the right-click menu. */
  const dividerTitle = $derived(`${dividerText} (right-click for more options)`)
  /** Entries the divider's menu can add at this position. */
  const addMenuItems = $derived<DropdownPopupItem[]>([
    {
      id: 'content',
      label: dividerText,
      icon: collectionIcons[contentKind],
      testId: testId ? `${testId}-menu-content` : undefined
    },
    {
      id: 'note',
      label: 'Add Note',
      icon: NotebookPen,
      testId: testId ? `${testId}-menu-note` : undefined
    }
  ])

  /** Adds the collection's content kind, closing a menu the chevron left open on this divider. */
  const addFromDivider = (dropdown: DropdownPopupTriggerContext): void => {
    if (dropdown.open) dropdown.toggle()
    onAddPrompt?.()
  }

  // Replaces the native context menu with the add menu for mouse right-clicks on the divider's clickable targets.
  const handleContextMenu = (event: MouseEvent, openAt: (event: MouseEvent) => void): void => {
    event.preventDefault()
    if (event.button !== 2 || disabled || !(event.target as Element).closest('button')) return
    openAt(event)
  }
</script>

{#snippet dividerContent({ isOver = false, isBlocked = false } = {})}
  <div
    class="promptDividerRow grid w-full items-center"
    data-revealed={revealed}
    data-drop-over={isOver ? 'true' : 'false'}
    data-drop-blocked={isBlocked ? 'true' : undefined}
    style={`height:${PROMPT_DIVIDER_ROW_HEIGHT_PX}px;`}
  >
    {#if isOver}
      <MoveHereIndicator {isBlocked} {testId} class="h-full" />
    {:else if mode === 'separator'}
      <!-- Completed rows use one uninterrupted separator. -->
      <div class="grid h-full grid-cols-1 items-center">
        <Separator />
      </div>
    {:else}
      <DropdownPopupSimple
        label="Add options"
        items={addMenuItems}
        testId={testId ? `${testId}-menu` : undefined}
        onselect={(item) => (item.id === 'note' ? onAddNote : onAddPrompt)?.()}
      >
        {#snippet trigger(dropdown)}
          <!-- The whole content anchors the menu; only its buttons open it, matching left-click. -->
          <div
            use:dropdown.triggerAction
            role="group"
            class="promptDividerContent grid h-full items-center"
            data-menu-open={dropdown.open}
            oncontextmenu={(event) => handleContextMenu(event, dropdown.openAt)}
          >
            <!-- The centered line buttons limit separator clicks without moving the visible lines. -->
            <!-- Separator and chevron buttons skip Tab navigation so the add action has one Tab stop. -->
            <button
              class="promptDividerSeparatorButton"
              type="button"
              tabindex="-1"
              aria-label={`${dividerText} from left separator`}
              title={dividerTitle}
              {disabled}
              data-testid={testId ? `${testId}-separator-left` : undefined}
              onclick={() => addFromDivider(dropdown)}
            >
              <Separator />
            </button>
            <div class="promptDividerActions">
              <button
                class="promptDividerActionButton text-xs leading-4"
                type="button"
                aria-label={dividerText}
                title={dividerTitle}
                {disabled}
                data-testid={testId}
                onclick={() => addFromDivider(dropdown)}
              >
                <Plus size={13} aria-hidden="true" />
                <span>{dividerText}</span>
              </button>
              <button
                class="promptDividerMenuButton"
                type="button"
                tabindex="-1"
                aria-label={`${dividerText} options`}
                aria-haspopup={dropdown.ariaHaspopup}
                aria-expanded={dropdown.ariaExpanded}
                title="More options"
                {disabled}
                data-testid={testId ? `${testId}-menu-button` : undefined}
                onclick={dropdown.toggle}
              >
                <ChevronDown size={13} aria-hidden="true" />
              </button>
            </div>
            <button
              class="promptDividerSeparatorButton"
              type="button"
              tabindex="-1"
              aria-label={`${dividerText} from right separator`}
              title={dividerTitle}
              {disabled}
              data-testid={testId ? `${testId}-separator-right` : undefined}
              onclick={() => addFromDivider(dropdown)}
            >
              <Separator />
            </button>
          </div>
        {/snippet}
      </DropdownPopupSimple>
    {/if}
  </div>
{/snippet}

<!-- Prompt and category actions use nested registrations because their drag types never overlap. -->
{#snippet promptDropTarget(categoryTargetState?: DropTargetState)}
  {#if getDropOptions}
    <DropTarget getOptions={getDropOptions}>
      {#snippet children(promptTargetState)}
        {@const resolvedState = promptTargetState.isOver
          ? promptTargetState
          : (categoryTargetState ?? indicatorState)}
        {@render dividerContent(resolvedState)}
      {/snippet}
    </DropTarget>
  {:else}
    {@render dividerContent(categoryTargetState ?? indicatorState)}
  {/if}
{/snippet}

<!-- Keep the button mounted when its category drop registration changes. -->
<DropTarget
  getOptions={getCategoryDropOptions}
  data-testid={getCategoryDropOptions && testId ? `${testId}-category-drop-target` : undefined}
>
  {#snippet children(categoryTargetState)}
    {@render promptDropTarget(getCategoryDropOptions ? categoryTargetState : undefined)}
  {/snippet}
</DropTarget>

<style>
  .promptDividerContent {
    grid-template-columns: minmax(14px, 1fr) auto minmax(14px, 1fr);
  }

  .promptDividerSeparatorButton {
    align-items: center;
    cursor: pointer;
    display: flex;
    height: 12px;
    padding: 0 9px;
    width: 100%;
  }

  .promptDividerSeparatorButton:first-child {
    padding-left: 0;
  }

  .promptDividerSeparatorButton:last-child {
    padding-right: 0;
  }

  .promptDividerSeparatorButton:disabled {
    cursor: default;
  }

  .promptDividerSeparatorButton :global(.cthulhuUiSeparator) {
    transition: border-color var(--ui-animation-duration-standard) ease;
  }

  .promptDividerActions {
    align-items: center;
    display: inline-flex;
    gap: 2px;
    height: 100%;
    min-width: 0;
    opacity: 0;
    transition: opacity var(--ui-animation-duration-standard) ease;
  }

  .promptDividerActionButton {
    align-items: center;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: inline-flex;
    gap: 4px;
    height: 100%;
    transition: color var(--ui-animation-duration-standard) ease;
    white-space: nowrap;
  }

  /* The chevron opens the same menu as right-clicking, so it follows the add button's colors. */
  .promptDividerMenuButton {
    align-items: center;
    color: var(--ui-muted-text);
    cursor: pointer;
    display: inline-flex;
    height: 100%;
    padding: 0 4px;
    transition: color var(--ui-animation-duration-standard) ease;
  }

  .promptDividerActionButton:disabled,
  .promptDividerMenuButton:disabled {
    cursor: default;
  }

  /* An open menu keeps its divider revealed after the cursor moves into the menu. */
  .promptDividerRow[data-revealed='true'] .promptDividerActions,
  .promptDividerRow:hover .promptDividerActions,
  .promptDividerRow:focus-within .promptDividerActions,
  .promptDividerContent[data-menu-open='true'] .promptDividerActions {
    opacity: 1;
  }

  .promptDividerRow:hover :is(.promptDividerActionButton, .promptDividerMenuButton),
  .promptDividerRow:focus-within :is(.promptDividerActionButton, .promptDividerMenuButton),
  .promptDividerContent[data-menu-open='true'] :is(.promptDividerActionButton, .promptDividerMenuButton) {
    color: var(--ui-accent-normal-text);
  }

  .promptDividerContent[data-menu-open='true'] .promptDividerSeparatorButton :global(.cthulhuUiSeparator),
  .promptDividerContent:has(
      .promptDividerSeparatorButton:hover,
      .promptDividerActionButton:hover,
      .promptDividerMenuButton:hover
    )
    .promptDividerSeparatorButton
    :global(.cthulhuUiSeparator),
  .promptDividerRow:has(
      .promptDividerSeparatorButton:focus-visible,
      .promptDividerActionButton:focus-visible
    )
    .promptDividerSeparatorButton
    :global(.cthulhuUiSeparator) {
    border-color: var(--ui-accent-normal-border);
  }

  /* Divider buttons fill the divider row, so they draw the shared focus outline inside. */
  .promptDividerSeparatorButton:focus-visible,
  .promptDividerActionButton:focus-visible {
    outline-offset: -2px;
  }
</style>
