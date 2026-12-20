<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte'
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** Use aria-pressed for a choice or aria-current="location" for section navigation. */
  type Props = Omit<HTMLButtonAttributes, 'type' | 'class' | 'children'> & {
    label: string
    icon: LucideIcon
    size?: 'default' | 'compact'
    selectionVariant?: 'accent' | 'neutral'
    /** Decorative content at the end of the header, such as a radio mark or chevron. */
    trailing?: Snippet
    children: Snippet
    class?: string
    testId?: string
  }

  let {
    label,
    icon: Icon,
    size = 'default',
    selectionVariant = 'accent',
    trailing,
    children,
    class: className,
    testId,
    ...buttonProps
  }: Props = $props()
</script>

<button
  type="button"
  class={mergeClasses('cthulhuUiOptionCardFrame', className)}
  data-size={size}
  data-selection-variant={selectionVariant}
  data-testid={testId}
  {...buttonProps}
>
  <span class="cthulhuUiOptionCardFrameHeader">
    <Icon size={size === 'compact' ? 18 : 20} aria-hidden="true" />
    <span class="min-w-0 flex-auto truncate text-sm leading-5 font-semibold">{label}</span>
    {@render trailing?.()}
  </span>
  {@render children()}
</button>

<style>
  /* The body stays clear. Only the header gets a fill, and the outer border surrounds both sections. */
  .cthulhuUiOptionCardFrame {
    border: 1px solid var(--option-card-border, var(--ui-neutral-normal-border));
    border-radius: var(--cthulhu-ui-radius-control);
    color: var(--ui-hoverable-text);
    display: flex;
    flex-direction: column;
    min-width: 0;
    text-align: left;
    transition:
      border-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-fast) ease-out;
  }

  .cthulhuUiOptionCardFrameHeader {
    align-items: center;
    background-color: var(--option-card-header-fill, var(--ui-ghost-surface));
    border-bottom: 1px solid var(--option-card-border, var(--ui-neutral-muted-border));
    border-radius: calc(var(--cthulhu-ui-radius-control) - 1px) calc(var(--cthulhu-ui-radius-control) - 1px) 0 0;
    display: flex;
    gap: 10px;
    min-width: 0;
    padding: 12px 12px 11px 14px;
    transition:
      background-color var(--ui-animation-duration-fast) ease-out,
      border-color var(--ui-animation-duration-fast) ease-out;
  }

  .cthulhuUiOptionCardFrame[data-size='compact'] .cthulhuUiOptionCardFrameHeader {
    gap: 8px;
    padding: 8px 10px;
  }

  .cthulhuUiOptionCardFrameHeader > :global(svg) {
    color: var(--option-card-icon, var(--ui-hoverable-icon-glyph));
    flex: none;
  }

  .cthulhuUiOptionCardFrame:where(:hover, :focus-visible, [aria-pressed='true'], [aria-current='location']) {
    --option-card-border: var(--ui-neutral-emphasis-border);
    --option-card-header-fill: var(--ui-neutral-subtle-action-hover-fill);
    --option-card-icon: var(--ui-normal-text);
    color: var(--ui-normal-text);
  }

  /* Selection takes precedence over hover and keyboard focus for both kinds of card. */
  .cthulhuUiOptionCardFrame[data-selection-variant='accent']:is([aria-pressed='true'], [aria-current='location']) {
    --option-card-border: var(--ui-accent-normal-border);
    --option-card-header-fill: var(--ui-accent-action-fill);
  }

  .cthulhuUiOptionCardFrame[data-selection-variant='neutral']:is([aria-pressed='true'], [aria-current='location']) {
    --option-card-border: var(--ui-neutral-focus-border);
    --option-card-header-fill: var(--ui-neutral-action-hover-fill);
  }
</style>
