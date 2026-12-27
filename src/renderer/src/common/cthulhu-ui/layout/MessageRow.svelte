<script lang="ts">
  import { AlertCircle, AlertTriangle } from '@lucide/svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  export type MessageRowVariant = 'danger' | 'warning'

  type Props = HTMLAttributes<HTMLDivElement> & {
    text: string
    variant: MessageRowVariant
    textTestId?: string
  }

  let { text, variant, textTestId, class: className, ...restProps }: Props = $props()

  const Icon = $derived(variant === 'danger' ? AlertCircle : AlertTriangle)
</script>

<div
  class={mergeClasses(
    'cthulhuUiMessageRow inline-flex min-h-11 items-center gap-2 rounded-[var(--cthulhu-ui-radius-control)] px-3 py-2.5 text-sm',
    className
  )}
  data-variant={variant}
  data-testid={textTestId}
  {...restProps}
>
  <!-- Variant controls both the icon and the row palette. -->
  <Icon class="cthulhuUiMessageRowIcon h-4 w-4 shrink-0" aria-hidden="true" />
  {text}
</div>

<style>
  .cthulhuUiMessageRow {
    color: var(--ui-normal-text);
    overflow-wrap: anywhere;
  }

  .cthulhuUiMessageRowIcon {
    color: var(--cthulhu-ui-message-row-icon);
  }

  .cthulhuUiMessageRow[data-variant='danger'] {
    --cthulhu-ui-message-row-icon: var(--ui-danger-icon-glyph);

    background: var(--ui-danger-normal-surface);
  }

  .cthulhuUiMessageRow[data-variant='warning'] {
    --cthulhu-ui-message-row-icon: var(--ui-warning-icon-glyph);

    background: var(--ui-warning-normal-surface);
  }
</style>
