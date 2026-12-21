<script lang="ts">
  import {
    AppWindow, ArrowRight, ArrowUpToLine, ChevronsDownUp, ChevronsUpDown, CircleCheck, ExternalLink,
    FlaskConical, Folder, FolderOpen, Info, Plug, RefreshCcw, Settings, ShieldCheck, Terminal, TextCursorInput, Type
  } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import DropdownPopupSimple from '@renderer/common/cthulhu-ui/dropdowns/DropdownPopupSimple.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import NumericStepperInput from '@renderer/common/cthulhu-ui/forms/NumericStepperInput.svelte'
  import Card from '@renderer/common/cthulhu-ui/layout/Card.svelte'
  import DisplayRow from '@renderer/common/cthulhu-ui/layout/DisplayRow.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import IndentGuideGutter from '@renderer/common/cthulhu-ui/layout/IndentGuideGutter.svelte'
  import PageHeader from '@renderer/common/cthulhu-ui/layout/PageHeader.svelte'
  import ResizeSash from '@renderer/common/cthulhu-ui/layout/ResizeSash.svelte'
  import RotatingChevron from '@renderer/common/cthulhu-ui/layout/RotatingChevron.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import SimpleSelectorButton, {
    type SimpleSelectorButtonItem
  } from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'

  // Visual baseline of the System Settings Screen beside its Settings Sidebar, without the title bar. Controls, rows,
  // and cards are composed from the shared cthulhu-ui components, as the live ones are. Feature components outside
  // cthulhu-ui are recreated locally: the sidebar header and button bar, the settings tree rows, and the bottom spacer.
  // The setting limits, validation messages, autosave, and tree scrolling are simulated with sample data. No preload,
  // IPC, shell, domain, or feature imports; changes are discarded when the mockup unmounts.

  /** Editable settings form; numeric settings keep their raw text so invalid drafts stay visible. */
  type MockSettings = {
    fontSize: string
    minLines: string
    maxLines: string
    noteReservedLines: string
    showLineNumbers: boolean
    newPromptFocus: 'title' | 'editor'
    automaticUpdates: boolean
    updateChannel: 'stable' | 'prerelease'
  }

  type NumericSettingKey = 'fontSize' | 'minLines' | 'maxLines' | 'noteReservedLines'

  type NumericSetting = {
    /** Prefix of the row, input, and error test IDs. */
    id: string
    label: string
    detail: string
    unit: string
    min: number
    max: number
    emptyError: string
  }

  /** One settings tree entry and the test ID of the screen element it reveals. */
  type SettingsTreeRow = { id: string; label: string; targetTestId: string }
  type SettingsTreeSection = SettingsTreeRow & { rows: SettingsTreeRow[] }

  const defaultSettings: MockSettings = {
    fontSize: '16',
    minLines: '2',
    maxLines: '35',
    noteReservedLines: '10',
    showLineNumbers: true,
    newPromptFocus: 'editor',
    automaticUpdates: true,
    updateChannel: 'stable'
  }

  // Sample user: a few changed settings enable their Reset buttons, while the rest stay at their defaults. Use
  // { ...defaultSettings } to preview a fresh install, or maxLines: '12' to preview both shared line limit errors.
  const sampleSettings: MockSettings = {
    ...defaultSettings,
    fontSize: '18',
    minLines: '4',
    newPromptFocus: 'title',
    updateChannel: 'prerelease'
  }
  const appVersionLabel = 'v0.0.46'
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'

  type CodexInstallation = SimpleSelectorButtonItem & { path: string }
  // Use an empty list to preview Browse… when no installations are detected.
  const codexInstallations: CodexInstallation[] = [
    {
      id: 'codex-cli', label: 'Codex CLI', icon: Terminal,
      detailParts: ['Detected', 'v0.77.0'],
      path: String.raw`C:\Users\Alex\AppData\Roaming\npm\codex.cmd`
    },
    {
      id: 'chatgpt-app', label: 'ChatGPT App', icon: AppWindow,
      detailParts: ['Detected', 'v1.2026.351'],
      path: String.raw`C:\Program Files\WindowsApps\OpenAI.ChatGPT-Desktop_1.2026.351.0_x64__2p2nqsd0c76g0\app\ChatGPT.exe`
    }
  ]
  const browseCodexItem: SimpleSelectorButtonItem = {
    id: 'browse', label: 'Browse…', icon: FolderOpen,
    detail: codexInstallations.length ? 'Locate another Codex installation' : 'Locate a Codex installation'
  }
  const codexInstallationItems = [...codexInstallations, browseCodexItem]

  // The selected installation supplies both the selector label and the displayed path.
  let codexInstallation = $state.raw<CodexInstallation | undefined>(codexInstallations[0])
  const selectCodexInstallation = (item: SimpleSelectorButtonItem) => {
    if (item.id === browseCodexItem.id) {
      // Simulate a successful Windows file picker choice within the mockup.
      codexInstallation = {
        id: 'custom', label: 'Custom', icon: FolderOpen, path: String.raw`C:\Tools\Codex\codex.exe`
      }
      return
    }
    codexInstallation = codexInstallations.find((installation) => installation.id === item.id)
  }

  // Enough sample pills to wrap even at the widest card size.
  const codexModels = [
    'GPT-5.4', 'GPT-5.4 mini', 'GPT-5.3-Codex', 'GPT-5.2-Codex', 'GPT-5.2',
    'GPT-5.1-Codex-Max', 'GPT-5.1-Codex', 'GPT-5.1-Codex-Mini', 'GPT-5.1', 'GPT-5-Codex'
  ]

  const numericSettings: Record<NumericSettingKey, NumericSetting> = {
    fontSize: {
      id: 'font-size', label: 'Font Size', detail: 'Sets the base font size used inside the prompt editor.',
      unit: 'px', min: 10, max: 32, emptyError: 'Enter a font size.'
    },
    minLines: {
      id: 'min-lines', label: 'Minimum Line Count', detail: 'Sets the minimum number of visible lines in prompt editors.',
      unit: 'lines', min: 2, max: 10, emptyError: 'Enter a minimum line count.'
    },
    maxLines: {
      id: 'max-lines', label: 'Maximum Line Count', detail: 'Sets the maximum visible lines for the editor and its note.',
      unit: 'lines', min: 10, max: 40, emptyError: 'Enter a maximum line count.'
    },
    noteReservedLines: {
      id: 'note-reserved-lines', label: 'Attached Note Reserved Lines',
      detail: 'Lines kept for the attached note, plus any the editor leaves unused.',
      unit: 'lines', min: 1, max: 20, emptyError: 'Enter a note reserved line count.'
    }
  }
  const numericSettingKeys = Object.keys(numericSettings) as NumericSettingKey[]
  /** Lines the editor maximum must keep beyond the attached note's reserved lines. */
  const NOTE_LINE_RESERVE = 5
  /** Delay before an edit saves, unless its input loses focus first. */
  const AUTOSAVE_MS = 500

  const newPromptFocusItems: SimpleSelectorButtonItem[] = [
    { id: 'title', label: 'Title', detail: 'Start in the title field', icon: TextCursorInput },
    { id: 'editor', label: 'Editor', detail: 'Start in the text editor', icon: Type }
  ]
  const updateChannelItems: SimpleSelectorButtonItem[] = [
    { id: 'stable', label: 'Stable', detail: 'Only receive stable releases', icon: ShieldCheck },
    {
      id: 'prerelease', label: 'Prerelease', detail: 'Also receive early releases before they become stable',
      icon: FlaskConical
    }
  ]

  /** Sidebar tree sections and rows, in screen order. */
  const settingsTreeSections: SettingsTreeSection[] = [
    {
      id: 'llm-providers', label: 'LLM Providers', targetTestId: 'settings-section-llm-providers',
      rows: [
        { id: 'codex', label: 'Codex', targetTestId: 'llm-providers-codex-row' },
        { id: 'codex-installation', label: 'Installation', targetTestId: 'codex-installation-row' },
        { id: 'codex-models', label: 'Available Models', targetTestId: 'codex-models-row' }
      ]
    },
    {
      id: 'editor-layout', label: 'Editor & Layout', targetTestId: 'settings-section-editor-layout',
      rows: [
        { id: 'font-size', label: 'Font Size', targetTestId: 'editor-layout-font-size-row' },
        { id: 'new-prompt-focus', label: 'New Prompt Focus', targetTestId: 'editor-layout-new-prompt-focus-row' },
        { id: 'min-lines', label: 'Minimum Line Count', targetTestId: 'editor-layout-min-lines-row' },
        { id: 'max-lines', label: 'Maximum Line Count', targetTestId: 'editor-layout-max-lines-row' },
        { id: 'note-reserved-lines', label: 'Attached Note Reserved Lines', targetTestId: 'editor-layout-note-reserved-lines-row' },
        { id: 'line-numbers', label: 'Show Line Numbers', targetTestId: 'editor-layout-line-numbers-row' }
      ]
    },
    {
      id: 'about', label: 'About', targetTestId: 'settings-section-about',
      rows: [
        { id: 'report-issue', label: 'Report an Issue', targetTestId: 'about-issue-display-row' },
        { id: 'automatic-updates', label: 'Automatic Updates', targetTestId: 'about-automatic-updates-row' },
        { id: 'update-channel', label: 'Update Channel', targetTestId: 'about-update-channel-row' },
        { id: 'current-version', label: 'Current Version', targetTestId: 'about-version-display-row' }
      ]
    }
  ]

  // ---- Settings form ----
  let settings = $state<MockSettings>({ ...sampleSettings })
  let saveTimer: number | undefined

  /** Each numeric setting has its own range, and the editor maximum shares a line budget with the attached note. */
  const errors = $derived.by(() => {
    const getRangeError = (key: NumericSettingKey): string | null => {
      const { min, max, emptyError } = numericSettings[key]
      if (!settings[key]) return emptyError
      const value = Number(settings[key])
      return value < min || value > max ? `Use a value between ${min} and ${max}.` : null
    }
    const result: Record<NumericSettingKey, string | null> = {
      fontSize: getRangeError('fontSize'),
      minLines: getRangeError('minLines'),
      maxLines: getRangeError('maxLines'),
      noteReservedLines: getRangeError('noteReservedLines')
    }
    if (!result.maxLines && !result.noteReservedLines &&
      Number(settings.maxLines) < Number(settings.noteReservedLines) + NOTE_LINE_RESERVE) {
      result.maxLines = 'Use at least 5 more lines than the attached note reserved lines.'
      result.noteReservedLines = 'Use at least 5 fewer lines than the shared editor maximum.'
    }
    return result
  })

  /** Saving a fully valid form rewrites its numbers without leading zeros; an invalid form keeps its drafts. */
  const saveSettings = () => {
    window.clearTimeout(saveTimer)
    if (Object.values(errors).some(Boolean)) return
    for (const key of numericSettingKeys) settings[key] = String(Number(settings[key]))
  }

  const scheduleSave = () => {
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(saveSettings, AUTOSAVE_MS)
  }

  const resetSetting = (key: keyof MockSettings) => {
    Object.assign(settings, { [key]: defaultSettings[key] })
  }

  // Side effect cleanup: a discarded mockup must not finish a pending save.
  $effect(() => () => window.clearTimeout(saveTimer))

  // ---- Settings screen scrolling ----
  /** Top offset that a section opened from the tree scrolls to. */
  const SECTION_TOP_OFFSET_PX = 80
  /** Top padding for rows too tall to center. */
  const TALL_ROW_TOP_PADDING_PX = 100

  let screenElement = $state<HTMLElement | null>(null)
  let screenHeight = $state(0)
  /** Spacer that lets the last settings scroll up the screen: three quarters of its height, in 4px steps. */
  const bottomSpacerHeight = $derived(Math.ceil((screenHeight * 0.75) / 4) * 4)
  /** Highlighted tree entry, set by a tree click and cleared when the user scrolls. */
  let selectedRowId = $state<string | null>(null)
  /** Offset most recently applied by the tree, so its scroll event does not count as a user scroll. */
  let programmaticScrollTop: number | null = null

  const applyScrollTop = (scrollTop: number) => {
    const maxScrollTop = screenElement!.scrollHeight - screenElement!.clientHeight
    const nextScrollTop = Math.round(Math.max(0, Math.min(scrollTop, maxScrollTop)))
    if (Math.abs(screenElement!.scrollTop - nextScrollTop) < 1) return
    programmaticScrollTop = nextScrollTop
    screenElement!.scrollTop = nextScrollTop
  }

  const handleScroll = () => {
    if (programmaticScrollTop === null || Math.abs(screenElement!.scrollTop - programmaticScrollTop) >= 1) {
      selectedRowId = null
    }
    programmaticScrollTop = null
  }

  const goToTop = () => {
    selectedRowId = null
    applyScrollTop(0)
  }

  /** Highlights a tree entry, then places a section near the top of the screen or centers a setting in it. */
  const openTreeRow = (row: SettingsTreeRow, isSection: boolean) => {
    selectedRowId = row.id
    const targetRect = screenElement!.querySelector(`[data-testid="${row.targetTestId}"]`)!.getBoundingClientRect()
    const targetTop = targetRect.top - screenElement!.getBoundingClientRect().top + screenElement!.scrollTop
    const viewportHeight = screenElement!.clientHeight
    if (isSection) applyScrollTop(targetTop - SECTION_TOP_OFFSET_PX)
    else if (targetRect.height + TALL_ROW_TOP_PADDING_PX > viewportHeight) applyScrollTop(targetTop - TALL_ROW_TOP_PADDING_PX)
    else applyScrollTop(targetTop + targetRect.height / 2 - viewportHeight / 2)
  }

  // ---- Settings Sidebar ----
  let collapsedSectionIds = $state<string[]>([])
  const areAllSectionsCollapsed = $derived(collapsedSectionIds.length === settingsTreeSections.length)
  /** Expands every section once all are collapsed, and collapses them otherwise. */
  const sectionExpansionLabel = $derived(areAllSectionsCollapsed ? 'Expand All Sections' : 'Collapse All Sections')

  const toggleSection = (sectionId: string) => {
    collapsedSectionIds = collapsedSectionIds.includes(sectionId)
      ? collapsedSectionIds.filter((id) => id !== sectionId)
      : [...collapsedSectionIds, sectionId]
  }

  /** Drops focus after a mouse click, so only keyboard focus keeps a tree row's focus styles. */
  const blurAfterMouseClick = (event: MouseEvent) => {
    if (event.detail !== 0) (event.currentTarget as HTMLElement).blur()
  }

  /** Sidebar width follows the live app's 275px default and 240–400px resize range. */
  let sidebarWidth = $state(275)
  let isResizingSidebar = $state(false)

  // Side effect: capture the sash pointer and clamp the sidebar width until release.
  const startSidebarResize = (event: PointerEvent) => {
    if (event.button !== 0) return
    const sash = event.currentTarget as HTMLElement
    const startX = event.clientX
    const startWidth = sidebarWidth
    const resize = (moveEvent: PointerEvent) => {
      sidebarWidth = Math.min(400, Math.max(240, startWidth + moveEvent.clientX - startX))
    }
    const stop = () => {
      isResizingSidebar = false
      sash.removeEventListener('pointermove', resize)
      sash.removeEventListener('pointerup', stop)
      sash.removeEventListener('pointercancel', stop)
    }
    event.preventDefault()
    sash.setPointerCapture(event.pointerId)
    isResizingSidebar = true
    sash.addEventListener('pointermove', resize)
    sash.addEventListener('pointerup', stop)
    sash.addEventListener('pointercancel', stop)
  }
