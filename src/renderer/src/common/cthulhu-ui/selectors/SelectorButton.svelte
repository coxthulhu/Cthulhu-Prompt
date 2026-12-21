<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Action } from 'svelte/action'
  import { ChevronDown, ChevronRight, ChevronUp, type LucideIcon } from '@lucide/svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import '@renderer/common/cthulhu-ui/buttons/button.css'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'

  /** Row style: 'tile' is a bordered card for grids, such as the New Tab screen's collections. */
  export type SelectorButtonVariant = 'default' | 'tile'
  /** 'large' rows, such as the Open Library list, use larger type, padding, and icon, and lay their details out as a
      stat line separated by spacing. */
  export type SelectorButtonSize = 'default' | 'large'
  /** 'dropdown' marks a popup trigger and reports its expanded state; 'navigate' points to a destination; and
      'navigate-on-hover' shows the navigate chevron in place of the trailing details only while an idle row is hovered
      or focused. */
  export type SelectorButtonChevron = 'none' | 'dropdown' | 'navigate' | 'navigate-on-hover'
  export type SelectorButtonSelectionVariant = 'neutral' | 'accent'
  export type SelectorButtonRowState =
    | 'idle'
    | 'active'
    | 'drag-idle'
    | 'drag-active'
    | 'dragging'
    | 'over'
    | 'blocked-over'
  export type SelectorButtonDetailPart =
    | string
    | {
        text: string
        icon?: LucideIcon
        /** Bold value shown before the text, such as a count. */
        count?: number
        testId?: string
      }
  type ResolvedDetailPart = Exclude<SelectorButtonDetailPart, string>
  type SelectorButtonAction = Action<HTMLButtonElement, unknown>

  type Props = {
    icon: LucideIcon
    text: string
    detail?: string
    detailParts?: SelectorButtonDetailPart[]
    /** Right-aligned lines before the chevron; the first lines up with the text, the rest with the details. */
    trailingDetailParts?: SelectorButtonDetailPart[]
    open?: boolean
    /** Shows the open indicator as the first trailing detail line. */
    openInTab?: boolean
    /** Tooltip for the open indicator, which defaults to its in-another-tab wording. */
    openTitle?: string
    selected?: boolean
    variant?: SelectorButtonVariant
    size?: SelectorButtonSize
    rowState?: SelectorButtonRowState
    selectionVariant?: SelectorButtonSelectionVariant
    chevron?: SelectorButtonChevron
    /** Prevents activation and applies the shared disabled appearance. */
    disabled?: boolean
    class?: string
    iconClass?: string
    leadingAccessory?: Snippet
    leadingAccessoryTestId?: string
    trailingAccessory?: Snippet
    testId?: string
    title?: string
    role?: string
    ariaHaspopup?: 'false' | 'true' | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog'
    ariaExpanded?: boolean
    ariaCurrent?: 'page' | 'step' | 'location' | 'date' | 'time' | 'true' | 'false'
    ariaPressed?: boolean
    ariaSelected?: boolean
    buttonAction?: SelectorButtonAction | null
    buttonActionParameter?: unknown
    onclick?: (event: MouseEvent) => void
  }

  const noopButtonAction: SelectorButtonAction = () => undefined

  let {
    icon: Icon,
    text,
    detail,
    detailParts,
    trailingDetailParts,
    open = false,
    openInTab = false,
    openTitle = 'Open in another tab',
    selected = false,
    variant = 'default',
    size = 'default',
    rowState = 'idle',
    selectionVariant = 'neutral',
    chevron = 'none',
    disabled = false,
    class: className,
    iconClass,
    leadingAccessory,
    leadingAccessoryTestId,
    trailingAccessory,
    testId,
    title,
    role,
    ariaHaspopup,
    ariaExpanded,
    ariaCurrent,
    ariaPressed,
    ariaSelected,
    buttonAction = null,
    buttonActionParameter,
    onclick
  }: Props = $props()

  const resolveDetailParts = (parts: SelectorButtonDetailPart[]): ResolvedDetailPart[] =>
    parts.map((detailPart) => (typeof detailPart === 'string' ? { text: detailPart } : detailPart))
  const formatDetailPart = (detailPart: ResolvedDetailPart): string =>
    detailPart.count === undefined ? detailPart.text : `${detailPart.count} ${detailPart.text}`

  const resolvedButtonAction = $derived(buttonAction ?? noopButtonAction)
  const resolvedDetailParts = $derived(
    resolveDetailParts(detailParts?.length ? detailParts : detail ? [detail] : [])
  )
  const resolvedTrailingDetailParts = $derived(resolveDetailParts(trailingDetailParts ?? []))
  /** Details truncate to one line, so their tooltip carries the full text. */
  const detailTitle = $derived(resolvedDetailParts.map(formatDetailPart).join(' · '))
  const hasTrailingDetails = $derived(openInTab || resolvedTrailingDetailParts.length > 0)
  const hasTrailing = $derived(hasTrailingDetails || Boolean(trailingAccessory) || chevron !== 'none')
  /** Text and detail line classes; trailing detail lines reuse them so both columns line up. */
  const textLineClass = $derived(size === 'large' ? 'text-base leading-6' : 'text-sm leading-5')
  const detailLineClass = $derived(size === 'large' ? 'text-sm leading-5' : 'text-xs leading-4.5')
  const trailingFirstLineClass = $derived(size === 'large' ? 'text-sm leading-6' : 'text-xs leading-5')
