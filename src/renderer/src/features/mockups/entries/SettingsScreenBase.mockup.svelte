<script lang="ts">
  import {
    ArrowLeft, ArrowRight, ChevronRight, ExternalLink, FlaskConical, Folder, FolderOpen,
    Info, RefreshCcw, Settings, ShieldCheck, TextCursorInput, Type
  } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import NumericStepperInput from '@renderer/common/cthulhu-ui/forms/NumericStepperInput.svelte'
  import Card from '@renderer/common/cthulhu-ui/layout/Card.svelte'
  import DisplayRow from '@renderer/common/cthulhu-ui/layout/DisplayRow.svelte'
  import PageHeader from '@renderer/common/cthulhu-ui/layout/PageHeader.svelte'
  import ResizeSash from '@renderer/common/cthulhu-ui/layout/ResizeSash.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import OptionCardFrame from '@renderer/common/cthulhu-ui/selectors/OptionCardFrame.svelte'
  import SimpleSelectorButton, {
    type SimpleSelectorButtonItem
  } from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'

  // System Settings below the window title bar. The toolbar, sidebar, and form use only local
  // sample data and shared UI controls. Leaving the preview discards edits and scroll position.

  /** Numeric settings keep their raw text so invalid drafts stay visible. */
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

  type SectionId = 'editor-layout' | 'about'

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

  // Mix custom and default values so both Reset button states are visible.
  const sampleSettings: MockSettings = {
    ...defaultSettings,
    fontSize: '18',
    minLines: '4',
    newPromptFocus: 'title',
    updateChannel: 'prerelease'
  }
  const appVersionLabel = 'v0.0.48'
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'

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
    {
      id: 'title', label: 'Title', detail: 'Start in the title field',
      icon: TextCursorInput, testId: 'new-prompt-focus-option-title'
    },
    {
      id: 'editor', label: 'Editor', detail: 'Start in the text editor',
      icon: Type, testId: 'new-prompt-focus-option-editor'
    }
  ]
  const updateChannelItems: SimpleSelectorButtonItem[] = [
    {
      id: 'stable', label: 'Stable', detail: 'Only receive stable releases',
      icon: ShieldCheck, testId: 'update-channel-option-stable'
    },
    {
      id: 'prerelease', label: 'Prerelease', detail: 'Also receive early releases before they become stable',
      icon: FlaskConical, testId: 'update-channel-option-prerelease'
    }
  ]

  const focusItem = (value: MockSettings['newPromptFocus']) =>
    newPromptFocusItems.find((item) => item.id === value)!
  const channelItem = (value: MockSettings['updateChannel']) =>
    updateChannelItems.find((item) => item.id === value)!

  // Keep the draft visible in the form while the sidebar shows the last valid settings.
  let settings = $state.raw<MockSettings>(sampleSettings)
  let appliedSettings = $state.raw<MockSettings>(sampleSettings)
  let saveTimer: number | undefined

  /** Rebuild the summaries in screen order when a valid edit is applied. */
  const sections = $derived([
    {
      id: 'editor-layout',
      label: 'Editor & Layout',
      rows: [
        [numericSettings.fontSize.label, `${appliedSettings.fontSize} px`],
        ['New Prompt Focus', focusItem(appliedSettings.newPromptFocus).label],
        [numericSettings.minLines.label, appliedSettings.minLines],
        [numericSettings.maxLines.label, appliedSettings.maxLines],
        [numericSettings.noteReservedLines.label, appliedSettings.noteReservedLines],
        ['Show Line Numbers', appliedSettings.showLineNumbers ? 'On' : 'Off']
      ]
    },
    {
      id: 'about',
      label: 'About',
      rows: [
        ['Report an Issue', 'GitHub'],
        ['Automatic Updates', appliedSettings.automaticUpdates ? 'On' : 'Off'],
        ['Update Channel', channelItem(appliedSettings.updateChannel).label],
        ['Current Version', appVersionLabel]
      ]
    }
  ] as const)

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

  /** On blur or after a pause, show the normalized values unless the draft is invalid. */
  const saveSettings = () => {
    window.clearTimeout(saveTimer)
    if (!Object.values(errors).some(Boolean)) settings = appliedSettings
  }

  /** Show valid edits in the sidebar immediately, keeping leading zeros in the input while typing. */
  const updateSetting = <Key extends keyof MockSettings>(key: Key, value: MockSettings[Key], delayMs = 0) => {
    settings = { ...settings, [key]: value }
    window.clearTimeout(saveTimer)
    if (Object.values(errors).some(Boolean)) return

    const normalized = { ...settings }
    for (const field of numericSettingKeys) normalized[field] = String(Number(settings[field]))
    appliedSettings = normalized
    if (delayMs) saveTimer = window.setTimeout(saveSettings, delayMs)
    else settings = normalized
  }

  // Discard a pending mock save when the preview closes.
  $effect(() => () => window.clearTimeout(saveTimer))

  // Match the reading position used for both section navigation and manual scrolling.
  const READING_MIDLINE_RATIO = 0.35
  let screenElement: HTMLElement
  let screenHeight = $state(0)
  let currentSectionId = $state<SectionId>('editor-layout')
  /** Let the final section scroll up by three quarters of the viewport, rounded to 4px steps. */
  const bottomSpacerHeight = $derived(Math.ceil((screenHeight * 0.75) / 4) * 4)

  const sectionRect = (id: SectionId) =>
    screenElement.querySelector(`#settings-section-${id}`)!.getBoundingClientRect()

  /** Switch cards when the midpoint of the gap crosses the reading line. */
  const updateCurrentSection = () => {
    const readingLine = screenElement.getBoundingClientRect().top + screenElement.clientHeight * READING_MIDLINE_RATIO
    const boundary = (sectionRect('editor-layout').bottom + sectionRect('about').top) / 2
    currentSectionId = readingLine < boundary ? 'editor-layout' : 'about'
  }

  /** Center short sections on the reading line and keep tall headings at least 20px from the top. */
  const openSection = (id: SectionId) => {
    const section = sectionRect(id)
    const height = screenElement.clientHeight
    const preferredInset = Math.max(height * READING_MIDLINE_RATIO - section.height / 2, height * 0.1)
    const inset = Math.max(20, Math.min(preferredInset, (height - section.height) / 2))
    screenElement.scrollTop += section.top - screenElement.getBoundingClientRect().top - inset
  }

  // Refresh the bottom spacer and active section when the preview or sidebar resizes.
  $effect(() => {
    const observer = new ResizeObserver(() => {
      screenHeight = screenElement.clientHeight
      updateCurrentSection()
    })
    observer.observe(screenElement)
    return () => observer.disconnect()
  })

  /** Sidebar width follows the live app's 275px default and 240–400px resize range. */
  let sidebarWidth = $state(275)
  /** Keep the pointer origin until the sash releases capture or the drag is cancelled. */
  let sidebarDrag = $state<{ pointerId: number; startX: number; startWidth: number } | null>(null)

  const startSidebarResize = (event: PointerEvent) => {
    if (event.button !== 0 || sidebarDrag) return
    event.preventDefault()
    const sash = event.currentTarget as HTMLElement
    sash.setPointerCapture(event.pointerId)
    sidebarDrag = { pointerId: event.pointerId, startX: event.clientX, startWidth: sidebarWidth }
  }

  const resizeSidebar = (event: PointerEvent) => {
    if (sidebarDrag?.pointerId !== event.pointerId) return
    const width = sidebarDrag.startWidth + event.clientX - sidebarDrag.startX
    sidebarWidth = Math.min(400, Math.max(240, width))
  }
