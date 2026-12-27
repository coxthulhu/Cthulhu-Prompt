<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIcon } from '@lucide/svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import CardHeading from '@renderer/common/cthulhu-ui/layout/CardHeading.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = HTMLAttributes<HTMLDivElement> & {
    label: string
    icon?: LucideIcon
    subtitle?: string
    children: Snippet
    surfaceClass?: string
  }

  let {
    label,
    icon,
    subtitle,
    children,
    surfaceClass,
    class: className,
    ...restProps
  }: Props = $props()
</script>

<div class={mergeClasses('cthulhuUiCard', className)} {...restProps}>
  <CardHeading {label} {icon} {subtitle} />

  <!-- Labelled card shell for action and display row groups. -->
  <CardSurface class={surfaceClass}>
    {@render children()}
  </CardSurface>
</div>

<style>
  .cthulhuUiCard {
    min-width: 0;
  }
</style>
