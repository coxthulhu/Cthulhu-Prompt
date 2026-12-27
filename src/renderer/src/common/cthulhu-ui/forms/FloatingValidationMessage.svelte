<script lang="ts">
  import type { Snippet } from 'svelte'
  import MessageRow, { type MessageRowVariant } from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = {
    children: Snippet
    message: string | null
    variant?: MessageRowVariant
    /** 'above-right' suits a button in a bottom corner, and wraps long messages such as a failed save. */
    placement?: 'below-left' | 'above-right'
    textTestId?: string
  }

  let { children, message, variant = 'danger', placement = 'below-left', textTestId }: Props = $props()
</script>

<div class="cthulhuUiFloatingValidationMessage relative">
  {@render children()}
  {#if message}
    <!-- Anchor the message to its control so it floats outside the surrounding layout flow. -->
    <MessageRow
      class={mergeClasses(
        'cthulhuUiFloatingValidationMessageRow absolute',
        placement === 'below-left'
          ? 'left-0 top-full mt-0.5 whitespace-nowrap'
          : 'right-0 bottom-full mb-0.5 w-max max-w-[420px]'
      )}
      {variant}
      text={message}
      {textTestId}
    />
  {/if}
</div>

<style>
  .cthulhuUiFloatingValidationMessage
    :global(.cthulhuUiFloatingValidationMessageRow.cthulhuUiMessageRow) {
    z-index: var(--z-overlay);
    box-shadow: 0 8px 18px var(--ui-card-normal-shadow);
  }

  .cthulhuUiFloatingValidationMessage
    :global(.cthulhuUiFloatingValidationMessageRow.cthulhuUiMessageRow[data-variant='danger']) {
    background: color-mix(
      in oklch,
      var(--ui-card-solid-surface) 76%,
      var(--ui-danger-strong-border)
    );
  }

  .cthulhuUiFloatingValidationMessage
    :global(.cthulhuUiFloatingValidationMessageRow.cthulhuUiMessageRow[data-variant='warning']) {
    background: color-mix(
      in oklch,
      var(--ui-card-solid-surface) 76%,
      var(--ui-warning-normal-border)
    );
  }
</style>
