<script lang="ts">
  import {
    ChevronRight, ExternalLink, FlaskConical, Folder, FolderOpen, Info, RefreshCcw,
    Settings, ShieldCheck, TextCursorInput, Type
  } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import LinkButton from '@renderer/common/cthulhu-ui/buttons/LinkButton.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import ControlRow from '@renderer/common/cthulhu-ui/forms/ControlRow.svelte'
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
    id: string
    label: string
    detail: string
    unit: string
    min: number
    max: number
  }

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

  const settings: MockSettings = {
    ...defaultSettings,
    fontSize: '18',
    minLines: '4',
    newPromptFocus: 'title',
    updateChannel: 'prerelease'
  }
  const appVersionLabel = 'v0.0.46'
  const githubIssuesUrl = 'https://github.com/coxthulhu/Cthulhu-Prompt/issues'

  const numericSettings: Record<NumericSettingKey, NumericSetting> = {
    fontSize: {
      id: 'font-size', label: 'Font Size', detail: 'Sets the base font size used inside the prompt editor.',
      unit: 'px', min: 10, max: 32
    },
    minLines: {
      id: 'min-lines', label: 'Minimum Line Count', detail: 'Sets the minimum number of visible lines in prompt editors.',
      unit: 'lines', min: 2, max: 10
    },
    maxLines: {
      id: 'max-lines', label: 'Maximum Line Count', detail: 'Sets the maximum visible lines for the editor and its note.',
      unit: 'lines', min: 10, max: 40
    },
    noteReservedLines: {
      id: 'note-reserved-lines', label: 'Attached Note Reserved Lines',
      detail: 'Lines kept for the attached note, plus any the editor leaves unused.',
      unit: 'lines', min: 1, max: 20
    }
  }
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

  const focus = newPromptFocusItems.find((item) => item.id === settings.newPromptFocus)!
  const channel = updateChannelItems.find((item) => item.id === settings.updateChannel)!
  const sections = [
    {
      label: 'Editor & Layout',
      rows: [
        { label: numericSettings.fontSize.label, value: `${settings.fontSize} px` },
        { label: 'New Prompt Focus', value: focus.label },
        { label: numericSettings.minLines.label, value: settings.minLines },
        { label: numericSettings.maxLines.label, value: settings.maxLines },
        { label: numericSettings.noteReservedLines.label, value: settings.noteReservedLines },
        { label: 'Show Line Numbers', value: settings.showLineNumbers ? 'On' : 'Off' }
      ]
    },
    {
      label: 'About',
      rows: [
        { label: 'Report an Issue', value: 'GitHub' },
        { label: 'Automatic Updates', value: settings.automaticUpdates ? 'On' : 'Off' },
        { label: 'Update Channel', value: channel.label },
        { label: 'Current Version', value: appVersionLabel }
      ]
    }
  ]

  // Let the preview switch the selected card without changing application settings.
  let selectedSection = $state(sections[0].label)
</script>

{#snippet resetButton(key: keyof MockSettings)}
  <Button icon={RefreshCcw} text="Reset" appearance="outline" disabled={settings[key] === defaultSettings[key]} />
{/snippet}

{#snippet numericSettingRow(key: NumericSettingKey)}
  {@const setting = numericSettings[key]}
  <ControlRow testId={`editor-layout-${setting.id}-row`} label={setting.label} detail={setting.detail}>
    {#snippet control()}
      <NumericStepperInput
        value={settings[key]}
        min={setting.min}
        max={setting.max}
        helperText={setting.unit}
        aria-label={setting.label}
      />
    {/snippet}
    {#snippet actions()}
      {@render resetButton(key)}
    {/snippet}
  </ControlRow>
{/snippet}

<div class="font-sans" style="display: flex; height: 100%; min-height: 640px; color: var(--foreground);">
  <aside
    style="
      position: relative; display: flex; flex-direction: column; flex: 0 0 275px; min-height: 0;
      background: var(--app-chrome-surface); border-right: 1px solid var(--ui-neutral-hover-border);
      border-top: 1px solid var(--ui-neutral-hover-border); user-select: none;
    "
  >
    <header
      class="text-sm leading-4.5 font-semibold"
      style="display: flex; align-items: center; gap: 8px; min-height: 35px; padding: 0 12px; color: var(--ui-normal-text);"
    >
      <Settings size={16} color="var(--ui-hoverable-icon-glyph)" aria-hidden="true" />
      <h2>System Settings</h2>
    </header>
    <Separator />

    <nav
      aria-label="Settings sections"
      style="display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow-y: auto; padding: 10px 8px;"
    >
      {#each sections as section (section.label)}
        {@const current = selectedSection === section.label}
        <OptionCardFrame
          label={section.label}
          icon={current ? FolderOpen : Folder}
          size="compact"
          selectionVariant="neutral"
          class="shrink-0 cursor-pointer"
          aria-label={section.label}
          aria-current={current ? 'location' : undefined}
          onclick={() => { selectedSection = section.label }}
        >
          {#snippet trailing()}
            <ChevronRight size={16} aria-hidden="true" />
          {/snippet}

          <span
            class="grid items-center px-2.5 py-2 text-xs leading-4.5"
            style="grid-template-columns: 26px minmax(0, 1fr) auto; --guide: var(--ui-neutral-emphasis-border);"
          >
            {#each section.rows as row, index (row.label)}
              <span aria-hidden="true" style="position: relative; align-self: stretch; margin-left: 9px;">
                <span
                  style="position: absolute; top: 0; left: 0; border-left: 1px solid var(--guide);"
                  style:bottom={index === section.rows.length - 1 ? '50%' : '0'}
                ></span>
                <span style="position: absolute; top: 50%; left: 0; width: 10px; border-top: 1px solid var(--guide);"></span>
              </span>
              <span style="color: var(--ui-secondary-text);">{row.label}</span>
              <span class="pl-1.5 text-right tabular-nums" style="color: var(--ui-muted-text);">
                {row.value}
              </span>
            {/each}
          </span>
        </OptionCardFrame>
      {/each}
    </nav>
    <ResizeSash orientation="vertical" label="Resize sidebar" />
  </aside>

  <div style="display: flex; flex: 1; min-width: 0; min-height: 0; overflow: clip; border-top: 1px solid var(--ui-neutral-hover-border);">
    <main class="flex min-w-0 flex-1 justify-center overflow-y-auto px-6 py-6" data-testid="settings-screen">
      <div inert class="flex w-full max-w-4xl flex-col gap-4 self-start">
        <PageHeader
          icon={Settings}
          title="System Settings"
          subtitle="System-wide settings stored locally on your machine."
          class="mb-5"
        />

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
                  class="h-10!"
                  label="New prompt focus"
                  items={newPromptFocusItems}
                  selectedItem={focus}
                  showIcon
                  testId="new-prompt-focus-selector"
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
                  text="Open GitHub Issues"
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
                  class="h-10!"
                  label="Update channel"
                  items={updateChannelItems}
                  selectedItem={channel}
                  showIcon
                  testId="update-channel-selector"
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
      </div>
    </main>
  </div>
</div>
