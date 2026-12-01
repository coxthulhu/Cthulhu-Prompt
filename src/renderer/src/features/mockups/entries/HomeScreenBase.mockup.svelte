<script lang="ts">
  import type { Action } from 'svelte/action'
  import {
    AlertCircle, ArrowRight, BookOpen, Check, ChevronRight, Clock, Database, ExternalLink, FileText,
    FolderKanban, FolderOpen, FolderPlus, Folders, HardDrive, Home, Layers, LayoutGrid, Pencil, Plus, X, Zap,
    type LucideIcon
  } from '@lucide/svelte'

  // Visual baseline of HomeScreen and the dialogs it opens: Welcome (shown by the shell), Open Workspace,
  // Create Workspace, Rename Workspace, and Failed to Open Workspace. Only Svelte, Lucide icons, and palette
  // colors are shared with the application. The shell's workspace loading, the managed workspace catalog, and
  // Explorer are simulated locally; no preload, IPC, domain, or cthulhu-ui imports.

  type MockWorkspace = {
    /** Survives renames, which move the workspace to a new managed file. */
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

  /** Catalog snapshot row taken when the Open Workspace dialog opens. */
  type PickerEntry = MockWorkspace & { isCurrent: boolean }

  type DetailPart = { icon: LucideIcon; text: string; count?: number; testId?: string }

  type DialogKind = 'welcome' | 'open' | 'create' | 'rename' | 'error'

  type ActionButton = {
    text: string
    icon?: LucideIcon
    variant?: 'neutral' | 'accent'
    appearance?: 'filled' | 'outline'
    disabled?: boolean
    testId?: string
    onclick?: () => void
  }

  type IconButtonOptions = {
    icon: LucideIcon
    label: string
    title?: string
    size?: 'default' | 'compact-large-icon'
    baseVariant?: 'normal' | 'muted'
    hoverVariant?: 'neutral' | 'glyph'
    disabled?: boolean
    testId?: string
    onclick?: () => void
  }

  const workspacesDirectory = 'C:\\Users\\Alex\\AppData\\Roaming\\CthulhuPrompt\\Workspaces'
  /** Managed filenames drop all whitespace from the display name. */
  const toFileName = (name: string) => name.replace(/\s+/g, '')
  const toWorkspacePath = (name: string) => `${workspacesDirectory}\\${toFileName(name)}.cthulhuprompt`

  /** Sample open times are relative to when the mockup mounts, so the picker's labels stay current. */
  const mountedAt = new Date()
  const minutesAgo = (minutes: number) => mountedAt.getTime() - minutes * 60_000
  const daysAgoAt = (days: number, hour: number, minute: number) =>
    new Date(mountedAt.getFullYear(), mountedAt.getMonth(), mountedAt.getDate() - days, hour, minute).getTime()

  // Sample catalog: Product Development starts open without tabs, so the New Tab callout shows. Game Jam Prototypes
  // has no My Tasks collection, Personal Scratchpad shows the singular labels, Team Shared Prompts has never been
  // opened here, and Research Archive fails to open. Replace it with [] to preview the empty picker and the
  // no-workspace Home state.
  const sampleCatalog: MockWorkspace[] = [
    {
      id: 'product-development', name: 'Product Development', path: toWorkspacePath('Product Development'),
      promptCount: 47, collectionCount: 6, projectCount: 2, fileSizeBytes: 1_887_437,
      lastOpenedAt: minutesAgo(3), hasWorkTabs: false, hasMyTasks: true
    },
    {
      id: 'client-website-redesign', name: 'Client Website Redesign', path: toWorkspacePath('Client Website Redesign'),
      promptCount: 18, collectionCount: 3, projectCount: 1, fileSizeBytes: 421_888,
      lastOpenedAt: minutesAgo(95), hasWorkTabs: true, hasMyTasks: true
    },
    {
      id: 'game-jam-prototypes', name: 'Game Jam Prototypes', path: toWorkspacePath('Game Jam Prototypes'),
      promptCount: 12, collectionCount: 4, projectCount: 1, fileSizeBytes: 274_432,
      lastOpenedAt: daysAgoAt(1, 16, 40), hasWorkTabs: true, hasMyTasks: false
    },
    {
      id: 'personal-scratchpad', name: 'Personal Scratchpad', path: toWorkspacePath('Personal Scratchpad'),
      promptCount: 1, collectionCount: 3, projectCount: 1, fileSizeBytes: 98_304,
      lastOpenedAt: daysAgoAt(6, 10, 5), hasWorkTabs: true, hasMyTasks: true
    },
    {
      id: 'research-archive', name: 'Research Archive', path: toWorkspacePath('Research Archive'),
      promptCount: 231, collectionCount: 14, projectCount: 4, fileSizeBytes: 6_710_886,
      lastOpenedAt: daysAgoAt(74, 14, 20), hasWorkTabs: true, hasMyTasks: true,
      openError: 'Unsupported workspace database version'
    },
    {
      id: 'team-shared-prompts', name: 'Team Shared Prompts', path: toWorkspacePath('Team Shared Prompts'),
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

  /** Header and frame settings for each dialog. */
  const dialogFrames: Record<
    DialogKind,
    { icon: LucideIcon; title: string; subtitle?: string; widthClass: string; scrollBody?: boolean }
  > = {
    welcome: {
      icon: BookOpen,
      title: 'Welcome to Cthulhu Prompt',
      subtitle: 'Your first prompt, from workspace to clipboard.',
      widthClass: 'max-w-[800px]',
      scrollBody: true
    },
    open: {
      icon: FolderOpen,
      title: 'Open Workspace',
      subtitle: 'Choose a workspace to open.',
      widthClass: 'max-w-[640px]',
      scrollBody: true
    },
    create: {
      icon: FolderPlus,
      title: 'Create Workspace',
      subtitle: 'Choose a name for your new workspace.',
      widthClass: 'max-w-[620px]'
    },
    rename: {
      icon: Pencil,
      title: 'Rename Workspace',
      subtitle: 'Choose a new name for this workspace.',
      widthClass: 'max-w-[620px]'
    },
    error: { icon: AlertCircle, title: 'Failed to Open Workspace', widthClass: 'max-w-[576px]' }
  }

  const welcomeSteps: Array<{ icon: LucideIcon; title: string; badge?: string; description: string }> = [
    {
      icon: Home,
      title: 'Make the workspace yours',
      description:
        'You can rename the default workspace on Home, and rename its project and collections from a New Tab. Use the tabs at the top to switch between open collections.'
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
      title: 'Add a task',
      description:
        'Select the My Tasks tab and add the change you want your AI to make. Include context, requirements, and details. Name your tasks and group them into custom categories.'
    },
    {
      icon: Zap,
      title: 'Pick a template. Copy and go.',
      description:
        'Use the quick template button in the task editor to assign a template, or choose no template, and copy the combined text. Paste into your AI tool and send it off!'
    }
  ]

  // Local sample state keeps the screen and its dialogs independent of the real workspace.
  let catalog = $state.raw<MockWorkspace[]>(sampleCatalog)
  let workspaceId = $state<string | null>(sampleCatalog[0]?.id ?? null)
  /** Simulated shell workspace actions in flight. */
  let workspaceActionCount = $state(0)
  /** Tracks the simulated catalog request before a workspace dialog opens. */
  let isSelectingWorkspace = $state(false)
  let dialog = $state<DialogKind | null>(null)
  let errorText = $state('')
  /** The Open dialog owns its catalog snapshot and reference time until dismissed. */
  let pickerEntries = $state.raw<PickerEntry[]>([])
  let pickerOpenedAt = $state.raw(new Date())
  /** Create and Rename validate against the catalog snapshot taken when they open. */
  let nameDialogCatalog = $state.raw<MockWorkspace[]>([])
  let initialName = $state('')
  let workspaceName = $state('')
  let includeExamples = $state(true)
  let hasInteractedWithName = $state(false)
  let submissionError = $state<string | null>(null)

  const workspace = $derived(catalog.find((entry) => entry.id === workspaceId) ?? null)
  const isWorkspaceLoading = $derived(workspaceActionCount > 0)
  /** Prevents concurrent workspace workflows and duplicate catalog requests. */
  const isWorkspaceActionDisabled = $derived(isWorkspaceLoading || isSelectingWorkspace)
  /** The shell's Welcome action targets My Tasks, else a New Tab, and is hidden without a workspace. */
  const welcomeAction = $derived(workspace ? (workspace.hasMyTasks ? 'Open My Tasks' : 'Open New Tab') : null)
  /** Mirrors the managed naming rules, including case- and space-insensitive duplicates. */
  const workspaceNameError = $derived.by(() => {
    const fileName = toFileName(workspaceName)
    if (!workspaceName.trim()) return 'Workspace name cannot be empty'
    if (workspaceName.length > 100) return 'Workspace name must be 100 characters or less'
    if (illegalNameCharacters.test(workspaceName)) {
      return 'Workspace name contains illegal characters: < > : " / \\ | ? *'
    }
    if (reservedNames.test(fileName)) return 'This is a reserved system name and cannot be used'
    if (workspaceName.startsWith('.') || workspaceName.endsWith('.')) {
      return 'Workspace name cannot start or end with dots'
    }
    if (nameDialogCatalog.some((entry) => toFileName(entry.name).toLowerCase() === fileName.toLowerCase())) {
      return 'A workspace with this name already exists'
    }
    return null
  })
  const displayedWorkspaceNameError = $derived(hasInteractedWithName ? workspaceNameError : null)
  /** A rename needs an actual name change and both actions require a valid name. */
  const submitDisabled = $derived(
    Boolean(workspaceNameError || isWorkspaceLoading || workspaceName.trim() === initialName)
  )
  const submitText = $derived(
    dialog === 'rename'
      ? isWorkspaceLoading ? 'Renaming...' : 'Rename Workspace'
      : isWorkspaceLoading ? 'Creating...' : 'Create Workspace'
  )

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

  const pluralize = (count: number, singular: string) => (count === 1 ? singular : `${singular}s`)

  const getDetailParts = (entry: PickerEntry): DetailPart[] => [
    { icon: FileText, count: entry.promptCount, text: pluralize(entry.promptCount, 'Prompt') },
    { icon: Folders, count: entry.collectionCount, text: pluralize(entry.collectionCount, 'Collection') },
    { icon: FolderKanban, count: entry.projectCount, text: pluralize(entry.projectCount, 'Project') }
  ]

  /** The current workspace shows the Open indicator in place of its last-opened time. */
  const getTrailingDetailParts = (entry: PickerEntry): DetailPart[] => [
    ...(!entry.isCurrent && entry.lastOpenedAt !== null
      ? [{ icon: Clock, text: formatLastOpened(entry.lastOpenedAt, pickerOpenedAt), testId: 'workspace-last-opened' }]
      : []),
    { icon: HardDrive, text: formatFileSize(entry.fileSizeBytes) }
  ]

  /** Details truncate to one line, so their tooltip carries the full text. */
  const formatDetailTitle = (parts: DetailPart[]) =>
    parts.map((part) => (part.count === undefined ? part.text : `${part.count} ${part.text}`)).join(' · ')

  /** Pins the current workspace, then orders the rest by most recent open and name. */
  const comparePickerEntries = (left: PickerEntry, right: PickerEntry) =>
    Number(right.isCurrent) - Number(left.isCurrent) ||
    (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0) ||
    left.name.localeCompare(right.name)

  /** Records a successful open, which the picker uses for its order and last-opened time. */
  const recordWorkspaceOpen = (id: string) => {
    catalog = catalog.map((entry) => (entry.id === id ? { ...entry, lastOpenedAt: Date.now() } : entry))
  }

  const showError = (message: string) => {
    errorText = message
    dialog = 'error'
  }

  /** Refreshes the catalog details needed by the requested dialog, which mounts with a fresh form or snapshot. */
  const showCatalogDialog = async (kind: 'open' | 'create' | 'rename') => {
    isSelectingWorkspace = true
    await wait(120)
    isSelectingWorkspace = false
    if (kind === 'open') {
      pickerOpenedAt = new Date()
      pickerEntries = catalog
        .map((entry) => ({ ...entry, isCurrent: entry.id === workspaceId }))
        .sort(comparePickerEntries)
    } else {
      nameDialogCatalog = kind === 'rename' ? catalog.filter((entry) => entry.id !== workspaceId) : catalog
      initialName = kind === 'rename' ? (workspace?.name ?? '') : ''
      workspaceName = initialName
      includeExamples = true
      hasInteractedWithName = false
      submissionError = null
    }
    dialog = kind
  }

  /** Create and Rename cannot be dismissed while the shell saves and reopens the workspace. */
  const closeDialog = () => {
    if ((dialog === 'create' || dialog === 'rename') && isWorkspaceLoading) return
    dialog = null
  }

  /** The shell closes the current workspace first, and stays closed when loading fails. */
  const selectWorkspace = async (entry: PickerEntry) => {
    dialog = null
    workspaceActionCount += 1
    workspaceId = null
    await wait(700)
    workspaceActionCount -= 1
    if (entry.openError) {
      showError(entry.openError)
      return
    }
    workspaceId = entry.id
    recordWorkspaceOpen(entry.id)
  }

  /** Saves the new or renamed file, then reopens it like the shell; a failure keeps the draft for a retry. */
  const saveWorkspaceName = async () => {
    if (submitDisabled) return
    submissionError = null
    const name = workspaceName.trim()
    const isRename = dialog === 'rename'
    workspaceActionCount += 1
    await wait(600)
    if (simulatedSaveError) {
      workspaceActionCount -= 1
      submissionError = simulatedSaveError
      return
    }
    // New workspaces hold My Tasks, My Routines, and My Templates in one project, with a tab for each collection;
    // the examples add three tasks, a routine, and three templates.
    const saved: MockWorkspace = isRename && workspace
      ? { ...workspace, name, path: toWorkspacePath(name) }
      : {
          id: `created-${Date.now()}`, name, path: toWorkspacePath(name),
          promptCount: includeExamples ? 7 : 0, collectionCount: 3, projectCount: 1,
          fileSizeBytes: includeExamples ? 196_608 : 151_552, lastOpenedAt: null, hasWorkTabs: true, hasMyTasks: true
        }
    catalog = isRename ? catalog.map((entry) => (entry.id === saved.id ? saved : entry)) : [...catalog, saved]
    workspaceId = null
    await wait(300)
    workspaceActionCount -= 1
    workspaceId = saved.id
    recordWorkspaceOpen(saved.id)
    dialog = null
  }

  const showModalLayer: Action<HTMLDialogElement> = (node) => {
    // Side effect: portal the native modal above the mockup host, route Escape and outside presses
    // through each dialog's close rules, and restore the opener's focus on removal.
    const opener = document.activeElement as HTMLElement | null
    /** Window capture consumes Escape wherever focus is, before the native cancel. */
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      closeDialog()
    }
    /** Only the error dialog closes on presses outside its surface. */
    const handlePointerdown = (event: PointerEvent) => {
      if (dialog !== 'error' || event.target !== node) return
      event.preventDefault()
      closeDialog()
    }
    const handleCancel = (event: Event) => {
      event.preventDefault()
      closeDialog()
    }
    window.addEventListener('keydown', handleKeydown, true)
    node.addEventListener('pointerdown', handlePointerdown)
    node.addEventListener('cancel', handleCancel)
    document.body.appendChild(node)
    node.showModal()
    return {
      destroy: () => {
        window.removeEventListener('keydown', handleKeydown, true)
        node.removeEventListener('pointerdown', handlePointerdown)
        node.removeEventListener('cancel', handleCancel)
        node.close()
        node.remove()
        opener?.focus({ preventScroll: true })
      }
    }
  }
</script>

{#snippet actionButton(button: ActionButton)}
  {@const Icon = button.icon}
  <button
    type="button"
    class="button-surface action-button text-sm leading-5"
    data-variant={button.variant ?? 'neutral'}
    data-appearance={button.appearance ?? 'filled'}
    data-testid={button.testId}
    disabled={button.disabled}
    onclick={button.onclick}
  >
    {#if Icon}<Icon size={16} aria-hidden="true" />{/if}
    <span class="button-label">{button.text}</span>
  </button>
{/snippet}

{#snippet iconButton(button: IconButtonOptions)}
  {@const Icon = button.icon}
  <button
    type="button"
    class="button-surface icon-button"
    aria-label={button.label}
    title={button.title}
    data-size={button.size ?? 'default'}
    data-base-variant={button.baseVariant ?? 'normal'}
    data-hover-variant={button.hoverVariant ?? 'neutral'}
    data-testid={button.testId}
    disabled={button.disabled}
    onclick={button.onclick}
  ><Icon size={20} aria-hidden="true" /></button>
{/snippet}

{#snippet countDisplay(CountIcon: LucideIcon, count: number, label: string, testId: string)}
  <span class="count-display text-sm leading-5" data-testid={testId}>
    <CountIcon class="shrink-0" size={18} aria-hidden="true" />
    <strong class="count-display-value text-base leading-6 font-semibold">{count}</strong>
    <span>{label}</span>
  </span>
{/snippet}

{#snippet detailPartContent(part: DetailPart)}
  {@const PartIcon = part.icon}
  <PartIcon class="detail-icon" size={14} aria-hidden="true" />
  {#if part.count !== undefined}<strong class="detail-count">{part.count}</strong>{/if}
  {part.text}
{/snippet}

<section class="home-base font-sans" data-testid="base-home-mockup">
  <main class="flex min-w-0 flex-1 overflow-y-auto px-8 py-12" data-testid="home-screen">
    <section class="m-auto flex w-full max-w-[780px] min-w-0 flex-col gap-[30px]" data-testid="home-layout">
      <header class="flex flex-wrap items-end justify-between gap-5">
        <h1 class="wordmark m-0 text-6xl leading-none font-semibold" data-testid="home-title">
          Cthulhu <span class="wordmark-accent">Prompt</span>
        </h1>
        <div class="flex items-center gap-2">
          {@render actionButton({
            icon: BookOpen,
            text: 'Welcome',
            variant: workspace ? 'neutral' : 'accent',
            appearance: workspace ? 'outline' : 'filled',
            testId: 'show-welcome-button',
            onclick: () => { dialog = 'welcome' }
          })}
          <a
            class="button-surface action-button text-sm leading-5"
            data-variant="neutral"
            data-appearance="outline"
            data-testid="get-started-github-issues-link"
            href={githubIssuesUrl}
            target="_blank"
            rel="noreferrer"
          ><ExternalLink size={16} aria-hidden="true" /><span class="button-label">Github</span></a>
        </div>
      </header>

      <!-- The cards stack closer to each other than to the header. -->
      <div class="flex flex-col gap-3">
        <div class="card-surface overflow-hidden" role="region" aria-label="Workspace" data-testid="home-primary-card">
          <!-- Workspace details, rename pencil, and Explorer action. -->
          <div class="row p-4">
            <span class="icon-cell" data-variant="large">
              <FolderOpen size={32} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <div class="title-stack">
              <div class="row-label-line">
                <div class="title text-2xl leading-8" data-variant="workspace" title={workspace?.name}>
                  {workspace?.name ?? 'No workspace open'}
                </div>
                <!-- Only an open workspace has a name to rename. -->
                {#if workspace}
                  {@render iconButton({
                    icon: Pencil,
                    label: 'Rename workspace',
                    title: 'Rename workspace',
                    size: 'compact-large-icon',
                    baseVariant: 'muted',
                    hoverVariant: 'glyph',
                    testId: 'workspace-title-edit',
                    disabled: isWorkspaceActionDisabled,
                    onclick: () => showCatalogDialog('rename')
                  })}
                {/if}
              </div>
              <span
                class="subtitle min-w-0 truncate text-sm"
                data-wrap="false"
                title={workspace?.path}
                data-testid={workspace ? 'workspace-ready-path' : undefined}
              >{workspace?.path ?? 'Open a workspace or create one to get started.'}</span>
            </div>
            <span class="row-trailing">
              {@render iconButton({
                icon: ExternalLink,
                label: 'Open Workspace Folder',
                title: 'Open Workspace Folder',
                testId: 'home-open-workspace-folder-button',
                disabled: !workspace,
                onclick: () => { /* Windows Explorer is outside this self-contained preview. */ }
              })}
            </span>
          </div>
          <div class="separator"></div>
          <div class="flex flex-wrap items-center justify-between gap-5 p-4">
            <div class="flex flex-wrap items-center gap-[22px]">
              {@render countDisplay(FileText, workspace?.promptCount ?? 0, 'Prompts', 'home-prompt-count-stat')}
              {@render countDisplay(
                Folders,
                workspace?.collectionCount ?? 0,
                'Collections',
                'home-prompt-collection-count-stat'
              )}
            </div>
            <div class="ml-auto flex items-center gap-2">
              {@render actionButton({
                icon: FolderOpen,
                text: 'Open',
                variant: workspace ? 'neutral' : 'accent',
                appearance: workspace ? 'outline' : 'filled',
                testId: 'open-workspace-button',
                disabled: isWorkspaceActionDisabled,
                onclick: () => showCatalogDialog('open')
              })}
              {@render actionButton({
                icon: FolderPlus,
                text: 'Create',
                variant: workspace ? 'neutral' : 'accent',
                appearance: workspace ? 'outline' : 'filled',
                testId: 'create-workspace-button',
                disabled: isWorkspaceActionDisabled,
                onclick: () => showCatalogDialog('create')
              })}
              {@render actionButton({
                icon: X,
                text: 'Close',
                appearance: 'outline',
                testId: 'close-workspace-button',
                disabled: !workspace || isWorkspaceActionDisabled,
                onclick: () => { workspaceId = null }
              })}
            </div>
          </div>
        </div>

        <!-- Points an open workspace without tabs to the tab bar, where its collections open. -->
        {#if workspace && !workspace.hasWorkTabs}
          <div class="card-surface" role="region" aria-label="Get started" data-testid="home-new-tab-card">
            <div class="row p-4">
              <span class="icon-cell"><LayoutGrid size={24} aria-hidden="true" /></span>
              <div class="title-stack">
                <div class="title text-base" data-variant="row">Open a new tab to get started</div>
                <span class="subtitle min-w-0 truncate text-sm" data-wrap="true">
                  Your collections open in tabs at the top of the window.
                </span>
              </div>
              <span class="row-trailing">
                {@render actionButton({
                  icon: Plus,
                  text: 'New Tab',
                  variant: 'accent',
                  testId: 'home-new-tab-button',
                  onclick: () => { /* The New Tab screen is outside this self-contained preview. */ }
                })}
              </span>
            </div>
          </div>
        {/if}
      </div>
    </section>
  </main>
</section>

{#key dialog}
  {#if dialog}
    {@const frame = dialogFrames[dialog]}
    {@const FrameIcon = frame.icon}
    {@const title = frame.title}
    {@const closeDisabled = (dialog === 'create' || dialog === 'rename') && isWorkspaceLoading}
    <!-- svelte-ignore a11y_no_redundant_roles (Matches the explicit role used by the live dialogs.) -->
    <dialog class="popup-layer" role="dialog" aria-label={title} aria-modal="true" use:showModalLayer>
      <div
        class="card-surface dialog-surface flex w-full flex-col pb-4 {frame.subtitle ? 'pt-[18px]' : 'pt-4'} {frame.widthClass}"
        data-variant="overlay"
      >
        <div class="dialog-header" data-has-subtitle={frame.subtitle ? 'true' : 'false'}>
          <div class="row" data-variant="dialog-heading">
            <span class="icon-cell" data-variant="title" data-testid="dialog-header-icon">
              <FrameIcon size={24} aria-hidden="true" />
            </span>
            <div class="title-stack">
              <div class="title text-lg" data-variant="dialog">{title}</div>
              {#if frame.subtitle}
                <span class="subtitle min-w-0 truncate text-sm" data-wrap="true" data-testid="dialog-subtitle">
                  {frame.subtitle}
                </span>
              {/if}
            </div>
            <span class="row-trailing">
              {@render iconButton({ icon: X, label: 'Close', disabled: closeDisabled, onclick: closeDialog })}
            </span>
          </div>
        </div>

        <div class="separator"></div>

        <div class="dialog-body" data-scrollable={frame.scrollBody ?? false}>
          {#if dialog === 'welcome'}
            <!-- Four steps guide the user from the starter workspace to copying a prompt. -->
            <ol class="m-0 list-none px-3" data-testid="welcome-steps">
              {#each welcomeSteps as step, index (step.title)}
                {@const StepIcon = step.icon}
                <li class="step-row text-sm leading-6">
                  <span class="step-number text-xl leading-10 font-semibold">{index + 1}</span>
                  <div class="min-w-0">
                    <div class="step-heading">
                      <StepIcon size={19} aria-hidden="true" />
                      <h2 class="text-base leading-6 font-semibold">{step.title}</h2>
                      {#if step.badge}<span class="step-badge text-sm leading-5">{step.badge}</span>{/if}
                    </div>
                    <p>{step.description}</p>
                    <div class="step-tip text-sm leading-5">
                      {#if index === 0}
                        To open another collection, click + (New Tab) and choose it from the list.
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
                        <Check size={16} class="welcome-check shrink-0" aria-hidden="true" />
                        <span class="min-w-0 flex-1">When the AI finishes, check off the task to move it to Completed.</span>
                      {/if}
                    </div>
                  </div>
                </li>
              {/each}
            </ol>
          {:else if dialog === 'open'}
            {#if pickerEntries.length}
              <ul class="m-0 grid list-none gap-2 px-0 py-4" data-testid="open-workspace-list">
                {#each pickerEntries as entry (entry.id)}
                  {@const detailParts = getDetailParts(entry)}
                  {@const trailingParts = getTrailingDetailParts(entry)}
                  <li class="min-w-0">
                    <!-- Large tile: name over a stat line, then right-aligned open state, history, and size. -->
                    <button
                      type="button"
                      class="workspace-tile"
                      title={entry.path}
                      aria-current={entry.isCurrent ? 'true' : undefined}
                      data-testid="open-workspace-option"
                      onclick={() => selectWorkspace(entry)}
                    >
                      <span class="tile-icon-cell"><Database size={24} aria-hidden="true" /></span>
                      <span class="tile-text-stack">
                        <span class="tile-text text-base leading-6">{entry.name}</span>
                        <span class="tile-detail text-sm leading-5" title={formatDetailTitle(detailParts)}>
                          {#each detailParts as part (part.text)}
                            <span class="tile-detail-text min-w-0 truncate">{@render detailPartContent(part)}</span>
                          {/each}
                        </span>
                      </span>
                      <span class="tile-trailing">
                        <span class="tile-trailing-details">
                          {#if entry.isCurrent}
                            <span class="open-indicator text-sm leading-6" title="Currently open">
                              <span class="open-indicator-dot" aria-hidden="true"></span>
                              Open
                            </span>
                          {/if}
                          {#each trailingParts as part, index (part.text)}
                            <span
                              class="tile-trailing-detail text-sm {index === 0 && !entry.isCurrent ? 'leading-6' : 'leading-5'}"
                              data-testid={part.testId}
                            >{@render detailPartContent(part)}</span>
                          {/each}
                        </span>
                        <span class="tile-chevron"><ChevronRight size={18} aria-hidden="true" /></span>
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <div class="flex flex-col items-center gap-1 px-4 py-10 text-center" data-testid="open-workspace-empty">
                <FolderOpen class="mb-2 text-[var(--ui-muted-icon-glyph)]" size={32} strokeWidth={1.5} aria-hidden="true" />
                <div class="title text-base" data-variant="row">No workspaces yet</div>
                <span class="subtitle min-w-0 truncate text-sm" data-wrap="true">Create a workspace to see it here.</span>
              </div>
            {/if}
          {:else if dialog === 'create' || dialog === 'rename'}
            <!-- Standard stacked dialog fields shared by Create and Rename. -->
            <div class="grid min-w-0 gap-[17px] overflow-visible px-4 py-4">
              <div data-testid={`${dialog}-workspace-name-field`}>
                <div class="title-stack mb-[7px]">
                  <div class="flex items-center gap-1">
                    <div class="title text-sm" data-variant="small">Workspace Name</div>
                    <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
                  </div>
                  <span id="mock-workspace-name-help" class="subtitle min-w-0 truncate text-sm" data-wrap="true">
                    This name is also used for the workspace file.
                  </span>
                </div>
                <div class="relative">
                  <input
                    class="text-input flex h-10 w-full min-w-0 rounded-[6px] border px-3.5 py-1 text-sm font-semibold outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    type="text"
                    bind:value={workspaceName}
                    aria-label="Workspace Name"
                    aria-describedby="mock-workspace-name-help"
                    placeholder="Name..."
                    data-testid={`${dialog}-workspace-name-input`}
                    aria-invalid={displayedWorkspaceNameError ? 'true' : undefined}
                    disabled={isWorkspaceLoading}
                    oninput={() => {
                      hasInteractedWithName = true
                      submissionError = null
                    }}
                    onkeydown={(event) => {
                      if (dialog === 'rename' && event.key === 'Enter' && !event.isComposing) {
                        event.preventDefault()
                        void saveWorkspaceName()
                      }
                    }}
                  />
                  {#if displayedWorkspaceNameError}
                    <!-- Validation floats below the field, outside the surrounding layout flow. -->
                    <div
                      class="message-row absolute top-full left-0 mt-0.5 inline-flex h-11 items-center gap-2 rounded-[6px] px-3 text-sm whitespace-nowrap"
                      data-floating="true"
                      data-testid={`${dialog}-workspace-name-error`}
                    >
                      <AlertCircle size={16} aria-hidden="true" />
                      {displayedWorkspaceNameError}
                    </div>
                  {/if}
                </div>
              </div>

              {#if submissionError}
                <div
                  class="message-row inline-flex h-11 w-full items-center gap-2 rounded-[6px] px-3 text-sm"
                  data-testid={`${dialog}-workspace-submit-error`}
                >
                  <AlertCircle size={16} aria-hidden="true" />
                  {submissionError}
                </div>
              {/if}

              {#if dialog === 'create'}
                <div data-testid="create-workspace-examples-row">
                  <div class="title-stack mb-[7px]">
                    <div class="title text-sm" data-variant="small">Add Examples</div>
                    <span class="subtitle min-w-0 truncate text-sm" data-wrap="true">
                      Include example prompts in the starter collections.
                    </span>
                  </div>
                  <button
                    type="button"
                    class="button-surface toggle-button text-sm leading-5 font-semibold"
                    data-appearance="filled"
                    data-testid="create-workspace-examples-toggle"
                    aria-pressed={includeExamples}
                    disabled={isWorkspaceLoading}
                    onclick={() => { includeExamples = !includeExamples }}
                  >
                    <span class="toggle-track flex h-6 w-10 items-center rounded-full p-1 transition duration-[120ms]">
                      <span class="toggle-thumb h-4 w-4 rounded-full"></span>
                    </span>
                    <span class="w-[64px] text-left">{includeExamples ? 'Enabled' : 'Disabled'}</span>
                  </button>
                </div>
              {/if}
            </div>
          {:else}
            <div class="flex min-w-0 flex-col gap-3 py-4">
              <section class="space-y-2">
                <div class="title text-sm" data-variant="small">Message</div>
                <p class="error-message text-sm">The workspace could not be opened.</p>
              </section>
              <section class="space-y-2">
                <div class="title text-sm" data-variant="small">Details</div>
                <!-- Preserve line breaks so technical errors remain readable. -->
                <pre class="log-details rounded-[6px] p-3 text-sm leading-6">{errorText}</pre>
              </section>
            </div>
          {/if}
        </div>

        <div class="separator"></div>

        <div class="dialog-footer">
          {@render actionButton({
            text: dialog === 'error' ? 'Close' : 'Cancel',
            disabled: closeDisabled,
            onclick: closeDialog
          })}
          {#if dialog === 'welcome' && welcomeAction}
            <!-- The collection or New Tab this opens is outside this self-contained preview. -->
            {@render actionButton({
              icon: ArrowRight,
              text: welcomeAction,
              variant: 'accent',
              testId: 'welcome-open-tab-button',
              onclick: () => { dialog = null }
            })}
          {:else if dialog === 'create' || dialog === 'rename'}
            {@render actionButton({
              text: submitText,
              variant: 'accent',
              testId: `${dialog}-workspace-submit-button`,
              disabled: submitDisabled,
              onclick: saveWorkspaceName
            })}
          {/if}
        </div>
      </div>
    </dialog>
  {/if}
{/key}

<style>
  .home-base {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 100%;
    color: var(--ui-normal-text);
  }

  .wordmark {
    color: var(--ui-normal-text);
    font-family: ui-sans-serif, system-ui, sans-serif;
    letter-spacing: -0.055em;
  }

  .wordmark-accent {
    color: var(--ui-accent-link-text);
  }

  .card-surface {
    width: 100%;
    min-width: 0;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: 8px;
    background: var(--ui-card-normal-surface);
  }

  .card-surface[data-variant='overlay'] {
    border-color: var(--ui-card-normal-border);
    background: var(--ui-card-overlay-surface);
    box-shadow: 0 8px 12px var(--ui-card-normal-shadow);
  }

  /* Icon, title/subtitle stack, and trailing controls shared by cards and dialog headers. */
  .row {
    display: flex;
    align-items: center;
    column-gap: 12px;
    row-gap: 8px;
    width: 100%;
    min-width: 0;
    border-radius: 8px;
    color: var(--ui-normal-text);
    text-align: left;
  }

  .row[data-variant='dialog-heading'] .row-trailing {
    align-self: flex-start;
  }

  /* The rename pencil follows the truncating workspace name on its baseline. */
  .row-label-line {
    display: flex;
    align-items: baseline;
    gap: 11px;
    min-width: 0;
  }

  .row-trailing {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
  }

  .icon-cell {
    display: flex;
    flex: 0 0 34px;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    color: var(--ui-hoverable-icon-glyph);
  }

  .icon-cell:is([data-variant='title'], [data-variant='large']) {
    flex-basis: 40px;
    width: 40px;
    height: 40px;
  }

  .title-stack {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .title {
    font-weight: var(--font-weight-semibold);
  }

  .title:is([data-variant='small'], [data-variant='dialog'], [data-variant='workspace']) {
    color: var(--ui-normal-text);
  }

  .title:is([data-variant='dialog'], [data-variant='row'], [data-variant='workspace']) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title:is([data-variant='row'], [data-variant='workspace']) {
    min-width: 0;
  }

  .title[data-variant='workspace'] {
    letter-spacing: -0.03em;
  }

  .subtitle {
    display: block;
    color: var(--ui-muted-text);
    font-weight: var(--font-weight-normal);
  }

  .subtitle[data-wrap='true'] {
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .separator {
    flex-shrink: 0;
    width: 100%;
    height: 1px;
    border-top: 1px solid var(--ui-neutral-muted-border);
  }

  .count-display {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--ui-secondary-text);
  }

  .count-display :global(svg) {
    color: var(--ui-secondary-icon-glyph);
  }

  .count-display-value {
    color: var(--ui-normal-text);
  }

  /* Ghost surface by default; filled, accent, and outline appearances override the variables. */
  .button-surface {
    --button-fill: var(--ui-ghost-surface);
    --button-border: var(--ui-neutral-normal-border);
    --button-text: var(--ui-hoverable-text);
    --button-hover-fill: var(--ui-neutral-action-fill);
    --button-hover-border: var(--ui-neutral-hover-border);

    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    min-width: 0;
    border: 1px solid var(--button-border);
    border-radius: 6px;
    background-color: var(--button-fill);
    color: var(--button-text);
    cursor: pointer;
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease;
  }

  .button-surface:hover,
  .button-surface:focus-visible {
    border-color: var(--button-hover-border);
    background-color: var(--button-hover-fill);
    color: var(--ui-normal-text);
  }

  .button-surface:focus-visible {
    outline: 2px solid var(--ui-neutral-focus-border);
    outline-offset: 2px;
  }

  .button-surface:disabled {
    cursor: default;
    opacity: 0.5;
    pointer-events: none;
  }

  .button-surface[data-appearance='filled'] {
    --button-fill: var(--ui-neutral-action-fill);
    --button-hover-fill: var(--ui-neutral-action-hover-fill);
    --button-text: var(--ui-normal-text);
  }

  .button-surface[data-appearance='filled'][data-variant='accent'],
  .toggle-button[aria-pressed='true'] {
    --button-fill: var(--ui-accent-action-fill);
    --button-border: var(--ui-accent-muted-border);
    --button-hover-fill: var(--ui-accent-action-hover-fill);
    --button-hover-border: var(--ui-accent-muted-hover-border);
  }

  .button-surface[data-appearance='outline'] {
    --button-hover-fill: var(--ui-neutral-subtle-action-hover-fill);
  }

  .action-button {
    gap: 4px;
    height: 40px;
    max-width: 14rem;
    overflow: hidden;
    padding: 0 14px;
    font-weight: var(--font-weight-semibold);
    text-decoration: none;
    white-space: nowrap;
  }

  .action-button :global(svg) {
    flex: 0 0 auto;
  }

  .button-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .icon-button {
    --button-text: var(--ui-hoverable-icon-glyph);

    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
  }

  .icon-button[data-size='compact-large-icon'] {
    width: 36px;
    height: 28px;
  }

  .icon-button[data-base-variant='muted'] {
    --button-text: var(--ui-muted-icon-glyph);
  }

  /* Glyph-only actions stay borderless and brighten only their glyph. */
  .icon-button[data-hover-variant='glyph'] {
    border: 0;
  }

  .icon-button[data-hover-variant='glyph']:hover,
  .icon-button[data-hover-variant='glyph']:focus-visible {
    background: var(--ui-ghost-surface);
    color: var(--ui-normal-text);
  }

  .toggle-button {
    display: flex;
    flex: 0 1 auto;
    gap: 12px;
    height: 40px;
    padding: 0 14px;
  }

  .toggle-track {
    justify-content: flex-start;
    background: var(--ui-neutral-emphasis-surface);
  }

  .toggle-button[aria-pressed='true'] .toggle-track {
    justify-content: flex-end;
    background: var(--ui-accent-action-fill);
  }

  .toggle-thumb {
    background: var(--ui-normal-text);
    box-shadow: 0 1px 2px var(--ui-shadow-raised);
  }

  .text-input {
    border-color: var(--ui-neutral-normal-border);
    background-color: var(--ui-neutral-field-surface);
    color: var(--ui-normal-text);
    transition:
      color 120ms,
      box-shadow 120ms,
      background-color 120ms,
      border-color 120ms;
  }

  .text-input::placeholder {
    color: var(--ui-muted-text);
  }

  .text-input::selection {
    background-color: var(--ui-neutral-selection-surface);
    color: var(--ui-normal-text);
  }

  .text-input:focus-visible {
    border-color: var(--ui-neutral-focus-border);
    box-shadow: 0 0 0 3px var(--ui-neutral-emphasis-surface);
  }

  .text-input[aria-invalid='true'] {
    border-color: var(--ui-danger-strong-border);
  }

  .text-input[aria-invalid='true']:focus-visible {
    box-shadow: 0 0 0 3px var(--ui-danger-normal-ring);
  }

  /* Danger message rows; the floating variant lifts validation above the dialog content. */
  .message-row {
    background: var(--ui-danger-normal-surface);
    color: var(--ui-normal-text);
  }

  .message-row :global(svg) {
    color: var(--ui-danger-icon-glyph);
  }

  .message-row[data-floating='true'] {
    z-index: 30;
    background: color-mix(in oklch, var(--ui-card-solid-surface) 76%, var(--ui-danger-strong-border));
    box-shadow: 0 8px 18px var(--ui-card-normal-shadow);
  }

  /* Open Workspace rows: a raised, bordered tile whose icon, border, and chevron brighten on hover and focus. */
  .workspace-tile {
    display: grid;
    grid-template-columns: 34px 8px minmax(0, 1fr) auto;
    align-items: center;
    width: 100%;
    min-width: 0;
    padding: 12px;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: 8px;
    background-color: var(--ui-neutral-normal-surface);
    color: var(--ui-hoverable-text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease;
  }

  .workspace-tile:hover,
  .workspace-tile:focus-visible {
    border-color: var(--ui-neutral-hover-border);
    background-color: var(--ui-neutral-action-fill);
    color: var(--ui-normal-text);
  }

  .workspace-tile:focus-visible {
    outline: 2px solid var(--ui-neutral-focus-border);
    outline-offset: 2px;
  }

  .tile-icon-cell {
    display: flex;
    grid-column: 1;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    color: var(--ui-secondary-icon-glyph);
    transition: color 120ms ease;
  }

  .workspace-tile:is(:hover, :focus-visible) .tile-icon-cell {
    color: var(--ui-hoverable-icon-glyph);
  }

  .tile-text-stack {
    display: flex;
    grid-column: 3;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .tile-text {
    display: block;
    min-width: 0;
    overflow: hidden;
    font-weight: var(--font-weight-semibold);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Stat line separated by spacing; its icons and labels keep their colors on hover and truncate rather than wrap. */
  .tile-detail {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
    overflow: hidden;
    color: var(--ui-secondary-text);
  }

  .tile-detail-text {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .workspace-tile :global(.detail-icon) {
    flex: 0 0 auto;
    color: var(--ui-secondary-icon-glyph);
  }

  .detail-count {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .tile-trailing {
    display: flex;
    grid-column: 4;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  /* Right-aligned lines: the first lines up with the name, the rest with the stat line. */
  .tile-trailing-details {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;
    gap: 4px;
    padding-left: 14px;
    color: var(--ui-secondary-text);
    white-space: nowrap;
  }

  .tile-trailing-detail {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .open-indicator {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--ui-secondary-text);
    white-space: nowrap;
  }

  .open-indicator-dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: var(--ui-success-normal-text);
  }

  /* The navigate chevron brightens and nudges toward its destination on hover and focus. */
  .tile-chevron {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    color: var(--ui-muted-icon-glyph);
    transition:
      color 120ms ease,
      transform 120ms ease;
  }

  .workspace-tile:is(:hover, :focus-visible) .tile-chevron {
    color: var(--ui-hoverable-icon-glyph);
    transform: translateX(2px);
  }

  /* Native modal layer: the surface centers in a padded, full-viewport dialog element. */
  .popup-layer {
    -webkit-app-region: no-drag;
    position: fixed;
    inset: 0;
    z-index: 40;
    align-items: center;
    justify-content: center;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    padding: 16px;
    border: 0;
    background: var(--ui-ghost-surface);
    color: var(--ui-normal-text);
  }

  .popup-layer[open] {
    display: flex;
  }

  .popup-layer::backdrop {
    background: var(--ui-card-normal-shadow);
  }

  .dialog-surface {
    max-height: calc(100vh - 32px);
    overflow: visible;
  }

  .dialog-header {
    min-width: 0;
    padding: 0 20px 12px;
  }

  .dialog-header[data-has-subtitle='true'] {
    padding-bottom: 16px;
  }

  .dialog-body {
    min-width: 0;
    padding-inline: 16px;
  }

  .dialog-body[data-scrollable='true'] {
    min-height: 0;
    overflow-y: auto;
  }

  .dialog-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
    padding: 16px 16px 0;
  }

  .step-row {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    gap: 18px;
    padding: 20px 0;
    color: var(--ui-hoverable-text);
  }

  .step-row:not(:first-child) {
    border-top: 1px solid var(--ui-neutral-muted-border);
  }

  .step-number {
    width: 42px;
    height: 42px;
    border: 1px solid var(--ui-accent-muted-border);
    border-radius: 50%;
    background: var(--ui-accent-action-fill);
    color: var(--ui-normal-text);
    text-align: center;
  }

  .step-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 9px;
    margin-bottom: 6px;
    color: var(--ui-normal-text);
  }

  .step-heading :global(svg) {
    flex-shrink: 0;
    color: var(--ui-hoverable-icon-glyph);
  }

  .step-badge {
    padding: 0 8px;
    border: 1px solid var(--ui-neutral-muted-border);
    border-radius: 4px;
    color: var(--ui-muted-text);
  }

  .step-tip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    color: var(--ui-muted-text);
  }

  .step-tip :global(.welcome-check) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .welcome-workflow {
    padding: 2px 9px;
    border-radius: 4px;
    background: var(--ui-neutral-field-surface);
  }

  .welcome-completed {
    color: var(--ui-normal-text);
  }

  .error-message {
    padding-left: 8px;
    color: var(--ui-normal-text);
  }

  .log-details {
    overflow-x: auto;
    background-color: var(--ui-neutral-field-surface);
    color: var(--ui-normal-text);
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    white-space: pre-wrap;
  }
</style>
