<script lang="ts">
  import {
    BookOpen,
    ExternalLink,
    FileText,
    FolderOpen,
    FolderPlus,
    Folders,
    LayoutGrid,
    Plus,
    X
  } from '@lucide/svelte'
  import ErrorDialog from '@renderer/common/cthulhu-ui/dialogs/ErrorDialog.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import CountDisplay from '@renderer/common/cthulhu-ui/layout/CountDisplay.svelte'
  import CthulhuPromptWordmark from '@renderer/common/cthulhu-ui/layout/CthulhuPromptWordmark.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import type { LibraryListEntry, LibraryPickerEntry } from '@shared/domain/library/Library'
  import { ipcInvoke } from '@renderer/data/IpcFramework/IpcInvoke'
  import type { LibrarySelectionResult } from '@renderer/features/library/types'
  import LibrarySummary from '@renderer/features/library/LibrarySummary.svelte'
  import LibraryNameDialog from './LibraryNameDialog.svelte'
  import OpenLibraryDialog from './OpenLibraryDialog.svelte'

  const libraryOpenErrorFallbackText = 'Failed to open library. Please try again.'

  let {
    onShowWelcome,
    showLibraryOpenErrorDialog = $bindable(false),
    libraryOpenErrorText = $bindable(libraryOpenErrorFallbackText),
    libraryPath, libraryName,
    isLibraryReady,
    isLibraryLoading,
    promptCount,
    promptCollectionCount,
    hasWorkTabs,
    onAddWorkTab,
    onLibrarySelect,
    onLibraryCreate,
    onLibraryRename,
    onLibraryClear,
    onWorkflowBusy
  } = $props<{
    /** Opens the same introduction presented over the first-launch collection. */
    onShowWelcome: () => void
    /** Open-failure dialog visibility, also raised by the shell for double-clicked library files. */
    showLibraryOpenErrorDialog?: boolean
    /** Failure details shown by the open-failure dialog. */
    libraryOpenErrorText?: string
    libraryName?: string
    libraryPath: string | null
    isLibraryReady: boolean
    isLibraryLoading: boolean
    promptCount: number
    promptCollectionCount: number
    /** Whether any work tab is open, which hides the New Tab callout. */
    hasWorkTabs: boolean
    /** Appends and selects a New Tab, like the title bar's New Tab button. */
    onAddWorkTab: () => void
    onLibrarySelect: (libraryPath: string) => Promise<LibrarySelectionResult>
    onLibraryCreate: (
      libraryName: string,
      includeExamplePrompts: boolean
    ) => Promise<LibrarySelectionResult>
    /** Renames the current library and restores its session at the new path. */
    onLibraryRename: (name: string) => Promise<LibrarySelectionResult>
    onLibraryClear: () => void
    /** Defers update notifications during library selection and loading. */
    onWorkflowBusy: (busy: boolean) => void
  }>()

  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'

  /** Existing managed names for Create and Rename validation. */
  let libraries = $state<LibraryListEntry[]>([])
  /** The Open dialog owns its catalog snapshot until dismissed. */
  let pickerEntries = $state.raw<LibraryPickerEntry[] | null>(null)
  /** A newly mounted form owns one Create or Rename draft. */
  let nameDialog = $state<'create' | 'rename' | null>(null)
  /** Tracks the catalog request before opening a library dialog. */
  let isSelectingLibrary = $state(false)

  // Side effect: defer updater notifications while Home owns a picker or dialog.
  $effect(() => {
    onWorkflowBusy(Boolean(nameDialog) ||
      showLibraryOpenErrorDialog || pickerEntries !== null || isSelectingLibrary || isLibraryLoading)
  })

  // Side effect: release the workflow block if navigation unmounts Home.
  $effect(() => () => onWorkflowBusy(false))

  const getErrorMessage = (error: unknown): string | undefined =>
    error instanceof Error ? error.message : typeof error === 'string' ? error : undefined

  const showLibraryOpenError = (message?: string) => {
    libraryOpenErrorText = message?.trim() ? message : libraryOpenErrorFallbackText
    showLibraryOpenErrorDialog = true
  }

  /** Refreshes the catalog details needed by the requested dialog. */
  const showCatalogDialog = async (dialog: 'open' | 'create' | 'rename') => {
    isSelectingLibrary = true
    try {
      if (dialog === 'open') {
        pickerEntries = await ipcInvoke<LibraryPickerEntry[]>('list-library-picker-entries')
      } else {
        libraries = await ipcInvoke<LibraryListEntry[]>('list-libraries')
        nameDialog = dialog
      }
    } catch (error) { showLibraryOpenError(getErrorMessage(error)) }
    finally { isSelectingLibrary = false }
  }

  /** Loads a clicked database using the shell's normal library-switching workflow. */
  const selectLibrary = async (path: string) => {
    pickerEntries = null
    /** Surface failures here while the shell restores the selected library session. */
    const result = await onLibrarySelect(path)
    if (!result.success) showLibraryOpenError(result.message)
  }

  /** Prevents concurrent library workflows and duplicate picker invocations. */
  const isLibraryActionDisabled = $derived(isLibraryLoading || isSelectingLibrary)
