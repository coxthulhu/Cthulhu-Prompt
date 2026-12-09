<script module lang="ts">
  /** Set Instructions stages a choice for confirmation; Copy with Instruction Set sets and copies the clicked choice. */
  export type InstructionSetDialogMode = 'set-instruction-set' | 'copy-with-instruction-set'
</script>

<script lang="ts">
  import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
  import { PromptInstructionSetStatus } from '@shared/domain/prompt-instruction-set/PromptInstructionSet'
  import { NO_INSTRUCTION_SET_LABEL } from '@renderer/common/emptyStateText'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { SvelteSet } from 'svelte/reactivity'
  import { Ban, Check, Copy, FolderOpen, Layers } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import { type PromptInstructionSetReference } from '@shared/domain/prompt/Prompt'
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
  import { hasPromptTextToken } from './promptInstructionSetEngine'
  import { getMarkdownContentCategoryOrder } from '@shared/domain/markdown-content/MarkdownContent'

  // Virtual rows used to render complete collection cards and their category entries.
  type InstructionSetDialogRow =
    | {
        kind: 'base-collection-header'
        collection: PromptCollection
        instructionSetCount: number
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
        kind: 'instructionSet'
        collectionId: string
        instructionSetId: string
        indentCount: number
        isLastRow: boolean
      }
    | {
        kind: 'base-collection-footer'
        collectionId: string
      }

  // Props received by a virtualized base-collection header snippet.
  type BaseCollectionHeaderRowProps = VirtualWindowRowComponentProps<
    Extract<InstructionSetDialogRow, { kind: 'base-collection-header' }>
  >

  // Props received by the spacing row between a base-collection header and its content.
  type BaseCollectionHeaderSpacerRowProps = VirtualWindowRowComponentProps<
    Extract<InstructionSetDialogRow, { kind: 'base-collection-header-spacer' }>
  >

  // Props received by a virtualized category snippet.
  type CategoryRowProps = VirtualWindowRowComponentProps<
    Extract<InstructionSetDialogRow, { kind: 'category' }>
  >

  // Props received by a virtualized instruction-set-option snippet.
  type InstructionSetRowProps = VirtualWindowRowComponentProps<
    Extract<InstructionSetDialogRow, { kind: 'instructionSet' }>
  >

  // Props received by a virtualized base-collection footer snippet.
  type BaseCollectionFooterRowProps = VirtualWindowRowComponentProps<
    Extract<InstructionSetDialogRow, { kind: 'base-collection-footer' }>
  >

  // Public inputs and ordered-selection callback for the two dialog variants.
  type Props = {
    open?: boolean
    libraryId: string | null
    /** Identifies the item being copied in the picker instructions. */
    itemLabel: 'task' | 'routine'
    selectedInstructionSets?: PromptInstructionSetReference[] | null
    mode?: InstructionSetDialogMode
    onselect: (instructionSets: PromptInstructionSetReference[] | null) => void | Promise<void>
    /** Applies a choice and copies the composed prompt from either dialog mode. */
    onselectandcopy: (instructionSets: PromptInstructionSetReference[] | null) => void | Promise<void>
  }

  let {
    open = $bindable(false),
    libraryId,
    itemLabel,
    selectedInstructionSets,
    mode = 'set-instruction-set',
    onselect,
    onselectandcopy
  }: Props = $props()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  // Reactive libraries determine which instruction set collections appear in the dialog.
  const libraryQuery = liveCollections.libraries
  // Reactive collections provide the complete instruction-set-category hierarchy.
  const promptCollectionQuery = liveCollections.promptCollections
  // Reactive authoritative instruction sets keep picker titles and token eligibility current.
  const promptInstructionSetQuery = liveCollections.promptInstructionSets
  // Reactive category metadata supplies category rows inside each instruction set collection.
  const categoryQuery = liveCollections.categories
  // Collection expansion is local to one opening of the dialog.
  /** Category IDs collapsed within the instruction set picker. */
  const collapsedCategoryIds = new SvelteSet<string>()
  // Ordered available IDs stage full-dialog edits until confirmation.
  let stagedInstructionSetIds = $state<string[]>([])
  // Tracks the opening edge so staging is initialized exactly once per opening.
  let wasOpen = $state(false)
  /** Distinguishes confirming an existing hidden selection from choosing a replacement. */
  let selectionChanged = $state(false)
  /** Archived references retained invisibly until an explicit choice replaces them. */
  const hasArchivedSelection = $derived((selectedInstructionSets ?? []).some((reference) =>
    promptInstructionSetQuery.data.some((instructionSet) => instructionSet.id === reference.id && instructionSet.status === PromptInstructionSetStatus.Archived)))
  // Calculated virtual row extent lets short instruction set collections size the dialog to their content.
  let instructionSetTreeContentHeightPx = $state(0)

  // Library currently supplying the instruction set collections.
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
  // Titles for instruction sets that can actually wrap prompt text.
  const instructionSetTitleById = $derived.by(() =>
    Object.fromEntries(
      promptInstructionSetQuery.data.flatMap((instructionSet) =>
        instructionSet.status !== PromptInstructionSetStatus.Archived && instructionSet.loadingState === 'full' && hasPromptTextToken(instructionSet.instructionSetText)
          ? [[instructionSet.id, getPromptDisplayTitle(instructionSet)] as const]
          : []
      )
    )
  )
  // Recursive usable-instruction-set totals drive both collection visibility and header summaries.
  const availableInstructionSetCountByCollectionId = $derived.by(() => {
    const counts: Record<string, number> = {}

    const countAvailableInstructionSets = (collection: PromptCollection): number => {
      if (counts[collection.id] !== undefined) return counts[collection.id]

      const count = getMarkdownContentCategoryOrder(collection).categories
        .flatMap((group) => group.entries)
        .reduce(
          (total, entry) =>
            total + (entry.kind === 'instructionSet' && instructionSetTitleById[entry.id] ? 1 : 0),
          0
        )
      counts[collection.id] = count
      return count
    }

    for (const collection of promptCollectionQuery.data) {
      if (collection.kind === 'instructionSet') countAvailableInstructionSets(collection)
    }
    return counts
  })
  // instruction set collections with usable descendants retain library ordering.
  const instructionSetCollections = $derived.by(() =>
    (selectedLibrary ? getLibraryCollectionEntries(selectedLibrary) : []).flatMap((entry) => {
      const collection = promptCollectionById[entry.id]
      return collection?.kind === 'instructionSet' && availableInstructionSetCountByCollectionId[collection.id] > 0
        ? [collection]
        : []
    })
  )
  // Dialog icon matches the editor button that opened it.
  const dialogIcon = $derived(mode === 'copy-with-instruction-set' ? CopyLayersIcon : Layers)
  // Title used for display and the accessible dialog name.
  const dialogTitle = $derived(mode === 'copy-with-instruction-set' ? 'Copy with Instruction Set' : 'Set Instructions')
  // Subtitle explains whether selection is staged or immediate.
  const dialogSubtitle = $derived(
    mode === 'copy-with-instruction-set'
      ? `Click an instruction set to set it and copy this ${itemLabel}.`
      : `Choose one instruction set, or use the ${itemLabel} exactly as written. Double-click an option to set it and copy the ${itemLabel}.`
  )
  // Shared row control switches from single-choice markers to copy glyphs in Copy with Instruction Set.
  const selectionControl = $derived(mode === 'copy-with-instruction-set' ? 'copy' : 'radio')

  // Keeps only the first occurrence of each currently available instruction set ID.
  const normalizeInstructionSetIds = (instructionSetIds: Iterable<string>): string[] => {
    const normalizedIds: string[] = []
    const seenIds = new SvelteSet<string>()
    for (const instructionSetId of instructionSetIds) {
      if (seenIds.has(instructionSetId) || !instructionSetTitleById[instructionSetId]) continue
      seenIds.add(instructionSetId)
      normalizedIds.push(instructionSetId)
    }
    return normalizedIds
  }

  // Staged selection projected against the instruction sets currently available in the instruction set collections.
  const normalizedStagedInstructionSetIds = $derived(normalizeInstructionSetIds(stagedInstructionSetIds))
  // The no-instruction-set row is the active choice only while setting an instruction set with nothing staged.
  const isNoInstructionSetActive = $derived(
    mode === 'set-instruction-set' &&
      normalizedStagedInstructionSetIds.length === 0 &&
      (!hasArchivedSelection || selectionChanged)
  )

  // Side effect: every dialog opening expands collections and initializes independent staging.
  $effect(() => {
    if (open && !wasOpen) {
      collapsedCategoryIds.clear()
      selectionChanged = false
      stagedInstructionSetIds =
        mode === 'set-instruction-set' && !hasArchivedSelection
          ? normalizeInstructionSetIds((selectedInstructionSets ?? []).map((instructionSet) => instructionSet.id)).slice(
              0,
              1
            )
          : []
    }
    wasOpen = open
  })

  // Reports whether one instruction set category is expanded.
  /** Returns whether an instruction set category is expanded. */
  const getCategoryExpanded = (categoryId: string): boolean =>
    !collapsedCategoryIds.has(categoryId)

  // Updates local expansion without changing prompt-tree persistence.
  /** Updates instruction set category expansion without affecting prompt collections. */
  const handleCategoryExpandedChange = (categoryId: string, isExpanded: boolean): void => {
    if (isExpanded) collapsedCategoryIds.delete(categoryId)
    else collapsedCategoryIds.add(categoryId)
  }

  // Filters one category group to usable instruction set drafts.
  const getAvailableEntries = (collection: PromptCollection, categoryId: string | null) =>
    getMarkdownContentCategoryOrder(collection).categories
      .find((group) => group.categoryId === categoryId)
      ?.entries.filter(
        (entry) => entry.kind === 'instructionSet' && Boolean(instructionSetTitleById[entry.id])
      ) ?? []

  /** Copies with the chosen instruction set, or no instruction sets, and closes the selector. */
  const handleSelectAndCopy = (instructionSetId: string | null): void => {
    void onselectandcopy(instructionSetId === null ? null : [{ id: instructionSetId }])
    open = false
  }

  // Copies with the clicked instruction set immediately or replaces the staged single selection.
  const handleInstructionSetSelect = (instructionSetId: string): void => {
    if (mode === 'copy-with-instruction-set') {
      handleSelectAndCopy(instructionSetId)
      return
    }

    selectionChanged = true
    stagedInstructionSetIds = [instructionSetId]
  }

  // Selects the explicit no-instruction-set option, copying immediately only in Copy with Instruction Set.
  const handleNoInstructionSetSelect = (): void => {
    if (mode === 'copy-with-instruction-set') {
      handleSelectAndCopy(null)
      return
    }

    selectionChanged = true
    stagedInstructionSetIds = []
  }

  // Persists the normalized staged selection and closes the full dialog.
  const handleConfirm = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      open = false
      return
    }
    const instructionSets = normalizedStagedInstructionSetIds.map((id) => ({ id }))
    void onselect(instructionSets.length > 0 ? instructionSets : null)
    open = false
  }

  /** Copies with the staged choice, or the unchanged hidden archived selection, and closes the full dialog. */
  const handleConfirmAndCopy = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      void onselectandcopy(selectedInstructionSets ?? null)
      open = false
      return
    }
    handleSelectAndCopy(normalizedStagedInstructionSetIds[0] ?? null)
  }

  // Complete virtual row stream including card headers, bordered gutters, and footer caps.
  const virtualItems = $derived.by((): VirtualWindowItem<InstructionSetDialogRow>[] => {
    const items: VirtualWindowItem<InstructionSetDialogRow>[] = []

    for (const collection of instructionSetCollections) {
      items.push({
        id: `${collection.id}:header`,
        row: {
          kind: 'base-collection-header',
          collection: collection,
          instructionSetCount: availableInstructionSetCountByCollectionId[collection.id]
        }
      })
      items.push({
        id: `${collection.id}:header-spacer`,
        row: { kind: 'base-collection-header-spacer', collectionId: collection.id }
      })

      const uncategorizedEntries = getAvailableEntries(collection, null)
      for (const [entryIndex, entry] of uncategorizedEntries.entries()) {
        items.push({
          id: `${collection.id}:instructionSet:${entry.id}`,
          row: {
            kind: 'instructionSet',
            collectionId: collection.id,
            instructionSetId: entry.id,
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
            id: `${category.id}:instructionSet:${entry.id}`,
            row: {
              kind: 'instructionSet',
              collectionId: collection.id,
              instructionSetId: entry.id,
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
  const rowRegistry = defineVirtualWindowRowRegistry<InstructionSetDialogRow>({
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
    instructionSet: {
      estimateHeight: () => 32,
      snippet: instructionSetRow
    },
    'base-collection-footer': {
      estimateHeight: () => 18,
      snippet: baseCollectionFooterRow
    }
  })
</script>

<Dialog
  bind:open
  class="promptInstructionSetSelectionDialog w-full max-w-[580px]"
  icon={dialogIcon}
  title={dialogTitle}
  subtitle={dialogSubtitle}
  submitText="Set Instructions"
  submitIcon={Check}
  submitTestId="prompt-instruction-set-confirm-button"
  showSubmitButton={mode === 'set-instruction-set'}
  onsubmit={handleConfirm}
>
  {#snippet secondaryActions()}
    {#if mode === 'set-instruction-set'}
      <Button
        icon={Copy}
        text="Set Instructions and Copy"
        testId="prompt-instruction-set-confirm-and-copy-button"
        onclick={handleConfirmAndCopy}
      />
    {/if}
  {/snippet}
  <!-- Picker rows suppress native text highlighting during double-click selection. -->
  <div class="prompt-instruction-set-selection-body select-none" data-mode={mode}>
    <div class="prompt-instruction-set-no-instruction-set-panel">
      <button
        type="button"
        class="prompt-instruction-set-no-instruction-set-option"
        data-row-state={isNoInstructionSetActive ? 'active' : 'idle'}
        aria-pressed={mode === 'set-instruction-set' ? isNoInstructionSetActive : undefined}
        data-testid="prompt-instruction-set-option-none"
        onclick={handleNoInstructionSetSelect}
        ondblclick={mode === 'set-instruction-set' ? () => handleSelectAndCopy(null) : undefined}
      >
        <IconCell icon={Ban} variant="standard" class="prompt-instruction-set-no-instruction-set-icon" />
        <span class="prompt-instruction-set-no-instruction-set-copy">
          <strong class="text-sm font-semibold">{NO_INSTRUCTION_SET_LABEL}</strong>
          <small class="text-xs">Use the {itemLabel} exactly as written</small>
        </span>
        <SelectionIndicator
          control={selectionControl}
          checked={isNoInstructionSetActive}
          class="prompt-instruction-set-no-instruction-set-control"
        />
      </button>
    </div>

    <div class="prompt-instruction-set-tree-label">
      <span class="text-base">Instruction Set Collections</span>
    </div>
    <Separator class="mb-2" />

    <div
      class="prompt-instruction-set-selection-tree sidebarPromptTree"
      style={`--instruction-set-tree-content-height:${instructionSetTreeContentHeightPx}px;`}
    >
      <SvelteVirtualWindow
        items={virtualItems}
        {rowRegistry}
        bind:contentHeightPx={instructionSetTreeContentHeightPx}
        leftScrollPaddingPx={0}
        rightScrollPaddingPx={4}
        testId="prompt-instruction-set-selection-tree"
        spacerTestId="prompt-instruction-set-selection-tree-spacer"
      />
    </div>
  </div>
</Dialog>

{#snippet baseCollectionHeaderRow({ row }: BaseCollectionHeaderRowProps)}
  <div
    class="prompt-instruction-set-base-collection-header"
    data-testid={`prompt-instruction-set-base-collection-header-${row.collection.id}`}
  >
    <IconCell icon={FolderOpen} variant="standard" class="prompt-instruction-set-base-collection-icon" />
    <span class="prompt-instruction-set-base-collection-copy">
      <span class="prompt-instruction-set-base-collection-name truncate text-sm">{row.collection.displayName}</span>
      <span class="prompt-instruction-set-base-collection-count text-xs">{row.instructionSetCount} {row.instructionSetCount === 1 ? 'instruction set' : 'instruction sets'}</span>
    </span>
  </div>
{/snippet}

{#snippet baseCollectionHeaderSpacerRow({ row }: BaseCollectionHeaderSpacerRowProps)}
  <div
    class="prompt-instruction-set-base-collection-header-spacer"
    data-testid={`prompt-instruction-set-base-collection-header-spacer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

{#snippet categoryRow({ row }: CategoryRowProps)}
  <div class="prompt-instruction-set-base-collection-content-row">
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

{#snippet instructionSetRow({ row }: InstructionSetRowProps)}
  <div class="prompt-instruction-set-base-collection-content-row">
    <PromptTreePromptRow
      collectionId={row.collectionId}
      promptId={row.instructionSetId}
      promptTitle={instructionSetTitleById[row.instructionSetId]!}
      isActive={mode === 'set-instruction-set' && normalizedStagedInstructionSetIds.includes(row.instructionSetId)}
      isDragging={false}
      isPromptDragActive={false}
      indentCount={row.indentCount}
      isLastRow={row.isLastRow}
      {selectionControl}
      onPromptSelect={(_collectionId, instructionSetId) => handleInstructionSetSelect(instructionSetId)}
      onPromptDoubleClick={mode === 'set-instruction-set'
        ? (_collectionId, instructionSetId) => handleSelectAndCopy(instructionSetId)
        : undefined}
    />
  </div>
{/snippet}

{#snippet baseCollectionFooterRow({ row }: BaseCollectionFooterRowProps)}
  <div
    class="prompt-instruction-set-base-collection-footer"
    data-testid={`prompt-instruction-set-base-collection-footer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

<style>
  :global(.promptInstructionSetSelectionDialog) {
    min-height: 0;
  }

  .prompt-instruction-set-selection-body {
    min-width: 0;
    padding-top: 14px;
  }

  /* Copy with Instruction Set options set and copy immediately, so the dialog keeps the pointer there; Set Instructions options use
     the arrow because choosing the selected option again does nothing. */
  .prompt-instruction-set-selection-body[data-mode='copy-with-instruction-set']
    :is(
      .prompt-instruction-set-no-instruction-set-option,
      :global(.sidebarPromptTreeSettingsButton),
      :global(.sidebarPromptTreeToggleButton)
    ) {
    cursor: pointer;
  }

  .prompt-instruction-set-no-instruction-set-panel {
    margin-bottom: 15px;
  }

  .prompt-instruction-set-no-instruction-set-option {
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

  .prompt-instruction-set-no-instruction-set-option:hover {
    background: var(--ui-neutral-subtle-action-hover-fill);
    color: var(--ui-normal-text);
  }

  /* Choosing the selected option again does nothing, so it keeps the brighter accent fill while hovered. */
  .prompt-instruction-set-no-instruction-set-option[data-row-state='active'] {
    background: var(--ui-accent-action-hover-fill);
    border-color: var(--ui-accent-muted-border);
    color: var(--ui-normal-text);
  }

  .prompt-instruction-set-no-instruction-set-option :global(.prompt-instruction-set-no-instruction-set-icon) {
    color: var(--ui-normal-text);
  }

  .prompt-instruction-set-no-instruction-set-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .prompt-instruction-set-no-instruction-set-copy strong {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-instruction-set-no-instruction-set-copy small {
    color: var(--ui-muted-text);
  }

  .prompt-instruction-set-tree-label {
    align-items: flex-end;
    display: flex;
    justify-content: space-between;
    padding: 0 3px 8px;
  }

  .prompt-instruction-set-tree-label > span:first-child {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-instruction-set-tree-label span:last-child:not(:first-child) {
    color: var(--ui-muted-text);
  }

  .prompt-instruction-set-selection-tree {
    height: min(var(--instruction-set-tree-content-height), 470px, calc(100vh - 295px));
    width: 100%;
  }

  .prompt-instruction-set-base-collection-header {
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

  .prompt-instruction-set-base-collection-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 1px;
    min-width: 0;
  }

  .prompt-instruction-set-base-collection-name {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-instruction-set-base-collection-count {
    color: var(--ui-muted-text);
  }

  .prompt-instruction-set-base-collection-header-spacer,
  .prompt-instruction-set-base-collection-content-row {
    background: var(--ui-card-solid-surface);
    border-left: 1px solid var(--ui-card-nested-border);
    border-right: 1px solid var(--ui-card-nested-border);
  }

  .prompt-instruction-set-base-collection-header-spacer {
    height: 6px;
  }

  .prompt-instruction-set-base-collection-content-row {
    height: 32px;
    padding-inline: 5px;
  }

  .prompt-instruction-set-base-collection-footer {
    background: var(--ui-card-solid-surface);
    border: 1px solid var(--ui-card-nested-border);
    border-radius: 0 0 var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card);
    border-top: 0;
    height: 8px;
  }
</style>
