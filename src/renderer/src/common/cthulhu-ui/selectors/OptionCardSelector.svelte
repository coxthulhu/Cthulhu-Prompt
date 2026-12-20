<script module lang="ts">
  import type { LucideIcon } from '@lucide/svelte'

  /** One choice: a header with an icon and label above a short bullet list. */
  export type OptionCardSelectorItem<Id extends string = string> = {
    id: Id
    label: string
    bullets: readonly string[]
    icon: LucideIcon
    testId?: string
  }
</script>

<script lang="ts" generics="T extends string">
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import OptionCardFrame from './OptionCardFrame.svelte'

  type Props = {
    /** Accessible name of the choice group. */
    label: string
    items: readonly OptionCardSelectorItem<T>[]
    selectedId: T
    /** Id of help text that describes the choice group. */
    ariaDescribedby?: string
    class?: string
    testId?: string
    onselect?: (id: T) => void
  }

  let { label, items, selectedId, ariaDescribedby, class: className, testId, onselect }: Props = $props()
</script>

<!-- Equal-width single-choice cards side by side; each card button carries its pressed state and the radio mark is
     decorative. -->
<div
  class={mergeClasses('cthulhuUiOptionCardSelector grid grid-flow-col auto-cols-fr gap-3', className)}
  role="group"
  aria-label={label}
  aria-describedby={ariaDescribedby}
  data-testid={testId}
>
  {#each items as item (item.id)}
    {@const selected = selectedId === item.id}
    <OptionCardFrame
      label={item.label}
      icon={item.icon}
      aria-pressed={selected}
      testId={item.testId}
      onclick={() => onselect?.(item.id)}
    >
      {#snippet trailing()}
        <SelectionIndicator control="radio" checked={selected} />
      {/snippet}
      <span class="cthulhuUiOptionCardSelectorBullets">
        {#each item.bullets as bullet (bullet)}
          <span class="cthulhuUiOptionCardSelectorBullet text-sm leading-5">{bullet}</span>
        {/each}
      </span>
    </OptionCardFrame>
  {/each}
</div>

<style>
  .cthulhuUiOptionCardSelectorBullets {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 11px 14px 13px;
  }

  /* Each bullet hangs its wrapped lines past a 4px dot centered on the first line. Bullets and dots keep these colors
     in every state, so only the header brightens. */
  .cthulhuUiOptionCardSelectorBullet {
    color: var(--ui-secondary-text);
    padding-left: 14px;
    position: relative;
    text-wrap: pretty;
  }

  .cthulhuUiOptionCardSelectorBullet::before {
    background: var(--ui-muted-icon-glyph);
    border-radius: 50%;
    content: '';
    height: 4px;
    left: 1px;
    position: absolute;
    top: 8px;
    width: 4px;
  }
</style>
