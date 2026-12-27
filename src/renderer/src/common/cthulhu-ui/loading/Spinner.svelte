<script lang="ts">
  import { Loader, type LucideIcon, type LucideProps } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = LucideProps & {
    /** Icon to spin, such as RefreshCw while a refresh runs. */
    icon?: LucideIcon
  }

  let { icon: Icon = Loader, size = 16, class: className, ...restProps }: Props = $props()
</script>

<!-- Spinning icon, the loading spinner by default. It takes Lucide's icon props, so it also works as the icon of a StatusIndicator or Button. -->
<Icon {size} class={mergeClasses('cthulhuUiSpinner shrink-0 animate-spin', className)} {...restProps} />
