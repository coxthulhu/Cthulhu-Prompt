<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'

  /** Sidebar button bar action: a borderless dim icon button whose label is also its tooltip. */
  let { label, ...restProps }: Omit<ComponentProps<typeof IconButton>, 'borderless' | 'baseVariant' | 'title'> = $props()
</script>

<IconButton {label} title={label} borderless baseVariant="dim" {...restProps} />
