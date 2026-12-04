<script lang="ts">
  import type { Snippet } from 'svelte'

  /** Shared row of centered sidebar actions beneath the sidebar header; fill it with SidebarButtonBarButton controls. */
  let { children }: {
    /** Buttons centered in the bar; the bar keeps its height while this renders nothing. */
    children?: Snippet
  } = $props()
</script>

<div class="sidebarButtonBar" data-testid="sidebar-button-bar">
  <div class="sidebarButtonBarActions">
    {@render children?.()}
  </div>
</div>

<style>
  .sidebarButtonBar {
    display: flex;
    flex-shrink: 0;
    min-height: 40px;
    align-items: center;
    justify-content: center;
    padding: 4px 8px;
  }

  .sidebarButtonBarActions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
  }
</style>
