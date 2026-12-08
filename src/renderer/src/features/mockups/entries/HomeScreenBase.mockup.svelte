<script lang="ts">
  import {
    ArrowRight, BookOpen, Check, Clock, Database, ExternalLink, FileText, FolderKanban, FolderOpen, FolderPlus,
    Folders, HardDrive, Home, Layers, LayoutGrid, Pencil, Plus, X
  } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import ErrorDialog from '@renderer/common/cthulhu-ui/dialogs/ErrorDialog.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import CountDisplay from '@renderer/common/cthulhu-ui/layout/CountDisplay.svelte'
  import CthulhuPromptWordmark from '@renderer/common/cthulhu-ui/layout/CthulhuPromptWordmark.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import NumberedStepRow from '@renderer/common/cthulhu-ui/layout/NumberedStepRow.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import SelectorButton from '@renderer/common/cthulhu-ui/selectors/SelectorButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'

  // Visual baseline of HomeScreen and the dialogs it opens: Welcome (shown by the shell), Open Library, Create
  // Library, Rename Library, and Failed to Open Library. The screen and dialogs are composed from the shared cthulhu-ui
  // components, as the live ones are. The live Home feature components, the library naming rules, the shell's
  // library workflows, the managed library catalog, and Explorer are recreated or simulated locally; no preload, IPC,
  // shell, or domain imports.

  type MockLibrary = {
    /** Survives renames, which move the library to a new managed file. */
    id: string
    name: string
    /** Managed database file shown under the name and as the picker row tooltip. */
    path: string
    /** Tasks, routines, and templates in every status. */
    promptCount: number
    collectionCount: number
    projectCount: number
    fileSizeBytes: number
    /** Last successful open on this machine, in epoch milliseconds; null when never opened here. */
    lastOpenedAt: number | null
    /** Restored work tabs hide the New Tab callout. */
    hasWorkTabs: boolean
    /** A My Tasks collection turns Welcome's action into Open My Tasks instead of Open New Tab. */
    hasMyTasks: boolean
    /** Failure the shell reports when this database is opened. */
    openError?: string
  }

  /** Catalog snapshot row taken when the Open Library dialog opens. */
  type PickerEntry = MockLibrary & { isCurrent: boolean }

  const librariesDirectory = 'C:\\Users\\Alex\\AppData\\Roaming\\CthulhuPrompt\\Libraries'
  /** Managed filenames drop all whitespace from the trimmed display name. */
  const toFileName = (name: string) => name.trim().replace(/\s+/g, '')
  const toLibraryPath = (name: string) => `${librariesDirectory}\\${toFileName(name)}.cthulhuprompt`

  /** Sample open times are relative to when the mockup mounts, so the picker's labels stay current. */
  const mountedAt = new Date()
  const minutesAgo = (minutes: number) => mountedAt.getTime() - minutes * 60_000
  const daysAgoAt = (days: number, hour: number, minute: number) =>
    new Date(mountedAt.getFullYear(), mountedAt.getMonth(), mountedAt.getDate() - days, hour, minute).getTime()

  // Sample catalog: Product Development starts open without tabs, so the New Tab callout shows. Game Jam Prototypes
  // has no My Tasks collection, Personal Scratchpad shows the singular labels, Team Shared Prompts has never been
  // opened here, and Research Archive fails to open. Replace it with [] to preview the empty picker and the
  // no-library Home state.
  const sampleCatalog: MockLibrary[] = [
    {
      id: 'product-development', name: 'Product Development', path: toLibraryPath('Product Development'),
      promptCount: 47, collectionCount: 6, projectCount: 2, fileSizeBytes: 1_887_437,
      lastOpenedAt: minutesAgo(3), hasWorkTabs: false, hasMyTasks: true
    },
    {
      id: 'client-website-redesign', name: 'Client Website Redesign', path: toLibraryPath('Client Website Redesign'),
      promptCount: 18, collectionCount: 3, projectCount: 1, fileSizeBytes: 421_888,
      lastOpenedAt: minutesAgo(95), hasWorkTabs: true, hasMyTasks: true
    },
    {
      id: 'game-jam-prototypes', name: 'Game Jam Prototypes', path: toLibraryPath('Game Jam Prototypes'),
      promptCount: 12, collectionCount: 4, projectCount: 1, fileSizeBytes: 274_432,
      lastOpenedAt: daysAgoAt(1, 16, 40), hasWorkTabs: true, hasMyTasks: false
    },
    {
      id: 'personal-scratchpad', name: 'Personal Scratchpad', path: toLibraryPath('Personal Scratchpad'),
      promptCount: 1, collectionCount: 3, projectCount: 1, fileSizeBytes: 98_304,
      lastOpenedAt: daysAgoAt(6, 10, 5), hasWorkTabs: true, hasMyTasks: true
    },
    {
      id: 'research-archive', name: 'Research Archive', path: toLibraryPath('Research Archive'),
      promptCount: 231, collectionCount: 14, projectCount: 4, fileSizeBytes: 6_710_886,
      lastOpenedAt: daysAgoAt(74, 14, 20), hasWorkTabs: true, hasMyTasks: true,
      openError: 'Unsupported library database version'
    },
    {
      id: 'team-shared-prompts', name: 'Team Shared Prompts', path: toLibraryPath('Team Shared Prompts'),
      promptCount: 64, collectionCount: 5, projectCount: 2, fileSizeBytes: 2_516_582,
      lastOpenedAt: null, hasWorkTabs: false, hasMyTasks: true
    }
  ]
  /** Edit to preview the Create and Rename inline save failure, which the sample catalog cannot produce. */
  const simulatedSaveError = null as string | null
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'
  // eslint-disable-next-line no-control-regex
  const illegalNameCharacters = /[<>:"/\\|?*\x00-\x1f]/
  const reservedNames = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i

  // Local sample state keeps the screen and its dialogs independent of the real library.
  let catalog = $state.raw<MockLibrary[]>(sampleCatalog)
  let libraryId = $state<string | null>(sampleCatalog[0]?.id ?? null)
  /** Simulated shell library actions in flight. */
  let libraryActionCount = $state(0)
  /** Tracks the simulated catalog request before a library dialog opens. */
  let isSelectingLibrary = $state(false)
  /** The shell owns Welcome, which opens over Home. */
  let showWelcomeDialog = $state(false)
  /** The Open dialog owns its catalog snapshot and reference time until dismissed. */
  let pickerEntries = $state.raw<PickerEntry[] | null>(null)
  let pickerOpenedAt = $state.raw(new Date())
  /** A newly opened form owns one Create or Rename draft. */
  let nameDialog = $state<'create' | 'rename' | null>(null)
  /** Create and Rename validate against the catalog snapshot taken when they open. */
  let nameDialogCatalog = $state.raw<MockLibrary[]>([])
  let initialName = $state('')
  let nameDraft = $state('')
  let includeExamples = $state(true)
  let hasInteractedWithName = $state(false)
  let submissionError = $state<string | null>(null)
  let showLibraryOpenErrorDialog = $state(false)
  let libraryOpenErrorText = $state('')

  const library = $derived(catalog.find((entry) => entry.id === libraryId) ?? null)
  const isLibraryLoading = $derived(libraryActionCount > 0)
  /** Prevents concurrent library workflows and duplicate catalog requests. */
  const isLibraryActionDisabled = $derived(isLibraryLoading || isSelectingLibrary)
  /** The shell's Welcome action targets My Tasks, else a New Tab, and is hidden without a library. */
  const welcomeAction = $derived(library ? (library.hasMyTasks ? 'Open My Tasks' : 'Open New Tab') : null)

  /** Mirrors the managed naming rules, including case- and space-insensitive duplicates. */
  const getLibraryNameError = (name: string, existing: MockLibrary[]): string | null => {
    if (!name.trim()) return 'Library name cannot be empty'
    if (name.length > 100) return 'Library name must be 100 characters or less'
    if (illegalNameCharacters.test(name)) return 'Library name contains illegal characters: < > : " / \\ | ? *'
    if (reservedNames.test(toFileName(name))) return 'This is a reserved system name and cannot be used'
    if (name.startsWith('.') || name.endsWith('.')) return 'Library name cannot start or end with dots'
    const fileName = toFileName(name).toLowerCase()
    return existing.some((entry) => toFileName(entry.name).toLowerCase() === fileName)
      ? 'A library with this name already exists'
      : null
  }

  const libraryNameError = $derived(getLibraryNameError(nameDraft, nameDialogCatalog))
  /** Show the inline error only after the user has edited the name. */
  const displayedLibraryNameError = $derived(hasInteractedWithName ? libraryNameError : null)
  /** A rename needs an actual name change and both actions require a valid name. */
  const submitDisabled = $derived(Boolean(libraryNameError || isLibraryLoading || nameDraft.trim() === initialName))
  const submitText = $derived(nameDialog === 'rename'
    ? isLibraryLoading ? 'Renaming...' : 'Rename Library'
    : isLibraryLoading ? 'Creating...' : 'Create Library')

  /** Simulated work timers, cancelled if the mockup unmounts; clearing a fired timer is a no-op. */
  const timers: number[] = []
  const wait = (milliseconds: number) =>
    new Promise<void>((resolve) => {
      timers.push(window.setTimeout(resolve, milliseconds))
    })

  // Side effect cleanup: a discarded mockup must not finish pending simulated work.
  $effect(() => () => {
    for (const id of timers) window.clearTimeout(id)
  })

  /** Formats the local open time for recent days and a short date for older visits. */
  const formatLastOpened = (timestamp: number, now: Date): string => {
    if (now.getTime() - timestamp < 60_000) return 'Just now'
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    const opened = new Date(timestamp)
    const day = opened.toDateString()
    if (day === now.toDateString() || day === yesterday.toDateString()) {
      return `${day === now.toDateString() ? 'Today' : 'Yesterday'}, ${opened.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    }
    return opened.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }

  /** Displays whole KB below 1 MB and at most one decimal place above it. */
  const formatFileSize = (bytes: number): string => {
    const kb = bytes / 1024
    return kb < 1024 ? `${Math.round(kb)} KB` : `${Math.round((kb / 1024) * 10) / 10} MB`
  }

  /** Pins the current library, then orders the rest by most recent open and name. */
  const comparePickerEntries = (left: PickerEntry, right: PickerEntry) =>
    Number(right.isCurrent) - Number(left.isCurrent) ||
    (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0) ||
    left.name.localeCompare(right.name)

  /** Records a successful open, which the picker uses for its order and last-opened time. */
  const recordLibraryOpen = (id: string) => {
    catalog = catalog.map((entry) => (entry.id === id ? { ...entry, lastOpenedAt: Date.now() } : entry))
  }

  const showLibraryOpenError = (message: string) => {
    libraryOpenErrorText = message
    showLibraryOpenErrorDialog = true
  }

  /** Refreshes the catalog details needed by the requested dialog, which opens with a fresh form or snapshot. */
  const showCatalogDialog = async (dialog: 'open' | 'create' | 'rename') => {
    isSelectingLibrary = true
    await wait(120)
    if (dialog === 'open') {
      pickerOpenedAt = new Date()
      pickerEntries = catalog
        .map((entry) => ({ ...entry, isCurrent: entry.id === libraryId }))
        .sort(comparePickerEntries)
    } else {
      nameDialogCatalog = dialog === 'rename' ? catalog.filter((entry) => entry.id !== libraryId) : catalog
      initialName = dialog === 'rename' ? (library?.name ?? '') : ''
      nameDraft = initialName
      includeExamples = true
      hasInteractedWithName = false
      submissionError = null
      nameDialog = dialog
    }
    isSelectingLibrary = false
  }

  /** The shell closes the current library first, and stays closed when loading fails. */
  const selectLibrary = async (entry: PickerEntry) => {
    pickerEntries = null
    libraryActionCount += 1
    libraryId = null
    await wait(700)
    libraryActionCount -= 1
    if (entry.openError) {
      showLibraryOpenError(entry.openError)
      return
    }
    libraryId = entry.id
    recordLibraryOpen(entry.id)
  }

  /** Saves the new or renamed file, then reopens it like the shell; a failure keeps the draft for a retry. */
  const saveLibraryName = async () => {
    if (submitDisabled) return
    submissionError = null
    const name = nameDraft.trim()
    const isRename = nameDialog === 'rename'
    libraryActionCount += 1
    await wait(600)
    if (simulatedSaveError) {
      libraryActionCount -= 1
      submissionError = simulatedSaveError
      return
    }
    // New libraries hold My Tasks, My Routines, and My Templates in one project, with a tab for each collection;
    // the examples add three tasks, a routine, and three templates.
    const saved: MockLibrary = isRename && library
      ? { ...library, name, path: toLibraryPath(name) }
      : {
          id: `created-${Date.now()}`, name, path: toLibraryPath(name),
          promptCount: includeExamples ? 7 : 0, collectionCount: 3, projectCount: 1,
          fileSizeBytes: includeExamples ? 196_608 : 151_552, lastOpenedAt: null, hasWorkTabs: true, hasMyTasks: true
        }
    catalog = isRename ? catalog.map((entry) => (entry.id === saved.id ? saved : entry)) : [...catalog, saved]
    libraryId = null
    await wait(300)
    libraryActionCount -= 1
    libraryId = saved.id
    recordLibraryOpen(saved.id)
    nameDialog = null
  }

  /** The shell closes the database before Home returns to its no-library state. */
  const closeLibrary = async () => {
    libraryActionCount += 1
    await wait(150)
    libraryId = null
    libraryActionCount -= 1
  }
</script>

<section class="home-base font-sans" data-testid="base-home-mockup">
  <main class="flex min-w-0 flex-1 overflow-y-auto px-8 py-12" data-testid="home-screen">
    <section class="m-auto flex w-full max-w-[780px] min-w-0 flex-col gap-[30px]" data-testid="home-layout">
      <header class="flex flex-wrap items-end justify-between gap-5">
        <CthulhuPromptWordmark data-testid="home-title" />
        <div class="flex items-center gap-2">
          <Button
            icon={BookOpen}
            text="Welcome"
            variant={library ? 'neutral' : 'accent'}
            appearance={library ? 'outline' : 'filled'}
            testId="show-welcome-button"
            onclick={() => { showWelcomeDialog = true }}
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
        <CardSurface class="overflow-hidden" role="region" aria-label="Library" data-testid="home-primary-card">
          <!-- Library details, rename pencil, and Explorer action. -->
          <Row
            variant="library"
            icon={FolderOpen}
            label={library?.name ?? 'No library open'}
            labelTitle={library?.name}
            detail={library?.path ?? 'Open a library or create one to get started.'}
            detailTitle={library?.path}
            detailTestId={library ? 'library-ready-path' : undefined}
            class="p-4"
          >
            {#snippet labelAction()}
              <!-- Only an open library has a name to rename. -->
              {#if library}
                <IconButton
                  icon={Pencil}
                  label="Rename library"
                  title="Rename library"
                  size="compact-large-icon"
                  baseVariant="muted"
                  hoverVariant="glyph"
                  testId="library-title-edit"
                  disabled={isLibraryActionDisabled}
                  onclick={() => showCatalogDialog('rename')}
                />
              {/if}
            {/snippet}
            {#snippet trailing()}
              <IconButton
                icon={ExternalLink}
                label="Open Library Folder"
                title="Open Library Folder"
                testId="home-open-library-folder-button"
                disabled={!library}
                onclick={() => { /* Windows Explorer is outside this self-contained preview. */ }}
              />
            {/snippet}
          </Row>
          <Separator />
          <div class="flex flex-wrap items-center justify-between gap-5 p-4">
            <div class="flex flex-wrap items-center gap-[22px]">
              <CountDisplay
                icon={FileText}
                count={library?.promptCount ?? 0}
                label="Prompts"
                data-testid="home-prompt-count-stat"
              />
              <CountDisplay
                icon={Folders}
                count={library?.collectionCount ?? 0}
                label="Collections"
                data-testid="home-prompt-collection-count-stat"
              />
            </div>
            <div class="ml-auto flex items-center gap-2">
              <Button
                testId="open-library-button"
                icon={FolderOpen}
                text="Open"
                variant={library ? 'neutral' : 'accent'}
                appearance={library ? 'outline' : 'filled'}
                onclick={() => showCatalogDialog('open')}
                disabled={isLibraryActionDisabled}
              />
              <Button
                testId="create-library-button"
                icon={FolderPlus}
                text="Create"
                variant={library ? 'neutral' : 'accent'}
                appearance={library ? 'outline' : 'filled'}
                onclick={() => showCatalogDialog('create')}
                disabled={isLibraryActionDisabled}
              />
              <Button
                testId="close-library-button"
                icon={X}
                text="Close"
                appearance="outline"
                onclick={closeLibrary}
                disabled={!library || isLibraryActionDisabled}
              />
            </div>
          </div>
        </CardSurface>

        <!-- Points an open library without tabs to the tab bar, where its collections open. -->
        {#if library && !library.hasWorkTabs}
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
                  onclick={() => { /* The New Tab screen is outside this self-contained preview. */ }}
                />
              {/snippet}
            </Row>
          </CardSurface>
        {/if}
      </div>
    </section>

    {#if pickerEntries}
      {@const entries = pickerEntries}
      <Dialog
        open
        icon={FolderOpen}
        title="Open Library"
        subtitle="Choose a library to open."
        submitText=""
        showSubmitButton={false}
        scrollBody
        class="w-full max-w-[640px]"
        oncancel={() => { pickerEntries = null }}
      >
        {#if entries.length}
          <ul class="m-0 grid list-none gap-2 px-0 py-4" data-testid="open-library-list">
            {#each entries as entry (entry.path)}
              <li class="min-w-0">
                <!-- Large tile: name over a stat line, then right-aligned open state, history, and size. -->
                <SelectorButton
                  variant="tile"
                  size="large"
                  icon={Database}
                  text={entry.name}
                  title={entry.path}
                  detailParts={[
                    { icon: FileText, count: entry.promptCount, text: entry.promptCount === 1 ? 'Prompt' : 'Prompts' },
                    { icon: Folders, count: entry.collectionCount, text: entry.collectionCount === 1 ? 'Collection' : 'Collections' },
                    { icon: FolderKanban, count: entry.projectCount, text: entry.projectCount === 1 ? 'Project' : 'Projects' }
                  ]}
                  trailingDetailParts={[
                    ...(!entry.isCurrent && entry.lastOpenedAt !== null
                      ? [{ icon: Clock, text: formatLastOpened(entry.lastOpenedAt, pickerOpenedAt), testId: 'library-last-opened' }]
                      : []),
                    { icon: HardDrive, text: formatFileSize(entry.fileSizeBytes) }
                  ]}
                  openInTab={entry.isCurrent}
                  openTitle="Currently open"
                  ariaCurrent={entry.isCurrent ? 'true' : undefined}
                  chevron="navigate"
                  testId="open-library-option"
                  onclick={() => selectLibrary(entry)}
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
    {/if}

    {#if nameDialog}
      {@const mode = nameDialog}
      <Dialog
        open
        class="w-full max-w-[620px]"
        icon={mode === 'create' ? FolderPlus : Pencil}
        title={mode === 'create' ? 'Create Library' : 'Rename Library'}
        subtitle={mode === 'create' ? 'Choose a name for your new library.' : 'Choose a new name for this library.'}
        {submitText}
        {submitDisabled}
        submitTestId={mode + '-library-submit-button'}
        submitVariant="accent"
        oncancel={() => { nameDialog = null }}
        cancelDisabled={isLibraryLoading}
        onsubmit={saveLibraryName}
      >
        <!-- Standard stacked dialog fields shared by Create and Rename. -->
        <div class="grid min-w-0 gap-[17px] overflow-visible px-4 py-4">
          <div data-testid={mode + '-library-name-field'}>
            <TitleSubtitleStack class="mb-[7px]">
              <div class="flex items-center gap-1">
                <Title title="Library Name" variant="small" />
                <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
              </div>
              <Subtitle id="mock-library-name-help" text="This name is also used for the library file." />
            </TitleSubtitleStack>
            <FloatingValidationMessage message={displayedLibraryNameError} textTestId={mode + '-library-name-error'}>
              <TextInput
                id="mock-library-name-input"
                class="w-full"
                bind:value={nameDraft}
                aria-label="Library Name"
                aria-describedby="mock-library-name-help"
                placeholder="Name..."
                data-testid={mode + '-library-name-input'}
                aria-invalid={displayedLibraryNameError ? 'true' : undefined}
                disabled={isLibraryLoading}
                oninput={() => {
                  hasInteractedWithName = true
                  submissionError = null
                }}
              />
            </FloatingValidationMessage>
          </div>

          {#if submissionError}
            <MessageRow
              text={submissionError}
              variant="danger"
              textTestId={mode + '-library-submit-error'}
              class="w-full"
            />
          {/if}

          {#if mode === 'create'}
            <div data-testid="create-library-examples-row">
              <TitleSubtitleStack class="mb-[7px]">
                <Title title="Add Examples" variant="small" />
                <Subtitle text="Include example prompts in the starter collections." />
              </TitleSubtitleStack>
              <ToggleButton
                testId="create-library-examples-toggle"
                pressed={includeExamples}
                disabled={isLibraryLoading}
                onclick={() => { includeExamples = !includeExamples }}
              />
            </div>
          {/if}
        </div>
      </Dialog>
    {/if}

    <ErrorDialog
      bind:open={showLibraryOpenErrorDialog}
      title="Failed to Open Library"
      description="The library could not be opened."
      errorText={libraryOpenErrorText}
    />
  </main>
</section>

{#if showWelcomeDialog}
  <!-- Four steps guide the user from the starter library to copying a prompt. The collection or New Tab its action
       opens is outside this self-contained preview. -->
  <Dialog
    bind:open={showWelcomeDialog}
    icon={BookOpen}
    title="Welcome to Cthulhu Prompt"
    subtitle="Your first prompt, from library to clipboard."
    submitText={welcomeAction ?? ''}
    submitIcon={ArrowRight}
    submitTestId="welcome-open-tab-button"
    showSubmitButton={Boolean(welcomeAction)}
    scrollBody
    class="w-full max-w-[800px]"
    onsubmit={() => { showWelcomeDialog = false }}
  >
    <ol class="m-0 list-none px-3" data-testid="welcome-steps">
      <NumberedStepRow
        number={1}
        icon={Home}
        title="Make the library yours"
        description="You can rename the default library on Home, and rename its project and collections from a New Tab. Use the tabs at the top to switch between open collections."
      >
        {#snippet tip()}
          To open another collection, click + (New Tab) and choose it from the list.
        {/snippet}
      </NumberedStepRow>
      <NumberedStepRow
        number={2}
        icon={Layers}
        title="Build a prompt template"
        badge="Optional"
        description="Select the My Templates tab to write a reusable workflow. You can investigate a bug, implement a feature with Q&amp;A, or create mockups. Your task's text is added when you copy."
      >
        {#snippet tip()}
          <span class="welcome-workflow">Investigate a bug</span>
          <span class="welcome-workflow">Implement a feature</span>
          <span class="welcome-workflow">Create mockups</span>
        {/snippet}
      </NumberedStepRow>
      <NumberedStepRow
        number={3}
        icon={FileText}
        title="Add a task"
        description="Select the My Tasks tab and add the change you want your AI to make. Include context, requirements, and details. Name your tasks and group them into custom categories."
      >
        {#snippet tip()}
          Backlog<ArrowRight size={14} aria-hidden="true" />
          Todo<ArrowRight size={14} aria-hidden="true" />
          In Progress<ArrowRight size={14} aria-hidden="true" />
          <span class="welcome-completed">Completed</span>
        {/snippet}
      </NumberedStepRow>
      <NumberedStepRow
        number={4}
        icon={CopyLayersIcon}
        title="Pick a template. Copy and go."
        description="In the task editor, click Copy with Template to choose a template and copy the combined text, or Copy without Template to copy the task as written. Paste into your AI tool and send it off!"
      >
        {#snippet tip()}
          <Check size={16} class="shrink-0 text-[var(--ui-hoverable-icon-glyph)]" aria-hidden="true" />
          <span class="min-w-0 flex-1">When the AI finishes, check off the task to move it to Completed.</span>
        {/snippet}
      </NumberedStepRow>
    </ol>
  </Dialog>
{/if}

<style>
  .home-base {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 100%;
    color: var(--ui-normal-text);
  }

  .welcome-workflow {
    padding: 2px 9px;
    border-radius: 4px;
    background: var(--ui-neutral-field-surface);
  }

  .welcome-completed {
    color: var(--ui-normal-text);
  }
</style>
