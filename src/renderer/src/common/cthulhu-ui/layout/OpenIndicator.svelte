<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** 'large' sits beside text-sm details, with a larger dot. */
  export type OpenIndicatorSize = 'default' | 'large'

  type Props = HTMLAttributes<HTMLSpanElement> & {
    size?: OpenIndicatorSize
  }

  let { size = 'default', title = 'Open in another tab', class: className, ...restProps }: Props = $props()
</script>

<!-- Green dot and label marking an item that is already open, by default in another tab. -->
<span
  class={mergeClasses(
    'cthulhuUiOpenIndicator',
    size === 'large' ? 'text-sm leading-5' : 'text-xs leading-4',
    className
  )}
  data-size={size}
  {title}
  {...restProps}
>
  <span class="cthulhuUiOpenIndicatorDot" aria-hidden="true"></span>
  Open
</span>

<style>
  .cthulhuUiOpenIndicator {
    align-items: center;
    color: var(--ui-secondary-text);
    display: flex;
    gap: 5px;
    white-space: nowrap;
  }

  .cthulhuUiOpenIndicatorDot {
    background-color: var(--ui-success-normal-text);
    border-radius: 50%;
    flex: none;
    height: 6px;
    width: 6px;
  }

  .cthulhuUiOpenIndicator[data-size='large'] .cthulhuUiOpenIndicatorDot {
    height: 8px;
    width: 8px;
  }
</style>
