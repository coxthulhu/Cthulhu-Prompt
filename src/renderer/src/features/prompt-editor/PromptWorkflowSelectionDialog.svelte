<script module lang="ts">
  /** Set Workflow stages a choice for confirmation; Copy with Workflow sets and copies the clicked choice. */
  export type WorkflowDialogMode = 'set-workflow' | 'copy-with-workflow'
</script>

<script lang="ts">
  import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
  import { PromptWorkflowStatus } from '@shared/domain/prompt-workflow/PromptWorkflow'
  import { NO_WORKFLOW_LABEL } from '@renderer/common/emptyStateText'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { SvelteSet } from 'svelte/reactivity'
  import { Ban, Check, Copy, FolderOpen, Layers } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import { type PromptWorkflowReference } from '@shared/domain/prompt/Prompt'
  import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
  import type { Category } from '@shared/domain/category/Category'
  import { getPromptDisplayTitle } from '@shared/domain/prompt/promptFallbackTitle'
  import PromptTreeCategoryRow from '@renderer/features/prompt-tree/PromptTreeCategoryRow.svelte'
  import PromptTreePromptRow from '@renderer/features/prompt-tree/PromptTreePromptRow.svelte'
  import SvelteVirtualWindow from '@renderer/common/virtual-window/SvelteVirtualWindow.svelte'
  import {
    defineVirtualWindowRowRegistry,
    type VirtualWindowItem,
    type VirtualWindowRowComponentProps
  } from '@renderer/common/virtual-window/virtualWindowTypes'
  import { hasPromptTextToken } from './promptWorkflowEngine'
  import { getMarkdownContentCategoryOrder } from '@shared/domain/markdown-content/MarkdownContent'

  // Virtual rows used to render complete collection cards and their category entries.
  type WorkflowDialogRow =
    | {
        kind: 'base-collection-header'
        collection: PromptCollection
        workflowCount: number
      }
    | {
        kind: 'base-collection-header-spacer'
        collectionId: string
      }
    | {
        kind: 'category'
        category: Category
        indentCount: number
        endsVisibleBranch: boolean
      }
    | {
        kind: 'workflow'
        collectionId: string
        workflowId: string
        indentCount: number
        isLastRow: boolean
      }
    | {
        kind: 'base-collection-footer'
        collectionId: string
      }

  // Props received by a virtualized base-collection header snippet.
  type BaseCollectionHeaderRowProps = VirtualWindowRowComponentProps<
    Extract<WorkflowDialogRow, { kind: 'base-collection-header' }>
  >

  // Props received by the spacing row between a base-collection header and its content.
  type BaseCollectionHeaderSpacerRowProps = VirtualWindowRowComponentProps<
    Extract<WorkflowDialogRow, { kind: 'base-collection-header-spacer' }>
  >

  // Props received by a virtualized category snippet.
  type CategoryRowProps = VirtualWindowRowComponentProps<
    Extract<WorkflowDialogRow, { kind: 'category' }>
  >

  // Props received by a virtualized workflow-option snippet.
  type WorkflowRowProps = VirtualWindowRowComponentProps<
    Extract<WorkflowDialogRow, { kind: 'workflow' }>
  >

  // Props received by a virtualized base-collection footer snippet.
  type BaseCollectionFooterRowProps = VirtualWindowRowComponentProps<
    Extract<WorkflowDialogRow, { kind: 'base-collection-footer' }>
  >

  // Public inputs and ordered-selection callback for the two dialog variants.
  type Props = {
    open?: boolean
    libraryId: string | null
    /** Identifies the item being copied in the picker instructions. */
    itemLabel: 'task' | 'routine'
    selectedWorkflows?: PromptWorkflowReference[] | null
    mode?: WorkflowDialogMode
    onselect: (workflows: PromptWorkflowReference[] | null) => void | Promise<void>
    /** Applies a choice and copies the composed prompt from either dialog mode. */
    onselectandcopy: (workflows: PromptWorkflowReference[] | null) => void | Promise<void>
  }

  let {
    open = $bindable(false),
    libraryId,
    itemLabel,
    selectedWorkflows,
    mode = 'set-workflow',
    onselect,
    onselectandcopy
  }: Props = $props()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  // Reactive libraries determine which workflow collections appear in the dialog.
  const libraryQuery = liveCollections.libraries
  // Reactive collections provide the complete workflow-category hierarchy.
  const promptCollectionQuery = liveCollections.promptCollections
  // Reactive authoritative workflows keep picker titles and token eligibility current.
  const promptWorkflowQuery = liveCollections.promptWorkflows
  // Reactive category metadata supplies category rows inside each workflow collection.
  const categoryQuery = liveCollections.categories
  // Collection expansion is local to one opening of the dialog.
  /** Category IDs collapsed within the workflow picker. */
  const collapsedCategoryIds = new SvelteSet<string>()
  // Ordered available IDs stage full-dialog edits until confirmation.
  let stagedWorkflowIds = $state<string[]>([])
  // Tracks the opening edge so staging is initialized exactly once per opening.
  let wasOpen = $state(false)
  /** Distinguishes confirming an existing hidden selection from choosing a replacement. */
  let selectionChanged = $state(false)
  /** Archived references retained invisibly until an explicit choice replaces them. */
  const hasArchivedSelection = $derived((selectedWorkflows ?? []).some((reference) =>
    promptWorkflowQuery.data.some((workflow) => workflow.id === reference.id && workflow.status === PromptWorkflowStatus.Archived)))
  // Calculated virtual row extent lets short workflow collections size the dialog to their content.
  let workflowTreeContentHeightPx = $state(0)

  // Library currently supplying the workflow collections.
  const selectedLibrary = $derived(
    libraryQuery.data.find((library) => library.id === libraryId) ?? null
  )
  // Constant-time collection lookup used while flattening the hierarchy into rows.
  const promptCollectionById = $derived.by(() =>
    Object.fromEntries(promptCollectionQuery.data.map((collection) => [collection.id, collection]))
  )
  // Constant-time category lookup resolves CategoryOrder groups into display rows.
  const categoryById = $derived.by(() =>
    Object.fromEntries(categoryQuery.data.map((category) => [category.id, category]))
  )
  // Titles for workflows that can actually wrap prompt text.
  const workflowTitleById = $derived.by(() =>
    Object.fromEntries(
      promptWorkflowQuery.data.flatMap((workflow) =>
        workflow.status !== PromptWorkflowStatus.Archived && workflow.loadingState === 'full' && hasPromptTextToken(workflow.workflowText)
          ? [[workflow.id, getPromptDisplayTitle(workflow)] as const]
          : []
      )
    )
  )
  // Recursive usable-workflow totals drive both collection visibility and header summaries.
  const availableWorkflowCountByCollectionId = $derived.by(() => {
    const counts: Record<string, number> = {}

    const countAvailableWorkflows = (collection: PromptCollection): number => {
      if (counts[collection.id] !== undefined) return counts[collection.id]

      const count = getMarkdownContentCategoryOrder(collection).categories
        .flatMap((group) => group.entries)
        .reduce(
          (total, entry) =>
            total + (entry.kind === 'workflow' && workflowTitleById[entry.id] ? 1 : 0),
          0
        )
      counts[collection.id] = count
      return count
    }

    for (const collection of promptCollectionQuery.data) {
      if (collection.kind === 'workflow') countAvailableWorkflows(collection)
    }
    return counts
  })
  // workflow collections with usable descendants retain library ordering.
  const workflowCollections = $derived.by(() =>
    (selectedLibrary ? getLibraryCollectionEntries(selectedLibrary) : []).flatMap((entry) => {
      const collection = promptCollectionById[entry.id]
      return collection?.kind === 'workflow' && availableWorkflowCountByCollectionId[collection.id] > 0
        ? [collection]
        : []
    })
  )
  // Dialog icon matches the editor button that opened it.
  const dialogIcon = $derived(mode === 'copy-with-workflow' ? CopyLayersIcon : Layers)
  // Title used for display and the accessible dialog name.
  const dialogTitle = $derived(mode === 'copy-with-workflow' ? 'Copy with Workflow' : 'Set Workflow')
  // Subtitle explains whether selection is staged or immediate.
  const dialogSubtitle = $derived(
    mode === 'copy-with-workflow'
      ? `Click a workflow to set it and copy this ${itemLabel}.`
      : `Choose one workflow, or use the ${itemLabel} exactly as written. Double-click an option to set it and copy the ${itemLabel}.`
  )
  // Shared row control switches from single-choice markers to copy glyphs in Copy with Workflow.
  const selectionControl = $derived(mode === 'copy-with-workflow' ? 'copy' : 'radio')

  // Keeps only the first occurrence of each currently available workflow ID.
  const normalizeWorkflowIds = (workflowIds: Iterable<string>): string[] => {
    const normalizedIds: string[] = []
    const seenIds = new SvelteSet<string>()
    for (const workflowId of workflowIds) {
      if (seenIds.has(workflowId) || !workflowTitleById[workflowId]) continue
      seenIds.add(workflowId)
      normalizedIds.push(workflowId)
    }
    return normalizedIds
  }

  // Staged selection projected against the workflows currently available in the workflow collections.
  const normalizedStagedWorkflowIds = $derived(normalizeWorkflowIds(stagedWorkflowIds))
  // The no-workflow row is the active choice only while setting a workflow with nothing staged.
  const isNoWorkflowActive = $derived(
    mode === 'set-workflow' &&
      normalizedStagedWorkflowIds.length === 0 &&
      (!hasArchivedSelection || selectionChanged)
  )

  // Side effect: every dialog opening expands collections and initializes independent staging.
  $effect(() => {
    if (open && !wasOpen) {
      collapsedCategoryIds.clear()
      selectionChanged = false
      stagedWorkflowIds =
        mode === 'set-workflow' && !hasArchivedSelection
          ? normalizeWorkflowIds((selectedWorkflows ?? []).map((workflow) => workflow.id)).slice(
              0,
              1
            )
          : []
    }
    wasOpen = open
  })

  // Reports whether one workflow category is expanded.
  /** Returns whether a workflow category is expanded. */
  const getCategoryExpanded = (categoryId: string): boolean =>
    !collapsedCategoryIds.has(categoryId)

  // Updates local expansion without changing prompt-tree persistence.
  /** Updates workflow category expansion without affecting prompt collections. */
  const handleCategoryExpandedChange = (categoryId: string, isExpanded: boolean): void => {
    if (isExpanded) collapsedCategoryIds.delete(categoryId)
    else collapsedCategoryIds.add(categoryId)
  }

  // Filters one category group to usable workflow drafts.
  const getAvailableEntries = (collection: PromptCollection, categoryId: string | null) =>
    getMarkdownContentCategoryOrder(collection).categories
      .find((group) => group.categoryId === categoryId)
      ?.entries.filter(
        (entry) => entry.kind === 'workflow' && Boolean(workflowTitleById[entry.id])
      ) ?? []

  /** Copies with the chosen workflow, or no workflows, and closes the selector. */
  const handleSelectAndCopy = (workflowId: string | null): void => {
    void onselectandcopy(workflowId === null ? null : [{ id: workflowId }])
    open = false
  }

  // Copies with the clicked workflow immediately or replaces the staged single selection.
  const handleWorkflowSelect = (workflowId: string): void => {
    if (mode === 'copy-with-workflow') {
      handleSelectAndCopy(workflowId)
      return
    }

    selectionChanged = true
    stagedWorkflowIds = [workflowId]
  }

  // Selects the explicit no-workflow option, copying immediately only in Copy with Workflow.
  const handleNoWorkflowSelect = (): void => {
    if (mode === 'copy-with-workflow') {
      handleSelectAndCopy(null)
      return
    }

    selectionChanged = true
    stagedWorkflowIds = []
  }

  // Persists the normalized staged selection and closes the full dialog.
  const handleConfirm = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      open = false
      return
    }
    const workflows = normalizedStagedWorkflowIds.map((id) => ({ id }))
    void onselect(workflows.length > 0 ? workflows : null)
    open = false
  }

  /** Copies with the staged choice, or the unchanged hidden archived selection, and closes the full dialog. */
  const handleConfirmAndCopy = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      void onselectandcopy(selectedWorkflows ?? null)
      open = false
      return
    }
    handleSelectAndCopy(normalizedStagedWorkflowIds[0] ?? null)
  }

  // Complete virtual row stream including card headers, bordered gutters, and footer caps.
  const virtualItems = $derived.by((): VirtualWindowItem<WorkflowDialogRow>[] => {
    const items: VirtualWindowItem<WorkflowDialogRow>[] = []

    for (const collection of workflowCollections) {
      items.push({
        id: `${collection.id}:header`,
        row: {
          kind: 'base-collection-header',
          collection: collection,
          workflowCount: availableWorkflowCountByCollectionId[collection.id]
        }
      })
      items.push({
        id: `${collection.id}:header-spacer`,
        row: { kind: 'base-collection-header-spacer', collectionId: collection.id }
      })

      const uncategorizedEntries = getAvailableEntries(collection, null)
      for (const [entryIndex, entry] of uncategorizedEntries.entries()) {
        items.push({
          id: `${collection.id}:workflow:${entry.id}`,
          row: {
            kind: 'workflow',
            collectionId: collection.id,
            workflowId: entry.id,
            indentCount: 0,
            isLastRow: entryIndex === uncategorizedEntries.length - 1
          }
        })
      }

      for (const [groupIndex, group] of getMarkdownContentCategoryOrder(collection).categories.slice(1).entries()) {
        if (!group.categoryId) continue
        const category = categoryById[group.categoryId]
        const categoryEntries = getAvailableEntries(collection, group.categoryId)
        if (!category || categoryEntries.length === 0) continue
        const isExpanded = getCategoryExpanded(category.id)
        items.push({
          id: `${category.id}:category`,
          row: {
            kind: 'category',
            category,
            indentCount: 0,
            endsVisibleBranch:
              groupIndex === getMarkdownContentCategoryOrder(collection).categories.length - 2 &&
              (!isExpanded || categoryEntries.length === 0)
          }
        })
        if (!isExpanded) continue
        for (const [entryIndex, entry] of categoryEntries.entries()) {
          items.push({
            id: `${category.id}:workflow:${entry.id}`,
            row: {
              kind: 'workflow',
              collectionId: collection.id,
              workflowId: entry.id,
              indentCount: 1,
              isLastRow: entryIndex === categoryEntries.length - 1
            }
          })
        }
      }

      items.push({
        id: `${collection.id}:footer`,
        row: { kind: 'base-collection-footer', collectionId: collection.id }
      })
    }

    return items
  })

  // Fixed-height registry lets all base-collection structure participate in virtualization.
  const rowRegistry = defineVirtualWindowRowRegistry<WorkflowDialogRow>({
    'base-collection-header': {
      estimateHeight: () => 51,
      snippet: baseCollectionHeaderRow
    },
    'base-collection-header-spacer': {
      estimateHeight: () => 6,
      snippet: baseCollectionHeaderSpacerRow
    },
    category: {
      estimateHeight: () => 32,
      snippet: categoryRow
    },
    workflow: {
      estimateHeight: () => 32,
      snippet: workflowRow
    },
    'base-collection-footer': {
      estimateHeight: () => 18,
      snippet: baseCollectionFooterRow
    }
  })
