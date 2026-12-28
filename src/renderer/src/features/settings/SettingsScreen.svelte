<script lang="ts">
  import PageHeader from '@renderer/common/cthulhu-ui/layout/PageHeader.svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Card from '@renderer/common/cthulhu-ui/layout/Card.svelte'
  import CardHeading from '@renderer/common/cthulhu-ui/layout/CardHeading.svelte'
  import DisplayRow from '@renderer/common/cthulhu-ui/layout/DisplayRow.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
  import ValuePill from '@renderer/common/cthulhu-ui/layout/ValuePill.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import NumericStepperInput from '@renderer/common/cthulhu-ui/forms/NumericStepperInput.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import SimpleSelectorButton from '@renderer/common/cthulhu-ui/selectors/SimpleSelectorButton.svelte'
  import { Bot, ExternalLink, Info, RefreshCcw, Settings, Type } from '@lucide/svelte'
  import {
    flushSystemSettingsAutosaves,
    selectSystemSettingsClientStateRecord,
    useSystemSettingsClientStateQuery
  } from '@renderer/data/UiState/autosave/SystemSettingsAutosave.svelte.ts'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import {
    setSystemSettingsClientStateFontSizeInput,
    setSystemSettingsClientStatePromptEditorMaxLinesInput,
    setSystemSettingsClientStateAttachedNoteReservedLinesInput,
    setSystemSettingsClientStatePromptEditorMinLinesInput,
    setSystemSettingsClientStateShowLineNumbers,
    setSystemSettingsClientStateNewPromptFocus,
    setSystemSettingsClientStateAutomaticUpdates,
    setSystemSettingsClientStateUpdateChannel
  } from '@renderer/data/UiState/client-state/SystemSettingsClientStateMutations.svelte.ts'
  import {
    getSystemSettingsValidation,
    formatPromptEditorMaxLinesInput,
    formatPromptEditorMinLinesInput,
    formatPromptFontSizeInput
  } from '@renderer/data/UiState/client-state/SystemSettingsFormat'
  import BottomSpacer from '@renderer/features/prompt-editor/BottomSpacer.svelte'
  import { tick } from 'svelte'
  import { getWindowUiState } from '@renderer/data/Collections/LibraryUiStateCollection'
  import { setSettingsScrollTopWithAutosave } from '@renderer/data/UiState/autosave/UserPersistenceAutosave.svelte.ts'
  import { getScrollTargetTopOffset, READING_MIDLINE_RATIO } from '@renderer/common/scrollPlacement'
  import { settingsSectionIds, type SettingsSectionId, type SettingsSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import LlmProviderCard from './LlmProviderCard.svelte'
  import { llmProviders } from './llmProviders'
  import {
    appVersionLabel,
    getNewPromptFocusItem,
    getUpdateChannelItem,
    newPromptFocusItems,
    updateChannelItems
  } from './settingsOptions'
  import {
    DEFAULT_SYSTEM_SETTINGS,
    MIN_ATTACHED_NOTE_RESERVED_LINES,
    MAX_ATTACHED_NOTE_RESERVED_LINES,
    MAX_PROMPT_EDITOR_MAX_LINES,
    MAX_PROMPT_EDITOR_MIN_LINES,
    MAX_PROMPT_FONT_SIZE,
    MIN_PROMPT_EDITOR_MAX_LINES,
    MIN_PROMPT_EDITOR_MIN_LINES,
    MIN_PROMPT_FONT_SIZE,
    type NewPromptFocus,
    type UpdateChannel
  } from '@shared/domain/settings/SystemSettings'

  let { sidebarModeData }: {
    /** Current section and scroll requests shared with the sidebar. */
    sidebarModeData: SettingsSidebarModeData
  } = $props()

  const systemSettingsClientStateQuery = useSystemSettingsClientStateQuery()
  const systemSettingsClientState = $derived(
    selectSystemSettingsClientStateRecord(systemSettingsClientStateQuery.data)
  )
  const defaultFontSize = DEFAULT_SYSTEM_SETTINGS.promptFontSize
  const defaultFontSizeInput = formatPromptFontSizeInput(defaultFontSize)
  const defaultMinLines = DEFAULT_SYSTEM_SETTINGS.promptEditorMinLines
  const defaultMinLinesInput = formatPromptEditorMinLinesInput(defaultMinLines)
  const defaultMaxLines = DEFAULT_SYSTEM_SETTINGS.promptEditorMaxLines
  const defaultMaxLinesInput = formatPromptEditorMaxLinesInput(defaultMaxLines)
  const defaultShowLineNumbers = DEFAULT_SYSTEM_SETTINGS.showLineNumbers
  /** Reset is available only when the choice differs from the default. */
  const isNewPromptFocusResetDisabled = $derived(
    systemSettingsClientState.newPromptFocus === DEFAULT_SYSTEM_SETTINGS.newPromptFocus
  )
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'

  let settingsScrollContainerElement: HTMLElement | null = $state(null)
  let settingsScrollContainerHeightPx = $state(0)
  /** Whether the persisted scroll offset has been applied after the bottom spacer was sized. */
  let isScrollRestored = $state(false)

  /** Measures the complete section, including its heading. */
  const getSectionRect = (id: SettingsSectionId): DOMRect =>
    document.getElementById(`settings-section-${id}`)!.getBoundingClientRect()

  /** Switch cards halfway across the gap so the nearest section stays selected. */
  const updateCurrentSection = (container: HTMLElement): void => {
    /** Reading line in the same window coordinates as the two section edges. */
    const readingLinePx = container.getBoundingClientRect().top + container.clientHeight * READING_MIDLINE_RATIO
    /** Advance through adjacent sections until the next gap is below the reading line. */
    let current: SettingsSectionId = settingsSectionIds[0]
    for (const next of settingsSectionIds.slice(1)) {
      /** Halfway between the measured edges, including any wrapped rows. */
      const boundaryPx = (getSectionRect(current).bottom + getSectionRect(next).top) / 2
      if (readingLinePx < boundaryPx) break
      current = next
    }
    sidebarModeData.currentSectionId = current
  }

  /** Keep selection and the saved position in sync for both card clicks and manual scrolling. */
  const handleScroll = (event: Event): void => {
    /** Settings viewport that moved. */
    const container = event.currentTarget as HTMLElement
    updateCurrentSection(container)
    if (isScrollRestored) setSettingsScrollTopWithAutosave(container.scrollTop)
  }

  // Save immediately when an input loses focus to avoid delayed autosaves.
  const handleInputBlur = () => {
    void runIpcBestEffort(flushSystemSettingsAutosaves)
  }

  const resetSettingToDefault = async (
    defaultValue: string,
    setFormDataValue: (value: string) => void
  ): Promise<void> => {
    await runIpcBestEffort(async () => {
      setFormDataValue(defaultValue)
      await flushSystemSettingsAutosaves()
    })
  }

  const handleFontSizeReset = async () => {
    await resetSettingToDefault(defaultFontSizeInput, setSystemSettingsClientStateFontSizeInput)
  }

  const handleMinLinesReset = async () => {
    await resetSettingToDefault(
      defaultMinLinesInput,
      setSystemSettingsClientStatePromptEditorMinLinesInput
    )
  }

  const handleMaxLinesReset = async () => {
    await resetSettingToDefault(
      defaultMaxLinesInput,
      setSystemSettingsClientStatePromptEditorMaxLinesInput
    )
  }

  const updateShowLineNumbers = async (value: boolean) => {
    await runIpcBestEffort(async () => {
      setSystemSettingsClientStateShowLineNumbers(value)
      await flushSystemSettingsAutosaves()
    })
  }

  const handleShowLineNumbersToggle = async () => {
    await updateShowLineNumbers(!systemSettingsClientState.showLineNumbers)
  }

  const handleShowLineNumbersReset = async () => {
    await updateShowLineNumbers(defaultShowLineNumbers)
  }

  /** Saves a creation focus selection immediately, including resetting it to the default. */
  const updateNewPromptFocus = async (value: NewPromptFocus): Promise<void> => {
    await runIpcBestEffort(async () => {
      setSystemSettingsClientStateNewPromptFocus(value)
      await flushSystemSettingsAutosaves()
    })
  }

  /** Saves the automatic-update toggle or its default immediately. */
  const updateAutomaticUpdates = async (value: boolean): Promise<void> => {
    await runIpcBestEffort(async () => {
      setSystemSettingsClientStateAutomaticUpdates(value)
      await flushSystemSettingsAutosaves()
    })
  }

  /** Saves an update channel selection immediately, including resetting it to the default. */
  const updateUpdateChannel = async (value: UpdateChannel): Promise<void> => {
    await runIpcBestEffort(async () => {
      setSystemSettingsClientStateUpdateChannel(value)
      await flushSystemSettingsAutosaves()
    })
  }

  const validation = $derived(getSystemSettingsValidation(systemSettingsClientState))
  const displayFontSizeError = $derived(validation.fontSizeError)
  const displayMinLinesError = $derived(validation.minLinesError)
  const displayMaxLinesError = $derived(validation.maxLinesError)
  const isFontSizeResetDisabled = $derived(
    systemSettingsClientState.promptFontSizeInput === defaultFontSizeInput
  )
  const isMinLinesResetDisabled = $derived(
    systemSettingsClientState.promptEditorMinLinesInput === defaultMinLinesInput
  )
  const isMaxLinesResetDisabled = $derived(
    systemSettingsClientState.promptEditorMaxLinesInput === defaultMaxLinesInput
  )
  const isShowLineNumbersResetDisabled = $derived(
    systemSettingsClientState.showLineNumbers === defaultShowLineNumbers
  )

  // Side effect: flush unsaved system settings when leaving the settings screen.
  $effect(() => {
    return () => {
      void runIpcBestEffort(flushSystemSettingsAutosaves)
    }
  })

  // Size the bottom spacer and refresh the current section when the viewport changes.
  $effect(() => {
    const scrollContainerElement = settingsScrollContainerElement
    if (!scrollContainerElement) {
      return
    }

    settingsScrollContainerHeightPx = scrollContainerElement.clientHeight

    // Side effect: restore the persisted offset once the bottom spacer reflects the measured height.
    void tick().then(() => {
      if (isScrollRestored) return
      scrollContainerElement.scrollTop = getWindowUiState().settingsScrollTopPx
      updateCurrentSection(scrollContainerElement)
      isScrollRestored = true
    })

    const resizeObserver = new ResizeObserver(() => {
      settingsScrollContainerHeightPx = scrollContainerElement.clientHeight
      updateCurrentSection(scrollContainerElement)
    })

    resizeObserver.observe(scrollContainerElement)

    return () => {
      resizeObserver.disconnect()
    }
  })

  // Place the requested section like a prompt once the saved scroll position is restored.
  $effect(() => {
    /** Latest card activation, including repeated clicks on the same card. */
    const request = sidebarModeData.scrollRequests.pending
    const scrollContainerElement = settingsScrollContainerElement
    if (!request || !scrollContainerElement || !isScrollRestored) return

    sidebarModeData.scrollRequests.consume(request, (sectionId) => {
      /** Current target bounds relative to the window. */
      const section = getSectionRect(sectionId)
      /** Desired inset below the toolbar, reduced for tall sections. */
      const insetPx = getScrollTargetTopOffset(scrollContainerElement.clientHeight, section.height)
      scrollContainerElement.scrollTop += section.top - scrollContainerElement.getBoundingClientRect().top - insetPx
    })
  })
</script>

<section
  bind:this={settingsScrollContainerElement}
  class="flex min-h-0 flex-1 justify-center overflow-y-auto px-6 py-6"
  data-testid="settings-screen"
  onscroll={handleScroll}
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
      <CardHeading
        label="LLM Providers"
        icon={Bot}
        subtitle="Choose which language model providers Cthulhu Prompt can use."
      />
      <div class="flex flex-col gap-3">
        {#each llmProviders as provider (provider.id)}
          <LlmProviderCard {provider} installation={sidebarModeData.providers?.[provider.id]} />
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
        <ControlRow
          testId="editor-layout-font-size-row"
          label="Font Size"
          detail="Sets the base font size used inside the prompt editor."
        >
          {#snippet control()}
            <FloatingValidationMessage message={displayFontSizeError} textTestId="font-size-error">
              <NumericStepperInput
                data-testid="font-size-input"
                value={systemSettingsClientState.promptFontSizeInput}
                min={MIN_PROMPT_FONT_SIZE}
                max={MAX_PROMPT_FONT_SIZE}
                helperText="px"
                aria-label="Font size"
                aria-invalid={displayFontSizeError ? 'true' : undefined}
                decreaseLabel="Decrease font size"
                increaseLabel="Increase font size"
                onvaluechange={setSystemSettingsClientStateFontSizeInput}
                onblur={handleInputBlur}
              />
            </FloatingValidationMessage>
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={handleFontSizeReset}
              disabled={isFontSizeResetDisabled}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <ControlRow
          testId="editor-layout-new-prompt-focus-row"
          label="New Prompt Focus"
          detail="Choose which field receives focus when creating a prompt."
        >
          {#snippet control()}
            <SimpleSelectorButton
              size="large"
              label="New prompt focus"
              items={newPromptFocusItems}
              selectedItem={getNewPromptFocusItem(systemSettingsClientState.newPromptFocus)}
              showIcon
              testId="new-prompt-focus-selector"
              onselect={(item) => updateNewPromptFocus(item.id as NewPromptFocus)}
            />
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={() => updateNewPromptFocus(DEFAULT_SYSTEM_SETTINGS.newPromptFocus)}
              disabled={isNewPromptFocusResetDisabled}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <ControlRow
          testId="editor-layout-min-lines-row"
          label="Minimum Line Count"
          detail="Sets the minimum number of visible lines in prompt editors."
        >
          {#snippet control()}
            <FloatingValidationMessage message={displayMinLinesError} textTestId="min-lines-error">
              <NumericStepperInput
                data-testid="min-lines-input"
                value={systemSettingsClientState.promptEditorMinLinesInput}
                min={MIN_PROMPT_EDITOR_MIN_LINES}
                max={MAX_PROMPT_EDITOR_MIN_LINES}
                helperText="lines"
                aria-label="Minimum line count"
                aria-invalid={displayMinLinesError ? 'true' : undefined}
                decreaseLabel="Decrease minimum line count"
                increaseLabel="Increase minimum line count"
                onvaluechange={setSystemSettingsClientStatePromptEditorMinLinesInput}
                onblur={handleInputBlur}
              />
            </FloatingValidationMessage>
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={handleMinLinesReset}
              disabled={isMinLinesResetDisabled}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <ControlRow
          testId="editor-layout-max-lines-row"
          label="Maximum Line Count"
          detail="Sets the maximum visible lines for the editor and its note."
        >
          {#snippet control()}
            <FloatingValidationMessage message={displayMaxLinesError} textTestId="max-lines-error">
              <NumericStepperInput
                data-testid="max-lines-input"
                value={systemSettingsClientState.promptEditorMaxLinesInput}
                min={MIN_PROMPT_EDITOR_MAX_LINES}
                max={MAX_PROMPT_EDITOR_MAX_LINES}
                helperText="lines"
                aria-label="Maximum line count"
                aria-invalid={displayMaxLinesError ? 'true' : undefined}
                decreaseLabel="Decrease maximum line count"
                increaseLabel="Increase maximum line count"
                onvaluechange={setSystemSettingsClientStatePromptEditorMaxLinesInput}
                onblur={handleInputBlur}
              />
            </FloatingValidationMessage>
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={handleMaxLinesReset}
              disabled={isMaxLinesResetDisabled}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <ControlRow
          testId="editor-layout-note-reserved-lines-row"
          label="Attached Note Reserved Lines"
          detail="Lines kept for the attached note, plus any the editor leaves unused."
        >
          {#snippet control()}
            <FloatingValidationMessage message={validation.noteReservedLinesError} textTestId="note-reserved-lines-error">
              <NumericStepperInput
                data-testid="note-reserved-lines-input"
                value={systemSettingsClientState.attachedNoteReservedLinesInput}
                min={MIN_ATTACHED_NOTE_RESERVED_LINES}
                max={MAX_ATTACHED_NOTE_RESERVED_LINES}
                helperText="lines"
                aria-label="Attached note reserved lines"
                aria-invalid={validation.noteReservedLinesError ? 'true' : undefined}
                decreaseLabel="Decrease attached note reserved lines"
                increaseLabel="Increase attached note reserved lines"
                onvaluechange={setSystemSettingsClientStateAttachedNoteReservedLinesInput}
                onblur={handleInputBlur}
              />
            </FloatingValidationMessage>
          {/snippet}
          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={() => resetSettingToDefault(String(DEFAULT_SYSTEM_SETTINGS.attachedNoteReservedLines), setSystemSettingsClientStateAttachedNoteReservedLinesInput)}
              disabled={systemSettingsClientState.attachedNoteReservedLinesInput === String(DEFAULT_SYSTEM_SETTINGS.attachedNoteReservedLines)}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <ControlRow
          testId="editor-layout-line-numbers-row"
          label="Show Line Numbers"
          detail="Display line numbers beside prompt text for easier review."
        >
          {#snippet control()}
            <ToggleButton
              testId="show-line-numbers-toggle"
              pressed={systemSettingsClientState.showLineNumbers}
              onclick={handleShowLineNumbersToggle}
            />
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={handleShowLineNumbersReset}
              disabled={isShowLineNumbersResetDisabled}
            />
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

        <!-- Persist automatic update discovery alongside the other system settings. -->
        <ControlRow
          testId="about-automatic-updates-row"
          label="Automatic Updates"
          detail="Automatically download app updates and check for updates to enabled, installed providers."
        >
          {#snippet control()}
            <ToggleButton
              testId="automatic-updates-toggle"
              pressed={systemSettingsClientState.automaticUpdates}
              onclick={() => updateAutomaticUpdates(!systemSettingsClientState.automaticUpdates)}
            />
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={() => updateAutomaticUpdates(DEFAULT_SYSTEM_SETTINGS.automaticUpdates)}
              disabled={systemSettingsClientState.automaticUpdates === DEFAULT_SYSTEM_SETTINGS.automaticUpdates}
            />
          {/snippet}
        </ControlRow>

        <Separator />

        <!-- Choose whether update checks follow stable releases only or also prereleases. -->
        <ControlRow
          testId="about-update-channel-row"
          label="Update Channel"
          detail="Choose which Cthulhu Prompt releases to check for."
        >
          {#snippet control()}
            <SimpleSelectorButton
              size="large"
              label="Update channel"
              items={updateChannelItems}
              selectedItem={getUpdateChannelItem(systemSettingsClientState.updateChannel)}
              showIcon
              testId="update-channel-selector"
              onselect={(item) => updateUpdateChannel(item.id as UpdateChannel)}
            />
          {/snippet}

          {#snippet actions()}
            <Button
              icon={RefreshCcw}
              text="Reset"
              appearance="outline"
              onclick={() => updateUpdateChannel(DEFAULT_SYSTEM_SETTINGS.updateChannel)}
              disabled={systemSettingsClientState.updateChannel === DEFAULT_SYSTEM_SETTINGS.updateChannel}
            />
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

    <BottomSpacer scrollContainerHeightPx={settingsScrollContainerHeightPx} />
  </div>
</section>
