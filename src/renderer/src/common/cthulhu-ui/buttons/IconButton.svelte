<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte'
  import type { Action } from 'svelte/action'
  import '@renderer/common/cthulhu-ui/buttons/button.css'
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  export type IconButtonSize =
    | 'default'
    | 'large'
    | 'compact'
    | 'compact-large-icon'
    | 'tiny'
    | 'sidebar-rail'
  /** Ghost keeps the stronger icon-button hover fill; outline uses the outline action buttons' subtler hover fill. */
  export type IconButtonAppearance = 'ghost' | 'outline'
  export type IconButtonBaseVariant = 'normal' | 'dim' | 'muted'
  export type IconButtonHoverVariant = 'neutral' | 'accent' | 'success' | 'danger' | 'glyph'
  type IconButtonAction = Action<HTMLButtonElement, unknown>

  /** A pointer target dimension in pixels or the full available space. */
  type HitSize = number | 'full'

  type Props = {
    icon: LucideIcon
    label: string
    size?: IconButtonSize
    /** Width of the native button, leaving the visible surface at its preset size. */
    hitWidth?: HitSize
    /** Height of the native button, leaving the visible surface at its preset size. */
    hitHeight?: HitSize
    appearance?: IconButtonAppearance
    iconSize?: number
    baseVariant?: IconButtonBaseVariant
    hoverVariant?: IconButtonHoverVariant
    class?: string
    iconClass?: string
    iconTestId?: string
    testId?: string
    title?: string
    disabled?: boolean
    /** Marks the button's async task as running: spins its icon and prevents another activation. */
    busy?: boolean
    active?: boolean
    borderless?: boolean
    /** Lays the icon on a centered line of the inherited font, half a cap height above its baseline, so it lines up with adjacent centered text in that font at every display scale. */
    textBaseline?: boolean
    ariaHaspopup?: 'false' | 'true' | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog'
    ariaExpanded?: boolean
    ariaCurrent?: 'page' | 'step' | 'location' | 'date' | 'time' | 'true' | 'false'
    ariaPressed?: boolean | 'mixed'
    buttonAction?: IconButtonAction | null
    buttonActionParameter?: unknown
    grabCursor?: boolean
    tabindex?: number
    onclick?: (event: MouseEvent) => void
    onmousedown?: (event: MouseEvent) => void
  }

  const noopButtonAction: IconButtonAction = () => undefined

  /** Omitted dimensions keep the width or height defined by the size preset. */
  function hitLength(value?: HitSize): string | undefined {
    if (value === undefined) return undefined
    return value === 'full' ? '100%' : `${value}px`
  }

  let {
    icon: Icon,
    label,
    size = 'default',
    hitWidth,
    hitHeight,
    appearance = 'ghost',
    iconSize: requestedIconSize,
    baseVariant = 'normal',
    hoverVariant = 'neutral',
    class: className,
    iconClass,
    iconTestId,
    testId,
    title,
    disabled = false,
    busy = false,
    active,
    borderless = false,
    textBaseline = false,
    ariaHaspopup,
    ariaExpanded,
    ariaCurrent,
    ariaPressed,
    buttonAction = null,
    buttonActionParameter,
    grabCursor = false,
    tabindex,
    onclick,
    onmousedown
  }: Props = $props()

  const iconSize = $derived(
    requestedIconSize ??
      (size === 'default' || size === 'large' || size === 'compact-large-icon' ? 20 : size === 'tiny' ? 14 : 16)
  )
  const resolvedButtonAction = $derived(buttonAction ?? noopButtonAction)
  /** Only buttons with an explicit hit area need an inset surface. */
  const expanded = $derived(hitWidth !== undefined || hitHeight !== undefined)
</script>

<button
  use:resolvedButtonAction={buttonActionParameter}
  type="button"
  class={mergeClasses(
    'cthulhuUiButtonBase cthulhuUiButtonSurface cthulhuUiIconButton',
    expanded && 'cthulhuUiButtonHitArea',
    className
  )}
  style:width={hitLength(hitWidth)}
  style:height={hitLength(hitHeight)}
  aria-label={label}
  aria-haspopup={ariaHaspopup}
  aria-expanded={ariaExpanded}
  aria-current={ariaCurrent}
  aria-pressed={ariaPressed}
  aria-busy={busy ? 'true' : undefined}
  data-size={size}
  data-appearance={appearance}
  data-base-variant={baseVariant}
  data-hover-variant={hoverVariant}
  data-active={active === undefined ? undefined : active ? 'true' : 'false'}
  data-borderless={borderless || hoverVariant === 'glyph' ? 'true' : 'false'}
  data-text-baseline={textBaseline ? 'true' : undefined}
  style:--cthulhu-ui-icon-half-size={textBaseline ? `${iconSize / 2}px` : undefined}
  data-testid={testId}
  data-grab-cursor={grabCursor ? 'true' : undefined}
  {title}
  {tabindex}
  disabled={disabled || busy}
  {onclick}
  {onmousedown}