</script>

<!-- Reset is available only while a setting differs from its default. -->
{#snippet resetButton(key: keyof MockSettings)}
  <Button
    icon={RefreshCcw}
    text="Reset"
    appearance="outline"
    disabled={settings[key] === defaultSettings[key]}
    onclick={() => resetSetting(key)}
  />
{/snippet}

<!-- Numeric setting with its stepper, floating validation message, and Reset button. -->
{#snippet numericSettingRow(key: NumericSettingKey)}
  {@const setting = numericSettings[key]}
  <ControlRow testId={`editor-layout-${setting.id}-row`} label={setting.label} detail={setting.detail}>
    {#snippet control()}
      <FloatingValidationMessage message={errors[key]} textTestId={`${setting.id}-error`}>
        <NumericStepperInput
          data-testid={`${setting.id}-input`}
          bind:value={settings[key]}
          min={setting.min}
          max={setting.max}
          helperText={setting.unit}
          aria-label={setting.label}
          aria-invalid={errors[key] ? 'true' : undefined}
          decreaseLabel={`Decrease ${setting.label.toLowerCase()}`}
          increaseLabel={`Increase ${setting.label.toLowerCase()}`}
          onvaluechange={scheduleSave}
          onblur={saveSettings}
        />
      </FloatingValidationMessage>
    {/snippet}
    {#snippet actions()}
      {@render resetButton(key)}
    {/snippet}
  </ControlRow>
{/snippet}

<!-- Folder-like tree section: a click toggles its rows, and its context menu opens it on the screen. -->
{#snippet treeSectionRow(section: SettingsTreeSection, isExpanded: boolean)}
  <div class="base-tree-item">
    <DropdownPopupSimple
      label={`Category options for ${section.label}`}
      items={[{ id: 'open', label: 'Open Section', icon: ArrowRight }]}
      onselect={() => openTreeRow(section, true)}
    >
      {#snippet trigger(dropdown)}
        <div
          use:dropdown.triggerAction
          role="group"
          class="base-tree-row base-tree-section-row"
          data-row-state={selectedRowId === section.id ? 'active' : 'idle'}
          oncontextmenu={(event) => {
            event.preventDefault()
            if (event.button === 2) dropdown.openAt(event)
          }}
        >
          <button
            type="button"
            class="base-tree-toggle-button"
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} category ${section.label}`}
            aria-expanded={isExpanded}
            onclick={(event) => {
              toggleSection(section.id)
              blurAfterMouseClick(event)
            }}
          >
            <RotatingChevron expanded={isExpanded} size={24} iconSize={20} class="base-tree-chevron" />
            <IconCell icon={Folder} iconClass="base-tree-section-icon" variant="small" />
            <span class="min-w-0 truncate text-sm leading-5">{section.label}</span>
          </button>
        </div>
      {/snippet}
    </DropdownPopupSimple>
  </div>
{/snippet}

<!-- Tree setting beneath its section's indent guide. -->
{#snippet treeSettingRow(row: SettingsTreeRow, isLastRow: boolean)}
  <div class="base-tree-item">
    <button
      type="button"
      class="base-tree-row base-tree-setting-button"
      data-row-state={selectedRowId === row.id ? 'active' : 'idle'}
      data-testid={`settings-tree-row-${row.id}`}
      aria-current={selectedRowId === row.id ? 'true' : undefined}
      onclick={(event) => {
        openTreeRow(row, false)
        blurAfterMouseClick(event)
      }}
    >
      <IndentGuideGutter
        class="base-tree-gutter"
        lineCount={1}
        firstLineOffsetPx={8}
        lineStepPx={12}
        lineWidthPx={1}
        lineTopInsetPx={-1}
        lineBottomInsetPx={isLastRow ? 0 : -1}
      />
      <span class="min-w-0 truncate text-sm">{row.label}</span>
    </button>
  </div>
{/snippet}

<div class="base-app-body font-sans" data-testid="base-settings-mockup">
  <!-- Settings Sidebar: the title, the button bar, and the settings tree. -->
  <aside class="base-app-sidebar" style:flex-basis={`${sidebarWidth}px`} data-testid="app-sidebar">
    <header class="base-sidebar-header text-sm leading-4.5">
      <Settings size={16} class="base-sidebar-title-icon" aria-hidden="true" />
      <h2 class="min-w-0 truncate">System Settings</h2>
    </header>
    <Separator />

    <div class="base-sidebar-button-bar">
      <IconButton icon={ArrowUpToLine} label="Go to Top" title="Go to Top" borderless baseVariant="dim" onclick={goToTop} />
      <IconButton
        icon={areAllSectionsCollapsed ? ChevronsUpDown : ChevronsDownUp}
        label={sectionExpansionLabel}
        title={sectionExpansionLabel}
        borderless
        baseVariant="dim"
        onclick={() => {
          collapsedSectionIds = areAllSectionsCollapsed ? [] : settingsTreeSections.map((section) => section.id)
        }}
      />
    </div>
    <Separator />

    <div class="base-settings-tree min-h-0 flex-1 overflow-y-auto pb-4" data-testid="settings-tree">
      {#each settingsTreeSections as section (section.id)}
        {@const isExpanded = !collapsedSectionIds.includes(section.id)}
        {@render treeSectionRow(section, isExpanded)}
        {#if isExpanded}
          {#each section.rows as row, rowIndex (row.id)}
            {@render treeSettingRow(row, rowIndex === section.rows.length - 1)}
          {/each}
        {/if}
      {/each}
    </div>

    <ResizeSash
      orientation="vertical"
      label="Resize sidebar"
      isDragging={isResizingSidebar}
      onpointerdown={startSidebarResize}
    />
  </aside>

  <!-- System Settings Screen: the page header, then one card per settings section. -->
  <div class="base-main-surface">
    <main
      bind:this={screenElement}
      bind:clientHeight={screenHeight}
      class="flex min-w-0 flex-1 justify-center overflow-y-auto px-6 py-6"
      data-testid="settings-screen"
      onscroll={handleScroll}
    >
      <div class="flex w-full max-w-4xl flex-col gap-4 self-start">
        <PageHeader
          icon={Settings}
          title="System Settings"
          subtitle="System-wide settings stored locally on your machine."
          class="mb-5"
        />

        <Card
          data-testid="settings-section-llm-providers"
          label="LLM Providers"
          icon={Plug}
          subtitle="Choose which providers can name prompts and templates."
        >
          <DisplayRow
            testId="llm-providers-codex-row"
            label="Codex"
            detail="The built-in Codex App Server connects to the ChatGPT app or Codex CLI."
            wrapDetail
          >
            {#snippet trailing()}
              <ToggleButton pressed />
            {/snippet}
          </DisplayRow>
          <Separator />
          <Row
            testId="codex-installation-row"
            label="Installation"
            detail={codexInstallation?.path ?? 'No Codex installation detected.'}
            wrapDetail
            class="p-4"
          >
            {#snippet labelAction()}
              {#if codexInstallation}
                <StatusIndicator text="Detected" icon={CircleCheck} tone="success" size="large" />
              {/if}
            {/snippet}
            {#snippet trailing()}
              <SimpleSelectorButton
                class="base-settings-selector"
                label="Codex installation"
                items={codexInstallationItems}
                selectedItem={codexInstallation ?? browseCodexItem}
                showIcon
                onselect={selectCodexInstallation}
              />
            {/snippet}
          </Row>
          <Separator />
          <Row testId="codex-models-row" label="Available Models" class="p-4">
            {#snippet labelAction()}
              <IconButton
                icon={RefreshCcw}
                label="Refresh models"
                title="Refresh models"
                size="compact"
                disabled={!codexInstallation}
                textBaseline
                borderless
              />
            {/snippet}
            {#snippet detailExtra()}
              {#if codexInstallation}
                <span class="flex flex-wrap gap-2 pt-2">
                  {#each codexModels as model (model)}
                    <ValuePill text={model} />
                  {/each}
                </span>
              {:else}
                Choose an installation to see available models.
              {/if}
            {/snippet}
          </Row>
        </Card>

        <Card
          data-testid="settings-section-editor-layout"
          label="Editor & Layout"
          icon={Type}
          subtitle="Configure prompt editor text, sizing, line numbers, and initial focus."
        >
          <div class="flex flex-col">
            {@render numericSettingRow('fontSize')}
            <Separator />
            <ControlRow
              testId="editor-layout-new-prompt-focus-row"
              label="New Prompt Focus"
              detail="Choose which field receives focus when creating a prompt."
            >
              {#snippet control()}
                <SimpleSelectorButton
                  class="base-settings-selector"
                  label="New prompt focus"
                  items={newPromptFocusItems}
                  selectedItem={newPromptFocusItems.find((item) => item.id === settings.newPromptFocus)!}
                  showIcon
                  testId="new-prompt-focus-selector"
                  onselect={(item) => { settings.newPromptFocus = item.id as MockSettings['newPromptFocus'] }}
                />
              {/snippet}
              {#snippet actions()}
                {@render resetButton('newPromptFocus')}
              {/snippet}
            </ControlRow>
            <Separator />
            {@render numericSettingRow('minLines')}
            <Separator />
            {@render numericSettingRow('maxLines')}
            <Separator />
            {@render numericSettingRow('noteReservedLines')}
            <Separator />
            <ControlRow
              testId="editor-layout-line-numbers-row"
              label="Show Line Numbers"
              detail="Display line numbers beside prompt text for easier review."
            >
              {#snippet control()}
                <ToggleButton
                  testId="show-line-numbers-toggle"
                  pressed={settings.showLineNumbers}
                  onclick={() => { settings.showLineNumbers = !settings.showLineNumbers }}
                />
              {/snippet}
              {#snippet actions()}
                {@render resetButton('showLineNumbers')}
              {/snippet}
            </ControlRow>
          </div>
        </Card>

        <Card
          data-testid="settings-section-about"
          label="About"
          icon={Info}
          subtitle="View application information and get support."
        >
          <div class="flex flex-col">
            <DisplayRow
              testId="about-issue-display-row"
              label="Report an Issue"
              detail="Report bugs, request improvements, or check whether a problem is already tracked."
            >
              {#snippet trailing()}
                <LinkButton
                  href={githubIssuesUrl}
                  text="Open Github Issues"
                  icon={ExternalLink}
                  variant="accent"
                  testId="about-github-issues-link"
                  target="_blank"
                  rel="noreferrer"
                />
              {/snippet}
            </DisplayRow>
            <Separator />
            <ControlRow
              testId="about-automatic-updates-row"
              label="Automatic Updates"
              detail="Automatically check for and download updates."
            >
              {#snippet control()}
                <ToggleButton
                  testId="automatic-updates-toggle"
                  pressed={settings.automaticUpdates}
                  onclick={() => { settings.automaticUpdates = !settings.automaticUpdates }}
                />
              {/snippet}
              {#snippet actions()}
                {@render resetButton('automaticUpdates')}
              {/snippet}
            </ControlRow>
            <Separator />
            <ControlRow
              testId="about-update-channel-row"
              label="Update Channel"
              detail="Choose which releases updates are checked against."
            >
              {#snippet control()}
                <SimpleSelectorButton
                  class="base-settings-selector"
                  label="Update channel"
                  items={updateChannelItems}
                  selectedItem={updateChannelItems.find((item) => item.id === settings.updateChannel)!}
                  showIcon
                  testId="update-channel-selector"
                  onselect={(item) => { settings.updateChannel = item.id as MockSettings['updateChannel'] }}
                />
              {/snippet}
              {#snippet actions()}
                {@render resetButton('updateChannel')}
              {/snippet}
            </ControlRow>
            <Separator />
            <DisplayRow
              testId="about-version-display-row"
              label="Current Version"
              detail="The version currently installed on this device."
            >
              {#snippet trailing()}
                <ValuePill text={appVersionLabel} testId="about-version-display-value" />
              {/snippet}
            </DisplayRow>
          </div>
        </Card>

        <div style:height={`${bottomSpacerHeight}px`} aria-hidden="true"></div>
      </div>
    </main>
  </div>
</div>

<style>
  /* ---- App body: chrome-colored sidebar beside the darker screen surface, as in AppShell ---- */

  .base-app-body {
    display: flex;
    height: 100%;
    min-height: 640px;
    background: var(--app-chrome-surface);
    color: var(--foreground);
  }

  .base-app-sidebar {
    --base-sidebar-left-inset: 2px;

    position: relative;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-top: 1px solid var(--ui-neutral-hover-border);
    border-right: 1px solid var(--ui-neutral-hover-border);
    user-select: none;
  }

  /* The border stays outside the scroll container, so tree scroll offsets measure from the visible top. */
  .base-main-surface {
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: clip;
    background: var(--background);
    border-top: 1px solid var(--ui-neutral-hover-border);
  }

  /* Match the selectors to their Reset buttons. */
  .base-main-surface :global(.base-settings-selector) {
    height: 40px;
  }

  /* ---- Sidebar header and button bar ---- */

  .base-sidebar-header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
    min-height: 35px;
    margin-left: var(--base-sidebar-left-inset);
    padding: 0 4px 0 10px;
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .base-sidebar-header :global(.base-sidebar-title-icon) {
    flex: none;
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-sidebar-button-bar {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 40px;
    margin-left: var(--base-sidebar-left-inset);
    padding: 4px 8px;
  }

  /* ---- Settings tree ---- */

  .base-settings-tree {
    margin-left: var(--base-sidebar-left-inset);
  }

  .base-tree-item {
    width: 100%;
    padding-block: 1px;
  }

  /* Section rows and setting buttons share row geometry, colors, and row-state feedback. */
  .base-tree-row {
    width: 100%;
    height: 30px;
    color: var(--ui-hoverable-text);
    transition:
      background-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-fast) ease-out;
  }

  .base-tree-row:is(:hover, [data-row-state='active']) {
    color: var(--ui-normal-text);
  }

  .base-tree-row:hover {
    background-color: var(--ui-neutral-emphasis-surface);
  }

  /* The selected row keeps this brighter fill while hovered. */
  .base-tree-row[data-row-state='active'] {
    background-color: var(--ui-neutral-selection-surface);
  }

  .base-tree-section-row {
    position: relative;
    display: flex;
    align-items: center;
  }

  .base-tree-toggle-button {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: 24px 18px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 0 12px 0 6px;
    text-align: left;
  }

  .base-tree-section-row :global(.base-tree-chevron) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-tree-section-row:is(:hover, [data-row-state='active'], :focus-within) :global(.base-tree-chevron) {
    color: var(--ui-normal-text);
  }

  .base-tree-section-row :global(.base-tree-section-icon) {
    color: var(--ui-secondary-icon-glyph);
    transition: color var(--ui-animation-duration-fast) ease-out;
  }

  .base-tree-section-row:is(:hover, [data-row-state='active']) :global(.base-tree-section-icon) {
    color: var(--ui-hoverable-icon-glyph);
  }

  .base-tree-setting-button {
    display: grid;
    grid-template-columns: 17px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 0 22px 0 0;
    text-align: left;
  }

  /* Rows sit 2px apart inside a clipped tree, so they draw the shared focus outline inside. */
  :is(.base-tree-toggle-button, .base-tree-setting-button):focus-visible {
    outline-offset: -2px;
  }

  /* The guide line shows while the tree is hovered or focused. */
  .base-tree-setting-button :global(.base-tree-gutter) {
    min-height: 30px;
    margin-left: 5px;
  }

  .base-settings-tree :global(.base-tree-gutter [data-indent-guide-line]) {
    opacity: 0;
    transition: opacity var(--ui-animation-duration-standard) ease-out;
  }

  .base-settings-tree:is(:hover, :focus-within) :global(.base-tree-gutter [data-indent-guide-line]) {
    opacity: 1;
  }
</style>