</script>

<main class="flex min-w-0 flex-1 overflow-y-auto px-8 py-12" data-testid="home-screen">
  <section
    class="m-auto flex w-full max-w-[780px] min-w-0 flex-col gap-[30px]"
    data-testid="home-layout"
  >
    <header class="flex flex-wrap items-end justify-between gap-5">
      <CthulhuPromptWordmark data-testid="home-title" />
      <div class="flex items-center gap-2">
        <Button
          icon={BookOpen}
          text="Welcome"
          variant={libraryPath ? 'neutral' : 'accent'}
          appearance={libraryPath ? 'outline' : 'filled'}
          testId="show-welcome-button"
          onclick={onShowWelcome}
        />
        <LinkButton
          href={githubIssuesUrl}
          icon={ExternalLink}
          text="Github"
          appearance="outline"
          testId="get-started-github-issues-link"
          target="_blank"
          rel="noreferrer"
        />
      </div>
    </header>

    <!-- The cards stack closer to each other than to the header. -->
    <div class="flex flex-col gap-3">
      <CardSurface
        class="overflow-hidden"
        role="region"
        aria-label="Library"
        data-testid="home-primary-card"
      >
        <LibrarySummary {libraryName} {libraryPath} pathTestId="library-ready-path"
          openFolderTestId="home-open-library-folder-button" renameDisabled={isLibraryActionDisabled}
          onRename={() => showCatalogDialog('rename')} />
        <Separator />
        <div class="flex flex-wrap items-center justify-between gap-5 p-4">
          <div class="flex flex-wrap items-center gap-[22px]">
            <CountDisplay
              icon={FileText}
              count={promptCount}
              label="Prompts"
              data-testid="home-prompt-count-stat"
            />
            <CountDisplay
              icon={Folders}
              count={promptCollectionCount}
              label="Collections"
              data-testid="home-prompt-collection-count-stat"
            />
          </div>
          <div class="ml-auto flex items-center gap-2">
            <Button
              testId="open-library-button"
              icon={FolderOpen}
              text="Open"
              variant={libraryPath ? 'neutral' : 'accent'}
              appearance={libraryPath ? 'outline' : 'filled'}
              onclick={() => showCatalogDialog('open')}
              disabled={isLibraryActionDisabled}
            />
            <Button
              testId="create-library-button"
              icon={FolderPlus}
              text="Create"
              variant={libraryPath ? 'neutral' : 'accent'}
              appearance={libraryPath ? 'outline' : 'filled'}
              onclick={() => showCatalogDialog('create')}
              disabled={isLibraryActionDisabled}
            />
            <Button
              testId="close-library-button"
              icon={X}
              text="Close"
              appearance="outline"
              onclick={onLibraryClear}
              disabled={!isLibraryReady || isLibraryActionDisabled}
            />
          </div>
        </div>
      </CardSurface>

      <!-- Points an open library without tabs to the tab bar, where its collections open. -->
      {#if isLibraryReady && !hasWorkTabs}
        <CardSurface role="region" aria-label="Get started" data-testid="home-new-tab-card">
          <Row
            icon={LayoutGrid}
            label="Open a new tab to get started"
            detail="Your collections open in tabs at the top of the window."
            wrapDetail
            class="p-4"
          >
            {#snippet trailing()}
              <Button
                testId="home-new-tab-button"
                icon={Plus}
                text="New Tab"
                variant="accent"
                onclick={onAddWorkTab}
              />
            {/snippet}
          </Row>
        </CardSurface>
      {/if}
    </div>
  </section>

  {#if pickerEntries}
    <OpenLibraryDialog libraries={pickerEntries} onselect={selectLibrary} onclose={() => { pickerEntries = null }} />
  {/if}

  {#if nameDialog}
    <LibraryNameDialog
      mode={nameDialog}
      initialName={nameDialog === 'rename' ? libraryName : ''}
      libraries={nameDialog === 'rename' ? libraries.filter((entry) => entry.path !== libraryPath) : libraries}
      {isLibraryLoading}
      onsave={nameDialog === 'rename' ? onLibraryRename : onLibraryCreate}
      onclose={() => { nameDialog = null }}
    />
  {/if}

  <ErrorDialog
    bind:open={showLibraryOpenErrorDialog}
    title="Failed to Open Library"
    description="The library could not be opened."
    errorText={libraryOpenErrorText}
  />
</main>
