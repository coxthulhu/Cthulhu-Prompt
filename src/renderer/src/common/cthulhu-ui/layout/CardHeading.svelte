<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
    label: string
    icon?: LucideIcon
    subtitle?: string
  }

  let { label, icon: Icon, subtitle, class: className, ...restProps }: Props = $props()
</script>

<!-- Heading above a card surface. Card includes it; use it directly to head a group of separate cards. -->
<div class={mergeClasses('cthulhuUiCardHeading', className)} {...restProps}>
  {#if Icon}
    <IconCell icon={Icon} />
  {/if}
  <TitleSubtitleStack>
    <Title title={label} variant="card" />
    {#if subtitle}
      <Subtitle text={subtitle} />
    {/if}
  </TitleSubtitleStack>
</div>

<style>
  .cthulhuUiCardHeading {
    align-items: center;
    display: flex;
    gap: 10px;
    margin-bottom: 12px;
  }
</style>
