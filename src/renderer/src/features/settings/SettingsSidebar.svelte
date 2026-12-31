<script lang="ts">
  import { ChevronRight, Folder, FolderOpen } from '@lucide/svelte'
  import { getSystemSettingsContext } from '@renderer/app/systemSettingsContext'
  import OptionCardFrame from '@renderer/common/cthulhu-ui/selectors/OptionCardFrame.svelte'
  import type { SettingsSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import { getProviderStatus, llmProviders } from './llmProviders'
  import { appVersionLabel, getNewPromptFocusItem, getUpdateChannelItem } from './settingsOptions'

  /** Section navigation and read-only summaries below the shared toolbar. */
  let { modeData }: { modeData: SettingsSidebarModeData } = $props()

  /** The same validated settings used by the editors, including valid edits awaiting autosave. */
  const settings = getSystemSettingsContext()
  /** Keep summary values in screen order as the applied settings change. */
  const sections = $derived([
    {
      id: 'llm-providers',
      label: 'LLM Providers',
      rows: llmProviders.map(({ id, name }) => [
        name, getProviderStatus(settings.providerEnabled[id], modeData.providerState(id)).text
      ] as const)
    },
    {
      id: 'editor-layout',
      label: 'Editor & Layout',
      rows: [
        ['Font Size', `${settings.promptFontSize} px`],
        ['New Prompt Focus', getNewPromptFocusItem(settings.newPromptFocus).label],
        ['Minimum Line Count', settings.promptEditorMinLines],
        ['Maximum Line Count', settings.promptEditorMaxLines],
        ['Attached Note Reserved Lines', settings.attachedNoteReservedLines],
        ['Show Line Numbers', settings.showLineNumbers ? 'On' : 'Off']
      ]
    },
    {
      id: 'about',
      label: 'About',
      rows: [
        ['Report an Issue', 'GitHub'],
        ['Automatic Updates', settings.automaticUpdates ? 'On' : 'Off'],
        ['Update Channel', getUpdateChannelItem(settings.updateChannel).label],
        ['Current Version', appVersionLabel]
      ]
    }
  ] as const)
</script>

<nav aria-label="Settings sections" class="flex min-h-0 flex-col gap-2 overflow-y-auto px-2 py-2.5">
  {#each sections as section (section.id)}
    <!-- The current section uses the open folder and neutral selection styling. -->
    {@const current = modeData.currentSectionId === section.id}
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
      onclick={() => modeData.scrollRequests.request(section.id)}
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

<style>
  /* Each branch meets its label halfway down, including when the label wraps. */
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
</style>
