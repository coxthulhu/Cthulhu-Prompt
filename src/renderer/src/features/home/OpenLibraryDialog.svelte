<script lang="ts">
  import { Clock, Database, FileText, FolderKanban, FolderOpen, Folders, HardDrive } from '@lucide/svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import SelectorButton from '@renderer/common/cthulhu-ui/selectors/SelectorButton.svelte'
  import type { LibraryPickerEntry } from '@shared/domain/library/Library'

  /** Managed library picker, mounted with a fresh catalog each time Home opens it. */
  let { libraries, onselect, onclose }: {
    libraries: LibraryPickerEntry[]
    onselect: (path: string) => void
    onclose: () => void
  } = $props()

  /** All timestamps are relative to the same instant when the dialog opens. */
  const now = new Date()
  /** Local calendar dates keep yesterday accurate across daylight-saving changes. */
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)

  /** Formats the local open time for recent days and a short date for older visits. */
  function formatLastOpened(timestamp: number): string {
    if (now.getTime() - timestamp < 60_000) return 'Just now'
    /** Calendar day of this library's last successful open. */
    const opened = new Date(timestamp)
    /** Only today's and yesterday's labels include a time of day. */
    const day = opened.toDateString()
    if (day === now.toDateString() || day === yesterday.toDateString()) {
      return `${day === now.toDateString() ? 'Today' : 'Yesterday'}, ${opened.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    }
    return opened.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }

  /** Displays whole KB below 1 MB and at most one decimal place above it. */
  function formatFileSize(bytes: number): string {
    /** Library sizes use 1,024 bytes per KB. */
    const kb = bytes / 1024
    return kb < 1024 ? `${Math.round(kb)} KB` : `${Math.round(kb / 1024 * 10) / 10} MB`
  }
</script>

<Dialog open icon={FolderOpen} title="Open Library" subtitle="Choose a library to open."
  submitText="" showSubmitButton={false} scrollBody class="w-full max-w-[640px]" oncancel={onclose}>
  {#if libraries.length}
    <ul class="m-0 grid list-none gap-2 px-0 py-4" data-testid="open-library-list">
      {#each libraries as library (library.path)}
        <li class="min-w-0">
          <SelectorButton
            variant="tile"
            size="large"
            icon={Database}
            text={library.name}
            title={library.path}
            detailParts={[
              { icon: FileText, count: library.promptCount, text: library.promptCount === 1 ? 'Prompt' : 'Prompts' },
              { icon: Folders, count: library.collectionCount, text: library.collectionCount === 1 ? 'Collection' : 'Collections' },
              { icon: FolderKanban, count: library.projectCount, text: library.projectCount === 1 ? 'Project' : 'Projects' }
            ]}
            trailingDetailParts={[
              ...(!library.isCurrent && library.lastOpenedAt !== null
                ? [{ icon: Clock, text: formatLastOpened(library.lastOpenedAt), testId: 'library-last-opened' }] : []),
              { icon: HardDrive, text: formatFileSize(library.fileSizeBytes) }
            ]}
            openInTab={library.isCurrent}
            openTitle="Currently open"
            ariaCurrent={library.isCurrent ? 'true' : undefined}
            chevron="navigate"
            testId="open-library-option"
            onclick={() => onselect(library.path)}
          />
        </li>
      {/each}
    </ul>
  {:else}
    <div class="flex flex-col items-center gap-1 px-4 py-10 text-center" data-testid="open-library-empty">
      <FolderOpen class="mb-2 text-[var(--ui-muted-icon-glyph)]" size={32} strokeWidth={1.5} aria-hidden="true" />
      <Title title="No libraries yet" variant="row" />
      <Subtitle text="Create a library to see it here." />
    </div>
  {/if}
</Dialog>
