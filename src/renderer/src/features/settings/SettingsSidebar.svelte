<script lang="ts">
  import { ArrowUpToLine, ChevronsDownUp, ChevronsUpDown } from '@lucide/svelte'
  import PromptTreeCategoryRow from '@renderer/features/prompt-tree/PromptTreeCategoryRow.svelte'
  import PromptTreePromptRow from '@renderer/features/prompt-tree/PromptTreePromptRow.svelte'
  import SidebarButtonBar from '@renderer/features/sidebar/SidebarButtonBar.svelte'
  import SidebarButtonBarButton from '@renderer/features/sidebar/SidebarButtonBarButton.svelte'
  import type { SettingsSidebarModeData } from '@renderer/features/sidebar/sidebarModes.svelte.ts'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import { settingsTreeSections } from './settingsTreeSections'

  /** Settings tree and navigation controls below the shared toolbar. */
  let { modeData }: {
    /** Settings mode state shared with the settings screen. */
    modeData: SettingsSidebarModeData
  } = $props()

  /** Label for the button that expands every section once all are collapsed, and collapses them otherwise. */
  const sectionExpansionActionLabel = $derived(
    modeData.areAllSectionsCollapsed ? 'Expand All Sections' : 'Collapse All Sections'
  )
</script>

<SidebarButtonBar>
  <SidebarButtonBarButton
    icon={ArrowUpToLine}
    label="Go to Top"
    testId="settings-sidebar-go-to-top-button"
    onclick={modeData.goToTop}
  />
  <SidebarButtonBarButton
    icon={modeData.areAllSectionsCollapsed ? ChevronsUpDown : ChevronsDownUp}
    label={sectionExpansionActionLabel}
    testId="settings-sidebar-toggle-all-sections-button"
    onclick={() => modeData.setAllSectionsExpanded(modeData.areAllSectionsCollapsed)}
  />
</SidebarButtonBar>
<!-- Stands in for the top border the collection sidebar's first accordion header draws beneath its button bar. -->
<Separator data-testid="settings-sidebar-button-bar-separator" />

<div class="sidebarPromptTree min-h-0 flex-1 overflow-y-auto pb-4" data-testid="settings-tree">
  {#each settingsTreeSections as section (section.id)}
    {@const isExpanded = !modeData.collapsedSectionIds.includes(section.id)}
    <PromptTreeCategoryRow
      testIdGroup="settings"
      category={{ id: section.id, displayName: section.label }}
      isActive={modeData.selectedRowId === section.id}
      isDragging={false}
      isPromptDragActive={false}
      {isExpanded}
      openLabel="Open Section"
      onCategoryExpandedChange={modeData.setSectionExpanded}
      onCategoryOpen={modeData.selectRow}
    />
    {#if isExpanded}
      {#each section.rows as row, rowIndex (row.id)}
        <PromptTreePromptRow
          testId={`settings-tree-row-${row.id}`}
          collectionId={section.id}
          promptId={row.id}
          promptTitle={row.label}
          isActive={modeData.selectedRowId === row.id}
          isDragging={false}
          isPromptDragActive={false}
          indentCount={1}
          isLastRow={rowIndex === section.rows.length - 1}
          onPromptSelect={(_sectionId, rowId) => modeData.selectRow(rowId)}
        />
      {/each}
    {/if}
  {/each}
</div>
