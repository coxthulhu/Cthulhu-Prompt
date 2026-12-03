<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = {
    text: string
    title?: string
    icon?: LucideIcon
    /** 'code' sets a short literal, such as a word the user must type, as a monospace chip within running text. */
    variant?: 'default' | 'code'
    class?: string
    testId?: string
  }

  let { text, title, icon: Icon, variant = 'default', class: className, testId }: Props = $props()
</script>

<!-- Only the truncating default pill repeats its text as a tooltip; the inline code chip always shows it in full. -->
<span
  class={mergeClasses('cthulhuUiValuePill min-w-0 truncate text-sm', className)}
  title={title ?? (variant === 'default' ? text : undefined)}
  data-variant={variant}
  data-testid={testId}
>
  {#if Icon}
    <Icon size={14} aria-hidden="true" />
  {/if}
  <span>{text}</span>
</span>

<style>
  .cthulhuUiValuePill {
    align-items: center;
    border: 1px solid var(--ui-neutral-normal-border);
    border-radius: 999px;
    color: var(--ui-normal-text);
    display: inline-flex;
    flex: 0 0 auto;
    font-weight: var(--font-weight-semibold);
    gap: 6px;
    max-width: 11rem;
    padding: 4px 12px;
  }

  /* Inline display keeps the padding and border from growing the surrounding line. */
  .cthulhuUiValuePill[data-variant='code'] {
    background: var(--ui-neutral-normal-surface);
    border-radius: 4px;
    display: inline;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    padding: 1px 6px;
  }
</style>