</script>

{#snippet detailPartContent(detailPart: ResolvedDetailPart)}
  {#if detailPart.icon}
    {@const DetailIcon = detailPart.icon}
    <DetailIcon class="cthulhuUiSelectorButtonDetailIcon" size={size === 'large' ? 14 : 10} aria-hidden="true" />
  {/if}
  {#if detailPart.count !== undefined}
    <strong class="cthulhuUiSelectorButtonDetailCount">{detailPart.count}</strong>
  {/if}
  {detailPart.text}
{/snippet}

<button
  use:resolvedButtonAction={buttonActionParameter}
  type="button"
  class={mergeClasses('cthulhuUiButtonBase cthulhuUiSelectorButton', className)}
  data-open={open ? 'true' : 'false'}
  data-variant={variant}
  data-size={size}
  data-selected={selected ? 'true' : 'false'}
  data-row-state={rowState}
  data-selection-variant={selectionVariant}
  data-chevron={chevron}
  data-leading-accessory={leadingAccessory ? 'true' : 'false'}
  data-testid={testId}
  {title}
  {disabled}
  {role}
  aria-haspopup={ariaHaspopup}
  aria-expanded={ariaExpanded ?? (chevron === 'dropdown' ? open : undefined)}
  aria-current={ariaCurrent}
  aria-pressed={ariaPressed}
  aria-selected={ariaSelected}
  {onclick}
>
  <!-- Compact dropdown trigger matching the sidebar selector layout. -->
  {#if leadingAccessory}
    <span class="cthulhuUiSelectorButtonLeadingCell" data-testid={leadingAccessoryTestId}>
      {@render leadingAccessory()}
    </span>
  {/if}

  <IconCell
    icon={Icon}
    {iconClass}
    variant={size === 'large' ? 'standard' : 'compact'}
    class="cthulhuUiSelectorButtonIconCell"
  />

  <span class="cthulhuUiSelectorButtonTextStack">
    <span class="cthulhuUiSelectorButtonText {textLineClass}">{text}</span>
    {#if resolvedDetailParts.length}
      <!-- Button details are explicitly excluded from default line heights to retain their spacing. Default rows
           separate parts with dots; large rows separate them with spacing. -->
      <span class="cthulhuUiSelectorButtonDetail {detailLineClass}" title={detailTitle}>
        {#each resolvedDetailParts as detailPart, index (index)}
          {#if index > 0 && size === 'default'}
            <SeparatorDot />
          {/if}
          <span class="cthulhuUiSelectorButtonDetailText min-w-0 truncate" data-testid={detailPart.testId}>
            {@render detailPartContent(detailPart)}
          </span>
        {/each}
      </span>
    {/if}
  </span>

  {#if hasTrailing}
    <!-- One auto-sized column holds the trailing details, then the accessory or chevron. -->
    <span class="cthulhuUiSelectorButtonTrailing">
      {#if hasTrailingDetails}
        <span class="cthulhuUiSelectorButtonTrailingDetails">
          {#if openInTab}
            <StatusIndicator text="Open" tone="success" {size} title={openTitle} class={trailingFirstLineClass} />
          {/if}
          {#each resolvedTrailingDetailParts as detailPart, index (index)}
            <span
              class="cthulhuUiSelectorButtonTrailingDetail {index === 0 && !openInTab
                ? trailingFirstLineClass
                : detailLineClass}"
              data-testid={detailPart.testId}
            >
              {@render detailPartContent(detailPart)}
            </span>
          {/each}
        </span>
      {/if}

      {#if trailingAccessory}
        <span class="cthulhuUiSelectorButtonTrailingAccessory">
          {@render trailingAccessory()}
        </span>
      {:else if chevron === 'dropdown'}
        <span class="cthulhuUiSelectorButtonChevronWrap cthulhuUiSelectorButtonChevron">
          {#if open}
            <ChevronUp size={20} aria-hidden="true" />
          {:else}
            <ChevronDown size={20} aria-hidden="true" />
          {/if}
        </span>
      {:else if chevron === 'navigate' || chevron === 'navigate-on-hover'}
        <span class="cthulhuUiSelectorButtonNavigateChevron">
          <ChevronRight size={18} aria-hidden="true" />
        </span>
      {/if}
    </span>
  {/if}
</button>

<style>
  /* Icon, gap, text, and an auto trailing column that collapses to nothing when the row has no trailing content. */
  .cthulhuUiSelectorButton {
    border-radius: var(--cthulhu-ui-radius-card);
    color: var(--ui-hoverable-text);
    display: grid;
    grid-template-columns: 34px 8px minmax(0, 1fr) auto;
    padding: 8px;
    text-align: left;
    transition:
      background-color var(--ui-animation-duration-standard) ease,
      border-color var(--ui-animation-duration-standard) ease,
      color var(--ui-animation-duration-standard) ease;
    width: 100%;
  }

  .cthulhuUiSelectorButton[data-leading-accessory='true'] {
    grid-template-columns: 16px 2px 34px 8px minmax(0, 1fr) auto;
  }

  .cthulhuUiSelectorButton:where(:not(:disabled)[data-row-state='idle']:hover),
  .cthulhuUiSelectorButton:where(:not(:disabled):focus-visible) {
    background-color: var(--ui-neutral-action-fill);
    color: var(--ui-normal-text);
  }

  /* List rows sit 2px apart in scrolling panels, so they draw the shared focus outline inside; tiles keep it outside. */
  .cthulhuUiSelectorButton[data-variant='default']:focus-visible {
    outline-offset: -2px;
  }

  .cthulhuUiSelectorButton[data-open='true'],
  .cthulhuUiSelectorButton[data-selected='true'],
  .cthulhuUiSelectorButton[data-row-state='active'],
  .cthulhuUiSelectorButton[data-row-state='drag-active'] {
    background-color: var(--ui-neutral-action-hover-fill);
    color: var(--ui-normal-text);
  }

  .cthulhuUiSelectorButton[data-row-state='dragging'],
  .cthulhuUiSelectorButton[data-row-state='over'] {
    background-color: var(--ui-info-normal-surface);
    color: var(--ui-normal-text);
  }

  .cthulhuUiSelectorButton[data-row-state='blocked-over'] {
    background-color: var(--ui-neutral-emphasis-surface);
    color: var(--ui-normal-text);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'] {
    border: 1px solid var(--ui-ghost-surface);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'][data-size='default'][data-chevron='dropdown'] {
    padding: 7px;
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'][data-open='true'] {
    border-color: var(--ui-neutral-hover-border);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent']:where(
      [data-open='false'][data-row-state='idle']:hover,
      [data-open='false'][data-row-state='idle']:focus-visible
    ) {
    background-color: var(--ui-neutral-action-fill);
    border-color: var(--ui-neutral-hover-border);
  }

  /* Choosing the selected row again does nothing, so it keeps the brighter accent colors while hovered. */
  .cthulhuUiSelectorButton[data-selection-variant='accent']:where(
      [data-row-state='active'],
      [data-row-state='drag-active']
    ) {
    background-color: var(--ui-accent-action-hover-fill);
    border-color: var(--ui-accent-muted-hover-border);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'][data-row-state='dragging'] {
    background-color: var(--ui-info-normal-surface);
    border-color: var(--ui-info-muted-border);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'][data-row-state='over'] {
    background-color: var(--ui-info-hover-surface);
    border-color: var(--ui-info-muted-hover-border);
  }

  .cthulhuUiSelectorButton[data-selection-variant='accent'][data-row-state='blocked-over'] {
    background-color: var(--ui-neutral-emphasis-surface);
    border-color: var(--ui-neutral-emphasis-border);
  }

  .cthulhuUiSelectorButton :global(.cthulhuUiSelectorButtonIconCell) {
    color: var(--ui-hoverable-icon-glyph);
    grid-column: 1;
    transition: color var(--ui-animation-duration-standard) ease;
  }

  .cthulhuUiSelectorButton:where(
      :not(:disabled):hover,
      :not(:disabled):focus-visible,
      [data-open='true'],
      [data-selected='true'],
      [data-row-state='active'],
      [data-row-state='drag-active'],
      [data-row-state='dragging'],
      [data-row-state='over'],
      [data-row-state='blocked-over']
    )
    :is(
      :global(.cthulhuUiSelectorButtonIconCell),
      .cthulhuUiSelectorButtonLeadingCell,
      :global(.cthulhuUiSelectorButtonChevronWrap),
      .cthulhuUiSelectorButtonTrailingAccessory
    ) {
    color: var(--ui-normal-text);
  }

  .cthulhuUiSelectorButtonLeadingCell {
    align-items: center;
    color: var(--ui-muted-icon-glyph);
    display: flex;
    grid-column: 1;
    height: 34px;
    justify-content: center;
    width: 16px;
  }

  .cthulhuUiSelectorButtonTextStack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    grid-column: 3;
    min-width: 0;
  }

  .cthulhuUiSelectorButton[data-leading-accessory='true']
    :global(.cthulhuUiSelectorButtonIconCell) {
    grid-column: 3;
  }

  .cthulhuUiSelectorButton[data-leading-accessory='true'] .cthulhuUiSelectorButtonTextStack {
    grid-column: 5;
  }

  .cthulhuUiSelectorButtonText,
  .cthulhuUiSelectorButtonDetail {
    min-width: 0;
    overflow: hidden;
  }

  .cthulhuUiSelectorButtonText {
    display: block;
    font-weight: var(--font-weight-semibold);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cthulhuUiSelectorButtonDetail {
    align-items: center;
    display: flex;
    gap: 6px;
  }

  .cthulhuUiSelectorButtonDetailText {
    align-items: center;
    display: inline-flex;
    gap: 5px;
  }

  .cthulhuUiSelectorButton :global(.cthulhuUiSelectorButtonDetailIcon) {
    flex: 0 0 auto;
  }

  .cthulhuUiSelectorButtonDetailCount {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  /* Without trailing details, the accessory and chevron sit at the top of the row, as fixed-height grid items do. */
  .cthulhuUiSelectorButtonTrailing {
    display: flex;
    gap: 8px;
    grid-column: 4;
    min-width: 0;
  }

  .cthulhuUiSelectorButton[data-leading-accessory='true'] .cthulhuUiSelectorButtonTrailing {
    grid-column: 6;
  }

  /* Trailing details stretch to the row and center their lines, so a lone open indicator stays vertically centered. */
  .cthulhuUiSelectorButtonTrailingDetails {
    align-items: flex-end;
    color: var(--ui-secondary-text);
    display: flex;
    flex-direction: column;
    gap: 2px;
    justify-content: center;
    padding-left: 8px;
    white-space: nowrap;
  }

  .cthulhuUiSelectorButtonTrailingDetail {
    align-items: center;
    display: flex;
    gap: 6px;
  }

  .cthulhuUiSelectorButtonTrailingDetail :global(.cthulhuUiSelectorButtonDetailIcon) {
    color: var(--ui-secondary-icon-glyph);
  }

  .cthulhuUiSelectorButton :global(.cthulhuUiSelectorButtonChevronWrap) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .cthulhuUiSelectorButtonChevron {
    align-items: center;
    display: flex;
    height: 22px;
    justify-content: center;
    width: 22px;
  }

  .cthulhuUiSelectorButtonTrailingAccessory {
    align-items: center;
    display: flex;
    height: 22px;
    justify-content: center;
    width: 22px;
  }

  /* The navigate chevron brightens and nudges toward its destination on hover and focus. */
  .cthulhuUiSelectorButtonNavigateChevron {
    align-items: center;
    color: var(--ui-muted-icon-glyph);
    display: flex;
    height: 22px;
    justify-content: center;
    transition:
      color var(--ui-animation-duration-standard) ease,
      transform var(--ui-animation-duration-standard) ease;
    width: 22px;
  }

  .cthulhuUiSelectorButton:where(:not(:disabled):hover, :not(:disabled):focus-visible)
    .cthulhuUiSelectorButtonNavigateChevron {
    color: var(--ui-hoverable-icon-glyph);
    transform: translateX(2px);
  }

  /* The hover navigate chevron takes no room until an idle row is hovered or focused, when it replaces the trailing
     details 8px from the text, as the open indicator sits. Dragging leaves every row non-idle, which hides it. */
  .cthulhuUiSelectorButton[data-chevron='navigate-on-hover'] .cthulhuUiSelectorButtonNavigateChevron {
    display: none;
    margin-left: 8px;
  }

  .cthulhuUiSelectorButton[data-chevron='navigate-on-hover'][data-row-state='idle']:where(
      :not(:disabled):hover,
      :not(:disabled):focus-visible
    )
    .cthulhuUiSelectorButtonNavigateChevron {
    display: flex;
  }

  .cthulhuUiSelectorButton[data-chevron='navigate-on-hover'][data-row-state='idle']:where(
      :not(:disabled):hover,
      :not(:disabled):focus-visible
    )
    .cthulhuUiSelectorButtonTrailingDetails {
    display: none;
  }

  /* Tiles sit on a raised, bordered surface that brightens with its icon on hover and focus; these rules follow the
     shared row rules so they win their specificity ties. Accent tiles take the accent dragged-row fill and border,
     whose rules are more specific, and their icon brightens while dragged. */
  .cthulhuUiSelectorButton[data-variant='tile'] {
    background-color: var(--ui-neutral-normal-surface);
    border: 1px solid var(--ui-neutral-muted-border);
  }

  .cthulhuUiSelectorButton[data-variant='tile']:where(:not(:disabled):hover, :not(:disabled):focus-visible) {
    background-color: var(--ui-neutral-action-fill);
    border-color: var(--ui-neutral-hover-border);
  }

  /* Tiles stand apart in grids and lists, so they take the shared button focus ring. */
  .cthulhuUiSelectorButton[data-variant='tile']:focus-visible {
    outline: 2px solid var(--ui-neutral-focus-border);
    outline-offset: 2px;
  }

  .cthulhuUiSelectorButton[data-variant='tile'] :global(.cthulhuUiSelectorButtonIconCell) {
    color: var(--ui-secondary-icon-glyph);
  }

  .cthulhuUiSelectorButton[data-variant='tile']:where(
      :not(:disabled):hover,
      :not(:disabled):focus-visible,
      [data-row-state='dragging']
    )
    :global(.cthulhuUiSelectorButtonIconCell) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .cthulhuUiSelectorButton[data-variant='tile'] .cthulhuUiSelectorButtonDetail {
    color: var(--ui-muted-text);
  }

  /* Large rows take a roomier 12px padding and center their columns. These rules follow the tile rules so large
     details win their specificity ties. */
  .cthulhuUiSelectorButton[data-size='large'] {
    align-items: center;
    padding: 12px;
  }

  .cthulhuUiSelectorButton[data-size='large'] .cthulhuUiSelectorButtonTextStack {
    gap: 4px;
  }

  /* Large details form a stat line, separated by spacing instead of dots, whose icons and labels keep their colors on
     hover. Like default details, the line truncates rather than wrapping. */
  .cthulhuUiSelectorButton[data-size='large'] .cthulhuUiSelectorButtonDetail {
    color: var(--ui-secondary-text);
    gap: 16px;
  }

  .cthulhuUiSelectorButton[data-size='large'] .cthulhuUiSelectorButtonDetail :global(.cthulhuUiSelectorButtonDetailIcon) {
    color: var(--ui-secondary-icon-glyph);
  }

  .cthulhuUiSelectorButton[data-size='large'] .cthulhuUiSelectorButtonTrailing {
    align-items: center;
    gap: 14px;
  }

  .cthulhuUiSelectorButton[data-size='large'] .cthulhuUiSelectorButtonTrailingDetails {
    gap: 4px;
    padding-left: 14px;
  }
</style>
