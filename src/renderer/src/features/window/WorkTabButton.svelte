<script lang="ts">
  import { FileText, Layers, LayoutGrid, Repeat, X, type LucideIcon } from '@lucide/svelte'
  import '@renderer/common/cthulhu-ui/buttons/button.css'
  import type { WorkTab, WorkTabScreen } from '@shared/domain/user-persistence/UserPersistence'

  /** A work tab shares its layout and selected appearance with the desktop preview. */
  let { tab, selected, offsetX, preview = false, onpress, onselect, onclose }: {
    tab: WorkTab
    selected: boolean
    offsetX?: number
    preview?: boolean
    onpress?: (event: PointerEvent) => void
    onselect?: () => void
    onclose?: (event: MouseEvent) => void
  } = $props()

  /** Icon shown for each screen a work tab can be on. */
  const workTabIcons: Record<WorkTabScreen, LucideIcon> = {
    'new-tab': LayoutGrid,
    'prompt-collection': FileText,
    'workflow-collection': Layers,
    'routine-collection': Repeat
  }
  /** Tab navigation can change the icon without replacing the button. */
  const TabIcon = $derived(workTabIcons[tab.screen])
</script>

<!-- Middle clicks close the tab from anywhere on the pill, including its close button. -->
<div
  class="titlebar__tab cthulhuUiButtonHitArea"
  data-selected={selected}
  data-dragging={offsetX !== undefined}
  data-preview={preview}
  data-testid="work-tab"
  style:transform={offsetX !== undefined ? `translateX(${offsetX}px)` : undefined}
  onauxclick={(event) => {
    if (event.button === 1) onclose?.(event)
  }}
>
  <!-- The tab button covers the whole pill so presses around the close button still select and drag the tab.
       Mouse presses select on pointer down; the click keeps Enter and Space selection. -->
  <button
    type="button"
    class="titlebar__tab-select text-sm leading-5"
    role="tab"
    aria-selected={selected}
    onpointerdown={onpress}
    onclick={onselect}
  >
    <TabIcon size={16} aria-hidden="true" />
    <span class="titlebar__tab-title">{tab.title}</span>
  </button>
  <button
    type="button"
    class="titlebar__tab-close"
    aria-label={`Close ${tab.title}`}
    title="Close Tab"
    data-testid="work-tab-close"
    onclick={onclose}
  >
    <X size={14} aria-hidden="true" />
  </button>
</div>

<style>
  /* Tabs shrink from 222px to 120px to fit the strip before it scrolls. */
  .titlebar__tab {
    --cthulhu-ui-button-inset: 4px 2px;
    --cthulhu-ui-button-hover-fill: var(--ui-neutral-emphasis-surface);
    display: flex;
    flex: 0 1 222px;
    width: 222px;
    min-width: 120px;
    -webkit-app-region: no-drag;
  }

  /* Both the select button and its sibling close button highlight their shared tab. */
  .titlebar__tab:is(:hover, :focus-within)::before {
    background: var(--cthulhu-ui-button-hover-fill);
  }

  /* Choosing the selected tab again does nothing, so its brighter fill stays the same while hovered. */
  .titlebar__tab[data-selected='true']::before {
    background: var(--ui-neutral-selection-surface);
  }

  /* The dragged tab slides over its neighbours. */
  .titlebar__tab[data-dragging='true'] {
    z-index: 1;
  }

  /* The dragged tab keeps the selected fill, layered on the chrome surface so the tabs beneath stay hidden. */
  .titlebar__tab[data-selected='true']:is([data-dragging='true'], [data-preview='true'])::before {
    background: linear-gradient(var(--ui-neutral-selection-surface), var(--ui-neutral-selection-surface)),
      var(--app-chrome-surface);
  }

  /* The right padding reserves the close button's slot inside the full-pill tab button. */
  .titlebar__tab-select {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 0 34px 0 13px;
    text-align: left;
    color: var(--ui-hoverable-text);
    cursor: default;
  }

  .titlebar__tab-select :global(svg) {
    flex: none;
    color: var(--ui-secondary-icon-glyph);
  }

  .titlebar__tab:is(:hover, :focus-within, [data-selected='true']) .titlebar__tab-select {
    color: var(--ui-normal-text);
  }

  .titlebar__tab:is(:hover, :focus-within, [data-selected='true']) .titlebar__tab-select :global(svg) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .titlebar__tab-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .titlebar__tab-close {
    position: relative;
    display: flex;
    flex: none;
    align-self: center;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    margin: 0 8px 0 auto;
    border-radius: 4px;
    color: var(--ui-secondary-icon-glyph);
    cursor: default;
  }

  .titlebar__tab-close:is(:hover, :focus-visible) {
    background: var(--ui-neutral-action-hover-fill);
    color: var(--ui-normal-text);
  }

  /* Extend the hit area around the measured pill so its fill starts at the preview's top left. */
  .titlebar__tab[data-preview='true'] {
    position: absolute;
    inset: -4px -2px;
    width: auto;
    min-width: 0;
    pointer-events: none;
  }

  /* Only focus on the select button draws the wrapper's outline. Close has its own focus ring. */
  .titlebar__tab-select:focus-visible {
    outline: none;
  }

  .titlebar__tab:has(.titlebar__tab-select:focus-visible)::before {
    outline: var(--cthulhu-ui-focus-outline);
    outline-offset: -2px;
  }
</style>