</script>

<!-- Reset is available only while a setting differs from its default. -->
{#snippet resetButton(key: keyof MockSettings)}
  <Button
    icon={RefreshCcw}
    text="Reset"
    appearance="outline"
    disabled={settings[key] === defaultSettings[key]}
    onclick={() => updateSetting(key, defaultSettings[key])}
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
          value={settings[key]}
          min={setting.min}
          max={setting.max}
          helperText={setting.unit}
          aria-label={setting.label}
          aria-invalid={errors[key] ? 'true' : undefined}
          decreaseLabel={`Decrease ${setting.label.toLowerCase()}`}
          increaseLabel={`Increase ${setting.label.toLowerCase()}`}
          onvaluechange={(value) => updateSetting(key, value, AUTOSAVE_MS)}
          onblur={saveSettings}
        />
      </FloatingValidationMessage>
    {/snippet}
    {#snippet actions()}
      {@render resetButton(key)}
    {/snippet}
  </ControlRow>
{/snippet}

<div class="base-app-body flex h-full min-h-0 flex-col overflow-clip font-sans" data-testid="base-settings-mockup">
  <!-- Settings has no work-tab history, so both navigation buttons stay disabled. -->
  <header class="base-toolbar flex h-9 shrink-0 items-center pl-1 pr-6 select-none" data-testid="app-toolbar">
    <IconButton
      icon={ArrowLeft}
      iconSize={20}
      label="Back"
      title="Back (Alt + Left)"
      size="compact"
      hitWidth={36}
      hitHeight="full"
      borderless
      disabled
    />
    <IconButton
      icon={ArrowRight}
      iconSize={20}
      label="Forward"
      title="Forward (Alt + Right)"
      size="compact"
      hitWidth={36}
      hitHeight="full"
      borderless
      disabled
    />
    <nav aria-label="Breadcrumb" class="ml-9 flex min-w-0 items-center text-sm font-semibold">
      <span class="flex shrink-0 items-center gap-2 text-[var(--ui-hoverable-text)]" data-testid="toolbar-settings">
        <Settings size={16} aria-hidden="true" />
        System Settings
      </span>
    </nav>
  </header>

  <div class="flex min-h-0 min-w-0 flex-1 overflow-x-clip" class:select-none={sidebarDrag}>
    <div class="base-app-sidebar relative shrink-0" style:width={`${sidebarWidth}px`}>
      <aside
        class="flex h-full flex-col text-foreground/80 select-none"
        data-testid="app-sidebar"
        data-sidebar-mode="settings"
      >
        <nav aria-label="Settings sections" class="flex min-h-0 flex-col gap-2 overflow-y-auto px-2 py-2.5">
          {#each sections as section (section.id)}
            {@const current = currentSectionId === section.id}
            <OptionCardFrame
              label={section.label}
              icon={current ? FolderOpen : Folder}
              size="compact"
              selectionVariant="neutral"
              class="shrink-0 cursor-pointer"
              testId={`settings-sidebar-${section.id}`}
              aria-label={section.label}
              aria-describedby={`settings-summary-${section.id}`}
              aria-controls={`settings-section-${section.id}`}
              aria-current={current ? 'location' : undefined}
              onclick={() => openSection(section.id)}
            >
              {#snippet trailing()}
                <ChevronRight size={16} aria-hidden="true" />
              {/snippet}

              <span
                id={`settings-summary-${section.id}`}
                class="grid grid-cols-[minmax(0,1fr)_auto] px-2.5 py-2 text-xs leading-4.5"
              >
                {#each section.rows as [label, value] (label)}
                  <span class="summaryRow relative col-span-full grid grid-cols-subgrid items-center pl-[26px]">
                    <span class="text-[var(--ui-secondary-text)]">{label}</span>
                    <span class="pl-1.5 text-right text-[var(--ui-muted-text)] tabular-nums">{value}</span>
                  </span>
                {/each}
              </span>
            </OptionCardFrame>
          {/each}
        </nav>
      </aside>

      <ResizeSash
        orientation="vertical"
        label="Resize sidebar"
        isDragging={sidebarDrag !== null}
        onpointerdown={startSidebarResize}
        onpointermove={resizeSidebar}
        onlostpointercapture={(event) => {
          if (sidebarDrag?.pointerId === event.pointerId) sidebarDrag = null
        }}
      />
    </div>

    <main
      bind:this={screenElement}
      class="base-main-surface flex min-h-0 min-w-0 flex-1 justify-center overflow-y-auto bg-background px-6 py-6"
      data-testid="settings-screen"
      onscroll={updateCurrentSection}
    >
      <div class="flex w-full max-w-4xl flex-col gap-4 self-start">
        <PageHeader
          icon={Settings}
          title="System Settings"
          subtitle="System-wide settings stored locally on your machine."
          titleTestId="settings-screen-title"
          subtitleTestId="settings-screen-subtitle"
          class="mb-5"
        />

        <Card
          id="settings-section-editor-layout"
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
                  selectedItem={focusItem(settings.newPromptFocus)}
                  showIcon
                  testId="new-prompt-focus-selector"
                  onselect={(item) => updateSetting('newPromptFocus', item.id as MockSettings['newPromptFocus'])}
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
                  onclick={() => updateSetting('showLineNumbers', !settings.showLineNumbers)}
                />
              {/snippet}
              {#snippet actions()}
                {@render resetButton('showLineNumbers')}
              {/snippet}
            </ControlRow>
          </div>
        </Card>

        <Card
          id="settings-section-about"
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
                  onclick={() => updateSetting('automaticUpdates', !settings.automaticUpdates)}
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
                  selectedItem={channelItem(settings.updateChannel)}
                  showIcon
                  testId="update-channel-selector"
                  onselect={(item) => updateSetting('updateChannel', item.id as MockSettings['updateChannel'])}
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
  .base-app-body {
    background: var(--app-chrome-surface);
    color: var(--foreground);
    border-top: 1px solid var(--ui-neutral-hover-border);
  }

  .base-toolbar {
    position: relative;
    z-index: var(--z-chrome);
    border-bottom: 1px solid var(--ui-neutral-muted-border);
  }

  .base-app-sidebar {
    border-right: 1px solid var(--ui-neutral-hover-border);
  }

  /* Join each label halfway down the row, including labels that wrap in a narrow sidebar. */
  .summaryRow::before,
  .summaryRow::after {
    content: '';
    position: absolute;
    left: 9px;
  }

  .summaryRow::before {
    inset-block: 0;
    border-left: 1px solid var(--ui-neutral-emphasis-border);
  }

  .summaryRow:last-child::before {
    bottom: 50%;
  }

  .summaryRow::after {
    top: 50%;
    width: 10px;
    border-top: 1px solid var(--ui-neutral-emphasis-border);
  }

  /* Match the selectors to their Reset buttons. */
  .base-main-surface :global(.base-settings-selector) {
    height: 40px;
  }
</style>
