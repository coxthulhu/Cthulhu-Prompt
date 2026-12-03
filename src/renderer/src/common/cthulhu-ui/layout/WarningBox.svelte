<script lang="ts">
  import { TriangleAlert, type LucideIcon } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** Prominent danger callout for consequences the user must read before an irreversible action. */
  type Props = {
    title: string
    description: string
    icon?: LucideIcon
    class?: string
    testId?: string
  }

  let { title, description, icon: Icon = TriangleAlert, class: className, testId }: Props = $props()
</script>

<!-- The icon sits beside a bold title and its description, all in full white over the danger tint. -->
<div class={mergeClasses('cthulhuUiWarningBox', className)} role="note" data-testid={testId}>
  <Icon class="cthulhuUiWarningBoxIcon" size={18} aria-hidden="true" />
  <div class="cthulhuUiWarningBoxCopy">
    <strong class="cthulhuUiWarningBoxTitle text-sm leading-5">{title}</strong>
    <p class="cthulhuUiWarningBoxDescription text-sm leading-5">{description}</p>
  </div>
</div>

<style>
  .cthulhuUiWarningBox {
    align-items: flex-start;
    background: var(--ui-danger-emphasis-surface);
    border: 1px solid var(--ui-danger-selection-border);
    border-radius: 8px;
    color: var(--ui-normal-text);
    display: flex;
    gap: 12px;
    min-width: 0;
    padding: 12px 14px;
  }

  /* The 1px offset centers the 18px icon on the title's 20px line. */
  .cthulhuUiWarningBox :global(.cthulhuUiWarningBoxIcon) {
    color: var(--ui-normal-text);
    flex: 0 0 auto;
    margin-top: 1px;
  }

  .cthulhuUiWarningBoxCopy {
    display: grid;
    gap: 2px;
    min-width: 0;
  }

  .cthulhuUiWarningBoxTitle {
    font-weight: var(--font-weight-semibold);
  }

  .cthulhuUiWarningBoxDescription {
    margin: 0;
  }
</style>
