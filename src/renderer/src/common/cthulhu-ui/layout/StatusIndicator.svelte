<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  export type StatusIndicatorSize = 'default' | 'large'
  export type StatusIndicatorTone = 'neutral' | 'success' | 'warning' | 'danger'

  type Props = HTMLAttributes<HTMLSpanElement> & {
    text: string
    tone?: StatusIndicatorTone
    size?: StatusIndicatorSize
    /** An icon colors the whole label. Without one, only the dot carries the status color. */
    icon?: LucideIcon
    iconClass?: string
  }

  let {
    text,
    tone = 'neutral',
    size = 'default',
    icon: Icon,
    iconClass,
    class: className,
    ...restProps
  }: Props = $props()
</script>

<span
  class={mergeClasses(
    'cthulhuUiStatusIndicator',
    size === 'large' ? 'text-sm leading-5' : 'text-xs leading-4',
    className
  )}
  data-size={size}
  data-tone={tone}
  data-variant={Icon ? 'icon' : 'dot'}
  {...restProps}
>
  {#if Icon}
    <Icon
      class={mergeClasses('cthulhuUiStatusIndicatorIcon shrink-0', iconClass)}
      size={size === 'large' ? 15 : 13}
      aria-hidden="true"
    />
  {:else}
    <span class="cthulhuUiStatusIndicatorDot" aria-hidden="true"></span>
  {/if}
  {text}
</span>

<style>
  .cthulhuUiStatusIndicator {
    --cthulhu-ui-status-color: var(--ui-secondary-text);

    align-items: baseline;
    color: var(--ui-secondary-text);
    display: inline-flex;
    gap: 5px;
    white-space: nowrap;
  }

  .cthulhuUiStatusIndicator[data-tone='success'] {
    --cthulhu-ui-status-color: var(--ui-success-normal-text);
  }

  .cthulhuUiStatusIndicator[data-tone='warning'] {
    --cthulhu-ui-status-color: var(--ui-warning-icon-glyph);
  }

  .cthulhuUiStatusIndicator[data-tone='danger'] {
    --cthulhu-ui-status-color: var(--ui-danger-normal-text);
  }

  .cthulhuUiStatusIndicator[data-variant='icon'] {
    color: var(--cthulhu-ui-status-color);
  }

  /* Let the text supply the baseline when the indicator sits beside a row title. */
  .cthulhuUiStatusIndicator :global(.cthulhuUiStatusIndicatorIcon),
  .cthulhuUiStatusIndicatorDot {
    align-self: center;
  }

  .cthulhuUiStatusIndicatorDot {
    background-color: var(--cthulhu-ui-status-color);
    border-radius: 50%;
    flex: none;
    height: 6px;
    width: 6px;
  }

  .cthulhuUiStatusIndicator[data-size='large'] .cthulhuUiStatusIndicatorDot {
    height: 8px;
    width: 8px;
  }
</style>
