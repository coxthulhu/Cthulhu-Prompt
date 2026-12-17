<script lang="ts">
  import CollectionSidebar from './CollectionSidebar.svelte'
  import SettingsSidebar from '@renderer/features/settings/SettingsSidebar.svelte'
  import { SidebarModeId, type SidebarMode } from './sidebarModes.svelte.ts'

  /** Sidebar host that renders the content of the active sidebar mode. */
  let {
    mode,
    isLibraryReady,
    isLibraryLoading,
    onScreenCollectionSelect,
    onDeleteSelectedPromptCollection
  }: {
    /** Active sidebar mode, chosen by the active screen. */
    mode: SidebarMode
    isLibraryReady: boolean
    isLibraryLoading: boolean
    /** Navigates to a collection selected from a collection mode. */
    onScreenCollectionSelect: (collectionId: string) => void
    /** Opens the screen-owned deletion flow for a collection mode's selected collection. */
    onDeleteSelectedPromptCollection: (collectionId: string) => void
  } = $props()
</script>

<aside data-testid="app-sidebar" data-sidebar-mode={mode.id} class="appSidebar flex h-full w-full flex-col text-foreground/80">
  {#if mode.id === SidebarModeId.Settings}
    <SettingsSidebar modeData={mode.data} />
  {:else}
    {#key mode.id}
      <CollectionSidebar
        modeData={mode.data}
        {isLibraryReady}
        {isLibraryLoading}
        {onScreenCollectionSelect}
        {onDeleteSelectedPromptCollection}
      />
    {/key}
  {/if}
</aside>
