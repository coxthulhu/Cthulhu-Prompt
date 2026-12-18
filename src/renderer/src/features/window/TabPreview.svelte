<script lang="ts">
  import type { TabPreview } from '@shared/ipc/TabDrag'
  import WorkTabButton from './WorkTabButton.svelte'

  /** Main reuses this transparent window for successive tab drags. */
  let preview = $state.raw<TabPreview>()
  // The preview and its single subscription live for the same native window lifetime.
  window.onTabPreview((next) => { preview = next })
</script>

{#if preview}
  <!-- Windows can enlarge the native window at different scales. Leave the excess transparent. -->
  <div class="relative overflow-hidden" style:width={`${preview.width}px`} style:height={`${preview.height}px`}>
    <WorkTabButton tab={preview.tab} selected preview />
  </div>
{/if}
