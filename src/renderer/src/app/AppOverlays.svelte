<script lang="ts">
  import LoadingOverlay from '@renderer/common/cthulhu-ui/loading/LoadingOverlay.svelte'
  import DragGhostOverlay from '@renderer/common/drag-drop/DragGhostOverlay.svelte'

  type Props = {
    /** Shows the full-screen workspace loading overlay while startup restoration runs. */
    isStartupRestoring: boolean
  }

  const { isStartupRestoring }: Props = $props()
</script>

<DragGhostOverlay />

{#if isStartupRestoring}
  <LoadingOverlay testId="startup-loading-overlay" message="Loading workspace..." fullscreen />
{/if}
