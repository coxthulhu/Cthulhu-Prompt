<script lang="ts">
  import {
    AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, Bot, Check, ChevronRight, CircleCheck, CircleMinus,
    Download, ExternalLink, FlaskConical, Folder, FolderOpen, Info, KeyRound, Loader, LogIn, LogOut, Plus,
    RefreshCcw, RefreshCw, Settings, ShieldCheck, SlidersHorizontal, TextCursorInput, Trash2, Type,
    type LucideIcon
  } from '@lucide/svelte'
  import claudeLogo from '@renderer/assets/logos/claude.svg'
  import antigravityLogo from '@renderer/assets/logos/google-antigravity.svg'
  import openaiLogo from '@renderer/assets/logos/openai.svg'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import ErrorDialog from '@renderer/common/cthulhu-ui/dialogs/ErrorDialog.svelte'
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
  import StatusIndicator, {
    type StatusIndicatorTone
  } from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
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

  type SectionId = 'llm-providers' | 'editor-layout' | 'about'

  type ProviderId = 'codex' | 'claude' | 'antigravity'
  type ProviderStatus = 'ready' | 'missing' | 'unauthenticated' | 'errored'

  /** A CLI executable; a null version means it did not respond as the expected CLI. */
  type Installation = { path: string; version: string | null }

  type EnvironmentVariable = { id: number; name: string; value: string }

  type Provider = {
    id: ProviderId
    title: string
    cliName: string
    logo: string
    /** Image width that gives each logo the same visible size despite its own padding. */
    logoWidth: number
    /** Location found by automatic detection once the CLI is installed. */
    installation: Installation
    /** Locations returned by successive Browse clicks. */
    browseSamples: Installation[]
    email: string
    plan: string
    loginCommand: string
    models: string[]
  }

  type ProviderState = {
    enabled: boolean
    detected: Installation | null
    /** Location chosen with Browse, used instead of the detected one. */
    custom: Installation | null
    loggedIn: boolean
    activity: 'checking' | 'installing' | null
    browseCount: number
    environmentVariables: EnvironmentVariable[]
    launchArguments: string
  }

  type ProviderDialog = 'login' | 'logout' | 'error' | 'advanced'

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
      title: 'Codex',
      cliName: 'Codex CLI',
      logo: openaiLogo,
      logoWidth: 58,
      installation: { path: 'C:\\Users\\Avery\\AppData\\Roaming\\npm\\codex.cmd', version: '0.144.2' },
      browseSamples: [
        { path: 'D:\\Tools\\Codex\\codex.exe', version: '0.142.0' },
        { path: 'D:\\Downloads\\codex-setup.exe', version: null }
      ],
      email: 'avery@example.com',
      plan: 'ChatGPT Pro plan',
      loginCommand: 'codex login',
      models: ['GPT-5.6 Terra', 'GPT-5.6 Luna', 'GPT-5.5', 'GPT-5.4', 'GPT-5.4 Mini']
    },
    {
      id: 'claude',
      title: 'Claude',
      cliName: 'Claude Code CLI',
      logo: claudeLogo,
      logoWidth: 28,
      installation: { path: 'C:\\Users\\Avery\\.local\\bin\\claude.exe', version: '2.1.214' },
      browseSamples: [
        { path: 'D:\\Tools\\Claude\\claude.exe', version: '2.1.198' },
        { path: 'D:\\Downloads\\claude-setup.exe', version: null }
      ],
      email: 'avery@example.com',
      plan: 'Claude Max plan',
      loginCommand: 'claude auth login',
      models: ['Claude Fable 5.2', 'Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Haiku 5.5']
    },
    {
      id: 'antigravity',
      title: 'Antigravity',
      cliName: 'Antigravity CLI',
      logo: antigravityLogo,
      logoWidth: 32,
      installation: { path: 'C:\\Users\\Avery\\AppData\\Local\\agy\\bin\\agy.exe', version: '1.2.1' },
      browseSamples: [
        { path: 'D:\\Tools\\Antigravity\\agy.exe', version: '1.1.24' },
        { path: 'D:\\Downloads\\antigravity-setup.exe', version: null }
      ],
      email: 'avery@example.com',
      plan: 'Google AI Pro plan',
      loginCommand: 'agy',
      models: ['Gemini 3.5 Flash', 'Gemini 3.1 Pro', 'Claude Sonnet 4.6', 'Claude Opus 4.6', 'GPT-OSS 120B']
    }
  ]

  const getProvider = (id: ProviderId) => providers.find((provider) => provider.id === id)!

  // Start with one ready, one logged-out, and one missing CLI.
  const providerStates = $state<Record<ProviderId, ProviderState>>({
    codex: {
      enabled: true,
      detected: getProvider('codex').installation,
      custom: null,
      loggedIn: true,
      activity: null,
      browseCount: 0,
      environmentVariables: [{ id: 1, name: 'CODEX_HOME', value: 'D:\\Codex' }],
      launchArguments: '--sandbox workspace-write'
    },
    claude: {
      enabled: true,
      detected: getProvider('claude').installation,
      custom: null,
      loggedIn: false,
      activity: null,
      browseCount: 0,
      environmentVariables: [
        { id: 2, name: 'HTTPS_PROXY', value: 'http://localhost:8080' },
        { id: 3, name: 'CLAUDE_CONFIG_DIR', value: 'D:\\Claude' }
      ],
      launchArguments: '--permission-mode plan'
    },
    antigravity: {
      enabled: true,
      detected: null,
      custom: null,
      loggedIn: false,
      activity: null,
      browseCount: 0,
      environmentVariables: [],
      launchArguments: ''
    }
  })

  const getInstallation = (id: ProviderId) => providerStates[id].custom ?? providerStates[id].detected

  const getStatus = (id: ProviderId): ProviderStatus => {
    const installation = getInstallation(id)
    if (!installation) return 'missing'
    if (!installation.version) return 'errored'
    return providerStates[id].loggedIn ? 'ready' : 'unauthenticated'
  }

  type StatusLabel = { text: string; tone: StatusIndicatorTone; icon: LucideIcon; iconClass?: string }

  const statusLabels: Record<ProviderStatus, StatusLabel> = {
    ready: { text: 'Ready', tone: 'success', icon: CircleCheck },
    missing: { text: 'Missing Installation', tone: 'warning', icon: AlertTriangle },
    unauthenticated: { text: 'Authentication Required', tone: 'warning', icon: KeyRound },
    errored: { text: 'Errored', tone: 'danger', icon: AlertCircle }
  }

  /** Disabled and in-progress providers replace their detected status. */
  const getStatusLabel = (id: ProviderId): StatusLabel => {
    const { enabled, activity } = providerStates[id]
    if (!enabled) return { text: 'Disabled', tone: 'neutral', icon: CircleMinus }
    if (!activity) return statusLabels[getStatus(id)]
    return {
      text: activity === 'installing' ? 'Installing...' : 'Checking...',
      tone: 'neutral',
      icon: Loader,
      iconClass: 'animate-spin'
    }
  }

  /** Explains why a provider has no models to list, or returns null when it does. */
  const getModelsMessage = (id: ProviderId): string | null => {
    if (!providerStates[id].enabled) return `Enable ${getProvider(id).title} to load its models.`
    const messages: Record<ProviderStatus, string | null> = {
      ready: null,
      missing: 'Install and log in to load models.',
      unauthenticated: 'Log in to load models.',
      errored: 'Unable to load models.'
    }
    return messages[getStatus(id)]
  }

  const accountMessages: Record<Exclude<ProviderStatus, 'ready'>, string> = {
    missing: 'Not logged in',
    unauthenticated: 'Not logged in',
    errored: 'Unable to check account'
  }

  const CHECK_MS = 1000
  const INSTALL_MS = 2200
  const activityTimers: Partial<Record<ProviderId, number>> = {}

  /** Show a provider as busy, then run its follow-up. A newer activity replaces the current one. */
  const startActivity = (
    id: ProviderId,
    activity: 'checking' | 'installing',
    durationMs: number,
    onfinish?: () => void
  ) => {
    window.clearTimeout(activityTimers[id])
    providerStates[id].activity = activity
    activityTimers[id] = window.setTimeout(() => {
      providerStates[id].activity = null
      onfinish?.()
    }, durationMs)
  }

  const refreshProvider = (id: ProviderId) => startActivity(id, 'checking', CHECK_MS)

  // Stop pending mock checks and installs when the preview closes.
  $effect(() => () => {
    for (const timer of Object.values(activityTimers)) window.clearTimeout(timer)
  })

  /** Enabling a provider checks it and loads its models; disabling it cancels any work in progress. */
  const toggleProvider = (id: ProviderId) => {
    const state = providerStates[id]
    state.enabled = !state.enabled
    if (state.enabled) return refreshProvider(id)
    window.clearTimeout(activityTimers[id])
    state.activity = null
  }

  const browseForInstallation = (id: ProviderId) => {
    const state = providerStates[id]
    const { browseSamples } = getProvider(id)
    state.custom = browseSamples[state.browseCount % browseSamples.length]
    state.browseCount += 1
    refreshProvider(id)
  }

  const restoreDetectedInstallation = (id: ProviderId) => {
    providerStates[id].custom = null
    refreshProvider(id)
  }

  // Dialogs keep their provider after closing so their content does not change while they disappear.
  let activeDialog = $state<ProviderDialog | null>(null)
  let dialogProviderId = $state<ProviderId>('codex')
  const dialogProvider = $derived(getProvider(dialogProviderId))
  let draftVariables = $state<EnvironmentVariable[]>([])
  let draftArguments = $state('')
  let nextVariableId = 4

  const openDialog = (dialog: ProviderDialog, id: ProviderId) => {
    dialogProviderId = id
    activeDialog = dialog
  }

  const openAdvancedOptions = (id: ProviderId) => {
    draftVariables = providerStates[id].environmentVariables.map((variable) => ({ ...variable }))
    draftArguments = providerStates[id].launchArguments
    openDialog('advanced', id)
  }

  const addVariable = () => {
    draftVariables.push({ id: nextVariableId, name: '', value: '' })
    nextVariableId += 1
  }

  const saveAdvancedOptions = () => {
    const state = providerStates[dialogProviderId]
    state.environmentVariables = draftVariables
      .filter((variable) => variable.name.trim())
      .map((variable) => ({ ...variable }))
    state.launchArguments = draftArguments.trim()
    activeDialog = null
    refreshProvider(dialogProviderId)
  }

  const confirmLogin = () => {
    providerStates[dialogProviderId].loggedIn = true
    activeDialog = null
    refreshProvider(dialogProviderId)
  }

  const confirmLogout = () => {
    providerStates[dialogProviderId].loggedIn = false
    activeDialog = null
  }

  /** Installing leads straight into the login step unless another dialog is already open. */
  const installAndLogIn = (id: ProviderId) =>
    startActivity(id, 'installing', INSTALL_MS, () => {
      providerStates[id].detected = getProvider(id).installation
      if (!providerStates[id].loggedIn && !activeDialog) openDialog('login', id)
    })

  type QuickAction = { text: string; icon: LucideIcon; run: (id: ProviderId) => void }

  /** The next step toward a working provider; a ready provider has none. */
  const quickActions: Record<ProviderStatus, QuickAction | null> = {
    ready: null,
    missing: { text: 'Install & Log In', icon: Download, run: installAndLogIn },
    unauthenticated: { text: 'Log In', icon: LogIn, run: (id) => openDialog('login', id) },
    errored: { text: 'View Error', icon: AlertCircle, run: (id) => openDialog('error', id) }
  }

  // Keep the draft visible in the form while the sidebar shows the last valid settings.
  let settings = $state.raw<MockSettings>(sampleSettings)
  let appliedSettings = $state.raw<MockSettings>(sampleSettings)
  let saveTimer: number | undefined

  /** Rebuild the summaries in screen order when a valid edit is applied. */
  const sections = $derived([
    {
      id: 'llm-providers',
      label: 'LLM Providers',
      rows: providers.map(({ id, title }) => [title, getStatusLabel(id).text] as const)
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

  /** Switch cards when the midpoint of the gap crosses the reading line. */
  const updateCurrentSection = () => {
    const readingLine = screenElement.getBoundingClientRect().top + screenElement.clientHeight * READING_MIDLINE_RATIO
    let current: SectionId = sections[0].id
    for (let index = 1; index < sections.length; index += 1) {
      const boundary = (sectionRect(sections[index - 1].id).bottom + sectionRect(sections[index].id).top) / 2
      if (readingLine >= boundary) current = sections[index].id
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
  let isResizingSidebar = $state(false)

  // Capture the sash pointer and clamp the sidebar width until release.
  const startSidebarResize = (event: PointerEvent) => {
    if (event.button !== 0 || isResizingSidebar) return
    const sash = event.currentTarget as HTMLElement
    const startX = event.clientX
    const startWidth = sidebarWidth
    const resize = (moveEvent: PointerEvent) => {
      sidebarWidth = Math.min(400, Math.max(240, startWidth + moveEvent.clientX - startX))
    }
    const stop = () => {
      isResizingSidebar = false
      sash.removeEventListener('pointermove', resize)
    }
    event.preventDefault()
    sash.setPointerCapture(event.pointerId)
    isResizingSidebar = true
    sash.addEventListener('pointermove', resize)
    sash.addEventListener('lostpointercapture', stop, { once: true })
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

<!-- Replaces a provider row's detail while its value is being checked. -->
{#snippet loadingDetail(text: string, className?: string)}
  <span class={['flex items-center gap-2 text-[var(--ui-muted-text)]', className]}>
    <Loader class="size-4 shrink-0 animate-spin" aria-hidden="true" />
    {text}
  </span>
{/snippet}

<!-- Provider card: identity, status, and main actions on top, then its CLI, account, and models. -->
{#snippet providerCard(provider: Provider)}
  {@const state = providerStates[provider.id]}
  {@const status = getStatus(provider.id)}
  {@const statusLabel = getStatusLabel(provider.id)}
  {@const installation = getInstallation(provider.id)}
  {@const quickAction = quickActions[status]}
  {@const modelsMessage = getModelsMessage(provider.id)}
  {@const busy = state.activity !== null}
  {@const checking = state.activity === 'checking'}

  <!-- Passed to rows only while needed, because an empty detail area still adds a gap. -->
  {#snippet installationLoading()}
    {@render loadingDetail('Checking installation...')}
  {/snippet}
  {#snippet accountLoading()}
    {@render loadingDetail('Checking account...')}
  {/snippet}
  {#snippet modelsDetail()}
    {#if checking}
      {@render loadingDetail('Loading models...', modelsMessage ? undefined : 'mt-1 min-h-[30px]')}
    {:else}
      <span class="mt-1 flex min-h-[30px] flex-wrap items-center gap-2">
        {#each provider.models as model (model)}
          <ValuePill text={model} />
        {/each}
      </span>
    {/if}
  {/snippet}

  <CardSurface data-testid={`llm-provider-${provider.id}`}>
    <div class="flex flex-wrap items-center gap-3 p-4">
      <span
        class="pointer-events-none flex size-[34px] shrink-0 items-center justify-center"
        style:opacity={state.enabled ? 1 : 0.5}
        style:filter={state.enabled ? undefined : 'grayscale(1)'}
      >
        <img src={provider.logo} alt="" class="max-w-none shrink-0" style:width={`${provider.logoWidth}px`} />
      </span>
      <TitleSubtitleStack>
        <Title title={provider.title} variant="card" />
        <StatusIndicator
          text={statusLabel.text}
          tone={statusLabel.tone}
          icon={statusLabel.icon}
          iconClass={statusLabel.iconClass}
          size="large"
          role="status"
          data-testid={`llm-provider-${provider.id}-status`}
        />
      </TitleSubtitleStack>
      <div class="ml-auto flex shrink-0 items-center gap-2">
        {#if state.enabled && quickAction}
          <Button
            icon={state.activity === 'installing' ? Loader : quickAction.icon}
            text={state.activity === 'installing' ? 'Installing...' : quickAction.text}
            variant="accent"
            disabled={busy}
            busy={state.activity === 'installing'}
            testId={`llm-provider-${provider.id}-quick-action`}
            onclick={() => quickAction.run(provider.id)}
          />
        {/if}
        <Button
          icon={RefreshCw}
          text="Refresh"
          appearance="outline"
          disabled={busy || !state.enabled}
          busy={checking}
          testId={`llm-provider-${provider.id}-refresh`}
          onclick={() => refreshProvider(provider.id)}
        />
        <ToggleButton
          testId={`llm-provider-${provider.id}-toggle`}
          pressed={state.enabled}
          onclick={() => toggleProvider(provider.id)}
        />
      </div>
    </div>
    <Separator />

    <!-- Rows align with the provider title, leaving the logo alone in the left column. -->
    <div
      class="flex flex-col transition-opacity duration-[var(--ui-animation-duration-standard)]"
      style:opacity={state.enabled ? 1 : 0.5}
      inert={!state.enabled}
    >
      <Row
        class="py-3 pr-4 pl-[62px]"
        label={provider.cliName}
        detail={checking ? undefined : (installation?.path ?? 'Not found on this computer')}
        detailTitle={installation?.path}
        detailExtra={checking ? installationLoading : undefined}
        trailingLayout="grouped"
        testId={`llm-provider-${provider.id}-cli-row`}
      >
        {#snippet labelAction()}
          {#if installation && !checking}
            <span class="min-w-0 shrink-999 truncate text-sm text-[var(--ui-muted-text)]">
              {installation.version ? `v${installation.version}` : 'Unknown version'} · {state.custom
                ? 'Custom location'
                : 'Detected automatically'}
            </span>
          {/if}
          {#if state.custom && state.detected && !checking}
            <button
              type="button"
              class="shrink-0 cursor-pointer text-sm text-[var(--ui-accent-link-text)] hover:text-[var(--ui-normal-text)] focus-visible:text-[var(--ui-normal-text)] disabled:cursor-default disabled:opacity-50"
              disabled={busy}
              onclick={() => restoreDetectedInstallation(provider.id)}
            >
              Use Detected
            </button>
          {/if}
        {/snippet}
        {#snippet trailing()}
          <Button
            icon={FolderOpen}
            text="Browse"
            appearance="outline"
            disabled={busy}
            aria-label={`Browse for ${provider.cliName}`}
            testId={`llm-provider-${provider.id}-browse`}
            onclick={() => browseForInstallation(provider.id)}
          />
          <Button
            icon={SlidersHorizontal}
            text="Advanced Options"
            appearance="outline"
            disabled={busy}
            aria-haspopup="dialog"
            testId={`llm-provider-${provider.id}-advanced`}
            onclick={() => openAdvancedOptions(provider.id)}
          />
        {/snippet}
      </Row>
      <Separator class="ml-[62px] w-auto" />

      <Row
        class="py-3 pr-4 pl-[62px]"
        label="Account"
        detail={checking ? undefined : status === 'ready' ? provider.email : accountMessages[status]}
        detailExtra={checking ? accountLoading : undefined}
        trailingLayout="grouped"
        testId={`llm-provider-${provider.id}-account-row`}
      >
        {#snippet labelAction()}
          {#if status === 'ready' && !checking}
            <span class="min-w-0 truncate text-sm text-[var(--ui-muted-text)]">{provider.plan}</span>
          {/if}
        {/snippet}
        {#snippet trailing()}
          {#if status === 'ready'}
            <Button
              icon={LogOut}
              text="Log Out"
              appearance="outline"
              disabled={busy}
              testId={`llm-provider-${provider.id}-logout`}
              onclick={() => openDialog('logout', provider.id)}
            />
          {:else}
            <Button
              icon={LogIn}
              text="Log In"
              appearance="outline"
              disabled={busy || status !== 'unauthenticated'}
              testId={`llm-provider-${provider.id}-login`}
              onclick={() => openDialog('login', provider.id)}
            />
          {/if}
        {/snippet}
      </Row>
      <Separator class="ml-[62px] w-auto" />

      <Row
        class="pt-3 pr-4 pb-4 pl-[62px]"
        label="Available Models"
        detail={checking ? undefined : (modelsMessage ?? undefined)}
        detailExtra={checking || !modelsMessage ? modelsDetail : undefined}
        testId={`llm-provider-${provider.id}-models-row`}
      />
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

  <div class="flex min-h-0 min-w-0 flex-1 overflow-x-clip">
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
        isDragging={isResizingSidebar}
        onpointerdown={startSidebarResize}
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
          class="min-w-0"
          aria-label="LLM Providers"
          data-testid="settings-section-llm-providers"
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

<Dialog
  bind:open={() => activeDialog === 'login', (open) => { if (!open) activeDialog = null }}
  class="w-full max-w-[520px]"
  icon={LogIn}
  title={`Log In to ${dialogProvider.cliName}`}
  subtitle={`Cthulhu Prompt uses your ${dialogProvider.cliName} account.`}
  submitText="Check Login"
  submitIcon={RefreshCw}
  submitTestId="llm-provider-check-login"
  onsubmit={confirmLogin}
>
  <div class="flex flex-col gap-3 px-1 py-4">
    <p class="text-sm">You need to log in to the CLI. Run this command in a terminal, follow the prompts, then check your login.</p>
    <div
      class="flex items-center gap-2 rounded-[var(--cthulhu-ui-radius-control)] border border-[var(--ui-neutral-normal-border)] bg-[var(--ui-neutral-field-surface)] py-1 pr-1 pl-3.5"
    >
      <code class="min-w-0 flex-1 truncate font-mono text-sm select-text">{dialogProvider.loginCommand}</code>
      <CopyButton text={dialogProvider.loginCommand} label="Copy command" />
    </div>
  </div>
</Dialog>

<ConfirmationDialog
  bind:open={() => activeDialog === 'logout', (open) => { if (!open) activeDialog = null }}
  variant="informational"
  icon={LogOut}
  title={`Log Out of ${dialogProvider.cliName}`}
  description={`This logs you out of ${dialogProvider.cliName} everywhere on this computer, including your terminal.`}
  confirmText="Log Out"
  confirmTestId="llm-provider-confirm-logout"
  onconfirm={confirmLogout}
/>

<ErrorDialog
  bind:open={() => activeDialog === 'error', (open) => { if (!open) activeDialog = null }}
  title={`${dialogProvider.cliName} Error`}
  description={`The selected file did not respond as ${dialogProvider.cliName}. Browse to a different location and try again.`}
  errorText={`> "${getInstallation(dialogProviderId)?.path}" --version\nProcess exited with code 1.\nNo version was returned.`}
/>

<Dialog
  bind:open={() => activeDialog === 'advanced', (open) => { if (!open) activeDialog = null }}
  class="w-full max-w-[640px]"
  icon={SlidersHorizontal}
  title={`${dialogProvider.title} Advanced Options`}
  subtitle={`Used each time Cthulhu Prompt starts ${dialogProvider.cliName}.`}
  submitText="Save Changes"
  submitIcon={Check}
  submitOnEnter={false}
  submitTestId="llm-provider-save-advanced"
  scrollBody
  onsubmit={saveAdvancedOptions}
>
  <div class="flex flex-col gap-6 px-1 py-4">
    <div class="flex flex-col items-start gap-2" role="group" aria-label="Environment Variables">
      <Title title="Environment Variables" variant="small" />
      {#each draftVariables as variable (variable.id)}
        <div class="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2">
          <TextInput
            bind:value={variable.name}
            class="w-full"
            placeholder="Name"
            aria-label="Variable name"
            autocomplete="off"
            spellcheck="false"
          />
          <TextInput
            bind:value={variable.value}
            class="w-full"
            placeholder="Value"
            aria-label="Variable value"
            autocomplete="off"
            spellcheck="false"
          />
          <IconButton
            icon={Trash2}
            iconSize={16}
            size="large"
            label="Remove variable"
            title="Remove variable"
            hoverVariant="danger"
            onclick={() => (draftVariables = draftVariables.filter(({ id }) => id !== variable.id))}
          />
        </div>
      {/each}
      <Button icon={Plus} text="Add Variable" appearance="outline" onclick={addVariable} />
    </div>

    <label class="flex flex-col gap-2">
      <Title title="Launch Arguments" variant="small" />
      <TextInput
        bind:value={draftArguments}
        class="w-full"
        placeholder="--option value"
        autocomplete="off"
        spellcheck="false"
        data-testid="llm-provider-launch-arguments"
      />
    </label>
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
