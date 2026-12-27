<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /**
   * 'path' sets a file path in monospace on one line, cut off with an ellipsis and shown in full on hover.
   * 'danger' colors an error message.
   */
  export type SubtitleVariant = 'default' | 'path' | 'danger'

  type Props = HTMLAttributes<HTMLSpanElement> & {
    text: string
    variant?: SubtitleVariant
    /** Paths never wrap. */
    wrap?: boolean
  }

  let { text, variant = 'default', wrap = true, title, class: className, ...restProps }: Props = $props()
</script>

<span
  class={mergeClasses('cthulhuUiSubtitle min-w-0 truncate text-sm', variant === 'path' && 'font-mono', className)}
  data-variant={variant}
  data-wrap={wrap && variant !== 'path'}
  title={title ?? (variant === 'path' ? text : undefined)}
  {...restProps}
>
  {text}
</span>

<style>
  .cthulhuUiSubtitle {
    color: var(--ui-muted-text);
    display: block;
    font-weight: var(--font-weight-normal);
  }

  .cthulhuUiSubtitle[data-variant='path'] {
    color: var(--ui-secondary-text);
  }

  .cthulhuUiSubtitle[data-variant='danger'] {
    color: var(--ui-danger-icon-glyph);
  }

  .cthulhuUiSubtitle[data-wrap='true'] {
    overflow-wrap: anywhere;
    white-space: normal;
  }
</style>
