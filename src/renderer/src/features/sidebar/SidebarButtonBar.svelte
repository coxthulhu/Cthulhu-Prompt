<script lang="ts">
  import type { Snippet } from 'svelte'

  /** Shared row of centered sidebar actions beneath the app toolbar. */
  let { children }: {
    /** Buttons centered in the bar; the bar keeps its height while this renders nothing. */
    children?: Snippet
  } = $props()
</script>

<div class="sidebarButtonBar" data-testid="sidebar-button-bar">
  {@render children?.()}
</div>

<style>
  .sidebarButtonBar {
    display: flex;
    flex-shrink: 0;
    min-height: 40px;
    align-items: center;
    justify-content: center;
    padding-inline: 8px;
  }
</style>