>
  <!-- Icon button for compact icon-only actions. -->
  {#if busy}
    <Spinner icon={Icon} class={mergeClasses('cthulhuUiButtonIcon', iconClass)} size={iconSize} data-testid={iconTestId} aria-hidden="true" />
  {:else}
    <Icon class={mergeClasses('cthulhuUiButtonIcon', iconClass)} size={iconSize} data-testid={iconTestId} aria-hidden="true" />
  {/if}
</button>

<style>
  .cthulhuUiIconButton {
    /* Icon-only controls use the glyph foreground instead of the text foreground. */
    --cthulhu-ui-button-text: var(--ui-hoverable-icon-glyph);
    /* Presets describe the visible surface. Only the native button accepts a larger hit size. */
    --surface-height: 36px;
    --surface-width: var(--surface-height);
    height: var(--surface-height);
    justify-content: center;
    padding: 0;
    width: var(--surface-width);
  }

  .cthulhuUiIconButton.cthulhuUiButtonHitArea {
    /* Center the preset surface independently along each expanded axis. */
    --cthulhu-ui-button-inset: calc((100% - var(--surface-height)) / 2) calc((100% - var(--surface-width)) / 2);
  }

  .cthulhuUiIconButton.cthulhuUiButtonHitArea:focus-visible::before {
    /* Keep the usual icon button focus ring outside the compact surface. */
    outline-offset: 2px;
  }

  .cthulhuUiIconButton[data-size='large'] {
    /* Matches the 40px height of text action buttons so the two can share a row. */
    --surface-height: 40px;
  }

  .cthulhuUiIconButton[data-size='compact'] {
    --surface-height: 28px;
  }

  .cthulhuUiIconButton[data-size='compact-large-icon'] {
    --surface-height: 28px;
    --surface-width: 36px;
  }

  .cthulhuUiIconButton[data-size='tiny'],
  .cthulhuUiIconButton[data-size='tiny']::before {
    border-radius: 0;
    --surface-height: 18px;
  }

  .cthulhuUiIconButton[data-size='sidebar-rail'] {
    /* Rail controls keep their existing separator-only treatment. */
    border: 0;
    border-bottom: 1px solid var(--ui-neutral-normal-border);
    border-radius: 0;
    box-sizing: content-box;
    --surface-height: 100%;
    min-height: 0;
  }

  .cthulhuUiIconButton[data-size='sidebar-rail']:last-child {
    border-bottom: 0;
  }

  .cthulhuUiIconButton[data-text-baseline='true'] {
    /* A text line replaces flex centering so the icon can be placed from the line's baseline;
       the native button still centers that line vertically. */
    display: inline-block;
    text-align: center;
  }

  .cthulhuUiIconButton[data-text-baseline='true'] :global(.cthulhuUiButtonIcon) {
    /* Puts the icon's center half a cap height above the baseline, where adjacent capitals are centered. */
    display: inline-block;
    vertical-align: calc(0.5cap - var(--cthulhu-ui-icon-half-size));
  }

  .cthulhuUiIconButton[data-grab-cursor='true']:not(:disabled) {
    cursor: grab;
  }

  .cthulhuUiIconButton[data-grab-cursor='true']:not(:disabled):active {
    cursor: grabbing;
  }

  .cthulhuUiIconButton[data-base-variant='dim'] {
    --cthulhu-ui-button-text: var(--ui-secondary-icon-glyph);
  }

  .cthulhuUiIconButton[data-base-variant='muted'] {
    --cthulhu-ui-button-text: var(--ui-muted-icon-glyph);
  }

  .cthulhuUiIconButton[data-size='sidebar-rail'][data-hover-variant='neutral'] {
    /* Rail hover preserves its separator and uses the subtler fill. */
    --cthulhu-ui-button-hover-fill: var(--ui-neutral-subtle-action-hover-fill);
    --cthulhu-ui-button-hover-border: var(--ui-neutral-normal-border);
  }

  .cthulhuUiIconButton[data-hover-variant='glyph'] {
    /* Glyph-only actions brighten the icon without painting a hover fill. */
    --cthulhu-ui-button-hover-fill: var(--ui-ghost-surface);
  }

  .cthulhuUiIconButton[data-active='true'] {
    --cthulhu-ui-button-fill: var(--ui-neutral-action-fill);
    --cthulhu-ui-button-hover-fill: var(--ui-neutral-action-fill);
    color: var(--ui-normal-text);
  }

  /* Segmented controls still use their own hover border while a menu is open. */
  .cthulhuUiIconButton[data-active='true'],
  .cthulhuUiIconButton[data-active='true']::before {
    border-color: var(--ui-neutral-normal-border);
  }
</style>
