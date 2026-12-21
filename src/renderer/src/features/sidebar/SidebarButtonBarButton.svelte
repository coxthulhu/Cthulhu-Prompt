<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'

  /** Sidebar button bar action: a borderless dim icon button whose label is also its tooltip. */
  let { label, ...restProps }: Omit<ComponentProps<typeof IconButton>, 'borderless' | 'baseVariant' | 'title'> = $props()
</script>

<!-- Touching targets leave 2px between the 36px surfaces and 4px above and below them. -->
<IconButton {label} title={label} hitWidth={38} hitHeight={44} borderless baseVariant="dim" {...restProps} />
