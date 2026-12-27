<script lang="ts">
  import {
    ArrowLeft, ArrowRight, Bot, Check, ChevronRight, CircleAlert, CircleCheck, CircleX, Download, ExternalLink,
    FlaskConical, Folder, FolderOpen, Info, KeyRound, LogIn, LogOut, Plus, RefreshCcw, RefreshCw,
    Settings, ShieldCheck, SlidersHorizontal, SquareTerminal, TextCursorInput, Trash2, Type, type LucideIcon
  } from '@lucide/svelte'
  import claudeLogo from '@renderer/assets/logos/claude.svg'
  import antigravityLogo from '@renderer/assets/logos/google-antigravity.svg'
  import openaiLogo from '@renderer/assets/logos/openai.svg'
  import BlurredText from '@renderer/common/cthulhu-ui/buttons/BlurredText.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import NumericStepperInput from '@renderer/common/cthulhu-ui/forms/NumericStepperInput.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import Card from '@renderer/common/cthulhu-ui/layout/Card.svelte'
  import CardSurface from '@renderer/common/cthulhu-ui/layout/CardSurface.svelte'
  import DisplayRow from '@renderer/common/cthulhu-ui/layout/DisplayRow.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import PageHeader from '@renderer/common/cthulhu-ui/layout/PageHeader.svelte'
  import ResizeSash from '@renderer/common/cthulhu-ui/layout/ResizeSash.svelte'
  import Row from '@renderer/common/cthulhu-ui/layout/Row.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SeparatorDot from '@renderer/common/cthulhu-ui/layout/SeparatorDot.svelte'
  import StatusIndicator, {
    type StatusIndicatorTone
  } from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'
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

  type SectionId = 'llm-providers' | 'editor-layout' | 'about'

  type ProviderId = 'codex' | 'claude' | 'antigravity'

  /** Fixed sample details for one provider's CLI and account. */
  type Provider = {
    id: ProviderId
    name: string
    cliName: string
    logo: string
    /** Image width that gives every logo a similar visible size, despite different margins in the files. */
    logoWidth: number
    version: string
    detectedPath: string
    /** Working location chosen with Browse. */
    customPath: string
    /** Unusable file chosen with Browse. */
    invalidPath: string
    loginCommand: string
    email: string
    plan: string
    models: string[]
  }

  type EnvironmentVariable = { id: number; name: string; value: string }

  type AdvancedOptions = { launchArguments: string; environment: EnvironmentVariable[] }

  type ProviderTask = 'checking' | 'installing'

  type ProviderState = {
    enabled: boolean
    installation: 'detected' | 'custom' | 'invalid' | 'missing'
    /** Whether the CLI exists in a standard location, which Reset returns to. */
    autoDetected: boolean
    loggedIn: boolean
    task: ProviderTask | null
    checkedLabel: string
    advanced: AdvancedOptions
  }

  type ProviderStatusId = 'ready' | 'missing' | 'authentication' | 'errored'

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

  const providers: Provider[] = [
    {
      id: 'codex',
      name: 'Codex',
      cliName: 'Codex CLI',
      logo: openaiLogo,
      logoWidth: 54,
      version: 'v0.167.1',
      detectedPath: 'C:\\Users\\Mara\\AppData\\Roaming\\npm\\codex.cmd',
      customPath: 'D:\\Tools\\Codex\\codex.exe',
      invalidPath: 'C:\\Users\\Mara\\Downloads\\codex-setup.exe',
      loginCommand: 'codex login',
      email: 'mara.ellison@example.com',
      plan: 'ChatGPT Pro',
      models: ['GPT-6.1 Sol', 'GPT-6 Sol', 'GPT-6 Luna', 'GPT-5.4', 'GPT-5.3 Codex']
    },
    {
      id: 'claude',
      name: 'Claude',
      cliName: 'Claude Code CLI',
      logo: claudeLogo,
      logoWidth: 26,
      version: 'v2.1.204',
      detectedPath: 'C:\\Users\\Mara\\.local\\bin\\claude.exe',
      customPath: 'D:\\Tools\\Claude\\claude.exe',
      invalidPath: 'C:\\Users\\Mara\\Downloads\\claude-setup.exe',
      loginCommand: 'claude auth login',
      email: 'mara.ellison@example.com',
      plan: 'Claude Max',
      models: ['Fable 5.2', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      cliName: 'Antigravity CLI',
      logo: antigravityLogo,
      logoWidth: 30,
      version: 'v2.0.0',
      detectedPath: 'C:\\Users\\Mara\\AppData\\Local\\agy\\bin\\agy.exe',
      customPath: 'D:\\Tools\\Antigravity\\agy.exe',
      invalidPath: 'C:\\Users\\Mara\\Downloads\\antigravity-setup.exe',
      loginCommand: 'agy',
      email: 'mara.ellison@example.com',
      plan: 'Google AI Pro',
      models: ['Gemini 3.8 Pro', 'Gemini 3.8 Flash', 'Claude Sonnet 5.6']
    }
  ]

  const providerStatuses: Record<ProviderStatusId, { label: string; tone: StatusIndicatorTone; icon: LucideIcon }> = {
    ready: { label: 'Ready', tone: 'success', icon: CircleCheck },
    missing: { label: 'Missing Installation', tone: 'warning', icon: CircleAlert },
    authentication: { label: 'Authentication Required', tone: 'warning', icon: KeyRound },
    errored: { label: 'Errored', tone: 'danger', icon: CircleX }
  }

  /** Each provider opens in a different setup stage. */
  let providerStates = $state<Record<ProviderId, ProviderState>>({
    codex: {
      enabled: true,
      installation: 'detected',
      autoDetected: true,
      loggedIn: true,
      task: null,
      checkedLabel: 'Checked 4 minutes ago',
      advanced: {
        launchArguments: '--profile work',
        environment: [
          { id: 1, name: 'CODEX_HOME', value: 'D:\\AI\\Codex' },
          { id: 2, name: 'HTTPS_PROXY', value: 'http://localhost:8080' }
        ]
      }
    },
    claude: {
      enabled: true,
      installation: 'detected',
      autoDetected: true,
      loggedIn: false,
      task: null,
      checkedLabel: 'Checked 4 minutes ago',
      advanced: { launchArguments: '', environment: [] }
    },
    antigravity: {
      enabled: true,
      installation: 'missing',
      autoDetected: false,
      loggedIn: false,
      task: null,
      checkedLabel: 'Checked 4 minutes ago',
      advanced: { launchArguments: '', environment: [] }
    }
  })

  const isInstalled = (state: ProviderState): boolean =>
    state.installation === 'detected' || state.installation === 'custom'

  /** File in use or rejected, or null when no CLI was found. */
  const getCliPath = ({ id, detectedPath, customPath, invalidPath }: Provider): string | null =>
    ({ detected: detectedPath, custom: customPath, invalid: invalidPath, missing: null })[providerStates[id].installation]

  const getStatusId = (state: ProviderState): ProviderStatusId => {
    if (state.installation === 'missing') return 'missing'
    if (state.installation === 'invalid') return 'errored'
    return state.loggedIn ? 'ready' : 'authentication'
  }

  /** Simulated time for each background step. */
  const taskDurationMs: Record<ProviderTask, number> = { checking: 900, installing: 1800 }
  const taskTimers: Partial<Record<ProviderId, number>> = {}

  const stopTask = (id: ProviderId) => {
    window.clearTimeout(taskTimers[id])
    providerStates[id].task = null
  }

  /** Show one step's progress, replacing any step already running for this provider. */
  const runTask = (id: ProviderId, task: ProviderTask, onfinish?: () => void) => {
    stopTask(id)
    providerStates[id].task = task
    taskTimers[id] = window.setTimeout(() => {
      providerStates[id].task = null
      onfinish?.()
    }, taskDurationMs[task])
  }

  /** Check the installation, login, and models together, then show everything the check found at once. */
  const checkProvider = (id: ProviderId, found: Partial<ProviderState> = {}) => {
    runTask(id, 'checking', () => {
      Object.assign(providerStates[id], found, { checkedLabel: 'Checked just now' })
    })
  }

  const toggleProvider = (id: ProviderId) => {
    providerStates[id].enabled = !providerStates[id].enabled
    if (providerStates[id].enabled) checkProvider(id)
    else stopTask(id)
  }

  /** Alternate between an unusable file and a working location. */
  const browseForCli = (id: ProviderId) =>
    checkProvider(id, { installation: isInstalled(providerStates[id]) ? 'invalid' : 'custom' })

  const resetCliLocation = (id: ProviderId) =>
    checkProvider(id, { installation: providerStates[id].autoDetected ? 'detected' : 'missing' })

  let openDialog = $state<'login' | 'logout' | 'advanced' | null>(null)
  /** Provider shown in the open dialog, kept after closing so its text never disappears early. */
  let dialogProvider = $state.raw(providers[0])
  let advancedDraft = $state<AdvancedOptions>({ launchArguments: '', environment: [] })
  let nextVariableId = 3
  const advancedChanged = $derived(
    JSON.stringify(advancedDraft) !== JSON.stringify(providerStates[dialogProvider.id].advanced)
  )

  const showDialog = (dialog: 'login' | 'logout' | 'advanced', provider: Provider) => {
    dialogProvider = provider
    if (dialog === 'advanced') advancedDraft = $state.snapshot(providerStates[provider.id].advanced)
    openDialog = dialog
  }

  const closeDialog = () => {
    openDialog = null
  }

  /** Install the CLI, then continue straight to its login instructions. */
  const installAndLogIn = (provider: Provider) => {
    runTask(provider.id, 'installing', () => {
      Object.assign(providerStates[provider.id], {
        installation: 'detected', autoDetected: true, checkedLabel: 'Checked just now'
      })
      if (!openDialog) showDialog('login', provider)
    })
  }

  const confirmLogin = () => {
    closeDialog()
    checkProvider(dialogProvider.id, { loggedIn: true })
  }

  const logOut = () => {
    closeDialog()
    stopTask(dialogProvider.id)
    providerStates[dialogProvider.id].loggedIn = false
  }

  const addVariable = () => {
    advancedDraft.environment.push({ id: nextVariableId, name: '', value: '' })
    nextVariableId += 1
  }

  /** Save the draft, leaving out variables without a name. */
  const saveAdvancedOptions = () => {
    closeDialog()
    const { launchArguments, environment } = $state.snapshot(advancedDraft)
    providerStates[dialogProvider.id].advanced = {
      launchArguments, environment: environment.filter((variable) => variable.name.trim())
    }
    checkProvider(dialogProvider.id)
  }

  // Cancel simulated provider steps when the preview closes.
  $effect(() => () => Object.values(taskTimers).forEach((timer) => window.clearTimeout(timer)))

  // Keep the draft visible in the form while the sidebar shows the last valid settings.
  let settings = $state.raw<MockSettings>(sampleSettings)
  let appliedSettings = $state.raw<MockSettings>(sampleSettings)
  let saveTimer: number | undefined

  /** Rebuild the summaries in screen order when a valid edit is applied. */
  const sections = $derived([
    {
      id: 'llm-providers',
      label: 'LLM Providers',
      rows: providers.map(({ id, name }) => {
        const state = providerStates[id]
        return [name, state.enabled ? providerStatuses[getStatusId(state)].label : 'Disabled'] as const
      })
    },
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
  let currentSectionId = $state<SectionId>('llm-providers')
  /** Let the final section scroll up by three quarters of the viewport, rounded to 4px steps. */
  const bottomSpacerHeight = $derived(Math.ceil((screenHeight * 0.75) / 4) * 4)

  const sectionRect = (id: SectionId) =>
    screenElement.querySelector(`#settings-section-${id}`)!.getBoundingClientRect()

  const sectionIds: SectionId[] = ['llm-providers', 'editor-layout', 'about']

  /** Switch sections when the midpoint of the gap between them crosses the reading line. */
  const updateCurrentSection = () => {
    const readingLine = screenElement.getBoundingClientRect().top + screenElement.clientHeight * READING_MIDLINE_RATIO
    let current = sectionIds[0]
    for (let index = 1; index < sectionIds.length; index += 1) {
      const boundary = (sectionRect(sectionIds[index - 1]).bottom + sectionRect(sectionIds[index]).top) / 2
      if (readingLine >= boundary) current = sectionIds[index]
    }
    currentSectionId = current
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

<!-- Spinner and label shown in place of a value that is still loading. -->
{#snippet loadingStatus(text: string)}
  <StatusIndicator {text} size="large" icon={Spinner} />
{/snippet}

<!-- One provider's setup, from its CLI to its account and models. A check sets every row to loading until it finishes. Turning it off dims and blocks everything below the header. -->
{#snippet providerCard(provider: Provider)}
  {@const state = providerStates[provider.id]}
  {@const statusId = getStatusId(state)}
  {@const status = providerStatuses[statusId]}
  {@const installed = isInstalled(state)}
  {@const cliPath = getCliPath(provider)}
  {@const checking = state.task === 'checking'}
  <CardSurface
    class="overflow-hidden"
    role="group"
    aria-label={provider.name}
    data-testid={`llm-provider-${provider.id}`}
  >
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-3 p-4"
      style:background="var(--ui-neutral-subtle-action-hover-fill)"
    >
      <span class="flex size-[34px] shrink-0 items-center justify-center overflow-hidden">
        <img
          src={provider.logo}
          alt=""
          class="max-w-none shrink-0"
          style:width={`${provider.logoWidth}px`}
          style:filter={state.enabled ? undefined : 'grayscale(1)'}
          style:opacity={state.enabled ? undefined : 0.5}
        />
      </span>
      <div class="min-w-[180px] flex-1">
        <Title title={provider.name} variant="card" />
        <div class="flex min-w-0 items-center gap-2 text-sm text-[var(--ui-muted-text)]" aria-live="polite">
          {#if !state.enabled}
            <StatusIndicator text="Disabled" size="large" />
          {:else if checking}
            {@render loadingStatus('Checking…')}
          {:else if state.task === 'installing'}
            {@render loadingStatus('Installing…')}
          {:else}
            <StatusIndicator text={status.label} tone={status.tone} icon={status.icon} size="large" />
            <SeparatorDot />
            <span class="min-w-0 truncate">{state.checkedLabel}</span>
          {/if}
        </div>
      </div>

      <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
        {#if state.enabled}
          {#if state.task === 'installing'}
            <Button icon={Spinner} text="Installing…" variant="accent" busy />
          {:else if statusId === 'missing'}
            <Button
              icon={Download}
              text="Install & Log In"
              variant="accent"
              disabled={state.task !== null}
              onclick={() => installAndLogIn(provider)}
            />
          {:else if statusId === 'authentication'}
            <Button
              icon={LogIn}
              text="Log In"
              variant="accent"
              disabled={state.task !== null}
              onclick={() => showDialog('login', provider)}
            />
          {:else if statusId === 'errored'}
            <Button
              icon={RefreshCcw}
              text="Reset Location"
              variant="accent"
              disabled={state.task !== null}
              onclick={() => resetCliLocation(provider.id)}
            />
          {/if}
        {/if}
        <Button
          icon={RefreshCw}
          text="Refresh"
          appearance="outline"
          busy={checking}
          disabled={!state.enabled || state.task === 'installing'}
          aria-label={`Refresh ${provider.name}`}
          onclick={() => checkProvider(provider.id)}
        />
        <ToggleButton
          testId={`llm-provider-${provider.id}-toggle`}
          pressed={state.enabled}
          onclick={() => toggleProvider(provider.id)}
        />
      </div>
    </div>
    <Separator />

    <div inert={!state.enabled} style:opacity={state.enabled ? undefined : 0.45}>
      {#snippet cliLoading()}
        <span class="flex">{@render loadingStatus('Loading installation…')}</span>
      {/snippet}
      {#snippet invalidCliError()}
        <span class="text-[var(--ui-danger-icon-glyph)]">
          This file isn't {provider.cliName}. Choose another location.
        </span>
      {/snippet}
      <Row
        class="p-4"
        label={provider.cliName}
        labelNote={installed && !checking ? provider.version : undefined}
        detail={checking ? undefined : (cliPath ?? 'Not found on this computer.')}
        detailVariant={cliPath ? 'path' : 'default'}
        detailExtra={checking ? cliLoading : state.installation === 'invalid' ? invalidCliError : undefined}
        trailingLayout="grouped"
      >
        {#snippet trailing()}
          {#if state.installation === 'custom'}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              disabled={checking}
              aria-label={`Reset ${provider.cliName} location`}
              onclick={() => resetCliLocation(provider.id)}
            />
          {/if}
          <Button
            icon={FolderOpen}
            text="Browse"
            appearance="outline"
            disabled={checking}
            aria-label={`Browse for ${provider.cliName}`}
            onclick={() => browseForCli(provider.id)}
          />
          <Button
            icon={SlidersHorizontal}
            text="Advanced Options"
            appearance="outline"
            aria-haspopup="dialog"
            onclick={() => showDialog('advanced', provider)}
          />
        {/snippet}
      </Row>
      <Separator />

      <Row class="p-4" label="Account" trailingLayout="grouped">
        {#snippet detailExtra()}
          {#if checking}
            <span class="flex">{@render loadingStatus('Loading account…')}</span>
          {:else if !installed}
            <Subtitle text={`Unavailable until ${provider.cliName} is found.`} />
          {:else if state.loggedIn}
            <span class="flex flex-wrap items-center gap-x-2">
              <BlurredText text={provider.email} label={`${provider.name} account email`} />
              <SeparatorDot />
              <span>{provider.plan}</span>
            </span>
          {:else}
            <Subtitle text="Not logged in." />
          {/if}
        {/snippet}
        {#snippet trailing()}
          {#if installed && state.loggedIn}
            <Button
              icon={LogOut}
              text="Log Out"
              appearance="outline"
              disabled={checking}
              onclick={() => showDialog('logout', provider)}
            />
          {:else}
            <Button
              icon={LogIn}
              text="Log In"
              appearance="outline"
              disabled={!installed || checking}
              onclick={() => showDialog('login', provider)}
            />
          {/if}
        {/snippet}
      </Row>

      {#if statusId === 'ready'}
        <Separator />
        <Row
          class="p-4"
          label="Available Models"
          labelNote={checking ? undefined : String(provider.models.length)}
        >
          {#snippet detailExtra()}
            {#if checking}
              <span class="mt-1.5 flex h-[26px] items-center">{@render loadingStatus('Loading models…')}</span>
            {:else}
              <span class="mt-1.5 flex flex-wrap gap-1.5">
                {#each provider.models as model (model)}
                  <span
                    class="rounded-[4px] border border-[var(--ui-neutral-normal-border)] bg-[var(--ui-neutral-normal-surface)] px-2 py-0.5 whitespace-nowrap text-[var(--ui-hoverable-text)]"
                  >{model}</span>
                {/each}
              </span>
            {/if}
          {/snippet}
        </Row>
      {/if}
    </div>
  </CardSurface>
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

        <section
          id="settings-section-llm-providers"
          data-testid="settings-section-llm-providers"
          aria-label="LLM Providers"
          class="min-w-0"
        >
          <div class="mb-3 flex items-center gap-2.5">
            <IconCell icon={Bot} />
            <TitleSubtitleStack>
              <Title title="LLM Providers" variant="card" />
              <Subtitle text="Choose which language model providers Cthulhu Prompt can use." />
            </TitleSubtitleStack>
          </div>
          <div class="flex flex-col gap-3">
            {#each providers as provider (provider.id)}
              {@render providerCard(provider)}
            {/each}
          </div>
        </section>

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

<!-- Login happens in the CLI, so this only gives the command and checks the result. -->
<Dialog
  bind:open={() => openDialog === 'login', (open) => { if (!open) closeDialog() }}
  class="w-full max-w-[580px]"
  icon={LogIn}
  title={`Log In to ${dialogProvider.cliName}`}
  subtitle={`Cthulhu Prompt uses your ${dialogProvider.cliName} login.`}
  submitText="Check Login"
  submitIcon={RefreshCw}
  onsubmit={confirmLogin}
>
  <div class="grid min-w-0 gap-3 px-1 py-4">
    <p class="text-sm text-[var(--ui-secondary-text)]">
      You need to log in to the CLI. Run this command in a terminal and follow the prompts, then check your login here.
    </p>
    <div class="flex min-w-0 items-center gap-2">
      <TextInput
        class="flex-1 font-mono font-normal"
        value={dialogProvider.loginCommand}
        readonlyDisplay
        aria-label="Login command"
      />
      <CopyButton text={dialogProvider.loginCommand} label="Copy command" />
      <Button icon={SquareTerminal} text="Open Terminal" />
    </div>
  </div>
</Dialog>

<ConfirmationDialog
  bind:open={() => openDialog === 'logout', (open) => { if (!open) closeDialog() }}
  icon={LogOut}
  title={`Log Out of ${dialogProvider.cliName}`}
  description={`You'll also be logged out of ${dialogProvider.cliName} in your terminal.`}
  confirmText="Log Out"
  onconfirm={logOut}
/>

<Dialog
  bind:open={() => openDialog === 'advanced', (open) => { if (!open) closeDialog() }}
  class="w-full max-w-[720px]"
  icon={SlidersHorizontal}
  title={`${dialogProvider.name} Advanced Options`}
  subtitle={`Used each time Cthulhu Prompt starts ${dialogProvider.cliName}.`}
  submitText="Save Changes"
  submitIcon={Check}
  submitDisabled={!advancedChanged}
  submitOnEnter={false}
  scrollBody
  onsubmit={saveAdvancedOptions}
>
  <div class="grid min-w-0 gap-6 px-1 py-4">
    <div class="min-w-0">
      <TitleSubtitleStack class="mb-[7px]">
        <Title title="Launch Arguments" variant="small" />
        <Subtitle id="launch-arguments-help" text="Separate arguments with spaces." />
      </TitleSubtitleStack>
      <TextInput
        class="w-full font-mono font-normal"
        bind:value={advancedDraft.launchArguments}
        aria-label="Launch Arguments"
        aria-describedby="launch-arguments-help"
        placeholder="Arguments..."
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    <div class="min-w-0">
      <div class="mb-2.5 flex items-center gap-3">
        <TitleSubtitleStack>
          <Title title="Environment Variables" variant="small" />
          <Subtitle text="Override or add to your system's environment variables." />
        </TitleSubtitleStack>
        <Button icon={Plus} text="Add Variable" appearance="outline" onclick={addVariable} />
      </div>
      {#if advancedDraft.environment.length}
        <div class="grid gap-2">
          {#each advancedDraft.environment as variable, index (variable.id)}
            <div class="flex min-w-0 items-center gap-2">
              <TextInput
                class="w-[240px] font-mono font-normal"
                bind:value={variable.name}
                aria-label={`Variable ${index + 1} name`}
                placeholder="Name..."
                autocomplete="off"
                spellcheck="false"
              />
              <TextInput
                class="flex-1 font-mono font-normal"
                bind:value={variable.value}
                aria-label={`Variable ${index + 1} value`}
                placeholder="Value..."
                autocomplete="off"
                spellcheck="false"
              />
              <IconButton
                icon={Trash2}
                iconSize={16}
                size="large"
                label={`Remove ${variable.name || `variable ${index + 1}`}`}
                title="Remove"
                hoverVariant="danger"
                onclick={() => advancedDraft.environment.splice(index, 1)}
              />
            </div>
          {/each}
        </div>
      {:else}
        <p
          class="rounded-[var(--cthulhu-ui-radius-control)] border border-dashed border-[var(--ui-neutral-normal-border)] px-3.5 py-2.5 text-sm text-[var(--ui-muted-text)]"
        >
          No environment variables.
        </p>
      {/if}
    </div>
  </div>
</Dialog>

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
