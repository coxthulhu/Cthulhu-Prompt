<script lang="ts">
  import { ExternalLink, FolderOpen, Pencil } from '@lucide/svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import { ipcInvoke, runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'

  /** Current library and distinct selectors for each summary surface. */
  let { libraryName, libraryPath, pathTestId, openFolderTestId, renameDisabled, onRename } = $props<{
    libraryName?: string
    libraryPath: string | null
    pathTestId: string
    openFolderTestId: string
    /** Blocks the title's rename pencil while another library workflow runs. */
    renameDisabled: boolean
    /** Opens the Rename Library dialog for the open library. */
    onRename: () => void
  }>()

  /** Reveals the selected library database in Windows Explorer. */
  const openLibraryFolder = (): void => {
    void runIpcBestEffort(() => ipcInvoke<void>('open-library-folder'))
  }
</script>

<!-- Library details, rename pencil, and Explorer action for the Home screen. -->
<Row
  variant="library"
  icon={FolderOpen}
  label={libraryName ?? 'No library open'}
  labelTitle={libraryName}
  detail={libraryPath ?? 'Open a library or create one to get started.'}
  detailTitle={libraryPath ?? undefined}
  detailTestId={libraryPath ? pathTestId : undefined}
  class="p-4"
>
  {#snippet labelAction()}
    <!-- Only an open library has a name to rename. -->
    {#if libraryPath}
      <IconButton
        icon={Pencil}
        label="Rename library"
        title="Rename library"
        size="compact-large-icon"
        baseVariant="muted"
        hoverVariant="glyph"
        testId="library-title-edit"
        disabled={renameDisabled}
        onclick={onRename}
      />
    {/if}
  {/snippet}
  {#snippet trailing()}
    <IconButton
      icon={ExternalLink}
      label="Open Library Folder"
      title="Open Library Folder"
      testId={openFolderTestId}
      disabled={!libraryPath}
      onclick={openLibraryFolder}
    />
  {/snippet}
</Row>
