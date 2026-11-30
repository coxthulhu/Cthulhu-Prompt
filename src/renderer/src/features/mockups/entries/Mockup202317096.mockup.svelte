<script lang="ts">
  import {
    ArrowRight, BookOpen, Check, ChevronRight, Clock, Database, ExternalLink, FileText,
    FolderKanban, FolderOpen, FolderPlus, Folders, HardDrive, Home, Layers, LayoutGrid, Plus,
    X, Zap,
    type LucideIcon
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
  import OpenIndicator from '@renderer/common/cthulhu-ui/layout/OpenIndicator.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'

  // Visual baseline of HomeScreen and its Welcome, Open Workspace, Create Workspace, and error dialogs, built from the
  // shared cthulhu-ui components. The Open Workspace rows stay local until a shared row matches them. The shell's
  // workspace loading, the managed workspace catalog, and Explorer are simulated locally; no preload, IPC, or domain
  // imports.

  type MockWorkspace = {
    name: string
    /** Managed database file shown under the name. */
    path: string
    promptCount: number
    promptCollectionCount: number
    projectCount: number
    /** When this workspace was last opened, as shown in the Open Workspace list. */
    lastOpened: string
    /** The Open Workspace list's sort key for lastOpened, in epoch milliseconds; null when never opened. */
    lastOpenedAt: number | null
    /** Database file size, as shown in the Open Workspace list. */
    fileSize: string
    /** Restored work tabs hide the New Tab callout. */
    hasWorkTabs: boolean
    /** Failure the shell reports when this database is opened. */
    openError?: string
  }

  type DialogKind = 'welcome' | 'open' | 'create' | 'error'

  const workspacesDirectory = 'C:\\Users\\Alex\\AppData\\Roaming\\CthulhuPrompt\\Workspaces'
  /** Managed filenames drop all whitespace from the display name. */
  const toFileName = (name: string) => name.replace(/\s+/g, '')
  const mockWorkspace = (
    name: string,
    promptCount: number,
    promptCollectionCount: number,
    hasWorkTabs: boolean,
    details: { projectCount: number; lastOpened: string; lastOpenedAt: number | null; fileSize: string },
    openError?: string
  ): MockWorkspace => ({
    name,
    path: `${workspacesDirectory}\\${toFileName(name)}.cthulhuprompt`,
    promptCount,
    promptCollectionCount,
    ...details,
    hasWorkTabs,
    openError
  })

  // Sample catalog: Product Development starts open without tabs, so the New Tab callout shows;
  // the other workspaces restore tabs, and Research Archive fails to open.
  const sampleCatalog = [
    mockWorkspace('Product Development', 47, 6, false, {
      projectCount: 3,
      lastOpened: 'Today, 9:42 AM',
      lastOpenedAt: Date.parse('2026-11-20T09:42'),
      fileSize: '1.8 MB'
    }),
    mockWorkspace('Client Website Redesign', 18, 3, true, {
      projectCount: 2,
      lastOpened: 'Yesterday, 4:15 PM',
      lastOpenedAt: Date.parse('2026-11-19T16:15'),
      fileSize: '640 KB'
    }),
    mockWorkspace('Game Jam Prototypes', 12, 2, true, {
      projectCount: 1,
      lastOpened: 'Nov 12, 2026',
      lastOpenedAt: Date.parse('2026-11-12T14:30'),
      fileSize: '412 KB'
    }),
    mockWorkspace('Personal Scratchpad', 6, 2, true, {
      projectCount: 1,
      lastOpened: 'Oct 29, 2026',
      lastOpenedAt: Date.parse('2026-10-29T11:05'),
      fileSize: '188 KB'
    }),
    mockWorkspace(
      'Research Archive',
      31,
      4,
      true,
      { projectCount: 4, lastOpened: 'Aug 3, 2026', lastOpenedAt: Date.parse('2026-08-03T15:20'), fileSize: '2.6 MB' },
      'database is locked'
    )
  ]
  /** Edit to preview the inline creation failure, which the sample catalog cannot produce. */
  const simulatedCreateError = null as string | null
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'
  const reservedNames = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i

  const welcomeSteps: Array<{ icon: LucideIcon; title: string; badge?: string; description: string }> = [
    {
      icon: Home,
      title: 'Create a workspace',
      description:
        'Give your workspace a name. Your projects and prompts are saved together in a workspace database. Use the tabs at the top to switch between open collections.'
    },
    {
      icon: Layers,
      title: 'Build a prompt template',
      badge: 'Optional',
      description:
        "Select the My Templates tab to write a reusable workflow. You can investigate a bug, implement a feature with Q&A, or create mockups. Your task's text is added when you copy."
    },
    {
      icon: FileText,
      title: 'Add a prompt task',
      description:
        'Select the My Prompts tab and add the change you want your AI to make. Include context, requirements, and details. Name your tasks and group them into custom categories.'
    },
    {
      icon: Zap,
      title: 'Pick a template. Copy and go.',
      description:
        'Use the quick template button in the prompt editor to assign a template, or choose no template, and copy the combined text. Paste into your AI tool and send it off!'
    }
  ]

  // Local sample state keeps the screen and its dialogs independent of the real workspace.
  let catalog = $state.raw<MockWorkspace[]>(sampleCatalog)
  let workspace = $state.raw<MockWorkspace | null>(sampleCatalog[0])
  /** Simulated shell workspace actions in flight. */
  let workspaceActionCount = $state(0)
  let dialog = $state<DialogKind | null>('open')
  let errorText = $state('')
  let workspaceName = $state('')
  let includeExamples = $state(true)
  let hasInteractedWithName = $state(false)
  let submissionError = $state<string | null>(null)

  const isWorkspaceLoading = $derived(workspaceActionCount > 0)
  /** The open workspace leads, then the rest by most recently opened; unopened workspaces follow by name. */
  const sortedCatalog = $derived(
    [...catalog].sort((left, right) => {
      const openOrder = Number(right.path === workspace?.path) - Number(left.path === workspace?.path)
      return (
        openOrder ||
        (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0) ||
        left.name.localeCompare(right.name)
      )
    })
  )
  /** Mirrors the live naming rules, including case- and space-insensitive duplicates. */
  const workspaceNameError = $derived.by(() => {
    const fileName = toFileName(workspaceName)
    if (!workspaceName.trim()) return 'Workspace name cannot be empty'
    if (workspaceName.length > 100) return 'Workspace name must be 100 characters or less'
    // eslint-disable-next-line no-control-regex
    if (/[<>:"/\\|?*\x00-\x1f]/.test(workspaceName)) {
      return 'Workspace name contains illegal characters: < > : " / \\ | ? *'
    }
    if (reservedNames.test(fileName)) return 'This is a reserved system name and cannot be used'
    if (workspaceName.startsWith('.') || workspaceName.endsWith('.')) {
      return 'Workspace name cannot start or end with dots'
    }
    if (catalog.some((entry) => toFileName(entry.name).toLowerCase() === fileName.toLowerCase())) {
      return 'A workspace with this name already exists'
    }
    return null
  })
  const displayedWorkspaceNameError = $derived(hasInteractedWithName ? workspaceNameError : null)
  const submitDisabled = $derived(Boolean(workspaceNameError || isWorkspaceLoading))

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

  const resetCreateForm = () => {
    workspaceName = ''
    includeExamples = true
    hasInteractedWithName = false
    submissionError = null
  }

  /** Create resets its form on dismissal; its Dialog blocks dismissal while creating. */
  const closeDialog = () => {
    if (dialog === 'create') resetCreateForm()
    dialog = null
  }

  /** Setter for each dialog's open binding: Close, X, Escape, and outside presses dismiss through closeDialog. */
  const closeWhenFalse = (open: boolean) => {
    if (!open) closeDialog()
  }

  const showError = (message: string) => {
    errorText = message
    dialog = 'error'
  }

  /** The shell closes the current workspace first, and stays closed when loading fails. */
  const selectWorkspace = async (entry: MockWorkspace) => {
    dialog = null
    workspaceActionCount += 1
    workspace = null
    await wait(700)
    workspaceActionCount -= 1
    if (entry.openError) {
      showError(entry.openError)
      return
    }
    const opened = { ...entry, lastOpened: 'Just now', lastOpenedAt: Date.now() }
    catalog = catalog.map((candidate) => (candidate.path === entry.path ? opened : candidate))
    workspace = opened
  }

  /** New workspaces hold My Prompts and My Templates, three examples each, and a tab for both. */
  const createWorkspace = async () => {
    if (submitDisabled) return
    submissionError = null
    const name = workspaceName.trim()
    workspaceActionCount += 1
    await wait(900)
    workspaceActionCount -= 1
    if (simulatedCreateError) {
      submissionError = simulatedCreateError
      return
    }
    const created = mockWorkspace(name, includeExamples ? 6 : 0, 2, true, {
      projectCount: 1,
      lastOpened: 'Just now',
      lastOpenedAt: Date.now(),
      fileSize: includeExamples ? '96 KB' : '64 KB'
    })
    catalog = [...catalog, created]
    workspace = created
    resetCreateForm()
    dialog = null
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
            variant={workspace ? 'neutral' : 'accent'}
            appearance={workspace ? 'outline' : 'filled'}
            testId="show-welcome-button"
            onclick={() => { dialog = 'welcome' }}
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
        <CardSurface class="overflow-hidden" role="region" aria-label="Workspace" data-testid="home-primary-card">
          <Row
            variant="workspace"
            icon={FolderOpen}
            label={workspace?.name ?? 'No workspace open'}
            labelTitle={workspace?.name}
            detail={workspace?.path ?? 'Open a workspace or create one to get started.'}
            detailTitle={workspace?.path}
            detailTestId={workspace ? 'workspace-ready-path' : undefined}
            class="p-4"
          >
            {#snippet trailing()}
              <IconButton
                icon={ExternalLink}
                label="Open Workspace Folder"
                title="Open Workspace Folder"
                testId="home-open-workspace-folder-button"
                disabled={!workspace}
                onclick={() => { /* Windows Explorer is outside this self-contained preview. */ }}
              />
            {/snippet}
          </Row>
          <Separator />
          <div class="flex flex-wrap items-center justify-between gap-5 p-4">
            <div class="flex flex-wrap items-center gap-[22px]">
              <CountDisplay
                icon={FileText}
                count={workspace?.promptCount ?? 0}
                label="Prompts"
                data-testid="home-prompt-count-stat"
              />
              <CountDisplay
                icon={Folders}
                count={workspace?.promptCollectionCount ?? 0}
                label="Prompt Collections"
                data-testid="home-prompt-collection-count-stat"
              />
            </div>
            <div class="ml-auto flex items-center gap-2">
              <Button
                icon={FolderOpen}
                text="Open"
                variant={workspace ? 'neutral' : 'accent'}
                appearance={workspace ? 'outline' : 'filled'}
                testId="open-workspace-button"
                disabled={isWorkspaceLoading}
                onclick={() => { dialog = 'open' }}
              />
              <Button
                icon={FolderPlus}
                text="Create"
                variant={workspace ? 'neutral' : 'accent'}
                appearance={workspace ? 'outline' : 'filled'}
                testId="create-workspace-button"
                disabled={isWorkspaceLoading}
                onclick={() => { dialog = 'create' }}
              />
              <Button
                icon={X}
                text="Close"
                appearance="outline"
                testId="close-workspace-button"
                disabled={!workspace || isWorkspaceLoading}
                onclick={() => { workspace = null }}
              />
            </div>
          </div>
        </CardSurface>

        <!-- Points an open workspace without tabs to the tab bar, where its collections open. -->
        {#if workspace && !workspace.hasWorkTabs}
          <CardSurface role="region" aria-label="Get started" data-testid="home-new-tab-card">
            <Row
              icon={LayoutGrid}
              label="Open a new tab to get started"
              detail="Your prompt collections open in tabs at the top of the window."
              wrapDetail
              class="p-4"
            >
              {#snippet trailing()}
                <Button
                  icon={Plus}
                  text="New Tab"
                  variant="accent"
                  testId="home-new-tab-button"
                  onclick={() => { /* The New Tab screen is outside this self-contained preview. */ }}
                />
              {/snippet}
            </Row>
          </CardSurface>
        {/if}
      </div>
    </section>
  </main>
</section>

<!-- Four steps guide the user from creating a workspace to copying a prompt. -->
<Dialog
  bind:open={() => dialog === 'welcome', closeWhenFalse}
  icon={BookOpen}
  title="Welcome to Cthulhu Prompt"
  subtitle="Your first prompt, from workspace to clipboard."
  submitText="Create Workspace"
  submitIcon={FolderPlus}
  submitTestId="welcome-create-workspace-button"
  showCancelButton={false}
  scrollBody
  class="w-full max-w-[800px]"
  onsubmit={() => { dialog = 'create' }}
>
  <ol class="m-0 list-none px-3" data-testid="welcome-steps">
    {#each welcomeSteps as step, index (step.title)}
      <NumberedStepRow
        number={index + 1}
        icon={step.icon}
        title={step.title}
        badge={step.badge}
        description={step.description}
      >
        {#snippet tip()}
          {#if index === 0}
            To open another prompt collection, click + (New Tab) and choose it from the list.
          {:else if index === 1}
            <span class="welcome-workflow">Investigate a bug</span>
            <span class="welcome-workflow">Implement a feature</span>
            <span class="welcome-workflow">Create mockups</span>
          {:else if index === 2}
            Backlog<ArrowRight size={14} aria-hidden="true" />
            Todo<ArrowRight size={14} aria-hidden="true" />
            In Progress<ArrowRight size={14} aria-hidden="true" />
            <span class="welcome-completed">Completed</span>
          {:else}
            <Check size={16} class="shrink-0 text-[var(--ui-hoverable-icon-glyph)]" aria-hidden="true" />
            <span class="min-w-0 flex-1">When the AI finishes, check off the task to move it to Completed.</span>
          {/if}
        {/snippet}
      </NumberedStepRow>
    {/each}
  </ol>

  {#snippet secondaryActions()}
    <Button
      icon={FolderOpen}
      text="Open Workspace"
      testId="welcome-open-workspace-button"
      onclick={() => { dialog = 'open' }}
    />
  {/snippet}
</Dialog>

<Dialog
  bind:open={() => dialog === 'open', closeWhenFalse}
  icon={FolderOpen}
  title="Open Workspace"
  subtitle="Choose a workspace to open."
  submitText=""
  showSubmitButton={false}
  scrollBody
  class="w-full max-w-[640px]"
>
  {#if sortedCatalog.length > 0}
    <ul class="m-0 grid list-none gap-2 px-0 py-4" data-testid="open-workspace-list">
      {#each sortedCatalog as entry (entry.path)}
        {@const isCurrent = entry.path === workspace?.path}
        <li class="min-w-0">
          <button
            type="button"
            class="workspace-option"
            aria-current={isCurrent ? 'true' : undefined}
            title={entry.path}
            data-testid="open-workspace-option"
            disabled={isWorkspaceLoading}
            onclick={() => selectWorkspace(entry)}
          >
            <span class="workspace-option-icon">
              <Database size={24} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span class="workspace-option-body">
              <span class="workspace-option-name text-base leading-6 font-semibold">{entry.name}</span>
              <span class="workspace-option-stats text-sm leading-5">
                <span class="workspace-option-stat">
                  <FileText size={14} aria-hidden="true" />
                  <strong>{entry.promptCount}</strong>{entry.promptCount === 1 ? 'Prompt' : 'Prompts'}
                </span>
                <span class="workspace-option-stat">
                  <Folders size={14} aria-hidden="true" />
                  <strong>{entry.promptCollectionCount}</strong>{entry.promptCollectionCount === 1
                    ? 'Collection'
                    : 'Collections'}
                </span>
                <span class="workspace-option-stat">
                  <FolderKanban size={14} aria-hidden="true" />
                  <strong>{entry.projectCount}</strong>{entry.projectCount === 1 ? 'Project' : 'Projects'}
                </span>
              </span>
            </span>
            <span class="workspace-option-meta text-sm leading-5">
              {#if isCurrent}
                <!-- The open workspace shows the open indicator in place of its last opened time, at the meta
                     column's text size. -->
                <OpenIndicator class="h-6 text-sm leading-5" title="Currently open" />
              {:else}
                <span class="workspace-option-meta-item h-6">
                  <Clock size={14} aria-hidden="true" />{entry.lastOpened}
                </span>
              {/if}
              <span class="workspace-option-meta-item h-5">
                <HardDrive size={14} aria-hidden="true" />{entry.fileSize}
              </span>
            </span>
            <ChevronRight class="workspace-option-chevron" size={18} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="flex flex-col items-center gap-1 px-4 py-10 text-center" data-testid="open-workspace-empty">
      <FolderOpen class="mb-2 text-[var(--ui-muted-icon-glyph)]" size={32} strokeWidth={1.5} aria-hidden="true" />
      <Title title="No workspaces yet" variant="row" />
      <Subtitle text="Create a workspace to see it here." />
    </div>
  {/if}

  {#snippet secondaryActions()}
    <!-- Dialog renders secondary actions after Cancel, so the count orders itself first and pushes Cancel right. -->
    <span class="order-first mr-auto self-center text-sm leading-5 text-[var(--ui-muted-text)]">
      {catalog.length} {catalog.length === 1 ? 'workspace' : 'workspaces'}
    </span>
  {/snippet}
</Dialog>

<Dialog
  bind:open={() => dialog === 'create', closeWhenFalse}
  icon={FolderPlus}
  title="Create Workspace"
  subtitle="Choose a name for your new workspace."
  submitText={isWorkspaceLoading ? 'Creating...' : 'Create Workspace'}
  {submitDisabled}
  submitTestId="create-workspace-submit-button"
  cancelDisabled={isWorkspaceLoading}
  class="w-full max-w-[620px]"
  onsubmit={createWorkspace}
>
  <!-- Standard stacked dialog fields for workspace creation options. -->
  <div class="grid min-w-0 gap-[17px] overflow-visible px-4 py-4">
    <div data-testid="create-workspace-name-field">
      <TitleSubtitleStack class="mb-[7px]">
        <div class="flex items-center gap-1">
          <Title title="Workspace Name" variant="small" />
          <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
        </div>
        <Subtitle id="mock-create-workspace-name-help" text="Enter a name for the new workspace." />
      </TitleSubtitleStack>
      <FloatingValidationMessage message={displayedWorkspaceNameError} textTestId="create-workspace-name-error">
        <TextInput
          class="w-full"
          bind:value={workspaceName}
          aria-label="Workspace Name"
          aria-describedby="mock-create-workspace-name-help"
          placeholder="Name..."
          data-testid="create-workspace-name-input"
          aria-invalid={displayedWorkspaceNameError ? 'true' : undefined}
          disabled={isWorkspaceLoading}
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
        textTestId="create-workspace-submit-error"
        class="w-full"
      />
    {/if}

    <div data-testid="create-workspace-examples-row">
      <TitleSubtitleStack class="mb-[7px]">
        <Title title="Add Examples" variant="small" />
        <Subtitle text="Include example prompts in the starter collections." />
      </TitleSubtitleStack>
      <ToggleButton
        testId="create-workspace-examples-toggle"
        pressed={includeExamples}
        disabled={isWorkspaceLoading}
        onclick={() => { includeExamples = !includeExamples }}
      />
    </div>
  </div>
</Dialog>

<ErrorDialog
  bind:open={() => dialog === 'error', closeWhenFalse}
  title="Failed to Open Workspace"
  description="The workspace could not be opened."
  {errorText}
/>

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

  /* Open Workspace list: one row per workspace with its counts, last opened time or open indicator, and size. Rows
     take the New Tab collection tiles' surface, border, text, and hover colors. */
  .workspace-option {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-width: 0;
    padding: 14px 12px 14px 16px;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: var(--cthulhu-ui-radius-card);
    background-color: var(--ui-neutral-normal-surface);
    color: var(--ui-hoverable-text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--ui-animation-duration-standard) ease,
      border-color var(--ui-animation-duration-standard) ease,
      color var(--ui-animation-duration-standard) ease;
  }

  .workspace-option:hover,
  .workspace-option:focus-visible {
    border-color: var(--ui-neutral-hover-border);
    background-color: var(--ui-neutral-action-fill);
    color: var(--ui-normal-text);
  }

  .workspace-option:focus-visible {
    outline: 2px solid var(--ui-neutral-focus-border);
    outline-offset: 2px;
  }

  .workspace-option:disabled {
    cursor: default;
    opacity: 0.5;
    pointer-events: none;
  }

  .workspace-option-icon {
    display: flex;
    flex: 0 0 auto;
    color: var(--ui-secondary-icon-glyph);
    transition: color var(--ui-animation-duration-standard) ease;
  }

  .workspace-option:is(:hover, :focus-visible) .workspace-option-icon {
    color: var(--ui-hoverable-icon-glyph);
  }

  .workspace-option-body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  /* The name inherits the row's hoverable text, brightening with it like a tile's name. */
  .workspace-option-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .workspace-option-stats {
    display: flex;
    flex-wrap: wrap;
    column-gap: 16px;
    row-gap: 2px;
    min-width: 0;
    color: var(--ui-secondary-text);
  }

  .workspace-option-stat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .workspace-option-stat strong {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  /* Stat and meta icons and labels take the Home screen count display's colors, which stay put on hover. */
  .workspace-option-stat :global(svg),
  .workspace-option-meta-item :global(svg) {
    flex: 0 0 auto;
    color: var(--ui-secondary-icon-glyph);
  }

  .workspace-option-meta {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    color: var(--ui-secondary-text);
    white-space: nowrap;
  }

  .workspace-option-meta-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .workspace-option :global(.workspace-option-chevron) {
    flex: 0 0 auto;
    margin-left: 2px;
    color: var(--ui-muted-icon-glyph);
    transition:
      color var(--ui-animation-duration-standard) ease,
      transform var(--ui-animation-duration-standard) ease;
  }

  .workspace-option:is(:hover, :focus-visible) :global(.workspace-option-chevron) {
    color: var(--ui-hoverable-icon-glyph);
    transform: translateX(2px);
  }
</style>