</script>

<Dialog
  bind:open
  class="promptWorkflowSelectionDialog w-full max-w-[580px]"
  icon={dialogIcon}
  title={dialogTitle}
  subtitle={dialogSubtitle}
  submitText="Set Workflow"
  submitIcon={Check}
  submitTestId="prompt-workflow-confirm-button"
  showSubmitButton={mode === 'set-workflow'}
  onsubmit={handleConfirm}
>
  {#snippet secondaryActions()}
    {#if mode === 'set-workflow'}
      <Button
        icon={Copy}
        text="Set Workflow and Copy"
        testId="prompt-workflow-confirm-and-copy-button"
        onclick={handleConfirmAndCopy}
      />
    {/if}
  {/snippet}
  <!-- Picker rows suppress native text highlighting during double-click selection. -->
  <div class="prompt-workflow-selection-body select-none" data-mode={mode}>
    <div class="prompt-workflow-no-workflow-panel">
      <button
        type="button"
        class="prompt-workflow-no-workflow-option"
        data-row-state={isNoWorkflowActive ? 'active' : 'idle'}
        aria-pressed={mode === 'set-workflow' ? isNoWorkflowActive : undefined}
        data-testid="prompt-workflow-option-none"
        onclick={handleNoWorkflowSelect}
        ondblclick={mode === 'set-workflow' ? () => handleSelectAndCopy(null) : undefined}
      >
        <IconCell icon={Ban} variant="standard" class="prompt-workflow-no-workflow-icon" />
        <span class="prompt-workflow-no-workflow-copy">
          <strong class="text-sm font-semibold">{NO_WORKFLOW_LABEL}</strong>
          <small class="text-xs">Use the {itemLabel} exactly as written</small>
        </span>
        <SelectionIndicator
          control={selectionControl}
          checked={isNoWorkflowActive}
          class="prompt-workflow-no-workflow-control"
        />
      </button>
    </div>

    <div class="prompt-workflow-tree-label">
      <span class="text-base">Workflow Collections</span>
    </div>
    <Separator class="mb-2" />

    <div
      class="prompt-workflow-selection-tree sidebarPromptTree"
      style={`--workflow-tree-content-height:${workflowTreeContentHeightPx}px;`}
    >
      <SvelteVirtualWindow
        items={virtualItems}
        {rowRegistry}
        bind:contentHeightPx={workflowTreeContentHeightPx}
        leftScrollPaddingPx={0}
        rightScrollPaddingPx={4}
        testId="prompt-workflow-selection-tree"
        spacerTestId="prompt-workflow-selection-tree-spacer"
      />
    </div>
  </div>
</Dialog>

{#snippet baseCollectionHeaderRow({ row }: BaseCollectionHeaderRowProps)}
  <div
    class="prompt-workflow-base-collection-header"
    data-testid={`prompt-workflow-base-collection-header-${row.collection.id}`}
  >
    <IconCell icon={FolderOpen} variant="standard" class="prompt-workflow-base-collection-icon" />
    <span class="prompt-workflow-base-collection-copy">
      <span class="prompt-workflow-base-collection-name truncate text-sm">{row.collection.displayName}</span>
      <span class="prompt-workflow-base-collection-count text-xs">{row.workflowCount} {row.workflowCount === 1 ? 'workflow' : 'workflows'}</span>
    </span>
  </div>
{/snippet}

{#snippet baseCollectionHeaderSpacerRow({ row }: BaseCollectionHeaderSpacerRowProps)}
  <div
    class="prompt-workflow-base-collection-header-spacer"
    data-testid={`prompt-workflow-base-collection-header-spacer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

{#snippet categoryRow({ row }: CategoryRowProps)}
  <div class="prompt-workflow-base-collection-content-row">
    <PromptTreeCategoryRow
      category={row.category}
      isActive={false}
      isDragging={false}
      isPromptDragActive={false}
      isExpanded={getCategoryExpanded(row.category.id)}
      indentCount={row.indentCount}
      endsVisibleBranch={row.endsVisibleBranch}
      showActions={false}
      roundedCorners
      onCategoryExpandedChange={handleCategoryExpandedChange}
      onCategoryOpen={() => {}}
    />
  </div>
{/snippet}

{#snippet workflowRow({ row }: WorkflowRowProps)}
  <div class="prompt-workflow-base-collection-content-row">
    <PromptTreePromptRow
      collectionId={row.collectionId}
      promptId={row.workflowId}
      promptTitle={workflowTitleById[row.workflowId]!}
      isActive={mode === 'set-workflow' && normalizedStagedWorkflowIds.includes(row.workflowId)}
      isDragging={false}
      isPromptDragActive={false}
      indentCount={row.indentCount}
      isLastRow={row.isLastRow}
      {selectionControl}
      onPromptSelect={(_collectionId, workflowId) => handleWorkflowSelect(workflowId)}
      onPromptDoubleClick={mode === 'set-workflow'
        ? (_collectionId, workflowId) => handleSelectAndCopy(workflowId)
        : undefined}
    />
  </div>
{/snippet}

{#snippet baseCollectionFooterRow({ row }: BaseCollectionFooterRowProps)}
  <div
    class="prompt-workflow-base-collection-footer"
    data-testid={`prompt-workflow-base-collection-footer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

<style>
  :global(.promptWorkflowSelectionDialog) {
    min-height: 0;
  }

  .prompt-workflow-selection-body {
    min-width: 0;
    padding-top: 14px;
  }

  /* Copy with Workflow options set and copy immediately, so the dialog keeps the pointer there; Set Workflow options use
     the arrow because choosing the selected option again does nothing. */
  .prompt-workflow-selection-body[data-mode='copy-with-workflow']
    :is(
      .prompt-workflow-no-workflow-option,
      :global(.sidebarPromptTreeSettingsButton),
      :global(.sidebarPromptTreeToggleButton)
    ) {
    cursor: pointer;
  }

  .prompt-workflow-no-workflow-panel {
    margin-bottom: 15px;
  }

  .prompt-workflow-no-workflow-option {
    align-items: center;
    border: 1px solid var(--ui-neutral-normal-border);
    border-radius: var(--cthulhu-ui-radius-control);
    color: var(--ui-hoverable-text);
    display: grid;
    gap: 11px;
    grid-template-columns: 34px minmax(0, 1fr) 20px;
    height: 54px;
    padding: 0 13px 0 10px;
    text-align: left;
    transition:
      background-color var(--ui-animation-duration-fast) ease-out,
      color var(--ui-animation-duration-fast) ease-out;
    width: 100%;
  }

  .prompt-workflow-no-workflow-option:hover {
    background: var(--ui-neutral-subtle-action-hover-fill);
    color: var(--ui-normal-text);
  }

  /* Choosing the selected option again does nothing, so it keeps the brighter accent fill while hovered. */
  .prompt-workflow-no-workflow-option[data-row-state='active'] {
    background: var(--ui-accent-action-hover-fill);
    border-color: var(--ui-accent-muted-border);
    color: var(--ui-normal-text);
  }

  .prompt-workflow-no-workflow-option :global(.prompt-workflow-no-workflow-icon) {
    color: var(--ui-normal-text);
  }

  .prompt-workflow-no-workflow-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .prompt-workflow-no-workflow-copy strong {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-workflow-no-workflow-copy small {
    color: var(--ui-muted-text);
  }

  .prompt-workflow-tree-label {
    align-items: flex-end;
    display: flex;
    justify-content: space-between;
    padding: 0 3px 8px;
  }

  .prompt-workflow-tree-label > span:first-child {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-workflow-tree-label span:last-child:not(:first-child) {
    color: var(--ui-muted-text);
  }

  .prompt-workflow-selection-tree {
    height: min(var(--workflow-tree-content-height), 470px, calc(100vh - 295px));
    width: 100%;
  }

  .prompt-workflow-base-collection-header {
    align-items: center;
    background: var(--ui-card-normal-surface);
    border: 1px solid var(--ui-card-nested-border);
    border-radius: var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card) 0 0;
    color: var(--ui-normal-text);
    display: flex;
    gap: 9px;
    height: 51px;
    padding: 7px 12px;
  }

  .prompt-workflow-base-collection-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 1px;
    min-width: 0;
  }

  .prompt-workflow-base-collection-name {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-workflow-base-collection-count {
    color: var(--ui-muted-text);
  }

  .prompt-workflow-base-collection-header-spacer,
  .prompt-workflow-base-collection-content-row {
    background: var(--ui-card-solid-surface);
    border-left: 1px solid var(--ui-card-nested-border);
    border-right: 1px solid var(--ui-card-nested-border);
  }

  .prompt-workflow-base-collection-header-spacer {
    height: 6px;
  }

  .prompt-workflow-base-collection-content-row {
    height: 32px;
    padding-inline: 5px;
  }

  .prompt-workflow-base-collection-footer {
    background: var(--ui-card-solid-surface);
    border: 1px solid var(--ui-card-nested-border);
    border-radius: 0 0 var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card);
    border-top: 0;
    height: 8px;
  }
</style>
